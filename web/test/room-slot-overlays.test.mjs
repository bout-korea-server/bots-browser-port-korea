import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decodeRoomPlayer } from '../server/room-state.mjs';
import {
  NATIVE_ROOM_SLOT_OVERLAYS,
  nativeConnectionQualityFrame,
  nativeRoomSlotBadges,
} from '../src/room-slot-overlays.js';

function makeRoomPlayerRecord({
  slot = 0,
  name = 'Pilot',
  guild = '',
  level = 5,
  type = 1,
  clover = 0,
  candy = 0,
  equip = [],
  position = 0x20,
} = {}) {
  const buf = Buffer.alloc(208);
  buf.writeInt16LE(level, 0);
  for (let i = 0; i < 19; i++) {
    buf.writeUInt32LE(equip[i] ?? 0, 2 + i * 4);
  }
  buf[112] = position;
  buf.writeInt16LE(clover, 163);
  buf.writeUInt16LE(type, 165);
  buf[167] = slot;
  buf[169] = candy;
  Buffer.from(name, 'ascii').copy(buf, 172);
  if (guild) Buffer.from(guild, 'ascii').copy(buf, 187);
  return buf;
}

test('decodeRoomPlayer extracts clover (+0xa3) and candy (+0xa9) flags alongside equipment', () => {
  const rec = makeRoomPlayerRecord({
    slot: 2,
    name: 'Tester',
    clover: 1,
    candy: 3,
    equip: Object.assign(new Array(19).fill(0), { 13: 4030101, 15: 4050800, 16: 4050100 }),
  });
  const decoded = decodeRoomPlayer(rec);
  assert.equal(decoded.slot, 2);
  assert.equal(decoded.clover, 1);
  assert.equal(decoded.candy, 3);
  assert.equal(decoded.equipment[13], 4030101);
  assert.equal(decoded.equipment[15], 4050800);
  assert.equal(decoded.equipment[16], 4050100);
});

test('nativeConnectionQualityFrame maps native ui_315 RTT thresholds and offline state', () => {
  assert.equal(nativeConnectionQualityFrame({ isLocal: true, connected: false, rttMs: 500 }), 0);
  assert.equal(nativeConnectionQualityFrame({ isLocal: false, connected: true, rttMs: null }), 0);
  assert.equal(nativeConnectionQualityFrame({ isLocal: false, connected: true, rttMs: 79 }), 0);
  assert.equal(nativeConnectionQualityFrame({ isLocal: false, connected: true, rttMs: 80 }), 1);
  assert.equal(nativeConnectionQualityFrame({ isLocal: false, connected: true, rttMs: 299 }), 1);
  assert.equal(nativeConnectionQualityFrame({ isLocal: false, connected: true, rttMs: 300 }), 2);
  assert.equal(nativeConnectionQualityFrame({ isLocal: false, connected: true, rttMs: -1 }), 3);
  assert.equal(nativeConnectionQualityFrame({ isLocal: false, connected: false, rttMs: 10 }), 3);
});

test('nativeRoomSlotBadges matches native Sector, Base, Battle, Clover, Candy, and UI manifest specs', () => {
  const equip = new Array(19).fill(0);
  equip[13] = 4030102; // RevivalPack
  equip[15] = 4050800; // OpsTeam (Sector merc)
  equip[16] = 4050100; // Boza (Base merc)
  const player = { slot: 1, clover: 1, candy: 1, equipment: equip };
  const packs = { '4050800': 1 };

  // Sector (rule 2): RevivalPack + Sector merc + Clover + Candy + yellow conn bar (120ms -> 1)
  const sectorBadges = nativeRoomSlotBadges(player, {
    rule: 2,
    ownSlot: 0,
    connectedSlots: [0, 1],
    rttBySlot: { 1: 120 },
    sectorMercenaryPacks: packs,
  });
  assert.equal(sectorBadges.connFrame, 1);
  assert.equal(sectorBadges.revivalPack, true);
  assert.equal(sectorBadges.clover, true);
  assert.equal(sectorBadges.candy, true);
  assert.deepEqual(sectorBadges.mercItemIds, [
    { itemId: 4050800, offset: [25, 90], size: [15, 15] },
  ]);

  // Base (rule 3): no RevivalPack icon, shows Base merc slots [15] and [16] at [8,90] & [25,90]
  const baseBadges = nativeRoomSlotBadges(player, {
    rule: 3,
    ownSlot: 0,
    connectedSlots: [0],
    sectorMercenaryPacks: packs,
  });
  assert.equal(baseBadges.connFrame, 3);
  assert.equal(baseBadges.revivalPack, false);
  assert.deepEqual(baseBadges.mercItemIds, [
    { itemId: 4050800, offset: [8, 90], size: [15, 15] },
    { itemId: 4050100, offset: [25, 90], size: [15, 15] },
  ]);

  // Battle (rule 0/1): no RevivalPack and no mercenary badges
  const battleBadges = nativeRoomSlotBadges(player, { rule: 0, ownSlot: 1 });
  assert.equal(battleBadges.connFrame, 0);
  assert.equal(battleBadges.revivalPack, false);
  assert.deepEqual(battleBadges.mercItemIds, []);

  // Verify referenced UI artwork files exist in manifest.json
  const manifest = JSON.parse(readFileSync(new URL('../assets/ui/manifest.json', import.meta.url)));
  for (const key of [
    NATIVE_ROOM_SLOT_OVERLAYS.connQuality.texture,
    NATIVE_ROOM_SLOT_OVERLAYS.revivalPack.texture,
    NATIVE_ROOM_SLOT_OVERLAYS.clover.texture,
    NATIVE_ROOM_SLOT_OVERLAYS.candy.texture,
  ]) {
    assert.ok(manifest.images[key], `missing ${key} in manifest.json`);
  }
});
