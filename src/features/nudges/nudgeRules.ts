// Pure rules for the home nudges.
import { daysBetween } from '../../engine/time'
import type { ISODate } from '../../types'

export const INSTALL_DISMISSED_KEY = 'unstuck:install-dismissed'
export const LAST_BACKUP_KEY = 'unstuck:last-backup'
export const OPEN_DAYS_KEY = 'unstuck:open-days'

/** Add today to a list of distinct days the app was opened; keeps the latest 5. */
export function addOpenDay(days: string[], today: ISODate): string[] {
  return days.includes(today) ? days : [...days, today].slice(-5)
}

export function shouldOfferInstall(p: { taskCount: number; openDays: number; standalone: boolean; dismissed: boolean }): boolean {
  return !p.standalone && !p.dismissed && p.taskCount >= 1 && p.openDays >= 2
}

export function shouldOfferBackup(p: { taskCount: number; standalone: boolean; lastBackup: ISODate | null; today: ISODate }): boolean {
  if (p.standalone || p.taskCount < 5) return false
  return p.lastBackup === null || daysBetween(p.lastBackup, p.today) >= 14
}
