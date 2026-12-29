// Zero-dependency local haptics & soft click sound helper.
// iOS Safari (17.4+ / 26.5+) blocks scripted label.click() on switch inputs,
// so tappable controls receive a transparent <label> overlay tied to a hidden
// <input type="checkbox" switch> that toggles on the user's genuine tap.
// Synthetic clicks on the hidden switch input are stopped from bubbling so
// actions NEVER execute twice.

const PATTERNS = {
  light: 12,
  tap: 10,
  puff: 18,
  medium: 28,
  undo: 14,
  limit: [32, 48, 46],
  alert: [36, 55, 44],
  success: [16, 40, 24],
  error: [28, 36, 28, 36, 28]
};

let autoSwitchCounter = 0;
let audioCtx = null;
let audioCompressor = null;
let audioMasterGain = null;
let playOnSilentEnabled = false;

export function applyAudioSession(playOnSilent = false) {
  playOnSilentEnabled = Boolean(playOnSilent);
  if (typeof navigator === 'undefined' || !('audioSession' in navigator) || !navigator.audioSession) return false;
  try {
    const nextType = playOnSilentEnabled ? 'playback' : 'ambient';
    if (navigator.audioSession.type !== nextType) {
      navigator.audioSession.type = nextType;
    }
    return true;
  } catch {
    return false;
  }
}

export function setPlayOnSilent(enabled = false) {
  return applyAudioSession(enabled);
}

function getAudioOutput() {
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return null;
  if (!audioCtx) {
    audioCtx = new AudioCtor();
    audioCompressor = audioCtx.createDynamicsCompressor();
    audioCompressor.threshold.setValueAtTime(-8, audioCtx.currentTime);
    audioCompressor.knee.setValueAtTime(6, audioCtx.currentTime);
    audioCompressor.ratio.setValueAtTime(14, audioCtx.currentTime);
    audioCompressor.attack.setValueAtTime(0.0015, audioCtx.currentTime);
    audioCompressor.release.setValueAtTime(0.06, audioCtx.currentTime);

    audioMasterGain = audioCtx.createGain();
    audioMasterGain.gain.setValueAtTime(0.98, audioCtx.currentTime);

    audioCompressor.connect(audioMasterGain);
    audioMasterGain.connect(audioCtx.destination);
  }
  return { ctx: audioCtx, dest: audioCompressor };
}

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

export function playSoftClick(type = 'tap', enabled = true, playOnSilent = undefined) {
  if (!enabled || typeof window === 'undefined') return;
  if (playOnSilent !== undefined) applyAudioSession(playOnSilent);
  else if (playOnSilentEnabled) applyAudioSession(true);
  try {
    const output = getAudioOutput();
    if (!output) return;
    const { ctx, dest } = output;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;

    const isStrong = type === 'puff' || type === 'limit' || type === 'medium' || type === 'alert' || type === 'error';
    const bodyPeak = isStrong ? 0.96 : 0.82;
    const speakerPeak = isStrong ? 0.86 : 0.68;

    // Layer 1: Low-mid thump body near full scale (protected by DynamicsCompressorNode)
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    const freqMap = { tap: 540, light: 600, puff: 440, medium: 380, undo: 310, limit: 720, alert: 520, success: 780, error: 240 };
    const startFreq = freqMap[type] ?? 540;
    bodyOsc.type = isStrong ? 'triangle' : 'sine';
    bodyOsc.frequency.setValueAtTime(startFreq, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(startFreq * 0.52, now + 0.036);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(bodyPeak, now + 0.0025);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(dest);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.048);

    // Layer 2: Short 2-3 kHz transient that tiny iPhone speakers carry loudly
    const hiOsc = ctx.createOscillator();
    const hiGain = ctx.createGain();
    const hiStart = type === 'limit' || type === 'success' ? 2850 : (type === 'undo' || type === 'error' ? 2150 : 2550);
    hiOsc.type = 'sine';
    hiOsc.frequency.setValueAtTime(hiStart, now);
    hiOsc.frequency.exponentialRampToValueAtTime(hiStart * 0.72, now + 0.019);
    hiGain.gain.setValueAtTime(0.0001, now);
    hiGain.gain.linearRampToValueAtTime(speakerPeak, now + 0.0018);
    hiGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);
    hiOsc.connect(hiGain);
    hiGain.connect(dest);
    hiOsc.start(now);
    hiOsc.stop(now + 0.028);
  } catch {
    // Audio playback is optional and may be blocked before first gesture.
  }
}

function spawnTapRipple(el, event) {
  if (!el || typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  // For the floating bottom-bar Record button, clip the ripple strictly inside
  // the circular '+' icon so the button itself NEVER gets overflow: hidden.
  const host = el.classList.contains('nav-record')
    ? (el.querySelector('.nav-record-icon') || el)
    : el;
  const rect = host.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const x = event && Number.isFinite(event.clientX) && event.clientX > 0 ? event.clientX - rect.left : rect.width / 2;
  const y = event && Number.isFinite(event.clientY) && event.clientY > 0 ? event.clientY - rect.top : rect.height / 2;
  const size = Math.max(rect.width, rect.height) * 1.55;

  if (getComputedStyle(host).position === 'static') host.classList.add('tap-ripple-host');
  let layer = host.querySelector(':scope > .tap-ripple-layer');
  if (!layer) {
    layer = document.createElement('span');
    layer.className = 'tap-ripple-layer';
    layer.setAttribute('aria-hidden', 'true');
    host.append(layer);
  }

  const ripple = document.createElement('span');
  ripple.className = 'tap-ripple';
  ripple.style.width = `${size}px`;
  ripple.style.height = `${size}px`;
  ripple.style.left = `${x - size / 2}px`;
  ripple.style.top = `${y - size / 2}px`;
  layer.append(ripple);

  const cleanup = () => {
    ripple.remove();
    if (layer && layer.childElementCount === 0) layer.remove();
  };
  const anim = ripple.animate([
    { transform: 'scale(0.14)', opacity: 0.62 },
    { transform: 'scale(1.42)', opacity: 0 }
  ], { duration: 480, easing: 'cubic-bezier(0.18, 0.82, 0.28, 1)', fill: 'forwards' });
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
}

function bindOverlay(wrap) {
  if (wrap.dataset.hapticBound === '1') return;
  const label = wrap.querySelector('.haptic-overlay');
  const input = wrap.querySelector('.haptic-switch-input');
  const targetId = label?.dataset.hapticFor;
  const target = targetId ? document.getElementById(targetId) : wrap.querySelector('button');
  if (!label || !input || !target) return;
  wrap.dataset.hapticBound = '1';

  // Stop the hidden switch input's synthetic click so actions never fire twice.
  input.addEventListener('click', event => {
    event.stopPropagation();
  });

  // Never call preventDefault() here — native label activation must toggle the
  // switch input so iOS fires genuine Taptic Engine feedback on this real tap.
  label.addEventListener('click', event => {
    event.stopPropagation();
    if (target.disabled) return;
    spawnTapRipple(target, event);
    target.click();
  });

  const setPressed = pressed => target.classList.toggle('is-pressed', pressed && !target.disabled);
  label.addEventListener('pointerdown', () => setPressed(true));
  label.addEventListener('pointerup', () => setPressed(false));
  label.addEventListener('pointercancel', () => setPressed(false));
  label.addEventListener('pointerleave', () => setPressed(false));
}

// Wrap any un-wrapped button with a real-tap switch overlay (idempotent).
export function enhanceHapticControls(root = document) {
  if (typeof document === 'undefined' || !root) return;
  root.querySelectorAll('.haptic-wrap').forEach(bindOverlay);

  const buttons = root.querySelectorAll('button:not(.haptic-no-wrap)');
  buttons.forEach(button => {
    if (button.closest('.haptic-wrap')) return;
    if (button.dataset.hapticEnhanced === '1') return;
    // Skip hidden file inputs / buttons inside SVG or direct form controls that rely on flex order.
    if (button.classList.contains('hbar-row') || button.classList.contains('list-row-btn')) {
      // List and month rows get their own inline overlay inside the button so layout stays intact.
      attachInlineOverlay(button);
      return;
    }
    const parent = button.parentElement;
    if (!parent) return;

    autoSwitchCounter += 1;
    const switchId = `hapticAutoSwitch-${autoSwitchCounter}`;
    if (!button.id) button.id = `hapticAutoTarget-${autoSwitchCounter}`;

    const wrap = document.createElement('div');
    wrap.className = 'haptic-wrap haptic-wrap-auto';
    if (button.classList.contains('show-more-button') || button.classList.contains('saved-teaser')) {
      wrap.classList.add('haptic-wrap-full');
    }
    if (button.classList.contains('nav-item')) {
      wrap.classList.add('haptic-wrap-nav-item');
    }
    if (button.classList.contains('period-btn')) {
      wrap.classList.add('haptic-wrap-inline');
    }
    const input = document.createElement('input');
    input.id = switchId;
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    input.className = 'haptic-switch-input';
    input.tabIndex = -1;
    input.setAttribute('aria-hidden', 'true');

    const label = document.createElement('label');
    label.htmlFor = switchId;
    label.className = 'haptic-overlay';
    label.dataset.hapticFor = button.id;
    label.setAttribute('aria-hidden', 'true');

    button.dataset.hapticEnhanced = '1';
    parent.insertBefore(wrap, button);
    wrap.append(button, input, label);
    bindOverlay(wrap);
  });
}

function attachInlineOverlay(button) {
  if (button.dataset.hapticEnhanced === '1') return;
  autoSwitchCounter += 1;
  const switchId = `hapticInlineSwitch-${autoSwitchCounter}`;
  if (!button.id) button.id = `hapticInlineTarget-${autoSwitchCounter}`;
  button.classList.add('haptic-inline-host');

  const input = document.createElement('input');
  input.id = switchId;
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.className = 'haptic-switch-input';
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');

  const label = document.createElement('label');
  label.htmlFor = switchId;
  label.className = 'haptic-overlay';
  label.dataset.hapticFor = button.id;
  label.setAttribute('aria-hidden', 'true');

  input.addEventListener('click', event => event.stopPropagation());
  label.addEventListener('click', event => {
    event.stopPropagation();
    if (button.disabled) return;
    spawnTapRipple(button, event);
    button.click();
  });
  button.dataset.hapticEnhanced = '1';
  button.append(input, label);
}

export function initHaptics() {
  if (typeof document === 'undefined') return;
  enhanceHapticControls(document);
}

export function syncHapticOverlays(enabled = true) {
  if (typeof document === 'undefined') return;
  const off = enabled === false;
  document.documentElement.toggleAttribute('data-haptics-off', off);
  document.querySelectorAll('.haptic-overlay').forEach(label => {
    const targetId = label.dataset.hapticFor;
    const target = targetId ? document.getElementById(targetId) : label.closest('.haptic-wrap')?.querySelector('button');
    const input = label.htmlFor ? document.getElementById(label.htmlFor) : null;
    if (!target) return;
    const disabled = off || Boolean(target.disabled);
    if (input) input.disabled = disabled;
    label.hidden = disabled;
    if (disabled) target.classList.remove('is-pressed');
  });
}

export function triggerHaptic(type = 'light', enabled = true, { soundEnabled = false, playOnSilent = undefined, rippleEl = null, event = null } = {}) {
  if (rippleEl) spawnTapRipple(rippleEl, event);
  if (soundEnabled) playSoftClick(type, true, playOnSilent);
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
