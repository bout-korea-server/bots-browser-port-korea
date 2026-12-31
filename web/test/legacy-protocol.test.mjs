import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import dgram from 'node:dgram';
import {
  COMMANDS, FrameDecoder, encodeFrame, buildLoginRequest, parseLoginResponse,
  buildChannelListRequest, parseChannelListResponse, createLoopbackClient,
} from '../server/legacy-protocol.mjs';

// Original server constants are the fixture authority, independent of our encoder.
const loginSource = readFileSync(new URL('../../server/dev-login/src/LoginServer/LoginServer.java', import.meta.url), 'utf8');
function javaBytes(name) {
  const declaration = loginSource.match(new RegExp(`byte\\[\\] ${name} = \\{([^}]+)\\}`));
  assert.ok(declaration, `Missing Java fixture ${name}`);
  return Buffer.from([...declaration[1].matchAll(/0x([0-9A-Fa-f]{2})/g)].map(match => parseInt(match[1], 16)));
}
const loginReply = Buffer.concat([javaBytes('LOGINHEADER'), javaBytes('LOGIN_SUCCESSBYTE')]);

function channelFixture() {
  // Server/PROTOCOLO-OHKA.md: EE 2C 50 01 + 12*26-byte slots + 4*6-byte footer.
  const result = Buffer.alloc(340);
  Buffer.from('ee2c5001', 'hex').copy(result);
  for (let slot = 0; slot < 12; slot++) result.writeUInt16LE(0xffff, 4 + slot * 26);
  Buffer.from('0300017d416c706861205465737400', 'hex').copy(result, 4); // 3 players, levels 1..125, Alpha Test
  for (let offset = 316; offset < 340; offset += 6) Buffer.from('ffff00000000', 'hex').copy(result, offset);
  return result;
}

async function tcpFixture(t, handler) {
  const clients = new Set();
  const server = net.createServer(socket => {
    clients.add(socket); socket.on('error', () => {}); socket.on('close', () => clients.delete(socket));
    handler(socket);
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(async () => {
    for (const client of clients) client.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  return createLoopbackClient({ loginPort: server.address().port });
}

test('source login bytes parse correctly at every possible two-chunk split', () => {
  assert.equal(loginReply.length, 78);
  assert.equal(loginReply.subarray(0, 12).toString('hex'), 'ec2c4a00010000000001ff00');
  for (let split = 0; split <= loginReply.length; split++) {
    const decoder = new FrameDecoder();
    const frames = [...decoder.push(loginReply.subarray(0, split)), ...decoder.push(loginReply.subarray(split))];
    assert.equal(frames.length, 1); assert.equal(frames[0].commandId, 0x2cec);
    assert.equal(frames[0].wireCommand, 'EC2C'); assert.equal(parseLoginResponse(frames[0]).status, 'success');
    decoder.finish();
  }
});

test('bytewise fragments, zero-size frames, coalesced frames, ownership, and maximum legal payload', () => {
  const source = Buffer.concat([Buffer.from('00000000', 'hex'), loginReply, Buffer.from('01000100cc', 'hex')]);
  const decoder = new FrameDecoder(); const frames = [];
  for (const octet of source) frames.push(...decoder.push(Buffer.from([octet])));
  assert.deepEqual(frames.map(frame => [frame.commandId, frame.payload.length]), [[0, 0], [0x2cec, 74], [1, 1]]);
  const coalesced = new FrameDecoder().push(source);
  assert.deepEqual(coalesced.map(frame => frame.wireCommand), ['0000', 'EC2C', '0100']);
  source.fill(0); assert.equal(coalesced[2].payload[0], 0xcc);
  const largest = encodeFrame(0xabcd, Buffer.alloc(65535, 0xe1));
  assert.equal(new FrameDecoder().push(largest)[0].payload.length, 65535);
});

test('decoder fails closed for oversized, incomplete, or excessive frames', () => {
  const tooLarge = new FrameDecoder({ maxPayloadLength: 73 });
  assert.throws(() => tooLarge.push(loginReply.subarray(0, 4)), { code: 'FRAME_TOO_LARGE' });
  assert.throws(() => tooLarge.push(Buffer.alloc(0)), { code: 'DECODER_FAILED' });
  for (const length of [1, 3, 4, 10, 77]) {
    const decoder = new FrameDecoder(); decoder.push(loginReply.subarray(0, length));
    assert.throws(() => decoder.finish(), { code: 'TRUNCATED_FRAME' });
  }
  assert.throws(() => new FrameDecoder({ maxFramesPerPush: 1 }).push(Buffer.alloc(8)), { code: 'TOO_MANY_FRAMES' });
  assert.throws(() => encodeFrame(-1), { code: 'INVALID_INPUT' });
  assert.throws(() => encodeFrame(1, Buffer.alloc(65536)), { code: 'INVALID_INPUT' });
});

test('combined login request matches documented exact layout and legacy request matches known MD5', () => {
  const ohka = buildLoginRequest({ username: 'test', password: 'test', format: 'ohka' });
  assert.equal(ohka.length, 68); assert.equal(ohka.subarray(0, 10).toString('hex'), 'f82a4000487465737400');
  assert.equal(ohka.subarray(27, 32).toString('hex'), '7465737400');
  assert.equal(ohka.subarray(60).toString('hex'), 'f200000001006402');
  assert.ok(ohka.subarray(10, 27).every(value => value === 0));
  assert.ok(ohka.subarray(32, 60).every(value => value === 0));
  assert.equal(buildLoginRequest({ username: 'test', password: 'test', format: 'legacy-md5' }).toString('latin1'), 'Htest\x00098f6bcd4621d373cade4e832627b4f6\x00');
  for (const options of [
    { username: 'test', password: 'test' },
    { username: "a' OR '1'='1", password: 'test', format: 'ohka' },
    { username: 'a'.repeat(22), password: 'test', format: 'ohka' },
    { username: 'a', password: 'x\x00y', format: 'ohka' },
    { username: 'a', password: '🙂', format: 'legacy-md5' },
  ]) assert.throws(() => buildLoginRequest(options), { code: 'INVALID_INPUT' });
});

test('every supplied login status fixture decodes without treating errors as successful', () => {
  const fixtures = { LOGIN_SUCCESSBYTE: 'success', LOGIN_INCUSERBYTE: 'unknown-user', LOGIN_INCPASSBYTE: 'incorrect-password', LOGIN_BANUSERBYTE: 'banned', LOGIN_ALREADYLOGGEDIN: 'already-logged-in' };
  for (const [name, status] of Object.entries(fixtures)) {
    const result = parseLoginResponse({ commandId: COMMANDS.LOGIN_REPLY, payload: javaBytes(name) });
    assert.equal(result.status, status); assert.equal(result.ok, status === 'success');
  }
  assert.throws(() => parseLoginResponse({ commandId: 0, payload: Buffer.alloc(74) }), { code: 'UNEXPECTED_COMMAND' });
  assert.throws(() => parseLoginResponse({ commandId: COMMANDS.LOGIN_REPLY, payload: Buffer.alloc(3) }), { code: 'INVALID_LOGIN_REPLY' });
});

test('TCP login uses loopback, preserves bytes, skips empty ACK and reassembles a fragmented response', async t => {
  let received = Buffer.alloc(0);
  const client = await tcpFixture(t, socket => {
    socket.on('data', chunk => {
      received = Buffer.concat([received, chunk]);
      if (received.length < 68) return;
      assert.equal(received.toString('hex'), buildLoginRequest({ username: 'test', password: 'test', format: 'ohka' }).toString('hex'));
      socket.write(Buffer.concat([Buffer.alloc(4), loginReply.subarray(0, 3)]));
      setTimeout(() => { if (!socket.destroyed) socket.write(loginReply.subarray(3)); }, 10);
    });
  });
  const reply = await client.login({ username: 'test', password: 'test', format: 'ohka', timeoutMs: 1000 });
  assert.equal(reply.ok, true); assert.equal(reply.wireCommand, 'EC2C');
});

test('TCP legacy login sends the legacy request and returns authentication rejection', async t => {
  const client = await tcpFixture(t, socket => {
    socket.once('data', chunk => {
      assert.equal(chunk.toString('latin1'), 'Htest\x00098f6bcd4621d373cade4e832627b4f6\x00');
      socket.end(Buffer.concat([javaBytes('LOGINHEADER'), javaBytes('LOGIN_INCPASSBYTE')]));
    });
  });
  const reply = await client.login({ username: 'test', password: 'test', format: 'legacy-md5' });
  assert.equal(reply.ok, false); assert.equal(reply.status, 'incorrect-password');
});

test('TCP deadline, premature EOF, unknown command, and response limits reject and close sockets', async t => {
  const cases = [
    ['TIMEOUT', () => {}],
    ['TRUNCATED_FRAME', socket => socket.end(loginReply.subarray(0, 7))],
    ['MISSING_RESPONSE', socket => socket.end()],
    ['UNEXPECTED_COMMAND', socket => socket.end(Buffer.from('11110000', 'hex'))],
    ['FRAME_TOO_LARGE', socket => socket.write(Buffer.from('ec2c0110', 'hex'))],
    ['TOO_MANY_FRAMES', socket => socket.write(Buffer.alloc(65 * 4))],
  ];
  for (const [code, reply] of cases) await t.test(code, async child => {
    const client = await tcpFixture(child, socket => socket.once('data', () => reply(socket)));
    await assert.rejects(client.login({ username: 'test', password: 'test', format: 'ohka', timeoutMs: 60 }), { code });
  });
});

test('channel request bytes and response layout come from supplied source/protocol notes', () => {
  assert.equal(buildChannelListRequest().toString('hex'), 'fa2a02000100');
  const reply = parseChannelListResponse(channelFixture());
  assert.deepEqual(reply.channels, [{ slot: 0, players: 3, minLevel: 1, maxLevel: 125, name: 'Alpha Test' }]);
  assert.equal(reply.emptySlots, 11); assert.equal(reply.footerHex, 'ffff00000000'.repeat(4));
  for (const input of [Buffer.alloc(0), channelFixture().subarray(0, 339), Buffer.alloc(340)]) assert.throws(() => parseChannelListResponse(input), { code: 'INVALID_CHANNEL_REPLY' });
});

test('UDP loopback discovery receives a real datagram and times out if peer stays quiet', async t => {
  const socket = dgram.createSocket('udp4');
  await new Promise(resolve => socket.bind(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => socket.close(resolve)));
  let answer = true;
  socket.on('message', (request, peer) => {
    assert.equal(request.toString('hex'), 'fa2a02000100');
    if (answer) socket.send(channelFixture(), peer.port, peer.address);
  });
  const client = createLoopbackClient({ channelPort: socket.address().port });
  assert.equal((await client.discoverChannels({ timeoutMs: 1000 })).channels[0].name, 'Alpha Test');
  answer = false;
  await assert.rejects(client.discoverChannels({ timeoutMs: 60 }), { code: 'TIMEOUT' });
});
