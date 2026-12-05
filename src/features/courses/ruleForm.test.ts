import { describe, expect, it } from 'vitest'
import type { PrepRule } from '../../types'
import { MAX_RULES } from './prepRules'
import { WORD_VALUE, buildRule, minutesLabel, ruleLine, saveRule } from './ruleForm'

describe('ruleLine', () => {
  it('reads on one line', () => {
    expect(ruleLine({ id: 'a', type: 'quiz', minutes: 0 })).toBe('Quizzes · No prep')
    expect(ruleLine({ id: 'b', word: 'vocab', minutes: 15 })).toBe('Title has "vocab" · 15m')
    expect(minutesLabel(90)).toBe('1h 30m')
  })
})

describe('buildRule', () => {
  it('builds a type rule', () => {
    expect(buildRule('quiz', '', 0, [], 'x').rule).toEqual({ id: 'x', type: 'quiz', minutes: 0 })
  })
  it('needs a word, trims it and limits its length', () => {
    expect(buildRule(WORD_VALUE, '  ', 15, [], 'x').error).toBeTruthy()
    expect(buildRule(WORD_VALUE, '  vocab   list ', 15, [], 'x').rule).toEqual({ id: 'x', word: 'vocab list', minutes: 15 })
    expect(buildRule(WORD_VALUE, 'a'.repeat(31), 15, [], 'x').error).toBeTruthy()
  })
  it('refuses a 21st rule but allows a replacement', () => {
    const full: PrepRule[] = Array.from({ length: MAX_RULES }, (_, i) => ({ id: String(i), word: `w${i}`, minutes: 10 }))
    expect(buildRule(WORD_VALUE, 'new', 10, full, 'x').error).toBeTruthy()
    expect(buildRule(WORD_VALUE, 'W3', 20, full, 'x').rule).toBeTruthy()
  })
  it('rejects an unknown kind', () => {
    expect(buildRule('nope', '', 10, [], 'x').error).toBeTruthy()
  })
})

describe('saveRule', () => {
  it('replaces the rule for the same type in place', () => {
    const list: PrepRule[] = [{ id: 'a', type: 'quiz', minutes: 45 }, { id: 'b', word: 'vocab', minutes: 15 }]
    const { rules, saved } = saveRule(list, { id: 'n', type: 'quiz', minutes: 0 })
    expect(rules).toEqual([{ id: 'n', type: 'quiz', minutes: 0 }, list[1]])
    expect(saved.id).toBe('n')
  })
})
