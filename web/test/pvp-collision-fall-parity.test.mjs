import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { SectorCombat, decodeCombatMotion } from '../src/sector-combat.js';
import {
  SectorSimulation,
  makeWorld,
  matchPlayerStart,
  sectorPlayerSpawn,
  nativeAirborneHoldFrame,
  nativeDynamicMapObjectDescriptors,
  containsVolume,
  OVERHEAD_CLEARANCE_Y,
  SETTINGS,
} from '../src/sector-simulation.js';
import { encodePlayerActionPacket, encodePlayerLoadedPacket, decodeNativeMatchPacket } from '../src/sector-net.js';

const readAsset = async (name) => JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));

const battle0 = await readAsset('battle-0');
const labelContract = await readAsset('combat-labels');
const transformRules = await readAsset('player-transformation');
const hs = decodeCombatMotion(await readAsset('sector-hs'));
const hsTransformed = decodeCombatMotion(await readAsset('sector-hs-transformed'));

async function buildMapWorld(name) {
  const map = await readAsset(name);
  const geom = [];
  for (const g of map.geometry ?? []) geom[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
  const val = [];
  for (const v of map.valGeometry ?? []) val[v.resource] = await readAsset(v.file.replace(/\.json$/, ''));
  const fg = map.fluidGeometry ? await readAsset(map.fluidGeometry.replace(/\.json$/, '')) : null;
  const desc = nativeDynamicMapObjectDescriptors(map);
  const dynModels = await Promise.all(desc.map(async (d) => ({ ...d, model: await readAsset(d.file.replace(/\.json$/, '')) })));
  return { map, world: makeWorld(map, geom, val, dynModels, fg) };
}

function makePvpCombat(world, overrides = {}) {
  const spawn = [0, 0, 500];
  const sim = new SectorSimulation(world, { spawn, speed: 1000, motion: hs.motion });
  return new SectorCombat(battle0, world, sim, {
    name: 'LocalPvp', type: 1, level: 10, hp: 500, guardReduction: 80,
    criticalChance: 0, evade: 0, attackMin: 20, attackMax: 30, speed: 1000,
    transformGaugeCapacity: 1000, equipment: Array(19).fill(0),
  }, hs, new Map(), {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 0,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [{
      slot: 1, name: 'RemotePvp', type: 1, level: 10, hp: 500, guardReduction: 80,
      position: 0x51, x: 0, y: 0, z: 0, speed: 1000,
      normalModel: hs, transformedModel: hsTransformed,
    }],
    ...overrides,
  });
}

test('PvP spawn projections and Sector opening heights retain their respective floor rules', async () => {
  const nativeProbe = (world, x, z) => {
    for (const kind of [0, 2]) {
      for (const v of world.volumes) {
        if (v.kind === kind && v.height > 5 && containsVolume(v, x, z, 0, 5)) return v.height;
      }
    }
    const low = world.playerGround(x, z, 72, 0, 0);
    return Number.isFinite(low) ? low : world.playerGround(x, z, SETTINGS.stepHeight + 1e4, 0, 1e4);
  };
  for (const name of ['battle-1', 'battle-2', 'battle-4', 'battle-8']) {
    const { map, world } = await buildMapWorld(name);
    let sawLowered = false;
    for (let slot = 0; slot < 8; slot++) {
      const ind = matchPlayerStart(map, { rule: 0, slot, seed: 0, world });
      const team = matchPlayerStart(map, { rule: 1, slot, position: slot & 1, teamIndex: slot >> 1, seed: 0, world });
      for (const start of [ind, team]) {
        const [x, y, z] = start.position;
        const r0 = nativeProbe(world, x, z);
        const r53 = world.playerGround(x, z, SETTINGS.stepHeight + 1e4, 53, 1e4);
        assert.ok(Number.isFinite(y), `${name} slot ${slot} spawn height must be finite`);
        if (Number.isFinite(r0)) {
          assert.ok(Math.abs(y - r0) < 1e-4, `${name} slot ${slot} must match native FUN_004ac0b0 probe (${y} vs ${r0})`);
        }
        if (Number.isFinite(r0) && Number.isFinite(r53) && r53 > r0 + SETTINGS.stepHeight) {
          sawLowered = true;
        }
      }
    }
    assert.ok(sawLowered, `${name} should contain at least one wall-adjacent spawn fixed by radius=0`);
  }
  // Native FUN_004ac0b0 places battle-0 (Login) Individual spawns atop the Y~127 FLU ring
  // and keeps battle-1 (Wasteland) Team spawns on ground Y~0 below the Y~285 roof overhang.
  {
    const { map: b0, world: w0 } = await buildMapWorld('battle-0');
    for (let slot = 0; slot < 8; slot++) {
      const ind = matchPlayerStart(b0, { rule: 0, slot, seed: 0, world: w0 });
      assert.ok(ind.position[1] > 120 && ind.position[1] < 135, `battle-0 Individual slot ${slot} must spawn atop FLU ring (~127), got ${ind.position[1]}`);
    }
    const { map: b1, world: w1 } = await buildMapWorld('battle-1');
    const t0 = matchPlayerStart(b1, { rule: 1, slot: 0, position: 0, teamIndex: 0, seed: 0, world: w1 });
    assert.ok(Math.abs(t0.position[1]) < 1, `battle-1 Team slot 0 must spawn on ground (~0) below roof overhang, got ${t0.position[1]}`);
  }
  const { map: battle1Map, world: sectorWorld } = await buildMapWorld('battle-1');
  const fakeSector = {
    id: 1,
    playerStarts: [{ position: [0, 0, 0], direction: 0 }],
    dungeon: { blocks: [{ valid: [] }] },
    monsterPlacements: [],
  };
  for (const entry of battle1Map.playerStarts ?? []) {
    fakeSector.playerStarts = [entry];
    const [x, y, z] = sectorPlayerSpawn(fakeSector, 0, sectorWorld);
    assert.deepEqual([x,y,z], [entry.position[0],0,entry.position[2]]);
  }
});

test('overhead kind=0 volumes with minY > y + 100 never block walking underneath on battle-1, battle-4, and sector-24', async () => {
  assert.equal(OVERHEAD_CLEARANCE_Y, 100);
  for (const name of ['battle-1', 'battle-4', 'sector-24']) {
    const { world } = await buildMapWorld(name);
    const elevated = world.volumes.filter((v) => v.kind === 0 && v.minY > OVERHEAD_CLEARANCE_Y);
    assert.ok(elevated.length > 0, `${name} should have elevated k=0 overhang volumes`);
    // Isolate the elevated volumes to verify overhang clearance without lower ground pillars masking it.
    world.volumes.splice(0, world.volumes.length, ...elevated);
    let checked = 0;
    for (const v of elevated) {
      const cx = (v.bounds[0] + v.bounds[1]) / 2 + v.translation[0];
      const cz = (v.bounds[4] + v.bounds[5]) / 2 + v.translation[2];
      const floor = 0;
      if (v.minY <= floor + OVERHEAD_CLEARANCE_Y) continue;
      if (containsVolume(v, cx, cz, 53, floor)) {
        assert.equal(world.blocked(cx, cz, floor, 53), false, `${name} overhang minY=${v.minY} above floor=${floor} must not block`);
        assert.equal(world.blocked(cx, cz, v.minY - 50, 53), true, `${name} overhang must still block once actor y is within 100 units of minY`);
        checked++;
      }
    }
    assert.ok(checked > 0, `${name} should verify at least one open-bottom overhang volume`);
  }
});

test('blockedMove allows outward escape from overlapping volumes on battle-3 Heatsink elevator and synthetic walls', async () => {
  const { world: battle3World } = await buildMapWorld('battle-3');
  // Elevator center [30.7, 0, -555.97] overlaps k=0 volume v12 in battle-3.
  assert.equal(battle3World.blocked(30.7, -555.97, 0, 53), true);
  let escaped = false;
  for (const heading of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const probe = new SectorSimulation(battle3World, { spawn: [30.7, 0, -555.97], speed: 1000, motion: hs.motion });
    probe.setGroup(1);
    probe.move(heading[0], heading[1], 40);
    if (Math.hypot(probe.x - 30.7, probe.z + 555.97) > 5) {
      escaped = true;
      break;
    }
  }
  assert.ok(escaped, 'player starting at battle-3 elevator overlap [30.7, 0, -555.97] must be able to walk outward');

  // Synthetic box volume [0..20] x [0..100] x [-20..20] in isolated world:
  // entry blocked, deeper blocked, outward escape allowed.
  battle3World.setSectorBounds({ xMin: -1e5, xMax: 1e5, zMin: -1e5, zMax: 1e5 });
  battle3World.volumes.splice(0, battle3World.volumes.length, {
    kind: 0,
    translation: [0, 0, 0],
    bounds: [0, 20, 0, 100, -20, 20],
    minY: 0,
    height: 100,
    planes: [
      [-1, 0, 0, 0],
      [1, 0, 0, -20],
      [0, -1, 0, 0],
      [0, 1, 0, -100],
      [0, 0, -1, -20],
      [0, 0, 1, -20],
    ],
  });
  assert.equal(battle3World.blockedMove(80, 0, 72, 0, 0, 53), true, 'entering synthetic wall from outside (x=80->72) must be blocked');
  assert.equal(battle3World.blockedMove(30, 0, 25, 0, 0, 53), true, 'moving deeper inside overlap (x=30->25) must be blocked');
  assert.equal(battle3World.blockedMove(30, 0, 35, 0, 0, 53), false, 'moving strictly outward (x=30->35) must be allowed');
});

test('local seam tolerance (-45) stays grounded and midair-finishing emotes enter ledge fall directly', () => {
  const seamWorld = {
    ground: (x) => (x < 20 ? 0 : -40),
    blocked: () => false,
  };
  const seamBot = new SectorSimulation(seamWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const dt = 1 / SETTINGS.updatesPerSecond;
  for (let i = 0; i < 15; i++) seamBot.step({ right: true }, dt);
  assert.equal(seamBot.grounded, true, 'crossing -40 floor seam must stay grounded');
  assert.equal(seamBot.y, -40);
  assert.equal(seamBot.ledgeFalls.length, 0);

  let floor = 200;
  const fallWorld = { ground: () => floor, blocked: () => false };
  const emoteBot = new SectorSimulation(fallWorld, { spawn: [0, 200, 0], speed: 1000, motion: hs.motion });
  emoteBot.setGroup(38);
  assert.equal(emoteBot.beginLedgeFall(), false, 'direct beginLedgeFall on unlisted emote group 38 still returns false');
  floor = -Infinity;
  const clipLen = emoteBot.clipLength(38);
  for (let i = 0; i < clipLen + 2 && emoteBot.group === 38; i++) {
    emoteBot.step({}, dt);
  }
  assert.equal(emoteBot.grounded, false);
  assert.equal(emoteBot.group, 4, 'midair-completing emote must transition straight to late ledge fall 4');
  assert.equal(emoteBot.jumpFlight?.entry, 'ledge');
});

test('remote players use native 53 radius, descending vy<-10 fall midpoint, fall frame hold, and midair recoil hold', () => {
  const wallBox = {
    kind: 0,
    translation: [0, 0, 0],
    bounds: [140, 200, 0, 200, -100, 100],
    minY: 0,
    height: 200,
    planes: [
      [-1, 0, 0, 140],
      [1, 0, 0, -200],
      [0, -1, 0, 0],
      [0, 1, 0, -200],
      [0, 0, -1, -100],
      [0, 0, 1, -100],
    ],
  };
  let remoteFloor = 0;
  const customWorld = {
    ground: () => remoteFloor,
    playerGround: () => remoteFloor,
    blocked: (x, z, y, radius) => containsVolume(wallBox, x, z, radius, y),
  };
  const combat = makePvpCombat(customWorld);
  const remote = combat.remotePlayers.get(1);
  // 140 - 80.4 = 59.6 clearance at end of walk tick: radius=53 ((96)/2 + 5) allows motion from x=70, buggy radius=96 would block.
  Object.assign(remote, { x: 70, y: 0, z: 0, facing: -Math.PI / 2, group: 1, speed: 1000 });
  const dt = 1 / SETTINGS.updatesPerSecond;
  combat.stepRemotePlayerMotion(remote, combat.remotePlayerModel(remote), dt);
  assert.ok(remote.x > 70.1, `remote with native radius 53 must move from x=70 near wall x=140 (got ${remote.x})`);

  // Incoming jump packet with vy < -10 starts at late ledge-fall frame trunc(len/2)+1.
  const loadedPkt = encodePlayerLoadedPacket(1);
  assert.equal(decodeNativeMatchPacket(loadedPkt)?.kind, 'loaded');
  combat.applyMatchPacket(loadedPkt);
  assert.equal(remote.loaded, true);

  combat.applyMatchPacket(encodePlayerActionPacket({
    slot: 1, group: 4, position: [0, 300, 0], velocity: [0, -150, 0], direction: 0, actionSerial: 5,
  }));
  const len4 = hs.motion.groups[4].length;
  const expectedFallTick = Math.trunc(len4 / 2) + 1;
  assert.equal(remote.jumpGroup, 4);
  assert.equal(Math.round(remote.frameTime * SETTINGS.updatesPerSecond), expectedFallTick);
  assert.equal(Math.round(remote.jumpAge * SETTINGS.updatesPerSecond), expectedFallTick);

  // Over missing floor, advancing past airborne hold frame of group 4 holds mid-air fall pose cleanly.
  remoteFloor = -Infinity;
  const hold4 = nativeAirborneHoldFrame(hs.motion, 4);
  Object.assign(remote, { x: 0, y: 300, z: 0, group: 4, jumpGroup: 4, frameTime: hold4 / SETTINGS.updatesPerSecond, jumpAge: len4 / SETTINGS.updatesPerSecond });
  combat.step(dt);
  assert.equal(remote.group, 4);
  assert.ok(Math.abs(remote.frameTime - hold4 / SETTINGS.updatesPerSecond) < 1e-6, 'airborne fall must clamp at mid-air hold frame');

  // A higher deck within the normal step tolerance is above this falling bot.
  remote.y=100;
  remoteFloor=104;
  combat.step(dt);
  assert.ok(remote.y<100);
  assert.equal(remote.predictedJumpLanding,false);

  // Local replay can land before the owner. Keep the held pose across both
  // speculative contact and forced same-action corrections from the owner.
  for(const y of [4,3,2]){
    combat.applyMatchPacket(encodePlayerActionPacket({
      slot:1,group:4,position:[0,y,0],velocity:[0,-150,0],direction:0,actionSerial:5,arg4Nz:true,
    }));
    const fallAge=remote.jumpAge;
    remoteFloor=0;
    combat.step(dt);
    assert.equal(remote.predictedJumpLanding,true);
    assert.equal(remote.y,0);
    assert.equal(remote.group,4);
    assert.equal(remote.frameTime,hold4/SETTINGS.updatesPerSecond);
    assert.equal(remote.jumpAge,fallAge);
  }
  combat.applyMatchPacket(encodePlayerActionPacket({
    slot:1,group:0,position:[0,0,0],velocity:[0,0,0],direction:0,actionSerial:6,arg4Nz:true,
  }));
  assert.equal(remote.group,0);

  // Airborne recoil 17 holds final frame until reaching ground before knockdown 20.
  remoteFloor = 0;
  const len17 = hs.motion.groups[17].length;
  Object.assign(remote, { x: 0, y: 200, z: 0, group: 17, frameTime: (len17 - 0.5) / SETTINGS.updatesPerSecond, recoil: null, push: null });
  combat.step(dt);
  assert.equal(remote.group, 17, 'midair recoil 17 must hold instead of entering knockdown 20 in midair');
  assert.ok(Math.abs(remote.frameTime - (len17 - 1) / SETTINGS.updatesPerSecond) < 1e-6);

  remote.y = 0;
  combat.step(dt);
  assert.equal(remote.group, 20, 'grounded recoil 17 must finish cleanly to knockdown 20');
});
