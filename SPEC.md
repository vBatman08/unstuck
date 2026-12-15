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

---

# Revision 2 — match the original finals planner

The user's original single-file planner is the reference for behaviour. Where this section
disagrees with anything above, **this section wins**. `src/types.ts` already has the new fields.

## Scheduler changes (`schedule.ts`)

S1. **Per-task day limit and start date.** `Task.startOn`: nothing of the task is planned before
that date. `Task.maxPerDayMin`: most minutes planned for that task on one day. A chunk is also
never planned before any earlier chunk of the same task (a chunk's effective `notBefore` is the
max of its own and all earlier chunks' `notBefore`), so chunks stay in order.

S2. **Fill day by day, two passes per day** (this replaces rules 5-6's task-by-task shortcut).
For each day in order, after homework is reserved:
  - Pass 1: tasks in priority order (rule 5's order); each gets up to
    `min(remaining, maxPerDayMin − alreadyPlacedToday)` from that day's free block time.
  - Pass 2: same order, limit raised to `2 × maxPerDayMin`.
  Free time left after pass 2 stays free. This front-loads work so slack sits at the end.
  Minimum piece is **15 minutes** unless it is the task's whole remainder for the day's limit or
  the chunk's whole remainder (was 10).

S3. **Late work stays in the plan.** For `homework` and `project` tasks, time in a block that ends
after the deadline may still be used; those allocations get `late: true`. Because priority is by
due date, overdue work is first in line. `lateMin` = minutes placed late; `shortfallMin` =
`lateMin` + minutes that could not be placed anywhere in the horizon; `overdue` = due ≤ now with
work remaining. On a day, on-time candidates and late candidates are all in the one priority order.
**Tests are different:** prep for a `test` is never placed after its deadline. Before the deadline
the unplaceable remainder is `shortfallMin`. Once a test's due time has passed, the task is
`passed: true`: not scheduled, not in the horizon, `shortfallMin` 0, excluded from every total.

S4. **Lift the limit before reporting a shortfall.** After a full run, every task with
`shortfallMin > 0` and a `maxPerDayMin` gets `capLifted: true` and the schedule is recomputed with
no day limit for those tasks. Repeat until no new task is lifted (at most 4 runs).

S5. **"I'm done for today".** If `state.endedDay === today`: today's blocks have `usableMin` 0, no
allocations, no homework reservation or overflow, and `DayPlan.ended = true`. Everything re-plans
onto later days. `rollover` must ignore `endedDay` when it works out what was planned on a past
day (so work left when a day was ended counts as pushed).

S6. **Clock layout.** Every `Allocation` has `start`: allocations are laid end to end through the
block's free intervals (block minus merged busy intervals; for today, the first `logged today`
minutes of the day's free time are already used up). `behindClockMin` = total minutes of today's
allocations whose laid-out end is ≤ the time in `now` (0 if the day is ended).

S7. **Totals.** `pushedLast3DaysMin` (today − 2 … today). `lastDeadline` = date of the latest due
among unfinished, un-cut, un-passed tasks. `totalFreeMin` = sum of `freeMin` for days from today
through `lastDeadline` (0 if there is none).

S8. New pure helpers exported from `schedule.ts`:
  - `uncheckedHomework(state, today): UncheckedHomework[]` — from `pushLog` rollover entries with
    `homeworkCourseId` in the 7 days before today that have no `homeworkDone` entry for that
    (date, course) and whose course still exists; newest first.
  - `dayHistory(state, today): DayHistory[]` — one entry per past date that has any `workLog` or
    `pushLog` entry, newest first; `taskId` looked up from `chunkId` when the chunk still exists.
  - `pushedDaysInRow(state, taskId, today): number` — consecutive days ending yesterday on which
    any chunk of the task has a `pushLog` entry (manual or rollover).

## Reducer changes (`actions.ts`)

- `endDay({ date })`, `resumeDay()`.
- `noHomework({ courseId, date })`: "Nothing assigned". `HomeworkDone` with `loggedMin` 0, no
  work log, **no** push entry. Works for earlier dates too (clears them from the unchecked list).
  `completeHomework` likewise works for earlier dates.
- `removeTime({ date, minutes })`: the −30m button. Shrinks the day's last block; removes it when
  it reaches 0. Materialises weekly blocks first, like the other block edits.
- `undoWork({ date, chunkId? , homeworkCourseId? })`: removes that date's work-log entries for the
  chunk (recomputing `loggedMin`; clears `done`/`doneOn` if `doneOn === date`) or removes the
  homework check-off for that date.
- `finishTask({ taskId, date })`: marks every unfinished chunk done (`doneOn = date`, logs nothing
  extra). `reopenTask({ taskId })`: un-finishes chunks that still have estimated time left; if
  none do, the last chunk is reopened with `estMin = loggedMin + 15`.
- `pushTask({ taskId, today, minutes })`: "Not today → tomorrow". Sets `startOn` to tomorrow (if
  it is earlier) and appends one manual `PushEntry` of `minutes` (what was planned for it today)
  against the task's first unfinished chunk; pushing the same task twice on one day records once.
  If `due` is before the new `startOn` date, leave `due` alone (the coach will say it is late).
- `confirmImport` and manual creation set `maxPerDayMin` when the caller did not: homework 60,
  project 90, test 60. Export `defaultMaxPerDay(kind)` from `bulk.ts`... no: bulk.ts is not yours;
  export it from `actions.ts`.

## Template changes (`templates.ts`)

Every built task sets `maxPerDayMin`, with a comment for each: vocab = one set plus its review
(so a set a day, two when there is room); essay 90; math-final 90 (a timed practice exam alone may
exceed it: set the limit to at least the longest chunk); exam 60; reading 60; problem-set 60;
lab-report 90; presentation 60; project 90.

## Coach changes (`messages.ts`)

Keep everything already there unless listed. Same tone rules. Cap stays at 4.

- **Runs late** (`critical`, id `unfit:<taskId>`, homework/project not yet due but `lateMin > 0`
  or unplaced): `Econ project runs 1h 30m past its Thu 9:00am deadline. Add 1h 30m by Wed or cut something.`
  Tests keep the "doesn't fit before" wording.
- **Overdue** (already exists): now ends with `It's first in line today.` in place of telling the
  user to move the date first: `Old lab was due Sat 5:00pm. 1h of it is still open. It's first in line today.`
  Actions: `openTask` ("Move the due date"), `cutTask`.
- **Passed tests** produce no message.
- **Pushed** (id `pushed`): fires when `pushedLast3DaysMin ≥ 45`; level `critical` at ≥ 150,
  otherwise `warn`. If some unfinished task has `bufferDays ≤ 1`, keep the existing sentence
  (`You've pushed 4h this week. Calc review now ends the night before the test. Add 1h on Sun or cut something.`)
  and its actions. Otherwise: `You've pushed 1h 15m in the last 3 days. The plan absorbed it. That leaves 3h 20m of slack before Fri Dec 18.`
  with actions `Add 30m today` and `Add 1h today`.
- **Stuck** (`warn`, id `stuck:<taskId>`): `pushedDaysInRow ≥ 2` and work remains:
  `Econ draft has been pushed 3 days in a row. Start with just the first 15 minutes.`
  Action: `startSmall` on the task's first unfinished chunk, 15 minutes, label `Start 15 minutes`.
  (Import `pushedDaysInRow` and `uncheckedHomework` from `./schedule`; they exist by the time you test.
  If they do not yet, write the tests against the documented behaviour using `state.pushLog` fixtures.)
- **Behind the clock** (`warn`, id `behind`): `behindClockMin > 0`:
  `45m of today's plan was set for earlier today. Keep going, or end the day and it moves to your next free time and counts as pushed.`
  Actions: `addTime` today 30m, then `endDay` ("End today").
- **Low slack** (`warn`, id `low-slack`): nothing is short, work remains, `totalFreeMin < 120`:
  `Only 1h 10m of unplanned time left before Fri Dec 18. One missed day pushes something late.`
  Action: `addTime` on the day from today with the fewest planned minutes before `lastDeadline`.
- **Unchecked homework** (`info`, id `hw-unchecked`): `3 homework items from earlier days are unchecked. Check them off or mark them as nothing assigned.`
  Action: `openEarlierHomework` ("Review them").
- **On track** (`info`, id `on-track`): no critical or warn message, work remains, not replaced by
  `ahead`/`day-done`: `On track. Everything fits with 3h 20m to spare.` (uses `totalFreeMin`).
- **Day ended**: when today's `DayPlan.ended`, replace `day-done`/`nothing-today` with
  `Today is closed. What was left moved to the next free time.` and no `behind` message.
- `buildReminders`: no `blockStart` reminders on an ended day; `fallingBehind` reminder also when
  `behindClockMin > 0` at the end of today's last block.

---

# Revision 3 — one page, in the look of the original finals planner

**UI only. Nothing in `src/engine/**`, `src/store.ts`, `src/types.ts` or `src/lib/**` changes**
(except `src/lib/router.ts`). Scheduling, Canvas import, busy calendars, templates, bulk dates,
reminders, backup and first-run setup keep working exactly as they do now; only where they
live and how they look changes. Where this section disagrees with the "Design" section above or
with earlier layout decisions, this section wins. When in doubt, do what the original planner
does: `/Users/kabeer/Downloads/finals-planner.html` (read its `<style>` block and its
`header()`, `planView()`, `itemRow()`, `blockChips()`, `tasksView()`, `historyView()` functions).
That file is a reference only: never copy its course names or tasks into this repo.

## Look (the planner's)

- Default theme is the planner's light look for everyone (`settings.theme` default `'light'`):
  page `#f5f4ef`, cards `#fff`, text `#1c1c1f`, muted `#6c6c72`, lines `#e5e3dc`, soft fill
  `#f0efe9`, accent `#2f4bd8` on `#eef1fd`, red `#b42318` on `#fdeceb`, amber `#9a5b00` on
  `#fff4df`, green `#17783a` on `#e7f5ec`. Dark, "Match my device" and the supporter themes
  stay selectable in Setup, re-tuned to the same structure.
- Dense and plain like the planner: system font, base text 14px on laptop and 15px on phone,
  small text 12px, h1 22px, h2 16px. Cards: white, 1px line, 14px radius, 14px padding.
  Buttons: small, bordered, 8px radius (`primary` = filled accent, `ghost` = no border, a `tiny`
  size for inline controls). Pills fully rounded. No shadows, no large hero cards, no icons where
  a word does (icons only for ⋯, ×, and the status markers that must not rely on colour).
- Class tag: the planner's solid coloured tag with white text (11px, bold, 5px radius). Course
  palette = the planner's six colours plus two more, each ≥ 4.5:1 against white text.
- Check-off control: a compact checkbox (about 18px, green when checked), not a large circle.
- **Touch**: on coarse pointers / under 600px every tappable control has a hit area of at least
  44×44px (the visual can stay small; pad the hit area), form inputs use 16px text so iOS does
  not zoom, and rows have enough vertical padding to tap without mis-hits.
- Page container: max-width 1180px, padding 20px 18px (14px 10px on phone). No bottom tab bar,
  no side rail.

## Structure: one page

```
Unstuck                                   [Study done] [Slack left] [Pushed, last 3 days]  [Setup]
Wed Dec 2
(deadline pills: "5 days  Biology unit test · Dec 8" ...)        ← wrap; highlighted at ≤ 3 days
Schedule | All tasks | History & backup                          ← the planner's underline switch
────────────────────────────────────────────────────────────────
(view)
```

- **Header** (always visible on the main page): app name and today's date; the three numbers as
  the planner's small stat tiles (value on top, tiny uppercase label under it; amber/red value
  when it is a problem, plus a word so colour is not the only signal); a **Setup** button.
- **Deadline pills**: the planner's `.exam` pills (days-left badge + label + short date).
- **View switch**: three links styled as the planner's tabs. Routes: `#/today` (also `#/plan`)
  = Schedule, `#/tasks` = All tasks, `#/history` = History & backup. `#/setup` (also
  `#/settings`, and `#/import` which opens the Import section) = Setup page, `#/privacy`.
  All existing `navigate()` targets and query strings (`/tasks?open=`, `/tasks?add=1`,
  `/tasks?cut=1`, `/today?focus=`, `/today?earlier=1`, `/import`) must keep working.
- **Schedule view**, top to bottom:
  1. **One warning**: the first coach message as a planner-style alert (tinted background, text,
     its fix buttons inline as tiny buttons). If there are more: a quiet "2 more" link that
     expands them in place.
  2. **Today card** (the planner's): heading "Today · Wed Dec 2", one muted line
     "4h of work time · 30m done · 3h 30m still planned", the "I'm done for today" / "Resume
     today" button on the right; block chips with × and "+30m / −30m / + Block"; thin progress
     bar; "behind the clock" note when it applies; a **slim next-up line** (one row: "Next:"
     tag, title, minutes, and a small **Start** button that opens the focus timer; never a card);
     section label "To do" and the rows; "Done today"; "Earlier · unchecked homework".
  3. **Coming up**: a responsive grid of day cards (`repeat(auto-fill, minmax(270px, 1fr))`),
     each with day name, "planned / capacity", deadline badges, block chips and controls, thin
     bar, rows, "Nothing planned" when empty.
     **On phone (under 600px): tomorrow is open; every later day is collapsed** to one tappable
     summary line (day, planned / capacity, deadline badges, a chevron) that expands in place.
     On laptop all day cards are open.
  4. Install / backup / donation nudge (unchanged rules), then a collapsed "How it works".
- **All tasks view**: an "Add work" button (same sheet: template / add it myself / Canvas) and
  quiet "Classes", "Select" (bulk dates) and "What could go" controls; then one card per class
  like the planner's: on laptop a compact table (done, task, progress, estimate, start, finish
  by, scheduled to finish, ⋯), on phone compact two-line rows. Tapping a task opens the existing
  editor. Filters stay but as one quiet row.
- **History & backup view**: the planner's past-days table (day, planned, done, pushed, what got
  pushed) and the backup card (download, restore, erase).
- **Setup page** (one button, out of the way after first run): a short list of collapsible
  sections, one line each when closed: Study times (usual week), Classes, Import, Reminders,
  Due-date rule, Look, Support this, About and privacy. A "Done" button returns to the main
  page. First-run setup (the three-step flow) is unchanged in behaviour and restyled.
- **Import section, shortened**: one line per source and the upload button. Full instructions
  only under a "How do I get this file?" disclosure. "Paste the text instead" stays collapsed.
  "Nothing leaves your device." appears once, at the top of the Import section (when there is
  no relay). The review screen keeps every control it has now.

## Rows (the planner's `.item`)

One compact row everywhere (Today, day cards): checkbox · body · ⋯.
Body line 1: class tag + title ("Biology unit test: Chapter 1 review" — task title, then the
chunk title after a colon when it adds information; "Homework" for homework).
Body line 2, 12px muted, items separated by a middle dot: clock range · length ·
"finish by Dec 8" (or "LATE · was due Dec 8" in red with a marker) · "2h 50m left in task"
when partial. "Behind the clock" shows as an amber time, plus a small marker.
The ⋯ menu has exactly today's actions. On laptop it expands inline under the row like the
planner's `.menu`; under 600px it opens as the existing bottom sheet.

---

# Revision 4 — supporter accounts (no honour system) and automatic Canvas checks

Scheduling rules do not change. Nothing in `src/engine/` changes.

## Product rules

- **Free users never need an account.** No sign-up wall, nothing leaves the device, exactly as
  before. Everything that plans work stays free.
- **Supporters have an account.** The honour-system switch ("I've supported Unstuck") is removed
  everywhere. Supporter status comes only from the server: a signed-in account whose email (or
  supporter code) has a Ko-fi donation in the last 365 days.
- **Sign-in is Google only**, and only from Setup > Support this. Google's script is loaded only
  after the person presses "Sign in" there; free users never load it.
- **What supporters get** (and nothing a free user has today is taken away):
  | | Free, no account | Supporter |
  |---|---|---|
  | Planning, templates, reminders, backup, file import | yes | yes |
  | Canvas from a saved link | "Check Canvas now" by hand, 3 a day | checked automatically when the app opens and every hour while it is open (up to 100 a day) |
  | Themes | Match my device, Light, Dark | plus Dusk, Forest, Paper, High contrast and the check-off sound |
- A donation of any amount, through Ko-fi, makes the account a supporter for 365 days from the
  donation date (a later donation moves the date out; dates do not stack).
- Automatic checks never save anything by themselves. When Canvas has something new or a changed
  date, one slim banner on the main page says so with a "Review" button that opens the existing
  review screen. Nothing is saved until the person confirms, as today.
- Tone and money rules still hold: no pop-ups, no nagging. Hitting the free limit shows one plain
  inline line in the Import section, never a dialog.
- Data kept on the server, in total: Google account id, email, a supporter code, account creation
  date; per donation the Ko-fi transaction id, the email it was credited to and the date (never
  the amount, name, message or card details); and a per-day request counter keyed by account id, or
  by a salted hash of the network address plus a random device id, deleted after two days. Plans, tasks and calendar contents
  are never stored. Deleting the account deletes its rows.

## Server (`server/`, routed by `functions/api/[[path]].ts`, Cloudflare Pages Functions + D1)

All logic lives in `server/` as plain TypeScript using only web-standard APIs (Request, Response,
fetch, crypto.subtle) so the same code runs in Cloudflare and in the Vite dev middleware.
`handle(request, env, store): Promise<Response>` routes everything under `/api/`.

`Env`: `GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `KOFI_VERIFICATION_TOKEN`, `ALLOWED_ORIGINS`
(comma-separated origins allowed to call the API cross-origin), and the D1 binding `DB`.
`Store` is an interface with a D1 implementation (tables created lazily with
`CREATE TABLE IF NOT EXISTS`) and an in-memory one for dev and tests.

| Route | Body / auth | Answer |
|---|---|---|
| `POST /api/auth/google` | `{ "credential": "<Google ID token>" }` | `200 { token, email, supporterUntil, code }` or `401 { error }` |
| `GET /api/me` | `Authorization: Bearer <token>` | `200 { email, supporterUntil, code }` or `401` |
| `DELETE /api/me` | Bearer | `204`; account, its supporter record and counters are gone |
| `POST /api/kofi` | Ko-fi webhook (form field `data` holding JSON) | `200` always for a valid token (also for repeats); `401` for a wrong token |
| `POST /api/ics` | `{ "url": "https://…" }`, Bearer optional | `200 text/calendar`, or `400/413/422/502 { error }` as today, or `429 { error: "limit", limit: 3 \| 100, scope: "device" \| "network" \| "account" }` (a free rejection always says `limit: 3`) |
| `OPTIONS *` | | CORS preflight |

- `supporterUntil` is an ISO date `YYYY-MM-DD` or `null`. `code` looks like `UNSTUCK-7K3M9QXD`
  (8 chars, no look-alike letters), unique per account, made at account creation.
- Google ID token: verify RS256 signature against Google's published keys (cached), `aud` equals
  `GOOGLE_CLIENT_ID`, `iss` is `accounts.google.com` or `https://accounts.google.com`, not
  expired, `email_verified` true. Account key is `sub`; the stored email is lower-cased.
- Session token: HMAC-SHA256 over `{ sub, exp }` with `SESSION_SECRET`, 180 days, constant-time
  compare. No cookies.
- Ko-fi: compare `verification_token` in constant time. Any paid type counts. Credit goes to the
  account whose code appears in the message (case-insensitive) if there is one, otherwise to the
  payload's email, lower-cased. Repeats of the same `kofi_transaction_id` change nothing.
  A donation can arrive before the account exists; it is matched by email at sign-in.
- `/api/ics` keeps every safety check it has (https only, no private hosts, manual redirects,
  2 MB cap, 10 s timeout, never logs the URL or body). New: a daily counter (UTC day).
  Active supporter with a valid token: 100 a day, keyed by account (`scope: "account"`). Everyone
  else: if the client sends `X-Unstuck-Device` (8-64 of letters, digits, `-`, `_`; a random id made
  on the device), 3 a day per device (salted hash of the /64-normalised IP plus the id,
  `scope: "device"`) and a shared ceiling of 60 a day per network (`scope: "network"`); without the
  header, 3 a day per network (`scope: "network"`). The counter only increases for requests that pass
  validation.
- CORS: answer `Access-Control-Allow-Origin` only for an origin listed in `ALLOWED_ORIGINS`
  (same-origin calls need nothing). Allow `Authorization, Content-Type, X-Unstuck-Device`. Never
  `Allow-Credentials`. `Cache-Control: no-store` on every API answer.
- The production router has no development shortcuts. The Vite dev middleware adds its own
  `POST /api/dev/login { email }` (dev server only) by calling exported helpers.

## Client

- `src/config.ts`: `API_BASE` (`VITE_API_URL`, else `/api` in dev, else `''`), `RELAY_URL`
  (`VITE_RELAY_URL`, else `API_BASE + '/ics'`, else `''`), `GOOGLE_CLIENT_ID`
  (`VITE_GOOGLE_CLIENT_ID`, else `''`), `SUPPORT_URL` (`VITE_SUPPORT_URL`, else `''`).
  A committed `.env.production` holds the three public values (blank until the server exists).
  While `API_BASE` is empty the app is exactly the account-free app: no sign-in is shown.
- `src/lib/account.ts` (contract):
  ```ts
  export interface Account { token: string; email: string; supporterUntil: ISODate | null; code: string }
  export function accountsAvailable(): boolean            // API_BASE !== ''
  export function isSupporter(a: Account | null, today: ISODate): boolean
  export function authHeaders(): Record<string, string>   // {} when signed out
  export const useAccount: UseBoundStore<…{ account: Account | null; busy: boolean; error: string | null;
    signIn(credential: string): Promise<void>; devSignIn(email: string): Promise<void>;
    refresh(): Promise<void>; signOut(): void; deleteAccount(): Promise<void> }>
  ```
  The session lives in localStorage under `unstuck:account`, never inside `AppState`, so it is
  never in a backup file. A `401` from the server signs the device out.
- `settings.supporter` stays in `AppState` only as a cached copy of `isSupporter(...)`, written by
  the app when the account status changes; no control in the UI sets it. On load without an
  active supporter account it is set to false, sounds off, and a supporter theme falls back to
  Light (this also retires anyone who used the old switch).
- Setup > Support this: (a) no server: the free/supporter explanation and the Donate link if set;
  (b) signed out: what supporters get, "Sign in with Google", one line on what is stored;
  (c) signed in, not a supporter: email, "Donate on Ko-fi", "use this email on Ko-fi or paste
  this code into the Ko-fi message", "I've donated, check again", sign out, delete account;
  (d) supporter: badge, "Supporter until <date>", sign out, delete account.
- Canvas: `fetchFeed` sends `authHeaders()` and turns `429` into a typed limit error. The Import
  section gets "Check Canvas now" for a saved Canvas link (everyone). `src/features/sync/`:
  for supporters, check saved Canvas links when the app opens (if the last check was over 30
  minutes ago) and every 60 minutes while the tab is visible; keep "last checked" outside
  `AppState`; show the banner described above when there is something to review.
- Privacy page and About text describe all of the above in plain words.

# Revision 5 — browser extension (Chrome), alongside the website

The website stays exactly as it is. The extension is a second build of the same app from the same
`src/`, loaded in Chrome (and other Chromium browsers). No scheduling change. No engine change.
Product rules (no ads, no selling data, no pop-ups asking for money, as little personal data as
possible, tone rules) apply unchanged.

## Product rules

| | Decision |
|---|---|
| New tab | Opening a new tab shows the full Unstuck app (Today on top), from the extension's own files. Works offline. |
| Toolbar popup | Small page: today's to-do rows with check circles, one summary line, "Open full plan". No editing, no menus. |
| Where the plan lives | In the extension's own browser storage (`localStorage` of the extension origin, same keys as the website). It is a separate plan from the website's. Nothing is uploaded. |
| Bringing the website plan over | One button, on request only: "Copy my plan from the website". Opens the website; the extension's own small script on that page hands the plan to the extension; the person confirms before anything is replaced. |
| Canvas, signed in | The person types their school's Canvas address once and allows the extension to read that one site. "Sync Canvas now" then reads upcoming assignments straight from Canvas using the browser's existing Canvas login. Nothing passes through our server. No daily limit. File and link import stay available. |
| Free vs supporter | Free: "Sync Canvas now" button, as often as they like. Supporter: synced for them when a new tab opens (if the last sync was over 30 minutes ago) and every 60 minutes while an Unstuck page is visible. Same rule as Revision 4: an automatic sync never saves anything, it shows the banner with "Review". |
| Sign-in | Google's button cannot run inside an extension page. The Support card says "Sign in on the Unstuck website"; it opens the website, the person signs in there, and the same small script hands the session to the extension. Sign out and Delete account work inside the extension. |
| Permissions asked at install | `storage` only, plus the Unstuck server address and the Unstuck website (fixed hosts). The Canvas site is asked for when the person connects it. Notifications are asked for when reminders are turned on. |
| Not in this revision | Background sync while no Unstuck page is open, toolbar badge counts, Firefox/Safari builds, two-way sync between website and extension, Web Store listing. |

## Build

- `npm run build:ext` writes a loadable unpacked extension to `dist-ext/` (git-ignored).
  `npm run dev:ext` serves the same two pages in an ordinary tab on port 5175 for testing
  (`/newtab.html`, `/popup.html`), with the dev API middleware and the Canvas mock below.
  `npm run build` and the website are unaffected (no extension code runs there: everything is
  behind `IS_EXTENSION`, a build-time constant, so it is dropped from the website bundle).
- `vite.ext.config.ts`: no PWA plugin, two HTML entries (`newtab.html`, `popup.html`),
  `define` sets `import.meta.env.VITE_TARGET` to `'extension'`, relative asset paths, no inline
  scripts in the built HTML (MV3 forbids them). It reuses `apiDev` from `vite.config.ts`
  (export it) and adds `canvasMock()` from `dev-api/canvasMock.ts`.
- `extension/`: `newtab.html`, `popup.html`, `manifest.base.json`, `public/` (icons 16/32/48/128
  made from the existing icon, `theme-boot.js`, `bridge.js`). The build writes
  `dist-ext/manifest.json` from the base plus env values:
  ```jsonc
  {
    "manifest_version": 3, "name": "Unstuck", "version": "0.1.0",
    "description": "A calm schedule planner for students: today's plan on every new tab.",
    "icons": { "16": "...", "32": "...", "48": "...", "128": "..." },
    "action": { "default_popup": "popup.html", "default_title": "Unstuck: today's tasks" },
    "chrome_url_overrides": { "newtab": "newtab.html" },
    "permissions": ["storage"],
    "optional_permissions": ["notifications"],
    "host_permissions": ["<origin of VITE_API_URL>/*"],          // omitted when VITE_API_URL is blank
    "optional_host_permissions": ["https://*/*"],
    "content_scripts": [{ "matches": ["<VITE_SITE_URL>*"], "js": ["bridge.js"], "run_at": "document_idle" }]  // omitted when VITE_SITE_URL is blank
  }
  ```
  No service worker. `.env.production` gains `VITE_SITE_URL=https://vbatman08.github.io/unstuck/`.
- `theme-boot.js` (classic script, first thing in `<head>` of both pages): reads
  `localStorage['unstuck:v1']`, and sets `data-theme` on `<html>` before first paint so a dark
  theme never flashes white. Any error: do nothing.
- CI: the deploy workflow also runs `npm run build:ext` (build check only, nothing published).

## Shared contracts (`src/ext/`)

```ts
// src/ext/env.ts
export const IS_EXTENSION: boolean            // import.meta.env.VITE_TARGET === 'extension'
export const SITE_URL: string                 // import.meta.env.VITE_SITE_URL ?? ''  (ends with '/')

// src/ext/browser.ts — the only file that touches the `chrome` global.
export interface ExtApi {
  requestOrigin(origin: string): Promise<boolean>     // optional host permission; call from a click
  hasOrigin(origin: string): Promise<boolean>
  removeOrigin(origin: string): Promise<void>
  requestNotifications(): Promise<boolean>            // optional "notifications" permission; from a click
  storageGet(key: string): Promise<unknown>           // chrome.storage.local
  storageSet(key: string, value: unknown): Promise<void>
  storageRemove(key: string): Promise<void>
  onStorageChanged(cb: (key: string, newValue: unknown) => void): () => void
  openTab(url: string): void                          // chrome.tabs.create
  pageUrl(path: string): string                       // chrome.runtime.getURL, e.g. pageUrl('newtab.html#/setup')
}
/** Real API inside the extension; in `npm run dev:ext` (no chrome.runtime.id) a stand-in backed by
 *  localStorage keys `extdev:<key>` (+ the `storage` event) that grants every request, so the
 *  pages can be tested in an ordinary tab; null on the website. */
export function extApi(): ExtApi | null
```

- `origin` is always `https://host[:port]` with no path; the permission pattern is `origin + '/*'`.
- Website code may import `IS_EXTENSION`; anything else under `src/ext/` is imported only from
  code guarded by `IS_EXTENSION` (or lazily), so the website bundle does not grow.
- Extension pages call the Unstuck server directly (the manifest host permission makes CORS
  unnecessary); `API_BASE` must be the absolute `VITE_API_URL` in the extension build. In
  `dev:ext` it is `/api` as on the website.

## New tab page (`extension/newtab.html`, `src/ext/newtab.tsx`)

- Renders the same `<App />` as the website. `<title>Unstuck</title>`. Hash routes work as they are.
- Extension-only differences inside the app, all behind `IS_EXTENSION`:
  - No "install this app" nudges.
  - Reminders: turning one on calls `requestNotifications()` first, then the existing flow. If
    notifications are still not allowed, the existing "blocked" wording is shown.
  - Onboarding's first screen gets one quiet secondary action: "I already use Unstuck on the
    website: copy my plan" (same flow as below).

## Toolbar popup (`extension/popup.html`, `src/ext/popup/`)

- Width 380px, height grows with content up to 560px then scrolls. Same tokens/theme. Shares the
  store, so a check here shows on an open new tab page at once (the store already listens for the
  `storage` event) and the other way round.
- Content, top to bottom:
  1. "Today · <date>" and an "Open full plan" button (`openTab(pageUrl('newtab.html'))`, then
     closes the popup).
  2. The Today card's muted line: "<work time> of work time · <done> done · <planned> still planned".
  3. "To do" rows for today, in the same order as the Today card, each with the same check circle
     and the same check-off behaviour (including the Undo toast). Title, class tag, minutes. No ⋯
     menu, no timer, no editing.
  4. If today has unchecked earlier homework: one line "<n> earlier homework not checked off" that
     opens the full plan.
  5. If the top coach message is a warning: its text, one line, opens the full plan. No fix buttons.
  6. "<n> done today" when n > 0.
- States: not set up yet -> "Set up Unstuck to see today's plan here." + "Open Unstuck".
  Day closed ("I'm done for today") or nothing planned -> the Today card's own wording for that
  state + "Open full plan". Never a blank popup.
- The popup never asks for permissions and never shows Setup, sign-in or donation text.

## Canvas, signed in (`src/ext/canvas/`)

- Saved outside `AppState`, in `localStorage['unstuck:canvas']`: `{ origin: string, name?: string }`.
  Never in a backup. Source id for `useSync.lastChecked`: `'canvas-session'`.
- `normalizeCanvasAddress(input): { ok: true; origin: string } | { ok: false; error: string }`.
  Accepts `school.instructure.com`, `canvas.school.edu`, or a pasted full Canvas URL; forces
  https; rejects empty input, other schemes, IP addresses, `localhost` (allowed only in
  `import.meta.env.DEV`), and hosts without a dot.
- Connect (from a click, in Setup > Import on the new tab page): `requestOrigin(origin)`; if
  refused: "Unstuck can't read Canvas without that permission. Nothing was changed." Then
  `GET <origin>/api/v1/users/self` with `credentials: 'include'`, `Accept: application/json`:
  signed in -> save and show "Connected to <host>" (+ the person's first name if given);
  not signed in -> "You're not signed in to Canvas in this browser. Open Canvas, sign in, then
  press Connect again." with an "Open Canvas" button; anything else -> "That address didn't
  answer like Canvas. Check it and try again." If the person is sure they are signed in, one more
  line: "Some browser settings block this (third-party cookies off). You can still use a Canvas
  calendar link or file below."
- Read: `GET <origin>/api/v1/planner/items?start_date=<today, start of local day, as UTC ISO>&end_date=<today + 120 days>&per_page=100`,
  following `Link: rel="next"` for at most 10 pages and only to the same origin. Strip a leading
  `while(1);` before parsing. 15 s timeout per request. Never log bodies.
- Map each planner item to the engine's existing `IcsEvent` and reuse `canvasCandidates`
  unchanged, so the due-date rule, kind guessing, ignore list and duplicate handling are the same
  as for a file: `uid` = `event-assignment-<assignment id>` (the id Canvas's own calendar feed
  uses, so a task imported from a file or link is recognised, not duplicated),
  `summary` = `<title> [<context_name>]`, `start` = the due time as local `ISODateTime`,
  `allDay` false, `url` = the item's link. Keep only graded things with a due date (assignments,
  and quizzes/discussions that have an assignment id). Leave out items the student has already
  submitted or that are excused, and items they marked complete in Canvas's own planner.
  The mapper is a pure function with tests over fixture JSON.
- "Sync Canvas now" (everyone, no limit): runs the read and behaves like Revision 4's
  "Check Canvas now": opens the existing review screen with what is new or changed, or says
  "Canvas has nothing new." Not signed in any more -> the not-signed-in message above.
- Automatic (supporters): `useCanvasAutoCheck` uses the Canvas session when one is connected
  (it wins over a saved link), same timing constants, sets the same banner. Failures are silent.
- `src/features/sync/check.ts` is generalised so both sources share one code path; the existing
  link behaviour and its tests stay as they are.
- "Disconnect Canvas": removes `unstuck:canvas`, the `lastChecked` entry and the host permission.
  Exported `forgetCanvasSession(): Promise<void>` does exactly that; "Erase everything" calls it.
- Setup: the Import row counts a connected Canvas as set up ("Canvas connected").
- `dev-api/canvasMock.ts` exports `canvasMock(): Plugin`: in `dev:ext` only, answers
  `/api/v1/users/self` and `/api/v1/planner/items` on the dev server's own origin with realistic
  fixture data (two pages, one submitted item, one quiz, one ungraded page, the `while(1);`
  prefix). A dev-only `POST /api/v1/_mock { signedIn: boolean }` switches it between signed in and
  answering 401, for testing. In `dev:ext` the Canvas address
  `localhost:5175` connects to this mock over http.

## Website bridge (`extension/public/bridge.js`, `src/ext/bridge/`)

- `bridge.js` is a small classic content script that runs only on `VITE_SITE_URL` pages. It does
  nothing unless the extension asked: it reads `chrome.storage.local['bridge:want']` =
  `{ what: 'plan' | 'account', at: <ms> }` and ignores it when older than 10 minutes.
  - `plan`: read the page's `localStorage['unstuck:v1']`, write
    `chrome.storage.local['bridge:plan'] = { at, json: string | null }`, remove `bridge:want`.
  - `account`: check `localStorage['unstuck:account']` now and once a second (while the want is
    fresh); when it holds a session, write `bridge:account = { at, json }` and remove `bridge:want`.
  - After handing over, show one small fixed line at the bottom of the page: "Sent to the Unstuck
    extension. You can close this tab." (plain DOM, no framework, removed after 8 s).
  - It never sends anything anywhere else, never writes the page's storage, never runs otherwise.
- Extension side (`useBridge()` mounted once in `App` when `IS_EXTENSION`):
  - `askSite('plan' | 'account')`: set `bridge:want`, `openTab(SITE_URL + '#/setup')`.
  - On `bridge:account`: validate with the existing `parseStoredSession`, adopt it in
    `useAccount` (a new `adopt(account)` action that stores it then calls `refresh()`; a 401 signs
    out as usual), remove the key, toast "Signed in as <email>."
  - On `bridge:plan`: validate with `normalizeState`. `json` null or invalid -> toast "No plan was
    found on the website in this browser." Otherwise a confirm dialog: "Replace the plan in this
    extension with the one from the website? The website plan has <n> tasks. The plan here has
    <m>." Buttons "Replace" / "Keep this one". Replace swaps the store state (settings.supporter
    is recomputed by the existing effect). Remove the key either way.
- Support card in the extension: states (c) and (d) are unchanged. State (b) replaces Google's
  button with a "Sign in on the Unstuck website" button and the line "The website opens in a new
  tab. Sign in there with Google and this extension picks it up. Then you can close that tab."
  The comparison table's Canvas row reads, in the extension: Free "Press "Sync Canvas now", as
  often as you like"; Supporter "Synced for you when a new tab opens and every hour while
  Unstuck is open".
- History & backup, in the extension: a "Copy my plan from the website" button with one line
  "Opens the website and copies the plan saved in this browser. You confirm before anything is
  replaced.", and the note "This plan is kept inside the extension. Removing the extension from
  Chrome deletes it, so download a backup first."

## Words

- Privacy page and About gain an extension section (shown when `IS_EXTENSION`; the website's
  privacy page gets one short paragraph saying the extension exists and what its script on this
  site does): what is stored where, each permission and why, that Canvas data goes straight from
  the school's Canvas to this browser, that the website script only acts when asked.
- `docs/extension.md`: plain click-by-click steps to load `dist-ext` in Chrome for testing
  (chrome://extensions, Developer mode, "Load unpacked"), what to try, how to update after a
  change, how to remove it, and a short "putting it on the Chrome Web Store later" section.

# Revision 6 — less on screen (UI only)

Feedback from a first user: "it felt like a lot". Four changes. No change to how scheduling works:
`src/engine/` is not touched. Everything applies to the website and the extension alike.

## 1. Short class names on import (`src/features/courses/nickname.ts`, pure, tested)

Canvas class names arrive like `AP English Language and Composition-131-S1-Kistler`.

- `cleanClassName(raw: string): string` removes what is not the class: section numbers, semester or
  term codes and the teacher. The real name is at the start. Split on `-` (with or without spaces
  around it), ` | `, ` : ` and `_`; keep leading parts until the first part that is only digits, a
  section/period code (`131`, `01`, `P3`, `Per 3`, `Period 3`, `Sec 2`, `Section 2`) or a term
  code (`S1`, `S2`, `Sem 1`, `Q1`..`Q4`, `T1`..`T3`, `FY`, `YR`, `Fall`, `Spring`, `Summer`,
  `Winter`, with or without a year, `2026`, `2025-26`, `25-26`); drop that part and everything
  after it. Also drop a trailing `(...)` group and squeeze spaces. Hyphens inside the real name
  survive (`Pre-Calculus-221-S2-Smith` -> `Pre-Calculus`, `Spanish 3-4 H` stays). If nothing
  sensible is left (empty or under 2 characters) return the trimmed input. Short college-style
  names (`ECON 101`, `BIO 210`) come back unchanged.
- `nicknameFor(clean: string): string | null`: a built-in table of common high-school classes,
  matched case-insensitively on the cleaned name, most specific first. It must cover every
  current AP course (AP English Language and Composition -> `AP Lang`, AP English Literature and
  Composition -> `AP Lit`, AP Environmental Science -> `APES`, AP United States/US History ->
  `APUSH`, AP World History (Modern) -> `AP World`, AP European History -> `AP Euro`, AP US
  Government and Politics -> `AP Gov`, AP Comparative Government -> `AP Comp Gov`, AP Human
  Geography -> `AP Human Geo`, AP Psychology -> `AP Psych`, AP Macroeconomics -> `AP Macro`, AP
  Microeconomics -> `AP Micro`, AP Calculus AB/BC -> `Calc AB` / `Calc BC`, AP Precalculus ->
  `AP Precalc`, AP Statistics -> `AP Stats`, AP Biology -> `AP Bio`, AP Chemistry -> `AP Chem`,
  AP Physics 1 / 2 / C: Mechanics / C: E&M -> `AP Physics 1` / `AP Physics 2` / `Physics C Mech`
  / `Physics C E&M`, AP Computer Science A -> `AP CSA`, AP Computer Science Principles ->
  `AP CSP`, AP Seminar, AP Research, AP Art History, AP Music Theory -> `AP Music Theory`, the AP
  language courses -> `AP Spanish`, `AP French`, ..., AP Spanish Literature -> `AP Spanish Lit`,
  AP 2-D / 3-D Art and Design, AP Drawing, AP African American Studies -> `AP Af Am Studies`),
  and plain classes by word (`Calculus` -> `Calc`, `Pre-Calculus`/`Precalculus` -> `Precalc`,
  `Biology` -> `Bio`, `Chemistry` -> `Chem`, `Statistics` -> `Stats`, `Economics` -> `Econ`,
  `Psychology` -> `Psych`, `Physical Education` -> `PE`, `United States History` -> `US History`,
  `English Language Arts` -> `ELA`, `Computer Science` -> `CS`; a leading `Honors`/`Hon`/`H` or
  trailing `Honors`/`H` becomes a trailing ` H`, e.g. `Honors Chemistry` -> `Chem H`). Returns
  null when it does not know the class. Never guesses from initials.
- `shortClassName(raw) = nicknameFor(cleanClassName(raw)) ?? cleanClassName(raw)`.
- `Course` gains optional `importNames?: string[]`: the Canvas names that map to this class, so a
  renamed class is still recognised on the next import. `normalizeState` keeps it (strings only,
  de-duplicated, at most 20). No reducer in `src/engine/` changes: new classes are created with
  the field already set, existing ones are patched through the existing `updateCourse` action.
- Import review, "Classes in this feed" becomes "Classes": one compact row per Canvas class.
  - New class (the default when nothing matches): the short name in an editable field that reads
    as plain text with a pencil until tapped (label for screen readers: "Short name for
    <Canvas name>"). Under it, small and muted, only when it differs: "Canvas: <Canvas name>".
  - A small select on the row: "New class", each existing class, "No class". Choosing an existing
    class shows that class's tag instead of the field.
  - Starting choice per Canvas name: a class whose `importNames` has it; else a class whose name
    equals the Canvas name, its cleaned name or its short name (ignoring case and punctuation);
    else the existing loose match; else "New class".
  - An empty short name falls back to the suggestion. Two Canvas names given the same new short
    name become one class.
  - On confirm the class is created with the short name, and every Canvas name mapped to a class
    (new or existing) is added to that class's `importNames`.
- Setup > Classes: tapping a class's name opens its edit form with the name field focused (the
  pencil stays). When any class name looks like a raw Canvas name (`cleanClassName(name) !==
  name`, or it is over 24 characters and `shortClassName(name) !== name`), one button appears
  above the list: "Shorten long names". It renames those classes to their short names, keeps
  each old name in `importNames`, skips a rename that would collide with another class's name,
  and shows "Shortened <n> class names." with Undo. Nothing is renamed without that tap.

## 2. Coming up: three days

- "Coming up" shows the 3 days after today. Beside the heading, three small buttons with
  `aria-pressed`: "3 days", "Week" (7 days), "Month" (30 days). It is back on "3 days" every
  time the page is opened or the view is switched to (plain component state, never saved).
- "Show more days" is removed. Fewer days than the choice: show what there is.
- Phone behaviour is unchanged: tomorrow open, later days one tappable line each.

## 3. One Homework row

- In every list of planned rows (Today, each Coming up day, the extension popup), when a day has
  two or more daily-homework pieces (`kind === 'homework'`), they show as one row at the place of
  the first one: title "Homework", then "<n> classes · <total time>". Named tasks are never
  grouped. One homework piece shows as it does now.
- The group's check circle ("Mark homework for <n> classes done") checks every class off with the
  same action a single row uses, one toast ("Checked off homework for <n> classes, <time>
  logged.") and one Undo that undoes all of them.
- Tapping the rest of the row opens it in place (a button with `aria-expanded` and a chevron):
  the usual rows, one per class, each with its own check circle and ⋯ menu. Closed again each
  time the list is mounted. A late or behind-the-clock class shows its flag on the group row too.
- Pure grouping lives in `src/features/items/groupPieces.ts` with tests.

## 4. Done today, collapsed

- "Done today" is one line, closed by default: "<n> done · <time> logged" with a chevron. Tapping
  opens the same list as now (each row can still be undone). Closed again on every page open.

# Revision 7 — tidy titles, Christmas, guided import, class rules

Scheduling itself does not change: `src/engine/` is not edited at all. Everything here is built
from existing actions (`addTasks`, `updateTask`, `deleteTask`, `setTaskCut`, `updateChunk`,
`updateCourse`, `confirmImport`, `updateSettings`). New fields (all optional, in `src/types.ts`,
already added by the director): `Task.noPrep`, `Course.prepRules`, `Settings.christmasOff`,
types `AssignmentType`, `PrepRule`.

## 1. Class names out of assignment titles

- Pure module `src/features/import/tidyTitle.ts` (+ tests):
  - `tidyTitle(title, classNames): { title: string; className?: string }`. Removes a group in
    `( )` or `[ ]` at the very end of the title (brackets balanced, so
    `Eco-City Project (Environmental Science AP-545-1(A)-S1-Flowers)` loses the whole group) when
    the text inside equals one of `classNames` (case-insensitive, trimmed) or looks like a Canvas
    class name: it contains a hyphen and `cleanClassName(inside)` is shorter than `inside` and
    still has 3 or more letters. `(Part 2)`, `(optional)`, `(due Friday)`, `(Unit 3)` stay.
    A group that starts with a counter word and a number (`Unit 2 - Q3`, `Draft 1 - P3`) is
    never a class name; the part that was cut off must have a letter, a school year or a
    section number (`ENGL-1301-004`, `AP US History 2025-26` are class names).
    Also removes a leading `<class name>: ` or `<class name> - ` when `<class name>` equals one of
    `classNames`. Never returns an empty title (then the title is left as it was). `className` is
    the text that was removed.
  - `tidyCandidates(candidates, courses)`: tidies each candidate's title using its own
    `courseName` plus every class's `name` and `importNames`; when the candidate has no
    `courseName` and a class name was removed, that becomes its `courseName`.
  - `titlesToTidy(tasks, courses): { id; from; to }[]` for tasks with `source.type === 'canvas'`.
- Every place that calls `canvasCandidates` passes the result through `tidyCandidates` (file,
  pasted text, saved link, check, the extension's signed-in sync).
- Setup > Classes, beside "Shorten long names", only when there is something to fix:
  "Remove class names from <n> assignment names". It renames the tasks (and any piece whose title
  was the same as the old task title), then "Cleaned up <n> assignment names." with Undo.

## 2. Christmas theme (1 to 31 December 2026)

- `src/ui/christmas.ts`: `CHRISTMAS_FROM = '2026-12-01'`, `CHRISTMAS_UNTIL = '2026-12-31'`,
  `christmasAvailable(today)`, `effectiveTheme(settings, today, prefersDark)`. Returns
  `settings.theme` when not available, when `settings.christmasOff`, or when the person's theme is
  `high-contrast`. Otherwise `christmas` (person's theme is light or paper, or auto on a light
  device) or `christmas-dark` (dark, dusk, forest, or auto on a dark device). `today` comes from
  the app clock, so `?now=2027-01-01T10:00` shows the person's own theme again.
- It is free for everyone, is never written to `settings.theme`, and needs no account. The
  person's chosen theme is untouched and returns by itself on 1 January.
- Tokens for `christmas` and `christmas-dark` in `tokens.css`, complete like the other themes:
  red, green and gold, text contrast at least 4.5:1, the Paper theme's font stack. Warning,
  critical and success colours must still read as what they are (red is decoration here, so a
  critical message must not look like ordinary decoration, and a normal button must not look
  like a warning).
- Decoration, `src/ui/Christmas.tsx` + CSS, mounted once in the app shell (website and new tab
  page; the popup gets the colours and font only). All `aria-hidden`, `pointer-events: none`:
  - gentle snow: about 16 slow flakes behind the content, CSS only;
  - a string of lights along the top of the page, in the page flow (it never covers anything),
    twinkling slowly (no change faster than once a second);
  - check-off: in a Christmas theme `CheckCircle` shows a small burst of snowflakes instead of
    the plain pop.
  With "reduce motion" on: no snow, lights do not twinkle, no burst.
- Look card, first control, only while available and the theme is not High contrast: toggle
  "Christmas theme", hint "On for everyone until December 31. Your own theme comes back after
  that." Turning it off sets `christmasOff: true`. The Look summary on Setup says "Christmas"
  while it is showing.
- The two before-first-paint scripts (`index.html`, `extension/public/theme-boot.js`) make the
  same choice from the device clock so the page does not flash the other theme.

## 3. Guided import

Nothing from Canvas is scheduled until the person has decided about it, one assignment at a time.

- Waiting list: `src/features/import/inbox.ts`, a small zustand store saved in localStorage
  `unstuck:inbox` as `{ v: 1, items: InboxItem[] }` (kept in step across tabs with the `storage`
  event, like the plan). `InboxItem` = the candidate's `uid, title, courseName?, due,
  originalDue, kind, estMin` plus `courseId?: string` (`undefined` = class not chosen yet,
  `''` = no class). Items whose uid is now a task, or whose due time has passed, are dropped
  whenever the list is read; an item whose class was deleted goes back to "not chosen". A later
  import updates a waiting item's title and due date from Canvas. Erasing or replacing the plan (reset, restore a backup, copy from
  the website) empties it.
- Pure `src/features/import/triage.ts` (+ tests): `triage(candidates, state, waitingUids)` →
  `fresh` (not a task, not ignored, not past, not already waiting), `changed` (already a task and
  Canvas's original due date differs), `past` (new but already past).
- Opening an import (any source): `changed` due dates are saved straight away with the existing
  `confirmImport` ("Updated <n> due dates"), `fresh` goes onto the waiting list, the saved-link
  bookkeeping that used to happen on Confirm happens now, and the walk-through opens. `past`
  ones are left out with one line: "<n> past assignments left out." and a button "Go through
  them too" that adds them to the list. Nothing found at all keeps today's messages.
- The old review table, its bulk tools and its due-rule box are removed (the saved early-due rule
  still applies automatically; it is edited in Setup). Dead helpers and their tests go too.
- Walk-through (`ImportWalk`), shown where the review was:
  1. Classes, only when a waiting item's class is not chosen yet: the existing "Classes" panel
     (short editable names, New class / existing / No class), button "Continue". That creates the
     classes, saves `importNames`, and sets `courseId` on the items.
  2. One card per waiting assignment, soonest due first: "<i> of <n>", class tag, title, due
     date, a small type select (the eight assignment types), then "How long will it take?" with
     chips No prep, 15m, 30m, 45m, 1h, 1h 30m, 2h, 3h, 4h and "Other" (a minutes stepper). The
     chosen chip starts on the class rule for that type if there is one, else the default for the
     type (quiz 45m, test 4h, essay 3h, project 3h, lab 1h, discussion 20m, reading 30m, other
     30m). Buttons: "Add to plan" (primary), "Already done", "Skip". Under the chips, when the
     class is known and the type is not "other": a checkbox "Do this for every <class> <type>".
     - Add to plan: saved as a normal task with that much time. With "No prep" chosen it is saved
       as a no-prep task (below).
     - Already done: saved finished (every piece `done`, no `doneOn`, nothing logged), so it never
       shows in Done today and Canvas never offers it again.
     - Skip: saved with `cut: true`: in the task list as "Not scheduled", no study time, no
       warnings, "Put back in the plan" restores it.
     - The checkbox, on Add to plan only: also saves a class rule for that type with the chosen
       time (or No prep).
     - "Back" undoes the whole previous step (the saved task, any rule it made, anything that
       rule set to no prep) and shows that card again. "Stop for now" leaves the rest waiting.
  3. Whenever the next waiting item's class has a No prep rule that fits it, it is saved as a
     no-prep task without a card. When that happens because of a rule just made:
     "<n> more <class> <type plural> set to no prep."
  4. End: "All caught up." and the counts that are not zero: "<a> added to your plan ·
     <b> already done · <c> not scheduled · <d> no prep", button "See today".
- Each decision is saved the moment it is made (the plan and its warnings only ever contain what
  was confirmed). Leaving mid-way loses nothing.
- Main page: when no Canvas banner is showing and the list is not empty, one quiet banner:
  "<n> Canvas assignments are waiting. Nothing is scheduled until you go through them." with
  "Go through them". The automatic check does not count waiting assignments as new
  (`diffFeed` gets the waiting uids). The popup shows "<n> waiting from Canvas" as a link to the
  full page.
- `ignoredUids` is still respected but the import no longer adds to it.

## 4. Class rules by assignment type

- `src/features/courses/assignmentType.ts` (+ tests): `assignmentType(title): AssignmentType`,
  first match wins, whole words, case-insensitive: essay (essay, paper, dbq) → project (project,
  presentation, portfolio, poster) → quiz (quiz, quizzes) → test (test, tests, exam, exams,
  midterm, final, finals) → lab (lab, labs) → discussion (discussion, discussions) → reading
  (read, reading, readings, notes, annotate, annotations, chapter) → other. `TYPE_LABELS`
  (plural, for rules: "Quizzes", "Tests and exams", "Reading and notes", "Essays and papers",
  "Projects", "Labs", "Discussions", "Other homework"; singular for cards), `kindForType`
  (quiz, test → `test`; essay, project → `project`; else `homework`), `defaultMinutes(type)`.
  "Final draft / copy / version / reflection / submission" and "Test corrections" are not tests.
- `src/features/courses/prepRules.ts` (+ tests): a rule is `{ id, type?, word?, minutes }`,
  exactly one of `type` / `word`; `minutes: 0` means no prep. `word` is a word or short phrase
  (up to 30 characters) matched whole-word, case-insensitive, in the title. `ruleFor(course,
  title)`: word rules first, then the type rule, list order within each. At most 20 rules a
  class. `planRuleApply(tasks, courseId, rule, makeChunks)` → the tasks to change and how many
  were left alone because they were already started.
- A no-prep task is a task with `cut: true` and `noPrep: true` (the engine already leaves cut
  tasks out of the plan and every warning). It keeps pieces sized for its type so putting it
  back works.
  - Coming up and Today show it on its due day in the "Due:" line as "<title> (no prep)".
  - Task list: its status reads "No prep"; other cut tasks read "Not scheduled". "Put back in
    the plan" clears `cut` and `noPrep`. Once its due time has passed it is shown only under the
    finished filter. The cut list ("What could go") does not list no-prep tasks.
  - Task editor: "No prep time. This is only a date reminder." with "Give it study time".
- Setup > Classes, in a class's edit form: "Rules for this class". Each rule on one line
  ("Quizzes · No prep", "Title has "vocab" · 15m") with Remove. Add: a select of the eight types
  plus "Title has a word…" (then a text box), a select for the time (No prep, 10m, 15m, 20m,
  30m, 45m, 1h, 1h 30m, 2h, 3h, 4h), "Add rule". A second rule for the same type or word
  replaces the first.
- After a rule is saved, when it fits unfinished assignments of that class already in the plan
  that it would change: "This also fits <n> assignments in your plan." with "Apply to them".
  No prep → they become no-prep tasks. A time → tasks with nothing logged and nothing checked
  off get pieces for that time (a no-prep task is put back in the plan with that time); started
  ones are left alone ("<k> already started stay as they are."). Plainly skipped ("Not
  scheduled") and finished tasks are never touched. Then "Changed <n> assignments." with Undo.
  Only Canvas-imported tasks are ever changed (never manual or template tasks), only ones still
  due in the future, only ones this rule is the winning rule for, and always in place (same
  position, every other field kept). A task with pushed pieces counts as started. Undo skips any
  task that was changed again in the meantime.
- Rules are used by the import walk-through (section 3). Manual adds and templates ignore them.
- Backups keep `prepRules` (cleaned on load: valid shape, minutes a whole number 0 to 600, at
  most 20) and `noPrep`.

## 5. Done today line

- With no time logged it reads "<n> done". With time: "<n> done · <time> logged".

# Revision 8 — link and class fixes, owner account, free period, study buddy

`src/engine/` is not edited. `src/types.ts` changes are already made by the director (all
optional): `Settings.freePeriod`, `Settings.focusRhythm`, `Settings.recapTime`,
`Settings.reminders.recap`, `Reminder.kind` also `'recap' | 'focus'`, `Reminder.url`.

## 1. Calendar links (server relay)

Cause found: Canvas answers 403 "you have not provided a valid user agent" to any request with no
`User-Agent`, and the relay sent none. Also every failed try used up one of the 3 daily checks.

- `server/ics.ts`: every upstream request sends `User-Agent: Unstuck-Calendar/1.0` (no personal
  details). Timeout 25 s (was 10). Size cap 5 MB (was 2). Failures carry a reason:
  `timeout`, `refused` (401/403), `notfound` (404/410), `upstream` (other status or network),
  `notcalendar`, `toolarge`. The relay answers `{ error, reason }` with the same status codes as
  before (502, 422, 413).
- `server/app.ts`: a fetch that fails does not use up a daily check (the count is given back, or
  only counted on success). To stop abuse, failed tries have their own ceiling of 20 a day per
  network; past it the answer is 429 with `scope: 'network'`.
- `src/lib/fetchFeed.ts`: trims spaces, quotes and angle brackets around a pasted link; one
  automatic retry after a `timeout` or `upstream` failure; messages by reason: timeout "Canvas
  took too long to answer. Try again in a minute."; refused / notfound "Canvas refused that link.
  It may have been reset. Copy the calendar feed link again."; notcalendar and the page-address
  case keep today's wording. Every message still ends with the upload fallback sentence.
- The dev stand-in (`dev-api`) and all tests follow. A test proves the User-Agent is sent on
  every hop of a redirect.

## 2. Classes found

Canvas facts (read from the Canvas source): the feed holds every course the student is in (the
calendars ticked in Canvas do not matter), only published assignments with a due date, from 30
days back to 366 days ahead, at most 1000. Each title ends in `[course code]`; an assignment with
a per-section due date reads `Title (Section name) [course code]`.

- Pure `src/features/import/classesFound.ts` (+ tests): `classesFound(candidates, state,
  waitingUids, events?)` → one row per Canvas class name (plus one "No class" row when needed):
  `{ canvasName, className (the Unstuck class it is or would be, short name), fresh, inPlan,
  waiting, past, eventsOnly }`. `eventsOnly` counts calendar events (not assignments) in that
  class when the raw events are given.
- After every import from any source, above the walk-through and until the next import:
  "Classes found: <n>", then one line per class: tag + Canvas name + the counts that are not
  zero ("4 new · 2 in your plan · 3 past"). A class with nothing new and nothing in the plan
  reads "nothing due from today on". Events-only classes read "<k> calendar events, no
  assignments". Below: a small "Is a class missing?" disclosure: "Canvas only sends assignments
  that are published and have a due date. Ask the teacher, or add the work by hand."
- Class names are found even when the course code itself has square brackets or the title has
  nested ones (balanced match at the end of the summary), done in the import layer when the
  engine found no class.

## 3. Owner account

- New server variable `OWNER_EMAILS` (comma-separated, any case, set only in Cloudflare; never in
  the repo). An account whose email is listed is a supporter with no end: the server answers
  `supporterUntil: '2099-12-31'` and `owner: true` wherever it returns an account, and gives it the
  supporter limits. No donation needed.
- App: `Account.owner?: boolean`. Support card, supporter state: "Owner account. Every supporter
  feature is on." in place of "Supporter until ...".
- `docs/server-setup.md` gets a short part: add `OWNER_EMAILS` (type Text) in Cloudflare, then
  push or press Retry deployment; sign out and in again.

## 4. Free period

- `Settings.freePeriod?: { off?: boolean; time?: ClockTime; answered?: ISODate }`.
- Card at the top of the main page on Monday to Friday while `off` is not set, `answered` is not
  today and the day is not ended: "Want to work during your free period today?" with "Yes" and
  "No", and a small "Don't ask again".
  - Yes → a time field (starts on the last time used, else 10:00) and "Add 65 minutes". It adds
    a 65-minute study time today at that time with the existing `addBlock`, remembers the time,
    sets `answered`, and shows "Added 65m at <time>." with Undo (Undo removes the block and
    shows the card again). A time that overlaps a study time: "You already have study time
    then." A time already over: "That time has passed."
  - No → sets `answered` (gone until tomorrow). Don't ask again → `off: true`, with a toast that
    says where to turn it back on.
- Setup > Study times: switch "Ask about my free period on school days".
- Pure logic with tests in `src/features/freeperiod/`.

## 5. Study buddy

### 5a. Check-ins
- Block reminders become a heads-up: 5 minutes before the block ("Starts in 5 minutes."), done
  in `src/features/reminders/queue.ts` on top of the engine's `buildReminders` (a block less
  than 5 minutes away keeps "Starts now."). Falling-behind reminders are unchanged.
- `buildQueue(state, schedule, now, focus)` = those + the recap reminder (5c) + focus phase
  reminders (5b), soonest first, at most 40, each `{ at, kind, title, body, tag, url? }`.
- Website: as today, timers in the page while it is open.
- Extension: a background service worker (`extension/public/background.js`, plain script, no
  imports) owns notifications so they arrive with no Unstuck tab open (Chrome must be running).
  Pages write the queue to `chrome.storage.local` key `reminders:queue` as
  `{ v: 1, items: [{ tag, atMs, title, body, url? }] }` whenever it changes and set no page
  timers. The worker, on install, start-up, queue change and every alarm: clears its alarms
  (names `r:<tag>`) and sets one per future item. On an alarm: if the item is still in the queue,
  is at most 10 minutes late and the notifications permission is granted, it shows a
  notification (icon `icon-128.png`, id = tag). Clicking a notification opens
  `newtab.html` + the item's `url` (a hash route) and clears it. Manifest: `background.
  service_worker`, permission `alarms` added; `notifications` stays optional. Version 0.2.0.
  Tested with node:vm like `bridge.js`.

### 5b. Focus timer with breaks
- Rhythm chips in the focus view before starting: "25 / 5", "45 / 10", "No breaks"; the last
  choice is kept in `Settings.focusRhythm` (`'25-5' | '45-10' | 'none'`, default `'25-5'`). The
  "just 15 minutes" mode has no breaks.
- The session is saved (`localStorage` `unstuck:focus`, wall clock) so it survives closing the
  sheet, the popup or a new tab: pure `src/features/today/focusSession.ts` (+ tests):
  `startSession(pieceKey, rhythm, nowMs)`, `pause`, `resume`, `phaseAt(session, nowMs)` →
  `{ phase: 'work' | 'break', leftSec, workSec }`, `focusReminders(session, nowMs)`,
  `readFocusSession()`, `clearFocusSession()`. Break time is never counted: the minutes field
  pre-fills from `workSec`. Work time stops counting at 3 hours.
- The view shows the phase ("Work" / "Break"), time left in it, and at each change one line
  ("Break. 5 minutes." / "Back to it.") plus a notification when the page is hidden. Logging,
  Done, Not today end the session.
- While a session exists and its view is closed, a slim bar on the main page (and one line in
  the popup): "<task> · <mm:ss> to break" (or "break, <mm:ss> left", or "paused") with "Open".

### 5c. End-of-day recap
- Pure `src/features/recap/recap.ts` (+ tests): `buildRecap(state, schedule, today)` →
  what was finished today (count, minutes, up to 5 titles), what was pushed, and tomorrow (the
  next day with work: planned minutes, first study time, first 3 items); `recapReminder(state,
  schedule, now)` → a `Reminder | null` of kind `recap` at `Settings.recapTime` (default 20:30)
  today, `url: '#/today?recap=1'`, only when `reminders.recap !== false`, the day is not ended,
  the time has not passed, and something was planned or done today.
- Shown as a sheet when "I'm done for today" is pressed and when the app opens with
  `?recap=1`. Words are plain and never cheer for nothing: with nothing done it says so in one
  neutral line and goes straight to tomorrow.
- Setup > Reminders: switch "End-of-day recap" and its time.

## 6. Changes after review (these replace the lines above where they differ)

- **Failed-try ceiling.** The slot is reserved before the fetch and given back on success, so
  requests sent at the same time cannot get past it. A request that is turned away with 429
  leaves every count as it found it. Signed in: 20 failed tries a day per account, not counted
  against the network. Not signed in: 40 a day per network. Its 429 body is
  `{ error: 'limit', scope: 'failed' }` and the page says "Too many calendar links didn't work
  today. Try again tomorrow, or upload the file." It never marks the free checks as used.
- **Reasons.** `upstream` now means a 5xx answer or a network error only. Redirect problems are
  `badredirect`; other 4xx answers are `badrequest`. Only `timeout` and `upstream` are retried,
  once, and never by an automatic check. After an automatic check fails, the next automatic one
  waits 6 hours unless the saved link changes.
- **One notification per study time.** A tag that has been shown is remembered (extension:
  `chrome.storage.local` key `reminders:fired`, kept 48 hours; website: in memory) and is not
  shown again. A click reads its link from that record. A reminder up to 10 minutes late is
  still shown once; later than that it is dropped. Falling-behind reminders keep the time they
  were first seen so the stored queue does not change every minute.
- **Focus timer.** The session stores what it is for (`chunk` id, or `homework` class and date)
  and finds its piece by that, so reordering the day does not lose it. Logging the piece from
  anywhere ends the session. Break reminders stop at the 3-hour cap. If the timer ran past
  `max(planned x 2, planned + 30)`, "Minutes to log" starts at the planned minutes with the
  line "The timer ran to <time>, longer than planned. Check the minutes." There is no
  auto-pause: in the extension the timer is meant to run with every Unstuck tab closed.
- **Free period.** The Setup switch is in Setup only, not in first-run setup. Undo puts the day
  back exactly (a day that was using the usual week goes back to using it). A start time after
  10:54pm is too late.
- **Recap.** Opens only from the press of "I'm done for today" in that tab, or from the
  notification link. After ending the day it also says "Moved to later: <time>." when work was
  left.
- **Owner.** The Setup row says "Owner account".
- **Second review.** Canvas answers 400 to a feed link it no longer knows, so `badrequest` shows
  the same "Canvas refused that link" message as `refused`. The extension's fired record is
  only changed inside one serial queue; the website keeps its fired record in `sessionStorage`
  (`unstuck:fired`) so a reload does not repeat a reminder. The focus session also ends when its
  work is logged, finished or deleted from the task editor, All tasks or Earlier homework.
  Free-period Undo only goes back to the usual week when nothing else about the day changed.

# Revision 9 — plan sync for the owner account, and the Mac notch app

The Mac app is a fork of boringNotch (GPL-3.0) in its own repository, `~/unstuck-mac`; its spec is
`UNSTUCK.md` there. This section covers what lives in THIS repository: the server, the website's
sync, and the planning code the Mac app runs. User decisions (2026-12-14): sync is for the owner
account only, everyone else's plan stays on their device; `src/engine/` is not changed.

## 1. Server

All under `/api`, JSON, `Authorization: Bearer <session>`. "Owner" = `isOwner`, checked on every call.
Not signed in 401; signed in but not owner 403 `{error}`.

- `GET /plan?since=<rev>` → `{rev, state}`; `{rev}` without `state` when `rev === since`;
  `{rev: 0, state: null}` when nothing is stored.
- `PUT /plan` `{base: number, state: object}` → `{rev}`. Stored only if the saved revision equals
  `base` (0 = nothing saved yet), in one atomic statement; otherwise 409 `{rev, state}` with what is
  saved. 400 when `state` is not an object with `schemaVersion: 1` and array `tasks`, `courses`,
  `workLog`. 413 over 1,500,000 bytes. `feeds[].url` is removed before storing (secret links).
- `DELETE /plan` → 204.
- `POST /link` (owner) → `{code, expiresInSec: 600}`. 10 characters from `CODE_ALPHABET`, one live
  code per account, only its SHA-256 is stored, single use.
- `POST /link/claim` `{code}` (no session) → the same body as `/auth/google` (a new session). Code
  is trimmed, upper-cased, dashes and spaces removed. Wrong, used or expired: 401. The account must
  still be the owner. 30 tries a day per network (`l:<network hash>`), then 429.
- Tables `plans (sub PRIMARY KEY, rev INTEGER, data TEXT, updated TEXT)` and `links (hash PRIMARY
  KEY, sub TEXT, exp INTEGER)`. `deleteAccount` removes both. CORS allows PUT.
- Nothing about a plan is ever logged or echoed in an error.
- Dev stand-in: `OWNER_EMAILS` is `owner@example.com`; body limit 2 MB.

## 2. Merging (`src/lib/plansync/merge.ts`, pure, shared with the Mac app)

`mergePlans(base: AppState | null, local: AppState, remote: AppState): AppState` — three-way. With
`base` null the result is `remote`, keeping the local-only fields.
- A field changed on one side only takes that side. Changed on both: remote wins, except below.
- Lists with ids (courses, tasks, a task's chunks, weeklyBlocks, busy, feeds, prepRules): matched by
  id, each item merged the same way. Deleted on one side and unchanged on the other: deleted.
  Deleted on one side and changed on the other: kept. Order: remote's, then local additions.
- `dayBlocks`: per date. `ignoredUids`: added on either side stay.
- `workLog`: minutes per (date, chunk or homework class) are a counter: remote + (local - base),
  never below 0. If BOTH sides newly finished the same chunk or homework, take the larger instead of
  adding. `chunk.loggedMin` is recomputed from the merged log; `done`/`doneOn` move together.
- `homeworkDone`: per (date, class). `pushLog`: entries are a multiset with the same counter rule,
  but two `rollover` entries for the same (date, item) are one entry. `lastRolloverDate`: the later.
- Never synced, always the local value: `settings.theme`, `settings.supporter`, `feeds[].url`.
- `syncPayload(state): AppState` removes those before upload. Merging is idempotent, and merging
  with no local change gives exactly `remote` (plus local-only fields).

## 3. Website sync (`src/lib/plansync/`)

- Saved in `unstuck:plansync`: `{v: 1, on: true, sub: <email>, rev, base}`. Absent = off. Never on
  in the extension (paused). Runs only while signed in as owner and the page is visible.
- A change is uploaded 1 s after it settles; the server is asked for news every 5 s while visible
  and at once on focus. One tab at a time (`navigator.locks`, if there). 409 → merge, retry, at most
  3 times. Network trouble: try again on the next tick, never lose the local plan, say so quietly in
  the card. 401/403: pause and say why.
- Server has nothing although `rev > 0` (turned off elsewhere): turn off here, keep the plan.
- Applying a merged plan goes through `normalizeState` and must not close open editors or lose text
  being typed.
- Setup row **"Mac app"** under Extras, shown only to the owner. States: off → one line on what it
  does ("Your plan is saved on your Unstuck server so your Mac app and this page stay the same.") and
  **"Connect my Mac"**: turns sync on, gets a code, opens `unstuck://link?code=<code>` and also shows
  the code with "If nothing opened, type this code in the app. It works once, for 10 minutes.";
  on → "On. Last synced <time>.", "Connect my Mac" again, **"Turn off and delete the copy on the
  server"** (confirm). If the server already has a plan when this browser turns sync on, ask: "Use
  the synced plan here" / "Replace it with this browser's plan", each saying what is lost.
- Privacy page: one short section, shown only to a signed-in owner, saying what is stored, where and
  how to delete it. The existing promise to everyone else stays true and unchanged.
- Homework can now be partly logged (a `workLog` entry without `homeworkDone`, which the engine
  already supports). `completeHomework` replaces that entry, so check-off on the website passes the
  minutes already logged for that class and day plus the new ones; Undo restores the earlier ones.

## 4. Planning code for the Mac app (`src/mac/core.ts` → `dist-mac/unstuck-core.js`)

One self-contained classic script (no imports, no DOM, no network, no `crypto` needed) for
JavaScriptCore: `npm run build:mac`. Sets `globalThis.UnstuckCore`. Every function takes and returns
strings (JSON), never throws: on failure `{"error": "<short text>"}`. `now` is `YYYY-MM-DDTHH:mm`.
- `normalize(state)` → `{state}`; `payload(state)` → `{state}`; `merge(baseOrNull, local, remote)`
  → `{state}`; `same(a, b)` → `{same}` (payloads equal).
- `view(state, now)` → `{date, ended, capacityMin, doneMin, plannedMin, study: {loggedMin, totalMin},
  entries, nextKey, doneCount, blocks: [{id, start, end}]}`. Rollover is applied for display only and
  never returned. `entries` is exactly the website's Today list after `groupHomework`:
  `{type: 'piece', piece}` or `{type: 'group', key, classes, minutes, timeLabel?, pieces}`.
  Piece: `{key, target, title, courseName?, color?: {bg, fg}, minutes, partial, start?, end?,
  timeLabel?, lengthLabel, dueLabel?, late}`; `target` is the `SessionTarget` of Revision 8;
  title and labels are the website's own (`pieceRowTitle`, `pieceMeta`); colours are the website's
  course palette (light theme).
- `resolve(state, now, target)` → `{piece}` or `{piece: null}` (gone or done).
- `checkOff(state, now, keys)` → `{state, undo, message}`: same result as ticking those rows on the
  website. `undo(state, undoToken)` → `{state}`: reverses only that action, also after a merge.
- `finish(state, now, target, minutes)` → `{state, undo, message}`: log the minutes and finish.
- `notFinished(state, now, target, minutes, extendMin)` → `{state, loggedMin, carryMin, message}`.
  Chunk: log the minutes; then if `extendMin > 0` make at least that much remain (`needMoreTime`)
  and, if it no longer fits today, add it to today (`quickAddTime`); if 0, keep what is
  left (at least 5m), and 10m only when the planned time is used up.
  Homework: log what leaves at least 5m open for today (or `extendMin`), return the rest as
  `carryMin`; the app adds it when the homework is finished.

## Revision 9, section 5 — Knowing whether a save arrived (added after review)

Why: merging adds both sides' logged minutes. If an upload is saved but its answer is lost, the device would later merge its own minutes in a second time. So a device must always be able to tell whether its last upload was saved.

- Each device has a random `client` id (`[a-z0-9-]{8,40}`, made once; one per browser on the website, shared by its tabs; one per install on the Mac; a new one after erase or disconnect). Each upload has a new random `put` id (same format).
- `PUT /api/plan { base, state, client, put }`. Both ids are required (400 without them; nothing else uses this route yet). The save and the note "client X's last accepted upload is Y" happen in ONE SQL statement: `puts` is a JSON text column, `SET data = ?, rev = rev + 1, puts = json_set(puts, '$."<client>"', ?) WHERE sub = ? AND rev = ?` (path passed as a bound value; client already validated). The saving client always moves to the end; when `puts` is longer than 8,000 characters only the 20 most recent other clients are kept. Table name is now `plan_sync` (the old empty `plans` table is dropped in the init batch; nobody has data in it).
- Every answer that carries a state, the 409, and the `{ rev, unchanged }` answer of `GET ?since=` also carries `lastPut`: the last accepted `put` id for the client named in `?client=` on GET, or in the body on PUT (null if none). Sent back only for the caller's own client id.
- Device side: before sending, save `pending: { put, state: <snapshot sent> }` with the sync record in the same write as everything else. If that write fails, do not send. A clear answer settles it: 200 → base = snapshot, rev = new rev, pending cleared. 409 or any later GET → if `lastPut === pending.put`, the upload WAS saved: use `pending.state` as the base for the merge; if not, it was not saved: keep the old base. Then clear pending, in the same write that stores the merged result. No answer, a cancelled request, a crash, sign-out of the same account and reconnecting all leave `pending` in place; the next step is then always a GET, never a new PUT.
- A different account, erase, or turning sync off clears `pending`.
