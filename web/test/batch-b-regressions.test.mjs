import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { ServerMatchRoom } from '../server/match-room.mjs';
import { loadPlayerCombatBundle } from '../server/match-assets.mjs';
import {
  SETTINGS,
  SectorSimulation,
  authoredStepScale,
  makeWorld,
} from '../src/sector-simulation.js';
import {
  SectorCombat,
  DIRECTION_ANGLES,
  computePlayerPvpStrike,
  decodeCombatMotion,
  nativeFacingDirection,
} from '../src/sector-combat.js';
import { nativeFieldGunBlocked, nativePlayerFieldGunBlocked } from '../src/sector-field-gun.js';
import { LagCompensator } from '../src/net-lag-comp.js';
import { ClientPredictionController } from '../src/net-prediction.js';

const DT_60 = SETTINGS.simulationStep;

const readAsset = async name =>
  JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));

const sector0 = await readAsset('sector-0');
const hsModel = decodeCombatMotion(await readAsset('sector-hs'));
const hsTransformedModel = decodeCombatMotion(await readAsset('sector-hs-transformed'));
const bulletEffects = await readAsset('sector-bullet-effects');

function makeBoxVolume(kind, minX, maxX, minZ, maxZ, topY, minY = 0) {
  return {
    kind,
    translation: [0, 0, 0],
    height: topY,
    nativeMinY: minY,
    nativeMaxY: topY,
    points: [
      [minX, minY, minZ],
      [maxX, minY, minZ],
      [maxX, minY, maxZ],
      [minX, minY, maxZ],
    ],
    planes: [
      { normal: [0, 0, -1], d: minZ },
      { normal: [1, 0, 0], d: -maxX },
      { normal: [0, 0, 1], d: -maxZ },
      { normal: [-1, 0, 0], d: minX },
    ],
  };
}

function createConn(slot, name, extra = {}) {
  return {
    connected: true,
    room: { number: 301, ownSlot: slot },
    sector: { run: extra.run ?? 601, rule: extra.rule ?? 3, map: extra.map ?? 0, phase: 'playing', drops: [] },
    character: {
      name,
      type: extra.type ?? 1,
      level: extra.level ?? 20,
      hp: extra.hp ?? 1000,
      speed: 1000,
      equipment: extra.equipment ?? Array(19).fill(0),
      attackMin: extra.attackMin ?? 60,
      attackMax: extra.attackMax ?? 60,
      defense: 0,
      guardReduction: extra.guardReduction ?? 250,
      criticalChance: 0,
      evade: 0,
      rangeAttack: extra.rangeAttack ?? 1000,
      transformGaugeCapacity: extra.transformGaugeCapacity ?? 1000,
      preparationSpeed: 1000,
      alternateChance: 0,
      transformChargeAbility: 0,
      transformEfficiencyAbility: 0,
      transformedAttackMin: 120,
      transformedAttackMax: 120,
      hpPack: 0,
      hpPackCount: 0,
      revivalPack: 0,
      revivalPackCount: 0,
    },
    async reportSectorKill() {},
    async pickupSectorDrop() {},
    async beginSectorDeath() {},
    async reportGameHitInfo() {},
    async finishSector() {},
  };
}

// ----------------------------------------------------------------------------
// 1. Base Team 1 NPC projectiles hit Team 2 players in server authority mode
// ----------------------------------------------------------------------------
test('Batch B #1: Server-authoritative Base Team 1 NPC projectiles hit Team 2 players and skip Team 1 allies', async () => {
  const c0 = createConn(0, 'Team1Lead', { rule: 3 });
  const c1 = createConn(1, 'Team2Target', { rule: 3 });
  const room = new ServerMatchRoom({
    roomNumber: 301,
    run: 601,
    rule: 3,
    mapWireId: 0,
    matchSeed: 1,
    slots: [
      { slot: 0, position: 0, type: 1, name: 'Team1Lead' },
      { slot: 1, position: 1, type: 1, name: 'Team2Target' },
    ],
    getGameConnection: slot => (slot === 0 ? c0 : c1),
    onSendSnapshot() {},
    onSendEvents() {},
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  p0.playerProtectionUntil = 0;
  p1.playerProtectionUntil = 0;
  const tx = p1.sim.x, ty = p1.sim.y, tz = p1.sim.z;
  Object.assign(p0.sim, { x: tx, y: ty, z: tz, group: 0, facing: 0 });
  Object.assign(p1.sim, { x: tx, y: ty, z: tz, group: 0, facing: 0 });
  room.world.staticObjVolumes = [];
  room.world.volumes = [];

  const initialP0Hp = p0.hp;
  const initialP1Hp = p1.hp;
  const bulletPoints = [
    [-8, -8, -8], [8, -8, -8], [8, 8, -8], [-8, 8, -8],
    [-8, -8, 8], [8, -8, 8], [8, 8, 8], [-8, 8, 8],
  ];
  room.combat.enemyProjectiles.push({
    id: 'base-t1-shot',
    poolSlot: 0,
    bulletId: 1,
    shooterId: 10,
    ownerSlot: 0,
    team: 1,
    baseTeam: 1,
    damage: 120,
    origin: [tx, ty + 35, tz - 30],
    position: [tx, ty + 35, tz - 30],
    direction: [0, 1],
    speed: 60,
    frame: 0,
    age: 0,
    maxFrames: 20,
    nativeGroups: [20, 5, 5, 5],
    points: bulletPoints,
    state: 'flight',
    visualOnly: false,
  });

  room.combat.stepEnemyProjectiles(DT_60);
  room.combat.stepEnemyProjectiles(DT_60);
  assert.equal(p0.hp, initialP0Hp, 'Team 1 projectile must not damage Team 1 teammate');
  assert.ok(p1.hp < initialP1Hp, 'Team 1 projectile must hit hostile Team 2 player');
  room.stop();
});

// ----------------------------------------------------------------------------
// 2. Server authority mode never falls back to this.player (slot0)
// ----------------------------------------------------------------------------
test('Batch B #2: Server-authoritative NPCs never fall back to slot0 when slot0 is dead/ineligible, and stay null-safe', async () => {
  const c0 = createConn(0, 'DeadLead', { rule: 2 });
  const c1 = createConn(1, 'FarTeammate', { rule: 2 });
  const room = new ServerMatchRoom({
    roomNumber: 302,
    run: 602,
    rule: 2,
    mapWireId: 0,
    matchSeed: 2,
    slots: [
      { slot: 0, position: 0, type: 1, name: 'DeadLead' },
      { slot: 1, position: 1, type: 1, name: 'FarTeammate' },
    ],
    getGameConnection: slot => (slot === 0 ? c0 : c1),
    onSendSnapshot() {},
    onSendEvents() {},
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  const enemy = room.combat.enemies.find(e => e.active && e.id < 128 && !e.stationary);
  assert.ok(enemy, 'expected an active mobile enemy');

  // Put slot0 right next to enemy, but dead; put slot1 far beyond detection & pursuit range.
  p0.dead = true;
  p0.hp = 0;
  Object.assign(p0.sim, { x: enemy.x + 20, y: enemy.y, z: enemy.z });
  Object.assign(p1.sim, { x: enemy.x + 9000, y: enemy.y, z: enemy.z + 9000 });

  enemy.engaged = true;
  enemy.state = 'chase';
  enemy.group = 1;
  const startX = enemy.x;
  const startZ = enemy.z;
  room.combat.step(DT_60);
  assert.equal(enemy.engaged, false, 'enemy must drop target when no eligible player exists rather than falling back to dead slot0');
  assert.equal(enemy.group, 0, 'enemy must settle to idle instead of chasing dead slot0');
  assert.equal(enemy.x, startX);
  assert.equal(enemy.z, startZ);

  // Also ensure ranged-hold / mid-jump / obstacle-jump are null-safe when aim is null.
  enemy.state = 'ranged-align';
  enemy.group = enemy.model.motion.groups[47]?.length ? 47 : 0;
  assert.doesNotThrow(() => room.combat.step(DT_60));
  assert.equal(enemy.group, 0);

  // Engaged enemy still tracks a living non-slot0 player between detectionRange and pursuitRange.
  const det = enemy.definition.combat.detectionRange;
  const pursuit = enemy.definition.combat.pursuitRange;
  if (pursuit > det + 20) {
    const midDist = det + (pursuit - det) * 0.5;
    Object.assign(p1.sim, { x: enemy.x + midDist, y: enemy.y, z: enemy.z });
    p1.playerProtectionUntil = 0;
    enemy.engaged = true;
    enemy.state = 'chase';
    enemy.group = 1;
    room.combat.step(DT_60);
    assert.equal(enemy.engaged, true, 'engaged enemy keeps tracking non-slot0 target inside pursuitRange');
  }
  room.stop();
});

// ----------------------------------------------------------------------------
// 3. Prediction playerReaction rewind preservation & restart reconciliation
// ----------------------------------------------------------------------------
test('Batch B #3: Prediction reconciliation does not rewind local playerReaction from past snapshots, and replays on divergence', async () => {
  const sectorSrc = await fs.readFile(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(sectorSrc, /applyAuthoritativeLocalState\(snap\.local,\s*\{includeKinematics:false,includeReaction:!predictionCtrl\}\)/);

  const world = {
    ground: () => 0,
    playerGround: () => 0,
    blocked: () => false,
    blockedMove: () => false,
    volumes: [],
  };
  const sim = new SectorSimulation(world, {
    spawn: [0, 0, 0],
    motion: hsModel.motion,
    radius: hsModel.motion.radius / 2 + 5,
  });
  const emptySector = { ...sector0, dungeon: { ...sector0.dungeon, monsters: [], blocks: [{ ...sector0.dungeon.blocks[0], active: [], valid: [], trigger: [], rebirth: [], exceptional: [] }] } };
  const combat = new SectorCombat(emptySector, world, sim, {
    name: 'Tester', type: 1, level: 20, hp: 1000, speed: 1000,
    attackMin: 50, attackMax: 50, defense: 0, guardReduction: 0, criticalChance: 0, evade: 0,
    equipment: Array(19).fill(0),
  }, hsModel, new Map(), { authorityMode: 'client', rule: 0, localPlayerSlot: 0 });

  // Part A: includeReaction: false keeps local reaction untouched while syncing vitals.
  combat.playerReaction = { group: 20, frameTime: 0.25, push: [0, 1], slide: false };
  combat.applyAuthoritativeLocalState({ hp: 777, hasReaction: true, reactionGroup: 17, reactionFrameTime: 0.05 }, { includeKinematics: false, includeReaction: false });
  assert.equal(combat.hp, 777);
  assert.equal(combat.playerReaction.group, 20, 'includeReaction:false must not rewind active local reaction');
  assert.equal(combat.playerReaction.frameTime, 0.25);

  // Part B: ClientPredictionController does not reconcile/rewind when acked tick matches,
  // preserving a locally completed reaction (or reliable-event reaction) ahead of ackInputTick.
  const pred = new ClientPredictionController();
  pred.recordLocalTick({}, { ...sim.capturePredictionState(), hasReaction: true, reactionGroup: 15, reactionFrameTime: 0.05 });
  pred.recordLocalTick({}, { ...sim.capturePredictionState(), hasReaction: false, reactionGroup: 0, reactionFrameTime: 0 });
  combat.playerReaction = null; // reaction finished during unacked tick 2

  let appliedServer = false;
  const didReconcileSame = pred.reconcile({
    ackInputTick: 1,
    serverLocalState: { x: sim.x, y: sim.y, z: sim.z, group: sim.group, grounded: sim.grounded, hasReaction: true, reactionGroup: 15, reactionFrameTime: 0.05 },
    sim,
    applyServerStateFn: () => { appliedServer = true; },
    stepTickFn: () => {},
  });
  assert.equal(didReconcileSame, false);
  assert.equal(appliedServer, false);
  assert.equal(combat.playerReaction, null, 'finished local reaction must not be resurrected by matching past snapshot');

  // Part C: When server restarted the same reaction group (reactionFrameTime diverged by > 0.05s),
  // reconcile MUST rewind to server reactionFrameTime and replay pending ticks!
  const pred2 = new ClientPredictionController();
  pred2.recordLocalTick({}, { ...sim.capturePredictionState(), hasReaction: true, reactionGroup: 17, reactionFrameTime: 0.22 });
  pred2.recordLocalTick({}, { ...sim.capturePredictionState(), hasReaction: true, reactionGroup: 17, reactionFrameTime: 0.22 + DT_60 });
  combat.playerReaction = { group: 17, frameTime: 0.22 + DT_60, push: [0, 1], slide: false };

  let replayed = 0;
  const didReconcileRestart = pred2.reconcile({
    ackInputTick: 1,
    serverLocalState: { x: sim.x, y: sim.y, z: sim.z, group: sim.group, grounded: sim.grounded, hasReaction: true, reactionGroup: 17, reactionFrameTime: 0.0 },
    sim,
    applyServerStateFn: srv => {
      combat.playerReaction = { group: srv.reactionGroup, frameTime: srv.reactionFrameTime, push: [0, 1], slide: false };
    },
    stepTickFn: () => {
      replayed++;
      if (combat.playerReaction) combat.playerReaction.frameTime += DT_60;
    },
    captureStateFn: () => ({
      ...sim.capturePredictionState(),
      hasReaction: Boolean(combat.playerReaction),
      reactionGroup: combat.playerReaction?.group ?? 0,
      reactionFrameTime: combat.playerReaction?.frameTime ?? 0,
    }),
  });
  assert.equal(didReconcileRestart, true);
  assert.equal(replayed, 1);
  assert.ok(Math.abs(combat.playerReaction.frameTime - DT_60) < 1e-6, 'restarted reaction rewinds to 0.0 and replays exactly 1 pending tick');
});

// ----------------------------------------------------------------------------
// 4. Lag-comp transform/reborn model crash prevention
// ----------------------------------------------------------------------------
test('Batch B #4: LagCompensator & ServerMatchRoom never crash across player transform or enemy reborn model changes', async () => {
  // Confirm normal-only group 71 is absent from transformed model (the exact crash trigger).
  assert.ok(hsModel.motion.groups[71], 'normal hs model has group 71');
  assert.equal(hsTransformedModel.motion.groups[71], undefined, 'transformed hs model lacks group 71');

  const lag = new LagCompensator({ maxHistory: 32, maxRewindTicks: 18 });
  lag.record(10, [
    { slot: 1, x: 0, y: 0, z: 0, facing: 0, group: 71, frameTime: 0.05, transformed: false, alternateModel: false, dead: false, deaths: 0 },
  ], [
    { id: 5, active: true, hp: 100, x: 10, y: 0, z: 10, facing: 0, group: 99, frameTime: 0.05, reborn: 0, monster: 1, image: 'old_mon' },
  ]);
  lag.record(11, [
    { slot: 1, x: 100, y: 0, z: 0, facing: 0, group: 0, frameTime: 0, transformed: true, alternateModel: false, dead: false, deaths: 0 },
  ], [
    { id: 5, active: true, hp: 200, x: 500, y: 0, z: 500, facing: 0, group: 0, frameTime: 0, reborn: 1, monster: 2, image: 'new_mon' },
  ]);

  // Half-tick sample across transform/reborn discontinuity must snap cleanly without mixing fields.
  const sampledPlayer = lag.samplePoseAt('player', 1, 10.25);
  assert.equal(sampledPlayer.transformed, false);
  assert.equal(sampledPlayer.group, 71);
  assert.equal(sampledPlayer.x, 0);

  const sampledEnemy = lag.samplePoseAt('enemy', 5, 10.75);
  assert.equal(sampledEnemy.reborn, 1);
  assert.equal(sampledEnemy.x, 500);

  // End-to-end ServerMatchRoom.resolvePlayerAttacks across transform & enemy reborn.
  const c0 = createConn(0, 'Attacker', { rule: 0 });
  const c1 = createConn(1, 'Shifter', { rule: 0 });
  const room = new ServerMatchRoom({
    roomNumber: 304,
    run: 604,
    rule: 0,
    mapWireId: 0,
    matchSeed: 4,
    slots: [
      { slot: 0, position: 0, type: 1, name: 'Attacker' },
      { slot: 1, position: 1, type: 1, name: 'Shifter' },
    ],
    getGameConnection: slot => (slot === 0 ? c0 : c1),
    onSendSnapshot() {},
    onSendEvents() {},
  });
  await room.init();
  const attacker = room.players.get(0);
  const defender = room.players.get(1);
  attacker.playerProtectionUntil = 0;
  defender.playerProtectionUntil = 0;

  // Record tick 10 with defender untransformed in normal-only group 71 (or 31 Counter Guard) right in front of attacker.
  Object.assign(attacker.sim, { x: 0, y: 0, z: 0, facing: 0, group: 7 });
  const hitFrame = hsModel.motion.frameMetadata.findIndex((m, idx) => idx >= hsModel.motion.groups[7].first && idx < hsModel.motion.groups[7].first + hsModel.motion.groups[7].length && m[0] !== 0);
  attacker.sim.frameTime = (hitFrame - hsModel.motion.groups[7].first) / SETTINGS.updatesPerSecond;

  Object.assign(defender.sim, { x: 0, y: 0, z: -25, facing: Math.PI, group: 31, frameTime: 0.05 });
  defender.transformed = false;
  room.tick = 10;
  room.recordLagFrame();

  // At tick 15, defender has transformed (transformedModel lacks group 31/71) and moved slightly away.
  defender.transformed = true;
  defender.sim.group = 0;
  defender.sim.frameTime = 0;
  defender.sim.z = -30;
  room.tick = 15;
  room.recordLagFrame();

  // Attacker renders at tick 10 -> rewinds defender to tick 10 (group 31, transformed=false) without crashing!
  attacker.renderTick = 10;
  assert.doesNotThrow(() => room.resolvePlayerAttacks(attacker, DT_60));
  assert.equal(defender.transformed, true, 'defender live transformed flag must be restored after lag-comp');
  assert.equal(defender.sim.group, 0, 'defender live sim group must be restored after lag-comp');

  // Enemy reborn case: enemy had group 99 at tick 10 (reborn=0), reborn=1 at tick 15 with normal model lacking group 99.
  const syntheticEnemy = {
    id: 50,
    active: true,
    hp: 300,
    maxHp: 300,
    x: 0,
    y: 0,
    z: -25,
    facing: 0,
    group: 99,
    frameTime: 0,
    scale: 1,
    reborn: 0,
    monster: 1,
    image: 'old_boss',
    model: hsModel,
    hits: new Set(),
    recentHitTimes: new Map(),
    staggerHitCounts: new Map(),
    definition: { combat: { damageImmunity: 0, hitDuringRecovery: true }, fields: Array(70).fill('0') },
  };
  room.lagComp.record(10, [], [syntheticEnemy]);
  syntheticEnemy.reborn = 1;
  syntheticEnemy.group = 0;
  syntheticEnemy.monster = 2;
  syntheticEnemy.image = 'new_mob';
  room.combat.enemies = [syntheticEnemy];
  attacker.playerHits.clear();
  assert.doesNotThrow(() => room.resolvePlayerAttacks(attacker, DT_60));
  assert.notEqual(syntheticEnemy.group, 99, 'reborn enemy must not be rewound into incompatible pre-reborn group 99');
  assert.ok([15, 16].includes(syntheticEnemy.group), 'live reborn enemy receives normal flinch from attack');
  room.stop();
});

// ----------------------------------------------------------------------------
// 5. Inverted Ion-Wave guard direction in computePlayerPvpStrike
// ----------------------------------------------------------------------------
test('Batch B #5: computePlayerPvpStrike blocks radial Ion-Wave (57..60) when defender faces attacker and not when facing away', () => {
  const attackerChar = { attackMin: 100, attackMax: 100, criticalChance: 0, transBotAttack: 1000 };
  for (const group of [57, 58, 59, 60]) {
    const attackerSim = { x: 0, y: 0, z: 0, facing: 0, group, activeSkillFlags: null, actionDirection: [0, 0] };
    // Defender is at +Z (South of attacker). Direction from defender to attacker is -Z (North = facing 0).
    const facingAttackerDir = nativeFacingDirection(0 - 0, 0 - 100);
    const facingAwayDir = (facingAttackerDir + 4) & 7;

    const towardResult = computePlayerPvpStrike({
      attackerChar,
      attackerSim,
      attackerTransformed: false,
      defenderState: {
        x: 0, y: 0, z: 100,
        facing: DIRECTION_ANGLES[facingAttackerDir],
        group: 28,
        transformed: false,
        hp: 1000,
        guardReduction: 500,
        evade: 0,
        passiveA8: false,
      },
      random: () => 0.5,
    });
    assert.equal(towardResult.guarded, true, `group ${group}: defender facing attacker must guard`);

    const awayResult = computePlayerPvpStrike({
      attackerChar,
      attackerSim,
      attackerTransformed: false,
      defenderState: {
        x: 0, y: 0, z: 100,
        facing: DIRECTION_ANGLES[facingAwayDir],
        group: 28,
        transformed: false,
        hp: 1000,
        guardReduction: 500,
        evade: 0,
        passiveA8: false,
      },
      random: () => 0.5,
    });
    assert.equal(awayResult.guarded, false, `group ${group}: defender with back to attacker must NOT guard`);
  }
});

// ----------------------------------------------------------------------------
// 6. Transform invulnerability clock matches room.elapsedSec and mode duration
// ----------------------------------------------------------------------------
test('Batch B #6: Transform invulnerability uses room.elapsedSec (even when transformClockSec lagged) and Base 0.25s vs 1.5s', async () => {
  for (const { rule, expectedDur } of [{ rule: 2, expectedDur: 1.5 }, { rule: 3, expectedDur: 0.25 }]) {
    const c0 = createConn(0, 'Transformer', { rule, transformGaugeCapacity: 1000 });
    const room = new ServerMatchRoom({
      roomNumber: 306 + rule,
      run: 606 + rule,
      rule,
      mapWireId: 0,
      matchSeed: 6,
      slots: [{ slot: 0, position: 0, type: 1, name: 'Transformer' }],
      getGameConnection: () => c0,
      onSendSnapshot() {},
      onSendEvents() {},
    });
    await room.init();
    const r = room.players.get(0);
    assert.ok(r.transformCtrl?.enabled, 'transformCtrl must be enabled');

    // Simulate idle/starved drift: room.elapsedSec is 12.0s while r.transformClockSec is only 2.0s.
    room.elapsedSec = 12.0;
    r.transformClockSec = 2.0;
    r.playerProtectionUntil = 0;

    r.transformCtrl.receive(3);
    assert.ok(
      Math.abs(r.playerProtectionUntil - (12.0 + expectedDur)) < 1e-6,
      `rule ${rule}: transform protection must arm on elapsedSec (${12.0 + expectedDur}), got ${r.playerProtectionUntil}`,
    );
    assert.equal(room.elapsedSec + 1e-9 < r.playerProtectionUntil, true, 'player must be protected immediately after transform');

    // afterStep() must compute protectionSince on r.transformClockSec without 32-bit underflow.
    r.transformCtrl.afterStep();
    assert.equal(r.transformCtrl.flags.protected, true);
    assert.equal(r.transformCtrl.flags.protectionSince, Math.round(r.transformClockSec * 1000));
    room.stop();
  }
});

// ----------------------------------------------------------------------------
// 7. Counter Guard (group 31) blocks Field-Gun shots with chip damage (0x597110)
// ----------------------------------------------------------------------------
test('Batch B #7: Counter Guard (31) blocks Field-Gun shots for players while NPC action 31 stays unblocked', async () => {
  assert.equal(nativeFieldGunBlocked(31, 4, 0), false, 'NPC special attack 31 must NOT block Field-Gun');
  assert.equal(nativePlayerFieldGunBlocked(28, 4, 0), true, 'Player guard 28 blocks frontal Field-Gun');
  assert.equal(nativePlayerFieldGunBlocked(31, 4, 0), true, 'Player Counter Guard 31 blocks frontal Field-Gun');
  assert.equal(nativePlayerFieldGunBlocked(31, 0, 0), false, 'Player Counter Guard 31 does NOT block rear Field-Gun');

  const c0 = createConn(0, 'Gunner', { rule: 0 });
  const c1 = createConn(1, 'CounterGuarder', { rule: 0, guardReduction: 500 });
  const room = new ServerMatchRoom({
    roomNumber: 307,
    run: 607,
    rule: 0,
    mapWireId: 0,
    matchSeed: 7,
    slots: [
      { slot: 0, position: 0, type: 1, name: 'Gunner' },
      { slot: 1, position: 1, type: 1, name: 'CounterGuarder' },
    ],
    getGameConnection: slot => (slot === 0 ? c0 : c1),
    onSendSnapshot() {},
    onSendEvents() {},
  });
  await room.init();
  const shooter = room.players.get(0);
  const defender = room.players.get(1);
  defender.playerProtectionUntil = 0;

  // Shot travels heading 4 (+Z); defender faces heading 0 (-Z), holding Counter Guard 31.
  Object.assign(shooter.sim, { x: 0, y: 0, z: 0, facing: DIRECTION_ANGLES[4], group: 0 });
  Object.assign(defender.sim, { x: 0, y: 0, z: 30, facing: DIRECTION_ANGLES[0], group: 31, grounded: true });
  defender.hp = 1000;
  room.pendingEvents.length = 0;
  room.fieldGunProjectiles.push({
    id: 1,
    ownerSlot: 0,
    bulletType: 0,
    origin: [0, 35, 0],
    position: [0, 35, 0],
    direction: [0, 0, 1],
    heading: 4,
    speed: 60,
    damage: 200,
    frame: 0,
    age: 0,
    maxFrames: 20,
    impactFrames: 5,
    impactAge: 0,
    geometry: { groups: [20, 5, 5, 5] },
    state: 'flight',
  });

  room.stepFieldGunProjectiles(DT_60);
  assert.equal(defender.hp, 900, 'Counter Guard 31 must take 50% guard chip (100) from 200-damage Field-Gun');
  assert.equal(defender.playerReaction, null, 'Counter Guard 31 must not suffer knockdown 17 from guarded Field-Gun');
  assert.equal(defender.sim.group, 31, 'Field-Gun block must not trigger melee Counter-Guard 33');
  assert.ok(room.pendingEvents.some(ev => ev.type === 'pvp-guard-hit' && ev.targetSlot === 1 && ev.damage === 100));
  room.stop();
});

// ----------------------------------------------------------------------------
// 8. passiveA8 derived from equipment[11] & applied in PvP and NPC light flinch
// ----------------------------------------------------------------------------
test('Batch B #8: passiveA8 is derived from equipment[11] and produces action 71 (0x47) on untransformed PvP and NPC light hits', async () => {
  for (const itemId of [0x3d3014, 0x3d302f, 0x3d3032]) {
    const equip = Array(19).fill(0);
    equip[11] = itemId;
    const bundle = await loadPlayerCombatBundle({ type: 1 }, { slot: 0, type: 1, equipment: equip });
    assert.equal(bundle.character.passiveA8, true, `equipment[11]=0x${itemId.toString(16)} must set passiveA8=true`);
  }

  const equipA8 = Array(19).fill(0);
  equipA8[11] = 0x3d3014;
  const c0 = createConn(0, 'Striker', { rule: 0 });
  const c1 = createConn(1, 'PassiveA8User', { rule: 0, equipment: equipA8 });
  const room = new ServerMatchRoom({
    roomNumber: 308,
    run: 608,
    rule: 0,
    mapWireId: 0,
    matchSeed: 8,
    slots: [
      { slot: 0, position: 0, type: 1, name: 'Striker' },
      { slot: 1, position: 1, type: 1, name: 'PassiveA8User', equipment: equipA8 },
    ],
    getGameConnection: slot => (slot === 0 ? c0 : c1),
    onSendSnapshot() {},
    onSendEvents() {},
  });
  await room.init();
  const attacker = room.players.get(0);
  const defender = room.players.get(1);
  assert.equal(defender.character.passiveA8, true);

  // PvP light hit (group 7) -> reaction 71 (0x47) when untransformed.
  attacker.sim.group = 7;
  defender.transformed = false;
  defender.playerProtectionUntil = 0;
  defender.sim.group = 0;
  room.applySlotStrikePlayer(attacker, defender, false);
  assert.equal(defender.playerReaction?.group, 71, 'PvP light hit against untransformed passiveA8 must use group 71 (0x47)');

  // NPC light hit (group 7) -> reaction 71 (0x47) and preserves hitCounts (does not clear combo ledger).
  defender.playerReaction = null;
  defender.sim.group = 0;
  defender.hp = 1000;
  defender.hitCounts.clear();
  const fakeNpc = {
    id: 1,
    group: 7,
    facing: 0,
    x: 0,
    y: 0,
    z: 0,
    comboStage: 1,
    engaged: true,
    model: hsModel,
    definition: { combat: { impactType: 0 }, damageColumns: [30, 40], fields: Array(70).fill('0') },
  };
  const pl = { slot: defender.slot, group: 0, facing: Math.PI };
  room.handleEnemyPlayerHit(pl, fakeNpc, null);
  assert.equal(defender.playerReaction?.group, 71, 'NPC light hit against untransformed passiveA8 must use group 71 (0x47)');
  assert.equal(defender.hitCounts.get(1), 1, 'light flinch 71 must preserve NPC hitCounts');
  assert.equal(fakeNpc.comboStage, 1, 'light flinch 71 must preserve NPC combo continuity');

  // When transformed, passiveA8 does not substitute 71 (falls back to 15/16).
  defender.transformed = true;
  defender.playerReaction = null;
  defender.sim.group = 0;
  defender.hp = 1000;
  room.applySlotStrikePlayer(attacker, defender, false);
  assert.ok([15, 16].includes(defender.playerReaction?.group), 'transformed defender must not use group 71');
  room.stop();
});

// ----------------------------------------------------------------------------
// 9. Base resolveBaseModeMotion handles P&&O&&!N and P&&F&&!N
// ----------------------------------------------------------------------------
test('Batch B #9: Base resolveBaseModeMotion enforces P&&O&&!N and P&&F&&!N other-player blocking on OBJ/FLU surfaces', async () => {
  const c0 = createConn(0, 'BaseP0', { rule: 3 });
  const c1 = createConn(1, 'BaseP1', { rule: 3 });
  const baseRoom = new ServerMatchRoom({
    roomNumber: 309,
    run: 609,
    rule: 3,
    mapWireId: 0,
    matchSeed: 9,
    slots: [
      { slot: 0, position: 0, type: 1, name: 'BaseP0' },
      { slot: 1, position: 1, type: 1, name: 'BaseP1' },
    ],
    getGameConnection: slot => (slot === 0 ? c0 : c1),
    onSendSnapshot() {},
    onSendEvents() {},
  });
  await baseRoom.init();
  const b0 = baseRoom.players.get(0);
  const b1 = baseRoom.players.get(1);
  // Ensure NO NPCs are present (!N).
  baseRoom.combat.enemies = [];

  const objVol = makeBoxVolume(0, -100, 100, -100, 100, 40, 0);
  const fluVol = makeBoxVolume(2, -100, 100, -100, 100, 25, 0);
  baseRoom.world.volumes = [objVol, fluVol];
  baseRoom.world.blocked = () => false;

  // P && O && !N (O.type = 2 walking on OBJ platform at y=40, colliding with other player at z=-20 -> P.type = 4)
  Object.assign(b0.sim, { x: 0, y: 40, z: 0, facing: 0, group: 1 });
  Object.assign(b1.sim, { x: 0, y: 40, z: -20, facing: Math.PI, group: 0 });
  const poRes = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0, {
    proposalX: 0, proposalZ: -10, originX: 0, originZ: 0,
    previousY: 40, proposedY: 40, rawY: 40, group: 1, stationary: false, dt: DT_60,
    flight: false, clipCompleting: false,
    fluAt: () => null,
    objAt: () => ({ type: 2, y: 40, volume: objVol }),
  });
  assert.ok(poRes, 'P && O && !N must be handled instead of returning null');
  assert.equal(poRes.handled, true);
  assert.equal(poRes.mode, 'player-obj');
  assert.equal(poRes.x, 0);
  assert.equal(poRes.z, 0, 'P.type 4 on OBJ surface must hold horizontal origin instead of walking through player');
  assert.equal(poRes.y, 40);

  // P && O && !N with O.type = 3 (side wall of OBJ) -> holds position.
  Object.assign(b0.sim, { x: 0, y: 10, z: 0, facing: 0, group: 5 });
  Object.assign(b1.sim, { x: 0, y: 10, z: -20, facing: Math.PI, group: 0 });
  const poHold = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0, {
    proposalX: 0, proposalZ: -10, originX: 0, originZ: 0,
    previousY: 10, proposedY: 20, rawY: 20, group: 5, stationary: false, dt: DT_60,
    flight: true, clipCompleting: true,
    fluAt: () => null,
    objAt: () => ({ type: 3, y: 40, volume: objVol }),
  });
  assert.equal(poHold.handled, true);
  assert.equal(poHold.mode, 'player-obj-hold');
  assert.equal(poHold.y, 10);
  assert.equal(poHold.land, true);

  // P && F && !N (F.type = 2 on FLU surface at y=25, colliding with other player -> P.type = 4 lateral slide + F.y).
  Object.assign(b0.sim, { x: 0, y: 25, z: 0, facing: 0, group: 1 });
  Object.assign(b1.sim, { x: 0, y: 25, z: -20, facing: Math.PI, group: 0 });
  const pfRes = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0, {
    proposalX: 0, proposalZ: -10, originX: 0, originZ: 0,
    previousY: 25, proposedY: 25, rawY: 25, group: 1, stationary: false, dt: DT_60,
    flight: false, clipCompleting: false,
    fluAt: () => ({ type: 2, y: 25, volume: fluVol }),
    objAt: () => null,
  });
  assert.ok(pfRes, 'P && F && !N must be handled instead of returning null');
  assert.equal(pfRes.handled, true);
  assert.equal(pfRes.mode, 'player-flu');
  assert.equal(pfRes.y, 25);
  const expectedSlideStep = Math.fround(b0.sim.walkPerTick * authoredStepScale(DT_60));
  assert.ok(Math.hypot(pfRes.x, pfRes.z) <= expectedSlideStep + 0.5, 'P && F && !N lateral slide preserves 60 Hz step');

  // P && F && !N with F.type = 3 -> holds position.
  Object.assign(b0.sim, { x: 0, y: 10, z: 0, facing: 0, group: 5 });
  Object.assign(b1.sim, { x: 0, y: 10, z: -20, facing: Math.PI, group: 0 });
  const pfHold = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0, {
    proposalX: 0, proposalZ: -10, originX: 0, originZ: 0,
    previousY: 10, proposedY: 20, rawY: 20, group: 5, stationary: false, dt: DT_60,
    flight: true, clipCompleting: false,
    fluAt: () => ({ type: 3, y: 25, volume: fluVol }),
    objAt: () => null,
  });
  assert.equal(pfHold.handled, true);
  assert.equal(pfHold.mode, 'player-flu-hold');
  assert.equal(pfHold.y, 10);
  baseRoom.stop();
});
