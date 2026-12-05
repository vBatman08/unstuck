// Short class names. Pure: no React, no clock, no storage.
//   cleanClassName('AP English Language and Composition-131-S1-Kistler') -> 'AP English Language and Composition'
//   shortClassName('AP English Language and Composition-131-S1-Kistler') -> 'AP Lang'
import type { Course } from '../../types'

// ---------- cleaning ----------

/** Separators between the parts of a Canvas name. Hyphens inside the real name survive (see below). */
const SPLIT = /(\s*[-–—_]\s*|\s+\|\s+|\s*\|\s*|\s+:\s+)/

const YEAR = '(?:20\\d\\d|\\d\\d)'
const TERM = '(?:s[12]|sem(?:ester)?\\s*[1-4]|q[1-4]|t[1-3]|fy|yr|fall|spring|summer|winter)'

/** A part that is only a section number, period code or term (optionally with a year). */
const CODE_PATTERNS: RegExp[] = [
  /^\d+$/,
  /^\d+(?:st|nd|rd|th)\s+(?:period|per|hour|hr|block)$/i,
  /^(?:block|blk|hour|hr)\.?\s*\d+[a-z]?$/i,
  /^\d{1,2}[a-z]$/i,
  /^[a-h]\s+day$/i,
  /^(?:p|per|period|sec|section)\.?\s*\d+[a-z]?$/i,
  new RegExp(`^(?:${YEAR}\\s+)?${TERM}(?:\\s+${YEAR})?$`, 'i'),
]

export function isCodePart(part: string): boolean {
  const p = part.trim()
  return CODE_PATTERNS.some((re) => re.test(p))
}

const squeeze = (s: string) => s.replace(/\s+/g, ' ').trim()
const dropTrailingParens = (s: string) => s.replace(/\s*\([^)]*\)\s*$/, '')

/** 'Spanish 1' + '-' + '2': a year-long course number written with a bare hyphen stays whole. */
function keepsRange(out: string, sep: string, part: string): boolean {
  if (sep !== '-' || !/^\d+$/.test(part) || out.startsWith('AP ')) return false
  const m = /(?:^|\D)(\d{1,2})$/.exec(out)
  return m !== null && part === String(Number(m[1]) + 1)
}

/** Removes section numbers, term codes and the teacher. The real name is at the start. */
export function cleanClassName(raw: string): string {
  const input = raw.trim()
  const dated = dropTrailingParens(input)
    .replace(/(^|\s)(20\d\d)\s*[-–/]\s*(20\d\d|\d\d)(?=\s|$)/g, ' - FY - ')
    .replace(/(^|\s)(\d\d)\s*[-–/]\s*(\d\d)(?=\s|$)/g, (m, _s: string, a: string, b: string) =>
      Number(a) >= 20 && Number(b) === Number(a) + 1 ? ' - FY - ' : m,
    )
  const tokens = dated.split(SPLIT) // part, separator, part, ...
  // College codes written with hyphens: BIOL-1406-001 -> "BIOL 1406", then 001 ends the name.
  if (tokens.length >= 3 && /^[A-Z]{2,5}$/.test(tokens[0]) && tokens[1] === '-' && /^\d{3,4}[A-Z]?$/.test(tokens[2])) {
    tokens.splice(0, 3, `${tokens[0]} ${tokens[2]}`)
  }
  let out = ''
  for (let i = 0; i < tokens.length; i += 2) {
    if (i > 0 && keepsRange(out, tokens[i - 1], tokens[i])) {
      out += tokens[i - 1] + tokens[i]
      continue
    }
    if (isCodePart(tokens[i])) break
    out += (i > 0 ? tokens[i - 1].replace('_', ' ') : '') + tokens[i]
  }
  const cleaned = squeeze(dropTrailingParens(out))
  return cleaned.length < 2 ? input : cleaned
}

// ---------- nicknames ----------

/** Pattern (on the plain lowercase form of the name) -> nickname. Most specific first. */
type Entry = readonly [RegExp, string]

const AP_LANGUAGES = ['Spanish', 'French', 'German', 'Italian', 'Chinese', 'Japanese', 'Latin']

export const NICKNAMES: readonly Entry[] = [
  // AP English
  [/^ap (english )?lang(uage)?( and comp(osition)?)?$/, 'AP Lang'],
  [/^ap (english )?lit(erature)?( and comp(osition)?)?$/, 'AP Lit'],
  // AP history and social studies
  [/^ap (united states|us) history$|^ap us hist$|^apush$/, 'APUSH'],
  [/^ap world history( modern)?$|^ap world hist$/, 'AP World'],
  [/^ap european history$|^ap euro(pean)? hist$/, 'AP Euro'],
  [/^ap comp(arative)? gov(ernment|t)?( and politics)?$/, 'AP Comp Gov'],
  [/^ap ((united states|us) )?gov(ernment|t)?( and politics)?$/, 'AP Gov'],
  [/^ap human geography$/, 'AP Human Geo'],
  [/^ap psychology$/, 'AP Psych'],
  [/^ap macroeconomics$/, 'AP Macro'],
  [/^ap microeconomics$/, 'AP Micro'],
  [/^ap african american studies$/, 'AP Af Am Studies'],
  // AP science
  [/^ap environmental science$|^ap enviro(nmental)? sci$|^apes$/, 'APES'],
  [/^ap biology$/, 'AP Bio'],
  [/^ap chemistry$/, 'AP Chem'],
  [/^ap physics 1( algebra based)?$/, 'AP Physics 1'],
  [/^ap physics 2( algebra based)?$/, 'AP Physics 2'],
  [/^ap physics c mechanics$|^ap physics c mech$/, 'Physics C Mech'],
  [/^ap physics c (electricity and magnetism|e and m|e m|em)$/, 'Physics C E&M'],
  // AP math and computing
  [/^ap calculus ab$|^ap calc ab$/, 'Calc AB'],
  [/^ap calculus bc$|^ap calc bc$/, 'Calc BC'],
  [/^ap precalculus$|^ap pre calculus$/, 'AP Precalc'],
  [/^ap statistics$/, 'AP Stats'],
  [/^ap computer science a$|^ap comp sci a$|^ap csa$|^ap cs a$/, 'AP CSA'],
  [/^ap computer science principles$|^ap comp sci principles$|^ap csp$|^ap cs principles$/, 'AP CSP'],
  // AP capstone, arts
  [/^ap seminar$/, 'AP Seminar'],
  [/^ap research$/, 'AP Research'],
  [/^ap art history$/, 'AP Art History'],
  [/^ap music theory$/, 'AP Music Theory'],
  [/^ap 2 ?d( art( and design)?)?$/, 'AP 2D Art'],
  [/^ap 3 ?d( art( and design)?)?$/, 'AP 3D Art'],
  [/^ap drawing$/, 'AP Drawing'],
  // AP languages: literature first, then the language courses
  [/^ap spanish literature( and culture)?$/, 'AP Spanish Lit'],
  ...AP_LANGUAGES.map((l): Entry => [new RegExp(`^ap ${l.toLowerCase()}( language( and culture)?)?$`), `AP ${l}`]),
  // Plain classes
  [/^calculus$/, 'Calc'],
  [/^pre ?calculus$/, 'Precalc'],
  [/^biology$/, 'Bio'],
  [/^chemistry$/, 'Chem'],
  [/^statistics$/, 'Stats'],
  [/^economics$/, 'Econ'],
  [/^psychology$/, 'Psych'],
  [/^physical education$/, 'PE'],
  [/^united states history$/, 'US History'],
  [/^english language arts$/, 'ELA'],
  [/^computer science$/, 'CS'],
]

/** Lowercase letters and digits only, single spaces: "AP Physics C: E&M" -> "ap physics c e and m". */
function plain(s: string): string {
  return s
    .toLowerCase()
    .replace(/\bu\.s\.?/g, 'us')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** A leading or trailing Honors / Hon / H word, taken off. */
function splitHonors(p: string): { base: string; honors: boolean } {
  const base = p.replace(/^(?:honors|hon|h)\s+/, '').replace(/\s+(?:honors|hon|h)$/, '')
  return { base, honors: base !== p }
}

/** A short nickname for a cleaned class name, or null when it is not a class we know. Never guesses from initials. */
export function nicknameFor(clean: string): string | null {
  const { base, honors } = splitHonors(plain(clean))
  const hit = NICKNAMES.find(([re]) => re.test(base))
  if (!hit) return null
  return honors ? `${hit[1]} H` : hit[1]
}

export function shortClassName(raw: string): string {
  const clean = cleanClassName(raw)
  const direct = nicknameFor(clean)
  if (direct) return direct
  // "Environmental Science AP" -> try "AP Environmental Science"
  const m = /^(.*\S)\s+AP$/i.exec(clean)
  if (m) return nicknameFor(`AP ${m[1]}`) ?? clean
  return clean
}

// ---------- "Shorten long names" in Setup > Classes ----------

/** The name looks like a raw Canvas name that is worth shortening. */
export function looksLong(name: string): boolean {
  return cleanClassName(name) !== name || (name.length > 24 && shortClassName(name) !== name)
}

export interface ShortenChange {
  id: string
  from: string
  to: string
  /** importNames after the rename: the old name is kept so the next import still finds this class. */
  importNames: string[]
  /** importNames before it, for Undo. */
  prevImportNames: string[] | undefined
}

export const MAX_IMPORT_NAMES = 20

/** Adds names to a list, de-duplicated, keeping at most the newest 20. */
export function addImportNames(list: readonly string[] | undefined, add: readonly string[]): string[] {
  const out = [...(list ?? [])]
  for (const n of add) if (n.trim() && !out.includes(n)) out.push(n)
  return out.slice(-MAX_IMPORT_NAMES)
}

/** Which classes "Shorten long names" would rename. A rename that would collide with another class's name is skipped. */
export function namesToShorten(courses: readonly Course[]): ShortenChange[] {
  const names = new Map(courses.map((c) => [c.id, c.name]))
  const changes: ShortenChange[] = []
  for (const c of courses) {
    if (!looksLong(c.name)) continue
    const to = shortClassName(c.name)
    if (!to || to === c.name) continue
    const key = to.toLowerCase()
    const clash = [...names].some(([id, n]) => id !== c.id && n.toLowerCase() === key)
    if (clash) continue
    names.set(c.id, to)
    changes.push({ id: c.id, from: c.name, to, importNames: addImportNames(c.importNames, [c.name]), prevImportNames: c.importNames })
  }
  return changes
}
