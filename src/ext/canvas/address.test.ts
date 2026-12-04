import { describe, expect, it } from 'vitest'
import { normalizeCanvasAddress as n } from './address'

describe('normalizeCanvasAddress', () => {
  it('accepts a bare host, a full URL and a page URL', () => {
    expect(n('school.instructure.com')).toEqual({ ok: true, origin: 'https://school.instructure.com' })
    expect(n('  Canvas.School.edu ')).toEqual({ ok: true, origin: 'https://canvas.school.edu' })
    expect(n('https://school.instructure.com/courses/12/assignments/3?x=1')).toEqual({ ok: true, origin: 'https://school.instructure.com' })
  })
  it('forces https and keeps a port', () => {
    expect(n('http://canvas.school.edu/')).toEqual({ ok: true, origin: 'https://canvas.school.edu' })
    expect(n('canvas.school.edu:8443')).toEqual({ ok: true, origin: 'https://canvas.school.edu:8443' })
  })
  it('rejects empty, other schemes, addresses without a dot and numbers', () => {
    for (const bad of ['', '   ', 'ftp://x.edu', 'javascript:alert(1)', 'mailto:a@b.edu', 'canvas', '10.0.0.1', 'https://192.168.1.5/', '[::1]', 'http://[::1]:3000']) {
      expect(n(bad, { dev: false }).ok, bad).toBe(false)
    }
  })
  it('allows localhost:5175 only in development', () => {
    expect(n('localhost:5175', { dev: true })).toEqual({ ok: true, origin: 'http://localhost:5175' })
    expect(n('http://localhost:5175/', { dev: true })).toEqual({ ok: true, origin: 'http://localhost:5175' })
    expect(n('localhost:5175', { dev: false }).ok).toBe(false)
    expect(n('localhost:3000', { dev: true }).ok).toBe(false)
  })
})
