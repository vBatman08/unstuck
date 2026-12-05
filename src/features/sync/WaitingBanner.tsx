// One quiet line on the main page when Canvas assignments are waiting to be gone through. Only when no Canvas banner is showing.
import { Info } from 'lucide-react'
import { navigate } from '../../lib/router'
import { Button } from '../../ui'
import { useWaiting } from '../import/inbox'
import { useCanvasBannerText } from './CanvasBanner'
import { useSync } from './syncStore'
import './sync.css'

/** "3 Canvas assignments are waiting. Nothing is scheduled until you go through them." */
function waitingText(n: number): string {
  return `${n} Canvas ${n === 1 ? 'assignment is' : 'assignments are'} waiting. Nothing is scheduled until you go through ${n === 1 ? 'it' : 'them'}.`
}

export function WaitingBanner() {
  const n = useWaiting().length
  const canvasShowing = useCanvasBannerText() !== null
  if (n === 0 || canvasShowing) return null
  return (
    <section className="sync-banner" aria-label="Waiting from Canvas">
      <p className="sync-text">
        <Info className="sync-icon" aria-hidden="true" />
        {waitingText(n)}
      </p>
      <div className="sync-actions">
        <Button
          variant="secondary"
          onClick={() => {
            useSync.getState().requestWalk()
            navigate('/setup?s=import')
          }}
        >
          Go through them
        </Button>
      </div>
    </section>
  )
}
