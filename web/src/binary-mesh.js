/**
 * Compact binary container ("BM01") for BOTS 3D meshes and quantized bone tracks.
 *
 * Shared between Node server (on-demand encode + LRU cache) and browser client
 * (fast TypedArray decode with zero base64/JSON float parsing overhead).
 *
 * Motion tracks store:
 * - Upper-left 3x3 rotation/scale as Int16 scaled by per-track float32 `scale`
 *   (precision <= 0.00003 for normal rotations, zero overflow for scaled bosses).
 * - XYZ translation as exact IEEE-754 Float32.
 * - Constant 4th column [0, 0, 0, 1] reconstructed directly on decode.
 * - Structure-of-Arrays per track (all Int16 3x3 blocks, then all Float32 XYZ)
 *   for optimal Brotli/Gzip compression across frames.
 */

const MAGIC_0 = 0x42; // 'B'
const MAGIC_1 = 0x4d; // 'M'
const MAGIC_2 = 0x30; // '0'
const MAGIC_3 = 0x31; // '1'
const HEADER_BYTES = 8;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function align4(n) {
  return (n + 3) & ~3;
}

function decodeBase64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function isPureAffineTrack(floats, frameCount) {
  for (let f = 0; f < frameCount; f++) {
    const o = f * 16;
    if (
      Math.abs(floats[o + 3]) > 1e-4 ||
      Math.abs(floats[o + 7]) > 1e-4 ||
      Math.abs(floats[o + 11]) > 1e-4 ||
      Math.abs(floats[o + 15] - 1) > 1e-4
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Encodes a parsed mesh/motion JSON object into a BM01 Uint8Array.
 * Does not mutate the input object.
 */
export function encodeBinaryMesh(source) {
  const chunks = [];
  let binaryByteLength = 0;

  function pushAlignedBytes(bytes) {
    chunks.push(bytes);
    binaryByteLength += bytes.byteLength;
    const pad = align4(binaryByteLength) - binaryByteLength;
    if (pad > 0) {
      chunks.push(new Uint8Array(pad));
      binaryByteLength += pad;
    }
  }

  function pushFloat32(arr) {
    const f32 = arr instanceof Float32Array ? arr : Float32Array.from(arr);
    pushAlignedBytes(new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength));
    return f32.length;
  }

  function pushUint32(arr) {
    const u32 = arr instanceof Uint32Array ? arr : Uint32Array.from(arr);
    pushAlignedBytes(new Uint8Array(u32.buffer, u32.byteOffset, u32.byteLength));
    return u32.length;
  }

  function pushIndices(arr) {
    let maxIdx = 0;
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] > maxIdx) maxIdx = arr[i];
    }
    const use32 = maxIdx > 65535;
    const typed = use32 ? Uint32Array.from(arr) : Uint16Array.from(arr);
    pushAlignedBytes(new Uint8Array(typed.buffer, typed.byteOffset, typed.byteLength));
    return { count: typed.length, use32 };
  }

  function encodeMeshArray(meshes) {
    return meshes.map(mesh => {
      if (!mesh || typeof mesh !== 'object') return mesh;
      const out = {};
      for (const [k, v] of Object.entries(mesh)) {
        if (k === 'positions' || k === 'normals' || k === 'uvs' || k === 'uvs2' || k === 'colors' || k === 'indices') continue;
        out[k] = v;
      }
      const desc = {};
      if (Array.isArray(mesh.positions) || ArrayBuffer.isView(mesh.positions)) desc.p = pushFloat32(mesh.positions);
      if (Array.isArray(mesh.normals) || ArrayBuffer.isView(mesh.normals)) desc.n = pushFloat32(mesh.normals);
      if (Array.isArray(mesh.uvs) || ArrayBuffer.isView(mesh.uvs)) desc.u = pushFloat32(mesh.uvs);
      if (Array.isArray(mesh.uvs2) || ArrayBuffer.isView(mesh.uvs2)) desc.u2 = pushFloat32(mesh.uvs2);
      if (Array.isArray(mesh.colors) || ArrayBuffer.isView(mesh.colors)) desc.c = pushUint32(mesh.colors);
      if (Array.isArray(mesh.indices) || ArrayBuffer.isView(mesh.indices)) {
        const idxInfo = pushIndices(mesh.indices);
        desc.i = idxInfo.count;
        if (idxInfo.use32) desc.i32 = 1;
      }
      out.__bin = desc;
      return out;
    });
  }

  function encodeMotionTracks(tracks) {
    const descriptors = [];
    for (const [name, b64] of Object.entries(tracks)) {
      if (typeof b64 !== 'string') continue;
      const rawBytes = decodeBase64ToBytes(b64);
      const frameCount = Math.floor(rawBytes.byteLength / 64);
      const aligned = rawBytes.byteOffset % 4 === 0
        ? new Float32Array(rawBytes.buffer, rawBytes.byteOffset, frameCount * 16)
        : new Float32Array(rawBytes.slice(0, frameCount * 64).buffer);

      if (frameCount > 0 && isPureAffineTrack(aligned, frameCount)) {
        let maxAbs = 1.0;
        for (let f = 0; f < frameCount; f++) {
          const o = f * 16;
          for (const idx of [0, 1, 2, 4, 5, 6, 8, 9, 10]) {
            const a = Math.abs(aligned[o + idx]);
            if (a > maxAbs) maxAbs = a;
          }
        }
        const scale = maxAbs;
        const factor = 32767 / scale;
        const rot = new Int16Array(frameCount * 9);
        const pos = new Float32Array(frameCount * 3);
        for (let f = 0; f < frameCount; f++) {
          const o = f * 16;
          const r = f * 9;
          const p = f * 3;
          rot[r + 0] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 0] * factor)));
          rot[r + 1] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 1] * factor)));
          rot[r + 2] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 2] * factor)));
          rot[r + 3] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 4] * factor)));
          rot[r + 4] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 5] * factor)));
          rot[r + 5] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 6] * factor)));
          rot[r + 6] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 8] * factor)));
          rot[r + 7] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 9] * factor)));
          rot[r + 8] = Math.max(-32767, Math.min(32767, Math.round(aligned[o + 10] * factor)));
          pos[p + 0] = aligned[o + 12];
          pos[p + 1] = aligned[o + 13];
          pos[p + 2] = aligned[o + 14];
        }
        pushAlignedBytes(new Uint8Array(rot.buffer, rot.byteOffset, rot.byteLength));
        pushAlignedBytes(new Uint8Array(pos.buffer, pos.byteOffset, pos.byteLength));
        descriptors.push({ name, frames: frameCount, scale, q: 1 });
      } else {
        pushAlignedBytes(new Uint8Array(aligned.buffer, aligned.byteOffset, aligned.byteLength));
        descriptors.push({ name, frames: frameCount, q: 0 });
      }
    }
    return descriptors;
  }

  function transformDict(dict) {
    if (!dict || typeof dict !== 'object') return dict;
    if (Array.isArray(dict)) return dict.map(transformNode);
    const out = {};
    for (const [k, v] of Object.entries(dict)) {
      out[k] = transformNode(v);
    }
    return out;
  }

  function transformNode(node) {
    if (!node || typeof node !== 'object') return node;
    if (Array.isArray(node)) return node.map(transformNode);
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === 'meshes' || k === 'motion' || k === 'types' || k === 'actors' || k === 'effects') continue;
      out[k] = v;
    }
    if (Array.isArray(node.meshes)) {
      out.meshes = encodeMeshArray(node.meshes);
    } else if ('meshes' in node) {
      out.meshes = node.meshes;
    }
    if (node.motion && typeof node.motion === 'object' && node.motion.tracks && typeof node.motion.tracks === 'object' && !Array.isArray(node.motion.tracks)) {
      const mOut = {};
      for (const [mk, mv] of Object.entries(node.motion)) {
        if (mk === 'tracks' || mk === 'decoded') continue;
        mOut[mk] = mv;
      }
      mOut.__binTracks = encodeMotionTracks(node.motion.tracks);
      out.motion = mOut;
    } else if ('motion' in node) {
      out.motion = node.motion;
    }
    for (const key of ['types', 'actors', 'effects']) {
      if (key in node) {
        out[key] = transformDict(node[key]);
      }
    }
    return out;
  }

  const metaObj = transformNode(source);
  const metaBytes = textEncoder.encode(JSON.stringify(metaObj));
  const metaAligned = align4(metaBytes.byteLength);
  const totalBytes = HEADER_BYTES + metaAligned + binaryByteLength;
  const output = new Uint8Array(totalBytes);
  const view = new DataView(output.buffer);

  output[0] = MAGIC_0;
  output[1] = MAGIC_1;
  output[2] = MAGIC_2;
  output[3] = MAGIC_3;
  view.setUint32(4, metaBytes.byteLength, true);
  output.set(metaBytes, HEADER_BYTES);

  let offset = HEADER_BYTES + metaAligned;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export function isBinaryMeshBuffer(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return (
    bytes.byteLength >= HEADER_BYTES &&
    bytes[0] === MAGIC_0 &&
    bytes[1] === MAGIC_1 &&
    bytes[2] === MAGIC_2 &&
    bytes[3] === MAGIC_3
  );
}

/**
 * Decodes a BM01 ArrayBuffer / Uint8Array back into the exact mesh/motion
 * JS object structure expected by client-model.js and sector.js, with
 * motion.decoded pre-populated as Map<boneName, Float32Array>.
 */
export function decodeBinaryMesh(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isBinaryMeshBuffer(bytes)) {
    throw new Error('Invalid BM01 binary mesh header');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const metaLen = view.getUint32(4, true);
  const metaJson = textDecoder.decode(bytes.subarray(HEADER_BYTES, HEADER_BYTES + metaLen));
  const root = JSON.parse(metaJson);

  // Copy payload into an aligned ArrayBuffer if byteOffset isn't 4-byte aligned.
  const payloadStart = HEADER_BYTES + align4(metaLen);
  const alignedBuf = bytes.byteOffset % 4 === 0
    ? bytes.buffer
    : bytes.slice(payloadStart).buffer;
  let offset = bytes.byteOffset % 4 === 0 ? bytes.byteOffset + payloadStart : 0;

  function readFloat32(count) {
    const arr = new Float32Array(alignedBuf, offset, count);
    offset = align4(offset + count * 4);
    return arr;
  }

  function readUint32(count) {
    const arr = new Uint32Array(alignedBuf, offset, count);
    offset = align4(offset + count * 4);
    return arr;
  }

  function readInt16(count) {
    const arr = new Int16Array(alignedBuf, offset, count);
    offset = align4(offset + count * 2);
    return arr;
  }

  function readIndices(count, use32) {
    if (use32) {
      const arr = new Uint32Array(alignedBuf, offset, count);
      offset = align4(offset + count * 4);
      return Array.from(arr);
    }
    const arr = new Uint16Array(alignedBuf, offset, count);
    offset = align4(offset + count * 2);
    return Array.from(arr);
  }

  function restoreDict(dict) {
    if (!dict || typeof dict !== 'object') return;
    if (Array.isArray(dict)) {
      for (const item of dict) restoreNode(item);
      return;
    }
    for (const val of Object.values(dict)) {
      restoreNode(val);
    }
  }

  function restoreNode(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) restoreNode(item);
      return;
    }
    if (Array.isArray(node.meshes)) {
      for (const mesh of node.meshes) {
        const desc = mesh?.__bin;
        if (!desc) continue;
        delete mesh.__bin;
        if (desc.p !== undefined) mesh.positions = readFloat32(desc.p);
        if (desc.n !== undefined) mesh.normals = readFloat32(desc.n);
        if (desc.u !== undefined) mesh.uvs = readFloat32(desc.u);
        if (desc.u2 !== undefined) mesh.uvs2 = readFloat32(desc.u2);
        if (desc.c !== undefined) mesh.colors = readUint32(desc.c);
        if (desc.i !== undefined) mesh.indices = readIndices(desc.i, Boolean(desc.i32));
      }
    }
    if (node.motion && Array.isArray(node.motion.__binTracks)) {
      const descriptors = node.motion.__binTracks;
      delete node.motion.__binTracks;
      const decoded = new Map();
      for (const tr of descriptors) {
        const frames = tr.frames;
        if (tr.q) {
          const rot = readInt16(frames * 9);
          const pos = readFloat32(frames * 3);
          const mats = new Float32Array(frames * 16);
          const inv = tr.scale / 32767;
          for (let f = 0; f < frames; f++) {
            const o = f * 16;
            const r = f * 9;
            const p = f * 3;
            mats[o + 0] = rot[r + 0] * inv;
            mats[o + 1] = rot[r + 1] * inv;
            mats[o + 2] = rot[r + 2] * inv;
            mats[o + 3] = 0;
            mats[o + 4] = rot[r + 3] * inv;
            mats[o + 5] = rot[r + 4] * inv;
            mats[o + 6] = rot[r + 5] * inv;
            mats[o + 7] = 0;
            mats[o + 8] = rot[r + 6] * inv;
            mats[o + 9] = rot[r + 7] * inv;
            mats[o + 10] = rot[r + 8] * inv;
            mats[o + 11] = 0;
            mats[o + 12] = pos[p + 0];
            mats[o + 13] = pos[p + 1];
            mats[o + 14] = pos[p + 2];
            mats[o + 15] = 1;
          }
          decoded.set(tr.name, mats);
        } else {
          const mats = new Float32Array(readFloat32(frames * 16));
          decoded.set(tr.name, mats);
        }
      }
      node.motion.decoded = decoded;
      node.motion.tracks = Object.fromEntries(decoded);
    }
    for (const key of ['types', 'actors', 'effects']) {
      if (node[key] && typeof node[key] === 'object') restoreDict(node[key]);
    }
  }

  restoreNode(root);
  return root;
}
