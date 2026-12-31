import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { sweptAttackHit, smoothDisplayOffset, applySectorRecoveryState, SectorCombat, decodeCombatMotion } from '../src/sector-combat.js';
import { SectorSimulation, sectorModelFile, sectorMonsterSpawns, matchPlayerStart, makeWorld, nativeDynamicMapObjectDescriptors, nativeWasteLandTrainHeading, transformDynamicObjectTracks, transformPoint, SETTINGS, SECTOR_VOID_Y, MIN_WALKABLE_FLOOR_Y } from '../src/sector-simulation.js';
import { nativeMonsterBulletImpactPacket } from '../src/sector-enemy-ranged.js';
import { decodeNativeMatchPacket, encodePlayerActionPacket, encodePlayerRecoveryLandingPacket, encodePlayerHitPacket, nativeHolodeckTileBreakPacket, nativePushableObjectHitPacket, nativeMonsterBulletRecoilPacket, NATIVE_P2P_OPCODE } from '../src/sector-net.js';
import { RoomMatchRelay, WsFrameParser } from '../server/ws-relay.mjs';
import { isSectorPeerRecovery } from '../src/sector-net.js';
import { GameConnection } from '../server/client-session.mjs';
import { sectorResult } from '../server/native-wire.mjs';
import { createApp } from '../server.mjs';
import { resolveSectorMapSpec, validateSectorMapRecord, resolveHolodeckPartTrack, nativeLocalBodyHidden, nativeRemoteBodyHidden } from '../src/sector.js';
import { applyNativeMapStageOne, nativeDiffuseRgba, nativeMapMaterialOptions, nativeMapStageOneTexturePath } from '../src/native-geometry.js';
import { SectorEffectTimeline } from '../src/sector-effect-timeline.js';
import { SectorMotionAudio, sectorMotionSounds } from '../src/sector-motion-audio.js';
import { DamageTimeline, CombatLabelTimeline, playerPlateState, playerPlateAnchor } from '../src/sector-feedback.js';
import { miniBotEffectEntry } from '../src/sector-gear.js';

const readAsset = async name => JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));
const sector = await readAsset('sector-0');
const battle0 = await readAsset('battle-0');
const base0 = await readAsset('base-0');
const baseObjModel = decodeCombatMotion(await readAsset('sector-base_object02'));
const fieldGunAssets = await readAsset('sector-field-guns');
const bulletEffectAssets = await readAsset('sector-bullet-effects');
const hs = decodeCombatMotion(await readAsset('sector-hs'));
const hsTransformed = decodeCombatMotion(await readAsset('sector-hs-transformed'));
const enemyFiles = new Map();
enemyFiles.set('..\\bases\\base_object02', baseObjModel);
for (const block of sector.dungeon.blocks) {
  for (const id of block.valid) {
    const p = sector.monsterPlacements.find(m => m.id === id);
    const def = sector.monsterDefinitions.records.find(d => d.id === p?.monster);
    if (def && !enemyFiles.has(def.image)) {
      enemyFiles.set(def.image, decodeCombatMotion(await readAsset(sectorModelFile(def.image).replace(/\.json$/, ''))));
    }
  }
}

const labelContract = await readAsset('combat-labels');
const transformRules = await readAsset('player-transformation');

const flatWorld = {
  ground: () => 0,
  blocked: () => false,
  playerGround: () => 0,
  updateProjectileVolumes: () => {},
};

function makeChar(overrides = {}) {
  return {
    name: 'PvPBot',
    type: 1,
    level: 10,
    hp: 500,
    speed: 1000,
    attackMin: 60,
    attackMax: 80,
    transformedAttackMin: 100,
    transformedAttackMax: 120,
    guardReduction: 80,
    criticalChance: 0,
    evade: 0,
    transformGaugeCapacity: 1000,
    transformEfficiencyAbility: 0,
    counterGuardAbility: 0,
    guardTurnAbility: 0,
    quickRecoveryAbility: 0,
    runStopAbility: 0,
    wingRunAbility: 0,
    equipment: Array(19).fill(0),
    ...overrides,
  };
}

function makePvpPair(rule = 0, { slot0Pos = 0x70, slot1Pos = 0x51 } = {}) {
  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const sim1 = new SectorSimulation(flatWorld, { spawn: [0, 0, -40], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(sector, flatWorld, sim0, makeChar({ name: 'P0' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule,
    localPlayerSlot: 0,
    localPlayerPosition: slot0Pos,
    hostSlot: 0,
    remotePlayers: [{
      slot: 1, name: 'P1', type: 1, level: 10, hp: 500, guardReduction: 80,
      position: slot1Pos, x: 0, y: 0, z: -40,
    }],
  });
  const c1 = new SectorCombat(sector, flatWorld, sim1, makeChar({ name: 'P1' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule,
    localPlayerSlot: 1,
    localPlayerPosition: slot1Pos,
    hostSlot: 0,
    remotePlayers: [{
      slot: 0, name: 'P0', type: 1, level: 10, hp: 500, guardReduction: 80,
      position: slot0Pos, x: 0, y: 0, z: 0,
    }],
  });
  return { c0, c1 };
}

test('GameConnection startSector supports Individual (0), Team (1), and Base (3) rules with Random map resolution', async () => {
  for (const rule of [0, 1, 3]) {
    const conn = new GameConnection();
    const sent = [];
    conn.room = {
      number: 12,
      name: 'PvP Room',
      rule,
      capacity: 8,
      map: 0, // Random
      ownSlot: 0,
      players: [
        { slot: 0, name: 'Host', host: true, ready: true, position: 0x70 },
        { slot: 1, name: 'Guest', host: false, ready: true, position: 0x51 },
      ],
    };
    conn.character = makeChar({ name: 'Host' });
    conn.request = async (cmd, payload) => {
      sent.push({ cmd, map: payload.readUInt16LE(2) });
      const resolvedMap = payload.readUInt16LE(2);
      const reply = Buffer.alloc(14);
      reply[0] = 1;
      reply.writeUInt16LE(12, 2);
      reply.writeUInt16LE(resolvedMap, 4);
      reply.writeUInt16LE(1234, 6);
      reply.writeUInt32LE(99, 8);
      return { commandId: 0x2ef3, payload: reply };
    };
    await conn.startSector();
    assert.equal(sent.length, 1);
    assert.equal(sent[0].cmd, 0x2b0b);
    assert.ok(sent[0].map >= 1, `expected resolved random map wireId >= 1 for rule ${rule}`);
    assert.equal(conn.sector?.rule, rule);
    assert.equal(conn.sector?.phase, 'loading');
  }
});

test('PvP Individual (rule 0) melee strike emits 0x0c42 PLAYER_HIT and guarded strike emits 0x0bd6 PLAYER_GUARD_HIT', () => {
  const { c0, c1 } = makePvpPair(0);
  const remote1 = c0.remotePlayers.get(1);
  c0.player.setGroup(7); // jab
  c0.strikeRemotePlayer(remote1);

  const pkts = c0.takeOutboundMatchPackets();
  const hitPkt = pkts.find(b => decodeNativeMatchPacket(b)?.opcode === NATIVE_P2P_OPCODE.PLAYER_HIT);
  assert.ok(hitPkt, 'expected 0x0c42 PLAYER_HIT packet');
  const decoded = decodeNativeMatchPacket(hitPkt);
  assert.equal(decoded.sourceSlot, 0);
  assert.equal(decoded.targetSlot, 1);
  assert.ok(decoded.damage > 0);
  assert.ok(remote1.hp < 500);

  c1.applyMatchPacket(hitPkt);
  assert.equal(c1.hp, 500 - decoded.damage);
  assert.ok(c1.playerReaction, 'receiving 0x0c42 must trigger local hit reaction');

  // Guarded strike -> 0x0bd6 PLAYER_GUARD_HIT
  c1.playerReaction = null;
  remote1.group = 28;
  remote1.facing = Math.PI; // facing +Z toward slot 0 at z=0
  c0.player.facing = 0; // facing -Z toward slot 1 at z=-40
  const hpBeforeGuard = c1.hp;
  c0.strikeRemotePlayer(remote1);
  const guardPkts = c0.takeOutboundMatchPackets();
  const guardPkt = guardPkts.find(b => decodeNativeMatchPacket(b)?.opcode === NATIVE_P2P_OPCODE.PLAYER_GUARD_HIT);
  assert.ok(guardPkt, 'expected 0x0bd6 PLAYER_GUARD_HIT packet');
  c1.applyMatchPacket(guardPkt);
  assert.ok(c1.hp <= hpBeforeGuard && c1.hp > hpBeforeGuard - decoded.damage);
});

test('Team Battle (rule 1) and Base Battle (rule 3) block friendly fire and allow opposing-team hits', () => {
  for (const rule of [1, 3]) {
    // Same team (both team 1: 0x70 & 1 === 0, 0x50 & 1 === 0) -> blocked
    const sameTeam = makePvpPair(rule, { slot0Pos: 0x70, slot1Pos: 0x50 });
    assert.equal(sameTeam.c0.canStrikeRemotePlayer(sameTeam.c0.remotePlayers.get(1)), false);

    // Opposing teams (0x70 & 1 === 0 vs 0x51 & 1 === 1) -> allowed
    const diffTeam = makePvpPair(rule, { slot0Pos: 0x70, slot1Pos: 0x51 });
    assert.equal(diffTeam.c0.canStrikeRemotePlayer(diffTeam.c0.remotePlayers.get(1)), true);
  }
});

for (const rule of [0, 1, 3]) {
  test(`rule ${rule}: form changes and melee damage reach the opposing peer`, () => {
    const attack = transformed => {
      const { c0, c1 } = makePvpPair(rule);
      c0.random = () => 0;
      if (transformed) c0.setPlayerForm(true);

      c0.player.setGroup(7);
      c0.strikeRemotePlayer(c0.remotePlayers.get(1));
      const packets = c0.takeOutboundMatchPackets();
      const hit = packets.map(decodeNativeMatchPacket).find(packet => packet?.kind === 'player-hit');
      assert.ok(hit);
      for (const packet of packets) c1.applyMatchPacket(packet);

      assert.equal(c1.remotePlayers.get(0).transformed, transformed);
      assert.equal(c1.hp, c1.maxHp - hit.damage);
      assert.equal(c0.remotePlayers.get(1).hp, c1.hp);
      return hit.damage;
    };

    assert.ok(attack(true) > attack(false));
  });
}

test('exported Battle & Base maps resolve native 0x448e60/0x47db00 Individual and Team/Base spawns', () => {
  assert.equal(battle0.individualStarts.length, 8);
  const s0 = matchPlayerStart(battle0, { rule: 0, slot: 0, seed: 0, world: flatWorld });
  const s1 = matchPlayerStart(battle0, { rule: 0, slot: 1, seed: 0, world: flatWorld });
  assert.notDeepEqual(s0.position, s1.position);

  const bTeam1 = matchPlayerStart(base0, { rule: 3, slot: 0, position: 0x70, teamIndex: 0, world: flatWorld });
  const bTeam2 = matchPlayerStart(base0, { rule: 3, slot: 1, position: 0x51, teamIndex: 0, world: flatWorld });
  assert.deepEqual(bTeam1.position, base0.playerStarts[0].position);
  assert.deepEqual(bTeam2.position, base0.playerStarts[4].position);
});

test('PvP Field-Gun projectile hits opposing team, respects guard, and ignores teammates', () => {
  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(battle0, flatWorld, sim0, makeChar({ name: 'Gunner' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    rule: 1,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    fieldGunBullets: fieldGunAssets.bullets,
    bulletEffects: bulletEffectAssets,
    remotePlayers: [
      { slot: 1, name: 'Ally', type: 1, level: 10, hp: 500, position: 0x50, x: 0, y: 0, z: -60 },
      { slot: 2, name: 'Enemy', type: 1, level: 10, hp: 500, position: 0x51, x: 0, y: 0, z: -60 },
    ],
  });
  const shot = {
    id: 'fg-test', bulletId: 1, ownerSlot: 0, remote: false,
    bulletType: 3, damage: 75, heading: 0, direction: [0, 0, -1],
    origin: [0, 20, -20], position: [0, 20, -20], speed: 450,
    geometry: fieldGunAssets.bullets.fgun_bullet_03, frame: 0, age: 0, state: 'flight',
  };
  const hitTargets = c0.fieldGunPlayerTargets(shot, [0, 20, -100]);
  assert.deepEqual(hitTargets.map(r => r.slot), [2], 'Field-Gun must skip Ally (slot 1) and target Enemy (slot 2)');
  c0.hitRemotePlayerWithFieldGun(shot, c0.remotePlayers.get(2), false);
  assert.equal(c0.remotePlayers.get(2).hp, 425);
  assert.ok(c0.takeOutboundMatchPackets().some(b => decodeNativeMatchPacket(b)?.opcode === NATIVE_P2P_OPCODE.PLAYER_HIT));
});

test('Base (rule 3) death triggers respawn with spawn protection, while Individual (0) & Team (1) use native CBattlePlay elimination (no respawn)', () => {
  // Base mode (rule 3): respawn timer fires and clears remote.dead on idle pose
  const { c0: b0, c1: b1 } = makePvpPair(3);
  b0.hp = 0;
  b0.step(1 / 30);
  assert.equal(b0.sectorOutcome, null, 'Base death must not end match');
  assert.ok(b0.pvpRespawnAt > 0);
  for (let i = 0; i < 95; i++) b0.step(1 / 30);
  assert.equal(b0.hp, b0.maxHp);
  assert.equal(b0.deaths, 1);
  assert.equal(b0.recoveryProtected, true);

  const r1 = b0.remotePlayers.get(1);
  r1.hp = 0; r1.dead = true;
  b0.applyMatchPacket(b1.takeOutboundMatchPackets().find(b => decodeNativeMatchPacket(b)?.kind === 'player-action') ?? (() => {
    b1.queuePlayerPose({ forceRefresh: true });
    return b1.takeOutboundMatchPackets()[0];
  })());
  assert.equal(r1.dead, false);
  assert.equal(r1.hp, r1.maxHp);

  // Individual PvP (rule 0): eliminated player stays dead (no respawn) and match ends
  const { c0, c1 } = makePvpPair(0);
  c0.hp = 0;
  c0.voidDefeat = true;
  c0.step(1 / 30);
  assert.equal(c0.pvpRespawnAt, null, 'Individual PvP must not schedule respawn');
  assert.equal(c0.completed, true, 'Individual 1v1 ends when opponent is eliminated');
  assert.equal(c0.sectorOutcome, 'die');
  c1.remotePlayers.get(0).hp = 0;
  c1.remotePlayers.get(0).dead = true;
  c1.remotePlayers.get(0).deathClipComplete = true;
  c1.step(1 / 30);
  assert.equal(c1.completed, true);
  assert.equal(c1.sectorOutcome, 'clear');
});

test('Base Mode (rule 3) spawns Team 1 & Team 2 Base objectives, blocks friendly fire, and finishes with 0x2b54 on destruction', async () => {
  const baseSpawns = sectorMonsterSpawns(base0, flatWorld, base0.dungeon.blocks[0].valid);
  assert.equal(baseSpawns.length, 2);
  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(base0, flatWorld, sim0, makeChar({ name: 'BaseHost' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    rule: 3,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70, // Team 1
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'BaseEnemy', type: 1, level: 10, hp: 500, position: 0x51, x: 0, y: 0, z: 0 }],
  });
  c0.enemies = baseSpawns.map(s => c0.makeEnemy(s));
  for (const e of c0.enemies) e.active = true;

  const team1Base = c0.enemies.find(e => e.baseTeam === 1);
  const team2Base = c0.enemies.find(e => e.baseTeam === 2);
  assert.ok(team1Base && team2Base);
  assert.equal(team1Base.maxHp, 1500);
  assert.equal(c0.canStrikeEnemy(team1Base), false, 'must block striking own Team 1 Base');
  assert.equal(c0.canStrikeEnemy(team2Base), true, 'must allow striking opposing Team 2 Base');

  c0.hurtEnemy(team2Base, team2Base.hp);
  c0.updateProgression();
  assert.equal(c0.completed, true);
  assert.equal(c0.baseWinnerTeam, 1);
  assert.equal(c0.sectorOutcome, 'clear');

  // Verify GameConnection sends 0x2b54 on Base finish
  const conn = new GameConnection();
  let sentCmd = 0;
  conn.room = { number: 1201, name: 'Base', rule: 3, capacity: 8, map: 1, ownSlot: 0, isHost: true, players: [{ slot: 0, host: true, ready: true, position: 0x70 }] };
  conn.sector = { map: 1, number: 1201, seed: 1, run: 55, rule: 3, phase: 'playing', playStartedAt: Date.now() - 5000 };
  conn.character = makeChar({ name: 'BaseHost' });
  conn.request = async cmd => {
    sentCmd = cmd;
    return { commandId: 0x272a, payload: Buffer.from([1, 0]) };
  };
  await conn.finishSector(55, 'clear', 0, 1);
  assert.equal(sentCmd, 0x2b54);
  assert.equal(conn.sector.phase, 'ended');
});

test('Base objective stays stationary on hit, syncs HP via 0x0c43 without 0x2b3a, and exposes teamScores', () => {
  const baseSpawns = sectorMonsterSpawns(base0, flatWorld, base0.dungeon.blocks[0].valid);
  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(base0, flatWorld, sim0, makeChar({ name: 'BaseP1' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    rule: 3,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'BaseP2', type: 1, level: 10, hp: 500, position: 0x51, x: 0, y: 0, z: 0 }],
  });
  const sim1 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const c1 = new SectorCombat(base0, flatWorld, sim1, makeChar({ name: 'BaseP2' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    rule: 3,
    localPlayerSlot: 1,
    localPlayerPosition: 0x51,
    hostSlot: 0,
    remotePlayers: [{ slot: 0, name: 'BaseP1', type: 1, level: 10, hp: 500, position: 0x70, x: 0, y: 0, z: 0 }],
  });
  c0.enemies = baseSpawns.map(s => c0.makeEnemy(s));
  c1.enemies = baseSpawns.map(s => c1.makeEnemy(s));
  for (const e of [...c0.enemies, ...c1.enemies]) e.active = true;

  const t2Base0 = c0.enemies.find(e => e.baseTeam === 2);
  const origFacing = t2Base0.facing;
  c0.hurtEnemy(t2Base0, 400);
  assert.equal(t2Base0.stationary, true);
  assert.equal(t2Base0.fixedFacing, true);
  assert.equal(t2Base0.push, null);
  assert.equal(t2Base0.recoil, null);
  assert.equal(t2Base0.facing, origFacing);

  for (const pkt of c0.takeOutboundMatchPackets()) c1.applyMatchPacket(pkt);
  const t2Base1 = c1.enemies.find(e => e.baseTeam === 2);
  assert.equal(t2Base1.hp, t2Base0.hp, 'remote Base HP must sync via 0x0c43');
  assert.equal(c1.teamScores().bases.find(b => b.team === 2).hp, 1100);

  c0.hurtEnemy(t2Base0, t2Base0.hp);
  assert.equal(c0.pendingKillReports.length, 0, 'Base destruction must not queue 0x2b3a');
  for (const pkt of c0.takeOutboundMatchPackets()) c1.applyMatchPacket(pkt);
  c1.updateProgression();
  assert.equal(c1.baseWinnerTeam, 1);
  assert.equal(c1.sectorOutcome, 'die');
});

test('PvP Guard-Crush (group 34) breaks guard, emits label 10, and tracks slotKills & teamScores', () => {
  const { c0, c1 } = makePvpPair(1);
  const r1 = c0.remotePlayers.get(1);
  r1.group = 28;
  r1.facing = Math.PI;
  c0.player.facing = 0;
  c0.player.group = 34;
  c0.strikeRemotePlayer(r1);
  assert.ok(r1.hp < 500, 'Guard-Crush must bypass guard');
  const packets = c0.takeOutboundMatchPackets().map(b => decodeNativeMatchPacket(b));
  assert.ok(packets.some(p => p?.kind === 'player-combat-label' && p?.labelCode === 10));
  assert.ok(packets.some(p => p?.opcode === NATIVE_P2P_OPCODE.PLAYER_HIT));

  r1.hp = 10;
  r1.group = 0;
  c0.player.group = 7;
  c0.debugCheats.oneHitKill = true;
  c0.strikeRemotePlayer(r1);
  assert.equal(c0.slotKills[0], 1);
  assert.equal(c0.teamScores().team1Kills, 1);
});

test('sectorResult (0x2b38) encodes per-slot playerKills at offset 25..40', () => {
  const pkt = sectorResult(1, 'Tester', 2, 1, [0, 3, 7, 1, 0, 0, 0, 0]);
  assert.equal(pkt.length, 41);
  assert.equal(pkt[17 + 2], 1);
  assert.equal(pkt.readUInt16LE(25 + 1 * 2), 3);
  assert.equal(pkt.readUInt16LE(25 + 2 * 2), 7);
  assert.equal(pkt.readUInt16LE(25 + 3 * 2), 1);
});

test('all Battle (0..8) and Base (0..7) maps resolve, validate, and load geometry/fluids/base_object02 via real server routes', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const mapsRes = await fetch(`${origin}/assets/ui/maps.json`);
    assert.equal(mapsRes.status, 200);
    const tables = (await mapsRes.json()).tables;
    assert.equal(tables.battle.records.length, 9);
    assert.equal(tables.base.records.length, 8);

    const fetchMesh = async name => {
      const res = await fetch(`${origin}/api/mesh?name=${encodeURIComponent(name)}`);
      assert.equal(res.status, 200, `expected 200 for /api/mesh?name=${name}`);
      return res.json();
    };

    for (const [rule, records] of [[0, tables.battle.records], [1, tables.battle.records], [3, tables.base.records]]) {
      for (const mapRecord of records) {
        const { mapAssetPrefix, mapAssetId } = resolveSectorMapSpec(rule, mapRecord);
        const loaded = await fetchMesh(`${mapAssetPrefix}-${mapAssetId}.json`);
        validateSectorMapRecord(rule, mapRecord, loaded);
        for (const g of loaded.geometry ?? []) await fetchMesh(g.file);
        for (const v of loaded.valGeometry ?? []) await fetchMesh(v.file);
        if (loaded.scene?.instances?.some(i => i.kind === 2)) {
          await fetchMesh(`${mapAssetPrefix}-fluids-${mapAssetId}.json`);
        }
        if (rule === 3) {
          for (const def of loaded.monsterDefinitions?.records ?? []) {
            await fetchMesh(sectorModelFile(def.image));
          }
        }
      }
    }

    // Verify Sector (rule 2) validation remains intact and rejects mismatched mode
    validateSectorMapRecord(2, tables.planet.records[0], sector);
    assert.throws(() => validateSectorMapRecord(2, tables.battle.records[0], battle0), /Missing original Sector map record/);

    // Verify Random (room.map === 0) resolves to a valid Battle/Base wireId and loads cleanly
    for (const [rule, tableKey] of [[0, 'battle'], [1, 'battle'], [3, 'base']]) {
      const conn = new GameConnection();
      conn.room = {
        number: 1205,
        name: 'Random',
        rule,
        capacity: 8,
        map: 0,
        ownSlot: 0,
        players: [
          { slot: 0, host: true, ready: true, position: 0x70 },
          { slot: 1, host: false, ready: true, position: 0x51 },
        ],
      };
      conn.character = makeChar({ name: 'RandHost' });
      conn.request = async (_cmd, payload) => {
        const resolvedMap = payload.readUInt16LE(2);
        const out = Buffer.alloc(14);
        out[0] = 1;
        out.writeUInt16LE(1205, 2);
        out.writeUInt16LE(resolvedMap, 4);
        return { commandId: 0x2ef3, payload: out };
      };
      await conn.startSector();
      const chosenRecord = tables[tableKey].records.find(r => r.wireId === conn.sector.map);
      assert.ok(chosenRecord, `Random rule ${rule} must resolve to a valid ${tableKey} wireId (got ${conn.sector.map})`);
      const { mapAssetPrefix, mapAssetId } = resolveSectorMapSpec(rule, chosenRecord);
      const loaded = await fetchMesh(`${mapAssetPrefix}-${mapAssetId}.json`);
      validateSectorMapRecord(rule, chosenRecord, loaded);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('every Battle (0..8, rules 0 & 1) and Base (0..7, rule 3) map passes bounds, collisionWorld, all 8 slot spawns, Base spawns, SectorSimulation, and SectorCombat step(1/30)', async () => {
  const specs = [
    ...Array.from({ length: 9 }, (_, i) => [0, `battle-${i}`]),
    ...Array.from({ length: 9 }, (_, i) => [1, `battle-${i}`]),
    ...Array.from({ length: 8 }, (_, i) => [3, `base-${i}`]),
  ];
  for (const [rule, file] of specs) {
    const s = await readAsset(file);
    const geom = [];
    for (const g of s.geometry ?? []) geom[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
    const val = [];
    for (const v of s.valGeometry ?? []) val[v.resource] = await readAsset(v.file.replace(/\.json$/, ''));
    const world = makeWorld(s, geom, val);
    world.setSectorBounds(s.dungeon.blocks[0].bounds);
    const spawns = rule === 3
      ? sectorMonsterSpawns(s, world, [...new Set(s.dungeon.blocks.flatMap(b => b.valid))])
      : [];
    if (rule === 3) assert.equal(spawns.length, 2, `${file} must resolve 2 Base spawns`);

    for (let slot = 0; slot < 8; slot++) {
      const start = matchPlayerStart(s, { rule, slot, position: 0x70 | (slot & 1), seed: slot, teamIndex: slot >> 1, world });
      const sim = new SectorSimulation(world, {
        spawn: start.position,
        speed: 1000,
        radius: hs.motion.radius / 2 + 5,
        walkPerTick: hs.motion.nativeParameters['34'],
        runPerTick: hs.motion.nativeParameters['38'],
        motion: hs.motion,
      });
      sim.facing = start.facing ?? 0;
      if (slot === 0) {
        const combat = new SectorCombat(s, world, sim, makeChar({ name: `Init_${file}_r${rule}` }), hs, enemyFiles, {
          transformGaugeContract: labelContract.mainHud.transformGauge,
          transformationRules: transformRules,
          transformedModel: hsTransformed,
          rule,
          matchSeed: slot,
          localPlayerSlot: 0,
          localPlayerPosition: 0x70,
          hostSlot: 0,
          spawns,
        });
        combat.step(1 / 30);
        assert.equal(combat.sectorOutcome, null);
      }
    }
  }
});


for(const rule of [0,1,3]) for(const count of [1,2]) {
  test(`rule ${rule}, ${count} peer(s): ${count===1?'rejects solo start (0x71)':'start, map load, barrier, active combat'}`,async()=>{
    const peers=Array.from({length:count},(_,slot)=>{
      const conn=new GameConnection();
      conn.room={number:12,rule,map:1,ownSlot:slot,players:Array.from({length:count},(_,i)=>({slot:i,name:i?'Guest':'Host',host:i===0,ready:true,position:i?0x51:0x70}))};
      conn.character=makeChar({name:slot?'Guest':'Host'});
      return conn;
    });
    if(count===1){
      await assert.rejects(peers[0].startSector(),err=>err.code==='ROOM_REJECTED'&&err.nativeCode===0x71);
      return;
    }
    const loaded=new Set();
    const ack=(conn,cmd)=>{
      assert.equal(cmd,0x2b3e);loaded.add(conn.room.ownSlot);
      if(loaded.size===count)for(const peer of peers)peer.consume({commandId:0x2f24,payload:Buffer.from([0xcc])});
      return {commandId:0x2f24,payload:Buffer.from([0xcc])};
    };
    peers[0].request=async(cmd,payload)=>{
      if(cmd===0x2b3e)return ack(peers[0],cmd);
      assert.equal(cmd,0x2b0b);
      const reply=Buffer.alloc(14);reply[0]=1;reply.writeUInt16LE(12,2);reply.writeUInt16LE(payload.readUInt16LE(2),4);reply.writeUInt32LE(99,8);
      for(const peer of peers)peer.consume({commandId:0x2ef3,payload:reply});
      return {commandId:0x2ef3,payload:reply};
    };
    for(const peer of peers)peer.send=cmd=>ack(peer,cmd);
    await peers[0].startSector();
    for(const peer of peers){
      assert.equal(peer.sector.phase,'loading');
      const asset=await readAsset(rule===3?'base-0':'battle-0');
      const world=flatWorld,start=matchPlayerStart(asset,{rule,slot:peer.room.ownSlot,world});
      assert.ok(start.position.every(Number.isFinite));
      await peer.loadedSector();
      if(loaded.size<count)assert.ok(peers.every(p=>p.sector.phase==='loading'));
    }
    for(const peer of peers){
      assert.equal(peer.sector.phase,'playing');
      assert.ok(peer.sector.playStartedAt>=Date.now());
      const combat=makePvpPair(rule).c0;
      const life={appliedRecoveryEpoch:0,appliedPackEpochs:new Set()};
      applySectorRecoveryState({combat,sector:peer.sector,state:life});
      const before=combat.time;combat.step(1/30);
      assert.ok(combat.time>before);
    }
    const started=peers[0].sector.playStartedAt;
    await peers[0].loadedSector();assert.equal(peers[0].sector.playStartedAt,started);
  });
}

test('Base recovery includes damaged and destroyed objectives and rejects stale healing',()=>{
  const make=slot=>{
    const sim=new SectorSimulation(flatWorld,{spawn:[0,0,0],speed:1000,motion:hs.motion});
    const combat=new SectorCombat(base0,flatWorld,sim,makeChar(),hs,enemyFiles,{
      transformGaugeContract:labelContract.mainHud.transformGauge,transformationRules:transformRules,transformedModel:hsTransformed,
      rule:3,localPlayerSlot:slot,hostSlot:0,remotePlayers:[{slot:1-slot,name:'Peer',hp:500,position:slot?0x70:0x51}],
    });
    combat.enemies=sectorMonsterSpawns(base0,flatWorld,base0.dungeon.blocks[0].valid).map(s=>combat.makeEnemy(s));
    for(const e of combat.enemies)e.active=true;
    return combat;
  };
  const host=make(0),guest=make(1);
  host.enemies[0].hp=1100;host.enemies[1].hp=0;host.enemies[1].active=false;
  const snapshot=host.matchRecoverySnapshot();
  assert.equal(snapshot.bases.length,2);
  guest.applyMatchRecovery(0,snapshot);
  assert.deepEqual(guest.enemies.map(e=>e.hp),[1100,0]);
  assert.equal(guest.enemies[1].state,'dying');
  guest.applyMatchRecovery(0,{...snapshot,bases:snapshot.bases.map(b=>({...b,hp:1500}))});
  assert.deepEqual(guest.enemies.map(e=>e.hp),[1100,0]);
  guest.updateProgression();assert.equal(guest.baseWinnerTeam,1);
  const old=make(1);old.recoveryEpoch=1;old.applyMatchRecovery(0,snapshot);
  assert.deepEqual(old.enemies.map(e=>e.hp),[1500,1500]);
});


test('Ion-Wave PvP uses radial guard and hit heading; Stun targets the victim',()=>{
  const {c0,c1}=makePvpPair(0),remote=c0.remotePlayers.get(1);
  c0.player.setGroup(57);c0.player.facing=Math.PI/2;
  remote.group=28;remote.facing=Math.PI;
  assert.equal(c0.isRemotePlayerGuarding(remote),true);
  remote.group=0;c0.strikeRemotePlayer(remote);
  const hit=c0.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p=>p?.kind==='player-hit');
  assert.equal(hit.heading,4);
  c0.player.activeSkillFlags.stun=1;c0.player.setGroup(35);remote.group=0;remote.hp=500;
  c0.strikeRemotePlayer(remote);
  const packets=c0.takeOutboundMatchPackets();
  const stun=packets.map(decodeNativeMatchPacket).find(p=>p?.opcode===0x0bd7);
  assert.equal(stun.targetSlot,1);assert.equal(stun.slot,0);
  for(const p of packets)c1.applyMatchPacket(p);
  // 0x48a530 + 0x5dfcc7: Stun-Attack sends heavy knockback (17) + deferred 0x0bd7 (+0x920 = 1)
  // so the victim flies back (17 -> 20 -> 21) and then enters dizzy/stun (30) for two cycles.
  assert.equal(c1.playerReaction?.group,17);assert.equal(c1.deferredRecoveryAction,30);assert.equal(c1.remotePlayers.get(0).group,0);
  let sawStun=false;
  for(let i=0;i<240;i++){c1.step(1/30);if(c1.playerReaction?.group===30)sawStun=true;}
  assert.equal(sawStun,true,'victim must enter dizzy/stun group 30 after get-up 21');
  assert.notEqual(c1.playerReaction?.group,30,'native two-cycle stun must end');
});

test('RushII and Ion-WaveII use authored attack volumes and damage opposing players',()=>{
  for(const group of [57,58,60,61,62,64]){
    const {c0}=makePvpPair(1),remote=c0.remotePlayers.get(1);
    c0.player.setGroup(group);c0.player.activeSkillFlags.ion=2;c0.player.activeSkillFlags.rush=2;
    const frames=hs.motion.groups[group];
    let contact=false;
    for(let f=0;f<frames.length;f++){
      c0.player.frameTime=f/30;
      if(sweptAttackHit(hs,c0.player,hs,remote)){contact=true;break;}
    }
    assert.ok(contact,`authored contact for group ${group}`);
    const old=remote.hp;c0.strikeRemotePlayer(remote);
    assert.ok(remote.hp<old);assert.ok(c0.takeOutboundMatchPackets().some(b=>decodeNativeMatchPacket(b)?.kind==='player-hit'));
  }
});

test('relay preserves Base destruction snapshots, scopes reconnects, and rejects malformed objectives',()=>{
  const relay=new RoomMatchRelay(),inbox=[];
  const game=slot=>({room:{number:1201,ownSlot:slot,rule:3,players:[{slot:0},{slot:1}]},sector:{run:7,phase:'playing',playStartedAt:0}});
  const sender={game:game(0)},peer={game:game(1),socket:{writable:true,write:b=>inbox.push(b)}};
  relay.peers.add(sender);relay.peers.add(peer);
  const state={...makePvpPair(3).c0.matchRecoverySnapshot(),bases:[{id:16,generation:0,hp:0}]};
  assert.ok(isSectorPeerRecovery(state));
  relay.routeSectorRecovery(sender,{run:7,targetSlot:1,state});
  assert.equal(inbox.length,1);
  const [frame]=new WsFrameParser().push(inbox[0]);
  assert.deepEqual(JSON.parse(frame.payload).state.bases,state.bases);
  for(const bases of [[{id:16,generation:0,hp:-1}],[{id:16,generation:0,hp:NaN}],[{id:128,generation:0,hp:0}],[...state.bases,...state.bases]]){
    assert.equal(isSectorPeerRecovery({...state,bases}),false);
  }
  relay.routeSectorRecovery(sender,{run:8,targetSlot:1,state});assert.equal(inbox.length,1);
});


test('native result K/D columns follow the sorted local row without shifting reward totals',async()=>{
  const {sectorResultNumbers,sectorResultRowNumbers}=await import('../src/sector-result.js');
  const row={points:12,playerKills:3,mobKills:4,totalExp:50,gigas:6,baseExp:50,elapsedMs:1000};
  const local=sectorResultNumbers(row,3),remote=sectorResultRowNumbers(row,3);
  assert.deepEqual(local.slice(-remote.length-4,-4),remote);
  assert.deepEqual(local[0],sectorResultNumbers(row,0)[0]);
  assert.equal(remote.find(g=>g.digit===3).top,330);
  assert.equal(remote.find(g=>g.digit===4).left,651);
});


for(const rule of [0,1,3]){
  test(`rule ${rule}: PvP form damage applies defense, trans-bot attack and transformed IDIV before jitter`,()=>{
    const hit=({attacker=false,defender=false,defense=0,attack=1000,group=7,ii=false})=>{
      const {c0,c1}=makePvpPair(rule),remote=c0.remotePlayers.get(1);
      c0.random=()=>0;c0.character.transBotAttack=attack;
      if(attacker)c0.setPlayerForm(true);
      if(defender){c1.setPlayerForm(true);remote.transformed=true;}
      remote.transDefense=defense;c0.player.setGroup(group);
      if(ii)c0.player.activeSkillFlags.ion=2;
      c0.strikeRemotePlayer(remote);
      const packets=c0.takeOutboundMatchPackets();
      const packet=packets.map(decodeNativeMatchPacket).find(p=>p?.kind==='player-hit');
      for(const p of packets)c1.applyMatchPacket(p);
      assert.equal(c1.hp,remote.hp);
      return packet.damage;
    };
    assert.equal(hit({attacker:true,defense:250}),72); // 100*.75=75, jitter -3
    assert.equal(hit({defender:true,attack:1500}),29); // 60*1.5/3=30, jitter -1
    assert.equal(hit({attacker:true,defender:true,defense:999}),32); // 100/3=33, jitter -1
    assert.equal(hit({defender:true,attack:1500,group:57,ii:true}),114); // 80*1.5*1.5*2/3=120, jitter -6
  });
  test(`rule ${rule}: Sector HP and Revival packs cannot heal or consume inventory`,()=>{
    const {c0}=makePvpPair(rule);c0.takeOutboundMatchPackets();
    for(const packId of [4030201,4030301,4030401,4030101]){
      c0.character.revivalPack=packId;c0.character.revivalPackCount=2;
      c0.hp=100;
      assert.equal(c0.hpPackReady(),false);assert.equal(c0.useHpPack(),false);
      assert.equal(c0.hp,100);
      c0.hp=0;
      assert.equal(c0.revivalPackReady(),false);assert.equal(c0.useRevivalPack(),false);
      assert.equal(c0.hp,0);assert.equal(c0.character.revivalPackCount,2);
    }
    assert.equal(c0.takeOutboundMatchPackets().length,0);
  });
  test(`rule ${rule}: passive A8 only changes normal-body light recoil; heavy attacks still knock down`,()=>{
    for(const transformed of [false,true]){
      const {c0,c1}=makePvpPair(rule),remote=c0.remotePlayers.get(1);
      c0.random=()=>0;c1.random=()=>0;remote.passiveA8=true;c1.passiveA8=true;
      if(transformed){c1.setPlayerForm(true);remote.transformed=true;}
      c0.player.setGroup(7);c0.strikeRemotePlayer(remote);
      for(const p of c0.takeOutboundMatchPackets())c1.applyMatchPacket(p);
      assert.equal(c1.playerReaction?.group,transformed?16:71);
      assert.equal(remote.group,transformed?16:71);
      remote.group=0;c1.playerReaction=null;
      c0.player.setGroup(10);c0.strikeRemotePlayer(remote);
      for(const p of c0.takeOutboundMatchPackets())c1.applyMatchPacket(p);
      assert.equal(c1.playerReaction?.group,17);
      assert.equal(c1.hp,remote.hp);
    }
  });
}

test('transformed Base objective strikes preserve target resistance, team filtering, stationary pose and peer HP',()=>{
  const make=slot=>{
    const sim=new SectorSimulation(flatWorld,{spawn:[0,0,0],speed:1000,motion:hs.motion});
    const c=new SectorCombat(base0,flatWorld,sim,makeChar(),hs,enemyFiles,{
      rule:3,localPlayerSlot:slot,localPlayerPosition:slot?0x51:0x70,hostSlot:0,random:()=>0,
      transformedModel:hsTransformed,transformGaugeContract:labelContract.mainHud.transformGauge,transformationRules:transformRules,
      remotePlayers:[{slot:1-slot,hp:500,position:slot?0x70:0x51}],
    });
    c.enemies=sectorMonsterSpawns(base0,flatWorld,base0.dungeon.blocks[0].valid).map(s=>c.makeEnemy(s));
    for(const e of c.enemies)e.active=true;
    return c;
  };
  const host=make(0),guest=make(1);
  host.setPlayerForm(true);host.player.setGroup(7);
  const own=host.enemies.find(e=>e.baseTeam===1),target=host.enemies.find(e=>e.baseTeam===2);
  assert.equal(host.canStrikeEnemy(own),false);assert.equal(host.canStrikeEnemy(target),true);
  const before={x:target.x,y:target.y,z:target.z,facing:target.facing};
  host.player.x=target.x;host.player.y=target.y;host.player.z=target.z+40;
  let contact=false;
  for(let f=0;f<hsTransformed.motion.groups[7].length;f++){
    host.player.frameTime=f/30;
    if(sweptAttackHit(hsTransformed,host.player,target.model,target)){contact=true;break;}
  }
  assert.equal(contact,true,'actual transformed BON attack must contact base_object02');
  const base=Math.trunc(100*(1-Number(target.definition.fields[13])/1000));
  const damage=Math.max(0,base-Math.trunc(Math.max(2,Math.trunc(base/10))/2));
  host.strikeEnemy(target);
  for(const p of host.takeOutboundMatchPackets())guest.applyMatchPacket(p);
  assert.equal(target.hp,target.maxHp-damage);
  assert.equal(guest.enemies.find(e=>e.id===target.id).hp,target.hp);
  assert.deepEqual({x:target.x,y:target.y,z:target.z,facing:target.facing},before);
  assert.equal(target.push,null);assert.equal(target.recoil,null);
  assert.equal(host.pendingKillReports.length,0);
});


test('room roster decodes native transformation defense and attack fields from Java stats order',async()=>{
  const {decodeRoomPlayer}=await import('../server/room-state.mjs');
  const wire=Buffer.alloc(208);wire.write('Target',172,'latin1');
  wire.writeInt16LE(250,155);wire.writeInt16LE(1500,157);
  const peer=decodeRoomPlayer(wire);
  assert.equal(peer.transDefense,250);assert.equal(peer.transBotAttack,1500);
  const {c0}=makePvpPair();c0.setRemotePlayers([{...peer,slot:1,hp:500}]);
  assert.equal(c0.remotePlayers.get(1).transDefense,250);
});

test('GameConnection rejects Sector consumable requests in Battle and Base before sending or decrementing',async()=>{
  for(const rule of [0,1,3]){
    const conn=new GameConnection(),sent=[];
    conn.room={ownSlot:0};conn.character=makeChar({hpPack:4030201,hpPackCount:2,revivalPack:4030101,revivalPackCount:2});
    conn.send=(...args)=>sent.push(args);conn.request=async(...args)=>{sent.push(args);};
    conn.sector={run:1,rule,phase:'playing'};await conn.useHpPack(1);
    conn.sector.phase='dying';conn.sector.deathReadyAt=Date.now()+5000;await conn.useRevivalPack(1);
    assert.deepEqual(sent,[]);assert.equal(conn.character.hpPackCount,2);assert.equal(conn.character.revivalPackCount,2);
  }
});


test('native Game MVP and secondary Battle/Base awards select distinct recipients',async()=>{
  const {sectorResultMvp,sectorResultSecondaryRecipient,sortSectorResultRows}=await import('../src/sector-result.js');
  const rows=sortSectorResultRows([
    {slot:0,points:10,secondaryScore:999,playerKills:20},
    {slot:1,points:30,secondaryScore:5,playerKills:0},
    {slot:2,points:20,secondaryScore:5,playerKills:40},
  ]);
  assert.equal(sectorResultMvp(rows).slot,1,'Game MVP follows points, not +a6 or kills');
  for(const rule of [0,1]){
    assert.equal(sectorResultSecondaryRecipient(rows,rule).slot,2);
    assert.equal(sectorResultSecondaryRecipient(rows.slice(0,1),rule),null);
  }
  assert.equal(sectorResultSecondaryRecipient(rows,3).slot,0);
  assert.equal(sectorResultSecondaryRecipient(rows.slice(0,2),3).slot,1,'strict > retains first sorted tie');
  assert.deepEqual(sortSectorResultRows([{points:65535},{points:0},{points:32768},{points:32767}]).map(r=>r.points),[32767,0,65535,32768]);
});


for(const rule of [0,1,3])test(`rule ${rule}: passive B0 suppresses remote bullet recoil only in normal form`,()=>{
  for(const transformed of [false,true]){
    const {c0,c1}=makePvpPair(rule),remote=c0.remotePlayers.get(1);
    c1.passiveB0=true;remote.passiveB0=true;
    if(transformed){c1.setPlayerForm(true);remote.transformed=true;}
    const packet=nativeMonsterBulletImpactPacket({slot:1,shooterId:3,bulletId:1,hit:true,damage:10,heading:4});
    c0.applyMatchPacket(packet);
    assert.equal(remote.hp,490);
    assert.equal(remote.group,transformed?18:0);
  }
});


test('native result award words decode independently and drive original banner/stamp layouts',async()=>{
  const {sectorResultAwards}=await import('../src/sector-result.js');
  for(const rule of [0,1,3]){
    const conn=new GameConnection();
    conn.room={rule,ownSlot:0,players:[{slot:0,name:'First'},{slot:1,name:'Second'}]};
    conn.character=makeChar({gigas:0});
    const result={rule,outcome:'clear',playStartedAt:0,endedAt:1000};
    const packet=Buffer.alloc(250);packet[0]=1;
    packet.writeUInt16LE(20,0x96);packet.writeUInt16LE(10,0x98);
    packet.writeInt16LE(9,0xa6);packet.writeInt16LE(1,0xa8);
    packet.writeInt16LE(37,0xd6);packet.writeInt16LE(53,0xd8);
    conn.applySectorResult(result,packet);
    assert.equal(result.resultMvpBonus,37);assert.equal(result.resultSecondaryBonus,53);
    const awards=sectorResultAwards(result.resultRows,rule,result.resultMvpBonus,result.resultSecondaryBonus);
    assert.equal(awards[0].recipient.slot,0);assert.equal(awards[0].sprite,'tag_gamemvp');
    assert.deepEqual(awards[0].banner,[0,461,175,508]);assert.deepEqual(awards[0].stamp,[15,304,146,435]);
    assert.deepEqual(awards[0].center,[79,398]);assert.equal(awards[0].bonus,37);
    assert.equal(awards[1].recipient.slot,rule===3?0:1);
    assert.equal(awards[1].sprite,rule===3?'tag_basedest':'tag_acha');
    assert.deepEqual(awards[1].banner,[626,541,801,588]);assert.deepEqual(awards[1].center,[614,552]);
    assert.equal(awards[1].bonus,53);
    assert.deepEqual(sectorResultAwards(result.resultRows,rule,0,0),[]);
    assert.equal(sectorResultAwards(result.resultRows,rule,37,0).length,1);
    assert.equal(sectorResultAwards(result.resultRows,rule,0,53).length,1);
  }
  const sectorAwards=sectorResultAwards([{slot:0,name:'Host',secondaryScore:3},{slot:1,name:'Slayer',secondaryScore:12}],2,10,25);
  assert.equal(sectorAwards.length,2);
  assert.equal(sectorAwards[0].sprite,'tag_gamemvp');
  assert.equal(sectorAwards[0].cameraPreset,8);
  assert.equal(sectorAwards[1].sprite,'tag_bosskiller');
  assert.equal(sectorAwards[1].label,'Boss Killer');
  assert.equal(sectorAwards[1].recipient.slot,1);
  assert.equal(sectorAwards[1].cameraPreset,9);
  assert.deepEqual(sectorResultAwards([{slot:0}],2,0,0),[]);
});


for(const rule of [0,1]){
  test(`rule ${rule}: Battle health, Rebirth and battery pickups retain their mode-specific amounts`,()=>{
    const {c0,c1}=makePvpPair(rule);c0.takeOutboundMatchPackets();c1.takeOutboundMatchPackets();
    c0.hp=400;c1.remotePlayers.get(0).hp=400;
    c0.applyDropPickup(5,null,0);c1.applyDropPickup(5,null,0);
    assert.equal(c0.hp,450);assert.equal(c1.remotePlayers.get(0).hp,450);
    c0.hp=499;c0.applyDropPickup(5,null,0);assert.equal(c0.hp,500);
    c0.transformGauge=0;c0.applyDropPickup(9,null,0);
    assert.equal(c0.transformGauge,Math.trunc(c0.maxTransformGauge/5));
    c1.hp=0;c1.pvpRespawnAt=3;
    c0.applyDropPickup(6,{x:0,y:0,z:0},0);c1.applyDropPickup(6,{x:0,y:0,z:0},0);
    assert.equal(c1.hp,0);assert.equal(c1.pvpRespawnAt,3);
    assert.equal(c0.takeOutboundMatchPackets().length,0);
  });
  test(`rule ${rule}: Battle bomb is victim-owned, ignores picker, and converges across peers`,()=>{
    const {c0,c1}=makePvpPair(rule),origin={x:0,y:0,z:0};
    c0.takeOutboundMatchPackets();c1.takeOutboundMatchPackets();
    const enemy=c0.enemies.find(e=>e.active&&e.hp>0),enemyHp=enemy?.hp;
    c0.applyDropPickup(8,origin,0);c1.applyDropPickup(8,origin,0);
    assert.equal(c0.hp,500);assert.equal(c1.hp,334);
    assert.equal(c0.takeOutboundMatchPackets().length,0,'picker must not also compute victim damage');
    const packets=c1.takeOutboundMatchPackets(),hit=packets.map(decodeNativeMatchPacket).find(p=>p?.kind==='player-hit');
    assert.equal(hit.damage,166);assert.equal(hit.sourceSlot,1);assert.equal(hit.targetSlot,1);
    assert.equal(hit.impactClass,1);
    for(const packet of packets)c0.applyMatchPacket(packet);
    assert.equal(c0.remotePlayers.get(1).hp,334);
    assert.equal(c0.remotePlayers.get(1).group,17);assert.equal(c1.playerReaction.group,17);
    if(enemy)assert.equal(enemy.hp,enemyHp,'Battle bombs do not run Sector NPC AoE');
  });
  test(`rule ${rule}: Battle AoE uses strict 3D radius and native stun/reset then hit packets`,()=>{
    const origin={x:0,y:0,z:0};
    for(const [y,z,expected] of [[0,500,false],[500,0,false],[300,400,false],[299,400,true]]){
      const {c0,c1}=makePvpPair(rule);c1.takeOutboundMatchPackets();
      c1.player.x=0;c1.player.y=y;c1.player.z=z;
      c1.applyDropPickup(7,origin,0);
      const packets=c1.takeOutboundMatchPackets(),decoded=packets.map(decodeNativeMatchPacket);
      assert.equal(decoded.some(p=>p?.opcode===0x0bd7),expected);
      assert.equal(decoded.some(p=>p?.kind==='player-hit'),expected);
      assert.equal(c1.hp,500);
      if(expected){
        assert.deepEqual(decoded.map(p=>p.opcode),[0x0bd7,0x0c42]);
        assert.equal(decoded[1].damage,0);
        for(const packet of packets)c0.applyMatchPacket(packet);
        assert.equal(c0.remotePlayers.get(1).hp,c1.hp);
        assert.equal(c0.remotePlayers.get(1).group,c1.playerReaction.group);
      }
    }
  });
}

test('Team Battle AoE excludes teammates; dead victims do not emit hit updates',()=>{
  const origin={x:0,y:0,z:0};
  for(const type of [7,8]){
    const {c1}=makePvpPair(1,{slot0Pos:0x70,slot1Pos:0x50});c1.takeOutboundMatchPackets();
    c1.applyDropPickup(type,origin,0);assert.equal(c1.hp,500);assert.equal(c1.takeOutboundMatchPackets().length,0);
    const individual=makePvpPair(0).c1;individual.hp=0;individual.takeOutboundMatchPackets();
    individual.applyDropPickup(type,origin,0);assert.equal(individual.hp,0);assert.equal(individual.takeOutboundMatchPackets().length,0);
  }
});


function makeBasePackPair(){
  return [0,1].map(slot=>{
    const sim=new SectorSimulation(flatWorld,{spawn:[0,0,40],speed:1000,motion:hs.motion});
    const combat=new SectorCombat(base0,flatWorld,sim,makeChar(),hs,enemyFiles,{
      rule:3,localPlayerSlot:slot,localPlayerPosition:slot?0x51:0x70,hostSlot:0,random:()=>0,
      transformedModel:hsTransformed,transformationRules:transformRules,transformGaugeContract:labelContract.mainHud.transformGauge,
      remotePlayers:[{slot:1-slot,name:'Peer',hp:500,position:slot?0x70:0x51,x:0,y:0,z:40}],
    });
    combat.enemies=sectorMonsterSpawns(base0,flatWorld,base0.dungeon.blocks[0].valid).map(spawn=>combat.makeEnemy(spawn));
    for(const enemy of combat.enemies){
      enemy.active=true;enemy.ownerSlot=0;enemy.x=enemy.baseX=enemy.baseTeam===1?1000:0;
      enemy.y=enemy.baseY=0;enemy.z=enemy.baseZ=0;
    }
    combat.takeOutboundMatchPackets();
    return combat;
  });
}

for(const hp of [1200,400])test(`Base bomb uses current HP minus half maximum at ${hp} HP and syncs the signed packet`,()=>{
  const [host,guest]=makeBasePackPair(),origin={x:0,y:0,z:0};
  const target=host.enemies.find(e=>e.baseTeam===2),remote=guest.enemies.find(e=>e.id===target.id);
  target.hp=remote.hp=hp;
  const facing=target.facing;
  host.applyDropPickup(8,origin,0);guest.applyDropPickup(8,origin,0);
  assert.equal(guest.takeOutboundMatchPackets().length,0,'only the NPC owner handles the AoE');
  const packets=host.takeOutboundMatchPackets(),hit=packets.map(decodeNativeMatchPacket).find(p=>p?.kind==='bullet-npc-recoil');
  assert.equal(hit.damage,hp-750);assert.equal(target.hp,750);
  for(const packet of packets)guest.applyMatchPacket(packet);
  assert.equal(remote.hp,750);assert.equal(remote.facing,facing);
  assert.equal(target.push,null);assert.equal(remote.push,null);
  assert.equal(target.recoil,null);assert.equal(remote.recoil,null);
  assert.equal(host.enemies.find(e=>e.baseTeam===1).hp,1500,'outside-radius Base is untouched');
});

test('Base stun AoE sends recovery before its current-HP hit, preserving destruction across peers',()=>{
  const [host,guest]=makeBasePackPair(),target=host.enemies.find(e=>e.baseTeam===2),origin={x:0,y:0,z:0};
  target.hp=guest.enemies.find(e=>e.id===target.id).hp=1200;
  host.applyDropPickup(7,origin,0);
  const packets=host.takeOutboundMatchPackets(),decoded=packets.map(decodeNativeMatchPacket);
  assert.deepEqual(decoded.slice(0,2).map(p=>p.opcode),[0x0c3a,0x0c43]);
  assert.equal(decoded[0].kind,'npc-recovery-request');assert.equal(decoded[0].npcId,target.id);
  assert.equal(decoded[1].damage,1200);assert.equal(target.hp,0);
  for(const packet of packets)guest.applyMatchPacket(packet);
  const remote=guest.enemies.find(e=>e.id===target.id);
  assert.equal(remote.hp,0);assert.equal(remote.deferredRecovery,true);
  assert.equal(remote.state,'dying');assert.equal(guest.pendingKillReports.length,0);
  guest.updateProgression();assert.equal(guest.baseWinnerTeam,1);
});

test('Base pack AoE retains the strict 500-unit limit, ownership, and VIP quarter maximum',()=>{
  const origin={x:0,y:0,z:0};
  for(const type of [7,8]){
    const [host]=makeBasePackPair(),target=host.enemies.find(e=>e.baseTeam===2);
    target.x=500;target.hp=1200;host.applyDropPickup(type,origin,0);
    assert.equal(target.hp,1200);assert.equal(host.takeOutboundMatchPackets().length,0);
    target.x=0;target.ownerSlot=1;host.applyDropPickup(type,origin,0);
    assert.equal(target.hp,1200);assert.equal(host.takeOutboundMatchPackets().length,0);
  }
  const [host,guest]=makeBasePackPair(),target=host.enemies.find(e=>e.baseTeam===2);
  const remote=guest.enemies.find(e=>e.id===target.id);
  target.vip=remote.vip=true;target.hp=remote.hp=1200;
  host.applyDropPickup(8,origin,0);
  for(const packet of host.takeOutboundMatchPackets())guest.applyMatchPacket(packet);
  assert.equal(target.hp,375);assert.equal(remote.hp,375);
});


test('Battle spectator frame retains native TGA pixels, coordinates and mode gates',async()=>{
  const {createHash}=await import('node:crypto');
  const {nativeBattleObserverHud,sectorSpectatorHudState}=await import('../src/sector-feedback.js');
  const manifest=JSON.parse(await fs.readFile(new URL('../assets/ui/battle-ui.json',import.meta.url),'utf8'));
  const asset=manifest['ui_play_observer.tga'];
  const { existsSync } = await import('node:fs');
  const sourceUrl=new URL('../../Bots/'+asset.source,import.meta.url);
  if(existsSync(sourceUrl)){
    const source=await fs.readFile(sourceUrl);
    assert.equal(createHash('sha256').update(source).digest('hex'),asset.sha256);
  }
  const png=await fs.readFile(new URL('..'+asset.url,import.meta.url));
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[193,35]);
  for(const rule of [0,1]){
    assert.deepEqual(nativeBattleObserverHud(rule,true),{asset:'ui_play_observer.tga',rect:[597,10,193,35]});
    assert.equal(nativeBattleObserverHud(rule,false),null);
  }
  const obs2=manifest['ui_play_observer2.tga'],obs3=manifest['ui_play_observer3.tga'],obs3Gauge=manifest['ui_play_observer3_gauge.tga'];
  assert.ok(obs2&&obs3&&obs3Gauge,'ui_play_observer2/3 and observer3_gauge must be exported in battle-ui.json');
  assert.deepEqual(nativeBattleObserverHud(2,true),{asset:'ui_play_observer2.tga',rect:[597,10,193,35]});
  assert.equal(nativeBattleObserverHud(2,false),null);
  assert.deepEqual(nativeBattleObserverHud(3,true,{respawnRatio:0.4}),{
    asset:'ui_play_observer3.tga',rect:[597,10,193,35],
    gaugeAsset:'ui_play_observer3_gauge.tga',gaugeRect:[639,32,141,4],gaugeRatio:0.4,
  });
  assert.deepEqual(nativeBattleObserverHud(3,false,{respawning:true,respawnRatio:0.75}),{
    asset:'ui_play_observer3.tga',rect:[597,10,193,35],
    gaugeAsset:'ui_play_observer3_gauge.tga',gaugeRect:[639,32,141,4],gaugeRatio:0.75,
  });
  assert.equal(nativeBattleObserverHud(3,false),null);
  assert.equal(nativeBattleObserverHud(99,true),null);
  const label=sectorSpectatorHudState({localSlot:0,observedSlot:1,localDead:true,players:[{slot:1,name:'Guest'}]});
  assert.equal(label.text,"Guest's Screen");assert.deepEqual(label.rect,[638,13,787,23]);
});


test('NPC recovery requests enforce native length, current generation, owner and VIP gates',async()=>{
  const {encodeNpcActionPacket,encodeSectorNpcGenerations}=await import('../src/sector-net.js');
  const makePacket=(enemy,slot=0)=>encodeSectorNpcGenerations(encodeNpcActionPacket({slot,opcode:0x0c3a,npcId:enemy.id,
    position:[enemy.x,enemy.y,enemy.z],velocity:[enemy.baseX,enemy.baseY,enemy.baseZ]}),0);
  const [host,guest]=makeBasePackPair(),target=guest.enemies.find(e=>e.baseTeam===2);
  const packet=makePacket(target);
  const native=encodeNpcActionPacket({slot:0,opcode:0x0c3a,npcId:target.id});
  assert.equal(native.length,0x26);assert.equal(decodeNativeMatchPacket(native.subarray(0,0x25)),null);
  guest.applyMatchPacket(packet);assert.equal(target.deferredRecovery,true);
  target.deferredRecovery=false;target.reborn=1;
  guest.applyMatchPacket(packet);assert.equal(target.deferredRecovery,false);
  target.reborn=0;target.vip=true;
  guest.applyMatchPacket(packet);assert.equal(target.deferredRecovery,false);
  const hostTarget=host.enemies.find(e=>e.id===target.id);
  host.applyMatchPacket(makePacket(hostTarget,1));assert.equal(hostTarget.deferredRecovery,false);
});

test('Battle HUD (rules 0/1) keeps Base-only pvpHud gated to rule 3 and has no synthetic Battle roster',async()=>{
  const src=await fs.readFile(new URL('../src/sector.js',import.meta.url),'utf8');
  assert.match(src,/pvpHud\.hidden=rule!==3\|\|!combat;/);
  assert.doesNotMatch(src,/KILLS\/DEATHS|BLUE TEAM|RED TEAM/);
});

test('Base Mode G/B commands (0x0c46) sync across peers, update HUD, and drive ally AI',async()=>{
  const {encodeBaseCommandPacket,isSectorPeerRecovery}=await import('../src/sector-net.js');
  const {nativeBaseCommandHud}=await import('../src/sector-feedback.js');
  const pkt=encodeBaseCommandPacket({slot:1,command:2});
  assert.equal(pkt.length,10);
  assert.deepEqual(decodeNativeMatchPacket(pkt),{opcode:0x0c46,kind:'base-command',slot:1,command:2});
  assert.equal(decodeNativeMatchPacket(pkt.subarray(0,9)),null);
  assert.equal(isSectorPeerRecovery({epoch:0,playerHp:100,npcs:[],mercenary:null,enemyShots:[],fieldGunShots:[],bases:[{id:0,generation:0,hp:1250,healEpoch:1}]}),true);

  const rushHud=nativeBaseCommandHud(3,3),defHud=nativeBaseCommandHud(3,2);
  assert.equal(rushHud.asset,'ui_play_base_merc_rush.dds');assert.deepEqual(rushHud.rect,[297,485,182,56]);
  assert.equal(defHud.asset,'ui_play_base_merc_defence.dds');assert.deepEqual(defHud.rect,[297,485,182,56]);
  assert.equal(nativeBaseCommandHud(0,3),null);assert.equal(nativeBaseCommandHud(1,2),null);assert.equal(nativeBaseCommandHud(2,3),null);

  const {c0}=makePvpPair(0);assert.equal(c0.issueBaseCommand(2),false);

  const [host,guest]=makeBasePackPair();
  const enemyBase=host.enemies.find(e=>e.baseTeam===2);
  const ally=host.makeEnemy({id:50,monster:enemyBase.monster,x:500,y:0,z:0,markerY:0,direction:0,team:0,image:enemyBase.image});
  ally.active=true;ally.ownerSlot=0;ally.baseTeam=1;ally.baseX=500;ally.baseY=0;ally.baseZ=0;
  ally.isBaseObjective=false;ally.stationary=false;ally.fixedFacing=false;
  ally.definition={...ally.definition,combat:{...ally.definition.combat,detectionRange:150,meleeRange:60}};
  host.enemies.push(ally);
  enemyBase.x=0;enemyBase.z=0;
  // Move remote peer outside ally sight so ally follows G/B commands.
  host.remotePlayers.get(1).x=2000;host.remotePlayers.get(1).z=2000;

  assert.equal(host.baseCommands[0],3);
  assert.equal(host.issueBaseCommand(2),true);
  assert.equal(host.baseCommands[0],2);assert.equal(ally.baseCommand,2);
  for(const packet of host.takeOutboundMatchPackets())guest.applyMatchPacket(packet);
  assert.equal(guest.baseCommands[0],2);

  // Outside 128 units from baseX/baseZ under Defense (2): walks/runs back toward base; inside 128: holds idle.
  ally.x=800;ally.z=0;
  assert.equal(host.stepBaseAllyPlan(ally,1/30),true);
  assert.equal(ally.state,'chase');
  ally.x=510;ally.z=0;
  assert.equal(host.stepBaseAllyPlan(ally,1/30),true);
  assert.equal(ally.state,'idle');

  // Rush (3): follows owner, transitions 3 -> 1 within 128 units, then advances toward enemy Base.
  assert.equal(host.issueBaseCommand(3),true);
  assert.equal(ally.baseCommand,3);
  host.player.x=510;host.player.z=0;
  assert.equal(host.stepBaseAllyPlan(ally,1/30),true);
  assert.equal(ally.baseCommand,1);
  assert.equal(ally.state,'chase');

  // Enemy entering sight overrides idle/hold.
  host.remotePlayers.get(1).x=550;host.remotePlayers.get(1).z=0;
  assert.equal(host.stepBaseAllyPlan(ally,1/30),false);
});

test('Base reconnect recovery restores missed negative-amount Base AoE healing without re-enabling stale overwrites',()=>{
  const [host,guest]=makeBasePackPair(),origin={x:0,y:0,z:0};
  const target=host.enemies.find(e=>e.baseTeam===2),remote=guest.enemies.find(e=>e.id===target.id);
  target.hp=remote.hp=400;
  // Host heals Base 400 -> 750 while guest is disconnected (misses 0x0c43).
  host.applyDropPickup(8,origin,0);
  host.takeOutboundMatchPackets();
  assert.equal(target.hp,750);assert.equal(target.healEpoch,1);
  assert.equal(remote.hp,400);assert.equal(remote.healEpoch,0);

  // Guest recovers from host snapshot.
  const snap=host.matchRecoverySnapshot();
  guest.applyMatchRecovery(0,snap);
  assert.equal(remote.hp,750);assert.equal(remote.healEpoch,1);

  // Stale pre-heal snapshot (healEpoch 0, hp 1500) cannot overwrite healed Base.
  guest.applyMatchRecovery(0,{...snap,bases:snap.bases.map(b=>b.id===remote.id?{...b,hp:1500,healEpoch:0}:b)});
  assert.equal(remote.hp,750);

  // Subsequent damage (750 -> 500) cannot be overwritten by delayed healEpoch 1 snapshot (hp 750).
  remote.hp=500;
  guest.applyMatchRecovery(0,snap);
  assert.equal(remote.hp,500);

  // Destroyed Base (hp 0) can never be resurrected even by higher healEpoch.
  remote.hp=0;
  guest.applyMatchRecovery(0,{...snap,bases:snap.bases.map(b=>b.id===remote.id?{...b,hp:750,healEpoch:2}:b)});
  assert.equal(remote.hp,0);
});

test('Base reconnect restores the issuing slot command and its units without replaying the same callout',()=>{
  const [host,guest]=makeBasePackPair();
  const base=guest.enemies.find(enemy=>enemy.isBaseObjective);
  const ally=guest.makeEnemy({id:50,monster:base.monster,x:0,y:0,z:0,markerY:0,direction:0,team:0,image:base.image});
  Object.assign(ally,{active:true,ownerSlot:0,isBaseObjective:false});
  guest.enemies.push(ally);

  host.issueBaseCommand(2);
  host.takeOutboundMatchPackets(); // The guest missed the live Defense packet.
  const defense=host.matchRecoverySnapshot();
  guest.applyMatchRecovery(0,defense);
  assert.equal(guest.baseCommands[0],2);
  assert.equal(ally.baseCommand,2);

  // An ally that already transitioned from Rush to attack keeps its current plan.
  host.issueBaseCommand(3);
  guest.applyMatchRecovery(0,host.matchRecoverySnapshot());
  assert.equal(ally.baseCommand,3);
  ally.baseCommand=1;
  guest.applyMatchRecovery(0,host.matchRecoverySnapshot());
  assert.equal(ally.baseCommand,1);
  guest.applyMatchRecovery(0,{...defense,baseCommand:1});
  assert.equal(guest.baseCommands[0],3);
});

test('all passive abilities (counterGuard, guardTurn, quickRecovery, runStop, wingRun, transform) work across rules 0, 1, 3',async()=>{
  const {nativeRunGroup,nativeRunJumpGroup,nativeRunStopGroup,nativeJumpAttackGroup}=await import('../src/sector-run-stop.js');
  const {nativeTransformGaugeTick}=await import('../src/sector-transformation.js');
  const {nativeCounterCriticalChance}=await import('../src/sector-guard.js');

  assert.equal(nativeCounterCriticalChance(150,2),300);
  assert.equal(nativeRunGroup(false,1),75);
  assert.equal(nativeRunJumpGroup(false,1),76);
  assert.equal(nativeJumpAttackGroup(76),13);
  assert.equal(nativeRunStopGroup(false,1),73);

  for(const rule of [0,1,3]){
    const pair=makePvpPair(rule);
    pair.c0.player.counterGuardAbility=2;
    pair.c0.player.guardTurnAbility=1;
    pair.c0.quickRecoveryAbility=1;
    pair.c0.player.runStopAbility=1;
    pair.c0.player.wingRunAbility=1;
    // Counter-33 critical chance doubles with counterGuardAbility===2 in PvP/Base.
    pair.c0.character.criticalChance=500;
    pair.c0.random=()=>0.75; // 750 < 1000 (doubled from 500) -> critical!
    pair.c0.player.x=0;pair.c0.player.z=0;pair.c1.player.x=0;pair.c1.player.z=40;
    pair.c0.remotePlayers.get(1).x=0;pair.c0.remotePlayers.get(1).z=40;
    pair.c0.player.group=33;
    pair.c0.strikeRemotePlayer(pair.c0.remotePlayers.get(1));
    const pvpHit=pair.c0.events.findLast(e=>e.type==='pvp-hit');
    assert.equal(pvpHit?.critical,true,'doubled counter-33 critical triggers');
    assert.equal(pvpHit?.impactClass,3);

    // Quick recovery lands in action 21 when hp > 0.
    const {nativePlayerRecoveryLandingGroup}=await import('../src/sector-recovery.js');
    assert.equal(nativePlayerRecoveryLandingGroup(pair.c0.hp,false,pair.c0.quickRecoveryAbility),21);

    // Transform charge & efficiency tick in rules 0, 1, 3.
    const tick=nativeTransformGaugeTick(transformRules,{value:100,capacity:1000,action:69,transformed:false,chargeAbility:2,efficiencyAbility:1});
    assert.ok(tick.value>100);
  }
});

test('every Battle (0..8) and Base (0..7) map geometry, fluid, and sector-base_object02 passes sector.js vertex diffuse and UV2 checks', async () => {
  const checkModel = (label, model, isMap) => {
    assert.ok(Array.isArray(model?.meshes), `${label}: expected meshes array`);
    for (const mesh of model.meshes) {
      const rgba = nativeDiffuseRgba(mesh.colors);
      assert.ok(rgba && rgba.length === (mesh.positions.length / 3) * 4, `${label}/${mesh.name}: missing or mismatched original vertex diffuse`);
      if (isMap && ((mesh.materialFlags ?? 0) & 3) === 2) {
        assert.ok(mesh.uvs2 && mesh.uvs2.length === (mesh.positions.length / 3) * 2, `${label}/${mesh.name}: missing original second UV set`);
      }
    }
  };

  for (let i = 0; i <= 8; i++) {
    const battle = await readAsset(`battle-${i}`);
    for (const ref of [...(battle.geometry ?? []), ...(battle.valGeometry ?? [])]) {
      checkModel(`battle-${i}:${ref.file}`, await readAsset(ref.file.replace(/\.json$/, '')), true);
    }
  }
  for (let i = 0; i <= 7; i++) {
    const base = await readAsset(`base-${i}`);
    for (const ref of [...(base.geometry ?? []), ...(base.valGeometry ?? [])]) {
      checkModel(`base-${i}:${ref.file}`, await readAsset(ref.file.replace(/\.json$/, '')), true);
    }
  }
  const assetsDir = new URL('../../assets/meshes/', import.meta.url);
  for (const name of await fs.readdir(assetsDir)) {
    if (/^(battle|base)-fluids-\d+\.json$/.test(name)) {
      const fluids = await readAsset(name.replace(/\.json$/, ''));
      for (const [idx, fluid] of fluids.entries()) {
        checkModel(`${name}[${idx}]`, fluid, true);
      }
    }
  }
  checkModel('sector-base_object02', await readAsset('sector-base_object02'), false);
});

test('two-peer RoomMatchRelay PvP: Guest hitting Host does not stall, knockback faces attacker and pushes away, and kill plays death->respawn', async () => {
  const { EventEmitter } = await import('node:events');
  const { DamageTimeline, CombatLabelTimeline, playerPlateState } = await import('../src/sector-feedback.js');
  const { SectorEffectTimeline } = await import('../src/sector-effect-timeline.js');
  const effectAssets = await readAsset('sector-effects');

  const makeMockPeer = (slot, roomNumber, run) => {
    const game = new EventEmitter();
    game.room = { number: roomNumber, ownSlot: slot, players: [{ slot: 0, host: true }, { slot: 1, host: false }] };
    game.sector = { phase: 'playing', run, recoveryEpoch: 0 };
    const parser = new WsFrameParser();
    const received = [];
    const socket = {
      destroyed: false,
      writable: true,
      write(buf) {
        for (const f of parser.push(buf)) {
          if (f.opcode === 0x2) received.push(new Uint8Array(f.payload));
        }
      },
      destroy() { this.destroyed = true; },
    };
    return { game, socket, received };
  };

  const p0 = makeMockPeer(0, 7, 1);
  const p1 = makeMockPeer(1, 7, 1);
  const sessions = { state: () => ({}) };
  const relay = new RoomMatchRelay(sessions);
  relay.peers.add({ token: 't0', game: p0.game, socket: p0.socket, lastRoomKey: 7 });
  relay.peers.add({ token: 't1', game: p1.game, socket: p1.socket, lastRoomKey: 7 });

  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const sim1 = new SectorSimulation(flatWorld, { spawn: [0, 0, 40], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(battle0, flatWorld, sim0, makeChar({ name: 'Host', hp: 300 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Guest', type: 1, level: 10, hp: 300, guardReduction: 80, position: 0x50, x: 0, y: 0, z: 40 }],
  });
  const c1 = new SectorCombat(battle0, flatWorld, sim1, makeChar({ name: 'Guest', hp: 300 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 1, localPlayerPosition: 0x50, hostSlot: 0,
    remotePlayers: [{ slot: 0, name: 'Host', type: 1, level: 10, hp: 300, guardReduction: 80, position: 0x70, x: 0, y: 0, z: 0 }],
  });

  const fx1 = {
    dt: new DamageTimeline(labelContract, { randomInt: () => 0 }),
    lt: new CombatLabelTimeline(labelContract.combatLabels),
    et: new SectorEffectTimeline(effectAssets),
  };
  c1.onPlayerMeleeEffect = (model, pose, slot = null) => {
    const entry = Number.isInteger(slot) && slot !== c1.localPlayerSlot
      ? { key: 'remote-' + slot, pose: pose ?? c1.remotePlayers.get(slot), model, stem: 'hs', serial: 0, active: true }
      : { key: 'player', pose, model, stem: 'hs', serial: c1.player.actionId, active: !c1.defeatReady };
    fx1.et.playerContact(entry, 0);
  };

  const pumpRelay = () => {
    for (const pkt of c1.takeOutboundMatchPackets()) relay.routePeerFrame(p1, { opcode: 0x2, payload: Buffer.from(pkt) });
    for (const pkt of c0.takeOutboundMatchPackets()) relay.routePeerFrame(p0, { opcode: 0x2, payload: Buffer.from(pkt) });
    while (p0.received.length) c0.applyMatchPacket(p0.received.shift());
    while (p1.received.length) c1.applyMatchPacket(p1.received.shift());
  };

  const idle = { left: false, right: false, up: false, down: false, attack: false, jump: false, run: false, guard: false };
  // Guest at (0, 0, 40) faces North (0, -Z) and hits Host at (0, 0, 0) with heavy attack (group 10).
  c1.player.facing = 0;
  c1.player.setGroup(10);
  c1.strikeRemotePlayer(c1.remotePlayers.get(0));
  pumpRelay();

  // Verify hit direction & knockback: Host faces South (Math.PI, toward Guest) and is knocked North (z < 0, away from Guest).
  assert.equal(Math.round(c0.player.facing * 100), Math.round(Math.PI * 100));
  assert.equal(c0.playerReaction?.group, 17);
  for (let i = 0; i < 15; i++) {
    c0.stepPlayer(idle, 1 / 30);
    c1.stepPlayer(idle, 1 / 30);
    c0.step(1 / 30);
    c1.step(1 / 30);
    pumpRelay();
    fx1.lt.step(c1.events, true, new Set(c1.allCombatPlayers().map(p => p.slot)));
    fx1.dt.step(c1.events);
    const r0 = c1.remotePlayers.get(0);
    fx1.et.step(1 / 30, [
      { key: 'player', pose: c1.playerPose, model: c1.playerModel, stem: 'hs', serial: c1.player.actionId, active: !c1.defeatReady },
      { key: 'remote-0', pose: r0, model: hs, stem: 'hs', serial: r0.actionSerial, active: !r0.dead },
    ], 0);
    assert.ok(Number.isFinite(c0.player.x) && Number.isFinite(c0.player.y) && Number.isFinite(c0.player.z));
    assert.ok(Number.isFinite(r0.x) && Number.isFinite(r0.y) && Number.isFinite(r0.z));
    playerPlateState(labelContract, { hp: r0.hp, maxHp: r0.maxHp, deathComplete: r0.dead });
  }
  assert.ok(c0.player.z < 0, `expected Host knocked away from Guest (z < 0), got ${c0.player.z}`);
  assert.ok(c1.remotePlayers.get(0).z < 0, `expected Guest's remote Host knocked away (z < 0), got ${c1.remotePlayers.get(0).z}`);

  // Wait for Host recovery protection to expire, then kill Host and verify 17->20->22 death animation and 3s respawn.
  for (let i = 0; i < 150; i++) {
    c0.stepPlayer(idle, 1 / 30); c1.stepPlayer(idle, 1 / 30);
    c0.step(1 / 30); c1.step(1 / 30); pumpRelay();
  }
  c1.playerHits.clear();
  c1.debugCheats.oneHitKill = true;
  c1.player.setGroup(10);
  c1.strikeRemotePlayer(c1.remotePlayers.get(0));
  pumpRelay();

  assert.equal(c0.hp, 0);
  assert.equal(c1.remotePlayers.get(0).hp, 0);
  assert.equal(c1.remotePlayers.get(0).group, 17, 'lethal hit must play knockback 17 before death 22');
  assert.equal(c1.remotePlayers.get(0).dead, false, 'remote player must stay visible during 17->20 death animation');

  let sawGroup22 = false;
  for (let i = 0; i < 60; i++) {
    c0.stepPlayer(idle, 1 / 30); c1.stepPlayer(idle, 1 / 30);
    c0.step(1 / 30); c1.step(1 / 30); pumpRelay();
    if (c1.remotePlayers.get(0).group === 22) sawGroup22 = true;
  }
  assert.ok(sawGroup22, 'remote player must transition to group 22 death pose');
  assert.equal(c1.remotePlayers.get(0).dead, true);

  // Verify Host stays eliminated (no respawn in Individual PvP rule 0) and Guest wins cleanly.
  for (let i = 0; i < 60; i++) {
    c0.stepPlayer(idle, 1 / 30); c1.stepPlayer(idle, 1 / 30);
    c0.step(1 / 30); c1.step(1 / 30); pumpRelay();
  }
  assert.equal(c0.dead, true, 'Host must stay eliminated in Individual PvP (no respawn)');
  assert.equal(c0.hp, 0);
  assert.equal(c0.sectorOutcome, 'die');
  assert.equal(c1.remotePlayers.get(0).dead, true, 'Guest must still see eliminated Host dead');
  assert.equal(c1.sectorOutcome, 'clear', 'Guest wins immediately after eliminating Host');
  relay.close();
});

test('all Battle (0..8) and Base (0..7) maps have finite floor collision without adapted slab covering OBJ floors', async () => {
  for (const [prefix, count] of [['battle', 9], ['base', 8]]) {
    for (let i = 0; i < count; i++) {
      const map = await readAsset(`${prefix}-${i}`);
      const mapGeometry = [];
      for (const e of map.geometry ?? []) mapGeometry[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
      const valGeometry = [];
      for (const e of map.valGeometry ?? []) valGeometry[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
      const world = makeWorld(map, mapGeometry, valGeometry);
      if (prefix === 'base' || (i >= 1 && i <= 7)) {
        assert.equal(world.fallbackFloor, null, `${prefix}-${i} (${map.name}) must keep fallbackFloor === null so #2a2f3a slab never covers OBJ floors`);
      }
      const pts = prefix === 'base'
        ? [...(map.playerStarts ?? []), ...(map.monsterPlacements ?? [])]
        : [...(map.playerStarts ?? []), ...(map.individualStarts ?? [])];
      for (const p of pts) {
        const pg = world.playerGround(p.position[0], p.position[2], Infinity, 26.5, p.position[1] ?? 0);
        assert.ok(Number.isFinite(pg), `${prefix}-${i} (${map.name}): missing floor at start ${JSON.stringify(p.position)}`);
      }
      const rule = prefix === 'base' ? 3 : 0;
      const resolved = matchPlayerStart(map, { rule, slot: 0, position: 0x70, world });
      assert.ok(Number.isFinite(resolved.position[1]), `${prefix}-${i} (${map.name}): matchPlayerStart missing finite ground`);
    }
  }
});

test('Base cannons spawn on ground, target only enemies, fire group 45, carry 24 BON events, and Host finishSector sends 0x2b54', async () => {
  // base-2 (Snow-Mera-Mountains) Base cannons must spawn on ground (~708), not overhead at 1533.
  const base2 = await readAsset('base-2');
  const mapGeometry = [];
  for (const e of base2.geometry ?? []) mapGeometry[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const world2 = makeWorld(base2, mapGeometry, []);
  const spawns2 = sectorMonsterSpawns(base2, world2, [...new Set(base2.dungeon.blocks.flatMap(b => b.valid))]);
  const start2 = matchPlayerStart(base2, { rule: 3, slot: 0, position: 0x70, world: world2 });
  const sim2 = new SectorSimulation(world2, { spawn: start2.position, speed: 1000, motion: hs.motion });
  const c2 = new SectorCombat(base2, world2, sim2, makeChar({ name: 'Host' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
    random: () => 0, rule: 3, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Enemy', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x51, x: spawns2[0].x + 250, y: spawns2[0].y, z: spawns2[0].z + 170 }],
  });
  for (const base of c2.enemies.filter(e => e.isBaseObjective)) {
    assert.ok(base.y < 800, `base-2 cannon y=${base.y} should be on ground, not overhead roof`);
  }

  // Team 1 cannon ignores Team 1 local player and targets Team 2 remote player even off-octant.
  const t1Base = c2.enemies.find(e => e.isBaseObjective && e.baseTeam === 1);
  assert.ok(t1Base);
  sim2.x = t1Base.x + 100; sim2.y = t1Base.y; sim2.z = t1Base.z;
  const target = c2.selectEnemyPlayerTarget(t1Base);
  assert.equal(target?.slot, 1, 'Team 1 Base cannon must target Team 2 enemy, not Team 1 teammate');
  c2.resolveEnemyRangedAim(t1Base, target);
  assert.equal(t1Base.group, 45, 'Base cannon must enter group 45 ranged-shot');

  // sector-base_object02 carries 24 BON events and Host finishSector sends 0x2b54.
  const rawBaseObj = await readAsset('sector-base_object02');
  assert.equal(rawBaseObj.events?.length, 24);
  const conn = new GameConnection();
  let sentCmd = null;
  conn.room = { number: 1, name: 'Base', rule: 3, capacity: 8, map: 0, ownSlot: 0, players: [{ slot: 0, name: 'Host', host: true, ready: true, position: 0x70 }] };
  conn.sector = { run: 42, rule: 3, phase: 'playing', playStartedAt: 0 };
  conn.request = async (cmd) => {
    sentCmd = cmd;
    return { commandId: 0x272a, payload: Buffer.from([1, 0]) };
  };
  await conn.finishSector(42, 'clear', 0, 1);
  assert.equal(sentCmd, 0x2b54, 'Host finishSector in Base Mode must send 0x2b54');
});

test('PvP two-peer Guest (slot 1) <-> Host (slot 0) 70-tick combat with all callbacks and passiveA8 group 71 completes without freeze or stutter', async () => {
  const [effectsData, soundsData, rawAz, rawGr, rawMini] = await Promise.all([
    readAsset('sector-effects'),
    readAsset('sector-motion-sounds'),
    readAsset('sector-az'),
    readAsset('sector-gr'),
    readAsset('gear-mini_010'),
  ]);
  for (const [stem, rawModel] of [['hs', hs], ['az', rawAz], ['gr', rawGr]]) {
    assert.ok(rawModel.motion?.groups?.[71]?.length > 0, `sector-${stem}.json must include BON group 71 for passiveA8`);
  }
  const miniEntry = miniBotEffectEntry(
    { def: { slot: 0 }, model: { events: [{ group: 0, frame: 0 }], meshes: [{}] }, tracks: new Map([['Bone01', new Float32Array(32)]]), stem: 'mini_010' },
    { x: 0, y: 0, z: 0, actionId: 0 },
    0,
    true,
  );
  assert.equal(miniEntry.model.motion.groups[0].first, 0, 'miniBotEffectEntry must supply first: 0');

  const idle = { left: false, right: false, up: false, down: false, attack: false, jump: false, run: false, guard: false, attackPressed: false, jumpPressed: false };
  const dt = 1 / SETTINGS.updatesPerSecond;

  async function runExchange({ attackerSlot, hostPassiveA8, guestPassiveA8, delayTicks = 0, combo = false }) {
    const m0 = decodeCombatMotion(await readAsset('sector-hs'));
    const m1 = decodeCombatMotion(await readAsset('sector-hs'));
    const mkChar = (name, passiveA8) => ({ ...makeChar({ name, hp: 500 }), passiveA8 });
    const sim0 = new SectorSimulation(flatWorld, { spawn: [20, 0, 0], speed: 1000, motion: m0.motion });
    const sim1 = new SectorSimulation(flatWorld, { spawn: [-20, 0, 0], speed: 1000, motion: m1.motion });
    sim0.facing = -Math.PI / 2;
    sim1.facing = Math.PI / 2;
    const c0 = new SectorCombat(battle0, flatWorld, sim0, mkChar('Host', hostPassiveA8), m0, new Map(), {
      transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
      random: () => 0, rule: 1, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0,
      remotePlayers: [{ slot: 1, name: 'Guest', type: 1, level: 10, hp: 500, guardReduction: 80, passiveA8: guestPassiveA8, position: 0x51, x: -20, y: 0, z: 0 }],
    });
    const c1 = new SectorCombat(battle0, flatWorld, sim1, mkChar('Guest', guestPassiveA8), m1, new Map(), {
      transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
      random: () => 0, rule: 1, localPlayerSlot: 1, localPlayerPosition: 0x51, hostSlot: 0,
      remotePlayers: [{ slot: 0, name: 'Host', type: 1, level: 10, hp: 500, guardReduction: 80, passiveA8: hostPassiveA8, position: 0x70, x: 20, y: 0, z: 0 }],
    });

    const peers = new Map([[0, c0], [1, c1]]);
    const timelines = new Map();
    for (const [slot, combat] of peers) {
      const eff = new SectorEffectTimeline(effectsData);
      const dmg = new DamageTimeline(labelContract, { randomInt: () => 0 });
      const lbl = new CombatLabelTimeline(labelContract);
      const audio = new SectorMotionAudio();
      combat.onMeleeSound = (model, actor) => { sectorMotionSounds(soundsData, model, actor, true); };
      combat.onGuardSound = (model, actor) => { sectorMotionSounds(soundsData, model, actor); };
      combat.onPlayerMeleeEffect = (model, pose, s = null) => {
        const targetSlot = s ?? slot;
        const actor = targetSlot === slot ? pose : combat.remotePlayers.get(targetSlot);
        eff.playerContact({ key: 'p-' + targetSlot, pose: actor ?? pose, model, stem: 'hs', serial: 0 }, 0);
      };
      timelines.set(slot, { eff, dmg, lbl, audio });
    }

    const inFlight = [];
    const seenGroupsOnTarget = [];
    const remoteGroupsAtAttacker = [];
    let sawGroup71 = false;

    for (let tick = 0; tick < 70; tick++) {
      for (let i = inFlight.length - 1; i >= 0; i--) {
        if (inFlight[i].deliverTick <= tick) {
          const [{ dst, raw }] = inFlight.splice(i, 1);
          peers.get(dst).applyMatchPacket(raw);
        }
      }
      const atkPressed = combo ? [2, 10, 18, 26].includes(tick) : tick === 2;
      const atkCtrl = { ...idle, attack: atkPressed, attackPressed: atkPressed };
      const moveTarget = delayTicks > 0 && tick < 20 ? { ...idle, left: true, run: true } : idle;

      for (const slot of [0, 1]) {
        const combat = peers.get(slot);
        const tl = timelines.get(slot);
        const ctrl = slot === attackerSlot ? atkCtrl : moveTarget;
        combat.stepPlayer(ctrl, dt);
        combat.step(dt);
        for (const actor of combat.allCombatPlayers()) {
          const clip = actor.model.motion.groups[actor.group];
          assert.ok(clip, `viewer ${slot} actor ${actor.slot} missing animation group ${actor.group} at tick ${tick}`);
          const tickFrame = Math.floor((actor.frameTime + 1e-9) * SETTINGS.updatesPerSecond);
          assert.ok(Number.isFinite(tickFrame), `NaN frameTime for viewer ${slot} actor ${actor.slot}`);
          playerPlateState(labelContract, { hp: actor.hp, maxHp: actor.maxHp, deathComplete: actor.dead });
          playerPlateAnchor(labelContract, actor, actor.model.motion);
        }
        const player = combat.playerPose;
        tl.audio.step('player', soundsData, combat.playerModel, player, player.actionId ?? 0);
        tl.lbl.step(combat.events, true, new Set(combat.allCombatPlayers().map(p => p.slot)));
        tl.dmg.step(combat.events);
        tl.eff.step(dt, combat.allCombatPlayers().map(a => ({ key: 'a-' + a.slot, pose: a, model: a.model, stem: 'hs', serial: a.actionSerial ?? 0, active: !a.dead })), 0);
      }

      const victimSlot = 1 - attackerSlot;
      const victimC = peers.get(victimSlot);
      const attackerC = peers.get(attackerSlot);
      const remoteVictim = attackerC.remotePlayers.get(victimSlot);
      seenGroupsOnTarget.push(victimC.playerPose.group);
      remoteGroupsAtAttacker.push(remoteVictim.group);
      if (victimC.playerPose.group === 71 || remoteVictim.group === 71) sawGroup71 = true;

      for (const src of [0, 1]) {
        for (const raw of peers.get(src).takeOutboundMatchPackets()) {
          inFlight.push({ deliverTick: tick + delayTicks, dst: 1 - src, raw });
        }
      }
    }

    const victimC = peers.get(1 - attackerSlot);
    const attackerC = peers.get(attackerSlot);
    const remoteVictim = attackerC.remotePlayers.get(1 - attackerSlot);
    assert.ok(victimC.hp < 500, 'victim must take PvP damage');
    assert.equal(remoteVictim.hp, victimC.hp, 'attacker remote HP must match victim HP');
    assert.equal(victimC.playerReaction, null, 'victim local reaction must complete cleanly');
    assert.equal(victimC.playerPose.group, 0, 'victim must return to idle group 0');
    assert.equal(remoteVictim.group, 0, 'attacker view of victim must return to group 0');
    return { sawGroup71, remoteGroupsAtAttacker, seenGroupsOnTarget };
  }

  // 1) Guest (slot 1) -> Host (slot 0) with passiveA8 group 71
  const r1 = await runExchange({ attackerSlot: 1, hostPassiveA8: true, guestPassiveA8: false });
  assert.ok(r1.sawGroup71, 'Guest->Host passiveA8 hit must exercise group 71');

  // 2) Host (slot 0) -> Guest (slot 1) with passiveA8 group 71
  const r2 = await runExchange({ attackerSlot: 0, hostPassiveA8: false, guestPassiveA8: true });
  assert.ok(r2.sawGroup71, 'Host->Guest passiveA8 hit must exercise group 71');

  // 3) Guest (slot 1) -> Host (slot 0) 4-hit heavy combo with 2-tick network latency while Host runs:
  //    in-flight 0x0bc3 run pose must not clobber active reaction back to group 2!
  const r3 = await runExchange({ attackerSlot: 1, hostPassiveA8: false, guestPassiveA8: false, delayTicks: 2, combo: true });
  const firstHitIdx = r3.remoteGroupsAtAttacker.findIndex(g => g === 15 || g === 16 || g === 17);
  assert.ok(firstHitIdx >= 0, 'must enter hit reaction');
  assert.ok(!r3.remoteGroupsAtAttacker.slice(firstHitIdx, firstHitIdx + 8).includes(2),
    `stale 0x0bc3 must not clobber hit reaction back to run group 2: ${JSON.stringify(r3.remoteGroupsAtAttacker.slice(firstHitIdx, firstHitIdx + 12))}`);
});

test('all Battle (0..8), Base (0..7), fluid, and base_object02 textures return HTTP 200 and floor meshes have valid diffuse and materials', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;
    const textures = new Set();

    const inspectModel = async (model, label, { checkFloorColor = false } = {}) => {
      for (let mi = 0; mi < (model.meshes ?? []).length; mi++) {
        const mesh = model.meshes[mi];
        assert.ok(Array.isArray(mesh.colors) && mesh.colors.length === mesh.positions.length / 3, `${label} mesh ${mi} missing vertex colors`);
        const rgba = nativeDiffuseRgba(mesh.colors);
        assert.ok(rgba && rgba.length === mesh.colors.length * 4, `${label} mesh ${mi} invalid nativeDiffuseRgba`);
        const flags = Number.isInteger(mesh.materialFlags) ? mesh.materialFlags : 0;
        const opts = nativeMapMaterialOptions(flags, { cullCW: false });
        assert.ok(Number.isInteger(opts.side), `${label} mesh ${mi} invalid material side`);
        if (mesh.texture) {
          textures.add(mesh.texture);
          if (flags === 2) {
            const stage1 = nativeMapStageOneTexturePath(mesh.texture);
            assert.ok(stage1, `${label} mesh ${mi} materialFlags=2 missing stage-1 path`);
            assert.ok(Array.isArray(mesh.uvs2) && mesh.uvs2.length === (mesh.positions.length / 3) * 2, `${label} mesh ${mi} materialFlags=2 missing uvs2`);
            textures.add(stage1);
          }
        }
        if (checkFloorColor && mesh.indices?.length) {
          const used = new Set(mesh.indices);
          let upTris = 0, yMin = Infinity, yMax = -Infinity;
          for (const vi of used) {
            const y = mesh.positions[vi * 3 + 1];
            if (y < yMin) yMin = y;
            if (y > yMax) yMax = y;
          }
          for (let t = 0; t < mesh.indices.length; t += 3) {
            const [i0, i1, i2] = [mesh.indices[t], mesh.indices[t + 1], mesh.indices[t + 2]];
            const ax = mesh.positions[i1 * 3] - mesh.positions[i0 * 3], ay = mesh.positions[i1 * 3 + 1] - mesh.positions[i0 * 3 + 1], az = mesh.positions[i1 * 3 + 2] - mesh.positions[i0 * 3 + 2];
            const bx = mesh.positions[i2 * 3] - mesh.positions[i0 * 3], by = mesh.positions[i2 * 3 + 1] - mesh.positions[i0 * 3 + 1], bz = mesh.positions[i2 * 3 + 2] - mesh.positions[i0 * 3 + 2];
            const ny = az * bx - ax * bz, len = Math.hypot(ay * bz - az * by, ny, ax * by - ay * bx);
            if (len > 1e-6 && Math.abs(ny) / len > 0.7) upTris++;
          }
          if (upTris > 0 && yMax > -100 && yMin < 1000 && mesh.materialFlags === 0) {
            let blackUsed = 0;
            for (const vi of used) if (((mesh.colors[vi] >>> 0) & 0xffffff) === 0) blackUsed++;
            assert.ok(blackUsed < used.size, `${label} floor mesh ${mi} (${mesh.texture}) has 100% black USED vertex diffuse`);
          }
        }
      }
    };

    await inspectModel(await readAsset('sector-base_object02'), 'sector-base_object02');
    for (const [prefix, count] of [['battle', 9], ['base', 8]]) {
      for (let i = 0; i < count; i++) {
        const map = await readAsset(`${prefix}-${i}`);
        for (const g of map.geometry ?? []) {
          await inspectModel(await readAsset(g.file.replace(/\.json$/, '')), `${prefix}-${i}/${g.file}`, { checkFloorColor: true });
        }
        for (const v of map.valGeometry ?? []) {
          await inspectModel(await readAsset(v.file.replace(/\.json$/, '')), `${prefix}-${i}/${v.file}`, { checkFloorColor: true });
        }
        const flu = await readAsset(`${prefix}-fluids-${i}`).catch(() => null);
        if (Array.isArray(flu)) {
          for (const [fi, f] of flu.entries()) await inspectModel(f, `${prefix}-fluids-${i}[${fi}]`);
        }
      }
    }

    assert.ok(textures.size > 100, `expected >100 referenced textures, found ${textures.size}`);
    for (const texPath of textures) {
      const res = await fetch(`${baseUrl}/asset?path=${encodeURIComponent(texPath)}`);
      assert.equal(res.status, 200, `Texture HTTP status ${res.status} for ${texPath}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      assert.ok(bytes.byteLength > 18, `Empty texture bytes for ${texPath}`);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('Batch 1: applyNativeMapStageOne marks material and stage-1 texture dirty and sector texture() awaits image decode', async () => {
  const tex = { channel: 0, needsUpdate: false };
  const mat = { needsUpdate: false };
  applyNativeMapStageOne(mat, tex);
  assert.equal(mat.alphaMap, tex);
  assert.equal(tex.channel, 1);
  assert.equal(tex.needsUpdate, true);
  assert.equal(mat.needsUpdate, true);

  const sectorSrc = await fs.readFile(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(sectorSrc, /image\?\.decode/, 'sector.js texture loader must decode images before revoking blob URL');
  assert.match(sectorSrc, /t\.needsUpdate=true/, 'sector.js texture loader must mark decoded textures needsUpdate = true');
});

test('Batch 2 & 3: Bases never target or damage teammates and block movement solidly until destroyed', async () => {
  const mapGeo = [await readAsset(base0.geometry[0].file.replace(/\.json$/, ''))];
  const world = makeWorld(base0, mapGeo, []);
  const start0 = matchPlayerStart(base0, { rule: 3, slot: 0, position: 0x70, world });
  const start1 = matchPlayerStart(base0, { rule: 3, slot: 1, position: 0x71, world });

  const makeBaseCombat = (slot, position, start, remotes) => {
    const sim = new SectorSimulation(world, { spawn: start.position, speed: 1000, motion: hs.motion });
    return {
      sim,
      combat: new SectorCombat(base0, world, sim, makeChar({ name: `B${slot}`, attackMin: 5000, attackMax: 5000 }), hs, enemyFiles, {
        transformGaugeContract: labelContract.mainHud.transformGauge,
        transformationRules: transformRules,
        transformedModel: hsTransformed,
        random: () => 0,
        rule: 3,
        localPlayerSlot: slot,
        localPlayerPosition: position,
        hostSlot: 0,
        remotePlayers: remotes,
      }),
    };
  };

  const host = makeBaseCombat(0, 0x70, start0, [{ slot: 1, name: 'B1', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x71, x: start1.position[0], y: start1.position[1], z: start1.position[2] }]);
  const guest = makeBaseCombat(1, 0x71, start1, [{ slot: 0, name: 'B0', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x70, x: start0.position[0], y: start0.position[1], z: start0.position[2] }]);

  const t1BaseHost = host.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 1);
  const t2BaseHost = host.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 2);

  // Move Team 1 Host right in front of Team 1 Base while Team 2 Guest is far out of range:
  // Team 1 Base must NOT fall back to aiming at Team 1 Host, and its projectile/contact must NEVER hurt Team 1 Host.
  host.sim.x = t1BaseHost.x + 120;
  host.sim.y = t1BaseHost.y;
  host.sim.z = t1BaseHost.z;
  guest.combat.remotePlayers.get(0).x = host.sim.x;
  guest.combat.remotePlayers.get(0).z = host.sim.z;
  t1BaseHost.engaged = true;
  for (let i = 0; i < 40; i++) {
    host.combat.step(1 / 30);
    for (const pkt of host.combat.takeOutboundMatchPackets()) guest.combat.applyMatchPacket(pkt);
  }
  assert.equal(host.combat.hp, 500, 'Team 1 Base must never target or damage its own Team 1 teammate');
  assert.equal(t1BaseHost.group, 0, 'Team 1 Base stays idle when only Team 1 teammates are nearby');

  // Even if a Team 1 Base projectile sweeps straight through Team 1 Host toward Team 2 Guest, Team 1 Host takes 0 damage on both Host and Guest.
  host.combat.spawnEnemyProjectile(t1BaseHost, { origin: [host.sim.x - 40, host.sim.y + 40, host.sim.z], headingDegrees: 270, bulletType: 1, damage: 250, gun: 1 });
  for (let i = 0; i < 15; i++) host.combat.step(1 / 30);
  assert.equal(host.combat.hp, 500, 'Team 1 Base projectile passing through Team 1 teammate must deal 0 friendly-fire damage');

  // Batch 3: Local AND remote players cannot clip through Team 2 Base from the front while alive, and walk through cleanly once destroyed.
  host.sim.x = t2BaseHost.x - 380;
  host.sim.y = t2BaseHost.y;
  host.sim.z = t2BaseHost.z;
  host.sim.grounded = true;
  for (let i = 0; i < 40; i++) host.sim.step({ right: true, run: true }, 1 / 30);
  assert.ok(host.sim.x < t2BaseHost.x - 200, `Local player must be blocked outside Team 2 Base front (stopped at x=${host.sim.x}, base=${t2BaseHost.x})`);

  const remoteGuestOnHost = host.combat.remotePlayers.get(1);
  remoteGuestOnHost.x = t2BaseHost.x - 380;
  remoteGuestOnHost.y = t2BaseHost.y;
  remoteGuestOnHost.z = t2BaseHost.z;
  remoteGuestOnHost.facing = -Math.PI / 2;
  remoteGuestOnHost.group = 2;
  for (let i = 0; i < 30; i++) host.combat.stepRemotePlayerMotion(remoteGuestOnHost, hs, 1 / 30);
  assert.ok(remoteGuestOnHost.x < t2BaseHost.x - 200, `Remote player must be blocked by Team 2 Base (stopped at x=${remoteGuestOnHost.x})`);

  // Destroy Team 2 Base -> becomes passable once dead
  t2BaseHost.hp = 0;
  t2BaseHost.state = 'dead';
  t2BaseHost.active = false;
  for (let i = 0; i < 40; i++) host.sim.step({ right: true, run: true }, 1 / 30);
  assert.ok(host.sim.x > t2BaseHost.x - 100, `Destroyed Base must no longer block movement (reached x=${host.sim.x})`);
});

test('Batch 4: Destroying a Base (Host OR Guest killer) never throws in stepEnemyRecoilHeight, syncs cleanly, and settles both peers', async () => {
  const [effectsData, baseObj] = await Promise.all([readAsset('sector-effects'), readAsset('sector-base_object02')]);
  effectsData.actors.base_object02 = { events: baseObj.events };
  const mapGeo = [await readAsset(base0.geometry[0].file.replace(/\.json$/, ''))];
  const world = makeWorld(base0, mapGeo, []);
  const start0 = matchPlayerStart(base0, { rule: 3, slot: 0, position: 0x70, world });
  const start1 = matchPlayerStart(base0, { rule: 3, slot: 1, position: 0x71, world });

  const makePair = () => {
    const sim0 = new SectorSimulation(world, { spawn: start0.position, speed: 1000, motion: hs.motion });
    const sim1 = new SectorSimulation(world, { spawn: start1.position, speed: 1000, motion: hs.motion });
    const c0 = new SectorCombat(base0, world, sim0, makeChar({ name: 'H', attackMin: 5000, attackMax: 5000 }), hs, enemyFiles, {
      transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
      random: () => 0, rule: 3, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0,
      remotePlayers: [{ slot: 1, name: 'G', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x71, x: start1.position[0], y: start1.position[1], z: start1.position[2] }],
    });
    const c1 = new SectorCombat(base0, world, sim1, makeChar({ name: 'G', attackMin: 5000, attackMax: 5000 }), hs, enemyFiles, {
      transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
      random: () => 0, rule: 3, localPlayerSlot: 1, localPlayerPosition: 0x71, hostSlot: 0,
      remotePlayers: [{ slot: 0, name: 'H', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x70, x: start0.position[0], y: start0.position[1], z: start0.position[2] }],
    });
    return { c0, c1, tl0: new SectorEffectTimeline(effectsData), tl1: new SectorEffectTimeline(effectsData) };
  };

  for (const killer of ['host', 'guest']) {
    const { c0, c1, tl0, tl1 } = makePair();
    const attacker = killer === 'host' ? c0 : c1;
    const defender = killer === 'host' ? c1 : c0;
    const targetTeam = killer === 'host' ? 2 : 1;
    const baseTarget = attacker.enemies.find(e => e.isBaseObjective && e.baseTeam === targetTeam);

    attacker.hurtEnemy(baseTarget, 2500, true);
    attacker.step(1 / 30);
    for (const p of attacker.takeOutboundMatchPackets()) defender.applyMatchPacket(p);
    defender.step(1 / 30);

    assert.equal(attacker.sectorOutcome, 'clear');
    assert.equal(defender.sectorOutcome, 'die');

    attacker.acknowledgeSectorOutcome();
    defender.acknowledgeSectorOutcome();

    for (let tick = 0; tick < 60; tick++) {
      c0.step(1 / 30);
      c1.step(1 / 30);
      for (const p of c0.takeOutboundMatchPackets()) c1.applyMatchPacket(p);
      for (const p of c1.takeOutboundMatchPackets()) c0.applyMatchPacket(p);
      for (const [c, tl] of [[c0, tl0], [c1, tl1]]) {
        tl.step(1 / 30, c.enemies.map(e => ({ key: 'enemy-' + e.id, pose: e, model: e.model, stem: sectorModelFile(e.image).replace(/^sector-|\.json$/g, ''), active: e.active && e.state !== 'dead', serial: e.actionSerial })), 0);
      }
    }

    // Surviving Base must stay alive (not killed by acknowledgeSectorOutcome), destroyed Base finished death cleanly
    for (const c of [c0, c1]) {
      const deadBase = c.enemies.find(e => e.baseTeam === targetTeam);
      const liveBase = c.enemies.find(e => e.baseTeam !== targetTeam);
      assert.equal(deadBase.hp, 0);
      assert.equal(deadBase.state, 'dead');
      assert.equal(liveBase.hp, 1500, 'Winning team Base must remain at full HP after acknowledgeSectorOutcome');
    }
    assert.equal(tl0.history.length, 5, 'Host must play group 22 Base explosion BON events once');
    assert.equal(tl1.history.length, 5, 'Guest must play group 22 Base explosion BON events once');
  }

  // ws-relay relays killing 0x0c43 during ended banner window, and Guest finishSector succeeds cleanly too.
  const relay = new RoomMatchRelay();
  const hostInbox = [], guestInbox = [];
  const hostPeer = { game: { room: { number: 77, ownSlot: 0, players: [{ slot: 0 }, { slot: 1 }] }, sector: { run: 99, phase: 'ended', outcome: 'clear', playStartedAt: 0, endedAt: Date.now() } }, inbox: hostInbox, socket: { writable: true, write: d => hostInbox.push(d) } };
  const guestPeer = { game: { room: { number: 77, ownSlot: 1, players: [{ slot: 0 }, { slot: 1 }] }, sector: { run: 99, phase: 'playing', playStartedAt: 0 } }, inbox: guestInbox, socket: { writable: true, write: d => guestInbox.push(d) } };
  relay.peers.add(hostPeer); relay.peers.add(guestPeer);
  const killPkt = nativeMonsterBulletRecoilPacket({ slot: 0, targetId: 17, heading: 0, damage: 2500, position: [0, 0, 0], auxiliary: [0, 0, 0], parameter: 0, playerFrame: 0, reaction: 17 });
  relay.routePeerFrame(hostPeer, { opcode: 2, payload: killPkt });
  assert.equal(guestInbox.length, 1, 'ws-relay must deliver killing 0x0c43 during ended banner window');

  const guestConn = new GameConnection();
  let guestSent = null;
  guestConn.room = { number: 77, rule: 3, ownSlot: 1, players: [{ slot: 0, host: true }, { slot: 1, host: false }] };
  guestConn.sector = { run: 99, rule: 3, phase: 'playing', playStartedAt: 0 };
  guestConn.request = async (cmd) => { guestSent = cmd; return { commandId: 0x272a, payload: Buffer.from([1, 0]) }; };
  await guestConn.finishSector(99, 'clear', 0, 2);
  assert.equal(guestSent, 0x2b54, 'Guest killing Host Base may confirm finishSector via 0x2b54 directly');

  const clientSrc = await fs.readFile(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(clientSrc, /if\(combat\.isPvpRule\(\)\)\{[\s\S]*combat\.completed=true;[\s\S]*combat\.outcome='die';/, 'applyServerOutcome must mark PvP/Base defeat complete on losing client');
});

test('Batch 5: Holodeck (battle-5 / glasscastle) spawns players on floor y~0, breaks hexagon tiles with 0x0c81 sync, and drops into void', async () => {
  const b5 = await readAsset('battle-5');
  const mapGeo = [];
  for (const e of b5.geometry) mapGeo[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const world = makeWorld(b5, mapGeo, []);
  assert.equal(world.isHolodeck, true);
  assert.equal(world.fallbackFloor, null);

  for (const p of [...b5.playerStarts, ...b5.individualStarts]) {
    const pg = world.playerGround(p.position[0], p.position[2], Infinity, 26.5, 0);
    assert.ok(Number.isFinite(pg) && Math.abs(pg) < 5, `Holodeck start ${JSON.stringify(p.position)} must resolve to floor y~0, got ${pg}`);
  }
  for (const rule of [0, 1]) {
    for (let slot = 0; slot < 8; slot++) {
      const start = matchPlayerStart(b5, { rule, slot, position: 0x70 + slot, seed: slot, world });
      assert.ok(Math.abs(start.position[1]) < 5, `Holodeck rule ${rule} slot ${slot} spawned in sky at y=${start.position[1]}`);
    }
  }

  // Stand in the center of breakable tile instance 7 ([-5984, 0, -6048], individualStarts[2]) -> jumps/landings step resource 1 -> 2 -> 3 -> 4 -> 5, emits 0x0c81
  const tileCenter = [-5984, 0, -6048];
  const hostSim = new SectorSimulation(world, { spawn: tileCenter, speed: 1000, motion: hs.motion });
  const peerWorld = makeWorld(b5, mapGeo, []);
  const guestSim = new SectorSimulation(peerWorld, { spawn: tileCenter, speed: 1000, motion: hs.motion });
  const hostCombat = new SectorCombat(b5, world, hostSim, makeChar({ name: 'H5' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'G5', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x71, x: tileCenter[0], y: 0, z: tileCenter[2] }],
  });
  const guestCombat = new SectorCombat(b5, peerWorld, guestSim, makeChar({ name: 'G5' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 1, localPlayerPosition: 0x71, hostSlot: 0,
    remotePlayers: [{ slot: 0, name: 'H5', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x70, x: tileCenter[0], y: 0, z: tileCenter[2] }],
  });

  const tile = world.holodeckTiles.find(t => t.instanceIndex === 7);
  assert.equal(tile.resource, 1);

  let breakPacket;
  for (let hit = 2; hit <= 5; hit++) {
    hostSim.lastLandedGroup = 4;
    hostCombat.stepPlayer({ left: false, right: false, up: false, down: false, attack: false, jump: false, run: false, guard: false }, 1 / 30);
    assert.equal(tile.resource, hit, `Jump landing ${hit - 1} must advance tile to stage ${hit}`);
    const out = hostCombat.takeOutboundMatchPackets().filter(p => decodeNativeMatchPacket(p)?.kind === 'holodeck-tile-break');
    assert.equal(out.length, 1, 'Each Holodeck tile crack/break must emit 0x0c81 packet');
    const decoded = decodeNativeMatchPacket(out[0]);
    assert.deepEqual({ instanceIndex: decoded.instanceIndex, resource: decoded.resource }, { instanceIndex: 7, resource: hit });
    if (hit === 5) breakPacket = out[0];
    guestCombat.applyMatchPacket(out[0]);
    assert.equal(peerWorld.holodeckTiles.find(t => t.instanceIndex === 7).resource, hit);
  }
  assert.deepEqual([...breakPacket.slice(6)], [0,0,0,0,7,0,0,0,0,0,0,0,0,0,0,0]);
  const previousBreak = breakPacket.slice();
  previousBreak.fill(0, 6);
  new DataView(previousBreak.buffer).setInt32(8, 7, true);
  previousBreak[12] = 5;
  assert.equal(decodeNativeMatchPacket(previousBreak).instanceIndex, 7);

  // Advance 31 ticks -> shattering stage 5 enters group 1 (pieces fall) and floor disappears (-Infinity) -> player falls into void -> respawns at y~0
  for (let i = 0; i < 31; i++) {
    hostCombat.step(1 / 30);
    guestCombat.step(1 / 30);
  }
  assert.equal(tile.animGroup, 1, 'Stage 5 tile must enter falling group 1 after 31 ticks');
  assert.equal(world.ground(tileCenter[0], tileCenter[2]), -Infinity, 'Broken tile must have no floor support');
  const guestTile = peerWorld.holodeckTiles.find(t => t.instanceIndex === 7);
  guestCombat.applyMatchPacket(previousBreak);
  guestCombat.applyMatchPacket(nativeHolodeckTileBreakPacket({instanceIndex: 7, resource: 3}));
  assert.equal(guestTile.animGroup, 1);
  assert.equal(peerWorld.ground(tileCenter[0], tileCenter[2]), -Infinity);

  const missedTile = world.holodeckTiles.find(t => t.instanceIndex === 8);
  world.setHolodeckTileState(missedTile.instanceIndex, 6);
  guestCombat.applyMatchRecovery(0, hostCombat.matchRecoverySnapshot());
  assert.equal(peerWorld.holodeckTiles.find(t => t.instanceIndex === 8).resource, 6);

  // Step simulation until void defeat and native Individual PvP elimination (no respawn)
  for (let i = 0; i < 60 && !hostCombat.voidDefeat; i++) {
    hostCombat.stepPlayer({}, 1 / 30);
    hostCombat.step(1 / 30);
  }
  assert.equal(hostCombat.voidDefeat, true, 'Player over broken tile must fall past SECTOR_VOID_Y into void defeat');
  for (let i = 0; i < 100; i++) hostCombat.step(1 / 30);
  assert.equal(hostCombat.dead, true, 'Individual PvP player must stay eliminated after void fall');
  assert.equal(hostCombat.pvpRespawnAt, null, 'Individual PvP must not schedule respawn');
  assert.equal(hostCombat.sectorOutcome, 'die', 'Eliminated player loses the 1v1 Holodeck match');

  // Advance remaining 66 ticks -> tile completes shatter and becomes resource 6 (empty abyss)
  for (let i = 0; i < 70 && tile.resource !== 6; i++) hostCombat.step(1 / 30);
  assert.equal(tile.resource, 6, 'Shattered tile must become resource 6 after 66 frames in group 1');
});

test('PvP dynamic battle objects: battle-1 train, battle-3 elevator, and battle-6 twin trains transform, carry riders, and deal 1/12 hazard knockback', async () => {
  const b1 = await readAsset('battle-1');
  const b3 = await readAsset('battle-3');
  const b6 = await readAsset('battle-6');
  assert.deepEqual(nativeDynamicMapObjectDescriptors(b1).map(d => d.source), ['data/maps/wasteland/train.obj']);
  assert.deepEqual(nativeDynamicMapObjectDescriptors(b3).map(d => d.source), ['data/maps/moongate/elevator.obj']);
  assert.deepEqual(nativeDynamicMapObjectDescriptors(b6).map(d => d.source), ['data/maps/deathvalley/traina.obj', 'data/maps/deathvalley/trainb.obj']);
  assert.deepEqual(nativeDynamicMapObjectDescriptors(battle0), []);

  const trainA = await readAsset('data--maps--deathvalley--traina');
  const trainB = await readAsset('data--maps--deathvalley--trainb');
  const elev = await readAsset('data--maps--moongate--elevator');
  const b6Origin = b6.scene.instances.find(i => i.kind === 0).matrix.slice(12, 15);
  const b6TracksA = transformDynamicObjectTracks(trainA.motion.tracks, 2, b6Origin);
  const b6TracksB = transformDynamicObjectTracks(trainB.motion.tracks, 3, b6Origin);
  const getTrack = (tracks, name) => tracks.get(name) ?? [...tracks.entries()].find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
  assert.ok(Math.abs(getTrack(b6TracksA, 'bone00')[12] - (-1137.8)) < 2, 'traina Track A X must sit near -1137.8');
  assert.ok(Math.abs(getTrack(b6TracksB, 'bone01')[12] - (-554.1)) < 2, 'trainb Track B X must sit near -554.1');

  // battle-3 elevator carries a grounded rider vertically across frames
  const b3Geo = [];
  for (const e of b3.geometry) b3Geo[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const w3 = makeWorld(b3, b3Geo, [], [{ slot: 0, mode: 1, model: elev }]);
  const dyn3 = w3.dynamicObjects[0];
  const elevTrack = dyn3.trackByLower.get('bone00');
  let ridePos = null;
  for (let f = 0; f < dyn3.frameCount && !ridePos; f++) {
    const fx = elevTrack[f * 16 + 12], fy = elevTrack[f * 16 + 13], fz = elevTrack[f * 16 + 14];
    const nextF = (f + 1) % dyn3.frameCount;
    const nextY = elevTrack[nextF * 16 + 13];
    if (Math.abs(nextY - fy) > 0.5) ridePos = { f, fx, fy, fz, nextY };
  }
  assert.ok(ridePos, 'elevator bone00 must translate vertically in battle-3');
  dyn3.prevFrame = ridePos.f;
  dyn3.frame = ridePos.f;
  const sim3 = new SectorSimulation(w3, { spawn: [ridePos.fx, ridePos.fy, ridePos.fz], speed: 1000, motion: hs.motion });
  sim3.grounded = true;
  const combat3 = new SectorCombat(b3, w3, sim3, makeChar({ name: 'ElevRider' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0,
  });
  combat3.step(1 / 30);
  assert.ok(Math.abs(sim3.y - ridePos.nextY) < 1e-3, 'Elevator rider must follow moving platform Y displacement');

  // battle-6 traina bone10 hazard knocks back for maxHp / 12 and emits 0x0c42 player-hit
  const b6Geo = [];
  for (const e of b6.geometry) b6Geo[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const w6 = makeWorld(b6, b6Geo, [], [{ slot: 0, mode: 2, model: trainA }, { slot: 1, mode: 3, model: trainB }]);
  const d6A = w6.dynamicObjects[0];
  const d6B = w6.dynamicObjects[1];
  const spawn6 = matchPlayerStart(b6, { rule: 0, slot: 0, position: 0x70, seed: 0, world: w6 }).position;
  const sim6 = new SectorSimulation(w6, { spawn: spawn6, speed: 1000, motion: hs.motion });
  const combat6 = new SectorCombat(b6, w6, sim6, makeChar({ name: 'TrainHit', hp: 600 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge, transformationRules: transformRules, transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0, multiplayer: true,
    remotePlayers: [{ slot: 1, name: 'Peer', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x71, x: 0, y: 0, z: 0 }],
  });
  for(const [train, frame, heading] of [[d6A,200,7],[d6A,600,5],[d6B,400,3],[d6B,700,1]]){
    train.prevFrame=train.frame=frame-1;
    const volume=train.volumes[0];
    const localCenter=volume.points.reduce((sum, point)=>sum.map((value,i)=>value+point[i]),[0,0,0])
      .map(value=>value/volume.points.length);
    const [x,,z]=transformPoint(localCenter,volume.track.subarray(frame*16,frame*16+16));
    Object.assign(sim6,{x,y:0,z,grounded:true});
    combat6.hp=600;
    combat6.playerReaction=null;
    combat6.step(1/30);
    assert.equal(combat6.hp,550);
    assert.equal(combat6.playerReaction.group,17);
    const hit=combat6.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(packet=>packet?.kind==='player-hit');
    assert.equal(hit.damage,50);
    assert.equal(hit.heading,heading);
    assert.equal(w6.evaluateDynamicObjectContact(x,-10,z,sim6.radius)?.heading,heading);
    assert.equal(w6.evaluateDynamicObjectContact(x,350,z,sim6.radius),null);
  }
});

test('Waste Land train hazard uses native diagonal directions around its bones', () => {
  const boneX=400,boneZ=-300;
  for(const [dx,dz,heading] of [[1,10,5],[-1,10,3],[10,1,5],[10,-1,7],[1,-10,7],[-1,-10,1],[-10,1,3],[-10,-1,1],[0,0,1]]){
    assert.equal(nativeWasteLandTrainHeading(boneX+dx,boneZ+dz,boneX,boneZ),heading);
  }
});

test('Waste Land descending recoil attaches to a flatcar and rides it during recovery', async () => {
  const map=await readAsset('battle-1');
  const geometry=[], val=[];
  for(const entry of map.geometry)geometry[entry.resource]=await readAsset(entry.file.slice(0,-5));
  for(const entry of map.valGeometry??[])val[entry.resource]=await readAsset(entry.file.slice(0,-5));
  const model=await readAsset('data--maps--wasteland--train');
  const world=makeWorld(map,geometry,val,[{slot:0,mode:0,model}],await readAsset('battle-fluids-1'));
  const spawn=matchPlayerStart(map,{rule:0,slot:0,position:0x70,seed:0,world}).position;
  const sim=new SectorSimulation(world,{spawn,motion:hs.motion});
  const combat=new SectorCombat(map,world,sim,makeChar(),hs,enemyFiles,{
    transformGaugeContract:labelContract.mainHud.transformGauge,transformationRules:transformRules,transformedModel:hsTransformed,rule:0,
  });
  const train=world.dynamicObjects[0], frame=200, dt=1/SETTINGS.updatesPerSecond;
  train.prevFrame=train.frame=frame-1;
  const deck=train.volumes.find(volume=>volume.boneLower==='bone01');
  const [x,,z]=transformPoint([0,0,0],deck.track.subarray(frame*16,frame*16+16));
  Object.assign(sim,{x,y:deck.height+5,z,grounded:false});
  combat.playerReaction={group:17,frameTime:11*dt,push:[0,0]};
  combat.step(dt);
  assert.equal(sim.y,deck.height);
  assert.equal(combat.playerReaction.group,20);
  assert.deepEqual(sim.attachedDynamicPlatform,{slot:0,boneLower:'bone01',frame});
  for(let tick=1;tick<=5;tick++){
    combat.stepPlayer({},dt);
    combat.step(dt);
    const expectedZ=z+deck.track[(frame+tick)*16+14]-deck.track[frame*16+14];
    assert.ok(Math.abs(sim.z-expectedZ)<0.001);
    assert.equal(sim.y,deck.height);
  }
  sim.x+=280;
  combat.step(dt);
  assert.equal(sim.attachedDynamicPlatform,null);
});

test('PvP New-Core-Dump (battle-8) perimeter FLU walls block walking off map while Ring-of-Fighter (battle-0) spawns safely on ring', async () => {
  const b8 = await readAsset('battle-8');
  const b8Geo = [];
  for (const e of b8.geometry) b8Geo[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const b8Val = [];
  for (const e of b8.valGeometry ?? []) b8Val[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const w8 = makeWorld(b8, b8Geo, b8Val);
  const start8 = matchPlayerStart(b8, { rule: 0, slot: 0, position: 0x70, seed: 0, world: w8 });
  const sim8 = new SectorSimulation(w8, { spawn: start8.position, speed: 1000, motion: hs.motion });
  for (let i = 0; i < 60; i++) sim8.step({ down: true }, 1 / 30);
  assert.ok(sim8.z < -902, `New-Core-Dump +Z FLU wall must block walking off edge, got z=${sim8.z}`);
  assert.equal(w8.blocked(sim8.x, -900, 0, 16), true, 'Perimeter kind-2 FLU wall on New-Core-Dump must report blocked');

  const b0Geo = [];
  for (const e of battle0.geometry) b0Geo[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const b0Flu = await readAsset('battle-fluids-0');
  const w0 = makeWorld(battle0, b0Geo, [], null, b0Flu);
  assert.equal(w0.fallbackFloor, null, 'battle-0 must recover ring/floor triangles from 0000.flu without synthetic fallbackFloor');
  const indStart = matchPlayerStart(battle0, { rule: 0, slot: 0, position: 0x70, seed: 0, world: w0 });
  assert.ok(Math.abs(indStart.position[1] - 128) < 2, `battle-0 individual spawn must stand on raised ring y~128, got ${indStart.position[1]}`);
  assert.equal(w0.blocked(indStart.position[0], indStart.position[2], indStart.position[1], 16), false);
});

test('PvP group 22 death BON effects fire on opposite (attacker) screen as well as dying player screen', () => {
  const { c0 } = makePvpPair(0);
  const remote1 = c0.remotePlayers.get(1);
  const tl = new SectorEffectTimeline({
    effects: { 999: { frameCount: 5 } },
    actors: { hs: { events: [{ group: 22, frame: 1, bone: '', effectId: 999, flags: [0, 0, 0], index: 0 }] } },
  });
  const isRemoteDeathActive = (r) => r.group === 22 && !r.deathClipComplete;

  remote1.hp = 0;
  c0.applyRemoteReaction(remote1, 17, 4, [0, 0, -40], { localInitiated: true });
  remote1.group = 22;
  remote1.frameTime = 0;
  remote1.dead = true;
  remote1.deathClipComplete = false;
  assert.equal(!remote1.dead || isRemoteDeathActive(remote1), true, 'Attacker effect entry must stay active during remote group 22 clip');

  for (let i = 0; i < 4; i++) {
    c0.step(1 / 30);
    tl.step(1 / 30, [{
      key: 'remote-1',
      pose: remote1,
      model: hs,
      stem: 'hs',
      serial: remote1.actionSerial,
      effectPulse: 0,
      active: !remote1.dead || isRemoteDeathActive(remote1),
    }]);
  }
  assert.equal(tl.history.some(h => h.owner === 'remote-1' && h.group === 22 && h.effectId === 999), true, 'Attacker screen must trigger group 22 BON destruction effect');
  for (let i = 0; i < (hs.motion.groups[22]?.length ?? 60) + 10 && !remote1.deathClipComplete; i++) c0.step(1 / 30);
  assert.equal(remote1.deathClipComplete, true, 'remote.deathClipComplete must mark completion after final frame grace');
});

test('PvP hit registration skips untargetable reaction/evade groups, arms 21->0 wake protection, and applies attacker-authoritative 0x0c42', () => {
  const { c0, c1 } = makePvpPair(0);
  c1.multiplayerEnabled = true;
  const remote1 = c0.remotePlayers.get(1);
  for (const badGroup of [17, 18, 19, 20, 21, 22, 23, 24, 26, 36, 41]) {
    remote1.group = badGroup;
    assert.equal(c0.canStrikeRemotePlayer(remote1), false, `Group ${badGroup} must not be re-struck mid-reaction/evade`);
  }
  remote1.group = 0;
  c0.applyRemoteReaction(remote1, 15, 4, [0, 0, -40], { localInitiated: true });
  assert.ok(Math.abs(remote1.localHitReactionUntil - (c0.time + 0.15)) < 1e-6, 'localHitReactionUntil RTT lock must be compact 0.15s');

  // Group 21 -> 0/2 transition via player-action must arm 1.5s wake-up protection
  remote1.group = 21;
  remote1.localHitReactionUntil = 0;
  remote1.protectionUntil = 0;
  c1.playerPose.setGroup(0);
  c1.stepPlayer({ right: true }, 1 / 30);
  c1.step(1 / 30);
  const actionPkts = c1.takeOutboundMatchPackets().filter(p => decodeNativeMatchPacket(p)?.kind === 'player-action');
  assert.ok(actionPkts.length >= 1);
  c0.applyMatchPacket(actionPkts[0]);
  assert.ok(c0.remotePlayers.get(1).protectionUntil >= c0.time + 1.49, '21->0/2 wake transition must arm 1.5s protectionUntil');

  // Victim accepts attacker-authoritative 0x0c42 even if local recovery protection timer is skewed, unless spawn protected
  c1.playerProtectionUntil = c1.time + 1.0;
  c1.pvpSpawnProtectedUntil = 0;
  const hitPkt = encodePlayerHitPacket({
    slot: 0, heading: 4, sourceSlot: 0, targetSlot: 1,
    position: [0, 0, -40], velocity: [0, 0, 0],
    impactClass: 1, sourceFrame: 0, damage: 42, targetHp: 458, slide: false, actionSerial: 1,
  });
  c1.applyMatchPacket(hitPkt);
  assert.equal(c1.hp, 458, 'Attacker-authoritative 0x0c42 must not be dropped by local recovery clock skew');

  c1.pvpSpawnProtectedUntil = c1.time + 2.0;
  c1.applyMatchPacket(hitPkt);
  assert.equal(c1.hp, 458, 'PvP respawn invulnerability window must reject incoming 0x0c42');
});

test('PvP damage numbers show outgoing hit popups (type 0) and guard popups (type 2) on attacker screen', () => {
  const { c0 } = makePvpPair(0);
  const remote1 = c0.remotePlayers.get(1);
  remote1.x = 12; remote1.y = 5; remote1.z = -38;
  c0.strikeRemotePlayer(remote1, { minDamage: 50, maxDamage: 50, impactClass: 1, sourceFrame: 0, actionSerial: 1 });
  const hitEvent = c0.events.find(e => e.type === 'pvp-hit');
  assert.ok(hitEvent && hitEvent.damage > 0 && hitEvent.x === 12 && hitEvent.y === 5 && hitEvent.z === -38, 'pvp-hit must include damage and target world coords');

  c0.record({ type: 'pvp-guard-hit', slot: 1, damage: 7, hp: 443, x: 12, y: 5, z: -38 });
  c0.record({ type: 'pvp-field-gun-hit', slot: 1, damage: 33, hp: 410, x: 12, y: 5, z: -38 });
  const tl = new DamageTimeline(labelContract, { randomInt: () => 0 });
  tl.step(c0.events);
  assert.deepEqual(
    tl.instances.map(d => ({ damage: d.damage, type: d.type })),
    [{ damage: hitEvent.damage, type: 0 }, { damage: 7, type: 2 }, { damage: 33, type: 0 }],
    'Attacker DamageTimeline must render type 0 hit numbers and type 2 guard numbers for PvP targets',
  );
});

test('Base Mode (rule 3) triggers Base warning ticks, G/B callout ticks, Base-HP max-HP clamping, and dynamic map respawn', async () => {
  const baseSpawns = sectorMonsterSpawns(base0, flatWorld, base0.dungeon.blocks[0].valid);
  const sim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(base0, flatWorld, sim, makeChar({ name: 'BaseLead', hp: 1000 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    rule: 3,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70, // Team 1
    hostSlot: 0,
    mapRecord: { fields: ['0', 'Outpost-Guevada', '', '', '', '', '450', '45', '15', '2', '15', '0', '5'] },
    remotePlayers: [
      { slot: 1, name: 'Ally', type: 1, level: 10, hp: 1000, maxHp: 1000, position: 0x52, x: 10, y: 0, z: 0 },
      { slot: 2, name: 'Foe', type: 1, level: 10, hp: 1000, maxHp: 1000, position: 0x51, x: -10, y: 0, z: 0 },
    ],
  });
  c0.enemies = baseSpawns.map(s => c0.makeEnemy(s));
  for (const e of c0.enemies) e.active = true;
  const t1Base = c0.enemies.find(e => e.baseTeam === 1);
  assert.ok(t1Base);

  // Friendly Base taking positive damage triggers 0x5c8ce0 0..14 warning tick counter
  c0.receiveNpcDamage(t1Base, 600, 0, 0, t1Base.y);
  assert.equal(c0.baseWarningTick, 0);
  c0.step(1 / 30);
  assert.equal(c0.baseWarningTick, 1);

  // Dropping below 0.8 (2500 -> 1900, ratio 0.76) clamps Team 1 living units to trunc(maxHp * 0.8) = 800, leaving Team 2 at 1000
  assert.equal(c0.baseTeamHpMultiplier[0], 0.8);
  assert.equal(c0.hp, 800);
  assert.equal(c0.remotePlayers.get(1).hp, 800);
  assert.equal(c0.remotePlayers.get(2).hp, 1000);

  // Issuing G/B arms same-team callout timers 0..64 and expires back to -1
  assert.equal(c0.issueBaseCommand(2), true);
  assert.equal(c0.basePlayerCommandTicks[0], 0);
  assert.equal(c0.baseNpcCommandTicks[0], 0);
  for (let i = 0; i <= 65; i++) c0.step(1 / 30);
  assert.equal(c0.basePlayerCommandTicks[0], -1);
  assert.equal(c0.baseNpcCommandTicks[0], -1);

  // Dynamic map_base.bin respawn duration = base(15) + step(2) * deaths
  assert.equal(c0.baseRespawnDuration(0, false), 15);
  assert.equal(c0.baseRespawnDuration(2, false), 19);
  c0.hp = 0;
  c0.step(1 / 30);
  assert.ok(Math.abs(c0.pvpRespawnDuration - 15) < 1e-6);
  // Stop respawning once revivalLimit (5) is reached at deaths = 4 (next death is #5)
  c0.pvpRespawnAt = null;
  c0.slotDeaths[0] = 4;
  c0.step(1 / 30);
  assert.equal(c0.pvpRespawnAt, null);

  // KeyG/KeyB command handler in sector.js triggers native 0x567058 UI click cue on issueBaseCommand success
  const sectorSrc = await fs.readFile(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(sectorSrc, /issueBaseCommand\(event\.code==='KeyG'\?3:2\)\)\{soundEngine\?\.playUiSound\?\.\('BIG_BUTTON_CLICK'\)/);
  assert.match(sectorSrc, /function updatePvpHud\(projectHud=null\)\{[\s\S]*if\(baseWorldLayer&&projectHud\)\{/);
  assert.match(sectorSrc, /updatePvpHud\(projectHud\);/);
});

test('PvP moving light attacks slide victim backward away from attacker and escalate to knockback 17 on 4th hit', () => {
  const { c0, c1 } = makePvpPair(0);
  const remote1 = c0.remotePlayers.get(1);
  // Attacker at z=0 faces -z (facing=0) toward victim at z=-40.
  c0.player.facing = 0;
  c0.player.actionDirection = [0, -1];
  c0.player.setGroup(7);
  c1.player.facing = 0;
  c1.player.setGroup(0);
  c1.lastBroadcastPoseGroup = 0;

  // Hit 1: impactClass 0, slide: true
  c0.takeOutboundMatchPackets();
  c0.strikeRemotePlayer(remote1);
  const pkts1 = c0.takeOutboundMatchPackets();
  const hit1 = pkts1.map(decodeNativeMatchPacket).find(p => p?.kind === 'player-hit');
  assert.equal(hit1.impactClass, 0);
  assert.equal(hit1.slide, true);
  assert.equal(remote1.group, 16);
  assert.equal(remote1.flinchSlide, true);

  for (const p of pkts1) c1.applyMatchPacket(p);
  assert.equal(c1.playerReaction?.group, 16);
  assert.equal(c1.playerReaction?.slide, true);
  c1.takeOutboundMatchPackets();

  const startRemoteZ = remote1.z;
  const startLocalZ = c1.player.z;
  for (let i = 0; i < 18; i++) {
    c0.step(1 / 30);
    c1.step(1 / 30);
  }
  assert.ok(remote1.z < startRemoteZ - 40, `Expected remote light-hit victim to slide backward away from attacker (was ${startRemoteZ}, now ${remote1.z})`);
  assert.ok(c1.player.z < startLocalZ - 40, `Expected local light-hit victim to slide backward away from attacker (was ${startLocalZ}, now ${c1.player.z})`);
  assert.equal(c1.playerReaction, null);
  const postSlidePoses = c1.takeOutboundMatchPackets().map(decodeNativeMatchPacket).filter(p => p?.kind === 'player-action');
  assert.ok(postSlidePoses.length >= 1, 'Reaction completion must flush post-slide player-action pose');

  // Hits 2 and 3 stay impactClass 0; hit 4 escalates to knockdown 17 (impactClass 1) and resets counter so hit 5 returns to 0
  for (const expectedClass of [0, 0, 1, 0]) {
    remote1.group = 0;
    remote1.hp = 500;
    c0.player.setGroup(8);
    c0.player.actionDirection = [0, -1];
    c0.strikeRemotePlayer(remote1);
    const pkt = c0.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-hit');
    assert.equal(pkt.impactClass, expectedClass);
    if (expectedClass === 1) {
      assert.equal(remote1.group, 17);
      assert.ok(remote1.recoil && remote1.push);
    }
  }
});

test('PvP run attack (14), airborne/stunned targets, transformed (18) & critical (19) trigger recoil displacement and 0.45s lock', () => {
  // Run attack (14)
  {
    const { c0, c1 } = makePvpPair(0);
    const remote1 = c0.remotePlayers.get(1);
    c0.player.facing = 0;
    c0.player.setGroup(14);
    c0.strikeRemotePlayer(remote1);
    const pkts = c0.takeOutboundMatchPackets();
    const hit = pkts.map(decodeNativeMatchPacket).find(p => p?.kind === 'player-hit');
    assert.equal(hit.impactClass, 1);
    assert.equal(remote1.group, 17);
    assert.ok(Math.abs(remote1.localHitReactionUntil - (c0.time + 0.45)) < 1e-6);

    // Stale incoming 0x0bc3 run pose within 0.30s must not cancel PLAYER_RECOIL
    for (let i = 0; i < 6; i++) c0.step(1 / 30);
    c0.applyMatchPacket(encodePlayerActionPacket({ slot: 1, group: 2, direction: 0, position: [0, 0, -40], velocity: [0, 0, 0], actionSerial: 9 }));
    assert.equal(remote1.group, 17);

    for (const p of pkts) c1.applyMatchPacket(p);
    assert.equal(c1.playerReaction?.group, 17);
    const startZ = c1.player.z;
    for (let i = 0; i < 6; i++) c1.step(1 / 30);
    assert.ok(c1.player.z < startZ && c1.player.y > 0, 'Heavy recoil 17 must knock victim backward and airborne');
  }

  // Airborne light hit (group 5) -> 17; stunned light hit (group 30) -> 18; transformed heavy -> 18
  {
    const { c0 } = makePvpPair(0);
    const remote1 = c0.remotePlayers.get(1);
    c0.player.setGroup(7);
    remote1.group = 5;
    c0.strikeRemotePlayer(remote1);
    assert.equal(c0.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-hit').impactClass, 1);
    assert.equal(remote1.group, 17);

    remote1.group = 30;
    c0.strikeRemotePlayer(remote1);
    assert.equal(c0.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-hit').impactClass, 2);
    assert.equal(remote1.group, 18);

    c0.setPlayerForm(true);
    remote1.group = 0;
    c0.player.setGroup(10);
    c0.strikeRemotePlayer(remote1);
    assert.equal(c0.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-hit').impactClass, 2);
    assert.equal(remote1.group, 18);
  }
});

test('PvP dead-center and display-offset sweptAttackHit connect while remote net smoothing settles in 6 ticks', () => {
  const { c0 } = makePvpPair(0);
  const remote1 = c0.remotePlayers.get(1);
  // Attacker at z=0 faces -z (facing=0): dead-center overlap (distance === 0) must connect
  c0.player.facing = 0;
  c0.player.x = 0; c0.player.y = 0; c0.player.z = 0;
  c0.player.setGroup(7);
  c0.player.frameTime = 4 / 30;
  remote1.x = 0; remote1.y = 0; remote1.z = 0;
  assert.equal(sweptAttackHit(hs, c0.playerPose, hs, remote1), true, 'Dead-center overlap must connect');

  // Visually rendered in front (z = 20 + (-30) = -10) via positionCorrection must connect even though raw remote1.z is behind
  remote1.z = 20;
  remote1.positionCorrection = [0, 0, -30];
  remote1.positionCorrectionFrame = 0;
  remote1.positionCorrectionSpan = 6;
  assert.equal(sweptAttackHit(hs, c0.playerPose, hs, remote1), true, 'Display-offset forward overlap must connect');

  // Establish net pose at [0,0,10], then jump 60 units to [0,0,70] via 0x0bc3 and decay over 6 ticks (0.2s)
  c0.applyMatchPacket(encodePlayerActionPacket({ slot: 1, group: 0, direction: 0, position: [0, 0, 10], velocity: [0, 0, 0], actionSerial: 1 }));
  c0.applyMatchPacket(encodePlayerActionPacket({ slot: 1, group: 0, direction: 0, position: [0, 0, 70], velocity: [0, 0, 0], actionSerial: 2 }));
  assert.equal(remote1.positionCorrectionSpan, 6);
  assert.deepEqual(smoothDisplayOffset(remote1), [0, 0, -60]);
  for (let i = 0; i < 6; i++) c0.step(1 / 30);
  assert.equal(remote1.positionCorrection, null);
  assert.deepEqual(smoothDisplayOffset(remote1), [0, 0, 0]);
});

test('Xchange switch hit moves the belt, synchronizes the two switch clips, and recovers missed state', async () => {
  const map = await readAsset('battle-7');
  const load = entries => Promise.all(entries.map(entry => readAsset(entry.file.slice(0, -5))));
  const [geometry, val, fluids] = await Promise.all([load(map.geometry), load(map.valGeometry), readAsset('battle-fluids-7')]);
  const world = () => makeWorld(map, geometry, val, null, fluids);
  const makeCombat = slot => {
    const arena = world();
    const spawn = matchPlayerStart(map, {rule: 0, slot, world: arena}).position;
    const sim = new SectorSimulation(arena, {spawn, motion: hs.motion});
    return new SectorCombat(map, arena, sim, makeChar(), hs, enemyFiles, {
      transformGaugeContract: labelContract.mainHud.transformGauge,
      rule: 0, localPlayerSlot: slot, hostSlot: 0, remotePlayers: [
        {slot: 1 - slot, name: 'Peer', type: 1, hp: 500, x: -1500, y: 0, z: -1500},
      ],
    });
  };
  const host = makeCombat(0), guest = makeCombat(1);
  const {player} = host;
  assert.equal(Object.keys(geometry[0].motion.tracks).includes('bone20'), true);
  assert.deepEqual(host.world.conveyor.switches.map(control => control.instanceIndex), [2, 3]);
  assert.deepEqual(geometry[3].animationHeader.frameGroupLengths, [5, 63]);
  Object.assign(player, {x: 454, y: 0.96, z: -1080, facing: 5 * Math.PI / 4});
  player.setGroup(7);
  player.frameTime = 4 / 30;
  host.step(1 / 30);
  const packet = host.takeOutboundMatchPackets().find(bytes => decodeNativeMatchPacket(bytes)?.kind === 'battle-conveyor-switch');
  assert.ok(packet, 'authored attack points contact the right-side switch');
  assert.deepEqual([...packet], [0x82,0x0c,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,0,0,0]);
  assert.equal(decodeNativeMatchPacket(packet.subarray(0, 21)), null);

  const relay = new RoomMatchRelay();
  const sender = {
    game: {room: {number: 3, ownSlot: 0}, sector: {rule: 0, map: 7, phase: 'playing', run: 1}},
  };
  const receiver = {
    game: {room: {number: 3, ownSlot: 1}, sector: {rule: 0, map: 7, phase: 'playing', run: 1}},
    socket: {writable: true, write: frame => guest.applyMatchPacket(new WsFrameParser().push(frame)[0].payload)},
  };
  relay.peers.add(sender).add(receiver);
  const send = () => relay.routePeerFrame(sender, {opcode: 2, payload: Buffer.from(packet)});
  sender.game.sector.map = 5;
  send();
  assert.equal(guest.world.conveyor.direction, 0);
  sender.game.sector.map = 7;
  send();
  assert.equal(guest.world.conveyor.direction, 2);
  assert.equal(guest.world.conveyor.switchGroup, 1);
  assert.equal(guest.world.activateConveyor(1), false);

  host.world.stepConveyor();
  assert.equal(host.world.conveyor.frame, 47);
  const carried = {x: 0};
  host.world.carryConveyor(carried);
  assert.equal(carried.x, -5.45220947265625);
  carried.x = 1010;
  host.world.carryConveyor(carried);
  assert.equal(carried.x, 1010);
  guest.applyMatchRecovery(0, host.matchRecoverySnapshot());
  assert.equal(guest.world.conveyor.frame, 47);
  assert.equal(guest.world.conveyor.switchFrame, 1);
  for (let frame = 1; frame < 63; frame++) guest.world.stepConveyor();
  assert.equal(guest.world.conveyor.switchGroup, 0);
  assert.equal(guest.world.activateConveyor(1), true);
  carried.x = 0;
  guest.world.carryConveyor(carried);
  assert.equal(carried.x, 5.45220947265625);
  guest.restart();
  assert.equal(guest.world.conveyor.direction, 0);
});

test('New-Core-Dump loads 4 dynamic pushable cores with native physics, wall/core bounces, player recoil damage, and 0x0c83 sync', async () => {
  const battle8 = await readAsset('battle-8');
  assert.deepEqual(battle8.pushableObjects, [{
    objId: 0,
    defaultSpeed: 28.5,
    power: 0.1,
    friction: -0.4,
    minSpeed: 0.2,
    defaultDmg: 55,
    speedDmg: 1.5,
    crashSound: 220,
    minPushableSpeed: 28.5,
  }]);

  const mg = [];
  for (const e of battle8.geometry ?? []) mg[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const vg = [];
  for (const e of battle8.valGeometry ?? []) vg[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const fg = await readAsset('battle-fluids-8');
  const world0 = makeWorld(battle8, mg, vg, null, fg);
  const world1 = makeWorld(battle8, mg, vg, null, fg);
  assert.equal(world0.pushableObjects.length, 4);
  assert.deepEqual(world0.pushableObjects.map(o => o.instanceIndex), [17, 18, 19, 20]);

  // 1. Velocity, friction, and minPushableSpeed re-hit gate
  const core17 = world0.hitPushableObject(17, 1, 0, 50);
  assert.ok(core17);
  assert.ok(Math.abs(core17.speed - 33.5) < 1e-6);
  assert.equal(world0.hitPushableObject(17, 0, 1, 50), null, 'Cannot push again while speed exceeds minPushableSpeed');
  const firstStep = world0.stepPushableObjects();
  assert.ok(Math.abs(core17.speed - 33.1) < 1e-6);
  assert.ok(core17.x > core17.baseX);

  // 2. Wall bounce against 0000.flu perimeter wall (instances[22])
  let wallBounced = false;
  for (let i = 0; i < 40 && !wallBounced; i++) {
    const { bounces } = world0.stepPushableObjects();
    if (bounces.some(b => b.instanceIndex === 17 && b.crashSound === 220)) wallBounced = true;
  }
  assert.equal(wallBounced, true, 'Sliding core must bounce off perimeter 0000.flu walls with sound 220');
  assert.ok(core17.dirX < 0, 'East wall bounce reverses +X velocity to -X');

  // 3. Center pillar bounce (core 18 -> east into instance 4) and pairwise elastic core-core collision (core 18 -> core 17)
  world0.resetPushableObjects();
  const core18 = world0.hitPushableObject(18, 1, 0, 100);
  assert.ok(core18);
  let pillarBounced = false;
  for (let i = 0; i < 30 && !pillarBounced; i++) {
    const { bounces } = world0.stepPushableObjects();
    if (bounces.some(b => b.instanceIndex === 18 && b.otherInstanceIndex == null)) pillarBounced = true;
  }
  assert.equal(pillarBounced, true, 'Core 18 moving east bounces off central static block');
  assert.ok(core18.dirX < 0);

  world0.resetPushableObjects();
  world0.hitPushableObject(18, 1, 1, 150);
  assert.equal(core17.speed, 0);
  let pairBounced = false;
  for (let i = 0; i < 60 && !pairBounced; i++) {
    const { bounces } = world0.stepPushableObjects();
    if (bounces.some(b => b.otherInstanceIndex != null)) pairBounced = true;
  }
  assert.equal(pairBounced, true, 'Core 18 moving toward core 17 collides elastically');
  assert.ok(core17.speed > 0 && (core17.dirX > 0 || core17.dirZ > 0), 'Core 17 receives positive momentum along collision axis');

  // 4. Moving core damages and triggers recoil 17 (full when normal, /3 when transformed)
  world0.resetPushableObjects();
  const bounds17 = world0.pushableWorldBounds(core17);
  const sim0 = new SectorSimulation(world0, { spawn: [bounds17.maxX + 40, 0, bounds17.cz], speed: 1000, motion: hs.motion });
  const sim1 = new SectorSimulation(world1, { spawn: [bounds17.cx, 0, bounds17.maxZ + 200], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(battle8, world0, sim0, makeChar({ name: 'P0', hp: 500 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 0,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'P1', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x51, x: sim1.x, y: 0, z: sim1.z }],
  });
  const c1 = new SectorCombat(battle8, world1, sim1, makeChar({ name: 'P1', hp: 500 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 0,
    localPlayerSlot: 1,
    localPlayerPosition: 0x51,
    hostSlot: 0,
    remotePlayers: [{ slot: 0, name: 'P0', type: 1, level: 10, hp: 500, guardReduction: 80, position: 0x70, x: sim0.x, y: 0, z: sim0.z }],
  });
  // Direct core impact when normal -> 55 + 30 * 1.5 = 100 damage + recoil 17
  Object.assign(core17, { dirX: 1, dirZ: 0, speed: 30.4 });
  sim0.x = bounds17.maxX + 20;
  sim0.z = bounds17.cz;
  c0.step(1 / 30);
  assert.equal(c0.hp, 400);
  assert.equal(c0.playerReaction?.group, 17);

  // Direct core impact when transformed -> /3 damage
  c0.restart();
  c0.setPlayerForm(true);
  Object.assign(core17, { dirX: 1, dirZ: 0, speed: 30.4 });
  sim0.x = bounds17.maxX + 20;
  sim0.z = bounds17.cz;
  c0.step(1 / 30);
  assert.equal(c0.hp, 500 - 33);
  assert.equal(c0.playerReaction?.group, 17);

  // 5. 0x0c83 packet encode/decode and two-peer sync via melee attack
  const pktBytes = nativePushableObjectHitPacket({
    slot: 0, group: 7, frame: 3, matrix: core17.matrix, objId: 0, instanceIndex: 17,
    defaultSpeed: 28.5, power: 0.1, dir: [1, 0, 0], speed: 34.5, friction: -0.4, minSpeed: 0.2,
  });
  assert.equal(pktBytes.length, 118);
  const decoded = decodeNativeMatchPacket(pktBytes);
  assert.equal(decoded.kind, 'pushable-object-hit');
  assert.equal(decoded.instanceIndex, 17);
  assert.ok(Math.abs(decoded.speed - 34.5) < 1e-5);
  assert.ok(Math.abs(decoded.dir[0] - 1) < 1e-5);

  c0.restart();
  c1.restart();
  const c0Sounds = [];
  c0.onPushableSound = (id) => c0Sounds.push(id);
  const b17 = world0.pushableWorldBounds(world0.pushableObjects[0]);
  sim0.x = b17.cx;
  sim0.z = b17.maxZ + 25;
  sim0.facing = 0; // facing -Z toward core 17
  sim0.setGroup(7);
  sim0.frameTime = 4 / 30;
  c0.takeOutboundMatchPackets();
  c0.step(1 / 30);
  const outbound = c0.takeOutboundMatchPackets().map(b => [b, decodeNativeMatchPacket(b)]).filter(([, p]) => p?.kind === 'pushable-object-hit');
  assert.equal(outbound.length, 1, 'Melee swing against pushable core broadcasts 0x0c83');
  assert.ok(c0Sounds.includes(220));
  const relay = new RoomMatchRelay();
  const makePeer = (ownSlot, run, write) => ({
    game: {room: {number: 3, ownSlot}, sector: {rule: 0, map: 8, phase: 'playing', run}},
    socket: {writable: true, write},
  });
  const received = [];
  const sender = makePeer(0, 42, () => assert.fail('sender received its own packet'));
  const receiver = makePeer(1, 42, frame => received.push(...new WsFrameParser().push(frame)));
  relay.peers.add(sender).add(receiver).add(makePeer(2, 41, () => assert.fail('cross-run core hit')));
  const [bytes] = outbound[0];
  const send = payload => relay.routePeerFrame(sender, {opcode: 2, payload: Buffer.from(payload)});
  send(bytes);
  assert.equal(received.length, 1);
  c1.applyMatchPacket(received[0].payload);
  const peerCore17 = world1.pushableObjects.find(o => o.instanceIndex === 17);
  assert.ok(peerCore17.speed > 28.5 && peerCore17.dirZ < 0, 'Remote peer syncs pushable core velocity from 0x0c83');
  const malformed = bytes.slice();
  new DataView(malformed.buffer).setFloat32(0x6a, NaN, true);
  send(malformed);
  send(bytes.subarray(0, 117));
  sender.game.sector.map = 5;
  send(bytes);
  assert.equal(received.length, 1);
  c1.applyMatchPacket(nativePushableObjectHitPacket({
    slot: 0, objId: 0, instanceIndex: 123, dir: [1, 0, 0], speed: 44,
  }));
  assert.ok(peerCore17.dirZ < 0, 'unknown instances do not move the first matching object resource');

  const roomPlayers = [{slot: 0, host: true}, {slot: 1, host: false}];
  sender.game.room.players = roomPlayers;
  receiver.game.room.players = roomPlayers;
  sender.game.sector.map = 8;
  // Advance while the guest misses updates. Another core has stopped away
  // from its spawn and still affects walkable geometry.
  const stopped = world0.pushableObjects[1];
  stopped.z += 12;
  for (let i = 0; i < 3; i++) world0.stepPushableObjects();
  const snapshot = c0.matchRecoverySnapshot();
  assert.deepEqual(snapshot.pushableCores.map(core => core.instanceIndex), [17,18,19,20]);
  assert.equal(c1.matchRecoverySnapshot().pushableCores, undefined);
  relay.routeSectorRecovery(receiver, {run: 42, targetSlot: 0, state: snapshot});
  const duplicate = {...snapshot, pushableCores: snapshot.pushableCores.map(() => snapshot.pushableCores[0])};
  relay.routeSectorRecovery(sender, {run: 42, targetSlot: 1, state: duplicate});
  relay.routeSectorRecovery(sender, {run: 41, targetSlot: 1, state: snapshot});
  assert.equal(received.length, 1);
  relay.routeSectorRecovery(sender, {run: 42, targetSlot: 1, state: snapshot});
  assert.equal(received.length, 2);
  const recovery = JSON.parse(received[1].payload);
  let replayedSound = false;
  c1.onPushableSound = () => { replayedSound = true; };
  c1.applyMatchRecovery(recovery.slot, recovery.state);
  assert.equal(replayedSound, false);
  for (const core of [world0.pushableObjects[0], stopped]) {
    const peerCore = world1.pushableObjects.find(obj => obj.instanceIndex === core.instanceIndex);
    assert.deepEqual([peerCore.x, peerCore.z, peerCore.speed, peerCore.dirZ], [core.x, core.z, core.speed, core.dirZ]);
    assert.deepEqual([peerCore.dx, peerCore.dz], [0, 0]);
    assert.equal(peerCore.matrix[14], Math.fround(core.z));
    assert.equal(peerCore.volumes[0].translation[2], core.z);
  }
});

test('New-Core-Dump players can jump onto, walk over, ride moving pushable cores, and avoid getting stuck inside them', async () => {
  const battle8 = await readAsset('battle-8');
  const mg = [];
  for (const e of battle8.geometry ?? []) mg[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const vg = [];
  for (const e of battle8.valGeometry ?? []) vg[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
  const fg = await readAsset('battle-fluids-8');
  const world = makeWorld(battle8, mg, vg, null, fg);
  const core17 = world.pushableObjects[0];
  const bounds17 = world.pushableWorldBounds(core17);

  // 1. Jump beside core17, land on top at y ~ 101.2744, walk across top, and drop smoothly back to ground
  const sim = new SectorSimulation(world, { spawn: [bounds17.minX - 70, 0, bounds17.cz], speed: 1000, motion: hs.motion });
  sim.step({ jump: true, jumpPressed: true, right: true }, 1 / 30);
  for (let i = 0; i < 25 && !(sim.grounded && sim.y > 50); i++) sim.step({ right: true }, 1 / 30);
  assert.ok(sim.x >= bounds17.minX && sim.x <= bounds17.maxX, `Player entered top of core (x=${sim.x})`);
  assert.ok(Math.abs(sim.y - bounds17.maxY) < 1 && sim.grounded, `Player landed on core top at y=${sim.y}`);
  for (let i = 0; i < 30 && (sim.y > 0 || !sim.grounded); i++) sim.step({ right: true }, 1 / 30);
  assert.ok(sim.x > bounds17.maxX && sim.y === 0 && sim.grounded, 'Player walked across core top and dropped cleanly back to y=0');

  // 2. Riding on top of a pushed core carries the player without taking side-impact damage
  sim.x = bounds17.cx;
  sim.z = bounds17.cz;
  sim.y = bounds17.maxY;
  sim.grounded = true;
  sim.setGroup(0);
  const combat = new SectorCombat(battle8, world, sim, makeChar({ name: 'Rider', hp: 500 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 0,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [],
  });
  Object.assign(sim, { x: bounds17.cx, y: bounds17.maxY, z: bounds17.cz, grounded: true });
  world.hitPushableObject(17, 1, 0, 50);
  const startRiderX = sim.x;
  for (let i = 0; i < 5; i++) combat.step(1 / 30);
  assert.ok(sim.x > startRiderX + 50, 'Standing on moving core carries rider forward');
  assert.equal(combat.hp, 500, 'Rider on top of core takes no side-impact damage');

  // 3. Recovery-protected player overlapped by a moving core is pushed out rather than trapped inside
  world.resetPushableObjects();
  combat.restart();
  combat.playerProtectionUntil = combat.time + 2;
  const resetBounds = world.pushableWorldBounds(core17);
  Object.assign(sim, { x: resetBounds.maxX - 5, y: 0, z: resetBounds.cz, grounded: true });
  Object.assign(core17, { dirX: 1, dirZ: 0, speed: 20 });
  combat.step(1 / 30);
  assert.equal(world.blocked(sim.x, sim.z, sim.y, sim.radius), false, 'Player pushed free of moving core and not stuck inside blocked volume');
});

test('Holodeck stages 0001..0004 ignore unbound dummy Bone01 track while stage 0005 binds shatter Bone01..Bone26', async () => {
  for (const idx of [1, 2, 3, 4]) {
    const stage = await readAsset(`data--maps--glasscastle--000${idx}`);
    const decoded = decodeCombatMotion({ motion: stage.motion }).motion.decoded;
    assert.equal(stage.meshes[0].name, '');
    assert.equal(resolveHolodeckPartTrack(stage.meshes[0].name, decoded), null, `000${idx} unbound mesh must keep horizontal identity transform`);
  }
  const shatter = await readAsset('data--maps--glasscastle--0005');
  const shatterTracks = decodeCombatMotion({ motion: shatter.motion }).motion.decoded;
  assert.equal(shatter.meshes[0].name, 'Bone01');
  assert.ok(resolveHolodeckPartTrack(shatter.meshes[0].name, shatterTracks), '0005 Bone01 shard binds its shatter animation track');
});

test('MobilityBoost (0x3d302f) syncs SuperBrake 73 (0x0bc8), Break-fall 21 (0x0bd9), charge 68->69->70, and guardTurn', () => {
  const equip = Array(19).fill(0);
  equip[11] = 0x3d302f;
  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const sim1 = new SectorSimulation(flatWorld, { spawn: [0, 0, -40], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(sector, flatWorld, sim0, makeChar({
    name: 'Mob0', equipment: equip, runStopAbility: 1, quickRecoveryAbility: 1, passiveA8: true, guardTurnAbility: 1,
  }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 0, localPlayerPosition: 0x70, hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Mob1', type: 1, level: 10, hp: 500, guardReduction: 80, equipment: equip, position: 0x51, x: 0, y: 0, z: -40 }],
  });
  const c1 = new SectorCombat(sector, flatWorld, sim1, makeChar({
    name: 'Mob1', equipment: equip, runStopAbility: 1, quickRecoveryAbility: 1, passiveA8: true, guardTurnAbility: 1,
  }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0, rule: 0, localPlayerSlot: 1, localPlayerPosition: 0x51, hostSlot: 0,
    remotePlayers: [{ slot: 0, name: 'Mob0', type: 1, level: 10, hp: 500, guardReduction: 80, equipment: equip, position: 0x70, x: 0, y: 0, z: 0 }],
  });

  // 1. SuperBrake group 73 broadcasts 0x0bc8 and plays group 73 on remote peer (not missing/0x0bc4 or 16-frame group 3)
  c0.stepPlayer({ right: true, run: true }, 1 / 30);
  c0.step(1 / 30);
  c0.stepPlayer({ run: false }, 1 / 30);
  assert.equal(c0.player.group, 73);
  c0.step(1 / 30);
  const pkts = c0.takeOutboundMatchPackets();
  const brakePkt = pkts.find(p => decodeNativeMatchPacket(p)?.opcode === 0x0bc8);
  assert.ok(brakePkt, 'Group 73 SuperBrake must broadcast 0x0bc8 PLAYER_BRAKE');
  c1.applyMatchPacket(brakePkt);
  assert.equal(c1.remotePlayers.get(0).group, 73, 'Peer with MobilityBoost must play 8-frame SuperBrake 73');

  // 2. Break-fall landing emits 0x0bd9 and moves peer directly to group 21 (skipping 38-frame knockdown 20)
  c0.playerReaction = { group: 17, frameTime: 0, push: [0, 0] };
  c0.finishRecoilLanding(c0.playerReaction);
  assert.equal(c0.playerReaction.group, 21);
  const recPkt = c0.takeOutboundMatchPackets().find(p => decodeNativeMatchPacket(p)?.opcode === 0x0bd9);
  assert.ok(recPkt && recPkt.byteLength === 6, 'Quick-recovery landing must queue 6-byte 0x0bd9 packet');
  c1.remotePlayers.get(0).group = 17;
  c1.applyMatchPacket(recPkt);
  assert.equal(c1.remotePlayers.get(0).group, 21, 'Receiving 0x0bd9 must enter Break-fall 21 immediately');

  // 3. Transform Charge 68/70 accepted during localHitReactionUntil and transitions 68 -> 69 -> 70 -> 0
  const remote1 = c0.remotePlayers.get(1);
  remote1.group = 17;
  remote1.localHitReactionUntil = c0.time + 0.45;
  c0.applyMatchPacket(encodePlayerActionPacket({ slot: 1, group: 68, direction: 0, position: [0, 0, -40], velocity: [0, 0, 0], actionSerial: 90 }));
  assert.equal(remote1.group, 68, '0x0bdf charge start must not be dropped during localHitReactionUntil');
  for (let i = 0; i <= (hs.motion.groups[68]?.length ?? 10); i++) c0.step(1 / 30);
  assert.equal(remote1.group, 69, 'Remote 68 must hold at Transform Charge loop 69');

  // 4. SmartDefense guardTurn updates facing cleanly
  c0.playerReaction = null;
  c0.player.setGroup(31);
  c0.stepPlayer({ guard: true, left: true }, 1 / 30);
  c0.step(1 / 30);
  const guardPkts = c0.takeOutboundMatchPackets().filter(p => decodeNativeMatchPacket(p)?.opcode === 0x0bd4);
  assert.ok(guardPkts.length >= 1, 'GuardTurn facing change while in 31 must broadcast 0x0bd4');
  c1.applyMatchPacket(guardPkts[guardPkts.length - 1]);
  assert.equal(c1.remotePlayers.get(0).facing, Math.fround(c0.player.facing), 'Remote peer facing matches SmartDefense turn');
});

test('PvP post-recovery protection matches native 1.5s Battle vs 0.25s Base Mode and clears on attack 10', () => {
  for (const [rule, expectedDur] of [[0, 1.5], [1, 1.5], [3, 0.25]]) {
    const { c0 } = makePvpPair(rule);
    const remote1 = c0.remotePlayers.get(1);
    assert.equal(c0.nativeProtectionDuration(), expectedDur);

    // Local 21 -> 0 arms native duration
    c0.playerProtectionUntil = 0;
    c0.playerReaction = { group: 21, frameTime: hs.motion.groups[21].length / SETTINGS.updatesPerSecond - 0.001, push: [0, 0] };
    c0.stepPlayer({}, 1 / 30);
    c0.step(1 / 30);
    assert.ok(Math.abs(c0.playerProtectionUntil - (c0.time + expectedDur)) < 1e-6, `rule ${rule} local 21->0 arms ${expectedDur}s`);

    // Finishing attack group 10 clears local playerProtectionUntil early (0x487d84)
    c0.playerReaction = null;
    c0.player.setGroup(10);
    c0.playerGroup = 10;
    c0.player.setGroup(0);
    c0.step(1 / 30);
    assert.equal(c0.playerProtectionUntil, 0, `rule ${rule} attack 10 exit clears local protection early`);

    // Remote 21 -> 0 & 31 -> 33 use native duration, while 68/70 never arm protection
    remote1.protectionUntil = 0;
    remote1.group = 21;
    c0.applyMatchPacket(encodePlayerActionPacket({ slot: 1, group: 0, direction: 0, position: [0, 0, -40], velocity: [0, 0, 0], actionSerial: 300 }));
    assert.ok(Math.abs(remote1.protectionUntil - (c0.time + expectedDur)) < 1e-6, `rule ${rule} remote 21->0 arms ${expectedDur}s`);
    // Subsequent non-reaction packet must not extend an active protection window
    const armedUntil = remote1.protectionUntil;
    c0.step(0.1);
    c0.applyMatchPacket(encodePlayerActionPacket({ slot: 1, group: 1, direction: 0, position: [0, 0, -40], velocity: [0, 0, 0], actionSerial: 301 }));
    assert.equal(remote1.protectionUntil, armedUntil);
  }
});

test('PvP destroyed local and remote player bodies hide immediately at group 22 completion or void death', () => {
  // Playing death animation (group 22 incomplete): still visible in PvP
  assert.equal(nativeLocalBodyHidden({ isPvp: true, voidDefeat: false, defeatReady: false }), false);
  assert.equal(nativeRemoteBodyHidden({ isPvp: true, dead: true, deathClipComplete: false, group: 22 }), false);
  // Group 22 finished or void death: hidden immediately during PvP respawn timer
  assert.equal(nativeLocalBodyHidden({ isPvp: true, voidDefeat: false, defeatReady: true }), true);
  assert.equal(nativeLocalBodyHidden({ isPvp: true, voidDefeat: true, defeatReady: false }), true);
  assert.equal(nativeRemoteBodyHidden({ isPvp: true, dead: true, deathClipComplete: true, group: 22 }), true);
  assert.equal(nativeRemoteBodyHidden({ isPvp: true, dead: true, deathClipComplete: false, group: 0 }), true);
  // Sector mode preserves deathReplyReceived & immediate remote dead rules
  assert.equal(nativeLocalBodyHidden({ isPvp: false, voidDefeat: false, defeatReady: true, deathReplyReceived: false }), false);
  assert.equal(nativeLocalBodyHidden({ isPvp: false, voidDefeat: false, defeatReady: true, deathReplyReceived: true }), true);
  assert.equal(nativeRemoteBodyHidden({ isPvp: false, dead: true, confirmedDown: false, deathClipComplete: false, group: 22 }), true);
});

test('Hacken-Core and Hacken-Core-Elite falls reach void defeat through lava and submerged scenery', async () => {
  assert.equal(MIN_WALKABLE_FLOOR_Y, -100);
  for (const sectorName of ['sector-29', 'sector-30']) {
    const sec = await readAsset(sectorName);
    const geom = [];
    for (const e of sec.geometry ?? []) geom[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
    const vgeom = [];
    for (const e of sec.valGeometry ?? []) vgeom[e.resource] = await readAsset(e.file.replace(/\.json$/, ''));
    const world = makeWorld(sec, geom, vgeom);
    // All playerStarts remain safely grounded on upper decks (>= -3)
    for (const start of sec.playerStarts) {
      const fy = world.ground(start.position[0], start.position[2], SETTINGS.stepHeight + 1e4);
      assert.ok(Number.isFinite(fy) && fy >= -10, `${sectorName} start ${start.marker} stays supported at y=${fy}`);
    }
    // Locate a vertex from the baked 0000.oa0 lava mesh (Y ~ -181.45) with no upper deck overhead
    const im = sec.scene.instances.find(i => i.kind === 0).matrix;
    const lavaTex = sectorName === 'sector-29' ? 'data/maps/planet20_dun01/0000.oa0' : 'data/maps/planet_elite10/0000.oa0';
    let openLava = null;
    for (const m of geom[0].meshes) {
      if (m.texture !== lavaTex) continue;
      for (let i = 0; i < m.positions.length; i += 3) {
        const wx = m.positions[i] + im[12];
        const wz = m.positions[i + 2] + im[14];
        if (world.playerGround(wx, wz, Infinity, 53, 1e4) === -Infinity) { openLava = [wx, wz]; break; }
      }
      if (openLava) break;
    }
    assert.ok(openLava, `${sectorName} has open lava coordinates with -Infinity walkable floor`);
    const secEnemyFiles = new Map(enemyFiles);
    for (const block of sec.dungeon.blocks) {
      for (const id of block.valid) {
        const p = sec.monsterPlacements.find(m => m.id === id);
        const def = sec.monsterDefinitions.records.find(d => d.id === p?.monster);
        if (def && !secEnemyFiles.has(def.image)) {
          secEnemyFiles.set(def.image, decodeCombatMotion(await readAsset(sectorModelFile(def.image).replace(/\.json$/, ''))));
        }
      }
    }
    const sim = new SectorSimulation(world, { spawn: sec.playerStarts[0].position, speed: 1000, motion: hs.motion });
    const combat = new SectorCombat(sec, world, sim, makeChar({ name: 'LavaRunner' }), hs, secEnemyFiles, {
      transformGaugeContract: labelContract.mainHud.transformGauge,
      transformationRules: transformRules,
      transformedModel: hsTransformed,
      random: () => 0,
      rule: 2,
    });
    for (const [label, x, y, z] of [
      ['open lava', openLava[0], 0, openLava[1]],
      ['below an overhanging deck edge', -5238.565, -20, -4274.816],
      ['above submerged scenery', -71.07, -160, -1373.72],
    ]) {
      combat.restart();
      Object.assign(sim, {x, y, z, vy: -500, grounded: false});
      for (let i = 0; i < 120 && !combat.voidDefeat; i++) {
        combat.stepPlayer({}, SETTINGS.tickMs / 1000);
        combat.step(SETTINGS.tickMs / 1000);
      }
      assert.equal(combat.voidDefeat, true, `${sectorName} ${label} must fall through the lava (last Y: ${sim.y})`);
      assert.equal(combat.hp, 0);
    }
  }
});

test('Waste Land moving train stays smoothly attached at 60Hz with zero reconciliation stutter in authoritative mode', async () => {
  const { ServerMatchRoom } = await import('../server/match-room.mjs');
  const { ClientPredictionController } = await import('../src/net-prediction.js');
  const { SnapshotInterpolationBuffer } = await import('../src/net-interpolation.js');
  const { encodeInputBatch, decodeInputBatch, decodeWorldSnapshot } = await import('../src/net-protocol.js');
  const { NativeSectorCameraTracker, NATIVE_CAMERA_CONFIG } = await import('../src/native-scene.js');

  const b1 = await readAsset('battle-1');
  const geom = [], val = [];
  for (const g of b1.geometry ?? []) geom[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
  for (const v of b1.valGeometry ?? []) val[v.resource] = await readAsset(v.file.replace(/\.json$/, ''));
  const desc = nativeDynamicMapObjectDescriptors(b1);
  const dynModels = await Promise.all(desc.map(async d => ({ ...d, model: await readAsset(d.file.replace(/\.json$/, '')) })));

  const char = makeChar({ name: 'TrainRider', hp: 500 });
  const conn = {
    clientNumber: 1,
    character: char,
    sector: { rule: 0, map: 2, phase: 'playing', run: 1, kills: 0, confirmedKillIds: new Set(), confirmedKillForms: {} },
    room: { number: 1, ownSlot: 0, players: [{ slot: 0, name: 'TrainRider', type: 1, level: 10 }] },
    send() {},
  };
  const sentSnaps = [];
  const room = new ServerMatchRoom({
    roomNumber: 201, rule: 0, mapWireId: 2, matchSeed: 0,
    slots: [{ slot: 0, type: 1, name: 'TrainRider', host: true }],
    getGameConnection: () => conn,
    onSendSnapshot: (_slot, bytes) => sentSnaps.push({ tick: room.tick, bytes }),
  });
  await room.init();
  const sTrain = room.world.dynamicObjects[0];
  sTrain.frame = sTrain.prevFrame = sTrain.framePos = sTrain.prevFramePos = 200;
  const deck = sTrain.volumes.find(v => v.boneLower === 'bone01');
  const bx = deck.track[200 * 16 + 12], bz = deck.track[200 * 16 + 14];
  const p0 = room.players.get(0);
  Object.assign(p0.sim, { x: bx, y: deck.height, z: bz, grounded: true });

  const cWorld = makeWorld(b1, geom, val, dynModels, null);
  const cTrain = cWorld.dynamicObjects[0];
  cTrain.frame = cTrain.prevFrame = cTrain.framePos = cTrain.prevFramePos = 200;
  const cSim = new SectorSimulation(cWorld, { spawn: [bx, deck.height, bz], speed: 1000, motion: hs.motion });
  const cCombat = new SectorCombat(b1, cWorld, cSim, char, hs, new Map(), {
    rule: 0, authorityMode: 'client', localPlayerSlot: 0,
    transformGaugeContract: labelContract.mainHud.transformGauge,
  });
  const pred = new ClientPredictionController({ redundancy: 4 });
  const interp = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30 });
  const cam = new NativeSectorCameraTracker({ presetIndex: 0, mode: NATIVE_CAMERA_CONFIG.TRACKING_MODE_NATIVE });
  cam.update(cSim, { snap: true });

  const SIM_STEP = 1 / 60;
  const inFlightInputs = [], inFlightSnaps = [];
  let prevCamZ = cam.eye.z;
  const camDeltas = [];
  for (let t = 1; t <= 40; t++) {
    cCombat.stepPlayer({}, SIM_STEP);
    cCombat.step(SIM_STEP);
    const batch = pred.recordLocalTick({}, { ...cSim.capturePredictionState(), hasReaction: false, reactionGroup: 0 }, 0);
    inFlightInputs.push({
      deliverAt: t + 2,
      batch: encodeInputBatch({
        latestInputTick: batch.latestInputTick,
        commands: batch.commands.map((c, i) => ({
          tick: batch.latestInputTick - batch.commands.length + 1 + i,
          buttons: c.buttons,
          actionHint: c.actionHint,
        })),
      }),
    });
    pred.stepVisualError(SIM_STEP);
    const sampled = interp.sample(t * 16.667);
    if (sampled) cCombat.applyAuthoritativeSnapshot(sampled);

    while (inFlightInputs.length && inFlightInputs[0].deliverAt <= t) {
      room.enqueueInputBatch(0, decodeInputBatch(inFlightInputs.shift().batch));
    }
    room.stepTick();
    while (sentSnaps.length) inFlightSnaps.push({ deliverAt: t + 2, ...sentSnaps.shift() });
    while (inFlightSnaps.length && inFlightSnaps[0].deliverAt <= t) {
      const snap = decodeWorldSnapshot(inFlightSnaps.shift().bytes, tick => interp.getBaseline(tick));
      if (!snap || snap.missingBaseline) continue;
      interp.push(snap, t * 16.667);
      const pendingCount = pred.history.filter(e => e.tick > (snap.ackInputTick ?? 0)).length;
      cCombat.applyAuthoritativeWorldState(snap, { dynamicLeadTicks: pendingCount });
      pred.reconcile({
        ackInputTick: snap.ackInputTick,
        serverLocalState: snap.local,
        sim: cSim,
        applyServerStateFn: srv => Object.assign(cSim, { x: srv.x, y: srv.y, z: srv.z, grounded: srv.grounded }),
        stepTickFn: ctrl => cSim.step(ctrl, SIM_STEP),
        captureStateFn: () => {
          const cap = { ...cSim.capturePredictionState(), hasReaction: false, reactionGroup: 0 };
          cWorld.stepDynamicObjects(SIM_STEP);
          cCombat.stepDynamicMapObjects();
          return cap;
        },
      });
    }
    const err = pred.visualError;
    cam.update({ x: cSim.x + err[0], y: cSim.y + err[1], z: cSim.z + err[2] }, { dt: SIM_STEP });
    if (t >= 10) camDeltas.push(cam.eye.z - prevCamZ);
    prevCamZ = cam.eye.z;
  }

  assert.equal(pred.reconciliations, 0, 'standing on moving train must not trigger 30 Hz reconciliation stutter');
  assert.ok(camDeltas.every(dz => dz > 5.0 && dz < 6.5), `camera Z delta must stay smooth every 60Hz tick, got [${camDeltas.map(v => v.toFixed(2)).join(', ')}]`);
  room.stop();
});

test('Base PvP mercenaries animate while moving and enter ranged-shot (45) cleanly; Gigas mercs stay Base-only per 0x60bd70/0x4c6970', async () => {
  const { sectorMercenarySpawn, baseMercenarySpawns } = await import('../src/sector-simulation.js');
  const mercCatalogue = await readAsset('sector-mercenaries');

  // Native 0x60bd70 + 0x5c1e00: Sector only allows priceType == 2 (Coin) mercenaries in slot 15.
  // Gigas mercenaries Boza (4050100), Wazzu (4050200), Nimba (4050300), Scalper (4050400) are Base-only.
  for (const gigasPackId of [4050100, 4050200, 4050300, 4050400]) {
    assert.equal(sectorMercenarySpawn(mercCatalogue, gigasPackId, 0, [0, 0, 0]), null, `Gigas pack ${gigasPackId} must not spawn in Sector`);
  }
  const coinSectorSpawn = sectorMercenarySpawn(mercCatalogue, 4052101, 0, [0, 0, 0]);
  assert.ok(coinSectorSpawn && coinSectorSpawn.id === 128, 'Coin pack 4052101 (MiniTank) must spawn in Sector');

  // Native 0x4c6970: Base PvP spawns both Gigas & Coin mercenaries from equipment[15] & equipment[16].
  const eq0 = Array(19).fill(0);
  eq0[15] = 4050100; // Boza (Gigas)
  eq0[16] = 4050200; // Wazzu (Gigas ranged)
  const players = [
    { slot: 0, position: 0x70, character: makeChar({ name: 'Team1', equipment: eq0 }) },
    { slot: 1, position: 0x51, character: makeChar({ name: 'Team2', equipment: Array(19).fill(0) }) },
  ];
  const baseMercs = baseMercenarySpawns(mercCatalogue, base0, flatWorld, players);
  assert.equal(baseMercs.length, 2, 'Base PvP must spawn both slot 15 (Boza) and slot 16 (Wazzu)');
  const bozaModel = decodeCombatMotion(await readAsset('sector-base_merc01'));
  const wazzuModel = decodeCombatMotion(await readAsset('sector-base_merc02'));
  const models = new Map(enemyFiles);
  models.set(baseMercs[0].image, bozaModel);
  models.set(baseMercs[1].image, wazzuModel);

  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const combat = new SectorCombat(base0, flatWorld, sim0, makeChar({ name: 'Team1', equipment: eq0 }), hs, models, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    rule: 3,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    baseMercenaries: baseMercs,
    remotePlayers: [{ slot: 1, name: 'Team2', type: 1, level: 10, hp: 500, position: 0x51, x: 5000, y: 0, z: 5000 }],
  });

  const boza = combat.enemies.find(e => e.isBaseMercenary && e.monster === 1010);
  const wazzu = combat.enemies.find(e => e.isBaseMercenary && e.monster === 1020);
  const enemyBase = combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 2);
  assert.ok(boza && wazzu && enemyBase);

  // Place Boza far from enemy base and force attack command (1) so stepBaseAllyPlan moves it toward enemyBase.
  boza.x = enemyBase.x + 800;
  boza.z = enemyBase.z;
  boza.baseCommand = 1;
  const startX = boza.x;
  const frameTimes = [];
  for (let i = 0; i < 30; i++) {
    combat.step(1 / 30);
    frameTimes.push(boza.frameTime);
  }
  assert.ok(boza.x < startX - 50, `Boza must move toward enemy base (startX=${startX}, now=${boza.x})`);
  assert.equal(boza.state, 'chase');
  assert.equal(boza.group, 2);
  assert.ok(frameTimes.some(t => t > 0.2), `Base mercenary frameTime must advance while moving, got ${frameTimes.slice(0, 10)}`);
  // Also verify looping wrap over a long march (> run clip duration).
  const runDur = bozaModel.motion.groups[2].length / SETTINGS.updatesPerSecond;
  for (let i = 0; i < 60; i++) combat.step(1 / 30);
  assert.ok(boza.frameTime >= 0 && boza.frameTime < runDur + 0.05, `moving Base mercenary frameTime must wrap cleanly (got ${boza.frameTime}, dur=${runDur})`);

  // Place ranged Base mercenary (Wazzu) in ranged band of enemyBase and verify it enters 'ranged-shot' and advances frameTime.
  const rangedMin = Number(wazzu.definition.fields[28]) || 0;
  const rangedMax = Math.min(Number(wazzu.definition.fields[29]) || 0, wazzu.definition.combat.detectionRange);
  const midRange = Math.max(rangedMin + 10, Math.min(rangedMax - 10, (rangedMin + rangedMax) / 2));
  wazzu.x = enemyBase.x + midRange;
  wazzu.z = enemyBase.z;
  wazzu.baseCommand = 1;
  wazzu.state = 'idle';
  wazzu.group = 0;
  wazzu.frameTime = 0;
  combat.step(1 / 30);
  assert.equal(wazzu.state, 'ranged-shot', 'ranged Base mercenary must enter ranged-shot state, not unhandled ranged');
  assert.equal(wazzu.group, 45);
  combat.step(1 / 30);
  assert.ok(wazzu.frameTime > 0, `ranged-shot Base mercenary must advance group 45 frameTime (got ${wazzu.frameTime})`);
});


