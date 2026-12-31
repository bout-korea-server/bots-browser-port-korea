import {localizedCatalogue,syncKoreanCatalogue,syncAccountDisplayName,withLocalizedAccountNames} from './server/ko-catalog-db.mjs';
import {koreanAccountCredentials} from './server/ko-account.mjs';
import {validateUiProfile} from './src/ui-overrides.js';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import zlib from 'node:zlib';
import { promisify } from 'node:util';
import { discoverChannelsLocal, ProtocolError } from './server/legacy-protocol.mjs';
import { ClientSessions } from './server/client-session.mjs';
import { RoomMatchRelay } from './server/ws-relay.mjs';
import { createOriginPolicy } from './server/origin-policy.mjs';
import { createRateLimiter, resolveClientIp } from './server/rate-limit.mjs';
import { WebRtcGateway } from './server/webrtc-gateway.mjs';
import { MatchAuthorityManager } from './server/match-authority.mjs';
import { NET_PROTOCOL_VERSION } from './src/net-protocol.js';
import {parseSoundSct, parseSoundTxt} from './src/native-audio.js';
import { encodeBinaryMesh } from './src/binary-mesh.js';
import {readSectorRates,saveSectorRates,SECTOR_RATE_DEFAULTS} from './server/sector-rates.mjs';
import {
  SERVER_CONFIG_DEFAULTS,
  readServerConfig,
  saveServerConfig,
  writeServerNotice,
} from './server/server-config.mjs';
import {
  getProfanityState,
  updateProfanityTerm,
  findMatchingProfanity,
  loadEffectiveSlangs,
} from './server/profanity-filter.mjs';
import {
  readShopOverrides,
  saveShopOverrides,
  shopOverridesFile as defaultShopOverridesFile,
} from './server/shop-overrides.mjs';
import {
  readMonsterOverrides,
  saveMonsterOverrides,
  monsterOverridesFile as defaultMonsterOverridesFile,
} from './server/monster-overrides.mjs';
import {
  readClassOverrides,
  saveClassOverrides,
  classOverridesFile as defaultClassOverridesFile,
} from './server/class-overrides.mjs';
import {
  scheduledEventsFile as defaultScheduledEventsFile,
  eventBaselineFile as defaultEventBaselineFile,
  createEventScheduler,
} from './server/event-scheduler.mjs';
import {
  SERVER_PROFILE_PRESETS,
  listServerProfilePresets,
  exportServerProfile,
  validateServerProfile,
  diffServerProfiles,
  applyServerProfile,
  rollbackServerProfile,
  hasRollbackSnapshot,
  listProfileHistory,
  restoreProfileHistory,
  simulateProfileBalance,
  getAdminConfigSchema,
  profileRollbackFile as defaultProfileRollbackFile,
  profileHistoryFile as defaultProfileHistoryFile,
} from './server/server-profile.mjs';
import {
  profileProposalsFile as defaultProfileProposalsFile,
  listProposals,
  createProposal,
  approveProposal,
  rejectProposal,
} from './server/profile-proposals.mjs';
import {
  telemetryFile as defaultTelemetryFile,
  createTelemetryCollector,
} from './server/telemetry.mjs';
import { simulateMonteCarloEconomy } from './server/monte-carlo-sim.mjs';
import { simulateHeadlessCombat } from './server/combat-sim.mjs';
import {
  AccountError,
  closeMariaDbPools,
  defaultAccountAdmin,
  registerAccount as defaultRegisterAccount,
  backupsDir as defaultBackupsDir,
  BACKUP_FILENAME_RE,
} from './server/account-admin.mjs';
import {
  DEFAULT_EVENT_PAGE,
  DEFAULT_MARKET_PAGE,
  EVENT_PAGE_LIMIT,
  EVENT_PAGE_CSP,
  readEventPage,
  readMarketPage,
  saveEventPage,
  saveMarketPage,
} from './server/event-page.mjs';
import {
  ModuleHost,
  defaultModulesFile,
  defaultModsDir,
} from './server/modules/host.mjs';
import { BUILTIN_MODULES } from './server/modules/builtins.mjs';
import { isDebugSessionAuthorized } from './server/modules/debug-mode.mjs';

import { MESHES_DIR, GAME_DATA_DIR } from './server/paths.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CLIENT = GAME_DATA_DIR;
const EXTRACTED = MESHES_DIR;
const THREE = path.resolve(HERE, 'node_modules/three');
const TEXTURE = /\.(?:tga|dds|png|jpe?g|[bovf][a-z0-9][0-3])$/i;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const brotliCompressAsync = promisify(zlib.brotliCompress);
const gzipAsync = promisify(zlib.gzip);

export function normalizeAssetBaseUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(trimmed) ? trimmed : '';
}

export function containedPath(root, relative) {
  if (typeof relative !== 'string' || relative.includes('\0') || relative.includes(':') || /(^|[\\/])\.\.([\\/]|$)/.test(relative)) throw new Error('Invalid path');
  const resolved = path.resolve(root, relative);
  if (!resolved.startsWith(root + path.sep)) throw new Error('Invalid path');
  return resolved;
}

async function safeFile(root, relative) {
  const target = containedPath(root, relative);
  const real = await fs.realpath(target);
  if (!real.toLowerCase().startsWith((await fs.realpath(root)).toLowerCase() + path.sep)) throw new Error('Invalid path');
  const stat = await fs.stat(real);
  if (!stat.isFile()) throw new Error('Not a file');
  return { target: real, stat };
}

function json(res, data, status = 200, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...headers });
  res.end(JSON.stringify(data));
}

function checkPort(port) {
  return new Promise(resolve => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let settled = false;
    const finish = open => { if (settled) return; settled = true; socket.destroy(); resolve({ port, open }); };
    socket.setTimeout(500, () => finish(false));
    socket.on('connect', () => finish(true));
    socket.on('error', () => finish(false));
  });
}

export async function createApp({
  ratesFile,
  serverConfigFile,
  profanityOverridesFile,
  shopOverridesFile = defaultShopOverridesFile,
  monsterOverridesFile = defaultMonsterOverridesFile,
  classOverridesFile = defaultClassOverridesFile,
  scheduledEventsFile = defaultScheduledEventsFile,
  eventBaselineFile = defaultEventBaselineFile,
  profileRollbackFile = defaultProfileRollbackFile,
  profileHistoryFile = defaultProfileHistoryFile,
  profileProposalsFile = defaultProfileProposalsFile,
  telemetryFile = defaultTelemetryFile,
  telemetry = createTelemetryCollector({ file: telemetryFile }),
  modulesFile = defaultModulesFile,
  modsDir = defaultModsDir,
  moduleHost = null,
  noticeFile,
  eventPageFile,
  marketPageFile,
  registerAccount = defaultRegisterAccount,
  accountAdmin = defaultAccountAdmin,
  backupsDir = defaultBackupsDir,
  sessions = new ClientSessions({ accountAdmin, serverConfigFile, profanityOverridesFile }),
  originPolicy = createOriginPolicy(),
  webrtcGateway = null,
  matchAuthority = null,
  assetBaseUrl = process.env.BOTS_ASSET_BASE_URL ?? '',
  assetVersion = process.env.BOTS_ASSET_VERSION ?? 'v4-ko-wide-stable-rgba',
  compressedCacheMaxBytes = 128 * 1024 * 1024,
  rateLimits = {},
} = {}) {
  const authLimiter = createRateLimiter({ windowMs: 60_000, max: Number(process.env.BOTS_RATE_LIMIT_AUTH_MAX ?? 30), ...rateLimits.auth });
  const registerLimiter = createRateLimiter({ windowMs: 300_000, max: Number(process.env.BOTS_RATE_LIMIT_REGISTER_MAX ?? 15), ...rateLimits.register });
  const guestStartLimiter = createRateLimiter({ windowMs: 600_000, max: Number(process.env.BOTS_RATE_LIMIT_GUEST_MAX ?? 5), ...rateLimits.guestStart });
  const wsUpgradeLimiter = createRateLimiter({ windowMs: 60_000, max: Number(process.env.BOTS_RATE_LIMIT_WS_MAX ?? 60), ...rateLimits.wsUpgrade });
  const chatLimiter = createRateLimiter({ windowMs: 10_000, max: Number(process.env.BOTS_RATE_LIMIT_CHAT_MAX ?? 15), ...rateLimits.chat });
  const socialWriteLimiter = createRateLimiter({ windowMs: 60_000, max: Number(process.env.BOTS_RATE_LIMIT_SOCIAL_MAX ?? 40), ...rateLimits.socialWrite });
  const clientActionLimiter = createRateLimiter({ windowMs: 10_000, max: Number(process.env.BOTS_RATE_LIMIT_CLIENT_MAX ?? 120), ...rateLimits.clientAction });
  const channelsLimiter = createRateLimiter({ windowMs: 60_000, max: Number(process.env.BOTS_RATE_LIMIT_CHANNELS_MAX ?? 30), ...rateLimits.channels });
  const enforceRateLimit = (limiter, req, res, keyOverride = null) => {
    const rl = limiter.consume(keyOverride ?? resolveClientIp(req, originPolicy));
    if (!rl.allowed) {
      json(res, { error: 'Too many requests. Please try again shortly.', code: 'RATE_LIMITED', retryAfter: rl.retryAfterSec }, 429, { 'Retry-After': String(rl.retryAfterSec) });
      return false;
    }
    return true;
  };
  const normalizedAssetBaseUrl = normalizeAssetBaseUrl(assetBaseUrl);
  const compressedCache = new Map();
  const compressedInFlight = new Map();
  const textureCompressibleCache = new Map();
  let compressedCacheBytes = 0;
  let compressedCacheHits = 0;
  let compressedCacheMisses = 0;

  function storeInCompressedCache(key, buf) {
    if (buf.length > compressedCacheMaxBytes || buf.length > 20 * 1024 * 1024) return;
    compressedCache.set(key, buf);
    compressedCacheBytes += buf.length;
    while (compressedCacheBytes > compressedCacheMaxBytes && compressedCache.size > 1) {
      const oldestKey = compressedCache.keys().next().value;
      const oldestVal = compressedCache.get(oldestKey);
      compressedCache.delete(oldestKey);
      compressedCacheBytes -= oldestVal.length;
    }
  }

  async function isCompressibleTexture(targetPath, stat) {
    const key = `${targetPath}:${stat.size}:${Math.trunc(stat.mtimeMs)}`;
    if (textureCompressibleCache.has(key)) return textureCompressibleCache.get(key);
    let compressible = false;
    let handle;
    try {
      handle = await fs.open(targetPath, 'r');
      const hdr = Buffer.alloc(4);
      const { bytesRead } = await handle.read(hdr, 0, 4, 0);
      const isJpeg = bytesRead >= 3 && hdr[0] === 0xff && hdr[1] === 0xd8 && hdr[2] === 0xff;
      const isPng = bytesRead >= 4 && hdr[0] === 0x89 && hdr[1] === 0x50 && hdr[2] === 0x4e && hdr[3] === 0x47;
      compressible = bytesRead >= 4 && !isJpeg && !isPng;
    } catch {
      compressible = false;
    } finally {
      await handle?.close().catch(() => {});
    }
    if (textureCompressibleCache.size > 4096) textureCompressibleCache.clear();
    textureCompressibleCache.set(key, compressible);
    return compressible;
  }

  async function getCompressedBuffer(targetPath, stat, encoding, { isMesh = false, minifyJson = false } = {}) {
    const variant = minifyJson ? 'min' : 'raw';
    const key = `${targetPath}:${stat.size}:${Math.trunc(stat.mtimeMs)}:${variant}:${encoding}`;
    if (compressedCache.has(key)) {
      const hit = compressedCache.get(key);
      compressedCache.delete(key);
      compressedCache.set(key, hit);
      compressedCacheHits++;
      return hit;
    }
    if (compressedInFlight.has(key)) {
      compressedCacheHits++;
      return compressedInFlight.get(key);
    }
    compressedCacheMisses++;
    const promise = (async () => {
      let raw = await fs.readFile(targetPath);
      if (minifyJson) {
        try { raw = Buffer.from(JSON.stringify(JSON.parse(raw.toString('utf8')))); } catch {}
      }
      const out = encoding === 'br'
        ? await brotliCompressAsync(raw, {
            params: { [zlib.constants.BROTLI_PARAM_QUALITY]: isMesh ? 4 : 5 },
          })
        : await gzipAsync(raw, { level: 6 });
      storeInCompressedCache(key, out);
      return out;
    })().finally(() => {
      compressedInFlight.delete(key);
    });
    compressedInFlight.set(key, promise);
    return promise;
  }

  async function getBinaryMeshBuffer(targetPath, stat, encoding) {
    const key = `${targetPath}:${stat.size}:${Math.trunc(stat.mtimeMs)}:bm01:${encoding ?? 'raw'}`;
    if (compressedCache.has(key)) {
      const hit = compressedCache.get(key);
      compressedCache.delete(key);
      compressedCache.set(key, hit);
      compressedCacheHits++;
      return hit;
    }
    if (compressedInFlight.has(key)) {
      compressedCacheHits++;
      return compressedInFlight.get(key);
    }
    compressedCacheMisses++;
    const promise = (async () => {
      const rawJson = await fs.readFile(targetPath, 'utf8');
      const encoded = encodeBinaryMesh(JSON.parse(rawJson));
      const binBuf = Buffer.from(encoded.buffer, encoded.byteOffset, encoded.byteLength);
      const out = encoding === 'br'
        ? await brotliCompressAsync(binBuf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } })
        : encoding === 'gzip'
          ? await gzipAsync(binBuf, { level: 6 })
          : binBuf;
      storeInCompressedCache(key, out);
      return out;
    })().finally(() => {
      compressedInFlight.delete(key);
    });
    compressedInFlight.set(key, promise);
    return promise;
  }
  if (!sessions.accountAdmin && accountAdmin) {
    sessions.accountAdmin = accountAdmin;
  }
  if (serverConfigFile && !sessions.serverConfigFile) {
    sessions.serverConfigFile = serverConfigFile;
  }
  if (profanityOverridesFile && !sessions.profanityOverridesFile) {
    sessions.profanityOverridesFile = profanityOverridesFile;
  }
  if (telemetry && !sessions.telemetry) {
    sessions.telemetry = telemetry;
  }
  const resolvedModuleHost = moduleHost ?? new ModuleHost({ modulesFile, modsDir, builtins: BUILTIN_MODULES });
  await resolvedModuleHost.init();
  sessions.moduleHost = resolvedModuleHost;
  const authority = matchAuthority ?? new MatchAuthorityManager({ sessions, serverConfigFile, ratesFile, monsterOverridesFile, classOverridesFile, telemetry, moduleHost: resolvedModuleHost });
  sessions.matchAuthority = authority;
  sessions.strictAuthoritativeMatches = true;
  resolvedModuleHost.setContext({
    sessions,
    accountAdmin,
    serverConfigFile,
    originPolicy,
    matchAuthority: authority,
    telemetry,
  });
  const eventScheduler = createEventScheduler({
    files: {
      serverConfigFile,
      ratesFile,
      profanityOverridesFile,
      shopOverridesFile,
      monsterOverridesFile,
      classOverridesFile,
      eventPageFile,
      marketPageFile,
      profileRollbackFile,
      profileHistoryFile,
      profileProposalsFile,
      accountAdmin,
    },
    eventsFile: scheduledEventsFile,
    baselineFile: eventBaselineFile,
    broadcastNotice: (msg) => sessions.broadcastNotice?.(msg) ?? 0,
  });
  eventScheduler.start();
  const rtc = webrtcGateway ?? new WebRtcGateway({
    onBinaryMessage: (peer, bytes) => { matchRelay.touchPeer(peer); authority.onPeerBinary(peer, bytes); },
    sendSignal: (peer, msg) => matchRelay.sendJson(peer, msg),
    sendWsBinary: (peer, bytes) => matchRelay.sendBinary(peer, bytes),
  });
  authority.setWebRtcGateway(rtc);
  const matchRelay = new RoomMatchRelay(sessions, {
    matchAuthority: authority,
    webrtcGateway: rtc,
    originPolicy,
  });
  authority.setRelay(matchRelay);
  const COMPRESSIBLE_EXT = new Set(['.json', '.js', '.css', '.html']);

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host ?? '';
      if (!originPolicy.isHostAllowed(req)) return json(res, { error: originPolicy.publicPlay ? 'Invalid host' : 'Local requests only' }, 403);
      const url = new URL(req.url, 'http://127.0.0.1');
      const isJsonSameOrigin = () => {
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) return false;
        if (originPolicy.isOriginAllowed(req, { requireHeader: true })) return true;
        if (!req.headers.origin && originPolicy.hasValidAdminToken(req)) return true;
        return false;
      };
      const makeProfileFiles = () => ({
        serverConfigFile,
        ratesFile,
        profanityOverridesFile,
        shopOverridesFile,
        monsterOverridesFile,
        classOverridesFile,
        eventPageFile,
        marketPageFile,
        profileRollbackFile,
        profileHistoryFile,
        profileProposalsFile,
        modulesFile,
        moduleHost: resolvedModuleHost,
        accountAdmin,
      });
      const secureCookie = originPolicy.isHttps(req) ? '; Secure' : '';

      if(url.pathname==='/api/health' && req.method==='GET')return json(res,{service:'bots-browser-port',version:'0.2.0',publicPlay:originPolicy.publicPlay});
      if(url.pathname==='/api/net-config' && req.method==='GET'){
        const [cfg, shopOv] = await Promise.all([
          readServerConfig(serverConfigFile),
          readShopOverrides(shopOverridesFile),
        ]);
        return json(res,{
          protocolVersion:NET_PROTOCOL_VERSION,
          authoritativeMatches:true,
          tickRate:60,
          snapshotRate:30,
          publicPlay:originPolicy.publicPlay,
          serverConfig:{
            lobbyMarketButtonEnabled:cfg.lobbyMarketButtonEnabled,
            lobbyEventsButtonEnabled:cfg.lobbyEventsButtonEnabled,
            registrationEnabled:cfg.registrationEnabled,
            tradeEnabled:cfg.tradeEnabled,
            giftsEnabled:cfg.giftsEnabled,
            memosEnabled:cfg.memosEnabled,
            guildsEnabled:cfg.guildsEnabled,
            pvpModeEnabled:cfg.pvpModeEnabled,
            baseModeEnabled:cfg.baseModeEnabled,
            maxRoomsPerChannel:cfg.maxRoomsPerChannel,
            maxPlayersPerRoom:cfg.maxPlayersPerRoom,
            shopGigasPriceMultiplier:cfg.shopGigasPriceMultiplier,
            shopCoinPriceMultiplier:cfg.shopCoinPriceMultiplier,
            shopSellPriceMultiplier:cfg.shopSellPriceMultiplier,
            shopOverrides:shopOv.items,
            shopBulkRules:shopOv.bulkRules??[],
            guildCreateMinLevel:cfg.guildCreateMinLevel,
            guildCreateGigasCost:cfg.guildCreateGigasCost,
            guildExpandBaseCost:cfg.guildExpandBaseCost,
            levelCap:cfg.levelCap,
            sectorLevelGate:cfg.sectorLevelGate,
          },
          ...(normalizedAssetBaseUrl ? { assetBaseUrl: normalizedAssetBaseUrl } : {}),
          assetVersion,
          binaryMeshes: true,
          modules: resolvedModuleHost.getClientModules(),
          ...rtc.getClientIceConfig(),
        });
      }
      if(url.pathname==='/api/registration-config' && req.method==='GET'){
        const cfg = await readServerConfig(serverConfigFile);
        const allowCustomRegistrationCoins = !originPolicy.publicPlay && Boolean(cfg.allowCustomRegistrationCoins);
        return json(res,{
          registrationEnabled:cfg.registrationEnabled,
          defaultStartingCoins:cfg.defaultStartingCoins,
          allowCustomRegistrationCoins,
          publicPlay:originPolicy.publicPlay,
        });
      }
      if(url.pathname==='/events.html'&&req.method==='GET'){
        const html=await readEventPage(eventPageFile);
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
          'X-Content-Type-Options':'nosniff','Content-Security-Policy':EVENT_PAGE_CSP});
        return res.end(html);
      }
      if(url.pathname==='/market.html'&&req.method==='GET'){
        const html=await readMarketPage(marketPageFile);
        res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
          'X-Content-Type-Options':'nosniff','Content-Security-Policy':EVENT_PAGE_CSP});
        return res.end(html);
      }
      if(url.pathname==='/api/event-page'){
        if(req.method==='GET')return json(res,{html:await readEventPage(eventPageFile),defaultHtml:DEFAULT_EVENT_PAGE});
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(!isJsonSameOrigin())
          return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){
          length+=chunk.length;
          if(length>6*EVENT_PAGE_LIMIT+128)return json(res,{error:'Request too large'},413);
          chunks.push(chunk);
        }
        try {
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,{html:await saveEventPage(input?.html,eventPageFile),defaultHtml:DEFAULT_EVENT_PAGE});
        } catch(error) {
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not save the Event page'},500);
        }
      }
      if(url.pathname==='/api/market-page'){
        if(req.method==='GET')return json(res,{html:await readMarketPage(marketPageFile),defaultHtml:DEFAULT_MARKET_PAGE});
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(!isJsonSameOrigin())
          return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){
          length+=chunk.length;
          if(length>6*EVENT_PAGE_LIMIT+128)return json(res,{error:'Request too large'},413);
          chunks.push(chunk);
        }
        try {
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,{html:await saveMarketPage(input?.html,marketPageFile),defaultHtml:DEFAULT_MARKET_PAGE});
        } catch(error) {
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not save the Market page'},500);
        }
      }
      if(url.pathname==='/api/ui-profile'){
        const profileFile=path.join(path.dirname(serverConfigFile),'ui-profile-ko.json');
        if(req.method==='GET'){
          try{return json(res,JSON.parse(await fs.readFile(profileFile,'utf8')));}catch{return json(res,{});}
        }
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!originPolicy.isAdminAllowed(req)||!isJsonSameOrigin())return json(res,{error:'관리자 권한이 필요합니다.'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>1024*1024)return json(res,{error:'설정 파일이 너무 큽니다.'},413);chunks.push(chunk);}
        let temp=null;
        try{
          const manifest=JSON.parse(await fs.readFile(path.join(HERE,'assets/ui/manifest.json'),'utf8'));
          const profile=validateUiProfile(JSON.parse(Buffer.concat(chunks).toString('utf8')),manifest);
          await fs.mkdir(path.dirname(profileFile),{recursive:true});
          temp=profileFile+'.'+process.pid+'.'+Date.now()+'.tmp';
          await fs.writeFile(temp,JSON.stringify(profile,null,2),'utf8');
          await fs.rename(temp,profileFile);
          return json(res,profile);
        }catch(error){if(temp)await fs.unlink(temp).catch(()=>{});return json(res,{error:'UI 설정 저장 실패'},400);}
      }
      if(url.pathname==='/api/server-config'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method==='GET')return json(res,{config:await readServerConfig(serverConfigFile),defaults:SERVER_CONFIG_DEFAULTS});
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>64*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const config=await saveServerConfig(JSON.parse(Buffer.concat(chunks).toString('utf8')),serverConfigFile);
          return json(res,{config,defaults:SERVER_CONFIG_DEFAULTS});
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not save server configuration'},500);
        }
      }
      if(url.pathname==='/api/admin/notice'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>65536)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        let input;
        try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}
        catch{return json(res,{error:'Invalid JSON'},400);}
        try{
          const notice=await writeServerNotice(input.message,noticeFile);
          const delivered=sessions.broadcastNotice?.(notice.message)??0;
          return json(res,{ok:true,...notice,delivered});
        }catch(error){
          if(error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not send server notice'},500);
        }
      }
      if(url.pathname==='/api/sector-rates'){
        if(req.method==='GET')return json(res,{rates:await readSectorRates(ratesFile),defaults:SECTOR_RATE_DEFAULTS});
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(!isJsonSameOrigin())
          return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>128*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const rates=await saveSectorRates(JSON.parse(Buffer.concat(chunks).toString('utf8')),ratesFile);
          return json(res,{rates,defaults:SECTOR_RATE_DEFAULTS});
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not save Sector settings'},500);
        }
      }
      if(url.pathname==='/api/admin/profanity'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        const opts=profanityOverridesFile?{overridesFile:profanityOverridesFile}:{};
        if(req.method==='GET'){
          try{return json(res,await getProfanityState(opts));}
          catch{return json(res,{error:'Could not load profanity word list'},500);}
        }
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>256*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        let input;
        try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}
        catch{return json(res,{error:'Invalid JSON'},400);}
        try{return json(res,await updateProfanityTerm(input,opts));}
        catch(error){
          if(error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not update profanity word list'},500);
        }
      }
      if(url.pathname==='/api/admin/profanity/test'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>4096)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        let input;
        try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!input||typeof input!=='object'||Array.isArray(input))throw Error();}
        catch{return json(res,{error:'Invalid JSON'},400);}
        if(typeof input.text!=='string')return json(res,{error:'text must be a string'},400);
        try{
          const cfg=await readServerConfig(serverConfigFile);
          const catalog=profanityOverridesFile?loadEffectiveSlangs({overridesFile:profanityOverridesFile}):loadEffectiveSlangs();
          const matches=findMatchingProfanity(input.text,catalog);
          return json(res,{blocked:matches.length>0,matches,filterEnabled:cfg.profanityFilterEnabled!==false});
        }catch{return json(res,{error:'Could not test profanity filter'},500);}
      }
      if(url.pathname==='/api/admin/shop-overrides'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method==='GET')return json(res,await readShopOverrides(shopOverridesFile));
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>512*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,await saveShopOverrides(input,shopOverridesFile));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not save shop overrides'},500);
        }
      }
      if(url.pathname==='/api/admin/monster-overrides'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method==='GET')return json(res,await readMonsterOverrides(monsterOverridesFile));
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>256*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,await saveMonsterOverrides(input,monsterOverridesFile));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not save monster overrides'},500);
        }
      }
      if(url.pathname==='/api/admin/class-overrides'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method==='GET')return json(res,await readClassOverrides(classOverridesFile));
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>64*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,await saveClassOverrides(input,classOverridesFile));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not save class overrides'},500);
        }
      }
      if(url.pathname==='/api/admin/events'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method==='GET')return json(res,await eventScheduler.listEvents());
        if(!['POST','PUT','DELETE'].includes(req.method))return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>512*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          if(req.method==='DELETE')return json(res,await eventScheduler.deleteEvent(input?.id));
          return json(res,await eventScheduler.saveEvent(input),req.method==='POST'?201:200);
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not update scheduled events'},500);
        }
      }
      if(url.pathname==='/api/admin/events/tick'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>65536)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const raw=Buffer.concat(chunks).toString('utf8').trim();
          const body=raw?JSON.parse(raw):{};
          const nowDate=body?.now?new Date(body.now):new Date();
          if(Number.isNaN(nowDate.getTime()))throw new RangeError('Invalid now timestamp');
          return json(res,await eventScheduler.tick(nowDate));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not tick event scheduler'},500);
        }
      }
      if(url.pathname==='/api/admin/broadcast-gift'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>16*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const result=await accountAdmin.broadcastGift(input);
          if(input?.noticeText)sessions.broadcastNotice?.(String(input.noticeText).trim().slice(0,160));
          return json(res,result,201);
        }catch(error){
          if(error instanceof AccountError)return json(res,{error:error.message,code:error.code},error.status);
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not broadcast gifts'},502);
        }
      }
      if(url.pathname==='/api/admin/broadcast-memo'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>16*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const result=await accountAdmin.broadcastMemo(input);
          if(input?.noticeText)sessions.broadcastNotice?.(String(input.noticeText).trim().slice(0,160));
          return json(res,result,201);
        }catch(error){
          if(error instanceof AccountError)return json(res,{error:error.message,code:error.code},error.status);
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not broadcast memos'},502);
        }
      }
      if(url.pathname==='/api/admin/schema'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='GET')return json(res,{error:'Method not allowed'},405);
        return json(res,getAdminConfigSchema());
      }
      if(url.pathname==='/api/admin/profile'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        const profileFiles=makeProfileFiles();
        if(req.method==='GET'){
          const [profile,rollback,history]=await Promise.all([
            exportServerProfile(profileFiles),
            hasRollbackSnapshot(profileFiles),
            listProfileHistory(profileFiles),
          ]);
          return json(res,{profile,presets:listServerProfilePresets(),rollback,history});
        }
        if(req.method!=='PUT')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>1024*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const payload=body&&typeof body==='object'&&Object.hasOwn(body,'profile')?body.profile:body;
          const mode=body?.mode==='merge'?'merge':'replace';
          const actor=typeof body?.actor==='string'?body.actor:'admin';
          const reason=typeof body?.reason==='string'?body.reason:`Profile import (${mode})`;
          return json(res,await applyServerProfile(payload,profileFiles,{mode,actor,reason}));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not apply server profile'},500);
        }
      }
      if(url.pathname==='/api/admin/profile/diff'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const profileFiles=makeProfileFiles();
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>1024*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          const payload=body&&typeof body==='object'&&Object.hasOwn(body,'profile')?body.profile:body;
          const mode=body?.mode==='merge'?'merge':'replace';
          const current=await exportServerProfile(profileFiles);
          const validated=validateServerProfile(payload,{baseProfile:current,mode});
          return json(res,{
            diff:diffServerProfiles(current,validated),
            simulation:simulateProfileBalance(validated),
            currentSimulation:simulateProfileBalance(current),
          });
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not diff server profile'},500);
        }
      }
      if(url.pathname==='/api/admin/profile/history'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='GET')return json(res,{error:'Method not allowed'},405);
        return json(res,{history:await listProfileHistory(makeProfileFiles())});
      }
      if(url.pathname==='/api/admin/profile/history/restore'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>4096)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,await restoreProfileHistory(body?.snapshotId,makeProfileFiles()));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not restore history snapshot'},500);
        }
      }
      if(url.pathname==='/api/admin/profile/preset'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const profileFiles=makeProfileFiles();
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>4096)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        let input;
        try{input=JSON.parse(Buffer.concat(chunks).toString('utf8'));}
        catch{return json(res,{error:'Invalid JSON'},400);}
        const preset=SERVER_PROFILE_PRESETS.find(p=>p.id===input?.presetId);
        if(!preset)return json(res,{error:`Unknown presetId: ${input?.presetId??''}`},404);
        try{
          const result=await applyServerProfile(preset.profile,profileFiles,{mode:'replace',actor:'admin',reason:`Preset: ${preset.name}`});
          return json(res,{preset:{id:preset.id,name:preset.name,description:preset.description},...result});
        }catch(error){
          if(error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not apply preset'},500);
        }
      }
      if(url.pathname==='/api/admin/profile/rollback'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const profileFiles=makeProfileFiles();
        try{return json(res,await rollbackServerProfile(profileFiles));}
        catch(error){
          if(error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not rollback server profile'},500);
        }
      }
      if(url.pathname==='/api/admin/profile/simulate'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const profileFiles=makeProfileFiles();
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>1024*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const rawText=Buffer.concat(chunks).toString('utf8').trim();
          const body=rawText?JSON.parse(rawText):{};
          const hasProfile=body&&typeof body==='object'&&(Object.hasOwn(body,'profile')||Object.hasOwn(body,'serverConfig')||Object.hasOwn(body,'sectorRates'));
          const candidate=hasProfile?(Object.hasOwn(body,'profile')?body.profile:body):await exportServerProfile(profileFiles);
          return json(res,simulateProfileBalance(candidate));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not simulate profile balance'},500);
        }
      }
      if(url.pathname==='/api/admin/telemetry'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='GET')return json(res,{error:'Method not allowed'},405);
        return json(res,await telemetry.getSnapshot());
      }
      if(url.pathname==='/api/admin/telemetry/reset'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        return json(res,await telemetry.reset());
      }
      if(url.pathname==='/api/admin/profile/simulate-economy'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const profileFiles=makeProfileFiles();
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>1024*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const rawText=Buffer.concat(chunks).toString('utf8').trim();
          const body=rawText?JSON.parse(rawText):{};
          const hasProfile=body&&typeof body==='object'&&(Object.hasOwn(body,'profile')||Object.hasOwn(body,'serverConfig')||Object.hasOwn(body,'sectorRates'));
          const candidate=hasProfile?(Object.hasOwn(body,'profile')?body.profile:body):await exportServerProfile(profileFiles);
          const options=body?.options&&typeof body.options==='object'?body.options:{};
          return json(res,simulateMonteCarloEconomy(candidate,options));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not simulate economy'},500);
        }
      }
      if(url.pathname==='/api/admin/profile/simulate-combat'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const profileFiles=makeProfileFiles();
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>1024*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const rawText=Buffer.concat(chunks).toString('utf8').trim();
          const body=rawText?JSON.parse(rawText):{};
          const hasProfile=body&&typeof body==='object'&&(Object.hasOwn(body,'profile')||Object.hasOwn(body,'serverConfig')||Object.hasOwn(body,'sectorRates'));
          const candidate=hasProfile?(Object.hasOwn(body,'profile')?body.profile:body):await exportServerProfile(profileFiles);
          const options=body?.options&&typeof body.options==='object'?body.options:{};
          return json(res,await simulateHeadlessCombat(candidate,options));
        }catch(error){
          if(error?.code==='SIM_BUSY')return json(res,{error:error.message,code:'SIM_BUSY'},429);
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not simulate combat'},500);
        }
      }
      if(url.pathname==='/api/admin/proposals'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        const profileFiles=makeProfileFiles();
        if(req.method==='GET')return json(res,{proposals:await listProposals(profileFiles)});
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>1024*1024)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,await createProposal(input,profileFiles),201);
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not create proposal'},500);
        }
      }
      if(url.pathname==='/api/admin/proposals/approve'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>4096)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,await approveProposal(input?.id,makeProfileFiles()));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not approve proposal'},500);
        }
      }
      if(url.pathname==='/api/admin/proposals/reject'){
        if(!originPolicy.isAdminAllowed(req))return json(res,{error:'Admin endpoints require localhost or valid admin token'},403);
        if(req.method!=='POST')return json(res,{error:'Method not allowed'},405);
        if(!isJsonSameOrigin())return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>4096)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        try{
          const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
          return json(res,await rejectProposal(input?.id,{note:input?.note},makeProfileFiles()));
        }catch(error){
          if(error instanceof SyntaxError||error instanceof RangeError)return json(res,{error:error.message},400);
          return json(res,{error:'Could not reject proposal'},500);
        }
      }
      if (url.pathname === '/api/admin/accounts') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method === 'GET') {
          try {
            return json(res, { accounts: accountAdmin===defaultAccountAdmin?await withLocalizedAccountNames(await accountAdmin.listAccounts()):await accountAdmin.listAccounts() });
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: "DB 계정 조회 실패: "+error.message, code: error.code }, error.status);
            return json(res, { error: 'DB 계정 정보를 가져오지 못했습니다. 서버 로그와 DB 연결을 확인해 주세요.' }, 502);
          }
        }
        if (req.method === 'DELETE') {
          if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
          const chunks = []; let length = 0;
          for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
          let input;
          try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
          catch { return json(res, { error: 'Invalid JSON' }, 400); }
          try {
            const result = await accountAdmin.deleteAccount(input.username);
            sessions.evictUsername?.(result.username, 'Account has been deleted by server administrator.');
            return json(res, result);
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
            return json(res, { error: 'Could not delete account' }, 502);
          }
        }
        return json(res, { error: 'Method not allowed' }, 405);
      }
      if (url.pathname === '/api/admin/accounts/gm') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'PUT') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          const account = await accountAdmin.setAccountGm(input.username, Boolean(input.isGm));
          sessions.setUsernameGm?.(account.username, account.isGm);
          return json(res, { account });
        } catch (error) {
          if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
          return json(res, { error: 'Could not update GM status' }, 502);
        }
      }
      if (url.pathname === '/api/admin/accounts/ban') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'PUT') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          const account = await accountAdmin.setAccountBanned(input.username, Boolean(input.banned), {
            durationMinutes: input.durationMinutes,
          });
          if (account.banned) sessions.evictUsername?.(account.username, 'Account has been banned by server administrator.');
          return json(res, { account });
        } catch (error) {
          if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
          return json(res, { error: 'Could not update ban status' }, 502);
        }
      }
      if (url.pathname === '/api/admin/accounts/mute') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'PUT') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          const account = await accountAdmin.setAccountMuted(input.username, {
            muted: Boolean(input.muted),
            durationMinutes: input.durationMinutes,
          });
          sessions.setUsernameMuted?.(account.username, account.muteUntil);
          return json(res, { account });
        } catch (error) {
          if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
          return json(res, { error: 'Could not update mute status' }, 502);
        }
      }
      if (url.pathname === '/api/admin/accounts/inventory') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method === 'GET') {
          try {
            const username = url.searchParams.get('username') ?? '';
            return json(res, await accountAdmin.getCharacterInventory(username));
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
            return json(res, { error: 'Could not load inventory' }, 502);
          }
        }
        if (req.method === 'PUT') {
          if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
          const chunks = []; let length = 0;
          for await (const chunk of req) { length += chunk.length; if (length > 4096) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
          let input;
          try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
          catch { return json(res, { error: 'Invalid JSON' }, 400); }
          try {
            return json(res, await accountAdmin.modifyCharacterInventory(input.username, input));
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
            return json(res, { error: 'Could not modify inventory' }, 502);
          }
        }
        return json(res, { error: 'Method not allowed' }, 405);
      }
      if (url.pathname === '/api/admin/live') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'GET') return json(res, { error: 'Method not allowed' }, 405);
        const mem = process.memoryUsage();
        const liveSessions = sessions.listLiveSessions?.() ?? [];
        const activeMatches = authority.listActiveMatches?.() ?? [];
        return json(res, {
          uptimeSec: Math.round(process.uptime()),
          memoryMb: Number((mem.rss / (1024 * 1024)).toFixed(1)),
          heapUsedMb: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
          sessionCount: liveSessions.length,
          activeMatchCount: activeMatches.length,
          sessions: liveSessions,
          activeMatches,
        });
      }
      if (url.pathname === '/api/admin/live/kick') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'POST') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        const username = typeof input.username === 'string' ? input.username.trim() : '';
        if (!username) return json(res, { error: 'username is required' }, 400);
        const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 160) : 'Kicked by server administrator.';
        const evictedCount = sessions.evictUsername?.(username, reason) ?? 0;
        await accountAdmin.clearAccountOnline?.(username).catch(() => null);
        return json(res, { kicked: evictedCount > 0, evictedCount, username });
      }
      if (url.pathname === '/api/admin/live/close-room') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'POST') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        const roomNumber = Number(input.roomNumber);
        if (!Number.isInteger(roomNumber) || roomNumber < 1) {
          return json(res, { error: 'Valid roomNumber is required' }, 400);
        }
        const reason = typeof input.reason === 'string' && input.reason.trim() ? input.reason.trim().slice(0, 160) : 'Match closed by server administrator.';
        const result = authority.forceCloseRoom?.(roomNumber, reason) ?? { closed: false, roomNumber, affectedPlayers: [] };
        if (!result.closed) return json(res, { error: `Active match room #${roomNumber} not found`, code: 'NOT_FOUND' }, 404);
        return json(res, result);
      }
      if (url.pathname === '/api/admin/guilds') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method === 'GET') {
          try {
            return json(res, { guilds: await accountAdmin.listGuilds() });
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
            return json(res, { error: 'Could not list guilds' }, 502);
          }
        }
        if (!['PUT', 'DELETE'].includes(req.method)) return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 4096) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          if (req.method === 'DELETE') {
            return json(res, await accountAdmin.disbandGuild(input.id));
          }
          return json(res, { guild: await accountAdmin.updateGuild(input.id, input) });
        } catch (error) {
          if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
          return json(res, { error: 'Could not update guild' }, 502);
        }
      }
      if (url.pathname === '/api/admin/backups') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method === 'GET') {
          try {
            return json(res, { backups: await accountAdmin.listBackups({ outputDir: backupsDir }) });
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
            return json(res, { error: 'Could not list backups' }, 502);
          }
        }
        if (req.method === 'POST') {
          if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
          try {
            const backup = await accountAdmin.backupDatabase({ outputDir: backupsDir });
            return json(res, { backup }, 201);
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
            return json(res, { error: 'Could not create database backup' }, 502);
          }
        }
        return json(res, { error: 'Method not allowed' }, 405);
      }
      if (url.pathname.startsWith('/api/admin/backups/')) {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'GET') return json(res, { error: 'Method not allowed' }, 405);
        let filename;
        try { filename = decodeURIComponent(url.pathname.slice('/api/admin/backups/'.length)); }
        catch { return json(res, { error: 'Invalid backup filename' }, 400); }
        if (!BACKUP_FILENAME_RE.test(filename)) {
          return json(res, { error: 'Invalid backup filename' }, 400);
        }
        const filePath = path.join(backupsDir, filename);
        let stat;
        try { stat = await fs.stat(filePath); }
        catch { return json(res, { error: 'Backup file not found' }, 404); }
        if (!stat.isFile()) return json(res, { error: 'Backup file not found' }, 404);
        res.writeHead(200, {
          'Content-Type': 'application/sql; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
          'Content-Length': stat.size,
        });
        createReadStream(filePath).pipe(res);
        return;
      }
      if (url.pathname === '/api/admin/accounts/clear-online') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'PUT') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          const account = await accountAdmin.clearAccountOnline(input.username);
          sessions.evictUsername?.(account.username, 'Session cleared by server administrator.');
          return json(res, { account });
        } catch (error) {
          if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
          return json(res, { error: 'Could not clear online status' }, 502);
        }
      }
      if (url.pathname === '/api/admin/accounts/update') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'PUT') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          const account = await accountAdmin.updateAccountAndCharacter(input.username, input);
          const clientSync=await sessions.refreshUsernameSheet?.(account.username??input.username);
          return json(res, { account, clientSync });
        } catch (error) {
          if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
          return json(res, { error: 'Could not update account details' }, 502);
        }
      }
      if (url.pathname === '/api/admin/channels') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method === 'GET') {
          try {
            return json(res, { channels: await accountAdmin.listChannels() });
          } catch (error) {
            if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
            return json(res, { error: 'Could not list channels' }, 502);
          }
        }
        if (!['POST', 'PUT', 'DELETE'].includes(req.method)) return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 2048) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          if (req.method === 'DELETE') {
            return json(res, await accountAdmin.deleteChannel(input.id));
          }
          const channel = await accountAdmin.saveChannel(input);
          return json(res, { channel }, req.method === 'POST' ? 201 : 200);
        } catch (error) {
          if (error instanceof AccountError) return json(res, { error: error.message, code: error.code }, error.status);
          return json(res, { error: 'Could not update channels' }, 502);
        }
      }
      if (url.pathname === '/api/admin/modules') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method === 'GET') return json(res, { modules: resolvedModuleHost.listModules() });
        if (req.method !== 'PUT') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; if (length > 64 * 1024) return json(res, { error: 'Request too large' }, 413); chunks.push(chunk); }
        let input;
        try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error(); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        const id = typeof input.id === 'string' ? input.id.trim() : '';
        if (!id) return json(res, { error: 'Module id is required' }, 400);
        try {
          const mod = await resolvedModuleHost.updateModuleConfig(id, input.config, {
            enabled: typeof input.enabled === 'boolean' ? input.enabled : undefined,
          });
          return json(res, { module: mod, modules: resolvedModuleHost.listModules() });
        } catch (error) {
          if (error instanceof SyntaxError || error instanceof RangeError) return json(res, { error: error.message }, 400);
          return json(res, { error: error.message || 'Could not update module' }, 500);
        }
      }
      if (url.pathname === '/api/admin/modules/reload') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (req.method !== 'POST') return json(res, { error: 'Method not allowed' }, 405);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        try {
          const modules = await resolvedModuleHost.reloadExternalManifests();
          return json(res, { modules });
        } catch (error) {
          return json(res, { error: error.message || 'Could not rescan mods directory' }, 500);
        }
      }
      if (url.pathname.startsWith('/api/mods/')) {
        const rest = url.pathname.slice('/api/mods/'.length);
        const slashIdx = rest.indexOf('/');
        const moduleId = slashIdx === -1 ? rest : rest.slice(0, slashIdx);
        const subpath = slashIdx === -1 ? '' : rest.slice(slashIdx + 1);
        if (!moduleId || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(moduleId)) {
          return json(res, { error: 'Invalid module id', code: 'INVALID_MODULE' }, 400);
        }
        if (req.method === 'GET' && subpath === 'client.js') {
          try {
            const clientFile = await resolvedModuleHost.resolveExternalClientScript(moduleId);
            if (!clientFile) return json(res, { error: 'Module client script not found' }, 404);
            res.writeHead(200, {
              'Content-Type': 'text/javascript; charset=utf-8',
              'Cache-Control': 'no-cache',
              'X-Content-Type-Options': 'nosniff',
              'Content-Length': clientFile.stat.size,
            });
            createReadStream(clientFile.target).pipe(res);
            return;
          } catch (error) {
            return json(res, { error: error.message || 'Invalid client script' }, 403);
          }
        }
        const matched = resolvedModuleHost.findRoute(moduleId, req.method, `/${subpath}`);
        if (!matched) {
          return json(res, { error: 'Module route not found', code: 'MOD_ROUTE_NOT_FOUND' }, 404);
        }
        const { route } = matched;
        if (!['GET', 'HEAD'].includes(req.method) && !isJsonSameOrigin()) {
          return json(res, { error: 'Same-origin JSON requests only' }, 403);
        }
        const isAdmin = originPolicy.isAdminAllowed(req);
        if (route.auth === 'admin' && !isAdmin) {
          return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        }
        const limiterMap = {
          guestStart: guestStartLimiter,
          register: registerLimiter,
          auth: authLimiter,
        };
        if (route.rateLimit && limiterMap[route.rateLimit]) {
          if (!enforceRateLimit(limiterMap[route.rateLimit], req, res)) return;
        }
        let session = null;
        let token = null;
        if (route.auth === 'session') {
          const authHeader = req.headers['authorization'] ?? req.headers['x-bots-session'];
          const headerToken = authHeader ? (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim()) : null;
          const cookieToken = /(?:^|;\s*)bots_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
          token = headerToken || cookieToken;
          try { session = sessions.require(token); }
          catch { return json(res, { error: 'Please log in', code: 'UNAUTHENTICATED' }, 401); }
        }
        let body = {};
        if (!['GET', 'HEAD'].includes(req.method)) {
          const chunks = []; let length = 0;
          for await (const chunk of req) {
            length += chunk.length;
            if (length > 16 * 1024) return json(res, { error: 'Request too large' }, 413);
            chunks.push(chunk);
          }
          const rawBody = Buffer.concat(chunks).toString('utf8').trim();
          if (rawBody) {
            try {
              body = JSON.parse(rawBody);
              if (!body || typeof body !== 'object' || Array.isArray(body)) throw Error();
            } catch {
              return json(res, { error: 'Invalid JSON' }, 400);
            }
          }
        }
        try {
          const out = await route.handler(matched.getContext({
            req,
            url,
            body,
            token,
            session,
            isAdminAllowed: isAdmin,
          }));
          const status = Number.isInteger(out?.status) ? out.status : 200;
          const headers = { ...(out?.headers ?? {}) };
          if (out?.setSessionCookie) {
            headers['Set-Cookie'] = `bots_session=${out.setSessionCookie}; Path=/; HttpOnly; SameSite=Strict${secureCookie}`;
          }
          return json(res, out?.body ?? out ?? {}, status, headers);
        } catch (error) {
          if (error instanceof AccountError) {
            return json(res, { error: error.message, code: error.code }, error.status);
          }
          if (error instanceof ProtocolError) {
            const errStatus = error.code === 'UNAUTHENTICATED' ? 401 : (error.code === 'PROFANITY_BLOCKED' || error.code === 'INVALID_INPUT') ? 400 : error.code === 'GUEST_RESTRICTED' ? 403 : 502;
            return json(res, { error: error.message, code: error.code, ...(error.meta ?? {}) }, errStatus);
          }
          if (error instanceof RangeError) {
            return json(res, { error: error.message, code: 'INVALID_INPUT' }, 400);
          }
          return json(res, { error: error.message || 'Module request failed', code: 'MOD_FAILED' }, 500);
        }
      }
      if (url.pathname.startsWith('/api/client/')) {
        const authHeader = req.headers['authorization'] ?? req.headers['x-bots-session'];
        const headerToken = authHeader ? (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim()) : null;
        const cookieToken = /(?:^|;\s*)bots_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
        const token = headerToken || cookieToken;
        const action = url.pathname.slice('/api/client/'.length);
        const isDebugAuthorized = () => originPolicy.isAdminAllowed(req) || Boolean(sessions.isGmSession?.(token));
        const getDebugModuleConfig = () => resolvedModuleHost.getModuleConfig('debug-mode');
        const isDebugAllowedForReq = (isGmOverride = undefined) => isDebugSessionAuthorized(getDebugModuleConfig(), {
          isAdminAllowed: originPolicy.isAdminAllowed(req),
          isGm: isGmOverride ?? Boolean(sessions.isGmSession?.(token)),
        });
        if (action === 'state' && req.method === 'GET') {
          try { return json(res, { authenticated:true, isAdmin:isDebugAuthorized(), debugAllowed:isDebugAllowedForReq(), ...sessions.state(token) }); }
          catch {
            const reason = sessions.evictionReason?.(token) ?? null;
            return json(res, reason ? { authenticated:false, reason } : { authenticated:false });
          }
        }
        if (req.method !== 'POST') return json(res, {error:'Method not allowed'},405);
        if (!isJsonSameOrigin()) return json(res,{error:'Same-origin JSON requests only'},403);
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>65536)return json(res,{error:'Request too large'},413);chunks.push(chunk);}
        let input;
        try { input=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!input||typeof input!=='object'||Array.isArray(input))throw Error(); }
        catch { return json(res,{error:'Invalid JSON'},400); }
        try {
          if(action==='login') {
            if(!enforceRateLimit(authLimiter,req,res))return;
            const credentials=koreanAccountCredentials(input.username,input.password);
            const result=await sessions.login(credentials.username,credentials.password,credentials.displayUsername);
            if(result.login?.ok)void syncAccountDisplayName(credentials.username,credentials.displayUsername).catch(err=>console.warn("Korean account display DB:",err.message));
            const {token:issued,...body}=result;
            const isAdmin=originPolicy.isAdminAllowed(req)||Boolean(body.state?.isGm);
            if(body.state)body.state={...body.state,isAdmin,debugAllowed:isDebugAllowedForReq(Boolean(body.state?.isGm))};
            return json(res,issued?{token:issued,...body}:body,200,issued?{'Set-Cookie':`bots_session=${issued}; Path=/; HttpOnly; SameSite=Strict${secureCookie}`}:{});
          }
          if(action==='logout'){sessions.logout(token);return json(res,{authenticated:false},200,{'Set-Cookie':`bots_session=; Path=/; HttpOnly; SameSite=Strict${secureCookie}; Max-Age=0`});}
          const rlKey = token ? `sess:${token}` : resolveClientIp(req, originPolicy);
          if(action!=='login'){
            if(['chat','sector-chat','trade-chat'].includes(action)){
              if(!enforceRateLimit(chatLimiter,req,res,rlKey))return;
            }else if(['friend-add','memo-send','gift-send','gift-shop','trade-invite','guild-create','guild-apply','guild-invite','block-add'].includes(action)){
              if(!enforceRateLimit(socialWriteLimiter,req,res,rlKey))return;
            }
            if(!enforceRateLimit(clientActionLimiter,req,res,rlKey))return;
          }
          if(action==='channel')return json(res,await sessions.channel(token,input.slot));
          if(action==='channel-exit')return json(res,await sessions.exitChannel(token));
          if(action==='character')return json(res,await sessions.character(token,input.name,input.type));
          if(action==='lobby')return json(res,await sessions.lobby(token,input.mode??1,input.page??0));
          if(action==='lobby-roster')return json(res,await sessions.lobbyRoster(token));
          if(['room-create','room-join','room-quickjoin','room-leave','room-map','room-ready','room-update','room-team','room-kick','room-slot-toggle'].includes(action))return json(res,await sessions.roomOperation(token,action.slice(5),input));
          if(['sector-start','sector-loaded','sector-kill','sector-net-sys-state','sector-pickup','sector-revival','sector-hp-pack','sector-death-check','sector-finish','sector-result','sector-return'].includes(action))return json(res,await sessions.sectorOperation(token,action.slice(7),input));
          if(action==='chat')return json(res,await sessions.chat(token,input.message,false,input.recipient??null,input.mode??'all'));
          if(action==='sector-chat')return json(res,await sessions.chat(token,input.message,true,input.recipient??null,input.mode??'all',input.macroKey??null));
          if(action==='user-info')return json(res,await sessions.userInfo(token,input.name));
          if(['friend-list','friend-add','friend-reply','friend-delete'].includes(action))return json(res,await sessions.friendOperation(token,action.slice(7),input));
          if(['trade-invite','trade-reply','trade-stage','trade-accept','trade-cancel','trade-chat'].includes(action))return json(res,await sessions.tradeOperation(token,action.slice(6),input));
          if(['guild-refresh','guild-create','guild-apply','guild-cancel-apply','guild-invite','guild-invite-reply','guild-kick','guild-requests','guild-request-decide','guild-expand','guild-withdraw','guild-notice'].includes(action))return json(res,await sessions.guildOperation(token,action.slice(6),input));
          if(['memo-list','memo-send','memo-read','memo-delete'].includes(action))return json(res,await sessions.memoOperation(token,action.slice(5),input));
          if(['gift-list','gift-send','gift-shop','gift-claim','gift-delete'].includes(action))return json(res,await sessions.giftOperation(token,action.slice(5),input));
          if(action==='rank-list')return json(res,await sessions.rankOperation(token,input));
          if(['block-add','block-delete'].includes(action))return json(res,await sessions.blockOperation(token,action.slice(6),input));
          if(action==='debug-adjust'||action==='debug-grant-item'||action==='debug-cheats'){
            const dbgCfg=getDebugModuleConfig();
            if(!dbgCfg)return json(res,{error:'Debug Mode module is disabled. Enable it in config.html -> Modules & Mods.',code:'MODULE_DISABLED'},403);
            if(!isDebugAllowedForReq())return json(res,{error:'Debug Mode requires localhost, admin token, or an authorized GM account',code:'DEBUG_FORBIDDEN'},403);
            if(action==='debug-grant-item'){
              if(!dbgCfg.allowItemGrant)return json(res,{error:'Off-shop item granting is disabled in the Debug Mode module settings.',code:'DEBUG_FEATURE_DISABLED'},403);
              return json(res,await sessions.debugGrantItem(token,input));
            }
            if(action==='debug-cheats'){
              if(!dbgCfg.allowCombatCheats)return json(res,{error:'Sector combat cheats are disabled in the Debug Mode module settings.',code:'DEBUG_FEATURE_DISABLED'},403);
              return json(res,{...sessions.setDebugCheats(token,input),isAdmin:Boolean(originPolicy.isAdminAllowed(req)||sessions.isGmSession?.(token)),debugAllowed:true});
            }
            if(!dbgCfg.allowStatAdjust)return json(res,{error:'Level / Gigas / Coins adjustment is disabled in the Debug Mode module settings.',code:'DEBUG_FEATURE_DISABLED'},403);
            return json(res,await sessions.debugAdjust(token,input));
          }
          if(['inventory-open-shop','inventory-refresh-sheet','inventory-buy','inventory-buy-coin','inventory-sell','inventory-equip','inventory-unequip','inventory-stash-put','inventory-stash-take','inventory-stash-buy','inventory-combine','inventory-transform','inventory-delete-bot'].includes(action))return json(res,await sessions.inventoryOperation(token,action.slice(10),input));
          return json(res,{error:'Unknown client operation'},404);
        }catch(error){
          const reason=error.code==='UNAUTHENTICATED'?(sessions.evictionReason?.(token)??null):null;
          const status=error.code==='UNAUTHENTICATED'?401:(error.code==='AUTHORITATIVE_MATCH'||error.code==='MUTED'||error.code==='FEATURE_DISABLED'||error.code==='GUEST_RESTRICTED')?403:(error.code==='INVALID_INPUT'||error.code==='PROFANITY_BLOCKED')?400:502;
          return json(res,{error:error instanceof ProtocolError?error.message:'Local client operation failed',code:error.code??'FAILED',...(error.meta??{}),...(reason?{reason}:{})},status);
        }
      }
      if (url.pathname === '/api/register' && req.method === 'POST') {
        if (!isJsonSameOrigin()) {
          return json(res, { error: 'Same-origin JSON requests only' }, 403);
        }
        if (!enforceRateLimit(registerLimiter, req, res)) return;
        const parts = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > 2048) return json(res, { error: 'Request too large' }, 413);
          parts.push(part);
        }
        let input;
        try { input = JSON.parse(Buffer.concat(parts).toString('utf8')); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        try {
          const cfg = await readServerConfig(serverConfigFile);
          if (!cfg.registrationEnabled) {
            return json(res, { error: 'Account registration is currently disabled by the server administrator.', code: 'REGISTRATION_DISABLED' }, 403);
          }
          const credentials=koreanAccountCredentials(input.username,input.password,{register:true});
          const regInput = { ...input, username:credentials.username,password:credentials.password };
          const allowCustomCoins = !originPolicy.publicPlay && Boolean(cfg.allowCustomRegistrationCoins);
          if (!allowCustomCoins || regInput.coins === undefined || regInput.coins === '' || regInput.coins === null) {
            regInput.coins = cfg.defaultStartingCoins;
          }
          const result = await registerAccount(regInput);
          void syncAccountDisplayName(credentials.username,credentials.displayUsername).catch(err=>console.warn("Korean account display DB:",err.message));
          return json(res, {...result,username:credentials.displayUsername}, 201);
        } catch (error) {
          const status = error instanceof AccountError ? error.status : error instanceof ProtocolError ? 400 : 502;
          return json(res, { error: error.message || 'Registration failed', code: error.code ?? 'FAILED' }, status);
        }
      }
      if (url.pathname === '/api/login' && req.method === 'POST') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        if (!isJsonSameOrigin()) return json(res, { error: 'Same-origin JSON requests only' }, 403);
        if (!enforceRateLimit(authLimiter, req, res)) return;
        const parts = [];
        let size = 0;
        for await (const part of req) {
          size += part.length;
          if (size > 2048) return json(res, { error: 'Request too large' }, 413);
          parts.push(part);
        }
        let input;
        try { input = JSON.parse(Buffer.concat(parts).toString('utf8')); }
        catch { return json(res, { error: 'Invalid JSON' }, 400); }
        if (!input || typeof input !== 'object' || Array.isArray(input)) return json(res, { error: 'Invalid login request' }, 400);
        try { return json(res, await sessions.diagnosticLogin({ username: input.username, password: input.password, format: input.format, timeoutMs: 3000 })); }
        catch (error) { return json(res, { error: error instanceof ProtocolError ? error.message : 'Local login unavailable', code: error.code ?? 'FAILED' }, error.code === 'INVALID_INPUT' ? 400 : 502); }
      }
      if (!['GET', 'HEAD'].includes(req.method)) return json(res, { error: 'Method not allowed' }, 405);
      if (url.pathname === '/api/status') {
        if (!originPolicy.isAdminAllowed(req)) return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        return json(res, { checkedAt: new Date().toISOString(), services: await Promise.all([13306, 3306, 11000, 11002, 11102, 11004].map(checkPort)), note: 'Package database uses 13306. Native client uses login 11000, game 11002, auxiliary 11004. Supplied Ohka server source defaults game 11102 unless the local runner overrides it. Open ports do not verify compatibility.' });
      }
      if (url.pathname === '/api/channels') {
        if (!enforceRateLimit(channelsLimiter, req, res)) return;
        try { return json(res, await discoverChannelsLocal({ timeoutMs: 2000 })); }
        catch (error) { return json(res, { error: error instanceof ProtocolError ? error.message : 'Local channel discovery unavailable', code: error.code ?? 'FAILED' }, 502); }
      }
      if (url.pathname === '/api/sound-table') {
        const sctPath = path.join(CLIENT, 'script/sound.sct');
        const txtPath = path.join(CLIENT, 'sound/sound.txt');
        const sctContent = await fs.readFile(sctPath, 'utf8').catch(() => '');
        const txtContent = await fs.readFile(txtPath, 'utf8').catch(() => '');
        const ui = parseSoundSct(sctContent);
        const game = parseSoundTxt(txtContent);
        return json(res, { ui, game, totalWavs: 332 });
      }
      let file;
      let varyAccept = false;
      const isBinaryMesh = url.pathname === '/api/mesh-bin';
      const audioAliases = {
        '/audio/login.wav': 'bgm_login.wav',
        '/audio/lobby.wav': 'bgm_lobby.wav',
        '/audio/field_01.wav': 'bgm_lobby.wav',
        '/audio/room.wav': 'bgm_room.wav',
        '/audio/sector-0.wav': 'bgm_planet01.wav',
        '/audio/dungeon_01.wav': 'bgm_planet01.wav',
        '/audio/sector-win.wav': 'bgm_win.wav',
        '/audio/win.wav': 'bgm_win.wav',
        '/audio/sector-lose.wav': 'bgm_lose.wav',
        '/audio/lose.wav': 'bgm_lose.wav',
        '/audio/ui_play_count.wav': 'ui_play_count.wav',
        '/sound/login.wav': 'bgm_login.wav',
        '/sound/lobby.wav': 'bgm_lobby.wav',
        '/sound/field_01.wav': 'bgm_lobby.wav',
        '/sound/room.wav': 'bgm_room.wav',
        '/sound/sector-0.wav': 'bgm_planet01.wav',
        '/sound/dungeon_01.wav': 'bgm_planet01.wav',
        '/sound/sector-win.wav': 'bgm_win.wav',
        '/sound/win.wav': 'bgm_win.wav',
        '/sound/sector-lose.wav': 'bgm_lose.wav',
        '/sound/lose.wav': 'bgm_lose.wav',
        '/sound/ui_play_count.wav': 'ui_play_count.wav',
      };
      async function resolveAudioFile(wavName) {
        const mp3 = wavName.replace(/\.wav$/i, '.mp3').toLowerCase();
        const audioRoot = path.join(HERE, 'assets/audio');
        for (const rel of [mp3, `sfx/${mp3}`]) {
          try { return await safeFile(audioRoot, rel); } catch {}
        }
        return safeFile(path.join(CLIENT, 'sound'), wavName);
      }
      if (audioAliases[url.pathname]) {
        file = await resolveAudioFile(audioAliases[url.pathname]);
      } else if (url.pathname.startsWith('/sound/') || url.pathname.startsWith('/audio/sound/')) {
        const soundPrefix = url.pathname.startsWith('/sound/') ? '/sound/' : '/audio/sound/';
        const relative = decodeURIComponent(url.pathname.slice(soundPrefix.length));
        if (!/^[a-zA-Z0-9_.-]+\.wav$/i.test(relative)) return json(res, { error: 'Invalid sound file' }, 400);
        file = await resolveAudioFile(relative);
      } else if (url.pathname === '/api/mesh' || isBinaryMesh) {
        const name = url.searchParams.get('name');
        if (!name || !/^[a-zA-Z0-9_.-]+\.json$/.test(name)) return json(res, { error: 'Invalid mesh name' }, 400);
        file = await safeFile(EXTRACTED, name);
      } else if (url.pathname === '/asset') {
        const relative = url.searchParams.get('path') ?? '';
        if (!relative.startsWith('data/') || !TEXTURE.test(relative)) return json(res, { error: 'Only game texture assets are exposed' }, 403);
        file = await safeFile(CLIENT, relative);
      } else if (url.pathname.startsWith('/assets/ui/')) {
        const relative = decodeURIComponent(url.pathname.slice('/assets/ui/'.length));
        if(relative==='items.json')return json(res,localizedCatalogue);
        if (!/^[a-zA-Z0-9_.-]+\.(png|jpe?g|webp|json)$/i.test(relative)) return json(res,{error:'Invalid UI asset'},400);
        if (/\.png$/i.test(relative)) {
          varyAccept = true;
          const wantsWebp = /\bimage\/webp\b/i.test(String(req.headers.accept ?? ''));
          if (wantsWebp) {
            try {
              file = await safeFile(path.join(HERE, 'assets/ui-webp'), relative.replace(/\.png$/i, '.webp'));
            } catch {
              file = await safeFile(path.join(HERE, 'assets/ui'), relative);
            }
          } else {
            file = await safeFile(path.join(HERE, 'assets/ui'), relative);
          }
        } else {
          file = await safeFile(path.join(HERE,'assets/ui'),relative);
        }
      } else if (url.pathname.startsWith('/assets/audio/')) {
        const relative = decodeURIComponent(url.pathname.slice('/assets/audio/'.length));
        if (!/^(?:sfx\/)?[a-zA-Z0-9_.-]+\.(mp3|ogg)$/i.test(relative)) return json(res,{error:'Invalid audio asset'},400);
        file = await safeFile(path.join(HERE,'assets/audio'),relative);
      } else if (url.pathname.startsWith('/vendor/three/')) {
        file = await safeFile(THREE, decodeURIComponent(url.pathname.slice('/vendor/three/'.length)));
      } else {
        const relative = url.pathname === '/' ? 'client.html' : url.pathname === '/register' ? 'register.html' : decodeURIComponent(url.pathname.slice(1));
        if (['config.html','ui-editor.html'].includes(relative) && !originPolicy.isAdminAllowed(req)) {
          return json(res, { error: 'Admin endpoints require localhost or valid admin token' }, 403);
        }
        if (!['client.html','config.html','register.html','ui-editor.html'].includes(relative) && !/^src\/[a-zA-Z0-9_.-]+\.(js|css)$/.test(relative)) return json(res, { error: 'Not found' }, 404);
        file = await safeFile(HERE, relative);
      }
      const ext = path.extname(file.target).toLowerCase();
      const etag = isBinaryMesh
        ? `W/"bm01-${file.stat.size}-${Math.trunc(file.stat.mtimeMs)}"`
        : `W/"${file.stat.size}-${Math.trunc(file.stat.mtimeMs)}"`;
      const isUiJson = url.pathname.startsWith('/assets/ui/') && ext === '.json';
      const isStreamAudio = url.pathname.startsWith('/assets/audio/');
      const isStaticAsset = (url.pathname.startsWith('/assets/') && ext !== '.json') || url.pathname.startsWith('/sound/') || url.pathname.startsWith('/audio/') || url.pathname === '/asset' || url.pathname === '/api/mesh' || isBinaryMesh || url.pathname.startsWith('/vendor/');
      const cacheControl = isStreamAudio
        ? 'public, max-age=604800, stale-while-revalidate=604800'
        : isUiJson
          ? 'public, max-age=3600, stale-while-revalidate=86400'
          : isStaticAsset
            ? 'public, max-age=86400, stale-while-revalidate=604800'
            : 'no-cache';
      const corsHeaders = {
        ...(ext === '.html' ? { 'Referrer-Policy': 'no-referrer' } : {}),
        ...((originPolicy.publicPlay && (isStaticAsset || isUiJson)) ? { 'Access-Control-Allow-Origin': '*' } : {}),
      };
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, {
          'ETag': etag,
          'Cache-Control': cacheControl,
          'X-Content-Type-Options': 'nosniff',
          ...(varyAccept ? { 'Vary': 'Accept' } : {}),
          ...corsHeaders,
        });
        return res.end();
      }
      const acceptEnc = String(req.headers['accept-encoding'] ?? '');
      const negotiatedEnc = /\bbr\b/i.test(acceptEnc) ? 'br' : /\bgzip\b/i.test(acceptEnc) ? 'gzip' : null;
      if (isBinaryMesh) {
        const binEnc = req.method !== 'HEAD' ? negotiatedEnc : null;
        const payload = await getBinaryMeshBuffer(file.target, file.stat, binEnc);
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'X-Mesh-Format': 'BM01',
          'ETag': etag,
          'Cache-Control': cacheControl,
          'X-Content-Type-Options': 'nosniff',
          'Vary': 'Accept-Encoding',
          ...(binEnc ? { 'Content-Encoding': binEnc } : {}),
          'Content-Length': payload.length,
          ...corsHeaders,
        });
        if (req.method === 'HEAD') res.end();
        else res.end(payload);
        return;
      }
      const canCompressAsset = url.pathname === '/asset' && req.method !== 'HEAD' && negotiatedEnc !== null
        ? await isCompressibleTexture(file.target, file.stat)
        : false;
      const encoding = (req.method !== 'HEAD' && (COMPRESSIBLE_EXT.has(ext) || canCompressAsset))
        ? negotiatedEnc
        : null;
      const contentType = `${MIME[ext] ?? 'application/octet-stream'}${['.html', '.js', '.css', '.json'].includes(ext) ? '; charset=utf-8' : ''}`;
      if (isStreamAudio && req.method === 'GET' && req.headers.range) {
        const match = /^bytes=(\d*)-(\d*)$/i.exec(String(req.headers.range).trim());
        if (!match) {
          res.writeHead(416, { 'Content-Range': `bytes */${file.stat.size}`, 'X-Content-Type-Options': 'nosniff', ...corsHeaders });
          return res.end();
        }
        const total = file.stat.size;
        let start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2] || 0));
        let end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start > end || start >= total) {
          res.writeHead(416, { 'Content-Range': `bytes */${total}`, 'X-Content-Type-Options': 'nosniff', ...corsHeaders });
          return res.end();
        }
        res.writeHead(206, {
          'Content-Type': contentType,
          'Content-Range': `bytes ${start}-${end}/${total}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': end - start + 1,
          'ETag': etag,
          'Cache-Control': cacheControl,
          'X-Content-Type-Options': 'nosniff',
          ...corsHeaders,
        });
        createReadStream(file.target, { start, end }).pipe(res);
        return;
      }
      if (encoding) {
        const compressed = await getCompressedBuffer(file.target, file.stat, encoding, {
          isMesh: url.pathname === '/api/mesh' || canCompressAsset,
          minifyJson: isUiJson,
        });
        res.writeHead(200, {
          'Content-Type': contentType,
          'ETag': etag,
          'Cache-Control': cacheControl,
          'X-Content-Type-Options': 'nosniff',
          'Content-Encoding': encoding,
          'Vary': varyAccept ? 'Accept, Accept-Encoding' : 'Accept-Encoding',
          'Content-Length': compressed.length,
          ...corsHeaders,
        });
        res.end(compressed);
        return;
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'ETag': etag,
        'Cache-Control': cacheControl,
        'X-Content-Type-Options': 'nosniff',
        'Content-Length': file.stat.size,
        ...(varyAccept ? { 'Vary': 'Accept' } : {}),
        ...(isStreamAudio ? { 'Accept-Ranges': 'bytes' } : {}),
        ...corsHeaders,
      });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file.target).pipe(res);
    } catch (error) {
      json(res, { error: error.code === 'ENOENT' ? 'Not found' : 'Invalid or unavailable asset' }, error.code === 'ENOENT' ? 404 : 400);
    }
  });
  const reqTimeoutRaw = Number(process.env.BOTS_HTTP_REQUEST_TIMEOUT_MS ?? 60_000);
  const requestTimeout = Number.isFinite(reqTimeoutRaw) && reqTimeoutRaw >= 0 ? reqTimeoutRaw : 60_000;
  const hdrTimeoutRaw = Number(process.env.BOTS_HTTP_HEADERS_TIMEOUT_MS ?? 15_000);
  const rawHeadersTimeout = Number.isFinite(hdrTimeoutRaw) && hdrTimeoutRaw >= 0 ? hdrTimeoutRaw : 15_000;
  const headersTimeout = requestTimeout > 0 && rawHeadersTimeout > requestTimeout ? requestTimeout : rawHeadersTimeout;
  const kaTimeoutRaw = Number(process.env.BOTS_HTTP_KEEPALIVE_TIMEOUT_MS ?? 10_000);
  const keepAliveTimeout = Number.isFinite(kaTimeoutRaw) && kaTimeoutRaw >= 0 ? kaTimeoutRaw : 10_000;
  server.requestTimeout = requestTimeout;
  server.headersTimeout = headersTimeout;
  server.keepAliveTimeout = keepAliveTimeout;
  server.on('upgrade',(req,socket,head)=>{
    const rl=wsUpgradeLimiter.consume(resolveClientIp(req,originPolicy));
    if(!rl.allowed){
      socket.write(`HTTP/1.1 429 Too Many Requests\r\nRetry-After: ${rl.retryAfterSec}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
      return;
    }
    matchRelay.acceptUpgrade(req,socket,head);
  });
  server.on('close',()=>{resolvedModuleHost.close();eventScheduler.stop();authority.close();rtc.close();matchRelay.close();sessions.close();void telemetry.flush().catch(()=>{});void closeMariaDbPools().catch(()=>{});});
  server.sessions=sessions;
  server.moduleHost=resolvedModuleHost;
  server.telemetry=telemetry;
  server.eventScheduler=eventScheduler;
  server.matchRelay=matchRelay;
  server.matchAuthority=authority;
  server.webrtcGateway=rtc;
  server.originPolicy=originPolicy;
  server.compressedCacheStats=()=>({entries:compressedCache.size,bytes:compressedCacheBytes,hits:compressedCacheHits,misses:compressedCacheMisses});
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 4173);
  const publicPlay = process.env.BOTS_PUBLIC_PLAY === '1';
  const host = process.env.BOTS_WEB_HOST ?? (publicPlay ? '0.0.0.0' : '127.0.0.1');
  if (publicPlay && (!process.env.BOTS_ALLOWED_HOSTS || !process.env.BOTS_ADMIN_TOKEN)) {
    const missing = [!process.env.BOTS_ALLOWED_HOSTS && 'BOTS_ALLOWED_HOSTS', !process.env.BOTS_ADMIN_TOKEN && 'BOTS_ADMIN_TOKEN'].filter(Boolean).join(' and ');
    console.warn(`[security] Public play is enabled without ${missing}. Configure them for internet-facing deployments.`);
  }
  const server = await createApp();
  server.listen(port, host, () => {void syncKoreanCatalogue().then(info=>console.log('Korean catalogue DB synced:',info)).catch(err=>console.warn('Korean catalogue DB sync failed:',err.message));console.log(`BOTS browser port workspace: http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port} (bind ${host}${publicPlay ? ', public play enabled' : ''})`);});
}

