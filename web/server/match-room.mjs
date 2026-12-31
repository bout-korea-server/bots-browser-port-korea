import {enforceForwardLock,freezeVoidActor} from '../src/sector-forward-lock.js';
import {
  SETTINGS,
  SECTOR_VOID_Y,
  SectorSimulation,
  authoredStepScale,
  containsVolume,
  matchPlayerStart,
  nativeFluContact,
  nativePlayerHeightStep,
  nativeRingOfFighterRopeHazard,
} from '../src/sector-simulation.js';
import {
  AIR_HIT_GROUPS,
  DIRECTION_ANGLES,
  DIRECTIONS,
  HIT_IMMUNITY_OFFSETS,
  IMPACT_REACTION,
  PLAYER_RECOIL,
  SectorCombat,
  clipFrame,
  computePlayerNpcStrike,
  computePlayerPvpStrike,
  nativeDamage,
  nativeFacingDirection,
  nativeGuardDamage,
  nativeSectorTransformHitGain,
  nativeTransformRecharge,
  projectileSweepsBody,
  sweptAttackHit,
  worldReference,
} from '../src/sector-combat.js';
import { SectorDropField, advanceSectorDrop } from '../src/sector-drops.js';
import {
  SECTOR_RATE_DEFAULTS,
  BATTLE_DROP_TYPES,
  BASE_DROP_TYPES,
  pickWeightedArenaDropType,
} from './sector-rates.mjs';
import { resolveEnemyOverrideMultipliers, resolveEnemySwap } from './monster-overrides.mjs';
import { resolveClassOverride } from './class-overrides.mjs';
import { nativeSectorAttackBase, nativeSectorLevelDamageScales } from '../src/sector-form-combat.js';
import {
  ACTIVE_SKILL_GROUPS,
  nativeActiveSkillCooldownMs,
  nativeActiveSkillDamage,
  nativeActiveSkillFlags,
  nativeHpPackHeal,
  nativeRevivalPackReady,
} from '../src/sector-active-skill.js';
import { FIELD_GUN_ACTION, FIELD_GUN_MUZZLE, SectorFieldGun, nativeFieldGunBlocked, nativePlayerFieldGunBlocked } from '../src/sector-field-gun.js';
import {
  nativeEnemyBulletDefinition,
  nativeEnemyBulletPosition,
  nativeEnemyBulletTerrainHit,
} from '../src/sector-enemy-ranged.js';
import { nativeEnemyBlocksPlayerStrike, nativeEnemyTargetEligible } from '../src/sector-enemy-combo.js';
import { nativeEnemyGuardCounterRoll } from '../src/sector-enemy-defense.js';
import { nativeGuardPacketDamage } from '../src/sector-guard.js';
import { nativeEnemyDeferredRecoveryRequested, nativeEnemyRecentAttackerCount } from '../src/sector-enemy-recovery.js';
import { nativeEnemyFinisher40UsesFlinch } from '../src/sector-enemy-finishers.js';
import { nativeEnemyStaggerCount } from '../src/sector-enemy-retaliation.js';
import { nativePlayerRecentNpcHitCount } from '../src/sector-recovery.js';
import { nativeTransformGaugeTick } from '../src/sector-transformation.js';
import { SectorTransformPreview } from '../src/sector-transform-preview.js';
import { nativePlayerBulletRecoilSuppressed, nativePlayerHitReactionGroup } from '../src/sector-net.js';
import { canStartSectorEmote } from '../src/sector-emotes.js';
import { baseHpMaxMultiplier, nativeBaseMapRespawnFields, nativeSectorMatchTimerFields } from '../src/sector-clock.js';
import { createNativeCrtRng, nativeRandMod } from '../src/native-rng.js';
import { LagCompensator } from '../src/net-lag-comp.js';
import {
  encodeCombatEvents,
  encodeWorldSnapshot,
} from '../src/net-protocol.js';
import {
  loadHeadlessBaseMercenaries,
  loadHeadlessMercenaries,
  createHeadlessWorld,
  getSharedCombatGlobals,
  loadMapBundle,
  loadPlayerCombatBundle,
} from './match-assets.mjs';
import { SERVER_CONFIG_DEFAULTS } from './server-config.mjs';

const FIXED_DT = SETTINGS.simulationStep; // 60 Hz (1/60 s), matching client SIM_STEP
const SNAPSHOT_EVERY_TICKS = 2; // 30 Hz
// Must stay strictly below client SnapshotInterpolationBuffer maxSnapshots (32)
// so a stalled or post-defeat peer never gets deltas against an evicted baseline.
const SNAPSHOT_HISTORY_LIMIT = 24;
const WEAPON_REF_TYPES = { 1: [1, 2], 2: [1], 3: [2], 4: [3, 4], 5: [3], 6: [4] };

const RECOIL_PARAMS = { 17: '25', 18: '25', 19: '27', 26: '26', 41: '26' };
const RECOIL_SIDE_PARAMS = { 17: '26', 18: '26', 19: '28', 26: '27', 41: '27' };

// 0x594080: float32 level-difference hit-score factor (targetLevel - attackerLevel).
export function nativeHitScoreLevelFactor(attackerLevel, targetLevel) {
  const diff = Math.trunc(targetLevel || 0) - Math.trunc(attackerLevel || 0);
  if (diff >= 5) return Math.fround(0.5);
  if (diff === 4) return Math.fround(0.48);
  if (diff === 3) return Math.fround(0.46);
  if (diff === 2) return Math.fround(0.44);
  if (diff >= -1) return Math.fround(0.42);
  if (diff === -2) return Math.fround(0.4);
  if (diff === -3) return Math.fround(0.38);
  if (diff === -4) return Math.fround(0.36);
  return Math.fround(0.34);
}

// 0x594080 / 0x5df370 / 0x569140 / 0x585dc0: float32 (damage / 15.0f) * levelFactor * typeMult.
export function nativeHitScoreDelta(damage, levelFactor = 1.0, typeMult = 1.0) {
  if (!Number.isFinite(damage) || damage <= 0) return 0;
  return Math.fround(Math.fround(Math.fround(Math.fround(damage) / 15) * Math.fround(levelFactor)) * Math.fround(typeMult));
}

function recoilLandingGroup(group) {
  return 20;
}

function segmentCylinderHit(prev, next, cx, cy, cz, radius, halfHeight) {
  const dx = next[0] - prev[0];
  const dz = next[2] - prev[2];
  const segLenSq = dx * dx + dz * dz;
  let t = 1;
  if (segLenSq > 1e-6) {
    t = Math.max(0, Math.min(1, ((cx - prev[0]) * dx + (cz - prev[2]) * dz) / segLenSq));
  }
  const nearX = prev[0] + dx * t;
  const nearZ = prev[2] + dz * t;
  if (Math.hypot(nearX - cx, nearZ - cz) > radius) return false;
  const minY = Math.min(prev[1], next[1]);
  const maxY = Math.max(prev[1], next[1]);
  return maxY >= cy - halfHeight && minY <= cy + halfHeight;
}

function defaultControls() {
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

function repeatHeldControls(prev) {
  if (!prev) return defaultControls();
  return {
    ...prev,
    jumpPressed: false,
    attackPressed: false,
    transformPressed: false,
    packOrBaseG: false,
    baseB: false,
    mercD: false,
    emote: false,
    emoteGroup: 0,
  };
}

function getActionLabelCode(actionHint) {
  if (!actionHint) return 0;
  return actionHint;
}

/**
 * Authoritative 60 Hz server simulation for a single match room (1–8 players:
 * PvP rule 0/1, Sector rule 2, or Base rule 3).
 */
export class ServerMatchRoom {
  constructor({
    roomNumber,
    run,
    rule,
    mapWireId,
    matchSeed = 1,
    playStartedAt = 0,
    timeLimitOverride = process.env.BOTS_SECTOR_TIME_LIMIT_SECONDS,
    serverConfig = null,
    sectorRates = null,
    monsterOverrides = null,
    classOverrides = null,
    moduleHost = null,
    slots = [],
    hostSlot = 0,
    getGameConnection = () => null,
    getSlotDebugCheats = () => null,
    onSendSnapshot = () => {},
    onSendEvents = () => {},
    onRoomEnded = () => {},
    onStopped = () => {},
  }) {
    this.roomNumber = roomNumber;
    this.run = run;
    this.rule = rule;
    this.mapWireId = mapWireId;
    this.matchSeed = matchSeed;
    this.playStartedAt = playStartedAt;
    this.hostSlot = hostSlot;
    this.rawSlots = slots;
    this.getGameConnection = getGameConnection;
    this.getSlotDebugCheats = getSlotDebugCheats;
    this.onSendSnapshot = onSendSnapshot;
    this.onSendEvents = onSendEvents;
    this.onRoomEnded = onRoomEnded;
    this.onStopped = onStopped;

    this.ready = false;
    this.ended = false;
    this.phase = 'loading';
    this.tick = 0;
    this.elapsedSec = 0;
    this.timeLimitOverride = timeLimitOverride;
    this.serverConfig = { ...SERVER_CONFIG_DEFAULTS, ...(serverConfig ?? {}) };
    this.sectorRates = { ...SECTOR_RATE_DEFAULTS, ...(sectorRates ?? {}) };
    this.monsterOverrides = monsterOverrides ?? { byMap: {}, byEnemy: {} };
    this.classOverrides = classOverrides ?? {};
    this.moduleHost = moduleHost ?? null;
    this.arenaDropTimerSec = 0;
    this.arenaDropSeq = 0;
    this.arenaDropKind = 1;
    this.matchRemainingMs = 0;
    // Original PvP Individual (0) & Team (1) use CBattlePlay elimination rules (no respawn, no kill limit).
    this.pvpKillLimit = 0;

    this.bundle = null;
    this.globals = null;
    this.world = null;
    this.combat = null;
    this.dropField = null;
    this.rng = createNativeCrtRng(this.matchSeed >>> 0);
    this.lagComp = new LagCompensator({ maxHistory: 64, maxRewindTicks: 18 });

    this.players = new Map(); // slot -> SlotRuntime
    this.snapshotHistory = new Map(); // serverTick -> snapshot
    this.pendingEvents = [];
    this.fieldGunProjectiles = [];
    this.nextProjectileId = 1;
    this.loopTimer = null;
    this.lastHrNs = 0n;
    this.accumSec = 0;
    this.sectorDeathStartedAt = null;
    this.recoveryEpoch = 0;
    this.settledEnded = false;
    this.settledOutcome = null;
    this.endedAtSec = null;
    this.timedOut = false;
  }

  async init() {
    this.globals = await getSharedCombatGlobals();
    this.bundle = await loadMapBundle(this.rule, this.mapWireId);
    this.world = createHeadlessWorld(this.bundle);
    const configuredLimit = this.timeLimitOverride == null || String(this.timeLimitOverride).trim() === ''
      ? null : Number(this.timeLimitOverride);
    const defaultLimit = this.rule === 2
      ? (this.serverConfig.sectorTimeLimitSeconds >= 0
          ? this.serverConfig.sectorTimeLimitSeconds
          : (nativeSectorMatchTimerFields(this.bundle.mapRecord)?.durationSeconds ?? 450))
      : this.rule === 3
        ? (this.serverConfig.baseTimeLimitSeconds ?? 450)
        : (this.serverConfig.pvpTimeLimitSeconds ?? 300);
    this.matchLimitMs = 1000 * (Number.isInteger(configuredLimit) && configuredLimit >= 0 ? configuredLimit : defaultLimit);
    this.matchRemainingMs = this.matchLimitMs;

    const peerList = [...this.rawSlots].sort((a, b) => a.slot - b.slot);

    const slotRuntimes = [];
    for (const raw of peerList) {
      const conn = this.getGameConnection(raw.slot);
      const character = conn?.character ? { ...conn.character } : {
        name: raw.name ?? `Player${raw.slot}`,
        type: raw.type ?? 1,
        level: raw.level ?? 1,
        hp: raw.hp ?? 1000,
        speed: raw.speed ?? 1000,
        equipment: raw.equipment ?? Array(19).fill(0),
        attackMin: 40,
        attackMax: 60,
        defense: 10,
        guardReduction: raw.guardReduction ?? 0,
        criticalChance: 50,
        hpPack: 0,
        hpPackCount: 0,
        revivalPack: 0,
        revivalPackCount: 0,
      };
      const playerBundle = await loadPlayerCombatBundle(character, raw);
      const c = playerBundle.character;
      const teamIdx = peerList.filter(p => p.slot < raw.slot && ((p.position ?? 0) & 1) === ((raw.position ?? 0) & 1)).length;
      const start = matchPlayerStart(this.bundle.sectorData, {
        rule: this.rule,
        slot: raw.slot,
        position: raw.position ?? 0,
        seed: this.matchSeed,
        teamIndex: teamIdx,
        world: this.world,
      });
      const normalMotion = playerBundle.normalModel.motion;
      const classOv = resolveClassOverride(this.classOverrides, c.type);
      const speedScale = (this.serverConfig.playerMoveSpeedMultiplier ?? 1) * (classOv?.speedMultiplier ?? 1);
      const baseSpeed = c.speed > 0 ? c.speed : 1000;
      const sim = new SectorSimulation(this.world, {
        spawn: start.position,
        spawnFacing: start.facing,
        useAuthoredSpawnHeight: this.rule === 2,
        speed: Math.max(100, Math.round(baseSpeed * speedScale)),
        radius: normalMotion.radius / 2 + 5,
        walkPerTick: normalMotion.nativeParameters['34'] ?? 10.4,
        runPerTick: normalMotion.nativeParameters['38'] ?? 14.133333,
        motion: normalMotion,
      });
      sim.counterGuardAbility = c.counterGuardAbility ?? 0;
      sim.guardTurnAbility = c.guardTurnAbility ?? 0;
      sim.runStopAbility = c.runStopAbility ?? 0;
      sim.wingRunAbility = c.wingRunAbility ?? 0;
      sim.activeSkillFlags = nativeActiveSkillFlags(c.activeSkill ?? 0);
      sim.skillCooldown.durationMs = nativeActiveSkillCooldownMs(c.activeSkill ?? 0);

      const maxHp = Math.max(1, c.hp > 0 ? c.hp : 1000);
      const maxTransformGauge = c.transformSupport ? (c.transformGaugeCapacity ?? 0) : 0;
      const fieldGun = playerBundle.fieldGun ? new SectorFieldGun(playerBundle.fieldGun) : null;
      sim.fieldGun = fieldGun;
      const runtime = {
        slot: raw.slot,
        position: raw.position ?? 0,
        name: c.name ?? raw.name,
        level: c.level ?? raw.level ?? 1,
        type: c.type ?? raw.type ?? 1,
        character: c,
        normalModel: playerBundle.normalModel,
        transformedModel: playerBundle.transformedModel,
        transformedModels: playerBundle.transformedModels,
        normalMovement: {
          motion: normalMotion,
          radius: normalMotion.radius / 2 + 5,
          walkPerTick: normalMotion.nativeParameters['34'] ?? 10.4,
          runPerTick: normalMotion.nativeParameters['38'] ?? 14.133333,
        },
        sim,
        fieldGun,
        hp: maxHp,
        maxHp,
        baseMaxHp: maxHp,
        transformGauge: 0,
        maxTransformGauge,
        transformed: false,
        alternateModel: false,
        activeTransformedModel: playerBundle.transformedModel,
        specialMode: false,
        transformPending: false,
        transformClockSec: 0,
        transformCtrl: null,
        playerReaction: null,
        recoveryAction30Completions: 0,
        deferredRecoveryAction: null,
        playerProtectionUntil: 0,
        guardEffectUntil: 0,
        guardTurnAt: 0,
        dead: false,
        deathClipComplete: false,
        confirmedDown: false,
        voidDefeat: false,
        defeatHandled: false,
        deaths: 0,
        kills: 0,
        hitScore: 0,
        bossHitScore: 0,
        mercHitScore: 0,
        baseHitScore: 0,
        hitCredit: 0,
        lastAttackerSlot: 0xffff,
        lastDeathReason: 0,
        pvpRespawnAt: null,
        pvpRespawnDuration: 0,
        pvpLightHits: new Map(), // targetSlot -> { count, expiresAt }
        hitCounts: new Map(),
        recentNpcHits: new Map(),
        damageScales: this.rule === 2
          ? nativeSectorLevelDamageScales(c.level ?? raw.level ?? 1, this.bundle.mapRecord?.level ?? 1)
          : { outgoing: 1, incoming: 1 },
        inputQueue: new Map(), // clientTick -> { controls, renderTick }
        inputBatchesThisTick: 0,
        inputCredit: 8,
        lastInputTick: 0,
        lastAckTick: 0,
        idleStarveTicks: 0,
        lastBaselineTick: 0,
        snapshotSentAtMs: new Map(),
        measuredRttMs: 0,
        forceFullSnapshot: true,
        renderTick: 0,
        lastControls: defaultControls(),
        playerHits: new Set(),
        lastActionId: sim.actionId,
        lastActionHint: 0,
        prevJumpGroup: 4,
        prevAttackPressed: false,
        disconnected: false,
        lastSentAt: 0,
        debugCheats: {
          infiniteHp: Boolean(this.getSlotDebugCheats?.(raw.slot)?.infiniteHp),
          oneHitKill: Boolean(this.getSlotDebugCheats?.(raw.slot)?.oneHitKill),
        },
      };
      runtime.transformCtrl = this.createSlotTransformController(runtime);
      this.players.set(raw.slot, runtime);
      slotRuntimes.push(runtime);
    }

    const slot0 = slotRuntimes[0];
    if (!slot0) throw new Error(`Cannot initialize ServerMatchRoom ${this.roomNumber} with zero players`);

    this.dropField = new SectorDropField({ radius: slot0.normalModel.motion.radius });

    const models = new Map(this.bundle.monsterModels);
    const mercenaries = this.rule === 2 ? await loadHeadlessMercenaries(this.globals.mercenaryAssets, slotRuntimes, models) : [];
    const baseMercenaries = this.rule === 3
      ? await loadHeadlessBaseMercenaries(this.globals.mercenaryAssets, this.bundle.sectorData, this.world, slotRuntimes, models)
      : [];
    this.combat = new SectorCombat(
      this.bundle.sectorData,
      this.world,
      slot0.sim,
      slot0.character,
      slot0.normalModel,
      models,
      {
        authorityMode: 'server',
        random: this.rng,
        serverPlayersProvider: () => this.getCombatPlayersList(),
        onServerEnemyPlayerHit: (pl, enemy, special) => this.handleEnemyPlayerHit(pl, enemy, special),
        onServerBulletPlayerHit: (pl, shot) => this.handleBulletPlayerHit(pl, shot),
        onServerNpcDefeated: (enemy, opts) => this.handleNpcDefeat(enemy, opts),
        onServerNpcDamage: (info) => this.handleServerNpcDamage(info),
        onServerBaseTeamHpScale: (team, mult) => this.applyBaseTeamHpScale(team, mult),
        transformGaugeContract: this.globals.labelContract.mainHud.transformGauge,
        transformedModel: slot0.transformedModel,
        transformedModels: slot0.transformedModels,
        transformationRules: this.globals.transformRules,
        transformPreview: false,
        damageScales: slot0.damageScales,
        rule: this.rule,
        matchSeed: this.matchSeed,
        localPlayerSlot: slot0.slot,
        localPlayerPosition: slot0.position ?? 0,
        hostSlot: this.hostSlot,
        fieldGun: null,
        fieldGunBullets: this.globals.fieldGunAssets?.bullets,
        bulletEffects: this.globals.bulletEffectAssets,
        remotePlayers: [],
        mercenary: mercenaries.find(spawn => spawn.id === 128 + slot0.slot),
        remoteMercenaries: mercenaries.filter(spawn => spawn.id !== 128 + slot0.slot),
        baseMercenaries,
        mapRecord: this.bundle.mapRecord,
      }
    );
    this.combat.progression = true;
    this.combat.multiplayerEnabled = true;
    if (this.rule === 2) {
      const defTemplates = new Map();
      for (const e of this.combat.enemies ?? []) {
        if (e.id < 128 && e.definition?.id !== undefined && !defTemplates.has(e.definition.id)) {
          defTemplates.set(e.definition.id, { definition: e.definition, name: e.name, maxHp: e.maxHp, model: e.model });
        }
      }
      for (const enemy of this.combat.enemies ?? []) {
        if (enemy.id < 128 && !enemy.isBaseObjective && enemy.maxHp > 0) {
          const swapId = resolveEnemySwap(this.monsterOverrides, this.mapWireId, enemy.definition?.id);
          if (swapId !== null && defTemplates.has(swapId)) {
            const tpl = defTemplates.get(swapId);
            enemy.definition = tpl.definition;
            enemy.name = tpl.name;
            enemy.maxHp = tpl.maxHp;
            enemy.hp = tpl.maxHp;
            if (tpl.model) enemy.model = tpl.model;
            enemy._swappedToDefId = swapId;
          }
          const { hpMultiplier, damageMultiplier, speedMultiplier, maxHpOverride } = resolveEnemyOverrideMultipliers(
            this.monsterOverrides,
            this.serverConfig,
            this.mapWireId,
            enemy.definition?.id,
          );
          if (maxHpOverride !== null) {
            enemy.maxHp = maxHpOverride;
            enemy.hp = maxHpOverride;
          } else if (hpMultiplier !== 1) {
            enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * hpMultiplier));
            enemy.hp = enemy.maxHp;
          }
          enemy._damageMultiplier = damageMultiplier;
          enemy._speedMultiplier = speedMultiplier;
          if (speedMultiplier !== 1 && Number.isFinite(enemy.speed)) enemy.speed *= speedMultiplier;
          if (speedMultiplier !== 1 && Number.isFinite(enemy.moveSpeed)) enemy.moveSpeed *= speedMultiplier;
        }
      }
    }
    const mercHpMult = this.serverConfig.mercenaryHpMultiplier ?? 1;
    const mercDmgMult = this.serverConfig.mercenaryDamageMultiplier ?? 1;
    if (mercHpMult !== 1 || mercDmgMult !== 1) {
      for (const enemy of this.combat.enemies ?? []) {
        if ((enemy.id >= 128 && enemy.team === 3) || enemy.isBaseMercenary) {
          if (mercHpMult !== 1 && enemy.maxHp > 0) {
            enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * mercHpMult));
            enemy.hp = enemy.maxHp;
          }
          enemy._damageMultiplier = (enemy._damageMultiplier ?? 1) * mercDmgMult;
        }
      }
    }
    if (this.rule === 3 && this.serverConfig.baseHpMultiplier !== 1) {
      const baseMult = this.serverConfig.baseHpMultiplier;
      for (const enemy of this.combat.enemies ?? []) {
        if (enemy.isBaseObjective && enemy.maxHp > 0) {
          enemy.maxHp = Math.max(1, Math.round(enemy.maxHp * baseMult));
          enemy.hp = enemy.maxHp;
        }
      }
    }
    this.combat.onNpcGuardEffect = enemy => {
      const clip = enemy.model.motion.groups[enemy.group];
      if (!clip) return;
      this.pendingEvents.push({
        type: 'enemy-guard-block', id: enemy.id, reborn: enemy.reborn ?? 0,
        group: enemy.group, frame: clipFrame(enemy.model, enemy) - clip.first,
      });
    };
    if (this.rule === 2 || this.rule === 3) {
      for (const player of slotRuntimes) {
        this.combat.bindPlayerBodyContacts(
          player.sim,
          () => this.getPlayerModel(player),
          () => player.playerReaction,
          player.slot,
          player.position ?? 0
        );
      }
    }
    slot0.sim.fieldGun = slot0.fieldGun;

    this.phase = 'playing';
    this.ready = true;
    this.recordLagFrame();
    if (this.moduleHost?.hasMatchHooks?.()) {
      this.moduleHost.runMatchCreate(this.buildMatchHookContext());
    }
  }

  buildMatchHookContext() {
    return {
      room: this,
      roomNumber: this.roomNumber,
      rule: this.rule,
      mapWireId: this.mapWireId,
      elapsedSec: this.elapsedSec,
      players: this.players,
      enemies: this.combat?.enemies ?? [],
      pendingEvents: this.pendingEvents,
    };
  }

  getPlayerModelForForm(slotRuntime, transformed = slotRuntime.transformed, alternateModel = slotRuntime.alternateModel) {
    if (!transformed) return slotRuntime.normalModel;
    if (alternateModel) {
      const altKey = slotRuntime.character?.alternateTransformDescriptor?.key ?? 'spt_char000';
      return slotRuntime.transformedModels?.get(altKey) ?? slotRuntime.activeTransformedModel ?? slotRuntime.transformedModel ?? slotRuntime.normalModel;
    }
    const primaryKey = slotRuntime.character?.transformDescriptor?.key ?? null;
    return (primaryKey && slotRuntime.transformedModels?.get(primaryKey)) || slotRuntime.activeTransformedModel || slotRuntime.transformedModel || slotRuntime.normalModel;
  }

  getPlayerModel(slotRuntime) {
    return this.getPlayerModelForForm(slotRuntime, slotRuntime.transformed, slotRuntime.alternateModel);
  }

  playerGuardCue(r) {
    const model = this.getPlayerModel(r);
    const group = r.sim.group;
    return { guardGroup: group, guardFrame: clipFrame(model, r.sim) - model.motion.groups[group].first };
  }

  beginSlotCounterGuard(r) {
    r.playerProtectionUntil = this.elapsedSec + this.combat.nativeProtectionDuration();
    r.sim.cancelBufferedInput();
    r.sim.guardImpactCounter = null;
    r.sim.actionDirection = [0, 0];
    r.sim.setGroup(33);
  }

  createSlotTransformController(r) {
    if (!r.character?.transformSupport || !r.maxTransformGauge || !r.transformedModel || !this.globals?.transformRules) {
      return null;
    }
    const self = this;
    const adapter = {
      character: r.character,
      transformedPlayerModel: r.transformedModel,
      transformedModels: r.transformedModels,
      get maxTransformGauge() { return r.maxTransformGauge; },
      get transformGauge() { return r.transformGauge; },
      set transformGauge(v) { r.transformGauge = v; },
      get transformed() { return r.transformed; },
      set transformed(v) { r.transformed = v; },
      get defeatReady() { return Boolean(r.dead && (r.voidDefeat || r.deathClipComplete)); },
      get completed() { return Boolean(self.combat?.completed); },
      get rule() { return self.rule; },
      nativeProtectionDuration() { return self.combat?.nativeProtectionDuration?.() ?? (self.rule === 3 ? 0.25 : 1.5); },
      armTransformProtection(dur) {
        r.playerProtectionUntil = Math.max(r.playerProtectionUntil, self.elapsedSec + dur);
      },
      get recoveryProtected() { return self.elapsedSec + 1e-9 < r.playerProtectionUntil; },
      get playerProtectionUntil() {
        const rem = Math.max(0, r.playerProtectionUntil - self.elapsedSec);
        return rem > 0 ? r.transformClockSec + rem : 0;
      },
      set playerProtectionUntil(v) {
        if (!Number.isFinite(v) || v <= 0) {
          r.playerProtectionUntil = 0;
          return;
        }
        const baseTime = Math.max(r.transformClockSec, (r.transformCtrl?.clock ?? 0) / 1000);
        const dur = Math.max(0, v - baseTime);
        r.playerProtectionUntil = Math.max(r.playerProtectionUntil, self.elapsedSec + dur);
      },
      get time() { return r.transformClockSec; },
      get random() { return self.rng; },
      get player() { return r.sim; },
      get playerReaction() { return r.playerReaction; },
      set playerReaction(v) { r.playerReaction = v; },
      get playerPose() {
        const g = r.playerReaction ? r.playerReaction.group : r.sim.group;
        const ft = r.playerReaction ? r.playerReaction.frameTime : r.sim.frameTime;
        return { x: r.sim.x, y: r.sim.y, z: r.sim.z, facing: r.sim.facing, group: g, frameTime: ft };
      },
      setPlayerForm(transformed, modelKey = null) {
        if (transformed) {
          const selected = (modelKey && r.transformedModels?.get(modelKey)) || r.transformedModel;
          if (!selected) return;
          r.activeTransformedModel = selected;
          const tm = selected.motion;
          Object.assign(r.sim, {
            motion: tm,
            radius: tm.radius / 2 + 5,
            walkPerTick: tm.nativeParameters['34'] ?? r.normalMovement.walkPerTick,
            runPerTick: tm.nativeParameters['38'] ?? r.normalMovement.runPerTick,
            transformed: true,
          });
          r.transformed = true;
          r.alternateModel = Boolean(modelKey && modelKey === (r.character.alternateTransformDescriptor?.key ?? 'spt_char000'));
        } else {
          r.activeTransformedModel = r.transformedModel;
          Object.assign(r.sim, { ...r.normalMovement, transformed: false });
          r.transformed = false;
          r.alternateModel = false;
        }
      },
      record(ev) {
        if (ev?.type === 'transform-received' && ev.reason === 3 && ev.alternateModel === 1) {
          self.pendingEvents.push({ type: 'label', slot: r.slot, labelCode: 9 });
        }
      },
    };
    try {
      return new SectorTransformPreview(adapter, this.globals.transformRules);
    } catch {
      return null;
    }
  }

  getCombatPlayersList() {
    const out = [];
    for (const r of this.players.values()) {
      const model = this.getPlayerModel(r);
      const group = r.playerReaction ? r.playerReaction.group : r.sim.group;
      const frameTime = r.playerReaction ? r.playerReaction.frameTime : r.sim.frameTime;
      out.push({
        slot: r.slot,
        local: false,
        position: r.position,
        name: r.name,
        type: r.type,
        level: r.level,
        x: r.sim.x,
        y: r.sim.y,
        z: r.sim.z,
        vx: r.sim.vx,
        vy: r.sim.vy,
        vz: r.sim.vz,
        facing: r.sim.facing,
        group,
        frameTime,
        jumpAge: r.sim.jumpFlight?.age ?? 0,
        hp: r.hp,
        maxHp: r.maxHp,
        transformGauge: r.transformGauge ?? 0,
        transformed: r.transformed,
        alternateModel: r.alternateModel,
        dead: r.dead || r.confirmedDown,
        confirmedDown: r.confirmedDown,
        wsDisconnected: Boolean(r.disconnected),
        protection: this.elapsedSec + 1e-9 < r.playerProtectionUntil,
        deaths: r.deaths,
        kills: r.kills,
        pvpRespawnAt: r.pvpRespawnAt,
        pvpRespawnDuration: r.pvpRespawnDuration,
        command: this.combat?.baseCommands?.[r.slot] ?? 3,
        model,
        character: r.character,
        reaction: r.playerReaction,
        hitCounts: r.hitCounts,
        recentNpcHits: r.recentNpcHits,
      });
    }
    return out.sort((a, b) => a.slot - b.slot);
  }

  playerTeam(slot, position = 0) {
    if (this.rule === 0) return (slot | 0) + 1;
    if (this.rule === 1 || this.rule === 3) return (position & 1) ? 2 : 1;
    return 0;
  }

  orderedPlayers() {
    return [...this.players.values()].sort((a, b) => a.slot - b.slot);
  }

  isFinalSectorBlock() {
    const totalBlocks = this.bundle?.sectorData?.dungeon?.blocks?.length ?? 0;
    return this.rule === 2 && totalBlocks > 0 && (this.combat?.blockIndex ?? 0) === totalBlocks - 1;
  }

  isFinalSectorBossEnemy(enemy) {
    if (!enemy || !this.isFinalSectorBlock()) return false;
    const blocks = this.bundle?.sectorData?.dungeon?.blocks ?? [];
    const finalBlock = blocks[blocks.length - 1];
    const triggers = finalBlock?.trigger;
    if (Array.isArray(triggers) && triggers.includes(enemy.id)) return true;
    return Boolean(enemy.vip);
  }

  npcScoreLevel(enemy, fallbackLevel = 1) {
    if (Number.isFinite(enemy?.level) && enemy.level > 0) return Math.trunc(enemy.level);
    const fieldLevel = Number(enemy?.definition?.fields?.[8]);
    if (Number.isFinite(fieldLevel) && fieldLevel > 0) return Math.trunc(fieldLevel);
    const mapLevel = Number(this.bundle?.mapRecord?.level);
    if (Number.isFinite(mapLevel) && mapLevel > 0) return Math.trunc(mapLevel);
    return Math.max(1, Math.trunc(fallbackLevel || 1));
  }

  syncSlotHitCredit(r) {
    const rawPrimary = this.rule === 3 ? Math.fround(r.hitScore + r.mercHitScore) : r.hitScore;
    const primaryHitScore = Math.min(0xffff, Math.max(0, Math.trunc(rawPrimary)));
    const rawSecondary = this.rule === 2 ? r.bossHitScore : this.rule === 3 ? r.baseHitScore : 0;
    const secondaryHitScore = Math.min(0xffff, Math.max(0, Math.trunc(rawSecondary)));
    r.hitCredit = primaryHitScore;
    return { primaryHitScore, secondaryHitScore };
  }

  reportRoomHitInfo() {
    for (const p of this.orderedPlayers()) {
      const conn = this.getGameConnection(p.slot);
      if (!conn || conn.sector?.run !== this.run) continue;
      const { primaryHitScore, secondaryHitScore } = this.syncSlotHitCredit(p);
      Promise.resolve(conn.reportGameHitInfo?.(this.run, primaryHitScore, secondaryHitScore)).catch(() => {});
    }
  }

  recordPlayerHitScore(attacker, targetLevel, damage, { isNpc = false, isFieldGun = false, enemy = null } = {}) {
    if (!attacker || !Number.isFinite(damage) || damage <= 0) return 0;
    let delta = 0;
    if (this.rule === 0 || this.rule === 1) {
      delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(attacker.level, targetLevel), 1.0);
      attacker.hitScore = Math.fround(attacker.hitScore + delta);
    } else if (this.rule === 2) {
      if (isNpc) {
        const isBoss = Number(enemy?.definition?.fields?.[7]) !== 0;
        if (isFieldGun) {
          delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(attacker.level, targetLevel), 1.0);
        } else {
          delta = nativeHitScoreDelta(damage, 1.0, isBoss ? 1.5 : 0.25);
        }
        attacker.hitScore = Math.fround(attacker.hitScore + delta);
        if (this.isFinalSectorBossEnemy(enemy)) {
          attacker.bossHitScore = Math.fround(attacker.bossHitScore + delta);
        }
      } else {
        delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(attacker.level, targetLevel), 1.0);
        attacker.hitScore = Math.fround(attacker.hitScore + delta);
      }
    } else if (this.rule === 3) {
      if (isNpc) {
        const isBoss = Number(enemy?.definition?.fields?.[7]) !== 0;
        const typeMult = isFieldGun ? 1.0 : (isBoss ? 1.5 : 0.25);
        delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(attacker.level, targetLevel), typeMult);
        attacker.hitScore = Math.fround(attacker.hitScore + delta);
        if (enemy?.isBaseObjective) {
          attacker.baseHitScore = Math.fround(attacker.baseHitScore + delta);
        }
      } else {
        delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(attacker.level, targetLevel), 1.0);
        attacker.hitScore = Math.fround(attacker.hitScore + delta);
      }
    }
    this.syncSlotHitCredit(attacker);
    return delta;
  }

  actorAttackCue(model, pose) {
    if (!model || !pose) return {};
    const clip = model.motion?.groups?.[pose.group];
    if (!clip) return {};
    const attackFrame = Math.max(0, clipFrame(model, pose) - clip.first);
    return { attackGroup: pose.group, attackFrame };
  }

  handleServerNpcDamage({ source = null, target = null, damage = 0, ranged = false, ownerSlot = null } = {}) {
    if (!target || !Number.isFinite(damage) || damage <= 0) return;
    if (!ranged && source?.model) {
      this.pendingEvents.push({
        type: 'npc-npc-hit',
        npcId: source.id,
        id: target.id,
        damage,
        ...this.actorAttackCue(source.model, source),
        x: target.x,
        y: target.y,
        z: target.z,
      });
    }
    const resolvedOwnerSlot = Number.isInteger(ownerSlot) ? ownerSlot : source?.ownerSlot;
    const owner = Number.isInteger(resolvedOwnerSlot) ? this.players.get(resolvedOwnerSlot) : null;
    if (!owner) return;
    if (this.rule === 2) {
      const isMerc = source?.team === 3 || (source?.id ?? -1) >= 128;
      if (!isMerc || target.team === 3) return;
      const mercLevel = this.npcScoreLevel(source, owner.level);
      const targetLevel = this.npcScoreLevel(target, owner.level);
      const delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(mercLevel, targetLevel), 1.0);
      owner.hitScore = Math.fround(owner.hitScore + delta);
      this.syncSlotHitCredit(owner);
      return;
    }
    if (this.rule === 3) {
      const isOwnedAlly = source && (source.team === 3 || source.id >= 128 || this.combat?.isFriendlyBaseActor(source, owner.slot, owner.position));
      if (!isOwnedAlly) return;
      if (target.team === 3 || this.combat?.isFriendlyBaseActor(target, owner.slot, owner.position)) return;
      const mercLevel = this.npcScoreLevel(source, owner.level);
      const targetLevel = this.npcScoreLevel(target, owner.level);
      const isBoss = Number(target.definition?.fields?.[7]) !== 0;
      const typeMult = ranged ? 1.0 : (isBoss ? 1.5 : 0.25);
      const delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(mercLevel, targetLevel), typeMult);
      owner.mercHitScore = Math.fround(owner.mercHitScore + delta);
      if (target.isBaseObjective) {
        owner.baseHitScore = Math.fround(owner.baseHitScore + delta);
      }
      this.syncSlotHitCredit(owner);
    }
  }

  enqueueInputBatch(slot, batch) {
    const r = this.players.get(slot);
    if (!r || !batch || !Array.isArray(batch.commands)) return;
    if ((r.inputBatchesThisTick ?? 0) >= 8) return;
    r.inputBatchesThisTick = (r.inputBatchesThisTick ?? 0) + 1;
    if (batch.ackSnapshotTick === 0 && r.lastBaselineTick > 0) {
      r.lastBaselineTick = 0;
      r.forceFullSnapshot = true;
    } else if (Number.isFinite(batch.ackSnapshotTick) && batch.ackSnapshotTick > 0) {
      if (this.snapshotHistory.has(batch.ackSnapshotTick)) {
        r.lastBaselineTick = batch.ackSnapshotTick;
        const sentAt = r.snapshotSentAtMs?.get(batch.ackSnapshotTick);
        if (sentAt !== undefined) {
          const sampleRtt = Math.max(0, Math.min(1000, performance.now() - sentAt));
          r.measuredRttMs = r.measuredRttMs > 0 ? (r.measuredRttMs * 0.75 + sampleRtt * 0.25) : sampleRtt;
        }
      } else {
        r.lastBaselineTick = 0;
        r.forceFullSnapshot = true;
      }
    }
    if (Number.isFinite(batch.renderTick) && batch.renderTick > 0) {
      const truncated = Math.trunc(batch.renderTick);
      const maxAllowedRewindTicks = Math.min(18, Math.max(6, Math.ceil(((r.measuredRttMs || 120) / 1000) * 60) + 6));
      const minAllowed = Math.max(0, this.tick - maxAllowedRewindTicks);
      r.renderTick = this.tick > 0 ? Math.max(minAllowed, Math.min(this.tick, truncated)) : truncated;
    }
    const commands = batch.commands.length > 6 ? batch.commands.slice(-6) : batch.commands;
    for (const cmd of commands) {
      if (!cmd || typeof cmd !== 'object' || !cmd.controls || typeof cmd.controls !== 'object') continue;
      if (!Number.isInteger(cmd.tick) || cmd.tick <= 0) continue;
      if (cmd.tick <= r.lastInputTick) continue;
      if (r.lastInputTick > 0 && cmd.tick > r.lastInputTick + 64) continue;
      if (r.inputQueue.size >= 16) continue;
      r.inputQueue.set(cmd.tick, cmd);
      if (cmd.actionHint) r.lastActionHint = cmd.actionHint;
    }
  }

  popNextInput(r) {
    if (r.inputQueue.size === 0) {
      return repeatHeldControls(r.lastControls);
    }
    let minTick = Infinity;
    for (const k of r.inputQueue.keys()) {
      if (k < minTick) minTick = k;
    }
    const cmd = r.inputQueue.get(minTick);
    r.inputQueue.delete(minTick);
    r.lastInputTick = cmd.tick;
    r.lastAckTick = cmd.tick;
    r.idleStarveTicks = 0;
    const controls = cmd.controls.emote
      ? { ...cmd.controls, emoteGroup: cmd.actionHint ?? 0 }
      : cmd.controls;
    r.lastControls = controls;
    return controls;
  }

  drainSlotInputs(r) {
    r.inputBatchesThisTick = 0;
    r.inputCredit = Math.min(8, (r.inputCredit ?? 8) + 1);
    if (r.inputQueue.size === 0) {
      r.idleStarveTicks = (r.idleStarveTicks ?? 0) + 1;
      if (r.lastInputTick === 0) {
        // Wait 4 ticks (~66ms) for the initial INPUT_BATCH so normal RTT never adds phantom carry on tick 1-2.
        if (r.idleStarveTicks <= 4 && !r.playerReaction && !r.dead && !r.voidDefeat) {
          return [];
        }
        // AFK/unmoved players must still step gravity, void/Holodeck falls, conveyors, hazards, and gauge recharge.
        return [defaultControls()];
      }
      if (r.idleStarveTicks <= 4) {
        // Avoid phantom extra movement steps on brief 1-4 tick network jitter
        // so server simulation stays 1-to-1 with client inputTick.
        if (r.playerReaction || r.dead || r.voidDefeat) {
          return [defaultControls()];
        }
        return [];
      }
      // An empty queue carries no key-up. Release guard after 1.0s (60 ticks) so pausing never locks guard forever.
      return [{ ...defaultControls(), guard: r.lastControls.guard === true && r.idleStarveTicks <= 60 }];
    }
    // Trim extreme burst backlog so input latency stays bounded
    if (r.inputQueue.size > 16) {
      const sortedKeys = [...r.inputQueue.keys()].sort((a, b) => a - b);
      const dropCount = sortedKeys.length - 6;
      for (let i = 0; i < dropCount; i++) {
        r.inputQueue.delete(sortedKeys[i]);
      }
    }
    const desired = r.inputQueue.size > 4 ? 2 : 1;
    const count = Math.min(desired, Math.max(0, r.inputCredit));
    const out = [];
    for (let i = 0; i < count && r.inputQueue.size > 0; i++) {
      out.push(this.popNextInput(r));
    }
    r.inputCredit = Math.max(0, r.inputCredit - out.length);
    return out;
  }

  clearPeerInputs(slot) {
    const r = this.players.get(slot);
    if (!r) return;
    r.inputQueue.clear();
    r.inputBatchesThisTick = 0;
    r.inputCredit = 8;
    r.lastControls = defaultControls();
  }

  handlePeerDisconnect(slot) {
    const r = this.players.get(slot);
    if (!r) return;
    r.disconnected = true;
    this.clearPeerInputs(slot);
    const merc = this.combat?.enemies?.find(e => e.id === 128 + slot);
    if (merc) {
      merc.active = false;
      merc.hp = 0;
    }
    if (slot === this.hostSlot) {
      const nextHost = [...this.players.values()].filter(p => !p.disconnected).sort((a, b) => a.slot - b.slot)[0];
      if (nextHost) {
        this.hostSlot = nextHost.slot;
        if (this.combat) this.combat.hostSlot = nextHost.slot;
      }
    }
  }

  handlePeerReconnect(slot) {
    const r = this.players.get(slot);
    if (!r) return;
    r.disconnected = false;
    r.forceFullSnapshot = true;
    r.lastBaselineTick = 0;
    if (this.ready && !this.ended) {
      const shared = this.buildSharedSnapshotFields();
      this.snapshotHistory.set(this.tick, shared);
      while (this.snapshotHistory.size > SNAPSHOT_HISTORY_LIMIT) {
        const oldestKey = this.snapshotHistory.keys().next().value;
        this.snapshotHistory.delete(oldestKey);
      }
      const full = this.buildPersonalSnapshot(r, shared);
      const bytes = encodeWorldSnapshot(full, null);
      const sent = this.onSendSnapshot(r.slot, bytes, full);
      if (sent !== false) {
        r.forceFullSnapshot = false;
        r.snapshotSentAtMs?.set(this.tick, performance.now());
      }
    }
  }

  applyBaseTeamHpScale(team, mult) {
    if (this.rule !== 3 || !Number.isFinite(mult) || mult <= 0) return;
    for (const r of this.players.values()) {
      if (r.dead || r.voidDefeat || r.hp <= 0) continue;
      if (this.playerTeam(r.slot, r.position) !== team) continue;
      const cap = Math.max(1, Math.trunc(r.baseMaxHp * mult));
      if (r.hp > cap) r.hp = cap;
      if (r.maxHp > cap) r.maxHp = cap;
    }
  }

  announceDrops(drops) {
    if (!this.dropField || !Array.isArray(drops) || !drops.length) return;
    const added = this.dropField.announce(drops, npcId => {
      const enemy = this.combat?.enemies?.find(e => e.id === npcId);
      if (!enemy) return null;
      return { x: enemy.x, y: enemy.y, z: enemy.z };
    });
    const types = this.globals?.itemModels?.types;
    for (const item of added) {
      item.spawnX = item.x;
      item.spawnY = item.y;
      item.spawnZ = item.z;
      const model = types?.[item.type];
      if (model) item.model = model;
    }
    for (const drop of drops) {
      if (drop.picked) continue;
      const key = `${drop.kind & 255}:${drop.type & 255}`;
      const item = this.dropField.items.get(key);
      if (item && (drop.spawnId ?? 0) === item.spawnId &&
          Number.isFinite(item.spawnX) && Number.isFinite(item.spawnY) && Number.isFinite(item.spawnZ)) {
        drop.spawnX = item.spawnX;
        drop.spawnY = item.spawnY;
        drop.spawnZ = item.spawnZ;
      }
    }
  }

  isSectorClearPickupOpen() {
    return this.rule === 2 && this.settledOutcome === 'clear' && (this.phase === 'ended' || this.phase === 'result') && !this.timedOut;
  }

  resolveDropPickup(kind, type, picked, spawnId) {
    const key = `${kind & 255}:${type & 255}`;
    const item = this.dropField?.items.get(key);
    if (item && (spawnId === undefined || item.spawnId === spawnId)) {
      return this.dropField.resolve(key, picked);
    }
  }

  applyDropPickup(type, position, pickerSlot) {
    if (!this.combat || this.ended) return false;
    if (this.settledEnded && !this.isSectorClearPickupOpen()) return false;
    if (this.moduleHost?.hasMatchHooks?.()) {
      this.moduleHost.runDropPickup({
        ...this.buildMatchHookContext(),
        type,
        position,
        pickerSlot,
      });
    }
    const picker = Number.isInteger(pickerSlot) ? this.players.get(pickerSlot) : null;
    if (this.rule === 0 || this.rule === 1) {
      if (!picker) return false;
      if (type === 10) return Boolean(picker.fieldGun?.applyPickup(type));
      if (type < 5 || type > 9) return false;
      if (type === 5) {
        if (!picker.dead && picker.hp > 0) {
          const baseHeal = Math.trunc(picker.maxHp / 10);
          const scaledHeal = Math.max(0, Math.round(baseHeal * (this.serverConfig.hpPackHealMultiplier ?? 1)));
          picker.hp = Math.min(picker.maxHp, picker.hp + scaledHeal);
        }
        return true;
      }
      if (type === 6) return true;
      if (type === 9) {
        if (picker.maxTransformGauge > 0) {
          picker.transformGauge = Math.min(
            picker.maxTransformGauge,
            Math.fround(picker.transformGauge + Math.trunc(picker.maxTransformGauge / 5))
          );
        }
        return true;
      }
      if (!position || ![position.x, position.y, position.z].every(Number.isFinite)) return false;
      const pickerTeam = this.playerTeam(picker.slot, picker.position);
      for (const other of this.orderedPlayers()) {
        if (other.dead || other.voidDefeat || other.hp <= 0) continue;
        if (this.rule === 0 && other.slot === picker.slot) continue;
        if (this.rule === 1 && this.playerTeam(other.slot, other.position) === pickerTeam) continue;
        const dx = Math.fround(other.sim.x - position.x);
        const dy = Math.fround(other.sim.y - position.y);
        const dz = Math.fround(other.sim.z - position.z);
        if (Math.fround(Math.hypot(dx, dy, dz)) >= 500) continue;
        const dir = nativeFacingDirection(other.sim.x - picker.sim.x, other.sim.z - picker.sim.z, false);
        const heading = dir < 0 ? 0 : dir;
        const damage = other.debugCheats?.infiniteHp ? 0 : (type === 8 ? Math.trunc(other.maxHp / 3) : 0);
        if (damage > 0) {
          other.hp = Math.max(0, other.hp - damage);
          other.lastAttackerSlot = picker.slot;
          if (other.hp === 0) {
            other.dead = true;
            other.deathClipComplete = false;
            other.lastDeathReason = 0;
            other.deaths++;
            picker.kills++;
            this.reportRoomHitInfo();
          }
        }
        // 590c80: type 7 sends 0x0bd7 (deferred recovery action 30) followed by
        // zero-damage heavy knockdown 17 so victim plays 17 -> 20 -> 21 -> 30.
        if (type === 7) {
          const curGroup = other.playerReaction ? other.playerReaction.group : other.sim.group;
          if (curGroup !== 30) other.deferredRecoveryAction = 30;
        }
        const reaction = 17;
        this.setPlayerReactionHeading(other, reaction, heading);
        this.pendingEvents.push({
          type: 'player-hit',
          targetSlot: other.slot,
          sourceSlot: picker.slot,
          projectile: true,
          damage,
          hp: other.hp,
          reaction,
          heading,
          x: other.sim.x,
          y: other.sim.y,
          z: other.sim.z,
        });
      }
      return true;
    }

    // Sector (rule 2) & Base (rule 3): 0x5e77b0 / 0x573420
    if (type === 5) {
      if (!picker || picker.dead || picker.hp <= 0) return false;
      picker.hp = picker.maxHp;
      const merc = this.combat.enemies.find(e => e.id === 128 + picker.slot);
      if (merc?.active && merc.hp > 0) merc.hp = merc.maxHp;
      return true;
    }
    if (type === 9) {
      if (!picker) return false;
      if (picker.maxTransformGauge > 0) {
        picker.transformGauge = Math.min(
          picker.maxTransformGauge,
          Math.fround(picker.transformGauge + picker.maxTransformGauge)
        );
      }
      return true;
    }
    if (type === 10) {
      if (!picker?.fieldGun) return false;
      return picker.fieldGun.applyPickup(type);
    }
    if ((type === 7 || type === 8) && position && [position.x, position.y, position.z].every(Number.isFinite)) {
      const originX = picker?.sim?.x ?? position.x;
      const originZ = picker?.sim?.z ?? position.z;
      for (const enemy of this.combat.enemies) {
        if (enemy.id >= 128 || !enemy.active || enemy.hp <= 0) continue;
        if (this.rule !== 3 && enemy.isBaseObjective) continue;
        if (this.rule === 3 && picker && this.combat.isFriendlyBaseActor(enemy, picker.slot, picker.position)) continue;
        const dx = Math.fround(enemy.x - position.x);
        const dy = Math.fround(enemy.y - position.y);
        const dz = Math.fround(enemy.z - position.z);
        if (Math.fround(Math.hypot(dx, dy, dz)) >= 500) continue;
        if (type === 7) this.combat.requestEnemyRecovery(enemy);
        const fraction = Math.trunc(enemy.maxHp / (enemy.vip ? 4 : 2));
        // 573420 Base sends current HP (type 7) or current HP minus half/quarter maxHp (type 8,
        // intentionally signed so damaged Base objectives below the fraction heal back up).
        const damage = this.rule === 3
          ? (type === 7 ? enemy.hp : enemy.hp - fraction)
          : (type === 7 ? 0 : fraction);
        const dir = nativeFacingDirection(originX - enemy.x, originZ - enemy.z, false);
        const heading = dir < 0 ? 0 : dir;
        const wasAlive = enemy.hp > 0;
        const nextHp = Math.max(0, Math.min(enemy.maxHp, enemy.hp - damage));
        if (enemy.isBaseObjective && wasAlive && nextHp > enemy.hp) {
          enemy.healEpoch = (enemy.healEpoch ?? 0) + 1;
        }
        enemy.hp = nextHp;
        enemy.flash = 0.12;
        if (enemy.isBaseObjective) {
          if (enemy.hp === 0 && wasAlive) {
            this.combat.setAction(enemy, 'dying', 17);
            this.handleNpcDefeat(enemy, { killerSlot: picker?.slot });
          }
          enemy.push = null;
          enemy.flight = null;
          enemy.recoil = null;
          if (damage > 0 && enemy.baseTeam) {
            this.pendingEvents.push({ type: 'base-warning', team: enemy.baseTeam, id: enemy.id });
          }
        } else if (enemy.hp === 0 && wasAlive) {
          enemy.flight = null;
          enemy.recoil = { baseY: enemy.recoil?.baseY ?? enemy.flight?.baseY ?? enemy.y, groundY: enemy.recoil?.groundY ?? enemy.flight?.groundY ?? enemy.y };
          enemy.push = DIRECTIONS[heading].map(v => -v);
          this.combat.setAction(enemy, 'dying', 19);
          this.handleNpcDefeat(enemy, { killerSlot: picker?.slot });
        } else if (type === 7 || damage > 0) {
          enemy.flight = null;
          enemy.recoil = { baseY: enemy.recoil?.baseY ?? enemy.y, groundY: enemy.recoil?.groundY ?? enemy.y };
          enemy.push = DIRECTIONS[heading].map(v => -v);
          this.combat.setAction(enemy, 'hurt', 17);
        }
        this.pendingEvents.push({
          type: 'enemy-hit',
          id: enemy.id,
          sourceSlot: picker?.slot ?? -1,
          projectile: true,
          damage: Math.max(0, damage),
          critical: false,
          hp: enemy.hp,
          reaction: enemy.hp === 0 ? (enemy.isBaseObjective ? 17 : 19) : 17,
          x: enemy.x,
          y: enemy.y,
          z: enemy.z,
        });
      }
      return true;
    }
    return false;
  }

  recoverTeam(packSlot, epoch, position) {
    if ((this.rule !== 2 && this.rule !== 3) || !this.combat || this.ended || this.settledEnded ||
        !Number.isInteger(epoch) || epoch <= this.recoveryEpoch) return;
    const isBase = this.rule === 3;
    const caster = Number.isInteger(packSlot) ? this.players.get(packSlot) : null;
    const casterTeam = isBase ? (caster ? this.playerTeam(caster.slot, caster.position) : 0) : 0;
    if (isBase && !casterTeam) return;
    if (caster?.character && caster.character.revivalPackCount > 0) {
      caster.character.revivalPackCount--;
      if (caster.character.hpPackCount > caster.character.revivalPackCount) {
        caster.character.hpPackCount = caster.character.revivalPackCount;
      }
    }
    this.recoveryEpoch = epoch;
    for (const r of this.players.values()) {
      if (isBase && this.playerTeam(r.slot, r.position) !== casterTeam) continue;
      const wasDown = r.dead || r.confirmedDown || r.voidDefeat || r.hp <= 0;
      r.hp = r.maxHp;
      if (!wasDown) continue;
      r.dead = false;
      r.deathClipComplete = false;
      r.confirmedDown = false;
      r.voidDefeat = false;
      r.defeatHandled = false;
      r.playerReaction = null;
      r.pvpRespawnAt = null;
      r.pvpRespawnDuration = 0;
      r.hitCounts.clear();
      r.recentNpcHits.clear();
      r.deferredRecoveryAction = null;
      r.recoveryAction30Completions = 0;
      r.lastAttackerSlot = 0xffff;
      r.lastDeathReason = 0;
      r.sim.reset();
      if (position) Object.assign(r.sim, { x: position.x, y: position.y, z: position.z, grounded: false });
      r.playerProtectionUntil = this.elapsedSec + this.combat.nativeProtectionDuration() * (this.serverConfig.reviveProtectionMultiplier ?? 1);
    }
    for (const ally of this.combat.enemies) {
      if (isBase) {
        if (ally.isBaseMercenary && ally.baseTeam === casterTeam && ally.active && ally.hp > 0) ally.hp = ally.maxHp;
      } else if (ally.team === 3 && ally.active && ally.hp > 0) {
        ally.hp = ally.maxHp;
      }
    }
    if (!isBase) {
      this.phase = 'playing';
      this.sectorDeathStartedAt = null;
    }
    this.pendingEvents.push({ type: 'team-recovered', packSlot, ...(isBase ? { team: casterTeam } : {}) });
  }

  startLoop() {
    if (this.loopTimer) return;
    this.lastHrNs = process.hrtime.bigint();
    this.accumSec = 0;
    this.consecutiveTickErrors = 0;
    this.loopTimer = setInterval(() => {
      if (this.ended || !this.ready) {
        this.stop();
        return;
      }
      const now = process.hrtime.bigint();
      const elapsed = Math.min(0.1, Number(now - this.lastHrNs) / 1e9);
      this.lastHrNs = now;
      this.accumSec += elapsed;
      let steps = 0;
      while (this.accumSec >= FIXED_DT && steps < 4) {
        this.accumSec -= FIXED_DT;
        try {
          this.stepTick();
          this.consecutiveTickErrors = 0;
        } catch (err) {
          this.consecutiveTickErrors++;
          console.error(`[match-room ${this.roomNumber}] stepTick error (#${this.consecutiveTickErrors}):`, err);
          if (this.consecutiveTickErrors >= 5) {
            this.stop();
            break;
          }
        }
        steps++;
        if (this.ended) break;
      }
    }, 8);
    this.loopTimer.unref?.();
  }

  setSlotDebugCheats(slot, next = {}) {
    const r = this.players.get(slot);
    if (!r) return null;
    r.debugCheats = {
      infiniteHp: Boolean(next?.infiniteHp),
      oneHitKill: Boolean(next?.oneHitKill),
    };
    if (r.debugCheats.infiniteHp && !r.dead && !r.voidDefeat) {
      r.hp = r.maxHp;
    }
    return { ...r.debugCheats };
  }

  stop() {
    const wasEnded = this.ended;
    if (this.loopTimer) {
      clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    this.ended = true;
    if (!wasEnded) {
      this.onStopped(this.roomNumber, this);
    }
  }

  setPlayerReactionHeading(r, group, heading, { slide = false } = {}) {
    if (!this.combat) return;
    const model = this.getPlayerModel(r);
    const clip = model?.motion?.groups?.[group];
    if (!clip) return;
    const dir = Number.isInteger(heading) ? (heading & 7) : 0;
    r.sim.cancelBufferedInput();
    r.sim.setGroup(0);
    r.sim.actionId++;
    r.sim.facing = DIRECTION_ANGLES[dir] ?? r.sim.facing;
    r.sim.vx = 0;
    r.sim.vy = 0;
    r.sim.vz = 0;
    r.sim.jumpFlight = null;
    r.sim.guardImpactCounter = null;
    r.sim.actionDirection = [0, 0];
    // Victim faces the attacker (DIRECTION_ANGLES[dir]); knockback pushes AWAY (-DIRECTIONS[dir]).
    const push = (DIRECTIONS[dir] ?? [0, 0]).map(v => -v);
    r.playerReaction = {
      group,
      frameTime: 0,
      push,
      slide: [15, 16, 71].includes(group) && Boolean(slide),
    };
  }

  createSlotContext(r) {
    const self = this;
    return {
      slot: r.slot,
      get hp() { return Math.trunc(r.hp); },
      set hp(v) { r.hp = Math.trunc(v); },
      get maxHp() { return Math.trunc(r.maxHp); },
      get dead() { return r.dead; },
      get transformed() { return Boolean(r.transformed); },
      get quickRecoveryAbility() { return r.character?.quickRecoveryAbility ? 1 : 0; },
      get player() { return r.sim; },
      get playerModel() { return self.getPlayerModel(r); },
      get playerReaction() { return r.playerReaction; },
      set playerReaction(v) { r.playerReaction = v; },
      get recoveryAction30Completions() { return r.recoveryAction30Completions; },
      set recoveryAction30Completions(v) { r.recoveryAction30Completions = v; },
      get deferredRecoveryAction() { return r.deferredRecoveryAction; },
      set deferredRecoveryAction(v) { r.deferredRecoveryAction = v; },
      get playerProtectionUntil() { return r.playerProtectionUntil; },
      set playerProtectionUntil(v) { r.playerProtectionUntil = v; },
      onHolodeckLanding(landedGroup) {
        return self.damageHolodeckTileForSlot(r, landedGroup);
      },
    };
  }

  damageHolodeckTileForSlot(r, landedGroup) {
    if (!this.world?.isHolodeck) return null;
    const dmgStep = (r.transformed || landedGroup === 59 || landedGroup === 60) ? 2 : 1;
    return this.world.damageHolodeckTileAt(r.sim.x, r.sim.y, r.sim.z, r.sim.radius, dmgStep);
  }

  grantTransformCharge(r, routeOrKind) {
    if (!r.maxTransformGauge || r.transformed) return;
    const contract = this.globals.labelContract.mainHud.transformGauge;
    const kind = typeof routeOrKind === 'string' ? contract.eventKinds?.[routeOrKind] : routeOrKind;
    if (kind === undefined || !Object.values(contract.eventKinds).includes(kind)) return;
    const next = nativeSectorTransformHitGain(contract, r.transformGauge, r.maxTransformGauge, kind);
    const mult = this.serverConfig.transformGaugeMultiplier ?? 1;
    if (mult === 1) {
      r.transformGauge = next;
    } else {
      const delta = next - r.transformGauge;
      r.transformGauge = Math.max(0, Math.min(r.maxTransformGauge, r.transformGauge + delta * mult));
    }
  }

  enforceSlotForwardLock(r) {
    if(this.rule!==2||!this.combat||!r?.sim||r.voidDefeat)return;
    enforceForwardLock(this.combat.sector.dungeon.blocks,this.combat.blockIndex,r.sim);
  }

  stepPlayerSlot(r, controls, dt, { deferWorldCarry = false } = {}) {
    // Do not advance gravity or an old attack during a Sector fall countdown.
    if(this.rule===2&&r.voidDefeat){freezeVoidActor(r.sim);return;}
    this.enforceSlotForwardLock(r);
    const model = this.getPlayerModel(r);
    const authoredStep = authoredStepScale(dt);

    if (r.sim.actionId !== r.lastActionId) {
      r.lastActionId = r.sim.actionId;
      r.playerHits.clear();
    }

    // Check pack / emote / base command
    if (!this.combat.completed && !this.settledEnded) {
      if (controls.packOrBaseG && this.rule === 2 && !r.voidDefeat) {
        this.tryUsePlayerPack(r);
      }
      if (!r.dead && !r.voidDefeat && !r.playerReaction) {
        if (controls.packOrBaseG && this.rule === 3) {
          this.combat.applyBaseCommand(r.slot, 3);
          this.pendingEvents.push({ type: 'base-command', slot: r.slot, command: 3 });
        }
        if (controls.baseB && this.rule === 3) {
          this.combat.applyBaseCommand(r.slot, 2);
          this.pendingEvents.push({ type: 'base-command', slot: r.slot, command: 2 });
        }
        if (controls.mercD && this.rule === 2) this.combat.activateServerMercenary(r.slot);
        if (controls.emote && controls.emoteGroup > 0 && canStartSectorEmote(r.sim, { transformed: r.transformed, motion: model.motion }, controls.emoteGroup)) {
          r.sim.actionDirection = [0, 0];
          r.sim.cancelBufferedInput();
          if (r.sim.group === controls.emoteGroup) {
            r.sim.frameTime = 0;
            r.sim.actionId++;
          } else {
            r.sim.setGroup(controls.emoteGroup);
          }
          this.pendingEvents.push({ type: 'emote', slot: r.slot, group: controls.emoteGroup });
        }
      }
    }

    // Step movement, transformation lifecycle, or hit reaction
    const allowPostMatchMove = (this.phase === 'ended' || this.phase === 'result') && !this.timedOut;
    if (!r.playerReaction) {
      const effectiveControls = (!r.dead && !r.voidDefeat && (!this.combat.completed || allowPostMatchMove)) ? controls : defaultControls();
      if (!r.transformCtrl?.stepPlayer(effectiveControls, dt)) {
        r.sim.step(effectiveControls, dt);
      }
      r.transformClockSec += dt;
      if (r.sim.lastLandedGroup != null) {
        const landed = r.sim.lastLandedGroup;
        r.sim.lastLandedGroup = null;
        this.damageHolodeckTileForSlot(r, landed);
      }
    } else {
      r.transformClockSec += dt;
      const prevX = r.sim.x, prevY = r.sim.y, prevZ = r.sim.z;
      const slotCtx = this.createSlotContext(r);
      this.combat.stepLocalPlayerReaction(dt, slotCtx);
      if (dt > 0) {
        r.sim.vx = (r.sim.x - prevX) / dt;
        r.sim.vy = (r.sim.y - prevY) / dt;
        r.sim.vz = (r.sim.z - prevZ) / dt;
      }
      if (r.hp <= 0 && !r.dead) {
        r.dead = true;
      }
      if (r.dead && r.playerReaction?.group === 22) {
        const deathClip = this.getPlayerModel(r)?.motion?.groups?.[22];
        const endTime = deathClip ? deathClip.length / SETTINGS.updatesPerSecond : 0;
        if (!deathClip || r.playerReaction.frameTime + 1e-9 >= endTime) {
          r.deathClipComplete = true;
          r.playerReaction.frameTime = endTime;
        }
      }
    }
    this.enforceSlotForwardLock(r);
    if (r.dead && !r.voidDefeat && !r.deathClipComplete && !r.playerReaction) {
      r.deathClipComplete = true;
    }

    // Native 230 clears recovery protection when the fourth attack finishes.
    if (r.prevSimGroup === 10 && r.sim.group !== 10) r.playerProtectionUntil = 0;
    r.prevSimGroup = r.sim.group;

    if (!deferWorldCarry) {
      this.stepWorldCarryForSlot(r, dt);
    }

    // Transform gauge step & pending transformation timer (matches SectorCombat.stepLocalTransformGauge + afterStep)
    if (r.maxTransformGauge > 0) {
      if (r.transformed || r.transformCtrl?.enabled) {
        const curGroup = r.playerReaction ? r.playerReaction.group : r.sim.group;
        const state = r.transformCtrl?.enabled
          ? r.transformCtrl.state()
          : {
              value: r.transformGauge,
              capacity: r.maxTransformGauge,
              action: curGroup,
              transformed: r.transformed,
              deathComplete: Boolean(r.dead && (r.voidDefeat || r.deathClipComplete)),
              chargeAbility: r.character.transformChargeAbility ?? 0,
              efficiencyAbility: r.character.transformEfficiencyAbility ?? 0,
            };
        const next = nativeTransformGaugeTick(this.globals.transformRules, state, authoredStep);
        const mult = this.serverConfig.transformGaugeMultiplier ?? 1;
        const drainMult = this.serverConfig.transformDrainMultiplier ?? 1;
        let skipRequest = false;
        if (!r.transformed && mult !== 1 && next.value > r.transformGauge) {
          r.transformGauge = Math.max(0, Math.min(r.maxTransformGauge, r.transformGauge + (next.value - r.transformGauge) * mult));
        } else if (r.transformed && drainMult !== 1 && next.value < r.transformGauge) {
          if (drainMult === 0) {
            skipRequest = true;
          } else {
            r.transformGauge = Math.max(0, r.transformGauge - (r.transformGauge - next.value) * drainMult);
            if (r.transformGauge > 0) skipRequest = true;
          }
        } else {
          r.transformGauge = next.value;
        }
        if (next.request && !skipRequest) {
          if (r.transformCtrl?.enabled) {
            r.transformCtrl.dispatchRequest(next.request);
          } else if (r.transformed) {
            r.transformed = false;
            Object.assign(r.sim, { ...r.normalMovement, transformed: false });
            r.sim.setGroup(24);
          }
        }
      } else if (!r.dead && r.sim.group !== 69) {
        const nextGauge = nativeTransformRecharge(
          this.globals.labelContract.mainHud.transformGauge,
          r.transformGauge,
          r.maxTransformGauge,
          authoredStep
        );
        const mult = this.serverConfig.transformGaugeMultiplier ?? 1;
        r.transformGauge = mult === 1
          ? nextGauge
          : Math.max(0, Math.min(r.maxTransformGauge, r.transformGauge + (nextGauge - r.transformGauge) * mult));
      }
      r.transformCtrl?.afterStep();
      r.transformPending = Boolean(r.transformCtrl?.flags?.inhibited);
    }

    // Void defeat check (also completes death if a lethal hit knocked the player off a ledge)
    if (!r.voidDefeat && r.sim.y <= SECTOR_VOID_Y) {
      const wasDead = r.dead;
      r.voidDefeat = true;
      r.deathClipComplete = true;
      r.hp = 0;
      r.dead = true;
      r.playerReaction = null;
      freezeVoidActor(r.sim);
      if (!wasDead) {
        r.lastDeathReason = 1;
        if (this.rule !== 2) {
          r.deaths++;
          this.reportRoomHitInfo();
        }
        this.pendingEvents.push({ type: 'player-died', slot: r.slot, cause: 'void' });
      }
    }

    // Field-Gun trigger using native SectorFieldGun.tick()
    if (!r.dead && !r.voidDefeat && !this.combat.completed && r.fieldGun) {
      const activeModel = this.getPlayerModel(r);
      const marker = Boolean(activeModel?.motion?.frameMetadata?.[clipFrame(activeModel, r.sim)]?.[0]);
      const shot = r.fieldGun.tick({
        group: r.sim.group,
        actionId: r.sim.actionId,
        marker,
        transformed: r.transformed,
        step: authoredStep,
      });
      if (shot) {
        if (shot.argument === 6) {
          this.pendingEvents.push({ type: 'label', slot: r.slot, labelCode: 6 });
        }
        const facingDir = nativeFacingDirection(-Math.sin(r.sim.facing), -Math.cos(r.sim.facing));
        const heading = facingDir < 0 ? 0 : facingDir;
        const bulletDef = nativeEnemyBulletDefinition(shot.bulletType);
        const geometry = this.globals.fieldGunAssets?.bullets?.[bulletDef?.model];
        if (bulletDef && geometry) {
          const muzzlePts = activeModel?.motion?.tracks?.[FIELD_GUN_MUZZLE]
            ? worldReference(activeModel, r.sim, { boneName: FIELD_GUN_MUZZLE, points: [[0, 0, 0]] })
            : null;
          const origin = muzzlePts?.[0] ? muzzlePts[0].map(Math.fround) : [r.sim.x, r.sim.y + 45, r.sim.z];
          this.fieldGunProjectiles.push({
            id: this.nextProjectileId++,
            kind: 1,
            ownerSlot: r.slot,
            bulletType: shot.bulletType ?? 0,
            heading,
            direction: DIRECTIONS[heading & 7],
            origin,
            position: [...origin],
            speed: bulletDef.speed,
            geometry,
            points: geometry.points ?? null,
            hits: new Set(),
            frame: 0,
            age: 0,
            state: 'flight',
            nativeState: 0,
            impactAge: 0,
            impactFrames: 1,
            damage: shot.damage ?? 20,
          });
        }
      }
    }

    // Base mode (rule 3) respawn timer only; Individual (0) and Team (1) use
    // native CBattlePlay elimination rules (dead players stay eliminated).
    if (this.rule === 3 && !r.disconnected && r.dead && (r.voidDefeat || r.deathClipComplete) && !this.combat.completed) {
      if (r.pvpRespawnAt == null) {
        const limit = this.combat.baseRespawnConfig?.revivalLimit ?? 0;
        if (!(limit > 0 && r.deaths >= limit)) {
          const baseDur = this.combat.baseRespawnDuration(Math.max(0, r.deaths - 1), false);
          const respawnMult = this.serverConfig.baseRespawnDelayMultiplier ?? 1;
          const dur = respawnMult === 1 ? baseDur : Math.max(1, baseDur * respawnMult);
          r.pvpRespawnDuration = dur;
          r.pvpRespawnAt = this.elapsedSec + dur;
          this.pendingEvents.push({ type: 'pvp-respawn-start', slot: r.slot, duration: dur });
        }
      }
      if (r.pvpRespawnAt != null && this.elapsedSec + 1e-9 >= r.pvpRespawnAt) {
        this.respawnPvpSlot(r);
      }
    }
  }

  respawnPvpSlot(r) {
    const peerList = [...this.players.values()];
    const teamIdx = peerList.filter(p => p.slot < r.slot && ((p.position ?? 0) & 1) === ((r.position ?? 0) & 1)).length;
    const start = matchPlayerStart(this.bundle.sectorData, {
      rule: this.rule,
      slot: r.slot,
      position: r.position ?? 0,
      seed: this.matchSeed + r.deaths,
      teamIndex: teamIdx,
      world: this.world,
    });
    r.sim.x = start.position[0];
    r.sim.y = start.position[1];
    r.sim.z = start.position[2];
    r.sim.vx = 0;
    r.sim.vy = 0;
    r.sim.vz = 0;
    r.sim.grounded = true;
    r.sim.jumpFlight = null;
    r.sim.facing = start.facing ?? 0;
    if (r.transformed) {
      r.transformed = false;
      r.alternateModel = false;
      r.activeTransformedModel = r.transformedModel;
      Object.assign(r.sim, { ...r.normalMovement, transformed: false });
    }
    r.transformPending = false;
    r.transformCtrl?.reset();
    r.sim.setGroup(0);
    r.sim.frameTime = 0;
    r.playerReaction = null;
    r.dead = false;
    r.deathClipComplete = false;
    r.confirmedDown = false;
    r.voidDefeat = false;
    r.lastAttackerSlot = 0xffff;
    r.lastDeathReason = 0;
    r.pvpRespawnAt = null;
    r.pvpRespawnDuration = 0;
    r.hp = Math.trunc(r.baseMaxHp * (this.combat?.baseTeamHpMultiplier?.[this.playerTeam(r.slot, r.position) - 1] ?? 1));
    if (r.hp <= 0) r.hp = r.maxHp;
    r.maxHp = r.hp;
    r.playerProtectionUntil = this.elapsedSec + 2.0;
    this.pendingEvents.push({ type: 'pvp-respawn', slot: r.slot, hp: r.hp, x: r.sim.x, y: r.sim.y, z: r.sim.z, facing: r.sim.facing });
  }

  tryUsePlayerPack(r) {
    const conn = this.getGameConnection(r.slot);
    if (r.dead && conn?.sector) {
      if (!r.revivalPackPending && nativeRevivalPackReady({ packId: r.character.revivalPack, count: r.character.revivalPackCount ?? 0, used: false, down: true })) {
        r.revivalPackPending = true;
        void conn.useRevivalPack(this.run).catch(() => {}).finally(() => { r.revivalPackPending = false; });
      }
      return;
    }
    if (r.hpPackPending || r.dead || r.hp <= 0 || !conn?.useHpPack) return;
    const packId = r.character.hpPack ?? r.character.revivalPack ?? 0;
    const count = r.character.hpPackCount ?? r.character.revivalPackCount ?? 0;
    if (!nativeHpPackHeal({ packId, count, hp: r.hp, maxHp: r.maxHp })) return;

    r.hpPackPending = true;
    void conn.useHpPack(this.run).then(remaining => {
      if (!Number.isInteger(remaining) || remaining < 0) return;
      r.character.hpPackCount = r.character.revivalPackCount = remaining;
      if (!remaining) r.character.hpPack = r.character.revivalPack = 0;
      if (this.ended || this.combat.completed || r.dead || r.voidDefeat) return;
      const rawHeal = nativeHpPackHeal({ packId, count: 1, hp: r.hp, maxHp: r.maxHp });
      if (!rawHeal) return;
      const heal = Math.min(r.maxHp - r.hp, Math.max(0, Math.round(rawHeal * (this.serverConfig.hpPackHealMultiplier ?? 1))));
      if (!heal) return;
      r.hp += heal;
      this.pendingEvents.push({ type: 'hp-pack', slot: r.slot, packId, hp: r.hp, heal });
    }).catch(() => {}).finally(() => { r.hpPackPending = false; });
  }

  stepWorldCarryForSlot(r, dt) {
    // Conveyor carry (native FUN_00486800: carries while voidFlag === 0, not gated on grounded)
    if (!r.dead && !r.voidDefeat && r.sim.y > SECTOR_VOID_Y && this.world?.conveyor) {
      this.world.carryConveyor(r.sim, dt);
    }

    // Battle map 0 (Login / ringoffighter) electrified wrestling ring ropes (0x483c90)
    this.stepRingOfFighterRopesForSlot(r);

    // Dynamic platform carry / hazard checks
    this.stepDynamicObjectsForSlot(r);
    this.enforceSlotForwardLock(r);
  }

  stepRingOfFighterRopesForSlot(r) {
    const p = r.sim;
    const touched = Boolean(p.lastRopeContact);
    p.lastRopeContact = false;
    if (!this.world?.isRingOfFighter || r.dead || r.voidDefeat || this.combat.completed || this.settledEnded) return;
    if (!touched && !this.world.ringRopeContact?.(p.x, p.y, p.z, p.radius)) return;
    const curGroup = r.playerReaction ? r.playerReaction.group : p.group;
    const isProtected = r.playerProtectionUntil > this.elapsedSec + 1e-9;
    const hazard = nativeRingOfFighterRopeHazard({
      rule: this.rule,
      mapId: this.bundle?.sectorData?.id ?? this.mapWireId,
      group: curGroup,
      protected: isProtected,
      facing: p.facing,
      maxHp: r.maxHp,
    });
    if (!hazard) return;
    const damage = Math.max(0, hazard.damage);
    if (damage > 0) r.hp = Math.max(0, r.hp - damage);
    if (r.hp === 0) {
      r.dead = true;
      r.lastDeathReason = 0;
      if (this.rule !== 2) {
        r.deaths++;
        this.reportRoomHitInfo();
      }
    }
    this.grantTransformCharge(r, 'incoming');
    this.setPlayerReactionHeading(r, hazard.reactionGroup, hazard.headingOctant);
    this.pendingEvents.push({
      type: 'player-hit',
      targetSlot: r.slot,
      sourceSlot: -1,
      hazard: true,
      damage,
      hp: r.hp,
      reaction: hazard.reactionGroup,
      heading: hazard.headingOctant,
      x: p.x,
      y: p.y,
      z: p.z,
    });
  }

  stepDynamicObjectsForSlot(r) {
    if (r.dead || r.voidDefeat || this.combat.completed) return;
    const p = r.sim;
    if (p.attachedDynamicPlatform && (!r.playerReaction || (p.grounded && !PLAYER_RECOIL.includes(r.playerReaction.group)))) {
      const carry = this.world?.dynamicPlatformCarry?.(p.attachedDynamicPlatform, p.x, p.z, p.radius, p._attachedDynFramePos);
      if (carry?.inside && p.applyDynamicPlatformCarry?.(carry)) {
        if (p.grounded) {
          if ([4, 5, 6, 11, 12, 13, 76].includes(p.group)) {
            p.lastLandedGroup = p.group;
            p.airAttackUsed = false;
            p.setGroup(0);
          } else if (p.group === 59 || p.group === 63) {
            p.skillFlight = false;
            p.setGroup(p.group === 59 ? 60 : 64);
          }
        }
        return;
      }
      p.attachedDynamicPlatform = null;
      p._attachedDynFramePos = null;
    }
    const contact = this.world?.evaluateDynamicObjectContact?.(p.x, p.y, p.z, p.radius);
    if (!contact) return;
    if (contact.kind === 'platform' && !r.playerReaction) {
      if (contact.object?.mode === 1) {
        const jumping = p.jumpFlight || p.skillFlight || [4, 5, 6, 11, 12, 13, 59, 63, 76].includes(p.group);
        if (p.grounded || jumping || p.vy <= 0) {
          p.attachedDynamicPlatform = { slot: contact.object.slot, boneLower: contact.boneLower, frame: -1 };
          p.applyDynamicPlatformCarry?.({
            slot: contact.object.slot,
            boneLower: contact.boneLower,
            frame: contact.frame,
            platformY: contact.platformY,
            prevPlatformY: contact.prevPlatformY ?? contact.platformY,
            dx: contact.dx ?? 0,
            dy: contact.dy ?? 0,
            dz: contact.dz ?? 0,
            inside: true,
          });
          if (p.grounded) {
            if ([4, 5, 6, 11, 12, 13, 76].includes(p.group)) {
              p.lastLandedGroup = p.group;
              p.airAttackUsed = false;
              p.setGroup(0);
            } else if (p.group === 59 || p.group === 63) {
              p.skillFlight = false;
              p.setGroup(p.group === 59 ? 60 : 64);
            }
          }
        }
      } else if (p.vy <= 0 && !(p.group >= 4 && p.group <= 6) && ![11, 12, 13, 76].includes(p.group)) {
        p.attachedDynamicPlatform = { slot: contact.object.slot, boneLower: contact.boneLower, frame: contact.frame };
        p._attachedDynFramePos = contact.framePos ?? null;
        p.y = contact.platformY;
        p.vy = 0;
        p.grounded = true;
      }
      return;
    }
    if (contact.kind === 'hazard') {
      const g = r.playerReaction ? r.playerReaction.group : p.group;
      if ([17, 18, 19].includes(g) || this.elapsedSec + 1e-9 < r.playerProtectionUntil) return;
      if (r.debugCheats?.infiniteHp) {
        r.hp = r.maxHp;
        return;
      }
      const damage = Math.max(1, Math.trunc(r.maxHp / 12));
      const dir = nativeFacingDirection(p.x - contact.boneX, p.z - contact.boneZ, false);
      const heading = contact.heading ?? (dir < 0 ? 0 : (dir + 4) & 7);
      r.hp = Math.max(0, r.hp - damage);
      if (r.hp === 0) {
        r.dead = true;
        r.lastDeathReason = 0;
        if (this.rule !== 2) {
          r.deaths++;
          this.reportRoomHitInfo();
        }
      }
      this.grantTransformCharge(r, 'incoming');
      const reaction = r.dead ? 17 : (contact.reaction ?? 17);
      this.setPlayerReactionHeading(r, reaction, heading);
      this.pendingEvents.push({
        type: 'player-hit',
        targetSlot: r.slot,
        sourceSlot: -1,
        hazard: true,
        damage,
        hp: r.hp,
        reaction,
        heading,
        x: p.x,
        y: p.y,
        z: p.z,
      });
    }
  }

  resolvePlayerAttacks(r, dt) {
    if (r.dead || this.combat.completed || r.playerReaction) return;
    const p = r.sim;
    const model = this.getPlayerModel(r);
    if ([FIELD_GUN_ACTION, 27, 28, 29].includes(p.group)) return;
    const f = clipFrame(model, p);
    const meta = model?.motion?.frameMetadata?.[f]?.[0];
    if (!meta) return;

    const rewindTick = this.lagComp.resolveRewindTick(r.renderTick || this.tick, this.tick);
    const targets = [];
    for (const enemy of this.combat.enemies) {
      if (enemy.active && enemy.hp > 0) targets.push({ kind: 'enemy', id: enemy.id, actor: enemy, model: enemy.model });
    }
    if (this.rule === 0 || this.rule === 1 || this.rule === 3) {
      for (const other of this.players.values()) {
        if (other.slot !== r.slot && !other.dead && other.hp > 0) {
          targets.push({
            kind: 'player',
            id: other.slot,
            actor: other.sim,
            runtime: other,
            resolveModel: pose => this.getPlayerModelForForm(other, pose.transformed, pose.alternateModel),
          });
        }
      }
    }

    const npcHits = [];
    const playerHits = [];
    const orderedEnemies = this.combat.enemies.toSorted((a, b) => a.id - b.id);
    const orderedPlayers = this.orderedPlayers();
    this.lagComp.withRewoundEntities(rewindTick, targets, () => {

      // 1. Player vs NPCs (ascending id)
      for (const enemy of orderedEnemies) {
        if (r.playerHits.has(enemy.id)) continue;
        if (!this.canSlotStrikeEnemy(r, enemy)) continue;
        if (!enemy.model?.motion?.groups?.[enemy.group]) continue;
        if (!sweptAttackHit(model, p, enemy.model, enemy, dt)) continue;
        r.playerHits.add(enemy.id);
        const { x, y, z, group, facing } = enemy;
        npcHits.push({ enemy, contactPose: { x, y, z, group, facing } });
      }

      // 2. Player vs Opponent Players (PvP & Base, ascending slot)
      if (this.rule === 0 || this.rule === 1 || this.rule === 3) {
        for (const other of orderedPlayers) {
          if (other.slot === r.slot || r.playerHits.has('p:' + other.slot)) continue;
          if (!this.canSlotStrikePlayer(r, other)) continue;
          const otherModel = this.getPlayerModel(other);
          if (!otherModel?.motion?.groups?.[other.sim.group] || !sweptAttackHit(model, p, otherModel, other.sim, dt)) continue;
          r.playerHits.add('p:' + other.slot);
          const { x, y, z, group, facing } = other.sim;
          playerHits.push({ other, contactPose: { x, y, z, group, facing } });
        }
      }
    });
    // Pose restoration would erase a reaction's animation, facing and frame
    // reset. Resolve the strike on the live actor after the contact test.
    for (const { enemy, contactPose } of npcHits) this.applySlotStrikeEnemy(r, enemy, { contactPose });
    for (const { other, contactPose } of playerHits) this.applySlotStrikePlayer(r, other, null, contactPose);

    // 3. Pushable objects & Conveyor switches
    if (this.world?.pushableObjects?.length) {
      const facingDx = -Math.sin(p.facing), facingDz = -Math.cos(p.facing);
      const reach = model.motion.radius * 1.2 + 55;
      const probeX = p.x + facingDx * reach * 0.5, probeZ = p.z + facingDz * reach * 0.5, probeR = p.radius + reach * 0.5;
      const attackBase = nativeSectorAttackBase(r.character, p.group, { fields: Array(15).fill('0') }, { transformed: r.transformed, scale: 1 });
      const strikeDamage = nativeActiveSkillDamage(attackBase, p.group, p.activeSkillFlags);
      for (const obj of this.world.pushableObjects) {
        const hitKey = 'pushable:' + obj.instanceIndex;
        if (r.playerHits.has(hitKey)) continue;
        const wb = this.world.pushableWorldBounds(obj);
        if (p.y > wb.maxY + SETTINGS.stepHeight) continue;
        const nearX = Math.max(wb.minX, Math.min(probeX, wb.maxX));
        const nearZ = Math.max(wb.minZ, Math.min(probeZ, wb.maxZ));
        if (Math.hypot(probeX - nearX, probeZ - nearZ) > probeR) continue;
        r.playerHits.add(hitKey);
        const pushed = this.world.hitPushableObject(obj.instanceIndex, facingDx, facingDz, strikeDamage);
        if (pushed) {
          this.pendingEvents.push({
            type: 'pushable-hit',
            slot: r.slot,
            instanceIndex: pushed.instanceIndex,
            crashSound: pushed.cfg.crashSound,
            x: pushed.x,
            y: pushed.y,
            z: pushed.z,
          });
        }
      }
    }

    if (this.world?.conveyor?.switchGroup === 0) {
      const types = WEAPON_REF_TYPES[meta];
      if (types) {
        const points = model.motion.references
          .filter(ref => types.includes(ref.type))
          .flatMap(ref => [...worldReference(model, p, ref, true), ...worldReference(model, p, ref)]);
        const control = this.world.conveyor.switches.find(({ volumes }) =>
          volumes.some(vol => p.y + 50 < vol.height && points.some(([x, y, z]) => containsVolume(vol, x, z, 0, y)))
        );
        if (control) {
          const dir = this.world.conveyor.direction === 1 ? 2 : this.world.conveyor.direction === 2 ? 1 : control.resource - 1;
          this.world.activateConveyor(dir);
        }
      }
    }
  }

  canSlotStrikeEnemy(r, enemy, { isFieldGun = false } = {}) {
    const stats = enemy.definition.combat;
    if (enemy.team === 3 || !enemy.active || enemy.hp <= 0 || enemy.protectionActive || stats.damageImmunity === 1 || [22, 39].includes(enemy.group)) return false;
    if (this.combat.isFriendlyBaseActor(enemy, r.slot, r.position)) return false;
    if (!stats.hitDuringRecovery && [17, 18, 19, 20, 21].includes(enemy.group)) return false;
    if (!isFieldGun && stats.hitImmunityDirections) {
      const attacker = nativeFacingDirection(-Math.sin(r.sim.facing), -Math.cos(r.sim.facing));
      const defender = nativeFacingDirection(-Math.sin(enemy.facing), -Math.cos(enemy.facing));
      const relative = (defender - attacker + 8) % 8;
      if (stats.hitImmunityDirections[HIT_IMMUNITY_OFFSETS.indexOf(relative)]) return false;
    }
    return true;
  }

  applySlotStrikeEnemy(r, enemy, { fieldGunHeading = null, fieldGunDamage = 0, contactPose = null } = {}) {
    const p = r.sim;
    const model = this.getPlayerModel(r);
    const isFieldGun = fieldGunHeading !== null;

    let damage = fieldGunDamage;
    let critical = false;
    if (!isFieldGun) {
      const res = computePlayerNpcStrike({
        character: r.character,
        player: p,
        playerModel: model,
        transformed: r.transformed,
        damageScales: r.damageScales,
        enemy: contactPose ? { ...enemy, ...contactPose } : enemy,
        random: this.rng,
      });
      if (res.blocked) {
        if (res.counter) {
          r.playerHits.delete(enemy.id);
          this.combat.setAction(enemy, 'attack', 37);
        } else {
          this.combat.receiveNpcGuardPushback(enemy);
        }
        return;
      }
      damage = res.damage;
      critical = res.critical;
    }

    const recent = nativeEnemyRecentAttackerCount(enemy.recentHitTimes, Math.floor(this.elapsedSec * 1000 + 1e-6));
    if (!isFieldGun && nativeEnemyDeferredRecoveryRequested(p.group, enemy.group, recent, p.group === 35)) {
      this.combat.requestEnemyRecovery(enemy);
    }

    const airborne = [4, 5, 6, 11, 12, 13].includes(enemy.group);
    const baseY = enemy.recoil?.baseY ?? enemy.flight?.baseY ?? enemy.y;
    const groundY = enemy.recoil?.groundY ?? enemy.flight?.groundY ?? enemy.y;
    if (enemy.fleeing) { enemy.engaged = false; enemy.navigationBlocked = false; }
    const sectorClassMult = resolveClassOverride(this.classOverrides, r.character?.type)?.damageMultiplier ?? 1;
    if (this.rule === 2 && ((this.serverConfig.playerDamageMultiplier ?? 1) !== 1 || sectorClassMult !== 1) && damage > 0) {
      damage = Math.max(1, Math.round(damage * (this.serverConfig.playerDamageMultiplier ?? 1) * sectorClassMult));
    }
    if (r.debugCheats?.oneHitKill && enemy.hp > 0) damage = Math.max(damage, enemy.hp);
    if (this.moduleHost?.hasMatchHooks?.()) {
      damage = this.moduleHost.runModifyPlayerDamage({
        ...this.buildMatchHookContext(),
        attacker: r,
        enemy,
        damage,
        critical,
        isFieldGun,
      });
    }
    const lifeBefore = enemy.hp;
    enemy.hp = Math.max(0, enemy.hp - damage);
    enemy.flash = 0.12;
    this.combat.enemyExpandedTargetRadius = true;

    this.recordPlayerHitScore(r, this.npcScoreLevel(enemy, r.level), damage, {
      isNpc: true,
      isFieldGun,
      enemy,
    });
    this.grantTransformCharge(r, 'outgoing');

    const flinch = isFieldGun ? damage <= lifeBefore : !critical && [7, 8, 9, 34].includes(p.group) && !airborne && enemy.hp > 0;
    const group = flinch ? (isFieldGun || nativeRandMod(this.rng, 2) !== 0 ? 15 : 16) : critical ? 19 : !isFieldGun && r.transformed ? 18 : 17;
    if (!isFieldGun && p.group === 34 && !airborne) {
      this.pendingEvents.push({ type: 'label', slot: r.slot, labelCode: 10 });
    } else if (critical) {
      this.pendingEvents.push({ type: 'label', slot: r.slot, labelCode: 3 });
    }
    if (flinch) {
      enemy.staggerHitCounts.set(r.slot, nativeEnemyStaggerCount(enemy.staggerHitCounts.get(r.slot)));
      enemy.recentHitTimes.set(r.slot, Math.floor(this.elapsedSec * 1000 + 1e-6) >>> 0);
    }
    if (enemy.hp === 0 && [17, 18, 19, 26].includes(group)) enemy.lethalRecoilApplied = true;
    const hitPoint = contactPose ?? enemy;
    const radial = !isFieldGun && [57, 58, 59, 60].includes(p.group) ? nativeFacingDirection(p.x - hitPoint.x, p.z - hitPoint.z) : -1;
    const hit = isFieldGun ? (fieldGunHeading + 4) % 8 : radial !== -1 ? radial : (nativeFacingDirection(-Math.sin(p.facing), -Math.cos(p.facing)) + 4) % 8;

    if (enemy.isBaseObjective) {
      if (enemy.hp === 0) this.combat.setAction(enemy, 'dying', 17);
      enemy.push = null; enemy.flight = null; enemy.recoil = null;
      if (enemy.baseTeam) {
        this.pendingEvents.push({ type: 'base-warning', team: enemy.baseTeam, id: enemy.id });
      }
    } else {
      this.combat.setAction(enemy, enemy.hp === 0 ? 'dying' : flinch ? 'flinch' : 'hurt', group);
      if (!enemy.fixedGate && !enemy.fixedFacing) enemy.facing = DIRECTION_ANGLES[hit];
      enemy.push = DIRECTIONS[hit].map(v => -v);
      if (flinch) {
        enemy.flinchSlide = !isFieldGun && p.actionDirection.some(v => v !== 0);
        enemy.flinchDirection = hit;
      }
      enemy.recoil = flinch ? null : { baseY, groundY };
      enemy.flight = null;
      enemy.jumpDecision = true;
    }

    this.pendingEvents.push({
      type: 'enemy-hit',
      id: enemy.id,
      sourceSlot: r.slot,
      damage,
      hp: enemy.hp,
      reaction: group,
      critical,
      ...(isFieldGun ? { projectile: true } : this.actorAttackCue(model, p)),
      x: enemy.x,
      y: enemy.y,
      z: enemy.z,
    });

    if (enemy.hp === 0) {
      this.handleNpcDefeat(enemy, { killerSlot: r.slot });
    }
  }

  canSlotStrikePlayer(attacker, defender) {
    if (!defender || defender.disconnected || defender.dead || defender.confirmedDown || defender.hp <= 0) return false;
    if (this.elapsedSec + 1e-9 < defender.playerProtectionUntil) return false;
    const g = defender.playerReaction ? defender.playerReaction.group : defender.sim.group;
    if ([17, 18, 19, 20, 21, 22, 23, 24, 26, 36, 41].includes(g)) return false;
    return this.playerTeam(attacker.slot, attacker.position) !== this.playerTeam(defender.slot, defender.position);
  }

  applySlotStrikePlayer(attacker, defender, guardingOverride = null, contactPose = defender.sim) {
    const tracker = attacker.pvpLightHits.get(defender.slot);
    const prevHits = tracker && this.elapsedSec <= tracker.expiresAt ? tracker.count : 0;
    // Rewind contact geometry. Resolve the defense from the defender's
    // current acknowledged inputs, independent of the attacker's render tick.
    const defGroup = defender.playerReaction?.group ?? defender.sim.group;
    const result = computePlayerPvpStrike({
      attackerChar: attacker.character,
      attackerSim: attacker.sim,
      attackerTransformed: attacker.transformed,
      defenderState: {
        x: contactPose.x,
        y: contactPose.y,
        z: contactPose.z,
        facing: defender.sim.facing,
        group: defGroup,
        transformed: defender.transformed,
        hp: defender.hp,
        transDefense: defender.character.transDefense ?? defender.character.transBotDefense ?? 0,
        guardReduction: defender.character.guardReduction ?? 0,
        evade: defender.character.evade ?? 0,
        passiveA8: Boolean(defender.character.passiveA8 ?? [0x3d3014, 0x3d302f, 0x3d3032].includes(defender.character.equipment?.[11])),
      },
      damageScales: { outgoing: 1 },
      random: this.rng,
      pvpLightHits: prevHits,
      defenderGuardingOverride: guardingOverride,
    });

    if (result.guarded) {
      if (result.counterGuard) {
        const guardCue = this.playerGuardCue(defender);
        this.beginSlotCounterGuard(defender);
        this.pendingEvents.push({ type: 'counter-guard', targetSlot: defender.slot, sourceSlot: attacker.slot, hp: defender.hp, damage: 0, ...guardCue, x: defender.sim.x, y: defender.sim.y, z: defender.sim.z });
      } else {
        const guardCue = this.playerGuardCue(defender);
        if (defender.debugCheats?.infiniteHp) {
          defender.hp = defender.maxHp;
          defender.sim.beginGuardImpact();
          this.pendingEvents.push({ type: 'pvp-guard-hit', targetSlot: defender.slot, sourceSlot: attacker.slot, hp: defender.hp, damage: 0, ...guardCue, x: defender.sim.x, y: defender.sim.y, z: defender.sim.z });
          return;
        }
        defender.hp = Math.max(0, defender.hp - result.chip);
        defender.sim.beginGuardImpact();
        if (result.chip > 0) {
          defender.lastAttackerSlot = attacker.slot;
          this.recordPlayerHitScore(attacker, defender.level, result.chip);
        }
        if (result.chip > 0 && defender.hp === 0) {
          defender.dead = true;
          defender.deathClipComplete = false;
          defender.lastDeathReason = 0;
          defender.deaths++;
          attacker.kills++;
          this.setPlayerReactionHeading(defender, 17, result.heading);
          this.pendingEvents.push({ type: 'pvp-kill', killerSlot: attacker.slot, victimSlot: defender.slot });
          this.reportRoomHitInfo();
        }
        this.pendingEvents.push({ type: 'pvp-guard-hit', targetSlot: defender.slot, sourceSlot: attacker.slot, hp: defender.hp, damage: result.chip, ...guardCue, x: defender.sim.x, y: defender.sim.y, z: defender.sim.z });
      }
      return;
    }

    // 0x48a530:361-371: PvP melee evade plays action 36 + label 5 with 0 damage.
    if (result.evaded) {
      this.setPlayerReactionHeading(defender, 36, result.heading);
      this.pendingEvents.push({
        type: 'player-evade',
        targetSlot: defender.slot,
        sourceSlot: attacker.slot,
        reaction: 36,
        heading: result.heading,
        avoidedDamage: 0,
        hp: defender.hp,
        x: defender.sim.x,
        y: defender.sim.y,
        z: defender.sim.z,
      });
      return;
    }

    if (defender.debugCheats?.infiniteHp) {
      defender.hp = defender.maxHp;
      return;
    }
    const pvpClassMult = resolveClassOverride(this.classOverrides, attacker.character?.type)?.damageMultiplier ?? 1;
    const pvpBaseDamage = ((this.serverConfig.pvpPlayerDamageMultiplier ?? 1) !== 1 || pvpClassMult !== 1) && result.damage > 0
      ? Math.max(1, Math.round(result.damage * (this.serverConfig.pvpPlayerDamageMultiplier ?? 1) * pvpClassMult))
      : result.damage;
    let strikeDamage = attacker.debugCheats?.oneHitKill && defender.hp > 0
      ? Math.max(pvpBaseDamage, defender.hp)
      : pvpBaseDamage;
    if (this.moduleHost?.hasMatchHooks?.()) {
      strikeDamage = this.moduleHost.runModifyPvpDamage({
        ...this.buildMatchHookContext(),
        attacker,
        defender,
        damage: strikeDamage,
      });
    }
    const nextHp = Math.max(0, defender.hp - strikeDamage);
    defender.hp = nextHp;
    if (strikeDamage > 0) {
      defender.lastAttackerSlot = attacker.slot;
      this.recordPlayerHitScore(attacker, defender.level, strikeDamage);
      this.grantTransformCharge(attacker, 'outgoing');
      this.grantTransformCharge(defender, 'incoming');
    }
    if (result.nextLightHits > 0) {
      attacker.pvpLightHits.set(defender.slot, { count: result.nextLightHits, expiresAt: this.elapsedSec + 1.0 });
    } else {
      attacker.pvpLightHits.delete(defender.slot);
    }

    // 0x48a530:408-414 + 0x5dfcc7: Stun-Attack (group 35) applies heavy knockdown
    // (17/18/19) AND sets deferredRecoveryAction = 30 (+0x920 = 1) so the victim
    // plays 17/18/19 -> 20 -> 21 -> 30 instead of skipping knockback.
    if (result.stunApplied && nextHp > 0 && defGroup !== 30) {
      defender.deferredRecoveryAction = 30;
    }
    const appliedReaction = (nextHp <= 0 && ![17, 18, 19, 26, 41].includes(result.reactionGroup))
      ? 17
      : result.reactionGroup;
    this.setPlayerReactionHeading(defender, appliedReaction, result.heading, { slide: result.slide });
    if (result.critical) {
      this.pendingEvents.push({ type: 'label', slot: attacker.slot, labelCode: 3 });
    } else if (result.guardCrushed) {
      this.pendingEvents.push({ type: 'label', slot: attacker.slot, labelCode: 10 });
    }

    this.pendingEvents.push({
      type: 'player-hit',
      targetSlot: defender.slot,
      sourceSlot: attacker.slot,
      damage: strikeDamage,
      critical: Boolean(result.critical),
      hp: defender.hp,
      reaction: appliedReaction,
      heading: result.heading,
      slide: result.slide,
      ...this.actorAttackCue(this.getPlayerModel(attacker), attacker.sim),
      x: defender.sim.x,
      y: defender.sim.y,
      z: defender.sim.z,
    });

    if (defender.hp <= 0) {
      defender.deaths++;
      attacker.kills++;
      defender.dead = true;
      defender.deathClipComplete = false;
      defender.lastDeathReason = 0;
      this.pendingEvents.push({ type: 'pvp-kill', killerSlot: attacker.slot, victimSlot: defender.slot });
      this.reportRoomHitInfo();
    }
  }

  handleEnemyPlayerHit(pl, enemy, special) {
    const r = this.players.get(pl.slot);
    if (!r || r.dead) return null;
    if (r.debugCheats?.infiniteHp) {
      r.hp = r.maxHp;
      return null;
    }

    const specialBypass = special?.forceContact === true;
    if (this.elapsedSec + 1e-9 < r.playerProtectionUntil && !specialBypass) return null;

    const nowMs = Math.floor(this.elapsedSec * 1000 + 1e-6) >>> 0;
    const hitDir = (nativeFacingDirection(-Math.sin(enemy.facing), -Math.cos(enemy.facing)) + 4) & 7;
    const targetGroup = pl.group;
    const hitCount = (r.hitCounts.get(enemy.id) ?? 0) + 1;
    r.hitCounts.set(enemy.id, hitCount);

    const impact = special?.impact ?? enemy.definition.combat.impactType ?? 0;
    const baseRawDamage = this.combat.incomingDamage(enemy, { character: r.character, transformed: r.transformed, damageScales: r.damageScales });
    const meleeDmgMult = this.rule === 2 ? (enemy._damageMultiplier ?? this.serverConfig.enemyDamageMultiplier) : 1;
    const rawDamage = this.rule === 2 && meleeDmgMult !== 1
      ? Math.max(0, Math.round(baseRawDamage * meleeDmgMult))
      : baseRawDamage;
    const guardDir = nativeFacingDirection(-Math.sin(pl.facing), -Math.cos(pl.facing));
    const front = [28, 31].includes(targetGroup) && r.sim.grounded && (
      guardDir === hitDir || guardDir === ((hitDir + 7) & 7) || guardDir === ((hitDir + 1) & 7)
    );
    const bypass = impact === 3 || specialBypass;
    const lightBranch = [7, 8, 9].includes(enemy.group) && hitCount < 6;

    const ownerCandidate = (this.rule !== 2 && Number.isInteger(enemy?.ownerSlot)) ? this.players.get(enemy.ownerSlot) : null;
    const hostileOwner = ownerCandidate && this.playerTeam(ownerCandidate.slot, ownerCandidate.position) !== this.playerTeam(r.slot, r.position)
      ? ownerCandidate : null;

    if (front && !bypass && r.hp > rawDamage) {
      r.hitCounts.set(enemy.id, 0);
      if (targetGroup === 31 && !r.transformed) {
        const guardCue = this.playerGuardCue(r);
        this.beginSlotCounterGuard(r);
        this.pendingEvents.push({ type: 'counter-guard', targetSlot: r.slot, npcId: enemy.id, hp: r.hp, damage: 0, ...guardCue, x: r.sim.x, y: r.sim.y, z: r.sim.z });
      } else {
        const packetDamage = nativeGuardPacketDamage(rawDamage, r.damageScales.incoming);
        const chip = Math.max(0, nativeGuardDamage(packetDamage, r.character.guardReduction ?? 0));
        r.hp = Math.max(0, r.hp - chip);
        r.sim.beginGuardImpact();
        if (chip > 0 && hostileOwner) {
          r.lastAttackerSlot = hostileOwner.slot;
          if (this.rule === 3) {
            const mercLevel = this.npcScoreLevel(enemy, hostileOwner.level);
            const delta = nativeHitScoreDelta(chip, nativeHitScoreLevelFactor(mercLevel, r.level), 1.0);
            hostileOwner.mercHitScore = Math.fround(hostileOwner.mercHitScore + delta);
            this.syncSlotHitCredit(hostileOwner);
          }
        }
        if (r.hp === 0) {
          r.dead = true;
          r.deathClipComplete = false;
          r.lastDeathReason = 0;
          this.setPlayerReactionHeading(r, 17, hitDir);
          if (this.rule !== 2) {
            r.deaths++;
            this.reportRoomHitInfo();
          }
        }
        this.pendingEvents.push({ type: 'guard', targetSlot: r.slot, npcId: enemy.id, damage: chip, hp: r.hp, ...this.playerGuardCue(r), x: r.sim.x, y: r.sim.y, z: r.sim.z });
      }
      return 'guard';
    }

    let damage = Math.max(1, rawDamage);
    if (this.moduleHost?.hasMatchHooks?.()) {
      damage = this.moduleHost.runModifyEnemyDamage({
        ...this.buildMatchHookContext(),
        player: r,
        source: enemy,
        damage,
      });
    }
    if (!r.transformed && !(front && !bypass) && !lightBranch && !specialBypass && targetGroup !== 30 &&
        nativeRandMod(this.rng, 1000) < (r.character.evade ?? 0)) {
      r.hitCounts.set(enemy.id, 0);
      this.setPlayerReactionHeading(r, 36, hitDir);
      this.pendingEvents.push({
        type: 'player-evade',
        targetSlot: r.slot,
        id: enemy.id,
        reaction: 36,
        heading: hitDir,
        avoidedDamage: damage,
        hp: r.hp,
        x: r.sim.x,
        y: r.sim.y,
        z: r.sim.z,
      });
      return 'evade';
    }

    const generalReaction = !(front && !bypass) && !lightBranch && targetGroup !== 30;
    const recentAttackers = generalReaction ? nativePlayerRecentNpcHitCount(r.recentNpcHits, nowMs) : 0;
    const earlyFinisher = generalReaction && enemy.group === 40 &&
      nativeEnemyFinisher40UsesFlinch(enemy.model.motion, clipFrame(enemy.model, enemy));
    const lightFlinch = lightBranch && r.hp > damage && !AIR_HIT_GROUPS.includes(targetGroup) && targetGroup !== 30;
    if ((!earlyFinisher && !lightFlinch && impact === 4 && targetGroup !== 30) || recentAttackers > 1) {
      r.recentNpcHits.clear();
      r.deferredRecoveryAction = 30;
    }

    const flinchRequested = earlyFinisher || lightFlinch;
    const passiveA8 = Boolean(r.character.passiveA8 ?? [0x3d3014, 0x3d302f, 0x3d3032].includes(r.character.equipment?.[11]));
    const flinchGroup = flinchRequested
      ? nativePlayerHitReactionGroup(0, { passiveA8, transformed: r.transformed, randomBit: nativeRandMod(this.rng, 2) })
      : 0;
    r.hp = Math.max(0, r.hp - damage);
    if (damage > 0 && hostileOwner) {
      r.lastAttackerSlot = hostileOwner.slot;
      if (this.rule === 3) {
        const mercLevel = this.npcScoreLevel(enemy, hostileOwner.level);
        const delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(mercLevel, r.level), 1.0);
        hostileOwner.mercHitScore = Math.fround(hostileOwner.mercHitScore + delta);
        this.syncSlotHitCredit(hostileOwner);
      }
    }
    this.grantTransformCharge(r, 'incoming');

    let reaction = targetGroup === 30 ? 17 : (IMPACT_REACTION[impact] ?? 17);
    if (flinchRequested) reaction = r.hp === 0 ? 17 : flinchGroup;
    if (enemy.id >= 0 && enemy.id < 128) r.recentNpcHits.set(enemy.id, nowMs);
    if (reaction !== 15 && reaction !== 16 && reaction !== 71) {
      r.hitCounts.clear();
      if ((generalReaction && !earlyFinisher) || (!(front && !bypass) && lightBranch && AIR_HIT_GROUPS.includes(targetGroup))) {
        enemy.comboStage = 0;
        enemy.engaged = false;
      }
    }
    this.setPlayerReactionHeading(r, reaction, hitDir);

    if (r.hp <= 0) {
      r.dead = true;
      r.deathClipComplete = false;
      r.lastDeathReason = 0;
      if (this.rule !== 2) {
        if (this.rule === 3) r.deaths++;
        this.reportRoomHitInfo();
      }
    }

    this.pendingEvents.push({
      type: 'npc-player-hit',
      targetSlot: r.slot,
      npcId: enemy.id,
      damage,
      hp: r.hp,
      reaction,
      heading: hitDir,
      ...this.actorAttackCue(enemy.model, enemy),
      x: r.sim.x,
      y: r.sim.y,
      z: r.sim.z,
    });
    return 'hit';
  }

  handleBulletPlayerHit(pl, shot) {
    const r = this.players.get(pl.slot);
    if (!r || r.dead) return;
    const { damage: rawBulletDamage, evaded, guarded, heading, hit, transformed } = this.combat.resolveMonsterBulletPlayerImpact(shot, pl, {
      character: r.character,
      transformed: r.transformed,
      passiveB0: r.character.passiveB0 ?? (r.character.equipment?.[11] === 0x3d3016),
      random: this.rng,
    });
    const shooter = this.combat?.enemies?.find(e => e.id === shot.shooterId) ?? null;
    const bulletDmgMult = this.rule === 2 ? (shooter?._damageMultiplier ?? this.serverConfig.enemyDamageMultiplier) : 1;
    let damage = this.rule === 2 && bulletDmgMult !== 1
      ? Math.max(0, Math.round(rawBulletDamage * bulletDmgMult))
      : rawBulletDamage;
    if (this.moduleHost?.hasMatchHooks?.()) {
      damage = this.moduleHost.runModifyEnemyDamage({
        ...this.buildMatchHookContext(),
        player: r,
        source: shooter ?? shot,
        damage,
        projectile: true,
      });
    }
    const { x, y, z } = r.sim;
    if (evaded) {
      this.setPlayerReactionHeading(r, 36, heading);
      this.pendingEvents.push({ type: 'player-evade', targetSlot: r.slot, id: shot.shooterId, reaction: 36, heading, avoidedDamage: shot.damage, hp: r.hp, x, y, z });
      return { state: 2 };
    }
    if (r.debugCheats?.infiniteHp) {
      r.hp = r.maxHp;
      return { state: 2 };
    }
    r.hp = Math.max(0, r.hp - damage);
    const ownerSlot = Number.isInteger(shooter?.ownerSlot) ? shooter.ownerSlot : shot.ownerSlot;
    const ownerCandidate = (this.rule !== 2 && Number.isInteger(ownerSlot)) ? this.players.get(ownerSlot) : null;
    const hostileOwner = ownerCandidate && this.playerTeam(ownerCandidate.slot, ownerCandidate.position) !== this.playerTeam(r.slot, r.position)
      ? ownerCandidate : null;
    if (damage > 0 && hostileOwner) {
      r.lastAttackerSlot = hostileOwner.slot;
      if (this.rule === 3) {
        const mercLevel = this.npcScoreLevel(shooter, hostileOwner.level);
        const delta = nativeHitScoreDelta(damage, nativeHitScoreLevelFactor(mercLevel, r.level), 1.0);
        hostileOwner.mercHitScore = Math.fround(hostileOwner.mercHitScore + delta);
        this.syncSlotHitCredit(hostileOwner);
      }
    }
    this.grantTransformCharge(r, 'incoming');
    const reaction = hit || r.hp === 0 ? (transformed ? 18 : 17) : undefined;
    if (reaction !== undefined) this.setPlayerReactionHeading(r, reaction, heading);
    if (r.hp <= 0) {
      r.dead = true;
      r.deathClipComplete = false;
      r.lastDeathReason = 0;
      if (this.rule !== 2) {
        r.deaths++;
        this.reportRoomHitInfo();
      }
    }
    this.pendingEvents.push({
      type: 'npc-player-hit',
      targetSlot: r.slot,
      npcId: shot.shooterId,
      projectile: true,
      guarded,
      damage,
      hp: r.hp,
      reaction,
      heading,
      x, y, z,
    });
    return { state: hit ? 1 : 2 };
  }

  stepFieldGunProjectiles(dt) {
    if (!this.fieldGunProjectiles.length || this.combat.completed) return;
    const authoredStep = authoredStepScale(dt);
    const survivors = [];
    for (const shot of this.fieldGunProjectiles) {
      shot.age += authoredStep;
      if (shot.state === 'impact') {
        shot.impactAge += authoredStep;
        if (shot.impactAge < shot.impactFrames) survivors.push(shot);
        continue;
      }
      const next = nativeEnemyBulletPosition(shot.origin, shot.direction, shot.speed, shot.age);
      const prev = shot.position;
      shot.position = next;
      shot.frame = Math.floor(shot.age + 1e-9);

      let hitAny = false;
      const orderedEnemies = this.combat.enemies.toSorted((a, b) => a.id - b.id);
      for (const enemy of orderedEnemies) {
        if (!enemy.active || enemy.hp <= 0 || [17, 18, 19, 20, 21, 22].includes(enemy.group)) continue;
        if (shot.hits?.has('e:' + enemy.id)) continue;
        const r = this.players.get(shot.ownerSlot);
        if (!r || this.combat.isFriendlyBaseActor(enemy, shot.ownerSlot, r.position)) continue;
        if (!this.canSlotStrikeEnemy(r, enemy, { isFieldGun: true })) continue;
        const collided = (shot.points?.length && enemy.model?.motion?.references?.some(ref => ref.type === 0))
          ? projectileSweepsBody(shot.points, shot.direction, prev, next, enemy.model, enemy)
          : segmentCylinderHit(prev, next, enemy.x, enemy.y + 35, enemy.z, enemy.model.motion.radius * enemy.scale / 2 + 12, 60);
        if (collided) {
          shot.hits?.add('e:' + enemy.id);
          const guarded = nativeFieldGunBlocked(enemy.group, nativeFacingDirection(-Math.sin(enemy.facing), -Math.cos(enemy.facing)), shot.heading);
          if (guarded) this.combat.receiveNpcGuardPushback(enemy);
          else this.applySlotStrikeEnemy(r, enemy, { fieldGunHeading: shot.heading, fieldGunDamage: shot.damage });
          hitAny = true;
        }
      }
      if (!hitAny && (this.rule === 0 || this.rule === 1 || this.rule === 3)) {
        const attacker = this.players.get(shot.ownerSlot);
        for (const other of this.orderedPlayers()) {
          if (other.slot === shot.ownerSlot || !attacker || !this.canSlotStrikePlayer(attacker, other)) continue;
          if (shot.hits?.has('p:' + other.slot)) continue;
          const otherModel = this.getPlayerModel(other);
          const collided = (shot.points?.length && otherModel?.motion?.references?.some(ref => ref.type === 0))
            ? projectileSweepsBody(shot.points, shot.direction, prev, next, otherModel, other.sim)
            : segmentCylinderHit(prev, next, other.sim.x, other.sim.y + 35, other.sim.z, other.sim.radius + 10, 60);
          if (collided) {
            shot.hits?.add('p:' + other.slot);
            const hitHeading = (shot.heading + 4) & 7;
            // FUN_00597110: evade -> guard (with chip) -> normal/B0/transformed unguarded hit.
            if (nativeRandMod(this.rng, 1000) < (other.character.evade ?? 0)) {
              this.setPlayerReactionHeading(other, 36, hitHeading);
              this.pendingEvents.push({
                type: 'player-evade',
                targetSlot: other.slot,
                sourceSlot: shot.ownerSlot,
                reaction: 36,
                heading: hitHeading,
                avoidedDamage: shot.damage,
                hp: other.hp,
                x: other.sim.x,
                y: other.sim.y,
                z: other.sim.z,
              });
              hitAny = true;
              break;
            }
            const defGroup = other.playerReaction ? other.playerReaction.group : other.sim.group;
            const guarded = nativePlayerFieldGunBlocked(defGroup, nativeFacingDirection(-Math.sin(other.sim.facing), -Math.cos(other.sim.facing)), shot.heading);
            if (guarded) {
              const guardCue = this.playerGuardCue(other);
              const chip = other.debugCheats?.infiniteHp
                ? 0
                : Math.max(0, nativeGuardDamage(shot.damage, other.character.guardReduction ?? 0));
              other.hp = other.debugCheats?.infiniteHp ? other.maxHp : Math.max(0, other.hp - chip);
              other.sim.beginGuardImpact();
              if (chip > 0) {
                other.lastAttackerSlot = attacker.slot;
                this.recordPlayerHitScore(attacker, other.level, chip, { isFieldGun: true });
              }
              if (chip > 0 && other.hp === 0) {
                other.dead = true;
                other.deathClipComplete = false;
                other.lastDeathReason = 0;
                other.deaths++;
                attacker.kills++;
                this.setPlayerReactionHeading(other, 17, hitHeading);
                this.pendingEvents.push({ type: 'pvp-kill', killerSlot: attacker.slot, victimSlot: other.slot });
                this.reportRoomHitInfo();
              }
              this.pendingEvents.push({ type: 'pvp-guard-hit', targetSlot: other.slot, sourceSlot: shot.ownerSlot, hp: other.hp, damage: chip, ...guardCue, x: other.sim.x, y: other.sim.y, z: other.sim.z });
            } else if (other.debugCheats?.infiniteHp) {
              other.hp = other.maxHp;
            } else {
              const fgClassMult = resolveClassOverride(this.classOverrides, attacker.character?.type)?.damageMultiplier ?? 1;
              const fgScaled = ((this.serverConfig.pvpPlayerDamageMultiplier ?? 1) !== 1 || fgClassMult !== 1) && shot.damage > 0
                ? Math.max(1, Math.round(shot.damage * (this.serverConfig.pvpPlayerDamageMultiplier ?? 1) * fgClassMult))
                : shot.damage;
              const dmg = attacker.debugCheats?.oneHitKill && other.hp > 0 ? Math.max(fgScaled, other.hp) : fgScaled;
              other.hp = Math.max(0, other.hp - dmg);
              if (dmg > 0) {
                other.lastAttackerSlot = attacker.slot;
                this.recordPlayerHitScore(attacker, other.level, dmg, { isFieldGun: true });
                this.grantTransformCharge(attacker, 'outgoing');
                this.grantTransformCharge(other, 'incoming');
              }
              const passiveB0 = Boolean(other.character.passiveB0 ?? (other.character.equipment?.[11] === 0x3d3016));
              const recoilSuppressed = nativePlayerBulletRecoilSuppressed({ passiveB0, transformed: other.transformed });
              const reaction = (other.hp === 0 || !recoilSuppressed) ? 17 : undefined;
              if (reaction !== undefined) this.setPlayerReactionHeading(other, reaction, hitHeading);
              if (other.hp === 0) {
                other.dead = true;
                other.deathClipComplete = false;
                other.lastDeathReason = 0;
                other.deaths++;
                attacker.kills++;
                this.pendingEvents.push({ type: 'pvp-kill', killerSlot: attacker.slot, victimSlot: other.slot });
                this.reportRoomHitInfo();
              }
              this.pendingEvents.push({
                type: 'player-hit',
                targetSlot: other.slot,
                sourceSlot: shot.ownerSlot,
                projectile: true,
                damage: dmg,
                hp: other.hp,
                reaction,
                heading: hitHeading,
                x: other.sim.x,
                y: other.sim.y,
                z: other.sim.z,
              });
            }
            hitAny = true;
            break;
          }
        }
      }

      const maxF = shot.geometry.groups[0] ?? 30;
      const terrain = this.combat?.enemyBulletTerrainHit
        ? this.combat.enemyBulletTerrainHit(prev, next)
        : nativeEnemyBulletTerrainHit(this.world, next, 0, prev);
      if (hitAny || terrain || shot.age + 1e-9 >= maxF) {
        shot.state = 'impact';
        shot.nativeState = hitAny ? 1 : terrain ? 2 : 3;
        shot.impactAge = 0;
        shot.impactFrames = Math.max(1, shot.geometry.groups[shot.nativeState] ?? 1);
      }
      survivors.push(shot);
    }
    this.fieldGunProjectiles = survivors;
  }

  handleNpcDefeat(enemy, { killerSlot, cleanup = false } = {}) {
    if (!enemy || enemy.id >= 128) return;
    if (this.moduleHost?.hasMatchHooks?.()) {
      this.moduleHost.runEnemyDefeat({
        ...this.buildMatchHookContext(),
        enemy,
        killerSlot,
        cleanup,
      });
    }
    if (this.rule !== 2) return;
    if (!cleanup && this.isFinalSectorBossEnemy(enemy)) {
      this.reportRoomHitInfo();
    }
    // Pick a connected GameConnection to report kill to ChannelServer
    const killerConn = Number.isInteger(killerSlot) ? this.getGameConnection(killerSlot) : null;
    const fallbackConn = [...this.players.keys()]
      .map(s => this.getGameConnection(s))
      .find(g => g?.connected && g.sector?.run === this.run);
    const reporter = killerConn?.sector?.run === this.run ? killerConn : fallbackConn;
    if (!reporter) return;
    const ownSlot = reporter.room?.ownSlot;
    if (!Number.isInteger(ownSlot)) return;
    reporter.reportSectorKill(this.run, enemy.id, enemy.monster, ownSlot).catch(() => {});
  }

  stepSharedPushables(dt) {
    const pushables = this.world?.pushableObjects;
    if (!pushables?.length) return;
    const ridingBySlot = new Map();
    for (const r of this.players.values()) {
      if (r.sim.grounded && !r.dead) {
        const riding = this.world.findRidingPushable?.(r.sim.x, r.sim.y, r.sim.z, r.sim.radius);
        if (riding) ridingBySlot.set(r.slot, riding);
      }
    }
    const { bounces } = this.world.stepPushableObjects(dt);
    for (const bounce of bounces) {
      this.pendingEvents.push({ type: 'pushable-bounce', crashSound: bounce.crashSound, x: bounce.x, y: bounce.y, z: bounce.z });
    }
    for (const r of this.players.values()) {
      if (r.dead || this.combat.completed) continue;
      const p = r.sim;
      const riding = ridingBySlot.get(r.slot);
      if (riding && (riding.dx || riding.dz)) {
        const nx = p.x + riding.dx, nz = p.z + riding.dz;
        const rideY = riding.y + riding.maxY;
        if (!this.world.blocked(nx, p.z, rideY, p.radius)) p.x = nx;
        if (!this.world.blocked(p.x, nz, rideY, p.radius)) p.z = nz;
        p.y = rideY;
      } else {
        const sep = this.world.resolvePushablePlayerOverlap?.(p.x, p.y, p.z, p.radius);
        if (sep) { p.x = sep.x; p.z = sep.z; }
      }
      const g = r.playerReaction ? r.playerReaction.group : p.group;
      if ([17, 18, 19, 26, 41].includes(g) || this.elapsedSec + 1e-9 < r.playerProtectionUntil) continue;
      for (const obj of pushables) {
        if (obj.speed <= obj.cfg.minSpeed) continue;
        const wb = this.world.pushableWorldBounds(obj);
        if (p.y >= wb.maxY - 4) continue;
        const nearX = Math.max(wb.minX, Math.min(p.x, wb.maxX));
        const nearZ = Math.max(wb.minZ, Math.min(p.z, wb.maxZ));
        if (Math.hypot(p.x - nearX, p.z - nearZ) > p.radius + 2) continue;
        if (r.debugCheats?.infiniteHp) {
          r.hp = r.maxHp;
          continue;
        }
        const raw = obj.cfg.defaultDmg + obj.speed * obj.cfg.speedDmg;
        const damage = Math.max(1, Math.trunc(r.transformed ? raw / 3 : raw));
        const awayDir = nativeFacingDirection(p.x - wb.cx, p.z - wb.cz, false);
        const heading = awayDir < 0 ? 0 : (awayDir + 4) & 7;
        r.hp = Math.max(0, r.hp - damage);
        if (r.hp === 0) {
          r.dead = true;
          r.deathClipComplete = false;
          r.lastDeathReason = 0;
          if (this.rule !== 2) {
            r.deaths++;
            this.reportRoomHitInfo();
          }
        }
        this.grantTransformCharge(r, 'incoming');
        this.setPlayerReactionHeading(r, 17, heading);
        this.pendingEvents.push({
          type: 'player-hit',
          targetSlot: r.slot,
          sourceSlot: -1,
          hazard: true,
          crashSound: obj.cfg.crashSound,
          damage,
          hp: r.hp,
          reaction: 17,
          heading,
          x: p.x,
          y: p.y,
          z: p.z,
        });
        break;
      }
    }
  }

  spawnArenaDropIfDue(dt) {
    if (!this.dropField || this.settledEnded || this.phase !== 'playing') return null;
    if (this.rule !== 0 && this.rule !== 1 && this.rule !== 3) return null;
    const isBase = this.rule === 3;
    const enabled = isBase ? this.sectorRates.baseDropsEnabled : this.sectorRates.battleDropsEnabled;
    const intervalSec = Math.max(1, Number(isBase ? this.sectorRates.baseDropIntervalSec : this.sectorRates.battleDropIntervalSec) || 20);
    const maxActive = Math.max(0, Math.trunc(Number(isBase ? this.sectorRates.baseDropMaxActive : this.sectorRates.battleDropMaxActive) || 0));
    if (!enabled || maxActive <= 0) return null;
    let activeArena = 0;
    for (const item of this.dropField.items.values()) if (item.arenaDrop) activeArena++;
    if (activeArena >= maxActive) return null;
    this.arenaDropTimerSec += dt;
    if (this.arenaDropTimerSec + 1e-9 < intervalSec) return null;
    this.arenaDropTimerSec -= intervalSec;
    const weights = isBase ? this.sectorRates.baseDropWeights : this.sectorRates.battleDropWeights;
    const hasFieldGun = [...this.players.values()].some(p => !p.disconnected && p.fieldGun);
    const allowedTypes = (isBase ? BASE_DROP_TYPES : BATTLE_DROP_TYPES).filter(t => t !== 10 || hasFieldGun);
    const dropType = pickWeightedArenaDropType(weights, n => Math.floor(this.rng() * n), { allowedTypes });
    if (!dropType) return null;
    const scene = this.bundle?.sectorData?.scene;
    let x = 0, z = 0, floor = 0;
    if (scene?.markers?.length) {
      const marker = scene.markers[Math.floor(this.rng() * scene.markers.length)];
      const size = scene.tileSize, width = scene.width, height = scene.height;
      x = size / 2 + (marker.cell % width) * size - width * size / 2;
      z = height * size / 2 - (size / 2 + Math.floor(marker.cell / height) * size);
      const g = this.world?.ground(x, z, 2000);
      if (Number.isFinite(g)) floor = g;
    } else {
      const active = [...this.players.values()].filter(p => !p.disconnected);
      if (active.length) {
        const pick = active[Math.floor(this.rng() * active.length)];
        x = pick.sim.x; z = pick.sim.z; floor = pick.sim.y;
      }
    }
    const kind = this.arenaDropKind;
    this.arenaDropKind = (this.arenaDropKind % 255) + 1;
    const spawnId = ++this.arenaDropSeq;
    const frame = Math.floor(this.rng() * 16);
    const added = this.dropField.announce(
      [{ kind, type: dropType, spawnId, frame, npc: -1, spawnX: x, spawnY: floor, spawnZ: z }],
      null
    );
    const item = added[0];
    if (!item) return null;
    item.arenaDrop = true;
    item.group = 1;
    this.pendingEvents.push({ type: 'arena-drop-spawned', kind, dropType, spawnId, frame, x, y: floor, z });
    return item;
  }

  stepDrops(dt) {
    if (!this.dropField || (this.settledEnded && !this.isSectorClearPickupOpen())) return;
    this.spawnArenaDropIfDue(dt);
    const dropScene = this.bundle?.sectorData?.scene ?? null;
    for (const item of this.dropField.list) {
      if (item.group === 1 && !item.attachedPlatform && this.world?.conveyor) this.world.carryConveyor(item, dt);
      if (item.model?.animationHeader?.groupCount >= 2) {
        const dropStep = advanceSectorDrop(item, item.model, dropScene, this.world, dt);
        if (dropStep?.voidDespawn) {
          this.dropField.remove(item.key);
          continue;
        }
      } else {
        item.counter = (item.counter ?? 0) + authoredStepScale(dt);
        if (item.group === 0 && item.counter >= 15) {
          item.group = 1;
          item.counter = 0;
        }
      }
    }
    for (const r of this.players.values()) {
      if (r.dead || r.disconnected) continue;
      // 4673a0 / 490660: pickup reach uses native BON body radius (FUN_00495a80) + 10.0f.
      const bodyRadius = this.getPlayerModel(r)?.motion?.radius;
      const hits = this.dropField.touching(r.sim, bodyRadius);
      for (const hit of hits) {
        if (hit.arenaDrop) {
          this.dropField.resolve(hit.key, true);
          if (hit.type === 6 && this.rule === 3) {
            this.recoverTeam(r.slot, this.recoveryEpoch + 1, hit);
          } else {
            this.applyDropPickup(hit.type, hit, r.slot);
          }
          this.pendingEvents.push({
            type: 'drop-picked',
            kind: hit.kind,
            dropType: hit.type,
            slot: r.slot,
            x: hit.x,
            y: hit.y,
            z: hit.z,
          });
          continue;
        }
        const conn = this.getGameConnection(r.slot);
        if (conn?.sector?.run === this.run) {
          Promise.resolve(conn.pickupSectorDrop(this.run, hit.kind, hit.type))
            .then(() => {
              if (this.dropField?.items.get(hit.key) !== hit) return;
              const drops = conn.sector?.drops;
              if (!Array.isArray(drops)) return;
              const drop = drops.find(
                d => (d.kind & 255) === hit.kind && (d.type & 255) === hit.type && (d.spawnId ?? 0) === hit.spawnId
              ) ?? drops.find(
                d => (d.kind & 255) === hit.kind && (d.type & 255) === hit.type
              );
              if (drop && !drop.picked) this.dropField.resolve(hit.key, false);
            })
            .catch(() => {
              if (this.dropField?.items.get(hit.key) === hit) {
                this.dropField.resolve(hit.key, false);
              }
            });
        } else {
          this.dropField.resolve(hit.key, false);
        }
      }
    }
  }

  checkMatchOutcomes() {
    if (this.settledEnded) return;
    // 1. Sector clear
    if (this.rule === 2 && this.combat.completed) {
      this.combat.acknowledgeSectorOutcome();
      this.settledEnded = true;
      this.phase = 'ended';
      this.settleAllConnections('clear');
      return;
    }
    // 2. Sector all players dead
    if (this.rule === 2) {
      const playerDeathReady = r => Boolean(r.confirmedDown || (r.dead && (r.voidDefeat || r.deathClipComplete)));
      const playerOutOfPlay = r => Boolean(r.disconnected || playerDeathReady(r));
      for (const r of this.players.values()) {
        if (!r.disconnected && playerDeathReady(r) && !r.defeatHandled) {
          const conn = this.getGameConnection(r.slot);
          if(conn&&Date.now()>=(r.nextDeathCheckAt??0)){
            r.defeatHandled=true;
            conn.beginSectorDeath(this.run).catch(()=>{r.defeatHandled=false;r.nextDeathCheckAt=Date.now()+500;});
          }
        }
      }
      const allDead = [...this.players.values()].every(playerOutOfPlay);
      if (allDead) {
        if (this.sectorDeathStartedAt === null) {
          this.sectorDeathStartedAt = this.elapsedSec;
          this.phase = 'dying';
        } else if (this.elapsedSec - this.sectorDeathStartedAt >= 5.0) {
          const nowMs = Date.now();
          const revivalWindowOpen = [...this.players.values()].some(r => {
            if (r.disconnected) return false;
            // A stale pending request must not hold the match open forever.
            const readyAt = this.getGameConnection(r.slot)?.sector?.deathReadyAt;
            return Number.isFinite(readyAt) && nowMs < readyAt;
          });
          if (!revivalWindowOpen) {
            this.settledEnded = true;
            this.phase = 'ended';
            this.settleAllConnections('die');
          }
        }
      } else {
        this.sectorDeathStartedAt = null;
        this.phase = 'playing';
        const nowMs = Date.now();
        for (const r of this.players.values()) {
          if (r.disconnected || !playerDeathReady(r)) continue;
          const conn = this.getGameConnection(r.slot);
          const sec = conn?.sector;
          if (sec?.run === this.run && sec.phase === 'dying' && Number.isFinite(sec.deathReadyAt) && nowMs >= sec.deathReadyAt) {
            conn.enterSectorSpectating?.(true);
          }
        }
      }
      return;
    }

    // 3. Base mode objective win & team-disconnect forfeit
    if (this.rule === 3 && this.combat.completed && this.combat.baseWinnerTeam) {
      this.combat.acknowledgeSectorOutcome();
      this.settledEnded = true;
      this.phase = 'ended';
      this.settleAllConnections('clear', this.combat.baseWinnerTeam);
      return;
    }
    if (this.rule === 3) {
      const all = [...this.players.values()];
      const t1 = all.filter(r => this.playerTeam(r.slot, r.position) === 1);
      const t2 = all.filter(r => this.playerTeam(r.slot, r.position) === 2);
      if (t1.length > 0 && t2.length > 0) {
        const t1Conn = t1.some(r => !r.disconnected);
        const t2Conn = t2.some(r => !r.disconnected);
        if (t1Conn !== t2Conn) {
          const survivingTeam = t1Conn ? 1 : 2;
          this.combat.baseWinnerTeam = survivingTeam;
          this.combat.completed = true;
          this.combat.acknowledgeSectorOutcome();
          this.settledEnded = true;
          this.phase = 'ended';
          this.pendingEvents.push({ type: 'pvp-win', winner: survivingTeam });
          this.settleAllConnections('clear', survivingTeam);
          return;
        }
      }
    }

    // 4. Native CBattlePlay PvP elimination outcome (rule 0: last survivor wins; rule 1: last team standing wins)
    if (this.rule === 0 || this.rule === 1) {
      const all = [...this.players.values()];
      const isDown = r => r.dead || r.confirmedDown || r.disconnected;
      const deadReady = r => !r.dead || r.voidDefeat || r.deathClipComplete || r.disconnected;
      if (this.rule === 0) {
        const alive = all.filter(r => !isDown(r));
        const finished = all.length >= 2 ? alive.length <= 1 : alive.length === 0;
        if (finished && all.every(deadReady)) {
          const winnerSlotOrTeam = alive.length === 1 ? (alive[0].slot + 1) : 0;
          this.combat.completed = true;
          this.settledEnded = true;
          this.phase = 'ended';
          this.pendingEvents.push({ type: 'pvp-win', winner: winnerSlotOrTeam });
          this.settleAllConnections(winnerSlotOrTeam > 0 ? 'clear' : 'die', winnerSlotOrTeam);
        }
      } else {
        const team1 = all.filter(r => this.playerTeam(r.slot, r.position) === 1);
        const team2 = all.filter(r => this.playerTeam(r.slot, r.position) === 2);
        const t1Alive = team1.filter(r => !isDown(r)).length;
        const t2Alive = team2.filter(r => !isDown(r)).length;
        const bothPresent = team1.length > 0 && team2.length > 0;
        const finished = bothPresent ? (t1Alive === 0 || t2Alive === 0) : (t1Alive + t2Alive === 0);
        if (finished && all.every(deadReady)) {
          const winnerSlotOrTeam = t1Alive > 0 && t2Alive === 0 ? 1 : (t2Alive > 0 && t1Alive === 0 ? 2 : 0);
          this.combat.completed = true;
          this.settledEnded = true;
          this.phase = 'ended';
          this.pendingEvents.push({ type: 'pvp-win', winner: winnerSlotOrTeam });
          this.settleAllConnections(winnerSlotOrTeam > 0 ? 'clear' : 'die', winnerSlotOrTeam);
        }
      }
    }
  }

  settleAllConnections(outcome, winnerTeam = 0) {
    this.settledOutcome = outcome;
    this.endedAtSec ??= this.elapsedSec;
    if (this.moduleHost?.hasMatchHooks?.()) {
      this.moduleHost.runMatchEnd({
        ...this.buildMatchHookContext(),
        outcome,
        winnerTeam,
      });
    }
    const entries = [];
    for (const r of this.players.values()) {
      r.forceFullSnapshot = true;
      r.lastBaselineTick = 0;
      const conn = this.getGameConnection(r.slot);
      if (!conn || conn.sector?.run !== this.run) continue;
      let won = outcome;
      if (this.rule === 0 && winnerTeam > 0) {
        won = (r.slot + 1 === winnerTeam) ? 'clear' : 'die';
      } else if ((this.rule === 1 || this.rule === 3) && winnerTeam > 0) {
        won = (this.playerTeam(r.slot, r.position) === winnerTeam) ? 'clear' : 'die';
      }
      entries.push({ r, conn, won });
    }
    entries.sort((a, b) => (a.won === 'clear' ? 0 : 1) - (b.won === 'clear' ? 0 : 1));
    // Flush every peer's 0x2b3d hit info before any peer sends 0x2b46/0x2b3b/0x2b54
    // so Java's Room freezes all peers' primary & secondary scores together.
    const prepared = entries.map(entry => {
      const { primaryHitScore, secondaryHitScore } = this.syncSlotHitCredit(entry.r);
      Promise.resolve(entry.conn.reportGameHitInfo?.(this.run, primaryHitScore, secondaryHitScore)).catch(() => {});
      return { ...entry, primaryHitScore, secondaryHitScore };
    });
    for (const { r, conn, won, primaryHitScore, secondaryHitScore } of prepared) {
      const killerSlot = this.rule === 2 ? 0xffff : (r.lastAttackerSlot ?? 0xffff);
      const baseReason = r.lastDeathReason ?? 0;
      const deathReason = ((this.rule === 0 || this.rule === 1) && winnerTeam === 0)
        ? ((baseReason & 1) | 2)
        : baseReason;
      const finish = () => conn.finishSector(this.run, won, primaryHitScore, winnerTeam, {
        secondaryHitScore, killerSlot, deathReason,
        authoritativeAllDead: this.rule === 2 && outcome === 'die',
      });
      const retry = async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
          if (conn.sector?.run !== this.run || conn.sector?.outcome) return;
          try { await finish(); if (conn.sector?.outcome) return; } catch (error) { if (attempt === 2) console.warn('Match settlement failed', error); }
          if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 500));
        }
      };
      void retry();
    }
    this.onRoomEnded(this.roomNumber, { outcome, winnerTeam });
  }

  stepTick(now = Date.now()) {
    if (!this.ready || this.ended) return;
    if (this.settledEnded && this.endedAtSec !== null && this.elapsedSec - this.endedAtSec >= 20.0) {
      this.stop();
      return;
    }
    this.tick++;
    // The client uses this same opening deadline before accepting controls.
    // Keep sending the initial world without advancing the actors or clock.
    if (now < this.playStartedAt) {
      if (this.tick % SNAPSHOT_EVERY_TICKS === 0) this.broadcastSnapshots();
      return;
    }
    this.elapsedSec += FIXED_DT;
    if (!this.settledEnded) {
      const elapsedMs = this.playStartedAt ? now - this.playStartedAt : this.elapsedSec * 1000;
      this.matchRemainingMs = Math.max(0, Math.round(this.matchLimitMs - elapsedMs));
      if (this.matchLimitMs > 0 && this.matchRemainingMs === 0) {
        const channelTimedOut = [...this.players.values()].some(
          r => this.getGameConnection(r.slot)?.sector?.outcome === 'timeout'
        );
        if (channelTimedOut || elapsedMs >= this.matchLimitMs + 5000) {
          this.timedOut = true;
          this.settledEnded = true;
          this.settledOutcome = 'timeout';
          this.phase = 'ended';
          this.endedAtSec ??= this.elapsedSec;
        }
      }
    }

    // Keep slot0 alias synced on combat
    const firstSlot = [...this.players.values()][0];
    if (firstSlot) {
      this.combat.player = firstSlot.sim;
      this.combat.character = firstSlot.character;
      this.combat.hp = firstSlot.hp;
      this.combat.maxHp = firstSlot.maxHp;
    }

    // 1. Drain inputs and step pass 0 of all player movements, reactions, gauges & projectiles (ascending slot 0..7)
    // Match Solo sector.js / sector-combat.js order: sim.step() (attaches at prevFramePos) -> world step -> carry/hazard.
    const orderedSlots = this.orderedPlayers();
    const drained = orderedSlots.map(r => ({ r, inputs: this.drainSlotInputs(r) }));
    let maxPasses = 1;
    const steppedPass0 = [];
    for (const { r, inputs } of drained) {
      if (inputs.length > maxPasses) maxPasses = inputs.length;
      if (inputs.length > 0) {
        this.stepPlayerSlot(r, inputs[0], FIXED_DT, { deferWorldCarry: true });
        steppedPass0.push(r);
      }
    }

    // 1b. Advance world once, then carry/check hazards for pass-0 players (exact Solo parity)
    this.world?.stepHolodeckTiles?.(FIXED_DT);
    this.world?.stepConveyor?.(FIXED_DT);
    this.world?.stepDynamicObjects?.(FIXED_DT);
    for (const r of steppedPass0) {
      this.stepWorldCarryForSlot(r, FIXED_DT);
    }

    // 2. Step shared pushables and Field-Gun projectiles
    this.stepSharedPushables(FIXED_DT);
    for(const r of orderedSlots)this.enforceSlotForwardLock(r);
    this.stepFieldGunProjectiles(FIXED_DT);

    // 3. Resolve lag-compensated player melee hits for pass 0 (ascending slot 0..7)
    for (const r of orderedSlots) {
      this.resolvePlayerAttacks(r, FIXED_DT);
    }

    // 3b. Run burst-catchup passes with paired attack resolution so jitter never skips hitboxes
    for (let pass = 1; pass < maxPasses; pass++) {
      for (const { r, inputs } of drained) {
        if (pass >= inputs.length) continue;
        this.stepPlayerSlot(r, inputs[pass], FIXED_DT);
        this.resolvePlayerAttacks(r, FIXED_DT);
      }
    }

    // 4. Step shared NPCs, NPC projectiles, Base scaling (world already stepped in phase 0)
    this.combat.step(FIXED_DT, { skipWorldStep: true });
    for(const r of orderedSlots)this.enforceSlotForwardLock(r);

    // 5. Sector drops touching & match win/loss checks
    const wasSettled = this.settledEnded;
    this.stepDrops(FIXED_DT);
    if (this.moduleHost?.hasMatchHooks?.()) {
      this.moduleHost.runMatchTick(this.buildMatchHookContext(), FIXED_DT);
    }
    this.checkMatchOutcomes();
    const justSettled = !wasSettled && this.settledEnded;

    // 6. Record frame in lag compensator
    this.recordLagFrame();

    // 7. Flush events & 30 Hz delta snapshots (plus immediate flush on settlement tick)
    if (this.pendingEvents.length > 0) {
      const events = this.pendingEvents.splice(0);
      this.onSendEvents(encodeCombatEvents(events, this.tick), events);
    }

    if (justSettled || this.tick % SNAPSHOT_EVERY_TICKS === 0) {
      this.broadcastSnapshots();
    }
  }

  recordLagFrame() {
    const playerPoses = [];
    for (const r of this.players.values()) {
      playerPoses.push({
        slot: r.slot,
        x: r.sim.x,
        y: r.sim.y,
        z: r.sim.z,
        facing: r.sim.facing,
        group: r.playerReaction ? r.playerReaction.group : r.sim.group,
        frameTime: r.playerReaction ? r.playerReaction.frameTime : r.sim.frameTime,
        transformed: r.transformed,
        alternateModel: r.alternateModel,
        dead: r.dead,
        deaths: r.deaths,
      });
    }
    this.lagComp.record(this.tick, playerPoses, this.combat?.enemies ?? []);
  }

  buildSharedSnapshotFields() {
    const players = [];
    for (const r of this.players.values()) {
      const group = r.playerReaction ? r.playerReaction.group : r.sim.group;
      const frameTime = r.playerReaction ? r.playerReaction.frameTime : r.sim.frameTime;
      players.push({
        slot: r.slot,
        x: r.sim.x,
        y: r.sim.y,
        z: r.sim.z,
        facing: r.sim.facing,
        vx: r.sim.vx,
        vy: r.sim.vy,
        vz: r.sim.vz,
        group,
        actionSerial: r.sim.actionId,
        frameTime,
        hp: r.hp,
        maxHp: r.maxHp,
        transformGauge: r.transformGauge ?? 0,
        transformed: r.transformed,
        alternateModel: r.alternateModel,
        specialMode: r.specialMode,
        protected: this.elapsedSec + 1e-9 < r.playerProtectionUntil,
        transformPending: r.transformPending,
        dead: Boolean(r.voidDefeat || r.confirmedDown || r.deathClipComplete || (r.dead && group === 22)),
        confirmedDown: Boolean(r.voidDefeat || r.confirmedDown || r.deathClipComplete),
        guardEffectPulse: this.elapsedSec < r.guardEffectUntil,
        respawnActive: r.pvpRespawnAt != null,
        flinchSlide: Boolean(r.playerReaction?.slide),
        flag5ec: r.sim.actionDirection?.some(v => v !== 0) ?? false,
        deaths: r.deaths,
        kills: r.kills,
      });
    }

    const npcs = [];
    for (const e of this.combat?.enemies ?? []) {
      npcs.push({
        id: e.id,
        reborn: e.reborn ?? 0,
        mercenaryActivations: e.isBaseMercenary ? (e.respawnCount ?? 0) : (e.mercenaryActivations ?? 0),
        group: e.group ?? 0,
        state: e.state ?? 'idle',
        x: e.x,
        y: e.y,
        z: e.z,
        facing: e.facing ?? 0,
        actionSerial: e.actionSerial ?? 0,
        frameTime: e.frameTime ?? 0,
        hp: e.hp ?? 0,
        maxHp: e.maxHp ?? 0,
        active: Boolean(e.active),
        hurtFlash: (e.flash ?? 0) > 0,
        guardPushback: Boolean(e.guardPushback),
        isBaseObjective: Boolean(e.isBaseObjective),
        vip: Boolean(e.vip),
        protectionActive: Boolean(e.protectionActive),
        flinchSlide: Boolean(e.flinchSlide),
      });
    }

    const projectiles = [];
    for (const pr of this.fieldGunProjectiles) {
      projectiles.push({
        id: pr.id,
        kind: 1,
        ownerSlot: pr.ownerSlot,
        bulletType: pr.bulletType,
        ox: pr.origin[0],
        oy: pr.origin[1],
        oz: pr.origin[2],
        x: pr.position[0],
        y: pr.position[1],
        z: pr.position[2],
        angleDeg: pr.heading ?? 0,
        stateCode: pr.nativeState ?? 0,
      });
    }
    for (const pr of this.combat?.enemyProjectiles ?? []) {
      projectiles.push({
        id: pr.id ?? 0,
        kind: 0,
        ownerSlot: pr.shooterId ?? 0,
        bulletType: pr.bulletType ?? 0,
        ox: pr.origin?.[0] ?? 0,
        oy: pr.origin?.[1] ?? 0,
        oz: pr.origin?.[2] ?? 0,
        x: pr.position?.[0] ?? 0,
        y: pr.position?.[1] ?? 0,
        z: pr.position?.[2] ?? 0,
        angleDeg: Math.round(pr.headingDegrees ?? 0),
        stateCode: pr.nativeState ?? 0,
      });
    }

    const conveyor = this.world?.conveyor
      ? {
          direction: this.world.conveyor.direction,
          frame: this.world.conveyor.framePos ?? this.world.conveyor.frame ?? 0,
          switchGroup: this.world.conveyor.switchGroup ?? 0,
          switchFrame: this.world.conveyor.switchFramePos ?? this.world.conveyor.switchFrame ?? 0,
        }
      : null;

    const pushableCores = this.world?.pushableObjects?.length
      ? this.world.pushableObjects.map(o => ({
          instanceIndex: o.instanceIndex,
          x: o.x,
          y: o.y,
          z: o.z,
          dirX: o.dirX,
          dirZ: o.dirZ,
          speed: o.speed,
        }))
      : null;

    const holodeckTiles = this.world?.isHolodeck
      ? this.world.holodeckTiles
          .filter(t => (t.initialResource === 1 ? (t.resource >= 2 || t.animGroup !== 0) : (t.resource !== t.initialResource || t.animGroup !== 0)))
          .map(t => ({ instanceIndex: t.instanceIndex, resource: t.resource, animGroup: t.animGroup, animFrame: t.animFrame }))
      : null;

    const dynamicMapFrames = this.world?.dynamicObjects?.length
      ? this.world.dynamicObjects.map(o => ({ slot: o.slot, frame: o.frame, framePos: o.framePos ?? o.frame }))
      : null;

    return {
      rule: this.rule,
      phase: this.phase,
      serverTick: this.tick,
      blockIndex: this.combat?.blockIndex ?? 0,
      matchRemainingMs: this.matchRemainingMs,
      players,
      npcs,
      projectiles,
      conveyor,
      pushableCores,
      holodeckTiles,
      dynamicMapFrames,
    };
  }

  buildPersonalSnapshot(r, shared = this.buildSharedSnapshotFields()) {
    return {
      ...shared,
      localSlot: r.slot,
      forwardLockIndex:this.rule===2?(r.sim.forwardLockIndex??0):undefined,
      ackInputTick: r.lastAckTick,
      local: {
        x: r.sim.x,
        y: r.sim.y,
        z: r.sim.z,
        facing: r.sim.facing,
        vx: r.sim.vx,
        vy: r.sim.vy,
        vz: r.sim.vz,
        group: r.sim.group,
        jumpGroup: r.sim.jumpGroup ?? 4,
        reactionGroup: r.playerReaction?.group ?? 0,
        fieldGunAmmo: r.fieldGun?.ammo ?? 0,
        hpPackCount: r.character.hpPackCount ?? r.character.revivalPackCount ?? 0,
        mercenaryCooldownRemMs: this.combat?.serverMercenaryCooldownRemaining(r.slot) ?? 0,
        frameTime: r.sim.frameTime,
        jumpAge: r.sim.jumpFlight?.age ?? 0,
        jumpBaseY: r.sim.jumpFlight?.baseY ?? r.sim.y,
        reactionFrameTime: r.playerReaction?.frameTime ?? 0,
        hp: r.hp,
        maxHp: r.maxHp,
        transformGauge: r.transformGauge,
        skillCooldownRemMs: r.sim.skillCooldown && !r.sim.skillCooldown.ready
          ? Math.max(0, Math.round(r.sim.skillCooldown.durationMs - (r.sim.simTimeMs - r.sim.skillCooldown.startMs)))
          : 0,
        grounded: Boolean(r.sim.grounded),
        transformed: r.transformed,
        alternateModel: r.alternateModel,
        specialMode: r.specialMode,
        airAttackUsed: Boolean(r.sim.airAttackUsed),
        skillFlight: Boolean(r.sim.skillFlight),
        hasReaction: Boolean(r.playerReaction),
        dead: r.dead,
        protected: this.elapsedSec + 1e-9 < r.playerProtectionUntil,
        guardImpact: r.sim.guardImpactCounter !== null,
        voidDefeat: r.voidDefeat,
        transformPending: r.transformPending,
        bodyAscentBlocked: false,
        flinchSlide: Boolean(r.playerReaction?.slide),
      },
    };
  }

  broadcastSnapshots() {
    const shared = this.buildSharedSnapshotFields();
    this.snapshotHistory.set(this.tick, shared);
    while (this.snapshotHistory.size > SNAPSHOT_HISTORY_LIMIT) {
      const oldestKey = this.snapshotHistory.keys().next().value;
      this.snapshotHistory.delete(oldestKey);
    }

    for (const r of this.players.values()) {
      if (r.disconnected) continue;
      const personal = this.buildPersonalSnapshot(r, shared);
      const baseShared = (!r.forceFullSnapshot && r.lastBaselineTick > 0)
        ? this.snapshotHistory.get(r.lastBaselineTick) ?? null
        : null;
      if (!baseShared) {
        r.lastBaselineTick = 0;
      }
      const bytes = encodeWorldSnapshot(personal, baseShared);
      const sent = this.onSendSnapshot(r.slot, bytes, personal);
      if (sent !== false) {
        r.forceFullSnapshot = false;
        if (r.snapshotSentAtMs) {
          r.snapshotSentAtMs.set(this.tick, performance.now());
          while (r.snapshotSentAtMs.size > 32) {
            const oldestKey = r.snapshotSentAtMs.keys().next().value;
            r.snapshotSentAtMs.delete(oldestKey);
          }
        }
      }
    }
  }
}
