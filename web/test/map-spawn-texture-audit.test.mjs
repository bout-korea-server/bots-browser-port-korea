import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { detectTextureFormat, fetchNativeTexture, nativeTextureQualityPath } from '../src/texture-format.js';
import { nativeMapStageOneTexturePath } from '../src/native-geometry.js';
import {
  makeWorld,
  SectorSimulation,
  matchPlayerStart,
  sectorPlayerSpawn,
  nativeAirborneHoldFrame,
  MIN_WALKABLE_FLOOR_Y,
  MAX_WALKABLE_FLOOR_Y,
  SETTINGS,
} from '../src/sector-simulation.js';
import { SectorCombat, decodeCombatMotion } from '../src/sector-combat.js';
import {
  NATIVE_P2P_OPCODE,
  encodePlayerActionPacket,
  encodePlayerHitPacket,
  encodePlayerVitalsPacket,
  encodePlayerReactionPosePacket,
  decodeNativeMatchPacket,
} from '../src/sector-net.js';

const readAsset = async (name) => JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));

test('all 48 maps exclude skybox floors, keep true multi-level OBJ decks free of fallbackFloor, and spawn every slot clear of solid volumes', async () => {
  const mapEntries = [
    ...Array.from({ length: 31 }, (_, i) => ['sector', i]),
    ...Array.from({ length: 9 }, (_, i) => ['battle', i]),
    ...Array.from({ length: 8 }, (_, i) => ['base', i]),
  ];

  for (const [prefix, id] of mapEntries) {
    const sector = await readAsset(`${prefix}-${id}`);
    const mapGeo = [];
    for (const g of sector.geometry ?? []) mapGeo[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
    const valGeo = [];
    for (const g of sector.valGeometry ?? []) valGeo[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
    let fluGeo = null;
    try {
      fluGeo = await readAsset(`${prefix}-fluids-${id}`);
    } catch {
      fluGeo = null;
    }

    const world = makeWorld(sector, mapGeo, valGeo, [], fluGeo);

    // Ghost Ship, Escape the Deck, and Macro Passage must NOT generate synthetic fallbackFloor=0 slab.
    if (prefix === 'sector' && [17, 19, 24, 25].includes(id)) {
      assert.equal(world.fallbackFloor, null, `${prefix}-${id} (${sector.name}) must keep fallbackFloor === null`);
    }

    const rule = prefix === 'battle' ? 0 : prefix === 'base' ? 3 : 2;
    const starts = prefix === 'battle' && sector.individualStarts?.length ? sector.individualStarts : (sector.playerStarts ?? []);
    const slotCount = Math.min(8, Math.max(1, starts.length));

    if (rule === 2) {
      for (const seed of [0, 1]) {
        for (let slot = 0; slot < 8; slot++) {
          const marker = seed === 0 ? slot : 7 - slot;
          const expected = starts[marker];
          const start = matchPlayerStart(sector, { slot, seed, world });
          const [x, y, z] = start.position;
          assert.deepEqual([x,z], [expected.position[0],expected.position[2]]);
          assert.equal(start.facing, expected.direction * Math.PI / 4);
          if (id === 14 && marker === 6) assert.ok(Math.abs(y - 128.593) < 0.001, 'Macro-Storage marker 6');
          else assert.equal(y, 0, `sector-${id} marker ${marker}`);

          if ([0, 2, 14].includes(id)) {
            const player = new SectorSimulation(world, {
              spawn: start.position, spawnFacing: start.facing, useAuthoredSpawnHeight: true,
            });
            assert.deepEqual([player.x, player.y, player.z, player.facing], [x,y,z,start.facing]);
            player.step({}, 1 / 60);
            assert.deepEqual([player.x, player.z, player.facing], [x,z,start.facing]);
            assert.ok(Number.isFinite(player.y));
            player.reset();
            assert.deepEqual([player.x, player.y, player.z, player.facing], [x,y,z,start.facing]);
          }
        }
      }
    }

    for (let slot = 0; slot < slotCount; slot++) {
      const pos = rule === 2
        ? sectorPlayerSpawn(sector, slot, world)
        : matchPlayerStart(sector, { rule, slot, position: slot % 2 === 0 ? 0x70 : 0x51, seed: 0, teamIndex: Math.floor(slot / 2), world }).position;
      const [x, y, z] = pos;
      assert.ok(Number.isFinite(y), `${prefix}-${id} slot ${slot} y must be finite`);
      assert.ok(y >= MIN_WALKABLE_FLOOR_Y && y <= MAX_WALKABLE_FLOOR_Y, `${prefix}-${id} slot ${slot} y=${y} out of walkable range`);
      assert.equal(world.blocked(x, z, y, 26, false), false, `${prefix}-${id} (${sector.name}) slot ${slot} must not spawn embedded inside a solid volume at [${x}, ${y}, ${z}]`);

      if (prefix === 'sector' && id === 22) {
        assert.ok(y < 50, `Treasure-Depot (sector-22) slot ${slot} must spawn on floor (<50), not skybox (got ${y})`);
      }
      if (prefix === 'sector' && id === 28 && slot === 6) {
        assert.ok(y < 100, `Lower-Hackenn (sector-28) slot 6 must spawn on ground (<100), not roof (got ${y})`);
      }
    }
  }
});

test('long falls from great heights, mid-air attacks, and Field Gun off ledges maintain airborne pose until landing', async () => {
  const hs = decodeCombatMotion(await readAsset('sector-hs'));
  const ledgeWorld = {
    ground: (x, _z, c) => (x < 120 && c >= 700) ? 700 : 0,
    playerGround: (x, _z, c) => (x < 120 && c >= 700) ? 700 : 0,
    blocked: () => false,
    volumes: [],
  };
  const dt = 1 / SETTINGS.updatesPerSecond;

  // 1. Running off a ledge seeds group 5 at the native entry frame.
  const simRun = new SectorSimulation(ledgeWorld, { spawn: [95, 700, 0], speed: 1000, motion: hs.motion });
  simRun.facing = -Math.PI / 2;
  const clip5Len = hs.motion.groups[5].length;
  for (let i = 0; i < 40 && simRun.grounded; i++) simRun.step({ right: true, run: true }, dt);
  assert.equal(simRun.group,5);
  assert.equal(simRun.motionFrame,Math.trunc(clip5Len/2)+1,'ledge entry must not double-step the visual clock');
  // A deeper running fall reaches the terminal frame before landing at y=0.
  const simDeep = new SectorSimulation({ ground: (x) => (x < 120 ? 1200 : 0), blocked: () => false, volumes: [] }, { spawn: [95, 1200, 0], speed: 1000, motion: hs.motion });
  let sawHold = false;
  for (let i = 0; i < 45; i++) {
    simDeep.step({ right: true, run: true }, dt);
    if (!simDeep.grounded && [4, 5].includes(simDeep.group)) {
      const h = nativeAirborneHoldFrame(hs.motion, simDeep.group);
      assert.ok(simDeep.motionFrame <= h);
      if (simDeep.motionFrame === h) sawHold = true;
    }
    if (simDeep.grounded && simDeep.y < 10) break;
  }
  assert.ok(sawHold, 'must hold nativeAirborneHoldFrame while descending from height');
  assert.equal(simDeep.grounded, true);
  assert.equal(simDeep.group, 0);

  // 2. A high air attack keeps the final pose of its own clip.
  const simAirAtk = new SectorSimulation({ ground: () => 0, blocked: () => false, volumes: [] }, { spawn: [0, 3000, 0], speed: 1000, motion: hs.motion });
  simAirAtk.y = 3000;
  simAirAtk.jumpGroup = 5;
  simAirAtk.jumpFlight = { group: 5, age: 0.4, baseY: 3000 };
  simAirAtk.grounded = false;
  simAirAtk.setGroup(12);
  const len12 = hs.motion.groups[12].length;
  for (let i = 0; i < len12 + 2; i++) simAirAtk.step({}, dt);
  assert.equal(simAirAtk.grounded, false);
  assert.equal(simAirAtk.group,12);
  assert.equal(simAirAtk.motionFrame,len12-1);

  // 3. Field Gun (group 33) finishing while airborne transitions to ledge fall (group 4).
  let gunFloor = 500;
  const simGun = new SectorSimulation({ ground: () => gunFloor, blocked: () => false, volumes: [] }, { spawn: [0, 500, 0], speed: 1000, motion: hs.motion });
  simGun.setGroup(33);
  simGun.grounded = false;
  gunFloor = -Infinity;
  const len33 = hs.motion.groups[33].length;
  for (let i = 0; i < len33 + 1; i++) simGun.step({}, dt);
  assert.equal(simGun.group, 4, 'Field Gun finishing in midair must enter ledge fall 4');
});

test('PvP sync fixes: matchPlayerStart remote spawn, ledge fall negative vy, in-air jumpAge preservation, guard/reaction sync, 0x0bdc vitals & hit reconciliation', async () => {
  const sector0 = await readAsset('sector-0');
  const battle0 = await readAsset('battle-0');
  const hs = decodeCombatMotion(await readAsset('sector-hs'));
  const labelContract = await readAsset('combat-labels');
  const transformRules = await readAsset('player-transformation');
  const enemyFiles = new Map();
  for (const name of ['planet01_mon01', 'planet01_mon02', 'planet01_mon03', 'planet01_mon04', '..\\iobjs\\iobj_tong']) {
    enemyFiles.set(name, decodeCombatMotion(await readAsset('sector-' + (name.startsWith('..') ? 'iobj_tong' : name))));
  }
  const flatWorld = { ground: () => 0, playerGround: () => 0, blocked: () => false, volumes: [] };

  const makeChar = (name) => ({
    name, type: 1, level: 10, hp: 500, speed: 1000,
    attackMin: 50, attackMax: 60, transformedAttackMin: 90, transformedAttackMax: 110,
    guardReduction: 800, criticalChance: 0, evade: 0, transformGaugeCapacity: 1000,
    transformEfficiencyAbility: 0, equipment: Array(19).fill(0),
  });

  // 1. Remote PvP players use matchPlayerStart (not sectorPlayerSpawn) when x is omitted.
  const b0Geo = [];
  for (const g of battle0.geometry) b0Geo[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
  const b0Flu = await readAsset('battle-fluids-0');
  const b0World = makeWorld(battle0, b0Geo, [], [], b0Flu);
  const start0 = matchPlayerStart(battle0, { rule: 0, slot: 0, position: 0x70, seed: 3, world: b0World });
  const expectedStart1 = matchPlayerStart(battle0, { rule: 0, slot: 1, position: 0x51, seed: 3, world: b0World });
  const simB0 = new SectorSimulation(b0World, { spawn: start0.position, speed: 1000, motion: hs.motion });
  const cB0 = new SectorCombat(battle0, b0World, simB0, makeChar('P0'), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    rule: 0,
    matchSeed: 3,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'P1', type: 1, level: 10, hp: 500, position: 0x51 }],
  });
  const rB0 = cB0.remotePlayers.get(1);
  assert.deepEqual([rB0.x, rB0.y, rB0.z], expectedStart1.position);

  // Pair on flatWorld for P2P tests
  const sim0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const sim1 = new SectorSimulation(flatWorld, { spawn: [0, 0, -40], speed: 1000, motion: hs.motion });
  const c0 = new SectorCombat(sector0, flatWorld, sim0, makeChar('P0'), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    random: () => 0,
    rule: 0,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'P1', type: 1, level: 10, hp: 500, guardReduction: 800, position: 0x51, x: 0, y: 0, z: -40 }],
  });
  const c1 = new SectorCombat(sector0, flatWorld, sim1, makeChar('P1'), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    random: () => 0,
    rule: 0,
    localPlayerSlot: 1,
    localPlayerPosition: 0x51,
    hostSlot: 0,
    remotePlayers: [{ slot: 0, name: 'P0', type: 1, level: 10, hp: 500, guardReduction: 800, position: 0x70, x: 0, y: 0, z: 0 }],
  });
  const dt = 1 / SETTINGS.updatesPerSecond;

  // 2. Ledge fall broadcasts negative vy so receiver enters midpoint descent instead of jumping upward!
  sim0.y = 500;
  sim0.grounded = false;
  sim0.setGroup(0);
  assert.equal(sim0.beginLedgeFall(), true);
  c0.takeOutboundMatchPackets();
  c0.queuePlayerPose({ forceRefresh: false });
  const ledgePkt = c0.takeOutboundMatchPackets()[0];
  const decodedLedge = decodeNativeMatchPacket(ledgePkt);
  assert.ok(decodedLedge.velocity[1] <= -100, `ledge fall must emit negative vy, got ${decodedLedge.velocity[1]}`);
  c1.applyMatchPacket(ledgePkt);
  const r0On1 = c1.remotePlayers.get(0);
  assert.ok(r0On1.jumpAge > 0.3, 'remote receiver must enter at descending midpoint jumpAge, not 0');

  // 3. Repeated in-air pose packets without arg4Nz do NOT reset jumpAge to 0!
  const savedJumpAge = r0On1.jumpAge;
  c1.applyMatchPacket(encodePlayerActionPacket({
    slot: 0, group: 4, direction: 0, position: [0, 480, 0], velocity: [0, 0, 0], actionSerial: r0On1.actionSerial, arg4Nz: false,
  }));
  assert.ok(r0On1.jumpAge >= savedJumpAge - 1e-6, 'periodic in-air packet must preserve remote jumpAge');

  // 4. 0x0bdc player-vitals encode/decode + hit rejection HP reconciliation + void defeat broadcast.
  const vitalsPkt = encodePlayerVitalsPacket({ slot: 1, hp: 320, flags: 1 });
  assert.equal(vitalsPkt.length, 19);
  const decVitals = decodeNativeMatchPacket(vitalsPkt);
  assert.deepEqual({ opcode: decVitals.opcode, kind: decVitals.kind, slot: decVitals.slot, hp: decVitals.hp, flags: decVitals.flags }, {
    opcode: NATIVE_P2P_OPCODE.PLAYER_VITALS, kind: 'player-vitals', slot: 1, hp: 320, flags: 1,
  });

  // Strike send actionSerial === player.actionId (non-zero) + spawn-protected victim sends 0x0bdc to reconcile attacker HP!
  c0.takeOutboundMatchPackets();
  c1.pvpSpawnProtectedUntil = c1.time + 5.0;
  c0.hp = 500;
  sim0.facing = 0;
  sim0.setGroup(7);
  const r1On0 = c0.remotePlayers.get(1);
  r1On0.hp = 500; r1On0.group = 0;
  c0.strikeRemotePlayer(r1On0);
  const strikePkts = c0.takeOutboundMatchPackets();
  const hitPkt = strikePkts.map(decodeNativeMatchPacket).find((p) => p?.kind === 'player-hit');
  assert.ok(hitPkt.actionSerial > 0, `strikeRemotePlayer must send non-zero actionSerial, got ${hitPkt.actionSerial}`);
  assert.ok(r1On0.hp < 500);
  c1.takeOutboundMatchPackets();
  for (const b of strikePkts) c1.applyMatchPacket(b);
  assert.equal(c1.hp, 500, 'spawn-protected victim stays at 500');
  for (const b of c1.takeOutboundMatchPackets()) c0.applyMatchPacket(b);
  assert.equal(r1On0.hp, 500, '0x0bdc reconciliation restores true victim HP=500 on attacker');

  // Guard hold 28 broadcasts cleanly in PvP via 0x0bde
  sim0.setGroup(28);
  c0.takeOutboundMatchPackets();
  c0.queuePlayerPose();
  const guardHoldPkt = c0.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find((p) => p?.kind === 'player-action');
  assert.equal(guardHoldPkt?.group, 28, 'PvP guard hold 28 must broadcast');

  // Void defeat in PvP broadcasts 0x0bdc (flags=2) + death pose 22
  c1.pvpSpawnProtectedUntil = 0;
  c0.takeOutboundMatchPackets();
  sim0.y = -1100;
  c0.checkVoidDefeat();
  const voidPkts = c0.takeOutboundMatchPackets();
  for (const b of voidPkts) c1.applyMatchPacket(b);
  assert.equal(r0On1.hp, 0);
  assert.equal(r0On1.dead, true);
  assert.equal(r0On1.deathClipComplete, true);
});


test('map material stages and preview-model paths resolve shipped High and Low textures', async () => {
  const paths = [];
  const fetcher = async url => {
    const path = new URL(url, 'http://localhost').searchParams.get('path');
    paths.push(path);
    try {
      const bytes = await fs.readFile(new URL('../../assets/game-data/' + path, import.meta.url));
      return { status: 200, bytes };
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return { status: 404 };
    }
  };
  const map = 'data/maps/planet12_dun01/0000.oc0';
  const stage1 = nativeMapStageOneTexturePath(map);
  const model = 'data/models/hs_000_head.ba0';
  for (const quality of [1, 2, 1]) {
    const suffixes = quality === 2 ? ['2','3','2'] : ['0','1','0'];
    const requests = [map,stage1,model];
    const replies = await Promise.all(requests.map(path => fetchNativeTexture(path, quality, { fetcher })));
    assert.deepEqual(paths.splice(0), requests.map((path,i) => path.slice(0,-1) + suffixes[i]));
    const [base,alpha,body] = replies.map(reply => reply.bytes);
    assert.equal(detectTextureFormat(base), 'JPEG');
    assert.equal(detectTextureFormat(alpha), 'TGA');
    assert.equal(alpha.readUInt16LE(12), quality === 2 ? 64 : 128);
    assert.ok(body.length > 0);
  }
  assert.equal(nativeTextureQualityPath(model,0), model);
  assert.equal(nativeTextureQualityPath('data/models/shadow.tga',2), 'data/models/shadow.tga');
  assert.equal(await fetchNativeTexture(model,2,{fetcher:async url => ({
    status:url.endsWith('.ba2') ? 404 : 200,
  })}).then(reply=>reply.status),200);
});
