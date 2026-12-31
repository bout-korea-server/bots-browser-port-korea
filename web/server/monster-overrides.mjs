import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const mapsCatalog = JSON.parse(readFileSync(new URL('../assets/ui/maps.json', import.meta.url), 'utf8'));
const dropSourcesCatalog = JSON.parse(readFileSync(new URL('../assets/ui/sector-drop-sources.json', import.meta.url), 'utf8'));

export const VALID_SECTOR_MAP_IDS = new Set((mapsCatalog.tables?.planet?.records ?? []).map((r) => r.wireId));
export const VALID_ENEMY_DEF_IDS = new Set((dropSourcesCatalog.definitions ?? []).map((d) => d.id));

export const MONSTER_OVERRIDES_DEFAULTS = Object.freeze({
  byMap: Object.freeze({}),
  byEnemy: Object.freeze({}),
});

export const monsterOverridesFile = process.env.BOTS_MONSTER_OVERRIDES_FILE ||
  fileURLToPath(new URL('../../runtime/state/monster-overrides.json', import.meta.url));

const MAP_FIELDS = Object.freeze({
  hpMultiplier: [0.1, 16],
  damageMultiplier: [0, 16],
});

const ENEMY_FLOAT_FIELDS = Object.freeze({
  hpMultiplier: [0.1, 16],
  damageMultiplier: [0, 16],
  speedMultiplier: [0.25, 4],
});

function validateFloatRange(val, min, max, label) {
  if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
    throw new RangeError(`${label} must be a number between ${min} and ${max}`);
  }
  return val;
}

export function validateMonsterOverrides(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid monster overrides object');
  }
  const rawByMap = input.byMap === undefined ? {} : input.byMap;
  const rawByEnemy = input.byEnemy === undefined ? {} : input.byEnemy;
  if (!rawByMap || typeof rawByMap !== 'object' || Array.isArray(rawByMap)) {
    throw new RangeError('monsterOverrides.byMap must be an object keyed by Sector map wireId');
  }
  if (!rawByEnemy || typeof rawByEnemy !== 'object' || Array.isArray(rawByEnemy)) {
    throw new RangeError('monsterOverrides.byEnemy must be an object keyed by enemy definition ID');
  }

  const byMap = {};
  for (const key of Object.keys(rawByMap).sort((a, b) => Number(a) - Number(b))) {
    if (!/^\d+$/.test(key) || !VALID_SECTOR_MAP_IDS.has(Number(key))) {
      throw new RangeError(`Unknown Sector map wireId: ${key}`);
    }
    const entry = rawByMap[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new RangeError(`Invalid override entry for map ${key}`);
    }
    const fields = Object.keys(entry);
    if (fields.length === 0) {
      throw new RangeError(`Map ${key} override must specify at least one field`);
    }
    const cleaned = {};
    for (const field of fields) {
      if (Object.hasOwn(MAP_FIELDS, field)) {
        const [min, max] = MAP_FIELDS[field];
        cleaned[field] = validateFloatRange(entry[field], min, max, `map ${key} ${field}`);
      } else if (field === 'enemySwaps') {
        const rawSwaps = entry.enemySwaps;
        if (!rawSwaps || typeof rawSwaps !== 'object' || Array.isArray(rawSwaps)) {
          throw new RangeError(`map ${key} enemySwaps must be an object mapping enemyDefId -> enemyDefId`);
        }
        const swapEntries = Object.entries(rawSwaps);
        if (swapEntries.length > 30) {
          throw new RangeError(`map ${key} enemySwaps supports at most 30 entries`);
        }
        const swaps = {};
        for (const [fromKey, toVal] of swapEntries) {
          if (!/^\d+$/.test(fromKey) || !VALID_ENEMY_DEF_IDS.has(Number(fromKey))) {
            throw new RangeError(`Unknown swap source enemy definition ID: ${fromKey}`);
          }
          if (!Number.isInteger(toVal) || !VALID_ENEMY_DEF_IDS.has(toVal)) {
            throw new RangeError(`Unknown swap target enemy definition ID: ${toVal}`);
          }
          swaps[fromKey] = toVal;
        }
        if (Object.keys(swaps).length > 0) cleaned.enemySwaps = swaps;
      } else {
        throw new RangeError(`Unknown map override field "${field}" for map ${key}`);
      }
    }
    byMap[key] = cleaned;
  }

  const byEnemy = {};
  for (const key of Object.keys(rawByEnemy).sort((a, b) => Number(a) - Number(b))) {
    if (!/^\d+$/.test(key) || !VALID_ENEMY_DEF_IDS.has(Number(key))) {
      throw new RangeError(`Unknown enemy definition ID: ${key}`);
    }
    const entry = rawByEnemy[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new RangeError(`Invalid override entry for enemy ${key}`);
    }
    const fields = Object.keys(entry);
    if (fields.length === 0) {
      throw new RangeError(`Enemy ${key} override must specify at least one field`);
    }
    const cleaned = {};
    for (const field of fields) {
      if (Object.hasOwn(ENEMY_FLOAT_FIELDS, field)) {
        const [min, max] = ENEMY_FLOAT_FIELDS[field];
        cleaned[field] = validateFloatRange(entry[field], min, max, `enemy ${key} ${field}`);
      } else if (field === 'maxHp') {
        const val = entry[field];
        if (!Number.isInteger(val) || val < 1 || val > 1_000_000) {
          throw new RangeError(`enemy ${key} maxHp must be an integer between 1 and 1000000`);
        }
        cleaned.maxHp = val;
      } else {
        throw new RangeError(`Unknown enemy override field "${field}" for enemy ${key}`);
      }
    }
    byEnemy[key] = cleaned;
  }

  return { byMap, byEnemy };
}

export async function readMonsterOverrides(file = monsterOverridesFile) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return validateMonsterOverrides(JSON.parse(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError || error instanceof RangeError) {
      return { byMap: {}, byEnemy: {} };
    }
    throw error;
  }
}

export function readMonsterOverridesSync(file = monsterOverridesFile) {
  try {
    const raw = readFileSync(file, 'utf8');
    return validateMonsterOverrides(JSON.parse(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError || error instanceof RangeError) {
      return { byMap: {}, byEnemy: {} };
    }
    throw error;
  }
}

export async function saveMonsterOverrides(input, file = monsterOverridesFile) {
  const validated = validateMonsterOverrides(input);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(validated, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
  return validated;
}

export function resolveEnemyOverrideMultipliers(monsterOverrides, serverConfig, mapWireId, enemyDefId) {
  const mapOv = mapWireId !== undefined && mapWireId !== null
    ? monsterOverrides?.byMap?.[String(mapWireId)]
    : undefined;
  const enemyOv = enemyDefId !== undefined && enemyDefId !== null
    ? monsterOverrides?.byEnemy?.[String(enemyDefId)]
    : undefined;
  const baseHpMult = serverConfig?.enemyHpMultiplier ?? 1;
  const baseDmgMult = serverConfig?.enemyDamageMultiplier ?? 1;
  return {
    hpMultiplier: baseHpMult * (mapOv?.hpMultiplier ?? 1) * (enemyOv?.hpMultiplier ?? 1),
    damageMultiplier: baseDmgMult * (mapOv?.damageMultiplier ?? 1) * (enemyOv?.damageMultiplier ?? 1),
    speedMultiplier: enemyOv?.speedMultiplier ?? 1,
    maxHpOverride: enemyOv?.maxHp ?? null,
  };
}

export function resolveEnemySwap(monsterOverrides, mapWireId, enemyDefId) {
  if (mapWireId === undefined || mapWireId === null || enemyDefId === undefined || enemyDefId === null) return null;
  const swap = monsterOverrides?.byMap?.[String(mapWireId)]?.enemySwaps?.[String(enemyDefId)];
  return Number.isInteger(swap) ? swap : null;
}
