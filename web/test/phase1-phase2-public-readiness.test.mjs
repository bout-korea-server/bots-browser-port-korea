import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server.mjs';
import { SERVER_CONFIG_DEFAULTS, saveServerConfig } from '../server/server-config.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { ClientSessions } from '../server/client-session.mjs';
import {
  PASSWORD_HASH_PREFIX,
  PASSWORD_HASH_ITERATIONS,
  buildCheckAndInsertSql,
  createAccountAdmin,
  hashPassword,
  isHashedPassword,
  verifyPassword,
} from '../server/account-admin.mjs';

const execFileAsync = promisify(execFile);
const WEB_DIR = fileURLToPath(new URL('..', import.meta.url));
const ROOT_DIR = path.resolve(WEB_DIR, '..');

test('password hashing uses salted PBKDF2-HMAC-SHA256, rejects bad inputs, and supports legacy plaintext fallback', () => {
  const h1 = hashPassword('Secret!123');
  const h2 = hashPassword('Secret!123');
  assert.ok(isHashedPassword(h1));
  assert.ok(h1.startsWith(`${PASSWORD_HASH_PREFIX}$${PASSWORD_HASH_ITERATIONS}$`));
  assert.notEqual(h1, h2, 'random salts must produce distinct hashes');
  assert.equal(h1.length, 118);

  assert.equal(verifyPassword('Secret!123', h1), true);
  assert.equal(verifyPassword('Secret!124', h1), false);
  assert.equal(verifyPassword('', h1), false);
  assert.equal(verifyPassword('Secret!123', ''), false);

  // Legacy plaintext compatibility
  assert.equal(verifyPassword('legacyPass', 'legacyPass'), true);
  assert.equal(verifyPassword('wrongPass', 'legacyPass'), false);
  assert.equal(isHashedPassword('legacyPass'), false);

  // Malformed hash rejection
  assert.equal(verifyPassword('Secret!123', 'pbkdf2_sha256$100$aabb$ccdd'), false);
  assert.equal(verifyPassword('Secret!123', 'pbkdf2_sha256$100000$nothex$nothex'), false);
  assert.equal(verifyPassword('Secret!123', 'pbkdf2_sha256$100000$aabb'), false);

  // buildCheckAndInsertSql never emits plaintext password
  const { insertSql } = buildCheckAndInsertSql({
    username: 'SafeUser',
    password: 'MyPlainPassword99',
    email: 'safe@example.com',
    coins: 0,
  });
  const plainHex = Buffer.from('MyPlainPassword99', 'latin1').toString('hex');
  assert.ok(!insertSql.toLowerCase().includes(plainHex.toLowerCase()));
});

test('public mode forces allowCustomRegistrationCoins off and defaults reject custom coins', async (t) => {
  assert.equal(SERVER_CONFIG_DEFAULTS.allowCustomRegistrationCoins, false);

  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-pubreg-'));
  const serverConfigFile = path.join(dir, 'server-config.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  await saveServerConfig({
    ...SERVER_CONFIG_DEFAULTS,
    registrationEnabled: true,
    defaultStartingCoins: 120,
    allowCustomRegistrationCoins: true,
  }, serverConfigFile);

  let registered = null;
  const server = await createApp({
    serverConfigFile,
    originPolicy: createOriginPolicy({ publicPlay: true, trustProxy: true, allowedHosts: ['play.example.com'], adminToken: 'topsecret' }),
    registerAccount: async (input) => {
      registered = input;
      return { created: true, username: input.username, coins: input.coins, email: input.email || '' };
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const regCfgRes = await fetch(`${origin}/api/registration-config`, {
    headers: { 'X-Forwarded-Host': 'play.example.com', 'X-Forwarded-For': '203.0.113.10' },
  });
  assert.equal(regCfgRes.status, 200);
  const regCfg = await regCfgRes.json();
  assert.equal(regCfg.allowCustomRegistrationCoins, false);
  assert.equal(regCfg.defaultStartingCoins, 120);
  assert.equal(regCfg.publicPlay, true);

  const netCfg = await (await fetch(`${origin}/api/net-config`, {
    headers: { 'X-Forwarded-Host': 'play.example.com', 'X-Forwarded-For': '203.0.113.10' },
  })).json();
  assert.equal(netCfg.serverConfig.registrationEnabled, true);

  const regRes = await fetch(`${origin}/api/register`, {
    method: 'POST',
    headers: {
      'X-Forwarded-Host': 'play.example.com',
      Origin: 'https://play.example.com',
      'X-Forwarded-For': '203.0.113.10',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ username: 'PublicPlayer', password: 'secret', coins: 99999999 }),
  });
  assert.equal(regRes.status, 201);
  assert.equal(registered.coins, 120);
  assert.equal((await regRes.json()).coins, 120);
});

test('diagnostic /api/status and /api/login are admin-gated for remote requests', async (t) => {
  const server = await createApp({
    originPolicy: createOriginPolicy({
      publicPlay: true,
      trustProxy: true,
      allowedHosts: ['play.example.com'],
      adminToken: 'adm-token-123',
    }),
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const remoteHeaders = {
    'X-Forwarded-Host': 'play.example.com',
    Origin: 'https://play.example.com',
    'X-Forwarded-For': '198.51.100.77',
  };

  assert.equal((await fetch(`${origin}/api/status`, { headers: remoteHeaders })).status, 403);
  assert.equal((await fetch(`${origin}/api/login`, {
    method: 'POST',
    headers: { ...remoteHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'bad-user', password: 'x', format: 'ohka' }),
  })).status, 403);

  assert.equal((await fetch(`${origin}/api/status`, {
    headers: { ...remoteHeaders, 'X-Bots-Admin-Token': 'adm-token-123' },
  })).status, 200);
  assert.equal((await fetch(`${origin}/api/login`, {
    method: 'POST',
    headers: { ...remoteHeaders, 'X-Bots-Admin-Token': 'adm-token-123', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'bad-user', password: 'x', format: 'ohka' }),
  })).status, 400);
});

test('granular rate limiters return 429 with Retry-After on chat, social writes, client actions, and channels', async (t) => {
  const token = 'b'.repeat(64);
  const fakeSessions = {
    require: (tok) => {
      if (tok !== token) throw Object.assign(new Error('nope'), { code: 'UNAUTHENTICATED' });
      return { token, username: 'tester' };
    },
    chat: async () => ({ ok: true }),
    friendOperation: async () => ({ ok: true }),
    lobbyRoster: async () => ({ ok: true }),
    state: () => ({ ok: true }),
    logout: () => {},
    close: () => {},
  };

  const server = await createApp({
    sessions: fakeSessions,
    rateLimits: {
      chat: { windowMs: 10_000, max: 1 },
      socialWrite: { windowMs: 10_000, max: 1 },
      clientAction: { windowMs: 10_000, max: 3 },
      channels: { windowMs: 10_000, max: 1 },
    },
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const postClient = (action, body = {}) => fetch(`${origin}/api/client/${action}`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'x-bots-session': token },
    body: JSON.stringify(body),
  });

  // Chat limiter: 1st succeeds, 2nd is 429
  assert.equal((await postClient('chat', { message: 'hi' })).status, 200);
  const chatLimited = await postClient('chat', { message: 'spam' });
  assert.equal(chatLimited.status, 429);
  assert.ok(Number(chatLimited.headers.get('retry-after')) >= 1);

  // Social write limiter: 1st succeeds, 2nd is 429
  assert.equal((await postClient('friend-add', { name: 'Alice' })).status, 200);
  assert.equal((await postClient('friend-add', { name: 'Bob' })).status, 429);

  // General client action limiter (already consumed 2 above: chat + friend-add): 3rd succeeds, 4th is 429
  assert.equal((await postClient('lobby-roster', {})).status, 200);
  assert.equal((await postClient('lobby-roster', {})).status, 429);

  // Channels limiter: 1st hits discovery (200 or 502 if services offline), 2nd is 429
  const firstCh = await fetch(`${origin}/api/channels`);
  assert.notEqual(firstCh.status, 429);
  const secondCh = await fetch(`${origin}/api/channels`);
  assert.equal(secondCh.status, 429);
  assert.ok(Number(secondCh.headers.get('retry-after')) >= 1);
});

test('strictAuthoritativeMatches unconditionally blocks legacy client-reported match writes and ignores client playerKills', async () => {
  const token = 'c'.repeat(64);
  const recordedKills = [];
  const fakeGame = {
    connected: true,
    room: { number: 10, ownSlot: 0, players: [{ slot: 0 }] },
    sector: { run: 7, phase: 'playing', rule: 2 },
    requestSectorResult: async (_run, kills) => { recordedKills.push(kills); },
    useHpPack: async () => 5,
    close: () => {},
    snapshot: () => ({}),
  };
  const sessions = new ClientSessions();
  sessions.sessions.set(token, { token, username: 'p1', touched: Date.now(), channels: [], game: fakeGame });
  sessions.matchAuthority = {
    isPeerInAuthoritativeMatch: () => false,
    isPeerInAuthoritativeOrPendingMatch: () => false,
    getRoom: () => null,
  };
  sessions.strictAuthoritativeMatches = true;

  for (const op of ['kill', 'net-sys-state', 'pickup', 'death-check', 'finish', 'revival']) {
    await assert.rejects(
      sessions.sectorOperation(token, op, { run: 7, id: 0, monster: 1, slot: 0, outcome: 'clear', hitCredit: 9999 }),
      { code: 'AUTHORITATIVE_MATCH' },
      op,
    );
  }

  const hpRes = await sessions.sectorOperation(token, 'hp-pack', { run: 7 });
  assert.equal(hpRes.hpPackRemaining, null);

  await sessions.sectorOperation(token, 'result', { run: 7, playerKills: [99, 0, 0, 0, 0, 0, 0, 0] });
  assert.deepEqual(recordedKills, [null]);
  sessions.close();
});

test('Phase 2 public UX polish is present in client.html, register.html, config.html, and client.js', async () => {
  const [clientHtml, registerHtml, configHtml, clientJs] = await Promise.all([
    fs.readFile(path.join(WEB_DIR, 'client.html'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'register.html'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'config.html'), 'utf8'),
    fs.readFile(path.join(WEB_DIR, 'src/client.js'), 'utf8'),
  ]);

  for (const [name, html] of [['client.html', clientHtml], ['register.html', registerHtml], ['config.html', configHtml]]) {
    assert.match(html, /rel="icon"[^>]*image\/svg\+xml/, `${name} missing inline SVG favicon`);
  }

  assert.match(clientHtml, /id="register-link"[^>]*href="\/register"/);
  assert.match(clientHtml, /id="fullscreen-toggle"/);
  assert.doesNotMatch(clientHtml, /original client reconstruction/i);

  assert.match(registerHtml, /<h1>Create Account<\/h1>/);
  assert.match(registerHtml, /id="confirm-password"/);
  assert.match(registerHtml, /id="coins-field"\s+hidden/);
  assert.doesNotMatch(registerHtml, /\/config\.html/);
  assert.doesNotMatch(registerHtml, /bout_users|MariaDB|Local Account Registration/i);
  assert.doesNotMatch(registerHtml, /innerHTML/);

  assert.doesNotMatch(clientJs, /Original login · local server|Local service unavailable|Local browser service unavailable/);
});

test('accountAdmin.register ensures bout_users.password is widened before inserting hashed password', async () => {
  const sqlLog = [];
  const admin = createAccountAdmin({
    sqlRunner: async (sql) => {
      sqlLog.push(sql);
      if (sql.startsWith('SELECT COUNT')) return '0\n';
      return '';
    },
  });
  const res = await admin.register({ username: 'HashUser1', password: 'StrongPassword!', coins: 0 });
  assert.equal(res.created, true);
  assert.ok(sqlLog.some(s => /ALTER TABLE bout_users MODIFY COLUMN password VARCHAR\(255\) NOT NULL/i.test(s)));
  const insertIdx = sqlLog.findIndex(s => s.startsWith('INSERT INTO bout_users'));
  const alterIdx = sqlLog.findIndex(s => s.startsWith('ALTER TABLE bout_users MODIFY COLUMN password'));
  assert.ok(alterIdx >= 0 && insertIdx > alterIdx);
});

test('staged Java PBKDF2WithHmacSHA256 matches Node hashPassword and server-stack disables default test account SQL', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-pbkdf2-java-'));
  try {
    const salt = Buffer.from('00112233445566778899aabbccddeeff', 'hex');
    const nodeHash = hashPassword('TestPass!23', { salt, iterations: 100_000 });
    const javaFile = path.join(tmpDir, 'Pbkdf2Check.java');
    await fs.writeFile(javaFile, `
import java.security.MessageDigest;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
public class Pbkdf2Check {
  static byte[] decodeHex(String hex) {
    byte[] out = new byte[hex.length() / 2];
    for (int i = 0; i < out.length; i++) {
      out[i] = (byte) ((Character.digit(hex.charAt(i * 2), 16) << 4) | Character.digit(hex.charAt(i * 2 + 1), 16));
    }
    return out;
  }
  public static void main(String[] args) throws Exception {
    String[] parts = args[1].split("\\\\$");
    int iterations = Integer.parseInt(parts[1]);
    byte[] salt = decodeHex(parts[2]);
    byte[] expected = decodeHex(parts[3]);
    PBEKeySpec spec = new PBEKeySpec(args[0].toCharArray(), salt, iterations, expected.length * 8);
    byte[] computed = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
    if (!MessageDigest.isEqual(computed, expected)) System.exit(2);
    System.out.print("OK");
  }
}
`, 'utf8');
    await execFileAsync('javac', ['--release', '8', javaFile], { windowsHide: true });
    const { stdout } = await execFileAsync('java', ['-cp', tmpDir, 'Pbkdf2Check', 'TestPass!23', nodeHash], { windowsHide: true });
    assert.equal(stdout, 'OK');
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  const stackPath = path.join(ROOT_DIR, 'runtime', 'server-stack.py');
  const { stdout } = await execFileAsync('python', [
    '-c',
    `import importlib.util; s=importlib.util.spec_from_file_location('st', r'${stackPath}'); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); print(m.disable_default_test_account_sql().decode('ascii'), end='')`,
  ], { windowsHide: true });
  assert.match(stdout, /UPDATE bout_users SET banned=1, online=0, current_ip='' WHERE LOWER\(username\)='test' AND password='test' AND banned=0;/);
});
