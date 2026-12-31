import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { WebRtcGateway, parseIceServers, toNdcIceServers } from '../server/webrtc-gateway.mjs';
import { RoomMatchRelay, WsFrameParser, encodeWsFrame } from '../server/ws-relay.mjs';
import {
  AccountError,
  closeMariaDbPools,
  createPooledSqlRunner,
  formatRowsAsTsv,
} from '../server/account-admin.mjs';
import { createApp } from '../server.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';

test('parseIceServers and toNdcIceServers preserve TURN credentials and normalize formats', () => {
  const defaults = parseIceServers('');
  assert.equal(defaults.length, 2);
  assert.equal(defaults[0].urls, 'stun:stun.l.google.com:19302');

  const csv = parseIceServers('stun:a.example:3478, stun:b.example:3478');
  assert.deepEqual(csv, [
    { urls: 'stun:a.example:3478' },
    { urls: 'stun:b.example:3478' },
  ]);

  const jsonEnv = JSON.stringify([
    'stun:stun.example:3478',
    {
      urls: ['turn:turn.example:3478?transport=udp', 'turns:turn.example:5349?transport=tcp'],
      username: 'alice',
      credential: 'secret',
      credentialType: 'password',
    },
    {
      url: 'turn:legacy.example:3478',
      username: 'bob',
      password: 'pw2',
    },
  ]);
  const parsed = parseIceServers(jsonEnv);
  assert.equal(parsed.length, 3);
  assert.deepEqual(parsed[0], { urls: 'stun:stun.example:3478' });
  assert.deepEqual(parsed[1], {
    urls: ['turn:turn.example:3478?transport=udp', 'turns:turn.example:5349?transport=tcp'],
    username: 'alice',
    credential: 'secret',
    credentialType: 'password',
  });
  assert.deepEqual(parsed[2], {
    urls: 'turn:legacy.example:3478',
    username: 'bob',
    credential: 'pw2',
  });

  // getClientIceConfig keeps browser RTCIceServer objects intact
  const gw = new WebRtcGateway({ enabled: false, iceServers: jsonEnv });
  const cfg = gw.getClientIceConfig();
  assert.equal(cfg.iceServers[1].username, 'alice');
  assert.equal(cfg.iceServers[1].credential, 'secret');
  assert.deepEqual(cfg.iceServers[1].urls, [
    'turn:turn.example:3478?transport=udp',
    'turns:turn.example:5349?transport=tcp',
  ]);
  // Mutating returned copy must not mutate internal state
  cfg.iceServers[1].urls.push('turn:mutated');
  assert.equal(gw.getClientIceConfig().iceServers[1].urls.length, 2);
  gw.close();

  // toNdcIceServers formats credentials for libdatachannel without double-prefixing
  assert.deepEqual(toNdcIceServers([
    { urls: 'stun:stun.example:3478' },
    { urls: 'turn:turn.example:3478?transport=tcp', username: 'alice', credential: 'secret' },
    { urls: 'turn:already:cred@turn.example:3478', username: 'alice', credential: 'secret' },
  ]), [
    'stun:stun.example:3478',
    'turn:alice:secret@turn.example:3478?transport=tcp',
    'turn:already:cred@turn.example:3478',
  ]);

  // Explicit empty array stays empty
  assert.deepEqual(parseIceServers([]), []);
  assert.deepEqual(parseIceServers('[]'), []);
});

function makeFakeSocket() {
  const sock = new EventEmitter();
  sock.destroyed = false;
  sock.writable = true;
  sock.written = [];
  sock.write = (buf) => {
    sock.written.push(Buffer.isBuffer(buf) ? buf : Buffer.from(buf));
    return true;
  };
  sock.destroy = () => {
    sock.destroyed = true;
    sock.writable = false;
  };
  sock.setNoDelay = () => {};
  return sock;
}

function makeMaskedClientFrame(payload = Buffer.alloc(0), opcode = 0xA) {
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.from(payload);
  for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
  const header = Buffer.from([0x80 | (opcode & 0x0f), 0x80 | masked.length]);
  return Buffer.concat([header, mask, masked]);
}

function parseServerFrames(chunks) {
  const parser = new WsFrameParser();
  const out = [];
  for (const chunk of chunks) {
    // Skip HTTP 101 handshake prefix if present
    const idx = chunk.indexOf('\r\n\r\n');
    const data = idx >= 0 && chunk.subarray(0, 8).toString('ascii') === 'HTTP/1.1'
      ? chunk.subarray(idx + 4)
      : chunk;
    if (data.length) out.push(...parser.push(data));
  }
  return out;
}

test('RoomMatchRelay sends ping at half timeout, resets on pong/touch, and reaps stale peers', () => {
  let now = 1000;
  const game = new EventEmitter();
  game.connected = true;
  game.room = { number: 7, ownSlot: 0, players: [{ slot: 0, host: true }] };
  game.sector = null;
  game.snapshot = () => ({ room: game.room, sector: null });

  const token = 'a'.repeat(64);
  const sessions = {
    require: (t) => {
      if (t !== token) throw new Error('bad');
      return { token, game };
    },
    state: () => ({ room: game.room, sector: null }),
  };

  const relay = new RoomMatchRelay(sessions, {
    peerIdleTimeoutMs: 10_000,
    reapIntervalMs: 0,
    nowFn: () => now,
  });

  try {
    const sock = makeFakeSocket();
    const wsKey = Buffer.from('test-key-1234567').toString('base64');
    relay.acceptUpgrade({
      url: '/api/client/match-ws',
      headers: {
        host: '127.0.0.1:4173',
        origin: 'http://127.0.0.1:4173',
        'sec-websocket-key': wsKey,
        cookie: `bots_session=${token}`,
      },
    }, sock);

    assert.equal(relay.peers.size, 1);
    const [peer] = relay.peers;
    const expectedAccept = createHash('sha1').update(wsKey + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    assert.ok(sock.written[0].toString('ascii').includes(`Sec-WebSocket-Accept: ${expectedAccept}`));

    // Before half timeout: no ping, no reap
    now = 5_000;
    assert.equal(relay.reapStalePeers(), 0);
    const initialFrames = parseServerFrames(sock.written);
    assert.equal(initialFrames.filter(f => f.opcode === 0x9).length, 0);

    // At half timeout (idle 5s of 10s): sends WS ping (0x9)
    now = 6_000;
    sock.written.length = 0;
    assert.equal(relay.reapStalePeers(), 0);
    const pingFrames = parseServerFrames(sock.written);
    assert.equal(pingFrames.filter(f => f.opcode === 0x9).length, 1);

    // Receiving client Pong (0xA) refreshes activity timer
    now = 8_000;
    sock.emit('data', makeMaskedClientFrame(Buffer.alloc(0), 0xA));
    assert.equal(peer.lastActivityAt, 8_000);
    assert.equal(peer.pingSentAt, 0);

    // Even at t=15_000 (7s since pong < 10s), peer stays connected
    now = 15_000;
    assert.equal(relay.reapStalePeers(), 0);
    assert.equal(relay.peers.size, 1);

    // touchPeer (e.g., WebRTC traffic) also refreshes timer
    now = 17_000;
    relay.touchPeer(peer);
    assert.equal(peer.lastActivityAt, 17_000);

    // Exceeding idle timeout (17_000 + 10_001 = 27_001): sends close frame (0x8) and detaches
    now = 27_001;
    sock.written.length = 0;
    assert.equal(relay.reapStalePeers(), 1);
    assert.equal(relay.peers.size, 0);
    assert.equal(sock.destroyed, true);
    const closeFrames = parseServerFrames(sock.written);
    assert.equal(closeFrames.filter(f => f.opcode === 0x8).length, 1);
  } finally {
    relay.close();
  }
});

test('createApp configures explicit HTTP timeouts', async () => {
  const app = await createApp({
    originPolicy: createOriginPolicy({ publicPlay: false }),
    webrtcGateway: new WebRtcGateway({ enabled: false }),
  });
  try {
    assert.equal(app.requestTimeout, 60_000);
    assert.equal(app.headersTimeout, 15_000);
    assert.equal(app.keepAliveTimeout, 10_000);
  } finally {
    await new Promise(resolve => app.close(resolve));
  }
});

test('formatRowsAsTsv and createPooledSqlRunner reuse pools and wrap errors cleanly', async () => {
  assert.equal(formatRowsAsTsv([]), '');
  assert.equal(formatRowsAsTsv({ affectedRows: 1 }), '');
  assert.equal(
    formatRowsAsTsv([
      ['alice', 100, null, Buffer.from('hi', 'latin1')],
      ['bob', 0, undefined, 'ok'],
    ]),
    'alice\t100\t\\N\thi\nbob\t0\t\\N\tok\n',
  );

  const poolConfigs = [];
  const queries = [];
  let endCalls = 0;
  let shouldFail = false;

  const mockPool = {
    async query(opts) {
      queries.push(opts);
      if (shouldFail) {
        const err = new Error('raw err');
        err.sqlMessage = "Table 'bout_evolution.bout_missing' doesn't exist";
        throw err;
      }
      return [[['alice', 42]]];
    },
    async end() {
      endCalls++;
    },
  };

  const runner = createPooledSqlRunner({
    host: '127.0.0.1',
    port: 13306,
    user: 'root',
    password: 'pw',
    database: 'bout_evolution',
    connectionLimit: 4,
    mysql2Factory: async () => ({
      createPool(cfg) {
        poolConfigs.push(cfg);
        return mockPool;
      },
    }),
  });

  const r1 = await runner('SELECT username, coins FROM bout_users;');
  const r2 = await runner('SELECT username, coins FROM bout_users LIMIT 1;');
  assert.equal(r1, 'alice\t42\n');
  assert.equal(r2, 'alice\t42\n');
  assert.equal(poolConfigs.length, 1, 'should reuse single pool across queries');
  assert.equal(poolConfigs[0].charset, 'LATIN1_SWEDISH_CI');
  assert.equal(poolConfigs[0].dateStrings, true);
  assert.equal(poolConfigs[0].connectionLimit, 4);
  assert.equal(queries.length, 2);
  assert.equal(queries[0].rowsAsArray, true);

  shouldFail = true;
  await assert.rejects(
    () => runner('SELECT * FROM bout_missing;'),
    (err) => err instanceof AccountError
      && err.code === 'DB_UNAVAILABLE'
      && err.status === 502
      && /doesn't exist/i.test(err.message),
  );

  // closeMariaDbPools runs cleanly even if no global pools exist
  await closeMariaDbPools();
  assert.equal(endCalls, 0);
});
