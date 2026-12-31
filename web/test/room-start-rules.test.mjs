import test from 'node:test';
import assert from 'node:assert/strict';
import { NATIVE_ROOM_ERROR_CODES, validateRoomStart, roomRejection } from '../server/room-state.mjs';
import { GameConnection } from '../server/client-session.mjs';

test('NATIVE_ROOM_ERROR_CODES exposes native match start error codes 0x6c..0x75', () => {
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x6c].id, 101);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x6d].id, 102);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x6e].id, 103);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x6f].id, 104);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x71].id, 106);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x75].id, 112);
  assert.equal(roomRejection(Buffer.from([0, 0x75])).message, NATIVE_ROOM_ERROR_CODES[0x75].message);
});

test('validateRoomStart enforces solo Sector vs native PvP Individual, Team, and Base conditions', () => {
  const hostRed = { slot: 0, host: true, ready: true, position: 0x70 };
  const hostBlue = { slot: 0, host: true, ready: true, position: 0x71 };
  const g1Red = { slot: 1, host: false, ready: true, position: 0x50 };
  const g1Blue = { slot: 1, host: false, ready: true, position: 0x51 };
  const g2Red = { slot: 2, host: false, ready: true, position: 0x50 };
  const g3Blue = { slot: 3, host: false, ready: true, position: 0x51 };
  const unreadyBlue = { slot: 1, host: false, ready: false, position: 0x51 };

  // Sector (rule 2): solo start is valid; unready guest is rejected (0x6c); non-host is rejected (0x6e)
  assert.deepEqual(validateRoomStart({ number: 1, rule: 2, ownSlot: 0, players: [hostRed] }), { ok: true });
  assert.equal(validateRoomStart({ number: 1, rule: 2, ownSlot: 1, players: [hostRed, g1Blue] }).code, 0x6e);
  assert.equal(validateRoomStart({ number: 1, rule: 2, ownSlot: 0, players: [hostRed, unreadyBlue] }).code, 0x6c);

  // Individual Battle (rule 0): 1 player rejected (0x71); 2+ ready players valid regardless of team bit
  assert.equal(validateRoomStart({ number: 2, rule: 0, ownSlot: 0, players: [hostRed] }).code, 0x71);
  assert.deepEqual(validateRoomStart({ number: 2, rule: 0, ownSlot: 0, players: [hostRed, g1Red] }), { ok: true });
  assert.deepEqual(validateRoomStart({ number: 2, rule: 0, ownSlot: 0, players: [hostRed, g1Blue, g2Red] }), { ok: true });

  // Team Battle (rule 1) and Base Battle (rule 3):
  for (const rule of [1, 3]) {
    assert.equal(validateRoomStart({ number: 3, rule, ownSlot: 0, players: [hostRed] }).code, 0x71, `rule ${rule} solo`);
    assert.equal(validateRoomStart({ number: 3, rule, ownSlot: 0, players: [hostRed, g1Red] }).code, 0x6f, `rule ${rule} same team (no opponents)`);
    assert.equal(validateRoomStart({ number: 3, rule, ownSlot: 0, players: [hostBlue, g1Blue] }).code, 0x6f, `rule ${rule} all blue (no opponents)`);
    assert.equal(validateRoomStart({ number: 3, rule, ownSlot: 0, players: [hostRed, g1Red, g3Blue] }).code, 0x75, `rule ${rule} 2v1 unequal`);
    assert.deepEqual(validateRoomStart({ number: 3, rule, ownSlot: 0, players: [hostRed, g1Blue] }), { ok: true }, `rule ${rule} 1v1 balanced`);
    assert.deepEqual(validateRoomStart({ number: 3, rule, ownSlot: 0, players: [hostRed, g2Red, g1Blue, g3Blue] }), { ok: true }, `rule ${rule} 2v2 balanced`);
  }
});

test('GameConnection startSector rejects invalid PvP starts before sending 0x2b0b', async () => {
  for (const [rule, players, expectedCode] of [
    [0, [{ slot: 0, host: true, ready: true, position: 0x70 }], 0x71],
    [1, [{ slot: 0, host: true, ready: true, position: 0x70 }], 0x71],
    [3, [{ slot: 0, host: true, ready: true, position: 0x70 }], 0x71],
    [1, [{ slot: 0, host: true, ready: true, position: 0x70 }, { slot: 1, host: false, ready: true, position: 0x50 }], 0x6f],
    [3, [
      { slot: 0, host: true, ready: true, position: 0x70 },
      { slot: 1, host: false, ready: true, position: 0x50 },
      { slot: 2, host: false, ready: true, position: 0x51 },
    ], 0x75],
  ]) {
    const conn = new GameConnection();
    let sent = false;
    conn.room = { number: 55, name: 'Test', rule, capacity: 8, map: 0, ownSlot: 0, players };
    conn.request = async () => { sent = true; return { commandId: 0x2ef3, payload: Buffer.alloc(14) }; };
    await assert.rejects(
      conn.startSector(),
      (err) => err.code === 'ROOM_REJECTED' && err.nativeCode === expectedCode
    );
    assert.equal(sent, false, `rule ${rule} invalid start must reject locally before 0x2b0b`);
  }

  // Balanced 1v1 Base Battle proceeds cleanly and decodes native server rejection payloads too
  const conn = new GameConnection();
  conn.room = {
    number: 56,
    name: 'Base',
    rule: 3,
    capacity: 8,
    map: 0,
    ownSlot: 0,
    players: [
      { slot: 0, host: true, ready: true, position: 0x70 },
      { slot: 1, host: false, ready: true, position: 0x51 },
    ],
  };
  conn.request = async () => ({ commandId: 0x2ef3, payload: Buffer.from([0, 0x75]) });
  await assert.rejects(
    conn.startSector(),
    (err) => err.code === 'ROOM_REJECTED' && err.message === NATIVE_ROOM_ERROR_CODES[0x75].message
  );
});
