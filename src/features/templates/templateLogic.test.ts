import { describe, expect, it } from 'vitest'
import { TEMPLATES } from '../../engine/templates'
import { clampParam, defaultParams, FINALS_TEMPLATE_IDS, previewTemplate, resolveDraft, templateById } from './templateLogic'

describe('templateLogic', () => {
  it('finals templates all exist', () => {
    for (const id of FINALS_TEMPLATE_IDS) expect(templateById(id)).toBeDefined()
  })
  it('fills empty fields from defaults', () => {
    const t = templateById('essay')!
    expect(resolveDraft(t, { pages: undefined, sources: 2 })).toEqual({ pages: t.params[0].default, sources: 2 })
    expect(defaultParams(t)).toEqual({ pages: 5, sources: 4 })
  })
  it('clamps to the param range', () => {
    const p = templateById('essay')!.params[0]
    expect(clampParam(p, 99)).toBe(30)
    expect(clampParam(p, 0)).toBe(1)
  })
  it('previews every template with a total equal to its chunks', () => {
    for (const t of TEMPLATES) {
      const p = previewTemplate(t.id, defaultParams(t), '2026-12-02')!
      expect(p.chunks.length).toBeGreaterThan(0)
      expect(p.totalMin).toBe(p.chunks.reduce((s, c) => s + c.estMin, 0))
      expect(p.days).toBeGreaterThanOrEqual(1)
    }
  })
  it('unknown template gives undefined', () => {
    expect(previewTemplate('nope', {}, '2026-12-02')).toBeUndefined()
  })
})
