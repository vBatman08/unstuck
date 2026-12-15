// Work recorded today. Un-checking an item undoes it.
import type { DoneItem } from './logic'
import { CheckCircle, Disclosure, useToast } from '../../ui'
import { ItemRow } from '../items/ItemRow'
import { restoreHomework } from '../items/pieces'
import { fmtDate, fmtMin } from '../../engine/time'
import { useStore } from '../../store'

export function DoneToday({ items, today }: { items: DoneItem[]; today: string }) {
  const act = useStore((s) => s.act)
  const toast = useToast()
  if (items.length === 0) return null

  const undo = (it: DoneItem) => {
    const name = it.kind === 'homework' ? `${it.courseName ?? ''} homework`.trim() : it.title
    if (it.kind === 'chunk' && it.chunkId !== undefined) {
      const { chunkId, minutes, chunkDone, date } = it
      act.undoWork({ date, chunkId })
      toast.show(`Moved ${name} back to your to-do list.`, {
        action: {
          label: 'Undo',
          onClick: () => (chunkDone ? act.completeChunk({ chunkId, minutes, date }) : act.logChunkTime({ chunkId, minutes, date })),
        },
      })
    } else if (it.courseId !== undefined) {
      const { courseId, date } = it
      const before = useStore.getState().state
      act.undoWork({ date, homeworkCourseId: courseId })
      const after = useStore.getState().state
      toast.show(`Moved ${name} back to your to-do list.`, {
        action: { label: 'Undo', onClick: () => act.replaceAll(restoreHomework(useStore.getState().state, before, after, courseId, date)) },
      })
    }
  }

  const total = items.reduce((n, i) => n + i.minutes, 0)
  return (
    <section aria-label="Done today">
      <h3 className="u-sr-only">Done today</h3>
      <Disclosure summary={<span className="sc-done-sum">{items.length} done{total > 0 ? <span className="sc-muted"> · {fmtMin(total)} logged</span> : null}</span>}>
      <ul className="it-rows" aria-label="Done today">
        {items.map((it) => {
          const hw = it.kind === 'homework'
          return (
            <ItemRow
              key={it.key}
              done
              lead={
                <CheckCircle
                  checked
                  silent
                  onChange={() => undo(it)}
                  label={`Undo ${hw ? `${it.courseName ?? ''} homework` : it.title}${it.chunkTitle ? `, ${it.chunkTitle}` : ''}`}
                />
              }
              tag={it.courseName ? { name: it.courseName, color: it.courseColor ?? 0 } : undefined}
              title={hw ? 'Homework' : it.chunkTitle && it.chunkTitle !== it.title ? `${it.title}: ${it.chunkTitle}` : it.title}
              meta={[
                it.nothingAssigned ? 'Nothing assigned' : fmtMin(it.minutes),
                it.date > today ? `for ${fmtDate(it.date)}, counted as working ahead` : undefined,
                it.taskFinished ? 'Task finished' : undefined,
              ]}
            />
          )
        })}
      </ul>
      </Disclosure>
    </section>
  )
}
