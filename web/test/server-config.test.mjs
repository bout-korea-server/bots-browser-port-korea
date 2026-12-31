import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import {
  SERVER_CONFIG_DEFAULTS,
  validateServerConfig,
  readServerConfig,
  saveServerConfig,
} from '../server/server-config.mjs';
import { createAccountAdmin } from '../server/account-admin.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { ServerMatchRoom } from '../server/match-room.mjs';

test('server-config validates bounds, round-trips atomically, and falls back safely', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-srvcfg-'));
  const file = path.join(dir, 'server-config.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  assert.deepEqual(await readServerConfig(file), SERVER_CONFIG_DEFAULTS);
  assert.equal(SERVER_CONFIG_DEFAULTS.defaultStartingCoins, 0);
  assert.equal(SERVER_CONFIG_DEFAULTS.lobbyMarketButtonEnabled, true);

  const custom = {
    ...SERVER_CONFIG_DEFAULTS,
    welcomeLine1: 'Welcome to Custom BOTS!',
    welcomeLine2: '2x Weekend Event Active',
    welcomeLine3: 'Discord: example.gg/bots',
    maintenanceMode: true,
    maintenanceMessage: 'Back in 10 minutes.',
    registrationEnabled: false,
    lobbyMarketButtonEnabled: false,
    defaultStartingCoins: 500,
    allowCustomRegistrationCoins: false,
    startingLevel: 10,
    startingGigas: 25000,
    startingBotStract: 100,
    startingHp: 1500,
    startingAttMin: 40,
    startingAttMax: 55,
    startingAttMinTrans: 110,
    startingAttMaxTrans: 140,
    startingStashTabs: 2,
    levelCap: 100,
    levelExpConstant: 50,
    levelExpSquaredCoefficient: 10,
    levelUpHpGain: 75,
    levelUpAttMinGain: 4,
    levelUpAttMaxGain: 6,
    levelUpAttMinTransGain: 7,
    levelUpAttMaxTransGain: 9,
    sectorLevelGate: 'enforce',
    enforceEquipLevelGate: false,
    shopGigasPriceMultiplier: 0.5,
    shopCoinPriceMultiplier: 0.75,
    shopSellPriceMultiplier: 1.5,
    stashMaxTabs: 5,
    stashExpandCoinPrice: 100,
    itemDurationDecayEnabled: false,
    guildCreateMinLevel: 15,
    guildCreateGigasCost: 10000,
    guildExpandBaseCost: 25000,
    guildStartMaxMembers: 20,
    guildMaxMembersCap: 80,
    guildPointsMultiplier: 2,
    sectorTimeLimitSeconds: 600,
    pvpTimeLimitSeconds: 240,
    baseTimeLimitSeconds: 500,
    pvpExpBase: 150,
    pvpExpPerKill: 40,
    pvpGigasBase: 200,
    pvpGigasPerKill: 50,
    pvpPointsBase: 20,
    pvpPointsPerKill: 10,
    eventExpMultiplier: 2,
    eventGigasMultiplier: 2.5,
    eventDropMultiplier: 1.5,
    sectorDropLevelWindow: 25,
    luckDropChancePerPoint: 0.5,
    enemyHpMultiplier: 1.25,
    enemyDamageMultiplier: 0.8,
    playerDamageMultiplier: 1.5,
    transformGaugeMultiplier: 2,
    baseHpMultiplier: 1.5,
    baseRespawnDelayMultiplier: 0.5,
  };

  await saveServerConfig(custom, file);
  assert.deepEqual(await readServerConfig(file), custom);

  for (const invalid of [
    { levelCap: 126 },
    { startingLevel: 50, levelCap: 40 },
    { startingAttMin: 60, startingAttMax: 50 },
    { startingAttMinTrans: 200, startingAttMaxTrans: 100 },
    { startingStashTabs: 4, stashMaxTabs: 3 },
    { guildStartMaxMembers: 60, guildMaxMembersCap: 50 },
    { sectorLevelGate: 'invalid' },
    { enemyHpMultiplier: 0 },
    { shopGigasPriceMultiplier: 17 },
    { welcomeLine1: 'bad\nline' },
    { maintenanceMode: 'yes' },
    { lobbyMarketButtonEnabled: 'no' },
  ]) {
    assert.throws(() => validateServerConfig({ ...SERVER_CONFIG_DEFAULTS, ...invalid }), RangeError);
  }

  await fs.writeFile(file, 'levelCap=9999\n', 'utf8');
  assert.deepEqual(await readServerConfig(file), SERVER_CONFIG_DEFAULTS);
});

test('config.html, /api/server-config, registration policy, maintenance mode, channels, moderation, notices, and market page work end-to-end', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-cfg-e2e-'));
  const serverConfigFile = path.join(dir, 'server-config.properties');
  const marketPageFile = path.join(dir, 'market.html');
  const noticeFile = path.join(dir, 'server-notice.txt');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const users = new Map([
    ['alice', { username: 'alice', characterName: 'AliceBot', level: 20, coins: 100, banned: 0, isGm: 0, online: 1, botType: 1, gigas: 5000, botstract: 12 }],
    ['admin', { username: 'admin', characterName: 'AdminBot', level: 99, coins: 999, banned: 0, isGm: 1, online: 1, botType: 2, gigas: 88888, botstract: 50 }],
  ]);
  const channels = new Map([
    [1, { id: 1, name: 'Open 1', minlevel: 1, maxlevel: 255, players: 2, status: 1 }],
  ]);
  let nextChannelId = 2;

  const accountAdmin = createAccountAdmin({
    sqlRunner: async (sql) => {
      if (sql.startsWith('ALTER TABLE bout_users')) return '';
      if (sql.startsWith('SELECT u.username')) {
        return [...users.values()]
          .sort((a, b) => a.username.localeCompare(b.username))
          .map((r) => `${r.username}\t${r.characterName}\t${r.level}\t${r.coins}\t${r.banned}\t${r.isGm}\t${r.online}\t${r.botType}\t${r.gigas}\t${r.botstract}`)
          .join('\n') + '\n';
      }
      if (sql.startsWith('SELECT COUNT(*) FROM bout_users')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const uname = Buffer.from(hex, 'hex').toString('latin1').toLowerCase();
        return users.has(uname) ? '1\n' : '0\n';
      }
      if (sql.startsWith('INSERT INTO bout_users')) {
        const matches = [...sql.matchAll(/UNHEX\('([0-9a-f]+)'\)/gi)].map((m) => Buffer.from(m[1], 'hex').toString('latin1'));
        const coins = Number(/AS CHAR\),\s*(\d+),/.exec(sql)[1]);
        users.set(matches[0].toLowerCase(), {
          username: matches[0], characterName: '', level: 0, coins, banned: 0, isGm: 0, online: 0, botType: 0, gigas: 0, botstract: 0,
        });
        return '';
      }
      if (sql.startsWith('UPDATE bout_users SET banned')) {
        const val = Number(/banned\s*=\s*(\d)/i.exec(sql)[1]);
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const u = users.get(Buffer.from(hex, 'hex').toString('latin1').toLowerCase());
        u.banned = val;
        if (val) u.online = 0;
        return '';
      }
      if (sql.startsWith('UPDATE bout_users SET online = 0')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        users.get(Buffer.from(hex, 'hex').toString('latin1').toLowerCase()).online = 0;
        return '';
      }
      if (sql.startsWith('UPDATE bout_users SET coins')) {
        const val = Number(/coins\s*=\s*(\d+)/i.exec(sql)[1]);
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        users.get(Buffer.from(hex, 'hex').toString('latin1').toLowerCase()).coins = val;
        return '';
      }
      if (sql.startsWith('UPDATE bout_characters SET')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const u = users.get(Buffer.from(hex, 'hex').toString('latin1').toLowerCase());
        const g = /gigas\s*=\s*(\d+)/i.exec(sql);
        const lv = /level\s*=\s*(\d+)/i.exec(sql);
        const b = /botstract\s*=\s*(\d+)/i.exec(sql);
        if (g) u.gigas = Number(g[1]);
        if (lv) u.level = Number(lv[1]);
        if (b) u.botstract = Number(b[1]);
        return '';
      }
      if (sql.startsWith('SELECT COALESCE(is_gm')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const u = users.get(Buffer.from(hex, 'hex').toString('latin1').toLowerCase());
        return `${u?.isGm ?? 0}\n`;
      }
      if (sql.startsWith('SELECT id, name, minlevel')) {
        return [...channels.values()]
          .sort((a, b) => a.id - b.id)
          .map((c) => `${c.id}\t${c.name}\t${c.minlevel}\t${c.maxlevel}\t${c.players}\t${c.status}`)
          .join('\n') + '\n';
      }
      if (sql.startsWith('INSERT INTO bout_channels')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const name = Buffer.from(hex, 'hex').toString('latin1');
        const m = /AS CHAR\),\s*(\d+),\s*(\d+),\s*0,\s*(\d+)\)/.exec(sql);
        const id = nextChannelId++;
        channels.set(id, { id, name, minlevel: Number(m[1]), maxlevel: Number(m[2]), players: 0, status: Number(m[3]) });
        return '';
      }
      if (sql.startsWith('UPDATE bout_channels SET')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const name = Buffer.from(hex, 'hex').toString('latin1');
        const m = /minlevel = (\d+), maxlevel = (\d+), status = (\d+) WHERE id = (\d+)/.exec(sql);
        const id = Number(m[4]);
        const cur = channels.get(id);
        channels.set(id, { ...cur, name, minlevel: Number(m[1]), maxlevel: Number(m[2]), status: Number(m[3]) });
        return '';
      }
      if (sql.startsWith('DELETE FROM bout_channels')) {
        const id = Number(/id = (\d+)/.exec(sql)[1]);
        channels.delete(id);
        return '';
      }
      return '';
    },
  });

  const sessions = new ClientSessions({
    accountAdmin,
    serverConfigFile,
    loginFn: async ({ username }) => ({ ok: true, username }),
    discoverChannelsFn: async () => ({ channels: [{ slot: 0, name: 'Open 1', minLevel: 1, maxLevel: 255, players: 0 }] }),
  });
  const activeGame = new GameConnection({ serverConfigFile });
  activeGame.connected = true;
  activeGame.close = () => { activeGame.connected = false; };
  sessions.sessions.set('alice-tok', { token: 'alice-tok', username: 'alice', isGm: false, game: activeGame, touched: Date.now() });

  const server = await createApp({
    serverConfigFile,
    marketPageFile,
    noticeFile,
    accountAdmin,
    registerAccount: (input) => accountAdmin.register(input),
    sessions,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const reqJson = (method, p, body, hdrOrigin = origin) => fetch(origin + p, {
    method,
    headers: { Origin: hdrOrigin, 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  // 1. config.html structural contract
  const html = await (await fetch(origin + '/config.html')).text();
  assert.match(html, /Game Masters \(Admin Accounts\)/);
  assert.match(html, /role="tablist"/);
  assert.match(html, /hidden="until-found"/);
  assert.doesNotMatch(html, /name="(?:dropRate|boxesPerDrop|boxType)"/);
  for (const key of Object.keys(SERVER_CONFIG_DEFAULTS)) {
    assert.ok(html.includes(`data-sc="${key}"`), `config.html missing control for ${key}`);
  }

  // 2. /api/server-config GET + PUT + CSRF check
  const initCfg = await (await fetch(origin + '/api/server-config')).json();
  assert.deepEqual(initCfg.config, SERVER_CONFIG_DEFAULTS);
  assert.equal((await (await fetch(origin + '/api/net-config')).json()).serverConfig.lobbyMarketButtonEnabled, true);
  assert.equal((await reqJson('PUT', '/api/server-config', SERVER_CONFIG_DEFAULTS, 'https://evil.test')).status, 403);

  const lockedCfg = {
    ...SERVER_CONFIG_DEFAULTS,
    maintenanceMode: true,
    maintenanceMessage: 'Patching now!',
    registrationEnabled: true,
    lobbyMarketButtonEnabled: false,
    defaultStartingCoins: 0,
    allowCustomRegistrationCoins: false,
    shopGigasPriceMultiplier: 0.5,
  };
  assert.equal((await reqJson('PUT', '/api/server-config', lockedCfg)).status, 200);

  // /api/net-config reflects live shop multipliers and lobby Market toggle
  const netCfg = await (await fetch(origin + '/api/net-config')).json();
  assert.equal(netCfg.serverConfig.shopGigasPriceMultiplier, 0.5);
  assert.equal(netCfg.serverConfig.lobbyMarketButtonEnabled, false);

  // 3. Registration policy: allowCustomRegistrationCoins=false forces defaultStartingCoins (0)
  const regCfg = await (await fetch(origin + '/api/registration-config')).json();
  assert.equal(regCfg.allowCustomRegistrationCoins, false);
  const regRes = await reqJson('POST', '/api/register', { username: 'newguy', password: 'secret', coins: 999999 });
  assert.equal(regRes.status, 201);
  assert.equal((await regRes.json()).coins, 0);

  // Registration disabled -> 403
  assert.equal((await reqJson('PUT', '/api/server-config', { ...lockedCfg, registrationEnabled: false })).status, 200);
  const closedReg = await reqJson('POST', '/api/register', { username: 'blocked', password: 'secret' });
  assert.equal(closedReg.status, 403);

  // 4. Maintenance mode blocks non-GM logins, allows GM logins
  const aliceLogin = await (await reqJson('POST', '/api/client/login', { username: 'alice', password: 'pw' })).json();
  assert.equal(aliceLogin.login.ok, false);
  assert.equal(aliceLogin.login.status, 'maintenance');
  assert.equal(aliceLogin.login.message, 'Patching now!');

  const adminLogin = await (await reqJson('POST', '/api/client/login', { username: 'admin', password: 'pw' })).json();
  assert.equal(adminLogin.login.ok, true);
  assert.ok(adminLogin.token);

  // 5. Live server notice broadcast
  const noticeRes = await reqJson('POST', '/api/admin/notice', { message: '2x EXP live now!' });
  assert.equal(noticeRes.status, 200);
  const noticeBody = await noticeRes.json();
  assert.equal(noticeBody.delivered, 1);
  assert.equal(activeGame.messages.at(-1)?.text, '[Notice] 2x EXP live now!');
  assert.match(await fs.readFile(noticeFile, 'utf8'), /^\d+\t2x EXP live now!\n$/);

  // 6. Account moderation: edit wallet/level, ban + session eviction, clear-online
  const updRes = await reqJson('PUT', '/api/admin/accounts/update', { username: 'alice', coins: 350, gigas: 12345, level: 42, botstract: 77 });
  assert.equal(updRes.status, 200);
  assert.equal(users.get('alice').coins, 350);
  assert.equal(users.get('alice').gigas, 12345);
  assert.equal(users.get('alice').level, 42);
  assert.equal(users.get('alice').botstract, 77);

  const banRes = await reqJson('PUT', '/api/admin/accounts/ban', { username: 'alice', banned: true });
  assert.equal(banRes.status, 200);
  assert.equal(users.get('alice').banned, 1);
  assert.equal(sessions.sessions.has('alice-tok'), false, 'banning evicts active browser session');
  assert.match(sessions.evictionReason('alice-tok') ?? '', /banned/i);

  const clrRes = await reqJson('PUT', '/api/admin/accounts/clear-online', { username: 'admin' });
  assert.equal(clrRes.status, 200);
  assert.equal(users.get('admin').online, 0);

  // 7. Channels CRUD + last-enabled-channel guard
  assert.equal((await reqJson('DELETE', '/api/admin/channels', { id: 1 })).status, 400);
  const addCh = await reqJson('POST', '/api/admin/channels', { name: 'Elite 30+', minlevel: 30, maxlevel: 125, status: 1 });
  assert.equal(addCh.status, 201);
  const addedCh = (await addCh.json()).channel;
  assert.equal(addedCh.name, 'Elite 30+');

  const updCh = await reqJson('PUT', '/api/admin/channels', { id: addedCh.id, name: 'Pro 50+', minlevel: 50, maxlevel: 125, status: 1 });
  assert.equal(updCh.status, 200);
  const listCh = await (await fetch(origin + '/api/admin/channels')).json();
  assert.equal(listCh.channels.length, 2);
  assert.equal(listCh.channels[1].name, 'Pro 50+');

  assert.equal((await reqJson('DELETE', '/api/admin/channels', { id: addedCh.id })).status, 200);

  // 8. Market Board webpage editor
  const mktDefault = await (await fetch(origin + '/market.html')).text();
  assert.match(mktDefault, /BOTS Market Board/);
  const mktSave = await reqJson('PUT', '/api/market-page', { html: '<h1>Custom Market</h1>' });
  assert.equal(mktSave.status, 200);
  assert.equal(await (await fetch(origin + '/market.html')).text(), '<h1>Custom Market</h1>');
});

test('GameConnection honors live sectorLevelGate override (enforce vs bypass vs inherit)', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-gate-cfg-'));
  const file = path.join(dir, 'server-config.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const prevEnv = process.env.BOTS_SECTOR_IGNORE_LEVEL;
  try {
    process.env.BOTS_SECTOR_IGNORE_LEVEL = '1';
    await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, sectorLevelGate: 'enforce' }, file);
    const conn = new GameConnection({ serverConfigFile: file });
    conn.character = { name: 'LowBot', level: 1, type: 1 };
    conn.room = { number: 1, rule: 2, map: 0, ownSlot: 0, players: [{ slot: 0, host: true, ready: true }] };
    await assert.rejects(conn.selectMap(3), (err) => err.code === 'LEVEL_RESTRICTED');

    process.env.BOTS_SECTOR_IGNORE_LEVEL = '0';
    await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, sectorLevelGate: 'bypass' }, file);
    assert.equal(conn.isSectorLevelGateBypassed(), true);
  } finally {
    if (prevEnv === undefined) delete process.env.BOTS_SECTOR_IGNORE_LEVEL;
    else process.env.BOTS_SECTOR_IGNORE_LEVEL = prevEnv;
  }
});

test('ServerMatchRoom applies serverConfig timer and enemy HP multipliers', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 901,
    run: 1,
    rule: 2,
    mapWireId: 0,
    matchSeed: 123,
    timeLimitOverride: '',
    serverConfig: { ...SERVER_CONFIG_DEFAULTS, sectorTimeLimitSeconds: 180, enemyHpMultiplier: 2 },
    slots: [{ slot: 0, host: true, name: 'Pilot', type: 1, level: 1, position: 0x70 }],
  });
  await room.init();
  try {
    assert.equal(room.matchLimitMs, 180000);
    const baseline = new ServerMatchRoom({
      roomNumber: 902,
      run: 1,
      rule: 2,
      mapWireId: 0,
      matchSeed: 123,
      timeLimitOverride: '',
      serverConfig: SERVER_CONFIG_DEFAULTS,
      slots: [{ slot: 0, host: true, name: 'Pilot', type: 1, level: 1, position: 0x70 }],
    });
    await baseline.init();
    try {
      const scaledEnemy = room.combat.enemies.find((e) => e.id < 128 && e.maxHp > 0);
      const baseEnemy = baseline.combat.enemies.find((e) => e.id === scaledEnemy.id);
      assert.equal(scaledEnemy.maxHp, baseEnemy.maxHp * 2);
      assert.equal(scaledEnemy.hp, baseEnemy.hp * 2);
    } finally {
      baseline.stop();
    }
  } finally {
    room.stop();
  }
});

test('client.js wires lobbyMarketButtonEnabled to the lobby TradeBoard button', async () => {
  const clientSrc = await fs.readFile(new URL('../src/client.js', import.meta.url), 'utf8');
  assert.match(clientSrc, /function openTradeBoardPage\(\)\{\s*if\(netConfig\?\.serverConfig\?\.lobbyMarketButtonEnabled===false\)return;/);
  assert.match(clientSrc, /function refreshNetConfigForLobby\(\)/);
  assert.match(clientSrc, /spec\.name==='TradeBoard'\)\{callback=openTradeBoardPage;disabled=netConfig\?\.serverConfig\?\.lobbyMarketButtonEnabled===false;\}/);
  assert.match(clientSrc, /if\(btn&&\['TradeBoard','이벤트URL','Trade','Gift','Memo'\]\.includes\(spec\.name\)\)btn\.dataset\.lobbyButton=spec\.name;/);
  assert.match(clientSrc, /if\(prevScreen!=='lobby'\)refreshNetConfigForLobby\(\);/);
});
