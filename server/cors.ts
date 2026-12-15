/** Adds CORS and no-store headers. Only origins listed in ALLOWED_ORIGINS get an allow header. */
export function withCors(res: Response, request: Request, allowed: string | undefined): Response {
  const headers = new Headers(res.headers)
  headers.set('Cache-Control', 'no-store')
  const origin = request.headers.get('Origin')
  if (origin && listOrigins(allowed).includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin)
    headers.set('Vary', 'Origin')
    if (request.method === 'OPTIONS') {
      headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
      headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Unstuck-Device')
      headers.set('Access-Control-Max-Age', '86400')
    }
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

const listOrigins = (allowed: string | undefined): string[] =>
  (allowed ?? '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter(Boolean)
