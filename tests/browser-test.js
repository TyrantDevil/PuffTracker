const params = new URLSearchParams(window.location.search);
let testToken = params.get('testDb') ?? '';
if (!/^pt-[0-9a-f]{32}$/i.test(testToken)) {
  testToken = `pt-${crypto.randomUUID().replaceAll('-', '')}`;
  params.set('testDb', testToken);
  history.replaceState(null, '', `${location.pathname}?${params.toString()}`);
}

const status = document.getElementById('testStatus');
const results = document.getElementById('testResults');
const frame = document.getElementById('appUnderTest');
const checks = [];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function check(label, operation) {
  checks.push(async () => {
    try {
      await operation();
      const item = document.createElement('li');
      item.className = 'pass';
      item.textContent = `Passed: ${label}`;
      results.append(item);
    } catch (error) {
      const item = document.createElement('li');
      item.className = 'fail';
      item.textContent = `Failed: ${label} — ${error.message}`;
      results.append(item);
      throw error;
    }
  });
}

async function waitFor(readValue, predicate, label, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const value = await readValue();
    if (predicate(value)) return value;
    await new Promise(resolve => setTimeout(resolve, 80));
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

function deleteDatabase(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error || new Error('Could not prepare the isolated test database.'));
    request.onblocked = () => reject(new Error('Close any older isolated test tab and reload this page.'));
  });
}

async function run() {
  status.textContent = `Running in isolated database ${testToken}.`;
  const database = await import('../js/database.js');
  assert(database.DB_NAME.startsWith('puff-tracker-test-'), 'test database selection did not stay isolated');
  await deleteDatabase(database.DB_NAME);

  const appUrl = new URL('../index.html', location.href);
  appUrl.searchParams.set('testDb', testToken);
  frame.src = appUrl.href;
  await new Promise((resolve, reject) => {
    frame.addEventListener('load', resolve, { once: true });
    frame.addEventListener('error', () => reject(new Error('The app test frame could not load.')), { once: true });
  });

  const appDocument = frame.contentDocument;
  assert(appDocument?.getElementById('addPuffButton'), 'the app page is available in the isolated frame');
  await waitFor(() => database.getState(), state => Boolean(state), 'the initial IndexedDB state');

  check('one dashboard tap writes exactly one puff event', async () => {
    appDocument.getElementById('addPuffButton').click();
    const oneEvent = await waitFor(() => database.getState(), state => state.events.length >= 1, 'one puff event');
    await new Promise(resolve => setTimeout(resolve, 350));
    const settled = await database.getState();
    assert(oneEvent.events.length === 1 && settled.events.length === 1, `expected 1 event, got ${settled.events.length}`);
  });

  check('two rapid deliberate taps are both saved once', async () => {
    const before = (await database.getState()).events.length;
    appDocument.getElementById('quickAddPuffButton').click();
    appDocument.getElementById('quickAddPuffButton').click();
    const done = await waitFor(() => database.getState(), state => state.events.length >= before + 2, 'both rapid puff events');
    await new Promise(resolve => setTimeout(resolve, 350));
    const settled = await database.getState();
    assert(done.events.length === before + 2 && settled.events.length === before + 2, `expected ${before + 2} events, got ${settled.events.length}`);
  });

  check('failed IndexedDB validation leaves the saved state unchanged', async () => {
    const before = await database.getState();
    let rejected = false;
    try {
      await database.mutateState(draft => {
        draft.events[0].timestamp = 'invalid timestamp';
      });
    } catch {
      rejected = true;
    }
    const after = await database.getState();
    assert(rejected, 'the invalid transaction should reject');
    assert(after.events.length === before.events.length, 'the aborted transaction changed the event count');
    assert(after.events[0].timestamp === before.events[0].timestamp, 'the aborted transaction changed the stored timestamp');
  });

  check('legacy import merges aggregates without fabricating event times and is idempotent', async () => {
    const { importLegacyObject } = await import('../js/migration.js');
    const { localDateKey } = database;
    const today = localDateKey();
    const fixture = {
      date: today,
      daily_puffs: 8,
      lifetime_puffs: 50,
      current_pod_puffs: 7,
      pods_used: 2,
      daily_history: { [today]: 8 },
      pod_history: [{ pod_number: 1, puffs: 22, changed_on: '2026-12-01' }]
    };
    const before = (await database.getState()).events.length;
    const first = await importLegacyObject(fixture);
    const afterFirst = await database.getState();
    const second = await importLegacyObject(fixture);
    const afterSecond = await database.getState();
    assert(first.duplicate === false && second.duplicate === true, 'reimport should be detected by its fingerprint');
    assert(afterFirst.events.length === before && afterSecond.events.length === before, 'legacy totals created timestamped events');
    assert(afterSecond.legacy.dailyTotals[today] === 8, 'the daily aggregate was not preserved');
    assert(afterSecond.legacy.lifetimePuffs === 50, 'the lifetime baseline was not preserved');
  });

  check('tapping the Record haptic switch overlay writes exactly one puff event', async () => {
    const before = (await database.getState()).events.length;
    const overlay = appDocument.querySelector('[data-haptic-for="addPuffButton"]');
    assert(overlay, 'Record haptic overlay is missing');
    overlay.click();
    const oneEvent = await waitFor(() => database.getState(), state => state.events.length >= before + 1, 'one overlay puff event');
    await new Promise(resolve => setTimeout(resolve, 350));
    const settled = await database.getState();
    assert(oneEvent.events.length === before + 1 && settled.events.length === before + 1, `expected ${before + 1} event, got ${settled.events.length} (switch click may have bubbled!)`);
  });

  check('open Settings dialog preserves typed values across state refresh', async () => {
    appDocument.getElementById('settingsButton').click();
    const input = appDocument.getElementById('dailyLimitInput');
    input.value = '77';
    // Trigger a refresh via focus event (same path as the 30s interval calling renderApp).
    frame.contentWindow.dispatchEvent(new Event('focus'));
    await new Promise(resolve => setTimeout(resolve, 250));
    assert(input.value === '77', `expected Settings input to remain 77, got ${input.value}`);
    appDocument.querySelector('[data-close="settingsDialog"]').click();
  });

  check('allEventsList stays empty while dialog is closed and populates on open', async () => {
    const dialog = appDocument.getElementById('allEventsDialog');
    const list = appDocument.getElementById('allEventsList');
    assert(!dialog.open, 'allEventsDialog should be closed initially');
    assert(list.children.length === 0, `expected empty #allEventsList while closed, got ${list.children.length}`);
    appDocument.getElementById('maximizeEventsButton').click();
    await new Promise(resolve => setTimeout(resolve, 120));
    assert(dialog.open && list.children.length > 0, 'allEventsList should populate when dialog opens');
    appDocument.querySelector('[data-close="allEventsDialog"]').click();
    await new Promise(resolve => setTimeout(resolve, 120));
    assert(!dialog.open && list.children.length === 0, 'allEventsList should clear when dialog closes');
  });

  check('the jars keep the amounts you last saw until Spend is open', async () => {
    const { addExpense } = await import('../js/puff-engine.js');
    const total = () => appDocument.getElementById('moneyJarTotal').textContent;
    const before = total();
    await addExpense({ amountPaise: 12300, category: 'Other' });
    frame.contentWindow.dispatchEvent(new Event('focus'));
    await new Promise(resolve => setTimeout(resolve, 400));
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) assert(total() === before, `the hidden jar moved to ${total()}`);
    frame.scrollIntoView(); // the jars wait until they can be seen
    appDocument.querySelector('[data-nav-target="spend"]').click();
    const budgetDialog = appDocument.getElementById('budgetPromptDialog');
    await waitFor(() => budgetDialog.open, Boolean, 'the first budget window');
    appDocument.getElementById('budgetPromptSkipBtn').click();
    await waitFor(total, text => text === '₹123', 'the Money jar to catch up');
  });

  check('service worker has the complete v36 offline shell cached', async () => {
    const worker = frame.contentWindow.navigator.serviceWorker;
    assert(worker, 'service workers are unavailable in this browser context');
    await Promise.race([
      worker.ready,
      new Promise((_, reject) => setTimeout(() => reject(new Error('service worker did not become ready')), 12000))
    ]);
    await waitFor(() => caches.keys(), names => names.includes('puff-tracker-shell-v36'), 'the v36 app-shell cache');
    const cache = await caches.open('puff-tracker-shell-v36');
    for (const path of ['../index.html', '../css/styles.css', '../js/app.js', '../js/database.js', '../js/haptics.js', '../js/animations.js', '../js/grouping.js', '../js/features.js', '../js/sync.js', '../assets/splash-13-pro-max.png']) {
      const url = new URL(path, location.href).href;
      assert(await cache.match(url), `missing offline shell file ${path}`);
    }
  });

  for (const runCheck of checks) await runCheck();
  status.textContent = 'All browser checks passed. Sample entries remain in this uniquely named test database and do not affect Puff Tracker data.';
}

run().catch(error => {
  status.textContent = `Browser checks stopped: ${error.message}`;
});
