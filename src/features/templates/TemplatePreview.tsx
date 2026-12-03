// Live preview of what a template will create: every piece, the total and the spread in days.
import { fmtMin } from '../../engine/time'
import { Card, Text } from '../../ui'
import type { TemplatePreview as Preview } from './templateLogic'
import './templates.css'

export function TemplatePreviewCard({ preview }: { preview: Preview }) {
  return (
    <Card tone="sunken" aria-label="Preview">
      <Text variant="small" muted strong>
        What this adds
      </Text>
      <ol className="tpl-chunks">
        {preview.chunks.map((c, i) => (
          <li key={i}>
            <span>{c.title}</span>
            <span className="tpl-min">{fmtMin(c.estMin)}</span>
          </li>
        ))}
      </ol>
      <p className="tpl-total" aria-live="polite">
        <strong>{fmtMin(preview.totalMin)} total</strong>
        <span>
          About {preview.days} {preview.days === 1 ? 'day' : 'days'} at {fmtMin(preview.maxPerDayMin)} a day
        </span>
      </p>
    </Card>
  )
}
