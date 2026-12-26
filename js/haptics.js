// Zero-dependency local haptics helper.
// Uses the Vibration API where supported and the native WebKit switch-toggle
// trick on iOS Safari (17.4+) when called synchronously inside a user gesture.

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

let switchInput = null;
let switchLabel = null;
let isIOSWebKit = false;

function detectIOSWebKit() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iP(?:hone|ad|od)/.test(ua)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function ensureSwitchElement() {
  if (switchLabel && switchLabel.isConnected) return true;
  if (typeof document === 'undefined' || !document.body) return false;
  isIOSWebKit = detectIOSWebKit();

  let container = document.getElementById('hapticBridge');
  if (!container) {
    container = document.createElement('div');
    container.id = 'hapticBridge';
    container.className = 'haptic-bridge';
    container.setAttribute('aria-hidden', 'true');

    switchInput = document.createElement('input');
    switchInput.id = 'hapticSwitchInput';
    switchInput.type = 'checkbox';
    switchInput.setAttribute('switch', '');
    switchInput.tabIndex = -1;

    switchLabel = document.createElement('label');
    switchLabel.htmlFor = 'hapticSwitchInput';
    switchLabel.tabIndex = -1;

    container.append(switchInput, switchLabel);
    document.body.append(container);
  } else {
    switchInput = document.getElementById('hapticSwitchInput');
    switchLabel = container.querySelector('label');
  }
  return Boolean(switchInput && switchLabel);
}

function triggerIOSSwitchPulse() {
  if (!ensureSwitchElement()) return false;
  try {
    switchLabel.click();
    return true;
  } catch {
    return false;
  }
}

export function initHaptics() {
  if (typeof navigator === 'undefined' || typeof document === 'undefined') return;
  if (detectIOSWebKit()) ensureSwitchElement();
}

export function isHapticsSupported() {
  if (typeof navigator === 'undefined') return false;
  return typeof navigator.vibrate === 'function' || detectIOSWebKit();
}

export function triggerHaptic(type = 'light', enabled = true) {
  if (!enabled) return false;
  if (typeof navigator === 'undefined') return false;

  const pattern = PATTERNS[type] ?? PATTERNS.light;

  if (typeof navigator.vibrate === 'function') {
    const canVibrate = !('userActivation' in navigator) || navigator.userActivation.hasBeenActive;
    if (!canVibrate) return false;
    try {
      return Boolean(navigator.vibrate(pattern));
    } catch {
      // Fall through to iOS switch fallback if vibrate throws.
    }
  }

  if (isIOSWebKit || detectIOSWebKit()) {
    const fired = triggerIOSSwitchPulse();
    if (fired && (type === 'limit' || type === 'success')) {
      window.setTimeout(() => {
        try { triggerIOSSwitchPulse(); } catch { /* ignore */ }
      }, 95);
    }
    return fired;
  }

  return false;
}
