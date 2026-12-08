// The ways to bring in a calendar, kept short: one line of text, the upload button, and two quiet disclosures
// ("How do I get this file?" and "Paste the text instead"). With a relay the link field and its button come first.
// It only fetches and hands back the raw text; the caller parses it.
import { useState } from 'react'
import type { ReactNode } from 'react'
import { Upload } from 'lucide-react'
import { FeedLimitError, type LimitScope, cleanLink, fetchFeed, relayAvailable } from '../../lib/fetchFeed'
import { Button, Disclosure, Stack, TextArea, TextInput } from '../../ui'
import { FileButton } from './FileButton'
import { LimitNote } from './LimitNote'

export interface FeedSourceProps {
  /** The one line of text shown above the controls, e.g. "Assignments from Canvas: upload your calendar file." */
  line: ReactNode
  /** Field label for the link (relay only), e.g. "Canvas calendar feed link". */
  linkLabel: string
  /** Button that fetches the link (relay only), e.g. "Get assignments". */
  fetchLabel: string
  /** The full steps, shown under "How do I get this file?" (or "How do I get this link?" with a relay). */
  steps: ReactNode
  /** Called with the .ics text; url is set only when it came from a link. */
  onLoaded: (text: string, url?: string) => void
}

export function FeedSource({ line, linkLabel, fetchLabel, steps, onLoaded }: FeedSourceProps) {
  const [url, setUrl] = useState('')
  const [pasted, setPasted] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [limited, setLimited] = useState<LimitScope | null>(null)

  const getLink = async () => {
    setError('')
    setLimited(null)
    const link = cleanLink(url)
    if (!link) {
      setError("That doesn't look like a calendar link. Copy the full link and paste it again.")
      return
    }
    setLoading(true)
    try {
      const text = await fetchFeed(link)
      onLoaded(text, link)
    } catch (e) {
      if (e instanceof FeedLimitError) setLimited(e.scope)
      else setError(e instanceof Error ? e.message : "Couldn't load that link. Upload the file instead.")
    } finally {
      setLoading(false)
    }
  }

  const relay = relayAvailable()

  return (
    <Stack gap={2}>
      <p className="imp-line">{line}</p>
      {relay ? (
        <form
          className="imp-linkform"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!loading) void getLink()
          }}
        >
          <TextInput label={linkLabel} hideLabel type="url" value={url} onChange={setUrl} placeholder={`${linkLabel}: https://`} autoComplete="off" spellCheck={false} />
          <Button type="submit" disabled={loading}>
            {loading ? 'Loading...' : fetchLabel}
          </Button>
        </form>
      ) : null}
      <div className="imp-actions">
        <FileButton
          label="Upload .ics file"
          accept=".ics,text/calendar,text/plain"
          icon={<Upload aria-hidden="true" />}
          onText={(t) => {
            setError('')
            onLoaded(t)
          }}
          onError={setError}
        />
      </div>
      {limited ? <LimitNote scope={limited} /> : null}
      {error ? (
        <p className="imp-error" role="alert">
          {error}
        </p>
      ) : null}
      <Disclosure quiet summary={relay ? 'How do I get this link or file?' : 'How do I get this file?'}>
        {steps}
      </Disclosure>
      <Disclosure quiet summary="Paste the text instead">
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
      </Disclosure>
    </Stack>
  )
}
