// Phase 4 feature calculations: step-down quit plan, streaks & milestone badges,
// week/month period comparisons, hourly day breakdowns, and rough-guess nicotine estimates.

import { localDateKey } from './database.js';
import { countPuffs, buildDailyTotalsMap, getDailySeries, getFirstRecordDate, getSavedJarSummary, getSpendSummary, sumSpend, formatRupees, formatHourShort, FULL_MONTH_NAMES, SHORT_MONTH_NAMES, formatShortDate } from './statistics.js';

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

export function formatPeriodDeltaCopy(comp, before = null) {
  if (!comp) return { text: 'no data', tone: 'neutral' };
  const periodLabel = before ?? {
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

// For earlier weeks, `now` is their last Sunday and `today` the real day.
export function getHeatmapSeries(state, { weeks = 15, now = new Date(), today = now, dailyTotalsMap = null, limit = undefined } = {}) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const firstDate = getFirstRecordDate(state);
  const effectiveLimit = limit === undefined ? getEffectiveDailyLimit(state, now).limit : limit;
  const hasLimit = effectiveLimit !== null && Number.isFinite(effectiveLimit) && effectiveLimit > 0;
  const todayKey = localDateKey(today);
  const todayDowMon = (now.getDay() + 6) % 7; // Mon=0..Sun=6
  const startOffsetDays = todayDowMon + (weeks - 1) * 7;
  const startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - startOffsetDays);

  const cells = [];
  let maxCount = 0;
  for (let w = 0; w < weeks; w += 1) {
    for (let r = 0; r < 7; r += 1) {
      const dt = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + w * 7 + r);
      const dateKey = localDateKey(dt);
      const isFuture = dateKey > todayKey;
      const isToday = dateKey === todayKey;
      const hasData = !isFuture && Boolean(firstDate && dateKey >= firstDate);
      const total = hasData ? (map.get(dateKey) ?? 0) : 0;
      if (hasData && total > maxCount) maxCount = total;
      cells.push({
        week: w,
        row: r,
        date: dateKey,
        month: dt.getMonth(),
        year: dt.getFullYear(),
        monthLabel: SHORT_MONTH_NAMES[dt.getMonth()],
        total,
        hasData,
        isFuture,
        isToday,
        level: isFuture ? 'future' : (!hasData ? 'nodata' : 'pending')
      });
    }
  }

  for (const cell of cells) {
    if (cell.isFuture || !cell.hasData) continue;
    if (hasLimit) {
      if (cell.total > effectiveLimit) cell.level = 'over';
      else if (cell.total >= effectiveLimit * 0.75) cell.level = 'close';
      else cell.level = 'under';
    } else {
      if (cell.total === 0 || maxCount === 0) cell.level = 'shade-0';
      else if (cell.total / maxCount <= 0.33) cell.level = 'shade-1';
      else if (cell.total / maxCount <= 0.66) cell.level = 'shade-2';
      else cell.level = 'shade-3';
    }
  }

  const monthHeaders = [];
  let prevMonthKey = null;
  for (let w = 0; w < weeks; w += 1) {
    const monCell = cells[w * 7];
    const mk = `${monCell.year}-${monCell.month}`;
    if (mk !== prevMonthKey) {
      monthHeaders.push({ week: w, label: monCell.monthLabel });
      prevMonthKey = mk;
    } else {
      monthHeaders.push({ week: w, label: '' });
    }
  }

  return { weeks, hasLimit, limit: hasLimit ? effectiveLimit : null, maxCount, monthHeaders, cells };
}

export function getSosStepState(secondsLeft, running = true, totalSeconds = 60) {
  const left = Math.max(0, Math.min(totalSeconds, Math.round(secondsLeft)));
  const elapsed = totalSeconds - left;
  const stepIndex = elapsed % 16;
  const stepCountdown = 4 - (stepIndex % 4); // 4, 3, 2, 1
  const progressPercent = Math.round((elapsed / totalSeconds) * 100);
  const remainingText = left === 0
    ? 'Complete'
    : `${left} ${left === 1 ? 'second' : 'seconds'} left`;

  if (left === 0) {
    return { phase: 'Well handled', stepClass: '', countdown: 0, remainingText, progressPercent: 100, buttonText: 'Run again' };
  }
  if (!running) {
    return { phase: left === totalSeconds ? 'Ready' : 'Paused', stepClass: '', countdown: stepCountdown, remainingText, progressPercent, buttonText: left === totalSeconds ? 'Start' : 'Resume' };
  }
  if (stepIndex < 4) return { phase: 'Breathe in', stepClass: 'is-inhale', countdown: stepCountdown, remainingText, progressPercent, buttonText: 'Pause' };
  if (stepIndex < 8) return { phase: 'Hold', stepClass: 'is-hold', countdown: stepCountdown, remainingText, progressPercent, buttonText: 'Pause' };
  if (stepIndex < 12) return { phase: 'Breathe out', stepClass: 'is-exhale', countdown: stepCountdown, remainingText, progressPercent, buttonText: 'Pause' };
  return { phase: 'Rest', stepClass: '', countdown: stepCountdown, remainingText, progressPercent, buttonText: 'Pause' };
}

export function getRingSmokeState(todayCount, limit) {
  const count = Math.max(0, Number(todayCount) || 0);
  if (count === 0) return { ratio: 0, fillPercent: 0, tone: 'none', active: false };
  if (limit === 0) return { ratio: 1, fillPercent: 100, tone: 'coral', active: true };
  if (limit === null || limit === undefined || !Number.isFinite(limit) || limit < 0) {
    const ratio = Math.min(0.28, 0.08 + count * 0.02);
    return { ratio, fillPercent: Math.round(ratio * 100), tone: 'mint', active: true };
  }
  const raw = count / limit;
  const ratio = Math.min(1, Math.max(0.08, raw));
  const tone = raw >= 1 ? 'coral' : (raw >= 0.75 ? 'gold' : 'mint');
  return { ratio, fillPercent: Math.round(ratio * 100), tone, active: true };
}

export function getYearStory(year) {
  return {
    kind: 'year',
    year,
    label: String(year),
    title: `Your ${year}`,
    subtitle: 'Your year in five quick cards',
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`
  };
}

// The story to offer first: the year around New Year, and the month otherwise.
export function getStoryPeriod(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const day = now.getDate();
  if (month === 11 && day >= 25) return getYearStory(year);
  if (month === 0 && day <= 7) return getYearStory(year - 1);
  return getMonthStory(year, month, now);
}

export function getMonthStory(year, month, now = new Date()) {
  const mm = String(month + 1).padStart(2, '0');
  const lastDay = String(new Date(year, month + 1, 0).getDate()).padStart(2, '0');
  const name = FULL_MONTH_NAMES[month];
  const monthName = year === now.getFullYear() ? name : `${name} ${year}`;
  return {
    kind: 'month',
    year,
    month,
    label: monthName,
    title: `Your ${monthName}`,
    subtitle: 'Your month in five quick cards',
    startDate: `${year}-${mm}-01`,
    endDate: `${year}-${mm}-${lastDay}`
  };
}

export function buildStoryCards(state, now = new Date(), dailyTotalsMap = null, period = getStoryPeriod(now)) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const today = localDateKey(now);
  const periodEndCap = period.endDate < today ? period.endDate : today;

  const finishedEntries = [...map.entries()]
    .filter(([key]) => key < today && key >= period.startDate && key <= period.endDate)
    .sort((a, b) => a[0].localeCompare(b[0]));

  const periodAllEntries = [...map.entries()]
    .filter(([key]) => key >= period.startDate && key <= period.endDate);

  const periodEvents = (state.events ?? [])
    .filter(ev => ev?.localDate && ev.localDate >= period.startDate && ev.localDate <= period.endDate);

  const cards = [];

  // 1. Puffs a day (finished days with data only)
  if (finishedEntries.length > 0) {
    const totalFinished = finishedEntries.reduce((sum, [, count]) => sum + count, 0);
    const avg = Math.round(totalFinished / finishedEntries.length);
    let bars = [];
    let body = `Steady at ${avg.toLocaleString()} ${avg === 1 ? 'puff' : 'puffs'} a day across ${finishedEntries.length} logged ${finishedEntries.length === 1 ? 'day' : 'days'}.`;

    if (period.kind === 'year') {
      const monthBuckets = new Map();
      for (const [key, count] of finishedEntries) {
        const mIdx = Number(key.slice(5, 7)) - 1;
        if (!monthBuckets.has(mIdx)) monthBuckets.set(mIdx, { sum: 0, days: 0 });
        const b = monthBuckets.get(mIdx);
        b.sum += count;
        b.days += 1;
      }
      bars = [...monthBuckets.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([mIdx, b]) => ({ label: SHORT_MONTH_NAMES[mIdx], value: Math.round(b.sum / b.days) }));
    } else {
      const sliceSize = Math.max(1, Math.ceil(finishedEntries.length / 6));
      for (let i = 0; i < finishedEntries.length; i += sliceSize) {
        const chunk = finishedEntries.slice(i, i + sliceSize);
        const chunkAvg = Math.round(chunk.reduce((s, [, c]) => s + c, 0) / chunk.length);
        bars.push({ label: chunk[0][0].slice(8), value: chunkAvg });
      }
    }

    if (bars.length >= 2) {
      const early = bars[0].value;
      const recent = bars[bars.length - 1].value;
      if (recent > early) {
        body = `Averaged up from ${early.toLocaleString()} to ${recent.toLocaleString()} a day across ${finishedEntries.length} logged days.`;
      } else if (recent < early) {
        body = `Down from ${early.toLocaleString()} to ${recent.toLocaleString()} a day across ${finishedEntries.length} logged days.`;
      }
    }

    cards.push({
      id: 'pace',
      kicker: 'PUFFS A DAY',
      headline: `${avg.toLocaleString()} a day`,
      animateTarget: { to: avg, format: 'number', suffix: ' a day' },
      body,
      bars,
      stats: [
        { label: 'LOGGED DAYS', value: finishedEntries.length.toLocaleString() },
        { label: 'PERIOD AVG', value: `${avg.toLocaleString()}/d` }
      ]
    });
  }

  // 2. Money spent & saved
  const spentPaise = sumSpend(state, period.startDate, periodEndCap);
  const usualDailyPuffs = state.settings?.usualDailyPuffs ?? null;
  const defaultPodCostPaise = state.settings?.defaultPodCostPaise ?? null;
  const puffsPerPod = state.settings?.puffsPerPod ?? 200;
  const savedConfigured = Number.isSafeInteger(usualDailyPuffs) && usualDailyPuffs > 0
    && Number.isSafeInteger(defaultPodCostPaise) && defaultPodCostPaise > 0
    && Number.isSafeInteger(puffsPerPod) && puffsPerPod > 0;
  let savedPaise = 0;
  if (savedConfigured) {
    const costPerPuffPaise = defaultPodCostPaise / puffsPerPod;
    const savedPuffs = finishedEntries.reduce((sum, [, actual]) => sum + Math.max(0, usualDailyPuffs - actual), 0);
    savedPaise = Math.max(0, Math.round(savedPuffs * costPerPuffPaise));
  }
  if (spentPaise > 0 || savedPaise > 0) {
    const primaryIsSpend = spentPaise > 0;
    const stats = [{ label: 'SPENT', value: formatRupees(spentPaise) }];
    if (savedConfigured || savedPaise > 0) {
      stats.push({ label: 'SAVED', value: formatRupees(savedPaise) });
    }
    const body = savedPaise > 0
      ? `Spent ${formatRupees(spentPaise)} and kept ${formatRupees(savedPaise)} on lighter finished days.`
      : `Recorded ${formatRupees(spentPaise)} in pod costs and expenses during ${period.label}.`;
    cards.push({
      id: 'money',
      kicker: 'MONEY',
      headline: primaryIsSpend ? formatRupees(spentPaise) : formatRupees(savedPaise),
      animateTarget: { to: primaryIsSpend ? spentPaise : savedPaise, format: 'rupees', suffix: '' },
      subline: primaryIsSpend ? 'spent' : 'estimated saved',
      body,
      stats
    });
  }

  // 3. Best streak & lightest day (finished days with data only)
  if (finishedEntries.length > 0) {
    const { limit } = getEffectiveDailyLimit(state, now);
    const meetsGoal = count => (limit !== null && limit >= 0 ? count <= limit : count === 0);
    let bestStreak = 0;
    let running = 0;
    let prevKey = null;
    let lightest = finishedEntries[0];
    for (const [key, count] of finishedEntries) {
      if (count < lightest[1]) lightest = [key, count];
      if (meetsGoal(count)) {
        running = (prevKey && addDaysToKey(prevKey, 1) === key) ? running + 1 : 1;
        if (running > bestStreak) bestStreak = running;
      } else {
        running = 0;
      }
      prevKey = key;
    }
    const lightestLabel = formatShortDate(lightest[0], now);
    const headline = bestStreak > 0
      ? `${bestStreak} ${bestStreak === 1 ? 'day' : 'days'}`
      : `${lightest[1].toLocaleString()} ${lightest[1] === 1 ? 'puff' : 'puffs'}`;
    const body = bestStreak > 0
      ? `Best run within your target. Lightest finished day was ${lightestLabel} (${lightest[1].toLocaleString()}).`
      : `Your lightest finished day was ${lightestLabel} with ${lightest[1].toLocaleString()} ${lightest[1] === 1 ? 'puff' : 'puffs'}.`;
    cards.push({
      id: 'streak',
      kicker: bestStreak > 0 ? 'BEST STREAK' : 'LIGHTEST DAY',
      headline,
      animateTarget: bestStreak > 0
        ? { to: bestStreak, format: 'number', suffix: bestStreak === 1 ? ' day' : ' days' }
        : { to: lightest[1], format: 'number', suffix: lightest[1] === 1 ? ' puff' : ' puffs' },
      body,
      stats: [
        { label: 'BEST STREAK', value: `${bestStreak}d` },
        { label: 'LIGHTEST DAY', value: lightestLabel }
      ]
    });
  }

  // 4. Busiest hour & top trigger (timestamped events only)
  if (periodEvents.length > 0) {
    const hourCounts = Array(24).fill(0);
    const moodCounts = new Map();
    let taggedTotal = 0;
    for (const ev of periodEvents) {
      const h = new Date(ev.timestamp).getHours();
      if (Number.isInteger(h) && h >= 0 && h < 24) hourCounts[h] += 1;
      const mood = typeof ev.mood === 'string' ? ev.mood.trim() : '';
      if (mood) {
        moodCounts.set(mood, (moodCounts.get(mood) ?? 0) + 1);
        taggedTotal += 1;
      }
    }
    let peakHour = 0;
    for (let h = 1; h < 24; h += 1) {
      if (hourCounts[h] > hourCounts[peakHour]) peakHour = h;
    }
    const topMoodEntry = [...moodCounts.entries()].sort((a, b) => b[1] - a[1])[0] ?? null;
    const peakLabel = formatHourShort(peakHour);
    const topPercent = topMoodEntry && taggedTotal > 0 ? Math.round((topMoodEntry[1] / taggedTotal) * 100) : 0;
    const body = topMoodEntry
      ? `Most logged around ${peakLabel}. Top trigger was ${topMoodEntry[0]} (${topPercent}% of tagged puffs).`
      : `Most logged around ${peakLabel}. Tag puffs to spot triggers.`;
    cards.push({
      id: 'rhythm',
      kicker: 'YOUR RHYTHM',
      headline: peakLabel,
      animateTarget: null,
      body,
      stats: [
        { label: 'BUSIEST HOUR', value: peakLabel },
        { label: 'TOP TRIGGER', value: topMoodEntry ? topMoodEntry[0] : 'None tagged' }
      ]
    });
  }

  // 5. Summary card
  const totalPuffs = periodAllEntries.reduce((sum, [, count]) => sum + count, 0);
  const activeDays = periodAllEntries.length;
  if (totalPuffs > 0 || spentPaise > 0 || finishedEntries.length > 0) {
    const stats = [{ label: 'ACTIVE DAYS', value: activeDays.toLocaleString() }];
    if (spentPaise > 0) stats.push({ label: 'TOTAL SPENT', value: formatRupees(spentPaise) });
    else if (finishedEntries.length > 0) {
      const avgAll = Math.round(finishedEntries.reduce((s, [, c]) => s + c, 0) / finishedEntries.length);
      stats.push({ label: 'AVG / DAY', value: avgAll.toLocaleString() });
    }
    if (savedPaise > 0) stats.push({ label: 'SAVED', value: formatRupees(savedPaise) });
    cards.push({
      id: 'summary',
      kicker: period.title.toUpperCase(),
      headline: `${totalPuffs.toLocaleString()} puffs`,
      animateTarget: { to: totalPuffs, format: 'number', suffix: ' puffs' },
      body: `Tracked across ${activeDays} logged ${activeDays === 1 ? 'day' : 'days'} in ${period.label}. All data stays on your device.`,
      stats
    });
  }

  return cards;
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

// The streak to show the first time the app opens after a day within the limit, with what that day saved.
// Null when yesterday doesn't count towards a streak.
export function getMorningStreak(state, now = new Date(), dailyTotalsMap = null) {
  const map = dailyTotalsMap instanceof Map ? dailyTotalsMap : buildDailyTotalsMap(state);
  const { currentStreak } = getStreaksAndBadges(state, now, map);
  if (currentStreak < 1) return null;
  const { configured, usualDailyPuffs, costPerPuffPaise } = getSavedJarSummary(state, now, map);
  const yesterdayPuffs = map.get(addDaysToKey(localDateKey(now), -1)) ?? 0;
  const savedPaise = configured ? Math.round(Math.max(0, usualDailyPuffs - yesterdayPuffs) * costPerPuffPaise) : 0;
  return { streak: currentStreak, savedPaise };
}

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
