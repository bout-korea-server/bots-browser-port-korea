import { readFileSync, statSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GAME_DATA_DIR } from './paths.mjs';

export const NATIVE_PROFANITY_ERROR = 'Inappropriate words have been detected!  Please refrain from using these words.';
export const SLANGS_BIN_PATH = path.join(GAME_DATA_DIR, 'script/slangs.bin');
export const profanityOverridesFile = process.env.BOTS_PROFANITY_OVERRIDES_FILE ||
  fileURLToPath(new URL('../../runtime/state/profanity-overrides.json', import.meta.url));

export const PROFANITY_OVERRIDES_DEFAULTS = Object.freeze({
  added: Object.freeze([]),
  removed: Object.freeze([]),
});

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const MAX_OVERRIDE_TERMS = 5000;
const MAX_TERM_LENGTH = 64;

const EMPTY_CATALOG = Object.freeze({
  words: new Set(),
  phrases: Object.freeze([]),
  phraseMatchers: Object.freeze([]),
  entries: Object.freeze([]),
});

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function sortAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function buildCatalogFromEntries(rawEntries) {
  const words = new Set();
  const phrases = [];
  const entries = [];
  const seen = new Set();
  for (const raw of rawEntries) {
    const entry = String(raw ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (!entry || seen.has(entry)) continue;
    seen.add(entry);
    entries.push(entry);
    if (entry.includes(' ')) {
      phrases.push(entry);
    } else {
      words.add(entry);
    }
  }
  const phraseMatchers = phrases.map(
    (phrase) => new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(phrase)}(?:[^a-z0-9]|$)`, 'i'),
  );
  return { words, phrases, phraseMatchers, entries };
}

export function normalizeProfanityTerm(raw) {
  if (typeof raw !== 'string') {
    throw new RangeError('Profanity term must be a string');
  }
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) {
    throw new RangeError(`Profanity term must be 1 to ${MAX_TERM_LENGTH} printable characters`);
  }
  const normalized = trimmed.replace(/\s+/g, ' ').toLowerCase();
  if (!normalized || normalized.length > MAX_TERM_LENGTH) {
    throw new RangeError(`Profanity term must be 1 to ${MAX_TERM_LENGTH} printable characters`);
  }
  return normalized;
}

export function validateProfanityOverrides(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid profanity overrides object');
  }
  const rawAdded = input.added === undefined ? [] : input.added;
  const rawRemoved = input.removed === undefined ? [] : input.removed;
  if (!Array.isArray(rawAdded) || rawAdded.length > MAX_OVERRIDE_TERMS) {
    throw new RangeError(`added must be an array of at most ${MAX_OVERRIDE_TERMS} terms`);
  }
  if (!Array.isArray(rawRemoved) || rawRemoved.length > MAX_OVERRIDE_TERMS) {
    throw new RangeError(`removed must be an array of at most ${MAX_OVERRIDE_TERMS} terms`);
  }
  const addedSet = new Set();
  for (const item of rawAdded) addedSet.add(normalizeProfanityTerm(item));
  const removedSet = new Set();
  for (const item of rawRemoved) removedSet.add(normalizeProfanityTerm(item));
  for (const term of addedSet) {
    if (removedSet.has(term)) {
      throw new RangeError(`Term "${term}" cannot be in both added and removed lists`);
    }
  }
  return {
    added: [...addedSet].sort(sortAscii),
    removed: [...removedSet].sort(sortAscii),
  };
}

export function buildProfanityCatalog(baseEntries = [], overrides = PROFANITY_OVERRIDES_DEFAULTS) {
  const removedSet = new Set(overrides?.removed ?? []);
  const combined = [];
  for (const entry of baseEntries) {
    if (!removedSet.has(entry)) combined.push(entry);
  }
  for (const entry of overrides?.added ?? []) {
    combined.push(entry);
  }
  return buildCatalogFromEntries(combined);
}

export function parseSlangsBin(buffer) {
  const view = Buffer.isBuffer(buffer)
    ? buffer
    : buffer instanceof Uint8Array
      ? Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength)
      : null;
  if (!view || view.length < 12) {
    throw new TypeError('Invalid slangs.bin buffer');
  }
  const dataLen = view.readUInt32LE(4);
  const start = 8;
  const end = Math.min(view.length, start + dataLen);
  const decoded = Buffer.allocUnsafe(end - start);
  for (let i = start; i < end; i++) {
    decoded[i - start] = view[i] ^ 0xff;
  }
  const lines = decoded.toString('latin1').split(/\r?\n/);
  let startIndex = 0;
  if (lines.length && /^\d+$/.test(lines[0].trim())) {
    startIndex = 1;
  }
  return buildCatalogFromEntries(lines.slice(startIndex));
}

let cachedDefaultPath = null;
let cachedDefaultCatalog = null;
const effectiveCatalogCache = new Map();

function clearEffectiveCacheForFile(filePath) {
  const resolved = path.resolve(filePath);
  for (const key of effectiveCatalogCache.keys()) {
    if (key.includes(`|${resolved}|`)) {
      effectiveCatalogCache.delete(key);
    }
  }
}

export function loadDefaultSlangs(filePath = SLANGS_BIN_PATH) {
  if (cachedDefaultCatalog && cachedDefaultPath === filePath) {
    return cachedDefaultCatalog;
  }
  try {
    const raw = readFileSync(filePath);
    const parsed = parseSlangsBin(raw);
    cachedDefaultPath = filePath;
    cachedDefaultCatalog = parsed;
    return parsed;
  } catch {
    return EMPTY_CATALOG;
  }
}

export async function readProfanityOverrides(file = profanityOverridesFile) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return validateProfanityOverrides(JSON.parse(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError || error instanceof RangeError) {
      return { added: [], removed: [] };
    }
    throw error;
  }
}

export function readProfanityOverridesSync(file = profanityOverridesFile) {
  try {
    const raw = readFileSync(file, 'utf8');
    return validateProfanityOverrides(JSON.parse(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError || error instanceof RangeError) {
      return { added: [], removed: [] };
    }
    throw error;
  }
}

export async function saveProfanityOverrides(input, file = profanityOverridesFile) {
  const validated = validateProfanityOverrides(input);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(validated, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
  clearEffectiveCacheForFile(file);
  return validated;
}

export function loadEffectiveSlangs({ slangsPath = SLANGS_BIN_PATH, overridesFile = profanityOverridesFile } = {}) {
  const base = loadDefaultSlangs(slangsPath);
  let mtimeMs = -1;
  let size = -1;
  try {
    const st = statSync(overridesFile);
    mtimeMs = st.mtimeMs;
    size = st.size;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      return base;
    }
  }
  const cacheKey = `${path.resolve(slangsPath)}|${path.resolve(overridesFile)}|${mtimeMs}|${size}`;
  const hit = effectiveCatalogCache.get(cacheKey);
  if (hit) return hit;

  const overrides = mtimeMs === -1 ? { added: [], removed: [] } : readProfanityOverridesSync(overridesFile);
  const effective = (overrides.added.length === 0 && overrides.removed.length === 0)
    ? base
    : buildProfanityCatalog(base.entries, overrides);
  if (effectiveCatalogCache.size > 32) {
    effectiveCatalogCache.clear();
  }
  effectiveCatalogCache.set(cacheKey, effective);
  return effective;
}

export function findMatchingProfanity(text, catalog = loadEffectiveSlangs()) {
  if (typeof text !== 'string' || !text.trim()) return [];
  if (!catalog || (!catalog.words?.size && !catalog.phrases?.length)) return [];
  const lower = text.toLowerCase();
  const matched = [];
  const seen = new Set();
  const addMatch = (term) => {
    if (!seen.has(term)) {
      seen.add(term);
      matched.push(term);
    }
  };
  const tokens = lower.split(/\s+/);
  for (const token of tokens) {
    if (!token) continue;
    if (catalog.words.has(token)) {
      addMatch(token);
      continue;
    }
    const stripped = token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '');
    if (stripped && catalog.words.has(stripped)) {
      addMatch(stripped);
    }
  }
  if (catalog.phrases?.length) {
    const collapsed = lower.replace(/\s+/g, ' ').trim();
    const matchers = catalog.phraseMatchers
      ?? catalog.phrases.map((phrase) => new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(phrase)}(?:[^a-z0-9]|$)`, 'i'));
    for (let i = 0; i < catalog.phrases.length; i++) {
      if (matchers[i].test(collapsed)) {
        addMatch(catalog.phrases[i]);
      }
    }
  }
  return matched;
}

export function containsProfanity(text, catalog = loadEffectiveSlangs()) {
  return findMatchingProfanity(text, catalog).length > 0;
}

export async function getProfanityState({ slangsPath = SLANGS_BIN_PATH, overridesFile = profanityOverridesFile } = {}) {
  const base = loadDefaultSlangs(slangsPath);
  const overrides = await readProfanityOverrides(overridesFile);
  const baseSet = new Set(base.entries);
  const effectiveRemoved = overrides.removed.filter((term) => baseSet.has(term));
  const removedSet = new Set(effectiveRemoved);
  const effectiveAdded = overrides.added.filter((term) => !baseSet.has(term));

  const terms = [];
  for (const term of base.entries) {
    terms.push({ term, source: 'base', enabled: !removedSet.has(term) });
  }
  for (const term of effectiveAdded) {
    terms.push({ term, source: 'custom', enabled: true });
  }
  terms.sort((a, b) => sortAscii(a.term, b.term));

  const activeCount = (base.entries.length - effectiveRemoved.length) + effectiveAdded.length;
  return {
    baseCount: base.entries.length,
    activeCount,
    addedCount: effectiveAdded.length,
    removedCount: effectiveRemoved.length,
    added: effectiveAdded,
    removed: effectiveRemoved,
    terms,
  };
}

export async function updateProfanityTerm(input, { slangsPath = SLANGS_BIN_PATH, overridesFile = profanityOverridesFile } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid profanity update payload');
  }
  const baseSet = new Set(loadDefaultSlangs(slangsPath).entries);
  const current = await readProfanityOverrides(overridesFile);
  const addedSet = new Set(current.added);
  const removedSet = new Set(current.removed);

  if (input.action !== undefined) {
    const action = String(input.action).trim().toLowerCase();
    if (action === 'reset') {
      await saveProfanityOverrides({ added: [], removed: [] }, overridesFile);
    } else if (action === 'add') {
      const term = normalizeProfanityTerm(input.term);
      if (baseSet.has(term)) {
        removedSet.delete(term);
        addedSet.delete(term);
      } else {
        removedSet.delete(term);
        addedSet.add(term);
      }
      await saveProfanityOverrides({ added: [...addedSet], removed: [...removedSet] }, overridesFile);
    } else if (action === 'remove' || action === 'disable') {
      const term = normalizeProfanityTerm(input.term);
      if (baseSet.has(term)) {
        addedSet.delete(term);
        removedSet.add(term);
      } else {
        addedSet.delete(term);
        removedSet.delete(term);
      }
      await saveProfanityOverrides({ added: [...addedSet], removed: [...removedSet] }, overridesFile);
    } else if (action === 'restore') {
      const term = normalizeProfanityTerm(input.term);
      removedSet.delete(term);
      await saveProfanityOverrides({ added: [...addedSet], removed: [...removedSet] }, overridesFile);
    } else {
      throw new RangeError(`Unknown profanity update action: ${input.action}`);
    }
  } else {
    await saveProfanityOverrides({ added: input.added, removed: input.removed }, overridesFile);
  }

  return getProfanityState({ slangsPath, overridesFile });
}
