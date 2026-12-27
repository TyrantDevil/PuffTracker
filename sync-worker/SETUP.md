# Puff Tracker Sync API Setup (Cloudflare Worker + D1)

> **Privacy note:** Enabling sync means your puff timestamps, optional mood/note tags, pod timeline, and daily limit are also stored on **your own** Cloudflare D1 database (not only on your iPhone). Never commit your `SYNC_TOKEN` or personal `wrangler.toml` to a public repo.

## 1. Prerequisites
- A free Cloudflare account
- Node.js installed on your computer

## 2. Create the D1 Database
```bash
cd PuffTracker/sync-worker
npx wrangler login
npx wrangler d1 create puff-tracker-db
```
Copy the printed `database_id`.

## 3. Configure `wrangler.toml`
Copy `wrangler.toml.example` to `wrangler.toml` and replace `<YOUR_D1_DATABASE_ID>` with your real ID.
Confirm `ALLOWED_ORIGIN` matches your GitHub Pages origin (default: `https://tyrantdevil.github.io`, no trailing slash).

## 4. Initialize Tables
```bash
npx wrangler d1 execute puff-tracker-db --remote --file=./schema.sql
```

## 5. Set Your Secret Token
Generate a strong random token (32+ chars) and store it as a Cloudflare secret:
```bash
npx wrangler secret put SYNC_TOKEN
```
Keep a private copy to paste into:
1. Puff Tracker → **Settings → Home Screen widget sync → Secret sync token**
2. Scriptable widget → **Keychain** (prompted automatically on first run inside Scriptable)

## 6. Deploy
```bash
npx wrangler deploy
```
Note your deployed URL (e.g. `https://puff-tracker-sync.<your-subdomain>.workers.dev`).

## 7. Optional: Lock Down CSP Further
`PuffTracker/index.html` allows `connect-src 'self' https://*.workers.dev;`. For the strictest CSP, replace `https://*.workers.dev` with your exact Worker URL (no trailing slash).

## 8. Connect the App
1. Open Puff Tracker on your iPhone → **Settings → Home Screen widget sync**.
2. Paste your deployed HTTPS Worker URL and your `SYNC_TOKEN`.
3. Tap **Save settings** and then **Sync now**.
4. Returning to the app automatically pulls any `+1` puffs logged from the widget and assigns each to the pod active at that time.
