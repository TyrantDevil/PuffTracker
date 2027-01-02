# Puff Tracker PWA (v1.9.21)

Puff Tracker is a private, offline-first iPhone PWA. By default, puff events, pod history, expenses, budgets, and settings stay strictly in IndexedDB on your device. GitHub Pages serves static app files with zero external scripts, fonts, CDNs, analytics, ads, or runtime dependencies.

An **optional** self-hosted sync API (Cloudflare Worker + D1) and Scriptable 1.8+ Home Screen widget are included if you want a live `+1 Puff` widget on your iPhone. Sync stays completely disabled unless you configure your own HTTPS Worker URL and secret token in **Settings**.

## What's included

### Today
- **Daily puff limit ring** with color-coded progress (mint under limit, gold approaching, coral at/over), **animated interior smoke** filled to `puffs ÷ limit` (with dark radial scrim so numbers stay crisp, paused automatically off-screen/hidden/other tabs, static under `prefers-reduced-motion`), remaining/limit/progress metrics, a single **Set daily limit** prompt under the ring when unset, and a non-repeating emoji + smoke burst inside the ring on every log.
- One-tap **Record puff** (plus quick Record in the bottom dock), calm non-live **`Last puff X ago`** caption below Record when idle, **instant Undo** (no confirmation dialog; removes only the newest single puff and pops a motivating non-repeating emoji in the ring with no smoke burst and an `aria-live` announcement), and optional mood/trigger tags and notes on entries.
- **Step-down quit plan** (linear daily target to your quit date, pause or adjust anytime).
- **Full-screen Craving SOS**: auto-starts a 60-second guided breathing reset on open (4-3-2-1 countdown, progress bar, Pause/Resume, and **I'm okay now** exit). A finished session ends with a bloom and confetti.
- **Rough-guess nicotine estimate** (`Nicotine today`) hidden cleanly when unconfigured, with a single **Rough guess** pill.
- Lifetime, current pod (`💨`), pods used, time since last puff, and a Saved jar teaser.

### Trends (`📊 Usage Trends` & `🔥 Streaks & Milestones`)
- Range chips: **7D, 30D, 60D, 90D, and 1Y**, with period delta merged into the trend card, a **dashed limit line** (bars mint under/at, coral over, bright mint today), and weekday labels (`Wed`..`Today`).
- Daily bars (7D/30D), **backward 7-day weekly buckets** labelled by first day (60D/90D, partial oldest bar lighter), and full-month horizontal bars (1Y, empty months before first record behind **Show all months**).
- **15-week Activity heat map** with single delegated tap-for-hourly-breakdown handler, today outline, and mint/gold/coral limit colors (4 mint shades when unset).
- **24-hour peak clock** and **Triggers** card (top 4 mood tags `%`).
- Days before your first recorded entry display **`no data`** instead of zero.
- The main chart rises each time you open Trends.
- **Looking back:** `‹ ›` steps the main chart to earlier ranges (1Y goes a calendar year at a time), the heat map to earlier weeks, and peak hours and triggers from all time to single months. The day breakdown steps day by day.
- Swipe the main chart or the heat map sideways to step back and forward too. The same works on **Monthly Budget** expenses and the year chart.
- **Streaks & Milestones:** a new badge pops up over the Today ring, flies to Trends and lights up there. The first time you open the app after a day within your limit, a flame counts your streak up.

### Spend (`💰 Spent & Saved`)
- Focused monthly budget prompt on first Spend visit (with ₹1,000 / ₹2,000 / ₹3,000 quick chips) and a monthly check-in each new month.
- **Money jar** (3D beveled coins showing **remaining** monthly budget; turns coral when over budget) and **Saved jar** (finished days under usual daily puffs × cost per puff, never below zero). When you open Spend, both move from the amounts you last saw to the current ones.
- In-app alerts at **50%, 80%, and 100%**, cost per day, month-end forecast, and calm tap-row editable expenses (whole rupees drop `.00`, delete moved inside Edit dialog).
- **Editable pod costs in Expenses & monthly breakdown:** replacement pod costs (`podPurchases`) update the single `podPurchases` record directly (never double-counts) and **Remove cost** deletes only the cost while keeping the pod in **Pod History**.
- **2026 Spending:** months with spending appear first; zero-spend months collapse behind a **Show all months** toggle. Monthly average counts only months since your first expense. The bars fill in when you scroll to them.
- **Looking back:** `‹ ›` steps **Monthly Budget** to earlier months and the year chart to earlier years. Past months are compared with your current budget, because earlier budgets are not stored. Tap the label to return to the present; every screen also opens there.
- **Your year / month story card:** opens a full-screen 5-card story (`Your YYYY` from 25 Dec–7 Jan, `Your Month` the rest of the year) with count-up numbers, growing bars, any past month or year with **Month / Year** and `‹ ›`, tap left/right, hold-to-pause, and empty-card skipping (no auto-play under `prefers-reduced-motion`).

### History & Backup (`📦 Pod Management`, `📝 Puff Entries`, `🔄 Pod History`, `💾 Backup & Restore`)
- **Pod Management** with draining **pod bottle SVG** (green `>40%`, gold `15–40%`, red `<15%`, rough days-left estimate) and **Replace pod** button.
- **Puff Entries** showing the latest 3 as calm tap-rows with day headers (`Today`, `Yesterday`, `Sun, 27 Dec`) and a **Maximize (`All`)** button that loads lazily in 7-day pages (`Show more` +14 days), for all entries or one month with `‹ ›`:
  - **1-minute display-only grouping:** rapid puffs on the same pod and local day within `< 60s` of the group's first puff appear as one row (`×N` badge, time range to the second, pod, **Edit** / **Remove**). Every tap is still stored as its own event, so totals, Trends, sync, the widget, and backups stay exact.
  - **Tag last puff** still tags the newest single puff. Group **Edit** updates mood and note across the whole group (timestamp edits stay on single puffs); **Remove** deletes the group with confirmation and per-ID sync tombstones.
- **Pod History** sorted **newest-first** by replaced date with consistent date formatting (without inventing times for date-only imported records), inline cost display (`· ₹N`), and **Edit** on every row (no Delete button):
  - **Edit Pod N** corrects puffs (`finalPuffs` only — Today, Lifetime, Trends, and the widget stay unchanged), shifts **Replaced on** (validated after start, before next replacement, not in future; updates the next pod's `startedAt` and reassigns puffs in the moved window, while any typed puff count wins), and edits/adds/clears the matching `podPurchases` record.
  - Imported legacy pods edit puffs and date only (cost hidden) while keeping their original record keys.
  - Replaced pods automatically adjust `finalPuffs` by delta on puff deletion, undo, group deletion, timestamp reassignment, and sync (including late widget puffs and tombstoned deletes) while preserving manual corrections.
- **Storage card:** an estimate of what the app keeps on the device (your data, recovery copies, the app), and a button that removes all but the newest 3 recovery copies after asking.
- JSON backup and restore, CSV export, local recovery snapshots (saved automatically before edits/restores), and a 7-day backup reminder.

### Branding, readability & iPhone Pro Max feel
- **Coin & Breath logo & launch screen:** Vector header/favicon emblem (`assets/icon.svg`), opaque RGB PNG icons (`icon-180.png`, `icon-192.png`, `icon-512.png`), and a `1284×2778` `apple-touch-startup-image` launch screen (`assets/splash-13-pro-max.png`) for iPhone 13 Pro Max (`428×926 @3x`).
- **Readable dark plum UI:** Minimum `11px` text (including SVG charts), `--muted-2: #9388B8`, 3-tier corner radii (`10px`, `16px`, `22px`, plus pills `99px` and circles `50%`), clean single-status header with optically centered title, frosted safe-area status-bar strip behind the clock and battery, and unified friendly dates (`Today`, `Yesterday`, `21 Dec`, lowercase `am/pm`).
- **One box per thing:** a card is the only box, and what is inside it is separated by space or a thin line. Cards share one outline, corner and padding, and labels, pills and buttons each have one style.
- **No accidental zoom:** All inputs and selects are at least `16px`, viewport blocks pinch/double-tap zoom (`maximum-scale=1,user-scalable=no`, `touch-action: pan-x pan-y`), and `gesturestart` is cancelled.
- **Swipe between screens:** swipe sideways to move between **Today**, **Trends**, **Spend** and **History**, or tap their tabs. The next screen follows your finger, and slides in when you tap its tab. Charts and expense lists still use a sideways swipe to look back; when they have nothing more that way, the swipe moves to the next screen.
- **Tap outside to close:** a tap on the empty space around any window closes it, like its Close button. If something in it was changed but not saved, **Keep editing** brings it back for 8 seconds. Craving SOS and the story fill the screen, so they keep their Close button. You can also pull a window down by its title. Windows grow out of what you tapped and go back into it, while the blur behind them clears.
- **Read a chart by sliding:** hold the main chart and slide to see each bar's day and puffs. Changing the range moves the bars to their new places.
- **Small header:** as **Today** scrolls, the ring shrinks into a small one at the top with today's count and what is left.
- **Errors where you can read them:** a wrong field shakes and shows the reason under it, inside the open window.
- **Safe-area, keyboard-aware dialogs:** Every dialog respects `100dvh` minus top/bottom safe areas, **Settings** is grouped into compact collapsible sections (**Daily target & feel**, **Pod cost & budget**, **Nicotine estimate**, **Home Screen widget sync**), and **Cancel / Save** stay pinned above the software keyboard via `visualViewport`.
- **Native real-tap haptics & click sound:** Transparent `<label>` + hidden `<input type="checkbox" switch>` overlays trigger real iOS Taptic feedback without double-firing. Synthesizes a `DynamicsCompressorNode`-protected speaker-tuned click near full scale with a short 2–3 kHz layer, plus an optional **Play on silent** toggle (`navigator.audioSession.type = 'playback'`, which may pause playing music). Full `prefers-reduced-motion` support throughout.

## Privacy and data behavior

- By default, all records stay in on-device IndexedDB (`puff-tracker-local`, `schemaVersion: 1`). Existing data, backups, and legacy imports continue to load without clearing records.
- What you last saw (jar amounts, the day your streak was last shown and badges waiting to light up) is kept in the browser's local storage, so each animation plays once. In a new month, the Money jar empties and fills again the first time you look. It is not part of backups or sync.
- **Strict CSP:** `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://*.workers.dev; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'`.
- If you enable **Home Screen widget sync**, your puff events, optional mood/note tags, pod timeline (including `updatedAt` and `finalPuffs`), and daily limit are synced to **your own** Cloudflare D1 database over HTTPS using a Bearer token stored only in local IndexedDB and Scriptable Keychain. Expenses and budgets never leave the device.
- Legacy daily totals remain aggregate records; historical times are never invented. Reimporting the same legacy file is fingerprinted to avoid duplicates.
- Restoring a JSON backup saves a local recovery snapshot first. Keep personal backups, CSV exports, `JUULTracker.json`, `wrangler.toml`, and secret tokens out of this public repository.

## Optional Home Screen widget & sync

1. Deploy your private Cloudflare Worker + D1 API using [sync-worker/SETUP.md](./sync-worker/SETUP.md).
2. In **Puff Tracker → Settings → Home Screen widget sync**, enter your deployed HTTPS Worker URL and `SYNC_TOKEN`, tap **Save settings**, and tap **Sync now**.
3. Copy [widget/puff-tracker-widget.js](./widget/puff-tracker-widget.js) into **Scriptable (1.8+, iOS 17+)** on your iPhone, run it once inside Scriptable to save your URL and token into **Keychain**, then add a Small (or Medium) Scriptable widget to your Home Screen and set **When Interacting → Run Script**.
4. Widget highlights:
   - Responsive **Small (2×2) 3-state progress ring** (mint on track, gold near limit ≥75%, coral at/over limit with soft edge glow, calm `0/0` Quit day, and unset-limit states) plus automatic **Medium (4×2) Split Dashboard** via `config.widgetFamily`.
   - Adapts cleanly across SE/mini (`141pt`), 6.1" (`155pt`), and Pro Max (`170pt`) plus 3- and 4-digit counts, with the local Concept 4 mini emblem and sync-status dot (**mint** live, **gold** offline/queued, **coral** auth error).
   - Fast `4.5s` timeout, Keychain offline pending queue (`+N QUEUED`, `2m` retry refresh), duplicate intent-ID guard, clean day rollover, and single-fill smooth arc ribbon (no glow overlaps).
   - Uses Scriptable's native uniform `+1 Puff` button (runs without opening any app); no Cloudflare changes are required to update from earlier widget versions.
5. *(Optional CSP hardening)* Replace `https://*.workers.dev` in `index.html` with your exact Worker origin once deployed.

## Run checks

No packages need to be installed. With Node.js 20 or later, run the full check suite from this folder:

```bash
npm test
```

- `tests/smoke-test.mjs` validates legacy migration, counts, dates, budget/jar arithmetic, step-down plans, streaks, trend ranges, heat map, 24h peak clock & triggers, draining pod bottle, ring smoke pause, full-screen SOS, Your year/month story, 1-minute puff grouping, instant Undo, pod & pod-cost edits, newest-first Pod History sorting, replaced-pod delta adjustments (incl. `applyServerSync`), viewport/zoom/CSP rules, `16px` input sizing, launch-screen metadata, and the `APP_SHELL` (`puff-tracker-shell-v44`) cache list.
- `tests/widget-test.mjs` validates Scriptable header/invariants, 3-state ring logic, responsive iPhone sizing, offline queue retries, duplicate replay guards, day rollover, `400`/`401` handling, single-fill arc ribbons, uniform native button layout, Medium fallback, and `<1.8` URL fallback.

To run the browser suite against real IndexedDB (in an isolated `puff-tracker-test-*` database that never touches your real data), open `tests/browser-test.html` over HTTPS or `localhost`.

## Update GitHub Pages

Repository: `TyrantDevil/PuffTracker` — deployed at `https://tyrantdevil.github.io/PuffTracker/` (service-worker cache: `puff-tracker-shell-v44`).

1. Export a JSON backup from your installed iPhone app first.
2. Commit and push only app source files (never personal backups, `JUULTracker.json`, CSVs, recovery codes, or personal `wrangler.toml`).
3. Wait for the **Actions** Pages deployment to complete.
4. Open the app on iPhone while online and tap **Update ready → Refresh** when prompted (do not delete website data unless you already exported a backup).
5. To pick up a changed Home Screen icon or launch screen, export a backup first, remove the old icon, re-add from Safari, and restore your backup if prompted.

## Install on iPhone

1. Open `https://tyrantdevil.github.io/PuffTracker/` in Safari while online.
2. Tap **Share → Add to Home Screen** (enable **Open as Web App** if shown).
3. Launch Puff Tracker from the Home Screen icon.
4. Optionally import an existing `JUULTracker.json`, then export a Puff Tracker JSON backup to Files.

## iPhone Pro Max checklist

- [ ] Confirm footer shows **`🔒 Private by design · Puff Tracker 1.9.21`**.
- [ ] Pinch and double-tap → screen does not zoom.
- [ ] Open **Settings**, **Pod replacement**, **Edit Pod**, and **Add / Edit expense** → tapping any input never zooms, dialog top stays below the notch, and **Cancel / Save** stay visible above the keyboard.
- [ ] Tap **Record puff** (dashboard & bottom dock) → adds **+1** only with ripple, deep press, quick shake, and loud click sound; **Undo** removes 1 puff instantly with a motivating ring emoji (no confirm dialog, no smoke burst).
- [ ] Log rapid puffs within 1 minute → grouped as one `×N` row in **Puff Entries** (mood/note edit applies to the group; time edits stay on single puffs).
- [ ] Edit a pod in **Pod History** (puffs, replaced date/time, cost) and edit/remove a pod cost from **Expenses** → changes stay synced without double-counting, and removing a cost keeps the pod.
- [ ] Turn on Silent mode and toggle **Play on silent** in Settings → click plays audibly (note: may pause music).
- [ ] Test **Spend** jars (Money jar = remaining budget, Saved jar = finished days), **2026 spending** (**Show all months** toggle), and **Trends** (`7D`–`1Y`).
- [ ] Enable Airplane Mode, reopen the Home Screen app, and log a puff offline.
- [ ] *(If sync enabled)* Tap **+1 Puff** on the Scriptable widget online and offline → updates cleanly, queues offline as `+N QUEUED`, never double-counts on retry, and syncs onto the pod active at that time.
- [ ] Cold-launch from a freshly added Home Screen icon (standard Display Zoom) to confirm the `1284×2778` launch screen.
- [ ] Export a JSON backup and keep it outside the repository.

Puff Tracker is a personal usage logger, not a medical device, clinical diagnostic tool, or cessation-treatment system. Any nicotine estimates are rough guesses based solely on pod strength and puffs per pod.
