// useBridge: listens for what extension/public/bridge.js hands over from the website (the plan or the
// sign-in) and acts on it. Mounted once, in App, only in the extension build.
// A value is used only when the person pressed one of the "website" buttons in this browser in the last
// 10 minutes and the value itself is under 10 minutes old; anything else is deleted and ignored.
import { useCallback, useEffect, useState } from 'react'
import { useAccount } from '../../lib/account'
import { useInbox } from '../../features/import/inbox'
import { useStore } from '../../store'
import type { AppState } from '../../types'
import { useToast } from '../../ui'
import { extApi } from '../browser'
import type { ExtApi } from '../browser'
import { ACCOUNT_HANDOVER_KEY, ASKED_KEY, PLAN_KEY, claimAsked, parseHandover, readAccount, readPlan, wasAsked } from './protocol'
import type { BridgeWhat } from './protocol'

export interface PendingPlan {
  state: AppState
  theirTasks: number
  myTasks: number
}

export interface Bridge {
  pending: PendingPlan | null
  /** Swap the plan for the website's one. */
  replace(): void
  /** Leave the plan as it is. */
  keep(): void
}

function askedRaw(): string | null {
  try {
    return localStorage.getItem(ASKED_KEY)
  } catch {
    return null
  }
}

function clearAsked() {
  try {
    localStorage.removeItem(ASKED_KEY)
  } catch {
    // nothing to clear
  }
}

// Values already acted on, so a second listener or a React remount cannot act twice.
const seen = new Set<string>()

export function useBridge(): Bridge {
  const toast = useToast()
  const [pending, setPending] = useState<PendingPlan | null>(null)

  const finishPlan = useCallback((api: ExtApi | null) => {
    clearAsked()
    setPending(null)
    void api?.storageRemove(PLAN_KEY).catch(() => undefined)
  }, [])

  useEffect(() => {
    const api = extApi()
    if (!api) return

    const drop = (key: string) => void api.storageRemove(key).catch(() => undefined)

    const handle = (key: string, value: unknown) => {
      if (value === undefined || value === null) return
      const what: BridgeWhat | null = key === PLAN_KEY ? 'plan' : key === ACCOUNT_HANDOVER_KEY ? 'account' : null
      if (!what) return
      const now = Date.now()
      const h = parseHandover(value, now)
      if (!h || !wasAsked(askedRaw(), what, now)) {
        drop(key)
        return
      }
      const id = `${key}:${h.at}`
      if (seen.has(id)) return
      seen.add(id)
      // With several Unstuck pages open, only the first to take the marker acts on this hand-over.
      if (!claimAsked(askedRaw, clearAsked, what, now)) return

      if (what === 'account') {
        drop(key)
        clearAsked()
        const account = readAccount(h)
        if (!account) {
          toast.show("That sign-in couldn't be read. Try again on the website.")
          return
        }
        void useAccount
          .getState()
          .adopt(account)
          .then(() => {
            const a = useAccount.getState().account
            if (a && a.token === account.token) toast.show(`Signed in as ${a.email}.`)
            else toast.show("That sign-in didn't work. Try again on the website.")
          })
        return
      }

      const plan = readPlan(h)
      if (plan.kind === 'none') {
        finishPlan(api)
        toast.show('No plan was found on the website in this browser.')
        return
      }
      setPending({
        state: plan.state,
        theirTasks: plan.state.tasks.length,
        myTasks: useStore.getState().state.tasks.length,
      })
    }

    // The page may have been closed while the website tab was open: look for values already waiting.
    for (const key of [PLAN_KEY, ACCOUNT_HANDOVER_KEY]) {
      void api.storageGet(key).then((v) => handle(key, v), () => undefined)
    }
    return api.onStorageChanged((key, value) => handle(key, value))
  }, [toast, finishPlan])

  const replace = useCallback(() => {
    if (!pending) return
    void (async () => {
      // Another page may have used this hand-over already.
      const stillThere = await extApi()?.storageGet(PLAN_KEY).catch(() => undefined)
      if (stillThere === undefined) {
        finishPlan(extApi())
        return
      }
      const prev = useStore.getState().state
      const waiting = useInbox.getState().items
      useStore.getState().act.replaceAll(pending.state)
      // The waiting list belonged to the plan that was just replaced.
      useInbox.getState().clear()
      finishPlan(extApi())
      toast.show('Plan copied from the website.', {
        action: {
          label: 'Undo',
          onClick: () => {
            useStore.getState().act.replaceAll(prev)
            useInbox.getState().add(waiting)
          },
        },
      })
    })()
  }, [pending, toast, finishPlan])

  const keep = useCallback(() => finishPlan(extApi()), [finishPlan])

  return { pending, replace, keep }
}
