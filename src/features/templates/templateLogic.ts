// Pure helpers for the template forms: defaults, clamping and the live preview.
import { buildFromTemplate, templateTotalMin, TEMPLATES } from '../../engine/templates'
import type { Template, TemplateParam } from '../../engine/templates'

export type ParamDraft = Record<string, number | string | undefined>
export type ParamValues = Record<string, number | string>

/** Templates offered inside the guided "Finals week" flow. */
export const FINALS_TEMPLATE_IDS = ['math-final', 'exam', 'essay', 'vocab', 'project'] as const

export function templateById(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.id === id)
}

export function defaultParams(t: Template): ParamDraft {
  const out: ParamDraft = {}
  for (const p of t.params) out[p.key] = p.default
  return out
}

/** Empty fields fall back to the default, as the engine does. */
export function resolveDraft(t: Template, draft: ParamDraft): ParamValues {
  const out: ParamValues = {}
  for (const p of t.params) {
    const v = draft[p.key]
    out[p.key] = v === undefined || (typeof v === 'number' && Number.isNaN(v)) ? p.default : v
  }
  return out
}

/** The number the engine will actually use for a numeric param (clamped, whole). */
export function clampParam(p: TemplateParam, v: number): number {
  const lo = p.min ?? -Infinity
  const hi = p.max ?? Infinity
  return Math.min(hi, Math.max(lo, Math.round(v)))
}

export interface TemplatePreview {
  chunks: { title: string; estMin: number }[]
  totalMin: number
  maxPerDayMin: number
  days: number
}

export function previewTemplate(templateId: string, draft: ParamDraft, today: string): TemplatePreview | undefined {
  const t = templateById(templateId)
  if (!t) return undefined
  const params = resolveDraft(t, draft)
  const task = buildFromTemplate(templateId, params, { due: `${today}T23:59`, today })
  const chunks = task.chunks.map((c) => ({ title: c.title, estMin: c.estMin }))
  const totalMin = templateTotalMin(templateId, params)
  const maxPerDayMin = task.maxPerDayMin ?? totalMin
  return { chunks, totalMin, maxPerDayMin, days: Math.max(1, Math.ceil(totalMin / Math.max(1, maxPerDayMin))) }
}
