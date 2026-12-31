import { ServerMatchRoom } from './match-room.mjs';
import { validateServerProfile } from './server-profile.mjs';
import { SECTOR_MAP_METADATA } from './sector-rates.mjs';

const SKILL_PRESETS = Object.freeze({
  novice: { run: false, attackPeriodTicks: 22, guardChance: 0.05, transformEnabled: true },
  average: { run: true, attackPeriodTicks: 12, guardChance: 0.25, transformEnabled: true },
  veteran: { run: true, attackPeriodTicks: 7, guardChance: 0.55, transformEnabled: true },
});

let activeCombatSim = false;

function buildSimPlayerStats(spec = {}, serverConfig, slotIndex = 0) {
  const level = Math.max(1, Math.min(125, Math.trunc(Number(spec.level ?? 10) || 10)));
  const botType = [1, 2, 3].includes(Number(spec.botType)) ? Number(spec.botType) : 1;
  const lvOffset = level - 1;
  const hp = Math.min(32000, Math.max(1, Math.trunc(spec.hp ?? (serverConfig.startingHp + lvOffset * serverConfig.levelUpHpGain))));
  const attMin = Math.min(32000, Math.max(1, Math.trunc(spec.attMin ?? (serverConfig.startingAttMin + lvOffset * serverConfig.levelUpAttMinGain))));
  const attMax = Math.min(32000, Math.max(attMin, Math.trunc(spec.attMax ?? (serverConfig.startingAttMax + lvOffset * serverConfig.levelUpAttMaxGain))));
  const attMinTrans = Math.min(32000, Math.max(1, Math.trunc(spec.attMinTrans ?? (serverConfig.startingAttMinTrans + lvOffset * serverConfig.levelUpAttMinTransGain))));
  const attMaxTrans = Math.min(32000, Math.max(attMinTrans, Math.trunc(spec.attMaxTrans ?? (serverConfig.startingAttMaxTrans + lvOffset * serverConfig.levelUpAttMaxTransGain))));
  return {
    name: typeof spec.name === 'string' && spec.name.trim() ? spec.name.trim().slice(0, 16) : `SimBot${slotIndex + 1}`,
    type: botType,
    level,
    hp,
    attMin,
    attMax,
    attMinTrans,
    attMaxTrans,
    speed: Math.max(100, Math.trunc(spec.speed ?? 1000)),
    transformSupport: true,
    transformGaugeCapacity: 1000,
    ...(spec.fieldGunId ? { equipment: [0, 0, 0], fieldGunId: Number(spec.fieldGunId) } : {}),
  };
}

function makeDefaultControls() {
  return {
    up: false,
    down: false,
    left: false,
    right: false,
    jump: false,
    jumpPressed: false,
    attack: false,
    attackPressed: false,
    guard: false,
    run: false,
    transform: false,
    transformPressed: false,
    packOrBaseG: false,
    baseB: false,
    mercD: false,
    emote: false,
    emoteGroup: 0,
  };
}

function chooseTargetForPlayer(room, r) {
  if (room.rule === 2) {
    const enemies = room.combat?.enemies ?? [];
    let best = null;
    let bestDist = Infinity;
    for (const e of enemies) {
      if (e.id >= 128 || e.dead || e.hp <= 0) continue;
      if (!e.active) continue;
      const d = Math.hypot((e.x ?? 0) - r.sim.x, (e.z ?? 0) - r.sim.z);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    if (best) return best;
    for (const e of enemies) {
      if (e.id >= 128 || e.dead || e.hp <= 0) continue;
      const d = Math.hypot((e.x ?? 0) - r.sim.x, (e.z ?? 0) - r.sim.z);
      if (d < bestDist) {
        bestDist = d;
        best = e;
      }
    }
    return best;
  }

  let best = null;
  let bestDist = Infinity;
  for (const other of room.players.values()) {
    if (other.slot === r.slot || other.dead || other.voidDefeat) continue;
    if (room.rule !== 0 && room.playerTeam(other.slot, other.position) === room.playerTeam(r.slot, r.position)) continue;
    const d = Math.hypot(other.sim.x - r.sim.x, other.sim.z - r.sim.z);
    if (d < bestDist) {
      bestDist = d;
      best = { x: other.sim.x, z: other.sim.z };
    }
  }
  return best;
}

export async function simulateHeadlessCombat(profileInput = {}, options = {}) {
  if (activeCombatSim) {
    const err = new Error('Another combat simulation is already running. Try again shortly.');
    err.code = 'SIM_BUSY';
    throw err;
  }
  activeCombatSim = true;
  let room = null;
  const wallStart = Date.now();
  try {
    const profile = validateServerProfile(profileInput, { mode: 'replace' });
    const rule = options.rule === undefined ? 2 : Number(options.rule);
    if (![0, 1, 2, 3].includes(rule)) {
      throw new RangeError('rule must be 0 (Battle), 1 (Team Battle), 2 (Sector), or 3 (Base)');
    }
    const mapWireId = options.mapWireId === undefined ? 0 : Number(options.mapWireId);
    if (rule === 2 && (!Number.isInteger(mapWireId) || !SECTOR_MAP_METADATA.has(mapWireId))) {
      throw new RangeError(`Unknown Sector map wireId: ${options.mapWireId}`);
    }
    const skillPreset = options.skillPreset === undefined ? 'average' : String(options.skillPreset);
    if (!Object.hasOwn(SKILL_PRESETS, skillPreset)) {
      throw new RangeError(`skillPreset must be one of: ${Object.keys(SKILL_PRESETS).join(', ')}`);
    }
    const maxSimSeconds = options.maxSimSeconds === undefined ? 60 : Number(options.maxSimSeconds);
    if (!Number.isFinite(maxSimSeconds) || maxSimSeconds < 5 || maxSimSeconds > 300) {
      throw new RangeError('maxSimSeconds must be between 5 and 300');
    }
    const seed = options.seed === undefined ? 42 : Math.trunc(Number(options.seed));

    const meta = rule === 2 ? SECTOR_MAP_METADATA.get(mapWireId) : null;
    const rawPlayers = Array.isArray(options.players) && options.players.length > 0
      ? options.players.slice(0, 4)
      : [{ botType: 1, level: meta?.requiredLevel ?? 10 }];
    if (rule !== 2 && rawPlayers.length < 2) {
      rawPlayers.push({ ...rawPlayers[0], name: 'SimOpponent' });
    }

    const playerChars = rawPlayers.map((spec, idx) => buildSimPlayerStats(spec, profile.serverConfig, idx));
    const slots = playerChars.map((c, idx) => ({
      slot: idx,
      host: idx === 0,
      name: c.name,
      type: c.type,
      level: c.level,
      position: idx % 2 === 0 ? 0x70 : 0x71,
    }));

    room = new ServerMatchRoom({
      roomNumber: 90000 + Math.abs(seed % 900),
      run: 1,
      rule,
      mapWireId,
      matchSeed: seed,
      playStartedAt: 0,
      timeLimitOverride: '',
      serverConfig: profile.serverConfig,
      sectorRates: profile.sectorRates,
      monsterOverrides: profile.monsterOverrides,
      slots,
      hostSlot: 0,
      getGameConnection: (slot) => (playerChars[slot] ? { character: playerChars[slot], finishSector: async () => {}, reportGameHitInfo: async () => {} } : null),
    });
    await room.init();

    const preset = SKILL_PRESETS[skillPreset];
    const maxTicks = Math.round(maxSimSeconds * 60);
    const enemyPrevHp = new Map();
    let enemiesTotal = 0;
    let bossId = null;
    let bossFirstActiveSec = null;
    let bossKillSec = null;
    for (const e of room.combat?.enemies ?? []) {
      if (e.id >= 128) continue;
      enemiesTotal++;
      enemyPrevHp.set(e.id, e.hp ?? e.maxHp ?? 0);
      if (e.isFinalBoss || e.isBoss) bossId = e.id;
    }

    const trackers = new Map();
    for (const r of room.players.values()) {
      trackers.set(r.slot, {
        prevHp: r.hp,
        damageDealt: 0,
        damageTaken: 0,
        deaths: 0,
        wasDead: false,
        transformTicks: 0,
      });
    }

    let simTick = 0;
    let pseudoRng = (seed >>> 0) || 42;
    const nextRand = () => {
      pseudoRng = (Math.imul(pseudoRng, 1664525) + 1013904223) >>> 0;
      return pseudoRng / 4294967296;
    };

    for (let t = 1; t <= maxTicks; t++) {
      simTick = t;
      if (t % 120 === 0) {
        await new Promise((resolve) => setImmediate(resolve));
      }
      const attackers = [];
      for (const r of room.players.values()) {
        if (r.dead || r.voidDefeat) continue;
        const controls = makeDefaultControls();
        const target = chooseTargetForPlayer(room, r);
        if (target) {
          const dx = (target.x ?? 0) - r.sim.x;
          const dz = (target.z ?? 0) - r.sim.z;
          const dist = Math.hypot(dx, dz);
          if (dist > 60) {
            if (dx > 20) controls.right = true;
            else if (dx < -20) controls.left = true;
            if (dz > 20) controls.up = true;
            else if (dz < -20) controls.down = true;
            controls.run = preset.run;
          } else {
            const shouldAttack = (t + r.slot * 3) % preset.attackPeriodTicks === 0;
            if (shouldAttack) {
              controls.attack = true;
              controls.attackPressed = true;
              attackers.push(r.slot);
            } else if (nextRand() < preset.guardChance) {
              controls.guard = true;
            }
          }
        }
        if (preset.transformEnabled && !r.transformed && r.maxTransformGauge > 0 && r.transformGauge >= r.maxTransformGauge) {
          controls.transform = true;
          controls.transformPressed = true;
        }
        room.enqueueInputBatch(r.slot, { commands: [{ tick: t, controls }] });
      }

      room.stepTick(t * (1000 / 60));

      // Attribute enemy HP drops
      let tickEnemyDmg = 0;
      for (const e of room.combat?.enemies ?? []) {
        if (e.id >= 128) continue;
        const prev = enemyPrevHp.get(e.id) ?? 0;
        const cur = Math.max(0, e.hp ?? 0);
        if (cur < prev) tickEnemyDmg += prev - cur;
        enemyPrevHp.set(e.id, cur);
        if (e.id === bossId) {
          if (bossFirstActiveSec === null && e.active) bossFirstActiveSec = room.elapsedSec;
          if (bossKillSec === null && (e.dead || cur <= 0)) bossKillSec = room.elapsedSec;
        }
      }
      if (tickEnemyDmg > 0 && room.players.size > 0) {
        const recipients = attackers.length ? attackers : [0];
        const share = tickEnemyDmg / recipients.length;
        for (const s of recipients) {
          const tr = trackers.get(s);
          if (tr) tr.damageDealt += share;
        }
      }

      for (const r of room.players.values()) {
        const tr = trackers.get(r.slot);
        if (!tr) continue;
        if (r.hp < tr.prevHp) tr.damageTaken += tr.prevHp - r.hp;
        tr.prevHp = r.hp;
        const isDead = Boolean(r.dead || r.voidDefeat);
        if (isDead && !tr.wasDead) tr.deaths++;
        tr.wasDead = isDead;
        if (r.transformed) tr.transformTicks++;
      }

      if (room.settledEnded || room.ended) break;
    }

    const simulatedSeconds = Number(Math.max(0.01, room.elapsedSec).toFixed(2));
    let enemiesKilled = 0;
    for (const e of room.combat?.enemies ?? []) {
      if (e.id < 128 && (e.dead || (e.hp ?? 0) <= 0)) enemiesKilled++;
    }

    const playersOut = [];
    for (const r of room.players.values()) {
      const tr = trackers.get(r.slot);
      const maxHp = Math.max(1, r.maxHp ?? playerChars[r.slot]?.hp ?? 1000);
      playersOut.push({
        slot: r.slot,
        name: playerChars[r.slot]?.name ?? `SimBot${r.slot + 1}`,
        botType: playerChars[r.slot]?.type ?? 1,
        level: playerChars[r.slot]?.level ?? 1,
        deaths: tr?.deaths ?? 0,
        damageDealt: Math.round(tr?.damageDealt ?? 0),
        damageTaken: Math.round(tr?.damageTaken ?? 0),
        dps: Number(((tr?.damageDealt ?? 0) / simulatedSeconds).toFixed(1)),
        incomingDps: Number(((tr?.damageTaken ?? 0) / simulatedSeconds).toFixed(1)),
        transformUptimePct: Number((((tr?.transformTicks ?? 0) / Math.max(1, simTick)) * 100).toFixed(1)),
        remainingHpPct: Number(((Math.max(0, r.hp ?? 0) / maxHp) * 100).toFixed(1)),
      });
    }

    const outcome = room.settledEnded
      ? (room.timedOut ? 'timeout' : (room.settledOutcome ?? 'ended'))
      : 'time-limit-reached';

    const warnings = [];
    if (playersOut.some((p) => p.deaths > 0) && simulatedSeconds < 20) {
      warnings.push('Player died in under 20 seconds — enemy damage or HP may be too aggressive for this level.');
    }
    if (outcome === 'time-limit-reached' && rule === 2 && enemiesKilled === 0) {
      warnings.push('No Sector enemies were killed during the simulation window (bot may not have reached wave spawn).');
    }

    return {
      schemaVersion: profile.schemaVersion,
      profileName: profile.name,
      mapWireId,
      mapName: meta?.name ?? `Map ${mapWireId}`,
      rule,
      skillPreset,
      seed,
      outcome,
      simulatedSeconds,
      wallTimeMs: Date.now() - wallStart,
      enemiesTotal,
      enemiesKilled,
      bossTimeToKillSec: (bossKillSec !== null && bossFirstActiveSec !== null)
        ? Number((bossKillSec - bossFirstActiveSec).toFixed(2))
        : null,
      players: playersOut,
      warnings,
    };
  } finally {
    room?.stop();
    activeCombatSim = false;
  }
}
