/**
 * Native BON animation and EFF particle/mesh playback engine.
 *
 * Reconstructed from bots.exe and original client assets:
 * - FUN_0046e610 (0x46e610): Native BON file loader (74-byte header, frame group lengths,
 *   3-byte frame metadata, 4-byte movement floats, 239/240-byte effect events,
 *   64-byte bone tracks with 16-float row-major matrices, 79-byte reference volumes).
 * - FUN_00470410 (0x470410): Native animation playback and bone transform evaluation
 *   (startFrame 0x850, animFrame 0x848, bone-to-actor world matrix multiplication
 *   M_world = M_bone * M_actor, vertex transformation v' = v * M_bone).
 * - FUN_00553a70 (0x553a70): Native actor animation state machine and transitions
 *   (action IDs, finite clip completion flag at offset 0x5, return to idle 0, combo chains,
 *   33ms update period, independent flight/fall clocks).
 * - FUN_00456110 (0x456110): Native EFF effect file loader (25-byte header, embedded textures,
 *   24-byte per-frame settings [opacity, scaleX, scaleY, scaleZ, rotY, textureIdx],
 *   16-byte mesh headers, 20-byte vertices, u16 indices, 64-byte per-frame mesh matrix tracks).
 * - FUN_00455d30 / FUN_00454a80 / FUN_00455010 / FUN_00455910:
 *   Effect frame updates, bone attachment (flags[2]), actor following (flags[3]),
 *   camera-facing billboard alignment (flags[6]), linked loops, and additive vs alpha blending.
 */

export const NATIVE_ANIMATION_CADENCE_MS = 33;
export const NATIVE_ANIMATION_FPS = 1000 / 33; // ~30.303 FPS

const SCRATCH_Q0 = new Float32Array(4);
const SCRATCH_Q1 = new Float32Array(4);
const SCRATCH_Q_OUT = new Float32Array(4);

/**
 * Sample integer frame pair and sub-frame blend alpha for an animation clip at timeSeconds.
 */
export function sampleClipFrames(clip, timeSeconds, fps = NATIVE_ANIMATION_FPS, looping = Boolean(clip?.looping)) {
  if (!clip || !(clip.length > 0)) return null;
  const len = clip.length;
  const first = clip.first ?? 0;
  const safeFps = Number.isFinite(fps) && fps > 0 ? fps : NATIVE_ANIMATION_FPS;
  const u = Math.max(0, Number.isFinite(timeSeconds) ? timeSeconds : 0) * safeFps;
  const base = Math.floor(u + 1e-9);
  const rawAlpha = base > u ? 0 : Math.max(0, Math.min(1, u - base));
  if (looping) {
    const local0 = ((base % len) + len) % len;
    const local1 = (local0 + 1) % len;
    return {
      local0,
      local1,
      f0: first + local0,
      f1: first + local1,
      alpha: len > 1 ? rawAlpha : 0,
      tick: base
    };
  }
  const local0 = Math.max(0, Math.min(len - 1, base));
  const local1 = Math.min(len - 1, local0 + 1);
  return {
    local0,
    local1,
    f0: first + local0,
    f1: first + local1,
    alpha: local0 === local1 ? 0 : rawAlpha,
    tick: base
  };
}

function mat3RowsToQuat(m00, m01, m02, m10, m11, m12, m20, m21, m22, out) {
  const trace = m00 + m11 + m22;
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    out[0] = (m21 - m12) / s;
    out[1] = (m02 - m20) / s;
    out[2] = (m10 - m01) / s;
    out[3] = 0.25 * s;
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(Math.max(1e-12, 1 + m00 - m11 - m22));
    out[0] = 0.25 * s;
    out[1] = (m01 + m10) / s;
    out[2] = (m02 + m20) / s;
    out[3] = (m21 - m12) / s;
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(Math.max(1e-12, 1 + m11 - m00 - m22));
    out[0] = (m01 + m10) / s;
    out[1] = 0.25 * s;
    out[2] = (m12 + m21) / s;
    out[3] = (m02 - m20) / s;
  } else {
    const s = 2 * Math.sqrt(Math.max(1e-12, 1 + m22 - m00 - m11));
    out[0] = (m02 + m20) / s;
    out[1] = (m12 + m21) / s;
    out[2] = 0.25 * s;
    out[3] = (m10 - m01) / s;
  }
  const norm = Math.hypot(out[0], out[1], out[2], out[3]);
  if (norm > 0) {
    out[0] /= norm;
    out[1] /= norm;
    out[2] /= norm;
    out[3] /= norm;
  } else {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 1;
  }
}

function slerpQuat(q0, q1, t, out) {
  let x1 = q1[0], y1 = q1[1], z1 = q1[2], w1 = q1[3];
  let dot = q0[0] * x1 + q0[1] * y1 + q0[2] * z1 + q0[3] * w1;
  if (dot < 0) {
    dot = -dot;
    x1 = -x1; y1 = -y1; z1 = -z1; w1 = -w1;
  }
  let s0, s1;
  if (dot > 0.9995) {
    s0 = 1 - t;
    s1 = t;
  } else {
    const theta0 = Math.acos(Math.min(1, dot));
    const sinTheta0 = Math.sin(theta0);
    const theta = theta0 * t;
    const sinTheta = Math.sin(theta);
    s0 = Math.cos(theta) - dot * (sinTheta / sinTheta0);
    s1 = sinTheta / sinTheta0;
  }
  out[0] = s0 * q0[0] + s1 * x1;
  out[1] = s0 * q0[1] + s1 * y1;
  out[2] = s0 * q0[2] + s1 * z1;
  out[3] = s0 * q0[3] + s1 * w1;
  const norm = Math.hypot(out[0], out[1], out[2], out[3]);
  if (norm > 0) {
    out[0] /= norm; out[1] /= norm; out[2] /= norm; out[3] /= norm;
  }
}

function copyTrackFrame(track, frame, out) {
  const off = frame * 16;
  for (let i = 0; i < 16; i++) out[i] = track[off + i];
  return out;
}

/**
 * Interpolate two 4x4 row-major D3D affine bone/mesh matrices using TRS decomposition
 * (non-unit scale LERP + shortest-arc quaternion SLERP + translation LERP),
 * snapping cleanly across loop wraps or teleport discontinuities.
 */
export function interpolateTrackMatrix(track, frame0, frame1, alpha, out = new Float32Array(16), maxTranslationStep = 500) {
  if (!track || track.length < 16) return out;
  const maxFrame = Math.floor(track.length / 16) - 1;
  const f0 = Math.max(0, Math.min(maxFrame, frame0 | 0));
  const f1 = Math.max(0, Math.min(maxFrame, frame1 | 0));
  if (alpha <= 1e-6 || f0 === f1) return copyTrackFrame(track, f0, out);
  if (alpha >= 1 - 1e-6) return copyTrackFrame(track, f1, out);

  const o0 = f0 * 16;
  const o1 = f1 * 16;

  const tx0 = track[o0 + 12], ty0 = track[o0 + 13], tz0 = track[o0 + 14];
  const tx1 = track[o1 + 12], ty1 = track[o1 + 13], tz1 = track[o1 + 14];
  if (maxTranslationStep > 0) {
    const dx = tx1 - tx0, dy = ty1 - ty0, dz = tz1 - tz0;
    if (dx * dx + dy * dy + dz * dz > maxTranslationStep * maxTranslationStep) {
      return copyTrackFrame(track, alpha < 0.5 ? f0 : f1, out);
    }
  }

  let a00 = track[o0], a01 = track[o0 + 1], a02 = track[o0 + 2];
  let a10 = track[o0 + 4], a11 = track[o0 + 5], a12 = track[o0 + 6];
  let a20 = track[o0 + 8], a21 = track[o0 + 9], a22 = track[o0 + 10];
  let sx0 = Math.hypot(a00, a01, a02);
  let sy0 = Math.hypot(a10, a11, a12);
  let sz0 = Math.hypot(a20, a21, a22);

  let b00 = track[o1], b01 = track[o1 + 1], b02 = track[o1 + 2];
  let b10 = track[o1 + 4], b11 = track[o1 + 5], b12 = track[o1 + 6];
  let b20 = track[o1 + 8], b21 = track[o1 + 9], b22 = track[o1 + 10];
  let sx1 = Math.hypot(b00, b01, b02);
  let sy1 = Math.hypot(b10, b11, b12);
  let sz1 = Math.hypot(b20, b21, b22);

  if (sx0 <= 1e-6 || sy0 <= 1e-6 || sz0 <= 1e-6 || sx1 <= 1e-6 || sy1 <= 1e-6 || sz1 <= 1e-6) {
    for (let i = 0; i < 16; i++) out[i] = track[o0 + i] + (track[o1 + i] - track[o0 + i]) * alpha;
    out[3] = 0; out[7] = 0; out[11] = 0; out[15] = 1;
    return out;
  }

  a00 /= sx0; a01 /= sx0; a02 /= sx0;
  a10 /= sy0; a11 /= sy0; a12 /= sy0;
  a20 /= sz0; a21 /= sz0; a22 /= sz0;
  const det0 = a00 * (a11 * a22 - a12 * a21) - a01 * (a10 * a22 - a12 * a20) + a02 * (a10 * a21 - a11 * a20);
  if (det0 < 0) { sx0 = -sx0; a00 = -a00; a01 = -a01; a02 = -a02; }

  b00 /= sx1; b01 /= sx1; b02 /= sx1;
  b10 /= sy1; b11 /= sy1; b12 /= sy1;
  b20 /= sz1; b21 /= sz1; b22 /= sz1;
  const det1 = b00 * (b11 * b22 - b12 * b21) - b01 * (b10 * b22 - b12 * b20) + b02 * (b10 * b21 - b11 * b20);
  if (det1 < 0) { sx1 = -sx1; b00 = -b00; b01 = -b01; b02 = -b02; }

  if ((det0 < 0) !== (det1 < 0)) {
    return copyTrackFrame(track, alpha < 0.5 ? f0 : f1, out);
  }

  mat3RowsToQuat(a00, a01, a02, a10, a11, a12, a20, a21, a22, SCRATCH_Q0);
  mat3RowsToQuat(b00, b01, b02, b10, b11, b12, b20, b21, b22, SCRATCH_Q1);
  slerpQuat(SCRATCH_Q0, SCRATCH_Q1, alpha, SCRATCH_Q_OUT);

  const qx = SCRATCH_Q_OUT[0], qy = SCRATCH_Q_OUT[1], qz = SCRATCH_Q_OUT[2], qw = SCRATCH_Q_OUT[3];
  const xx = qx * qx, yy = qy * qy, zz = qz * qz;
  const xy = qx * qy, xz = qx * qz, yz = qy * qz;
  const wx = qw * qx, wy = qw * qy, wz = qw * qz;

  const sx = sx0 + (sx1 - sx0) * alpha;
  const sy = sy0 + (sy1 - sy0) * alpha;
  const sz = sz0 + (sz1 - sz0) * alpha;

  out[0] = (1 - 2 * (yy + zz)) * sx;
  out[1] = (2 * (xy - wz)) * sx;
  out[2] = (2 * (xz + wy)) * sx;
  out[3] = 0;

  out[4] = (2 * (xy + wz)) * sy;
  out[5] = (1 - 2 * (xx + zz)) * sy;
  out[6] = (2 * (yz - wx)) * sy;
  out[7] = 0;

  out[8] = (2 * (xz - wy)) * sz;
  out[9] = (2 * (yz + wx)) * sz;
  out[10] = (1 - 2 * (xx + yy)) * sz;
  out[11] = 0;

  out[12] = tx0 + (tx1 - tx0) * alpha;
  out[13] = ty0 + (ty1 - ty0) * alpha;
  out[14] = tz0 + (tz1 - tz0) * alpha;
  out[15] = 1;
  return out;
}

/**
 * Interpolate EFF per-frame settings [opacity, scaleX, scaleY, scaleZ, rotY, textureIndex].
 */
export function interpolateEffSettings(settings, frame0, frame1, alpha, out = [1, 1, 1, 1, 0, 0]) {
  if (!settings?.length) return out;
  const max = settings.length - 1;
  const f0 = Math.max(0, Math.min(max, frame0 | 0));
  const f1 = Math.max(0, Math.min(max, frame1 | 0));
  const s0 = settings[f0];
  const s1 = settings[f1] ?? s0;
  if (alpha <= 1e-6 || f0 === f1) {
    out[0] = s0[0]; out[1] = s0[1]; out[2] = s0[2]; out[3] = s0[3]; out[4] = s0[4]; out[5] = s0[5];
    return out;
  }
  out[0] = s0[0] + (s1[0] - s0[0]) * alpha;
  out[1] = s0[1] + (s1[1] - s0[1]) * alpha;
  out[2] = s0[2] + (s1[2] - s0[2]) * alpha;
  out[3] = s0[3] + (s1[3] - s0[3]) * alpha;
  const dRot = ((s1[4] - s0[4] + 180) % 360 + 360) % 360 - 180;
  out[4] = s0[4] + dRot * alpha;
  out[5] = s0[5];
  return out;
}

/**
 * Native animation groups that loop continuously by default.
 * 0: Idle, 1: Walk, 2: Run, 28: Guard hold, 31: Stance/charge,
 * 42: Result victory loop (0x2a), 43: Result defeat loop (0x2b), 44: Result pose 2 (0x2c),
 * 69: Transformed hold
 */
export const NATIVE_LOOPING_GROUPS = new Set([0, 1, 2, 28, 31, 42, 43, 44, 69]);

/**
 * Native Action IDs to primary BON animation group mapping (FUN_00553a70).
 */
export const NATIVE_ACTION_GROUPS = Object.freeze({
  IDLE: 0,
  WALK: 1,
  RUN: 2,
  BRAKE: 3,
  JUMP_STATIONARY: 4,
  JUMP_WALK: 5,
  JUMP_RUN: 6,
  ATTACK_1: 7,
  ATTACK_2: 8,
  ATTACK_3: 9,
  ATTACK_4: 10,
  AIR_ATTACK_1: 11,
  AIR_ATTACK_2: 12,
  AIR_ATTACK_3: 13,
  RUN_ATTACK: 14,
  FLINCH_LIGHT_1: 15,
  FLINCH_LIGHT_2: 16,
  FLINCH_DIRECTIONAL: 17,
  RECOIL_LIGHT: 18,
  RECOIL_HEAVY: 19,
  DOWN: 20,
  GET_UP: 21,
  DEATH: 22,
  TRANSFORM_CHARGE: 23,
  TRANSFORM_LOOP: 24,
  STUN: 26,
  GUARD_ENTRY: 27,
  GUARD_HOLD: 28,
  GUARD_RELEASE: 29,
  QUICK_RECOVERY: 30,
  SPECIAL_1: 31,
  SPECIAL_2: 32,
  SPECIAL_3: 33,
  SPECIAL_4: 34,
  SPECIAL_5: 35,
  FINISHER_1: 36,
  COUNTER: 37,
  ANTI_AIR: 38,
  DIVE: 39,
  FINISHER_2: 40,
  AIR_SPECIAL: 41,
  TRANSFORM_RELEASE: 68,
  TRANSFORM_HOLD: 69,
  TRANSFORM_CANCEL: 70,
  TRANSFORM_STANCE: 73
});

/**
 * Bitmask flags for BON effect events (offset 200..235 in event record).
 */
export const BON_EVENT_FLAGS = Object.freeze({
  FOLLOW_BONE: 1 << 2,     // flags[2] != 0: anchor attaches to bone transform
  FOLLOW_ACTOR: 1 << 3,    // flags[3] != 0: anchor follows actor position/facing
  LINKED_LOOP: 1 << 5,     // flags[5] != 0: loops continuously while action group is active
  BILLBOARD: 1 << 6        // flags[6] != 0: faces camera (e.g. smoke)
});

/**
 * Decode a null-terminated ASCII string from a Uint8Array or DataView range.
 */
function decodeAscii(view, offset, maxLength) {
  let end = offset;
  const max = offset + maxLength;
  while (end < max && view.getUint8(end) !== 0) {
    end++;
  }
  let str = '';
  for (let i = offset; i < end; i++) {
    str += String.fromCharCode(view.getUint8(i));
  }
  return str;
}

/**
 * Decode native BON binary file into structured animation data.
 * Corroborated by REA FUN_0046e610 (0x46e610).
 *
 * @param {ArrayBuffer|Uint8Array} buffer
 * @returns {object} Decoded BON record
 */
export function decodeNativeBon(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.byteLength < 74) {
    throw new Error(`Truncated BON header: length ${bytes.byteLength} < 74`);
  }

  const radius = view.getFloat32(0, true);
  const boneCount = view.getUint8(8);
  const frameCount = view.getUint16(9, true);
  const groupCount = view.getUint8(11);
  const eventCount = view.getUint16(12, true);
  const auxCount = view.getUint16(14, true);
  const refCount = view.getUint16(16, true);

  // Native displacement parameters at offsets 34..62
  const nativeParameters = {};
  for (let p = 34; p <= 58; p += 4) {
    nativeParameters[String(p)] = view.getFloat32(p, true);
  }

  let cursor = 74;

  // Frame group lengths (uint32 * groupCount)
  if (cursor + groupCount * 4 > bytes.byteLength) {
    throw new Error(`Truncated BON group lengths: need ${cursor + groupCount * 4} > ${bytes.byteLength}`);
  }
  const groupLengths = [];
  let sumLengths = 0;
  for (let i = 0; i < groupCount; i++) {
    const len = view.getUint32(cursor, true);
    groupLengths.push(len);
    sumLengths += len;
    cursor += 4;
  }

  if (sumLengths !== frameCount) {
    throw new Error(`BON frame group lengths sum ${sumLengths} != total frames ${frameCount}`);
  }

  // Frame metadata (3 bytes * frameCount)
  // Byte 0: attack reference type flag (1..6)
  // Byte 1: combo readiness / cancel flag
  // Byte 2: audio/fx marker
  if (cursor + frameCount * 3 > bytes.byteLength) {
    throw new Error(`Truncated BON frame metadata: need ${cursor + frameCount * 3} > ${bytes.byteLength}`);
  }
  const frameMetadata = [];
  for (let f = 0; f < frameCount; f++) {
    frameMetadata.push([
      view.getUint8(cursor),
      view.getUint8(cursor + 1),
      view.getUint8(cursor + 2)
    ]);
    cursor += 3;
  }

  // Frame movement parameters (float32 * frameCount)
  // Signed horizontal travel or vertical jump/recoil displacement
  if (cursor + frameCount * 4 > bytes.byteLength) {
    throw new Error(`Truncated BON frame movement parameters: need ${cursor + frameCount * 4} > ${bytes.byteLength}`);
  }
  const frameMovementParameters = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f++) {
    frameMovementParameters[f] = view.getFloat32(cursor, true);
    cursor += 4;
  }

  // Effect events (eventCount records of 239/240 bytes)
  const events = [];
  for (let i = 0; i < eventCount; i++) {
    const start = cursor;
    if (cursor + 239 > bytes.byteLength) {
      throw new Error(`Truncated BON effect event ${i} at ${cursor}`);
    }

    const bone = decodeAscii(view, cursor, 64);
    const bone2 = decodeAscii(view, cursor + 64, 64);

    const matrix = new Float32Array(16);
    for (let m = 0; m < 16; m++) {
      matrix[m] = view.getFloat32(cursor + 128 + m * 4, true);
    }

    const quality = view.getUint8(cursor + 196);
    const sentinel = view.getUint8(cursor + 197);

    let effectId;
    let binding;
    const flags = [];
    let scale;
    let group;
    let frame;

    if (sentinel === 255) {
      // Extended 240-byte event
      cursor += 239;
      if (cursor + 240 > bytes.byteLength) {
        throw new Error(`Truncated extended BON event ${i}`);
      }
      effectId = view.getUint16(cursor + 197, true);
      binding = view.getUint8(cursor + 199);
      for (let fl = 0; fl < 9; fl++) {
        flags.push(view.getUint32(cursor + 200 + fl * 4, true));
      }
      scale = view.getFloat32(cursor + 232, true);
      group = view.getUint16(cursor + 236, true);
      frame = view.getUint16(cursor + 238, true);
      cursor += 240;
    } else {
      // Standard 239-byte event (widened by REA019 FUN_0046e610)
      effectId = view.getUint8(cursor + 197);
      binding = view.getUint8(cursor + 198);
      for (let fl = 0; fl < 9; fl++) {
        flags.push(view.getUint32(cursor + 199 + fl * 4, true));
      }
      scale = view.getFloat32(cursor + 231, true);
      group = view.getUint16(cursor + 235, true);
      frame = view.getUint16(cursor + 237, true);
      cursor += 239;
    }

    const linked = Boolean(flags[5] || (flags[0] & BON_EVENT_FLAGS.LINKED_LOOP));

    events.push({
      index: i,
      bone,
      bone2,
      matrix,
      quality,
      effectId,
      binding,
      flags,
      scale,
      group,
      frame,
      linked,
      sourceRange: [start, cursor]
    });
  }

  // Auxiliary events (skipped)
  for (let i = 0; i < auxCount; i++) {
    if (cursor + 18 > bytes.byteLength) {
      throw new Error(`Truncated BON aux event ${i} at ${cursor}`);
    }
    const auxSentinel = view.getUint8(cursor + 4);
    cursor += 18 + (auxSentinel === 255 ? 19 : 0);
  }

  // Bone tracks (boneCount records: 64B name + 4B pad + frameCount * 64B matrices)
  const bones = [];
  const tracks = new Map();
  for (let b = 0; b < boneCount; b++) {
    const start = cursor;
    const end = start + 68 + frameCount * 64;
    if (end > bytes.byteLength) {
      throw new Error(`Truncated BON matrix track for bone ${b} at ${start}`);
    }

    const name = decodeAscii(view, cursor, 64);
    const matrixOffset = cursor + 68;
    const matrices = new Float32Array(frameCount * 16);

    for (let f = 0; f < frameCount; f++) {
      for (let m = 0; m < 16; m++) {
        matrices[f * 16 + m] = view.getFloat32(matrixOffset + (f * 16 + m) * 4, true);
      }
    }

    const boneObj = {
      name,
      matrixOffset,
      matrices,
      sourceRange: [start, end]
    };
    bones.push(boneObj);
    tracks.set(name.toLowerCase(), matrices);
    cursor = end;
  }

  // Reference volumes (refCount records: 64B name + 15B header + points*12 + planes*16)
  const references = [];
  for (let r = 0; r < refCount; r++) {
    const start = cursor;
    if (cursor + 79 > bytes.byteLength) {
      throw new Error(`Truncated BON reference ${r} at ${cursor}`);
    }

    const boneName = decodeAscii(view, cursor, 64);
    const type = view.getUint8(cursor + 64);
    const pointCount = view.getUint8(cursor + 65);
    const planeCount = view.getUint8(cursor + 66);
    cursor += 79;

    if (cursor + pointCount * 12 + planeCount * 16 > bytes.byteLength) {
      throw new Error(`Truncated BON reference points/planes in reference ${r} at ${cursor}`);
    }

    const points = [];
    for (let p = 0; p < pointCount; p++) {
      points.push([
        view.getFloat32(cursor, true),
        view.getFloat32(cursor + 4, true),
        view.getFloat32(cursor + 8, true)
      ]);
      cursor += 12;
    }

    const planes = [];
    for (let pl = 0; pl < planeCount; pl++) {
      planes.push([
        view.getFloat32(cursor, true),
        view.getFloat32(cursor + 4, true),
        view.getFloat32(cursor + 8, true),
        view.getFloat32(cursor + 12, true)
      ]);
      cursor += 16;
    }

    references.push({
      boneName,
      type,
      points,
      planes,
      sourceRange: [start, cursor]
    });
  }

  if (cursor !== bytes.byteLength) {
    throw new Error(`Unconsumed BON data: cursor ${cursor} != byteLength ${bytes.byteLength}`);
  }

  // Build animation groups lookup table
  const groups = {};
  let groupOffset = 0;
  for (let g = 0; g < groupCount; g++) {
    const len = groupLengths[g];
    groups[g] = {
      first: groupOffset,
      length: len,
      looping: NATIVE_LOOPING_GROUPS.has(g)
    };
    groupOffset += len;
  }

  return {
    radius,
    boneCount,
    frameCount,
    groupCount,
    nativeParameters,
    groupLengths,
    groups,
    frameMetadata,
    frameMovementParameters,
    events,
    bones,
    tracks,
    references
  };
}

/**
 * Decode native EFF binary file into structured effect timeline and geometry.
 * Corroborated by REA FUN_00456110 (0x456110).
 *
 * @param {ArrayBuffer|Uint8Array} buffer
 * @returns {object} Decoded EFF record
 */
export function decodeNativeEff(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.byteLength < 25) {
    throw new Error(`Truncated EFF header: length ${bytes.byteLength} < 25`);
  }

  const meshCount = view.getUint8(0);
  const matrixAnimated = Boolean(view.getUint32(5, true));
  const frameCount = view.getUint16(9, true);
  const textureCount = view.getUint16(15, true);

  if (meshCount === 0 || meshCount > 64 || frameCount === 0 || frameCount > 4096 || textureCount > 256) {
    throw new Error(`Invalid EFF counts: meshes ${meshCount}, frames ${frameCount}, textures ${textureCount}`);
  }

  let cursor = 25;

  // Embedded texture images
  const images = [];
  for (let t = 0; t < textureCount; t++) {
    if (cursor + 4 > bytes.byteLength) {
      throw new Error(`Truncated EFF image ${t} size at ${cursor}`);
    }
    const size = view.getUint32(cursor, true);
    cursor += 4;
    if (cursor + size > bytes.byteLength) {
      throw new Error(`Truncated EFF image ${t} data at ${cursor}`);
    }
    const raw = bytes.subarray(cursor, cursor + size);
    images.push(size > 0 ? raw : null);
    cursor += size;
  }

  // Frame settings (24 bytes * frameCount: 5 floats + 1 uint32 textureIndex)
  // [0]: opacity, [1]: scaleX, [2]: scaleY, [3]: scaleZ, [4]: rotY (degrees), [5]: textureIndex
  if (cursor + frameCount * 24 > bytes.byteLength) {
    throw new Error(`Truncated EFF frame settings at ${cursor}`);
  }
  const settings = [];
  for (let f = 0; f < frameCount; f++) {
    const opacity = view.getFloat32(cursor, true);
    const scaleX = view.getFloat32(cursor + 4, true);
    const scaleY = view.getFloat32(cursor + 8, true);
    const scaleZ = view.getFloat32(cursor + 12, true);
    const rotY = view.getFloat32(cursor + 16, true);
    const textureIndex = view.getUint32(cursor + 20, true);
    settings.push([opacity, scaleX, scaleY, scaleZ, rotY, textureIndex]);
    cursor += 24;
  }

  // Mesh headers (16 bytes * meshCount: nv u16, ni u16, 12 pad bytes)
  if (cursor + meshCount * 16 > bytes.byteLength) {
    throw new Error(`Truncated EFF mesh table at ${cursor}`);
  }
  const meshHeaders = [];
  for (let m = 0; m < meshCount; m++) {
    const nv = view.getUint16(cursor, true);
    const ni = view.getUint16(cursor + 2, true);
    meshHeaders.push({ nv, ni });
    cursor += 16;
  }

  // Mesh geometries and per-frame matrix tracks
  const meshes = [];
  for (let m = 0; m < meshCount; m++) {
    const { nv, ni } = meshHeaders[m];
    if (nv === 0 || ni === 0 || ni % 3 !== 0) {
      throw new Error(`Invalid EFF mesh counts: nv ${nv}, ni ${ni}`);
    }
    const end = cursor + nv * 20 + ni * 2 + frameCount * 64;
    if (end > bytes.byteLength) {
      throw new Error(`Truncated EFF mesh ${m} geometry/track at ${cursor}`);
    }

    const positions = new Float32Array(nv * 3);
    const uvs = new Float32Array(nv * 2);

    for (let v = 0; v < nv; v++) {
      positions[v * 3] = view.getFloat32(cursor, true);
      positions[v * 3 + 1] = view.getFloat32(cursor + 4, true);
      positions[v * 3 + 2] = view.getFloat32(cursor + 8, true);
      uvs[v * 2] = view.getFloat32(cursor + 12, true);
      uvs[v * 2 + 1] = view.getFloat32(cursor + 16, true);
      cursor += 20;
    }

    const indices = new Uint16Array(ni);
    for (let idx = 0; idx < ni; idx++) {
      const vertIdx = view.getUint16(cursor, true);
      if (vertIdx >= nv) {
        throw new Error(`EFF index ${vertIdx} out of vertex bounds ${nv}`);
      }
      indices[idx] = vertIdx;
      cursor += 2;
    }

    const tracks = new Float32Array(frameCount * 16);
    for (let f = 0; f < frameCount; f++) {
      for (let elem = 0; elem < 16; elem++) {
        tracks[f * 16 + elem] = view.getFloat32(cursor, true);
        cursor += 4;
      }
    }

    meshes.push({
      positions,
      uvs,
      indices,
      tracks
    });
  }

  if (cursor !== bytes.byteLength) {
    throw new Error(`Unconsumed EFF data: cursor ${cursor} != byteLength ${bytes.byteLength}`);
  }

  return {
    meshCount,
    matrixAnimated,
    frameCount,
    textureCount,
    images,
    settings,
    meshes
  };
}

/**
 * Multiply 3D vector by 4x4 row-major Direct3D matrix.
 * x' = x*m0 + y*m4 + z*m8 + m12
 * y' = x*m1 + y*m5 + z*m9 + m13
 * z' = x*m2 + y*m6 + z*m10 + m14
 */
export function transformVector3(v, matrix) {
  const x = v[0], y = v[1], z = v[2];
  return [
    x * matrix[0] + y * matrix[4] + z * matrix[8] + matrix[12],
    x * matrix[1] + y * matrix[5] + z * matrix[9] + matrix[13],
    x * matrix[2] + y * matrix[6] + z * matrix[10] + matrix[14]
  ];
}

/**
 * Multiply two 4x4 row-major matrices: out = A * B.
 */
export function multiplyMatrices(a, b, out = new Float32Array(16)) {
  for (let i = 0; i < 4; i++) {
    const ai0 = a[i * 4], ai1 = a[i * 4 + 1], ai2 = a[i * 4 + 2], ai3 = a[i * 4 + 3];
    out[i * 4] = ai0 * b[0] + ai1 * b[4] + ai2 * b[8] + ai3 * b[12];
    out[i * 4 + 1] = ai0 * b[1] + ai1 * b[5] + ai2 * b[9] + ai3 * b[13];
    out[i * 4 + 2] = ai0 * b[2] + ai1 * b[6] + ai2 * b[10] + ai3 * b[14];
    out[i * 4 + 3] = ai0 * b[3] + ai1 * b[7] + ai2 * b[11] + ai3 * b[15];
  }
  return out;
}

/**
 * Compose world transformation matrix from position, Y-facing angle, and scale.
 */
export function composeActorMatrix(pose, out = new Float32Array(16)) {
  const c = Math.cos(pose.facing ?? 0);
  const s = Math.sin(pose.facing ?? 0);
  const scale = pose.scale ?? 1;

  out[0] = c * scale;
  out[1] = 0;
  out[2] = -s * scale;
  out[3] = 0;

  out[4] = 0;
  out[5] = scale;
  out[6] = 0;
  out[7] = 0;

  out[8] = s * scale;
  out[9] = 0;
  out[10] = c * scale;
  out[11] = 0;

  out[12] = pose.x ?? 0;
  out[13] = pose.y ?? 0;
  out[14] = pose.z ?? 0;
  out[15] = 1;

  return out;
}

/**
 * Represents a single animation clip/group from a BON file.
 */
export class NativeBonClip {
  constructor(groupId, firstFrame, length, looping, motionData) {
    this.groupId = groupId;
    this.firstFrame = firstFrame;
    this.length = length;
    this.looping = looping;
    this.motionData = motionData;
  }

  /**
   * Evaluate local frame index and global frame index at integer tick.
   */
  getFrameIndices(tick) {
    const local = this.looping
      ? (tick % this.length + this.length) % this.length
      : Math.min(Math.max(0, tick), this.length - 1);
    const global = this.firstFrame + local;
    return { local, global };
  }

  /**
   * Get frame movement float parameter at tick.
   */
  getMovement(tick) {
    const { global } = this.getFrameIndices(tick);
    return this.motionData.frameMovementParameters[global] ?? 0;
  }

  /**
   * Get attack reference type flag (metadata byte 0) at tick.
   */
  getAttackType(tick) {
    const { global } = this.getFrameIndices(tick);
    return this.motionData.frameMetadata[global]?.[0] ?? 0;
  }

  /**
   * Get events that trigger in the range (fromTick, toTick].
   */
  getEvents(fromTick, toTick, replay = false) {
    const events = [];
    for (const evt of this.motionData.events) {
      if (evt.group !== this.groupId) continue;
      const triggered = (replay && evt.frame === toTick) || (evt.frame > fromTick && evt.frame <= toTick);
      if (triggered) {
        events.push(evt);
      }
    }
    return events;
  }
}

/**
 * Skeleton managing bone matrix tracks and vertex/volume transformation.
 */
export class NativeSkeleton {
  constructor(bonData) {
    this.bonData = bonData;
    this.bonesByName = new Map();
    for (const bone of bonData.bones) {
      this.bonesByName.set(bone.name.toLowerCase(), bone);
    }
  }

  /**
   * Sample 4x4 matrix for a bone at a global frame index.
   */
  getBoneMatrix(boneName, globalFrame) {
    const bone = this.bonesByName.get(boneName.toLowerCase());
    if (!bone) return null;
    const clampedFrame = Math.max(0, Math.min(this.bonData.frameCount - 1, globalFrame));
    return bone.matrices.subarray(clampedFrame * 16, clampedFrame * 16 + 16);
  }

  /**
   * Transform a reference volume's points and planes to world space.
   */
  transformReference(ref, globalFrame, actorPose) {
    const boneMatrix = this.getBoneMatrix(ref.boneName, globalFrame);
    if (!boneMatrix) {
      throw new Error(`Bone ${ref.boneName} not found in skeleton`);
    }

    const actorMatrix = composeActorMatrix(actorPose);
    const worldBoneMatrix = multiplyMatrices(boneMatrix, actorMatrix);

    const worldPoints = ref.points.map(p => transformVector3(p, worldBoneMatrix));

    const worldPlanes = ref.planes.map(pl => {
      // Normal transforms by inverse transpose of worldBoneMatrix (or direct if orthogonal)
      const nx = pl[0], ny = pl[1], nz = pl[2], d = pl[3];
      // Sample origin transformed
      const pointOnPlane = [ -nx * d, -ny * d, -nz * d ];
      const transformedPoint = transformVector3(pointOnPlane, worldBoneMatrix);
      const transformedNormal = [
        nx * worldBoneMatrix[0] + ny * worldBoneMatrix[4] + nz * worldBoneMatrix[8],
        nx * worldBoneMatrix[1] + ny * worldBoneMatrix[5] + nz * worldBoneMatrix[9],
        nx * worldBoneMatrix[2] + ny * worldBoneMatrix[6] + nz * worldBoneMatrix[10]
      ];
      const len = Math.hypot(...transformedNormal);
      if (len > 0) {
        transformedNormal[0] /= len;
        transformedNormal[1] /= len;
        transformedNormal[2] /= len;
      }
      const newD = -(transformedNormal[0] * transformedPoint[0] +
                     transformedNormal[1] * transformedPoint[1] +
                     transformedNormal[2] * transformedPoint[2]);
      return [...transformedNormal, newD];
    });

    return {
      boneName: ref.boneName,
      type: ref.type,
      points: worldPoints,
      planes: worldPlanes
    };
  }
}

/**
 * Complete Native Animation Player.
 * Coordinates clip playback, 33ms time advancement, action transitions, and events.
 */
export class NativeAnimationPlayer {
  constructor(bonData) {
    this.bonData = bonData;
    this.skeleton = new NativeSkeleton(bonData);
    this.clips = new Map();

    for (let g = 0; g < bonData.groupCount; g++) {
      const info = bonData.groups[g];
      if (info && info.length > 0) {
        this.clips.set(g, new NativeBonClip(g, info.first, info.length, info.looping, bonData));
      }
    }

    this.group = 0;
    this.frame = 0;
    this.previousFrame = -1;
    this.frameTime = 0;
    this.finished = false;
    this.speed = 1.0;
    this.eventListeners = [];

    this.play(0);
  }

  /**
   * Switch active animation group.
   *
   * @param {number} groupId
   * @param {object} options
   */
  play(groupId, { looping = null, reset = true, preserveTime = false } = {}) {
    const clip = this.clips.get(groupId);
    if (!clip) return false;

    this.group = groupId;
    this.currentClip = clip;
    this.isLooping = looping !== null ? looping : clip.looping;

    if (reset) {
      if (!preserveTime) {
        this.frameTime = 0;
        this.frame = 0;
        this.previousFrame = -1;
      } else {
        this.frame = clip.getFrameIndices(Math.floor((this.frameTime + 1e-9) * NATIVE_ANIMATION_FPS)).local;
        this.previousFrame = this.frame - 1;
      }
      this.finished = false;
    }
    return true;
  }

  /**
   * Register event listener callback: fn(event, player).
   */
  onEvent(callback) {
    this.eventListeners.push(callback);
    return () => {
      const idx = this.eventListeners.indexOf(callback);
      if (idx >= 0) this.eventListeners.splice(idx, 1);
    };
  }

  /**
   * Advance animation by dt seconds.
   */
  step(dt) {
    if (!this.currentClip) return;

    this.frameTime += dt * this.speed;

    const tick = Math.floor((this.frameTime + 1e-9) * NATIVE_ANIMATION_FPS);
    const { local } = this.currentClip.getFrameIndices(tick);
    const currentFrame = local;

    if (!this.isLooping && tick >= this.currentClip.length - 1) {
      this.finished = true;
    }

    // Trigger events occurring in the traversed frame window
    if (this.eventListeners.length > 0) {
      const events = this.currentClip.getEvents(this.previousFrame, currentFrame);
      for (const evt of events) {
        for (const listener of this.eventListeners) {
          listener(evt, this);
        }
      }
    }

    this.previousFrame = currentFrame;
    this.frame = currentFrame;
  }

  /**
   * Get global frame index within the entire BON file.
   */
  getGlobalFrame() {
    return this.currentClip ? this.currentClip.firstFrame + this.frame : 0;
  }

  /**
   * Sample fractional clip frame pair and interpolation alpha.
   */
  getSample() {
    return sampleClipFrames(this.currentClip, this.frameTime * this.speed, NATIVE_ANIMATION_FPS, this.isLooping);
  }

  /**
   * Get interpolated 4x4 local bone matrix at the current fractional frameTime.
   */
  getInterpolatedBoneMatrix(boneName, out = new Float32Array(16)) {
    const bone = this.skeleton.bonesByName.get(boneName.toLowerCase());
    if (!bone) return null;
    const sample = this.getSample();
    if (!sample) return this.skeleton.getBoneMatrix(boneName, this.getGlobalFrame());
    return interpolateTrackMatrix(bone.matrices, sample.f0, sample.f1, sample.alpha, out);
  }

  /**
   * Get world transformation matrix for a specific bone (interpolated).
   */
  getBoneWorldMatrix(boneName, actorPose) {
    const boneMat = this.getInterpolatedBoneMatrix(boneName);
    if (!boneMat) return null;
    const actorMat = composeActorMatrix(actorPose);
    return multiplyMatrices(boneMat, actorMat);
  }

  /**
   * Get reference volumes transformed to actor world space.
   */
  getWorldReferences(actorPose) {
    const globalFrame = this.getGlobalFrame();
    return this.bonData.references.map(ref =>
      this.skeleton.transformReference(ref, globalFrame, actorPose)
    );
  }

  /**
   * Get current movement float parameter.
   */
  getCurrentMovement() {
    return this.currentClip ? this.currentClip.getMovement(this.frame) : 0;
  }

  /**
   * Get current attack reference type flag (metadata byte 0).
   */
  getCurrentAttackType() {
    return this.currentClip ? this.currentClip.getAttackType(this.frame) : 0;
  }
}

/**
 * Native Effect Player.
 * Manages active EFF instances spawned from BON events or game triggers.
 */
export class NativeEffectPlayer {
  constructor({ additiveSet = new Set(), effectTable = new Map() } = {}) {
    this.additiveSet = additiveSet;
    this.effectTable = effectTable;
    this.instances = [];
    this.nextInstanceId = 0;
  }

  /**
   * Register a decoded EFF template.
   */
  registerEffect(id, effData, isAdditive = false) {
    this.effectTable.set(String(id), effData);
    if (isAdditive) {
      this.additiveSet.add(String(id));
    }
  }

  /**
   * Spawn an effect from a BON event.
   */
  spawn(event, { ownerKey, actorPose, boneWorldMatrix = null, serial = 0 } = {}) {
    const effect = this.effectTable.get(String(event.effectId));
    if (!effect) return null;

    // Check if duplicate linked effect already exists for this owner
    if (event.linked && this.instances.some(i => i.ownerKey === ownerKey && i.event.index === event.index && i.serial === serial)) {
      return null;
    }

    const instanceId = ++this.nextInstanceId;
    const capturedPose = { ...actorPose };

    const instance = {
      id: instanceId,
      ownerKey,
      serial,
      event,
      effect,
      age: 0,
      frame: 0,
      capturedPose,
      boneWorldMatrix: boneWorldMatrix ? new Float32Array(boneWorldMatrix) : null,
      active: true,
      isAdditive: this.additiveSet.has(String(event.effectId))
    };

    this.instances.push(instance);
    return instance;
  }

  /**
   * Advance all active effects by dt seconds.
   *
   * @param {number} dt Delta time in seconds
   * @param {Map<string, object>} owners Map of ownerKey -> { active, group, pose, boneMatrix }
   */
  step(dt, owners = new Map()) {
    const kept = [];

    for (const inst of this.instances) {
      const owner = owners.get(inst.ownerKey);
      const end = Math.max(1, inst.effect.frameCount - 1);

      inst.age += dt;
      inst.frameFloat = inst.age * NATIVE_ANIMATION_FPS;
      inst.frame = Math.floor((inst.age + 1e-9) * NATIVE_ANIMATION_FPS);

      if (inst.frame >= end) {
        if (inst.event.linked && owner?.active && owner.group === inst.event.group) {
          inst.age %= (end / NATIVE_ANIMATION_FPS);
          inst.frameFloat = inst.age * NATIVE_ANIMATION_FPS;
          inst.frame %= end;
          kept.push(inst);
        }
        // Finite effect finishes
      } else {
        kept.push(inst);
      }
    }

    this.instances = kept;
  }

  /**
   * Evaluate render state for an effect instance.
   */
  evaluateInstance(inst, owner = null, cameraPose = null) {
    const maxFrame = inst.effect.frameCount - 1;
    const u = Number.isFinite(inst.frameFloat) ? Math.max(0, Math.min(maxFrame, inst.frameFloat)) : Math.min(inst.frame, maxFrame);
    const f0 = Math.floor(u + 1e-9);
    const alpha = f0 > u ? 0 : Math.max(0, Math.min(1, u - f0));
    const f1 = Math.min(maxFrame, f0 + 1);
    const setting = interpolateEffSettings(inst.effect.settings, f0, f1, f0 === f1 ? 0 : alpha);
    const opacity = Math.max(0, Math.min(1, Math.trunc(setting[0] * 255) / 255));
    const textureIndex = setting[5];
    const textureData = inst.effect.images[textureIndex] ?? null;

    const followActor = Boolean(inst.event.flags[3]);
    const pose = followActor && owner ? owner.pose : inst.capturedPose;

    const actorMatrix = composeActorMatrix(pose);
    let worldAnchor = actorMatrix;

    // Bone attachment (flags[2])
    if (inst.event.flags[2] && inst.event.bone && owner?.boneMatrix) {
      worldAnchor = multiplyMatrices(owner.boneMatrix, actorMatrix);
    }

    // Multiply event offset matrix
    worldAnchor = multiplyMatrices(inst.event.matrix, worldAnchor);

    const scale = inst.event.scale;
    const finalScale = [
      setting[1] * scale,
      setting[2] * scale,
      setting[3] * scale
    ];
    const rotYDegrees = setting[4];

    return {
      instanceId: inst.id,
      effectId: inst.event.effectId,
      frame: inst.frame,
      opacity,
      textureIndex,
      textureData,
      worldAnchor,
      scale: finalScale,
      rotYDegrees,
      isAdditive: inst.isAdditive,
      matrixAnimated: inst.effect.matrixAnimated,
      meshes: inst.effect.meshes
    };
  }

  /**
   * Reset all instances.
   */
  reset() {
    this.instances = [];
    this.nextInstanceId = 0;
  }
}
