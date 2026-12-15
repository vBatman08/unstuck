// Mounted once in App: keeps the plan in step with the server while this page is visible and the owner has turned sync on.
import { useEffect, useSyncExternalStore } from 'react'
import { useStore } from '../../store'
import { useAccount } from '../account'
import { SYNC_KEY, SYNC_STOPPED_EVENT } from './key'
import type { SyncStatus } from './core'
import { planSync } from './planSync'

const UPLOAD_DELAY_MS = 1000
const POLL_MS = 5000

export function usePlanSync(): void {
  const account = useAccount((s) => s.account)
  const key = account ? `${account.token}|${account.email}|${account.owner === true}` : ''

  // Signed out or a different account: sync turns off on this browser, the plan stays.
  useEffect(() => {
    planSync.checkAccount()
  }, [key])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const now = () => void planSync.sync()
    const settled = () => {
      clearTimeout(timer)
      timer = setTimeout(now, UPLOAD_DELAY_MS)
    }
    const unsubscribe = useStore.subscribe((s, prev) => {
      if (s.state !== prev.state) settled()
    })
    const poll = setInterval(now, POLL_MS)
    const onVisible = () => {
      if (document.visibilityState === 'visible') now()
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === SYNC_KEY || e.key === null) planSync.refresh()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', now)
    window.addEventListener('storage', onStorage)
    const onFull = () => planSync.storageFull()
    window.addEventListener(SYNC_STOPPED_EVENT, onFull)
    now()
    return () => {
      clearTimeout(timer)
      clearInterval(poll)
      unsubscribe()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', now)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(SYNC_STOPPED_EVENT, onFull)
    }
  }, [])
}

export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(planSync.subscribe, planSync.getStatus, planSync.getStatus)
}
