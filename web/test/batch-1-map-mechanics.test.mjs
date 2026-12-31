import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES,
  SETTINGS,
  SectorSimulation,
  makeWorld,
  nativeDynamicMapObjectDescriptors,
  nativeRingOfFighterRopeHazard,
  resolveKinbeltScreenCameras,
} from '../src/sector-simulation.js';
import { SectorCombat } from '../src/sector-combat.js';
import { advanceSectorDrop } from '../src/sector-drops.js';
import { ServerMatchRoom } from '../server/match-room.mjs';

function readJson(rel) {
  return JSON.parse(fs.readFileSync(new URL('../../assets/meshes/' + rel, import.meta.url), 'utf8'));
}

function makeRoom(rule, mapWireId) {
  return new ServerMatchRoom({
    run: `batch1-${rule}-${mapWireId}`,
    roomNumber: 1,
    rule,
    mapWireId,
    hostSlot: 0,
    slots: [
      {
        slot: 0,
        position: 0,
        host: true,
        character: {
          name: 'Tester',
          type: 1,
          level: 10,
          hp: 1200,
          maxHp: 1200,
          attackMin: 50,
          attackMax: 60,
          defense: 10,
          speed: 10,
          crit: 0,
          equipment: Array(20).fill(0),
        },
      },
    ],
  });
}

test('Battle map 0 (ringoffighter) native rope hazard helper matches 0x483c90', () => {
  const normal = nativeRingOfFighterRopeHazard({
    rule: 0,
    mapId: 0,
    group: 2,
    protected: false,
    facing: 0,
    maxHp: 1200,
  });
  assert.deepEqual(normal, { triggered: true, reactionGroup: 26, headingOctant: 0, damage: 100 });

  for (const grp of [15, 16, 17, 18, 19, 25, 28, 31, 71, 72]) {
    const rev = nativeRingOfFighterRopeHazard({
      rule: 1,
      mapId: 0,
      group: grp,
      protected: false,
      facing: 0,
      maxHp: 1000,
    });
    assert.equal(rev.reactionGroup, 26);
    assert.equal(rev.headingOctant, 4, `group ${grp} must reverse facing octant`);
    assert.equal(rev.damage, Math.trunc(1000 / 12));
  }

  assert.equal(nativeRingOfFighterRopeHazard({ rule: 0, mapId: 0, group: 26, protected: false, facing: 0, maxHp: 1200 }), null);
  assert.equal(nativeRingOfFighterRopeHazard({ rule: 0, mapId: 0, group: 2, protected: true, facing: 0, maxHp: 1200 }), null);
  assert.equal(nativeRingOfFighterRopeHazard({ rule: 2, mapId: 0, group: 2, protected: false, facing: 0, maxHp: 1200 }), null);
  assert.equal(nativeRingOfFighterRopeHazard({ rule: 0, mapId: 1, group: 2, protected: false, facing: 0, maxHp: 1200 }), null);
});

test('Battle map 0 (ringoffighter) triggers rope hazard in solo and authoritative ServerMatchRoom', async () => {
  const b0 = readJson('battle-0.json');
  const b0g = b0.geometry.map(g => readJson(g.file));
  const hs = readJson('sector-hs.json');
  const world = makeWorld(b0, b0g);
  assert.equal(world.isRingOfFighter, true);

  const ropeVol = world.volumes.find(v => v.kind === 0);
  assert.ok(ropeVol, 'ringoffighter must have perimeter kind 0 rope volumes');
  const rx = (ropeVol.bounds[0] + ropeVol.bounds[1]) / 2 + ropeVol.translation[0];
  const rz = (ropeVol.bounds[4] + ropeVol.bounds[5]) / 2 + ropeVol.translation[2];

  // Solo SectorCombat — direct overlap inside rope volume
  const charStats = { type: 1, hp: 1200, maxHp: 1200, attackMin: 50, attackMax: 60, guardReduction: 0, criticalChance: 0, evade: 0, equipment: Array(20).fill(0) };
  const sim = new SectorSimulation(world, { motion: hs.motion, spawn: [rx, 0, rz], radius: hs.motion.radius / 2 });
  const combat = new SectorCombat(b0, world, sim, charStats, hs, new Map(), { rule: 0 });
  combat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(combat.hp, 1100);
  assert.equal(combat.playerReaction?.group, 26);
  const hitEv = combat.events.find(e => e.type === 'player-hit' && e.hazard);
  assert.ok(hitEv, 'solo rope hit must record hazard: true');
  assert.equal(hitEv.reaction, 26);
  assert.equal(hitEv.damage, 100);

  // Solo SectorCombat — walk into a perimeter rope from inside the ring (via move() -> lastRopeContact)
  const vMinX = ropeVol.bounds[0] + ropeVol.translation[0];
  const vMaxX = ropeVol.bounds[1] + ropeVol.translation[0];
  const vMinZ = ropeVol.bounds[4] + ropeVol.translation[2];
  const vMaxZ = ropeVol.bounds[5] + ropeVol.translation[2];
  const rad = hs.motion.radius / 2;
  const candidates = [
    [vMaxX + rad + 4, rz, -1, 0],
    [vMinX - rad - 4, rz, 1, 0],
    [rx, vMaxZ + rad + 4, 0, -1],
    [rx, vMinZ - rad - 4, 0, 1],
  ].filter(([px, pz]) => !world.ringRopeContact(px, 0, pz, rad));
  assert.ok(candidates.length > 0, 'must find a clear point outside a ringoffighter rope volume');
  const [startX, startZ, dirX, dirZ] = candidates[0];
  const walkSim = new SectorSimulation(world, { motion: hs.motion, spawn: [startX, 0, startZ], radius: rad });
  const walkCombat = new SectorCombat(b0, world, walkSim, { ...charStats }, hs, new Map(), { rule: 0 });
  walkSim.move(dirX, dirZ, 16);
  assert.equal(walkSim.lastRopeContact, true, 'walking into a ring rope must set lastRopeContact');
  walkCombat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(walkCombat.hp, 1100, 'walking into rope must deal trunc(maxHp/12) damage');
  assert.equal(walkCombat.playerReaction?.group, 26);

  // Authoritative ServerMatchRoom — walk into rope (Battle map 0 Login has wireId 1)
  const room = makeRoom(0, 1);
  await room.init();
  const slot0 = room.players.get(0);
  slot0.hp = 1200;
  slot0.maxHp = 1200;
  slot0.sim.x = startX;
  slot0.sim.y = 0;
  slot0.sim.z = startZ;
  slot0.sim.grounded = true;
  slot0.playerProtectionUntil = 0;
  slot0.sim.move(dirX, dirZ, 16);
  assert.equal(slot0.sim.lastRopeContact, true);
  room.stepRingOfFighterRopesForSlot(slot0);
  assert.equal(slot0.hp, 1100);
  assert.equal(slot0.playerReaction?.group, 26);
  const srvEv = room.pendingEvents.find(e => e.type === 'player-hit' && e.hazard);
  assert.ok(srvEv, 'server rope hit must emit hazard: true');
  assert.equal(srvEv.sourceSlot, -1);
  assert.equal(srvEv.reaction, 26);
});

test('Battle map 7 (kinbelt) exports animated OBJs, carries airborne players, and resolves RTT screens', async () => {
  const b7 = readJson('battle-7.json');
  for (const res of [0, 1, 2, 3, 4, 5]) {
    const entry = b7.geometry.find(g => g.resource === res);
    assert.ok(entry, `kinbelt geometry resource ${res} must exist`);
    const geo = readJson(entry.file);
    assert.ok(Object.keys(geo.motion?.tracks ?? {}).length > 0, `kinbelt ${entry.name} must have exported bone tracks`);
  }

  const valGeom = b7.valGeometry.map(g => readJson(g.file));
  const cams = resolveKinbeltScreenCameras(b7, valGeom);
  assert.ok(cams);
  assert.equal(cams.fovDeg, 45);
  assert.equal(cams.aspect, 1);
  assert.equal(cams.size, 256);
  assert.equal(cams.updateIntervalFrames, 20);
  assert.equal(cams.rightScreen.eye.length, 3);
  assert.equal(cams.leftScreen.eye.length, 3);
  assert.ok(cams.rightScreen.eye[0] < cams.leftScreen.eye[0], 'rightScreen shows left camera (lower X) per 0x4bd610');

  // Airborne conveyor carry (solo + server)
  const b7g = b7.geometry.map(g => readJson(g.file));
  const hs = readJson('sector-hs.json');
  const world = makeWorld(b7, b7g);
  const charStats = { type: 1, hp: 1000, maxHp: 1000, attackMin: 50, attackMax: 60, guardReduction: 0, criticalChance: 0, evade: 0, equipment: Array(20).fill(0) };
  const sim = new SectorSimulation(world, { motion: hs.motion, spawn: [0, 80, 0], radius: hs.motion.radius / 2 });
  const combat = new SectorCombat(b7, world, sim, charStats, hs, new Map(), { rule: 0 });
  world.conveyor.direction = 1;
  sim.x = 0;
  sim.y = 80;
  sim.z = 0;
  sim.grounded = false;
  const beforeX = sim.x;
  combat.step(1 / SETTINGS.updatesPerSecond);
  assert.ok(sim.x > beforeX, 'solo airborne player inside (-1210, 1010) must be carried by conveyor');

  // Server airborne carry vs void-falling exclusion (Battle map 7 Xchange has wireId 8)
  const room = makeRoom(0, 8);
  await room.init();
  room.world.conveyor.direction = 1;
  const r = room.players.get(0);
  r.sim.x = 0;
  r.sim.y = 80;
  r.sim.z = 0;
  r.sim.grounded = false;
  r.voidDefeat = false;
  room.stepPlayerSlot(r, { moveX: 0, moveZ: 0, attack: false, jump: false, guard: false, transform: false, packOrBaseG: false, baseB: false, mercD: false, emote: false, emoteGroup: 0 }, 1 / SETTINGS.updatesPerSecond);
  assert.ok(r.sim.x > 0, 'server airborne player inside (-1210, 1010) must be carried by conveyor');

  const voidX = r.sim.x;
  r.voidDefeat = true;
  room.stepPlayerSlot(r, { moveX: 0, moveZ: 0, attack: false, jump: false, guard: false, transform: false, packOrBaseG: false, baseB: false, mercD: false, emote: false, emoteGroup: 0 }, 1 / SETTINGS.updatesPerSecond);
  assert.equal(r.sim.x, voidX, 'void-defeated player must not be carried by conveyor');
});

test('Ground drops attach to and ride moving Battle platforms (wasteland train & moongate elevator)', () => {
  const makeDropModel = () => ({
    animationHeader: { frameGroupLengths: [5, 10] },
    launchHeights: [0, 10, 15, 10, 0],
  });

  // 1. Wasteland (battle-1) train flatcar
  const b1 = readJson('battle-1.json');
  const b1g = b1.geometry.map(g => readJson(g.file));
  const b1Dyn = nativeDynamicMapObjectDescriptors(b1, 0).map(d => ({ ...d, model: readJson(d.file) }));
  const w1 = makeWorld(b1, b1g, [], b1Dyn);
  const train = w1.dynamicObjects[0];
  const flatcar = train.volumes.find(v => !['bone09', 'bone11'].includes(v.boneLower));
  assert.ok(flatcar, 'wasteland train must have a non-hazard flatcar volume');
  const f0 = flatcar.track.slice(0, 16);
  const drop1 = {
    x: f0[12],
    y: flatcar.height + 5,
    z: f0[14],
    group: 0,
    counter: 4,
    frame: 0,
  };
  const step1 = advanceSectorDrop(drop1, makeDropModel(), b1.scene, w1, 1 / SETTINGS.updatesPerSecond);
  assert.equal(step1.voidDespawn, false);
  assert.equal(drop1.group, 1);
  assert.ok(drop1.attachedPlatform, 'drop landing on train flatcar must attach');
  const landedX = drop1.x;
  const landedZ = drop1.z;
  for (let i = 0; i < 10; i++) w1.stepDynamicObjects(1 / SETTINGS.updatesPerSecond);
  advanceSectorDrop(drop1, makeDropModel(), b1.scene, w1, 1 / SETTINGS.updatesPerSecond);
  assert.ok(Math.hypot(drop1.x - landedX, drop1.z - landedZ) > 1, 'attached drop must ride train X/Z translation');

  // 2. Moongate (battle-3) elevator
  const b3 = readJson('battle-3.json');
  const b3g = b3.geometry.map(g => readJson(g.file));
  const b3Dyn = nativeDynamicMapObjectDescriptors(b3, 0).map(d => ({ ...d, model: readJson(d.file) }));
  const w3 = makeWorld(b3, b3g, [], b3Dyn);
  const elev = w3.dynamicObjects[0];
  const elevVol = elev.volumes[0];
  const ef0 = elevVol.track.slice(0, 16);
  const drop3 = {
    x: ef0[12],
    y: ef0[13] + 5,
    z: ef0[14],
    group: 0,
    counter: 4,
    frame: 0,
  };
  advanceSectorDrop(drop3, makeDropModel(), b3.scene, w3, 1 / SETTINGS.updatesPerSecond);
  assert.equal(drop3.group, 1);
  assert.ok(drop3.attachedPlatform, 'drop landing on moongate elevator must attach');
  assert.equal(drop3.attachedPlatform.slot, elev.slot);
});

test('Sector-23 iobj_vigor id 68 matches native 0x6158c0 and Battle map 6 label is corrected', () => {
  assert.equal(NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES[6].map, 'New-Transistor-Valley');

  const s23 = readJson('sector-23.json');
  const s23g = s23.geometry.map(g => readJson(g.file));
  const w23 = makeWorld(s23, s23g);
  const mon = readJson('sector-iobj_vigor.json');
  const def = s23.monsterDefinitions.records.find(d => d.id === 254);
  const r = Math.fround(mon.motion.radius * (def.combat.scalePercent / 100) / 2 + 5);
  assert.equal(Number(def.fields[66]), 0);
  // Marker 76 (id 68 + 8) is (-5152, 0, -4832); native 0x6158c0 hits pillar vol 47 (nativeTop 3136.374).
  const resolved = w23.monsterInitialFloor(-5152, 0, -4832, r, 0);
  assert.ok(Math.abs(resolved - 3138.874267578125) < 0.01);
});
