// What "Back" does to the store, kept out of the component so it can be tested: undo one whole step of the walk-through.
import { useStore } from '../../store'
import { useInbox } from './inbox'
import type { Step } from './walkLogic'

/**
 * Delete the tasks the step saved, restore the class's earlier rule list, and put the items back on the waiting list
 * (their class kept). Anything that is no longer in the plan is skipped, so an old step can never touch a new plan.
 */
export function undoStep(step: Step): void {
  const { state, act } = useStore.getState()
  const present = new Set(state.tasks.map((t) => t.id))
  for (const s of step.saved) if (present.has(s.taskId)) act.deleteTask({ id: s.taskId })
  const rule = step.rule
  if (rule && state.courses.some((c) => c.id === rule.courseId)) act.updateCourse({ id: rule.courseId, patch: { prepRules: rule.before } })
  useInbox.getState().add(step.saved.map((s) => s.item))
}
