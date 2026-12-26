import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createDefaultState, DB_NAME, validateAppState, localDateKey } from '../js/database.js';
import { parseLegacyJSON, validateBackupObject } from '../js/migration.js';
import { getCounts, countPuffs, getDailySeries, getPeakHours, getCurrentPodPuffs, getSpendSummary } from '../js/statistics.js';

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
delete oldStateShape.settings.hapticsEnabled;
assert.equal(validateAppState(oldStateShape), true);
assert.equal(validateAppState({ ...oldStateShape, settings: { ...oldStateShape.settings, hapticsEnabled: 'yes' } }), false, 'non-boolean hapticsEnabled should fail validation');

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

assert.throws(() => parseLegacyJSON({ date: '2026-02-30', daily_puffs: 0 }), /YYYY-MM-DD/);
assert.throws(() => parseLegacyJSON({ date: '2026-12-26', daily_puffs: -1 }), /whole number/);
assert.throws(() => parseLegacyJSON({ date: '2026-12-26', daily_history: [] }), /must be an object/);

const serviceWorker = readFileSync(new URL('../service-worker.js', import.meta.url), 'utf8');
assert.match(serviceWorker, /puff-tracker-shell-v6/, 'the static asset cache version must be bumped for this release');
const shellMatch = serviceWorker.match(/const APP_SHELL = \[([\s\S]*?)\];/);
assert.ok(shellMatch, 'service worker must declare its app shell');
const shellFiles = [...shellMatch[1].matchAll(/['"]\.\/([^'"]+)['"]/g)].map(match => match[1]);
assert.ok(shellFiles.includes('js/haptics.js'), 'haptics module must be cached in the app shell');
for (const path of shellFiles) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), `cached app-shell file exists: ${path}`);
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
assert.doesNotMatch(html, /<(?:script|link)[^>]+(?:src|href)=["']https?:\/\//i, 'app shell must not load remote scripts or styles');

console.log('Puff Tracker smoke tests passed: migration shape, aggregate history, counts, dates, budget arithmetic, and app-shell integrity.');
