import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { SERVER_CONFIG_DEFAULTS } from '../server/server-config.mjs';
import { SECTOR_RATE_DEFAULTS } from '../server/sector-rates.mjs';
import { getAdminConfigSchema } from '../server/server-profile.mjs';
import { createTelemetryCollector } from '../server/telemetry.mjs';
import { simulateMonteCarloEconomy } from '../server/monte-carlo-sim.mjs';
import { simulateHeadlessCombat } from '../server/combat-sim.mjs';
import { createBotsAdminMcp } from '../mcp/bots-admin-mcp.mjs';

test('telemetry collector records matches, shop transactions, persists atomically, and resets cleanly', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-tel-'));
  const file = path.join(dir, 'telemetry.json');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const tel = createTelemetryCollector({ file, debounceMs: 10 });
  await tel.getSnapshot(); // ensure loaded

  tel.recordMatch({
    rule: 2, mapWireId: 0, mapName: 'Training Camp', outcome: 'clear',
    durationSec: 120, partySize: 2, totalKills: 30, totalDeaths: 1, bossKills: 1,
    gigasAwarded: 800, expAwarded: 1200, boxesDropped: 2,
  });
  tel.recordMatch({
    rule: 2, mapWireId: 0, mapName: 'Training Camp', outcome: 'die',
    durationSec: 60, partySize: 1, totalKills: 10, totalDeaths: 1, bossKills: 0,
  });
  tel.recordMatch({
    rule: 0, mapWireId: 0, mapName: 'Arena', outcome: 'clear',
    durationSec: 90, partySize: 2, totalKills: 3, totalDeaths: 1,
  });
  tel.recordShopTransaction({ type: 'buy', itemId: 1110100, itemName: 'Hammer-Head', gigas: 500 });
  tel.recordShopTransaction({ type: 'buy', itemId: 1110100, itemName: 'Hammer-Head', gigas: 500 });
  tel.recordShopTransaction({ type: 'sell', itemId: 1110100, gigas: 250 });

  await tel.flush();
  const snap = await tel.getSnapshot();
  assert.equal(snap.totals.matches, 3);
  assert.equal(snap.totals.clears, 2);
  assert.equal(snap.totals.defeats, 1);
  assert.equal(snap.matchesByMode.sector.matches, 2);
  assert.equal(snap.matchesByMode.battleIndividual.matches, 1);
  assert.equal(snap.sectorByMap['0'].clearRatePct, 50);
  assert.equal(snap.sectorByMap['0'].avgDurationSec, 90);
  assert.equal(snap.sectorByMap['0'].avgPartySize, 1.5);
  assert.equal(snap.economy.netGigasFlow, 800 + 250 - 1000);
  assert.equal(snap.economy.topShopItems[0].itemId, 1110100);
  assert.equal(snap.economy.topShopItems[0].count, 2);

  // Reload from disk into a fresh instance
  const reloaded = createTelemetryCollector({ file });
  const reloadedSnap = await reloaded.getSnapshot();
  assert.equal(reloadedSnap.totals.matches, 3);
  assert.equal(reloadedSnap.economy.shopPurchaseCount, 2);

  // Reset clears everything
  const cleared = await tel.reset();
  assert.equal(cleared.totals.matches, 0);
  assert.equal(cleared.economy.shopPurchaseCount, 0);
});

test('simulateMonteCarloEconomy is deterministic, honors dropPoolFilters and shopOverrides, and validates inputs', () => {
  const profile = {
    schemaVersion: 1,
    name: 'MC Test',
    serverConfig: { ...SERVER_CONFIG_DEFAULTS, eventGigasMultiplier: 2, shopGigasPriceMultiplier: 0.5 },
    sectorRates: {
      ...SECTOR_RATE_DEFAULTS,
      botStractAmount: 5,
      dropRules: [
        { source: 'normal', item: 'box', rate: 10 },
        { source: 'boss', item: 'box', rate: 100, count: 2 },
        { source: 'boss', item: 'botStract', rate: 100 },
      ],
      placeholders: {
        dropPoolFilters: [
          { itemId: 1110100, weight: 80, botType: 'patch', map: 0, difficulty: 'normal' },
          { itemId: 1120100, weight: 20, botType: 'patch', map: 0, difficulty: 'normal' },
        ],
      },
    },
    shopOverrides: { items: { '1110100': { buyGigas: 2000 } } },
  };
  const opts = { mapWireId: 0, runs: 100, characterLevel: 5, botType: 1, seed: 999, targetItemIds: [1110100] };
  const r1 = simulateMonteCarloEconomy(profile, opts);
  const r2 = simulateMonteCarloEconomy(profile, opts);
  assert.deepEqual(r1, r2, 'seeded runs must be deterministic');
  assert.ok(r1.expPerRun.mean > 0);
  assert.ok(r1.gigasPerRun.mean > 0);
  assert.ok(r1.boxesPerRun.mean > 0);
  assert.ok(r1.botStractPerRun.mean > 0);
  assert.equal(r1.topDroppedItems[0].itemId, 1110100, 'higher weight item should dominate drops');
  assert.equal(r1.targetItems[0].effectiveBuyGigas, 2000);
  assert.ok(r1.targetItems[0].expectedRunsToDrop > 0);
  assert.ok(r1.targetItems[0].expectedRunsToAfford >= 1);

  assert.throws(() => simulateMonteCarloEconomy(profile, { runs: 5 }), RangeError);
  assert.throws(() => simulateMonteCarloEconomy(profile, { mapWireId: 999 }), RangeError);
  assert.throws(() => simulateMonteCarloEconomy(profile, { clearRate: 2 }), RangeError);
});

test('simulateHeadlessCombat runs real 60 Hz ServerMatchRoom headless and returns combat metrics', async () => {
  const res = await simulateHeadlessCombat(
    {
      schemaVersion: 1,
      name: 'Combat Sim Test',
      serverConfig: SERVER_CONFIG_DEFAULTS,
      sectorRates: SECTOR_RATE_DEFAULTS,
    },
    {
      mapWireId: 0,
      rule: 2,
      skillPreset: 'veteran',
      maxSimSeconds: 10,
      seed: 42,
      players: [{ name: 'Tester', botType: 1, level: 10 }],
    },
  );
  assert.ok(res.simulatedSeconds > 0 && res.simulatedSeconds <= 10.1);
  assert.ok(res.enemiesTotal > 0);
  assert.equal(res.players.length, 1);
  assert.equal(res.players[0].name, 'Tester');
  assert.ok(Number.isFinite(res.players[0].dps));
  assert.ok(Number.isFinite(res.players[0].incomingDps));
  assert.ok(res.players[0].remainingHpPct >= 0 && res.players[0].remainingHpPct <= 100);
});

test('Phase 2 HTTP endpoints, MCP tools, schema catalog, and config.html panels work end-to-end', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-phase2-http-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const adminToken = 'phase2-token';
  const originPolicy = createOriginPolicy({ adminToken });
  const telemetry = createTelemetryCollector({ file: path.join(dir, 'telemetry.json'), debounceMs: 10 });
  telemetry.recordMatch({ rule: 2, mapWireId: 0, mapName: 'Training Camp', outcome: 'clear', durationSec: 150, partySize: 1, totalKills: 25, bossKills: 1 });
  await telemetry.flush();

  const server = await createApp({
    serverConfigFile: path.join(dir, 'server-config.properties'),
    ratesFile: path.join(dir, 'rates.properties'),
    profanityOverridesFile: path.join(dir, 'profanity.json'),
    shopOverridesFile: path.join(dir, 'shop.properties'),
    monsterOverridesFile: path.join(dir, 'monster.json'),
    profileRollbackFile: path.join(dir, 'rollback.json'),
    profileHistoryFile: path.join(dir, 'history.json'),
    profileProposalsFile: path.join(dir, 'proposals.json'),
    modulesFile: path.join(dir, 'modules.json'),
    modsDir: path.join(dir, 'mods'),
    telemetry,
    originPolicy,
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  const schema = getAdminConfigSchema();
  for (const ep of ['telemetry', 'telemetryReset', 'simulateEconomy', 'simulateCombat']) {
    assert.ok(Object.hasOwn(schema.endpoints, ep), `schema missing ${ep}`);
  }

  const mcp = createBotsAdminMcp({ baseUrl: origin, adminToken });
  const telCall = await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'bots_get_telemetry', arguments: {} } });
  assert.equal(telCall.result.isError, false);
  assert.equal(JSON.parse(telCall.result.content[0].text).totals.matches, 1);

  const mcCall = await mcp.handleMessage({
    jsonrpc: '2.0',
    id: 2,
    method: 'tools/call',
    params: { name: 'bots_simulate_economy', arguments: { options: { mapWireId: 0, runs: 50, seed: 7 } } },
  });
  assert.equal(mcCall.result.isError, false);
  assert.equal(JSON.parse(mcCall.result.content[0].text).options.runs, 50);

  const combatCall = await mcp.handleMessage({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: 'bots_simulate_combat', arguments: { options: { mapWireId: 0, maxSimSeconds: 6 } } },
  });
  assert.equal(combatCall.result.isError, false);
  assert.ok(JSON.parse(combatCall.result.content[0].text).enemiesTotal > 0);

  const resetRes = await fetch(origin + '/api/admin/telemetry/reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Bots-Admin-Token': adminToken },
    body: JSON.stringify({}),
  });
  assert.equal(resetRes.status, 200);
  assert.equal((await resetRes.json()).totals.matches, 0);

  const html = await (await fetch(origin + '/config.html')).text();
  for (const id of ['mc-sim-panel', 'combat-sim-panel', 'telemetry-panel']) {
    assert.ok(html.includes(`id="${id}"`), `config.html missing #${id}`);
  }
});
