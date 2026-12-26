# Puff Tracker PWA

Puff Tracker is a private, offline-first iPhone PWA. Puff events, pod history, expenses, budgets, and settings stay in IndexedDB on the device. GitHub Pages serves static app files; the app has no login, backend, cloud sync, analytics, advertising, external scripts, or runtime dependencies.

## What it does

- One-tap puff logging, undo, and editable timestamped entries.
- Today, lifetime, current-pod, and pods-used counts.
- Seven-day and 30-day local-date charts, time since the latest event, and peak hours from timestamped events.
- Optional daily limit and INR budget tracking.
- Pod replacement history, optional pod purchase costs, and manually recorded expenses.
- JSON backup and restore, CSV export, local recovery snapshots, and a backup reminder.
- A fixed bottom navigation bar, iPhone safe-area spacing, reduced-motion support, and an update prompt for newly cached app versions.

The App Store reference informed broad interaction goals such as quick logging, clear daily progress, and readable history. Puff Tracker keeps its own name, icon, colors, and screen design.

## Privacy and data behavior

- All puff, pod, expense, budget, and preference records remain in on-device IndexedDB.
- Runtime app requests are limited to same-origin app-shell files and service-worker operation. No analytics or tracking requests are made.
- The PWA keeps the existing `puff-tracker-local` database name and schema version 1. This release does not clear or replace existing records as part of a visual update.
- Legacy daily totals remain aggregate records. Historical times are never invented; event-level insights use individually timestamped entries only.
- Legacy JSON imports merge by date and cumulative baseline. Reimporting the same file is fingerprinted. Restoring a Puff Tracker backup replaces data only after confirmation and saves a recovery snapshot first.
- iOS may suspend background work. The visible app recalculates on resume and while open; it does not promise a background task at midnight.
- Device and browser storage can be removed by iOS or by deleting website data. Keep optional JSON backups in Files, outside the public repository.

## Run checks

No packages need to be installed. With Node.js 20 or later, run the smoke tests from this folder:

```bash
npm test
```

The browser checks exercise the real UI and IndexedDB in a fresh, randomized database whose name begins `puff-tracker-test-`. Open `tests/browser-test.html` over HTTPS or from `localhost`; it never opens the regular tracker database. It checks one tap per event, queued deliberate taps, transaction rollback, legacy merge behavior, and the installed service-worker cache. The offline launch check still needs an iPhone Safari run because browser tools cannot reproduce iOS Home Screen lifecycle behavior.

## Update the existing GitHub Pages site

The intended repository is `TyrantDevil/PuffTracker`, deployed at `https://tyrantdevil.github.io/PuffTracker/`. This release updates that repository in place and keeps its URL. Keep the existing `main` branch ruleset and Pages configuration.

### Before copying files

1. Open the installed Puff Tracker app while online.
2. Export a JSON backup and save it to Files.
3. Keep personal `JUULTracker.json`, JSON backups, and CSV exports out of the repository.

### GitHub Desktop steps

1. Open GitHub Desktop and choose **File → Clone repository**.
2. Select `TyrantDevil/PuffTracker` and clone it to your computer.
3. Open the delivered `PuffTracker-v1.2` folder. Copy its project contents into the cloned repository root and allow replacement of matching files. Copy the `tests/browser-test.html` and `tests/browser-test.js` files too. Do not copy this folder as a nested directory, and do not remove the clone's `.git` folder.
4. Do not add `AI-HANDOFF.md`, private JSON files, backups, or CSV exports. The handoff is project context, not part of the public PWA.
5. In GitHub Desktop, confirm the changed-file list matches `UPDATE-GUIDE.md`. Commit with `Release Puff Tracker 1.2 iPhone interface and offline updates`, then choose **Push origin**.
6. Wait for the Pages deployment in the repository's **Actions** tab. Do not change the repository URL or Pages branch/folder settings.
7. On the iPhone, open `https://tyrantdevil.github.io/PuffTracker/` in Safari while online, then close all Puff Tracker Safari tabs and fully close the installed app. Reopen the Home Screen app and check that existing counts and history still appear. The older v1.1 app cannot show the new update prompt; once v1.2 is active, later releases can offer **Update ready → Refresh**.

The release changes static files only. Do not clear Safari website data, delete the Home Screen app, or delete IndexedDB to install an update. An offline device keeps its current cached version until it reconnects and installs the update. For this one-time v1.1 to v1.2 transition, closing old app clients lets the waiting service worker take over; future releases can use the in-app update prompt.

## Install on iPhone

1. Open the HTTPS site in Safari and let the first load finish while online.
2. Tap **Share → Add to Home Screen**. If Safari offers **Open as Web App**, enable it.
3. Launch Puff Tracker from the Home Screen icon.
4. If you need to migrate existing data, select the latest `JUULTracker.json` from Files, then export a Puff Tracker JSON backup.

## Manual iPhone checklist

- [ ] Tap the dashboard and bottom-bar **Record** actions; each tap adds one puff and the count remains after reopening.
- [ ] Verify bottom navigation, dialogs, charts, and controls at the iPhone screen size and with VoiceOver.
- [ ] Check that the optional daily limit starts unset and that the seven-day and 30-day chart labels are legible.
- [ ] Import the latest legacy JSON and confirm daily totals and pod history remain aggregate.
- [ ] Export JSON and CSV, then save the files outside the repository.
- [ ] Load the app online, wait for the service worker, enable Airplane Mode, reopen the Home Screen app, and record a puff.
- [ ] Reconnect after deployment and confirm the update notice loads the new app while existing data remains.

Puff Tracker is a personal usage logger, not a medical device, nicotine-absorption estimator, diagnostic tool, or cessation-treatment system.
