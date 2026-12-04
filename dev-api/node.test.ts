import { describe, expect, it } from 'vitest'
import { toRequest } from './node.ts'

describe('dev middleware request', () => {
  it('replaces a forged CF-Connecting-IP with the socket address', async () => {
    const req = {
      headers: { 'cf-connecting-ip': '6.6.6.6', 'CF-Connecting-IP': '7.7.7.7', host: 'localhost:5173' },
      socket: { remoteAddress: '::1' },
      method: 'GET',
      url: '/api/me',
    }
    const r = await toRequest(req as never)
    expect(r.headers.get('cf-connecting-ip')).toBe('::1')
  })
})
