import type { Store } from './types.ts'

export interface KofiPayload {
  token: string
  txid: string
  email: string
  message: string
  /** YYYY-MM-DD, or '' if the payload had no usable timestamp */
  date: string
}

const CODE_RE = /UNSTUCK-[A-HJ-NP-Z2-9]{8}/i

/** Ko-fi posts form data with one field, `data`, holding JSON. Plain JSON bodies are accepted too. */
export function parseKofi(body: string): KofiPayload | null {
  let json: string | null = null
  if (body.trimStart().startsWith('{')) json = body
  else json = new URLSearchParams(body).get('data')
  if (!json) return null
  try {
    const d: unknown = JSON.parse(json)
    if (!d || typeof d !== 'object') return null
    const o = d as Record<string, unknown>
    const str = (v: unknown) => (typeof v === 'string' ? v : '')
    const ts = str(o.timestamp)
    const t = Date.parse(ts)
    return {
      token: str(o.verification_token),
      txid: str(o.kofi_transaction_id).trim(),
      email: str(o.email).trim().toLowerCase(),
      message: str(o.message),
      date: Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10),
    }
  } catch {
    return null
  }
}

/** Records one donation. Credit goes to the account whose code is in the message, else to the payload email. */
export async function creditDonation(store: Store, p: KofiPayload, today: string): Promise<void> {
  if (!p.txid) return
  let email = p.email
  const m = CODE_RE.exec(p.message)
  if (m) {
    const a = await store.getAccountByCode(m[0].toUpperCase())
    if (a) email = a.email
  }
  if (!email) return
  // A donation never counts as being from the future.
  const date = p.date && p.date <= today ? p.date : today
  await store.addDonation(p.txid, email, date)
}
