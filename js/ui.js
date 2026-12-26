import { getCounts, getActivePod, getDailySeries, getPeakHours, getLastEvent, formatElapsed, formatRupees, getSpendSummary, getYearlySpendSummary, getMoneyJarSummary, getSavedJarSummary, formatEventDateTime, datetimeLocalValue } from './statistics.js';
import { renderBarChart, renderMonthlySpendChart, renderHourlyChart } from './charts.js';
import { localDateKey } from './database.js';
import { getQuitPlanProgress, getEffectiveDailyLimit, getPeriodComparison, getHourlyBreakdown, getNicotineEstimate, getStreaksAndBadges } from './features.js';
import { syncHapticOverlays } from './haptics.js';
import {
  animateNumber,
  launchSmokeBurst,
  sweepRingArc,
  sweepBars,
  wobbleJar,
  animateCoinDrop,
  animateCoinExit,
  animateNewRows,
  launchConfetti
} from './animations.js';

export const $ = id => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';
let compareMode = 'week';
let previousChartSignature = null;
let previousYearChartSignature = null;
let previousNumbers = null;
let previousRingOffset = null;
let previousMoneyCoinIds = null;
let previousSavedCoinIds = null;
let previousEventIds = null;
let previousExpenseIds = null;

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function element(tag, className = '', text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null) node.textContent = String(text);
  return node;
}

export function toast(message, isError = false) {
  const node = $('toast');
  node.textContent = message;
  node.classList.toggle('error', isError);
  node.classList.add('visible');
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => node.classList.remove('visible'), 2600);
}

function renderPeakHours(state) {
  const container = $('peakHours');
  container.replaceChildren();
  const peaks = getPeakHours(state);
  if (!peaks.length) {
    container.append(element('p', 'muted-copy', 'New timestamped entries will build this insight.'));
    return;
  }
  const maxCount = Math.max(1, ...peaks.map(item => item.count));
  for (const item of peaks) {
    const row = element('div', 'peak-item');
    const head = element('div', 'peak-row');
    head.append(element('span', '', `${String(item.hour).padStart(2, '0')}:00–${String((item.hour + 1) % 24).padStart(2, '0')}:00`));
    head.append(element('strong', '', `${item.count} ${item.count === 1 ? 'puff' : 'puffs'}`));
    const track = element('div', 'peak-bar-track');
    track.setAttribute('aria-hidden', 'true');
    const fill = element('span', 'peak-bar-fill');
    fill.style.width = `${Math.max(10, Math.round((item.count / maxCount) * 100))}%`;
    track.append(fill);
    row.append(head, track);
    container.append(row);
  }
}

function buildEventRow(event, state, { includeDelete = false } = {}) {
  const pod = state.pods.find(item => item.id === event.podId);
  const row = element('div', 'event-row');
  row.dataset.eventId = event.id;
  const main = element('div', 'event-main');
  main.append(element('strong', '', formatEventDateTime(event.timestamp)));
  const sub = `Pod ${pod?.number ?? '—'} 💨 · recorded ${new Date(event.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  main.append(element('span', '', sub));
  if (event.mood || event.note) {
    const tags = element('div', 'event-tags');
    if (event.mood) tags.append(element('span', 'event-tag-pill', event.mood));
    if (event.note) tags.append(element('span', 'event-note-text', event.note));
    main.append(tags);
  }
  const actions = element('div', 'event-actions');
  const edit = element('button', 'event-action', 'Edit');
  edit.type = 'button';
  edit.dataset.editEvent = event.id;
  edit.setAttribute('aria-label', `Edit puff entry from ${formatEventDateTime(event.timestamp)}`);
  actions.append(edit);
  if (includeDelete) {
    const del = element('button', 'event-action event-action-danger', 'Delete');
    del.type = 'button';
    del.dataset.deleteEvent = event.id;
    del.setAttribute('aria-label', `Delete puff entry from ${formatEventDateTime(event.timestamp)}`);
    actions.append(del);
  }
  row.append(main, actions);
  return row;
}

function renderEvents(state) {
  const sorted = state.events.slice().sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const latestThree = sorted.slice(0, 3);
  const container = $('eventsList');
  container.replaceChildren();
  $('entryCountLabel').textContent = `${state.events.length} ${state.events.length === 1 ? 'entry' : 'entries'}`;
  if (!latestThree.length) {
    container.append(element('p', 'muted-copy empty-state', 'Timestamped entries will appear here. Imported historical totals remain in aggregate form.'));
  } else {
    for (const event of latestThree) container.append(buildEventRow(event, state, { includeDelete: false }));
    animateNewRows(container, previousEventIds, 'data-event-id');
  }
  previousEventIds = new Set(state.events.map(item => item.id));

  const allContainer = $('allEventsList');
  if (allContainer) {
    allContainer.replaceChildren();
    $('allEventsTitle').textContent = `All puff entries (${state.events.length})`;
    if (!sorted.length) {
      allContainer.append(element('p', 'muted-copy empty-state', 'No timestamped puff entries yet.'));
    } else {
      for (const event of sorted) allContainer.append(buildEventRow(event, state, { includeDelete: true }));
    }
  }
  const legacyCount = state.legacy.lifetimePuffs > 0 || Object.keys(state.legacy.dailyTotals).length > 0 || state.legacy.podHistory.length > 0;
  $('legacyNote').hidden = !legacyCount;
}

function renderPodHistory(state) {
  const container = $('podHistoryList');
  container.replaceChildren();
  const rows = [];
  for (const [index, item] of state.legacy.podHistory.entries()) {
    const record = item && typeof item === 'object' && !Array.isArray(item) ? item : {};
    const number = record.pod_number ?? record.podNumber ?? record.number ?? `Imported ${index + 1}`;
    const puffs = record.puffs ?? record.puff_count ?? record.puffCount ?? record.total_puffs;
    const date = record.changed_on ?? record.changedOn ?? record.date ?? record.replaced_at ?? record.timestamp ?? 'Date not recorded';
    rows.push({ title: `Pod ${number}`, detail: String(date), count: Number.isSafeInteger(puffs) ? `${puffs} puffs` : 'Imported record' });
  }
  for (const pod of state.pods.filter(item => item.endedAt).slice().reverse()) {
    rows.push({ title: `Pod ${pod.number}`, detail: `Replaced ${formatEventDateTime(pod.endedAt)}`, count: `${pod.finalPuffs ?? 0} puffs` });
  }
  rows.reverse();
  if (!rows.length) {
    container.append(element('p', 'muted-copy empty-state', 'No pod replacements recorded yet.'));
    return;
  }
  for (const record of rows) {
    const row = element('div', 'history-row');
    const main = element('div', 'history-main');
    main.append(element('strong', '', record.title));
    main.append(element('span', '', record.detail));
    row.append(main, element('div', 'history-count', record.count));
    container.append(row);
  }
}

export function showMoreEvents() {
  // Retained for backward compatibility; History now uses the Maximize full-screen modal.
}

function renderJarCoins(group, jarSvg, ids, coinClass, previousIds) {
  group.replaceChildren();
  const visible = ids.slice(-24);
  const cols = 4;
  let added = 0;
  visible.forEach((coinId, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    const stagger = row % 2 === 1 ? 5 : 0;
    const cx = 36 + col * 15 + stagger - (row % 2 === 1 && col === cols - 1 ? 6 : 0);
    const cy = 110 - row * 12;
    const coin = svgEl('ellipse', {
      cx, cy, rx: 9, ry: 4.5,
      class: coinClass,
      'data-coin-id': coinId
    });
    group.append(coin);
    if (previousIds && !previousIds.has(coinId)) {
      animateCoinDrop(coin, added);
      added += 1;
    }
  });
  const nextIds = new Set(ids);
  const removed = previousIds ? [...previousIds].some(id => !nextIds.has(id)) : false;
  if (added > 0) {
    wobbleJar(jarSvg);
  } else if (removed) {
    animateCoinExit(jarSvg, coinClass);
    wobbleJar(jarSvg);
  }
  return nextIds;
}

function renderJars(state) {
  const money = getMoneyJarSummary(state);
  const prevMoney = previousNumbers?.moneyJarPaise ?? money.totalPaise;
  animateNumber($('moneyJarTotal'), prevMoney, money.totalPaise, formatRupees);
  $('moneyJarCount').textContent = `${money.coinCount} ${money.coinCount === 1 ? 'coin' : 'coins'}`;
  previousMoneyCoinIds = renderJarCoins($('moneyJarCoins'), $('moneyJarSvg'), money.coins.map(item => item.id), 'jar-coin-gold', previousMoneyCoinIds);

  const saved = getSavedJarSummary(state);
  const prevSaved = previousNumbers?.savedJarPaise ?? saved.totalSavedPaise;
  animateNumber($('savedJarTotal'), prevSaved, saved.totalSavedPaise, formatRupees);
  animateNumber($('savedTeaserAmount'), prevSaved, saved.totalSavedPaise, formatRupees);
  const configBtn = $('configureSavedJarButton');
  if (!saved.configured) {
    $('savedJarDays').textContent = 'Not set';
    $('savedJarCaption').textContent = 'Set usual daily puffs & pod cost in Settings.';
    $('savedTeaserCaption').textContent = 'Set usual puffs & pod cost to track savings';
    configBtn.hidden = false;
    previousSavedCoinIds = renderJarCoins($('savedJarCoins'), $('savedJarSvg'), [], 'jar-coin-mint', previousSavedCoinIds);
    return { moneyJarPaise: money.totalPaise, savedJarPaise: saved.totalSavedPaise };
  }
  configBtn.hidden = true;
  $('savedJarDays').textContent = `${saved.finishedDaysCount} ${saved.finishedDaysCount === 1 ? 'day' : 'days'}`;
  $('savedJarCaption').textContent = `${saved.totalSavedPuffs.toLocaleString()} puffs saved across finished days`;
  $('savedTeaserCaption').textContent = `${saved.totalSavedPuffs.toLocaleString()} puffs saved on finished days`;
  const savedCoinCount = Math.min(24, Math.ceil(saved.totalSavedPaise / Math.max(1000, saved.costPerPuffPaise * 10 || 1000)));
  const savedIds = saved.totalSavedPaise > 0
    ? Array.from({ length: Math.max(1, savedCoinCount) }, (_, idx) => `saved-${idx}`)
    : [];
  previousSavedCoinIds = renderJarCoins($('savedJarCoins'), $('savedJarSvg'), savedIds, 'jar-coin-mint', previousSavedCoinIds);
  return { moneyJarPaise: money.totalPaise, savedJarPaise: saved.totalSavedPaise };
}

function renderYearlySpend(state) {
  const yearly = getYearlySpendSummary(state);
  $('yearlySpendTitle').textContent = `${yearly.year} spending`;
  $('yearlyElapsedLabel').textContent = `${yearly.elapsedMonths} ${yearly.elapsedMonths === 1 ? 'month' : 'months'} elapsed`;
  const prevYear = previousNumbers?.yearlyPaise ?? yearly.totalPaise;
  animateNumber($('yearlySpendTotal'), prevYear, yearly.totalPaise, formatRupees);
  $('yearlyMonthlyAvg').textContent = formatRupees(yearly.monthlyAveragePaise);
  const sig = JSON.stringify(yearly.monthlyTotals);
  const changed = previousYearChartSignature !== null && previousYearChartSignature !== sig;
  previousYearChartSignature = sig;
  renderMonthlySpendChart($('chartYearSpend'), yearly.monthlyTotals, { animate: false });
  if (changed) sweepBars($('chartYearSpend'));
  return yearly.totalPaise;
}

const EXPENSE_GLYPHS = {
  'Pod purchase': '◉',
  'E-liquid': '💧',
  'Device': '◆',
  'Accessories': '✦',
  'Other': '•'
};

function renderBudget(state, spend) {
  const budget = spend.monthlyBudgetPaise;
  const percent = spend.budgetPercent;
  const cappedPercent = percent === null ? 0 : Math.min(100, percent);
  $('budgetMonthLabel').textContent = new Date().toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('monthlyExpenseTotal').textContent = formatRupees(spend.monthlyPaise);
  $('monthlyBudgetTotal').textContent = budget === null ? 'Not set' : formatRupees(budget);
  $('monthlyBudgetRemaining').textContent = budget === null ? '—' : formatRupees(spend.remainingPaise);
  $('monthlyBudgetCaption').textContent = budget === null
    ? 'Add expenses as they happen, then set a monthly target.'
    : (percent > 100
      ? `${formatRupees(spend.monthlyPaise)} spent · ${formatRupees(spend.monthlyPaise - budget)} over budget`
      : `${formatRupees(spend.monthlyPaise)} spent of ${formatRupees(budget)} this month`);
  $('budgetMeterPercent').textContent = percent === null ? '—' : `${percent}%`;
  const circumference = 2 * Math.PI * 42;
  $('budgetMeterProgress').setAttribute('stroke-dasharray', String(circumference));
  $('budgetMeterProgress').setAttribute('stroke-dashoffset', String(circumference * (1 - cappedPercent / 100)));
  $('budgetMeterProgress').setAttribute('stroke', percent !== null && percent >= 100 ? '#ff8a9b' : '#65a0ff');
  $('monthlyBudgetProgressFill').style.width = `${cappedPercent}%`;
  $('monthlyBudgetProgress').setAttribute('aria-valuenow', String(cappedPercent));
  $('monthlyBudgetProgress').classList.toggle('over-budget', percent !== null && percent >= 100);

  const currentMonth = localDateKey().slice(0, 7);
  const rows = [
    ...(state.expenses ?? []).map(item => ({ ...item, isManual: true })),
    ...state.podPurchases.map(item => ({
      id: item.id, category: 'Pod purchase', note: item.podNumber ? `Pod ${item.podNumber}` : 'Pod replacement',
      amountPaise: item.amountPaise, localDate: item.localDate, isManual: false
    }))
  ].filter(item => item.localDate.slice(0, 7) === currentMonth)
   .sort((a, b) => b.localDate.localeCompare(a.localDate) || String(b.id).localeCompare(String(a.id)))
   .slice(0, 8);
  const container = $('monthlyExpenseList');
  container.replaceChildren();
  $('expenseCountLabel').textContent = `${rows.length} recent ${rows.length === 1 ? 'record' : 'records'}`;
  if (!rows.length) {
    container.append(element('p', 'muted-copy empty-state', 'No expenses recorded this month. Add one when you spend.'));
    return;
  }
  for (const item of rows) {
    const row = element('div', 'expense-row');
    row.dataset.expenseId = item.id;
    const badge = element('span', 'expense-badge', EXPENSE_GLYPHS[item.category] ?? '•');
    badge.setAttribute('aria-hidden', 'true');
    const main = element('div', 'expense-main');
    main.append(element('strong', '', item.category));
    const detail = item.note ? `${item.localDate} · ${item.note}` : item.localDate;
    main.append(element('span', '', detail));
    const right = element('div', 'expense-right');
    right.append(element('strong', 'expense-amount', formatRupees(item.amountPaise)));
    if (item.isManual) {
      const remove = element('button', 'expense-delete', 'Remove');
      remove.type = 'button';
      remove.dataset.deleteExpense = item.id;
      remove.setAttribute('aria-label', `Remove ${item.category} expense of ${formatRupees(item.amountPaise)}`);
      right.append(remove);
    }
    row.append(badge, main, right);
    container.append(row);
  }
  animateNewRows(container, previousExpenseIds, 'data-expense-id');
  previousExpenseIds = new Set(rows.map(item => item.id));
}

function renderBackupReminder(state) {
  const reminder = $('backupReminder');
  const last = state.meta.lastBackupAt ? new Date(state.meta.lastBackupAt) : null;
  const stale = !last || (Date.now() - last.getTime()) > 7 * 24 * 60 * 60 * 1000;
  reminder.hidden = !stale;
  if (!last) $('backupReminderText').textContent = 'Export a first backup to keep a copy outside this device.';
  else $('backupReminderText').textContent = `Your last backup was ${last.toLocaleDateString()}. Export a fresh copy.`;
  $('lastBackupLabel').textContent = last ? last.toLocaleString() : 'Not backed up yet';
}

const RING_STATES = ['is-unset', 'is-under', 'is-near', 'is-reached', 'is-over'];
const RING_RADIUS = 100;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function syncLimitPresets(value) {
  const normalized = value === '' || value === null || value === undefined ? '0' : String(Number(value));
  document.querySelectorAll('[data-limit-preset]').forEach(chip => {
    const active = chip.dataset.limitPreset === normalized;
    chip.classList.toggle('is-selected', active);
    chip.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

const PUFF_EMOJIS = [
  '💨', '☁️', '🫧', '✨', '⚡', '🔥',
  '🌊', '💫', '🌀', '🍃', '❄️', '🌙',
  '⭐', '💎', '🔮', '🪄', '🦋', '🎈',
  '🎯', '🧊', '🌬️', '🌈', '☄️', '🌟'
];
let emojiBag = [];
let lastPoppedEmoji = null;

function nextDistinctEmoji() {
  if (!emojiBag.length) {
    emojiBag = PUFF_EMOJIS.slice();
    // Fisher-Yates shuffle
    for (let i = emojiBag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [emojiBag[i], emojiBag[j]] = [emojiBag[j], emojiBag[i]];
    }
    // Never repeat the immediately previous emoji across reshuffles
    if (emojiBag[emojiBag.length - 1] === lastPoppedEmoji && emojiBag.length > 1) {
      [emojiBag[0], emojiBag[emojiBag.length - 1]] = [emojiBag[emojiBag.length - 1], emojiBag[0]];
    }
  }
  const picked = emojiBag.pop();
  lastPoppedEmoji = picked;
  return picked;
}

export function popRingEmoji() {
  const stage = $('ringEmojiStage');
  if (!stage) return null;
  const emoji = nextDistinctEmoji();
  const node = element('span', 'ring-emoji-pop', emoji);
  // Subtle randomized horizontal drift so rapid taps feel playful and distinct
  const drift = Math.round((Math.random() - 0.5) * 44);
  node.style.setProperty('--emoji-drift', `${drift}px`);
  stage.append(node);

  // Keep DOM lean even during very rapid taps
  while (stage.children.length > 8) {
    stage.firstElementChild?.remove();
  }
  window.setTimeout(() => node.remove(), 980);
  return emoji;
}

export function triggerRingPulse() {
  const pulse = $('ringPulse');
  if (pulse) {
    pulse.classList.remove('is-active');
    void pulse.offsetWidth;
    pulse.classList.add('is-active');
  }
  launchSmokeBurst($('ringEmojiStage'));
}

export function flashActionFeedback(message) {
  const node = $('actionFeedback');
  if (!node) return;
  node.textContent = message;
  window.clearTimeout(flashActionFeedback.timer);
  flashActionFeedback.timer = window.setTimeout(() => {
    node.textContent = '';
  }, 2400);
}

function renderDailyRing(state, todayCount) {
  const { limit, source } = getEffectiveDailyLimit(state);
  const wrap = $('dailyRingWrap');
  const chip = $('limitChipButton');
  const progress = $('dailyRingProgress');
  const svg = wrap.querySelector('.hero-ring-svg');

  progress.setAttribute('stroke-dasharray', String(RING_CIRCUMFERENCE));
  wrap.classList.remove(...RING_STATES);
  chip.classList.remove(...RING_STATES);

  if (!limit) {
    wrap.classList.add('is-unset');
    chip.classList.add('is-unset');
    progress.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));
    progress.setAttribute('stroke', 'url(#ringGradUnset)');
    $('ringEyebrow').textContent = 'PUFFS TODAY';
    $('ringSubLabel').textContent = todayCount === 1 ? 'puff recorded' : 'puffs recorded';
    $('ringPercent').textContent = 'Set daily limit';
    $('limitChipText').textContent = 'Set limit';
    $('heroRemainingValue').textContent = '—';
    $('heroLimitValue').textContent = 'Off';
    $('heroPercentValue').textContent = '—';
    $('limitCaption').textContent = 'Set an optional daily limit to fill the ring as you log.';
    svg.setAttribute('aria-label', `${todayCount} ${todayCount === 1 ? 'puff' : 'puffs'} recorded today. No daily limit set.`);
    return;
  }

  const ratio = Math.min(1, Math.max(0, todayCount / limit));
  const percent = Math.round((todayCount / limit) * 100);
  const remaining = Math.max(0, limit - todayCount);
  const over = Math.max(0, todayCount - limit);

  let stateClass = 'is-under';
  let gradient = 'url(#ringGradUnder)';
  let badgeText = `${remaining.toLocaleString()} left`;
  let caption = `${remaining.toLocaleString()} ${remaining === 1 ? 'puff' : 'puffs'} remaining before your daily limit.`;

  if (todayCount > limit) {
    stateClass = 'is-over';
    gradient = 'url(#ringGradOver)';
    badgeText = `${over.toLocaleString()} over`;
    caption = `${over.toLocaleString()} ${over === 1 ? 'puff' : 'puffs'} over your daily limit of ${limit.toLocaleString()}.`;
  } else if (todayCount === limit) {
    stateClass = 'is-reached';
    gradient = 'url(#ringGradOver)';
    badgeText = 'Limit reached';
    caption = `Daily limit of ${limit.toLocaleString()} reached.`;
  } else if (ratio >= 0.75) {
    stateClass = 'is-near';
    gradient = 'url(#ringGradNear)';
    caption = `Approaching your limit — ${remaining.toLocaleString()} ${remaining === 1 ? 'puff' : 'puffs'} left.`;
  }

  wrap.classList.add(stateClass);
  chip.classList.add(stateClass);
  const nextOffset = RING_CIRCUMFERENCE * (1 - ratio);
  if (previousRingOffset !== null && previousRingOffset !== nextOffset) {
    sweepRingArc(progress, previousRingOffset, nextOffset);
  } else {
    progress.setAttribute('stroke-dashoffset', String(nextOffset));
  }
  previousRingOffset = nextOffset;
  progress.setAttribute('stroke', gradient);
  $('ringEyebrow').textContent = source === 'plan' ? 'PLAN TARGET' : 'DAILY LIMIT';
  $('ringSubLabel').textContent = `of ${limit.toLocaleString()} puffs`;
  $('ringPercent').textContent = badgeText;
  $('limitChipText').textContent = source === 'plan' ? `Plan: ${limit.toLocaleString()}` : `Limit: ${limit.toLocaleString()}`;
  $('heroRemainingValue').textContent = over > 0 ? `+${over.toLocaleString()}` : remaining.toLocaleString();
  $('heroLimitValue').textContent = limit.toLocaleString();
  $('heroPercentValue').textContent = `${percent}%`;
  $('limitCaption').textContent = caption;
  svg.setAttribute('aria-label', `${todayCount} of ${limit} puffs today (${percent}%). ${badgeText}.`);
}

function renderQuitPlan(state) {
  const plan = getQuitPlanProgress(state);
  const card = $('quitPlanCard');
  const quickLabel = $('quitPlanQuickLabel');
  if (!plan.configured) {
    card.hidden = true;
    quickLabel.textContent = 'Step-down plan';
    return;
  }
  card.hidden = false;
  quickLabel.textContent = plan.paused ? 'Plan paused' : `Plan: ${plan.todayTarget}/day`;
  $('quitPlanTitle').textContent = plan.reachedQuitDate
    ? 'Quit date reached 🎉'
    : `Target today: ${plan.todayTarget.toLocaleString()} puffs`;
  const pill = $('quitPlanStatusPill');
  pill.textContent = plan.paused ? 'Paused' : `${plan.daysLeft}d left`;
  pill.classList.toggle('is-paused', plan.paused);
  $('quitPlanProgressFill').style.width = `${Math.max(4, plan.percentElapsed)}%`;
  $('quitPlanCaption').textContent = `${plan.startDate} (${plan.startDailyPuffs}/d) → ${plan.quitDate} (0/d)`;
  $('pauseQuitPlanButton').textContent = plan.paused ? 'Resume' : 'Pause';
}

function renderNicotineCard(state, todayCount) {
  const estimate = getNicotineEstimate(state, todayCount);
  const card = $('nicotineGuessCard');
  if (!estimate) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $('nicotineTodayValue').textContent = `~${estimate.mg.toFixed(estimate.mg >= 10 ? 0 : 1)} mg today`;
  $('nicotineMetaText').textContent = `Rough guess (~${estimate.mgPerPuff.toFixed(2)} mg/puff from ${estimate.mgPerMl} mg/mL · ${estimate.volumeMl} mL) — not medical advice.`;
}

export function setCompareMode(mode, state) {
  compareMode = mode === 'month' ? 'month' : 'week';
  $('compareWeekBtn').classList.toggle('is-active', compareMode === 'week');
  $('compareMonthBtn').classList.toggle('is-active', compareMode === 'month');
  if (state) renderComparison(state);
}

function renderComparison(state) {
  const comp = getPeriodComparison(state, compareMode);
  $('comparisonLabel').textContent = comp.mode === 'month' ? 'LAST 30 DAYS VS PRIOR 30 DAYS' : 'LAST 7 DAYS VS PRIOR 7 DAYS';
  $('comparisonCurrent').textContent = comp.currentTotal.toLocaleString();
  $('comparisonPrevious').textContent = `vs ${comp.previousTotal.toLocaleString()} prior`;
  const badge = $('comparisonDeltaBadge');
  badge.classList.remove('is-down', 'is-up');
  if (comp.previousTotal === 0) {
    badge.textContent = comp.currentTotal > 0 ? `+${comp.currentTotal}` : '—';
  } else if (comp.delta < 0) {
    badge.textContent = `${comp.deltaPercent}% ↓`;
    badge.classList.add('is-down');
  } else if (comp.delta > 0) {
    badge.textContent = `+${comp.deltaPercent}% ↑`;
    badge.classList.add('is-up');
  } else {
    badge.textContent = '0%';
  }
}

export function renderDayDetail(state, dateKey) {
  const info = getHourlyBreakdown(state, dateKey);
  $('dayDetailTitle').textContent = dateKey;
  $('dayDetailSummary').textContent = `${info.totalCount.toLocaleString()} ${info.totalCount === 1 ? 'puff' : 'puffs'} total (${info.eventCount} timestamped${info.legacyCount ? `, ${info.legacyCount} legacy aggregate` : ''}).`;
  renderHourlyChart($('dayHourlyChart'), info.hours);
  $('dayLegacyNote').hidden = info.legacyCount === 0;
}

function renderStreaksAndBadges(state) {
  const data = getStreaksAndBadges(state);
  $('currentStreakValue').textContent = `${data.currentStreak}d`;
  $('bestStreakValue').textContent = `${data.bestStreak}d`;
  $('badgeCountLabel').textContent = `${data.unlockedIds.length} / ${data.badges.length}`;
  const grid = $('badgesGrid');
  grid.replaceChildren();
  for (const badge of data.badges) {
    const tile = element('div', `badge-tile${badge.unlocked ? ' is-unlocked' : ''}`);
    tile.append(element('span', 'badge-icon', badge.icon));
    tile.append(element('strong', '', badge.title));
    tile.append(element('span', 'badge-desc', badge.desc));
    grid.append(tile);
  }
  const previouslyUnlocked = new Set(state.meta?.unlockedBadges ?? []);
  const newlyUnlocked = data.unlockedIds.filter(id => !previouslyUnlocked.has(id));
  if (newlyUnlocked.length > 0 && previousNumbers !== null) {
    launchConfetti($('badgesGrid'));
  }
  return newlyUnlocked;
}

function isEditingSettings() {
  const dialog = $('settingsDialog');
  if (!dialog) return false;
  if (dialog.open) return true;
  const active = document.activeElement;
  return Boolean(active && dialog.contains(active));
}

export function syncSettingsInputs(state) {
  if (!state) return;
  $('dailyLimitInput').value = state.settings.dailyLimit ?? '';
  syncLimitPresets(state.settings.dailyLimit ?? 0);
  $('hapticsEnabledInput').checked = state.settings.hapticsEnabled !== false;
  $('defaultCostInput').value = state.settings.defaultPodCostPaise === null ? '' : (state.settings.defaultPodCostPaise / 100).toFixed(2);
  $('usualDailyPuffsInput').value = state.settings.usualDailyPuffs ?? '';
  $('puffsPerPodInput').value = state.settings.puffsPerPod ?? 200;
  $('podNicotineMgInput').value = state.settings.podNicotineMg ?? '';
  $('podVolumeMlInput').value = state.settings.podVolumeMl ?? 0.7;
  $('monthlyBudgetInput').value = state.settings.monthlyBudgetPaise == null ? '' : (state.settings.monthlyBudgetPaise / 100).toFixed(2);
}

export function renderApp(state) {
  const counts = getCounts(state);
  const activePod = getActivePod(state);
  const lastEvent = getLastEvent(state);
  const todayNode = $('todayCount');
  const nextTodayCount = counts.today.toLocaleString();
  const countChanged = todayNode.textContent !== nextTodayCount;
  $('todayDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const prevToday = previousNumbers?.today ?? counts.today;
  const prevLifetime = previousNumbers?.lifetime ?? counts.lifetime;
  const prevPod = previousNumbers?.currentPod ?? counts.currentPod;
  animateNumber(todayNode, prevToday, counts.today, v => Math.round(v).toLocaleString(), { duration: 360 });
  if (countChanged && previousNumbers !== null) {
    todayNode.classList.remove('is-updated');
    void todayNode.offsetWidth;
    todayNode.classList.add('is-updated');
  }
  animateNumber($('lifetimeCount'), prevLifetime, counts.lifetime, v => Math.round(v).toLocaleString(), { duration: 420 });
  animateNumber($('currentPodCount'), prevPod, counts.currentPod, v => Math.round(v).toLocaleString(), { duration: 400 });
  $('podsUsedCount').textContent = counts.podsUsed.toLocaleString();
  $('sinceLastPuff').textContent = lastEvent ? formatElapsed(lastEvent.timestamp) : '—';
  $('lastPuffFoot').textContent = lastEvent ? new Date(lastEvent.timestamp).toLocaleString() : 'No timestamped events yet';
  $('undoButton').disabled = state.events.length === 0;
  $('currentPodLabel').textContent = `Pod ${activePod?.number ?? counts.podsUsed}`;
  $('podUsageLarge').textContent = `${counts.currentPod.toLocaleString()} 💨 ${counts.currentPod === 1 ? 'puff' : 'puffs'}`;

  renderDailyRing(state, counts.today);
  renderQuitPlan(state);
  renderNicotineCard(state, counts.today);
  renderComparison(state);
  const newlyUnlocked = renderStreaksAndBadges(state);
  const seven = getDailySeries(state, 7);
  const thirty = getDailySeries(state, 30);
  const chartSignature = JSON.stringify([seven, thirty]);
  const animateCharts = previousChartSignature !== null && previousChartSignature !== chartSignature;
  previousChartSignature = chartSignature;
  $('sevenDayTotal').textContent = seven.reduce((sum, item) => sum + item.total, 0).toLocaleString();
  $('thirtyDayTotal').textContent = thirty.reduce((sum, item) => sum + item.total, 0).toLocaleString();
  renderBarChart($('chart7'), seven, { animate: false });
  renderBarChart($('chart30'), thirty, { compact: true, animate: false });
  if (animateCharts) {
    sweepBars($('chart7'));
    sweepBars($('chart30'));
  }
  renderPeakHours(state);
  renderEvents(state);
  renderPodHistory(state);

  const spend = getSpendSummary(state);
  $('weeklySpend').textContent = formatRupees(spend.weeklyPaise);
  $('monthlySpend').textContent = formatRupees(spend.monthlyPaise);
  renderBudget(state, spend);
  const jars = renderJars(state);
  const yearlyPaise = renderYearlySpend(state);
  previousNumbers = {
    today: counts.today,
    lifetime: counts.lifetime,
    currentPod: counts.currentPod,
    moneyJarPaise: jars.moneyJarPaise,
    savedJarPaise: jars.savedJarPaise,
    yearlyPaise
  };
  // Preserve in-progress edits while the Settings dialog is open or focused.
  if (!isEditingSettings()) {
    syncSettingsInputs(state);
  }
  syncHapticOverlays(state.settings.hapticsEnabled !== false);
  $('backupReminder').hidden = false;
  renderBackupReminder(state);
  $('importWelcome').hidden = state.meta.importFingerprints.length > 0 || state.events.length > 0 || state.legacy.lifetimePuffs > 0;
  return { newlyUnlocked };
}

export function fillPodCost(state) {
  $('podCostInput').value = state.settings.defaultPodCostPaise === null ? '' : (state.settings.defaultPodCostPaise / 100).toFixed(2);
}

export function openEditEntry(event) {
  $('editEventId').value = event.id;
  $('editTimestampInput').value = datetimeLocalValue(event.timestamp);
  $('editMoodSelect').value = event.mood ?? '';
  $('editNoteInput').value = event.note ?? '';
}
