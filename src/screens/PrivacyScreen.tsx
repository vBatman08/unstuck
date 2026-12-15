// Route /privacy. Plain-English, short. Draft: not legally reviewed.
import { CONTACT_EMAIL } from '../config'
import { relayAvailable, relayIsOwnServer } from '../lib/fetchFeed'
import { accountsAvailable, useAccount } from '../lib/account'
import { IS_EXTENSION, SITE_URL } from '../ext/env'
import '../features/settings/settings.css'
import { Card, Text } from '../ui'

const SECTIONS: { title: string; body: string[]; list?: boolean }[] = [
  {
    title: 'If you just use it',
    body: [
      relayAvailable()
        ? "Everything you enter stays in your browser on this device: classes, tasks, study times and settings. You don't need an account. The only thing our server keeps about a free user is the daily count of calendar link checks described below."
        : 'Everything you enter stays in your browser on this device: classes, tasks, study times and settings. No account. Nothing about you is stored off your device.',
      'Calendar files you upload are read here and never sent anywhere.',
    ],
  },
  {
    title: 'Calendar links',
    body: !relayAvailable()
      ? ['Calendar links are turned off in this version. Upload the .ics file instead.']
      : relayIsOwnServer()
        ? [
            accountsAvailable()
              ? 'When you check a calendar link (by pasting it or pressing Check Canvas now, and automatically for supporters), the link goes through our server, which fetches the file and passes it back to you. We do not store or log the link or the calendar.'
              : 'When you check a calendar link, the link goes through our server, which fetches the file and passes it back to you. We do not store or log the link or the calendar.',
            ...(accountsAvailable()
              ? [
                  'To keep the free limit fair, we count checks per day using a random id made on your device and a scrambled form of your network address (for supporters, the account). Those counts are deleted after two days. Erase everything removes that random id from your device.',
                ]
              : []),
          ]
        : ['When you check a calendar link, it goes through a relay that fetches the file and passes it back to you. The link and the calendar are not stored by Unstuck.'],
  },
  ...(accountsAvailable()
    ? [
        {
          title: 'If you become a supporter',
          body: [
            'Supporters have an account. We keep your Google account id, your email, a supporter code and the date you signed up.',
            'When you donate, Ko-fi sends us your email, name, amount, message and a transaction id. We keep only the transaction id, the email and the date. We read the message only to look for your supporter code, then drop it with the name and amount. We never see card details.',
            'If you donate on Ko-fi without signing in, we still keep that transaction id, email and date so the donation counts if you sign in later.',
            IS_EXTENSION
              ? 'You sign in with Google on the Unstuck website, not inside the extension. The server runs on Cloudflare.'
              : "Google's sign-in script loads only when you press Sign in. The server runs on Cloudflare.",
            'Delete account (Setup > Support this) deletes your account, the donations credited to it and its daily counts.',
          ],
        },
      ]
    : []),
  ...(IS_EXTENSION
    ? [
        {
          title: 'This browser extension',
          body: [
            'Your plan is kept inside the extension, in this browser. It is separate from the plan on the website. Nothing is uploaded.',
            'Removing the extension from Chrome deletes that plan. Download a backup first (History & backup).',
            'The new tab page is replaced by Unstuck. To turn that off, remove or disable the extension at chrome://extensions.',
          ],
        },
        {
          title: 'What the extension can do, and why',
          list: true,
          body: [
            'Storage: keeps your plan and settings inside the extension.',
            ...(accountsAvailable() ? ['The Unstuck server address: used only for supporter sign-in and calendar link checks.'] : []),
            ...(SITE_URL !== '' ? ['The Unstuck website: used only so the extension\'s small script there can hand over your plan or your sign-in when you ask.'] : []),
            'Your school\'s Canvas site: asked for only when you connect it, and only that one site.',
            'Notifications: asked for only when you turn reminders on.',
          ],
        },
        {
          title: 'Canvas in the extension',
          body: [
            'Sync Canvas now reads your upcoming assignments straight from your school\'s Canvas into this browser, using the login you already have there. We never see your Canvas password or your Canvas data. Nothing about it goes to our server.',
          ],
        },
        ...(SITE_URL !== ''
          ? [
              {
                title: 'The script on the website',
                body: [
                  'The extension adds a small script to the Unstuck website. It does nothing unless you pressed a button in the extension in the last 10 minutes. Then it copies your plan or your sign-in to the extension, and nothing else. It sends nothing anywhere else.',
                ],
              },
            ]
          : []),
      ]
    : [
        {
          title: 'Browser extension',
          body: [
            'There is an optional Unstuck browser extension. If you install it, its small script on this site can copy your plan or your sign-in to the extension, but only when you ask for that from the extension.',
          ],
        },
      ]),
  {
    title: 'What we never do',
    list: true,
    body: ['Show ads', 'Track you or run analytics', 'Sell or share your data', 'Use AI. Every plan comes from fixed rules.'],
  },
  {
    title: 'Your controls',
    body: [
      'Under History & backup you can download a backup of everything, restore from one, or erase everything. ' +
        'Erasing removes your plan from this browser' +
        (relayIsOwnServer() ? ' and the random id used for calendar link checks' : '') +
        '.' +
        (IS_EXTENSION ? ' It also disconnects Canvas.' : '') +
        (accountsAvailable()
          ? ' It also signs you out here. It does not delete a supporter account: that is the Delete account button in Support this. Your sign-in is never in a backup.'
          : ''),
    ],
  },
  {
    title: 'For parents and under-13s',
    body: [
      relayAvailable()
        ? 'Using Unstuck needs no name, email or account. If you check a calendar link, we keep only a scrambled daily count for two days. Accounts are for supporters only, and Google sign-in has its own age rules.'
        : 'Using Unstuck collects no personal information. Accounts are for supporters only, and Google sign-in has its own age rules.',
    ],
  },
]

// Shown only to a signed-in owner (Setup > Mac app). Everyone else's plan never leaves their device.
const OWNER_SECTION: { title: string; body: string[]; list?: boolean } = {
  title: 'Your synced plan (owner account)',
  body: [
    'If you turn on sync (Setup > Mac app), your classes, tasks, study times, logged work and settings are stored on the Unstuck server, under your account, so your Mac app and this page stay the same. Your theme, supporter status and calendar links stay on each device and are never stored there. The server runs on Cloudflare.',
    'The plan is never logged or shown in an error message. The code that connects your Mac app is kept only in scrambled form, works once and expires after 10 minutes.',
    'To delete the stored copy, use "Turn off and delete the copy on the server" in Setup > Mac app. Erase everything and Delete account delete it too.',
  ],
}

export default function PrivacyScreen() {
  const owner = useAccount((s) => s.account?.owner === true)
  const sections = (() => {
    if (!owner || IS_EXTENSION || !accountsAvailable()) return SECTIONS
    const at = SECTIONS.findIndex((x) => x.title === 'What we never do')
    return at < 0 ? [...SECTIONS, OWNER_SECTION] : [...SECTIONS.slice(0, at), OWNER_SECTION, ...SECTIONS.slice(at)]
  })()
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
        {sections.map((s) => (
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
