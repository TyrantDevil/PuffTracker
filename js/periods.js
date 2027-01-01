// Which months, years and weeks can be looked back at. Pure date logic: nothing here reads the page.
// `back` counts steps into the past, and 0 is the present. `max` is the furthest step that has data.
import { localDateKey } from './database.js';
import { formatMonthYear, getFirstRecordDate } from './statistics.js';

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
