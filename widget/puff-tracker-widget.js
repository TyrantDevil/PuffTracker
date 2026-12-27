// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-purple; icon-glyph: magic;

// Puff Tracker Home Screen Widget (Scriptable 1.8+)
// - Shows today's puffs vs daily limit with a live +1 button that runs
//   without opening the app (App Intent / interactive widget button).
// - Secrets are stored strictly in Scriptable Keychain — NEVER hardcode them here.
//
// First-time setup:
// 1. Copy this script into Scriptable on your iPhone.
// 2. Tap Run once inside Scriptable to enter your Worker URL & Secret Token.
// 3. Add a Small or Medium Scriptable widget to your Home Screen and pick this script.

const KEY_URL = 'puff_tracker_api_url';
const KEY_TOKEN = 'puff_tracker_token';
const KEY_CACHE = 'puff_tracker_status_cache';

const COLORS = {
  bg: new Color('#1B1530'),
  surface: new Color('#2A2147'),
  mint: new Color('#7CF5C8'),
  gold: new Color('#FFC857'),
  coral: new Color('#FF7A7A'),
  text: new Color('#F7F4FF'),
  muted: new Color('#B0A5D2'),
  track: new Color('#3E3362'),
  darkInk: new Color('#132524')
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
  req.timeoutInterval = 6;
  req.headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };
  if (body !== null) req.body = JSON.stringify(body);
  const raw = await req.loadString();
  const status = req.response?.statusCode ?? 0;
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    throw new Error(`HTTP ${status}: non-JSON reply (check Worker code & DB binding)`);
  }
  if (status >= 400 || data?.ok === false) {
    throw new Error(`HTTP ${status}: ${data?.error || 'Request failed'}`);
  }
  return data;
}

function saveStatusCache(status) {
  if (!status || typeof status !== 'object') return;
  try {
    Keychain.set(KEY_CACHE, JSON.stringify({
      date: status.date || makeLocalDateKey(),
      todayPuffs: Number(status.todayPuffs ?? 0),
      dailyLimit: status.dailyLimit ?? null
    }));
  } catch { /* optional cache */ }
}

function loadStatusCache() {
  try {
    if (!Keychain.contains(KEY_CACHE)) return null;
    const parsed = JSON.parse(Keychain.get(KEY_CACHE));
    if (!parsed || parsed.date !== makeLocalDateKey()) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchStatus() {
  const dateKey = makeLocalDateKey();
  const tz = new Date().getTimezoneOffset();
  return apiRequest(`/status?date=${encodeURIComponent(dateKey)}&tz=${encodeURIComponent(tz)}`);
}

async function logOnePuff(eventId = null) {
  const now = new Date();
  return apiRequest('/puff', {
    method: 'POST',
    body: {
      id: eventId || `widget-${makeUuid()}`,
      timestamp: now.toISOString(),
      localDate: makeLocalDateKey(now),
      tzOffsetMinutes: now.getTimezoneOffset(),
      source: 'widget'
    }
  });
}

function drawProgressBar(width, height, ratio, barColor) {
  const ctx = new DrawContext();
  ctx.size = new Size(width, height);
  ctx.opaque = false;
  ctx.respectScreenScale = true;

  const track = new Path();
  track.addRoundedRect(new Rect(0, 0, width, height), height / 2, height / 2);
  ctx.addPath(track);
  ctx.setFillColor(COLORS.track);
  ctx.fillPath();

  const clamped = Math.max(0, Math.min(1, ratio));
  if (clamped > 0) {
    const fillW = Math.max(height, Math.round(width * clamped));
    const fill = new Path();
    fill.addRoundedRect(new Rect(0, 0, fillW, height), height / 2, height / 2);
    ctx.addPath(fill);
    ctx.setFillColor(barColor);
    ctx.fillPath();
  }
  return ctx.getImage();
}

function buildWidget(status, errorMessage = null) {
  const w = new ListWidget();
  w.backgroundColor = COLORS.bg;
  w.setPadding(14, 14, 14, 14);
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const title = header.addText('💨 PUFFS');
  title.font = Font.heavySystemFont(11);
  title.textColor = COLORS.muted;
  header.addSpacer();

  if (errorMessage) {
    w.addSpacer(8);
    const errText = w.addText(errorMessage);
    errText.font = Font.mediumSystemFont(12);
    errText.textColor = COLORS.coral;
    w.addSpacer();
    const hint = w.addText('Tap to open Scriptable & check setup');
    hint.font = Font.systemFont(10);
    hint.textColor = COLORS.muted;
    return w;
  }

  const count = Number(status?.todayPuffs ?? 0);
  const limit = Number.isSafeInteger(status?.dailyLimit) && status.dailyLimit >= 0 ? status.dailyLimit : null;
  const ratio = limit === null ? 0 : (limit === 0 ? (count > 0 ? 1 : 0) : count / limit);
  const accent = limit !== null && count >= limit && (limit > 0 || count > 0) ? COLORS.coral : (limit && ratio >= 0.75 ? COLORS.gold : COLORS.mint);

  const countRow = w.addStack();
  countRow.bottomAlignContent();
  const bigNum = countRow.addText(String(count));
  bigNum.font = typeof Font.boldRoundedSystemFont === 'function'
    ? Font.boldRoundedSystemFont(34)
    : Font.boldSystemFont(34);
  bigNum.textColor = accent;
  if (limit !== null) {
    countRow.addSpacer(4);
    const limitLabel = countRow.addText(`/ ${limit}`);
    limitLabel.font = typeof Font.semiboldRoundedSystemFont === 'function'
      ? Font.semiboldRoundedSystemFont(15)
      : Font.semiboldSystemFont(15);
    limitLabel.textColor = COLORS.muted;
  }

  w.addSpacer(4);
  const barImg = drawProgressBar(130, 8, limit ? ratio : 0, accent);
  const imgNode = w.addImage(barImg);
  imgNode.imageSize = new Size(130, 8);

  w.addSpacer(4);
  const subText = limit !== null
    ? (count > limit ? `${count - limit} over limit` : (count === limit ? 'Limit reached' : `${limit - count} left today`))
    : 'Logged today';
  const sub = w.addText(subText);
  sub.font = Font.mediumSystemFont(10);
  sub.textColor = COLORS.muted;

  w.addSpacer();

  // Scriptable 1.8+ interactive widget button (+1 runs without opening any app)
  const actionStack = w.addStack();
  actionStack.layoutHorizontally();
  actionStack.centerAlignContent();
  actionStack.backgroundColor = COLORS.mint;
  actionStack.cornerRadius = 12;
  actionStack.setPadding(6, 12, 6, 12);

  if (typeof actionStack.addButton === 'function') {
    // Scriptable 1.8+ native in-widget button (iOS 17+): runs without opening any app.
    // Unique event ID baked into the action id guarantees retries never double count.
    const nextEventId = `widget-${makeUuid()}`;
    const btn = actionStack.addButton('+1 Puff', { id: `add_puff:${nextEventId}` });
    try {
      if (btn && 'font' in btn) btn.font = Font.heavySystemFont(12);
      if (btn && 'textColor' in btn) btn.textColor = COLORS.darkInk;
    } catch { /* Scriptable styles native buttons differently across versions */ }
  } else {
    // Fallback for Scriptable < 1.8: tapping opens Scriptable with parameter.
    const btnText = actionStack.addText('+1 Puff');
    btnText.font = Font.heavySystemFont(12);
    btnText.textColor = COLORS.darkInk;
    actionStack.url = `scriptable:///run/${encodeURIComponent(Script.name())}?action=add_puff`;
  }

  return w;
}

async function main() {
  const ready = await promptSetupIfNeeded();
  if (!ready) {
    const widget = buildWidget(null, 'Not configured');
    if (config.runsInWidget) Script.setWidget(widget);
    else await widget.presentSmall();
    Script.complete();
    return;
  }

  const widgetActionId = typeof args.widgetAction?.id === 'string' ? args.widgetAction.id : '';
  const queryAction = typeof args.queryParameters?.action === 'string' ? args.queryParameters.action : '';
  const isAddFromButton = widgetActionId.startsWith('add_puff:');
  const isAddFromQuery = queryAction === 'add_puff' || args.widgetParameter === 'add_puff';
  const eventId = isAddFromButton ? widgetActionId.slice('add_puff:'.length) : null;

  let status = null;
  let errorMsg = null;
  try {
    if (isAddFromButton || isAddFromQuery) {
      status = await logOnePuff(eventId);
    } else {
      status = await fetchStatus();
    }
    saveStatusCache(status);
  } catch (err) {
    errorMsg = String(err?.message || err || 'Offline / Sync error').slice(0, 120);
    console.error(`Puff Tracker widget error: ${errorMsg}`);
    // Clear bad credentials only if the user ran inside Scriptable and got 401
    if (config.runsInApp && errorMsg.includes('HTTP 401')) {
      Keychain.remove(KEY_TOKEN);
    } else {
      // Keep last known today count on screen instead of blanking out on a slow/flaky signal
      const cached = loadStatusCache();
      if (cached) {
        status = cached;
        errorMsg = null;
      }
    }
  }
  const widget = buildWidget(status, errorMsg);
  if (config.runsInWidget) Script.setWidget(widget);
  else await widget.presentSmall();
  Script.complete();
}

await main();
