// List of templates. "Finals week" is first and opens the guided flow.
//   <TemplatePicker onPick={(id) => ...} />   id is a template id or 'finals-week'
import { CalendarCheck, ChevronRight } from 'lucide-react'
import { TEMPLATES } from '../../engine/templates'
import { Badge, Card, List, ListRow } from '../../ui'
import { KIND_LABEL } from '../tasks/taskLogic'

export const FINALS_WEEK_ID = 'finals-week'

export function TemplatePicker({ onPick }: { onPick: (id: string) => void }) {
  return (
    <Card padding="flush">
      <List label="Templates">
        <ListRow
          leading={<CalendarCheck aria-hidden="true" />}
          title="Finals week"
          subtitle="Add all your exams one after another and plan them together."
          trailing={<ChevronRight aria-hidden="true" />}
          onClick={() => onPick(FINALS_WEEK_ID)}
        />
        {TEMPLATES.map((t) => (
          <ListRow
            key={t.id}
            title={t.name}
            subtitle={t.description}
            trailing={
              <>
                <Badge>{KIND_LABEL[t.kind]}</Badge>
                <ChevronRight aria-hidden="true" />
              </>
            }
            onClick={() => onPick(t.id)}
          />
        ))}
      </List>
    </Card>
  )
}
