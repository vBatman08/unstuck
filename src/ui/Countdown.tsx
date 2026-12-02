// Countdown: small pill showing time to a deadline ("in 3d 4h", "in 12m", "overdue").
//   <Countdown minutes={status.minutesToDue} />
// Under 24h it gets the warm "soon" style and a clock icon; overdue gets a heavier border and an alert
// icon, so urgency is not shown by colour alone.
import { Clock, TriangleAlert } from 'lucide-react'
import { fmtCountdown } from '../engine/time'
import { cx } from './cx'

export function Countdown({ minutes }: { minutes: number }) {
  const overdue = minutes <= 0
  const soon = !overdue && minutes < 24 * 60
  return (
    <span className={cx('u-pill', soon && 'u-pill--soon', overdue && 'u-pill--overdue')}>
      {overdue ? <TriangleAlert aria-hidden="true" /> : <Clock aria-hidden="true" />}
      {fmtCountdown(minutes)}
    </span>
  )
}
