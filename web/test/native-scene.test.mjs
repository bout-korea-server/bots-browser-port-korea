import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  NATIVE_ENV_CLOC_PRESETS,
  NATIVE_CAMERA_CONFIG,
  decodeEnvClocScript,
  NativeSectorCameraTracker,
  decodeValResource,
  decodeFluResource,
  NATIVE_EMITTER_DIVISOR,
  NATIVE_EMITTER_HALF,
  emitterSpreadChannel,
  emitterSignedRange,
  emitterBoundLerp,
  nativeFloat3Dot,
  orderEmitterPayloadsByMetric,
  NATIVE_SCENE_LIGHTING
} from '../src/native-scene.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');

test('NATIVE_ENV_CLOC_PRESETS contains 12 verified presets matching env_cloc.sys', () => {
  assert.equal(NATIVE_ENV_CLOC_PRESETS.length, 12);

  // Preset 0: Standard gameplay
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[0], [0.0, 450.0, -600.0]);
  // Distance = sqrt(450^2 + (-600)^2) = 750.0
  const dist0 = Math.hypot(NATIVE_ENV_CLOC_PRESETS[0][1], NATIVE_ENV_CLOC_PRESETS[0][2]);
  assert.equal(dist0, 750.0);
  assert.equal(dist0, NATIVE_CAMERA_CONFIG.DEFAULT_DISTANCE);

  // Pitch angle = atan2(450, 600) = 0.6435011... rad (36.87 deg)
  const pitch0 = Math.atan2(NATIVE_ENV_CLOC_PRESETS[0][1], -NATIVE_ENV_CLOC_PRESETS[0][2]);
  assert.ok(Math.abs(pitch0 - NATIVE_CAMERA_CONFIG.DEFAULT_PITCH_RAD) < 1e-6);

  // Presets 1..11
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[1], [-150.0, 250.0, -250.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[2], [0.0, 250.0, -250.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[3], [150.0, 250.0, -250.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[4], [-250.0, 500.0, -500.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[5], [0.0, 500.0, -500.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[6], [250.0, 500.0, -500.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[7], [-500.0, 750.0, -750.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[8], [0.0, 750.0, -750.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[9], [500.0, 750.0, -750.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[10], [0.0, 700.0, -100.0]);
  assert.deepEqual(NATIVE_ENV_CLOC_PRESETS[11], [0.0, 1800.0, -2500.0]);
});

test('decodeEnvClocScript decodes real Bots/script/env_cloc.sys', t => {
  const filePath = path.join(ROOT_DIR, 'Bots/script/env_cloc.sys');
  if (!fs.existsSync(filePath)) return t.skip('raw native env_cloc.sys not bundled');
  const buffer = fs.readFileSync(filePath);
  assert.equal(buffer.length, 326);

  const presets = decodeEnvClocScript(buffer);
  assert.equal(presets.length, 12);
  for (let i = 0; i < 12; i++) {
    assert.deepEqual(presets[i], NATIVE_ENV_CLOC_PRESETS[i]);
  }
});

test('decodeEnvClocScript rejects invalid or truncated headers', () => {
  // Truncated header
  assert.throws(() => decodeEnvClocScript(new Uint8Array(4)), /Truncated env_cloc header/);

  // Invalid codeType !== 1
  const invalidHeader = new Uint8Array(12);
  const view = new DataView(invalidHeader.buffer);
  view.setUint32(0, 99, true); // codeType 99
  view.setUint32(4, 4, true);
  assert.throws(() => decodeEnvClocScript(invalidHeader), /Unexpected env_cloc codeType: 99/);

  // Truncated payload
  view.setUint32(0, 1, true);
  view.setUint32(4, 100, true); // declared 100 bytes, only 4 provided
  assert.throws(() => decodeEnvClocScript(invalidHeader), /env_cloc payload truncated/);
});

test('NATIVE_CAMERA_CONFIG constants match native Direct3D parameters', () => {
  // 45 degrees in radians = PI / 4 = 0.785398...
  assert.ok(Math.abs(NATIVE_CAMERA_CONFIG.FOV_Y_RAD - Math.PI / 4) < 1e-6);
  assert.equal(NATIVE_CAMERA_CONFIG.NEAR_PLANE, 10.0);
  assert.equal(NATIVE_CAMERA_CONFIG.FAR_PLANE, 10000.0);
  assert.equal(NATIVE_CAMERA_CONFIG.SMOOTH_LAG_STEP_Y, 20.0);
  assert.equal(NATIVE_CAMERA_CONFIG.DEFAULT_TARGET_OFFSET_Y, 65.0);
});

test('NativeSectorCameraTracker mode 0 tracks player instantaneously', () => {
  const tracker = new NativeSectorCameraTracker({
    presetIndex: 0,
    mode: NATIVE_CAMERA_CONFIG.TRACKING_MODE_INSTANT
  });

  const state1 = tracker.update({ x: 100, y: 50, z: 200 });
  assert.equal(state1.eye.x, 100);
  assert.equal(state1.eye.y, 500); // 50 + 450
  assert.equal(state1.eye.z, -400); // 200 + (-600)
  assert.equal(state1.target.x, 100);
  assert.equal(state1.target.y, 50);
  assert.equal(state1.target.z, 200);

  const state2 = tracker.update({ x: -200, y: 150, z: -50 });
  assert.equal(state2.eye.x, -200);
  assert.equal(state2.eye.y, 600); // 150 + 450
  assert.equal(state2.eye.z, -650); // -50 + (-600)
});

test('NativeSectorCameraTracker mode 1/2 applies smooth 20-unit Y-lag', () => {
  const tracker = new NativeSectorCameraTracker({
    presetIndex: 0,
    mode: NATIVE_CAMERA_CONFIG.TRACKING_MODE_SMOOTH_1,
    stepY: 20.0
  });

  // Start at y=0, eye.y starts at 450
  tracker.update({ x: 0, y: 0, z: 0 });
  assert.equal(tracker.eye.y, 450.0);
  assert.equal(tracker.target.y, 0.0);

  // Player jumps to y=50 (targetEyeY = 500)
  // Step 1: 450 + 20 = 470
  tracker.update({ x: 0, y: 50, z: 0 });
  assert.equal(tracker.eye.y, 470.0);
  assert.equal(tracker.target.y, 20.0); // Synchronized target = eye - offset

  // Step 2: 470 + 20 = 490
  tracker.update({ x: 0, y: 50, z: 0 });
  assert.equal(tracker.eye.y, 490.0);
  assert.equal(tracker.target.y, 40.0);

  // Step 3: reaches 500 and clamps exactly to targetEyeY
  tracker.update({ x: 0, y: 50, z: 0 });
  assert.equal(tracker.eye.y, 500.0);
  assert.equal(tracker.target.y, 50.0);

  // Player drops back to y=0 (targetEyeY = 450)
  // Step down: 500 - 20 = 480
  tracker.update({ x: 0, y: 0, z: 0 });
  assert.equal(tracker.eye.y, 480.0);
  assert.equal(tracker.target.y, 30.0);

  // Step down: 480 - 20 = 460
  tracker.update({ x: 0, y: 0, z: 0 });
  assert.equal(tracker.eye.y, 460.0);
  assert.equal(tracker.target.y, 10.0);

  // Step down: reaches 450
  tracker.update({ x: 0, y: 0, z: 0 });
  assert.equal(tracker.eye.y, 450.0);
  assert.equal(tracker.target.y, 0.0);
});

test('NativeSectorCameraTracker native mode (0x44b410) lags climbs smoothly and tracks falls immediately', () => {
  const tracker = new NativeSectorCameraTracker({
    presetIndex: 0,
    mode: NATIVE_CAMERA_CONFIG.TRACKING_MODE_NATIVE
  });

  tracker.update({ x: 0, y: 300, z: 0 }, { snap: true });
  assert.equal(tracker.eye.y, 750.0);
  assert.equal(tracker.target.y, 300.0);

  // Upward step >= 5.0 uses smooth 20-unit Y-lag (modes 1/2)
  assert.equal(tracker.resolveTrackingMode({ x: 0, y: 305, z: 0 }), NATIVE_CAMERA_CONFIG.TRACKING_MODE_SMOOTH_1);
  assert.equal(tracker.resolveTrackingMode({ x: 0, y: 364, z: 0 }), NATIVE_CAMERA_CONFIG.TRACKING_MODE_SMOOTH_2);
  tracker.update({ x: 0, y: 364, z: 0 });
  assert.equal(tracker.eye.y, 770.0);
  assert.equal(tracker.target.y, 320.0);

  // Falling downward (diffY < 5.0) switches to mode 0 so steep falls never lag behind
  assert.equal(tracker.resolveTrackingMode({ x: 0, y: 263.11, z: 0 }), NATIVE_CAMERA_CONFIG.TRACKING_MODE_INSTANT);
  tracker.update({ x: 0, y: 263.11, z: 0 });
  assert.ok(Math.abs(tracker.target.y - 263.11) < 1e-6);
  tracker.update({ x: 0, y: 206.22, z: 0 });
  assert.ok(Math.abs(tracker.target.y - 206.22) < 1e-6);
});

test('NativeSectorCameraTracker enforces floor clamp at offset.y and updates target', () => {
  const tracker = new NativeSectorCameraTracker({
    presetIndex: 0,
    mode: NATIVE_CAMERA_CONFIG.TRACKING_MODE_INSTANT
  });

  // Player falls below ground to y = -100
  // Target would be -100 + 450 = 350, but native code clamps eye.y >= offset.y (450)
  tracker.update({ x: 0, y: -100, z: 0 });
  assert.equal(tracker.eye.y, 450.0);
  assert.equal(tracker.target.y, 0.0); // 450.0 - 450.0 = 0.0
});

test('NativeSectorCameraTracker clamps eye.x within map horizontal bounds and updates target.x', () => {
  const tracker = new NativeSectorCameraTracker({
    presetIndex: 0,
    bounds: { minX: -2000, maxX: 2000, marginX: 100 }
  });

  // Allowed eye.x range: [-1900, 1900]
  tracker.update({ x: -2500, y: 0, z: 0 });
  assert.equal(tracker.eye.x, -1900.0);
  assert.equal(tracker.target.x, -1900.0); // -1900.0 - 0.0 = -1900.0

  tracker.update({ x: 2500, y: 0, z: 0 });
  assert.equal(tracker.eye.x, 1900.0);
  assert.equal(tracker.target.x, 1900.0);

  tracker.update({ x: 0, y: 0, z: 0 });
  assert.equal(tracker.eye.x, 0.0);
  assert.equal(tracker.target.x, 0.0);
});

test('NativeSectorCameraTracker setPreset and setCustomOffset', () => {
  const tracker = new NativeSectorCameraTracker();
  tracker.setPreset(1);
  assert.equal(tracker.presetIndex, 1);
  assert.deepEqual([tracker.offset.x, tracker.offset.y, tracker.offset.z], [-150.0, 250.0, -250.0]);

  assert.throws(() => tracker.setPreset(-1), /Invalid camera preset index/);
  assert.throws(() => tracker.setPreset(12), /Invalid camera preset index/);

  tracker.setCustomOffset(10, 20, 30);
  assert.deepEqual([tracker.offset.x, tracker.offset.y, tracker.offset.z], [10, 20, 30]);
});

test('NativeSectorCameraTracker applyToThreeCamera sets position and lookAt', () => {
  const tracker = new NativeSectorCameraTracker({ presetIndex: 0, mode: 0 });
  tracker.update({ x: 100, y: 20, z: 50 });

  const mockCamera = {
    position: { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; } },
    target: { x: 0, y: 0, z: 0 },
    lookAt(x, y, z) { this.target = { x, y, z }; },
    matrixWorldUpdated: false,
    updateMatrixWorld() { this.matrixWorldUpdated = true; }
  };

  tracker.applyToThreeCamera(mockCamera);

  // In D3D coords: eye = (100 + 0, 20 + 450, 50 - 600) = (100, 470, -550)
  // In Three.js coords (Z inverted): position = (100, 470, 550)
  assert.equal(mockCamera.position.x, 100);
  assert.equal(mockCamera.position.y, 470);
  assert.equal(mockCamera.position.z, 550);

  // Target = (100, 20 + 65, -50) = (100, 85, -50)
  assert.equal(mockCamera.target.x, 100);
  assert.equal(mockCamera.target.y, 85);
  assert.equal(mockCamera.target.z, -50);
  assert.equal(mockCamera.matrixWorldUpdated, true);
});

test('sector.js steps cameraTracker on the 30 Hz simulation tick instead of every rAF render frame', () => {
  const sectorSrc = fs.readFileSync(path.join(ROOT_DIR, 'web/src/sector.js'), 'utf8');
  const advanceStart = sectorSrc.indexOf('function advanceSimulation(now)');
  const renderStart = sectorSrc.indexOf('function renderFrame(now)');
  const advanceBody = sectorSrc.slice(advanceStart, renderStart);
  const renderBody = sectorSrc.slice(renderStart, sectorSrc.indexOf('function animate(now)'));
  assert.ok(advanceBody.includes('updateObservedCamera(false)'), '30 Hz simulation loop steps camera Y-lag');
  assert.equal(renderBody.includes('cameraTracker?.update('), false, 'renderFrame must not step camera Y-lag on high-Hz frames');
});

test('decodeValResource parses real planet01_dun01/0000.val', t => {
  const filePath = path.join(ROOT_DIR, 'Bots/data/maps/planet01_dun01/0000.val');
  if (!fs.existsSync(filePath)) return t.skip('raw native VAL file not bundled');
  const buffer = fs.readFileSync(filePath);
  assert.equal(buffer.length, 543);

  const val = decodeValResource(buffer);
  assert.equal(val.format, 'VAL');
  assert.equal(val.meshCount, 0);
  assert.equal(val.refCount, 2);
  assert.equal(val.volumes.length, 2);

  // Volume 0
  const v0 = val.volumes[0];
  assert.equal(v0.pointCount, 8);
  assert.equal(v0.planeCount, 4);
  assert.equal(v0.points.length, 8);
  assert.equal(v0.planes.length, 4);
  assert.ok(Math.abs(v0.height - 13.7269878) < 1e-4);

  // Volume 1
  const v1 = val.volumes[1];
  assert.equal(v1.pointCount, 8);
  assert.equal(v1.planeCount, 4);
  assert.equal(v1.points.length, 8);
  assert.equal(v1.planes.length, 4);
  assert.ok(Math.abs(v1.height - 13.7269878) < 1e-4);
});

test('decodeValResource fails closed on truncated buffer', () => {
  assert.throws(() => decodeValResource(new Uint8Array(20)), /Truncated 54-byte VAL header/);
});

test('decodeFluResource parses real base_highland/0000.flu', t => {
  const filePath = path.join(ROOT_DIR, 'Bots/data/maps/base_highland/0000.flu');
  if (!fs.existsSync(filePath)) return t.skip('raw native FLU file not bundled');
  const buffer = fs.readFileSync(filePath);

  const flu = decodeFluResource(buffer);
  assert.equal(flu.format, 'FLU');
  assert.equal(flu.meshCount, 2);
  assert.equal(flu.materialCount, 1);
  assert.equal(flu.boneCount, 2);
  assert.equal(flu.meshes.length, 2);
  assert.equal(flu.meshes[0].name, 'Bone01');
  assert.equal(flu.meshes[1].name, 'Bone02');
  assert.ok(flu.meshes[0].uvs2.length > 0);
});

test('decodeValResource parses full meshes and materials in moongate/0000.val', t => {
  const filePath = path.join(ROOT_DIR, 'Bots/data/maps/moongate/0000.val');
  if (!fs.existsSync(filePath)) return t.skip('raw native VAL file not bundled');
  const buffer = fs.readFileSync(filePath);
  assert.equal(buffer.length, 163990);

  const val = decodeValResource(buffer);
  assert.equal(val.format, 'VAL');
  assert.equal(val.meshCount, 135);
  assert.equal(val.materialCount, 12);
  assert.equal(val.refCount, 25);
  assert.equal(val.volumes.length, 25);
  assert.equal(val.materials.length, 12);
  assert.equal(val.meshes.length, 135);

  const m0 = val.meshes[0];
  assert.equal(m0.vertexCount, 4);
  assert.equal(m0.indexCount, 6);
  assert.equal(m0.positions.length, 12);
  assert.equal(m0.indices.length, 6);
});

test('decodeValResource parses VAL files with 0 materials (base_gvdoutpost/0000.val)', t => {
  const filePath = path.join(ROOT_DIR, 'Bots/data/maps/base_gvdoutpost/0000.val');
  if (!fs.existsSync(filePath)) return t.skip('raw native VAL file not bundled');
  const buffer = fs.readFileSync(filePath);

  const val = decodeValResource(buffer);
  assert.equal(val.format, 'VAL');
  assert.equal(val.meshCount, 8);
  assert.equal(val.materialCount, 0);
  assert.equal(val.refCount, 4);
  assert.equal(val.volumes.length, 4);
  assert.equal(val.meshes.length, 8);
  assert.equal(val.meshes[0].materialIndex, 0xffff);
});

test('decodeValResource cleanly decodes all 95 shipped client VAL files without trailing byte errors', t => {
  const mapsDir = path.join(ROOT_DIR, 'Bots/data/maps');
  if (!fs.existsSync(mapsDir)) return t.skip('raw native VAL files not bundled');
  let count = 0;
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full);
      else if (ent.name.endsWith('.val')) {
        const buf = fs.readFileSync(full);
        const decoded = decodeValResource(buf);
        assert.equal(decoded.format, 'VAL');
        count++;
      }
    }
  }
  walk(mapsDir);
  assert.equal(count, 95);
});

test('emitter channels use the FUN_00446120 sample formulas and the traced floats', () => {
  const divisor = Buffer.from('00007a44', 'hex').readFloatLE(0);
  const half = Buffer.from('00000040', 'hex').readFloatLE(0);
  assert.equal(divisor, NATIVE_EMITTER_DIVISOR);
  assert.equal(half, NATIVE_EMITTER_HALF);

  assert.ok(Math.abs(emitterSpreadChannel(0, 0.4, 0) - (-0.2)) < 1e-6);
  assert.ok(Math.abs(emitterSpreadChannel(500, 0.4, 0) - 0) < 1e-6);
  assert.ok(Math.abs(emitterSpreadChannel(1000, 0.4, 0) - 0.2) < 1e-6);
  assert.ok(Math.abs(emitterSpreadChannel(250, 0.4, 1) - 0.9) < 1e-6);

  assert.ok(Math.abs(emitterSignedRange(0, 3) - (-3)) < 1e-6);
  assert.ok(Math.abs(emitterSignedRange(500, 3) - 0) < 1e-6);
  assert.ok(Math.abs(emitterSignedRange(1000, 3) - 3) < 1e-6);

  assert.ok(Math.abs(emitterBoundLerp(0, 4, 1) - 1) < 1e-6);
  assert.ok(Math.abs(emitterBoundLerp(500, 4, 1) - 2.5) < 1e-6);
  assert.ok(Math.abs(emitterBoundLerp(1000, 4, 1) - 4) < 1e-6);
});

test('FUN_00447ad0 is a float3 dot product and the emitter swaps 10-dword payloads toward the larger metric', () => {
  assert.equal(nativeFloat3Dot([1, 2, 3], [4, 5, 6]), 32);

  const records = [
    { payload: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { payload: [5, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { payload: [3, 0, 0, 0, 0, 0, 0, 0, 0, 0] }
  ];
  const metrics = [1, 5, 3];
  const ordered = orderEmitterPayloadsByMetric(records, metrics);
  assert.deepEqual(ordered.map((payload) => payload[0]), [5, 3, 1]);
  assert.equal(records[0].payload[0], 1);
  assert.deepEqual(metrics, [1, 5, 3]);

  const tied = orderEmitterPayloadsByMetric([
    { payload: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    { payload: [2, 1, 0, 0, 0, 0, 0, 0, 0, 0] },
    { payload: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }
  ], [1, 1, 0]);
  assert.deepEqual(tied.map((payload) => payload[1]), [0, 1, 0]);

  const sector = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'assets/meshes/sector-0.json'), 'utf8'));
  const kindCounts = {};
  for (const instance of sector.scene.instances) {
    kindCounts[instance.kind] = (kindCounts[instance.kind] ?? 0) + 1;
  }
  assert.equal(kindCounts[2] ?? 0, 0);
  const sectorSource = fs.readFileSync(path.join(ROOT_DIR, 'web/src/sector.js'), 'utf8');
  assert.equal(sectorSource.includes('emitterSpreadChannel'), false);
  assert.equal(sectorSource.includes('orderEmitterPayloadsByMetric'), false);
  assert.equal(sectorSource.includes('computeFluidUvOffset'), false);
  assert.equal(sectorSource.includes('sortSceneTransparentObjects'), false);
});

test('NATIVE_SCENE_LIGHTING has verified ambient and normalized directional light', () => {
  assert.equal(NATIVE_SCENE_LIGHTING.AMBIENT.hex, 0x404040);
  assert.equal(NATIVE_SCENE_LIGHTING.AMBIENT.intensity, 0.25);
  assert.equal(NATIVE_SCENE_LIGHTING.AMBIENT.threeIntensity, 1.0);

  const dir = NATIVE_SCENE_LIGHTING.DIRECTIONAL.direction;
  const mag = Math.hypot(dir.x, dir.y, dir.z);
  // Normalization magnitude = 1.0
  assert.ok(Math.abs(mag - 1.0) < 1e-4);

  assert.equal(NATIVE_SCENE_LIGHTING.DIRECTIONAL.diffuse, 0xffffff);
  assert.equal(NATIVE_SCENE_LIGHTING.DIRECTIONAL.intensity, 1.0);
  assert.deepEqual(NATIVE_SCENE_LIGHTING.DIRECTIONAL.threePosition, { x: -100.0, y: 160.0, z: 60.0 });
});
