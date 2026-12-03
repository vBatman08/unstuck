// Form fields for a template's TemplateParam list.
//   <ParamFields template={t} draft={draft} onChange={(key, value) => ...} />
import type { Template } from '../../engine/templates'
import { NumberInput, Select, Stack } from '../../ui'
import { clampParam } from './templateLogic'
import type { ParamDraft } from './templateLogic'

export function ParamFields({ template, draft, onChange }: { template: Template; draft: ParamDraft; onChange: (key: string, value: number | string | undefined) => void }) {
  return (
    <Stack gap={4}>
      {template.params.map((p) => {
        if (p.type === 'select') {
          return (
            <Select
              key={p.key}
              label={p.label}
              hint={p.help}
              value={String(draft[p.key] ?? p.default)}
              onChange={(v) => onChange(p.key, v)}
              options={p.options ?? []}
            />
          )
        }
        const v = draft[p.key]
        const used = typeof v === 'number' ? clampParam(p, v) : undefined
        const outOfRange = typeof v === 'number' && used !== v
        const range = p.min !== undefined && p.max !== undefined ? `Between ${p.min} and ${p.max}.` : undefined
        return (
          <NumberInput
            key={p.key}
            label={p.label}
            hint={[p.help, range].filter(Boolean).join(' ') || undefined}
            value={typeof v === 'number' ? v : undefined}
            onChange={(n) => onChange(p.key, n)}
            min={p.min}
            max={p.max}
            step={p.step}
            suffix={p.unit}
            error={outOfRange ? `This counts as ${used}${p.unit ? ` ${p.unit}` : ''}.` : undefined}
          />
        )
      })}
    </Stack>
  )
}
