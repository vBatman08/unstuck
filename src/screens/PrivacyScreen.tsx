// Route /privacy. Plain-English, short. Draft: not legally reviewed.
import { CONTACT_EMAIL } from '../config'
import { relayAvailable } from '../lib/fetchFeed'
import '../features/settings/settings.css'
import { Card, PageHeader, Stack } from '../ui'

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
      'In Settings you can download a backup of everything, restore from one, or erase everything. Erasing removes all of it from this browser.',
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
    <Stack gap={5}>
      <PageHeader title="Privacy" subtitle="The short version, in plain words." backTo="/settings" />
      <p className="set-note">Draft: have this checked before launch. It has not had a legal review.</p>
      {SECTIONS.map((s) => (
        <Card key={s.title} as="section">
          <div className="set-prose">
            <h2>{s.title}</h2>
            {s.list ? (
              <ul>
                {s.body.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            ) : (
              <Stack gap={3}>
                {s.body.map((b) => (
                  <p key={b}>{b}</p>
                ))}
              </Stack>
            )}
          </div>
        </Card>
      ))}
      {CONTACT_EMAIL ? (
        <Card as="section">
          <div className="set-prose">
            <h2>Contact</h2>
            <p>
              Questions or feedback: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
            </p>
          </div>
        </Card>
      ) : null}
    </Stack>
  )
}
