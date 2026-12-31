import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SectorSimulation,makeWorld,sortNativeObjVolumes,SETTINGS,sectorPlayerSpawn,sectorModelFile,sectorImageStem,sectorTitle,sectorSpawnUnused,volumeContact,nativeCameraObjectVolumes,nativeMonsterCellIndex,nativeMonsterValSupport} from '../src/sector-simulation.js';
import {SectorCombat,SECTOR_REBIRTH_SECONDS} from '../src/sector-combat.js';
import {nativeEnemySpecial} from '../src/sector-enemy-special.js';
import {sectorEquippedParts,sectorEquippedModel,sectorPartFile} from '../src/sector-equipment.js';
import {nativeMapStageOneTexturePath} from '../src/native-geometry.js';

const assets=new URL('../../assets/meshes/',import.meta.url);
const cache=new Map();
const data=name=>{if(!cache.has(name))cache.set(name,JSON.parse(fs.readFileSync(new URL(name.endsWith('.json')?name:name+'.json',assets),'utf8')));return cache.get(name);};
const planet=JSON.parse(fs.readFileSync(new URL('../assets/ui/maps.json',import.meta.url),'utf8')).tables.planet.records;
const hero=data('sector-hs');
const dt=1/SETTINGS.updatesPerSecond;
const character={hp:100000,attackMin:30,attackMax:35,guardReduction:0,activeSkill:0,criticalChance:0,evade:0,transDefense:0,transBotAttack:0};
function load(id){
  const sector=data('sector-'+id);
  const geometry=[];for(const g of sector.geometry)geometry[g.resource]=data(g.file);
  const valGeometry=[];for(const g of sector.valGeometry??[])valGeometry[g.resource]=data(g.file);
  const world=makeWorld(sector,geometry,valGeometry);
  const models=new Map([...new Set(sector.monsterDefinitions.records.map(r=>r.image))].map(image=>[image,data(sectorModelFile(image))]));
  const player=new SectorSimulation(world,{motion:hero.motion,spawn:sectorPlayerSpawn(sector,0,world)});
  const combat=new SectorCombat(sector,world,player,character,hero,models,{random:()=>.5});
  return {sector,world,player,combat};
}
function clearAll(combat){
  for(let round=0;round<80&&!combat.completed;round++){
    for(const id of combat.block.trigger){const e=combat.enemies.find(e=>e.id===id);if(e?.active&&e.hp>0)combat.hurtEnemy(e,e.hp,false);}
    for(let tick=0;tick<200&&!combat.completed;tick++)combat.step(dt);
  }
}

test('Reboot wave four and the final wave can walk out of authored barrel overlaps',()=>{
  const {combat}=load(11);
  const clearance=(enemy,barrel)=>Math.hypot(enemy.x-barrel.x,enemy.z-barrel.z)-
    (enemy.model.motion.radius*enemy.scale+barrel.model.motion.radius*barrel.scale)/2;
  for(const [block,ids] of [[3,[[40,36],[41,37],[42,39],[43,38]]],[4,[[45,37],[47,39]]]]){
    while(combat.blockIndex<block)combat.enterBlock(combat.blockIndex+1);
    const pairs=ids.map(pair=>pair.map(id=>combat.enemies.find(enemy=>enemy.id===id)));
    const barrelState=barrel=>[barrel.active,barrel.hp,barrel.x,barrel.y,barrel.z];
    const initial=pairs.map(([enemy,barrel])=>{
      assert.equal(enemy.active&&barrel.active,true);
      assert.ok(clearance(enemy,barrel)<0,`NPC ${enemy.id} starts inside barrel ${barrel.id}`);
      return barrelState(barrel);
    });
    for(let tick=0;tick<16;tick++){
      const previous=pairs.map(([enemy,barrel])=>clearance(enemy,barrel));
      combat.step(dt);
      for(const [i,[enemy,barrel]] of pairs.entries()){
        assert.ok(clearance(enemy,barrel)>=Math.min(0,previous[i]),`NPC ${enemy.id} moved deeper into barrel ${barrel.id}`);
      }
    }
    for(const [i,[enemy,barrel]] of pairs.entries()){
      assert.ok(clearance(enemy,barrel)>=0,`NPC ${enemy.id} escaped barrel ${barrel.id}`);
      assert.deepEqual(barrelState(barrel),initial[i]);
    }
  }
});

test('Reboot barrel escape can step away from the target and still obeys terrain and barrel entry checks',()=>{
  const {combat,world}=load(11);
  while(combat.blockIndex<3)combat.enterBlock(combat.blockIndex+1);
  const enemy=combat.enemies.find(enemy=>enemy.id===40);
  const barrel=combat.enemies.find(enemy=>enemy.id===36);
  const target={x:barrel.x,z:barrel.z};
  const startX=enemy.x,startZ=enemy.z;
  const distance=enemy.model.motion.nativeParameters['38'];
  combat.setAction(enemy,'chase',2);
  combat.time=1;
  world.monsterMapContact=()=>true;
  assert.equal(combat.navigateEnemy(enemy,distance,target),false);
  assert.deepEqual([enemy.x,enemy.z],[startX,startZ]);

  world.monsterMapContact=(x,z)=>x<=enemy.x||Math.abs(z-startZ)>1;
  assert.equal(combat.navigateEnemy(enemy,distance,target),true);
  assert.equal(enemy.x,startX+distance);
  assert.ok(Math.abs(enemy.z-startZ)<1e-6);
  for(let tick=0;tick<3;tick++)assert.equal(combat.navigateEnemy(enemy,distance,target),true);
  world.monsterMapContact=()=>null;
  assert.equal(combat.probeEnemyStep(enemy,2,distance).blocked,'actor');
});

test('Upper-Hackenn mobile NPCs escape the authored body overlaps in waves four through six',()=>{
  const {combat}=load(26);
  const separation=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)-(a.model.motion.radius*a.scale+b.model.motion.radius*b.scale)/2;
  for(const [block,ids] of [[3,[[21,22]]],[4,[[50,52],[51,53]]],[5,[[57,58]]]]){
    while(combat.blockIndex<block)combat.enterBlock(combat.blockIndex+1);
    const pairs=ids.map(pair=>pair.map(id=>combat.enemies.find(enemy=>enemy.id===id)));
    for(const [a,b] of pairs){
      assert.ok(a.active&&b.active&&separation(a,b)<0);
      const target={x:a.x+(a.x-b.x)*4,z:a.z+(a.z-b.z)*4};
      combat.setAction(a,'chase',2);
      const distance=a.model.motion.nativeParameters['38'];
      assert.ok(Array.from({length:8},(_,direction)=>combat.probeEnemyStep(a,direction,distance).blocked).every(Boolean));
      for(let tick=0;tick<22&&separation(a,b)<0;tick++){
        combat.time+=dt;
        const before=separation(a,b);
        assert.equal(combat.navigateEnemy(a,distance,target),true);
        assert.ok(separation(a,b)>before);
      }
      assert.ok(separation(a,b)>=0,`NPCs ${a.id} and ${b.id} cleared their overlap`);
    }
  }
});

test('the Hackenn chainsaw damages players between its original attack sample points',()=>{
  for(const [map,id,x,z] of [[26,7,-5472,-5600],[28,3,-5600,-4832]]){
    for(const step of [dt,1/60]){
      const {combat,world,player}=load(map);
      combat.enterBlock(1);
      combat.progression=false;
      const blade=combat.enemies.find(enemy=>enemy.id===id);
      combat.enemies=[blade];
      const y=world.playerGround(x,z,300,player.radius,0);
      assert.ok(Number.isFinite(y));
      Object.assign(player,{x,y,z,grounded:true});
      const spawn=[blade.x,blade.y,blade.z];
      for(let tick=0;tick<Math.ceil(8/step);tick++)combat.step(step);
      assert.equal(combat.hp,combat.maxHp,'The idle blade has no active damage window');
      for(let tick=0;tick<Math.ceil(5/step)&&combat.hp===combat.maxHp;tick++)combat.step(step);
      const hits=combat.events.filter(event=>event.type==='player-hit');
      assert.equal(hits.length,1,'The active blade connects across the gap');
      assert.equal(hits[0].id,id);
      assert.equal(hits[0].group,31);
      assert.equal(combat.hp,combat.maxHp-hits[0].damage);
      assert.ok(hits[0].damage>0);
      assert.deepEqual([blade.x,blade.y,blade.z],spawn);
    }
  }
});

test('Sector map numbers are map_planet.bin row positions and each row has an exported sector',()=>{
  assert.equal(planet.length,31);
  assert.deepEqual(planet.map(r=>r.wireId),Array.from({length:31},(_,i)=>i));
  // Column 0 skips 21/24/27/30; row 21 is [Lv58]Main-Core-Elite (id 22).
  assert.equal(planet[21].id,22);assert.equal(planet[30].id,34);
  for(const record of planet){
    const sector=data('sector-'+record.wireId);
    assert.equal(sector.id,record.wireId);
    assert.equal(sector.mapRecord.folder,record.folder);
    assert.equal(sector.mapRecord.dungeon,record.fields[3]);
    assert.equal(sector.mapRecord.cameraObjectSelection,Number(record.fields[11])!==0);
    assert.ok(sector.geometry.length>=1);
    for(const g of sector.geometry)assert.ok(fs.existsSync(new URL(g.file,assets)),g.file);
    for(const image of new Set(sector.monsterDefinitions.records.map(r=>r.image)))
      assert.ok(fs.existsSync(new URL(sectorModelFile(image),assets)),image);
  }
  assert.equal(sectorTitle(planet[0]),'Training Camp');
  assert.equal(sectorTitle(planet[1]),'Training Ring');
  assert.equal(sectorImageStem('..\\iobjs\\iobj_tong'),'iobj_tong');
});

test('all placed Sector render resources and both texture stages resolve to shipped files',()=>{
  const client=new URL('../../assets/game-data/',import.meta.url);
  for(const {wireId} of planet){
    const sector=data('sector-'+wireId);
    const obj=new Map(sector.geometry.map(({resource,file})=>[resource,data(file)]));
    const val=new Map(sector.valGeometry.map(({resource,file})=>[resource,data(file)]));
    const flu=sector.scene.instances.some(i=>i.kind===2)?data('sector-fluids-'+wireId):[];
    const folder=obj.get(sector.geometry[0].resource).source.split('/').slice(0,-1).join('/');
    const valResources=sector.scene.resources.filter(resource=>resource.kind===1);
    for(const instance of sector.scene.instances){
      const {kind,resource}=instance;
      const location=instance.matrix.slice(12,15).join(',');
      const model=kind===0?obj.get(resource):kind===1?val.get(resource):kind===2?flu[resource]:null;
      if(!model&&kind===1){
        const path=folder+'/'+valResources[resource].name;
        if(fs.existsSync(new URL(path,client)))assert.equal(fs.readFileSync(new URL(path,client)).readUInt16LE(0),0,`${path} at ${location}`);
        continue;
      }
      if(kind>2)continue;
      assert.ok(model?.meshes.length,`Sector ${wireId}, kind ${kind}, resource ${resource} at ${location}`);
      for(const mesh of model.meshes){
        if(mesh.texture)assert.ok(fs.existsSync(new URL(mesh.texture,client)),mesh.texture);
        if(mesh.materialFlags===2){
          const stageOne=nativeMapStageOneTexturePath(mesh.texture);
          assert.ok(stageOne&&fs.existsSync(new URL(stageOne,client)),`${model.source} stage 1 texture at ${location}`);
        }
      }
    }
  }
});

test('native OBJ initialization and the VAL fall latch use independent height and plane predicates',()=>{
  const {world,combat}=load(0);
  const volume=world.volumes.find(reference=>reference.kind===0&&reference.nativeTop>10);
  const point=[0,1,2].map(axis=>volume.translation[axis]+(volume.bounds[axis*2]+volume.bounds[axis*2+1])/2);
  assert.equal(world.monsterInitialFloor(...point,1,0),Math.fround(volume.nativeTop+2.5));
  assert.equal(world.monsterInitialFloor(...point,1,1),0);
  assert.equal(nativeMonsterCellIndex({width:4,height:4,tileSize:64},-32,32),5);
  const reference={worldXZ:[0,10,0,10],translation:[0,0,0],planes:[[0,1,0,0]]};
  assert.equal(nativeMonsterValSupport([reference],15,1,5),true);
  assert.equal(nativeMonsterValSupport([reference],15,0,5),false);
  assert.equal(nativeMonsterValSupport([reference],15.01,1,5),false);
  const enemy=combat.enemies[0];
  combat.world={monsterInitialFloor:()=>0,monsterValSupport:()=>false,monsterLanding:()=>null};
  Object.assign(enemy,{x:0,y:14,z:0,baseY:14,fallSpeed:0,supported:false});
  combat.stepEnemySupport(enemy,dt);
  assert.deepEqual([enemy.y,enemy.fallSpeed],[9,5]);
  combat.stepEnemySupport(enemy,dt);
  assert.deepEqual([enemy.y,enemy.baseY,enemy.fallSpeed],[0,0,0]);
  combat.world.monsterValSupport=()=>true;
  enemy.y=14;
  enemy.active=true;
  combat.stepEnemySupport(enemy,dt);
  assert.deepEqual([enemy.y,enemy.supported],[-16,true]);
  for(let i=0;i<17;i++)combat.stepEnemySupport(enemy,dt);
  assert.deepEqual([enemy.y,enemy.hp,enemy.active],[-526,0,false]);
  assert.ok(combat.takeKillReports().some(report=>report.id===enemy.id));
});

test('X-Escape unlocks the first passage when the last required enemy falls into the VAL gap',()=>{
  const {world,combat}=load(10);
  assert.equal(world.blocked(288,4160,1,53),true);
  const [falling,...others]=combat.block.trigger.map(id=>combat.enemies.find(enemy=>enemy.id===id));
  for(const enemy of others)combat.hurtEnemy(enemy,enemy.hp);
  Object.assign(falling,{x:288,y:0,z:4160});
  assert.equal(world.monsterValSupport(falling.x,falling.y,falling.z),true);
  for(let tick=0;tick<200&&combat.blockIndex===0;tick++)combat.step(dt);
  assert.equal(combat.blockIndex,1);
  assert.equal(world.blocked(288,4160,1,53),false);
  assert.equal(world.ground(288,4160),-Infinity);
  const player=new SectorSimulation(world,{spawn:[288,1,4330],motion:hero.motion});
  for(let tick=0;tick<45;tick++)player.step({down:true,jump:tick===7},dt);
  assert.ok(player.z<4096);
  assert.equal(player.grounded,true);
});

test('live NPC walk preflight uses the current VAL cell and does not veto a missing render floor',()=>{
  const {combat,world}=load(0);
  const enemy=combat.enemies[0];
  combat.world={...world,ground:()=>{throw Error('Render floor queried');},getSectorBounds:()=>null,
    monsterMapContact:()=>null,monsterValPreflight:(x,y,z,nextX,nextZ)=>{
      assert.deepEqual([x,y,z],[0,7,0]);
      assert.deepEqual([nextX,nextZ],[0,-10]);
      return true;
    }};
  combat.enemies=[enemy];
  Object.assign(enemy,{x:0,y:7,z:0,group:1,supported:false});
  assert.deepEqual(combat.probeEnemyStep(enemy,0,10),{blocked:'terrain'});
  combat.world.monsterValPreflight=()=>false;
  assert.deepEqual(combat.probeEnemyStep(enemy,0,10),{x:0,z:-10,ground:7});
});

test('projectile camera traversal deduplicates OBJ instances and sorts their raw heights',()=>{
  const scene={width:2,height:2,tileSize:64,grid:{stride:25}};
  const cells=new Uint8Array(100).fill(255);
  for(const [cell,id] of [[0,2],[1,1],[2,2]]){cells[cell*25+19]=id;cells[cell*25+20]=0;}
  const high={nativeTop:12},low={nativeTop:3};
  const objects=new Map([[1,[low]],[2,[high]]]);
  assert.deepEqual(nativeCameraObjectVolumes(scene,cells,objects,()=>true),[low,high]);
  assert.deepEqual(nativeCameraObjectVolumes(scene,cells,objects,([x],radius)=>radius>0||x<0),[high]);
  const {world}=load(0);
  world.updateProjectileVolumes(()=>false);
  assert.deepEqual(world.projectileVolumes,[]);
  const fixed=load(5).world;
  const initial=fixed.projectileVolumes;
  fixed.updateProjectileVolumes(()=>false);
  assert.equal(fixed.projectileVolumes,initial);
});

test('every Sector loads its world, player marker, spawns and clears all blocks',()=>{
  for(const record of planet){
    const {sector,combat,player}=load(record.wireId);
    assert.ok(Number.isFinite(player.y),`${record.name} spawn floor`);
    assert.ok(combat.enemies.length>0,`${record.name} enemies`);
    assert.equal(combat.blockIndex,0);
    clearAll(combat);
    assert.equal(combat.completed,true,`${record.name} clears all ${sector.dungeon.blocks.length} blocks`);
    assert.equal(combat.sectorOutcome,'clear');
  }
});

test('all Sector maps use authored special timers, alternate finishers, and aerial enable fields',()=>{
  const enabledGroups=new Set();
  for(const {wireId} of planet){
    const {combat}=load(wireId);
    combat.progression=false;
    for(const enemy of combat.enemies){
      const {fields}=enemy.definition;
      assert.deepEqual(fields.slice(54,56).map(Number),[0,0]);
      for(const [column,group] of [[47,36],[53,40]]){
        if(Number(fields[column])>0)assert.ok(enemy.model.motion.groups[group]?.length,`${wireId}/${enemy.id}/${group}`);
      }
      for(let group=31;group<=35;group++){
        const {cooldownSeconds}=nativeEnemySpecial(enemy.definition,group);
        if(cooldownSeconds===0)continue;
        enabledGroups.add(group);
        assert.ok(enemy.model.motion.groups[group]?.length,`${wireId}/${enemy.id}/${group}`);
      }
    }
  }
  assert.ok(enabledGroups.has(31));
  assert.ok(enabledGroups.has(32));
});

test('later Sector bosses enter authored specials through the NPC update loop',()=>{
  for(const [map,monster,group] of [[2,26,31],[11,64,32],[29,278,31]]){
    const {combat,player}=load(map);
    combat.progression=false;
    const enemy=combat.enemies.find(e=>e.monster===monster);
    const block=combat.sector.dungeon.blocks.findIndex(b=>b.valid.includes(enemy.id));
    for(let i=1;i<=block;i++)combat.enterBlock(i);
    assert.equal(enemy.active,true);
    combat.enemies=[enemy];
    const {cooldownSeconds}=nativeEnemySpecial(enemy.definition,group);
    Object.assign(player,{x:enemy.x,y:0,z:enemy.z+Math.min(100,enemy.definition.combat.detectionRange/2)});
    enemy.y=0;
    combat.time=cooldownSeconds;
    combat.step(dt);
    assert.equal(enemy.pendingSpecial?.group,group);
    combat.step(dt);
    assert.equal(enemy.group,group);
    assert.ok(combat.events.some(e=>e.type==='enemy-special'&&e.id===enemy.id&&e.group===group));
  }
});

test('authored block VIPs reject recovery 30 and preserve hit timestamps through a rebirth',()=>{
  for(const {wireId} of planet){
    const sector=data('sector-'+wireId);
    const index=sector.dungeon.blocks.findIndex(block=>block.vip?.length);
    if(index<0)continue;
    const {combat}=load(wireId);
    for(let i=1;i<=index;i++)combat.enterBlock(i);
    const enemy=combat.enemies.find(e=>e.active&&e.vip);
    if(!enemy)continue;
    for(let attempt=0;attempt<2;attempt++){
      combat.recordEnemyLightHit(enemy);
      assert.equal(combat.requestEnemyRecovery(enemy),false);
      assert.equal(enemy.recentHitTimes.size,1);
      assert.equal(enemy.deferredRecovery,false);
      if(attempt===0)combat.rebornEnemy(enemy,enemy.definition);
    }
    return;
  }
  assert.fail('No authored Sector VIP found');
});

test('Training Camp preserves its authored start and single map object',()=>{
  const sector=data('sector-0');
  assert.deepEqual(sectorPlayerSpawn(sector,3),[-3552,0,-3360]);
  const world=makeWorld(sector,[data('data--maps--planet01_dun01--0000')]);
  assert.equal(world.fallbackFloor,null);
  const legacy=makeWorld(sector,data('data--maps--planet01_dun01--0000'));
  assert.equal(world.triangles.length,legacy.triangles.length);
});

test('unused -1 spawn rows are skipped and Micro floors come from the kind1 VAL cell objects',()=>{
  const sector=data('sector-2');
  const unused=sector.dungeon.spawns.find(s=>s.monster<0);
  assert.ok(unused&&sectorSpawnUnused(sector,unused.id));
  for(const row of [13,16]){
    const {sector:micro,world}=load(row);
    assert.deepEqual(micro.valGeometry.map(g=>g.name),['0008.val','0009.val','0010.val','0011.val']);
    const floor=data(micro.valGeometry.find(g=>g.name==='0010.val').file.slice(0,-5));
    assert.deepEqual(floor.meshes.map(m=>m.texture.split('/').at(-1)),['0010.vb0','0010.va0']);
    assert.equal(world.fallbackFloor,null,'VAL floor tiles replace the y=0 stand-in');
    const supported=micro.monsterPlacements.filter(p=>Number.isFinite(world.ground(p.position[0],p.position[2])));
    assert.ok(supported.length>=micro.monsterPlacements.length-1,String(row));
    // The marker cells name kind1 instances through the u16 at 21 (4bc970).
    const cells=Buffer.from(micro.scene.grid.hex,'hex'),marker=micro.scene.markers[0];
    const kind1=cells.readUInt16LE(marker.cell*25+21);
    assert.ok(micro.scene.instances.filter(i=>i.kind===1)[kind1],'marker cell names a kind1 instance');
    // Without the VAL meshes the adapted floor still engages.
    const geometry=[];for(const g of micro.geometry)geometry[g.resource]=data(g.file);
    assert.equal(makeWorld(micro,geometry).fallbackFloor,0);
  }
  for(let row=0;row<31;row++)if(row!==13&&row!==16)assert.deepEqual(data('sector-'+row).valGeometry,[],String(row));
});

test('rotated map instances test volumes in the resource frame',()=>{
  // 90-degree yaw: local +X maps to world -Z (row-vector convention).
  const m=[0,0,-1,0, 0,1,0,0, 1,0,0,0, 100,0,200,1];
  const volume={translation:[100,0,200],inverse:[0,0,1,0,1,0,-1,0,0],rotation:m.slice(0,12),bounds:[0,10,0,10,0,10],
    planes:[[1,0,0,-10],[-1,0,0,0],[0,0,1,-10],[0,0,-1,0]]};
  // Local (5,0,5) -> world (100+5, 0, 200-5).
  assert.ok(volumeContact(volume,105,0,195,0));
  assert.equal(volumeContact(volume,105,0,205,0),null);
});

test('p_monai column 59 rebirth chains a gate through its collapse stages',()=>{
  const {sector,combat}=load(18);
  const gate=combat.enemies.find(e=>e.definition.rebirthType>=0&&!e.isObject&&/Gate/.test(e.name));
  assert.ok(gate,'Main-Core has a Gate-Normal spawn');
  const first=gate.monster,next=gate.definition.rebirthType;
  while(!sector.dungeon.blocks[combat.blockIndex].valid.includes(gate.id))combat.enterBlock(combat.blockIndex+1);
  combat.hurtEnemy(gate,gate.hp,false);
  for(let tick=0;tick<300&&gate.monster===first;tick++)combat.step(dt);
  assert.equal(gate.monster,next);assert.equal(gate.active,true);assert.equal(gate.hp,gate.definition.lifeColumn);
  assert.equal(combat.events.some(e=>e.type==='enemy-reborn'&&e.enemy===gate.id),true);
});

test('block rebirth spawns return after the 5000 ms throttle while their block is current',()=>{
  const {sector,combat}=load(18);
  const index=sector.dungeon.blocks.findIndex(b=>b.rebirth.length);
  while(combat.blockIndex<index)combat.enterBlock(combat.blockIndex+1);
  const enemy=combat.enemies.find(e=>e.id===sector.dungeon.blocks[index].rebirth[0]);
  combat.hurtEnemy(enemy,enemy.hp,false);
  for(let tick=0;tick<300&&enemy.active;tick++)combat.step(dt);
  assert.equal(enemy.active,false);assert.ok(enemy.rebirthAt);
  const due=enemy.rebirthAt.time;
  while(combat.time+dt<due)combat.step(dt);
  assert.equal(enemy.active,false);
  combat.step(dt);combat.step(dt);
  assert.equal(enemy.active,true);assert.equal(enemy.hp,enemy.maxHp);
  assert.equal(SECTOR_REBIRTH_SECONDS,5);
});

test('equipped head/body/arm parts replace the starter meshes on the Sector skeleton',()=>{
  assert.deepEqual(sectorEquippedParts(null,1),{});
  assert.deepEqual(sectorEquippedParts({parts:{head:0,body:0,arm:0}},1),{});
  const parts=sectorEquippedParts({parts:{head:1010010,body:0,arm:0}},1);
  assert.deepEqual(parts,{head:'hs_001_head'});
  const head=data('data--models--hs_010_head');
  const model=sectorEquippedModel(hero,{head});
  assert.deepEqual(model.equippedParts,['head']);
  assert.equal(model.meshes.filter(m=>m.part==='head').length,head.meshes.length);
  assert.equal(model.meshes.filter(m=>m.part==='body').length,hero.meshes.filter(m=>m.part==='body').length);
  for(const mesh of model.meshes)assert.ok(Object.hasOwn(hero.motion.tracks,mesh.boneName));
  assert.equal(model.motion,hero.motion);
  // A part naming an unknown bone keeps the starter meshes.
  assert.equal(sectorEquippedModel(hero,{arm:{meshes:[{name:'NoSuchBone'}]}}),hero);
  assert.equal(sectorPartFile('hs_010_head'),'data--models--hs_010_head.json');
});

test('FUN_004b5d50 kind-0 OBJ volume height sort keeps Macro-Passage triggers on playable platforms',()=>{
  const sorted=sortNativeObjVolumes([{id:0,height:2414},{id:1,height:122},{id:2,height:502},{id:3,height:249}]);
  assert.deepEqual(sorted.map(v=>v.height),[122,249,502,2414]);
  for(const row of [17,19]){
    const {world,combat,sector}=load(row);
    const kind0=world.volumes.filter(v=>v.kind===0);
    for(let i=1;i<kind0.length;i++){
      assert.ok(kind0[i].nativeTop>=kind0[i-1].nativeTop,`row ${row} kind-0 volumes sorted ascending`);
    }
    // Block 1 trigger 12 sits beside 833-tall wall Vol 5 on top of 249.46 container Vol 15.
    const e12=combat.enemies.find(e=>e.id===12);
    assert.ok(e12&&Math.abs(e12.y-251.96)<1,`row ${row} trigger 12 spawns on container (~252), not wall 835.6 (got ${e12?.y})`);
    // Blocks 2, 4, 5, 7 triggers sit beside 2414.6-tall corridor walls on 378.4 / 502.1 platforms.
    for(const [id,expectedY] of [[14,380.86],[15,380.86],[18,504.58],[19,504.58],[22,504.58],[37,504.58],[51,504.58],[52,504.58]]){
      const enemy=combat.enemies.find(e=>e.id===id);
      if(!enemy)continue;
      assert.ok(Math.abs(enemy.y-expectedY)<1,`row ${row} trigger ${id} spawns at ~${expectedY}, not 2417.1 (got ${enemy.y})`);
    }
    // Every trigger enemy across all blocks spawns on a reachable height (< 800).
    for(const block of sector.dungeon.blocks){
      for(const id of block.trigger){
        const enemy=combat.enemies.find(e=>e.id===id);
        if(!enemy)continue;
        assert.ok(enemy.y<800,`row ${row} block ${block.id} trigger ${id} reachable (y=${enemy.y})`);
      }
    }
  }
});
