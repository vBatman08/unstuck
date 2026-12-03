import { clockToMin, fmtClock, minToClock } from '../../engine/time'
import { useStore } from '../../store'
import { Card, SectionHeader, Stack, Text, TimeInput, Toggle } from '../../ui'

export function DueRuleCard() {
  const rule = useStore((s) => s.state.settings.earlyDueRule)
  const act = useStore((s) => s.act)
  const cut = clockToMin(rule.cutoff)
  const sample = cut > 0 ? minToClock(Math.max(0, cut - 60)) : undefined
  return (
    <Card>
      <Stack gap={4}>
        <SectionHeader title="Due-date rule" />
        <Toggle
          label="Early-morning deadlines count as the evening before"
          checked={rule.enabled}
          onChange={(enabled) => act.updateSettings({ earlyDueRule: { enabled } })}
        />
        <div className="set-two">
          <TimeInput label="Due before" value={rule.cutoff} onChange={(cutoff) => cutoff && act.updateSettings({ earlyDueRule: { cutoff } })} />
          <TimeInput label="Moves to the day before at" value={rule.moveTo} onChange={(moveTo) => moveTo && act.updateSettings({ earlyDueRule: { moveTo } })} />
        </div>
        <Text variant="small" muted>
          {rule.enabled
            ? sample
              ? `Example: something due Friday at ${fmtClock(sample)} is planned as due Thursday at ${fmtClock(rule.moveTo)}. Due at ${fmtClock(rule.cutoff)} or later stays as it is.`
              : 'With a cutoff of 12:00am nothing moves.'
            : 'Off. Imports keep each due time exactly as the calendar gives it.'}{' '}
          This applies to new imports; you can change it for each import too.
        </Text>
      </Stack>
    </Card>
  )
}
