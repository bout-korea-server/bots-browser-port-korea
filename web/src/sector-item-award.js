export const SECTOR_ITEM_GRANT = 0x2f2c;
export const SECTOR_ITEM_AWARD_DURATION = 7499;

export function decodeSectorItemGrant(payload) {
  if (payload.length < 2) return null;
  if (payload[0] === 0 && payload[1] === 0x44) return { full: true };
  if (payload.length < 12 || payload[0] !== 1 || payload[11] > 4 || payload[10] > 9) return null;
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const itemId = view.getUint32(2, true);
  return itemId ? { itemId } : null;
}

const parts = ['Part Type: HEAD','Part Type: BODY','Part Type: ARM'];
const accessories = ['Item Type: Mini Bot','Item Type: Gun','Item Type: Energy Field','Item Type: Wing','Item Type: Shield','Item Type: Shoulder'];

export function sectorItemAwardText(player, item) {
  const category = Math.trunc(item.id / 1000000);
  const index = Math.trunc(item.id / 10000) % 10 - 1;
  const type = (category === 1 ? parts : category === 3 ? accessories : [])[index];
  return `[${player}] has obtained <${type ? type + ':' : ''}${item.name}>.`;
}

export function sectorItemAwardRect(point, expiresAt, now) {
  const remaining = expiresAt - now;
  if (!point || remaining <= 0 || Math.floor(remaining / 500) % 2 !== 0) return null;
  return [Math.trunc(point.x - 32), Math.trunc(point.y - 32),
    Math.trunc(point.x + 31), Math.trunc(point.y + 31)];
}
