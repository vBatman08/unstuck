// Homework from earlier days that was never checked off. Opens itself when the route says ?earlier=1.
import { useEffect, useRef, useState } from 'react'
import type { AppState, UncheckedHomework } from '../../types'
import { fmtDate, fmtMin } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useStore } from '../../store'
import { Button, Disclosure, useToast } from '../../ui'
import { ItemRow } from '../items/ItemRow'
import { homeworkMinutesToLog, restoreHomework } from '../items/pieces'
import { endTimerForHomework } from './sessionTarget'

export function EarlierHomework({ items, forceOpen }: { items: UncheckedHomework[]; forceOpen: boolean }) {
  const act = useStore((s) => s.act)
  const courses = useStore((s) => s.state.courses)
  const toast = useToast()
  const [userOpen, setUserOpen] = useState(false)
  const open = userOpen
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!forceOpen) return
    if (items.length > 0) {
      setUserOpen(true)
      ref.current?.scrollIntoView({ block: 'start' })
    }
    navigate('/today', { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceOpen])

  if (items.length === 0) return null

  return (
    <section ref={ref} className="earlier" aria-label="Earlier, unchecked homework">
      <Disclosure quiet open={open} onToggle={setUserOpen} summary={`Earlier \u00b7 unchecked homework (${items.length})`}>
        <ul className="it-rows" aria-label="Earlier, unchecked homework">
          {items.map((h) => {
            const course = courses.find((c) => c.id === h.courseId)
            // Undo puts back exactly what this class and day had before (a partly logged day keeps its minutes).
            const undoTo = (before: AppState, after: AppState) => () => act.replaceAll(restoreHomework(useStore.getState().state, before, after, h.courseId, h.date))
            return (
              <ItemRow
                key={`${h.date}|${h.courseId}`}
                tag={course ? { name: course.name, color: course.color } : undefined}
                title="Homework"
                meta={[`${fmtDate(h.date)}`, fmtMin(h.minutes)]}
                trailing={
                  <span className="earlier-actions">
                    <Button
                      size="tiny"
                      variant="secondary"
                      aria-label={`Done: ${course?.name ?? ''} homework from ${fmtDate(h.date)}`}
                      onClick={() => {
                        endTimerForHomework(h.courseId, h.date)
                        const before = useStore.getState().state
                        act.completeHomework({ courseId: h.courseId, date: h.date, minutes: homeworkMinutesToLog(before, h.courseId, h.date, h.minutes) })
                        toast.show(`Checked off ${course?.name ?? 'homework'} from ${fmtDate(h.date)}.`, { action: { label: 'Undo', onClick: undoTo(before, useStore.getState().state) } })
                      }}
                    >
                      Done
                    </Button>
                    <Button
                      size="tiny"
                      variant="ghost"
                      aria-label={`Nothing assigned: ${course?.name ?? ''} homework from ${fmtDate(h.date)}`}
                      onClick={() => {
                        const before = useStore.getState().state
                        act.noHomework({ courseId: h.courseId, date: h.date })
                        toast.show(`Marked ${course?.name ?? 'homework'} from ${fmtDate(h.date)} as nothing assigned.`, { action: { label: 'Undo', onClick: undoTo(before, useStore.getState().state) } })
                      }}
                    >
                      Nothing assigned
                    </Button>
                  </span>
                }
              />
            )
          })}
        </ul>
      </Disclosure>
    </section>
  )
}
