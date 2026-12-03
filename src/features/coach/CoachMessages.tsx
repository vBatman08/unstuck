// Coach messages from the engine, shown with the ui Banner. Fix buttons run through useFixAction.
//   <CoachMessages />   <CoachMessages max={2} />
import { useMessages } from '../../store'
import { Banner, Stack } from '../../ui'
import { useFixAction } from './useFixAction'

export function CoachMessages({ max }: { max?: number }) {
  const messages = useMessages()
  const run = useFixAction()
  const shown = max === undefined ? messages : messages.slice(0, max)
  if (shown.length === 0) return null
  return (
    <Stack gap={3} as="section" aria-label="Coach messages">
      {shown.map((m) => (
        <Banner key={m.id} message={m} onAction={run} />
      ))}
    </Stack>
  )
}

export default CoachMessages
