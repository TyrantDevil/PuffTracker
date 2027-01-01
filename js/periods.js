// Which months, years and weeks can be looked back at. Pure date logic: nothing here reads the page.
// `back` counts steps into the past, and 0 is the present. `max` is the furthest step that has data.
import { localDateKey } from './database.js';
import { FULL_MONTH_NAMES, buildDailyTotalsMap, formatMonthYear, formatShortDate, getFirstRecordDate } from './statistics.js';
import { getMonthStory, getPeriodComparison, getStoryPeriod, getYearStory } from './features.js';

export const monthAt = (now, back) => new Date(now.getFullYear(), now.getMonth() - back, 1);
export const lastDayOf = month => new Date(month.getFullYear(), month.getMonth() + 1, 0);

export function monthsSince(dateKey, now) {
  if (!dateKey) return 0;
  return Math.max(0, (now.getFullYear() - Number(dateKey.slice(0, 4))) * 12 + now.getMonth() - (Number(dateKey.slice(5, 7)) - 1));
}

export function yearsSince(dateKey, now) {
  return dateKey ? Math.max(0, now.getFullYear() - Number(dateKey.slice(0, 4))) : 0;
}

const earliest = keys => keys.reduce((first, key) => (key && (!first || key < first) ? key : first), null);

export function getFirstSpendDate(state) {
  return earliest([...state.podPurchases, ...(state.expenses ?? [])].map(item => item.localDate));
}

const clamp = (back, max) => Math.max(0, Math.min(back, max));

export function getBudgetPeriod(state, back, now = new Date()) {
  const first = getFirstSpendDate(state);
  const max = monthsSince(first, now);
  const step = clamp(back, max);
  const month = monthAt(now, step);
  return { back: step, max, label: formatMonthYear(month), end: step ? lastDayOf(month) : now, hasMonthBefore: step < max, monthBefore: monthAt(now, step + 1) };
}

export function getYearPeriod(state, back, now = new Date()) {
  const max = yearsSince(getFirstSpendDate(state), now);
  const step = clamp(back, max);
  const year = now.getFullYear() - step;
  return { back: step, max, label: String(year), year, end: step ? new Date(year, 11, 31) : now };
}

const dayAt = (date, back) => new Date(date.getFullYear(), date.getMonth(), date.getDate() - back);
// Whole days between two dates, whatever the clocks did in between.
export const daysBetween = (fromKey, toKey) => Math.round((Date.parse(`${toKey}T00:00:00Z`) - Date.parse(`${fromKey}T00:00:00Z`)) / 864e5);

// How many more windows of `days` it takes to reach the first record, going back from `start`.
const windowsBefore = (firstKey, start, days) => (firstKey ? Math.max(0, Math.ceil(daysBetween(firstKey, localDateKey(start)) / days)) : 0);

const formatRange = (start, end, now) => `${formatShortDate(start, start.getFullYear() === end.getFullYear() ? end : now)} – ${formatShortDate(end, now)}`;

const TREND_DAYS = { '7d': 7, '30d': 30, '60d': 60, '90d': 90 };
const TREND_BEFORE = { '7d': 'the week before', '30d': 'the 30 days before', '60d': 'the 60 days before', '90d': 'the 90 days before' };

// The main chart. 7D to 90D step back one window at a time, and 1Y one calendar year at a time.
export function getTrendPeriod(state, mode, back, now = new Date(), dailyTotalsMap = null) {
  const first = getFirstRecordDate(state);
  const days = TREND_DAYS[mode];
  if (!days) {
    const max = yearsSince(first, now);
    const step = clamp(back, max);
    const year = now.getFullYear() - step;
    return step
      ? { back: step, max, label: String(year), end: new Date(year, 11, 31), comparison: getYearComparison(state, year, dailyTotalsMap), before: String(year - 1) }
      : { back: 0, max, label: 'Last 12 months', end: now, comparison: getPeriodComparison(state, mode, now, dailyTotalsMap), before: null };
  }
  const max = windowsBefore(first, dayAt(now, days - 1), days);
  const step = clamp(back, max);
  const end = step ? dayAt(now, step * days) : now;
  return {
    back: step, max, end,
    label: formatRange(dayAt(end, days - 1), end, now),
    comparison: getPeriodComparison(state, mode, end, dailyTotalsMap),
    before: step ? TREND_BEFORE[mode] : null
  };
}

// A whole calendar year, month by month, next to the year before it.
function getYearComparison(state, year, dailyTotalsMap) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const firstMonth = getFirstRecordDate(state)?.slice(0, 7) ?? null;
  const totals = new Map();
  for (const [key, count] of map) totals.set(key.slice(0, 7), (totals.get(key.slice(0, 7)) ?? 0) + count);
  const monthsOf = wanted => FULL_MONTH_NAMES.map((name, index) => {
    const date = `${wanted}-${String(index + 1).padStart(2, '0')}`;
    return { date, label: name, shortLabel: `${name} ${wanted}`, total: totals.get(date) ?? 0, hasData: Boolean(firstMonth && date >= firstMonth), isCurrent: false };
  });
  const sum = months => months.reduce((total, month) => total + month.total, 0);
  const currentSeries = monthsOf(year);
  const previous = monthsOf(year - 1);
  const currentTotal = sum(currentSeries);
  const previousTotal = sum(previous);
  const delta = currentTotal - previousTotal;
  return {
    mode: '1y', granularity: 'monthly', currentTotal, previousTotal, delta, currentSeries,
    previousHasData: previous.some(month => month.hasData),
    deltaPercent: previousTotal > 0 ? Math.round((delta / previousTotal) * 100) : null
  };
}

// The heat map. Its weeks start on Monday, so an earlier block ends on a Sunday.
export function getHeatmapPeriod(state, back, weeks, now = new Date()) {
  const start = dayAt(now, ((now.getDay() + 6) % 7) + (weeks - 1) * 7);
  const max = windowsBefore(getFirstRecordDate(state), start, weeks * 7);
  const step = clamp(back, max);
  if (!step) return { back: 0, max, end: now, label: `Last ${weeks} weeks` };
  const end = dayAt(start, 1 + (step - 1) * weeks * 7);
  return { back: step, max, end, label: formatRange(dayAt(end, weeks * 7 - 1), end, now) };
}

// Peak hours, triggers and the full list of entries: everything first, then one month at a time.
// Only puffs with a time can be told apart like this, so imported totals don't count.
export function getEntriesPeriod(state, back, now = new Date(), everything = 'All time') {
  const first = earliest((state.events ?? []).map(event => event.localDate));
  const max = first ? monthsSince(first, now) + 1 : 0;
  const step = clamp(back, max);
  if (!step) return { back: 0, max, label: everything, events: state.events ?? [] };
  const month = monthAt(now, step - 1);
  const key = localDateKey(month).slice(0, 7);
  return { back: step, max, label: formatMonthYear(month), events: state.events.filter(event => event.localDate.startsWith(key)) };
}

// The day breakdown, one day at a time.
export function getDayPeriod(state, back, now = new Date()) {
  const today = localDateKey(now);
  const first = getFirstRecordDate(state);
  const max = first ? Math.max(0, daysBetween(first, today)) : 0;
  const step = clamp(back, max);
  const date = dayAt(now, step);
  return { back: step, max, date: localDateKey(date), label: date.toLocaleDateString('en-GB', { weekday: 'long' }) };
}

// The story card. `back` is null until you choose, which offers the story that fits the date.
export function getStoryChoice(state, kind, back, now = new Date()) {
  const first = earliest([getFirstRecordDate(state), getFirstSpendDate(state)]);
  const offered = getStoryPeriod(now);
  const shownKind = kind ?? offered.kind;
  const home = shownKind === 'year' && offered.kind === 'year' ? now.getFullYear() - offered.year : 0;
  const max = shownKind === 'year' ? yearsSince(first, now) : monthsSince(first, now);
  const step = clamp(back ?? home, max);
  const month = monthAt(now, step);
  const story = shownKind === 'year' ? getYearStory(now.getFullYear() - step) : getMonthStory(month.getFullYear(), month.getMonth(), now);
  return { kind: shownKind, back: step, max, label: shownKind === 'year' ? String(story.year) : formatMonthYear(month), story };
}
