import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createDefaultState, DB_NAME, validateAppState, localDateKey } from '../js/database.js';
import { parseLegacyJSON, validateBackupObject } from '../js/migration.js';
import { getCounts, countPuffs, getDailySeries, getPeakHours, getCurrentPodPuffs, getSpendSummary, getYearlySpendSummary, getMoneyJarSummary, getSavedJarSummary, getMonthExpenses, getFirstRecordDate } from '../js/statistics.js';
import { getQuitPlanProgress, getEffectiveDailyLimit, getPeriodComparison, getHourlyBreakdown, getNicotineEstimate, getStreaksAndBadges } from '../js/features.js';
import { normalizeSyncUrl, findActivePodIdForTimestamp, buildSyncPayload, applyServerSync } from '../js/sync.js';
import { groupPuffs, formatGroupTimeRange } from '../js/grouping.js';

assert.equal(DB_NAME, 'puff-tracker-local', 'Node tests use the production DB name only as a constant; they never open it.');

const legacy = {
  date: '2026-12-26',
  daily_puffs: 4,
  lifetime_puffs: 120,
  current_pod_puffs: 12,
  pods_used: 3,
  daily_history: { '2026-12-24': 8, '2026-12-25': 5 },
  pod_history: [{ pod_number: 1, puffs: 44, changed_on: '2026-12-20T12:00:00+05:30' }]
};
const parsed = parseLegacyJSON(legacy);
assert.equal(parsed.legacy.lifetimePuffs, 120);
assert.equal(parsed.legacy.currentPodPuffs, 12);
assert.equal(parsed.legacy.dailyTotals['2026-12-26'], 4);
assert.equal(parsed.legacy.dailyTotals['2026-12-25'], 5);
assert.equal(parsed.legacy.podHistory.length, 1);
assert.equal('events' in parsed, false, 'legacy aggregates must not be converted into timestamped events');
assert.equal((await validateBackupObject(legacy)).kind, 'legacy');

const state = createDefaultState();
const testToday = localDateKey();
const testTimestamp = new Date().toISOString();
const testDailyTotals = { ...parsed.legacy.dailyTotals, [testToday]: 4 };
if (testToday !== '2026-12-25') testDailyTotals['2026-12-25'] = 5;
state.legacy = {
  lifetimePuffs: parsed.legacy.lifetimePuffs,
  dailyTotals: testDailyTotals,
  podHistory: parsed.legacy.podHistory,
  podsUsed: parsed.legacy.podsUsed
};
state.pods[0].number = parsed.legacy.podsUsed;
state.pods[0].basePuffs = parsed.legacy.currentPodPuffs;
state.pods[0].id = 'pod-imported-current';
state.activePodId = 'pod-imported-current';
state.events.push({
  id: 'event-test-1',
  timestamp: testTimestamp,
  createdAt: testTimestamp,
  localDate: testToday,
  podId: state.activePodId
});
assert.equal(validateAppState(state), true);
assert.equal(validateAppState({ ...state, events: null }), false, 'corrupt event store should fail validation safely');
assert.equal(validateAppState({ ...state, activePodId: 'missing-pod' }), false, 'missing active pod should fail validation');
assert.deepEqual(getCounts(state), { today: 5, lifetime: 121, currentPod: 13, podsUsed: 3 });
assert.equal(countPuffs(state, '2026-12-25'), 5);
assert.equal(getCurrentPodPuffs(state), 13);
assert.equal(getPeakHours(state).length, 1);
assert.equal(getDailySeries(state, 7, new Date(2026, 11, 26)).length, 7);
assert.equal(getDailySeries(state, 30, new Date(2026, 11, 26)).length, 30);
assert.equal(localDateKey(new Date(2026, 11, 26)), '2026-12-26');

const yearBoundary = getDailySeries(createDefaultState(), 3, new Date(2026, 0, 1));
assert.deepEqual(yearBoundary.map(item => item.date), ['2025-12-30', '2025-12-31', '2026-01-01']);
const leapDay = parseLegacyJSON({ date: '2028-02-29', daily_puffs: 2 });
assert.equal(leapDay.legacy.dailyTotals['2028-02-29'], 2);

// Older local states/backups remain valid and are normalized with budget and haptics defaults on read.
const oldStateShape = createDefaultState();
delete oldStateShape.expenses;
delete oldStateShape.settings.monthlyBudgetPaise;
delete oldStateShape.settings.usualDailyPuffs;
delete oldStateShape.settings.puffsPerPod;
delete oldStateShape.settings.hapticsEnabled;
assert.equal(validateAppState(oldStateShape), true);
assert.equal(validateAppState({ ...oldStateShape, settings: { ...oldStateShape.settings, hapticsEnabled: 'yes' } }), false, 'non-boolean hapticsEnabled should fail validation');
assert.equal(validateAppState({ ...oldStateShape, settings: { ...oldStateShape.settings, puffsPerPod: 0 } }), false, 'puffsPerPod < 1 should fail validation');

const budgetState = createDefaultState();
budgetState.settings.monthlyBudgetPaise = 150000; // ₹1,500
budgetState.expenses.push({
  id: 'expense-test-1', category: 'Accessories', note: 'Example', amountPaise: 25000,
  localDate: '2026-12-26', occurredAt: '2026-12-26T12:00:00.000Z'
});
budgetState.podPurchases.push({
  id: 'purchase-test-1', podId: budgetState.activePodId, podNumber: 1, amountPaise: 30000,
  localDate: '2026-12-25', purchasedAt: '2026-12-25T12:00:00.000Z'
});
budgetState.expenses.push({
  id: 'expense-old-month', category: 'Other', note: '', amountPaise: 90000,
  localDate: '2026-11-30', occurredAt: '2026-11-30T12:00:00.000Z'
});
assert.equal(validateAppState(budgetState), true);
const spend = getSpendSummary(budgetState, new Date(2026, 11, 26));
assert.equal(spend.weeklyPaise, 55000);
assert.equal(spend.monthlyPaise, 55000);
assert.equal(spend.remainingPaise, 95000);
assert.equal(spend.budgetPercent, 37);

const yearly = getYearlySpendSummary(budgetState, new Date(2026, 11, 26));
assert.equal(yearly.year, 2026);
assert.equal(yearly.monthlyTotals.length, 12);
assert.equal(yearly.monthlyTotals[0].name, 'January');
assert.equal(yearly.monthlyTotals[11].name, 'December');
assert.equal(yearly.totalPaise, 145000);
// First expense in budgetState is Nov 2026 -> averages over 2 months (Nov & Dec), not 12!
assert.equal(yearly.elapsedMonths, 2);
assert.equal(yearly.monthlyAveragePaise, Math.round(145000 / 2));
assert.equal(getMonthExpenses(budgetState, '2026-12').length, 2);

const moneyJar = getMoneyJarSummary(budgetState, new Date(2026, 11, 26));
// Money jar shows REMAINING budget for THIS MONTH (₹1,500 budget - ₹550 spent = ₹950 left -> 63% full).
assert.equal(moneyJar.totalPaise, 55000);
assert.equal(moneyJar.remainingPaise, 95000);
assert.equal(moneyJar.remainingPercent, 63);
assert.equal(moneyJar.overflowing, false);
assert.ok(moneyJar.targetCoinCount > 0 && moneyJar.targetCoinCount < 28);

// Exact example: ₹10,000 budget - ₹8,000 spent = ₹2,000 left (20% full, 6 of 28 coins).
const tenKState = createDefaultState();
tenKState.settings.monthlyBudgetPaise = 1000000;
tenKState.expenses.push({
  id: 'exp-8k', category: 'Pod purchase', note: 'Bulk', amountPaise: 800000,
  localDate: '2026-12-26', occurredAt: '2026-12-26T12:00:00.000Z'
});
const tenKJar = getMoneyJarSummary(tenKState, new Date(2026, 11, 26));
assert.equal(tenKJar.remainingPaise, 200000);
assert.equal(tenKJar.remainingPercent, 20);
assert.equal(tenKJar.targetCoinCount, 6);

const overBudgetState = structuredClone(budgetState);
overBudgetState.settings.monthlyBudgetPaise = 40000;
const overJar = getMoneyJarSummary(overBudgetState, new Date(2026, 11, 26));
assert.equal(overJar.overflowing, true);
assert.equal(overJar.targetCoinCount, 0);
assert.equal(overJar.remainingPaise, -15000);

// Saved jar: finished days only, never below zero.
const savedState = createDefaultState();
savedState.settings.defaultPodCostPaise = 20000; // ₹200 / 200 puffs = ₹1 (100 paise) per puff
savedState.settings.puffsPerPod = 200;
savedState.settings.usualDailyPuffs = 20;
savedState.legacy.dailyTotals = {
  '2026-12-24': 10, // saved 10 puffs -> ₹10 (1000 paise)
  '2026-12-25': 30, // over usual -> clamped to 0 (never negative)
  '2026-12-26': 0   // today -> excluded (finished days only)
};
const saved = getSavedJarSummary(savedState, new Date(2026, 11, 26));
assert.equal(saved.configured, true);
assert.equal(saved.finishedDaysCount, 2);
assert.equal(saved.totalSavedPuffs, 10);
assert.equal(saved.totalSavedPaise, 1000);

// Phase 4: Step-down quit plan, streaks/badges, comparisons, hourly breakdown, nicotine rough guess.
const planState = createDefaultState();
planState.settings.quitPlan = {
  enabled: true, paused: false, startDate: '2026-12-01', quitDate: '2026-12-31', startDailyPuffs: 60
};
assert.equal(validateAppState(planState), true);
const midPlan = getQuitPlanProgress(planState, new Date(2026, 11, 16));
assert.equal(midPlan.todayTarget, 30);
assert.equal(getEffectiveDailyLimit(planState, new Date(2026, 11, 16)).limit, 30);
planState.settings.quitPlan.paused = true;
assert.equal(getEffectiveDailyLimit(planState, new Date(2026, 11, 16)).source, 'none');

const streakState = createDefaultState();
streakState.settings.dailyLimit = 20;
streakState.legacy.dailyTotals = { '2026-12-23': 15, '2026-12-24': 10, '2026-12-25': 0 };
const streaks = getStreaksAndBadges(streakState, new Date(2026, 11, 26));
assert.equal(streaks.currentStreak, 3);
assert.equal(streaks.bestStreak, 3);
assert.ok(streaks.unlockedIds.includes('streak-3'));
assert.ok(streaks.unlockedIds.includes('zero-day'));

const comp = getPeriodComparison(streakState, '7d', new Date(2026, 11, 26));
assert.equal(comp.currentTotal, 25);
assert.equal(comp.previousTotal, 0);
assert.equal(getPeriodComparison(streakState, '60d', new Date(2026, 11, 26)).granularity, 'weekly');
assert.equal(getPeriodComparison(streakState, '90d', new Date(2026, 11, 26)).granularity, 'weekly');
assert.equal(getPeriodComparison(streakState, '1y', new Date(2026, 11, 26)).granularity, 'monthly');
assert.equal(getFirstRecordDate(streakState), '2026-12-23');
assert.equal(comp.currentSeries.find(item => item.date === '2026-12-22').hasData, false, 'days before first record must show no data');
assert.equal(comp.currentSeries.find(item => item.date === '2026-12-23').hasData, true);

const hourly = getHourlyBreakdown(streakState, '2026-12-24');
assert.equal(hourly.totalCount, 10);
assert.equal(hourly.legacyCount, 10);
assert.equal(hourly.eventCount, 0);

const nicState = createDefaultState();
nicState.settings.podNicotineMg = 20;
nicState.settings.podVolumeMl = 0.7;
nicState.settings.puffsPerPod = 200;
const nic = getNicotineEstimate(nicState, 100);
assert.equal(Math.round(nic.mg), 7);

// Optional mood/note on puff events remain valid and reject invalid types.
const taggedState = createDefaultState();
taggedState.events.push({
  id: 'puff-tagged', timestamp: '2026-12-26T12:00:00.000Z', createdAt: '2026-12-26T12:00:00.000Z',
  localDate: '2026-12-26', podId: taggedState.activePodId, mood: 'Stress', note: 'Before call'
});
assert.equal(validateAppState(taggedState), true);
assert.equal(validateAppState({ ...taggedState, events: [{ ...taggedState.events[0], mood: 123 }] }), false);

assert.throws(() => parseLegacyJSON({ date: '2026-02-30', daily_puffs: 0 }), /YYYY-MM-DD/);
assert.throws(() => parseLegacyJSON({ date: '2026-12-26', daily_puffs: -1 }), /whole number/);
assert.throws(() => parseLegacyJSON({ date: '2026-12-26', daily_history: [] }), /must be an object/);

const serviceWorker = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
assert.match(serviceWorker, /puff-tracker-shell-v29/, 'the static asset cache version must be bumped to v29 for Concept 4 icons and splash');
const shellMatch = serviceWorker.match(/const APP_SHELL = \[([\s\S]*?)\];/);
assert.ok(shellMatch, 'service worker must declare its app shell');
const shellFiles = [...shellMatch[1].matchAll(/['"]\.\/([^'"]+)['"]/g)].map(match => match[1]);
assert.ok(shellFiles.includes('js/haptics.js'), 'haptics module must be cached in the app shell');
assert.ok(shellFiles.includes('js/animations.js'), 'animations module must be cached in the app shell');
assert.ok(shellFiles.includes('js/grouping.js'), 'grouping module must be cached in the app shell');
assert.ok(shellFiles.includes('js/features.js'), 'features module must be cached in the app shell');
assert.ok(shellFiles.includes('js/sync.js'), 'sync module must be cached in the app shell');
assert.ok(shellFiles.includes('assets/splash-13-pro-max.png'), 'iPhone 13 Pro Max splash image must be cached in the app shell');
for (const path of shellFiles) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), `cached app-shell file exists: ${path}`);

// Verify splash PNG exists and has exact 1284x2778 PNG dimensions.
const splashBuf = readFileSync(new URL('../assets/splash-13-pro-max.png', import.meta.url));
assert.equal(splashBuf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', 'splash file must be a valid PNG');
assert.equal(splashBuf.readUInt32BE(16), 1284, 'splash PNG width must be 1284');
assert.equal(splashBuf.readUInt32BE(20), 2778, 'splash PNG height must be 2778');

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)=["']https?:\/\//i, 'app shell must not load remote scripts or styles');
assert.doesNotMatch(html, /\sstyle=/i, 'app shell must not contain inline style attributes');
assert.match(html, /<link rel="apple-touch-startup-image" href="\.\/assets\/splash-13-pro-max\.png" media="\(device-width: 428px\) and \(device-height: 926px\) and \(-webkit-device-pixel-ratio: 3\)">/, 'apple-touch-startup-image link must reference the 13 Pro Max splash PNG');
assert.match(html, /id="appVersion">Puff Tracker 1\.9\.6</, 'footer version must be 1.9.6');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(pkg.version, '1.9.6', 'package.json version must be 1.9.6');

// Header eyebrow must drop OFFLINE; unset limit must expose only #ringStatusButton.
const topbarMatch = html.match(/<header class="topbar">([\s\S]*?)<\/header>/);
assert.ok(topbarMatch, 'topbar header must exist');
assert.doesNotMatch(topbarMatch[1], /OFFLINE/i, 'topbar eyebrow must not repeat OFFLINE');
assert.match(html, /id="limitChipButton"[^>]*\bhidden\b/, 'limitChipButton must be hidden initially when limit is unset');
assert.match(html, /id="limitCaption"[^>]*\bhidden\b/, 'limitCaption must be hidden initially when limit is unset');
assert.doesNotMatch(html, /id="ringStatusButton"[^>]*\bhidden\b/, 'ringStatusButton must remain visible when limit is unset');
assert.match(html, /id="srStatus"[^>]*aria-live="polite"/, 'sr-only polite live region must exist for undo announcements');

// Undo handler must not open window.confirm and must trigger motivating emoji burst instead of toast.
const appJs = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const undoHandlerMatch = appJs.match(/\$\('undoButton'\)\.addEventListener\('click',[\s\S]*?\n  \}\);/);
assert.ok(undoHandlerMatch, 'undoButton click handler must exist');
assert.doesNotMatch(undoHandlerMatch[0], /window\.confirm|\bconfirm\(/, 'undo handler must not open a confirm dialog');
assert.match(undoHandlerMatch[0], /undoLastPuff\(\)/, 'undo handler must call undoLastPuff() to remove 1 puff');
assert.match(undoHandlerMatch[0], /popUndoRingEmoji\(\)/, 'undo handler must trigger popUndoRingEmoji()');
assert.doesNotMatch(undoHandlerMatch[0], /Last puff entry undone/, 'undo handler must not show the old undo toast');
assert.match(undoHandlerMatch[0], /announceSr\('Puff undone'\)/, 'undo handler must announce Puff undone');

const uiJs = readFileSync(new URL('../js/ui.js', import.meta.url), 'utf8');
const popUndoFnMatch = uiJs.match(/export function popUndoRingEmoji\(\)[\s\S]*?\n\}/);
assert.ok(popUndoFnMatch, 'popUndoRingEmoji must be exported from ui.js');
assert.doesNotMatch(popUndoFnMatch[0], /launchSmokeBurst|triggerRingPulse/, 'undo emoji burst must not emit smoke');
assert.match(uiJs, /chip\.hidden = true;/, 'renderDailyRing must hide limitChipButton when unset');
assert.match(uiJs, /\$\('limitCaption'\)\.hidden = true;/, 'renderDailyRing must hide limitCaption when unset');

const puffEngineJs = readFileSync(new URL('../js/puff-engine.js', import.meta.url), 'utf8');
assert.match(puffEngineJs, /export async function undoLastPuff\(\)[\s\S]*?state\.events\.filter\(event => event\.id !== latest\.id\)/, 'undoLastPuff must remove exactly one newest puff');
assert.match(puffEngineJs, /export async function editGroupPuffEvents\(/, 'editGroupPuffEvents must be exported');
assert.match(puffEngineJs, /export async function deleteGroupPuffEvents\(/, 'deleteGroupPuffEvents must be exported');
assert.match(html, /maximum-scale=1,user-scalable=no/, 'viewport must prevent accidental pinch/tap zoom on iPhone');
assert.match(html, /connect-src 'self' https:\/\/\*\.workers\.dev/, 'CSP connect-src must permit Cloudflare Worker sync origin');
assert.match(html, /data-haptic-for="addPuffButton"/, 'Record button must use a real-tap switch overlay');
assert.match(html, /data-haptic-for="quickAddPuffButton"/, 'Quick Record button must use a real-tap switch overlay');
assert.match(html, /data-haptic-for="undoButton"/, 'Undo button must use a real-tap switch overlay');
assert.match(html, /data-haptic-for="addExpenseButton"/, 'Add expense button must use a real-tap switch overlay');
assert.match(html, /data-haptic-for="changePodButton"/, 'Pod button must use a real-tap switch overlay');

// Verify >=16px input font-size rule and clipping fixes in CSS/HTML.
const css = readFileSync(new URL('../css/styles.css', import.meta.url), 'utf8');
assert.match(css, /--muted-2:\s*#9388B8;/, '--muted-2 must be updated to #9388B8');
const sub11Fonts = [...css.matchAll(/font-size:\s*([0-9.]+)px/g)].filter(match => Number(match[1]) < 11).map(match => match[0]);
assert.deepEqual(sub11Fonts, [], `no CSS font-size may be under 11px: ${sub11Fonts.join(', ')}`);
const allowedRadii = new Set(['0', '0px', '10px', '16px', '22px', '99px', '50%', 'inherit']);
const nonTierRadii = [...css.matchAll(/border-radius:\s*([^;!}\n]+)/g)].map(match => match[1].trim()).filter(val => !allowedRadii.has(val));
assert.deepEqual(nonTierRadii, [], `all border-radius values must match the 3-tier system: ${nonTierRadii.join(', ')}`);
assert.match(css, /\.form-input\s*\{[^}]*font-size:\s*16px;/, 'form inputs must be at least 16px on iPhone');
assert.doesNotMatch(css, /\.tap-ripple-host\s*\{[^}]*overflow\s*:\s*hidden/, 'tap-ripple-host must never set overflow: hidden (clips floating + button)');
assert.match(css, /\.tap-ripple-layer\s*\{[^}]*overflow\s*:\s*hidden/, 'ripple must clip inside its own dedicated layer');
assert.match(css, /\.dialog-close:focus-visible\s*\{[^}]*outline-offset:\s*-\d+px/, 'dialog close focus ring must render inside the button');
assert.match(html, /class="dialog-close"[^>]*><svg viewBox="0 0 24 24"/, 'dialog close buttons must use centered inline SVG cross');
assert.match(css, /\.icon-button\s*\{[^}]*flex:\s*0\s+0\s+40px/, 'settings gear button must stay a 40x40 square');
assert.match(html, /<circle cx="12" cy="12" r="3"\/>/, 'settings gear icon must use a centered symmetric circle hub');
assert.doesNotMatch(html, />\s*INR\b|\bINR\s*·/, 'user-facing labels must use ₹ symbol instead of INR');
assert.match(css, /input\[type="date"\]\.form-input/, 'iOS date inputs must be normalized to prevent horizontal overflow');
assert.match(css, /\.dialog-body\s*\{[^}]*overflow-x:\s*(?:hidden|clip)/, 'dialog body must prevent horizontal scroll');
assert.match(css, /\.dialog-form,\s*\.dialog-card\s*\{[^}]*overflow:\s*clip/, 'dialog inner card must use overflow: clip to stop iOS scrollLeft shift');

// Sync helpers: HTTPS enforcement, active-pod-at-timestamp assignment, and tombstone handling.
assert.equal(normalizeSyncUrl('https://my-worker.example.workers.dev/'), 'https://my-worker.example.workers.dev');
assert.equal(normalizeSyncUrl(''), '');
assert.throws(() => normalizeSyncUrl('http://insecure.example.com'), /HTTPS/);

const podTimeline = [
  { id: 'pod-1', number: 1, basePuffs: 0, startedAt: '2026-12-01T00:00:00.000Z', endedAt: '2026-12-10T12:00:00.000Z', finalPuffs: 50 },
  { id: 'pod-2', number: 2, basePuffs: 0, startedAt: '2026-12-10T12:00:00.000Z', endedAt: null, finalPuffs: null }
];
assert.equal(findActivePodIdForTimestamp(podTimeline, '2026-12-05T10:00:00.000Z'), 'pod-1');
assert.equal(findActivePodIdForTimestamp(podTimeline, '2026-12-11T10:00:00.000Z'), 'pod-2');

const syncState = createDefaultState();
syncState.pods = podTimeline;
syncState.activePodId = 'pod-2';
syncState.settings.playOnSilent = true;
assert.equal(validateAppState(syncState), true);
const mergeResult = applyServerSync(syncState, {
  serverTime: '2026-12-27T10:00:00.000Z',
  dailyLimit: 35,
  dailyLimitUpdatedAt: '2026-12-27T09:59:00.000Z',
  events: [
    { id: 'widget-1', timestamp: '2026-12-05T10:00:00.000Z', createdAt: '2026-12-05T10:00:00.000Z', localDate: '2026-12-05', podId: null, updatedAt: '2026-12-05T10:00:00.000Z' },
    { id: 'widget-2', timestamp: '2026-12-12T10:00:00.000Z', createdAt: '2026-12-12T10:00:00.000Z', localDate: '2026-12-12', podId: null, updatedAt: '2026-12-12T10:00:00.000Z' }
  ]
});
assert.equal(mergeResult.addedCount, 2);
assert.equal(syncState.events.find(e => e.id === 'widget-1').podId, 'pod-1');
assert.equal(syncState.events.find(e => e.id === 'widget-2').podId, 'pod-2');
assert.equal(syncState.settings.dailyLimit, 35);
const deleteResult = applyServerSync(syncState, {
  serverTime: '2026-12-27T10:01:00.000Z',
  events: [{ id: 'widget-1', deletedAt: '2026-12-27T10:00:30.000Z', updatedAt: '2026-12-27T10:00:30.000Z' }]
});
assert.equal(deleteResult.removedCount, 1);
assert.equal(syncState.events.length, 1);
// Re-sending the old event must NOT resurrect it after deletion.
const resurrectAttempt = applyServerSync(syncState, {
  serverTime: '2026-12-27T10:02:00.000Z',
  events: [{ id: 'widget-1', timestamp: '2026-12-05T10:00:00.000Z', createdAt: '2026-12-05T10:00:00.000Z', localDate: '2026-12-05', podId: 'pod-1', updatedAt: '2026-12-05T10:00:00.000Z' }]
});
assert.equal(resurrectAttempt.addedCount, 0);
assert.equal(syncState.events.length, 1);

// Step-down plan effective limit & todayLegacyPuffs must be included in sync payload,
// and server plan echo must never overwrite manual settings.dailyLimit.
const planSyncState = createDefaultState();
planSyncState.settings.dailyLimit = 70;
planSyncState.settings.quitPlan = {
  enabled: true, paused: false, startDate: '2026-12-27', quitDate: '2027-01-27', startDailyPuffs: 100
};
planSyncState.legacy.dailyTotals['2026-12-27'] = 4;
const payload = buildSyncPayload(planSyncState, new Date(2026, 11, 27, 12, 0));
assert.equal(payload.dailyLimit, 100, 'active step-down plan target should sync to widget');
assert.equal(payload.dailyLimitSource, 'plan');
assert.equal(payload.todayLegacyPuffs, 4);
applyServerSync(planSyncState, {
  serverTime: '2026-12-27T12:00:00.000Z',
  dailyLimit: 100,
  dailyLimitSource: 'plan',
  dailyLimitUpdatedAt: '2026-12-27T12:00:00.000Z',
  events: []
});
assert.equal(planSyncState.settings.dailyLimit, 70, 'manual dailyLimit must remain preserved when plan is active');

// Display-only 1-minute puff grouping tests (0, 20, 40, 59s -> 1 group; 60s -> new group; pods/days split; empty -> []).
assert.deepEqual(groupPuffs([], []), [], 'empty input returns empty array');
assert.deepEqual(groupPuffs(null, []), [], 'null input returns empty array');
const groupPods = [
  { id: 'pod-1', number: 1 },
  { id: 'pod-2', number: 2 }
];
const baseMs = Date.parse('2026-12-28T10:07:05.000Z');
const mkEv = (id, offsetSec, podId = 'pod-1', localDate = '2026-12-28', extra = {}) => ({
  id,
  timestamp: new Date(baseMs + offsetSec * 1000).toISOString(),
  createdAt: new Date(baseMs + offsetSec * 1000).toISOString(),
  localDate,
  podId,
  ...extra
});
const burstInput = [
  mkEv('e-59', 59, 'pod-1', '2026-12-28', { mood: 'Stress', note: 'Same note' }),
  mkEv('e-20', 20, 'pod-1', '2026-12-28', { mood: 'Stress', note: 'Same note' }),
  mkEv('e-00', 0, 'pod-1', '2026-12-28', { mood: 'Stress', note: 'Same note' }),
  mkEv('e-40', 40, 'pod-1', '2026-12-28', { mood: 'Stress', note: 'Same note' }),
  mkEv('e-60', 60, 'pod-1', '2026-12-28') // exactly 60s from first puff -> MUST start new group
];
const snapshotOrder = burstInput.map(item => item.id);
const burstGroups = groupPuffs(burstInput, groupPods);
assert.deepEqual(burstInput.map(item => item.id), snapshotOrder, 'groupPuffs must never mutate input array');
assert.equal(burstGroups.length, 2, '0/20/40/59s stay in 1 group and 60s starts a new group');
assert.equal(burstGroups[0].count, 1, 'newest-first: 60s group comes first');
assert.equal(burstGroups[0].isGroup, false);
assert.deepEqual(burstGroups[0].eventIds, ['e-60']);
assert.equal(burstGroups[1].count, 4, '0/20/40/59s form one ×4 group');
assert.equal(burstGroups[1].isGroup, true);
assert.deepEqual(burstGroups[1].eventIds, ['e-00', 'e-20', 'e-40', 'e-59']);
assert.equal(burstGroups[1].podNumber, 1);
assert.equal(burstGroups[1].sharedMood, 'Stress');
assert.equal(burstGroups[1].sharedNote, 'Same note');
assert.match(formatGroupTimeRange(burstGroups[1].oldestTimestamp, burstGroups[1].newestTimestamp), /–/, 'range formatting uses en-dash');

const splitByPodAndDay = [
  mkEv('p1-d1', 0, 'pod-1', '2026-12-28'),
  mkEv('p2-d1', 10, 'pod-2', '2026-12-28'),
  mkEv('p1-d2', 20, 'pod-1', '2026-12-29')
];
const splitGroups = groupPuffs(splitByPodAndDay, groupPods);
assert.equal(splitGroups.length, 3, 'different pods or days never group even within 60 seconds');
assert.deepEqual(splitGroups.map(g => g.eventIds[0]), ['p1-d2', 'p2-d1', 'p1-d1'], 'groups are returned newest-first');

console.log('Puff Tracker smoke tests passed: migration shape, aggregate history, counts, dates, budget arithmetic, zoom/CSP, sync merge, and app-shell integrity.');
