import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const SERVER_CONFIG_DEFAULTS = Object.freeze({
  // Server identity & Lobby MOTD
  welcomeLine1: 'Welcome to BOTS Acclaim!',
  welcomeLine2: '',
  welcomeLine3: '',

  // Access & Registration policy
  maintenanceMode: false,
  maintenanceMessage: 'Server is under maintenance. Only Game Masters may log in.',
  registrationEnabled: true,
  profanityFilterEnabled: true,
  lobbyMarketButtonEnabled: true,
  lobbyEventsButtonEnabled: true,
  tradeEnabled: true,
  giftsEnabled: true,
  memosEnabled: true,
  guildsEnabled: true,
  pvpModeEnabled: true,
  baseModeEnabled: true,
  maxRoomsPerChannel: 200,
  maxPlayersPerRoom: 8,
  defaultStartingCoins: 0,
  allowCustomRegistrationCoins: false,

  // New Character creation defaults
  startingLevel: 1,
  startingGigas: 500,
  startingBotStract: 0,
  startingHp: 1000,
  startingAttMin: 30,
  startingAttMax: 35,
  startingAttMinTrans: 90,
  startingAttMaxTrans: 105,
  startingStashTabs: 1,

  // Leveling curve, stat gains & level gating
  levelCap: 125,
  levelExpConstant: 100,
  levelExpSquaredCoefficient: 20,
  levelUpHpGain: 50,
  levelUpAttMinGain: 3,
  levelUpAttMaxGain: 4,
  levelUpAttMinTransGain: 5,
  levelUpAttMaxTransGain: 6,
  sectorLevelGate: 'bypass',
  enforceEquipLevelGate: true,

  // Economy, Shop, Stash & Guilds
  shopGigasPriceMultiplier: 1,
  shopCoinPriceMultiplier: 1,
  shopSellPriceMultiplier: 1,
  stashMaxTabs: 5,
  stashExpandCoinPrice: -1,
  itemDurationDecayEnabled: true,
  guildCreateMinLevel: 30,
  guildCreateGigasCost: 30000,
  guildExpandBaseCost: 50000,
  guildStartMaxMembers: 10,
  guildMaxMembersCap: 100,
  guildPointsMultiplier: 1,

  // Match timers & PvP/Base reward formulas
  sectorTimeLimitSeconds: -1,
  pvpTimeLimitSeconds: 300,
  baseTimeLimitSeconds: 450,
  pvpExpBase: 100,
  pvpExpPerKill: 25,
  pvpGigasBase: 100,
  pvpGigasPerKill: 25,
  pvpPointsBase: 10,
  pvpPointsPerKill: 5,

  // Global Event multipliers, Drops & 60 Hz Combat tuning
  eventExpMultiplier: 1,
  eventGigasMultiplier: 1,
  eventDropMultiplier: 1,
  sectorDropLevelWindow: 10,
  luckDropChancePerPoint: 0,
  enemyHpMultiplier: 1,
  enemyDamageMultiplier: 1.15,
  playerDamageMultiplier: 1.25,
  pvpPlayerDamageMultiplier: 1.15,
  playerMoveSpeedMultiplier: 1,
  transformGaugeMultiplier: 1,
  transformDrainMultiplier: 1,
  mercenaryHpMultiplier: 1,
  mercenaryDamageMultiplier: 1,
  hpPackHealMultiplier: 1,
  reviveProtectionMultiplier: 1,
  baseHpMultiplier: 1,
  baseRespawnDelayMultiplier: 1,
});

export const serverConfigFile = process.env.BOTS_SERVER_CONFIG_FILE ||
  fileURLToPath(new URL('../../runtime/state/server-config.properties', import.meta.url));

export const serverNoticeFile = process.env.BOTS_SERVER_NOTICE_FILE ||
  fileURLToPath(new URL('../../runtime/state/server-notice.txt', import.meta.url));

const STRING_FIELDS = Object.freeze({
  welcomeLine1: 120,
  welcomeLine2: 120,
  welcomeLine3: 120,
  maintenanceMessage: 160,
});

const BOOLEAN_FIELDS = new Set([
  'maintenanceMode',
  'registrationEnabled',
  'profanityFilterEnabled',
  'lobbyMarketButtonEnabled',
  'lobbyEventsButtonEnabled',
  'tradeEnabled',
  'giftsEnabled',
  'memosEnabled',
  'guildsEnabled',
  'pvpModeEnabled',
  'baseModeEnabled',
  'allowCustomRegistrationCoins',
  'enforceEquipLevelGate',
  'itemDurationDecayEnabled',
]);

const ENUM_FIELDS = Object.freeze({
  sectorLevelGate: ['inherit', 'enforce', 'bypass'],
});

const INT_FIELDS = Object.freeze({
  defaultStartingCoins: [0, 99_999_999],
  maxRoomsPerChannel: [1, 200],
  maxPlayersPerRoom: [1, 8],
  startingLevel: [1, 125],
  startingGigas: [0, 0x7fffffff],
  startingBotStract: [0, 0x7fffffff],
  startingHp: [1, 32000],
  startingAttMin: [1, 32000],
  startingAttMax: [1, 32000],
  startingAttMinTrans: [1, 32000],
  startingAttMaxTrans: [1, 32000],
  startingStashTabs: [1, 5],
  levelCap: [1, 125],
  levelExpConstant: [1, 1_000_000],
  levelExpSquaredCoefficient: [0, 100_000],
  levelUpHpGain: [0, 5000],
  levelUpAttMinGain: [0, 1000],
  levelUpAttMaxGain: [0, 1000],
  levelUpAttMinTransGain: [0, 1000],
  levelUpAttMaxTransGain: [0, 1000],
  stashMaxTabs: [1, 5],
  stashExpandCoinPrice: [-1, 9_999_999],
  guildCreateMinLevel: [1, 125],
  guildCreateGigasCost: [0, 0x7fffffff],
  guildExpandBaseCost: [0, 0x7fffffff],
  guildStartMaxMembers: [5, 100],
  guildMaxMembersCap: [10, 100],
  sectorTimeLimitSeconds: [-1, 3600],
  pvpTimeLimitSeconds: [0, 3600],
  baseTimeLimitSeconds: [0, 3600],
  pvpExpBase: [0, 65535],
  pvpExpPerKill: [0, 65535],
  pvpGigasBase: [0, 65535],
  pvpGigasPerKill: [0, 65535],
  pvpPointsBase: [0, 65535],
  pvpPointsPerKill: [0, 65535],
  sectorDropLevelWindow: [0, 125],
});

const FLOAT_FIELDS = Object.freeze({
  shopGigasPriceMultiplier: [0, 16],
  shopCoinPriceMultiplier: [0, 16],
  shopSellPriceMultiplier: [0, 16],
  guildPointsMultiplier: [0, 16],
  eventExpMultiplier: [0, 16],
  eventGigasMultiplier: [0, 16],
  eventDropMultiplier: [0, 16],
  luckDropChancePerPoint: [0, 5],
  enemyHpMultiplier: [0.1, 16],
  enemyDamageMultiplier: [0, 16],
  playerDamageMultiplier: [0.1, 16],
  pvpPlayerDamageMultiplier: [0.1, 16],
  playerMoveSpeedMultiplier: [0.25, 4],
  transformGaugeMultiplier: [0, 16],
  transformDrainMultiplier: [0, 16],
  mercenaryHpMultiplier: [0.1, 16],
  mercenaryDamageMultiplier: [0, 16],
  hpPackHealMultiplier: [0, 16],
  reviveProtectionMultiplier: [0, 16],
  baseHpMultiplier: [0.1, 16],
  baseRespawnDelayMultiplier: [0.1, 16],
});

const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;
const ALL_FIELDS = Object.keys(SERVER_CONFIG_DEFAULTS);

export const SERVER_CONFIG_SCHEMA_META = Object.freeze({
  stringFields: STRING_FIELDS,
  booleanFields: Object.freeze([...BOOLEAN_FIELDS]),
  enumFields: ENUM_FIELDS,
  intFields: INT_FIELDS,
  floatFields: FLOAT_FIELDS,
  crossFieldConstraints: Object.freeze([
    'startingAttMin <= startingAttMax',
    'startingAttMinTrans <= startingAttMaxTrans',
    'startingLevel <= levelCap',
    'startingStashTabs <= stashMaxTabs',
    'guildStartMaxMembers <= guildMaxMembersCap',
  ]),
});

function escapePropertyValue(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/\r/g, '').replace(/\n/g, ' ');
}

function unescapePropertyValue(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '\\' && i + 1 < str.length) {
      const next = str[++i];
      if (next === 'n') out += ' ';
      else if (next === 't') out += ' ';
      else out += next;
    } else {
      out += str[i];
    }
  }
  return out;
}

export function validateServerConfig(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new RangeError('Invalid server configuration object');
  }
  const out = {};
  for (const key of ALL_FIELDS) {
    const raw = Object.hasOwn(input, key) ? input[key] : SERVER_CONFIG_DEFAULTS[key];
    if (Object.hasOwn(STRING_FIELDS, key)) {
      if (typeof raw !== 'string') throw new RangeError(`${key} must be a string`);
      const trimmed = raw.trim();
      if (trimmed.length > STRING_FIELDS[key] || CONTROL_CHAR_RE.test(trimmed)) {
        throw new RangeError(`${key} must be at most ${STRING_FIELDS[key]} printable characters`);
      }
      out[key] = trimmed;
    } else if (BOOLEAN_FIELDS.has(key)) {
      if (typeof raw !== 'boolean') throw new RangeError(`${key} must be a boolean`);
      out[key] = raw;
    } else if (Object.hasOwn(ENUM_FIELDS, key)) {
      if (typeof raw !== 'string' || !ENUM_FIELDS[key].includes(raw)) {
        throw new RangeError(`${key} must be one of: ${ENUM_FIELDS[key].join(', ')}`);
      }
      out[key] = raw;
    } else if (Object.hasOwn(INT_FIELDS, key)) {
      const [min, max] = INT_FIELDS[key];
      if (!Number.isInteger(raw) || raw < min || raw > max) {
        throw new RangeError(`${key} must be an integer between ${min} and ${max}`);
      }
      out[key] = raw;
    } else if (Object.hasOwn(FLOAT_FIELDS, key)) {
      const [min, max] = FLOAT_FIELDS[key];
      if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < min || raw > max) {
        throw new RangeError(`${key} must be a number between ${min} and ${max}`);
      }
      out[key] = raw;
    }
  }
  if (out.startingAttMin > out.startingAttMax) {
    throw new RangeError('Starting min attack cannot exceed starting max attack');
  }
  if (out.startingAttMinTrans > out.startingAttMaxTrans) {
    throw new RangeError('Starting transform min attack cannot exceed transform max attack');
  }
  if (out.startingLevel > out.levelCap) {
    throw new RangeError('Starting level cannot exceed level cap');
  }
  if (out.startingStashTabs > out.stashMaxTabs) {
    throw new RangeError('Starting stash tabs cannot exceed max stash tabs');
  }
  if (out.guildStartMaxMembers > out.guildMaxMembersCap) {
    throw new RangeError('Guild starting max members cannot exceed guild max members cap');
  }
  return out;
}

function parseProperties(raw) {
  const properties = {};
  for (const line of String(raw).split(/\r?\n/)) {
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;
    const sep = line.indexOf('=');
    if (sep < 1) continue;
    properties[line.slice(0, sep).trim()] = line.slice(sep + 1);
  }
  const parsed = {};
  for (const key of ALL_FIELDS) {
    if (!Object.hasOwn(properties, key)) continue;
    const val = properties[key];
    if (Object.hasOwn(STRING_FIELDS, key)) {
      parsed[key] = unescapePropertyValue(val);
    } else if (BOOLEAN_FIELDS.has(key)) {
      const lower = val.trim().toLowerCase();
      parsed[key] = lower === 'true' ? true : lower === 'false' ? false : undefined;
    } else if (Object.hasOwn(ENUM_FIELDS, key)) {
      parsed[key] = val.trim();
    } else {
      parsed[key] = val.trim() === '' ? NaN : Number(val.trim());
    }
  }
  return parsed;
}

export async function readServerConfig(file = serverConfigFile) {
  try {
    const raw = await fs.readFile(file, 'utf8');
    return validateServerConfig(parseProperties(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof RangeError) {
      return { ...SERVER_CONFIG_DEFAULTS };
    }
    throw error;
  }
}

export function readServerConfigSync(file = serverConfigFile) {
  try {
    const raw = readFileSync(file, 'utf8');
    return validateServerConfig(parseProperties(raw));
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof RangeError) {
      return { ...SERVER_CONFIG_DEFAULTS };
    }
    throw error;
  }
}

export async function saveServerConfig(input, file = serverConfigFile) {
  const config = validateServerConfig(input);
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    const lines = ALL_FIELDS.map((key) => {
      const val = config[key];
      return `${key}=${typeof val === 'string' ? escapePropertyValue(val) : val}`;
    });
    await fs.writeFile(temp, lines.join('\n') + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
  return config;
}

export async function writeServerNotice(message, file = serverNoticeFile) {
  if (typeof message !== 'string') throw new RangeError('Notice message must be a string');
  const cleaned = message.trim();
  if (!cleaned || [...cleaned].length > 4000 || CONTROL_CHAR_RE.test(cleaned)) {
    throw new RangeError('공지는 1~4000자의 일반 문자로 입력해 주세요.');
  }
  await fs.mkdir(path.dirname(file), { recursive: true });
  const stamp = Date.now();
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, `${stamp}\t${cleaned}\n`, { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
  return { timestamp: stamp, message: cleaned };
}
