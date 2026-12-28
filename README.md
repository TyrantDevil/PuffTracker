# Puff Tracker PWA (v1.9.7)

Puff Tracker is a private, offline-first iPhone PWA. By default, puff events, pod history, expenses, budgets, and settings stay strictly in IndexedDB on your device. GitHub Pages serves static app files with zero external scripts, fonts, CDNs, analytics, ads, or runtime dependencies.

An **optional** self-hosted sync API (Cloudflare Worker + D1) and Scriptable 1.8+ Home Screen widget are included if you want a live `+1` widget on your iPhone. Sync stays completely disabled unless you configure your own HTTPS Worker URL and secret token in **Settings**.

## What's included

### Today
- **Daily puff limit ring** with color-coded progress (mint under limit, gold approaching, coral at/over), remaining/limit/progress metrics, and a non-repeating emoji + smoke burst inside the ring on every log.
- One-tap **Record puff** (plus quick Record in the bottom dock), **Undo**, and optional mood/trigger tags and notes on entries.
- **Step-down quit plan** (linear daily target to your quit date, pause or adjust anytime).
- **Craving SOS**: 60-second guided breathing timer.
- **Rough-guess nicotine estimate** from pod mg/mL and volume (explicitly labelled as a non-medical rough guess).
- Lifetime, current pod (`💨`), pods used, time since last puff, and a Saved jar teaser.

### Trends
- Range chips: **7D, 30D, 60D, 90D, and 1Y**, each compared against the previous period.
- Daily bars (7D/30D), weekly buckets (60D/90D), and full-month horizontal bars (1Y).
- Days before your first recorded entry display **`no data`** instead of zero.
- Tap any daily bar for an **hourly breakdown** modal.
- **Streaks & milestone badges** with confetti celebrations, peak hours, and quick spending glance.

### Spend
- Focused monthly budget prompt on first Spend visit (with ₹1,000 / ₹2,000 / ₹3,000 quick chips) and a monthly check-in each new month.
- **Money jar** (3D beveled coins showing **remaining** monthly budget; turns coral when over budget) and **Saved jar** (finished days under usual daily puffs × cost per puff, never below zero).
- In-app alerts at **50%, 80%, and 100%**, cost per day, month-end forecast, editable manual expenses, and full **January–December** horizontal spending bars (tap a month to inspect/edit its expenses).
- Monthly average counts only months since your first expense.
- **Month recap card** summarizing spend vs budget, total puffs, and best streak.

### History & Backup
- **Pod management** with replacement confirmation, optional pod cost, and archived pod history.
- **Puff entries** showing the latest 3 with a **Maximize (`All`)** button for full-screen edit and delete.
- JSON backup and restore, CSV export, local recovery snapshots, and a 7-day backup reminder.

### iPhone Pro Max feel, haptics & sound
- **No accidental zoom**: all inputs and selects are at least `16px`, viewport blocks pinch/double-tap zoom (`maximum-scale=1,user-scalable=no`, `touch-action: pan-x pan-y`), and `gesturestart` is cancelled.
- **Safe-area, keyboard-aware dialogs**: every dialog respects `100dvh` minus top/bottom safe areas, **Settings** is grouped into compact collapsible sections (**Daily target & feel**, **Pod cost & budget**, **Nicotine estimate**, **Home Screen widget sync**), and **Cancel / Save** stay pinned above the software keyboard via `visualViewport`.
- **Native real-tap haptics**: transparent `<label>` + hidden `<input type="checkbox" switch>` overlays on tappable controls so your genuine tap triggers iOS Taptic feedback without double-firing.
- **Loud speaker-tuned click sound**: `DynamicsCompressorNode`-protected Web Audio click near full scale with a short 2–3 kHz layer, plus an optional **Play on silent** toggle (`navigator.audioSession.type = 'playback'`, which may pause playing music).
- Deeper press squish, larger tap ripples, quick screen shake, Web Animations transitions, and full `prefers-reduced-motion` support.

## Privacy and data behavior

- By default, all records stay in on-device IndexedDB (`puff-tracker-local`, `schemaVersion: 1`). Existing data, backups, and legacy imports continue to load without clearing records.
- **Strict CSP**: `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://*.workers.dev; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
- If you enable **Home Screen widget sync**, your puff events, optional mood/note tags, pod timeline, and daily limit are synced to **your own** Cloudflare D1 database over HTTPS using a Bearer token stored only in local IndexedDB and Scriptable Keychain. Expenses and budgets never leave the device.
- Legacy daily totals remain aggregate records; historical times are never invented. Reimporting the same legacy file is fingerprinted to avoid duplicates.
- Restoring a JSON backup saves a local recovery snapshot first. Keep personal backups, CSV exports, `JUULTracker.json`, `wrangler.toml`, and secret tokens out of this public repository.

## Optional Home Screen widget & sync

1. Deploy your private Cloudflare Worker + D1 API using [sync-worker/SETUP.md](./sync-worker/SETUP.md).
2. In **Puff Tracker → Settings → Home Screen widget sync**, enter your deployed HTTPS Worker URL and `SYNC_TOKEN`, tap **Save settings**, and tap **Sync now**.
3. Copy [widget/puff-tracker-widget.js](./widget/puff-tracker-widget.js) into **Scriptable (1.8+, iOS 17+)** on your iPhone, run it once inside Scriptable to save your URL and token into **Keychain**, then add a Small (or Medium) Scriptable widget to your Home Screen and set **When Interacting → Run Script**.
4. The widget renders a responsive **3-state progress ring** (mint on track, gold near limit, coral at/over limit with edge glow) across SE/mini, 6.1", and Pro Max sizes (plus a Medium split dashboard), shows the Concept 4 emblem and live/offline sync dot, queues offline `+1` taps with automatic retry, and deduplicates by unique event ID so retries never double count.
5. *(Optional CSP hardening)* Replace `https://*.workers.dev` in `index.html` with your exact Worker origin once deployed.

## Run checks

No packages need to be installed. With Node.js 20 or later, run the smoke tests from this folder:

```bash
npm test
```

The smoke tests validate legacy migration, counts, dates, budget/jar arithmetic, step-down plans, streaks, trend ranges, viewport/zoom/CSP rules, `16px` input sizing, sync URL enforcement, active-pod-at-timestamp assignment, tombstone deletes, and the `APP_SHELL` cache list. The widget test suite (`tests/widget-test.mjs`) validates Scriptable invariants, 3-state ring logic, responsive iPhone sizing, offline queue retries, duplicate replay guards, day rollover, and `400`/`401` handling.

To run the browser suite against real IndexedDB (in an isolated `puff-tracker-test-*` database that never touches your real data), open `tests/browser-test.html` over HTTPS or `localhost`.

## Update GitHub Pages

Repository: `TyrantDevil/PuffTracker` — deployed at `https://tyrantdevil.github.io/PuffTracker/` (service-worker cache: `puff-tracker-shell-v30`).

1. Export a JSON backup from your installed iPhone app first.
2. Commit and push only app source files (never personal backups, `JUULTracker.json`, CSVs, recovery codes, or personal `wrangler.toml`).
3. Wait for the **Actions** Pages deployment to complete.
4. Open the app on iPhone while online and tap **Update ready → Refresh** when prompted (do not delete website data or remove the Home Screen app).

## Install on iPhone

1. Open `https://tyrantdevil.github.io/PuffTracker/` in Safari while online.
2. Tap **Share → Add to Home Screen** (enable **Open as Web App** if shown).
3. Launch Puff Tracker from the Home Screen icon.
4. Optionally import an existing `JUULTracker.json`, then export a Puff Tracker JSON backup to Files.

## iPhone Pro Max checklist

- [ ] Confirm footer shows **`Puff Tracker 1.9.7`**.
- [ ] Pinch and double-tap → screen does not zoom.
- [ ] Open **Settings**, **Pod replacement**, and **Add expense** → tapping any input never zooms, dialog top stays below the notch, and **Cancel / Save** stay visible above the keyboard.
- [ ] Tap **Record puff** (dashboard & bottom dock) → adds **+1** only with ripple, deep press, quick shake, and loud click sound.
- [ ] Turn on Silent mode and toggle **Play on silent** in Settings → click plays audibly (note: may pause music).
- [ ] Test **Spend** jars (Money jar = remaining budget, Saved jar = finished days), 2026 monthly bars, and **Trends** (`7D`–`1Y`).
- [ ] Enable Airplane Mode, reopen the Home Screen app, and log a puff offline.
- [ ] *(If sync enabled)* Tap **+1 Puff** on the Scriptable widget → updates without opening the app, retries never double count, and returning to Puff Tracker syncs it onto the pod active at that time.
- [ ] Export a JSON backup and keep it outside the repository.

Puff Tracker is a personal usage logger, not a medical device, clinical diagnostic tool, or cessation-treatment system. Any nicotine estimates are rough guesses based solely on pod strength and puffs per pod.
