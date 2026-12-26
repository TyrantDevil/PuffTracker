import { updateSettings } from './puff-engine.js';

export function showDialog(dialog) {
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}

export function closeDialog(dialog) {
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}

export async function saveSettingsFromForm(formValues) {
  const dailyLimit = formValues.dailyLimit === '' ? null : Number(formValues.dailyLimit);
  const defaultCost = formValues.defaultCost === '' ? null : Math.round(Number(formValues.defaultCost) * 100);
  if (dailyLimit !== null && (!Number.isSafeInteger(dailyLimit) || dailyLimit < 0 || dailyLimit > 100000)) throw new Error('Daily limit must be a whole number from 0 to 100,000.');
  if (defaultCost !== null && (!Number.isSafeInteger(defaultCost) || defaultCost < 0 || defaultCost > 10000000)) throw new Error('Default pod cost must be between ₹0 and ₹100,000.');
  return updateSettings({ dailyLimit: dailyLimit === 0 ? null : dailyLimit, defaultPodCostPaise: defaultCost === 0 ? null : defaultCost });
}
