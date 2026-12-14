// plaid — called by the CRM (supabase.functions.invoke) with the user's session.
// Actions:
//   { action: 'link', importFrom }                       → token that opens Plaid's bank sign-in
//   { action: 'link', connectionId }                     → same, to sign back in to a connected bank
//   { action: 'connect', publicToken, institution, importFrom } → save the connection, first sync
//   { action: 'sync', connectionId? }                    → pull new charges into expenses
//   { action: 'disconnect', connectionId, removeExpenses } → cut access at Plaid and forget it
// Plaid's keys live only here (secrets PLAID_CLIENT_ID / PLAID_SECRET). The bank access token is
// in plaid_tokens, which the browser can't read. The service role skips row security, so every
// query below filters by the signed-in user's id.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { corsHeaders } from '../_shared/cors.ts'
import { findMatch, guessCategory, isPayment, learnCategories, txDate, txMerchant, type Expense, type SeenTx, type Tx } from './logic.ts'

const PLAID_ENV = Deno.env.get('PLAID_ENV') || 'production'
const REDIRECT = Deno.env.get('PLAID_REDIRECT_URI') || undefined

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
const fail = (error: string, status = 400) => json({ error }, status)

class PlaidError extends Error { constructor(public code: string, message: string) { super(message) } }
async function plaid(path: string, body: Record<string, unknown>) {
  const res = await fetch(`https://${PLAID_ENV}.plaid.com${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: Deno.env.get('PLAID_CLIENT_ID'), secret: Deno.env.get('PLAID_SECRET'), ...body }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new PlaidError(data.error_code || String(res.status), data.display_message || data.error_message || 'Plaid request failed.')
  return data
}
// deno-lint-ignore no-explicit-any
const ok = <T>({ data, error }: { data: T; error: any }): T => { if (error) throw new Error(error.message); return data }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return fail('Method not allowed', 405)
  if (!Deno.env.get('PLAID_CLIENT_ID') || !Deno.env.get('PLAID_SECRET')) return fail('Plaid’s keys aren’t set yet. See step 4 in PLAID-SETUP.md.', 500)

  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: userData } = await admin.auth.getUser(jwt)
  const userId = userData?.user?.id
  if (!userId) return fail('Please sign in again.', 401)

  // deno-lint-ignore no-explicit-any
  let body: Record<string, any>
  try { body = await req.json() } catch { return fail('Invalid request body.') }

  try {
    // Checked before opening the bank sign-in: a connection we can't save would be wasted.
    const { error: missing } = await admin.from('bank_connections').select('id').limit(1)
    if (missing) return fail('The database isn’t ready: run supabase/add-bank-sync.sql in Supabase first.')

    if (body.action === 'link') return await link(admin, userId, body.importFrom, body.connectionId)
    if (body.action === 'connect') return await connect(admin, userId, body.publicToken, body.institution, body.importFrom)
    if (body.action === 'sync') return await syncAll(admin, userId, body.connectionId)
    if (body.action === 'disconnect') return await disconnect(admin, userId, body.connectionId, !!body.removeExpenses)
    return fail('Unknown action.')
  } catch (e) {
    console.error((e as PlaidError).code || '', (e as Error).message)
    return fail((e as Error).message || 'Something went wrong talking to Plaid.')
  }
})

const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s))

async function tokenFor(admin: SupabaseClient, userId: string, connectionId: string) {
  const row = ok(await admin.from('plaid_tokens').select('*').eq('connection_id', connectionId).eq('user_id', userId).maybeSingle())
  if (!row) throw new Error('That card isn’t connected any more.')
  return row as { connection_id: string; access_token: string; cursor: string | null }
}

async function link(admin: SupabaseClient, userId: string, importFrom: unknown, connectionId?: string) {
  const common = { client_name: 'Limb CRM', language: 'en', country_codes: ['US'], user: { client_user_id: userId }, redirect_uri: REDIRECT }
  if (connectionId) {
    const { access_token } = await tokenFor(admin, userId, connectionId)
    return json({ linkToken: (await plaid('/link/token/create', { ...common, access_token })).link_token })
  }
  if (!isDate(importFrom)) return fail('Pick a start date.')
  // Ask the bank for only as much history as we'll use (Plaid allows 30 to 730 days).
  const days = Math.min(730, Math.max(30, Math.ceil((Date.now() - Date.parse(importFrom)) / 864e5) + 1))
  const { link_token } = await plaid('/link/token/create', {
    ...common, products: ['transactions'], transactions: { days_requested: days },
    account_filters: { credit: { account_subtypes: ['credit card'] } },
  })
  return json({ linkToken: link_token })
}

async function cardsOf(access_token: string) {
  const { accounts } = await plaid('/accounts/get', { access_token })
  return (accounts as { account_id: string; name: string; mask: string | null; type: string }[])
    .filter((a) => a.type === 'credit').map((a) => ({ id: a.account_id, name: a.name, mask: a.mask }))
}

async function connect(admin: SupabaseClient, userId: string, publicToken: unknown, institution: unknown, importFrom: unknown) {
  if (typeof publicToken !== 'string' || !isDate(importFrom)) return fail('Missing connection details.')
  const { access_token } = await plaid('/item/public_token/exchange', { public_token: publicToken })
  let id: string | null = null
  try {
    const accounts = await cardsOf(access_token)
    if (!accounts.length) throw new Error('No credit card was shared. Try again and tick your card on the bank’s page.')
    const conn = ok(await admin.from('bank_connections').insert({ user_id: userId, institution: typeof institution === 'string' ? institution.slice(0, 80) : null, accounts, import_from: importFrom }).select('id').single())
    id = conn!.id
    ok(await admin.from('plaid_tokens').insert({ connection_id: id, user_id: userId, access_token }))
  } catch (e) {
    // Nothing half-connected: cut the access we were just given.
    if (id) await admin.from('bank_connections').delete().eq('id', id).eq('user_id', userId)
    await plaid('/item/remove', { access_token }).catch(() => {})
    throw e
  }
  // The card is connected either way; a hiccup here is retried by the next sync.
  const result = await syncOne(admin, userId, id!).catch((e) => { console.error('First sync', e.message); return { added: 0, leftOut: 0 } })
  return json({ connectionId: id, ...result })
}

async function syncAll(admin: SupabaseClient, userId: string, connectionId?: string) {
  let q = admin.from('bank_connections').select('id').eq('user_id', userId)
  if (connectionId) q = q.eq('id', connectionId)
  const total: { added: number; leftOut: number; needsLogin?: boolean } = { added: 0, leftOut: 0 }
  for (const c of ok(await q) || []) { const r = await syncOne(admin, userId, c.id); total.added += r.added; total.leftOut += r.leftOut; if ('needsLogin' in r) total.needsLogin = true }
  return json(total)
}

// Supabase returns at most 1000 rows at a time.
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>) {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const rows = ok(await page(from, from + 999)) as T[]
    out.push(...rows)
    if (rows.length < 1000) return out
  }
}
const chunks = <T>(list: T[], n = 200) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))

// Everything since the cursor. If the bank's data changes mid-read, Plaid wants the whole read restarted.
async function readChanges(access_token: string, start: string | null) {
  for (let attempt = 0; ; attempt++) {
    const changed: Tx[] = [], removed: string[] = []
    let cursor = start || undefined, status = ''
    try {
      for (;;) {
        const r = await plaid('/transactions/sync', { access_token, cursor, count: 500 })
        changed.push(...r.added, ...r.modified)
        removed.push(...r.removed.map((x: { transaction_id: string }) => x.transaction_id))
        cursor = r.next_cursor || undefined; status = r.transactions_update_status
        if (!r.has_more) return { changed, removed, cursor: cursor || null, status }
      }
    } catch (e) {
      if ((e as PlaidError).code !== 'TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION' || attempt >= 3) throw e
    }
  }
}

async function syncOne(admin: SupabaseClient, userId: string, connectionId: string) {
  const token = await tokenFor(admin, userId, connectionId)
  const conn = ok(await admin.from('bank_connections').select('*').eq('id', connectionId).eq('user_id', userId).single())!
  const setConn = async (patch: Record<string, unknown>) => ok(await admin.from('bank_connections').update(patch).eq('id', connectionId).eq('user_id', userId))

  let changes
  try { changes = await readChanges(token.access_token, token.cursor) } catch (e) {
    if (!['ITEM_LOGIN_REQUIRED', 'ACCESS_NOT_GRANTED'].includes((e as PlaidError).code)) throw e
    await setConn({ status: 'login_required' })
    return { added: 0, leftOut: 0, needsLogin: true }
  }
  // Signing back in can add or drop cards, so refresh the list once it works again.
  const accounts = conn.status === 'ok' ? conn.accounts : await cardsOf(token.access_token)
  const cards = new Set(accounts.map((a: { id: string }) => a.id))

  const seen = await allRows<SeenTx>((a, b) => admin.from('bank_transactions').select('id, connection_id, merchant, category, status, matched_expense_id, date, amount').eq('user_id', userId).order('id').range(a, b))
  const expenses = (await allRows<Expense>((a, b) => admin.from('expenses').select('id, amount, date, vendor, note, category, recurring, bank_tx_id').eq('user_id', userId).order('id').range(a, b)))
    .map((e) => ({ ...e, amount: Number(e.amount) }))
  const seenById = new Map(seen.map((s) => [s.id, s]))

  // Charges the bank took back
  for (const ids of chunks(changes.removed.filter((id) => seenById.has(id)))) {
    ok(await admin.from('expenses').delete().eq('user_id', userId).in('bank_tx_id', ids))
    ok(await admin.from('bank_transactions').delete().eq('user_id', userId).in('id', ids))
  }
  const gone = new Set(changes.removed)

  // Pending charges change amount and id when they post, so wait for that.
  const posted = [...new Map(changes.changed.filter((t) => !t.pending && cards.has(t.account_id) && !gone.has(t.transaction_id)).map((t) => [t.transaction_id, t])).values()]

  // Corrections to charges we already have. Anything you edited yourself is left alone.
  for (const t of posted) {
    const old = seenById.get(t.transaction_id)
    if (!old) continue
    const date = txDate(t)
    if (Number(old.amount) === t.amount && old.date === date) continue
    if (Number(old.amount) !== t.amount) ok(await admin.from('expenses').update({ amount: t.amount }).eq('user_id', userId).eq('bank_tx_id', old.id).eq('amount', old.amount))
    if (old.date !== date) ok(await admin.from('expenses').update({ date }).eq('user_id', userId).eq('bank_tx_id', old.id).eq('date', old.date))
    ok(await admin.from('bank_transactions').update({ amount: t.amount, date }).eq('user_id', userId).eq('id', old.id))
  }

  const learned = learnCategories(seen, expenses)
  // One expense answers for one charge, per connection: a reconnected card sends the same charges again.
  const used = new Set(seen.filter((s) => s.connection_id === connectionId).map((s) => s.matched_expense_id).filter(Boolean) as string[])
  const txConnection = new Map(seen.map((s) => [s.id, s.connection_id]))
  const rows = posted
    .filter((t) => !seenById.has(t.transaction_id) && txDate(t) >= conn.import_from)
    .sort((a, b) => txDate(a).localeCompare(txDate(b)))
    .map((t) => {
      const payment = isPayment(t)
      const match = payment ? null : findMatch(t, expenses, used, txConnection, connectionId)
      if (match && !match.recurring) used.add(match.id)
      return {
        id: t.transaction_id, user_id: userId, connection_id: connectionId, account_id: t.account_id, date: txDate(t), amount: t.amount,
        merchant: txMerchant(t), plaid_category: t.personal_finance_category?.detailed || null, category: payment ? null : guessCategory(t, learned),
        status: payment ? 'payment' : match ? 'matched' : 'added', matched_expense_id: match?.id ?? null,
      }
    })

  // Expenses first, then the "seen" rows, then the cursor: if this stops halfway, the next sync
  // repeats it and the unique charge id keeps anything from being added twice.
  const add = rows.filter((r) => r.status === 'added')
  for (const part of chunks(add, 500)) {
    ok(await admin.from('expenses').upsert(part.map((r) => ({ user_id: userId, amount: r.amount, category: r.category, date: r.date, vendor: r.merchant, recurring: false, bank_tx_id: r.id })), { onConflict: 'bank_tx_id', ignoreDuplicates: true }))
  }
  for (const part of chunks(rows, 500)) ok(await admin.from('bank_transactions').upsert(part, { onConflict: 'id', ignoreDuplicates: true }))
  ok(await admin.from('plaid_tokens').update({ cursor: changes.cursor }).eq('connection_id', connectionId).eq('user_id', userId))
  await setConn({ status: 'ok', accounts, last_synced_at: new Date().toISOString(), history_done: conn.history_done || changes.status === 'HISTORICAL_UPDATE_COMPLETE' })
  return { added: add.length, leftOut: rows.length - add.length }
}

async function disconnect(admin: SupabaseClient, userId: string, connectionId: string, removeExpenses: boolean) {
  const { access_token } = await tokenFor(admin, userId, connectionId)
  await plaid('/item/remove', { access_token }).catch((e: PlaidError) => {
    if (!['ITEM_NOT_FOUND', 'INVALID_ACCESS_TOKEN'].includes(e.code)) throw e // already gone is fine
  })
  if (removeExpenses) {
    const mine = await allRows<{ id: string }>((a, b) => admin.from('bank_transactions').select('id').eq('user_id', userId).eq('connection_id', connectionId).order('id').range(a, b))
    for (const part of chunks(mine.map((t) => t.id))) {
      ok(await admin.from('expenses').delete().eq('user_id', userId).in('bank_tx_id', part))
      ok(await admin.from('bank_transactions').delete().eq('user_id', userId).in('id', part))
    }
  }
  ok(await admin.from('bank_connections').delete().eq('id', connectionId).eq('user_id', userId))
  return json({ ok: true })
}
