import assert from 'node:assert/strict';
import { createDefaultState, validateAppState, localDateKey } from '../js/database.js';
import { parseLegacyJSON } from '../js/migration.js';
import { getCounts, countPuffs, getDailySeries, getPeakHours, getCurrentPodPuffs, getSpendSummary } from '../js/statistics.js';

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

const state = createDefaultState();
state.legacy = {
  lifetimePuffs: parsed.legacy.lifetimePuffs,
  dailyTotals: parsed.legacy.dailyTotals,
  podHistory: parsed.legacy.podHistory,
  podsUsed: parsed.legacy.podsUsed
};
state.pods[0].number = parsed.legacy.podsUsed;
state.pods[0].basePuffs = parsed.legacy.currentPodPuffs;
state.pods[0].id = 'pod-imported-current';
state.activePodId = 'pod-imported-current';
state.events.push({
  id: 'event-test-1',
  timestamp: '2026-12-26T05:30:00.000Z',
  createdAt: '2026-12-26T05:30:00.000Z',
  localDate: '2026-12-26',
  podId: state.activePodId
});
assert.equal(validateAppState(state), true);
assert.equal(validateAppState({ ...state, events: null }), false, 'corrupt event store should fail validation safely');
assert.equal(validateAppState({ ...state, activePodId: 'missing-pod' }), false, 'missing active pod should fail validation');
assert.deepEqual(getCounts(state), { today: 5, lifetime: 121, currentPod: 13, podsUsed: 3 });
assert.equal(countPuffs(state, '2026-12-25'), 5);
assert.equal(getCurrentPodPuffs(state), 13);
assert.equal(getPeakHours(state).length, 1);
assert.equal(getDailySeries(state, 7).length, 7);
assert.equal(getDailySeries(state, 30).length, 30);
assert.equal(localDateKey(new Date(2026, 11, 26)), '2026-12-26');

// Older local states/backups remain valid and are normalized with budget defaults on read.
const oldStateShape = createDefaultState();
delete oldStateShape.expenses;
delete oldStateShape.settings.monthlyBudgetPaise;
assert.equal(validateAppState(oldStateShape), true);

const budgetState = createDefaultState();
budgetState.settings.monthlyBudgetPaise = 150000; // ₹1,500
budgetState.expenses.push({
  id: 'expense-test-1', category: 'Accessories', note: 'Example', amountPaise: 25000,
  localDate: localDateKey(), occurredAt: new Date().toISOString()
});
budgetState.podPurchases.push({
  id: 'purchase-test-1', podId: budgetState.activePodId, podNumber: 1, amountPaise: 30000,
  localDate: localDateKey(), purchasedAt: new Date().toISOString()
});
assert.equal(validateAppState(budgetState), true);
const spend = getSpendSummary(budgetState);
assert.equal(spend.monthlyPaise, 55000);
assert.equal(spend.remainingPaise, 95000);
assert.equal(spend.budgetPercent, 37);

assert.throws(() => parseLegacyJSON({ date: '2026-02-30', daily_puffs: 0 }), /YYYY-MM-DD/);
assert.throws(() => parseLegacyJSON({ date: '2026-12-26', daily_puffs: -1 }), /whole number/);
console.log('Puff Tracker smoke tests passed, including monthly budget and expense validation.');
