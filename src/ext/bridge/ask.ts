// Extension side of "use the website": leave a want for bridge.js, remember that the person asked, open the site.
import { extApi } from '../browser'
import { SITE_URL } from '../env'
import { ASKED_KEY, WANT_KEY } from './protocol'
import type { BridgeWhat } from './protocol'

/** Returns false when this build has no website address or no extension API. Call from a click. */
export async function askSite(what: BridgeWhat): Promise<boolean> {
  const api = extApi()
  if (!api || SITE_URL === '') return false
  const want = JSON.stringify({ what, at: Date.now() })
  try {
    localStorage.setItem(ASKED_KEY, want)
    await api.storageSet(WANT_KEY, JSON.parse(want))
  } catch {
    return false
  }
  api.openTab(SITE_URL + '#/setup')
  return true
}
