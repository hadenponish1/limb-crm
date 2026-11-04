import { useState } from 'react'
import { Icon } from './icons'
import { useStore } from '../lib/store'
import { money2 } from '../lib/format'
import { activeInvoiceMap, billingBlocker, jobBillingState, methodLabel, PAY_METHODS } from '../lib/billing'

const when = (ts) => (ts ? new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '')

// "How were you paid?" — used for cash/check payments and for settling an open
// invoice that was paid outside Stripe.
export function PayMethodPicker({ label = 'How were you paid?', onPick, onCancel }) {
  return (
    <div className="pay-picker">
      <span>{label}</span>
      <div className="pay-picker-btns">
        {PAY_METHODS.map((m) => <button key={m.id} type="button" className="btn btn-sm btn-ghost" onClick={() => onPick(m.id)}>{m.label}</button>)}
        <button type="button" className="linklike" onClick={onCancel}>Cancel</button>
      </div>
    </div>
  )
}

// Billing section of the job editor: mark complete → send invoice → paid.
export default function JobBilling({ jobId, dirty }) {
  const { jobs, clients, invoices = [], cloud, markJobComplete, undoJobComplete, createInvoice, recordPayment, markInvoicePaid, voidInvoice } = useStore()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [picking, setPicking] = useState(null) // 'record' | 'outside' | null

  const job = jobs.find((j) => j.id === jobId)
  if (!job || job.type === 'estimate') return null
  const client = clients.find((c) => c.id === job.clientId)
  const inv = activeInvoiceMap(invoices)[job.id]
  const stage = jobBillingState(job, inv)
  const blocker = billingBlocker(job, client)

  const run = async (fn) => {
    setBusy(true); setErr('')
    try { await fn() } catch (e) { setErr(e.message || 'Something went wrong.') } finally { setBusy(false); setPicking(null) }
  }
  const send = () => {
    const note = cloud ? 'Stripe will email it right away.' : 'Demo mode: nothing is actually sent.'
    if (!window.confirm(`Send an invoice for ${money2(job.amount)} to ${client?.email}?\n\n${note}`)) return
    run(() => createInvoice(job.id))
  }

  const badge = { completed: ['Completed', 'recurring'], invoiced: ['Invoiced · unpaid', 'lead'], paid: ['Paid', 'active'] }[stage]

  return (
    <div className="billing">
      <div className="billing-head">
        <span className="section-label" style={{ margin: 0 }}>Billing</span>
        {badge && <span className={`badge ${badge[1]}`}>{badge[0]}</span>}
      </div>

      {dirty && stage !== 'paid' && <div className="billing-note">Save your changes first. Invoices use the saved amount.</div>}

      {stage === 'scheduled' && (
        <div className="billing-actions">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || dirty} onClick={() => markJobComplete(job.id)}><Icon.check /> Mark complete</button>
        </div>
      )}

      {stage === 'completed' && (
        <>
          <div className="billing-row">Completed {when(job.completedAt)} · <b>{money2(job.amount)}</b></div>
          <div className="billing-actions">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy || dirty || !!blocker} title={blocker || 'Email a Stripe invoice to the client'} onClick={send}>
              <Icon.mail /> {busy ? 'Sending…' : 'Send invoice'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy || dirty} onClick={() => setPicking('record')}>Record payment</button>
            <button type="button" className="linklike" disabled={busy} onClick={() => undoJobComplete(job.id)}>Undo complete</button>
          </div>
          {blocker && <div className="billing-note">{blocker}</div>}
        </>
      )}

      {stage === 'invoiced' && (
        <>
          <div className="billing-row">
            Invoice <b>{inv.number || '—'}</b> · {money2(inv.amount)} · sent {when(inv.createdAt)}
            {inv.livemode === false && <span className="badge src">TEST</span>}
          </div>
          <div className="billing-actions">
            {inv.hostedUrl && <a className="btn btn-ghost btn-sm" href={inv.hostedUrl} target="_blank" rel="noreferrer"><Icon.external /> View invoice</a>}
            <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => setPicking('outside')}>Paid outside Stripe</button>
            <button type="button" className="linklike" disabled={busy}
              onClick={() => { if (window.confirm(`Void invoice ${inv.number}? The client will no longer be able to pay it.`)) run(() => voidInvoice(inv.id)) }}>Void</button>
          </div>
        </>
      )}

      {stage === 'paid' && (
        <div className="billing-row">
          <Icon.checkCircle style={{ width: 15, height: 15, color: 'var(--green)' }} />
          Paid {when(inv.paidAt)} · {methodLabel(inv.method)} · <b>{money2(inv.amount)}</b>
          {inv.hostedUrl && <a className="linklike" href={inv.hostedUrl} target="_blank" rel="noreferrer">Receipt</a>}
          {!inv.stripeInvoiceId && <button type="button" className="linklike" onClick={() => { if (window.confirm('Remove this payment record?')) run(() => voidInvoice(inv.id)) }}>Undo</button>}
        </div>
      )}

      {picking && (
        <PayMethodPicker
          label={picking === 'record' ? 'How were you paid?' : 'How did they pay? (Stripe will stop sending reminders.)'}
          onCancel={() => setPicking(null)}
          onPick={(m) => run(() => (picking === 'record' ? recordPayment(job.id, m) : markInvoicePaid(inv.id, m)))}
        />
      )}
      {err && <div className="billing-err">{err}</div>}
    </div>
  )
}
