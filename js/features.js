// Phase 4 feature calculations: step-down quit plan, streaks & milestone badges,
// week/month period comparisons, hourly day breakdowns, and rough-guess nicotine estimates.

import { localDateKey } from './database.js';
import { countPuffs, buildDailyTotalsMap, getDailySeries, getFirstRecordDate, getSavedJarSummary, getSpendSummary, FULL_MONTH_NAMES, formatShortDate } from './statistics.js';

export const MOOD_TAGS = ['Stress', 'Bored', 'Social', 'Habit', 'After meal', 'Driving', 'Other'];

const DAY_MS = 24 * 60 * 60 * 1000;

function parseDateKeyUTC(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function addDaysToKey(dateKey, offset) {
  const date = new Date(parseDateKeyUTC(dateKey) + offset * DAY_MS);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getQuitPlanProgress(state, now = new Date()) {
  const plan = state.settings?.quitPlan;
  if (!plan || !plan.enabled || !plan.startDate || !plan.quitDate || !Number.isSafeInteger(plan.startDailyPuffs) || plan.startDailyPuffs < 1) {
    return { configured: false, active: false, paused: false, todayTarget: null };
  }
  const today = localDateKey(now);
  const startMs = parseDateKeyUTC(plan.startDate);
  const quitMs = parseDateKeyUTC(plan.quitDate);
  const todayMs = parseDateKeyUTC(today);
  const totalDays = Math.max(1, Math.round((quitMs - startMs) / DAY_MS));
  const elapsedDays = Math.max(0, Math.min(totalDays, Math.round((todayMs - startMs) / DAY_MS)));
  const daysLeft = Math.max(0, Math.round((quitMs - todayMs) / DAY_MS));
  const ratio = elapsedDays / totalDays;
  const todayTarget = todayMs >= quitMs
    ? 0
    : Math.max(0, Math.round(plan.startDailyPuffs * (1 - ratio)));
  const percentElapsed = Math.round(ratio * 100);
  return {
    configured: true,
    active: !plan.paused,
    paused: Boolean(plan.paused),
    startDate: plan.startDate,
    quitDate: plan.quitDate,
    startDailyPuffs: plan.startDailyPuffs,
    totalDays,
    elapsedDays,
    daysLeft,
    percentElapsed,
    todayTarget,
    reachedQuitDate: todayMs >= quitMs
  };
}

export function getEffectiveDailyLimit(state, now = new Date()) {
  const plan = getQuitPlanProgress(state, now);
  if (plan.configured && plan.active && plan.todayTarget !== null) {
    return { limit: plan.todayTarget, source: 'plan' };
  }
  const fixed = state.settings?.dailyLimit ?? null;
  return { limit: fixed, source: fixed ? 'manual' : 'none' };
}

export function buildWeeklyBuckets(dailySeries, now = new Date()) {
  if (!Array.isArray(dailySeries) || dailySeries.length === 0) return [];
  const buckets = [];
  for (let end = dailySeries.length; end > 0; end -= 7) {
    const start = Math.max(0, end - 7);
    const slice = dailySeries.slice(start, end);
    if (!slice.length) continue;
    const hasData = slice.some(item => item.hasData);
    const total = hasData ? slice.reduce((sum, item) => sum + item.total, 0) : 0;
    const firstLabel = formatShortDate(slice[0].date, now);
    const lastLabel = formatShortDate(slice[slice.length - 1].date, now);
    buckets.unshift({
      date: slice[0].date,
      endDate: slice[slice.length - 1].date,
      rangeLabel: `${firstLabel} – ${lastLabel}`,
      label: firstLabel,
      daysCount: slice.length,
      isPartial: slice.length < 7,
      total,
      hasData
    });
  }
  return buckets;
}

function buildMonthlyBuckets(state, now = new Date(), dailyTotalsMap = null) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const firstDate = getFirstRecordDate(state);
  const firstMonth = firstDate ? firstDate.slice(0, 7) : null;
  const buckets = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const hasData = Boolean(firstMonth && monthKey >= firstMonth);
    let total = 0;
    if (hasData) {
      for (const [k, count] of map.entries()) {
        if (k.startsWith(monthKey)) total += count;
      }
    }
    buckets.push({
      date: monthKey,
      label: FULL_MONTH_NAMES[d.getMonth()],
      shortLabel: `${FULL_MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`,
      total,
      hasData,
      isCurrent: offset === 0
    });
  }
  return buckets;
}

export function getPeriodComparison(state, mode = '7d', now = new Date(), dailyTotalsMap = null) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const normalized = mode === 'week' ? '7d' : (mode === 'month' ? '30d' : mode);
  const daysMap = { '7d': 7, '30d': 30, '60d': 60, '90d': 90, '1y': 365 };
  const days = daysMap[normalized] ?? 7;
  const dailyCurrent = getDailySeries(state, days, now, map);
  const prevEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const dailyPrev = getDailySeries(state, days, prevEnd, map);
  const currentTotal = dailyCurrent.reduce((sum, item) => sum + item.total, 0);
  const previousTotal = dailyPrev.reduce((sum, item) => sum + item.total, 0);
  const previousHasData = dailyPrev.some(item => item.hasData);
  const delta = currentTotal - previousTotal;
  const deltaPercent = previousHasData && previousTotal > 0 ? Math.round((delta / previousTotal) * 100) : null;
  let series = dailyCurrent;
  let granularity = 'daily';
  if (normalized === '60d' || normalized === '90d') {
    series = buildWeeklyBuckets(dailyCurrent, now);
    granularity = 'weekly';
  } else if (normalized === '1y') {
    series = buildMonthlyBuckets(state, now, map);
    granularity = 'monthly';
  }
  return { mode: normalized, days, granularity, currentTotal, previousTotal, previousHasData, delta, deltaPercent, currentSeries: series };
}

export function countDaysOverLimit(series, limit) {
  if (!Array.isArray(series) || limit === null || !Number.isFinite(limit) || limit < 0) return 0;
  return series.reduce((sum, item) => sum + (item.hasData !== false && (Number(item.total) || 0) > limit ? 1 : 0), 0);
}

export function formatPeriodDeltaCopy(comp) {
  if (!comp) return { text: 'no data', tone: 'neutral' };
  const periodLabel = {
    '7d': 'last week',
    '30d': 'prior 30 days',
    '60d': 'prior 60 days',
    '90d': 'prior 90 days',
    '1y': 'prior year'
  }[comp.mode] ?? 'prior period';
  if (!comp.previousHasData || comp.previousTotal === 0) {
    return { text: comp.currentTotal > 0 ? 'First period' : 'no data', tone: 'neutral' };
  }
  if (comp.delta < 0) {
    return { text: `${Math.abs(comp.deltaPercent)}% fewer than ${periodLabel}`, tone: 'down' };
  }
  if (comp.delta > 0) {
    return { text: `${comp.deltaPercent}% more than ${periodLabel}`, tone: 'up' };
  }
  return { text: `Same as ${periodLabel}`, tone: 'neutral' };
}

export function getMonthRecap(state, now = new Date(), dailyTotalsMap = null) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const spend = getSpendSummary(state, now);
  const monthKey = spend.monthKey;
  const monthName = FULL_MONTH_NAMES[now.getMonth()];
  let totalPuffs = 0;
  for (const [k, count] of map.entries()) {
    if (k.startsWith(monthKey)) totalPuffs += count;
  }
  const streaks = getStreaksAndBadges(state, now, map);
  return {
    monthKey,
    monthLabel: `${monthName} ${now.getFullYear()}`,
    spentPaise: spend.monthlyPaise,
    budgetPaise: spend.monthlyBudgetPaise,
    budgetPercent: spend.budgetPercent,
    overBudget: spend.overBudget,
    totalPuffs,
    currentStreak: streaks.currentStreak,
    bestStreak: streaks.bestStreak
  };
}

export function getHourlyBreakdown(state, dateKey) {
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  let eventCount = 0;
  for (const event of state.events) {
    if (event.localDate !== dateKey) continue;
    const h = new Date(event.timestamp).getHours();
    if (Number.isInteger(h) && h >= 0 && h < 24) {
      hours[h].count += 1;
      eventCount += 1;
    }
  }
  const legacyCount = state.legacy.dailyTotals?.[dateKey] ?? 0;
  return {
    dateKey,
    totalCount: eventCount + legacyCount,
    eventCount,
    legacyCount,
    hours
  };
}

export function getNicotineEstimate(state, puffs) {
  const mgPerMl = state.settings?.podNicotineMg ?? null;
  const volumeMl = state.settings?.podVolumeMl ?? 0.7;
  const puffsPerPod = state.settings?.puffsPerPod ?? 200;
  if (!Number.isFinite(mgPerMl) || mgPerMl <= 0 || !Number.isFinite(volumeMl) || volumeMl <= 0 || !Number.isSafeInteger(puffsPerPod) || puffsPerPod <= 0) {
    return null;
  }
  const totalPodMg = mgPerMl * volumeMl;
  const mgPerPuff = totalPodMg / puffsPerPod;
  const mg = Math.max(0, puffs * mgPerPuff);
  return { mg, mgPerPuff, totalPodMg, mgPerMl, volumeMl };
}

export function formatNicotineCardCopy(estimate) {
  if (!estimate) return { value: '—', detail: '' };
  const value = estimate.mg === 0
    ? '0 mg'
    : `~${estimate.mg.toFixed(estimate.mg >= 10 ? 0 : 1)} mg`;
  const detail = `About ${estimate.mgPerPuff.toFixed(2)} mg per puff, from a ${estimate.mgPerMl} mg/mL, ${estimate.volumeMl} mL pod. Not medical advice.`;
  return { value, detail };
}

const BADGE_DEFS = [
  { id: 'first-log', icon: '🌱', title: 'First log', desc: 'Recorded your first puff' },
  { id: 'zero-day', icon: '🌟', title: 'Zero-puff day', desc: 'Finished a logged day at 0' },
  { id: 'streak-3', icon: '🔥', title: '3-day streak', desc: '3 finished days within target' },
  { id: 'streak-7', icon: '🏆', title: '7-day streak', desc: '7 finished days within target' },
  { id: 'streak-30', icon: '👑', title: '30-day streak', desc: '30 finished days within target' },
  { id: 'saved-100', icon: '🪙', title: 'Saved ₹100', desc: '₹100+ in your Saved jar' },
  { id: 'saved-500', icon: '💎', title: 'Saved ₹500', desc: '₹500+ in your Saved jar' },
  { id: 'saved-1000', icon: '🚀', title: 'Saved ₹1,000', desc: '₹1,000+ in your Saved jar' }
];

export function getStreaksAndBadges(state, now = new Date(), dailyTotalsMap = null) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const today = localDateKey(now);
  const { limit } = getEffectiveDailyLimit(state, now);
  const allDates = new Set();
  for (const key of map.keys()) {
    if (key < today) allDates.add(key);
  }
  const sortedDates = [...allDates].sort();

  const meetsGoal = dateKey => {
    const count = map.get(dateKey) ?? 0;
    if (limit !== null && limit >= 0) return count <= limit;
    return count === 0;
  };

  let bestStreak = 0;
  let running = 0;
  let previousKey = null;
  let hasZeroDay = false;
  for (const key of sortedDates) {
    if ((map.get(key) ?? 0) === 0) hasZeroDay = true;
    if (meetsGoal(key)) {
      if (previousKey && addDaysToKey(previousKey, 1) === key) running += 1;
      else running = 1;
      bestStreak = Math.max(bestStreak, running);
    } else {
      running = 0;
    }
    previousKey = key;
  }

  let currentStreak = 0;
  const yesterday = addDaysToKey(today, -1);
  if (sortedDates.includes(yesterday) && meetsGoal(yesterday)) {
    let cursor = yesterday;
    while (allDates.has(cursor) && meetsGoal(cursor)) {
      currentStreak += 1;
      cursor = addDaysToKey(cursor, -1);
    }
  }

  const saved = getSavedJarSummary(state, now, map);
  const totalLogged = state.legacy.lifetimePuffs + state.events.length;
  const checks = {
    'first-log': totalLogged >= 1,
    'zero-day': hasZeroDay,
    'streak-3': bestStreak >= 3,
    'streak-7': bestStreak >= 7,
    'streak-30': bestStreak >= 30,
    'saved-100': saved.totalSavedPaise >= 10000,
    'saved-500': saved.totalSavedPaise >= 50000,
    'saved-1000': saved.totalSavedPaise >= 100000
  };
  const badges = BADGE_DEFS.map(def => ({ ...def, unlocked: Boolean(checks[def.id]) }));
  return {
    currentStreak,
    bestStreak,
    hasTarget: limit !== null,
    badges,
    unlockedIds: badges.filter(item => item.unlocked).map(item => item.id)
  };
}
