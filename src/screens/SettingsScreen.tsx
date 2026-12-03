// Route /settings.
import { AboutCard } from '../features/settings/AboutCard'
import { BringInCard } from '../features/settings/BringInCard'
import { DataCard } from '../features/settings/DataCard'
import { DueRuleCard } from '../features/settings/DueRuleCard'
import { LookCard } from '../features/settings/LookCard'
import { RemindersCard } from '../features/settings/RemindersCard'
import { SupportCard } from '../features/settings/SupportCard'
import '../features/import/import.css'
import '../features/settings/settings.css'
import { PageHeader, Stack } from '../ui'

export default function SettingsScreen() {
  return (
    <Stack gap={5}>
      <PageHeader title="Settings" />
      <RemindersCard />
      <BringInCard />
      <DueRuleCard />
      <LookCard />
      <SupportCard />
      <DataCard />
      <AboutCard />
    </Stack>
  )
}
