import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ProtocolError } from '../legacy-protocol.mjs';
import { AccountError } from '../account-admin.mjs';
import {
  getModuleConfigDefaults,
  validateModuleConfig,
  validateModuleManifest,
} from './schema.mjs';

export const MODULES_STATE_SCHEMA_VERSION = 1;

export const defaultModulesFile = process.env.BOTS_MODULES_FILE ||
  fileURLToPath(new URL('../../../runtime/state/modules.json', import.meta.url));

export const defaultModsDir = process.env.BOTS_MODS_DIR ||
  fileURLToPath(new URL('../../../runtime/mods', import.meta.url));

const MATCH_HOOK_NAMES = Object.freeze([
  'onMatchCreate',
  'onMatchTick',
  'modifyPlayerDamage',
  'modifyEnemyDamage',
  'modifyPvpDamage',
  'onEnemyDefeat',
  'onDropPickup',
  'onMatchEnd',
]);

function normalizeRoutePath(routePath) {
  const raw = typeof routePath === 'string' ? routePath.trim() : '';
  if (!raw) return '/';
  return raw.startsWith('/') ? raw : `/${raw}`;
}

function isContainedAbsolute(root, target) {
  const rel = path.relative(root, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function isIntentionalRejection(error) {
  return error instanceof ProtocolError || error instanceof AccountError;
}

export class ModuleHost {
  constructor({
    modulesFile = defaultModulesFile,
    modsDir = defaultModsDir,
    builtins = [],
    context = {},
    backgroundIntervalMs = 60_000,
    logger = console,
  } = {}) {
    this.modulesFile = modulesFile;
    this.modsDir = modsDir;
    this.builtins = Array.isArray(builtins) ? builtins : [];
    this.context = { ...context };
    this.backgroundIntervalMs = backgroundIntervalMs;
    this.logger = logger;
    this.registry = new Map(); // id -> record
    this.savedState = {}; // id -> { enabled, config }
    this._hasMatchHooks = false;
    this._initialized = false;
    this._bgTimer = null;
    this._closed = false;
  }

  setContext(partial = {}) {
    if (partial && typeof partial === 'object') {
      Object.assign(this.context, partial);
    }
  }

  async _readSavedState() {
    try {
      const raw = await fs.readFile(this.modulesFile, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.modules && typeof parsed.modules === 'object') {
        return parsed.modules;
      }
      return {};
    } catch (error) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) {
        return {};
      }
      throw error;
    }
  }

  async _persistState() {
    const modules = {};
    for (const [id, rec] of this.registry.entries()) {
      modules[id] = {
        enabled: Boolean(rec.enabled),
        config: { ...rec.config },
      };
    }
    this.savedState = modules;
    await fs.mkdir(path.dirname(this.modulesFile), { recursive: true });
    const temp = `${this.modulesFile}.${randomUUID()}.tmp`;
    const payload = JSON.stringify({ schemaVersion: MODULES_STATE_SCHEMA_VERSION, modules }, null, 2) + '\n';
    try {
      await fs.writeFile(temp, payload, { flag: 'wx', encoding: 'utf8' });
      await fs.rename(temp, this.modulesFile);
    } finally {
      await fs.rm(temp, { force: true }).catch(() => {});
    }
  }

  _refreshHasMatchHooks() {
    let found = false;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || !rec.impl) continue;
      if (MATCH_HOOK_NAMES.some((name) => typeof rec.impl[name] === 'function')) {
        found = true;
        break;
      }
    }
    this._hasMatchHooks = found;
  }

  hasMatchHooks() {
    return this._hasMatchHooks;
  }

  _buildHookContext(rec, extra = {}) {
    return {
      ...this.context,
      moduleId: rec.manifest.id,
      config: { ...rec.config },
      ...extra,
    };
  }

  _registerBuiltin(mod) {
    const manifest = validateModuleManifest(mod);
    const saved = this.savedState[manifest.id];
    const defaults = getModuleConfigDefaults(manifest.configSchema);
    let config = { ...defaults };
    if (saved?.config) {
      try {
        config = validateModuleConfig(manifest.configSchema, saved.config);
      } catch (err) {
        this.logger?.warn?.(`[modules] Invalid saved config for '${manifest.id}', falling back to defaults:`, err.message);
      }
    }
    const enabled = saved && typeof saved.enabled === 'boolean' ? saved.enabled : manifest.defaultEnabled;
    this.registry.set(manifest.id, {
      manifest,
      source: 'builtin',
      dir: null,
      enabled,
      loaded: true,
      impl: mod,
      config,
      defaults,
      lastError: null,
    });
  }

  async init() {
    if (this._initialized) return;
    this._closed = false;
    this.savedState = await this._readSavedState();
    this.registry.clear();
    for (const mod of this.builtins) {
      this._registerBuiltin(mod);
    }
    await this.reloadExternalManifests({ activateEnabled: false });

    for (const rec of this.registry.values()) {
      if (!rec.enabled) continue;
      try {
        if (!rec.loaded) await this._loadExternalImpl(rec);
        await rec.impl?.onEnable?.(this._buildHookContext(rec));
        rec.lastError = null;
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
        this.logger?.error?.(`[modules] Failed to enable '${rec.manifest.id}':`, rec.lastError);
      }
    }
    this._refreshHasMatchHooks();
    this._startBackgroundTimer();
    this._initialized = true;
  }

  _startBackgroundTimer() {
    if (this._bgTimer || !Number.isFinite(this.backgroundIntervalMs) || this.backgroundIntervalMs <= 0) return;
    this._bgTimer = setInterval(() => {
      void this.runBackgroundTick();
    }, this.backgroundIntervalMs);
    this._bgTimer.unref?.();
  }

  async reloadExternalManifests({ activateEnabled = true } = {}) {
    let entries;
    try {
      entries = await fs.readdir(this.modsDir, { withFileTypes: true });
    } catch (error) {
      if (error?.code === 'ENOENT') return this.listModules();
      throw error;
    }

    const realModsRoot = await fs.realpath(this.modsDir).catch(() => path.resolve(this.modsDir));
    const discoveredIds = new Set();

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const modDir = path.join(this.modsDir, entry.name);
      const manifestPath = path.join(modDir, 'module.json');
      let rawManifest;
      try {
        rawManifest = await fs.readFile(manifestPath, 'utf8');
      } catch (error) {
        if (error?.code === 'ENOENT') continue;
        this.logger?.warn?.(`[modules] Could not read ${manifestPath}:`, error.message);
        continue;
      }

      let manifest;
      try {
        manifest = validateModuleManifest(JSON.parse(rawManifest), { requireEntry: true });
      } catch (error) {
        this.logger?.warn?.(`[modules] Invalid manifest in ${entry.name}:`, error.message);
        continue;
      }

      if (this.registry.has(manifest.id) && this.registry.get(manifest.id).source === 'builtin') {
        this.logger?.warn?.(`[modules] External mod '${manifest.id}' ignored because a built-in module uses that ID`);
        continue;
      }
      if (discoveredIds.has(manifest.id)) {
        this.logger?.warn?.(`[modules] Duplicate external mod id '${manifest.id}' in ${entry.name} ignored`);
        continue;
      }

      const realModDir = await fs.realpath(modDir).catch(() => path.resolve(modDir));
      if (!isContainedAbsolute(realModsRoot, realModDir)) {
        this.logger?.warn?.(`[modules] External mod dir '${entry.name}' escapes modsDir`);
        continue;
      }

      discoveredIds.add(manifest.id);
      const existing = this.registry.get(manifest.id);
      const saved = this.savedState[manifest.id];
      const defaults = getModuleConfigDefaults(manifest.configSchema);
      let config = { ...defaults };
      const configSource = existing?.config ?? saved?.config;
      if (configSource) {
        try {
          config = validateModuleConfig(manifest.configSchema, configSource);
        } catch {
          config = { ...defaults };
        }
      }
      const enabled = existing
        ? existing.enabled
        : saved && typeof saved.enabled === 'boolean'
          ? saved.enabled
          : manifest.defaultEnabled;

      const rec = {
        manifest,
        source: 'external',
        dir: realModDir,
        enabled,
        loaded: Boolean(existing?.loaded && existing?.dir === realModDir),
        impl: existing?.dir === realModDir ? existing.impl : null,
        config,
        defaults,
        lastError: existing?.lastError ?? null,
      };
      this.registry.set(manifest.id, rec);

      if (activateEnabled && rec.enabled && !rec.loaded) {
        try {
          await this._loadExternalImpl(rec);
          await rec.impl?.onEnable?.(this._buildHookContext(rec));
          rec.lastError = null;
        } catch (error) {
          rec.lastError = error?.message ?? String(error);
        }
      }
    }

    // Drop external mods whose folders were removed (disable cleanly if active).
    for (const [id, rec] of Array.from(this.registry.entries())) {
      if (rec.source === 'external' && !discoveredIds.has(id)) {
        if (rec.enabled && rec.loaded) {
          try {
            await rec.impl?.onDisable?.(this._buildHookContext(rec));
          } catch {}
        }
        this.registry.delete(id);
      }
    }

    this._refreshHasMatchHooks();
    return this.listModules();
  }

  async _loadExternalImpl(rec) {
    if (rec.loaded && rec.impl) return rec.impl;
    if (!rec.manifest.entry || !rec.dir) {
      throw new Error(`Module '${rec.manifest.id}' has no entry script`);
    }
    const resolvedEntry = path.resolve(rec.dir, rec.manifest.entry);
    const realEntry = await fs.realpath(resolvedEntry);
    if (!isContainedAbsolute(rec.dir, realEntry)) {
      throw new Error(`Module '${rec.manifest.id}' entry escapes its directory`);
    }
    const stat = await fs.stat(realEntry);
    if (!stat.isFile()) {
      throw new Error(`Module '${rec.manifest.id}' entry is not a file`);
    }
    const imported = await import(pathToFileURL(realEntry).href);
    const impl = imported?.default ?? imported;
    if (!impl || typeof impl !== 'object') {
      throw new Error(`Module '${rec.manifest.id}' entry did not export an object`);
    }
    rec.impl = impl;
    rec.loaded = true;
    return impl;
  }

  async resolveExternalClientScript(id) {
    const rec = this.registry.get(id);
    if (!rec || !rec.enabled || rec.source !== 'external' || !rec.manifest.clientEntry || !rec.dir) {
      return null;
    }
    const resolved = path.resolve(rec.dir, rec.manifest.clientEntry);
    let real;
    try {
      real = await fs.realpath(resolved);
    } catch {
      return null;
    }
    if (!isContainedAbsolute(rec.dir, real)) {
      throw new RangeError('Client script path escapes module directory');
    }
    const stat = await fs.stat(real);
    if (!stat.isFile()) return null;
    return { target: real, stat };
  }

  listModules() {
    return Array.from(this.registry.values()).map((rec) => ({
      id: rec.manifest.id,
      name: rec.manifest.name,
      version: rec.manifest.version,
      description: rec.manifest.description,
      source: rec.source,
      enabled: Boolean(rec.enabled),
      loaded: Boolean(rec.loaded),
      hasClientScript: Boolean(rec.manifest.clientEntry),
      configSchema: rec.manifest.configSchema,
      config: { ...rec.config },
      defaults: { ...rec.defaults },
      adminActions: rec.manifest.adminActions ?? [],
      lastError: rec.lastError,
    }));
  }

  getModuleSummary(id) {
    const list = this.listModules();
    return list.find((m) => m.id === id) ?? null;
  }

  isModuleEnabled(id) {
    return Boolean(this.registry.get(id)?.enabled);
  }

  getModuleConfig(id) {
    const rec = this.registry.get(id);
    return rec?.enabled ? { ...rec.config } : null;
  }

  async setModuleEnabled(id, enabled) {
    const rec = this.registry.get(id);
    if (!rec) throw new RangeError(`Unknown module: ${id}`);
    const nextEnabled = Boolean(enabled);
    if (nextEnabled) {
      try {
        if (!rec.loaded) await this._loadExternalImpl(rec);
        rec.enabled = true;
        await rec.impl?.onEnable?.(this._buildHookContext(rec));
        rec.lastError = null;
      } catch (error) {
        rec.enabled = false;
        rec.lastError = error?.message ?? String(error);
        this._refreshHasMatchHooks();
        await this._persistState();
        throw error;
      }
    } else {
      rec.enabled = false;
      if (rec.loaded) {
        try {
          await rec.impl?.onDisable?.(this._buildHookContext(rec));
        } catch (error) {
          rec.lastError = error?.message ?? String(error);
        }
      }
    }
    this._refreshHasMatchHooks();
    await this._persistState();
    return this.getModuleSummary(id);
  }

  async updateModuleConfig(id, nextConfig, { enabled } = {}) {
    const rec = this.registry.get(id);
    if (!rec) throw new RangeError(`Unknown module: ${id}`);
    if (nextConfig !== undefined) {
      rec.config = validateModuleConfig(rec.manifest.configSchema, {
        ...rec.config,
        ...nextConfig,
      });
    }
    if (enabled !== undefined && Boolean(enabled) !== rec.enabled) {
      await this.setModuleEnabled(id, enabled);
    } else {
      await this._persistState();
      if (rec.enabled && rec.loaded && typeof rec.impl?.onConfigUpdate === 'function') {
        try {
          await rec.impl.onConfigUpdate(this._buildHookContext(rec));
          rec.lastError = null;
        } catch (error) {
          rec.lastError = error?.message ?? String(error);
        }
      }
    }
    return this.getModuleSummary(id);
  }

  getClientModules() {
    const out = {};
    for (const [id, rec] of this.registry.entries()) {
      if (!rec.enabled) continue;
      let config = {};
      if (rec.loaded && typeof rec.impl?.getClientConfig === 'function') {
        try {
          config = rec.impl.getClientConfig({ ...rec.config }) ?? {};
        } catch (error) {
          rec.lastError = error?.message ?? String(error);
          config = {};
        }
      }
      out[id] = {
        enabled: true,
        config,
        ...(rec.manifest.clientEntry ? { clientScript: `/api/mods/${id}/client.js` } : {}),
      };
    }
    return out;
  }

  findRoute(moduleId, method, subpath) {
    const rec = this.registry.get(moduleId);
    if (!rec || !rec.enabled || !rec.loaded || !Array.isArray(rec.impl?.routes)) {
      return null;
    }
    const wantMethod = String(method ?? 'GET').toUpperCase();
    const wantPath = normalizeRoutePath(subpath);
    const route = rec.impl.routes.find(
      (r) =>
        r &&
        typeof r.handler === 'function' &&
        String(r.method ?? 'GET').toUpperCase() === wantMethod &&
        normalizeRoutePath(r.path) === wantPath,
    );
    if (!route) return null;
    return {
      moduleId,
      route,
      record: rec,
      getContext: (extra = {}) => this._buildHookContext(rec, extra),
    };
  }

  // ---- Tier 1 hooks ----

  async runBeforeAction(ctx) {
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.beforeAction !== 'function') continue;
      try {
        await rec.impl.beforeAction(this._buildHookContext(rec, ctx));
      } catch (error) {
        if (isIntentionalRejection(error)) throw error;
        rec.lastError = error?.message ?? String(error);
        this.logger?.error?.(`[modules:${rec.manifest.id}] beforeAction error:`, rec.lastError);
      }
    }
  }

  async runAfterAction(ctx) {
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.afterAction !== 'function') continue;
      try {
        await rec.impl.afterAction(this._buildHookContext(rec, ctx));
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
        this.logger?.error?.(`[modules:${rec.manifest.id}] afterAction error:`, rec.lastError);
      }
    }
  }

  async runOnLogin(ctx) {
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onLogin !== 'function') continue;
      try {
        await rec.impl.onLogin(this._buildHookContext(rec, ctx));
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
        this.logger?.error?.(`[modules:${rec.manifest.id}] onLogin error:`, rec.lastError);
      }
    }
  }

  runOnLogout(ctx) {
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onLogout !== 'function') continue;
      try {
        const res = rec.impl.onLogout(this._buildHookContext(rec, ctx));
        res?.catch?.((err) => {
          rec.lastError = err?.message ?? String(err);
        });
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
  }

  extendSessionState(session, baseState) {
    let out = baseState;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.extendSessionState !== 'function') continue;
      try {
        const patch = rec.impl.extendSessionState(session, out, { ...rec.config });
        if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
          out = { ...out, ...patch };
        }
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
    return out;
  }

  async runChatCommand(ctx) {
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onChatCommand !== 'function') continue;
      try {
        const res = await rec.impl.onChatCommand(this._buildHookContext(rec, ctx));
        if (res && res.handled) return res;
      } catch (error) {
        if (isIntentionalRejection(error)) throw error;
        rec.lastError = error?.message ?? String(error);
        this.logger?.error?.(`[modules:${rec.manifest.id}] onChatCommand error:`, rec.lastError);
      }
    }
    return { handled: false };
  }

  async runBackgroundTick() {
    if (this._closed) return;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onBackgroundTick !== 'function') continue;
      try {
        await rec.impl.onBackgroundTick(this._buildHookContext(rec));
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
        this.logger?.error?.(`[modules:${rec.manifest.id}] onBackgroundTick error:`, rec.lastError);
      }
    }
  }

  // ---- Tier 2 match hooks ----

  runMatchCreate(matchCtx) {
    if (!this._hasMatchHooks) return;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onMatchCreate !== 'function') continue;
      try {
        rec.impl.onMatchCreate(this._buildHookContext(rec, matchCtx));
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
  }

  runMatchTick(matchCtx, dt) {
    if (!this._hasMatchHooks) return;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onMatchTick !== 'function') continue;
      try {
        rec.impl.onMatchTick(this._buildHookContext(rec, matchCtx), dt);
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
  }

  _runDamageModifier(hookName, hitCtx) {
    let damage = hitCtx.damage;
    if (!this._hasMatchHooks) return damage;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.[hookName] !== 'function') continue;
      try {
        const res = rec.impl[hookName](this._buildHookContext(rec, { ...hitCtx, damage }));
        if (typeof res === 'number' && Number.isFinite(res)) {
          damage = Math.max(0, Math.round(res));
        } else if (res && typeof res === 'object' && typeof res.damage === 'number' && Number.isFinite(res.damage)) {
          damage = Math.max(0, Math.round(res.damage));
        }
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
    return damage;
  }

  runModifyPlayerDamage(hitCtx) {
    return this._runDamageModifier('modifyPlayerDamage', hitCtx);
  }

  runModifyEnemyDamage(hitCtx) {
    return this._runDamageModifier('modifyEnemyDamage', hitCtx);
  }

  runModifyPvpDamage(hitCtx) {
    return this._runDamageModifier('modifyPvpDamage', hitCtx);
  }

  runEnemyDefeat(defeatCtx) {
    if (!this._hasMatchHooks) return;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onEnemyDefeat !== 'function') continue;
      try {
        rec.impl.onEnemyDefeat(this._buildHookContext(rec, defeatCtx));
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
  }

  runDropPickup(pickupCtx) {
    if (!this._hasMatchHooks) return;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onDropPickup !== 'function') continue;
      try {
        rec.impl.onDropPickup(this._buildHookContext(rec, pickupCtx));
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
  }

  runMatchEnd(endCtx) {
    if (!this._hasMatchHooks) return;
    for (const rec of this.registry.values()) {
      if (!rec.enabled || !rec.loaded || typeof rec.impl?.onMatchEnd !== 'function') continue;
      try {
        rec.impl.onMatchEnd(this._buildHookContext(rec, endCtx));
      } catch (error) {
        rec.lastError = error?.message ?? String(error);
      }
    }
  }

  // ---- Profile export / import ----

  exportState() {
    const out = {};
    for (const [id, rec] of this.registry.entries()) {
      out[id] = {
        enabled: Boolean(rec.enabled),
        config: { ...rec.config },
      };
    }
    return out;
  }

  async importState(snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return;
    for (const [id, entry] of Object.entries(snapshot)) {
      if (!this.registry.has(id) || !entry || typeof entry !== 'object') continue;
      await this.updateModuleConfig(id, entry.config, {
        enabled: typeof entry.enabled === 'boolean' ? entry.enabled : undefined,
      });
    }
  }

  close() {
    if (this._closed) return;
    this._closed = true;
    if (this._bgTimer) {
      clearInterval(this._bgTimer);
      this._bgTimer = null;
    }
    for (const rec of this.registry.values()) {
      if (rec.enabled && rec.loaded && typeof rec.impl?.onDisable === 'function') {
        try {
          const res = rec.impl.onDisable(this._buildHookContext(rec));
          res?.catch?.(() => {});
        } catch {}
      }
    }
  }
}
