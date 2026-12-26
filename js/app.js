import { DB_NAME, getState, listSnapshots } from './database.js';
import { recordPuff, undoLastPuff, changePod, editPuffEvent, deletePuffEvent, addExpense, deleteExpense } from './puff-engine.js';
import { exportJSON, exportCSV, importSelectedJSON, restoreConfirmedBackup, recoverLocalBackup } from './backup.js';
import { saveSettingsFromForm, showDialog, closeDialog } from './settings.js';
import { $, toast, renderApp, fillPodCost, openEditEntry, showMoreEvents, syncLimitPresets, triggerRingPulse, popRingEmoji, flashActionFeedback } from './ui.js';
import { getCounts, localInputToISO } from './statistics.js';
import { localDateKey } from './database.js';
import { initHaptics, isHapticsSupported, triggerHaptic } from './haptics.js';

let currentState = null;
let pendingRestore = null;
let pendingRestoreKind = null;
let serialQueue = Promise.resolve();
let serviceWorkerRegistration = null;
let reloadAfterControllerChange = false;

function enqueue(task) {
  serialQueue = serialQueue.then(task).catch(async error => {
    console.error(error);
    toast(error?.message || 'Something went wrong. No change was confirmed.', true);
    try { return await refreshState(); } catch { return null; }
  });
  return serialQueue;
}

async function refreshState() {
  currentState = await getState();
  renderApp(currentState);
  return currentState;
}

function closeAllDialogs() {
  document.querySelectorAll('dialog[open]').forEach(dialog => closeDialog(dialog));
}

function updateConnectionStatus() {
  const status = $('connectionStatus');
  const offline = !navigator.onLine;
  const testDatabase = DB_NAME.startsWith('puff-tracker-test-');
  status.classList.toggle('is-offline', offline);
  status.classList.toggle('is-test', testDatabase);
  status.lastChild.textContent = testDatabase
    ? (offline ? 'Test data · offline' : 'Isolated test data')
    : (offline ? 'Offline · local data' : 'Local only');
}

function setActiveNavigation(id) {
  document.querySelectorAll('[data-nav-target]').forEach(link => {
    const active = link.dataset.navTarget === id;
    link.classList.toggle('is-active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function bindNavigation() {
  const links = [...document.querySelectorAll('[data-nav-target]')];
  links.forEach(link => link.addEventListener('click', () => setActiveNavigation(link.dataset.navTarget)));
  if (!('IntersectionObserver' in window)) return;

  const observer = new IntersectionObserver(entries => {
    const visible = entries.filter(entry => entry.isIntersecting)
      .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
    if (visible) setActiveNavigation(visible.target.id);
  }, { rootMargin: '-12% 0px -65% 0px', threshold: [0, 0.15, 0.4, 0.7] });
  links.forEach(link => {
    const section = document.getElementById(link.dataset.navTarget);
    if (section) observer.observe(section);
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

async function handleImportFile(file) {
  const result = await importSelectedJSON(file);
  if (result.kind === 'backup-needs-confirmation') {
    pendingRestore = result.state;
    pendingRestoreKind = 'backup';
    $('confirmMessage').textContent = 'This Puff Tracker backup will replace the current tracker data. A recovery snapshot of your current data will be saved first.';
    $('confirmActionButton').textContent = 'Restore backup';
    showDialog($('confirmDialog'));
    return;
  }
  if (result.kind === 'legacy-imported') {
    toast('Legacy totals imported. No historical times were invented.');
  } else if (result.kind === 'duplicate') {
    toast('This legacy file was already imported; no duplicate totals were added.');
  } else if (result.kind === 'restored') {
    toast('Backup restored successfully.');
  }
  await refreshState();
}

function hapticsOn() {
  return currentState?.settings?.hapticsEnabled !== false;
}

function syncSettingsForm() {
  if (!currentState) return;
  $('dailyLimitInput').value = currentState.settings.dailyLimit ?? '';
  syncLimitPresets(currentState.settings.dailyLimit ?? 0);
  $('hapticsEnabledInput').checked = currentState.settings.hapticsEnabled !== false;
  $('defaultCostInput').value = currentState.settings.defaultPodCostPaise === null ? '' : (currentState.settings.defaultPodCostPaise / 100).toFixed(2);
  $('monthlyBudgetInput').value = currentState.settings.monthlyBudgetPaise == null ? '' : (currentState.settings.monthlyBudgetPaise / 100).toFixed(2);
}

function openSettings({ focusLimit = false } = {}) {
  syncSettingsForm();
  showDialog($('settingsDialog'));
  if (focusLimit) {
    const input = $('dailyLimitInput');
    if (input) {
      input.focus();
      input.select?.();
    }
  }
}

function openLimitSettings() {
  openSettings({ focusLimit: true });
}

function bindEvents() {
  // Unified haptic feedback for every button/tab press across the app.
  // Runs synchronously inside the click gesture so iOS Safari Taptic works reliably.
  document.addEventListener('click', event => {
    const recordButton = event.target.closest('[data-record-puff]');
    if (recordButton) {
      const limit = currentState?.settings?.dailyLimit ?? null;
      const projectedToday = currentState ? getCounts(currentState).today + 1 : 1;
      const hitLimit = Boolean(limit && projectedToday === limit);
      const overLimit = Boolean(limit && projectedToday > limit);
      triggerHaptic(hitLimit || overLimit ? 'limit' : 'puff', hapticsOn());
      triggerRingPulse();
      const poppedEmoji = popRingEmoji();

      enqueue(async () => {
        currentState = await recordPuff();
        renderApp(currentState);
        const updatedToday = getCounts(currentState).today;
        if (limit && updatedToday === limit) {
          flashActionFeedback(`${poppedEmoji ?? ''} Daily limit of ${limit.toLocaleString()} reached`.trim());
          toast(`Daily limit of ${limit.toLocaleString()} reached.`);
        } else if (limit && updatedToday > limit) {
          flashActionFeedback(`${poppedEmoji ?? ''} ${(updatedToday - limit).toLocaleString()} over daily limit`.trim());
        } else {
          flashActionFeedback(`${poppedEmoji ?? '✓'} +1 puff saved on this device`);
        }
      });
      return;
    }

    const control = event.target.closest('button, a[data-nav-target]');
    if (!control || control.disabled) return;
    // Skip controls that already provide their own custom semantic haptic pulse.
    if (control.id === 'undoButton' || control.id === 'deleteEventButton' || control.hasAttribute('data-delete-expense')) {
      triggerHaptic('undo', hapticsOn());
      return;
    }
    if (control.hasAttribute('data-limit-preset')) {
      triggerHaptic('light', $('hapticsEnabledInput').checked);
      return;
    }
    if (control.type === 'submit') {
      if (control.closest('#settingsForm')) {
        triggerHaptic('success', $('hapticsEnabledInput').checked);
      } else {
        triggerHaptic('medium', hapticsOn());
      }
      return;
    }
    if (control.classList.contains('primary-button') || control.classList.contains('small-primary')) {
      triggerHaptic('medium', hapticsOn());
      return;
    }
    triggerHaptic('tap', hapticsOn());
  });

  $('undoButton').addEventListener('click', () => {
    if (!currentState?.events.length) return;
    enqueue(async () => {
      if (!window.confirm('Undo the most recently recorded puff?')) return;
      const result = await undoLastPuff();
      currentState = result.state;
      renderApp(currentState);
      toast(result.removed ? 'Last puff entry undone.' : 'There are no timestamped puff entries to undo.');
    });
  });

  $('changePodButton').addEventListener('click', () => {
    fillPodCost(currentState);
    showDialog($('podDialog'));
  });

  $('podForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const cost = moneyToPaise($('podCostInput').value.trim());
      const result = await changePod(cost);
      currentState = result.state;
      closeDialog($('podDialog'));
      renderApp(currentState);
      toast(`Pod ${result.newPodNumber} started. Pod ${result.oldPodNumber} archived at ${result.finalPuffs} puffs.`);
    });
  });

  $('settingsButton').addEventListener('click', () => openSettings());
  $('limitChipButton').addEventListener('click', openLimitSettings);
  $('ringStatusButton').addEventListener('click', openLimitSettings);
  $('budgetSettingsButton').addEventListener('click', () => openSettings());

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
    if (event.target.checked) triggerHaptic('light', true);
  });

  $('addExpenseButton').addEventListener('click', () => {
    $('expenseForm').reset();
    $('expenseDateInput').value = localDateKey();
    showDialog($('expenseDialog'));
  });

  $('expenseForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const amount = Number($('expenseAmountInput').value);
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) throw new Error('Enter an amount between ₹0.01 and ₹1,000,000.');
      currentState = await addExpense({
        amountPaise: Math.round(amount * 100),
        category: $('expenseCategoryInput').value,
        localDate: $('expenseDateInput').value,
        note: $('expenseNoteInput').value.trim()
      });
      closeDialog($('expenseDialog'));
      renderApp(currentState);
      toast('Expense added to this month’s spending.');
    });
  });

  $('monthlyExpenseList').addEventListener('click', event => {
    const button = event.target.closest('[data-delete-expense]');
    if (!button) return;
    enqueue(async () => {
      if (!window.confirm('Remove this expense record?')) return;
      currentState = await deleteExpense(button.dataset.deleteExpense);
      renderApp(currentState);
      toast('Expense removed.');
    });
  });
  $('settingsForm').addEventListener('submit', event => {
    event.preventDefault();
    const hapticsEnabled = $('hapticsEnabledInput').checked;
    enqueue(async () => {
      currentState = await saveSettingsFromForm({
        dailyLimit: $('dailyLimitInput').value.trim(),
        defaultCost: $('defaultCostInput').value.trim(),
        monthlyBudget: $('monthlyBudgetInput').value.trim(),
        hapticsEnabled
      });
      closeDialog($('settingsDialog'));
      renderApp(currentState);
      toast('Settings saved.');
    });
  });

  $('showMoreEventsButton').addEventListener('click', () => {
    if (currentState) showMoreEvents(currentState);
  });

  $('eventsList').addEventListener('click', event => {
    const button = event.target.closest('[data-edit-event]');
    if (!button) return;
    const puffEvent = currentState.events.find(item => item.id === button.dataset.editEvent);
    if (!puffEvent) return;
    openEditEntry(puffEvent);
    showDialog($('editDialog'));
  });

  $('editForm').addEventListener('submit', event => {
    event.preventDefault();
    enqueue(async () => {
      const eventId = $('editEventId').value;
      const timestamp = localInputToISO($('editTimestampInput').value);
      currentState = await editPuffEvent(eventId, timestamp);
      closeDialog($('editDialog'));
      renderApp(currentState);
      toast('Puff entry time updated.');
    });
  });

  $('deleteEventButton').addEventListener('click', () => enqueue(async () => {
    const eventId = $('editEventId').value;
    if (!window.confirm('Delete this timestamped puff entry? The daily and lifetime counts will be recalculated.')) return;
    currentState = await deletePuffEvent(eventId);
    closeDialog($('editDialog'));
    renderApp(currentState);
    toast('Puff entry deleted.');
  }));

  document.querySelectorAll('[data-close]').forEach(button => {
    button.addEventListener('click', () => closeDialog($(button.dataset.close)));
  });

  $('exportJsonButton').addEventListener('click', () => enqueue(async () => {
    await exportJSON();
    currentState = await getState();
    renderApp(currentState);
    toast('JSON backup prepared. Save it to Files.');
  }));
  $('reminderExportButton').addEventListener('click', () => $('exportJsonButton').click());
  $('exportCsvButton').addEventListener('click', () => enqueue(async () => {
    await exportCSV();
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
      renderApp(currentState);
    });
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
      $('confirmMessage').textContent = `Restore the most recent valid local recovery snapshot (${new Date(snapshots[0].createdAt).toLocaleString()})? A copy of the current valid data will be retained where possible.`;
      $('confirmActionButton').textContent = 'Recover snapshot';
      showDialog($('confirmDialog'));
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
  if (serviceWorkerRegistration?.waiting) $('updateNotice').hidden = false;
}

function applyWaitingUpdate() {
  const waiting = serviceWorkerRegistration?.waiting;
  if (!waiting) return;
  reloadAfterControllerChange = true;
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

async function boot() {
  initHaptics();
  const hapticsNote = $('hapticsSupportNote');
  if (hapticsNote && !isHapticsSupported()) {
    hapticsNote.textContent = 'Haptics work on iPhone Safari (iOS 17.4+) and Android devices that support vibration.';
  }
  bindEvents();
  bindNavigation();
  updateConnectionStatus();
  window.addEventListener('online', updateConnectionStatus);
  window.addEventListener('offline', updateConnectionStatus);
  $('applyUpdateButton').addEventListener('click', applyWaitingUpdate);
  await refreshState();
  await registerServiceWorker();
  window.setInterval(async () => {
    try { await refreshState(); } catch (error) { console.error(error); }
  }, 30000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshState().catch(error => toast(error.message, true));
  });
  window.addEventListener('focus', () => refreshState().catch(() => {}));
}

boot().catch(error => {
  console.error(error);
  toast(error.message || 'Puff Tracker could not open its local database.', true);
  $('connectionStatus').textContent = 'Storage issue';
});
