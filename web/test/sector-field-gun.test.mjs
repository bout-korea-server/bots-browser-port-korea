import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {SectorCombat,decodeCombatMotion} from '../src/sector-combat.js';
import {SectorSimulation,SETTINGS} from '../src/sector-simulation.js';
import {FIELD_GUN_ACTION,FIELD_GUN_AMMO_DROP,FIELD_GUN_HUD_RECTS,NATIVE_FIELD_GUN_SPAWN_OPCODE,NATIVE_FIELD_GUN_SPAWN_SIZE,NATIVE_FIELD_GUN_IMPACT_OPCODE,NATIVE_FIELD_GUN_IMPACT_SIZE,NATIVE_FIELD_GUN_NO_BULLET_ARGUMENT,nativeFieldGunHud,nativeFieldGunLoadout,nativeFieldGunBlocked,nativeFieldGunReady,nativeFieldGunSpawnPacket,nativeFieldGunReceive,nativeFieldGunImpactPacket,nativeFieldGunImpactReceive,SectorFieldGun} from '../src/sector-field-gun.js';
import {SectorDropField} from '../src/sector-drops.js';
import {decodeNativeMatchPacket} from '../src/sector-net.js';

const bytes=path=>readFileSync(new URL('../../'+path,import.meta.url));
const asset=name=>JSON.parse(bytes('assets/meshes/'+name+'.json'));
const guns=asset('sector-field-guns'),sector=asset('sector-0'),hero=decodeCombatMotion(asset('sector-hs'));
const models=new Map(['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04','..\\iobjs\\iobj_tong']
  .map(image=>[image,asset('sector-'+image.split('\\').at(-1))]));
const dt=1/SETTINGS.updatesPerSecond;
const flat={ground:()=>0,blocked:()=>false};
const loadout=nativeFieldGunLoadout(guns,3021100,1250,true);

test('ftinfo, gun frame marks and the body shot pose come from the supplied assets',()=>{
  if(existsSync(new URL('../../'+guns.source.path,import.meta.url))){
    assert.equal(createHash('sha256').update(bytes(guns.source.path)).digest('hex'),guns.source.sha256);
  }
  assert.equal(Object.keys(guns.items).length,97);
  assert.deepEqual(loadout.item,{bullet:2,damage:94,initialAmmo:15,refillAmmo:3});
  assert.deepEqual(loadout.gun.fireFrames,[13]);
  assert.deepEqual(guns.bullets.fgun_bullet_02.groups,[91,3,1,1,1]);
  assert.equal(guns.bullets.fgun_bullet_02.points.length,36);
  for(const stem of ['hs','az','gr']){
    const {motion}=asset('sector-'+stem),clip=motion.groups[FIELD_GUN_ACTION];
    assert.equal(clip.length,12);
    assert.deepEqual(motion.frameMetadata.slice(clip.first,clip.first+clip.length).flatMap((b,i)=>b[0]?[i]:[]),[3]);
    assert.ok(motion.tracks.Bone100);
  }
  assert.equal(nativeFieldGunLoadout(guns,3020110,1250,true),null);
  assert.equal(nativeFieldGunLoadout(guns,3021100,undefined,true),null);
  assert.equal(nativeFieldGunLoadout(guns,3021100,1250,false),null);
});

test('separate body and OBJ frame marks produce one shot and the native last-round argument',()=>{
  const gun=new SectorFieldGun(loadout),body={group:FIELD_GUN_ACTION,actionId:1,marker:false};
  assert.equal(gun.tick(body),null);
  assert.equal(gun.ammo,15);
  body.marker=true;
  assert.deepEqual(gun.tick(body),{itemId:3021100,bulletType:2,damage:117,ammo:14,action:0x4f,opcode:0xbcd,argument:-1});
  assert.equal(gun.tick(body),null);
  for(let i=0;i<13;i++){body.actionId++;gun.tick(body);}
  body.actionId++;
  assert.equal(gun.tick(body).argument,6);
  body.actionId++;
  assert.equal(gun.tick(body),null);
  gun.reset();
  assert.equal(gun.ammo,15);
  const unmarked=new SectorFieldGun(nativeFieldGunLoadout(guns,3022800,1000,true));
  assert.deepEqual(unmarked.loadout.gun.fireFrames,[]);
  const fallbackShot=unmarked.tick({...body,actionId:body.actionId+1});
  assert.equal(fallbackShot.bulletType,13);
  assert.equal(fallbackShot.ammo,unmarked.loadout.item.initialAmmo-1);
  assert.equal(unmarked.ammo,unmarked.loadout.item.initialAmmo-1);
});

test('Sector Guard + Attack fires from Bone100 and damages an NPC through its authored body',()=>{
  const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
  const character={hp:1000,attackMin:1,attackMax:1,guardReduction:1000};
  const combat=new SectorCombat(sector,flat,player,character,hero,models,{
    random:()=>.5,progression:false,fieldGun:loadout,fieldGunBullets:guns.bullets
  });
  const enemy=combat.enemies.find(e=>e.image==='planet01_mon01');
  combat.enemies=[];
  const tick=input=>{combat.stepPlayer(input,dt);combat.step(dt);};
  tick({guard:true,attack:true});
  assert.equal(player.group,FIELD_GUN_ACTION);
  tick({guard:true,attack:true});
  assert.equal(combat.fieldGun.ammo,15);
  tick({guard:true,attack:true});
  assert.equal(combat.fieldGun.ammo,14);
  const shot=combat.fieldGunProjectiles[0];
  assert.equal(shot.frame,1);
  assert.ok(shot.origin[1]>0);
  Object.assign(enemy,{active:true,x:shot.origin[0],y:0,z:shot.origin[2]+120,hp:500,facing:Math.PI});
  combat.enemies=[enemy];
  for(let i=0;i<12;i++)tick({});
  assert.equal(enemy.hp,383);
  assert.equal(combat.events.filter(e=>e.type==='field-gun-hit').length,1);
  assert.equal(combat.events.find(e=>e.type==='enemy-hit').reaction,15);
  assert.equal(combat.fieldGunProjectiles.length,0);
  assert.equal(player.group,0);
});

test('Field-Gun action and NPC guard use their own native eligibility rules',()=>{
  assert.deepEqual(Array.from({length:34},(_,i)=>i).filter(i=>nativeFieldGunReady(i,false,1)),[0,1,28,31]);
  assert.equal(nativeFieldGunReady(28,true,1),false);
  assert.equal(nativeFieldGunReady(28,false,0),false);
  assert.deepEqual(Array.from({length:8},(_,i)=>i).filter(i=>nativeFieldGunBlocked(28,i,7)),[2,3,4]);
  assert.equal(nativeFieldGunBlocked(31,4,0),false);
});

test('three Field-Gun shots accept separate Attack taps within a continuous Guard hold',()=>{
  const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
  const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:1,attackMax:1,guardReduction:1000},hero,models,{
    progression:false,fieldGun:loadout,fieldGunBullets:guns.bullets,
  });
  combat.enemies=[];
  const tick=attack=>{combat.stepPlayer({guard:true,attack},dt);combat.step(dt);};
  for(let shot=1;shot<=3;shot++){
    tick(true);
    assert.equal(player.group,FIELD_GUN_ACTION);
    for(let frame=0;frame<30;frame++)tick(true);
    assert.equal(combat.fieldGun.ammo,15-shot,'holding Attack never repeats');
    tick(false);
    assert.equal(player.group,28);
  }
  assert.equal(player.chordState.guardTicks,96);
});

test('Field-Gun HUD uses the original rectangles, icon and two atlas rows',()=>{
  const ui=JSON.parse(bytes('web/assets/ui/sector-ui.json'));
  assert.deepEqual(FIELD_GUN_HUD_RECTS,{icon:[700,20,40,40],digits:[[740,24,32,32],[762,24,32,32]]});
  assert.deepEqual(nativeFieldGunHud(3020111,6),{icon:'fg_011.tga',row:0,digits:[0,6]});
  assert.deepEqual(nativeFieldGunHud(3020111,5),{icon:'fg_011.tga',row:1,digits:[0,5]});
  assert.deepEqual(nativeFieldGunHud(3020111,0).digits,[0,0]);
  assert.equal(nativeFieldGunHud(3020111,6,{transformed:true}),null);
  assert.equal(nativeFieldGunHud(3020111,6,{deathReplyReceived:true}),null);
  assert.equal(nativeFieldGunHud(0,6),null);
  assert.deepEqual([ui['fg_011.tga'].width,ui['fg_011.tga'].height],[40,40]);
  assert.deepEqual([ui['ui_digit.tga'].width,ui['ui_digit.tga'].height],[320,64]);
  if(existsSync(new URL('../../Bots/'+ui['fg_011.tga'].source,import.meta.url))){
    assert.equal(createHash('sha256').update(bytes('Bots/'+ui['fg_011.tga'].source)).digest('hex'),ui['fg_011.tga'].sha256);
  }
});

test('only confirmed type-10 pickups add the equipped gun refill once, without a starting-ammo cap',()=>{
  const gun=new SectorFieldGun(loadout);
  const drops=new SectorDropField(),position={x:0,y:0,z:0};
  const collect=(item,picked)=>{
    if(drops.resolve(item.key,picked)&&picked)gun.applyPickup(item.type);
  };
  assert.equal(gun.applyPickup(0x12),false);
  assert.equal(gun.ammo,15);
  const [landed]=drops.announce([{kind:1,type:FIELD_GUN_AMMO_DROP,npc:0}],()=>position);
  landed.group=1;
  const [item]=drops.touching(position);
  collect(item,false);
  assert.equal(gun.ammo,15);
  assert.deepEqual(drops.touching(position),[item]);
  collect(item,true);
  collect(item,true);
  assert.equal(gun.ammo,18);
});

test('SectorCombat.applyDropPickup refills equipped Field-Gun ammo and records ammo-pickup label event',()=>{
  const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
  const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:1,attackMax:1,guardReduction:1000,criticalChance:0,evade:0,transDefense:0},hero,models,{progression:false,fieldGun:loadout});
  assert.equal(combat.fieldGun.ammo,15);
  assert.equal(combat.applyDropPickup(FIELD_GUN_AMMO_DROP),true);
  assert.equal(combat.fieldGun.ammo,18);
  assert.equal(combat.applyDropPickup(0x12),false);
  assert.deepEqual(combat.events.filter(e=>e.type==='ammo-pickup').map(e=>({dropType:e.dropType,ammo:e.ammo})),[{dropType:10,ammo:18}]);
});

test('transformed state blocks Field-Gun readiness, tick emission and +0x27==0 spawn packets',()=>{
  assert.equal(nativeFieldGunReady(0,true,15),false);
  assert.equal(nativeFieldGunReady(0,false,15),true);
  const gun=new SectorFieldGun(loadout);
  for(let i=0;i<=Math.max(1,loadout.gun.startFrame);i++){
    assert.equal(gun.tick({group:FIELD_GUN_ACTION,actionId:1,marker:i===0?1:0,transformed:true}),null);
  }
  assert.equal(gun.ammo,15);
  const packet=nativeFieldGunSpawnPacket({slot:0,origin:[10,20,30],direction:2,action:7,rangeAttack:1250,transformed:true,frameOrSeed:99,ammo:15});
  assert.equal(packet.byteLength,NATIVE_FIELD_GUN_SPAWN_SIZE);
  assert.equal(packet[0x27],0);
  const parsed=nativeFieldGunReceive(packet);
  assert.equal(parsed.opcode,NATIVE_FIELD_GUN_SPAWN_OPCODE);
  assert.equal(parsed.arg40,0);
  assert.equal(parsed.arg44,0);
  assert.equal(parsed.spawned,false);
});

test('0x0bcd (49B) and 0x0c32 (21B) packets round-trip final-round label 6 and hit vs guard block states',()=>{
  const lastShot=nativeFieldGunSpawnPacket({slot:0,origin:[1,2,3],direction:4,action:9,rangeAttack:1250,transformed:false,frameOrSeed:1234,ammo:0});
  assert.equal(lastShot.byteLength,NATIVE_FIELD_GUN_SPAWN_SIZE);
  const unpackedSpawn=nativeFieldGunReceive(lastShot);
  assert.equal(unpackedSpawn.spawned,true);
  assert.equal(unpackedSpawn.arg40,1);
  assert.equal(unpackedSpawn.arg44,1234);
  assert.equal(unpackedSpawn.lastRound,true);
  assert.equal(unpackedSpawn.argument,NATIVE_FIELD_GUN_NO_BULLET_ARGUMENT);
  assert.equal(unpackedSpawn.labelCode,6);

  assert.equal(nativeFieldGunReceive(lastShot.subarray(0,NATIVE_FIELD_GUN_SPAWN_SIZE-1)),null);
  assert.equal(nativeFieldGunReceive(new Uint8Array(NATIVE_FIELD_GUN_SPAWN_SIZE+2)),null);
  const numbered=nativeFieldGunSpawnPacket({slot:0,origin:[1,2,3],direction:4,action:9,rangeAttack:1250,transformed:false,frameOrSeed:1234,ammo:0,bulletId:9});
  assert.equal(numbered.byteLength,NATIVE_FIELD_GUN_SPAWN_SIZE+4);
  assert.equal(nativeFieldGunReceive(numbered).bulletId,9);

  const hitBytes=nativeFieldGunImpactPacket({ownerSlot:0,targetId:5,bulletId:11,frame:7,hit:true,attackerSlot:0});
  assert.equal(hitBytes.byteLength,NATIVE_FIELD_GUN_IMPACT_SIZE);
  const unpackedHit=nativeFieldGunImpactReceive(hitBytes);
  assert.equal(unpackedHit.opcode,NATIVE_FIELD_GUN_IMPACT_OPCODE);
  assert.equal(unpackedHit.endFrame,7);
  assert.equal(unpackedHit.nativeState,1);

  const guardBytes=nativeFieldGunImpactPacket({ownerSlot:0,targetId:5,bulletId:11,frame:7,hit:false,attackerSlot:0});
  const unpackedGuard=nativeFieldGunImpactReceive(guardBytes);
  assert.equal(unpackedGuard.endFrame,6);
  assert.equal(unpackedGuard.nativeState,2);

  const bulletEffects=asset('sector-bullet-effects');
  const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
  const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:1,attackMax:1,guardReduction:1000,criticalChance:0,evade:0,transDefense:0},hero,models,{
    progression:false,fieldGun:loadout,fieldGunBullets:guns.bullets,bulletEffects
  });
  combat.fieldGun.ammo=1;
  const target=combat.enemies.find(e=>e.image==='planet01_mon01');
  combat.enemies=[];
  const tick=input=>{combat.stepPlayer(input,dt);combat.step(dt);};
  tick({guard:true,attack:true});
  tick({guard:true,attack:true});
  tick({guard:true,attack:true});
  assert.equal(combat.fieldGun.ammo,0);
  assert.equal(combat.fieldGunProjectiles.length,1);
  const shot=combat.fieldGunProjectiles[0];
  assert.equal(shot.spawnPacket.byteLength,NATIVE_FIELD_GUN_SPAWN_SIZE);
  assert.equal(shot.labelCode,6);
  assert.equal(combat.events.find(e=>e.type==='field-gun-fired').labelCode,6);
  Object.assign(target,{active:true,x:shot.origin[0],y:0,z:shot.origin[2]+120,hp:500,facing:Math.PI});
  combat.enemies=[target];
  for(let i=0;i<12&&!shot.impactPacket;i++)tick({});
  assert.equal(shot.impactPacket.byteLength,NATIVE_FIELD_GUN_IMPACT_SIZE);
  const impact=nativeFieldGunImpactReceive(shot.impactPacket);
  assert.equal(impact.opcode,NATIVE_FIELD_GUN_IMPACT_OPCODE);
  assert.equal(impact.hit,true);
  assert.equal(impact.nativeState,1);
});

test('equipped Mini-Bots mount only passive OBJ effect rows and never own projectile shoot bones',()=>{
  const mini=asset('gear-mini-effects');
  assert.equal(Object.keys(mini.mappings).length,26);
  assert.equal(Object.keys(mini.effects).length,26);
  assert.deepEqual(mini.unreadableEffects,[]);
  const modelsUrl=new URL('../../Bots/data/models',import.meta.url);
  if(existsSync(modelsUrl)){
    const miniFiles=readdirSync(modelsUrl).filter(name=>/^mini_.*\.obj$/i.test(name));
    assert.equal(miniFiles.length,52);
    for(const name of miniFiles){
      const raw=bytes('Bots/data/models/'+name);
      assert.equal(raw.includes(Buffer.from('bone_shoot')),false,`${name} unexpectedly contains bone_shoot`);
    }
  }
});

test('local Field-Gun shots already in flight continue hitting and expiring after local shooter death',()=>{
  const bulletEffects=asset('sector-bullet-effects');
  const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
  const combat=new SectorCombat(sector,flat,player,
    {hp:500,attackMin:1,attackMax:1,guardReduction:1000,criticalChance:0,evade:0,transDefense:0},
    hero,models,{random:()=>.5,progression:false,fieldGun:loadout,fieldGunBullets:guns.bullets,bulletEffects,
      localPlayerSlot:0,remotePlayers:[{slot:1,hp:500}]});
  const target=combat.enemies.find(e=>e.image==='planet01_mon01');
  combat.enemies=[];
  combat.fieldGun.ammo=2;
  combat.stepPlayer({guard:true,attack:true},dt);combat.step(dt);
  combat.stepPlayer({guard:true,attack:true},dt);combat.step(dt);
  combat.stepPlayer({guard:true,attack:true},dt);combat.step(dt);
  const [shot]=combat.fieldGunProjectiles;
  assert.ok(shot);
  Object.assign(target,{active:true,x:shot.origin[0],y:0,z:shot.origin[2]+120,hp:500,facing:Math.PI});
  combat.enemies=[target];
  combat.takeOutboundMatchPackets();
  combat.hp=0;
  for(let i=0;i<12&&shot.state==='flight';i++)combat.step(dt);
  assert.equal(shot.state,'impact');
  assert.ok(target.hp<500);
  const kinds=combat.takeOutboundMatchPackets().map(b=>decodeNativeMatchPacket(b)?.kind);
  assert.ok(kinds.includes('field-gun-impact'));
  assert.ok(kinds.includes('bullet-npc-recoil'));
  combat.step((shot.impactFrames+2)*dt);
  assert.equal(combat.fieldGunProjectiles.length,0);
});

test('off-screen Field-Gun projectiles still hit and damage enemies when monsterBulletInView returns false',()=>{
  const bulletEffects=asset('sector-bullet-effects');
  const offscreenWorld=Object.assign(Object.create(Object.getPrototypeOf(flat)),flat,{monsterBulletInView:()=>false});
  const player=new SectorSimulation(offscreenWorld,{spawn:[0,0,0],motion:hero.motion});
  const combat=new SectorCombat(sector,offscreenWorld,player,
    {hp:500,attackMin:1,attackMax:1,guardReduction:1000,criticalChance:0,evade:0,transDefense:0},
    hero,models,{random:()=>.5,progression:false,fieldGun:loadout,fieldGunBullets:guns.bullets,bulletEffects});
  const target=combat.enemies.find(e=>e.image==='planet01_mon01');
  combat.enemies=[];
  combat.fieldGun.ammo=2;
  combat.stepPlayer({guard:true,attack:true},dt);combat.step(dt);
  combat.stepPlayer({guard:true,attack:true},dt);combat.step(dt);
  combat.stepPlayer({guard:true,attack:true},dt);combat.step(dt);
  const [shot]=combat.fieldGunProjectiles;
  assert.ok(shot);
  Object.assign(target,{active:true,x:shot.origin[0],y:0,z:shot.origin[2]+120,hp:500,facing:Math.PI});
  combat.enemies=[target];
  for(let i=0;i<12&&shot.state==='flight';i++)combat.step(dt);
  assert.equal(shot.state,'impact');
  assert.ok(target.hp<500);
});

test('Field-Gun remains usable during a Guard hold after attacking, guard entry, or another chord consumes the latch',()=>{
  const simDt=1/60; // 60 Hz browser simulation step
  const makePlayer=()=>{
    const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
    player.fieldGun=new SectorFieldGun(loadout);
    return player;
  };

  // 1. Punch (7) -> immediately hold Guard while tapping Attack (consumes chordState during non-ready punch) -> reach Guard Hold (28) -> tap Attack fires without releasing Guard
  {
    const p=makePlayer();
    p.step({attack:true,attackPressed:true},simDt);
    assert.equal(p.group,7);
    p.step({guard:true,attack:false,attackPressed:false},simDt);
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.group,7);
    assert.equal(p.chordState.consumed,true,'chord latched during punch');
    for(let i=0;i<60&&p.group!==28;i++)p.step({guard:true,attack:false,attackPressed:false},simDt);
    assert.equal(p.group,28);
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.group,FIELD_GUN_ACTION,'fresh Attack tap while blocking fires without releasing Guard');
  }

  // 2. Idle -> Guard (enters 60 Hz Guard Entry 27) -> Attack tap on tick 2 (group 27) consumes latch -> reach Guard Hold (28) -> fresh Attack tap still fires
  {
    const p=makePlayer();
    p.step({guard:true},simDt);
    assert.equal(p.group,27);
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.chordState.consumed,true,'chord latched during 60 Hz guard entry');
    assert.equal(p.group,28);
    p.step({guard:true,attack:false,attackPressed:false},simDt);
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.group,FIELD_GUN_ACTION,'fresh Attack tap in Guard Hold fires after guard-entry latch');
  }

  // 3. Jump -> immediately hold Guard + Jump tap (consumes chordCode 2) -> land into Guard Hold (28) -> fresh Attack tap still fires without releasing Guard
  {
    const p=makePlayer();
    p.step({jump:true,jumpPressed:true},simDt);
    assert.equal(p.group,4);
    p.step({guard:true,jump:false,jumpPressed:false},simDt);
    p.step({guard:true,jump:true,jumpPressed:true},simDt);
    assert.equal(p.chordState.consumed,true,'Jump+Guard chord consumed latch while airborne');
    for(let i=0;i<90&&p.group!==28;i++)p.step({guard:true},simDt);
    assert.equal(p.group,28);
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.group,FIELD_GUN_ACTION,'fresh Attack tap fires after Jump+Guard latch');
  }

  // 4. Holding Attack BEFORE blocking (no fresh Attack edge) does not accidentally fire; releasing and tapping Attack while still blocking does fire
  {
    const p=makePlayer();
    p.step({attack:true,attackPressed:true},simDt);
    assert.equal(p.group,7);
    for(let i=0;i<60&&p.group!==28;i++)p.step({guard:true,attack:true,attackPressed:false},simDt);
    assert.equal(p.group,28);
    p.step({guard:true,attack:true,attackPressed:false},simDt);
    assert.equal(p.group,28,'held Attack carried over from punch never fires');
    p.step({guard:true,attack:false,attackPressed:false},simDt);
    p.step({guard:true,attack:true,attackPressed:true},simDt);
    assert.equal(p.group,FIELD_GUN_ACTION,'fresh Attack tap after releasing punch fires while still blocking');
  }
});
