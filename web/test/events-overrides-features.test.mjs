import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { SERVER_CONFIG_DEFAULTS, saveServerConfig } from '../server/server-config.mjs';
import {
  BASE_SHOP_ITEMS,
  validateShopOverrides,
  readShopOverrides,
  saveShopOverrides,
  applyShopOverridesToItem,
} from '../server/shop-overrides.mjs';
import {
  validateMonsterOverrides,
  resolveEnemyOverrideMultipliers,
  resolveEnemySwap,
} from '../server/monster-overrides.mjs';
import {
  validateClassOverrides,
  readClassOverrides,
  saveClassOverrides,
  resolveClassOverride,
} from '../server/class-overrides.mjs';
import { createEventScheduler, isEventActiveAt } from '../server/event-scheduler.mjs';
import { createAccountAdmin } from '../server/account-admin.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { ServerMatchRoom } from '../server/match-room.mjs';
import { createBotsAdminMcp } from '../mcp/bots-admin-mcp.mjs';

test('shop-overrides supports 15-stat overrides and bulk rules while keeping legacy { items } shape', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-shop-p3-'));
  const file = path.join(dir, 'shop-overrides.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const item = BASE_SHOP_ITEMS.get(1110100);
  const input = {
    items: {
      '1110100': {
        stats: { hpp: 250, luk: 12, speed: 50 },
      },
    },
    bulkRules: [
      {
        id: 'low-lv-sale',
        label: 'Low-level 50% off',
        filter: { minLevel: 0, maxLevel: 20, priceType: 'gigas' },
        gigasPriceMultiplier: 0.5,
      },
    ],
  };
  await saveShopOverrides(input, file);
  const loaded = await readShopOverrides(file);
  assert.deepEqual(loaded, input);

  const rawProps = await fs.readFile(file, 'utf8');
  assert.match(rawProps, /^item\.1110100\.stat\.hpp=250$/m);
  assert.match(rawProps, /^bulk\.0\.gigasPriceMultiplier=0\.5$/m);

  const eff = applyShopOverridesToItem(item, loaded, SERVER_CONFIG_DEFAULTS);
  assert.equal(eff.stats.hpp, 250);
  assert.equal(eff.stats.luk, 12);
  assert.equal(eff.buyGigas, Math.round(item.buyGigas * 0.5));

  assert.throws(() => validateShopOverrides({ items: { '1110100': { stats: { bogus: 1 } } } }), RangeError);
  assert.throws(() => validateShopOverrides({ items: { '1110100': { stats: { hpp: 99999 } } } }), RangeError);
  assert.throws(() => validateShopOverrides({ items: {}, bulkRules: [{ id: 'bad', filter: { minLevel: 50, maxLevel: 10 } }] }), RangeError);
});

test('class-overrides validates, persists .properties, and scales ServerMatchRoom speed & combat knobs', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-cls-p3-'));
  const file = path.join(dir, 'class-overrides.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const ov = {
    patch: { startingHp: 1400, levelUpHpGain: 70, damageMultiplier: 1.5, speedMultiplier: 1.2 },
    ram: { startingAttMin: 40, startingAttMax: 55 },
  };
  await saveClassOverrides(ov, file);
  assert.deepEqual(await readClassOverrides(file), ov);
  assert.equal(resolveClassOverride(ov, 1).damageMultiplier, 1.5);
  assert.throws(() => validateClassOverrides({ wizard: { startingHp: 100 } }), RangeError);
  assert.throws(() => validateClassOverrides({ patch: { startingAttMin: 80, startingAttMax: 50 } }), RangeError);

  const monsterOv = validateMonsterOverrides({
    byMap: { '0': { hpMultiplier: 1.5, enemySwaps: { '3': 3 } } },
    byEnemy: { '3': { speedMultiplier: 1.4 } },
  });
  assert.equal(resolveEnemySwap(monsterOv, 0, 3), 3);
  assert.equal(resolveEnemyOverrideMultipliers(monsterOv, SERVER_CONFIG_DEFAULTS, 0, 3).speedMultiplier, 1.4);

  const room = new ServerMatchRoom({
    roomNumber: 940, run: 1, rule: 2, mapWireId: 0, matchSeed: 7, timeLimitOverride: '',
    serverConfig: { ...SERVER_CONFIG_DEFAULTS, playerMoveSpeedMultiplier: 1.25, transformDrainMultiplier: 0 },
    monsterOverrides: monsterOv,
    classOverrides: ov,
    slots: [{ slot: 0, host: true, name: 'Pilot', type: 1, level: 1, position: 0x70 }],
  });
  await room.init();
  try {
    const p0 = room.players.get(0);
    assert.equal(p0.sim.speed, Math.round(1000 * 1.25 * 1.2));
    const mob = room.combat.enemies.find((e) => e.id < 128 && e.definition?.id === 3);
    assert.equal(mob._speedMultiplier, 1.4);
  } finally {
    room.stop();
  }
});

test('event scheduler activates event overlay with baseline snapshot, broadcasts notices, and restores cleanly on expiry', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-ev-p3-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const files = {
    serverConfigFile: path.join(dir, 'server-config.properties'),
    ratesFile: path.join(dir, 'rates.properties'),
    profanityOverridesFile: path.join(dir, 'profanity.json'),
    shopOverridesFile: path.join(dir, 'shop.properties'),
    monsterOverridesFile: path.join(dir, 'monster.json'),
    classOverridesFile: path.join(dir, 'class.properties'),
    profileRollbackFile: path.join(dir, 'rollback.json'),
    profileHistoryFile: path.join(dir, 'history.json'),
    profileProposalsFile: path.join(dir, 'proposals.json'),
  };
  await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, eventExpMultiplier: 1.25 }, files.serverConfigFile);

  const notices = [];
  const scheduler = createEventScheduler({
    files,
    eventsFile: path.join(dir, 'events.json'),
    baselineFile: path.join(dir, 'baseline.json'),
    broadcastNotice: (msg) => { notices.push(msg); return 1; },
  });

  const { event } = await scheduler.saveEvent({
    name: 'Flash 3x',
    enabled: true,
    startAt: '2026-12-20T00:00:00.000Z',
    endAt: '2026-12-20T02:00:00.000Z',
    recurrence: 'none',
    startNotice: 'Flash 3x started!',
    endNotice: 'Flash 3x ended!',
    overlay: { serverConfig: { eventExpMultiplier: 3, eventGigasMultiplier: 3 } },
  });

  assert.equal(isEventActiveAt(event, new Date('2026-12-20T01:00:00.000Z')), true);
  assert.equal(isEventActiveAt(event, new Date('2026-12-20T03:00:00.000Z')), false);

  const weekly = { ...event, recurrence: 'weekly' };
  assert.equal(isEventActiveAt(weekly, new Date('2026-12-27T01:00:00.000Z')), true);

  const act = await scheduler.tick(new Date('2026-12-20T00:30:00.000Z'));
  assert.equal(act.action, 'activated');
  assert.equal(act.activeEventId, event.id);
  assert.deepEqual(notices, ['Flash 3x started!']);

  const deact = await scheduler.tick(new Date('2026-12-20T02:05:00.000Z'));
  assert.equal(deact.action, 'deactivated');
  assert.equal(deact.activeEventId, null);
  assert.deepEqual(notices, ['Flash 3x started!', 'Flash 3x ended!']);

  const restoredRaw = await fs.readFile(files.serverConfigFile, 'utf8');
  assert.match(restoredRaw, /^eventExpMultiplier=1\.25$/m);
});

test('sibling feature toggles, mass gift/memo broadcaster, HTTP routes, MCP tools, and config.html work end-to-end', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-p3-http-'));
  const serverConfigFile = path.join(dir, 'server-config.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await saveServerConfig({
    ...SERVER_CONFIG_DEFAULTS,
    tradeEnabled: false,
    giftsEnabled: false,
    memosEnabled: false,
    guildsEnabled: false,
    pvpModeEnabled: false,
    baseModeEnabled: false,
    maxRoomsPerChannel: 1,
    maxPlayersPerRoom: 2,
  }, serverConfigFile);

  const sqlLog = [];
  const accountAdmin = createAccountAdmin({
    sqlRunner: async (sql) => {
      sqlLog.push(sql);
      if (sql.startsWith('SELECT name FROM bout_characters')) return 'AliceBot\nBobBot\n';
      if (sql.startsWith('SELECT DISTINCT c.name')) return 'AliceBot\n';
      return '';
    },
  });

  const sessions = new ClientSessions({ accountAdmin, serverConfigFile });
  const game = new GameConnection({ serverConfigFile });
  game.connected = true;
  game.rooms = [{ number: 1, players: 2 }];
  sessions.sessions.set('tok', { token: 'tok', username: 'alice', isGm: false, game, touched: Date.now() });

  await assert.rejects(sessions.tradeOperation('tok', 'invite', { name: 'BobBot' }), /disabled/i);
  await assert.rejects(sessions.giftOperation('tok', 'list'), /disabled/i);
  await assert.rejects(sessions.memoOperation('tok', 'list'), /disabled/i);
  await assert.rejects(sessions.guildOperation('tok', 'create', { name: 'TestG' }), /disabled/i);
  await assert.rejects(sessions.roomOperation('tok', 'create', { name: 'PvP', rule: 0 }), /disabled/i);
  await assert.rejects(sessions.roomOperation('tok', 'create', { name: 'Base', rule: 3 }), /disabled/i);
  await assert.rejects(sessions.roomOperation('tok', 'create', { name: 'Sec', rule: 2 }), /limit/i);
  await assert.rejects(sessions.roomOperation('tok', 'join', { number: 1 }), /full/i);

  const adminToken = 'phase3-token';
  const server = await createApp({
    serverConfigFile,
    ratesFile: path.join(dir, 'rates.properties'),
    profanityOverridesFile: path.join(dir, 'profanity.json'),
    shopOverridesFile: path.join(dir, 'shop.properties'),
    monsterOverridesFile: path.join(dir, 'monster.json'),
    classOverridesFile: path.join(dir, 'class.properties'),
    scheduledEventsFile: path.join(dir, 'events.json'),
    eventBaselineFile: path.join(dir, 'baseline.json'),
    profileRollbackFile: path.join(dir, 'rollback.json'),
    profileHistoryFile: path.join(dir, 'history.json'),
    profileProposalsFile: path.join(dir, 'proposals.json'),
    modulesFile: path.join(dir, 'modules.json'),
    modsDir: path.join(dir, 'mods'),
    accountAdmin,
    sessions,
    originPolicy: createOriginPolicy({ adminToken }),
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  const netCfg = await (await fetch(origin + '/api/net-config')).json();
  assert.equal(netCfg.serverConfig.tradeEnabled, false);
  assert.equal(netCfg.serverConfig.maxPlayersPerRoom, 2);

  const mcp = createBotsAdminMcp({ baseUrl: origin, adminToken });
  const giftRes = await mcp.handleMessage({
    jsonrpc: '2.0', id: 1, method: 'tools/call',
    params: { name: 'bots_broadcast_gift', arguments: { title: 'Welcome Bonus', gigas: 5000, targetFilter: 'all' } },
  });
  assert.equal(giftRes.result.isError, false);
  assert.equal(JSON.parse(giftRes.result.content[0].text).sentCount, 2);
  assert.ok(sqlLog.some((s) => s.startsWith('INSERT INTO bout_gifts')));

  const memoRes = await mcp.handleMessage({
    jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'bots_broadcast_memo', arguments: { message: 'Event tonight!', targetFilter: 'online' } },
  });
  assert.equal(memoRes.result.isError, false);
  assert.equal(JSON.parse(memoRes.result.content[0].text).sentCount, 1);
  assert.ok(sqlLog.some((s) => s.startsWith('INSERT INTO bout_memos')));

  const html = await (await fetch(origin + '/config.html')).text();
  for (const id of ['class-overrides-panel', 'events-panel', 'mass-reward-panel']) {
    assert.ok(html.includes(`id="${id}"`), `config.html missing #${id}`);
  }
});
