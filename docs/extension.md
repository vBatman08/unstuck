# Trying the Unstuck Chrome extension

This puts Unstuck on every new tab in Chrome, plus a small button in the toolbar.
It is for testing on your own computer. You build it with one command, then load it by clicking.
Plan for about 10 minutes.

If a screen does not look like what a step describes, stop there and send a screenshot.
Button names in "quotes" are what Chrome shows; anything I could not confirm is marked *(look for)*.

---

## Part A: Build it

1. Open the **Terminal** app (press Command + Space, type "Terminal", press Return).
2. Go to the unstuck folder. Type this and press Return (change the path if your folder is somewhere else):
   `cd ~/unstuck`
3. The first time only, type `npm install` and press Return. Wait until the prompt comes back.
4. Type `npm run build:ext` and press Return.
5. When the prompt comes back without a red error, a new folder called **dist-ext** exists inside the unstuck folder. That folder is the extension.

## Part B: Load it into Chrome

1. In Chrome, type `chrome://extensions` in the address bar and press Return.
2. Top right, turn on **"Developer mode"**.
3. Click **"Load unpacked"** (top left, appears after step 2).
4. In the window that opens, choose the **dist-ext** folder inside the unstuck folder, then click **"Select"** *(look for: the button may be called "Open")*.
5. A card called **Unstuck** appears. If it shows a red "Errors" button, send a screenshot.

## Part C: Pin it and open a new tab

1. Click the **puzzle-piece** icon in Chrome's toolbar (top right).
2. Click the **pin** icon next to Unstuck. Its icon now stays in the toolbar.
3. Open a new tab. Chrome may show a bar asking **"Change back to Google?"**. Choose **"Keep it"**.
   *(look for: the exact wording can differ between Chrome versions)*

## Part D: Things to try

Tick these off as you go.

- [ ] A new tab shows your plan (Today on top). The first time it asks you to set up.
- [ ] Click the Unstuck icon in the toolbar. The popup lists today's to-do rows.
- [ ] Check a row off in the popup. Open a new tab (or look at one already open): the row is checked there too.
- [ ] On the new tab, click **"History & backup"** (next to "Schedule" and "All tasks"), scroll to "Your data", and press **"Copy my plan from the website"**. The website opens in a new tab, then you are asked whether to replace the plan in the extension. Try "Keep this one" once and "Replace" once. (This needs a plan saved on the Unstuck website in this same Chrome. Otherwise it says "No plan was found on the website in this browser.")
- [ ] Open Setup, then Support this, and press **"Sign in on the Unstuck website"**. Sign in on the website. The extension picks it up and says you are signed in. (This needs the server from `docs/server-setup.md`.)
- [ ] Open Setup, then Import. Type your school's Canvas address and press **"Connect Canvas"**. Chrome asks to let Unstuck read that one site: allow it. It says "Connected to ..." if you are logged in to Canvas in this browser.
- [ ] Press **"Sync Canvas now"**. You get a review screen of new work, or "Canvas has nothing new."
- [ ] Turn on a reminder. Chrome asks to allow notifications: allow it.

## Part E: After the code changes

1. In the Terminal, in the unstuck folder, run `npm run build:ext` again.
2. In `chrome://extensions`, find the Unstuck card and press the round **reload arrow** on it.
3. Open a new tab to see the change.

## Part F: Remove it

1. Go to `chrome://extensions`.
2. To switch it off for a while, turn off the toggle on the Unstuck card. New tabs go back to normal.
3. To remove it, press **"Remove"** on the card and confirm.

**Warning:** removing the extension deletes the plan stored inside it. Before you remove it, click **"History & backup"** on the new tab page and press **"Download a backup"**. The website's plan is separate and is not touched.

---

## Putting it on the Chrome Web Store later

Not needed for testing. Check each point on Google's own pages, because prices and rules change.

- **Developer account.** You register once at the Chrome Web Store developer dashboard *(look for: "Chrome Web Store Developer Dashboard")*.
- **Fee.** A one-time registration fee, said to be 5 US dollars. Confirm the amount on the registration page before paying.
- **Security.** The Google account needs 2-step verification turned on.
- **Age.** If you are under 18, a parent may need to own the account. I am not sure about this. Check Google's terms.
- **The listing needs:** a description, screenshots, a link to a privacy policy (use the site's privacy page: the address of the Unstuck website followed by `#/privacy`), and a short reason for each permission. Draft reasons:
  - Storage: keeps the plan inside the extension.
  - Unstuck server address: supporter sign-in and calendar link checks only.
  - Unstuck website: so the extension's small script can hand over your plan or sign-in when you ask.
  - Your school's Canvas site: read upcoming assignments, asked for only when connected.
  - Notifications: reminders, asked for only when turned on.
- Google reviews each submission, which can take days. Expect questions about the permissions.
