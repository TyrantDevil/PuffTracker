import { getState, localDateKey, makeId, mutateState, saveSnapshot } from './database.js';
import { getActivePod, getCurrentPodPuffs } from './statistics.js';
import { findActivePodIdForTimestamp } from './sync.js';

function adjustReplacedPodPuffs(pods, podId, delta, nowISO = new Date().toISOString()) {
  if (!podId || !delta || !Array.isArray(pods)) return;
  const pod = pods.find(item => item.id === podId);
  if (!pod || !pod.endedAt) return;
  pod.finalPuffs = Math.max(0, (pod.finalPuffs ?? 0) + delta);
  pod.updatedAt = nowISO;
}

function recordDeletedEvent(state, id) {
  if (!id) return;
  if (!Array.isArray(state.meta.deletedEvents)) state.meta.deletedEvents = [];
  const deletedAt = new Date().toISOString();
  state.meta.deletedEvents = state.meta.deletedEvents.filter(item => item.id !== id);
  state.meta.deletedEvents.push({ id, deletedAt });
  if (state.meta.deletedEvents.length > 500) {
    state.meta.deletedEvents = state.meta.deletedEvents.slice(-500);
  }
}

export async function recordPuff() {
  const nowISO = new Date().toISOString();
  const event = {
    id: makeId('puff'),
    timestamp: nowISO,
    createdAt: nowISO,
    updatedAt: nowISO,
    localDate: localDateKey(),
    podId: null
  };
  const result = await mutateState(state => {
    event.podId = state.activePodId;
    state.events.push(event);
    return event.id;
  });
  if (result.state.events.length === 1 || result.state.events.length % 25 === 0) {
    try { await saveSnapshot(result.state, 'periodic-event-checkpoint'); } catch (error) { console.warn('Periodic recovery snapshot was not created:', error); }
  }
  return result.state;
}

export function applyUndoLastPuff(state, nowISO = new Date().toISOString()) {
  if (!state.events.length) return { removed: null };
  const latest = state.events.reduce((best, event) => !best || Date.parse(event.createdAt) > Date.parse(best.createdAt) ? event : best, null);
  state.events = state.events.filter(event => event.id !== latest.id);
  adjustReplacedPodPuffs(state.pods, latest.podId, -1, nowISO);
  recordDeletedEvent(state, latest.id);
  return { removed: latest.id };
}

export async function undoLastPuff() {
  try { await saveSnapshot(await getState(), 'before-undo'); } catch (error) { console.warn('Pre-undo snapshot was not created:', error); }
  const result = await mutateState(state => applyUndoLastPuff(state));
  return { state: result.state, removed: result.output.removed };
}

export function applyEditPuffEvent(state, eventId, timestampISO, { mood = undefined, note = undefined } = {}, nowISO = new Date().toISOString()) {
  const event = state.events.find(item => item.id === eventId);
  if (!event) throw new Error('This puff entry no longer exists. Refresh the list and try again.');
  const parsed = new Date(timestampISO);
  if (Number.isNaN(parsed.getTime())) throw new Error('Choose a valid date and time.');
  const nextTimestamp = parsed.toISOString();
  const nextPodId = findActivePodIdForTimestamp(state.pods, nextTimestamp, event.podId);
  if (nextPodId && nextPodId !== event.podId) {
    adjustReplacedPodPuffs(state.pods, event.podId, -1, nowISO);
    event.podId = nextPodId;
    adjustReplacedPodPuffs(state.pods, nextPodId, 1, nowISO);
  }
  event.timestamp = nextTimestamp;
  event.localDate = localDateKey(parsed);
  event.updatedAt = nowISO;
  if (mood !== undefined) {
    const cleaned = typeof mood === 'string' ? mood.trim().slice(0, 24) : '';
    if (cleaned) event.mood = cleaned;
    else delete event.mood;
  }
  if (note !== undefined) {
    const cleaned = typeof note === 'string' ? note.trim().slice(0, 180) : '';
    if (cleaned) event.note = cleaned;
    else delete event.note;
  }
  return event.id;
}

export async function editPuffEvent(eventId, timestampISO, options = {}) {
  try { await saveSnapshot(await getState(), 'before-event-edit'); } catch (error) { console.warn('Pre-edit snapshot was not created:', error); }
  const result = await mutateState(state => applyEditPuffEvent(state, eventId, timestampISO, options));
  return result.state;
}

export function applyDeletePuffEvent(state, eventId, nowISO = new Date().toISOString()) {
  const target = state.events.find(item => item.id === eventId);
  if (!target) throw new Error('This puff entry no longer exists.');
  state.events = state.events.filter(item => item.id !== eventId);
  adjustReplacedPodPuffs(state.pods, target.podId, -1, nowISO);
  recordDeletedEvent(state, eventId);
  return true;
}

export async function deletePuffEvent(eventId) {
  try { await saveSnapshot(await getState(), 'before-event-delete'); } catch (error) { console.warn('Pre-delete snapshot was not created:', error); }
  const result = await mutateState(state => applyDeletePuffEvent(state, eventId));
  return result.state;
}

export async function editGroupPuffEvents(eventIds, { mood = undefined, note = undefined } = {}) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) throw new Error('No puff entries selected.');
  const idSet = new Set(eventIds.filter(id => typeof id === 'string' && id));
  if (!idSet.size) throw new Error('No valid puff entries selected.');
  try { await saveSnapshot(await getState(), 'before-event-edit'); } catch (error) { console.warn('Pre-edit snapshot was not created:', error); }
  const result = await mutateState(state => {
    const nowISO = new Date().toISOString();
    let updatedCount = 0;
    for (const event of state.events) {
      if (!idSet.has(event.id)) continue;
      event.updatedAt = nowISO;
      if (mood !== undefined) {
        const cleaned = typeof mood === 'string' ? mood.trim().slice(0, 24) : '';
        if (cleaned) event.mood = cleaned;
        else delete event.mood;
      }
      if (note !== undefined) {
        const cleaned = typeof note === 'string' ? note.trim().slice(0, 180) : '';
        if (cleaned) event.note = cleaned;
        else delete event.note;
      }
      updatedCount += 1;
    }
    if (!updatedCount) throw new Error('These puff entries no longer exist. Refresh the list and try again.');
    return updatedCount;
  });
  return result.state;
}

export function applyDeleteGroupPuffEvents(state, eventIds, nowISO = new Date().toISOString()) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) throw new Error('No puff entries selected.');
  const idSet = new Set(eventIds.filter(id => typeof id === 'string' && id));
  if (!idSet.size) throw new Error('No valid puff entries selected.');
  const removedEvents = [];
  state.events = state.events.filter(item => {
    if (idSet.has(item.id)) {
      removedEvents.push(item);
      return false;
    }
    return true;
  });
  if (!removedEvents.length) throw new Error('These puff entries no longer exist.');
  for (const ev of removedEvents) {
    adjustReplacedPodPuffs(state.pods, ev.podId, -1, nowISO);
    recordDeletedEvent(state, ev.id);
  }
  return removedEvents.length;
}

export async function deleteGroupPuffEvents(eventIds) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) throw new Error('No puff entries selected.');
  const idSet = new Set(eventIds.filter(id => typeof id === 'string' && id));
  if (!idSet.size) throw new Error('No valid puff entries selected.');
  try { await saveSnapshot(await getState(), 'before-event-delete'); } catch (error) { console.warn('Pre-delete snapshot was not created:', error); }
  const result = await mutateState(state => applyDeleteGroupPuffEvents(state, eventIds));
  return result.state;
}

export async function changePod(costPaise = null) {
  try { await saveSnapshot(await getState(), 'before-pod-replacement'); } catch (error) { console.warn('Pre-replacement snapshot was not created:', error); }
  const result = await mutateState(state => {
    const oldPod = getActivePod(state);
    if (!oldPod) throw new Error('No active pod was found.');
    const finalPuffs = getCurrentPodPuffs(state);
    const now = new Date();
    oldPod.endedAt = now.toISOString();
    oldPod.finalPuffs = finalPuffs;
    oldPod.updatedAt = now.toISOString();
    const appliedCost = costPaise;
    const newPod = {
      id: makeId('pod'),
      number: oldPod.number + 1,
      basePuffs: 0,
      startedAt: now.toISOString(),
      endedAt: null,
      finalPuffs: null,
      updatedAt: now.toISOString()
    };
    state.pods.push(newPod);
    state.activePodId = newPod.id;
    if (Number.isSafeInteger(appliedCost) && appliedCost > 0) {
      state.podPurchases.push({
        id: makeId('purchase'),
        podId: newPod.id,
        podNumber: newPod.number,
        amountPaise: appliedCost,
        purchasedAt: now.toISOString(),
        localDate: localDateKey(now)
      });
    }
    return { oldPodId: oldPod.id, oldPodNumber: oldPod.number, finalPuffs, newPodNumber: newPod.number, purchaseRecorded: Number.isSafeInteger(appliedCost) && appliedCost > 0 };
  });
  return { state: result.state, ...result.output };
}

function validateCalendarDateKey(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error('Choose a valid date.');
  }
  const [year, month, day] = date.split('-').map(Number);
  const check = new Date(year, month - 1, day);
  if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) {
    throw new Error('Choose a valid date.');
  }
  return date;
}

export function applyEditReplacedPod(state, podId, {
  finalPuffs = undefined,
  puffsEdited = undefined,
  endedAtISO = undefined,
  costPaise = undefined,
  nowISO = new Date().toISOString()
} = {}) {
  const sortedPods = state.pods.slice().sort((a, b) => a.number - b.number);
  const idx = sortedPods.findIndex(item => item.id === podId);
  if (idx < 0) throw new Error('This pod record no longer exists.');
  const pod = sortedPods[idx];
  if (!pod.endedAt) throw new Error('Only replaced pods can be edited from Pod History.');
  const nextPod = sortedPods[idx + 1] ?? null;

  if (finalPuffs !== undefined && finalPuffs !== null) {
    if (!Number.isSafeInteger(finalPuffs) || finalPuffs < 0 || finalPuffs > 1000000) {
      throw new Error('Enter a whole puff count between 0 and 1,000,000.');
    }
  }

  const nowMs = Date.parse(nowISO);
  const oldEndedMs = Date.parse(pod.endedAt);
  let newEndedMs = oldEndedMs;
  let newEndedISO = pod.endedAt;

  if (endedAtISO !== undefined && endedAtISO !== null && endedAtISO !== '') {
    const parsedMs = Date.parse(endedAtISO);
    if (!Number.isFinite(parsedMs)) throw new Error('Choose a valid replaced date and time.');
    if (parsedMs > nowMs) throw new Error('Replaced date and time cannot be in the future.');
    if (pod.startedAt !== null && pod.startedAt !== undefined && parsedMs <= Date.parse(pod.startedAt)) {
      throw new Error('Replaced date and time must be after this pod started.');
    }
    if (nextPod && nextPod.endedAt && parsedMs >= Date.parse(nextPod.endedAt)) {
      throw new Error('Replaced date and time must be before the next pod was replaced.');
    }
    newEndedMs = parsedMs;
    newEndedISO = new Date(parsedMs).toISOString();
  }

  if (costPaise !== undefined && costPaise !== null && costPaise !== 0) {
    if (!Number.isSafeInteger(costPaise) || costPaise < 0 || costPaise > 100000000) {
      throw new Error('Enter a pod cost between ₹0 and ₹1,000,000.');
    }
  }

  let podDelta = 0;
  let nextPodDelta = 0;
  let movedCount = 0;

  if (newEndedMs !== oldEndedMs) {
    pod.endedAt = newEndedISO;
    if (nextPod) {
      nextPod.startedAt = newEndedISO;
      nextPod.updatedAt = nowISO;
    }
    for (const ev of state.events) {
      const ts = Date.parse(ev.timestamp);
      if (!Number.isFinite(ts)) continue;
      if (nextPod && ev.podId === pod.id && ts >= newEndedMs) {
        ev.podId = nextPod.id;
        ev.updatedAt = nowISO;
        podDelta -= 1;
        nextPodDelta += 1;
        movedCount += 1;
      } else if (nextPod && ev.podId === nextPod.id && ts < newEndedMs) {
        ev.podId = pod.id;
        ev.updatedAt = nowISO;
        nextPodDelta -= 1;
        podDelta += 1;
        movedCount += 1;
      }
    }
    if (nextPod && nextPod.endedAt && nextPodDelta !== 0) {
      nextPod.finalPuffs = Math.max(0, (nextPod.finalPuffs ?? 0) + nextPodDelta);
      nextPod.updatedAt = nowISO;
    }
  }

  const typedWins = puffsEdited === true
    || (puffsEdited === undefined && finalPuffs !== undefined && finalPuffs !== null && finalPuffs !== pod.finalPuffs);
  if (typedWins && finalPuffs !== undefined && finalPuffs !== null) {
    pod.finalPuffs = finalPuffs;
  } else if (podDelta !== 0) {
    pod.finalPuffs = Math.max(0, (pod.finalPuffs ?? 0) + podDelta);
  }
  pod.updatedAt = nowISO;

  if (costPaise !== undefined) {
    if (costPaise === null || costPaise === 0) {
      state.podPurchases = state.podPurchases.filter(item => item.podId !== pod.id);
    } else {
      const existing = state.podPurchases.find(item => item.podId === pod.id);
      if (existing) {
        existing.amountPaise = costPaise;
        existing.updatedAt = nowISO;
      } else {
        const baseISO = pod.startedAt || pod.endedAt || nowISO;
        state.podPurchases.push({
          id: makeId('purchase'),
          podId: pod.id,
          podNumber: pod.number,
          amountPaise: costPaise,
          purchasedAt: baseISO,
          localDate: localDateKey(new Date(baseISO)),
          updatedAt: nowISO
        });
      }
    }
  }

  return { podId: pod.id, podNumber: pod.number, finalPuffs: pod.finalPuffs, movedCount };
}

export async function editReplacedPod(podId, options = {}) {
  try { await saveSnapshot(await getState(), 'before-pod-edit'); } catch (error) { console.warn('Pre-edit pod snapshot was not created:', error); }
  const result = await mutateState(state => applyEditReplacedPod(state, podId, options));
  return { state: result.state, ...result.output };
}

function podTotal(state, pod) {
  if (Number.isSafeInteger(pod.finalPuffs)) return pod.finalPuffs;
  return (pod.basePuffs ?? 0) + state.events.filter(event => event.podId === pod.id).length;
}

// Undo the replacement of `podId`: that pod and the one after it become one pod again.
// Moved puffs keep their updatedAt, so a puff deleted from the widget is never revived by the next sync.
export function applyRemovePodReplacement(state, podId, nowISO = new Date().toISOString()) {
  const sortedPods = state.pods.slice().sort((a, b) => a.number - b.number);
  const idx = sortedPods.findIndex(item => item.id === podId);
  if (idx < 0) throw new Error('This pod record no longer exists.');
  const pod = sortedPods[idx];
  const nextPod = sortedPods[idx + 1];
  if (!pod.endedAt || !nextPod) throw new Error('This pod is already running.');

  const isCurrent = nextPod.id === state.activePodId;
  const nextNumber = nextPod.number;
  const total = podTotal(state, pod);

  if (isCurrent) {
    const ownPuffs = state.events.filter(event => event.podId === pod.id).length;
    pod.basePuffs = Math.max(0, total - ownPuffs) + (nextPod.basePuffs ?? 0);
    pod.endedAt = null;
    pod.finalPuffs = null;
    state.activePodId = pod.id;
  } else {
    pod.finalPuffs = total + podTotal(state, nextPod);
    pod.endedAt = nextPod.endedAt;
  }
  pod.updatedAt = nowISO;

  let movedCount = 0;
  for (const event of state.events) {
    if (event.podId !== nextPod.id) continue;
    event.podId = pod.id;
    movedCount += 1;
  }

  let costPaise = 0;
  state.podPurchases = state.podPurchases.filter(item => {
    if (item.podId !== nextPod.id) return true;
    costPaise += item.amountPaise;
    return false;
  });

  state.pods = state.pods.filter(item => item.id !== nextPod.id);
  for (const later of sortedPods.slice(idx + 2)) {
    later.number -= 1;
    later.updatedAt = nowISO;
    for (const purchase of state.podPurchases) {
      if (purchase.podId === later.id) purchase.podNumber = later.number;
    }
  }

  return { podId: pod.id, podNumber: pod.number, nextNumber, isCurrent, costPaise, movedCount };
}

export async function removePodReplacement(podId) {
  try { await saveSnapshot(await getState(), 'before-pod-undo'); } catch (error) { console.warn('Pre-undo pod snapshot was not created:', error); }
  const result = await mutateState(state => applyRemovePodReplacement(state, podId));
  return { state: result.state, ...result.output };
}

const LEGACY_PUFF_KEYS = ['puffs', 'puff_count', 'puffCount', 'total_puffs'];
const LEGACY_DATE_KEYS = ['changed_on', 'changedOn', 'date', 'replaced_at', 'timestamp'];

export function applyEditLegacyPod(state, index, {
  puffs = undefined,
  dateValue = undefined,
  nowISO = new Date().toISOString()
} = {}) {
  if (!Number.isSafeInteger(index) || index < 0 || index >= state.legacy.podHistory.length) {
    throw new Error('This imported pod record no longer exists.');
  }
  const record = state.legacy.podHistory[index];
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    throw new Error('This imported pod record cannot be edited.');
  }
  const puffKey = LEGACY_PUFF_KEYS.find(key => Object.hasOwn(record, key)) ?? 'puffs';
  const dateKey = LEGACY_DATE_KEYS.find(key => Object.hasOwn(record, key)) ?? 'changed_on';

  if (puffs !== undefined && puffs !== null) {
    if (!Number.isSafeInteger(puffs) || puffs < 0 || puffs > 1000000) {
      throw new Error('Enter a whole puff count between 0 and 1,000,000.');
    }
    record[puffKey] = puffs;
  }

  if (typeof dateValue === 'string' && dateValue.trim()) {
    const trimmed = dateValue.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      validateCalendarDateKey(trimmed);
      if (trimmed > localDateKey(new Date(nowISO))) {
        throw new Error('Replaced date cannot be in the future.');
      }
      record[dateKey] = trimmed;
    } else {
      const parsedMs = Date.parse(trimmed);
      if (!Number.isFinite(parsedMs)) throw new Error('Choose a valid replaced date and time.');
      if (parsedMs > Date.parse(nowISO)) throw new Error('Replaced date and time cannot be in the future.');
      record[dateKey] = new Date(parsedMs).toISOString();
    }
  }

  return { index, puffKey, dateKey };
}

export async function editLegacyPod(index, options = {}) {
  try { await saveSnapshot(await getState(), 'before-pod-edit'); } catch (error) { console.warn('Pre-edit pod snapshot was not created:', error); }
  const result = await mutateState(state => applyEditLegacyPod(state, index, options));
  return { state: result.state, ...result.output };
}

export function applyEditPodPurchase(state, purchaseId, { amountPaise, localDate, nowISO = new Date().toISOString() }) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 100000000) {
    throw new Error('Enter a pod cost greater than ₹0 and no more than ₹1,000,000.');
  }
  const date = validateCalendarDateKey(localDate || localDateKey(new Date(nowISO)));
  const purchase = state.podPurchases.find(item => item.id === purchaseId);
  if (!purchase) throw new Error('This pod cost record could not be found.');
  purchase.amountPaise = amountPaise;
  if (purchase.localDate !== date) {
    purchase.localDate = date;
    purchase.purchasedAt = new Date(`${date}T12:00:00`).toISOString();
  }
  purchase.updatedAt = nowISO;
  return purchase.id;
}

export async function editPodPurchase(purchaseId, options) {
  try { await saveSnapshot(await getState(), 'before-pod-cost-edit'); } catch (error) { console.warn('Pre-edit pod cost snapshot was not created:', error); }
  const result = await mutateState(state => applyEditPodPurchase(state, purchaseId, options));
  return result.state;
}

export function applyDeletePodPurchase(state, purchaseId) {
  const before = state.podPurchases.length;
  state.podPurchases = state.podPurchases.filter(item => item.id !== purchaseId);
  if (state.podPurchases.length === before) throw new Error('This pod cost record could not be found.');
  return true;
}

export async function deletePodPurchase(purchaseId) {
  try { await saveSnapshot(await getState(), 'before-pod-cost-delete'); } catch (error) { console.warn('Pre-delete pod cost snapshot was not created:', error); }
  const result = await mutateState(state => applyDeletePodPurchase(state, purchaseId));
  return result.state;
}

export async function addExpense({ amountPaise, category, note = '', localDate }) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 100000000) throw new Error('Enter an expense amount greater than ₹0 and no more than ₹1,000,000.');
  if (typeof category !== 'string' || !category.trim() || category.trim().length > 48) throw new Error('Choose a valid expense category.');
  if (typeof note !== 'string' || note.length > 180) throw new Error('Keep the note under 180 characters.');
  const date = localDate || localDateKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choose a valid expense date.');
  const [year, month, day] = date.split('-').map(Number);
  const dateCheck = new Date(year, month - 1, day);
  if (dateCheck.getFullYear() !== year || dateCheck.getMonth() !== month - 1 || dateCheck.getDate() !== day) throw new Error('Choose a valid expense date.');
  const result = await mutateState(state => {
    state.expenses.push({
      id: makeId('expense'),
      amountPaise,
      category: category.trim(),
      note: note.trim(),
      localDate: date,
      occurredAt: new Date(`${date}T12:00:00`).toISOString()
    });
    return true;
  });
  return result.state;
}

export async function editExpense(expenseId, { amountPaise, category, note = '', localDate }) {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 100000000) throw new Error('Enter an expense amount greater than ₹0 and no more than ₹1,000,000.');
  if (typeof category !== 'string' || !category.trim() || category.trim().length > 48) throw new Error('Choose a valid expense category.');
  if (typeof note !== 'string' || note.length > 180) throw new Error('Keep the note under 180 characters.');
  const date = localDate || localDateKey();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Choose a valid expense date.');
  const [year, month, day] = date.split('-').map(Number);
  const dateCheck = new Date(year, month - 1, day);
  if (dateCheck.getFullYear() !== year || dateCheck.getMonth() !== month - 1 || dateCheck.getDate() !== day) throw new Error('Choose a valid expense date.');
  try { await saveSnapshot(await getState(), 'before-expense-edit'); } catch (error) { console.warn('Pre-edit expense snapshot was not created:', error); }
  const result = await mutateState(state => {
    const expense = state.expenses.find(item => item.id === expenseId);
    if (!expense) throw new Error('This expense could not be found.');
    expense.amountPaise = amountPaise;
    expense.category = category.trim();
    expense.note = note.trim();
    expense.localDate = date;
    expense.occurredAt = new Date(`${date}T12:00:00`).toISOString();
    return true;
  });
  return result.state;
}

export async function deleteExpense(expenseId) {
  try { await saveSnapshot(await getState(), 'before-expense-delete'); } catch (error) { console.warn('Pre-delete expense snapshot was not created:', error); }
  const result = await mutateState(state => {
    const before = state.expenses.length;
    state.expenses = state.expenses.filter(item => item.id !== expenseId);
    if (state.expenses.length === before) throw new Error('This expense could not be found.');
    return true;
  });
  return result.state;
}

export async function updateSettings({ dailyLimit, defaultPodCostPaise, monthlyBudgetPaise, usualDailyPuffs = null, puffsPerPod = 200, podNicotineMg = null, podVolumeMl = 0.7, hapticsEnabled = true, soundEnabled = true, playOnSilent = false, syncUrl = undefined, syncToken = undefined }) {
  const result = await mutateState(state => {
    if (state.settings.dailyLimit !== dailyLimit) {
      state.settings.dailyLimitUpdatedAt = new Date().toISOString();
    }
    state.settings.dailyLimit = dailyLimit;
    state.settings.defaultPodCostPaise = defaultPodCostPaise;
    state.settings.monthlyBudgetPaise = monthlyBudgetPaise;
    state.settings.usualDailyPuffs = usualDailyPuffs;
    state.settings.puffsPerPod = puffsPerPod;
    state.settings.podNicotineMg = podNicotineMg;
    state.settings.podVolumeMl = podVolumeMl;
    state.settings.hapticsEnabled = Boolean(hapticsEnabled);
    state.settings.soundEnabled = Boolean(soundEnabled);
    state.settings.playOnSilent = Boolean(playOnSilent);
    if (syncUrl !== undefined) state.settings.syncUrl = syncUrl;
    if (syncToken !== undefined) state.settings.syncToken = syncToken;
    return true;
  });
  return result.state;
}

export async function setMonthlyBudgetOnly(monthlyBudgetPaise, monthKey = localDateKey().slice(0, 7)) {
  if (monthlyBudgetPaise !== null && (!Number.isSafeInteger(monthlyBudgetPaise) || monthlyBudgetPaise < 0 || monthlyBudgetPaise > 100000000)) {
    throw new Error('Monthly budget must be between ₹0 and ₹1,000,000.');
  }
  const result = await mutateState(state => {
    state.settings.monthlyBudgetPaise = monthlyBudgetPaise === 0 ? null : monthlyBudgetPaise;
    state.meta.budgetConfirmedMonth = monthKey;
    return true;
  });
  return result.state;
}

export async function confirmMonthlyBudgetMonth(monthKey = localDateKey().slice(0, 7)) {
  const result = await mutateState(state => {
    state.meta.budgetConfirmedMonth = monthKey;
    return true;
  });
  return result.state;
}

export async function recordBudgetAlert(monthKey, levels) {
  const result = await mutateState(state => {
    if (state.meta.budgetAlertedMonth !== monthKey) {
      state.meta.budgetAlertedMonth = monthKey;
      state.meta.budgetAlertedLevels = [];
    }
    const set = new Set(state.meta.budgetAlertedLevels ?? []);
    for (const lv of levels) set.add(lv);
    state.meta.budgetAlertedLevels = [...set].sort((a, b) => a - b);
    return true;
  });
  return result.state;
}

export async function updateQuitPlan(quitPlan) {
  const result = await mutateState(state => {
    state.settings.quitPlan = quitPlan;
    // Bump limit timestamp so the synced widget receives the updated effective target right away.
    state.settings.dailyLimitUpdatedAt = new Date().toISOString();
    return true;
  });
  return result.state;
}

export async function markBadgesUnlocked(badgeIds) {
  if (!Array.isArray(badgeIds) || !badgeIds.length) return null;
  const result = await mutateState(state => {
    const set = new Set(state.meta.unlockedBadges ?? []);
    let added = false;
    for (const id of badgeIds) {
      if (typeof id === 'string' && !set.has(id)) {
        set.add(id);
        added = true;
      }
    }
    state.meta.unlockedBadges = [...set];
    return added;
  });
  return result.state;
}
