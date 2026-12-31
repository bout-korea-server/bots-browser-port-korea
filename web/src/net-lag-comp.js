function lerp(a, b, t) {
  return a + (b - a) * t;
}

function lerpAngle(a, b, t) {
  const diff = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  return a + diff * t;
}

/**
 * 64-tick (~1.067s at 60Hz) server-side hitbox history ring buffer for
 * lag-compensated melee & projectile contact checks up to a bounded rewind window.
 */
export class LagCompensator {
  constructor({ maxHistory = 64, maxRewindTicks = 18 } = {}) {
    this.maxHistory = maxHistory;
    this.maxRewindTicks = maxRewindTicks;
    this.frames = [];
    this.byTick = new Map();
  }

  reset() {
    this.frames.length = 0;
    this.byTick.clear();
  }

  record(serverTick, players = [], enemies = []) {
    const pMap = new Map();
    for (const p of players) {
      if (!p) continue;
      pMap.set(p.slot, {
        slot: p.slot,
        x: p.x,
        y: p.y,
        z: p.z,
        facing: p.facing,
        group: p.group,
        frameTime: p.frameTime,
        transformed: Boolean(p.transformed),
        alternateModel: Boolean(p.alternateModel),
        guarding: p.group === 28 || p.group === 31,
        dead: Boolean(p.dead),
        deaths: p.deaths ?? 0,
      });
    }
    const eMap = new Map();
    for (const e of enemies) {
      if (!e || !e.active) continue;
      eMap.set(e.id, {
        id: e.id,
        x: e.x,
        y: e.y,
        z: e.z,
        facing: e.facing,
        group: e.group,
        frameTime: e.frameTime,
        guarding: e.group === 28,
        active: Boolean(e.active),
        hp: e.hp,
        reborn: e.reborn ?? 0,
        respawnCount: e.respawnCount ?? 0,
        monster: e.monster ?? null,
        image: e.image ?? null,
      });
    }
    const entry = { serverTick, players: pMap, enemies: eMap };
    if (this.byTick.has(serverTick)) {
      const idx = this.frames.findIndex(f => f.serverTick === serverTick);
      if (idx !== -1) this.frames[idx] = entry;
    } else {
      this.frames.push(entry);
    }
    this.byTick.set(serverTick, entry);
    while (this.frames.length > this.maxHistory) {
      const old = this.frames.shift();
      if (old) this.byTick.delete(old.serverTick);
    }
  }

  resolveRewindTick(requestedRenderTick, currentServerTick, maxRewindTicks = this.maxRewindTicks) {
    if (!Number.isFinite(requestedRenderTick) || requestedRenderTick <= 0) return currentServerTick;
    const minAllowed = Math.max(0, currentServerTick - maxRewindTicks);
    return Math.max(minAllowed, Math.min(currentServerTick, requestedRenderTick));
  }

  samplePoseAt(kind, id, targetTick) {
    if (!this.frames.length) return null;
    const t0 = Math.floor(targetTick);
    const t1 = Math.ceil(targetTick);
    const alpha = targetTick - t0;
    const f0 = this.byTick.get(t0) ?? this.findNearestFrame(targetTick);
    const f1 = this.byTick.get(t1) ?? f0;
    if (!f0) return null;
    const map0 = kind === 'player' ? f0.players : f0.enemies;
    const map1 = kind === 'player' ? f1.players : f1.enemies;
    const a = map0.get(id);
    const b = map1.get(id);
    if (!a && !b) return null;
    if (!a) return { ...b };
    if (!b || f0 === f1 || alpha <= 0) return { ...a };
    if (
      a.transformed !== b.transformed ||
      a.alternateModel !== b.alternateModel ||
      a.dead !== b.dead ||
      a.deaths !== b.deaths ||
      a.reborn !== b.reborn ||
      a.respawnCount !== b.respawnCount ||
      a.monster !== b.monster ||
      a.image !== b.image
    ) {
      return alpha < 0.5 ? { ...a } : { ...b };
    }
    const sameGroup = a.group === b.group;
    const chosen = alpha < 0.5 ? a : b;
    return {
      ...b,
      x: lerp(a.x, b.x, alpha),
      y: lerp(a.y, b.y, alpha),
      z: lerp(a.z, b.z, alpha),
      facing: lerpAngle(a.facing, b.facing, alpha),
      group: sameGroup ? b.group : chosen.group,
      frameTime: sameGroup ? lerp(a.frameTime, b.frameTime, alpha) : chosen.frameTime,
      guarding: Boolean(a.guarding || b.guarding),
    };
  }

  findNearestFrame(targetTick) {
    let best = null;
    let bestDiff = Infinity;
    for (const f of this.frames) {
      const d = Math.abs(f.serverTick - targetTick);
      if (d < bestDiff) {
        bestDiff = d;
        best = f;
      }
    }
    return best;
  }

  /**
   * Temporarily rewinds target player/enemy poses to `rewindTick` for swept
   * hitbox evaluation, then always restores authoritative live poses.
   */
  withRewoundEntities(rewindTick, targets = [], fn) {
    const saved = [];
    for (const item of targets) {
      const { kind, id, actor, runtime } = item;
      if (!actor) continue;
      const pose = this.samplePoseAt(kind, id, rewindTick);
      if (!pose) continue;
      if (kind === 'player') {
        if (pose.dead) continue;
        if (runtime && (runtime.deaths ?? 0) !== (pose.deaths ?? 0)) continue;
        const rewoundModel = item.resolveModel ? item.resolveModel(pose) : item.model;
        if (rewoundModel?.motion?.groups && !rewoundModel.motion.groups[pose.group]) continue;
        const entry = {
          actor,
          runtime: runtime ?? null,
          x: actor.x,
          y: actor.y,
          z: actor.z,
          facing: actor.facing,
          group: actor.group,
          frameTime: actor.frameTime,
          guardingAtRewind: pose.guarding,
        };
        if (runtime) {
          entry.transformed = runtime.transformed;
          entry.alternateModel = runtime.alternateModel;
          entry.activeTransformedModel = runtime.activeTransformedModel;
          runtime.transformed = Boolean(pose.transformed);
          runtime.alternateModel = Boolean(pose.alternateModel);
          if (pose.transformed && rewoundModel) runtime.activeTransformedModel = rewoundModel;
        }
        saved.push(entry);
      } else {
        if (
          (actor.reborn ?? 0) !== (pose.reborn ?? 0) ||
          (actor.respawnCount ?? 0) !== (pose.respawnCount ?? 0) ||
          (pose.monster !== undefined && pose.monster !== null && actor.monster !== pose.monster) ||
          (pose.image !== undefined && pose.image !== null && actor.image !== pose.image)
        ) {
          continue;
        }
        const enemyModel = item.model ?? actor.model;
        if (enemyModel?.motion?.groups && !enemyModel.motion.groups[pose.group]) continue;
        saved.push({
          actor,
          runtime: null,
          x: actor.x,
          y: actor.y,
          z: actor.z,
          facing: actor.facing,
          group: actor.group,
          frameTime: actor.frameTime,
          guardingAtRewind: pose.guarding,
        });
      }
      actor.x = pose.x;
      actor.y = pose.y;
      actor.z = pose.z;
      actor.facing = pose.facing;
      actor.group = pose.group;
      actor.frameTime = pose.frameTime;
    }
    try {
      return fn(saved);
    } finally {
      for (const s of saved) {
        s.actor.x = s.x;
        s.actor.y = s.y;
        s.actor.z = s.z;
        s.actor.facing = s.facing;
        s.actor.group = s.group;
        s.actor.frameTime = s.frameTime;
        if (s.runtime) {
          s.runtime.transformed = s.transformed;
          s.runtime.alternateModel = s.alternateModel;
          s.runtime.activeTransformedModel = s.activeTransformedModel;
        }
      }
    }
  }
}
