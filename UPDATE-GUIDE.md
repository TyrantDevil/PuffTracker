# Puff Tracker 1.9.7 update guide

This guide covers updating `TyrantDevil/PuffTracker` to **v1.9.7** (service-worker cache **`puff-tracker-shell-v30`**), including the v1.9.6 visual refresh, Coin & Breath logo, iPhone 13 Pro Max launch screen, responsive Home Screen widget, and v1.9.7 pod/cost editing. It keeps the existing GitHub Pages URL, IndexedDB database name, schema version, and backup format.

## Before updating

1. Open Puff Tracker on your iPhone while online.
2. Export a **JSON backup** and save it to Files.
3. Do not delete Safari website data or remove the Home Screen app unless you already saved a fresh backup.

## Repository files (v1.9.7)

Keep these files at the same paths in `TyrantDevil/PuffTracker`:

```text
.gitignore
.nojekyll
README.md
UPDATE-GUIDE.md
index.html
manifest.webmanifest
package.json
service-worker.js
assets/icon.svg
assets/icon-180.png
assets/icon-192.png
assets/icon-512.png
assets/splash-13-pro-max.png
css/styles.css
js/animations.js
js/app.js
js/backup.js
js/charts.js
js/database.js
js/features.js
js/grouping.js
js/haptics.js
js/migration.js
js/puff-engine.js
js/settings.js
js/statistics.js
js/sync.js
js/ui.js
sync-worker/SETUP.md
sync-worker/schema.sql
sync-worker/src/worker.js
sync-worker/wrangler.toml.example
tests/browser-test.html
tests/browser-test.js
tests/smoke-test.mjs
tests/widget-test.mjs
widget/puff-tracker-widget.js
```

**Do NOT commit** personal JSON backups, `JUULTracker.json`, CSV exports, recovery codes, `sync-worker/wrangler.toml`, or secret `SYNC_TOKEN` values.

## Files changed in recent releases

- **v1.9.7 (`puff-tracker-shell-v30`):** `index.html`, `css/styles.css`, `js/app.js`, `js/puff-engine.js`, `js/statistics.js`, `js/sync.js` (replaced-pod `finalPuffs` delta adjustment only), `js/ui.js`, `package.json`, `service-worker.js`, `README.md`, `tests/browser-test.js`, `tests/smoke-test.mjs`. (`widget/` and `sync-worker/` unchanged.)
- **v1.9.6 (`puff-tracker-shell-v29`):** added `js/grouping.js`, `assets/splash-13-pro-max.png`, `tests/widget-test.mjs`; replaced `assets/icon.svg` and `assets/icon-180/192/512.png`; updated `widget/puff-tracker-widget.js` with responsive Small Ring (3 states), Medium Split Dashboard, offline queue, single-fill arc ribbon, and uniform native `+1 Puff` button.

## Deploy via GitHub Desktop (or Git)

1. Open GitHub Desktop (or your terminal) on the `TyrantDevil/PuffTracker` repository (`main` branch).
2. Confirm only app source files appear in the changed-file list (no backups, CSVs, or secrets).
3. Commit with a clear message (e.g., `Release Puff Tracker 1.9.7`).
4. Push to `origin/main` and wait for the **Actions** GitHub Pages deployment to finish successfully.

## Update on iPhone

### 1. App update (keeps your existing data)
1. Open Puff Tracker from your Home Screen while online.
2. When prompted, tap **Update ready → Refresh**.
3. Confirm the footer reads **`Puff Tracker 1.9.7`**.
4. Spot-check the new headings (`Spent & Saved`, `Usage Trends`, `Streaks & Milestones`, `Puff Entries`, `Pod History`, `Backup & Restore`), **Edit** on a **Pod History** row, and **Edit / Remove** on a pod cost in **Expenses**.

### 2. Pick up the new Home Screen icon & launch screen *(one-time)*
iOS freezes Home Screen icons and `apple-touch-startup-image` launch screens at the moment you tap **Add to Home Screen**—refreshing an existing icon will not replace them.
1. **Export a JSON backup first** (deleting a Home Screen web app on iOS can clear its standalone IndexedDB).
2. Delete the old **Puff Tracker** icon from your Home Screen.
3. Open `https://tyrantdevil.github.io/PuffTracker/` in **Safari** while online → **Share → Add to Home Screen** (enable **Open as Web App** if shown).
4. Restore your JSON backup if prompted, swipe the app closed in the App Switcher, and cold-launch it (with standard Display Zoom on iPhone 13 Pro Max for the `1284×2778` launch screen).

### 3. Update the optional Scriptable widget *(if you use sync)*
- **No Cloudflare Worker or D1 update is required.**
- Open **Scriptable** on your iPhone, select your existing Puff Tracker script, replace all text with the latest `widget/puff-tracker-widget.js`, and save.
- Your saved Keychain Worker URL and `SYNC_TOKEN` remain intact. Run the script once inside Scriptable to preview, then confirm tapping **+1 Puff** updates cleanly online and queues as `+N QUEUED` in Airplane Mode.
- Setting up sync for the first time? Follow [sync-worker/SETUP.md](./sync-worker/SETUP.md).

## Data and update behavior

- Database name stays **`puff-tracker-local`** and IndexedDB remains **`schemaVersion: 1`**. Updates do not wipe or reset your data.
- Service worker cache is **`puff-tracker-shell-v30`** (includes `./js/grouping.js` and `./assets/splash-13-pro-max.png`). Offline devices stay on the currently cached shell until visited online.
- **Edit Pod History** saves a recovery snapshot first, updates `updatedAt` on modified pods and puffs so sync keeps edits, leaves Today/Lifetime/Trends/widget unchanged on manual puff corrections, and keeps legacy imported pods' original record field names intact.
- Editing or removing pod costs in **Expenses** or the monthly breakdown modifies the `podPurchases` record directly (never copied into `expenses`). Removing a cost keeps the pod in **Pod History**.
- Replaced pods automatically adjust `finalPuffs` by delta when puffs are deleted, undone, moved, or synced (including late widget puffs and tombstoned deletes) while preserving manual corrections.
- Browser tests run in an isolated `puff-tracker-test-<token>` database and never touch your real tracker data.

## Run checks

With Node.js 20 or later, run both the smoke and widget suites (no packages to install):

```bash
npm test
```

- `tests/smoke-test.mjs` checks legacy migration, counts, dates, budget/jar arithmetic, 1-minute grouping, instant Undo, pod & cost edits, newest-first Pod History sorting, replaced-pod deltas (incl. `js/sync.js`), viewport/zoom/CSP rules, splash PNG metadata, and `APP_SHELL` (`puff-tracker-shell-v30`).
- `tests/widget-test.mjs` checks Scriptable invariants, 3-state ring logic, responsive sizing, offline queue retries, duplicate replay guards, day rollover, `400`/`401` handling, single-fill arc ribbons, uniform native `+1 Puff` layout, Medium fallback, and `<1.8` fallback.

For browser integration checks against real IndexedDB, open `tests/browser-test.html` from the deployed HTTPS site or a `localhost` server.
