import { getState, localDateKey, makeId, mutateState, saveSnapshot } from './database.js';
import { getActivePod, getCurrentPodPuffs } from './statistics.js';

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

export async function undoLastPuff() {
  try { await saveSnapshot(await getState(), 'before-undo'); } catch (error) { console.warn('Pre-undo snapshot was not created:', error); }
  const result = await mutateState(state => {
    if (!state.events.length) return { removed: null };
    const latest = state.events.reduce((best, event) => !best || Date.parse(event.createdAt) > Date.parse(best.createdAt) ? event : best, null);
    state.events = state.events.filter(event => event.id !== latest.id);
    recordDeletedEvent(state, latest.id);
    return { removed: latest.id };
  });
  return { state: result.state, removed: result.output.removed };
}

export async function editPuffEvent(eventId, timestampISO, { mood = undefined, note = undefined } = {}) {
  try { await saveSnapshot(await getState(), 'before-event-edit'); } catch (error) { console.warn('Pre-edit snapshot was not created:', error); }
  const result = await mutateState(state => {
    const event = state.events.find(item => item.id === eventId);
    if (!event) throw new Error('This puff entry no longer exists. Refresh the list and try again.');
    const parsed = new Date(timestampISO);
    if (Number.isNaN(parsed.getTime())) throw new Error('Choose a valid date and time.');
    event.timestamp = parsed.toISOString();
    event.localDate = localDateKey(parsed);
    event.updatedAt = new Date().toISOString();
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
  });
  return result.state;
}

export async function deletePuffEvent(eventId) {
  try { await saveSnapshot(await getState(), 'before-event-delete'); } catch (error) { console.warn('Pre-delete snapshot was not created:', error); }
  const result = await mutateState(state => {
    const previousLength = state.events.length;
    state.events = state.events.filter(item => item.id !== eventId);
    if (state.events.length === previousLength) throw new Error('This puff entry no longer exists.');
    recordDeletedEvent(state, eventId);
    return true;
  });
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

export async function deleteGroupPuffEvents(eventIds) {
  if (!Array.isArray(eventIds) || eventIds.length === 0) throw new Error('No puff entries selected.');
  const idSet = new Set(eventIds.filter(id => typeof id === 'string' && id));
  if (!idSet.size) throw new Error('No valid puff entries selected.');
  try { await saveSnapshot(await getState(), 'before-event-delete'); } catch (error) { console.warn('Pre-delete snapshot was not created:', error); }
  const result = await mutateState(state => {
    const removedIds = [];
    state.events = state.events.filter(item => {
      if (idSet.has(item.id)) {
        removedIds.push(item.id);
        return false;
      }
      return true;
    });
    if (!removedIds.length) throw new Error('These puff entries no longer exist.');
    for (const id of removedIds) recordDeletedEvent(state, id);
    return removedIds.length;
  });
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
    const appliedCost = costPaise;
    const newPod = {
      id: makeId('pod'),
      number: oldPod.number + 1,
      basePuffs: 0,
      startedAt: now.toISOString(),
      endedAt: null,
      finalPuffs: null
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
    return { oldPodNumber: oldPod.number, finalPuffs, newPodNumber: newPod.number, purchaseRecorded: Number.isSafeInteger(appliedCost) && appliedCost > 0 };
  });
  return { state: result.state, ...result.output };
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
