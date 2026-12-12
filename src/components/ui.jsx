import { Icon } from './icons'
import { colorFor, initials } from '../lib/format'

export function Kpi({ label, value, meta, metaClass, icon }) {
  const I = Icon[icon]
  return (
    <div className="card kpi">
      {I && <div className="kpi-icon"><I /></div>}
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {meta && <div className={`kpi-meta ${metaClass || ''}`}>{meta}</div>}
    </div>
  )
}

export function TypeBadge({ type }) {
  if (type === 'estimate') return <span className="badge estimate"><Icon.quote style={{ width: 12, height: 12 }} /> Estimate</span>
  if (type === 'project') return <span className="badge project"><Icon.briefcase style={{ width: 12, height: 12 }} /> Project</span>
  return <span className="badge recurring"><Icon.repeat style={{ width: 12, height: 12 }} /> Recurring</span>
}

export function StatusBadge({ status }) {
  return <span className={`badge dot ${status}`}>{status === 'lead' ? 'Lead' : 'Active'}</span>
}

export const QUOTE_STAGES = {
  draft: { label: 'Draft', cls: 'draft' },
  quoted: { label: 'Open', cls: 'lead' },
  won: { label: 'Won', cls: 'active' },
  lost: { label: 'Lost', cls: 'src' },
}

export function StageBadge({ stage }) {
  const s = QUOTE_STAGES[stage || 'quoted'] || QUOTE_STAGES.quoted
  return <span className={`badge ${s.cls}`}>{s.label}</span>
}

export function SourceBadge({ source }) {
  if (!source) return null
  const tr = /task/i.test(source)
  return <span className="badge src" style={tr ? { background: '#e7edf6', color: '#3a5f8a' } : undefined}>{source}</span>
}

export function Avatar({ name, service }) {
  return (
    <div className="avatar" style={{ background: colorFor(service || name) }}>
      {initials(name)}
    </div>
  )
}
