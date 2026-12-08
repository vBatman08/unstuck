import { describe, expect, it } from 'vitest'
import { FAIL_BACKOFF_MS, shouldAutoCheck } from './autoCheck'

describe('shouldAutoCheck', () => {
  const f = { url: 'https://a.example/x.ics', at: 1_000_000 }
  it('runs when nothing failed', () => {
    expect(shouldAutoCheck(null, f.url, f.at)).toBe(true)
    expect(shouldAutoCheck(undefined, f.url, f.at)).toBe(true)
  })
  it('waits 6 hours after a failure of the same link', () => {
    expect(shouldAutoCheck(f, f.url, f.at + 1)).toBe(false)
    expect(shouldAutoCheck(f, f.url, f.at + FAIL_BACKOFF_MS - 1)).toBe(false)
    expect(shouldAutoCheck(f, f.url, f.at + FAIL_BACKOFF_MS)).toBe(true)
  })
  it('runs at once when the saved link changed', () => {
    expect(shouldAutoCheck(f, 'https://a.example/y.ics', f.at + 1)).toBe(true)
  })
})
