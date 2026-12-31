import {localizeItemCatalogue} from '../src/ko-text.js';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const itemsCatalog = localizeItemCatalogue(JSON.parse(readFileSync(new URL('../assets/ui/items.json', import.meta.url), 'utf8')));

export const BASE_SHOP_ITEMS = new Map();
for (const item of itemsCatalog.items ?? []) {
  if (!BASE_SHOP_ITEMS.has(item.id)) {
    BASE_SHOP_ITEMS.set(item.id, item);
  }
}
export const VALID_SHOP_ITEM_IDS = new Set(BASE_SHOP_ITEMS.keys());

export const SHOP_OVERRIDES_DEFAULTS = Object.freeze({
  items: Object.freeze({}),
});

export const shopOverridesFile = process.env.BOTS_SHOP_OVERRIDES_FILE ||
  fileURLToPath(new URL('../../runtime/state/shop-overrides.properties', import.meta.url));

const INT_FIELDS = Object.freeze({
  buyGigas: [0, 0x7fffffff],
  buyCoins: [0, 99_999_999],
  sellGigas: [0, 0x7fffffff],
  level: [0, 125],
});

const ALLOWED_FIELDS = new Set([...Object.keys(INT_FIELDS), 'buyable', 'stats']);

export const ITEM_STAT_KEYS = Object.freeze([
  'hpp', 'attmin', 'attmax', 'atttransmin', 'atttransmax',
  'transgauge', 'crit', 'evade', 'spectrans', 'speed',
  'transbotdef', 'transbotatt', 'transspeed', 'luk', 'rangeatt',
]);
const ITEM_STAT_KEY_SET = new Set(ITEM_STAT_KEYS);
const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

function validateBulkRules(rawRules) {
  if (rawRules === undefined) return [];
  if (!Array.isArray(rawRules) || rawRules.length > 50) {
    throw new RangeError('shopOverrides.bulkRules must be an array of at most 50 rules');
  }
  const seen = new Set();
  return rawRules.map((rule, idx) => {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      throw new RangeError(`Invalid bulk rule at index ${idx}`);
    }
    const id = typeof rule.id === 'string' && rule.id.trim() ? rule.id.trim() : `rule-${idx + 1}`;
    if (id.length > 40 || CONTROL_CHAR_RE.test(id) || seen.has(id)) {
      throw new RangeError(`Bulk rule id must be unique and 1-40 printable characters: ${id}`);
    }
    seen.add(id);
    const label = typeof rule.label === 'string' ? rule.label.trim().replace(CONTROL_CHAR_RE, '').slice(0, 80) : '';
    const f = rule.filter ?? {};
    if (!f || typeof f !== 'object' || Array.isArray(f)) {
      throw new RangeError(`Bulk rule "${id}" filter must be an object`);
    }
    const filter = {};
    if (f.minLevel !== undefined) {
      if (!Number.isInteger(f.minLevel) || f.minLevel < 0 || f.minLevel > 125) throw new RangeError(`Bulk rule "${id}" minLevel must be 0..125`);
      filter.minLevel = f.minLevel;
    }
    if (f.maxLevel !== undefined) {
      if (!Number.isInteger(f.maxLevel) || f.maxLevel < 0 || f.maxLevel > 125) throw new RangeError(`Bulk rule "${id}" maxLevel must be 0..125`);
      filter.maxLevel = f.maxLevel;
    }
    if (filter.minLevel !== undefined && filter.maxLevel !== undefined && filter.minLevel > filter.maxLevel) {
      throw new RangeError(`Bulk rule "${id}" minLevel cannot exceed maxLevel`);
    }
    if (f.bot !== undefined) {
      if (!Number.isInteger(f.bot) || f.bot < 0 || f.bot > 3) throw new RangeError(`Bulk rule "${id}" bot must be 0..3`);
      filter.bot = f.bot;
    }
    if (f.part !== undefined) {
      if (!Number.isInteger(f.part) || f.part < 0 || f.part > 99) throw new RangeError(`Bulk rule "${id}" part must be 0..99`);
      filter.part = f.part;
    }
    if (f.priceType !== undefined) {
      if (!['all', 'gigas', 'coins'].includes(f.priceType)) throw new RangeError(`Bulk rule "${id}" priceType must be all, gigas, or coins`);
      filter.priceType = f.priceType;
    }
    const out = { id, ...(label ? { label } : {}), filter };
    for (const multKey of ['gigasPriceMultiplier', 'coinPriceMultiplier', 'sellPriceMultiplier']) {
      if (rule[multKey] !== undefined) {
        const v = rule[multKey];
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 16) {
          throw new RangeError(`Bulk rule "${id}" ${multKey} must be a number between 0 and 16`);
        }
        out[multKey] = v;
      }
    }
    if (rule.buyable !== undefined) {
      if (typeof rule.buyable !== 'boolean') throw new RangeError(`Bulk rule "${id}" buyable must be a boolean`);
      out.buyable = rule.buyable;
    }
    return out;
  });
}

export function validateShopOverrides(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid shop overrides object');
  }
  const rawItems = input.items === undefined ? {} : input.items;
  if (!rawItems || typeof rawItems !== 'object' || Array.isArray(rawItems)) {
    throw new RangeError('shopOverrides.items must be an object keyed by item ID');
  }
  const keys = Object.keys(rawItems);
  if (keys.length > VALID_SHOP_ITEM_IDS.size) {
    throw new RangeError(`Too many shop overrides (max ${VALID_SHOP_ITEM_IDS.size})`);
  }
  const sortedKeys = keys.slice().sort((a, b) => Number(a) - Number(b));
  const items = {};
  for (const key of sortedKeys) {
    if (!/^\d+$/.test(key)) {
      throw new RangeError(`Invalid item ID key: ${key}`);
    }
    const id = Number(key);
    if (!VALID_SHOP_ITEM_IDS.has(id)) {
      throw new RangeError(`Unknown item ID: ${id}`);
    }
    const entry = rawItems[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new RangeError(`Invalid override entry for item ${id}`);
    }
    const entryKeys = Object.keys(entry);
    if (entryKeys.length === 0) {
      throw new RangeError(`Item ${id} override must specify at least one field`);
    }
    const cleaned = {};
    for (const field of entryKeys) {
      if (!ALLOWED_FIELDS.has(field)) {
        throw new RangeError(`Unknown shop override field "${field}" for item ${id}`);
      }
      const val = entry[field];
      if (field === 'buyable') {
        if (typeof val !== 'boolean') {
          throw new RangeError(`item ${id} buyable must be a boolean`);
        }
        cleaned.buyable = val;
      } else if (field === 'stats') {
        if (!val || typeof val !== 'object' || Array.isArray(val)) {
          throw new RangeError(`item ${id} stats must be an object`);
        }
        const statEntries = Object.entries(val);
        if (statEntries.length === 0) {
          throw new RangeError(`item ${id} stats must specify at least one stat`);
        }
        const statsClean = {};
        for (const [statKey, statVal] of statEntries) {
          if (!ITEM_STAT_KEY_SET.has(statKey)) {
            throw new RangeError(`Unknown stat key "${statKey}" for item ${id}`);
          }
          if (!Number.isInteger(statVal) || statVal < -32000 || statVal > 32000) {
            throw new RangeError(`item ${id} stat ${statKey} must be an integer between -32000 and 32000`);
          }
          statsClean[statKey] = statVal;
        }
        cleaned.stats = statsClean;
      } else {
        const [min, max] = INT_FIELDS[field];
        if (!Number.isInteger(val) || val < min || val > max) {
          throw new RangeError(`item ${id} ${field} must be an integer between ${min} and ${max}`);
        }
        cleaned[field] = val;
      }
    }
    items[String(id)] = cleaned;
  }
  const bulkRules = validateBulkRules(input.bulkRules);
  return bulkRules.length > 0 ? { items, bulkRules } : { items };
}

function parseShopOverridesProperties(raw) {
  const items = {};
  const bulkMap = new Map();
  for (const line of String(raw).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
    const sep = trimmed.indexOf('=');
    if (sep < 1) continue;
    const key = trimmed.slice(0, sep).trim();
    const val = trimmed.slice(sep + 1).trim();
    const statMatch = /^item\.(\d+)\.stat\.([A-Za-z]+)$/.exec(key);
    if (statMatch) {
      const [, id, statKey] = statMatch;
      if (!ITEM_STAT_KEY_SET.has(statKey)) continue;
      if (!items[id]) items[id] = {};
      if (!items[id].stats) items[id].stats = {};
      items[id].stats[statKey] = val === '' ? NaN : Number(val);
      continue;
    }
    const bulkMatch = /^bulk\.(\d+)\.([A-Za-z]+)$/.exec(key);
    if (bulkMatch) {
      const [, idxRaw, field] = bulkMatch;
      const idx = Number(idxRaw);
      if (!bulkMap.has(idx)) bulkMap.set(idx, { filter: {} });
      const rule = bulkMap.get(idx);
      if (field === 'id' || field === 'label') rule[field] = val;
      else if (field === 'priceType') rule.filter.priceType = val;
      else if (['minLevel', 'maxLevel', 'bot', 'part'].includes(field)) rule.filter[field] = Number(val);
      else if (['gigasPriceMultiplier', 'coinPriceMultiplier', 'sellPriceMultiplier'].includes(field)) rule[field] = Number(val);
      else if (field === 'buyable') rule.buyable = val === '1' || val.toLowerCase() === 'true';
      continue;
    }
    const match = /^item\.(\d+)\.([A-Za-z]+)$/.exec(key);
    if (!match) continue;
    const [, id, field] = match;
    if (!ALLOWED_FIELDS.has(field) || field === 'stats') continue;
    if (!items[id]) items[id] = {};
    if (field === 'buyable') {
      if (val === '1' || val.toLowerCase() === 'true') items[id].buyable = true;
      else if (val === '0' || val.toLowerCase() === 'false') items[id].buyable = false;
      else throw new RangeError(`Invalid buyable value for item ${id}`);
    } else {
      items[id][field] = val === '' ? NaN : Number(val);
    }
  }
  const bulkRules = [...bulkMap.entries()].sort((a, b) => a[0] - b[0]).map(([, r]) => r);
  return bulkRules.length > 0 ? { items, bulkRules } : { items };
}

export async function readShopOverrides(file = shopOverridesFile) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return validateShopOverrides(parseShopOverridesProperties(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof RangeError) {
      return { items: {} };
    }
    throw error;
  }
}

export function readShopOverridesSync(file = shopOverridesFile) {
  try {
    const raw = readFileSync(file, 'utf8');
    return validateShopOverrides(parseShopOverridesProperties(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof RangeError) {
      return { items: {} };
    }
    throw error;
  }
}

export async function saveShopOverrides(input, file = shopOverridesFile) {
  const validated = validateShopOverrides(input);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    const lines = [];
    for (const [id, entry] of Object.entries(validated.items)) {
      for (const [field, val] of Object.entries(entry)) {
        if (field === 'stats') {
          for (const [statKey, statVal] of Object.entries(val)) {
            lines.push(`item.${id}.stat.${statKey}=${statVal}`);
          }
        } else {
          lines.push(`item.${id}.${field}=${field === 'buyable' ? (val ? 1 : 0) : val}`);
        }
      }
    }
    if (Array.isArray(validated.bulkRules)) {
      validated.bulkRules.forEach((rule, idx) => {
        lines.push(`bulk.${idx}.id=${rule.id}`);
        if (rule.label) lines.push(`bulk.${idx}.label=${rule.label}`);
        for (const [fk, fv] of Object.entries(rule.filter ?? {})) {
          lines.push(`bulk.${idx}.${fk}=${fv}`);
        }
        for (const multKey of ['gigasPriceMultiplier', 'coinPriceMultiplier', 'sellPriceMultiplier']) {
          if (rule[multKey] !== undefined) lines.push(`bulk.${idx}.${multKey}=${rule[multKey]}`);
        }
        if (rule.buyable !== undefined) lines.push(`bulk.${idx}.buyable=${rule.buyable ? 1 : 0}`);
      });
    }
    await fs.writeFile(temp, lines.length ? lines.join('\n') + '\n' : '', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
  return validated;
}

function itemMatchesBulkRule(item, rule) {
  const f = rule?.filter ?? {};
  const lv = Number(item?.level ?? 0);
  if (f.minLevel !== undefined && lv < f.minLevel) return false;
  if (f.maxLevel !== undefined && lv > f.maxLevel) return false;
  if (f.bot !== undefined && Number(item?.bot ?? 0) !== f.bot) return false;
  if (f.part !== undefined && Number(item?.part ?? 0) !== f.part) return false;
  if (f.priceType === 'gigas' && !(Number(item?.buyGigas ?? 0) > 0)) return false;
  if (f.priceType === 'coins' && !(Number(item?.buyCoins ?? 0) > 0)) return false;
  return true;
}

export function applyShopOverridesToItem(item, shopOverrides = SHOP_OVERRIDES_DEFAULTS, serverConfig = {}) {
  const ov = shopOverrides?.items?.[String(item?.id)];
  let gMult = serverConfig?.shopGigasPriceMultiplier ?? 1;
  let cMult = serverConfig?.shopCoinPriceMultiplier ?? 1;
  let sMult = serverConfig?.shopSellPriceMultiplier ?? 1;
  let bulkBuyable;
  for (const rule of shopOverrides?.bulkRules ?? []) {
    if (!itemMatchesBulkRule(item, rule)) continue;
    if (rule.gigasPriceMultiplier !== undefined) gMult *= rule.gigasPriceMultiplier;
    if (rule.coinPriceMultiplier !== undefined) cMult *= rule.coinPriceMultiplier;
    if (rule.sellPriceMultiplier !== undefined) sMult *= rule.sellPriceMultiplier;
    if (rule.buyable !== undefined) bulkBuyable = rule.buyable;
  }
  const buyableOverride = ov?.buyable !== undefined ? ov.buyable : bulkBuyable;
  const mergedStats = ov?.stats ? { ...(item.stats ?? {}), ...ov.stats } : item.stats;
  return {
    ...item,
    buyGigas: ov?.buyGigas !== undefined
      ? ov.buyGigas
      : (item.buyGigas ? Math.max(0, Math.round(item.buyGigas * gMult)) : item.buyGigas),
    buyCoins: ov?.buyCoins !== undefined
      ? ov.buyCoins
      : (item.buyCoins ? Math.max(0, Math.round(item.buyCoins * cMult)) : item.buyCoins),
    sellGigas: ov?.sellGigas !== undefined
      ? ov.sellGigas
      : (item.sellGigas ? Math.max(0, Math.round(item.sellGigas * sMult)) : item.sellGigas),
    level: ov?.level !== undefined ? ov.level : item.level,
    ...(mergedStats !== undefined ? { stats: mergedStats } : {}),
    ...(buyableOverride !== undefined ? { buyableOverride } : {}),
  };
}
