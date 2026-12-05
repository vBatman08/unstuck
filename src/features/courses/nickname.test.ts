import { describe, expect, it } from 'vitest'
import type { Course } from '../../types'
import { addImportNames, cleanClassName, namesToShorten, nicknameFor, shortClassName } from './nickname'

const course = (id: string, name: string, importNames?: string[]): Course => ({ id, name, color: 0, dailyHomeworkMin: 0, homeworkDays: [], ...(importNames ? { importNames } : {}) })

describe('cleanClassName', () => {
  it.each([
    ['AP English Language and Composition-131-S1-Kistler', 'AP English Language and Composition'],
    ['AP Calculus AB - 204 - S2 - Nguyen', 'AP Calculus AB'],
    ['AP Environmental Science-112-FY-Lopez', 'AP Environmental Science'],
    ['Honors Chemistry-301-S1-Patel', 'Honors Chemistry'],
    ['Pre-Calculus-221-S2-Smith', 'Pre-Calculus'],
    ['Spanish 3-4 H', 'Spanish 3-4 H'],
    ['ECON 101', 'ECON 101'],
    ['BIO 210', 'BIO 210'],
    ['English 10-145-S1-Brown', 'English 10'],
    ['World History | Period 3 | Garcia', 'World History'],
    ['Algebra 2 (Period 4)', 'Algebra 2'],
    ['Art_Studio_P3_Jones', 'Art Studio'],
    ['Physics-Sem 1-Wu', 'Physics'],
    ['Biology-Q2 2026-Wu', 'Biology'],
    ['Biology-Fall 2025-26-Wu', 'Biology'],
    ['Biology-Section 2-Wu', 'Biology'],
    ['Band', 'Band'],
    ['', ''],
    ['131', '131'],
    ['S1', 'S1'],
    ['  Period 3  ', 'Period 3'],
    ['Fall of Rome Seminar', 'Fall of Rome Seminar'],
    ['Summer Reading', 'Summer Reading'],
    ['Summer Reading-101-Lee', 'Summer Reading'],
    ['AP Physics C: Mechanics-110-S1-Ito', 'AP Physics C: Mechanics'],
    ['AP Human Geography 2025-2026 Q1', 'AP Human Geography'],
    ['AP US History 25-26 Kim', 'AP US History'],
    ['English 10-11', 'English 10-11'],
    ['Spanish 3-4 H', 'Spanish 3-4 H'],
    ['AP Psychology - 1st Period - Ray', 'AP Psychology'],
    ['Chemistry - 3rd Period', 'Chemistry'],
    ['English 11 - 2B - Moss', 'English 11'],
    ['Algebra I - A Day - Block 2', 'Algebra I'],
    ['AP 2-D Art and Design-1-FY-Lo', 'AP 2-D Art and Design'],
    ['BIOL-1406-001', 'BIOL 1406'],
    ['MATH-151-002', 'MATH 151'],
    ['Spanish 1-2', 'Spanish 1-2'],
    ['Spanish 3-4-201-FY-Martinez', 'Spanish 3-4'],
    ['Algebra 2-04-S1-Lee', 'Algebra 2'],
    ['AP Physics 1-2-S1-Kim', 'AP Physics 1'],
  ])('%s -> %s', (raw, want) => expect(cleanClassName(raw)).toBe(want))
})

describe('shortClassName', () => {
  it.each([
    ['AP Human Geography 2025-2026 Q1', 'AP Human Geo'],
    ['AP US History 25-26 Kim', 'APUSH'],
    ['AP Psychology - 1st Period - Ray', 'AP Psych'],
    ['Chemistry - 3rd Period', 'Chem'],
    ['AP English Lang & Comp', 'AP Lang'],
    ['AP Lang & Comp', 'AP Lang'],
    ['AP English Lit & Comp', 'AP Lit'],
    ['AP Lit and Comp', 'AP Lit'],
    ['AP Gov & Politics', 'AP Gov'],
    ['AP Comparative Gov & Politics', 'AP Comp Gov'],
    ['AP CS A', 'AP CSA'],
    ['AP CS Principles', 'AP CSP'],
    ['AP English Language and Composition-131-S1-Kistler', 'AP Lang'],
    ['AP Calculus AB - 204 - S2 - Nguyen', 'Calc AB'],
    ['AP Environmental Science-112-FY-Lopez', 'APES'],
    ['Honors Chemistry-301-S1-Patel', 'Chem H'],
    ['Pre-Calculus-221-S2-Smith', 'Precalc'],
    ['Spanish 3-4 H', 'Spanish 3-4 H'],
    ['ECON 101', 'ECON 101'],
    ['BIO 210', 'BIO 210'],
    ['English 10-145-S1-Brown', 'English 10'],
    ['World History | Period 3 | Garcia', 'World History'],
    ['Algebra 2 (Period 4)', 'Algebra 2'],
    ['Band', 'Band'],
    ['', ''],
    ['131', '131'],
    ['Fall of Rome Seminar', 'Fall of Rome Seminar'],
    ['Journalism Staff-77-S2-Ng', 'Journalism Staff'],
    ['Chemistry H-12-S1-Ng', 'Chem H'],
    ['AP U.S. History-1-S1-Ng', 'APUSH'],
    ['AP Physics C: E&M-1-S1-Ng', 'Physics C E&M'],
    ['AP Physics C: Mechanics-1-S1-Ng', 'Physics C Mech'],
    ['Physical Education-5-S1-Ng', 'PE'],
    ['Environmental Science AP-545-1(A)-S1-Flowers', 'APES'],
    ['Environmental Science AP', 'APES'],
    ['Calculus AB AP', 'Calc AB'],
    ['Basket Weaving AP', 'Basket Weaving AP'],
  ])('%s -> %s', (raw, want) => expect(shortClassName(raw)).toBe(want))
})

describe('nicknameFor', () => {
  it.each([
    ['AP English Literature and Composition', 'AP Lit'],
    ['AP United States History', 'APUSH'],
    ['AP World History: Modern', 'AP World'],
    ['AP European History', 'AP Euro'],
    ['AP United States Government and Politics', 'AP Gov'],
    ['AP Comparative Government and Politics', 'AP Comp Gov'],
    ['AP Human Geography', 'AP Human Geo'],
    ['AP Psychology', 'AP Psych'],
    ['AP Macroeconomics', 'AP Macro'],
    ['AP Microeconomics', 'AP Micro'],
    ['AP Calculus BC', 'Calc BC'],
    ['AP Precalculus', 'AP Precalc'],
    ['AP Statistics', 'AP Stats'],
    ['AP Biology', 'AP Bio'],
    ['AP Chemistry', 'AP Chem'],
    ['AP Physics 1', 'AP Physics 1'],
    ['AP Physics 2: Algebra-Based', 'AP Physics 2'],
    ['AP Computer Science A', 'AP CSA'],
    ['AP Computer Science Principles', 'AP CSP'],
    ['AP Seminar', 'AP Seminar'],
    ['AP Research', 'AP Research'],
    ['AP Art History', 'AP Art History'],
    ['AP Music Theory', 'AP Music Theory'],
    ['AP Spanish Language and Culture', 'AP Spanish'],
    ['AP French Language and Culture', 'AP French'],
    ['AP Spanish Literature and Culture', 'AP Spanish Lit'],
    ['AP African American Studies', 'AP Af Am Studies'],
    ['Calculus', 'Calc'],
    ['Biology', 'Bio'],
    ['Statistics', 'Stats'],
    ['Economics', 'Econ'],
    ['Psychology', 'Psych'],
    ['United States History', 'US History'],
    ['English Language Arts', 'ELA'],
    ['Computer Science', 'CS'],
    ['Biology Honors', 'Bio H'],
    ['Hon Calculus', 'Calc H'],
  ])('%s -> %s', (raw, want) => expect(nicknameFor(raw)).toBe(want))
  it('returns null for classes it does not know, never initials', () => {
    expect(nicknameFor('Journalism Staff')).toBeNull()
    expect(nicknameFor('Band')).toBeNull()
    expect(nicknameFor('')).toBeNull()
  })
})

describe('addImportNames', () => {
  it('de-duplicates and keeps the newest 20', () => {
    expect(addImportNames(['a'], ['a', 'b', ' '])).toEqual(['a', 'b'])
    const many = Array.from({ length: 25 }, (_, i) => `n${i}`)
    const out = addImportNames([], many)
    expect(out).toHaveLength(20)
    expect(out[19]).toBe('n24')
  })
})

describe('namesToShorten', () => {
  const L = 'AP English Language and Composition-131-S1-Kistler'
  it('renames raw Canvas names, keeps the old one in importNames, leaves short names alone', () => {
    const r = namesToShorten([course('a', L), course('b', 'Econ'), course('c', 'AP Lit', ['x'])])
    expect(r).toEqual([{ id: 'a', from: L, to: 'AP Lang', importNames: [L], prevImportNames: undefined }])
  })
  it('keeps earlier importNames', () => {
    expect(namesToShorten([course('a', L, ['old'])])[0].importNames).toEqual(['old', L])
    expect(namesToShorten([course('a', L, ['old'])])[0].prevImportNames).toEqual(['old'])
  })
  it('skips a rename that collides with another class, any case', () => {
    expect(namesToShorten([course('a', L), course('b', 'ap lang')])).toEqual([])
  })
  it('only one of two classes that shorten to the same name is renamed', () => {
    const r = namesToShorten([course('a', L), course('b', 'AP English Language and Composition-132-S1-Park')])
    expect(r.map((x) => x.id)).toEqual(['a'])
  })
  it('renames a long name over 24 characters that has a nickname even when clean', () => {
    const r = namesToShorten([course('a', 'AP English Language and Composition')])
    expect(r.map((x) => x.to)).toEqual(['AP Lang'])
  })
  it('does nothing when no name changes', () => {
    expect(namesToShorten([course('a', 'Band'), course('b', 'Calc')])).toEqual([])
  })
})
