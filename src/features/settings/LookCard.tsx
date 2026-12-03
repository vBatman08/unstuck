import { useState } from 'react'
import { useStore } from '../../store'
import { Badge, Card, Chip, SectionHeader, Stack, Text, Toggle, THEMES } from '../../ui'

export function LookCard() {
  const settings = useStore((s) => s.state.settings)
  const act = useStore((s) => s.act)
  const [explain, setExplain] = useState(false)
  const locked = !settings.supporter
  return (
    <Card>
      <Stack gap={4}>
        <SectionHeader title="Look" />
        <fieldset className="set-fieldset">
          <legend>Theme</legend>
          <div className="set-chips">
            {THEMES.map((t) => {
              const needsSupport = t.supporter && locked
              return (
                <Chip
                  key={t.id}
                  selected={settings.theme === t.id}
                  onClick={() => {
                    if (needsSupport) setExplain(true)
                    else {
                      setExplain(false)
                      act.updateSettings({ theme: t.id })
                    }
                  }}
                >
                  {t.name}
                  {needsSupport ? <Badge>Supporter</Badge> : null}
                </Chip>
              )
            })}
          </div>
        </fieldset>
        {explain && locked ? (
          <Stack gap={3}>
            <Text variant="small">
              Supporter themes are a thank-you for people who chip in. They only change colours, nothing is locked behind them. If you've supported Unstuck, turn this on:
            </Text>
            <Toggle label="I've supported Unstuck" checked={settings.supporter} onChange={(supporter) => act.updateSettings({ supporter })} />
          </Stack>
        ) : null}
        <Toggle
          label="Check-off sound"
          hint="A soft chime when you check something off. A thank-you for supporters."
          checked={settings.sounds && settings.supporter}
          onChange={(sounds) => {
            if (locked) setExplain(true)
            else act.updateSettings({ sounds })
          }}
        />
      </Stack>
    </Card>
  )
}
