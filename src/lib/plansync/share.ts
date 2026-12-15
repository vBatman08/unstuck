// Reuse the objects of the plan that did not change, so applying a merged plan does not re-render everything.
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** `next` with every part that is deeply equal to the same part of `prev` replaced by `prev`'s own object. */
export function shareStructure<T>(prev: T, next: T): T {
  if (prev === next) return prev
  if (Array.isArray(prev) && Array.isArray(next)) {
    const out = next.map((n, i) => (i < prev.length ? shareStructure(prev[i], n) : n))
    return (out.length === prev.length && out.every((o, i) => o === prev[i]) ? prev : out) as T
  }
  if (isObj(prev) && isObj(next)) {
    const out: Record<string, unknown> = {}
    let same = true
    for (const k of Object.keys(next)) {
      if (next[k] === undefined) continue
      out[k] = k in prev ? shareStructure(prev[k], next[k]) : next[k]
      if (out[k] !== prev[k]) same = false
    }
    if (same) for (const k of Object.keys(prev)) if (prev[k] !== undefined && !(k in out)) same = false
    return (same ? prev : out) as T
  }
  return next
}
