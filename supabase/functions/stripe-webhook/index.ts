// stripe-webhook — receives events from Stripe (no Supabase session; deploy with
// --no-verify-jwt). Every request is verified against STRIPE_WEBHOOK_SECRET before
// anything is touched, then the matching invoices row is updated with the service role.
// Only invoices the CRM created are matched (by stripe_invoice_id); others are ignored.
import Stripe from 'npm:stripe@17.7.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

const stripe = new Stripe(Deno.env.get('STRIPE_SECRET_KEY') ?? '', { httpClient: Stripe.createFetchHttpClient() })
const cryptoProvider = Stripe.createSubtleCryptoProvider()

Deno.serve(async (req) => {
  const signature = req.headers.get('Stripe-Signature')
  const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET')
  if (!signature || !secret) return new Response('Missing signature or webhook secret', { status: 400 })

  let event: Stripe.Event
  try {
    event = await stripe.webhooks.constructEventAsync(await req.text(), signature, secret, undefined, cryptoProvider)
  } catch (e) {
    return new Response(`Webhook signature check failed: ${(e as Error).message}`, { status: 400 })
  }

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const inv = event.data.object as Stripe.Invoice
  let patch: Record<string, unknown> | null = null

  switch (event.type) {
    case 'invoice.paid': {
      const paidAt = inv.status_transitions?.paid_at
      patch = { status: 'paid', paid_at: new Date((paidAt ?? Date.now() / 1000) * 1000).toISOString() }
      // "Paid outside Stripe" already recorded cash/check/etc. — don't overwrite that method
      if (!inv.paid_out_of_band) patch.method = 'stripe'
      break
    }
    case 'invoice.voided':
      patch = { status: 'void' }
      break
    case 'invoice.marked_uncollectible':
      patch = { status: 'uncollectible' }
      break
  }

  if (patch) {
    const { error } = await admin.from('invoices').update(patch).eq('stripe_invoice_id', inv.id)
    if (error) {
      console.error(error)
      return new Response('Database update failed', { status: 500 }) // Stripe will retry
    }
  }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } })
})
