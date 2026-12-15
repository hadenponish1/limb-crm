import { useMemo, useState } from 'react'
import { Icon } from '../components/icons'
import { Kpi } from '../components/ui'
import ExpenseModal from '../components/ExpenseModal'
import CardPanel from '../components/CardPanel'
import TagPicker from '../components/TagPicker'
import { money, money2 } from '../lib/format'
import { fmtDate, fmtPO } from '../lib/format'
import { freqLabel } from '../lib/store'
import { HOUSE_PO, currentTag, tagOptions } from '../lib/costing'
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
const LINK_FILTERS = [
  { id: 'all', label: 'Any PO or account' },
  { id: 'house', label: 'Overhead only' },
  { id: 'client', label: 'Tied to a client' },
]

function CatPicker({ expense, onPick }) {
  const c = categoryColor(expense.category)
  const known = EXPENSE_CATEGORIES.includes(expense.category)
  return (
    <select className="cat-pick" style={{ background: c + '1f', color: c }} value={expense.category || 'Other'} aria-label={`Category for ${expense.vendor || 'this expense'}`} onChange={(e) => onPick(e.target.value)}>
      {!known && expense.category && <option>{expense.category}</option>}
      {EXPENSE_CATEGORIES.map((x) => <option key={x}>{x}</option>)}
    </select>
  )
}

const CardGlyph = () => (
  <svg className="exp-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-label="From card">
    <rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="M2.5 10h19M6.5 15h4" />
  </svg>
)

export default function Expenses({ clients = [], jobs = [], expenses = [], addExpense, updateExpense, deleteExpense, onOpenClient }) {
  const [type, setType] = useState('all')
  const [cat, setCat] = useState('all')
  const [link, setLink] = useState('all')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState({ key: 'date', dir: 'desc' })
  const [modal, setModal] = useState(null) // { editing }

  const options = useMemo(() => tagOptions({ clients, jobs }), [clients, jobs])
  const tags = useMemo(() => new Map(expenses.map((e) => [e.id, currentTag(e, { clients, jobs })])), [expenses, clients, jobs])
  const [copied, setCopied] = useState(false)
  const copyHouse = () => { try { navigator.clipboard.writeText(fmtPO(HOUSE_PO)); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch (e) { /* ignore */ } }

  const mre = monthlyRecurringExpense(expenses)
  const thisMonth = expensesThisMonth(expenses)
  const catYTD = categoryTotalsYTD(expenses)
  const expYTD = catYTD.reduce((s, r) => s + r.value, 0)

  // Search matches the store, note, category, PO, client, job and amount ("lowes", "1043", "42.10").
  const words = q.toLowerCase().replace(/[’']/g, '').split(/\s+/).filter(Boolean)
  const matches = (e) => {
    if (!words.length) return true
    const t = tags.get(e.id)
    const hay = [e.vendor, e.note, e.category, t.client, t.title, t.po != null ? `po-${t.po} po${t.po} ${t.po}` : '', money2(e.amount), String(e.amount)]
      .join(' ').toLowerCase().replace(/[’']/g, '')
    return words.every((w) => hay.includes(w))
  }
  const rows = expenses
    .filter((e) => type === 'all' || (type === 'card' ? e.bankTxId : type === 'recurring' ? e.recurring : !e.recurring))
    .filter((e) => cat === 'all' || (e.category || 'Other') === cat)
    .filter((e) => link === 'all' || (link === 'house' ? !e.clientId : !!e.clientId))
    .filter(matches)
  const filtered = type !== 'all' || cat !== 'all' || link !== 'all' || words.length > 0
  const rowsTotal = rows.reduce((s, e) => s + (Number(e.amount) || 0), 0)

  const sorted = [...rows].sort((a, b) => {
    const dir = sort.dir === 'asc' ? 1 : -1
    if (sort.key === 'amount') return dir * ((Number(a.amount) || 0) - (Number(b.amount) || 0))
    if (sort.key === 'category') return dir * String(a.category || '').localeCompare(String(b.category || ''))
    return dir * String(a.date || '').localeCompare(String(b.date || ''))
  })

  // Later card charges from the same store follow the correction; offer to fix the earlier ones too.
  const recategorize = (e, category) => {
    if (!e.bankTxId) return updateExpense(e.id, { category })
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
        <div className="exp-toolbar">
          <label className="exp-search">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search store, PO, client, amount…" aria-label="Search expenses"
              onKeyDown={(e) => { if (e.key === 'Escape') setQ('') }} />
          </label>
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Category">
            <option value="all">All categories</option>
            {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <select value={link} onChange={(e) => setLink(e.target.value)} aria-label="PO or account">
            {LINK_FILTERS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
          </select>
          <button className="btn btn-primary exp-new" onClick={() => setModal({ editing: null })}><Icon.plus /> New expense</button>
        </div>
        <div className="exp-subbar">
          <div className="seg seg-tabs exp-types">
            {[...TYPE_FILTERS, ...(expenses.some((e) => e.bankTxId) ? [CARD_FILTER] : [])].map((f) => <button key={f.id} className={type === f.id ? 'on' : ''} onClick={() => setType(f.id)}>{f.label}</button>)}
          </div>
          <div className="exp-count">
            {rows.length} {rows.length === 1 ? 'expense' : 'expenses'}{rows.length > 0 && <> · <b>{money2(rowsTotal)}</b></>}
            {filtered && <button type="button" className="linklike" onClick={() => { setQ(''); setType('all'); setCat('all'); setLink('all') }}>Clear filters</button>}
          </div>
        </div>
        <div className="exp-scroll">
          <table className="tbl exp-tbl">
            <colgroup>
              <col style={{ width: 86 }} /><col /><col style={{ width: 172 }} /><col style={{ width: 236 }} /><col style={{ width: 108 }} /><col style={{ width: 72 }} />
            </colgroup>
            <thead>
              <tr>
                {th('date', 'Date')}
                <th>Description</th>
                {th('category', 'Category')}
                <th>PO or account</th>
                {th('amount', 'Amount', 'right')}
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((e) => {
                const t = tags.get(e.id)
                const extra = [
                  e.recurring ? freqLabel(e.frequency) : '',
                  e.bankTxId && e.amount < 0 ? 'Refund' : '',
                  e.quantity ? (e.category === 'Dump / Disposal' ? `${e.quantity} trip${e.quantity !== 1 ? 's' : ''}` : `×${e.quantity}`) : '',
                  e.note,
                ].filter(Boolean).join(' · ')
                return (
                  <tr key={e.id}>
                    <td className="exp-date">{fmtDate(e.date)}</td>
                    <td className="exp-desc" title={[e.vendor, extra].filter(Boolean).join(' · ')}>
                      {e.recurring ? <Icon.repeat className="exp-ico" aria-label="Recurring" /> : e.bankTxId ? <CardGlyph /> : null}
                      <span className="exp-vendor">{e.vendor || '—'}</span>
                      {extra && <span className="exp-extra">{extra}</span>}
                    </td>
                    <td><CatPicker expense={e} onPick={(c) => recategorize(e, c)} /></td>
                    <td>
                      <TagPicker options={options} tag={t} date={e.date} label={`PO or account for ${e.vendor || 'this expense'}`}
                        isSelected={(o) => o.kind === 'house' ? t.kind === 'house'
                          : o.kind === 'account' ? t.kind === 'account' && o.link.clientId === e.clientId
                          : t.kind === 'po' && o.po === t.po && o.link.clientId === e.clientId}
                        onPick={(l) => updateExpense(e.id, l)}
                        onOpenClient={e.clientId && onOpenClient ? () => onOpenClient(e.clientId) : null} />
                    </td>
                    <td className="money exp-amt">
                      {money2(e.amount)}
                      {e.recurring && <span className="exp-permo">≈ {money(expenseMonthly(e))}/mo</span>}
                    </td>
                    <td>
                      <div className="exp-actions">
                        <button className="icon-btn" title="Edit" aria-label="Edit" onClick={() => setModal({ editing: e })}><Icon.pencil style={{ width: 15, height: 15 }} /></button>
                        <button className="icon-btn" title="Delete" aria-label="Delete" onClick={() => del(e)}><Icon.trash style={{ width: 15, height: 15 }} /></button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {sorted.length === 0 && (
                <tr><td colSpan={6} className="empty" style={{ padding: 34, height: 'auto', whiteSpace: 'normal' }}>
                  {words.length ? <>Nothing matches “{q}”{type !== 'all' || cat !== 'all' || link !== 'all' ? ' with these filters' : ''}.</>
                    : filtered ? 'No expenses match these filters.' : 'No expenses logged yet. Click “New expense” to start tracking costs.'}
                </td></tr>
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
