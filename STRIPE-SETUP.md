# Stripe invoicing — setup (test mode first)

How it fits together:

```
CRM (browser) ── supabase.functions.invoke ──► stripe-invoice  ──► Stripe API
                                                (holds the key)       │ emails the invoice
                                                                      ▼
Invoices table ◄── stripe-webhook ◄──── "invoice.paid" event ◄── customer pays
```

The Stripe secret key lives only in the Edge Functions (as a Supabase secret). It never
goes in the CRM code, the repo, Railway, or chat.

## 1. Database
Supabase → SQL Editor → paste `supabase/add-invoicing.sql` → Run. It only adds things
(a `completed_at` column on jobs, `stripe_customer_id` on clients, and an `invoices` table).

## 2. Stripe test keys
Stripe Dashboard → switch to **Test mode / Sandbox** → Developers → **API keys** → reveal
the **Secret key** (`sk_test_…`). Keep it in your clipboard for step 4.

## 3. Supabase CLI (one time)
```bash
brew install supabase/tap/supabase
supabase login
cd ~/Desktop/limb/limb-crm
supabase init          # only if supabase/config.toml doesn't exist yet; say no to the IDE prompts
supabase link --project-ref vcyuabhdybracpqjkxzw
```
(The project ref is the id in your Supabase dashboard URL. Use yours if it differs.)

## 4. Store the key and deploy
```bash
supabase secrets set STRIPE_SECRET_KEY=sk_test_...your_key...
supabase functions deploy stripe-invoice
supabase functions deploy stripe-webhook --no-verify-jwt
```
`--no-verify-jwt` is only for the webhook, because Stripe can't send a Supabase login. It
checks Stripe's signature instead (next step).

## 5. Webhook (so payments show up as Paid)
Stripe Dashboard (test mode) → Developers → **Webhooks** (or Workbench → Event destinations)
→ **Add endpoint**:
- URL: `https://vcyuabhdybracpqjkxzw.supabase.co/functions/v1/stripe-webhook`
- Events: `invoice.paid`, `invoice.voided`, `invoice.marked_uncollectible`

Copy the endpoint's **Signing secret** (`whsec_…`), then:
```bash
supabase secrets set STRIPE_WEBHOOK_SECRET=whsec_...
```

## 6. Reminders
Stripe Dashboard → Settings → Billing → invoice emails/reminders → turn on reminders for
one-off invoices. (Invoices are due on receipt; no tax line is added.)

## 7. Deploy the CRM
```bash
git push
```

## 8. Test it
1. Make a test client with **your own email** (Stripe's test mode may only deliver email to
   your own account addresses; if nothing arrives, use **View invoice** in the CRM).
2. Open one of their jobs → **Mark complete** → **Send invoice**.
3. Open the invoice → pay with card `4242 4242 4242 4242`, any future expiry, any CVC.
4. Back in the CRM, the Invoices tab shows it **Paid · Stripe** within a few seconds
   (switch away from the tab and back if it doesn't refresh on its own).

Test invoices are tagged **TEST** in the CRM.

## Going live later
Set `STRIPE_SECRET_KEY` to your live key (`sk_live_…`), add the same webhook endpoint in
live mode and set its new `whsec_…`. Clients get fresh live-mode Stripe customers
automatically.

## Troubleshooting
| Message in the CRM | Fix |
|---|---|
| "Billing isn't set up yet…" | Step 4: deploy `stripe-invoice`. |
| "STRIPE_SECRET_KEY is not set…" | Step 4: set the secret. |
| Paid in Stripe but still Unpaid in the CRM | Step 5: check the webhook's delivery log in Stripe, and that `STRIPE_WEBHOOK_SECRET` matches. |
| Any other Stripe error | It's shown as-is. Send it to Claude. |
