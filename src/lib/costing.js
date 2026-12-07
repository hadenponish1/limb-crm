// Job costing groups and PO numbers.
//
// How a job is grouped (decided by the job itself, not just the service it points to):
//   'recurring' – a recurring visit: shares its recurring service's PO, costs roll up across visits
//   'project'   – a day of a multi-day project (jobs.po_group, set by "Add day" / "Group days"):
//                 shares the project's PO
//   'job'       – everything else, incl. every single one-off: its own unique PO and costs
// PO-1000 is the "house" PO for overhead purchases that aren't for any job.

export const HOUSE_PO = 1000

export function lineFor(job, clients) {
  if (!job?.serviceId) return null
  const client = clients.find((c) => c.id === job.clientId)
  return client?.services?.find((s) => s.id === job.serviceId) || null
}

// Is this service line itself the PO owner? (recurring services, and projects that span days)
export const isGroupLine = (line) => !!line && (line.type === 'recurring' || !!line.multiDay)

const groupable = (job) => job && job.type !== 'recurring' && job.type !== 'estimate'

export function groupFor(job, clients) {
  const line = lineFor(job, clients)
  if (groupable(job) && job.poGroup != null) return { kind: 'project', group: job.poGroup, line }
  if (line?.type === 'recurring' && job.type === 'recurring') return { kind: 'recurring', line }
  // projects grouped by an earlier version of "Add day" (flag on the service line)
  if (groupable(job) && line && line.type !== 'recurring' && line.multiDay) return { kind: 'project', group: line.poNumber, line, legacy: true }
  return { kind: 'job', line: null }
}

export const jobPO = (job, clients) => {
  const g = groupFor(job, clients)
  if (g.kind === 'project') return g.group ?? job.poNumber ?? null
  if (g.kind === 'recurring') return g.line.poNumber ?? job.poNumber ?? null
  return job?.poNumber ?? null
}

// Every day of the project a job belongs to (just the job itself when it isn't grouped).
export function projectDays(job, { clients, jobs }) {
  const g = groupFor(job, clients)
  if (g.kind !== 'project') return [job]
  return jobs
    .filter((j) => j.clientId === job.clientId && groupable(j) && (g.legacy ? (j.poGroup == null && j.serviceId === g.line.id) : j.poGroup === g.group))
    .sort((a, b) => ((a.date || '') + (a.time || '')).localeCompare((b.date || '') + (b.time || '')))
}

// What a PO typed on a receipt points to.
export function resolvePO(n, { clients, jobs }) {
  if (n == null) return null
  if (n === HOUSE_PO) return { kind: 'house' }
  const forJob = (job) => {
    const client = clients.find((c) => c.id === job.clientId)
    const g = groupFor(job, clients)
    if (g.kind === 'project') {
      const days = projectDays(job, { clients, jobs })
      return { kind: 'project', client, job: days[0] || job, days: days.length }
    }
    return g.kind === 'job' ? { kind: 'job', client, job } : { kind: 'service', client, line: g.line }
  }
  const grouped = jobs.find((j) => groupable(j) && j.poGroup === n)
  if (grouped) return forJob(grouped)
  for (const c of clients) {
    for (const line of c.services || []) {
      if (line.poNumber !== n) continue
      if (isGroupLine(line)) return { kind: 'service', client: c, line }
      // an older one-off project PO: point at that project's most recent job
      const last = jobs.filter((j) => j.clientId === c.id && j.serviceId === line.id).sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0]
      if (last) return forJob(last)
    }
  }
  const job = jobs.find((j) => j.poNumber === n)
  return job ? forJob(job) : null
}

export const lineLabel = (line) => line?.desc || line?.service || 'Service'

const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const sumAmounts = (list) => list.reduce((s, j) => s + (Number(j.amount) || 0), 0)

// Everything the job card's costs section shows: which jobs/costs are in scope, the
// price to measure them against (always from the job card amounts), and for projects
// which day this is.
export function costScope(job, { clients, jobs, expenses }) {
  const g = groupFor(job, clients)
  const { kind, line } = g
  const scopeJobs = kind === 'recurring'
    ? jobs.filter((j) => j.clientId === job.clientId && j.serviceId === line.id && j.type === 'recurring')
        .sort((a, b) => ((a.date || '') + (a.time || '')).localeCompare((b.date || '') + (b.time || '')))
    : projectDays(job, { clients, jobs })
  const ids = new Set(scopeJobs.map((j) => j.id))
  // service-level costs (typed with the service's PO, no specific day) count for recurring
  // services and for older line-based projects
  const serviceWide = kind === 'recurring' || (kind === 'project' && g.legacy)
  const costs = expenses
    .filter((e) => !e.recurring && (ids.has(e.jobId) || (serviceWide && e.serviceId === line.id && !e.jobId)))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const total = costs.reduce((s, e) => s + (Number(e.amount) || 0), 0)

  let price, priceLabel
  if (kind === 'project') {
    price = sumAmounts(scopeJobs)
    priceLabel = 'Project total'
    if (!price && g.legacy && Number(line?.amount)) { price = Number(line.amount); priceLabel = 'Contract' }
  } else if (kind === 'recurring') {
    const t = todayISO()
    price = sumAmounts(scopeJobs.filter((j) => j.date <= t))
    priceLabel = 'Revenue to date'
  } else {
    price = Number(job.amount) || 0
    priceLabel = 'Job amount'
  }

  const dayIndex = scopeJobs.findIndex((j) => j.id === job.id) + 1
  const dayOf = Object.fromEntries(scopeJobs.map((j, i) => [j.id, i + 1]))
  return { kind, line, group: g.group ?? null, legacy: !!g.legacy, po: jobPO(job, clients), scopeJobs, costs, total, price, priceLabel, dayIndex, dayCount: scopeJobs.length, dayOf }
}
