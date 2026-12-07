import { useState } from 'react'
import { Icon } from './icons'
import { useStore, isoLocal } from '../lib/store'
import { money2 } from '../lib/format'
import { EXPENSE_CATEGORIES, categoryColor } from '../lib/expenses'

const STORES = ['Home Depot', "Lowe's", 'SiteOne']
const DUMP_CAT = 'Dump / Disposal'

// Remembered per device: your usual dump fee and site, so a dump trip is one tap.
const remember = (k, fallback) => { try { return localStorage.getItem(k) ?? fallback } catch { return fallback } }
const keep = (k, v) => { try { localStorage.setItem(k, v) } catch { /* ignore */ } }

// "Job costs" section of the job card: expenses + dump trips logged against this job,
// and price − costs = profit. Each entry is a normal expense (linked to the job), so it
// also counts in the Expenses tab and net profit.
export default function JobCosts({ jobId }) {
  const { jobs, expenses = [], addExpense, deleteExpense } = useStore()
  const [adding, setAdding] = useState(null) // 'expense' | 'dump' | null
  const [f, setF] = useState({})
  const job = jobs.find((j) => j.id === jobId)
  if (!job || job.type === 'estimate') return null

  const costs = expenses.filter((e) => e.jobId === job.id && !e.recurring).sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const total = costs.reduce((s, e) => s + (Number(e.amount) || 0), 0)
  const price = Number(job.amount) || 0
  const profit = price - total
  const margin = price > 0 ? Math.round((profit / price) * 100) : null

  const open = (kind) => {
    setAdding(kind)
    setF(kind === 'dump'
      ? { trips: '1', fee: remember('limb:dumpFee', ''), site: remember('limb:dumpSite', ''), date: job.date }
      : { amount: '', category: 'Materials', vendor: '', date: isoLocal(new Date()), note: '' })
  }
  const set = (k) => (e) => setF((p) => ({ ...p, [k]: e.target.value }))
  const base = { clientId: job.clientId, jobId: job.id, recurring: false, frequency: null }

  const save = (e) => {
    e.preventDefault()
    if (adding === 'dump') {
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
        <span className="section-label" style={{ margin: 0 }}>Job costs</span>
        {costs.length > 0 && <span className="money" style={{ fontSize: 13 }}>{money2(total)}</span>}
      </div>

      {costs.length === 0 && !adding && <div className="billing-note">No costs logged yet. Add materials, dump trips, or other spend for this job.</div>}
      {costs.map((e) => (
        <div key={e.id} className="cost-row">
          <span className="cost-dot" style={{ background: categoryColor(e.category) }} />
          <span className="cost-what">
            <b>{e.vendor || e.category}</b>
            <span className="cost-sub">
              {e.category}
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
          {adding === 'dump' ? (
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
            <button type="submit" className="btn btn-sm btn-primary">Add</button>
            <button type="button" className="linklike" onClick={() => setAdding(null)}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="billing-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open('expense')}><Icon.plus /> Expense</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open('dump')}><Icon.plus /> Dump trip</button>
        </div>
      )}

      {(costs.length > 0 || price > 0) && (
        <div className="cost-summary">
          <span>Price <b>{money2(price)}</b></span>
          <span>− Costs <b>{money2(total)}</b></span>
          <span>= Profit <b style={{ color: profit < 0 ? '#9a3b2e' : 'var(--green)' }}>{money2(profit)}</b>{margin != null && <span style={{ color: 'var(--muted)' }}> ({margin}%)</span>}</span>
        </div>
      )}
    </div>
  )
}
