import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import { containedPath, createApp } from '../server.mjs';
import { ModuleHost } from '../server/modules/host.mjs';
import { BUILTIN_MODULES } from '../server/modules/builtins.mjs';
import { AccountError, buildCheckAndInsertSql, createAccountAdmin, isHashedPassword, validateRegistrationInput, verifyPassword } from '../server/account-admin.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { selectNewerClientState } from '../src/match-socket.js';

test('asset paths remain inside the declared root', () => {
  const root = path.resolve('fixture');
  assert.equal(containedPath(root, 'data/ui/example.tga'), path.join(root, 'data/ui/example.tga'));
  for (const candidate of ['../server/install.sql', 'data/../../server/install.sql', '..\\Server\\install.sql', 'C:\\Windows\\win.ini', '/outside', '', 'data\0file']) assert.throws(() => containedPath(root, candidate), candidate);
});

test('local HTTP serves audio routes (compressed MP3 fallback) with valid audio MIME type', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const url of ['/sound/bgm_login.wav', '/audio/login.wav', '/sound/hs_basic_walk.wav', '/sound/ui_001.wav']) {
      const response = await fetch(origin + url);
      assert.equal(response.status, 200, url);
      const ct = response.headers.get('content-type');
      assert.ok(ct === 'audio/mpeg' || ct === 'audio/wav', `${url} content-type=${ct}`);
      assert.ok(Number(response.headers.get('content-length')) > 44, url);
      const bytes = Buffer.from(await response.arrayBuffer());
      assert.ok(bytes.length > 44, url);
    }
    assert.equal((await fetch(`${origin}/sound/missing.wav`)).status, 404);
    assert.equal((await fetch(`${origin}/sound/..%2Fserver.mjs`)).status, 400);
  } finally { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); }
});

test('local HTTP serves recovered assets while rejecting private files and foreign hosts', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const html = await fetch(origin);
    assert.equal(html.status, 200);
    const htmlText = await html.text();
    assert.match(htmlText, /BOTS/);
    assert.doesNotMatch(htmlText, /Asset laboratory|href="\/lab"/);
    assert.equal((await fetch(`${origin}/lab`)).status, 404);
    assert.equal((await fetch(`${origin}/inspector`)).status, 404);
    assert.equal((await fetch(`${origin}/index.html`)).status, 404);
    assert.equal((await fetch(`${origin}/api/catalog`)).status, 404);
    assert.equal((await fetch(`${origin}/assets/fonts/courbd.ttf`)).status, 404);
    assert.equal((await fetch(`${origin}/courbd.ttf`)).status, 404);
    const texture = await fetch(`${origin}/asset?path=${encodeURIComponent('data/models/shadow.tga')}`);
    assert.equal(texture.status, 200);
    assert.ok(Number(texture.headers.get('content-length')) > 0);
    // FUN_004b5d50 loads flags-2 stage-1 map textures with suffix 1 (3).
    const stageOne = await fetch(`${origin}/asset?path=${encodeURIComponent('data/maps/planet12_dun01/0000.oc1')}`);
    assert.equal(stageOne.status, 200);
    assert.equal((await fetch(`${origin}/asset?path=${encodeURIComponent('data/maps/planet12_dun01/0000.oc3')}`)).status, 200);
    assert.equal((await fetch(`${origin}/asset?path=${encodeURIComponent('data/maps/planet11_dun01/0010.vb0')}`)).status, 200);
    assert.equal((await fetch(`${origin}/asset?path=${encodeURIComponent('data/maps/planet11_dun01/0010.val')}`)).status, 403);
    assert.equal((await fetch(`${origin}/asset?path=${encodeURIComponent('data/maps/planet12_dun01/0000.obj')}`)).status, 403);
    assert.equal((await fetch(`${origin}/asset?path=../server/install.sql`)).status, 403);
    assert.equal((await fetch(`${origin}/asset?path=data/../../server/install.sql.tga`)).status, 400);
    assert.equal((await fetch(`${origin}/package.json`)).status, 404);
    assert.equal((await fetch(`${origin}/api/mesh?name=../server.mjs`)).status, 400);
    const foreignHostStatus = await new Promise((resolve, reject) => { const request = http.get(origin, { headers: { Host: 'attacker.example' } }, response => { response.resume(); resolve(response.statusCode); }); request.on('error', reject); });
    assert.equal(foreignHostStatus, 403);
    assert.equal((await fetch(origin, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${origin}/api/login`, { method: 'POST', headers: { Origin: 'http://attacker.example', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
    assert.equal((await fetch(`${origin}/api/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{"username":"invalid-name","password":"x","format":"ohka"}' })).status, 400);
    const mesh = await (await fetch(`${origin}/api/mesh?name=${encodeURIComponent('sector-hs.json')}`)).json();
    assert.ok(mesh.meshes.length);
    assert.ok(mesh.meshes.some(m => m.positions.length));
  } finally { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); }
});

test('/register.html, /api/register, and account-admin register accounts into an isolated store and support subsequent login', async () => {
  assert.throws(() => validateRegistrationInput({ username: 'a', password: 'pw' }), AccountError);
  assert.throws(() => validateRegistrationInput({ username: 'valid_user', password: 'x' }), AccountError);
  const cleaned = validateRegistrationInput({ username: 'Player_2', password: 'pw! \' -- 1', coins: 250 });
  assert.equal(cleaned.username, 'Player_2');
  const { checkSql, insertSql } = buildCheckAndInsertSql(cleaned);
  assert.match(checkSql, /UNHEX\('506c617965725f32'\)/i);
  assert.match(insertSql, /INSERT INTO bout_users/i);
  const insertHexes = [...insertSql.matchAll(/UNHEX\('([0-9a-f]+)'\)/gi)].map(m => Buffer.from(m[1], 'hex').toString('latin1'));
  assert.ok(isHashedPassword(insertHexes[1]), 'buildCheckAndInsertSql must hash password');
  assert.equal(verifyPassword(cleaned.password, insertHexes[1]), true);
  assert.equal(verifyPassword('wrong-password', insertHexes[1]), false);

  const accounts = new Map([['andreww', { password: 'test', coins: 0 }]]);
  const queries = [];
  const admin = createAccountAdmin({
    sqlRunner: async (sql) => {
      queries.push(sql);
      if (sql.startsWith('SELECT COUNT')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const uname = Buffer.from(hex, 'hex').toString('latin1').toLowerCase();
        return accounts.has(uname) ? '1\n' : '0\n';
      }
      if (sql.startsWith('INSERT INTO bout_users')) {
        const hexes = [...sql.matchAll(/UNHEX\('([0-9a-f]+)'\)/gi)].map(m => Buffer.from(m[1], 'hex').toString('latin1'));
        const coinsMatch = /,\s*(\d+),\s*0,\s*0,/.exec(sql);
        accounts.set(hexes[0].toLowerCase(), { username: hexes[0], password: hexes[1], coins: coinsMatch ? Number(coinsMatch[1]) : 0 });
      }
      return '';
    },
  });

  const fakeSessions = {
    async login(username, password) {
      const acct = accounts.get(String(username).toLowerCase());
      if (!acct || !verifyPassword(password, acct.password)) return { ok: false, status: 'incorrect-password' };
      return { token: 'a'.repeat(64), ok: true, login: { ok: true }, state: { authenticated: true, username: acct.username, coins: acct.coins } };
    },
    state: () => ({}),
    logout: () => {},
    close: () => {},
  };

  const server = await createApp({
    registerAccount: (input) => admin.register(input),
    sessions: fakeSessions,
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(`${origin}/register.html`);
    assert.equal(page.status, 200);
    const pageText = await page.text();
    assert.match(pageText, /Create Account/);
    assert.doesNotMatch(pageText, /\/config\.html/);

    const badDup = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'andreww', password: 'secret' }),
    });
    assert.equal(badDup.status, 409);

    const created = await fetch(`${origin}/api/register`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Player_2', password: 'secret2', coins: 250 }),
    });
    assert.equal(created.status, 201);
    const createdJson = await created.json();
    assert.equal(createdJson.created, true);
    assert.equal(createdJson.username, 'Player_2');
    assert.equal(createdJson.coins, 0);
    assert.ok(isHashedPassword(accounts.get('player_2').password));

    const loggedIn = await fetch(`${origin}/api/client/login`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'Player_2', password: 'secret2' }),
    });
    assert.equal(loggedIn.status, 200);
    const loginJson = await loggedIn.json();
    assert.equal(loginJson.ok, true);
    assert.equal(loginJson.state.username, 'Player_2');
    assert.ok(queries.some(q => q.includes('INSERT INTO bout_users')));
  } finally { server.closeAllConnections?.(); await new Promise(resolve => server.close(resolve)); }
});

test('config.html GM account admin APIs, remote GM debug-cheats/adjust gating, and GM chat work end-to-end', async () => {
  const db = new Map([
    ['regular', { username: 'regular', characterName: 'RegBot', level: 5, coins: 0, banned: 0, isGm: 0, online: 1 }],
    ['gamemaster', { username: 'gamemaster', characterName: 'GmBot', level: 99, coins: 100, banned: 0, isGm: 1, online: 1 }],
  ]);
  const accountAdmin = createAccountAdmin({
    sqlRunner: async (sql) => {
      if (sql.startsWith('ALTER TABLE bout_users')) return '';
      if (sql.startsWith('SELECT u.username')) {
        return [...db.values()]
          .sort((a, b) => a.username.localeCompare(b.username))
          .map(r => `${r.username}\t${r.characterName}\t${r.level}\t${r.coins}\t${r.banned}\t${r.isGm}\t${r.online}`)
          .join('\n') + '\n';
      }
      if (sql.startsWith('SELECT COUNT(*)')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const uname = Buffer.from(hex, 'hex').toString('latin1').toLowerCase();
        return db.has(uname) ? '1\n' : '0\n';
      }
      if (sql.startsWith('UPDATE bout_users SET is_gm')) {
        const val = Number(/is_gm\s*=\s*(\d)/i.exec(sql)[1]);
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const uname = Buffer.from(hex, 'hex').toString('latin1').toLowerCase();
        db.get(uname).isGm = val;
        return '';
      }
      if (sql.startsWith('SELECT COALESCE(is_gm')) {
        const hex = /UNHEX\('([0-9a-f]+)'\)/i.exec(sql)[1];
        const uname = Buffer.from(hex, 'hex').toString('latin1').toLowerCase();
        return `${db.get(uname)?.isGm ?? 0}\n`;
      }
      return '';
    },
  });

  const sessionsMap = new Map([
    ['tok-reg', { token: 'tok-reg', username: 'regular', isGm: false, debugCheats: { infiniteHp: false, oneHitKill: false }, game: { connected: true } }],
    ['tok-gm', { token: 'tok-gm', username: 'gamemaster', isGm: true, debugCheats: { infiniteHp: false, oneHitKill: false }, game: { connected: true } }],
  ]);
  const fakeSessions = {
    sessions: sessionsMap,
    accountAdmin,
    isGmSession: token => Boolean(sessionsMap.get(token)?.isGm),
    setUsernameGm: (username, isGm) => {
      for (const s of sessionsMap.values()) {
        if (s.username === username) { s.isGm = Boolean(isGm); s.game.isGm = Boolean(isGm); }
      }
    },
    setDebugCheats: (token, input) => {
      const s = sessionsMap.get(token);
      s.debugCheats = { infiniteHp: Boolean(input.infiniteHp), oneHitKill: Boolean(input.oneHitKill) };
      return { username: s.username, isGm: s.isGm, debugCheats: s.debugCheats };
    },
    async debugAdjust(token, input) {
      sessionsMap.get(token).lastAdjust = input;
    },
    state: token => {
      const s = sessionsMap.get(token);
      return { username: s.username, isGm: s.isGm, debugCheats: s.debugCheats };
    },
    close: () => {},
  };

  // Loopback admin server: manages GM accounts via /api/admin/accounts*
  const localServer = await createApp({ accountAdmin, sessions: fakeSessions });
  await new Promise(resolve => localServer.listen(0, '127.0.0.1', resolve));
  const localOrigin = `http://127.0.0.1:${localServer.address().port}`;
  try {
    const cfgHtml = await (await fetch(`${localOrigin}/config.html`)).text();
    assert.match(cfgHtml, /Game Masters \(Admin Accounts\)/);

    const listRes = await fetch(`${localOrigin}/api/admin/accounts`);
    assert.equal(listRes.status, 200);
    const listJson = await listRes.json();
    assert.equal(listJson.accounts.length, 2);
    assert.equal(listJson.accounts.find(a => a.username === 'gamemaster').isGm, true);

    const promoteRes = await fetch(`${localOrigin}/api/admin/accounts/gm`, {
      method: 'PUT',
      headers: { Origin: localOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'regular', isGm: true }),
    });
    assert.equal(promoteRes.status, 200);
    assert.equal(sessionsMap.get('tok-reg').isGm, true);

    // Revoke regular back to player
    await fetch(`${localOrigin}/api/admin/accounts/gm`, {
      method: 'PUT',
      headers: { Origin: localOrigin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'regular', isGm: false }),
    });
    assert.equal(sessionsMap.get('tok-reg').isGm, false);
  } finally { localServer.closeAllConnections?.(); await new Promise(resolve => localServer.close(resolve)); }

  // Simulated public-play server where client is non-loopback (forwarded header):
  // when debug-mode module is disabled even GM is blocked; once enabled,
  // regular is blocked from debug endpoints, while GM session can use debug-cheats & debug-adjust.
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-server-dbg-'));
  const dbgHost = new ModuleHost({
    modulesFile: path.join(tmpDir, 'modules.json'),
    modsDir: path.join(tmpDir, 'mods'),
    builtins: BUILTIN_MODULES,
    backgroundIntervalMs: 0,
  });
  const remotePolicy = {
    ...createOriginPolicy({ publicPlay: true }),
    isAdminAllowed: () => false,
  };
  const remoteServer = await createApp({ accountAdmin, sessions: fakeSessions, originPolicy: remotePolicy, moduleHost: dbgHost });
  await new Promise(resolve => remoteServer.listen(0, '127.0.0.1', resolve));
  const remoteOrigin = `http://127.0.0.1:${remoteServer.address().port}`;
  try {
    assert.equal((await fetch(`${remoteOrigin}/api/admin/accounts`)).status, 403);
    const gmDisabled = await fetch(`${remoteOrigin}/api/client/debug-cheats`, {
      method: 'POST',
      headers: { Origin: remoteOrigin, 'Content-Type': 'application/json', 'x-bots-session': 'tok-gm' },
      body: JSON.stringify({ infiniteHp: true, oneHitKill: true }),
    });
    assert.equal(gmDisabled.status, 403);
    assert.equal((await gmDisabled.json()).code, 'MODULE_DISABLED');

    await dbgHost.setModuleEnabled('debug-mode', true);

    const regCheat = await fetch(`${remoteOrigin}/api/client/debug-cheats`, {
      method: 'POST',
      headers: { Origin: remoteOrigin, 'Content-Type': 'application/json', 'x-bots-session': 'tok-reg' },
      body: JSON.stringify({ infiniteHp: true, oneHitKill: true }),
    });
    assert.equal(regCheat.status, 403);

    const gmCheat = await fetch(`${remoteOrigin}/api/client/debug-cheats`, {
      method: 'POST',
      headers: { Origin: remoteOrigin, 'Content-Type': 'application/json', 'x-bots-session': 'tok-gm' },
      body: JSON.stringify({ infiniteHp: true, oneHitKill: true }),
    });
    assert.equal(gmCheat.status, 200);
    const gmJson = await gmCheat.json();
    assert.equal(gmJson.isAdmin, true);
    assert.deepEqual(gmJson.debugCheats, { infiniteHp: true, oneHitKill: true });

    const gmAdj = await fetch(`${remoteOrigin}/api/client/debug-adjust`, {
      method: 'POST',
      headers: { Origin: remoteOrigin, 'Content-Type': 'application/json', 'x-bots-session': 'tok-gm' },
      body: JSON.stringify({ op: 'add-level', value: 1 }),
    });
    assert.equal(gmAdj.status, 200);
  } finally {
    remoteServer.closeAllConnections?.();
    await new Promise(resolve => remoteServer.close(resolve));
    dbgHost.close();
    await fs.rm(tmpDir, { recursive: true, force: true });
  }

  // GameConnection GM chat: solo Sector formats [*Name*] orange, and @ commands are allowed only for GMs
  const conn = new GameConnection();
  conn.ready = true;
  conn.character = { name: 'GmBot' };
  conn.room = { number: 1, ownSlot: 0, players: [{ slot: 0 }] };
  conn.sector = { run: 1, phase: 'playing', chat: [] };
  const sent = [];
  conn.send = (cmd, buf) => sent.push({ cmd, buf });
  assert.throws(() => conn.chat('@notice hi', true), /INVALID_INPUT|printable/i);
  conn.isGm = true;
  conn.chat('Hello team', true);
  assert.deepEqual(conn.sector.chat.at(-1), { color: 1, text: '[*GmBot*] Hello team', sequence: 1 });
  conn.chat('@notice Maintenance', false);
  assert.equal(sent.length, 1);
});

test('chat awaits echoed server frame and selectNewerClientState prevents stale snapshot overwrite', async () => {
  const sessions = new ClientSessions();
  try {
    const game = new GameConnection();
    game.connected = true;
    game.ready = true;
    game.socket = { destroyed: false, destroy() {} };
    game.character = { name: 'andrew' };
    game.send = (cmd, payload) => {
      assert.equal(cmd, 0x271a);
      // Simulate another player's chat arriving first, then our own echo shortly after.
      const otherText = '[roberto] hey';
      const otherPayload = Buffer.concat([Buffer.alloc(6), Buffer.from(otherText + '\0', 'latin1')]);
      const ownPayload = Buffer.from(payload);
      setTimeout(() => {
        const f1 = { commandId: 0x271a, wireCommand: 0x1a27, payload: otherPayload };
        game.consume(f1);
        game.emit('frame', f1);
      }, 2);
      setTimeout(() => {
        const f2 = { commandId: 0x271a, wireCommand: 0x1a27, payload: ownPayload };
        game.consume(f2);
        game.emit('frame', f2);
      }, 6);
    };
    const token = 'tok-chat-sync';
    sessions.sessions.set(token, { token, username: 'test', channels: [], game, touched: Date.now() });

    const s1 = await sessions.chat(token, 'first');
    assert.equal(s1.game.messages.at(-1).text, '[andrew] first');
    const s2 = await sessions.chat(token, 'second');
    assert.equal(s2.game.messages.at(-1).text, '[andrew] second');
    assert.ok(s2.game.stateVersion > s1.game.stateVersion);
    const s3 = await sessions.chat(token, 'third');
    assert.equal(s3.game.messages.at(-1).text, '[andrew] third');
    assert.ok(s3.game.stateVersion > s2.game.stateVersion);

    // If a stale HTTP snapshot arrives after a newer WS state-event for the same sessionId, keep newer state.
    assert.equal(selectNewerClientState(s3, s2), s3);
    assert.equal(selectNewerClientState(s2, s3), s3);
    // A new GameConnection (channel switch / reconnect) with a different sessionId is always accepted.
    const switched = { game: { sessionId: 'other-session', stateVersion: 1, messages: [] } };
    assert.equal(selectNewerClientState(s3, switched), switched);
  } finally {
    sessions.close();
  }
});
