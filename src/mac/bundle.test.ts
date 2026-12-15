// Builds the bundle with the vite API into a temp folder and runs every function in a bare vm
// context: only the standard JS globals, no crypto, URL, setTimeout or console.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { fixture, NOW, TODAY } from './fixtures'

const root = fileURLToPath(new URL('../../', import.meta.url))
let dir = ''
let code = ''

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'unstuck-mac-'))
  await build({ configFile: join(root, 'vite.mac.config.ts'), logLevel: 'silent', build: { outDir: dir, emptyOutDir: true } })
  code = readFileSync(join(dir, 'unstuck-core.js'), 'utf8')
}, 120_000)

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('the built script', () => {
  it('is self-contained', () => {
    expect(code).not.toMatch(/^\s*(import|export)\s/m)
    expect(code).not.toMatch(/\brequire\s*\(/)
    expect(code).not.toMatch(/\bprocess\b/)
    expect(code).not.toMatch(/import\.meta/)
    expect(code).not.toMatch(/\bimport\s*\(/)
    expect(code).not.toMatch(/sourceMappingURL/)
  })

  it('runs every function with only the standard globals', () => {
    const ctx = vm.createContext({})
    vm.runInContext(code, ctx)
    expect(vm.runInContext('typeof crypto + typeof URL + typeof setTimeout', ctx)).toBe('undefinedundefinedundefined')
    expect(vm.runInContext('typeof UnstuckCore', ctx)).toBe('object')
    const core = vm.runInContext('UnstuckCore', ctx) as Record<string, (...a: unknown[]) => string>
    expect(Object.keys(core).sort()).toEqual(['checkOff', 'finish', 'merge', 'normalize', 'notFinished', 'payload', 'resolve', 'same', 'undo', 'view'])
    const call = (name: string, ...a: unknown[]) => JSON.parse(core[name](...a)) as Record<string, any>

    const state = JSON.stringify(call('normalize', JSON.stringify(fixture())).state)
    const v = call('view', state, NOW)
    expect(v.date).toBe(TODAY)
    const chunk = v.entries.find((e: any) => e.type === 'piece' && e.piece.target.kind === 'chunk').piece
    const target = JSON.stringify(chunk.target)
    expect(call('resolve', state, NOW, target).piece.key).toBe(chunk.key)
    const group = v.entries.find((e: any) => e.type === 'group')
    const co = call('checkOff', state, NOW, JSON.stringify([chunk.key, group.key]))
    expect(co.message).toBeTruthy()
    expect(JSON.parse(core.undo(JSON.stringify(co.state), co.undo)).state).toEqual(JSON.parse(state))
    expect(call('finish', state, NOW, target, 20).state.tasks[0].chunks[0].done).toBe(true)
    const nf = call('notFinished', state, NOW, target, 30, 10)
    expect(nf.loggedMin).toBe(30)
    expect(call('payload', state).state.schemaVersion).toBe(1)
    expect(call('same', state, state)).toEqual({ same: true })
    expect(call('merge', 'null', state, JSON.stringify(nf.state)).state.workLog).toHaveLength(1)
    expect(call('view', 'junk', NOW)).toHaveProperty('error')
  })
})
