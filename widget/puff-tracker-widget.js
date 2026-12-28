// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: magic;

// Puff Tracker Home Screen Widget (Scriptable 1.8+, iOS 17+)
// - Responsive Small (2x2) Ring widget with 3 live states:
//   Mint (on track), Gold (near limit >= 75%), Coral (at/over limit + soft edge glow)
// - Also adapts cleanly to Medium (4x2) Split Dashboard via config.widgetFamily
// - Concept 4 Coin & Breath mini emblem + sync-status dot drawn locally via DrawContext
// - Fast offline-resilient queue: +1 taps update immediately, retry automatically,
//   and deduplicate by unique event ID (retries never double count)
// - Secrets live strictly in Scriptable Keychain — NEVER hardcode them here.
//
// First-time setup:
// 1. Copy this script into Scriptable on your iPhone.
// 2. Tap Run once inside Scriptable to enter your Worker URL & Secret Token.
// 3. Add a Small (or Medium) Scriptable widget to your Home Screen, pick this script,
//    and set "When Interacting" to "Run Script".

const KEY_URL = 'puff_tracker_api_url';
const KEY_TOKEN = 'puff_tracker_token';
const KEY_CACHE = 'puff_tracker_status_cache';
const KEY_QUEUE = 'puff_tracker_pending_queue';
const KEY_RECENT = 'puff_tracker_recent_ids';

const REQUEST_TIMEOUT_SECONDS = 4.5;
const MAX_QUEUE_SIZE = 200;
const MAX_FLUSH_PER_RUN = 5;
const MAX_RECENT_IDS = 25;
const NORMAL_REFRESH_MINUTES = 15;
const RETRY_REFRESH_MINUTES = 2;

const HEX = {
  bg: '#1B1530',
  bgDeep: '#151028',
  glow: '#2D2350',
  surface: '#2A2147',
  border: '#3E3362',
  track: '#43376B',
  mint: '#7CF5C8',
  gold: '#FFC857',
  coral: '#FF7A7A',
  text: '#F7F4FF',
  muted: '#B0A5D2',
  muted2: '#9388B8',
  darkInk: '#132524'
};

const COLORS = {
  bg: new Color(HEX.bg),
  surface: new Color(HEX.surface),
  border: new Color(HEX.border),
  mint: new Color(HEX.mint),
  gold: new Color(HEX.gold),
  coral: new Color(HEX.coral),
  text: new Color(HEX.text),
  muted: new Color(HEX.muted),
  muted2: new Color(HEX.muted2),
  darkInk: new Color(HEX.darkInk)
};

function makeLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function makeUuid() {
  return UUID.string().toLowerCase();
}

function roundedFont(size, weight = 'bold') {
  if (weight === 'semibold' && typeof Font.semiboldRoundedSystemFont === 'function') {
    return Font.semiboldRoundedSystemFont(size);
  }
  if (weight === 'heavy' && typeof Font.heavyRoundedSystemFont === 'function') {
    return Font.heavyRoundedSystemFont(size);
  }
  if (typeof Font.boldRoundedSystemFont === 'function') {
    return Font.boldRoundedSystemFont(size);
  }
  if (weight === 'semibold') return Font.semiboldSystemFont(size);
  if (weight === 'heavy') return Font.heavySystemFont(size);
  return Font.boldSystemFont(size);
}

function getScreenWidth() {
  try {
    const size = typeof Device !== 'undefined' && typeof Device.screenSize === 'function'
      ? Device.screenSize()
      : null;
    if (size && Number.isFinite(size.width) && size.width > 0) return size.width;
  } catch { /* fallback below */ }
  return 390;
}

function getLayoutMetrics(screenWidth = getScreenWidth(), family = 'small') {
  const isMedium = family === 'medium';
  if (screenWidth <= 375) {
    // SE (2nd/3rd), 12/13 mini (~141-148pt small, ~292-316pt medium)
    return isMedium
      ? { family: 'medium', width: 292, height: 141, pad: 11, emblem: 16, headerFont: 9.5, ringSize: 104, ringStroke: 9.2, btnH: 34, btnFont: 12, dot: 6, tileRadius: 10, tileLabelFont: 8.5, tileValFont: 18, tileGap: 7, colGap: 12, cornerGlow: 22 }
      : { family: 'small', width: 141, height: 141, pad: 9, emblem: 15, headerFont: 9.5, ringSize: 68, ringStroke: 6.4, btnH: 34, btnFont: 11.5, dot: 6, cornerGlow: 22 };
  }
  if (screenWidth < 420) {
    // 6.1" iPhones (12/13/14/15/16/Pro) (~155-158pt small, ~329-338pt medium)
    return isMedium
      ? { family: 'medium', width: 329, height: 155, pad: 12, emblem: 17, headerFont: 10, ringSize: 114, ringStroke: 10, btnH: 36, btnFont: 12.5, dot: 6.5, tileRadius: 11, tileLabelFont: 9, tileValFont: 20, tileGap: 8, colGap: 14, cornerGlow: 24 }
      : { family: 'small', width: 155, height: 155, pad: 10, emblem: 16, headerFont: 10, ringSize: 78, ringStroke: 7.4, btnH: 36, btnFont: 12, dot: 6.5, cornerGlow: 24 };
  }
  // Plus / Pro Max (13 Pro Max 428pt, 14/15/16 Pro Max 430-440pt) (~170pt small, ~364pt medium)
  return isMedium
    ? { family: 'medium', width: 364, height: 170, pad: 14, emblem: 18, headerFont: 10.5, ringSize: 122, ringStroke: 10.8, btnH: 38, btnFont: 13, dot: 7, tileRadius: 12, tileLabelFont: 9.5, tileValFont: 22, tileGap: 10, colGap: 16, cornerGlow: 26 }
    : { family: 'small', width: 170, height: 170, pad: 12, emblem: 17, headerFont: 10.5, ringSize: 86, ringStroke: 8, btnH: 38, btnFont: 12.5, dot: 7, cornerGlow: 26 };
}

function getCountFontSize(countText, ringSize) {
  const len = String(countText).length;
  if (len <= 2) return Math.max(19, Math.round(ringSize * 0.315));
  if (len === 3) return Math.max(15, Math.round(ringSize * 0.245));
  return Math.max(12, Math.round(ringSize * 0.18));
}

function getSubFontSize(ringSize, subText = '') {
  const isLong = String(subText).length >= 6;
  return Math.max(9, Math.round(ringSize * (isLong ? 0.115 : 0.132)));
}

function readJsonKeychain(key, fallback) {
  try {
    if (!Keychain.contains(key)) return fallback;
    const parsed = JSON.parse(Keychain.get(key));
    return parsed === null || parsed === undefined ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function writeJsonKeychain(key, value) {
  try {
    Keychain.set(key, JSON.stringify(value));
  } catch { /* optional persistence */ }
}

function saveStatusCache(status) {
  if (!status || typeof status !== 'object') return;
  const activePodNumber = Number.isSafeInteger(status.activePod?.number)
    ? status.activePod.number
    : (Number.isSafeInteger(status.activePodNumber) ? status.activePodNumber : null);
  writeJsonKeychain(KEY_CACHE, {
    date: typeof status.date === 'string' ? status.date : makeLocalDateKey(),
    todayPuffs: Math.max(0, Number(status.todayPuffs ?? 0) || 0),
    dailyLimit: Number.isSafeInteger(status.dailyLimit) && status.dailyLimit >= 0 ? status.dailyLimit : null,
    dailyLimitSource: typeof status.dailyLimitSource === 'string' ? status.dailyLimitSource : 'none',
    activePodNumber,
    syncedAt: typeof status.syncedAt === 'string' ? status.syncedAt : new Date().toISOString()
  });
}

function loadStatusCache() {
  const parsed = readJsonKeychain(KEY_CACHE, null);
  if (!parsed || typeof parsed !== 'object') return null;
  return parsed;
}

function loadPendingQueue() {
  const parsed = readJsonKeychain(KEY_QUEUE, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(item => item && typeof item.id === 'string' && typeof item.localDate === 'string').slice(-MAX_QUEUE_SIZE);
}

function savePendingQueue(queue) {
  writeJsonKeychain(KEY_QUEUE, Array.isArray(queue) ? queue.slice(-MAX_QUEUE_SIZE) : []);
}

function loadRecentIds() {
  const parsed = readJsonKeychain(KEY_RECENT, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(id => typeof id === 'string').slice(-MAX_RECENT_IDS);
}

function saveRecentIds(ids) {
  writeJsonKeychain(KEY_RECENT, Array.isArray(ids) ? ids.slice(-MAX_RECENT_IDS) : []);
}

function normalizeStatusForToday(status, todayKey) {
  if (!status || typeof status !== 'object') return null;
  const limit = Number.isSafeInteger(status.dailyLimit) && status.dailyLimit >= 0 ? status.dailyLimit : null;
  const sameDay = status.date === todayKey;
  return {
    date: todayKey,
    todayPuffs: sameDay ? Math.max(0, Math.round(Number(status.todayPuffs ?? 0) || 0)) : 0,
    dailyLimit: limit,
    dailyLimitSource: typeof status.dailyLimitSource === 'string' ? status.dailyLimitSource : 'none',
    activePodNumber: Number.isSafeInteger(status.activePodNumber)
      ? status.activePodNumber
      : (Number.isSafeInteger(status.activePod?.number) ? status.activePod.number : null),
    syncedAt: status.syncedAt || null
  };
}

function mergePendingIntoStatus(baseStatus, queue, todayKey) {
  const normalized = normalizeStatusForToday(baseStatus, todayKey) || {
    date: todayKey,
    todayPuffs: 0,
    dailyLimit: null,
    dailyLimitSource: 'none',
    activePodNumber: null,
    syncedAt: null
  };
  const pendingToday = queue.filter(item => item.localDate === todayKey).length;
  return {
    ...normalized,
    todayPuffs: normalized.todayPuffs + pendingToday,
    pendingToday,
    pendingTotal: queue.length
  };
}

function computeWidgetModel({ status = null, syncMode = 'live', errorMessage = null, queueCount = 0 } = {}) {
  if (errorMessage && !status) {
    return {
      isError: true,
      errorMessage: String(errorMessage).slice(0, 72),
      headerText: syncMode === 'auth' ? 'AUTH ERROR' : 'SYNC ERROR',
      syncMode,
      syncDotHex: HEX.coral,
      state: 'error',
      accentHex: HEX.coral,
      accentColor: COLORS.coral,
      glowEdge: true,
      count: 0,
      countText: '!',
      limit: null,
      ratio: 0,
      ringSubText: 'offline',
      leftValue: '—',
      limitValue: '—',
      showLeftLabel: 'LEFT'
    };
  }

  const count = Math.max(0, Math.round(Number(status?.todayPuffs ?? 0) || 0));
  const limit = Number.isSafeInteger(status?.dailyLimit) && status.dailyLimit >= 0 ? status.dailyLimit : null;
  let state = 'no-limit';
  let accentHex = HEX.mint;
  let accentColor = COLORS.mint;
  let ratio = 0;
  let glowEdge = false;
  let ringSubText = 'today';
  let statusText = 'TODAY';
  let leftValue = '—';
  let limitValue = 'Off';
  let showLeftLabel = 'LEFT';

  if (limit === 0) {
    limitValue = '0';
    if (count === 0) {
      state = 'quit-day';
      accentHex = HEX.mint;
      accentColor = COLORS.mint;
      ratio = 0;
      ringSubText = 'goal 0';
      statusText = 'QUIT DAY';
      leftValue = '0';
    } else {
      state = 'over-limit';
      accentHex = HEX.coral;
      accentColor = COLORS.coral;
      ratio = 1;
      glowEdge = true;
      ringSubText = '/ 0';
      statusText = `${count} OVER`;
      showLeftLabel = 'OVER';
      leftValue = String(count);
    }
  } else if (limit !== null && limit > 0) {
    ratio = Math.max(0, Math.min(1, count / limit));
    limitValue = String(limit);
    ringSubText = `/ ${limit}`;
    if (count > limit) {
      const over = count - limit;
      state = 'over-limit';
      accentHex = HEX.coral;
      accentColor = COLORS.coral;
      glowEdge = true;
      statusText = `${over} OVER`;
      showLeftLabel = 'OVER';
      leftValue = String(over);
    } else if (count === limit) {
      state = 'at-limit';
      accentHex = HEX.coral;
      accentColor = COLORS.coral;
      glowEdge = true;
      statusText = 'AT LIMIT';
      leftValue = '0';
    } else {
      const left = limit - count;
      leftValue = String(left);
      if (ratio >= 0.75) {
        state = 'near-limit';
        accentHex = HEX.gold;
        accentColor = COLORS.gold;
      } else {
        state = 'on-track';
        accentHex = HEX.mint;
        accentColor = COLORS.mint;
      }
      statusText = `${left} LEFT`;
    }
  }

  let syncDotHex = HEX.mint;
  let headerText = statusText;
  if (syncMode === 'queued' && queueCount > 0) {
    syncDotHex = HEX.gold;
    headerText = `+${queueCount} QUEUED`;
  } else if (syncMode === 'offline') {
    syncDotHex = HEX.gold;
    if (limit === null) headerText = 'OFFLINE';
  } else if (syncMode === 'auth' || syncMode === 'error') {
    syncDotHex = HEX.coral;
    if (syncMode === 'auth') headerText = 'AUTH ERR';
  }

  return {
    isError: false,
    errorMessage: null,
    headerText,
    syncMode,
    syncDotHex,
    state,
    accentHex,
    accentColor,
    glowEdge,
    count,
    countText: String(count),
    limit,
    ratio,
    ringSubText,
    leftValue,
    limitValue,
    showLeftLabel
  };
}

function drawRoundedRectPath(x, y, w, h, r) {
  const path = new Path();
  path.addRoundedRect(new Rect(x, y, w, h), r, r);
  return path;
}

function buildArcRibbonPath(cx, cy, radius, thickness, startAngle, endAngle) {
  // Single closed path with semicircular end caps so translucent glows NEVER
  // double-composite or leave visible overlapping circles at the arc ends.
  const sweep = Math.abs(endAngle - startAngle);
  const arcSteps = Math.max(20, Math.round((sweep / (Math.PI * 2)) * 84));
  const capSteps = 12;
  const capR = thickness / 2;
  const rOut = radius + capR;
  const rIn = Math.max(0.5, radius - capR);
  const path = new Path();

  // Outer arc (startAngle -> endAngle)
  for (let i = 0; i <= arcSteps; i += 1) {
    const a = startAngle + (endAngle - startAngle) * (i / arcSteps);
    const x = cx + Math.cos(a) * rOut;
    const y = cy + Math.sin(a) * rOut;
    if (i === 0) path.move(new Point(x, y));
    else path.addLine(new Point(x, y));
  }

  // Rounded end cap (bulges outward in clockwise travel direction)
  const endCx = cx + Math.cos(endAngle) * radius;
  const endCy = cy + Math.sin(endAngle) * radius;
  for (let i = 1; i <= capSteps; i += 1) {
    const a = endAngle + Math.PI * (i / capSteps);
    path.addLine(new Point(endCx + Math.cos(a) * capR, endCy + Math.sin(a) * capR));
  }

  // Inner arc (endAngle -> startAngle)
  for (let i = arcSteps - 1; i >= 0; i -= 1) {
    const a = startAngle + (endAngle - startAngle) * (i / arcSteps);
    path.addLine(new Point(cx + Math.cos(a) * rIn, cy + Math.sin(a) * rIn));
  }

  // Rounded start cap (bulges outward opposite clockwise travel direction)
  const startCx = cx + Math.cos(startAngle) * radius;
  const startCy = cy + Math.sin(startAngle) * radius;
  for (let i = 1; i < capSteps; i += 1) {
    const a = startAngle + Math.PI + Math.PI * (i / capSteps);
    path.addLine(new Point(startCx + Math.cos(a) * capR, startCy + Math.sin(a) * capR));
  }

  path.closeSubpath();
  return path;
}

function fillArcRibbon(ctx, cx, cy, radius, thickness, startAngle, endAngle, color) {
  ctx.addPath(buildArcRibbonPath(cx, cy, radius, thickness, startAngle, endAngle));
  ctx.setFillColor(color);
  ctx.fillPath();
}

function drawWidgetBackground(metrics, model) {
  const { width, height } = metrics;
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = true;
  ctx.respectScreenScale = true;

  // Base deep plum fill
  ctx.setFillColor(new Color(HEX.bg));
  ctx.fillRect(new Rect(0, 0, width, height));

  // Soft centered radial aura (concentric translucent circles — works on all iOS versions)
  const cx = metrics.family === 'medium' ? width * 0.27 : width * 0.5;
  const cy = metrics.family === 'medium' ? height * 0.5 : height * 0.49;
  const maxR = Math.max(width, height) * 0.62;
  for (let i = 5; i >= 1; i -= 1) {
    const r = maxR * (i / 5);
    ctx.setFillColor(new Color(HEX.glow, 0.085));
    ctx.fillEllipse(new Rect(cx - r, cy - r, r * 2, r * 2));
  }

  // Faint accent ambient halo matching usage state
  const tintR = Math.min(width, height) * 0.46;
  ctx.setFillColor(new Color(model.accentHex, model.glowEdge ? 0.085 : 0.045));
  ctx.fillEllipse(new Rect(cx - tintR, cy - tintR, tintR * 2, tintR * 2));

  // Subtle rounded inner border (plus soft coral edge glow when at/over limit)
  const cornerR = Math.round(metrics.cornerGlow || (metrics.family === 'medium' ? 26 : 24));
  if (model.glowEdge) {
    for (const [inset, strokeW, alpha] of [[1.5, 6, 0.07], [2, 3.6, 0.14], [1.5, 1.5, 0.42]]) {
      ctx.addPath(drawRoundedRectPath(inset, inset, width - inset * 2, height - inset * 2, Math.max(12, cornerR - inset)));
      ctx.setStrokeColor(new Color(HEX.coral, alpha));
      ctx.setLineWidth(strokeW);
      ctx.strokePath();
    }
  } else {
    ctx.addPath(drawRoundedRectPath(1, 1, width - 2, height - 2, Math.max(12, cornerR - 1)));
    ctx.setStrokeColor(new Color(HEX.border, 0.55));
    ctx.setLineWidth(1.2);
    ctx.strokePath();
  }

  return ctx.getImage();
}

function drawBrandMarkImage(size) {
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const s = size / 128;

  // Soft mint halo behind ring
  ctx.setFillColor(new Color(HEX.mint, 0.2));
  ctx.fillEllipse(new Rect(34 * s, 24 * s, 60 * s, 60 * s));

  // Concept 4 gold crescent bowl (smooth polygon trace)
  const outer = [];
  const inner = [];
  const steps = 22;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const angle = Math.PI * (0.04 + t * 0.92);
    outer.push({ x: 64 + Math.cos(angle) * 40, y: 60 + Math.sin(angle) * 46 });
  }
  for (let i = steps; i >= 0; i -= 1) {
    const t = i / steps;
    const angle = Math.PI * (0.04 + t * 0.92);
    inner.push({ x: 64 + Math.cos(angle) * 30, y: 60 + Math.sin(angle) * 29 });
  }
  const bowl = new Path();
  bowl.move(new Point(outer[0].x * s, outer[0].y * s));
  for (let i = 1; i < outer.length; i += 1) bowl.addLine(new Point(outer[i].x * s, outer[i].y * s));
  for (let i = 0; i < inner.length; i += 1) bowl.addLine(new Point(inner[i].x * s, inner[i].y * s));
  bowl.closeSubpath();
  ctx.addPath(bowl);
  ctx.setFillColor(new Color(HEX.gold));
  ctx.fillPath();

  // Mint breath ring
  const ringR = 20 * s;
  const ringStroke = Math.max(1.8, 10 * s);
  ctx.setStrokeColor(new Color(HEX.mint));
  ctx.setLineWidth(ringStroke);
  ctx.strokeEllipse(new Rect(64 * s - ringR, 52 * s - ringR, ringR * 2, ringR * 2));

  // Coral four-point accent spark
  const sx = 98 * s;
  const sy = 27 * s;
  const o = 14 * s;
  const k = 3.8 * s;
  const spark = new Path();
  spark.move(new Point(sx, sy - o));
  spark.addLine(new Point(sx + k, sy - k));
  spark.addLine(new Point(sx + o, sy));
  spark.addLine(new Point(sx + k, sy + k));
  spark.addLine(new Point(sx, sy + o));
  spark.addLine(new Point(sx - k, sy + k));
  spark.addLine(new Point(sx - o, sy));
  spark.addLine(new Point(sx - k, sy - k));
  spark.closeSubpath();
  ctx.addPath(spark);
  ctx.setFillColor(new Color(HEX.coral));
  ctx.fillPath();

  return ctx.getImage();
}

function drawStatusDotImage(size, hexColor) {
  const ctx = new DrawContext();
  ctx.size = new Size(size, size);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  ctx.setFillColor(new Color(hexColor, 0.28));
  ctx.fillEllipse(new Rect(0, 0, size, size));
  const inset = size * 0.22;
  ctx.setFillColor(new Color(hexColor));
  ctx.fillEllipse(new Rect(inset, inset, size - inset * 2, size - inset * 2));
  return ctx.getImage();
}

function drawRingImage(ringSize, strokeWidth, model) {
  const ctx = new DrawContext();
  ctx.size = new Size(ringSize, ringSize);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const pad = Math.max(2, strokeWidth * 0.85);
  const cx = ringSize / 2;
  const cy = ringSize / 2;
  const radius = Math.max(8, (ringSize - pad * 2) / 2);
  const rect = new Rect(cx - radius, cy - radius, radius * 2, radius * 2);

  // Full background track
  ctx.setStrokeColor(new Color(HEX.track));
  ctx.setLineWidth(strokeWidth);
  ctx.strokeEllipse(rect);

  const clamped = Math.max(0, Math.min(1, model.ratio));
  if (model.state === 'quit-day') {
    // Calm dotted-feeling subtle mint aura ring for 0 / 0 quit day
    ctx.setStrokeColor(new Color(HEX.mint, 0.48));
    ctx.setLineWidth(Math.max(1.8, strokeWidth * 0.42));
    ctx.strokeEllipse(rect);
  } else if (clamped > 0) {
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + clamped * Math.PI * 2;
    if (clamped >= 0.999) {
      ctx.setStrokeColor(new Color(model.accentHex, 0.22));
      ctx.setLineWidth(strokeWidth * 1.85);
      ctx.strokeEllipse(rect);
      ctx.setStrokeColor(new Color(model.accentHex));
      ctx.setLineWidth(strokeWidth);
      ctx.strokeEllipse(rect);
    } else {
      fillArcRibbon(ctx, cx, cy, radius, strokeWidth * 1.75, startAngle, endAngle, new Color(model.accentHex, 0.2));
      fillArcRibbon(ctx, cx, cy, radius, strokeWidth, startAngle, endAngle, new Color(model.accentHex));
    }
  }

  return ctx.getImage();
}

function addCenteredRing(parent, ringSize, strokeWidth, model) {
  const ringWrap = parent.addStack();
  ringWrap.layoutHorizontally();
  ringWrap.addSpacer();

  const ringStack = ringWrap.addStack();
  ringStack.layoutVertically();
  ringStack.size = new Size(ringSize, ringSize);
  ringStack.setPadding(0, 0, 0, 0);
  ringStack.spacing = 0;
  ringStack.backgroundImage = drawRingImage(ringSize, strokeWidth, model);

  ringStack.addSpacer();

  const countRow = ringStack.addStack();
  countRow.layoutHorizontally();
  countRow.addSpacer();
  const countTxt = countRow.addText(model.countText);
  countTxt.font = roundedFont(getCountFontSize(model.countText, ringSize), 'bold');
  countTxt.textColor = COLORS.text;
  countTxt.lineLimit = 1;
  countTxt.minimumScaleFactor = 0.55;
  countRow.addSpacer();

  const subRow = ringStack.addStack();
  subRow.layoutHorizontally();
  subRow.addSpacer();
  const subTxt = subRow.addText(model.ringSubText);
  subTxt.font = roundedFont(getSubFontSize(ringSize, model.ringSubText), 'semibold');
  subTxt.textColor = model.state === 'quit-day' ? COLORS.mint : COLORS.muted;
  subTxt.lineLimit = 1;
  subTxt.minimumScaleFactor = 0.65;
  subRow.addSpacer();

  ringStack.addSpacer();
  ringWrap.addSpacer();
  return ringStack;
}

function addActionButton(parent, metrics, model) {
  const actionStack = parent.addStack();
  actionStack.layoutHorizontally();
  actionStack.centerAlignContent();
  actionStack.addSpacer();

  if (typeof actionStack.addButton === 'function') {
    // Scriptable 1.8+ native in-widget button (iOS 17+): renders its own uniform
    // system pill. Do NOT add a conflicting outer backgroundColor behind it.
    // Unique event ID baked into the action id guarantees retries never double count.
    actionStack.setPadding(0, 0, 0, 0);
    const nextEventId = `widget-${makeUuid()}`;
    actionStack.addButton('+1 Puff', { id: `add_puff:${nextEventId}` });
  } else {
    // Fallback for Scriptable < 1.8: custom uniform pill opens Scriptable with parameter.
    actionStack.backgroundColor = model.accentColor;
    actionStack.cornerRadius = Math.round(metrics.btnH / 2);
    actionStack.size = new Size(0, metrics.btnH);
    actionStack.setPadding(0, 12, 0, 12);
    const btnText = actionStack.addText('+1 Puff');
    btnText.font = Font.heavySystemFont(metrics.btnFont);
    btnText.textColor = COLORS.darkInk;
    btnText.lineLimit = 1;
    btnText.minimumScaleFactor = 0.8;
    actionStack.url = `scriptable:///run/${encodeURIComponent(Script.name())}?action=add_puff`;
  }

  actionStack.addSpacer();
  return actionStack;
}

function addHeaderRow(parent, metrics, model, labelOverride = null) {
  const header = parent.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();
  header.spacing = 5;

  const markImg = header.addImage(drawBrandMarkImage(metrics.emblem * 2));
  markImg.imageSize = new Size(metrics.emblem, metrics.emblem);

  const label = header.addText(labelOverride || model.headerText);
  label.font = Font.heavySystemFont(metrics.headerFont);
  label.textColor = model.syncMode === 'queued'
    ? COLORS.gold
    : (model.isError ? COLORS.coral : (model.state === 'over-limit' || model.state === 'at-limit' ? COLORS.coral : COLORS.muted));
  label.lineLimit = 1;
  label.minimumScaleFactor = 0.7;

  header.addSpacer();

  const dotSize = metrics.dot + 3;
  const dotImg = header.addImage(drawStatusDotImage(dotSize * 2, model.syncDotHex));
  dotImg.imageSize = new Size(dotSize, dotSize);
  return header;
}

function addMediumStatTile(parent, metrics, labelText, valueText, valueColor) {
  const tile = parent.addStack();
  tile.layoutVertically();
  tile.backgroundColor = COLORS.surface;
  tile.cornerRadius = metrics.tileRadius;
  tile.borderColor = new Color(HEX.border, 0.55);
  tile.borderWidth = 1;
  tile.setPadding(6, 8, 6, 8);
  tile.spacing = 1;

  const lRow = tile.addStack();
  lRow.layoutHorizontally();
  lRow.addSpacer();
  const l = lRow.addText(labelText);
  l.font = Font.heavySystemFont(metrics.tileLabelFont);
  l.textColor = COLORS.muted2;
  l.lineLimit = 1;
  l.minimumScaleFactor = 0.75;
  lRow.addSpacer();

  const vRow = tile.addStack();
  vRow.layoutHorizontally();
  vRow.addSpacer();
  const v = vRow.addText(valueText);
  v.font = roundedFont(metrics.tileValFont, 'bold');
  v.textColor = valueColor;
  v.lineLimit = 1;
  v.minimumScaleFactor = 0.6;
  vRow.addSpacer();
  return tile;
}

function buildWidget(model, { family = 'small', screenWidth = getScreenWidth(), pendingCount = 0 } = {}) {
  const metrics = getLayoutMetrics(screenWidth, family);
  const w = new ListWidget();
  w.backgroundColor = COLORS.bg;
  w.backgroundImage = drawWidgetBackground(metrics, model);
  w.setPadding(metrics.pad, metrics.pad, metrics.pad, metrics.pad);
  w.refreshAfterDate = new Date(Date.now() + (pendingCount > 0 ? RETRY_REFRESH_MINUTES : NORMAL_REFRESH_MINUTES) * 60 * 1000);

  if (model.isError) {
    addHeaderRow(w, metrics, model);
    w.addSpacer();
    const errText = w.addText(model.errorMessage);
    errText.font = Font.semiboldSystemFont(11.5);
    errText.textColor = COLORS.coral;
    errText.lineLimit = 3;
    errText.minimumScaleFactor = 0.75;
    w.addSpacer();
    const hint = w.addText('Tap to open Scriptable');
    hint.font = Font.mediumSystemFont(10);
    hint.textColor = COLORS.muted;
    hint.lineLimit = 1;
    hint.minimumScaleFactor = 0.75;
    return w;
  }

  if (metrics.family === 'medium') {
    const body = w.addStack();
    body.layoutHorizontally();
    body.centerAlignContent();
    body.spacing = metrics.colGap;

    const leftCol = body.addStack();
    leftCol.layoutVertically();
    leftCol.size = new Size(metrics.ringSize, metrics.ringSize);
    leftCol.addSpacer();
    addCenteredRing(leftCol, metrics.ringSize, metrics.ringStroke, model);
    leftCol.addSpacer();

    const rightCol = body.addStack();
    rightCol.layoutVertically();
    rightCol.spacing = 0;

    addHeaderRow(rightCol, metrics, model, model.syncMode === 'queued' && pendingCount > 0 ? `+${pendingCount} QUEUED` : 'PUFF TRACKER');
    rightCol.addSpacer();

    const tileRow = rightCol.addStack();
    tileRow.layoutHorizontally();
    tileRow.spacing = metrics.tileGap;
    addMediumStatTile(tileRow, metrics, model.showLeftLabel, model.leftValue, model.state === 'over-limit' || model.state === 'at-limit' ? COLORS.coral : COLORS.text);
    addMediumStatTile(tileRow, metrics, 'LIMIT', model.limitValue, COLORS.text);
    rightCol.addSpacer();

    addActionButton(rightCol, metrics, model);
    return w;
  }

  // Small (2x2) Ring layout — matches Concept 1 / Option 1
  w.spacing = 0;
  addHeaderRow(w, metrics, model);
  w.addSpacer();
  addCenteredRing(w, metrics.ringSize, metrics.ringStroke, model);
  w.addSpacer();
  addActionButton(w, metrics, model);
  return w;
}

async function promptSetupIfNeeded() {
  if (Keychain.contains(KEY_URL) && Keychain.contains(KEY_TOKEN)) return true;
  if (!config.runsInApp) return false;

  const alert = new Alert();
  alert.title = 'Puff Tracker Widget Setup';
  alert.message = 'Your API URL and secret token are saved privately in iOS Keychain.';
  alert.addTextField('https://your-worker.workers.dev', Keychain.contains(KEY_URL) ? Keychain.get(KEY_URL) : '');
  alert.addSecureTextField('Secret sync token', '');
  alert.addAction('Save');
  alert.addCancelAction('Cancel');
  const choice = await alert.presentAlert();
  if (choice !== 0) return false;

  const rawUrl = alert.textFieldValue(0).trim().replace(/\/+$/, '');
  const token = alert.textFieldValue(1).trim();
  if (!rawUrl.startsWith('https://') || token.length < 16) {
    const err = new Alert();
    err.title = 'Invalid setup';
    err.message = 'Use an HTTPS Worker URL and a token with at least 16 characters.';
    err.addAction('OK');
    await err.presentAlert();
    return false;
  }
  Keychain.set(KEY_URL, rawUrl);
  Keychain.set(KEY_TOKEN, token);
  return true;
}

async function apiRequest(path, { method = 'GET', body = null } = {}) {
  const baseUrl = Keychain.get(KEY_URL).replace(/\/+$/, '');
  const token = Keychain.get(KEY_TOKEN);
  const req = new Request(`${baseUrl}${path}`);
  req.method = method;
  req.timeoutInterval = REQUEST_TIMEOUT_SECONDS;
  req.headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/json',
    'Content-Type': 'application/json'
  };
  if (body !== null) req.body = JSON.stringify(body);
  const raw = await req.loadString();
  const statusCode = req.response?.statusCode ?? 0;
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    const err = new Error(`HTTP ${statusCode}: non-JSON reply`);
    err.statusCode = statusCode;
    throw err;
  }
  if (statusCode >= 400 || data?.ok === false) {
    const err = new Error(data?.error || `HTTP ${statusCode}`);
    err.statusCode = statusCode;
    throw err;
  }
  return data;
}

async function fetchStatus(todayKey) {
  const tz = new Date().getTimezoneOffset();
  return apiRequest(`/status?date=${encodeURIComponent(todayKey)}&tz=${encodeURIComponent(tz)}`);
}

async function flushQueue(queue) {
  let remaining = [...queue];
  let latestServerStatus = null;
  let syncMode = 'live';
  let errorMsg = null;

  const batch = remaining.slice(0, MAX_FLUSH_PER_RUN);
  for (const item of batch) {
    try {
      const res = await apiRequest('/puff', { method: 'POST', body: item });
      remaining = remaining.filter(entry => entry.id !== item.id);
      savePendingQueue(remaining);
      latestServerStatus = res;
      saveStatusCache(res);
    } catch (err) {
      const code = Number(err?.statusCode ?? 0);
      if (code === 400) {
        // Drop malformed item so it never permanently blocks future puffs.
        remaining = remaining.filter(entry => entry.id !== item.id);
        savePendingQueue(remaining);
        errorMsg = String(err?.message || 'Rejected tap').slice(0, 80);
        continue;
      }
      if (code === 401) {
        syncMode = 'auth';
        errorMsg = 'Token rejected (401)';
        if (config.runsInApp) Keychain.remove(KEY_TOKEN);
        break;
      }
      syncMode = 'queued';
      errorMsg = String(err?.message || 'Offline').slice(0, 80);
      break;
    }
  }

  if (syncMode === 'live' && remaining.length > 0) syncMode = 'queued';
  return { remaining, latestServerStatus, syncMode, errorMsg };
}

function isValidEventId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9._:-]{1,120}$/.test(id);
}

function enqueueTapIfNew(queue, recentIds, rawEventId, now = new Date()) {
  const eventId = isValidEventId(rawEventId) ? rawEventId : `widget-${makeUuid()}`;
  const alreadyQueued = queue.some(item => item.id === eventId);
  const alreadyHandled = recentIds.includes(eventId);
  if (alreadyQueued || alreadyHandled) {
    return { queue, recentIds, added: false, eventId };
  }
  const entry = {
    id: eventId,
    timestamp: now.toISOString(),
    localDate: makeLocalDateKey(now),
    tzOffsetMinutes: now.getTimezoneOffset(),
    source: 'widget'
  };
  const nextQueue = [...queue, entry].slice(-MAX_QUEUE_SIZE);
  const nextRecent = [...recentIds, eventId].slice(-MAX_RECENT_IDS);
  savePendingQueue(nextQueue);
  saveRecentIds(nextRecent);
  return { queue: nextQueue, recentIds: nextRecent, added: true, eventId };
}

async function main() {
  const family = config.widgetFamily === 'medium' ? 'medium' : (args.widgetParameter === 'medium' ? 'medium' : 'small');
  const ready = await promptSetupIfNeeded();
  if (!ready) {
    const model = computeWidgetModel({ errorMessage: 'Not configured', syncMode: 'auth' });
    const widget = buildWidget(model, { family });
    if (config.runsInWidget) Script.setWidget(widget);
    else if (family === 'medium') await widget.presentMedium();
    else await widget.presentSmall();
    Script.complete();
    return;
  }

  const now = new Date();
  const todayKey = makeLocalDateKey(now);
  const cached = loadStatusCache();
  let queue = loadPendingQueue();
  const recentIds = loadRecentIds();

  const widgetActionId = typeof args.widgetAction?.id === 'string' ? args.widgetAction.id : '';
  const queryAction = typeof args.queryParameters?.action === 'string' ? args.queryParameters.action : '';
  const isAddFromButton = widgetActionId.startsWith('add_puff:');
  const isAddFromQuery = queryAction === 'add_puff' || args.widgetParameter === 'add_puff';

  if (isAddFromButton || isAddFromQuery) {
    const rawEventId = isAddFromButton ? widgetActionId.slice('add_puff:'.length) : null;
    ({ queue } = enqueueTapIfNew(queue, recentIds, rawEventId, now));
  }

  let serverStatus = null;
  let syncMode = 'live';
  let errorMsg = null;

  if (queue.length > 0) {
    const flushed = await flushQueue(queue);
    queue = flushed.remaining;
    serverStatus = flushed.latestServerStatus;
    syncMode = flushed.syncMode;
    errorMsg = flushed.errorMsg;
    if (syncMode === 'live' && queue.length === 0 && serverStatus && serverStatus.date && serverStatus.date !== todayKey) {
      try {
        serverStatus = await fetchStatus(todayKey);
        saveStatusCache(serverStatus);
      } catch {
        serverStatus = null;
        syncMode = 'offline';
      }
    }
  } else {
    try {
      serverStatus = await fetchStatus(todayKey);
      saveStatusCache(serverStatus);
      syncMode = 'live';
    } catch (err) {
      const code = Number(err?.statusCode ?? 0);
      errorMsg = code === 401 ? 'Token rejected (401)' : String(err?.message || 'Offline').slice(0, 80);
      if (code === 401) {
        syncMode = 'auth';
        if (config.runsInApp) Keychain.remove(KEY_TOKEN);
      } else {
        syncMode = 'offline';
      }
    }
  }

  if (errorMsg && syncMode !== 'offline' && syncMode !== 'queued') {
    console.error(`Puff Tracker widget error: ${errorMsg}`);
  }

  const baseStatus = serverStatus || cached;
  const mergedStatus = baseStatus || syncMode === 'queued'
    ? mergePendingIntoStatus(baseStatus, queue, todayKey)
    : null;

  const model = computeWidgetModel({
    status: syncMode === 'auth' && !serverStatus ? null : mergedStatus,
    syncMode,
    errorMessage: syncMode === 'auth' ? errorMsg : (mergedStatus ? null : errorMsg),
    queueCount: queue.length
  });

  const widget = buildWidget(model, { family, pendingCount: queue.length });
  if (config.runsInWidget) Script.setWidget(widget);
  else if (family === 'medium') await widget.presentMedium();
  else await widget.presentSmall();
  Script.complete();
}

await main();
