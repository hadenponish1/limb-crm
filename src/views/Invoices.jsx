import { useState } from 'react'
import { Icon } from '../components/icons'
import { Kpi } from '../components/ui'
import { PayMethodPicker } from '../components/JobBilling'
import { money, money2, fmtDate } from '../lib/format'
import { activeInvoiceMap, billingBlocker, daysSince, INVOICE_STATUS, methodLabel } from '../lib/billing'

const FILTERS = [
  { id: 'open', label: 'Unpaid' },
  { id: 'paid', label: 'Paid' },
  { id: 'all', label: 'All' },
]

export default function Invoices({ clients, jobs, invoices = [], cloud, createInvoice, recordPayment, markInvoicePaid, voidInvoice, onOpenClient }) {
  const [filter, setFilter] = useState('open')
  const [busyId, setBusyId] = useState(null)
  const [err, setErr] = useState('')
  const [picking, setPicking] = useState(null) // { kind: 'record'|'outside', id, label }

  const byClient = Object.fromEntries(clients.map((c) => [c.id, c]))
  const byJob = Object.fromEntries(jobs.map((j) => [j.id, j]))
  const invByJob = activeInvoiceMap(invoices)

  // completed, billable jobs that don't have an invoice/payment yet
  const ready = jobs
    .filter((j) => j.completedAt && j.type !== 'estimate' && !invByJob[j.id])
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))

  const open = invoices.filter((i) => i.status === 'open')
  const outstanding = open.reduce((s, i) => s + i.amount, 0)
  const ym = new Date().toISOString().slice(0, 7)
  const collected = invoices.filter((i) => i.status === 'paid' && (i.paidAt || '').slice(0, 7) === ym).reduce((s, i) => s + i.amount, 0)
  const readyTotal = ready.reduce((s, j) => s + (Number(j.amount) || 0), 0)

  const list = invoices
    .filter((i) => (filter === 'all' ? true : i.status === filter))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))

  const run = async (id, fn) => {
    setBusyId(id); setErr('')
    try { await fn() } catch (e) { setErr(e.message || 'Something went wrong.') } finally { setBusyId(null); setPicking(null) }
  }
  const send = (job) => {
    const c = byClient[job.clientId]
    const note = cloud ? 'Stripe will email it right away.' : 'Demo mode: nothing is actually sent.'
    if (!window.confirm(`Send an invoice for ${money2(job.amount)} to ${c?.email}?\n\n${note}`)) return
    run(job.id, () => createInvoice(job.id))
  }

  const clientLink = (id) => {
    const c = byClient[id]
    if (!c) return <span style={{ color: 'var(--muted)' }}>Deleted client</span>
    return <b onClick={onOpenClient ? () => onOpenClient(id) : undefined} style={onOpenClient ? { cursor: 'pointer', color: 'var(--green)' } : undefined}>{c.name}</b>
  }

  return (
    <div className="stack">
      <div className="grid kpi-grid">
        <Kpi label="Outstanding" value={money(outstanding)} icon="dollar" meta={<span style={{ color: 'var(--muted)' }}>{open.length} unpaid invoice{open.length !== 1 ? 's' : ''}</span>} />
        <Kpi label="Collected this month" value={money(collected)} icon="trend" meta={<span style={{ color: 'var(--muted)' }}>Stripe + cash/check</span>} />
        <Kpi label="Ready to invoice" value={money(readyTotal)} icon="check" meta={<span style={{ color: 'var(--muted)' }}>{ready.length} completed job{ready.length !== 1 ? 's' : ''}</span>} />
      </div>

      {!cloud && (
        <div className="card card-pad" style={{ background: '#fdf3e0', border: '1px solid #f0dcae', color: '#8a5a1e', fontSize: 13 }}>
          Demo mode: invoices here are placeholders. In the live app they're created and emailed through Stripe.
        </div>
      )}
      {err && (
        <div className="billing-err" style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
          <span>{err}</span><button className="linklike" style={{ color: '#9a3b2e' }} onClick={() => setErr('')}>dismiss</button>
        </div>
      )}
      {picking && (
        <PayMethodPicker
          label={picking.kind === 'record' ? `Record payment for ${picking.label} — how were you paid?` : `${picking.label} was paid outside Stripe — how?`}
          onCancel={() => setPicking(null)}
          onPick={(m) => run(picking.id, () => (picking.kind === 'record' ? recordPayment(picking.id, m) : markInvoicePaid(picking.id, m)))}
        />
      )}

      <div className="card">
        <div className="card-pad" style={{ paddingBottom: 4 }}>
          <div className="card-head">
            <div>
              <div className="card-title">Ready to invoice</div>
              <div className="page-sub">Jobs you've marked complete that haven't been billed yet</div>
            </div>
          </div>
        </div>
        <div style={{ padding: '0 12px 12px', overflowX: 'auto' }}>
          <table className="tbl">
            <thead><tr><th>Date</th><th>Client</th><th>Job</th><th style={{ textAlign: 'right' }}>Amount</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {ready.map((j) => {
                const blocker = billingBlocker(j, byClient[j.clientId])
                return (
                  <tr key={j.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(j.date)}</td>
                    <td>{clientLink(j.clientId)}</td>
                    <td>{j.title}{blocker && <div style={{ fontSize: 12, color: 'var(--muted)' }}>{blocker}</div>}</td>
                    <td className="money" style={{ textAlign: 'right' }}>{money2(j.amount)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                        <button className="btn btn-sm btn-primary" disabled={!!blocker || busyId === j.id} title={blocker || 'Email a Stripe invoice'} onClick={() => send(j)}>
                          {busyId === j.id ? 'Sending…' : 'Send invoice'}
                        </button>
                        <button className="btn btn-sm btn-ghost" disabled={busyId === j.id} onClick={() => setPicking({ kind: 'record', id: j.id, label: byClient[j.clientId]?.name || 'this job' })}>Record payment</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
              {ready.length === 0 && <tr><td colSpan={5} className="empty" style={{ padding: 28 }}>Nothing waiting. Mark a job complete from the schedule (✓ in the day view) and it shows up here.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-pad" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div className="card-title">Invoices & payments</div>
          <div className="seg">{FILTERS.map((f) => <button key={f.id} className={filter === f.id ? 'on' : ''} onClick={() => setFilter(f.id)}>{f.label}</button>)}</div>
        </div>
        <div style={{ padding: '0 12px 12px', overflowX: 'auto' }}>
          <table className="tbl">
            <thead><tr><th>Invoice</th><th>Client</th><th>Job</th><th>Status</th><th style={{ textAlign: 'right' }}>Amount</th><th style={{ textAlign: 'right' }}>Actions</th></tr></thead>
            <tbody>
              {list.map((i) => {
                const job = byJob[i.jobId]
                const st = INVOICE_STATUS[i.status] || INVOICE_STATUS.open
                return (
                  <tr key={i.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {i.number || <span style={{ color: 'var(--muted)' }}>{methodLabel(i.method)}</span>}
                      {i.livemode === false && <span className="badge src" style={{ marginLeft: 6 }}>TEST</span>}
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{fmtDate((i.createdAt || '').slice(0, 10))}</div>
                    </td>
                    <td>{clientLink(i.clientId)}</td>
                    <td>{job ? <>{job.title}<div style={{ fontSize: 12, color: 'var(--muted)' }}>{fmtDate(job.date)}</div></> : <span style={{ color: 'var(--muted)' }}>—</span>}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span className={`badge ${st.cls}`}>{st.label}</span>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 3 }}>
                        {i.status === 'open' && `${daysSince(i.createdAt)} day${daysSince(i.createdAt) !== 1 ? 's' : ''} out`}
                        {i.status === 'paid' && `${methodLabel(i.method)} · ${fmtDate((i.paidAt || '').slice(0, 10))}`}
                      </div>
                    </td>
                    <td className="money" style={{ textAlign: 'right' }}>{money2(i.amount)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', flexWrap: 'wrap', alignItems: 'center' }}>
                        {i.hostedUrl && <a className="icon-btn" title="Open the Stripe invoice" href={i.hostedUrl} target="_blank" rel="noreferrer"><Icon.external style={{ width: 16, height: 16 }} /></a>}
                        {i.status === 'open' && <button className="btn btn-sm btn-ghost" disabled={busyId === i.id} onClick={() => setPicking({ kind: 'outside', id: i.id, label: i.number || 'This invoice' })}>Paid outside Stripe</button>}
                        {i.status === 'open' && <button className="linklike" disabled={busyId === i.id} onClick={() => { if (window.confirm(`Void ${i.number}? The client will no longer be able to pay it.`)) run(i.id, () => voidInvoice(i.id)) }}>Void</button>}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {list.length === 0 && <tr><td colSpan={6} className="empty" style={{ padding: 28 }}>{filter === 'open' ? 'No unpaid invoices.' : 'No invoices yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
