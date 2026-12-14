import { useEffect, useRef, useState } from 'react'
import { Icon } from './icons'
import { useStore, isoLocal } from '../lib/store'
import { openLink, takeBankReturn } from '../lib/bank'
import { fmtDate, money2 } from '../lib/format'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const charges = (n) => `${n} charge${n === 1 ? '' : 's'}`
function ago(iso) {
  if (!iso) return 'not yet'
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000)
  if (min < 2) return 'just now'
  if (min < 60) return `${min} min ago`
  if (min < 60 * 24) return `${Math.round(min / 60)} hr ago`
  return fmtDate(isoLocal(new Date(iso)))
}
const cardName = (b) => [b.institution, b.accounts.map((a) => (a.mask ? `••${a.mask}` : a.name)).join(', ')].filter(Boolean).join(' ')

// Connected cards on the Expenses tab: connect one, see when it last updated, and check what was left out.
export default function CardPanel() {
  const { cloud, banks = [], leftOut = [], expenses = [], bankLinkToken, connectBank, syncBanks, disconnectBank, addLeftOut } = useStore()
  const [from, setFrom] = useState(`${new Date().getFullYear()}-01-01`)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState(null) // { text, bad }
  const [cutting, setCutting] = useState(null) // connection being disconnected
  const [showLeft, setShowLeft] = useState(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  const run = async (label, fn) => {
    setBusy(label); setMsg(null)
    try { const text = await fn(); if (text) setMsg({ text }) } catch (e) { setMsg({ text: e.message, bad: true }) }
    setBusy('')
  }

  // The bank hands over recent charges first and older ones over the next few minutes.
  const finish = async (picked, pending) => {
    if (!picked) return null
    if (pending.connectionId) {
      setBusy('Signing back in…')
      await syncBanks(pending.connectionId)
      return 'Your card is connected again.'
    }
    setBusy('Connecting your card…')
    let total = (await connectBank({ ...picked, importFrom: pending.importFrom })).added
    setAdding(false)
    for (let i = 0; i < 12 && alive.current; i++) {
      setBusy(total ? `${charges(total)} added so far. Getting older ones…` : 'Connected. Waiting for the bank to send your charges…')
      await wait(8000)
      if (!alive.current) break
      const { added } = await syncBanks()
      total += added
      if (total && !added && i > 1) break
    }
    return total ? `${charges(total)} added to your expenses.` : 'Your card is connected. The first charges can take a few minutes to arrive; they’ll show up here on their own.'
  }
  const start = (pending) => run('Opening the bank sign-in…', async () => finish(await openLink(await bankLinkToken(pending), pending), pending))

  // On phones the bank replaces this page, so pick up where we left off.
  useEffect(() => {
    const back = takeBankReturn()
    if (back) run('Finishing the connection…', async () => finish(await openLink(back.linkToken, back, back.uri), back))
  }, [])

  const matched = leftOut.filter((t) => t.status === 'matched')
  const payments = leftOut.filter((t) => t.status === 'payment')
  const byId = Object.fromEntries(expenses.map((e) => [e.id, e]))
  const form = (
    <form className="card-connect" onSubmit={(e) => { e.preventDefault(); start({ importFrom: from }) }}>
      <label>Bring in charges since <input type="date" value={from} max={isoLocal(new Date())} onChange={(e) => setFrom(e.target.value)} required /></label>
      <button className="btn btn-primary btn-sm" disabled={!!busy || !cloud}>Connect card</button>
      {banks.length > 0 && <button type="button" className="linklike" onClick={() => setAdding(false)}>Cancel</button>}
    </form>
  )

  return (
    <div className="card card-pad card-panel">
      {banks.length === 0 ? (
        <div className="card-panel-row">
          <div className="card-panel-main">
            <b>Bring in your card charges</b>
            <span>{cloud ? 'Connect a business credit card and its charges show up here on their own.' : 'Connecting a card works in the live app, not in this sample-data version.'}</span>
          </div>
          {form}
        </div>
      ) : banks.map((b) => (
        <div className="card-panel-row" key={b.id}>
          <div className="card-panel-main">
            <b>{cardName(b)}</b>
            {b.status === 'ok'
              ? <span>Updated {ago(b.lastSyncedAt)}. Charges since {fmtDate(b.importFrom, { month: 'short', day: 'numeric', year: 'numeric' })}, once they post.</span>
              : <span className="bad">{b.institution} needs you to sign in again before new charges can come in.</span>}
          </div>
          {cutting === b.id ? (
            <div className="card-connect">
              <span>Disconnect {b.institution}?</span>
              <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run('Disconnecting…', async () => { await disconnectBank(b.id, false); setCutting(null); return 'Card disconnected. Its expenses are still here.' })}>Keep its expenses</button>
              <button className="btn btn-ghost btn-sm danger" disabled={!!busy} onClick={() => window.confirm('Remove every expense this card brought in, including ones you’ve put on a job? This can’t be undone.') && run('Disconnecting…', async () => { await disconnectBank(b.id, true); setCutting(null); return 'Card disconnected and its expenses removed.' })}>Remove its expenses</button>
              <button className="linklike" onClick={() => setCutting(null)}>Cancel</button>
            </div>
          ) : (
            <div className="card-connect">
              {b.status === 'ok'
                ? <button className="btn btn-ghost btn-sm" disabled={!!busy} onClick={() => run('Checking for new charges…', async () => { const r = await syncBanks(b.id); return r.needsLogin ? null : r.added ? `${charges(r.added)} added.` : 'No new charges.' })}><Icon.repeat /> Check now</button>
                : <button className="btn btn-primary btn-sm" disabled={!!busy} onClick={() => start({ connectionId: b.id })}>Sign in again</button>}
              <button className="linklike" disabled={!!busy} onClick={() => setCutting(b.id)}>Disconnect</button>
            </div>
          )}
        </div>
      ))}

      {adding && form}
      {(busy || msg) && <div className={`card-panel-msg${!busy && msg?.bad ? ' bad' : ''}`} role="status">{busy || msg.text}</div>}

      {banks.length > 0 && !adding && (
        <div className="card-panel-foot">
          {leftOut.length > 0 && <button className="linklike" aria-expanded={showLeft} onClick={() => setShowLeft(!showLeft)}>{showLeft ? 'Hide' : 'Show'} {charges(leftOut.length)} left out</button>}
          <button className="linklike" disabled={!!busy} onClick={() => setAdding(true)}>Add another card</button>
        </div>
      )}
      {showLeft && (
        <div className="left-out">
          {matched.length > 0 && <p>Already in your expenses, so not counted again:</p>}
          {matched.map((t) => {
            const twin = byId[t.matchedExpenseId]
            return (
              <div className="left-out-row" key={t.id}>
                <span>{fmtDate(t.date)}</span>
                <span><b>{t.merchant}</b>{twin && <small>Matches {twin.recurring ? 'your recurring' : ''} {twin.vendor || twin.category}{twin.recurring ? ' expense' : `, ${fmtDate(twin.date)}`}</small>}</span>
                <span className="money">{money2(t.amount)}</span>
                <button className="linklike" onClick={() => addLeftOut(t)}>Add anyway</button>
              </div>
            )
          })}
          {payments.length > 0 && <p>Payments to the card, which aren’t spending:</p>}
          {payments.map((t) => (
            <div className="left-out-row" key={t.id}><span>{fmtDate(t.date)}</span><span>{t.merchant}</span><span className="money">{money2(Math.abs(t.amount))}</span><span /></div>
          ))}
        </div>
      )}
    </div>
  )
}
