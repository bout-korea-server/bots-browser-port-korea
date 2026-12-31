import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { createAccountAdmin, AccountError } from '../server/account-admin.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { SERVER_CONFIG_DEFAULTS, saveServerConfig } from '../server/server-config.mjs';
import {
  SLANGS_BIN_PATH,
  NATIVE_PROFANITY_ERROR,
  normalizeProfanityTerm,
  validateProfanityOverrides,
  readProfanityOverrides,
  saveProfanityOverrides,
  loadEffectiveSlangs,
  findMatchingProfanity,
  containsProfanity,
  getProfanityState,
  updateProfanityTerm,
} from '../server/profanity-filter.mjs';

function decodeHexes(sql) {
  return [...sql.matchAll(/UNHEX\('([0-9a-f]+)'\)/gi)].map((m) => Buffer.from(m[1], 'hex').toString('latin1'));
}

test('accountAdmin.deleteAccount validates input, transfers or disbands guilds, cascades tables, and tolerates missing optional tables', async () => {
  const executed = [];
  const state = {
    users: new Set(['leader', 'solo', 'member']),
    chars: { leader: ['LeadBot'], solo: ['SoloBot'], member: ['MemBot'] },
    guilds: {
      1: { master: 'LeadBot', members: [{ name: 'SubBot', points: 50 }, { name: 'TopSub', points: 200 }] },
      2: { master: 'SoloBot', members: [{ name: 'SoloBot', points: 10 }] },
    },
    missingTables: new Set(),
  };

  const admin = createAccountAdmin({
    sqlRunner: async (sql) => {
      executed.push(sql);
      for (const tbl of state.missingTables) {
        if (sql.includes(` ${tbl} `) || sql.includes(` ${tbl};`)) {
          throw new Error(`Table 'bout_evolution.${tbl}' doesn't exist`);
        }
      }
      if (sql.startsWith('SELECT COUNT(*) FROM bout_users')) {
        const [uname] = decodeHexes(sql);
        return state.users.has(uname.toLowerCase()) ? '1\n' : '0\n';
      }
      if (sql.startsWith('SELECT name FROM bout_characters')) {
        const [uname] = decodeHexes(sql);
        return (state.chars[uname.toLowerCase()] ?? []).join('\n') + '\n';
      }
      if (sql.startsWith('SELECT id FROM bout_guilds')) {
        const [cname] = decodeHexes(sql);
        const ids = Object.entries(state.guilds)
          .filter(([, g]) => g.master.toLowerCase() === cname.toLowerCase())
          .map(([id]) => id);
        return ids.join('\n') + '\n';
      }
      if (sql.startsWith('SELECT name FROM bout_guild_members WHERE guild_id =')) {
        const guildId = Number(/guild_id = (\d+)/.exec(sql)[1]);
        const [cname] = decodeHexes(sql);
        const candidates = (state.guilds[guildId]?.members ?? [])
          .filter((m) => m.name.toLowerCase() !== cname.toLowerCase())
          .sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
        return candidates.length ? `${candidates[0].name}\n` : '';
      }
      if (sql.startsWith('UPDATE bout_guilds SET master =')) {
        const guildId = Number(/WHERE id = (\d+)/.exec(sql)[1]);
        const [nextMaster] = decodeHexes(sql);
        state.guilds[guildId].master = nextMaster;
        return '';
      }
      if (sql.startsWith('DELETE FROM bout_guilds WHERE id =')) {
        const guildId = Number(/WHERE id = (\d+)/.exec(sql)[1]);
        delete state.guilds[guildId];
        return '';
      }
      if (sql.startsWith('DELETE FROM bout_users')) {
        const [uname] = decodeHexes(sql);
        state.users.delete(uname.toLowerCase());
        return '';
      }
      return '';
    },
  });

  // Invalid username -> 400
  await assert.rejects(() => admin.deleteAccount('bad name!'), (err) => err instanceof AccountError && err.status === 400);
  // Missing username -> 404
  await assert.rejects(() => admin.deleteAccount('ghost'), (err) => err instanceof AccountError && err.status === 404);

  // Deleting guild master transfers leadership to highest-points member and cascades all tables
  executed.length = 0;
  const leadRes = await admin.deleteAccount('leader');
  assert.deepEqual(leadRes, { deleted: true, username: 'leader', deletedCharacters: ['LeadBot'] });
  assert.equal(state.guilds[1].master, 'TopSub');
  assert.equal(state.users.has('leader'), false);
  for (const tbl of [
    'bout_guild_members',
    'bout_guild_requests',
    'bout_friends',
    'bout_blocks',
    'bout_memos',
    'bout_gifts',
    'bout_stash',
    'bout_itemdur',
    'bout_packdays',
    'bout_inventory',
    'bout_characters',
    'bout_users',
  ]) {
    assert.ok(executed.some((s) => s.startsWith(`DELETE FROM ${tbl} `)), `Expected DELETE from ${tbl}`);
  }

  // Deleting sole guild master disbands guild and removes guild requests/members
  executed.length = 0;
  const soloRes = await admin.deleteAccount('solo');
  assert.deepEqual(soloRes, { deleted: true, username: 'solo', deletedCharacters: ['SoloBot'] });
  assert.equal(state.guilds[2], undefined);
  assert.ok(executed.some((s) => s === 'DELETE FROM bout_guild_requests WHERE guild_id = 2;'));
  assert.ok(executed.some((s) => s === 'DELETE FROM bout_guild_members WHERE guild_id = 2;'));
  assert.ok(executed.some((s) => s === 'DELETE FROM bout_guilds WHERE id = 2;'));

  // Older DB missing optional tables still deletes cleanly
  state.missingTables.add('bout_stash');
  state.missingTables.add('bout_itemdur');
  state.missingTables.add('bout_packdays');
  state.missingTables.add('bout_guilds');
  state.missingTables.add('bout_guild_members');
  state.missingTables.add('bout_guild_requests');
  state.missingTables.add('bout_friends');
  state.missingTables.add('bout_blocks');
  state.missingTables.add('bout_memos');
  state.missingTables.add('bout_gifts');
  const memRes = await admin.deleteAccount('member');
  assert.deepEqual(memRes, { deleted: true, username: 'member', deletedCharacters: ['MemBot'] });
  assert.equal(state.users.has('member'), false);
});

test('profanity-filter validates overrides, hot-reloads catalog, and preserves slangs.bin', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-profanity-'));
  const overridesFile = path.join(dir, 'profanity-overrides.json');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const origSlangs = await fs.readFile(SLANGS_BIN_PATH);
  const origStat = await fs.stat(SLANGS_BIN_PATH);

  assert.equal(normalizeProfanityTerm('  Bad   Word  '), 'bad word');
  assert.throws(() => normalizeProfanityTerm('   '), RangeError);
  assert.throws(() => normalizeProfanityTerm('a'.repeat(65)), RangeError);
  assert.throws(() => normalizeProfanityTerm('bad\nword'), RangeError);

  assert.deepEqual(
    validateProfanityOverrides({ added: [' Foo ', 'bar', 'foo'], removed: ['Baz'] }),
    { added: ['bar', 'foo'], removed: ['baz'] },
  );
  assert.throws(
    () => validateProfanityOverrides({ added: ['same'], removed: ['SAME'] }),
    RangeError,
  );

  assert.deepEqual(await readProfanityOverrides(overridesFile), { added: [], removed: [] });

  const initial = await getProfanityState({ overridesFile });
  assert.equal(initial.baseCount, 672);
  assert.equal(initial.activeCount, 672);
  assert.equal(initial.addedCount, 0);
  assert.equal(initial.removedCount, 0);

  await saveProfanityOverrides({ added: ['griefbot', 'bad test phrase'], removed: ['whore'] }, overridesFile);
  const cat = loadEffectiveSlangs({ overridesFile });
  assert.equal(containsProfanity('you griefbot!', cat), true);
  assert.equal(containsProfanity('this is a bad test phrase here', cat), true);
  assert.deepEqual(findMatchingProfanity('griefbot said bad test phrase', cat), ['griefbot', 'bad test phrase']);
  assert.equal(containsProfanity('you are a whore', cat), false);

  const afterReset = await updateProfanityTerm({ action: 'reset' }, { overridesFile });
  assert.equal(afterReset.activeCount, 672);
  assert.equal(afterReset.addedCount, 0);
  assert.equal(afterReset.removedCount, 0);

  const afterSlangs = await fs.readFile(SLANGS_BIN_PATH);
  const afterStat = await fs.stat(SLANGS_BIN_PATH);
  assert.deepEqual(afterSlangs, origSlangs);
  assert.equal(afterStat.mtimeMs, origStat.mtimeMs);
});

test('HTTP DELETE /api/admin/accounts, /api/admin/profanity, /api/admin/profanity/test, and config.html integration work end-to-end', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-admin-e2e-'));
  const serverConfigFile = path.join(dir, 'server-config.properties');
  const profanityOverridesFile = path.join(dir, 'profanity-overrides.json');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, profanityFilterEnabled: true }, serverConfigFile);

  const users = new Map([
    ['alice', { username: 'alice', characterName: 'AliceBot', level: 12, coins: 10, banned: 0, isGm: 0, online: 1, botType: 1, gigas: 500, botstract: 0 }],
    ['bob', { username: 'bob', characterName: 'BobBot', level: 5, coins: 0, banned: 0, isGm: 0, online: 0, botType: 2, gigas: 200, botstract: 0 }],
  ]);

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
        const [uname] = decodeHexes(sql);
        return users.has(uname.toLowerCase()) ? '1\n' : '0\n';
      }
      if (sql.startsWith('SELECT name FROM bout_characters')) {
        const [uname] = decodeHexes(sql);
        const u = users.get(uname.toLowerCase());
        return u?.characterName ? `${u.characterName}\n` : '';
      }
      if (sql.startsWith('DELETE FROM bout_users')) {
        const [uname] = decodeHexes(sql);
        users.delete(uname.toLowerCase());
        return '';
      }
      return '';
    },
  });

  const sessions = new ClientSessions({
    accountAdmin,
    serverConfigFile,
    profanityOverridesFile,
  });
  const aliceGame = new GameConnection({ serverConfigFile, profanityOverridesFile });
  aliceGame.connected = true;
  aliceGame.close = () => { aliceGame.connected = false; };
  sessions.sessions.set('alice-tok', { token: 'alice-tok', username: 'alice', isGm: false, game: aliceGame, touched: Date.now() });

  const server = await createApp({
    serverConfigFile,
    profanityOverridesFile,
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

  // 1. config.html exposes new controls
  const html = await (await fetch(origin + '/config.html')).text();
  assert.match(html, /id="profanity-panel"/);
  assert.match(html, /id="profanity-search"/);
  assert.match(html, /id="profanity-add-input"/);
  assert.match(html, /id="profanity-test-input"/);
  assert.match(html, /Confirm Permanent Delete/);
  assert.match(html, /method:\s*'DELETE'/);

  // 2. Account DELETE CSRF guard, 404, success + session eviction
  assert.equal((await reqJson('DELETE', '/api/admin/accounts', { username: 'alice' }, 'https://evil.test')).status, 403);
  assert.equal((await reqJson('DELETE', '/api/admin/accounts', { username: 'nobody' })).status, 404);
  const delRes = await reqJson('DELETE', '/api/admin/accounts', { username: 'alice' });
  assert.equal(delRes.status, 200);
  const delBody = await delRes.json();
  assert.deepEqual(delBody, { deleted: true, username: 'alice', deletedCharacters: ['AliceBot'] });
  assert.equal(sessions.sessions.has('alice-tok'), false);
  assert.match(sessions.evictionReason('alice-tok') ?? '', /deleted/i);

  const listAfter = await (await fetch(origin + '/api/admin/accounts')).json();
  assert.deepEqual(listAfter.accounts.map((a) => a.username), ['bob']);

  // 3. Profanity API: CSRF, GET, add custom word/phrase, live GameConnection enforcement, disable/restore base term, reset
  assert.equal((await reqJson('PUT', '/api/admin/profanity', { action: 'add', term: 'x' }, 'https://evil.test')).status, 403);
  const initialList = await (await fetch(origin + '/api/admin/profanity')).json();
  assert.equal(initialList.baseCount, 672);
  assert.equal(initialList.activeCount, 672);

  // Add custom word + phrase
  assert.equal((await reqJson('PUT', '/api/admin/profanity', { action: 'add', term: 'scammerbot' })).status, 200);
  const afterPhrase = await (await reqJson('PUT', '/api/admin/profanity', { action: 'add', term: 'free coin hack' })).json();
  assert.equal(afterPhrase.addedCount, 2);
  assert.equal(afterPhrase.activeCount, 674);

  const testBlocked = await (await reqJson('POST', '/api/admin/profanity/test', { text: 'watch out for scammerbot and free coin hack' })).json();
  assert.equal(testBlocked.blocked, true);
  assert.deepEqual(testBlocked.matches, ['scammerbot', 'free coin hack']);
  assert.equal(testBlocked.filterEnabled, true);

  const liveGame = new GameConnection({ serverConfigFile, profanityOverridesFile });
  assert.throws(() => liveGame.assertCleanText('scammerbot'), (err) => err.code === 'PROFANITY_BLOCKED' && err.message === NATIVE_PROFANITY_ERROR);
  assert.throws(() => liveGame.assertCleanText('free coin hack'), (err) => err.code === 'PROFANITY_BLOCKED');

  // Remove custom word
  const afterRemoveCustom = await (await reqJson('PUT', '/api/admin/profanity', { action: 'remove', term: 'scammerbot' })).json();
  assert.equal(afterRemoveCustom.addedCount, 1);
  assert.doesNotThrow(() => liveGame.assertCleanText('scammerbot'));

  // Disable base slangs.bin term -> unblocked immediately
  assert.throws(() => liveGame.assertCleanText('whore'), (err) => err.code === 'PROFANITY_BLOCKED');
  const afterDisable = await (await reqJson('PUT', '/api/admin/profanity', { action: 'disable', term: 'whore' })).json();
  assert.equal(afterDisable.removedCount, 1);
  assert.doesNotThrow(() => liveGame.assertCleanText('whore'));
  const testUnblocked = await (await reqJson('POST', '/api/admin/profanity/test', { text: 'whore' })).json();
  assert.equal(testUnblocked.blocked, false);

  // Restore base term -> blocked again
  const afterRestore = await (await reqJson('PUT', '/api/admin/profanity', { action: 'restore', term: 'whore' })).json();
  assert.equal(afterRestore.removedCount, 0);
  assert.throws(() => liveGame.assertCleanText('whore'), (err) => err.code === 'PROFANITY_BLOCKED');

  // Reset all overrides -> back to exact 672 base terms
  const afterReset = await (await reqJson('PUT', '/api/admin/profanity', { action: 'reset' })).json();
  assert.equal(afterReset.baseCount, 672);
  assert.equal(afterReset.activeCount, 672);
  assert.equal(afterReset.addedCount, 0);
  assert.equal(afterReset.removedCount, 0);
  assert.doesNotThrow(() => liveGame.assertCleanText('free coin hack'));
});
