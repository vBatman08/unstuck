import { accountsAvailable } from '../../lib/account'
import { dateOf } from '../../engine/time'
import { useNow, useStore } from '../../store'
import { Badge, Chip, Stack, Text, Toggle, THEMES, christmasAvailable } from '../../ui'

export function LookCard() {
  const settings = useStore((s) => s.state.settings)
  const act = useStore((s) => s.act)
  const locked = !settings.supporter
  const showXmas = christmasAvailable(dateOf(useNow())) && settings.theme !== 'high-contrast'
  return (
    <Stack gap={3}>
      {showXmas ? (
        <Toggle
          label="Christmas theme"
          hint="On for everyone until December 31. Your own theme comes back after that."
          checked={settings.christmasOff !== true}
          onChange={(on) => act.updateSettings({ christmasOff: !on })}
        />
      ) : null}
      <fieldset className="set-fieldset">
        <legend>Theme</legend>
        <div className="set-chips">
          {THEMES.map((t) => {
            const needsSupport = t.supporter && locked
            return (
              <Chip
                key={t.id}
                selected={settings.theme === t.id}
                aria-disabled={needsSupport || undefined}
                onClick={() => {
                  if (!needsSupport) act.updateSettings({ theme: t.id })
                }}
              >
                {t.name}
                {needsSupport ? <Badge>Supporter</Badge> : null}
              </Chip>
            )
          })}
        </div>
      </fieldset>
      <Toggle
        label="Check-off sound"
        hint={locked ? 'Supporter only. A soft chime when you check something off.' : 'A soft chime when you check something off.'}
        checked={settings.sounds && settings.supporter}
        disabled={locked}
        onChange={(sounds) => act.updateSettings({ sounds })}
      />
      {locked && accountsAvailable() ? (
        <Text variant="small" muted className="set-lock">
          Supporter theme or sound? They unlock when you become a supporter: <a href="#/setup?s=support">Support this</a>
        </Text>
      ) : null}
    </Stack>
  )
}
