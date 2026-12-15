// Pure helpers for the homework rule (SPEC Revision 9). No React, no store, no window: this also runs on a Mac.
import type { AppState, ISODate } from '../../types'

/** Minutes already logged for one class's homework on one date (the sum of its workLog entries). */
export function homeworkLoggedMin(state: AppState, courseId: string, date: ISODate): number {
  let n = 0
  for (const w of state.workLog) if (w.homeworkCourseId === courseId && w.date === date) n += w.minutes
  return n
}
