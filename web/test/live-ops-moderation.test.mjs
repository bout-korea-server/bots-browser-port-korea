import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { createAccountAdmin } from '../server/account-admin.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { VALID_SHOP_ITEM_IDS } from '../server/shop-overrides.mjs';
import { MCP_TOOLS, createBotsAdminMcp } from '../mcp/bots-admin-mcp.mjs';

function makeMockDb() {
  const users = new Map([
    ['alice', { username: 'alice', characterName: 'AliceBot', level: 25, coins: 100, banned: 0, banUntil: 0, muteUntil: 0, isGm: 0, online: 1, botType: 1, gigas: 5000, botstract: 12 }],
    ['bob', { username: 'bob', characterName: 'BobBot', level: 30, coins: 50, banned: 0, banUntil: 0, muteUntil: 0, isGm: 0, online: 0, botType: 2, gigas: 2000, botstract: 5 }],
  ]);
  const characters = new Map([
    ['alice', {
      username: 'alice', name: 'AliceBot', bot: 1, level: 25, gigas: 5000, botstract: 12,
      equip: [1210101, 1120101, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    }],
    ['bob', {
      username: 'bob', name: 'BobBot', bot: 2, level: 30, gigas: 2000, botstract: 5,
      equip: Array(19).fill(0),
    }],
  ]);
  const inventories = new Map([
    ['alicebot', [1110100, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ]);
  const stashes = new Map([
    ['alicebot', { count: 2, items: [1110100, 0, 0, 1120101, ...Array(46).fill(0)] }],
  ]);
  const guilds = new Map([
    [1, { id: 1, name: 'IronSquad', master: 'AliceBot', createdAt: '2026-01-01', maxMembers: 10, itemBonusMembers: 0, points: 100, notice: 'Welcome!' }],
  ]);
  const guildMembers = new Map([
    [1, [{ name: 'AliceBot', points: 60 }, { name: 'BobBot', points: 40 }]],
  ]);
  const guildRequests = new Map([
    [1, [{ name: 'CharlieBot', level: 10 }]],
  ]);

  const unhex = (sql, idx = 0) => {
    const matches = [...sql.matchAll(/UNHEX\('([0-9a-f]*)'\)/gi)];
    if (!matches[idx]) return '';
    return Buffer.from(matches[idx][1], 'hex').toString('latin1');
  };

  const sqlRunner = async (sql) => {
    if (sql.startsWith('ALTER TABLE bout_users')) return '';
    if (sql.startsWith('SELECT u.username')) {
      return [...users.values()]
        .sort((a, b) => a.username.localeCompare(b.username))
        .map((r) => `${r.username}\t${r.characterName}\t${r.level}\t${r.coins}\t${r.banned}\t${r.isGm}\t${r.online}\t${r.botType}\t${r.gigas}\t${r.botstract}\t${r.banUntil}\t${r.muteUntil}`)
        .join('\n') + '\n';
    }
    if (sql.startsWith('SELECT COUNT(*) FROM bout_users')) {
      return users.has(unhex(sql).toLowerCase()) ? '1\n' : '0\n';
    }
    if (sql.startsWith('UPDATE bout_users SET banned')) {
      const u = users.get(unhex(sql).toLowerCase());
      u.banned = Number(/banned\s*=\s*(\d)/i.exec(sql)[1]);
      const bu = /ban_until\s*=\s*(-?\d+)/i.exec(sql);
      if (bu) u.banUntil = Number(bu[1]);
      if (u.banned) u.online = 0;
      return '';
    }
    if (sql.startsWith('UPDATE bout_users SET mute_until')) {
      const u = users.get(unhex(sql).toLowerCase());
      u.muteUntil = Number(/mute_until\s*=\s*(-?\d+)/i.exec(sql)[1]);
      return '';
    }
    if (sql.startsWith('UPDATE bout_users SET online = 0')) {
      const u = users.get(unhex(sql).toLowerCase());
      if (u) u.online = 0;
      return '';
    }
    if (sql.startsWith('SELECT banned, COALESCE(ban_until')) {
      const u = users.get(unhex(sql).toLowerCase());
      return u ? `${u.banned}\t${u.banUntil}\n` : '';
    }
    if (sql.startsWith('SELECT COALESCE(mute_until')) {
      const u = users.get(unhex(sql).toLowerCase());
      return `${u?.muteUntil ?? 0}\n`;
    }
    if (sql.startsWith('SELECT COALESCE(is_gm')) {
      const u = users.get(unhex(sql).toLowerCase());
      return `${u?.isGm ?? 0}\n`;
    }
    if (sql.startsWith('SELECT name, bot, level, gigas, botstract,')) {
      const c = characters.get(unhex(sql).toLowerCase());
      if (!c) return '';
      return [c.name, c.bot, c.level, c.gigas, c.botstract, ...c.equip].join('\t') + '\n';
    }
    if (sql.startsWith('SELECT item1, item2')) {
      const slots = inventories.get(unhex(sql).toLowerCase());
      return slots ? slots.join('\t') + '\n' : '';
    }
    if (sql.startsWith('SELECT COUNT(*) FROM bout_inventory')) {
      return inventories.has(unhex(sql).toLowerCase()) ? '1\n' : '0\n';
    }
    if (sql.startsWith('INSERT INTO bout_inventory')) {
      inventories.set(unhex(sql).toLowerCase(), Array(10).fill(0));
      return '';
    }
    if (sql.startsWith('UPDATE bout_inventory SET item')) {
      const m = /SET item(\d+) = (\d+)/.exec(sql);
      const key = unhex(sql).toLowerCase();
      const slots = inventories.get(key) ?? Array(10).fill(0);
      slots[Number(m[1]) - 1] = Number(m[2]);
      inventories.set(key, slots);
      return '';
    }
    if (sql.startsWith('SELECT count, items FROM bout_stash')) {
      const st = stashes.get(unhex(sql).toLowerCase());
      return st ? `${st.count}\t${st.items.join(',')}\n` : '';
    }
    if (sql.startsWith('SELECT id, name, master, created_at')) {
      return [...guilds.values()]
        .sort((a, b) => a.id - b.id)
        .map((g) => `${g.id}\t${g.name}\t${g.master}\t${g.createdAt}\t${g.maxMembers}\t${g.itemBonusMembers}\t${g.points}\t${g.notice}`)
        .join('\n') + (guilds.size ? '\n' : '');
    }
    if (sql.startsWith('SELECT guild_id, name, points FROM bout_guild_members')) {
      const lines = [];
      for (const [gid, members] of guildMembers.entries()) {
        for (const m of members) lines.push(`${gid}\t${m.name}\t${m.points}`);
      }
      return lines.length ? lines.join('\n') + '\n' : '';
    }
    if (sql.startsWith('UPDATE bout_guilds SET')) {
      const id = Number(/WHERE id = (\d+)/.exec(sql)[1]);
      const g = guilds.get(id);
      const nm = /notice = CAST\(UNHEX\('([0-9a-f]*)'\)/i.exec(sql);
      if (nm) g.notice = Buffer.from(nm[1], 'hex').toString('latin1');
      const ms = /master = CAST\(UNHEX\('([0-9a-f]*)'\)/i.exec(sql);
      if (ms) g.master = Buffer.from(ms[1], 'hex').toString('latin1');
      const pt = /points = (\d+)/i.exec(sql);
      if (pt) g.points = Number(pt[1]);
      const mm = /max_members = (\d+)/i.exec(sql);
      if (mm) g.maxMembers = Number(mm[1]);
      return '';
    }
    if (sql.startsWith('DELETE FROM bout_guild_requests')) {
      guildRequests.delete(Number(/guild_id = (\d+)/.exec(sql)[1]));
      return '';
    }
    if (sql.startsWith('DELETE FROM bout_guild_members')) {
      guildMembers.delete(Number(/guild_id = (\d+)/.exec(sql)[1]));
      return '';
    }
    if (sql.startsWith('DELETE FROM bout_guilds')) {
      guilds.delete(Number(/id = (\d+)/.exec(sql)[1]));
      return '';
    }
    return '';
  };

  return { users, characters, inventories, stashes, guilds, guildMembers, guildRequests, sqlRunner };
}

test('Phase 4: live monitor, force kick, close room, and MCP bots_get_live_status', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-p4-live-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const db = makeMockDb();
  const accountAdmin = createAccountAdmin({ sqlRunner: db.sqlRunner });
  const sessions = new ClientSessions({
    accountAdmin,
    serverConfigFile: path.join(dir, 'server-config.properties'),
    loginFn: async ({ username }) => ({ ok: true, username }),
    discoverChannelsFn: async () => ({ channels: [{ slot: 0, name: 'Open 1', minLevel: 1, maxLevel: 255, players: 0 }] }),
  });

  const aliceGame = new GameConnection({ serverConfigFile: path.join(dir, 'server-config.properties') });
  aliceGame.connected = true;
  aliceGame.ready = true;
  aliceGame.character = { name: 'AliceBot', level: 25 };
  aliceGame.room = { number: 7, name: 'Boss Run', rule: 2 };
  aliceGame.sector = { run: 1, phase: 'playing', map: 0 };
  aliceGame.close = () => { aliceGame.connected = false; };
  sessions.sessions.set('alice-tok', { token: 'alice-tok', username: 'alice', isGm: false, muteUntil: 0, channelSlot: 0, game: aliceGame, touched: Date.now() });

  const server = await createApp({
    serverConfigFile: path.join(dir, 'server-config.properties'),
    backupsDir: path.join(dir, 'backups'),
    accountAdmin,
    sessions,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  let stopped = false;
  server.matchAuthority.rooms.set(7, {
    run: 1,
    rule: 2,
    mapWireId: 0,
    phase: 'playing',
    elapsedSec: 12.34,
    matchRemainingMs: 180_000,
    ended: false,
    players: new Map([[0, { slot: 0, name: 'AliceBot', hp: 900, maxHp: 1000, dead: false, disconnected: false, kills: 3 }]]),
    combat: { enemies: [{ id: 0, hp: 50, dead: false }, { id: 1, hp: 0, dead: true }] },
    stop() { stopped = true; this.ended = true; },
  });

  const liveRes = await fetch(origin + '/api/admin/live');
  assert.equal(liveRes.status, 200);
  const live = await liveRes.json();
  assert.equal(live.sessionCount, 1);
  assert.equal(live.activeMatchCount, 1);
  assert.equal(live.sessions[0].username, 'alice');
  assert.equal(live.sessions[0].screen, 'match');
  assert.equal(live.activeMatches[0].roomNumber, 7);
  assert.equal(live.activeMatches[0].enemiesAlive, 1);
  assert.equal(live.activeMatches[0].enemiesTotal, 2);

  // MCP tool integration
  assert.ok(MCP_TOOLS.some((tool) => tool.name === 'bots_get_live_status'));
  const mcp = createBotsAdminMcp({ baseUrl: origin });
  const mcpLive = await mcp.callTool('bots_get_live_status');
  assert.equal(mcpLive.activeMatchCount, 1);

  // Force close room
  const closeRes = await fetch(origin + '/api/admin/live/close-room', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomNumber: 7, reason: 'Maintenance restart' }),
  });
  assert.equal(closeRes.status, 200);
  const closeBody = await closeRes.json();
  assert.equal(closeBody.closed, true);
  assert.equal(closeBody.affectedPlayers.length, 1);
  assert.equal(stopped, true);
  assert.equal(aliceGame.room, null);
  assert.equal(aliceGame.lastRoomEvent?.type, 'admin-closed');
  assert.equal(server.matchAuthority.rooms.size, 0);

  // Second close returns 404
  const closeAgain = await fetch(origin + '/api/admin/live/close-room', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ roomNumber: 7 }),
  });
  assert.equal(closeAgain.status, 404);

  // Force kick
  const kickRes = await fetch(origin + '/api/admin/live/kick', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice' }),
  });
  assert.equal(kickRes.status, 200);
  const kickBody = await kickRes.json();
  assert.equal(kickBody.kicked, true);
  assert.equal(kickBody.evictedCount, 1);
  assert.equal(sessions.sessions.size, 0);
  assert.equal(db.users.get('alice').online, 0);
});

test('Phase 4: timed ban auto-expiry and chat mute enforcement', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-p4-mod-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const db = makeMockDb();
  const accountAdmin = createAccountAdmin({ sqlRunner: db.sqlRunner });
  const sessions = new ClientSessions({
    accountAdmin,
    serverConfigFile: path.join(dir, 'server-config.properties'),
    loginFn: async ({ username }) => {
      const u = db.users.get(username.toLowerCase());
      if (u?.banned) return { ok: false, status: 'banned' };
      return { ok: true, username };
    },
    discoverChannelsFn: async () => ({ channels: [{ slot: 0, name: 'Open 1', minLevel: 1, maxLevel: 255, players: 0 }] }),
  });
  const server = await createApp({
    serverConfigFile: path.join(dir, 'server-config.properties'),
    backupsDir: path.join(dir, 'backups'),
    accountAdmin,
    sessions,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const reqJson = (method, p, body) => fetch(origin + p, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  // Timed ban (10 minutes)
  const banRes = await reqJson('PUT', '/api/admin/accounts/ban', { username: 'bob', banned: true, durationMinutes: 10 });
  assert.equal(banRes.status, 200);
  const banBody = await banRes.json();
  assert.equal(banBody.account.banned, true);
  assert.ok(banBody.account.banUntil > Date.now() + 9 * 60_000);

  // Active timed ban blocks login
  const denied = await sessions.login('bob', 'secret');
  assert.equal(denied.login.ok, false);

  // Expire timed ban and verify auto-unban on login
  db.users.get('bob').banUntil = Date.now() - 1000;
  const allowed = await sessions.login('bob', 'secret');
  assert.equal(allowed.login.ok, true);
  assert.equal(db.users.get('bob').banned, 0);
  assert.equal(db.users.get('bob').banUntil, 0);

  // Permanent mute blocks chat with 403
  const bobGame = new GameConnection({ serverConfigFile: path.join(dir, 'server-config.properties') });
  bobGame.connected = true;
  bobGame.ready = true;
  bobGame.character = { name: 'BobBot', level: 30 };
  bobGame.chat = () => null;
  bobGame.close = () => { bobGame.connected = false; };
  sessions.sessions.get(allowed.token).game = bobGame;

  const muteRes = await reqJson('PUT', '/api/admin/accounts/mute', { username: 'bob', muted: true });
  assert.equal(muteRes.status, 200);
  const muteBody = await muteRes.json();
  assert.equal(muteBody.account.muteUntil, -1);

  const chatBlocked = await fetch(origin + '/api/client/chat', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', Authorization: `Bearer ${allowed.token}` },
    body: JSON.stringify({ message: 'hello' }),
  });
  assert.equal(chatBlocked.status, 403);
  const chatBlockedBody = await chatBlocked.json();
  assert.equal(chatBlockedBody.code, 'MUTED');

  // Timed mute expired automatically allows chat
  sessions.setUsernameMuted('bob', Date.now() - 500);
  const chatOk = await fetch(origin + '/api/client/chat', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json', Authorization: `Bearer ${allowed.token}` },
    body: JSON.stringify({ message: 'hello again' }),
  });
  assert.equal(chatOk.status, 200);
  assert.equal(sessions.sessions.get(allowed.token).muteUntil, 0);
});

test('Phase 4: inventory inspector/editor and guild moderation', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-p4-inv-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const db = makeMockDb();
  const accountAdmin = createAccountAdmin({ sqlRunner: db.sqlRunner });
  const server = await createApp({
    serverConfigFile: path.join(dir, 'server-config.properties'),
    backupsDir: path.join(dir, 'backups'),
    accountAdmin,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  const reqJson = (method, p, body) => fetch(origin + p, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  // Inventory read
  const invRes = await fetch(origin + '/api/admin/accounts/inventory?username=alice');
  assert.equal(invRes.status, 200);
  const inv = await invRes.json();
  assert.equal(inv.characterName, 'AliceBot');
  assert.equal(inv.equipped.equiphead.itemId, 1210101);
  assert.equal(inv.inventory.length, 10);
  assert.equal(inv.inventory[0].itemId, 1110100);
  assert.equal(inv.stash.count, 2);
  assert.equal(inv.stash.items.length, 2);

  // Reject invalid item ID
  const badGrant = await reqJson('PUT', '/api/admin/accounts/inventory', { username: 'alice', action: 'grant', itemId: 99999999 });
  assert.equal(badGrant.status, 400);

  // Grant valid item into first empty slot (slot 2)
  const validItemId = [...VALID_SHOP_ITEM_IDS].find((id) => id !== 1110100);
  const grantRes = await reqJson('PUT', '/api/admin/accounts/inventory', { username: 'alice', action: 'grant', itemId: validItemId });
  assert.equal(grantRes.status, 200);
  const afterGrant = await grantRes.json();
  assert.equal(afterGrant.inventory[1].itemId, validItemId);

  // Remove slot 1
  const rmRes = await reqJson('PUT', '/api/admin/accounts/inventory', { username: 'alice', action: 'remove', slot: 1 });
  assert.equal(rmRes.status, 200);
  const afterRm = await rmRes.json();
  assert.equal(afterRm.inventory[0].itemId, 0);

  // Guild list
  const guildsRes = await fetch(origin + '/api/admin/guilds');
  assert.equal(guildsRes.status, 200);
  const { guilds } = await guildsRes.json();
  assert.equal(guilds.length, 1);
  assert.equal(guilds[0].name, 'IronSquad');
  assert.equal(guilds[0].memberCount, 2);

  // Reject non-member master transfer
  const badMaster = await reqJson('PUT', '/api/admin/guilds', { id: 1, master: 'StrangerBot' });
  assert.equal(badMaster.status, 400);

  // Valid update + master transfer
  const updRes = await reqJson('PUT', '/api/admin/guilds', { id: 1, master: 'BobBot', notice: 'Updated!', points: 250, maxMembers: 15 });
  assert.equal(updRes.status, 200);
  const { guild } = await updRes.json();
  assert.equal(guild.master, 'BobBot');
  assert.equal(guild.notice, 'Updated!');
  assert.equal(guild.points, 250);
  assert.equal(guild.maxMembers, 15);

  // Disband guild
  const delRes = await reqJson('DELETE', '/api/admin/guilds', { id: 1 });
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.equal(delBody.disbanded, true);
  assert.equal(db.guilds.size, 0);
  assert.equal(db.guildMembers.size, 0);
  assert.equal(db.guildRequests.size, 0);
});

test('Phase 4: 1-click MariaDB backups, traversal protection, schema, and Tab 8 UI contract', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-p4-bak-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const backupsDir = path.join(dir, 'backups');
  const db = makeMockDb();
  const accountAdmin = createAccountAdmin({
    sqlRunner: db.sqlRunner,
    dumpRunner: async ({ database }) => `-- Dump of ${database}\nSELECT 1;\n`,
  });
  const server = await createApp({
    serverConfigFile: path.join(dir, 'server-config.properties'),
    backupsDir,
    accountAdmin,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  // Create backup
  const createRes = await fetch(origin + '/api/admin/backups', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });
  assert.equal(createRes.status, 201);
  const { backup } = await createRes.json();
  assert.match(backup.filename, /^bots-db-\d{8}-\d{6}/);
  assert.ok(backup.sizeBytes > 0);

  // List backups
  const listRes = await fetch(origin + '/api/admin/backups');
  assert.equal(listRes.status, 200);
  const { backups } = await listRes.json();
  assert.equal(backups.length, 1);
  assert.equal(backups[0].filename, backup.filename);

  // Download backup
  const dlRes = await fetch(origin + '/api/admin/backups/' + encodeURIComponent(backup.filename));
  assert.equal(dlRes.status, 200);
  assert.match(dlRes.headers.get('content-type') ?? '', /application\/sql/);
  assert.match(dlRes.headers.get('content-disposition') ?? '', /attachment/);
  assert.match(await dlRes.text(), /-- Dump of/);

  // Block path traversal
  const badDl = await fetch(origin + '/api/admin/backups/..%2Fsecret.sql');
  assert.equal(badDl.status, 400);

  // Schema documents Phase 4 endpoints
  const schema = await (await fetch(origin + '/api/admin/schema')).json();
  for (const key of ['liveStatus', 'liveKick', 'liveCloseRoom', 'accountMute', 'accountInventory', 'guilds', 'backups', 'backupDownload']) {
    assert.ok(schema.endpoints[key], `Missing schema endpoint: ${key}`);
  }

  // config.html structural contract for Tab 8 and preserved panels
  const html = await (await fetch(origin + '/config.html')).text();
  for (const id of ['tab-ops', 'panel-ops', 'live-ops-panel', 'guilds-panel', 'backups-panel', 'telemetry-panel', 'events-panel', 'mass-reward-panel']) {
    assert.match(html, new RegExp(`id="${id}"`), `Missing #${id} in config.html`);
  }
});
