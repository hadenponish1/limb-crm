// stripe-invoice — called by the CRM (supabase.functions.invoke) with the user's session.
// Actions:
//   { action: 'create',    jobId }             → create + send a Stripe invoice for a completed job
//   { action: 'mark_paid', invoiceId, method } → settle an open invoice paid outside Stripe
//   { action: 'void',      invoiceId }         → void an open invoice
// The Stripe secret key lives only here (secret STRIPE_SECRET_KEY). Jobs, clients and amounts
// are always re-read from the database with the caller's session, so RLS limits every query
// to the caller's own rows and the browser can't change what gets billed.
import Stripe from 'npm:stripe@17.7.0'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? '', { httpClient: Stripe.createFetchHttpClient() })

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const fail = (error: string, status = 400) => json({ error }, status)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return fail('Method not allowed', 405)
  if (!Deno.env.get('STRIPE_SECRET_KEY')) return fail('STRIPE_SECRET_KEY is not set for this function.', 500)

  const authHeader = req.headers.get('Authorization') ?? ''
  const supa = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  })
  const { data: userData } = await supa.auth.getUser(authHeader.replace(/^Bearer\s+/i, ''))
  if (!userData?.user) return fail('Please sign in again.', 401)

  let body: Record<string, string>
  try { body = await req.json() } catch { return fail('Invalid request body.') }

  try {
    if (body.action === 'create') return await createInvoice(supa, body.jobId)
    if (body.action === 'mark_paid') return await markPaid(supa, body.invoiceId, body.method)
    if (body.action === 'void') return await voidInvoice(supa, body.invoiceId)
    return fail('Unknown action.')
  } catch (e) {
    console.error(e)
    return fail((e as Error)?.message || 'Stripe request failed.')
  }
})

const fmtDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

async function createInvoice(supa: SupabaseClient, jobId: string) {
  if (!jobId) return fail('Missing jobId.')
  const { data: job } = await supa.from('jobs').select('*').eq('id', jobId).maybeSingle()
  if (!job) return fail('Job not found.', 404)
  if (job.type === 'estimate') return fail('Estimate visits aren’t billable.')
  if (!job.completed_at) return fail('Mark the job complete before invoicing.')
  const cents = Math.round(Number(job.amount) * 100)
  if (!(cents > 0)) return fail('This job has no amount to bill.')

  const { data: existing } = await supa.from('invoices').select('id').eq('job_id', jobId).in('status', ['open', 'paid'])
  if (existing?.length) return fail('This job already has an invoice or payment.')

  const { data: client } = await supa.from('clients').select('*').eq('id', job.client_id).maybeSingle()
  if (!client) return fail('Client not found.', 404)
  if (/task\s*rabbit/i.test(client.source ?? '')) return fail('Booked through TaskRabbit — collect payment there.')
  if (!client.email) return fail('Add an email for this client to send an invoice.')

  // Reuse (and refresh) the client's Stripe customer, or create one. A stored id from the
  // other mode (test vs live) fails to update, so we just create a fresh customer.
  const customerFields = {
    name: client.contact || client.name,
    email: client.email,
    phone: client.phone || undefined,
    address: client.address ? { line1: client.address } : undefined,
    metadata: { client_id: client.id },
  }
  let customerId: string | null = client.stripe_customer_id
  if (customerId) {
    try { await stripe.customers.update(customerId, customerFields) } catch { customerId = null }
  }
  if (!customerId) {
    customerId = (await stripe.customers.create(customerFields)).id
    await supa.from('clients').update({ stripe_customer_id: customerId }).eq('id', client.id)
  }

  // Draft → add the job as a line item → finalize → email it. No tax line: CRM amounts
  // already include tax. Due on receipt; reminders follow the account's Stripe settings.
  const draft = await stripe.invoices.create({
    customer: customerId,
    collection_method: 'send_invoice',
    days_until_due: 0,
    auto_advance: false,
    pending_invoice_items_behavior: 'exclude',
    metadata: { job_id: job.id, client_id: client.id },
  })
  await stripe.invoiceItems.create({
    customer: customerId,
    invoice: draft.id,
    amount: cents,
    currency: 'usd',
    description: `${job.title || 'Landscaping service'} — ${fmtDate(job.date)}`,
  })
  const finalized = await stripe.invoices.finalizeInvoice(draft.id, { auto_advance: true })
  await stripe.invoices.sendInvoice(draft.id)

  const { data: row, error } = await supa.from('invoices').insert({
    client_id: client.id,
    job_id: job.id,
    stripe_invoice_id: finalized.id,
    number: finalized.number,
    amount: cents / 100,
    status: 'open',
    hosted_url: finalized.hosted_invoice_url,
    due_date: finalized.due_date ? new Date(finalized.due_date * 1000).toISOString().slice(0, 10) : null,
    livemode: finalized.livemode,
  }).select().single()
  if (error) return fail(`Invoice ${finalized.number} was sent, but saving it in the CRM failed: ${error.message}`, 500)
  return json({ invoice: row })
}

async function loadInvoice(supa: SupabaseClient, invoiceId: string) {
  if (!invoiceId) return null
  const { data } = await supa.from('invoices').select('*').eq('id', invoiceId).maybeSingle()
  return data
}

async function markPaid(supa: SupabaseClient, invoiceId: string, method: string) {
  const inv = await loadInvoice(supa, invoiceId)
  if (!inv) return fail('Invoice not found.', 404)
  if (inv.status === 'paid') return json({ invoice: inv })
  if (inv.status !== 'open') return fail(`This invoice is ${inv.status}.`)
  if (inv.stripe_invoice_id) await stripe.invoices.pay(inv.stripe_invoice_id, { paid_out_of_band: true })
  const { data: row, error } = await supa.from('invoices')
    .update({ status: 'paid', method: method || 'other', paid_at: new Date().toISOString() })
    .eq('id', invoiceId).select().single()
  if (error) return fail(error.message, 500)
  return json({ invoice: row })
}

async function voidInvoice(supa: SupabaseClient, invoiceId: string) {
  const inv = await loadInvoice(supa, invoiceId)
  if (!inv) return fail('Invoice not found.', 404)
  if (inv.status === 'void') return json({ invoice: inv })
  if (inv.status !== 'open') return fail(`Only unpaid invoices can be voided (this one is ${inv.status}).`)
  if (inv.stripe_invoice_id) await stripe.invoices.voidInvoice(inv.stripe_invoice_id)
  const { data: row, error } = await supa.from('invoices').update({ status: 'void' }).eq('id', invoiceId).select().single()
  if (error) return fail(error.message, 500)
  return json({ invoice: row })
}
