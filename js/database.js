const testDatabaseToken = new URLSearchParams(globalThis.location?.search ?? '').get('testDb');
export const DB_NAME = /^pt-[0-9a-f]{32}$/i.test(testDatabaseToken ?? '')
  ? `puff-tracker-test-${testDatabaseToken}`
  : 'puff-tracker-local';
export const DB_VERSION = 1;
const MAIN_KEY = 'main';
const SNAPSHOT_LIMIT = 12;
export const KEPT_COPIES = 3;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function localDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function makeId(prefix = 'id') {
  const random = globalThis.crypto?.randomUUID?.()
    ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`;
}

export function createDefaultState() {
  const now = new Date().toISOString();
  return {
    appId: 'puff-tracker',
    schemaVersion: 1,
    createdAt: now,
    updatedAt: now,
    legacy: {
      lifetimePuffs: 0,
      dailyTotals: {},
      podHistory: [],
      podsUsed: 1
    },
    events: [],
    pods: [{ id: 'pod-initial', number: 1, basePuffs: 0, startedAt: null, endedAt: null, finalPuffs: null }],
    activePodId: 'pod-initial',
    podPurchases: [],
    expenses: [],
    settings: {
      dailyLimit: null,
      dailyLimitUpdatedAt: null,
      defaultPodCostPaise: null,
      monthlyBudgetPaise: null,
      usualDailyPuffs: null,
      puffsPerPod: 200,
      podNicotineMg: null,
      podVolumeMl: 0.7,
      quitPlan: null,
      hapticsEnabled: true,
      soundEnabled: true,
      playOnSilent: false,
      syncUrl: '',
      syncToken: ''
    },
    meta: {
      lastBackupAt: null,
      importFingerprints: [],
      migrationVersion: 1,
      unlockedBadges: [],
      budgetConfirmedMonth: null,
      budgetAlertedMonth: null,
      budgetAlertedLevels: [],
      lastSyncedAt: null,
      deletedEvents: []
    }
  };
}

function isIntegerAtLeastZero(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function normalizeStateShape(input) {
  const state = clone(input);
  if (!Array.isArray(state.expenses)) state.expenses = [];
  if (!state.settings || typeof state.settings !== 'object') state.settings = {};
  if (!Object.hasOwn(state.settings, 'monthlyBudgetPaise')) state.settings.monthlyBudgetPaise = null;
  if (!Object.hasOwn(state.settings, 'dailyLimit')) state.settings.dailyLimit = null;
  if (!Object.hasOwn(state.settings, 'dailyLimitUpdatedAt')) state.settings.dailyLimitUpdatedAt = null;
  if (!Object.hasOwn(state.settings, 'defaultPodCostPaise')) state.settings.defaultPodCostPaise = null;
  if (!Object.hasOwn(state.settings, 'usualDailyPuffs')) state.settings.usualDailyPuffs = null;
  if (!Object.hasOwn(state.settings, 'puffsPerPod') || !Number.isSafeInteger(state.settings.puffsPerPod) || state.settings.puffsPerPod < 1) state.settings.puffsPerPod = 200;
  if (!Object.hasOwn(state.settings, 'podNicotineMg')) state.settings.podNicotineMg = null;
  if (!Object.hasOwn(state.settings, 'podVolumeMl') || typeof state.settings.podVolumeMl !== 'number' || !Number.isFinite(state.settings.podVolumeMl) || state.settings.podVolumeMl <= 0) state.settings.podVolumeMl = 0.7;
  if (!Object.hasOwn(state.settings, 'quitPlan')) state.settings.quitPlan = null;
  if (!Object.hasOwn(state.settings, 'hapticsEnabled')) state.settings.hapticsEnabled = true;
  if (!Object.hasOwn(state.settings, 'soundEnabled')) state.settings.soundEnabled = true;
  if (!Object.hasOwn(state.settings, 'playOnSilent')) state.settings.playOnSilent = false;
  if (!Object.hasOwn(state.settings, 'syncUrl') || typeof state.settings.syncUrl !== 'string') state.settings.syncUrl = '';
  if (!Object.hasOwn(state.settings, 'syncToken') || typeof state.settings.syncToken !== 'string') state.settings.syncToken = '';
  if (!state.meta || typeof state.meta !== 'object') state.meta = { lastBackupAt: null, importFingerprints: [], migrationVersion: 1, unlockedBadges: [], budgetConfirmedMonth: null, budgetAlertedMonth: null, budgetAlertedLevels: [], lastSyncedAt: null, deletedEvents: [] };
  if (!Array.isArray(state.meta.unlockedBadges)) state.meta.unlockedBadges = [];
  if (!Object.hasOwn(state.meta, 'budgetConfirmedMonth')) state.meta.budgetConfirmedMonth = null;
  if (!Object.hasOwn(state.meta, 'budgetAlertedMonth')) state.meta.budgetAlertedMonth = null;
  if (!Array.isArray(state.meta.budgetAlertedLevels)) state.meta.budgetAlertedLevels = [];
  if (!Object.hasOwn(state.meta, 'lastSyncedAt')) state.meta.lastSyncedAt = null;
  if (!Array.isArray(state.meta.deletedEvents)) state.meta.deletedEvents = [];
  return state;
}

function isValidDateKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return candidate.getUTCFullYear() === year && candidate.getUTCMonth() === month - 1 && candidate.getUTCDate() === day;
}

export function validateAppState(state) {
  if (!state || typeof state !== 'object' || state.appId !== 'puff-tracker' || state.schemaVersion !== 1) return false;
  if (!state.legacy || !isIntegerAtLeastZero(state.legacy.lifetimePuffs) || !isIntegerAtLeastZero(state.legacy.podsUsed)) return false;
  if (!state.legacy.dailyTotals || typeof state.legacy.dailyTotals !== 'object' || Array.isArray(state.legacy.dailyTotals)) return false;
  if (!Array.isArray(state.legacy.podHistory) || !Array.isArray(state.events) || !Array.isArray(state.pods) || !Array.isArray(state.podPurchases)) return false;
  if (state.expenses !== undefined && !Array.isArray(state.expenses)) return false;
  if (state.events.length > 200000 || state.pods.length > 10000 || state.podPurchases.length > 100000 || state.legacy.podHistory.length > 10000 || (state.expenses?.length ?? 0) > 100000) return false;
  if (!state.settings || !state.meta || !Array.isArray(state.meta.importFingerprints) || !state.meta.importFingerprints.every(item => typeof item === 'string')) return false;
  if (!Number.isFinite(Date.parse(state.createdAt)) || !Number.isFinite(Date.parse(state.updatedAt))) return false;
  if (state.meta.lastBackupAt !== null && state.meta.lastBackupAt !== undefined && !Number.isFinite(Date.parse(state.meta.lastBackupAt))) return false;
  if (state.settings.dailyLimit !== null && !isIntegerAtLeastZero(state.settings.dailyLimit)) return false;
  if (state.settings.defaultPodCostPaise !== null && !isIntegerAtLeastZero(state.settings.defaultPodCostPaise)) return false;
  if (state.settings.monthlyBudgetPaise !== undefined && state.settings.monthlyBudgetPaise !== null && (!isIntegerAtLeastZero(state.settings.monthlyBudgetPaise) || state.settings.monthlyBudgetPaise > 1000000000)) return false;
  if (state.settings.usualDailyPuffs !== undefined && state.settings.usualDailyPuffs !== null && (!isIntegerAtLeastZero(state.settings.usualDailyPuffs) || state.settings.usualDailyPuffs > 100000)) return false;
  if (state.settings.puffsPerPod !== undefined && state.settings.puffsPerPod !== null && (!isIntegerAtLeastZero(state.settings.puffsPerPod) || state.settings.puffsPerPod < 1 || state.settings.puffsPerPod > 100000)) return false;
  if (state.settings.podNicotineMg !== undefined && state.settings.podNicotineMg !== null && (typeof state.settings.podNicotineMg !== 'number' || !Number.isFinite(state.settings.podNicotineMg) || state.settings.podNicotineMg < 0 || state.settings.podNicotineMg > 100)) return false;
  if (state.settings.podVolumeMl !== undefined && state.settings.podVolumeMl !== null && (typeof state.settings.podVolumeMl !== 'number' || !Number.isFinite(state.settings.podVolumeMl) || state.settings.podVolumeMl <= 0 || state.settings.podVolumeMl > 30)) return false;
  if (state.settings.quitPlan !== undefined && state.settings.quitPlan !== null) {
    const qp = state.settings.quitPlan;
    if (typeof qp !== 'object' || Array.isArray(qp)) return false;
    if (typeof qp.enabled !== 'boolean' || typeof qp.paused !== 'boolean') return false;
    if (!isValidDateKey(qp.startDate) || !isValidDateKey(qp.quitDate)) return false;
    if (!isIntegerAtLeastZero(qp.startDailyPuffs) || qp.startDailyPuffs < 1 || qp.startDailyPuffs > 100000) return false;
  }
  if (state.meta.unlockedBadges !== undefined && (!Array.isArray(state.meta.unlockedBadges) || !state.meta.unlockedBadges.every(item => typeof item === 'string'))) return false;
  if (state.settings.hapticsEnabled !== undefined && typeof state.settings.hapticsEnabled !== 'boolean') return false;
  if (state.settings.soundEnabled !== undefined && typeof state.settings.soundEnabled !== 'boolean') return false;
  if (state.settings.playOnSilent !== undefined && typeof state.settings.playOnSilent !== 'boolean') return false;
  if (state.settings.dailyLimitUpdatedAt !== undefined && state.settings.dailyLimitUpdatedAt !== null && !Number.isFinite(Date.parse(state.settings.dailyLimitUpdatedAt))) return false;
  if (state.settings.syncUrl !== undefined && (typeof state.settings.syncUrl !== 'string' || state.settings.syncUrl.length > 300)) return false;
  if (state.settings.syncToken !== undefined && (typeof state.settings.syncToken !== 'string' || state.settings.syncToken.length > 256)) return false;
  if (state.meta.lastSyncedAt !== undefined && state.meta.lastSyncedAt !== null && !Number.isFinite(Date.parse(state.meta.lastSyncedAt))) return false;
  if (state.meta.deletedEvents !== undefined && (!Array.isArray(state.meta.deletedEvents) || state.meta.deletedEvents.length > 2000 || !state.meta.deletedEvents.every(item => item && typeof item.id === 'string' && Number.isFinite(Date.parse(item.deletedAt))))) return false;
  if (state.meta.budgetConfirmedMonth !== undefined && state.meta.budgetConfirmedMonth !== null && typeof state.meta.budgetConfirmedMonth !== 'string') return false;
  if (state.meta.budgetAlertedMonth !== undefined && state.meta.budgetAlertedMonth !== null && typeof state.meta.budgetAlertedMonth !== 'string') return false;
  if (state.meta.budgetAlertedLevels !== undefined && (!Array.isArray(state.meta.budgetAlertedLevels) || !state.meta.budgetAlertedLevels.every(item => Number.isSafeInteger(item)))) return false;
  if (typeof state.activePodId !== 'string' || !state.pods.some(pod => pod && pod.id === state.activePodId)) return false;
  for (const [key, value] of Object.entries(state.legacy.dailyTotals)) {
    if (!isValidDateKey(key) || !isIntegerAtLeastZero(value)) return false;
  }
  const eventIds = new Set();
  for (const event of state.events) {
    if (!event || typeof event.id !== 'string' || eventIds.has(event.id) || typeof event.podId !== 'string') return false;
    eventIds.add(event.id);
    if (!Number.isFinite(Date.parse(event.timestamp)) || !Number.isFinite(Date.parse(event.createdAt))) return false;
    if (!isValidDateKey(event.localDate)) return false;
    if (event.mood !== undefined && event.mood !== null && (typeof event.mood !== 'string' || event.mood.length > 24)) return false;
    if (event.note !== undefined && event.note !== null && (typeof event.note !== 'string' || event.note.length > 180)) return false;
    if (event.updatedAt !== undefined && event.updatedAt !== null && !Number.isFinite(Date.parse(event.updatedAt))) return false;
  }
  const podIds = new Set();
  for (const pod of state.pods) {
    if (!pod || typeof pod.id !== 'string' || podIds.has(pod.id) || !isIntegerAtLeastZero(pod.number) || pod.number < 1 || !isIntegerAtLeastZero(pod.basePuffs)) return false;
    podIds.add(pod.id);
    if (pod.startedAt !== null && pod.startedAt !== undefined && !Number.isFinite(Date.parse(pod.startedAt))) return false;
    if (pod.endedAt !== null && pod.endedAt !== undefined && !Number.isFinite(Date.parse(pod.endedAt))) return false;
  }
  if (state.events.some(event => !podIds.has(event.podId))) return false;
  const purchaseIds = new Set();
  for (const purchase of state.podPurchases) {
    if (!purchase || typeof purchase.id !== 'string' || purchaseIds.has(purchase.id) || !isIntegerAtLeastZero(purchase.amountPaise) || !isValidDateKey(purchase.localDate)) return false;
    purchaseIds.add(purchase.id);
    if (purchase.purchasedAt && !Number.isFinite(Date.parse(purchase.purchasedAt))) return false;
  }
  const expenseIds = new Set();
  for (const expense of (state.expenses ?? [])) {
    if (!expense || typeof expense.id !== 'string' || expenseIds.has(expense.id) || typeof expense.category !== 'string' || !expense.category.trim() || expense.category.length > 48) return false;
    expenseIds.add(expense.id);
    if (!isIntegerAtLeastZero(expense.amountPaise) || expense.amountPaise === 0 || !isValidDateKey(expense.localDate)) return false;
    if (typeof expense.note !== 'string' || expense.note.length > 180) return false;
    if (!Number.isFinite(Date.parse(expense.occurredAt))) return false;
  }
  return true;
}

// What you have already seen, so each animation plays once: the day your streak was last shown (`streakDay`),
// badges still waiting for their moment on Today (`badges`) and to light up on Trends (`tiles`), and the
// amounts the jars last showed (`jars`). It only decides what to animate, so it stays out of the tracker
// state, backups and sync.
const SEEN_KEY = `${DB_NAME}-seen`;
let savedSeen = '';

export function readSeen() {
  let saved = null;
  try { saved = JSON.parse(globalThis.localStorage.getItem(SEEN_KEY)); } catch { /* storage is blocked or unreadable */ }
  const ids = value => (Array.isArray(value) ? value.filter(id => typeof id === 'string') : []);
  const isJar = jar => Number.isFinite(jar?.paise) && Number.isInteger(jar.coins) && jar.coins >= 0 && jar.coins <= 28
    && typeof jar.pill === 'string' && typeof jar.caption === 'string';
  const { money, saved: savings } = saved?.jars ?? {};
  return {
    streakDay: typeof saved?.streakDay === 'string' ? saved.streakDay : null,
    badges: ids(saved?.badges),
    tiles: ids(saved?.tiles),
    jars: isJar(money) && isJar(savings) ? { money, saved: savings } : null
  };
}

export function saveSeen(seen) {
  const text = JSON.stringify(seen);
  if (text === savedSeen) return;
  savedSeen = text;
  try { globalThis.localStorage.setItem(SEEN_KEY, text); } catch { /* it is only remembered until the app closes */ }
}

let dbPromise;
function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('IndexedDB is unavailable in this browser. Open Puff Tracker in Safari over HTTPS.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('state')) db.createObjectStore('state', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('snapshots')) db.createObjectStore('snapshots', { keyPath: 'id' });
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error || new Error('Could not open the local database.'));
    request.onblocked = () => reject(new Error('Another Puff Tracker tab is updating the database. Close other tabs and retry.'));
  });
  return dbPromise;
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Database request failed.'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error('Database transaction was cancelled.'));
    transaction.onerror = () => reject(transaction.error || new Error('Database transaction failed.'));
  });
}

async function readSnapshots(db) {
  const tx = db.transaction('snapshots', 'readonly');
  const done = transactionDone(tx);
  const records = await requestValue(tx.objectStore('snapshots').getAll());
  await done;
  return records.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

async function restoreSnapshot(db, snapshot) {
  const tx = db.transaction('state', 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore('state').put({ key: MAIN_KEY, value: snapshot.state });
  await done;
}

export async function getState() {
  const db = await openDB();
  const tx = db.transaction('state', 'readonly');
  const done = transactionDone(tx);
  const record = await requestValue(tx.objectStore('state').get(MAIN_KEY));
  await done;
  if (!record) {
    const state = createDefaultState();
    await writeInitialState(db, state);
    return state;
  }
  if (validateAppState(record.value)) {
    const normalized = normalizeStateShape(record.value);
    if (!Array.isArray(record.value.expenses)
      || !Object.hasOwn(record.value.settings, 'monthlyBudgetPaise')
      || !Object.hasOwn(record.value.settings, 'usualDailyPuffs')
      || !Object.hasOwn(record.value.settings, 'puffsPerPod')
      || !Object.hasOwn(record.value.settings, 'hapticsEnabled')) {
      await writeInitialState(db, normalized);
    }
    return normalized;
  }

  const snapshots = await readSnapshots(db);
  const safeSnapshot = snapshots.find(item => validateAppState(item.state));
  if (safeSnapshot) {
    const normalized = normalizeStateShape(safeSnapshot.state);
    await restoreSnapshot(db, { ...safeSnapshot, state: normalized });
    return normalized;
  }
  throw new Error('The local database record failed validation and no valid recovery snapshot was found. Import a JSON backup; existing data has not been intentionally overwritten.');
}

async function writeInitialState(db, state) {
  const tx = db.transaction('state', 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore('state').put({ key: MAIN_KEY, value: state });
  await done;
}

export async function mutateState(mutator) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('state', 'readwrite');
    const store = tx.objectStore('state');
    let resultingState;
    let output;
    const getRequest = store.get(MAIN_KEY);
    getRequest.onsuccess = () => {
      try {
        const stored = getRequest.result?.value ?? createDefaultState();
        if (!validateAppState(stored)) throw new Error('Local data failed validation. Please use Recover from local backup or import a JSON backup.');
        const draft = normalizeStateShape(stored);
        output = mutator(draft);
        draft.updatedAt = new Date().toISOString();
        if (!validateAppState(draft)) throw new Error('This change failed data validation and was not saved.');
        resultingState = draft;
        store.put({ key: MAIN_KEY, value: draft });
      } catch (error) {
        try { tx.abort(); } catch { /* transaction may already be inactive */ }
        reject(error);
      }
    };
    getRequest.onerror = () => reject(getRequest.error || new Error('Could not read Puff Tracker data.'));
    tx.oncomplete = () => resolve({ state: clone(resultingState), output });
    tx.onabort = () => reject(tx.error || new Error('The change was not saved.'));
    tx.onerror = () => reject(tx.error || new Error('The change was not saved.'));
  });
}

export async function saveSnapshot(state, reason = 'manual') {
  if (!validateAppState(state)) throw new Error('Cannot snapshot invalid data.');
  const db = await openDB();
  const record = { id: makeSnapshotId(), createdAt: new Date().toISOString(), reason, state: clone(state) };
  const tx = db.transaction('snapshots', 'readwrite');
  const done = transactionDone(tx);
  const store = tx.objectStore('snapshots');
  store.put(record);
  const allRequest = store.getAll();
  allRequest.onsuccess = () => {
    const all = allRequest.result.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    for (const stale of all.slice(SNAPSHOT_LIMIT)) store.delete(stale.id);
  };
  await done;
  return record;
}

function makeSnapshotId() {
  return `snapshot-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export async function replaceStateSafely(newState, reason = 'restore') {
  if (!validateAppState(newState)) throw new Error('The backup is not a valid Puff Tracker file. Nothing was changed.');
  try {
    const current = await getState();
    await saveSnapshot(current, `before-${reason}`);
  } catch (error) {
    // A user-confirmed valid restore is also the recovery path when the current record is damaged.
    // Do not overwrite silently: the caller must have chosen a validated backup explicitly.
    if (!String(error?.message || '').includes('failed validation') && !String(error?.message || '').includes('recovery snapshot')) throw error;
  }
  const db = await openDB();
  const tx = db.transaction('state', 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore('state').put({ key: MAIN_KEY, value: clone(newState) });
  await done;
  return clone(newState);
}

export async function listSnapshots() {
  const db = await openDB();
  return readSnapshots(db);
}

export async function recoverFromSnapshot() {
  const db = await openDB();
  const snapshots = await readSnapshots(db);
  const valid = snapshots.find(item => validateAppState(item.state));
  if (!valid) throw new Error('No valid local recovery snapshot is available yet. Export a backup or import your existing JSON file.');
  await restoreSnapshot(db, valid);
  return clone(valid.state);
}

export async function markBackupMade() {
  const result = await mutateState(state => {
    state.meta.lastBackupAt = new Date().toISOString();
    return state.meta.lastBackupAt;
  });
  await saveSnapshot(result.state, 'json-export');
  return result.state;
}

const bytesOf = value => new Blob([typeof value === 'string' ? value : JSON.stringify(value)]).size;

// The app's own files, kept so that it opens offline.
async function getAppBytes() {
  if (!globalThis.caches) return 0;
  let bytes = 0;
  for (const name of await caches.keys()) {
    if (!name.startsWith('puff-tracker-shell')) continue;
    const cache = await caches.open(name);
    for (const request of await cache.keys()) bytes += (await (await cache.match(request)).blob()).size;
  }
  return bytes;
}

// What the app keeps on this device, before the browser compresses any of it.
export async function getStorageUse() {
  const [state, snapshots, appBytes] = await Promise.all([getState(), listSnapshots(), getAppBytes()]);
  return { dataBytes: bytesOf(state), copies: snapshots.length, copyBytes: snapshots.reduce((sum, item) => sum + bytesOf(item), 0), appBytes };
}

// Which recovery copies to remove: all but the newest few that can really be restored.
export function pickOldSnapshots(snapshots, keep = KEPT_COPIES) {
  const newestFirst = snapshots.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const kept = new Set(newestFirst.filter(item => validateAppState(item.state)).slice(0, keep));
  return kept.size ? newestFirst.filter(item => !kept.has(item)) : [];
}

export async function removeOldSnapshots() {
  const old = pickOldSnapshots(await listSnapshots());
  const db = await openDB();
  const tx = db.transaction('snapshots', 'readwrite');
  const done = transactionDone(tx);
  for (const item of old) tx.objectStore('snapshots').delete(item.id);
  await done;
  return { removed: old.length, bytes: old.reduce((sum, item) => sum + bytesOf(item), 0) };
}

export async function getSnapshotStats() {
  const snapshots = await listSnapshots();
  return { count: snapshots.length, latest: snapshots[0]?.createdAt ?? null };
}
