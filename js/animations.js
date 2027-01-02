// Zero-dependency motion helpers built on the Web Animations API & CSS.
// Every effect respects prefers-reduced-motion and is only triggered on real
// data changes so the 30-second background refresh never re-animates the UI.

const numberFrames = new WeakMap();

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function animateNumber(node, fromValue, toValue, formatFn, { duration = 420 } = {}) {
  if (!node) return;
  const running = numberFrames.get(node);
  // A refresh with the same number must not cut short a count that is on its way there.
  if (running && fromValue === toValue && running.to === toValue && !prefersReducedMotion()) return;
  if (running) cancelAnimationFrame(running.frame);

  if (prefersReducedMotion() || !Number.isFinite(fromValue) || fromValue === toValue) {
    node.textContent = formatFn(toValue);
    numberFrames.delete(node);
    return;
  }

  const started = performance.now();
  const delta = toValue - fromValue;
  const step = now => {
    // A frame's own time can be slightly before `started`, which must not count backwards.
    const progress = Math.min(1, Math.max(0, (now - started) / duration));
    const eased = 1 - ((1 - progress) ** 3);
    const current = fromValue + delta * eased;
    node.textContent = formatFn(progress < 1 ? current : toValue);
    if (progress < 1) {
      numberFrames.set(node, { frame: requestAnimationFrame(step), to: toValue });
    } else {
      numberFrames.delete(node);
    }
  };
  numberFrames.set(node, { frame: requestAnimationFrame(step), to: toValue });
}

export function launchSmokeBurst(stage) {
  if (!stage || prefersReducedMotion()) return;
  const count = 8;
  for (let i = 0; i < count; i += 1) {
    const wisp = document.createElement('span');
    wisp.className = 'smoke-wisp';
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.45;
    const distance = 46 + Math.random() * 52;
    const dx = Math.round(Math.cos(angle) * distance);
    const dy = Math.round(Math.sin(angle) * distance - 28);
    const scaleEnd = 1.6 + Math.random() * 1.1;
    const size = 18 + Math.round(Math.random() * 16);
    wisp.style.width = `${size}px`;
    wisp.style.height = `${size}px`;
    wisp.style.marginLeft = `${-size / 2}px`;
    wisp.style.marginTop = `${-size / 2}px`;
    stage.append(wisp);

    const anim = wisp.animate([
      { opacity: 0.72, transform: 'translate(0px, 0px) scale(0.35)' },
      { opacity: 0.36, transform: `translate(${dx * 0.55}px, ${dy * 0.55}px) scale(${scaleEnd * 0.72})` },
      { opacity: 0, transform: `translate(${dx}px, ${dy}px) scale(${scaleEnd})` }
    ], {
      duration: 620 + Math.round(Math.random() * 240),
      delay: i * 18,
      easing: 'cubic-bezier(0.16, 0.82, 0.32, 1)',
      fill: 'forwards'
    });
    anim.onfinish = () => wisp.remove();
    anim.oncancel = () => wisp.remove();
  }
}

export function sweepRingArc(circleEl, fromOffset, toOffset, duration = 520) {
  if (!circleEl) return;
  circleEl.setAttribute('stroke-dashoffset', String(toOffset));
  if (prefersReducedMotion() || typeof circleEl.animate !== 'function' || fromOffset === toOffset) return;
  circleEl.animate([
    { strokeDashoffset: `${fromOffset}px` },
    { strokeDashoffset: `${toOffset}px` }
  ], { duration, easing: 'cubic-bezier(0.22, 0.88, 0.28, 1)' });
}

export function sweepBars(container) {
  if (!container || prefersReducedMotion()) return;
  const bars = container.querySelectorAll('rect');
  bars.forEach((bar, index) => {
    if (typeof bar.animate !== 'function') return;
    bar.style.transformBox = 'fill-box';
    bar.style.transformOrigin = 'center bottom';
    bar.animate([
      { transform: 'scaleY(0.06)', opacity: 0.35 },
      { transform: 'scaleY(1.03)', opacity: 1, offset: 0.78 },
      { transform: 'scaleY(1)', opacity: 1 }
    ], {
      duration: 420,
      delay: Math.min(260, index * 18),
      easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)',
      fill: 'both'
    });
  });
}

export function sweepHorizontalBars(container) {
  if (!container || prefersReducedMotion()) return;
  container.querySelectorAll('.hbar-fill').forEach((fill, index) => {
    if (typeof fill.animate !== 'function') return;
    fill.style.transformOrigin = 'left center';
    fill.animate([
      { transform: 'scaleX(0.04)', opacity: 0.4 },
      { transform: 'scaleX(1)', opacity: 1 }
    ], {
      duration: 460,
      delay: Math.min(280, index * 24),
      easing: 'cubic-bezier(0.2, 0.85, 0.26, 1)',
      fill: 'both'
    });
  });
}

export function wobbleJar(svgEl, delay = 0) {
  if (!svgEl || prefersReducedMotion() || typeof svgEl.animate !== 'function') return;
  svgEl.style.transformOrigin = '50% 92%';
  svgEl.animate([
    { transform: 'rotate(0deg)' },
    { transform: 'rotate(-7deg)', offset: 0.18 },
    { transform: 'rotate(6deg)', offset: 0.38 },
    { transform: 'rotate(-3.5deg)', offset: 0.58 },
    { transform: 'rotate(2deg)', offset: 0.78 },
    { transform: 'rotate(0deg)' }
  ], { duration: 580, delay, easing: 'ease-out' });
}

export function sloshJar(svgEl) {
  if (!svgEl || prefersReducedMotion() || typeof svgEl.animate !== 'function') return;
  const liquid = svgEl.querySelector('.jar-liquid');
  if (!liquid || typeof liquid.animate !== 'function') return;
  liquid.style.transformOrigin = '50% 50%';
  liquid.animate([
    { transform: 'skewX(0deg) translateY(0px)' },
    { transform: 'skewX(-7deg) translateY(-2px)', offset: 0.25 },
    { transform: 'skewX(6deg) translateY(1px)', offset: 0.52 },
    { transform: 'skewX(-3deg) translateY(-1px)', offset: 0.76 },
    { transform: 'skewX(0deg) translateY(0px)' }
  ], { duration: 640, easing: 'ease-in-out' });
}

export function animateCoinDrop(coinEl, index = 0) {
  if (!coinEl || prefersReducedMotion() || typeof coinEl.animate !== 'function') return;
  coinEl.style.transformBox = 'fill-box';
  coinEl.style.transformOrigin = 'center center';
  const tilt = (Math.random() - 0.5) * 26;
  coinEl.animate([
    { transform: `translateY(-112px) rotate(${tilt}deg) scale(0.84)`, opacity: 0 },
    { transform: 'translateY(4px) rotate(0deg) scale(1.12, 0.84)', opacity: 1, offset: 0.54 },
    { transform: 'translateY(-10px) rotate(-4deg) scale(0.95, 1.07)', opacity: 1, offset: 0.72 },
    { transform: 'translateY(2px) rotate(2deg) scale(1.03, 0.96)', opacity: 1, offset: 0.86 },
    { transform: 'translateY(0px) rotate(0deg) scale(1)', opacity: 1 }
  ], {
    duration: 620,
    delay: Math.min(480, index * 44),
    easing: 'cubic-bezier(0.22, 0.86, 0.3, 1)',
    fill: 'both'
  });
}

export function animateCoinsExitBurst(svgEl, count = 1, variant = 'gold') {
  if (!svgEl || prefersReducedMotion() || count <= 0) return;
  const burst = Math.min(10, Math.max(1, count));
  const faceFill = variant === 'mint' ? 'url(#coinMintFace)' : 'url(#coinGoldFace)';
  const edgeClass = variant === 'mint' ? 'coin-edge-mint' : 'coin-edge-gold';
  for (let i = 0; i < burst; i += 1) {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const startX = 36 + (i % 4) * 16 + (Math.random() - 0.5) * 8;
    const startY = 66 + Math.random() * 26;
    const edge = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    edge.setAttribute('cx', String(startX));
    edge.setAttribute('cy', String(startY + 3));
    edge.setAttribute('rx', '10');
    edge.setAttribute('ry', '4.5');
    edge.setAttribute('class', edgeClass);
    const face = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
    face.setAttribute('cx', String(startX));
    face.setAttribute('cy', String(startY));
    face.setAttribute('rx', '10');
    face.setAttribute('ry', '4.5');
    face.setAttribute('fill', faceFill);
    g.append(edge, face);
    svgEl.append(g);
    const driftX = (Math.random() - 0.5) * 76;
    const spin = (Math.random() - 0.5) * 280;
    const anim = g.animate([
      { transform: 'translate(0px, 0px) rotate(0deg) scale(1)', opacity: 1 },
      { transform: `translate(${driftX * 0.45}px, -68px) rotate(${spin * 0.5}deg) scale(1.14)`, opacity: 1, offset: 0.42 },
      { transform: `translate(${driftX}px, -118px) rotate(${spin}deg) scale(0.55)`, opacity: 0 }
    ], {
      duration: 560 + Math.round(Math.random() * 220),
      delay: i * 48,
      easing: 'cubic-bezier(0.2, 0.8, 0.34, 1)',
      fill: 'forwards'
    });
    anim.onfinish = () => g.remove();
    anim.oncancel = () => g.remove();
  }
}

export function animateCoinExit(svgEl, variant = 'gold') {
  animateCoinsExitBurst(svgEl, 1, variant);
}

export function launchCoinRain(originEl = null) {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  const rect = originEl?.getBoundingClientRect?.();
  const minX = rect ? rect.left : window.innerWidth * 0.2;
  const width = rect ? rect.width : window.innerWidth * 0.6;
  const layer = document.createElement('div');
  layer.className = 'confetti-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);

  for (let i = 0; i < 16; i += 1) {
    const coin = document.createElement('span');
    coin.className = 'coin-rain-piece';
    coin.textContent = '🪙';
    coin.style.left = `${minX + Math.random() * width}px`;
    coin.style.top = '-28px';
    layer.append(coin);
    const anim = coin.animate([
      { opacity: 0, transform: 'translateY(0px) rotate(0deg) scale(0.7)' },
      { opacity: 1, transform: `translateY(${160 + Math.random() * 140}px) rotate(${(Math.random() - 0.5) * 320}deg) scale(1)`, offset: 0.4 },
      { opacity: 0, transform: `translateY(${window.innerHeight * 0.75}px) rotate(${(Math.random() - 0.5) * 620}deg) scale(0.85)` }
    ], {
      duration: 950 + Math.round(Math.random() * 480),
      delay: i * 42,
      easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)',
      fill: 'forwards'
    });
    if (i === 15) anim.onfinish = () => layer.remove();
  }
  window.setTimeout(() => layer.remove(), 2100);
}

export function animateNewRows(container, previousIds, attrName) {
  if (!container || prefersReducedMotion() || !previousIds) return;
  container.querySelectorAll(`[${attrName}]`).forEach((row, index) => {
    const id = row.getAttribute(attrName);
    if (!id || previousIds.has(id) || typeof row.animate !== 'function') return;
    row.animate([
      { opacity: 0, transform: 'translateY(-14px) scale(0.98)' },
      { opacity: 1, transform: 'translateY(0px) scale(1)' }
    ], {
      duration: 340,
      delay: Math.min(120, index * 35),
      easing: 'cubic-bezier(0.2, 0.85, 0.28, 1)',
      fill: 'both'
    });
  });
}

export function squishButton(buttonEl) {
  if (!buttonEl || prefersReducedMotion() || typeof buttonEl.animate !== 'function') return;
  buttonEl.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(0.85)', offset: 0.30 },
    { transform: 'scale(1.055)', offset: 0.70 },
    { transform: 'scale(1)' }
  ], { duration: 290, easing: 'cubic-bezier(0.18, 0.86, 0.28, 1)' });
}

export function quickShake(el) {
  if (!el || prefersReducedMotion() || typeof el.animate !== 'function') return;
  el.animate([
    { transform: 'translateX(0px)' },
    { transform: 'translateX(-6.5px)', offset: 0.16 },
    { transform: 'translateX(6.5px)', offset: 0.34 },
    { transform: 'translateX(-4.5px)', offset: 0.56 },
    { transform: 'translateX(3px)', offset: 0.78 },
    { transform: 'translateX(0px)' }
  ], { duration: 310, easing: 'ease-out' });
}

export function launchConfetti(originEl = null) {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  const rect = originEl?.getBoundingClientRect?.();
  const originX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const originY = rect ? rect.top + rect.height / 2 : window.innerHeight * 0.32;
  const layer = document.createElement('div');
  layer.className = 'confetti-layer';
  layer.setAttribute('aria-hidden', 'true');
  // An open window covers the page, so confetti from inside it has to fall inside it.
  (originEl?.closest?.('dialog[open]') ?? document.body).append(layer);

  const colors = ['#7CF5C8', '#FFC857', '#FF7A7A', '#B89CFF', '#5DB9FF'];
  const pieces = 30;
  for (let i = 0; i < pieces; i += 1) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.left = `${originX}px`;
    piece.style.top = `${originY}px`;
    piece.style.background = colors[i % colors.length];
    const angle = (Math.PI * 2 * i) / pieces + (Math.random() - 0.5) * 0.35;
    const speed = 78 + Math.random() * 148;
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed - 60;
    const rot = (Math.random() - 0.5) * 720;
    layer.append(piece);
    const anim = piece.animate([
      { opacity: 1, transform: 'translate(0px, 0px) rotate(0deg) scale(1)' },
      { opacity: 1, transform: `translate(${dx * 0.7}px, ${dy * 0.7}px) rotate(${rot * 0.6}deg) scale(1.06)`, offset: 0.48 },
      { opacity: 0, transform: `translate(${dx * 1.15}px, ${dy + 220}px) rotate(${rot}deg) scale(0.75)` }
    ], {
      duration: 900 + Math.round(Math.random() * 350),
      easing: 'cubic-bezier(0.18, 0.78, 0.3, 1)',
      fill: 'forwards'
    });
    if (i === pieces - 1) anim.onfinish = () => layer.remove();
  }
  window.setTimeout(() => layer.remove(), 1600);
}

/* v1.9.10 effects. Callers only run these when a screen or window opens, or when data really changed. */

const FULL_SCREEN_WINDOWS = '.sos-fullscreen, .story-fullscreen';
const WINDOW_SCROLLERS = '.dialog-body, .fullscreen-events-list';
const GLIDE = 'cubic-bezier(0.32, 0.72, 0, 1)'; // how iOS moves its own screens
export const SCREEN_SLIDE_MS = 420;
const SETTLE = 'cubic-bezier(0.2, 0.85, 0.28, 1)';
const POP = 'cubic-bezier(0.25, 0.7, 0.35, 1)';
// What the tab bar covers doesn't count as visible.
const ABOVE_TAB_BAR = '0px 0px -84px 0px';

function canAnimate(node) {
  return Boolean(node) && typeof node.animate === 'function' && !prefersReducedMotion();
}

// Removes a temporary node when its animation ends, or shortly after if the page was in the background.
function removeAfter(animation, nodes, maxMs) {
  const remove = () => nodes.forEach(node => node.remove());
  animation.onfinish = remove;
  animation.oncancel = remove;
  window.setTimeout(remove, maxMs);
}

// With `source`, the window grows out of that element instead of popping up in place.
export function animateDialogOpen(dialog, source = null) {
  if (!canAnimate(dialog)) return;
  // ::backdrop can only be reached from CSS, so a short-lived class fades it in.
  dialog.classList.add('is-opening');
  window.setTimeout(() => dialog.classList.remove('is-opening'), 360);
  if (dialog.matches(FULL_SCREEN_WINDOWS)) {
    dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    return;
  }
  if (source) {
    const { x, y } = offsetBetween(dialog.firstElementChild, source);
    dialog.firstElementChild.animate([
      { opacity: 0, transform: `translate(${x}px, ${y}px) scale(0.05)` },
      { opacity: 1, transform: `translate(${x * 0.5}px, ${y * 0.5}px) scale(0.55)`, offset: 0.34 },
      { opacity: 1, transform: 'translate(0px, 0px) scale(1.016)', offset: 0.78 },
      { opacity: 1, transform: 'translate(0px, 0px) scale(1)' }
    ], { duration: 440, easing: 'cubic-bezier(0.3, 0.6, 0.35, 1)' });
    return;
  }
  dialog.firstElementChild?.animate([
    { opacity: 0, transform: 'translateY(16px) scale(0.92)' },
    { opacity: 1, transform: 'translateY(-3px) scale(1.018)', offset: 0.62 },
    { opacity: 1, transform: 'translateY(0px) scale(1)' }
  ], { duration: 340, easing: 'cubic-bezier(0.25, 0.7, 0.35, 1)' });
}

// Call before dialog.close(); run the returned function after it. The window itself closes at once, so
// the app can be used straight away, and only a lifeless copy sinks out of sight, or shrinks back into `source`.
// A window that was pulled down leaves the way it was going, from where the finger let go.
export function prepareDialogExit(dialog, source = null) {
  if (typeof document === 'undefined' || !dialog?.open || !canAnimate(dialog)) return null;
  const pull = pulls.get(dialog) ?? null;
  const target = source && !pull ? offsetBetween(dialog.firstElementChild, source) : null;
  const scrollTops = [...dialog.querySelectorAll(WINDOW_SCROLLERS)].map(node => node.scrollTop);
  const box = dialog.getBoundingClientRect();
  return () => {
    const fullScreen = dialog.matches(FULL_SCREEN_WINDOWS);
    const ghost = document.createElement('div');
    ghost.className = `${dialog.className} dialog-ghost`;
    ghost.classList.remove('is-opening');
    ghost.setAttribute('open', '');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    for (const child of dialog.children) {
      if (!child.matches('.dialog-ghost, .dialog-ghost-backdrop, .confetti-layer, .toast')) ghost.append(child.cloneNode(true));
    }
    const selects = dialog.querySelectorAll('select');
    ghost.querySelectorAll('select').forEach((select, index) => { select.value = selects[index].value; });
    ghost.querySelectorAll('[id], [for]').forEach(node => {
      node.removeAttribute('id');
      node.removeAttribute('for');
    });

    const nodes = [ghost];
    if (!fullScreen) {
      // Pinned in place, because the keyboard may slide away at the same time.
      Object.assign(ghost.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, right: 'auto', maxWidth: 'none', maxHeight: 'none', margin: '0' });
      const backdrop = document.createElement('div');
      backdrop.className = 'dialog-ghost-backdrop';
      backdrop.setAttribute('aria-hidden', 'true');
      nodes.unshift(backdrop);
    }
    // A window that is still open sits in the top layer, so the copy has to fade inside it.
    (document.querySelector('dialog[open]') ?? document.body).append(...nodes);
    ghost.querySelectorAll(WINDOW_SCROLLERS).forEach((node, index) => { node.scrollTop = scrollTops[index] ?? 0; });

    // The window glides away and is gone before the blur behind it clears. Both at once would show two
    // screens through each other.
    const options = { duration: fullScreen ? 340 : 400, easing: target ? 'cubic-bezier(0.4, 0, 0.2, 1)' : GLIDE, fill: 'forwards' };
    const rest = 'translate(0px, 0px) scale(1)';
    if (pull) {
      removeAfter(ghost.animate([{ transform: rest }, { transform: `translate(0px, ${window.innerHeight - box.top - pull.y}px) scale(1)` }], { duration: 300, easing: 'cubic-bezier(0.3, 0.3, 0.6, 1)', fill: 'forwards' }), nodes, 700);
      nodes[0].animate([{ opacity: pull.shade }, { opacity: 0 }], { duration: 280, easing: 'ease-out', fill: 'forwards' });
      return;
    }
    const exit = ghost.animate(fullScreen ? [{ opacity: 1 }, { opacity: 0 }] : target ? [
      { opacity: 1, transform: rest },
      { opacity: 1, transform: `translate(${target.x * 0.6}px, ${target.y * 0.6}px) scale(0.43)`, offset: 0.6 },
      { opacity: 0, transform: `translate(${target.x}px, ${target.y}px) scale(0.05)` }
    ] : [{ transform: rest }, { transform: 'translate(0px, 56px) scale(0.92)' }], options);
    if (!fullScreen && !target) ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 230, easing: 'ease-in-out', fill: 'forwards' });
    const last = fullScreen ? exit : nodes[0].animate([{ opacity: 1 }, { opacity: 0 }], { duration: 370, delay: 150, easing: 'cubic-bezier(0.45, 0, 0.35, 1)', fill: 'both' });
    removeAfter(last, nodes, 900);
  };
}

export function spinUndoGlyph(node) {
  if (!canAnimate(node)) return;
  node.animate([
    { transform: 'rotate(360deg)' },
    { transform: 'rotate(-18deg)', offset: 0.78 },
    { transform: 'rotate(0deg)' }
  ], { duration: 640, delay: 180, easing: 'cubic-bezier(0.3, 0.7, 0.3, 1)', fill: 'backwards' });
}

export function animateToastPop(node) {
  if (!canAnimate(node)) return;
  node.animate([
    { opacity: 0, transform: 'translate(-50%, 26px) scale(0.9)' },
    { opacity: 1, transform: 'translate(-50%, -4px) scale(1.02)', offset: 0.62 },
    { opacity: 1, transform: 'translate(-50%, 0px) scale(1)' }
  ], { duration: 340, easing: 'cubic-bezier(0.25, 0.7, 0.35, 1)' });
}

export function runToastCountdown(line, duration) {
  if (!line) return;
  if (!canAnimate(line)) {
    line.remove();
    return;
  }
  line.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration, easing: 'linear', fill: 'forwards' });
}

const flipTargets = new WeakMap();

export function flipText(node, text, animate = true) {
  if (!node) return;
  const pending = flipTargets.get(node);
  if (pending === text || (pending === undefined && node.textContent === text)) return;
  if (!animate || !canAnimate(node)) {
    flipTargets.delete(node);
    node.textContent = text;
    return;
  }
  flipTargets.set(node, text);
  const turnAway = node.animate([
    { opacity: 1, transform: 'perspective(260px) rotateX(0deg)' },
    { opacity: 0.2, transform: 'perspective(260px) rotateX(90deg)' }
  ], { duration: 150, easing: 'ease-in', fill: 'forwards' });
  turnAway.onfinish = () => {
    turnAway.cancel();
    if (flipTargets.get(node) !== text) return;
    flipTargets.delete(node);
    node.textContent = text;
    node.animate([
      { opacity: 0.2, transform: 'perspective(260px) rotateX(-90deg)' },
      { opacity: 1, transform: 'perspective(260px) rotateX(14deg)', offset: 0.7 },
      { opacity: 1, transform: 'perspective(260px) rotateX(0deg)' }
    ], { duration: 280, easing: 'ease-out' });
  };
}

// The liquid already has its new size; it is scaled from the old height about the bottle's floor.
export function moveLiquid(liquid, surface, fromHeight, toHeight) {
  if (fromHeight === toHeight || toHeight <= 0 || !canAnimate(liquid) || !canAnimate(surface)) return;
  const options = { duration: 620, easing: 'cubic-bezier(0.22, 0.88, 0.28, 1)' };
  liquid.style.transformBox = 'fill-box';
  liquid.style.transformOrigin = 'center bottom';
  liquid.animate([{ transform: `scaleY(${fromHeight / toHeight})` }, { transform: 'scaleY(1)' }], options);
  surface.animate([{ transform: `translateY(${toHeight - fromHeight}px)` }, { transform: 'translateY(0px)' }], options);
}

export function launchBubbles(group, surfaceY, floorY = 102) {
  if (!canAnimate(group)) return;
  const rise = floorY - surfaceY - 4;
  if (rise < 8) return;
  for (let i = 0; i < 10; i += 1) {
    const bubble = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    bubble.setAttribute('cx', String(20 + Math.random() * 40));
    bubble.setAttribute('cy', String(floorY));
    bubble.setAttribute('r', String(1.4 + Math.random() * 2.2));
    bubble.setAttribute('class', 'pod-bubble');
    group.append(bubble);
    const drift = (Math.random() - 0.5) * 10;
    const animation = bubble.animate([
      { opacity: 0, transform: 'translate(0px, 0px)' },
      { opacity: 0.85, transform: `translate(${drift}px, ${-rise * 0.25}px)`, offset: 0.2 },
      { opacity: 0.7, transform: `translate(${-drift}px, ${-rise * 0.85}px)`, offset: 0.85 },
      { opacity: 0, transform: `translate(0px, ${-rise}px)` }
    ], { duration: 700 + Math.random() * 420, delay: i * 55, easing: 'ease-out', fill: 'both' });
    removeAfter(animation, [bubble], 2200);
  }
}

export function growFromLeft(bars) {
  [...bars].forEach((bar, index) => {
    if (!canAnimate(bar)) return;
    bar.style.transformOrigin = 'left center';
    bar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
      duration: 520, delay: Math.min(320, 60 + index * 45), easing: SETTLE, fill: 'backwards'
    });
  });
}

export function growClockBars(lines) {
  [...lines].forEach((line, index) => {
    if (!canAnimate(line)) return;
    line.style.transformOrigin = `${line.getAttribute('x1')}px ${line.getAttribute('y1')}px`;
    line.animate([
      { opacity: 0, transform: 'scale(0)' },
      { opacity: 1, transform: 'scale(1.12)', offset: 0.7 },
      { opacity: 1, transform: 'scale(1)' }
    ], { duration: 360, delay: index * 20, easing: 'ease-out', fill: 'backwards' });
  });
}

// Cells arrive in rows of `weeks`. The last column never overshoots, because the container clips there.
export function popHeatmap(cells, weeks) {
  [...cells].forEach((cell, index) => {
    if (cell.classList.contains('is-future') || !canAnimate(cell)) return;
    const week = index % weeks;
    cell.animate([
      { opacity: 0, transform: 'scale(0.2)' },
      { opacity: 1, transform: `scale(${week === weeks - 1 ? 1 : 1.1})`, offset: 0.7 },
      { opacity: 1, transform: 'scale(1)' }
    ], { duration: 280, delay: week * 28, easing: 'ease-out', fill: 'backwards' });
    if (!cell.classList.contains('is-today')) return;
    cell.animate([
      { transform: 'scale(1)' },
      { transform: 'scale(0.72)', offset: 0.45 },
      { transform: 'scale(1)' }
    ], { duration: 460, delay: weeks * 28 + 280, easing: 'ease-in-out' });
  });
}

// Holds each target's bars back until it scrolls into view, then plays its effect once.
// Returns a function that cancels whatever has not played yet.
export function revealOnScroll(effects, share = 0.35) {
  if (prefersReducedMotion() || typeof IntersectionObserver !== 'function') return () => {};
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      entry.target.classList.remove('awaits-reveal');
      effects.get(entry.target)?.(entry.target);
    }
  }, { threshold: share, rootMargin: ABOVE_TAB_BAR });
  for (const target of effects.keys()) {
    target.classList.add('awaits-reveal');
    observer.observe(target);
  }
  return () => {
    observer.disconnect();
    for (const target of effects.keys()) target.classList.remove('awaits-reveal');
  };
}

// Row positions inside a list. Only read when a row was really added.
export function captureRowTops(container, attrName) {
  if (prefersReducedMotion()) return new Map();
  return new Map([...container.querySelectorAll(`[${attrName}]`)].map(row => [row.getAttribute(attrName), row.offsetTop - container.offsetTop]));
}

export function animateRowInsert(container, attrName, newIds, previousTops) {
  if (prefersReducedMotion()) return;
  const tops = captureRowTops(container, attrName);
  container.querySelectorAll(`[${attrName}]`).forEach(row => {
    if (!canAnimate(row)) return;
    const id = row.getAttribute(attrName);
    if (newIds.has(id)) {
      row.animate([
        { opacity: 0, transform: 'translateX(-32px)' },
        { opacity: 1, transform: 'translateX(0px)' }
      ], { duration: 360, delay: 90, easing: SETTLE, fill: 'backwards' });
      return;
    }
    const shift = (previousTops.get(id) ?? tops.get(id)) - tops.get(id);
    if (shift) row.animate([{ transform: `translateY(${shift}px)` }, { transform: 'translateY(0px)' }], { duration: 340, easing: SETTLE });
  });
}

// Puts a row that was just removed back in its old place, slides it out and closes the gap.
export function slideRowOut(container, row, height, nextRow) {
  if (!canAnimate(row)) return;
  const slot = document.createElement('div');
  slot.className = 'row-leaving';
  slot.setAttribute('aria-hidden', 'true');
  slot.inert = true;
  slot.append(row);
  container.insertBefore(slot, nextRow);
  row.animate([
    { opacity: 1, transform: 'translateX(0%)' },
    { opacity: 0, transform: 'translateX(-100%)' }
  ], { duration: 280, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)', fill: 'forwards' });
  const closeGap = slot.animate([{ height: `${height}px` }, { height: '0px' }], { duration: 240, delay: 230, easing: SETTLE, fill: 'both' });
  removeAfter(closeGap, [slot], 700);
}

export function popBadge(node) {
  if (!canAnimate(node)) return;
  node.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(1.32)', offset: 0.35 },
    { transform: 'scale(0.94)', offset: 0.7 },
    { transform: 'scale(1)' }
  ], { duration: 380, easing: 'ease-out' });
}

/* v1.9.11 effects. Like the ones above, callers only run these when something opens or really changed. */

function build(tag, className, text = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function centreOf(node) {
  const rect = node.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function offsetBetween(node, target) {
  const from = centreOf(node);
  const to = centreOf(target);
  return { x: to.x - from.x, y: to.y - from.y };
}

// Runs once, as soon as that share of the node is on screen. Returns a function that stops waiting.
export function whenOnScreen(node, run, share = 0.6) {
  const observer = new IntersectionObserver(entries => {
    if (entries.at(-1).intersectionRatio < share) return;
    observer.disconnect();
    run();
  }, { threshold: share, rootMargin: ABOVE_TAB_BAR });
  observer.observe(node);
  return () => observer.disconnect();
}

// Shows an icon inside the Today ring in place of its numbers, until close() brings them back.
function openRingMoment(ring, tone, icon) {
  const numbers = ring.querySelector('.ring-center');
  const panel = build('div', `ring-moment ${tone}`);
  const glow = build('i', 'ring-moment-glow');
  const wave = build('i', 'ring-moment-wave');
  const badge = build('span', 'ring-moment-icon', icon);
  panel.setAttribute('aria-hidden', 'true');
  panel.append(glow, badge);
  ring.append(wave, panel);

  const hiding = numbers.animate([
    { opacity: 1, transform: 'scale(1)' },
    { opacity: 0, transform: 'scale(0.92)' }
  ], { duration: 170, easing: 'ease-in', fill: 'forwards' });
  glow.animate([
    { opacity: 0, transform: 'scale(0.3)' },
    { opacity: 1, transform: 'scale(1)' }
  ], { duration: 520, delay: 90, easing: SETTLE, fill: 'both' });
  wave.animate([
    { opacity: 0.9, transform: 'scale(0.9)' },
    { opacity: 0, transform: 'scale(1.2)' }
  ], { duration: 900, delay: 200, easing: SETTLE, fill: 'both' });
  badge.animate([
    { opacity: 0, transform: 'translateY(34px) scale(0.2) rotate(-20deg)' },
    { opacity: 1, transform: 'translateY(-7px) scale(1.2) rotate(7deg)', offset: 0.55 },
    { opacity: 1, transform: 'translateY(2px) scale(0.95) rotate(-3deg)', offset: 0.78 },
    { opacity: 1, transform: 'translateY(0px) scale(1) rotate(0deg)' }
  ], { duration: 600, delay: 120, easing: POP, fill: 'both' });

  return {
    panel,
    icon: badge,
    close() {
      numbers.animate([
        { opacity: 0, transform: 'scale(0.92)' },
        { opacity: 1, transform: 'scale(1)' }
      ], { duration: 300, delay: 160, easing: SETTLE, fill: 'backwards' });
      hiding.cancel();
      const fade = panel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
      removeAfter(fade, [panel, wave], 400);
    }
  };
}

function riseIn(node, delay) {
  node.animate([
    { opacity: 0, transform: 'translateY(12px)' },
    { opacity: 1, transform: 'translateY(0px)' }
  ], { duration: 320, delay, easing: SETTLE, fill: 'both' });
}

export function showMilestone(ring, { icon, title, note }) {
  const moment = openRingMoment(ring, 'is-milestone', icon);
  const name = build('strong', 'ring-moment-title', title);
  const small = build('span', 'ring-moment-note', note);
  moment.panel.append(name, small);
  riseIn(name, 360);
  riseIn(small, 440);
  return moment;
}

// The flame pops up, then the streak rolls on to its new number.
export function showStreak(ring, from, to) {
  const moment = openRingMoment(ring, 'is-streak', '🔥');
  const roll = build('strong', 'ring-moment-roll rounded-num');
  const before = build('span', '', String(from));
  const after = build('span', '', String(to));
  const small = build('span', 'ring-moment-note', 'day streak');
  roll.append(before, after);
  moment.panel.append(roll, small);
  riseIn(roll, 300);
  riseIn(small, 380);
  const turn = { duration: 460, delay: 980, easing: SETTLE, fill: 'both' };
  before.animate([{ transform: 'translateY(0%)' }, { transform: 'translateY(-110%)' }], turn);
  after.animate([{ transform: 'translateY(110%)' }, { transform: 'translateY(0%)' }], turn);
  moment.icon.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(1.16, 1.28) skewX(-3deg)', offset: 0.3 },
    { transform: 'scale(0.97, 1.02) skewX(3deg)', offset: 0.62 },
    { transform: 'scale(1)' }
  ], { duration: 560, delay: 1000, easing: 'ease-out' });
  return moment;
}

// Throws an icon in an arc and shrinks it onto its target. With `coin`, the icon stays and throws that instead.
export function flyTo(icon, target, coin = '') {
  if (!canAnimate(icon)) return;
  const from = centreOf(icon);
  const to = centreOf(target);
  const duration = coin ? 700 : 640;
  // One node moves sideways and the other up and down, which bends the path.
  const rail = build('div', `flying-icon${coin ? ' is-coin' : ''}`);
  const copy = build('span', '', coin || icon.textContent);
  rail.setAttribute('aria-hidden', 'true');
  rail.style.left = `${from.x}px`;
  rail.style.top = `${from.y}px`;
  rail.append(copy);
  document.body.append(rail);
  if (!coin) icon.style.visibility = 'hidden';
  copy.animate([
    { transform: 'translate(-50%, -50%) scale(1)', easing: 'cubic-bezier(0.2, 0.7, 0.5, 1)' },
    { transform: 'translate(-50%, -50%) translateY(-38px) scale(1.04)', offset: 0.3, easing: 'cubic-bezier(0.5, 0, 0.85, 0.7)' },
    { transform: `translate(-50%, -50%) translateY(${to.y - from.y}px) scale(${coin ? 0.5 : 0.32})` }
  ], { duration, fill: 'forwards' });
  const flight = rail.animate([
    { transform: 'translateX(0px)' },
    { transform: `translateX(${to.x - from.x}px)` }
  ], { duration, easing: 'cubic-bezier(0.45, 0, 0.6, 1)', fill: 'forwards' });
  removeAfter(flight, [rail], duration + 200);
}

// A short label that rises from the top of a node and fades.
export function floatLabel(node, text) {
  if (!canAnimate(node)) return;
  const label = build('span', 'float-label rounded-num', text);
  label.setAttribute('aria-hidden', 'true');
  label.style.left = `${centreOf(node).x}px`;
  label.style.top = `${node.getBoundingClientRect().top}px`;
  document.body.append(label);
  const rise = label.animate([
    { opacity: 0, transform: 'translate(-50%, -22px) scale(0.8)' },
    { opacity: 1, transform: 'translate(-50%, -44px) scale(1.06)', offset: 0.25 },
    { opacity: 1, transform: 'translate(-50%, -48px) scale(1)', offset: 0.75 },
    { opacity: 0, transform: 'translate(-50%, -60px) scale(1)' }
  ], { duration: 1700, easing: 'ease-out', fill: 'both' });
  removeAfter(rise, [label], 1900);
}

export function hop(node, height = 8) {
  if (!canAnimate(node)) return;
  node.animate([
    { transform: 'translateY(0px) scale(1)' },
    { transform: `translateY(${-height}px) scale(1.24)`, offset: 0.35 },
    { transform: 'translateY(1px) scale(0.94)', offset: 0.72 },
    { transform: 'translateY(0px) scale(1)' }
  ], { duration: 420, easing: 'ease-out' });
}

// Moves a highlight to another column of its grid. It leaves from where it is now, so quick taps stay smooth.
export function glideTo(pill, column) {
  const animated = canAnimate(pill);
  const from = animated ? centreOf(pill).x : 0;
  if (animated) pill.getAnimations().forEach(animation => animation.cancel());
  pill.style.transform = ''; // it may have followed a swipe
  pill.style.gridColumn = String(column);
  const back = animated ? from - centreOf(pill).x : 0;
  if (!back) return;
  const overshoot = Math.max(-6, Math.min(6, back * -0.035));
  pill.animate([
    { transform: `translateX(${back}px) scaleX(1)` },
    { transform: `translateX(${back * 0.34}px) scaleX(1.2)`, offset: 0.36 },
    { transform: `translateX(${overshoot}px) scaleX(0.985)`, offset: 0.76 },
    { transform: 'translateX(0px) scaleX(1)' }
  ], { duration: 430, easing: 'cubic-bezier(0.3, 0.6, 0.35, 1)' });
}

// Where everything in a list is, read just before the list is redrawn. `keyOf` recognises a row in both.
export function captureRows(list, keyOf) {
  const rows = new Map([...list.children].map(node => [keyOf(node), {
    node, left: node.offsetLeft, top: node.offsetTop, width: node.offsetWidth, height: node.offsetHeight
  }]));
  return { rows, height: list.offsetHeight };
}

// Slides out what is no longer in a redrawn list, closes the gap, and eases in a row that is new to it.
export function animateRowRemoval(list, before, keyOf) {
  if (prefersReducedMotion()) return;
  const wait = 140; // the window it was removed from is still closing
  const visibleTo = list.scrollTop + list.clientHeight + 100;
  const height = list.offsetHeight;
  const moves = [...list.children]
    .map(node => ({ node, top: node.offsetTop, height: node.offsetHeight, old: before.rows.get(keyOf(node)) }))
    .filter(row => row.top < visibleTo);
  const kept = new Set([...list.children].map(keyOf));

  for (const [key, { node, left, top, width, height: rowHeight }] of before.rows) {
    if (kept.has(key)) continue;
    node.classList.add('row-ghost');
    node.setAttribute('aria-hidden', 'true');
    node.inert = true;
    Object.assign(node.style, { position: 'absolute', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${rowHeight}px` });
    list.insertBefore(node, list.lastElementChild);
    const exit = node.animate([
      { opacity: 1, transform: 'translateX(0%)' },
      { opacity: 0, transform: 'translateX(-46%)' }
    ], { duration: 270, delay: wait, easing: 'cubic-bezier(0.5, 0, 0.8, 0.5)', fill: 'both' });
    removeAfter(exit, [node], 800);
  }
  for (const { node, top, height: rowHeight, old } of moves) {
    if (!old) {
      node.animate([
        { opacity: 0, transform: `translateY(${rowHeight * 0.7}px)` },
        { opacity: 1, transform: 'translateY(0px)' }
      ], { duration: 400, delay: wait + 230, easing: SETTLE, fill: 'backwards' });
    } else if (old.top !== top) {
      node.animate([
        { transform: `translateY(${old.top - top}px)` },
        { transform: 'translateY(0px)' }
      ], { duration: 380, delay: wait + 150, easing: SETTLE, fill: 'backwards' });
    }
  }
  if (height < before.height) {
    list.animate([{ height: `${before.height}px` }, { height: `${height}px` }], { duration: 380, delay: wait + 150, easing: SETTLE, fill: 'backwards' });
  }
}

// Chart bars rise one after another once their window has opened.
export function raiseBars(bars, step = 26) {
  [...bars].forEach((bar, index) => {
    if (!canAnimate(bar)) return;
    bar.style.transformBox = 'fill-box';
    bar.style.transformOrigin = 'center bottom';
    bar.animate([
      { transform: 'scaleY(0)' },
      { transform: 'scaleY(1.08)', offset: 0.7 },
      { transform: 'scaleY(1)' }
    ], { duration: 420, delay: 190 + index * step, easing: POP, fill: 'backwards' });
  });
}

// Soft rings that spread from the breathing circle as you breathe out.
export function breatheOut(halo) {
  if (!canAnimate(halo)) return;
  for (let i = 0; i < 3; i += 1) {
    const ripple = build('i', 'breath-ripple');
    halo.prepend(ripple);
    const spread = ripple.animate([
      { opacity: 0, transform: 'scale(0.9)' },
      { opacity: 0.6, transform: 'scale(1.1)', offset: 0.12 },
      { opacity: 0, transform: 'scale(2.35)' }
    ], { duration: 2900, delay: i * 850, easing: 'cubic-bezier(0.2, 0.5, 0.4, 1)', fill: 'both' });
    removeAfter(spread, [ripple], 3200 + i * 850);
  }
}

// Swaps centred words: the old ones rise away while the new ones come up from below.
export function fadeWords(node, text) {
  if (node.textContent === text) return;
  if (!canAnimate(node) || !node.getClientRects().length) {
    node.textContent = text;
    return;
  }
  const old = node.cloneNode(true);
  const oldWidth = node.offsetWidth;
  old.removeAttribute('id');
  old.setAttribute('aria-hidden', 'true');
  old.classList.add('words-leaving');
  node.textContent = text;
  Object.assign(old.style, { left: `${node.offsetLeft + (node.offsetWidth - oldWidth) / 2}px`, top: `${node.offsetTop}px`, width: `${oldWidth}px` });
  node.after(old);
  const rise = old.animate([
    { opacity: 1, transform: 'translateY(0px)' },
    { opacity: 0, transform: 'translateY(-12px)' }
  ], { duration: 380, easing: 'ease-in', fill: 'forwards' });
  removeAfter(rise, [old], 600);
  node.animate([
    { opacity: 0, transform: 'translateY(12px)' },
    { opacity: 1, transform: 'translateY(0px)' }
  ], { duration: 520, delay: 240, easing: SETTLE, fill: 'backwards' });
}

// Changes a story card: the old one leaves and the new one glides in line by line.
// `direction` is 1 for the next card, -1 for the one before and 0 for no movement.
export function slideStory(body, direction, draw) {
  if (!direction || !canAnimate(body) || !body.children.length) {
    draw();
    return;
  }
  const old = body.cloneNode(true);
  old.removeAttribute('id');
  old.setAttribute('aria-hidden', 'true');
  old.classList.add('story-leaving');
  Object.assign(old.style, { left: `${body.offsetLeft}px`, top: `${body.offsetTop}px`, width: `${body.offsetWidth}px` });
  draw();
  body.after(old);
  const exit = old.animate([
    { opacity: 1, transform: 'translateX(0px)' },
    { opacity: 0, transform: `translateX(${-70 * direction}px)` }
  ], { duration: 190, easing: 'ease-in', fill: 'forwards' });
  removeAfter(exit, [old], 400);
  [...body.children].forEach((line, index) => line.animate([
    { opacity: 0, transform: `translateX(${84 * direction}px)` },
    { opacity: 1, transform: 'translateX(0px)' }
  ], { duration: 500, delay: 140 + index * 55, easing: SETTLE, fill: 'backwards' }));
}

// One slow coral pulse of the Today ring, for reaching the daily limit.
export function pulseLimit(ring, delay = 0) {
  if (!canAnimate(ring)) return;
  const glow = build('i', 'limit-glow');
  const wave = build('i', 'limit-wave');
  ring.prepend(wave, glow);
  const swell = glow.animate([
    { opacity: 0, transform: 'scale(0.8)' },
    { opacity: 1, transform: 'scale(1.06)', offset: 0.4 },
    { opacity: 0, transform: 'scale(1.16)' }
  ], { duration: 2300, delay, easing: 'ease-in-out', fill: 'both' });
  removeAfter(swell, [glow, wave], delay + 2600);
  wave.animate([
    { opacity: 0.85, transform: 'scale(0.94)' },
    { opacity: 0, transform: 'scale(1.3)' }
  ], { duration: 1900, delay: delay + 260, easing: 'cubic-bezier(0.2, 0.5, 0.4, 1)', fill: 'both' });
  ring.querySelector('.hero-ring-svg').animate([
    { transform: 'rotate(-90deg) scale(1)' },
    { transform: 'rotate(-90deg) scale(1.045)', offset: 0.4 },
    { transform: 'rotate(-90deg) scale(1)' }
  ], { duration: 1900, delay, easing: 'ease-in-out' });
}

// Lights up a badge tile that was drawn locked, while a copy of its locked look fades out.
export function lightTile(tile) {
  if (!canAnimate(tile)) {
    tile.classList.add('is-unlocked');
    return;
  }
  const locked = tile.cloneNode(true);
  locked.classList.add('badge-tile-locked');
  locked.setAttribute('aria-hidden', 'true');
  Object.assign(locked.style, { left: `${tile.offsetLeft}px`, top: `${tile.offsetTop}px`, width: `${tile.offsetWidth}px`, height: `${tile.offsetHeight}px` });
  tile.after(locked);
  tile.classList.add('is-unlocked');
  const shine = build('i', 'badge-tile-shine');
  const band = build('b', '');
  shine.append(band);
  tile.append(shine);

  removeAfter(locked.animate([{ opacity: 0.45 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }), [locked], 500);
  tile.animate([
    { opacity: 0, transform: 'scale(0.93)' },
    { opacity: 1, transform: 'scale(1.05)', offset: 0.5 },
    { opacity: 1, transform: 'scale(1)' }
  ], { duration: 460, easing: POP });
  tile.querySelector('.badge-icon').animate([
    { transform: 'scale(0.4) rotate(-24deg)' },
    { transform: 'scale(1.55) rotate(9deg)', offset: 0.5 },
    { transform: 'scale(0.94) rotate(-3deg)', offset: 0.76 },
    { transform: 'scale(1) rotate(0deg)' }
  ], { duration: 640, easing: POP });
  const sweep = band.animate([
    { transform: 'translateX(-160%) skewX(-18deg)' },
    { transform: 'translateX(420%) skewX(-18deg)' }
  ], { duration: 780, delay: 240, easing: 'ease-in-out', fill: 'both' });
  removeAfter(sweep, [shine], 1300);
}

/* v1.9.13 effects. Callers only run these when something opens, closes or really changed. */

const errorNoteOf = place => {
  const note = place.classList.contains('dialog-actions') ? place.previousElementSibling : place.nextElementSibling;
  return note?.classList.contains('field-error') ? note : null;
};

// Marks a field as wrong and opens the reason under it. `place` can also be a window's row of buttons,
// for a reason that belongs to no single field; it then opens above them.
export function showFieldError(place, text) {
  const isField = !place.classList.contains('dialog-actions');
  let note = errorNoteOf(place);
  const isNew = !note;
  note ??= build('p', 'field-error');
  note.id = 'fieldError';
  note.textContent = text;
  if (isNew) {
    note.setAttribute('role', 'alert');
    if (isField) place.after(note); else place.before(note);
  }
  if (isField) {
    place.classList.add('has-error');
    place.setAttribute('aria-invalid', 'true');
    place.setAttribute('aria-describedby', note.id);
  }
  if (!canAnimate(place)) return;
  place.animate([
    { transform: 'translateX(0px)' },
    { transform: 'translateX(-9px)', offset: 0.14 },
    { transform: 'translateX(8px)', offset: 0.32 },
    { transform: 'translateX(-6px)', offset: 0.5 },
    { transform: 'translateX(4px)', offset: 0.68 },
    { transform: 'translateX(-2px)', offset: 0.84 },
    { transform: 'translateX(0px)' }
  ], { duration: 460, easing: 'ease-out' });
  if (isNew) note.animate([
    { height: '0px', paddingTop: '0px', opacity: 0 },
    { height: `${note.offsetHeight}px`, opacity: 1 }
  ], { duration: 260, easing: SETTLE });
}

// Takes the error out of a window again. It folds away, unless the window is closing or another error follows.
export function clearFieldErrors(root, fold = true) {
  root.querySelectorAll('.has-error').forEach(field => {
    field.classList.remove('has-error');
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  });
  root.querySelectorAll('.field-error').forEach(note => {
    if (!fold || !canAnimate(note)) {
      note.remove();
      return;
    }
    note.removeAttribute('id');
    note.classList.remove('field-error');
    note.classList.add('field-error-leaving');
    removeAfter(note.animate([
      { height: `${note.offsetHeight}px`, opacity: 1 },
      { height: '0px', paddingTop: '0px', opacity: 0 }
    ], { duration: 200, easing: 'ease-out', fill: 'forwards' }), [note], 400);
  });
}

// The end of a breathing session: the circle blooms, the tick pops in and confetti falls in front.
export function finishBreathing(circle, tick) {
  if (!canAnimate(circle)) return;
  const halo = circle.parentElement;
  const glow = build('i', 'finish-glow');
  halo.prepend(glow);
  removeAfter(glow.animate([
    { opacity: 0, transform: 'scale(0.5)' },
    { opacity: 1, transform: 'scale(1.15)', offset: 0.35 },
    { opacity: 0, transform: 'scale(1.5)' }
  ], { duration: 1500, easing: 'ease-out', fill: 'both' }), [glow], 1900);
  for (let i = 0; i < 2; i += 1) {
    const ripple = build('i', 'breath-ripple');
    halo.prepend(ripple);
    removeAfter(ripple.animate([
      { opacity: 0, transform: 'scale(0.9)' },
      { opacity: 0.8, transform: 'scale(1.15)', offset: 0.15 },
      { opacity: 0, transform: 'scale(2.2)' }
    ], { duration: 1500, delay: 120 + i * 320, easing: 'cubic-bezier(0.2, 0.5, 0.4, 1)', fill: 'both' }), [ripple], 2300);
  }
  circle.animate([
    { transform: getComputedStyle(circle).transform },
    { transform: 'scale(1.26)', offset: 0.34 },
    { transform: 'scale(0.97)', offset: 0.7 },
    { transform: 'scale(1)' }
  ], { duration: 820, easing: POP });
  tick.animate([
    { opacity: 0, transform: 'scale(0.2) rotate(-30deg)' },
    { opacity: 1, transform: 'scale(1.35) rotate(8deg)', offset: 0.55 },
    { opacity: 1, transform: 'scale(0.94) rotate(-2deg)', offset: 0.78 },
    { opacity: 1, transform: 'scale(1) rotate(0deg)' }
  ], { duration: 620, delay: 90, easing: POP, fill: 'backwards' });
  window.setTimeout(() => {
    if (circle.closest('dialog[open]')) launchConfetti(circle);
  }, 230);
}

// The main chart on Trends rises when the screen opens. Longer ranges have more bars, not a longer wait.
export function riseChart(chart) {
  if (chart.querySelector('.hbar-fill')) {
    sweepHorizontalBars(chart);
    return;
  }
  const bars = chart.querySelectorAll('rect');
  const step = Math.min(26, 260 / Math.max(1, bars.length));
  raiseBars(bars, step);
  chart.querySelectorAll('.chart-value').forEach((label, index) => {
    if (!canAnimate(label)) return;
    label.animate([
      { opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'translateY(0px)' }
    ], { duration: 260, delay: 400 + index * step, easing: SETTLE, fill: 'backwards' });
  });
}

// Rows that "Show more" added rise in one after another. Those further down are out of sight anyway.
export function riseRows(rows, wait = 0) {
  [...rows].slice(0, 12).forEach((row, index) => {
    if (!canAnimate(row)) return;
    row.animate([
      { opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'translateY(0px)' }
    ], { duration: 340, delay: wait + index * 45, easing: SETTLE, fill: 'backwards' });
  });
}

// Redraws a list with more or fewer rows. The list grows or shrinks to its new height, with its button at the end.
export function unfoldList(list, rowAttr, footerClass, redraw) {
  if (!canAnimate(list)) {
    redraw();
    return;
  }
  const rowsOf = () => [...list.querySelectorAll(`[${rowAttr}]`)];
  const before = list.offsetHeight;
  const old = rowsOf().map(row => ({ row, id: row.getAttribute(rowAttr), top: row.offsetTop, left: row.offsetLeft, width: row.offsetWidth, height: row.offsetHeight }));
  redraw();
  const after = list.offsetHeight;
  const known = new Set(old.map(({ id }) => id));
  const kept = new Set(rowsOf().map(row => row.getAttribute(rowAttr)));
  const pace = { duration: 380, easing: SETTLE };

  list.classList.add('is-unfolding');
  const resize = list.animate([{ height: `${before}px` }, { height: `${after}px` }], pace);
  const settle = () => list.classList.remove('is-unfolding');
  resize.onfinish = settle;
  window.setTimeout(settle, 600);
  list.querySelector(footerClass)?.animate([{ transform: `translateY(${before - after}px)` }, { transform: 'translateY(0px)' }], pace);
  riseRows(rowsOf().filter(row => !known.has(row.getAttribute(rowAttr))), 90);
  for (const { row, id, top, left, width, height } of old) {
    if (kept.has(id)) continue;
    row.removeAttribute(rowAttr);
    row.classList.add('row-ghost');
    row.setAttribute('aria-hidden', 'true');
    row.inert = true;
    Object.assign(row.style, { position: 'absolute', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    list.append(row);
    removeAfter(row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 100, easing: 'ease-out', fill: 'forwards' }), [row], 300);
  }
}

// Opens or closes a <details> section at a readable pace. A tap halfway turns it around from where it is.
export function toggleSection(section) {
  const body = section.querySelector('.settings-section-body');
  if (!canAnimate(body)) {
    section.open = !section.open;
    return;
  }
  const opening = !section.open || section.classList.contains('is-closing');
  const from = section.open ? body.offsetHeight : 0;
  settleSection(section);
  section.open = true;
  const full = body.offsetHeight;
  section.classList.toggle('is-closing', !opening);
  body.classList.add('is-unfolding');
  const folded = { height: '0px', paddingBottom: '0px', opacity: 0 };
  const start = from ? { height: `${from}px`, opacity: 1 } : folded;
  const move = body.animate([start, opening ? { height: `${full}px`, opacity: 1 } : folded], {
    duration: opening ? 340 : 260, easing: opening ? SETTLE : 'cubic-bezier(0.4, 0, 0.3, 1)', fill: 'forwards'
  });
  move.onfinish = () => {
    if (!opening) section.open = false;
    settleSection(section);
  };
}

// Ends any movement at once, for when the window closes or a section is opened directly.
export function settleSection(section) {
  const body = section.querySelector('.settings-section-body');
  section.classList.remove('is-closing');
  body.classList.remove('is-unfolding');
  body.getAnimations?.().forEach(animation => animation.cancel());
}

function shownAfter(card) {
  const cards = [...card.parentElement.children];
  return cards.slice(cards.indexOf(card) + 1).filter(node => node.offsetHeight && !node.classList.contains('card-ghost'));
}

// Two cards can come and go together, so these moves add up instead of replacing each other.
function slideInto(nodes, shift, delay = 0) {
  if (!shift) return;
  for (const node of nodes) {
    node.animate([{ transform: `translateY(${shift}px)` }, { transform: 'translateY(0px)' }], {
      duration: 400, delay, easing: SETTLE, fill: 'backwards', composite: 'add'
    });
  }
}

// Shows a card. Whatever is below it moves down to make room.
export function cardArrives(card) {
  if (!canAnimate(card)) {
    card.hidden = false;
    return;
  }
  const next = shownAfter(card);
  const top = next[0]?.offsetTop;
  card.hidden = false;
  if (next.length) slideInto(next, top - next[0].offsetTop);
  card.animate([
    { opacity: 0, transform: 'translateY(-14px) scale(0.94)' },
    { opacity: 1, transform: 'translateY(0px) scale(1.012)', offset: 0.7 },
    { opacity: 1, transform: 'translateY(0px) scale(1)' }
  ], { duration: 420, delay: 110, easing: POP, fill: 'backwards' });
}

// Hides a card at once. A lifeless copy fades out while whatever is below moves up.
export function cardLeaves(card) {
  if (!canAnimate(card)) {
    card.hidden = true;
    return;
  }
  const next = shownAfter(card);
  const top = next[0]?.offsetTop;
  const ghost = card.cloneNode(true);
  ghost.classList.add('card-ghost');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.removeAttribute('aria-live');
  ghost.inert = true;
  [ghost, ...ghost.querySelectorAll('[id], [for]')].forEach(node => {
    node.removeAttribute('id');
    node.removeAttribute('for');
  });
  Object.assign(ghost.style, { left: `${card.offsetLeft}px`, top: `${card.offsetTop}px`, width: `${card.offsetWidth}px`, height: `${card.offsetHeight}px` });
  card.before(ghost);
  card.hidden = true;
  if (next.length) slideInto(next, top - next[0].offsetTop, 110);
  removeAfter(ghost.animate([
    { opacity: 1, transform: 'translateY(0px) scale(1)' }, { opacity: 0, transform: 'translateY(-10px) scale(0.95)' }
  ], { duration: 210, easing: 'ease-in', fill: 'forwards' }), [ghost], 500);
}

/* v1.9.14 effects: turning to another month, year or range. `direction` is -1 for the past and 1 for the way back. */

export function turnLabel(node, text, direction) {
  if (node.textContent === text) return;
  node.textContent = text;
  if (!direction || !canAnimate(node)) return;
  node.animate([
    { opacity: 0, transform: `translateX(${direction * 26}px)` }, { opacity: 1, transform: 'translateX(0px)' }
  ], { duration: 300, easing: SETTLE });
}

// Redraws part of a screen. The new content comes in from the side of its time, and the height follows.
export function turnPage(page, direction, draw) {
  if (!canAnimate(page) || !page.offsetHeight) {
    draw();
    return;
  }
  const before = page.offsetHeight;
  draw();
  const after = page.offsetHeight;
  page.classList.add('is-unfolding');
  if (before !== after) page.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 360, easing: SETTLE });
  window.setTimeout(() => page.classList.remove('is-unfolding'), 620);
  [...page.children].slice(0, 14).forEach((part, index) => {
    if (part.hidden) return;
    part.animate([
      { opacity: 0, transform: `translateX(${direction * 44}px)` }, { opacity: 1, transform: 'translateX(0px)' }
    ], { duration: 330, delay: Math.min(index, 8) * 24, easing: SETTLE, fill: 'backwards' });
  });
}

/* v1.9.15 effects */

// Moves the parts of the storage bar from their old sizes to the new ones. Both are on the same scale, so less is shorter.
export function moveStorage(bars, from, to) {
  const sum = sizes => sizes.reduce((all, size) => all + size, 0);
  const scale = Math.max(sum(from), sum(to), 1);
  const width = size => `${size ? Math.max(1.5, (size / scale) * 97) : 0}%`;
  bars.forEach((bar, index) => {
    bar.style.width = width(to[index]);
    if (canAnimate(bar)) bar.animate([{ width: width(from[index]) }, { width: width(to[index]) }], { duration: 820, delay: index * 110, easing: SETTLE, fill: 'backwards' });
  });
}

// The Today ring fills up as the launch screen fades. `wait` is how long that screen still covers it.
export function fillRing({ ring, smoke, count, value, wait = 200 }) {
  if (!canAnimate(ring)) return;
  const empty = ring.getAttribute('stroke-dasharray');
  const filled = ring.getAttribute('stroke-dashoffset');
  if (filled !== empty) ring.animate([{ strokeDashoffset: `${empty}px` }, { strokeDashoffset: `${filled}px` }], { duration: 950, delay: wait, easing: 'cubic-bezier(0.22, 0.88, 0.28, 1)', fill: 'backwards' });
  smoke.animate([{ transform: 'translateY(100%)' }, { transform: smoke.style.transform }], { duration: 1100, delay: wait, easing: SETTLE, fill: 'backwards' });
  const text = count.textContent;
  window.setTimeout(() => {
    if (count.textContent === text) animateNumber(count, 0, value, number => Math.round(number).toLocaleString(), { duration: 900 }); // unless a puff was just recorded
  }, wait);
}

// Lets a chart or list follow the finger sideways, with what comes before and after it on either side.
// `earlier` and `later` are ready-drawn copies, or null where there is nothing more.
export function startSwipe(page, earlier, later) {
  const follows = canAnimate(page);
  const style = getComputedStyle(page);
  const left = parseFloat(style.paddingLeft);
  const width = page.clientWidth - left - parseFloat(style.paddingRight);
  const span = width + 24;
  let at = 0;
  const addSide = (node, x) => {
    node.classList.add('swipe-side');
    node.setAttribute('aria-hidden', 'true');
    node.inert = true;
    Object.assign(node.style, { left: `${left + x}px`, top: style.paddingTop, width: `${width}px` });
    page.append(node);
  };
  const slide = (nodes, from, to, duration) => nodes.forEach(node => node.animate([
    { transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }
  ], { duration, easing: SETTLE, fill: 'both' }));
  const clear = () => {
    page.classList.remove('is-swiping');
    page.style.removeProperty('--swipe');
    page.querySelectorAll(':scope > .swipe-side').forEach(node => node.remove());
  };
  if (follows) {
    page.classList.add('is-swiping');
    if (earlier) addSide(earlier, -span);
    if (later) addSide(later, span);
  }
  return {
    move(x) {
      at = (x > 0 && !earlier) || (x < 0 && !later) ? x * 0.22 : x; // nothing further that way, so it only gives a little
      if (follows) page.style.setProperty('--swipe', `${at}px`);
    },
    // Lets go. It turns the page if it was pulled or flicked far enough, and springs back if not.
    release(speed, turn) {
      const far = Math.abs(at) > width * 0.26 || (Math.abs(speed) > 0.45 && Math.abs(at) > 24);
      const step = far && at > 0 && earlier ? 1 : far && at < 0 && later ? -1 : 0;
      if (!follows) {
        if (step) turn(step);
        return;
      }
      if (!step) {
        const nodes = [...page.children];
        page.style.removeProperty('--swipe');
        slide(nodes, at, 0, 340);
        window.setTimeout(() => {
          nodes.forEach(node => node.getAnimations().forEach(animation => animation.cancel()));
          clear();
        }, 350);
        return;
      }
      // The old page becomes a lifeless copy that leaves, and the real one is drawn in its place.
      const before = page.offsetHeight;
      const old = build('div', '');
      old.append(...[...page.childNodes].filter(node => !node.classList?.contains('swipe-side')));
      clear();
      turn(step);
      const after = page.offsetHeight;
      const drawn = [...page.children];
      page.classList.add('is-swiping');
      addSide(old, 0);
      slide(drawn, at - step * span, 0, 320);
      slide([old], at, step * span, 320);
      if (before !== after) page.animate([{ height: `${before}px` }, { height: `${after}px` }], { duration: 320, easing: SETTLE });
      window.setTimeout(() => {
        drawn.forEach(node => node.getAnimations().forEach(animation => animation.cancel()));
        clear();
      }, 330);
    }
  };
}

// Folds the empty months of a year chart out and in. A second tap turns it around from where it is.
export function unfoldMonths(list, open) {
  if (!canAnimate(list)) {
    list.hidden = !open;
    return;
  }
  const from = list.hidden ? 0 : list.offsetHeight;
  list.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
  list.hidden = false;
  const full = { height: `${list.offsetHeight}px`, marginTop: getComputedStyle(list).marginTop, opacity: 1 };
  const shut = { height: '0px', marginTop: '0px', paddingTop: '0px', paddingBottom: '0px', opacity: 0 };
  const start = from ? { height: `${from}px`, opacity: 1 } : shut;
  list.classList.add('is-unfolding');
  const fold = list.animate([start, open ? full : shut], { duration: open ? 400 : 280, easing: SETTLE });
  fold.onfinish = () => {
    list.classList.remove('is-unfolding');
    list.hidden = !open;
  };
  if (!open || from) return;
  [...list.children].forEach((row, index) => row.animate([
    { opacity: 0, transform: 'translateY(-12px)' }, { opacity: 1, transform: 'translateY(0px)' }
  ], { duration: 300, delay: 50 + index * 34, easing: SETTLE, fill: 'backwards' }));
}

// Slides the highlight of a row of amounts from one button to another. The button itself stays the one
// that is highlighted; only the moving copy comes and goes.
export function glidePreset(host, from, to) {
  if (!canAnimate(to) || !to.offsetHeight) return;
  if (!from) {
    to.animate([{ transform: 'scale(0.86)' }, { transform: 'scale(1.07)', offset: 0.6 }, { transform: 'scale(1)' }], { duration: 300, easing: POP });
    return;
  }
  host.querySelectorAll('.preset-glide').forEach(pill => pill.remove());
  host.querySelectorAll('.is-arriving').forEach(chip => chip.classList.remove('is-arriving'));
  const frame = host.getBoundingClientRect();
  const end = to.getBoundingClientRect();
  const begin = from.getBoundingClientRect();
  const x = begin.left - end.left;
  const y = begin.top - end.top;
  const pill = build('i', 'preset-glide');
  pill.setAttribute('aria-hidden', 'true');
  Object.assign(pill.style, { left: `${end.left - frame.left}px`, top: `${end.top - frame.top}px`, width: `${end.width}px`, height: `${end.height}px` });
  host.append(pill);
  to.classList.add('is-arriving');
  const glide = pill.animate([
    { transform: `translate(${x}px, ${y}px) scaleX(1)` },
    { transform: `translate(${x * 0.34}px, ${y * 0.34}px) scaleX(${y ? 1 : 1.18})`, offset: 0.36 },
    { transform: `translate(${x * -0.035}px, 0px) scaleX(0.985)`, offset: 0.76 },
    { transform: 'translate(0px, 0px) scaleX(1)' }
  ], { duration: 400, easing: 'cubic-bezier(0.3, 0.6, 0.35, 1)' });
  const settle = () => {
    if (!pill.isConnected) return;
    pill.remove();
    to.classList.remove('is-arriving');
  };
  glide.onfinish = settle;
  window.setTimeout(settle, 700);
}

// A tick draws itself in place of a button's icon, for a file that is ready.
export function drawTick(icon) {
  if (!canAnimate(icon) || icon.hidden) return;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'draw-tick');
  svg.setAttribute('aria-hidden', 'true');
  const [circle, tick] = ['M12 2.6a9.4 9.4 0 1 1 0 18.8 9.4 9.4 0 0 1 0-18.8', 'm7.6 12.4 3 3 5.8-6.4'].map(d => {
    const path = document.createElementNS(ns, 'path');
    for (const [name, value] of [['d', d], ['pathLength', '1'], ['stroke-dasharray', '1']]) path.setAttribute(name, value);
    svg.append(path);
    return path;
  });
  icon.hidden = true;
  icon.after(svg);
  const draw = [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }];
  circle.animate(draw, { duration: 420, easing: 'ease-in-out', fill: 'backwards' });
  tick.animate(draw, { duration: 260, delay: 380, easing: 'ease-out', fill: 'backwards' });
  svg.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.28)', offset: 0.4 }, { transform: 'scale(1)' }], { duration: 360, delay: 560, easing: 'ease-out' });
  window.setTimeout(() => {
    svg.remove();
    icon.hidden = false;
    if (canAnimate(icon)) icon.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
  }, 2300);
}

// The status pill changes its width, colours and words together. `draw` makes the change itself.
export function changeStatus(pill, draw) {
  if (!canAnimate(pill)) {
    draw();
    return;
  }
  const look = () => {
    const { color, backgroundColor, borderColor } = getComputedStyle(pill);
    return { width: `${pill.offsetWidth}px`, color, backgroundColor, borderColor };
  };
  const from = look();
  draw();
  pill.animate([from, look()], { duration: 380, easing: SETTLE });
  pill.lastElementChild.animate([{ opacity: 0, transform: 'translateY(9px)' }, { opacity: 1, transform: 'translateY(0px)' }], { duration: 300, delay: 90, easing: SETTLE, fill: 'backwards' });
  pill.querySelector('.status-dot').animate([
    { transform: 'scale(1)' }, { transform: 'scale(2)', offset: 0.35 }, { transform: 'scale(0.8)', offset: 0.7 }, { transform: 'scale(1)' }
  ], { duration: 620, easing: 'ease-out' });
}

/* v1.9.19: swiping between the screens */

let finishScreens = null;

// Ends a slide that is still under way, so another screen can open at once.
export function settleScreens() {
  finishScreens?.();
}

// Lets the open screen follow the finger, with its neighbours on either side and the tab highlight along.
// `before` and `after` are hidden screens, or null at either end.
export function startScreenSwipe(before, screen, after, { pill, tabs }) {
  const follows = canAnimate(screen);
  const shell = screen.closest('.app-shell');
  const width = shell.offsetWidth;
  const span = width + 28; // the margin of the page on both sides
  const sides = [[before, -1], [after, 1]].filter(([side]) => side);
  const reset = node => {
    ['position', 'top', 'left', 'width', 'transform'].forEach(name => node.style.removeProperty(name));
    node.inert = false;
  };
  const place = (node, top) => {
    Object.assign(node.style, { position: 'absolute', top: `${top}px`, left: '0', width: '100%' });
    node.inert = true;
    node.hidden = false;
  };
  const finish = () => {
    finishScreens = null;
    window.clearTimeout(timer);
    for (const node of [before, screen, after]) {
      if (!node) continue;
      moving.forEach(animation => animation.cancel());
      reset(node);
      node.hidden = !node.classList.contains('is-active');
    }
    pill.style.transform = '';
  };
  const slide = (node, from, to, duration) => moving.push(node.animate([
    { transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }
  ], { duration, easing: GLIDE, fill: 'both' }));
  let moving = [];
  let timer = 0;
  let at = 0;
  if (follows) {
    // Beside the open screen, at the height where it will be: a screen always opens at its top.
    const top = screen.offsetTop + window.scrollY;
    sides.forEach(([side, place1]) => {
      place(side, top);
      side.style.transform = `translateX(${place1 * span}px)`;
    });
    finishScreens = finish;
  }
  const centres = follows ? tabs.map(tab => (tab ? centreOf(tab).x : 0)) : [];
  return {
    canInterrupt: true,
    move(x) {
      at = (x > 0 && !before) || (x < 0 && !after) ? x * 0.22 : Math.max(-span, Math.min(span, x));
      if (!follows) return;
      screen.style.transform = `translateX(${at}px)`;
      sides.forEach(([side, place1]) => { side.style.transform = `translateX(${at + place1 * span}px)`; });
      const toward = at > 0 ? before && centres[0] : after && centres[2];
      pill.style.transform = toward ? `translateX(${(toward - centres[1]) * Math.abs(at) / span}px)` : '';
    },
    // Lets go. It opens the next screen if it was pulled or flicked far enough, and springs back if not.
    // `turn` gets -1 for the screen before and 1 for the one after.
    release(speed, turn) {
      const along = speed * Math.sign(at); // flicking back cancels
      const far = (Math.abs(at) > width * 0.34 && along > -0.2) || (along > 0.4 && Math.abs(at) > 24);
      const step = far && at > 0 && before ? -1 : far && at < 0 && after ? 1 : 0;
      if (!follows) {
        if (step) turn(step);
        return;
      }
      if (!step) {
        slide(screen, at, 0, 360);
        sides.forEach(([side, place1]) => slide(side, at + place1 * span, place1 * span, 360));
        if (pill.style.transform) moving.push(pill.animate([{ transform: pill.style.transform }, { transform: 'translateX(0px)' }], { duration: 360, easing: GLIDE }));
        pill.style.transform = '';
        timer = window.setTimeout(finish, 370);
        return;
      }
      const next = step < 0 ? before : after;
      const other = step < 0 ? after : before;
      const scrolled = window.scrollY;
      const top = screen.getBoundingClientRect().top;
      [next, other].forEach(node => node && reset(node));
      turn(step); // opens it for real, at the top of the page
      place(screen, top - shell.getBoundingClientRect().top); // the old one leaves from where it was
      screen.style.transform = '';
      const duration = Math.round(Math.max(260, Math.min(420, (span - Math.abs(at)) / Math.max(0.9, Math.abs(speed)))));
      slide(next, at + step * span, 0, duration);
      slide(screen, at, -step * span, duration);
      const header = shell.querySelector('.topbar');
      if (scrolled > 60) header.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: 'ease-out' });
      finishScreens = finish;
      timer = window.setTimeout(finish, duration + 10);
    }
  };
}

/* v1.9.20 effects */

// A tapped tab slides its screen in, the way a swipe does. Call before the screens change, with the one that is
// open; run the returned function with the new one once it is open at the top of the page. `direction` is 1 for
// a tab further right.
export function prepareScreenSlide(old, direction) {
  if (!canAnimate(old)) return () => {};
  const top = old.getBoundingClientRect().top;
  const scrolled = window.scrollY;
  return next => {
    const shell = old.closest('.app-shell');
    const span = (shell.offsetWidth + 28) * direction;
    Object.assign(old.style, { position: 'absolute', top: `${top - shell.getBoundingClientRect().top}px`, left: '0', width: '100%' });
    old.inert = true;
    old.hidden = false;
    const slide = (node, from, to) => node.animate([
      { transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }
    ], { duration: SCREEN_SLIDE_MS, easing: GLIDE, fill: 'both' });
    const moves = [slide(next, span, 0), slide(old, 0, -span)];
    if (scrolled > 60) shell.querySelector('.topbar').animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: 'ease-out' });
    const finish = () => {
      finishScreens = null;
      window.clearTimeout(timer);
      moves.forEach(move => move.cancel());
      ['position', 'top', 'left', 'width'].forEach(name => old.style.removeProperty(name));
      old.inert = false;
      old.hidden = !old.classList.contains('is-active');
    };
    finishScreens = finish;
    moves[0].onfinish = finish;
    const timer = window.setTimeout(finish, SCREEN_SLIDE_MS + 400); // if the page was in the background
  };
}

// Windows that are being pulled down by their heading: how far they are, and how much of the blur behind is left.
const pulls = new WeakMap();

export function pullDialog(dialog, y) {
  if (!canAnimate(dialog)) return;
  const card = dialog.firstElementChild;
  const share = Math.max(0, Math.min(1, y / (window.innerHeight - dialog.offsetTop)));
  const shade = 1 - share * 0.9;
  pulls.set(dialog, { y, shade });
  card.style.transform = `translateY(${y}px) scale(${1 - share * 0.06})`;
  dialog.style.setProperty('--shade', String(shade));
}

// Puts a pulled window back at rest, at once.
export function settlePull(dialog) {
  if (!pulls.has(dialog)) return;
  window.cancelAnimationFrame(pulls.get(dialog).frame);
  pulls.delete(dialog);
  dialog.firstElementChild.style.transform = '';
  dialog.style.removeProperty('--shade');
}

// Lets it spring back from where it was let go.
export function springBack(dialog) {
  const from = pulls.get(dialog)?.y;
  if (!from) {
    settlePull(dialog);
    return;
  }
  const started = performance.now();
  const step = now => {
    const left = (1 - Math.min(1, Math.max(0, (now - started) / 320))) ** 3;
    if (!left || !dialog.open) {
      settlePull(dialog);
      return;
    }
    pullDialog(dialog, from * left);
    pulls.get(dialog).frame = requestAnimationFrame(step);
  };
  pulls.get(dialog).frame = requestAnimationFrame(step);
}

// Lights up one bar of a chart, with a bubble over it that says what it stands for.
export function showReading(chart, mark) {
  let bubble = document.querySelector('.chart-reading:not(.is-leaving)');
  if (!bubble) {
    bubble = build('div', 'chart-reading rounded-num');
    bubble.setAttribute('aria-hidden', 'true'); // each bar has a label of its own
    bubble.append(build('strong', ''), build('span', ''));
    document.body.append(bubble);
    if (canAnimate(bubble)) bubble.animate([{ opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1 }], { duration: 160, easing: 'ease-out' });
  }
  chart.classList.add('is-read');
  chart.querySelectorAll('.is-read-now').forEach(other => { if (other !== mark) other.classList.remove('is-read-now'); });
  mark.classList.add('is-read-now');
  bubble.firstElementChild.textContent = mark.dataset.read;
  bubble.lastElementChild.textContent = mark.dataset.readWhen;
  const box = mark.getBoundingClientRect();
  const x = Math.max(8, Math.min(window.innerWidth - bubble.offsetWidth - 8, box.left + box.width / 2 - bubble.offsetWidth / 2));
  bubble.style.transform = `translate(${x}px, ${Math.max(8, box.top - bubble.offsetHeight - 24)}px)`;
}

export function hideReading(chart) {
  chart.classList.remove('is-read');
  chart.querySelectorAll('.is-read-now').forEach(mark => mark.classList.remove('is-read-now'));
  const bubble = document.querySelector('.chart-reading:not(.is-leaving)');
  if (!bubble) return;
  if (!canAnimate(bubble)) {
    bubble.remove();
    return;
  }
  bubble.classList.add('is-leaving');
  removeAfter(bubble.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' }), [bubble], 300);
}

const rollTargets = new WeakMap();

// Turns the digits that change, like a counter. `before` is what the number was and `text` what it becomes;
// it rolls upwards when it grows. Calling it again with the same text lets a roll or a count run on.
export function rollDigits(node, before, text, grows) {
  if (rollTargets.get(node) === text) return;
  const counting = numberFrames.get(node);
  if (before === text && counting) return;
  if (counting) {
    cancelAnimationFrame(counting.frame);
    numberFrames.delete(node);
  }
  rollTargets.delete(node);
  if (before === text || !canAnimate(node) || !node.getClientRects().length) {
    if (node.textContent !== text) node.textContent = text;
    return;
  }
  rollTargets.set(node, text);
  const way = grows ? 1 : -1;
  const turns = [];
  node.replaceChildren(...[...text].map((digit, index) => {
    const last = before.at(index - text.length) ?? ''; // a number that gets longer has no digit there yet
    if (last === digit || !/\d/.test(digit)) return document.createTextNode(digit);
    const column = build('span', 'digit-roll');
    const from = build('i', '', /\d/.test(last) ? last : '');
    const to = build('i', '', digit);
    [from, to].forEach(part => part.setAttribute('aria-hidden', 'true'));
    column.append(build('b', '', digit), from, to); // the first one keeps the space, and is what is read out
    const timing = { duration: 440, delay: (text.length - 1 - index) * 45, easing: 'cubic-bezier(0.3, 1.25, 0.5, 1)', fill: 'both' };
    turns.push([from, [{ transform: 'translateY(0%)' }, { transform: `translateY(${-way * 105}%)` }], timing]);
    turns.push([to, [{ transform: `translateY(${way * 105}%)` }, { transform: 'translateY(0%)' }], timing]);
    return column;
  }));
  const settle = () => {
    if (rollTargets.get(node) !== text) return;
    rollTargets.delete(node);
    if (!numberFrames.has(node)) node.textContent = text;
  };
  turns.forEach(([part, frames, timing]) => part.animate(frames, timing));
  window.setTimeout(settle, 460 + text.length * 45);
}

// Today's ring shrinks into the small header as you scroll, and grows again on the way up. It follows the scroll,
// so nothing plays by itself. Returns how small it is, from 0 to 1.
export function shrinkRing(ring, header, scrolled) {
  const share = prefersReducedMotion() ? 0 : Math.min(1, Math.max(0, (scrolled - 70) / 170));
  const late = Math.max(0, (share - 0.45) / 0.55);
  // Not `transform`, which belongs to the shake when a puff is recorded.
  ring.style.translate = share ? `0 ${share * 46}px` : '';
  ring.style.scale = share ? String(1 - share * 0.55) : '';
  ring.style.opacity = share ? String(1 - late) : '';
  ring.classList.toggle('is-shrunk', share > 0.5);
  header.style.opacity = String(late);
  header.style.transform = `translateY(${(late - 1) * 100}%)`;
  return share;
}

// A new month empties the Money jar: its coins rise out one after another while the total counts down. Returns how
// long that takes, or 0 when nothing moves.
export function emptyJar(coins, total, paise, format) {
  if (!canAnimate(total)) return 0;
  const step = Math.min(42, 700 / Math.max(1, coins.length));
  [...coins].reverse().forEach((coin, index) => coin.animate([
    { opacity: 1, transform: 'translateY(0px)' },
    { opacity: 1, transform: 'translateY(-34px)', offset: 0.5 },
    { opacity: 0, transform: 'translateY(-96px)' }
  ], { duration: 460, delay: index * step, easing: 'cubic-bezier(0.5, 0, 0.7, 0.5)', fill: 'forwards' }));
  animateNumber(total, paise, 0, format, { duration: 900 });
  return Math.max(900, 460 + coins.length * step);
}
