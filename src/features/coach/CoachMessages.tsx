// Coach messages from the engine as one planner-style alert (first message plus its fix buttons).
// When more exist, a quiet "N more" link expands the rest in place. Fix buttons run through useFixAction.
//   <CoachMessages />   <CoachMessages max={2} />
import { useId, useState } from 'react'
import { useMessages } from '../../store'
import { Banner } from '../../ui'
import { splitMessages } from './fixes'
import { useFixAction } from './useFixAction'
import './coach.css'

export function CoachMessages({ max }: { max?: number }) {
  const messages = useMessages()
  const run = useFixAction()
  const [open, setOpen] = useState(false)
  const restId = useId()
  const { first, rest } = splitMessages(messages, max)
  if (!first) return null
  return (
    <section className="coach" aria-label="Coach messages">
      <Banner key={first.id} message={first} onAction={run} />
      {rest.length > 0 ? (
        <>
          <button type="button" className="coach-more" aria-expanded={open} aria-controls={restId} onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide the rest' : `${rest.length} more`}
          </button>
          <div id={restId} className="coach-rest" hidden={!open}>
            {open ? rest.map((m) => <Banner key={m.id} message={m} onAction={run} />) : null}
          </div>
        </>
      ) : null}
    </section>
  )
}

export default CoachMessages
