import { DB_NAME, KEPT_COPIES, getState, listSnapshots, pickOldSnapshots, removeOldSnapshots, localDateKey, mutateState } from './database.js';
import {
  recordPuff, undoLastPuff, changePod, removePodReplacement, editPuffEvent, deletePuffEvent,
  editGroupPuffEvents, deleteGroupPuffEvents,
  editReplacedPod, editLegacyPod, editPodPurchase, deletePodPurchase,
  addExpense, editExpense, deleteExpense, updateQuitPlan, markBadgesUnlocked,
  setMonthlyBudgetOnly, confirmMonthlyBudgetMonth, recordBudgetAlert
} from './puff-engine.js';
import { exportJSON, exportCSV, importSelectedJSON, restoreConfirmedBackup, recoverLocalBackup } from './backup.js';
import { trackSwipe, bindScreenSwipes, bindChartReader } from './swipes.js';
import { saveSettingsFromForm, showDialog, closeDialog, closeOnOutsideTap, closeOnPullDown } from './settings.js';
import {
  $, toast, renderApp, fillPodCost, openEditEntry, openEditGroup, openEditExpense, openEditPodPurchase,
  openEditPodDialog, openEditLegacyPodDialog, resetExpenseFormForAdd,
  syncLimitPresets, syncBudgetPresets, syncSettingsInputs, updateSyncStatusLabel, triggerRingPulse, popRingEmoji, popUndoRingEmoji,
  announceSr, flashActionFeedback,
  setTrendMode, showDay, getShownDay, playDayDetailIntro, renderMonthExpensesModal, renderAllEventsModal, clearAllEventsModal,
  renderStorySlide, highlightButton, playPodChange, playPodUndoCardIntro, playScreenIntro,
  playMoments, holdMoments, releaseMoments, endMoment, catchUpJars, showCard,
  stepPast, showBudgetMonth, setStoryKind, getShownStory, measureStorage, playOpening, drawBeside, returnToPresent
} from './ui.js';
import { groupPuffs } from './grouping.js';
import { getCounts, formatBytes, formatRupees, formatPodUndoMessage, getPodUndoInfo, localInputToISO } from './statistics.js';
import { getEffectiveDailyLimit, getSosStepState } from './features.js';
import { initHaptics, isHapticsSupported, enhanceHapticControls, syncHapticOverlays, setPlayOnSilent, triggerHaptic } from './haptics.js';
import {
  prepareScreenSlide, SCREEN_SLIDE_MS, settleScreens, shrinkRing, squishButton, quickShake, prefersReducedMotion, hop, fadeWords, breatheOut, pulseLimit,
  showFieldError, clearFieldErrors, finishBreathing, toggleSection, settleSection, startSwipe, drawTick, changeStatus
} from './animations.js';
import { isSyncConfigured, runSync } from './sync.js';

const SCREEN_ORDER = ['today', 'trends', 'spend', 'history'];
let activeScreenId = 'today';
let currentState = null;
let pendingRestore = null;
let pendingRestoreKind = null;
let serialQueue = Promise.resolve();
let serviceWorkerRegistration = null;
let reloadAfterControllerChange = false;
let lastRecordedEventId = null;
let budgetPromptShownThisSession = false;
let activeMonthModalKey = null;
let sosTimerId = null;
let sosSecondsLeft = 60;
let sosRunning = false;
let syncDebounceTimer = null;
let smokeInViewport = true;
const STORY_DURATION_MS = 5000;
let storyCards = [];
let storyPeriodTitle = '';
let storyIndex = 0;
let storyTimerId = null;
let storyRemainingMs = STORY_DURATION_MS;
let storyStepStartedAt = 0;
let storyPointerDownAt = 0;
let storyPointerDown = false;

function syncRingSmokePause() {
  const layer = $('ringSmokeLayer');
  if (!layer) return;
  const paused = Boolean(document.hidden || activeScreenId !== 'today' || !smokeInViewport);
  layer.classList.toggle('is-paused', paused);
}

// Which field an error message is about, for each window with a form.
const ERROR_FIELDS = {
  settingsForm: [
    [/^Daily limit/, 'dailyLimitInput'], [/^Default pod cost/, 'defaultCostInput'], [/^Monthly budget/, 'monthlyBudgetInput'],
    [/^Usual daily puffs/, 'usualDailyPuffsInput'], [/^Puffs per pod/, 'puffsPerPodInput'], [/^Pod nicotine/, 'podNicotineMgInput'],
    [/^Pod volume/, 'podVolumeMlInput'], [/Sync API URL/, 'syncUrlInput']
  ],
  budgetPromptForm: [[/budget/, 'budgetPromptInput']],
  podForm: [[/pod cost/, 'podCostInput']],
  expenseForm: [[/amount|pod cost greater/, 'expenseAmountInput'], [/date/, 'expenseDateInput'], [/note/, 'expenseNoteInput'], [/category/, 'expenseCategoryInput']],
  editPodForm: [[/puff count/, 'editPodPuffsInput'], [/pod cost/, 'editPodCostInput'], [/date/i, 'editPodReplacedInput'], [/date/i, 'editPodDateInput']],
  editForm: [[/date and time/, 'editTimestampInput']],
  quitPlanForm: [[/starting puff count/, 'planStartPuffsInput'], [/^Quit date/, 'planQuitDateInput']]
};

// An open window covers the messages at the bottom of the screen, so its errors show inside it.
// Returns false when no window with a form is open.
function showFormError(message, wrongField = null) {
  const form = [...document.querySelectorAll('dialog[open] form')].at(-1);
  if (!form) return false;
  const field = wrongField ?? (ERROR_FIELDS[form.id] ?? [])
    .filter(([pattern]) => pattern.test(message))
    .map(([, id]) => $(id))
    .find(input => !input.disabled && !input.closest('[hidden]')) ?? null;
  const section = field?.closest('details');
  if (section) {
    settleSection(section);
    section.open = true;
  }
  const place = field ?? form.querySelector('.dialog-actions');
  if (!place.classList.contains('has-error')) clearFieldErrors(form, false);
  showFieldError(place, message);
  if (field) {
    field.focus({ preventScroll: true });
    form.querySelector('.field-error').scrollIntoView({ block: 'nearest' });
  }
  return true;
}

function bindFormErrors() {
  // The browser reports every field it finds wrong. Only the first one is shown, in the app's own way.
  let reported = false;
  document.addEventListener('invalid', event => {
    if (!event.target.closest('dialog[open] form')) return;
    event.preventDefault();
    if (reported) return;
    reported = true;
    window.setTimeout(() => { reported = false; }, 0);
    showFormError(event.target.validationMessage, event.target);
  }, true);
  document.addEventListener('input', event => {
    const form = event.target.closest('dialog form');
    if (form) clearFieldErrors(form);
  });
}

function enqueue(task) {
  serialQueue = serialQueue.then(task).catch(async error => {
    console.error(error);
    const message = error?.message || 'Something went wrong. No change was confirmed.';
    if (!showFormError(message)) toast(message, true);
    try { return await refreshState(); } catch { return null; }
  });
  return serialQueue;
}

function applyRender(state) {
  const result = renderApp(state);
  if (result?.newlyUnlocked?.length) {
    markBadgesUnlocked(result.newlyUnlocked).then(updated => {
      if (updated) currentState = updated;
    }).catch(() => {});
    playMoments();
  }
  if (result?.newAlertLevels?.length) {
    const highest = Math.max(...result.newAlertLevels);
    toast(highest >= 100 ? '🚨 Monthly budget reached!' : `⚠️ You reached ${highest}% of your monthly budget.`, highest >= 100);
    quickShake($('moneyJarCard'));
    triggerHaptic('alert', hapticsOn(), { soundEnabled: soundOn(), playOnSilent: playOnSilentOn() });
    recordBudgetAlert(result.monthKey, result.newAlertLevels).then(updated => {
      if (updated) currentState = updated;
    }).catch(() => {});
  }
}

async function refreshState() {
  currentState = await getState();
  setPlayOnSilent(playOnSilentOn());
  applyRender(currentState);
  return currentState;
}

function hapticsOn() {
  return currentState?.settings?.hapticsEnabled !== false;
}

function soundOn() {
  return currentState?.settings?.soundEnabled !== false;
}

function playOnSilentOn() {
  return Boolean(currentState?.settings?.playOnSilent);
}

function undoPodReplacement(podId) {
  return enqueue(async () => {
    const result = await removePodReplacement(podId);
    currentState = result.state;
    applyRender(currentState);
    playPodChange({ undo: true });
    scheduleSync();
    toast(formatPodUndoMessage(result), false, { replaceUndo: true });
  });
}

async function performSync({ notify = false } = {}) {
  if (!currentState || !isSyncConfigured(currentState)) {
    updateSyncStatusLabel(currentState);
    return null;
  }
  updateSyncStatusLabel(currentState, 'Syncing…');
  const result = await runSync({ getState, mutateState });
  if (result.ok) {
    currentState = result.state;
    applyRender(currentState);
    updateSyncStatusLabel(currentState);
    const changes = result.addedCount + result.removedCount + result.updatedCount;
    if (notify) {
      toast(changes > 0 || result.limitUpdated
        ? `☁️ Synced (+${result.addedCount} / -${result.removedCount}).`
        : '☁️ Already up to date.');
    } else if (result.addedCount > 0) {
      toast(`☁️ +${result.addedCount} widget ${result.addedCount === 1 ? 'puff' : 'puffs'} synced.`);
    }
  } else if (result.offline) {
    updateSyncStatusLabel(currentState, 'Offline · queued to sync later');
    if (notify) toast(result.error || 'Offline. Will sync later.', true);
  } else if (!result.skipped) {
    updateSyncStatusLabel(currentState, result.error || 'Sync failed');
    if (notify) toast(result.error || 'Sync failed.', true);
  }
  return result;
}

// Each time the app opens, moments wait for this sync, so they count the puffs the widget still held.
async function syncOnOpen() {
  try {
    await performSync({ notify: false });
  } finally {
    releaseMoments();
  }
}

function scheduleSync() {
  if (!currentState || !isSyncConfigured(currentState)) return;
  window.clearTimeout(syncDebounceTimer);
  syncDebounceTimer = window.setTimeout(() => {
    performSync({ notify: false }).catch(() => {});
  }, 800);
}

function bindViewportAndZoomGuards() {
  // Block iOS Safari pinch gestures so PWA behaves like a native Home Screen app.
  const blockGesture = event => event.preventDefault();
  document.addEventListener('gesturestart', blockGesture, { passive: false });
  document.addEventListener('gesturechange', blockGesture, { passive: false });
  document.addEventListener('gestureend', blockGesture, { passive: false });

  // Track visualViewport so pinned Cancel/Save dialog footers remain visible above the keyboard.
  const root = document.documentElement;
  const updateViewportVars = () => {
    const vv = window.visualViewport;
    if (!vv) return;
    const height = Math.round(vv.height);
    const offsetTop = Math.round(vv.offsetTop);
    root.style.setProperty('--vv-height', `${height}px`);
    root.style.setProperty('--vv-offset-top', `${offsetTop}px`);
    const keyboardLikelyOpen = window.innerHeight - vv.height > 120;
    root.toggleAttribute('data-keyboard-open', keyboardLikelyOpen);
  };
  updateViewportVars();
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateViewportVars);
    window.visualViewport.addEventListener('scroll', updateViewportVars);
  }
  window.addEventListener('resize', updateViewportVars);
  window.addEventListener('orientationchange', () => window.setTimeout(updateViewportVars, 180));
}

function bindStatusBarFrost() {
  const frost = document.querySelector('.status-bar-frost');
  if (!frost) return;
  const update = () => frost.classList.toggle('is-scrolled', window.scrollY > 2);
  update();
  window.addEventListener('scroll', update, { passive: true });
}

let ringShare = 0;

// The small header belongs to Today. When Today closes, the header goes at once, and the ring returns to its
// size once the screen has slid out of view.
function syncMiniHeader() {
  const scrolled = activeScreenId === 'today' ? window.scrollY : 0;
  if (!scrolled && !ringShare) return;
  const wasShrunk = ringShare > 0;
  ringShare = shrinkRing($('dailyRingWrap'), $('miniHeader'), scrolled);
  if (wasShrunk && !ringShare) playMoments(); // one may have waited for the ring
}

function bindMiniHeader() {
  window.addEventListener('scroll', () => {
    if (activeScreenId === 'today') syncMiniHeader();
  }, { passive: true });
}

function updateConnectionStatus() {
  const status = $('connectionStatus');
  const words = status.querySelector('.status-words');
  const offline = !navigator.onLine;
  const testDatabase = DB_NAME.startsWith('puff-tracker-test-');
  const fullLabel = testDatabase
    ? (offline ? 'Offline · isolated test data' : 'Isolated test data')
    : (offline ? 'Offline · local data' : 'Local only');
  const label = testDatabase
    ? (offline ? 'Offline · test' : 'Test data')
    : (offline ? 'Offline' : 'Local only');
  const draw = () => {
    status.classList.toggle('is-offline', offline);
    status.classList.toggle('is-test', testDatabase);
    status.setAttribute('aria-label', fullLabel);
    status.title = fullLabel;
    words.textContent = label;
  };
  // Not as the app opens, when nothing has changed yet.
  if (currentState && words.textContent !== label) changeStatus(status, draw);
  else draw();
}

function maybePromptMonthlyBudget() {
  if (!currentState || budgetPromptShownThisSession) return;
  const monthKey = localDateKey().slice(0, 7);
  const currentBudget = currentState.settings?.monthlyBudgetPaise ?? null;
  const confirmedMonth = currentState.meta?.budgetConfirmedMonth ?? null;

  if (currentBudget === null) {
    budgetPromptShownThisSession = true;
    $('budgetPromptTitle').textContent = 'Set your monthly budget';
    $('budgetPromptCopy').textContent = 'Pick a target for this month so your Money jar fills accurately and alerts you at 50%, 80%, and 100%.';
    $('budgetPromptInput').value = '';
    syncBudgetPresets('');
    $('budgetPromptKeepBtn').hidden = true;
    $('budgetPromptSkipBtn').hidden = false;
    showDialog($('budgetPromptDialog'));
    enhanceHapticControls($('budgetPromptDialog'));
    return;
  }

  if (confirmedMonth !== monthKey) {
    budgetPromptShownThisSession = true;
    const formatted = formatRupees(currentBudget);
    $('budgetPromptTitle').textContent = 'New month! Keep your budget?';
    $('budgetPromptCopy').textContent = `Your current monthly budget is ${formatted}. Keep it for this month or choose a new amount.`;
    $('budgetPromptInput').value = String(Math.round(currentBudget / 100));
    syncBudgetPresets($('budgetPromptInput').value);
    $('budgetPromptKeepBtn').textContent = `Keep ${formatted}`;
    $('budgetPromptKeepBtn').hidden = false;
    $('budgetPromptSkipBtn').hidden = true;
    showDialog($('budgetPromptDialog'));
    enhanceHapticControls($('budgetPromptDialog'));
  }
}

// With `bySwipe` the screen has already followed the finger into view.
function showScreen(id, { bySwipe = false } = {}) {
  if (!bySwipe) settleScreens();
  returnToPresent();
  const valid = SCREEN_ORDER.includes(id) ? id : 'today';
  const changed = valid !== activeScreenId;
  const direction = SCREEN_ORDER.indexOf(valid) >= SCREEN_ORDER.indexOf(activeScreenId) ? 1 : -1;
  const slideTo = changed && !bySwipe ? prepareScreenSlide(document.querySelector('.app-screen.is-active'), direction) : null;
  activeScreenId = valid;
  document.querySelectorAll('[data-screen]').forEach(screen => {
    const active = screen.dataset.screen === valid;
    screen.hidden = !active;
    screen.classList.toggle('is-active', active);
  });
  document.querySelectorAll('[data-nav-target]').forEach(link => {
    const active = link.dataset.navTarget === valid;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    if (active && changed) {
      highlightButton($('navGlide'), link);
      hop(link.querySelector('.nav-emoji'), 6);
    }
  });
  if (changed) playScreenIntro(valid, { bySwipe });
  window.scrollTo({ top: 0, behavior: changed ? 'instant' : 'auto' }); // the tab that is already open glides to its top
  slideTo?.(document.querySelector('.app-screen.is-active'));
  if (valid === 'today') syncMiniHeader();
  else if (ringShare) {
    $('miniHeader').style.opacity = '0';
    window.setTimeout(syncMiniHeader, SCREEN_SLIDE_MS);
  }
  syncRingSmokePause();
  if (valid === 'spend') {
    window.setTimeout(() => { if (activeScreenId === 'spend') maybePromptMonthlyBudget(); }, SCREEN_SLIDE_MS + 20);
  }
}

function bindNavigation() {
  document.querySelectorAll('[data-nav-target]').forEach(btn => {
    btn.addEventListener('click', () => showScreen(btn.dataset.navTarget));
  });
  document.querySelectorAll('[data-goto-screen]').forEach(btn => {
    btn.addEventListener('click', () => showScreen(btn.dataset.gotoScreen));
  });
}

function moneyToPaise(value) {
  if (value === '') return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 100000) throw new Error('Enter a valid pod cost between ₹0 and ₹100,000.');
  return Math.round(amount * 100);
}

function openFilePicker() {
  $('importFileInput').value = '';
  $('importFileInput').click();
}

// What a window grows out of and goes back into: one button, or the row that shows the same thing by then.
const button = id => () => $(id);
const sameRow = (list, row, key) => {
  const value = row.dataset[key];
  return () => [...list.querySelectorAll('button')].find(item => item.dataset[key] === value);
};

const RESTORE = ['♻️ ', 'Restore backup', 'Replace local data?'];

function askToConfirm([icon, kicker, title], message, action, findSource = null) {
  $('confirmIcon').textContent = icon;
  $('confirmKicker').textContent = kicker;
  $('confirmTitle').textContent = title;
  $('confirmMessage').textContent = message;
  $('confirmActionButton').textContent = action;
  showDialog($('confirmDialog'), findSource);
  enhanceHapticControls($('confirmDialog'));
}

async function handleImportFile(file) {
  const result = await importSelectedJSON(file);
  if (result.kind === 'backup-needs-confirmation') {
    pendingRestore = result.state;
    pendingRestoreKind = 'backup';
    askToConfirm(RESTORE, 'This Puff Tracker backup will replace the current tracker data. A recovery snapshot of your current data will be saved first.', 'Restore backup');
    return;
  }
  if (result.kind === 'legacy-imported') toast('Legacy totals imported. No historical times were invented.');
  else if (result.kind === 'duplicate') toast('This legacy file was already imported; no duplicate totals were added.');
  else if (result.kind === 'restored') toast('Backup restored successfully.');
  await refreshState();
}

function syncSettingsForm() {
  syncSettingsInputs(currentState);
}

function openSettings({ from = 'settingsButton', focusLimit = false, focusUsual = false, openSync = false } = {}) {
  syncSettingsForm();
  document.querySelectorAll('.settings-section').forEach(settleSection);
  $('settingsSectionDaily').open = focusLimit || (!focusUsual && !openSync);
  $('settingsSectionPodBudget').open = focusUsual;
  $('settingsSectionNicotine').open = false;
  $('settingsSectionSync').open = openSync;
  showDialog($('settingsDialog'), button(from));
  enhanceHapticControls($('settingsDialog'));
  if (focusLimit) {
    const input = $('dailyLimitInput');
    if (input) { input.focus(); input.select?.(); }
  } else if (focusUsual) {
    const input = $('usualDailyPuffsInput');
    if (input) { input.focus(); input.select?.(); }
  }
}

function openLimitSettings(event) {
  openSettings({ from: event.currentTarget.id, focusLimit: true });
}

function updateSosUI() {
  const step = getSosStepState(sosSecondsLeft, sosRunning, 60);
  $('sosSeconds').textContent = String(step.countdown || 0);
  if (sosSecondsLeft === 0) $('sosSeconds').textContent = '✓';
  const circle = $('sosCircle');
  circle.classList.remove('is-inhale', 'is-hold', 'is-exhale');
  if (step.stepClass) circle.classList.add(step.stepClass);
  if ($('sosPhase').textContent !== step.phase) {
    fadeWords($('sosPhase'), step.phase);
    if (step.stepClass === 'is-exhale') breatheOut(circle.parentElement);
    else if (!sosRunning) circle.parentElement.querySelectorAll('.breath-ripple').forEach(ripple => ripple.remove());
  }
  if ($('sosRemaining')) $('sosRemaining').textContent = step.remainingText;
  if ($('sosProgressFill')) $('sosProgressFill').style.width = `${step.progressPercent}%`;
  if ($('sosProgressBar')) $('sosProgressBar').setAttribute('aria-valuenow', String(60 - sosSecondsLeft));
  $('sosToggleButton').textContent = step.buttonText;
}

function stopSosTimer() {
  sosRunning = false;
  if (sosTimerId !== null) {
    window.clearInterval(sosTimerId);
    sosTimerId = null;
  }
  updateSosUI();
}

function startSosTimer() {
  if (sosSecondsLeft <= 0) sosSecondsLeft = 60;
  sosRunning = true;
  updateSosUI();
  sosTimerId = window.setInterval(() => {
    sosSecondsLeft -= 1;
    if (sosSecondsLeft <= 0) {
      sosSecondsLeft = 0;
      stopSosTimer();
      finishBreathing($('sosCircle'), $('sosSeconds'));
      return;
    }
    updateSosUI();
  }, 1000);
}

function openQuitPlanEditor(event) {
  const existing = currentState?.settings?.quitPlan;
  const today = localDateKey();
  const in30 = new Date();
  in30.setDate(in30.getDate() + 30);
  $('planStartPuffsInput').value = existing?.startDailyPuffs ?? (currentState?.settings?.usualDailyPuffs || 40);
  $('planStartDateInput').value = existing?.startDate ?? today;
  $('planQuitDateInput').value = existing?.quitDate ?? localDateKey(in30);
  $('disableQuitPlanButton').hidden = !existing?.enabled;
  showDialog($('quitPlanDialog'), button(event.currentTarget.id));
  enhanceHapticControls($('quitPlanDialog'));
}

// A sideways drag on a chart, on the expenses or on their ‹ › bar turns to the time before or after.
let chartTurnedAt = 0;

function bindSwipes() {
  // A chart or list takes a swipe while it has more to show that way. Otherwise the swipe moves to the next
  // screen, but not right after turning a chart, so flicking back to today doesn't overshoot.
  document.querySelectorAll('[data-swipe]').forEach(page => {
    const name = page.dataset.swipe;
    const stepper = document.querySelector(`[data-stepper="${name}"]`);
    const canStep = step => !stepper.querySelector(`[data-step="${step}"]`).disabled;
    const follow = event => {
      if (!currentState) return;
      trackSwipe(event, direction => {
        if (!canStep(direction) && performance.now() - chartTurnedAt > 800) return null;
        return startSwipe(page, canStep(1) ? drawBeside(name, 1) : null, canStep(-1) ? drawBeside(name, -1) : null);
      }, step => {
        chartTurnedAt = performance.now();
        stepPast(name, step, { bySwipe: true });
        syncHapticOverlays(hapticsOn());
        swipeFeedback();
      });
    };
    for (const surface of [page, stepper]) surface.addEventListener('pointerdown', follow);
  });
  bindChartReader($('chart7'));
  bindScreenSwipes({
    shell: document.querySelector('.app-shell'), order: SCREEN_ORDER, getActive: () => activeScreenId, onStart: endMoment,
    show: id => {
      showScreen(id, { bySwipe: true });
      swipeFeedback();
    }
  });
}

function swipeFeedback() {
  triggerHaptic('tap', hapticsOn(), { soundEnabled: soundOn(), playOnSilent: playOnSilentOn() });
}

function bindEvents() {
  document.addEventListener('click', event => {
    endMoment();
    const recordButton = event.target.closest('[data-record-puff]');
    if (recordButton) {
      const limit = currentState ? getEffectiveDailyLimit(currentState).limit : null;
      const projectedToday = currentState ? getCounts(currentState).today + 1 : 1;
      const hitLimit = Boolean(limit !== null && limit > 0 && projectedToday === limit);
      const overLimit = Boolean(limit !== null && projectedToday > limit);
      triggerHaptic(hitLimit || overLimit ? 'limit' : 'puff', hapticsOn(), { soundEnabled: soundOn(), playOnSilent: playOnSilentOn(), rippleEl: recordButton, event });
      squishButton(recordButton);
      quickShake($('dailyRingWrap'));
      quickShake(document.querySelector('.app-shell'));
      triggerRingPulse();
      const poppedEmoji = popRingEmoji();
      if (hitLimit && !$('screenToday').hidden) pulseLimit($('dailyRingWrap'), 260);

      enqueue(async () => {
        currentState = await recordPuff();
        const latest = currentState.events.reduce((best, ev) => !best || Date.parse(ev.createdAt) > Date.parse(best.createdAt) ? ev : best, null);
        lastRecordedEventId = latest?.id ?? null;
        $('tagLastPuffButton').hidden = !lastRecordedEventId;
        applyRender(currentState);
        scheduleSync();
        const updatedToday = getCounts(currentState).today;
        if (limit !== null && limit > 0 && updatedToday === limit) {
          flashActionFeedback(`${poppedEmoji ?? ''} Daily limit of ${limit.toLocaleString()} reached`.trim());
          toast(`🎯 Daily limit of ${limit.toLocaleString()} reached.`);
        } else if (limit !== null && updatedToday > limit) {
          flashActionFeedback(`${poppedEmoji ?? ''} ${(updatedToday - limit).toLocaleString()} over daily limit`.trim());
        } else {
          flashActionFeedback(`${poppedEmoji ?? '✓'} +1 puff saved on this device`);
        }
      });
      return;
    }

    const control = event.target.closest('button, a[data-nav-target]');
    if (!control || control.disabled) return;
    squishButton(control);
    const sound = control.closest('#settingsForm') ? $('soundEnabledInput').checked : soundOn();
    const haptic = control.closest('#settingsForm') ? $('hapticsEnabledInput').checked : hapticsOn();
    const silent = control.closest('#settingsForm') ? $('playOnSilentInput').checked : playOnSilentOn();
    if (control.id === 'undoButton' || control.id === 'deleteEventButton' || control.id === 'expenseDeleteBtn' || control.hasAttribute('data-pod-undo') || control.hasAttribute('data-delete-expense') || control.hasAttribute('data-delete-event') || control.hasAttribute('data-delete-group')) {
      triggerHaptic('undo', haptic, { soundEnabled: sound, playOnSilent: silent });
      quickShake(control);
      return;
    }
    if (control.hasAttribute('data-limit-preset') || control.hasAttribute('data-budget-preset')) {
      triggerHaptic('light', haptic, { soundEnabled: sound, playOnSilent: silent });
      return;
    }
    if (control.type === 'submit') {
      triggerHaptic(control.closest('#settingsForm') ? 'success' : 'medium', haptic, { soundEnabled: sound, playOnSilent: silent });
      return;
    }
    if (control.classList.contains('primary-button') || control.classList.contains('small-primary')) {
      triggerHaptic('medium', haptic, { soundEnabled: sound, playOnSilent: silent });
      return;
    }
    triggerHaptic('tap', haptic, { soundEnabled: sound, playOnSilent: silent });
  });

  $('undoButton').addEventListener('click', () => {
    if (!currentState?.events.length) return;
    enqueue(async () => {
      const result = await undoLastPuff();
      currentState = result.state;
      if (result.removed && lastRecordedEventId === result.removed) {
        const latest = currentState.events.reduce((best, ev) => !best || Date.parse(ev.createdAt) > Date.parse(best.createdAt) ? ev : best, null);
        lastRecordedEventId = latest?.id ?? null;
        $('tagLastPuffButton').hidden = !lastRecordedEventId;
      }
      applyRender(currentState);
      scheduleSync();
      if (result.removed) {
        popUndoRingEmoji();
        announceSr('Puff undone');
      } else {
        announceSr('No puff entries to undo');
      }
    });
  });

  $('changePodButton').addEventListener('click', () => {
    fillPodCost(currentState);
    showDialog($('podDialog'), button('changePodButton'));
    enhanceHapticControls($('podDialog'));
  });

  $('podForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const cost = moneyToPaise($('podCostInput').value.trim());
      const result = await changePod(cost);
      currentState = result.state;
      closeDialog($('podDialog'));
      applyRender(currentState);
      playPodChange();
      scheduleSync();
      toast(`📦 Pod ${result.newPodNumber} started. Pod ${result.oldPodNumber} archived at ${result.finalPuffs} 💨 puffs.`, false, {
        onUndo: () => undoPodReplacement(result.oldPodId)
      });
    });
  });

  $('settingsButton').addEventListener('click', () => openSettings());
  document.querySelectorAll('.settings-section-summary').forEach(summary => {
    summary.addEventListener('click', event => {
      event.preventDefault();
      toggleSection(summary.parentElement);
    });
  });
  $('limitChipButton').addEventListener('click', openLimitSettings);
  $('ringStatusButton').addEventListener('click', openLimitSettings);
  $('budgetSettingsButton').addEventListener('click', () => {
    budgetPromptShownThisSession = true;
    const current = currentState?.settings?.monthlyBudgetPaise;
    $('budgetPromptTitle').textContent = current ? 'Change monthly budget' : 'Set your monthly budget';
    $('budgetPromptCopy').textContent = 'Choose a target for this month so your Money jar fills accurately and alerts you at 50%, 80%, and 100%.';
    $('budgetPromptInput').value = current ? String(Math.round(current / 100)) : '';
    syncBudgetPresets($('budgetPromptInput').value);
    $('budgetPromptKeepBtn').hidden = true;
    $('budgetPromptSkipBtn').hidden = false;
    showDialog($('budgetPromptDialog'), button('budgetSettingsButton'));
    enhanceHapticControls($('budgetPromptDialog'));
  });
  $('configureSavedJarButton').addEventListener('click', () => openSettings({ from: 'configureSavedJarButton', focusUsual: true }));
  $('maximizeEventsButton').addEventListener('click', () => {
    showDialog($('allEventsDialog'), button('maximizeEventsButton'));
    renderAllEventsModal(currentState, { resetDays: true, preserveScroll: false });
    enhanceHapticControls($('allEventsDialog'));
  });
  $('allEventsDialog').addEventListener('close', clearAllEventsModal);

  // Focused Budget Prompt handlers
  document.querySelectorAll('[data-budget-preset]').forEach(chip => {
    chip.addEventListener('click', () => {
      $('budgetPromptInput').value = chip.dataset.budgetPreset;
      syncBudgetPresets(chip.dataset.budgetPreset);
    });
  });
  $('budgetPromptInput').addEventListener('input', event => syncBudgetPresets(event.target.value.trim()));
  $('budgetPromptKeepBtn').addEventListener('click', () => enqueue(async () => {
    currentState = await confirmMonthlyBudgetMonth();
    closeDialog($('budgetPromptDialog'));
    applyRender(currentState);
    toast('Monthly budget kept for this month.');
  }));
  $('budgetPromptForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const val = Number($('budgetPromptInput').value);
      if (!Number.isFinite(val) || val <= 0 || val > 1000000) throw new Error('Enter a monthly budget between ₹1 and ₹1,000,000.');
      currentState = await setMonthlyBudgetOnly(Math.round(val * 100));
      closeDialog($('budgetPromptDialog'));
      applyRender(currentState);
      toast(`🎯 Monthly budget set to ${formatRupees(Math.round(val * 100))}.`);
    });
  });

  document.querySelectorAll('[data-limit-preset]').forEach(chip => {
    chip.addEventListener('click', () => {
      const preset = chip.dataset.limitPreset;
      $('dailyLimitInput').value = preset === '0' ? '' : preset;
      syncLimitPresets(preset);
    });
  });
  $('dailyLimitInput').addEventListener('input', event => {
    syncLimitPresets(event.target.value.trim());
  });
  $('hapticsEnabledInput').addEventListener('change', event => {
    const enabled = event.target.checked;
    syncHapticOverlays(enabled);
    if (enabled) triggerHaptic('light', true, { soundEnabled: $('soundEnabledInput').checked, playOnSilent: $('playOnSilentInput').checked });
  });
  $('soundEnabledInput').addEventListener('change', event => {
    if (event.target.checked) triggerHaptic('light', $('hapticsEnabledInput').checked, { soundEnabled: true, playOnSilent: $('playOnSilentInput').checked });
  });
  $('playOnSilentInput').addEventListener('change', event => {
    setPlayOnSilent(event.target.checked);
    if ($('soundEnabledInput').checked) triggerHaptic('light', $('hapticsEnabledInput').checked, { soundEnabled: true, playOnSilent: event.target.checked });
  });
  $('syncNowButton').addEventListener('click', () => {
    performSync({ notify: true }).catch(() => {});
  });

  document.querySelectorAll('[data-stepper]').forEach(stepper => {
    stepper.addEventListener('click', event => {
      const button = event.target.closest('[data-step]');
      if (!button || button.disabled) return;
      stepPast(stepper.dataset.stepper, Number(button.dataset.step));
      syncHapticOverlays(hapticsOn());
    });
  });

  $('addExpenseButton').addEventListener('click', () => {
    resetExpenseFormForAdd();
    showDialog($('expenseDialog'), button('addExpenseButton'));
    enhanceHapticControls($('expenseDialog'));
  });

  $('expenseForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const editId = $('editExpenseId').value;
      const editKind = $('editExpenseKind').value;
      const amount = Number($('expenseAmountInput').value);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) throw new Error('Enter an amount between ₹0.01 and ₹1,000,000.');
      const amountPaise = Math.round(amount * 100);
      const localDate = $('expenseDateInput').value;
      if (editId && editKind === 'pod') {
        currentState = await editPodPurchase(editId, { amountPaise, localDate });
        toast('Pod cost updated.');
      } else if (editId) {
        currentState = await editExpense(editId, {
          amountPaise,
          category: $('expenseCategoryInput').value,
          localDate,
          note: $('expenseNoteInput').value.trim()
        });
        toast('Expense updated.');
      } else {
        currentState = await addExpense({
          amountPaise,
          category: $('expenseCategoryInput').value,
          localDate,
          note: $('expenseNoteInput').value.trim()
        });
        showBudgetMonth(localDate);
        toast('🪙 Expense added to your Money jar.');
      }
      closeDialog($('expenseDialog'));
      applyRender(currentState);
      if (activeMonthModalKey && $('monthExpensesDialog').open) {
        renderMonthExpensesModal(currentState, activeMonthModalKey);
      }
    });
  });

  const handleExpenseListClick = event => {
    const editBtn = event.target.closest('[data-edit-expense]');
    if (editBtn) {
      if (editBtn.dataset.expenseKind === 'pod') {
        const purchase = (currentState?.podPurchases ?? []).find(item => item.id === editBtn.dataset.editExpense);
        if (!purchase) return;
        openEditPodPurchase(purchase);
      } else {
        const exp = (currentState?.expenses ?? []).find(item => item.id === editBtn.dataset.editExpense);
        if (!exp) return;
        openEditExpense(exp);
      }
      showDialog($('expenseDialog'), sameRow(event.currentTarget, editBtn, 'editExpense'));
      enhanceHapticControls($('expenseDialog'));
      return;
    }
    const delBtn = event.target.closest('[data-delete-expense]');
    if (delBtn) {
      const isPod = delBtn.dataset.expenseKind === 'pod';
      enqueue(async () => {
        const prompt = isPod
          ? 'Remove this pod cost? The pod will stay in Pod History.'
          : 'Remove this expense record?';
        if (!window.confirm(prompt)) return;
        currentState = isPod
          ? await deletePodPurchase(delBtn.dataset.deleteExpense)
          : await deleteExpense(delBtn.dataset.deleteExpense);
        applyRender(currentState);
        if (activeMonthModalKey && $('monthExpensesDialog').open) {
          renderMonthExpensesModal(currentState, activeMonthModalKey);
        }
        toast(isPod ? 'Pod cost removed.' : 'Expense removed.');
      });
    }
  };
  $('monthlyExpenseList').addEventListener('click', handleExpenseListClick);
  $('monthExpensesList').addEventListener('click', handleExpenseListClick);

  $('expenseDeleteBtn').addEventListener('click', () => {
    const editId = $('editExpenseId').value;
    if (!editId) return;
    const isPod = $('editExpenseKind').value === 'pod';
    enqueue(async () => {
      const prompt = isPod
        ? 'Remove this pod cost? The pod will stay in Pod History.'
        : 'Remove this expense record?';
      if (!window.confirm(prompt)) return;
      currentState = isPod
        ? await deletePodPurchase(editId)
        : await deleteExpense(editId);
      closeDialog($('expenseDialog'));
      applyRender(currentState);
      if (activeMonthModalKey && $('monthExpensesDialog').open) {
        renderMonthExpensesModal(currentState, activeMonthModalKey);
      }
      toast(isPod ? 'Pod cost removed.' : 'Expense removed.');
    });
  });

  $('podHistoryList').addEventListener('click', event => {
    const editPodBtn = event.target.closest('[data-edit-pod]');
    if (editPodBtn) {
      const pod = currentState?.pods.find(item => item.id === editPodBtn.dataset.editPod);
      if (!pod) return;
      const purchase = currentState?.podPurchases.find(item => item.podId === pod.id) ?? null;
      openEditPodDialog(currentState, pod, purchase);
      showDialog($('editPodDialog'), sameRow(event.currentTarget, editPodBtn, 'podRow'));
      playPodUndoCardIntro();
      enhanceHapticControls($('editPodDialog'));
      return;
    }
    const editLegacyBtn = event.target.closest('[data-edit-legacy-pod]');
    if (editLegacyBtn) {
      const index = Number(editLegacyBtn.dataset.editLegacyPod);
      const record = currentState?.legacy?.podHistory?.[index];
      if (!record) return;
      openEditLegacyPodDialog(index, record);
      showDialog($('editPodDialog'), sameRow(event.currentTarget, editLegacyBtn, 'podRow'));
      enhanceHapticControls($('editPodDialog'));
    }
  });

  $('podUndoButton').addEventListener('click', () => {
    const info = getPodUndoInfo(currentState, $('editPodId').value);
    if (!info || !$('editPodDialog').open) return;
    if (info.confirmText && !window.confirm(info.confirmText)) return;
    closeDialog($('editPodDialog'));
    window.scrollTo({ top: 0 });
    undoPodReplacement(info.podId);
  });

  $('editPodPuffsInput').addEventListener('input', () => {
    $('editPodPuffsEdited').value = '1';
  });

  $('editPodForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const kind = $('editPodKind').value;
      const puffsRaw = $('editPodPuffsInput').value.trim();
      const puffs = Number(puffsRaw);
      if (puffsRaw === '' || !Number.isSafeInteger(puffs) || puffs < 0 || puffs > 1000000) {
        throw new Error('Enter a whole puff count between 0 and 1,000,000.');
      }
      if (kind === 'legacy') {
        const index = Number($('editLegacyPodIndex').value);
        let dateValue = '';
        if (!$('editPodDateTimeField').hidden) {
          const dtVal = $('editPodReplacedInput').value;
          dateValue = dtVal === $('editPodOriginalDateInput').value && $('editPodOriginalEndedAt').value
            ? $('editPodOriginalEndedAt').value
            : (dtVal ? localInputToISO(dtVal) : '');
        } else {
          dateValue = $('editPodDateInput').value.trim();
        }
        const result = await editLegacyPod(index, { puffs, dateValue });
        currentState = result.state;
        closeDialog($('editPodDialog'));
        applyRender(currentState);
        toast('Imported pod updated.');
        return;
      }

      const podId = $('editPodId').value;
      const dtVal = $('editPodReplacedInput').value;
      const endedAtISO = dtVal === $('editPodOriginalDateInput').value && $('editPodOriginalEndedAt').value
        ? $('editPodOriginalEndedAt').value
        : localInputToISO(dtVal);
      const costRaw = $('editPodCostInput').value.trim();
      let costPaise = null;
      if (costRaw !== '') {
        const amount = Number(costRaw);
        if (!Number.isFinite(amount) || amount < 0 || amount > 1000000) {
          throw new Error('Enter a valid pod cost between ₹0 and ₹1,000,000.');
        }
        costPaise = Math.round(amount * 100);
      }
      const puffsEdited = $('editPodPuffsEdited').value === '1';
      const result = await editReplacedPod(podId, { finalPuffs: puffs, puffsEdited, endedAtISO, costPaise });
      currentState = result.state;
      closeDialog($('editPodDialog'));
      applyRender(currentState);
      scheduleSync();
      toast(result.movedCount > 0
        ? `Pod ${result.podNumber} updated (${result.movedCount} ${result.movedCount === 1 ? 'puff' : 'puffs'} reassigned).`
        : `Pod ${result.podNumber} updated.`);
    });
  });

  $('chartYearSpend').addEventListener('click', event => {
    const row = event.target.closest('[data-spend-month]');
    if (!row || !currentState) return;
    activeMonthModalKey = row.dataset.spendMonth;
    renderMonthExpensesModal(currentState, activeMonthModalKey);
    showDialog($('monthExpensesDialog'), sameRow(event.currentTarget, row, 'spendMonth'));
  });

  $('settingsForm').addEventListener('submit', event => {
    event.preventDefault();
    const hapticsEnabled = $('hapticsEnabledInput').checked;
    const soundEnabled = $('soundEnabledInput').checked;
    const playOnSilent = $('playOnSilentInput').checked;
    enqueue(async () => {
      currentState = await saveSettingsFromForm({
        dailyLimit: $('dailyLimitInput').value.trim(),
        defaultCost: $('defaultCostInput').value.trim(),
        monthlyBudget: $('monthlyBudgetInput').value.trim(),
        usualDailyPuffs: $('usualDailyPuffsInput').value.trim(),
        puffsPerPod: $('puffsPerPodInput').value.trim(),
        podNicotineMg: $('podNicotineMgInput').value.trim(),
        podVolumeMl: $('podVolumeMlInput').value.trim(),
        hapticsEnabled,
        soundEnabled,
        playOnSilent,
        syncUrl: $('syncUrlInput').value.trim(),
        syncToken: $('syncTokenInput').value.trim()
      });
      setPlayOnSilent(playOnSilent);
      closeDialog($('settingsDialog'));
      applyRender(currentState);
      toast('Settings saved.');
      if (isSyncConfigured(currentState)) performSync({ notify: false }).catch(() => {});
    });
  });

  $('tagLastPuffButton').addEventListener('click', () => {
    const target = currentState?.events.find(item => item.id === lastRecordedEventId);
    if (!target) return;
    openEditEntry(target);
    showDialog($('editDialog'), button('tagLastPuffButton'));
    enhanceHapticControls($('editDialog'));
  });

  $('cravingSosButton').addEventListener('click', () => {
    stopSosTimer();
    sosSecondsLeft = 60;
    $('sosPhase').textContent = getSosStepState(sosSecondsLeft).phase; // already there when the window opens
    showDialog($('sosDialog'));
    enhanceHapticControls($('sosDialog'));
    startSosTimer();
  });
  $('sosToggleButton').addEventListener('click', () => {
    if (sosRunning) stopSosTimer();
    else startSosTimer();
  });
  if ($('sosOkayButton')) {
    $('sosOkayButton').addEventListener('click', () => {
      stopSosTimer();
      closeDialog($('sosDialog'));
    });
  }
  $('sosDialog').addEventListener('close', stopSosTimer);

  const clearStoryTimer = () => {
    if (storyTimerId !== null) {
      window.clearTimeout(storyTimerId);
      storyTimerId = null;
    }
  };
  const scheduleStoryAdvance = (delayMs = storyRemainingMs) => {
    clearStoryTimer();
    if (prefersReducedMotion() || !$('storyDialog')?.open) return;
    storyRemainingMs = Math.max(80, delayMs);
    storyStepStartedAt = Date.now();
    $('storyShell')?.classList.remove('is-paused');
    storyTimerId = window.setTimeout(() => {
      if (storyIndex < storyCards.length - 1) showStoryCard(storyIndex + 1);
      else closeDialog($('storyDialog'));
    }, storyRemainingMs);
  };
  const showStoryCard = (index, { opening = false } = {}) => {
    if (!storyCards.length) return;
    const next = Math.max(0, Math.min(storyCards.length - 1, index));
    const direction = opening ? 0 : Math.sign(next - storyIndex);
    storyIndex = next;
    storyRemainingMs = STORY_DURATION_MS;
    renderStorySlide(storyPeriodTitle, storyCards, storyIndex, direction);
    scheduleStoryAdvance(STORY_DURATION_MS);
  };
  const playBtn = $('playStoryButton');
  if (playBtn) {
    playBtn.addEventListener('click', () => {
      if (!currentState) return;
      const story = getShownStory();
      if (!story?.cards.length) return;
      storyCards = story.cards;
      storyPeriodTitle = story.title;
      showDialog($('storyDialog'));
      enhanceHapticControls($('storyDialog'));
      showStoryCard(0, { opening: true });
    });
  }
  document.querySelectorAll('[data-story-kind]').forEach(button => {
    button.addEventListener('click', () => {
      setStoryKind(button.dataset.storyKind);
      syncHapticOverlays(hapticsOn());
    });
  });
  const storyStage = $('storyStage');
  if (storyStage) {
    storyStage.addEventListener('pointerdown', () => {
      if (!$('storyDialog')?.open) return;
      storyPointerDown = true;
      storyPointerDownAt = Date.now();
      if (!prefersReducedMotion() && storyTimerId !== null) {
        const elapsed = Date.now() - storyStepStartedAt;
        storyRemainingMs = Math.max(80, storyRemainingMs - elapsed);
        clearStoryTimer();
        $('storyShell')?.classList.add('is-paused');
      }
    });
    const finishStoryPointer = (event, cancelled = false) => {
      if (!storyPointerDown) return;
      storyPointerDown = false;
      if (cancelled || !$('storyDialog')?.open) return;
      const heldMs = Date.now() - storyPointerDownAt;
      if (heldMs < 300) {
        const rect = storyStage.getBoundingClientRect();
        const isLeft = (event.clientX - rect.left) < rect.width * 0.35;
        if (isLeft) showStoryCard(Math.max(0, storyIndex - 1));
        else if (storyIndex < storyCards.length - 1) showStoryCard(storyIndex + 1);
        else closeDialog($('storyDialog'));
      } else {
        scheduleStoryAdvance(storyRemainingMs);
      }
    };
    storyStage.addEventListener('pointerup', event => finishStoryPointer(event, false));
    storyStage.addEventListener('pointercancel', event => finishStoryPointer(event, true));
    storyStage.addEventListener('pointerleave', event => {
      if (storyPointerDown) finishStoryPointer(event, true);
    });
  }
  $('storyDialog')?.addEventListener('close', () => {
    clearStoryTimer();
    storyPointerDown = false;
    $('storyShell')?.classList.remove('is-paused');
  });

  $('quitPlanQuickButton').addEventListener('click', openQuitPlanEditor);
  $('adjustQuitPlanButton').addEventListener('click', openQuitPlanEditor);
  $('pauseQuitPlanButton').addEventListener('click', () => enqueue(async () => {
    const plan = currentState?.settings?.quitPlan;
    if (!plan) return;
    currentState = await updateQuitPlan({ ...plan, paused: !plan.paused });
    applyRender(currentState);
    scheduleSync();
    toast(currentState.settings.quitPlan.paused ? 'Quit plan paused.' : 'Quit plan resumed.');
  }));
  $('quitPlanForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const startDailyPuffs = Number($('planStartPuffsInput').value);
      const startDate = $('planStartDateInput').value;
      const quitDate = $('planQuitDateInput').value;
      if (!Number.isSafeInteger(startDailyPuffs) || startDailyPuffs < 1 || startDailyPuffs > 100000) throw new Error('Enter a starting puff count between 1 and 100,000.');
      if (!startDate || !quitDate || quitDate <= startDate) throw new Error('Quit date must be after the start date.');
      currentState = await updateQuitPlan({ enabled: true, paused: false, startDailyPuffs, startDate, quitDate });
      closeDialog($('quitPlanDialog'));
      applyRender(currentState);
      scheduleSync();
      toast('Step-down quit plan saved.');
    });
  });
  $('disableQuitPlanButton').addEventListener('click', () => enqueue(async () => {
    currentState = await updateQuitPlan(null);
    closeDialog($('quitPlanDialog'));
    applyRender(currentState);
    scheduleSync();
    toast('Step-down quit plan removed.');
  }));

  document.querySelectorAll('[data-compare-mode]').forEach(btn => {
    btn.addEventListener('click', () => setTrendMode(btn.dataset.compareMode, currentState));
  });

  // The window grows out of the bar or circle that was tapped.
  // After a few steps to other days, it shrinks into the one it shows, if that is on the chart too.
  const openDayDetail = (dateKey, sourceFor) => {
    if (!currentState || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return;
    showDay(dateKey);
    showDialog($('dayDetailDialog'), () => document.querySelector(sourceFor(getShownDay())));
    playDayDetailIntro();
    enhanceHapticControls($('dayDetailDialog'));
    triggerHaptic('light', hapticsOn(), { soundEnabled: soundOn(), playOnSilent: playOnSilentOn() });
  };
  const handleBarTap = event => {
    const dateKey = event.target.closest?.('[data-day-date]')?.dataset.dayDate;
    if (dateKey) openDayDetail(dateKey, day => `#chart7 [data-day-date="${day}"]`);
  };
  $('chart7').addEventListener('click', handleBarTap);
  $('chart7').addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleBarTap(event);
    }
  });

  // Single delegated handler for all 105 heat-map cells (no per-cell haptic overlays).
  $('heatmapGrid').addEventListener('click', event => {
    const dateKey = event.target.closest?.('[data-heatmap-date]')?.dataset.heatmapDate;
    if (dateKey) openDayDetail(dateKey, day => `#heatmapGrid [data-heatmap-date="${day}"]`);
  });

  const parseGroupIds = raw => {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string' && id) : [];
    } catch {
      return [];
    }
  };

  const handleEventListClick = event => {
    const editGroupBtn = event.target.closest('[data-edit-group]');
    if (editGroupBtn) {
      const ids = parseGroupIds(editGroupBtn.dataset.editGroup);
      if (!ids.length) return;
      const idSet = new Set(ids);
      const selected = currentState.events.filter(item => idSet.has(item.id));
      const group = groupPuffs(selected, currentState.pods)[0];
      if (!group) return;
      openEditGroup(group);
      showDialog($('editDialog'), sameRow(event.currentTarget, editGroupBtn, 'eventId'));
      enhanceHapticControls($('editDialog'));
      return;
    }
    const delGroupBtn = event.target.closest('[data-delete-group]');
    if (delGroupBtn) {
      const ids = parseGroupIds(delGroupBtn.dataset.deleteGroup);
      if (!ids.length) return;
      enqueue(async () => {
        if (!window.confirm(`Remove all ${ids.length} puffs in this group? Daily and lifetime counts will be recalculated.`)) return;
        currentState = await deleteGroupPuffEvents(ids);
        applyRender(currentState);
        scheduleSync();
        toast(`Removed ${ids.length} puffs.`);
      });
      return;
    }
    const editBtn = event.target.closest('[data-edit-event]');
    if (editBtn) {
      const puffEvent = currentState.events.find(item => item.id === editBtn.dataset.editEvent);
      if (!puffEvent) return;
      openEditEntry(puffEvent);
      showDialog($('editDialog'), sameRow(event.currentTarget, editBtn, 'eventId'));
      enhanceHapticControls($('editDialog'));
      return;
    }
    const delBtn = event.target.closest('[data-delete-event]');
    if (delBtn) {
      enqueue(async () => {
        if (!window.confirm('Delete this timestamped puff entry? The daily and lifetime counts will be recalculated.')) return;
        currentState = await deletePuffEvent(delBtn.dataset.deleteEvent);
        applyRender(currentState);
        scheduleSync();
        toast('Puff entry deleted.');
      });
    }
  };
  $('eventsList').addEventListener('click', handleEventListClick);
  $('allEventsList').addEventListener('click', handleEventListClick);

  $('editForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const groupIdsRaw = $('editGroupEventIds').value;
      const mood = $('editMoodSelect').value;
      const note = $('editNoteInput').value.trim();
      if (groupIdsRaw) {
        const ids = parseGroupIds(groupIdsRaw);
        currentState = await editGroupPuffEvents(ids, { mood, note });
        closeDialog($('editDialog'));
        applyRender(currentState);
        scheduleSync();
        toast(`Updated ${ids.length} puffs.`);
        return;
      }
      const eventId = $('editEventId').value;
      const timestamp = localInputToISO($('editTimestampInput').value);
      currentState = await editPuffEvent(eventId, timestamp, { mood, note });
      closeDialog($('editDialog'));
      applyRender(currentState);
      scheduleSync();
      toast('Puff entry updated.');
    });
  });

  $('deleteEventButton').addEventListener('click', () => enqueue(async () => {
    const groupIdsRaw = $('editGroupEventIds').value;
    if (groupIdsRaw) {
      const ids = parseGroupIds(groupIdsRaw);
      if (!window.confirm(`Remove all ${ids.length} puffs in this group? Daily and lifetime counts will be recalculated.`)) return;
      currentState = await deleteGroupPuffEvents(ids);
      closeDialog($('editDialog'));
      applyRender(currentState);
      scheduleSync();
      toast(`Removed ${ids.length} puffs.`);
      return;
    }
    const eventId = $('editEventId').value;
    if (!window.confirm('Delete this timestamped puff entry? The daily and lifetime counts will be recalculated.')) return;
    currentState = await deletePuffEvent(eventId);
    closeDialog($('editDialog'));
    applyRender(currentState);
    scheduleSync();
    toast('Puff entry deleted.');
  }));

  document.querySelectorAll('[data-close]').forEach(button => {
    button.addEventListener('click', () => closeDialog($(button.dataset.close)));
  });
  // The Escape key closes a window the same way as its Close button.
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.addEventListener('cancel', event => {
      if (event.target !== dialog) return;
      event.preventDefault();
      closeDialog(dialog);
    });
    const offerBack = bringBack => toast('Your changes weren\'t saved.', false, { onUndo: bringBack, undoLabel: 'Keep editing' });
    closeOnOutsideTap(dialog, offerBack);
    closeOnPullDown(dialog, offerBack);
    // Whatever waited behind the window can play now.
    dialog.addEventListener('close', () => {
      clearFieldErrors(dialog, false);
      if (dialog.contains($('toast'))) document.body.append($('toast'));
      playMoments();
      catchUpJars();
    });
  });

  $('exportJsonButton').addEventListener('click', () => enqueue(async () => {
    await exportJSON();
    currentState = await getState();
    applyRender(currentState);
    drawTick($('exportJsonButton').querySelector('span'));
    toast('JSON backup prepared. Save it to Files.');
  }));
  $('reminderExportButton').addEventListener('click', () => $('exportJsonButton').click());
  $('exportCsvButton').addEventListener('click', () => enqueue(async () => {
    await exportCSV();
    drawTick($('exportCsvButton').querySelector('span'));
    toast('CSV export prepared.');
  }));
  $('importButton').addEventListener('click', openFilePicker);
  $('welcomeImportButton').addEventListener('click', openFilePicker);
  $('importFileInput').addEventListener('change', event => {
    const file = event.target.files?.[0];
    if (file) enqueue(() => handleImportFile(file));
  });

  $('confirmForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      if (pendingRestoreKind === 'clean') {
        pendingRestoreKind = null;
        const { bytes } = await removeOldSnapshots();
        closeDialog($('confirmDialog'));
        await measureStorage();
        syncHapticOverlays(hapticsOn());
        toast(`🧹 ${formatBytes(bytes)} freed.`);
        return;
      }
      if (pendingRestoreKind === 'backup' && pendingRestore) {
        currentState = await restoreConfirmedBackup(pendingRestore);
        toast('Backup restored. Your previous data is in local recovery snapshots.');
      } else if (pendingRestoreKind === 'local') {
        currentState = await recoverLocalBackup();
        toast('Local recovery snapshot restored.');
      }
      pendingRestore = null;
      pendingRestoreKind = null;
      closeDialog($('confirmDialog'));
      applyRender(currentState);
    });
  });

  $('cleanStorageButton').addEventListener('click', async () => {
    try {
      const old = pickOldSnapshots(await listSnapshots()).length;
      if (!old) return;
      pendingRestoreKind = 'clean';
      pendingRestore = null;
      askToConfirm(['🧹 ', 'Storage', `Remove ${old} old ${old === 1 ? 'copy' : 'copies'}?`], `The newest ${KEPT_COPIES} stay, so you can still recover. Your puffs, pods and spending are not touched.`, 'Remove', button('cleanStorageButton'));
    } catch (error) {
      toast(error.message, true);
    }
  });

  $('repairButton').addEventListener('click', async () => {
    try {
      const snapshots = await listSnapshots();
      if (!snapshots.length) {
        toast('No local recovery snapshot is available yet.', true);
        return;
      }
      pendingRestoreKind = 'local';
      pendingRestore = null;
      askToConfirm(RESTORE, `Restore the most recent valid local recovery snapshot (${new Date(snapshots[0].createdAt).toLocaleString()})?`, 'Recover snapshot', button('repairButton'));
    } catch (error) {
      toast(error.message, true);
    }
  });
}

async function registerServiceWorker() {
  if (navigator.storage?.persist) {
    try { await navigator.storage.persist(); } catch { /* optional browser storage hint */ }
  }
  if (!('serviceWorker' in navigator)) return;
  try {
    serviceWorkerRegistration = await navigator.serviceWorker.register('./service-worker.js', { scope: './' });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadAfterControllerChange) window.location.reload();
    });
    if (serviceWorkerRegistration.waiting && navigator.serviceWorker.controller) showUpdateNotice();
    serviceWorkerRegistration.addEventListener('updatefound', () => {
      const installing = serviceWorkerRegistration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) showUpdateNotice();
      });
    });
  } catch (error) {
    console.warn('Offline app-shell registration failed:', error);
  }
}

function showUpdateNotice() {
  if (serviceWorkerRegistration?.waiting) showCard($('updateNotice'), true);
}

function applyWaitingUpdate() {
  const waiting = serviceWorkerRegistration?.waiting;
  if (!waiting) return;
  reloadAfterControllerChange = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

function leaveLaunchScreen() {
  const screen = $('launchScreen');
  if (!screen) return;
  screen.addEventListener('animationend', () => screen.remove());
  screen.classList.add('is-leaving');
}

async function boot() {
  bindViewportAndZoomGuards();
  bindStatusBarFrost();
  bindMiniHeader();
  bindEvents();
  bindFormErrors();
  bindSwipes();
  bindNavigation();
  initHaptics();
  const hapticsNote = $('hapticsSupportNote');
  if (hapticsNote && !isHapticsSupported()) {
    hapticsNote.textContent = 'Real-tap switch haptics on iPhone (iOS 17.4+) and vibration on Android.';
  }
  updateConnectionStatus();
  window.addEventListener('online', () => {
    updateConnectionStatus();
    performSync({ notify: false }).catch(() => {});
  });
  window.addEventListener('offline', () => {
    updateConnectionStatus();
    updateSyncStatusLabel(currentState);
  });
  $('applyUpdateButton').addEventListener('click', applyWaitingUpdate);
  await refreshState();
  leaveLaunchScreen();
  playOpening();
  syncRingSmokePause();
  const ringWrap = $('dailyRingWrap');
  if (ringWrap && 'IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      smokeInViewport = entries.some(entry => entry.isIntersecting);
      syncRingSmokePause();
    }, { threshold: 0.05 });
    observer.observe(ringWrap);
  }
  await registerServiceWorker();
  syncOnOpen().catch(() => {});
  window.setInterval(async () => {
    try {
      await refreshState();
      playMoments();
    } catch (error) { console.error(error); }
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    syncRingSmokePause();
    if (document.hidden) holdMoments();
    else refreshState().then(syncOnOpen).catch(error => toast(error.message, true));
  });
  window.addEventListener('focus', () => refreshState().then(syncOnOpen).catch(() => {}));
}

boot().catch(error => {
  console.error(error);
  leaveLaunchScreen();
  toast(error.message || 'Puff Tracker could not open its local database.', true);
  $('connectionStatus').querySelector('.status-words').textContent = 'Storage issue';
});
