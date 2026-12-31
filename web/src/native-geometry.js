/**
 * Native BOTS geometry decoders and Direct3D material/render-state mappings.
 *
 * Corroborated by bots.exe disassembly/decompilation:
 * - FUN_0046f8c0 / 0x446180: CBscLoader structured binary reader
 * - FUN_00595e50 / 0x4471b0: CObjLoader sequential binary reader
 * - FUN_00446d90 / FUN_00470410 / 0x448a30 / 0x4492c0: CD3DMaterial & render state setup
 *
 * Vertex format descriptor: FVF 0x252 (D3DFVF_XYZ | D3DFVF_NORMAL | D3DFVF_DIFFUSE | D3DFVF_TEX2)
 * Stride: 44 bytes (12 pos + 12 norm + 4 color + 8 uv0 + 8 uv1)
 */

export const D3DCULL = Object.freeze({
  NONE: 1,
  CW: 2,
  CCW: 3,
});

export const D3DBLEND = Object.freeze({
  ZERO: 1,
  ONE: 2,
  SRCCOLOR: 3,
  INVSRCCOLOR: 4,
  SRCALPHA: 5,
  INVSRCALPHA: 6,
  DESTALPHA: 7,
  INVDESTALPHA: 8,
  DESTCOLOR: 9,
  INVDESTCOLOR: 10,
  SRCALPHASAT: 11,
});

export const D3DRENDERSTATE = Object.freeze({
  ZENABLE: 7,
  FILLMODE: 8,
  SHADEMODE: 9,
  ZWRITEENABLE: 14,
  ALPHATESTENABLE: 15,
  SRCBLEND: 19,
  DESTBLEND: 20,
  CULLMODE: 22,
  ALPHAREF: 24,
  ALPHAFUNC: 25,
  ALPHABLENDENABLE: 27,
  LIGHTING: 137,
});

export const D3DCMPFUNC = Object.freeze({
  NEVER: 1,
  LESS: 2,
  EQUAL: 3,
  LESSEQUAL: 4,
  GREATER: 5,
  NOTEQUAL: 6,
  GREATEREQUAL: 7,
  ALWAYS: 8,
});

export const D3DFVF = Object.freeze({
  XYZ: 0x002,
  NORMAL: 0x010,
  DIFFUSE: 0x040,
  TEX2: 0x200,
  NATIVE_FVF: 0x252,
  VERTEX_STRIDE: 44,
});

const TEXTURE_SUFFIX_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';

/**
 * Derive native Direct3D render state strictly from the 12-byte material record
 * (FUN_00446d90 / FUN_00470410 / FUN_004bd610 / FUN_004c10f0).
 *
 * In native bots.exe, trailing mesh header bytes (offsets 74..98 in BSC, 98..122 in OBJ)
 * are runtime Direct3D interface pointers (pVB, pIB) / uninitialized exporter memory
 * overwritten on load by CreateVertexBuffer. Never decode them as D3D render states.
 */
export function decodeRenderState(flagsBytes, matRecord = null) {
  void flagsBytes;
  const matFlags = matRecord?.flags ?? 0;
  const alphaBlend = matFlags === 1;
  const alphaTest = matFlags === 2;
  return {
    cullMode: D3DCULL.CCW,
    alphaBlendEnable: alphaBlend,
    srcBlend: alphaBlend ? D3DBLEND.SRCALPHA : D3DBLEND.ONE,
    destBlend: alphaBlend ? D3DBLEND.INVSRCALPHA : D3DBLEND.ZERO,
    zWriteEnable: !alphaBlend,
    alphaTestEnable: alphaTest,
    alphaTestRef: alphaTest ? 128 : 0,
    alphaFunc: alphaTest ? D3DCMPFUNC.GREATEREQUAL : 0,
    lighting: 0, // D3DRS_LIGHTING = FALSE (0) unlit
    materialFlags: matFlags,
  };
}

/**
 * Map native render state to Three.js material options.
 */
export function createNativeMaterialOptions(renderState, THREE) {
  if (!renderState) return {};
  const options = {};

  if (renderState.cullMode === D3DCULL.NONE) {
    options.side = THREE?.DoubleSide ?? 2;
  } else {
    options.side = THREE?.FrontSide ?? 0;
  }

  if (renderState.alphaBlendEnable) {
    options.transparent = true;
    options.depthWrite = renderState.zWriteEnable;
  } else {
    options.transparent = false;
    options.depthWrite = renderState.zWriteEnable;
  }

  if (renderState.alphaTestEnable && renderState.alphaTestRef > 0) {
    options.alphaTest = renderState.alphaTestRef / 255.0;
  }

  return options;
}

// FUN_004c10f0 writes D3DRS_ALPHAREF = 0x10 for kind-0 meshes whose material
// record flags are not zero. FUN_004bd610 does not alpha-test flags == 0.
export const NATIVE_MAP_ALPHA_REF = 0x10;

/**
 * Kind-0 map material from FUN_004bd610 (flags == 0) and FUN_004c10f0 (flags != 0).
 *
 * flags == 0: ALPHABLENDENABLE stays 0 and ZWRITEENABLE is 1. No alpha test.
 * flags != 0: ALPHABLENDENABLE 1, SRCBLEND 5 (SRCALPHA), DESTBLEND 6
 * (INVSRCALPHA), ALPHATESTENABLE 1, ALPHAREF 16, ALPHAFUNC GREATEREQUAL (7).
 * That mesh block does not write ZWRITEENABLE. The opaque pass and the
 * cleanup both write ZWRITEENABLE 1.
 *
 * Cull comes from the scene draw, not from the 24-byte mesh tail. FUN_004bd610
 * writes CULLMODE 3 (CCW) after each instance, and CULLMODE 2 (CW) only while
 * the instance dword at +0x59 is non-zero. The sector world uses scale.z = -1
 * and the camera stores a negated Z. Under that pair, CCW is Three.js
 * FrontSide and CW is BackSide. D3DCULL_NONE is not what this draw writes.
 *
 * Do not read exported srcBlend/destBlend. The Training Camp map JSON stores
 * 100 and 124 there, which are not D3DBLEND values.
 */
export function nativeMapMaterialOptions(materialFlags, options = {}, THREE) {
  const blended = (materialFlags ?? 0) !== 0;
  const front = THREE?.FrontSide ?? 0;
  const back = THREE?.BackSide ?? 1;
  return {
    side: options.cullCW ? back : front,
    transparent: blended,
    depthWrite: true,
    alphaTest: blended ? NATIVE_MAP_ALPHA_REF / 255 : 0,
    blending: blended ? (THREE?.NormalBlending ?? 1) : (THREE?.NoBlending ?? 0),
  };
}

// Overlapping semitransparent ground sheets need the existing Three.js
// decal treatment. Keep it isolated from the native material state decoder.
export function sectorMapDecal(mesh){
  if(mesh.materialFlags!==1||!(mesh.textureAlphaRange?.[1]<255))return false;
  const y=mesh.positions[1];
  for(let i=4;i<mesh.positions.length;i+=3)if(Math.abs(mesh.positions[i]-y)>0.001)return false;
  return true;
}

// Detect earlier opaque planar map meshes that share a plane and 2D footprint
// with a later opaque planar mesh in the same static OBJ (e.g. Macro-Passage /
// Macro-Passage-Elite meshes 32 & 33 on 0000.oq0 at Y=-10.0). Returning a
// positive polygonOffset depth bias for the earlier mesh pushes it cleanly
// behind the later covering surface without affecting decals (negative bias).
export function sectorMapCoplanarBias(meshes) {
  const biases = new Map();
  if (!Array.isArray(meshes) || meshes.length < 2) return biases;
  const planes = [];
  for (let i = 0; i < meshes.length; i++) {
    const m = meshes[i];
    if (!m || (m.materialFlags ?? 0) !== 0 || !m.positions?.length || !m.indices?.length) continue;
    if ((m.name ?? '').toLowerCase().includes('always')) continue;
    const used = [...new Set(m.indices)];
    if (used.length < 3) continue;
    let nx = 0, ny = 0, nz = 0;
    for (let t = 0; t + 2 < m.indices.length; t += 3) {
      const i0 = m.indices[t] * 3, i1 = m.indices[t + 1] * 3, i2 = m.indices[t + 2] * 3;
      const ux = m.positions[i1] - m.positions[i0];
      const uy = m.positions[i1 + 1] - m.positions[i0 + 1];
      const uz = m.positions[i1 + 2] - m.positions[i0 + 2];
      const vx = m.positions[i2] - m.positions[i0];
      const vy = m.positions[i2 + 1] - m.positions[i0 + 1];
      const vz = m.positions[i2 + 2] - m.positions[i0 + 2];
      nx += uy * vz - uz * vy;
      ny += uz * vx - ux * vz;
      nz += ux * vy - uy * vx;
    }
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-3) continue;
    nx /= len; ny /= len; nz /= len;
    const p0 = used[0] * 3;
    const d0 = nx * m.positions[p0] + ny * m.positions[p0 + 1] + nz * m.positions[p0 + 2];
    let planar = true;
    for (const idx of used) {
      const k = idx * 3;
      if (Math.abs(nx * m.positions[k] + ny * m.positions[k + 1] + nz * m.positions[k + 2] - d0) > 0.02) {
        planar = false;
        break;
      }
    }
    if (!planar) continue;
    const ax = Math.abs(nx) < 0.9 ? 1 : 0, ay = Math.abs(nx) < 0.9 ? 0 : 1;
    let t1x = -nz * ay, t1y = nz * ax, t1z = nx * ay - ny * ax;
    const t1l = Math.hypot(t1x, t1y, t1z);
    t1x /= t1l; t1y /= t1l; t1z /= t1l;
    const t2x = ny * t1z - nz * t1y, t2y = nz * t1x - nx * t1z, t2z = nx * t1y - ny * t1x;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const idx of used) {
      const k = idx * 3;
      const u = t1x * m.positions[k] + t1y * m.positions[k + 1] + t1z * m.positions[k + 2];
      const v = t2x * m.positions[k] + t2y * m.positions[k + 1] + t2z * m.positions[k + 2];
      if (u < minU) minU = u; if (u > maxU) maxU = u;
      if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    planes.push({ i, nx, ny, nz, d: d0, t1x, t1y, t1z, t2x, t2y, t2z, minU, maxU, minV, maxV, used, m });
  }
  for (let a = planes.length - 1; a >= 0; a--) {
    const A = planes[a];
    for (let b = a + 1; b < planes.length; b++) {
      const B = planes[b];
      if (A.nx * B.nx + A.ny * B.ny + A.nz * B.nz < 0.999) continue;
      if (Math.abs(A.d - B.d) > 0.02) continue;
      let bMinU = Infinity, bMaxU = -Infinity, bMinV = Infinity, bMaxV = -Infinity;
      for (const idx of B.used) {
        const k = idx * 3;
        const u = A.t1x * B.m.positions[k] + A.t1y * B.m.positions[k + 1] + A.t1z * B.m.positions[k + 2];
        const v = A.t2x * B.m.positions[k] + A.t2y * B.m.positions[k + 1] + A.t2z * B.m.positions[k + 2];
        if (u < bMinU) bMinU = u; if (u > bMaxU) bMaxU = u;
        if (v < bMinV) bMinV = v; if (v > bMaxV) bMaxV = v;
      }
      if (Math.min(A.maxU, bMaxU) - Math.max(A.minU, bMinU) > 1.0 &&
          Math.min(A.maxV, bMaxV) - Math.max(A.minV, bMinV) > 1.0) {
        biases.set(A.i, Math.max(biases.get(A.i) ?? 0, (biases.get(B.i) ?? 0) + 1));
      }
    }
  }
  return biases;
}

/**
 * Kind-0 map vertex diffuse (FVF 0x252, +24). FUN_004b5d50 freads count*0x2c
 * vertex bytes (0x4b7530), creates a MANAGED FVF 0x252 vertex buffer, locks
 * it and memcpys the same bytes (0x4b7646), so D3D receives the file word
 * unchanged (REA1644). FUN_004bd610 / FUN_004c10f0 draw with LIGHTING 0 and
 * stage 0 COLOROP MODULATE(TEXTURE, DIFFUSE), ALPHAOP MODULATE(TEXTURE,
 * CURRENT) (REA1628/1629). D3DCOLOR is 0xAARRGGBB.
 */
export function nativeDiffuseRgba(colors) {
  if (!colors || typeof colors.length !== 'number') return null;
  const rgba = new Float32Array(colors.length * 4);
  for (let i = 0; i < colors.length; i++) {
    const c = colors[i] >>> 0;
    rgba[i * 4] = ((c >>> 16) & 255) / 255;
    rgba[i * 4 + 1] = ((c >>> 8) & 255) / 255;
    rgba[i * 4 + 2] = (c & 255) / 255;
    rgba[i * 4 + 3] = (c >>> 24) / 255;
  }
  return rgba;
}

/**
 * Stage-1 texture for kind-0 map materials whose record flags are 2.
 *
 * Map reader FUN_004b5d50 (decompiled/021-read-map.c): stage 0 replaces the
 * last two characters of the name with 'a'+material index and '0' ('2' when
 * DAT_00a94e94 != 0). A flags == 2 record also loads the same name with '1'
 * ('3'), stored at material record +8.
 *
 * FUN_004c10f0 (REA1628) sets stage 1 TEXCOORDINDEX 1 before the pass. A
 * flags == 2 draw binds record +8 to stage 1 with COLOROP SELECTARG1 /
 * COLORARG1 CURRENT and ALPHAOP SELECTARG1 / ALPHAARG1 TEXTURE. Color is the
 * stage-0 result, and alpha is the second texture's alpha sampled with the
 * second UV set. Afterwards COLOROP and ALPHAOP on stage 1 return to DISABLE.
 * Other flags bind no stage-1 texture.
 */
export function nativeMapStageOneTexturePath(stageZeroPath) {
  if (typeof stageZeroPath !== 'string' || stageZeroPath.length < 2) return null;
  const last = stageZeroPath.at(-1);
  if (last !== '0' && last !== '2') return null;
  return stageZeroPath.slice(0, -1) + (last === '0' ? '1' : '3');
}

// Stage-1 ALPHAOP SELECTARG1(TEXTURE) replaces the stage-0 alpha.
export const NATIVE_MAP_STAGE1_ALPHA_FRAGMENT = 'diffuseColor.a = texture2D( alphaMap, vAlphaMapUv ).a;';

export function applyNativeMapStageOne(material, stageOneTexture) {
  if (!material || !stageOneTexture) return material;
  stageOneTexture.channel = 1;
  stageOneTexture.needsUpdate = true;
  material.alphaMap = stageOneTexture;
  material.needsUpdate = true;
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <alphamap_fragment>', NATIVE_MAP_STAGE1_ALPHA_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'bots-map-stage1-alpha';
  return material;
}

/**
 * Character and monster mesh material from FUN_00470410.
 * A non-zero material-record dword enables ALPHABLENDENABLE with SRCALPHA and
 * INVSRCALPHA. That branch does not enable the map alpha test. Cull for
 * characters is CCW, which is FrontSide under the same Z flip as the map.
 */
/**
 * Sector actor fixed-function lighting (D3DRS_LIGHTING = 1 in FUN_00470410
 * for players at 0x470508 and FUN_005f1330 for NPCs at 0x5f157e).
 *
 * Light 0 comes from FUN_004b2370 (0x4b3aa3..0x4b3b8d), and FUN_0044e9a0 sets
 * the same values. It is D3DLIGHT9 Type 3 (directional). Diffuse and specular
 * are (1,1,1,1), Ambient is (0.5,0.5,0.5,0.5) and Direction is (0,-1,1). The
 * call is SetLight(0) and then LightEnable(0, TRUE). D3DMATERIAL9 has Diffuse,
 * Ambient and Specular (1,1,1,1), Emissive 0 and Power 0x42206666.
 * No game code writes D3DRS_AMBIENT (0x8b), COLORVERTEX (0x8d),
 * DIFFUSE/AMBIENTMATERIALSOURCE (0x91/0x93), NORMALIZENORMALS (0x8f) or
 * SPECULARENABLE TRUE (REA1676-1698). D3D9 defaults therefore apply: global
 * ambient 0, diffuse from the FVF 0x252 vertex colour (COLOR1), ambient from
 * the material, normals not renormalised, and no specular. Per vertex:
 *   rgb = clamp(Ma*La + Cd*Ld*max(0, N.L)), a = Cd.a
 * The world-space N is the inverse-transpose transform, not normalised. L is
 * -normalize(Direction). Stage 0 then modulates the texture by this colour.
 */
export const NATIVE_ACTOR_LIGHT = Object.freeze({type: 3, diffuse: [1, 1, 1, 1], specular: [1, 1, 1, 1],
  ambient: [0.5, 0.5, 0.5, 0.5], direction: [0, -1, 1]});
export const NATIVE_ACTOR_MATERIAL = Object.freeze({diffuse: [1, 1, 1, 1], ambient: [1, 1, 1, 1],
  specular: [1, 1, 1, 1], emissive: [0, 0, 0, 0], power: 40.099998474121094});
// The browser world is the native world with Z negated (world.scale.z = -1).
// Normals and directions transform by that same reflection.
export function nativeActorLightVector(flipZ = true) {
  const d = NATIVE_ACTOR_LIGHT.direction, length = Math.hypot(...d);
  const v = d.map(value => -value / length);
  return flipZ ? [v[0], v[1], -v[2]] : v;
}
export function nativeActorVertexLighting(normal, rgba, flipZ = true) {
  const l = nativeActorLightVector(flipZ);
  const ndotl = Math.max(0, normal[0] * l[0] + normal[1] * l[1] + normal[2] * l[2]);
  const clamp = value => Math.min(1, Math.max(0, value));
  const rgb = [0, 1, 2].map(i => clamp(NATIVE_ACTOR_MATERIAL.ambient[i] * NATIVE_ACTOR_LIGHT.ambient[i]
    + rgba[i] * NATIVE_ACTOR_LIGHT.diffuse[i] * ndotl));
  return [...rgb, rgba[3]];
}
export function applyNativeActorLighting(material) {
  const [lx, ly, lz] = nativeActorLightVector(true);
  const ambient = NATIVE_ACTOR_MATERIAL.ambient.slice(0, 3).map((value, i) => value * NATIVE_ACTOR_LIGHT.ambient[i]);
  const diffuse = NATIVE_ACTOR_LIGHT.diffuse.slice(0, 3);
  const f = value => Number(value).toFixed(9);
  material.vertexColors = true;
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
	{
		vec3 nativeN = mat3( transpose( inverse( modelMatrix ) ) ) * normal;
		float nativeNdotL = max( dot( nativeN, vec3( ${f(lx)}, ${f(ly)}, ${f(lz)} ) ), 0.0 );
		vColor = vec4( clamp( vec3( ${f(ambient[0])}, ${f(ambient[1])}, ${f(ambient[2])} ) + vColor.rgb * vec3( ${f(diffuse[0])}, ${f(diffuse[1])}, ${f(diffuse[2])} ) * nativeNdotL, 0.0, 1.0 ), vColor.a );
	}`);
  };
  material.customProgramCacheKey = () => 'bots-actor-fixed-function-light';
  // 470410 status tint: TEXTUREFACTOR plus stage-0 COLOROP 0xb (ADDSMOOTH)
  // with ARG1 TEXTURE and ARG2 TFACTOR. The lit diffuse is not used in colour;
  // ALPHAOP keeps its modulate.
  const tint = {value: [0, 0, 0]}, tintOn = {value: 0};
  material.userData.nativeTint = tint; material.userData.nativeTintOn = tintOn;
  // 5f1330 NPC styles (sector-npc-style.js): 1 ADDSMOOTH TFACTOR, 2 inverted
  // texel MODULATE lit diffuse, 3 texel MODULATE TFACTOR; alpha multiplies.
  const style = {value: 0}, styleColor = {value: [1, 1, 1]}, alpha = {value: 1};
  Object.assign(material.userData, {nativeStyle: style, nativeStyleColor: styleColor, nativeAlpha: alpha,
    nativeBaseTransparent: Boolean(material.transparent), nativeBaseBlending: material.blending});
  const lighting = material.onBeforeCompile;
  material.onBeforeCompile = shader => {
    lighting(shader);
    Object.assign(shader.uniforms, {nativeTint: tint, nativeTintOn: tintOn, nativeStyle: style, nativeStyleColor: styleColor, nativeAlpha: alpha});
    shader.fragmentShader = 'uniform vec3 nativeTint;\nuniform float nativeTintOn;\nuniform float nativeStyle;\nuniform vec3 nativeStyleColor;\nuniform float nativeAlpha;\n' + shader.fragmentShader
      .replace('#include <map_fragment>', '#include <map_fragment>\n\tvec3 nativeTexel = diffuseColor.rgb;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n\tif ( nativeStyle > 2.5 ) diffuseColor.rgb = nativeTexel * nativeStyleColor;\n\telse if ( nativeStyle > 1.5 ) diffuseColor.rgb = ( 1.0 - nativeTexel ) * vColor.rgb;\n\telse if ( nativeStyle > 0.5 ) diffuseColor.rgb = nativeTexel + nativeStyleColor - nativeTexel * nativeStyleColor;\n\tif ( nativeTintOn > 0.5 ) diffuseColor.rgb = nativeTexel + nativeTint - nativeTexel * nativeTint;\n\tdiffuseColor.a *= nativeAlpha;');
  };
  return material;
}
// FUN_00470410 (decompiled/015 lines 197-208): with +0x5b8 == 0 and
// +0x5d18[player] == 0, a nonzero +0x5e0 (recovery protection, index 0x178)
// sets TEXTUREFACTOR 0xff202020 with ADDSMOOTH.
// While the transformation-pending flag +0x5d18 is set (receive reason 2),
// 470410 skips the protection tint and blinks instead: with
// elapsed = timeGetTime() - +0x5cd8 (unsigned), elapsed < 41 draws
// TEXTUREFACTOR 0xff900000 (red), 41..80 draws untinted, and > 80 stores the
// current time in +0x5cd8 without tinting that frame. The first stage block
// picks blue 0xff000090 when FUN_00449a20 (team) is neither 0 nor 1; the
// second block, which runs only for an untransformed body (+0x5cc == 0),
// overwrites that with red. Reason 2 copies +0x5cf8 into +0x5cd8, so the
// blink starts lit.
export const NATIVE_PROTECTION_TINT = 0xff202020;
export const NATIVE_TRANSFORM_FLASH_RED = 0xff900000;
export const NATIVE_TRANSFORM_FLASH_BLUE = 0xff000090;
export function nativeTransformFlashStep(clock, now) {
  const elapsed = (Math.trunc(now) - Math.trunc(clock)) >>> 0;
  if (elapsed < 0x29) return {lit: true, clock};
  if (elapsed > 0x50) return {lit: false, clock: Math.trunc(now) >>> 0};
  return {lit: false, clock};
}
function tintRgb(c) {
  return [((c >>> 16) & 255) / 255, ((c >>> 8) & 255) / 255, (c & 255) / 255];
}
export function nativePlayerStatusTint({recoveryProtected, transformPending = false, flashLit = false, transformed = false, team = 0}) {
  if (transformPending) {
    if (!flashLit) return null;
    return tintRgb(transformed && team !== 0 && team !== 1 ? NATIVE_TRANSFORM_FLASH_BLUE : NATIVE_TRANSFORM_FLASH_RED);
  }
  if (!recoveryProtected) return null;
  return tintRgb(NATIVE_PROTECTION_TINT);
}
// 470410 draws the body only while +0x5b8 is 0. ReplyMatchGameUserDie
// (590720, opcode 2f22) sets +0x5b8 = 1 and +0x5bc = the death tick for the
// reported slot, so the body leaves the scene once the death reply arrives.
// The TFACTOR-alpha branch inside 470410 tests +0x5b8 != 0 after the outer
// gate already required 0, so it never draws. 5b6bf0 sends the same flag as
// the 2b38 alive byte.
export function nativePlayerBodyDrawn({deathReplyReceived}) {
  return !deathReplyReceived;
}
export function setNativeActorTint(material, rgb) {
  const tint = material?.userData?.nativeTint, on = material?.userData?.nativeTintOn;
  if (!tint || !on) return;
  if (rgb) { tint.value = rgb; on.value = 1; } else on.value = 0;
}

export function cloneNativeActorMaterial(source) {
  if (!source || typeof source.clone !== 'function') return source;
  const cloned = source.clone();
  const baseTransparent = source.userData?.nativeBaseTransparent;
  const baseBlending = source.userData?.nativeBaseBlending;
  if (baseTransparent !== undefined) cloned.transparent = baseTransparent;
  if (baseBlending !== undefined) cloned.blending = baseBlending;
  // Reset copied userData uniform references and install fresh per-material
  // lighting/tint/style/alpha uniform objects bound to this clone's shader hook.
  cloned.userData = { ...source.userData };
  delete cloned.userData.nativeTint;
  delete cloned.userData.nativeTintOn;
  delete cloned.userData.nativeStyle;
  delete cloned.userData.nativeStyleColor;
  delete cloned.userData.nativeAlpha;
  return applyNativeActorLighting(cloned);
}

export function nativeActorMaterialOptions(materialFlags, THREE) {
  const blended = (materialFlags ?? 0) !== 0;
  return {
    side: THREE?.FrontSide ?? 0,
    transparent: blended,
    depthWrite: true,
    alphaTest: 0,
    blending: blended ? (THREE?.NormalBlending ?? 1) : (THREE?.NoBlending ?? 0),
  };
}

/**
 * FUN_004bd610 reads the kind-0 instance as a dword at +0x59. Non-zero selects
 * D3DCULL_CW for that instance. Training Camp's record is 0 there.
 */
export function nativeObjInstanceCullCW(recordHex) {
  if (typeof recordHex !== 'string' || recordHex.length < (0x59 + 4) * 2) return false;
  const bytes = new Uint8Array(recordHex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(recordHex.slice(i * 2, i * 2 + 2), 16);
  const view = new DataView(bytes.buffer);
  return view.getInt32(0x59, true) !== 0;
}

// Three.js reverses front-face winding for a negative world determinant.
// Cancel the extra reversal from an OBJ instance's own reflection so the
// authored D3D cull direction remains in world space.
export function sectorObjMaterialCullCW({recordHex,matrix}) {
  return nativeObjInstanceCullCW(recordHex)!==reflectedMapMatrix(matrix);
}

function reflectedMapMatrix(matrix) {
  const determinant=matrix[0]*(matrix[5]*matrix[10]-matrix[6]*matrix[9])
    -matrix[4]*(matrix[1]*matrix[10]-matrix[2]*matrix[9])
    +matrix[8]*(matrix[1]*matrix[6]-matrix[2]*matrix[5]);
  return determinant<0;
}

export function sectorFluidMaterialOptions({recordHex,matrix},{rule,mapId,layerIndex=0,dedupeOverlap=false},THREE){
  // 4bd610 enables source-alpha blending for the FLU pass. Its 80-byte
  // instance record supplies an independent cull override at +0x48.
  const cullCW=parseInt(recordHex.slice(0x48*2,0x4c*2),16)!==0;
  const depthWrite=!(rule===2&&[6,7,8].includes(mapId)||(rule===0||rule===1)&&mapId===3);
  // Use a unique non-zero 8-bit stencil ID (1..255) per layer rather than a
  // 1-bit mask (`1 << (layerIndex & 7)`), which wrapped after 8 layers and
  // punched holes in high-layer FLU meshes (up to 153 layers in battle-fluids-8).
  const stencilRef=(Math.max(0,Math.trunc(layerIndex))%255)+1;
  return {
    side:cullCW!==reflectedMapMatrix(matrix)?THREE.BackSide:THREE.FrontSide,
    transparent:true,
    blending:THREE.NormalBlending,
    depthWrite,
    // Deduplicate overlapping multi-tile fluid placements per mesh layer via a
    // unique per-layer stencil ID (drawn contiguously per layer) so tilting
    // lower sheets never z-fight and translucent upper wave layers never
    // double-blend or flicker across tile seams.
    ...(dedupeOverlap?{
      stencilWrite:true,
      stencilRef,
      stencilFuncMask:0xff,
      stencilWriteMask:0xff,
      stencilFunc:THREE.NotEqualStencilFunc,
      stencilFail:THREE.KeepStencilOp,
      stencilZFail:THREE.KeepStencilOp,
      stencilZPass:THREE.ReplaceStencilOp,
    }:{}),
  };
}

function sanitizeFloat(f) {
  return Number.isFinite(f) ? f : 0.0;
}

/**
 * Parse native BSC binary buffer (FUN_0046f8c0 / 0x446180).
 */
export function decodeBscGeometry(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.length < 15) {
    throw new Error('Truncated 15-byte BSC header');
  }

  const meshCount = bytes[0];
  const materialCount = bytes[1];
  const refCount = bytes[2];

  let cursor = 15;
  const refs = [];

  for (let r = 0; r < refCount; r++) {
    if (cursor + 79 > bytes.length) throw new Error('Truncated BSC bone reference');
    const start = cursor;
    let endName = cursor;
    while (endName < cursor + 64 && bytes[endName] !== 0) endName++;
    const name = new TextDecoder('ascii').decode(bytes.subarray(cursor, endName));
    const positionCount = bytes[cursor + 65];
    const rotationCount = bytes[cursor + 66];
    cursor += 79;
    const end = cursor + positionCount * 12 + rotationCount * 16;
    if (end > bytes.length) throw new Error('Truncated BSC bone reference tracks');
    refs.push({ name, positionCount, rotationCount, sourceRange: { offset: start, end } });
    cursor = end;
  }

  const materials = [];
  if (cursor + materialCount * 12 > bytes.length) throw new Error('Truncated BSC material table');
  for (let m = 0; m < materialCount; m++) {
    const flags = view.getUint32(cursor, true);
    const textureId = view.getUint32(cursor + 4, true);
    const extra = view.getUint32(cursor + 8, true);
    materials.push({ flags, textureId, extra });
    cursor += 12;
  }

  const meshes = [];
  for (let m = 0; m < meshCount; m++) {
    if (cursor + 98 > bytes.length) throw new Error('Truncated BSC mesh header');
    const start = cursor;
    let endName = cursor;
    while (endName < cursor + 64 && bytes[endName] !== 0) endName++;
    const name = new TextDecoder('ascii').decode(bytes.subarray(cursor, endName));
    const materialIndex = view.getUint16(cursor + 64, true);
    const vertexCount = view.getUint32(cursor + 66, true);
    const indexCount = view.getUint32(cursor + 70, true);

    if (materialIndex >= materialCount || vertexCount > 65536 || indexCount % 3 !== 0) {
      throw new Error('Invalid BSC mesh counts/material');
    }

    const flags = bytes.subarray(cursor + 74, cursor + 98);
    cursor += 98;

    const vertBytes = vertexCount * 44;
    const idxBytes = indexCount * 2;
    if (cursor + vertBytes + idxBytes > bytes.length) throw new Error('Truncated BSC vertex/index array');

    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const colors = new Uint32Array(vertexCount);
    const uvs = new Float32Array(vertexCount * 2);
    const uvs2 = new Float32Array(vertexCount * 2);

    for (let v = 0; v < vertexCount; v++) {
      const vOff = cursor + v * 44;
      positions[v * 3 + 0] = sanitizeFloat(view.getFloat32(vOff + 0, true));
      positions[v * 3 + 1] = sanitizeFloat(view.getFloat32(vOff + 4, true));
      positions[v * 3 + 2] = sanitizeFloat(view.getFloat32(vOff + 8, true));

      normals[v * 3 + 0] = sanitizeFloat(view.getFloat32(vOff + 12, true));
      normals[v * 3 + 1] = sanitizeFloat(view.getFloat32(vOff + 16, true));
      normals[v * 3 + 2] = sanitizeFloat(view.getFloat32(vOff + 20, true));

      colors[v] = view.getUint32(vOff + 24, true);

      uvs[v * 2 + 0] = sanitizeFloat(view.getFloat32(vOff + 28, true));
      uvs[v * 2 + 1] = sanitizeFloat(view.getFloat32(vOff + 32, true));

      uvs2[v * 2 + 0] = sanitizeFloat(view.getFloat32(vOff + 36, true));
      uvs2[v * 2 + 1] = sanitizeFloat(view.getFloat32(vOff + 40, true));
    }
    cursor += vertBytes;

    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) {
      indices[i] = view.getUint16(cursor + i * 2, true);
      if (indices[i] >= vertexCount) throw new Error('BSC index outside vertex array');
    }
    cursor += idxBytes;

    // Bounds min/max
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (let v = 0; v < vertexCount; v++) {
      const x = positions[v * 3 + 0];
      const y = positions[v * 3 + 1];
      const z = positions[v * 3 + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const bounds = vertexCount > 0 ? [minX, maxX, minY, maxY, minZ, maxZ] : [0, 0, 0, 0, 0, 0];

    const matRec = materials[materialIndex] ?? null;
    const renderState = decodeRenderState(flags, matRec);

    meshes.push({
      name,
      materialIndex,
      materialFlags: matRec?.flags ?? 0,
      renderState,
      positions,
      normals,
      colors,
      uvs,
      uvs2,
      indices,
      bounds,
      textureSuffix: materialIndex < TEXTURE_SUFFIX_ALPHABET.length ? `b${TEXTURE_SUFFIX_ALPHABET[materialIndex]}0` : null,
      sourceRange: { offset: start, end: cursor, vertexOffset: start + 98, vertexStride: 44 }
    });
  }

  if (cursor !== bytes.length) {
    throw new Error(`BSC structured reads ended at ${cursor}, file has ${bytes.length} bytes`);
  }

  return {
    format: 'BSC',
    meshCount,
    materialCount,
    refCount,
    boneReferences: refs,
    materials,
    meshes
  };
}

/**
 * Parse native OBJ binary buffer (FUN_00595e50 / 0x4471b0).
 */
export function decodeObjGeometry(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (bytes.length < 54) {
    throw new Error('Truncated 54-byte OBJ header');
  }

  const meshCount = view.getUint16(0, true);
  const materialCount = view.getUint16(2, true);
  const refCount = view.getUint16(4, true);
  const eventCount = view.getUint16(6, true);
  const auxCount = view.getUint16(8, true);
  const boneCount = bytes[14];
  const frameCount = view.getUint16(15, true);
  const groupCount = bytes[17];

  let cursor = 54;
  const groupLengths = [];
  for (let g = 0; g < groupCount; g++) {
    groupLengths.push(view.getUint32(cursor + g * 4, true));
  }
  cursor += groupCount * 4;
  cursor += frameCount * 3; // frame metadata 1
  cursor += frameCount * 4; // frame metadata 2

  const bones = [];
  for (let b = 0; b < boneCount; b++) {
    if (cursor + 68 + frameCount * 64 > bytes.length) throw new Error('Truncated OBJ bone track');
    let endName = cursor;
    while (endName < cursor + 64 && bytes[endName] !== 0) endName++;
    const name = new TextDecoder('ascii').decode(bytes.subarray(cursor, endName));
    bones.push({ name, offset: cursor });
    cursor += 68 + frameCount * 64;
  }

  for (let e = 0; e < eventCount; e++) {
    if (cursor + 239 > bytes.length) throw new Error('Truncated OBJ event');
    cursor += 239 + (bytes[cursor + 197] === 255 ? 240 : 0);
  }

  for (let a = 0; a < auxCount; a++) {
    if (cursor + 18 > bytes.length) throw new Error('Truncated OBJ aux event');
    cursor += 18 + (bytes[cursor + 4] === 255 ? 19 : 0);
  }

  const refs = [];
  for (let r = 0; r < refCount; r++) {
    if (cursor + 79 > bytes.length) throw new Error('Truncated OBJ bone reference');
    const start = cursor;
    let endName = cursor;
    while (endName < cursor + 64 && bytes[endName] !== 0) endName++;
    const name = new TextDecoder('ascii').decode(bytes.subarray(cursor, endName));
    const positionCount = bytes[cursor + 65];
    const rotationCount = bytes[cursor + 66];
    cursor += 79;
    const end = cursor + positionCount * 12 + rotationCount * 16;
    if (end > bytes.length) throw new Error('Truncated OBJ bone reference tracks');
    refs.push({ name, positionCount, rotationCount, sourceRange: { offset: start, end } });
    cursor = end;
  }

  const materials = [];
  if (cursor + materialCount * 12 > bytes.length) throw new Error('Truncated OBJ material table');
  for (let m = 0; m < materialCount; m++) {
    const flags = view.getUint32(cursor, true);
    const textureId = view.getUint32(cursor + 4, true);
    const extra = view.getUint32(cursor + 8, true);
    materials.push({ flags, textureId, extra });
    cursor += 12;
  }

  const meshes = [];
  for (let m = 0; m < meshCount; m++) {
    if (cursor + 122 > bytes.length) throw new Error('Truncated 122-byte OBJ mesh header');
    const start = cursor;
    let endName = cursor;
    while (endName < cursor + 64 && bytes[endName] !== 0) endName++;
    const name = new TextDecoder('ascii').decode(bytes.subarray(cursor, endName));
    const materialIndex = view.getUint16(cursor + 64, true);
    const vertexCount = view.getUint32(cursor + 66, true);
    const indexCount = view.getUint32(cursor + 70, true);

    const hasInvalidMaterial = materialCount > 0 ? (materialIndex !== 0xFFFF && materialIndex >= materialCount) : false;
    if (hasInvalidMaterial || vertexCount > 65536 || indexCount % 3 !== 0) {
      throw new Error('Invalid OBJ mesh counts/material');
    }

    const bbox = [
      view.getFloat32(cursor + 74, true),
      view.getFloat32(cursor + 78, true),
      view.getFloat32(cursor + 82, true),
      view.getFloat32(cursor + 86, true),
      view.getFloat32(cursor + 90, true),
      view.getFloat32(cursor + 94, true),
    ];

    const flags = bytes.subarray(cursor + 98, cursor + 122);
    cursor += 122;

    const vertBytes = vertexCount * 44;
    const idxBytes = indexCount * 2;
    if (cursor + vertBytes + idxBytes > bytes.length) throw new Error('Truncated OBJ vertex/index array');

    const positions = new Float32Array(vertexCount * 3);
    const normals = new Float32Array(vertexCount * 3);
    const colors = new Uint32Array(vertexCount);
    const uvs = new Float32Array(vertexCount * 2);
    const uvs2 = new Float32Array(vertexCount * 2);

    for (let v = 0; v < vertexCount; v++) {
      const vOff = cursor + v * 44;
      positions[v * 3 + 0] = sanitizeFloat(view.getFloat32(vOff + 0, true));
      positions[v * 3 + 1] = sanitizeFloat(view.getFloat32(vOff + 4, true));
      positions[v * 3 + 2] = sanitizeFloat(view.getFloat32(vOff + 8, true));

      normals[v * 3 + 0] = sanitizeFloat(view.getFloat32(vOff + 12, true));
      normals[v * 3 + 1] = sanitizeFloat(view.getFloat32(vOff + 16, true));
      normals[v * 3 + 2] = sanitizeFloat(view.getFloat32(vOff + 20, true));

      colors[v] = view.getUint32(vOff + 24, true);

      uvs[v * 2 + 0] = sanitizeFloat(view.getFloat32(vOff + 28, true));
      uvs[v * 2 + 1] = sanitizeFloat(view.getFloat32(vOff + 32, true));

      uvs2[v * 2 + 0] = sanitizeFloat(view.getFloat32(vOff + 36, true));
      uvs2[v * 2 + 1] = sanitizeFloat(view.getFloat32(vOff + 40, true));
    }
    cursor += vertBytes;

    const indices = new Uint16Array(indexCount);
    for (let i = 0; i < indexCount; i++) {
      indices[i] = view.getUint16(cursor + i * 2, true);
      if (indices[i] >= vertexCount) throw new Error('OBJ index outside vertex array');
    }
    cursor += idxBytes;

    const matRec = materials[materialIndex] ?? null;
    const renderState = decodeRenderState(flags, matRec);

    meshes.push({
      name,
      materialIndex,
      materialFlags: matRec?.flags ?? 0,
      renderState,
      positions,
      normals,
      colors,
      uvs,
      uvs2,
      indices,
      bounds: bbox,
      textureSuffix: materialIndex < TEXTURE_SUFFIX_ALPHABET.length ? `o${TEXTURE_SUFFIX_ALPHABET[materialIndex]}0` : null,
      sourceRange: { offset: start, end: cursor, vertexOffset: start + 122, vertexStride: 44 }
    });
  }

  if (cursor !== bytes.length) {
    throw new Error(`OBJ structured reads ended at ${cursor}, file has ${bytes.length} bytes`);
  }

  return {
    format: 'OBJ',
    meshCount,
    materialCount,
    refCount,
    eventCount,
    auxCount,
    boneCount,
    frameCount,
    groupCount,
    groupLengths,
    bones,
    boneReferences: refs,
    materials,
    meshes
  };
}
