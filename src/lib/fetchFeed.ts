// Fetch a calendar feed through our own /api/ics proxy (browsers cannot read most feeds directly).
// The secret link goes in a POST body, never in a query string.

const FALLBACK = 'You can also download the .ics file from your calendar and upload it instead.'

export async function fetchFeed(url: string): Promise<string> {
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
    res = await fetch('/api/ics', {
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
