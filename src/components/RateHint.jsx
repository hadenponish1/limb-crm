import { money, fmtDuration } from '../lib/format'

// Reminder of the client's hourly rate wherever a price gets typed. With a length and
// `onUse`, it also offers the total.
export default function RateHint({ client, minutes, onUse }) {
  const rate = Number(client?.hourlyRate)
  if (!rate) return null
  const total = minutes && onUse ? Math.round((rate * minutes) / 60) : 0
  return (
    <div className="rate-hint">
      Your rate for {client.name} is <b>${rate}/hr</b>
      {total > 0 && <>, so {fmtDuration(minutes)} comes to {money(total)}. <button type="button" className="linklike" onClick={() => onUse(String(total))}>Use {money(total)}</button></>}
    </div>
  )
}
