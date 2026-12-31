import { execFile } from 'node:child_process';
import { createHash, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { BASE_SHOP_ITEMS, VALID_SHOP_ITEM_IDS } from './shop-overrides.mjs';
import { REPO_ROOT } from './paths.mjs';

const execFileAsync = promisify(execFile);

const USERNAME_RE = /^[A-Za-z0-9_]{3,20}$/;
const PASSWORD_CONTROL_RE = /[\u0000-\u001F\u007F]/;
const HEX_BYTES_RE = /^(?:[0-9a-fA-F]{2})+$/;
const CHANNEL_MAX_COUNT = 12;
const MAX_DURATION_MINUTES = 525_600; // 1 year

export const PASSWORD_HASH_PREFIX = 'pbkdf2_sha256';
export const PASSWORD_HASH_ITERATIONS = 100_000;

export function isHashedPassword(stored) {
  return typeof stored === 'string' && stored.startsWith(`${PASSWORD_HASH_PREFIX}$`);
}

export function hashPassword(password, { salt = randomBytes(16), iterations = PASSWORD_HASH_ITERATIONS } = {}) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new AccountError('INVALID_PASSWORD', 'Password must be a non-empty string', 400);
  }
  const saltBuf = Buffer.isBuffer(salt)
    ? salt
    : salt instanceof Uint8Array
      ? Buffer.from(salt.buffer, salt.byteOffset, salt.byteLength)
      : Buffer.from(String(salt), 'hex');
  if (saltBuf.length < 8) {
    throw new RangeError('Password salt must be at least 8 bytes');
  }
  if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) {
    throw new RangeError('Password hash iterations must be an integer between 10000 and 1000000');
  }
  const derived = pbkdf2Sync(Buffer.from(password, 'utf8'), saltBuf, iterations, 32, 'sha256');
  return `${PASSWORD_HASH_PREFIX}$${iterations}$${saltBuf.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  if (typeof password !== 'string' || !password || typeof stored !== 'string' || !stored) {
    return false;
  }
  if (isHashedPassword(stored)) {
    const parts = stored.split('$');
    if (parts.length !== 4 || parts[0] !== PASSWORD_HASH_PREFIX) return false;
    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations < 10_000 || iterations > 1_000_000) return false;
    if (!HEX_BYTES_RE.test(parts[2]) || !HEX_BYTES_RE.test(parts[3])) return false;
    const salt = Buffer.from(parts[2], 'hex');
    const expected = Buffer.from(parts[3], 'hex');
    if (salt.length < 8 || expected.length < 16) return false;
    const computed = pbkdf2Sync(Buffer.from(password, 'utf8'), salt, iterations, expected.length, 'sha256');
    return computed.length === expected.length && timingSafeEqual(computed, expected);
  }
  const a = Buffer.from(password, 'utf8');
  const b = Buffer.from(stored, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export const backupsDir = process.env.BOTS_BACKUPS_DIR ||
  fileURLToPath(new URL('../../runtime/backups', import.meta.url));
export const BACKUP_FILENAME_RE = /^bots-db-\d{8}-\d{6}(?:-[a-z0-9]{1,8})?\.sql$/i;

const CHARACTER_EQUIP_COLUMNS = Object.freeze([
  'equiphead', 'equipbody', 'equiparm', 'equipminibot', 'equipgun',
  'equipefield', 'equipwing', 'equipshield', 'equiparmpart',
  'equipflag1', 'equipflag2', 'equippassivskill', 'equipaktivskill',
  'equippack', 'equiptransbot', 'equipmerc', 'equipmerc2',
  'equipheadcoin', 'equipminibotcoin',
]);

export class AccountError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'AccountError';
    this.code = code;
    this.status = status;
  }
}

function toHexLiteral(value) {
  return Buffer.from(String(value ?? ''), 'latin1').toString('hex');
}

export function validateRegistrationInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AccountError('INVALID_INPUT', 'Expected registration JSON object', 400);
  }
  const username = typeof input.username === 'string' ? input.username.trim() : '';
  const password = typeof input.password === 'string' ? input.password : '';
  const emailRaw = typeof input.email === 'string' ? input.email.trim() : '';
  const coinsRaw = input.coins === undefined || input.coins === '' || input.coins === null ? 0 : Number(input.coins);

  if (!USERNAME_RE.test(username)) {
    throw new AccountError('INVALID_USERNAME', 'Username must be 3-20 characters using letters, numbers, or underscore', 400);
  }
  if (password.length < 3 || password.length > 32 || PASSWORD_CONTROL_RE.test(password)) {
    throw new AccountError('INVALID_PASSWORD', 'Password must be 3-32 printable characters', 400);
  }
  if (emailRaw.length > 40 || PASSWORD_CONTROL_RE.test(emailRaw)) {
    throw new AccountError('INVALID_EMAIL', 'Email must be at most 40 printable characters', 400);
  }
  if (!Number.isFinite(coinsRaw) || !Number.isInteger(coinsRaw) || coinsRaw < 0 || coinsRaw > 99_999_999) {
    throw new AccountError('INVALID_COINS', 'Starting coins must be an integer between 0 and 99999999', 400);
  }
  return {
    username,
    password,
    email: emailRaw || `${username.toLowerCase()}@local.bots`,
    coins: coinsRaw,
  };
}

export async function findMariaDbBinary({ env = process.env, homeDir = os.homedir() } = {}) {
  if (env.BOTS_MARIADB_BIN) return env.BOTS_MARIADB_BIN;
  const searchRoots = [
    ...(env.BOTS_MARIADB_DIR ? [env.BOTS_MARIADB_DIR] : []),
    path.resolve(REPO_ROOT, 'runtime', 'tools', 'mariadb'),
  ];
  const candidates = [];
  for (const toolsDir of searchRoots) {
    for (const exe of ['mariadb.exe', 'mariadb', 'mysql.exe', 'mysql']) {
      candidates.push(path.join(toolsDir, 'bin', exe));
    }
    const entries = await fs.readdir(toolsDir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      for (const exe of ['mariadb.exe', 'mariadb', 'mysql.exe', 'mysql']) {
        candidates.push(path.join(toolsDir, entry.name, 'bin', exe));
      }
    }
  }
  for (const candidate of candidates) {
    try {
      const stat = await fs.stat(candidate);
      if (stat.isFile()) return candidate;
    } catch { /* probe next candidate */ }
  }
  return process.platform === 'win32' ? 'mariadb.exe' : 'mariadb';
}

export async function findMariaDbDumpBinary({ env = process.env, homeDir = os.homedir() } = {}) {
  if (env.BOTS_MARIADB_DUMP_BIN) return env.BOTS_MARIADB_DUMP_BIN;
  const mariaBin = await findMariaDbBinary({ env, homeDir });
  const binDir = path.dirname(mariaBin);
  if (binDir && binDir !== '.') {
    for (const exe of ['mariadb-dump.exe', 'mariadb-dump', 'mysqldump.exe', 'mysqldump']) {
      const candidate = path.join(binDir, exe);
      try {
        const stat = await fs.stat(candidate);
        if (stat.isFile()) return candidate;
      } catch { /* probe next candidate */ }
    }
  }
  return process.platform === 'win32' ? 'mariadb-dump.exe' : 'mariadb-dump';
}

function escapeSqlLiteral(val) {
  if (val === null || val === undefined || val === '\\N') return 'NULL';
  return "'" + String(val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\0/g, '\\0') + "'";
}

function formatBackupStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    String(date.getUTCFullYear()) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    '-' +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds())
  );
}

export async function listBackupFiles({ outputDir = backupsDir } = {}) {
  let entries;
  try {
    entries = await fs.readdir(outputDir, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !BACKUP_FILENAME_RE.test(entry.name)) continue;
    const stat = await fs.stat(path.join(outputDir, entry.name)).catch(() => null);
    if (!stat) continue;
    files.push({
      filename: entry.name,
      sizeBytes: stat.size,
      createdAt: stat.mtime.toISOString(),
      _mtimeMs: stat.mtimeMs,
    });
  }
  files.sort((a, b) => (b._mtimeMs - a._mtimeMs) || b.filename.localeCompare(a.filename));
  return files.map(({ filename, sizeBytes, createdAt }) => ({ filename, sizeBytes, createdAt }));
}

const mariaDbPools = new Map();
let mysql2Promise = null;

async function loadMysql2() {
  if (!mysql2Promise) {
    mysql2Promise = import('mysql2/promise').catch(() => {
      mysql2Promise = null;
      return null;
    });
  }
  return mysql2Promise;
}

export function formatRowsAsTsv(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return '';
  return rows.map((row) => {
    const cells = Array.isArray(row) ? row : [row];
    return cells.map((val) => {
      if (val === null || val === undefined) return '\\N';
      if (Buffer.isBuffer(val)) return val.toString('latin1');
      return String(val);
    }).join('\t');
  }).join('\n') + '\n';
}

function getPoolKey({ host, port, user, password, database }) {
  const pwHash = createHash('sha256').update(String(password ?? '')).digest('hex').slice(0, 16);
  return `${host}:${port}:${user}:${database}:${pwHash}`;
}

export function createPooledSqlRunner({
  host = process.env.BOTS_DB_HOST ?? '127.0.0.1',
  port = Number(process.env.BOTS_DB_PORT ?? 13306),
  user = process.env.BOTS_DB_USER ?? 'root',
  password = process.env.BOTS_DB_PASSWORD ?? '',
  database = process.env.BOTS_DB_NAME ?? 'bout_evolution',
  timeoutMs = 5000,
  connectionLimit = Number(process.env.BOTS_DB_POOL_SIZE ?? 6) || 6,
  mysql2Factory = null,
} = {}) {
  const poolRegistry = mysql2Factory ? new Map() : mariaDbPools;
  const resolvedHost = host;
  const resolvedPort = port;
  const resolvedUser = user;
  const resolvedPassword = password;
  const resolvedDatabase = database;
  const resolvedTimeout = timeoutMs;
  const resolvedLimit = connectionLimit;

  async function getPool(cfg) {
    const key = getPoolKey(cfg);
    if (poolRegistry.has(key)) return poolRegistry.get(key);
    const mod = mysql2Factory ? await mysql2Factory() : await loadMysql2();
    if (!mod || typeof mod.createPool !== 'function') return null;
    const pool = mod.createPool({
      host: cfg.host,
      port: cfg.port,
      user: cfg.user,
      password: cfg.password,
      database: cfg.database,
      charset: 'LATIN1_SWEDISH_CI',
      dateStrings: true,
      waitForConnections: true,
      connectionLimit: cfg.connectionLimit,
      queueLimit: 50,
      connectTimeout: cfg.timeoutMs,
      enableKeepAlive: true,
      keepAliveInitialDelay: 15_000,
      idleTimeout: 60_000,
    });
    poolRegistry.set(key, pool);
    return pool;
  }

  return async function pooledSqlRunner(sql, overrides = {}) {
    const cfg = {
      host: overrides.host ?? resolvedHost,
      port: overrides.port ?? resolvedPort,
      user: overrides.user ?? resolvedUser,
      password: overrides.password ?? resolvedPassword,
      database: overrides.database ?? resolvedDatabase,
      timeoutMs: overrides.timeoutMs ?? resolvedTimeout,
      connectionLimit: overrides.connectionLimit ?? resolvedLimit,
    };
    const pool = await getPool(cfg);
    if (!pool) return null;
    try {
      const [rows] = await pool.query({ sql, rowsAsArray: true, timeout: cfg.timeoutMs });
      return formatRowsAsTsv(rows);
    } catch (error) {
      const detail = String(error?.sqlMessage || error?.message || error?.code || 'Database query failed').trim();
      throw new AccountError('DB_UNAVAILABLE', `Local MariaDB error (${cfg.host}:${cfg.port}): ${detail}`, 502);
    }
  };
}

export async function closeMariaDbPools() {
  const pools = Array.from(mariaDbPools.values());
  mariaDbPools.clear();
  await Promise.all(pools.map(async (pool) => {
    try {
      await pool.end?.();
    } catch { /* best-effort shutdown */ }
  }));
}

export async function runMariaDbSqlCli(sql, {
  binary,
  host = process.env.BOTS_DB_HOST ?? '127.0.0.1',
  port = Number(process.env.BOTS_DB_PORT ?? 13306),
  user = process.env.BOTS_DB_USER ?? 'root',
  password = process.env.BOTS_DB_PASSWORD ?? '',
  database = process.env.BOTS_DB_NAME ?? 'bout_evolution',
  timeoutMs = 5000,
} = {}) {
  const exe = binary || await findMariaDbBinary();
  const args = [
    '--no-defaults',
    '--batch',
    '--raw',
    '--skip-column-names',
    '--protocol=TCP',
    `--host=${host}`,
    `--port=${port}`,
    `--user=${user}`,
    database,
    '-e',
    sql,
  ];
  const env = { ...process.env };
  if (password) env.MYSQL_PWD = password;
  else delete env.MYSQL_PWD;
  try {
    const { stdout } = await execFileAsync(exe, args, { env, timeout: timeoutMs, windowsHide: true });
    return String(stdout ?? '');
  } catch (error) {
    const detail = String(error.stderr || error.message || 'Database command failed').trim();
    throw new AccountError('DB_UNAVAILABLE', `Local MariaDB error (${host}:${port}): ${detail}`, 502);
  }
}

const defaultPooledRunner = createPooledSqlRunner();

export async function runMariaDbSql(sql, options = {}) {
  const {
    binary,
    useCli = false,
    host = process.env.BOTS_DB_HOST ?? '127.0.0.1',
    port = Number(process.env.BOTS_DB_PORT ?? 13306),
    user = process.env.BOTS_DB_USER ?? 'root',
    password = process.env.BOTS_DB_PASSWORD ?? '',
    database = process.env.BOTS_DB_NAME ?? 'bout_evolution',
    timeoutMs = 5000,
  } = options;
  if (binary || useCli || process.env.BOTS_DB_USE_CLI === '1') {
    return runMariaDbSqlCli(sql, { binary, host, port, user, password, database, timeoutMs });
  }
  const pooledResult = await defaultPooledRunner(sql, { host, port, user, password, database, timeoutMs });
  if (pooledResult !== null) return pooledResult;
  return runMariaDbSqlCli(sql, { host, port, user, password, database, timeoutMs });
}

export function buildCheckAndInsertSql({ username, password, email, coins }) {
  const uHex = toHexLiteral(username);
  const storedPassword = isHashedPassword(password) ? password : hashPassword(password);
  const pHex = toHexLiteral(storedPassword);
  const eHex = toHexLiteral(email);
  return {
    checkSql: `SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`,
    insertSql: [
      `INSERT INTO bout_users (username, password, coins, banned, online, current_ip, logincount, last_ip, lastlogin, email)`,
      `VALUES (CAST(UNHEX('${uHex}') AS CHAR), CAST(UNHEX('${pHex}') AS CHAR), ${coins}, 0, 0, '', 0, '', NOW(), CAST(UNHEX('${eHex}') AS CHAR));`,
    ].join(' '),
  };
}

export function createAccountAdmin({ sqlRunner = runMariaDbSql, dumpRunner = null } = {}) {
  let gmColumnEnsured = false;
  let moderationColumnsEnsured = false;
  let guestColumnsEnsured = false;
  let passwordColumnEnsured = false;

  async function ensurePasswordColumn() {
    if (passwordColumnEnsured) return;
    await sqlRunner('ALTER TABLE bout_users MODIFY COLUMN password VARCHAR(255) NOT NULL;');
    passwordColumnEnsured = true;
  }

  async function ensureColumn(colSql, fallbackSql) {
    try {
      await sqlRunner(colSql);
    } catch (error) {
      const msg = String(error?.message ?? '');
      if (!/Duplicate column/i.test(msg)) {
        try {
          await sqlRunner(fallbackSql);
        } catch (fallbackErr) {
          if (!/Duplicate column/i.test(String(fallbackErr?.message ?? ''))) {
            throw fallbackErr;
          }
        }
      }
    }
  }

  async function ensureGmColumn() {
    if (gmColumnEnsured) return;
    await ensureColumn(
      'ALTER TABLE bout_users ADD COLUMN IF NOT EXISTS is_gm TINYINT(1) NOT NULL DEFAULT 0;',
      'ALTER TABLE bout_users ADD COLUMN is_gm TINYINT(1) NOT NULL DEFAULT 0;',
    );
    gmColumnEnsured = true;
  }

  async function ensureModerationColumns() {
    if (moderationColumnsEnsured) return;
    await ensureColumn(
      'ALTER TABLE bout_users ADD COLUMN IF NOT EXISTS ban_until BIGINT NOT NULL DEFAULT 0;',
      'ALTER TABLE bout_users ADD COLUMN ban_until BIGINT NOT NULL DEFAULT 0;',
    );
    await ensureColumn(
      'ALTER TABLE bout_users ADD COLUMN IF NOT EXISTS mute_until BIGINT NOT NULL DEFAULT 0;',
      'ALTER TABLE bout_users ADD COLUMN mute_until BIGINT NOT NULL DEFAULT 0;',
    );
    moderationColumnsEnsured = true;
  }

  async function ensureGuestColumns() {
    if (guestColumnsEnsured) return;
    await ensureColumn(
      'ALTER TABLE bout_users ADD COLUMN IF NOT EXISTS is_guest TINYINT(1) NOT NULL DEFAULT 0;',
      'ALTER TABLE bout_users ADD COLUMN is_guest TINYINT(1) NOT NULL DEFAULT 0;',
    );
    await ensureColumn(
      'ALTER TABLE bout_users ADD COLUMN IF NOT EXISTS guest_expires_at BIGINT NOT NULL DEFAULT 0;',
      'ALTER TABLE bout_users ADD COLUMN guest_expires_at BIGINT NOT NULL DEFAULT 0;',
    );
    guestColumnsEnsured = true;
  }

  async function runOptionalSql(sql) {
    try {
      return await sqlRunner(sql);
    } catch (error) {
      if (/doesn't exist|Unknown table|ER_NO_SUCH_TABLE/i.test(String(error?.message ?? ''))) {
        return '';
      }
      throw error;
    }
  }

  function validateUsername(username) {
    const cleanedUsername = typeof username === 'string' ? username.trim() : '';
    if (!USERNAME_RE.test(cleanedUsername)) {
      throw new AccountError('INVALID_USERNAME', 'Username must be 3-20 characters using letters, numbers, or underscore', 400);
    }
    return cleanedUsername;
  }

  async function assertAccountExists(cleanedUsername) {
    const uHex = toHexLiteral(cleanedUsername);
    const countOut = await sqlRunner(`SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
    const count = Number(String(countOut).trim().split(/\s+/)[0] ?? 0);
    if (!Number.isFinite(count) || count <= 0) {
      throw new AccountError('NOT_FOUND', `Account '${cleanedUsername}' does not exist`, 404);
    }
    return uHex;
  }

  function parseDurationMinutes(durationMinutes) {
    if (durationMinutes === undefined || durationMinutes === null || durationMinutes === '') return 0;
    const mins = Number(durationMinutes);
    if (!Number.isInteger(mins) || mins < 0 || mins > MAX_DURATION_MINUTES) {
      throw new AccountError('INVALID_DURATION', `Duration must be an integer between 0 and ${MAX_DURATION_MINUTES} minutes`, 400);
    }
    return mins;
  }

  return {
    async register(input) {
      const cleaned = validateRegistrationInput(input);
      const { checkSql, insertSql } = buildCheckAndInsertSql(cleaned);
      const existingOut = await sqlRunner(checkSql);
      const existingCount = Number(String(existingOut).trim().split(/\s+/)[0] ?? 0);
      if (Number.isFinite(existingCount) && existingCount > 0) {
        throw new AccountError('DUPLICATE_USER', `Account '${cleaned.username}' already exists`, 409);
      }
      await ensurePasswordColumn();
      await sqlRunner(insertSql);
      return {
        created: true,
        username: cleaned.username,
        coins: cleaned.coins,
        email: cleaned.email,
      };
    },
    async listAccounts() {
      let extendedFieldsAvailable=true;
      try{await ensureGmColumn();await ensureModerationColumns();await ensureGuestColumns();}catch{extendedFieldsAvailable=false;}
      const sql = [
        "SELECT u.username, COALESCE(c.name, ''), COALESCE(c.level, 0), u.coins, u.banned, COALESCE(u.is_gm, 0), u.online, COALESCE(c.bot, 0), COALESCE(c.gigas, 0), COALESCE(c.botstract, 0), COALESCE(u.ban_until, 0), COALESCE(u.mute_until, 0), COALESCE(u.is_guest, 0), COALESCE(u.guest_expires_at, 0)",
        'FROM bout_users u',
        'LEFT JOIN bout_characters c ON c.username = u.username',
        'ORDER BY u.username ASC;',
      ].join(' ');
      let raw;
      try{raw=String(await sqlRunner(sql)).trim();}
      catch(primaryError){
        // Read-only compatibility path for older schemas, or restricted ALTER permission.
        // Never retry a write or reset database content.
        const minimal="SELECT u.username, COALESCE(c.name,''), COALESCE(c.level,0), u.coins, u.banned, 0, u.online, COALESCE(c.bot,0), COALESCE(c.gigas,0), COALESCE(c.botstract,0), 0, 0, 0, 0 FROM bout_users u LEFT JOIN bout_characters c ON c.username=u.username ORDER BY u.username ASC";
        extendedFieldsAvailable=false;
        try{raw=String(await sqlRunner(minimal)).trim();}
        catch(error){if(sqlRunner!==runMariaDbSql)throw primaryError;try{raw=String(await runMariaDbSqlCli(minimal)).trim();}catch{throw primaryError;}}
      }
      if (!raw) return [];
      const now = Date.now();
      const out = [];
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const [
          username = '',
          characterName = '',
          level = '0',
          coins = '0',
          banned = '0',
          isGm = '0',
          online = '0',
          botType = '0',
          gigas = '0',
          botstract = '0',
          banUntil = '0',
          muteUntil = '0',
          isGuest = '0',
          guestExpiresAt = '0',
        ] = line.split('\t');
        const muteUntilNum = Number(muteUntil) || 0;
        out.push({
          username,
          characterName,
          ...(extendedFieldsAvailable?{}:{readOnlyCompatibility:true}),
          level: Number(level) || 0,
          coins: Number(coins) || 0,
          banned: Number(banned) !== 0,
          isGm: Number(isGm) !== 0,
          online: Number(online) !== 0,
          botType: Number(botType) || 0,
          gigas: Number(gigas) || 0,
          botstract: Number(botstract) || 0,
          banUntil: Number(banUntil) || 0,
          muteUntil: muteUntilNum,
          muted: muteUntilNum === -1 || (muteUntilNum > 0 && muteUntilNum > now),
          isGuest: Number(isGuest) !== 0,
          guestExpiresAt: Number(guestExpiresAt) || 0,
        });
      }
      return out;
    },
    async setAccountGm(username, isGm) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) {
        throw new AccountError('INVALID_USERNAME', 'Username must be 3-20 characters using letters, numbers, or underscore', 400);
      }
      await ensureGmColumn();
      const uHex = toHexLiteral(cleanedUsername);
      const countOut = await sqlRunner(`SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      const count = Number(String(countOut).trim().split(/\s+/)[0] ?? 0);
      if (!Number.isFinite(count) || count <= 0) {
        throw new AccountError('NOT_FOUND', `Account '${cleanedUsername}' does not exist`, 404);
      }
      const nextFlag = Boolean(isGm);
      await sqlRunner(`UPDATE bout_users SET is_gm = ${nextFlag ? 1 : 0} WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      return { username: cleanedUsername, isGm: nextFlag };
    },
    async setAccountBanned(username, banned, { durationMinutes } = {}) {
      const cleanedUsername = validateUsername(username);
      const uHex = await assertAccountExists(cleanedUsername);
      await ensureModerationColumns();
      const nextFlag = Boolean(banned);
      const mins = nextFlag ? parseDurationMinutes(durationMinutes) : 0;
      const banUntil = nextFlag && mins > 0 ? Date.now() + mins * 60_000 : 0;
      const onlineClause = nextFlag ? ", online = 0, current_ip = ''" : '';
      await sqlRunner(`UPDATE bout_users SET banned = ${nextFlag ? 1 : 0}, ban_until = ${banUntil}${onlineClause} WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      return { username: cleanedUsername, banned: nextFlag, banUntil };
    },
    async expireTimedBanIfDue(username, now = Date.now()) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) return { expired: false, banned: false, banUntil: 0 };
      await ensureModerationColumns();
      const uHex = toHexLiteral(cleanedUsername);
      const raw = String(await sqlRunner(
        `SELECT banned, COALESCE(ban_until, 0) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR)) LIMIT 1;`
      )).trim();
      if (!raw) return { expired: false, banned: false, banUntil: 0 };
      const [bannedStr = '0', banUntilStr = '0'] = raw.split(/\r?\n/)[0].split('\t');
      const isBanned = Number(bannedStr) !== 0;
      const banUntil = Number(banUntilStr) || 0;
      if (isBanned && banUntil > 0 && now >= banUntil) {
        await sqlRunner(`UPDATE bout_users SET banned = 0, ban_until = 0 WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
        return { expired: true, unbanned: true, banned: false, banUntil: 0 };
      }
      return { expired: false, banned: isBanned, banUntil };
    },
    async setAccountMuted(username, { muted = true, durationMinutes } = {}) {
      const cleanedUsername = validateUsername(username);
      const uHex = await assertAccountExists(cleanedUsername);
      await ensureModerationColumns();
      let muteUntil = 0;
      if (muted) {
        const mins = parseDurationMinutes(durationMinutes);
        muteUntil = mins > 0 ? Date.now() + mins * 60_000 : -1;
      }
      await sqlRunner(`UPDATE bout_users SET mute_until = ${muteUntil} WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      return { username: cleanedUsername, muted: muteUntil !== 0, muteUntil };
    },
    async getAccountMuteUntil(username) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) return 0;
      await ensureModerationColumns();
      const uHex = toHexLiteral(cleanedUsername);
      const raw = await sqlRunner(`SELECT COALESCE(mute_until, 0) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR)) LIMIT 1;`);
      const val = Number(String(raw).trim().split(/\s+/)[0] ?? 0);
      return Number.isFinite(val) ? val : 0;
    },
    async clearAccountOnline(username) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) {
        throw new AccountError('INVALID_USERNAME', 'Username must be 3-20 characters using letters, numbers, or underscore', 400);
      }
      const uHex = toHexLiteral(cleanedUsername);
      const countOut = await sqlRunner(`SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      const count = Number(String(countOut).trim().split(/\s+/)[0] ?? 0);
      if (!Number.isFinite(count) || count <= 0) {
        throw new AccountError('NOT_FOUND', `Account '${cleanedUsername}' does not exist`, 404);
      }
      await sqlRunner(`UPDATE bout_users SET online = 0, current_ip = '' WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      return { username: cleanedUsername, online: false };
    },
    async updateAccountAndCharacter(username, fields = {}) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) {
        throw new AccountError('INVALID_USERNAME', 'Username must be 3-20 characters using letters, numbers, or underscore', 400);
      }
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
        throw new AccountError('INVALID_INPUT', 'Expected account update object', 400);
      }
      const uHex = toHexLiteral(cleanedUsername);
      const countOut = await sqlRunner(`SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      const count = Number(String(countOut).trim().split(/\s+/)[0] ?? 0);
      if (!Number.isFinite(count) || count <= 0) {
        throw new AccountError('NOT_FOUND', `Account '${cleanedUsername}' does not exist`, 404);
      }
      const updated = { username: cleanedUsername };
      if (Object.hasOwn(fields, 'coins') && fields.coins !== undefined && fields.coins !== '') {
        const coins = Number(fields.coins);
        if (!Number.isInteger(coins) || coins < 0 || coins > 99_999_999) {
          throw new AccountError('INVALID_COINS', 'Coins must be an integer between 0 and 99999999', 400);
        }
        await sqlRunner(`UPDATE bout_users SET coins = ${coins} WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
        updated.coins = coins;
      }
      const charSets = [];
      if (Object.hasOwn(fields, 'gigas') && fields.gigas !== undefined && fields.gigas !== '') {
        const gigas = Number(fields.gigas);
        if (!Number.isInteger(gigas) || gigas < 0 || gigas > 0x7fffffff) {
          throw new AccountError('INVALID_GIGAS', 'Gigas must be an integer between 0 and 2147483647', 400);
        }
        charSets.push(`gigas = ${gigas}`);
        updated.gigas = gigas;
      }
      if (Object.hasOwn(fields, 'botstract') && fields.botstract !== undefined && fields.botstract !== '') {
        const botstract = Number(fields.botstract);
        if (!Number.isInteger(botstract) || botstract < 0 || botstract > 0x7fffffff) {
          throw new AccountError('INVALID_BOTSTRACT', 'Bot-stract must be an integer between 0 and 2147483647', 400);
        }
        charSets.push(`botstract = ${botstract}`);
        updated.botstract = botstract;
      }
      if (Object.hasOwn(fields, 'level') && fields.level !== undefined && fields.level !== '') {
        const level = Number(fields.level);
        if (!Number.isInteger(level) || level < 1 || level > 125) {
          throw new AccountError('INVALID_LEVEL', 'Level must be an integer between 1 and 125', 400);
        }
        charSets.push(`level = ${level}`);
        updated.level = level;
      }
      if (charSets.length > 0) {
        await sqlRunner(`UPDATE bout_characters SET ${charSets.join(', ')} WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      }
      return updated;
    },
    async deleteAccount(username) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) {
        throw new AccountError('INVALID_USERNAME', 'Username must be 3-20 characters using letters, numbers, or underscore', 400);
      }
      const uHex = toHexLiteral(cleanedUsername);
      const countOut = await sqlRunner(`SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      const count = Number(String(countOut).trim().split(/\s+/)[0] ?? 0);
      if (!Number.isFinite(count) || count <= 0) {
        throw new AccountError('NOT_FOUND', `Account '${cleanedUsername}' does not exist`, 404);
      }
      const charOut = await sqlRunner(`SELECT name FROM bout_characters WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      const characterNames = String(charOut ?? '')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      for (const charName of characterNames) {
        const cHex = toHexLiteral(charName);
        const masterOut = await runOptionalSql(`SELECT id FROM bout_guilds WHERE LOWER(master) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        const guildIds = String(masterOut ?? '')
          .split(/\r?\n/)
          .map((line) => Number(line.trim()))
          .filter((id) => Number.isInteger(id) && id > 0);
        for (const guildId of guildIds) {
          const nextOut = await runOptionalSql(
            `SELECT name FROM bout_guild_members WHERE guild_id = ${guildId} AND LOWER(name) <> LOWER(CAST(UNHEX('${cHex}') AS CHAR)) ORDER BY points DESC, name ASC LIMIT 1;`
          );
          const nextMaster = String(nextOut ?? '').split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? '';
          if (nextMaster) {
            await runOptionalSql(`UPDATE bout_guilds SET master = CAST(UNHEX('${toHexLiteral(nextMaster)}') AS CHAR) WHERE id = ${guildId};`);
          } else {
            await runOptionalSql(`DELETE FROM bout_guild_requests WHERE guild_id = ${guildId};`);
            await runOptionalSql(`DELETE FROM bout_guild_members WHERE guild_id = ${guildId};`);
            await runOptionalSql(`DELETE FROM bout_guilds WHERE id = ${guildId};`);
          }
        }
        await runOptionalSql(`DELETE FROM bout_guild_members WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_guild_requests WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_friends WHERE LOWER(owner) = LOWER(CAST(UNHEX('${cHex}') AS CHAR)) OR LOWER(friend) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_blocks WHERE LOWER(owner) = LOWER(CAST(UNHEX('${cHex}') AS CHAR)) OR LOWER(blocked) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_memos WHERE LOWER(sender) = LOWER(CAST(UNHEX('${cHex}') AS CHAR)) OR LOWER(recipient) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_gifts WHERE LOWER(sender) = LOWER(CAST(UNHEX('${cHex}') AS CHAR)) OR LOWER(recipient) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_stash WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_itemdur WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await runOptionalSql(`DELETE FROM bout_packdays WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        await sqlRunner(`DELETE FROM bout_inventory WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
      }

      await sqlRunner(`DELETE FROM bout_characters WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      await sqlRunner(`DELETE FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
      return { deleted: true, username: cleanedUsername, deletedCharacters: characterNames };
    },
    async listChannels() {
      const raw = String(await sqlRunner(
        `SELECT id, name, minlevel, maxlevel, players, status FROM bout_channels ORDER BY id ASC LIMIT ${CHANNEL_MAX_COUNT};`
      )).trim();
      if (!raw) return [];
      const out = [];
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const [id = '0', name = '', minlevel = '1', maxlevel = '255', players = '0', status = '1'] = line.split('\t');
        out.push({
          id: Number(id) || 0,
          name,
          minlevel: Number(minlevel) || 1,
          maxlevel: Number(maxlevel) || 255,
          players: Number(players) || 0,
          status: Number(status) !== 0 ? 1 : 0,
        });
      }
      return out;
    },
    async saveChannel(input) {
      if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new AccountError('INVALID_INPUT', 'Expected channel object', 400);
      }
      const name = typeof input.name === 'string' ? input.name.trim() : '';
      if (!name || name.length > 22 || PASSWORD_CONTROL_RE.test(name)) {
        throw new AccountError('INVALID_CHANNEL_NAME', 'Channel name must be 1-22 printable characters', 400);
      }
      const minlevel = Number(input.minlevel);
      const maxlevel = Number(input.maxlevel);
      const status = input.status === false || Number(input.status) === 0 ? 0 : 1;
      if (!Number.isInteger(minlevel) || minlevel < 1 || minlevel > 255) {
        throw new AccountError('INVALID_LEVEL', 'Min level must be an integer between 1 and 255', 400);
      }
      if (!Number.isInteger(maxlevel) || maxlevel < minlevel || maxlevel > 255) {
        throw new AccountError('INVALID_LEVEL', 'Max level must be an integer between min level and 255', 400);
      }
      const nHex = toHexLiteral(name);
      const hasId = input.id !== undefined && input.id !== null && input.id !== '';
      if (hasId) {
        const id = Number(input.id);
        if (!Number.isInteger(id) || id < 1 || id > 255) {
          throw new AccountError('INVALID_CHANNEL_ID', 'Invalid channel ID', 400);
        }
        const existing = await this.listChannels();
        const target = existing.find((c) => c.id === id);
        if (!target) {
          throw new AccountError('NOT_FOUND', `Channel #${id} does not exist`, 404);
        }
        if (status === 0 && existing.filter((c) => c.status === 1 && c.id !== id).length === 0) {
          throw new AccountError('LAST_CHANNEL', 'At least one channel must remain enabled', 400);
        }
        await sqlRunner(
          `UPDATE bout_channels SET name = CAST(UNHEX('${nHex}') AS CHAR), minlevel = ${minlevel}, maxlevel = ${maxlevel}, status = ${status} WHERE id = ${id};`
        );
        return { id, name, minlevel, maxlevel, players: target.players, status };
      }
      const existing = await this.listChannels();
      if (existing.length >= CHANNEL_MAX_COUNT) {
        throw new AccountError('CHANNEL_LIMIT', `Maximum of ${CHANNEL_MAX_COUNT} channels reached`, 400);
      }
      await sqlRunner(
        `INSERT INTO bout_channels (name, minlevel, maxlevel, players, status) VALUES (CAST(UNHEX('${nHex}') AS CHAR), ${minlevel}, ${maxlevel}, 0, ${status});`
      );
      const updated = await this.listChannels();
      return updated.at(-1) ?? { id: 0, name, minlevel, maxlevel, players: 0, status };
    },
    async deleteChannel(idRaw) {
      const id = Number(idRaw);
      if (!Number.isInteger(id) || id < 1 || id > 255) {
        throw new AccountError('INVALID_CHANNEL_ID', 'Invalid channel ID', 400);
      }
      const existing = await this.listChannels();
      const target = existing.find((c) => c.id === id);
      if (!target) {
        throw new AccountError('NOT_FOUND', `Channel #${id} does not exist`, 404);
      }
      if (existing.filter((c) => c.status === 1 && c.id !== id).length === 0) {
        throw new AccountError('LAST_CHANNEL', 'Cannot delete the last enabled channel', 400);
      }
      await sqlRunner(`DELETE FROM bout_channels WHERE id = ${id};`);
      return { deleted: true, id };
    },
    async isAccountGm(username) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) return false;
      await ensureGmColumn();
      const uHex = toHexLiteral(cleanedUsername);
      const raw = await sqlRunner(`SELECT COALESCE(is_gm, 0) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR)) LIMIT 1;`);
      const val = Number(String(raw).trim().split(/\s+/)[0] ?? 0);
      return Number.isFinite(val) && val !== 0;
    },
    async resolveTargetCharacters(targetFilter = 'all') {
      let sql;
      if (targetFilter === 'online') {
        sql = "SELECT DISTINCT c.name FROM bout_characters c INNER JOIN bout_users u ON u.username = c.username WHERE u.online <> 0 ORDER BY c.name ASC;";
      } else if (targetFilter && typeof targetFilter === 'object' && Array.isArray(targetFilter.characters)) {
        const names = [...new Set(targetFilter.characters.map((n) => String(n ?? '').trim()).filter((n) => n && n.length <= 25 && !PASSWORD_CONTROL_RE.test(n)))];
        if (!names.length) return [];
        const hexList = names.map((n) => `LOWER(CAST(UNHEX('${toHexLiteral(n)}') AS CHAR))`).join(', ');
        sql = `SELECT name FROM bout_characters WHERE LOWER(name) IN (${hexList}) ORDER BY name ASC;`;
      } else if (targetFilter && typeof targetFilter === 'object') {
        const minLv = targetFilter.minLevel === undefined ? 1 : Number(targetFilter.minLevel);
        const maxLv = targetFilter.maxLevel === undefined ? 125 : Number(targetFilter.maxLevel);
        if (!Number.isInteger(minLv) || !Number.isInteger(maxLv) || minLv < 1 || maxLv > 125 || minLv > maxLv) {
          throw new AccountError('INVALID_FILTER', 'Level filter must have integer bounds 1..125 with minLevel <= maxLevel', 400);
        }
        sql = `SELECT name FROM bout_characters WHERE level >= ${minLv} AND level <= ${maxLv} ORDER BY name ASC;`;
      } else {
        sql = 'SELECT name FROM bout_characters ORDER BY name ASC;';
      }
      const raw = String(await sqlRunner(sql)).trim();
      if (!raw) return [];
      return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    },
    async broadcastGift({ sender = 'GM', title, itemId = 0, itemDur = 0, gigas = 0, botstract = 0, targetFilter = 'all' } = {}) {
      const cleanSender = typeof sender === 'string' && sender.trim() ? sender.trim().slice(0, 20) : 'GM';
      const cleanTitle = typeof title === 'string' ? title.trim() : '';
      if (!cleanTitle || cleanTitle.length > 40 || PASSWORD_CONTROL_RE.test(cleanTitle)) {
        throw new AccountError('INVALID_TITLE', 'Gift title must be 1 to 40 printable characters', 400);
      }
      const idNum = Number(itemId) || 0;
      const durNum = Number(itemDur) || 0;
      const gigasNum = Number(gigas) || 0;
      const bsNum = Number(botstract) || 0;
      if (!Number.isInteger(idNum) || idNum < 0 || idNum > 0x7fffffff) throw new AccountError('INVALID_ITEM', 'Invalid itemId', 400);
      if (!Number.isInteger(durNum) || durNum < 0 || durNum > 99999) throw new AccountError('INVALID_DUR', 'Invalid itemDur', 400);
      if (!Number.isInteger(gigasNum) || gigasNum < 0 || gigasNum > 0x7fffffff) throw new AccountError('INVALID_GIGAS', 'Invalid gigas amount', 400);
      if (!Number.isInteger(bsNum) || bsNum < 0 || bsNum > 0x7fffffff) throw new AccountError('INVALID_BOTSTRACT', 'Invalid botstract amount', 400);
      if (idNum === 0 && gigasNum === 0 && bsNum === 0) {
        throw new AccountError('EMPTY_GIFT', 'Gift must include an item, Gigas, or Bot-stract', 400);
      }
      const recipients = await this.resolveTargetCharacters(targetFilter);
      const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const sHex = toHexLiteral(cleanSender);
      const tHex = toHexLiteral(cleanTitle);
      const dHex = toHexLiteral(stamp);
      for (const recipient of recipients) {
        const rHex = toHexLiteral(recipient);
        await sqlRunner(
          `INSERT INTO bout_gifts (sender, recipient, gift_type, title, item_id, item_dur, item_flag, gigas, botstract, created_at) ` +
          `VALUES (CAST(UNHEX('${sHex}') AS CHAR), CAST(UNHEX('${rHex}') AS CHAR), 0, CAST(UNHEX('${tHex}') AS CHAR), ${idNum}, ${durNum}, 0, ${gigasNum}, ${bsNum}, CAST(UNHEX('${dHex}') AS CHAR));`,
        );
      }
      return { sentCount: recipients.length, recipients, title: cleanTitle };
    },
    async broadcastMemo({ sender = 'GM', message, targetFilter = 'all' } = {}) {
      const cleanSender = typeof sender === 'string' && sender.trim() ? sender.trim().slice(0, 20) : 'GM';
      const cleanMsg = typeof message === 'string' ? message.trim() : '';
      if (!cleanMsg || cleanMsg.length > 120 || PASSWORD_CONTROL_RE.test(cleanMsg)) {
        throw new AccountError('INVALID_MESSAGE', 'Memo message must be 1 to 120 printable characters', 400);
      }
      const recipients = await this.resolveTargetCharacters(targetFilter);
      const stamp = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const sHex = toHexLiteral(cleanSender);
      const mHex = toHexLiteral(cleanMsg);
      const dHex = toHexLiteral(stamp);
      for (const recipient of recipients) {
        const rHex = toHexLiteral(recipient);
        await sqlRunner(
          `INSERT INTO bout_memos (sender, recipient, message, created_at, is_read) ` +
          `VALUES (CAST(UNHEX('${sHex}') AS CHAR), CAST(UNHEX('${rHex}') AS CHAR), CAST(UNHEX('${mHex}') AS CHAR), CAST(UNHEX('${dHex}') AS CHAR), 0);`,
        );
      }
      return { sentCount: recipients.length, recipients, message: cleanMsg };
    },
    async getCharacterInventory(username) {
      const cleanedUsername = validateUsername(username);
      const uHex = toHexLiteral(cleanedUsername);
      const charRaw = String(await sqlRunner(
        `SELECT name, bot, level, gigas, botstract, ${CHARACTER_EQUIP_COLUMNS.join(', ')} FROM bout_characters WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR)) LIMIT 1;`
      )).trim();
      if (!charRaw) {
        throw new AccountError('NO_CHARACTER', `Account '${cleanedUsername}' does not have a character`, 404);
      }
      const parts = charRaw.split(/\r?\n/)[0].split('\t');
      const characterName = parts[0] ?? '';
      const botType = Number(parts[1]) || 0;
      const level = Number(parts[2]) || 1;
      const gigas = Number(parts[3]) || 0;
      const botstract = Number(parts[4]) || 0;
      const equipped = {};
      CHARACTER_EQUIP_COLUMNS.forEach((col, i) => {
        const itemId = Number(parts[5 + i]) || 0;
        equipped[col] = {
          itemId,
          name: itemId > 0 ? (BASE_SHOP_ITEMS.get(itemId)?.name ?? '') : '',
        };
      });

      const cHex = toHexLiteral(characterName);
      const invRaw = String(await sqlRunner(
        `SELECT item1, item2, item3, item4, item5, item6, item7, item8, item9, item10 FROM bout_inventory WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR)) LIMIT 1;`
      )).trim();
      const invParts = invRaw ? invRaw.split(/\r?\n/)[0].split('\t') : [];
      const inventory = Array.from({ length: 10 }, (_, idx) => {
        const itemId = Number(invParts[idx]) || 0;
        return {
          slot: idx + 1,
          itemId,
          name: itemId > 0 ? (BASE_SHOP_ITEMS.get(itemId)?.name ?? '') : '',
        };
      });

      const stashRaw = String(await runOptionalSql(
        `SELECT count, items FROM bout_stash WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR)) LIMIT 1;`
      )).trim();
      let stashCount = 1;
      const stashItems = [];
      if (stashRaw) {
        const [countStr = '1', itemsStr = ''] = stashRaw.split(/\r?\n/)[0].split('\t');
        stashCount = Math.max(1, Number(countStr) || 1);
        const tokens = itemsStr ? itemsStr.split(',') : [];
        const maxCells = Math.min(50, stashCount * 10);
        for (let i = 0; i < Math.min(tokens.length, maxCells); i++) {
          const itemId = Number(tokens[i]) || 0;
          if (itemId > 0) {
            stashItems.push({
              index: i,
              itemId,
              name: BASE_SHOP_ITEMS.get(itemId)?.name ?? '',
            });
          }
        }
      }

      return {
        username: cleanedUsername,
        characterName,
        botType,
        level,
        gigas,
        botstract,
        equipped,
        inventory,
        stash: { count: stashCount, items: stashItems },
      };
    },
    async modifyCharacterInventory(username, { action, slot, itemId } = {}) {
      const cleanedUsername = validateUsername(username);
      if (action !== 'grant' && action !== 'remove') {
        throw new AccountError('INVALID_ACTION', "Inventory action must be 'grant' or 'remove'", 400);
      }
      const current = await this.getCharacterInventory(cleanedUsername);
      const cHex = toHexLiteral(current.characterName);

      if (action === 'grant') {
        const itemIdNum = Number(itemId);
        if (!Number.isInteger(itemIdNum) || !VALID_SHOP_ITEM_IDS.has(itemIdNum)) {
          throw new AccountError('INVALID_ITEM', `Invalid or unknown item ID: ${itemId}`, 400);
        }
        let targetSlot;
        if (slot !== undefined && slot !== null && slot !== '') {
          targetSlot = Number(slot);
          if (!Number.isInteger(targetSlot) || targetSlot < 1 || targetSlot > 10) {
            throw new AccountError('INVALID_SLOT', 'Slot must be an integer between 1 and 10', 400);
          }
        } else {
          const empty = current.inventory.find((s) => s.itemId === 0);
          if (!empty) {
            throw new AccountError('INVENTORY_FULL', 'All 10 inventory slots are occupied', 400);
          }
          targetSlot = empty.slot;
        }
        const existsRaw = await sqlRunner(`SELECT COUNT(*) FROM bout_inventory WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
        const exists = Number(String(existsRaw).trim().split(/\s+/)[0] ?? 0);
        if (!Number.isFinite(exists) || exists <= 0) {
          await sqlRunner(
            `INSERT INTO bout_inventory (name, item1, item2, item3, item4, item5, item6, item7, item8, item9, item10) VALUES (CAST(UNHEX('${cHex}') AS CHAR), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);`
          );
        }
        await sqlRunner(`UPDATE bout_inventory SET item${targetSlot} = ${itemIdNum} WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
      } else {
        const targetSlot = Number(slot);
        if (!Number.isInteger(targetSlot) || targetSlot < 1 || targetSlot > 10) {
          throw new AccountError('INVALID_SLOT', 'Slot must be an integer between 1 and 10', 400);
        }
        await sqlRunner(`UPDATE bout_inventory SET item${targetSlot} = 0 WHERE LOWER(name) = LOWER(CAST(UNHEX('${cHex}') AS CHAR));`);
      }
      return this.getCharacterInventory(cleanedUsername);
    },
    async listGuilds() {
      const guildRaw = String(await runOptionalSql(
        'SELECT id, name, master, created_at, max_members, item_bonus_members, points, notice FROM bout_guilds ORDER BY id ASC;'
      )).trim();
      if (!guildRaw) return [];
      const memberRaw = String(await runOptionalSql(
        'SELECT guild_id, name, points FROM bout_guild_members ORDER BY guild_id ASC, points DESC, name ASC;'
      )).trim();
      const membersByGuild = new Map();
      if (memberRaw) {
        for (const line of memberRaw.split(/\r?\n/)) {
          if (!line.trim()) continue;
          const [gidStr = '0', mName = '', mPts = '0'] = line.split('\t');
          const gid = Number(gidStr) || 0;
          if (!gid) continue;
          const arr = membersByGuild.get(gid) ?? [];
          arr.push({ name: mName, points: Number(mPts) || 0 });
          membersByGuild.set(gid, arr);
        }
      }
      const guilds = [];
      for (const line of guildRaw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        const [idStr = '0', name = '', master = '', createdAt = '', maxMembersStr = '10', bonusStr = '0', pointsStr = '0', notice = ''] = line.split('\t');
        const id = Number(idStr) || 0;
        const members = membersByGuild.get(id) ?? [];
        guilds.push({
          id,
          name,
          master,
          createdAt,
          maxMembers: Number(maxMembersStr) || 10,
          itemBonusMembers: Number(bonusStr) || 0,
          points: Number(pointsStr) || 0,
          notice,
          memberCount: members.length,
          members,
        });
      }
      return guilds;
    },
    async updateGuild(idRaw, fields = {}) {
      const id = Number(idRaw);
      if (!Number.isInteger(id) || id < 1) {
        throw new AccountError('INVALID_GUILD_ID', 'Invalid guild ID', 400);
      }
      if (!fields || typeof fields !== 'object' || Array.isArray(fields)) {
        throw new AccountError('INVALID_INPUT', 'Expected guild update object', 400);
      }
      const existing = await this.listGuilds();
      const target = existing.find((g) => g.id === id);
      if (!target) {
        throw new AccountError('NOT_FOUND', `Guild #${id} does not exist`, 404);
      }
      const sets = [];
      if (Object.hasOwn(fields, 'notice') && fields.notice !== undefined) {
        const notice = typeof fields.notice === 'string' ? fields.notice.trim() : '';
        if (notice.length > 120 || PASSWORD_CONTROL_RE.test(notice)) {
          throw new AccountError('INVALID_NOTICE', 'Guild notice must be at most 120 printable characters', 400);
        }
        sets.push(`notice = CAST(UNHEX('${toHexLiteral(notice)}') AS CHAR)`);
      }
      if (Object.hasOwn(fields, 'points') && fields.points !== undefined && fields.points !== '') {
        const points = Number(fields.points);
        if (!Number.isInteger(points) || points < 0 || points > 0x7fffffff) {
          throw new AccountError('INVALID_POINTS', 'Guild points must be an integer between 0 and 2147483647', 400);
        }
        sets.push(`points = ${points}`);
      }
      if (Object.hasOwn(fields, 'maxMembers') && fields.maxMembers !== undefined && fields.maxMembers !== '') {
        const maxMembers = Number(fields.maxMembers);
        if (!Number.isInteger(maxMembers) || maxMembers < 1 || maxMembers > 100) {
          throw new AccountError('INVALID_MAX_MEMBERS', 'Max members must be an integer between 1 and 100', 400);
        }
        sets.push(`max_members = ${maxMembers}`);
      }
      if (Object.hasOwn(fields, 'master') && fields.master !== undefined && fields.master !== '') {
        const master = typeof fields.master === 'string' ? fields.master.trim() : '';
        if (!master || master.length > 25 || PASSWORD_CONTROL_RE.test(master)) {
          throw new AccountError('INVALID_MASTER', 'Guild master name must be 1-25 printable characters', 400);
        }
        if (!target.members.some((m) => m.name.toLowerCase() === master.toLowerCase())) {
          throw new AccountError('NOT_A_MEMBER', `'${master}' is not a member of guild '${target.name}'`, 400);
        }
        sets.push(`master = CAST(UNHEX('${toHexLiteral(master)}') AS CHAR)`);
      }
      if (sets.length > 0) {
        await sqlRunner(`UPDATE bout_guilds SET ${sets.join(', ')} WHERE id = ${id};`);
      }
      const updatedList = await this.listGuilds();
      return updatedList.find((g) => g.id === id) ?? target;
    },
    async disbandGuild(idRaw) {
      const id = Number(idRaw);
      if (!Number.isInteger(id) || id < 1) {
        throw new AccountError('INVALID_GUILD_ID', 'Invalid guild ID', 400);
      }
      const existing = await this.listGuilds();
      const target = existing.find((g) => g.id === id);
      if (!target) {
        throw new AccountError('NOT_FOUND', `Guild #${id} does not exist`, 404);
      }
      await runOptionalSql(`DELETE FROM bout_guild_requests WHERE guild_id = ${id};`);
      await runOptionalSql(`DELETE FROM bout_guild_members WHERE guild_id = ${id};`);
      await runOptionalSql(`DELETE FROM bout_guilds WHERE id = ${id};`);
      return { disbanded: true, id, name: target.name };
    },
    async backupDatabase({
      outputDir = backupsDir,
      host = process.env.BOTS_DB_HOST ?? '127.0.0.1',
      port = Number(process.env.BOTS_DB_PORT ?? 13306),
      user = process.env.BOTS_DB_USER ?? 'root',
      password = process.env.BOTS_DB_PASSWORD ?? '',
      database = process.env.BOTS_DB_NAME ?? 'bout_evolution',
    } = {}) {
      await fs.mkdir(outputDir, { recursive: true });
      const stamp = formatBackupStamp();
      let filename = `bots-db-${stamp}.sql`;
      let finalPath = path.join(outputDir, filename);
      try {
        await fs.access(finalPath);
        filename = `bots-db-${stamp}-${randomBytes(2).toString('hex')}.sql`;
        finalPath = path.join(outputDir, filename);
      } catch { /* unique filename */ }

      let sqlText = '';
      if (typeof dumpRunner === 'function') {
        sqlText = String(await dumpRunner({ host, port, user, password, database }));
      } else {
        const dumpExe = await findMariaDbDumpBinary();
        const env = { ...process.env };
        if (password) env.MYSQL_PWD = password;
        else delete env.MYSQL_PWD;
        const args = [
          '--no-defaults',
          '--protocol=TCP',
          `--host=${host}`,
          `--port=${port}`,
          `--user=${user}`,
          '--single-transaction',
          '--routines',
          '--triggers',
          database,
        ];
        try {
          const { stdout } = await execFileAsync(dumpExe, args, {
            env,
            timeout: 60_000,
            maxBuffer: 64 * 1024 * 1024,
            windowsHide: true,
          });
          sqlText = String(stdout ?? '');
        } catch (err) {
          if (err?.code !== 'ENOENT') {
            const detail = String(err?.stderr || err?.message || 'Backup command failed').trim();
            throw new AccountError('DB_BACKUP_FAILED', `MariaDB backup failed (${host}:${port}): ${detail}`, 502);
          }
          // Pure-SQL fallback when mariadb-dump binary is unavailable
          const lines = [`-- BOTS SQL Backup (${database})`, `-- Generated: ${new Date().toISOString()}`, ''];
          const tablesRaw = String(await sqlRunner('SHOW TABLES;')).trim();
          const tables = tablesRaw ? tablesRaw.split(/\r?\n/).map((t) => t.trim()).filter(Boolean) : [];
          for (const table of tables) {
            if (!/^[A-Za-z0-9_]+$/.test(table)) continue;
            const createRaw = String(await sqlRunner(`SHOW CREATE TABLE \`${table}\`;`)).trim();
            const createParts = createRaw.split('\t');
            if (createParts.length >= 2) {
              lines.push(`DROP TABLE IF EXISTS \`${table}\`;`);
              lines.push(`${createParts.slice(1).join('\t').replace(/\\n/g, '\n')};`);
            }
            const rowsRaw = String(await sqlRunner(`SELECT * FROM \`${table}\`;`)).trim();
            if (rowsRaw) {
              for (const row of rowsRaw.split(/\r?\n/)) {
                if (!row) continue;
                const vals = row.split('\t').map(escapeSqlLiteral).join(', ');
                lines.push(`INSERT INTO \`${table}\` VALUES (${vals});`);
              }
            }
            lines.push('');
          }
          sqlText = lines.join('\n');
        }
      }

      const tmpPath = `${finalPath}.${randomBytes(4).toString('hex')}.tmp`;
      await fs.writeFile(tmpPath, sqlText, 'utf8');
      await fs.rename(tmpPath, finalPath);
      const stat = await fs.stat(finalPath);
      return {
        filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      };
    },
    async listBackups({ outputDir = backupsDir } = {}) {
      return listBackupFiles({ outputDir });
    },
    async createGuestAccount({ prefix = 'guest_', ttlMs = 24 * 60 * 60 * 1000, startingCoins = 0 } = {}) {
      await ensurePasswordColumn();
      await ensureGuestColumns();
      const safePrefix = /^[A-Za-z0-9_]{1,10}$/.test(String(prefix)) ? String(prefix) : 'guest_';
      const coins = Number.isInteger(startingCoins) && startingCoins >= 0 && startingCoins <= 99_999_999 ? startingCoins : 0;
      const ttl = Math.max(60_000, Number(ttlMs) || 86_400_000);
      const guestExpiresAt = Date.now() + ttl;
      for (let attempt = 0; attempt < 5; attempt++) {
        const username = `${safePrefix}${randomBytes(4).toString('hex')}`;
        const uHex = toHexLiteral(username);
        const existingOut = await sqlRunner(`SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
        const existingCount = Number(String(existingOut).trim().split(/\s+/)[0] ?? 0);
        if (Number.isFinite(existingCount) && existingCount > 0) continue;
        const password = randomBytes(18).toString('base64url');
        const email = `${username.toLowerCase()}@guest.local`;
        const storedPassword = hashPassword(password);
        const pHex = toHexLiteral(storedPassword);
        const eHex = toHexLiteral(email);
        const insertSql = [
          'INSERT INTO bout_users (username, password, coins, banned, online, current_ip, logincount, last_ip, lastlogin, email, is_guest, guest_expires_at)',
          `VALUES (CAST(UNHEX('${uHex}') AS CHAR), CAST(UNHEX('${pHex}') AS CHAR), ${coins}, 0, 0, '', 0, '', NOW(), CAST(UNHEX('${eHex}') AS CHAR), 1, ${Math.floor(guestExpiresAt)});`,
        ].join(' ');
        await sqlRunner(insertSql);
        return {
          created: true,
          username,
          password,
          email,
          coins,
          isGuest: true,
          guestExpiresAt: Math.floor(guestExpiresAt),
        };
      }
      throw new AccountError('GUEST_ALLOC_FAILED', 'Could not allocate a unique guest username', 503);
    },
    async getGuestStatus(username) {
      const cleanedUsername = typeof username === 'string' ? username.trim() : '';
      if (!USERNAME_RE.test(cleanedUsername)) return { isGuest: false, guestExpiresAt: 0 };
      await ensureGuestColumns();
      const uHex = toHexLiteral(cleanedUsername);
      const raw = String(await sqlRunner(
        `SELECT COALESCE(is_guest, 0), COALESCE(guest_expires_at, 0) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR)) LIMIT 1;`
      )).trim();
      if (!raw) return { isGuest: false, guestExpiresAt: 0 };
      const [isGuestStr = '0', expStr = '0'] = raw.split(/\r?\n/)[0].split('\t');
      return {
        isGuest: Number(isGuestStr) !== 0,
        guestExpiresAt: Number(expStr) || 0,
      };
    },
    async promoteGuestAccount(guestUsername, input, { bonusCoins = 0 } = {}) {
      const cleanedGuest = validateUsername(guestUsername);
      const cleaned = validateRegistrationInput(input);
      const bonus = Number.isInteger(bonusCoins) && bonusCoins >= 0 && bonusCoins <= 99_999_999 ? bonusCoins : 0;
      await ensurePasswordColumn();
      await ensureGuestColumns();
      const gHex = toHexLiteral(cleanedGuest);
      const guestRaw = String(await sqlRunner(
        `SELECT COALESCE(is_guest, 0) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${gHex}') AS CHAR)) LIMIT 1;`
      )).trim();
      if (!guestRaw) {
        throw new AccountError('NOT_FOUND', `Account '${cleanedGuest}' does not exist`, 404);
      }
      const isGuestFlag = Number(guestRaw.split(/\s+/)[0] ?? 0) !== 0;
      if (!isGuestFlag) {
        throw new AccountError('NOT_A_GUEST', 'Account is not a guest account', 400);
      }
      const uHex = toHexLiteral(cleaned.username);
      if (cleaned.username.toLowerCase() !== cleanedGuest.toLowerCase()) {
        const dupOut = await sqlRunner(`SELECT COUNT(*) FROM bout_users WHERE LOWER(username) = LOWER(CAST(UNHEX('${uHex}') AS CHAR));`);
        const dupCount = Number(String(dupOut).trim().split(/\s+/)[0] ?? 0);
        if (Number.isFinite(dupCount) && dupCount > 0) {
          throw new AccountError('DUPLICATE_USER', `Account '${cleaned.username}' already exists`, 409);
        }
      }
      const storedPassword = hashPassword(cleaned.password);
      const pHex = toHexLiteral(storedPassword);
      const eHex = toHexLiteral(cleaned.email);
      await sqlRunner(`UPDATE bout_characters SET username = CAST(UNHEX('${uHex}') AS CHAR) WHERE LOWER(username) = LOWER(CAST(UNHEX('${gHex}') AS CHAR));`);
      await sqlRunner([
        'UPDATE bout_users SET',
        `username = CAST(UNHEX('${uHex}') AS CHAR),`,
        `password = CAST(UNHEX('${pHex}') AS CHAR),`,
        `email = CAST(UNHEX('${eHex}') AS CHAR),`,
        `is_guest = 0, guest_expires_at = 0, coins = coins + ${bonus}, online = 0, current_ip = ''`,
        `WHERE LOWER(username) = LOWER(CAST(UNHEX('${gHex}') AS CHAR)) AND is_guest = 1;`,
      ].join(' '));
      return {
        upgraded: true,
        previousUsername: cleanedGuest,
        username: cleaned.username,
        email: cleaned.email,
        bonusCoins: bonus,
      };
    },
    async listExpiredGuestAccounts(now = Date.now()) {
      await ensureGuestColumns();
      const cutoff = Math.floor(Number(now) || Date.now());
      const raw = String(await sqlRunner(
        `SELECT username FROM bout_users WHERE is_guest = 1 AND guest_expires_at > 0 AND guest_expires_at <= ${cutoff};`
      )).trim();
      if (!raw) return [];
      return raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    },
    async purgeExpiredGuestAccounts({ now = Date.now(), activeUsernames = [] } = {}) {
      const activeSet = new Set(activeUsernames.map((u) => String(u ?? '').trim().toLowerCase()).filter(Boolean));
      const expired = await this.listExpiredGuestAccounts(now);
      const purged = [];
      let skippedActive = 0;
      for (const username of expired) {
        if (activeSet.has(username.toLowerCase())) {
          skippedActive++;
          continue;
        }
        try {
          await this.deleteAccount(username);
          purged.push(username);
        } catch (error) {
          if (error?.code !== 'NOT_FOUND') throw error;
        }
      }
      return { purged, skippedActive };
    },
  };
}

export const defaultAccountAdmin = createAccountAdmin();
export const registerAccount = (input) => defaultAccountAdmin.register(input);
