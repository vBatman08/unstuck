// The Import section of Setup: Canvas assignments, then busy times. Short on purpose.
// "Nothing leaves your device." appears once, at the top, when there is no relay; with a relay the one relay sentence is shown instead.
import { relayAvailable } from '../../lib/fetchFeed'
import { Stack, Text } from '../../ui'
import { BusyImport } from './BusyImport'
import { CanvasImport } from './CanvasImport'
import './import.css'

const RELAY_LINE =
  'A calendar link is kept on this device. Fetching it passes through our relay, which does not store or log it. Uploading a file instead involves no server.'

export function ImportSection() {
  return (
    <Stack gap={4}>
      <Text variant="small" muted>
        {relayAvailable() ? RELAY_LINE : 'Nothing leaves your device.'}
      </Text>
      <CanvasImport />
      <div className="imp-sep" role="separator" />
      <BusyImport />
    </Stack>
  )
}
