import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GAME_HIT_INFO_COMMAND,
  gameHitInfo,
  sectorDie,
  ROLLBOOK_REQUEST_COMMAND,
  ROLLBOOK_REPLY_COMMAND,
  rollbookRequest,
  decodeRollbookReply,
} from '../server/native-wire.mjs';
import { GameConnection, ClientSessions } from '../server/client-session.mjs';

test('gameHitInfo encodes 6-byte 0x2b3d payload with u16 LE fields and clamping', () => {
  assert.equal(GAME_HIT_INFO_COMMAND, 0x2b3d);

  const zero = gameHitInfo(1);
  assert.equal(zero.length, 6);
  assert.equal(zero.toString('hex'), '010000000000');

  const populated = gameHitInfo(0x1234, 0x04d2, 0x0237);
  assert.equal(populated.length, 6);
  assert.equal(populated.readUInt16LE(0), 0x1234);
  assert.equal(populated.readUInt16LE(2), 1234);
  assert.equal(populated.readUInt16LE(4), 567);

  const clamped = gameHitInfo(7, -42.9, 99999.7);
  assert.equal(clamped.readUInt16LE(0), 7);
  assert.equal(clamped.readUInt16LE(2), 0);
  assert.equal(clamped.readUInt16LE(4), 0xffff);

  const truncated = gameHitInfo(3, 12.9, 34.8);
  assert.equal(truncated.readUInt16LE(2), 12);
  assert.equal(truncated.readUInt16LE(4), 34);

  assert.throws(() => gameHitInfo(-1), TypeError);
  assert.throws(() => gameHitInfo(0x10000), TypeError);
  assert.throws(() => gameHitInfo(1.5), TypeError);
});

test('sectorDie encodes exact 8-byte 0x2b3b while preserving 2-arg Sector defaults', () => {
  const legacy = sectorDie(0x1234, 0x5678);
  assert.equal(legacy.length, 8);
  assert.equal(legacy.toString('hex'), '34127856ffff0100');

  const combat = sectorDie(5, 420, 3, 0);
  assert.equal(combat.length, 8);
  assert.equal(combat.readUInt16LE(0), 5);
  assert.equal(combat.readUInt16LE(2), 420);
  assert.equal(combat.readUInt16LE(4), 3);
  assert.equal(combat.readUInt16LE(6), 0);

  const voidFall = sectorDie(5, 420, 0xffff, 1);
  assert.equal(voidFall.readUInt16LE(4), 0xffff);
  assert.equal(voidFall.readUInt16LE(6), 1);

  const clamped = sectorDie(2, 80000, -1, 0);
  assert.equal(clamped.readUInt16LE(2), 0xffff);
  assert.equal(clamped.readUInt16LE(4), 0xffff);
  assert.equal(clamped.readUInt16LE(6), 0);

  assert.throws(() => sectorDie(-1, 0), TypeError);
});

test('rollbookRequest and decodeRollbookReply implement the documented unshipped stub layout', () => {
  assert.equal(ROLLBOOK_REQUEST_COMMAND, 0x2b4e);
  assert.equal(ROLLBOOK_REPLY_COMMAND, 0x2f34);

  const req = rollbookRequest(0x0009, 'pilot_01');
  assert.equal(req.length, 25);
  assert.equal(req.readUInt16LE(0), 9);
  assert.equal(req.subarray(2, 11).toString('latin1'), 'Hpilot_01');
  assert.equal(req[11], 0);
  assert.equal(req.subarray(11).every((b) => b === 0), true);

  assert.throws(() => rollbookRequest(-1, 'pilot_01'), TypeError);
  assert.throws(() => rollbookRequest(1, 'bad account!'), TypeError);

  const replyBuf = Buffer.alloc(8);
  replyBuf.writeInt8(1, 0);
  replyBuf.writeUInt8(0x2a, 1);
  replyBuf.writeUInt32LE(0x11223344, 2);
  replyBuf.writeUInt16LE(0x5566, 6);
  assert.deepEqual(decodeRollbookReply(replyBuf), {
    status: 1,
    errorCode: 0x2a,
    field90: 0x11223344,
    field94: 0x5566,
  });

  const negStatus = new Uint8Array([0xff, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
  assert.deepEqual(decodeRollbookReply(negStatus), {
    status: -1,
    errorCode: 5,
    field90: 0,
    field94: 0,
  });

  assert.throws(() => decodeRollbookReply(Buffer.alloc(7)), TypeError);
  assert.throws(() => decodeRollbookReply('not-a-buffer'), TypeError);
});

function makeMatchConnection({ rule = 2, run = 777, ownSlot = 0, clientNumber = 1 } = {}) {
  const game = new GameConnection();
  const sent = [];
  Object.assign(game, {
    connected: true,
    clientNumber,
    character: { name: 'WebPilot', gigas: 0 },
    room: { number: rule === 3 ? 1201 : rule === 2 ? 601 : 1, map: 0, rule, ownSlot, players: [{ slot: ownSlot, host: true }] },
    sector: { number: rule === 3 ? 1201 : rule === 2 ? 601 : 1, map: 0, run, rule, phase: 'playing', playStartedAt: 0 },
  });
  game.send = (command, payload) => {
    sent.push({ command, payload: Buffer.from(payload) });
  };
  return { game, sent };
}

test('GameConnection.reportGameHitInfo validates state, clamps scores, sends 0x2b3d, and records lastHitInfo', () => {
  const { game, sent } = makeMatchConnection({ rule: 3, run: 42, clientNumber: 11 });

  assert.equal(game.reportGameHitInfo(999, 100, 50), false, 'wrong run rejected');
  assert.equal(sent.length, 0);

  assert.equal(game.reportGameHitInfo(42, 1234.9, 99999), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].command, 0x2b3d);
  assert.deepEqual(sent[0].payload, gameHitInfo(11, 1234, 0xffff));
  assert.deepEqual(game.sector.lastHitInfo, { primary: 1234, secondary: 0xffff });

  assert.equal(game.reportGameHitInfo(42, -5, -10), true);
  assert.deepEqual(game.sector.lastHitInfo, { primary: 0, secondary: 0 });

  game.connected = false;
  assert.equal(game.reportGameHitInfo(42, 50, 20), false, 'disconnected rejected');

  // Missing socket on default send() must fail softly and return false.
  const noSock = new GameConnection();
  Object.assign(noSock, { connected: true, clientNumber: 1, sector: { run: 55, phase: 'playing' } });
  assert.equal(noSock.reportGameHitInfo(55, 10, 20), false);
});

test('GameConnection.finishSector emits 0x2b3d before 0x2b54 and preserves prior reportGameHitInfo', async () => {
  const { game, sent } = makeMatchConnection({ rule: 3, run: 501, clientNumber: 4 });
  const requests = [];
  game.request = async (command, payload) => {
    requests.push({ command, payload: Buffer.from(payload) });
    return { payload: Buffer.from([1, 0]) };
  };

  await game.finishSector(501, 'clear', 820, 1, { secondaryHitScore: 340 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].command, 0x2b3d);
  assert.deepEqual(sent[0].payload, gameHitInfo(4, 820, 340));
  assert.equal(requests.length, 1);
  assert.equal(requests[0].command, 0x2b54);
  assert.equal(game.sector.phase, 'ended');

  // Pre-reported hit info is NOT duplicated or clobbered by a 4-arg finishSector call.
  const { game: g2, sent: sent2 } = makeMatchConnection({ rule: 3, run: 502, clientNumber: 6 });
  g2.request = async () => ({ payload: Buffer.from([1, 0]) });
  assert.equal(g2.reportGameHitInfo(502, 700, 450), true);
  await g2.finishSector(502, 'clear', 700, 2);
  assert.equal(sent2.length, 1, '4-arg finishSector must not overwrite prior secondaryHitScore with 0');
  assert.deepEqual(g2.sector.lastHitInfo, { primary: 700, secondary: 450 });
});

test('GameConnection.finishSector encodes killerSlot and deathReason on 0x2b3b and enforces 0xffff in Sector', async () => {
  // Battle (rule 0): combat death with killerSlot 3 and deathReason 0
  const { game: pvp, sent: pvpSent } = makeMatchConnection({ rule: 0, run: 601, clientNumber: 2 });
  let pvpDiePayload = null;
  pvp.request = async (command, payload) => {
    if (command === 0x2b3b) pvpDiePayload = Buffer.from(payload);
    return { payload: Buffer.from([0, 0]) };
  };
  await pvp.finishSector(601, 'die', 310, 0, { secondaryHitScore: 0, killerSlot: 3, deathReason: 0 });
  assert.equal(pvpSent.length, 1);
  assert.equal(pvpSent[0].command, 0x2b3d);
  assert.deepEqual(pvpSent[0].payload, gameHitInfo(2, 310, 0));
  assert.deepEqual(pvpDiePayload, sectorDie(2, 310, 3, 0));

  // Battle void fall: deathReason 1
  const { game: pvpVoid } = makeMatchConnection({ rule: 1, run: 602, clientNumber: 3 });
  let voidPayload = null;
  pvpVoid.request = async (command, payload) => {
    if (command === 0x2b3b) voidPayload = Buffer.from(payload);
    return { payload: Buffer.from([0, 0]) };
  };
  await pvpVoid.finishSector(602, 'die', 120, 0, { killerSlot: 0xffff, deathReason: 1 });
  assert.deepEqual(voidPayload, sectorDie(3, 120, 0xffff, 1));

  // Sector (rule 2): killerSlot is ALWAYS 0xffff even if options.killerSlot is supplied
  const { game: sec, sent: secSent } = makeMatchConnection({ rule: 2, run: 603, clientNumber: 8 });
  sec.sector.phase = 'dying';
  sec.sector.deadSlots = [0];
  sec.sector.deathReadyAt = 0;
  let secDiePayload = null;
  sec.request = async (command, payload) => {
    if (command === 0x2b3b) {
      secDiePayload = Buffer.from(payload);
      sec.sector.deathAcknowledged = true;
    }
    return { payload: Buffer.from([0, 0]) };
  };
  await sec.finishSector(603, 'die', 500, 0, { secondaryHitScore: 225, killerSlot: 2, deathReason: 0 });
  assert.equal(secSent.length, 1);
  assert.deepEqual(secSent[0].payload, gameHitInfo(8, 500, 225));
  assert.deepEqual(secDiePayload, sectorDie(8, 500, 0xffff, 0));
});

test('ClientSessions.sectorOperation forwards optional finish options without breaking legacy payloads', async () => {
  const sessions = new ClientSessions();
  try {
    const calls = [];
    const fakeGame = {
      connected: true,
      pendingRoomOperation: false,
      snapshot: () => ({ connected: true }),
      async finishSector(run, outcome, hitCredit, winnerTeam, options) {
        calls.push({ run, outcome, hitCredit, winnerTeam, options });
      },
    };
    const token = 'test-token';
    sessions.sessions.set(token, {
      token,
      username: 'pilot',
      isGm: false,
      debugCheats: { infiniteHp: false, oneHitKill: false },
      touched: Date.now(),
      channels: [],
      channelSlot: 0,
      game: fakeGame,
    });

    await sessions.sectorOperation(token, 'finish', {
      run: 10,
      outcome: 'die',
      hitCredit: 250,
      winnerTeam: 0,
      secondaryHitScore: 90,
      killerSlot: 4,
      deathReason: 0,
    });
    assert.deepEqual(calls[0], {
      run: 10,
      outcome: 'die',
      hitCredit: 250,
      winnerTeam: 0,
      options: { secondaryHitScore: 90, killerSlot: 4, deathReason: 0 },
    });

    await sessions.sectorOperation(token, 'finish', {
      run: 11,
      outcome: 'clear',
      hitCredit: 0,
      winnerTeam: 1,
    });
    assert.deepEqual(calls[1], {
      run: 11,
      outcome: 'clear',
      hitCredit: 0,
      winnerTeam: 1,
      options: {},
    });
  } finally {
    clearInterval(sessions.cleanup);
  }
});
