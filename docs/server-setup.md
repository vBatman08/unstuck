# Setting up the Unstuck server

This turns on supporter accounts (Google sign-in + Ko-fi) and Canvas link checks.
It is all clicking and pasting. **You never build or run anything yourself.**
Plan for about 30 to 40 minutes. You can stop after any part and come back.

If a screen does not look like what a step describes, stop there and send a screenshot.
Button names in "quotes" are what the companies' own instructions call them; a few I could not
confirm are marked *(look for)*.

---

## The words that are confusing (read this first)

| You will see | What it actually means | What you do |
|---|---|---|
| **Build command** | A box on Cloudflare's form. Cloudflare runs this for you on its own computers to turn the code into a website. | Pick a preset from a dropdown and it fills itself in with `npm run build`. |
| **Build output directory** | Another box on the same form: the folder name where the finished website ends up. | The same preset fills it in with `dist`. You do not need to find or open this folder. |
| **Environment variables** / **Variables and Secrets** | A settings page in Cloudflare: a list of names and values the server reads when it starts. Like a small settings sheet. | In Part E you add four rows to it. |
| **Secret** | A variable Cloudflare hides after you save it (like a password). | Two of the four rows are secrets. |
| **Binding** | Cloudflare's word for "let this project use that database". | One click-through in Part B. |
| **Deploy** | Cloudflare (or GitHub) publishing the newest version. Happens by itself after every push. | Nothing. Just wait a couple of minutes. |

## Things you will collect along the way

Keep a note open and fill these in as you go.

| # | What | Where you get it | Where it goes | Secret? |
|---|---|---|---|---|
| 1 | **Server address**, like `https://unstuck-abc.pages.dev` | End of Part A | Part C, Part D, and send to Claude | No |
| 2 | **Google Client ID**, ends in `.apps.googleusercontent.com` | End of Part C | Part E, and send to Claude | No |
| 3 | **Ko-fi page link**, like `https://ko-fi.com/yourname` | Part D | Send to Claude | No |
| 4 | **Ko-fi verification token** | Part D | Part E only | **Yes** |
| 5 | **Session secret** (a long random string) | You make it in Part E | Part E only | **Yes** |

**Never** paste the two secrets (4 and 5) into chat, GitHub, or any file. They only ever go into
Cloudflare's settings page.

---

## Before you start: push the code to GitHub

Cloudflare copies the code from GitHub, so GitHub needs the newest version first.

1. Open **GitHub Desktop**.
2. Top bar: click **Push origin**. (If it says "Fetch origin" instead, there is nothing to push and you are fine.)

Know this: pushing also updates your live site with the new one-page design. The live site keeps
working without accounts until the very last step of this guide.

---

## Part A — Cloudflare: create the server (about 10 minutes)

1. Make a free account: <https://dash.cloudflare.com/sign-up>. Confirm your email. No card is needed.
2. Open **Workers & Pages**: <https://dash.cloudflare.com/?to=/:account/workers-and-pages>
   (or find "Workers & Pages" in the left menu).
3. If you see a **"Create application"** button, click it.
4. **Important:** you want *Pages*, not *Workers*. Near the bottom of the page look for a line
   about Pages with a **"Get started"** (or **"Continue to Pages"**) link, and click that.
5. Click **"Import an existing Git repository"**, then **"GitHub"**.
6. A GitHub window opens asking to install Cloudflare. Choose **Only select repositories**, pick
   **unstuck**, then click the green install/authorize button.
7. Back on Cloudflare, select **unstuck** in the list and click **"Begin setup"**.
8. You are now on the form called **"Set up builds and deployments"**. Fill it in like this:

   | Box | What to put |
   |---|---|
   | Project name | `unstuck` (this becomes part of your server address) |
   | Production branch | `main` |
   | Framework preset | choose **React (Vite)** from the dropdown |
   | Build command | should now say `npm run build`. If it is empty, type that. |
   | Build output directory | should now say `dist`. If it is empty, type that. |
   | Root directory (advanced) | leave it alone |
   | Environment variables (optional) | leave it empty for now |

9. Click **"Save and Deploy"**. Wait about 2 minutes while it shows a log scrolling.
10. When it says it succeeded, click **"Continue to project"**.
11. Near the top is your address, something like `https://unstuck-abc.pages.dev`.
    **Write it down as item 1.**

**Check:** open your address in a new tab. You should see Unstuck. (Accounts will not work yet. That is expected.)

**If the build fails:** copy the last 20 lines of the log and send them to Claude.

---

## Part B — Cloudflare: add the database (about 3 minutes)

The server keeps its small list of supporter accounts here.

1. Open **D1**: <https://dash.cloudflare.com/?to=/:account/workers/d1>
   (or left menu: "Storage & Databases", then "D1 SQL Database").
2. Click **"Create Database"**. Name it `unstuck`. Click **"Create"**.
3. Go back to **Workers & Pages** and click your **unstuck** project.
4. Click the **"Settings"** tab, then **"Bindings"**, then **"Add"**, then **"D1 database"**.
5. Fill in:
   - **Variable name:** `DB` (exactly, capitals)
   - **D1 database:** choose `unstuck`
6. Click **"Save"**.

You do not need to create any tables. The server makes them the first time it runs.

---

## Part C — Google: the sign-in button (about 10 minutes)

1. Open <https://console.cloud.google.com/auth/overview> and sign in with your Google account.
2. If it asks you to pick a project, click **New project**, name it `Unstuck`, click **Create**,
   then make sure `Unstuck` is selected at the top of the page.
3. Click **"Get started"** *(look for)* and answer the short setup:
   - **App name:** `Unstuck`
   - **User support email:** your email
   - **Audience:** **External**
   - **Contact information:** your email
   - Agree to the policy and click **Create**.
4. Open **Clients**: <https://console.developers.google.com/auth/clients> and click **"Create client"**.
5. **Application type:** choose **Web application**. Name: `Unstuck web`.
6. Under **"Authorized JavaScript origins"** click **Add URI** four times and paste these, one per box
   (the second one is your own server address from item 1, with no `/` on the end):

   ```
   https://vbatman08.github.io
   ```
   ```
   https://unstuck-abc.pages.dev
   ```
   ```
   http://localhost
   ```
   ```
   http://localhost:5173
   ```

   Leave **"Authorized redirect URIs"** empty.
7. Click **Create**. A box shows your **Client ID** (it ends in `.apps.googleusercontent.com`).
   **Copy it and write it down as item 2.** It is not a secret. You can ignore the "client secret".
8. Open **Branding**: <https://console.developers.google.com/auth/branding> and fill in only these:

   | Box | What to put |
   |---|---|
   | App logo | **leave empty** (uploading a logo is what triggers Google's verification form) |
   | Application home page | `https://vbatman08.github.io/unstuck/` |
   | Application privacy policy link | `https://vbatman08.github.io/unstuck/#/privacy` |
   | Application terms of service link | leave empty (optional) |
   | Authorized domains (if shown) | `vbatman08.github.io` |
   | Developer contact information | your email |

   Click **Save**.
9. Open **Audience**: <https://console.developers.google.com/auth/audience>. If the publishing
   status says **Testing**, click **"Publish app"** and confirm, so people other than you can sign in.
   Unstuck only asks Google for the basic sign-in details, so you should not need to fill in a
   verification form. If Google insists on one, stop and tell Claude what it says.

---

## Part D — Ko-fi: the donation page (about 5 minutes)

1. Make a page at <https://ko-fi.com> if you do not have one, and connect a way to get paid
   (Ko-fi walks you through PayPal or Stripe; check their age rules, a parent may need to own
   that part). Your page link looks like `https://ko-fi.com/yourname`. **Write it down as item 3.**
2. Open the webhooks page: <https://ko-fi.com/manage/webhooks>
3. In the **Webhook URL** box paste your server address from item 1 with `/api/kofi` on the end:

   ```
   https://unstuck-abc.pages.dev/api/kofi
   ```

   (use *your* address, not `unstuck-abc`), then click **Update**.
4. On the same page find the **Verification Token** *(look for; it may be under "Advanced")*.
   Copy it. **This is item 4, a secret.** Keep it only until Part E.

Do not press Ko-fi's test buttons yet. They will fail until Part E is done.

---

## Part E — Cloudflare: the settings (about 5 minutes)

1. Go to **Workers & Pages**, click **unstuck**, then **"Settings"**, then **"Variables and Secrets"**.
2. Click **"Add"** and add these rows (the last one is optional). For the two secrets, choose the **Secret** type
   (or click **"Encrypt"**) before saving.

   | Variable name (type exactly) | Type | Value |
   |---|---|---|
   | `ALLOWED_ORIGINS` | Text | `https://vbatman08.github.io` |
   | `GOOGLE_CLIENT_ID` | Text | item 2, the Google Client ID |
   | `KOFI_VERIFICATION_TOKEN` | **Secret** | item 4, from Ko-fi |
   | `SESSION_SECRET` | **Secret** | a long random string, see below |
   | `OWNER_EMAILS` | Text | *optional*: your own email, see "Make yourself the owner" below |

3. To make the random string for `SESSION_SECRET`: open the **Terminal** app on your Mac, paste
   this, press Return, and copy the long line it prints straight into Cloudflare:

   ```bash
   openssl rand -hex 32
   ```

4. Click **"Save"**.

These settings start working the next time Cloudflare deploys, which happens in Part F.

---

## Part F — Tell Claude three things, then push

1. Send Claude these three (all public, safe to paste in chat):
   - item 1, your server address
   - item 2, your Google Client ID
   - item 3, your Ko-fi page link
2. Claude puts them into the file `.env.production` and commits.
3. In **GitHub Desktop** click **Push origin**. GitHub and Cloudflare both redeploy by themselves
   (about 2 to 3 minutes).

---

## Part G — Check it works

1. Open your server address with `/api/me` on the end, for example
   `https://unstuck-abc.pages.dev/api/me`.
   - `{"error":"Not signed in."}` means the server and database are working.
   - A message with **503** means something from Part B or Part E is missing. Send it to Claude.
2. On the Ko-fi webhooks page, press the button that sends a **test** donation. It should report
   success. (Test donations do not make anyone a supporter.)
3. Open your live site, go to **Setup**, then **Support this**, and press **Sign in**. Sign in
   with Google.
4. Make a small real donation on your Ko-fi page using the same email, wait a minute, then press
   **"I've donated, check again"**. It should say **Supporter until** a date one year from now.

If step 4 does not work, that is the one part that could not be tested ahead of time (Ko-fi's
exact message format). Tell Claude and it can be fixed quickly.

---

## Optional: make yourself the owner

The owner account has every supporter feature on, with no donation needed. You do this once.

1. Go to **Workers & Pages**, click **unstuck**, then **"Settings"**, then **"Variables and Secrets"**.
2. Click **"Add"**. Variable name: `OWNER_EMAILS` (type it exactly). Type: **Text**. Value: the
   email of the Google account you sign in to Unstuck with. Capital letters do not matter. To
   list more than one, put a comma between them.
3. Click **"Save"**.
4. Make Cloudflare deploy again, either way:
   - In **GitHub Desktop**, push any waiting change with **Push origin**; or
   - In Cloudflare open **unstuck**, then **"Deployments"**, and press **"Retry deployment"** on
     the latest one.
5. When it says the deployment succeeded, open Unstuck, go to **Setup**, then **Support this**,
   press **Sign out**, and sign in with Google again. The card now says **Owner account. Every
   supporter feature is on.**

This email goes only into Cloudflare. Never paste it into chat with Claude and never put it in
a file on GitHub.

---

## For reference

- Free limit: 3 Canvas link checks a day per device (up to 60 a day per network). Supporters: 100 a day.
- A donation of any amount makes the account a supporter for 365 days.
- A supporter can donate with a different email by pasting their code (shown in Support this,
  looks like `UNSTUCK-7K3M9QXD`) into the Ko-fi message.
- Local testing: `npm run dev` runs a pretend server in memory with a dev-only login. Nothing is saved between restarts.
- Cloudflare's own instructions: [Pages from Git](https://developers.cloudflare.com/pages/get-started/git-integration/),
  [bindings and variables](https://developers.cloudflare.com/pages/functions/bindings/).
  Google's: [get a client ID](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid).
  Ko-fi's: [webhooks](https://help.ko-fi.com/hc/en-us/articles/360004162298-Does-Ko-fi-have-an-API-or-webhook).
