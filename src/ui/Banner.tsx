// Banner: renders one CoachMessage from the engine. Level is shown by icon + word + border style,
// never colour alone (critical = solid heavy border, warn = dashed, ahead/info = thin).
//   <Banner message={msg} onAction={(action) => handleFix(action)} />
// Its FixAction buttons carry action.label; the first is emphasised as the cheapest fix.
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
      {lvl.icon}
      <div className="u-banner-main">
        <span className="u-banner-label">{lvl.label}</span>
        <p className="u-banner-text">{message.text}</p>
        {message.actions.length > 0 ? (
          <div className="u-banner-actions">
            {message.actions.map((a, i) => (
              <Button key={`${a.type}:${i}`} variant={i === 0 ? 'secondary' : 'ghost'} onClick={() => onAction(a)}>
                {a.label}
              </Button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  )
}
