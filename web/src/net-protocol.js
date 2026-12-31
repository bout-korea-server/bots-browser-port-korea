export const NET_PROTOCOL_VERSION = 3;

export const NET_MSG = Object.freeze({
  INPUT_BATCH: 0x01,
  WORLD_SNAPSHOT: 0x02,
  COMBAT_EVENT: 0x03,
  PING: 0x04,
  PONG: 0x05,
  MATCH_META: 0x06,
});

export const INPUT_BITS = Object.freeze({
  UP: 1 << 0,
  DOWN: 1 << 1,
  LEFT: 1 << 2,
  RIGHT: 1 << 3,
  JUMP: 1 << 4,
  JUMP_PRESSED: 1 << 5,
  ATTACK: 1 << 6,
  ATTACK_PRESSED: 1 << 7,
  GUARD: 1 << 8,
  RUN: 1 << 9,
  TRANSFORM: 1 << 10,
  TRANSFORM_PRESSED: 1 << 11,
  PACK_OR_BASE_G: 1 << 12,
  BASE_B: 1 << 13,
  MERC_D: 1 << 14,
  EMOTE: 1 << 15,
});

export const MATCH_PHASE_TO_CODE = Object.freeze({
  loading: 0,
  countdown: 1,
  playing: 2,
  dying: 3,
  spectating: 4,
  ended: 5,
  result: 6,
});
export const CODE_TO_MATCH_PHASE = Object.freeze([
  'loading',
  'countdown',
  'playing',
  'dying',
  'spectating',
  'ended',
  'result',
]);

const NPC_STATE_LIST = [
  'idle',
  'chase',
  'brake',
  'brake-idle',
  'jump',
  'air-attack',
  'attack',
  'ranged-shot',
  'ranged-brake',
  'ranged-align',
  'ranged-hold',
  'guard',
  'flinch',
  'hurt',
  'knockdown',
  'getup',
  'recovery',
  'dying',
  'death',
  'dead',
  'flee',
];
const NPC_STATE_TO_CODE = new Map(NPC_STATE_LIST.map((name, idx) => [name, idx]));

const TWO_PI = Math.PI * 2;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toDataView(bytes) {
  if (bytes instanceof DataView) return bytes;
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function isModernNetFrame(bytes) {
  if (!bytes || bytes.byteLength < 2) return false;
  const view = toDataView(bytes);
  const type = view.getUint8(0);
  const ver = view.getUint8(1);
  return type >= NET_MSG.INPUT_BATCH && type <= NET_MSG.MATCH_META && ver === NET_PROTOCOL_VERSION;
}

export function encodeAngleU16(rad = 0) {
  const norm = ((Number.isFinite(rad) ? rad : 0) % TWO_PI + TWO_PI) % TWO_PI;
  return Math.round((norm / TWO_PI) * 65535) & 0xffff;
}

export function decodeAngleU16(u16 = 0) {
  return ((u16 & 0xffff) / 65535) * TWO_PI;
}

function clampI16Vel(v) {
  const scaled = Math.round((Number.isFinite(v) ? v : 0) * 4);
  return Math.max(-32767, Math.min(32767, scaled));
}

function decodeI16Vel(v) {
  return v / 4;
}

function clampU32(v) {
  return Math.max(0, Math.min(0xffffffff, Math.round(Number.isFinite(v) ? v : 0))) >>> 0;
}

function clampU16Ms(sec) {
  const ms = Math.round(Math.max(0, Number.isFinite(sec) ? sec : 0) * 1000);
  return Math.min(65535, ms);
}

function decodeU16Ms(ms) {
  return (ms & 0xffff) / 1000;
}

export function packInputButtons(controls = {}) {
  let mask = 0;
  if (controls.up) mask |= INPUT_BITS.UP;
  if (controls.down) mask |= INPUT_BITS.DOWN;
  if (controls.left) mask |= INPUT_BITS.LEFT;
  if (controls.right) mask |= INPUT_BITS.RIGHT;
  if (controls.jump) mask |= INPUT_BITS.JUMP;
  if (controls.jumpPressed) mask |= INPUT_BITS.JUMP_PRESSED;
  if (controls.attack) mask |= INPUT_BITS.ATTACK;
  if (controls.attackPressed) mask |= INPUT_BITS.ATTACK_PRESSED;
  if (controls.guard) mask |= INPUT_BITS.GUARD;
  if (controls.run) mask |= INPUT_BITS.RUN;
  if (controls.transform) mask |= INPUT_BITS.TRANSFORM;
  if (controls.transformPressed) mask |= INPUT_BITS.TRANSFORM_PRESSED;
  if (controls.packOrBaseG) mask |= INPUT_BITS.PACK_OR_BASE_G;
  if (controls.baseB) mask |= INPUT_BITS.BASE_B;
  if (controls.mercD) mask |= INPUT_BITS.MERC_D;
  if (controls.emote) mask |= INPUT_BITS.EMOTE;
  return mask & 0xffff;
}

export function unpackInputButtons(mask = 0) {
  return {
    up: (mask & INPUT_BITS.UP) !== 0,
    down: (mask & INPUT_BITS.DOWN) !== 0,
    left: (mask & INPUT_BITS.LEFT) !== 0,
    right: (mask & INPUT_BITS.RIGHT) !== 0,
    jump: (mask & INPUT_BITS.JUMP) !== 0,
    jumpPressed: (mask & INPUT_BITS.JUMP_PRESSED) !== 0,
    attack: (mask & INPUT_BITS.ATTACK) !== 0,
    attackPressed: (mask & INPUT_BITS.ATTACK_PRESSED) !== 0,
    guard: (mask & INPUT_BITS.GUARD) !== 0,
    run: (mask & INPUT_BITS.RUN) !== 0,
    transform: (mask & INPUT_BITS.TRANSFORM) !== 0,
    transformPressed: (mask & INPUT_BITS.TRANSFORM_PRESSED) !== 0,
    packOrBaseG: (mask & INPUT_BITS.PACK_OR_BASE_G) !== 0,
    baseB: (mask & INPUT_BITS.BASE_B) !== 0,
    mercD: (mask & INPUT_BITS.MERC_D) !== 0,
    emote: (mask & INPUT_BITS.EMOTE) !== 0,
  };
}

export function encodeInputBatch({
  ackSnapshotTick = 0,
  renderTick = 0,
  clientTimeMs = 0,
  latestInputTick = 0,
  commands = [],
} = {}) {
  const count = Math.max(1, Math.min(6, commands.length));
  const out = new Uint8Array(17 + count * 3);
  const view = new DataView(out.buffer);
  view.setUint8(0, NET_MSG.INPUT_BATCH);
  view.setUint8(1, NET_PROTOCOL_VERSION);
  view.setUint32(2, ackSnapshotTick >>> 0, true);
  view.setUint32(6, renderTick >>> 0, true);
  view.setUint32(10, latestInputTick >>> 0, true);
  view.setUint16(14, clientTimeMs & 0xffff, true);
  view.setUint8(16, count);
  for (let i = 0; i < count; i++) {
    const cmd = commands[i] ?? {};
    const offset = 17 + i * 3;
    const buttons = Number.isInteger(cmd.buttons) ? (cmd.buttons & 0xffff) : packInputButtons(cmd.controls ?? cmd);
    view.setUint16(offset, buttons, true);
    view.setUint8(offset + 2, (cmd.actionHint ?? 0) & 0xff);
  }
  return out;
}

export function decodeInputBatch(bytes) {
  const view = toDataView(bytes);
  if (view.byteLength < 20 || view.getUint8(0) !== NET_MSG.INPUT_BATCH || view.getUint8(1) !== NET_PROTOCOL_VERSION) {
    return null;
  }
  const ackSnapshotTick = view.getUint32(2, true);
  const renderTick = view.getUint32(6, true);
  const latestInputTick = view.getUint32(10, true);
  const clientTimeLow16 = view.getUint16(14, true);
  const count = view.getUint8(16);
  if (count < 1 || count > 6 || view.byteLength !== 17 + count * 3) return null;
  const firstTick = Math.max(0, latestInputTick - count + 1);
  const commands = [];
  for (let i = 0; i < count; i++) {
    const offset = 17 + i * 3;
    const buttons = view.getUint16(offset, true);
    const actionHint = view.getUint8(offset + 2);
    commands.push({
      tick: firstTick + i,
      buttons,
      actionHint,
      controls: unpackInputButtons(buttons),
    });
  }
  return {
    type: 'input-batch',
    ackSnapshotTick,
    renderTick,
    latestInputTick,
    clientTimeLow16,
    commands,
  };
}

function packLocalFlags(local = {}) {
  let f = 0;
  if (local.grounded) f |= 1 << 0;
  if (local.transformed) f |= 1 << 1;
  if (local.alternateModel) f |= 1 << 2;
  if (local.specialMode) f |= 1 << 3;
  if (local.airAttackUsed) f |= 1 << 4;
  if (local.skillFlight) f |= 1 << 5;
  if (local.hasReaction) f |= 1 << 6;
  if (local.dead) f |= 1 << 7;
  if (local.protected) f |= 1 << 8;
  if (local.guardImpact) f |= 1 << 9;
  if (local.voidDefeat) f |= 1 << 10;
  if (local.transformPending) f |= 1 << 11;
  if (local.bodyAscentBlocked) f |= 1 << 12;
  if (local.flinchSlide) f |= 1 << 13;
  return f & 0xffff;
}

function unpackLocalFlags(f) {
  return {
    grounded: (f & (1 << 0)) !== 0,
    transformed: (f & (1 << 1)) !== 0,
    alternateModel: (f & (1 << 2)) !== 0,
    specialMode: (f & (1 << 3)) !== 0,
    airAttackUsed: (f & (1 << 4)) !== 0,
    skillFlight: (f & (1 << 5)) !== 0,
    hasReaction: (f & (1 << 6)) !== 0,
    dead: (f & (1 << 7)) !== 0,
    protected: (f & (1 << 8)) !== 0,
    guardImpact: (f & (1 << 9)) !== 0,
    voidDefeat: (f & (1 << 10)) !== 0,
    transformPending: (f & (1 << 11)) !== 0,
    bodyAscentBlocked: (f & (1 << 12)) !== 0,
    flinchSlide: (f & (1 << 13)) !== 0,
  };
}

function packRemoteFlags(p = {}) {
  let f = 0;
  if (p.transformed) f |= 1 << 0;
  if (p.alternateModel) f |= 1 << 1;
  if (p.specialMode) f |= 1 << 2;
  if (p.protected) f |= 1 << 3;
  if (p.transformPending) f |= 1 << 4;
  if (p.dead) f |= 1 << 5;
  if (p.confirmedDown) f |= 1 << 6;
  if (p.guardEffectPulse) f |= 1 << 7;
  if (p.respawnActive) f |= 1 << 8;
  if (p.flinchSlide) f |= 1 << 9;
  if (p.flag5ec) f |= 1 << 10;
  return f & 0xffff;
}

function unpackRemoteFlags(f) {
  return {
    transformed: (f & (1 << 0)) !== 0,
    alternateModel: (f & (1 << 1)) !== 0,
    specialMode: (f & (1 << 2)) !== 0,
    protected: (f & (1 << 3)) !== 0,
    transformPending: (f & (1 << 4)) !== 0,
    dead: (f & (1 << 5)) !== 0,
    confirmedDown: (f & (1 << 6)) !== 0,
    guardEffect: (f & (1 << 7)) !== 0,
    respawnActive: (f & (1 << 8)) !== 0,
    flinchSlide: (f & (1 << 9)) !== 0,
    flag5ec: (f & (1 << 10)) !== 0,
  };
}

function packNpcFlags(e = {}) {
  let f = 0;
  if (e.active) f |= 1 << 0;
  if ((e.flash ?? 0) > 0 || e.hurtFlash) f |= 1 << 1;
  if (e.guardPushback) f |= 1 << 2;
  if (e.isBaseObjective) f |= 1 << 3;
  if (e.vip) f |= 1 << 4;
  if (e.protectionActive) f |= 1 << 5;
  if (e.flinchSlide) f |= 1 << 6;
  return f & 0xff;
}

function unpackNpcFlags(f) {
  return {
    active: (f & (1 << 0)) !== 0,
    hurtFlash: (f & (1 << 1)) !== 0,
    guardPushback: (f & (1 << 2)) !== 0,
    isBaseObjective: (f & (1 << 3)) !== 0,
    vip: (f & (1 << 4)) !== 0,
    protectionActive: (f & (1 << 5)) !== 0,
    flinchSlide: (f & (1 << 6)) !== 0,
  };
}

function remoteEqual(a, b) {
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) < 1e-3 &&
    Math.abs(a.y - b.y) < 1e-3 &&
    Math.abs(a.z - b.z) < 1e-3 &&
    encodeAngleU16(a.facing) === encodeAngleU16(b.facing) &&
    clampI16Vel(a.vx) === clampI16Vel(b.vx) &&
    clampI16Vel(a.vy) === clampI16Vel(b.vy) &&
    clampI16Vel(a.vz) === clampI16Vel(b.vz) &&
    (a.group & 0xff) === (b.group & 0xff) &&
    (a.actionSerial & 0xffff) === (b.actionSerial & 0xffff) &&
    clampU16Ms(a.frameTime) === clampU16Ms(b.frameTime) &&
    clampU32(a.hp) === clampU32(b.hp) &&
    clampU32(a.maxHp) === clampU32(b.maxHp) &&
    Math.round(a.transformGauge ?? 0) === Math.round(b.transformGauge ?? 0) &&
    packRemoteFlags(a) === packRemoteFlags(b) &&
    (a.deaths & 0xff) === (b.deaths & 0xff) &&
    (a.kills & 0xff) === (b.kills & 0xff);
}

function npcEqual(a, b) {
  if (!a || !b) return false;
  return (a.reborn & 0xff) === (b.reborn & 0xff) &&
    (a.mercenaryActivations ?? 0) === (b.mercenaryActivations ?? 0) &&
    (a.group & 0xff) === (b.group & 0xff) &&
    (NPC_STATE_TO_CODE.get(a.state) ?? 0) === (NPC_STATE_TO_CODE.get(b.state) ?? 0) &&
    packNpcFlags(a) === packNpcFlags(b) &&
    Math.abs(a.x - b.x) < 1e-3 &&
    Math.abs(a.y - b.y) < 1e-3 &&
    Math.abs(a.z - b.z) < 1e-3 &&
    encodeAngleU16(a.facing) === encodeAngleU16(b.facing) &&
    (a.actionSerial & 0xffff) === (b.actionSerial & 0xffff) &&
    clampU16Ms(a.frameTime) === clampU16Ms(b.frameTime) &&
    clampU32(a.hp) === clampU32(b.hp) &&
    clampU32(a.maxHp) === clampU32(b.maxHp);
}

function sameArray(a, b, cmp) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (!cmp(a[i], b[i])) return false;
  return true;
}

export function encodeWorldSnapshot(snapshot, baseline = null) {
  const isDelta = Boolean(baseline && baseline.serverTick < snapshot.serverTick);
  const rule = (snapshot.rule ?? 2) & 0x03;
  const phaseCode = (typeof snapshot.phase === 'number'
    ? snapshot.phase
    : (MATCH_PHASE_TO_CODE[snapshot.phase ?? 'playing'] ?? 2)) & 0x07;
  const flagsByte = (isDelta ? 1 : 0) | (rule << 1) | (phaseCode << 3);

  const remotes = Array.isArray(snapshot.players) ? snapshot.players : [];
  const baseRemotes = new Map((isDelta ? baseline.players : null)?.map(p => [p.slot, p]) ?? []);
  let playerMask = 0;
  let changedPlayerMask = 0;
  const changedPlayers = [];
  for (const p of remotes) {
    if (!Number.isInteger(p?.slot) || p.slot < 0 || p.slot > 7) continue;
    playerMask |= 1 << p.slot;
    const prev = baseRemotes.get(p.slot);
    if (!isDelta || !remoteEqual(p, prev)) {
      changedPlayerMask |= 1 << p.slot;
      changedPlayers.push(p);
    }
  }

  const npcs = Array.isArray(snapshot.npcs) ? snapshot.npcs : [];
  const baseNpcs = new Map((isDelta ? baseline.npcs : null)?.map(n => [n.id, n]) ?? []);
  const changedNpcs = [];
  for (const n of npcs) {
    if (!Number.isInteger(n?.id) || n.id < 0 || n.id > 255) continue;
    const prev = baseNpcs.get(n.id);
    if (!isDelta || !npcEqual(n, prev)) {
      changedNpcs.push(n);
    }
  }

  const projectiles = Array.isArray(snapshot.projectiles) ? snapshot.projectiles : [];
  const baseProjectiles = isDelta ? (baseline.projectiles ?? []) : null;
  const includeProjectiles = !isDelta || !sameArray(projectiles, baseProjectiles, (a, b) =>
    a.id === b.id && a.kind === b.kind && a.ownerSlot === b.ownerSlot &&
    a.bulletType === b.bulletType && a.stateCode === b.stateCode && a.angleDeg === b.angleDeg &&
    Math.abs(a.x - b.x) < 1e-2 && Math.abs(a.y - b.y) < 1e-2 && Math.abs(a.z - b.z) < 1e-2);

  const conveyor = snapshot.conveyor ?? null;
  const baseConv = isDelta ? baseline.conveyor : null;
  const includeConveyor = Boolean(conveyor) && (!isDelta || !baseConv ||
    conveyor.direction !== baseConv.direction || Math.round(conveyor.frame) !== Math.round(baseConv.frame) ||
    conveyor.switchGroup !== baseConv.switchGroup || Math.round(conveyor.switchFrame) !== Math.round(baseConv.switchFrame));

  const pushables = Array.isArray(snapshot.pushableCores) ? snapshot.pushableCores : null;
  const basePush = isDelta ? baseline.pushableCores : null;
  const includePushables = Boolean(pushables?.length) && (!isDelta || !sameArray(pushables, basePush, (a, b) =>
    a.instanceIndex === b.instanceIndex && Math.abs(a.x - b.x) < 1e-2 && Math.abs(a.z - b.z) < 1e-2 &&
    Math.abs(a.speed - b.speed) < 1e-2));

  const holodeckTiles = Array.isArray(snapshot.holodeckTiles) ? snapshot.holodeckTiles : null;
  const baseHolo = isDelta ? baseline.holodeckTiles : null;
  const includeHolodeck = Boolean(holodeckTiles) && (!isDelta || !sameArray(holodeckTiles, baseHolo, (a, b) =>
    a.instanceIndex === b.instanceIndex && a.resource === b.resource && a.animGroup === b.animGroup && a.animFrame === b.animFrame));

  const dynamicFrames = Array.isArray(snapshot.dynamicMapFrames) ? snapshot.dynamicMapFrames : null;
  const baseDyn = isDelta ? baseline.dynamicMapFrames : null;
  const includeDynamic = Boolean(dynamicFrames?.length) && (!isDelta || !sameArray(dynamicFrames, baseDyn, (a, b) =>
    a.slot === b.slot && Math.abs((a.framePos ?? a.frame ?? 0) - (b.framePos ?? b.frame ?? 0)) < 1e-2));

  let worldFlags = 0;
  if (includeProjectiles && (projectiles.length > 0 || (isDelta && (baseProjectiles?.length ?? 0) > 0))) worldFlags |= 1 << 0;
  if (includeConveyor) worldFlags |= 1 << 1;
  if (includePushables) worldFlags |= 1 << 2;
  if (includeHolodeck) worldFlags |= 1 << 3;
  if (includeDynamic) worldFlags |= 1 << 4;
  if(Number.isInteger(snapshot.forwardLockIndex)&&snapshot.forwardLockIndex>=0&&snapshot.forwardLockIndex<=255)worldFlags|=1<<5;

  const projCount = (worldFlags & (1 << 0)) ? Math.min(255, projectiles.length) : 0;
  const pushCount = (worldFlags & (1 << 2)) ? Math.min(255, pushables.length) : 0;
  const holoCount = (worldFlags & (1 << 3)) ? Math.min(255, holodeckTiles.length) : 0;
  const dynCount = (worldFlags & (1 << 4)) ? Math.min(255, dynamicFrames.length) : 0;

  return encodeWorldSnapshotExact({
    snapshot, isDelta, baseline, flagsByte, playerMask, changedPlayerMask, changedPlayers,
    changedNpcs, worldFlags, projectiles, projCount, conveyor, pushables, pushCount,
    holodeckTiles, holoCount, dynamicFrames, dynCount,
  });
}

function encodeWorldSnapshotExact({
  snapshot, isDelta, baseline, flagsByte, playerMask, changedPlayerMask, changedPlayers,
  changedNpcs, worldFlags, projectiles, projCount, conveyor, pushables, pushCount,
  holodeckTiles, holoCount, dynamicFrames, dynCount,
}) {
  const playerStride = 40; // slot(1)+xyz(12)+yaw(2)+vxyz(6)+group(1)+serial(2)+ft(2)+hp(4)+maxHp(4)+gauge(2)+flags(2)+deaths(1)+kills(1)
  const npcStride = 32;
  const byteSize =
    16 +
    56 +
    2 + changedPlayers.length * playerStride +
    1 + changedNpcs.length * npcStride +
    6 +
    ((worldFlags & (1 << 0)) ? 1 + projCount * 33 : 0) +
    ((worldFlags & (1 << 1)) ? 6 : 0) +
    ((worldFlags & (1 << 2)) ? 1 + pushCount * 25 : 0) +
    ((worldFlags & (1 << 3)) ? 1 + holoCount * 4 : 0) +
    ((worldFlags & (1 << 4)) ? 1 + dynCount * 5 : 0) +
    ((worldFlags & (1 << 5)) ? 1 : 0);

  const out = new Uint8Array(byteSize);
  const view = new DataView(out.buffer);
  let o = 0;

  view.setUint8(o++, NET_MSG.WORLD_SNAPSHOT);
  view.setUint8(o++, NET_PROTOCOL_VERSION);
  view.setUint8(o++, flagsByte);
  view.setUint8(o++, (snapshot.localSlot ?? 0) & 0x07);
  view.setUint32(o, snapshot.serverTick >>> 0, true); o += 4;
  view.setUint32(o, (isDelta ? baseline.serverTick : 0) >>> 0, true); o += 4;
  view.setUint32(o, (snapshot.ackInputTick ?? 0) >>> 0, true); o += 4;

  const lp = snapshot.local ?? {};
  view.setFloat32(o, lp.x ?? 0, true); o += 4;
  view.setFloat32(o, lp.y ?? 0, true); o += 4;
  view.setFloat32(o, lp.z ?? 0, true); o += 4;
  view.setFloat32(o, lp.facing ?? 0, true); o += 4;
  view.setInt16(o, clampI16Vel(lp.vx), true); o += 2;
  view.setInt16(o, clampI16Vel(lp.vy), true); o += 2;
  view.setInt16(o, clampI16Vel(lp.vz), true); o += 2;
  view.setUint8(o++, (lp.group ?? 0) & 0xff);
  view.setUint8(o++, (lp.jumpGroup ?? 4) & 0xff);
  view.setUint8(o++, (lp.reactionGroup ?? 0) & 0xff);
  view.setUint8(o++, (lp.fieldGunAmmo ?? 0) & 0xff);
  view.setUint16(o, clampU16Ms(lp.frameTime), true); o += 2;
  view.setUint16(o, clampU16Ms(lp.jumpAge), true); o += 2;
  view.setFloat32(o, lp.jumpBaseY ?? lp.y ?? 0, true); o += 4;
  view.setUint16(o, clampU16Ms(lp.reactionFrameTime), true); o += 2;
  view.setUint32(o, clampU32(lp.hp), true); o += 4;
  view.setUint32(o, clampU32(lp.maxHp), true); o += 4;
  view.setUint16(o, Math.max(0, Math.min(65535, Math.round(lp.transformGauge ?? 0))), true); o += 2;
  view.setUint16(o, Math.max(0, Math.min(65535, Math.round(lp.skillCooldownRemMs ?? 0))), true); o += 2;
  view.setUint16(o, packLocalFlags(lp), true); o += 2;
  view.setUint32(o, lp.hpPackCount ?? 0, true); o += 4;
  view.setUint16(o, lp.mercenaryCooldownRemMs ?? 0, true); o += 2;

  view.setUint8(o++, playerMask & 0xff);
  view.setUint8(o++, changedPlayerMask & 0xff);
  for (const p of changedPlayers) {
    view.setUint8(o++, p.slot & 0x07);
    view.setFloat32(o, p.x ?? 0, true); o += 4;
    view.setFloat32(o, p.y ?? 0, true); o += 4;
    view.setFloat32(o, p.z ?? 0, true); o += 4;
    view.setUint16(o, encodeAngleU16(p.facing), true); o += 2;
    view.setInt16(o, clampI16Vel(p.vx), true); o += 2;
    view.setInt16(o, clampI16Vel(p.vy), true); o += 2;
    view.setInt16(o, clampI16Vel(p.vz), true); o += 2;
    view.setUint8(o++, (p.group ?? 0) & 0xff);
    view.setUint16(o, (p.actionSerial ?? 0) & 0xffff, true); o += 2;
    view.setUint16(o, clampU16Ms(p.frameTime), true); o += 2;
    view.setUint32(o, clampU32(p.hp), true); o += 4;
    view.setUint32(o, clampU32(p.maxHp), true); o += 4;
    view.setUint16(o, Math.max(0, Math.min(65535, Math.round(p.transformGauge ?? 0))), true); o += 2;
    view.setUint16(o, packRemoteFlags(p), true); o += 2;
    view.setUint8(o++, (p.deaths ?? 0) & 0xff);
    view.setUint8(o++, (p.kills ?? 0) & 0xff);
  }

  view.setUint8(o++, Math.min(255, changedNpcs.length));
  for (let i = 0; i < Math.min(255, changedNpcs.length); i++) {
    const n = changedNpcs[i];
    view.setUint8(o++, n.id & 0xff);
    view.setUint8(o++, (n.reborn ?? 0) & 0xff);
    view.setUint8(o++, n.mercenaryActivations ?? 0);
    view.setUint8(o++, (n.group ?? 0) & 0xff);
    view.setUint8(o++, (NPC_STATE_TO_CODE.get(n.state) ?? 0) & 0xff);
    view.setUint8(o++, packNpcFlags(n));
    view.setFloat32(o, n.x ?? 0, true); o += 4;
    view.setFloat32(o, n.y ?? 0, true); o += 4;
    view.setFloat32(o, n.z ?? 0, true); o += 4;
    view.setUint16(o, encodeAngleU16(n.facing), true); o += 2;
    view.setUint16(o, (n.actionSerial ?? 0) & 0xffff, true); o += 2;
    view.setUint16(o, clampU16Ms(n.frameTime), true); o += 2;
    view.setUint32(o, clampU32(n.hp), true); o += 4;
    view.setUint32(o, clampU32(n.maxHp), true); o += 4;
  }

  view.setUint8(o++, worldFlags & 0xff);
  view.setUint8(o++, (snapshot.blockIndex ?? 0) & 0xff);
  view.setUint32(o, Math.max(0, Math.round(snapshot.matchRemainingMs ?? 0)) >>> 0, true); o += 4;

  if (worldFlags & (1 << 0)) {
    view.setUint8(o++, projCount);
    for (let i = 0; i < projCount; i++) {
      const pr = projectiles[i];
      view.setUint16(o, (pr.id ?? 0) & 0xffff, true); o += 2;
      view.setUint8(o++, (pr.kind ?? 0) & 0xff); // 0 = enemy, 1 = fieldGun
      view.setUint8(o++, (pr.ownerSlot ?? 0) & 0xff);
      view.setUint16(o, (pr.bulletType ?? 0) & 0xffff, true); o += 2;
      view.setFloat32(o, pr.ox ?? 0, true); o += 4;
      view.setFloat32(o, pr.oy ?? 0, true); o += 4;
      view.setFloat32(o, pr.oz ?? 0, true); o += 4;
      view.setFloat32(o, pr.x ?? 0, true); o += 4;
      view.setFloat32(o, pr.y ?? 0, true); o += 4;
      view.setFloat32(o, pr.z ?? 0, true); o += 4;
      view.setInt16(o, Math.round(pr.angleDeg ?? 0), true); o += 2;
      view.setUint8(o++, (pr.stateCode ?? 0) & 0xff);
    }
  }
  if (worldFlags & (1 << 1)) {
    view.setUint8(o++, (conveyor.direction ?? 0) & 0xff);
    view.setUint16(o, Math.max(0, Math.round((conveyor.frame ?? 0) * 100)) & 0xffff, true); o += 2;
    view.setUint8(o++, (conveyor.switchGroup ?? 0) & 0xff);
    view.setUint16(o, Math.max(0, Math.round((conveyor.switchFrame ?? 0) * 100)) & 0xffff, true); o += 2;
  }
  if (worldFlags & (1 << 2)) {
    view.setUint8(o++, pushCount);
    for (let i = 0; i < pushCount; i++) {
      const c = pushables[i];
      view.setUint8(o++, c.instanceIndex & 0xff);
      view.setFloat32(o, c.x ?? 0, true); o += 4;
      view.setFloat32(o, c.y ?? 0, true); o += 4;
      view.setFloat32(o, c.z ?? 0, true); o += 4;
      view.setFloat32(o, c.dirX ?? 0, true); o += 4;
      view.setFloat32(o, c.dirZ ?? 0, true); o += 4;
      view.setFloat32(o, c.speed ?? 0, true); o += 4;
    }
  }
  if (worldFlags & (1 << 3)) {
    view.setUint8(o++, holoCount);
    for (let i = 0; i < holoCount; i++) {
      const t = holodeckTiles[i];
      view.setUint8(o++, t.instanceIndex & 0xff);
      view.setUint8(o++, t.resource & 0xff);
      view.setUint8(o++, t.animGroup & 0xff);
      view.setUint8(o++, t.animFrame & 0xff);
    }
  }
  if (worldFlags & (1 << 4)) {
    view.setUint8(o++, dynCount);
    for (let i = 0; i < dynCount; i++) {
      const d = dynamicFrames[i];
      view.setUint8(o++, d.slot & 0xff);
      view.setFloat32(o, d.framePos ?? d.frame ?? 0, true); o += 4;
    }
  }

  if(worldFlags&(1<<5))view.setUint8(o++,snapshot.forwardLockIndex);
  return out;
}

export function decodeWorldSnapshot(bytes, resolveBaseline = null) {
  const view = toDataView(bytes);
  if (view.byteLength < 76 || view.getUint8(0) !== NET_MSG.WORLD_SNAPSHOT || view.getUint8(1) !== NET_PROTOCOL_VERSION) {
    return null;
  }
  let o = 2;
  const flagsByte = view.getUint8(o++);
  const isDelta = (flagsByte & 1) !== 0;
  const rule = (flagsByte >> 1) & 0x03;
  const phaseCode = (flagsByte >> 3) & 0x07;
  const phase = CODE_TO_MATCH_PHASE[phaseCode] ?? 'playing';
  const localSlot = view.getUint8(o++);
  const serverTick = view.getUint32(o, true); o += 4;
  const baselineTick = view.getUint32(o, true); o += 4;
  const ackInputTick = view.getUint32(o, true); o += 4;

  let baseline = null;
  if (isDelta) {
    baseline = typeof resolveBaseline === 'function' ? resolveBaseline(baselineTick) : resolveBaseline;
    if (!baseline || baseline.serverTick !== baselineTick) {
      return { missingBaseline: true, baselineTick, serverTick };
    }
  }

  const lx = view.getFloat32(o, true); o += 4;
  const ly = view.getFloat32(o, true); o += 4;
  const lz = view.getFloat32(o, true); o += 4;
  const lfacing = view.getFloat32(o, true); o += 4;
  const lvx = decodeI16Vel(view.getInt16(o, true)); o += 2;
  const lvy = decodeI16Vel(view.getInt16(o, true)); o += 2;
  const lvz = decodeI16Vel(view.getInt16(o, true)); o += 2;
  const lgroup = view.getUint8(o++);
  const ljumpGroup = view.getUint8(o++);
  const lreactionGroup = view.getUint8(o++);
  const lfieldGunAmmo = view.getUint8(o++);
  const lframeTime = decodeU16Ms(view.getUint16(o, true)); o += 2;
  const ljumpAge = decodeU16Ms(view.getUint16(o, true)); o += 2;
  const ljumpBaseY = view.getFloat32(o, true); o += 4;
  const lreactionFrameTime = decodeU16Ms(view.getUint16(o, true)); o += 2;
  const lhp = view.getUint32(o, true); o += 4;
  const lmaxHp = view.getUint32(o, true); o += 4;
  const ltransformGauge = view.getUint16(o, true); o += 2;
  const lskillCooldownRemMs = view.getUint16(o, true); o += 2;
  const lflags = unpackLocalFlags(view.getUint16(o, true)); o += 2;
  const hpPackCount = view.getUint32(o, true); o += 4;
  const mercenaryCooldownRemMs = view.getUint16(o, true); o += 2;

  const local = {
    slot: localSlot,
    x: lx, y: ly, z: lz, facing: lfacing,
    vx: lvx, vy: lvy, vz: lvz,
    group: lgroup, jumpGroup: ljumpGroup,
    reactionGroup: lreactionGroup,
    fieldGunAmmo: lfieldGunAmmo,
    frameTime: lframeTime, jumpAge: ljumpAge, jumpBaseY: ljumpBaseY,
    reactionFrameTime: lreactionFrameTime,
    hp: lhp, maxHp: lmaxHp,
    transformGauge: ltransformGauge,
    skillCooldownRemMs: lskillCooldownRemMs,
    hpPackCount, mercenaryCooldownRemMs,
    ...lflags,
  };

  const playerMap = new Map((isDelta ? baseline.players : [])?.map(p => [p.slot, { ...p }]) ?? []);
  const playerMask = view.getUint8(o++);
  const changedPlayerMask = view.getUint8(o++);
  for (const slot of [...playerMap.keys()]) {
    if ((playerMask & (1 << slot)) === 0) playerMap.delete(slot);
  }
  let changedPlayersCount = 0;
  for (let b = 0; b < 8; b++) if (changedPlayerMask & (1 << b)) changedPlayersCount++;
  if (view.byteLength < o + changedPlayersCount * 40 + 1) return null;
  for (let i = 0; i < changedPlayersCount; i++) {
    const slot = view.getUint8(o++);
    const x = view.getFloat32(o, true); o += 4;
    const y = view.getFloat32(o, true); o += 4;
    const z = view.getFloat32(o, true); o += 4;
    const facing = decodeAngleU16(view.getUint16(o, true)); o += 2;
    const vx = decodeI16Vel(view.getInt16(o, true)); o += 2;
    const vy = decodeI16Vel(view.getInt16(o, true)); o += 2;
    const vz = decodeI16Vel(view.getInt16(o, true)); o += 2;
    const group = view.getUint8(o++);
    const actionSerial = view.getUint16(o, true); o += 2;
    const frameTime = decodeU16Ms(view.getUint16(o, true)); o += 2;
    const hp = view.getUint32(o, true); o += 4;
    const maxHp = view.getUint32(o, true); o += 4;
    const transformGauge = view.getUint16(o, true); o += 2;
    const rflags = unpackRemoteFlags(view.getUint16(o, true)); o += 2;
    const deaths = view.getUint8(o++);
    const kills = view.getUint8(o++);
    playerMap.set(slot, {
      slot, x, y, z, facing, vx, vy, vz, group, actionSerial, frameTime, hp, maxHp, transformGauge, deaths, kills, ...rflags,
    });
  }

  const npcMap = new Map((isDelta ? baseline.npcs : [])?.map(n => [n.id, { ...n }]) ?? []);
  const changedNpcCount = view.getUint8(o++);
  if (view.byteLength < o + changedNpcCount * 32 + 6) return null;
  for (let i = 0; i < changedNpcCount; i++) {
    const id = view.getUint8(o++);
    const reborn = view.getUint8(o++);
    const mercenaryActivations = view.getUint8(o++);
    const group = view.getUint8(o++);
    const state = NPC_STATE_LIST[view.getUint8(o++)] ?? 'idle';
    const nflags = unpackNpcFlags(view.getUint8(o++));
    const x = view.getFloat32(o, true); o += 4;
    const y = view.getFloat32(o, true); o += 4;
    const z = view.getFloat32(o, true); o += 4;
    const facing = decodeAngleU16(view.getUint16(o, true)); o += 2;
    const actionSerial = view.getUint16(o, true); o += 2;
    const frameTime = decodeU16Ms(view.getUint16(o, true)); o += 2;
    const hp = view.getUint32(o, true); o += 4;
    const maxHp = view.getUint32(o, true); o += 4;
    npcMap.set(id, {
      id, reborn, mercenaryActivations, group, state, x, y, z, facing, actionSerial, frameTime, hp, maxHp, ...nflags,
    });
  }

  const worldFlags = view.getUint8(o++);
  const blockIndex = view.getUint8(o++);
  const matchRemainingMs = view.getUint32(o, true); o += 4;

  let projectiles = isDelta ? (baseline.projectiles ?? []) : [];
  if (worldFlags & (1 << 0)) {
    const count = view.getUint8(o++);
    if (view.byteLength < o + count * 33) return null;
    projectiles = [];
    for (let i = 0; i < count; i++) {
      const id = view.getUint16(o, true); o += 2;
      const kind = view.getUint8(o++);
      const ownerSlot = view.getUint8(o++);
      const bulletType = view.getUint16(o, true); o += 2;
      const ox = view.getFloat32(o, true); o += 4;
      const oy = view.getFloat32(o, true); o += 4;
      const oz = view.getFloat32(o, true); o += 4;
      const x = view.getFloat32(o, true); o += 4;
      const y = view.getFloat32(o, true); o += 4;
      const z = view.getFloat32(o, true); o += 4;
      const angleDeg = view.getInt16(o, true); o += 2;
      const stateCode = view.getUint8(o++);
      projectiles.push({ id, kind, ownerSlot, bulletType, ox, oy, oz, x, y, z, angleDeg, stateCode });
    }
  }

  let conveyor = isDelta ? (baseline.conveyor ?? null) : null;
  if (worldFlags & (1 << 1)) {
    if (view.byteLength < o + 6) return null;
    const direction = view.getUint8(o++);
    const frame = view.getUint16(o, true) / 100; o += 2;
    const switchGroup = view.getUint8(o++);
    const switchFrame = view.getUint16(o, true) / 100; o += 2;
    conveyor = { direction, frame, switchGroup, switchFrame };
  }

  let pushableCores = isDelta ? (baseline.pushableCores ?? null) : null;
  if (worldFlags & (1 << 2)) {
    const count = view.getUint8(o++);
    if (view.byteLength < o + count * 25) return null;
    pushableCores = [];
    for (let i = 0; i < count; i++) {
      const instanceIndex = view.getUint8(o++);
      const x = view.getFloat32(o, true); o += 4;
      const y = view.getFloat32(o, true); o += 4;
      const z = view.getFloat32(o, true); o += 4;
      const dirX = view.getFloat32(o, true); o += 4;
      const dirZ = view.getFloat32(o, true); o += 4;
      const speed = view.getFloat32(o, true); o += 4;
      pushableCores.push({ instanceIndex, x, y, z, dirX, dirZ, speed });
    }
  }

  let holodeckTiles = isDelta ? (baseline.holodeckTiles ?? null) : null;
  if (worldFlags & (1 << 3)) {
    const count = view.getUint8(o++);
    if (view.byteLength < o + count * 4) return null;
    holodeckTiles = [];
    for (let i = 0; i < count; i++) {
      const instanceIndex = view.getUint8(o++);
      const resource = view.getUint8(o++);
      const animGroup = view.getUint8(o++);
      const animFrame = view.getUint8(o++);
      holodeckTiles.push({ instanceIndex, resource, animGroup, animFrame });
    }
  }

  let dynamicMapFrames = isDelta ? (baseline.dynamicMapFrames ?? null) : null;
  if (worldFlags & (1 << 4)) {
    const count = view.getUint8(o++);
    if (view.byteLength < o + count * 5) return null;
    dynamicMapFrames = [];
    for (let i = 0; i < count; i++) {
      const slot = view.getUint8(o++);
      const framePos = view.getFloat32(o, true); o += 4;
      dynamicMapFrames.push({ slot, frame: Math.floor(framePos), framePos });
    }
  }

  let forwardLockIndex;
  if(worldFlags&(1<<5)){
    if(view.byteLength<o+1)return null;
    forwardLockIndex=view.getUint8(o++);
  }
  return {
    type: 'world-snapshot',
    isDelta,
    rule,
    phase,
    localSlot,
    serverTick,
    baselineTick,
    ackInputTick,
    local,
    players: [...playerMap.values()].sort((a, b) => a.slot - b.slot),
    npcs: [...npcMap.values()].sort((a, b) => a.id - b.id),
    blockIndex,
    ...(forwardLockIndex===undefined?{}:{forwardLockIndex}),
    matchRemainingMs,
    projectiles,
    conveyor,
    pushableCores,
    holodeckTiles,
    dynamicMapFrames,
  };
}

export function encodeCombatEvents(events = [], serverTick = 0) {
  const payload = textEncoder.encode(JSON.stringify(events));
  const out = new Uint8Array(10 + payload.length);
  const view = new DataView(out.buffer);
  view.setUint8(0, NET_MSG.COMBAT_EVENT);
  view.setUint8(1, NET_PROTOCOL_VERSION);
  view.setUint32(2, serverTick >>> 0, true);
  view.setUint32(6, payload.length >>> 0, true);
  out.set(payload, 10);
  return out;
}

export function decodeCombatEvents(bytes) {
  const view = toDataView(bytes);
  if (view.byteLength < 10 || view.getUint8(0) !== NET_MSG.COMBAT_EVENT || view.getUint8(1) !== NET_PROTOCOL_VERSION) {
    return null;
  }
  const serverTick = view.getUint32(2, true);
  const len = view.getUint32(6, true);
  if (view.byteLength !== 10 + len) return null;
  try {
    const events = JSON.parse(textDecoder.decode(new Uint8Array(view.buffer, view.byteOffset + 10, len)));
    if (!Array.isArray(events)) return null;
    return { type: 'combat-events', serverTick, events };
  } catch {
    return null;
  }
}

export function encodeNetPing({ seq = 0, clientTimeMs = 0 } = {}) {
  const out = new Uint8Array(12);
  const view = new DataView(out.buffer);
  view.setUint8(0, NET_MSG.PING);
  view.setUint8(1, NET_PROTOCOL_VERSION);
  view.setUint16(2, seq & 0xffff, true);
  view.setFloat64(4, clientTimeMs, true);
  return out;
}

export function decodeNetPing(bytes) {
  const view = toDataView(bytes);
  if (view.byteLength !== 12 || view.getUint8(0) !== NET_MSG.PING || view.getUint8(1) !== NET_PROTOCOL_VERSION) {
    return null;
  }
  return {
    type: 'net-ping',
    seq: view.getUint16(2, true),
    clientTimeMs: view.getFloat64(4, true),
  };
}

export function encodeNetPong({ seq = 0, clientTimeMs = 0, serverTick = 0, serverTimeMs = 0 } = {}) {
  const out = new Uint8Array(24);
  const view = new DataView(out.buffer);
  view.setUint8(0, NET_MSG.PONG);
  view.setUint8(1, NET_PROTOCOL_VERSION);
  view.setUint16(2, seq & 0xffff, true);
  view.setFloat64(4, clientTimeMs, true);
  view.setUint32(12, serverTick >>> 0, true);
  view.setFloat64(16, serverTimeMs, true);
  return out;
}

export function decodeNetPong(bytes) {
  const view = toDataView(bytes);
  if (view.byteLength !== 24 || view.getUint8(0) !== NET_MSG.PONG || view.getUint8(1) !== NET_PROTOCOL_VERSION) {
    return null;
  }
  return {
    type: 'net-pong',
    seq: view.getUint16(2, true),
    clientTimeMs: view.getFloat64(4, true),
    serverTick: view.getUint32(12, true),
    serverTimeMs: view.getFloat64(16, true),
  };
}

export function decodeModernNetPacket(bytes, resolveBaseline = null) {
  if (!isModernNetFrame(bytes)) return null;
  const view = toDataView(bytes);
  switch (view.getUint8(0)) {
    case NET_MSG.INPUT_BATCH: return decodeInputBatch(view);
    case NET_MSG.WORLD_SNAPSHOT: return decodeWorldSnapshot(view, resolveBaseline);
    case NET_MSG.COMBAT_EVENT: return decodeCombatEvents(view);
    case NET_MSG.PING: return decodeNetPing(view);
    case NET_MSG.PONG: return decodeNetPong(view);
    default: return null;
  }
}
