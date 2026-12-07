import { useState } from 'react'
import { Icon } from './icons'
import { useStore, isoLocal } from '../lib/store'
import { money2, fmtDate, fmtPO } from '../lib/format'
import { EXPENSE_CATEGORIES, categoryColor } from '../lib/expenses'
import { costScope, jobPO, lineLabel } from '../lib/costing'

const STORES = ['Home Depot', "Lowe's", 'SiteOne']
const DUMP_CAT = 'Dump / Disposal'

// Remembered per device: your usual dump fee and site, so a dump trip is one tap.
const remember = (k, fallback) => { try { return localStorage.getItem(k) ?? fallback } catch { return fallback } }
const keep = (k, v) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } }

const nextDay = (iso) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + 1); return isoLocal(d) }

// Costs section of the job card. A recurring visit covers every visit of its service, a day
// of a multi-day project covers every day, and a one-off covers just itself — each with one
// PO. Costs are logged on the day you bought them and roll up here, measured against the
// job card amounts: price − costs = profit. Each entry is a normal expense, so it also
// counts in the Expenses tab and net profit.
export default function JobCosts({ jobId }) {
  const { jobs, clients, expenses = [], addExpense, deleteExpense, addJob, updateJob } = useStore()
  const [adding, setAdding] = useState(null) // 'expense' | 'dump' | 'day' | 'group' | null
  const [f, setF] = useState({})
  const [added, setAdded] = useState('')
  const job = jobs.find((j) => j.id === jobId)
  if (!job || job.type === 'estimate') return null

  const { kind, line, group, legacy, costs, total, price, priceLabel, dayIndex, dayCount, dayOf, scopeJobs } = costScope(job, { clients, jobs, expenses })
  const profit = price - total
  const margin = price > 0 ? Math.round((profit / price) * 100) : null
  const title = kind === 'project' ? 'Project costs' : kind === 'recurring' ? 'Service costs' : 'Job costs'
  const subtitle = kind === 'project' ? `${scopeJobs[0]?.title || lineLabel(line)} · Day ${dayIndex} of ${dayCount}` : kind === 'recurring' ? `${lineLabel(line)} · all visits` : ''

  // Multi-day projects: every day carries the project's PO in po_group. A one-off that
  // starts a project uses its own PO, so a PO you've already handed out stays the same.
  const projectPO = kind === 'project' ? group : kind === 'job' ? job.poNumber : null
  const canGroup = projectPO != null && job.type !== 'recurring'
  const tagDays = () => scopeJobs.forEach((j) => { if (j.poGroup !== projectPO) updateJob(j.id, { poGroup: projectPO }) })
  const inScope = new Set(scopeJobs.map((j) => j.id))
  const candidates = jobs
    .filter((j) => j.clientId === job.clientId && !inScope.has(j.id) && j.type !== 'recurring' && j.type !== 'estimate')
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const isOwnerDay = kind === 'project' && job.poNumber === projectPO

  const removeDay = () => {
    const rest = scopeJobs.filter((j) => j.id !== job.id)
    if (!window.confirm(`Take this day out of the project? It goes back to its own PO (${fmtPO(job.poNumber)}).`)) return
    updateJob(job.id, { poGroup: null })
    // a project left with only its original day is just a one-off again
    if (rest.length === 1 && rest[0].poNumber === projectPO) updateJob(rest[0].id, { poGroup: null })
  }

  const open = (k) => {
    setAdding(k); setAdded('')
    if (k === 'dump') setF({ trips: '1', fee: remember('limb:dumpFee', ''), site: remember('limb:dumpSite', ''), date: job.date })
    else if (k === 'day') setF({ date: nextDay(scopeJobs[scopeJobs.length - 1]?.date || job.date), time: job.time || '08:00' })
    else if (k === 'group') setF({ sel: [] })
    else setF({ amount: '', category: 'Materials', vendor: '', date: isoLocal(new Date()), note: '' })
  }
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }))
  const base = { clientId: job.clientId, serviceId: (kind === 'recurring' || legacy) ? line.id : null, jobId: job.id, recurring: false, frequency: null }

  const save = (e) => {
    e.preventDefault()
    if (adding === 'day') {
      // $0 so the project isn't counted twice; the amount lives on the day you invoice
      tagDays()
      addJob({ clientId: job.clientId, serviceId: job.serviceId ?? null, title: job.title, date: f.date, time: f.time, duration: job.duration || 60, amount: 0, type: 'project', notes: '', poGroup: projectPO })
      setAdded(`Day ${dayCount + 1} added for ${fmtDate(f.date)}.`)
    } else if (adding === 'group') {
      if (!f.sel.length) return
      tagDays()
      f.sel.forEach((id) => updateJob(id, { poGroup: projectPO }))
      setAdded(`Grouped ${f.sel.length} job${f.sel.length !== 1 ? 's' : ''} into ${fmtPO(projectPO)}.`)
    } else if (adding === 'dump') {
      const trips = Math.max(1, Math.round(Number(f.trips) || 1))
      const fee = Number(f.fee) || 0
      addExpense({ ...base, amount: Math.round(trips * fee * 100) / 100, category: DUMP_CAT, date: f.date, vendor: f.site.trim() || 'Dump', note: '', quantity: trips })
      keep('limb:dumpFee', String(f.fee || '')); keep('limb:dumpSite', f.site.trim())
    } else {
      addExpense({ ...base, amount: Number(f.amount) || 0, category: f.category, date: f.date, vendor: f.vendor.trim(), note: f.note.trim(), quantity: null })
    }
    setAdding(null)
  }

  return (
    <div className="billing">
      <div className="billing-head">
        <span className="section-label" style={{ margin: 0 }}>{title}</span>
        {costs.length > 0 && <span className="money" style={{ fontSize: 13 }}>{money2(total)}</span>}
      </div>
      {subtitle && <div className="billing-note" style={{ marginTop: -4 }}>{subtitle}</div>}

      {costs.length === 0 && !adding && <div className="billing-note">No costs logged yet. Add materials, dump trips, or other spend{kind === 'job' ? ' for this job' : kind === 'project' ? ' on any day of this project' : ' for this service'}.</div>}
      {costs.map((e) => (
        <div key={e.id} className="cost-row">
          <span className="cost-dot" style={{ background: categoryColor(e.category) }} />
          <span className="cost-what">
            <b>{e.vendor || e.category}</b>
            <span className="cost-sub">
              {fmtDate(e.date)}{kind === 'project' && dayOf[e.jobId] ? ` · Day ${dayOf[e.jobId]}` : ''} · {e.category}
              {e.category === DUMP_CAT && e.quantity ? ` · ${e.quantity} trip${e.quantity !== 1 ? 's' : ''}` : e.quantity ? ` · ×${e.quantity}` : ''}
              {e.note ? ` · ${e.note}` : ''}
            </span>
          </span>
          <span className="money">{money2(e.amount)}</span>
          <button type="button" className="icon-btn" title="Remove" onClick={() => { if (window.confirm(`Remove ${e.vendor || e.category} (${money2(e.amount)})?`)) deleteExpense(e.id) }}>
            <Icon.trash style={{ width: 14, height: 14 }} />
          </button>
        </div>
      ))}

      {adding ? (
        <form className="pay-picker" onSubmit={save}>
          {adding === 'group' ? (
            <>
              <span>Group other jobs into this project ({fmtPO(projectPO)})</span>
              {candidates.length === 0
                ? <span className="billing-note" style={{ fontWeight: 400 }}>No other one-off jobs for this client.</span>
                : (
                  <div className="group-list">
                    {candidates.map((j) => {
                      const on = f.sel.includes(j.id)
                      return (
                        <label key={j.id} className="group-row">
                          <input type="checkbox" checked={on} onChange={() => setF((p) => ({ ...p, sel: on ? p.sel.filter((x) => x !== j.id) : [...p.sel, j.id] }))} />
                          <span className="cost-what"><b>{j.title || 'Job'}</b><span className="cost-sub">{fmtDate(j.date)} · now {fmtPO(jobPO(j, clients))}</span></span>
                          <span className="money">{money2(j.amount)}</span>
                        </label>
                      )
                    })}
                  </div>
                )}
              <span className="billing-note" style={{ fontWeight: 400 }}>Checked jobs become days of this project and use {fmtPO(projectPO)}. Costs already logged on them come along, and receipts with their old PO still find the project.</span>
            </>
          ) : adding === 'day' ? (
            <>
              <span>{kind === 'project' ? 'Add another day to this project' : 'Make this a multi-day project: add day 2'}</span>
              <div className="field-row" style={{ marginBottom: 0 }}>
                <div className="field"><label>Date</label><input type="date" value={f.date} onChange={set('date')} required autoFocus /></div>
                <div className="field"><label>Start time</label><input type="time" value={f.time} onChange={set('time')} /></div>
              </div>
              <span className="billing-note" style={{ fontWeight: 400 }}>Same PO, same length as this day. It's added at $0 so the project isn't counted twice. Put the amount on the day you invoice.</span>
            </>
          ) : adding === 'dump' ? (
            <>
              <span>Dump trip</span>
              <div className="field-row" style={{ marginBottom: 0 }}>
                <div className="field"><label>Trips</label><input type="number" min="1" step="1" value={f.trips} onChange={set('trips')} required autoFocus /></div>
                <div className="field"><label>Fee per trip</label><input type="number" min="0" step="0.01" value={f.fee} onChange={set('fee')} placeholder="0" required /></div>
              </div>
              <div className="field-row" style={{ marginBottom: 0 }}>
                <div className="field"><label>Dump site</label><input value={f.site} onChange={set('site')} placeholder="e.g. County transfer station" /></div>
                <div className="field"><label>Date</label><input type="date" value={f.date} onChange={set('date')} required /></div>
              </div>
              <span className="billing-note" style={{ fontWeight: 400 }}>Total: {money2((Math.max(1, Math.round(Number(f.trips) || 1))) * (Number(f.fee) || 0))}</span>
            </>
          ) : (
            <>
              <span>Expense</span>
              <div className="field-row" style={{ marginBottom: 0 }}>
                <div className="field"><label>Amount</label><input type="number" min="0" step="0.01" value={f.amount} onChange={set('amount')} placeholder="0" required autoFocus /></div>
                <div className="field"><label>Category</label>
                  <select value={f.category} onChange={set('category')}>{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select>
                </div>
              </div>
              <div className="field-row" style={{ marginBottom: 0 }}>
                <div className="field"><label>Store / vendor</label><input list="job-cost-stores" value={f.vendor} onChange={set('vendor')} placeholder="Home Depot, Lowe's, SiteOne…" /></div>
                <div className="field"><label>Date</label><input type="date" value={f.date} onChange={set('date')} required /></div>
              </div>
              <datalist id="job-cost-stores">{STORES.map((s) => <option key={s} value={s} />)}</datalist>
              <div className="field" style={{ marginBottom: 0 }}><label>Note <span style={{ color: 'var(--muted)', fontWeight: 400 }}>(optional)</span></label><input value={f.note} onChange={set('note')} placeholder="e.g. 12 bags mulch, landscape fabric" /></div>
            </>
          )}
          <div className="pay-picker-btns">
            <button type="submit" className="btn btn-sm btn-primary" disabled={adding === 'group' && !f.sel?.length}>{adding === 'group' ? `Group ${f.sel?.length || ''}`.trim() : 'Add'}</button>
            <button type="button" className="linklike" onClick={() => setAdding(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="billing-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open('expense')}><Icon.plus /> Expense</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open('dump')}><Icon.plus /> Dump trip</button>
          {canGroup && <button type="button" className="btn btn-ghost btn-sm" onClick={() => open('day')}><Icon.calendar /> Add day</button>}
          {canGroup && <button type="button" className="btn btn-ghost btn-sm" onClick={() => open('group')}><Icon.briefcase /> Group days</button>}
        </div>
      )}
      {kind === 'project' && !legacy && dayCount > 1 && !adding && (
        isOwnerDay
          ? <div className="billing-note">This project uses this day's PO, so it can't be removed while other days are in it. Remove those days first.</div>
          : <button type="button" className="linklike" style={{ alignSelf: 'flex-start', fontSize: 12.5 }} onClick={removeDay}>Remove this day from the project</button>
      )}
      {added && <div className="billing-note" style={{ color: 'var(--green)' }}>{added}</div>}

      {(costs.length > 0 || price > 0) && (
        <div className="cost-summary">
          <span>{priceLabel} <b>{money2(price)}</b></span>
          <span>− Costs <b>{money2(total)}</b></span>
          <span>= Profit <b style={{ color: profit < 0 ? '#9a3b2e' : 'var(--green)' }}>{money2(profit)}</b>{margin != null && <span style={{ color: 'var(--muted)' }}> ({margin}%)</span>}</span>
        </div>
      )}
    </div>
  )
}
