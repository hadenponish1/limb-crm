import { freqPerMonth as perMonth } from './store'
import { expenseForMonthKey } from './expenses'
import { groupFor } from './costing'
import { readyToInvoice } from './billing'

// ---- Per-client derivations ----
export const recurringLines = (c) => (c.services || []).filter((s) => s.type === 'recurring')
export const projectLines = (c) => (c.services || []).filter((s) => s.type === 'project')

// Monthly recurring revenue for one active client
export function clientMRR(c) {
  if (c.status !== 'active') return 0
  return recurringLines(c).reduce((s, l) => s + l.amount * perMonth(l.frequency), 0)
}
// Won project value booked for a client
export function clientWonProjects(c) {
  return projectLines(c).filter((l) => l.stage === 'won').reduce((s, l) => s + (Number(l.amount) || 0), 0)
}
// Open quotes (sent, not yet won or lost). Drafts don't count until they're sent. Legacy lines with no stage count as quoted.
export const isOpenQuote = (l) => (l.stage || 'quoted') === 'quoted'
export function clientQuotedProjects(c) {
  return projectLines(c).filter(isOpenQuote).reduce((s, l) => s + (Number(l.amount) || 0), 0)
}
// A quote's projection weight = ballpark $ × win-likelihood. Quotes with no explicit
// confidence (e.g. created before this field existed) default to 50% — even odds,
// matching the estimate form's default so the table, projections, and editor agree.
export const quoteWeighted = (l) => (Number(l.amount) || 0) * ((l.confidence ?? 50) / 100)
export function weightedPipeline(clients) {
  return clients.reduce((s, c) => s + projectLines(c).filter(isOpenQuote).reduce((a, l) => a + quoteWeighted(l), 0), 0)
}

// Flat rows for the Quotes view. stage: 'draft' | 'quoted' | 'won' | 'lost' | 'all'.
export function quoteRows(clients, stage = 'quoted') {
  const rows = []
  clients.forEach((c) => projectLines(c).forEach((l) => {
    const st = l.stage || 'quoted'
    if (stage !== 'all' && st !== stage) return
    rows.push({
      clientId: c.id, name: c.name, address: c.address || '', source: c.source || '',
      id: l.id, service: l.service, desc: l.desc || '', amount: Number(l.amount) || 0,
      confidence: l.confidence ?? 50, startDate: l.startDate || '', stage: st,
      weighted: st === 'quoted' ? quoteWeighted(l) : Number(l.amount) || 0,
      line: l,
    })
  }))
  return rows
}

// Monthly $ for one recurring service line
export function recurringMonthly(line) {
  return (Number(line.amount) || 0) * perMonth(line.frequency)
}
// Rows for the "recurring maintenance" breakdown: one per recurring line on an active client
export function maintenanceReport(clients) {
  const rows = []
  clients.filter((c) => c.status === 'active').forEach((c) =>
    recurringLines(c).forEach((l) => rows.push({ clientId: c.id, name: c.name, source: c.source, service: l.service, frequency: l.frequency, amount: Number(l.amount) || 0, monthly: recurringMonthly(l) })))
  return rows.sort((a, b) => b.monthly - a.monthly)
}

// A short label for the client's overall relationship
export function clientKind(c) {
  const r = recurringLines(c).length
  const p = projectLines(c).length
  if (r && p) return 'mixed'
  if (r) return 'recurring'
  if (p) return 'project'
  return 'none'
}

export function clientColor(c) {
  if (c.status === 'lead') return '#4d6b7a'
  const kind = clientKind(c)
  if (kind === 'project') return '#c99a4b'
  return '#6B7F65' // recurring or mixed
}

// ---- Portfolio totals ----
export function monthlyRecurring(clients) {
  return clients.reduce((sum, c) => sum + clientMRR(c), 0)
}

export function bookedThisMonth(jobs) {
  const now = new Date()
  const m = now.getMonth()
  const y = now.getFullYear()
  return jobs
    .filter((j) => { const d = new Date(j.date + 'T00:00:00'); return d.getMonth() === m && d.getFullYear() === y })
    .reduce((sum, j) => sum + (j.amount || 0), 0)
}

export function projectRevenue(clients, months = 6) {
  const mrr = monthlyRecurring(clients)
  let activeProjects = 0
  clients.forEach((c) => { activeProjects += clientWonProjects(c) })
  const pipeline = weightedPipeline(clients)
  const series = []
  const now = new Date()
  for (let i = 0; i < months; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1)
    const label = d.toLocaleDateString('en-US', { month: 'short' })
    const projShare = i < 3 ? activeProjects / 3 : 0
    const pipeShare = i >= 1 && i < 4 ? pipeline / 3 : 0
    series.push({ month: label, recurring: Math.round(mrr), projects: Math.round(projShare), pipeline: Math.round(pipeShare), total: Math.round(mrr + projShare + pipeShare) })
  }
  return { series, mrr, activeProjects, pipeline }
}

export function counts(clients) {
  let recLines = 0
  let projLines = 0
  let recurringClients = 0
  let projectClients = 0
  clients.forEach((c) => {
    const r = recurringLines(c).length
    const p = projectLines(c).length
    recLines += r
    projLines += p
    if (r && c.status === 'active') recurringClients += 1
    if (p) projectClients += 1
  })
  return {
    recurring: recLines,
    project: projLines,
    recurringClients,
    projectClients,
    leads: clients.filter((c) => c.status === 'lead').length,
    active: clients.filter((c) => c.status === 'active').length,
    total: clients.length,
  }
}

// Lifetime value per client = revenue from their completed (past-dated) jobs.
function todayISO() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function ltvByClient(jobs) {
  const t = todayISO()
  const m = {}
  jobs.forEach((j) => { if (j.date && j.date < t) m[j.clientId] = (m[j.clientId] || 0) + (j.amount || 0) })
  return m
}
export function clientLTV(clientId, jobs) {
  const t = todayISO()
  return jobs.filter((j) => j.clientId === clientId && j.date && j.date < t).reduce((s, j) => s + (j.amount || 0), 0)
}

// The numbers on a client's card. Past jobs use the same rule as lifetime value (date has
// passed, estimates excluded). The days of a multi-day project count as one job, and jobs with no
// price are left out of the averages so they don't drag them down.
export function clientStats(client, { jobs, invoices = [], expenses = [] }) {
  const t = todayISO()
  const mine = jobs.filter((j) => j.clientId === client.id)
  const past = mine.filter((j) => j.type !== 'estimate' && j.date && j.date < t)
  const work = {}
  past.forEach((j) => {
    const g = groupFor(j, [client])
    const key = g.kind === 'project' ? `project-${g.group ?? g.line?.id}` : j.id
    const w = (work[key] ||= { total: 0, minutes: 0 })
    w.total += Number(j.amount) || 0
    w.minutes += Number(j.duration) || 0
  })
  const priced = Object.values(work).filter((w) => w.total > 0)
  const earned = priced.reduce((s, w) => s + w.total, 0)
  const hours = priced.reduce((s, w) => s + w.minutes, 0) / 60
  const ids = new Set(mine.map((j) => j.id))
  const costs = expenses.filter((e) => !e.recurring && e.date <= t && (e.clientId === client.id || ids.has(e.jobId))).reduce((s, e) => s + (Number(e.amount) || 0), 0)
  const open = invoices.filter((i) => i.clientId === client.id && i.status === 'open')
  const ready = readyToInvoice(mine, invoices)
  const sum = (list) => list.reduce((s, x) => s + (Number(x.amount) || 0), 0)
  return {
    ltv: clientLTV(client.id, jobs),
    jobCount: priced.length,
    since: past.reduce((m, j) => (!m || j.date < m ? j.date : m), ''),
    avgJob: priced.length ? earned / priced.length : null,
    avgCost: priced.length && costs > 0 ? costs / priced.length : null,
    perHour: hours > 0 ? earned / hours : null,
    unpaid: sum(open), unpaidCount: open.length,
    ready: sum(ready), readyCount: ready.length,
  }
}

// Actual booked revenue per calendar month, keyed 'YYYY-MM', from the job schedule.
export function monthlyActual(jobs) {
  const map = {}
  jobs.forEach((j) => { const key = (j.date || '').slice(0, 7); if (key) map[key] = (map[key] || 0) + (j.amount || 0) })
  return map
}

// Month-by-month timeline: actual (booked jobs) for past/current months, projected for future months.
// Returns { series, ytd, projectedNext } where series items are { month, actual, projected }.
export function revenueTimeline(jobs, clients) {
  const now = new Date()
  const curIdx = now.getFullYear() * 12 + now.getMonth()
  const actualMap = monthlyActual(jobs)
  const mrr = monthlyRecurring(clients)

  // How much of each project has already been booked as jobs — so we don't
  // forecast contract value that's already been realized as actual revenue.
  const bookedByService = {}
  jobs.forEach((j) => { if (j.serviceId) bookedByService[j.serviceId] = (bookedByService[j.serviceId] || 0) + (j.amount || 0) })

  // Project/quote revenue lands in the month it's expected to START. Won work counts
  // the portion not yet booked as jobs; open quotes count at their win-likelihood.
  // Undated or past-dated work falls into next month so it still shows in the forecast.
  const projByMonth = {} // month index -> projected $
  clients.forEach((c) => projectLines(c).forEach((l) => {
    let val = 0
    if (l.stage === 'won') val = Math.max(0, (l.amount || 0) - (bookedByService[l.id] || 0))
    else if ((l.stage || 'quoted') === 'quoted') val = quoteWeighted(l)
    else return // drafts and lost quotes don't forecast
    if (val <= 0) return
    let mIdx = curIdx + 1
    if (l.startDate) { const [yy, mm] = l.startDate.split('-').map(Number); if (yy && mm) mIdx = yy * 12 + (mm - 1) }
    if (mIdx <= curIdx) mIdx = curIdx + 1
    projByMonth[mIdx] = (projByMonth[mIdx] || 0) + val
  }))

  // Window: this calendar year only — from the earliest job THIS YEAR through
  // December. Ignoring prior years keeps stray old calendar events (synced in by
  // mistake) from stretching the axis and hiding recent data.
  const curYear = now.getFullYear()
  const yearStart = curYear * 12 // January of the current year
  const thisYearIdxs = Object.keys(actualMap)
    .map((k) => { const [y, m] = k.split('-').map(Number); return y * 12 + (m - 1) })
    .filter((idx) => idx >= yearStart && idx <= curIdx)
  const startIdx = thisYearIdxs.length ? Math.min(...thisYearIdxs) : Math.min(curIdx, yearStart)
  const endIdx = curYear * 12 + 11 // December of the current year

  const series = []
  let ytd = 0
  let projectedNext = 0
  for (let idx = startIdx; idx <= endIdx; idx++) {
    const y = Math.floor(idx / 12)
    const m = idx % 12
    const key = `${y}-${String(m + 1).padStart(2, '0')}`
    const d = new Date(y, m, 1)
    const label = d.toLocaleDateString('en-US', { month: 'short' })
    const future = idx > curIdx
    let actual = 0
    let projected = 0
    if (future) {
      const fo = idx - curIdx // 1, 2, 3 ...
      projected = Math.round(mrr + (projByMonth[idx] || 0))
      if (fo <= 3) projectedNext += projected // KPI is specifically the next 3 months
    } else {
      actual = actualMap[key] || 0
      if (y === curYear) ytd += actual
    }
    series.push({ month: label, key, actual: Math.round(actual), projected })
  }
  return { series, ytd, projectedNext }
}

// Month-by-month revenue vs expenses vs net, aligned to the same window as the revenue
// chart. Revenue = actual (past) or projected (future); expenses = one-off that month +
// recurring overhead accrued by then; net = revenue − expenses.
export function profitTimeline(jobs, clients, expenses = []) {
  const { series } = revenueTimeline(jobs, clients)
  return series.map((s) => {
    const revenue = (s.actual || 0) + (s.projected || 0)
    const expense = expenseForMonthKey(expenses, s.key)
    return { month: s.month, key: s.key, revenue: Math.round(revenue), expenses: Math.round(expense), net: Math.round(revenue - expense), projected: !!s.projected }
  })
}

// Monthly revenue split by service line
export function byService(clients) {
  const map = {}
  clients.forEach((c) => {
    (c.services || []).forEach((s) => {
      let monthly = 0
      if (s.type === 'recurring') monthly = c.status === 'active' ? s.amount * perMonth(s.frequency) : 0
      else monthly = s.stage === 'won' ? s.amount / 6 : 0
      if (monthly) map[s.service] = (map[s.service] || 0) + monthly
    })
  })
  return Object.entries(map).map(([name, value]) => ({ name, value: Math.round(value) })).sort((a, b) => b.value - a.value)
}
