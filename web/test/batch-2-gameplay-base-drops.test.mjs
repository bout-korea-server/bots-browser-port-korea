import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  SETTINGS,
  SectorSimulation,
  nativeBaseRoomStatAverages,
  nativeBaseNpcStats,
} from '../src/sector-simulation.js';
import { SectorCombat, clipFrame } from '../src/sector-combat.js';
import { nativeBaseNpcHealStep, BASE_HEAL_BLOCKED_GROUPS } from '../src/sector-clock.js';
import {
  NATIVE_ENEMY_CRISIS_ESCAPE_ACTION,
  nativeEnemyCrisisEscapeReady,
} from '../src/sector-enemy-retaliation.js';
import { nativeDropPickupNotice } from '../src/sector-drops.js';
import {
  SECTOR_RATE_DEFAULTS,
  BATTLE_DROP_TYPES,
  BASE_DROP_TYPES,
  DEFAULT_BATTLE_DROP_WEIGHTS,
  DEFAULT_BASE_DROP_WEIGHTS,
  pickWeightedArenaDropType,
  readSectorRates,
  saveSectorRates,
  validateSectorRates,
} from '../server/sector-rates.mjs';
import { ServerMatchRoom } from '../server/match-room.mjs';

function makeTrackBase64(frames, mat = null) {
  const arr = new Float32Array(frames * 16);
  for (let i = 0; i < frames; i++) {
    if (mat) {
      arr.set(mat, i * 16);
    } else {
      arr[i * 16] = 1;
      arr[i * 16 + 5] = 1;
      arr[i * 16 + 10] = 1;
      arr[i * 16 + 15] = 1;
    }
  }
  return Buffer.from(arr.buffer).toString('base64');
}

function makeDummyModel({ groups = null, frameMetadata = null, tracks = {} } = {}) {
  const resolvedGroups = groups ?? {
    0: { first: 0, length: 10 },
    15: { first: 0, length: 4 },
    38: { first: 0, length: 8 },
    45: { first: 0, length: 6 },
  };
  const total = Math.max(
    1,
    ...Object.values(resolvedGroups).map(g => (g?.first ?? 0) + (g?.length ?? 0))
  );
  return {
    motion: {
      radius: 20,
      bodyHeight: 50,
      groups: resolvedGroups,
      frameMetadata: frameMetadata ?? Array.from({ length: total }, () => [0, 0, 0, 0]),
      tracks: {
        ...tracks,
      },
      nativeParameters: Array(32).fill(0),
    },
  };
}

function makeBaseFields({ hpPct = 300, minPct = 100, maxPct = 100, rangedPct = 0, healPermille = 35, uncapped = 0, range = 500, crisisRadius = 250, crisisPct = 0 } = {}) {
  const f = Array(70).fill('0');
  f[8] = String(healPermille);
  f[10] = String(uncapped);
  f[12] = '2500';
  f[14] = String(hpPct);
  f[15] = String(minPct);
  f[16] = String(maxPct);
  f[17] = String(rangedPct);
  f[22] = '1';
  f[29] = String(range);
  f[30] = String(crisisRadius);
  f[51] = String(crisisPct);
  return f;
}

function makeDef(id, image, fields) {
  return {
    id,
    image,
    name: `Def${id}`,
    lifeColumn: 1000,
    fields,
    combat: {
      scalePercent: 100,
      detectionRange: Number(fields[29] || 500),
      pursuitRange: Number(fields[29] || 500) + 100,
      meleeRange: 80,
      walkRange: 100,
      runJumpRange: 200,
      jumpAttackChance: 0,
      timidityChance: 0,
      damageImmunity: 0,
    },
  };
}

function makeFlatWorld() {
  return {
    ground: () => 0,
    blocked: () => false,
    playerGround: () => 0,
    updateProjectileVolumes: () => {},
  };
}

function makeChar(overrides = {}) {
  return {
    name: 'Tester',
    type: 1,
    level: 20,
    hp: 1000,
    maxHp: 1000,
    speed: 1000,
    attackMin: 50,
    attackMax: 100,
    guardReduction: 0,
    criticalChance: 0,
    evade: 0,
    equipment: Array(20).fill(0),
    ...overrides,
  };
}

test('nativeBaseRoomStatAverages and nativeBaseNpcStats scale defs 1000/1002/1003 and Base cannon damage', () => {
  assert.deepEqual(nativeBaseRoomStatAverages([]), { avgHp: 1000, avgMin: 40, avgMax: 60 });
  const avgs = nativeBaseRoomStatAverages([
    { maxHp: 800, attackMin: 40, attackMax: 80 },
    { character: { maxHp: 1200, attackMin: 60, attackMax: 120 } },
  ]);
  assert.deepEqual(avgs, { avgHp: 1000, avgMin: 50, avgMax: 100 });

  assert.deepEqual(nativeBaseNpcStats({ fields: makeBaseFields({ hpPct: 300, rangedPct: 150 }) }, avgs), {
    maxHp: 3000,
    attackMin: 50,
    attackMax: 100,
    rangedDamage: 150,
  });
  assert.equal(nativeBaseNpcStats({ fields: makeBaseFields({ hpPct: 600 }) }, avgs).maxHp, 6000);
  assert.equal(nativeBaseNpcStats({ fields: makeBaseFields({ hpPct: 200 }) }, avgs).maxHp, 2000);

  const world = makeFlatWorld();
  const baseDef = makeDef(1000, 'base_tower', makeBaseFields({ hpPct: 300, rangedPct: 150 }));
  const shootMeta = Array.from({ length: 10 }, (_, i) => [i === 0 ? 1 : 0, 0, 0, 0]);
  const shootModel = makeDummyModel({
    frameMetadata: shootMeta,
    tracks: {
      bone_shoot01: makeTrackBase64(10),
      bone_shoot01_dir: makeTrackBase64(10, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 10, 1]),
    },
  });
  const playerModel = makeDummyModel();
  const sim = new SectorSimulation(world, { motion: playerModel.motion, spawn: [0, 0, 0], radius: 20 });
  const sector = {
    scene: { width: 10, height: 10, tileSize: 100, markers: [] },
    dungeon: { blocks: [{ valid: [], trigger: [], bounds: { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 } }] },
    monsterDefinitions: { records: [baseDef] },
    monsterPlacements: [],
  };
  const combat = new SectorCombat(sector, world, sim, makeChar({ maxHp: 1000, hp: 1000, attackMin: 50, attackMax: 100 }), playerModel, new Map([['base_tower', shootModel]]), {
    rule: 3,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    remotePlayers: [{ slot: 1, name: 'P2', type: 1, hp: 1000, maxHp: 1000, position: 0x51, x: 200, y: 0, z: 0, character: makeChar({ maxHp: 1000, attackMin: 50, attackMax: 100 }) }],
  });
  const base = combat.makeEnemy({ id: 16, monster: 1000, definition: baseDef, image: 'base_tower', x: 0, y: 0, z: 0, direction: 0, team: 2 });
  assert.equal(base.maxHp, 3000);
  assert.equal(base.rangedDamage, 150);
  combat.enemies = [base];
  base.active = true;
  base.state = 'ranged-shot';
  base.group = 45;
  base.frameTime = 0;
  combat.emitEnemyProjectileRequests(base);
  const req = combat.events.find(e => e.type === 'enemy-projectile-request' && e.id === 16);
  assert.ok(req);
  assert.equal(req.damage, 150);
});

test('nativeBaseNpcHealStep uses col8/1000 permille, caps at teamHpScale when col10==0, and skips blocked groups', () => {
  const cappedDef = { fields: makeBaseFields({ healPermille: 35, uncapped: 0 }) };
  assert.deepEqual(nativeBaseNpcHealStep({ definition: cappedDef, hp: 1000, maxHp: 2000, group: 0, teamHpScale: 1 }), {
    heal: 70, nextHp: 1070, capHp: 2000,
  });
  assert.deepEqual(nativeBaseNpcHealStep({ definition: cappedDef, hp: 1180, maxHp: 2000, group: 0, teamHpScale: 0.6 }), {
    heal: 20, nextHp: 1200, capHp: 1200,
  });
  assert.deepEqual(nativeBaseNpcHealStep({ definition: cappedDef, hp: 1200, maxHp: 2000, group: 0, teamHpScale: 0.6 }), {
    heal: 0, nextHp: 1200, capHp: 1200,
  });
  const uncappedDef = { fields: makeBaseFields({ healPermille: 35, uncapped: 1 }) };
  assert.deepEqual(nativeBaseNpcHealStep({ definition: uncappedDef, hp: 1200, maxHp: 2000, group: 0, teamHpScale: 0.6 }), {
    heal: 70, nextHp: 1270, capHp: 2000,
  });
  for (const g of BASE_HEAL_BLOCKED_GROUPS) {
    assert.equal(nativeBaseNpcHealStep({ definition: cappedDef, hp: 500, maxHp: 2000, group: g, teamHpScale: 1 }).heal, 0);
  }

  // Verify SectorCombat.stepBaseNpcHealing increments healEpoch on Base objective heals.
  const world = makeFlatWorld();
  const baseDef = makeDef(1000, 'base_tower', makeBaseFields({ hpPct: 300, healPermille: 35, uncapped: 0 }));
  const model = makeDummyModel();
  const sim = new SectorSimulation(world, { motion: model.motion, spawn: [0, 0, 0], radius: 20 });
  const sector = {
    scene: { width: 10, height: 10, tileSize: 100, markers: [] },
    dungeon: { blocks: [{ valid: [], trigger: [], bounds: { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 } }] },
    monsterDefinitions: { records: [baseDef] },
    monsterPlacements: [],
  };
  const combat = new SectorCombat(sector, world, sim, makeChar(), model, new Map([['base_tower', model]]), {
    rule: 3, localPlayerSlot: 0, localPlayerPosition: 0x70,
  });
  const base = combat.makeEnemy({ id: 16, monster: 1000, definition: baseDef, image: 'base_tower', x: 0, y: 0, z: 0, direction: 0, team: 1 });
  base.active = true;
  base.hp = 1000;
  combat.enemies = [base];
  combat.baseTeamHpMultiplier = [0.6, 1.0];
  combat.stepBaseNpcHealing(0.5);
  assert.equal(base.hp, 1000);
  combat.stepBaseNpcHealing(0.5);
  assert.equal(base.hp, 1105);
  assert.equal(base.healEpoch, 1);
  assert.ok(combat.events.some(e => e.type === 'base-npc-heal' && e.id === 16 && e.heal === 105));
});

test('selectBaseObjectiveTarget chooses closest opposing player or living opposing Base mercenary', () => {
  const world = makeFlatWorld();
  const baseDef = makeDef(1000, 'base_tower', makeBaseFields({ range: 600 }));
  const model = makeDummyModel();
  const sim = new SectorSimulation(world, { motion: model.motion, spawn: [400, 0, 0], radius: 20 });
  const sector = {
    scene: { width: 10, height: 10, tileSize: 100, markers: [] },
    dungeon: { blocks: [{ valid: [], trigger: [], bounds: { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 } }] },
    monsterDefinitions: { records: [baseDef] },
    monsterPlacements: [],
  };
  const combat = new SectorCombat(sector, world, sim, makeChar(), model, new Map([['base_tower', model]]), {
    rule: 3, localPlayerSlot: 0, localPlayerPosition: 0x51, // team 2
  });
  const t1Base = combat.makeEnemy({ id: 16, monster: 1000, definition: baseDef, image: 'base_tower', x: 0, y: 0, z: 0, direction: 0, team: 1 });
  const friendlyMerc = combat.makeEnemy({ id: 1, monster: 1000, definition: baseDef, image: 'base_tower', x: 50, y: 0, z: 0, direction: 0, team: 1, isBaseMercenary: true });
  const enemyMerc = combat.makeEnemy({ id: 2, monster: 1000, definition: baseDef, image: 'base_tower', x: 150, y: 0, z: 0, direction: 0, team: 2, isBaseMercenary: true });
  t1Base.active = friendlyMerc.active = enemyMerc.active = true;
  combat.enemies = [t1Base, friendlyMerc, enemyMerc];
  assert.equal(combat.selectBaseObjectiveTarget(t1Base), enemyMerc);
  enemyMerc.hp = 0;
  const chosenPlayer = combat.selectBaseObjectiveTarget(t1Base);
  assert.equal(chosenPlayer?.slot, 0);
});

test('sector-rates.mjs validates, persists, and weights Battle & Base arena drops', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-arena-rates-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'rates.properties');

  assert.equal(SECTOR_RATE_DEFAULTS.battleDropsEnabled, true);
  assert.equal(SECTOR_RATE_DEFAULTS.baseDropsEnabled, true);
  assert.deepEqual(SECTOR_RATE_DEFAULTS.battleDropWeights, DEFAULT_BATTLE_DROP_WEIGHTS);
  assert.deepEqual(SECTOR_RATE_DEFAULTS.baseDropWeights, DEFAULT_BASE_DROP_WEIGHTS);

  const custom = {
    ...SECTOR_RATE_DEFAULTS,
    battleDropsEnabled: false,
    battleDropIntervalSec: 12.5,
    battleDropMaxActive: 3,
    battleDropWeights: { 5: 50, 7: 10, 8: 15, 9: 20, 10: 5 },
    baseDropsEnabled: true,
    baseDropIntervalSec: 30,
    baseDropMaxActive: 2,
    baseDropWeights: { 5: 10, 6: 40, 7: 10, 8: 20, 9: 10, 10: 10 },
  };
  await saveSectorRates(custom, file);
  const loaded = await readSectorRates(file);
  assert.equal(loaded.battleDropsEnabled, false);
  assert.equal(loaded.battleDropIntervalSec, 12.5);
  assert.equal(loaded.battleDropMaxActive, 3);
  assert.deepEqual(loaded.battleDropWeights, custom.battleDropWeights);
  assert.equal(loaded.baseDropIntervalSec, 30);
  assert.deepEqual(loaded.baseDropWeights, custom.baseDropWeights);

  assert.throws(() => validateSectorRates({ ...SECTOR_RATE_DEFAULTS, battleDropIntervalSec: 0 }), RangeError);
  assert.throws(() => validateSectorRates({ ...SECTOR_RATE_DEFAULTS, baseDropWeights: { 6: 10, 99: 10 } }), RangeError);
  assert.equal(pickWeightedArenaDropType({ 5: 10, 8: 30 }, () => 0, { allowedTypes: BATTLE_DROP_TYPES }), 5);
  assert.equal(pickWeightedArenaDropType({ 5: 10, 8: 30 }, () => 10, { allowedTypes: BATTLE_DROP_TYPES }), 8);
  assert.equal(pickWeightedArenaDropType({ 10: 100 }, () => 0, { allowedTypes: BASE_DROP_TYPES.filter(t => t !== 10) }), null);
});

test('ServerMatchRoom spawns Battle arena drops with cap/FG-ammo gate and runs Base type 6 team-only Rebirth', async () => {
  // Battle arena drops (rule 0, wireId 1 = Login)
  const battleRoom = new ServerMatchRoom({
    roomNumber: 901,
    run: 1,
    rule: 0,
    mapWireId: 1,
    matchSeed: 7,
    sectorRates: {
      ...SECTOR_RATE_DEFAULTS,
      battleDropsEnabled: true,
      battleDropIntervalSec: 1,
      battleDropMaxActive: 1,
      battleDropWeights: { 5: 100, 7: 0, 8: 0, 9: 0, 10: 500 },
    },
    slots: [
      { slot: 0, name: 'A', type: 1, level: 10, position: 0x70, hp: 500 },
      { slot: 1, name: 'B', type: 1, level: 10, position: 0x51, hp: 500 },
    ],
  });
  await battleRoom.init();
  battleRoom.phase = 'playing';
  const spawned = battleRoom.spawnArenaDropIfDue(1.0);
  assert.ok(spawned);
  assert.equal(spawned.type, 5, 'FG ammo (10) skipped when no player has a field gun equipped');
  assert.equal(battleRoom.spawnArenaDropIfDue(10.0), null, 'respects battleDropMaxActive = 1');
  assert.ok(battleRoom.pendingEvents.some(e => e.type === 'arena-drop-spawned' && e.dropType === 5));

  // Move slot 0 onto the drop and verify pickup emits drop-picked and heals 10% (50 HP).
  const p0 = battleRoom.players.get(0);
  p0.hp = 200;
  p0.sim.x = spawned.x;
  p0.sim.z = spawned.z;
  battleRoom.pendingEvents.length = 0;
  battleRoom.stepDrops(1 / 60);
  assert.equal(p0.hp, 250);
  assert.ok(battleRoom.pendingEvents.some(e => e.type === 'drop-picked' && e.dropType === 5 && e.slot === 0));
  p0.fieldGun = { applyPickup(t) { this.picked = t; return true; } };
  assert.equal(battleRoom.applyDropPickup(10, spawned, 0), true);
  assert.equal(p0.fieldGun.picked, 10);
  battleRoom.stop();

  // Base mode type 6 Rebirth (team-only)
  const baseRoom = new ServerMatchRoom({
    roomNumber: 902,
    run: 2,
    rule: 3,
    mapWireId: 1,
    matchSeed: 9,
    slots: [
      { slot: 0, name: 'Blue0', type: 1, level: 10, position: 0x70, hp: 500 }, // team 1
      { slot: 1, name: 'Blue1', type: 1, level: 10, position: 0x72, hp: 500 }, // team 1
      { slot: 2, name: 'Red2', type: 1, level: 10, position: 0x51, hp: 500 },  // team 2
    ],
  });
  await baseRoom.init();
  baseRoom.phase = 'playing';
  baseRoom.sectorDeathStartedAt = 123;
  const b0 = baseRoom.players.get(0);
  const b1 = baseRoom.players.get(1);
  const r2 = baseRoom.players.get(2);
  b1.dead = true; b1.hp = 0; b1.pvpRespawnAt = 999; b1.pvpRespawnDuration = 5;
  r2.dead = true; r2.hp = 0;
  baseRoom.recoverTeam(b0.slot, baseRoom.recoveryEpoch + 1, { x: 10, y: 0, z: 10 });
  assert.equal(b1.dead, false);
  assert.equal(b1.hp, b1.maxHp);
  assert.equal(b1.pvpRespawnAt, null);
  assert.equal(r2.dead, true, 'opposing team player must NOT be revived by Team 1 Rebirth');
  assert.equal(r2.hp, 0);
  assert.equal(baseRoom.sectorDeathStartedAt, 123, 'Base mode Rebirth does not clear sectorDeathStartedAt');
  baseRoom.stop();
});

test('nativeDropPickupNotice and SectorCombat.applyDropPickup emit pickup notices only for local picker', () => {
  assert.equal(nativeDropPickupNotice(31), 'Congratulations!  You have obtained an energy field.');
  assert.equal(nativeDropPickupNotice(32), 'Congratulations!  You have obtained Bot-stract.');
  assert.equal(nativeDropPickupNotice(33), 'Congratulations!  You have obtained a disk.');
  assert.equal(nativeDropPickupNotice(39), 'Congratulations!  You got a green chest!');
  assert.equal(nativeDropPickupNotice(40), null, 'string 531 is blank');
  assert.equal(nativeDropPickupNotice(43), "Congratulations!  You got a 'S' !");
  assert.equal(nativeDropPickupNotice(44), "Congratulations!  You got a 'T' !");

  const world = makeFlatWorld();
  const model = makeDummyModel();
  const sim = new SectorSimulation(world, { motion: model.motion, spawn: [0, 0, 0], radius: 20 });
  const sector = {
    scene: { width: 10, height: 10, tileSize: 100, markers: [] },
    dungeon: { blocks: [{ valid: [], trigger: [], bounds: { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 } }] },
    monsterDefinitions: { records: [] },
    monsterPlacements: [],
  };
  const combat = new SectorCombat(sector, world, sim, makeChar(), model, new Map(), {
    rule: 2, localPlayerSlot: 0,
  });
  assert.equal(combat.applyDropPickup(39, { x: 0, y: 0, z: 0 }, 0), true);
  assert.ok(combat.events.some(e => e.type === 'drop-pickup-notice' && e.dropType === 39));
  const before = combat.events.length;
  assert.equal(combat.applyDropPickup(39, { x: 0, y: 0, z: 0 }, 1), false);
  assert.equal(combat.events.length, before);
  assert.equal(combat.applyDropPickup(40, { x: 0, y: 0, z: 0 }, 0), false);
});

test('Boss Crisis Escape group 38 triggers only with > 2 nearby living players and fields[51] roll', () => {
  const bossModel = makeDummyModel();
  const bossDef = makeDef(500, 'boss', makeBaseFields({ crisisRadius: 200, crisisPct: 100 }));
  const boss = { id: 0, definition: bossDef, model: bossModel, scale: 1 };
  assert.equal(nativeEnemyCrisisEscapeReady({ enemy: boss, nearbyLivingPlayers: 2, random: () => 0 }), false);
  assert.equal(nativeEnemyCrisisEscapeReady({ enemy: boss, nearbyLivingPlayers: 3, random: () => 0 }), true);

  const world = makeFlatWorld();
  const playerModel = makeDummyModel();
  const sim = new SectorSimulation(world, { motion: playerModel.motion, spawn: [0, 0, 0], radius: 20 });
  const sector = {
    scene: { width: 10, height: 10, tileSize: 100, markers: [] },
    dungeon: { blocks: [{ valid: [], trigger: [], bounds: { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 } }] },
    monsterDefinitions: { records: [bossDef] },
    monsterPlacements: [],
  };
  const combat = new SectorCombat(sector, world, sim, makeChar(), playerModel, new Map([['boss', bossModel]]), {
    rule: 2,
    localPlayerSlot: 0,
    random: () => 0,
    remotePlayers: [
      { slot: 1, name: 'P2', type: 1, hp: 500, maxHp: 500, position: 0, x: 50, y: 0, z: 0 },
      { slot: 2, name: 'P3', type: 1, hp: 500, maxHp: 500, position: 0, x: -50, y: 0, z: 0 },
    ],
  });
  const enemy = combat.makeEnemy({ id: 0, monster: 500, definition: bossDef, image: 'boss', x: 0, y: 0, z: 0, direction: 0 });
  enemy.active = true;
  enemy.state = 'flinch';
  enemy.group = 15;
  enemy.frameTime = 1.0;
  combat.enemies = [enemy];
  combat.step(1 / 60);
  assert.equal(enemy.group, NATIVE_ENEMY_CRISIS_ESCAPE_ACTION);
  assert.equal(enemy.protectionActive, true);
  assert.ok(combat.events.some(e => e.type === 'enemy-crisis-escape' && e.group === 38));
});

test('Zero-length and missing animation groups fall back cleanly to group 0 (tpk_030 / spt_char030 safety)', () => {
  const model = makeDummyModel({
    groups: {
      0: { first: 0, length: 12 },
      31: { first: 0, length: 0 },
      40: { first: 0, length: 0 },
    },
  });
  const world = makeFlatWorld();
  const sim = new SectorSimulation(world, { motion: model.motion, spawn: [0, 0, 0], radius: 20 });
  assert.equal(sim.clipLength(31), 12);
  assert.equal(sim.clipLength(42), 12);
  const frame = clipFrame(model, { group: 31, frameTime: 0.1 });
  assert.ok(Number.isInteger(frame) && frame >= 0 && frame < 12);
  const sector = {
    scene: { width: 10, height: 10, tileSize: 100, markers: [] },
    dungeon: { blocks: [{ valid: [], trigger: [], bounds: { xMin: -1000, xMax: 1000, zMin: -1000, zMax: 1000 } }] },
    monsterDefinitions: { records: [] },
    monsterPlacements: [],
  };
  const combat = new SectorCombat(sector, world, sim, makeChar(), model, new Map(), { rule: 2 });
  assert.equal(combat.duration({ model, group: 40 }), 12 / SETTINGS.updatesPerSecond);
  assert.equal(combat.duration({ model, group: 42 }), 12 / SETTINGS.updatesPerSecond);
});
