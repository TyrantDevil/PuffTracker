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
  const previousFrame = numberFrames.get(node);
  if (previousFrame) cancelAnimationFrame(previousFrame);

  if (prefersReducedMotion() || !Number.isFinite(fromValue) || fromValue === toValue) {
    node.textContent = formatFn(toValue);
    numberFrames.delete(node);
    return;
  }

  const started = performance.now();
  const delta = toValue - fromValue;
  const step = now => {
    const progress = Math.min(1, (now - started) / duration);
    const eased = 1 - ((1 - progress) ** 3);
    const current = fromValue + delta * eased;
    node.textContent = formatFn(progress < 1 ? current : toValue);
    if (progress < 1) {
      numberFrames.set(node, requestAnimationFrame(step));
    } else {
      numberFrames.delete(node);
    }
  };
  numberFrames.set(node, requestAnimationFrame(step));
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
  ], {
    duration,
    easing: 'cubic-bezier(0.22, 0.88, 0.28, 1)'
  });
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
      delay: Math.min(260, index * 20),
      easing: 'cubic-bezier(0.2, 0.85, 0.25, 1)',
      fill: 'both'
    });
  });
}

export function wobbleJar(svgEl) {
  if (!svgEl || prefersReducedMotion() || typeof svgEl.animate !== 'function') return;
  svgEl.style.transformOrigin = '50% 92%';
  svgEl.animate([
    { transform: 'rotate(0deg)' },
    { transform: 'rotate(-6deg)', offset: 0.2 },
    { transform: 'rotate(5deg)', offset: 0.42 },
    { transform: 'rotate(-3deg)', offset: 0.64 },
    { transform: 'rotate(1.5deg)', offset: 0.82 },
    { transform: 'rotate(0deg)' }
  ], {
    duration: 540,
    easing: 'ease-out'
  });
}

export function animateCoinDrop(coinEl, index = 0) {
  if (!coinEl || prefersReducedMotion() || typeof coinEl.animate !== 'function') return;
  coinEl.style.transformBox = 'fill-box';
  coinEl.style.transformOrigin = 'center center';
  coinEl.animate([
    { transform: 'translateY(-92px) scale(0.85)', opacity: 0 },
    { transform: 'translateY(4px) scale(1.08, 0.9)', opacity: 1, offset: 0.56 },
    { transform: 'translateY(-6px) scale(0.96, 1.05)', opacity: 1, offset: 0.78 },
    { transform: 'translateY(0px) scale(1)', opacity: 1 }
  ], {
    duration: 560,
    delay: Math.min(180, index * 55),
    easing: 'cubic-bezier(0.22, 0.85, 0.32, 1)',
    fill: 'both'
  });
}

export function animateCoinExit(svgEl, coinClass = 'jar-coin-gold') {
  if (!svgEl || prefersReducedMotion()) return;
  const ghost = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
  ghost.setAttribute('cx', '60');
  ghost.setAttribute('cy', '56');
  ghost.setAttribute('rx', '10');
  ghost.setAttribute('ry', '5');
  ghost.setAttribute('class', coinClass);
  svgEl.append(ghost);
  const anim = ghost.animate([
    { transform: 'translateY(0px) scale(1)', opacity: 1 },
    { transform: 'translateY(-54px) scale(1.18)', opacity: 0.9, offset: 0.45 },
    { transform: 'translateY(-86px) scale(0.6)', opacity: 0 }
  ], {
    duration: 480,
    easing: 'cubic-bezier(0.22, 0.8, 0.35, 1)',
    fill: 'forwards'
  });
  anim.onfinish = () => ghost.remove();
  anim.oncancel = () => ghost.remove();
}

export function animateNewRows(container, previousIds, attrName) {
  if (!container || prefersReducedMotion() || !previousIds) return;
  const rows = container.querySelectorAll(`[${attrName}]`);
  rows.forEach((row, index) => {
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

export function animateScreenEnter(screenEl, direction = 1) {
  if (!screenEl || prefersReducedMotion() || typeof screenEl.animate !== 'function') return;
  const startX = direction >= 0 ? 18 : -18;
  screenEl.animate([
    { opacity: 0.2, transform: `translateX(${startX}px) translateY(4px)` },
    { opacity: 1, transform: 'translateX(0px) translateY(0px)' }
  ], {
    duration: 280,
    easing: 'cubic-bezier(0.22, 0.88, 0.32, 1)'
  });
}

export function squishButton(buttonEl) {
  if (!buttonEl || prefersReducedMotion() || typeof buttonEl.animate !== 'function') return;
  buttonEl.animate([
    { transform: 'scale(1)' },
    { transform: 'scale(0.92)', offset: 0.35 },
    { transform: 'scale(1.03)', offset: 0.72 },
    { transform: 'scale(1)' }
  ], {
    duration: 260,
    easing: 'cubic-bezier(0.2, 0.85, 0.3, 1)'
  });
}

export function launchConfetti(originEl = null) {
  if (typeof document === 'undefined' || prefersReducedMotion()) return;
  const rect = originEl?.getBoundingClientRect?.();
  const originX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
  const originY = rect ? rect.top + rect.height / 2 : window.innerHeight * 0.32;
  const layer = document.createElement('div');
  layer.className = 'confetti-layer';
  layer.setAttribute('aria-hidden', 'true');
  document.body.append(layer);

  const colors = ['#7CF5C8', '#FFC857', '#FF7A7A', '#B89CFF', '#5DB9FF'];
  const pieces = 28;
  for (let i = 0; i < pieces; i += 1) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    piece.style.left = `${originX}px`;
    piece.style.top = `${originY}px`;
    piece.style.background = colors[i % colors.length];
    const angle = (Math.PI * 2 * i) / pieces + (Math.random() - 0.5) * 0.35;
    const speed = 75 + Math.random() * 145;
    const dx = Math.cos(angle) * speed;
    const dy = Math.sin(angle) * speed - 60;
    const rot = (Math.random() - 0.5) * 720;
    layer.append(piece);
    const anim = piece.animate([
      { opacity: 1, transform: 'translate(0px, 0px) rotate(0deg) scale(1)' },
      { opacity: 1, transform: `translate(${dx * 0.7}px, ${dy * 0.7}px) rotate(${rot * 0.6}deg) scale(1.05)`, offset: 0.48 },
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
