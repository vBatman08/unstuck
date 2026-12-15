// The real sync engine for this page: wires the pure core to the store, the account and the browser.
import { API_BASE } from '../../config'
import { IS_EXTENSION } from '../../ext/env'
import { useStore } from '../../store'
import { useAccount } from '../account'
import { createPlanSync } from './core'
import type { LockManagerLike } from './core'

function storage() {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export const planSync = createPlanSync({
  // Never in the extension (paused), and only where there is a server.
  enabled: !IS_EXTENSION && API_BASE !== '',
  apiBase: API_BASE,
  fetch: (...args) => globalThis.fetch(...args),
  storage: storage(),
  now: () => Date.now(),
  account: () => {
    const a = useAccount.getState().account
    return a ? { token: a.token, email: a.email, owner: a.owner === true } : null
  },
  getState: () => useStore.getState().state,
  setState: (state) => useStore.setState({ state }),
  visible: () => typeof document === 'undefined' || document.visibilityState === 'visible',
  locks: typeof navigator !== 'undefined' && 'locks' in navigator ? (navigator.locks as unknown as LockManagerLike) : null,
})
