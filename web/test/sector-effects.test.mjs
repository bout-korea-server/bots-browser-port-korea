import {SETTINGS} from '../src/sector-simulation.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SectorEffectTimeline} from '../src/sector-effect-timeline.js';
import {decodeCombatMotion} from '../src/sector-combat.js';
import {PlayerAfterimageHistory} from '../src/sector-player-body.js';
const load=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
const assets=load('sector-effects'),az=load('sector-az'),ganda=load('sector-planet01_mon03');
const pose=(group=0,frame=0)=>({group,frameTime:frame/SETTINGS.updatesPerSecond,x:100,y:0,z:-200,facing:0});

test('normal and running jump landing effects wait for surface contact',()=>{
  for(const stem of ['hs','az','gr']){
    const model=load('sector-'+stem),timeline=new SectorEffectTimeline(assets);
    const entry={key:'player',stem,model,pose:{...pose(6,26),y:160},serial:1};
    timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
    assert.ok(!timeline.instances.some(i=>[4,9].includes(i.event.effectId)));
    timeline.playerLanding({...entry,pose:{...entry.pose,y:24}});
    const landing=timeline.instances.filter(i=>[4,9].includes(i.event.effectId));
    assert.equal(landing.length,1);
    assert.equal(landing[0].captured.y,24);
  }
});

test('afterimages keep only airborne Ion-Wave and Rush poses and age out in ten ticks',()=>{
  const history=new PlayerAfterimageHistory(),body={data:az};
  for(const group of [34,35,57,58,59,60,61,62,63,64,65,66,67]){
    history.step({...pose(group,0),x:group},body);
  }
  assert.deepEqual(history.entries.filter(Boolean).map(entry=>[entry.x,entry.frame]),[
    [59,az.motion.groups[59].first],[63,az.motion.groups[63].first],
  ]);
  for(let i=0;i<10;i++)history.step(pose(),body);
  assert.ok(history.entries.every(entry=>entry===null));
});

test('Surge regular punches use the authored blue arm trail and contact-only effects',()=>{
  const timeline=new SectorEffectTimeline(assets),model=decodeCombatMotion(az);
  const entry={key:'player',stem:'az',model,serial:1,pose:pose(7,4)};
  timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
  const trails=timeline.instances.filter(i=>i.effect.provenance.source.endsWith('/bluea.eff')||i.event.bone==='Bone16');
  assert.ok(trails.some(i=>i.bone?.length===16&&i.ribbonVertices?.length===30));
  assert.ok(timeline.instances.every(i=>!i.event.flags[1]));
  timeline.playerContact(entry);
  assert.ok(timeline.instances.some(i=>i.event.flags[1]&&i.event.frame===4&&i.event.bone==='Bone16'));
});

test('original effect detail None suppresses the guard shield',()=>{
  const timeline=new SectorEffectTimeline(assets);
  const entry={key:'player',stem:'az',model:az,pose:pose(28)};
  timeline.step(1/SETTINGS.updatesPerSecond,[entry],2);
  assert.equal(timeline.instances.length,0);
});

test('Surge source Bone06 flame starts once and loops only while its source group remains active',()=>{
  const timeline=new SectorEffectTimeline(assets),entry={key:'player',stem:'az',model:az,pose:pose(),serial:1};
  timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
  assert.equal(timeline.instances.length,1);assert.equal(timeline.instances[0].event.effectId,104);
  assert.equal(timeline.instances[0].event.bone,'Bone06');assert.equal(timeline.instances[0].event.linked,true);
  for(let f=1;f<80;f++){entry.pose=pose(0,f);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);}
  assert.equal(timeline.instances.length,1);assert.equal(timeline.history.length,1);
  entry.pose=pose(22);entry.serial=2;
  for(let f=0;f<20;f++)timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
  assert.equal(timeline.instances.length,0);
});

test('all original starter evades emit the three source effects once at frame zero',()=>{
  for(const stem of ['hs','az','gr']){
    const model=load('sector-'+stem),timeline=new SectorEffectTimeline(assets),entry={key:'player',stem,model,pose:pose(36),serial:1};
    timeline.step(1/SETTINGS.updatesPerSecond,[entry]);assert.deepEqual(timeline.history.map(e=>e.effectId),[74,77,29]);
    assert.deepEqual(timeline.instances.map(e=>e.event.linked),[true,false,false]);
    for(let frame=1;frame<20;frame++){entry.pose=pose(36,frame);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);}
    assert.equal(timeline.history.length,3);entry.pose=pose(0);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
    const before=timeline.history.length;entry.pose=pose(36);entry.serial=2;timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
    assert.deepEqual(timeline.history.slice(before).map(e=>e.effectId),[74,77,29]);timeline.reset();assert.equal(timeline.instances.length,0);
  }
});

test('enemy death emits original flame, shockwave and smoke at authored frames and preserves the impact position',()=>{
  const timeline=new SectorEffectTimeline(assets),entry={key:'enemy-0',stem:'planet01_mon03',model:ganda,pose:pose(22),serial:1};
  for(let f=0;f<26;f++){entry.pose=pose(22,f);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);}
  assert.equal(timeline.history.length,0);
  entry.pose=pose(22,26);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
  assert.deepEqual(timeline.history.map(e=>e.effectId),[172,178,179]);
  assert.ok(timeline.instances.every(e=>e.captured.x===100&&e.captured.z===-200));
  entry.pose={...pose(22,27),x:999};timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
  assert.equal(timeline.history.length,3);assert.ok(timeline.instances.every(e=>e.captured.x===100));
  entry.pose=pose(22,0);entry.serial=2;entry.active=false;
  for(let f=0;f<28;f++){entry.pose=pose(22,f);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);}
  assert.equal(timeline.history.length,3,'terminal body removal cannot replay its death events');
  for(let f=0;f<50;f++)timeline.step(1/SETTINGS.updatesPerSecond,[]);
  assert.equal(timeline.instances.length,0,'unlinked death effects finish after actor removal');
});

test('effect event clocks are independent per actor and retry removes old instances',()=>{
  const timeline=new SectorEffectTimeline(assets),entry={stem:'az',model:az,pose:pose(),serial:1};
  timeline.step(1/SETTINGS.updatesPerSecond,[{...entry,key:'player'},{...entry,key:'enemy-0'}]);assert.equal(timeline.instances.length,2);
  timeline.reset();assert.equal(timeline.instances.length,0);assert.equal(timeline.history.length,0);
  timeline.step(1/SETTINGS.updatesPerSecond,[{...entry,key:'player'}]);assert.equal(timeline.instances.length,1);assert.equal(timeline.instances[0].id,1);
});

test('Patch and Ram hold has no effect and a guard impact emits only its authored frame',()=>{
  for(const [stem,id]of [['hs',102],['gr',101]]){
    for(const key of ['player','remote-1']){
      const timeline=new SectorEffectTimeline(assets),entry={key,stem,model:load('sector-'+stem),pose:pose(28,0),serial:1};
      timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
      entry.pose=pose(28,7);timeline.guardImpact(entry);
      timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
      entry.pose=pose(28,15);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
      assert.deepEqual(timeline.history,[]);
      timeline.guardImpact(entry);
      assert.deepEqual(timeline.history.map(e=>[e.frame,e.effectId]),[[15,id]]);
      timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
      assert.equal(timeline.history.length,1);
    }
  }
});

test('Surge shield contact-tagged records do not appear on guard hold or a guard impact pulse',()=>{
  const timeline=new SectorEffectTimeline(assets),entry={key:'player',stem:'az',model:az,pose:pose(28),serial:1};
  for(let frame=0;frame<=30;frame++){
    entry.pose=pose(28,frame);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
    if(frame===15)timeline.guardImpact(entry);
  }
  assert.deepEqual(timeline.history,[]);
  for(const group of [27,29,31]){
    entry.pose=pose(group);timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
  }
  assert.deepEqual(timeline.history.map(e=>[e.group,e.effectId]),[[27,104],[29,104],[31,4],[31,74]]);
});


test('monster running attack14 emits authored BON dust/ribbons during step and contact-only slashes on actorContact',()=>{
  const timeline=new SectorEffectTimeline(assets),entry={key:'enemy-0',stem:'planet01_mon03',model:ganda,pose:pose(14,0),serial:1};
  for(let f=0;f<30;f++){
    entry.pose=pose(14,f);
    timeline.step(1/SETTINGS.updatesPerSecond,[entry]);
    if(f===16||f===17)timeline.actorContact(entry);
  }
  assert.deepEqual(timeline.history.map(e=>[e.frame,e.effectId]),[[0,9],[14,9],[16,0],[17,0],[20,9],[23,9]]);
  const cruncher=load('sector-planet01_mon02'),cEntry={key:'enemy-1',stem:'planet01_mon02',model:cruncher,pose:pose(14,0),serial:1};
  timeline.reset();
  for(let f=0;f<cruncher.motion.groups[14].length;f++){
    cEntry.pose=pose(14,f);
    timeline.step(1/SETTINGS.updatesPerSecond,[cEntry]);
    if(f===2)timeline.actorContact(cEntry);
  }
  assert.ok(timeline.history.length===6&&timeline.history.every(e=>e.frame<cruncher.motion.groups[14].length));
  assert.ok(timeline.instances.filter(i=>i.event.flags[0]).every(i=>i.ribbonVertices?.length===30));
});

test('Rush, Ion-Wave, Upper-cut, Guard-Crush, Stun-Attack and DigiDragon transformations retain their authored BON effects',()=>{
  const rushTimeline=new SectorEffectTimeline(assets);
  for(const stem of ['hs','az','gr']){
    const model=decodeCombatMotion(load('sector-'+stem));
    for(const group of [34,35,57,58,60,61,62,64,65,66,67]){
      rushTimeline.reset();
      const entry={key:'player',stem,model,pose:pose(group,0),serial:1};
      const len=model.motion.groups[group]?.length??0;
      assert.ok(len>0,`${stem} missing motion group ${group}`);
      for(let f=0;f<len;f++){entry.pose=pose(group,f);rushTimeline.step(1/SETTINGS.updatesPerSecond,[entry]);rushTimeline.playerContact(entry);}
      assert.ok(rushTimeline.history.length>0,`${stem} skill group ${group} emitted no BON effects`);
    }
  }
  const dragon=decodeCombatMotion(load('transformed--tpk_050'));
  assert.ok(assets.actors.tpk_050?.events?.length>0);
  for(const group of [11,12,13]){
    rushTimeline.reset();
    const entry={key:'player',stem:'tpk_050',model:dragon,pose:pose(group,0),serial:1};
    rushTimeline.step(1/SETTINGS.updatesPerSecond,[entry]);
    assert.ok(rushTimeline.instances.some(i=>i.event.bone==='bone fire'&&[120,121].includes(i.event.effectId)),`DigiDragon group ${group} should emit bone fire effects`);
  }
});

test('3D effect and projectile effect meshes render after transparent map terrain and fluids',async()=>{
  const [{createSectorEffects},{createEnemyProjectileView},THREE]=await Promise.all([
    import('../src/sector-effects.js'),
    import('../src/sector-projectiles.js'),
    import('three'),
  ]);
  const origLoad=THREE.TextureLoader.prototype.loadAsync;
  THREE.TextureLoader.prototype.loadAsync=async()=>new THREE.Texture();
  try{
    const world=new THREE.Group(),camera=new THREE.PerspectiveCamera(),geometries=new Set(),materials=new Set(),textures=new Set();
    const effId=Object.keys(assets.effects)[0];
    const miniAssets={actors:assets.actors,effects:{[effId]:assets.effects[effId]}};
    const fx=await createSectorEffects({assets:miniAssets,world,camera,geometries,materials,textures,isDisposed:()=>false});
    fx.timeline.instances.push({
      id:1,key:'player',effect:assets.effects[effId],frame:0,frameFloat:0,
      event:{effectId:Number(effId),group:0,flags:[0,0,0,0,0,0,0],scale:1,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]},
      captured:{x:0,y:0,z:0,facing:0},
    });
    fx.timeline.instances.push({
      id:2,key:'player',effect:assets.effects[effId],frame:0,frameFloat:0,
      ribbonVertices:new Float32Array(30),
      event:{effectId:Number(effId),group:0,flags:[1,0,0,0,0,0,0],scale:1,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]},
      captured:{x:0,y:0,z:0,facing:0},
    });
    fx.draw();
    const effectMeshes=[];
    world.traverse(obj=>{if(obj.isMesh)effectMeshes.push(obj);});
    assert.ok(effectMeshes.length>=2);
    assert.ok(effectMeshes.every(m=>m.renderOrder===20),'3D effects must draw after transparent ground tiles (-1000) and fluids (-500)');
    fx.dispose();

    const pWorld=new THREE.Group();
    const pFx=await createEnemyProjectileView({assets:miniAssets,world:pWorld,camera,geometries,materials,textures,isDisposed:()=>false});
    pFx.sync([{id:9,effectId:Number(effId),position:[0,20,0],direction:[0,1],frame:0,state:'flight'}]);
    const projMeshes=[];
    pWorld.traverse(obj=>{if(obj.isMesh)projMeshes.push(obj);});
    assert.ok(projMeshes.length>=1);
    assert.ok(projMeshes.every(m=>m.renderOrder===20),'projectile effects must draw after transparent ground tiles (-1000) and fluids (-500)');
    pFx.dispose();
  }finally{
    THREE.TextureLoader.prototype.loadAsync=origLoad;
  }
});
