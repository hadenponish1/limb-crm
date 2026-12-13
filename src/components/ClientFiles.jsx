import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'
import { useStore } from '../lib/store'
import { cleanUrl, fmtSize, useFileUrls } from '../lib/files'

const when = (f) => f.takenAt || f.createdAt
const dayLabel = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export const photosOf = (files, clientId) => (files || []).filter((f) => f.clientId === clientId && f.kind === 'photo').sort((a, b) => when(b).localeCompare(when(a)))
export const docsOf = (files, clientId) => (files || []).filter((f) => f.clientId === clientId && f.kind !== 'photo').sort((a, b) => b.createdAt.localeCompare(a.createdAt))

// Uploads a batch one at a time. Lives in the drawer so switching tabs doesn't lose progress.
export function useUploads(clientId) {
  const { uploadFile } = useStore()
  const [busy, setBusy] = useState(null) // { done, total }
  const [errors, setErrors] = useState([])
  const add = async (list, opts) => {
    const files = [...list]
    if (!files.length || busy) return
    setErrors([])
    const failed = []
    for (let i = 0; i < files.length; i++) {
      setBusy({ done: i, total: files.length })
      try { await uploadFile(clientId, files[i], opts) } catch (e) { failed.push(e.message || `${files[i].name} didn’t upload.`) }
    }
    setErrors([...new Set(failed)])
    setBusy(null)
  }
  return { busy, errors, add, dismiss: () => setErrors([]) }
}

export function UploadStatus({ uploads }) {
  const { busy, errors, dismiss } = uploads
  return (
    <div role="status">
      {busy && <div className="up-note">Uploading {busy.done + 1} of {busy.total}…<i style={{ width: `${((busy.done + 0.5) / busy.total) * 100}%` }} /></div>}
      {errors.length > 0 && (
        <div className="up-note bad">
          <span>{errors.map((e) => <span key={e} style={{ display: 'block' }}>{e}</span>)}</span>
          <button type="button" className="linklike" onClick={dismiss}>Dismiss</button>
        </div>
      )}
    </div>
  )
}

// A button that opens the file picker. On a phone, the photo version offers camera or library.
export function PickButton({ uploads, photos, className = 'btn btn-primary btn-sm', children }) {
  return (
    <label className={`${className} pick${uploads.busy ? ' off' : ''}`}>
      {children}
      <input type="file" multiple accept={photos ? 'image/*' : undefined} disabled={!!uploads.busy}
        onChange={(e) => { const list = [...e.target.files]; e.target.value = ''; uploads.add(list, photos ? undefined : { asFile: true }) }} />
    </label>
  )
}

// Drag files from the desktop onto any area.
export function DropZone({ uploads, photos, children }) {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files')
  return (
    <div className={`drop${over ? ' over' : ''}`}
      onDragEnter={(e) => { if (hasFiles(e)) { depth.current += 1; setOver(true) } }}
      onDragLeave={(e) => { if (hasFiles(e) && --depth.current <= 0) { depth.current = 0; setOver(false) } }}
      onDragOver={(e) => { if (hasFiles(e)) e.preventDefault() }}
      onDrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); depth.current = 0; setOver(false); uploads.add(e.dataTransfer.files, photos ? undefined : { asFile: true }) }}>
      {children}
    </div>
  )
}

export function PhotoGrid({ photos, onOpen, more }) {
  const url = useFileUrls(photos.map((p) => p.thumbPath))
  return (
    <div className="ph-grid">
      {photos.map((p, i) => (
        <button type="button" key={p.id} className="ph" onClick={() => onOpen(p.id)} aria-label={p.caption || `Photo from ${dayLabel(when(p))}`}>
          {url(p.thumbPath) && <img src={url(p.thumbPath)} alt="" loading="lazy" />}
          {p.caption && !(more && i === photos.length - 1) && <span className="ph-cap">{p.caption}</span>}
          {more > 0 && i === photos.length - 1 && <span className="ph-more">+{more}</span>}
        </button>
      ))}
    </div>
  )
}

export function PhotosTab({ photos, uploads, onOpen }) {
  const days = []
  photos.forEach((p) => { const d = dayLabel(when(p)); if (days[days.length - 1]?.label === d) days[days.length - 1].items.push(p); else days.push({ label: d, items: [p] }) })
  return (
    <DropZone uploads={uploads} photos>
      <div className="tab-head">
        <span className="page-sub">{photos.length ? 'Click a photo to enlarge it or add a caption.' : ''}</span>
        <PickButton uploads={uploads} photos><Icon.plus /> Add photos</PickButton>
      </div>
      <UploadStatus uploads={uploads} />
      {days.map((d) => (
        <section key={d.label} style={{ marginBottom: 20 }}>
          <div className="ph-day">{d.label}</div>
          <PhotoGrid photos={d.items} onOpen={onOpen} />
        </section>
      ))}
      {!photos.length && !uploads.busy && (
        <div className="drop-empty"><Icon.image /><b>No photos of this property yet</b><span>Take them on your phone with Add photos, or drag them here from your computer.</span></div>
      )}
    </DropZone>
  )
}

// Files and links saved on the client (proposals, contracts, a shared album…).
export function DocList({ docs, onDelete }) {
  const url = useFileUrls(docs.map((d) => d.path))
  return docs.map((d) => {
    const href = d.kind === 'link' ? d.url : url(d.path)
    const I = d.kind === 'link' ? Icon.link : Icon.file
    let host = ''
    try { host = d.kind === 'link' ? new URL(d.url).hostname.replace(/^www\./, '') : fmtSize(d.size) } catch (e) { /* leave blank */ }
    return (
      <div className="prow" key={d.id}>
        <I className="row-ico" />
        <a className="row-main row-link" href={href} target="_blank" rel="noreferrer">
          <b>{d.name}</b><span>{[host, `added ${dayLabel(d.createdAt)}`].filter(Boolean).join(', ')}</span>
        </a>
        {onDelete && (
          <button type="button" className="icon-btn" title="Delete" aria-label={`Delete ${d.name}`}
            onClick={() => { if (window.confirm(d.kind === 'link' ? `Remove the link “${d.name}”?` : `Delete “${d.name}”? This can’t be undone.`)) onDelete(d.id) }}>
            <Icon.trash style={{ width: 15, height: 15 }} />
          </button>
        )}
      </div>
    )
  })
}

export function LinkForm({ onAdd, onCancel }) {
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [err, setErr] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(e) {
    e.preventDefault()
    const clean = cleanUrl(url)
    if (!clean) { setErr('That doesn’t look like a web address. Paste the full link.'); return }
    setSaving(true); setErr('')
    try { await onAdd({ name: name.trim() || new URL(clean).hostname.replace(/^www\./, ''), url: clean }); onCancel() } catch (e2) { setErr(e2.message || 'The link didn’t save.'); setSaving(false) }
  }
  return (
    <form className="link-form" onSubmit={submit}>
      <div className="field-row">
        <div className="field"><label htmlFor="link-url">Link</label><input id="link-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a Google Drive or web link" required autoFocus /></div>
        <div className="field"><label htmlFor="link-name">Name</label><input id="link-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Patio proposal" /></div>
      </div>
      {err && <div className="up-note bad">{err}</div>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn btn-primary btn-sm" disabled={saving}>{saving ? 'Saving…' : 'Save link'}</button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  )
}

// Full-screen photo viewer: arrow keys or swipe to move, caption edits save on their own.
export function Lightbox({ photos, id, onChange, onClose }) {
  const { captionFile, deleteFile } = useStore()
  const i = photos.findIndex((p) => p.id === id)
  const photo = photos[i]
  const near = [photo, photos[i + 1], photos[i - 1]].filter(Boolean)
  const url = useFileUrls(near.flatMap((p) => [p.path, p.thumbPath]))
  const startX = useRef(null)
  const cap = useRef(null)
  // Leaving by key or swipe never blurs the caption box, so save it on every way out.
  const saveCaption = () => { const v = cap.current?.value.trim(); if (photo && v != null && v !== (photo.caption || '')) captionFile(photo.id, v) }
  const go = (step) => { const n = photos[i + step]; if (n) { saveCaption(); onChange(n.id) } }
  const close = () => { saveCaption(); onClose() }

  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') close()
      if (e.target.tagName === 'INPUT') return
      if (e.key === 'ArrowLeft') go(-1)
      if (e.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  if (!photo) return null

  function remove() {
    if (!window.confirm('Delete this photo? This can’t be undone.')) return
    const next = photos[i + 1] || photos[i - 1]
    deleteFile(photo.id)
    if (next) onChange(next.id); else onClose()
  }

  return (
    <div className="lb" role="dialog" aria-modal="true" aria-label="Photo">
      <div className="lb-top">
        <span>{i + 1} of {photos.length}, {dayLabel(when(photo))}</span>
        <a className="lb-btn" href={url(photo.path)} target="_blank" rel="noreferrer" title="Open full size in a new tab" aria-label="Open full size in a new tab"><Icon.external /></a>
        <button type="button" className="lb-btn" onClick={remove} title="Delete photo" aria-label="Delete photo"><Icon.trash /></button>
        <button type="button" className="lb-btn" onClick={close} title="Close" aria-label="Close photo" autoFocus><Icon.x /></button>
      </div>
      <div className="lb-stage" onClick={(e) => { if (e.target === e.currentTarget) close() }}
        onTouchStart={(e) => { startX.current = e.touches.length === 1 ? e.touches[0].clientX : null }}
        onTouchEnd={(e) => { if (startX.current == null) return; const dx = e.changedTouches[0].clientX - startX.current; startX.current = null; if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1) }}>
        {i > 0 && <button type="button" className="lb-btn lb-nav l" onClick={() => go(-1)} aria-label="Previous photo"><Icon.left /></button>}
        <img key={photo.id} src={url(photo.path) || url(photo.thumbPath)} alt={photo.caption || 'Property photo'} />
        {i < photos.length - 1 && <button type="button" className="lb-btn lb-nav r" onClick={() => go(1)} aria-label="Next photo"><Icon.right /></button>}
      </div>
      <input ref={cap} key={`cap-${photo.id}`} className="lb-cap" defaultValue={photo.caption} placeholder="Add a caption, e.g. Back beds before cleanup" aria-label="Caption"
        onBlur={saveCaption}
        onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur() }} />
    </div>
  )
}
