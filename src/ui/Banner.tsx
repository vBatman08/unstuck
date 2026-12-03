// Banner: the planner's .alert. Renders one CoachMessage from the engine: tinted background, a small
// inline level word + icon (so colour is never the only signal), the text, and the FixAction buttons
// inline at the right as tiny buttons (they wrap under the text on narrow screens).
//   <Banner message={msg} onAction={(action) => handleFix(action)} />
// The first FixAction is emphasised as the cheapest fix.
import type { ReactNode } from 'react'
import { CircleAlert, Info, TrendingUp, TriangleAlert } from 'lucide-react'
import type { CoachMessage, FixAction } from '../types'
import { Button } from './Button'
import { cx } from './cx'

export interface BannerProps {
  message: CoachMessage
  onAction: (action: FixAction) => void
}

const LEVELS: Record<CoachMessage['level'], { label: string; icon: ReactNode }> = {
  critical: { label: 'Needs action', icon: <CircleAlert className="u-banner-icon" aria-hidden="true" /> },
  warn: { label: 'Heads up', icon: <TriangleAlert className="u-banner-icon" aria-hidden="true" /> },
  ahead: { label: 'Ahead', icon: <TrendingUp className="u-banner-icon" aria-hidden="true" /> },
  info: { label: 'Note', icon: <Info className="u-banner-icon" aria-hidden="true" /> },
}

export function Banner({ message, onAction }: BannerProps) {
  const lvl = LEVELS[message.level]
  return (
    <section className={cx('u-banner', `u-banner--${message.level}`)} role={message.level === 'critical' ? 'alert' : undefined}>
      <p className="u-banner-text">
        <span className="u-banner-label">
          {lvl.icon}
          {lvl.label}
        </span>
        <span className="u-sr-only">: </span>
        {message.text}
      </p>
      {message.actions.length > 0 ? (
        <div className="u-banner-actions">
          {message.actions.map((a, i) => (
            <Button key={`${a.type}:${i}`} size="tiny" variant={i === 0 ? 'secondary' : 'ghost'} onClick={() => onAction(a)}>
              {a.label}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  )
}
