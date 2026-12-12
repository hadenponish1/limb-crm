import { useState, useEffect } from 'react'
import { Icon } from './icons'
import { money, fmtPO } from '../lib/format'
import { googleCalendarUrl, downloadICS } from '../lib/calendar'
import { directionsUrl } from '../lib/maps'
import { useStore } from '../lib/store'
import HoursField from './HoursField'
import MaterialsField from './MaterialsField'
import JobBilling from './JobBilling'
import JobCosts from './JobCosts'
import { groupFor, jobPO } from '../lib/costing'

// Edit a single job (used by both Schedule and Metrics day panels).
export default function JobDetail({ job, client, onClose, onDelete, updateJob, onOpenClient }) {
  const { jobs, clients, ensureServicePO } = useStore()
  const [f, setF] = useState({ title: job.title || '', date: job.date, time: job.time || '08:00', duration: job.duration || 60, amount: job.amount ?? 0, notes: job.notes || '', type: job.type || 'project', materials: job.materials || null, materialsNote: job.materialsNote || '' })
  const [dirty, setDirty] = useState(false)
  const [copied, setCopied] = useState(false)
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setDirty(true) }
  const setType = (t) => { setF((p) => ({ ...p, type: t })); setDirty(true) }

  function save() {
    // estimates are calendar-only (no revenue); keep the recurring flag in sync with type
    const patch = {
      title: f.title, date: f.date, time: f.time, duration: Number(f.duration) || 60,
      type: f.type, recurring: f.type === 'recurring',
      amount: f.type === 'estimate' ? 0 : Number(f.amount) || 0,
    }
    // only send notes when it changed, so time/amount edits don't require the
    // notes column to exist yet (supabase/add-job-notes.sql)
    if (f.notes !== (job.notes || '')) patch.notes = f.notes
    // same for materials (supabase/add-job-materials.sql)
    if (f.materials !== (job.materials || null) || f.materialsNote !== (job.materialsNote || '')) {
      patch.materials = f.materials
      patch.materialsNote = f.materials ? f.materialsNote.trim() : ''
    }
    updateJob(job.id, patch)
    setDirty(false)
    onClose()
  }

  const live = jobs.find((j) => j.id === job.id) || job
  const po = jobPO(live, clients) // shared project/service PO, else the job's own
  // a recurring service / multi-day project gets its shared PO from the database the
  // first time one of its job cards is opened (one-offs already have their own)
  const group = groupFor(live, clients)
  const needsServicePO = (group.kind === 'recurring' || group.legacy) && group.line.poNumber == null
  useEffect(() => { if (needsServicePO) ensureServicePO(live.clientId, group.line.id) }, [job.id, needsServicePO])
  const copyPO = () => {
    try { navigator.clipboard.writeText(fmtPO(po)); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch (e) { /* ignore */ }
  }

  const gcal = googleCalendarUrl({
    title: `${client?.name || 'Job'} — ${f.title}`,
    dateISO: f.date, time: f.time, durationMin: Number(f.duration) || 60,
    details: `${f.title}${po != null ? `\n${fmtPO(po)}` : ''}${f.notes ? `\n${f.notes}` : ''}\nClient: ${client?.contact || ''} ${client?.phone || ''}\nAmount: ${money(Number(f.amount) || 0)}`,
    location: client?.address || '',
  })
  return (
    <div className="overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            {onOpenClient && client ? (
              <button type="button" className="title-link" onClick={() => { onOpenClient(client.id); onClose() }} title="Open client profile">
                <span className="card-title">{client.name}</span> <Icon.external style={{ width: 15, height: 15, color: 'var(--muted)', verticalAlign: '-2px' }} />
              </button>
            ) : (
              <div className="card-title">{client?.name}</div>
            )}
            {client?.address && (
              <a className="addr-link" href={directionsUrl(client.address)} target="_blank" rel="noreferrer" title="Open in Apple Maps">
                <Icon.pin style={{ width: 12, height: 12, verticalAlign: '-1px' }} /> {client.address}
              </a>
            )}
            {po != null && f.type !== 'estimate' && (
              <button type="button" className="po-chip" onClick={copyPO} title="Copy — give this PO at checkout (Home Depot, Lowe's, SiteOne)">
                {fmtPO(po)} <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            )}
          </div>
          <button className="icon-btn" onClick={onClose}><Icon.x /></button>
        </div>
        <div className="modal-body">
          <div className="field"><label>Job description</label><input value={f.title} onChange={set('title')} placeholder="e.g. Lawn Maintenance" /></div>
          <div className="field">
            <label>Job type</label>
            <div className="seg">
              <button type="button" className={f.type === 'recurring' ? 'on' : ''} onClick={() => setType('recurring')}><Icon.repeat style={{ width: 14, height: 14, verticalAlign: '-2px', marginRight: 6 }} />Recurring</button>
              <button type="button" className={f.type === 'project' ? 'on' : ''} onClick={() => setType('project')}><Icon.briefcase style={{ width: 14, height: 14, verticalAlign: '-2px', marginRight: 6 }} />One-off</button>
              <button type="button" className={f.type === 'estimate' ? 'on' : ''} onClick={() => setType('estimate')}><Icon.quote style={{ width: 14, height: 14, verticalAlign: '-2px', marginRight: 6 }} />Estimate</button>
            </div>
            {f.type === 'estimate' && <div className="page-sub" style={{ marginTop: 6, fontSize: 12 }}>Estimates are a calendar block only — they don't count as revenue.</div>}
          </div>
          <div className="field-row">
            <div className="field"><label>Date</label><input type="date" value={f.date} onChange={set('date')} /></div>
            <div className="field"><label>Start time</label><input type="time" value={f.time} onChange={set('time')} /></div>
          </div>
          {f.type === 'estimate' ? (
            <div className="field"><label>Duration (hours)</label><HoursField minutes={Number(f.duration) || 0} onMinutes={(m) => { setF((p) => ({ ...p, duration: m })); setDirty(true) }} /></div>
          ) : (
            <div className="field-row">
              <div className="field"><label>Duration (hours)</label><HoursField minutes={Number(f.duration) || 0} onMinutes={(m) => { setF((p) => ({ ...p, duration: m })); setDirty(true) }} /></div>
              <div className="field"><label>Amount</label><input type="number" step="0.01" value={f.amount} onChange={set('amount')} /></div>
            </div>
          )}
          <div className="field"><label>Notes</label><textarea value={f.notes} onChange={set('notes')} rows={3} placeholder="e.g. mulch the front beds, pull weeds in back, gate code 1234" /></div>
          {f.type !== 'estimate' && (
            <MaterialsField status={f.materials} note={f.materialsNote}
              onStatus={(materials) => { setF((p) => ({ ...p, materials })); setDirty(true) }}
              onNote={(materialsNote) => { setF((p) => ({ ...p, materialsNote })); setDirty(true) }} />
          )}
          {job.recurring && <div className="detail-row" style={{ color: 'var(--green)', borderBottom: 'none', paddingTop: 0 }}><Icon.repeat /> <span>Auto-generated recurring visit</span></div>}
          {f.type !== 'estimate' && <JobBilling jobId={job.id} dirty={dirty} />}
          {f.type !== 'estimate' && <JobCosts jobId={job.id} />}
          {client?.address && (
            <a className="btn btn-primary btn-sm" href={directionsUrl(client.address)} target="_blank" rel="noreferrer" style={{ width: '100%', justifyContent: 'center', marginTop: 8 }}><Icon.navigation /> Directions</a>
          )}
          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
            <a className="btn btn-ghost btn-sm" href={gcal} target="_blank" rel="noreferrer" style={{ flex: 1, justifyContent: 'center' }}><Icon.calendar /> Google Calendar</a>
            <button className="btn btn-ghost btn-sm" onClick={() => downloadICS({ title: `${client?.name} — ${f.title}`, dateISO: f.date, time: f.time, durationMin: Number(f.duration) || 60, location: client?.address })}><Icon.download /> .ics</button>
          </div>
        </div>
        <div className="modal-foot" style={{ justifyContent: 'space-between' }}>
          <button className="btn btn-ghost btn-sm" style={{ color: 'var(--danger)' }} onClick={() => onDelete(job.id)}><Icon.trash /> Delete</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost" onClick={onClose}>Close</button>
            <button className="btn btn-primary" onClick={save} disabled={!dirty}>{dirty ? 'Save changes' : 'Saved'}</button>
          </div>
        </div>
      </div>
    </div>
  )
}
