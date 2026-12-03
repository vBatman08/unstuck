// Fetch a calendar feed through the optional relay (RELAY_URL) (browsers cannot read most feeds directly).
// The secret link goes in a POST body, never in a query string.

import { RELAY_URL } from '../config'

const FALLBACK = 'You can also download the .ics file from your calendar and upload it instead.'

/** True when this build has a relay to fetch calendar links through. */
export function relayAvailable(): boolean {
  return RELAY_URL !== ''
}

export async function fetchFeed(url: string): Promise<string> {
  if (!relayAvailable()) {
    throw new Error('Calendar links can\'t be fetched here. Open the link in your browser to download the .ics file, then upload that file instead.')
  }
  let link = url.trim()
  if (/^webcal:\/\//i.test(link)) link = 'https://' + link.slice('webcal://'.length)
  let parsed: URL
  try {
    parsed = new URL(link)
  } catch {
    throw new Error(`That doesn't look like a calendar link. Copy the full link and paste it again. ${FALLBACK}`)
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`The link has to start with https:// or webcal://. ${FALLBACK}`)
  }

  let res: Response
  try {
    res = await fetch(RELAY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: link }),
      cache: 'no-store',
      credentials: 'omit',
    })
  } catch {
    throw new Error(`Couldn't reach the calendar. Check your internet connection and try again. ${FALLBACK}`)
  }

  if (!res.ok) {
    if (res.status === 400) {
      throw new Error(`That link doesn't look right. Copy the full calendar link again and paste it. ${FALLBACK}`)
    }
    if (res.status === 422) {
      throw new Error(`That link didn't give us a calendar file. Check that you copied the calendar feed link, not the page address. ${FALLBACK}`)
    }
    if (res.status === 413) {
      throw new Error(`That calendar file is too big to load from a link. ${FALLBACK}`)
    }
    throw new Error(`The calendar didn't respond. The link may have expired or been reset. ${FALLBACK}`)
  }

  const text = await res.text()
  if (!text.includes('BEGIN:VCALENDAR')) {
    throw new Error(`That link didn't give us a calendar file. ${FALLBACK}`)
  }
  return text
}
