// CORS for functions called from the browser. Auth is enforced by the user's JWT,
// not by origin, so any origin may call (it still needs a signed-in session).
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
