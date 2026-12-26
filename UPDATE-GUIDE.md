# Puff Tracker 1.1 — Update guide

This release adds a monthly budget and manual expense ledger. It is designed to update the existing `TyrantDevil/PuffTracker` GitHub Pages repository without changing its URL.

## Before updating

1. Open Puff Tracker on the iPhone.
2. Export a JSON backup from **Backup & restore** and save it in Files.
3. Do not delete Safari website data, the Home Screen app, or IndexedDB.

## Files changed in this release

Replace these files at the same paths in the existing repository:

```text
index.html
manifest.webmanifest
service-worker.js
package.json
README.md
UPDATE-GUIDE.md
css/styles.css
js/app.js
js/backup.js
js/database.js
js/puff-engine.js
js/settings.js
js/statistics.js
js/ui.js
tests/smoke-test.mjs
```

The `assets/`, `js/charts.js`, and `js/migration.js` files are unchanged. Keep them in the repository.

## GitHub update

### Recommended: GitHub Desktop

1. Download and extract the complete `puff-tracker-pwa.zip`.
2. Open GitHub Desktop and select **File → Clone repository**.
3. Clone `TyrantDevil/PuffTracker` to your computer.
4. Copy the *contents* of the extracted `puff-tracker` folder into the cloned repository folder, allowing the operating system to replace files with the same names. Do not create a nested `puff-tracker/puff-tracker` folder.
5. Review the changed files in GitHub Desktop.
6. Commit with message `Add monthly budget and expense tracking`.
7. Click **Push origin**.

### GitHub website alternative

For each changed file, open it in the repository, select the pencil **Edit this file** action, replace its contents with the matching file from the extracted project, and commit. For a binary/asset replacement, use **Add file → Upload files**. Do not upload any personal `JUULTracker.json`, backup JSON, or CSV export.

## Verify deployment

1. Open the repository's **Actions** tab and wait for the Pages deployment to finish successfully.
2. Open `https://tyrantdevil.github.io/PuffTracker/` in Safari.
3. Close and reopen the installed Home Screen app while online. The service worker cache name is bumped to `puff-tracker-shell-v2`, which makes the browser install the updated app shell.
4. Check that the old puff totals still appear.

## New monthly budget feature

- Open **Settings** to set a monthly budget in INR.
- Choose **Add expense** in the Monthly budget section to add an amount, category, date, and optional note.
- Expenses and pod purchases recorded during pod replacement are both included in weekly and current-month totals.
- Do not log the same pod purchase twice: the pod replacement form already records its cost when supplied.
- Recent manual expense rows can be removed. The removal saves a local recovery snapshot first.
- The monthly target is a preference; it is not a hard spending limit.

## Storage compatibility

This release extends the existing IndexedDB state with optional `expenses` and `settings.monthlyBudgetPaise` fields. Existing version-1 local records and backups are accepted and normalized with an empty expense list and no monthly budget. Puff events, imported aggregate counts, pod history, and pod purchases are not intentionally reset or migrated into invented timestamps.

The app remains local-first. GitHub Pages hosts the application code only; expense records and budgets remain in IndexedDB on the iPhone. Export JSON backups regularly.
