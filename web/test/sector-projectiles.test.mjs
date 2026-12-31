import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import * as THREE from 'three';
import {createEnemyProjectileView,projectileWorldYaw,projectileEffectFrame,bulletGroupFrame,bulletEventBoneMatrix,ProjectileEffectTimeline} from '../src/sector-projectiles.js';

const bytes=path=>fs.readFileSync(new URL('../../'+path,import.meta.url));
const assets=JSON.parse(bytes('assets/meshes/sector-bullet-effects.json'));

test('bullet effects retain the original EFF rows, 4-state OBJ metadata and sanitized ShotA.eff',()=>{
  const rawEffTable=new URL('../../Bots/data/effects/effect.txt',import.meta.url);
  if(fs.existsSync(rawEffTable)){
    assert.equal(createHash('sha256').update(bytes('Bots/data/effects/effect.txt')).digest('hex'),assets.sourceEffectTable.sha256);
  }
  assert.equal(Object.keys(assets.effects).length,55);
  assert.equal(Object.keys(assets.mappings).length,55);
  assert.deepEqual(assets.unreadableEffects,[]);
  assert.equal(assets.mappings['51'],'ShotA.eff');
  assert.ok(assets.effects['51'].settings.every(row=>row.slice(0,5).every(Number.isFinite)));
  for(const id of ['202','203']){
    const effect=assets.effects[id];
    assert.equal(effect.frameCount,11);
    assert.ok(effect.meshes.length>=1);
    assert.ok(effect.images.length>=1);
    assert.equal(effect.additive,true);
    assert.ok(effect.provenance.source.endsWith(id==='202'?'bullet01.eff':'bullet02.eff'));
    assert.equal(assets.mappings[id],id==='202'?'bullet01.eff':'bullet02.eff');
  }
  assert.equal(Object.keys(assets.bullets).length,17);
  assert.deepEqual(assets.bullets['00'].groups,[91,3,3,3,1]);
  assert.ok(assets.bullets['00'].events.some(ev=>ev.group===0&&ev.effectId===52));
  assert.ok(assets.bullets['00'].events.some(ev=>ev.group===1&&ev.effectId===47));
  assert.ok(assets.bullets['00'].events.some(ev=>ev.group===2&&ev.effectId===32));
  assert.ok(assets.bullets['00'].events.some(ev=>ev.group===3&&ev.effectId===47));
});

test('ProjectileEffectTimeline drives 4-state OBJ effect bursts and cleans up on exit',()=>{
  const timeline=new ProjectileEffectTimeline(assets);
  const projectile={id:1,model:'fgun_bullet_00',position:[10,5,20],direction:[0,1],frame:0,state:'flight',nativeState:0,impactAge:0};
  timeline.step(1/30,[projectile]);
  assert.deepEqual(timeline.instances.map(i=>i.event.effectId),[52,54,51,32]);
  projectile.state='impact';projectile.nativeState=1;projectile.impactAge=0;
  timeline.step(1/30,[projectile]);
  assert.ok(timeline.instances.some(i=>i.group===1&&i.event.effectId===47));
  for(let i=0;i<60;i++)timeline.step(1/30,[projectile]);
  assert.equal(timeline.instances.length,0);
});

test('bullet OBJ records play on entry into each state without repeating a held frame',()=>{
  const timeline=new ProjectileEffectTimeline(assets);
  const projectile={id:1,model:'fgun_bullet_00',position:[10,5,20],direction:[0,1],frame:1,nativeState:0};
  const sounds=[];
  const step=()=>timeline.step(1/30,[projectile],(id,source)=>sounds.push([id,[...source.position]]));
  step();step();
  assert.deepEqual(sounds.map(([id])=>id),[70,38]);
  for(const state of [1,2,3]){
    Object.assign(projectile,{nativeState:state,state:'impact',impactAge:0,position:[state,5,20]});
    step();step();
  }
  assert.deepEqual(sounds.slice(2),[[28,[1,5,20]],[9,[2,5,20]],[14,[3,5,20]]]);
});

test('level 60 Kakworm keeps its effect-only blue laser on the authored muzzle frame and aligns Bone02 TailA along flight heading',async()=>{
  const timeline=new ProjectileEffectTimeline(assets);
  const rawObj=new URL('../../Bots/data/models/fgun_bullet_03.obj',import.meta.url);
  if(fs.existsSync(rawObj)){
    const obj=bytes('Bots/data/models/fgun_bullet_03.obj');
    assert.equal(obj.readUInt16LE(0),0);
  }
  assert.ok(assets.bullets['03'].tracks?.Bone02,'fgun_bullet_03 exports Bone02 track for TailA beam alignment');
  const laser={id:149,model:'fgun_bullet_03',origin:[100,20,30],position:[220,20,30],direction:[1,0],
    speed:60,frame:2,nativeState:0};
  timeline.step(1/30,[laser]);
  assert.deepEqual(timeline.instances.map(i=>i.event.effectId),[69,70,50,68]);
  assert.ok(timeline.instances.every(i=>i.captured.position.join(',')==='100,20,30'));
  assert.deepEqual(timeline.instances.filter(i=>i.event.linked).map(i=>i.event.effectId),[69]);
  assert.equal(bulletGroupFrame(assets.bullets['03'],1,0),91);
  const tailEvent=assets.bullets['03'].events.find(ev=>ev.effectId===69);
  const bone02=bulletEventBoneMatrix(assets.bullets['03'],tailEvent,0,0);
  assert.ok(bone02);
  // In the view, anchor * boneMatrix * eventMatrix must cancel ev8's 90-deg local rotation on fgun_bullet_03 frame 0.
  const world=new THREE.Group();world.scale.z=-1;
  const effects=Object.fromEntries(Object.entries(assets.effects).map(([id,effect])=>[id,{...effect,images:[]}]));
  const geometries=new Set(),materials=new Set();
  const view=await createEnemyProjectileView({world,assets:{...assets,effects},bulletMeshes:{},
    isDisposed:()=>false,geometries,materials,textures:new Set(),loadTexture:async()=>new THREE.Texture()});
  const live={id:150,model:'fgun_bullet_03',origin:[0,20,0],position:[0,20,60],direction:[0,1],speed:60,frame:0,nativeState:0};
  view.step(1/30,[live]);
  view.sync([live]);
  const tailNode=world.children[0];
  assert.ok(Math.hypot(tailNode.position.x-0,tailNode.position.y-20,tailNode.position.z-60)<1e-3,
    `Bone02*ev8 must place TailA at projectile center (got ${tailNode.position.toArray().join(',')})`);
  const forwardZ=new THREE.Vector3(0,0,1).applyQuaternion(tailNode.quaternion);
  assert.ok(Math.abs(forwardZ.x)<1e-3&&Math.abs(Math.abs(forwardZ.z)-1)<1e-3,
    `TailA local Z axis must stay aligned along flight direction (got ${forwardZ.toArray().join(',')})`);
  view.dispose();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
});

test('field gun meshes and mercenary effects share the reflected world with their actors',async()=>{
  const world=new THREE.Group();world.scale.z=-1;
  const model=JSON.parse(bytes('assets/meshes/data--models--fgun_bullet_00.json'));
  const effects=Object.fromEntries(Object.entries(assets.effects).map(([id,effect])=>[id,{...effect,images:[]}]));
  const paths=new Set(),geometries=new Set(),materials=new Set();
  const view=await createEnemyProjectileView({world,assets:{...assets,effects},bulletMeshes:{fgun_bullet_00:model},
    isDisposed:()=>false,geometries,materials,textures:new Set(),
    loadTexture:async path=>{paths.add(path);return new THREE.Texture();}});
  const gun={id:'field-gun-0',model:'fgun_bullet_00',position:[12,34,56],direction:[0,1],state:'flight',frame:0};
  const merc={id:1,model:'fgun_bullet_01',position:[90,34,-56],direction:[0,-1],state:'flight',frame:0};
  view.step(1/30,[gun,merc]);view.sync([gun,merc]);
  const position=node=>node.getWorldPosition(new THREE.Vector3()).toArray();
  assert.deepEqual(position(world.children.at(-1)),[12,34,-56]);
  assert.ok(world.children.slice(0,-1).some(node=>position(node)[2]>0));
  assert.deepEqual(paths,new Set(model.meshes.map(mesh=>mesh.texture).filter(Boolean)));
  view.dispose();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
});

test('projectile yaw follows the native -sin/-cos facing convention',()=>{
  assert.equal(projectileWorldYaw([1,0]),-Math.PI/2);
  assert.ok(Math.abs(projectileWorldYaw([0,-1]))<1e-9);
  assert.ok(Math.abs(Math.abs(projectileWorldYaw([0,1]))-Math.PI)<1e-9);
});

test('the effect frame wraps over the authored frame count',()=>{
  assert.equal(projectileEffectFrame({frame:0},11),0);
  assert.equal(projectileEffectFrame({frame:10},11),10);
  assert.equal(projectileEffectFrame({frame:11},11),0);
  assert.equal(projectileEffectFrame({frame:25},11),3);
  assert.equal(projectileEffectFrame({frame:10,state:'impact',impactAge:2},11),1);
  assert.equal(projectileEffectFrame({frame:5},0),0);
});

test('the two mesh-backed bullet rows are retained for future per-type geometry',()=>{
  assert.equal(JSON.parse(bytes('assets/meshes/data--models--fgun_bullet_00.json')).meshes.length,3);
  assert.equal(JSON.parse(bytes('assets/meshes/data--models--fgun_bullet_04.json')).meshes.length,3);
});

test('ServerMatchRoom serializes Wazzu/Kakworm bulletType 5 heading, net-protocol detects impact stateCode, and TailA binds blue texture on frame 0',async()=>{
  const {ServerMatchRoom}=await import('../server/match-room.mjs');
  const {encodeWorldSnapshot,decodeWorldSnapshot}=await import('../src/net-protocol.js');
  const room=new ServerMatchRoom({
    roomNumber:211,run:611,rule:2,mapWireId:0,matchSeed:99,
    slots:[{slot:0,type:1},{slot:1,type:1}],
  });
  await room.init();
  const shooter=room.combat.enemies.find(e=>e.active&&e.id<128);
  const shot=room.combat.spawnEnemyProjectile(shooter,{
    gun:1,bulletType:5,origin:[100,40,200],headingDegrees:270,damage:40,
  });
  shot.position=[100,40,140];
  const fullSnap=room.buildPersonalSnapshot(room.players.get(0));
  assert.equal(fullSnap.projectiles.length,1);
  assert.equal(fullSnap.projectiles[0].bulletType,5);
  assert.equal(fullSnap.projectiles[0].angleDeg,270,'snapshot preserves headingDegrees instead of 0');

  // Encode full + delta snapshot when projectile hits impact state while stationary.
  const fullDecoded=decodeWorldSnapshot(encodeWorldSnapshot(fullSnap,null));
  assert.equal(fullDecoded.projectiles[0].angleDeg,270);
  shot.state='impact';
  shot.nativeState=1;
  const impactSnap=room.buildPersonalSnapshot(room.players.get(0));
  const deltaDecoded=decodeWorldSnapshot(encodeWorldSnapshot(impactSnap,fullSnap),fullDecoded);
  assert.equal(deltaDecoded.projectiles.length,1);
  assert.equal(deltaDecoded.projectiles[0].stateCode,1,'delta snapshot detects stateCode transition without position change');

  // Client applyAuthoritativeSnapshot restores direction and advances flight frame & impactAge.
  const clientCombat=room.combat;
  clientCombat.authorityMode='client';
  clientCombat.enemyProjectiles=[];
  clientCombat.applyAuthoritativeSnapshot(fullDecoded);
  assert.equal(clientCombat.enemyProjectiles.length,1);
  const synced=clientCombat.enemyProjectiles[0];
  assert.equal(synced.model,'fgun_bullet_03');
  assert.ok(Math.abs(synced.direction[0])<1e-3&&Math.abs(synced.direction[1]-1)<1e-3,
    `client snapshot restores native [0,+1] flight direction for 270 deg (got ${synced.direction.join(',')})`);
  // Move projectile forward from origin z=200 along +Z -> frame advances.
  const movedSnap={...fullDecoded,tick:fullDecoded.tick+1,projectiles:[{...fullDecoded.projectiles[0],z:320}]};
  clientCombat.applyAuthoritativeSnapshot(movedSnap);
  assert.ok(clientCombat.enemyProjectiles[0].frame>=1,'flight frame advances across authoritative snapshots');
  // Transition to impact -> impactAge increments across impact snapshots.
  clientCombat.applyAuthoritativeSnapshot({...deltaDecoded,tick:fullDecoded.tick+2});
  clientCombat.applyAuthoritativeSnapshot({...deltaDecoded,tick:fullDecoded.tick+3});
  assert.equal(clientCombat.enemyProjectiles[0].nativeState,1);
  assert.ok(clientCombat.enemyProjectiles[0].impactAge>=1,'impactAge advances across authoritative impact snapshots');

  // Visual binding: TailA.eff (69) binds template.maps[0] immediately on createNode and decodes with flipY=false.
  const world=new THREE.Group();world.scale.z=-1;
  const loadedMaps=[];
  const geometries=new Set(),materials=new Set(),textures=new Set();
  const origLoadAsync=THREE.TextureLoader.prototype.loadAsync;
  let decodeCalls=0;
  THREE.TextureLoader.prototype.loadAsync=async url=>{
    const tex=new THREE.Texture();
    tex.name=url;
    tex.image={decode:async()=>{decodeCalls++;}};
    loadedMaps.push(tex);
    return tex;
  };
  let view=null;
  try{
    view=await createEnemyProjectileView({
      world,assets,bulletMeshes:{},
      isDisposed:()=>false,geometries,materials,textures,
      loadTexture:async()=>new THREE.Texture(),
    });
    const live={
      id:shot.id,model:'fgun_bullet_03',origin:[100,40,200],position:[100,40,260],
      direction:[0,1],speed:60,frame:1,nativeState:0,
    };
    view.step(1/30,[live]);
    view.sync([live]);
    assert.ok(loadedMaps.length>0,'TailA/fgun_bullet_03 effect textures loaded');
    assert.ok(decodeCalls>=loadedMaps.length,'effect textures await image.decode() before upload');
    assert.ok(loadedMaps.every(t=>t.flipY===false),'effect textures preserve flipY=false');
    const meshNodes=[];
    world.traverse(obj=>{if(obj.isMesh)meshNodes.push(obj);});
    assert.ok(meshNodes.length>0,'TailA creates renderable effect meshes');
    assert.ok(meshNodes.every(m=>m.material.map!==null),'newly created effect meshes bind template map immediately (no white untextured frame)');
  }finally{
    THREE.TextureLoader.prototype.loadAsync=origLoadAsync;
    view?.dispose();geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
    room.stop();
  }
});
