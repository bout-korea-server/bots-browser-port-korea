import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.mjs';
import { createRateLimiter } from '../server/rate-limit.mjs';
import { RoomMatchRelay } from '../server/ws-relay.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { NativeOptionsManager, NATIVE_DEFAULT_OPTIONS } from '../src/native-options.js';
import { NativeAudioEngine } from '../src/native-audio.js';
import { clearAssetCaches, sharedTextureTemplateCache } from '../src/asset-cache.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ASSETS_DIR = path.join(ROOT, 'assets/meshes');

async function withMockWebGL(fn) {
  let loseContextCalls = 0;
  let webglContextsCreated = 0;
  const ctx2dCalls = [];
  const gl = new Proxy({
    VERSION: 7938, RGBA: 6408, UNSIGNED_BYTE: 5121, ACTIVE_UNIFORMS: 35718, ACTIVE_ATTRIBUTES: 35721, TRIANGLES: 4,
  }, {
    get: (t, p) => {
      if (p in t) return t[p];
      if (p === 'getParameter') return (param) => param === 7938 ? 'WebGL 1.0' : 16;
      if (p === 'getShaderPrecisionFormat') return () => ({ rangeMin: 1, rangeMax: 1, precision: 24 });
      if (p === 'getExtension') return (ext) => ext === 'WEBGL_lose_context' ? { loseContext: () => { loseContextCalls++; } } : null;
      if (p === 'getProgramInfoLog' || p === 'getShaderInfoLog') return () => '';
      if (p === 'getProgramParameter') return (prog, pname) => pname === 35718 || pname === 35721 ? 0 : true;
      if (p === 'getShaderParameter') return () => true;
      return () => ({});
    },
  });

  const makeCanvas = () => Object.assign(new EventTarget(), {
    width: 100,
    height: 100,
    style: {},
    getContext: (kind) => {
      if (kind === '2d') {
        return {
          clearRect: (...a) => ctx2dCalls.push(['clearRect', ...a]),
          drawImage: (...a) => ctx2dCalls.push(['drawImage', ...a]),
        };
      }
      webglContextsCreated++;
      return gl;
    },
    getBoundingClientRect() { return { width: this.width, height: this.height }; },
    setPointerCapture() {},
    hasPointerCapture: () => false,
    releasePointerCapture() {},
    remove() {},
  });

  const oldDoc = globalThis.document;
  const oldFetch = globalThis.fetch;
  const oldDpr = globalThis.devicePixelRatio;
  const oldRaf = globalThis.requestAnimationFrame;
  const oldCancelRaf = globalThis.cancelAnimationFrame;

  clearAssetCaches();
  let rafId = 0;
  try {
    globalThis.document = {
      createElement: () => makeCanvas(),
      createElementNS: () => makeCanvas(),
    };
    globalThis.devicePixelRatio = 1;
    globalThis.requestAnimationFrame = () => ++rafId;
    globalThis.cancelAnimationFrame = () => {};
    globalThis.fetch = async (url) => {
      const u = new URL(url, 'http://127.0.0.1');
      if (u.pathname === '/api/mesh') {
        const name = u.searchParams.get('name');
        const p = path.resolve(ASSETS_DIR, name);
        if (fs.existsSync(p)) return { ok: true, json: async () => JSON.parse(fs.readFileSync(p, 'utf8')) };
      }
      return { ok: false, status: 404 };
    };
    await fn({
      getLoseContextCalls: () => loseContextCalls,
      getWebglContextsCreated: () => webglContextsCreated,
      ctx2dCalls,
    });
  } finally {
    globalThis.document = oldDoc;
    globalThis.fetch = oldFetch;
    globalThis.devicePixelRatio = oldDpr;
    globalThis.requestAnimationFrame = oldRaf;
    globalThis.cancelAnimationFrame = oldCancelRaf;
    clearAssetCaches();
  }
}

test('client-model delegates caching to asset-cache, prunes unused cloned textures, and guards contextLost on updateCamera', async () => {
  const modelSrc = fs.readFileSync(path.join(ROOT, 'web/src/client-model.js'), 'utf8');
  assert.doesNotMatch(modelSrc, /const sharedMeshCache\s*=/);
  assert.doesNotMatch(modelSrc, /const sharedTracksCache\s*=/);
  assert.doesNotMatch(modelSrc, /const sharedTextureTemplateCache\s*=/);
  assert.doesNotMatch(modelSrc, /const geometries\s*=\s*\[\]/);
  assert.match(modelSrc, /pruneUnusedTextures\(\)/);
  assert.match(modelSrc, /function isLost\(\)/);

  await withMockWebGL(async () => {
    const THREE = await import('three');
    const { showCharacter } = await import('../src/client-model.js');

    let disposedCount = 0;
    const makeFakeTex = (label) => {
      const tex = new THREE.Texture();
      tex.userData.label = label;
      const origClone = tex.clone.bind(tex);
      tex.clone = () => {
        const cloned = origClone();
        cloned.userData.label = label + '-clone';
        const origDispose = cloned.dispose.bind(cloned);
        cloned.dispose = () => { disposedCount++; origDispose(); };
        return cloned;
      };
      return tex;
    };

    const texA = makeFakeTex('texA');
    const texB = makeFakeTex('texB');
    sharedTextureTemplateCache.set('data/models/tex_a.tga', Promise.resolve(texA));
    sharedTextureTemplateCache.set('data/models/tex_b.tga', Promise.resolve(texB));

    const mount = { children: [], append(c) { this.children.push(c); }, remove() {} };
    const meshA = {
      name: 'p', boneName: '', part: 'head', texture: 'data/models/tex_a.tga',
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1],
      uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2],
    };
    const meshB = { ...meshA, texture: 'data/models/tex_b.tga' };

    const preview = await showCharacter(mount, 'hs', {
      equipment: { head: { meshes: [meshA] }, body: { meshes: [] }, arm: { meshes: [] } },
      interactive: false,
    });
    assert.equal(preview.textures.length, 1);

    // Track renderer.render calls across context lost
    let renderCalls = 0;
    const origRender = preview.renderer.render.bind(preview.renderer);
    preview.renderer.render = (...args) => { renderCalls++; return origRender(...args); };

    const lossEvent = new Event('webglcontextlost', { cancelable: true });
    preview.renderer.domElement.dispatchEvent(lossEvent);
    assert.equal(lossEvent.defaultPrevented, true);
    preview.setAngle(1.0);
    assert.equal(renderCalls, 0, 'updateCamera/setAngle must not render while contextLost');

    // Swapping head texture disposes old cloned texture A instead of leaking it
    await preview.update({
      equipment: { head: { meshes: [meshB] }, body: { meshes: [] }, arm: { meshes: [] } },
    });
    assert.equal(disposedCount, 1, 'old cloned texture should be disposed when replaced');
    assert.equal(preview.textures.length, 1);

    preview.dispose();
    assert.equal(disposedCount, 2, 'remaining cloned texture disposed on preview.dispose()');
  });
});

test('createSharedPreviewHost renders multiple room previews through one WebGL context', async () => {
  await withMockWebGL(async ({ getWebglContextsCreated, getLoseContextCalls, ctx2dCalls }) => {
    const { showCharacter, createSharedPreviewHost } = await import('../src/client-model.js');
    const host = createSharedPreviewHost();
    const mounts = Array.from({ length: 4 }, () => ({ children: [], append(c) { this.children.push(c); }, remove() {} }));
    const previews = await Promise.all(
      mounts.map((m, i) => showCharacter(m, 'hs', { slot: i + 1, width: 120, height: 140, interactive: false, sharedHost: host }))
    );

    assert.equal(getWebglContextsCreated(), 1, 'all 4 previews share a single WebGL context');
    assert.equal(host.size, 4);
    assert.ok(ctx2dCalls.some(([op]) => op === 'drawImage'), 'shared host blits rendered frame to each preview canvas');

    previews[0].dispose();
    assert.equal(host.size, 3);
    assert.equal(getLoseContextCalls(), 0, 'disposing one card must not destroy the shared WebGL context');

    for (const p of previews.slice(1)) p.dispose();
    assert.equal(host.size, 0);
    host.dispose();
    assert.equal(getLoseContextCalls(), 1, 'host.dispose() releases the single shared WebGL context');
  });

  const clientSrc = fs.readFileSync(path.join(ROOT, 'web/src/client.js'), 'utf8');
  assert.match(clientSrc, /roomPreviewHost\?\?=createSharedPreviewHost\(\)/);
  assert.match(clientSrc, /sharedHost:roomPreviewHost/);
  assert.match(clientSrc, /resultAwardPreviewHost\?\?=createSharedPreviewHost\(\)/);
  assert.match(clientSrc, /sharedHost:resultAwardPreviewHost/);
});

test('sector.js guards mid-load dispose GPU allocations and improves restoreGraphics()', () => {
  const sectorSrc = fs.readFileSync(path.join(ROOT, 'web/src/sector.js'), 'utf8');
  assert.match(sectorSrc, /function disposeGpuResources\(\)/);
  assert.match(sectorSrc, /finally\{if\(disposed\)disposeGpuResources\(\);\}/);
  assert.match(sectorSrc, /if\(disposed\)\{t\.dispose\?\.\(\);throw Error\('Sector closed'\);\}/);
  assert.match(sectorSrc, /for\(const m of materials\)m\.needsUpdate=true;/);
  assert.match(sectorSrc, /if\(authoritativeMode&&started&&!loadFailed\)\{\s*setPaused\(false\);/);
  // Existing batch-d invariant preserved
  assert.match(sectorSrc, /if\(active\)ensureMonsterOwnedMaterials\(monster\)/);
});

test('tab-blur audio mute option persists in NativeOptionsManager and pauses/resumes NativeAudioEngine', async () => {
  const store = new Map();
  const storage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  };
  assert.equal(NATIVE_DEFAULT_OPTIONS.muteOnBlur, 0);
  const opts = new NativeOptionsManager(storage);
  assert.equal(opts.settings.muteOnBlur, 0);
  opts.settings.muteOnBlur = 1;
  opts.save();
  assert.equal(new NativeOptionsManager(storage).settings.muteOnBlur, 1);
  opts.resetDefaults();
  assert.equal(opts.settings.muteOnBlur, 0);

  let fakePaused = false;
  let playCalls = 0;
  let pauseCalls = 0;
  const fakeElement = {
    loop: true, preload: 'auto', volume: 0,
    get paused() { return fakePaused; },
    play: async () => { fakePaused = false; playCalls++; },
    pause: () => { fakePaused = true; pauseCalls++; },
    removeAttribute() {}, load() {},
  };
  const fakeCtx = {
    state: 'running', currentTime: 0, destination: {},
    createGain: () => ({ gain: { value: 1, setValueAtTime() {} }, connect() {}, disconnect() {} }),
    createBufferSource: () => ({ buffer: null, loop: false, connect() {}, start() {}, stop() {}, disconnect() {} }),
    addEventListener() {}, resume: async () => {}, close: async () => {},
  };
  const engine = new NativeAudioEngine({
    audioContext: fakeCtx,
    streamBgm: true,
    createAudioElement: () => fakeElement,
    fetchFn: async () => ({ ok: false }),
  });

  await engine.bgmManager.transition('lobby');
  assert.equal(playCalls, 1);
  assert.equal(fakePaused, false);

  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { hidden: false });
  engine.attachLifecycleListeners(win, doc);

  // With muteOnBlur disabled, blur does NOT mute or pause BGM
  win.dispatchEvent(new Event('blur'));
  assert.equal(engine.isEffectivelyMuted(), false);
  assert.equal(pauseCalls, 0);

  // Enable muteOnBlur while already blurred -> immediately mutes and pauses BGM
  engine.applyOptions({ bgm: 1, fxSound: 1, muteOnBlur: 1 });
  assert.equal(engine.isEffectivelyMuted(), true);
  assert.equal(pauseCalls, 1);
  assert.equal(fakePaused, true);
  assert.equal(engine.effectiveBgmVolume(), 0);

  // Focus unmutes and resumes BGM
  win.dispatchEvent(new Event('focus'));
  assert.equal(engine.isEffectivelyMuted(), false);
  assert.equal(fakePaused, false);
  assert.equal(playCalls, 2);

  // Visibility hidden also mutes/pauses
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(engine.isEffectivelyMuted(), true);
  assert.equal(pauseCalls, 2);

  engine.dispose();
  // Detached listeners should no longer react
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  assert.equal(engine.windowBlurred, true);

  const html = fs.readFileSync(path.join(ROOT, 'web/client.html'), 'utf8');
  assert.match(html, /id="audio-mute-blur"/);
});

test('rate limiter enforces sliding window and createApp returns 429 with Retry-After on auth/register/WS excess', async () => {
  let fakeNow = 1000;
  const rl = createRateLimiter({ windowMs: 1000, max: 2, now: () => fakeNow });
  assert.equal(rl.consume('1.2.3.4').allowed, true);
  assert.equal(rl.consume('1.2.3.4').allowed, true);
  const blocked = rl.consume('1.2.3.4');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
  assert.equal(rl.consume('5.6.7.8').allowed, true);
  fakeNow += 1001;
  assert.equal(rl.consume('1.2.3.4').allowed, true);

  const fakeSessions = {
    async login() { return { ok: false, login: { ok: false, status: 'unknown-user' } }; },
    require() { throw new Error('no'); },
    close() {},
  };
  const server = await createApp({
    sessions: fakeSessions,
    registerAccount: async () => ({ created: true, username: 'tester' }),
    rateLimits: {
      auth: { max: 2, windowMs: 60_000 },
      register: { max: 1, windowMs: 60_000 },
      wsUpgrade: { max: 1, windowMs: 60_000 },
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  try {
    const post = (urlPath) => fetch(origin + urlPath, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'tester', password: 'pw' }),
    });
    assert.equal((await post('/api/client/login')).status, 200);
    assert.equal((await post('/api/client/login')).status, 200);
    const login429 = await post('/api/client/login');
    assert.equal(login429.status, 429);
    assert.ok(login429.headers.get('retry-after'));
    assert.equal(login429.headers.get('referrer-policy'), 'no-referrer');

    assert.equal((await post('/api/register')).status, 201);
    assert.equal((await post('/api/register')).status, 429);

    const wsStatus = () => new Promise((resolve) => {
      const req = http.request({
        host: '127.0.0.1', port, path: '/api/client/match-ws',
        headers: {
          Host: `127.0.0.1:${port}`,
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
          'Sec-WebSocket-Version': '13',
        },
      });
      req.on('response', res => { res.resume(); resolve(res.statusCode); });
      req.on('error', () => resolve(0));
      req.end();
    });
    assert.equal(await wsStatus(), 401);
    assert.equal(await wsStatus(), 429);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('RoomMatchRelay negotiates bots-session subprotocol and disables ?token= in publicPlay mode', () => {
  const token = 'a'.repeat(64);
  const game = { connected: true, room: null, on() {}, off() {}, snapshot: () => ({ sessionId: 1, stateVersion: 1, messages: [] }) };
  const sessions = {
    require: (tok) => {
      if (tok === token) return { game };
      throw new Error('Unauthorized');
    },
  };
  const pubRelay = new RoomMatchRelay(sessions, { originPolicy: createOriginPolicy({ publicPlay: true }) });
  const makeSocket = () => {
    const out = [];
    const sock = Object.assign(new EventEmitter(), {
      destroyed: false, writable: true,
      write: data => out.push(String(data)),
      destroy() { this.destroyed = true; },
      setNoDelay() {},
      out,
    });
    return sock;
  };

  // ?token= query param rejected in publicPlay mode
  const s1 = makeSocket();
  pubRelay.acceptUpgrade({
    url: `/api/client/match-ws?token=${token}`,
    headers: { host: 'play.example.com', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==' },
  }, s1);
  assert.match(s1.out.join(''), /401 Unauthorized/);

  // Sec-WebSocket-Protocol accepted and echoes only bots-v1 (never the secret token)
  const s2 = makeSocket();
  pubRelay.acceptUpgrade({
    url: '/api/client/match-ws',
    headers: {
      host: 'play.example.com',
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
      'sec-websocket-protocol': `bots-v1, bots-session.${token}`,
    },
  }, s2);
  const handshake = s2.out.join('');
  assert.match(handshake, /101 Switching Protocols/);
  assert.match(handshake, /Sec-WebSocket-Protocol: bots-v1\r\n/);
  assert.doesNotMatch(handshake, new RegExp(token));
  pubRelay.close();

  const clientSrc = fs.readFileSync(path.join(ROOT, 'web/src/client.js'), 'utf8');
  assert.doesNotMatch(clientSrc, /url\.searchParams\.set\('token'/);
  assert.match(clientSrc, /bots-session\.\$\{sessionToken\}/);
});

test('server/install.sql includes is_gm and all 10 runtime InnoDB tables', () => {
  const sql = fs.readFileSync(path.join(ROOT, 'server/install.sql')).toString('latin1');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS `bout_users`[\s\S]*?`is_gm` tinyint\(1\) NOT NULL DEFAULT '0'/);
  for (const table of [
    'bout_itemdur', 'bout_packdays', 'bout_stash', 'bout_friends',
    'bout_guilds', 'bout_guild_members', 'bout_guild_requests',
    'bout_memos', 'bout_gifts', 'bout_blocks',
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS \`${table}\``), `missing ${table}`);
  }
  assert.match(sql, /`expires_at` bigint NOT NULL DEFAULT 0/);
  assert.match(sql, /`item_bonus_members` int NOT NULL DEFAULT 0/);
});
