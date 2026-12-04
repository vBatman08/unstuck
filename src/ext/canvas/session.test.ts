import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  const data: Record<string, string> = {}
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => void (data[k] = v),
    removeItem: (k: string) => void delete data[k],
  }
  return { data, removeOrigin: vi.fn(() => Promise.resolve()) }
})

vi.mock('../browser', () => ({ extApi: () => ({ removeOrigin: h.removeOrigin }) }))

import { CANVAS_KEY, CANVAS_SESSION_ID, useSync } from '../../features/sync/syncStore'
import { forgetCanvasSession, saveCanvasSession } from './session'

describe('forgetCanvasSession', () => {
  beforeEach(() => h.removeOrigin.mockClear())

  it('removes the saved address, its last-synced entry and the permission', async () => {
    saveCanvasSession({ origin: 'https://school.instructure.com', name: 'Sam' })
    useSync.getState().markChecked(CANVAS_SESSION_ID, 1)
    expect(h.data[CANVAS_KEY]).toBeDefined()
    await forgetCanvasSession()
    expect(h.data[CANVAS_KEY]).toBeUndefined()
    expect(useSync.getState().session).toBeNull()
    expect(useSync.getState().lastChecked[CANVAS_SESSION_ID]).toBeUndefined()
    expect(h.removeOrigin).toHaveBeenCalledWith('https://school.instructure.com')
  })
})
