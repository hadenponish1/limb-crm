import { isoLocal } from './store'

// A quote is a project service line. Stages: draft (started, not sent) → quoted (sent, shown
// as "Open") → won or lost. Lines created already-won (a one-off job put straight
// on the calendar) were never quoted, so they don't count as quotes sent or closed.
export const isQuoteLine = (l) => l.type === 'project' && ((l.stage || 'quoted') !== 'won' || !!l.quotedAt || l.confidence != null)

// The day a quote was sent. Quotes from before drafts existed count as sent the day they were
// entered: older quotes have no quotedAt, but their id starts with the
// time they were created; the ones without even that came in with a brand-new client.
export function quoteDate(line, client) {
  if (line.quotedAt) return line.quotedAt
  const m = /^s(\d{13})-/.exec(line.id || '')
  return m ? isoLocal(new Date(Number(m[1]))) : (client?.createdAt || '')
}

// Called on every service save: record the sent date when a quote leaves draft, keep it once
// the quote is won or lost, and clear it if the quote goes back to draft.
export function stampQuote(line, prev, client) {
  if (line.type !== 'project') return line
  if (line.stage === 'draft') return line.quotedAt ? { ...line, quotedAt: null } : line
  if (prev?.stage === 'draft') return { ...line, quotedAt: isoLocal(new Date()) }
  if (line.quotedAt) return line
  if (prev && isQuoteLine(prev)) return { ...line, quotedAt: quoteDate(prev, client) }
  return isQuoteLine(line) ? { ...line, quotedAt: isoLocal(new Date()) } : line
}

// Quotes sent this month / last month, drafts not sent yet, and how many of this year's quotes were won.
// A line with no price yet is a lead, not a quote that went out.
export function quoteStats(clients, now = new Date()) {
  const month = isoLocal(now).slice(0, 7)
  const last = isoLocal(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0, 7)
  const year = month.slice(0, 4)
  const out = { sentMonth: 0, sentMonthAmount: 0, sentLastMonth: 0, sentYear: 0, wonYear: 0, rate: null, drafts: 0 }
  clients.forEach((c) => (c.services || []).forEach((l) => {
    const amount = Number(l.amount) || 0
    if (l.type === 'project' && l.stage === 'draft') { out.drafts += 1; return }
    if (!isQuoteLine(l) || amount <= 0) return
    const d = quoteDate(l, c)
    if (d.startsWith(month)) { out.sentMonth += 1; out.sentMonthAmount += amount }
    if (d.startsWith(last)) out.sentLastMonth += 1
    if (d.startsWith(year)) { out.sentYear += 1; if (l.stage === 'won') out.wonYear += 1 }
  }))
  if (out.sentYear) out.rate = Math.round((out.wonYear / out.sentYear) * 100)
  return out
}

// Won projects with nothing on the calendar yet.
export function needsScheduling(clients, jobs) {
  const scheduled = new Set(jobs.map((j) => j.serviceId).filter(Boolean))
  return clients.flatMap((c) => (c.services || [])
    .filter((l) => l.type === 'project' && l.stage === 'won' && !l.skipScheduling && !scheduled.has(l.id))
    .map((line) => ({ client: c, line })))
}

// Jobs flagged "need to order", soonest first. They stay listed until marked ordered.
export const needsMaterials = (jobs) => jobs
  .filter((j) => j.materials === 'order' && !j.completedAt)
  .sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')))
