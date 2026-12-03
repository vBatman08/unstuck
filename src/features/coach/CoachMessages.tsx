// Coach messages from the engine, shown with the ui Banner. Only the first shows by default; the
// rest sit behind a quiet disclosure. Fix buttons run through useFixAction.
//   <CoachMessages />   <CoachMessages max={2} />
import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useMessages } from '../../store'
import { Banner, Stack } from '../../ui'
import { moreMessagesLabel, splitMessages } from './fixes'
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
    <Stack gap={3} as="section" aria-label="Coach messages">
      <Banner key={first.id} message={first} onAction={run} />
      {rest.length > 0 ? (
        <>
          <button type="button" className="coach-more" aria-expanded={open} aria-controls={restId} onClick={() => setOpen((o) => !o)}>
            <ChevronDown aria-hidden="true" className={open ? 'coach-more-icon coach-more-icon--open' : 'coach-more-icon'} />
            {open ? 'Hide the rest' : moreMessagesLabel(rest.length)}
          </button>
          <div id={restId} hidden={!open}>
            {open ? (
              <Stack gap={3}>
                {rest.map((m) => (
                  <Banner key={m.id} message={m} onAction={run} />
                ))}
              </Stack>
            ) : null}
          </div>
        </>
      ) : null}
    </Stack>
  )
}

export default CoachMessages
