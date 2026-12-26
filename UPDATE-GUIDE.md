# Puff Tracker 1.2 update guide

This update refreshes the iPhone interface, adds clearer chart axes and section navigation, and lets the owner choose when an installed PWA takes a service-worker update. It keeps the existing GitHub Pages URL and IndexedDB schema.

## Before updating

1. Open Puff Tracker on the iPhone while online.
2. Export a JSON backup and save it to Files.
3. Do not delete Safari website data, the Home Screen app, or IndexedDB.

## Files to replace or add

Replace these files at the same paths in `TyrantDevil/PuffTracker`:

```text
index.html
manifest.webmanifest
service-worker.js
package.json
README.md
UPDATE-GUIDE.md
css/styles.css
js/app.js
js/charts.js
js/database.js
js/ui.js
tests/smoke-test.mjs
```

Add these new browser test files:

```text
tests/browser-test.html
tests/browser-test.js
```

Keep the existing `assets/`, `.gitignore`, `.nojekyll`, `js/backup.js`, `js/migration.js`, `js/puff-engine.js`, `js/settings.js`, and `js/statistics.js` files. Do not add `AI-HANDOFF.md`, personal JSON, JSON backups, or CSV exports to the public repository.

## GitHub Desktop deployment

1. Open GitHub Desktop and clone the existing repository `TyrantDevil/PuffTracker` if it is not already cloned.
2. Copy the contents of the delivered `PuffTracker-v1.2` folder into the clone's repository root. Allow the files above to be replaced and add the two new browser test files. Do not create a nested `PuffTracker-v1.2` folder.
3. Review the changed-file list. Keep the existing remote, `main` branch ruleset, and Pages deployment settings.
4. Commit as `Release Puff Tracker 1.2 iPhone interface and offline updates`.
5. Choose **Push origin**. The repository's existing Pages deployment should publish from `main`.
6. Open the repository's **Actions** tab and wait for the Pages deployment to finish successfully.
7. On iPhone Safari, open `https://tyrantdevil.github.io/PuffTracker/` while online, then close all Puff Tracker Safari tabs and fully close the installed app. Reopen the Home Screen app and verify existing totals, events, pod history, budget, and settings. The v1.1 app has no update prompt, so this one-time close/reopen lets its waiting v3 worker take over. After v1.2 is active, later releases can use **Update ready → Refresh**.

## Data and update behavior

- `puff-tracker-local` stays the database name and IndexedDB remains schema version 1. The release does not clear the database or replace it during an update.
- The database recovery path also normalizes older valid snapshots before restoring them. This retains the additional recovery fix present on the current GitHub `main` branch.
- Cache version changes to `puff-tracker-shell-v3`. The new app shell installs alongside the active one. For this first v1.1-to-v1.2 update, close old app clients so the waiting v3 worker can take over; the old v1.1 UI cannot display a Refresh prompt. The v1.2 app can show **Update ready** and activate later waiting workers after the owner taps **Refresh**.
- An offline device keeps using its current cached release. It needs an online visit to download and install the update.
- Existing legacy aggregate totals, event timestamps, pod records, expenses, and settings keep their current meanings. No historical event times are synthesized.
- Browser checks use a new database named `puff-tracker-test-<random token>`. They do not open the regular tracker database. Offline behavior still needs the manual Airplane Mode check on an iPhone.

## Run checks

With Node.js 20 or later, run the dependency-free smoke suite:

```bash
npm test
```

For browser integration checks, open `tests/browser-test.html` from the deployed HTTPS site or a `localhost` server. The page loads Puff Tracker in an isolated database and checks tap counting, queued taps, transaction rollback, aggregate import, and the installed offline shell cache.
