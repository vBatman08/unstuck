// Work recorded today. Un-checking an item undoes it.
import type { DoneItem } from './logic'
import { useToast, Card, CheckCircle, List, ListRow, SectionHeader, Badge } from '../../ui'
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
      const { courseId, minutes, date } = it
      act.undoWork({ date, homeworkCourseId: courseId })
      toast.show(`Moved ${name} back to your to-do list.`, {
        action: { label: 'Undo', onClick: () => (minutes > 0 ? act.completeHomework({ courseId, date, minutes }) : act.noHomework({ courseId, date })) },
      })
    }
  }

  const total = items.reduce((n, i) => n + i.minutes, 0)
  return (
    <section>
      <SectionHeader title="Done today" subtitle={`${items.length} ${items.length === 1 ? 'item' : 'items'}, ${fmtMin(total)} logged`} />
      <Card padding="flush">
        <List label="Done today">
          {items.map((it) => (
            <ListRow
              key={it.key}
              done
              accent={it.courseColor}
              leading={
                <CheckCircle
                  checked
                  silent
                  onChange={() => undo(it)}
                  label={`Undo ${it.kind === 'homework' ? `${it.courseName ?? ''} homework` : it.title}${it.chunkTitle ? `, ${it.chunkTitle}` : ''}`}
                />
              }
              title={
                <span className="alloc-title">
                  {it.courseName ? <Badge course={it.courseColor}>{it.courseName}</Badge> : null}
                  <span>{it.title}</span>
                </span>
              }
              subtitle={[
                it.chunkTitle,
                it.nothingAssigned ? 'Nothing assigned' : fmtMin(it.minutes),
                it.date > today ? `for ${fmtDate(it.date)}, counted as working ahead` : undefined,
                it.taskFinished ? 'Task finished' : undefined,
              ]
                .filter(Boolean)
                .join(', ')}
            />
          ))}
        </List>
      </Card>
    </section>
  )
}
