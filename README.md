# Unstuck

A free schedule planner for students who get work paralysis. It shows the one thing to do next,
re-plans around the time you actually have, and is blunt about the numbers without being
unkind about the person.

- **No AI.** Every plan comes from fixed rules, so the same inputs always give the same plan.
- **No account needed, no ads, no tracking.** Everything stays in your browser.
- **Free.** Everything that plans your work is free. Supporters (a Ko-fi donation, with a Google sign-in so it
  counts) get automatic Canvas checks, extra themes and the check-off sound.

"Unstuck" is a working name.

## What it does

- Time blocks per day, with the plan re-sorting itself soonest deadline first
- Daily homework per class, check-off, log a different amount, finish early, push to tomorrow
- Unfinished work rolls forward and counts toward "Pushed"; slack and countdowns to each deadline
- Warnings that always come with a one-tap fix
- Templates (finals week, essay, vocab, cumulative math final and more)
- Canvas import as assignments, with a review screen before anything is saved; "Check Canvas now" for a
  saved link (3 a day), checked automatically for supporters
- Bulk due-date changes ("due before 9am counts as the night before")
- Busy times from a Google, Apple or Outlook calendar file
- Installable on a phone, works offline, backup and restore

## Run it on your computer

Needs [Node.js](https://nodejs.org) 22.12 or newer.

```bash
npm install
npm run dev
```

Then open the address it prints. Useful while testing: add `?demo=sample` or `?demo=behind` to
load a sample finals fortnight, and `?now=2026-12-05T16:30` to pin the clock.

```bash
npm test         # the rule tests
npm run build    # production build into dist/
```

## Hosting

Pushing to `main` builds and publishes the site to GitHub Pages
(`.github/workflows/deploy.yml`). One-time setup: on github.com open the repository's
**Settings > Pages** and set **Source** to **GitHub Actions**.

GitHub Pages serves the site and nothing else. A small Cloudflare server (`server/`, routed by
`functions/api/[[path]].ts`) handles supporter accounts and calendar link checks. Until it exists
the app is exactly the account-free app: no sign-in, and calendar links are replaced by `.ics`
file upload. Setup is in `docs/server-setup.md`. Once the server is up, put its address, the public
Google client id and the Ko-fi link in `.env.production` (`VITE_API_URL`, `VITE_GOOGLE_CLIENT_ID`,
`VITE_SUPPORT_URL`; all public, no secrets).

## Browser extension

A Chrome extension built from the same code: Unstuck on every new tab, plus a small toolbar popup
with today's to-do list. Its plan lives inside the extension and is separate from the website's.

```bash
npm run build:ext   # loadable extension in dist-ext/
npm run dev:ext     # the two pages in an ordinary tab on port 5175 (/newtab.html, /popup.html)
```

Click-by-click steps are in `docs/extension.md`. The contract is the "Revision 5" section of `SPEC.md`.

## How it is put together

- `src/engine/` — the rules: scheduler, coach messages, templates, calendar import. Pure
  functions with tests; nothing in here reads the clock, storage or the screen.
- `src/store.ts` — state, saved to the browser's local storage.
- `src/screens/`, `src/features/`, `src/ui/` — the interface.
- `SPEC.md` — the scheduling and tone rules everything follows.

## Not built yet

Sync between devices, reminders while the app is closed, and a legal review of the privacy page.
