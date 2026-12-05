// Cut-list mode (?cut=1): what could go, biggest time saver first, with the live shortfall on top.
//   <CutList />
import { useMemo } from 'react'
import { CircleCheck, CircleAlert } from 'lucide-react'
import { fmtDue, fmtMin } from '../../engine/time'
import { useSchedule, useStore } from '../../store'
import { Button, Stack, Tag, Text, useToast } from '../../ui'
import { navigate } from '../../lib/router'
import { cutCandidates } from './taskLogic'
import './tasks.css'

export function CutList() {
  const tasks = useStore((s) => s.state.tasks)
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const schedule = useSchedule()
  const toast = useToast()
  const candidates = useMemo(() => cutCandidates(tasks, schedule), [tasks, schedule])
  const alreadyCut = tasks.filter((t) => t.cut && !t.noPrep)
  const short = schedule.totalShortfallMin

  const cut = (id: string, title: string, remainingMin: number) => {
    act.setTaskCut({ id, cut: true })
    toast.show(`Cut ${title}. That frees up to ${fmtMin(remainingMin)}.`, { action: { label: 'Undo', onClick: () => act.setTaskCut({ id, cut: false }) } })
  }
  const putBack = (id: string, title: string) => {
    act.setTaskCut({ id, cut: false })
    toast.show(`Put ${title} back`, { action: { label: 'Undo', onClick: () => act.setTaskCut({ id, cut: true }) } })
  }

  return (
    <Stack gap={4}>
      <div className="tk-top">
        <Button variant="secondary" size="tiny" onClick={() => navigate('/tasks')}>
          Back to tasks
        </Button>
        <h2 className="tk-h">What could go</h2>
      </div>
      <Text variant="small" muted>
        Cutting never deletes. A cut task stays in your list and can be put back.
      </Text>
      <div className={`tk-status${short > 0 ? ' tk-status--short' : ''}`} role="status" aria-live="polite">
        <Text strong className="tk-flag">
          {short > 0 ? <CircleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
          {short > 0 ? `You're ${fmtMin(short)} short overall.` : 'Everything fits now.'}
        </Text>
      </div>

      {candidates.length === 0 ? (
        <Text muted>There is no unfinished work to cut.</Text>
      ) : (
        <Stack gap={3}>
          <h3 className="tk-sec">Unfinished work <span className="tk-muted">Largest remaining time first</span></h3>
          {candidates.map(({ task, remainingMin }) => {
            const course = courses.find((c) => c.id === task.courseId)
            return (
              <div className="tk-cut-row" key={task.id}>
                <span className="tk-cut-main">
                  <strong>{task.title}</strong>
                  <span className="tk-cut-sub">
                    {fmtMin(remainingMin)} left · due {fmtDue(task.due)}
                  </span>
                  {course ? (
                    <span>
                      <Tag color={course.color}>{course.name}</Tag>
                    </span>
                  ) : null}
                </span>
                <Button variant="secondary" size="tiny" aria-label={`Cut ${task.title}`} onClick={() => cut(task.id, task.title, remainingMin)}>
                  Cut
                </Button>
              </div>
            )
          })}
        </Stack>
      )}

      {alreadyCut.length > 0 ? (
        <Stack gap={3}>
          <h3 className="tk-sec">Already cut</h3>
          {alreadyCut.map((t) => (
            <div className="tk-cut-row" key={t.id}>
              <span className="tk-cut-main">
                <strong>{t.title}</strong>
                <span className="tk-cut-sub">Due {fmtDue(t.due)}</span>
              </span>
              <Button variant="secondary" size="tiny" aria-label={`Put back ${t.title}`} onClick={() => putBack(t.id, t.title)}>
                Put back
              </Button>
            </div>
          ))}
        </Stack>
      ) : null}
    </Stack>
  )
}
