// Cut-list mode (?cut=1): what could go, biggest time saver first, with the live shortfall on top.
//   <CutList />
import { useMemo } from 'react'
import { CircleCheck, CircleAlert } from 'lucide-react'
import { fmtDue, fmtMin } from '../../engine/time'
import { useSchedule, useStore } from '../../store'
import { Badge, Button, Card, PageHeader, SectionHeader, Stack, Text, useToast } from '../../ui'
import { cutCandidates } from './taskLogic'
import './tasks.css'

export function CutList() {
  const tasks = useStore((s) => s.state.tasks)
  const courses = useStore((s) => s.state.courses)
  const act = useStore((s) => s.act)
  const schedule = useSchedule()
  const toast = useToast()
  const candidates = useMemo(() => cutCandidates(tasks, schedule), [tasks, schedule])
  const alreadyCut = tasks.filter((t) => t.cut)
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
    <Stack gap={5}>
      <PageHeader title="What could go" backTo="/tasks" subtitle="Cutting never deletes. A cut task stays in your list and can be put back." />
      <Card tone={short > 0 ? 'plain' : 'accent'} role="status" aria-live="polite">
        <Text strong className="tk-flag">
          {short > 0 ? <CircleAlert aria-hidden="true" /> : <CircleCheck aria-hidden="true" />}
          {short > 0 ? `You're ${fmtMin(short)} short overall.` : 'Everything fits now.'}
        </Text>
      </Card>

      {candidates.length === 0 ? (
        <Text muted>There is no unfinished work to cut.</Text>
      ) : (
        <Stack gap={3}>
          <SectionHeader title="Unfinished work" subtitle="Largest remaining time first" />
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
                      <Badge course={course.color}>{course.name}</Badge>
                    </span>
                  ) : null}
                </span>
                <Button variant="secondary" aria-label={`Cut ${task.title}`} onClick={() => cut(task.id, task.title, remainingMin)}>
                  Cut
                </Button>
              </div>
            )
          })}
        </Stack>
      )}

      {alreadyCut.length > 0 ? (
        <Stack gap={3}>
          <SectionHeader title="Already cut" />
          {alreadyCut.map((t) => (
            <div className="tk-cut-row" key={t.id}>
              <span className="tk-cut-main">
                <strong>{t.title}</strong>
                <span className="tk-cut-sub">Due {fmtDue(t.due)}</span>
              </span>
              <Button variant="secondary" aria-label={`Put back ${t.title}`} onClick={() => putBack(t.id, t.title)}>
                Put back
              </Button>
            </div>
          ))}
        </Stack>
      ) : null}
    </Stack>
  )
}
