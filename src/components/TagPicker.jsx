import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { fmtPO } from '../lib/format'

const SHOW = 40 // rows shown before typing narrows it down
const dayNum = (iso) => Date.parse(iso) / 864e5
const nearness = (o, iso) => (o.dates.length && iso ? Math.min(...o.dates.map((d) => Math.abs(dayNum(d) - dayNum(iso)))) : Infinity)

// Order the options for one expense: overhead, then POs worked closest to the charge's
// date, then client accounts A–Z. Typing narrows by PO number, client, job or address.
function rank(options, query, date) {
  const words = query.toLowerCase().replace(/\bpo-?(?=\d)/g, '').split(/\s+/).filter(Boolean)
  const hay = (o) => `${o.po ?? ''} ${o.title} ${o.client || ''} ${o.address || ''} ${o.sub || ''}`.toLowerCase()
  const hits = words.length ? options.filter((o) => { const h = hay(o); return words.every((w) => h.includes(w)) }) : options
  const exact = words.length === 1 && /^\d+$/.test(words[0]) ? Number(words[0]) : null
  const order = { house: 0, job: 1, project: 1, service: 1, account: 2 }
  const near = new Map(hits.map((o) => [o, nearness(o, date)]))
  return [...hits].sort((a, b) =>
    (exact != null && (b.po === exact) - (a.po === exact)) ||
    (order[a.kind] - order[b.kind]) ||
    (a.kind === 'account' ? a.title.localeCompare(b.title) : (near.get(a) - near.get(b)) || (b.po ?? 0) - (a.po ?? 0)))
}

const GROUP = { house: 'Overhead', job: 'POs', project: 'POs', service: 'POs', account: 'Client accounts' }

// A button showing an expense's PO/account; click to search and retag it.
export default function TagPicker({ options, tag, date, isSelected, onPick, onOpenClient, label }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [hi, setHi] = useState(0)
  const [pos, setPos] = useState(null)
  const btnRef = useRef(null)
  const popRef = useRef(null)
  const listRef = useRef(null)

  const all = open ? rank(options, q, date) : []
  const shown = all.slice(0, SHOW)

  // Sit under the button, or above it when there isn't room below.
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = btnRef.current.getBoundingClientRect()
      const width = Math.min(360, window.innerWidth - 16)
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
      const below = window.innerHeight - r.bottom
      setPos(below >= 340 || below > r.top ? { left, width, top: r.bottom + 4 } : { left, width, bottom: window.innerHeight - r.top + 4 })
    }
    place()
    const onScroll = (e) => { if (!popRef.current?.contains(e.target)) setOpen(false) }
    window.addEventListener('resize', place)
    window.addEventListener('scroll', onScroll, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', onScroll, true) }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDoc = (e) => { if (!popRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  useEffect(() => { listRef.current?.querySelector('.tag-opt.hi')?.scrollIntoView({ block: 'nearest' }) }, [hi])

  const start = () => { setQ(''); setHi(0); setOpen((o) => !o) }
  const pick = (o) => { setOpen(false); onPick(o.link) }
  function onKey(e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setHi((h) => Math.min(h + 1, shown.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[hi]) pick(shown[hi]) }
    else if (e.key === 'Escape' || e.key === 'Tab') { setOpen(false); if (e.key === 'Escape') btnRef.current?.focus() }
  }

  return (
    <>
      <button type="button" ref={btnRef} className={`tag-btn${tag.kind === 'house' ? ' house' : ''}${open ? ' open' : ''}`} onClick={start}
        aria-haspopup="listbox" aria-expanded={open} aria-label={label}>
        {tag.po != null && <span className="tag-po">{fmtPO(tag.po)}</span>}
        <span className="tag-name">{tag.kind === 'house' ? 'Overhead' : tag.client}</span>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" className="tag-caret"><path d="M6 9l6 6 6-6" /></svg>
      </button>
      {open && pos && createPortal(
        <div className="tag-pop" ref={popRef} style={pos}>
          <input autoFocus className="combo-input" value={q} placeholder="Search PO, client, job or address…"
            onChange={(e) => { setQ(e.target.value); setHi(0) }} onKeyDown={onKey} role="combobox" aria-expanded="true" aria-controls="tag-list" />
          <div className="tag-list" id="tag-list" role="listbox" ref={listRef}>
            {shown.length === 0 && <div className="combo-empty">Nothing matches “{q}”.</div>}
            {shown.map((o, i) => (
              <div key={o.key} style={{ display: 'contents' }}>
                {(i === 0 || GROUP[shown[i - 1].kind] !== GROUP[o.kind]) && <div className="tag-group">{GROUP[o.kind]}</div>}
                <button type="button" role="option" aria-selected={isSelected(o)} className={`tag-opt${i === hi ? ' hi' : ''}${isSelected(o) ? ' sel' : ''}`}
                  onMouseDown={(e) => e.preventDefault()} onMouseEnter={() => setHi(i)} onClick={() => pick(o)}>
                  <span className="tag-opt-po">{o.po != null ? fmtPO(o.po) : ''}</span>
                  <span className="tag-opt-main">
                    <span className="tag-opt-title">{o.kind === 'account' || o.kind === 'house' ? o.title : `${o.client} · ${o.title}`}</span>
                    <span className="tag-opt-sub">{o.sub}</span>
                  </span>
                </button>
              </div>
            ))}
            {all.length > shown.length && <div className="tag-more">{all.length - shown.length} more. Type to narrow it down.</div>}
          </div>
          {onOpenClient && <button type="button" className="tag-foot" onClick={() => { setOpen(false); onOpenClient() }}>Open {tag.client}’s card</button>}
        </div>,
        document.body,
      )}
    </>
  )
}
