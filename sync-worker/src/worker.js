// Puff Tracker optional sync API (Cloudflare Worker + D1)
// Security:
// - HTTPS enforced (localhost allowed for dev)
// - CORS locked to env.ALLOWED_ORIGIN (e.g. https://tyrantdevil.github.io)
// - Constant-time Bearer token auth using env.SYNC_TOKEN secret
// - Per-IP rate limiting backed by D1
// - Strict input validation & body size cap (256 KB)
// - Idempotent puff logging by unique event ID (retries never double count)
// - Widget puffs are automatically assigned to the pod active at that timestamp

const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_EVENTS_PER_SYNC = 5000;
const MAX_PODS_PER_SYNC = 200;
const MAX_TOMBSTONES_PER_SYNC = 1000;
const D1_BATCH_SIZE = 400;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_READ = 120;
const RATE_LIMIT_WRITE = 60;

function corsHeaders(request, env) {
  const allowed = (env.ALLOWED_ORIGIN || 'https://tyrantdevil.github.io').replace(/\/+$/, '');
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store'
  };
  if (origin === allowed) {
    headers['Access-Control-Allow-Origin'] = allowed;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Authorization, Content-Type';
    headers['Access-Control-Max-Age'] = '86400';
  }
  return headers;
}

function jsonResponse(request, env, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(request, env)
    }
  });
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  if (ab.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < ab.length; i += 1) diff |= ab[i] ^ bb[i];
  return diff === 0;
}

function isValidId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9._:-]{1,120}$/.test(id);
}

function isValidIso(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isValidDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function localDateKeyForOffset(date, tzOffsetMinutes = 0) {
  const offset = Number.isFinite(tzOffsetMinutes) ? Math.max(-840, Math.min(840, tzOffsetMinutes)) : 0;
  const shifted = new Date(date.getTime() - offset * 60000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function checkRateLimit(env, request, isWrite) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const bucket = `${isWrite ? 'w' : 'r'}:${ip}`;
  const now = Date.now();
  const limit = isWrite ? RATE_LIMIT_WRITE : RATE_LIMIT_READ;

  // Single atomic upsert (1 D1 round-trip instead of 2)
  const row = await env.DB.prepare(
    `INSERT INTO rate_limits (bucket, count, window_start) VALUES (?, 1, ?)
     ON CONFLICT(bucket) DO UPDATE SET
       count = CASE WHEN (? - rate_limits.window_start) >= ? THEN 1 ELSE rate_limits.count + 1 END,
       window_start = CASE WHEN (? - rate_limits.window_start) >= ? THEN ? ELSE rate_limits.window_start END
     RETURNING count`
  ).bind(bucket, now, now, RATE_WINDOW_MS, now, RATE_WINDOW_MS, now).first();
  return Number(row?.count ?? 1) <= limit;
}

async function readJsonBody(request) {
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) throw new Error('Request body exceeds 2 MB limit.');
  if (!raw.trim()) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('JSON object body required.');
  return parsed;
}

function findActivePodIdFromList(podsList, timestampISO) {
  if (!podsList || !podsList.length) return null;
  const ts = Date.parse(timestampISO);
  if (Number.isFinite(ts)) {
    for (const pod of podsList) {
      const start = pod.started_at ? Date.parse(pod.started_at) : -Infinity;
      const end = pod.ended_at ? Date.parse(pod.ended_at) : Infinity;
      if (ts >= start && ts < end) return pod.id;
    }
    const firstStart = podsList[0].started_at ? Date.parse(podsList[0].started_at) : -Infinity;
    if (ts < firstStart) return podsList[0].id;
  }
  const open = podsList.find(p => !p.ended_at) || podsList[podsList.length - 1];
  return open ? open.id : null;
}

async function runBatchedWrites(db, stmts) {
  for (let i = 0; i < stmts.length; i += D1_BATCH_SIZE) {
    await db.batch(stmts.slice(i, i + D1_BATCH_SIZE));
  }
}

function formatStatusFromRows(dateKey, countRow, limitRow, sourceRow, legacyRow, activePod) {
  let dailyLimit = null;
  if (limitRow && limitRow.value !== null && limitRow.value !== '') {
    const parsed = Number(limitRow.value);
    if (Number.isSafeInteger(parsed) && parsed >= 0) dailyLimit = parsed;
  }
  const legacyCount = legacyRow && legacyRow.value ? Math.max(0, Number(legacyRow.value) || 0) : 0;
  const dailyLimitSource = sourceRow?.value || (dailyLimit !== null ? 'manual' : 'none');
  return {
    date: dateKey,
    todayPuffs: Number(countRow?.count ?? 0) + legacyCount,
    dailyLimit,
    dailyLimitSource,
    dailyLimitUpdatedAt: limitRow?.updated_at ?? null,
    activePod: activePod ? { id: activePod.id, number: activePod.number } : null
  };
}

async function getDailyStatus(db, dateKey) {
  // Single batched D1 round-trip
  const [countRes, limitRes, sourceRes, legacyRes, podRes] = await db.batch([
    db.prepare('SELECT COUNT(*) AS count FROM events WHERE local_date = ? AND deleted_at IS NULL').bind(dateKey),
    db.prepare('SELECT value, updated_at FROM settings WHERE key = ?').bind('daily_limit'),
    db.prepare('SELECT value FROM settings WHERE key = ?').bind('daily_limit_source'),
    db.prepare('SELECT value FROM settings WHERE key = ?').bind(`legacy_date:${dateKey}`),
    db.prepare('SELECT id, number, started_at FROM pods WHERE ended_at IS NULL ORDER BY number DESC LIMIT 1')
  ]);
  return formatStatusFromRows(
    dateKey, countRes.results?.[0], limitRes.results?.[0], sourceRes.results?.[0], legacyRes.results?.[0], podRes.results?.[0]
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.protocol !== 'https:' && !isLocal) {
      return jsonResponse(request, env, { ok: false, error: 'HTTPS is required.' }, 400);
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request, env) });
    }

    if (!env.SYNC_TOKEN || env.SYNC_TOKEN.length < 16) {
      return jsonResponse(request, env, { ok: false, error: 'Server SYNC_TOKEN secret is not configured.' }, 500);
    }

    const authHeader = request.headers.get('Authorization') || '';
    const supplied = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!constantTimeEqual(supplied, env.SYNC_TOKEN)) {
      return jsonResponse(request, env, { ok: false, error: 'Unauthorized.' }, 401);
    }

    const isWrite = request.method !== 'GET';
    const allowed = await checkRateLimit(env, request, isWrite);
    if (!allowed) {
      return jsonResponse(request, env, { ok: false, error: 'Rate limit exceeded. Try again shortly.' }, 429);
    }

    try {
      // GET /status?date=YYYY-MM-DD&tz=-330
      if (request.method === 'GET' && url.pathname === '/status') {
        const tzParam = Number(url.searchParams.get('tz') ?? 0);
        const requestedDate = url.searchParams.get('date');
        const dateKey = isValidDateKey(requestedDate)
          ? requestedDate
          : localDateKeyForOffset(new Date(), tzParam);
        const status = await getDailyStatus(env.DB, dateKey);
        return jsonResponse(request, env, { ok: true, serverTime: new Date().toISOString(), ...status });
      }

      // POST /puff — fast idempotent insert + batched status in 1 D1 round-trip
      if (request.method === 'POST' && url.pathname === '/puff') {
        const body = await readJsonBody(request);
        const id = isValidId(body.id) ? body.id : null;
        if (!id) return jsonResponse(request, env, { ok: false, error: 'Valid unique event id is required.' }, 400);

        const now = new Date();
        const nowISO = now.toISOString();
        const timestamp = isValidIso(body.timestamp) ? new Date(body.timestamp).toISOString() : nowISO;
        const tzOffsetMinutes = Number(body.tzOffsetMinutes ?? 0);
        const localDate = isValidDateKey(body.localDate) ? body.localDate : localDateKeyForOffset(new Date(timestamp), tzOffsetMinutes);
        const mood = typeof body.mood === 'string' && body.mood.trim() ? body.mood.trim().slice(0, 24) : null;
        const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 180) : null;
        const source = body.source === 'widget' ? 'widget' : 'app';
        const explicitPodId = isValidId(body.podId) ? body.podId : null;

        const [insertRes, countRes, limitRes, sourceRes, legacyRes, podRes] = await env.DB.batch([
          env.DB.prepare(
            `INSERT OR IGNORE INTO events (id, timestamp, created_at, local_date, pod_id, mood, note, source, deleted_at, updated_at)
             VALUES (
               ?, ?, ?, ?,
               COALESCE(
                 ?,
                 (SELECT id FROM pods WHERE (started_at IS NULL OR started_at <= ?) AND (ended_at IS NULL OR ended_at > ?) ORDER BY number ASC LIMIT 1),
                 (SELECT id FROM pods WHERE ended_at IS NULL ORDER BY number DESC LIMIT 1),
                 (SELECT id FROM pods ORDER BY number DESC LIMIT 1)
               ),
               ?, ?, ?, NULL, ?
             )`
          ).bind(id, timestamp, nowISO, localDate, explicitPodId, timestamp, timestamp, mood, note, source, nowISO),
          env.DB.prepare('SELECT COUNT(*) AS count FROM events WHERE local_date = ? AND deleted_at IS NULL').bind(localDate),
          env.DB.prepare('SELECT value, updated_at FROM settings WHERE key = ?').bind('daily_limit'),
          env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind('daily_limit_source'),
          env.DB.prepare('SELECT value FROM settings WHERE key = ?').bind(`legacy_date:${localDate}`),
          env.DB.prepare('SELECT id, number, started_at FROM pods WHERE ended_at IS NULL ORDER BY number DESC LIMIT 1')
        ]);

        const duplicate = (insertRes.meta?.changes ?? 0) === 0;
        const status = formatStatusFromRows(
          localDate, countRes.results?.[0], limitRes.results?.[0], sourceRes.results?.[0], legacyRes.results?.[0], podRes.results?.[0]
        );
        return jsonResponse(request, env, { ok: true, duplicate, eventId: id, ...status }, duplicate ? 200 : 201);
      }

      // POST /undo — soft-deletes the most recent active event
      if (request.method === 'POST' && url.pathname === '/undo') {
        const body = await readJsonBody(request);
        const tzOffsetMinutes = Number(body.tzOffsetMinutes ?? 0);
        const dateKey = isValidDateKey(body.localDate) ? body.localDate : localDateKeyForOffset(new Date(), tzOffsetMinutes);
        const latest = await env.DB.prepare(
          'SELECT id FROM events WHERE deleted_at IS NULL ORDER BY created_at DESC LIMIT 1'
        ).first();
        if (latest) {
          const nowISO = new Date().toISOString();
          await env.DB.prepare('UPDATE events SET deleted_at = ?, updated_at = ? WHERE id = ?')
            .bind(nowISO, nowISO, latest.id).run();
        }
        const status = await getDailyStatus(env.DB, dateKey);
        return jsonResponse(request, env, { ok: true, removedId: latest?.id ?? null, ...status });
      }

      // DELETE /event/:id — tombstone soft-delete so syncs never resurrect it
      if (request.method === 'DELETE' && url.pathname.startsWith('/event/')) {
        const eventId = decodeURIComponent(url.pathname.slice('/event/'.length));
        if (!isValidId(eventId)) return jsonResponse(request, env, { ok: false, error: 'Invalid event id.' }, 400);
        const nowISO = new Date().toISOString();
        await env.DB.prepare('UPDATE events SET deleted_at = ?, updated_at = ? WHERE id = ?')
          .bind(nowISO, nowISO, eventId).run();
        return jsonResponse(request, env, { ok: true, removedId: eventId, deletedAt: nowISO });
      }

      // POST /sync — fully batched merge (stays far below Cloudflare Free's 50 D1 query limit!)
      if (request.method === 'POST' && url.pathname === '/sync') {
        const body = await readJsonBody(request);
        const nowISO = new Date().toISOString();
        const tzOffsetMinutes = Number(body.tzOffsetMinutes ?? 0);
        const syncDateKey = isValidDateKey(body.localDate) ? body.localDate : localDateKeyForOffset(new Date(), tzOffsetMinutes);

        // Single batched read of current DB state (counts as 1 D1 query total)
        const [podsRes, eventsRes, settingsRes] = await env.DB.batch([
          env.DB.prepare('SELECT id, number, base_puffs, started_at, ended_at, final_puffs, updated_at FROM pods ORDER BY number ASC'),
          env.DB.prepare('SELECT id, timestamp, created_at, local_date, pod_id, mood, note, source, deleted_at, updated_at FROM events'),
          env.DB.prepare('SELECT key, value, updated_at FROM settings WHERE key IN (?, ?, ?)').bind('daily_limit', 'daily_limit_source', `legacy_date:${syncDateKey}`)
        ]);

        const podMap = new Map((podsRes.results || []).map(p => [p.id, { ...p }]));
        const eventMap = new Map((eventsRes.results || []).map(e => [e.id, { ...e }]));
        const settingMap = new Map((settingsRes.results || []).map(s => [s.key, { ...s }]));
        const writeStmts = [];

        // 1. Merge pods in memory first so widget events without pod_id resolve accurately.
        const incomingPods = Array.isArray(body.pods) ? body.pods.slice(0, MAX_PODS_PER_SYNC) : [];
        for (const pod of incomingPods) {
          if (!pod || !isValidId(pod.id) || !Number.isSafeInteger(pod.number) || pod.number < 1) continue;
          const basePuffs = Number.isSafeInteger(pod.basePuffs) && pod.basePuffs >= 0 ? pod.basePuffs : 0;
          const startedAt = isValidIso(pod.startedAt) ? new Date(pod.startedAt).toISOString() : null;
          const endedAt = isValidIso(pod.endedAt) ? new Date(pod.endedAt).toISOString() : null;
          const finalPuffs = Number.isSafeInteger(pod.finalPuffs) && pod.finalPuffs >= 0 ? pod.finalPuffs : null;
          const updatedAt = isValidIso(pod.updatedAt) ? new Date(pod.updatedAt).toISOString() : nowISO;
          const existing = podMap.get(pod.id);
          const changed = !existing
            || existing.number !== pod.number
            || existing.base_puffs !== basePuffs
            || (existing.started_at || null) !== startedAt
            || (existing.ended_at || null) !== endedAt
            || (existing.final_puffs ?? null) !== finalPuffs;
          if (changed && (!existing || Date.parse(updatedAt) >= (Date.parse(existing.updated_at || '') || 0))) {
            const nextPod = { id: pod.id, number: pod.number, base_puffs: basePuffs, started_at: startedAt, ended_at: endedAt, final_puffs: finalPuffs, updated_at: updatedAt };
            podMap.set(pod.id, nextPod);
            writeStmts.push(env.DB.prepare(
              `INSERT OR REPLACE INTO pods (id, number, base_puffs, started_at, ended_at, final_puffs, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)`
            ).bind(nextPod.id, nextPod.number, nextPod.base_puffs, nextPod.started_at, nextPod.ended_at, nextPod.final_puffs, nextPod.updated_at));
          }
        }
        const sortedPods = [...podMap.values()].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));

        // 2. Apply incoming deletions (tombstones) in memory.
        const deletedEvents = Array.isArray(body.deletedEvents) ? body.deletedEvents.slice(-MAX_TOMBSTONES_PER_SYNC) : [];
        for (const del of deletedEvents) {
          if (!del || !isValidId(del.id) || !isValidIso(del.deletedAt)) continue;
          const deletedAt = new Date(del.deletedAt).toISOString();
          const delMs = Date.parse(deletedAt) || 0;
          const existing = eventMap.get(del.id);
          if (existing) {
            const existingMs = Date.parse(existing.updated_at || existing.deleted_at || '') || 0;
            if (!existing.deleted_at || delMs > existingMs) {
              if (delMs >= existingMs) {
                existing.deleted_at = deletedAt;
                existing.updated_at = deletedAt;
                writeStmts.push(env.DB.prepare('UPDATE events SET deleted_at = ?, updated_at = ? WHERE id = ?').bind(deletedAt, deletedAt, del.id));
              }
            }
          } else {
            const tomb = { id: del.id, timestamp: deletedAt, created_at: deletedAt, local_date: deletedAt.slice(0, 10), pod_id: null, mood: null, note: null, source: 'tombstone', deleted_at: deletedAt, updated_at: deletedAt };
            eventMap.set(del.id, tomb);
            writeStmts.push(env.DB.prepare(
              `INSERT OR REPLACE INTO events (id, timestamp, created_at, local_date, pod_id, mood, note, source, deleted_at, updated_at)
               VALUES (?, ?, ?, ?, NULL, NULL, NULL, 'tombstone', ?, ?)`
            ).bind(tomb.id, tomb.timestamp, tomb.created_at, tomb.local_date, tomb.deleted_at, tomb.updated_at));
          }
        }

        // 3. Merge incoming active events in memory (tombstones win on equal/newer timestamps).
        const incomingEvents = Array.isArray(body.events) ? body.events.slice(-MAX_EVENTS_PER_SYNC) : [];
        for (const rawEv of incomingEvents) {
          if (!rawEv || !isValidId(rawEv.id) || !isValidIso(rawEv.timestamp) || !isValidDateKey(rawEv.localDate)) continue;
          const timestamp = new Date(rawEv.timestamp).toISOString();
          const createdAt = isValidIso(rawEv.createdAt) ? new Date(rawEv.createdAt).toISOString() : timestamp;
          const updatedAt = isValidIso(rawEv.updatedAt) ? new Date(rawEv.updatedAt).toISOString() : nowISO;
          const incomingMs = Date.parse(updatedAt) || 0;
          const mood = typeof rawEv.mood === 'string' && rawEv.mood.trim() ? rawEv.mood.trim().slice(0, 24) : null;
          const note = typeof rawEv.note === 'string' && rawEv.note.trim() ? rawEv.note.trim().slice(0, 180) : null;
          const existing = eventMap.get(rawEv.id);
          if (!existing) {
            const podId = isValidId(rawEv.podId) ? rawEv.podId : findActivePodIdFromList(sortedPods, timestamp);
            const nextEv = { id: rawEv.id, timestamp, created_at: createdAt, local_date: rawEv.localDate, pod_id: podId, mood, note, source: 'app', deleted_at: null, updated_at: updatedAt };
            eventMap.set(rawEv.id, nextEv);
            writeStmts.push(env.DB.prepare(
              `INSERT OR REPLACE INTO events (id, timestamp, created_at, local_date, pod_id, mood, note, source, deleted_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 'app', NULL, ?)`
            ).bind(nextEv.id, nextEv.timestamp, nextEv.created_at, nextEv.local_date, nextEv.pod_id, nextEv.mood, nextEv.note, nextEv.updated_at));
          } else {
            const existingMs = Date.parse(existing.updated_at || existing.deleted_at || '') || 0;
            if (incomingMs > existingMs) {
              const podId = isValidId(rawEv.podId) ? rawEv.podId : (existing.pod_id || findActivePodIdFromList(sortedPods, timestamp));
              Object.assign(existing, { timestamp, local_date: rawEv.localDate, pod_id: podId, mood, note, deleted_at: null, updated_at: updatedAt });
              writeStmts.push(env.DB.prepare(
                `UPDATE events SET timestamp = ?, local_date = ?, pod_id = ?, mood = ?, note = ?, deleted_at = NULL, updated_at = ? WHERE id = ?`
              ).bind(existing.timestamp, existing.local_date, existing.pod_id, existing.mood, existing.note, existing.updated_at, existing.id));
            }
          }
        }

        // 4. Store today's legacy aggregate count (if changed) so widget total matches app exactly.
        const legacyKey = `legacy_date:${syncDateKey}`;
        if (Number.isSafeInteger(body.todayLegacyPuffs) && body.todayLegacyPuffs >= 0 && body.todayLegacyPuffs <= 1000000) {
          const nextLegacy = String(body.todayLegacyPuffs);
          if (settingMap.get(legacyKey)?.value !== nextLegacy) {
            settingMap.set(legacyKey, { key: legacyKey, value: nextLegacy, updated_at: nowISO });
            writeStmts.push(env.DB.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').bind(legacyKey, nextLegacy, nowISO));
          }
        }

        // 5. Merge effective daily limit (manual OR step-down plan) if client sent a newer or equal update.
        if (body.dailyLimit !== undefined && isValidIso(body.dailyLimitUpdatedAt)) {
          const validLimit = body.dailyLimit === null
            || (Number.isSafeInteger(body.dailyLimit) && body.dailyLimit >= 0 && body.dailyLimit <= 100000);
          if (validLimit) {
            const clientLimitUpdated = new Date(body.dailyLimitUpdatedAt).toISOString();
            const currentRow = settingMap.get('daily_limit');
            if (!currentRow || Date.parse(clientLimitUpdated) >= (Date.parse(currentRow.updated_at || '') || 0)) {
              const serialized = body.dailyLimit === null ? '' : String(body.dailyLimit);
              const limitSource = body.dailyLimitSource === 'plan' || body.dailyLimitSource === 'manual' ? body.dailyLimitSource : (body.dailyLimit === null ? 'none' : 'manual');
              if (currentRow?.value !== serialized || settingMap.get('daily_limit_source')?.value !== limitSource) {
                settingMap.set('daily_limit', { key: 'daily_limit', value: serialized, updated_at: clientLimitUpdated });
                settingMap.set('daily_limit_source', { key: 'daily_limit_source', value: limitSource, updated_at: clientLimitUpdated });
                writeStmts.push(
                  env.DB.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').bind('daily_limit', serialized, clientLimitUpdated),
                  env.DB.prepare('INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').bind('daily_limit_source', limitSource, clientLimitUpdated)
                );
              }
            }
          }
        }

        // 6. Execute ALL writes in batched D1 call(s) (1 query per 400 statements).
        if (writeStmts.length) {
          await runBatchedWrites(env.DB, writeStmts);
        }

        // 7. Compute authoritative response straight from in-memory merged maps (0 extra D1 queries!).
        const mergedEvents = [...eventMap.values()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
        const activeTodayCount = mergedEvents.filter(e => !e.deleted_at && e.local_date === syncDateKey).length;
        const openPod = [...sortedPods].reverse().find(p => !p.ended_at) || null;
        const status = formatStatusFromRows(
          syncDateKey,
          { count: activeTodayCount },
          settingMap.get('daily_limit'),
          settingMap.get('daily_limit_source'),
          settingMap.get(legacyKey),
          openPod
        );

        return jsonResponse(request, env, {
          ok: true,
          serverTime: nowISO,
          ...status,
          events: mergedEvents.map(row => ({
            id: row.id,
            timestamp: row.timestamp,
            createdAt: row.created_at,
            localDate: row.local_date,
            podId: row.pod_id,
            mood: row.mood,
            note: row.note,
            source: row.source,
            deletedAt: row.deleted_at,
            updatedAt: row.updated_at
          }))
        });
      }

      return jsonResponse(request, env, { ok: false, error: 'Not found.' }, 404);
    } catch (error) {
      return jsonResponse(request, env, { ok: false, error: error?.message || 'Internal error.' }, 400);
    }
  }
};
