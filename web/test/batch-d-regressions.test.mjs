import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';

import { encodeBinaryMesh, decodeBinaryMesh, isBinaryMeshBuffer } from '../src/binary-mesh.js';
import {
  D3DCULL,
  D3DBLEND,
  decodeRenderState,
  decodeBscGeometry,
  decodeObjGeometry,
  applyNativeActorLighting,
  cloneNativeActorMaterial,
  sectorFluidMaterialOptions,
} from '../src/native-geometry.js';
import { setNativeNpcStyle } from '../src/sector-npc-style.js';
import { installPreviewPartMaterialMode } from '../src/client-model.js';
import { FLASHING_PART_MODE, TINTED_PART_MODE } from '../src/native-part-material.js';
import { setAssetBaseUrl, getAssetBaseUrl } from '../src/asset-cache.js';
import { createSectorEffects } from '../src/sector-effects.js';
import { createEnemyProjectileView } from '../src/sector-projectiles.js';
import { NativeAudioEngine, MockAudioContext } from '../src/native-audio.js';
import { resolveSectorAudioListener } from '../src/sector-feedback.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const ASSETS = path.join(ROOT, 'assets/meshes');
const CLIENT = path.join(ROOT, 'Bots');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ASSETS, rel), 'utf8'));
}

// ----------------------------------------------------------------------------
// 1. BM01 dictionary recursion (binary-mesh.js)
// ----------------------------------------------------------------------------
test('Batch D #1: BM01 recursively encodes and decodes types/actors/effects dictionaries and handles key order', () => {
  // Real dictionary-keyed assets: sector-items.json (`types`) and gear-mini-effects.json (`effects`)
  for (const file of ['sector-items.json', 'gear-mini-effects.json', 'sector-bullet-effects.json']) {
    const rawText = fs.readFileSync(path.join(ASSETS, file), 'utf8');
    const source = JSON.parse(rawText);
    const bin = encodeBinaryMesh(source);
    assert.equal(isBinaryMeshBuffer(bin), true, `${file} must have BM01 magic`);

    // Inspect raw metadata header inside BM01 to prove nested arrays were actually binary-packed
    const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const metaLen = view.getUint32(4, true);
    const meta = JSON.parse(new TextDecoder().decode(bin.subarray(8, 8 + metaLen)));
    if (file === 'sector-items.json') {
      const firstType = meta.types[Object.keys(meta.types)[0]];
      assert.ok(firstType.meshes[0].__bin, 'sector-items.json types[k].meshes must be binary packed');
      assert.equal(firstType.meshes[0].positions, undefined);
      assert.ok(Array.isArray(firstType.motion.__binTracks), 'sector-items.json types[k].motion.tracks must be binary packed');
      assert.ok(bin.byteLength < rawText.length * 0.65, `sector-items BM01 (${bin.byteLength}) should shrink substantially vs JSON (${rawText.length})`);
    } else {
      const firstEff = meta.effects[Object.keys(meta.effects)[0]];
      assert.ok(firstEff.meshes[0].__bin, `${file} effects[k].meshes must be binary packed`);
      assert.equal(firstEff.meshes[0].positions, undefined);
    }

    const decoded = decodeBinaryMesh(bin);
    if (file === 'sector-items.json') {
      const k = Object.keys(source.types)[0];
      assert.ok(decoded.types[k].meshes[0].positions instanceof Float32Array);
      assert.equal(decoded.types[k].meshes[0].positions.length, source.types[k].meshes[0].positions.length);
      assert.deepEqual(decoded.types[k].meshes[0].indices, source.types[k].meshes[0].indices);
      assert.ok(decoded.types[k].motion.decoded instanceof Map);
      assert.ok(decoded.types[k].motion.decoded.size > 0);
    } else {
      const k = Object.keys(source.effects)[0];
      assert.ok(decoded.effects[k].meshes[0].positions instanceof Float32Array);
      assert.equal(decoded.effects[k].meshes[0].positions.length, source.effects[k].meshes[0].positions.length);
      assert.deepEqual(decoded.effects[k].meshes[0].indices, source.effects[k].meshes[0].indices);
    }
  }

  // Key-order independence: motion & effects placed BEFORE meshes must still round-trip cleanly
  const mat = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 12.5, -3.25, 99, 1]);
  const b64 = Buffer.from(mat.buffer).toString('base64');
  const reversedOrder = {
    effects: {
      e1: {
        meshes: [{ positions: [1, 2, 3, 4, 5, 6, 7, 8, 9], uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2] }],
      },
    },
    motion: { groups: { '0': { first: 0, length: 1 } }, tracks: { Bone01: b64 } },
    meshes: [{ positions: [10, 20, 30, 40, 50, 60, 70, 80, 90], indices: [0, 1, 2] }],
  };
  const rt = decodeBinaryMesh(encodeBinaryMesh(reversedOrder));
  assert.deepEqual(Array.from(rt.meshes[0].positions), [10, 20, 30, 40, 50, 60, 70, 80, 90]);
  assert.deepEqual(Array.from(rt.effects.e1.meshes[0].positions), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(rt.motion.decoded.get('Bone01')[12], 12.5);
  assert.equal(rt.motion.decoded.get('Bone01')[13], -3.25);
  assert.equal(rt.motion.decoded.get('Bone01')[14], 99);
});

// ----------------------------------------------------------------------------
// 2. Stop decoding D3D pointer garbage as renderState + re-exported JSONs & ShotA.eff
// ----------------------------------------------------------------------------
test('Batch D #2: decodeRenderState ignores pointer garbage and all re-exported JSONs & ShotA.eff are clean', () => {
  // Pointer-looking bytes that previously fooled isValidFlagsChunk()
  const samples = [
    new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0]),       // az_010_arm.bsc (faked D3DCULL_NONE)
    new Uint8Array([0, 0, 4, 0, 0, 0, 6, 0]),       // az_050_body.bsc (faked INVSRCCOLOR)
    new Uint8Array([0, 0, 0, 0, 0, 255, 0, 0]),     // az_100_body.bsc (faked alphaTestRef=255)
    new Uint8Array([0, 1, 5, 6, 0, 106, 0, 0]),     // tpk_230.bsc (faked alphaBlend+alphaTest)
    new Uint8Array([204, 204, 204, 204, 204, 204]), // 0xCCCCCCCC MSVC debug fill
  ];
  for (const raw of samples) {
    const rs0 = decodeRenderState(raw, { flags: 0 });
    assert.deepEqual(rs0, {
      cullMode: D3DCULL.CCW,
      alphaBlendEnable: false,
      srcBlend: D3DBLEND.ONE,
      destBlend: D3DBLEND.ZERO,
      zWriteEnable: true,
      alphaTestEnable: false,
      alphaTestRef: 0,
      alphaFunc: 0,
      lighting: 0,
      materialFlags: 0,
    });
    const rs1 = decodeRenderState(raw, { flags: 1 });
    assert.equal(rs1.cullMode, D3DCULL.CCW);
    assert.equal(rs1.alphaBlendEnable, true);
    assert.equal(rs1.srcBlend, D3DBLEND.SRCALPHA);
    assert.equal(rs1.destBlend, D3DBLEND.INVSRCALPHA);
    assert.equal(rs1.zWriteEnable, false);
    assert.equal(rs1.alphaTestEnable, false);
  }

  // Direct binary decoders on formerly pointer-corrupted native files
  if (fs.existsSync(path.join(CLIENT, 'data/models/az_010_arm.bsc'))) {
    const azArm = decodeBscGeometry(fs.readFileSync(path.join(CLIENT, 'data/models/az_010_arm.bsc')));
    for (const m of azArm.meshes) {
      assert.equal(m.renderState.cullMode, D3DCULL.CCW);
      assert.equal(m.renderState.alphaBlendEnable, false);
      assert.equal(m.renderState.alphaTestEnable, false);
    }
    const moongateFlu = decodeObjGeometry(fs.readFileSync(path.join(CLIENT, 'data/maps/moongate/0000.flu')));
    assert.equal(moongateFlu.meshes[0].renderState.srcBlend, D3DBLEND.SRCALPHA);
    assert.equal(moongateFlu.meshes[0].renderState.destBlend, D3DBLEND.INVSRCALPHA);
  }

  // Re-exported stale/corrupted JSONs have complete fields and canonical renderState
  const checkedJsonFiles = [
    'data--maps--planet01_dun01--0000.json',
    'data--models--hs_000-posed.json',
    'data--models--hs_000-motion.json',
    'data--models--aura_010.json',
    'data--models--mini_018.json',
    'data--models--az_100_body.json',
    'transformed--tpk_200.json',
    'sector-planet05_mon01.json',
  ];
  for (const fn of checkedJsonFiles) {
    const doc = readJson(fn);
    assert.ok(doc.meshes.length > 0, `${fn} should have meshes`);
    for (const m of doc.meshes) {
      assert.ok(Array.isArray(m.colors), `${fn} missing colors`);
      assert.ok(Array.isArray(m.uvs2), `${fn} missing uvs2`);
      assert.ok(Number.isInteger(m.materialFlags), `${fn} missing materialFlags`);
      assert.ok(m.renderState && typeof m.renderState === 'object', `${fn} missing renderState`);
      const ab = m.materialFlags === 1;
      const at = m.materialFlags === 2;
      assert.equal(m.renderState.cullMode, 3, `${fn}:${m.name} cullMode`);
      assert.equal(m.renderState.alphaBlendEnable, ab, `${fn}:${m.name} alphaBlendEnable`);
      assert.equal(m.renderState.alphaTestEnable, at, `${fn}:${m.name} alphaTestEnable`);
      assert.equal(m.renderState.zWriteEnable, !ab, `${fn}:${m.name} zWriteEnable`);
      assert.equal(m.renderState.srcBlend, ab ? 5 : 1, `${fn}:${m.name} srcBlend`);
      assert.equal(m.renderState.destBlend, ab ? 6 : 0, `${fn}:${m.name} destBlend`);
      assert.equal(m.renderState.alphaTestRef, at ? 128 : 0, `${fn}:${m.name} alphaTestRef`);
    }
  }
  const battleFluids3 = readJson('battle-fluids-3.json');
  assert.equal(battleFluids3[0].meshes[0].renderState.srcBlend, 5);
  assert.equal(battleFluids3[0].meshes[0].renderState.destBlend, 6);

  // ShotA.eff (effectId 51) is exported cleanly in both sector-effects.json and sector-bullet-effects.json
  for (const effFile of ['sector-effects.json', 'sector-bullet-effects.json']) {
    const effDoc = readJson(effFile);
    assert.deepEqual(effDoc.unreadableEffects, [], `${effFile} should have zero unreadable effects`);
    const shotA = effDoc.effects['51'];
    assert.ok(shotA, `${effFile} must include effectId 51 (ShotA.eff)`);
    assert.equal(shotA.frameCount, 6);
    assert.equal(shotA.settings.length, 6);
    for (const row of shotA.settings) {
      assert.ok(row.slice(0, 5).every(Number.isFinite), `${effFile} ShotA.eff frame settings must be finite`);
    }
    // Frame 0 NaN scales sanitized to 0.0 (alpha is already 0.0)
    assert.deepEqual(shotA.settings[0].slice(0, 4), [0, 0, 0, 0]);
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'web/assets/ui/effect--shota-0.png')), true);
  assert.equal(fs.existsSync(path.join(ROOT, 'web/assets/ui-webp/effect--shota-0.webp')), true);
});

// ----------------------------------------------------------------------------
// 3. Drop GPU leaks (sector.js caches & shares drop templates per item type)
// ----------------------------------------------------------------------------
test('Batch D #3: sector.js caches ground drop templates per type instead of leaking geometries/materials per spawn', () => {
  const src = fs.readFileSync(path.join(ROOT, 'web/src/sector.js'), 'utf8');
  assert.match(src, /dropTemplates\s*=\s*new Map\(\)/, 'sector.js must maintain a dropTemplates cache');
  assert.match(src, /function loadDropTemplate\(type,data\)/, 'sector.js must define loadDropTemplate');
  assert.match(src, /const template=await loadDropTemplate\(item\.type,data\)/, 'placeDrop must reuse cached drop template');
  assert.doesNotMatch(src, /async function placeDrop[\s\S]*?const node=await object\(data\)/, 'placeDrop must not allocate new BufferGeometry/Material per drop');
});

// ----------------------------------------------------------------------------
// 4. Effect CDN URLs (sector-effects.js & sector-projectiles.js)
// ----------------------------------------------------------------------------
test('Batch D #4: createSectorEffects and createEnemyProjectileView resolve effect image URLs through assetBaseUrl CDN', async () => {
  const prevBase = getAssetBaseUrl();
  const originalLoadAsync = THREE.TextureLoader.prototype.loadAsync;
  const loadedUrls = [];
  THREE.TextureLoader.prototype.loadAsync = async function (url) {
    loadedUrls.push(url);
    return new THREE.Texture();
  };

  try {
    setAssetBaseUrl('https://cdn.bots.example');
    const tinyTrack = Buffer.from(new Float32Array(16).buffer).toString('base64');
    const fakeEffect = {
      frameCount: 1,
      matrixAnimated: false,
      additive: true,
      settings: [[1, 1, 1, 1, 0, 0]],
      images: [{ url: '/assets/ui/effect--shota-0.png', width: 64, height: 64 }],
      meshes: [{ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], uvs: [0, 0, 1, 0, 0, 1], indices: [0, 1, 2], track: tinyTrack }],
    };

    const world = new THREE.Group();
    const camera = new THREE.PerspectiveCamera();
    const geometries = new Set();
    const materials = new Set();
    const textures = new Set();

    const fx = await createSectorEffects({
      assets: { actors: {}, effects: { '51': fakeEffect } },
      world,
      camera,
      geometries,
      materials,
      textures,
      isDisposed: () => false,
    });
    fx.dispose();

    const proj = await createEnemyProjectileView({
      assets: { effects: { '202': { ...fakeEffect, images: [{ url: '/assets/ui/effect--bullet01-0.png', width: 64, height: 64 }] } }, bullets: {} },
      bulletMeshes: {},
      world,
      camera,
      geometries,
      materials,
      textures,
      isDisposed: () => false,
      loadTexture: async () => null,
    });
    proj.dispose();

    assert.deepEqual(loadedUrls, [
      'https://cdn.bots.example/assets/ui/effect--shota-0.png',
      'https://cdn.bots.example/assets/ui/effect--bullet01-0.png',
    ]);
  } finally {
    THREE.TextureLoader.prototype.loadAsync = originalLoadAsync;
    setAssetBaseUrl(prevBase);
  }
});

// ----------------------------------------------------------------------------
// 5. Fluid stencil wrap-around (native-geometry.js & sector.js)
// ----------------------------------------------------------------------------
test('Batch D #5: fluid stencil deduplication assigns unique non-wrapping 1..255 stencil refs for >8 layers', () => {
  const recordHex = '00'.repeat(80);
  const identity = new THREE.Matrix4().toArray();
  const seen = new Set();
  // battle-fluids-8.json has 153 layers; verify 0..254 are all unique and non-zero
  for (let layerIndex = 0; layerIndex < 255; layerIndex++) {
    const opts = sectorFluidMaterialOptions(
      { recordHex, matrix: identity },
      { rule: 0, mapId: 8, layerIndex, dedupeOverlap: true },
      THREE,
    );
    assert.equal(opts.stencilWrite, true);
    assert.equal(opts.stencilRef, layerIndex + 1);
    assert.equal(opts.stencilFuncMask, 0xff);
    assert.equal(opts.stencilWriteMask, 0xff);
    assert.equal(opts.stencilFunc, THREE.NotEqualStencilFunc);
    assert.equal(opts.stencilZPass, THREE.ReplaceStencilOp);
    assert.equal(seen.has(opts.stencilRef), false, `stencilRef collision at layerIndex=${layerIndex}`);
    seen.add(opts.stencilRef);
  }
  // Explicitly verify layer 0 and layer 8 no longer collide (the old 1 << (layerIndex & 7) bug)
  const l0 = sectorFluidMaterialOptions({ recordHex, matrix: identity }, { rule: 0, mapId: 2, layerIndex: 0, dedupeOverlap: true }, THREE);
  const l8 = sectorFluidMaterialOptions({ recordHex, matrix: identity }, { rule: 0, mapId: 2, layerIndex: 8, dedupeOverlap: true }, THREE);
  assert.notEqual(l0.stencilRef, l8.stencilRef);
});

// ----------------------------------------------------------------------------
// 6. Shared NPC material mutation (native-geometry.js & sector.js)
// ----------------------------------------------------------------------------
test('Batch D #6: cloneNativeActorMaterial isolates NPC style/tint/alpha uniforms and shader hooks from shared templates', () => {
  const template = new THREE.MeshBasicMaterial({ transparent: false, blending: THREE.NoBlending });
  applyNativeActorLighting(template);

  const npcA = cloneNativeActorMaterial(template);
  const npcB = cloneNativeActorMaterial(template);

  // Compile shader hooks to verify each clone binds its OWN uniform object, not template's closure
  const shaderT = { vertexShader: '#include <color_vertex>', fragmentShader: '#include <map_fragment>\n#include <color_fragment>', uniforms: {} };
  const shaderA = { vertexShader: '#include <color_vertex>', fragmentShader: '#include <map_fragment>\n#include <color_fragment>', uniforms: {} };
  const shaderB = { vertexShader: '#include <color_vertex>', fragmentShader: '#include <map_fragment>\n#include <color_fragment>', uniforms: {} };
  template.onBeforeCompile(shaderT);
  npcA.onBeforeCompile(shaderA);
  npcB.onBeforeCompile(shaderB);

  assert.strictEqual(shaderA.uniforms.nativeStyle, npcA.userData.nativeStyle);
  assert.strictEqual(shaderB.uniforms.nativeStyle, npcB.userData.nativeStyle);
  assert.notStrictEqual(shaderA.uniforms.nativeStyle, shaderT.uniforms.nativeStyle);
  assert.notStrictEqual(shaderA.uniforms.nativeStyle, shaderB.uniforms.nativeStyle);

  // Mutating npcA (e.g. column 69 invert or column 57 height fade) must not affect template or npcB
  setNativeNpcStyle(npcA, { mode: 'invert', alpha: 0.4 });
  assert.equal(npcA.userData.nativeStyle.value, 2);
  assert.equal(npcA.userData.nativeAlpha.value, 0.4);
  assert.equal(npcA.transparent, true);
  assert.equal(npcA.blending, THREE.NormalBlending);

  assert.equal(template.userData.nativeStyle.value, 0);
  assert.equal(template.userData.nativeAlpha.value, 1);
  assert.equal(template.transparent, false);
  assert.equal(template.blending, THREE.NoBlending);

  assert.equal(npcB.userData.nativeStyle.value, 0);
  assert.equal(npcB.userData.nativeAlpha.value, 1);
  assert.equal(npcB.transparent, false);

  // Verify sector.js uses cloneMonsterParts(..., npcStyleActive(definition)) for both spawns and rebirths
  const src = fs.readFileSync(path.join(ROOT, 'web/src/sector.js'), 'utf8');
  assert.match(src, /cloneMonsterParts\(\[\.\.\.parts\],npcStyleActive\(definition\)\)/);
  assert.match(src, /disposeMonsterOwnedMaterials\(monster\)/);
  assert.match(src, /if\(active\)ensureMonsterOwnedMaterials\(monster\)/);
});

// ----------------------------------------------------------------------------
// 7. customProgramCacheKey on all onBeforeCompile materials
// ----------------------------------------------------------------------------
test('Batch D #7: installPreviewPartMaterialMode and every onBeforeCompile hook sets customProgramCacheKey', () => {
  const flashMat = new THREE.MeshBasicMaterial();
  installPreviewPartMaterialMode(flashMat, FLASHING_PART_MODE, { value: 1 });
  assert.equal(typeof flashMat.customProgramCacheKey, 'function');
  assert.equal(flashMat.customProgramCacheKey(), 'bots-preview-part-material-mode');

  const tintMat = new THREE.MeshBasicMaterial();
  installPreviewPartMaterialMode(tintMat, TINTED_PART_MODE, { value: 0 });
  assert.equal(tintMat.customProgramCacheKey(), 'bots-preview-part-material-mode');

  const plainMat = new THREE.MeshBasicMaterial();
  const defaultKey = plainMat.customProgramCacheKey();
  installPreviewPartMaterialMode(plainMat, 0, { value: 0 });
  assert.equal(plainMat.customProgramCacheKey(), defaultKey);
  assert.notEqual(flashMat.customProgramCacheKey(), defaultKey);

  // Static audit: every file in web/src/*.js that assigns `.onBeforeCompile =` also assigns `.customProgramCacheKey =`
  const srcDir = path.join(ROOT, 'web/src');
  for (const name of fs.readdirSync(srcDir)) {
    if (!name.endsWith('.js')) continue;
    const text = fs.readFileSync(path.join(srcDir, name), 'utf8');
    if (/\.onBeforeCompile\s*=/.test(text)) {
      assert.match(text, /\.customProgramCacheKey\s*=/, `${name} sets onBeforeCompile without customProgramCacheKey`);
    }
  }
});

// ----------------------------------------------------------------------------
// 8. Suspended-AudioContext WAV waste + spectator 3D audio
// ----------------------------------------------------------------------------
test('Batch D #8a: suspended AudioContext never fetches or decodes BGM WAVs before user unlock', async () => {
  const context = new MockAudioContext();
  context.state = 'suspended';
  const fetched = [];
  const streamed = [];
  const engine = new NativeAudioEngine({
    audioContext: context,
    streamBgm: true,
    createAudioElement: url => {
      streamed.push(url);
      return {
        loop: false,
        preload: 'none',
        volume: 1,
        play: async () => {},
        pause: () => {},
        load: () => {},
      };
    },
    fetchFn: async url => {
      fetched.push(url);
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    },
  });

  try {
    // Transition while suspended: must record pending track with ZERO WAV fetches and ZERO decodeAudioData calls
    await engine.bgmManager.transition('login');
    assert.equal(engine.bgmManager.currentState, 'login');
    assert.equal(engine.bgmManager.played, false);
    assert.deepEqual(fetched, [], 'suspended AudioContext must not fetch WAV BGM');
    assert.deepEqual(streamed, [], 'suspended AudioContext must not start streaming before running');

    // User gesture unlocks context -> startPendingBgm() starts compressed MP3 stream with still ZERO WAV fetches
    engine.unlock();
    await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(context.state, 'running');
    assert.deepEqual(streamed, ['/assets/audio/bgm_login.mp3']);
    assert.deepEqual(fetched, [], 'unlocking with streamBgm enabled must stream MP3 without ever fetching WAV');
    assert.equal(engine.bgmManager.played, true);
  } finally {
    engine.dispose();
  }
});

test('Batch D #8b: spectator 3D audio uses observed teammate position for both queueing distance attenuation and stereo pan', async () => {
  const localCorpse = { slot: 0, x: 0, y: 0, z: 0, dead: true, hp: 0 };
  const teammate = { slot: 1, x: 3200, y: 10, z: 0, dead: false, hp: 500 };

  // Alive local player hears from localPos
  assert.deepEqual(
    resolveSectorAudioListener({ localSlot: 0, observedSlot: 0, localDead: false, players: [localCorpse, teammate], localPos: localCorpse }),
    { x: 0, y: 0, z: 0 },
  );

  // Dead local player spectating teammate hears from teammate's position (even on the first tick before observedSlot updates)
  const specListener = resolveSectorAudioListener({
    localSlot: 0,
    observedSlot: 0,
    localDead: true,
    players: [localCorpse, teammate],
    localPos: localCorpse,
  });
  assert.deepEqual(specListener, { x: 3200, y: 10, z: 0 });

  // End-to-end NativeAudioEngine positional attenuation check:
  // Sound emitted next to distant spectated teammate (>2500 units from dead local corpse) must be audible (~full volume),
  // whereas sound next to dead local corpse must be attenuated to silence.
  const context = new MockAudioContext();
  const engine = new NativeAudioEngine({
    audioContext: context,
    preferCompressedSfx: false,
    fetchFn: async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(16) }),
  });
  const played = [];
  engine.playGameSound = async (soundId, opts) => {
    played.push({ soundId, ...opts });
    return {};
  };
  try {
    // Sound 10 next to teammate (3210, 10, 0) & sound 11 next to dead corpse (0, 0, 0)
    engine.queuePositionalGameSound(10, { x: 3210, y: 10, z: 0 }, specListener);
    engine.queuePositionalGameSound(11, { x: 0, y: 0, z: 0 }, specListener);
    engine.updateFrame(specListener);

    const nearTeammate = played.find(p => p.soundId === 10);
    const nearCorpse = played.find(p => p.soundId === 11);
    assert.ok(nearTeammate, 'sound next to spectated teammate must play');
    assert.ok(nearTeammate.volume > 0.9, `expected near-full volume near spectated teammate, got ${nearTeammate.volume}`);
    assert.ok(Math.abs(nearTeammate.pan) < 0.05, `expected centered pan near spectated teammate, got ${nearTeammate.pan}`);
    assert.ok(nearCorpse && nearCorpse.volume < 0.05, `sound near distant dead corpse must be heavily attenuated, got ${nearCorpse?.volume}`);
    assert.equal(nearCorpse.pan, -1, 'sound at dead corpse to the left of spectated teammate must pan hard left');

    // Beyond MAX_AUDIO_DISTANCE (10000u), dead-corpse sound is culled completely while teammate sound still plays near full volume
    played.length = 0;
    const farListener = resolveSectorAudioListener({
      localSlot: 0,
      observedSlot: 1,
      localDead: true,
      players: [localCorpse, { ...teammate, x: 11000 }],
      localPos: localCorpse,
    });
    engine.queuePositionalGameSound(10, { x: 11005, y: 10, z: 0 }, farListener);
    engine.queuePositionalGameSound(11, { x: 0, y: 0, z: 0 }, farListener);
    engine.updateFrame(farListener);
    assert.equal(played.length, 1);
    assert.equal(played[0].soundId, 10);
    assert.ok(played[0].volume > 0.95);
  } finally {
    engine.dispose();
  }
});
