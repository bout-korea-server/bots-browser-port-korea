import {SafeImageLoader} from './safe-image-loader.js';
import * as THREE from 'three';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import {SafeDDSLoader as DDSLoader} from './dds-safe-loader.js';
import { detectTextureFormat, fetchNativeTexture, nativeTextureQualityPath } from './texture-format.js';
import {
  getDecodedMotionTracks,
  loadSharedMesh,
  loadSharedTextureTemplate as loadCachedTextureTemplate,
} from './asset-cache.js';
import { getGlobalOptionsManager } from './native-options.js';
import {
  NATIVE_PREVIEW_SLOTS,
  createThreeCameraParams,
  rotateCameraAngle
} from './native-preview-camera.js';
import {
  createNativeMaterialOptions,
  D3DCULL
} from './native-geometry.js';
import { NATIVE_ANIMATION_FPS, NATIVE_LOOPING_GROUPS, sampleClipFrames, interpolateTrackMatrix } from './native-animation.js';
import { GEAR_SLOTS, bindGearPiece, gunHiddenArmBones, hasBothFlagsEquipped, updateGearMeshes } from './sector-gear.js';
import { trackWebGLResolution, safePixelRatio, configureModelTextureSampling } from './webgl-resolution.js';
import { createPartFlashClock, FLASHING_PART_MODE, TINTED_PART_MODE, PART_FLASH_RGB, PART_TINT_RGB } from './native-part-material.js';

// FUN_004a3b50 blends in the texture's original byte color space.
export function installPreviewPartMaterialMode(material, mode, flash) {
  if (mode !== FLASHING_PART_MODE && mode !== TINTED_PART_MODE) return;
  material.onBeforeCompile = shader => {
    shader.uniforms.partMaterialMode = { value: mode };
    shader.uniforms.partFlash = flash;
    shader.fragmentShader = `uniform float partMaterialMode;
uniform float partFlash;
${shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      if (partMaterialMode == 3.0) {
        diffuseColor.rgb *= vec3(${PART_TINT_RGB.map(value => value.toFixed(1)).join(', ')}) / 255.0;
      } else if (partFlash > 0.5) {
        diffuseColor.rgb += (vec3(${PART_FLASH_RGB.map(value => value.toFixed(1)).join(', ')}) / 255.0) * (1.0 - diffuseColor.rgb);
      }`)}`;
  };
  material.customProgramCacheKey = () => 'bots-preview-part-material-mode';
}

export function decodePreviewTracks(motion) {
  if (motion?.decoded instanceof Map) return motion.decoded;
  const tracks = new Map();
  if (!motion?.tracks) return tracks;
  for (const [name, value] of Object.entries(motion.tracks)) {
    const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
    tracks.set(name, new Float32Array(bytes.buffer));
  }
  return tracks;
}

// FUN_00470410 reads boneTrack + (startFrame + animFrame) * 64. Idle group 0 loops.
export function previewIdleFrame(motion, timeSeconds, group = 0) {
  const clip = motion?.groups?.[group] ?? motion?.groups?.[String(group)];
  if (!clip?.length) return null;
  const fps = Number.isFinite(motion.framesPerSecond) ? motion.framesPerSecond : NATIVE_ANIMATION_FPS;
  const time = Math.max(0, Number.isFinite(timeSeconds) ? timeSeconds : 0);
  const tick = Math.floor((time + 1e-9) * fps);
  const local = NATIVE_LOOPING_GROUPS.has(group)
    ? tick % clip.length
    : Math.min(tick, clip.length - 1);
  return clip.first + local;
}

export function previewMotionFrame(motion, now, idleStart, emote) {
  const clip=emote&&motion?.groups?.[emote.group];
  if(clip?.length){
    const fps=Number.isFinite(motion.framesPerSecond)?motion.framesPerSecond:NATIVE_ANIMATION_FPS;
    const elapsed=Math.max(0,now-emote.startedAt)/1000;
    if(Math.floor((elapsed+1e-9)*fps)<clip.length)return previewIdleFrame(motion,elapsed,emote.group);
  }
  return previewIdleFrame(motion,(now-idleStart)/1000);
}

export function previewPoseSample(motion, now, idleStart, emote, baseGroup = 0) {
  const fps = Number.isFinite(motion?.framesPerSecond) ? motion.framesPerSecond : NATIVE_ANIMATION_FPS;
  const emoteClip = emote && motion?.groups?.[emote.group];
  if (emoteClip?.length) {
    const elapsed = Math.max(0, now - emote.startedAt) / 1000;
    if (Math.floor((elapsed + 1e-9) * fps) < emoteClip.length) {
      return { sample: sampleClipFrames(emoteClip, elapsed, fps, NATIVE_LOOPING_GROUPS.has(emote.group)), fps };
    }
  }
  const hasBase = Number.isInteger(baseGroup) && baseGroup !== 0 && Boolean(motion?.groups?.[baseGroup]?.length || motion?.groups?.[String(baseGroup)]?.length);
  const group = hasBase ? baseGroup : 0;
  const baseClip = motion?.groups?.[group] ?? motion?.groups?.[String(group)];
  if (!baseClip?.length) return null;
  const elapsed = Math.max(0, (now - idleStart) / 1000);
  return { sample: sampleClipFrames(baseClip, elapsed, fps, NATIVE_LOOPING_GROUPS.has(group)), fps };
}

function loadSharedMeshSource(name) {
  return loadSharedMesh(name);
}

function loadSharedTextureTemplate(path, quality) {
  return loadCachedTextureTemplate(path, quality, {
    createLoader: kind => kind === 'DDS' ? new DDSLoader() : kind === 'TGA' ? new TGALoader() : new SafeImageLoader(),
    colorSpace: THREE.NoColorSpace,
  });
}

async function loadPreviewMotionSource(stem, { transformed = false, withEmotes = false, animationGroup = 0 } = {}) {
  if (transformed) {
    return loadSharedMeshSource(`sector-${stem}-transformed.json`);
  }
  if (withEmotes || (Number.isInteger(animationGroup) && animationGroup !== 0)) {
    // Room/result previews support result award poses (42..44) and chat emotes (49..56) plus idle.
    const preview = await loadSharedMeshSource(`preview-${stem}.json`).catch(() => null);
    if (preview && (!animationGroup || preview.motion?.groups?.[animationGroup]?.length || preview.motion?.groups?.[String(animationGroup)]?.length)) {
      return preview;
    }
    return loadSharedMeshSource(`sector-${stem}.json`);
  }
  // Menu/Create/MyInfo/Shop/UserInfo previews only loop idle group 0 (~150 KB BM01).
  return loadSharedMeshSource(`idle-${stem}.json`)
    .catch(() => loadSharedMeshSource(`preview-${stem}.json`))
    .catch(() => loadSharedMeshSource(`sector-${stem}.json`));
}

/**
 * Preload shared mesh and texture assets for one or more bot stems into the module cache.
 */
export function prewarmCharacterAssets(stems = ['hs', 'az', 'gr'], { equipment = null, gear = [], withEmotes = false } = {}) {
  const partKeys = ['head', 'body', 'arm'];
  return Promise.all(stems.map(async stem => {
    const partFiles = partKeys.map(p => {
      const val = equipment && (Array.isArray(equipment) ? equipment[partKeys.indexOf(p)] : equipment[p]);
      if (typeof val === 'string') {
        return val.endsWith('.json') ? val : (val.includes('_') ? `data--models--${val}.json` : `data--models--${val}_000_${p}.json`);
      }
      return `data--models--${stem}_000_${p}.json`;
    });
    const gearFiles = (Array.isArray(gear) ? gear : []).map(g => g?.file).filter(Boolean);
    const [motionData, ...loadedModels] = await Promise.all([
      loadPreviewMotionSource(stem, { transformed: false, withEmotes }).catch(() => null),
      ...partFiles.map(file => loadSharedMeshSource(file).catch(() => null)),
      ...gearFiles.map(file => loadSharedMeshSource(file).catch(() => null)),
    ]);
    if (motionData?.motion) {
      const cacheKey = `${motionData.name || `sector-${stem}`}.json`;
      const decoded = getDecodedMotionTracks(cacheKey, motionData.motion, decodePreviewTracks);
      if (!motionData.motion.decoded) motionData.motion.decoded = decoded;
    }
    const texPaths = new Set();
    for (const part of loadedModels) {
      for (const mesh of part?.meshes ?? []) if (mesh.texture) texPaths.add(mesh.texture);
    }
    const quality = getGlobalOptionsManager().settings.graphicTexture;
    await Promise.all([...texPaths].map(path => loadSharedTextureTemplate(path, quality)));
  }));
}

/**
 * Creates a single shared offscreen WebGLRenderer host for rendering multiple
 * simultaneous character previews (e.g. up to 9 room previews or 2 result award
 * previews) without exhausting the browser's WebGL context quota.
 */
export function createSharedPreviewHost() {
  let renderer = null;
  let hostWidth = 0;
  let hostHeight = 0;
  let hostRatio = 1;
  let hostContextLost = false;
  let disposed = false;
  let frameHandle = 0;
  const entries = new Set();

  function onContextLost(e) {
    e.preventDefault();
    hostContextLost = true;
  }

  function onContextRestored() {
    if (disposed) return;
    hostContextLost = false;
    for (const entry of entries) {
      entry.onContextRestored?.();
      renderEntry(entry);
    }
  }

  function ensureRenderer() {
    if (disposed) return null;
    if (!renderer) {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
      renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      renderer.domElement.addEventListener?.('webglcontextlost', onContextLost);
      renderer.domElement.addEventListener?.('webglcontextrestored', onContextRestored);
    }
    return renderer;
  }

  function renderEntry(entry) {
    if (disposed || hostContextLost || !entry || !entries.has(entry)) return;
    const r = ensureRenderer();
    if (!r) return;
    const w = Math.max(1, Math.round(entry.width));
    const h = Math.max(1, Math.round(entry.height));
    const bounds = entry.canvas?.getBoundingClientRect?.();
    const scale = bounds?.width && bounds.height ? Math.max(bounds.width / w, bounds.height / h) : 1;
    const dpr = entry.canvas?.ownerDocument?.defaultView?.devicePixelRatio ?? globalThis.devicePixelRatio ?? 1;
    if (!bounds?.width || !bounds?.height) return;
    const ratio = safePixelRatio(r, Math.max(hostWidth,w), Math.max(hostHeight,h), scale * dpr);

    const targetCanvasW = Math.max(1, Math.round(w * ratio));
    const targetCanvasH = Math.max(1, Math.round(h * ratio));
    if (entry.canvas && (entry.canvas.width !== targetCanvasW || entry.canvas.height !== targetCanvasH)) {
      entry.canvas.width = targetCanvasW;
      entry.canvas.height = targetCanvasH;
    }

    const nextHostW = Math.max(hostWidth, w);
    const nextHostH = Math.max(hostHeight, h);
    if (nextHostW !== hostWidth || nextHostH !== hostHeight || ratio !== hostRatio) {
      hostWidth = nextHostW;
      hostHeight = nextHostH;
      hostRatio = ratio;
      r.setPixelRatio(hostRatio);
      r.setSize(hostWidth, hostHeight, false);
    }

    r.setScissorTest(true);
    r.setViewport(0, hostHeight - h, w, h);
    r.setScissor(0, hostHeight - h, w, h);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, true);
    r.render(entry.scene, entry.camera);
    r.setScissorTest(false);

    const ctx2d = entry.ctx2d ?? (entry.ctx2d = entry.canvas?.getContext?.('2d') ?? null);
    if (ctx2d && typeof ctx2d.drawImage === 'function') {
      const srcW = Math.max(1, Math.round(w * hostRatio));
      const srcH = Math.max(1, Math.round(h * hostRatio));
      ctx2d.clearRect(0, 0, entry.canvas.width, entry.canvas.height);
      ctx2d.drawImage(r.domElement, 0, 0, srcW, srcH, 0, 0, entry.canvas.width, entry.canvas.height);
    }
  }

  let lastPreviewFrame=-Infinity;
  function step(now) {
    if (disposed) return;
    if (entries.size === 0) {
      frameHandle = 0;
      return;
    }
    if (!hostContextLost && now-lastPreviewFrame>=1000/240-0.8) {
      lastPreviewFrame=now;
      for (const entry of entries) {
        entry.tick?.(now);
      }
    }
    frameHandle = requestAnimationFrame(step);
  }

  function startLoop() {
    if (!disposed && !frameHandle && entries.size > 0 && typeof requestAnimationFrame === 'function') {
      frameHandle = requestAnimationFrame(step);
    }
  }

  return {
    get renderer() { return renderer; },
    get size() { return entries.size; },
    isContextLost() { return hostContextLost; },
    ensureRenderer,
    register(entry) {
      if (disposed || !entry) return;
      ensureRenderer();
      entries.add(entry);
      startLoop();
    },
    unregister(entry) {
      entries.delete(entry);
      if (entries.size === 0 && frameHandle) {
        cancelAnimationFrame(frameHandle);
        frameHandle = 0;
      }
    },
    renderEntry,
    dispose() {
      disposed = true;
      if (frameHandle) {
        cancelAnimationFrame(frameHandle);
        frameHandle = 0;
      }
      entries.clear();
      if (renderer) {
        renderer.domElement.removeEventListener?.('webglcontextlost', onContextLost);
        renderer.domElement.removeEventListener?.('webglcontextrestored', onContextRestored);
        renderer.dispose();
        renderer.forceContextLoss();
        renderer = null;
      }
      hostWidth = 0;
      hostHeight = 0;
    },
  };
}

/**
 * Render 3D Bot preview using native bots.exe parameters and projection.
 *
 * Recovered from bots.exe:
 * - FUN_004a9a50: Slot camera eye/target/up vectors, viewport rects.
 * - FUN_004a96f0: PerspectiveFov (45 deg, near 10, far 1000) and LookAtLH.
 * - FUN_004abf80: Orbit rotation math (deltaX * (pi / 180.0)).
 * - FUN_004a3b50: Unlit texture modulation (D3DRS_LIGHTING = 0).
 */
export async function showCharacter(mount, stem, { width, height, slot = 0, cameraParams = null, parts = ['head', 'body', 'arm'], equipment = null, partMaterialModes = null, transformed = false, gear = [], angle: initialAngle = 0, getEmote, animationGroup = 0, startTime = null, interactive = true, sharedHost = null } = {}) {
  let disposed = false;
  let contextLost = false;
  let allowedParts = Array.isArray(parts) ? parts : ['head', 'body', 'arm'];
  let angle = initialAngle;
  let activeCameraParams = cameraParams;
  let baseGroup = Number.isInteger(animationGroup) ? animationGroup : 0;
  let motion = null;
  const gearPieces = [];
  const initialParams = activeCameraParams ?? createThreeCameraParams(slot, angle);
  let tracks = new Map();
  let buildToken = 0;
  let targetWidth = width ?? initialParams.width;
  let targetHeight = height ?? initialParams.height;
  const partFlash = { value: 0 };
  const samplePartFlash = createPartFlashClock();

  const scene = new THREE.Scene();
  let camera;
  if (initialParams.orthographic) {
    const orthoW = initialParams.orthoWidth ?? (targetWidth / (initialParams.orthoScale ?? 1));
    const orthoH = initialParams.orthoHeight ?? (targetHeight / (initialParams.orthoScale ?? 1));
    camera = new THREE.OrthographicCamera(
      -orthoW / 2,
      orthoW / 2,
      orthoH / 2,
      -orthoH / 2,
      initialParams.near,
      initialParams.far
    );
  } else {
    camera = new THREE.PerspectiveCamera(
      initialParams.fov,
      targetWidth / targetHeight,
      initialParams.near,
      initialParams.far
    );
  }
  camera.position.set(initialParams.position.x, initialParams.position.y, initialParams.position.z);
  camera.lookAt(initialParams.target.x, initialParams.target.y, initialParams.target.z);

  let renderer = null;
  let displayCanvas = null;
  let stopResolutionTracking = () => {};
  const sharedEntry = sharedHost ? {
    scene,
    camera,
    canvas: null,
    ctx2d: null,
    width: targetWidth,
    height: targetHeight,
    tick: null,
    onContextRestored: null,
  } : null;

  if (sharedHost) {
    displayCanvas = (typeof document !== 'undefined' && document.createElement)
      ? document.createElement('canvas')
      : { width: targetWidth, height: targetHeight, style: {}, addEventListener() {}, removeEventListener() {}, remove() {}, getBoundingClientRect: () => ({ width: targetWidth, height: targetHeight }) };
    displayCanvas.width = targetWidth;
    displayCanvas.height = targetHeight;
    if (displayCanvas.style) {
      displayCanvas.style.width = '100%';
      displayCanvas.style.height = '100%';
      displayCanvas.style.display = 'block';
    }
    sharedEntry.canvas = displayCanvas;
    mount.append(displayCanvas);
    renderer = sharedHost.ensureRenderer();
  } else {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(targetWidth, targetHeight);
    renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    displayCanvas = renderer.domElement;
    mount.append(displayCanvas);
    stopResolutionTracking = trackWebGLResolution(renderer, targetWidth, targetHeight);
  }

  displayCanvas.style.visibility="hidden";
  const object = new THREE.Group();
  object.scale.z = -1;
  scene.add(object);

  const materials = [];
  const textures = [];
  const textureCache = new Map();
  const resolvedTextures = new Map();

  const options = getGlobalOptionsManager();
  const selectedQuality = () => Number(options.settings.graphicTexture) === 2 ? 2 : 1;
  async function texture(path, quality) {
    const key = nativeTextureQualityPath(path, quality);
    if (!textureCache.has(key)) {
      textureCache.set(key, (async () => {
        let template = await loadSharedTextureTemplate(path, quality);
        if(!template&&!disposed)template=await loadSharedTextureTemplate(path,1);
        if (!template || disposed) {
          textureCache.delete(key);
          return null;
        }
        const clone = template.clone();
        clone.source=new THREE.Source(template.image);
        clone.colorSpace = template.colorSpace;
        clone.flipY = template.flipY;
        configureModelTextureSampling(clone,renderer,THREE);
        resolvedTextures.set(key, clone);
        textures.push(clone);
        return clone;
      })());
    }
    return textureCache.get(key);
  }

  function pruneUnusedTextures() {
    const used = new Set();
    for (const m of current?.materials ?? []) {
      if (m?.map) used.add(m.map);
    }
    for (const [key, tex] of [...resolvedTextures.entries()]) {
      if (!used.has(tex)) {
        tex.dispose?.();
        resolvedTextures.delete(key);
        textureCache.delete(key);
        const idx = textures.indexOf(tex);
        if (idx !== -1) textures.splice(idx, 1);
      }
    }
  }

  function isLost() {
    return sharedHost ? sharedHost.isContextLost() : contextLost;
  }

  function renderCurrent() {
    if (disposed || isLost()) return;
    if (sharedHost) sharedHost.renderEntry(sharedEntry);
    else renderer.render(scene, camera);
    displayCanvas.style.visibility="visible";
  }

  function onContextLost(e) {
    e.preventDefault();
    contextLost = true;
  }
  function onContextRestored() {
    if (disposed) return;
    contextLost = false;
    renderer.resetState?.();
    for (const tex of textures) tex.needsUpdate = true;
    for (const mat of current?.materials??[]) mat.needsUpdate=true;
    renderCurrent();
  }
  if (sharedHost) {
    sharedEntry.onContextRestored = () => {
      if (disposed) return;
      for (const tex of textures) tex.needsUpdate = true;
    for (const mat of current?.materials??[]) mat.needsUpdate=true;
    };
  } else {
    renderer.domElement.addEventListener?.('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener?.('webglcontextrestored', onContextRestored);
  }

  function cleanupResources() {
    if (sharedHost) {
      sharedHost.unregister(sharedEntry);
      displayCanvas?.remove?.();
    } else {
      renderer.domElement.removeEventListener?.('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener?.('webglcontextrestored', onContextRestored);
      stopResolutionTracking();
      renderer.domElement.remove?.();
      renderer.dispose();
      renderer.forceContextLoss();
    }
    if (current) { current.geometries.forEach(x => x.dispose()); current.materials.forEach(x => x.dispose()); }
    textures.forEach(x => x.dispose());
    textures.length = 0;
    resolvedTextures.clear();
    textureCache.clear();
  }

  // Builds one mesh set; update() swaps it into the persistent scene so the
  // WebGL canvas survives tab/panel changes (only the meshes are replaced).
  let motionLoaded = false;
  let pendingMotionReset = false;
  async function build({ equipment, gear, partMaterialModes }, token) {
    const quality = selectedQuality();
    const built = { nodes: [], geometries: [], materials: [], gearPieces: [], hasFlashingParts: false };

      const partKeys = ['head', 'body', 'arm'];
      const hasCustomEquipment = equipment && (
        (typeof equipment === 'object' && partKeys.some(k => typeof equipment[k] === 'string' || (equipment[k] && typeof equipment[k] === 'object'))) ||
        (Array.isArray(equipment) && equipment.some(e => typeof e === 'string' || (e && typeof e === 'object')))
      );

      let meshesToRender = [];
      const withEmotes = Boolean(getEmote);
      const needsPreviewMotion = withEmotes || baseGroup !== 0;
      const motionFile = transformed ? `sector-${stem}-transformed.json` : (needsPreviewMotion ? `preview-${stem}.json` : `idle-${stem}.json`);

      const partEntries = hasCustomEquipment ? partKeys.filter(p => allowedParts.includes(p)) : [];
      const gearEntries = !transformed ? (gear ?? []) : [];

      const [partDatas, motionData, gearModels] = await Promise.all([
        Promise.all(partEntries.map(async p => {
          const partVal = Array.isArray(equipment) ? equipment[partKeys.indexOf(p)] : equipment[p];
          if (partVal && typeof partVal === 'object' && Array.isArray(partVal.meshes)) {
            return partVal.meshes.map(m => ({ ...m, part: p }));
          }
          const partFile = typeof partVal === 'string'
            ? (partVal.endsWith('.json') ? partVal : (partVal.includes('_') ? `data--models--${partVal}.json` : `data--models--${partVal}_000_${p}.json`))
            : `data--models--${stem}_000_${p}.json`;
          try {
            const partData = await loadMeshSource(partFile);
            return partData.meshes.map(m => ({ ...m, part: p }));
          } catch {
            try {
              const fallbackData = await loadMeshSource(`data--models--${stem}_000_${p}.json`);
              return fallbackData.meshes.map(m => ({ ...m, part: p }));
            } catch {
              return [];
            }
          }
        })),
        (hasCustomEquipment && motionLoaded)
          ? Promise.resolve(null)
          : loadPreviewMotionSource(stem, { transformed, withEmotes, animationGroup: baseGroup }).catch(() =>
              !hasCustomEquipment
                ? loadMeshSource(transformed ? `data--models--${stem}_trans_000.json` : `data--models--${stem}_000-posed.json`)
                : null
            ),
        Promise.all(gearEntries.map(entry => loadMeshSource(entry.file).catch(() => null)))
      ]);

      if (disposed || token !== buildToken) return built;

      if (hasCustomEquipment) {
        for (const list of partDatas) meshesToRender.push(...list);
      } else if (motionData) {
        meshesToRender = motionData.meshes.filter(m => !m.part || allowedParts.includes(m.part));
      }

      if (!motionLoaded) {
        motion = motionData?.motion ?? null;
        const resolvedMotionKey = motionData?.name ? `${motionData.name}.json` : motionFile;
        tracks = getDecodedMotionTracks(resolvedMotionKey, motion, decodePreviewTracks);
        if (motion && !motion.decoded) motion.decoded = tracks;
        motionLoaded = true;
      }

      const hiddenArmBones = !transformed ? gunHiddenArmBones(stem, gear) : new Set();
      const visibleMeshes = meshesToRender.filter(m => !hiddenArmBones.has(m.boneName || m.name));

      const texturePaths = new Set();
      for (const m of visibleMeshes) if (m.texture) texturePaths.add(m.texture);
      for (const gm of gearModels) for (const m of gm?.meshes ?? []) if (m.texture) texturePaths.add(m.texture);
      const readyMaps=await Promise.all([...texturePaths].map(path => texture(path, quality)));
      if(!disposed&&readyMaps.some(map=>!map))throw Error("캐릭터 텍스처를 불러오지 못했습니다.");
      if(!disposed&&!isLost())for(const map of readyMaps)renderer.initTexture?.(map);

      if (disposed || token !== buildToken) return built;

      for (const mesh of visibleMeshes) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uvs, 2));
        if (mesh.uvs2 && mesh.uvs2.length) {
          geometry.setAttribute('uv2', new THREE.Float32BufferAttribute(mesh.uvs2, 2));
        }
        geometry.setIndex(mesh.indices);
        built.geometries.push(geometry);

        // D3DRS_LIGHTING = FALSE (0) in bots.exe FUN_004a3b50: unlit texture rendering
        // Native render states from FUN_00446d90 / FUN_00470410 (D3DRS_CULLMODE, D3DRS_ALPHABLENDENABLE, D3DRS_ZWRITEENABLE)
        const rs = mesh.renderState;
        const nativeOpts = createNativeMaterialOptions(rs, THREE);
        const side = nativeOpts.side ?? (rs?.cullMode === D3DCULL.NONE ? THREE.DoubleSide : THREE.FrontSide);
        const transparent = nativeOpts.transparent ?? Boolean(rs?.alphaBlendEnable);
        const depthWrite = nativeOpts.depthWrite ?? (rs ? rs.zWriteEnable : true);
        const alphaTest = nativeOpts.alphaTest ?? (rs ? (rs.alphaTestEnable && rs.alphaTestRef > 0 ? rs.alphaTestRef / 255.0 : 0) : 0.15);

        const material = new THREE.MeshBasicMaterial({
          map: mesh.texture ? await texture(mesh.texture, quality) : null,
          side,
          transparent,
          depthWrite,
          alphaTest
        });
        material.userData.nativeTexturePath = mesh.texture;
        if (!transformed && slot !== 10) {
          const mode = partMaterialModes?.[mesh.part];
          installPreviewPartMaterialMode(material, mode, partFlash);
          if (mode === FLASHING_PART_MODE) built.hasFlashingParts = true;
        }
        built.materials.push(material);
        const node = new THREE.Mesh(geometry, material);
        const track = tracks.get(mesh.boneName || mesh.name);
        if (track) {
          node.matrixAutoUpdate = false;
          node.userData.track = track;
        }
        built.nodes.push(node);
      }
      // 4a3b50 draws the equipped gear on the preview body too (sector-gear.js).
      if (!transformed) {
        const hasBothFlags = hasBothFlagsEquipped(gear);
        for (let gi = 0; gi < gearEntries.length; gi++) {
          const entry = gearEntries[gi], model = gearModels[gi];
          const def = GEAR_SLOTS[entry.slot];
          const piece = def && model?.meshes?.length ? bindGearPiece(def, model, tracks, decodePreviewTracks, { hasBothFlags }) : null;
          if (!piece) continue;
          piece.meshes = [];
          for (const mesh of model.meshes) {
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.positions, 3));
            geometry.setAttribute('normal', new THREE.Float32BufferAttribute(mesh.normals, 3));
            geometry.setAttribute('uv', new THREE.Float32BufferAttribute(mesh.uvs, 2));
            geometry.setIndex(mesh.indices);
            built.geometries.push(geometry);
            const rs = mesh.renderState;
            const nativeOpts = createNativeMaterialOptions(rs, THREE);
            const side = nativeOpts.side ?? (rs?.cullMode === D3DCULL.NONE ? THREE.DoubleSide : THREE.FrontSide);
            const blended = def.blend || Boolean(mesh.materialFlags);
            const material = new THREE.MeshBasicMaterial({
              map: mesh.texture ? await texture(mesh.texture, quality) : null,
              side,
              transparent: blended, depthWrite: def.depthWrite ?? true, alphaTest: blended ? 0 : 0.15
            });
            material.userData.nativeTexturePath = mesh.texture;
            built.materials.push(material);
            const node = new THREE.Mesh(geometry, material);
            node.matrixAutoUpdate = false;
            node.userData.gearTrack = piece.tracks.get(mesh.gearBone ?? mesh.name) ?? null;
            piece.meshes.push(node);
            built.nodes.push(node);
          }
          built.gearPieces.push(piece);
        }
      }
    built.quality = quality;
    return built;
  }
  let current = null;
  function install(built) {
    if (current) {
      for (const node of current.nodes) object.remove(node);
      current.geometries.forEach(x => x.dispose());
      current.materials.forEach(x => x.dispose());
    }
    current = built;
    gearPieces.length = 0;
    gearPieces.push(...built.gearPieces);
    if (built.nodes.length) object.add(...built.nodes);
    // Retain textures while queued or quality-change builds can still reference them.
  }
  function loadMeshSource(name) {
    return loadSharedMeshSource(name);
  }
  try {
    install(await build({ equipment, gear, partMaterialModes }, buildToken));
  } catch (err) {
    cleanupResources();
    throw err;
  }

  let clockStart = Number.isFinite(startTime) ? startTime : null;
  let frameHandle = 0;
  const previewMatScratch = new Float32Array(16);

  function applyMotion(now) {
    if (current?.hasFlashingParts) partFlash.value = Number(samplePartFlash(now));
    if (clockStart === null) clockStart = now;
    const pose = previewPoseSample(motion, now, clockStart, transformed ? null : getEmote?.(), transformed ? 0 : baseGroup);
    if (!pose?.sample) return;
    const { sample, fps } = pose;
    const gearTickFloat = Math.max(0, (now - clockStart) / 1000) * fps;
    if (gearPieces.length) updateGearMeshes(gearPieces, sample, gearTickFloat);
    for (const mesh of object.children) {
      const track = mesh.userData.track;
      if (!track) continue;
      interpolateTrackMatrix(track, sample.f0, sample.f1, sample.alpha, previewMatScratch);
      mesh.matrix.fromArray(previewMatScratch);
      mesh.matrixWorldNeedsUpdate = true;
    }
  }

  function updateCamera() {
    const params = activeCameraParams ?? createThreeCameraParams(slot, angle);
    camera.position.set(params.position.x, params.position.y, params.position.z);
    camera.lookAt(params.target.x, params.target.y, params.target.z);
    applyMotion(performance.now());
    renderCurrent();
  }

  function advanceFrame(now) {
    if (disposed) return;
    const built = current;
    const quality = selectedQuality();
    if (built && built.quality !== quality && built.loadingQuality !== quality) {
      built.loadingQuality = quality;
      const textured = built.materials.filter(material => material.userData.nativeTexturePath);
      void Promise.all(textured.map(material => texture(material.userData.nativeTexturePath, quality))).then(maps => {
        if (disposed || current !== built || selectedQuality() !== quality || maps.some(map=>!map)) return;
        textured.forEach((material, index) => {
          material.map = maps[index];
          material.needsUpdate = true;
        });
        built.quality = quality;
      }).catch(()=>{}).finally(() => {
        if (built.loadingQuality === quality) built.loadingQuality = null;
      });
    }
    applyMotion(now);
    renderCurrent();
  }

  let lastStandaloneFrame=-Infinity;
  function tick(now) {
    if (disposed) return;
    if(now-lastStandaloneFrame>=1000/240-0.8){lastStandaloneFrame=now;advanceFrame(now);}
    frameHandle = requestAnimationFrame(tick);
  }

  // Interactive mouse drag orbit rotation (FUN_004abf80)
  let dragPointer = null;
  let lastX = 0;

  function onPointerDown(e) {
    if (e.button === 0 && dragPointer === null) {
      dragPointer = e.pointerId;
      lastX = e.clientX;
      displayCanvas.setPointerCapture?.(e.pointerId);
    }
  }

  function onPointerMove(e) {
    if (dragPointer === null || e.pointerId !== dragPointer) return;
    const displayWidth = displayCanvas.getBoundingClientRect().width;
    const stageScale = displayWidth > 0 ? targetWidth / displayWidth : 1;
    const deltaX = (e.clientX - lastX) * stageScale;
    lastX = e.clientX;
    if (deltaX !== 0) {
      angle = rotateCameraAngle(angle, deltaX);
      updateCamera();
    }
  }

  function onPointerUp(e) {
    if (dragPointer === null || e.pointerId !== dragPointer) return;
    dragPointer = null;
    if (displayCanvas.hasPointerCapture?.(e.pointerId)) displayCanvas.releasePointerCapture(e.pointerId);
  }

  if (interactive) {
    displayCanvas.addEventListener('pointerdown', onPointerDown);
    displayCanvas.addEventListener('pointermove', onPointerMove);
    displayCanvas.addEventListener('pointerup', onPointerUp);
    displayCanvas.addEventListener('pointercancel', onPointerUp);
    displayCanvas.addEventListener('lostpointercapture', onPointerUp);
  }

  if (sharedHost) {
    sharedEntry.tick = advanceFrame;
    sharedHost.register(sharedEntry);
    updateCamera();
  } else {
    updateCamera();
    if (typeof requestAnimationFrame === 'function') frameHandle = requestAnimationFrame(tick);
  }

  let updateQueue=Promise.resolve();
  return {
    scene,
    camera,
    renderer,
    object,
    get geometries() { return current?.geometries ?? []; },
    get materials() { return current?.materials ?? []; },
    textures,
    getAngle() { return angle; },
    /** Replace the equipped meshes, bot stem, or preview camera slot in place. */
    update(args) { const task=updateQueue.then(()=>disposed?false:this.performUpdate(args));updateQueue=task.catch(()=>{});return task; },
    async performUpdate({ stem: nextStem, slot: nextSlot, cameraParams: nextCameraParams = null, width: nextWidth, height: nextHeight, transformed: nextTransformed, parts: nextParts, equipment: nextEquipment = null, gear: nextGear = [], partMaterialModes: nextPartMaterialModes = null, animationGroup: nextAnimationGroup = null } = {}) {
      const token = ++buildToken;
      if (nextStem && nextStem !== stem) { stem = nextStem; motionLoaded = false; }
      if (nextTransformed != null && nextTransformed !== transformed) { transformed = nextTransformed; motionLoaded = false; }
      if (Number.isInteger(nextAnimationGroup) && nextAnimationGroup !== baseGroup) {
        baseGroup = nextAnimationGroup;
        if (!motion?.groups?.[baseGroup]?.length && !motion?.groups?.[String(baseGroup)]?.length) motionLoaded = false;
      }
      if (!motionLoaded) pendingMotionReset = true;
      if (Array.isArray(nextParts)) allowedParts = nextParts;
      if (nextSlot != null || nextCameraParams != null || nextWidth != null || nextHeight != null) {
        if (nextSlot != null) { slot = nextSlot; if (nextCameraParams == null) activeCameraParams = null; }
        if (nextCameraParams != null) activeCameraParams = nextCameraParams;
        const params = activeCameraParams ?? createThreeCameraParams(slot, angle);
        const w = nextWidth ?? params.width, h = nextHeight ?? params.height;
        if (w !== targetWidth || h !== targetHeight || nextCameraParams != null || nextSlot != null) {
          targetWidth = w; targetHeight = h;
          if (sharedHost) {
            sharedEntry.width = targetWidth;
            sharedEntry.height = targetHeight;
          } else {
            renderer.setSize(targetWidth, targetHeight);
          }
          if (camera.isOrthographicCamera) {
            const orthoW = params.orthoWidth ?? (targetWidth / (params.orthoScale ?? 1));
            const orthoH = params.orthoHeight ?? (targetHeight / (params.orthoScale ?? 1));
            camera.left = -orthoW / 2;
            camera.right = orthoW / 2;
            camera.top = orthoH / 2;
            camera.bottom = -orthoH / 2;
          } else {
            camera.aspect = targetWidth / targetHeight;
            camera.fov = params.fov;
          }
          camera.near = params.near; camera.far = params.far;
          camera.updateProjectionMatrix();
          if (!sharedHost) {
            stopResolutionTracking();
            stopResolutionTracking = trackWebGLResolution(renderer, targetWidth, targetHeight);
          }
        }
      }
      const built = await build({ equipment: nextEquipment, gear: nextGear, partMaterialModes: nextPartMaterialModes }, token);
      if (disposed || token !== buildToken) { built.geometries.forEach(x => x.dispose()); built.materials.forEach(x => x.dispose()); return false; }
      install(built);
      if (pendingMotionReset) {
        clockStart = null;
        pendingMotionReset = false;
      }
      updateCamera();
      return true;
    },
    attach(nextMount) { if (displayCanvas.parentNode !== nextMount) nextMount.append(displayCanvas); },
    setAngle(newAngle) { angle = newAngle; updateCamera(); },
    dispose() {
      disposed = true;
      if (frameHandle) cancelAnimationFrame(frameHandle);
      displayCanvas.removeEventListener('pointerdown', onPointerDown);
      displayCanvas.removeEventListener('pointermove', onPointerMove);
      displayCanvas.removeEventListener('pointerup', onPointerUp);
      displayCanvas.removeEventListener('pointercancel', onPointerUp);
      displayCanvas.removeEventListener('lostpointercapture', onPointerUp);
      cleanupResources();
    }
  };
}
