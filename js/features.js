// Phase 4 feature calculations: step-down quit plan, streaks & milestone badges,
// week/month period comparisons, hourly day breakdowns, and rough-guess nicotine estimates.

import { localDateKey } from './database.js';
import { countPuffs, getDailySeries, getSavedJarSummary } from './statistics.js';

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

export function getPeriodComparison(state, mode = 'week', now = new Date()) {
  const days = mode === 'month' ? 30 : 7;
  const currentSeries = getDailySeries(state, days, now);
  const currentTotal = currentSeries.reduce((sum, item) => sum + item.total, 0);
  const prevEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const previousSeries = getDailySeries(state, days, prevEnd);
  const previousTotal = previousSeries.reduce((sum, item) => sum + item.total, 0);
  const delta = currentTotal - previousTotal;
  const deltaPercent = previousTotal > 0 ? Math.round((delta / previousTotal) * 100) : null;
  return { mode, days, currentTotal, previousTotal, delta, deltaPercent, currentSeries };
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

export function getStreaksAndBadges(state, now = new Date()) {
  const today = localDateKey(now);
  const { limit } = getEffectiveDailyLimit(state, now);
  const allDates = new Set();
  for (const key of Object.keys(state.legacy.dailyTotals ?? {})) {
    if (key < today) allDates.add(key);
  }
  for (const event of state.events) {
    if (event.localDate < today) allDates.add(event.localDate);
  }
  const sortedDates = [...allDates].sort();

  const meetsGoal = dateKey => {
    const count = countPuffs(state, dateKey);
    if (limit !== null && limit >= 0) return count <= limit;
    return count === 0;
  };

  let bestStreak = 0;
  let running = 0;
  let previousKey = null;
  let hasZeroDay = false;
  for (const key of sortedDates) {
    if (countPuffs(state, key) === 0) hasZeroDay = true;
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

  const saved = getSavedJarSummary(state, now);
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
