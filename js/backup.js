import { getState, markBackupMade, replaceStateSafely, recoverFromSnapshot, saveSnapshot } from './database.js';
import { validateBackupObject, importLegacyObject } from './migration.js';

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function exportJSON() {
  const state = await markBackupMade();
  const backup = {
    appId: 'puff-tracker-backup',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    data: state
  };
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `puff-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`);
  return state;
}

function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function exportCSV() {
  const state = await getState();
  const rows = [['record_type', 'date', 'time', 'puff_count', 'pod_number', 'cost_inr', 'source']];
  for (const [date, total] of Object.entries(state.legacy.dailyTotals).sort(([a], [b]) => a.localeCompare(b))) {
    rows.push(['legacy_daily_total', date, '', total, '', '', 'Imported aggregate; no individual times']);
  }
  for (const event of state.events.slice().sort((a, b) => a.timestamp.localeCompare(b.timestamp))) {
    const pod = state.pods.find(item => item.id === event.podId);
    rows.push(['puff_event', event.localDate, new Date(event.timestamp).toLocaleTimeString(), 1, pod?.number ?? '', '', 'Timestamped event']);
  }
  for (const [index, legacyPod] of state.legacy.podHistory.entries()) {
    const record = legacyPod && typeof legacyPod === 'object' ? legacyPod : {};
    rows.push(['legacy_pod_history', record.changed_on ?? record.date ?? record.timestamp ?? '', '', record.puffs ?? record.puff_count ?? '', record.pod_number ?? record.podNumber ?? index + 1, '', 'Imported pod history; original fields preserved in JSON']);
  }
  for (const pod of state.pods.filter(item => item.endedAt)) {
    rows.push(['pod_replacement', pod.endedAt.slice(0, 10), pod.endedAt, pod.finalPuffs ?? '', pod.number, '', 'Recorded replacement']);
  }
  for (const purchase of state.podPurchases) {
    rows.push(['pod_purchase', purchase.localDate, purchase.purchasedAt, '', purchase.podNumber ?? '', (purchase.amountPaise / 100).toFixed(2), 'Recorded pod cost']);
  }
  for (const expense of (state.expenses ?? [])) {
    rows.push(['manual_expense', expense.localDate, expense.occurredAt, '', '', (expense.amountPaise / 100).toFixed(2), `${expense.category}: ${expense.note}`]);
  }
  const csv = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `puff-tracker-${new Date().toISOString().slice(0, 10)}.csv`);
  return state;
}

export async function importSelectedJSON(file, { replaceBackup = false } = {}) {
  if (!file) throw new Error('Choose a JSON file first.');
  if (file.size > 20 * 1024 * 1024) throw new Error('This JSON file is larger than 20 MB.');
  const text = await file.text();
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error('This file is not valid JSON. Your existing tracker data was not changed.'); }
  const validated = await validateBackupObject(parsed);
  if (validated.kind === 'backup') {
    if (!replaceBackup) return { kind: 'backup-needs-confirmation', state: validated.state };
    await replaceStateSafely(validated.state, 'backup-restore');
    return { kind: 'restored', state: validated.state };
  }
  await saveSnapshot(await getState(), 'before-legacy-merge');
  const result = await importLegacyObject(parsed);
  return { kind: result.duplicate ? 'duplicate' : 'legacy-imported', state: result.state };
}

export async function restoreConfirmedBackup(state) {
  await replaceStateSafely(state, 'backup-restore');
  return state;
}

export async function recoverLocalBackup() {
  return recoverFromSnapshot();
}
