// Zero-dependency local haptics helper.
// iOS Safari (17.4+ / 26.5+) blocks scripted label.click() calls on switch inputs,
// so primary controls use a transparent <label> overlay tied to a visually hidden
// <input type="checkbox" switch> that toggles on the user's real tap.
// Synthetic clicks on the hidden switch input are stopped from bubbling so the
// delegated document click listener never double-triggers an action.

const PATTERNS = {
  light: 10,
  tap: 9,
  puff: 16,
  medium: 24,
  undo: 12,
  limit: [28, 55, 42],
  success: [14, 42, 22],
  error: [25, 40, 25, 40, 25]
};

let overlaysBound = false;

function detectIOSWebKit() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iP(?:hone|ad|od)/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function isHapticsSupported() {
  if (typeof navigator === 'undefined') return false;
  return typeof navigator.vibrate === 'function' || detectIOSWebKit();
}

function bindOverlay(wrap) {
  const label = wrap.querySelector('.haptic-overlay');
  const input = wrap.querySelector('.haptic-switch-input');
  const targetId = label?.dataset.hapticFor;
  const target = targetId ? document.getElementById(targetId) : wrap.querySelector('button');
  if (!label || !input || !target) return;

  // Never let the hidden switch input's synthetic click bubble to document listeners.
  input.addEventListener('click', event => {
    event.stopPropagation();
  });

  // Never call preventDefault() here — the browser must natively toggle the switch
  // input so iOS fires genuine Taptic Engine feedback on this real tap.
  label.addEventListener('click', event => {
    event.stopPropagation();
    if (target.disabled) return;
    target.click();
  });

  const setPressed = pressed => target.classList.toggle('is-pressed', pressed && !target.disabled);
  label.addEventListener('pointerdown', () => setPressed(true));
  label.addEventListener('pointerup', () => setPressed(false));
  label.addEventListener('pointercancel', () => setPressed(false));
  label.addEventListener('pointerleave', () => setPressed(false));
}

export function initHaptics() {
  if (typeof document === 'undefined' || overlaysBound) return;
  overlaysBound = true;
  document.querySelectorAll('.haptic-wrap').forEach(bindOverlay);
}

export function syncHapticOverlays(enabled = true) {
  if (typeof document === 'undefined') return;
  const off = enabled === false;
  document.documentElement.toggleAttribute('data-haptics-off', off);
  document.querySelectorAll('.haptic-wrap').forEach(wrap => {
    const label = wrap.querySelector('.haptic-overlay');
    const input = wrap.querySelector('.haptic-switch-input');
    const targetId = label?.dataset.hapticFor;
    const target = targetId ? document.getElementById(targetId) : wrap.querySelector('button');
    if (!label || !input || !target) return;
    const disabled = off || Boolean(target.disabled);
    input.disabled = disabled;
    label.hidden = disabled;
    if (disabled) target.classList.remove('is-pressed');
  });
}

export function triggerHaptic(type = 'light', enabled = true) {
  if (!enabled) return false;
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.vibrate !== 'function') return false;

  const canVibrate = !('userActivation' in navigator) || navigator.userActivation.hasBeenActive;
  if (!canVibrate) return false;

  const pattern = PATTERNS[type] ?? PATTERNS.light;
  try {
    return Boolean(navigator.vibrate(pattern));
  } catch {
    return false;
  }
}
