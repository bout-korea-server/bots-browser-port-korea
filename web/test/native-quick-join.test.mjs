import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NATIVE_QUICK_JOIN_WIRE,
  resolveQuickJoinRule,
  quickJoin,
  decodeQuickJoin,
  matchmakeRoom,
} from '../server/native-wire.mjs';
import { roomRejection } from '../server/room-state.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { createApp } from '../server.mjs';

test('native quick join constants match verified native bots.exe disassembly', () => {
  assert.equal(NATIVE_QUICK_JOIN_WIRE.COMMAND_NATIVE, 0x2b0e);
  assert.equal(NATIVE_QUICK_JOIN_WIRE.COMMAND_ALIAS, 0x2b43);
  assert.equal(NATIVE_QUICK_JOIN_WIRE.BYTE_SIZE, 13);
  assert.equal(NATIVE_QUICK_JOIN_WIRE.ERROR_NO_ROOMS, 150);
  assert.equal(NATIVE_QUICK_JOIN_WIRE.ERROR_STRING, 'There are no available rooms to enter.');
});

test('resolveQuickJoinRule resolves lobby tabs to verified game rules', () => {
  // Tab 0 (Battle): rand() % 2 -> 0 or 1
  assert.equal(resolveQuickJoinRule(0, () => 0.1), 0);
  assert.equal(resolveQuickJoinRule(0, () => 0.9), 1);
  // Tab 1 (Planet/Sector): rule 2
  assert.equal(resolveQuickJoinRule(1), 2);
  // Tab 2 (Base): rule 3
  assert.equal(resolveQuickJoinRule(2), 3);
  // Direct rules pass through
  assert.equal(resolveQuickJoinRule(3), 3);
  // Invalid mode throws TypeError
  assert.throws(() => resolveQuickJoinRule(4), TypeError);
  assert.throws(() => resolveQuickJoinRule(-1), TypeError);
});

test('quickJoin encodes verified 13-byte layout [clientNumber:u16, pad:6B, rule:u32, flag:u8]', () => {
  const buf = quickJoin(0x1234, 2);
  assert.equal(buf.length, 13);
  assert.equal(buf.readUInt16LE(0), 0x1234);
  assert.deepEqual([...buf.subarray(2, 8)], [0, 0, 0, 0, 0, 0]);
  assert.equal(buf.readUInt32LE(8), 2);
  assert.equal(buf[12], 0);

  // Field validation
  assert.throws(() => quickJoin(-1, 0), TypeError);
  assert.throws(() => quickJoin(65536, 0), TypeError);
  assert.throws(() => quickJoin('bad', 0), TypeError);
  assert.throws(() => quickJoin(1, 4), TypeError);
  assert.throws(() => quickJoin(1, -1), TypeError);

  // Single-argument polymorphic call defaults clientNumber to 0
  const singleArg = quickJoin(2);
  assert.equal(singleArg.readUInt16LE(0), 0);
  assert.equal(singleArg.readUInt32LE(8), 2);
});

test('decodeQuickJoin recovers clientNumber and rule from 13-byte, compact frames, and Uint8Array', () => {
  const nativeFrame = quickJoin(42, 3);
  const decodedNative = decodeQuickJoin(nativeFrame);
  assert.deepEqual(decodedNative, { clientNumber: 42, rule: 3, flag: 0 });

  // Uint8Array input support
  const u8Array = new Uint8Array(nativeFrame);
  assert.deepEqual(decodeQuickJoin(u8Array), { clientNumber: 42, rule: 3, flag: 0 });

  const compactFrame = Buffer.alloc(4);
  compactFrame.writeUInt16LE(99, 0);
  compactFrame.writeUInt16LE(1, 2);
  const decodedCompact = decodeQuickJoin(compactFrame);
  assert.deepEqual(decodedCompact, { clientNumber: 99, rule: 1, flag: 0 });

  assert.throws(() => decodeQuickJoin(Buffer.alloc(2)), TypeError);
  assert.throws(() => decodeQuickJoin('not a buffer'), TypeError);
});

test('matchmakeRoom selects the lowest numbered open room matching mode and capacity', () => {
  const rooms = [
    { number: 605, rule: 2, status: 1, locked: false, players: [{ slot: 0 }] },
    { number: 602, rule: 2, status: 1, locked: false, players: [{ slot: 0 }, null, null] }, // lowest valid sector with sparse array
    { number: 601, rule: 2, status: 3, locked: false, players: [{ slot: 0 }] }, // playing (status 3) -> skip
    { number: 603, rule: 2, status: 1, locked: true, players: [{ slot: 0 }] },  // locked -> skip
    { number: 604, rule: 2, status: 1, locked: false, players: Array.from({ length: 8 }, (_, i) => ({ slot: i })) }, // full -> skip
    { number: 10, rule: 0, status: 1, locked: false, players: [] }, // battle rule 0 -> skip
  ];

  const matched = matchmakeRoom(rooms, 2);
  assert.ok(matched);
  assert.equal(matched.number, 602);

  // String mode coercion
  const matchedStr = matchmakeRoom(rooms, '2');
  assert.ok(matchedStr);
  assert.equal(matchedStr.number, 602);

  // When no open room matches
  assert.equal(matchmakeRoom(rooms, 3), null);
  assert.equal(matchmakeRoom([], 2), null);
  assert.equal(matchmakeRoom(null, 2), null);
  assert.equal(matchmakeRoom(rooms, 'invalid'), null);
});

test('roomRejection correctly decodes failure code 150 (0x96) as native error string across types and lengths', () => {
  const rej150 = Buffer.from([0x00, 150]);
  const err = roomRejection(rej150);
  assert.ok(err);
  assert.equal(err.code, 'ROOM_REJECTED');
  assert.equal(err.message, 'There are no available rooms to enter.');

  // Hex 0x96 is 150
  const rej0x96 = Buffer.from([0x00, 0x96]);
  assert.equal(roomRejection(rej0x96).message, 'There are no available rooms to enter.');

  // Uint8Array input support
  const u8Rej = new Uint8Array([0x00, 150]);
  assert.equal(roomRejection(u8Rej).message, 'There are no available rooms to enter.');

  // Trailing payload bytes (e.g. 4-byte buffer)
  const rejWithTrailing = Buffer.from([0x00, 150, 0x00, 0x00]);
  assert.equal(roomRejection(rejWithTrailing).message, 'There are no available rooms to enter.');

  // Truncated or null throws ProtocolError
  assert.throws(() => roomRejection(null), { code: 'BAD_ROOM' });
  assert.throws(() => roomRejection(Buffer.from([0x00])), { code: 'BAD_ROOM' });

  // Successful snapshot reply (readUInt16LE(0) === 1) returns null
  const okSnapshot = Buffer.alloc(1715);
  okSnapshot.writeUInt16LE(1, 0);
  assert.equal(roomRejection(okSnapshot), null);
});

test('GameConnection quickJoin validates state and rejects when no room is available', async () => {
  const game = new GameConnection();
  // Disconnected throws
  await assert.rejects(game.quickJoin(1), { code: 'NOT_IN_LOBBY' });

  game.connected = true;
  game.ready = true;
  game.character = { name: 'Pilot1' };
  game.clientNumber = 1;
  game.lobbyMode = 2; // Base tab

  let lastSentCommand = null;
  // Intercept socket.write to simulate server rejection 150
  game.socket = {
    write: (data) => {
      lastSentCommand = data.readUInt16LE(0);
      // Simulate reply 0x2f28 with rejection code 150
      process.nextTick(() => {
        // Feed frame 0x2f28 [0x00, 150]
        const replyPayload = Buffer.from([0x00, 150]);
        game.emit('frame', {
          commandId: 0x2f28,
          wireCommand: '282F',
          payload: replyPayload,
        });
      });
    },
  };

  // Rejection with default command (0x2b0e)
  await assert.rejects(
    game.quickJoin(1),
    (err) => err.code === 'ROOM_REJECTED' && err.message === 'There are no available rooms to enter.'
  );
  assert.equal(lastSentCommand, 0x2b0e);

  // Calling without mode uses game.lobbyMode (2 -> Base rule 3) and custom command 0x2b43
  await assert.rejects(
    game.quickJoin(undefined, 0x2b43),
    (err) => err.code === 'ROOM_REJECTED' && err.message === 'There are no available rooms to enter.'
  );
  assert.equal(lastSentCommand, 0x2b43);

  // If already in a room, quickJoin rejects
  game.room = { number: 601 };
  await assert.rejects(game.quickJoin(1), { code: 'NOT_IN_LOBBY' });
});

test('ClientSessions roomOperation routes quickjoin and respects busy guard', async () => {
  const sessions = new ClientSessions();
  const game = new GameConnection();
  game.connected = true;
  game.ready = true;
  game.character = { name: 'Pilot1' };

  let quickJoinCalledWith = null;
  game.quickJoin = async (mode) => {
    quickJoinCalledWith = mode;
  };

  const session = {
    token: 'test-token',
    username: 'test',
    touched: Date.now(),
    channels: [{ slot: 0 }],
    channelSlot: 0,
    game,
  };
  sessions.sessions.set('test-token', session);

  const state = await sessions.roomOperation('test-token', 'quickjoin', { mode: 2 });
  assert.equal(quickJoinCalledWith, 2);
  assert.ok(state);

  // Busy guard test
  game.pendingRoomOperation = true;
  await assert.rejects(
    sessions.roomOperation('test-token', 'quickjoin', { mode: 2 }),
    { code: 'BUSY' }
  );
  game.pendingRoomOperation = false;
  sessions.close();
});

test('HTTP route /api/client/room-quickjoin handles request and returns rejection', async () => {
  const server = await createApp();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
    // Attempting quickjoin without session returns 401
    const resNoAuth = await fetch(`${origin}/api/client/room-quickjoin`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mode: 1 }),
    });
    assert.equal(resNoAuth.status, 401);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
