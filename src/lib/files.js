import { useEffect, useState } from 'react'
import { supabase, isCloud } from './supabase'

// Client photos & files. In cloud mode the bytes live in a private Supabase Storage bucket
// (supabase/add-client-files.sql) and are read through temporary signed links. In demo mode
// they live in this browser's IndexedDB. Details about each file live in the store.
const BUCKET = 'client-files'
const PHOTO_MAX = 2560 // px, long side: plenty for zooming in on a property, ~1 MB a photo
const THUMB_MAX = 480
const MAX_BYTES = 50 * 1024 * 1024
const LINK_SECONDS = 6 * 3600

export const SETUP_HINT = 'Photo storage isn’t set up yet. Run supabase/add-client-files.sql in Supabase, then try again.'

// ---- demo-mode blob store ----
let dbp = null
const db = () => (dbp ||= new Promise((resolve, reject) => {
  const r = indexedDB.open('limb-crm-files', 1)
  r.onupgradeneeded = () => r.result.createObjectStore('blobs')
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
}))
const idb = async (mode, fn) => {
  const tx = (await db()).transaction('blobs', mode)
  const req = fn(tx.objectStore('blobs'))
  return new Promise((resolve, reject) => { tx.oncomplete = () => resolve(req.result); tx.onerror = () => reject(tx.error) })
}

export async function putBlob(path, blob) {
  if (!isCloud) { await idb('readwrite', (s) => s.put(blob, path)); return }
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type || 'application/octet-stream', cacheControl: '31536000' })
  if (error) throw new Error(/bucket not found/i.test(error.message) ? SETUP_HINT : error.message)
}

export async function removeBlobs(paths) {
  const list = paths.filter(Boolean)
  if (!list.length) return
  list.forEach((p) => urls.delete(p))
  if (!isCloud) { await Promise.all(list.map((p) => idb('readwrite', (s) => s.delete(p)))); return }
  const { error } = await supabase.storage.from(BUCKET).remove(list)
  if (error) console.error('Files not removed from storage', error)
}

// ---- reading: path → temporary URL ----
const urls = new Map() // path → { url, expires }
const fresh = (p) => { const u = urls.get(p); return u && u.expires > Date.now() ? u.url : null }

async function loadUrls(paths) {
  if (!isCloud) {
    await Promise.all(paths.map(async (p) => { const b = await idb('readonly', (s) => s.get(p)); if (b) urls.set(p, { url: URL.createObjectURL(b), expires: Infinity }) }))
    return
  }
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, LINK_SECONDS)
  if (error) { console.error(error); return }
  data.forEach((d) => { if (d.signedUrl) urls.set(d.path, { url: d.signedUrl, expires: Date.now() + (LINK_SECONDS - 600) * 1000 }) })
}

// Returns path → URL (undefined until it's ready), fetching whatever isn't cached yet.
export function useFileUrls(paths) {
  const [, tick] = useState(0)
  const want = paths.filter(Boolean)
  const missing = want.filter((p) => !fresh(p))
  useEffect(() => {
    if (!missing.length) return
    let live = true
    loadUrls(missing).catch(console.error).finally(() => live && tick((n) => n + 1))
    return () => { live = false }
  }, [missing.join('|')])
  return (p) => (p && fresh(p)) || undefined
}

// ---- preparing uploads ----
export const isPhoto = (file) => /^image\//.test(file.type) || /\.(jpe?g|png|webp|gif|heic|heif)$/i.test(file.name)

async function shrink(img, max, quality) {
  const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale))
  const g = c.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not process this photo.'))), 'image/jpeg', quality))
}

// Photo → web-sized JPEG + small preview. Anything else (or `asFile`) is stored exactly as it is.
export async function prepareUpload(file, { asFile = false } = {}) {
  if (asFile || !isPhoto(file)) {
    if (file.size > MAX_BYTES) throw new Error(`${file.name} is over the 50 MB limit. Add it as a link instead.`)
    return { kind: 'file', blob: file, ext: (/\.([a-z0-9]{1,8})$/i.exec(file.name)?.[1] || 'bin').toLowerCase() }
  }
  const src = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = src
    try { await img.decode() } catch (e) {
      throw new Error(/hei[cf]/i.test(file.type + file.name)
        ? `${file.name} is an iPhone HEIC photo, which this browser can’t open. Add it from your iPhone or from Safari.`
        : `${file.name} couldn’t be opened as a photo.`)
    }
    return { kind: 'photo', blob: await shrink(img, PHOTO_MAX, 0.85), thumb: await shrink(img, THUMB_MAX, 0.78), ext: 'jpg' }
  } finally { URL.revokeObjectURL(src) }
}

// "drive.google.com/x" → "https://drive.google.com/x"; null when it isn't a web address.
export function cleanUrl(text) {
  const t = (text || '').trim()
  if (!t) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`)
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : null
  } catch (e) { return null }
}

export const fmtSize = (n) => (!n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`)
