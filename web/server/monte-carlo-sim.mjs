import { validateServerProfile } from './server-profile.mjs';
import {
  SECTOR_MAP_METADATA,
  evaluateSectorRewards,
  selectWeightedDropItem,
} from './sector-rates.mjs';
import {
  BASE_SHOP_ITEMS,
  VALID_SHOP_ITEM_IDS,
  applyShopOverridesToItem,
} from './shop-overrides.mjs';

function createSeededRng(seed = 1337) {
  let s = (Math.trunc(Number(seed)) || 1337) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function summarize(values) {
  if (!values.length) return { mean: 0, p10: 0, p50: 0, p90: 0 };
  const sorted = values.slice().sort((a, b) => a - b);
  const mean = sorted.reduce((acc, v) => acc + v, 0) / sorted.length;
  const pick = (p) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
  return {
    mean: Number(mean.toFixed(1)),
    p10: Number(pick(0.1).toFixed(1)),
    p50: Number(pick(0.5).toFixed(1)),
    p90: Number(pick(0.9).toFixed(1)),
  };
}

function resolveDropRuleRate(dropRules, source, item, dropMultiplier) {
  const exact = dropRules.find((r) => r.source === source && r.item === item);
  if (!exact) return { rate: 0, count: 0 };
  const scaled = Math.max(0, Math.min(100, exact.rate * dropMultiplier));
  return { rate: scaled, count: exact.count ?? 1 };
}

function buildFallbackItemPool(dropPool, botType, characterLevel, serverConfig, shopOverrides) {
  const maxLv = characterLevel + (serverConfig.sectorDropLevelWindow ?? 10);
  const items = [];
  for (const base of BASE_SHOP_ITEMS.values()) {
    const eff = applyShopOverridesToItem(base, shopOverrides, serverConfig);
    if (dropPool === 'off-shop-drops') {
      if (eff.buyableOverride !== true && (base.buyGigas <= 0 && base.buyCoins <= 0)) {
        items.push(eff);
      }
      continue;
    }
    if (eff.buyableOverride === false || eff.buyGigas <= 0) continue;
    if (eff.level > maxLv) continue;
    if (dropPool === 'own-bot' && base.bot && base.bot !== 0 && base.bot !== botType) continue;
    items.push(eff);
  }
  return items;
}

export function simulateMonteCarloEconomy(profileInput = {}, options = {}) {
  const profile = validateServerProfile(profileInput, { mode: 'replace' });
  const { serverConfig, sectorRates, shopOverrides } = profile;

  const mapWireId = options.mapWireId === undefined ? 0 : Number(options.mapWireId);
  if (!Number.isInteger(mapWireId) || !SECTOR_MAP_METADATA.has(mapWireId)) {
    throw new RangeError(`Unknown Sector map wireId: ${options.mapWireId}`);
  }
  const meta = SECTOR_MAP_METADATA.get(mapWireId);

  const runs = options.runs === undefined ? 250 : Number(options.runs);
  if (!Number.isInteger(runs) || runs < 10 || runs > 2000) {
    throw new RangeError('runs must be an integer between 10 and 2000');
  }
  const partySize = options.partySize === undefined ? 1 : Number(options.partySize);
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > 4) {
    throw new RangeError('partySize must be an integer between 1 and 4');
  }
  const characterLevel = options.characterLevel === undefined ? meta.requiredLevel : Number(options.characterLevel);
  if (!Number.isInteger(characterLevel) || characterLevel < 1 || characterLevel > 125) {
    throw new RangeError('characterLevel must be an integer between 1 and 125');
  }
  const botType = options.botType === undefined ? 1 : Number(options.botType);
  if (!Number.isInteger(botType) || botType < 1 || botType > 3) {
    throw new RangeError('botType must be 1 (Patch), 2 (Surge), or 3 (Ram)');
  }
  const equippedLuck = options.equippedLuck === undefined ? 0 : Number(options.equippedLuck);
  if (!Number.isInteger(equippedLuck) || equippedLuck < 0 || equippedLuck > 500) {
    throw new RangeError('equippedLuck must be an integer between 0 and 500');
  }
  const killsPerRun = options.killsPerRun === undefined ? 40 : Number(options.killsPerRun);
  if (!Number.isInteger(killsPerRun) || killsPerRun < 1 || killsPerRun > 500) {
    throw new RangeError('killsPerRun must be an integer between 1 and 500');
  }
  const subBossKillsPerRun = options.subBossKillsPerRun === undefined ? 1 : Number(options.subBossKillsPerRun);
  if (!Number.isInteger(subBossKillsPerRun) || subBossKillsPerRun < 0 || subBossKillsPerRun > 20) {
    throw new RangeError('subBossKillsPerRun must be an integer between 0 and 20');
  }
  const bossKillsPerRun = options.bossKillsPerRun === undefined ? 1 : Number(options.bossKillsPerRun);
  if (!Number.isInteger(bossKillsPerRun) || bossKillsPerRun < 0 || bossKillsPerRun > 5) {
    throw new RangeError('bossKillsPerRun must be an integer between 0 and 5');
  }
  const elapsedSeconds = options.elapsedSeconds === undefined ? 240 : Number(options.elapsedSeconds);
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 10 || elapsedSeconds > 3600) {
    throw new RangeError('elapsedSeconds must be between 10 and 3600');
  }
  const clearRate = options.clearRate === undefined ? 0.9 : Number(options.clearRate);
  if (!Number.isFinite(clearRate) || clearRate < 0 || clearRate > 1) {
    throw new RangeError('clearRate must be between 0 and 1');
  }
  const seed = options.seed === undefined ? 1337 : Math.trunc(Number(options.seed));
  const targetItemIds = Array.isArray(options.targetItemIds) ? options.targetItemIds.map(Number) : [];
  if (targetItemIds.length > 10 || targetItemIds.some((id) => !VALID_SHOP_ITEM_IDS.has(id))) {
    throw new RangeError('targetItemIds must contain at most 10 valid item IDs');
  }

  const rng = createSeededRng(seed);
  const fallbackPool = buildFallbackItemPool(sectorRates.dropPool, botType, characterLevel, serverConfig, shopOverrides);
  const expValues = [];
  const gigasValues = [];
  const boxValues = [];
  const botStractValues = [];
  const droppedItemCounts = new Map();
  let clears = 0;

  for (let i = 0; i < runs; i++) {
    const cleared = rng() < clearRate;
    if (cleared) clears++;
    const outcome = cleared ? 'clear' : 'die';
    const kills = cleared ? killsPerRun : Math.floor(killsPerRun * 0.5);
    const rew = evaluateSectorRewards(sectorRates, serverConfig, {
      map: mapWireId,
      outcome,
      kills,
      partySize,
      alive: cleared,
      characterLevel,
      elapsedSeconds,
      equippedLuck,
    });
    expValues.push(rew.totalExp);
    gigasValues.push(rew.gigas);

    let boxesThisRun = 0;
    let botStractThisRun = 0;
    const sources = [
      ['normal', kills],
      ['subboss', cleared ? subBossKillsPerRun : 0],
      ['boss', cleared ? bossKillsPerRun : 0],
    ];
    for (const [source, rollKills] of sources) {
      if (rollKills <= 0) continue;
      const boxRule = resolveDropRuleRate(sectorRates.dropRules, source, 'box', rew.effectiveDropChanceMultiplier);
      if (boxRule.rate > 0) {
        for (let k = 0; k < rollKills; k++) {
          for (let c = 0; c < boxRule.count; c++) {
            if (rng() * 100 < boxRule.rate) {
              boxesThisRun++;
              const weighted = selectWeightedDropItem(
                sectorRates.placeholders?.dropPoolFilters ?? [],
                { botType, map: mapWireId, difficulty: meta.difficulty, source, playerLevel: characterLevel, outcome },
                (n) => Math.floor(rng() * n),
              );
              let pickedId = weighted?.itemId ?? null;
              if (pickedId === null && fallbackPool.length > 0) {
                pickedId = fallbackPool[Math.floor(rng() * fallbackPool.length)].id;
              }
              if (pickedId !== null) {
                droppedItemCounts.set(pickedId, (droppedItemCounts.get(pickedId) ?? 0) + 1);
              }
            }
          }
        }
      }
      if (sectorRates.botStractAmount > 0) {
        const bsRule = resolveDropRuleRate(sectorRates.dropRules, source, 'botStract', rew.effectiveDropChanceMultiplier);
        if (bsRule.rate > 0) {
          for (let k = 0; k < rollKills; k++) {
            for (let c = 0; c < bsRule.count; c++) {
              if (rng() * 100 < bsRule.rate) {
                botStractThisRun += sectorRates.botStractAmount;
              }
            }
          }
        }
      }
    }
    boxValues.push(boxesThisRun);
    botStractValues.push(botStractThisRun);
  }

  const expStats = summarize(expValues);
  const gigasStats = summarize(gigasValues);
  const boxStats = summarize(boxValues);
  const botStractStats = summarize(botStractValues);
  const runsPerHour = 3600 / elapsedSeconds;

  const topDroppedItems = [...droppedItemCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([itemId, count]) => ({
      itemId,
      name: BASE_SHOP_ITEMS.get(itemId)?.name ?? `Item #${itemId}`,
      count,
      dropRatePerRunPct: Number(((count / runs) * 100).toFixed(2)),
    }));

  const targetItems = targetItemIds.map((itemId) => {
    const base = BASE_SHOP_ITEMS.get(itemId);
    const eff = applyShopOverridesToItem(base, shopOverrides, serverConfig);
    const hits = droppedItemCounts.get(itemId) ?? 0;
    return {
      itemId,
      name: base.name,
      effectiveBuyGigas: eff.buyGigas,
      buyable: eff.buyableOverride !== false,
      dropHits: hits,
      dropRatePerRunPct: Number(((hits / runs) * 100).toFixed(2)),
      expectedRunsToDrop: hits > 0 ? Number((runs / hits).toFixed(1)) : null,
      expectedRunsToAfford: (eff.buyGigas > 0 && gigasStats.mean > 0) ? Math.ceil(eff.buyGigas / gigasStats.mean) : (eff.buyGigas === 0 ? 0 : null),
    };
  });

  const warnings = [];
  if (sectorRates.dropRules.length === 0) {
    warnings.push('No dropRules configured — reward boxes will never drop in Sector.');
  }
  if (gigasStats.mean <= 0 && serverConfig.shopGigasPriceMultiplier > 0) {
    warnings.push('Mean Gigas per run is 0 while shop Gigas prices are positive.');
  }
  if (fallbackPool.length === 0 && (sectorRates.placeholders?.dropPoolFilters?.length ?? 0) === 0) {
    warnings.push(`Fallback item pool (${sectorRates.dropPool}) is empty at Lv ${characterLevel}.`);
  }

  return {
    schemaVersion: profile.schemaVersion,
    name: profile.name,
    options: {
      mapWireId,
      mapName: meta.name,
      difficulty: meta.difficulty,
      runs,
      partySize,
      characterLevel,
      botType,
      equippedLuck,
      killsPerRun,
      subBossKillsPerRun,
      bossKillsPerRun,
      elapsedSeconds,
      clearRate,
      seed,
    },
    actualClearRatePct: Number(((clears / runs) * 100).toFixed(1)),
    expPerRun: expStats,
    gigasPerRun: gigasStats,
    boxesPerRun: boxStats,
    botStractPerRun: botStractStats,
    expPerHour: Math.round(expStats.mean * runsPerHour),
    gigasPerHour: Math.round(gigasStats.mean * runsPerHour),
    topDroppedItems,
    targetItems,
    economyHealth: {
      guildCreateGigasCost: serverConfig.guildCreateGigasCost,
      runsToCreateGuild: gigasStats.mean > 0 ? Math.ceil(serverConfig.guildCreateGigasCost / gigasStats.mean) : null,
      shopGigasPriceMultiplier: serverConfig.shopGigasPriceMultiplier,
      fallbackPoolSize: fallbackPool.length,
    },
    warnings,
  };
}
