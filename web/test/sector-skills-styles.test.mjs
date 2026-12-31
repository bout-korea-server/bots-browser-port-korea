import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeWorld,SectorSimulation,sectorPlayerSpawn,SETTINGS,sectorModelFile} from '../src/sector-simulation.js';
import {SectorCombat} from '../src/sector-combat.js';
import {nativeNpcDrawStyle,npcStyleColumns,npcStyleActive,setNativeNpcStyle,nativeVipLifeStrike,NPC_STYLE_TFACTOR} from '../src/sector-npc-style.js';
import {nativeActiveSkillFlags,nativeActiveSkillAction,nativeActiveSkillDamage,nativeSkillInputCode,nativeInputChordStep,nativeRushCancelAction,nativeActiveSkillCooldownMs,nativeActiveSkillReady,nativeStartActiveSkillCooldown,nativeAbilityCooldownPercent,MERCENARY_COOLDOWN_MS,nativeRevivalPackReady,nativeHpPackHeal,ACTIVE_SKILL_GROUPS,ACTIVE_SKILL_COOLDOWN_MS,REVIVAL_PACK_IDS,HP_PACK_IDS} from '../src/sector-active-skill.js';
import {combatLabelCode,FIELD_PACK_HUD_RECTS,nativeFieldPackHud} from '../src/sector-feedback.js';
import {revivalPackRequest} from '../server/native-inventory.mjs';

const assets=new URL('../../assets/meshes/',import.meta.url),cache=new Map();
const data=name=>{if(!cache.has(name))cache.set(name,JSON.parse(fs.readFileSync(new URL(name.endsWith('.json')?name:name+'.json',assets),'utf8')));return cache.get(name);};
const def=(c57,c69)=>{const fields=Array(80).fill('0');fields[57]=String(c57);fields[69]=String(c69);return {fields};};

test('5f1330 column-69 styles and the column-57 == 3 height fade',()=>{
  const clock={value:0};
  assert.deepEqual(nativeNpcDrawStyle({definition:def(0,0)}),{mode:'texture',color:null,alpha:1,fade:false});
  assert.equal(nativeNpcDrawStyle({definition:def(1,1)}).mode,'invert');
  const purple=nativeNpcDrawStyle({definition:def(0,3)});
  assert.equal(purple.mode,'modulate');assert.deepEqual(purple.color,[0xa0/255,0x60/255,0xa0/255]);
  assert.deepEqual(nativeNpcDrawStyle({definition:def(3,3)}).color,[1,0xa0/255,0xa0/255]);
  // Blink: <= 1000 ms ADDSMOOTH 0x0f0fff, then plain, and > 2000 ms resets the clock.
  assert.equal(nativeNpcDrawStyle({definition:def(0,2),now:1000,clock}).mode,'addsmooth');
  assert.equal(nativeNpcDrawStyle({definition:def(0,2),now:1500,clock}).mode,'texture');
  assert.equal(nativeNpcDrawStyle({definition:def(0,2),now:2001,clock}).mode,'texture');
  assert.equal(clock.value,2001);
  assert.equal(nativeNpcDrawStyle({definition:def(0,2),now:2500,clock}).mode,'addsmooth');
  assert.equal(NPC_STYLE_TFACTOR.blink,0x0f0fff);
  // Fade only below the player: a = 0xff - min(0xff, ftol(dy)/3).
  assert.equal(nativeNpcDrawStyle({definition:def(3,0),npcY:100,playerY:50}).alpha,1);
  assert.equal(nativeNpcDrawStyle({definition:def(3,0),npcY:0,playerY:300}).alpha,(255-100)/255);
  assert.equal(nativeNpcDrawStyle({definition:def(3,0),npcY:0,playerY:5000}).alpha,0);
  assert.equal(nativeNpcDrawStyle({definition:def(0,0),deathReply:true}).alpha,0x80/255);
});

test('the catalogue rows with non-zero column 57/69 resolve to native styles',()=>{
  const styled=new Map();
  for(let row=1;row<31;row++)for(const record of data('sector-'+row).monsterDefinitions.records)if(npcStyleActive(record))styled.set(record.id,npcStyleColumns(record));
  assert.ok(styled.size>=20,String(styled.size));
  assert.deepEqual(styled.get(56),{column57:0,column69:3});
  for(const {column69} of styled.values())assert.ok([0,1,2,3].includes(column69));
  for(let row=0;row<1;row++)for(const record of data('sector-0').monsterDefinitions.records)assert.equal(npcStyleActive(record),false);
});

test('style uniforms switch the material into SRCALPHA blending for the fade',()=>{
  const u={nativeStyle:{value:0},nativeStyleColor:{value:[1,1,1]},nativeAlpha:{value:1},nativeBaseTransparent:false,nativeBaseBlending:0};
  const material={userData:u,transparent:false,blending:0,needsUpdate:false};
  setNativeNpcStyle(material,{mode:'modulate',color:[1,0.5,0.5],alpha:0.5});
  assert.deepEqual([u.nativeStyle.value,u.nativeAlpha.value,material.transparent,material.blending],[3,0.5,true,1]);
  setNativeNpcStyle(material,{mode:'texture',alpha:1});
  assert.deepEqual([u.nativeStyle.value,material.transparent,material.blending],[0,false,0]);
});

test('block VIP lists flag the spawned NPC (60eaee +0xd14) and halve the 573420 strike',()=>{
  const sector=data('sector-5'),geometry=[];for(const g of sector.geometry)geometry[g.resource]=data(g.file);
  const world=makeWorld(sector,geometry),hero=data('sector-hs');
  const models=new Map([...new Set(sector.monsterDefinitions.records.map(r=>r.image))].map(image=>[image,data(sectorModelFile(image))]));
  const player=new SectorSimulation(world,{motion:hero.motion,spawn:sectorPlayerSpawn(sector,0,world)});
  const combat=new SectorCombat(sector,world,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:0,activeSkill:0,criticalChance:0,evade:0,transDefense:0,transBotAttack:0},hero,models,{random:()=>.5});
  const vipBlock=sector.dungeon.blocks.findIndex(b=>b.vip?.length);
  assert.equal(vipBlock,4);
  combat.enterBlock(vipBlock);
  const vip=combat.enemies.find(e=>e.id===sector.dungeon.blocks[4].vip[0]);
  assert.equal(vip.vip,true);
  assert.ok(combat.enemies.filter(e=>sector.dungeon.blocks[4].valid.includes(e.id)&&e.id!==vip.id).every(e=>!e.vip));
  assert.equal(nativeVipLifeStrike({vip:true,hp:1000,maxHp:1000}),750);
  assert.equal(nativeVipLifeStrike({vip:false,hp:1000,maxHp:1000}),500);
});

test('47ddc0 active skill flags and the 49a2c0 guard+jump selector',()=>{
  assert.deepEqual(nativeActiveSkillFlags(4020001),{stun:1,crush:0,ion:0,rush:0,upper:0});
  assert.deepEqual(nativeActiveSkillFlags(4020002),{stun:0,crush:1,ion:0,rush:0,upper:0});
  assert.equal(nativeActiveSkillFlags(4020003).ion,1);
  assert.equal(nativeActiveSkillFlags(4020021).ion,2);
  assert.equal(nativeActiveSkillFlags(4020020).ion,0,'4020020 matches neither test');
  assert.equal(nativeActiveSkillFlags(4020034).rush,2);
  assert.equal(nativeActiveSkillFlags(4020044).upper,2);
  const ion=nativeActiveSkillFlags(4020003),stun=nativeActiveSkillFlags(4020001);
  assert.equal(nativeActiveSkillAction(ion,{group:0,transformed:false,code:2}),57);
  assert.equal(nativeActiveSkillAction(ion,{group:75,transformed:false,code:2}),58);
  assert.equal(nativeActiveSkillAction(ion,{group:76,transformed:false,code:2}),59);
  assert.equal(nativeActiveSkillAction(ion,{group:7,transformed:false,code:2}),null);
  assert.equal(nativeActiveSkillAction(ion,{group:0,transformed:true,code:2}),null);
  assert.equal(nativeActiveSkillAction(ion,{group:0,transformed:false,code:1}),null);
  assert.equal(nativeActiveSkillAction(stun,{group:28,transformed:false,code:2}),35);
  assert.equal(nativeActiveSkillAction(stun,{group:2,transformed:false,code:2}),null);
  assert.equal(nativeActiveSkillAction(nativeActiveSkillFlags(4020002),{group:31,transformed:false,code:2}),34);
  assert.equal(nativeActiveSkillAction(nativeActiveSkillFlags(4020004),{group:5,transformed:false,code:2}),63);
  assert.equal(nativeActiveSkillAction(nativeActiveSkillFlags(4020005),{group:2,transformed:false,code:2}),66);
  assert.equal(nativeSkillInputCode({guard:true},true),2);
  assert.equal(nativeSkillInputCode({guard:false},true),0);
  // 48a530: x1.5 ftol for 0x39..0x43, II another x1.5.
  assert.equal(nativeActiveSkillDamage(101,57,ion),151);
  assert.equal(nativeActiveSkillDamage(101,57,nativeActiveSkillFlags(4020021)),226);
  assert.equal(nativeActiveSkillDamage(101,35,stun),101);
  assert.equal(nativeActiveSkillDamage(101,8,ion),101);
});

test('the exported starter motions carry the skill clips and the simulation enters them',()=>{
  for(const stem of ['hs','az','gr']){
    const motion=data('sector-'+stem).motion;
    for(const group of ACTIVE_SKILL_GROUPS)assert.ok(motion.groups[group]?.length>0,stem+' '+group);
    assert.equal(Buffer.from(motion.tracks.Bone01,'base64').length,motion.frameCount*64);
  }
  const sector=data('sector-0'),world=makeWorld(sector,data('data--maps--planet01_dun01--0000')),hero=data('sector-hs');
  const player=new SectorSimulation(world,{motion:hero.motion,spawn:sectorPlayerSpawn(sector,0,world)});
  player.activeSkillFlags=nativeActiveSkillFlags(4020003);
  const dt=1/SETTINGS.updatesPerSecond;
  player.step({guard:true},dt);
  player.step({guard:true},dt);
  assert.ok([27,28].includes(player.group));
  for(let i=0;i<3&&player.group!==28;i++)player.step({guard:true},dt);
  player.step({guard:true,jump:true,jumpPressed:true},dt);
  assert.equal(player.group,57);
  for(let i=0;i<hero.motion.groups[57].length+2;i++)player.step({},dt);
  assert.equal(player.group,0);
});

test('RevivalPack: G while down with 4030101..4030104 allows multiple revivals until depleted, and 2b36 is 21 bytes',()=>{
  assert.deepEqual(REVIVAL_PACK_IDS,[4030101,4030102,4030103,4030104]);
  assert.equal(nativeRevivalPackReady({packId:4030100,down:true}),false);
  assert.equal(nativeRevivalPackReady({packId:4030101,count:0,down:true}),false);
  assert.equal(nativeRevivalPackReady({packId:4030102,down:false}),false);
  const sector=data('sector-0'),world=makeWorld(sector,data('data--maps--planet01_dun01--0000')),hero=data('sector-hs');
  const models=new Map([...new Set(sector.monsterDefinitions.records.map(r=>r.image))].map(image=>[image,data(sectorModelFile(image))]));
  const player=new SectorSimulation(world,{motion:hero.motion,spawn:sectorPlayerSpawn(sector,0,world)});
  const combat=new SectorCombat(sector,world,player,{hp:500,attackMin:30,attackMax:35,guardReduction:0,activeSkill:0,criticalChance:0,evade:0,transDefense:0,transBotAttack:0,revivalPack:4030101,revivalPackCount:2},hero,models,{random:()=>.5});
  assert.equal(combat.useRevivalPack(),false,'alive');
  player.x+=200;combat.hp=0;
  assert.equal(combat.dead,true);
  assert.equal(combat.revivalPackReady(),true);
  combat.voidDefeat=true;
  assert.equal(combat.revivalPackReady(),false);
  assert.equal(combat.useRevivalPack(true),true,'a downed spectator can revive while a teammate lives');
  assert.equal(combat.hp,500);assert.equal(combat.dead,false);
  assert.equal(combat.revivalPackCount,1);
  assert.deepEqual([player.x,player.z],[player.spawn[0],player.spawn[2]]);
  assert.equal(combat.events.at(-1).type,'revival-pack');
  combat.hp=0;
  assert.equal(combat.useRevivalPack(),true,'second use succeeds while packs remain');
  assert.equal(combat.revivalPackCount,0);
  combat.hp=0;
  assert.equal(combat.useRevivalPack(),false,'depleted when pack count reaches zero');
  const packet=revivalPackRequest(7,'Pilot');
  assert.equal(packet.length,21);assert.equal(packet.readUInt16LE(0),7);assert.equal(packet.readUInt32LE(2),2);
  assert.equal(packet.subarray(6,11).toString('latin1'),'Pilot');
});

function buildSkillMotion(){
  const groups={},frameMovementParameters=[],frameMetadata=[];
  const addGroup=(id,length,curve=null)=>{
    const first=frameMovementParameters.length;
    groups[id]={first,length};
    for(let i=0;i<length;i++){
      frameMovementParameters.push(curve?curve[i]??0:0);
      frameMetadata.push([0,0,0,0]);
    }
  };
  for(const id of [0,1,2,7,13,14,27,28,29,31,34,35,57,58,59,60,61,62,63,64,73,75])addGroup(id,6);
  for(const id of [4,5,6,76])addGroup(id,6,[12,24,30,24,12,0]);
  addGroup(65,6,[10,25,40,25,10,0]);
  addGroup(66,6,[10,25,40,25,10,0]);
  addGroup(67,6,[10,25,40,25,10,0]);
  return {radius:53,nativeParameters:{'42':10.4,'46':14.133333},groups,frameMovementParameters,frameMetadata,tracks:{}};
}

test('nativeInputChordStep prioritizes Attack 1 > Jump 2 > Transform 3, latches while Guard held, and resets on release',()=>{
  const state={consumed:false,guardTicks:0,attackTicks:0,jumpTicks:0,transTicks:0};
  // Priority Attack (1) > Jump (2) > Transform (3) on simultaneous press while Guard held
  assert.equal(nativeInputChordStep(state,{guard:true,attack:true,jump:true,transform:true}),1);
  assert.equal(state.consumed,true);
  // Latched while Guard stays held
  assert.equal(nativeInputChordStep(state,{guard:true,attack:false,jump:true,transform:false}),0);
  // Releasing Guard clears consumed latch and hold counters
  assert.equal(nativeInputChordStep(state,{guard:false,attack:false,jump:false,transform:false}),0);
  assert.equal(state.consumed,false);
  // Jump (2) > Transform (3)
  assert.equal(nativeInputChordStep(state,{guard:true,attack:false,jump:true,transform:true}),2);
  assert.equal(state.consumed,true);
  nativeInputChordStep(state,{guard:false,attack:false,jump:false,transform:false});
  // Transform (3) alone with Guard
  assert.equal(nativeInputChordStep(state,{guard:true,attack:false,jump:false,transform:true}),3);
});

test('ACTIVE_SKILL_COOLDOWN_MS enforces strict elapsed > durationMs cooldowns per skill type',()=>{
  assert.deepEqual(
    [4020001,4020002,4020003,4020004,4020005].map(id=>ACTIVE_SKILL_COOLDOWN_MS[id]),
    [250,150,130,180,120]
  );
  assert.equal(nativeActiveSkillCooldownMs(4020001),250);
  assert.equal(nativeActiveSkillCooldownMs(4020002),150);
  assert.equal(nativeActiveSkillCooldownMs(4020021),130);
  assert.equal(nativeActiveSkillCooldownMs(4020031),180);
  assert.equal(nativeActiveSkillCooldownMs(4020041),120);

  const cooldown={ready:true,startMs:0,durationMs:180};
  assert.equal(nativeActiveSkillReady(cooldown,0),true);
  assert.equal(nativeAbilityCooldownPercent(cooldown,0),null);
  nativeStartActiveSkillCooldown(cooldown,1000);
  assert.equal(nativeAbilityCooldownPercent(cooldown,1000),0);
  assert.equal(nativeAbilityCooldownPercent(cooldown,1045),25);
  assert.equal(nativeAbilityCooldownPercent(cooldown,1090),50);
  assert.equal(nativeActiveSkillReady(cooldown,1179),false);
  assert.equal(nativeActiveSkillReady(cooldown,1180),false,'native checks elapsed > durationMs, not >=');
  assert.equal(nativeActiveSkillReady(cooldown,1181),true);
  assert.equal(nativeAbilityCooldownPercent(cooldown,1181),null);
  assert.equal(MERCENARY_COOLDOWN_MS,10000);

  const world={ground:()=>0,blocked:()=>false};
  const player=new SectorSimulation(world,{spawn:[0,0,0],motion:buildSkillMotion()});
  player.activeSkillFlags=nativeActiveSkillFlags(4020031);
  player.skillCooldown.durationMs=nativeActiveSkillCooldownMs(4020031);
  // Fire Rush (61) from idle (0)
  player.step({guard:true,jump:true,jumpPressed:true},0.033);
  assert.equal(player.group,61);
  // Force back to idle before cooldown finishes; repeat fails until elapsed > 180 ms
  player.setGroup(0);
  player.step({guard:false,jump:false},0.09); // simTimeMs = 123
  player.step({guard:false,jump:false},0.075); // simTimeMs = 198, startMs = 33, elapsed = 165
  player.step({guard:true,jump:true,jumpPressed:true},0.015); // simTimeMs = 213, elapsed = 180 <= 180 (blocked -> Guard 27, not Rush 61)
  assert.equal(player.group,27,'still on cooldown at exact durationMs boundary (falls back to Guard)');
  player.setGroup(0);
  player.step({guard:false,jump:false},0.005); // simTimeMs = 218, elapsed = 185 > 180
  player.step({guard:true,jump:true,jumpPressed:true},0.033);
  assert.equal(player.group,61,'reactivates once elapsed > durationMs');
});

test('Rush 61/62/64 cancels at tick > 0 into 13 (Jump+Attack), 6/76 (Jump), and 14 (Attack)',()=>{
  assert.equal(nativeRushCancelAction({group:61,tick:0,jumpPressed:true,attackPressed:false,transformed:false,wingRunAbility:0}),null);
  assert.equal(nativeRushCancelAction({group:61,tick:1,jumpPressed:true,attackPressed:true,transformed:false,wingRunAbility:0}),13);
  assert.equal(nativeRushCancelAction({group:62,tick:1,jumpPressed:true,attackPressed:false,transformed:false,wingRunAbility:0}),6);
  assert.equal(nativeRushCancelAction({group:64,tick:2,jumpPressed:true,attackPressed:false,transformed:false,wingRunAbility:1}),76);
  assert.equal(nativeRushCancelAction({group:61,tick:1,jumpPressed:false,attackPressed:true,transformed:false,wingRunAbility:0}),14);

  const world={ground:()=>0,blocked:()=>false};
  const motion=buildSkillMotion();
  for(const [name,wingRunAbility,input,expectedGroup,expectedJumpGroup] of [
    ['Jump+Attack->13',0,{jump:true,jumpPressed:true,attack:true,attackPressed:true},13,6],
    ['Jump->6',0,{jump:true,jumpPressed:true},6,6],
    ['WingRun+Jump->76',1,{jump:true,jumpPressed:true},76,76],
    ['Attack->14',0,{attack:true,attackPressed:true},14,4],
  ]){
    const p=new SectorSimulation(world,{spawn:[0,0,0],motion});
    p.wingRunAbility=wingRunAbility;
    p.activeSkillFlags=nativeActiveSkillFlags(4020031);
    p.step({guard:true,jump:true,jumpPressed:true},0.033); // tick 0 -> activates Rush 61 (frameTime=0.033 -> motionFrame=1)
    assert.equal(p.group,61,name);
    p.step(input,0.033);
    assert.equal(p.group,expectedGroup,name);
    if(expectedJumpGroup!==4)assert.equal(p.jumpGroup,expectedJumpGroup,name);
  }
});

test('airborne active skills 59->60 and 63->64 descend -50/tick, clamp final frame in air, and land; Upper-cut 65..67 uses parabolic curve + 66 walk',()=>{
  const world={ground:()=>0,blocked:()=>false};
  const motion=buildSkillMotion();
  for(const [itemId,airGroup,landGroup] of [[4020021,59,60],[4020031,63,64]]){
    motion.groups[airGroup]={...motion.groups[airGroup],length:3};
    const p=new SectorSimulation(world,{spawn:[0,0,0],motion});
    p.activeSkillFlags=nativeActiveSkillFlags(itemId);
    p.grounded=false;p.y=180;p.setGroup(4);p.jumpGroup=4;
    p.step({guard:true,jump:true,jumpPressed:true},0.033); // tick 0: y 180 -> 130
    assert.equal(p.group,airGroup);
    assert.ok(Math.abs(p.y-130)<1e-6);
    p.step({},0.033); // y 130 -> 80, motionFrame 2
    assert.ok(Math.abs(p.y-80)<1e-6);
    p.step({},0.033); // y 80 -> 30, clip ends while airborne -> clamp final pose
    assert.equal(p.group,airGroup);
    assert.equal(p.grounded,false);
    assert.equal(p.motionFrame,2,'clamps final pose while airborne');
    p.step({},0.033); // y 30 -> 0 -> landing transition
    assert.equal(p.grounded,true);
    assert.equal(p.y,0);
    assert.equal(p.group,landGroup);
  }

  // Upper-cut 65 from idle (curve [10, 25, 40, 25, 10, 0]) and 66 from run moves forward at walk speed
  const u65=new SectorSimulation(world,{spawn:[0,0,0],motion});
  u65.activeSkillFlags=nativeActiveSkillFlags(4020041);
  u65.step({guard:true,jump:true,jumpPressed:true},0.033);
  assert.equal(u65.group,65);
  assert.ok(Math.abs(u65.y-10)<1e-6);
  u65.step({},0.033);
  assert.ok(Math.abs(u65.y-25)<1e-6);

  const u66=new SectorSimulation(world,{spawn:[0,0,0],motion});
  u66.activeSkillFlags=nativeActiveSkillFlags(4020041);
  u66.facing=0; // -sin(0)=0, -cos(0)=-1 => z decreases by walkPerTick (10.4) per tick
  u66.setGroup(2); // running
  u66.step({guard:true,jump:true,jumpPressed:true},0.033);
  assert.equal(u66.group,66);
  assert.ok(Math.abs(u66.z+10.4)<1e-6,'66 walks forward at walkPerTick*1.0');
  assert.ok(Math.abs(u66.y-10)<1e-6,'66 lifts along Upper-cut BON height curve');
});

test('Sector HP Packs (4030201..4030401) heal living bots only, decrement count, and emit PlayUI label 4',()=>{
  assert.deepEqual([...HP_PACK_IDS],[4030201,4030202,4030203,4030301,4030401]);
  assert.equal(nativeHpPackHeal({packId:4030201,count:1,down:false,hp:120,maxHp:900}),780);
  assert.equal(nativeHpPackHeal({packId:4030203,count:1,down:false,hp:100,maxHp:900}),800);
  assert.equal(nativeHpPackHeal({packId:4030301,count:1,down:false,hp:100,maxHp:900}),200);
  assert.equal(nativeHpPackHeal({packId:4030401,count:1,down:false,hp:100,maxHp:900}),400);
  assert.equal(nativeHpPackHeal({packId:4030301,count:1,down:true,hp:0,maxHp:900}),0,'must be alive');
  assert.equal(nativeHpPackHeal({packId:4030301,count:0,down:false,hp:100,maxHp:900}),0,'count must be > 0');
  assert.equal(nativeHpPackHeal({packId:4030301,count:1,down:false,hp:900,maxHp:900}),0,'already full HP');
  assert.equal(combatLabelCode({type:'hp-pack'}),4);

  const world={ground:()=>0,blocked:()=>false};
  const motion=buildSkillMotion();
  const sector={dungeon:{blocks:[{valid:[],exceptional:[],trigger:[],bounds:{xMin:-1000,xMax:1000,zMin:-1000,zMax:1000}}],spawns:[]},monsterPlacements:[],monsterDefinitions:{records:[]}};
  const player=new SectorSimulation(world,{spawn:[0,0,0],motion});
  const combat=new SectorCombat(sector,world,player,{hp:500,attackMin:20,attackMax:30,guardReduction:500,hpPack:4030301,hpPackCount:2},{motion,meshes:[]},new Map(),{progression:false});
  combat.hp=200;
  assert.equal(combat.hpPackReady(),true);
  assert.equal(combat.useHpPack(),true);
  assert.ok(combat.events.some(e=>e.type==='hp-pack'&&combatLabelCode(e)===4));
  assert.equal(combat.hp,400);
  assert.equal(combat.hpPackCount,1);
  // Dead player cannot use HP pack
  combat.hp=0;
  assert.equal(combat.dead,true);
  assert.equal(combat.hpPackReady(),false);
  assert.equal(combat.useHpPack(),false);
});

test('Field Pack HUD (0x5d23c0) renders bottom-left icon, 3 digits, and red row when <= 3',()=>{
  assert.deepEqual(FIELD_PACK_HUD_RECTS.icon,[20,100,60,140]);
  assert.equal(FIELD_PACK_HUD_RECTS.digits.length,3);
  assert.equal(nativeFieldPackHud(0,5),null);
  assert.equal(nativeFieldPackHud(4030101,-1),null);
  assert.deepEqual(nativeFieldPackHud(4030101,12),{itemId:4030101,count:12,row:0,digits:[0,1,2]});
  assert.deepEqual(nativeFieldPackHud(4030104,3),{itemId:4030104,count:3,row:1,digits:[0,0,3]});
  assert.deepEqual(nativeFieldPackHud(4030201,0),{itemId:4030201,count:0,row:1,digits:[0,0,0]});
});

test('Active skills remain usable during a continuous Guard hold after shooting Field-Gun, attacking, or guard entry',()=>{
  const world={ground:()=>0,blocked:()=>false};
  const motion=buildSkillMotion();
  motion.groups[25]={first:0,length:6};
  const simDt=1/60;

  // 1. Shoot Field-Gun while holding Guard -> return to Guard Hold (28) -> fresh Jump triggers Rush (61) without releasing Guard
  {
    const p=new SectorSimulation(world,{spawn:[0,0,0],motion});
    p.activeSkillFlags=nativeActiveSkillFlags(4020031);
    p.fieldGun={ammo:10};
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.group,25,'Field-Gun fired first');
    assert.equal(p.chordState.consumed,true);
    for(let i=0;i<30&&p.group!==28;i++)p.step({guard:true},simDt);
    assert.equal(p.group,28);
    p.step({guard:true,jump:true,jumpPressed:true},simDt);
    assert.equal(p.group,61,'Rush triggers on fresh Jump press while still holding Guard after Field-Gun');
  }

  // 2. Simultaneous Attack + Jump while holding Guard after latch still prioritizes Attack (Field-Gun) over Jump (Rush)
  {
    const p=new SectorSimulation(world,{spawn:[0,0,0],motion});
    p.activeSkillFlags=nativeActiveSkillFlags(4020031);
    p.fieldGun={ammo:10};
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    for(let i=0;i<30&&p.group!==28;i++)p.step({guard:true},simDt);
    assert.equal(p.group,28);
    p.step({guard:true,attack:true,attackPressed:true,jump:true,jumpPressed:true},simDt);
    assert.equal(p.group,25,'Attack > Jump priority preserved on simultaneous press after latch');
  }

  // 3. Punch -> hold Guard + tap Attack during punch (consumes latch) -> reach Guard Hold (28) -> fresh Jump triggers Rush (61)
  {
    const p=new SectorSimulation(world,{spawn:[0,0,0],motion});
    p.activeSkillFlags=nativeActiveSkillFlags(4020031);
    p.step({attack:true,attackPressed:true},simDt);
    assert.equal(p.group,7);
    p.step({guard:true},simDt);
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.chordState.consumed,true);
    for(let i=0;i<40&&p.group!==28;i++)p.step({guard:true},simDt);
    assert.equal(p.group,28);
    p.step({guard:true,jump:true,jumpPressed:true},simDt);
    assert.equal(p.group,61,'Rush triggers in Guard Hold even after earlier latch during punch');
    // Holding Jump continuously never re-triggers Rush once back in Guard Hold
    for(let i=0;i<40&&p.group!==28;i++)p.step({guard:true,jump:true,jumpPressed:false},simDt);
    assert.equal(p.group,28);
    p.step({guard:true,jump:true,jumpPressed:false},simDt);
    assert.equal(p.group,28,'held Jump never repeats active skill');
  }
});
