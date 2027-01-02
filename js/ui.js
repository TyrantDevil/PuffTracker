import {
  getCounts, getActivePod, getHourlyCounts, formatHourShort, getTriggerBreakdown,
  getLastEvent, formatElapsed, formatLastPuffLabel, formatRupees, formatRupeesInput,
  getSpendSummary, sumSpend, getYearlySpendSummary, getMonthExpenses, getMoneyJarSummary,
  getSavedJarSummary, FULL_MONTH_NAMES, formatMonthYear, formatEventDateTime, formatClockTime, formatShortDate, formatFriendlyDayLabel,
  formatFriendlyDateTime, formatEventSectionHeader, formatRelativeBackupTime, datetimeLocalValue,
  getPodHistoryRows, getPodHistorySummary, getPodLevelSummary, getPodUndoInfo, formatPodHeadline,
  buildDailyTotalsMap, sliceGroupsByRecentDays, formatBytes
} from './statistics.js';
import { renderBarChart, readBars, reshapeBars, renderMonthlySpendChart, renderHorizontalSeriesChart, renderHourlyChart, renderHeatmapChart, renderPeakHoursClock } from './charts.js';
import { KEPT_COPIES, getStorageUse, localDateKey, readSeen, saveSeen } from './database.js';
import {
  getQuitPlanProgress, getEffectiveDailyLimit,
  countDaysOverLimit, formatPeriodDeltaCopy, getHeatmapSeries,
  getHourlyBreakdown, getNicotineEstimate, formatNicotineCardCopy, getStreaksAndBadges, getMorningStreak,
  getRingSmokeState, buildStoryCards
} from './features.js';
import { enhanceHapticControls, syncHapticOverlays } from './haptics.js';
import {
  animateNumber, prefersReducedMotion, launchSmokeBurst, sweepRingArc, sweepBars, sweepHorizontalBars,
  wobbleJar, animateCoinDrop, animateCoinsExitBurst, launchCoinRain,
  animateNewRows, launchConfetti, spinUndoGlyph, animateToastPop, runToastCountdown, flipText, moveLiquid,
  launchBubbles, growFromLeft, growClockBars, popHeatmap, revealOnScroll, captureRowTops, animateRowInsert,
  slideRowOut, popBadge, whenOnScreen, showMilestone, showStreak, flyTo, floatLabel, hop, lightTile,
  glideTo, captureRows, animateRowRemoval, raiseBars, slideStory,
  riseChart, riseRows, unfoldList, cardArrives, cardLeaves, turnLabel, turnPage,
  moveStorage, fillRing, glidePreset, SCREEN_SLIDE_MS, rollDigits, emptyJar
} from './animations.js';
import { groupPuffs } from './grouping.js';
import { getBudgetPeriod, getYearPeriod, getTrendPeriod, getHeatmapPeriod, getEntriesPeriod, getDayPeriod, getStoryChoice, daysBetween, monthsSince } from './periods.js';

export const $ = id => document.getElementById(id);
const SVG_NS = 'http://www.w3.org/2000/svg';
const RING_STATES = ['is-unset', 'is-under', 'is-near', 'is-reached', 'is-over'];
const HEATMAP_WEEKS = 15;
const RING_RADIUS = 100;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const PUFF_EMOJIS = [
  '💨', '☁️', '🫧', '✨', '⚡', '🔥',
  '🌊', '💫', '🌀', '🍃', '❄️', '🌙',
  '⭐', '💎', '🔮', '🪄', '🦋', '🎈',
  '🎯', '🧊', '🌬️', '🌈', '☄️', '🌟'
];
const UNDO_EMOJIS = ['💪', '🙌', '🌟', '👏', '🌱', '🎯', '✨', '🥳', '🙏'];
const EXPENSE_GLYPHS = {
  'Pod purchase': '📦',
  'E-liquid': '💧',
  'Device': '🔋',
  'Accessories': '✦',
  'Other': '🧾'
};

let trendMode = '7d';
let emojiBag = [];
let lastPoppedEmoji = null;
let undoEmojiBag = [];
let lastUndoEmoji = null;
let previousTrendSignature = null;
let previousTrendTotal = null;
let previousYearSignature = null;
let previousNumbers = null;
let previousRingOffset = null;
let previousLeft = null;
let previousGroupCounts = null;
let previousTopEventIds = new Set();
let previousPodRowIds = null;
let previousPodLevel = null;
let cancelReveals = () => {};
let previousExpenseIds = null;
const shownAmounts = new Map();
let shownStorage = [0, 0, 0];
let previousBackupAt = null;
// How many steps back each part of the app is looking. 0 is the present, and every screen opens there.
let swiped = false; // the page was already turned by hand, so it isn't animated again
const past = { budget: 0, year: 0, trend: 0, heat: 0, patterns: 0, entries: 0, day: 0, story: null };
let storyKind = null;
let shownStory = null;
let turning = 0;
let reshaping = false; // the bars move to their new range by themselves
let allEventsDayLimit = 7;
let cachedDailyTotalsMap = null;
let renderedState = null;
let showAllPods = false;
const seen = readSeen();
const queuedBadges = new Set();
let jars = null;
let jarsDrawn = false;
let jarsAwaited = false;
let badgeList = [];
let stopTileWaits = [];
let momentsReady = false;
let ringMoment = null;
let momentAwaited = false;
let momentTimer = 0;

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

// What a list shows while there is nothing in it: a soft puff that drifts, and what will come here.
function emptyState(title, text) {
  const node = element('div', 'empty-state');
  const puff = element('span', 'empty-puff');
  puff.setAttribute('aria-hidden', 'true');
  puff.append(element('i'), element('i'), element('i'));
  node.append(puff, element('strong', '', title), element('span', '', text));
  return node;
}

const noExpenses = when => emptyState(`Nothing spent ${when}`, 'Expenses and pod costs will show up here.');

const TOAST_MS = 2800;
export const UNDO_TOAST_MS = 8000;
let undoToastOpen = false;
let heldToast = null;

function hideToast() {
  const node = $('toast');
  node.classList.remove('visible');
  window.clearTimeout(toast.timer);
  undoToastOpen = false;
  // After this tap has finished, so its haptic still plays.
  const button = node.querySelector('[data-pod-undo]');
  if (button) window.setTimeout(() => { button.disabled = true; }, 0);
}

// `onUndo` adds an Undo button (or one that says `undoLabel`) and keeps the message up for 8 seconds. Routine messages wait their
// turn meanwhile; errors, a new undo message and `replaceUndo` (the result of an undo) go straight through.
export function toast(message, isError = false, { onUndo = null, undoLabel = 'Undo', replaceUndo = false } = {}) {
  if (undoToastOpen && !isError && !onUndo && !replaceUndo) {
    heldToast = message;
    return;
  }
  const node = $('toast');
  // Nothing outside an open window can be tapped, so a message with a button has to be inside it.
  (onUndo && [...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(node);
  undoToastOpen = Boolean(onUndo);
  heldToast = null;
  node.classList.toggle('error', isError);
  node.classList.toggle('has-undo', undoToastOpen);
  if (onUndo) {
    const button = element('button', 'pod-undo-button', undoLabel);
    button.type = 'button';
    button.dataset.podUndo = '';
    let used = false;
    button.addEventListener('click', () => {
      if (used) return;
      used = true;
      hideToast();
      onUndo();
    });
    const line = element('span', 'toast-undo-line');
    line.setAttribute('aria-hidden', 'true');
    node.replaceChildren(element('span', 'toast-text', message), button, line);
    enhanceHapticControls(node);
    animateToastPop(node);
    runToastCountdown(line, UNDO_TOAST_MS);
  } else {
    node.textContent = message;
  }
  node.classList.add('visible');
  window.clearTimeout(toast.timer);
  toast.timer = window.setTimeout(() => {
    const next = heldToast;
    hideToast();
    if (next) toast(next);
  }, onUndo ? UNDO_TOAST_MS : TOAST_MS);
}

export function syncLimitPresets(value) {
  const normalized = value === '' || value === null || value === undefined ? '0' : String(Number(value));
  selectPreset(document.querySelector('.preset-chips'), chip => chip.dataset.limitPreset === normalized);
}

export function syncBudgetPresets(value) {
  selectPreset(document.querySelector('.budget-chips'), chip => chip.dataset.budgetPreset === String(value));
}

function selectPreset(host, matches) {
  const chips = [...host.querySelectorAll('.preset-chip')];
  const from = chips.find(chip => chip.classList.contains('is-selected'));
  const to = chips.find(matches);
  chips.forEach(chip => {
    chip.classList.toggle('is-selected', chip === to);
    chip.setAttribute('aria-pressed', String(chip === to));
  });
  if (to && to !== from) glidePreset(host, from, to);
}

function nextDistinctEmoji() {
  if (!emojiBag.length) {
    emojiBag = PUFF_EMOJIS.slice();
    for (let i = emojiBag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [emojiBag[i], emojiBag[j]] = [emojiBag[j], emojiBag[i]];
    }
    if (emojiBag[emojiBag.length - 1] === lastPoppedEmoji && emojiBag.length > 1) {
      [emojiBag[0], emojiBag[emojiBag.length - 1]] = [emojiBag[emojiBag.length - 1], emojiBag[0]];
    }
  }
  const picked = emojiBag.pop();
  lastPoppedEmoji = picked;
  return picked;
}

export function announceSr(message) {
  const node = $('srStatus');
  if (!node) return;
  node.textContent = '';
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => { node.textContent = message; });
  } else {
    node.textContent = message;
  }
}

function nextUndoEmoji() {
  if (!undoEmojiBag.length) {
    undoEmojiBag = UNDO_EMOJIS.slice();
    for (let i = undoEmojiBag.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [undoEmojiBag[i], undoEmojiBag[j]] = [undoEmojiBag[j], undoEmojiBag[i]];
    }
    if (undoEmojiBag[undoEmojiBag.length - 1] === lastUndoEmoji && undoEmojiBag.length > 1) {
      [undoEmojiBag[0], undoEmojiBag[undoEmojiBag.length - 1]] = [undoEmojiBag[undoEmojiBag.length - 1], undoEmojiBag[0]];
    }
  }
  const picked = undoEmojiBag.pop();
  lastUndoEmoji = picked;
  return picked;
}

export function popUndoRingEmoji() {
  return popUndoEmoji($('ringEmojiStage'));
}

function popUndoEmoji(stage) {
  if (!stage) return null;
  const emoji = nextUndoEmoji();
  const node = element('span', 'ring-emoji-pop', emoji);
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const drift = reduced ? 0 : Math.round((Math.random() - 0.5) * 44);
  node.style.setProperty('--emoji-drift', `${drift}px`);
  stage.append(node);
  while (stage.children.length > 8) stage.firstElementChild?.remove();
  window.setTimeout(() => node.remove(), 980);
  return emoji;
}

// Bottle effects for a replaced or undone pod. The level, count and pill follow the data in renderApp.
export function playPodChange({ undo = false } = {}) {
  if ($('screenHistory').hidden) return;
  wobbleJar($('podBottleSvg'));
  launchBubbles($('podBottleContents'), Number($('podBottleSurface').getAttribute('cy')));
  if (undo) popUndoEmoji($('podEmojiStage'));
}

// Slides the highlight of a row of buttons under one of them.
export function highlightButton(pill, button) {
  glideTo(pill, [...pill.parentElement.children].findIndex(child => child.contains(button)));
}

// Updates a ‹ › control. Its label is also the way back to the present.
function setStepper(name, { back, max, label }) {
  const stepper = document.querySelector(`[data-stepper="${name}"]`);
  const button = stepper.querySelector('.stepper-label');
  stepper.classList.toggle('is-past', back > 0);
  stepper.querySelector('[data-step="1"]').disabled = back >= max;
  stepper.querySelector('[data-step="-1"]').disabled = back === 0;
  button.disabled = back === 0;
  turnLabel(button, label, turning);
}

const turnTo = (page, draw) => (swiped ? draw() : turnPage(page, turning, draw));

// What a swipe shows beside a chart or list: the same thing, `step` further back, drawn on its own.
export function drawBeside(name, step) {
  const state = renderedState;
  const page = element('div');
  const today = new Date();
  const back = past[name] + step;
  if (name === 'budget') {
    const period = getBudgetPeriod(state, back);
    const rows = getMonthExpenses(state, localDateKey(period.end).slice(0, 7));
    if (rows.length) page.append(...rows.map(buildExpenseRow));
    else page.append(noExpenses(`in ${period.label}`));
  } else if (name === 'year') {
    renderMonthlySpendChart(page, getYearlySpendSummary(state, getYearPeriod(state, back).end, today).monthlyTotals);
  } else if (name === 'heat') {
    const { limit } = getEffectiveDailyLimit(state);
    const { end } = getHeatmapPeriod(state, back, HEATMAP_WEEKS, today);
    renderHeatmapChart(page, null, getHeatmapSeries(state, { weeks: HEATMAP_WEEKS, now: end, today, dailyTotalsMap: cachedDailyTotalsMap, limit }));
  } else {
    drawTrendChart(page, getTrendPeriod(state, trendMode, back, today, cachedDailyTotalsMap), getEffectiveDailyLimit(state).limit);
  }
  return page;
}

// Each part that can look back, and how it is drawn again.
const TURNS = {
  budget: () => turnTo($('monthlyExpenseList'), () => {
    previousExpenseIds = null; // another month's rows are not new or removed ones
    renderBudget(renderedState, getSpendSummary(renderedState), formatMonthYear());
  }),
  year: () => turnTo($('chartYearSpend'), () => renderYearlySpend(renderedState)),
  trend: () => turnTo($('chart7'), () => renderTrends(renderedState, Boolean(turning))),
  heat: () => {
    renderHeatmap(renderedState);
    if (turning && !swiped) popHeatmap($('heatmapGrid').querySelectorAll('.heatmap-cell'), HEATMAP_WEEKS);
  },
  patterns: () => {
    renderPeakHours(renderedState);
    if (!turning) return;
    growClockBars($('peakHours').querySelectorAll('line'));
    growFromLeft($('triggersList').querySelectorAll('.trigger-bar-fill'));
  },
  entries: () => turnPage($('allEventsList'), turning, () => renderAllEventsModal(renderedState, { resetDays: true })),
  day: () => {
    drawDay();
    playDayDetailIntro();
  },
  story: () => renderStoryTeaser(renderedState)
};

// `step` is 1 for further back, -1 for the way forward and 0 for the present.
export function stepPast(name, step, { bySwipe = false } = {}) {
  const from = past[name] ?? shownStory.back;
  past[name] = step === 0 ? 0 : Math.max(0, from + step);
  if (past[name] === from) return;
  if (name !== 'entries' && name !== 'day') {
    cancelReveals(); // what you asked for shows at once, without waiting for a scroll
    cancelReveals = () => {};
  }
  turning = past[name] > from ? -1 : 1;
  swiped = bySwipe;
  TURNS[name]();
  turning = 0;
  swiped = false;
  enhanceHapticControls(document);
}

// A screen always opens on the present, so an old month is never mistaken for this one.
let presentTimer = 0;
let turnedParts = [];

// Also called before the next screen opens, so what you turn there is never turned back.
export function returnToPresent() {
  window.clearTimeout(presentTimer);
  const turned = turnedParts;
  turnedParts = [];
  if (!presentTimer) return;
  presentTimer = 0;
  for (const name of turned) {
    past[name] = 0;
    TURNS[name]();
  }
  if (storyKind || past.story !== null) {
    storyKind = null;
    past.story = null;
    renderStoryTeaser(renderedState);
  }
}

// Month or Year on the story card. Each starts at the one that fits the date.
export function setStoryKind(kind) {
  if (kind === shownStory.kind) return;
  storyKind = kind;
  past.story = null;
  turning = 1;
  renderStoryTeaser(renderedState);
  turning = 0;
}

// What the Play button plays.
export const getShownStory = () => shownStory;

// Turns the budget to the month of an expense that was just added, so you see it arrive.
export function showBudgetMonth(dateKey) {
  const back = monthsSince(dateKey, new Date());
  if (back === past.budget) return;
  past.budget = back;
  previousExpenseIds = null;
}

// Once per fresh start, as the launch screen leaves.
export function playOpening() {
  const { today } = previousNumbers;
  if (today > 0 && !$('screenToday').hidden) fillRing({ ring: $('dailyRingProgress'), smoke: $('ringSmokeFill'), count: $('todayCount'), value: today });
}

// Runs once each time a screen opens, never on a refresh.
// A screen that was swiped in has been in view already, so only what is further down still moves.
export function playScreenIntro(screenId, { bySwipe = false } = {}) {
  cancelReveals();
  cancelReveals = () => {};
  turnedParts = Object.keys(TURNS).filter(name => past[name] && !['entries', 'day', 'story'].includes(name)); // windows start afresh as they open
  presentTimer = window.setTimeout(returnToPresent, SCREEN_SLIDE_MS); // the screen that leaves is still in view
  if (screenId === 'history') {
    if (!bySwipe) growFromLeft($('podHistoryList').querySelectorAll('.history-bar-fill'));
    shownStorage = [0, 0, 0];
    cancelReveals = whenOnScreen($('storageCard'), measureStorage, 0.5);
  } else if (screenId === 'spend') {
    cancelReveals = revealOnScroll(new Map([[$('chartYearSpend'), sweepHorizontalBars]]), 0.6);
  } else if (screenId === 'trends') {
    if (!bySwipe) {
      riseChart($('chart7'));
      popHeatmap($('heatmapGrid').querySelectorAll('.heatmap-cell'), HEATMAP_WEEKS);
    }
    cancelReveals = revealOnScroll(new Map([
      [$('peakHours'), node => growClockBars(node.querySelectorAll('line'))],
      [$('triggersList'), node => growFromLeft(node.querySelectorAll('.trigger-bar-fill'))]
    ]));
  }
}

// Measures what the app keeps on the device and moves the card there. It reads every recovery copy,
// so it only runs when the card is on screen, and after a clean-up.
export async function measureStorage() {
  try {
    const use = await getStorageUse();
    const from = shownStorage;
    const to = [use.dataBytes, use.copyBytes, use.appBytes];
    const sum = sizes => sizes.reduce((all, size) => all + size, 0);
    shownStorage = to;
    moveStorage([...$('storageBar').children], from, to);
    ['storageData', 'storageCopies', 'storageApp'].forEach((id, index) => animateNumber($(id), from[index], to[index], formatBytes, { duration: 900 }));
    animateNumber($('storageTotal'), sum(from), sum(to), formatBytes, { duration: 1000 });
    const puffs = getCounts(renderedState, cachedDailyTotalsMap).lifetime;
    $('storagePuffs').textContent = `${puffs.toLocaleString()} ${puffs === 1 ? 'puff' : 'puffs'}`;
    const copies = `${use.copies} ${use.copies === 1 ? 'copy' : 'copies'}`;
    flipText($('storageCopyCount'), copies, sum(from) > 0);
    $('cleanStorageButton').disabled = use.copies <= KEPT_COPIES;
  } catch (error) {
    console.warn('Storage could not be measured:', error);
  }
}

function remember(changes) {
  Object.assign(seen, changes);
  saveSeen(seen);
}

/* Moments in the Today ring. Each plays once, when the ring is on screen and no window covers it. */

function startMoment(moment, steps) {
  ringMoment = { close: moment.close, timers: steps.map(([ms, run]) => window.setTimeout(run, ms)) };
}

function finishMoment() {
  ringMoment.close();
  ringMoment = null;
  window.setTimeout(playMoments, 500);
}

function playStreak({ streak, savedPaise }, today) {
  const spendTab = document.querySelector('[data-nav-target="spend"]');
  const spendIcon = spendTab.querySelector('.nav-emoji');
  const amount = formatRupees(savedPaise);
  remember({ streakDay: today });
  announceSr(`${streak} day streak${savedPaise > 0 ? `, ${amount} saved` : ''}`);
  const moment = showStreak($('dailyRingWrap'), streak - 1, streak);
  startMoment(moment, savedPaise > 0 ? [
    [2700, () => flyTo(moment.icon, spendIcon, '🪙')],
    [3390, () => {
      hop(spendIcon);
      floatLabel(spendTab, `+${amount}`);
    }],
    [4490, finishMoment]
  ] : [[3000, finishMoment]]);
}

function playMilestone(earned) {
  const latest = earned.at(-1);
  const note = earned.length === 1 ? 'New milestone' : `${earned.length} new milestones`;
  const trendsIcon = document.querySelector('[data-nav-target="trends"] .nav-emoji');
  remember({ badges: [] });
  announceSr(`${note}: ${earned.map(badge => badge.title).join(', ')}`);
  const moment = showMilestone($('dailyRingWrap'), { icon: latest.icon, title: latest.title, note });
  startMoment(moment, [
    [330, () => launchConfetti(moment.icon)],
    [2500, () => {
      flyTo(moment.icon, trendsIcon);
      finishMoment();
    }],
    [3130, () => hop(trendsIcon)]
  ]);
}

// The morning streak comes first, once a day, and then any new milestone.
function nextMoment() {
  const today = localDateKey();
  const morning = seen.streakDay === today ? null : getMorningStreak(renderedState, new Date(), cachedDailyTotalsMap);
  if (morning) return () => playStreak(morning, today);
  const earned = badgeList.filter(badge => seen.badges.includes(badge.id));
  return earned.length ? () => playMilestone(earned) : null;
}

// Safe to call often: it does nothing unless a moment is due.
export function playMoments() {
  if (!momentsReady || ringMoment || momentAwaited || prefersReducedMotion() || !nextMoment()) return;
  const ring = $('dailyRingWrap');
  momentAwaited = true;
  whenOnScreen(ring, () => {
    // Let the screen settle, then check that the ring is still there.
    momentTimer = window.setTimeout(() => {
      momentTimer = 0;
      whenOnScreen(ring, () => {
        momentAwaited = false;
        if (momentsReady && !document.querySelector('dialog[open]') && !ring.classList.contains('is-shrunk')) nextMoment()?.();
      });
    }, 800);
  });
}

// Moments are held back while the app is in the background, and until its first sync after opening.
export function holdMoments() {
  momentsReady = false;
  endMoment();
}

export function releaseMoments() {
  momentsReady = true;
  playMoments();
}

// A tap comes first: the numbers return at once, and whatever is still due waits for a quieter time.
export function endMoment() {
  if (momentTimer) {
    window.clearTimeout(momentTimer);
    momentTimer = 0;
    momentAwaited = false;
  }
  if (!ringMoment) return;
  ringMoment.timers.forEach(timer => window.clearTimeout(timer));
  ringMoment.close();
  ringMoment = null;
}

export function popRingEmoji() {
  const stage = $('ringEmojiStage');
  if (!stage) return null;
  const emoji = nextDistinctEmoji();
  const node = element('span', 'ring-emoji-pop', emoji);
  const drift = Math.round((Math.random() - 0.5) * 44);
  node.style.setProperty('--emoji-drift', `${drift}px`);
  stage.append(node);
  while (stage.children.length > 8) stage.firstElementChild?.remove();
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
  flashActionFeedback.timer = window.setTimeout(() => { node.textContent = ''; }, 2400);
}

function renderPeakHours(wholeState) {
  const period = getEntriesPeriod(wholeState, past.patterns);
  past.patterns = period.back;
  setStepper('patterns', period);
  const state = { ...wholeState, events: period.events };
  const clockContainer = $('peakHours');
  if (clockContainer) {
    renderPeakHoursClock(clockContainer, getHourlyCounts(state), formatHourShort);
  }
  const triggersContainer = $('triggersList');
  if (triggersContainer) {
    triggersContainer.replaceChildren();
    const breakdown = getTriggerBreakdown(state, 4);
    if (!breakdown.items.length) {
      triggersContainer.append(element('p', 'muted-copy', period.back ? 'No tagged puffs this month' : 'Tag a puff to see your triggers'));
      return;
    }
    for (const item of breakdown.items) {
      const rowWrap = element('div', 'trigger-item');
      const head = element('div', 'trigger-row');
      head.append(element('strong', '', item.mood));
      head.append(element('span', 'rounded-num', `${item.percent}%`));
      const track = element('div', 'trigger-bar-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = element('span', 'trigger-bar-fill');
      fill.style.width = `${Math.max(8, item.percent)}%`;
      track.append(fill);
      rowWrap.append(head, track);
      triggersContainer.append(rowWrap);
    }
  }
}

function buildEventRow(group) {
  const timeText = formatClockTime(group.oldestTimestamp);
  const countText = `${group.count} ${group.count === 1 ? 'puff' : 'puffs'}`;
  const when = `${formatFriendlyDayLabel(group.localDate)}, ${timeText}`;
  const podLabel = `Pod ${group.podNumber ?? '—'}`;
  const btn = element('button', `event-row-btn${group.isGroup ? ' event-row-group' : ''} list-row-btn`);
  btn.type = 'button';
  btn.dataset.eventId = group.id;
  if (group.isGroup) {
    const serializedIds = JSON.stringify(group.eventIds);
    btn.dataset.eventGroupIds = serializedIds;
    btn.dataset.editGroup = serializedIds;
    btn.setAttribute('aria-label', `Edit group: ${[countText, when, podLabel, ...group.moods].join(', ')}`);
  } else {
    btn.dataset.editEvent = group.id;
    btn.setAttribute('aria-label', `Edit puff entry: ${[when, countText, podLabel, ...group.moods, ...group.notes].join(', ')}`);
  }

  const main = element('span', 'event-row-main');
  main.append(element('span', 'event-row-time rounded-num', timeText));
  main.append(element('span', `${group.isGroup ? 'event-count-badge' : 'event-count-single'} rounded-num`, countText));
  const right = element('span', 'event-row-right');
  if (group.moods.length) right.append(element('span', 'event-tag-pill', group.moods[0]));
  const chev = element('span', 'row-chevron', '›');
  chev.setAttribute('aria-hidden', 'true');
  right.append(chev);
  btn.append(main, right);
  return btn;
}

const rowKey = node => node.dataset.eventId ?? node.dataset.expenseId ?? node.dataset.day ?? node.className;

// Redraws a list. If one row was removed, it slides out. More than one is a restored backup, which simply redraws.
function redrawRows(list, animate, rowExists, draw) {
  const gone = animate && !prefersReducedMotion() ? [...list.querySelectorAll('.list-row-btn:not(.row-ghost)')].filter(row => !rowExists(row)) : [];
  const before = gone.length === 1 ? captureRows(list, rowKey) : null;
  list.replaceChildren();
  draw();
  if (before) animateRowRemoval(list, before, rowKey);
}

// Tells whether a puff row still has any of its puffs.
function puffRowTest(state) {
  const ids = new Set(state.events.map(event => event.id));
  return row => (row.dataset.eventGroupIds ? JSON.parse(row.dataset.eventGroupIds) : [row.dataset.eventId]).some(id => ids.has(id));
}

function appendGroupedByDay(container, groups, dailyMap) {
  let currentDay = null;
  for (const group of groups) {
    const dayKey = group.localDate ?? '';
    if (dayKey !== currentDay) {
      currentDay = dayKey;
      const dayTotal = dailyMap?.get(dayKey) ?? groups.filter(g => g.localDate === dayKey).reduce((s, g) => s + g.count, 0);
      const header = element('div', 'event-day-header');
      header.dataset.day = dayKey;
      header.append(element('strong', '', formatEventSectionHeader(dayKey)));
      header.append(element('span', 'rounded-num', `${dayTotal.toLocaleString()} ${dayTotal === 1 ? 'puff' : 'puffs'}`));
      container.append(header);
    }
    container.append(buildEventRow(group));
  }
}

export function renderAllEventsModal(state, { resetDays = false, preserveScroll = true } = {}) {
  const allContainer = $('allEventsList');
  if (!allContainer) return;
  if (resetDays) allEventsDayLimit = 7;
  const period = getEntriesPeriod(state, past.entries, new Date(), 'All entries');
  past.entries = period.back;
  setStepper('entries', period);
  const groups = groupPuffs(period.events, state.pods);
  const dailyMap = cachedDailyTotalsMap instanceof Map ? cachedDailyTotalsMap : buildDailyTotalsMap(state);
  $('allEventsTitle').textContent = `${period.back ? 'Puff entries' : 'All puff entries'} (${groups.length.toLocaleString()})`;
  const prevScroll = preserveScroll && !resetDays ? allContainer.scrollTop : 0;
  redrawRows(allContainer, preserveScroll && !resetDays, puffRowTest(state), () => {
    if (!groups.length) {
      allContainer.append(period.back ? emptyState(`No puffs in ${period.label}`, 'Only puffs with a time are listed here.') : emptyState('Nothing here yet', 'Your puffs will show up here as you record them.'));
      return;
    }
    const sliced = sliceGroupsByRecentDays(groups, allEventsDayLimit);
    appendGroupedByDay(allContainer, sliced.visibleGroups, dailyMap);
    if (sliced.hasMore) {
      const moreBtn = element('button', 'show-more-button', 'Show more');
      moreBtn.type = 'button';
      moreBtn.id = 'allEventsShowMoreButton';
      moreBtn.addEventListener('click', () => {
        allEventsDayLimit += 14;
        const shown = allContainer.children.length - 1; // all but the button
        renderAllEventsModal(state, { resetDays: false, preserveScroll: true });
        enhanceHapticControls(allContainer);
        riseRows([...allContainer.children].slice(shown));
      });
      const wrap = element('div', 'history-show-more-wrap');
      wrap.append(moreBtn);
      allContainer.append(wrap);
    }
    enhanceHapticControls(allContainer);
    allContainer.scrollTop = prevScroll;
  });
}

export function clearAllEventsModal() {
  past.entries = 0;
  const allContainer = $('allEventsList');
  if (allContainer) allContainer.replaceChildren();
}

function renderEvents(state) {
  const groups = groupPuffs(state.events, state.pods);
  const latestThree = groups.slice(0, 3);
  const dailyMap = cachedDailyTotalsMap instanceof Map ? cachedDailyTotalsMap : buildDailyTotalsMap(state);
  const container = $('eventsList');
  const animate = previousGroupCounts !== null && !$('screenHistory').hidden;
  // A group is named after its first puff, so deleting that puff renames the row without making it new.
  const newIds = new Set(animate
    ? latestThree.filter(group => !previousGroupCounts.has(group.id) && !group.eventIds.some(id => previousTopEventIds.has(id))).map(group => group.id)
    : []);
  const previousTops = newIds.size ? captureRowTops(container, 'data-event-id') : null;
  $('entryCountLabel').textContent = `${groups.length.toLocaleString()} ${groups.length === 1 ? 'entry' : 'entries'}`;
  redrawRows(container, animate && !newIds.size, puffRowTest(state), () => {
    if (latestThree.length) appendGroupedByDay(container, latestThree, dailyMap);
    else container.append(emptyState('Nothing here yet', 'Your puffs will show up here as you record them.'));
  });
  if (newIds.size) animateRowInsert(container, 'data-event-id', newIds, previousTops);
  if (animate) {
    const badgeRows = container.querySelectorAll('[data-event-id]:not(.row-ghost)');
    latestThree.forEach((group, index) => {
      if (group.count > (previousGroupCounts.get(group.id) ?? group.count)) popBadge(badgeRows[index].querySelector('.event-count-badge'));
    });
  }
  previousGroupCounts = new Map(groups.map(group => [group.id, group.count]));
  previousTopEventIds = new Set(latestThree.flatMap(group => group.eventIds));

  const allDialog = $('allEventsDialog');
  if (allDialog?.open) {
    renderAllEventsModal(state, { resetDays: false, preserveScroll: true });
  } else {
    clearAllEventsModal();
  }
  const legacyCount = state.legacy.lifetimePuffs > 0 || Object.keys(state.legacy.dailyTotals).length > 0 || state.legacy.podHistory.length > 0;
  $('legacyNote').hidden = !legacyCount;
}

function podRowId(record) {
  return record.kind === 'pod' ? record.podId : `legacy-${record.legacyIndex}`;
}

function renderPodHistory(state) {
  const container = $('podHistoryList');
  const rows = getPodHistoryRows(state);
  const rowIds = new Set(rows.map(podRowId));
  const animate = previousPodRowIds !== null && !$('screenHistory').hidden;
  const newIds = new Set(animate ? [...rowIds].filter(id => !previousPodRowIds.has(id)) : []);
  const goneIds = animate ? [...previousPodRowIds].filter(id => !rowIds.has(id)) : [];
  previousPodRowIds = rowIds;
  const previousTops = newIds.size ? captureRowTops(container, 'data-pod-row') : null;
  const previousRows = [...container.querySelectorAll('[data-pod-row]')];
  // One pod gone means it was undone. More than that is a restored backup, which simply redraws.
  const leavingIndex = goneIds.length === 1 ? previousRows.findIndex(row => row.dataset.podRow === goneIds[0]) : -1;
  const leavingRow = previousRows[leavingIndex];
  const leavingHeight = leavingRow?.offsetHeight ?? 0;

  container.replaceChildren();
  fillPodHistory(container, state, rows);
  if (newIds.size) animateRowInsert(container, 'data-pod-row', newIds, previousTops);
  if (leavingRow) {
    const nextRow = container.querySelectorAll('[data-pod-row]')[leavingIndex] ?? container.querySelector('.empty-state, .history-show-more-wrap');
    slideRowOut(container, leavingRow, leavingHeight, nextRow);
  }
}

function fillPodHistory(container, state, rows) {
  const summary = getPodHistorySummary(rows);
  const avgLabel = $('podHistoryAvgLabel');
  if (avgLabel) {
    avgLabel.textContent = summary.averagePuffs !== null
      ? `Average ${summary.averagePuffs.toLocaleString()} puffs`
      : 'No pods yet';
  }
  if (!rows.length) {
    container.append(emptyState('No finished pods yet', 'Each pod you replace will be listed here.'));
    return;
  }
  const visible = showAllPods ? rows : rows.slice(0, 5);
  const maxPuffs = Math.max(1, summary.maxPuffs || 1);
  for (const record of visible) {
    const btn = element('button', 'history-row-btn list-row-btn');
    btn.type = 'button';
    btn.dataset.podRow = podRowId(record);
    if (record.kind === 'pod') btn.dataset.editPod = record.podId;
    else btn.dataset.editLegacyPod = String(record.legacyIndex);
    const countLabel = record.numericPuffs !== null ? record.numericPuffs.toLocaleString() : '—';
    btn.setAttribute('aria-label', `Edit ${record.title}: ${record.compactDetail}, ${record.numericPuffs !== null ? `${record.numericPuffs} puffs` : 'imported record'}`);

    const main = element('span', 'history-main');
    main.append(element('strong', '', record.title));
    main.append(element('span', '', record.compactDetail));

    const track = element('span', 'history-bar-track');
    track.setAttribute('aria-hidden', 'true');
    const fill = element('span', 'history-bar-fill');
    const pct = record.numericPuffs !== null && record.numericPuffs > 0
      ? Math.max(6, Math.round((record.numericPuffs / maxPuffs) * 100))
      : 0;
    fill.style.width = `${pct}%`;
    track.append(fill);

    const right = element('span', 'history-right');
    right.append(element('span', 'history-count-text rounded-num', countLabel));
    const chev = element('span', 'row-chevron', '›');
    chev.setAttribute('aria-hidden', 'true');
    right.append(chev);

    btn.append(main, track, right);
    container.append(btn);
  }
  if (rows.length > 5) {
    const wrap = element('div', 'history-show-more-wrap');
    const toggle = element('button', 'show-more-button', showAllPods ? 'Show fewer' : `Show all ${rows.length} pods`);
    toggle.type = 'button';
    toggle.id = 'podHistoryShowMoreBtn';
    toggle.addEventListener('click', () => {
      showAllPods = !showAllPods;
      unfoldList(container, 'data-pod-row', '.history-show-more-wrap', () => {
        renderPodHistory(state);
        enhanceHapticControls(container);
      });
    });
    wrap.append(toggle);
    container.append(wrap);
  }
}

// Organic 28-slot stacked coin layout inside the glass jar body (no flat liquid).
const COIN_SLOTS = Array.from({ length: 28 }, (_, index) => {
  const cols = 4;
  const row = Math.floor(index / cols);
  const col = index % cols;
  const stagger = row % 2 === 1 ? 6 : -2;
  const jitterX = ((index * 7) % 5) - 2;
  const cx = Math.max(33, Math.min(87, 36 + col * 16 + stagger + jitterX));
  const cy = 113 - row * 11.2;
  return { cx, cy };
});

function createBeveledCoin(slot, index, variant) {
  const g = svgEl('g', { class: 'jar-coin-3d', 'data-coin-index': index });
  const faceFill = variant === 'mint' ? 'url(#coinMintFace)' : 'url(#coinGoldFace)';
  const edgeClass = variant === 'mint' ? 'coin-edge-mint' : 'coin-edge-gold';
  const innerClass = variant === 'mint' ? 'coin-inner-mint' : 'coin-inner-gold';
  g.append(
    svgEl('ellipse', { cx: slot.cx, cy: slot.cy + 3.4, rx: 11.2, ry: 4.8, class: edgeClass }),
    svgEl('ellipse', { cx: slot.cx, cy: slot.cy, rx: 11.2, ry: 4.8, fill: faceFill, class: 'coin-face' }),
    svgEl('ellipse', { cx: slot.cx, cy: slot.cy - 0.3, rx: 7.4, ry: 2.9, class: innerClass }),
    svgEl('ellipse', { cx: slot.cx - 3.6, cy: slot.cy - 1.4, rx: 2.8, ry: 1.0, class: 'coin-shine' })
  );
  return g;
}

const JARS = {
  money: { svg: 'moneyJarSvg', coins: 'moneyJarCoins', total: 'moneyJarTotal', pill: 'moneyJarCount', caption: 'moneyJarCaption', variant: 'gold' },
  saved: { svg: 'savedJarSvg', coins: 'savedJarCoins', total: 'savedJarTotal', pill: 'savedJarDays', caption: 'savedJarCaption', variant: 'mint' }
};

function describeMoneyJar(money, month) {
  // Money jar shows REMAINING budget: ₹10,000 budget - ₹8,000 spent = ₹2,000 (20% full).
  const jar = { paise: money.hasBudget ? money.remainingPaise : money.totalPaise, coins: money.targetCoinCount, month };
  if (!money.hasBudget) {
    return { ...jar, pill: 'No budget', caption: `${money.expenseCount} ${money.expenseCount === 1 ? 'expense' : 'expenses'} · set budget to fill`, over: false };
  }
  if (money.overflowing) {
    return { ...jar, pill: 'Empty 🔥', caption: `Over ${formatRupees(money.budgetPaise)} budget by ${formatRupees(Math.abs(money.remainingPaise))}`, over: true };
  }
  return { ...jar, pill: `${money.remainingPercent}% left`, caption: `${formatRupees(money.totalPaise)} spent of ${formatRupees(money.budgetPaise)}`, over: false };
}

function describeSavedJar(saved) {
  if (!saved.configured) return { paise: 0, coins: 0, pill: 'Not set', caption: 'Set usual puffs & pod cost' };
  return {
    paise: saved.totalSavedPaise,
    coins: saved.totalSavedPaise > 0 ? Math.min(28, Math.max(1, Math.round((saved.totalSavedPaise / 100000) * 28))) : 0,
    pill: `${saved.finishedDaysCount} ${saved.finishedDaysCount === 1 ? 'day' : 'days'}`,
    caption: `${saved.totalSavedPuffs.toLocaleString()} puffs saved`
  };
}

// Draws a jar. With `from`, coins drop in or leave and the total counts from that amount.
function drawJar(name, jar, from = null) {
  const ids = JARS[name];
  const svg = $(ids.svg);
  const group = $(ids.coins);
  const change = from ? jar.coins - from.coins : 0;
  // A change worth less than one coin still moves one, so it never goes unnoticed.
  const nudge = from && change === 0 ? Math.sign(jar.paise - from.paise) : 0;
  const dropping = Math.min(jar.coins, Math.max(change, nudge, 0));
  const leaving = Math.min(from?.coins ?? 0, Math.max(-change, -nudge, 0));
  group.replaceChildren();
  for (let i = 0; i < jar.coins; i += 1) {
    const coin = createBeveledCoin(COIN_SLOTS[i], i, ids.variant);
    group.append(coin);
    const order = i - (jar.coins - dropping);
    if (order >= 0) animateCoinDrop(coin, order * Math.min(3, 11 / dropping));
  }
  if (dropping) wobbleJar(svg, 330); // as the first coin lands
  if (leaving) {
    wobbleJar(svg);
    animateCoinsExitBurst(svg, leaving, ids.variant);
  }
  animateNumber($(ids.total), from?.paise ?? jar.paise, jar.paise, formatRupees, { duration: 900 });
  flipText($(ids.pill), jar.pill, from !== null);
  $(ids.caption).textContent = jar.caption;
  if (name !== 'money') return;
  $('moneyJarCard').classList.toggle('is-overflowing', jar.over);
  if (jar.month) flipText($('moneyJarMonthLabel'), jar.month, from !== null);
}

const jarIsBehind = name => JSON.stringify(seen.jars[name]) !== JSON.stringify(jars[name]);

function moveJar(name) {
  if (!jarIsBehind(name)) return false;
  const from = seen.jars[name];
  remember({ jars: { ...seen.jars, [name]: jars[name] } });
  if (name === 'money' && from.month && from.month !== jars.money.month) startMonth(from);
  else drawJar(name, jars[name], from);
  return true;
}

// The first look at Spend in a new month: last month's coins leave, and the jar fills with the new budget.
function startMonth(from) {
  const wait = emptyJar($('moneyJarCoins').children, $('moneyJarTotal'), from.paise, formatRupees);
  if (!wait) {
    drawJar('money', jars.money);
    return;
  }
  jarsAwaited = true;
  window.setTimeout(() => {
    drawJar('money', jars.money, { ...from, paise: 0, coins: 0 });
    remember({ jars: { ...seen.jars, money: jars.money } });
    jarsAwaited = false;
    window.setTimeout(catchUpJars, 1700);
  }, wait);
}

// The jars keep the last amounts you saw. Once they are on screen, they move to the current ones:
// first the Money jar, then the Saved jar.
export function catchUpJars({ rain = false } = {}) {
  if (!jars || jarsAwaited || !(jarIsBehind('money') || jarIsBehind('saved'))) return;
  if (prefersReducedMotion()) {
    moveJar('money');
    moveJar('saved');
    return;
  }
  const opening = $('screenSpend').hidden;
  jarsAwaited = true;
  whenOnScreen($('moneyJarCard'), () => window.setTimeout(() => {
    jarsAwaited = false;
    if ($('screenSpend').hidden) {
      catchUpJars();
      return;
    }
    if (document.querySelector('dialog[open]')) return; // closing it calls this again
    const savedBefore = seen.jars.saved.paise;
    if (moveJar('money')) window.setTimeout(() => catchUpJars({ rain }), 1700);
    else if (moveJar('saved') && rain && jars.saved.paise > savedBefore + 500) launchCoinRain($('savedJarSvg'));
  }, opening ? 650 : 0), 0.5);
}

function renderJars(state, monthLabel) {
  const saved = getSavedJarSummary(state, new Date(), cachedDailyTotalsMap);
  jars = { money: describeMoneyJar(getMoneyJarSummary(state), monthLabel), saved: describeSavedJar(saved) };
  if (!seen.jars) remember({ jars });
  if (!jarsDrawn) {
    jarsDrawn = true;
    $('moneyJarMonthLabel').textContent = monthLabel; // the jar may still show the month before
    drawJar('money', seen.jars.money);
    drawJar('saved', seen.jars.saved);
  }
  catchUpJars({ rain: !$('screenSpend').hidden });

  $('configureSavedJarButton').hidden = saved.configured;
  $('savedTeaserCaption').textContent = saved.configured
    ? `${saved.totalSavedPuffs.toLocaleString()} puffs saved on finished days`
    : 'Set usual puffs & pod cost to track savings';
  animateNumber($('savedTeaserAmount'), previousNumbers?.savedJarPaise ?? saved.totalSavedPaise, saved.totalSavedPaise, formatRupees);
  return saved.totalSavedPaise;
}

function buildExpenseRow(item) {
  const btn = element('button', 'expense-row-btn list-row-btn');
  btn.type = 'button';
  btn.dataset.expenseId = item.id;
  btn.dataset.editExpense = item.id;
  btn.dataset.expenseKind = item.isPodPurchase ? 'pod' : 'manual';
  const labelTarget = item.isPodPurchase
    ? `${item.note || 'Pod'} cost of ${formatRupees(item.amountPaise)}`
    : `${item.category} expense of ${formatRupees(item.amountPaise)}`;
  btn.setAttribute('aria-label', `Edit ${labelTarget}`);

  const badge = element('span', 'expense-badge', EXPENSE_GLYPHS[item.category] ?? '🧾');
  badge.setAttribute('aria-hidden', 'true');
  const main = element('span', 'expense-main');
  main.append(element('strong', '', item.category));
  main.append(element('span', '', item.note ? `${formatShortDate(item.localDate)}, ${item.note}` : formatShortDate(item.localDate)));
  const right = element('span', 'expense-right');
  right.append(element('strong', 'expense-amount rounded-num', formatRupees(item.amountPaise)));
  const chev = element('span', 'row-chevron', '›');
  chev.setAttribute('aria-hidden', 'true');
  right.append(chev);
  btn.append(badge, main, right);
  return btn;
}

// Counts an amount from the last one shown, while Spend is open. Null shows `empty` instead.
function showAmount(id, value, format, empty = '') {
  const from = shownAmounts.get(id);
  if (from === value) return; // it may still be counting to it
  shownAmounts.set(id, value);
  if (value === null) animateNumber($(id), 0, 0, () => empty);
  else animateNumber($(id), $('screenSpend').hidden ? value : (from ?? value), value, format, { duration: 700 });
}

const formatSignedRupees = paise => (paise < 0 ? `-${formatRupees(-paise)}` : formatRupees(paise));

// `current` is this month, for the alerts. The panel shows it too, or the past month you turned to.
function renderBudget(state, current, monthLabel) {
  const period = getBudgetPeriod(state, past.budget);
  past.budget = period.back;
  const isPast = period.back > 0;
  const spend = isPast ? getSpendSummary(state, period.end) : current;
  const budget = spend.monthlyBudgetPaise;
  const percent = spend.budgetPercent;
  const cappedPercent = percent === null ? 0 : Math.min(100, percent);
  const label = isPast ? period.label : monthLabel;
  const monthName = label.split(' ')[0];
  setStepper('budget', { ...period, label });
  $('budgetKicker').textContent = isPast ? `Spent in ${monthName}` : 'Spent this month';
  $('monthlyBudgetName').textContent = isPast ? 'Current budget' : 'Monthly budget';
  $('monthlyRemainingName').textContent = isPast ? 'Left over' : 'Remaining';
  $('monthForecastIcon').textContent = isPast ? '🗓️ ' : '🔮 ';
  $('monthForecastName').textContent = isPast ? 'Month before' : 'Month forecast';
  $('expenseListName').textContent = isPast ? `${monthName} expenses` : "This month's expenses";
  showAmount('monthlyExpenseTotal', spend.monthlyPaise, formatRupees);
  showAmount('monthlyBudgetTotal', budget, formatRupees, 'Not set');
  showAmount('monthlyBudgetRemaining', budget === null ? null : (spend.overBudget ? -spend.overBudgetPaise : spend.remainingPaise), formatSignedRupees, '—');
  showAmount('costPerDayValue', spend.costPerDayPaise, formatRupees);
  const before = localDateKey(period.monthBefore).slice(0, 7);
  const beforePaise = period.hasMonthBefore ? sumSpend(state, `${before}-01`, `${before}-31`) : null;
  showAmount('monthForecastValue', isPast ? beforePaise : spend.forecastPaise, formatRupees, '—');
  $('monthlyBudgetCaption').textContent = isPast ? (budget === null ? label : `${label}, compared with your current budget`) : budget === null
    ? 'Tap Set budget so your Money jar and alerts work.'
    : (spend.overBudget
      ? `${formatRupees(spend.monthlyPaise)} spent · ${formatRupees(spend.overBudgetPaise)} over budget`
      : `${formatRupees(spend.monthlyPaise)} spent of ${formatRupees(budget)} this month`);
  showAmount('budgetMeterPercent', percent, value => `${Math.round(value)}%`, '—');
  const circumference = 2 * Math.PI * 42;
  const meterEl = $('budgetMeterProgress');
  meterEl.setAttribute('stroke-dasharray', String(circumference));
  meterEl.setAttribute('stroke-dashoffset', String(circumference * (1 - cappedPercent / 100)));
  meterEl.classList.toggle('is-over', percent !== null && percent >= 100);
  meterEl.classList.toggle('is-near', percent !== null && percent >= 80 && percent < 100);
  $('monthlyBudgetProgressFill').style.width = `${cappedPercent}%`;
  $('monthlyBudgetProgress').setAttribute('aria-valuenow', String(cappedPercent));
  $('monthlyBudgetProgress').classList.toggle('over-budget', percent !== null && percent >= 100);

  // In-app 50% / 80% / 100% alert banner.
  const alertBanner = $('budgetAlertBanner');
  let newlyTriggeredLevels = [];
  const used = current.budgetPercent;
  if (current.monthlyBudgetPaise && used !== null && used >= 50) {
    const activeThreshold = used >= 100 ? 100 : (used >= 80 ? 80 : 50);
    alertBanner.classList.toggle('is-danger', activeThreshold >= 100);
    $('budgetAlertTitle').textContent = activeThreshold >= 100
      ? 'Monthly budget reached!'
      : `${activeThreshold}% of monthly budget used`;
    $('budgetAlertText').textContent = activeThreshold >= 100
      ? `You've spent ${formatRupees(current.monthlyPaise)} of ${formatRupees(current.monthlyBudgetPaise)} (${used}%). Forecast: ${formatRupees(current.forecastPaise)}.`
      : `Forecast by month-end: ${formatRupees(current.forecastPaise)} (${formatRupees(current.costPerDayPaise)}/day).`;
    showCard(alertBanner, true);
    const alertedSameMonth = state.meta?.budgetAlertedMonth === current.monthKey;
    const prevLevels = new Set(alertedSameMonth ? (state.meta?.budgetAlertedLevels ?? []) : []);
    for (const lv of [50, 80, 100]) {
      if (used >= lv && !prevLevels.has(lv)) newlyTriggeredLevels.push(lv);
    }
  } else {
    showCard(alertBanner, false);
  }

  const rows = getMonthExpenses(state, spend.monthKey);
  const rowIds = new Set(rows.map(item => item.id));
  const container = $('monthlyExpenseList');
  $('expenseCountLabel').textContent = `${rows.length} ${rows.length === 1 ? 'record' : 'records'}`;
  redrawRows(container, previousExpenseIds !== null && !$('screenSpend').hidden, row => rowIds.has(row.dataset.expenseId), () => {
    if (rows.length) container.append(...rows.map(buildExpenseRow));
    else container.append(noExpenses(isPast ? `in ${label}` : 'yet this month'));
  });
  animateNewRows(container, previousExpenseIds, 'data-expense-id');
  previousExpenseIds = rowIds;
  return newlyTriggeredLevels;
}

export function renderMonthExpensesModal(state, monthKey) {
  const monthIdx = Number(monthKey.slice(5, 7)) - 1;
  const monthName = FULL_MONTH_NAMES[monthIdx] ?? monthKey;
  const rows = getMonthExpenses(state, monthKey);
  const totalPaise = rows.reduce((sum, item) => sum + (item.amountPaise || 0), 0);
  $('monthExpensesTitle').textContent = `${monthName} ${monthKey.slice(0, 4)}`;
  $('monthExpensesSummary').textContent = `${rows.length} ${rows.length === 1 ? 'record' : 'records'} · Total ${formatRupees(totalPaise)}`;
  const rowIds = new Set(rows.map(item => item.id));
  const container = $('monthExpensesList');
  redrawRows(container, $('monthExpensesDialog').open, row => rowIds.has(row.dataset.expenseId), () => {
    if (rows.length) container.append(...rows.map(buildExpenseRow));
    else container.append(noExpenses(`in ${monthName}`));
  });
  enhanceHapticControls(container);
}

function renderYearlySpend(state) {
  const period = getYearPeriod(state, past.year);
  past.year = period.back;
  const yearly = getYearlySpendSummary(state, period.end, new Date());
  setStepper('year', period);
  $('yearlyKicker').textContent = period.back ? 'Full year' : 'Year to date';
  turnLabel($('yearlySpendTitle'), `${yearly.year} Spending`, turning);
  showAmount('yearlySpendTotal', yearly.totalPaise, formatRupees);
  $('yearlyAvgLabel').textContent = yearly.elapsedMonths > 0
    ? `Average (${yearly.elapsedMonths} ${yearly.elapsedMonths === 1 ? 'month' : 'months'})`
    : 'Monthly average';
  showAmount('yearlyMonthlyAvg', yearly.monthlyAveragePaise, formatRupees);
  const sig = JSON.stringify(yearly.monthlyTotals);
  const changed = !swiped && previousYearSignature !== null && previousYearSignature !== sig;
  previousYearSignature = sig;
  renderMonthlySpendChart($('chartYearSpend'), yearly.monthlyTotals, { animate: changed });
  if (changed) sweepHorizontalBars($('chartYearSpend'));
}

function renderStoryTeaser(state) {
  const choice = getStoryChoice(state, storyKind, past.story);
  const period = choice.story;
  const cards = buildStoryCards(state, new Date(), cachedDailyTotalsMap, period);
  shownStory = { kind: choice.kind, back: choice.back, title: period.title, cards };
  if (past.story !== null) past.story = choice.back;
  setStepper('story', choice);
  document.querySelectorAll('[data-story-kind]').forEach(button => {
    const active = button.dataset.storyKind === choice.kind;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
    if (active) highlightButton($('storyKindGlide'), button);
  });
  const titleEl = $('storyCardTitle');
  const subEl = $('storyCardSubtitle');
  const playBtn = $('playStoryButton');
  if (!titleEl || !subEl || !playBtn) return;
  turnLabel(titleEl, period.title, turning);
  if (!cards.length) {
    subEl.textContent = choice.max ? `Nothing recorded in ${period.label}` : 'Log a few days to unlock your story';
    playBtn.disabled = true;
    return;
  }
  const countLabel = cards.length === 1 ? 'one quick card' : `${cards.length} quick cards`;
  subEl.textContent = period.kind === 'year'
    ? `Your year in ${countLabel}`
    : `Your month in ${countLabel}`;
  playBtn.disabled = false;
}

export function renderStorySlide(periodTitle, cards, index, direction = 0) {
  const bar = $('storyProgressBar');
  const body = $('storyCardBody');
  const headerTitle = $('storyHeaderTitle');
  const hint = $('storyTapHint');
  if (!bar || !body || !cards.length) return;
  const safeIndex = Math.max(0, Math.min(cards.length - 1, index));
  const card = cards[safeIndex];
  const reduced = prefersReducedMotion();
  if (headerTitle) headerTitle.textContent = periodTitle;
  if (hint) {
    hint.textContent = reduced
      ? 'Tap right for next · tap left for back'
      : 'Tap right for next · hold to pause';
  }

  bar.replaceChildren();
  for (let i = 0; i < cards.length; i += 1) {
    const seg = element('span', 'story-seg');
    if (i < safeIndex || (i === safeIndex && reduced)) seg.classList.add('is-done');
    else if (i === safeIndex) seg.classList.add('is-active');
    seg.append(element('span', 'story-seg-fill'));
    bar.append(seg);
  }

  slideStory(body, direction, () => drawStoryCard(body, card, reduced));
}

function drawStoryCard(body, card, reduced) {
  body.replaceChildren();
  body.append(element('span', 'story-kicker', card.kicker));
  const headlineEl = element('h2', 'story-headline rounded-num', card.headline);
  body.append(headlineEl);
  if (card.animateTarget && !reduced) {
    const { to, format, suffix } = card.animateTarget;
    animateNumber(headlineEl, 0, to, v => (
      format === 'rupees' ? formatRupees(v) : `${Math.round(v).toLocaleString()}${suffix || ''}`
    ), { duration: 540 });
  }
  if (card.subline) body.append(element('p', 'story-subline', card.subline));
  if (card.body) body.append(element('p', 'story-copy', card.body));

  if (Array.isArray(card.bars) && card.bars.length > 0) {
    const maxVal = Math.max(1, ...card.bars.map(item => item.value));
    const barsWrap = element('div', 'story-bars');
    barsWrap.setAttribute('aria-hidden', 'true');
    const gap = Math.min(70, 480 / card.bars.length);
    for (const [index, item] of card.bars.entries()) {
      const col = element('div', 'story-bar-col');
      const track = element('div', 'story-bar-track');
      const fill = element('span', 'story-bar');
      fill.style.height = `${Math.max(10, Math.round((item.value / maxVal) * 100))}%`;
      fill.style.animationDelay = `${Math.round(340 + index * gap)}ms`; // once the card has arrived
      track.append(fill);
      col.append(track, element('span', 'story-bar-label', item.label));
      barsWrap.append(col);
    }
    body.append(barsWrap);
  }

  if (Array.isArray(card.stats) && card.stats.length > 0) {
    const statsWrap = element('div', 'story-stats');
    for (const stat of card.stats) {
      const pill = element('div', 'story-stat-pill');
      pill.append(element('span', '', stat.label), element('strong', 'rounded-num', stat.value));
      statsWrap.append(pill);
    }
    body.append(statsWrap);
  }
}

export function setTrendMode(mode, state) {
  const before = past.trend || mode === trendMode || mode === '1y' ? null : readBars($('chart7'));
  trendMode = ['7d', '30d', '60d', '90d', '1y'].includes(mode) ? mode : '7d';
  past.trend = 0;
  document.querySelectorAll('[data-compare-mode]').forEach(btn => {
    const active = btn.dataset.compareMode === trendMode;
    btn.classList.toggle('is-active', active);
    if (active) highlightButton($('rangeGlide'), btn);
  });
  if (state) {
    reshaping = Boolean(before);
    renderTrends(state, true);
    reshaping = false;
    if (before) reshapeBars($('chart7'), before);
    enhanceHapticControls($('screenTrends'));
  }
}

// Draws the main chart of one period. Returns the limit it shows, if any.
function drawTrendChart(container, { comparison, back }, limit) {
  if (comparison.mode === '1y') {
    renderHorizontalSeriesChart(container, comparison.currentSeries);
    return null;
  }
  const isDaily = comparison.granularity === 'daily';
  const chartLimit = isDaily && limit !== null && limit > 0 ? limit : null;
  renderBarChart(container, comparison.currentSeries, {
    compact: comparison.mode === '30d',
    animate: false,
    interactive: isDaily,
    limit: chartLimit,
    weekdayLabels: comparison.mode === '7d',
    endsToday: back === 0,
    daysPerBar: isDaily ? 1 : 7
  });
  return chartLimit;
}

function renderTrends(state, forceAnimate = false) {
  const period = getTrendPeriod(state, trendMode, past.trend, new Date(), cachedDailyTotalsMap);
  past.trend = period.back;
  const isPast = period.back > 0;
  const comp = period.comparison;
  setStepper('trend', period);
  const { limit } = getEffectiveDailyLimit(state);
  const titles = {
    '7d': ['puffs in the last 7 days', 'Daily', 'Tap a bar for its hours. Hold and slide to read each day.'],
    '30d': ['puffs in the last 30 days', 'Daily', 'Tap a bar for its hours. Hold and slide to read each day.'],
    '60d': ['puffs in the last 60 days', 'Weekly', 'Each bar is 7 days, labelled by its first day'],
    '90d': ['puffs in the last 90 days', 'Weekly', 'Each bar is 7 days, labelled by its first day'],
    '1y': ['puffs in the last 12 months', 'Monthly', 'Full calendar months']
  };
  const [chartTitle, granLabel, hint] = titles[comp.mode] ?? titles['7d'];
  $('trendChartTitle').textContent = !isPast ? chartTitle : (comp.mode === '1y' ? `puffs in ${period.label}` : chartTitle.replace('the last', 'these'));
  $('trendChartHint').textContent = hint;
  $('trendGranularityBadge').textContent = granLabel;

  const deltaCopy = formatPeriodDeltaCopy(comp, period.before);
  const badge = $('comparisonDeltaBadge');
  badge.classList.remove('is-down', 'is-up');
  badge.textContent = deltaCopy.text;
  if (deltaCopy.tone === 'down') badge.classList.add('is-down');
  else if (deltaCopy.tone === 'up') badge.classList.add('is-up');

  const totalFrom = $('screenTrends').hidden ? comp.currentTotal : (previousTrendTotal ?? comp.currentTotal);
  animateNumber($('sevenDayTotal'), totalFrom, comp.currentTotal, v => Math.round(v).toLocaleString(), { duration: 520 });
  previousTrendTotal = comp.currentTotal;
  const sig = JSON.stringify([comp.mode, comp.currentSeries, limit]);
  const changed = !swiped && !reshaping && (forceAnimate || (previousTrendSignature !== null && previousTrendSignature !== sig));
  previousTrendSignature = sig;
  const chartContainer = $('chart7');
  const hasNoData = comp.currentSeries.some(item => item.hasData === false);
  if ($('chartNoDataNote')) $('chartNoDataNote').hidden = !hasNoData;
  const overNote = $('trendOverLimitNote');
  const chartLimit = drawTrendChart(chartContainer, period, limit);
  if (comp.mode === '1y') {
    if (overNote) overNote.hidden = true;
    if (changed) sweepHorizontalBars(chartContainer);
  } else {
    if (overNote) {
      if (chartLimit !== null) {
        const overCount = countDaysOverLimit(comp.currentSeries, chartLimit);
        const scope = isPast ? 'in these days' : (comp.mode === '7d' ? 'this week' : 'in the last 30 days');
        const limitName = isPast ? 'current limit' : 'limit';
        overNote.replaceChildren();
        const dot = element('span', `trend-over-dot${overCount === 0 ? ' is-clear' : ''}`);
        dot.setAttribute('aria-hidden', 'true');
        const text = overCount === 0
          ? `No days over your ${limitName} ${scope}`
          : `${overCount} ${overCount === 1 ? 'day' : 'days'} over your ${limitName} ${scope}`;
        overNote.append(dot, element('span', '', text));
        overNote.hidden = false;
      } else {
        overNote.hidden = true;
      }
    }
    if (changed) sweepBars(chartContainer);
  }
}

function renderHeatmap(state) {
  const today = new Date();
  const { limit } = getEffectiveDailyLimit(state);
  const period = getHeatmapPeriod(state, past.heat, HEATMAP_WEEKS, today);
  past.heat = period.back;
  setStepper('heat', period);
  const heatmap = getHeatmapSeries(state, { weeks: HEATMAP_WEEKS, now: period.end, today, dailyTotalsMap: cachedDailyTotalsMap, limit });
  renderHeatmapChart($('heatmapGrid'), $('heatmapLegend'), heatmap);
  $('heatmapMeta').textContent = !heatmap.hasLimit ? 'Daily puffs' : `${period.back ? 'Current limit' : 'Limit'} ${heatmap.limit}`;
}

// Turns the day breakdown to one day. From there, the arrows go a day at a time.
export function showDay(dateKey) {
  past.day = Math.max(0, daysBetween(dateKey, localDateKey()));
  drawDay();
}

export const getShownDay = () => getDayPeriod(renderedState, past.day).date;

function drawDay() {
  const period = getDayPeriod(renderedState, past.day);
  past.day = period.back;
  setStepper('day', period);
  turnLabel($('dayDetailTitle'), formatFriendlyDayLabel(period.date), turning);
  renderDayDetail(renderedState, period.date);
}

function renderDayDetail(state, dateKey) {
  const info = getHourlyBreakdown(state, dateKey);
  $('dayDetailSummary').textContent = `${info.totalCount.toLocaleString()} ${info.totalCount === 1 ? 'puff' : 'puffs'} total (${info.eventCount} timestamped${info.legacyCount ? `, ${info.legacyCount} legacy aggregate` : ''}).`;
  renderHourlyChart($('dayHourlyChart'), info.hours);
  $('dayLegacyNote').hidden = info.legacyCount === 0;
}

// Newly earned badges wait for their moment on Today and to light up on Trends, but only once each.
function queueBadges(newIds, unlockedIds) {
  const reduced = prefersReducedMotion();
  const fresh = newIds.filter(id => !queuedBadges.has(id));
  fresh.forEach(id => queuedBadges.add(id));
  const queue = waiting => (reduced ? [] : [...new Set([...waiting, ...fresh])].filter(id => unlockedIds.includes(id)));
  remember({ badges: queue(seen.badges), tiles: queue(seen.tiles) });
}

const badgeCountText = () => `${badgeList.filter(badge => badge.unlocked && !seen.tiles.includes(badge.id)).length} / ${badgeList.length}`;

// A tile you have not seen since earning it is drawn locked, and lights up once it is on screen.
function lightTileWhenSeen(id, tile, delay) {
  stopTileWaits.push(whenOnScreen(tile, () => window.setTimeout(() => {
    if (!tile.isConnected || !seen.tiles.includes(id)) return;
    if ($('screenTrends').hidden) {
      lightTileWhenSeen(id, tile, delay);
      return;
    }
    // Seen here before its moment on Today: this is the celebration, once for all the new badges.
    const isNews = seen.badges.includes(id);
    if (isNews) launchConfetti(tile);
    remember({ badges: isNews ? [] : seen.badges, tiles: seen.tiles.filter(item => item !== id) });
    lightTile(tile);
    flipText($('badgeCountLabel'), badgeCountText());
  }, delay)));
}

export function playDayDetailIntro() {
  raiseBars($('dayHourlyChart').querySelectorAll('.chart-bar'));
}

function renderStreaksAndBadges(state) {
  const data = getStreaksAndBadges(state, new Date(), cachedDailyTotalsMap);
  const previouslyUnlocked = new Set(state.meta?.unlockedBadges ?? []);
  const newlyUnlocked = data.unlockedIds.filter(id => !previouslyUnlocked.has(id));
  badgeList = data.badges;
  queueBadges(newlyUnlocked, data.unlockedIds);
  $('currentStreakValue').textContent = `${data.currentStreak}d`;
  $('bestStreakValue').textContent = `${data.bestStreak}d`;
  $('badgeCountLabel').textContent = badgeCountText();
  const grid = $('badgesGrid');
  grid.replaceChildren();
  stopTileWaits.forEach(stop => stop());
  stopTileWaits = [];
  for (const badge of data.badges) {
    const waiting = seen.tiles.includes(badge.id);
    const tile = element('div', `badge-tile${badge.unlocked && !waiting ? ' is-unlocked' : ''}`);
    const icon = element('span', 'badge-icon', badge.icon);
    icon.setAttribute('aria-hidden', 'true');
    tile.append(icon, element('strong', '', badge.title), element('span', 'badge-desc', badge.desc));
    grid.append(tile);
    if (waiting) lightTileWhenSeen(badge.id, tile, 350 + stopTileWaits.length * 180);
  }
  return newlyUnlocked;
}

// Shows or hides a card. It eases in or out only if its screen is open and has been drawn before.
export function showCard(card, visible) {
  if (card.hidden !== visible) return;
  if (previousNumbers === null || !card.parentElement.offsetHeight) card.hidden = !visible;
  else if (visible) cardArrives(card);
  else cardLeaves(card);
}

function renderQuitPlan(state) {
  const plan = getQuitPlanProgress(state);
  const card = $('quitPlanCard');
  const quickLabel = $('quitPlanQuickLabel');
  if (!plan.configured) {
    showCard(card, false);
    quickLabel.textContent = 'Step-down plan';
    return;
  }
  quickLabel.textContent = plan.paused ? 'Plan paused' : `Plan: ${plan.todayTarget}/day`;
  $('quitPlanTitle').textContent = plan.reachedQuitDate
    ? 'Quit date reached 🎉'
    : `Target today: ${plan.todayTarget.toLocaleString()} puffs`;
  const pill = $('quitPlanStatusPill');
  pill.textContent = plan.paused ? 'Paused' : `${plan.daysLeft}d left`;
  pill.classList.toggle('is-paused', plan.paused);
  $('quitPlanProgressFill').style.width = `${Math.max(4, plan.percentElapsed)}%`;
  $('quitPlanCaption').textContent = `${formatShortDate(plan.startDate)} (${plan.startDailyPuffs}/d) → ${formatShortDate(plan.quitDate)} (0/d)`;
  $('pauseQuitPlanButton').textContent = plan.paused ? 'Resume' : 'Pause';
  showCard(card, true);
}

function renderNicotineCard(state, todayCount) {
  const estimate = getNicotineEstimate(state, todayCount);
  const card = $('nicotineGuessCard');
  if (!estimate) { showCard(card, false); return; }
  const copy = formatNicotineCardCopy(estimate);
  $('nicotineTodayValue').textContent = copy.value;
  $('nicotineMetaText').textContent = copy.detail;
  showCard(card, true);
}

function renderBackupReminder(state) {
  const reminder = $('backupReminder');
  const last = state.meta.lastBackupAt ? new Date(state.meta.lastBackupAt) : null;
  const stale = !last || (Date.now() - last.getTime()) > 7 * 24 * 60 * 60 * 1000;
  if (stale) {
    $('backupReminderText').textContent = !last
      ? 'Export a first backup to keep a copy outside this device.'
      : `Your last backup was ${formatShortDate(last)}. Export a fresh copy.`;
  }
  showCard(reminder, stale);
  // Flips for a new backup, and not each time "Just now" grows older.
  const isNew = previousNumbers !== null && previousBackupAt !== state.meta.lastBackupAt && !$('screenHistory').hidden;
  previousBackupAt = state.meta.lastBackupAt;
  flipText($('lastBackupLabel'), last ? formatRelativeBackupTime(last) : 'Not backed up yet', isNew);
}

function updateRingSmoke(todayCount, limit) {
  const layer = $('ringSmokeLayer');
  const fill = $('ringSmokeFill');
  if (!layer || !fill) return;
  const smoke = getRingSmokeState(todayCount, limit);
  layer.classList.remove('is-none', 'is-mint', 'is-gold', 'is-coral');
  layer.classList.add(`is-${smoke.tone}`);
  fill.style.transform = `translateY(${((1 - smoke.ratio) * 100).toFixed(2)}%)`;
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
  updateRingSmoke(todayCount, limit);
  $('miniCount').textContent = todayCount.toLocaleString();
  $('miniOf').textContent = limit === null ? (todayCount === 1 ? 'puff today' : 'puffs today') : `of ${limit.toLocaleString()} puffs`;
  const mini = $('miniHeader');
  mini.classList.remove(...RING_STATES);

  if (limit === null) {
    wrap.classList.add('is-unset');
    $('miniRing').setAttribute('stroke-dashoffset', '100');
    $('miniLeft').textContent = '';
    chip.classList.add('is-unset');
    chip.hidden = true;
    $('limitCaption').hidden = true;
    $('limitCaption').textContent = '';
    if (previousRingOffset !== null && previousRingOffset !== RING_CIRCUMFERENCE) {
      sweepRingArc(progress, previousRingOffset, RING_CIRCUMFERENCE);
    } else {
      progress.setAttribute('stroke-dashoffset', String(RING_CIRCUMFERENCE));
    }
    previousRingOffset = RING_CIRCUMFERENCE;
    progress.setAttribute('stroke', 'url(#ringGradUnset)');
    $('ringEyebrow').textContent = 'Puffs today';
    $('ringSubLabel').textContent = todayCount === 1 ? 'puff recorded' : 'puffs recorded';
    $('ringPercent').textContent = 'Set daily limit';
    $('limitChipText').textContent = 'Set limit';
    rollDigits($('heroRemainingValue'), '—', '—', false);
    previousLeft = null;
    $('heroLimitValue').textContent = 'Off';
    $('heroPercentValue').textContent = '—';
    svg.setAttribute('aria-label', `${todayCount} ${todayCount === 1 ? 'puff' : 'puffs'} recorded today. No daily limit set.`);
    return;
  }

  chip.hidden = false;
  $('limitCaption').hidden = false;

  const ratio = limit === 0 ? (todayCount > 0 ? 1 : 0) : Math.min(1, Math.max(0, todayCount / limit));
  const percent = limit === 0 ? (todayCount > 0 ? 100 : 0) : Math.round((todayCount / limit) * 100);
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
    badgeText = limit === 0 ? 'Zero target' : 'Limit reached';
    caption = limit === 0 ? 'Target is 0 puffs today.' : `Daily limit of ${limit.toLocaleString()} reached.`;
  } else if (ratio >= 0.75) {
    stateClass = 'is-near';
    gradient = 'url(#ringGradNear)';
    caption = `Approaching your limit — ${remaining.toLocaleString()} ${remaining === 1 ? 'puff' : 'puffs'} left.`;
  }

  wrap.classList.add(stateClass);
  chip.classList.add(stateClass);
  mini.classList.add(stateClass);
  $('miniRing').setAttribute('stroke-dashoffset', String(100 * (1 - ratio)));
  $('miniLeft').textContent = badgeText;
  const nextOffset = RING_CIRCUMFERENCE * (1 - ratio);
  if (previousRingOffset !== null && previousRingOffset !== nextOffset) {
    sweepRingArc(progress, previousRingOffset, nextOffset);
  } else {
    progress.setAttribute('stroke-dashoffset', String(nextOffset));
  }
  previousRingOffset = nextOffset;
  progress.setAttribute('stroke', gradient);
  $('ringEyebrow').textContent = source === 'plan' ? 'Plan target' : 'Daily limit';
  $('ringSubLabel').textContent = `of ${limit.toLocaleString()} puffs`;
  $('ringPercent').textContent = badgeText;
  $('limitChipText').textContent = source === 'plan' ? `Plan: ${limit.toLocaleString()}` : `Limit: ${limit.toLocaleString()}`;
  const left = over > 0 ? `+${over.toLocaleString()}` : remaining.toLocaleString();
  rollDigits($('heroRemainingValue'), previousLeft?.text ?? left, left, Math.abs(limit - todayCount) > Math.abs(previousLeft?.value ?? 0));
  previousLeft = { text: left, value: limit - todayCount };
  $('heroLimitValue').textContent = limit.toLocaleString();
  $('heroPercentValue').textContent = `${percent}%`;
  $('limitCaption').textContent = caption;
  svg.setAttribute('aria-label', `${todayCount} of ${limit} puffs today (${percent}%). ${badgeText}.`);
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
  $('soundEnabledInput').checked = state.settings.soundEnabled !== false;
  $('playOnSilentInput').checked = Boolean(state.settings.playOnSilent);
  $('defaultCostInput').value = formatRupeesInput(state.settings.defaultPodCostPaise);
  $('usualDailyPuffsInput').value = state.settings.usualDailyPuffs ?? '';
  $('puffsPerPodInput').value = state.settings.puffsPerPod ?? 200;
  $('podNicotineMgInput').value = state.settings.podNicotineMg ?? '';
  $('podVolumeMlInput').value = state.settings.podVolumeMl ?? 0.7;
  $('monthlyBudgetInput').value = formatRupeesInput(state.settings.monthlyBudgetPaise);
  $('syncUrlInput').value = state.settings.syncUrl ?? '';
  $('syncTokenInput').value = state.settings.syncToken ?? '';
  updateSyncStatusLabel(state);
}

export function updateSyncStatusLabel(state, overrideText = null) {
  const label = $('syncStatusText');
  if (!label) return;
  if (overrideText) {
    label.textContent = overrideText;
    return;
  }
  const hasConfig = Boolean(String(state?.settings?.syncUrl ?? '').trim() && String(state?.settings?.syncToken ?? '').trim());
  if (!hasConfig) {
    label.textContent = 'Sync disabled · local only';
    return;
  }
  if (!navigator.onLine) {
    label.textContent = 'Offline · queued to sync later';
    return;
  }
  const last = state?.meta?.lastSyncedAt;
  label.textContent = last ? `Last synced ${new Date(last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Ready · tap Sync now';
}

const rollCount = (node, from, to) => rollDigits(node, from.toLocaleString(), to.toLocaleString(), to > from);

export function renderApp(state) {
  renderedState = state;
  cachedDailyTotalsMap = buildDailyTotalsMap(state);
  const counts = getCounts(state, cachedDailyTotalsMap);
  const activePod = getActivePod(state);
  const lastEvent = getLastEvent(state);
  const todayNode = $('todayCount');
  const countChanged = previousNumbers !== null && previousNumbers.today !== counts.today;
  $('todayDate').textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const prevToday = previousNumbers?.today ?? counts.today;
  const prevLifetime = previousNumbers?.lifetime ?? counts.lifetime;
  const prevPod = previousNumbers?.currentPod ?? counts.currentPod;
  rollCount(todayNode, prevToday, counts.today);
  if (countChanged) {
    todayNode.classList.remove('is-updated');
    void todayNode.offsetWidth;
    todayNode.classList.add('is-updated');
  }
  rollCount($('lifetimeCount'), prevLifetime, counts.lifetime);
  rollCount($('currentPodCount'), prevPod, counts.currentPod);
  $('podsUsedCount').textContent = counts.podsUsed.toLocaleString();
  $('sinceLastPuff').textContent = lastEvent ? formatElapsed(lastEvent.timestamp) : '—';
  if ($('lastPuffInline')) $('lastPuffInline').textContent = lastEvent ? formatLastPuffLabel(lastEvent.timestamp) : '';
  $('lastPuffFoot').textContent = lastEvent ? formatFriendlyDateTime(lastEvent.timestamp) : 'No timestamped events yet';
  $('undoButton').disabled = state.events.length === 0;
  const historyVisible = !$('screenHistory').hidden;
  flipText($('currentPodLabel'), `Pod ${activePod?.number ?? counts.podsUsed}`, historyVisible && previousNumbers !== null);
  const podLevel = getPodLevelSummary(state, new Date(), cachedDailyTotalsMap);
  const headlineEl = $('podUsageLarge');
  const prevLeft = historyVisible ? (previousPodLevel?.left ?? podLevel.left) : podLevel.left;
  animateNumber(headlineEl, prevLeft, podLevel.left, v => formatPodHeadline(Math.round(v), podLevel.capacity), { duration: 620 });
  headlineEl.classList.toggle('is-red', podLevel.tone === 'red');
  headlineEl.classList.toggle('is-gold', podLevel.tone === 'gold');
  if ($('podBottleSub')) $('podBottleSub').textContent = podLevel.sub;
  const daysEl = $('podBottleDays');
  if (daysEl) {
    daysEl.textContent = podLevel.daysText;
    daysEl.hidden = !podLevel.daysText;
  }
  const liquid = $('podBottleLiquid');
  const surface = $('podBottleSurface');
  const bottleSvg = $('podBottleSvg');
  if (liquid && surface && bottleSvg) {
    const fillH = Math.round(podLevel.remainingRatio * 82);
    const topY = 106 - fillH;
    const gradId = podLevel.tone === 'green' ? 'url(#podLiquidGreen)' : (podLevel.tone === 'gold' ? 'url(#podLiquidGold)' : 'url(#podLiquidRed)');
    liquid.setAttribute('y', String(topY));
    liquid.setAttribute('height', String(fillH));
    liquid.setAttribute('fill', gradId);
    surface.setAttribute('cy', String(topY));
    surface.setAttribute('opacity', fillH > 4 ? '1' : '0');
    if (historyVisible && previousPodLevel) moveLiquid(liquid, surface, previousPodLevel.fillH, fillH);
    previousPodLevel = { left: podLevel.left, fillH };
    bottleSvg.classList.remove('is-green', 'is-gold', 'is-red');
    bottleSvg.classList.add(`is-${podLevel.tone}`);
  }

  renderDailyRing(state, counts.today);
  renderQuitPlan(state);
  renderNicotineCard(state, counts.today);
  renderTrends(state);
  renderHeatmap(state);
  const newlyUnlocked = renderStreaksAndBadges(state);
  renderPeakHours(state);
  renderEvents(state);
  renderPodHistory(state);

  const spend = getSpendSummary(state);
  if ($('weeklySpend')) $('weeklySpend').textContent = formatRupees(spend.weeklyPaise);
  if ($('monthlySpend')) $('monthlySpend').textContent = formatRupees(spend.monthlyPaise);
  // One shared value, so Spent & Saved and Monthly Budget always name the same month.
  const monthLabel = formatMonthYear();
  const newAlertLevels = renderBudget(state, spend, monthLabel);
  const savedJarPaise = renderJars(state, monthLabel);
  renderYearlySpend(state);
  renderStoryTeaser(state);
  renderBackupReminder(state);
  showCard($('importWelcome'), !(state.meta.importFingerprints.length > 0 || state.events.length > 0 || state.legacy.lifetimePuffs > 0));

  // From here on, a change has something to move from.
  previousNumbers = {
    today: counts.today,
    lifetime: counts.lifetime,
    currentPod: counts.currentPod,
    savedJarPaise
  };

  if (!isEditingSettings()) syncSettingsInputs(state);
  enhanceHapticControls(document);
  syncHapticOverlays(state.settings.hapticsEnabled !== false);
  return { newlyUnlocked, newAlertLevels, monthKey: spend.monthKey };
}

export function fillPodCost(state) {
  $('podCostInput').value = formatRupeesInput(state.settings.defaultPodCostPaise);
}

export function openEditEntry(event) {
  $('editGroupEventIds').value = '';
  $('editEventId').value = event.id;
  $('editDialogTitle').textContent = 'Edit entry';
  $('editGroupHint').hidden = true;
  $('editGroupHint').textContent = '';
  $('editTimestampField').hidden = false;
  $('editTimestampInput').disabled = false;
  $('editTimestampInput').required = true;
  $('editTimestampInput').value = datetimeLocalValue(event.timestamp);
  $('editMoodSelect').value = event.mood ?? '';
  $('editNoteInput').value = event.note ?? '';
  $('deleteEventButton').textContent = 'Delete entry';
}

export function openEditGroup(group) {
  $('editEventId').value = '';
  $('editGroupEventIds').value = JSON.stringify(group.eventIds);
  $('editDialogTitle').textContent = `Edit ${group.count} puffs`;
  $('editGroupHint').textContent = `Updates mood and note for all ${group.count} puffs in this group. Time edits stay on single puffs only.`;
  $('editGroupHint').hidden = false;
  $('editTimestampField').hidden = true;
  $('editTimestampInput').disabled = true;
  $('editTimestampInput').required = false;
  $('editMoodSelect').value = group.sharedMood ?? '';
  $('editNoteInput').value = group.sharedNote ?? '';
  $('deleteEventButton').textContent = `Remove ${group.count} puffs`;
}

export function openEditExpense(expense) {
  $('editExpenseKind').value = 'manual';
  $('editExpenseId').value = expense.id;
  $('expenseDialogTitle').textContent = 'Edit expense';
  $('expenseSubmitBtn').textContent = 'Update expense';
  if ($('expenseCancelBtn')) $('expenseCancelBtn').hidden = true;
  if ($('expenseDeleteBtn')) {
    $('expenseDeleteBtn').hidden = false;
    $('expenseDeleteBtn').textContent = 'Remove expense';
  }
  $('expenseCategoryField').hidden = false;
  $('expenseCategoryInput').disabled = false;
  $('expenseNoteField').hidden = false;
  $('expenseNoteInput').disabled = false;
  $('expenseFormHelp').textContent = 'Pod costs entered when you replace a pod are already included in spending and the Money jar.';
  $('expenseAmountInput').value = formatRupeesInput(expense.amountPaise);
  $('expenseCategoryInput').value = expense.category;
  $('expenseDateInput').value = expense.localDate;
  $('expenseNoteInput').value = expense.note ?? '';
}

export function openEditPodPurchase(purchase) {
  $('editExpenseKind').value = 'pod';
  $('editExpenseId').value = purchase.id;
  $('expenseDialogTitle').textContent = purchase.podNumber ? `Edit Pod ${purchase.podNumber} cost` : 'Edit pod cost';
  $('expenseSubmitBtn').textContent = 'Update cost';
  if ($('expenseCancelBtn')) $('expenseCancelBtn').hidden = true;
  if ($('expenseDeleteBtn')) {
    $('expenseDeleteBtn').hidden = false;
    $('expenseDeleteBtn').textContent = 'Remove cost';
  }
  $('expenseCategoryField').hidden = true;
  $('expenseCategoryInput').disabled = true;
  $('expenseNoteField').hidden = true;
  $('expenseNoteInput').disabled = true;
  $('expenseFormHelp').textContent = 'Updates this pod cost directly across Pod History, Money jar, and monthly spending.';
  $('expenseAmountInput').value = formatRupeesInput(purchase.amountPaise);
  $('expenseDateInput').value = purchase.localDate;
}

export function resetExpenseFormForAdd() {
  $('expenseForm').reset();
  $('editExpenseKind').value = 'manual';
  $('editExpenseId').value = '';
  $('expenseDialogTitle').textContent = 'Add expense';
  $('expenseSubmitBtn').textContent = 'Save expense';
  if ($('expenseCancelBtn')) $('expenseCancelBtn').hidden = false;
  if ($('expenseDeleteBtn')) $('expenseDeleteBtn').hidden = true;
  $('expenseCategoryField').hidden = false;
  $('expenseCategoryInput').disabled = false;
  $('expenseNoteField').hidden = false;
  $('expenseNoteInput').disabled = false;
  $('expenseFormHelp').textContent = 'Pod costs entered when you replace a pod are already included in spending and the Money jar.';
  $('expenseDateInput').value = localDateKey();
}

export function playPodUndoCardIntro() {
  if (!$('podUndoCard').hidden) spinUndoGlyph($('podUndoGlyph'));
}

function fillPodUndoCard(info) {
  $('podUndoCard').hidden = !info;
  $('podUndoTitle').textContent = info?.title ?? '';
  $('podUndoText').textContent = info?.text ?? '';
}

export function openEditPodDialog(state, pod, purchase = null) {
  fillPodUndoCard(getPodUndoInfo(state, pod.id));
  $('editPodKind').value = 'pod';
  $('editPodId').value = pod.id;
  $('editLegacyPodIndex').value = '';
  $('editPodOriginalEndedAt').value = pod.endedAt ?? '';
  const localVal = pod.endedAt ? datetimeLocalValue(pod.endedAt) : '';
  $('editPodOriginalDateInput').value = localVal;
  $('editPodPuffsEdited').value = '0';
  $('editPodDialogTitle').textContent = `Edit Pod ${pod.number}`;
  $('editPodPuffsInput').value = pod.finalPuffs ?? 0;
  $('editPodDateTimeField').hidden = false;
  $('editPodReplacedInput').disabled = false;
  $('editPodReplacedInput').required = true;
  $('editPodReplacedInput').value = localVal;
  $('editPodDateOnlyField').hidden = true;
  $('editPodDateInput').disabled = true;
  $('editPodDateInput').required = false;
  $('editPodDateInput').value = '';
  $('editPodCostField').hidden = false;
  $('editPodCostInput').disabled = false;
  $('editPodCostInput').value = purchase && purchase.amountPaise > 0 ? formatRupeesInput(purchase.amountPaise) : '';
}

export function openEditLegacyPodDialog(index, record) {
  const safeRecord = record && typeof record === 'object' && !Array.isArray(record) ? record : {};
  const number = safeRecord.pod_number ?? safeRecord.podNumber ?? safeRecord.number ?? (index + 1);
  const puffs = safeRecord.puffs ?? safeRecord.puff_count ?? safeRecord.puffCount ?? safeRecord.total_puffs;
  const rawDate = safeRecord.changed_on ?? safeRecord.changedOn ?? safeRecord.date ?? safeRecord.replaced_at ?? safeRecord.timestamp ?? '';
  const dateStr = rawDate ? String(rawDate).trim() : '';
  const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(dateStr);
  const parsedMs = !isDateOnly && dateStr ? Date.parse(dateStr) : NaN;

  fillPodUndoCard(null);
  $('editPodKind').value = 'legacy';
  $('editPodId').value = '';
  $('editLegacyPodIndex').value = String(index);
  $('editPodOriginalEndedAt').value = Number.isFinite(parsedMs) ? dateStr : '';
  $('editPodPuffsEdited').value = '0';
  $('editPodDialogTitle').textContent = `Edit Pod ${number}`;
  $('editPodPuffsInput').value = Number.isSafeInteger(puffs) ? puffs : 0;

  if (Number.isFinite(parsedMs)) {
    const localVal = datetimeLocalValue(dateStr);
    $('editPodOriginalDateInput').value = localVal;
    $('editPodDateTimeField').hidden = false;
    $('editPodReplacedInput').disabled = false;
    $('editPodReplacedInput').required = false;
    $('editPodReplacedInput').value = localVal;
    $('editPodDateOnlyField').hidden = true;
    $('editPodDateInput').disabled = true;
    $('editPodDateInput').value = '';
  } else {
    $('editPodOriginalDateInput').value = isDateOnly ? dateStr : '';
    $('editPodDateTimeField').hidden = true;
    $('editPodReplacedInput').disabled = true;
    $('editPodReplacedInput').required = false;
    $('editPodReplacedInput').value = '';
    $('editPodDateOnlyField').hidden = false;
    $('editPodDateInput').disabled = false;
    $('editPodDateInput').value = isDateOnly ? dateStr : '';
  }

  $('editPodCostField').hidden = true;
  $('editPodCostInput').disabled = true;
  $('editPodCostInput').value = '';
}
