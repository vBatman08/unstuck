// One slim line on the main page when an automatic check found something to review.
// "Review" opens the existing review screen (in Setup > Import); the x hides it until a check finds something different.
import { Info, X } from 'lucide-react'
import { navigate } from '../../lib/router'
import { useStore } from '../../store'
import { Button, IconButton } from '../../ui'
import { bannerText } from './diff'
import { CANVAS_SESSION_ID, useSync } from './syncStore'
import './sync.css'

export function CanvasBanner() {
  const pending = useSync((s) => s.pending)
  const dismissed = useSync((s) => s.dismissedSignature)
  const hasLink = useStore((s) => !!pending && s.state.feeds.some((f) => f.kind === 'canvas' && !!f.url && f.id === pending.feedId))
  const sessionOn = useSync((s) => s.session !== null)
  const ok = !!pending && (pending.feedId === CANVAS_SESSION_ID ? sessionOn : hasLink)
  if (!pending || !ok || pending.signature === dismissed) return null
  const text = bannerText(pending.newCount, pending.changedCount)
  if (!text) return null
  return (
    <section className="sync-banner" aria-label="Canvas">
      <p className="sync-text">
        <Info className="sync-icon" aria-hidden="true" />
        {text}
      </p>
      <div className="sync-actions">
        <Button
          variant="secondary"
          onClick={() => {
            useSync.getState().requestReview()
            navigate('/setup?s=import')
          }}
        >
          Review
        </Button>
        <IconButton aria-label="Dismiss" icon={<X aria-hidden="true" />} onClick={() => useSync.getState().dismiss()} />
      </div>
    </section>
  )
}
