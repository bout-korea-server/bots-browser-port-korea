import fs from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ServerMatchRoom } from '../server/match-room.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { MatchAuthorityManager } from '../server/match-authority.mjs';
import { RoomMatchRelay } from '../server/ws-relay.mjs';
import { createHeadlessWorld, loadMapBundle, loadPlayerCombatBundle } from '../server/match-assets.mjs';
import { SETTINGS, SectorSimulation, matchPlayerStart, nativeDynamicMapObjectDescriptors } from '../src/sector-simulation.js';
import { validateSectorMapRecord } from '../src/sector.js';
import { SectorCombat, sweptAttackHit } from '../src/sector-combat.js';
import { DamageTimeline } from '../src/sector-feedback.js';
import { ClientPredictionController } from '../src/net-prediction.js';
import { SnapshotInterpolationBuffer } from '../src/net-interpolation.js';
import { MatchNetTransport } from '../src/net-transport.js';
import { encodeWorldSnapshot, decodeWorldSnapshot, encodeInputBatch, encodeNetPing, decodeNetPong, decodeInputBatch } from '../src/net-protocol.js';

function createFakeConn(slot, name = `Bot${slot}`, extra = {}) {
  const calls = { kills: [], pickups: [], deathChecks: [], finishes: [], hpPacks: 0, revivals: 0 };
  return {
    calls,
    conn: {
      connected: true,
      room: { number: 101, ownSlot: slot },
      sector: { run: extra.run ?? 77, rule: extra.rule ?? 0, map: extra.map ?? 1, phase: 'playing', drops: [] },
      character: {
        name,
        type: 1,
        level: 20,
        hp: 1000,
        speed: 1000,
        equipment: Array(19).fill(0),
        attackMin: 60,
        attackMax: 80,
        defense: 10,
        criticalChance: 50,
        hpPack: 0,
        hpPackCount: 0,
        revivalPack: 0,
        revivalPackCount: 0,
      },
      async reportSectorKill(run, id, monster, s) { calls.kills.push({ run, id, monster, s }); },
      async pickupSectorDrop(run, kind, type) { calls.pickups.push({ run, kind, type }); },
      async beginSectorDeath(run) { calls.deathChecks.push(run); },
      async finishSector(run, outcome, hitCredit, winnerTeam) { calls.finishes.push({ run, outcome, hitCredit, winnerTeam }); },
      async useHpPack() { calls.hpPacks++; },
      async useRevivalPack() { calls.revivals++; },
    },
  };
}

test('one co-op HP-pack input commits one debit and updates the room, sheet, and reconnect snapshot', async () => {
  const run = 88;
  const writes = [];
  const snapshots = [];
  const c0 = createFakeConn(0, 'Alice', { rule: 2, run });
  const c1 = createFakeConn(1, 'Bob', { rule: 2, run });
  const guest = Object.assign(new GameConnection(), c1.conn, {
    clientNumber: 23,
    equipment: { pack: { pack: 4030301 } },
    equipmentMeta: { pack: { pack: { id: 4030301, days: 3 } } },
    send(commandId, payload) { writes.push({ commandId, payload }); },
  });
  delete guest.useHpPack;
  Object.assign(guest.character, { hpPack: 4030301, revivalPack: 4030301, hpPackCount: 3, revivalPackCount: 3 });
  const authority = new MatchAuthorityManager();
  const room = new ServerMatchRoom({
    roomNumber: 101, run, rule: 2, mapWireId: 0,
    slots: [{ slot: 0, type: 1 }, { slot: 1, type: 1 }],
    getGameConnection: slot => slot === 0 ? c0.conn : guest,
    onSendSnapshot: (slot, bytes) => { if (slot === 1) snapshots.push(bytes); },
  });
  await room.init();
  authority.rooms.set(room.roomNumber, room);
  const sessions = new ClientSessions();
  sessions.matchAuthority = authority;
  sessions.require = () => ({ game: guest });
  sessions.state = () => ({});
  const player = room.players.get(1);
  const press = tick => {
    const batch = decodeInputBatch(encodeInputBatch({
      latestInputTick: tick, commands: [{ tick, controls: { packOrBaseG: true } }],
    }));
    room.enqueueInputBatch(1, batch);
    room.stepTick();
    room.enqueueInputBatch(1, batch);
    room.stepTick();
  };
  const reply = async (remaining, requestId = writes.at(-1).payload.readUInt32LE(2)) => {
    const payload = Buffer.alloc(8);
    payload.writeUInt32LE(requestId);
    payload.writeInt32LE(remaining, 4);
    guest.emit('frame', { commandId: 0x2f5c, payload });
    await new Promise(resolve => setImmediate(resolve));
  };

  player.hp = 500;
  press(1);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].commandId, 0x2b78);
  assert.equal(writes[0].payload.readUInt32LE(6), run);
  assert.equal(writes[0].payload.readUInt32LE(10), 4030301);
  assert.equal((await sessions.sectorOperation('test', 'hp-pack', { run })).hpPackRemaining, null);
  assert.equal(writes.length, 1);
  await reply(2, 0); // A stale reply cannot settle the in-flight press.
  assert.equal(player.hp, 500);
  await reply(2);
  assert.equal(player.hp, 700);
  assert.equal(player.character.hpPackCount, 2);
  assert.equal(guest.character.hpPackCount, 2);
  assert.equal(guest.equipmentMeta.pack.pack.days, 2);

  press(2);
  await reply(-1);
  assert.equal(player.hp, 700);
  assert.equal(guest.character.hpPackCount, 2);
  press(3);
  await reply(1);
  assert.equal(player.hp, 900);
  player.hp = 700;
  press(4);
  await reply(0);
  assert.equal(player.hp, 900);
  assert.equal(player.character.hpPack, 0);
  assert.equal(guest.character.hpPack, 0);
  assert.equal(guest.equipment.pack.pack, 0);
  assert.equal(guest.equipmentMeta.pack.pack, null);
  room.handlePeerReconnect(1);
  const reconnect = decodeWorldSnapshot(snapshots.at(-1), () => null);
  assert.equal(reconnect.local.hp, 900);
  assert.equal(reconnect.local.hpPackCount, 0);
  press(5);
  assert.equal(writes.length, 4);
  authority.close();
});

test('co-op Sector summons the guest MiniTank and snapshots removal and cooldown', async () => {
  const packs = [0, 4052101, 4051501, 4051601];
  const slots = packs.map((pack, slot) => ({
    slot, type: 1, equipment: Array.from({ length: 19 }, (_, i) => i === 15 ? pack : 0),
  }));
  const conns = slots.map(({ slot }) => createFakeConn(slot, undefined, { rule: 2, run: 77 }));
  const snapshots = new Map();
  const room = new ServerMatchRoom({
    roomNumber: 101, run: 77, rule: 2, mapWireId: 0, matchSeed: 0, slots,
    getGameConnection: slot => conns[slot].conn,
    onSendSnapshot: (slot, bytes) => snapshots.set(slot, bytes),
  });
  await room.init();
  assert.equal(room.combat.random, room.rng);
  const allies = room.combat.enemies.filter(e => e.team === 3);
  assert.deepEqual(allies.map(e => e.id), [129]);
  const [tank] = allies;
  const press = (slot, tick) => room.enqueueInputBatch(slot, decodeInputBatch(encodeInputBatch({
    latestInputTick: tick, commands: [{ tick, controls: { mercD: true } }],
  })));
  for (const { slot } of slots) press(slot, 1);
  room.stepTick();
  assert.equal(tank.active, true);
  assert.equal(tank.ownerSlot, 1);
  assert.equal(tank.group, 4);
  assert.equal(tank.mercenaryActivations, 1);
  assert.equal(tank.maxHp, Math.trunc(Number(tank.definition.fields[14]) * 1000 / 100));
  for (const slot of [0, 1]) {
    room.handlePeerReconnect(slot);
    const snap = decodeWorldSnapshot(snapshots.get(slot), () => null);
    const ally = snap.npcs.find(e => e.id === 129);
    assert.equal(ally.active, true);
    assert.equal(ally.mercenaryActivations, 1);
    assert.equal(ally.hp, tank.hp);
    assert.equal(snap.local.mercenaryCooldownRemMs > 0, slot === 1);
  }

  // Present a hostile at the end of the opening jump and let the ally's AI attack it.
  for (let i = 0; i < 120 && tank.flight; i++) room.stepTick();
  const target = room.combat.enemies.find(e => e.id < 128 && e.active && !e.isObject);
  Object.assign(target, { x: tank.x, y: tank.y, z: tank.z - 75 });
  tank.facing = 0;
  target.hp = 1;
  target.definition = { ...target.definition, combat: { ...target.definition.combat, detectionRange: 0 } };
  for (let i = 0; i < 180 && target.hp > 0; i++) room.stepTick();
  assert.equal(target.hp, 0, 'MiniTank lands a lethal melee hit');
  assert.equal(conns[0].calls.kills.length, 0);
  assert.equal(conns[1].calls.kills[0]?.id, target.id);

  room.combat.receiveNpcDamage(tank, tank.hp, 17, 0);
  for (let i = 0; i < 150 && tank.active; i++) room.stepTick();
  assert.equal(tank.active, false);
  press(1, 2);
  room.stepTick();
  assert.equal(tank.active, false, 'the owner cannot resummon during cooldown');
  room.handlePeerReconnect(1);
  const recovered = decodeWorldSnapshot(snapshots.get(1), () => null);
  assert.equal(recovered.npcs.find(e => e.id === 129).mercenaryActivations, 1);
  assert.equal(recovered.npcs.find(e => e.id === 129).active, false);
  room.combat.time = tank.mercenaryReadyAt / 1000 + 0.001;
  press(1, 3);
  room.stepTick();
  assert.equal(tank.active, true);
  assert.equal(tank.mercenaryActivations, 2);
  room.stop();
});

test('the two-slot room resolves NPC bullet victims and terrain unconditionally without a camera view gate', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 100, rule: 2, mapWireId: 0,
    slots: [{ slot: 0, type: 1 }, { slot: 1, type: 1 }],
  });
  await room.init();
  const host = room.players.get(0);
  const guest = room.players.get(1);
  Object.assign(host.sim, { x: 500, y: 0, z: 0 });
  Object.assign(guest.sim, { x: 0, y: 0, z: 0, facing: 0 });
  const shooter = room.combat.enemies.find(actor => actor.active && actor.id < 128);
  const wall = { kind: 0, translation: [0,0,0], nativeTop: 20, planes: [[0,1,0,-20]] };
  room.combat.world = { projectileVolumes: [wall], staticObjVolumes: [wall], monsterBulletInView: () => false };
  const shot = room.combat.spawnEnemyProjectile(shooter, {
    gun: 1, bulletType: 5, origin: [0,50,-100], headingDegrees: 270, damage: 53,
  });
  for (let frame = 0; frame < 3 && shot.nativeState === 0; frame++) room.combat.stepEnemyProjectiles(1 / 60);
  assert.equal(shot.nativeState, 1);
  assert.equal(guest.hp, 947);
  assert.equal(host.hp, 1000);

  const terrainShot = room.combat.spawnEnemyProjectile(shooter, {
    gun: 1, bulletType: 5, origin: [1000,20,-300], headingDegrees: 0, damage: 53,
  });
  const previous = terrainShot.position;
  room.combat.stepEnemyProjectiles(1 / 60);
  assert.equal(terrainShot.nativeState, 2);
  assert.equal(terrainShot.frame, 0);
  assert.equal(terrainShot.position, previous);
  room.stop();
});

test('snapshot clock uses the effective limit and elapsed time at 60 Hz', async () => {
  const slots = [{ slot: 0, type: 1 }];
  const start = 50_000;
  for (const [rule, limit, expected] of [[2, '', 450_000], [3, '', 450_000], [2, '123', 123_000], [2, '0', 0]]) {
    const room = new ServerMatchRoom({ roomNumber: 100, rule, mapWireId: 0, slots, timeLimitOverride: limit, playStartedAt: start });
    await room.init();
    room.stepTick(start - 1);
    assert.equal(room.buildSharedSnapshotFields().matchRemainingMs, expected);
    room.stepTick(start);
    assert.equal(room.buildSharedSnapshotFields().matchRemainingMs, expected);
    for (let tick = 1; tick <= 60; tick++) room.stepTick(start + tick * 1000 / 60);
    assert.equal(room.buildSharedSnapshotFields().matchRemainingMs, Math.max(0, expected - 1000));
    room.stepTick(start + 60_000);
    assert.equal(room.buildSharedSnapshotFields().matchRemainingMs, Math.max(0, expected - 60_000));
    room.stop();
  }
});

test('ServerMatchRoom runs 60Hz PvP with input batches, delta snapshots, disconnect tolerance, and reconnect recovery', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });
  const snapshots = new Map([[0, []], [1, []]]);
  const eventsLog = [];

  const room = new ServerMatchRoom({
    roomNumber: 101,
    run: 77,
    rule: 0,
    mapWireId: 1,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : slot === 1 ? c1.conn : null),
    onSendSnapshot: (slot, bytes) => { snapshots.get(slot).push(bytes); },
    onSendEvents: (bytes, rawEvents) => { eventsLog.push(...rawEvents); },
  });

  await room.init();
  assert.equal(room.ready, true);
  assert.equal(room.players.size, 2);

  // Send movement inputs for slot 0 and step 6 ticks
  const startX = room.players.get(0).sim.x;
  room.enqueueInputBatch(0, {
    ackSnapshotTick: 0,
    renderTick: 0,
    latestInputTick: 3,
    commands: [
      { tick: 1, controls: { right: true, run: true }, actionHint: 0 },
      { tick: 2, controls: { right: true, run: true }, actionHint: 0 },
      { tick: 3, controls: { right: true, run: true }, actionHint: 0 },
    ],
  });

  for (let i = 0; i < 6; i++) room.stepTick();
  assert.notEqual(room.players.get(0).sim.x, startX);
  assert.ok(snapshots.get(0).length >= 3);

  const decodedSnap = decodeWorldSnapshot(snapshots.get(0)[0], () => null);
  assert.equal(decodedSnap.players.length, 2);
  assert.equal(decodedSnap.localSlot, 0);

  // Verify lag-compensated PvP melee strike damages defender & emits player-hit event
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  p1.sim.x = p0.sim.x + 25;
  p1.sim.y = p0.sim.y;
  p1.sim.z = p0.sim.z;
  p0.sim.facing = -Math.PI / 2; // facing +X toward p1
  p0.sim.setGroup(7);
  room.applySlotStrikePlayer(p0, p1, false);
  assert.ok(p1.hp < 1000);

  room.enqueueInputBatch(1, { commands: [{ tick: 360, controls: {}, actionHint: 0 }] });
  room.stepTick();

  // Disconnect slot 1: slot 0 simulation keeps advancing without stalling
  room.handlePeerDisconnect(1);
  const tickBefore = room.tick;
  for (let i = 0; i < 4; i++) room.stepTick();
  assert.equal(room.tick, tickBefore + 4);

  // Reconnect slot 1: immediately sends a full (non-delta) snapshot
  const prevLen1 = snapshots.get(1).length;
  room.handlePeerReconnect(1);
  assert.equal(snapshots.get(1).length, prevLen1 + 1);
  const reconnSnap = decodeWorldSnapshot(snapshots.get(1).at(-1), () => null);
  assert.equal(reconnSnap.isDelta, false);
  assert.equal(reconnSnap.ackInputTick, 360);

  const reloadedPrediction = new ClientPredictionController();
  let clientState;
  reloadedPrediction.reconcile({
    ackInputTick: reconnSnap.ackInputTick,
    serverLocalState: reconnSnap.local,
    applyServerStateFn: state => { clientState = state; },
  });
  const resumed = reloadedPrediction.recordLocalTick({ right: true }, clientState);
  const inputPacket = encodeInputBatch({ ...resumed, ackSnapshotTick: reconnSnap.serverTick });
  room.enqueueInputBatch(1, decodeInputBatch(inputPacket));
  room.stepTick();
  assert.equal(p1.lastAckTick, 361);

  room.stop();
});

test('ServerMatchRoom Sector mode settles kills and drop pickups directly on GameConnection', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 2, map: 1, run: 88 });
  const c1 = createFakeConn(1, 'Bob', { rule: 2, map: 1, run: 88 });
  const room = new ServerMatchRoom({
    roomNumber: 102,
    run: 88,
    rule: 2,
    mapWireId: 1,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();
  const activeEnemy = room.combat.enemies.find(e => e.active && e.hp > 0);
  assert.ok(activeEnemy);

  // Defeat enemy via slot 0
  room.applySlotStrikeEnemy(room.players.get(0), activeEnemy, { fieldGunHeading: 0, fieldGunDamage: activeEnemy.hp });
  assert.equal(activeEnemy.hp, 0);
  assert.equal(c0.calls.kills.length, 1);

  // Announce drop at enemy position and walk slot 0 on top to verify pickup call
  const p0 = room.players.get(0);
  p0.sim.x = activeEnemy.x;
  p0.sim.z = activeEnemy.z;
  room.announceDrops([{ kind: 1, type: 2, frame: 0, npc: activeEnemy.id, picked: false, spawnId: 10 }]);
  for (let i = 0; i < 35; i++) room.stepTick();
  assert.ok(c0.calls.pickups.some(p => p.kind === 1 && p.type === 2));

  const manager = new MatchAuthorityManager();
  c0.conn.room.number = c1.conn.room.number = room.roomNumber;
  manager.rooms.set(room.roomNumber, room);
  const p1 = room.players.get(1);
  Object.assign(p1, { hp: 0, dead: true, voidDefeat: true });
  p1.sim.y = -1000;
  p1.sim.vy = -40;
  p0.hp = p0.maxHp - 10;
  manager.onGameFrame(c1.conn, 0x2f54, Buffer.from([1, 0, 1, 0]));
  assert.equal(p1.dead, true, 'the channel death acknowledgement does not revive the player');
  assert.equal(p1.hp, 0);

  const revival = Buffer.from([1, 0, 1, 0]);
  Object.assign(c1.conn.sector, { recoveryEpoch: 1, recoveryPackSlot: 1 });
  manager.onGameFrame(c1.conn, 0x273a, Buffer.from([1, 0, 0, 0]));
  assert.equal(p1.dead, true, 'a failed revival does not restore the player');
  manager.onGameFrame(c1.conn, 0x273a, revival);
  assert.equal(p1.dead, false);
  assert.equal(p1.hp, p1.maxHp);
  assert.equal(p1.voidDefeat, false);
  assert.deepEqual([p1.sim.x, p1.sim.y, p1.sim.z], p1.sim.spawn);
  assert.equal(p1.sim.facing, p1.sim.spawnFacing);
  assert.equal(p1.sim.vy, 0);
  assert.equal(p0.hp, p0.maxHp);

  Object.assign(p1, { hp: 0, dead: true });
  Object.assign(c0.conn.sector, { recoveryEpoch: 1, recoveryPackSlot: 1 });
  manager.onGameFrame(c0.conn, 0x273a, revival);
  assert.equal(p1.dead, true, 'a second recipient of the same reply cannot revive the player again');
  room.announceDrops([{ kind: 1, type: 6, frame: 0, npc: activeEnemy.id, spawnId: 11 }]);
  const rebirthDrop = room.dropField.items.get('1:6');
  assert.ok(rebirthDrop);
  Object.assign(c0.conn.sector, {
    recoveryEpoch: 2, recoveryPackSlot: null, drops: [{ kind: 1, type: 6, picked: true, recoveryEpoch: 2, spawnId: 11 }],
  });
  manager.onGameFrame(c0.conn, 0x2f23);
  assert.equal(p1.dead, false);
  assert.deepEqual([p1.sim.x, p1.sim.y, p1.sim.z], [rebirthDrop.x, rebirthDrop.y, rebirthDrop.z]);
  assert.deepEqual(room.pendingEvents.filter(ev => ev.type === 'team-recovered').map(ev => ev.packSlot), [1, null]);
  manager.close();
  room.stop();
});

test('Sector guard preserves Dono-Pero chip damage and keeps damage numbers local', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 104, rule: 2, mapWireId: 3,
    slots: [{ slot: 0, type: 1 }, { slot: 1, type: 1 }],
  });
  await room.init();
  const player = room.players.get(0);
  const enemy = room.combat.enemies.find(e => e.definition.id === 162);
  assert.ok(enemy, 'Dono-Pero is present in the original map');
  enemy.group = 40;
  enemy.facing = Math.PI;
  player.character.guardReduction = 800;
  const hitPose = () => room.getCombatPlayersList().find(p => p.slot === player.slot);
  function resetGuard(facing, group = 28) {
    player.hp = 1000;
    player.playerReaction = null;
    player.sim.setGroup(group);
    player.sim.facing = facing;
    player.sim.grounded = true;
  }

  resetGuard(0);
  assert.equal(room.handleEnemyPlayerHit(hitPose(), enemy), 'guard');
  const block = room.pendingEvents.at(-1);
  assert.equal(block.guardGroup, 28);
  assert.ok(block.damage > 0 && block.damage < 11);
  assert.equal(player.hp, 1000 - block.damage);
  resetGuard(Math.PI);
  assert.equal(room.handleEnemyPlayerHit(hitPose(), enemy), 'hit');

  const shot = { shooterId: enemy.id, direction: [0, 1], damage: 53 };
  resetGuard(0, 31);
  assert.deepEqual(room.handleBulletPlayerHit(hitPose(), shot), { state: 2 });
  assert.equal(player.hp, 990);
  assert.equal(player.sim.group, 31, 'projectile guard does not trigger the melee counter');
  const projectileChip = room.pendingEvents.at(-1);
  assert.equal(projectileChip.guarded, true);
  assert.equal(projectileChip.reaction, undefined);
  resetGuard(Math.PI);
  assert.deepEqual(room.handleBulletPlayerHit(hitPose(), shot), { state: 1 });
  assert.equal(player.hp, 947);
  assert.equal(player.playerReaction.group, 17);
  resetGuard(0);
  player.character.evade = 1000;
  assert.deepEqual(room.handleBulletPlayerHit(hitPose(), shot), { state: 2 });
  assert.equal(player.hp, 1000);
  assert.equal(player.playerReaction.group, 36);

  const guest = room.players.get(1);
  const view = new SectorCombat(room.bundle.sectorData, room.world, guest.sim, guest.character,
    guest.normalModel, room.bundle.monsterModels, { authorityMode: 'client', localPlayerSlot: 1 });
  const visibleEnemy = view.enemies.find(e => e.definition.id === 162);
  Object.assign(visibleEnemy, { active: true, group: 0 });
  const guardEffects = [];
  view.onNpcGuardEffect = pose => guardEffects.push([pose.id, pose.group, pose.frame]);
  Object.assign(enemy, { active: true, group: 28, frameTime: 12 / SETTINGS.updatesPerSecond });
  assert.equal(room.combat.receiveNpcGuardPushback(enemy), true);
  const enemyBlock = room.pendingEvents.at(-1);
  assert.equal(enemyBlock.type, 'enemy-guard-block');
  assert.equal(enemyBlock.frame, 12);
  assert.equal(enemy.frameTime, 0);
  const npcDamage = { type: 'enemy-hit', id: visibleEnemy.id, damage: 12, x: 0, y: 0, z: 0 };
  view.applyAuthoritativeEvents([block, projectileChip, enemyBlock, { ...npcDamage, sourceSlot: 0 },
    { ...npcDamage, sourceSlot: 1 }, { ...block, targetSlot: 1 },
    { ...npcDamage, type: 'player-hit', targetSlot: 2, sourceSlot: 0 }]);
  const damage = new DamageTimeline(room.globals.labelContract, { randomInt: () => 0 });
  damage.step(view.events);
  assert.deepEqual(damage.instances.map(pop => [pop.target, pop.damage]), [['enemy', 12], ['player', block.damage]]);
  assert.deepEqual(guardEffects, [[visibleEnemy.id, 28, 12]]);
  assert.equal(visibleEnemy.group, 0, 'reliable impact cue keeps the interpolated animation');
  room.stop();
});

test('Sector guard survives a missing input batch and releases on key-up or peer detach', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 104, rule: 2, mapWireId: 3,
    slots: [{ slot: 0, type: 1, guardReduction: 800 }, { slot: 1, type: 1, guardReduction: 800 }],
  });
  await room.init();
  const player = room.players.get(1);
  const enemy = room.combat.enemies.find(e => e.definition.id === 162);
  enemy.group = 40;
  enemy.facing = Math.PI;
  player.sim.facing = 0;
  assert.equal(player.character.guardReduction, 800);
  let clientTick = 0;
  const stepInput = controls => {
    if (controls) room.enqueueInputBatch(player.slot, { commands: [{ tick: ++clientTick, controls }] });
    for (const input of room.drainSlotInputs(player)) room.stepPlayerSlot(player, input, SETTINGS.simulationStep);
  };
  const holdGuard = () => {
    for (let i = 0; i < 16 && player.sim.group !== 28; i++) stepInput({ guard: true });
    assert.equal(player.sim.group, 28);
  };

  holdGuard();
  // Simulate a 300 ms delivery gap while holding the same key.
  for (let i = 0; i < 18; i++) stepInput();
  const playerPose = () => room.getCombatPlayersList().find(p => p.slot === player.slot);
  assert.equal(room.handleEnemyPlayerHit(playerPose(), enemy), 'guard');
  for (let i = 0; i < 18; i++) stepInput();
  assert.equal(room.handleEnemyPlayerHit(playerPose(), enemy), 'guard');
  assert.equal(player.playerReaction, null);
  stepInput({});
  assert.ok(![28, 31].includes(player.sim.group), 'a genuine release still ends the guard');
  for (let i = 0; i < 8; i++) stepInput({});
  holdGuard();
  room.handlePeerDisconnect(player.slot);
  for (let i = 0; i < 12; i++) stepInput();
  assert.ok(![28, 31].includes(player.sim.group), 'detach clears the cached held input');
  room.stop();
});

test('PvP and Base melee use the live guard and counter state with rewound contact geometry', async () => {
  for (const rule of [0, 1, 3]) {
    const room = new ServerMatchRoom({
      roomNumber: 104, rule, mapWireId: 1,
      slots: [{ slot: 0, type: 1, position: 0 }, { slot: 1, type: 1, position: 1, guardReduction: 800 }],
    });
    await room.init();
    const attacker = room.players.get(0), defender = room.players.get(1);
    const contactPose = { x: 0, y: 0, z: -24, facing: 0, group: 0 };
    attacker.sim.facing = 0;
    attacker.sim.setGroup(7);
    defender.sim.facing = Math.PI;
    defender.sim.setGroup(28);
    assert.equal(room.canSlotStrikePlayer(attacker, defender), true);
    room.applySlotStrikePlayer(attacker, defender, null, contactPose);
    const block = room.pendingEvents.at(-1);
    assert.equal(block.type, 'pvp-guard-hit');
    assert.equal(defender.playerReaction, null);
    assert.equal(defender.sim.group, 28);

    defender.sim.setGroup(31);
    room.applySlotStrikePlayer(attacker, defender, null, contactPose);
    assert.equal(room.pendingEvents.at(-1).type, 'counter-guard');
    assert.equal(defender.sim.group, 33);
    assert.equal(room.canSlotStrikePlayer(attacker, defender), false);
    const hp = defender.hp;
    room.elapsedSec = defender.playerProtectionUntil + 0.01;
    defender.sim.setGroup(29);
    room.applySlotStrikePlayer(attacker, defender, null, { ...contactPose, group: 28, facing: Math.PI });
    assert.equal(room.pendingEvents.at(-1).type, 'player-hit');
    assert.ok(defender.hp < hp);
    room.stop();
  }
});

test('rewound Sector melee commits light flinch and finisher recoil on the live NPC', async () => {
  const snapshots = new Map();
  const room = new ServerMatchRoom({
    roomNumber: 104, rule: 2, mapWireId: 0,
    slots: [{ slot: 0, type: 1 }, { slot: 1, type: 1 }],
    onSendSnapshot: (slot, bytes) => snapshots.set(slot, decodeWorldSnapshot(bytes, () => null)),
  });
  await room.init();
  const guest = room.players.get(1);
  const p = guest.sim;
  const model = room.getPlayerModel(guest);
  const enemy = room.combat.enemies.find(e => e.active);

  for (const [attackGroup, reactionGroup, state] of [[7, 15, 'flinch'], [10, 17, 'hurt']]) {
    guest.playerHits.clear();
    guest.character.criticalChance = 0;
    p.setGroup(attackGroup);
    Object.assign(p, { facing: -Math.PI / 2, frameTime: 4 / SETTINGS.updatesPerSecond, actionDirection: [1, 0] });
    room.combat.setAction(enemy, 'attack', 7);
    Object.assign(enemy, { hp: 2000, x: p.x + 65, y: p.y, z: p.z, facing: 0 });
    assert.ok(sweptAttackHit(model, p, enemy.model, enemy, SETTINGS.simulationStep));
    room.tick += 5;
    room.recordLagFrame();
    guest.renderTick = room.tick;
    room.tick += 5;
    const liveX = p.x + 185;
    Object.assign(enemy, { x: liveX, frameTime: 0.2 });
    assert.equal(sweptAttackHit(model, p, enemy.model, enemy, SETTINGS.simulationStep), false);

    room.resolvePlayerAttacks(guest, SETTINGS.simulationStep);

    assert.ok(enemy.hp < 2000);
    assert.equal(enemy.x, liveX);
    assert.equal(enemy.state, state);
    assert.equal(enemy.group, reactionGroup);
    assert.equal(enemy.frameTime, 0);
    assert.equal(enemy.facing, Math.fround(Math.PI / 2));
    const hit = room.pendingEvents.findLast(ev => ev.type === 'enemy-hit');
    assert.equal(hit.x, liveX);
    assert.equal(hit.reaction, reactionGroup);

    const hp = [...room.players.values()].map(r => r.hp);
    for (let frame = 0; frame < 4; frame++) room.combat.step(1 / SETTINGS.updatesPerSecond);
    assert.ok(enemy.x > liveX, 'the NPC moves away during the reaction');
    assert.deepEqual([...room.players.values()].map(r => r.hp), hp);
    room.broadcastSnapshots();
    for (const slot of [0, 1]) {
      const npc = snapshots.get(slot).npcs.find(e => e.id === enemy.id);
      assert.equal(npc.group, reactionGroup);
      assert.ok(npc.x > liveX);
    }
  }
  room.stop();
});

test('DM-Entrance-Elite uses Sector assets, seeded starts, and symmetric authoritative NPC collision', async () => {
  const snapshots = new Map();
  const room = new ServerMatchRoom({
    roomNumber: 103, run: 1, rule: 2, mapWireId: 3, matchSeed: 1, playStartedAt: 1000,
    slots: [{ slot: 0, type: 1 }, { slot: 1, type: 3 }],
    onSendSnapshot: (slot, bytes) => {
      if (!snapshots.has(slot)) snapshots.set(slot, decodeWorldSnapshot(bytes, () => null));
    },
  });
  await room.init();
  assert.equal(room.bundle.mapRecord.name, '[Lv8]DM-Entrance-Elite');
  assert.equal(room.bundle.sectorData.mapRecord.folder, 'planet_elite01');
  assert.deepEqual(room.bundle.dynamicModels, []);
  assert.deepEqual(room.world.dynamicObjects, []);
  for (const id of [1, 3, 6]) {
    const map = JSON.parse(fs.readFileSync(new URL(`../../assets/meshes/sector-${id}.json`, import.meta.url), 'utf8'));
    assert.deepEqual(nativeDynamicMapObjectDescriptors(map), []);
  }

  const expected = [[-6688, -7648], [-6816, -7648]];
  const initialEnemy = room.combat.enemies.find(enemy => enemy.active);
  const enemyStart = [initialEnemy.x, initialEnemy.y, initialEnemy.z, initialEnemy.frameTime];
  room.stepTick(998);
  room.stepTick(999);
  assert.equal(room.elapsedSec, 0);
  assert.deepEqual([initialEnemy.x, initialEnemy.y, initialEnemy.z, initialEnemy.frameTime], enemyStart);
  for (const [slot, player] of room.players) {
    const local = snapshots.get(slot).local;
    assert.deepEqual([local.x, local.z], expected[slot]);
    assert.ok(Math.abs(local.facing - Math.PI) < 1e-6);
    assert.deepEqual([player.sim.x, player.sim.z], expected[slot]);
  }
  room.stepTick(1000);
  assert.equal(room.elapsedSec, SETTINGS.simulationStep);

  const guest = room.players.get(1);
  const world = createHeadlessWorld(room.bundle);
  const start = matchPlayerStart(room.bundle.sectorData, { rule: 2, slot: guest.slot, seed: 1, world });
  const sim = new SectorSimulation(world, { spawn: start.position, motion: guest.normalModel.motion });
  const client = new SectorCombat(room.bundle.sectorData, world, sim, guest.character, guest.normalModel, room.bundle.monsterModels,
    { authorityMode: 'client', rule: 2, localPlayerSlot: guest.slot, matchSeed: 1 });
  assert.deepEqual([sim.x, sim.z, start.facing], [...expected[1], Math.PI]);

  for (const player of room.players.values()) {
    const bot = player.sim;
    const enemy = room.combat.enemies.find(enemy => enemy.active);
    const radius = (player.normalModel.motion.radius + enemy.model.motion.radius * enemy.scale) / 2;
    const x = -7050, z = -7456;
    Object.assign(enemy, { x: x + radius + 1, y: 0, z });
    Object.assign(bot, { x, y: 1.38774085, z, grounded: true });
    assert.equal(room.world.blockedMove(x, z, x + 5, z, bot.y, bot.radius), false);
    room.stepPlayerSlot(player, { right: true }, SETTINGS.simulationStep);
    assert.equal(bot.x, x, `Slot ${player.slot} cannot move into the same authoritative NPC body`);
  }
  const clientEnemy = client.enemies.find(enemy => enemy.id === initialEnemy.id);
  Object.assign(clientEnemy, { x: initialEnemy.x, y: initialEnemy.y, z: initialEnemy.z });
  Object.assign(sim, { x: guest.sim.x, y: guest.sim.y, z: guest.sim.z, grounded: true });
  client.stepPlayer({ right: true }, SETTINGS.simulationStep);
  assert.deepEqual([sim.x, sim.y, sim.z], [guest.sim.x, guest.sim.y, guest.sim.z]);

  const bounds = { ...world.getSectorBounds() };
  client.applyAuthoritativeWorldState({ serverTick: 100, blockIndex: 1 });
  assert.equal(client.blockIndex, 1);
  assert.notDeepEqual(world.getSectorBounds(), bounds);
  client.applyAuthoritativeSnapshot({ serverTick: 99, blockIndex: 2 });
  assert.equal(client.blockIndex, 1);
  room.stop();
});

test('DM-Entrance-Elite run-jump stays above solid ground and real holes remain open', async () => {
  const bundle = await loadMapBundle(2, 3);
  const world = createHeadlessWorld(bundle);
  world.setSectorBounds(bundle.sectorData.dungeon.blocks[0].bounds);
  const { normalModel } = await loadPlayerCombatBundle({ type: 1 }, {});
  const simAt = slot => new SectorSimulation(world, {
    spawn: matchPlayerStart(bundle.sectorData, { rule: 2, slot, world }).position,
    motion: normalModel.motion,
  });
  const heatsink = JSON.parse(fs.readFileSync(new URL('../../assets/meshes/battle-3.json', import.meta.url), 'utf8'));
  assert.equal(nativeDynamicMapObjectDescriptors(heatsink, 1).length, 1);
  assert.deepEqual(nativeDynamicMapObjectDescriptors(heatsink, 2), []);
  assert.throws(() => validateSectorMapRecord(2, bundle.mapRecord, heatsink), /Missing original Sector map record/);

  const runner = simAt(7);
  for (let tick = 0; tick < 120; tick++) {
    runner.step({ down: tick < 40, up: tick >= 40, jump: tick === 3 || tick === 26, run: true }, SETTINGS.simulationStep);
    assert.ok(runner.y >= 0, `solid-deck run fell below native ground at tick ${tick}`);
  }
  assert.ok(runner.z > -7648);
  assert.equal(world.isNativeVoidHole(runner.x, 0, runner.z), false);

  const recovered = simAt(7);
  Object.assign(recovered, { x: -6688, y: -30, z: -7508, grounded: false, group: 4,
    jumpFlight: { group: 4, age: 1, baseY: 0 } });
  recovered.step({}, SETTINGS.simulationStep);
  assert.equal(recovered.y, 0);
  assert.equal(recovered.grounded, true);

  const pit = simAt(0);
  for (let tick = 0; tick < 65; tick++) pit.step({ left: true }, SETTINGS.simulationStep);
  assert.equal(world.isNativeVoidHole(pit.x, 0, pit.z), true);
  assert.ok(pit.y < -100);
});

test('ServerMatchRoom Base mode tracks Base objective destruction -> base-win settlement', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 3, map: 1, run: 99 });
  const c1 = createFakeConn(1, 'Bob', { rule: 3, map: 1, run: 99 });
  const eventsLog = [];
  const room = new ServerMatchRoom({
    roomNumber: 103,
    run: 99,
    rule: 3,
    mapWireId: 1,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
    onSendEvents: (_b, evs) => eventsLog.push(...evs),
  });
  await room.init();

  const team2Bases = room.combat.enemies.filter(e => e.isBaseObjective && e.baseTeam === 2);
  assert.ok(team2Bases.length > 0);
  for (const base of team2Bases) base.hp = 0;
  room.stepTick();

  assert.equal(room.combat.completed, true);
  assert.equal(room.combat.baseWinnerTeam, 1);
  assert.equal(c0.calls.finishes[0]?.outcome, 'clear');
  assert.equal(c1.calls.finishes[0]?.outcome, 'die');
  room.stop();
});

test('MatchAuthorityManager responds to binary PING with PONG and routes INPUT_BATCH', () => {
  const sentPackets = [];
  const relay = {
    peers: new Set(),
    sendBinary: (_peer, bytes) => { sentPackets.push(bytes); },
  };
  const manager = new MatchAuthorityManager({ relay });
  const fakePeer = { game: { room: { number: 55, ownSlot: 0 }, sector: { run: 77 } } };
  const fakeRoom = { run: 77, ended: false, tick: 321, enqueued: [], enqueueInputBatch(slot, batch) { this.enqueued.push({ slot, batch }); }, stop() {} };
  manager.rooms.set(55, fakeRoom);

  const pingBytes = encodeNetPing({ seq: 42, clientTimeMs: 1234 });
  assert.equal(manager.onPeerBinary(fakePeer, pingBytes), true);
  assert.equal(sentPackets.length, 1);
  const pong = decodeNetPong(sentPackets[0]);
  assert.equal(pong.seq, 42);
  assert.equal(pong.serverTick, 321);

  const inputBytes = encodeInputBatch({ latestInputTick: 10, commands: [{ controls: { up: true } }] });
  assert.equal(manager.onPeerBinary(fakePeer, inputBytes), true);
  assert.equal(fakeRoom.enqueued.length, 1);
  assert.equal(fakeRoom.enqueued[0].slot, 0);
  manager.close();
});

test('authority routes game connections, binary traffic, and terminal replies by match run', () => {
  const old = createFakeConn(0, 'Old', { run: 20 }).conn;
  const current = createFakeConn(0, 'Current', { run: 21 }).conn;
  const stalePeer = { game: old };
  const currentPeer = { game: current };
  const delivered = [];
  const relay = {
    peers: new Set([stalePeer, currentPeer]),
    sendBinary(peer, bytes) { delivered.push({ peer, bytes }); },
  };
  const manager = new MatchAuthorityManager({ relay, sessions: { sessions: new Map([[1, { game: old }], [2, { game: current }]]) } });
  const room = {
    run: 21, tick: 123, phase: 'playing', inputs: [], drops: [],
    enqueueInputBatch(slot, batch) { this.inputs.push({ slot, batch }); },
    announceDrops(drops) { this.drops.push(...drops); },
    stop() { this.ended = true; },
  };
  manager.rooms.set(101, room);
  assert.equal(manager.findGameConnectionInRoom(101, 21, 0), current);
  manager.sendFastToSlot(101, 21, 0, Uint8Array.of(1));
  manager.sendReliableToRoom(101, 21, Uint8Array.of(2));
  assert.deepEqual(delivered.map(entry => entry.peer), [currentPeer, currentPeer]);
  manager.onPeerBinary(stalePeer, encodeNetPing({ seq: 1 }));
  assert.equal(decodeNetPong(delivered.at(-1).bytes).serverTick, 0);
  const input = encodeInputBatch({ latestInputTick: 100, commands: [{ controls: { right: true } }] });
  manager.onPeerBinary(stalePeer, input);
  assert.equal(room.inputs.length, 0);
  manager.onPeerBinary(currentPeer, input);
  assert.equal(room.inputs.length, 1);

  old.sector.drops = [{ kind: 1, type: 2 }];
  manager.onGameFrame(old, 0x2f25);
  manager.onGameFrame(old, 0x272d);
  manager.onGameFrame(old, 0x2f1f);
  old.lastSectorReturn = { number: 101, run: 20 };
  old.sector = null;
  manager.onGameFrame(old, 0x2f2a);
  assert.deepEqual(room.drops, []);
  assert.equal(room.phase, 'playing');
  assert.equal(manager.getRoom(101), room);

  current.lastSectorReturn = { number: 101, run: 21 };
  current.sector = null;
  manager.onGameFrame(current, 0x2f2a);
  assert.equal(room.ended, true);
  assert.equal(manager.getRoom(101), null);
});

test('ServerMatchRoom grants transform charge on PvP and Sector hits without throwing Unsupported Sector transformation event', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });
  c0.conn.character.transformGaugeCapacity = 1000;
  c0.conn.character.preparationSpeed = 500;
  c1.conn.character.transformGaugeCapacity = 1000;

  const room = new ServerMatchRoom({
    roomNumber: 104,
    run: 101,
    rule: 0,
    mapWireId: 1,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();

  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  p0.maxTransformGauge = 1000;
  p0.transformGauge = 0;
  p1.maxTransformGauge = 1000;
  p1.transformGauge = 0;

  p1.sim.x = p0.sim.x + 20;
  p1.sim.y = p0.sim.y;
  p1.sim.z = p0.sim.z;
  p0.sim.facing = -Math.PI / 2;
  p0.sim.setGroup(7);

  // Must not throw and must grant both outgoing & incoming transform charge
  room.applySlotStrikePlayer(p0, p1, false);
  assert.ok(p0.transformGauge > 0, 'attacker should gain outgoing transform charge');
  assert.ok(p1.transformGauge > 0, 'defender should gain incoming transform charge');

  // Verify unknown route is ignored safely instead of crashing
  const prevGauge = p0.transformGauge;
  room.grantTransformCharge(p0, 'nonexistent-route');
  assert.equal(p0.transformGauge, prevGauge);

  room.stop();
});

test('60Hz client prediction stays in lockstep with ServerMatchRoom under 60ms RTT without snapping or getting stuck', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });

  // Simulated 30ms one-way (60ms RTT) delay queues (in ticks at 60Hz -> 2 ticks each way)
  const clientToServer = [];
  const serverToClient = [];
  let simTick = 0;

  const room = new ServerMatchRoom({
    roomNumber: 105,
    run: 102,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
    onSendSnapshot: (slot, bytes) => {
      if (slot === 0) serverToClient.push({ deliverAt: simTick + 2, bytes });
    },
  });
  await room.init();

  const p0Srv = room.players.get(0);
  const start = matchPlayerStart(room.bundle.sectorData, {
    rule: 0, slot: 0, position: 0, seed: 0, teamIndex: 0, world: room.world,
  });
  const clientSim = new SectorSimulation(room.world, {
    spawn: start.position,
    speed: 1000,
    radius: p0Srv.normalMovement.radius,
    walkPerTick: p0Srv.normalMovement.walkPerTick,
    runPerTick: p0Srv.normalMovement.runPerTick,
    motion: p0Srv.normalMovement.motion,
  });
  const clientCombat = new SectorCombat(
    room.bundle.sectorData,
    room.world,
    clientSim,
    p0Srv.character,
    p0Srv.normalModel,
    room.bundle.monsterModels,
    {
      authorityMode: 'client',
      transformGaugeContract: room.globals.labelContract.mainHud.transformGauge,
      transformedModel: p0Srv.transformedModel,
      transformedModels: p0Srv.transformedModels,
      transformationRules: room.globals.transformRules,
      rule: 0,
      matchSeed: 0,
      localPlayerSlot: 0,
      localPlayerPosition: 0,
      hostSlot: 0,
      remotePlayers: [{ slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, normalModel: p0Srv.normalModel }],
    },
  );
  clientSim.facing = start.facing ?? 0;

  const pred = new ClientPredictionController({ redundancy: 4 });
  const interp = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30 });
  const transport = new MatchNetTransport({
    webrtcEnabled: false,
    sendWsBinary: bytes => { clientToServer.push({ deliverAt: simTick + 2, bytes }); return true; },
    sendWsSignal: () => {},
    resolveBaseline: tick => interp.getBaseline(tick),
    nowMs: () => simTick * (1000 / 60),
    onSnapshot: snap => {
      if (!snap || snap.missingBaseline) return;
      interp.push(snap, simTick * (1000 / 60));
      clientCombat.applyAuthoritativeLocalState(snap.local, { includeKinematics: false });
      pred.reconcile({
        ackInputTick: snap.ackInputTick,
        serverLocalState: snap.local,
        sim: clientSim,
        applyServerStateFn: srv => {
          clientSim.x = srv.x; clientSim.y = srv.y; clientSim.z = srv.z;
          clientSim.facing = srv.facing;
          clientSim.vx = srv.vx; clientSim.vy = srv.vy; clientSim.vz = srv.vz;
          clientSim.group = srv.group; clientSim.frameTime = srv.frameTime;
          clientSim.grounded = Boolean(srv.grounded);
        },
        stepTickFn: ctrl => clientSim.step(ctrl, SETTINGS.simulationStep),
        captureStateFn: () => ({
          ...clientSim.capturePredictionState(),
          hasReaction: Boolean(clientCombat.playerReaction),
        }),
      });
    },
  });

  const initialX = clientSim.x;
  let prevX = initialX;
  let backwardsSteps = 0;

  for (simTick = 1; simTick <= 60; simTick++) {
    // Deliver client -> server packets due this tick
    while (clientToServer.length && clientToServer[0].deliverAt <= simTick) {
      const { bytes } = clientToServer.shift();
      const batch = decodeInputBatch(bytes);
      if (batch) room.enqueueInputBatch(0, batch);
    }

    // Client predicts one 60Hz tick moving right + running
    const controls = { right: true, run: true };
    clientCombat.stepPlayer(controls, SETTINGS.simulationStep);
    const batch = pred.recordLocalTick(controls, {
      ...clientSim.capturePredictionState(),
      hasReaction: Boolean(clientCombat.playerReaction),
    });
    transport.sendInputBatch(batch.commands, interp.getRenderTick(), transport.lastSnapshotTick, batch.latestInputTick);
    clientCombat.step(SETTINGS.simulationStep);

    // Server steps one 60Hz tick
    room.stepTick();

    // Deliver server -> client snapshots due this tick
    while (serverToClient.length && serverToClient[0].deliverAt <= simTick) {
      const { bytes } = serverToClient.shift();
      transport.handleBinaryPacket(bytes);
    }

    if (clientSim.x < prevX - 1e-4) backwardsSteps++;
    prevX = clientSim.x;
  }

  assert.ok(clientSim.x > initialX + 100, `expected smooth forward motion, got delta=${clientSim.x - initialX}`);
  assert.equal(backwardsSteps, 0, 'local player must never snap backwards during steady movement');
  assert.equal(pred.snaps, 0, 'no hard prediction snaps should occur');
  assert.equal(pred.reconciliations, 0, '60Hz client and server should stay in lockstep with zero mispredictions');
  assert.ok(p0Srv.sim.x > initialX + 80, 'server must also advance player smoothly');

  transport.close();
  room.stop();
});

test('loadPlayerCombatBundle reads equipped gun from room slot index 4 and derives wing/run-stop abilities', async () => {
  const eq = Array(19).fill(0);
  eq[4] = 2021100; // Field-Gun (model 110 / item 1100) in gear slot index 4
  const bundle = await loadPlayerCombatBundle({ type: 1, level: 20, hp: 1000, speed: 1000, rangeAttack: 100 }, { slot: 0, type: 1, equipment: eq });
  assert.ok(bundle.fieldGun, 'expected Field-Gun loadout from equipment[4]');
});

test('sector.js always decodes base transformedData alongside custom primaryTransformedData for same-stem peers', () => {
  const src = fs.readFileSync(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(src, /decodeMotion\(data\);\s*decodeMotion\(transformedData\);/);
  assert.match(src, /if\(!data\.motion\?\.decoded&&data\.motion\?\.tracks\)decodeMotion\(data\);/);
});

test('PvP combo knockback pushes defender away from attacker, lands cleanly into 20->21->idle without freezing, and allows follow-up hits', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });
  const room = new ServerMatchRoom({
    roomNumber: 106,
    run: 103,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();

  const p0 = room.players.get(0);
  const p1 = room.players.get(1);

  // Place p0 facing +X (-PI/2) and p1 directly in front (+X) of p0
  p1.sim.x = p0.sim.x + 30;
  p1.sim.y = p0.sim.y;
  p1.sim.z = p0.sim.z;
  p0.sim.facing = -Math.PI / 2;
  // Simulate p1 mid-punch when hit (must clear buffered attack and reset sim.group to 0)
  p1.sim.setGroup(8);

  // Hit 4 (combo finisher group 10) launches p1 into airborne recoil (17/18/19)
  p0.sim.setGroup(10);
  const startP1X = p1.sim.x;
  room.applySlotStrikePlayer(p0, p1, null);

  assert.ok(p1.playerReaction, 'defender should enter knockback reaction');
  assert.ok([17, 18, 19].includes(p1.playerReaction.group), `expected recoil group 17/18/19, got ${p1.playerReaction.group}`);
  assert.equal(p1.sim.group, 0, 'defender sim.group should reset to 0 when interrupted by hit');
  assert.ok(p1.playerReaction.push[0] > 0.5, `knockback push must point AWAY from attacker (+X), got [${p1.playerReaction.push}]`);

  // Step through full recoil flight -> landing (20) -> getup (21) -> idle (null)
  const seenGroups = new Set([p1.playerReaction.group]);
  let maxY = p1.sim.y;
  for (let i = 1; i <= 220; i++) {
    // Feed idle inputs at 60Hz for both slots just like live browsers
    room.enqueueInputBatch(0, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: {}, actionHint: 0 }] });
    room.enqueueInputBatch(1, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: {}, actionHint: 0 }] });
    room.stepTick();
    if (p1.playerReaction) seenGroups.add(p1.playerReaction.group);
    if (p1.sim.y > maxY) maxY = p1.sim.y;
  }

  assert.equal(room.ended, false, 'room must not crash or freeze on recoil landing');
  assert.ok(p1.sim.x > startP1X + 40, `defender must move away (+X) during recoil, delta=${p1.sim.x - startP1X}`);
  assert.ok(maxY > p0.sim.y + 10, `defender must rise into the air during recoil, maxY=${maxY}, floor=${p0.sim.y}`);
  assert.ok(seenGroups.has(20), `defender must transition through landing group 20, saw ${[...seenGroups]}`);
  assert.ok(seenGroups.has(21), `defender must transition through getup group 21, saw ${[...seenGroups]}`);
  assert.equal(p1.playerReaction, null, 'defender must finish recovery and return to controllable idle');
  assert.equal(p0.sim.group, 0, 'attacker combo finisher must complete and return to idle (0)');

  // After protection expires, attacker can hit defender again
  p1.playerProtectionUntil = 0;
  const hpBefore = p1.hp;
  p0.sim.setGroup(7);
  room.applySlotStrikePlayer(p0, p1, null);
  assert.ok(p1.hp < hpBefore, 'follow-up hit after recovery must deal damage');

  room.stop();
});

test('ServerMatchRoom runs full native transformation lifecycle (gauge -> Z -> 32 -> pending -> 23 -> 24 -> transformed -> drain -> revert)', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });
  c0.conn.character.transformGaugeCapacity = 1000;
  c0.conn.character.preparationSpeed = 500;
  c1.conn.character.transformGaugeCapacity = 1000;

  const room = new ServerMatchRoom({
    roomNumber: 107,
    run: 104,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();

  const p0 = room.players.get(0);
  assert.equal(p0.transformGauge, 0, 'gauge should start at 0 at match start');
  assert.ok(p0.transformCtrl?.enabled, 'slot 0 transform controller must be enabled');

  // Fill gauge to capacity and press Z
  p0.transformGauge = p0.maxTransformGauge;
  let tick = 1;
  room.enqueueInputBatch(0, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: tick, commands: [{ tick, controls: { transform: true, transformPressed: true }, actionHint: 0 }] });
  room.enqueueInputBatch(1, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: tick, commands: [{ tick, controls: {}, actionHint: 0 }] });
  room.stepTick();

  assert.equal(p0.sim.group, 32, 'pressing transform at full gauge should enter preparation group 32');

  let enteredTransformed = false;
  let sawPending = false;
  for (let i = 0; i < 400; i++) {
    tick++;
    room.enqueueInputBatch(0, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: tick, commands: [{ tick, controls: {}, actionHint: 0 }] });
    room.enqueueInputBatch(1, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: tick, commands: [{ tick, controls: {}, actionHint: 0 }] });
    room.stepTick();
    if (p0.transformPending) sawPending = true;
    if (p0.transformed && p0.sim.group === 0) {
      enteredTransformed = true;
      break;
    }
  }
  assert.equal(sawPending, true, 'should enter pending inhibition window before transformation');
  assert.equal(enteredTransformed, true, 'should complete 32 -> 23 -> 24 -> 0 and become transformed');

  // Drain gauge to 0 and verify automatic reversion back to normal form (group 0)
  p0.transformGauge = 0.01;
  let reverted = false;
  for (let i = 0; i < 180; i++) {
    tick++;
    room.enqueueInputBatch(0, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: tick, commands: [{ tick, controls: {}, actionHint: 0 }] });
    room.enqueueInputBatch(1, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: tick, commands: [{ tick, controls: {}, actionHint: 0 }] });
    room.stepTick();
    if (!p0.transformed && p0.sim.group === 0) {
      reverted = true;
      break;
    }
  }
  assert.equal(reverted, true, 'transformed player should automatically revert back to normal idle when gauge drains');

  room.stop();
});

test('PvP lethal hit keeps victim visible through knockback/landing/death clip 22, spawns respawn, and emits hit numbers on attacker and defender', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });
  const allEvents = [];
  const snapshots = new Map([[0, []], [1, []]]);

  const room = new ServerMatchRoom({
    roomNumber: 108,
    run: 105,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
    onSendEvents: (_bytes, evs) => { allEvents.push(...evs); },
    onSendSnapshot: (slot, bytes, personal) => { snapshots.get(slot).push(personal); },
  });
  await room.init();

  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  p1.hp = 10;
  p1.sim.x = p0.sim.x + 25;
  p1.sim.y = p0.sim.y;
  p1.sim.z = p0.sim.z;
  p0.sim.facing = -Math.PI / 2;
  p0.sim.setGroup(10);

  room.applySlotStrikePlayer(p0, p1, null);
  assert.equal(p1.hp, 0);

  // Verify attacker SectorCombat & defender SectorCombat record appropriate damage events
  const attackerRecords = [];
  const attackerCombat = new SectorCombat(
    room.bundle.sectorData, room.world, p0.sim, p0.character, p0.normalModel, room.bundle.monsterModels,
    {
      authorityMode: 'client',
      transformGaugeContract: room.globals.labelContract.mainHud.transformGauge,
      rule: 0, localPlayerSlot: 0, localPlayerPosition: 0, hostSlot: 0,
      remotePlayers: [{ slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 10, maxHp: 1000, speed: 1000, normalModel: p1.normalModel }],
    },
  );
  const origAttackerRec = attackerCombat.record.bind(attackerCombat);
  attackerCombat.record = ev => { attackerRecords.push(ev); return origAttackerRec(ev); };

  const defenderRecords = [];
  const defenderCombat = new SectorCombat(
    room.bundle.sectorData, room.world, p1.sim, p1.character, p1.normalModel, room.bundle.monsterModels,
    {
      authorityMode: 'client',
      transformGaugeContract: room.globals.labelContract.mainHud.transformGauge,
      rule: 0, localPlayerSlot: 1, localPlayerPosition: 1, hostSlot: 0,
      remotePlayers: [{ slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, maxHp: 1000, speed: 1000, normalModel: p0.normalModel }],
    },
  );
  const origDefenderRec = defenderCombat.record.bind(defenderCombat);
  defenderCombat.record = ev => { defenderRecords.push(ev); return origDefenderRec(ev); };

  const hitEvents = room.pendingEvents.filter(e => e.type === 'player-hit');
  assert.equal(hitEvents.length, 1);
  attackerCombat.applyAuthoritativeEvents(hitEvents);
  defenderCombat.applyAuthoritativeEvents(hitEvents);

  assert.ok(attackerRecords.some(e => e.type === 'pvp-hit' && e.damage > 0), 'attacker screen must record pvp-hit for yellow damage number popup');
  assert.ok(attackerCombat.damageDealt > 0, 'attacker damageDealt counter should increase');
  assert.ok(defenderRecords.some(e => e.type === 'player-hit' && e.damage > 0), 'defender screen must record player-hit for red damage number popup');

  // Step through recoil -> landing 20 -> death 22 -> native CBattlePlay elimination win (no respawn in rule 0)
  let sawRecoilNotDeadInSnap = false;
  let sawDeathClip22 = false;
  let winEvent = null;
  for (let i = 1; i <= 450; i++) {
    room.enqueueInputBatch(0, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: {}, actionHint: 0 }] });
    room.enqueueInputBatch(1, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: {}, actionHint: 0 }] });
    room.stepTick();
    const lastSnap = snapshots.get(0).at(-1);
    const snapP1 = lastSnap?.players?.find(pl => pl.slot === 1);
    if (snapP1) {
      if ([17, 18, 19, 20].includes(snapP1.group) && snapP1.dead === false) sawRecoilNotDeadInSnap = true;
      if (snapP1.group === 22) sawDeathClip22 = true;
    }
    winEvent = allEvents.find(e => e.type === 'pvp-win');
    if (winEvent) break;
  }
  assert.equal(sawRecoilNotDeadInSnap, true, 'victim snapshot.dead must stay false during knockback/landing so body does not vanish');
  assert.equal(sawDeathClip22, true, 'victim must enter death clip 22 before match ends');
  assert.ok(winEvent && winEvent.winner === 1, 'Alice (slot 0 -> winner 1) must win immediately once Bob is eliminated');
  assert.equal(allEvents.some(e => e.type === 'pvp-respawn'), false, 'Individual PvP (rule 0) must not respawn eliminated players');
  assert.equal(p1.dead, true);
  assert.equal(p1.hp, 0);

  room.stop();
});

test('ServerMatchRoom fires Field-Gun via native SectorFieldGun.tick without error and spawns projectile', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });
  const eq = Array(19).fill(0);
  eq[4] = 2021100;
  c0.conn.character.equipment = eq;
  c0.conn.character.rangeAttack = 100;

  const room = new ServerMatchRoom({
    roomNumber: 109,
    run: 106,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, equipment: eq, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
  });
  await room.init();

  const p0 = room.players.get(0);
  assert.ok(p0.fieldGun, 'slot 0 should have Field-Gun initialized');
  const startAmmo = p0.fieldGun.ammo;
  let fired = false;
  for (let i = 1; i <= 40; i++) {
    room.enqueueInputBatch(0, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: { guard: true, attack: true, attackPressed: i === 1 }, actionHint: 0 }] });
    room.enqueueInputBatch(1, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: {}, actionHint: 0 }] });
    room.stepTick();
    if (room.fieldGunProjectiles.length > 0) {
      fired = true;
      break;
    }
  }
  assert.equal(fired, true, 'Field-Gun guard+attack chord should fire a projectile');
  assert.equal(p0.fieldGun.ammo, startAmmo - 1);

  room.stop();
});

test('ServerMatchRoom breaks Holodeck tiles on combo recoil landing and syncs break identically to attacker and victim screens', async () => {
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 6 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 6 });
  const allEvents = [];
  const snapshots = new Map([[0, []], [1, []]]);

  const room = new ServerMatchRoom({
    roomNumber: 110,
    run: 107,
    rule: 0,
    mapWireId: 6,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: slot => (slot === 0 ? c0.conn : c1.conn),
    onSendEvents: (_bytes, evs) => { allEvents.push(...evs); },
    onSendSnapshot: (slot, bytes, personal) => { snapshots.get(slot).push(personal); },
  });
  await room.init();
  assert.equal(room.world.isHolodeck, true);

  // Place Bob in center of breakable tile #7 ([-5984, 0, -6048]) at crack stage 4 so combo finisher recoil landing breaks it to stage 5.
  const tileCenter = [-5984, 0, -6048];
  const serverTile = room.world.holodeckTiles.find(t => t.instanceIndex === 7);
  assert.ok(serverTile && serverTile.resource === 1);
  room.world.setHolodeckTileState(7, 4, 0, 0);

  // Create separate client worlds + SectorCombat instances for attacker (Alice) and victim (Bob) in client authorityMode.
  const clientWorld0 = createHeadlessWorld(room.bundle);
  const clientSim0 = new SectorSimulation(clientWorld0, { spawn: tileCenter, speed: 1000, motion: room.players.get(0).normalModel.motion });
  const attackerCombat = new SectorCombat(
    room.bundle.sectorData, clientWorld0, clientSim0, room.players.get(0).character, room.players.get(0).normalModel, room.bundle.monsterModels,
    {
      authorityMode: 'client',
      transformGaugeContract: room.globals.labelContract.mainHud.transformGauge,
      rule: 0, localPlayerSlot: 0, localPlayerPosition: 0, hostSlot: 0,
      remotePlayers: [{ slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, maxHp: 1000, speed: 1000, normalModel: room.players.get(1).normalModel }],
    },
  );

  const clientWorld1 = createHeadlessWorld(room.bundle);
  const clientSim1 = new SectorSimulation(clientWorld1, { spawn: tileCenter, speed: 1000, motion: room.players.get(1).normalModel.motion });
  const defenderCombat = new SectorCombat(
    room.bundle.sectorData, clientWorld1, clientSim1, room.players.get(1).character, room.players.get(1).normalModel, room.bundle.monsterModels,
    {
      authorityMode: 'client',
      transformGaugeContract: room.globals.labelContract.mainHud.transformGauge,
      rule: 0, localPlayerSlot: 1, localPlayerPosition: 1, hostSlot: 0,
      remotePlayers: [{ slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, maxHp: 1000, speed: 1000, normalModel: room.players.get(0).normalModel }],
    },
  );

  // Verify authoritative clients NEVER mutate holodeckTiles locally on jump or recoil landing.
  clientSim1.lastLandedGroup = 4;
  defenderCombat.stepPlayer({ left: false, right: false, up: false, down: false, attack: false, jump: false, run: false, guard: false }, 1 / 30);
  assert.equal(clientWorld1.holodeckTiles.find(t => t.instanceIndex === 7).resource, 1, 'client jump landing must not break tile ahead of server');
  assert.equal(defenderCombat.triggerHolodeckTileLanding(17), null, 'client recoil landing must not break tile ahead of server');
  assert.equal(clientWorld1.holodeckTiles.find(t => t.instanceIndex === 7).resource, 1);

  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  p0.sim.x = tileCenter[0] - 20; p0.sim.y = 0; p0.sim.z = tileCenter[2]; p0.sim.facing = -Math.PI / 2;
  p1.sim.x = tileCenter[0]; p1.sim.y = 0; p1.sim.z = tileCenter[2];
  p0.sim.setGroup(10); // combo knockback strike

  room.applySlotStrikePlayer(p0, p1, null);
  assert.ok(p1.playerReaction && [17, 18, 19, 26, 41].includes(p1.playerReaction.group), 'Bob must enter knockback recoil');

  // Step server until Bob lands from recoil (breaking tile #7 from 4 -> 5), then falls through animGroup 1 and Alice wins (no respawn in rule 0).
  let sawStage5RecoilLand = false;
  let sawFloorGoneOnBothScreens = false;
  let winEvent = null;
  for (let i = 1; i <= 400; i++) {
    room.enqueueInputBatch(0, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: {}, actionHint: 0 }] });
    room.enqueueInputBatch(1, { ackSnapshotTick: 0, renderTick: 0, latestInputTick: i, commands: [{ tick: i, controls: {}, actionHint: 0 }] });
    room.stepTick();
    if (serverTile.resource === 5) sawStage5RecoilLand = true;
    const snap0 = snapshots.get(0).at(-1);
    const snap1 = snapshots.get(1).at(-1);
    if (snap0 && snap1) {
      attackerCombat.applyAuthoritativeSnapshot(snap0);
      defenderCombat.applyAuthoritativeSnapshot(snap1);
      const t0 = clientWorld0.holodeckTiles.find(t => t.instanceIndex === 7);
      const t1 = clientWorld1.holodeckTiles.find(t => t.instanceIndex === 7);
      assert.equal(t0.resource, t1.resource, 'attacker and victim must see identical Holodeck tile stage');
      assert.equal(t0.animGroup, t1.animGroup, 'attacker and victim must see identical Holodeck tile animGroup');
      if (t0.resource === 5 && t0.animGroup === 1 && clientWorld0.ground(tileCenter[0], tileCenter[2]) === -Infinity && clientWorld1.ground(tileCenter[0], tileCenter[2]) === -Infinity) {
        sawFloorGoneOnBothScreens = true;
      }
    }
    winEvent = allEvents.find(e => e.type === 'pvp-win');
    if (winEvent) break;
  }
  assert.equal(sawStage5RecoilLand, true, 'server must advance Holodeck tile to stage 5 when knocked-back player lands');
  assert.equal(sawFloorGoneOnBothScreens, true, 'both attacker and victim worlds must lose tile #7 floor together once shattered');
  assert.ok(winEvent && (winEvent.winner === 1 || winEvent.winner === 2), 'Holodeck match must settle via pvp-win once shattered tile #7 causes void elimination');
  assert.ok(p0.voidDefeat || p1.voidDefeat, 'player who fell through broken Holodeck tile must void-die');
  assert.equal(allEvents.some(e => e.type === 'pvp-respawn'), false, 'Individual PvP (rule 0) must not respawn after void fall');

  // Verify matchPlayerStart refuses to spawn on a shattering (stage 5) Holodeck tile
  const respawnWorld = createHeadlessWorld(room.bundle);
  for (const idx of [7, 5, 1, 8, 2, 9]) respawnWorld.setHolodeckTileState(idx, 5, 0, 10, { force: true });
  for (let slot = 0; slot < 8; slot++) {
    const st = matchPlayerStart(room.bundle.sectorData, { rule: 0, slot, seed: 3, world: respawnWorld });
    const tile = respawnWorld.findHolodeckTile(st.position[0], 0, st.position[2], 26);
    assert.ok(!tile || tile.resource < 5, `slot ${slot} must never spawn on shattering stage-5 tile`);
    assert.ok(Number.isFinite(respawnWorld.ground(st.position[0], st.position[2])), `slot ${slot} must spawn on solid floor`);
  }

  // Verify applyAuthoritativeWorldState ignores stale older serverTick snapshots
  const staleWorld = createHeadlessWorld(room.bundle);
  const staleSim = new SectorSimulation(staleWorld, { spawn: tileCenter, speed: 1000, motion: room.players.get(0).normalModel.motion });
  const staleCombat = new SectorCombat(
    room.bundle.sectorData, staleWorld, staleSim, room.players.get(0).character, room.players.get(0).normalModel, room.bundle.monsterModels,
    { authorityMode: 'client', rule: 0, localPlayerSlot: 0, hostSlot: 0 },
  );
  staleCombat.applyAuthoritativeWorldState({ serverTick: 50, holodeckTiles: [{ instanceIndex: 7, resource: 5, animGroup: 1, animFrame: 5 }] });
  staleCombat.applyAuthoritativeSnapshot({ serverTick: 42, holodeckTiles: [{ instanceIndex: 7, resource: 5, animGroup: 0, animFrame: 28 }] });
  const syncedTile = staleWorld.holodeckTiles.find(t => t.instanceIndex === 7);
  assert.equal(syncedTile.animGroup, 1, '70ms-older interpolated sample must not roll Holodeck tile back from broken animGroup 1 to solid animGroup 0');

  // Verify authoritative client does not trigger local voidDefeat ahead of server
  staleSim.y = -2000;
  staleCombat.stepPlayer({}, 1 / 60);
  assert.equal(staleCombat.voidDefeat, false, 'authoritative client must wait for server voidDefeat instead of mutating locally');

  room.stop();
});

test('channel departures disconnect the removed match slot on every surviving client', () => {
  for (const commandId of [0x272e, 0x2f21, 0x2f2e]) {
    const manager = new MatchAuthorityManager();
    const remaining = [{ slot: 0 }, { slot: 2 }];
    const peers = remaining.map(({ slot }) => ({
      game: { room: { number: 101, ownSlot: slot, players: remaining }, sector: { run: 77 } },
    }));
    manager.setRelay({ peers });
    const room = {
      run: 77,
      players: new Map([0, 1, 2].map(slot => [slot, { slot, disconnected: false }])),
      handlePeerDisconnect(slot) { this.players.get(slot).disconnected = true; },
      stop() { this.ended = true; },
    };
    manager.rooms.set(101, room);

    const stale = { room: { number: 101, players: [{ slot: 0 }] }, sector: { run: 76 } };
    manager.onGameFrame(stale, commandId);
    assert.equal(room.players.get(2).disconnected, false, 'previous runs cannot remove a player');

    for (const { game } of peers) manager.onGameFrame(game, commandId);
    assert.deepEqual([...room.players.values()].map(p => p.disconnected), [false, true, false]);
    assert.equal(manager.getRoom(101), room);
    manager.close();
  }
});

function createReconnectHarness() {
  const players = [{ slot: 0 }, { slot: 1 }];
  const games = players.map(({ slot }) => Object.assign(new EventEmitter(), {
    connected: true,
    room: { number: 101, ownSlot: slot, players },
    sector: { run: 77, phase: 'playing' },
  }));
  const sessions = {
    require: token => ({ game: games[Number(token)] }),
    state: token => ({ room: games[Number(token)].room }),
  };
  const manager = new MatchAuthorityManager({ sessions });
  const relay = new RoomMatchRelay(sessions, { matchAuthority: manager });
  manager.setRelay(relay);
  const room = {
    run: 77,
    players: new Map(players.map(({ slot }) => [slot, { disconnected: false }])),
    reconnected: [],
    cleared: [],
    handlePeerReconnect(slot) {
      this.reconnected.push(slot);
      this.players.get(slot).disconnected = false;
      manager.sendFastToSlot(101, room.run, slot, Uint8Array.of(1));
    },
    clearPeerInputs(slot) { this.cleared.push(slot); },
    handlePeerDisconnect(slot) { this.players.get(slot).disconnected = true; },
    stop() { this.ended = true; },
  };
  manager.rooms.set(101, room);

  const upgrade = (slot = 0) => {
    const socket = Object.assign(new EventEmitter(), {
      writable: true,
      writes: [],
      write(bytes) { this.writes.push(bytes); },
      destroy() {
        this.destroyed = true;
        this.emit('close');
      },
    });
    relay.acceptUpgrade({
      url: `/api/client/match-ws?token=${slot}`,
      headers: { host: 'localhost', 'sec-websocket-key': 'test-key' },
    }, socket);
    return socket;
  };
  return { games, manager, relay, room, upgrade };
}

test('replacing the only match WebSocket keeps the authoritative room alive', () => {
  const { games, manager, relay, room, upgrade } = createReconnectHarness();
  const original = upgrade();
  const replacement = upgrade();
  assert.equal(original.destroyed, true);
  assert.equal(replacement.destroyed, undefined);
  assert.deepEqual(room.reconnected, [0, 0]);
  assert.equal(manager.getRoom(101), room);
  assert.equal(relay.peers.size, 1);
  assert.equal(games[0].listenerCount('frame'), 1);
  relay.close();
  manager.close();
});

test('a WebSocket outage keeps the last room and sends a reconnect snapshot after welcome', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { manager, relay, room, upgrade } = createReconnectHarness();
  const original = upgrade();
  original.destroy();
  assert.equal(relay.peers.size, 0);
  assert.equal(manager.getRoom(101), room);
  assert.deepEqual(room.cleared, [0]);
  assert.equal(room.players.get(0).disconnected, false);

  t.mock.timers.tick(1000);
  const replacement = upgrade();
  assert.deepEqual(replacement.writes.slice(1).map(bytes => bytes[0]), [0x81, 0x82]);
  assert.deepEqual(room.reconnected, [0, 0]);
  t.mock.timers.tick(5000);
  assert.equal(manager.getRoom(101), room);
  assert.equal(room.players.get(0).disconnected, false);
  relay.close();
  manager.close();
});

test('a transport outage expires per slot, keeps active runs simulating, and releases once channels end', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { games, manager, room, upgrade } = createReconnectHarness();
  const host = upgrade(0);
  const guest = upgrade(1);
  host.destroy();
  t.mock.timers.tick(1000);
  guest.destroy();
  t.mock.timers.tick(4000);
  assert.equal(room.players.get(0).disconnected, true);
  assert.equal(room.players.get(1).disconnected, false);
  assert.equal(manager.getRoom(101), room);

  t.mock.timers.tick(1000);
  assert.equal(room.players.get(1).disconnected, true);
  // Active Sector channels keep the simulation running so abandoned bots still take hits or time out.
  assert.equal(room.ended, undefined);
  assert.equal(manager.getRoom(101), room);

  Object.assign(games[0], { connected: false, room: null, sector: null });
  games[0].emit('closed');
  assert.equal(manager.getRoom(101), room);

  Object.assign(games[1], { connected: false, room: null, sector: null });
  games[1].emit('closed');
  assert.equal(room.ended, true);
  assert.equal(manager.getRoom(101), null);
  manager.close();
});

test('a closed channel session disconnects its cached seat immediately', () => {
  const { games, manager, relay, room, upgrade } = createReconnectHarness();
  upgrade(0);
  upgrade(1);
  Object.assign(games[0], { connected: false, room: null, sector: null });
  games[0].emit('closed');
  assert.equal(room.players.get(0).disconnected, true);
  assert.equal(room.players.get(1).disconnected, false);
  assert.equal(manager.getRoom(101), room);
  relay.close();
  manager.close();
});

test('closing the channel during a WebSocket outage ends the grace period immediately', () => {
  const { games, manager, room, upgrade } = createReconnectHarness();
  upgrade().destroy();
  assert.equal(games[0].listenerCount('closed'), 1);
  Object.assign(games[0], { connected: false, room: null, sector: null });
  games[0].emit('closed');
  assert.equal(room.players.get(0).disconnected, true);
  assert.equal(manager.getRoom(101), null);
  assert.equal(games[0].listenerCount('closed'), 0);
  manager.close();
});

test('solo Sector runs on ServerMatchRoom and preserves position, HP, and void fall across fast and slow refreshes', async () => {
  const { conn: soloConn } = createFakeConn(0, 'SoloRunner', { rule: 2, map: 0, run: 901 });
  const soloGame = Object.assign(new EventEmitter(), soloConn, {
    room: { number: 101, ownSlot: 0, rule: 2, map: 0, players: [{ slot: 0, name: 'SoloRunner', type: 1, level: 20, host: true, ready: true, position: 0x70, equipment: Array(19).fill(0) }] },
    sector: { run: 901, rule: 2, map: 0, seed: 42, phase: 'playing', playStartedAt: Date.now() - 1000, drops: [] },
  });
  const sessions = {
    sessions: new Map([['solo-token', { username: 'solo', game: soloGame, debugCheats: { infiniteHp: false, oneHitKill: false } }]]),
  };
  const manager = new MatchAuthorityManager({ sessions });
  const snapshots = [];
  manager.sendFastToSlot = (roomNumber, run, slot, bytes) => {
    if (roomNumber === 101 && run === 901 && slot === 0) snapshots.push(bytes);
  };

  // 0x2f24 starts ServerMatchRoom even with players.length === 1
  const room = await manager.ensureMatchRoomForGame(soloGame);
  assert.ok(room);
  clearInterval(room.loopTimer);
  room.loopTimer = null; // Drive deterministically via stepTick

  const runtime = room.players.get(0);
  const spawnX = runtime.sim.x;
  const spawnZ = runtime.sim.z;
  for (let i = 1; i <= 20; i++) {
    const moveBatch = decodeInputBatch(encodeInputBatch({ latestInputTick: i, commands: [{ controls: { up: true } }] }));
    room.enqueueInputBatch(0, moveBatch);
    room.stepTick(Date.now() + 2000 + i * 17);
  }
  const movedX = runtime.sim.x;
  const movedZ = runtime.sim.z;
  assert.ok(Math.hypot(movedX - spawnX, movedZ - spawnZ) > 5, 'solo bot moved away from spawn');

  // Simulate enemy damage + falling below void threshold during browser refresh
  runtime.hp = 420;
  runtime.sim.y = -1100;
  runtime.sim.grounded = false;
  room.clearPeerInputs(0);
  room.handlePeerDisconnect(0); // Simulates >5s disconnect with cleared inputs while room stays alive
  for (let i = 0; i < 10; i++) room.stepTick(Date.now() + 3000 + i * 17);

  // Reconnect sends full snapshot with preserved position / HP / voidDefeat (never spawn!)
  snapshots.length = 0;
  room.handlePeerReconnect(0);
  assert.equal(snapshots.length, 1);
  const snap = decodeWorldSnapshot(snapshots[0], () => null);
  assert.equal(snap.local.hp, 0);
  assert.equal(snap.local.dead, true);
  assert.equal(snap.local.voidDefeat, true);
  assert.ok(Math.hypot(snap.local.x - movedX, snap.local.z - movedZ) < 1, 'reconnect stays at moved coords');
  assert.ok(Math.hypot(snap.local.x - spawnX, snap.local.z - spawnZ) > 5, 'reconnect did not reset to spawn');

  // Own-slot leave (0x272e) immediately tears down solo ServerMatchRoom
  soloGame.lastRoomLeave = { number: 101, slot: 0, run: 901 };
  soloGame.room = null;
  soloGame.sector = null;
  soloGame.emit('frame', { commandId: 0x272e, payload: Buffer.alloc(12) });
  assert.equal(manager.getRoom(101), null);
  assert.equal(room.ended, true);
  manager.close();
});

test('abandoned solo Sector stops automatically when ChannelServer delivers 0x272d Time Over with 0 WebSockets', async () => {
  const { conn: soloConn } = createFakeConn(0, 'SoloTimeout', { rule: 2, map: 0, run: 902 });
  const soloGame = Object.assign(new EventEmitter(), soloConn, {
    room: { number: 102, ownSlot: 0, rule: 2, map: 0, players: [{ slot: 0, name: 'SoloTimeout', type: 1, level: 20, host: true, ready: true, position: 0x70, equipment: Array(19).fill(0) }] },
    sector: { run: 902, rule: 2, map: 0, seed: 7, phase: 'playing', playStartedAt: Date.now() - 1000, drops: [] },
  });
  const sessions = {
    sessions: new Map([['timeout-token', { username: 'timeout', game: soloGame }]]),
  };
  const manager = new MatchAuthorityManager({ sessions });
  const room = await manager.ensureMatchRoomForGame(soloGame);
  assert.ok(room);
  clearInterval(room.loopTimer);
  room.loopTimer = null;

  soloGame.sector.outcome = 'timeout';
  soloGame.sector.phase = 'ended';
  soloGame.emit('frame', { commandId: 0x272d, payload: Buffer.alloc(0) });
  assert.equal(room.timedOut, true);
  assert.equal(room.ended, true);
  assert.equal(manager.getRoom(102), null);
  manager.close();
});

test('ServerMatchRoom applies per-slot debugCheats (infiniteHp and oneHitKill) and live updates them', async () => {
  const { conn } = createFakeConn(0, 'Cheater', { rule: 2, map: 0, run: 903 });
  const sessions = {
    sessions: new Map([['gm-token', {
      username: 'gmuser',
      debugCheats: { infiniteHp: true, oneHitKill: true },
      game: { ...conn, room: { number: 103, ownSlot: 0 }, sector: { run: 903 } },
    }]]),
  };
  const manager = new MatchAuthorityManager({ sessions });
  const room = new ServerMatchRoom({
    roomNumber: 103,
    run: 903,
    rule: 2,
    mapWireId: 0,
    playStartedAt: Date.now() - 1000,
    slots: [{ slot: 0, name: 'Cheater', type: 1, level: 20, host: true, position: 0x70, equipment: Array(19).fill(0) }],
    hostSlot: 0,
    getGameConnection: () => conn,
    getSlotDebugCheats: () => ({ infiniteHp: true, oneHitKill: true }),
  });
  await room.init();
  manager.rooms.set(103, room);

  const r = room.players.get(0);
  const enemy = room.combat.enemies.find(e => e.active && e.hp > 0);
  assert.ok(enemy);

  // infiniteHp blocks enemy damage
  r.hp = 500;
  room.handleEnemyPlayerHit(room.getCombatPlayersList()[0], enemy);
  assert.equal(r.hp, r.maxHp);
  assert.equal(r.dead, false);

  // oneHitKill defeats full-HP enemy in a single strike
  enemy.hp = 99999;
  room.applySlotStrikeEnemy(r, enemy, { fieldGunHeading: 0, fieldGunDamage: 10 });
  assert.equal(enemy.hp, 0);

  // Live toggle off via setSessionDebugCheats
  manager.setSessionDebugCheats(sessions.sessions.get('gm-token'), { infiniteHp: false, oneHitKill: false });
  assert.deepEqual(r.debugCheats, { infiniteHp: false, oneHitKill: false });
  room.handleEnemyPlayerHit(room.getCombatPlayersList()[0], enemy);
  assert.ok(r.hp < r.maxHp, 'disabling infiniteHp restores damage');
  manager.close();
});

test('ServerMatchRoom enemy combo finisher knocks player back even when enemy impactType is 0', async () => {
  const { conn } = createFakeConn(0, 'Victim', { rule: 2, map: 0, run: 904 });
  const room = new ServerMatchRoom({
    roomNumber: 104,
    run: 904,
    rule: 2,
    mapWireId: 0,
    playStartedAt: Date.now() - 1000,
    slots: [{ slot: 0, name: 'Victim', type: 1, level: 20, host: true, position: 0x70, equipment: Array(19).fill(0) }],
    hostSlot: 0,
    getGameConnection: () => conn,
  });
  await room.init();
  const r = room.players.get(0);
  const enemy = room.combat.enemies.find(e => e.active && e.hp > 0);
  assert.ok(enemy);
  enemy.definition.combat.impactType = 0;
  enemy.facing = 0;
  r.character.evade = 0;

  // Light hits 7, 8, 9 produce standing flinch (15/16)
  for (const g of [7, 8, 9]) {
    enemy.group = g;
    r.playerReaction = null;
    assert.equal(room.handleEnemyPlayerHit(room.getCombatPlayersList()[0], enemy), 'hit');
    assert.ok([15, 16].includes(r.playerReaction?.group), `group ${g} should flinch`);
  }

  // Combo finisher (group 10) must trigger knockback recoil (17) and push the player back
  enemy.group = 10;
  enemy.comboStage = 3;
  enemy.engaged = true;
  r.playerReaction = null;
  const startX = r.sim.x;
  const startZ = r.sim.z;
  assert.equal(room.handleEnemyPlayerHit(room.getCombatPlayersList()[0], enemy), 'hit');
  assert.equal(r.playerReaction?.group, 17);
  assert.equal(enemy.comboStage, 0);
  assert.equal(enemy.engaged, false);
  for (let i = 0; i < 12; i++) room.stepTick(Date.now() + 2000 + i * 17);
  assert.ok(Math.hypot(r.sim.x - startX, r.sim.z - startZ) > 5, 'combo finisher must knock player back');

  // 6th consecutive light hit (group 7..9) also knocks back with recoil 17
  r.playerReaction = null;
  r.playerProtectionUntil = 0;
  for (let hit = 1; hit <= 6; hit++) {
    enemy.group = 7;
    r.playerReaction = null;
    room.handleEnemyPlayerHit(room.getCombatPlayersList()[0], enemy);
    if (hit < 6) assert.ok([15, 16].includes(r.playerReaction?.group));
    else assert.equal(r.playerReaction?.group, 17);
  }
  room.stop();
});

test('ServerMatchRoom Sector mercenaries follow host and guest owners across blocks without getting stuck', async () => {
  const slots = [
    { slot: 0, type: 1, name: 'HostMerc', host: true, equipment: Array.from({ length: 19 }, (_, i) => (i === 15 ? 4050801 : 0)) },
    { slot: 1, type: 1, name: 'GuestMerc', host: false, equipment: Array.from({ length: 19 }, (_, i) => (i === 15 ? 4052101 : 0)) },
  ];
  const conns = slots.map(({ slot, name }) => createFakeConn(slot, name, { rule: 2, run: 88 }));
  const room = new ServerMatchRoom({
    roomNumber: 102, run: 88, rule: 2, mapWireId: 0, matchSeed: 0, slots,
    getGameConnection: slot => conns[slot].conn,
  });
  await room.init();
  for (const { slot } of slots) {
    room.enqueueInputBatch(slot, decodeInputBatch(encodeInputBatch({
      latestInputTick: 1, commands: [{ tick: 1, controls: { mercD: true } }],
    })));
  }
  room.stepTick();
  const m0 = room.combat.enemies.find(e => e.id === 128);
  const m1 = room.combat.enemies.find(e => e.id === 129);
  assert.ok(m0?.active && m1?.active);
  for (let i = 0; i < 120 && (m0.flight || m1.flight); i++) room.stepTick();

  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  const startM0X = m0.x;
  const startM1X = m1.x;
  p0.sim.x += 300;
  p1.sim.x += 300;
  for (let i = 0; i < 90; i++) room.stepTick();

  assert.equal(Number.isNaN(m0.planTarget), false, 'host mercenary planTarget must never become NaN');
  assert.equal(Number.isNaN(m1.planTarget), false, 'guest mercenary planTarget must never become NaN');
  assert.ok(m0.x - startM0X > 150, `host mercenary should move toward owner (moved ${m0.x - startM0X})`);
  assert.ok(m1.x - startM1X > 150, `guest mercenary should move toward owner (moved ${m1.x - startM1X})`);

  // Crossing into block 1 updates active mercenary activationBlock so finalizeEnemyMapContact never traps them in block 0
  room.combat.enterBlock(1);
  assert.equal(m0.activationBlock, 1);
  assert.equal(m1.activationBlock, 1);
  room.stop();
});

test('ServerMatchRoom idling Sector mercenary wraps frameTime and does not freeze snapshots after 65.5s', async () => {
  const slots = [
    { slot: 0, type: 1, name: 'IdleMercOwner', host: true, equipment: Array.from({ length: 19 }, (_, i) => (i === 15 ? 4050801 : 0)) },
  ];
  const conns = slots.map(({ slot, name }) => createFakeConn(slot, name, { rule: 2, run: 89 }));
  const room = new ServerMatchRoom({
    roomNumber: 103, run: 89, rule: 2, mapWireId: 0, matchSeed: 0, slots,
    getGameConnection: slot => conns[slot].conn,
  });
  await room.init();
  // Deactivate hostile NPCs so the mercenary idles beside its stationary owner.
  for (const e of room.combat.enemies) {
    if (e.id < 128) e.active = false;
  }
  room.enqueueInputBatch(0, decodeInputBatch(encodeInputBatch({
    latestInputTick: 1, commands: [{ tick: 1, controls: { mercD: true } }],
  })));
  room.stepTick();
  const merc = room.combat.enemies.find(e => e.id === 128);
  assert.ok(merc?.active);
  for (let i = 0; i < 120 && merc.flight; i++) room.stepTick();
  assert.equal(merc.group, 0);
  const idleDur = room.combat.duration(merc);
  assert.ok(idleDur > 0 && idleDur < 10, `expected valid idle clip duration, got ${idleDur}`);

  // Simulate > 70 seconds of uninterrupted idling (past the 65.535s Uint16 ms snapshot cap).
  for (let i = 0; i < 4300; i++) {
    room.stepTick();
    assert.ok(merc.frameTime >= 0 && merc.frameTime < idleDur + 1e-6,
      `mercenary idle frameTime must stay wrapped in [0, ${idleDur}), got ${merc.frameTime} at tick ${i}`);
  }
  assert.equal(merc.group, 0);

  // Confirm consecutive delta snapshots after >70s still deliver advancing frameTime values.
  const player = room.players.get(0);
  const shared0 = room.buildSharedSnapshotFields();
  const full0 = decodeWorldSnapshot(encodeWorldSnapshot(room.buildPersonalSnapshot(player, shared0), null));
  const seenFrameTimes = new Set([full0.npcs.find(n => n.id === 128)?.frameTime]);
  let prevShared = shared0;
  let prevDecoded = full0;
  for (let s = 0; s < 10; s++) {
    room.stepTick();
    room.stepTick();
    const nextShared = room.buildSharedSnapshotFields();
    const bytes = encodeWorldSnapshot(room.buildPersonalSnapshot(player, nextShared), prevShared);
    const decoded = decodeWorldSnapshot(bytes, tick => (tick === prevDecoded.serverTick ? prevDecoded : null));
    const snapMerc = decoded.npcs.find(n => n.id === 128);
    assert.ok(snapMerc, 'mercenary present in delta snapshot');
    assert.ok(snapMerc.frameTime < 65, `mercenary snapshot frameTime must not saturate at 65.535s, got ${snapMerc.frameTime}`);
    seenFrameTimes.add(snapMerc.frameTime);
    prevShared = nextShared;
    prevDecoded = decoded;
  }
  assert.ok(seenFrameTimes.size >= 5, `mercenary idle animation must continue advancing across snapshots, saw ${[...seenFrameTimes]}`);
  room.stop();
});
