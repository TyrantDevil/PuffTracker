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

export function wobbleJar(svgEl) {
  if (!svgEl || prefersReducedMotion() || typeof svgEl.animate !== 'function') return;
  svgEl.style.transformOrigin = '50% 92%';
  svgEl.animate([
    { transform: 'rotate(0deg)' },
    { transform: 'rotate(-7deg)', offset: 0.18 },
    { transform: 'rotate(6deg)', offset: 0.38 },
    { transform: 'rotate(-3.5deg)', offset: 0.58 },
    { transform: 'rotate(2deg)', offset: 0.78 },
    { transform: 'rotate(0deg)' }
  ], { duration: 580, easing: 'ease-out' });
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

export function animateScreenEnter(screenEl, direction = 1) {
  if (!screenEl || prefersReducedMotion() || typeof screenEl.animate !== 'function') return;
  const startX = direction >= 0 ? 22 : -22;
  screenEl.animate([
    { opacity: 0.15, transform: `translateX(${startX}px) translateY(6px)` },
    { opacity: 1, transform: 'translateX(0px) translateY(0px)' }
  ], { duration: 290, easing: 'cubic-bezier(0.22, 0.88, 0.32, 1)' });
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
  document.body.append(layer);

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
