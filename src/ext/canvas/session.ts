// The connected Canvas, kept in localStorage['unstuck:canvas'] outside AppState (never in a backup).
// The sync store mirrors it so screens can react; this file is the only writer.
import { CANVAS_KEY, CANVAS_SESSION_ID, type CanvasSession, parseCanvasSession, useSync } from '../../features/sync/syncStore'
import { extApi } from '../browser'

export type { CanvasSession }

export function loadCanvasSession(): CanvasSession | null {
  try {
    return parseCanvasSession(localStorage.getItem(CANVAS_KEY))
  } catch {
    return null
  }
}

export function saveCanvasSession(session: CanvasSession): void {
  try {
    localStorage.setItem(CANVAS_KEY, JSON.stringify(session))
  } catch {
    // storage blocked: the connection lasts until this page closes
  }
  useSync.getState().setSession(session)
}

/** Disconnect: remove the saved address, its "last synced" entry and the permission to read that site. */
export async function forgetCanvasSession(): Promise<void> {
  const session = loadCanvasSession() ?? useSync.getState().session
  try {
    localStorage.removeItem(CANVAS_KEY)
  } catch {
    // storage blocked: nothing to remove
  }
  useSync.getState().setSession(null)
  useSync.getState().forgetSource(CANVAS_SESSION_ID)
  if (!session) return
  try {
    await extApi()?.removeOrigin(session.origin)
  } catch {
    // the permission may already be gone
  }
}
