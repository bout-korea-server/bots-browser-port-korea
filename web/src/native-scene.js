/**
 * Native BOTS Scene Renderer, Camera Tracking, Scene Resource Kinds (VAL/FLU),
 * the +0x9d0 emitter update, and Native Lighting.
 *
 * Corroborated by bots.exe disassembly and decompilation:
 * - FUN_0044b4d0 (0x44b4d0): env_cloc.sys XOR 0xFF camera script loader and 12 presets.
 * - FUN_0044a390, FUN_0044a690, FUN_0044a800: Camera system initialization, LookAtLH,
 *   PerspectiveFovLH with 45 degree FOV (0x3f490fdb), near 10.0 (0x41200000), far 10000.0 (0x461c4000).
 * - FUN_005d4b90 (0x5d4b90 / 0x5d0870 / 0x5d0980): Sector camera tracking, mode 0 (instant)
 *   vs mode 1/2 (smooth Y-lag with 20.0 step per update), floor clamping and map bounds clamping.
 * - FUN_004b5d50 (0x4b5d50): MAP table 0 (OBJ, stride 97), table 1 (VAL, stride 77), table 2 (FLU, stride 80).
 * - FUN_004471b0 / FUN_00595e50: Sequential OBJ binary reader decoding VAL convex volumes and FLU animated meshes.
 * - FUN_00446120 (0x446120): +0x9d0 emitter update. Spawn channels divide the
 *   integer returned by FUN_00448610(1000) by the float at 0x9cd7c4. The
 *   0x448610 pseudocode is an MT19937 step and does not show that return.
 *   FUN_00447ad0 (0x447ad0) is the float3 dot product used when the update
 *   swaps the 10 dwords at record +0xc.
 * - Native lighting: D3DRS_AMBIENT (0x404040) and directional light vector (0.505, -0.808, 0.303).
 */

import { decodeObjGeometry } from './native-geometry.js';

/**
 * 12 Native camera vector presets recovered from Bots/script/env_cloc.sys.
 * Format per entry: [x, y, z] offset relative to player target position.
 */
export const NATIVE_ENV_CLOC_PRESETS = Object.freeze([
  Object.freeze([0.0, 450.0, -600.0]),      // Preset 0: Standard gameplay (Dist 750, Pitch 36.87 deg)
  Object.freeze([-150.0, 250.0, -250.0]),   // Preset 1: Low close-left
  Object.freeze([0.0, 250.0, -250.0]),      // Preset 2: Low close-center
  Object.freeze([150.0, 250.0, -250.0]),    // Preset 3: Low close-right
  Object.freeze([-250.0, 500.0, -500.0]),   // Preset 4: Medium-left
  Object.freeze([0.0, 500.0, -500.0]),      // Preset 5: Medium-center
  Object.freeze([250.0, 500.0, -500.0]),    // Preset 6: Medium-right
  Object.freeze([-500.0, 750.0, -750.0]),   // Preset 7: High far-left
  Object.freeze([0.0, 750.0, -750.0]),      // Preset 8: High far-center
  Object.freeze([500.0, 750.0, -750.0]),    // Preset 9: High far-right
  Object.freeze([0.0, 700.0, -100.0]),      // Preset 10: Top-down steep
  Object.freeze([0.0, 1800.0, -2500.0])     // Preset 11: Cinematic overview
]);

export const NATIVE_CAMERA_CONFIG = Object.freeze({
  RAD_PER_DEG: 0.01745329238474369,
  FOV_Y_DEG: 45.0,
  FOV_Y_RAD: 0.7853981852531433, // 0x3f490fdb: D3DX_PI / 4.0
  NEAR_PLANE: 10.0,               // 0x41200000
  FAR_PLANE: 10000.0,             // 0x461c4000
  DEFAULT_DISTANCE: 750.0,        // Math.hypot(450.0, -600.0)
  DEFAULT_PITCH_RAD: 0.6435011087932844, // Math.atan2(450.0, 600.0)
  DEFAULT_PITCH_DEG: 36.86989764584402,
  SMOOTH_LAG_STEP_Y: 20.0,        // FUN_005d4b90 local_3c
  SMOOTH_UP_MIN_DIFF_Y: 5.0,      // FUN_0044b410 DAT_009cdf08
  SMOOTH_UP_FAST_DIFF_Y: 64.0,    // FUN_0044b410 DAT_009cdf0c
  DEFAULT_TARGET_OFFSET_Y: 65.0,  // Native player vertical look-at center
  TRACKING_MODE_INSTANT: 0,
  TRACKING_MODE_SMOOTH_1: 1,
  TRACKING_MODE_SMOOTH_2: 2,
  TRACKING_MODE_NATIVE: 'native'
});

/**
 * Decode Bots/script/env_cloc.sys binary script (FUN_0044b4d0).
 * Header: [codeType: u32, size: u32] (8 bytes).
 * Payload: XOR 0xFF encoded text with ';' comments and 3 floats per line.
 */
export function decodeEnvClocScript(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 8) {
    throw new Error('Truncated env_cloc header');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const codeType = view.getUint32(0, true);
  const size = view.getUint32(4, true);
  if (codeType !== 1) {
    throw new Error(`Unexpected env_cloc codeType: ${codeType}`);
  }
  if (8 + size > bytes.length) {
    throw new Error(`env_cloc payload truncated: declared ${size}, available ${bytes.length - 8}`);
  }
  const decodedBytes = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    decodedBytes[i] = bytes[8 + i] ^ 0xff;
  }
  const text = new TextDecoder('ascii', { fatal: false }).decode(decodedBytes);
  const lines = text.split(/\r?\n/);
  const presets = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    const tokens = line.split(/\s+/).map(t => parseFloat(t.replace(/f$/i, '')));
    if (tokens.length >= 3 && tokens.slice(0, 3).every(n => Number.isFinite(n))) {
      presets.push(Object.freeze([tokens[0], tokens[1], tokens[2]]));
      if (presets.length === 12) break;
    }
  }
  return Object.freeze(presets);
}

/**
 * Compute native Sector/PvP camera bounds matching 277-sector-camera-update.c:114-167.
 */
export function nativeSectorCameraBounds(scene, blockBounds = null, offset = NATIVE_ENV_CLOC_PRESETS[0]) {
  if (!scene || !Number.isFinite(scene.width) || !Number.isFinite(scene.height) || !Number.isFinite(scene.tileSize)) {
    return null;
  }
  const halfW = (scene.width * scene.tileSize) / 2;
  const halfH = (scene.height * scene.tileSize) / 2;
  const offY = Number(offset?.[1] ?? 450);
  const offZ = Number(offset?.[2] ?? -600);
  const marginX = Math.abs(offZ) * Math.tan(Math.PI / 8);
  let southExtra = 0;
  if (offY > 0) {
    // Rotate (0, -offY, -offZ) around X by +PI/8 to find the bottom frustum ray ground intersection.
    const c = Math.cos(Math.PI / 8);
    const s = Math.sin(Math.PI / 8);
    const ry = -offY * c - (-offZ) * s;
    const rz = -offY * s + (-offZ) * c;
    if (ry < -1e-4) {
      const hitZ = (-offY / ry) * rz;
      southExtra = Math.max(0, Math.abs(offZ) - hitZ);
    }
  }
  const useBlockX = Boolean(
    blockBounds &&
    Number.isFinite(blockBounds.xMin) &&
    Number.isFinite(blockBounds.xMax) &&
    blockBounds.xMax - blockBounds.xMin > 0
  );
  return {
    minX: useBlockX ? blockBounds.xMin : -halfW,
    maxX: useBlockX ? blockBounds.xMax : halfW,
    minZ: offY > 0 ? -halfH - southExtra : -halfH + offZ,
    maxZ: halfH + offZ,
    marginX,
  };
}

/**
 * Native Sector Camera Tracker implementing FUN_005d4b90 and FUN_0044b410.
 *
 * Tracks player position with camera eye and target:
 * - mode 0: instantaneous tracking (eye.y = player.y + offset.y).
 * - mode 1/2: smooth Y-tracking with step 20.0 units per update towards target Y.
 * - mode 'native': selects 2 if player.y - prevTarget.y >= 64, 1 if >= 5, else 0 (FUN_0044b410).
 * - floor clamping: eye.y cannot drop below base offset.y (line 168-170).
 * - horizontal boundary clamping: eye.x clamped within map bounds (line 160-167).
 */
export class NativeSectorCameraTracker {
  constructor(options = {}) {
    this.presetIndex = options.presetIndex ?? 0;
    this.mode = options.mode ?? NATIVE_CAMERA_CONFIG.TRACKING_MODE_NATIVE;
    this.stepY = options.stepY ?? NATIVE_CAMERA_CONFIG.SMOOTH_LAG_STEP_Y;
    this.targetOffsetY = options.targetOffsetY ?? NATIVE_CAMERA_CONFIG.DEFAULT_TARGET_OFFSET_Y;
    this.bounds = options.bounds ? { ...options.bounds } : null;

    const preset = NATIVE_ENV_CLOC_PRESETS[this.presetIndex] || NATIVE_ENV_CLOC_PRESETS[0];
    this.offset = { x: preset[0], y: preset[1], z: preset[2] };
    this.eye = { x: this.offset.x, y: this.offset.y, z: this.offset.z };
    this.target = { x: 0.0, y: 0.0, z: 0.0 };
    this.up = { x: 0.0, y: 1.0, z: 0.0 };
    this.fov = NATIVE_CAMERA_CONFIG.FOV_Y_DEG;
    this.near = NATIVE_CAMERA_CONFIG.NEAR_PLANE;
    this.far = NATIVE_CAMERA_CONFIG.FAR_PLANE;
  }

  setPreset(index) {
    if (index < 0 || index >= NATIVE_ENV_CLOC_PRESETS.length) {
      throw new Error(`Invalid camera preset index: ${index}`);
    }
    this.presetIndex = index;
    const preset = NATIVE_ENV_CLOC_PRESETS[index];
    this.offset.x = preset[0];
    this.offset.y = preset[1];
    this.offset.z = preset[2];
  }

  setCustomOffset(x, y, z) {
    this.offset.x = x;
    this.offset.y = y;
    this.offset.z = z;
  }

  resolveTrackingMode(playerPos) {
    if (this.mode !== NATIVE_CAMERA_CONFIG.TRACKING_MODE_NATIVE) {
      return this.mode;
    }
    const diffY = playerPos.y - this.target.y;
    if (diffY >= NATIVE_CAMERA_CONFIG.SMOOTH_UP_FAST_DIFF_Y) {
      return NATIVE_CAMERA_CONFIG.TRACKING_MODE_SMOOTH_2;
    }
    if (diffY >= NATIVE_CAMERA_CONFIG.SMOOTH_UP_MIN_DIFF_Y) {
      return NATIVE_CAMERA_CONFIG.TRACKING_MODE_SMOOTH_1;
    }
    return NATIVE_CAMERA_CONFIG.TRACKING_MODE_INSTANT;
  }

  update(playerPos,{snap=false,dt=1/(1000/33)}={}) {
    const mode = this.resolveTrackingMode(playerPos);
    const step = this.stepY * (Number.isFinite(dt) && dt > 0 ? dt * (1000 / 33) : 1);
    this.target.x = playerPos.x;
    this.target.y = playerPos.y;
    this.target.z = playerPos.z;

    this.eye.x = playerPos.x + this.offset.x;
    this.eye.z = playerPos.z + this.offset.z;

    if (snap || mode === NATIVE_CAMERA_CONFIG.TRACKING_MODE_INSTANT) {
      this.eye.y = playerPos.y + this.offset.y;
    } else {
      const targetEyeY = playerPos.y + this.offset.y;
      if (targetEyeY <= this.eye.y) {
        if (targetEyeY < this.eye.y) {
          this.eye.y -= step;
          if (this.eye.y - playerPos.y <= this.offset.y) {
            this.eye.y = targetEyeY;
          }
        }
      } else {
        this.eye.y += step;
        if (this.offset.y <= this.eye.y - playerPos.y) {
          this.eye.y = targetEyeY;
        }
      }
    }

    // Floor clamp (FUN_005d4b90 lines 168-170)
    if (this.eye.y < this.offset.y) {
      this.eye.y = this.offset.y;
    }

    // Boundary clamp (FUN_005d4b90 lines 157-167)
    if (this.bounds) {
      const margin = this.bounds.marginX ?? 0;
      const hasMinX = typeof this.bounds.minX === 'number';
      const hasMaxX = typeof this.bounds.maxX === 'number';
      if (hasMinX && hasMaxX) {
        const lo = this.bounds.minX + margin;
        const hi = this.bounds.maxX - margin;
        if (lo > hi) {
          this.eye.x = (this.bounds.minX + this.bounds.maxX) / 2;
        } else if (this.eye.x < lo) {
          this.eye.x = lo;
        } else if (this.eye.x > hi) {
          this.eye.x = hi;
        }
      } else if (hasMinX && this.eye.x < this.bounds.minX + margin) {
        this.eye.x = this.bounds.minX + margin;
      } else if (hasMaxX && this.eye.x > this.bounds.maxX - margin) {
        this.eye.x = this.bounds.maxX - margin;
      }
      const hasMinZ = typeof this.bounds.minZ === 'number';
      const hasMaxZ = typeof this.bounds.maxZ === 'number';
      if (hasMinZ && hasMaxZ) {
        if (this.bounds.minZ <= this.bounds.maxZ) {
          if (this.eye.z < this.bounds.minZ) this.eye.z = this.bounds.minZ;
          else if (this.eye.z > this.bounds.maxZ) this.eye.z = this.bounds.maxZ;
        }
      } else {
        if (hasMinZ && this.eye.z < this.bounds.minZ) this.eye.z = this.bounds.minZ;
        if (hasMaxZ && this.eye.z > this.bounds.maxZ) this.eye.z = this.bounds.maxZ;
      }
    }

    // Target calculation: FUN_005d4b90 lines 205-212 (LookAtLH target = eye - offset)
    this.target.x = this.eye.x - this.offset.x;
    this.target.y = this.eye.y - this.offset.y;
    this.target.z = this.eye.z - this.offset.z;

    return {
      eye: { ...this.eye },
      target: { ...this.target },
      up: { ...this.up }
    };
  }

  applyToThreeCamera(camera) {
    // Left-handed D3D to Three.js coordinates (Z inverted for RH coordinate system)
    camera.position.set(this.eye.x, this.eye.y, -this.eye.z);
    camera.lookAt(this.target.x, this.target.y + this.targetOffsetY, -this.target.z);
    camera.updateMatrixWorld();
  }
}

function sanitizeFloat(val) {
  return Number.isFinite(val) ? val : 0;
}

/**
 * Decode native VAL (Volume Area List) binary file (table kind 1, stride 77).
 * Reads 54-byte OBJ header, refCount convex volume definitions, materials, and meshes.
 */
export function decodeValResource(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.length < 54) {
    throw new Error('Truncated 54-byte VAL header');
  }

  const meshCount = view.getUint16(0, true);
  const materialCount = view.getUint16(2, true);
  const refCount = view.getUint16(4, true);
  const eventCount = view.getUint16(6, true);
  const auxCount = view.getUint16(8, true);
  const boneCount = bytes[14];
  const frameCount = view.getUint16(15, true);
  const groupCount = bytes[17];

  let cursor = 54;
  cursor += groupCount * 4;
  cursor += frameCount * 3;
  cursor += frameCount * 4;

  for (let b = 0; b < boneCount; b++) {
    if (cursor + 68 + frameCount * 64 > bytes.length) throw new Error('Truncated VAL bone track');
    cursor += 68 + frameCount * 64;
  }
  for (let e = 0; e < eventCount; e++) {
    if (cursor + 239 > bytes.length) throw new Error('Truncated VAL event');
    cursor += 239 + (bytes[cursor + 197] === 255 ? 240 : 0);
  }
  for (let a = 0; a < auxCount; a++) {
    if (cursor + 18 > bytes.length) throw new Error('Truncated VAL aux event');
    cursor += 18 + (bytes[cursor + 4] === 255 ? 19 : 0);
  }

  const volumes = [];
  for (let r = 0; r < refCount; r++) {
    if (cursor + 79 > bytes.length) throw new Error('Truncated VAL volume reference header');
    const start = cursor;
    let endName = cursor;
    while (endName < cursor + 64 && bytes[endName] !== 0) endName++;
    const name = new TextDecoder('ascii').decode(bytes.subarray(cursor, endName));
    const type = bytes[cursor + 64];
    const pointCount = bytes[cursor + 65];
    const planeCount = bytes[cursor + 66];
    const height = view.getFloat32(cursor + 67, true);
    cursor += 79;

    const ptsByteLen = pointCount * 12;
    const planesByteLen = planeCount * 16;
    if (cursor + ptsByteLen + planesByteLen > bytes.length) {
      throw new Error('Truncated VAL points/planes array');
    }

    const points = [];
    for (let p = 0; p < pointCount; p++) {
      const pOff = cursor + p * 12;
      points.push([
        view.getFloat32(pOff, true),
        view.getFloat32(pOff + 4, true),
        view.getFloat32(pOff + 8, true)
      ]);
    }
    cursor += ptsByteLen;

    const planes = [];
    for (let pl = 0; pl < planeCount; pl++) {
      const plOff = cursor + pl * 16;
      planes.push([
        view.getFloat32(plOff, true),
        view.getFloat32(plOff + 4, true),
        view.getFloat32(plOff + 8, true),
        view.getFloat32(plOff + 12, true)
      ]);
    }
    cursor += planesByteLen;

    volumes.push({
      id: r,
      name,
      type,
      pointCount,
      planeCount,
      height,
      points,
      planes,
      sourceRange: [start, cursor]
    });
  }

  const materials = [];
  if (cursor + materialCount * 12 > bytes.length) throw new Error('Truncated VAL material table');
  for (let m = 0; m < materialCount; m++) {
    const flags = view.getUint32(cursor, true);
    const textureId = view.getUint32(cursor + 4, true);
    const extra = view.getUint32(cursor + 8, true);
    materials.push({ flags, textureId, extra });
    cursor += 12;
  }

  const meshes = [];
  for (let m = 0; m < meshCount; m++) {
    if (cursor + 122 > bytes.length) throw new Error('Truncated 122-byte VAL mesh header');
    const start = cursor;
    let endName = cursor;
    while (endName < cursor + 64 && bytes[endName] !== 0) endName++;
    const name = new TextDecoder('ascii').decode(bytes.subarray(cursor, endName));
    const materialIndex = view.getUint16(cursor + 64, true);
    const vertexCount = view.getUint32(cursor + 66, true);
    const indexCount = view.getUint32(cursor + 70, true);

    const hasInvalidMaterial = materialCount > 0 ? (materialIndex !== 0xFFFF && materialIndex >= materialCount) : false;
    if (hasInvalidMaterial || vertexCount > 65536 || indexCount % 3 !== 0) {
      throw new Error('Invalid VAL mesh counts/material');
    }

    const bbox = [
      view.getFloat32(cursor + 74, true),
      view.getFloat32(cursor + 78, true),
      view.getFloat32(cursor + 82, true),
      view.getFloat32(cursor + 86, true),
      view.getFloat32(cursor + 90, true),
      view.getFloat32(cursor + 94, true),
    ];

    const flags = bytes.subarray(cursor + 98, cursor + 122);
    cursor += 122;

    const vertBytes = vertexCount * 44;
    const idxBytes = indexCount * 2;
    if (cursor + vertBytes + idxBytes > bytes.length) throw new Error('Truncated VAL vertex/index array');

    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const colors = new Uint32Array(vertexCount);
    const uvs = new Float32Array(vertexCount * 2);
    const uvs2 = new Float32Array(vertexCount * 2);

    for (let v = 0; v < vertexCount; v++) {
      const vOff = cursor + v * 44;
      positions[v * 3 + 0] = sanitizeFloat(view.getFloat32(vOff + 0, true));
      positions[v * 3 + 1] = sanitizeFloat(view.getFloat32(vOff + 4, true));
      positions[v * 3 + 2] = sanitizeFloat(view.getFloat32(vOff + 8, true));

      normals[v * 3 + 0] = sanitizeFloat(view.getFloat32(vOff + 12, true));
      normals[v * 3 + 1] = sanitizeFloat(view.getFloat32(vOff + 16, true));
      normals[v * 3 + 2] = sanitizeFloat(view.getFloat32(vOff + 20, true));

      colors[v] = view.getUint32(vOff + 24, true);

      uvs[v * 2 + 0] = sanitizeFloat(view.getFloat32(vOff + 28, true));
      uvs[v * 2 + 1] = sanitizeFloat(view.getFloat32(vOff + 32, true));

      uvs2[v * 2 + 0] = sanitizeFloat(view.getFloat32(vOff + 36, true));
      uvs2[v * 2 + 1] = sanitizeFloat(view.getFloat32(vOff + 40, true));
    }
    cursor += vertBytes;

    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) {
      indices[i] = view.getUint16(cursor + i * 2, true);
    }
    cursor += idxBytes;

    meshes.push({
      name,
      materialIndex,
      vertexCount,
      indexCount,
      bbox,
      flags,
      positions,
      normals,
      colors,
      uvs,
      uvs2,
      indices,
      sourceRange: { offset: start, end: cursor }
    });
  }

  if (cursor !== bytes.length) {
    throw new Error(`Trailing unread bytes in VAL: cursor ${cursor} !== length ${bytes.length}`);
  }

  return {
    format: 'VAL',
    meshCount,
    materialCount,
    refCount,
    boneCount,
    volumes,
    materials,
    meshes
  };
}

/**
 * Decode native FLU (Fluid / Animated Water Surface) binary file (table kind 2, stride 80).
 * Structured sequential OBJ reader decoding water meshes, materials, and bone tracks.
 */
export function decodeFluResource(buffer) {
  const decoded = decodeObjGeometry(buffer);
  return {
    ...decoded,
    format: 'FLU'
  };
}

/** Little-endian float at 0x9cd7c4. Bytes 00 00 7a 44. */
export const NATIVE_EMITTER_DIVISOR = 1000;

/** Little-endian float at 0x9cc6c8. Bytes 00 00 00 40. */
export const NATIVE_EMITTER_HALF = 2;

/**
 * FUN_00446120 spawn channel at lines 97-98.
 * sample is the integer the caller stores from FUN_00448610(1000).
 * value = (sample / 1000) * spread + origin - spread / 2.
 * The same spread at this+0x9ec feeds the three position channels.
 */
export function emitterSpreadChannel(sample, spread, origin = 0) {
  return (sample / NATIVE_EMITTER_DIVISOR) * spread + origin - spread / NATIVE_EMITTER_HALF;
}

/**
 * FUN_00446120 lines 109-110. Both halves use the same sample.
 * value = (sample / 1000 + sample / 1000) * range - range.
 */
export function emitterSignedRange(sample, range) {
  const unit = sample / NATIVE_EMITTER_DIVISOR;
  return (unit + unit) * range - range;
}

/**
 * FUN_00446120 lines 117-118.
 * value = (upper - lower) * (sample / 1000) + lower.
 */
export function emitterBoundLerp(sample, upper, lower) {
  return (upper - lower) * (sample / NATIVE_EMITTER_DIVISOR) + lower;
}

/**
 * FUN_00447ad0. Dot product of two float3 values, z term first in the body.
 */
export function nativeFloat3Dot(left, right) {
  return left[2] * right[2] + left[1] * right[1] + left[0] * right[0];
}

/**
 * FUN_00446120 lines 211-261. When the earlier metric is smaller, the 10
 * dwords at record +0xc trade places with the later record. Metrics move
 * with those dwords. The metrics are the dots of transformed temporaries;
 * FUN_00440510, which builds those temporaries, is not applied here.
 */
export function orderEmitterPayloadsByMetric(records, metrics) {
  const payloads = records.map((record) => record.payload.slice(0, 10));
  const keys = metrics.slice();
  for (let earlier = 0; earlier < payloads.length; earlier++) {
    for (let later = earlier + 1; later < payloads.length; later++) {
      if (keys[earlier] < keys[later]) {
        const savedPayload = payloads[earlier];
        payloads[earlier] = payloads[later];
        payloads[later] = savedPayload;
        const savedKey = keys[earlier];
        keys[earlier] = keys[later];
        keys[later] = savedKey;
      }
    }
  }
  return payloads;
}

/**
 * Native scene lighting parameters.
 * Ambient: Direct3D D3DRS_AMBIENT = 0x404040 (intensity 0.25).
 * Directional: Normalized vector (0.505, -0.808, 0.303), diffuse 0xffffff.
 */
export const NATIVE_SCENE_LIGHTING = Object.freeze({
  AMBIENT: Object.freeze({
    hex: 0x404040,
    r: 0.25,
    g: 0.25,
    b: 0.25,
    intensity: 0.25,
    threeIntensity: 1.0
  }),
  DIRECTIONAL: Object.freeze({
    direction: Object.freeze({ x: 0.505076, y: -0.808122, z: 0.303045 }),
    diffuse: 0xffffff,
    intensity: 1.0,
    threePosition: Object.freeze({ x: -100.0, y: 160.0, z: 60.0 })
  })
});
