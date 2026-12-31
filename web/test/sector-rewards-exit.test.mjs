import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SectorSimulation} from '../src/sector-simulation.js';
import {SectorCombat,decodeCombatMotion} from '../src/sector-combat.js';
import {nativeTransformFlashStep,nativePlayerStatusTint,nativePlayerBodyDrawn,NATIVE_TRANSFORM_FLASH_RED,NATIVE_TRANSFORM_FLASH_BLUE,NATIVE_PROTECTION_TINT} from '../src/native-geometry.js';
import {sectorMonsterDie,decodeSectorMonsterDie} from '../server/native-wire.mjs';
import {GameConnection} from '../server/client-session.mjs';
import {SectorLuckyBanner,SECTOR_LUCKY_TICKS,SECTOR_LUCKY_WINDOW_MS,sectorLuckyRect} from '../src/sector-lucky.js';
import {myInfoStatText} from '../src/native-inventory-view.js';

const rgb=c=>[((c>>>16)&255)/255,((c>>>8)&255)/255,(c&255)/255];

test('470410 transformation-pending blink: lit below 41 ms, dark to 80 ms, clock reset after 80 ms',()=>{
  assert.deepEqual(nativeTransformFlashStep(1000,1000),{lit:true,clock:1000});
  assert.deepEqual(nativeTransformFlashStep(1000,1040),{lit:true,clock:1000});
  assert.deepEqual(nativeTransformFlashStep(1000,1041),{lit:false,clock:1000});
  assert.deepEqual(nativeTransformFlashStep(1000,1080),{lit:false,clock:1000});
  // >0x50 stores the new time without tinting this frame; the next frame is lit.
  assert.deepEqual(nativeTransformFlashStep(1000,1081),{lit:false,clock:1081});
  assert.equal(nativeTransformFlashStep(1081,1090).lit,true);
  // Unsigned elapsed: a clock ahead of now wraps to a large value and resets.
  assert.deepEqual(nativeTransformFlashStep(2000,1000),{lit:false,clock:1000});
});

test('470410 tint precedence: +0x5d18 replaces the protection tint, red unless a transformed body on another team',()=>{
  assert.deepEqual(nativePlayerStatusTint({recoveryProtected:true}),rgb(NATIVE_PROTECTION_TINT));
  assert.equal(nativePlayerStatusTint({recoveryProtected:false}),null);
  assert.equal(nativePlayerStatusTint({recoveryProtected:true,transformPending:true,flashLit:false}),null);
  assert.deepEqual(nativePlayerStatusTint({recoveryProtected:true,transformPending:true,flashLit:true}),rgb(NATIVE_TRANSFORM_FLASH_RED));
  assert.deepEqual(nativePlayerStatusTint({transformPending:true,flashLit:true,transformed:false,team:2}),rgb(NATIVE_TRANSFORM_FLASH_RED));
  assert.deepEqual(nativePlayerStatusTint({transformPending:true,flashLit:true,transformed:true,team:1}),rgb(NATIVE_TRANSFORM_FLASH_RED));
  assert.deepEqual(nativePlayerStatusTint({transformPending:true,flashLit:true,transformed:true,team:2}),rgb(NATIVE_TRANSFORM_FLASH_BLUE));
  assert.deepEqual(rgb(NATIVE_TRANSFORM_FLASH_RED),[0x90/255,0,0]);
});

test('590720 death reply removes the player body from the 470410 draw',()=>{
  assert.equal(nativePlayerBodyDrawn({deathReplyReceived:false}),true);
  assert.equal(nativePlayerBodyDrawn({deathReplyReceived:true}),false);
});

test('2b3a monster-die report and 2f25 ReplyGameMonsterDie (5e73a0) layout',()=>{
  assert.deepEqual([...sectorMonsterDie(36,3,0)],[36,0,3,0,0,0]);
  assert.throws(()=>sectorMonsterDie(128,3,0));
  assert.throws(()=>sectorMonsterDie(1,3,8));
  assert.throws(()=>sectorMonsterDie(1.5,3,0));
  const none=decodeSectorMonsterDie(Buffer.from([1,0,36,0,0,0,0,0]));
  assert.deepEqual(none,{ok:true,slot:36,seed:0,drops:[]});
  // Seed 15: entry frames are (15+0)%16 and (15+3)%16; zero kinds are skipped.
  const drops=decodeSectorMonsterDie(Buffer.from([1,0,5,0,15,0,3,0,0x10,0x56,0,0x12,0x07,0x23]));
  assert.deepEqual(drops.drops,[{kind:0x10,type:0x56,frame:15,raisesFlag:false},{kind:7,type:0x23,frame:(15+6)%16,raisesFlag:true}]);
  assert.throws(()=>decodeSectorMonsterDie(Buffer.from([1,0,5,0,0,0,2,0,1,1])));
  assert.throws(()=>decodeSectorMonsterDie(Buffer.from([1,0,5])));
});

test('NPCs and destroyed barrels queue drop reports without counting barrels as mob kills',()=>{
  const data=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
  const sector=data('sector-0'),hero=decodeCombatMotion(data('sector-hs'));
  const models=new Map(['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04','..\\iobjs\\iobj_tong'].map(name=>[name,decodeCombatMotion(data('sector-'+(name.startsWith('..')?'iobj_tong':name)))]));
  const flat={ground:()=>0,blocked:()=>false};
  const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:hero.motion});
  const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:30,attackMax:35,guardReduction:800,criticalChance:0,evade:0,transformGaugeCapacity:null},hero,models,{random:()=>.5,progression:false,transformGaugeContract:data('combat-labels').mainHud.transformGauge});
  const enemy=combat.enemies.find(e=>!e.isObject&&e.active);
  assert.deepEqual(combat.takeKillReports(),[]);
  combat.hurtEnemy(enemy,100000,false);
  assert.equal(enemy.hp,0);
  assert.deepEqual(combat.takeKillReports(),[{id:enemy.id,monster:enemy.monster,slot:combat.localPlayerSlot}]);
  assert.deepEqual(combat.takeKillReports(),[]);
  combat.enterBlock(2);
  const barrel=combat.enemies.find(e=>e.isObject&&e.active);
  combat.hurtEnemy(barrel,barrel.hp,false);
  assert.equal(combat.objectsDestroyed,1);
  assert.equal(combat.kills,1);
  assert.deepEqual(combat.takeKillReports(),[{id:barrel.id,monster:barrel.monster,slot:combat.localPlayerSlot}]);
  combat.enterBlock(1);
  assert.deepEqual(combat.takeKillReports(),[],'5df370 block removal is not a kill');
  combat.restart();
  assert.deepEqual(combat.takeKillReports(),[]);
});

function connection(){
  const g=new GameConnection();
  g.connected=true;g.clientNumber=1;g.username='alpha';g.character={name:'AlphaBot',gigas:1000};
  g.room={ownSlot:0,number:601};
  return g;
}

test('Lucky starts only on a qualifying 0x2f25 box and keeps the first window open for 65 ticks', t=>{
  const g=connection();
  g.sector={run:7,phase:'playing'};
  let now=10000;
  t.mock.method(Date,'now',()=>now);
  const reply=(ok,slot,handle,type)=>g.consume({
    commandId:0x2f25,payload:Buffer.from([ok,0,slot,0,0,0,1,0,handle,type]),
  });
  reply(0,0,4,0x12);
  reply(1,1,0,0x12);
  reply(1,2,8,0x26);
  assert.equal(g.sector.luckyStartedAt,undefined);
  reply(1,3,4,0x12);
  const first=now;
  assert.equal(g.snapshot().sector.luckyStartedAt,first);
  now+=SECTOR_LUCKY_WINDOW_MS-1;
  reply(1,4,9,0x17);
  assert.equal(g.snapshot().sector.luckyStartedAt,first);
  now++;
  reply(1,3,4,0x12);
  assert.equal(g.snapshot().sector.luckyStartedAt,first,'duplicate kill reply cannot restart the banner');
  reply(1,5,6,0x24);
  assert.equal(g.snapshot().sector.luckyStartedAt,now);
});

test('Lucky timeline ignores snapshots already seen and ages resume state by elapsed native ticks',()=>{
  const banner=new SectorLuckyBanner();
  assert.equal(banner.tick,SECTOR_LUCKY_TICKS);
  banner.update(1000,1000);
  assert.equal(banner.tick,0);
  for(let t=0;t<12;t++)banner.step();
  banner.update(1000,1001);
  banner.update(900,1001);
  assert.equal(banner.tick,12);
  for(let t=12;t<70;t++)banner.step();
  assert.equal(banner.tick,65);
  banner.update(5000,5330);
  assert.equal(banner.tick,10);
  const resumed=new SectorLuckyBanner();
  resumed.update(1000,1000+SECTOR_LUCKY_WINDOW_MS);
  assert.equal(resumed.tick,65);
});

test('Lucky projects the recovered centered quad with pop, fade and shrink',()=>{
  const spot={x:400,y:300};
  assert.equal(sectorLuckyRect(spot,0),null);
  assert.equal(sectorLuckyRect(null,5),null);
  assert.deepEqual(sectorLuckyRect(spot,5),{left:321.5,top:251.5,width:155,height:95,opacity:1});
  assert.ok(sectorLuckyRect(spot,6).width>155);
  assert.equal(sectorLuckyRect(spot,9).opacity,1);
  assert.equal(sectorLuckyRect(spot,10).opacity,54*0.018);
  assert.ok(sectorLuckyRect(spot,58).width>155);
  assert.equal(sectorLuckyRect(spot,63).width,31);
  assert.equal(sectorLuckyRect(spot,64),null);
});

test('session reports each kill once through 2b3a and chains the replies before the terminal report',async()=>{
  const g=connection(),sent=[];
  g.sector={run:7,phase:'playing',number:601};
  g.request=async(command,payload,expected)=>{sent.push({command,payload:[...payload],expected});return {payload:Buffer.from([1,0,payload[0],0,0,0,0,0])};};
  await g.reportSectorKill(7,3,2,0);
  await g.reportSectorKill(7,3,2,0);
  await g.reportSectorKill(7,4,0,0);
  assert.deepEqual(sent.map(s=>[s.command,s.expected,s.payload[0]]),[[0x2b3a,[0x2f25,0x272d],3],[0x2b3a,[0x2f25,0x272d],4]]);
  assert.equal(g.sector.confirmedKills,2);
  await assert.rejects(g.reportSectorKill(7,5,0,1),/local player slot/);
  await assert.rejects(g.reportSectorKill(8,5,0,0),/no longer active/);
  g.sector.outcome='clear';
  await g.reportSectorKill(7,9,0,0);
  assert.equal(sent.length,2,'no report after the outcome is fixed');
});

test('successive forms share a reward and a later report waits for the previous channel confirmation',async()=>{
  const g=connection(),sent=[];
  g.sector={run:7,map:18,phase:'playing'};
  const reply=form=>{const p=Buffer.from([1,form,10,0,0,0,0,0]);return {commandId:0x2f25,payload:p};};
  const receive=frame=>{g.consume(frame);g.emit('frame',frame);};
  g.request=async(command,payload,expected,timeout,accept)=>{
    const monster=payload.readUInt16LE(2),form=monster-111;
    sent.push(monster);
    assert.equal(accept(reply(form+1).payload),false);
    const frame=reply(form);
    receive(frame);
    return frame;
  };
  const later=g.reportSectorKill(7,10,112,0);
  assert.deepEqual(sent,[]);
  await g.reportSectorKill(7,10,111,0);
  await later;
  await g.reportSectorKill(7,10,112,0);
  assert.deepEqual(sent,[111,112]);
  assert.equal(g.sector.confirmedKills,1);
  assert.deepEqual(g.snapshot().sector.confirmedKillForms,{10:1});

  const firstDrop={commandId:0x2f25,payload:Buffer.from([1,0,10,0,0,0,1,0,6,7])};
  receive(firstDrop);
  g.sector.drops[0].picked=true;
  receive(firstDrop);
  assert.equal(g.sector.drops.length,1);
  assert.equal(g.sector.drops[0].picked,true);
  assert.equal(g.sector.confirmedKillForms[10],1);
  await assert.rejects(g.reportSectorKill(7,10,130,0),/Unknown monster form/);
});

test('a clear report waits for pending 2b3a replies before sending 2b46',async()=>{
  const g=connection(),order=[];let release;
  g.sector={run:9,phase:'playing',number:601,playStartedAt:0};
  g.request=async command=>{
    order.push(command);
    if(command===0x2b3a){await new Promise(resolve=>{release=resolve;});return {payload:Buffer.from([1,0,36,0,0,0,0,0])};}
    return {payload:Buffer.from([1,0])};
  };
  const kill=g.reportSectorKill(9,36,3,0);
  const finish=g.finishSector(9,'clear');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(order,[0x2b3a]);
  release();await kill;await finish;
  assert.deepEqual(order,[0x2b3a,0x2b46]);
  assert.equal(g.sector.phase,'ended');
});

test('another peer kill is applied without satisfying the local kill request',async()=>{
  const g=connection(),sent=[];
  g.sector={run:9,phase:'playing',number:601};
  g.send=command=>{sent.push(command);};
  const receive=(commandId,bytes)=>{
    const frame={commandId,payload:Buffer.from(bytes)};
    g.consume(frame);
    g.emit('frame',frame);
  };
  const kill=g.reportSectorKill(9,36,3,0);
  const finish=g.finishSector(9,'clear');
  await new Promise(resolve=>setImmediate(resolve));
  receive(0x2f25,[1,0,35,0,0,0,1,0,4,0x12]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[0x2b3a]);
  assert.deepEqual([...g.sector.confirmedKillIds],[35]);
  receive(0x2f25,[1,0,36,0,0,0,1,0,5,0x15]);
  await kill;
  receive(0x272a,[1,0]);
  await finish;
  assert.deepEqual(sent,[0x2b3a,0x2b46]);
  assert.deepEqual(g.sector.drops.map(({npc,kind})=>[npc,kind]),[[35,4],[36,5]]);
});

test('a clear waits for the credited peer objective and does not overtake the channel broadcast',async()=>{
  const g=connection(),sent=[];
  g.sector={run:10,map:0,phase:'playing',number:601};
  g.send=command=>sent.push(command);
  const receive=(commandId,bytes)=>{
    const frame={commandId,payload:Buffer.from(bytes)};
    g.consume(frame);
    g.emit('frame',frame);
  };
  const finish=g.finishSector(10,'clear');
  receive(0x2f25,[1,0,35,0,0,0,0,0]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[]);
  assert.equal(g.sector.outcome,undefined);
  receive(0x2f25,[1,0,36,0,0,0,0,0]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[0x2b46]);
  receive(0x272a,[1,0]);
  await finish;
  assert.equal(g.sector.outcome,'clear');
});

test('a pending clear can finish after a replacement report for the departed peer',async()=>{
  const g=connection(),sent=[];
  g.sector={run:10,map:0,phase:'playing',number:601};
  g.send=command=>sent.push(command);
  const receive=(commandId,bytes)=>{
    const frame={commandId,payload:Buffer.from(bytes)};
    g.consume(frame);
    g.emit('frame',frame);
  };
  const finish=g.finishSector(10,'clear');
  const takeover=g.reportSectorKill(10,36,3,0);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[0x2b3a]);
  receive(0x2f25,[1,0,36,0,0,0,0,0]);
  await takeover;
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[0x2b3a,0x2b46]);
  receive(0x272a,[1,0]);
  await finish;
  assert.equal(g.sector.outcome,'clear');
});

test('a replacement kill report skips a defeat already confirmed by the channel',async()=>{
  const g=connection();
  g.sector={run:10,map:0,phase:'playing',number:601};
  g.request=()=>assert.fail('a confirmed defeat does not need another request');
  const takeover=g.reportSectorKill(10,36,3,0);
  g.consume({commandId:0x2f25,payload:Buffer.from([1,0,36,0,0,0,0,0])});
  await takeover;
  await g.reportSectorKill(10,36,3,0);
  assert.equal(g.sector.confirmedKills,1);
});

test('server Time Over cancels the wait for a peer objective without sending a clear',async()=>{
  const g=connection();
  g.sector={run:10,map:0,phase:'playing',number:601};
  g.send=()=>assert.fail('clear before confirmed objective');
  const finish=g.finishSector(10,'clear');
  const frame={commandId:0x272d,payload:Buffer.alloc(0)};
  g.consume(frame);g.emit('frame',frame);
  await finish;
  assert.equal(g.sector.outcome,'timeout');
  assert.equal(g.listenerCount('frame'),0);
});

test('Time Over releases a pending final kill and cancels queued reports and clear',async()=>{
  const g=connection(),sent=[];
  g.sector={run:10,map:0,phase:'playing',number:601};
  g.send=command=>sent.push(command);
  const kill=g.reportSectorKill(10,36,3,0);
  const queued=g.reportSectorKill(10,35,3,0);
  const finish=g.finishSector(10,'clear');
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[0x2b3a]);
  const frame={commandId:0x272d,payload:Buffer.alloc(0)};
  g.consume(frame);
  g.emit('frame',frame);
  await Promise.all([kill,queued,finish]);
  g.consume({commandId:0x2f25,payload:Buffer.from([1,0,36,0,0,0,1,0,4,0x12])});
  assert.equal(g.sector.outcome,'timeout');
  assert.equal(g.sector.confirmedKillIds,undefined);
  assert.equal(g.sector.drops,undefined);
  assert.deepEqual(sent,[0x2b3a]);
  assert.equal(g.listenerCount('frame'),0);
});

test('a rejected kill report does not break the chain',async()=>{
  const g=connection();let calls=0;
  g.sector={run:1,phase:'playing'};
  g.request=async()=>{calls++;if(calls===1)throw Object.assign(Error('timeout'),{code:'TIMEOUT'});return {payload:Buffer.from([1,0,2,0,0,0,0,0])};};
  await g.reportSectorKill(1,1,0,0);
  await g.reportSectorKill(1,2,0,0);
  assert.equal(g.sector.confirmedKills,1);
});

test('the clear banner reports the destroyed barrel and drains the reply before the scoreboard',async()=>{
  const game=connection(),commands=[];
  game.sector={run:3,phase:'ended',outcome:'clear'};
  let fulfill;
  const barrelReply=new Promise(resolve=>{fulfill=resolve;});
  game.request=async command=>{
    commands.push(command);
    if(command===0x2b3a)return await barrelReply;
    const payload=Buffer.alloc(0xfa);payload[0]=1;payload.writeUInt32LE(1000,4);
    return {payload};
  };
  const report=game.reportSectorKill(3,18,82,0);
  const result=game.requestSectorResult(3);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(commands,[0x2b3a]);
  fulfill({payload:Buffer.from([1,0,18,0,0,0,1,0,5,7])});
  await Promise.all([report,result]);
  assert.deepEqual(commands,[0x2b3a,0x2b38]);
  assert.deepEqual(game.sector.drops.map(({npc,type})=>[npc,type]),[[18,7]]);
});

test('Sector result exit reloads the awarded XP and level for the inventory display',async()=>{
  const g=connection();
  Object.assign(g.character,{level:1,exp:0});
  g.sector={run:3,phase:'ended',outcome:'clear',number:601,playStartedAt:Date.now()-1000};
  const record=Buffer.alloc(0xfa);record[0]=1;record.writeUInt32LE(1000+290,4);record.writeUInt16LE(290,0x76);record.writeUInt16LE(6,0xc6);record[0x66]=1;
  g.request=async command=>{assert.equal(command,0x2b38);return {payload:record};};
  await g.requestSectorResult(3);
  assert.equal(g.sector.result.gigas,290);
  assert.equal(g.sector.result.baseExp,290);
  assert.equal(g.sector.result.mobKills,6);
  assert.equal(g.sector.result.levelUp,true);
  assert.equal(g.character.gigas,1290);
  const sends=[];g.send=(command,payload)=>sends.push({command,payload});
  g.consume({commandId:0x2f2a,payload:Buffer.alloc(0),wireCommand:0x2a2f});
  assert.equal(g.sector,null);
  assert.deepEqual(g.lastSectorReturn,{run:3,number:601});
  assert.deepEqual(sends.map(s=>s.command),[0x2af9]);
  const sheet=Buffer.alloc(1374);
  sheet.writeUInt16LE(1,0);
  sheet.write('AlphaBot',2,'latin1');
  sheet.writeUInt32LE(170,19); // 290 awarded, minus 120 to reach level 2.
  sheet.writeUInt16LE(2,23);
  sheet.writeUInt32LE(1290,195);
  g.consume({commandId:0x2ee1,payload:sheet,wireCommand:0xe12e});
  assert.equal(g.character.level,2);
  assert.equal(myInfoStatText(g.character,'exp'),'170/180');
  // A later manual return for the same run is idempotent.
  await g.returnFromSector(3);
});

test('a zero-award result still reloads the character sheet so depleted packs and timers refresh',()=>{
  const g=connection();const sends=[];g.send=command=>sends.push(command);
  g.sector={run:4,phase:'result',number:601,result:{totalExp:0,levelUp:false}};
  g.consume({commandId:0x2f2a,payload:Buffer.alloc(0),wireCommand:0x2a2f});
  assert.equal(g.sector,null);assert.deepEqual(sends,[0x2af9]);
});

test('useHpPack and applySectorRevival sync equipmentMeta.pack.pack counts and clear at zero',async()=>{
  const g=connection();
  g.room={ownSlot:0,players:[{slot:0,name:'AlphaBot',host:true}]};
  g.sector={run:1,phase:'playing',rule:2,outcome:null,players:[{slot:0,name:'AlphaBot',dead:false}]};
  g.character.revivalPack=4030101;
  g.character.revivalPackCount=2;
  g.character.hpPack=4030101;
  g.character.hpPackCount=2;
  g.equipment={pack:{pack:4030101}};
  g.equipmentMeta={pack:{pack:{id:4030101,days:2,flag:2}}};
  g.applySectorRevival(0);
  assert.equal(g.character.revivalPackCount,1);
  assert.equal(g.equipmentMeta.pack.pack.days,1);
  assert.equal(g.equipment.pack.pack,4030101);
  g.applySectorRevival(0);
  assert.equal(g.character.revivalPack,0);
  assert.equal(g.character.revivalPackCount,0);
  assert.equal(g.character.hpPack,0);
  assert.equal(g.character.hpPackCount,0);
  assert.equal(g.equipment.pack.pack,0);
  assert.equal(g.equipmentMeta.pack.pack,null);

  g.character.revivalPack=4030201;
  g.character.revivalPackCount=1;
  g.character.hpPack=4030201;
  g.character.hpPackCount=1;
  g.equipment.pack.pack=4030201;
  g.equipmentMeta.pack.pack={id:4030201,days:1,flag:2};
  g.send=(_command,body)=>{
    const payload=Buffer.alloc(8);
    body.copy(payload,0,2,6);
    g.emit('frame',{commandId:0x2f5c,payload});
  };
  assert.equal(await g.useHpPack(1),0);
  assert.equal(g.character.hpPack,0);
  assert.equal(g.character.hpPackCount,0);
  assert.equal(g.character.revivalPack,0);
  assert.equal(g.character.revivalPackCount,0);
  assert.equal(g.equipment.pack.pack,0);
  assert.equal(g.equipmentMeta.pack.pack,null);
});

test('result and automatic return in one TCP batch settle an in-flight result once',async()=>{
  const g=connection(),sent=[];
  g.sector={run:8,phase:'ended',outcome:'clear',number:601};
  g.send=command=>sent.push(command);
  const pending=g.requestSectorResult(8);
  await new Promise(resolve=>setImmediate(resolve));
  const previous=g.character.gigas;
  const payload=Buffer.alloc(0xfa);
  payload[0]=1;
  payload.writeUInt32LE(previous+50,4);
  payload.writeUInt16LE(12,0x76);
  for(const frame of [{commandId:0x2f1f,payload},{commandId:0x2f2a,payload:Buffer.alloc(0)}]){
    g.consume(frame);
    g.emit('frame',frame);
  }
  await pending;
  await g.requestSectorResult(8);
  assert.equal(g.sector,null);
  assert.equal(g.character.gigas,previous+50);
  assert.deepEqual(g.lastSectorReturn,{run:8,number:601});
  assert.deepEqual(sent,[0x2b38,0x2af9]);
});

test('an early room return waits for the slow player’s pushed result',()=>{
  const g=connection(),sent=[];
  g.sector={run:9,phase:'ended',outcome:'timeout',number:601};
  g.send=command=>sent.push(command);
  g.consume({commandId:0x2f2a,payload:Buffer.alloc(0)});
  assert.equal(g.sector.phase,'ended');
  assert.deepEqual(sent,[]);
  const previous=g.character.gigas;
  const payload=Buffer.alloc(0xfa);
  payload[0]=1;
  payload.writeUInt32LE(previous+30,4);
  g.consume({commandId:0x2f1f,payload});
  assert.equal(g.sector,null);
  assert.equal(g.character.gigas,previous+30);
  assert.deepEqual(g.lastSectorReturn,{run:9,number:601});
  assert.deepEqual(sent,[0x2af9]);
});
