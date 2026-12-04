// "Erase everything" in the extension: forget the Canvas connection and anything left over from the website bridge.
import { extApi } from '../browser'
import { forgetCanvasSession } from '../canvas/session'
import { ACCOUNT_HANDOVER_KEY, ASKED_KEY, PLAN_KEY, WANT_KEY } from './protocol'

export async function forgetExtensionData(): Promise<void> {
  try {
    localStorage.removeItem(ASKED_KEY)
  } catch {
    // storage blocked: nothing to remove
  }
  const api = extApi()
  if (api) {
    for (const key of [WANT_KEY, PLAN_KEY, ACCOUNT_HANDOVER_KEY]) await api.storageRemove(key).catch(() => undefined)
  }
  await forgetCanvasSession()
}
