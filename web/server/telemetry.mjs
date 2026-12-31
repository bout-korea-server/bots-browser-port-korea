import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const telemetryFile = process.env.BOTS_TELEMETRY_FILE ||
  fileURLToPath(new URL('../../runtime/state/telemetry.json', import.meta.url));

const RECENT_MATCHES_LIMIT = 50;
const SHOP_ITEMS_LIMIT = 100;

function createEmptyState() {
  const now = new Date().toISOString();
  return {
    version: 1,
    startedAt: now,
    updatedAt: now,
    totals: {
      matches: 0,
      clears: 0,
      defeats: 0,
      timeouts: 0,
      totalKills: 0,
      totalDeaths: 0,
      bossKills: 0,
    },
    matchesByMode: {
      sector: { matches: 0, clears: 0, defeats: 0, timeouts: 0, totalDurationSec: 0 },
      battleIndividual: { matches: 0, clears: 0, defeats: 0, timeouts: 0, totalDurationSec: 0 },
      battleTeam: { matches: 0, clears: 0, defeats: 0, timeouts: 0, totalDurationSec: 0 },
      base: { matches: 0, clears: 0, defeats: 0, timeouts: 0, totalDurationSec: 0 },
    },
    sectorByMap: {},
    economy: {
      gigasEarned: 0,
      expEarned: 0,
      boxesDropped: 0,
      gigasSpentShop: 0,
      coinsSpentShop: 0,
      gigasRefundedSell: 0,
      shopPurchaseCount: 0,
      shopSellCount: 0,
      shopPurchasesByItemId: {},
    },
    recentMatches: [],
  };
}

function modeKeyForRule(rule) {
  if (rule === 0) return 'battleIndividual';
  if (rule === 1) return 'battleTeam';
  if (rule === 3) return 'base';
  return 'sector';
}

function normalizeOutcome(outcome) {
  const s = String(outcome ?? '').toLowerCase();
  if (s === 'clear' || s === 'win' || s === 'victory') return 'clear';
  if (s === 'timeout' || s === 'timeover') return 'timeout';
  return 'die';
}

function pruneShopItems(map) {
  const entries = Object.entries(map);
  if (entries.length <= SHOP_ITEMS_LIMIT) return map;
  entries.sort((a, b) => (b[1].count ?? 0) - (a[1].count ?? 0));
  return Object.fromEntries(entries.slice(0, SHOP_ITEMS_LIMIT));
}

async function writeJsonAtomic(file, data) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, JSON.stringify(data, null, 2) + '\n', { flag: 'wx', encoding: 'utf8' });
    await fs.rename(temp, file);
  } finally {
    await fs.rm(temp, { force: true });
  }
}

function mergeLoadedState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;
  if (typeof raw.startedAt === 'string') base.startedAt = raw.startedAt;
  if (typeof raw.updatedAt === 'string') base.updatedAt = raw.updatedAt;
  if (raw.totals && typeof raw.totals === 'object') Object.assign(base.totals, raw.totals);
  if (raw.matchesByMode && typeof raw.matchesByMode === 'object') {
    for (const k of Object.keys(base.matchesByMode)) {
      if (raw.matchesByMode[k] && typeof raw.matchesByMode[k] === 'object') {
        Object.assign(base.matchesByMode[k], raw.matchesByMode[k]);
      }
    }
  }
  if (raw.sectorByMap && typeof raw.sectorByMap === 'object' && !Array.isArray(raw.sectorByMap)) {
    base.sectorByMap = structuredClone(raw.sectorByMap);
  }
  if (raw.economy && typeof raw.economy === 'object') {
    Object.assign(base.economy, raw.economy);
    base.economy.shopPurchasesByItemId = raw.economy.shopPurchasesByItemId && typeof raw.economy.shopPurchasesByItemId === 'object'
      ? structuredClone(raw.economy.shopPurchasesByItemId)
      : {};
  }
  if (Array.isArray(raw.recentMatches)) {
    base.recentMatches = raw.recentMatches.slice(0, RECENT_MATCHES_LIMIT);
  }
  return base;
}

export function createTelemetryCollector({ file = telemetryFile, debounceMs = 400 } = {}) {
  let state = createEmptyState();
  let loaded = false;
  let loadPromise = null;
  let saveTimer = null;
  let writeChain = Promise.resolve();

  async function ensureLoaded() {
    if (loaded) return;
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      try {
        const raw = await fs.readFile(file, 'utf8');
        state = mergeLoadedState(JSON.parse(raw));
      } catch (error) {
        if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) {
          throw error;
        }
        state = createEmptyState();
      }
      loaded = true;
      loadPromise = null;
    })();
    return loadPromise;
  }

  function scheduleSave() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void flush();
    }, debounceMs);
    saveTimer.unref?.();
  }

  async function flush() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    if (!loaded) return;
    state.economy.shopPurchasesByItemId = pruneShopItems(state.economy.shopPurchasesByItemId);
    const snapshot = structuredClone(state);
    writeChain = writeChain.then(() => writeJsonAtomic(file, snapshot)).catch(() => {});
    return writeChain;
  }

  function recordMatch({
    rule = 2,
    mapWireId = 0,
    mapName = '',
    outcome = 'clear',
    durationSec = 0,
    partySize = 1,
    totalKills = 0,
    totalDeaths = 0,
    bossKills = 0,
    gigasAwarded = 0,
    expAwarded = 0,
    boxesDropped = 0,
  } = {}) {
    if (!loaded) {
      void ensureLoaded().then(() => recordMatch({
        rule, mapWireId, mapName, outcome, durationSec, partySize,
        totalKills, totalDeaths, bossKills, gigasAwarded, expAwarded, boxesDropped,
      }));
      return;
    }
    const normOutcome = normalizeOutcome(outcome);
    const modeKey = modeKeyForRule(rule);
    const dur = Math.max(0, Number(durationSec) || 0);
    const pSize = Math.max(1, Math.trunc(Number(partySize) || 1));
    const kills = Math.max(0, Math.trunc(Number(totalKills) || 0));
    const deaths = Math.max(0, Math.trunc(Number(totalDeaths) || 0));
    const bKills = Math.max(0, Math.trunc(Number(bossKills) || 0));
    const gigas = Math.max(0, Math.trunc(Number(gigasAwarded) || 0));
    const exp = Math.max(0, Math.trunc(Number(expAwarded) || 0));
    const boxes = Math.max(0, Math.trunc(Number(boxesDropped) || 0));

    state.updatedAt = new Date().toISOString();
    state.totals.matches += 1;
    if (normOutcome === 'clear') state.totals.clears += 1;
    else if (normOutcome === 'timeout') state.totals.timeouts += 1;
    else state.totals.defeats += 1;
    state.totals.totalKills += kills;
    state.totals.totalDeaths += deaths;
    state.totals.bossKills += bKills;

    const m = state.matchesByMode[modeKey];
    m.matches += 1;
    m.totalDurationSec = Number((m.totalDurationSec + dur).toFixed(2));
    if (normOutcome === 'clear') m.clears += 1;
    else if (normOutcome === 'timeout') m.timeouts += 1;
    else m.defeats += 1;

    if (rule === 2) {
      const key = String(mapWireId);
      const entry = state.sectorByMap[key] ?? {
        mapWireId: Number(mapWireId),
        name: mapName || `Map ${mapWireId}`,
        runs: 0,
        clears: 0,
        defeats: 0,
        timeouts: 0,
        totalDurationSec: 0,
        totalKills: 0,
        totalDeaths: 0,
        bossKills: 0,
        totalPartySize: 0,
      };
      if (mapName && !entry.name) entry.name = mapName;
      entry.runs += 1;
      if (normOutcome === 'clear') entry.clears += 1;
      else if (normOutcome === 'timeout') entry.timeouts += 1;
      else entry.defeats += 1;
      entry.totalDurationSec = Number((entry.totalDurationSec + dur).toFixed(2));
      entry.totalKills += kills;
      entry.totalDeaths += deaths;
      entry.bossKills += bKills;
      entry.totalPartySize += pSize;
      state.sectorByMap[key] = entry;
    }

    state.economy.gigasEarned += gigas;
    state.economy.expEarned += exp;
    state.economy.boxesDropped += boxes;

    state.recentMatches.unshift({
      at: state.updatedAt,
      rule,
      mode: modeKey,
      mapWireId: Number(mapWireId),
      mapName: mapName || `Map ${mapWireId}`,
      outcome: normOutcome,
      durationSec: Number(dur.toFixed(2)),
      partySize: pSize,
      totalKills: kills,
      totalDeaths: deaths,
      bossKills: bKills,
      gigasAwarded: gigas,
      expAwarded: exp,
      boxesDropped: boxes,
    });
    if (state.recentMatches.length > RECENT_MATCHES_LIMIT) {
      state.recentMatches.length = RECENT_MATCHES_LIMIT;
    }

    scheduleSave();
  }

  function recordShopTransaction({ type, itemId, itemName = '', gigas = 0, coins = 0 } = {}) {
    if (!loaded) {
      void ensureLoaded().then(() => recordShopTransaction({ type, itemId, itemName, gigas, coins }));
      return;
    }
    const g = Math.max(0, Math.trunc(Number(gigas) || 0));
    const c = Math.max(0, Math.trunc(Number(coins) || 0));
    state.updatedAt = new Date().toISOString();
    if (type === 'sell') {
      state.economy.shopSellCount += 1;
      state.economy.gigasRefundedSell += g;
    } else if (type === 'buy' || type === 'buy-coin') {
      state.economy.shopPurchaseCount += 1;
      state.economy.gigasSpentShop += g;
      state.economy.coinsSpentShop += c;
      if (itemId !== undefined && itemId !== null && itemId !== '') {
        const key = String(itemId);
        const cur = state.economy.shopPurchasesByItemId[key] ?? {
          itemId: Number(itemId),
          name: itemName || `Item #${itemId}`,
          count: 0,
          gigasSpent: 0,
          coinsSpent: 0,
        };
        if (itemName && cur.name.startsWith('Item #')) cur.name = itemName;
        cur.count += 1;
        cur.gigasSpent += g;
        cur.coinsSpent += c;
        state.economy.shopPurchasesByItemId[key] = cur;
      }
    }
    scheduleSave();
  }

  async function getSnapshot() {
    await ensureLoaded();
    const copy = structuredClone(state);
    const enrichedMaps = {};
    for (const [k, m] of Object.entries(copy.sectorByMap)) {
      enrichedMaps[k] = {
        ...m,
        clearRatePct: m.runs > 0 ? Number(((m.clears / m.runs) * 100).toFixed(1)) : 0,
        avgDurationSec: m.runs > 0 ? Number((m.totalDurationSec / m.runs).toFixed(1)) : 0,
        avgPartySize: m.runs > 0 ? Number((m.totalPartySize / m.runs).toFixed(2)) : 0,
      };
    }
    const topShopItems = Object.values(copy.economy.shopPurchasesByItemId)
      .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
      .slice(0, 20);
    copy.sectorByMap = enrichedMaps;
    copy.economy.netGigasFlow = copy.economy.gigasEarned + copy.economy.gigasRefundedSell - copy.economy.gigasSpentShop;
    copy.economy.topShopItems = topShopItems;
    return copy;
  }

  async function reset() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    loaded = true;
    state = createEmptyState();
    await flush();
    return getSnapshot();
  }

  // Kick off background load so synchronous record* calls rarely need to defer.
  void ensureLoaded();

  return {
    recordMatch,
    recordShopTransaction,
    getSnapshot,
    reset,
    flush,
  };
}
