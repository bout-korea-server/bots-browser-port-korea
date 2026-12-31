import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from 'three';
import {SectorInputTimeline,SectorSimulation,SETTINGS} from '../src/sector-simulation.js';
import {SectorCombat,decodeCombatMotion} from '../src/sector-combat.js';
import {nativeLocalTransformAbilities,sectorTransformCharacter} from '../src/sector-transformation.js';
import {decodeCharacter} from '../server/client-session.mjs';
import {SectorEffectTimeline} from '../src/sector-effect-timeline.js';
import {updatePlayerBodyView} from '../src/sector-player-body.js';
import {actorShadow} from '../src/sector-effects.js';
import {playerPlateAnchor} from '../src/sector-feedback.js';
const load=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
const rules=load('player-transformation'),sector=load('sector-0'),effects=load('sector-effects'),labels=load('combat-labels');
const normals=new Map(['hs','az','gr'].map(stem=>[stem,decodeCombatMotion(load('sector-'+stem))]));
const transformed=new Map(['hs','az','gr'].map(stem=>[stem,decodeCombatMotion(load('sector-'+stem+'-transformed'))]));
const models=new Map(['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04','..\\iobjs\\iobj_tong'].map(name=>[name,decodeCombatMotion(load('sector-'+(name.startsWith('..')?'iobj_tong':name)))]));
const dt=1/SETTINGS.updatesPerSecond;
function fixture({stem='hs',skill=0,character={},equipment=null,floor=0}={}){
  const items=equipment??Array(19).fill(0);items[11]=skill;
  const stats=sectorTransformCharacter({type:['hs','az','gr'].indexOf(stem)+1,name:'NativeTest',hp:1000,attackMin:20,attackMax:30,
    transformedAttackMin:50,transformedAttackMax:80,guardReduction:800,criticalChance:0,evade:0,speed:1000,transformGaugeCapacity:1000,
    preparationSpeed:0,alternateChance:0,transDefense:0,transBotAttack:1000,activeSkill:0,...character},{equipment:items},rules);
  const world={ground:()=>floor,blocked:()=>false};
  const player=new SectorSimulation(world,{spawn:[0,floor,0],motion:normals.get(stem).motion});
  const combat=new SectorCombat(sector,world,player,stats,normals.get(stem),models,{random:()=>.5,progression:false,
    transformGaugeContract:labels.mainHud.transformGauge,transformedModel:transformed.get(stem),transformationRules:rules,transformPreview:true});
  const enemy=combat.enemies.find(e=>e.id===4);combat.enemies=[];
  const timeline=new SectorEffectTimeline(effects);
  const tick=(input={},count=1)=>{for(let i=0;i<count;i++){
    combat.stepPlayer(input,dt);combat.step(dt);
    timeline.step(dt,[{key:'player',stem:stem+(combat.transformed?'-transformed':''),model:combat.playerModel,pose:combat.playerPose,serial:player.actionId,active:!combat.defeatReady}]);
  }};
  return {combat,player,enemy,stats,timeline,tick};
}
function startEntry(f){
  f.combat.transformGauge=f.combat.maxTransformGauge;f.tick({transform:true,transformPressed:true});
  for(let i=0;i<220&&f.player.group!==23;i++)f.tick();
  assert.equal(f.player.group,23);assert.equal(f.combat.transformed,false);
}
function finishEntry(f){
  startEntry(f);f.tick({},normals.get(['hs','az','gr'][f.stats.type-1]).motion.groups[23].length);
  assert.equal(f.combat.transformed,true);assert.equal(f.player.group,24);
  f.tick({},f.combat.playerModel.motion.groups[24].length);assert.equal(f.player.group,0);
}

test('character-sheet transformation stats retain their native byte offsets and signed values',()=>{
  const bytes=Buffer.alloc(1374);bytes.writeUInt16LE(1);bytes.write('NativeStats',2);
  for(const [offset,value]of [[27,-12],[29,23],[31,-34],[33,45],[43,-111],[45,-222],[51,333]])bytes.writeInt16LE(value,offset);
  const character=decodeCharacter(bytes);
  assert.deepEqual([character.attackMin,character.attackMax,character.transformedAttackMin,character.transformedAttackMax,character.alternateChance,character.speed,character.preparationSpeed],[-12,23,-34,45,-111,-222,333]);
});

test('the own-slot character-sheet stats win over conflicting room stats, including genuine zeros',()=>{
  const {stats}=fixture();
  const own={...stats,guardReduction:800,criticalChance:0,evade:0,transformGaugeCapacity:0,transDefense:250,transBotAttack:1200,activeSkill:0};
  const room={equipment:Array(19).fill(0),guardReduction:0,criticalChance:1000,evade:1000,transformGaugeCapacity:3000,transDefense:999,transBotAttack:999,activeSkill:0x3d5735};
  const result=sectorTransformCharacter(own,room,rules);
  for(const key of ['guardReduction','criticalChance','evade','transformGaugeCapacity','transDefense','transBotAttack','activeSkill'])assert.equal(result[key],own[key],key);
  for(const key of ['guardReduction','criticalChance','evade','transformGaugeCapacity','transDefense','transBotAttack','activeSkill']){
    assert.throws(()=>sectorTransformCharacter({...own,[key]:undefined},room,rules),/stat/,'Missing sheet values must not fall back to room values');
  }
});

test('the local passive-skill slot yields basic/enhanced charge and efficiency exactly from native IDs',()=>{
  for(const [skill,charge,efficient]of [[0,0,0],[0x3d3013,1,0],[0x3d3039,2,0],[0x3d303c,2,0],[0x3d3017,0,1],[0x3d3018,0,0]]){
    const equipment=Array(19).fill(0);equipment[11]=skill;
    assert.deepEqual(nativeLocalTransformAbilities(rules,equipment),{transformChargeAbility:charge,transformEfficiencyAbility:efficient});
    equipment[12]=equipment[11];equipment[11]=0;assert.equal(nativeLocalTransformAbilities(rules,equipment).transformChargeAbility,0,'Adjacent active-skill slot is not passive skill');
  }
  for(const items of [undefined,Array(3).fill(0),new Array(19),Array(19).fill(-1)])assert.throws(()=>nativeLocalTransformAbilities(rules,items),/equipment/);
});

test('unsupported transformation resources are gated rather than displayed as the default body',()=>{
  for(const {equipment,character}of [{equipment:Array.from({length:19},(_,i)=>i===1?1000010:0)},
    {equipment:Array.from({length:19},(_,i)=>i===14?12345:0)},
    {equipment:Array.from({length:19},(_,i)=>i===17?12345:0)}, {character:{alternateChance:1}}]){
    const f=fixture({equipment,character});assert.equal(f.combat.transformPreview.enabled,false);
    f.combat.transformGauge=1000;f.tick({transform:true,transformPressed:true},30);
    assert.equal(f.combat.transformed,false);assert.equal(f.player.group,0);assert.ok(f.combat.transformPreview.reason);
  }
});

test('Z input keeps its press edge separate from hold, including a tap between native updates',()=>{
  const input=new SectorInputTimeline();input.record('KeyZ',true,1);input.record('KeyZ',false,2);
  const tap=input.sample(33);assert.equal(tap.transformPressed,true);assert.equal(tap.transform,false);
  assert.equal(input.sample(66).transformPressed,false);
  input.record('KeyZ',true,70);assert.equal(input.sample(99).transform,true);assert.equal(input.sample(132).transformPressed,false);
  input.clear();assert.equal(input.sample(200).transform,false);
});

test('a press below full charge does not become an automatic activation when an unequipped held key reaches full',()=>{
  const f=fixture();f.combat.transformGauge=999;
  f.tick({transform:true,transformPressed:true});assert.equal(f.player.group,0);
  f.tick({transform:true,transformPressed:false},4);assert.equal(f.combat.transformGauge,1000);assert.equal(f.player.group,0);
  f.tick({transform:false});f.tick({transform:true,transformPressed:true});assert.equal(f.player.group,32);
});

for(const stem of ['hs','az','gr'])test(`${stem.toUpperCase()} Z preview preserves preparation, timed receive and old/new switch clips`,()=>{
  const f=fixture({stem}),{combat,player,tick}=f;combat.transformGauge=1000;let draws=0;combat.random=()=>{draws++;return .5;};
  tick({transform:true,transformPressed:true,right:true,jumpPressed:true,attackPressed:true});
  assert.equal(player.group,32);assert.equal(combat.transformed,false);
  tick({transform:true,transformPressed:false,right:true,jumpPressed:true,attackPressed:true},normals.get(stem).motion.groups[32].length-1);
  assert.equal(player.group,0);assert.equal(combat.transformPreview.flags.inhibited,true);assert.equal(player.x,0);
  const since=combat.transformPreview.flags.pendingSince;assert.equal(since,Math.round(combat.time*1000));
  while(Math.round((combat.time+dt)*1000)<since+5000){tick();assert.notEqual(player.group,23);}
  tick();assert.equal(player.group,23);assert.equal(combat.transformed,false);assert.equal(draws,1);
  assert.equal(combat.recoveryProtected,true);assert.equal(player.frameTime,0);
  tick({right:true,jumpPressed:true,attackPressed:true},17);assert.equal(player.group,23);assert.equal(combat.transformed,false);assert.equal(player.x,0);
  tick();assert.equal(combat.transformed,true);assert.equal(player.group,24);assert.equal(player.frameTime,0);
  assert.equal(combat.playerModel,transformed.get(stem));assert.equal(player.motion,transformed.get(stem).motion);
  tick({},17);assert.equal(player.group,24);tick();assert.equal(player.group,0);
  assert.deepEqual(combat.events.filter(e=>e.type==='transform-request').map(e=>e.reason),[1,2,3]);
  assert.equal(player.queuedAttack,null);assert.ok(!player.motionHistory.some(g=>[4,7].includes(g)));
});

test('preparation timer remains pending during an attack and can complete after ordinary movement resumes',()=>{
  const f=fixture();f.combat.transformGauge=1000;f.tick({transform:true,transformPressed:true});f.tick({},13);
  assert.equal(f.combat.transformPreview.flags.inhibited,true);
  f.tick({right:true});assert.equal(f.player.group,1);assert.ok(f.player.x>0);
  f.combat.time=f.combat.transformPreview.flags.pendingSince/1000+5;
  f.tick({attack:true,attackPressed:true});assert.equal(f.player.group,7);assert.equal(f.combat.transformed,false);
  f.tick({},f.player.clipLength(7));assert.equal(f.player.group,23);
});

test('a heavy accepted hit cancels pending preparation through reason0',()=>{
  const f=fixture();f.combat.transformGauge=1000;f.tick({transform:true,transformPressed:true});f.tick({},13);
  f.enemy.group=10;f.combat.hurtPlayer(f.enemy,5);assert.equal(f.combat.playerReaction.group,17);
  f.tick();assert.equal(f.combat.transformPreview.flags.inhibited,false);
  assert.equal(f.combat.events.findLast(e=>e.type==='transform-request').reason,0);
  f.tick({},200);assert.equal(f.combat.transformed,false);assert.ok(!f.combat.events.some(e=>e.type==='player-form-changed'));
});

test('a ready pending transform replaces a light flinch and applies its receive-time protection',()=>{
  const f=fixture();f.combat.transformGauge=1000;f.combat.transformPreview.receive(2,0);f.combat.time=5;
  f.combat.setPlayerReaction(15,f.enemy);f.tick();
  assert.equal(f.combat.playerReaction,null);assert.equal(f.player.group,23);assert.equal(f.combat.recoveryProtected,true);
});

test('charge ability tiers use their traced rates and release goes through70 without buffered combat input',()=>{
  for(const [skill,rate]of [[0x3d3013,1.75],[0x3d3039,3.5],[0x3d303c,3.5]]){
    const f=fixture({skill});f.tick({transform:true,transformPressed:true});assert.equal(f.player.group,69);assert.equal(f.combat.transformGauge,rate);
    f.tick({transform:true,transformPressed:false},4);assert.equal(f.combat.transformGauge,rate*5);
    f.tick({transform:false});assert.equal(f.player.group,0,'Original70 is a single counter before idle');
    assert.equal(f.player.queuedAttack,null);
  }
  const f=fixture({skill:0x3d3013});f.combat.transformGauge=999;f.tick({transform:true,transformPressed:true});assert.equal(f.combat.transformGauge,1000);
  f.tick({transform:true,transformPressed:false});assert.equal(f.player.group,32,'Held69 at full requests preparation without another edge');
});

test('depletion returns through the transformed23 and normal24, and normal recharge resumes after the model toggle',()=>{
  const f=fixture();finishEntry(f);f.combat.transformGauge=1;f.tick();assert.equal(f.combat.transformGauge,0);assert.equal(f.player.group,0);
  f.tick();assert.equal(f.player.group,23);assert.equal(f.combat.transformed,true);assert.equal(f.combat.recoveryProtected,true);
  f.tick({},17);assert.equal(f.combat.transformed,true);f.tick();assert.equal(f.combat.transformed,false);assert.equal(f.player.group,24);
  assert.equal(f.combat.playerModel,normals.get('hs'));assert.ok(f.combat.transformGauge>0);
  f.tick({},18);assert.equal(f.player.group,0);assert.ok(f.combat.transformGauge<20);
  assert.equal(f.combat.events.findLast(e=>e.type==='transform-request').reason,4);
});

test('the existing supported-floor adapter handles Training Camp negative mesh height without moving the actor to zero',()=>{
  const f=fixture({floor:-9});finishEntry(f);assert.equal(f.player.y,-9);assert.equal(f.player.grounded,true);
  f.combat.transformGauge=0;f.tick();f.tick({},36);assert.equal(f.combat.transformed,false);assert.equal(f.player.group,0);assert.equal(f.player.y,-9);
});

test('retry clears the local handshake, charge, body and outstanding effect state',()=>{
  const f=fixture();finishEntry(f);assert.equal(f.combat.transformed,true);
  f.combat.restart();f.combat.enemies=[];f.timeline.reset();
  assert.equal(f.combat.transformed,false);assert.equal(f.player.motion,normals.get('hs').motion);assert.equal(f.combat.transformGauge,0);
  assert.equal(f.combat.transformPreview.flags.inhibited,false);assert.equal(f.combat.transformPreview.lastHeld,false);assert.equal(f.timeline.instances.length,0);
  f.tick({},2);assert.equal(f.player.group,0);assert.equal(f.combat.events.some(e=>e.type==='transform-request'),false);
});

test('the preloaded body view applies original new-body matrices and changes height anchors at the actual form boundary',()=>{
  for(const stem of ['hs','az','gr']){
    const f=fixture({stem}),bodies=new Map();
    for(const [form,data]of [['normal',normals.get(stem)],['transformed',transformed.get(stem)]]){
      const node=new THREE.Group();for(const source of data.meshes){const mesh=new THREE.Object3D();mesh.matrixAutoUpdate=false;mesh.userData.track=data.motion.decoded.get(source.boneName);node.add(mesh);}bodies.set(form,{node,data});
    }
    startEntry(f);updatePlayerBodyView(bodies,f.combat.playerPose,false,f.combat.playerModel);
    assert.equal(bodies.get('normal').node.visible,true);assert.equal(bodies.get('transformed').node.visible,false);
    f.tick({},18);const active=updatePlayerBodyView(bodies,f.combat.playerPose,true,f.combat.playerModel);
    assert.equal(bodies.get('normal').node.visible,false);assert.equal(active.node.visible,true);
    const frame=active.data.motion.groups[24].first;
    for(const mesh of active.node.children)assert.deepEqual(mesh.matrix.elements,Array.from(mesh.userData.track.slice(frame*16,frame*16+16)));
    const anchor=playerPlateAnchor(labels,f.combat.playerPose,f.combat.playerModel.motion);assert.equal(anchor.y,f.player.y+transformed.get(stem).motion.bodyHeight+labels.playerPlate.heightOffset);
    assert.throws(()=>updatePlayerBodyView(bodies,f.combat.playerPose,true,normals.get(stem)),/binding mismatch/);
  }
});

test('shadow resizing follows the active original BON radius without changing lift or altitude fade',()=>{
  const world=new THREE.Group(),geometries=new Set(),materials=new Set(),normal=normals.get('hs').motion.radius,other=transformed.get('hs').motion.radius;
  const shadow=actorShadow({world,map:null,radius:normal,geometries,materials});
  assert.ok(shadow.node.renderOrder<new THREE.Mesh().renderOrder);
  const actor={x:10,y:50,z:20};shadow.update(actor,0,true,other);
  assert.ok(Math.abs(shadow.node.geometry.parameters.width*shadow.node.scale.x-other)<1e-10);assert.equal(shadow.node.position.y,5);assert.equal(shadow.node.material.opacity,.75);
  shadow.update(actor,0,true,normal);assert.equal(shadow.node.scale.x,1);
  shadow.update(actor,0,false,other);assert.equal(shadow.node.visible,false);
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());
});

test('winged run keeps progressing after a complete native group 75 cycle',()=>{
  const f=fixture();f.player.wingRunAbility=1;
  const body={node:new THREE.Group(),data:f.combat.playerModel};
  const bodies=new Map([['normal',body]]);
  const group=body.data.motion.groups[75],input={right:true,run:true};
  f.tick(input,group.length+2);
  assert.equal(f.player.group,75);
  const first=updatePlayerBodyView(bodies,f.combat.playerPose,false,body.data).frame;
  f.tick(input);
  assert.equal(updatePlayerBodyView(bodies,f.combat.playerPose,false,body.data).frame,first+1);
  assert.ok(first>=group.first&&first<group.first+group.length-1);
});

test('form-specific BON events select source effects for both entry and reversion without synthesizing an explosion',()=>{
  const f=fixture();finishEntry(f);
  assert.ok(f.timeline.history.some(e=>e.stem==='hs'&&e.group===32&&e.effectId===148));
  assert.ok(f.timeline.history.some(e=>e.stem==='hs'&&e.group===23&&e.effectId===15));
  assert.ok(f.timeline.history.some(e=>e.stem==='hs-transformed'&&e.group===24&&e.effectId===15));
  f.combat.transformGauge=0;f.tick();f.tick({},2);
  assert.ok(f.timeline.history.some(e=>e.stem==='hs-transformed'&&e.group===23&&e.effectId===16));
  for(const effect of Object.values(effects.effects))for(const info of effect.images)if(info){
    const image=fs.readFileSync(new URL('../../web'+info.url,import.meta.url));
    assert.equal(image.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(image.readUInt32BE(16),info.width);assert.equal(image.readUInt32BE(20),info.height);
  }
});
