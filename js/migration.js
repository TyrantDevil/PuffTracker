import { createDefaultState, localDateKey, makeId, mutateState, saveSnapshot, replaceStateSafely, validateAppState } from './database.js';

function safeCount(value, label) {
  if (value === undefined || value === null) return 0;
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} must be a whole number greater than or equal to zero.`);
  return value;
}

function validDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function fingerprint(value) {
  const input = canonical(value);
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `legacy-${(hash >>> 0).toString(16)}-${input.length}`;
}

export function parseLegacyJSON(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The selected JSON must contain an object.');
  const dailyTotals = {};
  const sourceHistory = input.daily_history ?? input.dailyHistory ?? {};
  if (sourceHistory !== null) {
    if (typeof sourceHistory !== 'object' || Array.isArray(sourceHistory)) throw new Error('daily_history must be an object of date-to-total values.');
    for (const [date, value] of Object.entries(sourceHistory)) {
      if (!validDateKey(date)) throw new Error(`Invalid date in daily_history: ${date}`);
      dailyTotals[date] = safeCount(value, `daily_history[${date}]`);
    }
  }
  const currentDate = input.date ?? localDateKey();
  if (!validDateKey(currentDate)) throw new Error('The date field must use YYYY-MM-DD format.');
  const dailyPuffs = safeCount(input.daily_puffs ?? input.dailyPuffs, 'daily_puffs');
  dailyTotals[currentDate] = Math.max(dailyTotals[currentDate] ?? 0, dailyPuffs);

  const lifetimeInput = input.lifetime_puffs ?? input.lifetimePuffs;
  const lifetimePuffs = lifetimeInput === undefined
    ? Object.values(dailyTotals).reduce((sum, value) => sum + value, 0)
    : safeCount(lifetimeInput, 'lifetime_puffs');
  const currentPodPuffs = safeCount(input.current_pod_puffs ?? input.currentPodPuffs, 'current_pod_puffs');
  const podsUsed = Math.max(1, safeCount(input.pods_used ?? input.podsUsed ?? 1, 'pods_used'));
  const podHistory = input.pod_history ?? input.podHistory ?? [];
  if (!Array.isArray(podHistory)) throw new Error('pod_history must be an array.');
  if (podHistory.length > 10000) throw new Error('The pod history is unexpectedly large.');

  return {
    fingerprint: fingerprint(input),
    legacy: { lifetimePuffs, dailyTotals, currentPodPuffs, podsUsed, podHistory: structuredSafeClone(podHistory) },
    sourceDate: currentDate
  };
}

function structuredSafeClone(value) {
  return JSON.parse(JSON.stringify(value));
}

export async function importLegacyObject(input) {
  const parsed = parseLegacyJSON(input);
  const { state, output } = await mutateState(draft => {
    if (draft.meta.importFingerprints.includes(parsed.fingerprint)) return { duplicate: true };
    draft.legacy.lifetimePuffs = Math.max(draft.legacy.lifetimePuffs, parsed.legacy.lifetimePuffs);
    draft.legacy.podsUsed = Math.max(draft.legacy.podsUsed, parsed.legacy.podsUsed);
    for (const [date, total] of Object.entries(parsed.legacy.dailyTotals)) {
      draft.legacy.dailyTotals[date] = Math.max(draft.legacy.dailyTotals[date] ?? 0, total);
    }
    const activePod = draft.pods.find(pod => pod.id === draft.activePodId);
    if (activePod) {
      activePod.basePuffs = Math.max(activePod.basePuffs, parsed.legacy.currentPodPuffs);
      activePod.number = Math.max(activePod.number, parsed.legacy.podsUsed);
    }
    const known = new Set(draft.legacy.podHistory.map(item => JSON.stringify(item)));
    for (const item of parsed.legacy.podHistory) {
      const key = JSON.stringify(item);
      if (!known.has(key)) {
        draft.legacy.podHistory.push(item);
        known.add(key);
      }
    }
    draft.meta.importFingerprints.push(parsed.fingerprint);
    return { duplicate: false, sourceDate: parsed.sourceDate };
  });
  if (!output.duplicate) await saveSnapshot(state, 'legacy-import');
  return { state, ...output };
}

export async function validateBackupObject(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('The selected JSON must contain an object.');
  if (input.appId === 'puff-tracker-backup' && input.schemaVersion === 1 && validateAppState(input.data)) {
    return { kind: 'backup', state: input.data };
  }
  if (input.appId === 'puff-tracker' && validateAppState(input)) {
    return { kind: 'backup', state: input };
  }
  return { kind: 'legacy', parsed: parseLegacyJSON(input), original: input };
}

export async function importJSONText(text, mode = 'merge') {
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { throw new Error('This file is not valid JSON. Your existing tracker data was not changed.'); }
  const validated = await validateBackupObject(parsed);
  if (validated.kind === 'legacy') return importLegacyObject(validated.original);
  if (mode !== 'replace') throw new Error('A Puff Tracker backup must be restored using the replace confirmation.');
  await replaceStateSafely(validated.state, 'backup-restore');
  return { state: validated.state, restored: true };
}
