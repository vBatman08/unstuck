import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  const data: Record<string, string> = {}
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => (k in data ? data[k] : null),
    setItem: (k: string, v: string) => void (data[k] = v),
    removeItem: (k: string) => void delete data[k],
  }
})

import { chunksForEstimate } from '../../engine/bulk'
import { defaultMaxPerDay } from '../../engine/actions'
import { useStore } from '../../store'
import type { Course, PrepRule } from '../../types'
import { useInbox } from './inbox'
import type { InboxItem } from './triage'
import { undoStep } from './walkActions'
import { planStep } from './walkLogic'
import type { StepEnv } from './walkLogic'

let n = 0
const env: StepEnv = { today: '2030-01-01', makeId: () => `id${++n}`, makeChunks: chunksForEstimate, maxPerDay: defaultMaxPerDay }
const item = (uid: string, title: string): InboxItem => ({ uid, title, due: '2099-01-02T23:59', originalDue: '2099-01-02T23:59', kind: 'homework', estMin: 30, courseId: 'c1' })
const course = (prepRules?: PrepRule[]): Course => ({ id: 'c1', name: 'Bio', color: 0, dailyHomeworkMin: 0, homeworkDays: [], ...(prepRules ? { prepRules } : {}) })

beforeEach(() => {
  useStore.getState().act.resetAll()
  useInbox.getState().clear()
})

/** Do what the walk does for one card. */
function decide(first: InboxItem, waiting: InboxItem[], makeRule: boolean, minutes: number) {
  const { act, state } = useStore.getState()
  const plan = planStep({ item: first, type: 'quiz', button: 'add', minutes, makeRule, waiting, courses: state.courses, env })
  if (plan.rulePatch) act.updateCourse({ id: plan.rulePatch.courseId, patch: { prepRules: plan.rulePatch.prepRules } })
  act.addTasks(plan.tasks)
  useInbox.getState().remove(plan.step.saved.map((s) => s.item.uid))
  return plan
}

describe('undoStep (Back)', () => {
  it('deletes the task and puts the item back with its class', () => {
    useStore.getState().act.addCourse(course())
    const a = item('a', 'Quiz 1')
    useInbox.getState().add([a])
    const plan = decide(a, [a], false, 45)
    expect(useStore.getState().state.tasks).toHaveLength(1)
    expect(useInbox.getState().items).toHaveLength(0)
    undoStep(plan.step)
    expect(useStore.getState().state.tasks).toHaveLength(0)
    expect(useInbox.getState().items).toEqual([a])
  })

  it('removes the rule it made, and the no-prep tasks that rule took come back to the list', () => {
    useStore.getState().act.addCourse(course())
    const a = item('a', 'Quiz 1')
    const b = item('b', 'Quiz 2')
    useInbox.getState().add([a, b])
    const plan = decide(a, [a, b], true, 0)
    const c = useStore.getState().state.courses[0]
    expect(c.prepRules).toHaveLength(1)
    expect(useStore.getState().state.tasks).toHaveLength(2)
    undoStep(plan.step)
    expect(useStore.getState().state.courses[0].prepRules).toBeUndefined()
    expect(useStore.getState().state.tasks).toHaveLength(0)
    expect(useInbox.getState().items.map((i) => i.uid).sort()).toEqual(['a', 'b'])
    expect(useInbox.getState().items.every((i) => i.courseId === 'c1')).toBe(true)
  })

  it('restores the earlier rule list when the step replaced a rule', () => {
    const old: PrepRule[] = [{ id: 'r0', type: 'quiz', minutes: 30 }]
    useStore.getState().act.addCourse(course(old))
    const a = item('a', 'Quiz 1')
    useInbox.getState().add([a])
    const plan = decide(a, [a], true, 15)
    expect(useStore.getState().state.courses[0].prepRules).not.toEqual(old)
    undoStep(plan.step)
    expect(useStore.getState().state.courses[0].prepRules).toEqual(old)
  })

  it('does nothing to a plan that has no such task or class any more', () => {
    useStore.getState().act.addCourse(course())
    const a = item('a', 'Quiz 1')
    const plan = decide(a, [a], true, 15)
    useStore.getState().act.resetAll()
    useStore.getState().act.addCourse({ ...course(), id: 'c2', name: 'Other' })
    expect(() => undoStep(plan.step)).not.toThrow()
    expect(useStore.getState().state.courses.map((c) => c.id)).toEqual(['c2'])
    expect(useStore.getState().state.courses[0].prepRules).toBeUndefined()
  })
})

describe('clear', () => {
  it('goes up the epoch an open walk watches', () => {
    const before = useInbox.getState().epoch
    useInbox.getState().clear()
    expect(useInbox.getState().epoch).toBe(before + 1)
  })
})
