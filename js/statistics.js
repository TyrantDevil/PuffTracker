import { localDateKey } from './database.js';

export function getActivePod(state) {
  return state.pods.find(pod => pod.id === state.activePodId) ?? state.pods[state.pods.length - 1];
}

export function countPuffs(state, dateKey = localDateKey()) {
  const legacy = state.legacy.dailyTotals[dateKey] ?? 0;
  const events = state.events.reduce((sum, event) => sum + (event.localDate === dateKey ? 1 : 0), 0);
  return legacy + events;
}

export function getCurrentPodPuffs(state) {
  const active = getActivePod(state);
  return (active?.basePuffs ?? 0) + state.events.reduce((sum, event) => sum + (event.podId === state.activePodId ? 1 : 0), 0);
}

export function getCounts(state) {
  return {
    today: countPuffs(state),
    lifetime: state.legacy.lifetimePuffs + state.events.length,
    currentPod: getCurrentPodPuffs(state),
    podsUsed: Math.max(state.legacy.podsUsed, getActivePod(state)?.number ?? 1)
  };
}

export function toLocalDateKey(date) {
  return localDateKey(date);
}

export function getDailySeries(state, days = 7, now = new Date()) {
  const result = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = localDateKey(date);
    result.push({ date: key, label: date.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }), total: countPuffs(state, key) });
  }
  return result;
}

export function getPeakHours(state) {
  const counts = new Array(24).fill(0);
  for (const event of state.events) {
    const hour = new Date(event.timestamp).getHours();
    if (Number.isInteger(hour)) counts[hour] += 1;
  }
  return counts.map((count, hour) => ({ hour, count })).filter(item => item.count > 0).sort((a, b) => b.count - a.count || a.hour - b.hour).slice(0, 3);
}

export function getLastEvent(state) {
  return state.events.reduce((latest, event) => {
    if (!latest || Date.parse(event.timestamp) > Date.parse(latest.timestamp)) return event;
    return latest;
  }, null);
}

export function formatElapsed(from, now = Date.now()) {
  if (!from) return '—';
  const minutes = Math.max(0, Math.floor((now - Date.parse(from)) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

export function sumSpend(state, startDate, endDate) {
  const podSpend = state.podPurchases.reduce((sum, purchase) => {
    return purchase.localDate >= startDate && purchase.localDate <= endDate ? sum + purchase.amountPaise : sum;
  }, 0);
  const otherSpend = (state.expenses ?? []).reduce((sum, expense) => {
    return expense.localDate >= startDate && expense.localDate <= endDate ? sum + expense.amountPaise : sum;
  }, 0);
  return podSpend + otherSpend;
}

export function getSpendSummary(state, now = new Date()) {
  const today = localDateKey(now);
  const weekStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const weekStart = localDateKey(weekStartDate);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthlyPaise = sumSpend(state, monthStart, today);
  const monthlyBudgetPaise = state.settings.monthlyBudgetPaise ?? null;
  return {
    weeklyPaise: sumSpend(state, weekStart, today),
    monthlyPaise,
    monthlyBudgetPaise,
    remainingPaise: monthlyBudgetPaise === null ? null : Math.max(0, monthlyBudgetPaise - monthlyPaise),
    budgetPercent: monthlyBudgetPaise ? Math.round((monthlyPaise / monthlyBudgetPaise) * 100) : null
  };
}

export function formatRupees(paise) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format((paise || 0) / 100);
}

export function formatEventDateTime(iso) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function datetimeLocalValue(iso) {
  const date = new Date(iso);
  const pad = value => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function localInputToISO(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) throw new Error('Choose a valid date and time.');
  return date.toISOString();
}
