# Setting up the Unstuck server (free tier, no coding)

You need: a GitHub account with this repo pushed (GitHub Desktop is fine), a Google account, a Ko-fi account.
Screen names change now and then. Where a name below says "look for", it is the closest match, not a promise.
Never paste secrets into the repo, into GitHub, or into chat. Only the three public values in step 6 go in a file.

## 1. Cloudflare Pages (runs the server)
1. Make a free account at dash.cloudflare.com.
2. Left menu: look for "Workers & Pages", then Create, then the Pages tab, then "Connect to Git".
3. Allow Cloudflare to see your GitHub, pick the unstuck repo, press Begin setup.
4. Build command: `npm run build`. Build output directory: `dist`.
5. Under environment variables add `NODE_VERSION` = `24`. Press Save and Deploy.
6. When it finishes, note your address, like `https://unstuck-abc.pages.dev`. This is your API address.

## 2. The database (D1)
1. Left menu: Storage and databases (look for "D1 SQL database"), then Create. Name it `unstuck`.
2. Open your Pages project, then Settings, then Bindings, then Add, then "D1 database".
3. Variable name must be exactly `DB`. Pick the `unstuck` database. Save.
No tables to make. The server creates them the first time it runs.

## 3. Variables and secrets
Pages project, Settings, "Variables and Secrets", Add. Do this for Production.
| Name | Type | Value |
|---|---|---|
| `GOOGLE_CLIENT_ID` | Plain text | from step 4 |
| `ALLOWED_ORIGINS` | Plain text | `https://vbatman08.github.io` |
| `SESSION_SECRET` | Secret (choose Encrypt) | a long random phrase, 40+ letters and numbers. Keep a copy in your password manager. |
| `KOFI_VERIFICATION_TOKEN` | Secret (Encrypt) | from step 5 |
Secrets cannot be read again after saving. Then go to Deployments and retry/redeploy the latest one, so the new values and the `DB` binding take effect.

## 4. Google sign-in
1. Go to console.cloud.google.com and make a project (name: Unstuck).
2. Menu: look for "APIs & Services", then "OAuth consent screen" (newer screens call it "Google Auth Platform").
   Choose External, app name Unstuck, your email as support and contact email. Scopes: leave the defaults (email, profile, openid). Publish the app to Production when offered, so people other than you can sign in.
3. Look for "Clients" or "Credentials", then Create, then OAuth client ID, type "Web application".
4. Authorised JavaScript origins, add both:
   `https://vbatman08.github.io`
   `http://localhost:5173`
   Leave redirect URIs empty.
5. Create. Copy the Client ID (ends in `.apps.googleusercontent.com`). It is public, not a secret.
   Paste it into the `GOOGLE_CLIENT_ID` variable from step 3.

## 5. Ko-fi
1. Open a page at ko-fi.com if you do not have one. Your page link is `https://ko-fi.com/yourname`.
2. Settings, then look for "API" (or "Webhooks"). In "Webhooks" set the webhook URL to
   `https://<project>.pages.dev/api/kofi` (use your address from step 1.6) and Update.
3. On the same screen, copy the "Verification Token". Paste it into the `KOFI_VERIFICATION_TOKEN` secret.
4. Ko-fi has a button to send a test webhook. Use it; the answer should be a success, not an error.
   (Ko-fi pages could not be opened while this guide was written, so check the wording on screen.)
How supporters are matched: by the email on the donation, or by the code they paste into the Ko-fi message.

## 6. Hand back three public values
Put these in `.env.production` in the repo (they are public by design), then commit and push with GitHub Desktop:
```
VITE_API_URL=https://<project>.pages.dev/api
VITE_GOOGLE_CLIENT_ID=<the Client ID>
VITE_SUPPORT_URL=https://ko-fi.com/yourname
```
Pages and the GitHub Pages site both redeploy by themselves after the push.

## Checking it works
- Open `https://<project>.pages.dev/api/me` in a browser. You should see `{"error":"Not signed in."}`. That means the server is up and the database is bound. A 503 message means the `DB` binding or `SESSION_SECRET` is missing.
- Sign in from Setup, Support this. Make a small test donation with the same email. Press "I've donated, check again".

## Local testing
`npm run dev` runs a fake server in memory. It has a dev-only login and the Ko-fi token `dev-kofi-token`. Nothing is saved between restarts.

## Limits

- Free: 3 Canvas checks a day. If the app sends an `X-Unstuck-Device` header (a random id it makes on the device), the 3 are counted per device, and everyone on the same network shares a ceiling of 60. Without the header, the 3 are shared by everyone on the same network (IPv6 counts by its /64 block).
- A free check that is turned away gets `429 { error: "limit", limit: 3, scope: "device" | "network" }`. The ceiling of 60 reports `limit: 3` too.
- Supporters: 100 a day per account (`scope: "account"`).
- Counts are one atomic step in the database, so parallel requests cannot go over.
- `npm run dev` reads `VITE_GOOGLE_CLIENT_ID` from `.env.local` as well as the shell.
