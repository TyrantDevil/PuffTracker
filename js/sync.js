// Optional bidirectional sync client for Cloudflare Worker + D1 + Scriptable widget.
// Secret tokens stay strictly in local IndexedDB (never hardcoded or logged).
// When sync URL or token is blank, Puff Tracker stays 100% local and never hits the network.

import { localDateKey } from './database.js';
import { getEffectiveDailyLimit } from './features.js';

export function normalizeSyncUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('Sync API URL must be a valid HTTPS URL (e.g. https://your-worker.workers.dev).');
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error('Sync API URL must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Do not put credentials inside the Sync API URL.');
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

export function isSyncConfigured(state) {
  const url = String(state?.settings?.syncUrl ?? '').trim();
  const token = String(state?.settings?.syncToken ?? '').trim();
  return Boolean(url && token);
}

// Assign an incoming widget puff (or any event without a known local podId)
// to whichever pod was active at that event's timestamp.
export function findActivePodIdForTimestamp(pods, timestampISO, fallbackPodId = null) {
  if (!Array.isArray(pods) || !pods.length) return fallbackPodId;
  const ts = Date.parse(timestampISO);
  const sorted = pods.slice().sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  if (!Number.isFinite(ts)) {
    const active = sorted.find(p => !p.endedAt) ?? sorted[sorted.length - 1];
    return active?.id ?? fallbackPodId;
  }

  for (const pod of sorted) {
    const start = pod.startedAt ? Date.parse(pod.startedAt) : -Infinity;
    const end = pod.endedAt ? Date.parse(pod.endedAt) : Infinity;
    if (ts >= start && ts < end) return pod.id;
  }

  // If timestamp predates all known pod start times, attach to the oldest pod.
  const firstStart = sorted[0]?.startedAt ? Date.parse(sorted[0].startedAt) : -Infinity;
  if (ts < firstStart) return sorted[0].id;
  const openPod = sorted.find(p => !p.endedAt) ?? sorted[sorted.length - 1];
  return openPod?.id ?? fallbackPodId;
}

export function buildSyncPayload(state, now = new Date()) {
  const effective = getEffectiveDailyLimit(state, now);
  const todayKey = localDateKey(now);
  const todayLegacyPuffs = Math.max(0, Number(state.legacy?.dailyTotals?.[todayKey] ?? 0) || 0);
  const limitUpdatedAt = effective.source === 'plan'
    ? (state.settings.dailyLimitUpdatedAt ?? state.updatedAt ?? now.toISOString())
    : (state.settings.dailyLimitUpdatedAt ?? state.updatedAt ?? now.toISOString());
  return {
    clientTime: now.toISOString(),
    tzOffsetMinutes: now.getTimezoneOffset(),
    localDate: todayKey,
    todayLegacyPuffs,
    dailyLimit: effective.limit ?? null,
    dailyLimitSource: effective.source,
    dailyLimitUpdatedAt: limitUpdatedAt,
    activePodId: state.activePodId,
    pods: state.pods.map(pod => ({
      id: pod.id,
      number: pod.number,
      basePuffs: pod.basePuffs ?? 0,
      startedAt: pod.startedAt ?? null,
      endedAt: pod.endedAt ?? null,
      finalPuffs: pod.finalPuffs ?? null,
      updatedAt: pod.updatedAt ?? pod.endedAt ?? pod.startedAt ?? state.updatedAt ?? now.toISOString()
    })),
    events: state.events.map(ev => {
      const compact = {
        id: ev.id,
        timestamp: ev.timestamp,
        createdAt: ev.createdAt,
        localDate: ev.localDate,
        podId: ev.podId,
        updatedAt: ev.updatedAt ?? ev.createdAt ?? ev.timestamp
      };
      if (ev.mood) compact.mood = ev.mood;
      if (ev.note) compact.note = ev.note;
      return compact;
    }),
    deletedEvents: (state.meta?.deletedEvents ?? []).slice(-500)
  };
}

function adjustReplacedPodPuffs(pods, podId, delta, updatedAtISO) {
  if (!podId || !delta || !Array.isArray(pods)) return;
  const pod = pods.find(item => item.id === podId);
  if (!pod || !pod.endedAt) return;
  pod.finalPuffs = Math.max(0, (pod.finalPuffs ?? 0) + delta);
  pod.updatedAt = updatedAtISO;
}

export function applyServerSync(draft, serverData) {
  if (!serverData || typeof serverData !== 'object') {
    return { addedCount: 0, removedCount: 0, updatedCount: 0, limitUpdated: false };
  }

  let addedCount = 0;
  let removedCount = 0;
  let updatedCount = 0;
  let limitUpdated = false;
  const deltaUpdatedAt = new Date().toISOString();

  const knownPodIds = new Set(draft.pods.map(p => p.id));
  if (!Array.isArray(draft.meta.deletedEvents)) draft.meta.deletedEvents = [];
  const localDeletedMap = new Map(draft.meta.deletedEvents.map(d => [d.id, Date.parse(d.deletedAt) || 0]));
  const localEventMap = new Map(draft.events.map(e => [e.id, e]));

  const serverEvents = Array.isArray(serverData.events) ? serverData.events : [];
  for (const incoming of serverEvents) {
    if (!incoming || typeof incoming.id !== 'string') continue;
    const incomingUpdated = Date.parse(incoming.updatedAt || incoming.deletedAt || incoming.createdAt || incoming.timestamp) || 0;

    if (incoming.deletedAt) {
      const deletedMs = Date.parse(incoming.deletedAt) || incomingUpdated;
      const prevDeleted = localDeletedMap.get(incoming.id) ?? -1;
      if (deletedMs >= prevDeleted) {
        localDeletedMap.set(incoming.id, deletedMs);
      }
      if (localEventMap.has(incoming.id)) {
        const localEv = localEventMap.get(incoming.id);
        const localMs = Date.parse(localEv.updatedAt || localEv.createdAt || localEv.timestamp) || 0;
        if (deletedMs >= localMs) {
          draft.events = draft.events.filter(ev => ev.id !== incoming.id);
          localEventMap.delete(incoming.id);
          adjustReplacedPodPuffs(draft.pods, localEv.podId, -1, deltaUpdatedAt);
          removedCount += 1;
        }
      }
      continue;
    }

    // Never resurrect an event deleted locally at an equal or newer timestamp.
    const localDelMs = localDeletedMap.get(incoming.id);
    if (localDelMs !== undefined && localDelMs >= incomingUpdated) continue;

    const ts = Date.parse(incoming.timestamp);
    if (!Number.isFinite(ts)) continue;
    const parsedDate = new Date(ts);
    const localDate = typeof incoming.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(incoming.localDate)
      ? incoming.localDate
      : localDateKey(parsedDate);
    const resolvedPodId = (incoming.podId && knownPodIds.has(incoming.podId))
      ? incoming.podId
      : findActivePodIdForTimestamp(draft.pods, incoming.timestamp, draft.activePodId);
    const normalized = {
      id: incoming.id,
      timestamp: parsedDate.toISOString(),
      createdAt: Number.isFinite(Date.parse(incoming.createdAt)) ? new Date(incoming.createdAt).toISOString() : parsedDate.toISOString(),
      updatedAt: Number.isFinite(Date.parse(incoming.updatedAt)) ? new Date(incoming.updatedAt).toISOString() : parsedDate.toISOString(),
      localDate,
      podId: resolvedPodId
    };
    if (typeof incoming.mood === 'string' && incoming.mood.trim()) normalized.mood = incoming.mood.trim().slice(0, 24);
    if (typeof incoming.note === 'string' && incoming.note.trim()) normalized.note = incoming.note.trim().slice(0, 180);

    const existing = localEventMap.get(incoming.id);
    if (!existing) {
      draft.events.push(normalized);
      localEventMap.set(normalized.id, normalized);
      adjustReplacedPodPuffs(draft.pods, normalized.podId, 1, deltaUpdatedAt);
      addedCount += 1;
    } else {
      const existingMs = Date.parse(existing.updatedAt || existing.createdAt || existing.timestamp) || 0;
      if (incomingUpdated > existingMs) {
        if (existing.podId !== normalized.podId) {
          adjustReplacedPodPuffs(draft.pods, existing.podId, -1, deltaUpdatedAt);
          adjustReplacedPodPuffs(draft.pods, normalized.podId, 1, deltaUpdatedAt);
        }
        Object.assign(existing, normalized);
        if (!normalized.mood) delete existing.mood;
        if (!normalized.note) delete existing.note;
        updatedCount += 1;
      }
    }
  }

  // Persist merged tombstones (capped to 500 most recent).
  draft.meta.deletedEvents = [...localDeletedMap.entries()]
    .map(([id, ms]) => ({ id, deletedAt: new Date(ms || Date.now()).toISOString() }))
    .sort((a, b) => Date.parse(a.deletedAt) - Date.parse(b.deletedAt))
    .slice(-500);

  // Never overwrite manual settings.dailyLimit with a computed step-down plan target echoed by the server.
  const localEffective = getEffectiveDailyLimit(draft);
  const serverLimitIsPlan = serverData.dailyLimitSource === 'plan';
  if (localEffective.source !== 'plan' && !serverLimitIsPlan && serverData.dailyLimit !== undefined && serverData.dailyLimitUpdatedAt) {
    const serverLimitMs = Date.parse(serverData.dailyLimitUpdatedAt);
    const localLimitMs = draft.settings.dailyLimitUpdatedAt ? Date.parse(draft.settings.dailyLimitUpdatedAt) : 0;
    const validLimit = serverData.dailyLimit === null
      || (Number.isSafeInteger(serverData.dailyLimit) && serverData.dailyLimit >= 0 && serverData.dailyLimit <= 100000);
    if (validLimit && Number.isFinite(serverLimitMs) && serverLimitMs > localLimitMs) {
      draft.settings.dailyLimit = serverData.dailyLimit === 0 ? null : serverData.dailyLimit;
      draft.settings.dailyLimitUpdatedAt = new Date(serverLimitMs).toISOString();
      limitUpdated = true;
    }
  }

  draft.meta.lastSyncedAt = typeof serverData.serverTime === 'string' && Number.isFinite(Date.parse(serverData.serverTime))
    ? serverData.serverTime
    : new Date().toISOString();

  return { addedCount, removedCount, updatedCount, limitUpdated };
}

let inFlightSync = null;

export async function runSync({ getState, mutateState, fetchImpl = globalThis.fetch }) {
  if (inFlightSync) return inFlightSync;
  inFlightSync = (async () => {
    const state = await getState();
    if (!isSyncConfigured(state)) {
      return { ok: false, skipped: true, reason: 'disabled' };
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { ok: false, offline: true, reason: 'offline' };
    }
    let baseUrl;
    try {
      baseUrl = normalizeSyncUrl(state.settings.syncUrl);
    } catch (error) {
      return { ok: false, error: error.message };
    }
    const token = state.settings.syncToken.trim();
    const payload = buildSyncPayload(state);
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 10000) : null;
    try {
      const response = await fetchImpl(`${baseUrl}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload),
        signal: controller?.signal
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        let serverMsg = text;
        try {
          const parsed = text ? JSON.parse(text) : null;
          if (parsed?.error) serverMsg = parsed.error;
        } catch { /* plain text error */ }
        return {
          ok: false,
          status: response.status,
          error: response.status === 401 ? 'Invalid sync token (401).' : (serverMsg || `Sync failed (${response.status}).`)
        };
      }
      const data = await response.json();
      const result = await mutateState(draft => applyServerSync(draft, data));
      return { ok: true, state: result.state, ...result.output, syncedAt: result.state.meta.lastSyncedAt };
    } catch (error) {
      return { ok: false, offline: true, error: error?.name === 'AbortError' ? 'Sync timed out. Will retry later.' : 'Could not reach sync server. Offline queue preserved.' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  })().finally(() => {
    inFlightSync = null;
  });
  return inFlightSync;
}
