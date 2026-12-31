import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INPUT_BITS,
  NET_MSG,
  NET_PROTOCOL_VERSION,
  decodeCombatEvents,
  decodeInputBatch,
  decodeModernNetPacket,
  decodeNetPing,
  decodeNetPong,
  decodeWorldSnapshot,
  encodeCombatEvents,
  encodeInputBatch,
  encodeNetPing,
  encodeNetPong,
  encodeWorldSnapshot,
  isModernNetFrame,
  packInputButtons,
  unpackInputButtons,
} from '../src/net-protocol.js';

test('net-protocol input batch pack/unpack and round-trip preserves redundancy', () => {
  const controls = { up: true, right: true, run: true, attack: true, attackPressed: true, guard: false };
  const mask = packInputButtons(controls);
  assert.ok((mask & INPUT_BITS.UP) !== 0);
  assert.ok((mask & INPUT_BITS.RIGHT) !== 0);
  assert.ok((mask & INPUT_BITS.RUN) !== 0);
  assert.ok((mask & INPUT_BITS.ATTACK_PRESSED) !== 0);
  assert.equal(unpackInputButtons(mask).guard, false);

  const bytes = encodeInputBatch({
    ackSnapshotTick: 42,
    renderTick: 38,
    clientTimeMs: 1234,
    latestInputTick: 100,
    commands: [
      { controls: { up: true }, actionHint: 0 },
      { controls: { up: true, run: true }, actionHint: 1 },
      { controls, actionHint: 2 },
    ],
  });
  assert.equal(bytes.byteLength, 17 + 3 * 3);
  assert.equal(isModernNetFrame(bytes), true);

  const decoded = decodeInputBatch(bytes);
  assert.equal(decoded.ackSnapshotTick, 42);
  assert.equal(decoded.renderTick, 38);
  assert.equal(decoded.latestInputTick, 100);
  assert.equal(decoded.commands.length, 3);
  assert.equal(decoded.commands[0].tick, 98);
  assert.equal(decoded.commands[1].tick, 99);
  assert.equal(decoded.commands[2].tick, 100);
  assert.equal(decoded.commands[2].controls.attackPressed, true);
  assert.equal(decoded.commands[2].actionHint, 2);
});

test('net-protocol full and delta world snapshots preserve entities accurately', () => {
  const snap1 = {
    rule: 1,
    phase: 'playing',
    localSlot: 0,
    serverTick: 100,
    ackInputTick: 99,
    blockIndex: 0,
    matchRemainingMs: 240000,
    local: {
      x: 125.5, y: 10.25, z: -40.75, facing: 1.25,
      vx: 3.5, vy: 0, vz: -1.5,
      group: 2, jumpGroup: 4, reactionGroup: 0, fieldGunAmmo: 5,
      frameTime: 0.25, jumpAge: 0, reactionFrameTime: 0,
      hp: 850, maxHp: 1000, transformGauge: 400, skillCooldownRemMs: 0,
      grounded: true, transformed: false,
    },
    players: [
      { slot: 0, x: 125.5, y: 10.25, z: -40.75, facing: 1.25, vx: 3.5, vy: 0, vz: -1.5, group: 2, actionSerial: 4, frameTime: 0.25, hp: 850, maxHp: 1000, deaths: 1, kills: 2 },
      { slot: 1, x: -50, y: 0, z: 220, facing: 3.14, vx: 0, vy: 0, vz: 0, group: 0, actionSerial: 1, frameTime: 0.1, hp: 1000, maxHp: 1000, deaths: 0, kills: 1 },
    ],
    npcs: [
      { id: 1, reborn: 0, group: 1, state: 'chase', x: 300, y: 0, z: 100, facing: 0.5, actionSerial: 2, frameTime: 0.3, hp: 400, maxHp: 500, active: true },
    ],
    projectiles: [],
    conveyor: { direction: 1, frame: 12.5, switchGroup: 0, switchFrame: 0 },
  };

  const fullBytes = encodeWorldSnapshot(snap1, null);
  const fullDec = decodeWorldSnapshot(fullBytes, () => null);
  assert.equal(fullDec.isDelta, false);
  assert.equal(fullDec.serverTick, 100);
  assert.equal(fullDec.players.length, 2);
  assert.ok(Math.abs(fullDec.players[1].x - (-50)) < 0.01);
  assert.equal(fullDec.npcs.length, 1);
  assert.equal(fullDec.npcs[0].hp, 400);

  // Delta with only player 0 moving
  const snap2 = {
    ...snap1,
    serverTick: 102,
    ackInputTick: 101,
    local: { ...snap1.local, x: 132.0 },
    players: [
      { ...snap1.players[0], x: 132.0 },
      snap1.players[1],
    ],
  };
  const deltaBytes = encodeWorldSnapshot(snap2, fullDec);
  assert.ok(deltaBytes.byteLength < fullBytes.byteLength);

  const deltaDec = decodeWorldSnapshot(deltaBytes, tick => (tick === 100 ? fullDec : null));
  assert.equal(deltaDec.isDelta, true);
  assert.equal(deltaDec.baselineTick, 100);
  assert.equal(deltaDec.players.length, 2);
  assert.ok(Math.abs(deltaDec.players[0].x - 132.0) < 0.01);
  assert.ok(Math.abs(deltaDec.players[1].x - (-50)) < 0.01);
  assert.equal(deltaDec.npcs[0].id, 1);
});

test('net-protocol combat events, ping/pong, and legacy opcode non-collision', () => {
  const events = [{ type: 'player-hit', targetSlot: 1, damage: 75 }, { type: 'pvp-kill', killerSlot: 0, victimSlot: 1 }];
  const evBytes = encodeCombatEvents(events, 555);
  assert.deepEqual(decodeCombatEvents(evBytes).events, events);

  const pingBytes = encodeNetPing({ seq: 9, clientTimeMs: 12345.5 });
  assert.equal(decodeNetPing(pingBytes).seq, 9);

  const pongBytes = encodeNetPong({ seq: 9, clientTimeMs: 12345.5, serverTick: 500, serverTimeMs: 999.25 });
  assert.equal(decodeNetPong(pongBytes).serverTick, 500);
  assert.equal(decodeModernNetPacket(pongBytes).type, 'net-pong');

  // Legacy 16-bit LE opcodes (e.g. 0x0bc3..0x0c84, high byte 0x0b/0x0c != NET_PROTOCOL_VERSION=3) never collide
  for (const opcode of [0x01f4, 0x0bb9, 0x0bc3, 0x0c12, 0x0c48, 0x0c84]) {
    const legacy = new Uint8Array(16);
    new DataView(legacy.buffer).setUint16(0, opcode, true);
    assert.equal(isModernNetFrame(legacy), false, `Opcode 0x${opcode.toString(16)} must not collide`);
  }
  assert.equal(NET_MSG.INPUT_BATCH, 0x01);
  assert.equal(NET_PROTOCOL_VERSION, 3);
});

test('net-protocol preserves Uint32 hp and maxHp above 65535 for scaled bosses, bases, and custom characters', () => {
  const full = {
    rule: 3,
    phase: 'playing',
    localSlot: 0,
    serverTick: 10,
    ackInputTick: 5,
    blockIndex: 0,
    matchRemainingMs: 400000,
    local: { x: 0, y: 0, z: 0, facing: 0, hp: 85000, maxHp: 120000 },
    players: [
      { slot: 0, x: 0, y: 0, z: 0, facing: 0, vx: 0, vy: 0, vz: 0, group: 0, actionSerial: 1, frameTime: 0, hp: 85000, maxHp: 120000, deaths: 0, kills: 0 },
      { slot: 1, x: 10, y: 0, z: 0, facing: 0, vx: 0, vy: 0, vz: 0, group: 0, actionSerial: 1, frameTime: 0, hp: 72000, maxHp: 90000, deaths: 0, kills: 0 },
    ],
    npcs: [
      { id: 0, reborn: 0, group: 0, state: 'idle', x: 100, y: 0, z: 0, facing: 0, actionSerial: 1, frameTime: 0, hp: 145000, maxHp: 160000, active: true, isBaseObjective: true },
    ],
  };
  const decFull = decodeWorldSnapshot(encodeWorldSnapshot(full, null));
  assert.equal(decFull.local.hp, 85000);
  assert.equal(decFull.local.maxHp, 120000);
  assert.equal(decFull.players[1].hp, 72000);
  assert.equal(decFull.players[1].maxHp, 90000);
  assert.equal(decFull.npcs[0].hp, 145000);
  assert.equal(decFull.npcs[0].maxHp, 160000);

  const next = {
    ...full,
    serverTick: 12,
    npcs: [{ ...full.npcs[0], hp: 140000 }],
  };
  const decDelta = decodeWorldSnapshot(encodeWorldSnapshot(next, decFull), tick => (tick === 10 ? decFull : null));
  assert.equal(decDelta.isDelta, true);
  assert.equal(decDelta.npcs[0].hp, 140000);
  assert.equal(decDelta.npcs[0].maxHp, 160000);
});
