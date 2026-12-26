# Puff Tracker PWA

A private, offline-first, static Progressive Web App. It has no Python server, login, analytics, hosted database, external JavaScript, or third-party scripts. Puff events and settings are stored in IndexedDB on the device. The static website host serves application files only.

## What is included

- Today, lifetime, current-pod, and pods-used totals.
- Atomic IndexedDB updates for puff events; one app click handler records one event, and each event has a unique ID.
- Undo the most recently recorded puff.
- Edit or delete timestamped puff events. The event list initially shows the latest 20 and can load older entries.
- Local event timestamps, time since the latest event, and peak hours based only on timestamped events.
- Seven-day and 30-day trend charts. Imported daily totals remain aggregate totals.
- Optional daily limit with a progress ring.
- Optional default cost per pod; pod replacement can record a purchase cost. Weekly and current-calendar-month spending include pod purchases and manually logged expenses.
- Monthly budget target in INR, a spending progress ring, remaining-budget calculation, and a recent expense ledger. Add expenses with category, amount, date, and optional note; individual manual expenses can be removed.
- Pod history and replacement records.
- Full JSON backup/restore, CSV export, local recovery snapshots, and a seven-day backup reminder.
- Offline application shell using a service worker.

## Data model and migration

The importer accepts the old `JUULTracker.json` structure with fields such as `date`, `daily_puffs`, `lifetime_puffs`, `current_pod_puffs`, `pods_used`, `daily_history`, and `pod_history`.

Legacy counters are stored as aggregate baselines. They are not turned into individual puff events and no historical times are invented. New puff actions create individual events with timestamps. When a legacy JSON file is imported, date totals are merged using the higher total for a date (rather than added), cumulative lifetime and pod baselines are retained using the higher imported baseline, pod history is deduplicated, and the selected source is fingerprinted to prevent the same file being imported twice.

Importing a legacy file merges its old information with the current local data. Restoring a Puff Tracker JSON backup replaces the current data only after confirmation; the current state is snapshotted first.

## Project structure

```text
puff-tracker/
├── index.html
├── manifest.webmanifest
├── service-worker.js
├── .nojekyll
├── package.json
├── README.md
├── css/
│   └── styles.css
├── js/
│   ├── app.js
│   ├── backup.js
│   ├── charts.js
│   ├── database.js
│   ├── migration.js
│   ├── puff-engine.js
│   ├── settings.js
│   ├── statistics.js
│   └── ui.js
├── assets/
│   ├── icon.svg
│   ├── icon-180.png
│   ├── icon-192.png
│   └── icon-512.png
└── tests/
    └── smoke-test.mjs
```

## Run the tests

This project has no runtime dependencies. With Node.js 20+:

```bash
npm test
```

The smoke tests check legacy migration parsing, preservation of aggregate history, count calculations, event-only peak-hour data, 7/30-day series, and invalid date/count rejection. They do not replace testing in Safari on a physical iPhone.

## Free static hosting with GitHub Pages

GitHub Pages publishes static HTML, CSS, JavaScript, images, and the service worker. A public repository is available on GitHub Free. The app itself does not connect to GitHub after loading and does not send your tracking data to GitHub.

1. Create a **new public repository** on GitHub, for example `puff-tracker`.
2. Upload the **contents** of this folder to the repository root. Do not upload your personal `JUULTracker.json`, downloaded backups, or exported CSV files.
3. Open the repository's **Settings → Pages**.
4. Under **Build and deployment**, choose **Deploy from a branch**.
5. Select branch `main` and folder `/(root)`, then save.
6. Wait for the Pages deployment to complete. Your site URL will look like `https://YOUR-USERNAME.github.io/puff-tracker/`.
7. In the repository's Pages settings, make sure HTTPS is enabled where the option is shown.

A GitHub account is needed to publish the site, but Puff Tracker itself has no login or account connection. The repository contains the app code only. Keep personal JSON and CSV backups outside the repository.

## Install on iPhone

1. Open the published HTTPS URL in **Safari** on the iPhone.
2. Wait for the page to finish loading once while online. This allows the service worker to install and cache the app shell.
3. Tap Safari's **Share** button.
4. Choose **Add to Home Screen**. If offered, enable **Open as Web App**, then tap **Add**.
5. Launch **Puff Tracker** from the new Home Screen icon.
6. In the app, choose **Import / restore JSON** and select your current `JUULTracker.json` from Files. Choose the latest copy from your iPhone if it contains more recent totals than the file originally shared in this chat. The legacy importer merges aggregate values and does not create fake timestamps.
7. Immediately choose **Export JSON backup** and save the downloaded backup to Files. Repeat backups regularly; the reminder appears after seven days or if you have not exported yet.

## Offline and device storage behavior

- After the first successful online load and service-worker installation, the app shell can open offline.
- Puff entries, settings, imports, and pod costs are written to IndexedDB on the device. No remote API is used.
- The app recomputes today's total from the current local date and stored date-keyed totals. A 30-second refresh updates an open page around midnight; returning to the app after iOS suspends it also refreshes the displayed date and counts. iOS may suspend web apps in the background, so no browser app can guarantee a background script runs at the exact instant of midnight.
- Data is specific to the browser/app storage origin and device. Removing website data or losing the device can remove local records. Use JSON backups; hosting is not a backup or sync service.
- Installing from Safari and later changing the site URL/origin can create a separate local database. Import your latest backup if the site address changes.

## Data integrity notes

- Puff increments occur in a single IndexedDB read-write transaction. The UI serializes button actions and uses one click listener; it does not send a network request.
- JSON is validated before legacy merge or full-backup restore. Invalid imports leave existing data unchanged.
- Full backup restore snapshots the current validated state before replacement. A limited set of local recovery snapshots is retained in IndexedDB. A checkpoint is also created after the first new puff, every 25 recorded puff events, and before undo, edit, delete, or pod replacement actions.
- Imported strings are rendered with text nodes, not `innerHTML`.
- CSV export includes timestamped events, imported daily aggregate rows, pod replacement records, and recorded pod purchases.
- Costs are optional and recorded only when an amount is supplied (the default value is prefilled when configured). Manual expense records and the monthly budget target are included in JSON backups and CSV exports. Older local database records are normalized with empty expense history and an unset monthly budget, without clearing puff records.

## Test checklist

### Counting and edits
- [ ] Tap Record puff once; Today, Lifetime, and Current pod each increase by one.
- [ ] Tap twice deliberately; exactly two event records are saved.
- [ ] Refresh or close/reopen the app; counters remain the same.
- [ ] Undo last removes one latest timestamped puff and updates counts.
- [ ] Edit a puff entry's time; the date-based chart and peak-hour calculation update.
- [ ] Delete an entry; totals recalculate.

### Pod replacement, expenses and budget
- [ ] Replace the pod; old pod is archived with its puff count and new pod starts at zero.
- [ ] Enter a pod price; weekly/monthly spend includes that purchase.
- [ ] Leave price blank; no purchase expense is recorded.
- [ ] Set a monthly budget and verify its remaining amount and progress indicator.
- [ ] Add a manual expense with category, date, and note; monthly spent updates.
- [ ] Delete a manual expense; monthly spent and remaining budget recalculate.
- [ ] Confirm pod purchases and manual expenses are both included once, without double counting.

### Date, import, and backup
- [ ] Keep the app open across local midnight; Today rolls to the new date while Lifetime and Current pod remain intact.
- [ ] Import legacy JSON; aggregate daily totals and pod history remain visible, with no fabricated event times.
- [ ] Import the same legacy file again; no duplicate baseline is added.
- [ ] Import invalid JSON; current data remains unchanged.
- [ ] Export JSON, change data, restore the backup; the original state returns and a pre-restore recovery snapshot is kept.
- [ ] Export CSV; rows distinguish timestamped events from legacy aggregate totals.

### Offline
- [ ] Load the app while online and wait for the service worker to install.
- [ ] Enable Airplane Mode and reopen Puff Tracker from the Home Screen.
- [ ] Record a puff offline, close/reopen the app, and verify the count persists.

## Important limitations

This is a personal usage logger, not a measure of nicotine absorbed or a health assessment. Historical daily totals cannot yield individual event times, time-between-event values, or peak hours; those insights accumulate only for entries recorded after migration. iOS controls background execution and local storage lifecycle, so keep regular JSON backups.
