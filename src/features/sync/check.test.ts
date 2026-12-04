import { describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const data: Record<string, string> = {}
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => void (data[k] = v),
    removeItem: (k: string) => void delete data[k],
  }
})

import { useStore } from '../../store'
import { runCheck } from './check'
import { useSync } from './syncStore'

describe('runCheck', () => {
  it('sets the banner for the source id and never writes tasks', async () => {
    const before = useStore.getState().state.tasks
    const r = await runCheck(
      {
        id: 'canvas-session',
        load: () =>
          Promise.resolve([
            { uid: 'event-assignment-1', summary: 'Essay [BIO 101]', start: '2099-01-02T23:59', allDay: false, exdates: [], transparent: false },
          ]),
      },
      { setBanner: true },
    )
    expect(r.kind).toBe('review')
    expect(useSync.getState().pending?.feedId).toBe('canvas-session')
    expect(useStore.getState().state.tasks).toBe(before)
    expect(useStore.getState().state.tasks).toEqual(before)
  })
})
