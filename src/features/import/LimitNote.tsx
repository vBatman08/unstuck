// The one plain inline line shown when the daily limit for checks from a link is used up. Never a dialog.
import { limitMessage, nextUtcMidnightClock, type LimitScope } from '../../lib/fetchFeed'
import { accountsAvailable } from '../../lib/account'

export function LimitNote({ scope }: { scope: LimitScope }) {
  const text = limitMessage(scope === 'account' ? 100 : 3, scope, nextUtcMidnightClock())
  return (
    <p className="imp-note" role="status">
      {text}
      {scope !== 'account' && accountsAvailable() ? (
        <>
          {' '}
          <a href="#/setup?s=support">Supporters</a> get automatic checks.
        </>
      ) : null}
    </p>
  )
}
