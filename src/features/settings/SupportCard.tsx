// "Support this" card. Honour-system toggle; never a pop-up.
import { ExternalLink } from 'lucide-react'
import { SUPPORT_URL } from '../../config'
import { THEMES } from '../../ui'
import { useStore } from '../../store'
import { Badge, Card, SectionHeader, Stack, Text, Toggle } from '../../ui'

export function SupportCard() {
  const supporter = useStore((s) => s.state.settings.supporter)
  const theme = useStore((s) => s.state.settings.theme)
  const act = useStore((s) => s.act)
  return (
    <Card>
      <Stack gap={4}>
        <SectionHeader title="Support this" action={supporter ? <Badge>Supporter</Badge> : undefined} />
        <Text>Unstuck is free forever, with no ads and nothing locked. Donations cover hosting.</Text>
        {SUPPORT_URL ? (
          <div>
            <a className="u-btn u-btn--secondary" href={SUPPORT_URL} target="_blank" rel="noopener">
              Donate
              <ExternalLink aria-hidden="true" />
              <span className="u-sr-only"> (opens in a new tab)</span>
            </a>
          </div>
        ) : (
          <Text variant="small" muted>
            A donation link will be here once the project is hosted.
          </Text>
        )}
        <Toggle
          label="I've supported Unstuck"
          hint="Honour system. Turns on the thank-you themes and the check-off sound."
          checked={supporter}
          onChange={(on) => {
            const lockedTheme = THEMES.find((t) => t.id === theme)?.supporter
            act.updateSettings(on ? { supporter: true } : { supporter: false, sounds: false, ...(lockedTheme ? { theme: 'auto' } : {}) })
          }}
        />
      </Stack>
    </Card>
  )
}
