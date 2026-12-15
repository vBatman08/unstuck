// Pure helpers for the Setup page's one-line row summaries.
import { fmtClock } from '../../engine/time'
import type { EarlyDueRule } from '../../types'

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** What the Due-date rule does, in the same words as DueRuleCard. */
export function dueRuleSummary(rule: Pick<EarlyDueRule, 'enabled' | 'cutoff' | 'moveTo'>): string {
  return rule.enabled
    ? `due before ${fmtClock(rule.cutoff)} counts as ${fmtClock(rule.moveTo)} the night before`
    : 'off · early-morning deadlines stay as they are'
}

/**
 * Import row. "Not set up" (amber, eligible for "Start here") only when nothing at all has been
 * imported and no tasks exist. A connected Canvas (extension) counts as set up. Someone who added work by hand and never imported sees a muted "not used".
 */
export function importSummary(
  feeds: number,
  canvasTasks: number,
  busy: number,
  totalTasks = 0,
  canvasConnected = false,
): { set: boolean; unused: boolean; text: string } {
  if (feeds === 0 && canvasTasks === 0 && busy === 0 && !canvasConnected) {
    return totalTasks > 0 ? { set: false, unused: true, text: 'not used' } : { set: false, unused: false, text: 'nothing imported yet' }
  }
  const parts: string[] = []
  if (canvasConnected) parts.push('Canvas connected')
  if (canvasTasks > 0) parts.push(n(canvasTasks, 'Canvas assignment', 'Canvas assignments'))
  if (busy > 0) parts.push(n(busy, 'busy time', 'busy times'))
  if (parts.length === 0) parts.push(n(feeds, 'saved link', 'saved links'))
  return { set: true, unused: false, text: parts.join(' · ') }
}

/** Support row state: "Supporter until Dec 3, 2027" / "signed in" / "optional". */
export function supportSummary(supporterUntil: string | null, signedIn: boolean, supporter: boolean, owner = false): string {
  if (owner) return 'Owner account'
  if (supporter && supporterUntil) return `Supporter until ${fmtLongDate(supporterUntil)}`
  return signedIn ? 'signed in' : 'optional'
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** 'Dec 3, 2027' from an ISO date. */
export function fmtLongDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return `${MONTHS[m - 1]} ${d}, ${y}`
}

/** "Mac app" row, closed: off, or on (with what is wrong, if anything). */
export function macSummary(on: boolean, phase: 'off' | 'idle' | 'syncing' | 'offline' | 'paused'): string {
  if (!on) return 'off'
  if (phase === 'paused') return 'on · paused'
  if (phase === 'offline') return 'on · offline'
  return 'on'
}

/** "just now", "5 minutes ago", or the clock time, for "Last synced ...". */
export function syncedAgo(at: number, now: number): string {
  const sec = Math.max(0, Math.round((now - at) / 1000))
  if (sec < 45) return 'just now'
  if (sec < 3600) {
    const m = Math.max(1, Math.round(sec / 60))
    return `${m} ${m === 1 ? 'minute' : 'minutes'} ago`
  }
  const d = new Date(at)
  return fmtClock(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`)
}

/** The card's state line when sync is on. */
export function macStateLine(lastSyncedAt: number | null, now: number): string {
  return lastSyncedAt === null ? 'On. Checking now.' : `On. Last synced ${syncedAgo(lastSyncedAt, now)}.`
}
