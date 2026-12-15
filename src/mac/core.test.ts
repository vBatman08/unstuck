import { describe, expect, it } from 'vitest'
import { computeSchedule } from '../engine/schedule'
import { initialState } from '../engine/initial'
import { fixture, NOW, TODAY } from './fixtures'
import { checkOff, finish, merge, normalize, notFinished, payload, resolve, same, undo, view } from './core'
import type { ViewResult } from './core'
import type { AppState } from '../types'

const J = (x: unknown): string => JSON.stringify(x)
const out = (s: string): Record<string, any> => JSON.parse(s)
const norm = (s: AppState): AppState => out(normalize(J(s))).state
const V = (s: AppState, now = NOW): ViewResult => out(view(J(s), now)) as ViewResult
const allPieces = (v: ViewResult) => v.entries.flatMap((e) => (e.type === 'piece' ? [e.piece] : e.pieces))

describe('view', () => {
  it('matches the website numbers', () => {
    const s = norm(fixture())
    const v = V(s)
    const sch = computeSchedule(s, NOW)
    const day = sch.days[0]
    expect(v.date).toBe(TODAY)
    expect(v.ended).toBe(false)
    expect(v.capacityMin).toBe(180)
    expect(v.doneMin).toBe(0)
    expect(v.plannedMin).toBe(day.plannedMin)
    expect(v.study).toEqual({ loggedMin: 0, totalMin: 150 })
    expect(v.blocks).toEqual([{ id: 'b1', start: '16:00', end: '19:00' }])
    expect(v.nextKey).toBe(allPieces(v)[0].key)
    expect(v.doneCount).toBe(0)
  })

  it('groups homework and gives the website labels, colours and targets', () => {
    const v = V(norm(fixture()))
    const group = v.entries.find((e) => e.type === 'group')
    expect(group).toBeDefined()
    if (group?.type !== 'group') throw new Error('no group')
    expect(group.key).toBe(`${TODAY}|hw-group`)
    expect(group.classes).toBe(2)
    expect(group.minutes).toBe(50)
    const hw = group.pieces[0]
    expect(hw.title).toBe('Homework')
    expect(hw.target).toEqual({ kind: 'homework', courseId: 'c1', date: TODAY })
    expect(hw.lengthLabel).toBe('30m')
    expect(hw.color).toEqual({ bg: '#177540', fg: '#ffffff' })
    // colour index 9 wraps to 1
    expect(group.pieces[1].color?.bg).toBe('#c0461b')
    const chunk = allPieces(v).find((p) => p.target.kind === 'chunk')
    expect(chunk?.title).toBe('Econ essay: Outline')
    expect(chunk?.timeLabel).toMatch(/^\d+:\d\d(am|pm)-\d+:\d\d(am|pm)$/)
    expect(chunk?.dueLabel).toBe('finish by Dec 19')
  })

  it('does not return the rollover and counts done work', () => {
    const s = norm(fixture({ lastRolloverDate: '2026-12-10' }))
    const r = out(view(J(s), NOW))
    expect(r.state).toBeUndefined()
    const done = out(finish(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }), 20)).state
    const v = V(done)
    expect(v.doneMin).toBe(20)
    expect(v.doneCount).toBe(1)
    expect(v.study.loggedMin).toBe(20)
    expect(v.capacityMin).toBe(180)
  })

  it('shows nothing for an ended day and no blocks', () => {
    const ended = V(norm(fixture({ endedDay: TODAY })))
    expect(ended.ended).toBe(true)
    expect(ended.entries).toEqual([])
    expect(ended.nextKey).toBeNull()
    const none = V(norm(fixture({ dayBlocks: { [TODAY]: [] } })))
    expect(none.blocks).toEqual([])
    expect(none.capacityMin).toBe(0)
    expect(none.entries).toEqual([])
  })
})

describe('resolve', () => {
  it('finds a chunk and a homework piece, and null for gone or done', () => {
    const s = norm(fixture())
    expect(out(resolve(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }))).piece.key).toContain('k1')
    expect(out(resolve(J(s), NOW, J({ kind: 'homework', courseId: 'c2', date: TODAY }))).piece.courseName).toBe('Calc')
    expect(out(resolve(J(s), NOW, J({ kind: 'chunk', chunkId: 'nope' })))).toEqual({ piece: null })
    const done = out(finish(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }), 60)).state
    expect(out(resolve(J(done), NOW, J({ kind: 'chunk', chunkId: 'k1' })))).toEqual({ piece: null })
    expect(out(resolve(J(s), NOW, 'junk'))).toHaveProperty('error')
  })
})

describe('checkOff and undo', () => {
  it('a chunk check-off undoes to the same plan', () => {
    const s = norm(fixture())
    const v = V(s)
    const p = allPieces(v).find((x) => x.target.kind === 'chunk')!
    const r = out(checkOff(J(s), NOW, J([p.key])))
    expect(r.message).toMatch(/^(Finished|Logged)/)
    expect(r.state).not.toEqual(s)
    expect(typeof r.undo).toBe('string')
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('a whole homework group gives one message and undoes exactly', () => {
    const s = norm(fixture({ workLog: [{ date: '2026-12-13', minutes: 5, homeworkCourseId: 'c1' }] }))
    const v = V(s)
    const group = v.entries.find((e) => e.type === 'group')!
    const r = out(checkOff(J(s), NOW, J([group.type === 'group' ? group.key : ''])))
    expect(r.message).toBe('Checked off homework for 2 classes, 50m logged.')
    expect(r.state.homeworkDone).toHaveLength(2)
    expect(V(r.state).entries.some((e) => e.type === 'group')).toBe(false)
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('homework already part logged today passes the total', () => {
    const s = norm(fixture({ workLog: [{ date: TODAY, minutes: 10, homeworkCourseId: 'c1' }] }))
    const p = allPieces(V(s)).find((x) => x.courseName === 'Econ' && x.title === 'Homework')!
    expect(p.minutes).toBe(20)
    const r = out(checkOff(J(s), NOW, J([p.key])))
    expect(r.state.homeworkDone.find((h: any) => h.courseId === 'c1').loggedMin).toBe(30)
    expect(r.state.workLog.filter((w: any) => w.homeworkCourseId === 'c1')).toEqual([{ date: TODAY, minutes: 30, homeworkCourseId: 'c1' }])
    expect(r.message).toBe('Checked off Econ homework, 30m logged.')
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('undo only reverses its own action after something else changed', () => {
    const s = norm(fixture())
    const p = allPieces(V(s)).find((x) => x.target.kind === 'chunk')!
    const r = out(checkOff(J(s), NOW, J([p.key])))
    // an unrelated change from a merge: another entry on the same chunk and a new task
    const later: AppState = {
      ...r.state,
      workLog: [...r.state.workLog, { date: '2026-12-13', minutes: 7, chunkId: 'k1' }],
    }
    const back = out(undo(J(norm(later)), r.undo)).state as AppState
    expect(back.workLog).toEqual([{ date: '2026-12-13', minutes: 7, chunkId: 'k1' }])
    const k1 = back.tasks[0].chunks.find((c) => c.id === 'k1')!
    expect(k1.done).toBe(false)
    expect(k1.loggedMin).toBe(7)
  })

  it('unknown keys and a bad token change nothing', () => {
    const s = norm(fixture())
    const r = out(checkOff(J(s), NOW, J(['nope', 7])))
    expect(r.state).toEqual(s)
    expect(r.message).toBe('Nothing to check off.')
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
    expect(out(undo(J(s), 'garbage'))).toHaveProperty('error')
    expect(out(undo(J(s), J({ v: 2 })))).toHaveProperty('error')
  })
})

describe('finish', () => {
  it('logs the minutes and finishes a chunk, and undoes it', () => {
    const s = norm(fixture())
    const r = out(finish(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }), 25))
    expect(r.message).toBe('Finished Econ essay, Outline, 25m logged.')
    const k1 = r.state.tasks[0].chunks[0]
    expect(k1).toMatchObject({ done: true, doneOn: TODAY, loggedMin: 25 })
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('homework with partly logged minutes passes the total', () => {
    const s = norm(fixture({ workLog: [{ date: TODAY, minutes: 12, homeworkCourseId: 'c2' }] }))
    const r = out(finish(J(s), NOW, J({ kind: 'homework', courseId: 'c2', date: TODAY }), 8))
    expect(r.state.homeworkDone.find((h: any) => h.courseId === 'c2').loggedMin).toBe(20)
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('after midnight: yesterday homework and a started chunk still resolve and log to their own day', () => {
    const s = norm(fixture())
    const next = '2026-12-15T00:10'
    const hw = { kind: 'homework', courseId: 'c2', date: TODAY }
    expect(out(resolve(J(s), next, J(hw))).piece.target).toEqual(hw)
    const r = out(finish(J(s), next, J(hw), 20))
    expect(r.state.homeworkDone.find((h: any) => h.courseId === 'c2')).toMatchObject({ date: TODAY, loggedMin: 20 })
    const nf = out(notFinished(J(s), next, J(hw), 20, 0))
    expect(nf.message).not.toBe('Nothing to update.')
    expect(out(resolve(J(s), next, J({ kind: 'chunk', chunkId: 'k1' }))).piece).not.toBeNull()
    // done or deleted still means gone
    expect(out(resolve(J(r.state), next, J(hw)))).toEqual({ piece: null })
    expect(out(resolve(J(s), next, J({ kind: 'homework', courseId: 'zz', date: TODAY }))).piece).toBeNull()
  })

  it('Not yet saves first (extend 0); a later +10 with 0 minutes still finds the piece and keeps room open', () => {
    const s = norm(fixture())
    const k1 = { kind: 'chunk', chunkId: 'k1' }
    const a = out(notFinished(J(s), NOW, J(k1), 60, 0))
    expect(a.loggedMin).toBe(60)
    const b = out(notFinished(J(a.state), NOW, J(k1), 0, 10))
    expect(b.message).not.toBe('Nothing to update.')
    expect(b.state.tasks[0].chunks[0].estMin - b.state.tasks[0].chunks[0].loggedMin).toBeGreaterThanOrEqual(10)
    expect(out(resolve(J(b.state), NOW, J(k1))).piece).not.toBeNull()
    const hw = { kind: 'homework', courseId: 'c2', date: TODAY }
    const h = out(notFinished(J(s), NOW, J(hw), 20, 0))
    expect(h.loggedMin).toBe(15)
    expect(h.carryMin).toBe(5)
    expect(out(resolve(J(h.state), NOW, J(hw))).piece).not.toBeNull()
  })

  it('does nothing for a gone target', () => {
    const s = norm(fixture())
    const r = out(finish(J(s), NOW, J({ kind: 'chunk', chunkId: 'zzz' }), 5))
    expect(r.state).toEqual(s)
  })
})

describe('notFinished', () => {
  it('never marks anything done, and finds the piece after extending', () => {
    for (const extend of [10, 20, 0]) {
      const s = norm(fixture())
      const r = out(notFinished(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }), 60, extend))
      const k1 = r.state.tasks[0].chunks[0]
      expect(k1.done).toBe(false)
      expect(k1.loggedMin).toBe(60)
      expect(k1.estMin - k1.loggedMin).toBeGreaterThanOrEqual(extend || 10)
      expect(r.loggedMin).toBe(60)
      expect(r.carryMin).toBe(0)
      const found = out(resolve(J(r.state), NOW, J({ kind: 'chunk', chunkId: 'k1' })))
      expect(found.piece).not.toBeNull()
      expect(allPieces(V(r.state)).some((p) => p.target.kind === 'chunk' && p.target.chunkId === 'k1')).toBe(true)
      expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
    }
  })

  it('stopping a long task early does not pull the rest of it into today', () => {
    const s = fixture()
    s.tasks[0]!.chunks[0]!.estMin = 200
    s.dayBlocks = { [TODAY]: [{ id: 'b1', date: TODAY, start: '16:00', minutes: 90 }] }
    const r = out(notFinished(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }), 20, 0))
    expect(r.loggedMin).toBe(20)
    expect(r.state.dayBlocks[TODAY]).toEqual(s.dayBlocks[TODAY])
    expect(r.message).not.toMatch(/to today/)
  })
  it('stopping early adds no time; only a used-up task gets 10 more', () => {
    const s = fixture()
    const left = (st: AppState) => { const c = st.tasks.flatMap((t) => t.chunks).find((x) => x.id === 'k1')!; return c.estMin - c.loggedMin }
    const est = left(s)
    const t = J({ kind: 'chunk', chunkId: 'k1' })
    expect(left(out(notFinished(J(s), NOW, t, est - 12, 0)).state)).toBe(12)
    expect(left(out(notFinished(J(s), NOW, t, est - 3, 0)).state)).toBe(5)
    expect(left(out(notFinished(J(s), NOW, t, est, 0)).state)).toBe(10)
  })

  it('makes room today when the extension no longer fits', () => {
    const s = norm(fixture({ dayBlocks: { [TODAY]: [{ id: 'b1', date: TODAY, start: '16:00', minutes: 60 }] } }))
    const r = out(notFinished(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }), 55, 20))
    const total = (st: AppState) => st.dayBlocks[TODAY].reduce((n, b) => n + b.minutes, 0)
    expect(total(r.state)).toBeGreaterThan(60)
    expect(r.message).toContain('to today')
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('homework: leaves 5 minutes open and returns the rest as carry', () => {
    const s = norm(fixture())
    const r = out(notFinished(J(s), NOW, J({ kind: 'homework', courseId: 'c1', date: TODAY }), 28, 0))
    expect(r.loggedMin).toBe(25)
    expect(r.carryMin).toBe(3)
    expect(r.state.homeworkDone).toEqual([])
    const p = allPieces(V(r.state)).find((x) => x.courseName === 'Econ')!
    expect(p.minutes).toBe(5)
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
    const wide = out(notFinished(J(s), NOW, J({ kind: 'homework', courseId: 'c1', date: TODAY }), 28, 12))
    expect(wide.loggedMin).toBe(18)
    expect(wide.carryMin).toBe(10)
  })

  it('late in the evening with no time to add still gives a state', () => {
    const late = '2026-12-14T23:50'
    const s = norm(fixture({ dayBlocks: { [TODAY]: [] } }))
    const r = out(notFinished(J(s), late, J({ kind: 'chunk', chunkId: 'k1' }), 10, 20))
    expect(r.error).toBeUndefined()
    expect(r.state.tasks[0].chunks[0].done).toBe(false)
    const busy = norm(fixture({ dayBlocks: { [TODAY]: [{ id: 'b1', date: TODAY, start: '23:00', minutes: 59 }] } }))
    const r2 = out(notFinished(J(busy), late, J({ kind: 'chunk', chunkId: 'k1' }), 10, 20))
    expect(r2.error).toBeUndefined()
    expect(r2.state.dayBlocks[TODAY]).toEqual(busy.dayBlocks[TODAY])
    expect(out(resolve(J(r2.state), late, J({ kind: 'chunk', chunkId: 'k1' }))).piece).not.toBeNull()
  })
})

describe('same, payload, normalize, merge', () => {
  it('same ignores local-only fields and key order', () => {
    const a = norm(fixture())
    const b: AppState = { ...a, settings: { ...a.settings, theme: 'dusk', supporter: true } }
    expect(out(same(J(a), J(b)))).toEqual({ same: true })
    const c = norm({ ...fixture(), workLog: [{ date: TODAY, minutes: 5, chunkId: 'k1' }] })
    expect(out(same(J(a), J(c)))).toEqual({ same: false })
  })

  it('payload drops the local-only fields', () => {
    const a = norm(fixture({ feeds: [{ id: 'f', kind: 'canvas', label: 'x', url: 'https://secret' }] }))
    const p = out(payload(J(a))).state as AppState
    expect(p.feeds[0].url).toBeUndefined()
  })

  it('merge with nothing changed gives the remote', () => {
    const a = norm(fixture())
    expect(out(merge('null', J(a), J(a))).state).toEqual(a)
    expect(out(merge(J(a), J(a), J(a))).state).toEqual(a)
    const remote = norm(fixture({ workLog: [{ date: TODAY, minutes: 5, chunkId: 'k1' }] }))
    expect(out(merge(J(a), J(a), J(remote))).state.workLog).toEqual(remote.workLog)
  })
})

describe('never throws', () => {
  const bad = ['', 'not json', '{', 'null', '[]', '{"schemaVersion":2}', '123']
  it('answers {"error"} for malformed input', () => {
    for (const x of bad) {
      for (const text of [
        normalize(x), payload(x), merge(x, x, x), merge(null, x, x), same(x, x), view(x, NOW), resolve(x, NOW, '{}'),
        checkOff(x, NOW, '[]'), undo(x, '{}'), finish(x, NOW, '{}', 1), notFinished(x, NOW, '{}', 1, 1),
      ]) {
        expect(out(text)).toHaveProperty('error')
      }
    }
    const s = J(norm(fixture()))
    expect(out(view(s, 'tomorrow'))).toHaveProperty('error')
    expect(out(view(s, undefined as unknown as string))).toHaveProperty('error')
  })

  it('an empty state is fine', () => {
    const s = J(initialState())
    const v = out(view(s, NOW))
    expect(v.entries).toEqual([])
    expect(v.nextKey).toBeNull()
    expect(out(checkOff(s, NOW, '["x"]')).state).toBeDefined()
    expect(out(finish(s, NOW, '{"kind":"chunk","chunkId":"x"}', 5)).state).toBeDefined()
    expect(out(notFinished(s, NOW, '{"kind":"chunk","chunkId":"x"}', 5, 10)).state).toBeDefined()
    expect(out(notFinished(s, NOW, '{"kind":"homework","courseId":"x","date":"2026-12-14"}', 5, 10)).state).toBeDefined()
    expect(out(resolve(s, NOW, '{"kind":"chunk","chunkId":"x"}'))).toEqual({ piece: null })
  })

  it('an ended day: nothing to check off', () => {
    const s = norm(fixture({ endedDay: TODAY }))
    const r = out(checkOff(J(s), NOW, J(['x'])))
    expect(r.state).toEqual(s)
    expect(out(notFinished(J(s), NOW, J({ kind: 'chunk', chunkId: 'k1' }), 10, 10)).error).toBeUndefined()
  })
})

describe('undo after the other device did the same thing', () => {
  const K1 = J({ kind: 'chunk', chunkId: 'k1' })
  /** The merge kept the other side: its entry instead of ours (and it finished the chunk too). */
  const otherWins = (st: AppState, match: (w: AppState['workLog'][number]) => boolean, minutes: number): AppState =>
    norm({ ...st, workLog: st.workLog.map((w) => (match(w) ? { ...w, minutes } : w)) })

  it('finish: own entry gone means no change; own entry beside the other one is taken back alone', () => {
    const s = norm(fixture())
    const r = out(finish(J(s), NOW, K1, 30))
    const kept = otherWins(r.state, (w) => w.chunkId === 'k1', 45)
    expect(out(undo(J(kept), r.undo)).state).toEqual(kept)
    const both = norm({ ...r.state, workLog: [...r.state.workLog, { date: TODAY, minutes: 15, chunkId: 'k1' }] })
    const back = out(undo(J(both), r.undo)).state as AppState
    expect(back.workLog).toEqual([{ date: TODAY, minutes: 15, chunkId: 'k1' }])
    expect(back.tasks[0].chunks[0].loggedMin).toBe(15)
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('checkOff of a chunk behaves the same', () => {
    const s = norm(fixture())
    const p = allPieces(V(s)).find((x) => x.target.kind === 'chunk')!
    const r = out(checkOff(J(s), NOW, J([p.key])))
    const mine = r.state.workLog[0].minutes
    const kept = otherWins(r.state, (w) => w.chunkId === 'k1', mine + 15)
    expect(out(undo(J(kept), r.undo)).state).toEqual(kept)
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('notFinished: own logged entry gone means the log is left alone', () => {
    const s = norm(fixture())
    const r = out(notFinished(J(s), NOW, K1, 30, 10))
    const kept = otherWins(r.state, (w) => w.chunkId === 'k1', 45)
    const back = out(undo(J(kept), r.undo)).state as AppState
    expect(back.workLog).toEqual(kept.workLog)
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })

  it('homework finish and group check-off', () => {
    const s = norm(fixture())
    const hw = J({ kind: 'homework', courseId: 'c1', date: TODAY })
    const r = out(finish(J(s), NOW, hw, 30))
    const kept = norm({
      ...r.state,
      workLog: r.state.workLog.map((w: AppState['workLog'][number]) => (w.homeworkCourseId === 'c1' ? { ...w, minutes: 45 } : w)),
      homeworkDone: r.state.homeworkDone.map((h: AppState['homeworkDone'][number]) => (h.courseId === 'c1' ? { ...h, loggedMin: 45 } : h)),
    })
    expect(out(undo(J(kept), r.undo)).state).toEqual(kept)
    const extra = norm({ ...r.state, workLog: [...r.state.workLog, { date: TODAY, minutes: 15, homeworkCourseId: 'c1' }] })
    const back = out(undo(J(extra), r.undo)).state as AppState
    expect(back.workLog.filter((w) => w.homeworkCourseId === 'c1')).toEqual([{ date: TODAY, minutes: 15, homeworkCourseId: 'c1' }])
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)

    const group = V(s).entries.find((e) => e.type === 'group')!
    const g = out(checkOff(J(s), NOW, J([group.type === 'group' ? group.key : ''])))
    const gkept = norm({ ...g.state, workLog: g.state.workLog.map((w: any) => (w.homeworkCourseId === 'c2' ? { ...w, minutes: 33 } : w)) })
    const gback = out(undo(J(gkept), g.undo)).state as AppState
    expect(gback.workLog.filter((w) => w.homeworkCourseId === 'c2')).toEqual(gkept.workLog.filter((w) => w.homeworkCourseId === 'c2'))
    expect(gback.workLog.some((w) => w.homeworkCourseId === 'c1')).toBe(false)
    expect(out(undo(J(g.state), g.undo)).state).toEqual(s)
  })

  it('notFinished on homework: own entry gone means no change', () => {
    const s = norm(fixture())
    const r = out(notFinished(J(s), NOW, J({ kind: 'homework', courseId: 'c1', date: TODAY }), 20, 0))
    const kept = norm({ ...r.state, workLog: r.state.workLog.map((w: any) => ({ ...w, minutes: 28 })) })
    expect(out(undo(J(kept), r.undo)).state).toEqual(kept)
    expect(out(undo(J(r.state), r.undo)).state).toEqual(s)
  })
})
