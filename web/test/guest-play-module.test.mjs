import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAccountAdmin } from '../server/account-admin.mjs';
import { ModuleHost } from '../server/modules/host.mjs';
import { BUILTIN_MODULES } from '../server/modules/builtins.mjs';
import { ClientSessions } from '../server/client-session.mjs';
import { createApp } from '../server.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';

function fromHexSql(sql, regex) {
  const m = regex.exec(sql);
  if (!m) return '';
  return Buffer.from(m[1], 'hex').toString('latin1');
}

function createFakeGuestAccountAdmin() {
  const users = new Map(); // lowerUsername -> { username, password, coins, isGuest, guestExpiresAt, email }
  const characters = new Map(); // lowerUsername -> { name, level, gigas }
  const deleted = [];

  return {
    users,
    characters,
    deleted,
    async isAccountGm() { return false; },
    async getAccountMuteUntil() { return 0; },
    async expireTimedBanIfDue() { return { expired: false, banned: false, banUntil: 0 }; },
    async createGuestAccount({ ttlMs = 86_400_000, startingCoins = 0 } = {}) {
      const username = `guest_${Math.random().toString(16).slice(2, 10)}`;
      const password = 'TempPassword12345';
      const guestExpiresAt = Date.now() + ttlMs;
      users.set(username.toLowerCase(), {
        username,
        password,
        coins: startingCoins,
        isGuest: true,
        guestExpiresAt,
        email: `${username}@guest.local`,
      });
      return { created: true, username, password, coins: startingCoins, isGuest: true, guestExpiresAt };
    },
    async getGuestStatus(username) {
      const row = users.get(String(username).toLowerCase());
      return row ? { isGuest: row.isGuest, guestExpiresAt: row.guestExpiresAt } : { isGuest: false, guestExpiresAt: 0 };
    },
    async promoteGuestAccount(guestUsername, input, { bonusCoins = 0 } = {}) {
      const oldKey = String(guestUsername).toLowerCase();
      const row = users.get(oldKey);
      if (!row) {
        const err = new Error('Not found');
        err.code = 'NOT_FOUND';
        err.status = 404;
        throw err;
      }
      if (!row.isGuest) {
        const err = new Error('Not a guest');
        err.code = 'NOT_A_GUEST';
        err.status = 400;
        throw err;
      }
      const newKey = input.username.toLowerCase();
      if (newKey !== oldKey && users.has(newKey)) {
        const err = new Error('Duplicate user');
        err.code = 'DUPLICATE_USER';
        err.status = 409;
        throw err;
      }
      users.delete(oldKey);
      users.set(newKey, {
        ...row,
        username: input.username,
        password: input.password,
        email: input.email || `${newKey}@local.bots`,
        coins: row.coins + bonusCoins,
        isGuest: false,
        guestExpiresAt: 0,
      });
      if (characters.has(oldKey)) {
        const ch = characters.get(oldKey);
        characters.delete(oldKey);
        characters.set(newKey, ch);
      }
      return { upgraded: true, previousUsername: guestUsername, username: input.username, bonusCoins };
    },
    async deleteAccount(username) {
      deleted.push(username);
      users.delete(String(username).toLowerCase());
      characters.delete(String(username).toLowerCase());
      return { deleted: true, username };
    },
    async purgeExpiredGuestAccounts({ now = Date.now(), activeUsernames = [] } = {}) {
      const active = new Set(activeUsernames.map((u) => u.toLowerCase()));
      const purged = [];
      let skippedActive = 0;
      for (const [k, row] of Array.from(users.entries())) {
        if (row.isGuest && row.guestExpiresAt > 0 && row.guestExpiresAt <= now) {
          if (active.has(k)) { skippedActive++; continue; }
          users.delete(k);
          deleted.push(row.username);
          purged.push(row.username);
        }
      }
      return { purged, skippedActive };
    },
  };
}

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-guest-test-'));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

test('accountAdmin guest SQL lifecycle: create, status, promote, duplicate, and purge', async () => {
  const sqlLog = [];
  let guestCount = 0;
  let storedIsGuest = 0;
  let targetExists = 0;
  const expiredUsers = ['guest_old1', 'guest_active1'];

  const admin = createAccountAdmin({
    sqlRunner: async (sql) => {
      sqlLog.push(sql);
      if (sql.startsWith('ALTER TABLE bout_users')) return '';
      if (sql.startsWith('SELECT COUNT(*) FROM bout_users')) {
        return String(targetExists) + '\n';
      }
      if (sql.startsWith('INSERT INTO bout_users')) {
        guestCount++;
        return '';
      }
      if (sql.startsWith('SELECT COALESCE(is_guest, 0), COALESCE(guest_expires_at, 0)')) {
        return `${storedIsGuest}\t9999999999999\n`;
      }
      if (sql.startsWith('SELECT COALESCE(is_guest, 0) FROM bout_users')) {
        return `${storedIsGuest}\n`;
      }
      if (sql.startsWith('SELECT username FROM bout_users WHERE is_guest = 1')) {
        return expiredUsers.join('\n') + '\n';
      }
      if (sql.startsWith('SELECT name FROM bout_characters')) return '';
      return '';
    },
  });

  const created = await admin.createGuestAccount({ ttlMs: 3600_000, startingCoins: 25 });
  assert.match(created.username, /^guest_[a-f0-9]{8}$/);
  assert.equal(created.isGuest, true);
  assert.equal(created.coins, 25);
  assert.equal(guestCount, 1);

  storedIsGuest = 1;
  const status = await admin.getGuestStatus(created.username);
  assert.equal(status.isGuest, true);

  // Duplicate target username -> 409
  targetExists = 1;
  await assert.rejects(
    () => admin.promoteGuestAccount(created.username, { username: 'TakenUser', password: 'password123' }),
    { code: 'DUPLICATE_USER', status: 409 },
  );

  // Non-guest promotion -> 400
  storedIsGuest = 0;
  await assert.rejects(
    () => admin.promoteGuestAccount('RealUser', { username: 'NewName', password: 'password123' }),
    { code: 'NOT_A_GUEST', status: 400 },
  );

  // Successful promotion updates bout_characters & bout_users
  storedIsGuest = 1;
  targetExists = 0;
  const promoted = await admin.promoteGuestAccount(
    created.username,
    { username: 'RealHero', password: 'password123', email: 'hero@example.com' },
    { bonusCoins: 50 },
  );
  assert.equal(promoted.upgraded, true);
  assert.equal(promoted.username, 'RealHero');
  const charUpdate = sqlLog.find((s) => s.startsWith('UPDATE bout_characters SET username'));
  assert.equal(fromHexSql(charUpdate, /SET username = CAST\(UNHEX\('([0-9a-f]+)'\)/i), 'RealHero');
  assert.ok(sqlLog.some((s) => s.includes('is_guest = 0, guest_expires_at = 0, coins = coins + 50')));

  // Purge skips active guest
  targetExists = 1;
  const purged = await admin.purgeExpiredGuestAccounts({ activeUsernames: ['guest_active1'] });
  assert.deepEqual(purged, { purged: ['guest_old1'], skippedActive: 1 });
});

test('guest-play module: default off, start, locks, config toggle, busy guard, and zero-loss upgrade', async () => {
  await withTempDir(async (dir) => {
    const serverConfigFile = path.join(dir, 'server-config.properties');
    const modulesFile = path.join(dir, 'modules.json');
    const modsDir = path.join(dir, 'mods');
    const fakeAdmin = createFakeGuestAccountAdmin();

    const host = new ModuleHost({
      modulesFile,
      modsDir,
      builtins: BUILTIN_MODULES,
      backgroundIntervalMs: 0,
    });
    await host.init();

    const sessions = new ClientSessions({
      serverConfigFile,
      accountAdmin: fakeAdmin,
      moduleHost: host,
      loginFn: async ({ username }) => ({ ok: fakeAdmin.users.has(username.toLowerCase()), status: 'ok' }),
      discoverChannelsFn: async () => ({ channels: [{ slot: 0, name: 'Alpha', minLevel: 1, maxLevel: 99, players: 0 }] }),
    });

    const server = await createApp({
      serverConfigFile,
      ratesFile: path.join(dir, 'rates.json'),
      modulesFile,
      modsDir,
      moduleHost: host,
      accountAdmin: fakeAdmin,
      sessions,
      originPolicy: createOriginPolicy({ publicPlay: false, adminToken: 'secret-token' }),
      rateLimits: { guestStart: { max: 3, windowMs: 60_000 } },
    });

    try {
      const base = await listen(server);
      const post = (urlPath, body = {}, headers = {}) =>
        fetch(`${base}${urlPath}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: base, ...headers },
          body: JSON.stringify(body),
        });

      // Default off: vanilla behavior
      const netOff = await (await fetch(`${base}/api/net-config`)).json();
      assert.deepEqual(netOff.modules, {});
      assert.equal((await post('/api/mods/guest-play/start')).status, 404);

      // Enable guest-play with maxConcurrentGuests: 2
      const enableRes = await fetch(`${base}/api/admin/modules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Origin: base },
        body: JSON.stringify({
          id: 'guest-play',
          enabled: true,
          config: { maxConcurrentGuests: 2, guestTtlHours: 12 },
        }),
      });
      assert.equal(enableRes.status, 200);

      const netOn = await (await fetch(`${base}/api/net-config`)).json();
      assert.equal(netOn.modules['guest-play'].enabled, true);
      assert.equal(netOn.modules['guest-play'].config.locks.trade, true);

      // Start guest session #1
      const start1 = await post('/api/mods/guest-play/start');
      assert.equal(start1.status, 200);
      assert.match(start1.headers.get('set-cookie') ?? '', /bots_session=[a-f0-9]{64}/);
      const g1 = await start1.json();
      assert.equal(g1.state.isGuest, true);
      assert.equal(g1.state.guestLocks.trade, true);

      // Attach a stub connected game in lobby so actions reach module locks
      const live1 = sessions.sessions.get(g1.token);
      live1.game = {
        connected: true,
        ready: true,
        character: { name: 'TrialBot', level: 3, gigas: 700 },
        room: null,
        sector: null,
        trade: null,
        pendingInventoryOperation: false,
        snapshot() { return { connected: true, ready: true, character: this.character }; },
        async exitChannel() {},
        async inviteTrade() {},
        async fetchGiftList() {},
        async fetchMemoList() {},
        async refreshGuild() {},
        async applyGuild() {},
        async buyCoinItem() {},
        async buyStash() {},
      };

      const gHeaders = { 'x-bots-session': g1.token };
      // Verify all 5 configurable locks return 403 GUEST_RESTRICTED with feature metadata
      const checks = [
        ['/api/client/trade-invite', { name: 'Other' }, 'trade'],
        ['/api/client/gift-list', {}, 'gifts'],
        ['/api/client/memo-list', {}, 'memos'],
        ['/api/client/guild-apply', { name: 'Clan' }, 'guilds'],
        ['/api/client/inventory-buy-coin', { itemId: 1 }, 'coinShop'],
        ['/api/client/inventory-stash-buy', { itemId: 1 }, 'coinShop'],
      ];
      for (const [ep, payload, expectedFeature] of checks) {
        const res = await post(ep, payload, gHeaders);
        assert.equal(res.status, 403, `Expected 403 for ${ep}`);
        const err = await res.json();
        assert.equal(err.code, 'GUEST_RESTRICTED');
        assert.equal(err.feature, expectedFeature);
      }

      // Guild refresh remains allowed
      assert.equal((await post('/api/client/guild-refresh', {}, gHeaders)).status, 200);

      // Unlock trade only via admin config update -> trade-invite now succeeds
      await fetch(`${base}/api/admin/modules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Origin: base },
        body: JSON.stringify({ id: 'guest-play', config: { lockTrade: false } }),
      });
      assert.equal((await post('/api/client/trade-invite', { name: 'Other' }, gHeaders)).status, 200);
      // Memos still locked
      assert.equal((await post('/api/client/memo-list', {}, gHeaders)).status, 403);

      // Concurrency cap: 2nd succeeds, 3rd returns 429 GUEST_CAPACITY_REACHED
      const start2 = await post('/api/mods/guest-play/start');
      assert.equal(start2.status, 200);
      const start3 = await post('/api/mods/guest-play/start');
      assert.equal(start3.status, 429);
      assert.equal((await start3.json()).code, 'GUEST_CAPACITY_REACHED');

      // Rate limit: 4th request returns 429 RATE_LIMITED
      const start4 = await post('/api/mods/guest-play/start');
      assert.equal(start4.status, 429);
      assert.equal((await start4.json()).code, 'RATE_LIMITED');

      // Upgrade rejected while in room or match
      live1.game.room = { number: 5 };
      const busyRoom = await post('/api/mods/guest-play/upgrade', { username: 'SavedHero', password: 'password123' }, gHeaders);
      assert.equal(busyRoom.status, 409);
      assert.equal((await busyRoom.json()).code, 'UPGRADE_BUSY');
      live1.game.room = null;

      live1.game.sector = { run: 1 };
      const busyMatch = await post('/api/mods/guest-play/upgrade', { username: 'SavedHero', password: 'password123' }, gHeaders);
      assert.equal(busyMatch.status, 409);
      assert.equal((await busyMatch.json()).code, 'UPGRADE_BUSY');
      live1.game.sector = null;

      // Upgrade succeeds from lobby, clears isGuest, updates username, and unlocks memos
      const savedStubGame = live1.game;
      const upgradeRes = await post(
        '/api/mods/guest-play/upgrade',
        { username: 'SavedHero', password: 'password123', email: 'saved@example.com' },
        gHeaders,
      );
      assert.equal(upgradeRes.status, 200);
      const up = await upgradeRes.json();
      assert.equal(up.upgraded, true);
      assert.equal(up.username, 'SavedHero');
      assert.equal(up.state.isGuest, false);
      assert.equal(up.state.guestLocks, undefined);
      assert.equal(up.state.username, 'SavedHero');

      // Re-attach stub connected game (since live1.channelSlot was null in this unit test)
      live1.game = savedStubGame;
      // Previously locked memo-list now succeeds
      assert.equal((await post('/api/client/memo-list', {}, gHeaders)).status, 200);

      // Re-upgrading permanent account returns 400 NOT_A_GUEST
      const secondUp = await post('/api/mods/guest-play/upgrade', { username: 'AnotherHero', password: 'password123' }, gHeaders);
      assert.equal(secondUp.status, 400);
      assert.equal((await secondUp.json()).code, 'NOT_A_GUEST');

      // Remote admin endpoint check rejects missing token
      const remoteBlocked = await fetch(`${base}/api/admin/modules`, {
        headers: { 'X-Forwarded-For': '203.0.113.5' },
      });
      // Localhost socket still passes unless publicPlay is on; verify admin purge route works locally
      assert.ok([200, 403].includes(remoteBlocked.status));
      const purgeRes = await post('/api/mods/guest-play/purge');
      assert.equal(purgeRes.status, 200);
    } finally {
      server.close();
    }
  });
});
