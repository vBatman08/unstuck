// Route /privacy. Plain-English, short. Draft: not legally reviewed.
import { CONTACT_EMAIL } from '../config'
import { relayAvailable } from '../lib/fetchFeed'
import '../features/settings/settings.css'
import { Card, Text } from '../ui'

const SECTIONS: { title: string; body: string[]; list?: boolean }[] = [
  {
    title: 'What we store',
    body: [
      'Everything you enter stays in your browser on this device: classes, tasks, study times and settings.',
      'There is no account. We do not ask for your name or your email.',
    ],
  },
  {
    title: 'What leaves your device',
    body: relayAvailable()
      ? [
          'Only a calendar link you choose to paste. It goes through a relay so your browser can read the calendar. The relay does not store or log it.',
          'Nothing else leaves your device. If you upload an .ics file instead, nothing is sent anywhere.',
        ]
      : ['Nothing. Your data stays on this device, and calendar files you upload are read here and never sent anywhere.'],
  },
  {
    title: 'What we never do',
    list: true,
    body: ['Show ads', 'Track you or run analytics', 'Sell or share your data', 'Use AI. Every plan comes from fixed rules.'],
  },
  {
    title: 'Your controls',
    body: [
      'Under History & backup you can download a backup of everything, restore from one, or erase everything. Erasing removes all of it from this browser.',
    ],
  },
  {
    title: 'For parents and under-13s',
    body: ['No personal information is collected at all, so there is nothing to give consent for or to delete on our side.'],
  },
  {
    title: 'When sync arrives',
    body: ['A way to sync between devices may come later. It would be optional, and this page will be updated before it exists.'],
  },
]

export default function PrivacyScreen() {
  return (
    <div className="setup">
      <a className="set-back" href="#/setup?s=about">
        Back
      </a>
      <h1 className="set-h1">Privacy</h1>
      <Text variant="small" muted>
        The short version, in plain words.
      </Text>
      <p className="set-note">Draft: have this checked before launch. It has not had a legal review.</p>
      <Card as="section">
        {SECTIONS.map((s) => (
          <div className="set-prose" key={s.title}>
            <h2>{s.title}</h2>
            {s.list ? (
              <ul>
                {s.body.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            ) : (
              s.body.map((b) => <p key={b}>{b}</p>)
            )}
          </div>
        ))}
        {CONTACT_EMAIL ? (
          <div className="set-prose">
            <h2>Contact</h2>
            <p>
              Questions or feedback: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
            </p>
          </div>
        ) : null}
      </Card>
    </div>
  )
}
