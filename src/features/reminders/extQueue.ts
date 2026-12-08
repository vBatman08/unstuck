// Extension only (loaded behind a VITE_TARGET check): hands the reminder queue to the service worker
// through chrome.storage.local. Writes only when the content changed.
import type { Reminder } from '../../types'
import { extApi } from '../../ext/browser'
import { QUEUE_KEY, toStored } from './queue'

let last: string | undefined
let chain: Promise<void> = Promise.resolve()

export function syncQueue(queue: Reminder[]): Promise<void> {
  const json = JSON.stringify(toStored(queue))
  chain = chain.then(async () => {
    const api = extApi()
    if (!api) return
    try {
      if (last === undefined) {
        const stored = await api.storageGet(QUEUE_KEY)
        last = stored === undefined ? '' : JSON.stringify(stored)
      }
      if (json === last) return
      await api.storageSet(QUEUE_KEY, JSON.parse(json))
      last = json
    } catch {
      last = undefined // try again next time
    }
  })
  return chain
}
