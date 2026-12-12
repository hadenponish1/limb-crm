// Billing helpers shared by the job editor, day view and Invoices tab.
// Job lifecycle: scheduled → completed → invoiced → paid.

export const PAY_METHODS = [
  { id: 'cash', label: 'Cash' },
  { id: 'check', label: 'Check' },
  { id: 'venmo', label: 'Venmo / Zelle' },
  { id: 'taskrabbit', label: 'TaskRabbit' },
  { id: 'other', label: 'Other' },
]
export const methodLabel = (id) => (id === 'stripe' ? 'Stripe' : PAY_METHODS.find((m) => m.id === id)?.label || 'Other')

export const INVOICE_STATUS = {
  open: { label: 'Unpaid', cls: 'lead' },
  paid: { label: 'Paid', cls: 'active' },
  void: { label: 'Void', cls: 'src' },
  uncollectible: { label: 'Uncollectible', cls: 'src' },
}

export const isTaskRabbit = (client) => /task\s*rabbit/i.test(client?.source || '')

// Why a job can't be invoiced through Stripe yet (null = good to go). The stripe-invoice
// Edge Function enforces the same rules server-side.
export function billingBlocker(job, client) {
  if (!job) return 'Job not found.'
  if (job.type === 'estimate') return 'Estimate visits aren’t billable.'
  if (!job.completedAt) return 'Mark the job complete first.'
  if (!(Number(job.amount) > 0)) return 'Add an amount before invoicing.'
  if (isTaskRabbit(client)) return 'Booked through TaskRabbit — collect payment there.'
  if (!client?.email) return 'Add an email for this client to send an invoice.'
  return null
}

// Completed, billable jobs with no invoice or payment yet, newest first.
export function readyToInvoice(jobs, invoices) {
  const invByJob = activeInvoiceMap(invoices)
  return jobs
    .filter((j) => j.completedAt && j.type !== 'estimate' && !invByJob[j.id])
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
}

// jobId → its current invoice (latest that isn't void).
export function activeInvoiceMap(invoices = []) {
  const map = {}
  invoices
    .filter((i) => i.jobId && i.status !== 'void')
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
    .forEach((i) => { map[i.jobId] = i })
  return map
}

export function jobBillingState(job, inv) {
  if (inv?.status === 'paid') return 'paid'
  if (inv) return 'invoiced'
  if (job?.completedAt) return 'completed'
  return 'scheduled'
}

export const daysSince = (iso) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 86400000)) : 0)
