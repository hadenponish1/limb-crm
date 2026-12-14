import { useState } from 'react'
import { Icon } from '../components/icons'
import { Kpi } from '../components/ui'
import ExpenseModal from '../components/ExpenseModal'
import CardPanel from '../components/CardPanel'
import { money, money2 } from '../lib/format'
import { fmtDate, fmtPO } from '../lib/format'
import { freqLabel } from '../lib/store'
import { HOUSE_PO, jobPO, lineLabel } from '../lib/costing'
import {
  EXPENSE_CATEGORIES, categoryColor, expenseMonthly,
  monthlyRecurringExpense, expensesThisMonth, categoryTotalsYTD,
} from '../lib/expenses'

const CARD_FILTER = { id: 'card', label: 'From card' }
const TYPE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'oneoff', label: 'One-off' },
  { id: 'recurring', label: 'Recurring' },
]

function CatBadge({ category }) {
  const c = categoryColor(category)
  return <span className="badge" style={{ background: c + '22', color: c, fontWeight: 600 }}>{category || 'Uncategorized'}</span>
}

// Card charges arrive with a guessed category, so it can be fixed right in the list.
function CatPicker({ expense, onPick }) {
  const c = categoryColor(expense.category)
  return (
    <select className="cat-pick" style={{ background: c + '22', color: c }} value={expense.category || 'Other'} aria-label={`Category for ${expense.vendor}`} onChange={(e) => onPick(e.target.value)}>
      {EXPENSE_CATEGORIES.map((x) => <option key={x}>{x}</option>)}
    </select>
  )
}

export default function Expenses({ clients = [], jobs = [], expenses = [], addExpense, updateExpense, deleteExpense, onOpenClient }) {
  const [type, setType] = useState('all')
  const [cat, setCat] = useState('all')
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' })
  const [modal, setModal] = useState(null) // { editing }

  const byClient = Object.fromEntries(clients.map((c) => [c.id, c]))
  const byJob = Object.fromEntries(jobs.map((j) => [j.id, j]))
  const [copied, setCopied] = useState(false)
  const copyHouse = () => { try { navigator.clipboard.writeText(fmtPO(HOUSE_PO)); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch (e) { /* ignore */ } }

  const mre = monthlyRecurringExpense(expenses)
  const thisMonth = expensesThisMonth(expenses)
  const catYTD = categoryTotalsYTD(expenses)
  const expYTD = catYTD.reduce((s, r) => s + r.value, 0)

  const rows = expenses
    .filter((e) => type === 'all' || (type === 'card' ? e.bankTxId : type === 'recurring' ? e.recurring : !e.recurring))
    .filter((e) => cat === 'all' || (e.category || 'Other') === cat)

  const sorted = [...rows].sort((a, b) => {
    const dir = sort.dir === 'asc' ? 1 : -1
    if (sort.key === 'amount') return dir * ((Number(a.amount) || 0) - (Number(b.amount) || 0))
    if (sort.key === 'category') return dir * String(a.category || '').localeCompare(String(b.category || ''))
    return dir * String(a.date || '').localeCompare(String(b.date || ''))
  })

  // Later charges from the same store follow the correction; offer to fix the earlier ones too.
  const recategorize = (e, category) => {
    const same = expenses.filter((x) => x.id !== e.id && x.bankTxId && x.vendor === e.vendor && x.category === e.category)
    updateExpense(e.id, { category })
    if (same.length && window.confirm(`Change ${same.length === 1 ? `the other ${e.vendor} charge` : `the other ${same.length} ${e.vendor} charges`} to ${category} too?`)) same.forEach((x) => updateExpense(x.id, { category }))
  }

  const del = (e) => { if (window.confirm(`Delete this expense (${e.vendor || e.category} · ${money2(e.amount)})?`)) deleteExpense(e.id) }

  const th = (key, label, align) => (
    <th onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))}
      style={{ cursor: 'pointer', userSelect: 'none', textAlign: align || 'left', whiteSpace: 'nowrap' }}>
      {label}{sort.key === key ? <span style={{ color: 'var(--muted)' }}> {sort.dir === 'asc' ? '▲' : '▼'}</span> : ''}
    </th>
  )

  return (
    <div className="stack">
      <div className="grid kpi-grid">
        <Kpi label="Expenses this month" value={money(thisMonth)} icon="receipt" meta={<span style={{ color: 'var(--muted)' }}>one-off + recurring</span>} />
        <Kpi label="Recurring / month" value={money(mre)} icon="repeat" meta={<span style={{ color: 'var(--muted)' }}>≈ {money(mre * 12)}/yr overhead</span>} />
        <Kpi label="Expenses YTD" value={money(expYTD)} icon="dollar" meta={<span style={{ color: 'var(--muted)' }}>this calendar year</span>} />
        <Kpi label="Top category" value={catYTD[0]?.name || '—'} icon="tag" meta={<span style={{ color: 'var(--muted)' }}>{catYTD[0] ? `${money(catYTD[0].value)} YTD` : 'no spend yet'}</span>} />
      </div>

      <CardPanel />

      <div className="card card-pad" style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', fontSize: 13 }}>
        <span><b>House PO</b> for overhead (gas, trimmer string, equipment, anything not for one job):</span>
        <button type="button" className="po-chip" style={{ marginTop: 0 }} onClick={copyHouse} title="Copy — give this at checkout for overhead purchases">
          {fmtPO(HOUSE_PO)} <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>

      <div className="card">
        <div className="card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div className="seg seg-tabs">
              {[...TYPE_FILTERS, ...(expenses.some((e) => e.bankTxId) ? [CARD_FILTER] : [])].map((f) => <button key={f.id} className={type === f.id ? 'on' : ''} onClick={() => setType(f.id)}>{f.label}</button>)}
            </div>
            <select value={cat} onChange={(e) => setCat(e.target.value)} style={{ maxWidth: 200 }}>
              <option value="all">All categories</option>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <button className="btn btn-primary" onClick={() => setModal({ editing: null })}><Icon.plus /> New expense</button>
        </div>
        <div style={{ padding: '0 12px 12px', overflowX: 'auto' }}>
          <table className="tbl">
            <thead>
              <tr>
                {th('date', 'Date')}
                <th>Description</th>
                {th('category', 'Category')}
                <th>Linked to</th>
                {th('amount', 'Amount', 'right')}
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((e) => {
                const client = e.clientId ? byClient[e.clientId] : null
                const job = e.jobId ? byJob[e.jobId] : null
                const line = e.serviceId ? client?.services?.find((x) => x.id === e.serviceId) : null
                // a job-linked expense uses that job's PO (one-offs have their own); otherwise the service's
                const po = job ? jobPO(job, clients) : line?.poNumber ?? null
                const what = job ? fmtDate(job.date) : line ? lineLabel(line) : ''
                return (
                  <tr key={e.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {fmtDate(e.date)}
                      {e.recurring && <span className="badge recurring" style={{ marginLeft: 8 }}><Icon.repeat style={{ width: 11, height: 11 }} /> {freqLabel(e.frequency)}</span>}
                    </td>
                    <td>{e.vendor || <span style={{ color: 'var(--muted)' }}>—</span>}{(e.note || e.quantity || e.bankTxId) && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{[e.bankTxId ? (e.amount < 0 ? 'Card refund' : 'Card charge') : '', e.quantity ? (e.category === 'Dump / Disposal' ? `${e.quantity} trip${e.quantity !== 1 ? 's' : ''}` : `×${e.quantity}`) : '', e.note].filter(Boolean).join(' · ')}</div>}</td>
                    <td>{e.bankTxId ? <CatPicker expense={e} onPick={(c) => recategorize(e, c)} /> : <CatBadge category={e.category} />}</td>
                    <td>
                      {client ? (
                        <span className={onOpenClient ? '' : ''} onClick={onOpenClient ? () => onOpenClient(client.id) : undefined} style={onOpenClient ? { cursor: 'pointer', color: 'var(--green)', fontWeight: 600 } : undefined}>
                          {client.name}{(po != null || what) ? <span style={{ color: 'var(--muted)', fontWeight: 400 }}> · {[po != null ? fmtPO(po) : '', what].filter(Boolean).join(' · ')}</span> : ''}
                        </span>
                      ) : <span style={{ color: 'var(--muted)' }}>Overhead{!e.recurring ? ` · ${fmtPO(HOUSE_PO)}` : ''}</span>}
                    </td>
                    <td className="money" style={{ textAlign: 'right' }}>
                      {money2(e.amount)}
                      {e.recurring && <div style={{ fontSize: 12, color: 'var(--muted)' }}>≈ {money(expenseMonthly(e))}/mo</div>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                        <button className="icon-btn" title="Edit" onClick={() => setModal({ editing: e })}><Icon.pencil style={{ width: 16, height: 16 }} /></button>
                        <button className="icon-btn" title="Delete" onClick={() => del(e)}><Icon.trash style={{ width: 16, height: 16 }} /></button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {sorted.length === 0 && (
                <tr><td colSpan={6} className="empty" style={{ padding: 34 }}>No expenses{type !== 'all' || cat !== 'all' ? ' match this filter' : ' logged yet. Click “New expense” to start tracking costs.'}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {catYTD.length > 0 && (
        <div className="card card-pad">
          <div className="card-head"><div className="card-title">Spend by category · YTD</div></div>
          <div className="stack" style={{ gap: 10, marginTop: 6 }}>
            {catYTD.map((r) => {
              const pct = expYTD ? Math.round((r.value / expYTD) * 100) : 0
              return (
                <div key={r.name} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 150, fontSize: 13, flexShrink: 0 }}>{r.name}</div>
                  <div style={{ flex: 1, height: 10, borderRadius: 5, background: '#eee6d6', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.max(0, pct)}%`, height: '100%', background: categoryColor(r.name) }} />
                  </div>
                  <div className="money" style={{ width: 90, textAlign: 'right', fontSize: 13 }}>{money(r.value)}</div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {modal && <ExpenseModal clients={clients} jobs={jobs} editing={modal.editing} onClose={() => setModal(null)} addExpense={addExpense} updateExpense={updateExpense} />}
    </div>
  )
}
