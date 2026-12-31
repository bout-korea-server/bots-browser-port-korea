import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { WebRtcGateway } from '../server/webrtc-gateway.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { createApp } from '../server.mjs';

function httpRequest(port, method, path, headers = {}, body = null) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers }, res => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

test('WebRtcGateway gracefully falls back to WS binary and cleans up without dangling handles', async () => {
  const wsSent = [];
  const gateway = new WebRtcGateway({
    enabled: false,
    sendWsBinary: (peer, bytes) => { wsSent.push({ peer, len: bytes.byteLength }); return true; },
  });

  const fakePeer = { socket: { writableLength: 0 } };
  const packet = new Uint8Array([1, 2, 3, 4]);
  assert.equal(gateway.isFastReady(fakePeer), false);
  assert.equal(gateway.sendFast(fakePeer, packet), true);
  assert.equal(wsSent.length, 1);

  // Congested WS drops redundant fast snapshot instead of bloating queue
  const congestedPeer = { socket: { writableLength: 32768 } };
  assert.equal(gateway.sendFast(congestedPeer, packet), false);
  assert.equal(gateway.sendReliable(congestedPeer, packet), true); // reliable never drops

  // node-datachannel initializes and shuts down cleanly when enabled
  const rtcGateway = new WebRtcGateway({ enabled: true });
  const lib = await rtcGateway.ensureLibrary();
  assert.ok(lib?.PeerConnection);
  assert.equal(rtcGateway.getClientIceConfig().webrtcEnabled, true);
  rtcGateway.close();
  gateway.close();
});

test('origin-policy enforces loopback default vs publicPlay remote hosts and admin gating', () => {
  const strict = createOriginPolicy({ publicPlay: false, adminToken: 'secret123' });
  assert.equal(strict.isHostAllowed({ headers: { host: '127.0.0.1:4173' } }), true);
  assert.equal(strict.isHostAllowed({ headers: { host: 'attacker.example' } }), false);
  assert.equal(strict.isOriginAllowed({ headers: { host: '127.0.0.1:4173', origin: 'https://127.0.0.1:4173' } }), false);

  const pub = createOriginPolicy({ publicPlay: true, trustProxy: true, adminToken: 'secret123' });
  assert.equal(pub.isHostAllowed({ headers: { host: 'play.example.com' } }), true);
  assert.equal(pub.isOriginAllowed({ headers: { host: 'play.example.com', origin: 'https://play.example.com' } }), true);
  assert.equal(pub.isHttps({ headers: { 'x-forwarded-proto': 'https' } }), true);

  // Remote client without admin token rejected; with token allowed; loopback allowed
  assert.equal(pub.isAdminAllowed({ headers: {}, socket: { remoteAddress: '203.0.113.10' } }), false);
  assert.equal(pub.isAdminAllowed({ headers: { 'x-bots-admin-token': 'secret123' }, socket: { remoteAddress: '203.0.113.10' } }), true);
  assert.equal(pub.isAdminAllowed({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }), true);
});

test('server exposes /api/net-config, supports ETag 304 and gzip on JSON/JS while leaving WAV uncompressed', async () => {
  const app = await createApp({
    originPolicy: createOriginPolicy({ publicPlay: true, adminToken: 'tok' }),
    webrtcGateway: new WebRtcGateway({ enabled: false }),
  });
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const { port } = app.address();

  try {
    const netCfg = await httpRequest(port, 'GET', '/api/net-config', { Host: 'play.example.com' });
    assert.equal(netCfg.status, 200);
    const parsedCfg = JSON.parse(netCfg.body.toString('utf8'));
    assert.equal(parsedCfg.authoritativeMatches, true);
    assert.equal(parsedCfg.tickRate, 60);
    assert.equal(parsedCfg.snapshotRate, 30);

    // Gzip compression on JSON static asset + ETag + 304
    const meshRes = await httpRequest(port, 'GET', '/assets/ui/maps.json', { Host: '127.0.0.1', 'Accept-Encoding': 'gzip' });
    assert.equal(meshRes.status, 200);
    assert.equal(meshRes.headers['content-encoding'], 'gzip');
    assert.ok(meshRes.headers.etag);
    const gunzipped = JSON.parse(zlib.gunzipSync(meshRes.body).toString('utf8'));
    assert.ok(gunzipped.tables);

    const notMod = await httpRequest(port, 'GET', '/assets/ui/maps.json', { Host: '127.0.0.1', 'If-None-Match': meshRes.headers.etag });
    assert.equal(notMod.status, 304);

    const reboot = await httpRequest(port, 'GET', '/api/mesh?name=sector-11.json', {'Accept-Encoding': 'br, gzip'});
    assert.equal(reboot.status, 200);
    assert.equal(reboot.headers['content-encoding'], 'br');
    const rebootMesh = JSON.parse(zlib.brotliDecompressSync(reboot.body).toString('utf8'));
    assert.equal(rebootMesh.id, 11);
    assert.equal(rebootMesh.scene.instances.filter(instance => instance.kind === 2).length, 3);

    // Audio stays uncompressed with exact Content-Length (MP3 fallback or WAV)
    const wav = await httpRequest(port, 'GET', '/sound/ui_play_count.wav', { Host: '127.0.0.1', 'Accept-Encoding': 'br, gzip' });
    assert.equal(wav.status, 200);
    assert.equal(wav.headers['content-encoding'], undefined);
    assert.ok(wav.body.length > 44);
    const hdr = wav.body.subarray(0, 4).toString('ascii');
    assert.ok(hdr === 'RIFF' || hdr.startsWith('ID3') || (wav.body[0] === 0xff && (wav.body[1] & 0xe0) === 0xe0), `unexpected audio header: ${hdr}`);
  } finally {
    app.closeAllConnections?.();
    await new Promise(resolve => app.close(resolve));
  }
});
