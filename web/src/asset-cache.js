import { detectTextureFormat, nativeTextureQualityPath } from './texture-format.js';
import { decodeBinaryMesh, isBinaryMeshBuffer } from './binary-mesh.js';

const STATIC_ASSET_PREFIXES = ['/assets/', '/api/mesh', '/asset?', '/sound/', '/audio/'];
const PINNED_MESH_NAMES = new Set([
  'idle-hs.json',
  'idle-az.json',
  'idle-gr.json',
  'preview-hs.json',
  'preview-az.json',
  'preview-gr.json',
  'sector-hs.json',
  'sector-az.json',
  'sector-gr.json',
  'sector-hs-transformed.json',
  'sector-az-transformed.json',
  'sector-gr-transformed.json',
  'sector-effects.json',
  'sector-bullet-effects.json',
  'sector-motion-sounds.json',
  'combat-labels.json',
  'player-transformation.json',
  'sector-opening.json',
  'sector-items.json',
  'sector-mercenaries.json',
  'sector-field-guns.json',
  'transformed-models-catalogue.json',
  'gear-mini-effects.json',
  'gear-wing-effects.json',
]);

const MAX_UNPINNED_JSON_ENTRIES = 128;
const MAX_TEXTURE_TEMPLATES = 320;
const CACHE_NAME_PREFIX = 'bots-assets-';

let assetBaseUrl = '';
let assetCacheVersion = 'v4-ko-wide-stable-rgba';
let binaryMeshesEnabled = false;
let persistentCachePromise = null;
let persistentCacheVersionOpened = null;

export function setAssetBaseUrl(baseUrl) {
  if (typeof baseUrl !== 'string') {
    assetBaseUrl = '';
    return assetBaseUrl;
  }
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  assetBaseUrl = /^https?:\/\//i.test(trimmed) ? trimmed : '';
  return assetBaseUrl;
}

export function getAssetBaseUrl() {
  return assetBaseUrl;
}

export function setAssetCacheVersion(version) {
  const next = typeof version === 'string' && version.trim() ? version.trim() : 'v4-ko-wide-stable-rgba';
  if (next !== assetCacheVersion) {
    assetCacheVersion = next;
    persistentCachePromise = null;
    persistentCacheVersionOpened = null;
  }
  return assetCacheVersion;
}

export function getAssetCacheVersion() {
  return assetCacheVersion;
}

export function setBinaryMeshesEnabled(enabled) {
  binaryMeshesEnabled = Boolean(enabled);
  return binaryMeshesEnabled;
}

export function isBinaryMeshesEnabled() {
  return binaryMeshesEnabled;
}

export function resolveAssetUrl(url) {
  if (typeof url !== 'string' || !url || !assetBaseUrl) return url;
  if (/^(?:https?:|data:|blob:)/i.test(url)) return url;
  const normalized = url.startsWith('/') ? url : `/${url}`;
  if (!STATIC_ASSET_PREFIXES.some(prefix => normalized.startsWith(prefix))) return url;
  return `${assetBaseUrl}${normalized}`;
}

async function openPersistentCache(cacheStorage = globalThis.caches) {
  if (!cacheStorage || typeof cacheStorage.open !== 'function') return null;
  const targetName = `${CACHE_NAME_PREFIX}${assetCacheVersion}`;
  if (cacheStorage === globalThis.caches && persistentCachePromise && persistentCacheVersionOpened === targetName) {
    return persistentCachePromise;
  }
  const promise = (async () => {
    try {
      const cache = await cacheStorage.open(targetName);
      if (typeof cacheStorage.keys === 'function' && typeof cacheStorage.delete === 'function') {
        const names = await cacheStorage.keys();
        await Promise.all(
          names
            .filter(name => name.startsWith(CACHE_NAME_PREFIX) && name !== targetName)
            .map(name => cacheStorage.delete(name).catch(() => {}))
        );
      }
      return cache;
    } catch {
      return null;
    }
  })();
  if (cacheStorage === globalThis.caches) {
    persistentCacheVersionOpened = targetName;
    persistentCachePromise = promise;
  }
  return promise;
}

export async function fetchWithPersistentCache(url, {
  cache = 'default',
  fetcher = globalThis.fetch,
  persistent = true,
  cacheStorage = null,
} = {}) {
  const storage = cacheStorage ?? (persistent && fetcher === globalThis.fetch ? globalThis.caches : null);
  const resolved = resolveAssetUrl(url);
  let store = null;
  if (persistent && storage) {
    store = await openPersistentCache(storage);
    if (store) {
      try {
        const cached = await store.match(resolved);
        if (cached && cached.ok) return cached;
      } catch {}
    }
  }
  const response = await fetcher(resolved, { cache });
  if (response?.ok && store && typeof response.clone === 'function') {
    try { await store.put(resolved, response.clone()); } catch {}
  }
  return response;
}

export const sharedJsonCache = new Map();
export const sharedMeshCache = new Map();
export const sharedTracksCache = new Map();
export const sharedTextureTemplateCache = new Map();

const pinnedJsonKeys = new Set();
const preloadedImageUrls = new Set();
let activeFetcherRef = null;

function syncFetcherScope(fetcher) {
  if (!fetcher || fetcher === activeFetcherRef) return;
  if (activeFetcherRef !== null) {
    // When a test harness replaces globalThis.fetch with a new mock, drop
    // cached entries from the previous mock so isolated tests never leak state.
    sharedJsonCache.clear();
    sharedMeshCache.clear();
    sharedTracksCache.clear();
    sharedTextureTemplateCache.clear();
    pinnedJsonKeys.clear();
  }
  activeFetcherRef = fetcher;
}

function touchLru(map, key, value) {
  map.delete(key);
  map.set(key, value);
}

function pruneUnpinnedJsonCache() {
  let unpinned = 0;
  for (const key of sharedJsonCache.keys()) {
    if (!pinnedJsonKeys.has(key)) unpinned++;
  }
  if (unpinned <= MAX_UNPINNED_JSON_ENTRIES) return;
  for (const key of sharedJsonCache.keys()) {
    if (pinnedJsonKeys.has(key)) continue;
    sharedJsonCache.delete(key);
    if (key.startsWith('mesh:')) {
      const meshName = key.slice(5);
      sharedMeshCache.delete(meshName);
      sharedTracksCache.delete(meshName);
    }
    unpinned--;
    if (unpinned <= MAX_UNPINNED_JSON_ENTRIES) break;
  }
}

function pruneTextureTemplateCache() {
  while (sharedTextureTemplateCache.size > MAX_TEXTURE_TEMPLATES) {
    const oldestKey = sharedTextureTemplateCache.keys().next().value;
    if (oldestKey === undefined) break;
    const entry = sharedTextureTemplateCache.get(oldestKey);
    sharedTextureTemplateCache.delete(oldestKey);
    Promise.resolve(entry).then(tex => tex?.dispose?.()).catch(() => {});
  }
}

function withAbortSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      value => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      error => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      }
    );
  });
}

export function fetchCachedJson(url, {
  cache = 'default',
  fetcher = globalThis.fetch,
  signal,
  pin = false,
  cacheKey = null,
  persistent = true,
  cacheStorage = null,
} = {}) {
  syncFetcherScope(fetcher);
  const key = cacheKey ?? url;
  if (pin) pinnedJsonKeys.add(key);
  if (sharedJsonCache.has(key)) {
    const existing = sharedJsonCache.get(key);
    touchLru(sharedJsonCache, key, existing);
    return withAbortSignal(existing, signal);
  }
  const promise = Promise.resolve()
    .then(() => fetchWithPersistentCache(url, { cache, fetcher, persistent, cacheStorage }))
    .then(res => {
      if (!res.ok) throw new Error(`Resource unavailable: ${url} (${res.status})`);
      return res.json();
    })
    .catch(err => {
      if (sharedJsonCache.get(key) === promise) sharedJsonCache.delete(key);
      throw err;
    });
  sharedJsonCache.set(key, promise);
  pruneUnpinnedJsonCache();
  return withAbortSignal(promise, signal);
}

export function loadSharedMesh(name, {
  fetcher = globalThis.fetch,
  signal,
  pin = PINNED_MESH_NAMES.has(name),
  binary = binaryMeshesEnabled,
  persistent = true,
  cacheStorage = null,
} = {}) {
  syncFetcherScope(fetcher);
  const key = `mesh:${name}`;
  if (pin) pinnedJsonKeys.add(key);
  if (sharedMeshCache.has(name)) {
    const existing = sharedMeshCache.get(name);
    touchLru(sharedMeshCache, name, existing);
    if (sharedJsonCache.has(key)) touchLru(sharedJsonCache, key, existing);
    return withAbortSignal(existing, signal);
  }
  const encodedName = encodeURIComponent(name);
  const promise = (async () => {
    if (binary) {
      try {
        const binRes = await fetchWithPersistentCache('/api/mesh-bin?name=' + encodedName, {
          fetcher,
          persistent,
          cacheStorage,
        });
        if (binRes.ok) {
          const buf = await binRes.arrayBuffer();
          if (isBinaryMeshBuffer(buf)) return decodeBinaryMesh(buf);
        }
      } catch {}
    }
    const jsonRes = await fetchWithPersistentCache('/api/mesh?name=' + encodedName, {
      fetcher,
      persistent,
      cacheStorage,
    });
    if (!jsonRes.ok) throw new Error(`Mesh ${name} not found (${jsonRes.status})`);
    return jsonRes.json();
  })().catch(err => {
    if (sharedMeshCache.get(name) === promise) sharedMeshCache.delete(name);
    if (sharedJsonCache.get(key) === promise) sharedJsonCache.delete(key);
    throw err;
  });
  sharedJsonCache.set(key, promise);
  sharedMeshCache.set(name, promise);
  pruneUnpinnedJsonCache();
  return withAbortSignal(promise, signal);
}

export function getDecodedMotionTracks(name, motion, decoder) {
  if (motion?.decoded instanceof Map) {
    sharedTracksCache.set(name, motion.decoded);
    return motion.decoded;
  }
  if (!motion?.tracks) return new Map();
  if (sharedTracksCache.has(name)) {
    const cached = sharedTracksCache.get(name);
    touchLru(sharedTracksCache, name, cached);
    return cached;
  }
  const decoded = decoder(motion);
  sharedTracksCache.set(name, decoded);
  return decoded;
}

export async function fetchResolvedNativeTexture(path, graphicTexture = 0, {
  fetcher = globalThis.fetch,
  signal,
  persistent = true,
  cacheStorage = null,
} = {}) {
  const selected = nativeTextureQualityPath(path, graphicTexture);
  const fetchPath = asset => {
    const url = '/asset?path=' + encodeURIComponent(asset);
    if (persistent && (cacheStorage || fetcher === globalThis.fetch)) {
      return withAbortSignal(fetchWithPersistentCache(url, { fetcher, persistent, cacheStorage }), signal);
    }
    return fetcher(resolveAssetUrl(url), { signal });
  };
  const response = await fetchPath(selected);
  return response.status === 404 && selected !== path ? fetchPath(path) : response;
}

export function loadSharedTextureTemplate(path, quality, {
  fetcher = globalThis.fetch,
  createLoader,
  colorSpace = null,
  signal,
  throwOnError = false,
  persistent = true,
  cacheStorage = null,
} = {}) {
  syncFetcherScope(fetcher);
  const key = nativeTextureQualityPath(path, quality);
  if (sharedTextureTemplateCache.has(key)) {
    const existing = sharedTextureTemplateCache.get(key);
    touchLru(sharedTextureTemplateCache, key, existing);
    return withAbortSignal(existing, signal);
  }
  const promise = (async () => {
    try {
      const res = await fetchResolvedNativeTexture(path, quality, { fetcher, persistent, cacheStorage });
      if (!res.ok) {
        if (throwOnError) throw new Error(`Original texture unavailable: ${path}`);
        sharedTextureTemplateCache.delete(key);
        return null;
      }
      const bytes = await res.arrayBuffer();
      const kind = detectTextureFormat(bytes);
      const loader = createLoader(kind);
      const url = URL.createObjectURL(new Blob([bytes], {
        type: kind === 'JPEG' ? 'image/jpeg' : kind === 'PNG' ? 'image/png' : 'application/octet-stream',
      }));
      try {
        const tex = await loader.loadAsync(url);
        if (typeof tex.image?.decode === 'function') await tex.image.decode().catch(() => {});
        if (colorSpace !== null) tex.colorSpace = colorSpace;
        if(kind === 'DDS' && tex.isCompressedTexture && tex.mipmaps?.length <= 1){tex.minFilter=1006;tex.generateMipmaps=false;} // THREE.LinearFilter
        tex.flipY = false;
        return tex;
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (error) {
      if (sharedTextureTemplateCache.get(key) === promise) sharedTextureTemplateCache.delete(key);
      if (throwOnError) throw error;
      return null;
    }
  })();
  sharedTextureTemplateCache.set(key, promise);
  pruneTextureTemplateCache();
  return withAbortSignal(promise, signal);
}

export function preloadImage(url, { priority = 'low' } = {}) {
  if (!url || typeof Image === 'undefined') return Promise.resolve();
  const resolved = resolveAssetUrl(url);
  if (preloadedImageUrls.has(resolved)) return Promise.resolve();
  preloadedImageUrls.add(resolved);
  return new Promise(resolve => {
    const img = new Image();
    try { img.fetchPriority = priority; } catch {}
    img.decoding = 'async';
    img.onload = () => {
      if (typeof img.decode === 'function') img.decode().catch(() => {}).finally(resolve);
      else resolve();
    };
    img.onerror = () => {
      preloadedImageUrls.delete(resolved);
      resolve();
    };
    img.src = resolved;
  });
}

export async function preloadImages(urls, { priority = 'low', concurrency = 4 } = {}) {
  if (typeof Image === 'undefined') return;
  const unique = [...new Set(urls.filter(Boolean).map(resolveAssetUrl))]
    .filter(url => !preloadedImageUrls.has(url));
  if (!unique.length) return;
  const limit = Math.max(1, Math.min(concurrency, unique.length));
  let index = 0;
  const worker = async () => {
    while (index < unique.length) {
      const next = unique[index++];
      await preloadImage(next, { priority });
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
}

export function clearAssetCaches() {
  sharedJsonCache.clear();
  sharedMeshCache.clear();
  sharedTracksCache.clear();
  for (const entry of sharedTextureTemplateCache.values()) {
    Promise.resolve(entry).then(tex => tex?.dispose?.()).catch(() => {});
  }
  sharedTextureTemplateCache.clear();
  pinnedJsonKeys.clear();
  preloadedImageUrls.clear();
  assetBaseUrl = '';
  assetCacheVersion = 'v4-ko-wide-stable-rgba';
  binaryMeshesEnabled = false;
  persistentCachePromise = null;
  persistentCacheVersionOpened = null;
  activeFetcherRef = null;
}
