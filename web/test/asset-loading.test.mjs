import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createApp, normalizeAssetBaseUrl } from '../server.mjs';
import {
  clearAssetCaches,
  fetchCachedJson,
  fetchWithPersistentCache,
  getAssetBaseUrl,
  getDecodedMotionTracks,
  loadSharedMesh,
  resolveAssetUrl,
  setAssetBaseUrl,
  setAssetCacheVersion,
  setBinaryMeshesEnabled,
  sharedJsonCache,
  sharedMeshCache,
} from '../src/asset-cache.js';
import {
  decodeBinaryMesh,
  encodeBinaryMesh,
  isBinaryMeshBuffer,
} from '../src/binary-mesh.js';
import { sectorEquippedModel } from '../src/sector-equipment.js';
import {
  MockAudioContext,
  NativeAudioEngine,
  compressedBgmStreamUrl,
  compressedSfxUrl,
} from '../src/native-audio.js';

test('asset-cache resolves CDN URLs only for static asset routes and deduplicates/evicts JSON & mesh caches', async () => {
  clearAssetCaches();
  try {
    assert.equal(getAssetBaseUrl(), '');
    assert.equal(resolveAssetUrl('/assets/ui/manifest.json'), '/assets/ui/manifest.json');

    setAssetBaseUrl('https://cdn.example.com/bots///');
    assert.equal(getAssetBaseUrl(), 'https://cdn.example.com/bots');
    assert.equal(resolveAssetUrl('/assets/ui/ui_200.png'), 'https://cdn.example.com/bots/assets/ui/ui_200.png');
    assert.equal(resolveAssetUrl('/api/mesh?name=sector-hs.json'), 'https://cdn.example.com/bots/api/mesh?name=sector-hs.json');
    assert.equal(resolveAssetUrl('/asset?path=data/models/shadow.tga'), 'https://cdn.example.com/bots/asset?path=data/models/shadow.tga');
    assert.equal(resolveAssetUrl('/sound/ui_001.wav'), 'https://cdn.example.com/bots/sound/ui_001.wav');
    // Dynamic API routes must never be rewritten to a static CDN
    assert.equal(resolveAssetUrl('/api/client/state'), '/api/client/state');
    assert.equal(resolveAssetUrl('/api/net-config'), '/api/net-config');

    setAssetBaseUrl('');
    let calls = 0;
    const fetcher = async (url) => {
      calls++;
      if (url.includes('fail.json')) return { ok: false, status: 500, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ({ url, calls }) };
    };

    const [a, b] = await Promise.all([
      loadSharedMesh('sector-hs.json', { fetcher }),
      loadSharedMesh('sector-hs.json', { fetcher }),
    ]);
    assert.strictEqual(a, b);
    assert.equal(calls, 1);

    // Failed fetches must be evicted so retries work
    await assert.rejects(() => loadSharedMesh('fail.json', { fetcher }));
    assert.equal(sharedMeshCache.has('fail.json'), false);

    // Decoded motion track cache memoizes decoder calls
    let decodeCount = 0;
    const motion = { tracks: { boneA: 'AAAA' } };
    const t1 = getDecodedMotionTracks('sector-hs.json', motion, () => { decodeCount++; return new Map([['boneA', new Float32Array(16)]]); });
    const t2 = getDecodedMotionTracks('sector-hs.json', motion, () => { decodeCount++; return new Map(); });
    assert.strictEqual(t1, t2);
    assert.equal(decodeCount, 1);

    // Pinned JSON survives unpinned LRU eviction
    await fetchCachedJson('/assets/ui/items.json', { fetcher, pin: true });
    for (let i = 0; i < 140; i++) {
      await fetchCachedJson(`/api/mesh?name=temp-${i}.json`, { fetcher, pin: false });
    }
    assert.equal(sharedJsonCache.has('/assets/ui/items.json'), true);
    assert.equal(sharedJsonCache.has('mesh:sector-hs.json'), true);
    assert.equal(sharedJsonCache.has('/api/mesh?name=temp-0.json'), false);
  } finally {
    clearAssetCaches();
  }
});

test('NativeBgmManager streams compressed MP3 BGM, syncs volume, and falls back to WAV on stream error', async () => {
  clearAssetCaches();
  const createdElements = [];
  let wavFetchCount = 0;
  let shouldFailStream = false;

  const mockContext = new MockAudioContext();
  mockContext.state = 'running';

  const engine = new NativeAudioEngine({
    audioContext: mockContext,
    fetchFn: async (url) => {
      wavFetchCount++;
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(64) };
    },
    createAudioElement: (url) => {
      const el = {
        url,
        loop: false,
        preload: '',
        volume: 1,
        paused: true,
        src: url,
        play: async () => {
          if (shouldFailStream) throw new Error('404 MP3');
          el.paused = false;
        },
        pause: () => { el.paused = true; },
        removeAttribute: () => {},
        load: () => {},
      };
      createdElements.push(el);
      return el;
    },
  });

  assert.equal(compressedBgmStreamUrl({ file: 'bgm_login.wav' }), '/assets/audio/bgm_login.mp3');
  assert.equal(compressedBgmStreamUrl({ file: 'ui_play_count.wav' }), null);

  // Streaming happy path: zero WAV fetch, volume sync works
  await engine.bgmManager.transition('login');
  assert.equal(createdElements.length, 1);
  assert.equal(createdElements[0].url, '/assets/audio/bgm_login.mp3');
  assert.equal(createdElements[0].loop, true);
  assert.equal(wavFetchCount, 0);
  assert.equal(engine.bgmManager.currentSource.streaming, true);

  engine.setMasterVolume(0.5);
  assert.ok(Math.abs(createdElements[0].volume - engine.effectiveBgmVolume()) < 1e-6);

  // Streaming failure automatically falls back to WAV AudioBuffer
  shouldFailStream = true;
  await engine.bgmManager.transition('lobby');
  assert.equal(wavFetchCount, 1);
  assert.ok(engine.bgmManager.currentSource);
  assert.equal(engine.bgmManager.currentSource.streaming, undefined);

  // preloadUiSounds loads all 8 UI sound effects
  const beforePreload = wavFetchCount;
  await engine.preloadUiSounds();
  assert.ok(wavFetchCount > beforePreload);
});

test('server serves compressed LRU-cached JSON, native adban_main.jpg, range-streamed MP3 BGM, and assetBaseUrl', async () => {
  assert.equal(normalizeAssetBaseUrl('https://assets.example.com/v1/'), 'https://assets.example.com/v1');
  assert.equal(normalizeAssetBaseUrl('javascript:alert(1)'), '');

  const server = await createApp({ assetBaseUrl: 'https://cdn.example.com/bots/' });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    // /api/net-config exposes normalized assetBaseUrl
    const netCfg = await (await fetch(`${origin}/api/net-config`)).json();
    assert.equal(netCfg.assetBaseUrl, 'https://cdn.example.com/bots');

    // UI JSONs now have cacheable Cache-Control instead of no-cache
    const manifestRes = await fetch(`${origin}/assets/ui/manifest.json`);
    assert.equal(manifestRes.status, 200);
    assert.match(manifestRes.headers.get('cache-control') ?? '', /public, max-age=3600/);
    const etag = manifestRes.headers.get('etag');
    assert.ok(etag);
    await manifestRes.arrayBuffer();
    const notModified = await fetch(`${origin}/assets/ui/manifest.json`, { headers: { 'If-None-Match': etag } });
    assert.equal(notModified.status, 304);
    await notModified.arrayBuffer();

    // Compressed LRU cache hits on repeat mesh request
    const before = server.compressedCacheStats();
    const mesh1 = await fetch(`${origin}/api/mesh?name=combat-labels.json`);
    assert.equal(mesh1.status, 200);
    assert.ok(Number(mesh1.headers.get('content-length')) > 0);
    await mesh1.json();
    const mid = server.compressedCacheStats();
    assert.equal(mid.misses, before.misses + 1);
    const mesh2 = await fetch(`${origin}/api/mesh?name=combat-labels.json`);
    assert.equal(mesh2.status, 200);
    await mesh2.json();
    const after = server.compressedCacheStats();
    assert.equal(after.hits, mid.hits + 1);
    assert.equal(after.misses, mid.misses);

    // Native JPEG pass-through for adban_main.jpg
    const adRes = await fetch(`${origin}/assets/ui/ads--adban_main.jpg`);
    assert.equal(adRes.status, 200);
    assert.equal(adRes.headers.get('content-type'), 'image/jpeg');
    const adBytes = Buffer.from(await adRes.arrayBuffer());
    assert.equal(adBytes[0], 0xff);
    assert.equal(adBytes[1], 0xd8);

    // Streamable MP3 BGM supports 200 + Accept-Ranges and 206 Partial Content
    const mp3Full = await fetch(`${origin}/assets/audio/bgm_login.mp3`);
    assert.equal(mp3Full.status, 200);
    assert.equal(mp3Full.headers.get('content-type'), 'audio/mpeg');
    assert.equal(mp3Full.headers.get('accept-ranges'), 'bytes');
    const mp3Total = Number(mp3Full.headers.get('content-length'));
    assert.ok(mp3Total > 10000);
    assert.equal((await mp3Full.arrayBuffer()).byteLength, mp3Total);

    const mp3Range = await fetch(`${origin}/assets/audio/bgm_login.mp3`, { headers: { Range: 'bytes=0-1023' } });
    assert.equal(mp3Range.status, 206);
    assert.equal(mp3Range.headers.get('content-range'), `bytes 0-1023/${mp3Total}`);
    assert.equal((await mp3Range.arrayBuffer()).byteLength, 1024);

    const mp3BadRange = await fetch(`${origin}/assets/audio/bgm_login.mp3`, { headers: { Range: `bytes=${mp3Total + 10}-${mp3Total + 20}` } });
    assert.equal(mp3BadRange.status, 416);
    await mp3BadRange.arrayBuffer();
  } finally {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  }
});

test('client startup renders all 4 native RenderStartWindow splash images and restricts ui_110 modal strictly to login/channel', () => {
  const html = fs.readFileSync(new URL('../client.html', import.meta.url), 'utf8');
  const client = fs.readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  const sector = fs.readFileSync(new URL('../src/sector.js', import.meta.url), 'utf8');

  // 1. All 4 native RenderStartWindow (0x44c130) images with exact coordinates in initial HTML & client.js
  assert.match(html, /ui_firstsplash\.png[^>]*left:300px;top:240px/);
  assert.match(html, /acclaim_logo\.png[^>]*left:0;top:0/);
  assert.match(html, /nhn_logo\.png[^>]*left:128px;top:0/);
  assert.match(html, /nlog_logo\.png[^>]*left:671px;top:471px/);
  assert.match(client, /function renderBootSplash\(\)/);

  // 2. Native animated ui_111 battery + blinking ui_112 in loading() (0x514620)
  assert.match(client, /data\/ui\/ui_111\.tga/);
  assert.match(client, /Date\.now\(\)%1000\)>400/);

  // 3. Only Login submit and Channel connect invoke action() ("Logging In..." modal)
  const actionCalls = [...client.matchAll(/\baction\s*\(/g)].map(m => client.slice(Math.max(0, m.index - 40), m.index + 80));
  // Definition `async function action(` + 2 call sites (login + channel)
  assert.equal(actionCalls.length, 3, `Unexpected post-login action() calls:\n${actionCalls.join('\n---\n')}`);

  // 4. WebSocket stays connected across myinfo & shop; lobby prewarms only own stem + background inventory
  assert.match(client, /next==='myinfo'\|\|next==='shop'/);
  assert.match(client, /function warmLobbyAssets\(\)/);
  assert.match(client, /prewarmCharacterAssets\(\[ownStem\]/);
  assert.match(client, /function returnToLobbyFast\(\)/);

  // 5. Sector shares asset-cache.js and drops no-cache on map JSONs
  assert.match(sector, /from '\.\/asset-cache\.js'/);
  assert.doesNotMatch(sector, /mapJson=name=>json\([^)]*'no-cache'/);
  assert.doesNotMatch(sector, /sector-ui\.json\?v=2/);
});

test('BM01 binary mesh codec round-trips geometry, high-scale tracks, and preview skeletons accurately', () => {
  // Synthetic high-scale bone track verifies per-track scaleFactor never clamps/overflows
  const f32 = new Float32Array([
    25, 0, 0, 0,
    0, -12.5, 0, 0,
    0, 0, 3.25, 0,
    123.456, -78.9, 42.125, 1,
  ]);
  const b64 = Buffer.from(f32.buffer).toString('base64');
  const synthetic = {
    name: 'boss-test',
    meshes: [{
      name: 'm0',
      texture: 'data/models/test.tga',
      positions: [0, 1, 2, 3, 4, 5, 6, 7, 8],
      normals: [0, 1, 0, 0, 1, 0, 0, 1, 0],
      uvs: [0, 0, 1, 0, 0, 1],
      colors: [0xffffffff, 0x80ff00aa, 0xff112233],
      indices: [0, 1, 2],
    }],
    motion: {
      groups: { '0': { first: 0, length: 1 } },
      tracks: { Bone01: b64 },
      frameCount: 1,
    },
  };
  const encoded = encodeBinaryMesh(synthetic);
  assert.equal(isBinaryMeshBuffer(encoded), true);
  const decoded = decodeBinaryMesh(encoded);
  assert.deepEqual(Array.from(decoded.meshes[0].positions), synthetic.meshes[0].positions);
  assert.deepEqual(Array.from(decoded.meshes[0].colors), synthetic.meshes[0].colors);
  assert.deepEqual(decoded.meshes[0].indices, [0, 1, 2]);
  assert.equal(Array.isArray(decoded.meshes[0].indices), true);
  const decMat = decoded.motion.decoded.get('Bone01');
  assert.ok(decMat instanceof Float32Array);
  assert.ok(Math.abs(decMat[0] - 25) < 0.002);
  assert.ok(Math.abs(decMat[5] - (-12.5)) < 0.002);
  assert.ok(Math.abs(decMat[10] - 3.25) < 0.002);
  assert.ok(Math.abs(decMat[12] - 123.456) < 1e-4);
  assert.ok(Math.abs(decMat[13] - (-78.9)) < 1e-4);
  assert.ok(Math.abs(decMat[14] - 42.125) < 1e-4);
  assert.equal(decMat[15], 1);

  // All 3 idle-{hs,az,gr}.json and preview-{hs,az,gr}.json files exist and round-trip through BM01
  for (const stem of ['hs', 'az', 'gr']) {
    const idlePath = new URL(`../../assets/meshes/idle-${stem}.json`, import.meta.url);
    const previewPath = new URL(`../../assets/meshes/preview-${stem}.json`, import.meta.url);
    const fullPath = new URL(`../../assets/meshes/sector-${stem}.json`, import.meta.url);
    assert.ok(fs.statSync(idlePath).size < fs.statSync(previewPath).size);
    assert.ok(fs.statSync(previewPath).size < fs.statSync(fullPath).size);
    const idle = JSON.parse(fs.readFileSync(idlePath, 'utf8'));
    assert.ok(idle.motion.groups['0']?.length > 0);
    assert.equal(idle.motion.groups['49'], undefined);
    const idleRt = decodeBinaryMesh(encodeBinaryMesh(idle));
    assert.ok(idleRt.motion.decoded.size > 10);
    const preview = JSON.parse(fs.readFileSync(previewPath, 'utf8'));
    assert.ok(preview.motion.groups['0']?.length > 0);
    assert.ok(preview.motion.groups['49']?.length > 0);
    const roundTrip = decodeBinaryMesh(encodeBinaryMesh(preview));
    assert.ok(roundTrip.motion.decoded.size > 10);
  }

  // BM01-decoded combat skeleton must preserve equipped head/body/arm part swaps in sectorEquippedModel
  const hsFull = JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-hs.json', import.meta.url), 'utf8'));
  const hsBin = decodeBinaryMesh(encodeBinaryMesh(hsFull));
  const headPart = decodeBinaryMesh(encodeBinaryMesh(JSON.parse(fs.readFileSync(new URL('../../assets/meshes/data--models--hs_010_head.json', import.meta.url), 'utf8'))));
  const bodyPart = decodeBinaryMesh(encodeBinaryMesh(JSON.parse(fs.readFileSync(new URL('../../assets/meshes/data--models--hs_010_body.json', import.meta.url), 'utf8'))));
  const armPart = decodeBinaryMesh(encodeBinaryMesh(JSON.parse(fs.readFileSync(new URL('../../assets/meshes/data--models--hs_010_arm.json', import.meta.url), 'utf8'))));
  const equipped = sectorEquippedModel(hsBin, { head: headPart, body: bodyPart, arm: armPart });
  assert.deepEqual(equipped.equippedParts, ['head', 'body', 'arm']);
  assert.ok(equipped.meshes.some(m => String(m.texture).includes('hs_010')), 'equipped part textures replace starter _000_ meshes');
});

test('persistent Cache Storage API caches across calls, rotates on version bump, and supports BM01 + JSON fallback', async () => {
  clearAssetCaches();
  try {
    const stores = new Map();
    const mockCacheStorage = {
      async open(name) {
        if (!stores.has(name)) stores.set(name, new Map());
        const map = stores.get(name);
        return {
          async match(key) { return map.get(key) ?? undefined; },
          async put(key, res) { map.set(key, res); },
        };
      },
      async keys() { return [...stores.keys()]; },
      async delete(name) { return stores.delete(name); },
    };

    let netCalls = 0;
    const mockFetcher = async (url) => {
      netCalls++;
      if (url.includes('/api/mesh-bin?name=preview-hs.json')) {
        const bin = encodeBinaryMesh({ name: 'preview-hs', meshes: [], motion: { groups: {}, tracks: {} } });
        return new Response(bin, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
      }
      if (url.includes('/api/mesh-bin?name=fallback.json')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.includes('/api/mesh?name=fallback.json')) {
        return Response.json({ name: 'fallback', meshes: [] });
      }
      return Response.json({ ok: true, calls: netCalls });
    };

    setAssetCacheVersion('v-test-1');
    const r1 = await fetchWithPersistentCache('/assets/ui/maps.json', { fetcher: mockFetcher, cacheStorage: mockCacheStorage });
    assert.equal((await r1.json()).calls, 1);
    const r2 = await fetchWithPersistentCache('/assets/ui/maps.json', { fetcher: mockFetcher, cacheStorage: mockCacheStorage });
    assert.equal(netCalls, 1, 'second fetch hits persistent Cache Storage with zero network calls');
    assert.equal((await r2.json()).calls, 1);

    // Version rotation evicts old cache namespace
    setAssetCacheVersion('v-test-2');
    await fetchWithPersistentCache('/assets/ui/maps.json', { fetcher: mockFetcher, cacheStorage: mockCacheStorage });
    assert.equal(stores.has('bots-assets-v-test-1'), false);
    assert.equal(stores.has('bots-assets-v-test-2'), true);

    // Binary mesh loader decodes BM01 and falls back to JSON cleanly
    setBinaryMeshesEnabled(true);
    const bm = await loadSharedMesh('preview-hs.json', { fetcher: mockFetcher, cacheStorage: mockCacheStorage });
    assert.equal(bm.name, 'preview-hs');
    assert.ok(bm.motion.decoded instanceof Map);
    const fb = await loadSharedMesh('fallback.json', { fetcher: mockFetcher, cacheStorage: mockCacheStorage });
    assert.equal(fb.name, 'fallback');
  } finally {
    clearAssetCaches();
  }
});

test('NativeAudioEngine loads compressed SFX MP3s first and falls back to WAV on miss', async () => {
  clearAssetCaches();
  assert.equal(compressedSfxUrl('sound/ui_001.wav'), '/assets/audio/sfx/ui_001.mp3');
  assert.equal(compressedSfxUrl('/sound/bgm_login.wav'), null);

  const fetched = [];
  let failMp3 = false;
  const engine = new NativeAudioEngine({
    audioContext: new MockAudioContext(),
    preferCompressedSfx: true,
    fetchFn: async (url) => {
      fetched.push(url);
      if (failMp3 && url.endsWith('.mp3')) return { ok: false, status: 404 };
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(64) };
    },
  });

  const buf1 = await engine.loadSoundBuffer('sound/ui_001.wav');
  assert.ok(buf1);
  assert.deepEqual(fetched, ['/assets/audio/sfx/ui_001.mp3']);

  failMp3 = true;
  const buf2 = await engine.loadSoundBuffer('sound/hs_basic_walk.wav');
  assert.ok(buf2);
  assert.deepEqual(fetched.slice(1), ['/assets/audio/sfx/hs_basic_walk.mp3', '/sound/hs_basic_walk.wav']);
});

test('server supports transparent WebP negotiation, TGA/DDS wire compression, in-memory minified UI JSON, SFX MP3s, and /api/mesh-bin', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    // 1. /api/net-config advertises assetVersion and binaryMeshes
    const netCfg = await (await fetch(`${origin}/api/net-config`)).json();
    assert.equal(netCfg.binaryMeshes, true);
    assert.ok(typeof netCfg.assetVersion === 'string' && netCfg.assetVersion.length > 0);

    // 2. Transparent WebP UI negotiation vs PNG fallback
    const webpRes = await fetch(`${origin}/assets/ui/ui_200.png`, { headers: { Accept: 'image/avif,image/webp,*/*' } });
    assert.equal(webpRes.status, 200);
    assert.equal(webpRes.headers.get('content-type'), 'image/webp');
    assert.match(webpRes.headers.get('vary') ?? '', /Accept/i);
    const webpBytes = Buffer.from(await webpRes.arrayBuffer());
    assert.equal(webpBytes.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(webpBytes.subarray(8, 12).toString('ascii'), 'WEBP');

    const pngRes = await fetch(`${origin}/assets/ui/ui_200.png`, { headers: { Accept: 'image/png' } });
    assert.equal(pngRes.status, 200);
    assert.equal(pngRes.headers.get('content-type'), 'image/png');
    const pngBytes = Buffer.from(await pngRes.arrayBuffer());
    assert.equal(pngBytes[0], 0x89);
    assert.ok(webpBytes.length < pngBytes.length);

    // 3. TGA texture is wire-compressed (br/gzip) with exact Content-Length, while JPEG is streamed raw
    const tgaRes = await fetch(`${origin}/asset?path=${encodeURIComponent('data/models/shadow.tga')}`);
    assert.equal(tgaRes.status, 200);
    assert.ok(['br', 'gzip'].includes(tgaRes.headers.get('content-encoding')));
    assert.ok(Number(tgaRes.headers.get('content-length')) > 0);
    await tgaRes.arrayBuffer();

    const jpgRes = await fetch(`${origin}/asset?path=${encodeURIComponent('data/maps/planet12_dun01/0000.oc0')}`);
    assert.equal(jpgRes.status, 200);
    assert.equal(jpgRes.headers.get('content-encoding'), null);
    await jpgRes.arrayBuffer();

    // 4. UI JSON stays pretty-printed on disk while served minified over HTTP
    const mapsOnDisk = fs.readFileSync(new URL('../assets/ui/maps.json', import.meta.url), 'utf8');
    assert.match(mapsOnDisk, /\n\s+"/);
    const mapsHttp = await (await fetch(`${origin}/assets/ui/maps.json`)).text();
    assert.equal(mapsHttp.includes('\n'), false);
    assert.deepEqual(JSON.parse(mapsHttp), JSON.parse(mapsOnDisk));

    // 5. Compressed SFX MP3 route
    const sfxRes = await fetch(`${origin}/assets/audio/sfx/ui_001.mp3`);
    assert.equal(sfxRes.status, 200);
    assert.equal(sfxRes.headers.get('content-type'), 'audio/mpeg');
    assert.equal(sfxRes.headers.get('accept-ranges'), 'bytes');
    assert.ok((await sfxRes.arrayBuffer()).byteLength > 200);

    // 6. On-demand cached BM01 binary mesh endpoint
    const binRes = await fetch(`${origin}/api/mesh-bin?name=preview-hs.json`);
    assert.equal(binRes.status, 200);
    assert.equal(binRes.headers.get('x-mesh-format'), 'BM01');
    assert.ok(['br', 'gzip'].includes(binRes.headers.get('content-encoding')));
    const binBuf = await binRes.arrayBuffer();
    assert.equal(isBinaryMeshBuffer(binBuf), true);
    const decoded = decodeBinaryMesh(binBuf);
    assert.equal(decoded.name, 'preview-hs');
    assert.ok(decoded.motion.decoded.size > 10);
  } finally {
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  }
});
