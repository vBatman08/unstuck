// Homework from earlier days that was never checked off. Opens itself when the route says ?earlier=1.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { UncheckedHomework } from '../../types'
import { fmtDate, fmtMin } from '../../engine/time'
import { navigate } from '../../lib/router'
import { useStore } from '../../store'
import { Badge, Button, Card, List, ListRow, useToast } from '../../ui'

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
    <section ref={ref} className="earlier">
      <Button
        variant="ghost"
        fullWidth
        aria-expanded={open}
        icon={open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
        onClick={() => setUserOpen(!open)}
      >
        Earlier homework, {items.length} unchecked
      </Button>
      {open ? (
        <Card padding="flush">
          <List label="Earlier, unchecked homework">
            {items.map((h) => {
              const course = courses.find((c) => c.id === h.courseId)
              const undo = () => act.undoWork({ date: h.date, homeworkCourseId: h.courseId })
              return (
                <ListRow
                  key={`${h.date}|${h.courseId}`}
                  accent={course?.color}
                  title={
                    <span className="alloc-title">
                      {course ? <Badge course={course.color}>{course.name}</Badge> : null}
                      <span>Homework</span>
                    </span>
                  }
                  subtitle={
                    <span className="earlier-sub">
                      <span>
                        {fmtDate(h.date)}, {fmtMin(h.minutes)}
                      </span>
                    <span className="earlier-actions">
                      <Button
                        variant="secondary"
                        aria-label={`Done: ${course?.name ?? ''} homework from ${fmtDate(h.date)}`}
                        onClick={() => {
                          act.completeHomework({ courseId: h.courseId, date: h.date, minutes: h.minutes })
                          toast.show(`Checked off ${course?.name ?? 'homework'} from ${fmtDate(h.date)}.`, { action: { label: 'Undo', onClick: undo } })
                        }}
                      >
                        Done
                      </Button>
                      <Button
                        variant="ghost"
                        aria-label={`Nothing assigned: ${course?.name ?? ''} homework from ${fmtDate(h.date)}`}
                        onClick={() => {
                          act.noHomework({ courseId: h.courseId, date: h.date })
                          toast.show(`Marked ${course?.name ?? 'homework'} from ${fmtDate(h.date)} as nothing assigned.`, { action: { label: 'Undo', onClick: undo } })
                        }}
                      >
                        Nothing assigned
                      </Button>
                    </span>
                    </span>
                  }
                />
              )
            })}
          </List>
        </Card>
      ) : null}
    </section>
  )
}
