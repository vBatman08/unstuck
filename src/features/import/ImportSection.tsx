// The Import section of Setup: Canvas assignments, then busy times. Short on purpose.
// "Nothing leaves your device." appears once, at the top, when there is no relay; with a relay the one relay sentence is shown instead.
import { Suspense, lazy } from 'react'
import { relayAvailable } from '../../lib/fetchFeed'
import { Stack, Text } from '../../ui'
import { BusyImport } from './BusyImport'
import { CanvasImport } from './CanvasImport'
import './import.css'

// Same value as IS_EXTENSION in src/ext/env.ts, written inline so the bundler can drop extension-only code from the website build.
const IS_EXTENSION = import.meta.env.VITE_TARGET === 'extension'

const RELAY_LINE =
  'A calendar link is kept on this device. Fetching it passes through our relay, which does not store or log it. Uploading a file instead involves no server.'

// Extension only: the "Canvas, signed in" card. Lazy, so the website bundle never contains it.
const SessionCard = IS_EXTENSION ? lazy(() => import('../../ext/canvas/CanvasSessionCard').then((m) => ({ default: m.CanvasSessionCard }))) : null

const SESSION_LINE = "Signed-in Canvas sync goes straight from your school's Canvas to this browser."

export function ImportSection() {
  return (
    <Stack gap={4}>
      <Text variant="small" muted>
        {relayAvailable() ? RELAY_LINE : 'Nothing leaves your device.'}
        {IS_EXTENSION ? ` ${SESSION_LINE}` : ''}
      </Text>
      <CanvasImport
        top={
          SessionCard
            ? (api) => (
                <>
                  <Suspense fallback={null}>
                    <SessionCard onCandidates={api.openSessionCandidates} />
                  </Suspense>
                  <div className="imp-sep" role="separator" />
                </>
              )
            : undefined
        }
      />
      <div className="imp-sep" role="separator" />
      <BusyImport />
    </Stack>
  )
}
