# Card charges from Plaid: setup

```
Expenses tab ── supabase.functions.invoke ──► plaid function ──► Plaid ──► Chase
     ▲                                        (holds the keys)
     └──────── expenses table ◄── new posted charges
```

Plaid's keys live only in Supabase's secrets. The key to your card lives in a table the
browser can't read. Neither goes in the code, the repo, Railway, or chat. You sign in to Chase
on Chase's own page, so the CRM never sees your Chase password, and the access is read-only.

## 1. Turn off public sign-ups (do this first)
Supabase → Authentication → Sign In / Providers → turn off **Allow new users to sign up**.
Your own login keeps working.

## 2. Database
Supabase → SQL Editor → paste `supabase/add-bank-sync.sql` → Run. The "destructive" warning is
about two access rules it replaces; no data is touched.

## 3. Plaid account
1. Sign up at https://dashboard.plaid.com/signup, then fill out the Trial form at
   https://dashboard.plaid.com/trial-plan (free, real data, up to 10 connections ever;
   disconnecting doesn't give one back). Don't press "Get Production access": that's the paid
   application, and it can't be switched back to a Trial.
2. Developers → API → **Allowed redirect URIs** → add `https://limb-crm-production.up.railway.app/`
3. Customize → Link → default customization → Data Transparency → tick "Do business accounting
   and tax preparation", United States and English only → **Publish**.
4. Developers → Keys → keep the **client_id** and the **Production** secret handy for step 4.

## 4. Keys and deploy
Supabase → Edge Functions → Secrets → add:

| Name | Value |
|---|---|
| `PLAID_CLIENT_ID` | your client_id |
| `PLAID_SECRET` | your Production secret |
| `PLAID_REDIRECT_URI` | `https://limb-crm-production.up.railway.app/` (exactly as in step 3) |

Then:
```bash
supabase functions deploy plaid --project-ref vcyuabhdybracpqjkxzw --workdir ~/Desktop/limb/limb-crm
```

## 5. Connect
CRM → Expenses → pick a start date → **Connect card** → Chase → tick your business card.

## How it behaves
- Only **posted** charges come in, usually 1 to 3 days after you swipe.
- It checks for new charges when you open the CRM (at most every 6 hours), or when you press **Check now**.
- Left out, and listed under "charges left out": payments to the card, charges that match an
  expense you already typed in, and charges covered by a recurring expense.
- If you add a recurring expense *after* its charges have come in, delete those earlier card
  charges, or they count twice.
- Change a charge's category and later charges from that store follow it.
- Deleting a card charge is permanent; it won't come back on the next sync.
- If Chase asks you to sign in again, use the **Sign in again** button. Don't disconnect and
  reconnect, which uses up another of the 10 connections.

## Troubleshooting
| Message in the CRM | Fix |
|---|---|
| "Card syncing isn't set up yet" | Step 4: deploy the function. |
| "Plaid's keys aren't set yet" | Step 4: add the secrets. |
| "The database isn't ready" | Step 2. |
| "Data Transparency Messaging use case is required" | Step 3, item 3. |
| "Your account is not enabled for transactions" | The Trial or Production request isn't approved yet, or doesn't include Transactions. Check https://dashboard.plaid.com/settings/team/products |
| Anything about a redirect URI | The address in step 3 and `PLAID_REDIRECT_URI` must match exactly. |
| "invalid client_id or secret" | Use the Production secret, not Sandbox. |
