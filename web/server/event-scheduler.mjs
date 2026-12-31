import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  exportServerProfile,
  validateServerProfile,
  applyServerProfile,
} from './server-profile.mjs';

export const scheduledEventsFile = process.env.BOTS_SCHEDULED_EVENTS_FILE ||
  fileURLToPath(new URL('../../runtime/state/scheduled-events.json', import.meta.url));

export const eventBaselineFile = process.env.BOTS_EVENT_BASELINE_FILE ||
  fileURLToPath(new URL('../../runtime/state/event-baseline.json', import.meta.url));

const EVENTS_LIMIT = 50;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

async function writeJsonAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

function defaultState() {
  return {
    version: 1,
    events: [],
    activeEventId: null,
    activeEventName: null,
    activeSince: null,
    activeEndNotice: '',
  };
}

export function isEventActiveAt(ev, nowDate = new Date()) {
  if (!ev?.enabled) return false;
  const startMs = Date.parse(ev.startAt);
  const endMs = Date.parse(ev.endAt);
  const nowMs = nowDate instanceof Date ? nowDate.getTime() : Number(nowDate);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || !Number.isFinite(nowMs)) {
    return false;
  }
  if (ev.recurrence === 'weekly') {
    const duration = Math.min(endMs - startMs, WEEK_MS - 1);
    const startPhase = ((startMs % WEEK_MS) + WEEK_MS) % WEEK_MS;
    const nowPhase = ((nowMs % WEEK_MS) + WEEK_MS) % WEEK_MS;
    const elapsed = ((nowPhase - startPhase) + WEEK_MS) % WEEK_MS;
    return elapsed >= 0 && elapsed < duration;
  }
  return nowMs >= startMs && nowMs < endMs;
}

export function createEventScheduler({
  files = {},
  eventsFile = scheduledEventsFile,
  baselineFile = eventBaselineFile,
  broadcastNotice = () => 0,
  tickIntervalMs = 30_000,
} = {}) {
  let timer = null;
  let ticking = false;

  async function readState() {
    try {
      const raw = await fs.readFile(eventsFile, 'utf8');
      const parsed = JSON.parse(raw);
      return {
        ...defaultState(),
        ...parsed,
        events: Array.isArray(parsed?.events) ? parsed.events : [],
      };
    } catch (error) {
      if (error.code === 'ENOENT' || error instanceof SyntaxError) return defaultState();
      throw error;
    }
  }

  async function saveState(state) {
    await writeJsonAtomic(eventsFile, state);
  }

  async function listEvents() {
    const state = await readState();
    return {
      events: state.events,
      activeEventId: state.activeEventId,
      activeEventName: state.activeEventName,
      activeSince: state.activeSince,
    };
  }

  async function saveEvent(input = {}) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new RangeError('Invalid scheduled event payload');
    }
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 80 || CONTROL_CHAR_RE.test(name)) {
      throw new RangeError('Event name must be 1 to 80 printable characters');
    }
    const startMs = Date.parse(input.startAt);
    const endMs = Date.parse(input.endAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
      throw new RangeError('startAt and endAt must be valid ISO dates with endAt after startAt');
    }
    const recurrence = input.recurrence === undefined ? 'none' : input.recurrence;
    if (!['none', 'weekly'].includes(recurrence)) {
      throw new RangeError('recurrence must be "none" or "weekly"');
    }
    const enabled = input.enabled === undefined ? true : Boolean(input.enabled);
    const startNotice = typeof input.startNotice === 'string' ? input.startNotice.trim().slice(0, 160) : '';
    const endNotice = typeof input.endNotice === 'string' ? input.endNotice.trim().slice(0, 160) : '';
    if (CONTROL_CHAR_RE.test(startNotice) || CONTROL_CHAR_RE.test(endNotice)) {
      throw new RangeError('Event notices must contain only printable characters');
    }
    const overlayInput = input.overlay && typeof input.overlay === 'object' && !Array.isArray(input.overlay)
      ? input.overlay
      : {};
    // Validate overlay against current live profile using merge mode.
    const current = await exportServerProfile(files, { name: 'Validation Base' });
    validateServerProfile(overlayInput, { baseProfile: current, mode: 'merge' });

    const state = await readState();
    const id = typeof input.id === 'string' && input.id.trim() ? input.id.trim() : randomUUID();
    const record = {
      id,
      name,
      enabled,
      startAt: new Date(startMs).toISOString(),
      endAt: new Date(endMs).toISOString(),
      recurrence,
      startNotice,
      endNotice,
      overlay: overlayInput,
      updatedAt: new Date().toISOString(),
    };
    const idx = state.events.findIndex((e) => e.id === id);
    if (idx >= 0) {
      state.events[idx] = record;
    } else {
      if (state.events.length >= EVENTS_LIMIT) {
        throw new RangeError(`Maximum of ${EVENTS_LIMIT} scheduled events reached`);
      }
      state.events.push(record);
    }
    await saveState(state);
    return { event: record };
  }

  async function restoreBaseline(state, reason) {
    try {
      const baselineRaw = await fs.readFile(baselineFile, 'utf8');
      const baseline = JSON.parse(baselineRaw);
      await applyServerProfile(baseline, files, {
        mode: 'replace',
        recordRollback: true,
        actor: 'event-scheduler',
        reason,
      });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    } finally {
      await fs.rm(baselineFile, { force: true }).catch(() => {});
    }
    if (state.activeEndNotice) {
      try { broadcastNotice(state.activeEndNotice); } catch { /* ignore */ }
    }
    state.activeEventId = null;
    state.activeEventName = null;
    state.activeSince = null;
    state.activeEndNotice = '';
  }

  async function deleteEvent(id) {
    if (typeof id !== 'string' || !id.trim()) {
      throw new RangeError('Event id is required');
    }
    const state = await readState();
    const idx = state.events.findIndex((e) => e.id === id.trim());
    if (idx < 0) {
      throw new RangeError(`Event not found: ${id}`);
    }
    const [removed] = state.events.splice(idx, 1);
    if (state.activeEventId === removed.id) {
      await restoreBaseline(state, `Event deleted: ${removed.name}`);
    }
    await saveState(state);
    return { deleted: true, id: removed.id };
  }

  async function tick(now = new Date()) {
    if (ticking) return { skipped: true };
    ticking = true;
    try {
      const state = await readState();
      const target = state.events.find((ev) => isEventActiveAt(ev, now)) ?? null;
      let changed = false;
      let action = 'none';

      if (state.activeEventId && (!target || target.id !== state.activeEventId)) {
        const prevName = state.activeEventName || state.activeEventId;
        await restoreBaseline(state, `Event ended: ${prevName}`);
        changed = true;
        action = 'deactivated';
      }

      if (target && state.activeEventId !== target.id) {
        const baseline = await exportServerProfile(files, { name: `Pre-Event Baseline (${target.name})` });
        await writeJsonAtomic(baselineFile, baseline);
        await applyServerProfile(target.overlay ?? {}, files, {
          mode: 'merge',
          recordRollback: true,
          actor: 'event-scheduler',
          reason: `Event started: ${target.name}`,
        });
        state.activeEventId = target.id;
        state.activeEventName = target.name;
        state.activeSince = (now instanceof Date ? now : new Date(now)).toISOString();
        state.activeEndNotice = target.endNotice ?? '';
        if (target.startNotice) {
          try { broadcastNotice(target.startNotice); } catch { /* ignore */ }
        }
        changed = true;
        action = action === 'deactivated' ? 'switched' : 'activated';
      }

      if (changed) await saveState(state);
      return {
        action,
        activeEventId: state.activeEventId,
        activeEventName: state.activeEventName,
        activeSince: state.activeSince,
      };
    } finally {
      ticking = false;
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      void tick().catch(() => {});
    }, tickIntervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  return { listEvents, saveEvent, deleteEvent, tick, start, stop };
}
