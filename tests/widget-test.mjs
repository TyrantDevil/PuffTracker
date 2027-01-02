import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const widgetSource = readFileSync(new URL('../widget/puff-tracker-widget.js', import.meta.url), 'utf8');

// Verify Scriptable header invariants so the file remains directly copy-pasteable into Scriptable.
assert.match(widgetSource, /^\/\/ Variables used by Scriptable\.\r?\n\/\/ These must be at the very top of the file\. Do not edit\.\r?\n\/\/ icon-color: deep-purple; icon-glyph: magic;/, 'Scriptable header comment block must stay intact');
assert.doesNotMatch(widgetSource, /^\s*export\s+/m, 'Scriptable scripts must not contain ES module export statements');
assert.doesNotMatch(widgetSource, /\bsetLineCap\b|\bsetShadow\b/, 'avoid unsupported DrawContext methods on Scriptable');

// Ensure no hardcoded secrets or HTTP URLs leaked into widget source.
assert.doesNotMatch(widgetSource, /SYNC_TOKEN\s*=\s*['"][^'"]+['"]/, 'never hardcode sync tokens');
assert.doesNotMatch(widgetSource, /http:\/\//i, 'widget must use HTTPS only');

function makeLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function createScriptableHarness({
  keychain = {},
  screenWidth = 428,
  widgetFamily = 'small',
  runsInWidget = true,
  runsInApp = false,
  widgetAction = null,
  queryParameters = {},
  widgetParameter = null,
  supportsAddButton = true,
  onRequest = async () => ({ statusCode: 200, body: JSON.stringify({ ok: true, date: makeLocalDateKey(), todayPuffs: 14, dailyLimit: 40 }) })
} = {}) {
  const store = new Map(Object.entries(keychain));
  const requests = [];
  const logs = [];
  const drawRecords = [];
  let uuidCounter = 0;
  let capturedWidget = null;
  let presented = null;
  let completed = false;

  class Color {
    constructor(hex, alpha = 1) {
      this.hex = hex;
      this.alpha = alpha;
    }
  }
  class Size {
    constructor(width, height) {
      this.width = width;
      this.height = height;
    }
  }
  class Rect {
    constructor(x, y, width, height) {
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
    }
  }
  class Point {
    constructor(x, y) {
      this.x = x;
      this.y = y;
    }
  }
  class Path {
    constructor() {
      this.ops = [];
    }
    move(pt) { this.ops.push({ op: 'move', x: pt.x, y: pt.y }); }
    addLine(pt) { this.ops.push({ op: 'line', x: pt.x, y: pt.y }); }
    addRoundedRect(rect, rx, ry) { this.ops.push({ op: 'roundRect', rect, rx, ry }); }
    addEllipse(rect) { this.ops.push({ op: 'ellipse', rect }); }
    closeSubpath() { this.ops.push({ op: 'close' }); }
  }
  class DrawContext {
    constructor() {
      this.size = new Size(0, 0);
      this.opaque = false;
      this.respectScreenScale = false;
      this.ops = [];
      this.currentPath = null;
      this.fillColor = null;
      this.strokeColor = null;
      this.lineWidth = 1;
    }
    setFillColor(c) { this.fillColor = c; }
    setStrokeColor(c) { this.strokeColor = c; }
    setLineWidth(w) { this.lineWidth = w; }
    addPath(p) { this.currentPath = p; }
    fillRect(rect) { this.ops.push({ op: 'fillRect', rect, color: this.fillColor }); }
    fillEllipse(rect) { this.ops.push({ op: 'fillEllipse', rect, color: this.fillColor }); }
    strokeEllipse(rect) { this.ops.push({ op: 'strokeEllipse', rect, color: this.strokeColor, width: this.lineWidth }); }
    fillPath() { this.ops.push({ op: 'fillPath', path: this.currentPath, color: this.fillColor }); }
    strokePath() { this.ops.push({ op: 'strokePath', path: this.currentPath, color: this.strokeColor, width: this.lineWidth }); }
    getImage() {
      // Assert every coordinate is finite and non-NaN.
      assert.ok(Number.isFinite(this.size.width) && this.size.width > 0, `invalid DrawContext width: ${this.size.width}`);
      assert.ok(Number.isFinite(this.size.height) && this.size.height > 0, `invalid DrawContext height: ${this.size.height}`);
      const record = { size: this.size, opaque: this.opaque, ops: this.ops };
      drawRecords.push(record);
      return { __drawRecord: record };
    }
  }
  class Font {
    constructor(name, size) { this.name = name; this.size = size; }
    static boldRoundedSystemFont(s) { return new Font('rounded-bold', s); }
    static semiboldRoundedSystemFont(s) { return new Font('rounded-semibold', s); }
    static heavyRoundedSystemFont(s) { return new Font('rounded-heavy', s); }
    static boldSystemFont(s) { return new Font('system-bold', s); }
    static semiboldSystemFont(s) { return new Font('system-semibold', s); }
    static heavySystemFont(s) { return new Font('system-heavy', s); }
    static mediumSystemFont(s) { return new Font('system-medium', s); }
    static systemFont(s) { return new Font('system', s); }
  }
  class WidgetNode {
    constructor(kind) {
      this.kind = kind;
      this.children = [];
      this.layout = 'vertical';
      this.spacing = 0;
      this.padding = [0, 0, 0, 0];
      this.url = null;
      this.backgroundColor = null;
      this.backgroundImage = null;
      this.size = null;
      this.cornerRadius = 0;
      this.borderColor = null;
      this.borderWidth = 0;
    }
    layoutHorizontally() { this.layout = 'horizontal'; }
    layoutVertically() { this.layout = 'vertical'; }
    centerAlignContent() { this.align = 'center'; }
    bottomAlignContent() { this.align = 'bottom'; }
    setPadding(t, l, b, r) { this.padding = [t, l, b, r]; }
    addSpacer(len = null) { this.children.push({ kind: 'spacer', len }); }
    addStack() { const s = new WidgetNode('stack'); this.children.push(s); return s; }
    addText(text) {
      const node = { kind: 'text', text: String(text), font: null, textColor: null, lineLimit: 0, minimumScaleFactor: 1 };
      this.children.push(node);
      return node;
    }
    addImage(image) {
      const node = { kind: 'image', image, imageSize: null };
      this.children.push(node);
      return node;
    }
  }
  if (supportsAddButton) {
    WidgetNode.prototype.addButton = function addButton(label, action) {
      const btn = { kind: 'button', label, action, font: null, textColor: null };
      this.children.push(btn);
      return btn;
    };
  }
  class ListWidget extends WidgetNode {
    constructor() {
      super('widget');
      this.refreshAfterDate = null;
    }
    async presentSmall() { presented = 'small'; }
    async presentMedium() { presented = 'medium'; }
  }
  class Request {
    constructor(url) {
      this.url = url;
      this.method = 'GET';
      this.headers = {};
      this.body = null;
      this.timeoutInterval = 30;
      this.response = null;
    }
    async loadString() {
      requests.push({ url: this.url, method: this.method, headers: this.headers, body: this.body, timeoutInterval: this.timeoutInterval });
      const res = await onRequest({ url: this.url, method: this.method, body: this.body ? JSON.parse(this.body) : null });
      if (res?.throwError) throw new Error(res.throwError);
      this.response = { statusCode: res.statusCode ?? 200 };
      return res.body;
    }
  }
  class Alert {
    addTextField() {}
    addSecureTextField() {}
    addAction() {}
    addCancelAction() {}
    textFieldValue() { return ''; }
    async presentAlert() { return -1; }
  }

  const sandbox = {
    Color, Size, Rect, Point, Path, DrawContext, Font, ListWidget, Request, Alert,
    Keychain: {
      contains: key => store.has(key),
      get: key => store.get(key),
      set: (key, val) => store.set(key, String(val)),
      remove: key => store.delete(key)
    },
    UUID: { string: () => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, '0')}` },
    Device: { screenSize: () => new Size(screenWidth, 926) },
    Script: {
      name: () => 'PuffTracker',
      setWidget: w => { capturedWidget = w; },
      complete: () => { completed = true; }
    },
    config: { widgetFamily, runsInWidget, runsInApp },
    args: { widgetAction, queryParameters, widgetParameter },
    console: { error: msg => logs.push(msg), log: msg => logs.push(msg) },
    encodeURIComponent, Date, Math, JSON, Number, String, Array, Object, Error, RegExp, Boolean,
    __exports: {}
  };

  const wrapped = `(async () => {\n${widgetSource}\n;__exports = { computeWidgetModel, getLayoutMetrics, getCountFontSize, enqueueTapIfNew, mergePendingIntoStatus, normalizeStatusForToday, buildWidget };\n})()`;
  const runPromise = vm.runInNewContext(wrapped, sandbox, { filename: 'puff-tracker-widget.js' });
  return {
    done: runPromise.then(() => ({ widget: capturedWidget, presented, completed, store, requests, logs, drawRecords, api: sandbox.__exports })),
    store, requests
  };
}

function collectNodes(root, predicate, out = []) {
  if (!root || typeof root !== 'object') return out;
  if (predicate(root)) out.push(root);
  if (Array.isArray(root.children)) {
    for (const child of root.children) collectNodes(child, predicate, out);
  }
  return out;
}

const todayKey = makeLocalDateKey();
const baseKeychain = {
  puff_tracker_api_url: 'https://puff-tracker-sync.example.workers.dev',
  puff_tracker_token: 'super-secret-token-123456'
};

// 1. Live Small widget renders ring, pod bottle mark, +1 button, mint on-track state.
{
  const run = await createScriptableHarness({
    keychain: baseKeychain,
    onRequest: async () => ({ statusCode: 200, body: JSON.stringify({ ok: true, date: todayKey, todayPuffs: 14, dailyLimit: 40 }) })
  }).done;
  assert.equal(run.completed, true);
  assert.ok(run.widget, 'widget should be assigned via Script.setWidget');
  assert.equal(run.requests.length, 1);
  assert.equal(run.requests[0].timeoutInterval, 4.5, 'timeout should stay tight for fast responsiveness');

  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('26 LEFT'), `expected 26 LEFT header, got ${texts}`);
  assert.ok(texts.includes('14'), `expected count 14 inside ring, got ${texts}`);
  assert.ok(texts.includes('/ 40'), `expected / 40 inside ring, got ${texts}`);
  const buttons = collectNodes(run.widget, n => n.kind === 'button');
  assert.equal(buttons.length, 1);
  assert.equal(buttons[0].label, '+1 Puff');
  assert.match(buttons[0].action.id, /^add_puff:widget-[0-9a-f-]+$/);
  // Native Scriptable addButton container must stay transparent so there is no double-pill overlap.
  const buttonStacks = collectNodes(run.widget, n => n.kind === 'stack' && n.children.some(c => c.kind === 'button'));
  assert.equal(buttonStacks.length, 1);
  assert.equal(buttonStacks[0].backgroundColor, null, 'native addButton stack must not paint a conflicting outer pill');
  // Partial ring arc must use single-fill ribbon fillPath (no overlapping translucent strokePath + fillEllipse caps).
  const ringRecord = run.drawRecords.find(r => r.ops.some(o => o.op === 'fillPath' && o.color?.alpha === 0.2));
  assert.ok(ringRecord, 'partial ring must render translucent glow as a single closed fillPath ribbon');
  assert.equal(ringRecord.ops.some(o => o.op === 'strokePath'), false, 'partial ring must not double-draw strokePath + cap ellipses');
}

// 2. State machine checks (mint, gold, coral, at-limit, quit day 0/0, over quit day, no limit, error).
{
  const { api } = await createScriptableHarness({ keychain: baseKeychain }).done;
  const onTrack = api.computeWidgetModel({ status: { todayPuffs: 14, dailyLimit: 40 }, syncMode: 'live' });
  assert.equal(onTrack.state, 'on-track');
  assert.equal(onTrack.accentHex, '#7CF5C8');
  assert.equal(onTrack.glowEdge, false);
  assert.equal(onTrack.headerText, '26 LEFT');
  assert.ok(Math.abs(onTrack.ratio - 0.35) < 0.001);

  const nearLimit = api.computeWidgetModel({ status: { todayPuffs: 30, dailyLimit: 40 }, syncMode: 'live' });
  assert.equal(nearLimit.state, 'near-limit');
  assert.equal(nearLimit.accentHex, '#FFC857');
  assert.equal(nearLimit.glowEdge, false);
  assert.equal(nearLimit.headerText, '10 LEFT');

  const atLimit = api.computeWidgetModel({ status: { todayPuffs: 40, dailyLimit: 40 }, syncMode: 'live' });
  assert.equal(atLimit.state, 'at-limit');
  assert.equal(atLimit.accentHex, '#FF7A7A');
  assert.equal(atLimit.glowEdge, true);
  assert.equal(atLimit.headerText, 'AT LIMIT');

  const overLimit = api.computeWidgetModel({ status: { todayPuffs: 43, dailyLimit: 40 }, syncMode: 'live' });
  assert.equal(overLimit.state, 'over-limit');
  assert.equal(overLimit.accentHex, '#FF7A7A');
  assert.equal(overLimit.glowEdge, true);
  assert.equal(overLimit.headerText, '3 OVER');
  assert.equal(overLimit.ratio, 1);

  const quitDay = api.computeWidgetModel({ status: { todayPuffs: 0, dailyLimit: 0 }, syncMode: 'live' });
  assert.equal(quitDay.state, 'quit-day');
  assert.equal(quitDay.accentHex, '#7CF5C8');
  assert.equal(quitDay.headerText, 'QUIT DAY');
  assert.equal(quitDay.ringSubText, 'goal 0');

  const overQuit = api.computeWidgetModel({ status: { todayPuffs: 2, dailyLimit: 0 }, syncMode: 'live' });
  assert.equal(overQuit.state, 'over-limit');
  assert.equal(overQuit.accentHex, '#FF7A7A');
  assert.equal(overQuit.headerText, '2 OVER');

  const noLimit = api.computeWidgetModel({ status: { todayPuffs: 5, dailyLimit: null }, syncMode: 'live' });
  assert.equal(noLimit.state, 'no-limit');
  assert.equal(noLimit.headerText, 'TODAY');
  assert.equal(noLimit.ringSubText, 'today');

  const queued = api.computeWidgetModel({ status: { todayPuffs: 15, dailyLimit: 40 }, syncMode: 'queued', queueCount: 1 });
  assert.equal(queued.syncDotHex, '#FFC857');
  assert.equal(queued.headerText, '+1 QUEUED');

  // Dynamic font sizing must step down for 3-digit and 4-digit counts inside the ring.
  assert.ok(api.getCountFontSize('14', 86) > api.getCountFontSize('142', 86));
  assert.ok(api.getCountFontSize('142', 86) > api.getCountFontSize('1234', 86));

  // Verify every iPhone Small breakpoint fits vertically with positive flex margin.
  for (const sw of [320, 375, 390, 393, 428, 440]) {
    const m = api.getLayoutMetrics(sw, 'small');
    const fixedH = m.pad * 2 + 16 + m.ringSize + m.btnH;
    assert.ok(fixedH < m.height, `Small layout overflows vertically on screenWidth=${sw}: ${fixedH} >= ${m.height}`);
    const med = api.getLayoutMetrics(sw, 'medium');
    assert.ok(med.ringSize + med.pad * 2 <= med.height, `Medium ring overflows vertically on screenWidth=${sw}`);
  }
}

// 3. Offline +1 queues locally, updates count optimistically, shortens refreshAfterDate to 2m.
let sharedKeychain = {
  ...baseKeychain,
  puff_tracker_status_cache: JSON.stringify({ date: todayKey, todayPuffs: 14, dailyLimit: 40 })
};
{
  const run = await createScriptableHarness({
    keychain: sharedKeychain,
    widgetAction: { id: 'add_puff:widget-offline-001' },
    onRequest: async () => ({ throwError: 'The Internet connection appears to be offline.' })
  }).done;
  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('15'), `optimistic count should be 15, got ${texts}`);
  assert.ok(texts.includes('+1 QUEUED'), `header should show queued count, got ${texts}`);
  const queue = JSON.parse(run.store.get('puff_tracker_pending_queue'));
  assert.equal(queue.length, 1);
  assert.equal(queue[0].id, 'widget-offline-001');
  const minsUntilRefresh = (run.widget.refreshAfterDate.getTime() - Date.now()) / 60000;
  assert.ok(minsUntilRefresh > 1.5 && minsUntilRefresh <= 2.2, `queued refresh should be ~2m, got ${minsUntilRefresh}`);
  sharedKeychain = Object.fromEntries(run.store.entries());
}

// 4. Duplicate replay of same button eventId must NOT queue twice or bump count to 16.
{
  const run = await createScriptableHarness({
    keychain: sharedKeychain,
    widgetAction: { id: 'add_puff:widget-offline-001' },
    onRequest: async () => ({ throwError: 'Offline again' })
  }).done;
  const queue = JSON.parse(run.store.get('puff_tracker_pending_queue'));
  assert.equal(queue.length, 1, 'replayed intent ID must not create duplicate queued entry');
  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('15'), `replayed intent ID must keep count at 15, got ${texts}`);
  sharedKeychain = Object.fromEntries(run.store.entries());
}

// 5. Returning online flushes queued tap, clears queue, syncs authoritative count & restores mint dot.
{
  const run = await createScriptableHarness({
    keychain: sharedKeychain,
    onRequest: async ({ url, method, body }) => {
      assert.equal(method, 'POST');
      assert.ok(url.endsWith('/puff'));
      assert.equal(body.id, 'widget-offline-001');
      return { statusCode: 201, body: JSON.stringify({ ok: true, date: todayKey, todayPuffs: 17, dailyLimit: 40 }) };
    }
  }).done;
  const queue = JSON.parse(run.store.get('puff_tracker_pending_queue'));
  assert.equal(queue.length, 0, 'queue must be empty after successful flush');
  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('17'), `server authoritative count (incl. app puffs) should show 17, got ${texts}`);
  assert.ok(texts.includes('23 LEFT'), `header should update to 23 LEFT, got ${texts}`);
}

// 6. Flushing a queued tap from yesterday immediately fetches today's status so yesterday's count never leaks.
{
  const calls = [];
  const run = await createScriptableHarness({
    keychain: {
      ...baseKeychain,
      puff_tracker_status_cache: JSON.stringify({ date: '2026-12-27', todayPuffs: 30, dailyLimit: 40 }),
      puff_tracker_pending_queue: JSON.stringify([{ id: 'widget-yday-1', timestamp: '2026-12-27T20:00:00.000Z', localDate: '2026-12-27', tzOffsetMinutes: -330, source: 'widget' }])
    },
    onRequest: async ({ url, method }) => {
      calls.push(`${method} ${new URL(url).pathname}`);
      if (method === 'POST') {
        return { statusCode: 201, body: JSON.stringify({ ok: true, date: '2026-12-27', todayPuffs: 31, dailyLimit: 40 }) };
      }
      return { statusCode: 200, body: JSON.stringify({ ok: true, date: todayKey, todayPuffs: 2, dailyLimit: 40 }) };
    }
  }).done;
  assert.deepEqual(calls, ['POST /puff', 'GET /status']);
  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('2'), `today count must come from GET /status (2), got ${texts}`);
}

// 7. Day rollover while offline resets displayed base count to 0 while keeping cached dailyLimit.
{
  const run = await createScriptableHarness({
    keychain: {
      ...baseKeychain,
      puff_tracker_status_cache: JSON.stringify({ date: '2025-01-01', todayPuffs: 38, dailyLimit: 40 })
    },
    onRequest: async () => ({ throwError: 'Offline' })
  }).done;
  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('0'), `yesterday count must reset to 0 on day rollover, got ${texts}`);
  assert.ok(texts.includes('/ 40'), `cached dailyLimit must persist on day rollover, got ${texts}`);
}

// 8. HTTP 400 drops malformed queued entry so future taps never jam permanently.
{
  const run = await createScriptableHarness({
    keychain: {
      ...baseKeychain,
      puff_tracker_pending_queue: JSON.stringify([
        { id: 'bad-id', timestamp: '2026-12-28T10:00:00.000Z', localDate: todayKey, source: 'widget' },
        { id: 'good-id', timestamp: '2026-12-28T10:01:00.000Z', localDate: todayKey, source: 'widget' }
      ])
    },
    onRequest: async ({ body }) => {
      if (body.id === 'bad-id') return { statusCode: 400, body: JSON.stringify({ ok: false, error: 'Bad event' }) };
      return { statusCode: 201, body: JSON.stringify({ ok: true, date: todayKey, todayPuffs: 1, dailyLimit: 40 }) };
    }
  }).done;
  assert.equal(JSON.parse(run.store.get('puff_tracker_pending_queue')).length, 0);
  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('1'), `subsequent good tap must flush even after 400 poison pill, got ${texts}`);
}

// 9. HTTP 401 surfaces AUTH ERROR cleanly and removes bad token only when run inside Scriptable app.
{
  const inWidget = await createScriptableHarness({
    keychain: baseKeychain,
    runsInWidget: true,
    runsInApp: false,
    onRequest: async () => ({ statusCode: 401, body: JSON.stringify({ ok: false, error: 'Unauthorized.' }) })
  }).done;
  assert.equal(inWidget.store.has('puff_tracker_token'), true, 'do not wipe token during background widget run');
  const wTexts = collectNodes(inWidget.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(wTexts.includes('AUTH ERROR'), `expected AUTH ERROR header, got ${wTexts}`);

  const inApp = await createScriptableHarness({
    keychain: baseKeychain,
    runsInWidget: false,
    runsInApp: true,
    onRequest: async () => ({ statusCode: 401, body: JSON.stringify({ ok: false, error: 'Unauthorized.' }) })
  }).done;
  assert.equal(inApp.store.has('puff_tracker_token'), false, 'clear invalid token when run inside Scriptable app');
}

// 10. Medium Split Dashboard adapts cleanly when config.widgetFamily === 'medium'.
{
  const run = await createScriptableHarness({
    keychain: baseKeychain,
    widgetFamily: 'medium',
    onRequest: async () => ({ statusCode: 200, body: JSON.stringify({ ok: true, date: todayKey, todayPuffs: 14, dailyLimit: 40 }) })
  }).done;
  const texts = collectNodes(run.widget, n => n.kind === 'text').map(n => n.text);
  assert.ok(texts.includes('PUFF TRACKER'), `expected Medium header, got ${texts}`);
  assert.ok(texts.includes('LEFT') && texts.includes('26'), `expected LEFT 26 tile, got ${texts}`);
  assert.ok(texts.includes('LIMIT') && texts.includes('40'), `expected LIMIT 40 tile, got ${texts}`);
}

// 11. Scriptable < 1.8 fallback (no addButton) uses scriptable:///run URL cleanly.
{
  const run = await createScriptableHarness({
    keychain: baseKeychain,
    supportsAddButton: false,
    onRequest: async () => ({ statusCode: 200, body: JSON.stringify({ ok: true, date: todayKey, todayPuffs: 3, dailyLimit: 20 }) })
  }).done;
  const urlStacks = collectNodes(run.widget, n => n.kind === 'stack' && typeof n.url === 'string');
  assert.equal(urlStacks.length, 1);
  assert.match(urlStacks[0].url, /^scriptable:\/\/\/run\/PuffTracker\?action=add_puff$/);
}

console.log('Puff Tracker widget tests passed: Scriptable invariants, 3-state ring model, responsive sizing, offline queue, idempotency, day rollover, 400/401 handling, Medium layout, and <1.8 fallback.');
