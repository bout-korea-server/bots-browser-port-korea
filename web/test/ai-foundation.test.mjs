import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { SERVER_CONFIG_DEFAULTS } from '../server/server-config.mjs';
import {
  SECTOR_RATE_DEFAULTS,
  readSectorRates,
  saveSectorRates,
  evaluateSectorRewards,
  selectWeightedDropItem,
} from '../server/sector-rates.mjs';
import {
  BASE_SHOP_ITEMS,
  validateShopOverrides,
  readShopOverrides,
  saveShopOverrides,
  applyShopOverridesToItem,
} from '../server/shop-overrides.mjs';
import {
  validateMonsterOverrides,
  readMonsterOverrides,
  saveMonsterOverrides,
  resolveEnemyOverrideMultipliers,
} from '../server/monster-overrides.mjs';
import {
  PROFILE_SCHEMA_VERSION,
  SERVER_PROFILE_PRESETS,
  simulateProfileBalance,
  getAdminConfigSchema,
} from '../server/server-profile.mjs';
import { ServerMatchRoom } from '../server/match-room.mjs';

test('shop-overrides validates bounds, persists .properties for Java/Node parity, and overrides multipliers', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-shop-ov-'));
  const file = path.join(dir, 'shop-overrides.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  assert.deepEqual(await readShopOverrides(file), { items: {} });

  const sampleItem = BASE_SHOP_ITEMS.get(1110100);
  assert.ok(sampleItem, 'expected Hammer-Head (1110100) in items.json');

  const input = { items: { '1110100': { buyGigas: 1234, sellGigas: 500, level: 5, buyable: true } } };
  await saveShopOverrides(input, file);
  const loaded = await readShopOverrides(file);
  assert.deepEqual(loaded, input);

  const rawProps = await fs.readFile(file, 'utf8');
  assert.match(rawProps, /^item\.1110100\.buyGigas=1234$/m);
  assert.match(rawProps, /^item\.1110100\.buyable=1$/m);

  const eff = applyShopOverridesToItem(sampleItem, loaded, { ...SERVER_CONFIG_DEFAULTS, shopGigasPriceMultiplier: 0.5 });
  assert.equal(eff.buyGigas, 1234, 'explicit item override takes precedence over global multiplier');
  assert.equal(eff.sellGigas, 500);
  assert.equal(eff.level, 5);
  assert.equal(eff.buyableOverride, true);

  for (const invalid of [
    { items: { '99999999': { buyGigas: 1 } } },
    { items: { '1110100': {} } },
    { items: { '1110100': { buyGigas: -5 } } },
    { items: { '1110100': { level: 126 } } },
    { items: { '1110100': { buyable: 'yes' } } },
    { items: { '1110100': { bogus: 1 } } },
  ]) {
    assert.throws(() => validateShopOverrides(invalid), RangeError);
  }
});

test('monster-overrides validates, persists, and scales live ServerMatchRoom Sector enemies', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-mon-ov-'));
  const file = path.join(dir, 'monster-overrides.json');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  assert.deepEqual(await readMonsterOverrides(file), { byMap: {}, byEnemy: {} });

  const ov = {
    byMap: { '0': { hpMultiplier: 2, damageMultiplier: 1.5 } },
    byEnemy: { '3': { maxHp: 9999, damageMultiplier: 2 } },
  };
  await saveMonsterOverrides(ov, file);
  assert.deepEqual(await readMonsterOverrides(file), ov);

  for (const invalid of [
    { byMap: { '99': { hpMultiplier: 2 } } },
    { byMap: { '0': {} } },
    { byMap: { '0': { hpMultiplier: 0 } } },
    { byEnemy: { '99999': { hpMultiplier: 2 } } },
    { byEnemy: { '3': { maxHp: 0 } } },
  ]) {
    assert.throws(() => validateMonsterOverrides(invalid), RangeError);
  }

  const resolved = resolveEnemyOverrideMultipliers(ov, { ...SERVER_CONFIG_DEFAULTS, enemyHpMultiplier: 1.5, enemyDamageMultiplier: 1.2 }, 0, 3);
  assert.equal(resolved.maxHpOverride, 9999);
  assert.ok(Math.abs(resolved.hpMultiplier - 3) < 1e-9);
  assert.ok(Math.abs(resolved.damageMultiplier - 3.6) < 1e-9);

  const baseline = new ServerMatchRoom({
    roomNumber: 920, run: 1, rule: 2, mapWireId: 0, matchSeed: 42, timeLimitOverride: '',
    serverConfig: SERVER_CONFIG_DEFAULTS,
    slots: [{ slot: 0, host: true, name: 'Pilot', type: 1, level: 1, position: 0x70 }],
  });
  const scaled = new ServerMatchRoom({
    roomNumber: 921, run: 1, rule: 2, mapWireId: 0, matchSeed: 42, timeLimitOverride: '',
    serverConfig: SERVER_CONFIG_DEFAULTS,
    monsterOverrides: ov,
    slots: [{ slot: 0, host: true, name: 'Pilot', type: 1, level: 1, position: 0x70 }],
  });
  await baseline.init();
  await scaled.init();
  try {
    const baseMob = baseline.combat.enemies.find((e) => e.id < 128 && e.definition?.id !== 3 && e.maxHp > 0);
    const scaledMob = scaled.combat.enemies.find((e) => e.id === baseMob.id);
    assert.equal(scaledMob.maxHp, baseMob.maxHp * 2);
    assert.equal(scaledMob._damageMultiplier, 1.5);

    const boss = scaled.combat.enemies.find((e) => e.id < 128 && e.definition?.id === 3);
    assert.ok(boss, 'expected Bubbleboy (def 3) on Training Camp');
    assert.equal(boss.maxHp, 9999);
    assert.equal(boss.hp, 9999);
    assert.equal(boss._damageMultiplier, 3);
  } finally {
    baseline.stop();
    scaled.stop();
  }
});

test('evaluateSectorRewards and selectWeightedDropItem activate placeholder rules and flatten ph.* for Java', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-ph-active-'));
  const ratesFile = path.join(dir, 'rates.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const rates = {
    ...SECTOR_RATE_DEFAULTS,
    partyExpPercent: 10,
    placeholders: {
      clearMultiplier: 1.5,
      aliveMultiplier: 1.2,
      requiredLevelCoefficient: 10,
      eventDropMultiplier: 2,
      event: 'double-fun',
      byEvent: [{ event: 'double-fun', expMultiplier: 2, gigasMultiplier: 1.5, dropMultiplier: 1.5 }],
      byDifficulty: [{ difficulty: 'elite', expMultiplier: 1.5 }],
      byPartySize: [{ partySize: 4, partyExpPercent: 40, expMultiplier: 1.25 }],
      dropPoolFilters: [
        { itemId: 1110100, weight: 10, botType: 'patch', map: 0, difficulty: 'normal' },
        { itemId: 1120100, weight: 30, botType: 'patch', map: 0, difficulty: 'normal' },
        { itemId: 2110100, weight: 50, botType: 'surge', map: 0, difficulty: 'normal' },
      ],
    },
  };

  await saveSectorRates(rates, ratesFile);
  assert.deepEqual(await readSectorRates(ratesFile), rates);
  const raw = await fs.readFile(ratesFile, 'utf8');
  assert.match(raw, /^ph\.clearMultiplier=1\.5$/m);
  assert.match(raw, /^ph\.activeEvent\.expMultiplier=2$/m);
  assert.match(raw, /^ph\.byDiff\.elite\.expMultiplier=1\.5$/m);
  assert.match(raw, /^ph\.byParty\.4\.partyExpPercent=40$/m);
  assert.match(raw, /^ph\.dropFilterCount=3$/m);

  const soloNormal = evaluateSectorRewards(rates, SERVER_CONFIG_DEFAULTS, { map: 0, outcome: 'clear', kills: 10, partySize: 1, alive: true });
  const party4Elite = evaluateSectorRewards(rates, SERVER_CONFIG_DEFAULTS, { map: 3, outcome: 'clear', kills: 10, partySize: 4, alive: true });
  assert.ok(soloNormal.exp > 350, 'clear, event, alive, and requiredLevel modifiers should increase EXP');
  assert.equal(soloNormal.effectiveDropChanceMultiplier, 3);
  assert.ok(party4Elite.totalExp > soloNormal.totalExp);
  assert.equal(party4Elite.difficulty, 'elite');
  assert.equal(party4Elite.partyExp, Math.round(party4Elite.exp * 0.4));

  // Weighted drop filtering by botType (1 = patch, 2 = surge)
  const pickFirst = selectWeightedDropItem(rates.placeholders.dropPoolFilters, { map: 0, difficulty: 'normal', botType: 1 }, () => 5);
  assert.deepEqual(pickFirst, { itemId: 1110100, totalWeight: 40, candidateCount: 2 });
  const pickSecond = selectWeightedDropItem(rates.placeholders.dropPoolFilters, { map: 0, difficulty: 'normal', botType: 1 }, () => 25);
  assert.deepEqual(pickSecond, { itemId: 1120100, totalWeight: 40, candidateCount: 2 });
  const pickSurge = selectWeightedDropItem(rates.placeholders.dropPoolFilters, { map: 0, difficulty: 'normal', botType: 2 }, () => 0);
  assert.deepEqual(pickSurge, { itemId: 2110100, totalWeight: 50, candidateCount: 1 });
});

test('unified profile export/import, presets, rollback, schema, simulator, overrides API, and config.html Tab 7 work end-to-end', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-ai-e2e-'));
  const serverConfigFile = path.join(dir, 'server-config.properties');
  const ratesFile = path.join(dir, 'sector-rates.properties');
  const profanityOverridesFile = path.join(dir, 'profanity-overrides.json');
  const shopOverridesFile = path.join(dir, 'shop-overrides.properties');
  const monsterOverridesFile = path.join(dir, 'monster-overrides.json');
  const profileRollbackFile = path.join(dir, 'profile-rollback.json');
  const eventPageFile = path.join(dir, 'events.html');
  const marketPageFile = path.join(dir, 'market.html');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const server = await createApp({
    serverConfigFile,
    ratesFile,
    profanityOverridesFile,
    shopOverridesFile,
    monsterOverridesFile,
    profileRollbackFile,
    modulesFile: path.join(dir, 'modules.json'),
    modsDir: path.join(dir, 'mods'),
    eventPageFile,
    marketPageFile,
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

  // 1. Schema endpoint
  const schema = await (await fetch(origin + '/api/admin/schema')).json();
  assert.equal(schema.schemaVersion, PROFILE_SCHEMA_VERSION);
  assert.ok(schema.catalogs.sectorMapCount >= 31);
  assert.ok(schema.catalogs.shopItemCount > 2000);
  assert.equal(schema.catalogs.presetIds.length, SERVER_PROFILE_PRESETS.length);

  // 2. config.html Tab 7 structure
  const html = await (await fetch(origin + '/config.html')).text();
  for (const id of ['tab-ai', 'presets-panel', 'profile-panel', 'shop-overrides-panel', 'monster-overrides-panel', 'balance-sim-output']) {
    assert.ok(html.includes(`id="${id}"`), `config.html missing #${id}`);
  }

  // 3. Initial profile export
  const initProf = await (await fetch(origin + '/api/admin/profile')).json();
  assert.equal(initProf.profile.schemaVersion, 1);
  assert.equal(initProf.rollback.available, false);
  assert.equal(initProf.presets.length, 5);

  // 4. Shop & Monster override endpoints + /api/net-config propagation
  assert.equal((await reqJson('PUT', '/api/admin/shop-overrides', { items: { '1110100': { buyGigas: 777 } } }, 'https://evil.test')).status, 403);
  assert.equal((await reqJson('PUT', '/api/admin/shop-overrides', { items: { '1110100': { buyGigas: 777 } } })).status, 200);
  const netCfg = await (await fetch(origin + '/api/net-config')).json();
  assert.equal(netCfg.serverConfig.shopOverrides['1110100'].buyGigas, 777);

  assert.equal((await reqJson('PUT', '/api/admin/monster-overrides', { byMap: { '0': { hpMultiplier: 1.5 } } })).status, 200);

  // 5. Apply preset -> updates all layers & creates rollback snapshot
  const presetRes = await reqJson('POST', '/api/admin/profile/preset', { presetId: 'hardcore-boss-rush' });
  assert.equal(presetRes.status, 200);
  const presetBody = await presetRes.json();
  assert.equal(presetBody.profile.serverConfig.enemyHpMultiplier, 1.75);
  assert.equal(presetBody.profile.sectorRates.dropPool, 'off-shop-drops');
  assert.equal(presetBody.rollback.available, true);

  // 6. Rollback restores exact prior state including shop/monster overrides
  const rbRes = await reqJson('POST', '/api/admin/profile/rollback', {});
  assert.equal(rbRes.status, 200);
  const rbBody = await rbRes.json();
  assert.equal(rbBody.profile.serverConfig.enemyHpMultiplier, 1);
  assert.equal(rbBody.profile.shopOverrides.items['1110100'].buyGigas, 777);
  assert.equal(rbBody.profile.monsterOverrides.byMap['0'].hpMultiplier, 1.5);
  assert.equal(rbBody.rollback.available, false);

  // 7. Invalid profile import rejected (400) without mutating live files; CSRF rejected (403)
  assert.equal((await reqJson('PUT', '/api/admin/profile', { profile: initProf.profile }, 'https://evil.test')).status, 403);
  assert.equal((await reqJson('PUT', '/api/admin/profile', { profile: { serverConfig: { enemyHpMultiplier: 0 } } })).status, 400);
  assert.equal((await (await fetch(origin + '/api/admin/shop-overrides')).json()).items['1110100'].buyGigas, 777);

  // 8. Balance simulator (HTTP + warnings)
  const simRes = await (await reqJson('POST', '/api/admin/profile/simulate', {})).json();
  assert.ok(simRes.levelingCurve.length > 0);
  assert.equal(simRes.sectorProjections.length, 5);
  assert.ok(simRes.shopAffordability.length >= 1);

  const badSim = simulateProfileBalance({ serverConfig: { eventExpMultiplier: 0, enemyHpMultiplier: 6 } });
  assert.ok(badSim.warnings.some((w) => /EXP multiplier is 0/i.test(w)));
  assert.ok(badSim.warnings.some((w) => /enemy HP multiplier/i.test(w)));
});
