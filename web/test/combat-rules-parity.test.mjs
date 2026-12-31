import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  ServerMatchRoom,
  nativeHitScoreLevelFactor,
  nativeHitScoreDelta,
} from '../server/match-room.mjs';
import {
  SETTINGS,
  SectorSimulation,
  authoredStepScale,
  makeWorld,
  sectorModelFile,
} from '../src/sector-simulation.js';
import {
  SectorCombat,
  decodeCombatMotion,
  DIRECTION_ANGLES,
} from '../src/sector-combat.js';
import {
  decodeSectorResultSlots,
  sectorResultMvp,
  sectorResultSecondaryRecipient,
  sectorResultAwards,
  sortSectorResultRows,
} from '../src/sector-result.js';
import { createNativeCrtRng } from '../src/native-rng.js';
import { encodeInputBatch, decodeInputBatch } from '../src/net-protocol.js';

const DT_60 = SETTINGS.simulationStep; // 1 / 60 s (60 Hz architecture)

const readAsset = async name =>
  JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));

const sector0 = await readAsset('sector-0');
const hsModel = decodeCombatMotion(await readAsset('sector-hs'));
const bulletEffects = await readAsset('sector-bullet-effects');
const labelContract = await readAsset('combat-labels');
const transformRules = await readAsset('player-transformation');

function createRecordingConn(slot, name = `Bot${slot}`, extra = {}) {
  const calls = {
    kills: [],
    pickups: [],
    deathChecks: [],
    hitInfos: [],
    finishes: [],
  };
  return {
    calls,
    conn: {
      connected: true,
      room: { number: 201, ownSlot: slot },
      sector: { run: extra.run ?? 501, rule: extra.rule ?? 0, map: extra.map ?? 0, phase: 'playing', drops: [] },
      character: {
        name,
        type: 1,
        level: extra.level ?? 20,
        hp: extra.hp ?? 1000,
        speed: 1000,
        equipment: extra.equipment ?? Array(19).fill(0),
        attackMin: extra.attackMin ?? 60,
        attackMax: extra.attackMax ?? 60,
        defense: 0,
        guardReduction: extra.guardReduction ?? 0,
        criticalChance: 0,
        evade: 0,
        hpPack: 0,
        hpPackCount: 0,
        revivalPack: 0,
        revivalPackCount: 0,
      },
      async reportSectorKill(run, id, monster, s) { calls.kills.push({ run, id, monster, s }); },
      async pickupSectorDrop(run, kind, type) { calls.pickups.push({ run, kind, type }); },
      async beginSectorDeath(run) { calls.deathChecks.push(run); },
      async reportGameHitInfo(run, primaryHitScore, secondaryHitScore) {
        calls.hitInfos.push({ run, primaryHitScore, secondaryHitScore });
      },
      async finishSector(run, outcome, hitCredit, winnerTeam, details) {
        calls.finishes.push({ run, outcome, hitCredit, winnerTeam, details });
      },
    },
  };
}

function makeBoxVolume(kind, minX, maxX, minZ, maxZ, topY, minY = 0) {
  return {
    kind,
    translation: [0, 0, 0],
    bounds: [minX, maxX, minY, topY, minZ, maxZ],
    minY,
    nativeTop: topY,
    height: topY,
    worldXZ: [minX, maxX, minZ, maxZ],
    planes: [
      [1, 0, 0, -maxX],
      [-1, 0, 0, minX],
      [0, 0, 1, -maxZ],
      [0, 0, -1, minZ],
      [0, 1, 0, -topY],
      [0, -1, 0, minY],
    ],
    points: [
      [minX, minY, minZ], [maxX, minY, minZ],
      [minX, topY, minZ], [maxX, topY, minZ],
      [minX, minY, maxZ], [maxX, minY, maxZ],
      [minX, topY, maxZ], [maxX, topY, maxZ],
    ],
  };
}

function float32Bits(value) {
  const buf = new ArrayBuffer(4);
  const view = new DataView(buf);
  view.setFloat32(0, value, true);
  return view.getUint32(0, true);
}

// ============================================================================
// 1. Native Hit-Score Accumulators (0x594080), lastAttackerSlot, 0x2b3d/0x2b3b
// ============================================================================

test('0x594080 nativeHitScoreLevelFactor matches exact IEEE-754 float32 table for all level diffs', () => {
  const expected = [
    [10, 20, 0x3f000000, 0.50], // diff +10 (>= 5)
    [10, 15, 0x3f000000, 0.50], // diff +5
    [10, 14, 0x3ef5c28f, 0.48], // diff +4
    [10, 13, 0x3eeb851f, 0.46], // diff +3
    [10, 12, 0x3ee147ae, 0.44], // diff +2
    [10, 11, 0x3ed70a3d, 0.42], // diff +1
    [10, 10, 0x3ed70a3d, 0.42], // diff  0
    [10, 9,  0x3ed70a3d, 0.42], // diff -1
    [10, 8,  0x3ecccccd, 0.40], // diff -2
    [10, 7,  0x3ec28f5c, 0.38], // diff -3
    [10, 6,  0x3eb851ec, 0.36], // diff -4
    [10, 5,  0x3eae147b, 0.34], // diff -5
    [20, 1,  0x3eae147b, 0.34], // diff -19 (<= -5)
  ];
  for (const [atk, tgt, bits, approx] of expected) {
    const f = nativeHitScoreLevelFactor(atk, tgt);
    assert.equal(float32Bits(f), bits, `diff=${tgt - atk} expected 0x${bits.toString(16)}`);
    assert.equal(f, Math.fround(approx));
  }
});

test('Battle (rule 0) tracks PvP hitScore, lastAttackerSlot, void vs combat deathReason, and emits 0x2b3d + 0x2b3b', async () => {
  const run = 601;
  const c0 = createRecordingConn(0, 'Alpha', { rule: 0, run, level: 10, hp: 500, attackMin: 150, attackMax: 150 });
  const c1 = createRecordingConn(1, 'Beta', { rule: 0, run, level: 15, hp: 500, attackMin: 60, attackMax: 60 });
  const room = new ServerMatchRoom({
    roomNumber: 201, run, rule: 0, mapWireId: 1, matchSeed: 42,
    slots: [
      { slot: 0, type: 1, position: 0x70 },
      { slot: 1, type: 1, position: 0x51 },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  assert.equal(p0.lastAttackerSlot, 0xffff);
  assert.equal(p1.lastAttackerSlot, 0xffff);

  // Place p0 striking p1 (diff = 15 - 10 = +5 -> levelFactor 0.50f).
  p0.sim.setGroup(7);
  const hpBefore = p1.hp;
  room.applySlotStrikePlayer(p0, p1);
  const dealt = hpBefore - p1.hp;
  assert.ok(dealt > 0);
  assert.equal(p1.lastAttackerSlot, 0);
  const expectedDelta = nativeHitScoreDelta(dealt, nativeHitScoreLevelFactor(10, 15), 1.0);
  assert.equal(p0.hitScore, expectedDelta);
  assert.equal(p0.hitCredit, Math.trunc(expectedDelta));

  // Void fall on p1 while alive -> deathReason = 1, triggers 0x2b3d on elimination.
  p1.sim.y = -1100;
  room.stepTick();
  assert.equal(p1.dead, true);
  assert.equal(p1.voidDefeat, true);
  assert.equal(p1.lastDeathReason, 1);
  assert.ok(c0.calls.hitInfos.length >= 1, '0x2b3d emitted on PvP elimination/settlement');
  assert.equal(c0.calls.hitInfos.at(-1).primaryHitScore, Math.trunc(expectedDelta));
  assert.equal(c0.calls.hitInfos.at(-1).secondaryHitScore, 0, 'Battle secondaryHitScore is always 0');

  assert.equal(c1.calls.finishes.length, 1);
  assert.deepEqual(c1.calls.finishes[0].details, {
    secondaryHitScore: 0,
    killerSlot: 0,
    deathReason: 1,
  });
  assert.equal(c0.calls.finishes[0].details.killerSlot, 0xffff);
  assert.equal(c0.calls.finishes[0].details.secondaryHitScore, 0);
  room.stop();
});

test('Sector (rule 2) accumulates bossHitScore (+0xb20) ONLY on final-block VIP hits and passes 0x2b3d + killerSlot 0xffff', async () => {
  const run = 602;
  const c0 = createRecordingConn(0, 'Solo', { rule: 2, run, level: 20, hp: 1000, attackMin: 150, attackMax: 150 });
  const room = new ServerMatchRoom({
    roomNumber: 202, run, rule: 2, mapWireId: 0, matchSeed: 7,
    slots: [{ slot: 0, type: 1, position: 0x70 }],
    getGameConnection: () => c0.conn,
  });
  await room.init();
  const p0 = room.players.get(0);
  const totalBlocks = room.bundle.sectorData.dungeon.blocks.length;
  assert.ok(totalBlocks > 1);

  // Non-final block VIP hit must NOT add to bossHitScore (+0xb20).
  const earlyEnemy = room.combat.enemies.find(e => e.active && e.id < 128);
  earlyEnemy.vip = true;
  earlyEnemy.hp = 5000;
  p0.sim.setGroup(7);
  const hp1 = earlyEnemy.hp;
  room.applySlotStrikeEnemy(p0, earlyEnemy);
  const dmg1 = hp1 - earlyEnemy.hp;
  assert.ok(dmg1 > 0);
  assert.equal(p0.bossHitScore, 0, 'non-final block VIP does not accrue bossHitScore');
  const isBoss1 = Number(earlyEnemy.definition.fields[7]) !== 0;
  const expectedHit1 = nativeHitScoreDelta(dmg1, 1.0, isBoss1 ? 1.5 : 0.25);
  assert.equal(p0.hitScore, expectedHit1);

  // Advance to final block and strike a block VIP NPC.
  room.combat.enterBlock(totalBlocks - 1);
  assert.equal(room.isFinalSectorBlock(), true);
  const bossNpc = room.combat.enemies.find(e => e.active && e.id < 128);
  bossNpc.vip = true;
  bossNpc.hp = 5000;
  const hp2 = bossNpc.hp;
  room.applySlotStrikeEnemy(p0, bossNpc);
  const dmg2 = hp2 - bossNpc.hp;
  assert.ok(dmg2 > 0);
  const isBoss2 = Number(bossNpc.definition.fields[7]) !== 0;
  const expectedDelta2 = nativeHitScoreDelta(dmg2, 1.0, isBoss2 ? 1.5 : 0.25);
  assert.equal(p0.bossHitScore, expectedDelta2);
  assert.equal(p0.hitScore, Math.fround(expectedHit1 + expectedDelta2));

  // Field-Gun hit in Sector uses levelFactor * 1.0.
  const fgTargetLevel = room.npcScoreLevel(bossNpc, p0.level);
  room.applySlotStrikeEnemy(p0, bossNpc, { fieldGunHeading: 0, fieldGunDamage: 90 });
  const expectedFgDelta = nativeHitScoreDelta(90, nativeHitScoreLevelFactor(p0.level, fgTargetLevel), 1.0);
  assert.equal(p0.hitScore, Math.fround(Math.fround(expectedHit1 + expectedDelta2) + expectedFgDelta));
  assert.equal(p0.bossHitScore, Math.fround(expectedDelta2 + expectedFgDelta));

  // Settle Sector clear -> emits 0x2b3d with secondaryHitScore = trunc(bossHitScore) and killerSlot 0xffff.
  room.settleAllConnections('clear');
  assert.equal(c0.calls.hitInfos.length, 1);
  assert.equal(c0.calls.hitInfos[0].primaryHitScore, Math.trunc(p0.hitScore));
  assert.equal(c0.calls.hitInfos[0].secondaryHitScore, Math.trunc(p0.bossHitScore));
  assert.equal(c0.calls.finishes.length, 1);
  assert.deepEqual(c0.calls.finishes[0].details, {
    secondaryHitScore: Math.trunc(p0.bossHitScore),
    killerSlot: 0xffff,
    deathReason: 0,
  });
  room.stop();
});

test('Base (rule 3) accumulates hitScore, mercHitScore, baseHitScore (player + merc) and tracks merc killerSlot + respawn reset', async () => {
  const run = 603;
  const c0 = createRecordingConn(0, 'Blue0', { rule: 3, run, level: 20, hp: 1000, attackMin: 150, attackMax: 150 });
  const c1 = createRecordingConn(1, 'Red1', { rule: 3, run, level: 25, hp: 1000, attackMin: 100, attackMax: 100 });
  const room = new ServerMatchRoom({
    roomNumber: 203, run, rule: 3, mapWireId: 0, matchSeed: 99,
    slots: [
      { slot: 0, type: 1, position: 0x70 }, // team 1
      { slot: 1, type: 1, position: 0x51 }, // team 2
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);

  const redBase = room.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 2);
  assert.ok(redBase, 'Red Base objective exists');
  const baseLevel = room.npcScoreLevel(redBase, p0.level);
  assert.equal(baseLevel, 35);

  // 1. Player 0 melee hits Red Base -> both hitScore (+0xb1c) and baseHitScore (+0xb28) use levelFactor(20, 35) * 1.5.
  p0.sim.setGroup(7);
  const baseHpBefore = redBase.hp;
  room.applySlotStrikeEnemy(p0, redBase);
  const meleeDmg = baseHpBefore - redBase.hp;
  assert.ok(meleeDmg > 0);
  const expectedMeleeBase = nativeHitScoreDelta(meleeDmg, nativeHitScoreLevelFactor(20, 35), 1.5);
  assert.equal(p0.hitScore, expectedMeleeBase);
  assert.equal(p0.baseHitScore, expectedMeleeBase);

  // 2. Player 0 Field-Gun hits Red Base -> levelFactor(20, 35) * 1.0 into both hitScore and baseHitScore.
  room.applySlotStrikeEnemy(p0, redBase, { fieldGunHeading: 0, fieldGunDamage: 120 });
  const expectedFgBase = nativeHitScoreDelta(120, nativeHitScoreLevelFactor(20, 35), 1.0);
  assert.equal(p0.hitScore, Math.fround(expectedMeleeBase + expectedFgBase));
  assert.equal(p0.baseHitScore, Math.fround(expectedMeleeBase + expectedFgBase));

  // 3. Player 0's owned Base mercenary hits Red Base -> mercHitScore (+0xb24) AND baseHitScore (+0xb28).
  const blueMerc = {
    id: 128,
    ownerSlot: 0,
    team: 3,
    baseTeam: 1,
    level: 20,
    definition: { fields: Array(15).fill('0'), combat: { impactType: 0 } },
    facing: 0,
    group: 7,
  };
  room.handleServerNpcDamage({ source: blueMerc, target: redBase, damage: 150, ranged: false, ownerSlot: 0 });
  const expectedMercBase = nativeHitScoreDelta(150, nativeHitScoreLevelFactor(20, 35), 1.5);
  assert.equal(p0.mercHitScore, expectedMercBase);
  assert.equal(p0.baseHitScore, Math.fround(Math.fround(expectedMeleeBase + expectedFgBase) + expectedMercBase));

  // 4. Player 0's owned Base mercenary hits Red Player 1 -> mercHitScore (+0xb24) AND p1.lastAttackerSlot = 0.
  const pl1 = room.getCombatPlayersList().find(pl => pl.slot === 1);
  blueMerc.definition = {
    fields: Array(15).fill('0'),
    damageColumns: [90, 90],
    combat: { impactType: 0 },
  };
  const p1HpBefore = p1.hp;
  const hitRes = room.handleEnemyPlayerHit(pl1, blueMerc, null);
  assert.equal(hitRes, 'hit');
  const mercPvpDmg = p1HpBefore - p1.hp;
  assert.ok(mercPvpDmg > 0);
  assert.equal(p1.lastAttackerSlot, 0, 'mercenary owner slot recorded in +0xf58');
  const expectedMercPvp = nativeHitScoreDelta(mercPvpDmg, nativeHitScoreLevelFactor(20, 25), 1.0);
  assert.equal(p0.mercHitScore, Math.fround(expectedMercBase + expectedMercPvp));

  // Primary in Base = ftol(hitScore + mercHitScore); secondary = ftol(baseHitScore).
  const expectedPrimary = Math.trunc(Math.fround(p0.hitScore + p0.mercHitScore));
  const expectedSecondary = Math.trunc(p0.baseHitScore);
  assert.equal(p0.hitCredit, expectedPrimary);

  // Settle Base win -> verifies 0x2b3d and 0x2b3b handoff.
  room.settleAllConnections('clear', 1);
  assert.equal(c0.calls.hitInfos.at(-1).primaryHitScore, expectedPrimary);
  assert.equal(c0.calls.hitInfos.at(-1).secondaryHitScore, expectedSecondary);
  assert.equal(c1.calls.finishes[0].details.killerSlot, 0);

  // Respawn resets lastAttackerSlot (+0xf58) back to 0xffff.
  room.respawnPvpSlot(p1);
  assert.equal(p1.lastAttackerSlot, 0xffff);
  assert.equal(p1.lastDeathReason, 0);
  room.stop();
});

test('sector-result.js matches 0x5b62b0 selection sort, rows[0] MVP, Battle rows[1] Acha, and Sector/Base strict-max signed +0xa6 tie-break', () => {
  const payload = Buffer.alloc(0xfa);
  payload[0] = 1;
  // Slot 0: points 100, secondary 50
  // Slot 1: points 200, secondary 50 (beats slot 0 in points -> earlier in sorted rows -> wins +0xa6 tie!)
  // Slot 2: points 200, secondary -1 (signed i16 0xffff, must NOT beat positive secondary scores!)
  payload.writeInt16LE(100, 0x96 + 0 * 2);
  payload.writeInt16LE(50,  0xa6 + 0 * 2);
  payload.writeInt16LE(200, 0x96 + 1 * 2);
  payload.writeInt16LE(50,  0xa6 + 1 * 2);
  payload.writeInt16LE(200, 0x96 + 2 * 2);
  payload.writeInt16LE(-1,  0xa6 + 2 * 2);

  // Pass players out of slot order to verify 0x5b6de0 ascending slot-order loading before 0x5b62b0 sort.
  const rows = decodeSectorResultSlots(payload, [
    { slot: 2, name: 'Two' },
    { slot: 0, name: 'Zero' },
    { slot: 1, name: 'One' },
  ]);
  assert.deepEqual(rows.map(r => r.slot), [1, 2, 0]);
  assert.equal(sectorResultMvp(rows).slot, 1);

  // Battle (rule 0/1): secondary is always rows[1] (Acha), ignoring +0xa6.
  assert.equal(sectorResultSecondaryRecipient(rows, 0).slot, 2);
  assert.equal(sectorResultSecondaryRecipient(rows, 1).slot, 2);

  // Sector (rule 2) & Base (rule 3): strict > over sorted rows on signed i16 +0xa6; tie keeps earlier sorted row (slot 1).
  assert.equal(sectorResultSecondaryRecipient(rows, 2).slot, 1);
  assert.equal(sectorResultSecondaryRecipient(rows, 3).slot, 1);

  // Unsigned 0xffff passed directly into sectorResultSecondaryRecipient still compares as signed -1.
  const synthetic = sortSectorResultRows([
    { slot: 0, points: 50, secondaryScore: 0 },
    { slot: 1, points: 40, secondaryScore: 0xffff },
  ]);
  assert.equal(sectorResultSecondaryRecipient(synthetic, 2).slot, 0);
  const awards = sectorResultAwards(rows, 3, 100, 50);
  assert.deepEqual(awards.map(a => [a.sprite, a.recipient.slot]), [
    ['tag_gamemvp', 1],
    ['tag_basedest', 1],
  ]);
});

// ============================================================================
// 2. Base-Mode (rule === 3) Alternate Motion Vtable 0x9d3134 vs Sector (rule === 2)
// ============================================================================

test('Sector (rule 2) keeps +0x8f8 inactive (teammates never block), while Base (rule 3) enables 0x9d3134 +0x8f8 & 0x545710 team filtering', async () => {
  // Sector room: slot 0 walks straight through slot 1.
  const secRoom = new ServerMatchRoom({
    roomNumber: 204, run: 604, rule: 2, mapWireId: 0, matchSeed: 1,
    slots: [
      { slot: 0, type: 1, position: 0x70 },
      { slot: 1, type: 1, position: 0x50 },
    ],
  });
  await secRoom.init();
  const s0 = secRoom.players.get(0);
  const s1 = secRoom.players.get(1);
  assert.equal(s0.sim.baseModeMotionArbitration, null);
  Object.assign(s0.sim, { x: 0, y: 0, z: 0, grounded: true });
  Object.assign(s1.sim, { x: 0, y: 0, z: -20, grounded: true });
  // Make flat floor for clean isolation.
  secRoom.world.playerGround = () => 0;
  secRoom.world.ground = () => 0;
  secRoom.world.blocked = () => false;
  secRoom.world.blockedMove = () => false;
  assert.equal(secRoom.combat.playerOtherPlayerQuery(0, 0, -10, 0, 1, 0, hsModel), null);
  s0.sim.step({ down: true }, DT_60);
  assert.ok(s0.sim.z < 0, 'Sector player walks freely through teammate (+0x8f8 == 0)');
  secRoom.stop();

  // Base room: slot 0 blocked by slot 1 (equal height type 4), skips on actions {59, 61, 62, 63, 64} and externalControl,
  // and 0x545710 filters NPCs by opposing team.
  const baseRoom = new ServerMatchRoom({
    roomNumber: 205, run: 605, rule: 3, mapWireId: 0, matchSeed: 1,
    slots: [
      { slot: 0, type: 1, position: 0x70 }, // team 1
      { slot: 1, type: 1, position: 0x51 }, // team 2
    ],
  });
  await baseRoom.init();
  const b0 = baseRoom.players.get(0);
  const b1 = baseRoom.players.get(1);
  assert.equal(typeof b0.sim.baseModeMotionArbitration, 'function');
  baseRoom.world.playerGround = () => 0;
  baseRoom.world.ground = () => 0;
  baseRoom.world.blocked = () => false;
  baseRoom.world.blockedMove = () => false;
  baseRoom.world.volumes = [];

  Object.assign(b0.sim, { x: 0, y: 0, z: 0, grounded: true, facing: 0 });
  Object.assign(b1.sim, { x: 0, y: 0, z: -30, grounded: true, facing: Math.PI });
  // Moving toward b1 at equal height -> P.type === 4 holds position!
  b0.sim.step({ down: true }, DT_60);
  assert.equal(b0.sim.x, 0);
  assert.equal(b0.sim.z, 0, 'Base player-only P.type 4 holds pre-move position');

  // Action groups {59, 61, 62, 63, 64} and externalControl skip 0x48fcf0 (+0x8f8).
  for (const skippedGroup of [59, 61, 62, 63, 64]) {
    assert.equal(
      baseRoom.combat.playerOtherPlayerQuery(0, 0, -20, 0, skippedGroup, 0, hsModel, null),
      null,
      `group ${skippedGroup} skips 0x48fcf0`
    );
  }
  assert.equal(
    baseRoom.combat.playerOtherPlayerQuery(0, 0, -20, 0, 1, 0, hsModel, { anchor: { x: 0, y: 0, z: 0 } }),
    null,
    'externalControl skips 0x48fcf0'
  );

  // 0x545710 team filtering: friendly Base NPC ignored, opposing Base NPC collides, actions {59, 63} skip.
  const friendlyNpc = {
    id: 10, active: true, state: 'idle', hp: 500, x: 200, y: 0, z: 0, facing: 0, scale: 1,
    team: 1, baseTeam: 1, isBaseObjective: false, group: 0,
    model: hsModel, definition: { combat: { bodyCollision: true } },
  };
  const enemyNpc = {
    id: 11, active: true, state: 'idle', hp: 500, x: 200, y: 0, z: 0, facing: 0, scale: 1,
    team: 2, baseTeam: 2, isBaseObjective: false, group: 0,
    model: hsModel, definition: { combat: { bodyCollision: true } },
  };
  baseRoom.combat.enemies = [friendlyNpc, enemyNpc];
  assert.equal(
    baseRoom.combat.playerBodyQuery(200, 0, 0, 0, null, hsModel, { slot: 0, position: 0x70, group: 1 })?.enemy?.id,
    11,
    '0x545710 skips team-1 friendly NPC and collides with team-2 opposing NPC'
  );
  assert.equal(
    baseRoom.combat.playerBodyQuery(200, 0, 0, 0, null, hsModel, { slot: 0, position: 0x70, group: 59 }),
    null,
    '0x545710 skips action 59'
  );
  assert.equal(
    baseRoom.combat.playerBodyQuery(200, 0, 0, 0, null, hsModel, { slot: 0, position: 0x70, group: 63 }),
    null,
    '0x545710 skips action 63'
  );
  baseRoom.stop();
});

test('Base-mode 0x5da1f0 enforces stationary Player > NPC and moving Player+NPC+OBJ > Player+NPC+FLU > Player-only precedence at 60 Hz', async () => {
  const baseRoom = new ServerMatchRoom({
    roomNumber: 206, run: 606, rule: 3, mapWireId: 0, matchSeed: 1,
    slots: [
      { slot: 0, type: 1, position: 0x70 }, // team 1
      { slot: 1, type: 1, position: 0x51 }, // team 2
    ],
  });
  await baseRoom.init();
  const b0 = baseRoom.players.get(0);
  const b1 = baseRoom.players.get(1);
  const opposingNpc = {
    id: 12, active: true, state: 'idle', hp: 500, x: 0, y: 0, z: -10, facing: 0, scale: 1,
    team: 2, baseTeam: 2, isBaseObjective: false, group: 0,
    model: hsModel, definition: { combat: { bodyCollision: true } },
  };
  baseRoom.combat.enemies = [opposingNpc];

  const objVol = makeBoxVolume(0, -100, 100, -100, 100, 40, 0);
  const fluVol = makeBoxVolume(2, -100, 100, -100, 100, 25, 0);
  baseRoom.world.volumes = [objVol, fluVol];
  baseRoom.world.playerGround = () => 0;
  baseRoom.world.ground = () => 0;
  baseRoom.world.blocked = () => false;
  baseRoom.world.blockedMove = () => false;

  // 1. Stationary path: overlapping both b1 (+0x8f8) and opposingNpc (+0x8fc) -> Player escape (0x482fc0) runs first.
  Object.assign(b0.sim, { x: 0, y: 0, z: 0, grounded: true, group: 0 });
  Object.assign(b1.sim, { x: 0, y: 0, z: -5, grounded: true, group: 0 });
  const statRes = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0x70, {
    proposalX: 0, proposalZ: 0, originX: 0, originZ: 0,
    previousY: 0, proposedY: 0, rawY: 0, group: 0, stationary: true, dt: DT_60,
    flight: false, clipCompleting: false,
    fluAt: () => null, objAt: () => null,
  });
  assert.equal(statRes.handled, true);
  assert.equal(statRes.mode, 'stationary-player');

  // 2. Moving Priority 1: Player + NPC + OBJ outranks Player + NPC + FLU -> assigns OBJ top height (40, not FLU 25).
  const pnoRes = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0x70, {
    proposalX: 0, proposalZ: -8, originX: 0, originZ: 0,
    previousY: 50, proposedY: 35, rawY: 35, group: 5, stationary: false, dt: DT_60,
    flight: true, clipCompleting: false,
    fluAt: () => ({ type: 1, y: 25, volume: fluVol }),
    objAt: () => ({ type: 1, y: 40, volume: objVol }),
  });
  assert.equal(pnoRes.handled, true);
  assert.equal(pnoRes.mode, 'player-npc-obj');
  assert.equal(pnoRes.y, 40, 'OBJ top height (40) beats FLU height (25)');

  // Player + NPC + OBJ type 3 -> holds position and recovers only on clipCompleting.
  const pnoHold = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0x70, {
    proposalX: 0, proposalZ: -8, originX: 0, originZ: 0,
    previousY: 10, proposedY: 20, rawY: 20, group: 5, stationary: false, dt: DT_60,
    flight: true, clipCompleting: true,
    fluAt: () => ({ type: 1, y: 25, volume: fluVol }),
    objAt: () => ({ type: 3, y: 40, volume: objVol }),
  });
  assert.equal(pnoHold.mode, 'player-npc-obj-hold');
  assert.equal(pnoHold.x, 0);
  assert.equal(pnoHold.z, 0);
  assert.equal(pnoHold.y, 10);
  assert.equal(pnoHold.land, true);

  // 3. Moving Priority 2: Player + NPC + FLU (no OBJ) with P.type === 4 & FLU type 2 -> runs 0x482ab0 60 Hz slide + assigns FLU height (25).
  Object.assign(b0.sim, { x: 0, y: 25, z: 0, facing: 0 });
  Object.assign(b1.sim, { x: 0, y: 25, z: -20 });
  Object.assign(opposingNpc, { x: 0, y: 25, z: -20 });
  const pnfRes = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0x70, {
    proposalX: 0, proposalZ: -10, originX: 0, originZ: 0,
    previousY: 25, proposedY: 25, rawY: 25, group: 1, stationary: false, dt: DT_60,
    flight: false, clipCompleting: false,
    fluAt: () => ({ type: 2, y: 25, volume: fluVol }),
    objAt: () => null,
  });
  assert.equal(pnfRes.mode, 'player-npc-flu');
  assert.equal(pnfRes.y, 25);
  const expectedSlideStep = Math.fround((b0.sim.walkPerTick) * authoredStepScale(DT_60));
  assert.ok(Math.hypot(pnfRes.x, pnfRes.z) <= expectedSlideStep + 0.5, '0x482ab0 slide preserves 60 Hz authoredStepScale');

  // 4. Moving Priority 5: Player-only type 3 (vertical-only + clamp <= 5 to 0) and type 5 (allow horizontal, block ascent).
  Object.assign(b1.sim, { x: 500, y: 0, z: -20 });
  Object.assign(b0.sim, { x: 500, y: 0, z: 0 });
  const pType3 = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0x70, {
    proposalX: 500, proposalZ: -10, originX: 500, originZ: 0,
    previousY: 0, proposedY: 4, rawY: 4, group: 5, stationary: false, dt: DT_60,
    flight: true, clipCompleting: false,
    fluAt: () => null, objAt: () => null,
  });
  assert.equal(pType3.mode, 'player-vertical');
  assert.equal(pType3.x, 500);
  assert.equal(pType3.z, 0);
  assert.equal(pType3.y, 0, 'P.type 3 clamps proposedY <= 5 to 0');

  // Type 5: ascending lower-probe-only underside contact (other at y=10, previousY=4, proposedY=6 -> 6+5=11 in [10,85], proposed > prev).
  Object.assign(b1.sim, { x: 500, y: 10, z: -20 });
  const pType5 = baseRoom.combat.resolveBaseModeMotion(b0.sim, () => hsModel, 0, 0x70, {
    proposalX: 500, proposalZ: -10, originX: 500, originZ: 0,
    previousY: 4, proposedY: 6, rawY: 6, group: 5, stationary: false, dt: DT_60,
    flight: true, clipCompleting: false,
    fluAt: () => null, objAt: () => null,
  });
  assert.equal(pType5.mode, 'player-underside');
  assert.equal(pType5.allowHorizontal, true);
  assert.equal(pType5.y, 4);
  assert.equal(pType5.blockAscent, true);

  baseRoom.stop();
});

// ============================================================================
// 3. Native CRT RNG Seeding & Gameplay/Presentation Split
// ============================================================================

test('ServerMatchRoom seeds CRT RNG from matchSeed >>> 0 and replays deterministically without presentation jitter perturbation', async () => {
  const seedA = 0x13579bdf;
  const seedB = 0x2468ace0;
  const makeRoom = async matchSeed => {
    const room = new ServerMatchRoom({
      roomNumber: 207, run: 607, rule: 2, mapWireId: 0, matchSeed,
      slots: [{ slot: 1, type: 1 }, { slot: 0, type: 1 }], // intentionally reversed slot input
    });
    assert.equal(room.rng.state, matchSeed >>> 0, 'constructor must seed CRT RNG with matchSeed >>> 0');
    await room.init();
    return room;
  };

  const roomA1 = await makeRoom(seedA);
  const roomA2 = await makeRoom(seedA);
  const roomB = await makeRoom(seedB);

  // Verify fixed ascending slot order regardless of rawSlots ordering.
  assert.deepEqual(roomA1.orderedPlayers().map(p => p.slot), [0, 1]);

  for (let t = 1; t <= 40; t++) {
    const batch = decodeInputBatch(encodeInputBatch({
      latestInputTick: t,
      commands: [{ tick: t, controls: { up: t % 2 === 0, attack: t === 10 } }],
    }));
    roomA1.enqueueInputBatch(0, batch);
    roomA2.enqueueInputBatch(0, batch);
    roomB.enqueueInputBatch(0, batch);
    roomA1.stepTick();
    roomA2.stepTick();
    roomB.stepTick();
  }
  assert.equal(roomA1.rng.state, roomA2.rng.state, 'same matchSeed produces identical CRT RNG progression');
  assert.notEqual(roomA1.rng.state, roomB.rng.state, 'distinct matchSeeds diverge cleanly');

  // Verify NPC projectile hitting an NPC consumes ZERO presentation popup-jitter draws!
  const rng = createNativeCrtRng(0x55aa55aa);
  roomA1.rng = rng;
  roomA1.combat.random = rng;
  const shooter = roomA1.combat.enemies.find(e => e.active && e.id < 128);
  const target = roomA1.combat.enemies.find(e => e.active && e.id < 128 && e.id !== shooter.id);
  shooter.team = 3;
  target.team = 0;
  target.group = 0;
  target.hp = 500;
  Object.assign(target, { x: 0, y: 0, z: -40, facing: 0 });
  roomA1.combat.world = { volumes: [], staticObjVolumes: [] };
  const shot = roomA1.combat.spawnEnemyProjectile(shooter, {
    gun: 1, bulletType: 5, origin: [0, 40, 20], headingDegrees: 90, damage: 45,
  });
  const stateBefore = rng.state;
  for (let i = 0; i < 6 && shot.state === 'flight'; i++) {
    roomA1.combat.stepEnemyProjectiles(DT_60);
  }
  assert.equal(target.hp, 455, 'NPC projectile damaged target NPC');
  assert.equal(rng.state, stateBefore, 'NPC projectile impact must NOT consume presentation popup-jitter CRT draws');

  roomA1.stop();
  roomA2.stop();
  roomB.stop();
});

// ============================================================================
// 4. Cross-Peer NPC Projectile Visibility & Full-Map Kind-0 OBJ Terrain (0x5ecb00)
// ============================================================================

test('NPC projectiles resolve player, NPC, and full-map kind-0 OBJ terrain hits off-camera and skip Holodeck Battle', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 208, run: 608, rule: 2, mapWireId: 0, matchSeed: 123,
    slots: [{ slot: 0, type: 1 }, { slot: 1, type: 1 }],
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  Object.assign(p0.sim, { x: 2000, y: 0, z: 2000 });
  Object.assign(p1.sim, { x: 0, y: 0, z: 0, facing: 0 });
  const shooter = room.combat.enemies.find(e => e.active && e.id < 128);

  // Wall exists ONLY in full-map staticObjVolumes (projectileVolumes is empty as if camera-culled)
  // AND monsterBulletInView always returns false (completely off-camera).
  const wall = makeBoxVolume(0, 900, 1100, -400, -200, 100, 0);
  room.combat.world = {
    staticObjVolumes: [wall],
    projectileVolumes: [],
    volumes: [wall],
    monsterBulletInView: () => false,
  };

  // 1. Off-camera player hit still lands unconditionally.
  const playerShot = room.combat.spawnEnemyProjectile(shooter, {
    gun: 1, bulletType: 5, origin: [0, 50, -100], headingDegrees: 270, damage: 53,
  });
  for (let i = 0; i < 4 && playerShot.nativeState === 0; i++) {
    room.combat.stepEnemyProjectiles(DT_60);
  }
  assert.equal(playerShot.nativeState, 1, 'off-camera NPC projectile hits player');
  assert.equal(p1.hp, 947);

  // 2. Off-camera full-map static kind-0 OBJ wall stops projectile at previous (state = 2).
  const wallShot = room.combat.spawnEnemyProjectile(shooter, {
    gun: 1, bulletType: 5, origin: [1000, 50, -300], headingDegrees: 0, damage: 53,
  });
  const originPos = wallShot.position;
  room.combat.stepEnemyProjectiles(DT_60);
  assert.equal(wallShot.nativeState, 2, 'off-camera static kind-0 OBJ wall stops bullet (0x5ecb00)');
  assert.deepEqual(wallShot.position, originPos, 'bullet stops at previous position on terrain hit');

  // 3. Off-camera solo SectorCombat also hits player without view gate.
  const flatWorld = {
    ground: () => 0,
    playerGround: () => 0,
    blocked: () => false,
    staticObjVolumes: [],
    volumes: [],
    monsterBulletInView: () => false,
  };
  const soloSim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hsModel.motion });
  const soloModels = new Map(room.bundle.monsterModels);
  const soloCombat = new SectorCombat(sector0, flatWorld, soloSim, {
    name: 'Solo', type: 1, level: 10, hp: 1000, speed: 1000,
    attackMin: 50, attackMax: 60, guardReduction: 0, criticalChance: 0, evade: 0,
    transformGaugeCapacity: 1000, equipment: Array(19).fill(0),
  }, hsModel, soloModels, {
    authorityMode: 'solo',
    random: createNativeCrtRng(1),
    progression: false,
    bulletEffects,
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
  });
  const soloShooter = soloCombat.enemies.find(e => e.active && e.id < 128);
  const soloShot = soloCombat.spawnEnemyProjectile(soloShooter, {
    gun: 1, bulletType: 5, origin: [0, 50, -100], headingDegrees: 270, damage: 53,
  });
  for (let i = 0; i < 4 && soloShot.nativeState === 0; i++) {
    soloCombat.stepEnemyProjectiles(DT_60);
  }
  assert.equal(soloShot.nativeState, 1, 'solo off-camera NPC projectile hits player unconditionally');
  assert.equal(soloCombat.hp, 947);

  // 4. Holodeck skip (0x5ecb00): Battle rule 0/1 with isHolodeck skips kind-0 OBJ terrain check.
  for (const battleRule of [0, 1]) {
    room.combat.rule = battleRule;
    room.combat.world = {
      isHolodeck: true,
      staticObjVolumes: [wall],
      volumes: [wall],
      monsterBulletInView: () => false,
    };
    const holoShot = room.combat.spawnEnemyProjectile(shooter, {
      gun: 1, bulletType: 5, origin: [1000, 50, -300], headingDegrees: 0, damage: 53,
    });
    room.combat.stepEnemyProjectiles(DT_60);
    assert.equal(holoShot.nativeState, 0, `Holodeck rule ${battleRule} skips 0x5ecb00 terrain hit`);
  }

  // 5. Real makeWorld exposes staticObjVolumes unaffected by camera updateProjectileVolumes.
  const realWorld = makeWorld(sector0, [{ meshes: [] }]);
  assert.ok(Array.isArray(realWorld.staticObjVolumes));
  assert.ok(realWorld.staticObjVolumes.length > 0);
  const initialStaticCount = realWorld.staticObjVolumes.length;
  realWorld.updateProjectileVolumes(() => false);
  assert.equal(realWorld.staticObjVolumes.length, initialStaticCount, 'staticObjVolumes stays full-map even if camera culls projectileVolumes');

  room.stop();
});

// ============================================================================
// 5. Live QA Regressions: Sector Boss Killer, Base Mercenaries, Bullet Visuals
// ============================================================================

test('Live 2-player Training Camp Sector Boss Killer credits final-block trigger NPC, flushes all 0x2b3d before finish, and splits MVP vs Boss Killer badges', async () => {
  const eventLog = [];
  const makeOrderedConn = (slot, name) => {
    const rec = createRecordingConn(slot, name, { rule: 2, run: 609, level: 20 });
    return {
      ...rec.conn,
      reportGameHitInfo(run, primary, secondary) {
        eventLog.push({ op: '0x2b3d', slot, run, primary, secondary });
      },
      finishSector(run, outcome, opts) {
        eventLog.push({ op: 'finish', slot, run, outcome, opts });
      },
    };
  };
  const c0 = makeOrderedConn(0, 'BossHunter');
  const c1 = makeOrderedConn(1, 'MobFarmer');
  const room = new ServerMatchRoom({
    roomNumber: 209, run: 609, rule: 2, mapWireId: 0, matchSeed: 42,
    slots: [
      { slot: 0, name: 'BossHunter', type: 1, level: 20, position: 0x70 },
      { slot: 1, name: 'MobFarmer', type: 1, level: 20, position: 0x71 },
    ],
    getGameConnection: slot => (slot === 0 ? c0 : c1),
  });
  await room.init();

  // Training Camp (sector-0) final block uses trigger=[36] with vip=[].
  const blocks = room.bundle.sectorData.dungeon.blocks;
  const finalBlock = blocks.at(-1);
  assert.deepEqual(finalBlock.vip, []);
  assert.ok(finalBlock.trigger.length > 0);
  room.combat.blockIndex = blocks.length - 1;

  const triggerId = finalBlock.trigger[0];
  const boss = room.combat.enemies.find(e => e.id === triggerId);
  const normalMob = room.combat.enemies.find(e => e.id !== triggerId && !finalBlock.trigger.includes(e.id));
  assert.ok(boss && normalMob);
  boss.active = true; boss.hp = 1000; boss.maxHp = 1000; boss.vip = false;
  normalMob.active = true; normalMob.hp = 1000; normalMob.maxHp = 1000; normalMob.vip = false;
  assert.equal(room.isFinalSectorBossEnemy(boss), true, 'final-block trigger enemy is recognized as Boss Killer target even when vip is false');
  assert.equal(room.isFinalSectorBossEnemy(normalMob), false);

  // Player A (slot 0) deals heavy boss damage; Player B (slot 1) farms normal mobs for higher total points.
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  room.recordPlayerHitScore(p0, room.npcScoreLevel(boss), 320, { isNpc: true, enemy: boss });
  room.recordPlayerHitScore(p1, room.npcScoreLevel(normalMob), 2400, { isNpc: true, enemy: normalMob });
  assert.ok(p0.bossHitScore > 0, 'Player A accrues bossHitScore on final-block trigger boss');
  assert.equal(p1.bossHitScore, 0, 'Player B farming normal mobs accrues 0 bossHitScore');
  assert.ok(p1.hitScore > p0.hitScore, 'Player B has higher total hitScore than Player A');

  // Settle sends 0x2b3d for ALL peers strictly BEFORE finishSector for ANY peer.
  room.settleAllConnections('clear');
  const hitIndices = eventLog.map((e, i) => e.op === '0x2b3d' ? i : -1).filter(i => i >= 0);
  const finishIndices = eventLog.map((e, i) => e.op === 'finish' ? i : -1).filter(i => i >= 0);
  assert.equal(hitIndices.length, 2, 'both peers send 0x2b3d');
  assert.equal(finishIndices.length, 2, 'both peers settle');
  assert.ok(Math.max(...hitIndices) < Math.min(...finishIndices), 'all 0x2b3d reports flush before first finishSector');
  const h0 = eventLog.find(e => e.op === '0x2b3d' && e.slot === 0);
  const h1 = eventLog.find(e => e.op === '0x2b3d' && e.slot === 1);
  assert.equal(h0.primary, Math.trunc(p0.hitScore));
  assert.equal(h0.secondary, Math.trunc(p0.bossHitScore));
  assert.equal(h1.primary, Math.trunc(p1.hitScore));
  assert.equal(h1.secondary, 0);

  // Result screen renders Game MVP (Player B) and Boss Killer (Player A) even with 0 Gigas bonus rates.
  const payload = Buffer.alloc(250);
  payload[0] = 1;
  payload.writeUInt16LE(Math.trunc(p0.hitScore), 0x96);
  payload.writeUInt16LE(Math.trunc(p1.hitScore), 0x98);
  payload.writeUInt16LE(Math.trunc(p0.bossHitScore), 0xa6);
  payload.writeUInt16LE(Math.trunc(p1.bossHitScore), 0xa8);
  const rows = decodeSectorResultSlots(payload, [
    { slot: 0, name: 'BossHunter', type: 1 },
    { slot: 1, name: 'MobFarmer', type: 1 },
  ]);
  assert.deepEqual(sectorResultAwards(rows, 2, 0, 0), [], 'default 0-bonus call preserves unpaid suppression');
  const unpaidBadges = sectorResultAwards(rows, 2, 0, 0, { showUnpaidBadges: true });
  assert.equal(unpaidBadges.length, 2);
  assert.equal(unpaidBadges[0].sprite, 'tag_gamemvp');
  assert.equal(unpaidBadges[0].recipient.slot, 1, 'Game MVP goes to Player B (higher total points)');
  assert.equal(unpaidBadges[1].sprite, 'tag_bosskiller');
  assert.equal(unpaidBadges[1].recipient.slot, 0, 'Boss Killer goes to Player A (highest final-block boss damage)');

  room.stop();
});

test('Base mode (rule 3) spawns equipped Gigas & Coin mercenaries active at match start, obeys G/B, credits Base Destroyer damage, and auto-respawns', async () => {
  const mercCatalogue = await readAsset('sector-mercenaries');
  assert.ok(mercCatalogue.basePacks?.['4050100'], 'Boza Gigas Base merc exported');
  assert.ok(mercCatalogue.basePacks?.['4050200'], 'Wazzu Gigas Base merc exported');
  assert.ok(mercCatalogue.basePacks?.['4050801'], 'OpsTeam Coin Base merc exported');
  assert.ok(mercCatalogue.basePacks?.['4051101'], 'Arsenal Coin Base merc exported');
  for (let i = 1; i <= 7; i++) {
    const model = await readAsset(`sector-base_merc0${i}`);
    assert.ok(model?.meshes?.length > 0, `sector-base_merc0${i}.json exported with geometry`);
  }

  const eqTeam1 = Array(19).fill(0);
  eqTeam1[15] = 4050100; // Boza (melee)
  eqTeam1[16] = 4050200; // Wazzu (ranged)
  const eqTeam2 = Array(19).fill(0);
  eqTeam2[15] = 4050801; // OpsTeam (coin melee)

  const room = new ServerMatchRoom({
    roomNumber: 210, run: 610, rule: 3, mapWireId: 0, matchSeed: 77,
    slots: [
      { slot: 0, name: 'BlueCommander', type: 1, level: 25, position: 0x70, equipment: eqTeam1 },
      { slot: 1, name: 'RedCommander', type: 1, level: 25, position: 0x51, equipment: eqTeam2 },
    ],
  });
  await room.init();

  const team1Mercs = room.combat.enemies.filter(e => e.isBaseMercenary && e.ownerSlot === 0);
  const team2Mercs = room.combat.enemies.filter(e => e.isBaseMercenary && e.ownerSlot === 1);
  assert.equal(team1Mercs.length, 2, 'slot 0 spawns both equipment[15] and equipment[16] Base mercenaries');
  assert.equal(team2Mercs.length, 1, 'slot 1 spawns equipment[15] Coin Base mercenary');
  assert.deepEqual(team1Mercs.map(m => m.id).sort((a, b) => a - b), [0, 4], 'Team 1 slot 0 occupies NPC slots 0 and 4');
  assert.equal(team2Mercs[0].id, 8, 'Team 2 first slot (spawnOrder 4) occupies NPC slot 8');
  for (const m of [...team1Mercs, ...team2Mercs]) {
    assert.equal(m.active, true, `Base merc ${m.id} spawns active at match start`);
    assert.ok(m.maxHp > 0 && m.hp === m.maxHp, `Base merc ${m.id} has room-averaged HP`);
    assert.ok(m.attackMax >= m.attackMin && m.attackMin > 0, `Base merc ${m.id} has room-averaged melee attack`);
  }

  // G/B commands toggle Base mercenary command state.
  room.combat.applyBaseCommand(0, 2);
  assert.ok(team1Mercs.every(m => m.baseCommand === 2), 'KeyB Defense sets baseCommand=2');
  room.combat.applyBaseCommand(0, 3);
  assert.ok(team1Mercs.every(m => m.baseCommand === 3), 'KeyG Rush sets baseCommand=3');

  // Ranged Base mercenary (Wazzu, slot 4) damages opposing Base objective and credits Base Destroyer (+0xb28) + Merc (+0xb24).
  const wazzu = team1Mercs.find(m => m.id === 4);
  const enemyBase = room.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 2);
  assert.ok(wazzu && enemyBase);
  const p0 = room.players.get(0);
  const baseHpBefore = enemyBase.hp;
  const shot = room.combat.spawnEnemyProjectile(wazzu, {
    gun: 1, bulletType: 5,
    origin: [enemyBase.x - 40, enemyBase.y + 40, enemyBase.z],
    headingDegrees: 0,
    damage: wazzu.rangedDamage || 80,
  });
  room.combat.world = { ...room.combat.world, staticObjVolumes: [], volumes: [] };
  for (let i = 0; i < 6 && shot.nativeState === 0; i++) {
    room.combat.stepEnemyProjectiles(DT_60);
  }
  assert.ok(enemyBase.hp < baseHpBefore, 'Base mercenary projectile damages opposing Base objective');
  assert.ok(p0.baseHitScore > 0, 'Base mercenary damage to enemy Base credits owner baseHitScore (+0xb28)');
  assert.ok(p0.mercHitScore > 0, 'Base mercenary damage credits owner mercHitScore (+0xb24)');

  // Native 0x576460 Base mercenary auto-respawn after npcRespawnBase (15s) and snapshot sync.
  const boza = team1Mercs.find(m => m.id === 0);
  boza.hp = 0;
  room.combat.setAction(boza, 'death', 22);
  boza.frameTime = room.combat.duration(boza) + 0.05;
  room.combat.step(DT_60);
  assert.equal(boza.active, false, 'defeated Base merc becomes inactive after death clip');
  assert.ok(boza.respawnAt != null && boza.respawnDuration >= 15, 'respawn timer armed from map_base npcRespawnBase');
  // Advance combat clock past respawnAt and step once.
  room.combat.time = boza.respawnAt + 0.1;
  room.combat.step(DT_60);
  assert.equal(boza.active, true, 'Base merc auto-respawns when timer expires');
  assert.equal(boza.hp, boza.maxHp, 'respawned Base merc restores full HP');
  assert.equal(boza.respawnCount, 1, 'respawnCount increments on respawn');
  const snapMerc = room.buildPersonalSnapshot(room.players.get(0)).npcs.find(e => e.id === boza.id);
  assert.equal(snapMerc?.mercenaryActivations, 1, 'snapshot serializes Base merc respawnCount');

  room.stop();
});

test('Defeating final Sector boss destroys all surviving active mobs (0x5e68c0) and melee hits carry authoritative attackGroup/attackFrame cues', async () => {
  const c0 = createRecordingConn(0, 'ClearHero', { rule: 2, run: 611, level: 30 });
  const room = new ServerMatchRoom({
    roomNumber: 211, run: 611, rule: 2, mapWireId: 0, matchSeed: 99,
    slots: [{ slot: 0, name: 'ClearHero', type: 1, level: 30, position: 0x70 }],
    getGameConnection: () => c0.conn,
  });
  await room.init();

  // Move to final block of Training Camp and activate boss + surviving normal mobs.
  const blocks = room.bundle.sectorData.dungeon.blocks;
  const finalBlock = blocks.at(-1);
  room.combat.blockIndex = blocks.length - 1;
  const bossId = finalBlock.trigger[0];
  const boss = room.combat.enemies.find(e => e.id === bossId);
  const survivors = room.combat.enemies.filter(e => e.id !== bossId && !finalBlock.trigger.includes(e.id)).slice(0, 3);
  assert.ok(boss && survivors.length === 3);

  boss.active = true; boss.hp = 100; boss.maxHp = 1000; boss.state = 'idle'; boss.group = 0;
  for (const mob of survivors) {
    mob.active = true; mob.hp = 500; mob.maxHp = 500; mob.state = 'idle'; mob.group = 0;
  }

  // Test melee attack cue attachment on applySlotStrikeEnemy.
  const p0 = room.players.get(0);
  p0.sim.group = 7;
  p0.sim.frameTime = 4 / 30;
  p0.sim.x = survivors[0].x - 20; p0.sim.y = survivors[0].y; p0.sim.z = survivors[0].z;
  room.applySlotStrikeEnemy(p0, survivors[0], 50, { reaction: 15, isFieldGun: false });
  const meleeEv = room.pendingEvents.find(ev => ev.type === 'enemy-hit' && ev.id === survivors[0].id);
  assert.ok(meleeEv, 'melee strike emits enemy-hit event');
  assert.equal(meleeEv.attackGroup, 7);
  assert.equal(meleeEv.attackFrame, 4);
  assert.equal(meleeEv.projectile, undefined);

  // Defeat the final boss -> Sector completes -> checkMatchOutcomes triggers 0x5e68c0 cleanup.
  boss.hp = 0;
  room.combat.setAction(boss, 'death', 22);
  boss.frameTime = room.combat.duration(boss) + 0.05;
  room.combat.step(DT_60);
  assert.equal(room.combat.completed, true, 'final boss defeat completes Sector');

  room.checkMatchOutcomes();
  assert.equal(room.settledEnded, true);
  assert.equal(room.combat.terminalConfirmed, true);
  for (const mob of survivors) {
    assert.equal(mob.hp, 0, `surviving mob ${mob.id} HP zeroed on Sector Clear`);
    assert.equal(mob.terminalCleanup, true, `surviving mob ${mob.id} marked terminalCleanup`);
    assert.equal(mob.group, 19, `surviving mob ${mob.id} enters knockout group 19`);
    assert.equal(mob.state, 'dying', `surviving mob ${mob.id} enters dying state`);
  }

  // Advancing combat steps transitions knocked-out mobs through death (22) to dead (active === false).
  for (let i = 0; i < 400; i++) {
    room.combat.step(DT_60);
    if (survivors.every(m => !m.active && m.state === 'dead')) break;
  }
  for (const mob of survivors) {
    assert.equal(mob.active, false, `surviving mob ${mob.id} finishes death explosion instead of idling`);
    assert.equal(mob.state, 'dead', `surviving mob ${mob.id} reaches dead state`);
  }

  room.stop();
});

test('Base Win destroys surviving losing-team mercenaries without respawning them and spares winning-team mercenaries (0x572430)', async () => {
  const eq = Array(19).fill(0);
  eq[15] = 4050100; // Boza
  const c0 = createRecordingConn(0, 'BlueHero', { rule: 3, run: 612, level: 25 });
  const c1 = createRecordingConn(1, 'RedHero', { rule: 3, run: 612, level: 25 });
  const room = new ServerMatchRoom({
    roomNumber: 212, run: 612, rule: 3, mapWireId: 0, matchSeed: 88,
    slots: [
      { slot: 0, name: 'BlueHero', type: 1, level: 25, position: 0x70, equipment: eq },
      { slot: 1, name: 'RedHero', type: 1, level: 25, position: 0x51, equipment: eq },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();

  const blueMerc = room.combat.enemies.find(e => e.isBaseMercenary && e.baseTeam === 1);
  const redMerc = room.combat.enemies.find(e => e.isBaseMercenary && e.baseTeam === 2);
  const redBase = room.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 2);
  assert.ok(blueMerc && redMerc && redBase);

  // Melee npc-npc hit emits npc-npc-hit event with attacker's attackGroup/attackFrame.
  blueMerc.group = 16;
  blueMerc.frameTime = 3 / 30;
  room.handleServerNpcDamage({ source: blueMerc, target: redMerc, damage: 40, ranged: false, ownerSlot: 0 });
  const npcHit = room.pendingEvents.find(ev => ev.type === 'npc-npc-hit' && ev.npcId === blueMerc.id);
  assert.ok(npcHit, 'mercenary melee emits npc-npc-hit');
  assert.equal(npcHit.attackGroup, 16);

  // Destroy Red Base -> Blue Team wins -> Red merc knocked out, Blue merc spared.
  redBase.hp = 0;
  room.combat.setAction(redBase, 'death', 22);
  redBase.frameTime = room.combat.duration(redBase) + 0.05;
  room.combat.step(DT_60);
  room.checkMatchOutcomes();
  assert.equal(room.settledEnded, true);
  assert.equal(redMerc.hp, 0, 'losing-team merc HP zeroed');
  assert.equal(redMerc.terminalCleanup, true);
  assert.equal(redMerc.group, 19);
  assert.ok(blueMerc.hp > 0 && !blueMerc.terminalCleanup, 'winning-team merc spared');

  // After finishing death clip, losing-team merc must NOT arm respawnAt.
  for (let i = 0; i < 400 && redMerc.active; i++) room.combat.step(DT_60);
  assert.equal(redMerc.active, false);
  assert.equal(redMerc.respawnAt, null, 'terminalCleanup suppresses post-win Base merc respawn');

  room.stop();
});

test('Authoritative mode applies Sector & Battle ground drop pickups on server (HP, Battery, Ammo, Stun/Damage Bombs) and enables Battle stepDrops', async () => {
  // 1. Sector (rule 2): HP (5), Battery (9), Field Gun Ammo (10), Stun Bomb (7), Damage Bomb (8)
  const eq = Array(19).fill(0);
  eq[4] = 3020100; // Field Gun item
  const c0 = createRecordingConn(0, 'DropHero', { rule: 2, run: 613, level: 20 });
  const room = new ServerMatchRoom({
    roomNumber: 213, run: 613, rule: 2, mapWireId: 0, matchSeed: 55,
    slots: [{ slot: 0, name: 'DropHero', type: 1, level: 20, position: 0x70, equipment: eq, maxTransformGauge: 100 }],
    getGameConnection: () => c0.conn,
  });
  await room.init();
  const p0 = room.players.get(0);
  p0.hp = 200;
  p0.maxHp = 1000;
  p0.maxTransformGauge = 100;
  p0.transformGauge = 10;
  p0.fieldGun = { ammo: 3, applyPickup(t) { if (t === 10) { this.ammo += 5; return true; } return false; } };

  assert.equal(room.applyDropPickup(5, { x: 0, y: 0, z: 0 }, 0), true);
  assert.equal(p0.hp, 1000, 'HP drop (type 5) restores full HP on server');

  assert.equal(room.applyDropPickup(9, { x: 0, y: 0, z: 0 }, 0), true);
  assert.equal(p0.transformGauge, 100, 'Battery drop (type 9) fills transform gauge on server');

  assert.equal(room.applyDropPickup(10, { x: 0, y: 0, z: 0 }, 0), true);
  assert.equal(p0.fieldGun.ammo, 8, 'Ammo drop (type 10) refills server Field Gun ammo');

  const mob = room.combat.enemies.find(e => e.id < 128 && !e.isObject);
  assert.ok(mob);
  mob.active = true; mob.hp = 400; mob.maxHp = 400; mob.vip = false; mob.state = 'idle'; mob.group = 0;
  assert.equal(room.applyDropPickup(8, { x: mob.x, y: mob.y, z: mob.z }, 0), true);
  assert.equal(mob.hp, 200, 'Damage bomb (type 8) deals half maxHp to nearby normal mob');
  assert.equal(mob.group, 17, 'Damage bomb puts surviving mob into hurt reaction 17');

  assert.equal(room.applyDropPickup(7, { x: mob.x, y: mob.y, z: mob.z }, 0), true);
  assert.equal(mob.hp, 200, 'Stun bomb (type 7) deals 0 damage in Sector while triggering stun/hurt');
  assert.equal(mob.group, 17);
  room.stop();

  // 2. Battle (rule 0): stepDrops runs and pickups apply Battle rules (5: +10% HP, 9: +20% gauge, 8: 1/3 maxHp bomb on opponent only)
  const pickups = [];
  const bc0 = { ...createRecordingConn(0, 'P0', { rule: 0, run: 614, level: 20 }).conn, pickupSectorDrop: async (run, kind, type) => pickups.push({ slot: 0, run, kind, type }) };
  const bc1 = createRecordingConn(1, 'P1', { rule: 0, run: 614, level: 20 }).conn;
  const bRoom = new ServerMatchRoom({
    roomNumber: 214, run: 614, rule: 0, mapWireId: 0, matchSeed: 56,
    slots: [
      { slot: 0, name: 'P0', type: 1, level: 20, position: 0x70 },
      { slot: 1, name: 'P1', type: 1, level: 20, position: 0x71 },
    ],
    getGameConnection: slot => (slot === 0 ? bc0 : bc1),
  });
  await bRoom.init();
  const bp0 = bRoom.players.get(0);
  const bp1 = bRoom.players.get(1);
  bp0.hp = 500; bp0.maxHp = 1000; bp0.maxTransformGauge = 100; bp0.transformGauge = 20;
  bp1.hp = 900; bp1.maxHp = 900;
  bp1.sim.x = bp0.sim.x + 100; bp1.sim.y = bp0.sim.y; bp1.sim.z = bp0.sim.z;

  // stepDrops works in Battle (rule 0), not gated to rule === 2
  bRoom.dropField.items.set('1:5', { key: '1:5', kind: 1, type: 5, group: 1, counter: 0, x: bp0.sim.x, y: bp0.sim.y, z: bp0.sim.z, pending: false });
  bRoom.stepDrops(DT_60);
  assert.equal(pickups.length, 1, 'Battle stepDrops triggers pickupSectorDrop when player touches drop');

  assert.equal(bRoom.applyDropPickup(5, { x: bp0.sim.x, y: bp0.sim.y, z: bp0.sim.z }, 0), true);
  assert.equal(bp0.hp, 600, 'Battle HP drop heals +10% maxHp');
  assert.equal(bRoom.applyDropPickup(9, { x: bp0.sim.x, y: bp0.sim.y, z: bp0.sim.z }, 0), true);
  assert.equal(bp0.transformGauge, 40, 'Battle Battery drop adds +20% transform gauge');
  assert.equal(bRoom.applyDropPickup(8, { x: bp0.sim.x, y: bp0.sim.y, z: bp0.sim.z }, 0), true);
  assert.equal(bp0.hp, 600, 'Battle damage bomb excludes picker');
  assert.equal(bp1.hp, 600, 'Battle damage bomb deals 1/3 maxHp to opposing player within 500');
  bRoom.stop();
});

test('Authoritative Sector handles KeyG Revival Pack while dead, respects deathReadyAt window, and clears protection after attack 4', async () => {
  let revivalCalls = 0;
  const rec = createRecordingConn(0, 'ReviveHero', { rule: 2, run: 615, level: 20 });
  const conn = {
    ...rec.conn,
    sector: { run: 615, phase: 'dying', deathReadyAt: Date.now() + 30000 },
    useRevivalPack: async () => { revivalCalls++; },
  };
  const room = new ServerMatchRoom({
    roomNumber: 215, run: 615, rule: 2, mapWireId: 0, matchSeed: 57,
    slots: [{ slot: 0, name: 'ReviveHero', type: 1, level: 20, position: 0x70 }],
    getGameConnection: () => conn,
  });
  await room.init();
  const p0 = room.players.get(0);

  // Attack-4 completion (group 10 -> 0) clears playerProtectionUntil (Native 230 parity).
  p0.playerProtectionUntil = room.elapsedSec + 5;
  p0.prevSimGroup = 10;
  p0.sim.group = 0;
  room.stepPlayerSlot(p0, { up: false, down: false, left: false, right: false, attack: false, jump: false, run: false, guard: false }, DT_60);
  assert.equal(p0.playerProtectionUntil, 0, 'finishing attack 4 clears playerProtectionUntil');

  // Dead player pressing packOrBaseG invokes Revival Pack (no longer gated by !r.dead).
  p0.dead = true;
  p0.hp = 0;
  p0.character.revivalPack = 4030101;
  p0.character.revivalPackCount = 2;
  room.stepPlayerSlot(p0, { up: false, down: false, left: false, right: false, attack: false, jump: false, run: false, guard: false, packOrBaseG: true }, DT_60);
  assert.equal(revivalCalls, 1, 'dead player pressing KeyG triggers server useRevivalPack');

  // All-dead wipe waits while channel deathReadyAt is still open in the future.
  room.sectorDeathStartedAt = 0;
  room.elapsedSec = 10.0;
  room.checkMatchOutcomes();
  assert.equal(room.settledEnded, false, 'checkMatchOutcomes waits while deathReadyAt revival window is open');

  // Once revival RPC finishes and deathReadyAt expires, checkMatchOutcomes settles die.
  await Promise.resolve();
  await Promise.resolve();
  conn.sector.deathReadyAt = Date.now() - 1000;
  room.checkMatchOutcomes();
  assert.equal(room.settledEnded, true, 'checkMatchOutcomes settles die after deathReadyAt expires');
  room.stop();
});

test('Authoritative client preserves reaction serial, advances projectile impact at 30 Hz, tracks kill/object counters, and emits remote combat labels + counter-guard impact', async () => {
  const hs = await readAsset('sector-hs');
  const enemyModels = new Map();
  for (const def of sector0.monsterDefinitions.records) {
    if (def.image && !enemyModels.has(def.image)) {
      const file = sectorModelFile(def.image).replace(/\.json$/i, '');
      try { enemyModels.set(def.image, await readAsset(file)); } catch {}
    }
  }
  const world = makeWorld(sector0, [{ meshes: [] }]);
  const sim = new SectorSimulation(world, hs, { x: 0, y: 0, z: 0 });
  const combat = new SectorCombat(sector0, world, sim, {
    name: 'ClientHero', type: 1, level: 20, hp: 1000, attackMin: 50, attackMax: 60, guardReduction: 100, criticalChance: 0, evade: 0,
  }, hs, enemyModels, {
    authorityMode: 'client',
    localPlayerSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Ally', type: 1, level: 20, hp: 1000, maxHp: 1000, normalModel: hs, transformedModel: hs }],
  });

  // 1. Reaction serial preserved across steady snapshots and bumped on same-group restart.
  combat.setPlayerReactionHeading(17, 0);
  const s1 = combat.playerReaction.serial;
  combat.playerReaction.frameTime = 0.2;
  combat.applyAuthoritativeLocalState({ hasReaction: true, reactionGroup: 17, reactionFrameTime: 0.22, hp: 900 });
  assert.equal(combat.playerReaction.serial, s1, 'steady snapshot preserves playerReaction.serial');
  combat.applyAuthoritativeLocalState({ hasReaction: true, reactionGroup: 17, reactionFrameTime: 0.0, hp: 800 });
  assert.notEqual(combat.playerReaction.serial, s1, 'restarted same-group reaction bumps playerReaction.serial');

  // 2. Kill / object counters track NPC hp transitions & projectile impact advances at 30 Hz (0.5/tick at 60 Hz).
  combat.lastStepDt = DT_60;
  const normalMob = combat.enemies.find(e => e.id < 128 && !e.isObject && !e.isBaseObjective);
  const barrel = combat.enemies.find(e => e.id < 128 && e.isObject);
  assert.ok(normalMob);
  normalMob.hp = 100;
  if (barrel) barrel.hp = 50;
  const proj = { id: 1, kind: 1, ownerSlot: 0, bulletType: 0, ox: 0, oy: 40, oz: 0, x: 50, y: 40, z: 0, angleDeg: 0, stateCode: 1 };
  combat.applyAuthoritativeSnapshot({
    tick: 20,
    players: [],
    npcs: [
      { id: normalMob.id, active: true, hp: 0, maxHp: 100, group: 19, state: 'dying', x: 0, y: 0, z: 0, facing: 0 },
      ...(barrel ? [{ id: barrel.id, active: true, hp: 0, maxHp: 50, group: 19, state: 'dying', x: 0, y: 0, z: 0, facing: 0 }] : []),
    ],
    projectiles: [proj],
  });
  assert.equal(combat.kills, 1, 'client kills counter increments when mob HP drops to 0');
  if (barrel) assert.equal(combat.objectsDestroyed, 1, 'client objectsDestroyed counter increments when barrel HP drops to 0');
  assert.equal(combat.fieldGunProjectiles[0].impactAgeFloat, 0);
  combat.applyAuthoritativeSnapshot({ tick: 21, players: [], npcs: [], projectiles: [proj] });
  assert.ok(Math.abs(combat.fieldGunProjectiles[0].impactAgeFloat - authoredStepScale(DT_60)) < 1e-6, 'impactAgeFloat advances at native 30.3 Hz cadence per 60 Hz tick');

  // 3. Counter-guard impact sound/VFX + remote labels for counter-guard (2), hp-pack (4), and player-evade (5).
  let guardSounds = 0;
  combat.onGuardSound = () => { guardSounds++; };
  combat.events.length = 0;
  combat.applyAuthoritativeEvents([
    { type: 'counter-guard', targetSlot: 1, npcId: normalMob.id, guardGroup: 31, guardFrame: 0 },
    { type: 'hp-pack', slot: 1, packId: 4030200, hp: 1000, heal: 300 },
    { type: 'player-evade', targetSlot: 1, id: normalMob.id },
  ]);
  assert.equal(guardSounds, 1, 'counter-guard dispatches guard impact audio');
  const labels = combat.events.filter(e => e.type === 'remote-label').map(e => ({ slot: e.slot, code: e.labelCode }));
  assert.deepEqual(labels, [
    { slot: 1, code: 2 },
    { slot: 1, code: 4 },
    { slot: 1, code: 5 },
  ], 'remote counter-guard, hp-pack, and player-evade emit overhead remote-label codes 2, 4, 5');
});

// ============================================================================
// 6. Native PvP Evasion, Deferred Stun (35 / Bomb 7), Authoritative Drops,
//    Base Bomb/HP Scaling, and Field-Gun 0x597110 Parity
// ============================================================================

test('PvP melee & Field-Gun evasion (0x48a530:361 / 0x597110), Stun-Attack group-35 gate + deferred 17->20->21->30, and Guard-Crush label gate', async () => {
  const c0 = createRecordingConn(0, 'Striker', { rule: 0, run: 701, level: 20, hp: 1000, attackMin: 100, attackMax: 100 });
  const c1 = createRecordingConn(1, 'Dodger', { rule: 0, run: 701, level: 20, hp: 1000, attackMin: 100, attackMax: 100 });
  const room = new ServerMatchRoom({
    roomNumber: 301, run: 701, rule: 0, mapWireId: 0, matchSeed: 123,
    slots: [
      { slot: 0, name: 'Striker', type: 1, level: 20, position: 0x70 },
      { slot: 1, name: 'Dodger', type: 1, level: 20, position: 0x51 },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  room.world.playerGround = () => 0;
  room.world.ground = () => 0;
  room.world.blocked = () => false;
  room.world.blockedMove = () => false;

  // 1. Equipping Stun-Attack must NOT stun on ordinary punch group 7!
  p0.sim.activeSkillFlags = { stun: 1, crush: 0, ion: 0, rush: 0, upper: 0 };
  p0.sim.setGroup(7);
  p1.character.evade = 1000; // Light attacks do NOT roll evade in 0x48a530
  room.pendingEvents.length = 0;
  room.applySlotStrikePlayer(p0, p1);
  assert.ok(p1.hp < 1000, 'light punch 7 ignores evade and deals damage');
  assert.equal(p1.deferredRecoveryAction, null, 'normal punch 7 must NOT trigger Stun-Attack');
  assert.ok([15, 16].includes(p1.playerReaction?.group), 'normal punch 7 causes light flinch 15/16, not stun 30');

  // 2. Heavy PvP melee (group 10) rolls untransformed defender evade (0x48a530:361-371).
  p1.playerReaction = null;
  p1.hp = 1000;
  p0.sim.setGroup(10);
  room.pendingEvents.length = 0;
  room.applySlotStrikePlayer(p0, p1);
  assert.equal(p1.hp, 1000, 'heavy melee evaded when defender evade=1000');
  assert.equal(p1.playerReaction?.group, 36, 'evading defender enters group 36');
  assert.ok(room.pendingEvents.some(e => e.type === 'player-evade' && e.targetSlot === 1), 'emits player-evade event');

  // 3. Stun-Attack (group 35) applies heavy knockdown 17 + deferredRecoveryAction 30 (17 -> 20 -> 21 -> 30).
  p1.character.evade = 0;
  p1.playerReaction = null;
  p1.hp = 1000;
  Object.assign(p1.sim, { x: 0, y: 0, z: 0, grounded: true });
  p0.sim.setGroup(35);
  room.pendingEvents.length = 0;
  room.applySlotStrikePlayer(p0, p1);
  assert.equal(p1.playerReaction?.group, 17, 'Stun-Attack starts heavy knockdown 17 instead of skipping knockback');
  assert.equal(p1.deferredRecoveryAction, 30, 'Stun-Attack arms deferredRecoveryAction = 30 (+0x920)');
  let sawStun30 = false;
  for (let i = 0; i < 400; i++) {
    room.stepPlayerSlot(p1, { up: false, down: false, left: false, right: false, attack: false, jump: false, run: false, guard: false }, DT_60);
    if (p1.playerReaction?.group === 30) { sawStun30 = true; break; }
  }
  assert.equal(sawStun30, true, 'deferred stun transitions 17 -> 20 -> 21 -> 30');

  // 4. Guard-Crush (group 34) emits label 10 ONLY when defender was guarding (0x48a530:288).
  p1.playerReaction = null;
  p1.deferredRecoveryAction = null;
  p1.sim.setGroup(0);
  p0.sim.setGroup(34);
  room.pendingEvents.length = 0;
  room.applySlotStrikePlayer(p0, p1, false);
  assert.equal(room.pendingEvents.some(e => e.type === 'label' && e.labelCode === 10), false, 'unguarded Guard-Crush does not emit label 10 in PvP');
  p1.playerReaction = null;
  room.pendingEvents.length = 0;
  room.applySlotStrikePlayer(p0, p1, true);
  assert.equal(room.pendingEvents.some(e => e.type === 'label' && e.labelCode === 10), true, 'guarded Guard-Crush emits label 10 in PvP');

  // 5. Battle Stun Bomb (type 7) arms deferredRecoveryAction = 30 + heavy knockdown 17.
  p1.playerReaction = null;
  p1.deferredRecoveryAction = null;
  p1.sim.setGroup(0);
  Object.assign(p1.sim, { x: p0.sim.x + 80, y: p0.sim.y, z: p0.sim.z });
  assert.equal(room.applyDropPickup(7, { x: p0.sim.x, y: p0.sim.y, z: p0.sim.z }, 0), true);
  assert.equal(p1.playerReaction?.group, 17, 'Battle Stun Bomb starts heavy knockdown 17');
  assert.equal(p1.deferredRecoveryAction, 30, 'Battle Stun Bomb arms deferredRecoveryAction = 30');

  room.stop();
});

test('Authoritative ground drops advance with advanceSectorDrop (toss + -1000 void cleanup) and use native BON pickup radius', async () => {
  const pickups = [];
  const rec = createRecordingConn(0, 'Looter', { rule: 2, run: 702, level: 20 });
  const conn = { ...rec.conn, pickupSectorDrop: async (run, kind, type) => pickups.push({ run, kind, type }) };
  const room = new ServerMatchRoom({
    roomNumber: 302, run: 702, rule: 2, mapWireId: 0, matchSeed: 19,
    slots: [{ slot: 0, name: 'Looter', type: 1, level: 20, position: 0x70 }],
    getGameConnection: () => conn,
  });
  await room.init();
  const p0 = room.players.get(0);
  const mob = room.combat.enemies.find(e => e.id < 128 && !e.isObject);
  assert.ok(mob);
  mob.x = 0; mob.y = 0; mob.z = 0;
  room.world.ground = () => 0;
  room.world.dropObjectContact = () => null;
  room.world.dropFluContact = () => null;
  room.world.dropValHole = () => false;

  room.announceDrops([{ kind: 5, type: 0x12, frame: 0, npc: mob.id, spawnId: 1, picked: false }]);
  const item = room.dropField.items.get('5:18');
  assert.ok(item?.model?.animationHeader?.groupCount >= 2, 'announced drop attaches sector-items model');

  // Advance until the box lands in idle (group 1): pdi_30 launches for 38 native frames (~76 ticks at 60 Hz).
  p0.sim.x = 5000; p0.sim.z = 5000;
  for (let i = 0; i < 120 && item.group === 0; i++) room.stepDrops(DT_60);
  assert.equal(item.group, 1, 'drop lands into idle group 1 via advanceSectorDrop');
  assert.ok(Math.hypot(item.x, item.z) > 300, 'server drop follows native horizontal toss instead of freezing at death point');

  // Native FUN_00495a80 pickup reach: BON radius + 10 (strictly larger than sim.radius + 10).
  const bonRadius = p0.normalModel.motion.radius;
  assert.ok(bonRadius > p0.sim.radius, 'BON motion.radius exceeds sim.radius');
  const midDist = (p0.sim.radius + 10 + bonRadius + 10) / 2;
  p0.sim.x = item.x + midDist;
  p0.sim.z = item.z;
  room.stepDrops(DT_60);
  assert.equal(pickups.length, 1, 'player picks up drop within native BON radius + 10 margin');

  // Void despawn below y = -1000 removes the server drop cleanly.
  room.world.ground = () => -Infinity;
  room.world.dropValHole = () => true;
  room.announceDrops([{ kind: 6, type: 0x12, frame: 0, npc: mob.id, spawnId: 2, picked: false }]);
  const voidItem = room.dropField.items.get('6:18');
  voidItem.y = -980;
  for (let i = 0; i < 10 && room.dropField.items.has('6:18'); i++) room.stepDrops(DT_60);
  assert.equal(room.dropField.items.has('6:18'), false, 'server drops falling below -1000 void-despawn');

  room.stop();
});

test('Authoritative Base mode (rule 3) Type 7/8 bombs hit Base objectives (including signed healing) and Base HP scaling caps living players', async () => {
  const c0 = createRecordingConn(0, 'Blue0', { rule: 3, run: 703, level: 20, hp: 1000 });
  const c1 = createRecordingConn(1, 'Red1', { rule: 3, run: 703, level: 20, hp: 1000 });
  const room = new ServerMatchRoom({
    roomNumber: 303, run: 703, rule: 3, mapWireId: 0, matchSeed: 21,
    slots: [
      { slot: 0, name: 'Blue0', type: 1, level: 20, position: 0x70 }, // team 1
      { slot: 1, name: 'Red1', type: 1, level: 20, position: 0x51 },  // team 2
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  const redBase = room.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 2);
  assert.ok(redBase);

  // 1. Type 8 bomb on healthy Base (1700 / 2500 -> 1250) emits base-warning & keeps stationary pose.
  redBase.maxHp = 2500;
  redBase.hp = 1700;
  redBase.vip = false;
  room.pendingEvents.length = 0;
  assert.equal(room.applyDropPickup(8, { x: redBase.x, y: redBase.y, z: redBase.z }, 0), true);
  assert.equal(redBase.hp, 1250, 'Base type 8 bomb sets HP to maxHp/2 (1250)');
  assert.equal(redBase.recoil, null, 'Base objective stays stationary on bomb hit');
  assert.ok(room.pendingEvents.some(e => e.type === 'base-warning' && e.team === 2), 'Base bomb hit emits base-warning');

  // 2. Type 8 bomb on heavily damaged Base (800 / 2500 -> 1250 signed Base heal, incrementing healEpoch).
  redBase.hp = 800;
  const epochBefore = redBase.healEpoch ?? 0;
  assert.equal(room.applyDropPickup(8, { x: redBase.x, y: redBase.y, z: redBase.z }, 0), true);
  assert.equal(redBase.hp, 1250, 'signed Base type 8 bomb restores HP to 1250 matching 0x573420');
  assert.equal(redBase.healEpoch, epochBefore + 1, 'signed Base heal bumps healEpoch');

  // 3. Base HP dropping below 50% triggers onServerBaseTeamHpScale capping living Team 2 players in ServerMatchRoom.
  p1.baseMaxHp = 1000; p1.maxHp = 1000; p1.hp = 1000;
  redBase.hp = 500; // 20% HP -> baseHpMaxMultiplier(0.2) < 1.0
  room.combat.step(DT_60);
  assert.ok(p1.hp < 1000 && p1.maxHp < 1000, 'Base HP scaling caps living Team 2 player HP on ServerMatchRoom');
  assert.equal(p0.hp, 1000, 'Team 1 player unaffected by Team 2 Base damage');

  room.stop();
});

test('Authoritative Field-Gun PvP matches 0x597110 (evade, guard chip, normal 17 recoil, passiveB0 & transformed suppression, pvp-kill)', async () => {
  const c0 = createRecordingConn(0, 'Gunner', { rule: 0, run: 704, level: 20, hp: 1000 });
  const c1 = createRecordingConn(1, 'Target', { rule: 0, run: 704, level: 20, hp: 1000 });
  const room = new ServerMatchRoom({
    roomNumber: 304, run: 704, rule: 0, mapWireId: 0, matchSeed: 22,
    slots: [
      { slot: 0, name: 'Gunner', type: 1, level: 20, position: 0x70 },
      { slot: 1, name: 'Target', type: 1, level: 20, position: 0x51 },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  room.world.staticObjVolumes = [];
  room.world.volumes = [];
  const spawnFgShot = (damage = 100) => {
    room.fieldGunProjectiles = [{
      id: room.nextProjectileId++,
      kind: 1,
      ownerSlot: 0,
      bulletType: 0,
      heading: 0, // [0, 0, -1]
      direction: [0, 0, -1],
      origin: [0, 45, 20],
      position: [0, 45, 20],
      speed: 40,
      geometry: { groups: [30, 1, 1, 1] },
      frame: 0,
      age: 0,
      state: 'flight',
      nativeState: 0,
      impactAge: 0,
      impactFrames: 1,
      damage,
    }];
  };

  Object.assign(p1.sim, { x: 0, y: 0, z: 0, facing: Math.PI, group: 0 }); // facing +Z (heading 4, opposite shot heading 0)

  // 1. Evade roll -> action 36, 0 damage, player-evade event.
  p1.character.evade = 1000;
  p1.hp = 1000;
  room.pendingEvents.length = 0;
  spawnFgShot(100);
  room.stepFieldGunProjectiles(DT_60);
  assert.equal(p1.hp, 1000);
  assert.equal(p1.playerReaction?.group, 36);
  assert.ok(room.pendingEvents.some(e => e.type === 'player-evade' && e.targetSlot === 1));

  // 2. Guard -> chip damage via guardReduction (not 0!).
  p1.character.evade = 0;
  p1.character.guardReduction = 400; // 60% chip
  p1.playerReaction = null;
  p1.sim.setGroup(28);
  p1.hp = 1000;
  room.pendingEvents.length = 0;
  spawnFgShot(100);
  room.stepFieldGunProjectiles(DT_60);
  assert.equal(p1.hp, 940, 'guarded PvP Field-Gun deals nativeGuardDamage chip (60)');
  assert.ok(room.pendingEvents.some(e => e.type === 'pvp-guard-hit' && e.damage === 60));

  // 3. Unguarded normal form without passiveB0 -> heavy knockback 17 (NOT 15!).
  p1.sim.setGroup(0);
  p1.playerReaction = null;
  p1.transformed = false;
  p1.character.passiveB0 = false;
  p1.hp = 1000;
  spawnFgShot(100);
  room.stepFieldGunProjectiles(DT_60);
  assert.equal(p1.hp, 900);
  assert.equal(p1.playerReaction?.group, 17, '0x597110 unguarded normal Field-Gun hit causes reaction 17');

  // 4. Unguarded normal form WITH passiveB0 (0x3d3016) -> damage without recoil!
  p1.playerReaction = null;
  p1.character.passiveB0 = true;
  p1.hp = 1000;
  spawnFgShot(100);
  room.stepFieldGunProjectiles(DT_60);
  assert.equal(p1.hp, 900);
  assert.equal(p1.playerReaction, null, '0x597110 passiveB0 suppresses Field-Gun recoil in normal form');

  // 5. Lethal Field-Gun hit emits pvp-kill and enters reaction 17.
  p1.hp = 50;
  room.pendingEvents.length = 0;
  spawnFgShot(100);
  room.stepFieldGunProjectiles(DT_60);
  assert.equal(p1.hp, 0);
  assert.equal(p1.dead, true);
  assert.equal(p1.playerReaction?.group, 17);
  assert.ok(room.pendingEvents.some(e => e.type === 'pvp-kill' && e.killerSlot === 0 && e.victimSlot === 1));

  room.stop();
});

test('Authoritative Sector waits for death exploding animation (group 22) to complete before starting beginSectorDeath revive countdown', async () => {
  const rec = createRecordingConn(0, 'ExplodeHero', { rule: 2, run: 616, level: 20 });
  const room = new ServerMatchRoom({
    roomNumber: 216, run: 616, rule: 2, mapWireId: 0, matchSeed: 58,
    slots: [{ slot: 0, name: 'ExplodeHero', type: 1, level: 20, position: 0x70 }],
    getGameConnection: () => rec.conn,
  });
  await room.init();
  const p0 = room.players.get(0);
  // Lethal hit enters recoil 17 -> down 20 -> death/exploding clip 22 while r.dead is already true.
  p0.hp = 0;
  p0.dead = true;
  p0.deathClipComplete = false;
  p0.playerReaction = { group: 22, frameTime: 0, push: [0, 0], slide: false };

  room.checkMatchOutcomes();
  assert.equal(rec.calls.deathChecks.length, 0, 'beginSectorDeath must NOT fire while exploding animation 22 is still playing');
  assert.equal(room.sectorDeathStartedAt, null, 'sectorDeathStartedAt must wait until death clip finishes');

  // Step through group 22 until deathClipComplete becomes true.
  for (let i = 0; i < 180 && !p0.deathClipComplete; i++) {
    room.stepPlayerSlot(p0, { up: false, down: false, left: false, right: false, attack: false, jump: false, run: false, guard: false }, DT_60);
    if (!p0.deathClipComplete) {
      room.checkMatchOutcomes();
      assert.equal(rec.calls.deathChecks.length, 0, 'still playing death animation');
    }
  }
  assert.equal(p0.deathClipComplete, true);
  room.checkMatchOutcomes();
  assert.equal(rec.calls.deathChecks.length, 1, 'beginSectorDeath fires right when exploding animation completes so countdown starts at 5');
  assert.notEqual(room.sectorDeathStartedAt, null);
  room.stop();
});

test('Authoritative Sector keeps advancing and picking up lucky boss box drops during the post-clear celebration window', async () => {
  const pickups = [];
  const rec = createRecordingConn(0, 'BossLooter', { rule: 2, run: 704, level: 20 });
  const drops = [
    { kind: 3, type: 0x12, frame: 0, npc: 0, spawnId: 5100, picked: false },
    { kind: 4, type: 0x12, frame: 3, npc: 0, spawnId: 5101, picked: false },
  ];
  rec.conn.sector.drops = drops;
  let failFirstAttempt = true;
  const conn = {
    ...rec.conn,
    pickupSectorDrop: async (run, kind, type) => {
      pickups.push({ run, kind, type });
      if (kind === 3 && failFirstAttempt) {
        failFirstAttempt = false;
        throw new Error('transient');
      }
      const match = drops.find(d => d.kind === kind && d.type === type);
      if (match) match.picked = true;
    },
  };
  const room = new ServerMatchRoom({
    roomNumber: 304, run: 704, rule: 2, mapWireId: 0, matchSeed: 29,
    slots: [{ slot: 0, name: 'BossLooter', type: 1, level: 20, position: 0x70 }],
    getGameConnection: () => conn,
  });
  await room.init();
  const p0 = room.players.get(0);
  const mob = room.combat.enemies.find(e => e.id < 128 && !e.isObject);
  assert.ok(mob);
  mob.x = 120; mob.y = 0; mob.z = -80;
  drops[0].npc = mob.id;
  drops[1].npc = mob.id;
  room.world.ground = () => 0;
  room.world.dropObjectContact = () => null;
  room.world.dropFluContact = () => null;
  room.world.dropValHole = () => false;

  room.announceDrops(drops);
  assert.equal(drops[0].spawnX, 120, 'announceDrops stamps authoritative spawnX onto drops');
  assert.equal(drops[0].spawnY, 0);
  assert.equal(drops[0].spawnZ, -80);

  // Boss death triggers Sector clear (settledEnded = true, phase = 'ended') BEFORE boxes finish launching.
  room.combat.completed = true;
  room.checkMatchOutcomes();
  assert.equal(room.settledEnded, true);
  assert.equal(room.settledOutcome, 'clear');
  assert.equal(room.phase, 'ended');

  // Boxes must continue advancing through their 38-frame pdi_30 launch arc after clear.
  p0.sim.x = 5000; p0.sim.z = 5000;
  const box0 = room.dropField.items.get('3:18');
  const box1 = room.dropField.items.get('4:18');
  assert.ok(box0 && box1);
  for (let i = 0; i < 120 && (box0.group === 0 || box1.group === 0); i++) room.stepDrops(DT_60);
  assert.equal(box0.group, 1, 'lucky box 0 lands during clear celebration window');
  assert.equal(box1.group, 1, 'lucky box 1 lands during clear celebration window');

  // Walk onto box 0: first pickup rejects, unlocking requested so a retry succeeds.
  p0.sim.x = box0.x; p0.sim.z = box0.z;
  room.stepDrops(DT_60);
  assert.equal(pickups.length, 1);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(box0.requested, false, 'rejected pickupSectorDrop unlocks item for retry');

  room.stepDrops(DT_60);
  assert.equal(pickups.length, 2, 'retry succeeds during Sector clear window');
  assert.equal(drops[0].picked, true);
  room.resolveDropPickup(3, 0x12, true, 5100);

  // Non-box drops picked up during the clear window still apply cleanly.
  p0.hp = Math.max(1, p0.maxHp - 50);
  assert.equal(room.applyDropPickup(5, { x: p0.sim.x, y: p0.sim.y, z: p0.sim.z }, 0), true);

  // Once the results leaderboard opens (phase === 'result') after a clear, reward boxes remain collectible.
  room.phase = 'result';
  p0.sim.x = box1.x; p0.sim.z = box1.z;
  room.stepDrops(DT_60);
  assert.equal(pickups.length, 3, 'reward boxes remain collectible during Sector clear results leaderboard');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(drops[1].picked, true);
  room.resolveDropPickup(4, 0x12, true, 5101);

  // Defeat or timeout results still keep pickups closed.
  room.settledOutcome = 'die';
  assert.equal(room.isSectorClearPickupOpen(), false);
  room.settledOutcome = 'clear';
  room.timedOut = true;
  assert.equal(room.isSectorClearPickupOpen(), false);

  room.stop();
});

test('Authoritative multiplayer Sector transitions a downed player into spectating after deathReadyAt while a teammate stays alive', async () => {
  let spectateCalls = 0;
  const rec0 = createRecordingConn(0, 'DownedBot', { rule: 2, run: 705, level: 20 });
  const rec1 = createRecordingConn(1, 'LivingBot', { rule: 2, run: 705, level: 20 });
  rec0.conn.sector.phase = 'dying';
  rec0.conn.sector.deathReadyAt = Date.now() - 50;
  rec0.conn.enterSectorSpectating = () => {
    spectateCalls++;
    rec0.conn.sector.phase = 'spectating';
    return true;
  };
  const room = new ServerMatchRoom({
    roomNumber: 305, run: 705, rule: 2, mapWireId: 0, matchSeed: 31,
    slots: [
      { slot: 0, name: 'DownedBot', type: 1, level: 20, position: 0x70 },
      { slot: 1, name: 'LivingBot', type: 1, level: 20, position: 0x71 },
    ],
    getGameConnection: slot => (slot === 0 ? rec0.conn : rec1.conn),
  });
  await room.init();
  const p0 = room.players.get(0);
  p0.hp = 0;
  p0.dead = true;
  p0.deathClipComplete = true;
  p0.defeatHandled = true;

  room.checkMatchOutcomes();
  assert.equal(spectateCalls, 1);
  assert.equal(rec0.conn.sector.phase, 'spectating');
  assert.equal(room.settledEnded, false);
  room.stop();
});
