import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Group,Mesh} from 'three';
import {updatePlayerBodyView} from '../src/sector-player-body.js';
import {SectorSimulation,makeWorld,SETTINGS,nativeFluSideStep,nativeReversedOctant,nativeFacingOctant,nativeExternalControlPosition,nativeObjContact} from '../src/sector-simulation.js';
import {CombatLabelTimeline,DamageTimeline,monsterPlateState,playerPlateState} from '../src/sector-feedback.js';
import {SectorCombat,decodeCombatMotion,sweptAttackHit,nativeDamage,nativeGuardDamage,nativeTransformRecharge,segmentTriangle,nativeBodyContact,nativePlayerBodyContact,nativePlayerBodyContactType,nativeBodyEscapeDirection,nativeFacingDirection,nativeDetourDirection} from '../src/sector-combat.js';
import {nativeScaledPlayerTravel} from '../src/sector-form-combat.js';
import {createNativeCrtRng,nativeRandInt,nativeRandMod} from '../src/native-rng.js';
import {combatLabelCode} from '../src/sector-feedback.js';
import {nativeActiveSkillFlags,nativeActiveSkillDamage} from '../src/sector-active-skill.js';
const data=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
const sector=data('sector-0'),hero=decodeCombatMotion(data('sector-hs'));
const _defenseEvUrl=new URL('../../research/evidence/native-monster-hit-defense-fields.json',import.meta.url);
const defenseRecords=fs.existsSync(_defenseEvUrl)?JSON.parse(fs.readFileSync(_defenseEvUrl,'utf8')).records:null;
const models=new Map(['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04','..\\iobjs\\iobj_tong'].map(name=>[name,decodeCombatMotion(data('sector-'+(name.startsWith('..')?'iobj_tong':name)))]));
const flat={ground:()=>0,blocked:()=>false};
const pose=(x=0,z=0,group=0,frame=0,facing=0,y=0)=>({x,y,z,group,frame,facing});
function fixture({hp=1000,attackMin=30,attackMax=35,guardReduction=800,criticalChance=0,evade=0,transformGaugeCapacity=null,world=flat,playerModel=hero,spawn=[0,0,0]}={}){
  const player=new SectorSimulation(world,{spawn,motion:playerModel.motion});
  const combat=new SectorCombat(sector,world,player,{hp,attackMin,attackMax,guardReduction,criticalChance,evade,transformGaugeCapacity},playerModel,models,{random:()=>.5,progression:false,transformGaugeContract:data('combat-labels').mainHud.transformGauge});
  combat.enemies=combat.enemies.slice(4,5); // Real Slapper clips/definition, isolated on a flat test floor.
  const enemy=combat.enemies[0];Object.assign(enemy,{x:0,y:0,z:-150,facing:Math.PI});player.facing=0;
  const step=(input={},ticks=1)=>{for(let i=0;i<ticks;i++){combat.stepPlayer(input,1/SETTINGS.updatesPerSecond);combat.step(1/SETTINGS.updatesPerSecond);}};
  return {player,combat,enemy,step};
}

test('Sector health, rebirth, oil and transform charge pickups use native label and stat routes',()=>{
  const {combat}=fixture({transformGaugeCapacity:500});
  combat.mercenary={active:true,hp:20,maxHp:90};
  combat.hp=200;
  assert.equal(combat.applyDropPickup(5),true);
  assert.equal(combat.hp,1000);
  assert.equal(combat.mercenary.hp,90);
  assert.equal(combatLabelCode(combat.events.at(-1)),4);
  combat.hp=15;
  assert.equal(combat.applyDropPickup(6),true);
  assert.equal(combat.hp,1000);
  assert.equal(combatLabelCode(combat.events.at(-1)),7);
  assert.equal(combat.applyDropPickup(1),true);
  assert.equal(combatLabelCode(combat.events.at(-1)),1);
  combat.transformGauge=130;
  assert.equal(combat.applyDropPickup(9),true);
  assert.equal(combat.transformGauge,630);
  assert.equal(combatLabelCode(combat.events.at(-1)),0);
});

test('bomb pickups use the strict 3D radius, the VIP damage divisor and the deferred stun receive',()=>{
  const {combat,enemy}=fixture();
  const origin={x:0,y:0,z:0};
  Object.assign(enemy,{x:0,y:500,z:0,hp:101,maxHp:101,vip:false});
  combat.applyDropPickup(8,origin);
  assert.equal(enemy.hp,101);
  Object.assign(enemy,{y:499});
  combat.applyDropPickup(7,origin);
  assert.equal(enemy.hp,101);
  assert.equal(enemy.group,17);
  assert.equal(enemy.deferredRecovery,true);
  combat.applyDropPickup(8,origin);
  assert.equal(enemy.hp,51);
  enemy.vip=true;
  combat.applyDropPickup(8,origin);
  assert.equal(enemy.hp,26);
});

test('a summoned mercenary does not block horizontal movement or catch a falling player',()=>{
  const {combat,enemy,player}=fixture();
  player.x=enemy.x;player.z=enemy.z;
  assert.equal(combat.playerBodyContact(player.x,player.y,player.z),enemy);
  assert.equal(combat.playerBodyHeightContact(100,60,4,0)?.y,100);
  enemy.id=128;
  assert.equal(combat.playerBodyContact(player.x,player.y,player.z),null);
  assert.equal(combat.playerBodyHeightContact(100,60,4,0),null);
});

test('a Sector void fall defeats once and leaves living enemies playing idle',()=>{
  const voidX=48;
  const {combat,player,enemy,step}=fixture({world:{ground:x=>x===voidX?-Infinity:0,blocked:()=>false}});
  combat.setAction(enemy,'attack',7);
  Object.assign(player,{x:48,y:-999,z:-76,grounded:false});
  combat.checkVoidDefeat();
  assert.equal(combat.defeatReady,false);
  player.y=-1000;
  combat.checkVoidDefeat();step({},3);
  assert.equal(combat.sectorOutcome,'die');
  assert.deepEqual([player.x,player.y,player.z],[48,-1000,-76]);
  assert.equal(combat.hp,0);assert.equal(player.respawns,0);
  assert.equal(combat.events.filter(e=>e.type==='player-died'&&e.cause==='void').length,1);
  assert.equal(enemy.group,0);
  assert.ok(enemy.frameTime>0);
  combat.restart();
  assert.equal(combat.voidDefeat,false);assert.equal(combat.sectorOutcome,null);
});

test('Main-Core first gate keeps its authored heading and anchor on a diagonal hit',()=>{
  const {combat,player}=fixture();
  const map=data('sector-18'),spawn=map.monsterPlacements.find(({id})=>id===10);
  const definition=map.monsterDefinitions.records.find(({id})=>id===spawn.monster);
  combat.models=new Map([[definition.image,decodeCombatMotion(data('sector-'+definition.image))]]);
  const [x,y,z]=spawn.position;
  const gate=combat.makeEnemy({...spawn,x,y,z,image:definition.image,definition});
  const heading=gate.facing;
  Object.assign(player,{x:x+100,z:z-100,facing:Math.PI/4,actionDirection:[1,1]});
  combat.hurtEnemy(gate,10);
  combat.faceTarget(gate);
  assert.deepEqual([gate.x,gate.z,gate.facing],[x,z,heading]);
  assert.equal(combat.probeEnemyReactionStep(gate,2,20).blocked,'terrain');
  assert.ok(gate.hp<gate.maxHp);
});

test('MiniTank attacks HeatCORE-I’s final boss while the boss stays on the arena floor',()=>{
  const map=data('sector-6'),id=32;
  const block=map.dungeon.blocks.at(-1);
  map.dungeon.blocks=[{...block,valid:[id]}];
  map.monsterPlacements=map.monsterPlacements.filter(spawn=>spawn.id===id);
  const bossDef=map.monsterDefinitions.records.find(definition=>definition.id===22);
  const tankDef=data('sector-mercenaries').records.find(definition=>definition.id===821);
  const tank={id:128,monster:tankDef.id,image:tankDef.image,name:tankDef.name,definition:tankDef,x:0,y:0,z:0,direction:0};
  const world=makeWorld(map,map.geometry.map(({file})=>data(file.slice(0,-5))));
  const player=new SectorSimulation(world,{spawn:[-1000,0,-4256],motion:hero.motion});
  const actors=new Map([[bossDef.image,decodeCombatMotion(data('sector-'+bossDef.image.toLowerCase()))],
    [tankDef.image,decodeCombatMotion(data('sector-base_cashmerc14'))]]);
  const combat=new SectorCombat(map,world,player,{hp:100000,attackMin:500,attackMax:500,guardReduction:1000,evade:0,transDefense:0,criticalChance:0},
    hero,actors,{random:()=>.5,progression:false,mercenary:tank});
  const boss=combat.enemies.find(enemy=>enemy.id===id);
  combat.receiveMercenaryActivation();
  const dt=1/SETTINGS.updatesPerSecond;
  for(let i=0;i<100;i++){combat.stepPlayer({},dt);combat.step(dt);}
  assert.ok(combat.events.some(event=>event.type==='enemy-npc-contact'&&event.id===tank.id&&event.targetId===id));
  assert.ok(boss.hp<boss.maxHp);

  Object.assign(boss,{x:-1650,y:0,z:-4480,recoil:null,flight:null,supported:false});
  assert.equal(world.ground(boss.x,boss.z-14),-Infinity);
  assert.equal(combat.probeEnemyStep(boss,0,14).blocked,'floor');
  assert.equal(combat.probeEnemyReactionStep(boss,0,14).blocked,'terrain');
});
function platformWorld(height=50){
  const world=makeWorld(sector,data('data--maps--planet01_dun01--0000'));
  world.volumes.splice(0,world.volumes.length,{kind:0,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  world.setSectorBounds=()=>{}; // Isolate these synthetic contacts from Training Camp's distant section bounds.
  return world;
}
function prepareDefenseContact({combat,enemy,player},group=7){
  // Combat advances an idle/down clip before the player's sweep; search the
  // real target pose that will be sampled on that next update.
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};enemy.engaged=false;
  player.setGroup(group);enemy.frameTime=1/SETTINGS.updatesPerSecond;
  for(const distance of [40,80,120,150,160]){
    enemy.x=0;enemy.z=-distance;
    for(let tick=1;tick<hero.motion.groups[group].length-1;tick++){
      player.frameTime=tick/SETTINGS.updatesPerSecond;
      if(hero.motion.frameMetadata[hero.motion.groups[group].first+tick][0]&&sweptAttackHit(hero,player,enemy.model,enemy)){
        enemy.frameTime=0;return;
      }
    }
  }
  assert.fail('Expected an authored player sweep against this target pose');
}

test('real combat damage changes plate tiers, retains the empty death plate and restores it on retry',()=>{
  const contract=data('combat-labels'),{combat,enemy,player,step}=fixture();
  const id=enemy.id;player.setGroup(7);
  assert.equal(monsterPlateState(contract,enemy).gauge,1);
  combat.hurtEnemy(enemy,30);assert.equal(enemy.hp,35);assert.equal(monsterPlateState(contract,enemy).gauge,2);
  combat.hurtEnemy(enemy,30);assert.equal(enemy.hp,5);assert.equal(monsterPlateState(contract,enemy).gauge,3);
  combat.hurtEnemy(enemy,30);assert.equal(enemy.hp,0);assert.equal(enemy.state,'dying');
  assert.equal(monsterPlateState(contract,enemy).visible,true);assert.equal(monsterPlateState(contract,enemy).fillWidth,0);
  for(let i=0;i<600&&enemy.state!=='death';i++)step();
  assert.equal(enemy.state,'death');assert.equal(monsterPlateState(contract,enemy).visible,true);
  for(let i=0;i<600&&enemy.state!=='dead';i++)step();
  assert.equal(enemy.state,'dead');assert.equal(monsterPlateState(contract,enemy).visible,false);
  combat.restart();const restored=combat.enemies.find(e=>e.id===id);
  assert.equal(restored.hp,65);assert.equal(monsterPlateState(contract,restored).visible,true);assert.equal(monsterPlateState(contract,restored).fillWidth,84);
});

test('combat damage feedback distinguishes real hits, zero guard chip and evasion without changing combat randomness',()=>{
  const contract=data('combat-labels');
  for(const guarded of [false,true]){
    const {combat,enemy,player}=fixture({guardReduction:1000});
    const timeline=new DamageTimeline(contract,{randomInt:()=>10});
    let rolls=0;combat.random=()=>{rolls++;return .5;};
    player.setGroup(7);combat.hurtEnemy(enemy,30);timeline.step(combat.events);
    assert.equal(timeline.instances[0].type,0);assert.equal(timeline.instances[0].damage,30);
    player.setGroup(guarded?28:0);enemy.group=7;combat.hurtPlayer(enemy,7);
    const before=rolls;timeline.step(combat.events);assert.equal(rolls,before);
    const incoming=timeline.instances[1];assert.equal(incoming.type,guarded?2:1);assert.equal(incoming.damage,guarded?0:7);
    assert.deepEqual(incoming.anchor,{x:player.x,y:player.y+50,z:player.z});
    player.x+=100;timeline.step(combat.events);assert.equal(incoming.anchor.x,0,'The number keeps the impact point when its target moves');
  }
  const {combat,enemy}=fixture({evade:1000});enemy.group=10;
  const timeline=new DamageTimeline(contract,{randomInt:()=>{assert.fail('Evades do not spawn damage numbers');}});
  combat.hurtPlayer(enemy,7);timeline.step(combat.events);assert.equal(timeline.instances.length,0);
});

test('the local player plate follows combat HP and disappears only after the authored death clip, then returns on retry',()=>{
  const contract=data('combat-labels'),{combat,enemy,step}=fixture({hp:7});
  const plate=()=>playerPlateState(contract,{hp:combat.hp,maxHp:combat.maxHp,deathComplete:combat.defeatReady});
  assert.equal(plate().fillWidth,84);enemy.group=7;combat.hurtPlayer(enemy,7);combat.enemies=[];
  assert.equal(combat.hp,0);assert.equal(plate().visible,true);assert.equal(plate().fillWidth,0);
  for(let i=0;i<600&&combat.playerPose.group!==22;i++)step();
  assert.equal(combat.playerPose.group,22);assert.equal(plate().visible,true);
  for(let i=0;i<600&&!combat.defeatReady;i++)step();
  assert.equal(combat.defeatReady,true);assert.equal(plate().visible,false);
  combat.restart();assert.equal(plate().visible,true);assert.equal(plate().gauge,1);assert.equal(plate().fillWidth,84);
});

test('normal transformation recharge follows gameplay updates and retry, without consuming combat randomness',()=>{
  const {combat,step}=fixture({transformGaugeCapacity:1000});combat.enemies=[];
  combat.random=()=>assert.fail('Passive recharge does not roll combat randomness');
  assert.equal(combat.transformGauge,0);step();assert.equal(combat.transformGauge,.699999988079071);
  step();assert.equal(combat.transformGauge,1.399999976158142);
  const charge=combat.transformGauge;combat.step(0);assert.equal(combat.transformGauge,charge);
  combat.restart();assert.equal(combat.transformGauge,0);assert.equal(combat.maxTransformGauge,1000);
  const absent=fixture();absent.step({},2);assert.equal(absent.combat.maxTransformGauge,null);assert.equal(absent.combat.transformGauge,0);
  assert.throws(()=>fixture({transformGaugeCapacity:-1}),/gauge capacity/);
});

test('passive transformation charge continues through zeroHP reactions and stops at completed death',()=>{
  const {combat,enemy,step}=fixture({hp:7,transformGaugeCapacity:1000});enemy.group=7;combat.hurtPlayer(enemy,7);combat.enemies=[];
  step();assert.ok(combat.transformGauge>0,'Zero HP does not yet set native dead flag5b8');
  for(let i=0;i<600&&!combat.defeatReady;i++)step();
  assert.equal(combat.defeatReady,true);const charge=combat.transformGauge;step({},10);assert.equal(combat.transformGauge,charge);
});

test('accepted Sector attacks gain one fixed gauge credit regardless of zero damage, critical or lethal outcomes',()=>{
  for(const [group,damage]of [[7,0],[7,30],[10,35],[10,10000],[11,35]]){
    const {combat,enemy,player}=fixture({transformGaugeCapacity:1000,criticalChance:1000,attackMin:damage,attackMax:damage});
    player.setGroup(group);combat.strikeEnemy(enemy);
    assert.equal(combat.transformGauge,10);assert.equal(combat.events.filter(e=>e.type==='enemy-hit').length,1);
    if(group===10)assert.equal(combat.events.find(e=>e.type==='enemy-hit').critical,true);
    if(damage===0)assert.equal(enemy.hp,65);
    if(damage===10000)assert.equal(enemy.hp,0,'Lethal damage does not add a separate kill multiplier');
  }
  const {combat,player}=fixture({transformGaugeCapacity:1000});combat.restart();player.setGroup(7);
  const barrel=combat.enemies.find(e=>e.isObject);combat.hurtEnemy(barrel,barrel.hp);
  assert.equal(combat.transformGauge,10);assert.equal(combat.objectsDestroyed,1);
});

test('incoming light, strong, airborne, zero and lethal hits receive the same fixed gauge credit',()=>{
  for(const [enemyGroup,playerGroup,damage,hp]of [[7,0,7,1000],[10,0,7,1000],[7,4,7,1000],[7,0,0,1000],[7,0,7,7]]){
    const {combat,enemy,player}=fixture({hp,transformGaugeCapacity:1000});enemy.group=enemyGroup;player.setGroup(playerGroup);
    combat.hurtPlayer(enemy,damage);assert.equal(combat.transformGauge,10);assert.equal(combat.hp,hp-damage);
  }
  for(const bypass of [false,true]){
    const {combat,enemy,player}=fixture({hp:bypass?1000:7,transformGaugeCapacity:1000});player.setGroup(28);enemy.group=10;
    if(bypass)enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,impactType:3}};
    combat.hurtPlayer(enemy,7);assert.equal(combat.transformGauge,10);assert.equal(combat.events.some(e=>e.type==='guard'),false);
  }
});

test('every accumulated light hit credits gauge once including the sixth-hit recoil escalation',()=>{
  const {combat,enemy}=fixture({transformGaugeCapacity:1000});enemy.group=7;
  for(let hit=1;hit<=6;hit++){
    combat.hurtPlayer(enemy,7);assert.equal(combat.transformGauge,hit*10);
    assert.equal(combat.playerPose.group,hit<6?15:17);
  }
  assert.equal(combat.hp,958);assert.equal(combat.events.filter(e=>e.type==='player-hit').length,6);
});

test('successful guards, evasion and recovery protection do not receive transformation hit credit',()=>{
  for(const reduction of [0,1000]){
    const {combat,enemy,player}=fixture({transformGaugeCapacity:1000,guardReduction:reduction});player.setGroup(28);enemy.group=7;
    combat.hurtPlayer(enemy,7);assert.equal(combat.transformGauge,0);assert.equal(combat.hp,reduction?1000:993);
    assert.equal(combat.events.find(e=>e.type==='guard').damage,reduction?0:7);
  }
  const evasion=fixture({transformGaugeCapacity:1000,evade:1000});evasion.enemy.group=10;evasion.combat.hurtPlayer(evasion.enemy,7);
  assert.equal(evasion.combat.playerPose.group,36);assert.equal(evasion.combat.transformGauge,0);
  evasion.combat.hurtPlayer(evasion.enemy,7);assert.equal(evasion.combat.transformGauge,0);
  const protectedPlayer=fixture({transformGaugeCapacity:1000});protectedPlayer.combat.playerProtectionUntil=1;
  protectedPlayer.combat.hurtPlayer(protectedPlayer.enemy,7);assert.equal(protectedPlayer.combat.transformGauge,0);assert.equal(protectedPlayer.combat.hp,1000);
});

test('authored hit eligibility and per-action deduplication gate outgoing gauge credits',()=>{
  const f=fixture({transformGaugeCapacity:1000}),{combat,enemy,player}=f,dt=1/SETTINGS.updatesPerSecond;
  const passive=value=>nativeTransformRecharge(combat.transformGaugeContract,value,1000);
  prepareDefenseContact(f);enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,damageImmunity:1}};
  combat.step(dt);assert.equal(combat.transformGauge,passive(0));assert.equal(combat.events.some(e=>e.type==='enemy-hit'),false);
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,damageImmunity:0}};prepareDefenseContact(f);
  const before=combat.transformGauge;combat.step(dt);assert.equal(combat.transformGauge,Math.fround(passive(before)+10));assert.equal(enemy.hp,35);
  combat.setAction(enemy,'idle',0);prepareDefenseContact(f);const action=player.actionId,credited=combat.transformGauge;
  combat.step(dt);assert.equal(player.actionId,action);assert.equal(combat.transformGauge,passive(credited));assert.equal(enemy.hp,35);
  const miss=fixture({transformGaugeCapacity:1000});miss.player.setGroup(7);miss.enemy.z=-2000;miss.combat.step(dt);
  assert.equal(miss.combat.transformGauge,passive(0));assert.equal(miss.combat.events.some(e=>e.type==='enemy-hit'),false);
});

test('one authored swing credits each accepted target while retaining original combat RNG counts',()=>{
  const f=fixture({transformGaugeCapacity:1000}),{combat,enemy}=f;prepareDefenseContact(f);
  const peer={...enemy,id:999,hits:new Set()};combat.enemies.push(peer);
  let rolls=0;combat.random=()=>{rolls++;return .5;};combat.step(1/SETTINGS.updatesPerSecond);
  assert.equal(enemy.hp,35);assert.equal(peer.hp,35);assert.equal(combat.events.filter(e=>e.type==='enemy-hit').length,2);
  assert.equal(combat.transformGauge,Math.fround(Math.fround(Math.fround(.7)+10)+10));assert.equal(rolls,4,'Two damage and two flinch rolls; gauge credit adds none');
});

test('event recharge saturates, skips missing capacity and completed death, and resets on retry',()=>{
  const f=fixture({hp:7,transformGaugeCapacity:1000}),{combat,enemy,step}=f;
  combat.transformGauge=999;combat.hurtEnemy(enemy,0);assert.equal(combat.transformGauge,1000);
  enemy.group=7;combat.hurtPlayer(enemy,7);combat.enemies=[];
  for(let i=0;i<600&&!combat.defeatReady;i++)step();assert.equal(combat.defeatReady,true);
  combat.transformGauge=500;combat.gainTransformHit('outgoing');combat.gainTransformHit('incoming');assert.equal(combat.transformGauge,500);
  combat.restart();assert.equal(combat.transformGauge,0);combat.gainTransformHit('outgoing');assert.equal(combat.transformGauge,10);
  const absent=fixture();absent.combat.hurtEnemy(absent.enemy,1);absent.combat.hurtPlayer(absent.enemy,7);assert.equal(absent.combat.transformGauge,0);
});

test('native player body circles include tangency and the float32 stores, unlike enemy circles',()=>{
  const a={x:0,y:1000,z:0},b={x:80,y:-1000,z:0};
  assert.equal(nativePlayerBodyContact(a,b,80),true);assert.equal(nativeBodyContact(a,b,80),false);
  assert.equal(nativePlayerBodyContact(a,{...b,x:80.0000001},80),true,'The native delta store rounds to float32');
  assert.equal(nativePlayerBodyContact(a,{...b,x:80.00001},80),false);
  assert.equal(nativePlayerBodyContact(a,{x:NaN,z:0},80),false);assert.equal(nativePlayerBodyContact(a,b,-1),false);
});

test('player body contacts use half BON radii, model scale and the native vertical band',()=>{
  const {combat,enemy}=fixture();const radius=(hero.motion.radius+enemy.model.motion.radius)/2;
  assert.equal(combat.playerBodyContact(0,0,enemy.z+radius),enemy);
  assert.equal(combat.playerBodyContact(0,0,enemy.z+radius+2),null,'The terrain radius extra5 does not enter the actor radius');
  for(const y of [-5,0,75])assert.equal(combat.playerBodyContact(0,y,enemy.z),enemy);
  for(const y of [-5.001,75.001])assert.equal(combat.playerBodyContact(0,y,enemy.z),null);
  enemy.scale=1.75;assert.equal(combat.playerBodyContact(0,0,enemy.z+radius+2),enemy);
  assert.equal(combat.playerBodyContact(0,76,enemy.z),null,'The native150-unit height is not scaled with the model');
});

test('inactive, removed and collision-disabled enemies do not block player movement',()=>{
  const {combat,enemy}=fixture();assert.equal(combat.playerBodyContact(0,0,enemy.z),enemy);
  enemy.active=false;assert.equal(combat.playerBodyContact(0,0,enemy.z),null);enemy.active=true;
  enemy.state='dead';assert.equal(combat.playerBodyContact(0,0,enemy.z),null);enemy.state='idle';
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,bodyCollision:false}};
  assert.equal(combat.playerBodyContact(0,0,enemy.z),null);
});

test('all starters stop walking, running and punching before entering an enemy body',()=>{
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(const input of [{down:true},{down:true,run:true},{down:true,attack:true}]){
    const {combat,enemy,player}=fixture({playerModel});const radius=(playerModel.motion.radius+enemy.model.motion.radius)/2;
    for(let i=0;i<60;i++){
      combat.stepPlayer(input,1/SETTINGS.updatesPerSecond);
      assert.ok(Math.hypot(player.x-enemy.x,player.z-enemy.z)>radius,'Horizontal player movement must preserve the native contact boundary');
    }
    assert.ok(player.z< -40,'Approaches rather than stopping at the starting position');
  }
});

test('a blocked diagonal body proposal commits neither coordinate, while high speed cannot tunnel through it',()=>{
  const {enemy,player}=fixture();Object.assign(enemy,{x:100,z:100});
  player.move(Math.SQRT1_2,Math.SQRT1_2,80);assert.equal(player.x,player.z);assert.ok(player.x>0);
  assert.ok(Math.hypot(player.x-enemy.x,player.z-enemy.z)>80);
  player.x=0;player.z=0;enemy.x=0;enemy.z=-150;player.move(0,-1,500);
  assert.ok(player.z> -70,'The existing bounded traversal steps also query actor contacts');
});

test('walking out of an existing NPC overlap makes progress without allowing deeper movement',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  const {combat,enemy,player}=fixture();
  Object.assign(enemy,{x:0,y:0,z:0});
  Object.assign(player,{x:30,y:0,z:0,grounded:true});
  assert.equal(combat.playerBodyContact(player.x,player.y,player.z),enemy);

  combat.stepPlayer({left:true},dt);
  assert.equal(player.x,30);

  combat.stepPlayer({right:true},dt);
  assert.ok(player.x>30);
  assert.equal(combat.playerBodyContact(player.x,player.y,player.z),enemy,'The first escape step is still inside the body');
  for(let i=0;i<10;i++)combat.stepPlayer({right:true},dt);
  assert.equal(combat.playerBodyContact(player.x,player.y,player.z),null);

  player.x=-1;
  player.move(1,0,8);
  assert.equal(player.x,-1,'A step that crosses the NPC center goes deeper before it exits');
});

test('escaping one NPC overlap still checks later NPC bodies',()=>{
  const {combat,enemy,player}=fixture();
  Object.assign(enemy,{x:0,y:0,z:0});
  Object.assign(player,{x:30,y:0,z:0,grounded:true});
  const radius=(hero.motion.radius+enemy.model.motion.radius*enemy.scale)/2;
  const next={...enemy,id:enemy.id+1,x:30+radius+2};
  combat.enemies.push(next);

  player.move(1,0,8);
  assert.equal(player.x,30,'Cannot enter the next NPC');
  next.x=35;
  player.move(1,0,3);
  assert.equal(player.x,30,'Cannot move deeper into a second overlap');

  player.move(0,1,8);
  assert.equal(player.z,8,'A step away from both NPCs can escape the crowded position');
});

test('horizontal actor contact does not create a wall above or below its native height band',()=>{
  const {enemy,player}=fixture();player.y=76;player.move(0,-1,200);assert.ok(player.z<enemy.z);
  player.z=0;player.y=-6;player.move(0,-1,200);assert.ok(player.z<enemy.z);
});

test('reciprocal player contact leaves enough separation for a directional flinch to travel away',()=>{
  const {combat,enemy,step}=fixture();enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
  for(let i=0;i<20;i++)step({down:true,attack:true});
  const hit=combat.events.find(e=>e.type==='enemy-hit'),slide=combat.events.find(e=>e.type==='enemy-flinch-slide');
  assert.ok(hit);assert.equal(hit.directional,true);assert.ok(slide);assert.equal(slide.blocked,null);
  assert.ok(slide.to[1]<slide.from[1]-10,'The authored first slide sample can leave the player body');
  assert.ok(Math.hypot(enemy.x-combat.player.x,enemy.z-combat.player.z)>80);
});

test('player recoil also respects another enemy body instead of pushing through it',()=>{
  const {combat,enemy,player,step}=fixture();enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
  // The attacker behind the player faces toward them; recoil uses that
  // heading, independently of the stationary obstacle left at Z-150.
  combat.hurtPlayer({...enemy,z:150,facing:0},7);
  const ticks=[17,20,21].reduce((n,group)=>n+hero.motion.groups[group].length,0)+2;
  for(let i=0;i<ticks;i++){step();assert.ok(Math.hypot(player.x-enemy.x,player.z-enemy.z)>80);}
  assert.ok(player.z<0);assert.equal(combat.playerReaction,null);
});

test('native body escape keeps the first distance tie and applies facing exclusion only to replacements',()=>{
  const enemy={x:0,y:0,z:0},center={x:0,y:100,z:0},edge={x:30,y:100,z:0};
  assert.equal(nativeBodyEscapeDirection(center,enemy,64,2,()=>true).direction,0,'First candidate is not discarded by the facing exclusion');
  assert.equal(nativeBodyEscapeDirection(edge,enemy,64,4,p=>p.x>50).direction,6,'Strictly farther free candidate replaces the first');
  assert.equal(nativeBodyEscapeDirection(edge,enemy,64,0,p=>p.x>50).direction,5,'Direction6 is excluded as a replacement when NPC facing is0');
  assert.equal(nativeBodyEscapeDirection(edge,enemy,64,0,p=>p.x>90).direction,6,'The same direction remains valid if it is the first free candidate');
  assert.equal(nativeBodyEscapeDirection(center,enemy,64,0,()=>false),null);
});

test('all starters falling onto an NPC escape sideways while holding height, then land on the floor',()=>{
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))]){
    const {combat,enemy,player,step}=fixture({playerModel});enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    Object.assign(player,{x:30,z:enemy.z,y:200});assert.equal(player.beginLedgeFall(),true);
    for(let i=0;i<120&&!player.grounded;i++)step();
    const escapes=combat.events.filter(e=>e.type==='player-body-escape');assert.ok(escapes.length>0);
    for(const escape of escapes){
      assert.equal(escape.from[1],escape.to[1]);
      assert.ok(Math.abs(Math.hypot(escape.to[0]-escape.from[0],escape.to[2]-escape.from[2])-20)<1e-5);
    }
    assert.equal(player.grounded,true);assert.equal(player.y,0);assert.equal(player.jumpFlight,null);
    assert.ok(Math.hypot(player.x-enemy.x,player.z-enemy.z)>(playerModel.motion.radius+enemy.model.motion.radius)/2);
    assert.equal(combat.hp,1000);
  }
});

test('body escape probes the full scaled NPC radius but moves only20 units',()=>{
  const {combat,enemy,player}=fixture();enemy.scale=1.75;Object.assign(player,{x:0,y:100,z:enemy.z});const points=[];
  combat.world={...flat,blocked:(x,z)=>{points.push([x,z]);return false;}};
  const result=combat.playerBodyHeightContact(100,60,4,0);assert.equal(result.y,100);assert.ok(points.length>0);
  for(const [x,z]of points)assert.ok(Math.abs(Math.hypot(x,z-enemy.z)-enemy.model.motion.radius*1.75)<1e-4);
  assert.ok(Math.abs(Math.hypot(player.x,player.z-enemy.z)-20)<1e-5);
});

test('escape map queries reject blocked candidates without adding a probe at the20-unit destination',()=>{
  const {combat,enemy,player}=fixture();Object.assign(player,{x:30,y:100,z:enemy.z});const points=[];
  combat.world={...flat,blocked:(x,z)=>{points.push([x,z]);return x<=80;}};
  assert.equal(combat.playerBodyHeightContact(100,60,4,0).y,100);assert.equal(player.x,50);assert.equal(player.z,enemy.z);assert.equal(nativeFacingDirection(-Math.sin(player.facing),-Math.cos(player.facing)),6);
  assert.ok(points.some(([x])=>x===94));assert.equal(points.some(([x])=>x===50),false);
});

test('Sector NPC escape tests the current point against strict OBJ and FLU proposal bounds',()=>{
  const world=platformWorld(60);
  const volume=world.volumes[0];
  const planes=volume.planes;
  for(const [kind,top,escaped,ceiling] of [[0,60,true],[0,61,false],[2,60,true],[2,61,false],[1,61,true],[0,61,true,80],[2,61,true,80]]){
    Object.assign(volume,{kind:0,height:60,planes});
    const {combat,enemy,player}=fixture({world,spawn:[0,100,0]});
    Object.assign(volume,{kind,height:top,planes:ceiling?[...planes,[0,1,0,-ceiling]]:planes});
    Object.assign(enemy,{x:0,y:0,z:0});
    Object.assign(player,{x:30,y:100,z:0,radius:1,grounded:false});
    assert.equal(world.blocked(94,0,100,player.radius),false);

    const response=combat.playerBodyHeightContact(100,60,4,0);

    assert.equal(response?.y,100);
    assert.equal(player.x,escaped?50:30);
    assert.equal(combat.events.at(-1).type,escaped?'player-body-escape':'player-body-escape-blocked');
  }
});

test('no-candidate jump escape clears flight into idle and preserves the native initial actor-probe height',()=>{
  for(const center of [true,false]){
    const {combat,enemy,player}=fixture();Object.assign(player,{x:center?0:30,y:100,z:enemy.z,grounded:false});
    player.setGroup(4);player.jumpFlight={group:4,age:.4,baseY:0};player.actionDirection=[1,0];player.queuedAttack={direction:[1,0]};let mapQueries=0;
    combat.world={...flat,blocked:()=>{mapQueries++;return true;}};
    player.y=player.resolveBodyHeight(100,60,4,0);
    assert.equal(player.y,100);assert.equal(player.group,0);assert.equal(player.grounded,false);assert.equal(player.jumpFlight,null);assert.equal(player.queuedAttack,null);
    assert.deepEqual(player.actionDirection,[0,0]);assert.equal(player.x,center?0:30);
    if(center)assert.equal(mapQueries,0,'Initial queryY0 rejects all actor-overlapping candidates despite currentY100');
    else assert.ok(mapQueries>0,'Actor-free candidates still require the map query');
  }
});

test('blocked recoil escape keeps its action and uses NPC Y+150 without a radial teleport',()=>{
  const {combat,enemy,player}=fixture();Object.assign(player,{x:0,y:100,z:enemy.z,grounded:false});
  combat.playerReaction={group:17,frameTime:.4,push:[0,0]};
  player.y=player.resolveBodyHeight(100,60,17,0);
  assert.equal(player.y,150);assert.equal(player.x,0);assert.equal(player.z,enemy.z);
  assert.equal(combat.playerReaction.group,17);assert.equal(combat.playerReaction.frameTime,.4);assert.equal(player.grounded,false);
});

test('actor-top dispatch excludes ascent, below-band proposals, higher map support and disabled bodies',()=>{
  const {combat,enemy,player}=fixture();Object.assign(player,{x:30,y:100,z:enemy.z});
  for(const [oldY,newY,floor]of [[60,100,0],[75,60,0],[100,76,0],[100,-6,0],[100,60,80]])assert.equal(combat.playerBodyHeightContact(oldY,newY,4,floor),null);
  enemy.active=false;assert.equal(combat.playerBodyHeightContact(100,60,4,0),null);enemy.active=true;
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,bodyCollision:false}};
  assert.equal(combat.playerBodyHeightContact(100,60,4,0),null);assert.equal(combat.events.some(e=>e.type==='player-body-escape'),false);
});

test('an airborne recoil tail escapes the NPC top before floor landing and recovery',()=>{
  const {combat,enemy,player,step}=fixture();enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
  Object.assign(player,{x:30,y:100,z:enemy.z,grounded:false});
  combat.playerReaction={group:17,frameTime:(hero.motion.groups[17].length-1)/SETTINGS.updatesPerSecond,push:[0,0]};
  for(let i=0;i<160&&combat.playerReaction;i++)step();
  assert.ok(combat.events.some(e=>e.type==='player-body-escape'));assert.equal(combat.playerReaction,null);
  assert.equal(player.y,0);assert.equal(player.grounded,true);assert.equal(combat.hp,1000);
});

test('native body height classification prioritizes the main band and limits rising underside contact to five units',()=>{
  for(const [before,after,type]of [[80,94.999,0],[80,95,5],[80,99.999,5],[80,100,3],[80,175,3],[80,175.001,0],[200,175,1],[175,174,3],[96,95,3],[95,95,4],[100,100,4],[80,200,0]]){
    assert.equal(nativePlayerBodyContactType(before,after,100),type,`${before} -> ${after}`);
  }
});

test('all starters retain jump and air-attack clocks when the first rising sample touches an NPC underside',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(const attack of [false,true]){
    const {combat,enemy,player}=fixture({playerModel}),clip=playerModel.motion.groups[4],curve=playerModel.motion.frameMovementParameters;
    Object.assign(enemy,{z:0,y:curve[clip.first]+3});
    combat.stepPlayer({jump:true,attack},dt);
    assert.equal(player.y,0);assert.equal(player.grounded,false);assert.equal(player.group,attack?11:4);
    assert.equal(player.jumpFlight.age,dt);assert.equal(player.frameTime,dt);
    assert.equal(combat.events.at(-1).type,'player-body-underside');
    combat.stepPlayer({},dt);
    assert.equal(player.y,curve[clip.first+1]-curve[clip.first],'Continue the next BON sample rather than restarting the jump');
    assert.equal(player.jumpFlight.age,2*dt);assert.equal(player.grounded,false);assert.equal(combat.hp,1000);
  }
});

test('rising underside contact keeps horizontal moving-jump travel and facing',()=>{
  const {combat,enemy,player}=fixture(),dt=1/SETTINGS.updatesPerSecond;
  enemy.y=hero.motion.frameMovementParameters[hero.motion.groups[5].first]+3;enemy.z=0;
  combat.stepPlayer({right:true,jump:true,attack:true},dt);
  assert.ok(player.x>0);assert.equal(player.y,0);assert.equal(player.group,12);
  assert.deepEqual(player.actionDirection,[1,0]);assert.equal(player.facing,-Math.PI/2);
  assert.equal(player.jumpFlight.age,dt);assert.equal(player.grounded,false);
});

test('underside contact preserves the rising recoil action and counter even at the mesh floor',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const group of [17,18,19]){
    const {combat,enemy,player}=fixture(),clip=hero.motion.groups[group],curve=hero.motion.frameMovementParameters;
    Object.assign(enemy,{z:0,y:curve[clip.first]+3});enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    combat.playerReaction={group,frameTime:0,push:[1,0]};
    combat.step(dt);
    assert.equal(player.y,0);assert.equal(player.grounded,false);assert.equal(combat.playerReaction.group,group);
    assert.equal(combat.playerReaction.frameTime,dt);assert.deepEqual(combat.playerReaction.push,[1,0]);assert.ok(player.x>0);
    enemy.x=1000;combat.step(dt);
    assert.equal(player.y,curve[clip.first+1]-curve[clip.first]);assert.equal(combat.playerReaction.frameTime,2*dt);
    assert.equal(combat.hp,1000);
  }
});

test('underside height rejection uses eligible actor circles and does not turn the main band into a ceiling',()=>{
  const {combat,enemy,player}=fixture();Object.assign(enemy,{y:100,z:0});Object.assign(player,{x:80,y:80,z:0});
  assert.deepEqual(combat.playerBodyHeightContact(80,95,4,0),{y:80,blockAscent:true});
  player.x=80.001;assert.equal(combat.playerBodyHeightContact(80,95,4,0),null);
  enemy.scale=1.75;player.x=90;assert.equal(combat.playerBodyHeightContact(80,95,4,0).y,80);
  assert.equal(combat.playerBodyHeightContact(80,100,4,0),null,'A proposal in the main band is a side contact, not an underside stop');
  enemy.active=false;assert.equal(combat.playerBodyHeightContact(80,95,4,0),null);enemy.active=true;
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,bodyCollision:false}};
  assert.equal(combat.playerBodyHeightContact(80,95,4,0),null);
});

test('the first classified actor determines underside dispatch rather than a later overlap',()=>{
  const {combat,enemy,player}=fixture();Object.assign(player,{x:0,y:80,z:0});Object.assign(enemy,{y:50,z:0});
  const upper={...enemy,id:enemy.id+1,y:100};combat.enemies=[enemy,upper];
  assert.equal(combat.playerBodyHeightContact(80,95,4,0),null,'First actor is a main-band side contact');
  combat.enemies=[upper,enemy];assert.equal(combat.playerBodyHeightContact(80,95,4,0).y,80);
  upper.x=500;assert.equal(combat.playerBodyHeightContact(80,95,4,0),null,'Out-of-circle actors do not win the order');
});

test('all starters stop moving jumps at the proposed body band and resume travel on the sample that clears it',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(const run of [false,true])for(const attack of [false,true]){
    const {combat,enemy,player}=fixture({playerModel});Object.assign(enemy,{x:85,y:20,z:0});
    const input={right:true,jump:true,run,attack},group=run?6:5,clip=playerModel.motion.groups[group];
    for(let tick=0;tick<3;tick++){
      combat.stepPlayer(tick?{right:true}:input,dt);
      assert.equal(player.x,0,'A rising proposal inside the NPC band rejects horizontal travel');
      assert.equal(player.y,playerModel.motion.frameMovementParameters[clip.first+tick]);
    }
    combat.stepPlayer({right:true},dt);
    assert.ok(Math.abs(player.x-playerModel.motion.nativeParameters[run?'46':'42'])<1e-10,'Movement resumes using the new height, even though the previous height was inside the band');
    assert.equal(player.y,playerModel.motion.frameMovementParameters[clip.first+3]);
    assert.equal(player.group,group+(attack?7:0));assert.equal(player.grounded,false);assert.equal(player.jumpFlight.age,4*dt);
  }
});

test('recoil body blocking follows the new height both when entering and leaving the band',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const group of [17,18,19])for(const entering of [true,false]){
    const {combat,enemy,player}=fixture(),height=entering?0:70;
    Object.assign(player,{y:height,grounded:false});Object.assign(enemy,{x:83,y:entering?10:0,z:0});
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    combat.playerReaction={group,frameTime:0,push:[1,0]};combat.step(dt);
    const rate=hero.motion.nativeParameters[group===19?'58':group===18?'54':'50'];
    assert.ok(Math.abs(player.x-(entering?0:rate))<1e-10);assert.equal(player.y,height+hero.motion.frameMovementParameters[hero.motion.groups[group].first]);
    assert.equal(combat.playerReaction.group,group);assert.equal(combat.playerReaction.frameTime,dt);assert.equal(player.grounded,false);
  }
});

test('body movement classifies the floor-clamped jump proposal before horizontal travel',()=>{
  const {combat,enemy,player}=fixture(),dt=1/SETTINGS.updatesPerSecond,clip=hero.motion.groups[5];
  Object.assign(player,{y:5,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:(clip.length-1)*dt,baseY:0}});player.setGroup(5);
  Object.assign(enemy,{x:85,z:0});combat.stepPlayer({right:true},dt);
  assert.equal(player.x,0,'The raw tail is below the actor, but the actual proposal is clamped to floor Y0 inside its band');
  assert.equal(player.y,0);assert.equal(player.grounded,true);assert.equal(player.jumpFlight,null);
});

test('a moving actor-top escape queries the proposed contact but steps from the original player position',()=>{
  const {combat,enemy,player}=fixture(),dt=1/SETTINGS.updatesPerSecond,clip=hero.motion.groups[5];
  Object.assign(player,{x:30,y:100,z:0,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:(clip.length-1)*dt,baseY:0}});player.setGroup(5);
  Object.assign(enemy,{x:0,z:0});combat.stepPlayer({right:true},dt);
  assert.equal(player.x,50);assert.equal(player.y,100);assert.equal(player.grounded,false);
  const escape=combat.events.find(e=>e.type==='player-body-escape');assert.deepEqual(escape.from,[30,100,0]);assert.equal(escape.direction,6);
});

test('blocked actor-top recoil rejects its horizontal proposal while ordinary idle fallback keeps it',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const recoil of [false,true]){
    const {combat,enemy,player}=fixture(),group=recoil?17:5,clip=hero.motion.groups[group];
    Object.assign(player,{x:0,y:80,z:0,grounded:false});Object.assign(enemy,{x:0,z:0});
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    if(recoil){
      combat.playerReaction={group,frameTime:(clip.length-1)*dt,push:[1,0]};combat.step(dt);
      assert.equal(player.x,0);assert.equal(player.y,150);assert.equal(combat.playerReaction.group,20);
    }else{
      player.jumpGroup=5;player.actionDirection=[1,0];player.jumpFlight={group,age:(clip.length-1)*dt,baseY:0};player.setGroup(5);
      combat.stepPlayer({right:true},dt);
      assert.ok(Math.abs(player.x-hero.motion.nativeParameters['42'])<1e-10);assert.equal(player.y,80);assert.equal(player.group,0);assert.equal(player.jumpFlight,null);
    }
    assert.equal(combat.events.at(-1).type,'player-body-escape-blocked');assert.equal(player.grounded,false);
  }
});

test('all starters land on an authored map top instead of escaping an overlapping NPC with a higher body top',()=>{
  const world=platformWorld(),dt=1/SETTINGS.updatesPerSecond;
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(const attack of [false,true]){
    const {combat,enemy,player}=fixture({world,playerModel,spawn:[0,100,0]}),clip=playerModel.motion.groups[4];
    Object.assign(enemy,{x:0,y:0,z:0});Object.assign(player,{y:100,grounded:false,jumpGroup:4,jumpFlight:{group:4,age:(clip.length-1)*dt,baseY:0}});player.setGroup(attack?11:4);
    combat.stepPlayer({},dt);
    assert.equal(player.y,50);assert.equal(player.grounded,true);assert.equal(player.jumpFlight,null);assert.equal(player.group,0);
    assert.equal(combat.events.some(e=>e.type.startsWith('player-body-escape')),false);assert.equal(combat.hp,1000);
  }
});

test('local OBJ landing retains original horizontal position after querying a simultaneous actor side contact',()=>{
  const world=platformWorld(),dt=1/SETTINGS.updatesPerSecond;
  for(const before of [74,50]){
    const {combat,enemy,player}=fixture({world,spawn:[0,100,0]}),clip=hero.motion.groups[5];
    Object.assign(enemy,{x:85,y:0,z:0});Object.assign(player,{y:before,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:(clip.length-1)*dt,baseY:0}});player.setGroup(5);
    combat.stepPlayer({right:true},dt);
    assert.equal(player.x,0);assert.equal(player.y,50);assert.equal(player.grounded,true);
  }
  const {combat,enemy,player}=fixture({world,spawn:[0,100,0]});Object.assign(enemy,{x:85,y:0,z:0});
  combat.stepPlayer({right:true},dt);assert.equal(player.x,0);assert.equal(player.y,50);assert.equal(player.grounded,true);
});

test('all recoil groups prioritize an authored landing over NPC-top escape and complete landing recovery',()=>{
  const world=platformWorld(70),dt=1/SETTINGS.updatesPerSecond;
  for(const group of [17,18,19]){
    const {combat,enemy,player}=fixture({world,spawn:[0,100,0]}),clip=hero.motion.groups[group];
    Object.assign(player,{y:80,grounded:false});Object.assign(enemy,{x:0,y:0,z:0});enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    combat.playerReaction={group,frameTime:(clip.length-1)*dt,push:[1,0]};combat.step(dt);
    assert.equal(player.y,70);assert.equal(player.grounded,true);assert.equal(player.x,0);assert.equal(combat.playerReaction.group,20);
    assert.equal(combat.events.some(e=>e.type.startsWith('player-body-escape')),false);
    assert.equal(combat.events.find(e=>e.type==='player-recoil-landed').y,70);assert.equal(combat.hp,1000);
  }
});

test('authored landing starts down immediately with a fresh clock for every starter recoil, with or without an NPC',()=>{
  const world=platformWorld(100),dt=1/SETTINGS.updatesPerSecond;
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(const group of [17,18,19])for(const touchingEnemy of [false,true]){
    const {combat,enemy,player}=fixture({world,playerModel,spawn:[0,200,0]}),clip=playerModel.motion.groups[group],counter=Math.floor(clip.length/2)+1;
    Object.assign(player,{y:101,grounded:false});Object.assign(enemy,{x:0,y:50,z:0});enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    if(!touchingEnemy)combat.enemies=[];
    combat.playerReaction={group,frameTime:counter*dt,push:[1,0]};combat.step(dt);
    assert.equal(player.y,100);assert.equal(player.x,0);assert.equal(player.grounded,true);
    assert.equal(combat.playerReaction.group,20);assert.equal(combat.playerReaction.frameTime,0);assert.equal(combat.canControl,false);
    const landing=combat.events.find(e=>e.type==='player-recoil-landed');
    assert.equal(landing.support,'map-volume');assert.equal(landing.updates,counter+1);assert.ok(landing.updates<clip.length);
    combat.step(dt);assert.equal(combat.playerReaction.group,20);assert.equal(combat.playerReaction.frameTime,dt);
    assert.equal(combat.events.filter(e=>e.type==='player-recoil-landed').length,1);
  }
});

test('an early mesh-floor contact retains the ordinary recoil clip-completion gate',()=>{
  const dt=1/SETTINGS.updatesPerSecond,world={...flat,ground:()=>100};
  for(const group of [17,18,19]){
    const {combat,player}=fixture({world,spawn:[0,200,0]}),clip=hero.motion.groups[group],counter=Math.floor(clip.length/2)+1;
    combat.enemies=[];Object.assign(player,{y:101,grounded:false});combat.playerReaction={group,frameTime:counter*dt,push:[1,0]};combat.step(dt);
    assert.equal(player.y,100);assert.equal(player.grounded,true);assert.equal(combat.playerReaction.group,group);
    assert.equal(combat.events.some(e=>e.type==='player-recoil-landed'),false);
    for(let tick=counter+1;tick<clip.length;tick++)combat.step(dt);
    assert.equal(combat.playerReaction.group,20);assert.equal(combat.playerReaction.frameTime,0);
    assert.equal(combat.events.find(e=>e.type==='player-recoil-landed').support,'floor');
  }
});

test('early authored recoil landing preserves the full down and get-up or death clips',()=>{
  const dt=1/SETTINGS.updatesPerSecond,world=platformWorld(100),clip=hero.motion.groups[17],counter=Math.floor(clip.length/2)+1;
  for(const lethal of [false,true]){
    const {combat,player}=fixture({world,spawn:[0,200,0]});combat.enemies=[];if(lethal)combat.hp=0;
    Object.assign(player,{y:101,grounded:false});combat.playerReaction={group:17,frameTime:counter*dt,push:[1,0]};combat.step(dt);
    assert.equal(combat.playerReaction.group,20);assert.equal(combat.playerReaction.frameTime,0);
    for(let tick=0;tick<hero.motion.groups[20].length-1;tick++)combat.step(dt);
    assert.equal(combat.playerReaction.group,20);combat.step(dt);
    assert.equal(combat.playerReaction.group,lethal?22:21);assert.equal(combat.playerReaction.frameTime,0);assert.equal(combat.canControl,false);
    const recovery=hero.motion.groups[lethal?22:21];
    for(let tick=0;tick<recovery.length-1;tick++)combat.step(dt);
    if(lethal)assert.equal(combat.defeatReady,false);else assert.ok(combat.playerReaction);
    combat.step(dt);
    if(lethal){assert.equal(combat.defeatReady,true);assert.equal(combat.canControl,false);}
    else{assert.equal(combat.playerReaction,null);assert.equal(combat.canControl,true);assert.equal(combat.recoveryProtected,true);}
    assert.equal(player.y,100);assert.equal(combat.events.filter(e=>e.type==='player-recoil-landed').length,1);
  }
});

test('local authored landing probes pending XZ then restores original XZ, with or without an NPC contact',()=>{
  const dt=1/SETTINGS.updatesPerSecond,clip=hero.motion.groups[5],travel=hero.motion.nativeParameters['42'];
  for(const narrow of [false,true])for(const touchingEnemy of [false,true]){
    const world=platformWorld();
    if(narrow){
      world.volumes[0].bounds=[55,56,-1,1,-500,500];world.volumes[0].planes[0]=[1,0,0,-56];world.volumes[0].planes[1]=[-1,0,0,55];
      assert.equal(world.playerMapLanding(0,0,100,30,53),null);assert.equal(world.playerMapLanding(travel,0,100,30,53).y,50);
    }
    const {combat,enemy,player}=fixture({world,spawn:[travel,100,0]});Object.assign(enemy,{x:85,y:0,z:0});if(!touchingEnemy)combat.enemies=[];
    Object.assign(player,{x:0,y:100,z:0,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:(clip.length-1)*dt,baseY:0}});player.setGroup(5);
    combat.stepPlayer({right:true},dt);
    assert.equal(player.x,0);assert.equal(player.z,0);assert.equal(player.y,50);assert.equal(player.grounded,true);assert.equal(player.jumpFlight,null);
    assert.equal(combat.events.some(e=>e.type.startsWith('player-body-escape')),false);
  }
});

test('kind2 FLU type 1 recoil landing snaps above a lower OBJ top and keeps the original XZ',()=>{
  const world=platformWorld(20),dt=1/SETTINGS.updatesPerSecond;
  world.volumes.unshift({kind:2,height:100,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const {combat,player}=fixture({world,spawn:[0,200,0]}),clip=hero.motion.groups[17],counter=Math.floor(clip.length/2)+1;
  combat.enemies=[];Object.assign(player,{y:101,grounded:false});
  combat.playerReaction={group:17,frameTime:counter*dt,push:[1,0]};combat.step(dt);
  assert.equal(player.y,100);assert.equal(player.x,0);assert.equal(player.z,0);assert.equal(player.grounded,true);
  assert.equal(combat.playerReaction.group,20);assert.equal(combat.playerReaction.frameTime,0);
  assert.equal(combat.events.find(e=>e.type==='player-recoil-landed').support,'map-volume');
});

test('kind2 FLU type 2 recoil keeps a move on an equal top and holds position below a higher top',()=>{
  const dt=1/SETTINGS.updatesPerSecond,wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const motion={...hero.motion,frameMovementParameters:hero.motion.frameMovementParameters.slice(),groups:{...hero.motion.groups}};
  motion.frameMovementParameters[motion.groups[17].first]=0;
  const playerModel={...hero,motion};
  for(const [height,moves] of [[40,true],[80,false]]){
    const world=platformWorld(20);world.volumes.unshift(wide(90,1),wide(height));
    const {combat,player}=fixture({world,playerModel,spawn:[0,40,0]});combat.enemies=[];
    Object.assign(player,{y:40,grounded:false});
    combat.playerReaction={group:17,frameTime:0,push:[1,0]};combat.step(dt);
    assert.equal(player.y,40);assert.equal(player.grounded,false);assert.equal(player.z,0);
    assert.equal(player.x>0,moves);assert.equal(combat.playerReaction.group,17);assert.equal(combat.playerReaction.frameTime,dt);
    assert.equal(combat.events.some(e=>e.type==='player-recoil-landed'),false);
  }
});

test('kind2 FLU type 3 recoil uses the reversed heading and the raw BON side step',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  const wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const motion={...hero.motion,frameMovementParameters:hero.motion.frameMovementParameters.slice(),nativeParameters:{...hero.motion.nativeParameters},groups:hero.motion.groups};
  motion.frameMovementParameters[motion.groups[17].first]=-10;
  motion.frameMovementParameters[motion.groups[18].first]=-10;
  motion.nativeParameters['50']=10;
  motion.nativeParameters['54']=10;
  const playerModel={...hero,motion};
  const blockedWorld=platformWorld(35);
  blockedWorld.volumes.unshift(wide(90,1),wide(80));
  const blocked=fixture({world:blockedWorld,playerModel,spawn:[0,40,0]});
  blocked.combat.enemies=[];
  Object.assign(blocked.player,{x:0,y:40,z:0,radius:1,facing:0,grounded:false});
  blocked.combat.playerReaction={group:17,frameTime:0,push:[1,0]};
  blocked.combat.step(dt);
  assert.equal(blockedWorld.playerMapLanding(10,0,40,30,1).y,35);
  assert.equal(blocked.player.x,0);assert.equal(blocked.player.z,0);assert.equal(blocked.player.y,30);
  assert.equal(blocked.player.grounded,false);assert.equal(blocked.combat.playerReaction.group,17);
  assert.equal(blocked.combat.events.some(e=>e.type==='player-recoil-landed'),false);
  const pocket={kind:2,height:80,translation:[0,0,0],bounds:[4,30,-1,1,-2,2],planes:[[1,0,0,-30],[-1,0,0,4],[0,0,1,-2],[0,0,-1,-2]]};
  const freeWorld=platformWorld(35);
  freeWorld.volumes.unshift(wide(90,1),pocket);
  const free=fixture({world:freeWorld,playerModel,spawn:[0,40,0]});
  free.combat.enemies=[];
  Object.assign(free.player,{x:0,y:40,z:0,radius:1,facing:0,grounded:false});
  free.combat.playerReaction={group:18,frameTime:0,push:[1,0]};
  free.combat.step(dt);
  const heading=nativeReversedOctant(nativeFacingOctant(0));
  const side=nativeFluSideStep(freeWorld.volumes,0,40,0,0,10,1,heading);
  assert.equal(heading,4);assert.equal(side.octant,5);
  assert.equal(free.player.x,side.dx);assert.equal(free.player.z,side.dz);assert.equal(free.player.y,30);
  assert.notEqual(free.player.x,10);assert.equal(free.player.grounded,false);
  assert.equal(free.combat.playerReaction.group,18);
  assert.equal(free.combat.events.some(e=>e.type==='player-recoil-landed'),false);
});

test('kind2 FLU type 3 recoil groups 26 and 41 use the facing octant and the scaled BON 34 step',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  const wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const motion={...hero.motion,frameMovementParameters:hero.motion.frameMovementParameters.slice(),nativeParameters:{...hero.motion.nativeParameters},groups:hero.motion.groups};
  motion.frameMovementParameters[motion.groups[26].first]=-10;
  motion.frameMovementParameters[motion.groups[41].first]=-10;
  motion.nativeParameters['54']=40;
  motion.nativeParameters['58']=10;
  const playerModel={...hero,motion},step=nativeScaledPlayerTravel(10,1000);
  const pocket={kind:2,height:80,translation:[0,0,0],bounds:[4,30,-1,1,-2,2],planes:[[1,0,0,-30],[-1,0,0,4],[0,0,1,-2],[0,0,-1,-2]]};
  const freeWorld=platformWorld(35);
  freeWorld.volumes.unshift(wide(90,1),pocket);
  const free=fixture({world:freeWorld,playerModel,spawn:[0,40,0]});
  free.combat.enemies=[];
  Object.assign(free.player,{x:0,y:40,z:0,radius:1,facing:0,grounded:false,walkPerTick:10,speed:1000});
  free.combat.playerReaction={group:26,frameTime:0,push:[1,0]};
  free.combat.step(dt);
  const side=nativeFluSideStep(freeWorld.volumes,0,40,0,0,step,1);
  assert.equal(nativeFacingOctant(0),0);assert.equal(side.octant,1);assert.notEqual(side.octant,5);
  assert.equal(free.player.x,side.dx);assert.equal(free.player.z,side.dz);assert.equal(free.player.y,30);
  assert.notEqual(free.player.x,10);assert.equal(free.player.grounded,false);
  assert.equal(free.combat.playerReaction.group,26);
  assert.equal(free.combat.events.some(e=>e.type==='player-recoil-landed'),false);
  const blockedWorld=platformWorld(35);
  blockedWorld.volumes.unshift(wide(90,1),wide(80));
  const blocked=fixture({world:blockedWorld,playerModel,spawn:[0,40,0]});
  blocked.combat.enemies=[];
  Object.assign(blocked.player,{x:0,y:40,z:0,radius:1,facing:0,grounded:false,walkPerTick:10,speed:1000});
  blocked.combat.playerReaction={group:41,frameTime:0,push:[1,0]};
  blocked.combat.step(dt);
  assert.equal(blocked.player.x,0);assert.equal(blocked.player.z,0);assert.equal(blocked.player.y,30);
  assert.equal(blocked.player.grounded,false);assert.equal(blocked.combat.playerReaction.group,41);
  assert.equal(blocked.combat.events.some(e=>e.type==='player-recoil-landed'),false);
});

test('kind2 FLU type 3 external control uses the anchor plus the matrix translation',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  const wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const source=hero.motion.groups[17];
  const motion={...hero.motion,frameMovementParameters:hero.motion.frameMovementParameters.slice(),nativeParameters:{...hero.motion.nativeParameters},groups:{...hero.motion.groups,17:{...source,length:1}}};
  motion.frameMovementParameters[source.first]=10;
  motion.nativeParameters['50']=40;
  const playerModel={...hero,motion};
  const world=platformWorld(35);
  world.volumes.unshift(wide(90,1),wide(80));
  const held=fixture({world,playerModel,spawn:[0,40,0]});
  held.combat.enemies=[];
  const anchor={x:2,y:8,z:-3},translation={x:5,y:13,z:4};
  Object.assign(held.player,{x:0,y:40,z:0,radius:1,facing:0,grounded:false,externalControl:{anchor,translation}});
  held.combat.playerReaction={group:17,frameTime:0,push:[1,0]};
  held.combat.step(dt);
  const placed=nativeExternalControlPosition(anchor,translation);
  assert.equal(placed.y,21);
  assert.equal(held.player.x,placed.x);assert.equal(held.player.y,placed.y);assert.equal(held.player.z,placed.z);
  assert.notEqual(held.player.x,0);assert.equal(held.player.grounded,false);
  assert.equal(held.combat.playerReaction.group,20);assert.equal(held.combat.playerReaction.frameTime,0);
  assert.equal(held.combat.events.some(e=>e.type==='player-recoil-landed'),false);
  const above=fixture({world,playerModel,spawn:[0,40,0]});
  above.combat.enemies=[];
  Object.assign(above.player,{x:0,y:40,z:0,radius:1,facing:0,grounded:false});
  above.combat.playerReaction={group:17,frameTime:0,push:[1,0]};
  above.combat.step(dt);
  assert.equal(above.player.y,30);assert.equal(above.player.grounded,false);
  assert.equal(above.combat.playerReaction.group,17);
  assert.equal(above.combat.events.some(e=>e.type==='player-recoil-landed'),false);
  motion.frameMovementParameters[source.first]=36;
  const low=fixture({world,playerModel,spawn:[0,40,0]});
  low.combat.enemies=[];
  Object.assign(low.player,{x:0,y:40,z:0,radius:1,facing:0,grounded:false});
  low.combat.playerReaction={group:17,frameTime:0,push:[1,0]};
  low.combat.step(dt);
  assert.equal(low.player.y,0);assert.equal(low.player.grounded,false);
  assert.equal(low.combat.playerReaction.group,20);assert.equal(low.combat.playerReaction.frameTime,0);
  assert.equal(low.combat.events.some(e=>e.type==='player-recoil-landed'),false);
});

test('stationary NPC contact in a FLU pocket uses body escape and keeps floor support',()=>{
  const world=platformWorld(40);
  const pocket={kind:2,height:80,translation:[0,0,0],bounds:[-2,2,-1,1,-2,2],planes:[[1,0,0,-2],[-1,0,0,-2],[0,0,1,-2],[0,0,-1,-2]]};
  world.volumes.push(pocket);
  const {player,combat,enemy}=fixture({world,spawn:[0,40,0]});
  Object.assign(player,{x:0,y:40,z:0,grounded:true});
  Object.assign(enemy,{x:0,y:40,z:0});
  assert.equal(combat.playerBodyQuery(0,40,0,40)?.type,4);

  combat.stepPlayer({},1/SETTINGS.updatesPerSecond);

  assert.ok(Math.abs(Math.hypot(player.x,player.z)-20)<1e-5);
  assert.equal(player.y,40);
  assert.equal(player.grounded,true);
  assert.equal(combat.events.at(-1).type,'player-body-escape');
});

test('equal-height OBJ and FLU contacts allow walking away from an existing NPC overlap',()=>{
  const world=platformWorld(40);
  world.volumes.push({...world.volumes[0],kind:2});
  const {combat,enemy,player}=fixture({world,spawn:[0,40,0]});
  Object.assign(enemy,{x:0,y:40,z:0});
  Object.assign(player,{x:30,y:40,z:0,grounded:true});

  combat.stepPlayer({right:true},1/SETTINGS.updatesPerSecond);

  assert.ok(player.x>30);
  assert.equal(player.y,40);
  assert.equal(player.grounded,true);
  assert.equal(combat.playerBodyContact(player.x,player.y,player.z),enemy);
});

test('Sector jump and recoil assign the OBJ top and recover early only with FLU type 3',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  const world=platformWorld(60);
  world.volumes.unshift({...world.volumes[0],kind:2,height:120});
  const motion={...hero.motion,frameMovementParameters:hero.motion.frameMovementParameters.slice(),nativeParameters:{...hero.motion.nativeParameters,50:10}};
  motion.frameMovementParameters[motion.groups[5].first]=-60;
  motion.frameMovementParameters[motion.groups[17].first]=-60;
  const playerModel={...hero,motion};

  for(const [fluTop,recovers] of [[120,true],[80,false]]){
    world.volumes[0].height=fluTop;
    for(const group of [5,17]){
      const {player,combat,enemy}=fixture({world,playerModel,spawn:[0,100,0]});
      Object.assign(player,{x:0,y:100,z:0,grounded:false});
      Object.assign(enemy,{x:20,y:40,z:0});
      assert.equal(combat.playerBodyQuery(10,100,0,40)?.type,3);
      if(group===5){
        Object.assign(player,{jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:0,baseY:100}});
        player.setGroup(group);
        combat.stepPlayer({right:true},dt);
        assert.equal(player.jumpFlight===null,recovers);
        assert.equal(player.group,recovers?0:5);
      }else{
        combat.playerReaction={group,frameTime:0,push:[1,0]};
        combat.stepLocalPlayerReaction(dt);
        assert.equal(combat.playerReaction.group,recovers?20:17);
      }
      assert.deepEqual([player.x,player.y,player.z],[0,60,0]);
      assert.equal(player.grounded,recovers);
    }
  }
});

test('Sector jump and recoil use the original proposal for mixed OBJ types 2 and 3',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  const world=platformWorld();
  const wall={kind:0,height:80,translation:[0,0,0],bounds:[7,13,-1,1,-2,2],planes:[[1,0,0,-13],[-1,0,0,7],[0,0,1,-2],[0,0,-1,-2]]};
  const flu={...wall,kind:2,height:80,bounds:[-3,13,-1,1,-2,2],planes:[[1,0,0,-13],[-1,0,0,-3],[0,0,1,-2],[0,0,-1,-2]]};
  world.volumes.splice(0,world.volumes.length,wall,flu);
  const motion={...hero.motion,frameMovementParameters:hero.motion.frameMovementParameters.slice(),nativeParameters:{...hero.motion.nativeParameters,42:10,50:10}};
  const playerModel={...hero,motion};

  for(const [objType,top,proposedY] of [[2,40,40],[3,80,30],[3,80,50]]){
    wall.height=top;
    flu.height=objType===2?40:90;
    assert.equal(nativeObjContact(world.volumes,10,0,40,proposedY,1)?.type,objType);
    assert.equal(nativeObjContact(world.volumes,0,0,40,proposedY,1),null);
    if(objType===3)assert.equal(world.blockedMove(0,0,10,0,40,1,false),true);
    for(const group of [5,17]){
      motion.frameMovementParameters[motion.groups[group].first]=proposedY-40;
      const {player,combat,enemy}=fixture({world,playerModel,spawn:[10,top,0]});
      Object.assign(player,{x:0,y:40,z:0,radius:1,speed:1000,grounded:false});
      Object.assign(enemy,{x:10,y:20,z:0});
      assert.ok(combat.playerBodyQuery(10,40,0,proposedY));
      if(group===5){
        Object.assign(player,{jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:0,baseY:40}});
        player.setGroup(group);
        combat.stepPlayer({right:true},dt);
        assert.ok(player.jumpFlight);
      }else{
        combat.playerReaction={group,frameTime:0,push:[1,0]};
        combat.stepLocalPlayerReaction(dt);
        assert.equal(combat.playerReaction.group,group);
      }
      assert.deepEqual([player.x,player.y,player.z],[0,proposedY,0]);
      assert.equal(player.grounded,false);
    }
  }
});

test('completed mixed OBJ type 3 recoil recovers only at or below the five-unit clamp',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  const world=platformWorld(80);
  world.volumes.push({...world.volumes[0],kind:2,height:90});
  const source=hero.motion.groups[17];
  const motion={...hero.motion,groups:{...hero.motion.groups,17:{...source,length:1}},
    frameMovementParameters:hero.motion.frameMovementParameters.slice(),nativeParameters:{...hero.motion.nativeParameters,50:10}};
  for(const [proposal,y,nextGroup] of [[5,0,20],[6,6,17]]){
    motion.frameMovementParameters[source.first]=40-proposal;
    const {player,combat,enemy}=fixture({world,playerModel:{...hero,motion},spawn:[0,80,0]});
    Object.assign(player,{x:0,y:40,z:0,grounded:false});
    Object.assign(enemy,{x:10,y:0,z:0});
    combat.playerReaction={group:17,frameTime:0,push:[1,0]};
    combat.stepLocalPlayerReaction(dt);
    assert.deepEqual([player.x,player.y,player.z],[0,y,0]);
    assert.equal(combat.playerReaction.group,nextGroup);
  }
});

test('mesh floor support alone does not imply native OBJ priority over an NPC-top escape',()=>{
  const world={...flat,ground:()=>50},{combat,enemy,player}=fixture({world,spawn:[0,100,0]}),dt=1/SETTINGS.updatesPerSecond,clip=hero.motion.groups[4];
  Object.assign(enemy,{x:0,y:0,z:0});Object.assign(player,{y:100,grounded:false,jumpGroup:4,jumpFlight:{group:4,age:(clip.length-1)*dt,baseY:0}});player.setGroup(4);
  combat.stepPlayer({},dt);
  assert.equal(player.y,100);assert.equal(player.grounded,false);assert.equal(combat.events.at(-1).type,'player-body-escape-blocked');
});

test('native swept geometry hits the animated body, respects facing, height and distance',()=>{
  const ganda=models.get('planet01_mon03');
  assert.ok(sweptAttackHit(hero,pose(0,0,7,4),ganda,pose(0,-120)));
  for(const target of [pose(0,120),pose(0,-700),pose(0,-120,0,0,0,500)])assert.equal(sweptAttackHit(hero,pose(0,0,7,4),ganda,target),false);
  // Same relative swing, translated and rotated through each eight-way facing.
  for(let i=0;i<8;i++){
    const angle=i*Math.PI/4,x=237,z=-830;
    assert.ok(sweptAttackHit(hero,pose(x,z,7,4,angle),ganda,pose(x-Math.sin(angle)*120,z-Math.cos(angle)*120,0,0,angle)));
  }
  assert.equal(sweptAttackHit(hero,pose(0,0,0,4),ganda,pose(0,-120)),false,'idle cannot damage');
  assert.equal(segmentTriangle([0,0,-1],[0,0,1],[-1,-1,0],[1,-1,0],[0,1,0]),true);
  assert.equal(segmentTriangle([0,0,-1],[0,0,0],[-1,-1,0],[1,-1,0],[0,1,0]),false,'native strict segment endpoints');
});

test('adjacent overlapping bodies still connect on an active melee marker',()=>{
  const ganda=models.get('planet01_mon03');
  for(const distance of [0,5,10,15])assert.equal(sweptAttackHit(ganda,pose(0,0,7,22),hero,pose(0,-distance)),true);
  assert.equal(sweptAttackHit(ganda,pose(0,0,7,22),hero,pose(0,-700)),false);
  assert.equal(sweptAttackHit(hero,pose(0,0,7,4),ganda,pose(0,0)),true);
  assert.equal(sweptAttackHit(hero,pose(0,0,0,0),ganda,pose(0,0)),false,'inactive marker cannot connect');
});

test('each starter and all melee enemy models have a working authored attack sweep',()=>{
  for(const model of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr')),...[...models.values()].filter(m=>m.source.includes('monster/'))]){
    let hit=false;
    for(let frame=1;frame<model.motion.groups[7].length&&!hit;frame++)
      for(const distance of [40,80,120,160])if(sweptAttackHit(model,pose(0,0,7,frame),hero,pose(0,-distance))){hit=true;break;}
    assert.ok(hit,model.source);
  }
});

test('damage jitter and solo life use recovered values, missing server stats are rejected',()=>{
  assert.equal(nativeDamage(7,()=>0),6);assert.equal(nativeDamage(7,()=>.5),7);
  assert.equal(nativeDamage(35,()=>0),34);assert.equal(nativeDamage(35,()=>.99),36);
  assert.equal(nativeDamage(0,()=>0),0);
  const {enemy}=fixture();assert.equal(enemy.maxHp,65);
  assert.throws(()=>new SectorCombat(sector,flat,new SectorSimulation(flat),{hp:1000},hero,models),/server combat stats/);
});

test('enemies acquire within detection range, approach, attack, and lose a distant target',()=>{
  const {combat,enemy,player,step}=fixture();enemy.z=-600;step({},30);assert.equal(enemy.engaged,false);assert.equal(enemy.z,-600);
  enemy.z=-350;step();assert.equal(enemy.engaged,true);assert.equal(enemy.state,'chase');assert.ok(enemy.z> -350);
  step({},60);assert.ok(combat.events.some(e=>e.type==='player-hit'));assert.ok(combat.hp<1000);
  player.z=2000;step({},100);assert.equal(enemy.engaged,false);assert.equal(enemy.state,'idle');
  assert.ok(combat.events.some(e=>e.type==='lost-target'));
});

test('enemy movement does not cross walls or missing ground',()=>{
  for(const world of [{ground:()=>0,blocked:(_x,z)=>z> -200},{ground:(_x,z)=>z> -200?-Infinity:0,blocked:()=>false}]){
    const {enemy,combat,step}=fixture();combat.world=world;enemy.z=-350;step({},120);assert.ok(enemy.z<= -200);
  }
});

test('original enemy attack marker deals damage once and misses distant bodies',()=>{
  const {combat,enemy,step}=fixture();step({},11);assert.equal(combat.hp,1000,'windup has no damage');
  step({},2);assert.equal(combat.hp,993);assert.equal(combat.damageTaken,7);
  step({},8);assert.equal(combat.hp,993,'active swing cannot repeat damage');
  const other=fixture();other.enemy.z=-600;other.combat.setAction(other.enemy,'attack',7);other.step({},25);assert.equal(other.combat.hp,1000);
});

test('front guard blocks while attacks from behind damage the player',()=>{
  const front=fixture();front.step({guard:true},23);assert.equal(front.combat.hp,999);assert.equal(front.combat.blocks,1);
  const back=fixture();back.player.facing=Math.PI;back.step({guard:true},23);assert.equal(back.combat.hp,993);assert.equal(back.combat.blocks,0);
});

test('guard checks three discrete incoming attack facings independently of enemy position',()=>{
  const {combat,enemy,player}=fixture();player.setGroup(28);
  for(let attack=0;attack<8;attack++)for(let guard=0;guard<8;guard++){
    enemy.facing=attack*Math.PI/4;player.facing=guard*Math.PI/4;
    const expected=[3,4,5].includes((guard-attack+8)%8);
    for(const [x,z]of [[0,-150],[0,150],[150,0],[-150,0]]){
      Object.assign(enemy,{x,z});assert.equal(combat.isGuarding(enemy),expected,`attack ${attack}, guard ${guard}, position ${x}/${z}`);
    }
  }
});

test('ordinary guard protection requires the grounded hold action, not entry or release',()=>{
  for(const group of [27,28,29]){
    const {combat,enemy,player}=fixture();player.setGroup(group);combat.hurtPlayer(enemy,7);
    assert.equal(combat.hp,group===28?999:993);assert.equal(combat.blocks,group===28?1:0);
    assert.equal(!!combat.playerReaction,group!==28);
  }
  const {combat,enemy,player}=fixture();player.setGroup(28);player.grounded=false;
  assert.equal(combat.isGuarding(enemy),false);
});

test('guard reduction uses integer per1000 arithmetic and raw incoming damage determines the life threshold',()=>{
  for(const [damage,reduction,expected]of [[7,800,1],[9,800,1],[4,800,0],[5,800,1],[7,0,7],[7,1000,0],[0,800,0]])assert.equal(nativeGuardDamage(damage,reduction),expected);
  for(const hp of [6,7,8]){
    const {combat,enemy,player}=fixture({hp,guardReduction:1000});player.setGroup(28);combat.hurtPlayer(enemy,7);
    assert.equal(combat.blocks,hp>7?1:0);assert.equal(combat.hp,hp>7?8:0);
    assert.equal(!!combat.playerReaction,hp<=7);assert.equal(combat.events.some(e=>e.type==='guard-break'),hp<=7);
  }
  for(const guardReduction of [undefined,-1,1001,NaN])assert.throws(()=>new SectorCombat(sector,flat,new SectorSimulation(flat),{hp:1000,attackMin:30,attackMax:35,guardReduction},hero,models),/server guard reduction/);
});

test('successive guards spend life until the unreduced hit is lethal, without a separate capacity recharge',()=>{
  const {combat,enemy,player,step}=fixture({hp:10});player.setGroup(28);combat.enemies=[];
  for(const hp of [9,8,7]){combat.hurtPlayer(enemy,7);assert.equal(combat.hp,hp);assert.equal(combat.playerReaction,null);}
  step({guard:true},100);assert.equal(combat.hp,7,'Holding guard does not regenerate life');
  combat.hurtPlayer(enemy,7);assert.equal(combat.hp,0);assert.equal(combat.blocks,3);assert.equal(combat.damageTaken,10);
  assert.equal(combat.playerReaction.group,17);assert.equal(player.guardImpactCounter,null);assert.equal(combat.guardEffectPulse,3);
});

test('the supplied room reduction of zero still blocks the reaction but applies full guard chip damage',()=>{
  const {combat,enemy,player}=fixture({guardReduction:0});player.setGroup(28);combat.hurtPlayer(enemy,7);
  assert.equal(combat.hp,993);assert.equal(combat.blocks,1);assert.equal(combat.playerReaction,null);
  assert.equal(player.group,28);assert.equal(player.guardImpactCounter,0);
  const event=combat.events.at(-1);assert.equal(event.type,'guard');assert.equal(event.damage,7);assert.equal(event.rawDamage,7);
});

test('a real authored guarded swing chips once per action and resets only the independent impact counter',()=>{
  const {combat,enemy,player}=fixture();player.setGroup(28);player.frameTime=8/SETTINGS.updatesPerSecond;
  const guardSounds=[];
  combat.onGuardSound=(model,pose)=>guardSounds.push([model,pose.group,pose.frameTime]);
  combat.setAction(enemy,'attack',7);let contact=-1;
  for(let frame=1;frame<enemy.model.motion.groups[7].length-1;frame++){
    enemy.frameTime=frame/SETTINGS.updatesPerSecond;
    if(enemy.model.motion.frameMetadata[enemy.model.motion.groups[7].first+frame][0]&&sweptAttackHit(enemy.model,enemy,hero,player)){contact=frame;break;}
  }
  assert.ok(contact>=0);const action=player.actionId,phase=player.frameTime;
  combat.step(1/SETTINGS.updatesPerSecond);assert.equal(combat.hp,999);assert.equal(combat.guardEffectPulse,1);
  assert.equal(player.actionId,action);assert.equal(player.frameTime,phase);assert.equal(player.guardImpactCounter,0);assert.equal(player.group,28);
  enemy.frameTime=contact/SETTINGS.updatesPerSecond;combat.step(1/SETTINGS.updatesPerSecond);
  assert.equal(combat.hp,999);assert.equal(combat.blocks,1);assert.equal(combat.guardEffectPulse,1);
  assert.deepEqual(guardSounds,[[combat.playerModel,28,phase]]);
});

test('all starter guards consume the four original signed impact samples along every defender facing',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(let direction=0;direction<8;direction++){
    const {combat,enemy,player}=fixture({playerModel,guardReduction:1000});combat.enemies=[];
    player.setGroup(28);player.frameTime=8*dt;player.facing=direction*Math.PI/4;player.speed=10000;enemy.facing=(direction+4)%8*Math.PI/4;
    const phase=player.frameTime,action=player.actionId;combat.hurtPlayer(enemy,7);let total=0;
    for(let tick=0;tick<4;tick++){
      total+=[-6.666666507720947,-3.999999761581421,-2.6666665077209473,-1.3333332538604736][tick];
      combat.stepPlayer({guard:true},dt);
      assert.ok(Math.abs(player.x+Math.sin(player.facing)*total)<1e-5);assert.ok(Math.abs(player.z+Math.cos(player.facing)*total)<1e-5);
      assert.equal(player.y,0);assert.equal(player.actionId,action);
    }
    assert.equal(player.guardImpactCounter,null);assert.ok(Math.abs(player.frameTime-phase-4*dt)<1e-10);
    const end=[player.x,player.z];for(let tick=0;tick<10;tick++)combat.stepPlayer({guard:true},dt);
    assert.deepEqual([player.x,player.z],end);assert.equal(combat.hp,1000);
  }
});

test('another block restarts impact motion without rewinding guard animation and release stops its pending travel',()=>{
  const {combat,enemy,player}=fixture({guardReduction:1000}),dt=1/SETTINGS.updatesPerSecond;combat.enemies=[];
  player.setGroup(28);combat.hurtPlayer(enemy,7);combat.stepPlayer({guard:true},dt);combat.stepPlayer({guard:true},dt);
  const position=player.z,phase=player.frameTime;combat.hurtPlayer(enemy,7);assert.equal(player.frameTime,phase);assert.equal(player.guardImpactCounter,0);
  combat.stepPlayer({guard:true},dt);assert.ok(Math.abs(player.z-position-6.666666507720947)<1e-6);
  const stopped=player.z;combat.stepPlayer({},dt);for(let tick=0;tick<20;tick++)combat.stepPlayer({},dt);
  assert.equal(player.z,stopped);assert.equal(player.group,0);combat.restart();assert.equal(player.guardImpactCounter,null);assert.equal(combat.guardEffectPulse,0);
});

test('terrain and actor blocking consume guard impact samples without a delayed burst after the obstacle clears',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const actor of [false,true]){
    let wall=!actor;const {combat,enemy,player}=fixture({guardReduction:1000,world:{...flat,blocked:()=>wall}});
    player.setGroup(28);combat.hurtPlayer(enemy,7);
    if(actor){const obstacle={...enemy,id:127,z:80};combat.enemies=[obstacle];}else combat.enemies=[];
    for(let tick=0;tick<4;tick++)combat.stepPlayer({guard:true},dt);
    assert.equal(player.z,0);assert.equal(player.guardImpactCounter,null);wall=false;combat.enemies=[];
    for(let tick=0;tick<10;tick++)combat.stepPlayer({guard:true},dt);assert.equal(player.z,0);
  }
});

test('unblockable and flagged special hit classes bypass guard reduction and select a real hit reaction',()=>{
  for(const special of [false,true]){
    const {combat,enemy,player}=fixture({guardReduction:1000});player.setGroup(28);
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,impactType:special?0:3,guardBypassFlags:special?[1,0,0,0,0]:[0,0,0,0,0]}};
    enemy.group=special?31:10;combat.hurtPlayer(enemy,7);
    assert.equal(combat.hp,993);assert.equal(combat.blocks,0);assert.equal(player.guardImpactCounter,null);
    assert.equal(combat.playerReaction.group,special?17:18);assert.ok(combat.events.some(e=>e.type==='guard-bypassed'));
  }
});

test('a bypassed surviving ground punch uses the source flinch clips and returns directly to control',()=>{
  for(const [roll,group]of [[0,16],[.999,15]]){
    const {combat,enemy,player,step}=fixture({guardReduction:1000});player.setGroup(28);enemy.group=7;
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,impactType:3}};combat.random=()=>roll;
    combat.hurtPlayer(enemy,7);combat.enemies=[];assert.equal(combat.playerReaction.group,group);assert.equal(combat.hp,993);
    step({},hero.motion.groups[group].length-1);assert.equal(combat.playerReaction.group,group);assert.equal(combat.canControl,false);
    step();assert.equal(combat.playerReaction,null);assert.equal(combat.canControl,true);assert.equal(combat.recoveryProtected,false);
  }
});

test('lethal guard failures retain each native impact reaction through down and death',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const [impact,group]of [[0,17],[1,18],[2,19],[3,18],[4,18],[5,26],[6,41]]){
    const {combat,enemy,player}=fixture({hp:7,guardReduction:1000});player.setGroup(28);
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,impactType:impact}};enemy.group=10;
    combat.hurtPlayer(enemy,7);combat.enemies=[];
    assert.equal(combat.hp,0);assert.equal(combat.blocks,0);assert.equal(combat.playerReaction.group,group);assert.equal(combat.canControl,false);
    let down=false;for(let tick=0;tick<250&&!combat.defeatReady;tick++){combat.step(dt);down||=combat.playerReaction.group===20;assert.ok(Number.isFinite(player.y));}
    assert.equal(down,true);assert.equal(combat.defeatReady,true);assert.equal(combat.playerReaction.group,22);
  }
});

test('surviving player ground punches select both original flinches and recover without knockdown protection',()=>{
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(const group of [7,8,9])for(const [roll,reaction]of [[0,16],[.999,15]]){
    const {combat,enemy,player,step}=fixture({playerModel});enemy.group=group;combat.random=()=>roll;combat.enemies=[];
    player.setGroup(7);player.frameTime=4/SETTINGS.updatesPerSecond;player.actionDirection=[1,0];player.queuedAttack={direction:[1,0]};
    combat.hurtPlayer(enemy,7);assert.equal(combat.hp,993);assert.equal(combat.playerReaction.group,reaction);assert.equal(combat.playerHitCounts.get(enemy.id),1);
    assert.equal(player.queuedAttack,null);assert.deepEqual(player.actionDirection,[0,0]);assert.equal(combat.canControl,false);
    const position=[player.x,player.y,player.z];step({attack:true,jump:true,right:true},playerModel.motion.groups[reaction].length-1);
    assert.equal(combat.playerReaction.group,reaction);assert.deepEqual([player.x,player.y,player.z],position);
    step();assert.equal(combat.playerReaction,null);assert.equal(combat.canControl,true);assert.equal(combat.recoveryProtected,false);
    assert.equal(combat.playerHitCounts.get(enemy.id),1,'Finishing a flinch retains the enemy-specific count');
    step({attack:true});assert.equal(player.group,7);assert.equal(combat.damageDealt,0);
  }
});

test('light hits on airborne or lethal players and non-light attacks use the script impact class',()=>{
  const reactions=[17,18,19,18,18,26,41];
  for(const [impact,reaction]of reactions.entries())for(const mode of ['air','lethal','strong']){
    const {combat,enemy,player}=fixture({hp:mode==='lethal'?7:1000});
    enemy.group=mode==='strong'?10:7;enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,impactType:impact}};
    if(mode==='air'){player.setGroup(12);player.grounded=false;player.y=120;player.jumpFlight={group:5,age:.3,baseY:0};}
    combat.hurtPlayer(enemy,7);assert.equal(combat.playerReaction.group,reaction,`${mode}, impact ${impact}`);
    assert.equal(combat.hp,mode==='lethal'?0:993);assert.equal(player.jumpFlight,null);assert.equal(combat.playerHitCounts.size,0);
    assert.equal(combat.events.find(e=>e.type==='player-hit').reaction,reaction);
  }
  // Action classification, rather than a browser floor boolean, selects this branch.
  for(const targetGroup of [4,5,6,11,12,13,76]){
    const {combat,enemy,player}=fixture();enemy.group=8;player.setGroup(targetGroup);player.grounded=true;
    combat.hurtPlayer(enemy,7);assert.equal(combat.playerReaction.group,17);
  }
});

test('the sixth light hit escalates per enemy and knockdown clears every enemy count',()=>{
  const {combat,enemy,step}=fixture();combat.enemies=[];
  const other={...enemy,id:999,group:7};enemy.group=7;
  for(let hit=1;hit<=5;hit++){
    combat.setAction(enemy,'attack',[7,8,9][(hit-1)%3]);combat.hurtPlayer(enemy,7);
    assert.equal(combat.playerReaction.group,15);assert.equal(combat.playerHitCounts.get(enemy.id),hit);
    step({},hero.motion.groups[15].length);combat.setAction(enemy,'idle',0);
    step({},40);assert.equal(combat.playerHitCounts.get(enemy.id),hit,'Idle and elapsed time do not invent a counter reset');
  }
  combat.hurtPlayer(other,7);assert.equal(combat.playerReaction.group,15);assert.equal(combat.playerHitCounts.get(other.id),1);
  enemy.group=7;combat.hurtPlayer(enemy,7);assert.equal(combat.playerReaction.group,17);assert.equal(combat.playerHitCounts.size,0);
  const hit=combat.events.findLast(e=>e.type==='player-hit');assert.equal(hit.hitCount,6);assert.equal(hit.reaction,17);
  for(let tick=0;tick<200&&!combat.canControl;tick++)step();assert.equal(combat.canControl,true);
  step({},46);combat.hurtPlayer(enemy,7);assert.equal(combat.playerReaction.group,15);assert.equal(combat.playerHitCounts.get(enemy.id),1);
  combat.restart();assert.equal(combat.playerHitCounts.size,0);
});

test('successful guard resets only its attacker counter and protected hits leave counters unchanged',()=>{
  const {combat,enemy,player,step}=fixture({guardReduction:1000});combat.enemies=[];enemy.group=7;
  const other={...enemy,id:999};
  for(let hit=0;hit<4;hit++)combat.hurtPlayer(enemy,7);
  combat.hurtPlayer(other,7);step({},hero.motion.groups[15].length);
  assert.equal(combat.playerHitCounts.get(enemy.id),4);assert.equal(combat.playerHitCounts.get(other.id),1);
  player.setGroup(28);combat.hurtPlayer(enemy,7);assert.equal(combat.playerHitCounts.get(enemy.id),0);assert.equal(combat.playerHitCounts.get(other.id),1);
  player.setGroup(0);combat.playerProtectionUntil=combat.time+1;
  combat.hurtPlayer(other,7);assert.equal(combat.playerHitCounts.get(other.id),1);assert.equal(combat.playerReaction,null);
  combat.playerProtectionUntil=0;combat.hurtPlayer(enemy,7);assert.equal(combat.playerReaction.group,15);assert.equal(combat.playerHitCounts.get(enemy.id),1);
});

test('ordinary player recoil follows the reversed attack heading independently of actor positions',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(let direction=0;direction<8;direction++)for(const [x,z]of [[1000,200],[-700,-500]]){
    const {combat,enemy,player}=fixture();Object.assign(enemy,{x,z,facing:direction*Math.PI/4,group:10});
    combat.hurtPlayer(enemy,7);combat.enemies=[];
    const incoming=(direction+4)%8;assert.equal(nativeFacingDirection(-Math.sin(player.facing),-Math.cos(player.facing)),incoming);
    combat.step(dt);const distance=hero.motion.nativeParameters['50'];
    assert.ok(Math.abs(player.x-Math.sin(player.facing)*distance)<1e-5);assert.ok(Math.abs(player.z-Math.cos(player.facing)*distance)<1e-5);
    assert.equal(combat.playerReaction.group,17,'Group10 uses impact0 here, not an invented heavy reaction');
  }
});

test('real authored enemy combo stages can interrupt player flinch once per action',()=>{
  const {combat,enemy,player,step}=fixture();let expected=1000;
  for(const group of [7,8,9]){
    combat.setAction(enemy,'attack',group);let contact=-1;
    for(const distance of [80,120,150]){
      enemy.z=-distance;
      for(let frame=1;frame<enemy.model.motion.groups[group].length-1;frame++){
        enemy.frameTime=frame/SETTINGS.updatesPerSecond;
        if(enemy.model.motion.frameMetadata[enemy.model.motion.groups[group].first+frame][0]&&sweptAttackHit(enemy.model,enemy,hero,combat.playerPose)){contact=frame;break;}
      }
      if(contact>=0)break;
    }
    assert.ok(contact>=0,`group ${group} contacts the actual current player pose`);
    combat.step(1/SETTINGS.updatesPerSecond);expected-=7;
    assert.equal(combat.hp,expected);assert.equal(combat.playerReaction.group,15);assert.equal(combat.events.findLast(e=>e.type==='player-hit').hitCount,group-6);
    enemy.frameTime=contact/SETTINGS.updatesPerSecond;combat.step(1/SETTINGS.updatesPerSecond);assert.equal(combat.hp,expected);
    // Keep the victim in a real flinch pose when the next authored action hits.
    assert.equal(combat.recoveryProtected,false);assert.equal(player.jumpFlight,null);
  }
  enemy.active=false;step({},hero.motion.groups[15].length);assert.equal(combat.playerReaction,null);assert.equal(combat.hp,979);
});

test('ordinary finisher critical chance uses a strict per1000 roll after damage jitter and truncates the1.5 multiplier',()=>{
  for(const [criticalChance,roll,critical]of [[333,.332999,true],[333,.333,false],[0,0,false],[1,0,true],[999,.999,false],[1000,.999,true],[-1,0,false],[1200,.999,true]]){
    const {combat,enemy,player}=fixture({criticalChance});player.setGroup(10);
    const randoms=[.5,roll];let calls=0;combat.random=()=>{assert.ok(calls<randoms.length);return randoms[calls++];};
    combat.strikeEnemy(enemy);assert.equal(calls,2);assert.equal(enemy.hp,65-(critical?52:35));
    const event=combat.events.find(e=>e.type==='enemy-hit');assert.equal(event.damage,critical?52:35);assert.equal(event.critical,critical);assert.equal(event.reaction,critical?19:17);
    assert.equal(combat.damageDealt,event.damage);
  }
  const f=fixture({attackMax:31,criticalChance:1000});f.player.setGroup(10);f.combat.random=()=>0;
  f.combat.strikeEnemy(f.enemy);assert.equal(f.combat.events.find(e=>e.type==='enemy-hit').damage,45,'Jitter31→30 precedes1.5 multiplication');
});

test('other ordinary punches, jumping attacks and running attacks never roll finisher critical chance',()=>{
  for(const group of [7,8,9,11,12,13,14]){
    const {combat,enemy,player}=fixture({criticalChance:1000});player.setGroup(group);let calls=0;combat.random=()=>{calls++;return .5;};
    combat.strikeEnemy(enemy);const event=combat.events.find(e=>e.type==='enemy-hit');
    assert.equal(event.damage,group<=9?30:35);assert.equal(event.critical,false);assert.equal(event.reaction,group<=9?15:17);
    assert.equal(calls,group<=9?2:1,'Light flinch has its own random choice; air/run attacks consume only damage variation');
  }
  for(const criticalChance of [NaN,Infinity,1.5,-32769,32768])assert.throws(()=>fixture({criticalChance}),/server critical chance/);
  const f=fixture();delete f.combat.character.criticalChance;f.player.setGroup(10);f.combat.strikeEnemy(f.enemy);
  assert.equal(f.enemy.group,17,'An older character snapshot disables critical chance in compatibility mode');
});

test('critical and normal finishers keep their own original recoil clips through recovery and death',()=>{
  for(const critical of [false,true])for(const lethal of [false,true]){
    const {combat,enemy,player,step}=fixture({criticalChance:critical?1000:0});player.setGroup(10);enemy.hp=lethal?35:65;enemy.z=-1000;
    combat.strikeEnemy(enemy);const group=critical?19:17;
    assert.equal(enemy.group,group);assert.equal(enemy.state,lethal?'dying':'hurt');assert.equal(enemy.recoil.baseY,0);
    step({},enemy.model.motion.groups[group].length);assert.equal(enemy.group,lethal?22:20);
    if(lethal){step({},enemy.model.motion.groups[22].length);assert.equal(enemy.state,'dead');}
    else{step({},enemy.model.motion.groups[20].length+enemy.model.motion.groups[21].length);assert.equal(enemy.group,0);assert.equal(enemy.state,'idle');}
    assert.equal(combat.events.filter(e=>e.type==='enemy-died').length,lethal?1:0);
  }
});

test('each target rolls its own critical result and the next hit cannot inherit an earlier critical flag',()=>{
  const {combat,enemy,player}=fixture({criticalChance:500});player.setGroup(10);
  const other={...enemy,id:999,hits:new Set()},randoms=[.5,.1,.5,.9];let calls=0;combat.random=()=>randoms[calls++];
  combat.strikeEnemy(enemy);combat.strikeEnemy(other);
  assert.equal(calls,4);assert.equal(enemy.hp,13);assert.equal(enemy.group,19);assert.equal(other.hp,30);assert.equal(other.group,17);
  assert.deepEqual(combat.events.filter(e=>e.type==='enemy-hit').map(e=>[e.id,e.damage,e.critical]),[[enemy.id,52,true],[999,35,false]]);
});

test('actual finisher sweeps resolve critical damage only once per target and action',()=>{
  for(const critical of [false,true]){
    const {combat,enemy,player}=fixture({criticalChance:critical?1000:0});
    player.setGroup(10);enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    let frame=-1;
    for(const distance of [80,120,150]){
      enemy.z=-distance;
      for(let tick=1;tick<hero.motion.groups[10].length-1;tick++){
        player.frameTime=tick/SETTINGS.updatesPerSecond;
        if(hero.motion.frameMetadata[hero.motion.groups[10].first+tick][0]&&sweptAttackHit(hero,player,enemy.model,enemy)){frame=tick;break;}
      }
      if(frame>=0)break;
    }
    assert.ok(frame>=0);let calls=0;combat.random=()=>{calls++;return .5;};
    combat.step(1/SETTINGS.updatesPerSecond);assert.equal(enemy.hp,critical?13:30);assert.equal(calls,2);
    // Allow the hit state so the action-dedup set, rather than recovery
    // filtering, must prevent another critical roll on the same authored hit.
    combat.setAction(enemy,'idle',0);enemy.x=0;enemy.z=-120;enemy.y=0;enemy.recoil=null;player.frameTime=frame/SETTINGS.updatesPerSecond;
    combat.step(1/SETTINGS.updatesPerSecond);assert.equal(enemy.hp,critical?13:30);assert.equal(calls,2);
    assert.equal(combat.events.filter(e=>e.type==='enemy-hit').length,1);
  }
});

test('enemy recoil captures the reversed attacker heading for every facing independently of positional lines',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(let direction=0;direction<8;direction++)for(const critical of [false,true])for(const [x,z]of [[500,300],[-400,-700]]){
    const {combat,enemy,player}=fixture();Object.assign(enemy,{x,z});player.facing=direction*Math.PI/4;player.setGroup(10);
    combat.hurtEnemy(enemy,1,critical);const incoming=(direction+4)%8;
    assert.equal(nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing)),incoming);
    const distance=enemy.model.motion.nativeParameters[critical?'58':'50'];combat.step(dt);
    assert.ok(Math.abs(enemy.x-x-Math.sin(enemy.facing)*distance)<1e-5);assert.ok(Math.abs(enemy.z-z-Math.cos(enemy.facing)*distance)<1e-5);
    assert.equal(enemy.group,critical?19:17);assert.equal(enemy.flight,null);
  }
});

test('enemy attack-heading recoil still refuses terrain movement while keeping its source height curve',()=>{
  for(const critical of [false,true]){
    const {combat,enemy,player,step}=fixture({world:{...flat,blocked:()=>true}});player.setGroup(10);player.facing=Math.PI/2;
    const position=[enemy.x,enemy.z];combat.hurtEnemy(enemy,1,critical);step({},3);
    assert.deepEqual([enemy.x,enemy.z],position);const clip=enemy.model.motion.groups[critical?19:17];
    assert.equal(enemy.y,Math.fround(enemy.model.motion.frameMovementParameters[clip.first+2]));
  }
});

test('native damage immunity rejects exactly1 independently of solid-body collision',()=>{
  const {combat,enemy}=fixture();
  for(const damageImmunity of [0,1,2,-1])for(const bodyCollision of [false,true]){
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,damageImmunity,bodyCollision}};
    assert.equal(combat.canStrikeEnemy(enemy),damageImmunity!==1);
    assert.equal(combat.playerBodyContact(0,0,enemy.z),bodyCollision?enemy:null);
  }
  if(defenseRecords){
    const immune=defenseRecords.find(r=>r.id===95);assert.equal(immune.name,'Michelangelo');
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,...immune,bodyCollision:true}};
    assert.equal(combat.canStrikeEnemy(enemy),false);assert.equal(combat.playerBodyContact(0,0,enemy.z),enemy);
  }
});

test('script recovery exceptions apply to native reaction groups17..21 while death always rejects a hit',()=>{
  const {combat,enemy}=fixture();
  for(const hitDuringRecovery of [0,1,-1])for(const group of [0,7,15,16,17,18,19,20,21,22,26]){
    enemy.group=group;enemy.state='idle';enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,hitDuringRecovery}};
    assert.equal(combat.canStrikeEnemy(enemy),group!==22&&(![17,18,19,20,21].includes(group)||hitDuringRecovery!==0));
  }
  enemy.group=0;enemy.state='hurt';assert.equal(combat.canStrikeEnemy(enemy),true,'The native action ID determines the gate, not a browser state label');
  enemy.hp=0;assert.equal(combat.canStrikeEnemy(enemy),false);enemy.hp=65;enemy.active=false;assert.equal(combat.canStrikeEnemy(enemy),false);
});

test('all eight directional immunity fields use the native relative heading table independently of positions',()=>{
  const {combat,enemy,player}=fixture();
  for(const [slot,offset]of [6,5,4,3,2,1,0,7].entries())for(let attacker=0;attacker<8;attacker++)for(let defender=0;defender<8;defender++){
    player.facing=attacker*Math.PI/4;enemy.facing=defender*Math.PI/4;
    for(const value of [1,-1,2]){
      const flags=Array(8).fill(0);flags[slot]=value;enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,hitImmunityDirections:flags}};
      for(const [x,z]of [[0,-150],[500,200],[-700,-300]]){
        Object.assign(enemy,{x,z});assert.equal(combat.canStrikeEnemy(enemy),defender!==(attacker+offset)%8,`field${slot+72}, attacker${attacker}, defender${defender}`);
      }
    }
  }
});

test('original later-monster directional masks retain their authored protection and combine with recovery gates',t=>{
  if(!defenseRecords)return t.skip('RE defense evidence not bundled');
  const {combat,enemy,player}=fixture();
  for(const [id,blocked]of [[116,[0,1,2]],[198,[0,1,2]],[212,[0,1,2,3]],[261,[0,1,2,3]]]){
    const record=defenseRecords.find(r=>r.id===id);assert.ok(record);assert.equal(record.hitDuringRecovery,1);
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,...record}};enemy.group=20;
    for(let attack=0;attack<8;attack++)for(let relative=0;relative<8;relative++){
      player.facing=attack*Math.PI/4;enemy.facing=(attack+relative)%8*Math.PI/4;
      assert.equal(combat.canStrikeEnemy(enemy),!blocked.includes(relative),`${record.name}, relative${relative}`);
    }
    enemy.group=22;assert.equal(combat.canStrikeEnemy(enemy),false,'A recovery exception never permits the death clip');
  }
});

test('immune and direction-protected contacts consume no damage roll or target hit marker, and can open during the same action',()=>{
  const dt=1/SETTINGS.updatesPerSecond;
  for(const directional of [false,true]){
    const f=fixture({criticalChance:1000}),{combat,enemy,player}=f;
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,damageImmunity:directional?0:1,hitImmunityDirections:directional?[0,0,1,0,0,0,0,0]:Array(8).fill(0)}};
    prepareDefenseContact(f,10);const action=player.actionId;let calls=0;combat.random=()=>{calls++;return .5;};
    combat.step(dt);assert.equal(enemy.hp,65);assert.equal(calls,0);assert.equal(combat.playerHits.has(enemy.id),false);assert.equal(combat.damageDealt,0);
    assert.equal(combat.events.some(e=>e.type==='enemy-hit'),false);
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,damageImmunity:0,hitImmunityDirections:Array(8).fill(0)}};
    prepareDefenseContact(f,10);assert.equal(player.actionId,action);combat.step(dt);
    assert.equal(enemy.hp,13);assert.equal(calls,2);assert.equal(combat.playerHits.has(enemy.id),true);assert.equal(combat.damageDealt,52);
  }
});

test('a real authored swing can interrupt an enabled down-state target but its action still cannot hit twice',()=>{
  const f=fixture(),{combat,enemy,player}=f,dt=1/SETTINGS.updatesPerSecond;
  combat.setAction(enemy,'knockdown',20);enemy.recoil=null;prepareDefenseContact(f);
  combat.step(dt);assert.equal(enemy.hp,65);assert.equal(combat.playerHits.has(enemy.id),false);
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,hitDuringRecovery:1}};
  prepareDefenseContact(f);const action=player.actionId;combat.step(dt);
  assert.equal(enemy.hp,35);assert.equal(enemy.state,'flinch');assert.equal(enemy.group,15);assert.equal(enemy.recoil,null);
  combat.setAction(enemy,'knockdown',20);prepareDefenseContact(f);assert.equal(player.actionId,action);combat.step(dt);
  assert.equal(enemy.hp,35);assert.equal(combat.events.filter(e=>e.type==='enemy-hit').length,1);
});

test('one defended target does not prevent a different target from receiving the same authored swing',()=>{
  const f=fixture(),{combat,enemy}=f,dt=1/SETTINGS.updatesPerSecond;prepareDefenseContact(f,10);
  const other={...enemy,id:999,hits:new Set(),definition:{...enemy.definition,combat:{...enemy.definition.combat,damageImmunity:0}}};
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,damageImmunity:1}};combat.enemies.push(other);
  combat.step(dt);assert.equal(enemy.hp,65);assert.equal(other.hp,30);assert.deepEqual([...combat.playerHits],[999]);
  assert.deepEqual(combat.events.filter(e=>e.type==='enemy-hit').map(e=>e.id),[999]);
});

test('general NPC hits roll signed evasion per1000 with a strict threshold before taking any damage',()=>{
  for(const [evade,roll,success]of [[333,.332999,true],[333,.333,false],[0,0,false],[1,0,true],[1000,.999,true],[-1,0,false],[1200,.999,true]]){
    const {combat,enemy}=fixture({evade});enemy.group=10;let calls=0;combat.random=()=>{calls++;return roll;};
    combat.hurtPlayer(enemy,7);assert.equal(calls,1);assert.equal(combat.hp,success?1000:993);assert.equal(combat.damageTaken,success?0:7);
    assert.equal(combat.playerPose.group,success?36:17);assert.equal(combat.blocks,0);
    assert.equal(combat.events.some(e=>e.type==='player-evade'),success);assert.equal(combat.events.some(e=>e.type==='player-hit'),!success);
  }
  for(const evade of [NaN,Infinity,1.5,-32769,32768])assert.throws(()=>fixture({evade}),/server evasion stat/);
});

test('first-five light hits, lethal light hits and front guard capacity failures cannot roll evasion',()=>{
  for(const group of [7,8,9])for(const lethal of [false,true]){
    const {combat,enemy}=fixture({evade:1000,hp:lethal?7:1000});enemy.group=group;let calls=0;combat.random=()=>{calls++;return .5;};
    combat.hurtPlayer(enemy,7);assert.equal(combat.hp,lethal?0:993);assert.equal(combat.playerPose.group,lethal?17:15);assert.equal(calls,lethal?0:1,'Only the surviving light flinch consumes randomness');
  }
  const {combat,enemy,player}=fixture({evade:1000,hp:7});enemy.group=10;player.setGroup(28);combat.random=()=>assert.fail('A front guard failure does not roll evasion');
  combat.hurtPlayer(enemy,7);assert.equal(combat.hp,0);assert.equal(combat.playerPose.group,17);assert.ok(combat.events.some(e=>e.type==='guard-break'));
});

test('the sixth light hit can evade and clears only its attacker accumulated count',()=>{
  const {combat,enemy,step}=fixture({evade:1000});combat.enemies=[];enemy.group=7;const other={...enemy,id:999};
  combat.hurtPlayer(other,7);step({},hero.motion.groups[15].length);
  for(let hit=1;hit<=5;hit++){combat.hurtPlayer(enemy,7);assert.equal(combat.playerPose.group,15);step({},hero.motion.groups[15].length);}
  assert.equal(combat.hp,958);combat.hurtPlayer(enemy,7);assert.equal(combat.hp,958);assert.equal(combat.playerPose.group,36);
  assert.equal(combat.playerHitCounts.get(enemy.id),0);assert.equal(combat.playerHitCounts.get(other.id),1);
  const event=combat.events.at(-1);assert.equal(event.type,'player-evade');assert.equal(event.hitCount,6);assert.equal(event.avoidedDamage,7);
});

test('ordinary guard bypass can evade while a flagged special bypass cannot',()=>{
  for(const flagged of [false,true]){
    const {combat,enemy,player}=fixture({evade:1000});player.setGroup(28);enemy.group=flagged?31:10;
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,impactType:flagged?0:3,guardBypassFlags:flagged?[1,0,0,0,0]:[0,0,0,0,0]}};
    let calls=0;combat.random=()=>{calls++;return .5;};combat.hurtPlayer(enemy,7);
    assert.equal(combat.hp,flagged?993:1000);assert.equal(combat.playerPose.group,flagged?17:36);assert.equal(calls,flagged?0:1);
  }
  const {combat,enemy}=fixture({evade:1000});enemy.group=10;combat.hurtPlayer(enemy,10000);
  assert.equal(combat.hp,1000,'Eligible lethal general damage can be evaded');assert.equal(combat.dead,false);assert.equal(combat.events.some(e=>e.type==='player-died'),false);
});

test('all starters complete the original twenty-frame evasion directly into control with no get-up protection',()=>{
  for(const playerModel of [hero,decodeCombatMotion(data('sector-az')),decodeCombatMotion(data('sector-gr'))])for(const airborne of [false,true]){
    const {combat,enemy,player,step}=fixture({playerModel,evade:1000});combat.enemies=[];enemy.group=10;
    player.setGroup(airborne?12:7);player.queuedAttack={direction:[1,0]};player.actionDirection=[1,0];
    if(airborne){player.y=120;player.grounded=false;player.jumpFlight={group:5,age:.3,baseY:0};}
    const y=player.y;combat.hurtPlayer(enemy,7);
    assert.equal(playerModel.motion.groups[36].length,20);assert.equal(combat.canControl,false);assert.equal(player.jumpFlight,null);assert.equal(player.queuedAttack,null);assert.deepEqual(player.actionDirection,[0,0]);
    step({right:true,jump:true,attack:true},19);assert.equal(combat.playerPose.group,36);assert.equal(combat.canControl,false);
    assert.deepEqual([player.x,player.y,player.z],[0,y,0]);step();assert.equal(combat.playerReaction,null);assert.equal(combat.canControl,true);assert.equal(combat.recoveryProtected,false);assert.equal(player.frameTime,0);
    step({guard:true});if(!airborne)assert.equal(player.group,28);
    combat.restart();assert.equal(combat.playerReaction,null);assert.equal(combat.playerHitCounts.size,0);
  }
});

test('ordinary hits during evasion leave HP and pose clocks intact, without adding later invulnerability',()=>{
  const {combat,enemy,step}=fixture({evade:1000});enemy.group=10;combat.enemies=[];combat.hurtPlayer(enemy,7);step({},5);
  const phase=combat.playerReaction.frameTime;let calls=0;combat.random=()=>{calls++;return .5;};
  combat.hurtPlayer(enemy,7);assert.equal(combat.hp,1000);assert.equal(combat.playerReaction.frameTime,phase);assert.equal(calls,0);assert.equal(combat.playerHitCounts.get(enemy.id),0);
  step({},15);assert.equal(combat.playerReaction,null);assert.equal(combat.recoveryProtected,false);
  combat.character.evade=0;combat.hurtPlayer(enemy,7);assert.equal(combat.hp,993);assert.equal(calls,1);assert.equal(combat.playerPose.group,17);
});

test('a real authored NPC general attack triggers evasion once and cannot apply damage through the evade pose',()=>{
  const {combat,enemy,player}=fixture({evade:1000});combat.setAction(enemy,'attack',10);let contact=-1;
  for(const distance of [40,80,120,150]){
    enemy.z=-distance;
    for(let frame=1;frame<enemy.model.motion.groups[10].length-1;frame++){
      enemy.frameTime=frame/SETTINGS.updatesPerSecond;
      if(enemy.model.motion.frameMetadata[enemy.model.motion.groups[10].first+frame][0]&&sweptAttackHit(enemy.model,enemy,hero,player)){contact=frame;break;}
    }
    if(contact>=0)break;
  }
  assert.ok(contact>=0);combat.step(1/SETTINGS.updatesPerSecond);assert.equal(combat.hp,1000);assert.equal(combat.playerPose.group,36);
  assert.equal(combat.events.filter(e=>e.type==='player-evade').length,1);enemy.frameTime=contact/SETTINGS.updatesPerSecond;combat.step(1/SETTINGS.updatesPerSecond);
  assert.equal(combat.hp,1000);assert.equal(combat.events.filter(e=>e.type==='player-evade').length,1);
});

test('real critical and evasion events feed their native labels once and retry clears the feedback state',()=>{
  const {combat,enemy,player}=fixture({criticalChance:1000,evade:1000});
  const timeline=new CombatLabelTimeline(data('combat-labels'));
  player.setGroup(10);combat.strikeEnemy(enemy);timeline.step(combat.events);
  assert.deepEqual(timeline.instances,[{id:combat.events.find(e=>e.type==='enemy-hit').eventId,code:3,frame:0}]);
  enemy.group=10;combat.hurtPlayer(enemy,7);timeline.step(combat.events);
  assert.deepEqual(timeline.instances.map(x=>[x.code,x.frame]),[[3,1],[5,0]]);assert.equal(combat.hp,1000);
  timeline.step(combat.events);assert.equal(timeline.instances.length,2);
  combat.restart();timeline.reset();timeline.step(combat.events);assert.equal(timeline.instances.length,0);
});

test('player attacks use server stats, interrupt enemies, and deduplicate an action',()=>{
  const {combat,enemy,player,step}=fixture();enemy.z=-120;step({attack:true},4);assert.equal(enemy.hp,35);assert.equal(combat.damageDealt,30);assert.equal(enemy.state,'flinch');
  step({attack:true},12);assert.equal(enemy.hp,35);assert.equal(combat.hp,1000);
  // Keep the same action identity even if a reaction has finished and its marker is re-evaluated.
  combat.setAction(enemy,'idle',0);enemy.z=-120;player.frameTime=4/SETTINGS.updatesPerSecond;combat.step(1/SETTINGS.updatesPerSecond);assert.equal(enemy.hp,35);
});

test('nonlethal ground punches choose both source flinch clips and recover directly to idle',()=>{
  for(const attack of [7,8,9])for(const [roll,group] of [[0,16],[.999,15]]){
    const {combat,enemy,player,step}=fixture();enemy.z=-1000;player.setGroup(attack);combat.random=()=>roll;
    combat.hurtEnemy(enemy,1,false);assert.equal(enemy.group,group);assert.equal(enemy.state,'flinch');assert.equal(enemy.recoil,null);
    step({},enemy.model.motion.groups[group].length-1);assert.equal(enemy.group,group);assert.equal(enemy.y,0);
    step();assert.equal(enemy.state,'idle');assert.equal(enemy.group,0);assert.equal(enemy.y,0);
  }
});

test('successive authored ground swings can hit a flinching enemy, with one hit per action',()=>{
  const {combat,enemy,player}=fixture();enemy.z=-120;
  for(const [group,hp] of [[7,35],[8,5],[9,0]]){
    player.setGroup(group);enemy.x=0;enemy.z=-120;
    const count=combat.events.filter(e=>e.type==='enemy-hit').length;
    for(let frame=0;frame<hero.motion.groups[group].length&&combat.events.filter(e=>e.type==='enemy-hit').length===count;frame++){
      player.frameTime=frame/SETTINGS.updatesPerSecond;combat.step(1/SETTINGS.updatesPerSecond);
    }
    assert.equal(enemy.hp,hp,`stage${group} must connect during light flinch`);
    combat.step(1/SETTINGS.updatesPerSecond);assert.equal(enemy.hp,hp,'Same action cannot damage twice');
    if(hp){assert.equal(enemy.state,'flinch');assert.ok([15,16].includes(enemy.group));}
    else{assert.equal(enemy.state,'dying');assert.equal(enemy.group,17,'Lethal light hit selects recoil, not flinch');}
  }
});

test('an airborne light hit keeps recoil17 and repeated recoil application preserves the stored base',()=>{
  const {combat,enemy,player,step}=fixture();enemy.z=-1000;
  combat.startJump(enemy,0,4);step({},5);assert.ok(enemy.y>0);player.setGroup(7);
  combat.hurtEnemy(enemy,1,false);assert.equal(enemy.group,17);assert.equal(enemy.recoil.baseY,0);
  step({},4);const raised=enemy.y;assert.ok(raised>0);
  // Application-level coverage: ordinary17..21 targets are filtered by the hit
  // selector, but a received repeated reaction must preserve the transmitted base.
  combat.hurtEnemy(enemy,1,true);assert.equal(enemy.recoil.baseY,0);assert.equal(enemy.recoil.groundY,0);step();
  const clip=enemy.model.motion.groups[19];assert.equal(enemy.y,enemy.model.motion.frameMovementParameters[clip.first]);
});

test('directional flinch uses every signed BON displacement and the reversed hit facing without scale multiplication',()=>{
  for(const model of [...models.values()].filter(m=>m.source.includes('monster/')))for(const roll of [0,.999])for(let direction=0;direction<8;direction++){
    const {combat,enemy,player,step}=fixture();Object.assign(enemy,{model,scale:1.75,x:500,z:-1000});
    player.setGroup(7);player.facing=direction*Math.PI/4;player.actionDirection=[-Math.sin(player.facing),-Math.cos(player.facing)];combat.random=()=>roll;
    combat.hurtEnemy(enemy,1,false);assert.equal(enemy.flinchDirection,(direction+4)%8);assert.equal(enemy.flinchSlide,true);
    const x=enemy.x,z=enemy.z,facing=enemy.facing,clip=model.motion.groups[enemy.group];let distance=0;
    for(let i=0;i<clip.length;i++){
      distance+=model.motion.frameMovementParameters[clip.first+i];step();
      assert.ok(Math.abs(enemy.x-(x+Math.fround(-Math.sin(facing))*distance))<1e-7);
      assert.ok(Math.abs(enemy.z-(z+Math.fround(-Math.cos(facing))*distance))<1e-7);
    }
    assert.equal(enemy.state,'idle');assert.equal(enemy.flinchSlide,false);assert.equal(enemy.y,0);
    const event=combat.events.find(e=>e.type==='enemy-flinch-slide');assert.equal(event.frame,0);assert.equal(event.displacement,model.motion.frameMovementParameters[clip.first]);
  }
});

test('stationary flinch remains still and directional flinch follows the attack heading rather than the position difference',()=>{
  for(const directional of [false,true]){
    const {combat,enemy,player,step}=fixture();enemy.x=500;enemy.z=-1000;player.setGroup(7);player.facing=0;
    player.actionDirection=directional?[0,-1]:[0,0];combat.hurtEnemy(enemy,1,false);const x=enemy.x,z=enemy.z;
    step({},enemy.model.motion.groups[enemy.group].length);
    if(directional){assert.ok(Math.abs(enemy.x-x)<1e-5);assert.ok(enemy.z<z-50);}
    else{assert.equal(enemy.x,x);assert.equal(enemy.z,z);assert.equal(combat.events.some(e=>e.type==='enemy-flinch-slide'),false);}
  }
});

test('directional flinch refuses blocked terrain, missing floors and another actor without restarting its clip',()=>{
  for(const reason of ['terrain','floor','actor']){
    const {combat,enemy,player,step}=fixture();enemy.z=-1000;player.setGroup(7);player.facing=-Math.PI/2;player.actionDirection=[1,0];
    if(reason==='terrain')combat.world={...flat,blocked:x=>x>5};
    if(reason==='floor')combat.world={...flat,ground:x=>x<=5?0:-Infinity};
    if(reason==='actor')combat.enemies.push({...enemy,id:99,x:70,hits:new Set(),definition:{...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}}});
    combat.hurtEnemy(enemy,1,false);const clip=enemy.model.motion.groups[enemy.group];step({},clip.length);
    assert.ok(enemy.x>=0&&enemy.x<=(reason==='actor'?6:5)+1e-6,'Later shorter samples may fit, but cannot cross the boundary');assert.equal(enemy.state,'idle');
    assert.equal(combat.events.find(e=>e.type==='enemy-flinch-slide').blocked,reason);
  }
});

test('critical recoil knocks down, recovers through get-up, and dead enemies cannot attack',()=>{
  const {combat,enemy,player,step}=fixture();
  combat.hurtEnemy(enemy,35,true);assert.equal(enemy.state,'hurt');assert.equal(enemy.group,19);
  step({},enemy.model.motion.groups[19].length);assert.equal(enemy.state,'knockdown');
  step({},enemy.model.motion.groups[20].length);assert.equal(enemy.state,'getup');
  step({},enemy.model.motion.groups[21].length);assert.equal(enemy.state,'idle');
  combat.hurtEnemy(enemy,500,false);assert.equal(enemy.hp,0);assert.equal(combat.alive,0);assert.equal(enemy.state,'dying');
  step({},enemy.model.motion.groups[20].length+100);assert.equal(enemy.state,'dead');assert.equal(enemy.group,22);assert.equal(combat.hp,1000);
  assert.equal(combat.events.filter(e=>e.type==='enemy-died').length,1);
  assert.ok(Number.isFinite(player.x));
});

test('player stays down and completes the original get-up clip before input returns',()=>{
  const {combat,enemy,step}=fixture();combat.hurtPlayer(enemy,7);combat.enemies=[];
  assert.equal(combat.playerPose.group,17);assert.equal(combat.canControl,false);
  step({attack:true},hero.motion.groups[17].length);assert.equal(combat.playerPose.group,20);
  step({attack:true},hero.motion.groups[20].length-1);assert.equal(combat.playerPose.group,20);assert.equal(combat.canControl,false);
  step();assert.equal(combat.playerPose.group,21);step({},hero.motion.groups[21].length);
  assert.equal(combat.playerReaction,null);assert.equal(combat.canControl,true);assert.equal(combat.damageDealt,0);
});

test('each enemy uses its own BON recoil height curve and then settles on its stored floor',()=>{
  for(const model of models.values())for(const heavy of [false,true]){
    const {combat,enemy,step}=fixture();enemy.model=model;enemy.y=40;enemy.z=-1000;
    combat.world={ground:()=>40,blocked:()=>false};combat.hurtEnemy(enemy,1,heavy);
    const clip=model.motion.groups[heavy?19:17];
    for(let tick=0;tick<clip.length;tick++){
      step();assert.equal(enemy.y,tick===clip.length-1?40:Math.fround(40+model.motion.frameMovementParameters[clip.first+tick]));
      assert.equal(enemy.flight,null);
    }
    assert.equal(enemy.recoil,null);assert.equal(enemy.group,20);
  }
});

test('enemy recoil crosses real authored rail support and retains it through down and get-up',()=>{
  for(const lethal of [false,true]){
    const world=makeWorld(sector,data('data--maps--planet01_dun01--0000'));
    const {combat,enemy,step}=fixture({world,spawn:[-3396,0,-3346]});
    Object.assign(enemy,{x:-3073.6,z:-3533.2,y:world.ground(-3073.6,-3533.2)});
    // Hold horizontal travel at the native boundary so this isolates the
    // vertical crossing over the authored rail.
    world.getSectorBounds=()=>({xMin:enemy.x-1,xMax:enemy.x+1,zMin:enemy.z-1,zMax:enemy.z+1});
    combat.hurtEnemy(enemy,lethal?999:1,true);enemy.push=[0,0];
    const clip=enemy.model.motion.groups[19],height=Math.fround(world.volumes.find(v=>v.kind===0&&v.id===10).height+2.5);
    let peak=enemy.y,landed=false;
    for(let i=0;i<clip.length;i++){
      step();peak=Math.max(peak,enemy.y);
      if(enemy.recoil?.groundY===height){landed=true;assert.equal(enemy.recoil.baseY,height);assert.equal(enemy.y,height);}
    }
    assert.ok(peak>height);assert.ok(landed);assert.equal(enemy.y,height);assert.equal(enemy.recoil,null);
    const event=combat.events.find(e=>e.type==='enemy-recoil-landed');
    assert.equal(event.support,'map-volume');assert.equal(event.group,19);assert.equal(event.y,height);
    if(lethal){assert.equal(enemy.state,'death');step({},enemy.model.motion.groups[22].length);assert.equal(enemy.state,'dead');}
    else{assert.equal(enemy.state,'knockdown');step({},enemy.model.motion.groups[20].length+enemy.model.motion.groups[21].length);assert.equal(enemy.state,'idle');}
    assert.equal(enemy.y,height,'Clip completion must not restore the earlier lower mesh floor');
  }
});

test('ordinary enemy recoil changes state at clip completion even without an authored top contact',()=>{
  const {combat,enemy,step}=fixture();enemy.z=-1000;
  combat.world={...flat,monsterLanding:()=>null};combat.hurtEnemy(enemy,1,true);
  step({},enemy.model.motion.groups[19].length);
  assert.equal(enemy.state,'knockdown');assert.equal(enemy.y,0);
  assert.equal(combat.events.some(e=>e.type==='enemy-recoil-landed'),false,'Do not impose the player landing gate on NPC recovery');
});

test('hitting a jumping enemy resets its recoil counter and uses the saved floor base',()=>{
  const {combat,enemy,step}=fixture();enemy.z=-1000;combat.startJump(enemy,500,5);step({},5);
  assert.ok(enemy.y>0);assert.ok(enemy.flight.age>0);
  combat.hurtEnemy(enemy,1,true);assert.equal(enemy.flight,null);step();
  const clip=enemy.model.motion.groups[19];
  assert.equal(enemy.y,enemy.model.motion.frameMovementParameters[clip.first]);
  assert.equal(enemy.recoil.baseY,0);assert.equal(enemy.group,19);
});

test('player impact-selected light and heavy recoil use native height samples and final tail correction',()=>{
  for(const heavy of [false,true]){
    const {combat,enemy,player,step}=fixture();enemy.group=10;
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,impactType:heavy?2:0}};
    combat.hurtPlayer(enemy,7);combat.enemies=[];
    const clip=hero.motion.groups[heavy?19:17];let expected=0;
    for(let tick=0;tick<clip.length;tick++){
      const curve=i=>hero.motion.frameMovementParameters[clip.first+i];
      expected+=tick===clip.length-1?-curve(tick-3):curve(tick)-(tick?curve(tick-1):0);
      if(expected<5)expected=0;
      step();assert.ok(Math.abs(player.y-expected)<1e-6,`group ${heavy?19:17} tick ${tick}`);
      assert.equal(player.grounded,expected===0);
    }
    assert.equal(combat.playerPose.group,20);assert.equal(player.y,0);
  }
});

test('a player hit interrupts moving air attack without running a second jump integrator',()=>{
  const {combat,enemy,player,step}=fixture();enemy.z=-1000;
  step({right:true,run:true,jump:true},5);step({attack:true});
  assert.equal(player.group,13);assert.ok(player.jumpFlight);const impactY=player.y,x=player.x;
  enemy.x=x;enemy.z=player.z-100;combat.hurtPlayer(enemy,7);combat.enemies=[];
  assert.equal(player.jumpFlight,null);step({right:true,run:true,jump:true,attack:true});
  assert.equal(player.x,x,'only the reaction push, along Z, moves the player');
  assert.equal(player.y,impactY+hero.motion.frameMovementParameters[hero.motion.groups[17].first]);
  assert.equal(combat.playerPose.group,17);
  step({},100);assert.equal(combat.playerReaction,null);assert.equal(player.y,0);assert.equal(player.jumpFlight,null);
});

test('blocked horizontal recoil keeps the authored enemy height instead of snapping it to the floor',()=>{
  const {combat,enemy,step}=fixture();combat.world={ground:()=>0,blocked:()=>true};
  const z=enemy.z;combat.hurtEnemy(enemy,1,true);step({},8);
  const clip=enemy.model.motion.groups[19];
  assert.equal(enemy.z,z);assert.equal(enemy.y,enemy.model.motion.frameMovementParameters[clip.first+7]);
});

test('a protected player ignores a hit without cancelling the current jump',()=>{
  const {combat,enemy,player,step}=fixture();enemy.z=-1000;step({jump:true},4);
  const flight=player.jumpFlight;combat.playerProtectionUntil=combat.time+1;
  combat.hurtPlayer(enemy,7);assert.equal(combat.playerReaction,null);assert.equal(player.jumpFlight,flight);assert.equal(combat.hp,1000);
});

test('player recoil preserves the browser mesh floor offset throughout recovery',()=>{
  for(const floor of [-9,40]){
    const {combat,enemy,player,step}=fixture({world:{ground:()=>floor,blocked:()=>false}});
    combat.hurtPlayer(enemy,7);combat.enemies=[];step();
    assert.equal(player.y,floor+hero.motion.frameMovementParameters[hero.motion.groups[17].first]);
    step({},hero.motion.groups[17].length-1);assert.equal(player.y,floor);
    step({},hero.motion.groups[20].length+hero.motion.groups[21].length);assert.equal(player.y,floor);assert.equal(combat.playerReaction,null);
  }
});

test('airborne recoil holds the final pose and repeats the native tail until landing',()=>{
  for(const playerModel of [hero,data('sector-az'),data('sector-gr')])for(const group of [17,18,19]){
    const {combat,enemy,player,step}=fixture({playerModel});enemy.z=-1000;
    step({jump:true},10);const impactY=player.y;assert.ok(impactY>150);
    combat.hurtPlayer(enemy,7);combat.playerReaction.group=group;combat.enemies=[];
    const motion=playerModel.motion,clip=motion.groups[group],tail=motion.frameMovementParameters[clip.first+clip.length-4];
    step({},clip.length);assert.equal(combat.playerPose.group,group);assert.equal(player.grounded,false);
    const height=player.y,z=player.z;step();
    assert.ok(Math.abs(player.y-(height-tail))<1e-6,'A second final-counter update repeats the authored decrement');
    assert.ok(player.z>z,'Recoil displacement continues while waiting for the floor');
    assert.equal(combat.canControl,false);assert.equal(player.jumpFlight,null);
    let ticks=0;while(!player.grounded&&ticks++<30)step({jump:true,attack:true});
    assert.equal(player.y,0);assert.equal(combat.playerPose.group,20);assert.equal(combat.playerReaction.frameTime,0,'Down clock starts on landing');
    step({},motion.groups[20].length-1);assert.equal(combat.playerPose.group,20);
    step();assert.equal(combat.playerPose.group,21);step({},motion.groups[21].length);
    assert.equal(combat.canControl,true);assert.equal(combat.hp,993);assert.ok(impactY>player.y);
  }
});

test('airborne death waits for landing before down and the full death clip',()=>{
  const {combat,enemy,player,step}=fixture({hp:7});enemy.z=-1000;step({jump:true},10);
  combat.hurtPlayer(enemy,7);combat.enemies=[];step({},hero.motion.groups[17].length);
  assert.equal(combat.playerPose.group,17);assert.equal(combat.defeatReady,false);
  for(let i=0;i<30&&!player.grounded;i++)step();
  assert.equal(combat.playerPose.group,20);assert.equal(combat.defeatReady,false);
  step({},hero.motion.groups[20].length);assert.equal(combat.playerPose.group,22);
  step({},hero.motion.groups[22].length-1);assert.equal(combat.defeatReady,false);step();assert.equal(combat.defeatReady,true);
});

test('recoil lands on the current elevated mesh floor without beginning get-up in the air',()=>{
  let floor=-9;const {combat,enemy,player,step}=fixture({world:{ground:()=>floor,blocked:()=>false}});
  enemy.z=-1000;step({jump:true},10);combat.hurtPlayer(enemy,7);combat.enemies=[];
  floor=75;step({},hero.motion.groups[17].length);
  assert.equal(combat.playerPose.group,17);assert.ok(player.y>floor);
  for(let i=0;i<20&&!player.grounded;i++)step();
  assert.equal(player.y,75);assert.equal(combat.playerPose.group,20);
});

test('player recoil leaving a real authored support volume completes landing and recovery',()=>{
  const world=makeWorld(sector,data('data--maps--planet01_dun01--0000'));
  const {combat,enemy,player,step}=fixture({world,spawn:[-3073.6,200,-3533.2]});
  assert.equal(player.y,world.volumes.find(v=>v.kind===0&&v.id===10).height);
  enemy.x=player.x;enemy.z=player.z-100;combat.hurtPlayer(enemy,7);combat.enemies=[];
  for(let i=0;i<100;i++){
    step();if(combat.playerReaction?.group===20)assert.equal(player.grounded,true,'Down cannot start over an unsupported volume edge');
  }
  assert.equal(combat.canControl,true);assert.equal(player.grounded,true);assert.equal(player.jumpFlight,null);
  assert.equal(player.y,player.floorAt(player.x,player.z,player.y+8));
  assert.ok(combat.events.some(e=>e.type==='player-recoil-landed'));assert.equal(combat.hp,993);
});

test('death plays recoil and the complete original death clip before removal or defeat UI',()=>{
  const {combat,enemy,step}=fixture({hp:7});combat.hurtEnemy(enemy,100,false);
  assert.equal(enemy.group,17);step({},enemy.model.motion.groups[17].length);assert.equal(enemy.group,22);assert.equal(enemy.state,'death');
  step({},enemy.model.motion.groups[22].length-1);assert.equal(enemy.state,'death');step();assert.equal(enemy.state,'dead');
  combat.hurtPlayer(enemy,7);combat.enemies=[];step({},hero.motion.groups[17].length+hero.motion.groups[20].length);
  assert.equal(combat.playerPose.group,22);assert.equal(combat.defeatReady,false);
  step({},hero.motion.groups[22].length);assert.equal(combat.defeatReady,true);
});

test('an overlapping attack cannot steal the tick that returns control after get-up',()=>{
  const {combat,enemy,player,step}=fixture();
  combat.setAction(enemy,'attack',7);
  let contact=-1;
  for(const distance of [40,80,120,150,160]){
    enemy.z=-distance;
    for(let frame=1;frame<enemy.model.motion.groups[7].length;frame++){
      enemy.frameTime=frame/SETTINGS.updatesPerSecond;
      if(enemy.model.motion.frameMetadata[enemy.model.motion.groups[7].first+frame][0]&&sweptAttackHit(enemy.model,enemy,hero,player)){contact=frame;break;}
    }
    if(contact>=0)break;
  }
  assert.ok(contact>=0,'fixture has an authored enemy hit');
  combat.playerReaction={group:21,frameTime:(hero.motion.groups[21].length-1)/SETTINGS.updatesPerSecond,push:[0,0]};
  step({guard:true});
  assert.equal(combat.playerReaction,null);assert.equal(combat.hp,1000);
  enemy.frameTime=contact/SETTINGS.updatesPerSecond;
  step({guard:true});
  assert.equal(player.group,28);assert.equal(combat.hp,1000);assert.equal(combat.recoveryProtected,true);
});

test('native Sector recovery protection expires at1500ms and retry clears it',()=>{
  const {combat,enemy,step}=fixture();combat.enemies=[];
  combat.playerReaction={group:21,frameTime:(hero.motion.groups[21].length-1)/SETTINGS.updatesPerSecond,push:[0,0]};
  step();assert.equal(combat.canControl,true);assert.equal(combat.recoveryProtected,true);
  combat.hurtPlayer(enemy,7);assert.equal(combat.hp,1000);
  step({},Math.floor(1500/SETTINGS.tickMs));assert.equal(combat.recoveryProtected,true);
  step();assert.equal(combat.recoveryProtected,false);
  combat.hurtPlayer(enemy,7);assert.equal(combat.hp,993);
  combat.playerProtectionUntil=combat.time+1.5;combat.restart();assert.equal(combat.recoveryProtected,false);
});

test('finishing the fourth ground attack ends recovery protection early',()=>{
  const {combat,player,step}=fixture();combat.enemies=[];
  combat.playerProtectionUntil=combat.time+1.5;
  player.setGroup(10);combat.step(1/SETTINGS.updatesPerSecond);assert.equal(combat.recoveryProtected,true);
  player.frameTime=(hero.motion.groups[10].length-1)/SETTINGS.updatesPerSecond;
  step();assert.notEqual(player.group,10);assert.equal(combat.recoveryProtected,false);
});

test('player death stops control and attacks; retry restores the complete first wave',()=>{
  const {combat,enemy,step}=fixture({hp:7});step({},15);assert.equal(combat.hp,0);assert.equal(combat.canControl,false);
  step({attack:true},100);assert.equal(combat.playerPose.group,22);assert.equal(enemy.state,'idle');assert.equal(combat.damageDealt,0);
  assert.equal(combat.events.filter(e=>e.type==='player-died').length,1);
  combat.restart();assert.equal(combat.hp,7);assert.equal(combat.canControl,true);assert.equal(combat.alive,7);assert.deepEqual(combat.events.map(e=>e.type),['block-entered']);
  assert.equal(combat.damageTaken,0);assert.equal(combat.playerAction,-1);assert.ok(combat.enemies.filter(e=>e.active).every(e=>e.hp===65&&e.state==='idle'));
});

test('pursuit stays on original Training Camp floor and outside its walls',()=>{
  const world=makeWorld(sector,data('data--maps--planet01_dun01--0000'));
  const player=new SectorSimulation(world,{motion:hero.motion});
  const combat=new SectorCombat(sector,world,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},hero,models,{random:()=>.5});player.x=-1600;player.z=-3296;player.y=world.ground(player.x,player.z);
  for(let i=0;i<300;i++)combat.step(1/SETTINGS.updatesPerSecond);
  assert.ok(combat.events.some(e=>e.type==='aggro'));
  assert.ok(combat.events.some(e=>e.type==='player-hit'));
  for(const enemy of combat.enemies.filter(e=>e.active)){assert.ok(Number.isFinite(world.ground(enemy.x,enemy.z,enemy.y+8)));assert.equal(world.blocked(enemy.x,enemy.z,enemy.y,enemy.model.motion.radius/2),false);}
});

test('ordinary jump attacks preserve the authored jump clock and land after the original clip',()=>{
  const {combat,enemy,step}=fixture();combat.random=()=>0;enemy.z=-200;
  step();assert.equal(enemy.group,5);assert.equal(enemy.flight.group,5);
  step();assert.equal(enemy.group,12);assert.ok(enemy.flight.age>0);
  const tick=Math.floor((enemy.flight.age+1e-9)*SETTINGS.updatesPerSecond),clip=enemy.model.motion.groups[5];
  assert.equal(enemy.y,enemy.model.motion.frameMovementParameters[clip.first+tick]);
  const age=enemy.flight.age;step();assert.ok(enemy.flight.age>age,'attack clip does not restart flight');
  for(let i=0;i<clip.length+1&&enemy.flight;i++)step();
  assert.equal(enemy.flight,null);assert.equal(enemy.y,0);
  assert.ok(combat.events.some(e=>e.type==='enemy-jump-attack'&&e.group===12));
  assert.ok(combat.events.some(e=>e.type==='enemy-landed'));
});

test('enemy jump lands on a real authored rail and traversal retains its native support height',()=>{
  const world=makeWorld(sector,data('data--maps--planet01_dun01--0000'));
  const {combat,enemy}=fixture({world,spawn:[-3396,0,-3346]});
  Object.assign(enemy,{x:-3073.6,z:-3533.2,y:world.ground(-3073.6,-3533.2)});
  assert.ok(combat.startJump(enemy,0,4));let peak=enemy.y;
  for(let i=0;i<60&&enemy.flight;i++){combat.stepFlight(enemy,1/SETTINGS.updatesPerSecond);peak=Math.max(peak,enemy.y);}
  const height=world.volumes.find(v=>v.kind===0&&v.id===10).height+2.5;
  assert.ok(peak>height);assert.equal(enemy.flight,null);assert.equal(enemy.state,'idle');assert.equal(enemy.y,height);
  const event=combat.events.find(e=>e.type==='enemy-landed');assert.equal(event.support,'map-volume');assert.equal(event.y,height);
  assert.equal(combat.enemyGround(enemy,enemy.x,enemy.z,enemy.y),height,'Do not snap from the authored top to its lower render mesh');
});

test('authored airborne sweeps can damage a player once per jump attack',()=>{
  let contacts=0;
  for(const distance of [125,150,175,200,225]){
    const {combat,enemy,step}=fixture();combat.random=()=>0;enemy.z=-distance;step();
    const duration=enemy.model.motion.groups[5].length;
    for(let i=0;i<duration&&enemy.flight;i++)step();
    const hits=combat.events.filter(e=>e.type==='player-hit'&&e.group===12&&e.airborne);
    assert.ok(hits.length<=1);contacts+=hits.length;
  }
  assert.ok(contacts>0,'real jump-attack reference vertices intersect the player');
});

test('jump selection rolls once per acquisition and respects zero chance',()=>{
  const first=fixture();first.enemy.z=-200;let calls=0;first.combat.random=()=>{calls++;return .99;};
  first.step({},4);assert.equal(calls,1);assert.equal(first.enemy.flight,null);
  const second=fixture();second.enemy.z=-200;second.combat.random=()=>0;
  second.enemy.definition={...second.enemy.definition,combat:{...second.enemy.definition.combat,jumpAttackChance:0}};
  second.step({},4);assert.equal(second.enemy.flight,null);
});

test('a cautious enemy runs with its BON speed, then completes its brake clip before walking',()=>{
  const {combat,enemy,step}=fixture();Object.assign(enemy,{z:-500,engaged:true,jumpDecision:false});combat.random=()=>0;
  const start=enemy.z;step();assert.equal(enemy.group,2);assert.equal(enemy.runPlan,0);
  assert.ok(Math.abs(enemy.z-start-enemy.model.motion.nativeParameters['38'])<1e-5);
  enemy.z=-390;step();assert.equal(enemy.group,3);assert.equal(enemy.state,'brake');
  const before=enemy.z,clip=enemy.model.motion.groups[3];
  step({},clip.length);assert.equal(enemy.group,1);assert.equal(enemy.state,'chase');
  const travel=enemy.model.motion.frameMovementParameters.slice(clip.first,clip.first+clip.length).reduce((a,b)=>a+b,0);
  assert.ok(Math.abs(enemy.z-before-travel)<1e-5);
  assert.equal(combat.events.filter(e=>e.type==='enemy-run').length,1);
});

test('committed run plans approach source walk/run-jump ranges without rerolling each update',()=>{
  const runAttack=fixture();Object.assign(runAttack.enemy,{z:-500,engaged:true,jumpDecision:false});
  let calls=0;const rolls1=[.9,.9];runAttack.combat.random=()=>rolls1[Math.min(calls++,rolls1.length-1)];
  runAttack.step();assert.equal(runAttack.enemy.group,2);assert.equal(runAttack.enemy.runPlan,1);
  runAttack.step({},4);assert.equal(calls,2,'The approach plan is not selected every tick');
  for(let i=0;i<100&&runAttack.enemy.group!==14;i++)runAttack.step();
  assert.equal(runAttack.enemy.group,14);assert.equal(runAttack.enemy.flight,null);assert.equal(calls,2,'Running attack14 needs no jump-delay roll');
  assert.equal(runAttack.combat.events.filter(e=>e.type==='enemy-run').length,1);

  const runJump=fixture();Object.assign(runJump.enemy,{z:-500,engaged:true,jumpDecision:false});
  calls=0;const rolls2=[.9,0,.5];runJump.combat.random=()=>rolls2[Math.min(calls++,rolls2.length-1)];
  runJump.step();assert.equal(runJump.enemy.group,2);assert.equal(runJump.enemy.runPlan,2);
  runJump.step({},4);assert.equal(calls,2,'The approach plan is not selected every tick');
  for(let i=0;i<100&&!runJump.enemy.flight;i++)runJump.step();
  assert.equal(runJump.enemy.flight?.group,6);assert.equal(calls,3,'One additional roll chooses the authored attack delay');
  assert.equal(runJump.combat.events.filter(e=>e.type==='enemy-run').length,1);
});

test('enemy run braking respects original walls and interrupted plans are discarded',()=>{
  const world={ground:()=>0,blocked:(_x,z)=>z>-350},f=fixture({world});
  Object.assign(f.enemy,{z:-500,engaged:true,jumpDecision:false});f.combat.random=()=>0;
  f.step();f.enemy.z=-390;f.step();assert.equal(f.enemy.state,'brake');
  f.step({},f.enemy.model.motion.groups[3].length);assert.ok(f.enemy.z<=-350);
  f.combat.hurtEnemy(f.enemy,1,false);assert.equal(f.enemy.runPlan,null);
});

test('native actor contact is horizontal, excludes exact tangency, and direction selection respects blocked candidates',()=>{
  assert.equal(nativeBodyContact({x:0,y:900,z:0},{x:29,y:-900,z:0},30),true);
  assert.equal(nativeBodyContact({x:0,z:0},{x:30,z:0},30),false);
  assert.equal(nativeFacingDirection(-100,-100),1);
  assert.equal(nativeFacingDirection(0,100),4);
  assert.equal(nativeDetourDirection(0,100,i=>i===3||i===5),3,'Source float32 rotation constants distinguish these dot scores');
  assert.equal(nativeDetourDirection(0,0,i=>i===3||i===5),5,'Exact ties select the later valid slot');
  assert.equal(nativeDetourDirection(0,100,i=>i===0),-1,'A pursuit detour cannot point away');
  assert.equal(nativeDetourDirection(0,100,()=>false),-1);
});

test('moving enemies keep their heading until the recovered200ms interval elapses',()=>{
  const {combat,enemy,player,step}=fixture();Object.assign(enemy,{z:-350,engaged:true,jumpDecision:false});
  step();const facing=enemy.facing,at=enemy.facingAt;player.x=180;
  step({},6);assert.equal(enemy.facing,facing);assert.ok(combat.time-at<.2);
  step();assert.notEqual(enemy.facing,facing);assert.ok(combat.time-at>=.2);assert.equal(enemy.facingAt,combat.time);
});

test('native local detours pass a finite obstacle without crossing it',()=>{
  const world={ground:()=>0,blocked:(x,z)=>Math.abs(x)<35&&z> -280&&z< -240};
  const {combat,enemy,step}=fixture({world});Object.assign(enemy,{z:-350,engaged:true,jumpDecision:false});
  for(let i=0;i<80;i++){step();assert.equal(world.blocked(enemy.x,enemy.z),false);}
  assert.ok(enemy.z> -240,'An alternate eight-way direction goes around the barrier');
  assert.ok(combat.events.some(e=>e.type==='enemy-detour'&&e.reason==='terrain'));
});

test('missing floor rejects every candidate and does not drift or invent a path',()=>{
  const world={ground:()=>0,blocked:()=>false};
  const {combat,enemy,step}=fixture({world});Object.assign(enemy,{z:-350,engaged:true,jumpDecision:false});
  world.ground=(x,z)=>Math.hypot(x,z+350)<1||Math.hypot(x,z)<1?0:NaN;
  step({},10);assert.equal(enemy.x,0);assert.equal(enemy.z,-350);
  assert.equal(combat.events.filter(e=>e.type==='enemy-blocked').length,1);
});

test('enemies route around an active body while preserving source circle separation',()=>{
  const {combat,enemy,step}=fixture();Object.assign(enemy,{z:-350,engaged:true,jumpDecision:false});
  const peer={...enemy,id:99,x:0,z:-280,state:'idle',engaged:false,jumpDecision:false,hits:new Set(),definition:{...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}}};
  combat.enemies.push(peer);const radius=enemy.model.motion.radius*enemy.scale/2+peer.model.motion.radius*peer.scale/2;
  for(let i=0;i<30;i++){step();assert.ok(Math.hypot(enemy.x-peer.x,enemy.z-peer.z)>=radius);}
  assert.ok(combat.events.some(e=>e.type==='enemy-detour'&&e.reason==='actor'));
  assert.ok(enemy.z>peer.z,'The actor obstacle is passed');
  peer.state='dead';assert.notEqual(combat.probeEnemyStep(enemy,nativeFacingDirection(peer.x-enemy.x,peer.z-enemy.z),Math.hypot(peer.x-enemy.x,peer.z-enemy.z)).blocked,'actor');
});

test('source collision-disable flags do not bypass the separate player probe while braking',()=>{
  const {combat,enemy,step}=fixture(),radius=(enemy.model.motion.radius*enemy.scale+hero.motion.radius)/2;
  Object.assign(enemy,{x:0,z:-radius-1,engaged:true,jumpDecision:false});combat.faceTarget(enemy);combat.setAction(enemy,'brake',3);
  const before=enemy.z;step();assert.equal(enemy.z,before);assert.equal(enemy.state,'brake');assert.ok(enemy.frameTime>0);
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,bodyCollision:false}};
  step();assert.equal(enemy.z,before,'5fe100 still tests the player when field58 disables NPC neighbors');
});

test('createNativeCrtRng(1) matches MSVC CRT _rand() sequence and shares draws across nativeDamage, crit, and flinch',()=>{
  const seqRng=createNativeCrtRng(1);
  assert.deepEqual([0,1,2,3,4].map(()=>nativeRandInt(seqRng)),[41,18467,6334,26500,19169]);

  // Finisher group 10 with criticalChance 500 draws: (1) nativeDamage, (2) crit (1000) -> 41, 18467
  const {combat,enemy,player}=fixture({attackMin:30,attackMax:35,criticalChance:500});
  const sharedRng=createNativeCrtRng(1);
  combat.random=sharedRng;
  player.setGroup(10);
  combat.strikeEnemy(enemy);

  const refRng=createNativeCrtRng(1);
  const expectedBase=nativeDamage(35,refRng);
  const isCrit=nativeRandMod(refRng,1000)<500;
  assert.equal(isCrit,true);
  const expectedDmg=Math.trunc(expectedBase*1.5);
  const hit=combat.events.find(e=>e.type==='enemy-hit');
  assert.equal(hit.damage,expectedDmg);
  assert.equal(hit.critical,true);

  // Light combo group 7 (non-lethal, grounded) consumes next CRT draws from the same shared stream: (3) nativeDamage 6334, (4) flinch 16-(roll%2) 26500
  enemy.hp=65;
  combat.setAction(enemy,'idle',0);
  enemy.recoil=null;
  player.setGroup(7);
  combat.strikeEnemy(enemy);
  const expectedLight=nativeDamage(30,refRng);
  const expectedFlinch=16-nativeRandMod(refRng,2);
  const lightHit=combat.events.filter(e=>e.type==='enemy-hit')[1];
  assert.equal(lightHit.damage,expectedLight);
  assert.equal(lightHit.reaction,expectedFlinch);

  // Fifth raw CRT draw matches 19169 (proves exact 4 draws across finisher + light attack)
  assert.equal(nativeRandInt(sharedRng),19169);
  assert.equal(nativeRandInt(refRng),19169);
});

test('strikeEnemy applies nativeActiveSkillDamage before damageScales.outgoing and nativeDamage',()=>{
  const {combat,enemy,player}=fixture({attackMin:41,attackMax:41});
  combat.character.activeSkill=4020021; // Ion-WaveII -> two 1.5x multiplications
  player.activeSkillFlags=nativeActiveSkillFlags(4020021);
  combat.damageScales={outgoing:0.75,incoming:1};
  const twinRng=createNativeCrtRng(7);
  const activeRng=createNativeCrtRng(7);
  combat.random=activeRng;
  player.setGroup(57);
  combat.strikeEnemy(enemy);

  const skillBase=nativeActiveSkillDamage(41,57,player.activeSkillFlags); // trunc(trunc(41*1.5)*1.5) = 91
  assert.equal(skillBase,91);
  const scaledBeforeJitter=Math.trunc(skillBase*0.75); // trunc(91*0.75) = 68 (if outgoing ran first: trunc(41*0.75)=30 -> 67)
  assert.equal(scaledBeforeJitter,68);
  const expected=nativeDamage(scaledBeforeJitter,twinRng);
  const hit=combat.events.find(e=>e.type==='enemy-hit');
  assert.equal(hit.damage,expected);
});

test('Guard-Crush (34) causes non-lethal grounded flinch (15/16) and emits PlayUI label 10',()=>{
  for(const [roll,reaction]of [[0,16],[.999,15]]){
    const {combat,enemy,player}=fixture({attackMin:10,attackMax:10});
    combat.random=()=>roll;
    enemy.hp=65;
    player.setGroup(34);
    combat.hurtEnemy(enemy,10,false);
    assert.equal(enemy.group,reaction,'Guard-Crush triggers grounded light flinch 15/16');
    assert.equal(enemy.state,'flinch');
    const gcEvent=combat.events.find(e=>e.type==='guard-crush');
    assert.ok(gcEvent,'Guard-Crush emits guard-crush event');
    assert.equal(combatLabelCode(gcEvent),10);
  }
});

test('Stun-Attack (35) forces deferred enemy recovery 30 even with single attacker',()=>{
  const {combat,enemy,player,step}=fixture({attackMin:10,attackMax:10});
  combat.setAction(enemy,'getup',21);
  enemy.recentHitTimes.clear();
  enemy.deferredRecovery=false;
  player.setGroup(35);
  combat.hurtEnemy(enemy,10,false);
  assert.equal(enemy.deferredRecovery,true);
  assert.ok(combat.events.some(e=>e.type==='enemy-recovery-deferred'&&e.id===enemy.id&&e.group===30));
  assert.equal(enemy.group,17);
  step({},enemy.model.motion.groups[17].length);
  assert.equal(enemy.group,20);
  step({},enemy.model.motion.groups[20].length);
  assert.equal(enemy.group,21);
  step({},enemy.model.motion.groups[21].length);
  assert.equal(enemy.group,30);
  assert.equal(enemy.state,'recovery');
});

test('Ion-Wave (57..60) sets radial NPC->player facing directly without +4 reversal',()=>{
  for(const group of [57,58,59,60]){
    const {combat,enemy,player,step}=fixture({attackMin:10,attackMax:10});
    player.x=0;player.z=0;player.facing=0; // player facing North (-Z)
    enemy.x=100;enemy.z=0;enemy.y=0; // enemy positioned East (+X) of player
    enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,detectionRange:0}};
    player.setGroup(group);
    combat.hurtEnemy(enemy,10,false);
    const expectedOctant=nativeFacingDirection(player.x-enemy.x,player.z-enemy.z); // (-100,0) => octant 2 (-X West)
    assert.equal(expectedOctant,2);
    assert.equal(nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing)),expectedOctant,'radial facing without +4');
    step();
    assert.ok(enemy.x>100,'recoil pushes enemy radially outward (+X) away from player');
  }
});

test('F1 debugCheats leaves normal combat identical when disabled and applies infiniteHp / oneHitKill when enabled',()=>{
  // Default disabled: enemy takes normal non-lethal hit and player loses HP on hit.
  const base=fixture({hp:1000,attackMin:20,attackMax:20});
  base.enemy.hp=500;
  base.player.setGroup(7);
  base.combat.strikeEnemy(base.enemy);
  assert.ok(base.enemy.hp>0&&base.enemy.hp<500,'default disabled leaves partial enemy damage');
  base.combat.hurtPlayer(base.enemy,150);
  assert.ok(base.combat.hp<1000,'default disabled lowers player HP');

  // oneHitKill enabled: single strike and single Field-Gun hit kill full-HP enemies cleanly.
  const ohk=fixture({hp:1000,attackMin:10,attackMax:10});
  ohk.enemy.hp=9999;ohk.enemy.maxHp=9999;
  ohk.combat.setDebugCheats({oneHitKill:true,infiniteHp:false});
  ohk.player.setGroup(7);
  ohk.combat.strikeEnemy(ohk.enemy);
  assert.equal(ohk.enemy.hp,0);
  assert.ok(ohk.combat.events.some(e=>e.type==='enemy-died'&&e.id===ohk.enemy.id));

  // infiniteHp enabled: enemy contact, monster bullet, and remote hit packets preserve maxHp.
  const inf=fixture({hp:1000,guardReduction:500});
  inf.combat.hp=600;
  inf.combat.setDebugCheats({infiniteHp:true,oneHitKill:false});
  assert.equal(inf.combat.hp,1000,'enabling infiniteHp tops up living player HP');
  inf.combat.hurtPlayer(inf.enemy,450);
  assert.equal(inf.combat.hp,1000);
  inf.combat.hitPlayerWithMonsterBullet({id:1,shooterId:inf.enemy.id,gun:0,bulletType:0,damage:300,frame:1},{...inf.combat.playerPose},{packet:Uint8Array.from({length:24}),heading:0,evaded:false,guarded:false,transformed:false,hit:true,recoilSuppressed:false});
  assert.equal(inf.combat.hp,1000);
});

test('Rush (61..64) preserves facing on obstacle/enemy contact and mid-air jump is disallowed while falling',()=>{
  // Rush preserves player facing when contacting an enemy (playerBodyHeightContact) and does not slide sideways along diagonal walls
  const rushFx=fixture({attackMin:10,attackMax:10});
  rushFx.player.setGroup(61);
  rushFx.player.facing=0; // North (-Z)
  rushFx.player.actionDirection=[0,1];
  Object.assign(rushFx.player,{x:rushFx.enemy.x,y:100,z:rushFx.enemy.z});
  rushFx.combat.playerBodyHeightContact(100,60,61,0);
  assert.equal(rushFx.player.facing,0,'Rush preserves player.facing on NPC body contact escape');

  rushFx.player.x=0;rushFx.player.z=0;rushFx.player.y=0;
  rushFx.player.world={...flat,blocked:(x,z)=>x>5}; // East wall blocks X; Z is clear
  rushFx.player.move(Math.SQRT1_2,Math.SQRT1_2,20);
  assert.equal(rushFx.player.x,0,'Diagonal Rush stops cleanly against partial wall block instead of sliding');
  assert.equal(rushFx.player.z,0,'Diagonal Rush does not deflect along Z when X is blocked');

  // Void pit / falling enters native ledge-fall instead of re-enabling mid-air jump launch
  const fallFx=fixture();
  fallFx.player.world={ground:()=>-Infinity,blocked:()=>false};
  fallFx.player.grounded=false;
  fallFx.player.y=20;
  fallFx.player.setGroup(2);
  fallFx.player.step({jump:true,jumpPressed:true,up:false,down:false,left:false,right:false,run:false,attack:false,guard:false},1/30);
  assert.equal(fallFx.player.jumpFlight?.entry,'ledge','Falling ungrounded player enters late ledge-fall rather than launching a fresh jump');
  assert.equal(fallFx.player.y,20,'Ledge-fall transition never adds upward jump lift');

  const voidFx=fixture();
  let floor=20;
  voidFx.player.world={ground:()=>floor,blocked:()=>false};
  voidFx.player.reset();
  floor=-Infinity;
  voidFx.player.step({up:true,run:true,down:false,left:false,right:false,jump:false,attack:false,guard:false},1/30);
  assert.equal(voidFx.player.grounded,false);
  assert.equal(voidFx.player.jumpFlight?.entry,'ledge','Running onto missing floor enters late ledge-fall');
  voidFx.player.step({jump:true,jumpPressed:true,up:true,run:true,down:false,left:false,right:false,attack:false,guard:false},1/30);
  assert.equal(voidFx.player.jumpFlight?.entry,'ledge','Cannot initiate a fresh mid-air jump while falling into missing floor (-Infinity)');
  assert.ok(voidFx.player.y<20,'Descending into void after ledge-fall moves downward rather than upward');
});

test('local high jumps and air attacks keep the final rendered BON pose until physical landing',()=>{
  for(const stem of ['hs','az','gr']){
    const playerModel=decodeCombatMotion(data('sector-'+stem));
    for(const [controls,jumpGroup] of [[{},4],[{right:true},5],[{right:true,run:true},6]]){
      for(const attack of [false,true]){
        let floor=1200;
        const world={ground:(x,z,ceiling=Infinity)=>floor<=ceiling?floor:-Infinity,blocked:()=>false};
        const {player,combat,step}=fixture({playerModel,world,spawn:[0,1200,0]});
        combat.enemies=[];
        const node=new Group(),mesh=new Mesh();
        mesh.userData.track=playerModel.motion.decoded.get(playerModel.meshes[0].boneName);
        node.add(mesh);
        const bodies=new Map([['normal',{data:playerModel,node}]]);
        step({...controls,jump:true,jumpPressed:true,attack,attackPressed:attack});
        floor=0;
        const group=jumpGroup+(attack?7:0),clip=playerModel.motion.groups[group];
        const last=clip.first+clip.length-1;
        let previousFrame=clip.first,heldTicks=0;
        const landed=[];
        combat.onPlayerLanding=(_,pose)=>landed.push([pose.group,pose.y]);
        for(let tick=0;tick<160&&!player.grounded;tick++){
          step(controls);
          if(player.grounded)break;
          assert.equal(combat.playerPose.group,group,`${stem} tick ${tick}`);
          const body=updatePlayerBodyView(bodies,combat.playerPose,false,playerModel);
          assert.ok(node.visible);
          assert.ok(body.frame>=previousFrame&&body.frame<=last);
          if(body.frame===last){
            assert.deepEqual(mesh.matrix.elements,Array.from(mesh.userData.track.subarray(last*16,last*16+16)));
            heldTicks++;
          }
          previousFrame=body.frame;
        }
        assert.ok(heldTicks>=5,`${stem} group ${group} must hold for multiple falling ticks`);
        assert.equal(player.grounded,true);
        assert.equal(player.group,0);
        assert.deepEqual(landed,[[group,0]]);
      }
    }
  }
});
