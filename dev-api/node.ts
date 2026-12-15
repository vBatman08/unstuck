import type { IncomingMessage } from 'node:http'

/** Node request -> web Request. cf-connecting-ip is set here from the socket, never trusted from the client. */
export async function toRequest(req: IncomingMessage): Promise<Request> {
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) {
    if (k.toLowerCase() === 'cf-connecting-ip' || v === undefined) continue
    headers.set(k, Array.isArray(v) ? v.join(', ') : v)
  }
  headers.set('cf-connecting-ip', req.socket.remoteAddress ?? 'unknown')
  const method = req.method ?? 'GET'
  let body: Buffer | undefined
  if (method !== 'GET' && method !== 'HEAD') {
    const chunks: Buffer[] = []
    let size = 0
    for await (const c of req) {
      size += (c as Buffer).length
      if (size > 2 * 1024 * 1024) break
      chunks.push(c as Buffer)
    }
    body = Buffer.concat(chunks)
  }
  return new Request(`http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`, { method, headers, body: body && new Uint8Array(body) })
}
