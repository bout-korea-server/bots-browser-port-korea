import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';

import { createOriginPolicy } from '../server/origin-policy.mjs';
import { WsFrameParser, RoomMatchRelay, encodeWsFrame } from '../server/ws-relay.mjs';
import { ServerMatchRoom } from '../server/match-room.mjs';
import { MatchAuthorityManager } from '../server/match-authority.mjs';
import { WebRtcGateway } from '../server/webrtc-gateway.mjs';
import { ClientSessions } from '../server/client-session.mjs';
import { createApp } from '../server.mjs';
import { encodeNetPing, decodeNetPong } from '../src/net-protocol.js';
import { NATIVE_P2P_OPCODE } from '../src/sector-net.js';

function rawWsFrame({ fin = true, opcode = 0x2, masked = false, payload = Buffer.alloc(0) }) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
    header[1] = (masked ? 0x80 : 0x00) | len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
    header[1] = (masked ? 0x80 : 0x00) | 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = (fin ? 0x80 : 0x00) | (opcode & 0x0f);
    header[1] = (masked ? 0x80 : 0x00) | 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  if (!masked) return Buffer.concat([header, data]);
  const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  const out = Buffer.from(data);
  for (let i = 0; i < out.length; i++) out[i] ^= mask[i & 3];
  return Buffer.concat([header, mask, out]);
}

// ----------------------------------------------------------------------------
// 1. origin-policy.mjs: X-Forwarded-For / X-Forwarded-Host / X-Forwarded-Proto
// ----------------------------------------------------------------------------
test('Batch C #1: origin-policy blocks X-Forwarded-For and X-Forwarded-Host spoofing', () => {
  const pub = createOriginPolicy({ publicPlay: true, trustProxy: true, adminToken: 'super-secret' });

  // Spoofed leftmost X-Forwarded-For behind local reverse proxy must NOT grant admin access
  assert.equal(pub.isAdminAllowed({
    headers: { 'x-forwarded-for': '127.0.0.1, 203.0.113.55' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
  // Spoofed rightmost or blank X-Forwarded-For / X-Real-IP / CF-Connecting-IP must NOT grant admin access
  assert.equal(pub.isAdminAllowed({
    headers: { 'x-forwarded-for': '203.0.113.55, 127.0.0.1' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
  assert.equal(pub.isAdminAllowed({
    headers: { 'x-forwarded-for': ' , ' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
  assert.equal(pub.isAdminAllowed({
    headers: { 'x-real-ip': '198.51.100.7' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
  assert.equal(pub.isAdminAllowed({
    headers: { 'cf-connecting-ip': '198.51.100.7' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
  // Genuine loopback proxy chain or valid admin token is allowed
  assert.equal(pub.isAdminAllowed({
    headers: { 'x-forwarded-for': '127.0.0.1, ::1' },
    socket: { remoteAddress: '127.0.0.1' },
  }), true);
  assert.equal(pub.isAdminAllowed({
    headers: { 'x-forwarded-for': '127.0.0.1, 203.0.113.55', 'x-bots-admin-token': 'super-secret' },
    socket: { remoteAddress: '127.0.0.1' },
  }), true);
  assert.equal(pub.isAdminAllowed({
    headers: { 'x-bots-admin-token': 'super-secre' },
    socket: { remoteAddress: '203.0.113.55' },
  }), false);

  // Direct remote client (non-loopback socket) cannot spoof X-Forwarded-Host or X-Forwarded-Proto
  assert.equal(pub.isOriginAllowed({
    headers: { host: 'play.example.com', 'x-forwarded-host': 'evil.example', origin: 'https://evil.example' },
    socket: { remoteAddress: '203.0.113.55' },
  }), false);
  assert.equal(pub.isHttps({
    headers: { 'x-forwarded-proto': 'https' },
    socket: { remoteAddress: '203.0.113.55', encrypted: false },
  }), false);

  // Multi-value X-Forwarded-Host / X-Forwarded-Proto from loopback proxy uses rightmost entry
  assert.equal(pub.isOriginAllowed({
    headers: { host: '127.0.0.1:4173', 'x-forwarded-host': 'evil.example, play.example.com', origin: 'https://evil.example' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
  assert.equal(pub.isOriginAllowed({
    headers: { host: '127.0.0.1:4173', 'x-forwarded-host': 'evil.example, play.example.com', origin: 'https://play.example.com' },
    socket: { remoteAddress: '127.0.0.1' },
  }), true);
  assert.equal(pub.isHttps({
    headers: { 'x-forwarded-proto': 'https, http' },
    socket: { remoteAddress: '127.0.0.1', encrypted: false },
  }), false);

  // Explicit allowedHosts must NOT admit unvalidated raw Host in expectedOrigins
  const restricted = createOriginPolicy({ publicPlay: true, trustProxy: true, allowedHosts: ['play.example.com'] });
  assert.equal(restricted.isOriginAllowed({
    headers: { host: 'evil.example', 'x-forwarded-host': 'play.example.com', origin: 'https://evil.example' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
  assert.equal(restricted.isOriginAllowed({
    headers: { host: 'evil.example', 'x-forwarded-host': 'play.example.com', origin: 'https://play.example.com' },
    socket: { remoteAddress: '127.0.0.1' },
  }), true);

  // Strict local-only mode rejects non-loopback Host even with spoofed X-Forwarded-Host: 127.0.0.1
  const localOnly = createOriginPolicy({ publicPlay: false, trustProxy: true });
  assert.equal(localOnly.isHostAllowed({
    headers: { host: 'evil.example', 'x-forwarded-host': '127.0.0.1:4173' },
    socket: { remoteAddress: '127.0.0.1' },
  }), false);
});

// ----------------------------------------------------------------------------
// 2. Gate legacy HTTP & P2P bypasses during authoritative matches
// ----------------------------------------------------------------------------
test('Batch C #2: HTTP sector mutations & legacy P2P/recovery packets are gated during authoritative matches', async () => {
  const calls = { kill: 0, pickup: 0, netSys: 0, deathCheck: 0, finish: 0, revival: 0, resultKills: null };
  const fakeGame = {
    connected: true,
    pendingRoomOperation: false,
    room: {
      number: 50,
      ownSlot: 0,
      players: [
        { slot: 0, host: true },
        { slot: 1, host: false },
      ],
    },
    sector: { run: 9, rule: 2, map: 1, phase: 'playing', playStartedAt: 0, recoveryEpoch: 0 },
    snapshot: () => ({ connected: true, room: fakeGame.room, sector: fakeGame.sector }),
    async reportSectorKill() { calls.kill++; },
    async pickupSectorDrop() { calls.pickup++; },
    async reportSectorNetSysState() { calls.netSys++; },
    async beginSectorDeath() { calls.deathCheck++; },
    async finishSector() { calls.finish++; },
    async useRevivalPack() { calls.revival++; },
    async requestSectorResult(_run, playerKills) { calls.resultKills = playerKills; },
  };

  const sessions = new ClientSessions();
  const authority = new MatchAuthorityManager({ sessions });
  sessions.matchAuthority = authority;
  const fakeAuthRoom = {
    roomNumber: 50,
    run: 9,
    rule: 2,
    ended: false,
    tick: 100,
    players: new Map([
      [0, { slot: 0, dead: false, kills: 3 }],
      [1, { slot: 1, dead: false, kills: 7 }],
    ]),
    stop() { this.ended = true; },
  };
  authority.rooms.set(50, fakeAuthRoom);

  const token = 'b'.repeat(64);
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

  try {
    for (const [op, payload] of [
      ['kill', { run: 9, id: 1, monster: 2, slot: 0 }],
      ['pickup', { run: 9, kind: 1, type: 2 }],
      ['net-sys-state', { run: 9, reason: 3 }],
      ['death-check', { run: 9 }],
      ['finish', { run: 9, outcome: 'clear', hitCredit: 9999, winnerTeam: 1 }],
    ]) {
      await assert.rejects(sessions.sectorOperation(token, op, payload), { code: 'AUTHORITATIVE_MATCH' });
    }
    assert.deepEqual(
      [calls.kill, calls.pickup, calls.netSys, calls.deathCheck, calls.finish],
      [0, 0, 0, 0, 0],
      'None of the legacy combat HTTP operations may reach GameConnection during an authoritative match',
    );

    // Living player cannot trigger revival HTTP endpoint during authoritative match
    await assert.rejects(sessions.sectorOperation(token, 'revival', { run: 9 }), { code: 'AUTHORITATIVE_MATCH' });
    assert.equal(calls.revival, 0);
    // Once actually dead in authoritative Sector room, revival is allowed
    fakeAuthRoom.players.get(0).dead = true;
    await sessions.sectorOperation(token, 'revival', { run: 9 });
    assert.equal(calls.revival, 1);

    // Result endpoint overrides forged client playerKills with ServerMatchRoom's authoritative kills
    await sessions.sectorOperation(token, 'result', { run: 9, playerKills: [999, 0, 0, 0, 0, 0, 0, 0] });
    assert.deepEqual(calls.resultKills, [3, 7, 0, 0, 0, 0, 0, 0]);

    // RoomMatchRelay drops legacy binary P2P, JSON 'match', and 'sector-recovery' during authoritative matches
    const peerAWrites = [];
    const peerBWrites = [];
    const relay = new RoomMatchRelay(sessions, { matchAuthority: authority });
    authority.setRelay(relay);
    const peerA = {
      game: fakeGame,
      socket: { destroyed: false, writable: true, write: buf => peerAWrites.push(buf) },
      rttMs: 0,
    };
    const peerB = {
      game: {
        room: { number: 50, ownSlot: 1, players: fakeGame.room.players },
        sector: { ...fakeGame.sector },
      },
      socket: { destroyed: false, writable: true, write: buf => peerBWrites.push(buf) },
      rttMs: 0,
    };
    relay.peers.add(peerA);
    relay.peers.add(peerB);

    // Legacy binary P2P packet (e.g. NPC_DIE) must NOT be relayed to peerB
    const legacyBin = Buffer.alloc(16);
    legacyBin.writeUInt16LE(NATIVE_P2P_OPCODE.NPC_DIE, 0);
    relay.routePeerFrame(peerA, { opcode: 0x2, payload: legacyBin });
    assert.equal(peerBWrites.length, 0);

    // Legacy JSON 'match' packet must NOT be relayed to peerB
    relay.routePeerFrame(peerA, {
      opcode: 0x1,
      payload: Buffer.from(JSON.stringify({ type: 'match', packet: legacyBin.toString('base64') })),
    });
    assert.equal(peerBWrites.length, 0);

    // Legacy 'sector-recovery' must NOT be relayed to peerB
    relay.routePeerFrame(peerA, {
      opcode: 0x1,
      payload: Buffer.from(JSON.stringify({ type: 'sector-recovery', run: 9, state: { epoch: 0, blockIndex: 0 } })),
    });
    assert.equal(peerBWrites.length, 0);

    // Modern net protocol PING still routes through MatchAuthorityManager and replies with PONG
    relay.routePeerFrame(peerA, { opcode: 0x2, payload: Buffer.from(encodeNetPing({ seq: 7, clientTimeMs: 500 })) });
    assert.equal(peerAWrites.length, 1);
    const parser = new WsFrameParser();
    const [pongFrame] = parser.push(peerAWrites[0]);
    const pong = decodeNetPong(pongFrame.payload);
    assert.equal(pong.seq, 7);
    assert.equal(pong.serverTick, 100);

    // HTTP layer maps AUTHORITATIVE_MATCH to 403 Forbidden
    const app = await createApp({ sessions, matchAuthority: authority });
    await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${app.address().port}`;
    try {
      const res = await fetch(`${origin}/api/client/sector-finish`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'x-bots-session': token },
        body: JSON.stringify({ run: 9, outcome: 'clear', hitCredit: 9999 }),
      });
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.code, 'AUTHORITATIVE_MATCH');
    } finally {
      await new Promise(resolve => app.close(resolve));
    }
  } finally {
    authority.close();
    sessions.close();
  }
});

// ----------------------------------------------------------------------------
// 3. WsFrameParser fragment caps & ServerMatchRoom input ingestion caps
// ----------------------------------------------------------------------------
test('Batch C #3a: WsFrameParser enforces fragment count, total message bytes, buffer cap, and RFC framing', () => {
  // Multi-fragment valid message succeeds within limits
  const okParser = new WsFrameParser({ maxFrameBytes: 64, maxMessageBytes: 128, maxFragments: 4, maxBufferBytes: 256 });
  const f1 = rawWsFrame({ fin: false, opcode: 0x1, masked: true, payload: Buffer.from('hello ') });
  const f2 = rawWsFrame({ fin: true, opcode: 0x0, masked: true, payload: Buffer.from('world') });
  assert.deepEqual(okParser.push(f1), []);
  const frames = okParser.push(f2);
  assert.equal(frames.length, 1);
  assert.equal(frames[0].opcode, 0x1);
  assert.equal(frames[0].payload.toString('utf8'), 'hello world');

  // Exceeding total message bytes across fragments throws
  const sizeParser = new WsFrameParser({ maxFrameBytes: 64, maxMessageBytes: 100, maxFragments: 16 });
  sizeParser.push(rawWsFrame({ fin: false, opcode: 0x2, payload: Buffer.alloc(60) }));
  assert.throws(
    () => sizeParser.push(rawWsFrame({ fin: true, opcode: 0x0, payload: Buffer.alloc(50) })),
    /WebSocket message too large/,
  );

  // Exceeding maxFragments (even with 0-byte continuation frames) throws
  const countParser = new WsFrameParser({ maxFragments: 3 });
  countParser.push(rawWsFrame({ fin: false, opcode: 0x2, payload: Buffer.alloc(0) }));
  countParser.push(rawWsFrame({ fin: false, opcode: 0x0, payload: Buffer.alloc(0) }));
  countParser.push(rawWsFrame({ fin: false, opcode: 0x0, payload: Buffer.alloc(0) }));
  assert.throws(
    () => countParser.push(rawWsFrame({ fin: true, opcode: 0x0, payload: Buffer.alloc(0) })),
    /Too many WebSocket fragments/,
  );

  // Orphan continuation frame throws
  const orphanParser = new WsFrameParser();
  assert.throws(
    () => orphanParser.push(rawWsFrame({ fin: true, opcode: 0x0, payload: Buffer.from('oops') })),
    /Unexpected WebSocket continuation frame/,
  );

  // Interleaved data frame inside fragmented message throws
  const interleaveParser = new WsFrameParser();
  interleaveParser.push(rawWsFrame({ fin: false, opcode: 0x1, payload: Buffer.from('a') }));
  assert.throws(
    () => interleaveParser.push(rawWsFrame({ fin: true, opcode: 0x2, payload: Buffer.from('b') })),
    /Unexpected WebSocket data frame/,
  );

  // Fragmented control frame or control frame > 125 bytes throws
  const ctrlParser = new WsFrameParser();
  assert.throws(
    () => ctrlParser.push(rawWsFrame({ fin: false, opcode: 0x9, payload: Buffer.from('ping') })),
    /Invalid WebSocket control frame/,
  );
  assert.throws(
    () => ctrlParser.push(rawWsFrame({ fin: true, opcode: 0x9, payload: Buffer.alloc(126) })),
    /Invalid WebSocket control frame/,
  );

  // Oversized incoming buffer rejected before concatenation
  const bufParser = new WsFrameParser({ maxBufferBytes: 128 });
  assert.throws(
    () => bufParser.push(Buffer.alloc(200)),
    /WebSocket buffer too large/,
  );
});

test('Batch C #3b: ServerMatchRoom caps input ingestion floods and prevents sustained 2x speed-hack', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 401,
    run: 1,
    rule: 0,
    mapWireId: 1,
    matchSeed: 1,
    playStartedAt: 0,
    slots: [{ slot: 0, position: 0, name: 'Flooder', type: 1, level: 10, hp: 500, equipment: Array(19).fill(0) }],
  });
  await room.init();
  try {
    const p0 = room.players.get(0);
    room.tick = 50;

    // Oversized single batch (> 6 commands) and forged future renderTick are clamped
    const bigBatch = Array.from({ length: 40 }, (_, i) => ({ tick: i + 1, controls: { right: true } }));
    room.enqueueInputBatch(0, { renderTick: 999999, ackSnapshotTick: 0, commands: bigBatch });
    assert.equal(p0.renderTick, 50, 'renderTick must be clamped to room.tick');
    assert.ok(p0.inputQueue.size <= 6, `single batch must cap commands to 6, got ${p0.inputQueue.size}`);

    // Per-tick batch flood beyond 8 batches is dropped, and queue size never exceeds 16
    room.clearPeerInputs(0);
    p0.lastInputTick = 10;
    for (let b = 0; b < 20; b++) {
      room.enqueueInputBatch(0, {
        commands: [
          { tick: 11 + b * 2, controls: { right: true } },
          { tick: 12 + b * 2, controls: { right: true } },
        ],
      });
    }
    assert.ok(p0.inputQueue.size <= 16, `inputQueue size must be capped at 16, got ${p0.inputQueue.size}`);

    // Future tick jump (> lastInputTick + 64) rejected once player has sent an input
    room.clearPeerInputs(0);
    p0.lastInputTick = 10;
    room.enqueueInputBatch(0, { commands: [{ tick: 10 + 200, controls: { right: true } }] });
    assert.equal(p0.inputQueue.size, 0, 'far-future tick must be ignored');

    // Sustained 2x speed-hack test: flood 2 new inputs every server tick for 60 ticks.
    // Brief jitter catch-up is bounded by MAX_INPUT_CREDIT (8); sustained rate must converge to 1/tick.
    room.clearPeerInputs(0);
    p0.lastInputTick = 0;
    let nextTick = 1;
    let executed = 0;
    for (let serverTick = 0; serverTick < 60; serverTick++) {
      const cmds = [];
      for (let k = 0; k < 6; k++) {
        cmds.push({ tick: nextTick + k, controls: { right: true } });
      }
      nextTick += 2;
      room.enqueueInputBatch(0, { commands: cmds });
      executed += room.drainSlotInputs(p0).length;
    }
    assert.ok(executed <= 68, `sustained 2x input flood must be bounded to ~1x + burst credit (<=68), executed ${executed}`);
    assert.ok(executed >= 60, `legitimate 60 ticks of input must still execute (>=60), executed ${executed}`);
  } finally {
    room.stop();
  }
});

// ----------------------------------------------------------------------------
// 6. MatchAuthorityManager & WebRtcGateway async lifecycle leak prevention
// ----------------------------------------------------------------------------
test('Batch C #6a: MatchAuthorityManager prevents orphan rooms on close, disconnect, or run supersession during init', async () => {
  const makeGame = (roomNumber, run, phase = 'playing') => {
    const emitter = new EventEmitter();
    return Object.assign(emitter, {
      connected: true,
      room: { number: roomNumber, ownSlot: 0, players: [{ slot: 0, position: 0, type: 1, host: true }] },
      sector: { run, rule: 0, map: 1, phase, seed: 1, playStartedAt: 0 },
    });
  };

  // Case 1: close() called while ensureMatchRoomForGame is awaiting init()
  const mgr1 = new MatchAuthorityManager();
  const g1 = makeGame(701, 1);
  const p1 = mgr1.ensureMatchRoomForGame(g1);
  assert.equal(mgr1.isPeerInAuthoritativeOrPendingMatch({ game: g1 }), true, 'pending create counts as active authoritative match for gating');
  mgr1.close();
  const r1 = await p1;
  assert.equal(r1, null);
  assert.equal(mgr1.rooms.size, 0);
  assert.equal(mgr1.pendingCreates.size, 0);
  assert.equal(g1.listenerCount('frame'), 0);
  assert.equal(g1.listenerCount('closed'), 0);

  // Case 2: player disconnects while ensureMatchRoomForGame is awaiting init()
  const mgr2 = new MatchAuthorityManager();
  const g2 = makeGame(702, 1);
  const p2 = mgr2.ensureMatchRoomForGame(g2);
  g2.connected = false;
  g2.room = null;
  const r2 = await p2;
  assert.equal(r2, null);
  assert.equal(mgr2.rooms.size, 0);
  assert.equal(mgr2.pendingCreates.size, 0);
  assert.equal(g2.listenerCount('frame'), 0);
  mgr2.close();

  // Case 3: newer run supersedes in-flight older run for same roomNumber
  const mgr3 = new MatchAuthorityManager();
  const g3Old = makeGame(703, 1);
  const g3New = makeGame(703, 2);
  const pOld = mgr3.ensureMatchRoomForGame(g3Old);
  const pNew = mgr3.ensureMatchRoomForGame(g3New);
  const [rOld, rNew] = await Promise.all([pOld, pNew]);
  assert.equal(rOld, null, 'superseded older run create must be discarded cleanly');
  assert.ok(rNew && rNew.run === 2 && !rNew.ended, 'newer run must become the active room');
  assert.equal(mgr3.getRoom(703), rNew);
  assert.equal(mgr3.pendingCreates.size, 0);
  mgr3.close();
  assert.equal(rNew.ended, true);
  assert.equal(g3New.listenerCount('frame'), 0);
});

test('Batch C #6b: WebRtcGateway prevents PeerConnection/DataChannel leaks across async ensureLibrary and timeouts', async () => {
  const createdPcs = [];
  let cleanupCalls = 0;

  class FakeDc {
    constructor(label) {
      this.label = label;
      this.closed = false;
      this.open = true;
    }
    getLabel() { return this.label; }
    isOpen() { return this.open && !this.closed; }
    onMessage() {}
    onClosed() {}
    close() { this.closed = true; this.open = false; }
  }

  class FakePc {
    constructor(id) {
      this.id = id;
      this.closed = false;
      this.handlers = {};
      createdPcs.push(this);
    }
    onLocalDescription(fn) { this.handlers.localDesc = fn; }
    onLocalCandidate(fn) { this.handlers.localCand = fn; }
    onDataChannel(fn) { this.handlers.dc = fn; }
    onStateChange(fn) { this.handlers.state = fn; }
    setRemoteDescription() {}
    close() { this.closed = true; }
  }

  const fakeLib = {
    PeerConnection: FakePc,
    cleanup() { cleanupCalls++; },
  };

  // Case 1: closePeer() called while ensureLibrary() is still pending -> zero leaked PCs
  let resolveLib1;
  const gw1 = new WebRtcGateway({ enabled: true, connectTimeoutMs: 5000 });
  gw1.ndcLoadPromise = new Promise(resolve => { resolveLib1 = resolve; });
  const peer1 = { socket: { destroyed: false } };
  const sig1 = gw1.handleSignal(peer1, { type: 'webrtc-offer', sdp: 'v=0\r\n' });
  gw1.closePeer(peer1);
  resolveLib1(fakeLib);
  assert.equal(await sig1, false);
  assert.equal(gw1.peers.size, 0);
  assert.equal(createdPcs.length, 0);
  gw1.close();

  // Case 2: concurrent duplicate offers while ensureLibrary() is pending -> only 1 PC created
  let resolveLib2;
  const gw2 = new WebRtcGateway({ enabled: true, connectTimeoutMs: 5000 });
  gw2.ndcLoadPromise = new Promise(resolve => { resolveLib2 = resolve; });
  const peer2 = { socket: { destroyed: false } };
  const sig2a = gw2.handleSignal(peer2, { type: 'webrtc-offer', sdp: 'v=0\r\noffer1' });
  const sig2b = gw2.handleSignal(peer2, { type: 'webrtc-offer', sdp: 'v=0\r\noffer2' });
  resolveLib2(fakeLib);
  assert.deepEqual(await Promise.all([sig2a, sig2b]), [false, true]);
  assert.equal(createdPcs.length, 1);
  assert.equal(gw2.peers.size, 1);

  // Unknown and duplicate DataChannels are closed instead of leaked
  const pc = createdPcs[0];
  const unknownDc = new FakeDc('evil-extra');
  pc.handlers.dc(unknownDc);
  assert.equal(unknownDc.closed, true);
  const fast1 = new FakeDc('fast');
  const fast2 = new FakeDc('fast');
  pc.handlers.dc(fast1);
  pc.handlers.dc(fast2);
  assert.equal(fast1.closed, true, 'replaced fast DataChannel must be closed');
  assert.equal(fast2.closed, false);
  gw2.close();
  assert.equal(pc.closed, true);
  assert.equal(fast2.closed, true);

  // Case 3: handshake timeout closes stalled PeerConnection
  const gw3 = new WebRtcGateway({ enabled: true, connectTimeoutMs: 30 });
  gw3.ndc = fakeLib;
  const peer3 = { socket: { destroyed: false } };
  assert.equal(await gw3.handleSignal(peer3, { type: 'webrtc-offer', sdp: 'v=0\r\n' }), true);
  assert.equal(gw3.peers.size, 1);
  const stalledPc = createdPcs.at(-1);
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(gw3.peers.size, 0, 'stalled PC must be evicted after connectTimeoutMs');
  assert.equal(stalledPc.closed, true);
  gw3.close();

  // Case 4: close() called while ensureLibrary() import is still in flight still cleans up lib
  const prevCleanups = cleanupCalls;
  const gw4 = new WebRtcGateway({ enabled: true });
  let resolveImport;
  gw4.ndcLoadPromise = new Promise(resolve => { resolveImport = resolve; }).then(lib => {
    if (gw4.closed) {
      if (!gw4.ndcCleanedUp) {
        gw4.ndcCleanedUp = true;
        lib.cleanup();
      }
      return null;
    }
    gw4.ndc = lib;
    return lib;
  });
  gw4.close();
  resolveImport(fakeLib);
  await gw4.ndcLoadPromise;
  assert.equal(cleanupCalls, prevCleanups + 1);
});
