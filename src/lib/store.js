import { useState, useEffect, useCallback } from 'react'
import { supabase, isCloud } from './supabase'
import { billingBlocker } from './billing'
import { stampQuote } from './quotes'
import { money2, fmtDate } from './format'
import { prepareUpload, putBlob, removeBlobs, SETUP_HINT } from './files'

const KEY = 'limb-crm:v3'

// ---- Service catalog ----
export const SERVICES = [
  'Lawn Maintenance',
  'Mulch & Beds',
  'Weeding',
  'Landscape Design',
  'Hardscape / Patio',
  'Tree & Shrub Care',
  'Seasonal Cleanup',
  'Hauling / Trash Clean-out',
  'Irrigation',
  'Sod / Lawn Install',
]

// Job types shown on the calendar / day view, each with its own color so recurring
// visits, one-off projects, and estimate site-visits are easy to tell apart.
export const JOB_TYPES = {
  recurring: { label: 'Recurring', color: '#6B7F65' },   // green
  project: { label: 'One-off / project', color: '#c99a4b' }, // gold
  estimate: { label: 'Estimate', color: '#7a6b8a' },     // purple
}
export const jobColor = (type) => (JOB_TYPES[type] || JOB_TYPES.recurring).color

// Recurring cadence is stored as { every: N, unit: 'week' | 'month' }.
// Legacy string values ('weekly' | 'biweekly' | 'monthly') are still accepted.
export const FREQ_PRESETS = [
  { every: 1, unit: 'week', label: 'Weekly' },
  { every: 2, unit: 'week', label: 'Bi-weekly' },
  { every: 3, unit: 'week', label: 'Every 3 weeks' },
  { every: 1, unit: 'month', label: 'Monthly' },
  { every: 2, unit: 'month', label: 'Every 2 months' },
  { every: 3, unit: 'month', label: 'Quarterly' },
  { every: 6, unit: 'month', label: 'Every 6 months' },
]
const FREQ_LEGACY = { weekly: { every: 1, unit: 'week' }, biweekly: { every: 2, unit: 'week' }, monthly: { every: 1, unit: 'month' } }

export function normFreq(frequency) {
  if (!frequency) return { every: 1, unit: 'week' }
  if (typeof frequency === 'string') return FREQ_LEGACY[frequency] || { every: 1, unit: 'week' }
  return { every: Math.max(1, Math.round(Number(frequency.every) || 1)), unit: frequency.unit === 'month' ? 'month' : 'week' }
}
// Visits per month for MRR (treats a month as 4 weeks, matching the whole-visit convention:
// weekly = 4, bi-weekly = 2, every-3-weeks ≈ 1.33, monthly = 1, quarterly ≈ 0.33).
export function freqPerMonth(frequency) {
  const { every, unit } = normFreq(frequency)
  return unit === 'week' ? 4 / every : 1 / every
}
export function freqLabel(frequency) {
  const { every, unit } = normFreq(frequency)
  const p = FREQ_PRESETS.find((x) => x.every === every && x.unit === unit)
  return p ? p.label : `Every ${every} ${unit}${every > 1 ? 's' : ''}`
}

// Where a client/lead came from
export const SOURCES = ['TaskRabbit', 'Referral', 'Repeat client', 'Website', 'Direct', 'Other']

export function isoLocal(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

let idCounter = 0
export function newId(prefix) {
  idCounter += 1
  return `${prefix}${Date.now()}-${idCounter}`
}
// UUIDs for rows that map to Postgres tables (clients, jobs)
const uid = () => (typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : newId('u'))

export function blankService(overrides = {}) {
  return { id: newId('s'), service: SERVICES[0], type: 'recurring', frequency: { every: 1, unit: 'week' }, amount: 0, time: '08:00', duration: 60, stage: 'won', ...overrides }
}

// ---- Seed data (local/demo mode only) ----
const seed = {
  clients: [
    { id: 'c1', name: 'The Hartwell Residence', contact: 'Diane Hartwell', email: 'diane.h@gmail.com', phone: '(724) 555-0142', address: '412 Saxonburg Blvd, Saxonburg, PA', lat: 40.7534, lng: -79.8103, status: 'active', createdAt: '2026-04-06', services: [{ id: 's1a', service: 'Lawn Maintenance', type: 'recurring', frequency: 'biweekly', amount: 145, time: '08:00', duration: 60 }, { id: 's1b', service: 'Weeding', type: 'recurring', frequency: 'monthly', amount: 95, time: '08:00', duration: 45 }, { id: 's1c', service: 'Seasonal Cleanup', type: 'project', stage: 'quoted', amount: 850 }], notes: [{ id: 'n1', text: 'Gate code is 4412. Dog is friendly but keep the side gate shut.', at: '2026-04-06T14:20:00' }] },
    { id: 'c2', name: 'Maple Grove HOA', contact: 'Rick Alvarez', email: 'board@maplegrovehoa.org', phone: '(724) 555-0199', address: '88 Freeport Rd, Sarver, PA', lat: 40.7402, lng: -79.7361, status: 'active', createdAt: '2026-03-16', services: [{ id: 's2a', service: 'Lawn Maintenance', type: 'recurring', frequency: 'weekly', amount: 620, time: '08:00', duration: 240 }, { id: 's2b', service: 'Mulch & Beds', type: 'project', stage: 'won', amount: 3200 }], notes: [] },
    { id: 'c3', name: 'Bianchi Backyard Reno', contact: 'Marco Bianchi', email: 'marco.bianchi@outlook.com', phone: '(412) 555-0176', address: '210 Cedar Ridge Dr, Gibsonia, PA', lat: 40.6423, lng: -79.9711, status: 'active', createdAt: '2026-05-11', services: [{ id: 's3a', service: 'Hardscape / Patio', type: 'project', stage: 'won', amount: 18400 }], notes: [{ id: 'n2', text: 'Approved 400 sq ft paver patio + fire pit. Deposit paid 5/12.', at: '2026-05-12T09:10:00' }] },
    { id: 'c4', name: 'Okafor Family', contact: 'Ada Okafor', email: 'ada.okafor@gmail.com', phone: '(724) 555-0121', address: '55 Powder Mill Rd, Mars, PA', lat: 40.6959, lng: -80.0134, status: 'active', createdAt: '2026-04-27', services: [{ id: 's4a', service: 'Mulch & Beds', type: 'recurring', frequency: 'monthly', amount: 240, time: '13:00', duration: 120 }], notes: [] },
    { id: 'c5', name: 'Greenbriar Dental', contact: 'Dr. Lena Voss', email: 'office@greenbriardental.com', phone: '(724) 555-0188', address: '900 Rochester Rd, Cranberry Twp, PA', lat: 40.6845, lng: -80.1073, status: 'active', createdAt: '2026-03-31', services: [{ id: 's5a', service: 'Lawn Maintenance', type: 'recurring', frequency: 'weekly', amount: 310, time: '10:30', duration: 90 }, { id: 's5b', service: 'Sod / Lawn Install', type: 'project', stage: 'won', amount: 2600 }], notes: [] },
    { id: 'c6', name: 'Delgado New Build', contact: 'Sofia Delgado', email: 'sofia.d.build@gmail.com', phone: '(412) 555-0155', address: '18 Hidden Valley Rd, Wexford, PA', lat: 40.6234, lng: -80.0562, status: 'lead', createdAt: '2026-06-20', services: [{ id: 's6a', service: 'Landscape Design', type: 'project', stage: 'quoted', amount: 9600 }], notes: [{ id: 'n3', text: 'Wants full front + back design. Send proposal by 7/5.', at: '2026-06-20T16:45:00' }] },
    { id: 'c7', name: 'Thompson Estate', contact: 'Gary Thompson', email: 'gthompson@yahoo.com', phone: '(724) 555-0133', address: '340 Glade Run Rd, Valencia, PA', lat: 40.6801, lng: -79.9345, status: 'lead', createdAt: '2026-06-25', services: [{ id: 's7a', service: 'Tree & Shrub Care', type: 'project', stage: 'quoted', amount: 4200 }], notes: [] },
    { id: 'c8', name: 'Riverside Apartments', contact: 'Property Mgmt', email: 'pm@riversideapts.net', phone: '(412) 555-0198', address: '1200 Freeport Rd, Fox Chapel, PA', lat: 40.5245, lng: -79.8934, status: 'active', createdAt: '2026-04-13', services: [{ id: 's8a', service: 'Lawn Maintenance', type: 'recurring', frequency: 'biweekly', amount: 480, time: '09:00', duration: 180 }], notes: [] },
    { id: 'c9', name: 'Nguyen Patio Project', contact: 'Kevin Nguyen', email: 'kevin.nguyen@gmail.com', phone: '(724) 555-0167', address: '77 Meadowbrook Ln, Butler, PA', lat: 40.8612, lng: -79.8953, status: 'active', createdAt: '2026-05-29', services: [{ id: 's9a', service: 'Hardscape / Patio', type: 'project', stage: 'won', amount: 12300 }], notes: [] },
  ],
  jobs: [
    hj('c2', 's2a', 'Lawn Maintenance', '2026-04-06', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-04-13', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-04-20', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-04-27', 240, 620),
    hj('c5', 's5a', 'Lawn Maintenance', '2026-04-10', 90, 310), hj('c5', 's5a', 'Lawn Maintenance', '2026-04-24', 90, 310), hj('c1', 's1a', 'Lawn Maintenance', '2026-04-15', 60, 145),
    hj('c2', 's2a', 'Lawn Maintenance', '2026-05-04', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-05-11', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-05-18', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-05-25', 240, 620),
    hj('c5', 's5a', 'Lawn Maintenance', '2026-05-08', 90, 310), hj('c5', 's5a', 'Lawn Maintenance', '2026-05-22', 90, 310), hj('c8', 's8a', 'Lawn Maintenance', '2026-05-05', 180, 480), hj('c8', 's8a', 'Lawn Maintenance', '2026-05-19', 180, 480),
    hj('c1', 's1a', 'Lawn Maintenance', '2026-05-13', 60, 145), hj('c3', 's3a', 'Patio build — progress draw', '2026-05-20', 480, 9000, 'project'),
    hj('c2', 's2a', 'Lawn Maintenance', '2026-06-01', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-06-15', 240, 620), hj('c2', 's2a', 'Lawn Maintenance', '2026-06-29', 240, 620),
    hj('c5', 's5a', 'Lawn Maintenance', '2026-06-05', 90, 310), hj('c5', 's5a', 'Lawn Maintenance', '2026-06-19', 90, 310), hj('c8', 's8a', 'Lawn Maintenance', '2026-06-02', 180, 480), hj('c8', 's8a', 'Lawn Maintenance', '2026-06-16', 180, 480),
    hj('c4', 's4a', 'Mulch & Beds', '2026-06-10', 120, 240), hj('c5', 's5b', 'Sod / Lawn Install', '2026-06-20', 300, 2600, 'project'), hj('c9', 's9a', 'Patio — footers & base', '2026-06-24', 420, 6000, 'project'),
    { id: 'j3', clientId: 'c3', serviceId: 's3a', title: 'Paver base + excavation', date: dstr(3), time: '07:30', duration: 480, amount: 4600, type: 'project' },
    { id: 'j6', clientId: 'c9', serviceId: 's9a', title: 'Patio layout & footers', date: dstr(6), time: '08:00', duration: 360, amount: 3100, type: 'project' },
    { id: 'j-est1', clientId: 'c7', title: 'Estimate — tree & shrub site visit', date: dstr(2), time: '10:00', duration: 45, amount: 0, type: 'estimate' },
  ],
  expenses: [
    // Recurring overhead (accrues every month from its start date)
    { id: 'x1', amount: 185, category: 'Insurance', date: '2026-04-01', vendor: 'General liability policy', note: '', clientId: null, jobId: null, recurring: true, frequency: { every: 1, unit: 'month' } },
    { id: 'x2', amount: 49, category: 'Subscriptions', date: '2026-04-01', vendor: 'Jobber software', note: '', clientId: null, jobId: null, recurring: true, frequency: { every: 1, unit: 'month' } },
    // One-off costs, some tied to a client/job
    { id: 'x3', amount: 320, category: 'Materials', date: '2026-05-19', vendor: 'SiteOne — pavers & sand', note: 'Bianchi patio', clientId: 'c3', jobId: null, recurring: false, frequency: null },
    { id: 'x4', amount: 88.5, category: 'Fuel / Gas', date: '2026-05-06', vendor: 'Sheetz', note: '', clientId: null, jobId: null, recurring: false, frequency: null },
    { id: 'x5', amount: 240, category: 'Dump / Disposal', date: '2026-06-10', vendor: 'County transfer station', note: 'Spring cleanup haul-off', clientId: null, jobId: null, recurring: false, frequency: null },
    { id: 'x6', amount: 610, category: 'Tools & Equipment', date: '2026-06-02', vendor: 'Stihl trimmer + blower', note: '', clientId: null, jobId: null, recurring: false, frequency: null },
    { id: 'x7', amount: 95, category: 'Fuel / Gas', date: '2026-07-08', vendor: 'Sheetz', note: '', clientId: null, jobId: null, recurring: false, frequency: null },
    { id: 'x8', amount: 1450, category: 'Subcontractor / Labor', date: '2026-06-24', vendor: 'Day laborer — patio crew', note: 'Nguyen patio', clientId: 'c9', jobId: null, recurring: false, frequency: null },
  ],
  timeOff: [
    { id: 'to1', title: 'Long weekend', type: 'vacation', start: dstr(4), end: dstr(7) },
    { id: 'to2', title: '', type: 'holiday', start: dstr(18), end: dstr(18) },
  ],
}

function hj(clientId, serviceId, title, date, duration, amount, type = 'recurring') {
  return { id: `seed-${clientId}-${serviceId}-${date}`, clientId, serviceId, title, date, time: '08:00', duration, amount, type, recurring: type === 'recurring' }
}
function dstr(offsetDays) { const d = new Date(); d.setDate(d.getDate() + offsetDays); return isoLocal(d) }

// Give seed clients a demo source so the badge/filter is visible in local mode
seed.clients.forEach((c, i) => { if (!c.source) c.source = ['TaskRabbit', 'Referral', 'Direct'][i % 3] })

// Demo reminders (local mode only) so the dashboard widget + drawer aren't empty
const seedTask = (text, dueOffset) => ({ id: newId('t'), text, due: dueOffset == null ? '' : dstr(dueOffset), done: false, createdAt: new Date().toISOString(), doneAt: null })
if (seed.clients[5]) seed.clients[5].tasks = [seedTask('Send landscape design proposal', -1), seedTask('Follow up on deposit', 2)]
if (seed.clients[6]) seed.clients[6].tasks = [seedTask('Send estimate for tree & shrub care', 0)]
if (seed.clients[0]) seed.clients[0].tasks = [seedTask('Confirm seasonal cleanup date', 5), seedTask('Drop off gate remote', null)]

function loadLocal() {
  try { const raw = localStorage.getItem(KEY); if (raw) return JSON.parse(raw) } catch (e) { /* ignore */ }
  return seed
}

// ---- Row <-> app mapping (cloud mode) ----
// Quotes for brand-new prospects used to be saved without a service id, so marking one won
// added a second line instead of updating it. Give those lines a stable id on load.
const withLineIds = (services, clientId) => (services || []).map((s, i) => (s.id ? s : { ...s, id: `s-${clientId}-${i}` }))
const rowToClient = (r) => ({ id: r.id, name: r.name, contact: r.contact, email: r.email, phone: r.phone, address: r.address, lat: r.lat, lng: r.lng, status: r.status, source: r.source || '', services: withLineIds(r.services, r.id), notes: r.notes || [], tasks: r.tasks || [], hourlyRate: r.hourly_rate == null ? null : Number(r.hourly_rate), createdAt: (r.created_at || '').slice(0, 10) })
const rowToJob = (r) => ({ id: r.id, clientId: r.client_id, serviceId: r.service_id, title: r.title, date: r.date, time: r.time, duration: r.duration, amount: Number(r.amount) || 0, type: r.type, recurring: r.recurring, notes: r.notes || '', completedAt: r.completed_at || null, poNumber: r.po_number ?? null, poGroup: r.po_group ?? null, materials: r.materials || null, materialsNote: r.materials_note || '' })
const clientToRow = (c) => ({ id: c.id, name: c.name, contact: c.contact, email: c.email, phone: c.phone, address: c.address, lat: c.lat, lng: c.lng, status: c.status, source: c.source || null, services: c.services || [], notes: c.notes || [] })
// notes is added only when present so job inserts still work if the notes column
// hasn't been migrated yet (supabase/add-job-notes.sql) — only using notes needs it.
// completed_at / po_group / materials likewise only when set (add-invoicing.sql,
// add-job-groups.sql and add-job-materials.sql add them).
const jobToRow = (j) => { const r = { id: j.id, client_id: j.clientId, service_id: j.serviceId, title: j.title, date: j.date, time: j.time, duration: j.duration, amount: j.amount, type: j.type, recurring: !!j.recurring }; if (j.notes) r.notes = j.notes; if (j.completedAt) r.completed_at = j.completedAt; if (j.poGroup != null) r.po_group = j.poGroup; if (j.materials) { r.materials = j.materials; r.materials_note = j.materialsNote || null } return r }
const JOB_COLS = { clientId: 'client_id', serviceId: 'service_id', title: 'title', date: 'date', time: 'time', duration: 'duration', amount: 'amount', type: 'type', recurring: 'recurring', notes: 'notes', completedAt: 'completed_at', poGroup: 'po_group', materials: 'materials', materialsNote: 'materials_note' }
const jobPatchToRow = (patch) => { const r = {}; for (const k in patch) if (JOB_COLS[k]) r[JOB_COLS[k]] = patch[k]; return r }

// Invoices: Stripe-backed (stripeInvoiceId set) or a manual payment record (cash/check/…).
const rowToInvoice = (r) => ({ id: r.id, clientId: r.client_id, jobId: r.job_id, stripeInvoiceId: r.stripe_invoice_id || null, number: r.number || '', amount: Number(r.amount) || 0, status: r.status, method: r.method || null, hostedUrl: r.hosted_url || null, dueDate: r.due_date || null, paidAt: r.paid_at || null, livemode: r.livemode ?? null, createdAt: r.created_at })
const invoiceToRow = (i) => ({ id: i.id, client_id: i.clientId, job_id: i.jobId, stripe_invoice_id: i.stripeInvoiceId || null, number: i.number || null, amount: i.amount, status: i.status, method: i.method || null, hosted_url: i.hostedUrl || null, due_date: i.dueDate || null, paid_at: i.paidAt || null })
const INVOICE_COLS = { status: 'status', method: 'method', paidAt: 'paid_at' }
const invoicePatchToRow = (patch) => { const r = {}; for (const k in patch) if (INVOICE_COLS[k]) r[INVOICE_COLS[k]] = patch[k]; return r }

const rowToExpense = (r) => ({ id: r.id, amount: Number(r.amount) || 0, category: r.category || '', date: r.date, vendor: r.vendor || '', note: r.note || '', clientId: r.client_id || null, jobId: r.job_id || null, recurring: !!r.recurring, frequency: r.frequency || null, quantity: r.quantity ?? null, serviceId: r.service_id || null, bankTxId: r.bank_tx_id || null })
// quantity / service_id are only sent when set, so expense writes keep working before
// supabase/add-job-costing.sql adds those columns.
const expenseToRow = (e) => { const r = { id: e.id, amount: Number(e.amount) || 0, category: e.category || null, date: e.date, vendor: e.vendor || null, note: e.note || null, client_id: e.clientId || null, job_id: e.jobId || null, recurring: !!e.recurring, frequency: e.recurring ? (e.frequency || null) : null }; if (e.quantity != null) r.quantity = e.quantity; if (e.serviceId) r.service_id = e.serviceId; if (e.bankTxId) r.bank_tx_id = e.bankTxId; return r }
const EXPENSE_COLS = { amount: 'amount', category: 'category', date: 'date', vendor: 'vendor', note: 'note', clientId: 'client_id', jobId: 'job_id', recurring: 'recurring', frequency: 'frequency', quantity: 'quantity', serviceId: 'service_id' }
const expensePatchToRow = (patch) => { const r = {}; for (const k in patch) if (EXPENSE_COLS[k]) r[EXPENSE_COLS[k]] = patch[k]; return r }

// Connected cards, and the charges that were left out of Expenses (supabase/functions/plaid)
const rowToBank = (r) => ({ id: r.id, institution: r.institution || 'Card', accounts: r.accounts || [], importFrom: r.import_from, status: r.status, historyDone: r.history_done, lastSyncedAt: r.last_synced_at })
const rowToLeftOut = (r) => ({ id: r.id, date: r.date, amount: Number(r.amount) || 0, merchant: r.merchant || '', category: r.category || 'Other', status: r.status, matchedExpenseId: r.matched_expense_id })

// Photos, files and links saved on a client (the bytes are in storage, see lib/files.js)
const rowToFile = (r) => ({ id: r.id, clientId: r.client_id, kind: r.kind, name: r.name || '', caption: r.caption || '', path: r.path || null, thumbPath: r.thumb_path || null, url: r.url || null, mime: r.mime || '', size: r.size || 0, takenAt: r.taken_at || null, createdAt: r.created_at })
const fileToRow = (f) => ({ id: f.id, client_id: f.clientId, kind: f.kind, name: f.name, caption: f.caption || null, path: f.path, thumb_path: f.thumbPath, url: f.url, mime: f.mime || null, size: f.size || null, taken_at: f.takenAt, created_at: f.createdAt })
const filePaths = (files) => files.flatMap((f) => [f.path, f.thumbPath]).filter(Boolean)

const rowToTimeOff = (r) => ({ id: r.id, title: r.title || '', type: r.type || 'vacation', start: r.start_date, end: r.end_date })
const timeOffToRow = (t) => ({ id: t.id, title: t.title || null, type: t.type || 'vacation', start_date: t.start, end_date: t.end })
const TIMEOFF_COLS = { title: 'title', type: 'type', start: 'start_date', end: 'end_date' }
const timeOffPatchToRow = (patch) => { const r = {}; for (const k in patch) if (TIMEOFF_COLS[k]) r[TIMEOFF_COLS[k]] = patch[k]; return r }

// ---- Shared in-memory store (source of truth for the UI in both modes) ----
let listeners = []
let state = isCloud ? { clients: [], jobs: [], expenses: [], timeOff: [], invoices: [], files: [], banks: [], leftOut: [] } : loadLocal()
let loading = isCloud
let loadStarted = false

function notify() { listeners.forEach((l) => l()) }
// Demo mode has no database sequence, so number any job or service without a PO
// here, continuing after the highest PO in use (PO-1000 stays the house PO).
function assignLocalPOs() {
  const jobsMissing = state.jobs.filter((j) => j.poNumber == null)
  const linesMissing = state.clients.some((c) => (c.services || []).some((s) => s.poNumber == null))
  if (!jobsMissing.length && !linesMissing) return
  let next = 1000
  state.jobs.forEach((j) => { next = Math.max(next, j.poNumber || 0) })
  state.clients.forEach((c) => (c.services || []).forEach((s) => { next = Math.max(next, s.poNumber || 0) }))
  const po = {}
  jobsMissing.sort((a, b) => (a.date || '').localeCompare(b.date || '')).forEach((j) => { po[j.id] = ++next })
  state = {
    ...state,
    jobs: state.jobs.map((j) => (po[j.id] ? { ...j, poNumber: po[j.id] } : j)),
    clients: state.clients.map((c) => ((c.services || []).some((s) => s.poNumber == null)
      ? { ...c, services: c.services.map((s) => (s.poNumber == null ? { ...s, poNumber: ++next } : s)) }
      : c)),
  }
}

function commit() {
  if (!isCloud) { assignLocalPOs(); try { localStorage.setItem(KEY, JSON.stringify(state)) } catch (e) { /* ignore */ } }
  notify()
}
if (!isCloud) assignLocalPOs()

// Track in-flight client/job writes, so invoicing can wait for them to land before
// the server reads the job's amount and completion from the database.
const inflight = new Set()
let writes = 0 // how many writes have started, so a load can tell if it was overtaken
const track = (p) => { writes += 1; inflight.add(p); p.finally(() => inflight.delete(p)); return p }
const settleWrites = () => Promise.allSettled([...inflight])

// The screen updates before the database answers, so a rejected write looks saved until the
// next refresh. Every write goes through save(), which puts a warning on screen if it fails.
let saveError = null
const clearSaveError = () => { saveError = null; notify() }
const SETUP_FILES = [[/materials/, 'add-job-materials.sql'], [/po_group/, 'add-job-groups.sql'], [/hourly_rate|client_files/, 'add-client-files.sql'], [/'tasks'|\.tasks/, 'add-client-tasks.sql'], [/completed_at|invoices/, 'add-invoicing.sql'], [/bank_/, 'add-bank-sync.sql'], [/time_off/, 'add-time-off-table.sql'], [/quantity|service_id/, 'add-job-costing.sql'], [/'notes'|\.notes/, 'add-job-notes.sql'], [/expenses/, 'add-expenses-table.sql']]
function saveFailed(what, error) {
  console.error('Not saved:', what, error)
  const msg = error.message || ''
  const missing = ['PGRST204', 'PGRST205', '42703', '42P01'].includes(error.code)
  const file = missing && SETUP_FILES.find(([re]) => re.test(msg))?.[1]
  const why = file ? `The database needs a one-time update: run supabase/${file} in Supabase.`
    : /fetch|network|load failed/i.test(msg) ? 'Couldn’t reach the database. Check your connection.'
      : /jwt/i.test(msg) ? 'Your sign-in expired. Sign out and back in.' : msg
  saveError = { what, why }
  notify()
}
const save = (what, query) => track(query.then(({ data, error }) => { if (error) saveFailed(what, error); return { data, error } }))

// Supabase returns at most 1000 rows at a time, so read the big tables page by page.
async function allRows(table) {
  const data = []
  for (let from = 0; ; from += 1000) {
    const page = await supabase.from(table).select('*').order('id').range(from, from + 999)
    if (page.error) return page
    data.push(...page.data)
    if (page.data.length < 1000) return { data, error: null }
  }
}

// Background Supabase writes (optimistic UI already updated).
const cloud = {
  async load() {
    await settleWrites()
    const writesBefore = writes
    const startedAt = new Date(Date.now() - 10000).toISOString()
    const [{ data: cRows, error: e1 }, { data: jRows, error: e2 }, { data: eRows, error: e3 }, { data: tRows, error: e4 }, { data: iRows, error: e5 }, { data: fRows, error: e6 }, { data: bRows }, { data: loRows }] = await Promise.all([
      supabase.from('clients').select('*').order('created_at', { ascending: true }),
      allRows('jobs'),
      // expenses / time_off / invoices are optional — if a table hasn't been migrated
      // yet the query errors and we fall back to an empty list so the rest works.
      allRows('expenses'),
      supabase.from('time_off').select('*'),
      supabase.from('invoices').select('*').order('created_at', { ascending: false }),
      supabase.from('client_files').select('*').order('created_at', { ascending: false }),
      // only there once a card can be connected (supabase/add-bank-sync.sql)
      supabase.from('bank_connections').select('*').order('created_at'),
      supabase.from('bank_transactions').select('*').in('status', ['matched', 'payment']).order('date', { ascending: false }).limit(200),
    ])
    // Something was saved while this was loading, so what came back may be older than what's
    // on screen. Read again instead of putting the old version back.
    if (writes !== writesBefore) return cloud.load()
    if (e1 || e2) {
      console.error('Load failed', e1 || e2)
      if (!loading) return // a refresh that failed: keep what's on screen
    }
    if (e3) console.warn('Expenses not loaded (run supabase/add-expenses-table.sql):', e3.message)
    if (e4) console.warn('Time off not loaded (run supabase/add-time-off-table.sql):', e4.message)
    if (e5) console.warn('Invoices not loaded (run supabase/add-invoicing.sql):', e5.message)
    if (e6) console.warn('Client files not loaded (run supabase/add-client-files.sql):', e6.message)
    // Closing the photo picker refocuses the window and triggers a reload, so keep anything
    // that finished uploading while this load was on its way.
    const files = (fRows || []).map(rowToFile)
    const seen = new Set(files.map((f) => f.id))
    files.unshift(...(state.files || []).filter((f) => f.createdAt >= startedAt && !seen.has(f.id)))
    state = { files, banks: (bRows || []).map(rowToBank), leftOut: (loRows || []).map(rowToLeftOut), clients: (cRows || []).map(rowToClient), jobs: (jRows || []).map(rowToJob), expenses: (eRows || []).map(rowToExpense), timeOff: (tRows || []).map(rowToTimeOff), invoices: (iRows || []).map(rowToInvoice) }
    loading = false
    notify()
    autoSync()
  },
  insertClient: (c) => save('new client', supabase.from('clients').insert(clientToRow(c))),
  insertClients: (cs) => save('imported clients', supabase.from('clients').insert(cs.map(clientToRow))),
  updateClient: (c) => save('client change', supabase.from('clients').update(clientToRow(c)).eq('id', c.id)),
  // targeted tasks update — keeps clientToRow free of tasks so other client writes
  // work even before the tasks column is migrated (supabase/add-client-tasks.sql)
  updateClientTasks: (id, tasks) => save('reminder', supabase.from('clients').update({ tasks }).eq('id', id)),
  // targeted for the same reason (supabase/add-client-files.sql adds the column)
  updateClientRate: (id, rate) => save('hourly rate', supabase.from('clients').update({ hourly_rate: rate }).eq('id', id)),
  updateFile: (id, patch) => save('photo caption', supabase.from('client_files').update(patch).eq('id', id)),
  deleteFile: (id) => save('file delete', supabase.from('client_files').delete().eq('id', id)),
  deleteClients: (ids) => save('client delete', supabase.from('clients').delete().in('id', ids)),
  // The database assigns PO numbers, so read the saved rows back and copy each new
  // job's PO into the app (select('*') still works before the PO column exists).
  insertJobs: (jobs) => save(jobs.length > 1 ? 'new jobs' : 'new job', supabase.from('jobs').insert(jobs.map(jobToRow)).select('*')).then(({ data }) => {
    const po = {}
    ;(data || []).forEach((r) => { if (r.po_number != null) po[r.id] = r.po_number })
    if (Object.keys(po).length) {
      state = { ...state, jobs: state.jobs.map((j) => (po[j.id] != null ? { ...j, poNumber: po[j.id] } : j)) }
      notify()
    }
  }),
  deleteJob: (id) => save('job delete', supabase.from('jobs').delete().eq('id', id)),
  deleteJobs: (ids) => save('job delete', supabase.from('jobs').delete().in('id', ids)),
  updateJob: (id, patch) => save('job change', supabase.from('jobs').update(jobPatchToRow(patch)).eq('id', id)),
  insertInvoice: (i) => save('payment record', supabase.from('invoices').insert(invoiceToRow(i))),
  updateInvoice: (id, patch) => save('invoice change', supabase.from('invoices').update(invoicePatchToRow(patch)).eq('id', id)),
  insertExpense: (e) => save('new expense', supabase.from('expenses').insert(expenseToRow(e))),
  updateExpense: (id, patch) => save('expense change', supabase.from('expenses').update(expensePatchToRow(patch)).eq('id', id)),
  addLeftOut: (id) => save('card charge', supabase.from('bank_transactions').update({ status: 'added' }).eq('id', id)),
  deleteExpense: (id) => save('expense delete', supabase.from('expenses').delete().eq('id', id)),
  insertTimeOff: (t) => save('new time off', supabase.from('time_off').insert(timeOffToRow(t))),
  updateTimeOff: (id, patch) => save('time off change', supabase.from('time_off').update(timeOffPatchToRow(patch)).eq('id', id)),
  deleteTimeOff: (id) => save('time off delete', supabase.from('time_off').delete().eq('id', id)),
}

// Services (projects / recurring) get their PO from the database's next_po() the
// first time a job card needs it; this stops two cards asking at once.
const poPending = new Set()

// Call the stripe-invoice Edge Function (supabase/functions/stripe-invoice). It holds the
// Stripe secret key, checks the signed-in user, and re-reads jobs/clients from the DB.
const callBilling = (body) => callFunction('stripe-invoice', body, 'Billing isn’t set up yet — deploy the stripe-invoice function (see STRIPE-SETUP.md).')
const callPlaid = (body) => callFunction('plaid', body, 'Card syncing isn’t set up yet. Follow PLAID-SETUP.md first.')
async function callFunction(name, body, notDeployed) {
  const { data, error } = await supabase.functions.invoke(name, { body })
  if (error) {
    let msg = error.message
    try { const j = await error.context.json(); if (j?.error) msg = j.error } catch (e) { /* not JSON */ }
    if (error.context?.status === 404) msg = notDeployed
    throw new Error(msg)
  }
  if (data?.error) throw new Error(data.error)
  return data
}

// Pull new card charges, then reload so they show. The function skips anything it has seen.
async function syncBanks(connectionId) {
  const r = await callPlaid({ action: 'sync', connectionId })
  lastBankSync = Date.now()
  await cloud.load()
  return r
}
// Cards catch up on their own when the app is open: every 6 hours, or sooner while the bank
// is still sending the older history. Quiet on failure; the Expenses tab has a Sync button.
let lastBankSync = 0
function autoSync() {
  if (Date.now() - lastBankSync < 10 * 60000) return
  const stale = (state.banks || []).some((b) => b.status === 'ok' && (!b.historyDone || Date.now() - Date.parse(b.lastSyncedAt || 0) > 6 * 3600000))
  if (!stale) return
  lastBankSync = Date.now()
  syncBanks().catch((e) => console.warn('Card sync', e.message))
}

// Auto-refresh: the app fetches once on load and has no realtime subscription,
// so a lead ingested (via n8n/TaskRabbit) while the tab sits open won't appear
// until reload. Re-pull from Supabase whenever the tab regains focus/visibility.
// Attached once at module scope (the useStore hook mounts on many components).
if (isCloud && typeof window !== 'undefined') {
  let lastRefetch = 0
  const refetch = () => {
    if (document.visibilityState === 'hidden' || loadStarted === false) return
    const now = Date.now()
    if (now - lastRefetch < 3000) return // debounce focus/visibility bursts
    lastRefetch = now
    cloud.load()
  }
  window.addEventListener('focus', refetch)
  document.addEventListener('visibilitychange', refetch)
}

function visitsFor(client, line, today, horizon, startISO) {
  const out = []
  const { every, unit } = normFreq(line.frequency)
  let d = new Date((startISO || line.startDate || client.createdAt || isoLocal(today)) + 'T00:00:00')
  d.setHours(0, 0, 0, 0)
  const advance = () => { if (unit === 'week') d.setDate(d.getDate() + 7 * every); else d.setMonth(d.getMonth() + every) }
  let guard = 0
  while (d < today && guard++ < 5000) advance()
  guard = 0
  while (d <= horizon && guard++ < 5000) {
    out.push({ clientId: client.id, serviceId: line.id, title: line.service, date: isoLocal(d), time: line.time || '08:00', duration: line.duration || 60, amount: line.amount, type: 'recurring', recurring: true })
    advance()
  }
  return out
}

const jobKey = (j) => `${j.clientId}|${j.serviceId || ''}|${j.date}`
// Forget matching files and delete their bytes from storage (their rows go with the client).
const dropFiles = (match) => {
  const gone = (state.files || []).filter(match)
  if (!gone.length) return
  state = { ...state, files: state.files.filter((f) => !match(f)) }
  removeBlobs(filePaths(gone)).catch(console.error)
}
const findClient = (id) => state.clients.find((c) => c.id === id)

export function useStore() {
  const [, setTick] = useState(0)
  useEffect(() => {
    const l = () => setTick((t) => t + 1)
    listeners.push(l)
    if (isCloud && !loadStarted) { loadStarted = true; cloud.load() }
    return () => { listeners = listeners.filter((x) => x !== l) }
  }, [])

  const addClient = useCallback((client) => {
    const c = { ...client, id: uid(), notes: client.notes || [], services: (client.services || []).map((s) => stampQuote(s.id ? s : { ...s, id: newId('s') })), tasks: client.tasks || [] }
    state = { ...state, clients: [c, ...state.clients] }
    commit()
    if (isCloud) cloud.insertClient(c)
  }, [])

  const persistClient = (id) => { if (isCloud) { const c = findClient(id); if (c) cloud.updateClient(c) } }

  const updateClient = useCallback((id, patch) => {
    if (patch.services) {
      const prev = findClient(id)
      patch = { ...patch, services: patch.services.map((s) => stampQuote(s, prev?.services?.find((p) => p.id === s.id), prev)) }
    }
    state = { ...state, clients: state.clients.map((c) => (c.id === id ? { ...c, ...patch } : c)) }
    commit(); persistClient(id)
  }, [])

  const deleteClient = useCallback((id) => {
    dropFiles((f) => f.clientId === id)
    state = { ...state, clients: state.clients.filter((c) => c.id !== id), jobs: state.jobs.filter((j) => j.clientId !== id) }
    commit(); if (isCloud) cloud.deleteClients([id])
  }, [])

  const deleteClients = useCallback((ids) => {
    const set = new Set(ids)
    dropFiles((f) => set.has(f.clientId))
    state = { ...state, clients: state.clients.filter((c) => !set.has(c.id)), jobs: state.jobs.filter((j) => !set.has(j.clientId)) }
    commit(); if (isCloud) cloud.deleteClients(ids)
  }, [])

  // Merge duplicate clients: move all jobs/services/notes onto `primaryId`, then
  // delete the others. Fills blank primary fields from the others.
  const mergeClients = useCallback((primaryId, otherIds) => {
    const otherSet = new Set(otherIds)
    const primary = state.clients.find((c) => c.id === primaryId)
    if (!primary) return { jobs: 0, removed: 0 }
    const others = state.clients.filter((c) => otherSet.has(c.id))
    const reassignIds = state.jobs.filter((j) => otherSet.has(j.clientId)).map((j) => j.id)

    const merged = { ...primary }
    ;['contact', 'email', 'phone', 'address', 'source'].forEach((k) => { if (!merged[k]) { const s = others.find((o) => o[k]); if (s) merged[k] = s[k] } })
    if (merged.lat == null) { const s = others.find((o) => o.lat != null); if (s) { merged.lat = s.lat; merged.lng = s.lng } }
    merged.services = [...(primary.services || []), ...others.flatMap((o) => o.services || [])]
    merged.notes = [...(primary.notes || []), ...others.flatMap((o) => o.notes || [])].sort((a, b) => (b.at || '').localeCompare(a.at || ''))
    merged.tasks = [...(primary.tasks || []), ...others.flatMap((o) => o.tasks || [])]
    if (merged.hourlyRate == null) merged.hourlyRate = others.find((o) => o.hourlyRate != null)?.hourlyRate ?? null

    const move = (list) => (list || []).map((x) => (otherSet.has(x.clientId) ? { ...x, clientId: primaryId } : x))
    state = {
      ...state,
      clients: state.clients.filter((c) => c.id === primaryId || !otherSet.has(c.id)).map((c) => (c.id === primaryId ? merged : c)),
      jobs: move(state.jobs), expenses: move(state.expenses), invoices: move(state.invoices), files: move(state.files),
    }
    commit()
    if (isCloud) {
      track((async () => {
        // Reassign everything BEFORE deleting the old clients, or deleting them would take it
        // along. If the jobs don't move, stop: duplicates are better than lost work.
        const reassign = (table) => supabase.from(table).update({ client_id: primaryId }).in('client_id', otherIds).then(({ error }) => error)
        const jobsErr = await reassign('jobs')
        const filesErr = await reassign('client_files')
        const noFilesTable = ['PGRST205', '42P01'].includes(filesErr?.code)
        if (jobsErr || (filesErr && !noFilesTable)) { saveFailed('merge', jobsErr || filesErr); return }
        for (const t of ['expenses', 'invoices']) { const e = await reassign(t); if (e) console.warn(t, e.message) }
        const { error } = await supabase.from('clients').update(clientToRow(merged)).eq('id', primaryId)
        if (error) { saveFailed('merge', error); return }
        if (merged.tasks.length) await cloud.updateClientTasks(primaryId, merged.tasks)
        if (merged.hourlyRate != null) await cloud.updateClientRate(primaryId, merged.hourlyRate)
        await cloud.deleteClients(otherIds)
      })())
    }
    return { jobs: reassignIds.length, removed: otherIds.length }
  }, [])

  const addNote = useCallback((clientId, text) => {
    const note = { id: newId('n'), text, at: new Date().toISOString() }
    state = { ...state, clients: state.clients.map((c) => (c.id === clientId ? { ...c, notes: [note, ...(c.notes || [])] } : c)) }
    commit(); persistClient(clientId)
  }, [])

  const deleteNote = useCallback((clientId, noteId) => {
    state = { ...state, clients: state.clients.map((c) => (c.id === clientId ? { ...c, notes: (c.notes || []).filter((n) => n.id !== noteId) } : c)) }
    commit(); persistClient(clientId)
  }, [])

  // --- Tasks / reminders (JSONB `tasks` on the client; targeted cloud update) ---
  const persistTasks = (id) => { if (isCloud) { const c = findClient(id); if (c) cloud.updateClientTasks(id, c.tasks || []) } }
  const mapTasks = (clientId, fn) => {
    state = { ...state, clients: state.clients.map((c) => (c.id === clientId ? { ...c, tasks: fn(c.tasks || []) } : c)) }
    commit(); persistTasks(clientId)
  }
  const addTask = useCallback((clientId, { text, due = '' }) => {
    if (!text || !text.trim()) return
    const task = { id: newId('t'), text: text.trim(), due: due || '', done: false, createdAt: new Date().toISOString(), doneAt: null }
    mapTasks(clientId, (ts) => [task, ...ts])
  }, [])
  const toggleTask = useCallback((clientId, taskId) => {
    mapTasks(clientId, (ts) => ts.map((t) => (t.id === taskId ? { ...t, done: !t.done, doneAt: !t.done ? new Date().toISOString() : null } : t)))
  }, [])
  const updateTask = useCallback((clientId, taskId, patch) => {
    mapTasks(clientId, (ts) => ts.map((t) => (t.id === taskId ? { ...t, ...patch } : t)))
  }, [])
  const deleteTask = useCallback((clientId, taskId) => {
    mapTasks(clientId, (ts) => ts.filter((t) => t.id !== taskId))
  }, [])

  // --- Hourly rate + photos, files and links ---
  const setHourlyRate = useCallback((clientId, rate) => {
    const hourlyRate = Number(rate) > 0 ? Number(rate) : null
    state = { ...state, clients: state.clients.map((c) => (c.id === clientId ? { ...c, hourlyRate } : c)) }
    commit(); if (isCloud) cloud.updateClientRate(clientId, hourlyRate)
  }, [])

  // Saved to the database before it shows up, so a photo on the card is a photo that's safe.
  const saveFile = async (f) => {
    if (isCloud) {
      const { error } = await supabase.from('client_files').insert(fileToRow(f))
      if (error) { removeBlobs(filePaths([f])).catch(console.error); throw new Error(/client_files/.test(error.message) && /find|exist/.test(error.message) ? SETUP_HINT : error.message) }
    }
    state = { ...state, files: [f, ...(state.files || [])] }
    commit()
  }
  const uploadFile = useCallback(async (clientId, file, opts) => {
    const { kind, blob, thumb, ext } = await prepareUpload(file, opts)
    let owner = 'demo'
    if (isCloud) {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('You’re signed out. Sign in again to add files.')
      owner = session.user.id
    }
    const id = uid()
    const path = `${owner}/${clientId}/${id}.${ext}`
    const thumbPath = thumb ? `${owner}/${clientId}/${id}-sm.jpg` : null
    try {
      await putBlob(path, blob)
      if (thumb) await putBlob(thumbPath, thumb)
    } catch (e) { removeBlobs([path, thumbPath]).catch(() => {}); throw e }
    await saveFile({ id, clientId, kind, name: file.name, caption: '', path, thumbPath, url: null, mime: blob.type, size: blob.size, takenAt: file.lastModified ? new Date(file.lastModified).toISOString() : null, createdAt: new Date().toISOString() })
  }, [])
  const addLink = useCallback((clientId, { name, url }) => saveFile({ id: uid(), clientId, kind: 'link', name, caption: '', path: null, thumbPath: null, url, mime: '', size: 0, takenAt: null, createdAt: new Date().toISOString() }), [])
  const captionFile = useCallback((id, caption) => {
    state = { ...state, files: state.files.map((f) => (f.id === id ? { ...f, caption } : f)) }
    commit(); if (isCloud) cloud.updateFile(id, { caption: caption || null })
  }, [])
  const deleteFile = useCallback((id) => {
    dropFiles((f) => f.id === id)
    commit(); if (isCloud) cloud.deleteFile(id)
  }, [])

  const upsertService = useCallback((clientId, service) => {
    const withId = service.id ? service : { ...service, id: newId('s') }
    state = {
      ...state,
      clients: state.clients.map((c) => {
        if (c.id !== clientId) return c
        const prev = (c.services || []).find((s) => s.id === withId.id)
        const next = stampQuote({ ...prev, ...withId }, prev, c)
        const services = prev ? c.services.map((s) => (s === prev ? next : s)) : [...(c.services || []), next]
        return { ...c, services }
      }),
    }
    commit(); persistClient(clientId)
    return withId.id
  }, [])

  const removeService = useCallback((clientId, serviceId) => {
    state = { ...state, clients: state.clients.map((c) => (c.id === clientId ? { ...c, services: (c.services || []).filter((s) => s.id !== serviceId) } : c)) }
    commit(); persistClient(clientId)
  }, [])

  const addJob = useCallback((job) => {
    const j = { ...job, id: uid() }
    state = { ...state, jobs: [j, ...state.jobs] }
    commit(); if (isCloud) cloud.insertJobs([j])
  }, [])

  const deleteJob = useCallback((id) => {
    state = { ...state, jobs: state.jobs.filter((j) => j.id !== id) }
    commit(); if (isCloud) cloud.deleteJob(id)
  }, [])

  const updateJob = useCallback((id, patch) => {
    state = { ...state, jobs: state.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j)) }
    commit(); if (isCloud) cloud.updateJob(id, patch)
  }, [])

  const generateSeries = useCallback((clientId, serviceId, weeks = 8, startISO) => {
    const client = findClient(clientId)
    const line = client?.services.find((s) => s.id === serviceId)
    if (!client || !line) return 0
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const horizon = new Date(today); horizon.setDate(horizon.getDate() + weeks * 7)
    const existing = new Set(state.jobs.map(jobKey))
    const created = []
    visitsFor(client, line, today, horizon, startISO).forEach((v) => { if (!existing.has(jobKey(v))) { created.push({ ...v, id: uid() }); existing.add(jobKey(v)) } })
    if (created.length) { state = { ...state, jobs: [...created, ...state.jobs] }; commit(); if (isCloud) cloud.insertJobs(created) }
    return created.length
  }, [])

  const previewRecurring = useCallback((weeks = 8) => {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const horizon = new Date(today); horizon.setDate(horizon.getDate() + weeks * 7)
    const existing = new Set(state.jobs.map(jobKey))
    const perClient = []
    let total = 0
    state.clients.filter((c) => c.status === 'active').forEach((c) => {
      let count = 0
      c.services.filter((s) => s.type === 'recurring').forEach((line) => { count += visitsFor(c, line, today, horizon).filter((v) => !existing.has(jobKey(v))).length })
      if (count) perClient.push({ client: c, count })
      total += count
    })
    return { total, perClient }
  }, [])

  const generateRecurring = useCallback((weeks = 8) => {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const horizon = new Date(today); horizon.setDate(horizon.getDate() + weeks * 7)
    const existing = new Set(state.jobs.map(jobKey))
    const created = []
    state.clients.filter((c) => c.status === 'active').forEach((c) => {
      c.services.filter((s) => s.type === 'recurring').forEach((line) => {
        visitsFor(c, line, today, horizon).forEach((v) => { if (!existing.has(jobKey(v))) { created.push({ ...v, id: uid() }); existing.add(jobKey(v)) } })
      })
    })
    if (created.length) { state = { ...state, jobs: [...created, ...state.jobs] }; commit(); if (isCloud) cloud.insertJobs(created) }
    return created.length
  }, [])

  // Anchor each recurring series on its LAST existing visit so extending continues
  // the exact rhythm (rather than re-deriving from createdAt, which could drift).
  const lastVisitBySeries = () => {
    const m = {}
    state.jobs.forEach((j) => { if (j.serviceId) { const k = `${j.clientId}|${j.serviceId}`; if (!m[k] || j.date > m[k]) m[k] = j.date } })
    return m
  }

  // Preview how many new visits extending every active recurring series through
  // `targetISO` (inclusive) would create. Returns { total, perClient:[{client,count}] }.
  const previewExtendThrough = useCallback((targetISO) => {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const horizon = new Date(targetISO + 'T00:00:00')
    if (!targetISO || horizon < today) return { total: 0, perClient: [] }
    const existing = new Set(state.jobs.map(jobKey))
    const lastBy = lastVisitBySeries()
    const perClient = []
    let total = 0
    state.clients.filter((c) => c.status === 'active').forEach((c) => {
      let count = 0
      c.services.filter((s) => s.type === 'recurring').forEach((line) => {
        const anchor = lastBy[`${c.id}|${line.id}`]
        count += visitsFor(c, line, today, horizon, anchor).filter((v) => !existing.has(jobKey(v))).length
      })
      if (count) perClient.push({ client: c, count })
      total += count
    })
    return { total, perClient }
  }, [])

  // Extend every active recurring series through `targetISO` (inclusive), continuing
  // each on its own cadence. Dedupes against existing visits. Returns count created.
  const extendRecurringThrough = useCallback((targetISO) => {
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const horizon = new Date(targetISO + 'T00:00:00')
    if (!targetISO || horizon < today) return 0
    const existing = new Set(state.jobs.map(jobKey))
    const lastBy = lastVisitBySeries()
    const created = []
    state.clients.filter((c) => c.status === 'active').forEach((c) => {
      c.services.filter((s) => s.type === 'recurring').forEach((line) => {
        const anchor = lastBy[`${c.id}|${line.id}`]
        visitsFor(c, line, today, horizon, anchor).forEach((v) => { if (!existing.has(jobKey(v))) { created.push({ ...v, id: uid() }); existing.add(jobKey(v)) } })
      })
    })
    if (created.length) { state = { ...state, jobs: [...created, ...state.jobs] }; commit(); if (isCloud) cloud.insertJobs(created) }
    return created.length
  }, [])

  // Reflow a recurring service's FUTURE visits to a cadence: keep past visits, delete
  // upcoming ones for this service, regenerate on the current frequency — ANCHORED ON
  // THE LAST COMPLETED (most-recent past) VISIT, so the next visit falls exactly one
  // interval after it (e.g. last done 8/17 + bi-weekly = 8/31, skipping 8/24).
  const rescheduleSeries = useCallback((clientId, serviceId, weeks = 8) => {
    const client = state.clients.find((c) => c.id === clientId)
    const line = client?.services.find((s) => s.id === serviceId)
    if (!client || !line) return { removed: 0, added: 0 }
    const today = new Date(); today.setHours(0, 0, 0, 0)
    const todayIso = isoLocal(today)

    // future jobs for this service get replaced
    // (jobs already marked complete — and so possibly invoiced — are never replaced)
    const removeIds = state.jobs.filter((j) => j.clientId === clientId && j.serviceId === serviceId && j.date >= todayIso && !j.completedAt).map((j) => j.id)
    const furthest = state.jobs.filter((j) => j.clientId === clientId && j.serviceId === serviceId).reduce((mx, j) => (j.date > mx ? j.date : mx), todayIso)
    // most recent past visit for this service — the anchor the new cadence counts from
    const lastCompleted = state.jobs
      .filter((j) => j.clientId === clientId && j.serviceId === serviceId && j.date < todayIso)
      .reduce((mx, j) => (j.date > mx ? j.date : mx), '')

    // regenerate horizon covers at least the old furthest visit
    let horizon = new Date(today); horizon.setDate(horizon.getDate() + weeks * 7)
    const furthestD = new Date(furthest + 'T00:00:00')
    if (furthestD > horizon) horizon = furthestD

    const removeSet = new Set(removeIds)
    const remaining = state.jobs.filter((j) => !removeSet.has(j.id))
    const existing = new Set(remaining.map(jobKey))
    const created = []
    // anchor on the last completed visit when there is one; else fall back to the
    // service's start / client createdAt (a brand-new series with no past visits).
    visitsFor(client, line, today, horizon, lastCompleted || undefined).forEach((v) => {
      if (!existing.has(jobKey(v))) { created.push({ ...v, id: uid() }); existing.add(jobKey(v)) }
    })
    state = { ...state, jobs: [...created, ...remaining] }
    commit()
    if (isCloud) { if (removeIds.length) cloud.deleteJobs(removeIds); if (created.length) cloud.insertJobs(created) }
    return { removed: removeIds.length, added: created.length }
  }, [])

  const addExpense = useCallback((expense) => {
    // Logging a receipt the card already brought in: use that charge, don't count it twice.
    const twin = !expense.recurring && !expense.bankTxId && Number(expense.amount) > 0 && (state.expenses || []).find((x) => x.bankTxId && !x.clientId
      && Math.round(x.amount * 100) === Math.round(Number(expense.amount) * 100) && Math.abs(Date.parse(x.date) - Date.parse(expense.date)) <= 5 * 864e5)
    if (twin && window.confirm(`Your card already brought in ${money2(twin.amount)} at ${twin.vendor} on ${fmtDate(twin.date)}.\n\nOK: use that charge, so it isn’t counted twice.\nCancel: this is a separate expense.`)) {
      const { category, note, quantity, clientId, jobId, serviceId } = expense
      updateExpense(twin.id, { category, note: note || twin.note, quantity: quantity ?? null, clientId, jobId, serviceId })
      return
    }
    const e = { ...expense, id: uid() }
    state = { ...state, expenses: [e, ...(state.expenses || [])] }
    commit(); if (isCloud) cloud.insertExpense(e)
  }, [])

  const updateExpense = useCallback((id, patch) => {
    state = { ...state, expenses: (state.expenses || []).map((e) => (e.id === id ? { ...e, ...patch } : e)) }
    commit(); if (isCloud) cloud.updateExpense(id, patch)
  }, [])

  const deleteExpense = useCallback((id) => {
    state = { ...state, expenses: (state.expenses || []).filter((e) => e.id !== id) }
    commit(); if (isCloud) cloud.deleteExpense(id)
  }, [])

  // --- Card charges (Plaid, via the plaid function) ---
  const bankLinkToken = useCallback((opts) => callPlaid({ action: 'link', ...opts }).then((r) => r.linkToken), [])
  const connectBank = useCallback(async (opts) => {
    const r = await callPlaid({ action: 'connect', ...opts })
    lastBankSync = Date.now()
    await cloud.load()
    return r
  }, [])
  const disconnectBank = useCallback(async (connectionId, removeExpenses) => {
    await callPlaid({ action: 'disconnect', connectionId, removeExpenses })
    await cloud.load()
  }, [])
  // A charge we left out (it looked like one already logged) that should count after all.
  const addLeftOut = useCallback((t) => {
    state = { ...state, leftOut: state.leftOut.filter((x) => x.id !== t.id) }
    addExpense({ amount: t.amount, category: t.category, date: t.date, vendor: t.merchant, note: '', recurring: false, frequency: null, clientId: null, jobId: null, serviceId: null, bankTxId: t.id })
    cloud.addLeftOut(t.id)
  }, [])

  const addTimeOff = useCallback((block) => {
    const t = { ...block, id: uid() }
    state = { ...state, timeOff: [t, ...(state.timeOff || [])] }
    commit(); if (isCloud) cloud.insertTimeOff(t)
  }, [])

  const updateTimeOff = useCallback((id, patch) => {
    state = { ...state, timeOff: (state.timeOff || []).map((t) => (t.id === id ? { ...t, ...patch } : t)) }
    commit(); if (isCloud) cloud.updateTimeOff(id, patch)
  }, [])

  const deleteTimeOff = useCallback((id) => {
    state = { ...state, timeOff: (state.timeOff || []).filter((t) => t.id !== id) }
    commit(); if (isCloud) cloud.deleteTimeOff(id)
  }, [])

  const bulkImport = useCallback(({ clients: nc = [], jobs: nj = [] }) => {
    state = { ...state, clients: [...nc, ...state.clients], jobs: [...nj, ...state.jobs] }
    commit()
    if (isCloud) { if (nc.length) cloud.insertClients(nc); if (nj.length) cloud.insertJobs(nj) }
  }, [])

  const reset = useCallback(() => { if (!isCloud) { state = seed; commit() } }, [])

  // ---- Billing: mark complete → invoice via Stripe → paid ----
  const putInvoice = (inv) => { state = { ...state, invoices: [inv, ...(state.invoices || []).filter((x) => x.id !== inv.id)] }; commit() }
  const setCompleted = (id, completedAt) => {
    state = { ...state, jobs: state.jobs.map((j) => (j.id === id ? { ...j, completedAt } : j)) }
    commit(); if (isCloud) cloud.updateJob(id, { completedAt })
  }

  // Give a project / recurring service its shared PO if it doesn't have one yet.
  const ensureServicePO = useCallback(async (clientId, serviceId) => {
    const lineOf = () => state.clients.find((c) => c.id === clientId)?.services?.find((s) => s.id === serviceId)
    const line = lineOf()
    if (!line || line.poNumber != null || poPending.has(serviceId)) return
    if (!isCloud) { commit(); return } // assignLocalPOs numbers it
    poPending.add(serviceId)
    try {
      const { data, error } = await supabase.rpc('next_po')
      if (error || data == null) { console.warn('PO not assigned (run supabase/add-job-costing.sql):', error?.message); return }
      if (lineOf()?.poNumber != null) return
      state = { ...state, clients: state.clients.map((c) => (c.id !== clientId ? c : { ...c, services: c.services.map((s) => (s.id === serviceId ? { ...s, poNumber: data } : s)) })) }
      commit(); persistClient(clientId)
    } finally { poPending.delete(serviceId) }
  }, [])

  const markJobComplete = useCallback((id) => setCompleted(id, new Date().toISOString()), [])
  const undoJobComplete = useCallback((id) => setCompleted(id, null), [])

  // Create + send a Stripe invoice for one completed job. In local/demo mode there is no
  // Stripe, so a placeholder "DEMO-" invoice is recorded instead.
  const createInvoice = useCallback(async (jobId) => {
    const job = state.jobs.find((j) => j.id === jobId)
    if (!job) throw new Error('Job not found.')
    if (!isCloud) {
      const why = billingBlocker(job, state.clients.find((c) => c.id === job.clientId))
      if (why) throw new Error(why)
      const n = (state.invoices || []).filter((i) => (i.number || '').startsWith('DEMO-')).length + 1
      const inv = { id: uid(), clientId: job.clientId, jobId, stripeInvoiceId: null, number: `DEMO-${String(n).padStart(4, '0')}`, amount: Number(job.amount) || 0, status: 'open', method: null, hostedUrl: null, dueDate: isoLocal(new Date()), paidAt: null, livemode: false, createdAt: new Date().toISOString() }
      putInvoice(inv)
      return inv
    }
    await settleWrites() // make sure "mark complete" / amount edits have reached the DB
    const { invoice } = await callBilling({ action: 'create', jobId })
    const inv = rowToInvoice(invoice)
    putInvoice(inv)
    return inv
  }, [])

  // Payment taken outside Stripe for a job with no open invoice (cash, check, Venmo…).
  const recordPayment = useCallback((jobId, method) => {
    const job = state.jobs.find((j) => j.id === jobId)
    if (!job) return null
    if (!job.completedAt) setCompleted(jobId, new Date().toISOString())
    const now = new Date().toISOString()
    const inv = { id: uid(), clientId: job.clientId, jobId, stripeInvoiceId: null, number: '', amount: Number(job.amount) || 0, status: 'paid', method, hostedUrl: null, dueDate: null, paidAt: now, livemode: null, createdAt: now }
    putInvoice(inv)
    if (isCloud) cloud.insertInvoice(inv)
    return inv
  }, [])

  // Settle an open invoice that was paid outside Stripe (Stripe stops reminding).
  const markInvoicePaid = useCallback(async (invoiceId, method) => {
    const inv = (state.invoices || []).find((i) => i.id === invoiceId)
    if (!inv) return
    if (isCloud && inv.stripeInvoiceId) {
      const { invoice } = await callBilling({ action: 'mark_paid', invoiceId, method })
      putInvoice(rowToInvoice(invoice))
      return
    }
    const patch = { status: 'paid', method, paidAt: new Date().toISOString() }
    putInvoice({ ...inv, ...patch })
    if (isCloud) cloud.updateInvoice(invoiceId, patch)
  }, [])

  // Void an open Stripe invoice, or undo a manual payment record.
  const voidInvoice = useCallback(async (invoiceId) => {
    const inv = (state.invoices || []).find((i) => i.id === invoiceId)
    if (!inv) return
    if (isCloud && inv.stripeInvoiceId) {
      const { invoice } = await callBilling({ action: 'void', invoiceId })
      putInvoice(rowToInvoice(invoice))
      return
    }
    putInvoice({ ...inv, status: 'void' })
    if (isCloud) cloud.updateInvoice(invoiceId, { status: 'void' })
  }, [])

  return {
    ...state, loading, cloud: isCloud, saveError, clearSaveError,
    addClient, updateClient, deleteClient, deleteClients, mergeClients, addNote, deleteNote, upsertService, removeService,
    addTask, toggleTask, updateTask, deleteTask,
    setHourlyRate, uploadFile, addLink, captionFile, deleteFile,
    addJob, deleteJob, updateJob, generateSeries, previewRecurring, generateRecurring, previewExtendThrough, extendRecurringThrough, rescheduleSeries, bulkImport, reset,
    addExpense, updateExpense, deleteExpense,
    bankLinkToken, connectBank, syncBanks, disconnectBank, addLeftOut,
    addTimeOff, updateTimeOff, deleteTimeOff,
    ensureServicePO, markJobComplete, undoJobComplete, createInvoice, recordPayment, markInvoicePaid, voidInvoice,
  }
}
