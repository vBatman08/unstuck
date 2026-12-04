// Canvas sync from the browser's login: the check source plus the one-call check used by the card and the auto-check.
import { type CheckResult, type CheckSource, runCheck } from '../../features/sync/check'
import { CANVAS_SESSION_ID, type CanvasSession } from '../../features/sync/syncStore'
import { fetchPlannerItems } from './api'
import { plannerItemsToEvents } from './map'
import { loadCanvasSession } from './session'

export function sessionSource(session: CanvasSession): CheckSource {
  return { id: CANVAS_SESSION_ID, load: async () => plannerItemsToEvents(await fetchPlannerItems(session.origin), session.origin) }
}

/** Check the connected Canvas. Throws what api.ts throws. 'busy' when nothing is connected or a check is running. */
export function checkCanvasSession(opts: { setBanner: boolean }): Promise<CheckResult> {
  const session = loadCanvasSession()
  if (!session) return Promise.resolve({ kind: 'busy' })
  return runCheck(sessionSource(session), opts)
}
