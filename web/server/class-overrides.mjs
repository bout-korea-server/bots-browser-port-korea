import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const CLASS_KEYS = Object.freeze(['patch', 'surge', 'ram']);
export const BOT_TYPE_TO_CLASS = Object.freeze({ 1: 'patch', 2: 'surge', 3: 'ram' });
export const CLASS_OVERRIDES_DEFAULTS = Object.freeze({});

export const classOverridesFile = process.env.BOTS_CLASS_OVERRIDES_FILE ||
  fileURLToPath(new URL('../../runtime/state/class-overrides.properties', import.meta.url));

const INT_FIELDS = Object.freeze({
  startingHp: [1, 32000],
  startingAttMin: [1, 32000],
  startingAttMax: [1, 32000],
  startingAttMinTrans: [1, 32000],
  startingAttMaxTrans: [1, 32000],
  levelUpHpGain: [0, 5000],
  levelUpAttMinGain: [0, 1000],
  levelUpAttMaxGain: [0, 1000],
  levelUpAttMinTransGain: [0, 1000],
  levelUpAttMaxTransGain: [0, 1000],
});

const FLOAT_FIELDS = Object.freeze({
  damageMultiplier: [0.1, 16],
  speedMultiplier: [0.25, 4],
});

const ALL_FIELDS = new Set([...Object.keys(INT_FIELDS), ...Object.keys(FLOAT_FIELDS)]);

export function validateClassOverrides(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid class overrides object');
  }
  const out = {};
  for (const key of Object.keys(input)) {
    if (!CLASS_KEYS.includes(key)) {
      throw new RangeError(`Unknown bot class "${key}" (expected patch, surge, or ram)`);
    }
    const entry = input[key];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new RangeError(`Invalid override entry for class "${key}"`);
    }
    const fields = Object.keys(entry);
    if (fields.length === 0) continue;
    const cleaned = {};
    for (const field of fields) {
      if (!ALL_FIELDS.has(field)) {
        throw new RangeError(`Unknown class override field "${field}" for "${key}"`);
      }
      const val = entry[field];
      if (Object.hasOwn(INT_FIELDS, field)) {
        const [min, max] = INT_FIELDS[field];
        if (!Number.isInteger(val) || val < min || val > max) {
          throw new RangeError(`${key}.${field} must be an integer between ${min} and ${max}`);
        }
        cleaned[field] = val;
      } else {
        const [min, max] = FLOAT_FIELDS[field];
        if (typeof val !== 'number' || !Number.isFinite(val) || val < min || val > max) {
          throw new RangeError(`${key}.${field} must be a number between ${min} and ${max}`);
        }
        cleaned[field] = val;
      }
    }
    if (cleaned.startingAttMin !== undefined && cleaned.startingAttMax !== undefined && cleaned.startingAttMin > cleaned.startingAttMax) {
      throw new RangeError(`${key}.startingAttMin cannot exceed startingAttMax`);
    }
    if (cleaned.startingAttMinTrans !== undefined && cleaned.startingAttMaxTrans !== undefined && cleaned.startingAttMinTrans > cleaned.startingAttMaxTrans) {
      throw new RangeError(`${key}.startingAttMinTrans cannot exceed startingAttMaxTrans`);
    }
    if (Object.keys(cleaned).length > 0) out[key] = cleaned;
  }
  return out;
}

function parseClassOverridesProperties(raw) {
  const out = {};
  for (const line of String(raw).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('!')) continue;
    const sep = trimmed.indexOf('=');
    if (sep < 1) continue;
    const key = trimmed.slice(0, sep).trim();
    const val = trimmed.slice(sep + 1).trim();
    const match = /^class\.(patch|surge|ram)\.([A-Za-z]+)$/.exec(key);
    if (!match) continue;
    const [, cls, field] = match;
    if (!ALL_FIELDS.has(field)) continue;
    if (!out[cls]) out[cls] = {};
    out[cls][field] = val === '' ? NaN : Number(val);
  }
  return out;
}

export async function readClassOverrides(file = classOverridesFile) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return validateClassOverrides(parseClassOverridesProperties(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof RangeError) return {};
    throw error;
  }
}

export function readClassOverridesSync(file = classOverridesFile) {
  try {
    const raw = readFileSync(file, 'utf8');
    return validateClassOverrides(parseClassOverridesProperties(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof RangeError) return {};
    throw error;
  }
}

export async function saveClassOverrides(input, file = classOverridesFile) {
  const validated = validateClassOverrides(input);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    const lines = ['# Per-bot-class balance overrides (shared by Node & Java 8)'];
    for (const cls of CLASS_KEYS) {
      const entry = validated[cls];
      if (!entry) continue;
      for (const [field, val] of Object.entries(entry)) {
        lines.push(`class.${cls}.${field}=${val}`);
      }
    }
    await fs.writeFile(temp, lines.join('\n') + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
  return validated;
}

export function resolveClassOverride(classOverrides, botType) {
  const cls = typeof botType === 'number' ? BOT_TYPE_TO_CLASS[botType] : botType;
  if (!cls || !classOverrides) return null;
  return classOverrides[cls] ?? null;
}

export const CLASS_OVERRIDES_SCHEMA_META = Object.freeze({
  classes: CLASS_KEYS,
  intFields: INT_FIELDS,
  floatFields: FLOAT_FIELDS,
});
