// The end-of-day recap: plain numbers, no cheering. One button.
import { fmtClock, fmtMin } from '../../engine/time'
import { Button, Sheet, Stack, Text } from '../../ui'
import type { Recap } from './recap'
import { nextDayLabel } from './recap'

const items = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`

function list(titles: string[], more = 0): string {
  return titles.join(', ') + (more > 0 ? ` and ${more} more` : '')
}

export function RecapSheet({ open, recap, onClose }: { open: boolean; recap: Recap; onClose: () => void }) {
  const { done, pushed, moved, next } = recap
  return (
    <Sheet open={open} onClose={onClose} title="Today's recap" footer={<Button onClick={onClose}>Close</Button>}>
      <Stack gap={4}>
        {done.count === 0 ? (
          <Text>Nothing was checked off today.</Text>
        ) : (
          <Stack gap={1}>
            <Text strong>
              Finished today: {items(done.count)}
              {done.minutes > 0 ? `, ${fmtMin(done.minutes)}` : ''}.
            </Text>
            <Text variant="small" muted>{list(done.titles, done.more)}.</Text>
          </Stack>
        )}
        {pushed.minutes > 0 ? (
          <Stack gap={1}>
            <Text strong>Pushed to later: {fmtMin(pushed.minutes)}.</Text>
            {pushed.titles.length > 0 ? <Text variant="small" muted>{list(pushed.titles)}.</Text> : null}
          </Stack>
        ) : null}
        {moved > 0 ? <Text strong>Moved to later: {fmtMin(moved)}.</Text> : null}
        {next ? (
          <Stack gap={1}>
            <Text strong>
              {nextDayLabel(next.date, recap.today)}: {fmtMin(next.plannedMin)} planned
              {next.firstStart ? `, first at ${fmtClock(next.firstStart)}` : ''}.
            </Text>
            {next.items.length > 0 ? <Text variant="small" muted>Starting with {list(next.items)}.</Text> : null}
          </Stack>
        ) : (
          <Text>Nothing is planned yet.</Text>
        )}
      </Stack>
    </Sheet>
  )
}
