import { describe, expect, it } from 'vitest'
import { mockPages } from './canvasMock.ts'

describe('canvas mock fixtures', () => {
  it('has two pages with every item due in the future', () => {
    const now = new Date()
    const pages = mockPages(now)
    expect(pages).toHaveLength(2)
    for (const item of pages.flat()) {
      const plannable = item.plannable as { due_at?: string }
      if (plannable.due_at) expect(new Date(plannable.due_at).getTime()).toBeGreaterThan(now.getTime())
    }
  })
})
