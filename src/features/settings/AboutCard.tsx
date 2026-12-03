import { APP_NAME } from '../../config'
import { Card, List, ListRow, SectionHeader, Stack, Text } from '../../ui'

export const APP_VERSION = '0.1'

export function AboutCard() {
  return (
    <Card>
      <Stack gap={4}>
        <SectionHeader title="About" />
        <Text>
          {APP_NAME} has no AI in it. Every plan comes from fixed rules, so the same classes, tasks and study times always give the same plan.
        </Text>
        <List>
          <ListRow href="#/privacy" title="Privacy" subtitle="What is stored and what is not" />
        </List>
        <Text variant="small" muted>
          Version {APP_VERSION}
        </Text>
      </Stack>
    </Card>
  )
}
