// Job costing scopes and PO numbers.
//
// A job's PO comes from its service when it has one: every day of a project and every
// visit of a recurring service share that service's PO, and their costs roll up together.
// Jobs with no service (e.g. some TaskRabbit imports) use their own PO.
// PO-1000 is the "house" PO for overhead purchases that aren't for any job.

export const HOUSE_PO = 1000

export function lineFor(job, clients) {
  if (!job?.serviceId) return null
  const client = clients.find((c) => c.id === job.clientId)
  return client?.services?.find((s) => s.id === job.serviceId) || null
}

export const jobPO = (job, clients) => lineFor(job, clients)?.poNumber ?? job?.poNumber ?? null

// What a PO typed on a receipt points to.
export function resolvePO(n, { clients, jobs }) {
  if (n == null) return null
  if (n === HOUSE_PO) return { kind: 'house' }
  for (const c of clients) {
    const line = (c.services || []).find((s) => s.poNumber === n)
    if (line) return { kind: 'service', client: c, line }
  }
  const job = jobs.find((j) => j.poNumber === n)
  if (job) {
    const line = lineFor(job, clients)
    const client = clients.find((c) => c.id === job.clientId)
    return line ? { kind: 'service', client, line } : { kind: 'job', client, job }
  }
  return null
}

export const lineLabel = (line) => line?.desc || line?.service || 'Service'

const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

// Everything the job card's costs section shows: which jobs/costs are in scope, the
// price to measure them against, and (for projects) which day this is.
export function costScope(job, { clients, jobs, expenses }) {
  const line = lineFor(job, clients)
  const kind = !line ? 'job' : line.type === 'recurring' ? 'recurring' : 'project'
  const scopeJobs = line
    ? jobs.filter((j) => j.clientId === job.clientId && j.serviceId === line.id)
        .sort((a, b) => ((a.date || '') + (a.time || '')).localeCompare((b.date || '') + (b.time || '')))
    : [job]
  const ids = new Set(scopeJobs.map((j) => j.id))
  const costs = expenses
    .filter((e) => !e.recurring && ((line && e.serviceId === line.id) || ids.has(e.jobId)))
    .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  const total = costs.reduce((s, e) => s + (Number(e.amount) || 0), 0)

  let price, priceLabel
  if (kind === 'project') {
    price = Number(line.amount) || scopeJobs.reduce((s, j) => s + (Number(j.amount) || 0), 0)
    priceLabel = 'Contract'
  } else if (kind === 'recurring') {
    const t = todayISO()
    price = scopeJobs.filter((j) => j.date <= t).reduce((s, j) => s + (Number(j.amount) || 0), 0)
    priceLabel = 'Revenue to date'
  } else {
    price = Number(job.amount) || 0
    priceLabel = 'Price'
  }

  const dayIndex = scopeJobs.findIndex((j) => j.id === job.id) + 1
  const dayOf = Object.fromEntries(scopeJobs.map((j, i) => [j.id, i + 1]))
  return { kind, line, po: jobPO(job, clients), scopeJobs, costs, total, price, priceLabel, dayIndex, dayCount: scopeJobs.length, dayOf }
}
