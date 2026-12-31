function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  const diff = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + diff * t;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

const LOOPING_GROUPS = new Set([0, 1, 2, 28, 31, 47, 69, 75]);

function lerpFrameTime(t0, t1, alpha, dtSec, looping = true) {
  if (t1 >= t0) return lerp(t0, t1, alpha);
  if (!looping) return alpha < 0.5 ? t0 : t1;
  // Looping animation wrapped from near clip end back to ~0 between snapshots:
  // advance monotonically forward instead of interpolating backwards.
  const span = Math.max(1 / 60, dtSec);
  const preWrap = Math.max(0, span - t1);
  const offset = alpha * span;
  return offset < preWrap ? (t0 + offset) : Math.max(0, offset - preWrap);
}

/**
 * Adaptive jitter-buffered snapshot interpolator for remote players, NPCs,
 * projectiles, and world objects. Maintains a smooth server-tick playback head
 * with clock-slew PLL and bounded extrapolation.
 */
export class SnapshotInterpolationBuffer {
  constructor({
    tickRate = 60,
    snapshotRate = 30,
    maxSnapshots = 32,
    minDelayMs = 50,
    maxDelayMs = 135,
    maxExtrapolationMs = 100,
    snapThreshold = 250,
  } = {}) {
    this.tickRate = tickRate;
    this.tickMs = 1000 / tickRate;
    this.snapshotIntervalTicks = Math.max(1, Math.round(tickRate / snapshotRate));
    this.maxSnapshots = maxSnapshots;
    this.minDelayMs = minDelayMs;
    this.maxDelayMs = maxDelayMs;
    this.maxExtrapolationMs = maxExtrapolationMs;
    this.snapThreshold = snapThreshold;

    this.snapshots = []; // sorted ascending by serverTick
    this.byTick = new Map();
    this.latestTick = 0;
    this.lastArrivalMs = null;
    this.expectedIntervalMs = 1000 / snapshotRate;
    this.jitterMs = 0;
    this.renderTick = 0;
    this.lastSampleNowMs = null;
    this.initialized = false;
  }

  reset() {
    this.snapshots.length = 0;
    this.byTick.clear();
    this.latestTick = 0;
    this.lastArrivalMs = null;
    this.jitterMs = 0;
    this.renderTick = 0;
    this.lastSampleNowMs = null;
    this.initialized = false;
  }

  getBaseline(tick) {
    return this.byTick.get(tick) ?? null;
  }

  getLatestTick() {
    return this.latestTick;
  }

  getRenderTick() {
    return this.renderTick;
  }

  targetDelayTicks() {
    const baseMs = Math.max(this.minDelayMs, this.expectedIntervalMs * 2 + this.jitterMs * 2);
    return clamp(baseMs, this.minDelayMs, this.maxDelayMs) / this.tickMs;
  }

  push(snapshot, arrivalNowMs = Date.now()) {
    if (!snapshot || snapshot.missingBaseline || !Number.isInteger(snapshot.serverTick)) return false;
    const tick = snapshot.serverTick;
    if (this.byTick.has(tick)) return false;
    if (this.snapshots.length > 0 && tick < this.snapshots[0].serverTick) return false;

    if (this.lastArrivalMs !== null && tick > this.latestTick) {
      const elapsedMs = Math.max(0, arrivalNowMs - this.lastArrivalMs);
      const tickDiffMs = Math.max(this.tickMs, (tick - this.latestTick) * this.tickMs);
      const deviation = Math.abs(elapsedMs - tickDiffMs);
      this.jitterMs = this.jitterMs * 0.85 + Math.min(200, deviation) * 0.15;
      this.expectedIntervalMs = this.expectedIntervalMs * 0.9 + Math.min(200, tickDiffMs) * 0.1;
    }
    this.lastArrivalMs = arrivalNowMs;

    this.byTick.set(tick, snapshot);
    this.snapshots.push(snapshot);
    this.snapshots.sort((a, b) => a.serverTick - b.serverTick);
    this.latestTick = this.snapshots[this.snapshots.length - 1].serverTick;

    while (this.snapshots.length > this.maxSnapshots) {
      const removed = this.snapshots.shift();
      if (removed) this.byTick.delete(removed.serverTick);
    }

    if (!this.initialized) {
      this.initialized = true;
      this.renderTick = Math.max(0, this.latestTick - this.targetDelayTicks());
      this.lastSampleNowMs = arrivalNowMs;
    }
    return true;
  }

  advanceRenderClock(nowMs) {
    if (!this.initialized || !this.snapshots.length) return this.renderTick;
    if (this.lastSampleNowMs === null) {
      this.lastSampleNowMs = nowMs;
      return this.renderTick;
    }
    const dtMs = clamp(nowMs - this.lastSampleNowMs, 0, 200);
    this.lastSampleNowMs = nowMs;
    if (dtMs === 0) return this.renderTick;

    const idealTick = Math.max(0, this.latestTick - this.targetDelayTicks());
    const driftTicks = idealTick - this.renderTick;
    const maxRenderTick = this.latestTick + this.maxExtrapolationMs / this.tickMs;

    // Only snap forward if renderTick fell far behind a newer snapshot stream.
    // Never snap backwards when snapshots pause/stop (e.g. match end), which would
    // replay the tail snapshots (such as death explosions) in a 0.6s loop.
    if (driftTicks > this.tickRate * 0.6) {
      this.renderTick = idealTick;
      return this.renderTick;
    }

    // Subtle PLL slew rate [0.985 .. 1.015] to eliminate jitter buffer drift without jumps.
    const slew = clamp(1 + driftTicks * 0.008, 0.985, 1.015);
    this.renderTick = Math.min(maxRenderTick, this.renderTick + (dtMs / this.tickMs) * slew);
    return this.renderTick;
  }

  sample(nowMs) {
    if (!this.initialized || !this.snapshots.length) return null;
    const t = this.advanceRenderClock(nowMs);

    const first = this.snapshots[0];
    const last = this.snapshots[this.snapshots.length - 1];
    if (t <= first.serverTick) {
      return this.materializeSnapshot(first, first, 0, t);
    }
    if (t >= last.serverTick) {
      const extraMs = Math.min(this.maxExtrapolationMs, (t - last.serverTick) * this.tickMs);
      return this.extrapolateSnapshot(last, extraMs / 1000, t);
    }

    let s0 = first;
    let s1 = last;
    for (let i = 0; i < this.snapshots.length - 1; i++) {
      if (this.snapshots[i].serverTick <= t && t <= this.snapshots[i + 1].serverTick) {
        s0 = this.snapshots[i];
        s1 = this.snapshots[i + 1];
        break;
      }
    }
    const span = Math.max(1, s1.serverTick - s0.serverTick);
    const alpha = clamp((t - s0.serverTick) / span, 0, 1);
    return this.materializeSnapshot(s0, s1, alpha, t);
  }

  materializeSnapshot(s0, s1, alpha, renderTick) {
    const dtSec = Math.max(1, s1.serverTick - s0.serverTick) / this.tickRate;
    const s0Players = new Map(s0.players.map(p => [p.slot, p]));
    const players = s1.players.map(p1 => {
      const p0 = s0Players.get(p1.slot);
      if (!p0 || Math.hypot(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z) > this.snapThreshold) {
        return { ...p1 };
      }
      const sameAction = p0.group === p1.group && p0.actionSerial === p1.actionSerial;
      const discrete = (!sameAction && alpha < 0.5) ? p0 : p1;
      return {
        ...discrete,
        x: lerp(p0.x, p1.x, alpha),
        y: lerp(p0.y, p1.y, alpha),
        z: lerp(p0.z, p1.z, alpha),
        facing: lerpAngle(p0.facing, p1.facing, alpha),
        vx: lerp(p0.vx, p1.vx, alpha),
        vy: lerp(p0.vy, p1.vy, alpha),
        vz: lerp(p0.vz, p1.vz, alpha),
        frameTime: sameAction ? lerpFrameTime(p0.frameTime, p1.frameTime, alpha, dtSec, LOOPING_GROUPS.has(p1.group)) : discrete.frameTime,
      };
    });

    const s0Npcs = new Map(s0.npcs.map(n => [n.id, n]));
    const npcs = s1.npcs.map(n1 => {
      const n0 = s0Npcs.get(n1.id);
      if (!n0 || !n0.active || !n1.active || Math.hypot(n1.x - n0.x, n1.y - n0.y, n1.z - n0.z) > this.snapThreshold) {
        return { ...n1 };
      }
      const sameAction = n0.group === n1.group && n0.actionSerial === n1.actionSerial;
      const discrete = (!sameAction && alpha < 0.5) ? n0 : n1;
      return {
        ...discrete,
        x: lerp(n0.x, n1.x, alpha),
        y: lerp(n0.y, n1.y, alpha),
        z: lerp(n0.z, n1.z, alpha),
        facing: lerpAngle(n0.facing, n1.facing, alpha),
        frameTime: sameAction ? lerpFrameTime(n0.frameTime, n1.frameTime, alpha, dtSec, LOOPING_GROUPS.has(n1.group)) : discrete.frameTime,
      };
    });

    const s0Proj = new Map((s0.projectiles ?? []).map(pr => [`${pr.kind}:${pr.ownerSlot}:${pr.id}`, pr]));
    const projectiles = (s1.projectiles ?? []).map(pr1 => {
      const pr0 = s0Proj.get(`${pr1.kind}:${pr1.ownerSlot}:${pr1.id}`);
      if (!pr0 || pr0.stateCode !== pr1.stateCode) return { ...pr1 };
      return {
        ...pr1,
        x: lerp(pr0.x, pr1.x, alpha),
        y: lerp(pr0.y, pr1.y, alpha),
        z: lerp(pr0.z, pr1.z, alpha),
      };
    });

    let conveyor = s1.conveyor;
    if (s0.conveyor && s1.conveyor && s0.conveyor.direction === s1.conveyor.direction) {
      const df = Math.abs((s1.conveyor.frame ?? 0) - (s0.conveyor.frame ?? 0));
      const dsf = s0.conveyor.switchGroup === s1.conveyor.switchGroup
        ? Math.abs((s1.conveyor.switchFrame ?? 0) - (s0.conveyor.switchFrame ?? 0))
        : Infinity;
      conveyor = {
        ...s1.conveyor,
        frame: df < 8 ? lerp(s0.conveyor.frame ?? 0, s1.conveyor.frame ?? 0, alpha) : s1.conveyor.frame,
        switchFrame: dsf < 8 ? lerp(s0.conveyor.switchFrame ?? 0, s1.conveyor.switchFrame ?? 0, alpha) : s1.conveyor.switchFrame,
      };
    }

    let pushableCores = s1.pushableCores;
    if (Array.isArray(s1.pushableCores) && Array.isArray(s0.pushableCores)) {
      const s0Push = new Map(s0.pushableCores.map(c => [c.instanceIndex, c]));
      pushableCores = s1.pushableCores.map(c1 => {
        const c0 = s0Push.get(c1.instanceIndex);
        if (!c0 || Math.hypot(c1.x - c0.x, c1.y - c0.y, c1.z - c0.z) > this.snapThreshold) {
          return { ...c1 };
        }
        return {
          ...c1,
          x: lerp(c0.x, c1.x, alpha),
          y: lerp(c0.y, c1.y, alpha),
          z: lerp(c0.z, c1.z, alpha),
          dirX: lerp(c0.dirX ?? 0, c1.dirX ?? 0, alpha),
          dirZ: lerp(c0.dirZ ?? 0, c1.dirZ ?? 0, alpha),
          speed: lerp(c0.speed ?? 0, c1.speed ?? 0, alpha),
        };
      });
    }

    let dynamicMapFrames = s1.dynamicMapFrames;
    if (Array.isArray(s1.dynamicMapFrames) && Array.isArray(s0.dynamicMapFrames)) {
      const s0Dyn = new Map(s0.dynamicMapFrames.map(d => [d.slot, d]));
      dynamicMapFrames = s1.dynamicMapFrames.map(d1 => {
        const d0 = s0Dyn.get(d1.slot);
        const p0 = d0?.framePos ?? d0?.frame;
        const p1 = d1.framePos ?? d1.frame;
        if (p0 == null || p1 == null || Math.abs(p1 - p0) >= 8) {
          return { ...d1 };
        }
        const framePos = lerp(p0, p1, alpha);
        return { slot: d1.slot, frame: Math.floor(framePos), framePos };
      });
    }

    return {
      renderTick,
      serverTick: s1.serverTick,
      rule: s1.rule,
      phase: s1.phase,
      blockIndex: s1.blockIndex,
      matchRemainingMs: Math.round(lerp(s0.matchRemainingMs ?? 0, s1.matchRemainingMs ?? 0, alpha)),
      players,
      npcs,
      projectiles,
      conveyor,
      pushableCores,
      holodeckTiles: s1.holodeckTiles,
      dynamicMapFrames,
      extrapolated: false,
    };
  }

  extrapolateSnapshot(last, extraSec, renderTick) {
    const players = last.players.map(p => {
      if (p.dead || extraSec <= 0) return { ...p };
      return {
        ...p,
        x: p.x + (p.vx ?? 0) * extraSec,
        y: p.y + (p.vy ?? 0) * extraSec,
        z: p.z + (p.vz ?? 0) * extraSec,
        frameTime: p.frameTime + extraSec,
      };
    });
    const npcs = last.npcs.map(n => {
      if (!n.active || n.hp <= 0 || extraSec <= 0) return { ...n };
      return {
        ...n,
        frameTime: n.frameTime + extraSec,
      };
    });
    return {
      renderTick,
      serverTick: last.serverTick,
      rule: last.rule,
      phase: last.phase,
      blockIndex: last.blockIndex,
      matchRemainingMs: Math.max(0, (last.matchRemainingMs ?? 0) - Math.round(extraSec * 1000)),
      players,
      npcs,
      projectiles: (last.projectiles ?? []).map(p => ({ ...p })),
      conveyor: last.conveyor,
      pushableCores: last.pushableCores,
      holodeckTiles: last.holodeckTiles,
      dynamicMapFrames: last.dynamicMapFrames,
      extrapolated: true,
    };
  }
}
