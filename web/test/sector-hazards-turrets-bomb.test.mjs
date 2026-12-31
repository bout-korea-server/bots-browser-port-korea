import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SETTINGS,makeWorld,SectorSimulation,sectorPlayerSpawn,sectorModelFile} from '../src/sector-simulation.js';
import {SectorCombat} from '../src/sector-combat.js';

const assets=new URL('../../assets/meshes/',import.meta.url),cache=new Map();
const load=name=>{
  const file=name.endsWith('.json')?name:name+'.json';
  if(!cache.has(file))cache.set(file,JSON.parse(fs.readFileSync(new URL(file,assets),'utf8')));
  return cache.get(file);
};

function setupSector(id,characterOverrides={}){
  const sector=load('sector-'+id);
  const mapGeo=[];
  for(const entry of sector.geometry??[])mapGeo[entry.resource]=load(entry.file);
  const valGeo=[];
  for(const entry of sector.valGeometry??[])valGeo[entry.resource]=load(entry.file);
  const world=makeWorld(sector,mapGeo,valGeo);
  const hero=load('sector-hs');
  const models=new Map([...new Set(sector.monsterDefinitions.records.map(r=>r.image))].map(image=>[image,load(sectorModelFile(image))]));
  const player=new SectorSimulation(world,{motion:hero.motion,spawn:sectorPlayerSpawn(sector,0,world),speed:1000});
  const character={hp:5000,attackMin:50,attackMax:60,guardReduction:0,activeSkill:0,criticalChance:0,evade:0,transDefense:1000,transBotAttack:1000,...characterOverrides};
  const combat=new SectorCombat(sector,world,player,character,hero,models,{random:()=>.5,progression:false});
  return {sector,world,player,combat,models};
}

test('Lv 70/78 and all 8 bonealways map 0000.json files export boneTransforms.bonealways framing the ship deck',()=>{
  const maps=['planet12_dun01','planet13_dun01','planet14_dun01','planet16_dun01','planet17_dun01','planet_elite05','planet_elite06','planet_elite08'];
  for(const name of maps){
    const geo=load(`data--maps--${name}--0000.json`);
    const m=geo.boneTransforms?.bonealways;
    assert.ok(Array.isArray(m)&&m.length===16,`${name} missing boneTransforms.bonealways`);
  }
  const ship=load('data--maps--planet17_dun01--0000.json');
  const m=ship.boneTransforms.bonealways;
  const sky=ship.meshes.find(x=>x.name.toLowerCase()==='bonealways');
  assert.ok(sky,'planet17_dun01 should include bonealways mesh');
  const xs=[],ys=[],zs=[];
  for(let i=0;i<sky.positions.length;i+=3){
    const x=sky.positions[i],y=sky.positions[i+1],z=sky.positions[i+2];
    xs.push(x*m[0]+y*m[4]+z*m[8]+m[12]);
    ys.push(x*m[1]+y*m[5]+z*m[9]+m[13]);
    zs.push(x*m[2]+y*m[6]+z*m[10]+m[14]);
  }
  // Transformed nebula surrounds the ship deck rather than remaining near origin.
  assert.ok(Math.max(...xs)>15000&&Math.min(...xs)<0);
  assert.ok(Math.max(...ys)>5000&&Math.min(...ys)<-5000);
  assert.ok(Math.max(...zs)>5000&&Math.min(...zs)<-1000);
});

test('Lv 70 (sector-24) stationary turrets (pursuitRange=0, fields[67]=1) shoot and leave ranged-hold when out of range',()=>{
  const {combat,player}=setupSector(24,{hp:10000});
  const turret=combat.enemies.find(e=>e.active&&e.definition.image.includes('cannon02'));
  assert.ok(turret,'Bit-Blaster active in block 0');
  assert.equal(turret.stationary,true);
  assert.equal(turret.definition.combat.pursuitRange,0);
  const dt=1/SETTINGS.updatesPerSecond;
  // Place player 400 units along +Z from turret within f29=1000 & f68=30 tolerance.
  player.x=turret.x;player.y=turret.y;player.z=turret.z+400;
  for(let i=0;i<10;i++)combat.step(dt);
  assert.ok(combat.events.some(e=>e.type==='enemy-projectile-request'&&e.id===turret.id),'Bit-Blaster fires projectiles');
  // Test ranged-hold exit when off-axis and then outside f29=1000.
  turret.state='ranged-hold';turret.engaged=true;
  player.x=turret.x+200;player.z=turret.z+1200;
  combat.step(dt);
  assert.equal(turret.state,'idle');
  assert.equal(turret.engaged,false);
});

test('Burn!-Burn! (iobj_vigor) & Laser-Beam (iobj_lhuddle) deal group-0 contact damage and Burn!-Burn! repeats across cycles',()=>{
  const {combat,player}=setupSector(24,{hp:5000});
  const fire=combat.enemies.find(e=>e.active&&e.definition.name==='Burn!-Burn!');
  assert.ok(fire,'Burn!-Burn! active in block 0');
  const dt=1/SETTINGS.updatesPerSecond;
  player.x=fire.x;player.y=fire.y;player.z=fire.z;
  for(let i=0;i<15;i++){combat.stepPlayer({},dt);combat.step(dt);}
  const firstHits=combat.events.filter(e=>e.type==='player-hit'&&e.id===fire.id);
  assert.ok(firstHits.length>=1,'Burn!-Burn! damages player standing in fire');
  assert.ok(firstHits[0].damage>0);
  // Wait for player get-up + recovery protection to finish plus next group-0 fire loop.
  for(let i=0;i<150;i++){combat.stepPlayer({},dt);combat.step(dt);}
  const repeatHits=combat.events.filter(e=>e.type==='player-hit'&&e.id===fire.id);
  assert.ok(repeatHits.length>=2,'Burn!-Burn! damages again on subsequent cycles');

  const s20=setupSector(20,{hp:5000});
  s20.combat.enterBlock(1);
  const laser=s20.combat.enemies.find(e=>e.active&&e.definition.name==='Laser-Beam');
  if(laser){
    s20.player.x=laser.x;s20.player.y=laser.y;s20.player.z=laser.z;
    for(let i=0;i<15;i++){s20.combat.stepPlayer({},dt);s20.combat.step(dt);}
    assert.ok(s20.combat.events.some(e=>e.type==='player-hit'&&e.id===laser.id),'Laser-Beam deals contact damage');
  }
});

test('Lv 60 (sector-22) Neutron-Bomb does not rotate, stays stationary, and fires 60s group-31 3000-dmg special even at y>0',()=>{
  const {combat,player}=setupSector(22,{hp:10000});
  const bomb=combat.enemies.find(e=>e.active&&e.definition.name==='Neutron-Bomb');
  assert.ok(bomb,'Neutron-Bomb active in block 0');
  assert.equal(bomb.fixedFacing,true);
  assert.equal(bomb.stationary,true);
  const startFacing=bomb.facing;
  const startPos=[bomb.x,bomb.y,bomb.z];
  // Put Neutron-Bomb on elevated platform (like y=128 spawns) with baseY matching spawned height.
  bomb.y=bomb.baseY=128;
  player.x=bomb.x+300;player.y=128;player.z=bomb.z+300;
  const dt=1/SETTINGS.updatesPerSecond;
  for(let i=0;i<10;i++)combat.step(dt);
  assert.equal(bomb.facing,startFacing,'Neutron-Bomb does not rotate toward player');
  assert.deepEqual([bomb.x,bomb.y,bomb.z],[startPos[0],128,startPos[2]],'Neutron-Bomb does not walk');
  // Hit Neutron-Bomb with melee: recoil direction must not rotate fixedFacing boss.
  combat.hurtEnemy(bomb,10);
  assert.equal(bomb.facing,startFacing,'Hurt recoil does not rotate Neutron-Bomb');
  combat.setAction(bomb,'idle',0);bomb.recoil=null;
  // Advance past 60s cooldown so group 31 triggers at elevated y=128!
  combat.time=61;
  combat.step(dt);
  assert.ok(bomb.pendingSpecial?.group===31||bomb.group===31,'Neutron-Bomb queues group 31 at y=128');
  for(let i=0;i<20;i++)combat.step(dt);
  const blast=combat.events.find(e=>e.type==='player-hit'&&e.id===bomb.id&&e.group===31);
  assert.ok(blast,'Neutron-Bomb group 31 hits player');
  assert.equal(blast.reaction,41);
  assert.ok(blast.damage>=2500,'Neutron-Bomb deals ~3000 damage');
});
