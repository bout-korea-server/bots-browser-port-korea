import {
  NATIVE_FIELD_GUN_SPAWN_OPCODE,
  NATIVE_FIELD_GUN_IMPACT_OPCODE,
  nativeFieldGunSpawnPacket,
  nativeFieldGunReceive,
  nativeFieldGunImpactPacket,
  nativeFieldGunImpactReceive,
} from './sector-field-gun.js';
import {
  nativeMonsterBulletImpactPacket,
  nativeMonsterBulletImpactReceive,
  nativeMonsterBulletRecoilPacket,
  nativeMonsterBulletRecoilReceive,
} from './sector-enemy-ranged.js';

export const NATIVE_P2P_OPCODE=Object.freeze({
  MATCH_CHAT:0x01f4,
  PLAYER_LOADED:0x0bb9,
  PLAYER_WALK:0x0bc3,
  PLAYER_IDLE:0x0bc4,
  PLAYER_JUMP:0x0bc5,
  PLAYER_ATTACK:0x0bc6,
  PLAYER_RUN:0x0bc7,
  PLAYER_BRAKE:0x0bc8,
  PLAYER_TRANSFORM_ACTION:0x0bcb,
  PLAYER_SPECIAL_MOTION:0x0bcc,
  FIELD_GUN_SPAWN:NATIVE_FIELD_GUN_SPAWN_OPCODE,
  BULLET_PLAYER_IMPACT:0x0bce,
  PLAYER_GUARD:0x0bd4,
  PLAYER_GUARD_RELEASE:0x0bd5,
  PLAYER_GUARD_HIT:0x0bd6,
  PLAYER_STUN_RESET:0x0bd7,
  PLAYER_RECOVERY_LANDING:0x0bd9,
  PLAYER_TRANSFORM:0x0bdb,
  PLAYER_VITALS:0x0bdc,
  PLAYER_EVADE:0x0bdd,
  PLAYER_ALT_MOTION:0x0bde,
  PLAYER_QUICK_RECOVERY:0x0bdf,
  PLAYER_TRANS_QUICK_RECOVERY:0x0be0,
  PLAYER_WING_RUN:0x0be1,
  CLOCK_PING:0x0c12,
  CLOCK_PONG:0x0c13,
  PEER_PING:0x0c12,
  PEER_PONG:0x0c13,
  NPC_WALK:0x0c27,
  NPC_IDLE:0x0c28,
  NPC_JUMP:0x0c29,
  NPC_ATTACK:0x0c2a,
  NPC_RUN:0x0c2b,
  NPC_BRAKE:0x0c2c,
  FIELD_GUN_IMPACT:NATIVE_FIELD_GUN_IMPACT_OPCODE,
  NPC_DIE:0x0c33,
  NPC_KNOCKDOWN:0x0c34,
  NPC_GETUP:0x0c35,
  NPC_TARGET:0x0c36,
  NPC_TARGET_LOST:0x0c37,
  SECTOR_BLOCK_ADVANCE:0x0c38,
  NPC_REBIRTH:0x0c39,
  NPC_RECOVERY_REQUEST:0x0c3a,
  NPC_GUARD:0x0c3b,
  NPC_GUARD_LOOP:0x0c3c,
  NPC_GUARD_RELEASE:0x0c3d,
  NPC_GUARD_PUSHBACK:0x0c3e,
  NPC_SET_ACTION:0x0c3f,
  NPC_RANGED_SHOT:0x0c40,
  NPC_ALIGN:0x0c41,
  PLAYER_HIT:0x0c42,
  BULLET_NPC_RECOIL:0x0c43,
  NPC_PLAYER_HIT:0x0c44,
  NPC_NPC_HIT:0x0c45,
  BASE_COMMAND:0x0c46,
  MERCENARY_SUMMON:0x0c47,
  MERCENARY_REMOVE:0x0c48,
  BASE_OBJECT_HP:0x0c81,
  HOLODECK_TILE_BREAK:0x0c81,
  BATTLE_CONVEYOR_SWITCH:0x0c82,
  BASE_OBJECT_FULL:0x0c83,
  PUSHABLE_OBJECT_HIT:0x0c83,
  BASE_SYNC:0x0c84,
});

export const NATIVE_AUX_OPCODE=Object.freeze({
  ROOM_INFO_REQ:0xa032,
  ROOM_INFO_ACK:0xa41a,
  RELAY_PING:0xa036,
  RELAY_PONG:0xa037,
  UDP_RELAY_BATCH:0xa038,
  RELAY_STATUS:0xa039,
  ROOM_PEERS_ACK:0xa41d,
});

const dv = bytes => bytes instanceof DataView ? bytes : new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const readVec3 = (view, offset) => [view.getFloat32(offset, true), view.getFloat32(offset + 4, true), view.getFloat32(offset + 8, true)];
const writeVec3 = (view, offset, vec = [0, 0, 0]) => {
  view.setFloat32(offset, vec[0] ?? 0, true);
  view.setFloat32(offset + 4, vec[1] ?? 0, true);
  view.setFloat32(offset + 8, vec[2] ?? 0, true);
};

// 0x583850 (`0x0bc3..0x0bde`) attack selector <-> BON action group table from 0x491930.
const ATTACK_GROUP_TO_SELECTOR = new Map([
  [7, 0], [8, 1], [9, 2], [10, 3], [11, 4], [12, 5], [13, 6], [14, 7],
  [35, 8], [34, 9], [33, 10],
  [57, 11], [58, 12], [59, 13], [60, 14], [61, 15], [62, 16],
  [63, 17], [64, 18], [65, 19], [66, 20], [67, 21],
]);
const SELECTOR_TO_ATTACK_GROUP = new Map([...ATTACK_GROUP_TO_SELECTOR.entries()].map(([g, s]) => [s, g]));
const JUMP_GROUP_TO_SELECTOR = new Map([[4, 0], [5, 1], [6, 2], [76, 3]]);
const SELECTOR_TO_JUMP_GROUP = new Map([[0, 4], [1, 5], [2, 6], [3, 76]]);
const NATIVE_BROADCAST_PLAYER_GROUPS = new Set([
  0, 1, 2, 3, 4, 5, 6, 23, 25, 27, 29, 30, 36, 68, 70, 73, 75, 76,
  ...ATTACK_GROUP_TO_SELECTOR.keys(),
]);

export function isNativeBroadcastPlayerGroup(group) {
  return NATIVE_BROADCAST_PLAYER_GROUPS.has(group);
}

// 0x491930 action -> native opcode mapping for local player state broadcasts.
export function nativePlayerActionOpcode(group) {
  switch (group) {
    case 0: return 0x0bc4;
    case 1: return 0x0bc3;
    case 2: return 0x0bc7;
    case 3: case 73: return 0x0bc8;
    case 4: case 5: case 6: case 76: return 0x0bc5;
    case 23: return 0x0bcb;
    case 25: return 0x0bcc;
    case 27: return 0x0bd4;
    case 29: return 0x0bd5;
    case 30: return 0x0bd7;
    case 36: return 0x0bdd;
    case 68: return 0x0bdf;
    case 70: return 0x0be0;
    case 75: return 0x0be1;
    default: return ATTACK_GROUP_TO_SELECTOR.has(group) ? 0x0bc6 : 0x0bc4;
  }
}

export function encodeMatchChatPacket({ slot = 0, text = '' } = {}) {
  const safeText = String(text);
  const body = new Uint8Array(safeText.length + 1);
  for (let i = 0; i < safeText.length; i++) body[i] = safeText.charCodeAt(i) & 0xff;
  const out = new Uint8Array(7 + body.length);
  const view = new DataView(out.buffer);
  view.setUint16(0, 0x01f4, true);
  view.setUint8(4, slot & 0xff);
  out.set(body, 7);
  return out;
}

function encodeSlotPacket(opcode, slot = 0) {
  const out = new Uint8Array(6);
  const view = new DataView(out.buffer);
  view.setUint16(0, opcode, true);
  view.setUint8(4, slot & 0xff);
  return out;
}

export function encodePlayerLoadedPacket(slot = 0) {
  return encodeSlotPacket(0x0bb9, slot);
}

export function encodePlayerRecoveryLandingPacket(slot = 0) {
  return encodeSlotPacket(NATIVE_P2P_OPCODE.PLAYER_RECOVERY_LANDING, slot);
}

function encodePeerKeepalivePacket(opcode, { slot = 0, timestamp = 0 } = {}) {
  const out = new Uint8Array(0x0a);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, opcode, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint32(0x06, timestamp >>> 0, true);
  return out;
}

export function encodePeerPingPacket(opts = {}) {
  return encodePeerKeepalivePacket(NATIVE_P2P_OPCODE.PEER_PING, opts);
}

export function encodePeerPongPacket(opts = {}) {
  return encodePeerKeepalivePacket(NATIVE_P2P_OPCODE.PEER_PONG, opts);
}

// Native 0x593780 (called via 0x58a184) & 0x583e22 (0x0c13 pong ring):
// broadcasts 0x0c12 when (nowMs - lastPingAtMs) > 1000, grants a 15000 ms match grace,
// then marks a peer stale when >= 5 of the last 10 RTT samples are invalid or > 2000 ms,
// or when (nowMs - lastPongAt) > 100000 ms.
export const NATIVE_PEER_PING_INTERVAL_MS = 1000;
export const NATIVE_PEER_LIVENESS_GRACE_MS = 15000;
export const NATIVE_PEER_RTT_WINDOW = 10;
export const NATIVE_PEER_RTT_BAD_MS = 2000;
export const NATIVE_PEER_RTT_BAD_LIMIT = 5;
export const NATIVE_PEER_SILENCE_MS = 100000;

export function nativePeerLinkStale(remote, nowMs, matchStartMs = 0) {
  if (!remote) return true;
  if (remote.wsDisconnected) return false;
  const now = nowMs >>> 0;
  const graceStart = (remote.livenessGraceStartMs ?? matchStartMs) >>> 0;
  if (((now - graceStart) >>> 0) <= NATIVE_PEER_LIVENESS_GRACE_MS) return false;
  const samples = remote.rttSamples ?? [];
  let bad = 0;
  for (let i = 0; i < NATIVE_PEER_RTT_WINDOW; i++) {
    const entry = samples[i];
    if (!entry?.valid || (entry.rttMs >>> 0) > NATIVE_PEER_RTT_BAD_MS) bad++;
  }
  if (bad >= NATIVE_PEER_RTT_BAD_LIMIT) return true;
  const lastAliveAt = Math.max((remote.lastPongAt ?? 0) >>> 0, (remote.lastPacketAt ?? 0) >>> 0) >>> 0;
  return ((now - lastAliveAt) >>> 0) > NATIVE_PEER_SILENCE_MS;
}

export function encodeSectorBlockAdvancePacket(slot,section){
  if(!Number.isInteger(slot)||slot<0||slot>7||!Number.isInteger(section)||section<0||section>0x7fffffff)
    throw new RangeError('Invalid Sector section advance');
  const packet=new Uint8Array(0x29),view=new DataView(packet.buffer);
  view.setUint16(0,NATIVE_P2P_OPCODE.SECTOR_BLOCK_ADVANCE,true);
  view.setUint8(4,slot);
  view.setInt32(0x25,section,true);
  return packet;
}

export function encodePlayerActionPacket({
  slot = 0, group = 0, direction = 0, position = [0, 0, 0], velocity = [0, 0, 0],
  actionSerial = 0, transformed = false, subflag = false, guardTurnAbility = 0,
  skillParam = -1, arg4Nz = false, flag5ec = false, arg5Nz = false,
  sourceSlot = slot, targetSlot = slot, evadeVal = 0, guardVal = 0,
  evadeGroup = evadeVal || 36, evadeFrame = guardVal || 0,
  reason = 0, alternateModel = false, specialMode = false,
} = {}) {
  const opcode = nativePlayerActionOpcode(group);
  if (opcode === 0x0bc3 || opcode === 0x0bc4 || opcode === 0x0bc7 || opcode === 0x0be1) {
    const out = new Uint8Array(0x25);
    const view = new DataView(out.buffer);
    view.setUint16(0x00, opcode, true);
    view.setUint8(0x04, slot & 0xff);
    view.setUint8(0x06, direction & 0xff);
    writeVec3(view, 0x07, position);
    writeVec3(view, 0x13, velocity);
    view.setUint32(0x1f, actionSerial >>> 0, true);
    view.setUint8(0x23, transformed ? 1 : 0);
    view.setUint8(0x24, (alternateModel || subflag) ? 1 : 0);
    return out;
  }
  if (opcode === 0x0bc8 || opcode === 0x0bd5 || opcode === 0x0bdf || opcode === 0x0be0) {
    const out = new Uint8Array(0x23);
    const view = new DataView(out.buffer);
    view.setUint16(0x00, opcode, true);
    view.setUint8(0x04, slot & 0xff);
    view.setUint8(0x06, direction & 0xff);
    writeVec3(view, 0x07, position);
    writeVec3(view, 0x13, velocity);
    view.setUint32(0x1f, actionSerial >>> 0, true);
    return out;
  }
  if (opcode === 0x0bcc) {
    const out = new Uint8Array(0x23);
    const view = new DataView(out.buffer);
    view.setUint16(0x00, 0x0bcc, true);
    view.setUint8(0x04, slot & 0xff);
    writeVec3(view, 0x06, position);
    writeVec3(view, 0x12, velocity);
    view.setUint8(0x1e, direction & 0xff);
    view.setUint32(0x1f, actionSerial >>> 0, true);
    return out;
  }
  if (opcode === 0x0bc5) {
    const out = new Uint8Array(0x27);
    const view = new DataView(out.buffer);
    view.setUint16(0x00, 0x0bc5, true);
    view.setUint8(0x04, slot & 0xff);
    view.setUint8(0x06, direction & 0xff);
    writeVec3(view, 0x07, position);
    writeVec3(view, 0x13, velocity);
    view.setUint16(0x1f, JUMP_GROUP_TO_SELECTOR.get(group) ?? 0, true);
    view.setUint8(0x21, arg4Nz ? 1 : 0);
    view.setUint32(0x22, actionSerial >>> 0, true);
    view.setUint8(0x26, transformed ? 1 : 0);
    return out;
  }
  if (opcode === 0x0bc6) {
    const out = new Uint8Array(0x2f);
    const view = new DataView(out.buffer);
    view.setUint16(0x00, 0x0bc6, true);
    view.setUint8(0x04, slot & 0xff);
    view.setUint8(0x06, direction & 0xff);
    writeVec3(view, 0x07, position);
    writeVec3(view, 0x13, velocity);
    view.setUint16(0x1f, ATTACK_GROUP_TO_SELECTOR.get(group) ?? 0, true);
    view.setUint8(0x23, arg4Nz ? 1 : 0);
    view.setUint8(0x24, flag5ec ? 1 : 0);
    view.setUint8(0x25, arg5Nz ? 1 : 0);
    view.setUint32(0x26, actionSerial >>> 0, true);
    view.setUint32(0x2a, skillParam >>> 0, true);
    view.setUint8(0x2e, transformed ? 1 : 0);
    return out;
  }
  if (opcode === 0x0bcb) {
    return encodePlayerTransformLifecyclePacket({
      slot, direction, position, velocity, actionSerial, reason, alternateModel, specialMode,
    });
  }
  if (opcode === 0x0bd4) {
    const out = new Uint8Array(0x24);
    const view = new DataView(out.buffer);
    view.setUint16(0x00, 0x0bd4, true);
    view.setUint8(0x04, slot & 0xff);
    view.setUint8(0x06, direction & 0xff);
    writeVec3(view, 0x07, position);
    writeVec3(view, 0x13, velocity);
    view.setUint32(0x1f, actionSerial >>> 0, true);
    view.setUint8(0x23, guardTurnAbility ? 1 : 0);
    return out;
  }
  if (opcode === 0x0bd7) {
    const out = new Uint8Array(0x25);
    const view = new DataView(out.buffer);
    view.setUint16(0x00, 0x0bd7, true);
    view.setUint8(0x04, slot & 0xff);
    view.setUint16(0x06, targetSlot & 0xffff, true);
    view.setUint8(0x08, direction & 0xff);
    writeVec3(view, 0x09, position);
    writeVec3(view, 0x15, velocity);
    view.setUint32(0x21, actionSerial >>> 0, true);
    return out;
  }
  const out = new Uint8Array(0x2b);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0bdd, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint8(0x06, direction & 0xff);
  writeVec3(view, 0x07, position);
  writeVec3(view, 0x13, velocity);
  view.setUint32(0x1f, actionSerial >>> 0, true);
  view.setInt16(0x23, sourceSlot, true);
  view.setUint16(0x25, targetSlot, true);
  view.setUint16(0x27, evadeGroup, true);
  view.setUint16(0x29, evadeFrame, true);
  return out;
}

export function encodePlayerTransformLifecyclePacket({
  slot = 0, direction = 0, position = [0, 0, 0], velocity = [0, 0, 0],
  actionSerial = 0, reason = 0, alternateModel = false, specialMode = false,
} = {}) {
  const out = new Uint8Array(0x27);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0bcb, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint8(0x06, direction & 0xff);
  writeVec3(view, 0x07, position);
  writeVec3(view, 0x13, velocity);
  view.setUint32(0x1f, actionSerial >>> 0, true);
  view.setUint16(0x23, reason & 0xffff, true);
  view.setUint8(0x25, alternateModel ? 1 : 0);
  view.setUint8(0x26, specialMode ? 1 : 0);
  return out;
}

export function encodePlayerTransformPacket({ slot = 0, reason = 0, modelKey = 0 } = {}) {
  const out = new Uint8Array(0x0c);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0bdb, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint16(0x06, reason & 0xffff, true);
  view.setUint32(0x08, modelKey >>> 0, true);
  return out;
}

export function encodePlayerVitalsPacket({ slot = 0, hp = 0, alive = null, flags = 0 } = {}) {
  const out = new Uint8Array(0x13);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, NATIVE_P2P_OPCODE.PLAYER_VITALS, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint8(0x05, flags & 0xff);
  view.setInt32(0x06, Math.trunc(hp), true);
  for (let i = 0; i < 8; i++) {
    const isAlive = Array.isArray(alive) ? Boolean(alive[i]) : (i === slot ? hp > 0 : false);
    view.setUint8(0x0b + i, isAlive ? 1 : 0);
  }
  return out;
}

export function encodePlayerReactionPosePacket({
  slot = 0, group = 0, direction = 0, position = [0, 0, 0], velocity = [0, 0, 0],
  actionSerial = 0, transformed = false, alternateModel = false,
} = {}) {
  const out = new Uint8Array(0x27);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, NATIVE_P2P_OPCODE.PLAYER_ALT_MOTION, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint8(0x05, group & 0xff);
  view.setUint8(0x06, direction & 0xff);
  writeVec3(view, 0x07, position);
  writeVec3(view, 0x13, velocity);
  view.setUint32(0x1f, actionSerial >>> 0, true);
  view.setUint8(0x23, transformed ? 1 : 0);
  view.setUint8(0x24, alternateModel ? 1 : 0);
  return out;
}

export function encodePlayerCombatLabelPacket({ slot = 0, targetSlot = slot, labelCode = 3 } = {}) {
  return encodePlayerTransformPacket({ slot, reason: targetSlot, modelKey: labelCode });
}

export function encodePlayerGuardHitPacket({
  slot = 0, attackerSlot = -1, targetSlot = slot, position = [0, 0, 0], velocity = [0, 0, 0],
  direction = 0, actionSerial = 0, damage = 0,
} = {}) {
  const out = new Uint8Array(0x2b);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0bd6, true);
  view.setUint8(0x04, slot & 0xff);
  view.setInt16(0x06, attackerSlot, true);
  view.setInt16(0x08, targetSlot, true);
  writeVec3(view, 0x0a, position);
  writeVec3(view, 0x16, velocity);
  view.setUint8(0x22, direction & 0xff);
  view.setUint32(0x23, actionSerial >>> 0, true);
  view.setInt32(0x27, damage | 0, true);
  return out;
}

export function encodePlayerHitPacket({
  slot = 0, heading = 0, sourceSlot = slot, targetSlot = slot,
  position = [0, 0, 0], velocity = [0, 0, 0], impactClass = 0, sourceFrame = 0,
  damage = 0, targetHp = 0, slide = false, actionSerial = 0,
} = {}) {
  const out = new Uint8Array(0x30);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0c42, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint8(0x06, heading & 0xff);
  view.setUint16(0x07, sourceSlot & 0xffff, true);
  view.setUint16(0x09, targetSlot & 0xffff, true);
  writeVec3(view, 0x0b, position);
  writeVec3(view, 0x17, velocity);
  view.setUint16(0x23, impactClass & 0xffff, true);
  view.setUint16(0x25, sourceFrame & 0xffff, true);
  view.setUint16(0x27, damage & 0xffff, true);
  view.setUint16(0x29, targetHp & 0xffff, true);
  view.setUint8(0x2b, slide ? 1 : 0);
  view.setUint32(0x2c, actionSerial >>> 0, true);
  return out;
}

export function encodeNpcTargetPacket({
  slot = 0, npcId = 0, direction = 0, position = [0, 0, 0], velocity = [0, 0, 0],
  actionSerial = 0, targetSlot = -1,
} = {}) {
  const out = new Uint8Array(0x27);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0c36, true);
  view.setUint8(0x04, slot & 0xff);
  view.setInt16(0x06, npcId, true);
  view.setUint8(0x08, direction & 0xff);
  writeVec3(view, 0x09, position);
  writeVec3(view, 0x15, velocity);
  view.setUint32(0x21, actionSerial >>> 0, true);
  view.setInt16(0x25, targetSlot, true);
  return out;
}

export function encodeNpcJumpPacket({
  slot = 0, npcId = 0, direction = 0, position = [0, 0, 0], velocity = [0, 0, 0],
  selector = 0, actionSerial = 0, attackFrame = 0,
} = {}) {
  const out = new Uint8Array(0x2b);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0c29, true);
  view.setUint8(0x04, slot & 0xff);
  view.setInt16(0x06, npcId, true);
  view.setUint8(0x08, direction & 0xff);
  writeVec3(view, 0x09, position);
  writeVec3(view, 0x15, velocity);
  view.setUint16(0x21, selector & 0xffff, true);
  view.setUint32(0x23, actionSerial >>> 0, true);
  view.setUint32(0x27, attackFrame >>> 0, true);
  return out;
}

export function encodeNpcActionPacket({
  slot = 0, opcode = 0x0c3f, npcId = 0, group = 0, direction = 0,
  position = [0, 0, 0], velocity = [0, 0, 0], actionSerial = 0,
} = {}) {
  const out = new Uint8Array(opcode === 0x0c3f ? 0x28 : opcode === 0x0c3a ? 0x26 : 0x25);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, opcode, true);
  view.setUint8(0x04, slot & 0xff);
  view.setInt16(0x06, npcId, true);
  if (opcode === 0x0c3f) {
    view.setInt16(0x08, group, true);
    view.setUint8(0x0a, direction & 0xff);
    writeVec3(view, 0x0b, position);
    writeVec3(view, 0x17, velocity);
    view.setUint32(0x23, actionSerial >>> 0, true);
    return out;
  }
  view.setUint8(0x08, direction & 0xff);
  writeVec3(view, 0x09, position);
  writeVec3(view, 0x15, velocity);
  view.setUint32(0x21, actionSerial >>> 0, true);
  return out;
}

export function encodeBaseCommandPacket({ slot = 0, command = 3 } = {}) {
  const out = new Uint8Array(10);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, NATIVE_P2P_OPCODE.BASE_COMMAND, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint32(0x06, command >>> 0, true);
  return out;
}

export function nativeHolodeckTileBreakPacket({ slot = 0, instanceIndex = 0, resource = 5 } = {}) {
  const out = new Uint8Array(22);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, NATIVE_P2P_OPCODE.HOLODECK_TILE_BREAK, true);
  view.setUint8(0x04, slot & 0xff);
  if (resource === 5) {
    view.setInt32(0x0a, instanceIndex, true);
  } else {
    // Browser extension for intermediate cracks.
    view.setInt32(0x08, instanceIndex, true);
    view.setUint8(0x0c, resource);
  }
  return out;
}

// 48a06f/48a161: slot +4, direction dword +0x12, 22 bytes.
export function encodeBattleConveyorSwitch({slot, direction}) {
  const out = new Uint8Array(22);
  const view = new DataView(out.buffer);
  view.setUint16(0, NATIVE_P2P_OPCODE.BATTLE_CONVEYOR_SWITCH, true);
  view.setUint8(4, slot);
  view.setUint32(0x12, direction, true);
  return out;
}

// 0x489940 -> 0x0c83 (118B = 0x76): [0x0c83 u16][0x76 u16][slot u8 @4][0][group u32 @6][frame u32 @10]
// [matrix 16xf32 @0x0e][objId u32 @0x4e][instanceIdx u32 @0x52][defaultSpeed f32 @0x56][power f32 @0x5a]
// [dir 3xf32 @0x5e][speed f32 @0x6a][friction f32 @0x6e][minSpeed f32 @0x72].
export function nativePushableObjectHitPacket({
  slot = 0, group = 0, frame = 0, matrix = null, objId = 0, instanceIndex = 0,
  defaultSpeed = 28.5, power = 0.1, dir = [0, 0, 0], speed = 0, friction = -0.4, minSpeed = 0.2,
} = {}) {
  const out = new Uint8Array(118);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, NATIVE_P2P_OPCODE.PUSHABLE_OBJECT_HIT, true);
  view.setUint16(0x02, 118, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint32(0x06, group >>> 0, true);
  view.setUint32(0x0a, frame >>> 0, true);
  for (let i = 0; i < 16; i++) {
    const def = (i === 0 || i === 5 || i === 10 || i === 15) ? 1 : 0;
    view.setFloat32(0x0e + i * 4, Number.isFinite(matrix?.[i]) ? matrix[i] : def, true);
  }
  view.setUint32(0x4e, objId >>> 0, true);
  view.setUint32(0x52, instanceIndex >>> 0, true);
  view.setFloat32(0x56, defaultSpeed, true);
  view.setFloat32(0x5a, power, true);
  writeVec3(view, 0x5e, dir);
  view.setFloat32(0x6a, speed, true);
  view.setFloat32(0x6e, friction, true);
  view.setFloat32(0x72, minSpeed, true);
  return out;
}

export function encodeNpcRangedShotPacket({
  slot = 0, npcId = 0, bulletType = 0, angleDeg = 0, position = [0, 0, 0],
  velocity = [0, 0, 0], actionSerial = 0, bulletId, launchDamage,
} = {}) {
  const hasLaunchDamage=launchDamage!==undefined;
  if(hasLaunchDamage&&(!Number.isInteger(launchDamage)||launchDamage<0||launchDamage>0x7fffffff||
    !Number.isInteger(bulletId)||bulletId<0||bulletId>0xffffffff))
    throw new RangeError('Invalid NPC projectile launch record');
  const out=new Uint8Array(hasLaunchDamage?0x34:bulletId===undefined?0x2c:0x30);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0c40, true);
  view.setUint8(0x04, slot & 0xff);
  view.setInt16(0x06, npcId, true);
  view.setUint32(0x08, bulletType >>> 0, true);
  view.setInt32(0x0c, angleDeg | 0, true);
  writeVec3(view, 0x10, position);
  writeVec3(view, 0x1c, velocity);
  view.setUint32(0x28, actionSerial >>> 0, true);
  if(bulletId!==undefined)view.setUint32(0x2c,bulletId,true);
  if(hasLaunchDamage)view.setInt32(0x30,launchDamage,true);
  return out;
}

export function encodeNpcPlayerHitPacket({
  slot = 0, heading = 0, npcId = 0, targetSlot = 0, position = [0, 0, 0],
  velocity = [0, 0, 0], impactClass = 0, sourceGroup = 7, sourceFrame = 0,
  damage = 0, slide = false, actionSerial = 0,
} = {}) {
  const out = new Uint8Array(0x32);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0c44, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint8(0x06, heading & 0xff);
  view.setInt16(0x07, npcId, true);
  view.setInt16(0x09, targetSlot, true);
  writeVec3(view, 0x0b, position);
  writeVec3(view, 0x17, velocity);
  view.setUint16(0x23, impactClass & 0xffff, true);
  view.setUint16(0x25, sourceGroup & 0xffff, true);
  view.setUint16(0x27, sourceFrame & 0xffff, true);
  view.setInt32(0x29, damage | 0, true);
  view.setUint8(0x2d, slide ? 1 : 0);
  view.setUint32(0x2e, actionSerial >>> 0, true);
  return out;
}

export function encodeNpcNpcHitPacket({
  slot = 0, heading = 0, targetId = 0, sourceId = 0, position = [0, 0, 0],
  velocity = [0, 0, 0], reaction = 17, sourceFrame = 0, damage = 0, targetHp = 0,
  slide = false, actionSerial = 0,
} = {}) {
  const out = new Uint8Array(0x30);
  const view = new DataView(out.buffer);
  view.setUint16(0x00, 0x0c45, true);
  view.setUint8(0x04, slot & 0xff);
  view.setUint8(0x06, heading & 0xff);
  view.setInt16(0x07, targetId, true);
  view.setInt16(0x09, sourceId, true);
  writeVec3(view, 0x0b, position);
  writeVec3(view, 0x17, velocity);
  view.setUint16(0x23, reaction & 0xffff, true);
  view.setUint16(0x25, sourceFrame & 0xffff, true);
  view.setUint16(0x27, damage & 0xffff, true);
  view.setUint16(0x29, targetHp & 0xffff, true);
  view.setUint8(0x2b, slide ? 1 : 0);
  view.setUint32(0x2c, actionSerial >>> 0, true);
  return out;
}

export function encodeMercenaryStatePacket(ownerSlot = 0, active = true) {
  const out = new Uint8Array(6);
  const view = new DataView(out.buffer);
  view.setUint16(0, active ? 0x0c47 : 0x0c48, true);
  view.setUint8(4, ownerSlot & 0xff);
  return out;
}

const SECTOR_PLAYER_DAMAGE_SIZES=new Map([[0x0bd6,0x2b],[0x0bce,0x23],[0x0c42,0x30],[0x0c44,0x32]]);
const NPC_GENERATION_PACKET_SIZES=new Map([
  [0x0c29,0x2b],[0x0c32,0x15],[0x0c36,0x27],[0x0c3a,0x26],[0x0c3e,0x25],[0x0c3f,0x28],[0x0c43,0x2e],[0x0c45,0x30],
]);

export function isSectorPeerRecovery(snapshot){
  if(!snapshot)return false;
  const {epoch,section,playerHp,npcs,mercenary,enemyShots,fieldGunShots,blockElapsedMs,transformed,alternateModel,rebirths,npcHandoff,bases,holodeckTiles}=snapshot;
  const integer=(value,max)=>Number.isInteger(value)&&value>=0&&value<=max;
  const life=value=>Number.isFinite(value)&&value>=0&&value<=0x7fffffff;
  const finite=value=>Number.isFinite(value)&&Number.isFinite(Math.fround(value));
  const list=(value,max,valid)=>Array.isArray(value)&&value.length<=max&&value.every(item=>item&&valid(item));
  const validTile=tile=>{
    if(!integer(tile.instanceIndex,84)||tile.instanceIndex===0||!integer(tile.resource,6)||tile.resource<2||
      !integer(tile.animGroup,1)||!integer(tile.animFrame,65))return false;
    if(tile.resource===6)return tile.animGroup===0&&tile.animFrame===0;
    if(tile.resource===5)return tile.animFrame<(tile.animGroup===0?31:66);
    return tile.animGroup===0?tile.animFrame<17:tile.animFrame===0;
  };
  const conveyor=snapshot.conveyor;
  const cores=snapshot.pushableCores;
  const dynamicFrames=snapshot.dynamicMapFrames;
  const validCore=core=>integer(core.instanceIndex,20)&&core.instanceIndex>=17&&
    [core.x,core.y,core.z,core.dirX,core.dirZ,core.speed].every(finite)&&
    core.speed>=0&&Math.abs(core.dirX)<=1&&Math.abs(core.dirZ)<=1&&
    (core.speed===0||Math.hypot(core.dirX,core.dirZ)>1e-6);
  const projectile=shot=>integer(shot.bulletId,0xffffffff)&&integer(shot.bulletType,0xffff)&&
    integer(shot.frame,0xffff)&&Array.isArray(shot.origin)&&shot.origin.length===3&&
    shot.origin.every(value=>Number.isFinite(value)&&Number.isFinite(Math.fround(value)));
  return integer(epoch,0xffffffff)&&(section===undefined||integer(section,0x7fffffff))&&life(playerHp)&&
    (blockElapsedMs===undefined||(Number.isFinite(blockElapsedMs)&&blockElapsedMs>=0&&blockElapsedMs<=0x7fffffff))&&
    (transformed===undefined||typeof transformed==='boolean')&&
    (alternateModel===undefined||typeof alternateModel==='boolean')&&
    (npcHandoff===undefined||typeof npcHandoff==='boolean')&&
    (holodeckTiles===undefined||list(holodeckTiles,84,validTile))&&
    (conveyor===undefined||Boolean(conveyor&&integer(conveyor.direction,2)&&integer(conveyor.frame,47)&&
      integer(conveyor.switchGroup,1)&&integer(conveyor.switchFrame,conveyor.switchGroup===0?4:62)))&&
    (cores===undefined||(list(cores,4,validCore)&&cores.length===4&&
      new Set(cores.map(core=>core.instanceIndex)).size===4))&&
    (dynamicFrames===undefined||(list(dynamicFrames,2,entry=>integer(entry.slot,1)&&integer(entry.frame,799))&&
      dynamicFrames.length>0&&new Set(dynamicFrames.map(entry=>entry.slot)).size===dynamicFrames.length))&&
    (snapshot.baseCommand===undefined||snapshot.baseCommand===2||snapshot.baseCommand===3)&&
    (bases===undefined||(list(bases,128,base=>integer(base.id,127)&&integer(base.generation,0xffffffff)&&life(base.hp)&&
      (base.healEpoch===undefined||integer(base.healEpoch,0xffffffff)))&&
      new Set(bases.map(base=>base.id)).size===bases.length))&&
    (rebirths===undefined||list(rebirths,128,r=>integer(r.id,127)&&integer(r.block,0x7fffffff)&&
      integer(r.monster,0xffff)&&Number.isFinite(r.remainingSec)&&r.remainingSec>=0&&r.remainingSec<=60&&
      (r.handoff===undefined||typeof r.handoff==='boolean')))&&
    list(npcs,128,npc=>integer(npc.id,127)&&integer(npc.generation,0xffffffff)&&life(npc.hp)&&
      (npc.handoff===undefined||typeof npc.handoff==='boolean')&&
      (npc.x===undefined||finite(npc.x))&&(npc.y===undefined||finite(npc.y))&&(npc.z===undefined||finite(npc.z))&&
      (npc.facing===undefined||finite(npc.facing))&&(npc.group===undefined||integer(npc.group,0xff))&&
      (npc.state===undefined||(typeof npc.state==='string'&&npc.state.length<=32)))&&
    (mercenary===null||Boolean(mercenary&&typeof mercenary.active==='boolean'&&
      integer(mercenary.activations,3)&&(!mercenary.active||mercenary.activations>0)&&life(mercenary.hp)))&&
    list(enemyShots,100,shot=>projectile(shot)&&integer(shot.shooterId,135)&&
      Number.isFinite(shot.headingDegrees)&&Math.abs(shot.headingDegrees)<=360)&&
    list(fieldGunShots,100,shot=>projectile(shot)&&integer(shot.heading,7));
}

export function encodeSectorDamageEpoch(bytes,epoch){
  const view=dv(bytes);
  if(view.byteLength<2||SECTOR_PLAYER_DAMAGE_SIZES.get(view.getUint16(0,true))!==view.byteLength)return bytes;
  const stamped=new Uint8Array(view.byteLength+4);
  stamped.set(new Uint8Array(view.buffer,view.byteOffset,view.byteLength));
  new DataView(stamped.buffer).setUint32(view.byteLength,epoch,true);
  return stamped;
}

// The browser relay preserves the native record and appends the actor generation.
export function encodeSectorNpcGenerations(bytes,targetGeneration,sourceGeneration=0){
  const view=dv(bytes);
  if(view.byteLength<2)return bytes;
  const opcode=view.getUint16(0,true),size=NPC_GENERATION_PACKET_SIZES.get(opcode);
  if(view.byteLength!==size)return bytes;
  const melee=opcode===NATIVE_P2P_OPCODE.NPC_NPC_HIT;
  const stamped=new Uint8Array(size+(melee?8:4));
  stamped.set(new Uint8Array(view.buffer,view.byteOffset,size));
  const fields=new DataView(stamped.buffer);
  fields.setUint32(size,targetGeneration,true);
  if(melee)fields.setUint32(size+4,sourceGeneration,true);
  return stamped;
}

export function decodeNativeMatchPacket(bytes) {
  const view = dv(bytes);
  if (view.byteLength < 6) return null;
  const opcode = view.getUint16(0, true);
  const damageSize=SECTOR_PLAYER_DAMAGE_SIZES.get(opcode);
  if(view.byteLength===damageSize+4){
    const packet=decodeNativeMatchPacket(new Uint8Array(view.buffer,view.byteOffset,damageSize));
    return packet&&{...packet,recoveryEpoch:view.getUint32(damageSize,true)};
  }
  const npcSize=NPC_GENERATION_PACKET_SIZES.get(opcode),melee=opcode===NATIVE_P2P_OPCODE.NPC_NPC_HIT;
  if(view.byteLength===npcSize+(melee?8:4)){
    const nativeBytes=new Uint8Array(view.buffer,view.byteOffset,npcSize);
    const packet=decodeNativeMatchPacket(nativeBytes);
    return packet&&{...packet,nativeBytes,targetGeneration:view.getUint32(npcSize,true),
      ...(melee?{sourceGeneration:view.getUint32(npcSize+4,true)}:{})};
  }
  const slot = view.getUint8(4);
  switch (opcode) {
    case 0x01f4: {
      let end = 7;
      while (end < view.byteLength && view.getUint8(end) !== 0) end++;
      let text = '';
      for (let i = 7; i < end; i++) text += String.fromCharCode(view.getUint8(i));
      return { opcode, kind: 'chat', slot, text };
    }
    case 0x0bb9:
      return { opcode, kind: 'loaded', slot };
    case 0x0c12:
    case 0x0c13:
      if (view.byteLength < 0x0a) return null;
      return { opcode, kind: opcode === 0x0c12 ? 'peer-ping' : 'peer-pong', slot, timestamp: view.getUint32(0x06, true) };
    case NATIVE_P2P_OPCODE.SECTOR_BLOCK_ADVANCE:
      if(view.byteLength!==0x29)return null;
      return {opcode,kind:'sector-section',slot,section:view.getInt32(0x25,true)};
    case 0x0bc3: case 0x0bc4: case 0x0bc7: case 0x0be1:
      if (view.byteLength < 0x25) return null;
      {
        const subflag = view.getUint8(0x24) !== 0;
        return {
          opcode, kind: 'player-action', slot,
          group: opcode === 0x0bc3 ? 1 : opcode === 0x0bc4 ? 0 : opcode === 0x0bc7 ? 2 : 75,
          direction: view.getUint8(0x06),
          position: readVec3(view, 0x07),
          velocity: readVec3(view, 0x13),
          actionSerial: view.getUint32(0x1f, true),
          transformed: view.getUint8(0x23) !== 0,
          subflag,
          alternateModel: subflag,
        };
      }
    case 0x0bc8: case 0x0bdf: case 0x0be0:
      if (view.byteLength < 0x23) return null;
      return {
        opcode, kind: 'player-action', slot,
        group: opcode === 0x0bc8 ? 3 : opcode === 0x0bdf ? 68 : 70,
        direction: view.getUint8(0x06),
        position: readVec3(view, 0x07),
        velocity: readVec3(view, 0x13),
        actionSerial: view.getUint32(0x1f, true),
      };
    case 0x0bcc:
      if (view.byteLength < 0x23) return null;
      return {
        opcode, kind: 'player-action', slot, group: 25,
        position: readVec3(view, 0x06),
        velocity: readVec3(view, 0x12),
        direction: view.getUint8(0x1e),
        actionSerial: view.getUint32(0x1f, true),
      };
    case 0x0bc5: {
      if (view.byteLength < 0x27) return null;
      const selector = view.getUint16(0x1f, true);
      return {
        opcode, kind: 'player-action', slot,
        group: SELECTOR_TO_JUMP_GROUP.get(selector) ?? 4,
        selector,
        direction: view.getUint8(0x06),
        position: readVec3(view, 0x07),
        velocity: readVec3(view, 0x13),
        arg4Nz: view.getUint8(0x21) !== 0,
        actionSerial: view.getUint32(0x22, true),
        transformed: view.getUint8(0x26) !== 0,
      };
    }
    case 0x0bc6: {
      if (view.byteLength < 0x2f) return null;
      const selector = view.getUint16(0x1f, true);
      return {
        opcode, kind: 'player-action', slot,
        group: SELECTOR_TO_ATTACK_GROUP.get(selector) ?? 7,
        selector,
        direction: view.getUint8(0x06),
        position: readVec3(view, 0x07),
        velocity: readVec3(view, 0x13),
        arg4Nz: view.getUint8(0x23) !== 0,
        flag5ec: view.getUint8(0x24) !== 0,
        arg5Nz: view.getUint8(0x25) !== 0,
        actionSerial: view.getUint32(0x26, true),
        skillParam: view.getInt32(0x2a, true),
        transformed: view.getUint8(0x2e) !== 0,
      };
    }
    case 0x0bcb:
      if (view.byteLength < 0x27) return null;
      return {
        opcode, kind: 'player-transform-lifecycle', slot, group: 23,
        direction: view.getUint8(0x06),
        position: readVec3(view, 0x07),
        velocity: readVec3(view, 0x13),
        actionSerial: view.getUint32(0x1f, true),
        reason: view.getUint16(0x23, true),
        alternateModel: view.getUint8(0x25) !== 0,
        specialMode: view.getUint8(0x26) !== 0,
      };
    case 0x0bd4: case 0x0bd5:
      if (view.byteLength < (opcode === 0x0bd4 ? 0x24 : 0x23)) return null;
      return {
        opcode, kind: 'player-action', slot,
        group: opcode === 0x0bd4 ? 27 : 29,
        direction: view.getUint8(0x06),
        position: readVec3(view, 0x07),
        velocity: readVec3(view, 0x13),
        actionSerial: view.getUint32(0x1f, true),
        guardTurnAbility: opcode === 0x0bd4 ? view.getUint8(0x23) !== 0 : false,
      };
    case 0x0bd6:
      if (view.byteLength < 0x2b) return null;
      return {
        opcode, kind: 'player-guard-hit', slot,
        attackerSlot: view.getInt16(0x06, true),
        targetSlot: view.getInt16(0x08, true),
        position: readVec3(view, 0x0a),
        velocity: readVec3(view, 0x16),
        direction: view.getUint8(0x22),
        actionSerial: view.getUint32(0x23, true),
        damage: view.getInt32(0x27, true),
      };
    case 0x0bd7:
      if (view.byteLength >= 0x25) {
        return {
          opcode, kind: 'player-action', slot, group: 30,
          targetSlot: view.getUint16(0x06, true),
          direction: view.getUint8(0x08),
          position: readVec3(view, 0x09),
          velocity: readVec3(view, 0x15),
          actionSerial: view.getUint32(0x21, true),
        };
      }
      return { opcode, kind: 'stun-reset', slot, targetSlot: view.byteLength >= 8 ? view.getUint16(0x06, true) : slot };
    case 0x0bd9:
      if (view.byteLength < 6) return null;
      return { opcode, kind: 'player-recovery-landing', slot, group: 21 };
    case 0x0bdb: {
      if (view.byteLength < 0x0c) return null;
      const reason = view.getUint16(0x06, true);
      const modelKey = view.getUint32(0x08, true);
      const isCombatLabel = [3, 4, 5, 10].includes(modelKey);
      return {
        opcode,
        kind: isCombatLabel ? 'player-combat-label' : 'player-transform',
        slot,
        reason,
        targetSlot: reason,
        modelKey,
        ...(isCombatLabel ? { labelCode: modelKey } : {}),
      };
    }
    case 0x0bdc: {
      if (view.byteLength < 0x13) return null;
      return {
        opcode,
        kind: 'player-vitals',
        slot,
        flags: view.getUint8(0x05),
        hp: view.getInt32(0x06, true),
        alive: Array.from({ length: 8 }, (_, i) => view.getUint8(0x0b + i) !== 0),
      };
    }
    case 0x0bde: {
      if (view.byteLength < 0x25) return null;
      return {
        opcode,
        kind: 'player-action',
        slot,
        group: view.getUint8(0x05),
        direction: view.getUint8(0x06),
        position: readVec3(view, 0x07),
        velocity: readVec3(view, 0x13),
        actionSerial: view.getUint32(0x1f, true),
        transformed: view.getUint8(0x23) !== 0,
        alternateModel: view.getUint8(0x24) !== 0,
      };
    }
    case 0x0bdd:
      if (view.byteLength < 0x2b) return null;
      return {
        opcode, kind: 'player-action', slot, group: 36,
        direction: view.getUint8(0x06),
        position: readVec3(view, 0x07),
        velocity: readVec3(view, 0x13),
        actionSerial: view.getUint32(0x1f, true),
        sourceSlot: view.getInt16(0x23, true),
        targetSlot: view.getUint16(0x25, true),
        evadeGroup: view.getUint16(0x27, true),
        evadeFrame: view.getUint16(0x29, true),
      };
    case 0x0bcd: {
      const parsed = nativeFieldGunReceive(view);
      return parsed ? { ...parsed, kind: 'field-gun-spawn' } : null;
    }
    case 0x0c32: {
      const parsed = nativeFieldGunImpactReceive(view);
      return parsed ? { ...parsed, kind: 'field-gun-impact', slot: parsed.ownerSlot } : null;
    }
    case 0x0bce: {
      const parsed = nativeMonsterBulletImpactReceive(view);
      return parsed ? { ...parsed, opcode, kind: 'bullet-player-impact' } : null;
    }
    case 0x0c43: {
      const parsed = nativeMonsterBulletRecoilReceive(view);
      return parsed ? { ...parsed, opcode, kind: 'bullet-npc-recoil' } : null;
    }
    case 0x0c42:
      if (view.byteLength < 0x30) return null;
      return {
        opcode, kind: 'player-hit', slot,
        heading: view.getUint8(0x06),
        sourceSlot: view.getUint16(0x07, true),
        targetSlot: view.getUint16(0x09, true),
        position: readVec3(view, 0x0b),
        velocity: readVec3(view, 0x17),
        impactClass: view.getUint16(0x23, true),
        sourceFrame: view.getUint16(0x25, true),
        damage: view.getUint16(0x27, true),
        targetHp: view.getUint16(0x29, true),
        slide: view.getUint8(0x2b) !== 0,
        actionSerial: view.getUint32(0x2c, true),
      };
    case 0x0c36:
      if (view.byteLength < 0x27) return null;
      return {
        opcode, kind: 'npc-target', slot,
        npcId: view.getInt16(0x06, true),
        direction: view.getUint8(0x08),
        position: readVec3(view, 0x09),
        velocity: readVec3(view, 0x15),
        actionSerial: view.getUint32(0x21, true),
        targetSlot: view.getInt16(0x25, true),
      };
    case 0x0c29:
      if (view.byteLength < 0x2b) return null;
      return {
        opcode, kind: 'npc-jump', slot,
        npcId: view.getInt16(0x06, true),
        direction: view.getUint8(0x08),
        position: readVec3(view, 0x09),
        velocity: readVec3(view, 0x15),
        selector: view.getUint16(0x21, true),
        actionSerial: view.getUint32(0x23, true),
        attackFrame: view.getUint32(0x27, true),
      };
    case 0x0c3a:
      if (view.byteLength < 0x26) return null;
      return {
        opcode, kind: 'npc-recovery-request', slot,
        npcId: view.getInt16(0x06, true),
        direction: view.getUint8(0x08),
        position: readVec3(view, 0x09),
        velocity: readVec3(view, 0x15),
        actionSerial: view.getUint32(0x21, true),
      };
    case 0x0c3f:
      if (view.byteLength < 0x28) return null;
      return {
        opcode, kind: 'npc-action', slot,
        npcId: view.getInt16(0x06, true),
        group: view.getInt16(0x08, true),
        direction: view.getUint8(0x0a),
        position: readVec3(view, 0x0b),
        velocity: readVec3(view, 0x17),
        actionSerial: view.getUint32(0x23, true),
      };
    case 0x0c3e:
      if (view.byteLength < 0x25) return null;
      return {opcode,kind:'npc-guard-pushback',slot,npcId:view.getInt16(0x06,true)};
    case 0x0c27: case 0x0c28: case 0x0c2b: case 0x0c2c: case 0x0c33: case 0x0c34: case 0x0c35:
    case 0x0c3b: case 0x0c3c: case 0x0c3d: case 0x0c41:
      if (view.byteLength < 0x25) return null;
      return {
        opcode, kind: 'npc-action', slot,
        npcId: view.getInt16(0x06, true),
        group: ({
          0x0c27: 1, 0x0c28: 0, 0x0c2b: 2, 0x0c2c: 3, 0x0c33: 19, 0x0c34: 20, 0x0c35: 21,
          0x0c3b: 27, 0x0c3c: 28, 0x0c3d: 29, 0x0c41: 47,
        })[opcode],
        direction: view.getUint8(0x08),
        position: readVec3(view, 0x09),
        velocity: readVec3(view, 0x15),
        actionSerial: view.getUint32(0x21, true),
      };
    case 0x0c40: {
      if(view.byteLength!==0x2c&&view.byteLength!==0x30&&view.byteLength!==0x34)return null;
      const launchDamage=view.byteLength===0x34?view.getInt32(0x30,true):undefined;
      if(launchDamage<0)return null;
      return {
        opcode, kind: 'npc-ranged-shot', slot,
        npcId: view.getInt16(0x06, true),
        bulletType: view.getUint32(0x08, true),
        angleDeg: view.getInt32(0x0c, true),
        position: readVec3(view, 0x10),
        velocity: readVec3(view, 0x1c),
        actionSerial: view.getUint32(0x28, true),
        ...(view.byteLength>=0x30?{bulletId:view.getUint32(0x2c,true)}:{}),
        ...(launchDamage!==undefined?{launchDamage}:{}),
      };
    }
    case 0x0c44:
      if (view.byteLength < 0x32) return null;
      return {
        opcode, kind: 'npc-player-hit', slot,
        heading: view.getUint8(0x06),
        npcId: view.getInt16(0x07, true),
        targetSlot: view.getInt16(0x09, true),
        position: readVec3(view, 0x0b),
        velocity: readVec3(view, 0x17),
        impactClass: view.getUint16(0x23, true),
        sourceGroup: view.getUint16(0x25, true),
        sourceFrame: view.getUint16(0x27, true),
        damage: view.getInt32(0x29, true),
        slide: view.getUint8(0x2d) !== 0,
        actionSerial: view.getUint32(0x2e, true),
      };
    case 0x0c45:
      if (view.byteLength < 0x30) return null;
      return {
        opcode, kind: 'npc-npc-hit', slot,
        heading: view.getUint8(0x06),
        targetId: view.getInt16(0x07, true),
        sourceId: view.getInt16(0x09, true),
        position: readVec3(view, 0x0b),
        velocity: readVec3(view, 0x17),
        reaction: view.getUint16(0x23, true),
        sourceFrame: view.getUint16(0x25, true),
        damage: view.getUint16(0x27, true),
        targetHp: view.getUint16(0x29, true),
        slide: view.getUint8(0x2b) !== 0,
        actionSerial: view.getUint32(0x2c, true),
      };
    case 0x0c46: {
      if (view.byteLength !== 10) return null;
      const command = view.getUint32(0x06, true);
      return command === 2 || command === 3 ? { opcode, kind: 'base-command', slot, command } : null;
    }
    case 0x0c47:
    case 0x0c48:
      return { opcode, kind: opcode === 0x0c47 ? 'mercenary-summon' : 'mercenary-remove', slot };
    case 0x0c81: {
      if (view.byteLength !== 22) return null;
      const legacyResource = view.getUint8(0x0c);
      const instanceIndex = view.getInt32(legacyResource ? 0x08 : 0x0a, true);
      const resource = legacyResource || 5;
      if (instanceIndex < 1 || instanceIndex > 84 || resource < 2 || resource > 5) return null;
      return { opcode, kind: 'holodeck-tile-break', slot, instanceIndex, resource };
    }
    case 0x0c82: {
      if (view.byteLength !== 22) return null;
      const direction = view.getUint32(0x12, true);
      return direction === 1 || direction === 2 ? {opcode, kind: 'battle-conveyor-switch', slot, direction} : null;
    }
    case 0x0c83: {
      if (view.byteLength !== 118 || view.getUint16(2, true) !== 118) return null;
      const matrix = [];
      for (let i = 0; i < 16; i++) matrix.push(view.getFloat32(0x0e + i * 4, true));
      const dir = readVec3(view, 0x5e);
      const speed = view.getFloat32(0x6a, true);
      if (!matrix.every(Number.isFinite) || !dir.every(Number.isFinite) || !Number.isFinite(speed) || speed < 0) return null;
      for (const offset of [0x56, 0x5a, 0x6e, 0x72]) {
        if (!Number.isFinite(view.getFloat32(offset, true))) return null;
      }
      return {
        opcode,
        kind: 'pushable-object-hit',
        slot,
        group: view.getUint32(0x06, true),
        frame: view.getUint32(0x0a, true),
        matrix,
        objId: view.getUint32(0x4e, true),
        instanceIndex: view.getUint32(0x52, true),
        defaultSpeed: view.getFloat32(0x56, true),
        power: view.getFloat32(0x5a, true),
        dir,
        speed,
        friction: view.getFloat32(0x6e, true),
        minSpeed: view.getFloat32(0x72, true),
      };
    }
    default:
      return { opcode, kind: 'raw', slot, bytes: new Uint8Array(view.buffer, view.byteOffset, view.byteLength) };
  }
}

// 0x58615a & 0x5df763: when target has Play+0xa8 != 0 and !transformed, action 0x47 replaces 0x0f.
export function nativePlayerHitReactionGroup(impactClass, { passiveA8 = false, transformed = false, randomBit = 0 } = {}) {
  if (impactClass === 0 || impactClass == null) {
    if (passiveA8 && !transformed) return 0x47;
    return randomBit ? 15 : 16;
  }
  return ({ 1: 17, 2: 18, 3: 19, 4: 26, 5: 41 })[impactClass] ?? 17;
}

// 0x597110: Play+0xb0 != 0 and !transformed suppresses local recoil 0x11 and emits knockdown=0 in 0x0bce.
export function nativePlayerBulletRecoilSuppressed({ passiveB0 = false, transformed = false } = {}) {
  return Boolean(passiveB0 && !transformed);
}

// 4cd533/4cd5dd: length excludes the four-byte inner batch header.
export function packAuxRelayPacket(payload, { auxId = 0, slot = 0, roomKey = 0, mode = 1 } = {}) {
  const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
  if(bytes.length<4||bytes.length+8>0xffff)throw new RangeError('Invalid auxiliary relay batch length');
  const batch = dv(bytes);
  if(batch.getUint16(2,true)!==bytes.length-4)throw new RangeError('Auxiliary relay batch length mismatch');
  const out = new Uint8Array(12 + bytes.length);
  const view = new DataView(out.buffer);
  view.setUint16(0, NATIVE_AUX_OPCODE.UDP_RELAY_BATCH, true);
  view.setUint16(2, 8 + bytes.length, true);
  view.setUint16(4, auxId & 0xffff, true);
  view.setUint8(6, mode & 0xff);
  view.setUint8(7, slot & 0xff);
  view.setUint32(8, roomKey >>> 0, true);
  out.set(bytes, 12);
  return out;
}

export function unpackAuxRelayPacket(bytes) {
  const view = dv(bytes);
  if (view.byteLength < 16 || view.getUint16(0, true) !== NATIVE_AUX_OPCODE.UDP_RELAY_BATCH) return null;
  const bodyLength = view.getUint16(14,true);
  const declared = view.getUint16(2,true);
  const totalLen = 16 + bodyLength;
  // Earlier browser batches declared the full datagram length.
  if (totalLen !== view.byteLength || (declared !== totalLen - 4 && declared !== totalLen)) return null;
  return {
    opcode: NATIVE_AUX_OPCODE.UDP_RELAY_BATCH,
    auxId: view.getUint16(4, true),
    mode: view.getUint8(6),
    slot: view.getUint8(7),
    roomKey: view.getUint32(8, true),
    payload: new Uint8Array(view.buffer, view.byteOffset + 12, totalLen - 12),
  };
}

export {
  nativeFieldGunSpawnPacket,
  nativeFieldGunReceive,
  nativeFieldGunImpactPacket,
  nativeFieldGunImpactReceive,
  nativeMonsterBulletImpactPacket,
  nativeMonsterBulletImpactReceive,
  nativeMonsterBulletRecoilPacket,
  nativeMonsterBulletRecoilReceive,
};
