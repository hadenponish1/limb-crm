// The decisions behind importing card charges, kept free of network and database calls.

export type Tx = {
  transaction_id: string; account_id: string; amount: number; date: string; authorized_date?: string | null
  merchant_name?: string | null; name?: string | null; pending?: boolean
  personal_finance_category?: { primary?: string | null; detailed?: string | null } | null
}
export type Expense = { id: string; amount: number; date: string; vendor: string | null; note?: string | null; category: string | null; recurring: boolean; bank_tx_id: string | null }
export type SeenTx = { id: string; connection_id: string | null; merchant: string | null; category: string | null; status: string; matched_expense_id: string | null; date: string; amount: number }

export const txDate = (t: Tx) => t.authorized_date || t.date
export const txMerchant = (t: Tx) => (t.merchant_name || t.name || 'Card charge').trim()
const cents = (n: number) => Math.round(Number(n) * 100)
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5

// Paying the card off isn't spending: the purchases already were.
export function isPayment(t: Tx) {
  const p = t.personal_finance_category?.primary || ''
  const d = t.personal_finance_category?.detailed || ''
  if (d === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT') return true
  if (t.amount >= 0) return false
  return p === 'TRANSFER_IN' || p === 'LOAN_PAYMENTS' || /payment|autopay|thank you/i.test(`${t.name || ''} ${t.merchant_name || ''}`)
}

// Names Plaid tends to file under something unhelpful for a landscaper.
const BY_NAME: [RegExp, string][] = [
  [/site\s?one|nursery|landscap|mulch|\bsod\b|\bstone\b|garden|home depot|lowe'?s/i, 'Materials'],
  [/wawa|sheetz|racetrac|7-eleven|exxon|shell oil|sunoco/i, 'Fuel / Gas'],
  [/landfill|transfer station|waste|\bdump\b/i, 'Dump / Disposal'],
  [/stihl|tractor supply|harbor freight|northern tool/i, 'Tools & Equipment'],
  // Ads before software: "Google Ads" is marketing, other Google charges are software.
  [/google\s*ads|facebk|facebook|meta\s*ads|instagram|nextdoor|yelp|angi\b|angie|thumbtack|vistaprint|mailchimp|constant contact/i, 'Marketing'],
  [/google|adobe|openai|anthropic|claude|microsoft|quickbooks|intuit|canva|railway|supabase|zapier|jobber|squarespace|wix|godaddy/i, 'Software'],
]
const BY_DETAIL: Record<string, string> = {
  TRANSPORTATION_GAS: 'Fuel / Gas',
  GENERAL_SERVICES_AUTOMOTIVE: 'Vehicle & Maintenance',
  LOAN_PAYMENTS_CAR_PAYMENT: 'Vehicle & Maintenance',
  TRAVEL_RENTAL_CARS: 'Vehicle & Maintenance',
  GENERAL_SERVICES_INSURANCE: 'Insurance',
  RENT_AND_UTILITIES_SEWAGE_AND_WASTE_MANAGEMENT: 'Dump / Disposal',
  GENERAL_MERCHANDISE_OFFICE_SUPPLIES: 'Office / Admin',
  GENERAL_SERVICES_ACCOUNTING_AND_FINANCIAL_PLANNING: 'Office / Admin',
  GENERAL_SERVICES_CONSULTING_AND_LEGAL: 'Office / Admin',
  GENERAL_SERVICES_POSTAGE_AND_SHIPPING: 'Office / Admin',
}
const BY_PRIMARY: Record<string, string> = {
  HOME_IMPROVEMENT: 'Materials',
  TRANSPORTATION: 'Vehicle & Maintenance',
  BANK_FEES: 'Office / Admin',
  RENT_AND_UTILITIES: 'Office / Admin',
  GOVERNMENT_AND_NON_PROFIT: 'Office / Admin',
  FOOD_AND_DRINK: 'Food, Snacks & Misc',
}
export function guessCategory(t: Tx, learned: Map<string, string>) {
  const merchant = txMerchant(t)
  const known = learned.get(merchant.toLowerCase())
  if (known) return known
  const hit = BY_NAME.find(([re]) => re.test(merchant))
  if (hit) return hit[1]
  const c = t.personal_finance_category
  return BY_DETAIL[c?.detailed || ''] || BY_PRIMARY[c?.primary || ''] || 'Other'
}

// When you change a charge's category, later charges from that store follow it.
export function learnCategories(seen: SeenTx[], expenses: Expense[]) {
  const byTx = new Map(expenses.filter((e) => e.bank_tx_id).map((e) => [e.bank_tx_id, e]))
  const out = new Map<string, string>()
  for (const s of [...seen].sort((a, b) => a.date.localeCompare(b.date))) {
    const e = byTx.get(s.id)
    if (e?.category && s.merchant && e.category !== s.category) out.set(s.merchant.toLowerCase(), e.category)
  }
  return out
}

const NOISE = new Set(['the', 'and', 'inc', 'llc', 'com', 'www', 'store', 'card', 'payment', 'purchase', 'for'])
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9]{3,}/g) || []).filter((w) => !NOISE.has(w)))
const shareWord = (a: string, b: string) => { const w = words(a); return [...words(b)].some((x) => w.has(x)) }

// Is this charge already in Expenses? Either typed in by hand, covered by a recurring expense
// (which already counts every month), or imported through an earlier connection to the card.
export function findMatch(t: Tx, expenses: Expense[], used: Set<string>, txConnection: Map<string, string | null>, connectionId: string) {
  const merchant = txMerchant(t), date = txDate(t)
  const free = expenses.filter((e) => {
    if (e.recurring || used.has(e.id) || cents(e.amount) !== cents(t.amount)) return false
    if (e.bank_tx_id) {
      const from = txConnection.get(e.bank_tx_id)
      return from !== undefined && from !== connectionId && daysApart(e.date, date) <= 1 && shareWord(merchant, e.vendor || '')
    }
    // Same store: allow a few days. Different wording: only an odd amount (not $20.00) close by.
    const apart = daysApart(e.date, date)
    return shareWord(merchant, `${e.vendor || ''} ${e.note || ''}`) ? apart <= 5 : apart <= 2 && cents(t.amount) % 100 !== 0
  })
  if (free.length) return free.sort((a, b) => daysApart(a.date, date) - daysApart(b.date, date))[0]
  return expenses.find((e) => e.recurring && t.amount > 0 && date >= e.date
    && Math.abs(e.amount - t.amount) <= Math.max(1, e.amount * 0.05) && shareWord(merchant, `${e.vendor || ''} ${e.note || ''}`)) || null
}
