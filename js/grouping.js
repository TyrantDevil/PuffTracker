// Pure, non-mutating display grouping for puff events logged within 60 seconds.
// Stored IndexedDB events are never modified or merged — one event per puff stays exact.

export const GROUP_WINDOW_MS = 60000;

function extractDayPeriod(parts) {
  const part = parts.find(item => item.type === 'dayPeriod');
  return part ? part.value : '';
}

function stripDayPeriod(parts) {
  let out = '';
  for (let i = 0; i < parts.length; i += 1) {
    if (parts[i].type === 'dayPeriod') {
      out = out.trimEnd();
      continue;
    }
    if (parts[i].type === 'literal' && parts[i + 1]?.type === 'dayPeriod') continue;
    if (parts[i].type === 'literal' && parts[i - 1]?.type === 'dayPeriod') continue;
    out += parts[i].value;
  }
  return out.trim();
}

export function formatGroupTimeRange(startISO, endISO) {
  const startDate = new Date(startISO);
  const endDate = new Date(endISO ?? startISO);
  if (Number.isNaN(startDate.getTime())) return '—';
  const formatter = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit'
  });
  if (Number.isNaN(endDate.getTime()) || startDate.getTime() === endDate.getTime()) {
    return formatter.format(startDate);
  }
  const startParts = formatter.formatToParts(startDate);
  const endParts = formatter.formatToParts(endDate);
  const startPeriod = extractDayPeriod(startParts);
  const endPeriod = extractDayPeriod(endParts);
  const endText = formatter.format(endDate);
  if (startPeriod && endPeriod && startPeriod === endPeriod) {
    return `${stripDayPeriod(startParts)}–${endText}`;
  }
  return `${formatter.format(startDate)}–${endText}`;
}

export function formatGroupDateTimeRange(startISO, endISO) {
  const startDate = new Date(startISO);
  if (Number.isNaN(startDate.getTime())) return '—';
  const dateText = startDate.toLocaleDateString(undefined, { dateStyle: 'medium' });
  return `${dateText} · ${formatGroupTimeRange(startISO, endISO)}`;
}

function buildGroup(items, podMap) {
  const oldest = items[0];
  const newest = items[items.length - 1];
  const moods = [];
  const notes = [];
  const moodSet = new Set();
  const noteSet = new Set();

  let firstMoodNorm = null;
  let sameMood = true;
  let firstNoteNorm = null;
  let sameNote = true;

  for (const ev of items) {
    const mood = typeof ev.mood === 'string' ? ev.mood.trim() : '';
    const note = typeof ev.note === 'string' ? ev.note.trim() : '';
    if (firstMoodNorm === null) firstMoodNorm = mood;
    else if (mood !== firstMoodNorm) sameMood = false;
    if (firstNoteNorm === null) firstNoteNorm = note;
    else if (note !== firstNoteNorm) sameNote = false;
    if (mood && !moodSet.has(mood)) {
      moodSet.add(mood);
      moods.push(mood);
    }
    if (note && !noteSet.has(note)) {
      noteSet.add(note);
      notes.push(note);
    }
  }

  return {
    id: oldest.id,
    isGroup: items.length > 1,
    count: items.length,
    eventIds: items.map(ev => ev.id),
    events: items.slice(),
    podId: oldest.podId ?? null,
    podNumber: podMap.get(oldest.podId)?.number ?? null,
    localDate: oldest.localDate ?? '',
    oldestTimestamp: oldest.timestamp,
    newestTimestamp: newest.timestamp,
    oldestCreatedAt: oldest.createdAt ?? oldest.timestamp,
    newestCreatedAt: newest.createdAt ?? newest.timestamp,
    moods,
    notes,
    sharedMood: sameMood ? (firstMoodNorm ?? '') : '',
    sharedNote: sameNote ? (firstNoteNorm ?? '') : ''
  };
}

export function groupPuffs(events, pods = []) {
  if (!Array.isArray(events) || events.length === 0) return [];

  const podMap = new Map();
  if (Array.isArray(pods)) {
    for (const pod of pods) {
      if (pod && pod.id !== undefined) podMap.set(pod.id, pod);
    }
  }

  const buckets = new Map();
  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    const key = `${ev.podId ?? ''}\u0000${ev.localDate ?? ''}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(ev);
  }

  const groups = [];
  for (const bucket of buckets.values()) {
    bucket.sort((a, b) => {
      const diff = Date.parse(a.timestamp) - Date.parse(b.timestamp);
      if (diff !== 0) return diff;
      return String(a.id ?? '').localeCompare(String(b.id ?? ''));
    });

    let openItems = null;
    let openStartMs = NaN;

    for (const ev of bucket) {
      const tsMs = Date.parse(ev.timestamp);
      const joinsOpen = openItems !== null
        && Number.isFinite(tsMs)
        && Number.isFinite(openStartMs)
        && (tsMs - openStartMs) >= 0
        && (tsMs - openStartMs) < GROUP_WINDOW_MS;

      if (joinsOpen) {
        openItems.push(ev);
      } else {
        if (openItems) groups.push(buildGroup(openItems, podMap));
        openItems = [ev];
        openStartMs = tsMs;
      }
    }
    if (openItems) groups.push(buildGroup(openItems, podMap));
  }

  groups.sort((a, b) => {
    const diff = Date.parse(b.newestTimestamp) - Date.parse(a.newestTimestamp);
    if (diff !== 0) return diff;
    return String(b.id ?? '').localeCompare(String(a.id ?? ''));
  });

  return groups;
}
