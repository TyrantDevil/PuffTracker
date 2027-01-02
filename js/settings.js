import { updateSettings } from './puff-engine.js';
import { normalizeSyncUrl } from './sync.js';
import { animateDialogOpen, prepareDialogExit, pullDialog, settlePull, springBack } from './animations.js';

const openedFrom = new WeakMap();
const openedAt = new WeakMap();
const startValues = new WeakMap();

// What is typed or chosen in a window, in order.
const getFields = dialog => [...dialog.querySelectorAll('input:not(.haptic-switch-input, [type="file"]), select, textarea')];
const readField = field => (field.type === 'checkbox' ? field.checked : field.value);
const readFields = dialog => getFields(dialog).map(readField);
const sameValues = (a, b) => a.length === b.length && a.every((value, index) => value === b[index]);

// The element a window belongs to, if it is in view. A window without one rises and sinks in its place.
function sourceInView(findSource) {
  const source = findSource?.();
  const box = source?.getBoundingClientRect();
  return box?.width && box.bottom > 0 && box.top < window.innerHeight ? source : null;
}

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
  openedAt.set(dialog, performance.now());
  startValues.set(dialog, readFields(dialog));
  animateDialogOpen(dialog, sourceInView(findSource));
}

// Closes immediately, because callers check .open straight away. Only a copy fades out.
export function closeDialog(dialog) {
  const playExit = prepareDialogExit(dialog, sourceInView(openedFrom.get(dialog)));
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
  playExit?.();
  settlePull(dialog);
}

// Closes a window without its Close button. `onUnsaved` is called with a function that brings the window back
// as it was, if something was changed in it.
function dismissDialog(dialog, onUnsaved) {
  const savedValues = startValues.get(dialog);
  const values = readFields(dialog);
  const source = openedFrom.get(dialog);
  closeDialog(dialog);
  if (sameValues(savedValues, values)) return;
  onUnsaved(() => {
    showDialog(dialog, source);
    // The app may have refreshed these fields meanwhile.
    getFields(dialog).forEach((field, index) => {
      if (readField(field) === values[index]) return;
      if (field.type === 'checkbox') field.checked = values[index];
      else field.value = values[index];
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    startValues.set(dialog, savedValues);
  });
}

// A window follows a finger that pulls it down by its heading. Far or fast enough closes it, and otherwise it
// springs back. Full-screen windows have no such heading.
export function closeOnPullDown(dialog, onUnsaved) {
  const heading = dialog.querySelector('.dialog-heading');
  heading?.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button > 0 || event.target.closest('button, label')) return;
    settlePull(dialog); // it may still be springing back
    let last = { y: event.clientY, time: event.timeStamp };
    let speed = 0;
    let way = 0;
    const move = next => {
      if (next.pointerId !== event.pointerId) return;
      way = next.clientY - event.clientY;
      speed = (next.clientY - last.y) / Math.max(1, next.timeStamp - last.time);
      last = { y: next.clientY, time: next.timeStamp };
      if (dialog.open) pullDialog(dialog, way < 0 ? way * 0.15 : way);
    };
    const end = next => {
      if (next.pointerId !== event.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (!dialog.open) return;
      const flicked = speed > 0.5 && next.timeStamp - last.time < 90 && way > 24;
      const far = way > 120 && speed > -0.2; // pushing it back up cancels
      if (next.type === 'pointerup' && (far || flicked)) dismissDialog(dialog, onUnsaved);
      else springBack(dialog);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
}

// A tap on the empty space around a window closes it. Full-screen windows have no such space. It has to be
// a tap that starts out there, so selecting text past the edge closes nothing, and the second tap of a
// double tap on the button that opened the window is ignored. Where it ends is compared with its start and
// not with the window, which moves when the tap puts the keyboard away.
export function closeOnOutsideTap(dialog, onUnsaved) {
  const isOutside = event => {
    if (event.target !== dialog) return false;
    const box = dialog.getBoundingClientRect();
    return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
  };
  let start = null;
  dialog.addEventListener('pointerdown', event => {
    const counts = event.isPrimary && isOutside(event) && performance.now() - openedAt.get(dialog) > 350;
    start = counts ? { x: event.clientX, y: event.clientY } : null;
  });
  dialog.addEventListener('click', event => {
    const isTap = start && event.target === dialog && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 12;
    start = null;
    if (isTap) dismissDialog(dialog, onUnsaved);
  });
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
