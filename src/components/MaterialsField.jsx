const OPTIONS = [
  { id: null, label: 'None needed' },
  { id: 'order', label: 'Need to order' },
  { id: 'ordered', label: 'Ordered' },
]

// Does this job need materials bought? "Need to order" keeps it on the dashboard list.
export default function MaterialsField({ status, note, onStatus, onNote }) {
  return (
    <div className="field">
      <label>Materials</label>
      <div className="seg">
        {OPTIONS.map((o) => (
          <button key={o.label} type="button" className={(status || null) === o.id ? 'on' : ''} onClick={() => onStatus(o.id)}>{o.label}</button>
        ))}
      </div>
      {status && <input style={{ marginTop: 8 }} value={note} onChange={(e) => onNote(e.target.value)} placeholder="What to get, e.g. 3 yd brown mulch, 12 boxwoods" aria-label="What to get" />}
    </div>
  )
}
