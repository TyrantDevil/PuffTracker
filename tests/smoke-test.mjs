import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createDefaultState, DB_NAME, validateAppState, localDateKey, readSeen, saveSeen } from '../js/database.js';
import { parseLegacyJSON, validateBackupObject } from '../js/migration.js';
import {
  getCounts, countPuffs, getDailySeries, getPeakHours, getCurrentPodPuffs, getSpendSummary, getYearlySpendSummary,
  getMoneyJarSummary, getSavedJarSummary, getMonthExpenses, getFirstRecordDate, getPodHistoryRows,
  formatPodReplacedDate, formatLastPuffLabel, formatRupees, formatRupeesInput,
  formatClockTime, formatShortDate, formatFriendlyDayLabel, formatFriendlyDateTime, formatRelativeBackupTime,
  buildDailyTotalsMap, sliceGroupsByRecentDays, formatEventSectionHeader, getPodHistorySummary,
  getHourlyCounts, formatHourShort, getTriggerBreakdown, getPodLevelSummary, formatMonthYear,
  getPodUndoInfo, formatPodUndoMessage
} from '../js/statistics.js';
import { getQuitPlanProgress, getEffectiveDailyLimit, getPeriodComparison, buildWeeklyBuckets, countDaysOverLimit, formatPeriodDeltaCopy, getHeatmapSeries, getSosStepState, getRingSmokeState, getStoryPeriod, buildStoryCards, getHourlyBreakdown, getNicotineEstimate, formatNicotineCardCopy, getStreaksAndBadges, getMorningStreak } from '../js/features.js';
import { normalizeSyncUrl, findActivePodIdForTimestamp, buildSyncPayload, applyServerSync } from '../js/sync.js';
import { groupPuffs } from '../js/grouping.js';
import * as motion from '../js/animations.js';
import { showDialog, closeDialog, closeOnOutsideTap, closeOnPullDown } from '../js/settings.js';
import {
  applyEditReplacedPod, applyEditLegacyPod, applyEditPodPurchase, applyDeletePodPurchase, applyRemovePodReplacement,
  applyUndoLastPuff, applyDeletePuffEvent, applyDeleteGroupPuffEvents, applyEditPuffEvent
} from '../js/puff-engine.js';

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
// [13] Weekly buckets count backward from today: newest bar is 7 days, oldest partial bar is lighter, labels are first day (not W1).
const sixtyDays = getDailySeries(streakState, 60, new Date(2026, 11, 29));
const wBuckets = buildWeeklyBuckets(sixtyDays, new Date(2026, 11, 29));
assert.equal(wBuckets.length, 9);
assert.equal(wBuckets[wBuckets.length - 1].daysCount, 7, '[13] newest weekly bucket must be full 7 days');
assert.equal(wBuckets[wBuckets.length - 1].isPartial, false);
assert.equal(wBuckets[0].daysCount, 4, '[13] oldest 60D bucket is partial (60 % 7 = 4 days)');
assert.equal(wBuckets[0].isPartial, true);
assert.doesNotMatch(wBuckets[0].label, /^W\d+$/, '[13] weekly label must be first date, not W1');
assert.equal(wBuckets[wBuckets.length - 1].label, '23 Dec');

// [3] Limit line over-limit day count and merged comparison pill wording.
assert.equal(countDaysOverLimit([{ total: 10, hasData: true }, { total: 27, hasData: true }, { total: 30, hasData: false }], 25), 1);
assert.equal(countDaysOverLimit([{ total: 30, hasData: true }], null), 0);
assert.deepEqual(formatPeriodDeltaCopy({ mode: '7d', previousHasData: true, previousTotal: 160, currentTotal: 135, delta: -25, deltaPercent: -16 }), { text: '16% fewer than last week', tone: 'down' });
assert.deepEqual(formatPeriodDeltaCopy({ mode: '30d', previousHasData: true, previousTotal: 500, currentTotal: 560, delta: 60, deltaPercent: 12 }), { text: '12% more than prior 30 days', tone: 'up' });

// [4] 15-week heat map helper (with limit and without limit 4-shade mode).
const hmLimit = getHeatmapSeries(streakState, { weeks: 15, now: new Date(2026, 11, 26), limit: 15 });
assert.equal(hmLimit.cells.length, 105);
assert.equal(hmLimit.hasLimit, true);
assert.equal(hmLimit.cells.find(c => c.date === '2026-12-23').level, 'close', '15/15 is 100% -> close');
assert.equal(hmLimit.cells.find(c => c.date === '2026-12-24').level, 'under', '10/15 is 67% -> under');
assert.equal(hmLimit.cells.find(c => c.date === '2026-12-22').level, 'nodata', 'before first record -> nodata');
assert.equal(hmLimit.cells.find(c => c.date === '2026-12-26').isToday, true);
const hmOver = getHeatmapSeries(streakState, { weeks: 15, now: new Date(2026, 11, 26), limit: 10 });
assert.equal(hmOver.cells.find(c => c.date === '2026-12-23').level, 'over', '15/10 -> over');
const hmNoLimit = getHeatmapSeries(streakState, { weeks: 15, now: new Date(2026, 11, 26), limit: null });
assert.equal(hmNoLimit.hasLimit, false);
assert.equal(hmNoLimit.cells.find(c => c.date === '2026-12-23').level, 'shade-3');
assert.equal(hmNoLimit.cells.find(c => c.date === '2026-12-25').level, 'shade-0');

// [8] Full-screen SOS 4-second step state helper.
assert.equal(getSosStepState(60, true).phase, 'Breathe in');
assert.equal(getSosStepState(60, true).countdown, 4);
assert.equal(getSosStepState(59, true).countdown, 3);
assert.equal(getSosStepState(56, true).phase, 'Hold');
assert.equal(getSosStepState(52, true).phase, 'Breathe out');
assert.equal(getSosStepState(48, true).phase, 'Rest');
assert.equal(getSosStepState(44, true).remainingText, '44 seconds left');
assert.equal(getSosStepState(1, true).remainingText, '1 second left');
assert.equal(getSosStepState(0, false).buttonText, 'Run again');
assert.equal(getSosStepState(0, false).progressPercent, 100);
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
const nicCopy = formatNicotineCardCopy(nic);
assert.equal(nicCopy.value, '~7.0 mg', '[14] nicotine card value must drop today');
assert.equal(nicCopy.detail, 'About 0.07 mg per puff, from a 20 mg/mL, 0.7 mL pod. Not medical advice.');
assert.doesNotMatch(nicCopy.detail, /rough guess/i, '[14] Rough guess must appear only once in the pill');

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
assert.match(serviceWorker, /puff-tracker-shell-v45/, 'the static asset cache version must be bumped to v45 for v1.9.22');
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
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
assert.equal(pkg.version, '1.9.22', 'package.json version must be 1.9.22');
assert.match(html, new RegExp(`id="appVersion">Puff Tracker ${pkg.version.replaceAll('.', '\\.')}<`), 'footer version must match package.json');
assert.doesNotMatch(html, /No account · No analytics/, 'footer must drop No account · No analytics');

// Section 1 heading checks: cards without eyebrows and exact titles.
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">💰 <\/span>Spent &amp; Saved<\/h2><\/div>/);
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">🧾 <\/span>Monthly Budget<\/h2><\/div>/);
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">📊 <\/span>Usage Trends<\/h2><\/div>/);
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">🔥 <\/span>Streaks &amp; Milestones<\/h2><\/div>/);
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">📦 <\/span>Pod Management<\/h2><\/div>/);
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">📝 <\/span>Puff Entries<\/h2><\/div>/);
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">🔄 <\/span>Pod History<\/h2><\/div>/);
assert.match(html, /<div class="section-heading">\s*<div><h2><span aria-hidden="true">💾 <\/span>Backup &amp; Restore<\/h2><\/div>/);
for (const removedEyebrow of ['LIVE JARS', 'BUDGET &amp; FORECAST', 'YOUR PATTERN', 'MILESTONES', 'CURRENT POD', 'LATEST 3', 'REPLACEMENT RECORDS', 'DATA &amp; PRIVACY']) {
  assert.doesNotMatch(html, new RegExp(`<p class="eyebrow">[^<]*(?:<span[^>]*>[^<]*</span>)?${removedEyebrow}</p>`), `removed eyebrow must not remain: ${removedEyebrow}`);
}

// Edit Pod dialog must exist with no delete button and explicit scope disclosure.
const editPodDialogMatch = html.match(/<dialog id="editPodDialog"[\s\S]*?<\/dialog>/);
assert.ok(editPodDialogMatch, 'editPodDialog must exist');
assert.doesNotMatch(editPodDialogMatch[0], /danger-button|<button[^>]*>[^<]*(?:Delete|Remove)/i, 'editPodDialog must not have a delete/remove button');
assert.match(editPodDialogMatch[0], /leaves Today, Lifetime, Trends, and the widget unchanged/, 'editPodDialog must disclose puff count scope');

// Header eyebrow must drop OFFLINE; unset limit must expose only #ringStatusButton.
const topbarMatch = html.match(/<header class="topbar">([\s\S]*?)<\/header>/);
assert.ok(topbarMatch, 'topbar header must exist');
assert.doesNotMatch(topbarMatch[1], /OFFLINE|PERSONAL · PRIVATE/i, 'topbar must not show OFFLINE or PERSONAL · PRIVATE');
const nicSectionMatch = html.match(/<section id="nicotineGuessCard"[\s\S]*?<\/section>/);
assert.ok(nicSectionMatch, '[14] nicotineGuessCard must exist');
assert.match(nicSectionMatch[0], /aria-label="Nicotine estimate"/);
assert.match(nicSectionMatch[0], /Nicotine today/);
assert.equal((nicSectionMatch[0].match(/Rough guess/gi) || []).length, 1, '[14] Rough guess must appear exactly once');
const lastPuffTagMatch = html.match(/<p[^>]*id="lastPuffInline"[^>]*>/);
assert.doesNotMatch(html, /class="panel comparison-card"/, '[3] separate comparison card must be merged into trend card');
assert.match(html, /class="status-bar-frost" aria-hidden="true"/, '[10] frosted status-bar strip must exist');
assert.match(html, /id="ringSmokeLayer" class="ring-smoke-layer is-none" aria-hidden="true"/, '[6] Today ring smoke layer must exist');
assert.doesNotMatch(html, /id="monthRecapCard"/, '[7] monthRecapCard must be replaced by storyCard');
assert.match(html, /id="storyCard"/, '[7] story teaser card must exist');
assert.match(html, /id="playStoryButton"/, '[7] Play button for story must exist');
assert.match(html, /id="storyDialog"/, '[7] full-screen storyDialog must exist');

// [7] Story period date window: Dec 25-31 -> Your YYYY; Jan 1-7 -> Your (YYYY-1); rest -> Your Month.
assert.equal(getStoryPeriod(new Date(2026, 11, 24)).title, 'Your December');
assert.equal(getStoryPeriod(new Date(2026, 11, 24)).kind, 'month');
assert.equal(getStoryPeriod(new Date(2026, 11, 25)).title, 'Your 2026');
assert.equal(getStoryPeriod(new Date(2026, 11, 25)).kind, 'year');
assert.equal(getStoryPeriod(new Date(2026, 11, 31)).title, 'Your 2026');
assert.equal(getStoryPeriod(new Date(2027, 0, 1)).title, 'Your 2026');
assert.equal(getStoryPeriod(new Date(2027, 0, 7)).title, 'Your 2026');
assert.equal(getStoryPeriod(new Date(2027, 0, 8)).title, 'Your January');
assert.equal(getStoryPeriod(new Date(2027, 0, 8)).kind, 'month');
assert.deepEqual(buildStoryCards(createDefaultState(), new Date(2026, 11, 29)), [], '[7] empty state returns no invented story cards');
const storyState = createDefaultState();
storyState.settings.dailyLimit = 20;
storyState.legacy.dailyTotals = { '2026-03-10': 10, '2026-12-10': 30, '2026-12-29': 999 };
const upCards = buildStoryCards(storyState, new Date(2026, 11, 29));
const paceCard = upCards.find(c => c.id === 'pace');
assert.ok(paceCard, '[7] pace card must render when finished days exist');
assert.equal(paceCard.headline, '20 a day', '[7] average must exclude unfinished today (999)');
assert.match(paceCard.body, /Averaged up from 10 to 30/, '[7] neutral copy when puffs went up');
assert.doesNotMatch(paceCard.body, /worse|failed|bad/i);
assert.equal(upCards.find(c => c.id === 'money'), undefined, '[7] skip money card when spend & saved are 0');
assert.equal(upCards.find(c => c.id === 'rhythm'), undefined, '[7] skip rhythm card when no timestamped events');
assert.deepEqual(getRingSmokeState(0, 20), { ratio: 0, fillPercent: 0, tone: 'none', active: false });
assert.equal(getRingSmokeState(5, null).tone, 'mint');
assert.ok(getRingSmokeState(5, null).ratio > 0 && getRingSmokeState(5, null).ratio <= 0.28);
assert.equal(getRingSmokeState(10, 20).tone, 'mint');
assert.equal(getRingSmokeState(10, 20).fillPercent, 50);
assert.equal(getRingSmokeState(15, 20).tone, 'gold');
assert.equal(getRingSmokeState(20, 20).tone, 'coral');
assert.equal(getRingSmokeState(25, 20).ratio, 1);
assert.equal(getRingSmokeState(1, 0).tone, 'coral', '[6] quit day with puffs shows coral fill');
assert.ok(lastPuffTagMatch, '[15] lastPuffInline element must exist');
assert.doesNotMatch(lastPuffTagMatch[0], /aria-live/i, '[15] lastPuffInline must NOT have aria-live');
const refNowMs = Date.parse('2026-12-29T18:12:00.000Z');
assert.equal(formatLastPuffLabel(null, refNowMs), '');
assert.equal(formatLastPuffLabel(new Date(refNowMs - 20 * 1000).toISOString(), refNowMs), 'Last puff just now');
assert.equal(formatLastPuffLabel(new Date(refNowMs - 25 * 60000).toISOString(), refNowMs), 'Last puff 25 min ago');
assert.equal(formatLastPuffLabel(new Date(refNowMs - 92 * 60000).toISOString(), refNowMs), 'Last puff 1 h 32 min ago');
assert.equal(formatLastPuffLabel(new Date(refNowMs - 120 * 60000).toISOString(), refNowMs), 'Last puff 2 h ago');
assert.equal(formatLastPuffLabel(new Date(refNowMs - 25 * 3600000).toISOString(), refNowMs), 'Last puff 1 d 1 h ago');

// [12] Rupee formatting drops .00 on whole rupees and preserves nonzero paise (display + input).
assert.equal(formatRupees(0), '₹0');
assert.equal(formatRupees(142400), '₹1,424');
assert.equal(formatRupees(4910), '₹49.10');
assert.equal(formatRupees(152221), '₹1,522.21');
assert.equal(formatRupees(-5000), '-₹50');
assert.equal(formatRupeesInput(null), '');
assert.equal(formatRupeesInput(25000), '250');
assert.equal(formatRupeesInput(4910), '49.10');
const backupJs = readFileSync(new URL('../js/backup.js', import.meta.url), 'utf8');
assert.match(backupJs, /amountPaise \/ 100\)\.toFixed\(2\)/, '[12] CSV export formatting must remain unchanged');

// [11] Unified date/time style: Today/Yesterday with capital AM/PM, 21 Dec (year only if not this year), relative backup.
const dateNow = new Date(2026, 11, 29, 19, 0, 0);
assert.equal(formatClockTime(new Date(2026, 11, 29, 18, 12, 0)), '6:12 PM');
assert.equal(formatClockTime(new Date(2026, 11, 29, 0, 5, 0)), '12:05 AM');
assert.equal(formatFriendlyDateTime(new Date(2026, 11, 29, 18, 12, 0).toISOString(), dateNow), 'Today, 6:12 PM');
assert.equal(formatFriendlyDateTime(new Date(2026, 11, 28, 21, 40, 0).toISOString(), dateNow), 'Yesterday, 9:40 PM');
assert.equal(formatFriendlyDateTime(new Date(2026, 11, 21, 14, 0, 0).toISOString(), dateNow), '21 Dec');
assert.equal(formatFriendlyDateTime(new Date(2025, 11, 21, 14, 0, 0).toISOString(), dateNow), '21 Dec 2025');
assert.equal(formatShortDate('2026-12-21', dateNow), '21 Dec');
assert.equal(formatShortDate('2025-12-21', dateNow), '21 Dec 2025');
assert.equal(formatFriendlyDayLabel('2026-12-29', dateNow), 'Today');
assert.equal(formatFriendlyDayLabel('2026-12-28', dateNow), 'Yesterday');
assert.equal(formatFriendlyDayLabel('2026-12-21', dateNow), '21 Dec');
assert.equal(formatRelativeBackupTime(new Date(dateNow.getTime() - 2 * 86400000).toISOString(), dateNow), '2 days ago');
assert.equal(formatRelativeBackupTime(new Date(dateNow.getTime() - 86400000).toISOString(), dateNow), '1 day ago');
// v1.9.10 [6] Pod History always shows the year; other screens still leave out the current one.
assert.equal(formatPodReplacedDate('2026-12-21'), '21 Dec 2026');
assert.equal(formatPodReplacedDate('2025-12-21'), '21 Dec 2025');

// [1] Shared daily totals map + 7-day slicing helper for lazy All Puff Entries.
const mapState = createDefaultState();
mapState.legacy.dailyTotals = { '2026-12-20': 5 };
mapState.events = [
  { id: 'm1', podId: mapState.activePodId, timestamp: '2026-12-20T10:00:00.000Z', createdAt: '2026-12-20T10:00:00.000Z', localDate: '2026-12-20' },
  { id: 'm2', podId: mapState.activePodId, timestamp: '2026-12-21T10:00:00.000Z', createdAt: '2026-12-21T10:00:00.000Z', localDate: '2026-12-21' }
];
const dailyMap = buildDailyTotalsMap(mapState);
assert.equal(dailyMap.get('2026-12-20'), 6);
assert.equal(countPuffs(mapState, '2026-12-20', dailyMap), 6);
const manyDayGroups = Array.from({ length: 10 }, (_, idx) => ({ localDate: `2026-12-${String(29 - idx).padStart(2, '0')}`, id: `g-${idx}` }));
const sliced7 = sliceGroupsByRecentDays(manyDayGroups, 7);
assert.equal(sliced7.visibleGroups.length, 7);
assert.equal(sliced7.hasMore, true);
assert.equal(sliced7.totalDays, 10);
assert.equal(sliceGroupsByRecentDays(manyDayGroups, 10).hasMore, false);

// [2] Calmer list helpers: day headers and pod history summary.
assert.equal(formatEventSectionHeader('2026-12-29', dateNow), 'Today');
assert.equal(formatEventSectionHeader('2026-12-28', dateNow), 'Yesterday');
assert.equal(formatEventSectionHeader('2026-12-27', dateNow), 'Sun, 27 Dec');
const podSum = getPodHistorySummary([
  { numericPuffs: 10 }, { numericPuffs: 20 }, { numericPuffs: 30 },
  { numericPuffs: 40 }, { numericPuffs: 50 }, { numericPuffs: 60 }
]);
assert.equal(podSum.totalPods, 6);
assert.equal(podSum.maxPuffs, 60);
assert.equal(podSum.averagePuffs, 35);
assert.equal(getPodHistorySummary([]).averagePuffs, null);
const hapticsJs = readFileSync(new URL('../js/haptics.js', import.meta.url), 'utf8');
assert.match(hapticsJs, /list-row-btn/, '[2] calmer button rows must use inline haptic overlays');

// [9] 24-hour clock helper (while preserving getPeakHours top-3) and Triggers breakdown.
const clockState = createDefaultState();
const mkLocal = (h, mood) => {
  const dt = new Date(2026, 11, 29, h, 15, 0);
  return { id: `clk-${h}-${Math.random()}`, podId: clockState.activePodId, timestamp: dt.toISOString(), createdAt: dt.toISOString(), localDate: '2026-12-29', ...(mood ? { mood } : {}) };
};
clockState.events = [
  mkLocal(21, 'Habit'), mkLocal(21, 'Habit'), mkLocal(21, 'Stress'),
  mkLocal(14, 'Bored'), mkLocal(9, 'After meal'), mkLocal(18, 'Driving'), mkLocal(18)
];
const hourly24 = getHourlyCounts(clockState);
assert.equal(hourly24.hours.length, 24);
assert.equal(hourly24.peakHour, 21);
assert.equal(hourly24.peakCount, 3);
assert.equal(formatHourShort(21), '9 PM');
assert.equal(formatHourShort(0), '12 AM');
assert.equal(formatHourShort(12), '12 PM');
assert.ok(getPeakHours(clockState).length <= 3, '[9] getPeakHours must keep returning top 3');
const triggers = getTriggerBreakdown(clockState, 4);
assert.equal(triggers.taggedTotal, 6);
assert.equal(triggers.items.length, 4);
assert.equal(triggers.items[0].mood, 'Habit');
assert.equal(triggers.items[0].percent, 33);
assert.equal(getTriggerBreakdown(createDefaultState()).items.length, 0);

// [5] Pod level bottle summary: green >40%, gold 15-40%, red <15%, past zero, and days-left guard.
const bottleState = createDefaultState();
bottleState.settings.puffsPerPod = 260;
bottleState.pods[0].basePuffs = 168;
bottleState.legacy.dailyTotals = { '2026-12-27': 18, '2026-12-28': 18 };
const lvlGreen = getPodLevelSummary(bottleState, new Date(2026, 11, 29), buildDailyTotalsMap(bottleState));
assert.equal(lvlGreen.left, 92);
assert.equal(lvlGreen.tone, 'gold', '92/260 = 35.4% -> gold (15-40%)');
assert.equal(lvlGreen.headline, 'About 92 left');
assert.equal(lvlGreen.sub, '168 of about 260 puffs used.');
assert.equal(lvlGreen.daysText, 'Lasts roughly 5 more days.');
bottleState.pods[0].basePuffs = 100;
assert.equal(getPodLevelSummary(bottleState, new Date(2026, 11, 29)).tone, 'green', '160/260 = 61.5% -> green');
bottleState.pods[0].basePuffs = 240;
assert.equal(getPodLevelSummary(bottleState, new Date(2026, 11, 29)).tone, 'red', '20/260 = 7.7% -> red');
bottleState.pods[0].basePuffs = 272;
const lvlOver = getPodLevelSummary(bottleState, new Date(2026, 11, 29));
assert.equal(lvlOver.headline, '12 over your usual 260');
assert.equal(lvlOver.daysText, '', 'hide days-left when past zero');
const noHistoryPod = createDefaultState();
assert.equal(getPodLevelSummary(noHistoryPod, new Date(2026, 11, 29)).daysText, '', 'hide days-left with insufficient data');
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
const popUndoSharedMatch = uiJs.match(/function popUndoEmoji\(stage\)[\s\S]*?\n\}/);
assert.ok(popUndoSharedMatch, 'ring and bottle share one undo emoji helper');
assert.doesNotMatch(popUndoFnMatch[0] + popUndoSharedMatch[0], /launchSmokeBurst|triggerRingPulse/, 'undo emoji burst must not emit smoke');
assert.match(uiJs, /chip\.hidden = true;/, 'renderDailyRing must hide limitChipButton when unset');
assert.match(uiJs, /\$\('limitCaption'\)\.hidden = true;/, 'renderDailyRing must hide limitCaption when unset');

const puffEngineJs = readFileSync(new URL('../js/puff-engine.js', import.meta.url), 'utf8');
assert.match(puffEngineJs, /export function applyUndoLastPuff\([\s\S]*?state\.events\.filter\(event => event\.id !== latest\.id\)/, 'applyUndoLastPuff must remove exactly one newest puff');
assert.match(puffEngineJs, /export async function undoLastPuff\(\)[\s\S]*?applyUndoLastPuff\(state\)/, 'undoLastPuff must delegate to applyUndoLastPuff');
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
assert.match(css, /\.status-bar-frost\s*\{[^}]*pointer-events:\s*none/, '[10] frosted strip must have pointer-events: none');
assert.match(css, /\.status-bar-frost\s*\{[^}]*z-index:\s*25/, '[10] frosted strip must sit below bottom-nav/toasts/dialogs');
assert.match(css, /\.status-bar-frost\s*\{[^}]*env\(safe-area-inset-top/, '[10] frosted strip must use env(safe-area-inset-top)');
assert.match(css, /\.ring-smoke-layer\.is-paused[\s\S]*?animation-play-state:\s*paused/, '[6] ring smoke must pause when hidden/offscreen');
assert.match(css, /\.chart-bar-partial\s*\{[^}]*stroke-dasharray:/, '[13] partial oldest bucket bar must be visually distinct');
const chartsJs = readFileSync(new URL('../js/charts.js', import.meta.url), 'utf8');
assert.match(chartsJs, /x:\s*width - padding\.right \+ 6/, '[3] Limit N label must render in its own right gutter to avoid bar value overlaps');

// v1.9.10 [1] Spent & Saved and Monthly Budget share one month label that includes the year.
assert.equal(formatMonthYear(new Date(2026, 11, 29)), 'December 2026');
assert.equal(formatMonthYear(new Date(2027, 0, 1)), 'January 2027');
assert.match(uiJs, /const monthLabel = formatMonthYear\(\);/, '[1] the month label must be computed once');
assert.match(uiJs, /renderBudget\(state, spend, monthLabel\)/);
assert.match(uiJs, /renderJars\(state, monthLabel\)/);
assert.match(uiJs, /describeMoneyJar\(getMoneyJarSummary\(state\), monthLabel\)/);
assert.match(uiJs, /const label = isPast \? period\.label : monthLabel;/);

// v1.9.10 [2] Today's ring is drawn inside the circle, so overflow-x: clip can never cut it.
const todayCellRule = css.match(/\.heatmap-cell\.is-today\s*\{([^}]*)\}/);
assert.ok(todayCellRule, '[2] today heat-map cell rule must exist');
assert.match(todayCellRule[1], /box-shadow:\s*inset 0 0 0 2px var\(--text\)/);
assert.doesNotMatch(todayCellRule[1], /outline/, '[2] today cell must not use an outline');
assert.match(css, /\.heatmap-cell\s*\{[^}]*border-radius:\s*50%/, '[2] heat-map cells must be true circles');
assert.match(css, /\.heatmap-container\s*\{[^}]*overflow-x:\s*clip/, '[2] heat map must keep overflow-x: clip');

// v1.9.10 [3] The frosted strip starts hidden and only fades in after 2px of scrolling.
assert.match(html, /class="status-bar-frost" aria-hidden="true"/, '[3] strip must not start with the scrolled class');
assert.match(css, /\.status-bar-frost\s*\{[^}]*opacity:\s*0;/, '[3] strip must start hidden');
assert.match(css, /\.status-bar-frost\.is-scrolled\s*\{[^}]*opacity:\s*1/);
assert.match(appJs, /classList\.toggle\('is-scrolled', window\.scrollY > 2\)/);
assert.match(appJs, /addEventListener\('scroll', update, \{ passive: true \}\)/, '[3] scroll listener must be passive');
assert.match(css, /\nh1\s*\{[^}]*transform:\s*translateY\(-0\.02em\)/, '[3] title offset must be -0.02em');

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
assert.equal(syncState.pods.find(p => p.id === 'pod-1').finalPuffs, 51, 'late widget puff must raise replaced pod finalPuffs by 1 preserving manual offset');
assert.equal(syncState.pods.find(p => p.id === 'pod-2').finalPuffs, null, 'active pod finalPuffs stays null');
assert.equal(syncState.settings.dailyLimit, 35);
const deleteResult = applyServerSync(syncState, {
  serverTime: '2026-12-27T10:01:00.000Z',
  events: [{ id: 'widget-1', deletedAt: '2026-12-27T10:00:30.000Z', updatedAt: '2026-12-27T10:00:30.000Z' }]
});
assert.equal(deleteResult.removedCount, 1);
assert.equal(syncState.events.length, 1);
assert.equal(syncState.pods.find(p => p.id === 'pod-1').finalPuffs, 50, 'tombstoned delete must lower replaced pod finalPuffs by 1 preserving manual offset');
// Re-sending the old event must NOT resurrect it after deletion.
const resurrectAttempt = applyServerSync(syncState, {
  serverTime: '2026-12-27T10:02:00.000Z',
  events: [{ id: 'widget-1', timestamp: '2026-12-05T10:00:00.000Z', createdAt: '2026-12-05T10:00:00.000Z', localDate: '2026-12-05', podId: 'pod-1', updatedAt: '2026-12-05T10:00:00.000Z' }]
});
assert.equal(resurrectAttempt.addedCount, 0);
assert.equal(syncState.events.length, 1);
assert.equal(syncState.pods.find(p => p.id === 'pod-1').finalPuffs, 50, 'ignored resurrection must leave replaced pod finalPuffs unchanged');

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
// v1.9.10 [5] Rows show one time without seconds (the first puff of the group), then the count.
assert.equal(burstGroups[1].oldestTimestamp, '2026-12-28T10:07:05.000Z', '[5] a group is timed by its first puff');
assert.match(formatClockTime(burstGroups[1].oldestTimestamp), /^\d{1,2}:\d{2} (AM|PM)$/, '[5] time has no seconds and no range');
const eventRowFn = uiJs.match(/function buildEventRow\(group\) \{[\s\S]*?\n\}/)?.[0] ?? '';
assert.match(eventRowFn, /formatClockTime\(group\.oldestTimestamp\)/);
assert.match(eventRowFn, /'event-count-badge' : 'event-count-single'/, '[5] groups keep the badge, single puffs show plain text');
assert.match(eventRowFn, /group\.count === 1 \? 'puff' : 'puffs'/);
assert.doesNotMatch(eventRowFn, /element\([^\n]*podLabel/, '[5] the pod is not shown in the row');
assert.equal((eventRowFn.match(/aria-label'[^\n]*podLabel/g) ?? []).length, 2, '[5] the pod stays in both aria-labels');
assert.match(chartsJs, /'12 AM'[\s\S]*'12 PM'/, '[5] clock labels use capitals');
assert.doesNotMatch(readFileSync(new URL('../js/grouping.js', import.meta.url), 'utf8'), /formatGroup(?:Date)?TimeRange/, '[5] unused range helpers are deleted');
assert.match(backupJs, /new Date\(event\.timestamp\)\.toLocaleTimeString\(\)/, '[5] CSV export keeps exact times');

const splitByPodAndDay = [
  mkEv('p1-d1', 0, 'pod-1', '2026-12-28'),
  mkEv('p2-d1', 10, 'pod-2', '2026-12-28'),
  mkEv('p1-d2', 20, 'pod-1', '2026-12-29')
];
const splitGroups = groupPuffs(splitByPodAndDay, groupPods);
assert.equal(splitGroups.length, 3, 'different pods or days never group even within 60 seconds');
assert.deepEqual(splitGroups.map(g => g.eventIds[0]), ['p1-d2', 'p2-d1', 'p1-d1'], 'groups are returned newest-first');

// v1.9.7 tests: Pod History editing, Pod Cost editing, sorting/date format, and frozen replaced-pod delta adjustments.
const podEditNow = '2026-12-28T15:00:00.000Z';
const podEditState = createDefaultState();
podEditState.pods = [
  { id: 'pod-1', number: 1, basePuffs: 0, startedAt: '2026-12-20T08:00:00.000Z', endedAt: '2026-12-22T12:00:00.000Z', finalPuffs: 10 },
  { id: 'pod-2', number: 2, basePuffs: 0, startedAt: '2026-12-22T12:00:00.000Z', endedAt: '2026-12-25T12:00:00.000Z', finalPuffs: 20 },
  { id: 'pod-3', number: 3, basePuffs: 0, startedAt: '2026-12-25T12:00:00.000Z', endedAt: null, finalPuffs: null }
];
podEditState.activePodId = 'pod-3';
podEditState.events = [
  { id: 'ev-a', podId: 'pod-1', timestamp: '2026-12-22T11:30:00.000Z', createdAt: '2026-12-22T11:30:00.000Z', localDate: '2026-12-22' },
  { id: 'ev-b', podId: 'pod-2', timestamp: '2026-12-22T12:30:00.000Z', createdAt: '2026-12-22T12:30:00.000Z', localDate: '2026-12-22' },
  { id: 'ev-c', podId: 'pod-3', timestamp: '2026-12-26T10:00:00.000Z', createdAt: '2026-12-26T10:00:00.000Z', localDate: '2026-12-26' }
];
podEditState.podPurchases = [
  { id: 'pur-2', podId: 'pod-2', podNumber: 2, amountPaise: 25000, purchasedAt: '2026-12-22T12:00:00.000Z', localDate: '2026-12-22' }
];
const lifetimeBeforePodEdit = getCounts(podEditState).lifetime;

// 1. Editing a pod's puffs leaves Lifetime unchanged and sets updatedAt.
applyEditReplacedPod(podEditState, 'pod-1', { finalPuffs: 42, puffsEdited: true, nowISO: podEditNow });
assert.equal(podEditState.pods[0].finalPuffs, 42);
assert.equal(podEditState.pods[0].updatedAt, podEditNow);
assert.equal(getCounts(podEditState).lifetime, lifetimeBeforePodEdit, 'editing pod finalPuffs must leave Lifetime unchanged');

// 2. Moving replaced time moves puffs & next pod startedAt, updates both counts & updatedAt.
applyEditReplacedPod(podEditState, 'pod-1', { endedAtISO: '2026-12-22T13:00:00.000Z', finalPuffs: 42, puffsEdited: false, nowISO: '2026-12-28T15:01:00.000Z' });
assert.equal(podEditState.pods[1].startedAt, '2026-12-22T13:00:00.000Z', 'next pod startedAt must follow replacedAt');
assert.equal(podEditState.events.find(e => e.id === 'ev-b').podId, 'pod-1', 'ev-b logged at 12:30 moves to pod-1');
assert.equal(podEditState.events.find(e => e.id === 'ev-b').updatedAt, '2026-12-28T15:01:00.000Z');
assert.equal(podEditState.pods[0].finalPuffs, 43, 'pod-1 gains +1 moved puff (manual offset preserved)');
assert.equal(podEditState.pods[1].finalPuffs, 19, 'pod-2 loses -1 moved puff');

// Moving backward with a manually typed puff count: typed number wins for edited pod, next pod still adjusts.
applyEditReplacedPod(podEditState, 'pod-1', { endedAtISO: '2026-12-22T11:00:00.000Z', finalPuffs: 99, puffsEdited: true, nowISO: '2026-12-28T15:02:00.000Z' });
assert.equal(podEditState.events.find(e => e.id === 'ev-a').podId, 'pod-2');
assert.equal(podEditState.events.find(e => e.id === 'ev-b').podId, 'pod-2');
assert.equal(podEditState.pods[0].finalPuffs, 99, 'typed puff count wins for edited pod');
assert.equal(podEditState.pods[1].finalPuffs, 21, 'pod-2 receives both moved puffs');

// Validation checks: future, before start, after next replaced time.
assert.throws(() => applyEditReplacedPod(podEditState, 'pod-1', { endedAtISO: '2026-12-29T00:00:00.000Z', nowISO: podEditNow }), /future/);
assert.throws(() => applyEditReplacedPod(podEditState, 'pod-1', { endedAtISO: '2026-12-20T07:00:00.000Z', nowISO: podEditNow }), /after this pod started/);
assert.throws(() => applyEditReplacedPod(podEditState, 'pod-1', { endedAtISO: '2026-12-25T13:00:00.000Z', nowISO: podEditNow }), /before the next pod/);

// 3. Editing pod cost from either Pod History or Expenses changes the single podPurchases record (never copies into expenses).
applyEditReplacedPod(podEditState, 'pod-2', { costPaise: 32000, nowISO: '2026-12-28T15:03:00.000Z' });
assert.equal(podEditState.podPurchases.length, 1);
assert.equal(podEditState.expenses.length, 0);
assert.equal(getSpendSummary(podEditState, new Date(2026, 11, 28)).monthlyPaise, 32000);

applyEditPodPurchase(podEditState, 'pur-2', { amountPaise: 41000, localDate: '2026-12-23', nowISO: '2026-12-28T15:04:00.000Z' });
assert.equal(podEditState.podPurchases.length, 1);
assert.equal(podEditState.expenses.length, 0, 'editing pod cost must never copy into expenses');
assert.equal(getSpendSummary(podEditState, new Date(2026, 11, 28)).monthlyPaise, 41000);
assert.equal(getMonthExpenses(podEditState, '2026-12').find(e => e.id === 'pur-2').isPodPurchase, true);

// Adding a cost to pod-1 creates a record dated the day pod-1 started.
applyEditReplacedPod(podEditState, 'pod-1', { costPaise: 20000, nowISO: '2026-12-28T15:05:00.000Z' });
const pur1 = podEditState.podPurchases.find(p => p.podId === 'pod-1');
assert.ok(pur1, 'new pod purchase must be created for pod-1');
assert.equal(pur1.localDate, '2026-12-20', 'new cost on pod-1 is dated when pod-1 started');

// 4. Removing a pod cost keeps the pod in Pod History.
applyDeletePodPurchase(podEditState, 'pur-2');
assert.equal(podEditState.podPurchases.find(p => p.id === 'pur-2'), undefined);
assert.ok(podEditState.pods.find(p => p.id === 'pod-2'), 'removing pod cost must keep pod in Pod History');
// Blank cost in Edit Pod removes its purchase too.
applyEditReplacedPod(podEditState, 'pod-1', { costPaise: null, nowISO: '2026-12-28T15:06:00.000Z' });
assert.equal(podEditState.podPurchases.length, 0);
assert.ok(podEditState.pods.find(p => p.id === 'pod-1'));

// 5. Legacy pod editing preserves original field names and leaves Lifetime unchanged.
podEditState.legacy.podHistory = [
  { pod_number: 1, puff_count: 33, date: '2026-12-01', custom_note: 'keep-me' },
  { pod_number: 2, puffs: 44, changed_on: '2026-12-10T10:00:00.000Z' }
];
const lifetimeBeforeLegacy = getCounts(podEditState).lifetime;
applyEditLegacyPod(podEditState, 0, { puffs: 55, dateValue: '2026-12-02', nowISO: podEditNow });
assert.equal(podEditState.legacy.podHistory[0].puff_count, 55, 'legacy puff_count field name preserved');
assert.equal(podEditState.legacy.podHistory[0].date, '2026-12-02', 'legacy date field name preserved');
assert.equal(podEditState.legacy.podHistory[0].custom_note, 'keep-me', 'extra legacy keys preserved');
assert.equal(Object.hasOwn(podEditState.legacy.podHistory[0], 'puffs'), false);
assert.equal(getCounts(podEditState).lifetime, lifetimeBeforeLegacy);

// 6. Pod History sorted newest replaced date first (fixes 4,5,6,3,2,1 bug) with date-only format (no invented time).
const orderState = createDefaultState();
orderState.legacy.podHistory = [
  { pod_number: 1, puffs: 10, changed_on: '2026-12-01' },
  { pod_number: 2, puffs: 20, changed_on: '2026-12-05' },
  { pod_number: 3, puffs: 30, changed_on: '2026-12-10' }
];
orderState.pods = [
  { id: 'pod-4', number: 4, basePuffs: 0, startedAt: '2026-12-10T00:00:00.000Z', endedAt: '2026-12-15T10:00:00.000Z', finalPuffs: 40 },
  { id: 'pod-5', number: 5, basePuffs: 0, startedAt: '2026-12-15T10:00:00.000Z', endedAt: '2026-12-20T10:00:00.000Z', finalPuffs: 50 },
  { id: 'pod-6', number: 6, basePuffs: 0, startedAt: '2026-12-20T10:00:00.000Z', endedAt: '2026-12-25T10:00:00.000Z', finalPuffs: 60 },
  { id: 'pod-7', number: 7, basePuffs: 0, startedAt: '2026-12-25T10:00:00.000Z', endedAt: null, finalPuffs: null }
];
orderState.activePodId = 'pod-7';
const historyRows = getPodHistoryRows(orderState);
assert.deepEqual(historyRows.map(r => r.title), ['Pod 6', 'Pod 5', 'Pod 4', 'Pod 3', 'Pod 2', 'Pod 1'], 'Pod History must sort newest replaced date first');
const costRowState = structuredClone(orderState);
costRowState.podPurchases = [{ id: 'cost-6', podId: 'pod-6', podNumber: 6, amountPaise: 65000, purchasedAt: '2026-12-20T10:00:00.000Z', localDate: '2026-12-20' }];
assert.equal(getPodHistoryRows(costRowState)[0].compactDetail, '25 Dec 2026, ₹650', '[6] date with year, then cost');
const legacyDateOnlyFormatted = formatPodReplacedDate('2026-12-01');
assert.doesNotMatch(legacyDateOnlyFormatted, /:/, 'date-only legacy record must not invent a time');

// 7. Frozen replaced-pod delta adjustments across local undo, delete, group delete, edit timestamp move, and sync podId reassignment.
const deltaState = createDefaultState();
deltaState.pods = [
  { id: 'p1', number: 1, basePuffs: 0, startedAt: '2026-12-01T00:00:00.000Z', endedAt: '2026-12-10T12:00:00.000Z', finalPuffs: 50 }, // manual offset
  { id: 'p2', number: 2, basePuffs: 0, startedAt: '2026-12-10T12:00:00.000Z', endedAt: '2026-12-20T12:00:00.000Z', finalPuffs: 30 },
  { id: 'p3', number: 3, basePuffs: 0, startedAt: '2026-12-20T12:00:00.000Z', endedAt: null, finalPuffs: null }
];
deltaState.activePodId = 'p3';
deltaState.events = [
  { id: 'd1', podId: 'p1', timestamp: '2026-12-05T10:00:00.000Z', createdAt: '2026-12-05T10:00:00.000Z', localDate: '2026-12-05' },
  { id: 'd2', podId: 'p1', timestamp: '2026-12-06T10:00:00.000Z', createdAt: '2026-12-06T10:00:00.000Z', localDate: '2026-12-06' },
  { id: 'd3', podId: 'p2', timestamp: '2026-12-15T10:00:00.000Z', createdAt: '2026-12-15T10:00:00.000Z', localDate: '2026-12-15' },
  { id: 'd4', podId: 'p2', timestamp: '2026-12-16T10:00:00.000Z', createdAt: '2026-12-16T10:00:00.000Z', localDate: '2026-12-16' },
  { id: 'd5', podId: 'p1', timestamp: '2026-12-07T10:00:00.000Z', createdAt: '2026-12-28T10:00:00.000Z', localDate: '2026-12-07' }
];
applyUndoLastPuff(deltaState, podEditNow);
assert.equal(deltaState.pods[0].finalPuffs, 49, 'undo of replaced-pod puff lowers finalPuffs by 1');
applyDeletePuffEvent(deltaState, 'd1', podEditNow);
assert.equal(deltaState.pods[0].finalPuffs, 48, 'delete of replaced-pod puff lowers finalPuffs by 1');
applyDeleteGroupPuffEvents(deltaState, ['d3', 'd4'], podEditNow);
assert.equal(deltaState.pods[1].finalPuffs, 28, 'group delete lowers replaced-pod finalPuffs by group count');
applyEditPuffEvent(deltaState, 'd2', '2026-12-15T12:00:00.000Z', {}, podEditNow);
assert.equal(deltaState.events.find(e => e.id === 'd2').podId, 'p2');
assert.equal(deltaState.pods[0].finalPuffs, 47, 'edit timestamp out of p1 lowers p1 finalPuffs by 1');
assert.equal(deltaState.pods[1].finalPuffs, 29, 'edit timestamp into p2 raises p2 finalPuffs by 1');
// Sync reassignment of podId shifts -1 / +1 across replaced pods.
applyServerSync(deltaState, {
  serverTime: '2026-12-28T16:00:00.000Z',
  events: [{ id: 'd2', podId: 'p1', timestamp: '2026-12-06T12:00:00.000Z', createdAt: '2026-12-06T10:00:00.000Z', localDate: '2026-12-06', updatedAt: '2026-12-28T16:00:00.000Z' }]
});
assert.equal(deltaState.pods[0].finalPuffs, 48, 'sync reassignment into p1 raises p1 finalPuffs by 1');
assert.equal(deltaState.pods[1].finalPuffs, 28, 'sync reassignment out of p2 lowers p2 finalPuffs by 1');

// v1.9.10 [4] Undo an accidental pod.
const podUndoNow = '2026-12-29T10:00:00.000Z';
const makePodUndoState = () => {
  const draft = createDefaultState();
  draft.pods = [
    { id: 'u1', number: 1, basePuffs: 0, startedAt: '2026-12-01T00:00:00.000Z', endedAt: '2026-12-05T00:00:00.000Z', finalPuffs: 2, updatedAt: '2026-12-05T00:00:00.000Z' },
    { id: 'u2', number: 2, basePuffs: 0, startedAt: '2026-12-05T00:00:00.000Z', endedAt: '2026-12-10T00:00:00.000Z', finalPuffs: 1, updatedAt: '2026-12-10T00:00:00.000Z' },
    { id: 'u3', number: 3, basePuffs: 0, startedAt: '2026-12-10T00:00:00.000Z', endedAt: '2026-12-20T00:00:00.000Z', finalPuffs: 2, updatedAt: '2026-12-20T00:00:00.000Z' },
    { id: 'u4', number: 4, basePuffs: 0, startedAt: '2026-12-20T00:00:00.000Z', endedAt: null, finalPuffs: null, updatedAt: '2026-12-20T00:00:00.000Z' }
  ];
  draft.activePodId = 'u4';
  draft.events = [['a', 'u1', '02'], ['b', 'u1', '03'], ['c', 'u2', '06'], ['d', 'u3', '11'], ['e', 'u3', '12'], ['f', 'u4', '21']].map(([id, podId, day]) => ({
    id, podId, timestamp: `2026-12-${day}T10:00:00.000Z`, createdAt: `2026-12-${day}T10:00:00.000Z`,
    updatedAt: `2026-12-${day}T10:00:00.000Z`, localDate: `2026-12-${day}`
  }));
  draft.podPurchases = [['u2', 2, 60000, '05'], ['u3', 3, 62000, '10'], ['u4', 4, 65000, '20']].map(([podId, podNumber, amountPaise, day]) => ({
    id: `cost-${podId}`, podId, podNumber, amountPaise, purchasedAt: `2026-12-${day}T00:00:00.000Z`, localDate: `2026-12-${day}`
  }));
  assert.equal(validateAppState(draft), true);
  return draft;
};
const eventsExceptPod = draft => draft.events.map(({ podId, ...rest }) => rest);

// Undo the latest pod: Pod 3 runs again, its cost goes, no puff is lost or touched.
const undoLatest = makePodUndoState();
const latestEventsBefore = eventsExceptPod(undoLatest);
const latestCountsBefore = getCounts(undoLatest);
const latestSpendBefore = getSpendSummary(undoLatest, new Date(2026, 11, 29)).monthlyPaise;
const latestInfo = getPodUndoInfo(undoLatest, 'u3');
assert.equal(latestInfo.title, 'Added Pod 4 by mistake?');
assert.equal(latestInfo.text, 'Undo it to keep Pod 3 running. No puffs are lost. The ₹650 cost is removed.');
assert.equal(latestInfo.confirmText, null, '[4] undoing the latest pod must not ask');
const latestResult = applyRemovePodReplacement(undoLatest, 'u3', podUndoNow);
assert.equal(validateAppState(undoLatest), true);
assert.equal(formatPodUndoMessage(latestResult), '↩️ Pod 3 is running again. ₹650 cost removed.');
assert.equal(undoLatest.activePodId, 'u3');
const reopened = undoLatest.pods.find(p => p.id === 'u3');
assert.deepEqual([reopened.endedAt, reopened.finalPuffs, reopened.basePuffs, reopened.updatedAt], [null, null, 0, podUndoNow]);
assert.equal(undoLatest.pods.some(p => p.id === 'u4'), false);
assert.equal(getCurrentPodPuffs(undoLatest), 3, '[4] Pod 3 keeps its 2 puffs and gains the 1 from Pod 4');
assert.deepEqual(eventsExceptPod(undoLatest), latestEventsBefore, '[4] moved puffs must keep updatedAt and every other field');
assert.equal(getCounts(undoLatest).lifetime, latestCountsBefore.lifetime);
assert.equal(getCounts(undoLatest).today, latestCountsBefore.today);
assert.deepEqual(undoLatest.podPurchases.map(p => p.id), ['cost-u2', 'cost-u3']);
assert.equal(getSpendSummary(undoLatest, new Date(2026, 11, 29)).monthlyPaise, latestSpendBefore - 65000);
assert.equal(undoLatest.pods.find(p => p.id === 'u1').updatedAt, '2026-12-05T00:00:00.000Z', '[4] untouched pods keep updatedAt');
assert.throws(() => applyRemovePodReplacement(undoLatest, 'u3', podUndoNow), /already running/);
assert.throws(() => applyRemovePodReplacement(undoLatest, 'missing', podUndoNow), /no longer exists/);

// A total corrected by hand survives, together with the later pod's own base count.
const undoCorrected = makePodUndoState();
undoCorrected.pods[2].finalPuffs = 90;
undoCorrected.pods[3].basePuffs = 4;
applyRemovePodReplacement(undoCorrected, 'u3', podUndoNow);
assert.equal(undoCorrected.pods.find(p => p.id === 'u3').basePuffs, 92, '[4] 90 - 2 logged + 4 base');
assert.equal(getCurrentPodPuffs(undoCorrected), 95);
assert.equal(validateAppState(undoCorrected), true);
const undoLowered = makePodUndoState();
undoLowered.pods[2].finalPuffs = 0;
applyRemovePodReplacement(undoLowered, 'u3', podUndoNow);
assert.equal(undoLowered.pods.find(p => p.id === 'u3').basePuffs, 0, '[4] base count never goes below 0');
assert.equal(validateAppState(undoLowered), true);

// Join two older pods: totals add up, later pods and their costs move down one number.
const undoOlder = makePodUndoState();
undoOlder.pods[0].finalPuffs = 50;
const olderEventsBefore = eventsExceptPod(undoOlder);
const olderInfo = getPodUndoInfo(undoOlder, 'u1');
assert.equal(olderInfo.title, 'Added Pod 2 by mistake?');
assert.equal(olderInfo.text, 'Undo it to join Pod 1 and Pod 2 into one pod. No puffs are lost. The ₹600 cost is removed.');
assert.equal(olderInfo.confirmText, "Join Pod 1 and Pod 2 into one pod? They can't be split again. Later pods move down one number.");
const olderResult = applyRemovePodReplacement(undoOlder, 'u1', podUndoNow);
assert.equal(validateAppState(undoOlder), true);
assert.equal(formatPodUndoMessage(olderResult), '↩️ Pod 1 and Pod 2 joined. ₹600 cost removed.');
const joined = undoOlder.pods.find(p => p.id === 'u1');
assert.deepEqual([joined.number, joined.finalPuffs, joined.endedAt], [1, 51, '2026-12-10T00:00:00.000Z']);
assert.equal(undoOlder.activePodId, 'u4', '[4] joining older pods leaves the current pod running');
assert.deepEqual(undoOlder.pods.map(p => [p.id, p.number, p.updatedAt]), [['u1', 1, podUndoNow], ['u3', 2, podUndoNow], ['u4', 3, podUndoNow]]);
assert.deepEqual(undoOlder.podPurchases.map(p => [p.podId, p.podNumber]), [['u3', 2], ['u4', 3]]);
assert.deepEqual(eventsExceptPod(undoOlder), olderEventsBefore, '[4] moved puffs must keep updatedAt');
assert.equal(undoOlder.events.filter(e => e.podId === 'u1').length, 3);

// No recorded cost: the cost text is left out everywhere.
const undoFree = makePodUndoState();
undoFree.podPurchases = [];
assert.equal(getPodUndoInfo(undoFree, 'u3').text, 'Undo it to keep Pod 3 running. No puffs are lost.');
assert.equal(formatPodUndoMessage(applyRemovePodReplacement(undoFree, 'u3', podUndoNow)), '↩️ Pod 3 is running again.');
assert.equal(validateAppState(undoFree), true);
assert.equal(getPodUndoInfo(undoFree, 'u3'), null, '[4] a running pod has nothing to undo');

// Deleting a moved puff from the widget wins on the next sync, because the move did not bump updatedAt.
const undoSynced = makePodUndoState();
applyRemovePodReplacement(undoSynced, 'u3', podUndoNow);
const undoSyncResult = applyServerSync(undoSynced, {
  serverTime: '2026-12-29T10:01:00.000Z',
  events: [{ id: 'f', deletedAt: '2026-12-22T00:00:00.000Z', updatedAt: '2026-12-22T00:00:00.000Z' }]
});
assert.equal(undoSyncResult.removedCount, 1, '[4] a puff undone from the widget must not come back');

assert.match(editPodDialogMatch[0], /id="podUndoCard"[^>]*hidden[\s\S]*id="podUndoButton"[^>]*type="button" data-pod-undo>Undo</);
assert.match(uiJs, /fillPodUndoCard\(null\);\s*\$\('editPodKind'\)\.value = 'legacy'/, '[4] imported pods must hide the undo card');
assert.match(css, /\.pod-undo-button\s*\{[^}]*min-height:\s*44px/, '[4] Undo must be at least 44pt tall');
assert.match(css, /\.toast\s*\{[^}]*width:\s*max-content/);
assert.match(uiJs, /UNDO_TOAST_MS = 8000/);
assert.match(appJs, /control\.hasAttribute\('data-pod-undo'\)[^\n]*\n\s*triggerHaptic\('undo'/, '[4] every new Undo button uses the undo haptic');
assert.match(puffEngineJs, /export async function removePodReplacement\(podId\) \{\s*try \{ await saveSnapshot\(/, '[4] a snapshot is saved first');

// v1.9.10 [7] Every new effect respects prefers-reduced-motion, and windows close immediately.
let reducedMotion = true;
let played = 0;
globalThis.window = {
  matchMedia: query => ({ matches: query.includes('prefers-reduced-motion') && reducedMotion }),
  setTimeout: () => 0
};
const makeMotionNode = (attrs = {}) => ({
  style: {}, dataset: {}, textContent: 'old', offsetTop: 0, removed: false,
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  getAttribute: name => attrs[name] ?? '0',
  getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }),
  matches: () => false,
  querySelectorAll: () => [],
  get firstElementChild() { return makeMotionNode(); },
  append() { throw new Error('nothing may be added to the page under reduced motion'); },
  insertBefore() { throw new Error('nothing may be added to the page under reduced motion'); },
  remove() { this.removed = true; },
  animate() { played += 1; return { cancel() {} }; }
});
const effectCalls = {
  animateDialogOpen: () => motion.animateDialogOpen(makeMotionNode()),
  animateDialogOpenFrom: () => motion.animateDialogOpen(makeMotionNode(), makeMotionNode()),
  raiseBars: () => motion.raiseBars([makeMotionNode()]),
  spinUndoGlyph: () => motion.spinUndoGlyph(makeMotionNode()),
  animateToastPop: () => motion.animateToastPop(makeMotionNode()),
  moveLiquid: () => motion.moveLiquid(makeMotionNode(), makeMotionNode(), 10, 40),
  growFromLeft: () => motion.growFromLeft([makeMotionNode()]),
  growClockBars: () => motion.growClockBars([makeMotionNode({ x1: '5', y1: '6' })]),
  popHeatmap: () => motion.popHeatmap([makeMotionNode()], 15),
  popBadge: () => motion.popBadge(makeMotionNode()),
  hop: () => motion.hop(makeMotionNode()),
  animateRowInsert: () => {
    const row = makeMotionNode({ 'data-row': 'new' });
    motion.animateRowInsert({ offsetTop: 0, querySelectorAll: () => [row] }, 'data-row', new Set(['new']), new Map());
  }
};
for (const [name, run] of Object.entries(effectCalls)) {
  played = 0;
  reducedMotion = true;
  run();
  assert.equal(played, 0, `[7] ${name} must not animate under prefers-reduced-motion`);
  reducedMotion = false;
  run();
  assert.ok(played > 0, `[7] ${name} must animate otherwise`);
}
reducedMotion = true;
played = 0;
motion.launchBubbles(makeMotionNode(), 20);
motion.slideRowOut(makeMotionNode(), makeMotionNode(), 48, null);
motion.flyTo(makeMotionNode(), makeMotionNode());
motion.flyTo(makeMotionNode(), makeMotionNode(), '🪙');
motion.floatLabel(makeMotionNode(), '+₹10');
motion.breatheOut(makeMotionNode());
motion.pulseLimit(makeMotionNode());
let cardsDrawn = 0;
motion.slideStory({ ...makeMotionNode(), children: [makeMotionNode()] }, 1, () => { cardsDrawn += 1; });
assert.equal(cardsDrawn, 1, '[8] the next card is simply drawn under reduced motion');
const reducedWords = makeMotionNode();
motion.fadeWords(reducedWords, 'Hold');
assert.equal(reducedWords.textContent, 'Hold', '[7] the words change at once under reduced motion');
motion.animateRowRemoval({ get children() { throw new Error('no layout reads under reduced motion'); } }, { rows: new Map([['gone', { node: makeMotionNode() }]]), height: 90 }, () => 'gone');
const reducedGlide = makeMotionNode();
motion.glideTo(reducedGlide, 4);
assert.equal(reducedGlide.style.gridColumn, '4', '[4] the highlight changes place at once under reduced motion');
const reducedTile = makeMotionNode();
reducedTile.classList = { list: [], add(name) { this.list.push(name); } };
motion.lightTile(reducedTile);
assert.deepEqual(reducedTile.classList.list, ['is-unlocked'], '[1] a badge tile lights up at once under reduced motion');
assert.equal(motion.captureRowTops({ querySelectorAll() { throw new Error('no layout reads under reduced motion'); } }, 'data-row').size, 0);
motion.revealOnScroll(new Map([[makeMotionNode(), () => { throw new Error('must not play'); }]]))();
const reducedLine = makeMotionNode();
motion.runToastCountdown(reducedLine, 8000);
assert.equal(reducedLine.removed, true, '[7] the countdown line is left out under reduced motion');
const reducedPill = makeMotionNode();
motion.flipText(reducedPill, 'Pod 5');
assert.equal(reducedPill.textContent, 'Pod 5', '[7] the pill changes at once under reduced motion');
assert.equal(played, 0);

const calls = [];
const fakeDialog = { ...makeMotionNode(), open: true, close() { this.open = false; calls.push('close'); } };
closeDialog(fakeDialog);
assert.equal(fakeDialog.open, false, '[7] closeDialog closes the window immediately');
reducedMotion = false;
fakeDialog.open = true;
globalThis.document = { createElement() { calls.push('copy'); throw new Error('stop here'); } };
assert.throws(() => closeDialog(fakeDialog), /stop here/);
assert.equal(fakeDialog.open, false, '[7] the window closes before its copy is made, whatever the copy does');
assert.deepEqual(calls, ['close', 'close', 'copy']);
let sourceLookups = 0;
const grownDialog = { ...makeMotionNode(), open: false, showModal() { this.open = true; }, close() { this.open = false; } };
showDialog(grownDialog, () => { sourceLookups += 1; return makeMotionNode(); });
assert.equal(sourceLookups, 1, '[6] a window looks up what it grows out of as it opens');
assert.throws(() => closeDialog(grownDialog), /stop here/);
assert.equal(sourceLookups, 2, '[6] and again as it closes, because the chart may have been redrawn');
assert.equal(grownDialog.open, false, '[6] it still closes immediately');
delete globalThis.document;
delete globalThis.window;

assert.match(uiJs, /const animate = previousGroupCounts !== null && !\$\('screenHistory'\)\.hidden;/, '[7] lists check the hidden attribute');
const renderAppFn = uiJs.slice(uiJs.indexOf('export function renderApp('), uiJs.indexOf('export function fillPodCost('));
assert.doesNotMatch(renderAppFn, /offsetParent|getBoundingClientRect|playScreenIntro|playPodChange/, '[7] redraws neither measure layout nor replay effects');
assert.match(appJs, /if \(changed\) playScreenIntro\(valid, \{ bySwipe \}\);/, '[7] screen effects play only when the screen changes');
assert.doesNotMatch(css, /\.pod-bottle-(?:liquid|surface)\s*\{[^}]*transition/, '[7] the liquid moves by transform only');

// v1.9.11 [1] A new milestone plays over the Today ring once, and its tile lights up once on Trends.
const seenKey = `${DB_NAME}-seen`;
const nothingSeen = { streakDay: null, badges: [], tiles: [], jars: null };
const fakeStorage = { items: {}, getItem(key) { return this.items[key] ?? null; }, setItem(key, value) { this.items[key] = value; } };
Object.defineProperty(globalThis, 'localStorage', { value: fakeStorage, configurable: true });
assert.deepEqual(readSeen(), nothingSeen, '[1] nothing is waiting at first');
const seenJars = {
  money: { paise: 305000, coins: 17, pill: '61% left', caption: '₹1,950 spent of ₹5,000', over: false },
  saved: { paise: 92625, coins: 26, pill: '106 days', caption: '285 puffs saved' }
};
const someSeen = { streakDay: '2026-12-30', badges: ['saved-100'], tiles: ['saved-100', 'streak-3'], jars: seenJars };
saveSeen(someSeen);
assert.deepEqual(readSeen(), someSeen, '[1] waiting badges, and [2] the jar amounts you last saw, survive a restart');
const damagedJars = JSON.stringify({ jars: { ...seenJars, saved: { ...seenJars.saved, coins: 2800 } } });
for (const damaged of ['{not json', '[]', 'null', '{"streakDay":5,"badges":"x","tiles":[1,null],"jars":{"money":{}}}', damagedJars]) {
  fakeStorage.items[seenKey] = damaged;
  assert.deepEqual(readSeen(), nothingSeen, `[1] damaged storage is ignored: ${damaged}`);
}
Object.defineProperty(globalThis, 'localStorage', { get() { throw new Error('blocked'); }, configurable: true });
assert.deepEqual(readSeen(), nothingSeen, '[1] blocked storage is ignored');
assert.doesNotThrow(() => saveSeen({ badges: [], tiles: ['blocked'] }));
delete globalThis.localStorage;
assert.doesNotMatch(uiJs, /launchConfetti\(\$\('badgesGrid'\)\)/, '[1] confetti must not burst from a hidden or off-screen grid');
assert.match(uiJs, /launchConfetti\(moment\.icon\)/, '[1] confetti starts at the badge in the ring');
assert.match(appJs, /document\.addEventListener\('click', event => \{\s*endMoment\(\);/, '[1] any tap ends a moment before anything else');
assert.match(appJs, /async function syncOnOpen\(\) \{[\s\S]*?finally \{\s*releaseMoments\(\);/, '[1] moments wait for the first sync, even one that fails');
assert.match(css, /\.ring-moment\s*\{[^}]*pointer-events:\s*none/, '[1] a moment never blocks the ring');

// v1.9.11 [2] The jars keep the amounts you last saw, and move only once Spend is open and they are on screen.
const catchUpJarsFn = uiJs.match(/export function catchUpJars\([\s\S]*?\n\}/)?.[0] ?? '';
assert.match(catchUpJarsFn, /whenOnScreen\(\$\('moneyJarCard'\)/, '[2] the jars wait until they are on screen');
assert.match(catchUpJarsFn, /if \(\$\('screenSpend'\)\.hidden\) \{\s*catchUpJars\(\);/, '[2] leaving Spend first keeps the change waiting');
assert.match(catchUpJarsFn, /if \(prefersReducedMotion\(\)\) \{\s*moveJar\('money'\);\s*moveJar\('saved'\);/, '[2] reduced motion shows the current amounts at once');
assert.equal((uiJs.match(/launchCoinRain\(/g) ?? []).length, 1, '[2] coins only rain from one place');
assert.match(catchUpJarsFn, /rain && [^\n]*launchCoinRain\(\$\('savedJarSvg'\)\)/, '[2] and only while Spend is open');

// v1.9.11 [3] The morning after a day within the limit shows the streak and what that day saved, once a day.
const morning = new Date(2026, 11, 26, 8, 0);
assert.deepEqual(getMorningStreak(streakState, morning), { streak: 3, savedPaise: 0 }, '[3] no savings are shown before they are set up');
const savingStreak = structuredClone(streakState);
Object.assign(savingStreak.settings, { usualDailyPuffs: 40, defaultPodCostPaise: 65000, puffsPerPod: 200 });
savingStreak.legacy.dailyTotals['2026-12-25'] = 15;
assert.deepEqual(getMorningStreak(savingStreak, morning), { streak: 3, savedPaise: 8125 }, '[3] 25 puffs fewer than usual at ₹3.25 each');
savingStreak.settings.usualDailyPuffs = 12;
assert.equal(getMorningStreak(savingStreak, morning).savedPaise, 0, '[3] savings are never negative');
savingStreak.legacy.dailyTotals['2026-12-25'] = 21;
assert.equal(getMorningStreak(savingStreak, morning), null, '[3] nothing after a day over the limit');
assert.equal(getMorningStreak(streakState, new Date(2026, 11, 27, 8, 0)), null, '[3] nothing after a day with no entries');
assert.match(uiJs, /seen\.streakDay === today \? null : getMorningStreak\(/, '[3] shown once a day');
assert.match(uiJs, /remember\(\{ streakDay: today \}\)/);

// v1.9.11 [4] One highlight slides between the tabs, and one between the ranges on Trends.
for (const [row, pill] of [['bottom-nav', 'navGlide'], ['range-chips', 'rangeGlide']]) {
  assert.match(html, new RegExp(`class="${row} glide-host"[^>]*>\\s*<span id="${pill}" class="glide [^"]*" aria-hidden="true">`), `[4] ${pill} must be the first child of its row, under the buttons`);
}
for (let column = 1; column <= 5; column += 1) assert.match(css, new RegExp(`\\.glide-host > :nth-child\\(${column + 1}\\) \\{ grid-column: ${column}; \\}`), '[4] every button keeps its own column');
assert.doesNotMatch(css, /\.(?:nav-item|range-chip)\.is-active\s*\{[^}]*background/, '[4] only the highlight has a background');
assert.match(appJs, /if \(active && changed\) \{\s*highlightButton\(\$\('navGlide'\), link\);/, '[4] it moves only when the screen changes');

// v1.9.11 [5] One removed entry or expense slides out and its list closes up.
const rowsBefore = [
  { key: 'day', offsetLeft: 15, offsetTop: 2, offsetWidth: 300, offsetHeight: 30 },
  { key: 'a', offsetLeft: 15, offsetTop: 32, offsetWidth: 300, offsetHeight: 48 }
];
const captured = motion.captureRows({ children: rowsBefore, offsetHeight: 82 }, node => node.key);
assert.equal(captured.height, 82);
assert.deepEqual([...captured.rows.keys()], ['day', 'a']);
assert.deepEqual({ ...captured.rows.get('a'), node: undefined }, { node: undefined, left: 15, top: 32, width: 300, height: 48 });
const redrawRowsFn = uiJs.match(/function redrawRows\([\s\S]*?\n\}/)?.[0] ?? '';
assert.match(redrawRowsFn, /animate && !prefersReducedMotion\(\)/, '[5] reduced motion reads no layout and just redraws');
assert.match(redrawRowsFn, /gone\.length === 1 \? captureRows\(list, rowKey\) : null/, '[5] layout is read only when one row was really removed');
assert.equal((uiJs.match(/^\s*redrawRows\(/gm) ?? []).length, 4, '[5] entries and expenses, on their screen and in their window');
assert.match(uiJs, /redrawRows\(container, animate && !newIds\.size,/, '[5] entries move only while History is open');
assert.match(uiJs, /redrawRows\(container, previousExpenseIds !== null && !\$\('screenSpend'\)\.hidden,/, '[5] expenses move only while Spend is open');

// v1.9.11 [6] The day breakdown grows out of the bar or circle you tapped.
assert.match(appJs, /showDialog\(\$\('dayDetailDialog'\), \(\) => document\.querySelector\(sourceFor\(getShownDay\(\)\)\)\);\s*playDayDetailIntro\(\);/);
assert.match(appJs, /#chart7 \[data-day-date="\$\{day\}"\]/);
assert.match(appJs, /#heatmapGrid \[data-heatmap-date="\$\{day\}"\]/);

// v1.9.11 [7] Words fade when the breathing step changes, and ripples spread only as you breathe out.
const sosFn = appJs.match(/function updateSosUI\(\) \{[\s\S]*?\n\}/)?.[0] ?? '';
assert.match(sosFn, /if \(\$\('sosPhase'\)\.textContent !== step\.phase\) \{\s*fadeWords\(/, '[7] nothing replays each second');
assert.match(sosFn, /step\.stepClass === 'is-exhale'\) breatheOut\(/);
assert.match(sosFn, /!sosRunning\)[^\n]*\.breath-ripple[^\n]*remove\(\)/, '[7] pausing stops the ripples');
assert.match(appJs, /\$\('sosPhase'\)\.textContent = getSosStepState\(sosSecondsLeft\)\.phase;[^\n]*\n\s*showDialog\(\$\('sosDialog'\)\)/, '[7] Breathe in is there when the window opens');

// v1.9.11 [8] Story cards glide in from the side you tapped.
assert.match(appJs, /const direction = opening \? 0 : Math\.sign\(next - storyIndex\);/, '[8] story cards glide in from the side you tapped, but not as the story opens');
assert.match(appJs, /showStoryCard\(0, \{ opening: true \}\);/);
assert.match(css, /\.story-shell\s*\{[^}]*overflow:\s*clip/, '[8] a gliding card never widens the screen');

// v1.9.11 [9] Reaching the daily limit gives the ring one slow pulse. Confetti is kept for good news.
assert.match(appJs, /if \(hitLimit && !\$\('screenToday'\)\.hidden\) pulseLimit\(\$\('dailyRingWrap'\)/, '[9] the pulse needs the ring to be on screen');
assert.doesNotMatch(appJs, /launchConfetti\(\$\('dailyRingWrap'\)\)/);

// v1.9.12 The launch screen is in the page itself, never takes a tap and always leaves.
assert.match(html, /<body>\s*(?:<!--[^>]*-->\s*)?<div id="launchScreen" class="launch-screen" aria-hidden="true">/, 'the launch screen must be the first thing drawn');
assert.match(css, /\.launch-screen\s*\{[^}]*pointer-events:\s*none;[^}]*animation:\s*launch-timeout/, 'the launch screen must let taps through and time out by itself');
assert.match(css, /prefers-reduced-motion: reduce\) \{[\s\S]*\.launch-screen \{ display: none; \}/);
assert.equal((appJs.match(/^\s*leaveLaunchScreen\(\);/gm) ?? []).length, 2, 'it leaves once the app is drawn, and if starting fails');

// v1.9.13 iPhones draw the infinity emoji as a square of its own, so the Lifetime icon is drawn in the page.
assert.match(html, /<span class="stat-icon icon-mint" aria-hidden="true"><svg [^>]*><path [^>]*\/><\/svg><\/span><span class="stat-label">Lifetime</, 'the Lifetime icon must be drawn, not an emoji');
assert.match(css, /\.stat-icon svg \{[^}]*stroke: currentColor/, 'the Lifetime icon takes the colour of its tile');

// v1.9.13 [1] An open window covers the toast, so its errors show inside it, under the field they are about.
assert.match(appJs, /if \(!showFormError\(message\)\) toast\(message, true\);/, '[1] a toast is only for errors with no window open');
const errorFields = new Function(`return ${appJs.match(/const ERROR_FIELDS = (\{[\s\S]*?\n\});/)[1]}`)();
const fieldFor = (form, message) => errorFields[form].find(([pattern]) => pattern.test(message))?.[1];
for (const [form, rules] of Object.entries(errorFields)) {
  const formHtml = html.match(new RegExp(`<form id="${form}"[\\s\\S]*?</form>`))?.[0] ?? '';
  for (const [, id] of rules) assert.match(formHtml, new RegExp(` id="${id}"`), `[1] ${id} must be in ${form}`);
  assert.match(formHtml, /class="dialog-actions/, `[1] ${form} has a place for an error about no single field`);
}
const settingsJs = readFileSync(new URL('../js/settings.js', import.meta.url), 'utf8');
for (const [, message] of settingsJs.matchAll(/throw new Error\('([^']+)'\)/g)) assert.ok(fieldFor('settingsForm', message), `[1] no Settings field for: ${message}`);
assert.equal(fieldFor('quitPlanForm', 'Quit date must be after the start date.'), 'planQuitDateInput');
assert.equal(fieldFor('quitPlanForm', 'Enter a starting puff count between 1 and 100,000.'), 'planStartPuffsInput');
assert.equal(fieldFor('editPodForm', 'Replaced date and time cannot be in the future.'), 'editPodReplacedInput');
assert.equal(fieldFor('editPodForm', 'Enter a pod cost between ₹0 and ₹1,000,000.'), 'editPodCostInput');
assert.equal(fieldFor('expenseForm', 'Choose a valid expense date.'), 'expenseDateInput');
assert.match(appJs, /addEventListener\('invalid',[\s\S]*?\}, true\);/, '[1] what the browser itself finds wrong is shown the same way');
assert.match(appJs, /addEventListener\('close', \(\) => \{\s*clearFieldErrors\(dialog, false\);/, '[1] a window never opens with an old error');

// v1.9.13 [2] A finished breathing session blooms, with the confetti in front of its window.
assert.match(appJs, /stopSosTimer\(\);\s*finishBreathing\(\$\('sosCircle'\), \$\('sosSeconds'\)\);/);
const animationsJs = readFileSync(new URL('../js/animations.js', import.meta.url), 'utf8');
assert.match(animationsJs, /\(originEl\?\.closest\?\.\('dialog\[open\]'\) \?\? document\.body\)\.append\(layer\)/, '[2] confetti falls inside the window it starts from');

// v1.9.13 [3] The main chart rises each time Trends opens, and never on a refresh.
assert.match(uiJs, /screenId === 'trends'\) \{\s*if \(!bySwipe\) \{\s*riseChart\(\$\('chart7'\)\);/);
assert.equal((uiJs.match(/riseChart\(/g) ?? []).length, 1, '[3] it rises only as the screen opens');

// v1.9.13 [4] The amounts under Monthly Budget count to their new values, while Spend is open.
const showAmountFn = uiJs.match(/function showAmount\([\s\S]*?\n\}/)?.[0] ?? '';
assert.match(showAmountFn, /if \(from === value\) return;/, '[4] a refresh never cuts a count short');
assert.match(showAmountFn, /\$\('screenSpend'\)\.hidden \? value/, '[4] nothing counts while Spend is closed');
for (const id of ['monthlyExpenseTotal', 'monthlyBudgetTotal', 'monthlyBudgetRemaining', 'costPerDayValue', 'monthForecastValue', 'budgetMeterPercent']) {
  assert.match(uiJs, new RegExp(`showAmount\\('${id}',`));
  assert.doesNotMatch(uiJs, new RegExp(`\\$\\('${id}'\\)\\.textContent = `), `[4] ${id} is only written in one place`);
}

// v1.9.13 [5] Show all pods unfolds its list, and Show more raises the rows it added.
assert.match(uiJs, /unfoldList\(container, 'data-pod-row', '\.history-show-more-wrap', \(\) => \{\s*renderPodHistory\(state\);/);
assert.match(uiJs, /riseRows\(\[\.\.\.allContainer\.children\]\.slice\(shown\)\);/);
let listDraws = 0;
globalThis.window = { matchMedia: () => ({ matches: true }) };
motion.unfoldList({ animate() { throw new Error('must not animate'); }, get offsetHeight() { throw new Error('no layout reads under reduced motion'); } }, 'data-row', '.footer', () => { listDraws += 1; });
delete globalThis.window;
assert.equal(listDraws, 1, '[5] the list is simply redrawn under reduced motion');

// v1.9.13 [6] Settings sections open and close smoothly, and still open directly when a button leads to one.
assert.match(appJs, /event\.preventDefault\(\);\s*toggleSection\(summary\.parentElement\);/);
assert.match(appJs, /querySelectorAll\('\.settings-section'\)\.forEach\(settleSection\);\s*\$\('settingsSectionDaily'\)\.open = /, '[6] an unfinished move never closes a section that was just opened');
globalThis.window = { matchMedia: () => ({ matches: true }) };
const plainSection = { open: false, querySelector: () => ({ animate() { throw new Error('must not animate'); } }) };
motion.toggleSection(plainSection);
assert.equal(plainSection.open, true, '[6] a section opens at once under reduced motion');
motion.toggleSection(plainSection);
assert.equal(plainSection.open, false);
delete globalThis.window;

// v1.9.13 [7] Cards ease in and out, filled in before they arrive and left as they were while they leave.
for (const card of ['importWelcome', 'backupReminder', 'quitPlanCard', 'nicotineGuessCard', 'budgetAlertBanner', 'updateNotice']) {
  assert.doesNotMatch(uiJs + appJs, new RegExp(`\\$\\('${card}'\\)\\.hidden = `), `[7] ${card} goes through showCard`);
}
assert.match(uiJs, /if \(card\.hidden !== visible\) return;/, '[7] a refresh changes nothing');
assert.match(uiJs, /if \(previousNumbers === null \|\| !card\.parentElement\.offsetHeight\) card\.hidden = !visible;/, '[7] nothing moves as the app opens, or on a screen that is closed');
assert.ok(renderAppFn.lastIndexOf('showCard(') < renderAppFn.indexOf('previousNumbers = {') && renderAppFn.indexOf('renderBackupReminder(') < renderAppFn.indexOf('previousNumbers = {'), '[7] every card is drawn before the first drawing counts as done');
assert.match(uiJs, /if \(stale\) \{\s*\$\('backupReminderText'\)[\s\S]*?\}\s*showCard\(reminder, stale\);/, '[7] the reminder keeps its words while it leaves');

// v1.9.13 [8] The year's bars fill in when you scroll to them, once each time you open Spend.
assert.match(uiJs, /screenId === 'spend'\) \{\s*cancelReveals = revealOnScroll\(new Map\(\[\[\$\('chartYearSpend'\), sweepHorizontalBars\]\]\), 0\.6\);/);
assert.match(css, /\.awaits-reveal \.hbar-fill,[^{]*\{ opacity: 0; \}/, '[8] the bars stay empty until then');

// v1.9.14 [1] Spend can look back at earlier months and years.
const periods = await import('../js/periods.js');
const newYear = new Date(2027, 0, 1, 19, 0);
const spendPast = createDefaultState();
spendPast.settings.monthlyBudgetPaise = 200000;
spendPast.podPurchases = [{ id: 'sp1', podId: 'pod-initial', podNumber: 1, amountPaise: 65000, localDate: '2026-12-25' }, { id: 'sp2', podId: 'pod-initial', podNumber: 2, amountPaise: 65000, localDate: '2027-01-01' }];
spendPast.expenses = [{ id: 'se1', amountPaise: 45000, category: 'E-liquid', note: '', localDate: '2026-11-30' }, { id: 'se2', amountPaise: 10000, category: 'Other', note: '', localDate: '2025-06-02' }];
assert.equal(periods.getFirstSpendDate(spendPast), '2025-06-02');
const thisMonth = periods.getBudgetPeriod(spendPast, 0, newYear);
assert.deepEqual([thisMonth.back, thisMonth.max, thisMonth.label, thisMonth.end], [0, 19, 'January 2027', newYear]);
const december = periods.getBudgetPeriod(spendPast, 1, newYear);
assert.equal(december.label, 'December 2026', '[1] one step back from January is last December');
const decemberSpend = getSpendSummary(spendPast, december.end);
assert.deepEqual([decemberSpend.monthlyPaise, decemberSpend.daysInMonth, decemberSpend.costPerDayPaise], [65000, 31, 2097], '[1] a past month is averaged over all its days');
assert.equal(periods.getBudgetPeriod(spendPast, 99, newYear).label, 'June 2025', '[1] it stops at the first month with spending');
assert.equal(periods.getBudgetPeriod(createDefaultState(), 3, newYear).back, 0, '[1] with no spending there is nothing to go back to');
const lastYear = periods.getYearPeriod(spendPast, 1, newYear);
const spend2026 = getYearlySpendSummary(spendPast, lastYear.end, newYear);
assert.deepEqual([lastYear.label, lastYear.max, spend2026.totalPaise, spend2026.elapsedMonths], ['2026', 2, 110000, 2], '[1] 2026 is still there in 2027');
assert.equal(spend2026.monthlyTotals.some(month => month.isCurrent), false, '[1] no month of a past year is marked as this month');
assert.equal(getYearlySpendSummary(spendPast, newYear).monthlyTotals[0].isCurrent, true);
assert.ok(shellFiles.includes('js/periods.js'), '[1] the new module works offline too');
for (const name of ['budget', 'year']) {
  const stepper = html.match(new RegExp(`data-stepper="${name}"[\\s\\S]*?</div>`))?.[0] ?? '';
  assert.deepEqual([...stepper.matchAll(/data-step="(-?\d)"/g)].map(match => match[1]), ['1', '0', '-1'], `[1] ${name} goes back, to the present and forward`);
}
const renderBudgetFn = uiJs.slice(uiJs.indexOf('function renderBudget('), uiJs.indexOf('export function renderMonthExpensesModal('));
assert.match(renderBudgetFn, /const used = current\.budgetPercent;/, '[1] alerts are always about this month');
assert.match(uiJs, /export function playScreenIntro\([^]*?turnedParts = [^\n]*\n\s*presentTimer = window\.setTimeout\(returnToPresent, SCREEN_SLIDE_MS\);/, '[1] a screen always opens on the present');

// v1.9.14 [2] Trends can look back at earlier ranges, weeks, months and years.
const trendPast = createDefaultState();
trendPast.legacy.dailyTotals = { '2025-12-30': 50, '2026-08-01': 10, '2026-12-20': 5, '2026-12-27': 7, '2027-01-01': 3 };
const weekNow = periods.getTrendPeriod(trendPast, '7d', 0, newYear);
assert.deepEqual([weekNow.label, weekNow.comparison.currentTotal, weekNow.before], ['26 Dec 2026 – 1 Jan', 10, null]);
const weekBefore = periods.getTrendPeriod(trendPast, '7d', 1, newYear);
assert.deepEqual([weekBefore.label, weekBefore.comparison.currentTotal, weekBefore.before], ['19 Dec – 25 Dec 2026', 5, 'the week before'], '[2] the windows follow on from each other');
const oldest = periods.getTrendPeriod(trendPast, '7d', 999, newYear);
assert.ok(oldest.comparison.currentSeries.some(day => day.date === '2025-12-30'), '[2] the furthest step reaches the first record');
assert.equal(periods.getTrendPeriod(trendPast, '7d', oldest.max + 1, newYear).back, oldest.max);
const year2026 = periods.getTrendPeriod(trendPast, '1y', 1, newYear);
assert.deepEqual([year2026.label, year2026.comparison.currentTotal, year2026.comparison.previousTotal, year2026.comparison.currentSeries.length], ['2026', 22, 50, 12], '[2] 1Y goes back a calendar year at a time');
assert.equal(formatPeriodDeltaCopy(year2026.comparison, year2026.before).text, '56% fewer than 2025');
const weeksNow = periods.getHeatmapPeriod(trendPast, 0, 15, newYear);
const weeksBefore = periods.getHeatmapPeriod(trendPast, 1, 15, newYear);
const cellsNow = getHeatmapSeries(trendPast, { now: weeksNow.end, limit: 10 }).cells;
const cellsBefore = getHeatmapSeries(trendPast, { now: weeksBefore.end, today: newYear, limit: 10 }).cells;
assert.equal(periods.daysBetween(cellsBefore.at(-1).date, cellsNow[0].date), 1, '[2] no day is skipped or shown twice');
assert.equal(cellsBefore.some(cell => cell.isToday || cell.isFuture), false, '[2] earlier weeks have no today');
const patternsPast = createDefaultState();
patternsPast.events = ['2026-11-05', '2026-12-31', '2027-01-01'].map((date, index) => ({ id: `pp${index}`, localDate: date, timestamp: `${date}T06:00:00.000Z`, createdAt: `${date}T06:00:00.000Z`, podId: 'pod-initial' }));
assert.deepEqual([0, 1, 2, 3, 9].map(back => { const { label, events } = periods.getEntriesPeriod(patternsPast, back, newYear); return `${label} ${events.length}`; }),
  ['All time 3', 'January 2027 1', 'December 2026 1', 'November 2026 1', 'November 2026 1']);

// v1.9.14 [3] The day breakdown turns day by day, and the entries window month by month.
assert.deepEqual([0, 1, 2, 5000].map(back => periods.getDayPeriod(trendPast, back, newYear).date), ['2027-01-01', '2026-12-31', '2026-12-30', '2025-12-30'], '[3] it stops at the first record');
assert.equal(periods.getDayPeriod(trendPast, 1, newYear).label, 'Thursday');
assert.match(uiJs, /export function clearAllEventsModal\(\) \{\s*past\.entries = 0;/, '[3] the window opens on all entries');

// v1.9.14 [4] Any past month or year has its story.
const offeredStory = periods.getStoryChoice(trendPast, null, null, newYear);
assert.deepEqual([offeredStory.kind, offeredStory.back, offeredStory.max, offeredStory.story.title], ['year', 1, 2, 'Your 2026'], '[4] in the first week of January the past year is offered first');
assert.equal(periods.getStoryChoice(trendPast, 'year', 0, newYear).story.title, 'Your 2027');
assert.equal(periods.getStoryChoice(trendPast, 'month', null, newYear).story.title, 'Your January');
assert.equal(periods.getStoryChoice(trendPast, 'month', 1, newYear).story.title, 'Your December 2026', '[4] a month of another year names it');
const decemberCards = buildStoryCards(trendPast, newYear, null, periods.getStoryChoice(trendPast, 'month', 1, newYear).story);
assert.equal(decemberCards.at(-1).headline, '12 puffs', '[4] the cards are about that month only');
assert.equal(buildStoryCards(trendPast, newYear).at(-1).headline, '22 puffs', '[4] without a choice, the offered story plays');

// v1.9.14 A count never leaves the range between its two numbers, even if the first frame is timed early.
const countFrames = [];
globalThis.window = { matchMedia: () => ({ matches: false }) };
globalThis.requestAnimationFrame = frame => countFrames.push(frame);
const countNode = {};
motion.animateNumber(countNode, 100, 200, value => value, { duration: 500 });
countFrames.shift()(performance.now() - 60);
assert.equal(countNode.textContent, 100);
countFrames.shift()(performance.now() + 900);
assert.equal(countNode.textContent, 200);
delete globalThis.window;
delete globalThis.requestAnimationFrame;

// v1.9.15 [1] The storage card, and a clean-up that always leaves something to recover from.
const { pickOldSnapshots } = await import('../js/database.js');
const { formatBytes } = await import('../js/statistics.js');
const copyAt = (day, valid = true) => ({ id: `s${day}`, createdAt: `2026-12-${String(day).padStart(2, '0')}T08:00:00.000Z`, state: valid ? createDefaultState() : { broken: true } });
assert.deepEqual(pickOldSnapshots([copyAt(1), copyAt(5), copyAt(3), copyAt(4), copyAt(2)]).map(item => item.id), ['s2', 's1'], '[1] the newest three stay');
assert.deepEqual(pickOldSnapshots([copyAt(1), copyAt(2), copyAt(3), copyAt(4, false)]).map(item => item.id), ['s4'], '[1] a damaged copy does not count as one of them');
assert.deepEqual(pickOldSnapshots([copyAt(1), copyAt(2)]), []);
assert.deepEqual(pickOldSnapshots([copyAt(1, false)]), [], '[1] nothing is removed when none can be restored');
assert.deepEqual([0, 300, 1024 * 900, 1024 * 1024 * 21.37].map(formatBytes), ['0 KB', '1 KB', '900 KB', '21.4 MB']);
assert.match(uiJs, /cancelReveals = whenOnScreen\(\$\('storageCard'\), measureStorage, 0\.5\);/, '[1] copies are only read while the card is on screen');
assert.match(appJs, /if \(pendingRestoreKind === 'clean'\) \{\s*pendingRestoreKind = null;\s*const \{ bytes \} = await removeOldSnapshots\(\);/, '[1] only after confirming');

// v1.9.15 [2] The ring fills once, as the app opens. A refresh meanwhile doesn't cut the count short.
assert.match(appJs, /await refreshState\(\);\s*leaveLaunchScreen\(\);\s*playOpening\(\);/);
assert.equal((appJs.match(/playOpening\(\)/g) ?? []).length, 1);
const openFrames = [];
globalThis.window = { matchMedia: () => ({ matches: false }) };
globalThis.requestAnimationFrame = frame => openFrames.push(frame);
let cutShort = 0;
globalThis.cancelAnimationFrame = () => { cutShort += 1; };
const openNode = { textContent: '15' };
motion.animateNumber(openNode, 0, 15, String);
motion.animateNumber(openNode, 15, 15, String);
assert.deepEqual([cutShort, openNode.textContent], [0, '15'], '[2] the same number lets the count run on');
motion.animateNumber(openNode, 15, 16, String);
assert.equal(cutShort, 1, '[2] a new number takes over');
for (const name of ['window', 'requestAnimationFrame', 'cancelAnimationFrame']) delete globalThis[name];

// v1.9.15 [3] Everything that turns by swiping has its ‹ › bar too, and scrolling still works over it.
const swipes = [...html.matchAll(/data-swipe="(\w+)"/g)].map(match => match[1]);
assert.deepEqual(swipes.slice().sort(), ['budget', 'heat', 'trend', 'year']);
for (const name of swipes) assert.match(html, new RegExp(`data-stepper="${name}"`), `[3] ${name} can also be turned with buttons`);
assert.match(css, /\[data-swipe\],\s*\.stepper \{ touch-action: pan-y; \}/);
assert.match(uiJs, /const turnTo = \(page, draw\) => \(swiped \? draw\(\) : turnPage/, '[3] a page turned by hand is not animated twice');

// v1.9.15 [4] The empty months of both year charts fold out and in.
assert.equal((chartsJs.match(/unfoldMonths\(\w+List, next\w*\);/g) ?? []).length, 2);
globalThis.window = { matchMedia: () => ({ matches: true }) };
const monthList = { hidden: true, animate() { throw new Error('must not animate'); } };
motion.unfoldMonths(monthList, true);
assert.equal(monthList.hidden, false, '[4] they show at once under reduced motion');
delete globalThis.window;

// v1.9.15 [5] The preset highlight glides, and always matches the amount in the field.
assert.match(uiJs, /if \(to && to !== from\) glidePreset\(host, from, to\);/);
assert.equal((appJs.match(/syncBudgetPresets\(/g) ?? []).length, 5, '[5] on every way to open or change the budget');

// v1.9.15 [6] A tick for a finished export, and only then.
assert.match(appJs, /await exportJSON\(\);[\s\S]{0,160}drawTick\(\$\('exportJsonButton'\)/);
assert.match(appJs, /await exportCSV\(\);\s*drawTick\(\$\('exportCsvButton'\)/);

// v1.9.15 [7] The status pill eases between online and offline, but not as the app opens.
assert.match(appJs, /if \(currentState && words\.textContent !== label\) changeStatus\(status, draw\);\s*else draw\(\);/);

// v1.9.16 [1] A card is the only box: nothing inside one draws its own, and every card shares one outline.
const cssRule = selector => css.match(new RegExp(`(?:^|\\n)${selector.replace(/[.\\-]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? assert.fail(`no rule for ${selector}`);
for (const inner of ['.hero-metrics', '.chart-container', '.stepper', '.streak-metric', '.badge-tile', '.badge-tile.is-unlocked', '.year-metric', '.toggle-row']) {
  assert.doesNotMatch(cssRule(inner), /border:|border-color|background/, `[1] ${inner} must not be a box inside a card`);
}
for (const card of ['.panel', '.hero-panel', '.stat-card']) {
  assert.match(cssRule(card), /border: 1px solid var\(--card-line\);/, `[1] ${card} uses the shared outline`);
  assert.match(cssRule(card), /border-radius: 22px;/);
}

// v1.9.16 [2] Every section has an emoji and a title, and small labels use normal letters in one style.
for (const heading of html.match(/<div class="section-heading">[\s\S]*?<\/h2>/g)) assert.match(heading, /<h2><span aria-hidden="true">[^<]+ <\/span>/, '[2] a section title starts with its emoji');
assert.deepEqual([...html.matchAll(/>([^<>]*[A-Z]{4,} ?[A-Z]*)</g)].map(match => match[1]).filter(text => !/JSON/.test(text)), [], '[2] no label is written in capitals');
assert.doesNotMatch(css, /text-transform: uppercase/);
assert.match(html, /id="yearlyKicker" class="section-meta"/);
assert.match(html, /Tap any month to see its expenses/);

// v1.9.16 [3] One main and one quieter button style, all the same height, and one size of pill.
for (const button of ['.secondary-button, .primary-button, .danger-button', '.quick-tool-pill', '.show-more-button']) {
  assert.match(cssRule(button), /min-height: 46px;/, `[3] ${button} has the shared height`);
  assert.match(cssRule(button), /border-radius: 16px;/);
}
for (const quiet of ['.secondary-button', '.undo-button', '.quick-tool-pill', '.show-more-button']) assert.match(cssRule(quiet), /background: var\(--surface-raised\);/, `[3] ${quiet} is the quieter style`);
assert.doesNotMatch(html + css, /subtle-button|quick-tool-sos|pod-replace-btn/);
assert.match(css, /\.section-meta, \.jar-pill, \.comparison-badge, \.nicotine-pill, \.history-count, \.event-tag-pill \{/);

// v1.9.17 A tap on the empty space around any window closes it, and typed changes can be brought back.
assert.match(appJs, /document\.querySelectorAll\('dialog'\)\.forEach\(dialog => \{[\s\S]*?const offerBack = bringBack => toast\([^\n]*undoLabel: 'Keep editing'[^\n]*\n\s*closeOnOutsideTap\(dialog, offerBack\);/, 'every window closes on a tap outside');
{
  const listeners = {};
  const field = { type: 'text', value: '40', dispatchEvent() {} };
  const box = { left: 12, right: 363, top: 47, bottom: 400 };
  const dialog = {
    open: false, scrollLeft: 0,
    showModal() { this.open = true; }, close() { this.open = false; },
    querySelectorAll: selector => (selector.startsWith('input') ? [field] : []),
    getBoundingClientRect: () => box,
    addEventListener: (type, listener) => { listeners[type] = listener; }
  };
  let bringBack = null;
  closeOnOutsideTap(dialog, restore => { bringBack = restore; });
  const realNow = performance.now;
  let clock = 1000;
  performance.now = () => clock;
  const tap = ([x1, y1], [x2, y2] = [x1, y1], target = dialog) => {
    listeners.pointerdown({ target, isPrimary: true, clientX: x1, clientY: y1 });
    listeners.click({ target, clientX: x2, clientY: y2 });
  };
  const reopen = () => { field.value = '40'; bringBack = null; showDialog(dialog); clock += 1000; };
  reopen(); tap([100, 600]);
  assert.deepEqual([dialog.open, bringBack], [false, null], 'a tap outside closes, without a message when nothing changed');
  reopen(); tap([100, 200]);
  assert.equal(dialog.open, true, 'a tap inside does not close');
  tap([100, 200], [100, 600]);
  assert.equal(dialog.open, true, 'a drag that starts inside does not close');
  tap([100, 600], [100, 200]);
  assert.equal(dialog.open, true, 'nor one that ends in it');
  tap([100, 600], [100, 600], field);
  assert.equal(dialog.open, true, 'a tap on something in the window does not close');
  dialog.close(); reopen(); clock -= 900; tap([100, 600]);
  assert.equal(dialog.open, true, 'the second tap of a double tap does not close');
  clock += 900; field.value = '55'; tap([100, 600]);
  assert.equal(dialog.open, false);
  field.value = '40'; bringBack(); clock += 1000;
  assert.deepEqual([dialog.open, field.value], [true, '55'], 'what was typed comes back');
  bringBack = null; tap([100, 600]);
  assert.ok(!dialog.open && bringBack, 'and it is still unsaved after that');
  performance.now = realNow;
}

// v1.9.18 Closing a window eases out. The copy looks the same as the window did, blur included, so nothing jumps.
const realBackdrop = css.match(/\.app-dialog::backdrop \{([^}]*)\}/)[1];
const ghostBackdrop = css.match(/\.dialog-ghost-backdrop \{([^}]*)\}/)[1];
for (const look of ['background: rgba(12, 8, 24, 0.78);', 'backdrop-filter: blur(8px);']) assert.ok(realBackdrop.includes(look) && ghostBackdrop.includes(look), `the closing copy keeps ${look}`);
assert.match(ghostBackdrop, /pointer-events: none/, 'and never takes a tap');

// v1.9.19 Screens can be swiped. A chart keeps the swipe only while it has more to show that way.
assert.ok(shellFiles.includes('js/swipes.js'), 'the swipe module works offline too');
assert.match(appJs, /bindScreenSwipes\(\{[^}]*order: SCREEN_ORDER/);
assert.match(css, /\.app-shell \{[^}]*touch-action: pan-y;/, 'the browser leaves sideways swipes to the app');
{
  const { trackSwipe } = await import('../js/swipes.js');
  const listeners = {};
  const oldWindow = globalThis.window;
  globalThis.window = {
    addEventListener: (type, listener) => { listeners[type] = listener; },
    removeEventListener: (type, listener) => { if (listeners[type] === listener) delete listeners[type]; },
    setTimeout: run => run()
  };
  const finger = (x, y, timeStamp) => ({ pointerId: 1, isPrimary: true, button: 0, type: 'pointermove', clientX: x, clientY: y, timeStamp });
  const drag = (points, start) => {
    const seenAt = [];
    let released = null;
    trackSwipe(finger(...points[0]), direction => start(direction) && { move: x => seenAt.push(x), release: speed => { released = speed; } }, () => {});
    points.slice(1).forEach(point => listeners.pointermove?.(finger(...point)));
    listeners.pointerup?.(finger(...points.at(-1)));
    return { seenAt, released };
  };
  assert.deepEqual(drag([[200, 300, 0], [180, 302, 10], [140, 304, 20]], () => true), { seenAt: [-10, -50], released: -4 }, 'it follows the finger from rest');
  assert.deepEqual(drag([[200, 300, 0], [203, 330, 10], [120, 340, 20]], () => true), { seenAt: [], released: null }, 'scrolling is left alone');
  const asked = [];
  drag([[200, 300, 0], [230, 300, 10]], direction => { asked.push(direction); return false; });
  assert.deepEqual([asked, listeners.pointermove], [[1], undefined], 'one that is not wanted is dropped at once');
  globalThis.window = oldWindow;
}

// v1.9.20 [1] A tapped tab slides its screen in at its top, and a tap meanwhile is never held up.
const showScreenFn = appJs.match(/function showScreen\([\s\S]*?\n\}/)?.[0] ?? '';
assert.match(showScreenFn, /if \(!bySwipe\) settleScreens\(\);/, '[1] a second tap ends the slide that is under way');
assert.match(showScreenFn, /const slideTo = changed && !bySwipe \? prepareScreenSlide\(/, '[1] a swiped screen has moved already');
assert.ok(showScreenFn.indexOf('window.scrollTo(') < showScreenFn.indexOf('slideTo?.('), '[1] the new screen is at its top before it slides');

// v1.9.20 [2] Every window you open yourself grows out of what you tapped, and goes back into it.
const plainOpens = [...appJs.matchAll(/showDialog\(\$\('(\w+)'\)\);/g)].map(match => match[1]);
assert.deepEqual([...new Set(plainOpens)].sort(), ['budgetPromptDialog', 'sosDialog', 'storyDialog'], '[2] only a window that opens by itself or fills the screen has no source');
{
  const dialog = { open: false, showModal() { this.open = true; }, close() { this.open = false; }, querySelectorAll: () => [] };
  let asked = 0;
  const oldWindow = globalThis.window;
  globalThis.window = { innerHeight: 900, matchMedia: () => ({ matches: true }) };
  showDialog(dialog, () => { asked += 1; return null; });
  closeDialog(dialog);
  globalThis.window = oldWindow;
  assert.deepEqual([asked, dialog.open], [2, false], '[2] it is looked up again on closing, and may be gone by then');
}

// v1.9.20 [3] A window can be pulled down by its heading, far or fast enough to close it.
assert.match(appJs, /closeOnPullDown\(dialog, offerBack\);/, '[3] typed changes can be brought back here too');
assert.match(css, /\.dialog-heading \{[^}]*touch-action: none;/);
{
  const listeners = {};
  let grab = null;
  const oldWindow = globalThis.window;
  globalThis.window = {
    innerHeight: 900, matchMedia: () => ({ matches: true }),
    addEventListener: (type, listener) => { listeners[type] = listener; },
    removeEventListener: type => { delete listeners[type]; }
  };
  const dialog = {
    open: false, showModal() { this.open = true; }, close() { this.open = false; }, querySelectorAll: () => [],
    querySelector: () => ({ addEventListener: (type, listener) => { grab = listener; } })
  };
  closeOnPullDown(dialog, () => assert.fail('nothing was typed'));
  const at = (type, y, timeStamp, onButton = false) => ({ type, pointerId: 1, isPrimary: true, button: 0, clientY: y, timeStamp, target: { closest: () => onButton } });
  const pull = (points, last = 'pointerup', onButton = false) => {
    if (!dialog.open) showDialog(dialog);
    grab(at('pointerdown', ...points[0], onButton));
    points.slice(1).forEach(point => listeners.pointermove?.(at('pointermove', ...point)));
    listeners[last]?.(at(last, points.at(-1)[0], points.at(-1)[1] + 5));
    return dialog.open;
  };
  assert.equal(pull([[100, 0], [160, 300], [180, 600]]), true, '[3] a short slow pull springs back');
  assert.equal(pull([[100, 0], [240, 300], [260, 600]]), false, '[3] a long one closes');
  assert.equal(pull([[100, 0], [130, 10], [160, 20]]), false, '[3] and so does a flick');
  assert.equal(pull([[100, 0], [300, 300], [240, 400]]), true, '[3] pushing it back up cancels');
  assert.equal(pull([[100, 0], [300, 300]], 'pointercancel'), true);
  assert.equal(pull([[100, 0], [300, 300]], 'pointerup', true), true, '[3] the Close button stays a button');
  globalThis.window = oldWindow;
}

// v1.9.20 [4] Hold and slide along the main chart to read each bar. Taps and swipes stay as they are.
assert.match(appJs, /bindChartReader\(\$\('chart7'\)\);/);
{
  const { bindChartReader } = await import('../js/swipes.js');
  const listeners = {};
  let hold = null;
  let press = null;
  const oldWindow = globalThis.window;
  globalThis.window = {
    addEventListener: (type, listener) => { listeners[type] = listener; },
    removeEventListener: type => { delete listeners[type]; },
    setTimeout: run => { hold = run; return 1; }, clearTimeout: () => { hold = null; }
  };
  bindChartReader({ addEventListener: (type, listener) => { press = listener; }, querySelector: () => ({}) });
  const at = (x, y) => ({ pointerId: 1, isPrimary: true, button: 0, clientX: x, clientY: y });
  press(at(100, 100));
  assert.ok(hold && listeners.pointermove, '[4] it waits for a hold');
  listeners.pointermove(at(103, 102));
  assert.ok(hold, '[4] a finger is never quite still');
  listeners.pointermove(at(112, 100));
  assert.deepEqual([hold, listeners], [null, {}], '[4] moving first is a swipe or a scroll');
  globalThis.window = oldWindow;
}

// v1.9.20 [5] Another range on Trends reshapes the bars. 1Y has lying bars, so it still sweeps in.
const setTrendModeFn = uiJs.match(/export function setTrendMode\([\s\S]*?\n\}/)?.[0] ?? '';
assert.match(setTrendModeFn, /past\.trend \|\| mode === trendMode \|\| mode === '1y' \? null : readBars\(/, '[5] both charts have to end today');
assert.match(uiJs, /const changed = !swiped && !reshaping && /, '[5] the bars never move twice');
assert.match(chartsJs, /if \(!svg\.isConnected\) return;/, '[5] a chart that was redrawn is left alone');

// v1.9.20 [6] The digits that change roll like a counter. A refresh meanwhile never cuts a roll or a count short.
{
  const oldWindow = globalThis.window;
  const later = [];
  globalThis.window = { matchMedia: () => ({ matches: false }), setTimeout: run => later.push(run) };
  const oldDocument = globalThis.document;
  const part = () => ({ children: [], setAttribute() {}, animate() {}, append(...nodes) { this.children.push(...nodes); } });
  globalThis.document = { createElement: part, createTextNode: text => text };
  let drawn = [];
  const count = { textContent: '1,098', animate() {}, getClientRects: () => [1], replaceChildren(...nodes) { drawn = nodes; } };
  motion.rollDigits(count, '1,098', '1,099', true);
  assert.deepEqual(drawn.map(node => typeof node), ['string', 'string', 'string', 'string', 'object'], '[6] only the last digit turns');
  assert.deepEqual(drawn[4].children.map(node => node.textContent), ['9', '8', '9']);
  drawn = [];
  motion.rollDigits(count, '1,099', '1,099', false);
  assert.equal(drawn.length, 0, '[6] a refresh lets it finish');
  motion.rollDigits(count, '1,099', '999', false);
  later.shift()();
  assert.equal(count.textContent, '1,098', '[6] the end of an earlier roll changes nothing');
  later.shift()();
  assert.equal(count.textContent, '999');
  motion.rollDigits(count, '9', '10', true);
  assert.deepEqual(drawn.map(node => node.children?.[1].textContent), ['', '9'], '[6] a new digit comes from nowhere');
  globalThis.window = oldWindow;
  globalThis.document = oldDocument;
}

// v1.9.20 [7] The ring shrinks into a small header as Today scrolls, and only there.
{
  const oldWindow = globalThis.window;
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  const node = () => ({ style: {}, classList: { on: false, toggle(name, on) { this.on = on; } } });
  const [ring, header] = [node(), node()];
  assert.equal(motion.shrinkRing(ring, header, 0), 0);
  assert.deepEqual([ring.style.scale, ring.style.opacity, header.style.opacity], ['', '', '0'], '[7] at the top the ring is untouched');
  assert.equal(motion.shrinkRing(ring, header, 900), 1);
  assert.deepEqual([ring.style.opacity, header.style.opacity, ring.classList.on], ['0', '1', true], '[7] further down only the header is left, and the hidden ring takes no taps');
  globalThis.window = { matchMedia: () => ({ matches: true }) };
  assert.equal(motion.shrinkRing(ring, header, 900), 0, '[7] with Reduce Motion the ring simply scrolls away');
  globalThis.window = oldWindow;
}
assert.match(html, /id="miniHeader" class="mini-header" aria-hidden="true"/);
assert.match(uiJs, /!ring\.classList\.contains\('is-shrunk'\)\) nextMoment\(\)/, '[7] no moment plays in a ring you cannot see');

// v1.9.20 [8] A new month empties the Money jar and fills it again, once. The label turns with the jar.
const moveJarFn = uiJs.match(/function moveJar\([\s\S]*?\n\}/)?.[0] ?? '';
assert.ok(moveJarFn.indexOf('remember(') < moveJarFn.indexOf('startMonth('), '[8] it is remembered before it plays, so it never plays twice');
assert.match(moveJarFn, /from\.month && from\.month !== jars\.money\.month\) startMonth\(from\);/, '[8] a jar saved by an older version has no month, and just moves');
globalThis.window = { matchMedia: () => ({ matches: true }) };
assert.equal(motion.emptyJar([], { animate() { throw new Error('must not animate'); } }, 5, String), 0);
delete globalThis.window;

// v1.9.20 [9] Every empty list shows the same calm screen.
assert.equal((uiJs.match(/'empty-state'/g) ?? []).length, 1, '[9] it is made in one place');
assert.equal((uiJs.match(/(?:noExpenses|emptyState)\(/g) ?? []).length, 9);
assert.doesNotMatch(html, /empty-state/, '[9] and never shows before the data is there');

// v1.9.21 What you turn right after opening a screen stays. The one before it returns to the present first.
assert.ok(showScreenFn.indexOf('returnToPresent();') > 0 && showScreenFn.indexOf('returnToPresent();') < showScreenFn.indexOf('playScreenIntro('));

// v1.9.22 The launch screen shows the same bottle as the icon.
const bottle = readFileSync(new URL('../assets/icon.svg', import.meta.url), 'utf8').match(/<clipPath id="inside"><path d="([^"]+)"/)[1];
assert.ok(html.match(/<div id="launchScreen"[\s\S]*?<\/div>/)[0].includes(bottle));
for (const size of [180, 192, 512]) {
  const png = readFileSync(new URL(`../assets/icon-${size}.png`, import.meta.url));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [size, size, 2], `icon-${size}.png is ${size}px and opaque`);
}

console.log('Puff Tracker smoke tests passed: migration shape, aggregate history, counts, dates, budget arithmetic, zoom/CSP, sync merge, pod history/cost edits, frozen-pod deltas, and app-shell integrity.');
