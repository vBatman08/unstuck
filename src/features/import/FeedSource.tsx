// The three ways to bring in a calendar: paste a link, upload an .ics file, or paste the file's text.
// It only fetches and hands back the raw text; the caller parses it.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Upload } from 'lucide-react'
import { fetchFeed, relayAvailable } from '../../lib/fetchFeed'
import { Button, Stack, TextArea, TextInput } from '../../ui'
import { FileButton } from './FileButton'

export interface FeedSourceProps {
  /** Field label for the link, e.g. "Canvas calendar feed link". */
  linkLabel: string
  /** Shown under the link field (the privacy sentence). */
  linkHint: string
  /** Button that fetches the link, e.g. "Get assignments". */
  fetchLabel: string
  /** Extra help shown above the link field (e.g. a "Where do I find this?" disclosure). */
  help?: ReactNode
  /** Shown instead of the link field when there is no relay: how to get the file. */
  fileSteps: ReactNode
  /** Called with the .ics text; url is set only when it came from a link. */
  onLoaded: (text: string, url?: string) => void
}

export function FeedSource({ linkLabel, linkHint, fetchLabel, help, fileSteps, onLoaded }: FeedSourceProps) {
  const [url, setUrl] = useState('')
  const [pasted, setPasted] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const getLink = async () => {
    setError('')
    setLoading(true)
    try {
      const text = await fetchFeed(url)
      onLoaded(text, url.trim())
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load that link. Upload the file instead.")
    } finally {
      setLoading(false)
    }
  }

  const relay = relayAvailable()

  return (
    <Stack gap={4}>
      {relay ? help : fileSteps}
      {relay ? (
      <form
        className="imp-linkform"
        onSubmit={(e) => {
          e.preventDefault()
          if (url.trim() && !loading) void getLink()
        }}
      >
        <TextInput label={linkLabel} hint={linkHint} type="url" value={url} onChange={setUrl} placeholder="https://" autoComplete="off" spellCheck={false} />
        <Button type="submit" disabled={!url.trim() || loading}>
          {loading ? 'Loading...' : fetchLabel}
        </Button>
      </form>
      ) : null}
      {error ? (
        <p className="imp-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="imp-or">
        <span>{relay ? 'Or use the file instead. No link and no server involved.' : 'Nothing leaves your device.'}</span>
        <FileButton label="Upload .ics file" accept=".ics,text/calendar,text/plain" icon={<Upload aria-hidden="true" />} onText={(t) => { setError(''); onLoaded(t) }} onError={setError} />
      </div>
      <details className="imp-details">
        <summary>Paste the file's text instead</summary>
        <Stack gap={3}>
          <TextArea label="Text from the .ics file" value={pasted} onChange={setPasted} rows={5} spellCheck={false} placeholder="BEGIN:VCALENDAR" />
          <div>
            <Button
              variant="secondary"
              disabled={!pasted.trim()}
              onClick={() => {
                if (!pasted.includes('BEGIN:VCALENDAR')) {
                  setError("That text doesn't look like a calendar file. It should start with BEGIN:VCALENDAR.")
                  return
                }
                setError('')
                onLoaded(pasted)
              }}
            >
              Use this text
            </Button>
          </div>
        </Stack>
      </details>
    </Stack>
  )
}
