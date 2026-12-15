// Saving the plan when the browser may be out of space. The sync record keeps a second copy of the plan (its base),
// so if the plan itself cannot be saved while a record exists, the record goes first and the plan is saved again.
import { SYNC_KEY } from './key'

interface Storage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** 'syncStopped' means the record was removed to make room: the caller turns sync off in memory too. */
export function saveWithSyncFallback(storage: Storage, key: string, json: string): 'saved' | 'syncStopped' | 'failed' {
  try {
    storage.setItem(key, json)
    return 'saved'
  } catch {
    // fall through
  }
  try {
    if (storage.getItem(SYNC_KEY) === null) return 'failed'
    storage.removeItem(SYNC_KEY)
    storage.setItem(key, json)
    return 'syncStopped'
  } catch {
    return 'failed'
  }
}
