import { getCounts, getActivePod, getDailySeries, getPeakHours, getLastEvent, formatElapsed, formatRupees, getSpendSummary, formatEventDateTime, datetimeLocalValue } from './statistics.js';
import { renderBarChart } from './charts.js';
import { localDateKey } from './database.js';

export const $ = id => document.getElementById(id);
let shownEventCount = 20;
let previousChartSignature = null;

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

function renderEvents(state) {
  const container = $('eventsList');
  container.replaceChildren();
  const events = state.events.slice().sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp)).slice(0, shownEventCount);
  $('entryCountLabel').textContent = `${state.events.length} ${state.events.length === 1 ? 'entry' : 'entries'}`;
  if (!events.length) {
    container.append(element('p', 'muted-copy empty-state', 'Timestamped entries will appear here. Imported historical totals remain in aggregate form.'));
  } else {
    for (const event of events) {
      const pod = state.pods.find(item => item.id === event.podId);
      const row = element('div', 'event-row');
      const main = element('div', 'event-main');
      main.append(element('strong', '', formatEventDateTime(event.timestamp)));
      main.append(element('span', '', `Pod ${pod?.number ?? '—'} · recorded ${new Date(event.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`));
      const actions = element('div', 'event-actions');
      const edit = element('button', 'event-action', 'Edit');
      edit.type = 'button';
      edit.dataset.editEvent = event.id;
      edit.setAttribute('aria-label', `Edit puff entry from ${formatEventDateTime(event.timestamp)}`);
      actions.append(edit);
      row.append(main, actions);
      container.append(row);
    }
  }
  $('showMoreEventsButton').hidden = state.events.length <= shownEventCount;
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

export function showMoreEvents(state) {
  shownEventCount += 20;
  renderEvents(state);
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
  if (!pulse) return;
  pulse.classList.remove('is-active');
  void pulse.offsetWidth;
  pulse.classList.add('is-active');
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
  const limit = state.settings.dailyLimit;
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
  progress.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE * (1 - ratio)));
  progress.setAttribute('stroke', gradient);
  $('ringEyebrow').textContent = 'DAILY LIMIT';
  $('ringSubLabel').textContent = `of ${limit.toLocaleString()} puffs`;
  $('ringPercent').textContent = badgeText;
  $('limitChipText').textContent = `Limit: ${limit.toLocaleString()}`;
  $('heroRemainingValue').textContent = over > 0 ? `+${over.toLocaleString()}` : remaining.toLocaleString();
  $('heroLimitValue').textContent = limit.toLocaleString();
  $('heroPercentValue').textContent = `${percent}%`;
  $('limitCaption').textContent = caption;
  svg.setAttribute('aria-label', `${todayCount} of ${limit} puffs today (${percent}%). ${badgeText}.`);
}

export function renderApp(state) {
  const counts = getCounts(state);
  const activePod = getActivePod(state);
  const lastEvent = getLastEvent(state);
  const todayNode = $('todayCount');
  const nextTodayCount = counts.today.toLocaleString();
  const countChanged = todayNode.textContent !== nextTodayCount;
  $('todayDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  todayNode.textContent = nextTodayCount;
  if (countChanged) {
    todayNode.classList.remove('is-updated');
    void todayNode.offsetWidth;
    todayNode.classList.add('is-updated');
  }
  $('lifetimeCount').textContent = counts.lifetime.toLocaleString();
  $('currentPodCount').textContent = counts.currentPod.toLocaleString();
  $('podsUsedCount').textContent = counts.podsUsed.toLocaleString();
  $('sinceLastPuff').textContent = lastEvent ? formatElapsed(lastEvent.timestamp) : '—';
  $('lastPuffFoot').textContent = lastEvent ? new Date(lastEvent.timestamp).toLocaleString() : 'No timestamped events yet';
  $('undoButton').disabled = state.events.length === 0;
  $('currentPodLabel').textContent = `Pod ${activePod?.number ?? counts.podsUsed}`;
  $('podUsageLarge').textContent = `${counts.currentPod.toLocaleString()} ${counts.currentPod === 1 ? 'puff' : 'puffs'}`;

  renderDailyRing(state, counts.today);
  const seven = getDailySeries(state, 7);
  const thirty = getDailySeries(state, 30);
  const chartSignature = JSON.stringify([seven, thirty]);
  const animateCharts = previousChartSignature !== null && previousChartSignature !== chartSignature;
  previousChartSignature = chartSignature;
  $('sevenDayTotal').textContent = seven.reduce((sum, item) => sum + item.total, 0).toLocaleString();
  $('thirtyDayTotal').textContent = thirty.reduce((sum, item) => sum + item.total, 0).toLocaleString();
  renderBarChart($('chart7'), seven, { animate: animateCharts });
  renderBarChart($('chart30'), thirty, { compact: true, animate: animateCharts });
  renderPeakHours(state);
  renderEvents(state);
  renderPodHistory(state);

  const spend = getSpendSummary(state);
  $('weeklySpend').textContent = formatRupees(spend.weeklyPaise);
  $('monthlySpend').textContent = formatRupees(spend.monthlyPaise);
  renderBudget(state, spend);
  $('dailyLimitInput').value = state.settings.dailyLimit ?? '';
  syncLimitPresets(state.settings.dailyLimit ?? 0);
  $('hapticsEnabledInput').checked = state.settings.hapticsEnabled !== false;
  $('defaultCostInput').value = state.settings.defaultPodCostPaise === null ? '' : (state.settings.defaultPodCostPaise / 100).toFixed(2);
  $('monthlyBudgetInput').value = state.settings.monthlyBudgetPaise == null ? '' : (state.settings.monthlyBudgetPaise / 100).toFixed(2);
  $('backupReminder').hidden = false;
  renderBackupReminder(state);
  $('importWelcome').hidden = state.meta.importFingerprints.length > 0 || state.events.length > 0 || state.legacy.lifetimePuffs > 0;
}

export function fillPodCost(state) {
  $('podCostInput').value = state.settings.defaultPodCostPaise === null ? '' : (state.settings.defaultPodCostPaise / 100).toFixed(2);
}

export function openEditEntry(event) {
  $('editEventId').value = event.id;
  $('editTimestampInput').value = datetimeLocalValue(event.timestamp);
}
