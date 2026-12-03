// Route /import: Canvas assignments, then busy times from a calendar.
import { BusyImport } from '../features/import/BusyImport'
import { CanvasImport } from '../features/import/CanvasImport'
import '../features/import/import.css'
import { Divider, PageHeader, Stack } from '../ui'

export default function ImportScreen() {
  return (
    <Stack gap={6}>
      <PageHeader title="Import" subtitle="Bring in assignments and busy times." backTo="/settings" />
      <CanvasImport />
      <Divider />
      <BusyImport />
    </Stack>
  )
}
