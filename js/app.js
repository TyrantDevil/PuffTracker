import { DB_NAME, getState, listSnapshots } from './database.js';
import { recordPuff, undoLastPuff, changePod, editPuffEvent, deletePuffEvent, addExpense, deleteExpense } from './puff-engine.js';
import { exportJSON, exportCSV, importSelectedJSON, restoreConfirmedBackup, recoverLocalBackup } from './backup.js';
import { saveSettingsFromForm, showDialog, closeDialog } from './settings.js';
import { $, toast, renderApp, fillPodCost, openEditEntry, showMoreEvents } from './ui.js';
import { localInputToISO } from './statistics.js';
import { localDateKey } from './database.js';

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

function bindEvents() {
  // Both the dashboard and the fixed tab-bar action go through one delegated listener.
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-record-puff]');
    if (!button) return;
    enqueue(async () => {
      currentState = await recordPuff();
      renderApp(currentState);
      toast('Puff entry saved on this device.');
    });
  });

  $('undoButton').addEventListener('click', () => enqueue(async () => {
    if (!currentState?.events.length) return;
    if (!window.confirm('Undo the most recently recorded puff?')) return;
    const result = await undoLastPuff();
    currentState = result.state;
    renderApp(currentState);
    toast(result.removed ? 'Last puff entry undone.' : 'There are no timestamped puff entries to undo.');
  }));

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

  $('settingsButton').addEventListener('click', () => showDialog($('settingsDialog')));
  $('budgetSettingsButton').addEventListener('click', () => showDialog($('settingsDialog')));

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
    enqueue(async () => {
      currentState = await saveSettingsFromForm({ dailyLimit: $('dailyLimitInput').value.trim(), defaultCost: $('defaultCostInput').value.trim(), monthlyBudget: $('monthlyBudgetInput').value.trim() });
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
