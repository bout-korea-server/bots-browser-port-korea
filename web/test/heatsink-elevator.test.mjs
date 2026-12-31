import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { SectorCombat, decodeCombatMotion } from '../src/sector-combat.js';
import { SectorSimulation, makeWorld, nativeDynamicMapObjectDescriptors, SETTINGS } from '../src/sector-simulation.js';
import { RoomMatchRelay, WsFrameParser } from '../server/ws-relay.mjs';

const readAsset = async (name) => JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));

const battle3 = await readAsset('battle-3');
const fluids = await readAsset('battle-fluids-3');
const labelContract = await readAsset('combat-labels');
const transformRules = await readAsset('player-transformation');
const hs = decodeCombatMotion(await readAsset('sector-hs'));
const hsTransformed = decodeCombatMotion(await readAsset('sector-hs-transformed'));

async function makeHeatsinkFixture(spawn, localPlayerSlot = 0) {
  const geom = [];
  for (const g of battle3.geometry ?? []) geom[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
  const val = [];
  for (const v of battle3.valGeometry ?? []) val[v.resource] = await readAsset(v.file.replace(/\.json$/, ''));
  const desc = nativeDynamicMapObjectDescriptors(battle3);
  const dynModels = await Promise.all(desc.map(async (d) => ({ ...d, model: await readAsset(d.file.replace(/\.json$/, '')) })));
  const world = makeWorld(battle3, geom, val, dynModels, fluids);
  const sim = new SectorSimulation(world, { spawn, speed: 1000, motion: hs.motion });
  const char = {
    name: 'HeatTester',
    type: 1,
    level: 10,
    hp: 500,
    guardReduction: 80,
    transformGaugeCapacity: 100,
    criticalChance: 0,
    evade: 0,
    attackMin: 20,
    attackMax: 30,
    speed: 1000,
    transDefense: 0,
    transBotAttack: 0,
    transSpeed: 1000,
    activeSkill: 0,
    revivalPack: 0,
    rangeAttack: 1000,
    equipment: Array(19).fill(0),
  };
  const combat = new SectorCombat(battle3, world, sim, char, hs, new Map(), {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 0,
    localPlayerSlot,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [{ slot: 1 - localPlayerSlot, name: 'Rival', type: 1, level: 10, hp: 500, position: 0x51, x: 0, y: 0, z: 0 }],
  });
  return { world, sim, combat };
}

test('Battle recovery restores the host elevator phase without a synthetic ride displacement', async () => {
  const host = await makeHeatsinkFixture([30.7, 0, -555.97]);
  const guest = await makeHeatsinkFixture([30.7, 0, -555.97], 1);
  for (let i = 0; i < 204; i++) host.world.stepDynamicObjects();
  const state = host.combat.matchRecoverySnapshot();
  assert.deepEqual(state.dynamicMapFrames, [{slot: 0, frame: 204}]);
  assert.equal(guest.combat.matchRecoverySnapshot().dynamicMapFrames, undefined);

  const relay = new RoomMatchRelay();
  const players = [{slot: 0, host: true}, {slot: 1}];
  const deliveries = [];
  const peer = ownSlot => ({
    game: {room: {number: 7, ownSlot, players}, sector: {rule: 1, map: 3, phase: 'playing', run: 42}},
    socket: {writable: true, write: frame => deliveries.push(JSON.parse(new WsFrameParser().push(frame)[0].payload))},
  });
  const sender = peer(0), receiver = peer(1);
  relay.peers.add(sender).add(receiver);
  relay.routeSectorRecovery(receiver, {run: 42, state});
  relay.routeSectorRecovery(sender, {run: 41, state});
  sender.game.sector.map = 5;
  relay.routeSectorRecovery(sender, {run: 42, state});
  sender.game.sector.map = 3;
  relay.routeSectorRecovery(sender, {run: 42, state: {...state, dynamicMapFrames: [{slot: 0, frame: 800}]}});
  relay.routeSectorRecovery(sender, {run: 42, state});
  assert.equal(deliveries.length, 1);
  const {slot, state: recovery} = deliveries[0];
  const platform = guest.world.dynamicObjects[0];
  guest.sim.attachedDynamicPlatform = {slot: 0, boneLower: 'bone01', frame: 0};
  guest.combat.applyMatchRecovery(slot, {...recovery, dynamicMapFrames: [{slot: 0, frame: 538}]});
  assert.equal(platform.frame, 0);
  assert.ok(guest.sim.attachedDynamicPlatform);
  guest.combat.applyMatchRecovery(slot, recovery);
  assert.equal(platform.frame, 204);
  assert.equal(platform.prevFrame, 204);
  assert.equal(guest.sim.attachedDynamicPlatform, null);
  host.world.stepDynamicObjects();
  guest.world.stepDynamicObjects();
  assert.equal(platform.frame, host.world.dynamicObjects[0].frame);
});

test('Heatsink (battle-3) standing on moving elevator rides full ascent/descent without falling through', async () => {
  const { world, sim, combat } = await makeHeatsinkFixture([30.7, 0, -555.97]);
  const obj = world.dynamicObjects[0];
  const track = obj.volumes.find((v) => v.boneLower === 'bone01').track;

  for (let i = 0; i < obj.frameCount + 20; i++) {
    combat.stepPlayer({}, 1 / SETTINGS.updatesPerSecond);
    combat.step(1 / SETTINGS.updatesPerSecond);
    const platY = track[obj.frame * 16 + 13];
    assert.equal(sim.grounded, true, `tick ${i} frame ${obj.frame}: should stay grounded on moving elevator`);
    assert.ok(Math.abs(sim.y - platY) < 0.01, `tick ${i}: sim.y=${sim.y} expected ${platY}`);
    assert.equal(sim.ledgeFalls.length, 0, `tick ${i}: rising/falling elevator must not trigger ledge fall`);
    assert.equal(combat.hp, 500, `tick ${i}: riding elevator must not deal hazard crush damage`);
    assert.equal(combat.voidDefeat, false);
  }
});

test('Battle recoil can land at its contact point and ride the Heatsink elevator during recovery', async () => {
  const {world, sim, combat} = await makeHeatsinkFixture([30.7, 0, -555.97]);
  const elevator = world.dynamicObjects[0];
  const track = elevator.volumes.find(volume => volume.boneLower === 'bone01').track;
  const dt = 1 / SETTINGS.updatesPerSecond;
  for (let frame = 0; frame < 80; frame++) world.stepDynamicObjects();
  const nextDeckY = track[(elevator.frame + 1) * 16 + 13];
  Object.assign(sim, {y: nextDeckY + 5, grounded: false});
  const beforeZ = sim.z;
  combat.playerReaction = {group: 17, frameTime: 11 * dt, push: [0, -1]};

  combat.step(dt);
  assert.equal(sim.y, nextDeckY);
  assert.deepEqual(sim.attachedDynamicPlatform, {slot: 0, boneLower: 'bone01', frame: elevator.frame});
  assert.notEqual(sim.z, beforeZ, 'the moving contact keeps the recoil displacement');
  assert.equal(combat.playerReaction.group, 20);

  for (let step = 0; step < 10; step++) {
    combat.stepPlayer({}, dt);
    combat.step(dt);
    assert.equal(sim.y, track[elevator.frame * 16 + 13]);
    assert.equal(sim.grounded, true);
    assert.equal(sim.attachedDynamicPlatform.frame, elevator.frame);
  }
});

test('Heatsink (battle-3) jumping on ascending and descending elevator never clips through floor', async () => {
  // bone01 rises sharply right after frame ~10 (up to +13.26/tick); bone00 descends sharply (down to -13.26/tick)
  for (const [spawn, startFrame, jumpControlsList] of [
    [[30.7, 0, -555.97], 30, [{}, { up: true }, { up: true, run: true }, { attack: true, attackPressed: true }]],
    [[-265.98, 2121.28, -555.97], 30, [{}, { down: true }, { up: true, run: true }, { attack: true, attackPressed: true }]],
  ]) {
    for (const extra of jumpControlsList) {
      const { world, sim, combat } = await makeHeatsinkFixture(spawn);
      const obj = world.dynamicObjects[0];
      const boneLower = spawn[0] > 0 ? 'bone01' : 'bone00';
      const track = obj.volumes.find((v) => v.boneLower === boneLower).track;
      // Warm up until elevator is actively moving at high dy
      for (let i = 0; i < startFrame; i++) {
        combat.stepPlayer({}, 1 / SETTINGS.updatesPerSecond);
        combat.step(1 / SETTINGS.updatesPerSecond);
      }
      // Jump twice across the active slope segment
      for (let round = 0; round < 2; round++) {
        let roseAbovePlatform = false;
        combat.stepPlayer({ ...extra, jump: true, jumpPressed: true }, 1 / SETTINGS.updatesPerSecond);
        combat.step(1 / SETTINGS.updatesPerSecond);
        for (let t = 0; t < 45; t++) {
          const platY = track[obj.frame * 16 + 13];
          if (sim.y > platY + 2) roseAbovePlatform = true;
          assert.ok(sim.y >= platY - 0.5, `round ${round} tick ${t} frame ${obj.frame}: clipped below platform (${sim.y} < ${platY})`);
          assert.equal(combat.hp, 500, `round ${round} tick ${t}: must not trigger crush hazard while jumping on elevator`);
          assert.equal(combat.voidDefeat, false, `round ${round} tick ${t}: must not fall into lava void`);
          if (sim.grounded && t > 2) break;
          combat.stepPlayer({}, 1 / SETTINGS.updatesPerSecond);
          combat.step(1 / SETTINGS.updatesPerSecond);
        }
        assert.equal(roseAbovePlatform, true, 'jump must clear the elevator surface');
        assert.equal(sim.grounded, true, 'jump must land cleanly back on the elevator');
        assert.equal(sim.jumpFlight, null);
      }
    }
  }
});

test('Walking on and off Heatsink elevator onto static floor attaches and detaches attachedDynamicPlatform', async () => {
  const { world, sim, combat } = await makeHeatsinkFixture([416, 0, -1184]);
  assert.equal(sim.attachedDynamicPlatform, null, 'starts detached on static floor');
  // Walk +Z onto bone01 while elevator rests at bottom doorway (y = -1)
  for (let i = 0; i < 30; i++) {
    combat.stepPlayer({ up: true, run: true }, 1 / SETTINGS.updatesPerSecond);
    combat.step(1 / SETTINGS.updatesPerSecond);
    if (sim.attachedDynamicPlatform) break;
  }
  assert.ok(sim.attachedDynamicPlatform !== null, 'attaches to elevator when stepping onto platform');
  // Walk -Z back off bone01 onto static bottom deck
  for (let i = 0; i < 40; i++) {
    combat.stepPlayer({ down: true, run: true }, 1 / SETTINGS.updatesPerSecond);
    combat.step(1 / SETTINGS.updatesPerSecond);
    if (!sim.attachedDynamicPlatform && sim.grounded && sim.z < -1050) break;
  }
  const carry = world.dynamicPlatformCarry({ slot: 0, boneLower: 'bone01', frame: 0 }, sim.x, sim.z, sim.radius);
  assert.equal(carry.inside, false, 'player walked off the elevator footprint');
  assert.equal(sim.attachedDynamicPlatform, null, 'detaches platform attachment after leaving elevator');
});
