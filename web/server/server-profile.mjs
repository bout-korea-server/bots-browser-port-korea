import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import {
  SERVER_CONFIG_DEFAULTS,
  SERVER_CONFIG_SCHEMA_META,
  serverConfigFile as defaultServerConfigFile,
  validateServerConfig,
  readServerConfig,
  saveServerConfig,
} from './server-config.mjs';
import {
  SECTOR_RATE_DEFAULTS,
  SECTOR_RATES_SCHEMA_META,
  SECTOR_MAP_METADATA,
  sectorRatesFile as defaultSectorRatesFile,
  validateSectorRates,
  readSectorRates,
  saveSectorRates,
  evaluateSectorRewards,
} from './sector-rates.mjs';
import {
  PROFANITY_OVERRIDES_DEFAULTS,
  profanityOverridesFile as defaultProfanityOverridesFile,
  validateProfanityOverrides,
  readProfanityOverrides,
  saveProfanityOverrides,
} from './profanity-filter.mjs';
import {
  SHOP_OVERRIDES_DEFAULTS,
  BASE_SHOP_ITEMS,
  VALID_SHOP_ITEM_IDS,
  shopOverridesFile as defaultShopOverridesFile,
  validateShopOverrides,
  readShopOverrides,
  saveShopOverrides,
  applyShopOverridesToItem,
} from './shop-overrides.mjs';
import {
  MONSTER_OVERRIDES_DEFAULTS,
  VALID_SECTOR_MAP_IDS,
  VALID_ENEMY_DEF_IDS,
  monsterOverridesFile as defaultMonsterOverridesFile,
  validateMonsterOverrides,
  readMonsterOverrides,
  saveMonsterOverrides,
  resolveEnemyOverrideMultipliers,
} from './monster-overrides.mjs';
import {
  CLASS_OVERRIDES_DEFAULTS,
  classOverridesFile as defaultClassOverridesFile,
  validateClassOverrides,
  readClassOverrides,
  saveClassOverrides,
} from './class-overrides.mjs';
import {
  DEFAULT_EVENT_PAGE,
  DEFAULT_MARKET_PAGE,
  readEventPage,
  readMarketPage,
  saveEventPage,
  saveMarketPage,
} from './event-page.mjs';

const placeholderSchema = JSON.parse(
  readFileSync(new URL('../assets/ui/sector-reward-placeholders.json', import.meta.url), 'utf8'),
);

export const PROFILE_SCHEMA_VERSION = 1;
const PROFILE_HISTORY_LIMIT = 30;
const CHANNEL_CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export const profileRollbackFile = process.env.BOTS_PROFILE_ROLLBACK_FILE ||
  fileURLToPath(new URL('../../runtime/state/profile-rollback.json', import.meta.url));

export const profileHistoryFile = process.env.BOTS_PROFILE_HISTORY_FILE ||
  fileURLToPath(new URL('../../runtime/state/profile-history.json', import.meta.url));

function resolveFiles(files = {}) {
  return {
    serverConfigFile: files.serverConfigFile ?? defaultServerConfigFile,
    ratesFile: files.ratesFile ?? defaultSectorRatesFile,
    profanityOverridesFile: files.profanityOverridesFile ?? defaultProfanityOverridesFile,
    shopOverridesFile: files.shopOverridesFile ?? defaultShopOverridesFile,
    monsterOverridesFile: files.monsterOverridesFile ?? defaultMonsterOverridesFile,
    classOverridesFile: files.classOverridesFile ?? defaultClassOverridesFile,
    eventPageFile: files.eventPageFile,
    marketPageFile: files.marketPageFile,
    profileRollbackFile: files.profileRollbackFile ?? profileRollbackFile,
    profileHistoryFile: files.profileHistoryFile ?? profileHistoryFile,
    modulesFile: files.modulesFile ?? null,
    moduleHost: files.moduleHost ?? null,
    accountAdmin: files.accountAdmin ?? null,
  };
}

export function validateProfileChannels(channels) {
  if (!Array.isArray(channels) || channels.length < 1 || channels.length > 12) {
    throw new RangeError('channels must be an array of 1 to 12 channel objects');
  }
  const out = [];
  let enabledCount = 0;
  for (const ch of channels) {
    if (!ch || typeof ch !== 'object' || Array.isArray(ch)) {
      throw new RangeError('Each channel must be an object');
    }
    const name = typeof ch.name === 'string' ? ch.name.trim() : '';
    if (!name || name.length > 22 || CHANNEL_CONTROL_CHAR_RE.test(name)) {
      throw new RangeError('Channel name must be 1 to 22 printable characters');
    }
    const minlevel = Number(ch.minlevel);
    const maxlevel = Number(ch.maxlevel);
    const status = ch.status === false || Number(ch.status) === 0 ? 0 : 1;
    if (!Number.isInteger(minlevel) || minlevel < 1 || minlevel > 255) {
      throw new RangeError('Channel minlevel must be an integer between 1 and 255');
    }
    if (!Number.isInteger(maxlevel) || maxlevel < minlevel || maxlevel > 255) {
      throw new RangeError('Channel maxlevel must be an integer between minlevel and 255');
    }
    const entry = { name, minlevel, maxlevel, status };
    if (ch.id !== undefined && ch.id !== null && ch.id !== '') {
      const id = Number(ch.id);
      if (!Number.isInteger(id) || id < 1 || id > 255) {
        throw new RangeError('Channel id must be an integer between 1 and 255');
      }
      entry.id = id;
    }
    if (status === 1) enabledCount++;
    out.push(entry);
  }
  if (enabledCount < 1) {
    throw new RangeError('At least one channel must remain enabled');
  }
  return out;
}

function makePreset({ id, name, description, tags, serverConfig = {}, sectorRates = {}, shopOverrides = {}, monsterOverrides = {} }) {
  return Object.freeze({
    id,
    name,
    description,
    tags: Object.freeze([...tags]),
    profile: Object.freeze({
      schemaVersion: PROFILE_SCHEMA_VERSION,
      name,
      serverConfig: Object.freeze(validateServerConfig({ ...SERVER_CONFIG_DEFAULTS, ...serverConfig })),
      sectorRates: Object.freeze(validateSectorRates({ ...SECTOR_RATE_DEFAULTS, ...sectorRates })),
      profanityOverrides: Object.freeze({ added: [], removed: [] }),
      shopOverrides: Object.freeze(validateShopOverrides({ ...SHOP_OVERRIDES_DEFAULTS, ...shopOverrides })),
      monsterOverrides: Object.freeze(validateMonsterOverrides({ ...MONSTER_OVERRIDES_DEFAULTS, ...monsterOverrides })),
    }),
  });
}

export const SERVER_PROFILE_PRESETS = Object.freeze([
  makePreset({
    id: 'classic',
    name: 'Classic 1× Acclaim',
    description: 'Vanilla staged defaults with 1× EXP/Gigas/drops, native shop prices, and unmodified enemy stats.',
    tags: ['classic', 'balanced', 'default'],
  }),
  makePreset({
    id: 'weekend-2x',
    name: '2× Weekend Event',
    description: 'Doubles EXP, Gigas, and drop rates with 20% off Gigas shop items and bonus party EXP.',
    tags: ['event', '2x', 'party'],
    serverConfig: {
      welcomeLine1: 'Welcome to BOTS — 2× Weekend Event Active!',
      welcomeLine2: '2× EXP, 2× Gigas, 2× Drops & 20% off Gigas Shop!',
      eventExpMultiplier: 2,
      eventGigasMultiplier: 2,
      eventDropMultiplier: 2,
      shopGigasPriceMultiplier: 0.8,
      luckDropChancePerPoint: 0.5,
    },
    sectorRates: {
      partyExpPercent: 25,
      dropRules: [
        { source: 'normal', item: 'box', rate: 15 },
        { source: 'subboss', item: 'box', rate: 40 },
        { source: 'boss', item: 'box', rate: 100, count: 2 },
      ],
      placeholders: {
        event: 'weekend-2x',
        byEvent: [{ event: 'weekend-2x', expMultiplier: 1.25, gigasMultiplier: 1.25, dropMultiplier: 1.25 }],
        byPartySize: [
          { partySize: 2, partyExpPercent: 15, expMultiplier: 1.1 },
          { partySize: 3, partyExpPercent: 25, expMultiplier: 1.2 },
          { partySize: 4, partyExpPercent: 35, expMultiplier: 1.3 },
        ],
      },
    },
  }),
  makePreset({
    id: 'casual-fast',
    name: 'Casual Fast Progression',
    description: 'High-speed leveling (4× EXP, 3× Gigas, cheaper shop, softer enemies, higher starting Gigas).',
    tags: ['casual', 'fast', 'solo-friendly'],
    serverConfig: {
      welcomeLine1: 'Welcome to Fast-Track BOTS!',
      welcomeLine2: '4× EXP, 3× Gigas, 50% off Shop & relaxed enemies.',
      startingGigas: 10000,
      eventExpMultiplier: 4,
      eventGigasMultiplier: 3,
      eventDropMultiplier: 2.5,
      shopGigasPriceMultiplier: 0.5,
      shopSellPriceMultiplier: 1.5,
      enemyHpMultiplier: 0.75,
      enemyDamageMultiplier: 0.7,
      playerDamageMultiplier: 1.25,
      transformGaugeMultiplier: 1.5,
      sectorLevelGate: 'bypass',
      guildCreateMinLevel: 10,
      guildCreateGigasCost: 5000,
    },
    sectorRates: {
      dropPool: 'all-items',
      partyExpPercent: 20,
      defeatMultiplier: 0.25,
      timeoutMultiplier: 0.25,
      dropRules: [
        { source: 'normal', item: 'box', rate: 25 },
        { source: 'subboss', item: 'box', rate: 60 },
        { source: 'boss', item: 'box', rate: 100, count: 3 },
      ],
    },
  }),
  makePreset({
    id: 'hardcore-boss-rush',
    name: 'Hardcore Boss Rush',
    description: 'Deadly Sector enemies (1.75× HP, 1.5× damage), strict level gating, high Elite rewards, and rich boss loot.',
    tags: ['hardcore', 'challenge', 'endgame'],
    serverConfig: {
      welcomeLine1: 'Welcome to Hardcore Boss Rush!',
      welcomeLine2: 'High risk, high reward — bring a squad!',
      sectorLevelGate: 'enforce',
      enforceEquipLevelGate: true,
      enemyHpMultiplier: 1.75,
      enemyDamageMultiplier: 1.5,
      playerDamageMultiplier: 0.9,
      transformGaugeMultiplier: 1.25,
      luckDropChancePerPoint: 1,
      eventExpMultiplier: 1.5,
      eventGigasMultiplier: 1.5,
    },
    sectorRates: {
      dropPool: 'off-shop-drops',
      defeatMultiplier: 0,
      timeoutMultiplier: 0,
      sectorBossKillerGigasBonus: 500,
      dropRules: [
        { source: 'normal', item: 'box', rate: 10 },
        { source: 'subboss', item: 'box', rate: 50 },
        { source: 'boss', item: 'box', rate: 100, count: 3 },
      ],
      placeholders: {
        aliveMultiplier: 1.35,
        requiredLevelCoefficient: 5,
        byDifficulty: [
          { difficulty: 'elite', expMultiplier: 1.75, gigasMultiplier: 2, pointsMultiplier: 1.5 },
        ],
      },
    },
  }),
  makePreset({
    id: 'pvp-arena',
    name: 'PvP Arena Season',
    description: 'Boosted Battle & Base payouts, faster Base respawns, generous MVP bonuses, and balanced arena drops.',
    tags: ['pvp', 'base', 'competitive'],
    serverConfig: {
      welcomeLine1: 'Welcome to PvP Arena Season!',
      welcomeLine2: 'Boosted Battle & Base rewards + MVP bonuses!',
      pvpTimeLimitSeconds: 240,
      baseTimeLimitSeconds: 360,
      pvpExpBase: 250,
      pvpExpPerKill: 75,
      pvpGigasBase: 300,
      pvpGigasPerKill: 100,
      pvpPointsBase: 30,
      pvpPointsPerKill: 15,
      baseHpMultiplier: 1.25,
      baseRespawnDelayMultiplier: 0.65,
      guildPointsMultiplier: 2,
    },
    sectorRates: {
      pvpMvpGigasBonus: 500,
      pvpSecondaryGigasBonus: 200,
      battleDropsEnabled: true,
      battleDropIntervalSec: 12,
      battleDropMaxActive: 6,
      baseDropsEnabled: true,
      baseDropIntervalSec: 15,
      baseDropMaxActive: 6,
    },
  }),
]);

export function listServerProfilePresets() {
  return SERVER_PROFILE_PRESETS.map(({ id, name, description, tags, profile }) => ({
    id,
    name,
    description,
    tags,
    highlights: {
      eventExpMultiplier: profile.serverConfig.eventExpMultiplier,
      eventGigasMultiplier: profile.serverConfig.eventGigasMultiplier,
      eventDropMultiplier: profile.serverConfig.eventDropMultiplier,
      enemyHpMultiplier: profile.serverConfig.enemyHpMultiplier,
      enemyDamageMultiplier: profile.serverConfig.enemyDamageMultiplier,
      shopGigasPriceMultiplier: profile.serverConfig.shopGigasPriceMultiplier,
      dropPool: profile.sectorRates.dropPool,
      dropRulesCount: profile.sectorRates.dropRules.length,
    },
  }));
}

export async function exportServerProfile(files = {}, { name = 'Live Server Profile' } = {}) {
  const f = resolveFiles(files);
  const [serverConfig, sectorRates, profanityOverrides, shopOverrides, monsterOverrides, classOverrides, eventPageHtml, marketPageHtml, channels] =
    await Promise.all([
      readServerConfig(f.serverConfigFile),
      readSectorRates(f.ratesFile),
      readProfanityOverrides(f.profanityOverridesFile),
      readShopOverrides(f.shopOverridesFile),
      readMonsterOverrides(f.monsterOverridesFile),
      readClassOverrides(f.classOverridesFile),
      readEventPage(f.eventPageFile).catch(() => DEFAULT_EVENT_PAGE),
      readMarketPage(f.marketPageFile).catch(() => DEFAULT_MARKET_PAGE),
      f.accountAdmin?.listChannels ? f.accountAdmin.listChannels().catch(() => null) : Promise.resolve(null),
    ]);
  const exported = {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    name,
    serverConfig,
    sectorRates,
    profanityOverrides,
    shopOverrides,
    monsterOverrides,
    classOverrides,
    eventPageHtml,
    marketPageHtml,
  };
  if (Array.isArray(channels) && channels.length > 0) {
    exported.channels = channels.map(({ id, name: chName, minlevel, maxlevel, status }) => ({
      id, name: chName, minlevel, maxlevel, status,
    }));
  }
  if (f.moduleHost?.exportState) {
    exported.modules = f.moduleHost.exportState();
  } else if (f.modulesFile) {
    try {
      const rawMods = JSON.parse(await fs.readFile(f.modulesFile, 'utf8'));
      if (rawMods?.modules && typeof rawMods.modules === 'object') {
        exported.modules = rawMods.modules;
      }
    } catch { /* optional */ }
  }
  return exported;
}

export function validateServerProfile(input, { baseProfile = null, mode = 'replace' } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid server profile object');
  }
  if (input.schemaVersion !== undefined && input.schemaVersion !== PROFILE_SCHEMA_VERSION) {
    throw new RangeError(`Unsupported profile schemaVersion: ${input.schemaVersion} (expected ${PROFILE_SCHEMA_VERSION})`);
  }
  if (!['replace', 'merge'].includes(mode)) {
    throw new RangeError('Profile apply mode must be "replace" or "merge"');
  }
  const merge = mode === 'merge' && baseProfile;
  const rawServerConfig = input.serverConfig !== undefined
    ? (merge ? { ...baseProfile.serverConfig, ...input.serverConfig } : input.serverConfig)
    : (merge ? baseProfile.serverConfig : SERVER_CONFIG_DEFAULTS);
  const rawSectorRates = input.sectorRates !== undefined
    ? (merge ? { ...baseProfile.sectorRates, ...input.sectorRates } : input.sectorRates)
    : (merge ? baseProfile.sectorRates : SECTOR_RATE_DEFAULTS);
  const rawProfanity = input.profanityOverrides !== undefined
    ? (merge ? { ...baseProfile.profanityOverrides, ...input.profanityOverrides } : input.profanityOverrides)
    : (merge ? baseProfile.profanityOverrides : PROFANITY_OVERRIDES_DEFAULTS);
  const rawShop = input.shopOverrides !== undefined
    ? (merge
      ? {
        items: { ...(baseProfile.shopOverrides?.items ?? {}), ...(input.shopOverrides?.items ?? {}) },
        ...(input.shopOverrides?.bulkRules !== undefined
          ? { bulkRules: input.shopOverrides.bulkRules }
          : (baseProfile.shopOverrides?.bulkRules ? { bulkRules: baseProfile.shopOverrides.bulkRules } : {})),
      }
      : input.shopOverrides)
    : (merge ? baseProfile.shopOverrides : SHOP_OVERRIDES_DEFAULTS);
  const rawMonster = input.monsterOverrides !== undefined
    ? (merge
      ? {
        byMap: { ...(baseProfile.monsterOverrides?.byMap ?? {}), ...(input.monsterOverrides?.byMap ?? {}) },
        byEnemy: { ...(baseProfile.monsterOverrides?.byEnemy ?? {}), ...(input.monsterOverrides?.byEnemy ?? {}) },
      }
      : input.monsterOverrides)
    : (merge ? baseProfile.monsterOverrides : MONSTER_OVERRIDES_DEFAULTS);
  const rawClass = input.classOverrides !== undefined
    ? (merge ? { ...(baseProfile.classOverrides ?? {}), ...input.classOverrides } : input.classOverrides)
    : (merge ? (baseProfile.classOverrides ?? {}) : CLASS_OVERRIDES_DEFAULTS);

  const out = {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    name: typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 80) : (baseProfile?.name ?? 'Custom Profile'),
    serverConfig: validateServerConfig(rawServerConfig),
    sectorRates: validateSectorRates(rawSectorRates),
    profanityOverrides: validateProfanityOverrides(rawProfanity),
    shopOverrides: validateShopOverrides(rawShop),
    monsterOverrides: validateMonsterOverrides(rawMonster),
    classOverrides: validateClassOverrides(rawClass),
  };
  if (input.eventPageHtml !== undefined) {
    if (typeof input.eventPageHtml !== 'string') throw new RangeError('eventPageHtml must be a string');
    out.eventPageHtml = input.eventPageHtml;
  }
  if (input.marketPageHtml !== undefined) {
    if (typeof input.marketPageHtml !== 'string') throw new RangeError('marketPageHtml must be a string');
    out.marketPageHtml = input.marketPageHtml;
  }
  if (input.channels !== undefined) {
    out.channels = validateProfileChannels(input.channels);
  } else if (merge && Array.isArray(baseProfile.channels) && baseProfile.channels.length > 0) {
    out.channels = baseProfile.channels;
  }
  if (input.modules !== undefined) {
    if (!input.modules || typeof input.modules !== 'object' || Array.isArray(input.modules)) {
      throw new RangeError('modules must be an object');
    }
    out.modules = merge ? { ...(baseProfile?.modules ?? {}), ...input.modules } : input.modules;
  } else if (merge && baseProfile?.modules) {
    out.modules = baseProfile.modules;
  }
  return out;
}

function stableJson(value) {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableJson).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableJson(value[k])).join(',') + '}';
}

function deepDiffValue(pathPrefix, before, after, outChanges) {
  if (stableJson(before) === stableJson(after)) return;
  const bothPlainObjects = before && after && typeof before === 'object' && typeof after === 'object' &&
    !Array.isArray(before) && !Array.isArray(after);
  if (bothPlainObjects) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    for (const k of keys) {
      deepDiffValue(`${pathPrefix}.${k}`, before[k], after[k], outChanges);
    }
    return;
  }
  outChanges.push({ path: pathPrefix, before: before ?? null, after: after ?? null });
}

export function diffServerProfiles(beforeProfile = {}, afterProfile = {}) {
  const changes = [];
  const sections = {};
  const sectionKeys = [
    'serverConfig',
    'sectorRates',
    'profanityOverrides',
    'shopOverrides',
    'monsterOverrides',
    'classOverrides',
    'eventPageHtml',
    'marketPageHtml',
    'channels',
    'modules',
  ];
  for (const key of sectionKeys) {
    if (beforeProfile[key] === undefined && afterProfile[key] === undefined) continue;
    if (key === 'channels' && afterProfile.channels === undefined) continue;
    if ((key === 'eventPageHtml' || key === 'marketPageHtml') && afterProfile[key] === undefined) continue;
    const beforeCount = changes.length;
    deepDiffValue(key, beforeProfile[key], afterProfile[key], changes);
    const delta = changes.length - beforeCount;
    if (delta > 0) sections[key] = delta;
  }
  return {
    totalChanges: changes.length,
    sections,
    changes,
  };
}

async function readProfileHistoryEntries(files = {}) {
  const f = resolveFiles(files);
  try {
    const raw = await fs.readFile(f.profileHistoryFile, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.entries) ? parsed.entries : [];
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return [];
    throw error;
  }
}

export async function listProfileHistory(files = {}) {
  const entries = await readProfileHistoryEntries(files);
  return entries.map(({ id, savedAt, name, actor, reason, changeCount }) => ({
    id, savedAt, name, actor, reason, changeCount,
  }));
}

export async function appendProfileHistory(snapshot, { actor = 'admin', reason = 'Profile update', changeCount = 0 } = {}, files = {}) {
  const f = resolveFiles(files);
  const existing = await readProfileHistoryEntries(f);
  const entry = {
    id: randomUUID(),
    savedAt: new Date().toISOString(),
    name: typeof snapshot?.name === 'string' && snapshot.name.trim() ? snapshot.name.trim().slice(0, 80) : 'Previous Profile',
    actor: String(actor || 'admin').slice(0, 80),
    reason: String(reason || 'Profile update').slice(0, 160),
    changeCount: Number.isInteger(changeCount) ? changeCount : 0,
    profile: snapshot,
  };
  const next = [entry, ...existing].slice(0, PROFILE_HISTORY_LIMIT);
  await writeJsonAtomic(f.profileHistoryFile, { version: 1, entries: next });
  return next.map(({ id, savedAt, name, actor: a, reason: r, changeCount: c }) => ({
    id, savedAt, name, actor: a, reason: r, changeCount: c,
  }));
}

export async function restoreProfileHistory(snapshotId, files = {}) {
  const f = resolveFiles(files);
  if (typeof snapshotId !== 'string' || !snapshotId.trim()) {
    throw new RangeError('snapshotId is required');
  }
  const entries = await readProfileHistoryEntries(f);
  const target = entries.find((e) => e.id === snapshotId.trim());
  if (!target || !target.profile) {
    throw new RangeError(`History snapshot not found: ${snapshotId}`);
  }
  const result = await applyServerProfile(target.profile, f, {
    mode: 'replace',
    recordRollback: true,
    actor: 'admin',
    reason: `Restored snapshot ${target.id.slice(0, 8)}`,
  });
  return { restoredId: target.id, ...result };
}

async function syncProfileChannels(targetChannels, accountAdmin) {
  if (!accountAdmin?.listChannels || !accountAdmin?.saveChannel || !accountAdmin?.deleteChannel) return;
  const existing = await accountAdmin.listChannels();
  const existingById = new Map(existing.map((c) => [c.id, c]));
  const keptIds = new Set();
  for (const ch of targetChannels) {
    const payload = {
      ...(ch.id && existingById.has(ch.id) ? { id: ch.id } : {}),
      name: ch.name,
      minlevel: ch.minlevel,
      maxlevel: ch.maxlevel,
      status: ch.status,
    };
    const saved = await accountAdmin.saveChannel(payload);
    if (saved?.id) keptIds.add(saved.id);
  }
  for (const ch of existing) {
    if (!keptIds.has(ch.id)) {
      await accountAdmin.deleteChannel(ch.id);
    }
  }
}

async function writeJsonAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

export async function hasRollbackSnapshot(files = {}) {
  const f = resolveFiles(files);
  try {
    const raw = await fs.readFile(f.profileRollbackFile, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      available: true,
      savedAt: parsed.exportedAt ?? null,
      name: parsed.name ?? 'Previous Profile',
    };
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) {
      return { available: false, savedAt: null, name: null };
    }
    throw error;
  }
}

export async function applyServerProfile(input, files = {}, { mode = 'replace', recordRollback = true, actor = 'admin', reason = 'Profile update' } = {}) {
  const f = resolveFiles(files);
  const current = await exportServerProfile(f, { name: 'Rollback Snapshot' });
  const validated = validateServerProfile(input, { baseProfile: current, mode });
  const diff = diffServerProfiles(current, validated);

  let history;
  if (recordRollback) {
    await writeJsonAtomic(f.profileRollbackFile, current);
    history = await appendProfileHistory(current, { actor, reason, changeCount: diff.totalChanges }, f);
  } else {
    history = await listProfileHistory(f);
  }
  await Promise.all([
    saveServerConfig(validated.serverConfig, f.serverConfigFile),
    saveSectorRates(validated.sectorRates, f.ratesFile),
    saveProfanityOverrides(validated.profanityOverrides, f.profanityOverridesFile),
    saveShopOverrides(validated.shopOverrides, f.shopOverridesFile),
    saveMonsterOverrides(validated.monsterOverrides, f.monsterOverridesFile),
    saveClassOverrides(validated.classOverrides, f.classOverridesFile),
  ]);
  if (validated.eventPageHtml !== undefined) {
    await saveEventPage(validated.eventPageHtml, f.eventPageFile);
  }
  if (validated.marketPageHtml !== undefined) {
    await saveMarketPage(validated.marketPageHtml, f.marketPageFile);
  }
  if (validated.channels !== undefined && f.accountAdmin) {
    await syncProfileChannels(validated.channels, f.accountAdmin);
  }
  if (validated.modules !== undefined && f.moduleHost?.importState) {
    await f.moduleHost.importState(validated.modules);
  }

  const saved = await exportServerProfile(f, { name: validated.name });
  const rollback = await hasRollbackSnapshot(f);
  return { profile: saved, rollback, diff, history };
}

export async function rollbackServerProfile(files = {}) {
  const f = resolveFiles(files);
  let snapshot;
  try {
    snapshot = JSON.parse(await fs.readFile(f.profileRollbackFile, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new RangeError('No rollback snapshot is available');
    }
    throw error;
  }
  const result = await applyServerProfile(snapshot, f, { mode: 'replace', recordRollback: false });
  await fs.rm(f.profileRollbackFile, { force: true });
  return { profile: result.profile, rollback: { available: false, savedAt: null, name: null } };
}

const SAMPLE_MAPS = Object.freeze([
  { wireId: 0, typicalKills: 38, elapsedSeconds: 180 },
  { wireId: 3, typicalKills: 50, elapsedSeconds: 260 },
  { wireId: 11, typicalKills: 48, elapsedSeconds: 300 },
  { wireId: 18, typicalKills: 75, elapsedSeconds: 390 },
  { wireId: 30, typicalKills: 82, elapsedSeconds: 420 },
]);

function cumulativeExpBetween(fromLevel, toLevel, serverConfig) {
  let total = 0;
  for (let lv = Math.max(1, fromLevel); lv < toLevel; lv++) {
    total += Math.max(1, Math.round(serverConfig.levelExpConstant + serverConfig.levelExpSquaredCoefficient * lv * lv));
  }
  return total;
}

export function simulateProfileBalance(profileInput = {}) {
  const profile = validateServerProfile(profileInput, { mode: 'replace' });
  const { serverConfig, sectorRates, shopOverrides, monsterOverrides } = profile;

  const sectorProjections = SAMPLE_MAPS.map(({ wireId, typicalKills, elapsedSeconds }) => {
    const meta = SECTOR_MAP_METADATA.get(wireId) ?? { wireId, name: `Map ${wireId}`, requiredLevel: 1, difficulty: 'normal' };
    const solo = evaluateSectorRewards(sectorRates, serverConfig, {
      map: wireId, outcome: 'clear', kills: typicalKills, partySize: 1, alive: true,
      characterLevel: meta.requiredLevel, elapsedSeconds, equippedLuck: 0,
    });
    const party4 = evaluateSectorRewards(sectorRates, serverConfig, {
      map: wireId, outcome: 'clear', kills: typicalKills, partySize: 4, alive: true,
      characterLevel: meta.requiredLevel, elapsedSeconds, equippedLuck: 0,
    });
    const enemyScaling = resolveEnemyOverrideMultipliers(monsterOverrides, serverConfig, wireId, null);
    return {
      map: wireId,
      name: meta.name,
      requiredLevel: meta.requiredLevel,
      difficulty: meta.difficulty,
      typicalKills,
      enemyHpMultiplier: Number(enemyScaling.hpMultiplier.toFixed(3)),
      enemyDamageMultiplier: Number(enemyScaling.damageMultiplier.toFixed(3)),
      solo,
      party4,
    };
  });

  const trainingExp = sectorProjections[0].solo.totalExp;
  const rebootExp = sectorProjections[2].solo.totalExp;
  const trainingGigas = sectorProjections[0].solo.gigas;

  const milestoneSet = new Set([10, 25, 50, 80, 100, serverConfig.levelCap]);
  const milestones = [...milestoneSet]
    .filter((lv) => lv > serverConfig.startingLevel && lv <= serverConfig.levelCap)
    .sort((a, b) => a - b);

  const levelingCurve = milestones.map((targetLevel) => {
    const requiredExp = cumulativeExpBetween(serverConfig.startingLevel, targetLevel, serverConfig);
    return {
      targetLevel,
      requiredExp,
      trainingCampClears: trainingExp > 0 ? Math.ceil(requiredExp / trainingExp) : null,
      rebootClears: rebootExp > 0 ? Math.ceil(requiredExp / rebootExp) : null,
    };
  });

  const sampleIds = [1110100, 1110400, 1120100].filter((id) => BASE_SHOP_ITEMS.has(id));
  if (sampleIds.length === 0) {
    for (const item of BASE_SHOP_ITEMS.values()) {
      if (item.buyGigas > 0 && sampleIds.length < 3) sampleIds.push(item.id);
    }
  }
  const shopAffordability = sampleIds.map((id) => {
    const base = BASE_SHOP_ITEMS.get(id);
    const eff = applyShopOverridesToItem(base, shopOverrides, serverConfig);
    return {
      id: eff.id,
      name: eff.name,
      level: eff.level,
      buyGigas: eff.buyGigas,
      buyCoins: eff.buyCoins,
      buyable: eff.buyableOverride !== false,
      trainingCampClears: (eff.buyGigas > 0 && trainingGigas > 0) ? Math.ceil(eff.buyGigas / trainingGigas) : (eff.buyGigas === 0 ? 0 : null),
    };
  });

  const warnings = [];
  if (serverConfig.eventExpMultiplier === 0 || sectorRates.expMultiplier === 0) {
    warnings.push('EXP multiplier is 0 — players cannot level up from Sector clears.');
  }
  if ((serverConfig.eventGigasMultiplier === 0 || sectorRates.gigasMultiplier === 0) && serverConfig.shopGigasPriceMultiplier > 0) {
    warnings.push('Gigas multiplier is 0 while the Gigas shop is not free.');
  }
  if (serverConfig.shopGigasPriceMultiplier === 0) {
    warnings.push('Shop Gigas price multiplier is 0 — all non-overridden Gigas shop items are free.');
  }
  if (serverConfig.enemyHpMultiplier >= 5) {
    warnings.push(`Global enemy HP multiplier is very high (${serverConfig.enemyHpMultiplier}×).`);
  }
  if (serverConfig.enemyDamageMultiplier >= 4) {
    warnings.push(`Global enemy damage multiplier is very high (${serverConfig.enemyDamageMultiplier}×).`);
  }
  if (sectorRates.dropRules.length === 0 && (sectorRates.placeholders?.dropPoolFilters?.length ?? 0) > 0) {
    warnings.push('Weighted dropPoolFilters are defined, but dropRules is empty so no equipment box rolls will trigger.');
  }

  return {
    schemaVersion: PROFILE_SCHEMA_VERSION,
    name: profile.name,
    levelingCurve,
    sectorProjections,
    shopAffordability,
    warnings,
  };
}

export function getAdminConfigSchema() {
  const scProps = {};
  for (const [key, val] of Object.entries(SERVER_CONFIG_DEFAULTS)) {
    const prop = {
      type: typeof val === 'boolean' ? 'boolean' : typeof val === 'number' ? 'number' : 'string',
      default: val,
    };
    if (Object.hasOwn(SERVER_CONFIG_SCHEMA_META.stringFields, key)) {
      prop.maxLength = SERVER_CONFIG_SCHEMA_META.stringFields[key];
    } else if (Object.hasOwn(SERVER_CONFIG_SCHEMA_META.enumFields, key)) {
      prop.enum = [...SERVER_CONFIG_SCHEMA_META.enumFields[key]];
    } else if (Object.hasOwn(SERVER_CONFIG_SCHEMA_META.intFields, key)) {
      const [min, max] = SERVER_CONFIG_SCHEMA_META.intFields[key];
      prop.type = 'integer';
      prop.minimum = min;
      prop.maximum = max;
    } else if (Object.hasOwn(SERVER_CONFIG_SCHEMA_META.floatFields, key)) {
      const [min, max] = SERVER_CONFIG_SCHEMA_META.floatFields[key];
      prop.type = 'number';
      prop.minimum = min;
      prop.maximum = max;
    }
    scProps[key] = prop;
  }

  const buildWeightSchema = (meta) => ({
    type: 'object',
    default: { ...meta.default },
    properties: Object.fromEntries(
      meta.types.map((t) => [String(t), { type: 'integer', minimum: meta.minimum, maximum: meta.maximum, default: meta.default[t] }]),
    ),
    additionalProperties: false,
  });

  const srProps = {
    dropPool: { type: 'string', enum: [...SECTOR_RATES_SCHEMA_META.dropPool.enum], default: SECTOR_RATES_SCHEMA_META.dropPool.default },
    botStractAmount: { ...SECTOR_RATES_SCHEMA_META.botStractAmount },
    expBase: { ...SECTOR_RATES_SCHEMA_META.expBase },
    expPerKill: { ...SECTOR_RATES_SCHEMA_META.expPerKill },
    expMultiplier: { ...SECTOR_RATES_SCHEMA_META.expMultiplier },
    gigasBase: { ...SECTOR_RATES_SCHEMA_META.gigasBase },
    gigasPerKill: { ...SECTOR_RATES_SCHEMA_META.gigasPerKill },
    gigasMultiplier: { ...SECTOR_RATES_SCHEMA_META.gigasMultiplier },
    pointsBase: { ...SECTOR_RATES_SCHEMA_META.pointsBase },
    pointsPerKill: { ...SECTOR_RATES_SCHEMA_META.pointsPerKill },
    pointsBoost: { ...SECTOR_RATES_SCHEMA_META.pointsBoost },
    partyExpPercent: { ...SECTOR_RATES_SCHEMA_META.partyExpPercent },
    coinExpPercent: { ...SECTOR_RATES_SCHEMA_META.coinExpPercent },
    defeatMultiplier: { ...SECTOR_RATES_SCHEMA_META.defeatMultiplier },
    timeoutMultiplier: { ...SECTOR_RATES_SCHEMA_META.timeoutMultiplier },
    dropChanceMultiplier: { ...SECTOR_RATES_SCHEMA_META.dropChanceMultiplier },
    pvpMvpGigasBonus: { ...SECTOR_RATES_SCHEMA_META.pvpMvpGigasBonus },
    pvpSecondaryGigasBonus: { ...SECTOR_RATES_SCHEMA_META.pvpSecondaryGigasBonus },
    sectorBossKillerGigasBonus: { ...SECTOR_RATES_SCHEMA_META.sectorBossKillerGigasBonus },
    battleDropsEnabled: { ...SECTOR_RATES_SCHEMA_META.battleDropsEnabled },
    battleDropIntervalSec: { ...SECTOR_RATES_SCHEMA_META.battleDropIntervalSec },
    battleDropMaxActive: { ...SECTOR_RATES_SCHEMA_META.battleDropMaxActive },
    battleDropWeights: buildWeightSchema(SECTOR_RATES_SCHEMA_META.battleDropWeights),
    baseDropsEnabled: { ...SECTOR_RATES_SCHEMA_META.baseDropsEnabled },
    baseDropIntervalSec: { ...SECTOR_RATES_SCHEMA_META.baseDropIntervalSec },
    baseDropMaxActive: { ...SECTOR_RATES_SCHEMA_META.baseDropMaxActive },
    baseDropWeights: buildWeightSchema(SECTOR_RATES_SCHEMA_META.baseDropWeights),
    dropRules: {
      type: 'array',
      maxItems: 1000,
      items: {
        type: 'object',
        required: ['source', 'item', 'rate'],
        properties: {
          source: { type: 'string', description: 'Source key or enemy-<defId>.' },
          item: { type: 'string', enum: [...SECTOR_RATES_SCHEMA_META.validItems] },
          rate: { type: 'number', minimum: 0, maximum: 100 },
          count: { type: 'integer', minimum: 1, maximum: 100 },
          boxType: { type: 'integer', enum: [...SECTOR_RATES_SCHEMA_META.validBoxTypes] },
        },
      },
    },
    mapRewards: {
      type: 'array',
      maxItems: SECTOR_RATES_SCHEMA_META.sectorMapCount,
      items: {
        type: 'object',
        required: ['map'],
        properties: {
          map: { type: 'integer', minimum: 0, maximum: 30 },
          expBase: { type: 'integer', minimum: 0, maximum: 65535 },
          expPerKill: { type: 'integer', minimum: 0, maximum: 65535 },
          gigasBase: { type: 'integer', minimum: 0, maximum: 65535 },
          gigasPerKill: { type: 'integer', minimum: 0, maximum: 65535 },
          pointsBase: { type: 'integer', minimum: 0, maximum: 65535 },
          pointsPerKill: { type: 'integer', minimum: 0, maximum: 65535 },
        },
      },
    },
    placeholders: {
      type: 'object',
      description: 'Active reward modifiers and weighted dropPoolFilters.',
      properties: Object.fromEntries([
        ...placeholderSchema.fields.flatMap((g) => g.fields.map(([k, label, t]) => [k, { description: label, ...placeholderSchema.types[t] }])),
        ...placeholderSchema.tables.map((t) => [t.key, { type: 'array', description: t.label, maxItems: 100 }]),
      ]),
    },
  };

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'BOTS Server Unified Tuning Profile',
    schemaVersion: PROFILE_SCHEMA_VERSION,
    description: 'Machine-readable schema for live server tuning, presets, weighted drops, shop overrides, per-map/enemy difficulty overrides, channels, and AI proposal staging.',
    auth: {
      header: 'X-Bots-Admin-Token',
      note: 'Loopback requests allow browser same-origin calls; headless AI/MCP clients should pass X-Bots-Admin-Token (Origin header optional when token is valid).',
    },
    catalogs: {
      sectorMapCount: VALID_SECTOR_MAP_IDS.size,
      enemyDefinitionCount: VALID_ENEMY_DEF_IDS.size,
      shopItemCount: VALID_SHOP_ITEM_IDS.size,
      dropSourceCount: SECTOR_RATES_SCHEMA_META.validSourcesCount,
      presetIds: SERVER_PROFILE_PRESETS.map((p) => p.id),
    },
    endpoints: {
      getSchema: 'GET /api/admin/schema',
      getProfile: 'GET /api/admin/profile',
      applyProfile: 'PUT /api/admin/profile ({ profile, mode?: "replace"|"merge" })',
      diffProfile: 'POST /api/admin/profile/diff ({ profile, mode?: "replace"|"merge" })',
      profileHistory: 'GET /api/admin/profile/history',
      restoreProfileHistory: 'POST /api/admin/profile/history/restore ({ snapshotId })',
      applyPreset: 'POST /api/admin/profile/preset ({ presetId })',
      rollbackProfile: 'POST /api/admin/profile/rollback',
      simulateBalance: 'POST /api/admin/profile/simulate ({ profile? })',
      simulateEconomy: 'POST /api/admin/profile/simulate-economy ({ profile?, options? })',
      simulateCombat: 'POST /api/admin/profile/simulate-combat ({ profile?, options? })',
      telemetry: 'GET /api/admin/telemetry',
      telemetryReset: 'POST /api/admin/telemetry/reset',
      proposals: 'GET|POST /api/admin/proposals ({ title, rationale?, author?, mode?, profile })',
      approveProposal: 'POST /api/admin/proposals/approve ({ id })',
      rejectProposal: 'POST /api/admin/proposals/reject ({ id, note? })',
      serverConfig: 'GET|PUT /api/server-config',
      sectorRates: 'GET|PUT /api/sector-rates',
      shopOverrides: 'GET|PUT /api/admin/shop-overrides',
      monsterOverrides: 'GET|PUT /api/admin/monster-overrides',
      classOverrides: 'GET|PUT /api/admin/class-overrides',
      events: 'GET|POST|PUT|DELETE /api/admin/events',
      eventsTick: 'POST /api/admin/events/tick',
      broadcastGift: 'POST /api/admin/broadcast-gift',
      broadcastMemo: 'POST /api/admin/broadcast-memo',
      profanity: 'GET|PUT /api/admin/profanity',
      profanityTest: 'POST /api/admin/profanity/test',
      broadcastNotice: 'POST /api/admin/notice ({ message })',
      channels: 'GET|POST|PUT|DELETE /api/admin/channels',
      accounts: 'GET|DELETE /api/admin/accounts',
      accountMute: 'PUT /api/admin/accounts/mute ({ username, muted, durationMinutes? })',
      accountInventory: 'GET|PUT /api/admin/accounts/inventory',
      guilds: 'GET|PUT|DELETE /api/admin/guilds',
      liveStatus: 'GET /api/admin/live',
      liveKick: 'POST /api/admin/live/kick ({ username, reason? })',
      liveCloseRoom: 'POST /api/admin/live/close-room ({ roomNumber, reason? })',
      backups: 'GET|POST /api/admin/backups',
      backupDownload: 'GET /api/admin/backups/:filename',
      eventPage: 'GET|PUT /api/event-page',
      marketPage: 'GET|PUT /api/market-page',
    },
    type: 'object',
    properties: {
      schemaVersion: { const: PROFILE_SCHEMA_VERSION },
      name: { type: 'string', maxLength: 80 },
      serverConfig: {
        type: 'object',
        properties: scProps,
        'x-crossFieldConstraints': [...SERVER_CONFIG_SCHEMA_META.crossFieldConstraints],
      },
      sectorRates: {
        type: 'object',
        description: 'Sector drop rules, reward formulas, Battle/Base arena drop weights, and active placeholders.',
        properties: srProps,
      },
      profanityOverrides: {
        type: 'object',
        properties: {
          added: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 64 } },
          removed: { type: 'array', items: { type: 'string', minLength: 1, maxLength: 64 } },
        },
      },
      shopOverrides: {
        type: 'object',
        properties: {
          items: {
            type: 'object',
            description: 'Keyed by numeric item ID string.',
            additionalProperties: {
              type: 'object',
              properties: {
                buyGigas: { type: 'integer', minimum: 0, maximum: 0x7fffffff },
                buyCoins: { type: 'integer', minimum: 0, maximum: 99_999_999 },
                sellGigas: { type: 'integer', minimum: 0, maximum: 0x7fffffff },
                level: { type: 'integer', minimum: 0, maximum: 125 },
                buyable: { type: 'boolean' },
              },
            },
          },
        },
      },
      monsterOverrides: {
        type: 'object',
        properties: {
          byMap: {
            type: 'object',
            description: 'Keyed by Sector map wireId string (0..30).',
            additionalProperties: {
              type: 'object',
              properties: {
                hpMultiplier: { type: 'number', minimum: 0.1, maximum: 16 },
                damageMultiplier: { type: 'number', minimum: 0, maximum: 16 },
              },
            },
          },
          byEnemy: {
            type: 'object',
            description: 'Keyed by enemy definition ID string.',
            additionalProperties: {
              type: 'object',
              properties: {
                hpMultiplier: { type: 'number', minimum: 0.1, maximum: 16 },
                damageMultiplier: { type: 'number', minimum: 0, maximum: 16 },
                maxHp: { type: 'integer', minimum: 1, maximum: 1_000_000 },
              },
            },
          },
        },
      },
      eventPageHtml: { type: 'string' },
      marketPageHtml: { type: 'string' },
      channels: {
        type: 'array',
        minItems: 1,
        maxItems: 12,
        items: {
          type: 'object',
          required: ['name', 'minlevel', 'maxlevel', 'status'],
          properties: {
            id: { type: 'integer', minimum: 1, maximum: 255 },
            name: { type: 'string', minLength: 1, maxLength: 22 },
            minlevel: { type: 'integer', minimum: 1, maximum: 255 },
            maxlevel: { type: 'integer', minimum: 1, maximum: 255 },
            status: { type: 'integer', enum: [0, 1] },
          },
        },
      },
    },
  };
}
