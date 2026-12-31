import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SectorSimulation,makeWorld,sectorMonsterSpawns,sectorMercenarySpawn,SETTINGS} from '../src/sector-simulation.js';
import {SectorCombat,decodeCombatMotion,sweptAttackHit} from '../src/sector-combat.js';
const data=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
const sector=data('sector-0'),hero=data('sector-hs');
const models=new Map(['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04','..\\iobjs\\iobj_tong'].map(name=>[name,data('sector-'+(name.startsWith('..')?'iobj_tong':name))]));
const dt=1/SETTINGS.updatesPerSecond;
function finishDeathActions(combat){
  for(let tick=0;tick<200&&combat.enemies.some(e=>e.active&&e.hp===0);tick++)combat.step(dt);
  assert.ok(combat.enemies.every(e=>!e.active||e.hp>0),'death actions finish within the authored clip budget');
}
function fixture(){
  const world=makeWorld(sector,data('data--maps--planet01_dun01--0000'));
  const player=new SectorSimulation(world,{motion:hero.motion});
  const combat=new SectorCombat(sector,world,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},hero,models,{random:()=>.5});
  const clearTriggers=()=>{for(const id of combat.block.trigger){const e=combat.enemies.find(e=>e.id===id);combat.hurtEnemy(e,e.hp,false);}finishDeathActions(combat);};
  return {world,player,combat,clearTriggers};
}

test('Time Over freezes combat and preserves surviving enemies until the result screen',()=>{
  const {combat,player}=fixture();
  const snapshot=()=>({time:combat.time,hp:combat.hp,alive:combat.alive,block:combat.blockIndex,x:player.x,z:player.z});
  const before=snapshot();
  combat.applySectorTimeOver();
  combat.applySectorTimeOver();
  assert.equal(combat.sectorOutcome,'timeout');
  assert.equal(combat.terminalConfirmed,true);
  assert.equal(combat.sectorCleanupPending,false);
  assert.equal(combat.canControl,false);
  for(let i=0;i<60;i++){
    combat.stepPlayer({right:true,attack:true},dt);
    combat.step(dt);
  }
  assert.deepEqual(snapshot(),before);
});

test('all declared blocks use original spawn IDs and the exceptional reserve stays off the floor',()=>{
  const {combat,world}=fixture();assert.equal(combat.enemies.length,38);assert.equal(combat.alive,7);
  assert.equal(combat.enemies.find(e=>e.id===37).reserved,true);assert.equal(combat.enemies.find(e=>e.id===37).active,false);
  assert.equal(combat.enemies.find(e=>e.id===38),undefined,'unused Boot-Killer is not spawned');
  assert.equal(combat.enemies.find(e=>e.id===7).hp,273);assert.equal(combat.enemies.find(e=>e.id===36).hp,1299);
  const invalid=structuredClone(sector);invalid.dungeon.blocks[3].exceptional=[];
  assert.throws(()=>sectorMonsterSpawns(invalid,world,[37]),/no recovered floor/);
});

test('native trigger masks advance each section once without restoring player HP',()=>{
  const {combat,clearTriggers}=fixture();combat.hp=713;
  const sections=[combat.blockIndex];
  for(let i=0;i<3;i++){
    const ids=[...combat.block.trigger],last=ids.pop();
    for(const id of ids){const e=combat.enemies.find(e=>e.id===id);combat.hurtEnemy(e,e.hp,false);}
    finishDeathActions(combat);assert.equal(combat.blockIndex,i);assert.equal(combat.triggerRemaining,1);
    const e=combat.enemies.find(e=>e.id===last);combat.hurtEnemy(e,e.hp,false);
    combat.step(dt);assert.equal(combat.triggerRemaining,1);assert.equal(combat.blockIndex,i);
    finishDeathActions(combat);
    sections.push(combat.blockIndex);assert.equal(combat.hp,713);
    assert.ok(combat.enemies.filter(e=>e.active&&e.hp>0).every(e=>combat.block.valid.includes(e.id)||e.isObject));
  }
  assert.deepEqual(sections,[0,1,2,3]);assert.equal(combat.completed,false);assert.deepEqual(combat.block.trigger,[36]);
  clearTriggers();assert.equal(combat.completed,true);assert.equal(combat.canControl,false);
  combat.step(1/SETTINGS.updatesPerSecond);assert.equal(combat.events.filter(e=>e.type==='sector-cleared').length,1);
});

test('barrel is optional and survives the section change; final completion needs the boss',()=>{
  const {combat,clearTriggers}=fixture();clearTriggers();clearTriggers();
  const barrel=combat.enemies.find(e=>e.id===18);assert.equal(barrel.active,true);assert.equal(barrel.hp,1);assert.equal(barrel.scale,.9);
  clearTriggers();assert.equal(combat.blockIndex,3);assert.equal(barrel.hp,1);assert.equal(barrel.active,true);
  for(const e of combat.enemies.filter(e=>e.active&&e.hp>0&&e.id!==36&&!e.isObject))combat.hurtEnemy(e,e.hp,false);
  combat.step(1/SETTINGS.updatesPerSecond);assert.equal(combat.completed,false);assert.equal(combat.triggerRemaining,1);
  const boss=combat.enemies.find(e=>e.id===36);combat.hurtEnemy(boss,boss.hp,false);combat.step(dt);
  assert.equal(combat.sectorOutcome,null);
  for(let tick=0;tick<200&&boss.state!=='death';tick++)combat.step(dt);
  assert.equal(boss.state,'death');assert.equal(combat.triggerRemaining,1);
  for(let tick=1;tick<boss.model.motion.groups[22].length;tick++)combat.step(dt);
  assert.equal(combat.sectorOutcome,null);assert.equal(boss.active,true);
  combat.step(dt);
  assert.equal(combat.sectorOutcome,'clear');assert.equal(boss.active,false);
  assert.equal(barrel.hp,1);assert.equal(combat.kills,36);assert.equal(combat.objectsDestroyed,0);
});

test('a lethal hit during the final trigger death resolves as defeat after the player death action',()=>{
  const {combat,clearTriggers}=fixture();
  for(let i=0;i<3;i++)clearTriggers();
  const boss=combat.enemies.find(e=>e.id===36);
  combat.hurtEnemy(boss,boss.hp,false);
  boss.group=7;combat.hurtPlayer(boss,combat.hp);boss.group=17;
  assert.equal(combat.dead,true);assert.equal(combat.sectorOutcome,null);
  for(let i=0;i<600&&!combat.defeatReady;i++)combat.step(dt);
  assert.equal(combat.sectorOutcome,'die');assert.equal(combat.completed,false);
  assert.equal(combat.events.some(e=>e.type==='sector-cleared'),false);
  const survivor=combat.enemies.find(e=>e.active&&e.hp>0);
  combat.acknowledgeSectorOutcome();
  assert.equal(combat.sectorCleanupPending,false);assert.ok(survivor.hp>0);
});

test('acknowledged clear applies action 19 once to surviving local slots without awarding kills',()=>{
  const {combat,clearTriggers}=fixture();
  for(let i=0;i<3;i++)clearTriggers();
  const barrel=combat.enemies.find(e=>e.id===18);
  const survivors=combat.enemies.filter(e=>e.active&&e.hp>0&&e.id!==36&&!e.isObject);
  const [remote,local]=survivors;
  remote.ownerSlot=1;
  const facing=local.facing;
  clearTriggers();
  combat.takeKillReports();
  const {kills,objectsDestroyed,damageDealt,sectorHitCredit}=combat;
  assert.equal(combat.sectorOutcome,'clear');assert.ok(local.hp>0);
  combat.acknowledgeSectorOutcome();
  assert.equal(local.group,19);assert.equal(local.facing,facing);assert.equal(local.hp,0);
  assert.equal(barrel.group,19);assert.equal(remote.hp,remote.maxHp);
  assert.equal(combat.sectorCleanupPending,true);
  combat.step(dt);
  const time=local.frameTime;
  combat.acknowledgeSectorOutcome();
  assert.equal(local.frameTime,time);
  assert.deepEqual(combat.takeKillReports(),[{id:18,monster:82,slot:combat.localPlayerSlot}]);
  finishDeathActions(combat);
  assert.equal(combat.sectorCleanupPending,false);
  assert.equal(local.state,'dead');assert.equal(barrel.state,'dead');
  assert.deepEqual([combat.kills,combat.objectsDestroyed,combat.damageDealt,combat.sectorHitCredit],
    [kills,objectsDestroyed,damageDealt,sectorHitCredit]);
});

test('Sector death report credit accumulates raw damage using the native float weights',()=>{
  const {combat}=fixture();
  const [first,second]=combat.enemies;
  combat.hurtEnemy(first,59);
  assert.equal(combat.sectorHitCredit,0);
  combat.hurtEnemy(first,1);
  assert.equal(combat.sectorHitCredit,1);
  const fields=[...second.definition.fields];fields[7]='-1';
  second.definition={...second.definition,fields};
  combat.hurtEnemy(second,60);
  assert.equal(combat.sectorHitCredit,7);
  combat.restart();
  assert.equal(combat.sectorHitCredit,0);
});

test('section bounds unlock cumulatively and block early passage even while jumping',()=>{
  const {world,player,combat,clearTriggers}=fixture();
  assert.deepEqual(combat.bounds,{xMin:-4096,xMax:-128,zMin:-4032,zMax:3520});
  assert.equal(world.blocked(-100,-3296,0,53),true);assert.equal(world.blocked(-100,-3296,500,53),true);
  player.x=-200;player.z=-3296;player.y=world.ground(player.x,player.z);for(let i=0;i<60;i++)player.step({right:true,run:true},1/SETTINGS.updatesPerSecond);
  assert.ok(player.x<= -181);
  clearTriggers();assert.equal(combat.bounds.xMax,1152);assert.equal(world.blocked(-100,-3296,0,53),false);
  clearTriggers();assert.equal(combat.bounds.xMax,2624);clearTriggers();assert.equal(combat.bounds.xMax,4032);assert.equal(combat.bounds.xMin,-4096);
});

test('additional models have finite tracks, attack markers and usable swept body geometry',()=>{
  const h=decodeCombatMotion(hero);
  for(const name of ['planet01_mon02','planet01_mon04']){
    const m=decodeCombatMotion(models.get(name));let hit=false;
    for(let f=1;f<m.motion.groups[7].length;f++)for(const z of [40,80,120,160]){
      if(sweptAttackHit(m,{x:0,y:0,z:0,facing:0,group:7,frame:f},h,{x:0,y:0,z:-z,facing:0,group:0,frame:0}))hit=true;
    }
    assert.ok(hit,name);
    for(const track of m.motion.decoded.values())assert.ok(track.every(Number.isFinite));
  }
  const barrel=models.get('..\\iobjs\\iobj_tong'),body=barrel.motion.references[0];
  assert.equal(body.points.length,8);assert.equal(body.planeBytesHex.length,192);
  assert.ok(body.planes.flat().includes(null),'original NaN plane normals are preserved as bytes, not invalid JSON');
  assert.ok(body.points.flat().every(Number.isFinite));
  decodeCombatMotion(barrel);let hit=false;
  for(const x of [-40,0,40])for(const z of [-80,-40,0,40])for(let f=1;f<hero.motion.groups[11].length;f++){
    if(sweptAttackHit(h,{x,y:100,z,facing:0,group:11,frame:f},barrel,{x:0,y:0,z:0,facing:0,group:0,frame:0,scale:.9}))hit=true;
  }
  assert.ok(hit,'original barrel body is hittable without its invalid planes');
});

test('iobj_tong barrels obey native 5d72b0 face sweep: ground side attacks miss while jump attacks from above destroy them',()=>{
  const barrel=decodeCombatMotion(models.get('..\\iobjs\\iobj_tong'));
  const lbox=decodeCombatMotion(data('sector-iobj_lbox'));
  const flat={ground:()=>0,blocked:()=>false};
  for(const stem of ['az','gr','hs']){
    const starter=decodeCombatMotion(data('sector-'+stem));
    for(const scale of [.9,1]){
      const sep=(starter.motion.radius+barrel.motion.radius*scale)/2;
      // Standing ground melee attacks (7..10, 14, 33) sweep purely vertically below
      // the barrel's top face (y=131.4 / 146.0) and iobj_tong has no bottom face.
      for(const group of [7,8,9,10,14,33]){
        const clip=starter.motion.groups[group];
        for(let deg=0;deg<360;deg+=45){
          const rad=deg*Math.PI/180;
          const px=Math.sin(rad)*(sep+1),pz=Math.cos(rad)*(sep+1);
          for(let f=1;f<clip.length;f++){
            assert.equal(
              sweptAttackHit(starter,{x:px,y:0,z:pz,facing:rad,group,frame:f},barrel,{x:0,y:0,z:0,facing:0,group:0,frame:0,scale}),
              false,`${stem} ground group ${group} scale ${scale} deg ${deg} frame ${f} must not hit barrel from side`
            );
          }
        }
      }
      // Jump attack from above crosses the authored top face at both 30Hz and 60Hz.
      for(const stepDt of [dt,1/60]){
        const player=new SectorSimulation(flat,{spawn:[0,0,sep+2],motion:starter.motion});
        const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},starter,models,{random:()=>.5,progression:false});
        const target=combat.enemies.find(e=>e.id===18);
        combat.enemies=[target];
        Object.assign(target,{active:true,hp:1,maxHp:1,scale,x:0,y:0,z:0,facing:0,group:0,state:'idle',frameTime:0});
        player.facing=0;
        // Ground side attacks fail to break the barrel.
        for(let i=0;i<Math.round(.8/stepDt);i++){
          combat.stepPlayer({attack:i%Math.round(.25/stepDt)===0},stepDt);
          combat.step(stepDt);
        }
        assert.equal(target.hp,1,`${stem} scale ${scale} @${Math.round(1/stepDt)}Hz ground attacks must leave barrel intact`);
        assert.equal(combat.objectsDestroyed,0);
        // Jump attack from above breaks the barrel and queues its drop/kill report.
        player.x=0;player.z=sep+2;player.y=0;player.facing=0;player.setGroup(0);
        combat.stepPlayer({jump:true},stepDt);combat.step(stepDt);
        const attackTick=Math.max(1,Math.round((1/30)/stepDt));
        for(let i=1;i<Math.round(1.2/stepDt)&&target.hp>0;i++){
          combat.stepPlayer({attack:i===attackTick},stepDt);
          combat.step(stepDt);
        }
        assert.equal(target.hp,0,`${stem} scale ${scale} @${Math.round(1/stepDt)}Hz jump attack must destroy barrel`);
        assert.equal(combat.objectsDestroyed,1);
        assert.deepEqual(combat.takeKillReports(),[{id:18,monster:82,slot:0}]);
      }
    }
    // Closed-body iobj_lbox crates keep their authored bottom face and remain hittable on the ground.
    const lboxSep=(starter.motion.radius+lbox.motion.radius)/2;
    let lboxHit=false;
    for(let f=1;f<starter.motion.groups[7].length;f++){
      if(sweptAttackHit(starter,{x:0,y:0,z:lboxSep+1,facing:0,group:7,frame:f},lbox,{x:0,y:0,z:0,facing:0,group:0,frame:0,scale:1})){
        lboxHit=true;break;
      }
    }
    assert.ok(lboxHit,`${stem} ground attack still hits closed-body iobj_lbox`);
  }
});

test('Macro-Storage and other no-VAL Sector maps keep solid Y=0 base floors and block barrel clipping',()=>{
  const sec14=data('sector-14');
  const geom14=[data('data--maps--planet12_dun02--0000')];
  const world14=makeWorld(sec14,geom14);
  // Previously unblocked visual mesh seams (e.g. z=-1088, x=1856) must stay solid at Y=0.
  for(const [x,z]of [[-3200,-1088],[1280,-1088],[1856,-3200],[2816,-192]]){
    assert.equal(world14.playerGround(x,z,50,53,0),0,`Macro-Storage seam (${x},${z}) must be solid Y=0`);
  }
  let holes=0;
  for(let x=-3520;x<=3200;x+=64)for(let z=-3456;z<=192;z+=64){
    if(world14.blocked(x,z,0,53))continue;
    const pg=world14.playerGround(x,z,50,53,0);
    if(!Number.isFinite(pg))holes++;
    assert.ok(pg>=0,`Macro-Storage (${x},${z}) must stay >= 0 so player stays aligned with Y=0 barrels (got ${pg})`);
  }
  assert.equal(holes,0,'Macro-Storage must have zero unblocked floor holes');

  // Player walking toward a ground barrel in Macro-Storage stays at Y=0 and stops at body separation without clipping.
  const models14=new Map(models);
  for(const def of sec14.monsterDefinitions.records){
    if(!def.image||models14.has(def.image))continue;
    const stem=def.image.split(/[\\/]/).pop();
    const p=new URL('../../assets/meshes/sector-'+stem+'.json',import.meta.url);
    if(fs.existsSync(p))models14.set(def.image,JSON.parse(fs.readFileSync(p,'utf8')));
  }
  const player=new SectorSimulation(world14,{spawn:sec14.playerStarts[0].position,motion:hero.motion});
  const combat=new SectorCombat(sec14,world14,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},hero,models14,{random:()=>.5,progression:false});
  const barrel=combat.enemies.find(e=>e.id===14);
  barrel.active=true;
  player.x=barrel.x+180;player.z=barrel.z;player.y=world14.playerGround(player.x,player.z,72,53,0);
  assert.equal(player.y,0);assert.equal(barrel.y,0);
  for(let i=0;i<30;i++){combat.stepPlayer({left:true},dt);combat.step(dt);}
  assert.ok(player.x>barrel.x+100,`player must stop outside barrel instead of clipping through (x=${player.x}, barrel.x=${barrel.x})`);
  for(let i=0;i<30;i++){combat.stepPlayer({left:true,attack:i%8===0},dt);combat.step(dt);}
  assert.equal(barrel.hp,1,'ground side attacks must not destroy Macro-Storage barrel');
  // Wait for any swing to finish, then jump-attack from above.
  for(let i=0;i<20&&player.group!==0;i++){combat.stepPlayer({},dt);combat.step(dt);}
  combat.stepPlayer({jump:true},dt);combat.step(dt);
  for(let i=1;i<35&&barrel.hp>0;i++){combat.stepPlayer({attack:i===1},dt);combat.step(dt);}
  assert.equal(barrel.hp,0,'jump attack from above destroys Macro-Storage barrel');
});

test('mercenaries ignore open-body iobj_tong barrels instead of getting stuck, follow owner, and still attack monsters and closed-body objects',()=>{
  const mercCatalog=data('sector-mercenaries');
  const fieldGunAssets=data('sector-field-guns');
  const bulletEffects=data('sector-bullet-effects');
  const lboxModel=decodeCombatMotion(data('sector-iobj_lbox'));
  const cannonModel=decodeCombatMotion(data('sector-iobj_cannon01'));
  const flat={ground:()=>0,blocked:()=>false};
  const mercModels=new Map(models);
  for(const [k,v]of mercModels.entries())mercModels.set(k,decodeCombatMotion(v));
  mercModels.set('..\\iobjs\\iobj_lbox',lboxModel);
  mercModels.set('..\\iobjs\\iobj_cannon01',cannonModel);
  for(const rec of mercCatalog.records){
    const base=rec.image.split(/[\\/]/).pop();
    mercModels.set(rec.image,decodeCombatMotion(data('sector-'+base)));
  }

  // 1. Every Sector mercenary ignores an adjacent iobj_tong barrel and follows its owner instead of getting stuck punching it.
  for(const packId of [4050801,4050901,4051001,4051101,4051201,4051301,4051401,4051701,4052101]){
    const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
    const merc=sectorMercenarySpawn(mercCatalog,packId,0,[0,0,0]);
    const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},hero,mercModels,{
      random:()=>0.5,progression:false,mercenary:merc,fieldGunBullets:fieldGunAssets.bullets,bulletEffects,
    });
    const barrel=combat.enemies.find(e=>e.isObject);
    combat.enemies=[barrel,combat.mercenary];
    Object.assign(barrel,{x:0,y:0,z:-100,active:true,hp:1,maxHp:1});
    combat.receiveMercenaryActivation();
    Object.assign(combat.mercenary,{x:0,y:0,z:0});
    assert.equal(combat.enemySpecialTarget(combat.mercenary),null,`${merc.name} must not lock onto iobj_tong barrel`);
    // Move owner beyond the 128-unit (16384 sq) follow leash while the barrel stays right next to the mercenary.
    player.x=0;player.z=260;
    assert.equal(combat.mercenaryCanFollowOwner(combat.mercenary),true,`${merc.name} must still follow owner near iobj_tong barrel`);
    for(let t=0;t<90;t++){combat.stepPlayer({},dt);combat.step(dt);}
    assert.ok(combat.mercenary.z>100,`${merc.name} must follow owner past z=100 instead of staying stuck at barrel (z=${combat.mercenary.z})`);
    assert.equal(barrel.hp,1,`${merc.name} leaves untouched iobj_tong barrel alone`);
  }

  // 2. When a barrel is closer than a real monster, mercenaries skip the barrel and target/damage the real monster.
  {
    const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
    const merc=sectorMercenarySpawn(mercCatalog,4050801,0,[0,0,0]); // OpsTeam (jmp%=0)
    const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},hero,mercModels,{
      random:()=>0.5,progression:false,mercenary:merc,
    });
    const barrel=combat.enemies.find(e=>e.isObject);
    const mob=combat.enemies.find(e=>!e.isObject&&e.id<128);
    combat.enemies=[barrel,mob,combat.mercenary];
    Object.assign(barrel,{x:0,y:0,z:-90,active:true,hp:1,maxHp:1});
    Object.assign(mob,{x:200,y:0,z:0,active:true,hp:200,maxHp:200});
    combat.receiveMercenaryActivation();
    Object.assign(combat.mercenary,{x:0,y:0,z:0});
    assert.equal(combat.enemySpecialTarget(combat.mercenary)?.actor,mob,'OpsTeam skips closer barrel and selects real monster');
  }

  // 3. Closed-body objects (iobj_lbox crate and iobj_cannon01 turret) remain targetable and destroyable by mercenaries.
  for(const [image,model]of [['..\\iobjs\\iobj_lbox',lboxModel],['..\\iobjs\\iobj_cannon01',cannonModel]]){
    const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
    const merc=sectorMercenarySpawn(mercCatalog,4050801,0,[0,0,0]); // OpsTeam
    const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},hero,mercModels,{
      random:()=>0.5,progression:false,mercenary:merc,
    });
    const obj=combat.enemies.find(e=>e.isObject);
    obj.image=image;obj.model=model;
    combat.enemies=[obj,combat.mercenary];
    Object.assign(obj,{x:0,y:0,z:-120,active:true,hp:1,maxHp:1});
    combat.receiveMercenaryActivation();
    Object.assign(combat.mercenary,{x:0,y:0,z:0});
    assert.equal(combat.enemySpecialTarget(combat.mercenary)?.actor,obj,`OpsTeam still targets closed-body ${image}`);
    for(let t=0;t<90&&obj.hp>0;t++){combat.stepPlayer({},dt);combat.step(dt);}
    assert.equal(obj.hp,0,`OpsTeam destroys closed-body ${image}`);
  }
});

test('retry clears later sections, completion, kills and bounds without progression writes',()=>{
  const {combat,clearTriggers}=fixture();for(let i=0;i<4;i++)clearTriggers();assert.equal(combat.completed,true);
  combat.restart();assert.equal(combat.blockIndex,0);assert.equal(combat.completed,false);assert.equal(combat.hp,1000);
  assert.equal(combat.kills,0);assert.equal(combat.alive,7);assert.equal(combat.bounds.xMax,-128);
  assert.ok(combat.enemies.filter(e=>e.active).every(e=>e.id<7));
});

test('destroying a block trigger destroys surviving non-exceptional enemies via action 19 -> 22 instead of instant vanish (0x5df370)',()=>{
  const custom=structuredClone(sector);
  // Make block 0 gated by spawn 0 alone while spawns 1..5 are ordinary survivors and spawn 6 is exceptional.
  custom.dungeon.blocks[0].trigger=[0];
  custom.dungeon.blocks[0].exceptional=[6];
  const world=makeWorld(custom,data('data--maps--planet01_dun01--0000'));
  const player=new SectorSimulation(world,{motion:hero.motion});
  const combat=new SectorCombat(custom,world,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0},hero,models,{random:()=>.5});
  const trigger=combat.enemies.find(e=>e.id===0);
  const survivor=combat.enemies.find(e=>e.id===1);
  const rebornSurvivor=combat.enemies.find(e=>e.id===2);
  const exceptional=combat.enemies.find(e=>e.id===6);
  // Give survivor 2 a rebirthType to verify block cleanup does not spawn a post-block rebirth.
  rebornSurvivor.definition={...rebornSurvivor.definition,rebirthType:combat.sector.monsterDefinitions.records.find(d=>d.id!==rebornSurvivor.monster&&models.has(d.image)).id};
  const startFacing=survivor.facing;

  combat.hurtEnemy(trigger,trigger.hp,false);
  for(let tick=0;tick<200&&combat.blockIndex===0;tick++)combat.step(dt);
  assert.equal(combat.blockIndex,1,'killing the sole trigger unlocks the next section');
  assert.equal(combat.bounds.xMax,1152,'bounds unlock so the player can continue');
  assert.equal(combat.sectorCleanupPending,false,'block cleanup does not stall terminal clear handoff');

  // Surviving non-exceptional enemies stay active and enter knockback recoil (19) with HP 0.
  assert.equal(survivor.active,true,'survivor does not vanish instantly');
  assert.equal(survivor.hp,0);
  assert.equal(survivor.state,'dying');
  assert.equal(survivor.group,19);
  assert.equal(survivor.facing,startFacing);
  assert.equal(survivor.blockCleanup,true);
  assert.equal(rebornSurvivor.active,true);
  assert.equal(rebornSurvivor.state,'dying');
  assert.equal(rebornSurvivor.group,19);
  assert.ok(combat.events.some(e=>e.type==='block-cleanup'&&e.id===survivor.id&&e.group===19));

  // Exceptional actor stays alive across the block change.
  assert.equal(exceptional.active,true);
  assert.ok(exceptional.hp>0);
  assert.ok(!exceptional.blockCleanup);

  // Only the trigger kill is counted/reported; block cleanup awards no kill or 2b3a drop report.
  assert.equal(combat.kills,1);
  assert.deepEqual(combat.takeKillReports(),[{id:0,monster:trigger.monster,slot:combat.localPlayerSlot}]);

  // Step through recoil (19) into death (22), then through death (22) to dead (active=false).
  let sawDeath22=false;
  for(let tick=0;tick<200&&survivor.active;tick++){
    combat.step(dt);
    if(survivor.state==='death'&&survivor.group===22&&survivor.active)sawDeath22=true;
  }
  assert.equal(sawDeath22,true,'survivor transitions from action 19 into death action 22 while still active');
  assert.equal(survivor.active,false);
  assert.equal(survivor.state,'dead');
  assert.equal(survivor.group,22);

  // Finish any remaining block-cleanup clips and verify rebornSurvivor did NOT rebirth.
  finishDeathActions(combat);
  assert.equal(rebornSurvivor.active,false,'block cleanup suppresses rebirthType respawn');
  assert.equal(rebornSurvivor.state,'dead');
  assert.equal(combat.kills,1);
  assert.deepEqual(combat.takeKillReports(),[]);
});
