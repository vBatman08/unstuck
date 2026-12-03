// Owned by the director. The empty starting state; also the base fixture for tests.
import type { AppState } from '../types'

export function initialState(): AppState {
  return {
    schemaVersion: 1,
    courses: [],
    tasks: [],
    dayBlocks: {},
    weeklyBlocks: [],
    busy: [],
    feeds: [],
    workLog: [],
    homeworkDone: [],
    pushLog: [],
    lastRolloverDate: undefined,
    ignoredUids: [],
    settings: {
      reminders: { blockStart: true, fallingBehind: true },
      earlyDueRule: { enabled: false, cutoff: '09:00', moveTo: '21:00' },
      theme: 'light',
      supporter: false,
      sounds: false,
      supportAskShown: false,
      onboarded: false,
    },
  }
}
