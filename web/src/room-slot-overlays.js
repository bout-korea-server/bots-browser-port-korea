// Native CRoomPlayerSlot (0x522e90 / 0x5231d0 / 0x4e6270 / 0x4e6dd0) badges and icons.
export const NATIVE_ROOM_SLOT_OVERLAYS = Object.freeze({
  connQuality: Object.freeze({
    texture: 'data/ui/ui_315.tga',
    offset: Object.freeze([111, 5]),
    size: Object.freeze([20, 21]),
    pieces: Object.freeze([4, 1]),
    thresholdsMs: Object.freeze([80, 300]),
  }),
  revivalPack: Object.freeze({
    texture: 'data/ui/ui_room_mark_fieldpack_rebirth.tga',
    offset: Object.freeze([6, 88]),
    size: Object.freeze([19, 19]),
  }),
  sectorMerc: Object.freeze({
    offset: Object.freeze([25, 90]),
    size: Object.freeze([15, 15]),
  }),
  baseMercPrimary: Object.freeze({
    offset: Object.freeze([8, 90]),
    size: Object.freeze([15, 15]),
  }),
  baseMercSecondary: Object.freeze({
    offset: Object.freeze([25, 90]),
    size: Object.freeze([15, 15]),
  }),
  clover: Object.freeze({
    texture: 'data/ui/ui_room_mark_clover.dds',
    offset: Object.freeze([5, 5]),
    size: Object.freeze([23, 23]),
  }),
  candy: Object.freeze({
    texture: 'data/ui/ui_room_mark_candy.dds',
    offset: Object.freeze([108, 85]),
    size: Object.freeze([23, 23]),
  }),
});

/**
 * Returns ui_315.tga frame index (0: good green, 1: medium yellow, 2: poor red, 3: offline/red-X).
 */
export function nativeConnectionQualityFrame({ isLocal = false, connected = true, rttMs = null } = {}) {
  if (isLocal) return 0;
  if (!connected || (typeof rttMs === 'number' && Number.isFinite(rttMs) && rttMs < 0)) return 3;
  if (rttMs == null || !Number.isFinite(rttMs)) return 0;
  if (rttMs < NATIVE_ROOM_SLOT_OVERLAYS.connQuality.thresholdsMs[0]) return 0;
  if (rttMs < NATIVE_ROOM_SLOT_OVERLAYS.connQuality.thresholdsMs[1]) return 1;
  return 2;
}

function readSlotRtt(rttBySlot, slot) {
  if (!rttBySlot) return null;
  if (typeof rttBySlot.get === 'function') return rttBySlot.get(slot) ?? null;
  if (slot in rttBySlot) return rttBySlot[slot] ?? null;
  return rttBySlot[String(slot)] ?? null;
}

/**
 * Computes overlay badges and mercenary item icons for an occupied CRoomPlayerSlot.
 */
export function nativeRoomSlotBadges(player, {
  rule = 0,
  ownSlot = -1,
  connectedSlots = null,
  rttBySlot = null,
  sectorMercenaryPacks = null,
} = {}) {
  if (!player) {
    return { connFrame: 3, connTexture: NATIVE_ROOM_SLOT_OVERLAYS.connQuality.texture, revivalPack: false, mercItemIds: [], clover: false, candy: false };
  }
  const slot = player.slot;
  const isLocal = slot === ownSlot;
  const connected = isLocal || connectedSlots == null || connectedSlots.includes(slot);
  const rttMs = readSlotRtt(rttBySlot, slot);
  const connFrame = nativeConnectionQualityFrame({ isLocal, connected, rttMs });

  const equip = player.equipment ?? [];
  const revivalPack = rule === 2 && Math.trunc((equip[13] ?? 0) / 10) === 403010;

  const mercItemIds = [];
  if (rule === 2) {
    const id = equip[15] ?? 0;
    if (id > 0 && (!sectorMercenaryPacks || sectorMercenaryPacks[id] != null || sectorMercenaryPacks[String(id)] != null)) {
      mercItemIds.push({
        itemId: id,
        offset: NATIVE_ROOM_SLOT_OVERLAYS.sectorMerc.offset,
        size: NATIVE_ROOM_SLOT_OVERLAYS.sectorMerc.size,
      });
    }
  } else if (rule === 3) {
    const id1 = equip[15] ?? 0;
    const id2 = equip[16] ?? 0;
    if (id1 > 0) {
      mercItemIds.push({
        itemId: id1,
        offset: NATIVE_ROOM_SLOT_OVERLAYS.baseMercPrimary.offset,
        size: NATIVE_ROOM_SLOT_OVERLAYS.baseMercPrimary.size,
      });
    }
    if (id2 > 0) {
      mercItemIds.push({
        itemId: id2,
        offset: NATIVE_ROOM_SLOT_OVERLAYS.baseMercSecondary.offset,
        size: NATIVE_ROOM_SLOT_OVERLAYS.baseMercSecondary.size,
      });
    }
  }

  return {
    connFrame,
    connTexture: NATIVE_ROOM_SLOT_OVERLAYS.connQuality.texture,
    revivalPack,
    mercItemIds,
    clover: Number(player.clover ?? 0) !== 0,
    candy: Number(player.candy ?? 0) !== 0,
  };
}
