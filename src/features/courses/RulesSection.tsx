// "Rules for this class", inside a class's edit form: how long assignments of a type (or with a word in
// the title) take. A rule is saved the moment it is added or removed. After a rule is saved it offers
// to apply to assignments already in the plan.
//   <RulesSection course={course} />   course comes from the store, so the list is always current
import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { chunksForEstimate } from '../../engine/bulk'
import { newId } from '../../engine/time'
import { useStore } from '../../store'
import { Button, Select, Stack, Text, TextInput, useToast } from '../../ui'
import { nowLocal } from '../../engine/time'
import type { Course } from '../../types'
import { MAX_WORD, applyRuleChanges, planRuleApply, undoRuleChanges } from './prepRules'
import { KIND_OPTIONS, MINUTE_OPTIONS, WORD_VALUE, assignmentsWord, buildRule, ruleLine, saveRule } from './ruleForm'
import './courses.css'

const pushedIds = (s: { pushLog: readonly { chunkId?: string }[] }) =>
  new Set(s.pushLog.flatMap((p) => (p.chunkId ? [p.chunkId] : [])))

export function RulesSection({ course }: { course: Course }) {
  const tasks = useStore((s) => s.state.tasks)
  const pushLog = useStore((s) => s.state.pushLog)
  const act = useStore((s) => s.act)
  const toast = useToast()
  const rules = course.prepRules ?? []
  const [kind, setKind] = useState('quiz')
  const [word, setWord] = useState('')
  const [minutes, setMinutes] = useState('0')
  const [error, setError] = useState<string>()
  const [pendingId, setPendingId] = useState<string>()

  const pending = rules.find((r) => r.id === pendingId)
  const fit = useMemo(
    () => (pending ? planRuleApply(tasks, course, pending, chunksForEstimate, nowLocal(), pushedIds({ pushLog })) : undefined),
    [pending, tasks, course, pushLog],
  )

  const add = (e: FormEvent) => {
    e.preventDefault()
    const built = buildRule(kind, word, Number(minutes), rules, newId())
    if (built.error !== undefined) {
      setError(built.error)
      return
    }
    const { rules: next, saved } = saveRule(rules, built.rule)
    act.updateCourse({ id: course.id, patch: { prepRules: next } })
    setWord('')
    setError(undefined)
    setPendingId(saved.id)
  }

  const remove = (id: string) => {
    const at = rules.findIndex((r) => r.id === id)
    const gone = rules[at]
    act.updateCourse({ id: course.id, patch: { prepRules: rules.filter((r) => r.id !== id) } })
    if (pendingId === id) setPendingId(undefined)
    toast.show(gone ? `Removed rule: ${ruleLine(gone)}` : 'Removed rule', {
      action: {
        label: 'Undo',
        onClick: () => {
          if (!gone) return
          const now = useStore.getState().state.courses.find((c) => c.id === course.id)?.prepRules ?? []
          if (now.some((r) => r.id === gone.id)) return
          const next = [...now]
          next.splice(Math.min(at, next.length), 0, gone)
          act.updateCourse({ id: course.id, patch: { prepRules: next } })
        },
      },
    })
  }

  const apply = () => {
    if (!pending) return
    // Work from the plan as it is now, not as it was when the rule was added.
    const st = useStore.getState().state
    const liveCourse = st.courses.find((c) => c.id === course.id) ?? course
    const { changes } = planRuleApply(st.tasks, liveCourse, pending, chunksForEstimate, nowLocal(), pushedIds(st))
    setPendingId(undefined)
    if (changes.length === 0) return
    act.replaceAll(applyRuleChanges(st, changes))
    toast.show(`Changed ${changes.length} ${changes.length === 1 ? 'assignment' : 'assignments'}.`, {
      action: {
        label: 'Undo',
        onClick: () => act.replaceAll(undoRuleChanges(useStore.getState().state, changes)),
      },
    })
  }

  return (
    <Stack gap={2} className="cm-rules">
      <Text strong as="h3">
        Rules for this class
      </Text>
      {rules.length > 0 ? (
        <ul className="cm-rule-list" aria-label="Rules for this class">
          {rules.map((r) => (
            <li key={r.id} className="cm-rule">
              <span className="cm-rule-text">{ruleLine(r)}</span>
              <Button variant="ghost" size="tiny" aria-label={`Remove rule: ${ruleLine(r)}`} onClick={() => remove(r.id)}>
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {fit && fit.changes.length > 0 ? (
        <div className="cm-fit" role="status">
          <Text variant="small">This also fits {assignmentsWord(fit.changes.length)} in your plan.</Text>
          <Button variant="secondary" size="tiny" onClick={apply}>
            Apply to them
          </Button>
          {fit.leftStarted > 0 ? (
            <Text variant="small" muted className="cm-fit-note">
              {fit.leftStarted} already started stay as they are.
            </Text>
          ) : null}
        </div>
      ) : null}

      <form className="cm-rule-add" onSubmit={add} noValidate>
        <Select label="Rule for" hideLabel value={kind} onChange={(v) => { setKind(v); setError(undefined) }} options={KIND_OPTIONS} />
        {kind === WORD_VALUE ? (
          <TextInput
            label="Word or phrase in the title"
            hideLabel
            value={word}
            onChange={(v) => { setWord(v); setError(undefined) }}
            placeholder="vocab"
            maxLength={MAX_WORD + 10}
            error={error}
            autoComplete="off"
          />
        ) : null}
        <Select label="Study time" hideLabel value={minutes} onChange={setMinutes} options={MINUTE_OPTIONS} />
        <Button type="submit" variant="secondary" size="tiny">
          Add rule
        </Button>
      </form>
      {kind !== WORD_VALUE && error ? <Text variant="small" role="alert">{error}</Text> : null}
    </Stack>
  )
}
