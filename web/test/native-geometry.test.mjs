import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as THREE from 'three';
import {createEquippedPartMaterialUpdater} from '../src/sector-player-body.js';
import {
  D3DCULL,
  nativeMapStageOneTexturePath,
  nativeDiffuseRgba,
  NATIVE_ACTOR_LIGHT,
  NATIVE_ACTOR_MATERIAL,
  nativeActorLightVector,
  nativeActorVertexLighting,
  applyNativeActorLighting,
  nativePlayerStatusTint,
  setNativeActorTint,
  NATIVE_PROTECTION_TINT,
  applyNativeMapStageOne,
  NATIVE_MAP_STAGE1_ALPHA_FRAGMENT,
  D3DBLEND,
  D3DRENDERSTATE,
  D3DCMPFUNC,
  D3DFVF,
  decodeRenderState,
  createNativeMaterialOptions,
  decodeBscGeometry,
  decodeObjGeometry,
  NATIVE_MAP_ALPHA_REF,
  nativeMapMaterialOptions,
  sectorMapDecal,
  sectorMapCoplanarBias,
  nativeActorMaterialOptions,
  nativeObjInstanceCullCW,
  sectorObjMaterialCullCW,
  sectorFluidMaterialOptions,
} from '../src/native-geometry.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const CLIENT = path.join(ROOT, 'Bots');

test('Reboot and X-Entrance-Elite overlapping fluid placements use per-layer stencil deduplication without polygonOffset seams',()=>{
  const assets=path.join(ROOT,'assets/meshes');
  const read=file=>JSON.parse(fs.readFileSync(path.join(assets,file),'utf8'));
  for(const [mapId,expectedCount,expectedAlpha] of [[11,3,[10,245]],[12,4,[57,191]]]){
    const map=read(`sector-${mapId}.json`);
    const instances=map.scene.instances.filter(instance=>instance.kind===2);
    assert.equal(instances.length,expectedCount);
    assert.equal(new Set(instances.map(instance=>instance.resource)).size,1);
    const fluid=read(`sector-fluids-${mapId}.json`)[instances[0].resource];
    assert.equal(fluid.meshes.length,2);
    assert.equal(fluid.meshes[1].materialFlags,0);
    assert.deepEqual(fluid.meshes[1].textureAlphaRange,expectedAlpha);
    for(const instance of instances){
      for(const layerIndex of [0,1]){
        const expectedRef=layerIndex+1;
        const material=new THREE.MeshBasicMaterial(sectorFluidMaterialOptions(instance,{rule:2,mapId,layerIndex,dedupeOverlap:true},THREE));
        assert.equal(material.transparent,true);
        assert.equal(material.blending,THREE.NormalBlending);
        assert.equal(material.alphaTest,0);
        assert.equal(material.side,THREE.FrontSide);
        assert.equal(material.depthWrite,true);
        assert.equal(material.polygonOffset,false);
        assert.equal(material.stencilWrite,true);
        assert.equal(material.stencilRef,expectedRef);
        assert.equal(material.stencilFuncMask,0xff);
        assert.equal(material.stencilWriteMask,0xff);
        assert.equal(material.stencilFunc,THREE.NotEqualStencilFunc);
        assert.equal(material.stencilFail,THREE.KeepStencilOp);
        assert.equal(material.stencilZFail,THREE.KeepStencilOp);
        assert.equal(material.stencilZPass,THREE.ReplaceStencilOp);
      }
    }
  }
  const instance=read('sector-11.json').scene.instances.find(entry=>entry.kind===2);
  const single=new THREE.MeshBasicMaterial(sectorFluidMaterialOptions(instance,{rule:2,mapId:11,layerIndex:0,dedupeOverlap:false},THREE));
  assert.equal(single.stencilWrite,false);
  assert.equal(single.polygonOffset,false);
  const cullRecord=Buffer.from(instance.recordHex,'hex');
  cullRecord.writeInt32LE(1,0x48);
  const cw={...instance,recordHex:cullRecord.toString('hex')};
  assert.equal(sectorFluidMaterialOptions(cw,{rule:2,mapId:11},THREE).side,THREE.BackSide);
  const reflected={...cw,matrix:new THREE.Matrix4().makeScale(-1,1,1).toArray()};
  assert.equal(sectorFluidMaterialOptions(reflected,{rule:2,mapId:11},THREE).side,THREE.FrontSide);
  assert.equal(sectorFluidMaterialOptions(instance,{rule:2,mapId:6,layerIndex:0,dedupeOverlap:false},THREE).depthWrite,false);
});

test('X-Entrance spawn platform applies its authored cull once across the reflected instance',()=>{
  const map=JSON.parse(fs.readFileSync(path.join(ROOT,'assets/meshes/sector-9.json'),'utf8'));
  const platform=map.scene.instances.find(instance=>instance.kind===0&&instance.id===0);
  assert.equal(nativeObjInstanceCullCW(platform.recordHex),true);
  assert.ok(new THREE.Matrix4().fromArray(platform.matrix).determinant()<0);
  assert.equal(sectorObjMaterialCullCW(platform),false);
  assert.equal(sectorObjMaterialCullCW({...platform,matrix:new THREE.Matrix4().toArray()}),true);
});

test('native FVF descriptor and D3D constants match bots.exe and DirectX 8/9', () => {
  // FVF 0x252 = D3DFVF_XYZ (2) | D3DFVF_NORMAL (0x10) | D3DFVF_DIFFUSE (0x40) | D3DFVF_TEX2 (0x200)
  assert.equal(D3DFVF.XYZ | D3DFVF.NORMAL | D3DFVF.DIFFUSE | D3DFVF.TEX2, 0x252);
  assert.equal(D3DFVF.NATIVE_FVF, 0x252);
  assert.equal(D3DFVF.VERTEX_STRIDE, 44);

  // D3D Render states recovered from FUN_00446d90 / FUN_00470410
  assert.equal(D3DRENDERSTATE.ZWRITEENABLE, 14); // 0x0e
  assert.equal(D3DRENDERSTATE.ALPHATESTENABLE, 15); // 0x0f
  assert.equal(D3DRENDERSTATE.SRCBLEND, 19); // 0x13
  assert.equal(D3DRENDERSTATE.DESTBLEND, 20); // 0x14
  assert.equal(D3DRENDERSTATE.CULLMODE, 22); // 0x16
  assert.equal(D3DRENDERSTATE.ALPHAREF, 24); // 0x18
  assert.equal(D3DRENDERSTATE.ALPHAFUNC, 25); // 0x19
  assert.equal(D3DRENDERSTATE.ALPHABLENDENABLE, 27); // 0x1b
  assert.equal(D3DRENDERSTATE.LIGHTING, 137); // 0x89

  // D3D Cull modes
  assert.equal(D3DCULL.NONE, 1);
  assert.equal(D3DCULL.CW, 2);
  assert.equal(D3DCULL.CCW, 3);

  // D3D Blend factors
  assert.equal(D3DBLEND.SRCALPHA, 5);
  assert.equal(D3DBLEND.INVSRCALPHA, 6);

  // D3D Compare func
  assert.equal(D3DCMPFUNC.GREATEREQUAL, 7);
});

test('decodeRenderState maps native material flags and ignores D3D pointer tail garbage', () => {
  // Default opaque mesh: cull CCW, alpha blend false, zwrite true
  const defaultFlags = new Uint8Array(24);
  const rsDefault = decodeRenderState(defaultFlags, { flags: 0 });
  assert.equal(rsDefault.cullMode, D3DCULL.CCW);
  assert.equal(rsDefault.alphaBlendEnable, false);
  assert.equal(rsDefault.srcBlend, D3DBLEND.ONE);
  assert.equal(rsDefault.destBlend, D3DBLEND.ZERO);
  assert.equal(rsDefault.zWriteEnable, true);
  assert.equal(rsDefault.alphaTestEnable, false);
  assert.equal(rsDefault.lighting, 0);

  // Trailing 24-byte runtime pVB/pIB pointer garbage must never override materialFlags
  const pointerGarbage = new Uint8Array(24);
  pointerGarbage[0] = 1; // looks like D3DCULL_NONE
  pointerGarbage[1] = 1; // looks like ALPHABLENDENABLE
  pointerGarbage[2] = 4; // looks like INVSRCCOLOR
  pointerGarbage[3] = 8; // looks like INVDESTALPHA
  pointerGarbage[4] = 0;
  pointerGarbage[5] = 255; // looks like ALPHAREF = 255
  const rsOpaqueIgnored = decodeRenderState(pointerGarbage, { flags: 0 });
  assert.equal(rsOpaqueIgnored.cullMode, D3DCULL.CCW);
  assert.equal(rsOpaqueIgnored.alphaBlendEnable, false);
  assert.equal(rsOpaqueIgnored.srcBlend, D3DBLEND.ONE);
  assert.equal(rsOpaqueIgnored.destBlend, D3DBLEND.ZERO);
  assert.equal(rsOpaqueIgnored.zWriteEnable, true);
  assert.equal(rsOpaqueIgnored.alphaTestEnable, false);
  assert.equal(rsOpaqueIgnored.alphaTestRef, 0);

  // Material record flags == 1 -> alpha-blended mesh
  const rsTrans = decodeRenderState(pointerGarbage, { flags: 1 });
  assert.equal(rsTrans.cullMode, D3DCULL.CCW);
  assert.equal(rsTrans.alphaBlendEnable, true);
  assert.equal(rsTrans.srcBlend, D3DBLEND.SRCALPHA);
  assert.equal(rsTrans.destBlend, D3DBLEND.INVSRCALPHA);
  assert.equal(rsTrans.zWriteEnable, false);

  // Material record flags == 2 -> alpha-tested mesh (alphaTestRef 128)
  const rsTest = decodeRenderState(pointerGarbage, { flags: 2 });
  assert.equal(rsTest.alphaTestEnable, true);
  assert.equal(rsTest.alphaTestRef, 128);
  assert.equal(rsTest.alphaFunc, D3DCMPFUNC.GREATEREQUAL);

  // Three.js material options mapping
  const mockThree = { DoubleSide: 2, FrontSide: 0 };
  const threeOptsTrans = createNativeMaterialOptions({ ...rsTrans, cullMode: D3DCULL.NONE }, mockThree);
  assert.equal(threeOptsTrans.side, 2);
  assert.equal(threeOptsTrans.transparent, true);
  assert.equal(threeOptsTrans.depthWrite, false);

  const threeOptsTest = createNativeMaterialOptions(rsTest, mockThree);
  assert.equal(threeOptsTest.alphaTest, 128 / 255.0);
});

test('decodeBscGeometry decodes native BSC files with FVF 0x252 and secondary UVs', t => {
  const filePath = path.join(CLIENT, 'data/models/az_000_head.bsc');
  if (!fs.existsSync(filePath)) return t.skip('raw native BSC file not bundled');
  const buffer = fs.readFileSync(filePath);
  const model = decodeBscGeometry(buffer);

  assert.equal(model.format, 'BSC');
  assert.equal(model.meshCount, 2);
  assert.equal(model.materialCount, 1);
  assert.equal(model.refCount, 0);
  assert.equal(model.meshes.length, 2);

  const m0 = model.meshes[0];
  assert.equal(m0.name, 'Bone03');
  assert.equal(m0.materialIndex, 0);
  assert.ok(m0.positions.length > 0);
  assert.equal(m0.positions.length % 3, 0);
  assert.equal(m0.normals.length, m0.positions.length);
  assert.equal(m0.uvs.length, (m0.positions.length / 3) * 2);
  assert.equal(m0.uvs2.length, (m0.positions.length / 3) * 2); // Secondary UV channel
  assert.equal(m0.colors.length, m0.positions.length / 3);
  assert.equal(m0.indices.length % 3, 0);
  assert.equal(m0.textureSuffix, 'ba0');
  assert.equal(m0.sourceRange.vertexStride, 44);

  // Native material render state: opaque character mesh
  assert.equal(m0.renderState.cullMode, D3DCULL.CCW);
  assert.equal(m0.renderState.alphaBlendEnable, false);
  assert.equal(m0.renderState.srcBlend, D3DBLEND.ONE);
  assert.equal(m0.renderState.destBlend, D3DBLEND.ZERO);
  assert.equal(m0.renderState.zWriteEnable, true);
  assert.equal(m0.renderState.alphaTestEnable, false);
  assert.equal(m0.renderState.alphaTestRef, 0);
  assert.equal(m0.renderState.lighting, 0);

  // Total vertices and triangles match documented fixture (240 vertices, 230 triangles)
  const totalVerts = model.meshes.reduce((acc, m) => acc + m.positions.length / 3, 0);
  const totalTris = model.meshes.reduce((acc, m) => acc + m.indices.length / 3, 0);
  assert.equal(totalVerts, 240);
  assert.equal(totalTris, 230);
});

test('decodeBscGeometry recovers previously unsupported BSC records with degenerate normals', t => {
  // data/bases/base_merc05.bsc was previously unsupported due to NaN normal floats
  const filePath = path.join(CLIENT, 'data/bases/base_merc05.bsc');
  if (!fs.existsSync(filePath)) return t.skip('raw native BSC file not bundled');
  const buffer = fs.readFileSync(filePath);
  const model = decodeBscGeometry(buffer);

  assert.equal(model.format, 'BSC');
  assert.equal(model.meshCount, 13);
  assert.equal(model.meshes.length, 13);

  // Every normal and position must be finite (sanitized from NaN to 0.0)
  for (const m of model.meshes) {
    for (let i = 0; i < m.positions.length; i++) {
      assert.ok(Number.isFinite(m.positions[i]), `Position non-finite in ${m.name}`);
    }
    for (let i = 0; i < m.normals.length; i++) {
      assert.ok(Number.isFinite(m.normals[i]), `Normal non-finite in ${m.name}`);
    }
    for (let i = 0; i < m.uvs.length; i++) {
      assert.ok(Number.isFinite(m.uvs[i]), `UV non-finite in ${m.name}`);
    }
  }
});

test('decodeObjGeometry decodes native OBJ files with animation headers and FVF 0x252', t => {
  const filePath = path.join(CLIENT, 'data/maps/planet01_dun01/0000.obj');
  if (!fs.existsSync(filePath)) return t.skip('raw native OBJ file not bundled');
  const buffer = fs.readFileSync(filePath);
  const model = decodeObjGeometry(buffer);

  assert.equal(model.format, 'OBJ');
  assert.equal(model.meshCount, 323);
  assert.equal(model.meshes.length, 323);
  assert.ok(model.materials.length > 0);

  // Verify vertex and triangle counts match fixture (12,710 vertices, 6,262 triangles)
  const totalVerts = model.meshes.reduce((acc, m) => acc + m.positions.length / 3, 0);
  const totalTris = model.meshes.reduce((acc, m) => acc + m.indices.length / 3, 0);
  assert.equal(totalVerts, 12710);
  assert.equal(totalTris, 6262);

  // First mesh has secondary UV channel, bounds, and render state
  const m0 = model.meshes[0];
  assert.equal(m0.uvs2.length, (m0.positions.length / 3) * 2);
  assert.equal(m0.bounds.length, 6);
  assert.ok(m0.renderState);
  assert.equal(m0.renderState.cullMode, D3DCULL.CCW);
  assert.equal(m0.renderState.alphaBlendEnable, false);
  assert.equal(m0.renderState.srcBlend, D3DBLEND.ONE);
  assert.equal(m0.renderState.destBlend, D3DBLEND.ZERO);
  assert.equal(m0.renderState.zWriteEnable, true);
  assert.equal(m0.renderState.alphaTestEnable, false);
  assert.equal(m0.sourceRange.vertexStride, 44);

  // Alpha blended mesh (materialFlags === 1)
  const mBlend = model.meshes.find(m => m.materialFlags === 1);
  assert.ok(mBlend, 'Alpha blended mesh present in map');
  assert.equal(mBlend.renderState.alphaBlendEnable, true);
  assert.equal(mBlend.renderState.srcBlend, D3DBLEND.SRCALPHA);
  assert.equal(mBlend.renderState.destBlend, D3DBLEND.INVSRCALPHA);
  assert.equal(mBlend.renderState.zWriteEnable, false);
});

test('decodeObjGeometry recovers previously unsupported OBJ records across maps and models', t => {
  // Check 3 previously unsupported OBJ assets
  const testFiles = [
    { file: 'data/maps/base_portbattle/0000.obj', expectedMeshes: 321 },
    { file: 'data/maps/base_worldcup/0000.obj', expectedMeshes: 386 },
    { file: 'data/models/shield_070.obj', expectedMeshes: 1 },
  ];
  if (!fs.existsSync(path.join(CLIENT, testFiles[0].file))) return t.skip('raw native OBJ files not bundled');

  for (const { file, expectedMeshes } of testFiles) {
    const filePath = path.join(CLIENT, file);
    const buffer = fs.readFileSync(filePath);
    const model = decodeObjGeometry(buffer);

    assert.equal(model.format, 'OBJ');
    assert.equal(model.meshCount, expectedMeshes, `Mesh count mismatch for ${file}`);
    assert.equal(model.meshes.length, expectedMeshes);

    for (const m of model.meshes) {
      assert.ok(m.positions.length > 0);
      assert.equal(m.positions.length % 3, 0);
      assert.equal(m.normals.length, m.positions.length);
      assert.equal(m.uvs2.length, (m0 => (m0.positions.length / 3) * 2)(m));
      assert.ok(m.renderState);
    }
  }
});

test('kind-0 map materials follow FUN_004bd610 and FUN_004c10f0', () => {
  const opaque = nativeMapMaterialOptions(0, {}, THREE);
  assert.equal(opaque.transparent, false);
  assert.equal(opaque.depthWrite, true);
  assert.equal(opaque.alphaTest, 0);
  assert.equal(opaque.side, THREE.FrontSide);
  assert.equal(opaque.blending, THREE.NoBlending);

  const blended = nativeMapMaterialOptions(1, {}, THREE);
  assert.equal(blended.transparent, true);
  assert.equal(blended.depthWrite, true);
  assert.equal(blended.alphaTest, NATIVE_MAP_ALPHA_REF / 255);
  assert.equal(NATIVE_MAP_ALPHA_REF, 0x10);
  assert.equal(blended.side, THREE.FrontSide);
  assert.equal(blended.blending, THREE.NormalBlending);

  // Instance dword +0x59 selects CW. That is BackSide after the Z flip.
  assert.equal(nativeMapMaterialOptions(1, { cullCW: true }, THREE).side, THREE.BackSide);

  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/meshes/data--maps--planet01_dun01--0000.json'), 'utf8'));
  const counts = new Map();
  for (const mesh of map.meshes) {
    counts.set(mesh.materialFlags, (counts.get(mesh.materialFlags) ?? 0) + 1);
    assert.equal(mesh.renderState.cullMode, D3DCULL.CCW);
    assert.equal(mesh.renderState.alphaBlendEnable, mesh.materialFlags === 1);
    assert.equal(mesh.renderState.srcBlend, mesh.materialFlags === 1 ? 5 : 1);
    assert.equal(mesh.renderState.destBlend, mesh.materialFlags === 1 ? 6 : 0);
    const options = nativeMapMaterialOptions(mesh.materialFlags, {}, THREE);
    assert.equal(options.transparent, mesh.materialFlags !== 0);
    assert.equal(options.alphaTest, mesh.materialFlags !== 0 ? 16 / 255 : 0);
  }
  assert.equal(counts.get(0), 243);
  assert.equal(counts.get(1), 80);
  assert.equal(counts.get(2), undefined);
  assert.ok(map.meshes.filter(m=>m.texture?.endsWith('.o10')).every(sectorMapDecal));
  assert.ok(map.meshes.filter(m=>m.texture?.endsWith('.oc0')).every(m=>!sectorMapDecal(m)));

  const sector = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/meshes/sector-0.json'), 'utf8'));
  const instance = sector.scene.instances.find(item => item.kind === 0);
  assert.equal(nativeObjInstanceCullCW(instance.recordHex), false);
  assert.equal(nativeObjInstanceCullCW(null), false);
});

test('actor materials follow the FUN_00470410 blend branch and CCW front', () => {
  const opaque = nativeActorMaterialOptions(0, THREE);
  assert.equal(opaque.transparent, false);
  assert.equal(opaque.alphaTest, 0);
  assert.equal(opaque.side, THREE.FrontSide);
  assert.equal(opaque.depthWrite, true);
  const blended = nativeActorMaterialOptions(1, THREE);
  assert.equal(blended.transparent, true);
  assert.equal(blended.alphaTest, 0);
  assert.equal(blended.blending, THREE.NormalBlending);
});

test('D3DCULL_CCW front faces stay FrontSide under the sector Z flip', () => {
  // D3DCULL_CCW culls counterclockwise faces in window coordinates, where Y
  // increases downward. That keeps faces that are counterclockwise when Y is
  // up. The sector camera stores the native eye with Z negated, and the world
  // group applies scale.z = -1. The kept face is still counterclockwise in
  // Three.js, so FrontSide matches. The opposite winding is culled.
  const front = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 1), new THREE.Vector3(0, 1, 1)];
  const back = [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 1), new THREE.Vector3(1, 0, 1)];
  const parent = new THREE.Group();
  parent.scale.z = -1;
  parent.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 0, 5);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const area = points => {
    const projected = points.map(point => point.clone().applyMatrix4(parent.matrixWorld).project(camera));
    return (projected[1].x - projected[0].x) * (projected[2].y - projected[0].y)
      - (projected[1].y - projected[0].y) * (projected[2].x - projected[0].x);
  };
  assert.ok(area(front) > 0);
  assert.ok(area(back) < 0);
});

test('geometry decoders fail closed on truncated or invalid buffers', () => {
  assert.throws(() => decodeBscGeometry(new Uint8Array([1, 2])), /Truncated 15-byte BSC header/);
  assert.throws(() => decodeObjGeometry(new Uint8Array(20)), /Truncated 54-byte OBJ header/);

  // Damaged BSC with trailing truncation
  const azHeadPath = path.join(CLIENT, 'data/models/az_000_head.bsc');
  if (fs.existsSync(azHeadPath)) {
    const azHead = fs.readFileSync(azHeadPath);
    assert.throws(() => decodeBscGeometry(azHead.subarray(0, azHead.length - 10)), /Truncated/);
  }
});

test('map flags 2 bind the record +8 stage-1 texture like FUN_004b5d50 / FUN_004c10f0', () => {
  // 021-read-map.c: stage 0 ends in '0' ('2'), a flags == 2 record also loads '1' ('3').
  assert.equal(nativeMapStageOneTexturePath('data/maps/planet12_dun01/0000.oc0'), 'data/maps/planet12_dun01/0000.oc1');
  assert.equal(nativeMapStageOneTexturePath('data/maps/planet12_dun01/0000.oc2'), 'data/maps/planet12_dun01/0000.oc3');
  assert.equal(nativeMapStageOneTexturePath('data/maps/planet12_dun01/0000.obj'), null);
  assert.equal(nativeMapStageOneTexturePath(null), null);
  // Shipped stage-1 files sit beside their stage-0 counterparts.
  for (const name of ['0000.oc1', '0000.od1', '0000.oc3', '0000.od3']) {
    assert.ok(fs.existsSync(path.join(ROOT, 'assets/game-data/data/maps/planet12_dun01', name)), name);
  }
  const material = new THREE.MeshBasicMaterial();
  const stageOne = new THREE.Texture();
  applyNativeMapStageOne(material, stageOne);
  assert.equal(material.alphaMap, stageOne);
  assert.equal(stageOne.channel, 1, 'TEXCOORDINDEX 1 on stage 1 reads the second UV set');
  const shader = { fragmentShader: 'a\n#include <alphamap_fragment>\nb' };
  material.onBeforeCompile(shader);
  assert.equal(shader.fragmentShader, `a\n${NATIVE_MAP_STAGE1_ALPHA_FRAGMENT}\nb`);
  assert.match(NATIVE_MAP_STAGE1_ALPHA_FRAGMENT, /^diffuseColor\.a = texture2D\( alphaMap, vAlphaMapUv \)\.a;$/, 'SELECTARG1 TEXTURE replaces stage-0 alpha');
  assert.equal(applyNativeMapStageOne(material, null), material);
});

test('map vertex diffuse is the verbatim FVF 0x252 D3DCOLOR used by stage-0 MODULATE', () => {
  // REA1644: fread count*0x2c, then Lock / memcpy / Unlock; REA1628/1629: COLOROP MODULATE(TEXTURE, DIFFUSE).
  const rgba = nativeDiffuseRgba([0xff000000, 0x00ff0000, 0x8000ff00, 0x400000ff, 0xffffffff, 0]);
  assert.deepEqual(Array.from(rgba.slice(0, 4)), [0, 0, 0, 1]);
  assert.deepEqual(Array.from(rgba.slice(4, 8)), [1, 0, 0, 0]);
  assert.deepEqual(Array.from(rgba.slice(8, 12)), [0, 1, 0, Math.fround(128 / 255)]);
  assert.deepEqual(Array.from(rgba.slice(12, 16)), [0, 0, 1, Math.fround(64 / 255)]);
  assert.deepEqual(Array.from(rgba.slice(16, 20)), [1, 1, 1, 1]);
  assert.deepEqual(Array.from(rgba.slice(20, 24)), [0, 0, 0, 0]);
  assert.equal(nativeDiffuseRgba(null), null);
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/meshes/data--maps--planet01_dun01--0000.json'), 'utf8'));
  for (const mesh of map.meshes) {
    assert.equal(mesh.colors.length, mesh.positions.length / 3, 'one diffuse word per vertex');
    assert.equal(mesh.sourceRange.vertexStride, 44);
    assert.equal(mesh.sourceRange.vertexOffset - mesh.sourceRange.offset, 0x7a, 'vertices follow the 0x7a mesh header');
  }
});

test('sector actors use the native D3D fixed-function light from FUN_004b2370', () => {
  // REA1625/1681: D3DLIGHT9 Type3, Diffuse 1, Ambient 0.5, Direction (0,-1,1); material all 1, Power 0x42206666.
  assert.deepEqual(NATIVE_ACTOR_LIGHT.direction, [0, -1, 1]);
  assert.deepEqual(NATIVE_ACTOR_LIGHT.ambient, [0.5, 0.5, 0.5, 0.5]);
  assert.equal(Math.fround(NATIVE_ACTOR_MATERIAL.power), new Float32Array(new Uint32Array([0x42206666]).buffer)[0]);
  const s = Math.SQRT1_2;
  const native = nativeActorLightVector(false), port = nativeActorLightVector(true);
  assert.ok(Math.abs(native[1] - s) < 1e-12 && Math.abs(native[2] + s) < 1e-12, 'L = -normalize(direction)');
  assert.ok(Math.abs(port[2] - s) < 1e-12, 'browser world negates Z');
  // Ambient term Ma*La = 0.5; diffuse Cd*Ld*max(0,N.L); clamp; alpha from the vertex diffuse.
  assert.deepEqual(nativeActorVertexLighting([0, -1, 0], [1, 1, 1, 1]), [0.5, 0.5, 0.5, 1]);
  const lit = nativeActorVertexLighting(port, [1, 1, 1, 0.8]);
  assert.deepEqual(lit, [1, 1, 1, 0.8], 'facing the light saturates');
  const half = nativeActorVertexLighting([0, 1, 0], [0.4, 0.4, 0.4, 1]);
  assert.ok(Math.abs(half[0] - (0.5 + 0.4 * s)) < 1e-12);
  // NORMALIZENORMALS stays FALSE: a 1.1-scaled actor's inverse-transpose normal is shorter.
  const scaled = nativeActorVertexLighting([0, 1 / 1.1, 0], [0.5, 0.5, 0.5, 1]);
  assert.ok(Math.abs(scaled[0] - (0.5 + 0.5 * s / 1.1)) < 1e-12);
  const material = applyNativeActorLighting(new THREE.MeshBasicMaterial());
  assert.equal(material.vertexColors, true);
  const shader = { vertexShader: 'a\n#include <color_vertex>\nb', fragmentShader: '', uniforms: {} };
  material.onBeforeCompile(shader);
  assert.ok(shader.vertexShader.includes('mat3( transpose( inverse( modelMatrix ) ) ) * normal'));
  assert.match(shader.vertexShader, /vec3\( 0\.500000000, 0\.500000000, 0\.500000000 \)/);
  assert.doesNotMatch(shader.vertexShader, /normalize/, 'NORMALIZENORMALS is FALSE');
  // Every sector actor asset carries the FVF 0x252 diffuse words the lit path needs.
  for (const name of ['sector-hs', 'sector-az', 'sector-gr', 'sector-hs-transformed', 'sector-az-transformed', 'sector-gr-transformed',
    'sector-planet01_mon01', 'sector-planet01_mon02', 'sector-planet01_mon03', 'sector-planet01_mon04', 'sector-iobj_tong']) {
    const model = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/meshes', name + '.json'), 'utf8'));
    for (const mesh of model.meshes) assert.equal(mesh.colors.length, mesh.positions.length / 3, name);
  }
});

test('recovery protection tints the player with 470410 ADDSMOOTH TFACTOR 0xff202020', () => {
  assert.equal(NATIVE_PROTECTION_TINT, 0xff202020);
  assert.equal(nativePlayerStatusTint({recoveryProtected: false}), null);
  assert.deepEqual(nativePlayerStatusTint({recoveryProtected: true}), [0x20 / 255, 0x20 / 255, 0x20 / 255]);
  const material = applyNativeActorLighting(new THREE.MeshBasicMaterial());
  const shader = {vertexShader: '#include <color_vertex>', fragmentShader: '#include <map_fragment>\n#include <color_fragment>', uniforms: {}};
  material.onBeforeCompile(shader);
  assert.ok(shader.fragmentShader.includes('nativeTexel + nativeTint - nativeTexel * nativeTint'), 'D3DTOP_ADDSMOOTH');
  assert.ok(shader.fragmentShader.indexOf('vec3 nativeTexel') < shader.fragmentShader.indexOf('nativeTintOn > 0.5'));
  setNativeActorTint(material, nativePlayerStatusTint({recoveryProtected: true}));
  assert.equal(shader.uniforms.nativeTintOn.value, 1);
  setNativeActorTint(material, null);
  assert.equal(shader.uniforms.nativeTintOn.value, 0);
});

test('match part modes use the per-bot flash clock and yield to transform preparation',()=>{
  const part=mode=>{
    const material=applyNativeActorLighting(new THREE.MeshBasicMaterial());
    material.userData.partMaterialMode=mode;
    return {material};
  };
  const head=part(0),body=part(3),arm=part(2);
  const player={visible:true,children:[head,body,arm]};
  const update=createEquippedPartMaterialUpdater(new Map([['normal',{node:player}]]));
  const state=piece=>{
    const u=piece.material.userData;
    return [u.nativeStyle.value,u.nativeTintOn.value];
  };
  const tint=[0.2,0.2,0.2];
  update(0,{transformPending:false,tint});
  assert.deepEqual([head,body,arm].map(state),[[0,1],[3,0],[1,0]]);
  assert.deepEqual(body.material.userData.nativeStyleColor.value,[160/255,96/255,160/255]);
  assert.deepEqual(arm.material.userData.nativeStyleColor.value,[15/255,15/255,1]);
  update(1001,{transformPending:false,tint});
  assert.deepEqual([head,body,arm].map(state),[[0,1],[3,0],[0,1]]);
  update(2002,{transformPending:false,tint});
  update(2003,{transformPending:false,tint});
  assert.deepEqual(state(arm),[1,0]);
  update(2004,{transformPending:true,tint:null});
  assert.deepEqual([head,body,arm].map(state),[[0,0],[0,0],[0,0]]);
  player.visible=false;
  update(2005,{transformPending:false,tint:null});
  assert.deepEqual(state(body),[0,0]);
});

test('sectorMapCoplanarBias biases earlier coplanar opaque overlaps like Macro-Passage left-side 0000.oq0', () => {
  for (const file of ['data--maps--planet13_dun01--0000.json', 'data--maps--planet_elite05--0000.json']) {
    const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/meshes', file), 'utf8'));
    const biases = sectorMapCoplanarBias(map.meshes);
    // Mesh 32 and Mesh 33 are both opaque 0000.oq0 (black/yellow hazard stripes) coplanar at Y = -10.0 on the left of start.
    assert.ok((biases.get(32) ?? 0) > 0, `${file} biases earlier coplanar mesh 32 behind mesh 33`);
    assert.equal(biases.get(33) ?? 0, 0, `${file} keeps covering mesh 33 at zero depth offset`);
    // Mesh 13 (Y = -9.86) sits 0.14 units above Mesh 26 (Y = -10.00) and must not be treated as coplanar.
    assert.equal(biases.get(13) ?? 0, 0, `${file} does not bias non-coplanar road mesh 13`);
  }
});
