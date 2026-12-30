import { updateSettings } from './puff-engine.js';
import { normalizeSyncUrl } from './sync.js';
import { animateDialogOpen, prepareDialogExit } from './animations.js';

const openedFrom = new WeakMap();

// `findSource` returns the element the window grows out of, and shrinks back into when it closes. It is
// looked up each time, because the screen behind an open window may be redrawn.
export function showDialog(dialog, findSource = null) {
  const wasOpen = dialog.open;
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
  // Guard against iOS Safari shifting scrollable ancestors when auto-focusing inside a modal.
  const resetScroll = () => {
    dialog.scrollLeft = 0;
    dialog.querySelectorAll('.dialog-form, .dialog-card, .dialog-body').forEach(el => {
      el.scrollLeft = 0;
    });
  };
  resetScroll();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(resetScroll);
  if (wasOpen) return;
  openedFrom.set(dialog, findSource);
  animateDialogOpen(dialog, findSource?.());
}

// Closes immediately, because callers check .open straight away. Only a copy fades out.
export function closeDialog(dialog) {
  const playExit = prepareDialogExit(dialog, openedFrom.get(dialog)?.());
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
  playExit?.();
}

export async function saveSettingsFromForm(formValues) {
  const dailyLimit = formValues.dailyLimit === '' ? null : Number(formValues.dailyLimit);
  const defaultCost = formValues.defaultCost === '' ? null : Math.round(Number(formValues.defaultCost) * 100);
  const monthlyBudget = formValues.monthlyBudget === '' ? null : Math.round(Number(formValues.monthlyBudget) * 100);
  const usualDailyPuffs = formValues.usualDailyPuffs === undefined || formValues.usualDailyPuffs === '' ? null : Number(formValues.usualDailyPuffs);
  const puffsPerPod = formValues.puffsPerPod === undefined || formValues.puffsPerPod === '' ? 200 : Number(formValues.puffsPerPod);
  const podNicotineMg = formValues.podNicotineMg === undefined || formValues.podNicotineMg === '' ? null : Number(formValues.podNicotineMg);
  const podVolumeMl = formValues.podVolumeMl === undefined || formValues.podVolumeMl === '' ? 0.7 : Number(formValues.podVolumeMl);
  const hapticsEnabled = formValues.hapticsEnabled !== false;
  const soundEnabled = formValues.soundEnabled !== false;
  const playOnSilent = Boolean(formValues.playOnSilent);
  const syncUrl = formValues.syncUrl !== undefined ? normalizeSyncUrl(formValues.syncUrl) : undefined;
  const syncToken = formValues.syncToken !== undefined ? String(formValues.syncToken).trim().slice(0, 256) : undefined;
  if (dailyLimit !== null && (!Number.isSafeInteger(dailyLimit) || dailyLimit < 0 || dailyLimit > 100000)) throw new Error('Daily limit must be a whole number from 0 to 100,000.');
  if (defaultCost !== null && (!Number.isSafeInteger(defaultCost) || defaultCost < 0 || defaultCost > 10000000)) throw new Error('Default pod cost must be between ₹0 and ₹100,000.');
  if (monthlyBudget !== null && (!Number.isSafeInteger(monthlyBudget) || monthlyBudget < 0 || monthlyBudget > 100000000)) throw new Error('Monthly budget must be between ₹0 and ₹1,000,000.');
  if (usualDailyPuffs !== null && (!Number.isSafeInteger(usualDailyPuffs) || usualDailyPuffs < 0 || usualDailyPuffs > 100000)) throw new Error('Usual daily puffs must be a whole number from 0 to 100,000.');
  if (!Number.isSafeInteger(puffsPerPod) || puffsPerPod < 1 || puffsPerPod > 100000) throw new Error('Puffs per pod must be a whole number from 1 to 100,000.');
  if (podNicotineMg !== null && (!Number.isFinite(podNicotineMg) || podNicotineMg < 0 || podNicotineMg > 100)) throw new Error('Pod nicotine must be between 0 and 100 mg/mL.');
  if (!Number.isFinite(podVolumeMl) || podVolumeMl <= 0 || podVolumeMl > 30) throw new Error('Pod volume must be between 0.1 and 30 mL.');
  return updateSettings({
    dailyLimit: dailyLimit === 0 ? null : dailyLimit,
    defaultPodCostPaise: defaultCost === 0 ? null : defaultCost,
    monthlyBudgetPaise: monthlyBudget === 0 ? null : monthlyBudget,
    usualDailyPuffs: usualDailyPuffs === 0 ? null : usualDailyPuffs,
    puffsPerPod,
    podNicotineMg: podNicotineMg === 0 ? null : podNicotineMg,
    podVolumeMl,
    hapticsEnabled,
    soundEnabled,
    playOnSilent,
    syncUrl,
    syncToken
  });
}
