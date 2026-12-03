import { CalendarClock, Download } from 'lucide-react'
import { Card, List, ListRow, SectionHeader } from '../../ui'

export function BringInCard() {
  return (
    <Card padding="flush">
      <div className="set-pad">
        <SectionHeader title="Bring in work" />
      </div>
      <List>
        <ListRow href="#/import" leading={<Download aria-hidden="true" />} title="Import from Canvas" subtitle="Assignments from a calendar feed or file" />
        <ListRow href="#/import" leading={<CalendarClock aria-hidden="true" />} title="Busy times from a calendar" subtitle="Study blocks shrink around your events" />
      </List>
    </Card>
  )
}
