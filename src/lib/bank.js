// Plaid Link: the bank sign-in window. It has to be loaded from Plaid, and only when needed.
const SRC = 'https://cdn.plaid.com/link/v2/stable/link-initialize.js'
const PENDING = 'limb:plaid' // what we were connecting, for phones where the bank replaces this page

let loading = null
function loadPlaid() {
  if (window.Plaid) return Promise.resolve(window.Plaid)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = SRC
      s.onload = () => resolve(window.Plaid)
      s.onerror = () => { loading = null; s.remove(); reject(new Error('Couldn’t load the bank sign-in window. Check your connection or ad blocker.')) }
      document.head.appendChild(s)
    })
  }
  return loading
}

// Resolves with { publicToken, institution }, or null if the window was closed.
export async function openLink(linkToken, pending, receivedRedirectUri) {
  const Plaid = await loadPlaid()
  try { localStorage.setItem(PENDING, JSON.stringify({ linkToken, ...pending })) } catch (e) { /* only needed on phones */ }
  const done = () => { try { localStorage.removeItem(PENDING) } catch (e) { /* ignore */ } }
  return new Promise((resolve, reject) => {
    const handler = Plaid.create({
      token: linkToken,
      ...(receivedRedirectUri ? { receivedRedirectUri } : {}),
      onSuccess: (publicToken, meta) => { done(); resolve({ publicToken, institution: meta?.institution?.name || null }) },
      onExit: (err) => { done(); handler.destroy(); err ? reject(new Error(err.display_message || err.error_message || 'The bank sign-in didn’t finish.')) : resolve(null) },
    })
    handler.open()
  })
}

export const isBankReturn = () => new URLSearchParams(window.location.search).has('oauth_state_id')

// Coming back from the bank's own page: hands over what was pending, once, and tidies the URL.
export function takeBankReturn() {
  if (!isBankReturn()) return null
  const uri = window.location.href
  window.history.replaceState({}, '', window.location.pathname)
  try { const p = JSON.parse(localStorage.getItem(PENDING)); return p?.linkToken ? { ...p, uri } : null } catch (e) { return null }
}
