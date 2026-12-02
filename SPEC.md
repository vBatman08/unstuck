# Unstuck — schedule planner for students with work paralysis

Working name "Unstuck". Free, no AI, no ads, no accounts in this phase. Every scheduling
decision is a fixed rule so the same inputs always give the same plan. All data lives in the
browser (localStorage). Students first (classes, homework, exams, projects).

Stack: Vite + React 19 + TypeScript, zustand, vitest, vite-plugin-pwa, lucide-react icons,
plain CSS with custom properties. **No other dependencies. Do not edit package.json.**

`src/types.ts` is the shared contract. Read it first. Do not edit it.

## Conventions

- Dates are local. `ISODate` = `YYYY-MM-DD`, `ISODateTime` = `YYYY-MM-DDTHH:mm`, no time zones
  inside the app. Everything in `src/engine/` is a pure function: it never reads the clock,
  storage or the DOM. The caller passes `now: ISODateTime`.
- Durations are whole minutes. Format with `fmtMin` from `src/engine/time.ts` (`45m`, `1h`, `1h 30m`).
- ids: `newId()` from `src/engine/time.ts`.
- Only touch the files your brief lists. Other workers are writing other files at the same time,
  so type errors outside your files are not yours to fix; run only your own tests
  (`npx vitest run <path>`).

## Module map

| File | Exports |
| --- | --- |
| `src/engine/time.ts` | date/time helpers (written, read it) |
| `src/engine/schedule.ts` | `blocksForDate(state, date)`, `computeSchedule(state, now)`, `rollover(state, today)` |
| `src/engine/messages.ts` | `buildMessages(state, schedule, now)`, `buildReminders(state, schedule, now)`, `shouldShowSupportAsk(state)` |
| `src/engine/ics.ts` | `parseIcs(text)`, `canvasCandidates(events, state)`, `busyEvents(events, calendarId, from, to)` |
| `src/engine/bulk.ts` | `applyEarlyDueRule(due, rule)`, `shiftDue(due, amount, unit)`, `defaultEstimate(kind)`, `chunksForEstimate(title, kind, estMin)` |
| `src/engine/templates.ts` | `TEMPLATES`, `buildFromTemplate(templateId, params, ctx)` |
| `src/engine/actions.ts` | pure reducers `(state, payload) => state` for every user action |
| `src/store.ts` | zustand store wrapping the reducers, persisted to localStorage |

## Scheduling rules (`schedule.ts`)

1. **Blocks for a day**: `state.dayBlocks[date]` if that key exists (even an empty array),
   otherwise `weeklyBlocks` for that weekday materialised as `TimeBlock`s with id
   `w:<weeklyBlockId>:<date>`. Sorted by start.
2. **Usable minutes** of a block = minutes − overlap with `busy` events (merge overlapping busy
   events first). For **today only**, minutes already logged today (all `workLog` entries dated
   today) are subtracted from the day's blocks, earliest block first. The clock does not shrink
   blocks: a block later than "now" keeps its full length, and so does one that already
   passed (the student may be working late). Past days are never scheduled.
3. **Horizon**: today through the latest `due` of any unfinished, un-cut task, minimum 7 days,
   maximum 120.
4. **Daily homework goes first.** For each day, for each course with `dailyHomeworkMin > 0` whose
   `homeworkDays` include that weekday and which has no `homeworkDone` entry for that date,
   reserve `dailyHomeworkMin` (courses in array order), filling blocks earliest first. If it does
   not fit, the remainder is that day's `homeworkOverflowMin`. A course checked off for the day
   reserves nothing more, so the time it did not use is free for other work.
5. **Then task chunks, soonest deadline first.** Order: task `due` ascending, ties by `kind`
   (test, project, homework) then title; chunks in array order. Skip done chunks and cut tasks.
   A chunk's remaining minutes = `max(0, estMin − loggedMin)`; if that is 0 but the chunk is not
   done, treat it as 5 (it still needs checking off).
6. Walk blocks in time order. A block can hold work for a task only if the block **ends at or
   before** the task's `due`, and the block's date is ≥ the chunk's `notBefore`. Fill each block
   with the highest-priority eligible work. A chunk may be split across blocks, but never leave
   or place a piece shorter than 10 minutes unless it is the whole remainder.
   (Implementation note: process tasks in priority order and give each the earliest eligible
   free minutes — equivalent, and simpler.)
7. Whatever cannot be placed before its deadline is that task's `shortfallMin`. It is **not**
   scheduled after the deadline. Never hide a shortfall.
8. `slackMin` for a task = usable minutes (after homework) in eligible blocks before its deadline
   minus the remaining minutes of all tasks due at or before it, floored at 0.
   `bufferDays` = calendar days from `finishDate` to the due date.
9. `pushedThisWeekMin` = sum of `pushLog` minutes with date within the last 7 days (today − 6 … today).

**Rollover** (`rollover(state, today)` → new state): for each day D from `lastRolloverDate`
(exclusive of days already processed; if undefined, do nothing but set it) up to yesterday,
compute what the schedule placed on D as of D, and append a `PushEntry { reason: 'rollover' }`
for every chunk allocation (and every unreserved homework minute that was not checked off) on D.
Then set `lastRolloverDate = today`. Idempotent for the same `today`.

## Tone rules (`messages.ts`) — this matters a lot

Encouraging but realistic. Every number shown is real. Rules:

- **Blunt about cost, never about the person.** State minutes, dates and consequences. Banned
  words and moves: lazy, should have, failed, again?, disappointing, exclamation-mark hype,
  streak guilt, emoji, "Great job" with nothing behind it.
- **Never cheer for no reason.** An `ahead` message needs a number and recent work: only when a
  task has `bufferDays ≥ 2`, some of it remains, and the user logged time on it today or
  yesterday. Text: `You're 2 days ahead on Econ essay.`
- **Every `critical`/`warn` message carries at least one fix action**, first action = the cheapest
  fix (usually `addTime` on a specific day, 30/60/90… minutes rounded up to 30).
- **Doesn't fit** (`critical`, id `unfit:<taskId>`): `Calc final review doesn't fit before Thu 9:00am. You're 1h 30m short. Add 1h 30m by Wed or cut something.`
  Actions: `addTime` on the latest day before the deadline day that is not in the past (today if
  needed), then `openCutList`.
- **Pushing too much** (`warn`, id `pushed`): when `pushedThisWeekMin ≥ 120` and some unfinished
  task has `bufferDays ≤ 1`: `You've pushed 4h this week. Calc review now ends the night before the test. Add 1h on Sunday or cut something.`
  "Ends the night before" when bufferDays = 1, "ends the day of" when 0. The `addTime` day is the
  next day (from tomorrow) with the fewest planned minutes before that deadline.
- **Tight** (`warn`, id `tight:<taskId>`): fits, but `slackMin < 30` and due within 3 days:
  `Bio lab report fits with 20m to spare. Anything pushed from here goes past the deadline.`
- **Homework overflow** (`warn`): today's homework does not fit in today's blocks.
- **Day done** (`info`): everything planned for today is checked off: `Today's plan is done: 2h 15m.`
- **Nothing planned / no blocks today** (`info`) with an `addTime` action.
- Sort critical → warn → ahead → info; within a level, soonest deadline first. Cap at 4 messages.

`buildReminders`: a `blockStart` reminder at each future block's start today and tomorrow that has
allocations (`Econ essay: outline, 45m. Starts now.`), only if `settings.reminders.blockStart`.
A `fallingBehind` reminder at the end of today's last block if planned work will still be
unchecked, and whenever there is a critical message, only if `settings.reminders.fallingBehind`.
Reminder bodies follow the same tone rules.

`shouldShowSupportAsk`: true only if `!settings.supportAskShown` and the user has just finished
every task in a template group (`source.groupId`) of ≥ 3 tasks, or has completed ≥ 25 chunks
overall, and nothing is currently critical. Never while a plan is unfinished for today.

## Money and privacy rules (UI must follow)

- Nothing is locked. Supporter perks are cosmetic only (extra themes, a badge, check-off sound)
  and are an honour-system toggle. No payment code in the app; only an outbound link from
  `SUPPORT_URL` in `src/config.ts`, hidden if empty.
- No analytics, no third-party scripts, no fonts or assets from other origins.
- The only network request the app ever makes is fetching a calendar feed the user pasted.

## Design

Mobile-first (360px wide and up), also fine on a laptop. Calm, low-stimulation, one clear next
step per screen. Touch targets ≥ 44px. Respect `prefers-reduced-motion` and
`prefers-color-scheme`. Design tokens and shared components live in `src/ui/` (see
`src/ui/README` comments in `tokens.css` once written). Keyboard accessible, labelled controls,
visible focus.
