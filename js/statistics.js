import { localDateKey } from './database.js';

export function getActivePod(state) {
  return state.pods.find(pod => pod.id === state.activePodId) ?? state.pods[state.pods.length - 1];
}

export function buildDailyTotalsMap(state) {
  const map = new Map();
  for (const [dateKey, total] of Object.entries(state.legacy?.dailyTotals ?? {})) {
    map.set(dateKey, (map.get(dateKey) ?? 0) + (Number(total) || 0));
  }
  for (const event of (state.events ?? [])) {
    if (!event?.localDate) continue;
    map.set(event.localDate, (map.get(event.localDate) ?? 0) + 1);
  }
  return map;
}

export function sliceGroupsByRecentDays(groups, dayLimit = 7) {
  if (!Array.isArray(groups) || groups.length === 0) {
    return { visibleGroups: [], totalDays: 0, shownDays: 0, hasMore: false };
  }
  const seenDays = [];
  const allowed = new Set();
  for (const group of groups) {
    const day = group.localDate ?? '';
    if (!allowed.has(day)) {
      seenDays.push(day);
      if (seenDays.length <= dayLimit) allowed.add(day);
    }
  }
  const visibleGroups = groups.filter(group => allowed.has(group.localDate ?? ''));
  return {
    visibleGroups,
    totalDays: seenDays.length,
    shownDays: Math.min(dayLimit, seenDays.length),
    hasMore: seenDays.length > dayLimit
  };
}

export function countPuffs(state, dateKey = localDateKey(), dailyTotalsMap = null) {
  if (dailyTotalsMap instanceof Map) return dailyTotalsMap.get(dateKey) ?? 0;
  const legacy = state.legacy.dailyTotals[dateKey] ?? 0;
  const events = state.events.reduce((sum, event) => sum + (event.localDate === dateKey ? 1 : 0), 0);
  return legacy + events;
}

export function getCurrentPodPuffs(state) {
  const active = getActivePod(state);
  return (active?.basePuffs ?? 0) + state.events.reduce((sum, event) => sum + (event.podId === state.activePodId ? 1 : 0), 0);
}

export function formatPodHeadline(left, capacity) {
  return left >= 0
    ? `About ${left.toLocaleString()} left`
    : `${Math.abs(left).toLocaleString()} over your usual ${capacity.toLocaleString()}`;
}

export function getPodLevelSummary(state, now = new Date(), dailyTotalsMap = null) {
  const used = getCurrentPodPuffs(state);
  const capacity = Math.max(1, Number.isSafeInteger(state.settings?.puffsPerPod) && state.settings.puffsPerPod > 0 ? state.settings.puffsPerPod : 200);
  const left = capacity - used;
  const remainingRatio = Math.max(0, Math.min(1, left / capacity));
  const tone = remainingRatio > 0.4 ? 'green' : (remainingRatio >= 0.15 ? 'gold' : 'red');

  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const firstDate = getFirstRecordDate(state);
  let finishedSum = 0;
  let finishedDays = 0;
  for (let offset = 1; offset <= 7; offset += 1) {
    const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = localDateKey(dt);
    if (firstDate && key >= firstDate) {
      finishedDays += 1;
      finishedSum += map.get(key) ?? 0;
    }
  }
  const avgDaily = finishedDays > 0 ? finishedSum / finishedDays : 0;
  const daysLeft = left > 0 && finishedDays > 0 && avgDaily > 0
    ? Math.max(1, Math.round(left / avgDaily))
    : null;

  const headline = formatPodHeadline(left, capacity);
  const sub = `${used.toLocaleString()} of about ${capacity.toLocaleString()} puffs used.`;
  const daysText = daysLeft !== null
    ? `Lasts roughly ${daysLeft.toLocaleString()} more ${daysLeft === 1 ? 'day' : 'days'}.`
    : '';

  return { used, capacity, left, remainingRatio, tone, avgDaily, daysLeft, headline, sub, daysText };
}

export function getCounts(state, dailyTotalsMap = null) {
  return {
    today: countPuffs(state, localDateKey(), dailyTotalsMap),
    lifetime: state.legacy.lifetimePuffs + state.events.length,
    currentPod: getCurrentPodPuffs(state),
    podsUsed: Math.max(state.legacy.podsUsed, getActivePod(state)?.number ?? 1)
  };
}

export function toLocalDateKey(date) {
  return localDateKey(date);
}

export function getFirstRecordDate(state) {
  let earliest = null;
  for (const dateKey of Object.keys(state.legacy?.dailyTotals ?? {})) {
    if (!earliest || dateKey < earliest) earliest = dateKey;
  }
  for (const event of (state.events ?? [])) {
    if (!earliest || event.localDate < earliest) earliest = event.localDate;
  }
  return earliest;
}

export function getDailySeries(state, days = 7, now = new Date(), dailyTotalsMap = null) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const firstDate = getFirstRecordDate(state);
  const result = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = localDateKey(date);
    const hasData = Boolean(firstDate && key >= firstDate);
    result.push({
      date: key,
      label: date.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' }),
      total: map.get(key) ?? 0,
      hasData
    });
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

export function getHourlyCounts(state) {
  const counts = new Array(24).fill(0);
  let total = 0;
  for (const event of (state.events ?? [])) {
    const hour = new Date(event.timestamp).getHours();
    if (Number.isInteger(hour) && hour >= 0 && hour < 24) {
      counts[hour] += 1;
      total += 1;
    }
  }
  let peakHour = null;
  let peakCount = 0;
  const hours = counts.map((count, hour) => {
    if (count > peakCount) {
      peakCount = count;
      peakHour = hour;
    }
    return { hour, count };
  });
  return { hours, peakHour, peakCount, total };
}

export function formatHourShort(hour) {
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) return '—';
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 || 12;
  return `${h12} ${period}`;
}

export function getTriggerBreakdown(state, limit = 4) {
  const counts = new Map();
  let taggedTotal = 0;
  for (const event of (state.events ?? [])) {
    const mood = typeof event.mood === 'string' ? event.mood.trim() : '';
    if (!mood) continue;
    counts.set(mood, (counts.get(mood) ?? 0) + 1);
    taggedTotal += 1;
  }
  if (taggedTotal === 0) return { taggedTotal: 0, items: [] };
  const items = [...counts.entries()]
    .map(([mood, count]) => ({ mood, count, percent: Math.round((count / taggedTotal) * 100) }))
    .sort((a, b) => b.count - a.count || a.mood.localeCompare(b.mood))
    .slice(0, limit);
  return { taggedTotal, items };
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

export function formatLastPuffLabel(from, now = Date.now()) {
  if (!from) return '';
  const fromMs = Date.parse(from);
  if (!Number.isFinite(fromMs)) return '';
  const minutes = Math.max(0, Math.floor((now - fromMs) / 60000));
  if (minutes < 1) return 'Last puff just now';
  if (minutes < 60) return `Last puff ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const remMin = minutes % 60;
    return remMin === 0 ? `Last puff ${hours} h ago` : `Last puff ${hours} h ${remMin} min ago`;
  }
  const days = Math.floor(hours / 24);
  const remHr = hours % 24;
  return remHr === 0 ? `Last puff ${days} d ago` : `Last puff ${days} d ${remHr} h ago`;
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
  const monthKey = today.slice(0, 7);
  const weekStartDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const weekStart = localDateKey(weekStartDate);
  const monthStart = `${monthKey}-01`;
  const monthlyPaise = sumSpend(state, monthStart, today);
  const monthlyBudgetPaise = state.settings.monthlyBudgetPaise ?? null;
  const dayOfMonth = Math.max(1, now.getDate());
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const costPerDayPaise = Math.round(monthlyPaise / dayOfMonth);
  const forecastPaise = Math.round((monthlyPaise / dayOfMonth) * daysInMonth);
  const budgetPercent = monthlyBudgetPaise ? Math.round((monthlyPaise / monthlyBudgetPaise) * 100) : null;
  return {
    monthKey,
    weeklyPaise: sumSpend(state, weekStart, today),
    monthlyPaise,
    monthlyBudgetPaise,
    remainingPaise: monthlyBudgetPaise === null ? null : Math.max(0, monthlyBudgetPaise - monthlyPaise),
    overBudgetPaise: monthlyBudgetPaise === null ? 0 : Math.max(0, monthlyPaise - monthlyBudgetPaise),
    overBudget: Boolean(monthlyBudgetPaise && monthlyPaise > monthlyBudgetPaise),
    budgetPercent,
    dayOfMonth,
    daysInMonth,
    costPerDayPaise,
    forecastPaise
  };
}

export const FULL_MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
];

export const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

export function formatMonthYear(date = new Date()) {
  return `${FULL_MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
}

function parseDateValue(input) {
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function formatClockTime(isoOrDate) {
  const d = parseDateValue(isoOrDate);
  if (!d) return '—';
  const h24 = d.getHours();
  const period = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 || 12;
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${h12}:${min} ${period}`;
}

export function formatShortDate(dateInput, now = new Date()) {
  const d = parseDateValue(dateInput);
  if (!d) return typeof dateInput === 'string' && dateInput.trim() ? dateInput.trim() : 'Date not recorded';
  const base = `${d.getDate()} ${SHORT_MONTH_NAMES[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function formatEventSectionHeader(dateInput, now = new Date()) {
  const d = parseDateValue(dateInput);
  if (!d) return typeof dateInput === 'string' && dateInput.trim() ? dateInput.trim() : '—';
  const targetKey = localDateKey(d);
  const todayKey = localDateKey(now);
  if (targetKey === todayKey) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (targetKey === localDateKey(yesterday)) return 'Yesterday';
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const base = `${weekdays[d.getDay()]}, ${d.getDate()} ${SHORT_MONTH_NAMES[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function getPodHistorySummary(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    return { totalPods: 0, maxPuffs: 0, averagePuffs: null };
  }
  const counts = rows.map(r => r.numericPuffs).filter(n => Number.isFinite(n) && n >= 0);
  if (!counts.length) {
    return { totalPods: rows.length, maxPuffs: 0, averagePuffs: null };
  }
  const maxPuffs = Math.max(...counts);
  const averagePuffs = Math.round(counts.reduce((sum, n) => sum + n, 0) / counts.length);
  return { totalPods: rows.length, maxPuffs, averagePuffs };
}

export function formatFriendlyDayLabel(dateInput, now = new Date()) {
  const d = parseDateValue(dateInput);
  if (!d) return typeof dateInput === 'string' && dateInput.trim() ? dateInput.trim() : '—';
  const targetKey = localDateKey(d);
  const todayKey = localDateKey(now);
  if (targetKey === todayKey) return 'Today';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (targetKey === localDateKey(yesterday)) return 'Yesterday';
  return formatShortDate(d, now);
}

export function formatFriendlyDateTime(iso, now = new Date()) {
  const d = parseDateValue(iso);
  if (!d) return '—';
  const targetKey = localDateKey(d);
  const todayKey = localDateKey(now);
  if (targetKey === todayKey) return `Today, ${formatClockTime(d)}`;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (targetKey === localDateKey(yesterday)) return `Yesterday, ${formatClockTime(d)}`;
  return formatShortDate(d, now);
}

export function formatRelativeBackupTime(iso, now = new Date()) {
  const d = parseDateValue(iso);
  if (!d) return 'Not backed up yet';
  const diffMs = Math.max(0, now.getTime() - d.getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  return formatShortDate(d, now);
}

export function getMonthExpenses(state, monthKey) {
  return [
    ...(state.expenses ?? []).map(item => ({ ...item, isManual: true, isPodPurchase: false })),
    ...state.podPurchases.map(item => ({
      id: item.id, category: 'Pod purchase', note: item.podNumber ? `Pod ${item.podNumber}` : 'Pod replacement',
      amountPaise: item.amountPaise, localDate: item.localDate, isManual: false, isPodPurchase: true, podId: item.podId ?? null
    }))
  ].filter(item => typeof item.localDate === 'string' && item.localDate.slice(0, 7) === monthKey)
   .sort((a, b) => b.localDate.localeCompare(a.localDate) || String(b.id).localeCompare(String(a.id)));
}

// For a past year, `now` is its last day and `today` the real one.
export function getYearlySpendSummary(state, now = new Date(), today = now) {
  const year = now.getFullYear();
  const yearPrefix = `${year}-`;
  const currentMonthIndex = now.getMonth(); // 0-based
  const monthlyTotals = FULL_MONTH_NAMES.map((name, index) => ({
    month: `${year}-${String(index + 1).padStart(2, '0')}`,
    name,
    label: name,
    totalPaise: 0,
    count: 0,
    isCurrent: year === today.getFullYear() && index === today.getMonth()
  }));
  let firstExpenseMonthIndex = null;
  const addRecord = (localDate, amountPaise) => {
    if (typeof localDate !== 'string' || !localDate.startsWith(yearPrefix)) return;
    const monthIndex = Number(localDate.slice(5, 7)) - 1;
    if (monthIndex >= 0 && monthIndex < 12) {
      monthlyTotals[monthIndex].totalPaise += amountPaise || 0;
      monthlyTotals[monthIndex].count += 1;
      if (firstExpenseMonthIndex === null || monthIndex < firstExpenseMonthIndex) {
        firstExpenseMonthIndex = monthIndex;
      }
    }
  };
  for (const purchase of state.podPurchases) addRecord(purchase.localDate, purchase.amountPaise);
  for (const expense of (state.expenses ?? [])) addRecord(expense.localDate, expense.amountPaise);
  const totalPaise = monthlyTotals.reduce((sum, item) => sum + item.totalPaise, 0);
  // Average ONLY the months since the first recorded expense in the year.
  let elapsedMonths = 0;
  if (firstExpenseMonthIndex !== null) {
    elapsedMonths = Math.max(1, (Math.max(currentMonthIndex, firstExpenseMonthIndex) - firstExpenseMonthIndex) + 1);
  }
  return {
    year,
    totalPaise,
    monthlyTotals,
    firstExpenseMonthIndex,
    elapsedMonths,
    monthlyAveragePaise: elapsedMonths > 0 ? Math.round(totalPaise / elapsedMonths) : 0
  };
}

export const MAX_JAR_COINS = 28;

export function getMoneyJarSummary(state, now = new Date()) {
  const monthKey = localDateKey(now).slice(0, 7);
  const records = getMonthExpenses(state, monthKey)
    .slice()
    .sort((a, b) => a.localDate.localeCompare(b.localDate) || String(a.id).localeCompare(String(b.id)));
  const totalPaise = records.reduce((sum, item) => sum + (item.amountPaise || 0), 0);
  const budgetPaise = state.settings?.monthlyBudgetPaise ?? null;
  const hasBudget = Boolean(budgetPaise && budgetPaise > 0);
  const remainingPaise = hasBudget ? budgetPaise - totalPaise : 0;
  // Money jar represents REMAINING budget: ₹10,000 budget - ₹8,000 spent = ₹2,000 (20% full).
  const remainingRatio = hasBudget
    ? Math.max(0, Math.min(1, remainingPaise / budgetPaise))
    : 0;
  const spentRatio = hasBudget ? totalPaise / budgetPaise : 0;
  const overflowing = Boolean(hasBudget && totalPaise > budgetPaise);
  const targetCoinCount = hasBudget
    ? Math.round(remainingRatio * MAX_JAR_COINS)
    : Math.min(MAX_JAR_COINS, records.length);
  return {
    monthKey,
    hasBudget,
    totalPaise,
    budgetPaise,
    remainingPaise,
    remainingRatio,
    remainingPercent: hasBudget ? Math.round((remainingPaise / budgetPaise) * 100) : null,
    spentPercent: hasBudget ? Math.round(spentRatio * 100) : null,
    fillRatio: remainingRatio,
    overflowing,
    expenseCount: records.length,
    targetCoinCount,
    coinCount: records.length,
    coins: records
  };
}

export function getSavedJarSummary(state, now = new Date(), dailyTotalsMap = null) {
  const usualDailyPuffs = state.settings.usualDailyPuffs ?? null;
  const puffsPerPod = state.settings.puffsPerPod ?? 200;
  const defaultPodCostPaise = state.settings.defaultPodCostPaise ?? null;
  const configured = Number.isSafeInteger(usualDailyPuffs) && usualDailyPuffs > 0
    && Number.isSafeInteger(defaultPodCostPaise) && defaultPodCostPaise > 0
    && Number.isSafeInteger(puffsPerPod) && puffsPerPod > 0;
  if (!configured) {
    return {
      configured: false,
      totalSavedPaise: 0,
      totalSavedPuffs: 0,
      finishedDaysCount: 0,
      costPerPuffPaise: null,
      usualDailyPuffs,
      puffsPerPod
    };
  }
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const today = localDateKey(now);
  const costPerPuffPaise = defaultPodCostPaise / puffsPerPod;
  let totalSavedPuffs = 0;
  let finishedDaysCount = 0;
  for (const [dateKey, actual] of map.entries()) {
    if (dateKey >= today) continue;
    finishedDaysCount += 1;
    totalSavedPuffs += Math.max(0, usualDailyPuffs - actual);
  }
  const totalSavedPaise = Math.max(0, Math.round(totalSavedPuffs * costPerPuffPaise));
  return {
    configured: true,
    totalSavedPaise,
    totalSavedPuffs,
    finishedDaysCount,
    costPerPuffPaise,
    usualDailyPuffs,
    puffsPerPod
  };
}

export function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.ceil(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function formatRupees(paise) {
  const rounded = Math.round(paise || 0);
  const hasPaise = rounded % 100 !== 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: hasPaise ? 2 : 0
  }).format(rounded / 100);
}

export function formatRupeesInput(paise) {
  if (paise === null || paise === undefined) return '';
  const rounded = Math.round(paise);
  return rounded % 100 === 0 ? String(rounded / 100) : (rounded / 100).toFixed(2);
}

export function formatEventDateTime(iso) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function parsePodReplacedSortMs(raw) {
  if (typeof raw !== 'string') return -Infinity;
  const trimmed = raw.trim();
  if (!trimmed) return -Infinity;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const dt = new Date(y, m - 1, d, 0, 0, 0);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return -Infinity;
    return dt.getTime();
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : -Infinity;
}

export function formatPodReplacedDate(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return 'Date not recorded';
  const d = parseDateValue(raw);
  if (!d) return raw.trim();
  return `${d.getDate()} ${SHORT_MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

export function getPodHistoryRows(state) {
  const rows = [];
  const legacyList = Array.isArray(state.legacy?.podHistory) ? state.legacy.podHistory : [];
  for (const [index, item] of legacyList.entries()) {
    const record = item && typeof item === 'object' && !Array.isArray(item) ? item : {};
    const numberRaw = record.pod_number ?? record.podNumber ?? record.number;
    const numberLabel = numberRaw ?? `Imported ${index + 1}`;
    const numericNumber = Number(numberRaw);
    const puffs = record.puffs ?? record.puff_count ?? record.puffCount ?? record.total_puffs;
    const rawDate = record.changed_on ?? record.changedOn ?? record.date ?? record.replaced_at ?? record.timestamp ?? '';
    const dateStr = rawDate ? String(rawDate).trim() : '';
    const sortMs = parsePodReplacedSortMs(dateStr);
    const formattedDate = formatPodReplacedDate(dateStr);
    rows.push({
      kind: 'legacy',
      legacyIndex: index,
      podNumber: Number.isFinite(numericNumber) ? numericNumber : -1,
      title: `Pod ${numberLabel}`,
      dateLabel: formattedDate,
      detail: Number.isFinite(sortMs) ? `Replaced ${formattedDate}` : formattedDate,
      compactDetail: formattedDate,
      numericPuffs: Number.isSafeInteger(puffs) ? puffs : null,
      count: Number.isSafeInteger(puffs) ? `${puffs} puffs` : 'Imported record',
      sortMs,
      fallbackOrder: index
    });
  }
  for (const pod of (state.pods ?? []).filter(item => item.endedAt)) {
    const purchase = (state.podPurchases ?? []).find(item => item.podId === pod.id);
    const costText = purchase && purchase.amountPaise > 0 ? formatRupees(purchase.amountPaise) : '';
    const costSuffix = costText ? ` · ${costText}` : '';
    const formattedDate = formatPodReplacedDate(pod.endedAt);
    const numericPuffs = Number.isSafeInteger(pod.finalPuffs) ? pod.finalPuffs : 0;
    rows.push({
      kind: 'pod',
      podId: pod.id,
      podNumber: pod.number,
      title: `Pod ${pod.number}`,
      dateLabel: formattedDate,
      detail: `Replaced ${formattedDate}${costSuffix}`,
      compactDetail: costText ? `${formattedDate}, ${costText}` : formattedDate,
      numericPuffs,
      count: `${numericPuffs} 💨 puffs`,
      sortMs: parsePodReplacedSortMs(pod.endedAt),
      fallbackOrder: legacyList.length + pod.number
    });
  }
  rows.sort((a, b) => {
    if (b.sortMs !== a.sortMs) return b.sortMs > a.sortMs ? 1 : -1;
    if (b.podNumber !== a.podNumber) return b.podNumber - a.podNumber;
    return b.fallbackOrder - a.fallbackOrder;
  });
  return rows;
}

// Copy for the "Added Pod N by mistake?" card. Null when the pod has no replacement to undo.
export function getPodUndoInfo(state, podId) {
  const sorted = (state?.pods ?? []).slice().sort((a, b) => a.number - b.number);
  const index = sorted.findIndex(item => item.id === podId);
  const pod = sorted[index];
  const next = sorted[index + 1];
  if (!pod?.endedAt || !next) return null;
  const isCurrent = next.id === state.activePodId;
  const costPaise = (state.podPurchases ?? []).reduce((sum, item) => sum + (item.podId === next.id ? item.amountPaise : 0), 0);
  const action = isCurrent
    ? `Undo it to keep Pod ${pod.number} running.`
    : `Undo it to join Pod ${pod.number} and Pod ${next.number} into one pod.`;
  return {
    podId,
    isCurrent,
    title: `Added Pod ${next.number} by mistake?`,
    text: `${action} No puffs are lost.${costPaise > 0 ? ` The ${formatRupees(costPaise)} cost is removed.` : ''}`,
    confirmText: isCurrent
      ? null
      : `Join Pod ${pod.number} and Pod ${next.number} into one pod? They can't be split again. Later pods move down one number.`
  };
}

export function formatPodUndoMessage({ podNumber, nextNumber, isCurrent, costPaise }) {
  const outcome = isCurrent ? `Pod ${podNumber} is running again.` : `Pod ${podNumber} and Pod ${nextNumber} joined.`;
  return `↩️ ${outcome}${costPaise > 0 ? ` ${formatRupees(costPaise)} cost removed.` : ''}`;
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
