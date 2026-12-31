import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {makeWorld,SectorSimulation,nativeAirborneHoldFrame,containsVolume,volumeContact,nativeFluContact,nativeFluQuery,nativeVerticalContactMode,nativeFacingOctant,nativeReversedOctant,nativeYawOffset,nativeFluSideStep,nativeExternalControlPosition,nativeExternalControlTranslation,nativeAttachedObjectMatrix,NATIVE_FACING_YAW,SETTINGS,transformPoint,initialMonsterSpawns,SectorInputTimeline} from '../src/sector-simulation.js';
import {sectorStart,sectorLoaded,sectorDeathCheck,sectorDie,sectorClear,sectorResult,sectorResultPoll,SECTOR_REVIVAL_EVENT} from '../server/native-wire.mjs';
import {GameConnection,ClientSessions,decodeSectorResult} from '../server/client-session.mjs';
import {RoomMatchRelay,WsFrameParser} from '../server/ws-relay.mjs';
import {EventEmitter} from 'node:events';
import {SECTOR_OPENING_MS} from '../src/sector-clock.js';
const data=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name,import.meta.url),'utf8'));
const sector=data('sector-0.json'),geometry=data('data--maps--planet01_dun01--0000.json');
const world=makeWorld(sector,geometry);

test('native sector start carries room/map/seed and loading carries identity',()=>{
  assert.equal(sectorStart(601,0,0x1234).toString('hex'),'590200003412');
  assert.equal(sectorLoaded(0x1234,'WebPilot').toString('hex'),'341257656250696c6f7400000000000000');
  for(const fields of [[600,0,1],[601,31,1],[601,0,-1],[601,.2,1]])assert.throws(()=>sectorStart(...fields));
});
test('Sector loading uses the assigned client number and accepts a payload-free opening reply', async () => {
  const game = new GameConnection();
  game.character = {name:'WebPilot'};
  game.sector = {phase:'loading'};
  game.consume({commandId:0x2ee0,payload:Buffer.from([0x02,0x01,0x01,0])});
  game.request = async (command, payload, expected) => {
    assert.equal(command, 0x2b3e);
    assert.deepEqual(payload, sectorLoaded(0x0102, 'WebPilot'));
    assert.equal(expected, 0x2f24);
    game.consume({commandId:expected,payload:Buffer.alloc(0)});
  };
  await game.loadedSector();
  assert.equal(game.sector.phase, 'playing');
});
test('a loaded guest keeps waiting if the host leaves and opens once on the native reply', async t => {
  t.mock.timers.enable({apis:['Date'],now:5000});
  const game=new GameConnection();
  game.character={name:'Guest'};
  game.room={ownSlot:1,players:[{slot:0,host:true},{slot:1,host:false}]};
  game.sector={phase:'loading',run:1};
  const reports=[];
  game.send=(command,payload)=>reports.push([command,payload]);
  await game.loadedSector();
  game.consume({commandId:0x272e,payload:Buffer.from([1,0,0,1,0,0x70,0,0,0,0,0,0])});
  await game.loadedSector();
  assert.deepEqual(reports,[[0x2b3e,sectorLoaded(0,'Guest')]]);
  assert.deepEqual(game.room.players,[{slot:1,host:true,position:0x70}]);
  assert.equal(game.sector.phase,'loading');
  const opening={commandId:0x2f24,payload:Buffer.from([0xcc])};
  game.consume(opening);
  t.mock.timers.setTime(5100);
  game.consume(opening);
  assert.equal(game.sector.phase,'playing');
  assert.equal(game.sector.playStartedAt,5000+SECTOR_OPENING_MS);
});
test('an own-slot departure clears loading before a late opening reply', () => {
  const game=new GameConnection();
  game.room={ownSlot:0,players:[{slot:0,host:true},{slot:1,host:false}]};
  game.sector={phase:'loading',run:1};
  game.consume({commandId:0x272e,payload:Buffer.from([1,0,0,1,0,0,0,0,0,0,0,0])});
  game.consume({commandId:0x2f24,payload:Buffer.from([0xcc])});
  assert.equal(game.room,null);
  assert.equal(game.sector,null);
});
test('original Training Camp transforms and convex planes are used for collision',()=>{
  assert.equal(world.volumes.length,44);
  assert.ok(world.triangles.length>1500);
  assert.deepEqual(transformPoint([0,0,0],sector.scene.instances[0].matrix),[-4096,0,-4096]);
  const v=world.volumes.find(entry=>entry.kind===0&&entry.id===0);
  assert.ok(v);
  assert.ok(containsVolume(v,5970-4096,210-4096));
  assert.ok(world.blocked(5970-4096,210-4096,0,53));
  assert.equal(world.blocked(5970-4096,210-4096,1000,53),false);
  assert.equal(containsVolume(v,NaN,210),false);
});
test('thirty native updates of diagonal motion is normalized and frame partitioning is stable',()=>{
  const a=new SectorSimulation(world),b=new SectorSimulation(world),c=new SectorSimulation(world);
  for(let i=0;i<60;i++){a.step({right:true},.5/SETTINGS.updatesPerSecond);b.step({right:true,up:true},.5/SETTINGS.updatesPerSecond);}
  for(let i=0;i<30;i++)c.step({right:true},1/SETTINGS.updatesPerSecond);
  assert.ok(Math.abs(Math.hypot(b.x-SETTINGS.spawn[0],b.z-SETTINGS.spawn[2])-312)<.01);
  assert.ok(Math.abs(a.x-c.x)<.001);
  assert.ok(Math.abs(a.x-SETTINGS.spawn[0]-312)<.01);
  assert.equal(a.group,1);
});
test('jump is edge-triggered, leaves ground and lands on recovered geometry',()=>{
  const p=new SectorSimulation(world);const initial=p.y;
  let peak=initial;
  for(let i=0;i<100;i++){p.step({jump:true},1/60);peak=Math.max(peak,p.y);}
  assert.ok(peak>initial+150);assert.ok(p.grounded);assert.ok(Math.abs(p.y-initial)<.001);
  // Holding jump must not bounce on landing.
  p.step({jump:true},1/60);assert.equal(p.grounded,true);
  p.step({},1/60);p.step({jump:true},1/60);assert.equal(p.grounded,false);
});
test('fast motion cannot tunnel through an original wall and guard prevents movement',()=>{
  const p=new SectorSimulation(world,{spawn:[700-4096,0,400-4096],speed:10000});
  for(let i=0;i<30;i++)p.step({down:true},.1);
  assert.equal(world.blocked(p.x,p.z,p.y,p.radius),false,'Stopped before the original wall');
  assert.equal(world.blocked(p.x,p.z-p.radius/3,p.y,p.radius),true,'The next collision substep would enter the wall');
  const before=p.x;p.step({right:true,guard:true},.1);assert.equal(p.x,before);assert.equal(p.group,27);
  const beforeDt=p.x;p.step({right:true},NaN);assert.equal(p.x,beforeDt);
});
test('sector session rejects unsupported maps and guests before network writes',async()=>{
  const g=new GameConnection();g.room={number:601,map:31,rule:2,ownSlot:0,players:[{slot:0,host:true}]};
  await assert.rejects(g.startSector(),{code:'UNSUPPORTED_SECTOR'},'map_planet.bin has rows 0..30');
  g.room.map=1;g.room.players.push({slot:1,ready:false});
  await assert.rejects(g.startSector(),{code:'NOT_READY'},'non-ready guest blocks start');
  while(g.room.players.length<=8)g.room.players.push({slot:g.room.players.length,ready:true});
  g.room.players[1].ready=true;
  await assert.rejects(g.startSector(),{code:'UNSUPPORTED_SECTOR'},'max 8 players');
  g.room.players.splice(1);g.room.rule=99;
  await assert.rejects(g.startSector(),{code:'UNSUPPORTED_SECTOR'});g.room.rule=2;
  g.room.map=0;g.room.players[0].host=false;await assert.rejects(g.startSector(),{code:'NOT_HOST'});
  g.close();assert.equal(g.sector,null);
});
test('Sector terminal packets preserve the native identity, sentinel, token and slot fields',()=>{
  assert.equal(sectorDeathCheck(0x1234).toString('hex'),'34120000');
  assert.equal(sectorDie(0x1234,0x5678).toString('hex'),'34127856ffff0100');
  assert.equal(sectorClear(0x1234,'WebPilot',0x87654321).toString('hex'),'341257656250696c6f740000000000000021436587');
  const result=sectorResult(0x1234,'WebPilot',5,true);
  assert.equal(result.length,41);
  assert.deepEqual(result.subarray(0,17),sectorLoaded(0x1234,'WebPilot'));
  assert.deepEqual([...result.subarray(17,25)],[0,0,0,0,0,1,0,0]);
  assert.equal(sectorResultPoll(0x1234).toString('hex'),'3412');
});

function terminalSession(){
  const game=new GameConnection();
  const room={number:601,map:0,rule:2,ownSlot:0,players:[{slot:0,host:true}]};
  Object.assign(game,{connected:true,clientNumber:1,character:{name:'WebPilot',gigas:0},room,
    sector:{number:601,run:0x12345678,phase:'playing'}});
  return {game,room,run:game.sector.run};
}
const resultRecord=()=>{const payload=Buffer.alloc(0xfa);payload[0]=1;return payload;};

test('solo Sector chat keeps history within the run and leaves channel chat untouched',()=>{
  const {game}=terminalSession();
  game.ready=true;
  game.send=()=>assert.fail('solo gameplay chat stays in the Sector');
  game.chat('Ready for the boss',true);
  assert.deepEqual(game.sector.chat,[{text:'[WebPilot] Ready for the boss',sequence:1}]);
  for(let i=0;i<100;i++)game.chat('Go',true);
  assert.equal(game.sector.chat.length,100);
  assert.equal(game.sector.chat[0].sequence,2);
  assert.equal(game.sector.chat.at(-1).sequence,101);
  assert.deepEqual(game.messages,[]);
  assert.throws(()=>game.chat('x'.repeat(24),true),{code:'INVALID_INPUT'});
  game.sector.phase='result';
  assert.throws(()=>game.chat('Finished',true),{code:'NO_SECTOR'});
});

test('Sector results decode native slot columns, weighted points and balance delta',()=>{
  const payload=resultRecord(),slot=7;
  payload.writeUInt32LE(1025,4);
  payload[0x5e+slot]=1;payload[0x66+slot]=1;
  for(const [offset,value]of [[0x76,31],[0x96,13],[0xb6,2],[0xc6,36],[0xda,4],[0xea,8]])payload.writeUInt16LE(value,offset+slot*2);
  assert.deepEqual(decodeSectorResult(payload,slot,1000,123400),{
    gigas:25,baseExp:31,partyExp:4,coinExp:8,totalExp:43,points:19,playerKills:2,mobKills:36,levelUp:true,elapsedMs:123400,
  });
  const plain=decodeSectorResult(payload,0,1025,0);
  assert.equal(plain.gigas,0);assert.equal(plain.points,0);assert.equal(plain.levelUp,false);
  assert.throws(()=>decodeSectorResult(payload.subarray(0,249),slot,0,0),{code:'BAD_SECTOR'});
  assert.throws(()=>decodeSectorResult(payload,8,0,0),{code:'BAD_SECTOR'});
});

test('Sector results capture wall time from the end of the opening once',async t=>{
  t.mock.timers.enable({apis:['Date'],now:5000});
  const {game,run}=terminalSession();
  game.sector.phase='loading';
  const loading={commandId:0x2f24,payload:Buffer.from([0xcc])};
  game.consume(loading);
  assert.equal(game.sector.playStartedAt,5000+SECTOR_OPENING_MS);
  t.mock.timers.setTime(5000+SECTOR_OPENING_MS-1);
  await assert.rejects(game.finishSector(run,'clear'),{code:'BAD_SECTOR'});
  t.mock.timers.setTime(8500+SECTOR_OPENING_MS);
  game.consume(loading);
  Object.assign(game.sector,{outcome:'clear',phase:'ended',endedAt:Date.now()});
  t.mock.timers.setTime(13700+SECTOR_OPENING_MS);
  game.request=async()=>({payload:resultRecord()});
  await game.requestSectorResult(run);
  assert.equal(game.sector.result.elapsedMs,3500);
  t.mock.timers.setTime(14700+SECTOR_OPENING_MS);
  await game.requestSectorResult(run);
  assert.equal(game.sector.result.elapsedMs,3500);
});

test('server Time Over only applies after the Sector opening and requests an alive result',async t=>{
  t.mock.timers.enable({apis:['Date'],now:5000});
  const {game,run}=terminalSession();
  const timeout={commandId:0x272d,payload:Buffer.alloc(0)};
  game.sector.phase='loading';
  game.consume(timeout);
  game.consume({commandId:0x2f24,payload:Buffer.from([0xcc])});
  t.mock.timers.setTime(5000+SECTOR_OPENING_MS-1);
  game.consume(timeout);
  assert.equal(game.sector.phase,'playing');
  assert.equal(game.sector.outcome,undefined);
  t.mock.timers.setTime(5000+SECTOR_OPENING_MS);
  game.consume(timeout);
  assert.equal(game.sector.phase,'ended');
  assert.equal(game.sector.outcome,'timeout');
  game.request=async(command,payload,expected)=>{
    assert.equal(command,0x2b38);assert.equal(expected,0x2f1f);
    assert.equal(payload[17],1);
    return {payload:resultRecord()};
  };
  await game.finishSector(run,'clear');
  await game.requestSectorResult(run);
  game.consume(timeout);
  assert.equal(game.sector.phase,'result');
  assert.equal(game.sector.outcome,'timeout');
});

test('server Time Over resolves an in-flight clear report without a win acknowledgement',async()=>{
  const {game,run}=terminalSession();
  game.send=command=>{
    assert.equal(command,0x2b46);
    const frame={commandId:0x272d,payload:Buffer.alloc(0)};
    game.consume(frame);game.emit('frame',frame);
  };
  await game.finishSector(run,'clear');
  assert.equal(game.sector.phase,'ended');
  assert.equal(game.sector.outcome,'timeout');
});

test('server Time Over interrupts the death wait without reporting a second outcome',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,run}=terminalSession();
  game.request=async(command,payload)=>{
    if(command===0x2b6f)return {payload:Buffer.from([1,0,0,0])};
    assert.equal(command,0x2b38);assert.equal(payload[17],0);
    return {payload:resultRecord()};
  };
  await game.beginSectorDeath(run);
  const finish=game.finishSector(run,'die');
  assert.equal(game.sector.phase,'dying');
  game.consume({commandId:0x272d,payload:Buffer.alloc(0)});
  await finish;
  assert.equal(game.sector.phase,'ended');
  assert.equal(game.sector.outcome,'timeout');
  await game.requestSectorResult(run);
  assert.equal(game.sector.phase,'result');
});

test('a clear requests results once and returns to the same room, which can start again',async()=>{
  const {game,room,run}=terminalSession();
  const sent=[];
  let resultPending=true;
  game.request=async(command,payload,expected)=>{
    sent.push([command,expected]);
    if(command===0x2b46)return {payload:Buffer.from([1,0])};
    if(command===0x2b38){
      if(resultPending){resultPending=false;throw Error('lost result reply');}
      return {payload:resultRecord()};
    }
    if(command===0x2b3f){
      const payload=Buffer.alloc(0);
      game.consume({commandId:expected,payload});
      return {payload};
    }
    assert.equal(command,0x2b0b);
    const start=Buffer.alloc(14);start[0]=1;start.writeUInt16LE(room.number,2);start.writeUInt32LE(run+1,8);
    return {payload:start};
  };
  await assert.rejects(game.returnFromSector(run),{code:'BAD_SECTOR'});
  await assert.rejects(game.requestSectorResult(run),{code:'BAD_SECTOR'});
  await game.finishSector(run,'clear');
  assert.deepEqual(sent,[[0x2b46,[0x272a,0x272d]]]);
  const startingBalance=game.character.gigas;
  await assert.rejects(game.requestSectorResult(run),/lost result reply/);
  assert.equal(game.sector.phase,'ended');
  assert.equal(game.character.gigas,startingBalance);
  assert.equal(game.sector.resultRequest,undefined);
  await assert.rejects(game.finishSector(run,'die'),{code:'BAD_SECTOR'});
  await game.finishSector(run,'clear');
  await game.requestSectorResult(run);
  await game.requestSectorResult(run);
  assert.equal(game.sector.phase,'result');
  await game.returnFromSector(run);
  await game.returnFromSector(run);
  assert.equal(game.room,room);assert.equal(game.sector,null);
  await game.startSector();
  assert.equal(game.sector.phase,'loading');assert.equal(game.sector.run,run+1);
  await assert.rejects(game.finishSector(run,'clear'),{code:'NO_SECTOR'});
  assert.deepEqual(sent,[[0x2b46,[0x272a,0x272d]],[0x2b38,0x2f1f],[0x2b38,0x2f1f],[0x2b3f,0x2f2a],[0x2b0b,0x2ef3]]);
});

test('a server-pushed result exit applies only to the completed Sector result',async()=>{
  const {game,room,run}=terminalSession();
  const frame={commandId:0x2f2a,payload:Buffer.alloc(0)};
  game.consume(frame);
  assert.equal(game.sector.phase,'playing');
  game.sector.phase='result';
  game.consume(frame);
  assert.equal(game.sector,null);assert.equal(game.room,room);
  await game.returnFromSector(run);
});

test('defeat waits for the six-second death window and requires the death acknowledgement',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,run}=terminalSession();
  const sent=[];
  let acknowledge=false;
  game.request=async(command,payload,expected)=>{
    sent.push([command,expected]);
    if(command===0x2b6f)return {payload:Buffer.from([1,0,0,0])};
    if(command===0x2b3b){
      assert.deepEqual(payload,sectorDie(1,0x3456));
      if(acknowledge)game.consume({commandId:0x2f22,payload:Buffer.from([1,0,0,0,0,0,0,0])});
      return {payload:Buffer.alloc(2)};
    }
    assert.equal(payload[17],0);
    return {payload:resultRecord()};
  };
  await game.beginSectorDeath(run);
  assert.equal(game.sector.deathReadyAt,16000);
  assert.equal(game.sector.outcome,undefined);
  const finish=game.finishSector(run,'die',0x3456);
  assert.equal(game.sector.phase,'dying');
  t.mock.timers.tick(5999);
  await Promise.resolve();
  assert.deepEqual(sent,[[0x2b6f,[0x2f54,0x272d]]]);
  t.mock.timers.tick(1);
  await assert.rejects(finish,{code:'BAD_SECTOR'});
  acknowledge=true;
  await game.finishSector(run,'die',0x1234);
  assert.equal(game.sector.phase,'ended');
  await game.requestSectorResult(run);
  assert.equal(game.sector.phase,'result');
  assert.deepEqual(sent,[[0x2b6f,[0x2f54,0x272d]],[0x2b3b,[0x272a,0x272d]],[0x2b3b,[0x272a,0x272d]],[0x2b38,0x2f1f]]);
});
test('a Revival Pack reopens play during the native death window',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,run}=terminalSession();
  Object.assign(game.character,{revivalPack:4030101,revivalPackCount:2});
  const sent=[];
  let accepted=false;
  game.request=async(command,payload,expected,timeout,accept)=>{
    if(command===0x2b36){
      sent.push([command,payload.readUInt32LE(2)]);
      assert.equal(payload.length,21);
      assert.equal(payload.readUInt16LE(0),game.clientNumber);
      assert.equal(payload.subarray(6).toString('latin1').split('\0')[0],game.character.name);
      const frame={commandId:expected,payload:revivalEvent(0,accepted)};
      assert.equal(accept(revivalEvent(1,true)),false);
      assert.equal(accept(frame.payload),true);
      game.consume(frame);
      return frame;
    }
    assert.equal(command,0x2b6f);
    return {payload:Buffer.from([1,0,0,0])};
  };
  await game.useRevivalPack(run);
  assert.deepEqual(sent,[]);
  await game.beginSectorDeath(run);
  const finish=game.finishSector(run,'die');
  t.mock.timers.tick(5000);
  await game.useRevivalPack(run);
  assert.equal(game.sector.phase,'dying');
  assert.equal(game.sector.deathReadyAt,16000);
  assert.equal(game.character.revivalPackCount,2);
  accepted=true;
  await game.useRevivalPack(run);
  await finish;
  assert.equal(game.sector.phase,'playing');
  assert.equal(game.sector.deathReadyAt,undefined);
  assert.equal(game.sector.outcome,undefined);
  assert.equal(game.character.revivalPackCount,1);
  assert.deepEqual(sent,[[0x2b36,2],[0x2b36,2]]);
  await game.beginSectorDeath(run);
  assert.equal(game.sector.deathReadyAt,21000);
  await game.useRevivalPack(run);
  assert.equal(game.sector.phase,'playing');
  assert.equal(game.character.revivalPackCount,0);
  assert.equal(sent.length,3);
  await game.beginSectorDeath(run);
  await game.useRevivalPack(run);
  assert.equal(game.sector.phase,'dying');
  assert.equal(sent.length,3);
});

function revivalEvent(slot,accepted){
  return Buffer.from([slot,0,Number(accepted),0]);
}

test('the native Revival Pack response restores the whole team and cancels defeat',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,room,run}=terminalSession();
  room.players.push({slot:1});
  Object.assign(game.sector,{phase:'dying',deadSlots:[0,1],deathReadyAt:16000});
  game.request=()=>assert.fail('a revived teammate prevents the defeat report');
  const finish=game.finishSector(run,'die');
  const revive=(slot=1,accepted=true)=>game.consume({commandId:SECTOR_REVIVAL_EVENT,payload:revivalEvent(slot,accepted)});
  revive(1,false);
  revive(4);
  assert.equal(game.sector.phase,'dying');
  revive();
  await finish;
  assert.equal(game.sector.phase,'playing');
  assert.deepEqual(game.sector.deadSlots,[]);
  assert.equal(game.sector.revivalPackUsed,undefined);
  assert.deepEqual(game.sector.revivedSlots,[1]);
  t.mock.timers.tick(2000);
  game.consume({commandId:0x2f54,payload:Buffer.from([1,0,1,0])});
  revive();
  assert.equal(game.sector.phase,'playing');
  assert.equal(game.sector.deathReadyAt,undefined);
  assert.deepEqual(game.sector.deadSlots,[]);
});

test('a Rebirth pickup revives teammates without spending a Revival Pack',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,room,run}=terminalSession();
  room.players.push({slot:1});
  const drop={kind:7,type:6,picked:false};
  Object.assign(game.sector,{phase:'dying',deadSlots:[0],deathReadyAt:16000,drops:[drop]});
  game.request=()=>assert.fail('a living teammate prevents the defeat report');
  const finish=game.finishSector(run,'die');
  const frame={commandId:0x2f23,payload:Buffer.from([1,0,7,6])};
  game.consume(frame);
  await finish;
  assert.equal(game.sector.phase,'playing');
  assert.deepEqual(game.sector.deadSlots,[]);
  assert.equal(game.sector.revivedSlots,undefined);
  assert.equal(drop.pickedBy,1);
  game.consume({commandId:0x2f54,payload:Buffer.from([1,0,1,0])});
  game.consume(frame);
  assert.deepEqual(game.sector.deadSlots,[1]);
});

test('a spectator can finish and request results after the last living teammate leaves',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,room,run}=terminalSession();
  room.players.push({slot:1},{slot:4});
  Object.assign(game.sector,{phase:'spectating',deadSlots:[0,4],deathReadyAt:9000});
  const receive=(commandId,bytes)=>game.consume({commandId,payload:Buffer.from(bytes)});
  const leave=slot=>receive(0x272e,[1,0,slot,1,0x70,0,0,0,0,0,0,0]);
  const sent=[];
  game.request=async(command,payload)=>{
    sent.push(command);
    if(command===0x2b3b){
      receive(0x2f22,[1,0,0,0,0,0,0,0]);
      return {payload:Buffer.alloc(2)};
    }
    assert.equal(command,0x2b38);
    assert.equal(payload[17],0);
    return {payload:resultRecord()};
  };
  leave(4);
  receive(0x2f54,[1,0,4,0]);
  assert.deepEqual(game.sector.deadSlots,[0]);
  await game.finishSector(run,'die');
  assert.equal(game.sector.phase,'spectating');
  await assert.rejects(game.requestSectorResult(run),{code:'BAD_SECTOR'});
  leave(1);
  assert.equal(game.sector.phase,'dying');
  assert.equal(game.sector.deathReadyAt,16000);
  const finish=game.finishSector(run,'die');
  t.mock.timers.tick(5999);
  leave(1);
  assert.equal(game.sector.deathReadyAt,16000);
  assert.deepEqual(sent,[]);
  t.mock.timers.tick(1);
  await finish;
  await game.requestSectorResult(run);
  assert.equal(game.sector.outcome,'die');
  assert.equal(game.sector.phase,'result');
  assert.deepEqual(game.sector.resultRows.map(row=>row.slot),[0]);
  assert.deepEqual(sent,[0x2b3b,0x2b38]);
});

test('a kick during Sector opens the team defeat window and self-kick aborts an active death wait',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,room,run}=terminalSession();
  room.players.push({slot:1});
  Object.assign(game.sector,{phase:'spectating',deadSlots:[0],deathReadyAt:9000});
  const receive=(commandId,bytes)=>game.consume({commandId,payload:Buffer.from(bytes)});
  let finishErr=null;
  const finish=game.finishSector(run,'die').catch(err=>{finishErr=err;});
  receive(0x2f21,[1,0,1,0]);
  assert.equal(game.sector.phase,'dying');
  assert.equal(game.sector.deathReadyAt,16000);
  const waitFinish=game.finishSector(run,'die').catch(err=>{finishErr=err;});
  t.mock.timers.tick(1000);
  receive(0x2f21,[1,0,0,0]);
  await Promise.all([finish,waitFinish]);
  assert.equal(game.room,null);
  assert.equal(game.sector,null);
  assert.equal(finishErr?.code,'NO_SECTOR');

  // Self-departure (0x272e for ownSlot) also aborts an in-flight death wait cleanly.
  const dep=terminalSession();
  Object.assign(dep.game.sector,{phase:'dying',deadSlots:[0],deathReadyAt:16000});
  let depErr=null;
  const depWait=dep.game.finishSector(dep.run,'die').catch(err=>{depErr=err;});
  t.mock.timers.tick(500);
  dep.game.consume({commandId:0x272e,payload:Buffer.from([1,0,0,1,0x70,0,0,0,0,0,0,0])});
  await depWait;
  assert.equal(dep.game.sector,null);
  assert.equal(depErr?.code,'NO_SECTOR');
});

test('the last teammate dying extends an in-flight defeat wait to the team deadline',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:10000});
  const {game,room,run}=terminalSession();
  room.players.push({slot:1});
  Object.assign(game.sector,{phase:'dying',deadSlots:[0],deathReadyAt:12000});
  const receive=(commandId,bytes)=>game.consume({commandId,payload:Buffer.from(bytes)});
  const sent=[];
  game.request=async command=>{
    sent.push(command);
    receive(0x2f22,[1,0,0,0,0,0,0,0]);
    return {payload:Buffer.alloc(2)};
  };
  const finish=game.finishSector(run,'die');
  t.mock.timers.tick(1000);
  receive(0x2f54,[1,0,1,0]);
  assert.equal(game.sector.deathReadyAt,17000);
  t.mock.timers.tick(1000);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(sent,[]);
  t.mock.timers.tick(5000);
  await finish;
  assert.deepEqual(sent,[0x2b3b]);
});

test('a Sector spectator receives Time Over as a downed player',()=>{
  const {game}=terminalSession();
  game.sector.phase='spectating';
  game.consume({commandId:0x272d,payload:Buffer.alloc(0)});
  assert.equal(game.sector.phase,'ended');
  assert.equal(game.sector.outcome,'timeout');
  assert.equal(game.sector.aliveAtTimeout,false);
});
test('a Sector spectator can report kills and clear the Sector while teammates are alive',async()=>{
  const {game,room,run}=terminalSession();
  room.players.push({slot:1});
  Object.assign(game.sector,{phase:'spectating',deadSlots:[0],deathReadyAt:9000});
  const sent=[];
  game.request=async(command,payload,expected)=>{
    sent.push([command,expected]);
    if(command===0x2b3a)return {payload:Buffer.from([1,0,payload[0],0,0,0,0,0])};
    if(command===0x2b46)return {payload:Buffer.from([1,0])};
    assert.equal(command,0x2b38);
    assert.equal(payload[17],1);
    return {payload:resultRecord()};
  };
  await game.reportSectorKill(run,0,1,0);
  await game.finishSector(run,'clear');
  assert.equal(game.sector.outcome,'clear');
  assert.equal(game.sector.phase,'ended');
  await game.requestSectorResult(run);
  assert.equal(game.sector.phase,'result');
  assert.deepEqual(sent,[
    [0x2b3a,[0x2f25,0x272d]],
    [0x2b46,[0x272a,0x272d]],
    [0x2b38,0x2f1f],
  ]);
});
test('selected BON clips have finite packed matrices for every bound mesh',()=>{
  for(const stem of ['hs','az','gr','planet01_mon01','planet01_mon03']){
    const d=data('sector-'+stem+'.json');
    for(const mesh of d.meshes){const bytes=Buffer.from(d.motion.tracks[mesh.boneName],'base64');assert.equal(bytes.length,d.motion.frameCount*64);for(let offset=0;offset<bytes.length;offset+=4)assert.ok(Number.isFinite(bytes.readFloatLE(offset)));}
    for(const group of (stem.startsWith('planet')?[0,1,2,7,8,9,10,15,16,17,18,19,20,21,22,26]:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,26,27,28,29,36,41]))assert.ok(d.motion.groups[group].length>0);
    assert.equal(d.motion.frameMetadata.length,d.motion.frameCount);
    assert.equal(d.motion.frameMovementParameters.length,d.motion.frameCount);
    for(const ref of d.motion.references)assert.ok(d.motion.tracks[ref.boneName],ref.boneName);
  }
});

test('first-wave monster selection follows dungeon validity and original map markers',()=>{
  const spawns=initialMonsterSpawns(sector,world);
  assert.deepEqual(spawns.map(s=>s.id),[0,1,2,3,4,5,6]);
  assert.deepEqual(spawns.map(s=>s.name),['Ganda','Ganda','Ganda','Ganda','Slapper','Slapper','Slapper']);
  assert.equal(spawns[0].x,-1248);assert.equal(spawns[0].z,-3168);
  assert.equal(spawns[6].x,-480);assert.equal(spawns[6].z,-3296);
  for(const s of spawns)assert.ok(Number.isFinite(s.y));
  const incomplete=structuredClone(sector);incomplete.monsterPlacements=[];
  assert.throws(()=>initialMonsterSpawns(incomplete,world),/Missing native monster placement/);
});

test('attack metadata preserves original BON bytes and floats at the clip boundary',()=>{
  const d=data('sector-hs.json'),start=d.motion.groups[7].first;
  assert.deepEqual(d.motion.frameMetadata[start+4],[2,1,0]);
  assert.ok(Math.abs(d.motion.frameMovementParameters[start]-14.133333)<.00001);
  assert.equal(d.motion.references.filter(v=>v.type===1).length,1);
});

test('slow render frames respect input timestamps and retain short jump/attack taps',()=>{
  const input=new SectorInputTimeline(),p=new SectorSimulation(world),start=p.x;
  input.record('ArrowRight',true,800);input.record('ArrowRight',false,1001);
  for(let tick=1;tick<=30;tick++)p.step(input.sample(tick*1000/SETTINGS.updatesPerSecond),1/SETTINGS.updatesPerSecond);
  assert.ok(p.x-start>60&&p.x-start<74,'Only the final 200 ms may move');
  assert.equal(input.sample(1100).right,false);
  input.record('KeyC',true,1110);input.record('KeyC',false,1120);
  const tap=input.sample(1133);assert.equal(tap.jump,true);
  p.step(tap,1/SETTINGS.updatesPerSecond);assert.equal(p.grounded,false);
  assert.equal(input.sample(1166).jump,false);
  input.record('KeyV',true,1170);input.record('KeyV',false,1180);
  assert.equal(input.sample(1200).attack,true);assert.equal(input.sample(1233).attack,false);
  input.record('ArrowRight',true,1240);input.clear();assert.equal(input.sample(1300).right,false);
});

const flatWorld={ground:()=>0,blocked:()=>false};
const tick=(p,input={},count=1)=>{for(let i=0;i<count;i++)p.step(input,1/SETTINGS.updatesPerSecond);};
const actionBot=stem=>new SectorSimulation(flatWorld,{spawn:[0,0,0],motion:data('sector-'+stem+'.json').motion});

test('all starters enter, loop and release their original guard groups without travelling or restarting the hold action',()=>{
  for(const [stem,length]of [['hs',52],['az',45],['gr',79]]){
    const p=actionBot(stem),facing=p.facing;
    assert.equal(p.clipLength(27),1);assert.equal(p.clipLength(28),length);assert.equal(p.clipLength(29),1);
    tick(p,{guard:true,right:true});assert.equal(p.group,28);assert.equal(p.frameTime,0);
    assert.deepEqual(p.motionHistory.slice(-2),[27,28]);assert.deepEqual(p.actionDirection,[0,0]);
    const action=p.actionId;
    tick(p,{guard:true,right:true,attack:true,jump:true},length-1);
    assert.equal(p.group,28);assert.ok(p.frameTime>0);assert.equal(p.actionId,action);
    tick(p,{guard:true});assert.equal(p.group,28);assert.equal(p.frameTime,0);assert.equal(p.actionId,action);
    assert.equal(p.x,0);assert.equal(p.z,0);assert.equal(p.facing,facing);assert.equal(p.jumpFlight,null);assert.equal(p.queuedAttack,null);
    tick(p,{right:true,attack:true,jump:true});assert.equal(p.group,0);assert.deepEqual(p.motionHistory.slice(-2),[29,0]);
    assert.equal(p.x,0);assert.equal(p.jumpFlight,null);
    tick(p,{right:true});assert.equal(p.group,1);assert.ok(p.x>0);
  }
});

test('releasing guard during entry uses release without passing through its hold clip',()=>{
  for(const stem of ['hs','az','gr']){
    const p=actionBot(stem);p.setGroup(27);tick(p,{});
    assert.equal(p.group,0);assert.deepEqual(p.motionHistory.slice(-3),[27,29,0]);assert.equal(p.motionHistory.includes(28),false);
  }
});

test('ordinary guard entry is accepted from idle and walk without interrupting run, brake, combo or flight',()=>{
  for(const group of [0,1,2,3,7,14]){
    const p=actionBot('hs');p.setGroup(group);p.actionDirection=[1,0];tick(p,{right:true,run:group===2,guard:true});
    if([0,1].includes(group))assert.equal(p.group,28);else assert.equal(p.group,group);
  }
  const p=actionBot('hs');tick(p,{jump:true});const flight=p.jumpFlight;tick(p,{guard:true});
  assert.equal(p.jumpFlight,flight);assert.equal(p.group,4);assert.equal(p.grounded,false);
});

test('punches queue through all four native stages without restarting or auto-repeating a held key',()=>{
  for(const stem of ['hs','az','gr']){
    const p=actionBot(stem);tick(p,{attack:true});assert.equal(p.group,7);
    tick(p,{attack:true},p.clipLength(7));assert.equal(p.group,0,'Holding V produces one punch');
    tick(p,{});tick(p,{attack:true});
    for(const stage of [7,8,9]){
      assert.equal(p.group,stage);
      tick(p,{},5);tick(p,{attack:true});assert.ok(p.queuedAttack);
      const time=p.frameTime;tick(p,{attack:true});assert.ok(p.frameTime>time,'Queueing does not reset the current pose');
      for(let i=0;i<40&&p.group===stage;i++)tick(p,{attack:true});
      assert.equal(p.group,stage+1);
    }
    tick(p,{});tick(p,{attack:true});assert.equal(p.queuedAttack,null,'Finisher cannot queue a fifth punch');
    tick(p,{},p.clipLength(10));assert.equal(p.group,0);
    assert.deepEqual(p.motionHistory.slice(-5),[7,8,9,10,0]);
    tick(p,{attack:true});assert.equal(p.group,7,'A new chain starts at punch one');
  }
  const input=new SectorInputTimeline(),p=actionBot('hs');
  input.record('KeyV',true,0);p.step(input.sample(0),1/SETTINGS.updatesPerSecond);
  for(let t=1;t<=5;t++)p.step(input.sample(t*1000/SETTINGS.updatesPerSecond),1/SETTINGS.updatesPerSecond);
  input.record('KeyV',false,170);input.record('KeyV',true,175);input.record('KeyV',false,180);
  p.step(input.sample(200),1/SETTINGS.updatesPerSecond);
  assert.ok(p.queuedAttack,'A release/repress between ticks still buffers the next punch');
});

test('stationary, walking and running jumps select their native attack clips and keep their flight clock',()=>{
  for(const stem of ['hs','az','gr'])for(const [controls,jump,attack] of [[{},4,11],[{right:true},5,12],[{right:true,run:true},6,13]]){
    const p=actionBot(stem),baseline=actionBot(stem);
    tick(p,{...controls,jump:true},5);tick(baseline,{...controls,jump:true},5);
    assert.equal(p.group,jump);const before=p.y;
    tick(p,{...controls,attack:true});tick(baseline,controls);
    assert.equal(p.group,attack);assert.ok(p.y>before);assert.equal(p.y,baseline.y);assert.equal(p.vy,baseline.vy);
    tick(p,controls);tick(p,{...controls,attack:true});assert.equal(p.group,attack);
    assert.ok(p.frameTime>1/SETTINGS.updatesPerSecond,'A second tap cannot restart an air attack');
    for(let i=0;i<60&&!p.grounded;i++)tick(p,controls);
    assert.ok(p.grounded);assert.equal(p.group,0);assert.equal(p.y,0);
    tick(p,{jump:true,attack:true});assert.equal(p.group,11,'Simultaneous C+V also attacks');
  }
});

test('a stationary combo continuation clears the preceding directional attack displacement',()=>{
  for(const stem of ['hs','az','gr']){
    const p=actionBot(stem);tick(p,{right:true,attack:true});tick(p,{right:true},5);
    tick(p,{attack:true});assert.ok(p.queuedAttack);assert.deepEqual(p.queuedAttack.direction,null);
    for(let i=0;i<40&&p.group===7;i++)tick(p,{attack:true});
    assert.equal(p.group,8);assert.deepEqual(p.actionDirection,[0,0]);const x=p.x,facing=p.facing;
    tick(p,{},5);assert.equal(p.x,x);assert.equal(p.facing,facing,'Stationary follow-up keeps facing without retaining translation');
    tick(p,{up:true,attack:true});assert.ok(p.queuedAttack);
    for(let i=0;i<40&&p.group===8;i++)tick(p,{up:true,attack:true});
    assert.equal(p.group,9);assert.deepEqual(p.actionDirection,[0,1]);const z=p.z;
    tick(p,{});assert.ok(p.z>z,'A later directional continuation restores authored displacement');
  }
});

test('run release plays the complete native brake clip and its per-frame slide, stopping at walls',()=>{
  for(const stem of ['hs','az','gr']){
    const p=actionBot(stem);tick(p,{right:true,run:true},10);const before=p.x;
    tick(p,{});assert.equal(p.group,3);assert.ok(p.x>before);
    const first=p.x-before;let previous=p.x;
    tick(p,{});assert.ok(p.x-previous<first,'The brake speed declines');
    while(p.group===3)tick(p,{});
    const clip=p.motion.groups[3];
    const expected=p.motion.frameMovementParameters.slice(clip.first,clip.first+clip.length).reduce((a,b)=>a+b,0);
    assert.ok(Math.abs(p.x-before-expected)<.0001);
    const fast=new SectorSimulation(flatWorld,{spawn:[0,0,0],speed:2000,motion:p.motion});
    tick(fast,{right:true,run:true},10);const fastStart=fast.x;
    tick(fast,{},clip.length);assert.ok(Math.abs(fast.x-fastStart-expected)<.0001,'Authored brake travel is independent of character speed');
    const stopped=p.x;tick(p,{},30);assert.equal(p.x,stopped);
    const wall={ground:()=>0,blocked:x=>x>20};
    const blocked=new SectorSimulation(wall,{spawn:[0,0,0],motion:p.motion});
    tick(blocked,{right:true,run:true});tick(blocked,{},30);assert.ok(blocked.x<=20,'Braking uses swept collision too');
  }
});

test('walking stops immediately, and pause/input cancellation drops buffered punches',()=>{
  const p=actionBot('hs');tick(p,{right:true},8);const before=p.x;tick(p,{});
  assert.equal(p.group,0);assert.equal(p.x,before);
  tick(p,{attack:true});tick(p,{},5);tick(p,{attack:true});assert.ok(p.queuedAttack);
  p.cancelBufferedInput();tick(p,{},30);assert.equal(p.group,0);assert.equal(p.queuedAttack,null);
});

test('combo readiness follows the original BON attack marker rather than accepting an instant extra tap',()=>{
  const p=actionBot('hs');tick(p,{attack:true});tick(p,{});tick(p,{attack:true});
  assert.equal(p.queuedAttack,null,'An early tap before source frame 4 is ignored');
  tick(p,{},3);assert.equal(p.comboWindowOpen(),true);tick(p,{attack:true});assert.ok(p.queuedAttack);
  const held=actionBot('hs');tick(held,{attack:true});tick(held,{});tick(held,{attack:true},4);
  assert.ok(held.queuedAttack,'A fresh press held across the marker is accepted when the window opens');
  const rhythm=actionBot('hs');
  for(let press=0;press<4;press++){
    tick(rhythm,{attack:true,attackPressed:true});
    tick(rhythm,{attack:true,attackPressed:false},8);
  }
  tick(rhythm,{},30);
  assert.deepEqual(rhythm.motionHistory,[0,7,8,9,10,0],'A regular four-press rhythm reaches the finisher');
});

test('directional double tap starts running, a held arrow and Shift do not',()=>{
  const input=new SectorInputTimeline(),p=actionBot('hs');
  input.record('ArrowRight',true,0);input.record('ShiftLeft',true,0);
  p.step(input.sample(0),1/SETTINGS.updatesPerSecond);assert.equal(p.group,1);
  for(let n=1;n<=10;n++)p.step(input.sample(n*30),1/SETTINGS.updatesPerSecond);
  assert.equal(p.group,1,'Holding a direction cannot count as a second tap');
  input.record('ArrowRight',false,310);p.step(input.sample(310),1/SETTINGS.updatesPerSecond);
  input.sample(320); // Idle exceeds300ms since the first press; native541 clears it.
  input.record('ArrowRight',true,350);p.step(input.sample(350),1/SETTINGS.updatesPerSecond);assert.equal(p.group,1);
  input.record('ArrowRight',false,390);p.step(input.sample(390),1/SETTINGS.updatesPerSecond);
  input.record('ArrowRight',true,420);p.step(input.sample(420),1/SETTINGS.updatesPerSecond);assert.equal(p.group,2);
  input.record('ArrowRight',false,470);p.step(input.sample(470),1/SETTINGS.updatesPerSecond);assert.equal(p.group,3);
});

test('native direction histories expire only beyond300ms and clear on pause',()=>{
  const input=new SectorInputTimeline();
  input.record('ArrowUp',true,0);input.sample(0);input.record('ArrowUp',false,30);input.sample(30);
  input.sample(300);input.record('ArrowUp',true,300);assert.equal(input.sample(300).run,true);
  input.clear();input.record('ArrowUp',true,0);input.sample(0);input.record('ArrowUp',false,30);input.sample(30);
  input.sample(301);input.record('ArrowUp',true,302);assert.equal(input.sample(302).run,false);
  input.record('ArrowUp',false,330);input.sample(330);input.record('ArrowRight',true,350);
  assert.equal(input.sample(350).run,false,'Different first taps do not combine');
  input.clear();input.record('ArrowRight',true,360);assert.equal(input.sample(360).run,false);
});

test('running survives a diagonal turn, then fully idle input clears the native latch',()=>{
  const input=new SectorInputTimeline();
  input.record('ArrowRight',true,0);input.sample(0);input.record('ArrowRight',false,40);input.sample(40);
  input.record('ArrowRight',true,80);assert.equal(input.sample(80).run,true);
  input.record('ArrowUp',true,110);assert.equal(input.sample(110).run,true);
  input.record('ArrowRight',false,150);assert.equal(input.sample(150).run,true);
  input.record('ArrowUp',false,200);assert.equal(input.sample(200).run,false);
  input.sample(500);input.record('ArrowUp',true,530);assert.equal(input.sample(530).run,false);
});

test('each starter jump follows its BON height curve and independent clock through an air attack',()=>{
  assert.equal(SETTINGS.tickMs,33,'Native557 initializes0x21ms; native554/512 consume that period');
  for(const stem of ['hs','az','gr'])for(const [controls,group]of [[{},4],[{right:true},5],[{right:true,run:true},6]]){
    const p=actionBot(stem),clip=p.motion.groups[group],heights=p.motion.frameMovementParameters.slice(clip.first,clip.first+clip.length);
    tick(p,{...controls,jump:true});assert.equal(p.y,heights[0]);
    for(let i=1;i<clip.length;i++){
      tick(p,{...controls,attack:i===5});
      assert.ok(Math.abs(p.y-(heights[i]<5?0:heights[i]))<1e-6,`${stem} group${group} jump tick${i}, including native below5 clamp`);
      if(i===5)assert.equal(p.group,group+7);
    }
    assert.equal(p.grounded,true);assert.equal(p.group,controls.right?(controls.run?2:1):0,'Movement can resume after the below5 floor clamp lands the jump');
    assert.equal(p.jumpFlight,null);assert.equal(p.y,0);
    assert.equal(clip.length*SETTINGS.tickMs,group===6?891:759,'Original27/23 frame durations at the recovered33ms period');
  }
});

test('jumps to a lower floor retain the final source tail and flight clock until landing',()=>{
  for(const stem of ['hs','az','gr'])for(const [controls,group]of [[{},4],[{right:true},5],[{right:true,run:true},6]]){
    const p=actionBot(stem);let floor=200;p.world={ground:()=>floor,blocked:()=>false};p.reset();
    tick(p,{...controls,jump:true});floor=0;
    const clip=p.motion.groups[group],tail=p.motion.frameMovementParameters[clip.first+clip.length-4];
    tick(p,{...controls,attack:true},clip.length-1);
    assert.ok(p.jumpFlight);assert.equal(p.grounded,false);assert.ok(p.y>0);
    assert.equal(p.group,group+7);const height=p.y,age=p.jumpFlight.age;
    tick(p,controls);assert.ok(Math.abs(p.y-height+tail)<1e-6);assert.ok(p.jumpFlight?.age>age||p.grounded);
    for(let i=0;i<10&&!p.grounded;i++)tick(p,controls);
    assert.equal(p.grounded,true);assert.equal(p.jumpFlight,null);assert.equal(p.y,0);assert.equal(p.group,0);
  }
});

function ledgeBot(stem='hs',edge=15){
  const p=actionBot(stem);p.world={ground:x=>x<=edge?200:0,blocked:()=>false};p.reset();return p;
}

test('walking off a ledge enters late stationary jump without lift or horizontal air drift',()=>{
  for(const stem of ['hs','az','gr']){
    const p=ledgeBot(stem);tick(p,{right:true},2);
    const clip=p.motion.groups[4],counter=Math.trunc(clip.length/2)+1;
    assert.equal(p.group,4);assert.equal(p.jumpFlight.entry,'ledge');assert.equal(p.grounded,false);
    assert.equal(p.y,200,'Entry applies the previous current-height proposal');
    assert.equal(p.jumpFlight.age,counter/SETTINGS.updatesPerSecond);
    const x=p.x;tick(p,{right:true});
    const curve=i=>p.motion.frameMovementParameters[clip.first+i];
    assert.equal(p.y,200+curve(counter)-curve(counter-1));assert.equal(p.x,x);
    for(let i=0;i<40&&!p.grounded;i++)tick(p,{right:true});
    assert.equal(p.grounded,true);assert.equal(p.y,0);assert.equal(p.jumpFlight,null);
  }
});

test('running off a ledge chooses late group5 and its source moving-jump rate',()=>{
  for(const stem of ['hs','az','gr']){
    const p=ledgeBot(stem);tick(p,{right:true,run:true},2);
    assert.equal(p.group,5);assert.equal(p.jumpGroup,5);assert.equal(p.y,200);
    const x=p.x;tick(p,{right:true,run:true});
    assert.ok(Math.abs(p.x-x-p.motion.nativeParameters['42'])<1e-6);
    assert.notEqual(p.x-x,p.motion.nativeParameters['46'],'Run ledge entry is not run-jump6');
  }
});

test('braking and run attack enter group4, while all ground combo stages enter group5',()=>{
  for(const group of [3,14,7,8,9,10]){
    const p=ledgeBot('hs',0);p.facing=-Math.PI/2;p.actionDirection=[1,0];p.setGroup(group);
    p.queuedAttack={direction:[1,0]};tick(p,{});
    assert.equal(p.group,[3,14].includes(group)?4:5,`source group ${group}`);
    assert.equal(p.y,200);assert.equal(p.queuedAttack,null);assert.equal(p.pendingAttack,null);
  }
});

test('0x481d70 special sources select late jump 4 or 5 and unlisted actions stay put',()=>{
  const stationary=[0,1,3,14,28,31,58,61,62,64,73];
  const moving=[2,7,8,9,10,75];
  const omitted=[6,11,17,20,27,29,30,33,57,59,60,63,65,66,67,76];
  for(const stem of ['hs','az','gr']){
    const p=actionBot(stem);
    const counter4=Math.trunc(p.motion.groups[4].length/2)+1;
    const counter5=Math.trunc(p.motion.groups[5].length/2)+1;
    for(const source of stationary){
      p.reset();p.setGroup(source);p.y=200;p.queuedAttack={direction:[1,0]};p.pendingAttack={direction:[1,0]};
      assert.equal(p.beginLedgeFall(),true,`${stem} source ${source}`);
      assert.equal(p.group,4);assert.equal(p.jumpGroup,4);assert.equal(p.y,200);assert.equal(p.grounded,false);
      assert.equal(Math.round(p.jumpFlight.age*SETTINGS.updatesPerSecond),counter4);
      assert.deepEqual(p.actionDirection,[0,0]);assert.equal(p.queuedAttack,null);assert.equal(p.pendingAttack,null);
    }
    for(const source of moving){
      p.reset();p.setGroup(source);p.facing=-Math.PI/2;p.y=200;
      assert.equal(p.beginLedgeFall(),true,`${stem} source ${source}`);
      assert.equal(p.group,5);assert.equal(p.jumpGroup,5);
      assert.equal(Math.round(p.jumpFlight.age*SETTINGS.updatesPerSecond),counter5);
      assert.ok(Math.abs(p.actionDirection[0]-1)<1e-9);assert.ok(Math.abs(p.actionDirection[1])<1e-9);
    }
    for(const source of omitted){
      p.reset();p.setGroup(source);const group=p.group;
      assert.equal(p.beginLedgeFall(),false,`${stem} source ${source}`);
      assert.equal(p.group,group);assert.equal(p.jumpFlight,null);
    }
  }
});

test('held guard 28 and counter 31 lose support into stationary jump 4; 27 and 29 do not',()=>{
  for(const stem of ['hs','az','gr']){
    for(const group of [28,31]){
      const p=actionBot(stem);let floor=200;p.world={ground:()=>floor,blocked:()=>false};p.reset();
      p.setGroup(group);floor=0;tick(p,{guard:true});
      const counter=Math.trunc(p.motion.groups[4].length/2)+1;
      assert.equal(p.group,4,`${stem} source ${group}`);assert.equal(p.y,200);assert.equal(p.jumpFlight.entry,'ledge');
      assert.equal(Math.round(p.jumpFlight.age*SETTINGS.updatesPerSecond),counter);assert.deepEqual(p.actionDirection,[0,0]);
    }
    for(const group of [27,29]){
      const p=actionBot(stem);let floor=200;p.world={ground:()=>floor,blocked:()=>false};p.reset();
      p.setGroup(group);floor=0;tick(p,{guard:true});
      assert.equal(p.jumpFlight,null,`${stem} source ${group}`);assert.notEqual(p.group,4);assert.ok(p.y<200);
    }
    const released=actionBot(stem);let floor=200;released.world={ground:()=>floor,blocked:()=>false};released.reset();
    released.setGroup(28);floor=0;tick(released,{});
    assert.equal(released.jumpFlight,null);assert.notEqual(released.group,4);
  }
});

test('idle loss of support starts at the descending midpoint and cannot create a fresh jump',()=>{
  const p=actionBot('hs');let floor=200;p.world={ground:()=>floor,blocked:()=>false};p.reset();floor=0;tick(p,{});
  assert.equal(p.group,4);const age=p.jumpFlight.age;
  tick(p,{jump:true});assert.equal(p.group,4);assert.ok(p.y<200);assert.ok(p.jumpFlight.age>age);
});

test('an air punch after ledge entry keeps the late fall counter and landing clears it',()=>{
  const p=ledgeBot();tick(p,{right:true,run:true},2);const age=p.jumpFlight.age;
  tick(p,{attack:true});assert.equal(p.group,12);assert.equal(p.airAttackUsed,true);assert.ok(p.jumpFlight.age>age);
  for(let i=0;i<40&&!p.grounded;i++)tick(p,{});
  assert.equal(p.y,0);assert.equal(p.jumpFlight,null);assert.equal(p.group,0);assert.equal(p.airAttackUsed,false);
});

test('small floor steps keep the existing traversal adapter and missing floors enter native ledge fall',()=>{
  const p=ledgeBot();p.world={ground:x=>x<=15?200:194,blocked:()=>false};tick(p,{right:true},3);
  assert.equal(p.group,1);assert.equal(p.grounded,true);assert.equal(p.y,194);assert.equal(p.jumpFlight,null);
  // Continuous steep walkable triangle ramp (7+7 units over one step) stays smoothly grounded instead of flickering 4/5 <-> 0.
  const slopeBot=ledgeBot();
  slopeBot.world={triangles:[{}],ground:x=>x<=15?200:200-(x-15)*0.9,blocked:()=>false};
  for(let i=0;i<15;i++){
    tick(slopeBot,{right:true,run:true});
    assert.equal(slopeBot.grounded,true,`slope step ${i} must stay grounded`);
    assert.equal(slopeBot.group,2,`slope step ${i} must stay in run group 2 without ledge-fall flicker`);
  }
  const voidBot=ledgeBot();voidBot.world={ground:x=>x<=15?200:-Infinity,blocked:()=>false};tick(voidBot,{right:true},2);
  assert.equal(voidBot.jumpFlight?.entry,'ledge');assert.equal(voidBot.group,4);assert.equal(voidBot.grounded,false);
  tick(voidBot,{right:true},20);
  assert.ok(voidBot.y<200,'Void drop descends under native ledge-fall flight');
  assert.equal(voidBot.frameTime,nativeAirborneHoldFrame(voidBot.motion,4)/SETTINGS.updatesPerSecond,'Airborne fall holds mid-air fall frame until landing/void');
});

test('a recovered Training Camp rail drop exercises native ledge entry on real map geometry',()=>{
  const p=actionBot('hs');p.world=world;p.spawn=[-3070,200,-3530];p.reset();const height=p.y;
  assert.ok(height>80&&height<81);
  tick(p,{right:true},3);assert.equal(p.y,height);assert.equal(p.grounded,true,'Inflated authored support extends beyond the visual post');
  for(let i=0;i<30&&!p.jumpFlight;i++)tick(p,{up:true});
  assert.equal(p.jumpFlight?.entry,'ledge');assert.equal(p.group,4);assert.equal(p.y,height);
  tick(p,{});assert.ok(p.y<height);
});

const boxVolume=()=>({translation:[100,10,-50],bounds:[-1,1,-1,1,-1,1],planes:[[1,0,0,-1],[-1,0,0,-1],[0,0,1,-1],[0,0,-1,-1]]});

test('native volume containment includes translated Y and the full authored plane equation',()=>{
  const volume=boxVolume();volume.planes[0]=[1,.5,0,-1];
  assert.ok(volumeContact(volume,100,10,-50));assert.equal(volumeContact(volume,100,14,-50),null);
  assert.equal(containsVolume(volume,100,-50,0,14),false);
  for(const p of [[NaN,10,-50],[100,Infinity,-50],[100,10,NaN]])assert.equal(volumeContact(volume,...p),null);
  assert.equal(volumeContact(volume,100,10,-50,-1),null);
});

test('native radius tangency is inclusive, with float plane distance and no extra epsilon',()=>{
  const volume=boxVolume();assert.ok(volumeContact(volume,101.5,10,-50,.5));
  assert.equal(volumeContact(volume,101.500005,10,-50,.5),null,'The previous1e-5 plane allowance accepted this outside point');
  assert.ok(volumeContact(volume,101.5,10,-48.5,.5),'Native inflated planes also accept the expanded convex corner');
});

test('volume response uses the nearest two faces and later-index tie selection',()=>{
  const hit=volumeContact(boxVolume(),101.5,10,-48.5,.5);
  assert.deepEqual(hit.planes,[2,0]);assert.equal(hit.distance,.5);
  assert.ok(Math.abs(hit.normal[0]-Math.SQRT1_2)<1e-12);assert.ok(Math.abs(hit.normal[2]-Math.SQRT1_2)<1e-12);
  assert.equal(hit.normal[1],0);
});

test('native volume broad phase keeps its five-unit bounds padding',()=>{
  const volume=boxVolume();volume.planes=volume.planes.map(([a,b,c])=>[a,b,c,-1000]);
  assert.ok(volumeContact(volume,106,10,-50));assert.equal(volumeContact(volume,106.0001,10,-50),null);
});

test('authored map tops supply player support while VAL records retain their fallback',()=>{
  const rail=world.volumes.find(v=>v.kind===0&&v.id===10),prop=world.volumes.find(v=>v.kind===1);
  assert.equal(world.playerGround(-3073.6,-3533.2,200,53,100),rail.height);
  assert.notEqual(rail.height,world.ground(-3073.6,-3533.2));
  assert.equal(world.playerGround(-3030,-3533.2,200,53,100),rail.height,'Support uses actor radius beyond the visual post');
  const x=(prop.bounds[0]+prop.bounds[1])/2+prop.translation[0],z=(prop.bounds[4]+prop.bounds[5])/2+prop.translation[2];
  assert.equal(volumeContact(prop,x,20,z,53),null,'Raw VAL distances reject this point; do not invent a loading-time inversion');
  assert.equal(world.playerGround(x,z,20,53,20),world.ground(x,z,20));
  assert.equal(world.playerGround(-3396,-3346,8,53,0),world.ground(-3396,-3346,8));
});

test('descending player OBJ contacts keep the highest positive top and the first equal-height reference',()=>{
  const local=makeWorld(sector,geometry),volume=(height,kind=0)=>({...boxVolume(),translation:[0,0,0],kind,height});
  const first=volume(80);local.volumes.splice(0,local.volumes.length,volume(90,1),volume(85,2),volume(20),first,volume(80));
  assert.equal(local.playerMapLanding(0,0,100,0,0).volume,first);
  assert.equal(local.playerMapLanding(0,0,79,0,0).y,20,'A top above the old position is a side contact, not a landing');
  for(const [before,after]of [[0,100],[80,80],[100,81],[100,-1],[Infinity,0]])assert.equal(local.playerMapLanding(0,0,before,after,0),null);
  assert.equal(local.playerMapLanding(0,0,100,0,-1),null);
  local.volumes.splice(0,local.volumes.length,volume(0),volume(-20));assert.equal(local.playerMapLanding(0,0,100,0,0),null);
});

test('kind2 FLU contact classifies the first height band and type 1 lands before a lower OBJ top',()=>{
  const local=makeWorld(sector,geometry),volume=(height,kind=0)=>({...boxVolume(),translation:[0,0,0],kind,height});
  const flu=volume(80,2),higher=volume(120,2),obj=volume(20);
  local.volumes.splice(0,local.volumes.length,volume(90,1),flu,higher,obj);
  assert.equal(nativeVerticalContactMode(80,80),0);
  assert.equal(nativeVerticalContactMode(100,40),2);
  assert.equal(nativeVerticalContactMode(40,100),1);
  assert.equal(nativeVerticalContactMode(NaN,1),1);
  assert.equal(nativeVerticalContactMode(1,NaN),1);
  const landed=nativeFluContact(local.volumes,0,0,100,40,0);
  assert.equal(landed.type,1);assert.equal(landed.mode,2);assert.equal(landed.y,80);assert.equal(landed.volume,flu);
  assert.equal(nativeFluContact(local.volumes,0,0,80,40,0).type,1,'Current equal to the top is still type 1');
  assert.equal(nativeFluContact(local.volumes,0,0,70,40,0).type,3);
  assert.equal(nativeFluContact(local.volumes,0,0,40,50,0).type,3,'Ascending contact inside the band is type 3');
  assert.equal(nativeFluContact(local.volumes,0,0,40,40,0).type,2);
  assert.equal(nativeFluContact(local.volumes,0,0,0,0,0).type,3,'Mode 0 at proposed 0 is type 3');
  assert.equal(nativeFluContact([volume(0,2)],0,0,5,0,0).type,1);
  assert.equal(nativeFluContact(local.volumes,0,0,200,100,0).volume,higher,'A proposal above the first top continues');
  assert.equal(nativeFluContact(local.volumes,0,0,100,-1,0),null);
  assert.equal(nativeFluContact([obj,volume(90,1)],0,0,100,0,0),null);
  assert.equal(nativeFluContact(local.volumes,0,0,100,40,-1),null);
  const walled={...flu,planes:[...flu.planes,[0,1,0,-95]]};
  assert.equal(nativeFluContact([walled],0,0,100,40,0),null,'Containment uses the current point');
  assert.equal(nativeFluContact([walled],0,0,90,40,0).type,1);
  assert.equal(local.playerFluLanding(0,0,100,40,0).volume,flu);
  assert.equal(local.playerFluLanding(0,0,70,40,0),null);
  const held=local.playerFluLanding(0,0,40,40,0);
  assert.equal(held.type,2);assert.equal(held.y,undefined);assert.equal(held.keepMove,undefined);
  assert.equal(local.playerMapLanding(0,0,100,0,0).volume,obj);
  assert.equal(local.playerGround(0,0,200,0,100),20);
  assert.equal(local.monsterLanding(0,0,100,0,0),22.5);
  const p=actionBot('hs');p.world=local;p.spawn=[0,90,0];p.reset();
  const clip=p.motion.groups[5],dt=1/SETTINGS.updatesPerSecond;
  Object.assign(p,{y:90,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:(clip.length-1)*dt,baseY:0}});
  p.setGroup(5);tick(p,{right:true});
  assert.equal(p.x,0);assert.equal(p.z,0);assert.equal(p.y,80);assert.equal(p.grounded,true);assert.equal(p.jumpFlight,null);
});

test('kind2 FLU type 2 follows the query return: equal height keeps the move, a higher top holds the point',()=>{
  const local=makeWorld(sector,geometry),wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const top=wide(40),higher=wide(80),obj=wide(20,0);
  local.volumes.splice(0,local.volumes.length,wide(90,1),top,obj);
  assert.equal(nativeFluQuery(local.volumes,0,0,40,40,0),0,'Proposed equal to the top is outside query mode');
  assert.equal(nativeFluQuery([higher],0,0,40,40,0),1);
  assert.equal(nativeFluQuery([top,higher],0,0,40,40,0),1,'A later strict top still returns 1');
  assert.equal(nativeFluQuery([wide(90,1),obj],0,0,40,40,0),0);
  assert.equal(nativeFluQuery([higher],0,0,40,-1,0),0);
  assert.equal(local.playerFluLanding(0,0,40,40,0).keepMove,true);
  assert.equal(local.playerFluLanding(0,0,40,40,0).y,40);
  local.volumes.splice(1,0,higher);
  const held=local.playerFluLanding(0,0,40,40,0);
  assert.equal(held.type,2);assert.equal(held.keepMove,undefined);assert.equal(held.y,undefined);
  assert.equal(local.playerMapLanding(0,0,40,10,0).y,20);
  const flatJump=p=>{
    const clip=p.motion.groups[5];p.motion.frameMovementParameters[clip.first]=0;
    Object.assign(p,{y:40,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:0,baseY:40}});
    p.setGroup(5);
  };
  local.volumes.splice(0,local.volumes.length,wide(90,1),top,obj);
  const moving=actionBot('hs');moving.world=local;moving.spawn=[0,40,0];moving.reset();flatJump(moving);tick(moving,{right:true});
  assert.ok(moving.x>0);assert.equal(moving.z,0);assert.equal(moving.y,40);assert.equal(moving.grounded,false);assert.ok(moving.jumpFlight);
  local.volumes.splice(0,local.volumes.length,wide(90,1),higher,obj);
  const stopped=actionBot('hs');stopped.world=local;stopped.spawn=[0,40,0];stopped.reset();flatJump(stopped);tick(stopped,{right:true});
  assert.equal(stopped.x,0);assert.equal(stopped.z,0);assert.equal(stopped.y,40);assert.equal(stopped.grounded,false);assert.ok(stopped.jumpFlight);
});

test('kind2 FLU type 3 side-steps on the first free octant and does not take the OBJ top',()=>{
  const yawBits=bits=>{const view=new DataView(new ArrayBuffer(4));view.setUint32(0,bits,true);return view.getFloat32(0,true);};
  assert.equal(NATIVE_FACING_YAW[0],0);
  assert.equal(NATIVE_FACING_YAW[1],yawBits(0x3f490fdb));
  assert.equal(NATIVE_FACING_YAW[2],yawBits(0x3fc90fdb));
  assert.equal(NATIVE_FACING_YAW[4],yawBits(0x40490fdb));
  assert.equal(NATIVE_FACING_YAW[6],yawBits(0x4096cbe4));
  assert.equal(nativeFacingOctant(0),0);
  assert.equal(nativeFacingOctant(-Math.PI/2),6);
  assert.equal(nativeFacingOctant(Math.PI/2),2);
  assert.equal(nativeFacingOctant(Math.PI),4);
  assert.equal(nativeFacingOctant(-Math.PI),4);
  assert.equal(nativeFacingOctant(NaN),null);
  const forward=nativeYawOffset(0,10),back=nativeYawOffset(4,10),west=nativeYawOffset(2,10),east=nativeYawOffset(6,10);
  assert.deepEqual(forward,{x:0,z:-10});
  assert.ok(back.z>9&&Math.abs(back.x)<1e-4);
  assert.ok(west.x<-9&&Math.abs(west.z)<1e-4);
  assert.ok(east.x>9&&Math.abs(east.z)<1e-4);
  const box=(x,z,height=80,kind=2)=>({kind,height,translation:[0,0,0],bounds:[x-1,x+1,-1,1,z-1,z+1],planes:[[1,0,0,-(x+1)],[-1,0,0,x-1],[0,0,1,-(z+1)],[0,0,-1,z-1]]});
  const step=10,first=nativeYawOffset(1,step),second=nativeYawOffset(7,step);
  assert.ok(first.x<0&&first.z<0,'Octant 1 is the -X/-Z diagonal, not the forward axis');
  assert.ok(second.x>0&&second.z<0);
  const open=nativeFluSideStep([],0,40,0,0,step,0);
  assert.equal(open.blocked,false);assert.equal(open.octant,1);assert.equal(open.dx,first.x);assert.equal(open.dz,first.z);
  assert.equal(nativeReversedOctant(0),4);
  assert.equal(nativeReversedOctant(4),0);
  assert.equal(nativeReversedOctant(7),3);
  assert.equal(nativeReversedOctant(1),5);
  assert.equal(nativeReversedOctant(-1),null);
  const reversed=nativeFluSideStep([],0,40,0,0,step,0,nativeReversedOctant(0));
  assert.equal(reversed.octant,5);assert.deepEqual({x:reversed.dx,z:reversed.dz},nativeYawOffset(5,step));
  const other=nativeFluSideStep([box(first.x,first.z)],0,40,0,0,step,0);
  assert.equal(other.octant,7);assert.equal(other.dx,second.x);assert.equal(other.dz,second.z);
  const shut=nativeFluSideStep([box(first.x,first.z),box(second.x,second.z)],0,40,0,0,step,0);
  assert.deepEqual(shut,{dx:0,dz:0,octant:null,blocked:true});
  assert.equal(nativeFluSideStep([box(first.x,first.z,0)],0,40,0,0,step,0).octant,1,'A zero top fails the strict query');
  assert.equal(nativeFluSideStep([{...box(first.x,first.z),kind:0}],0,40,0,0,step,0).octant,1,'Kind 0 does not block the probe');
  assert.equal(nativeFluSideStep([],NaN,0,0,0,step,0),null);
  const wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const local=makeWorld(sector,geometry),obj=wide(35,0);
  local.volumes.splice(0,local.volumes.length,wide(90,1),wide(80),obj);
  const descend=p=>{
    const clip=p.motion.groups[5];
    p.motion.frameMovementParameters[clip.first]=-10;
    p.motion.nativeParameters['42']=16;
    p.walkPerTick=10;p.radius=1;p.facing=0;
    Object.assign(p,{x:0,y:40,z:0,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:0,baseY:40}});
    p.setGroup(5);
  };
  const held=actionBot('hs');held.world=local;held.spawn=[0,40,0];held.reset();descend(held);tick(held);
  assert.equal(local.playerMapLanding(16,0,40,30,0).y,35,'The post-move point would have taken the OBJ top');
  assert.equal(local.playerFluLanding(16,0,40,30,0),null);
  assert.equal(held.x,0);assert.equal(held.z,0);assert.equal(held.y,30);
  assert.equal(held.grounded,false);assert.ok(held.jumpFlight);assert.notEqual(held.y,80);assert.notEqual(held.y,35);
  const pocket={kind:2,height:80,translation:[0,0,0],bounds:[8,40,-1,1,-3,3],planes:[[1,0,0,-40],[-1,0,0,8],[0,0,1,-3],[0,0,-1,-3]]};
  local.volumes.splice(0,local.volumes.length,wide(90,1),pocket,obj);
  const slid=actionBot('hs');slid.world=local;slid.spawn=[0,40,0];slid.reset();descend(slid);tick(slid);
  const side=nativeFluSideStep(local.volumes,0,40,0,slid.facing,10,slid.radius);
  assert.equal(side.octant,1);
  assert.equal(slid.x,side.dx);assert.equal(slid.z,side.dz);assert.equal(slid.y,30);
  assert.ok(slid.x<0&&slid.z<0);assert.notEqual(slid.x,16);
  assert.equal(slid.grounded,false);assert.ok(slid.jumpFlight);
  const clip=held.motion.groups[5];
  held.motion.frameMovementParameters[clip.first]=-35;
  Object.assign(held,{x:0,y:40,z:0,grounded:false,jumpFlight:{group:5,age:0,baseY:40}});
  local.volumes.splice(0,local.volumes.length,wide(90,1),wide(80),obj);
  tick(held);
  assert.equal(held.y,0,'A proposal of exactly 5 is stored as 0 after the side step');
  assert.equal(held.x,0);assert.equal(held.z,0);assert.equal(held.grounded,false);assert.ok(held.jumpFlight);
  assert.deepEqual(nativeExternalControlPosition({x:1,y:2,z:3},{x:4,y:5,z:6}),{x:5,y:7,z:9});
  assert.deepEqual(nativeExternalControlPosition({x:1,y:2,z:3},{x:4,y:5,z:6},9),{x:5,y:14,z:9});
  assert.equal(nativeExternalControlPosition({x:1,y:2,z:3},null),null);
  const attached=actionBot('hs');attached.world=local;attached.spawn=[0,40,0];attached.reset();descend(attached);
  local.volumes.splice(0,local.volumes.length,wide(90,1),wide(80),obj);
  attached.externalControl={anchor:{x:2,y:3,z:-3},translation:{x:5,y:1,z:4}};
  tick(attached);
  const placed=nativeExternalControlPosition(attached.externalControl.anchor,attached.externalControl.translation);
  assert.equal(attached.x,placed.x);assert.equal(attached.z,placed.z);assert.equal(attached.y,0);
  assert.equal(placed.y,4);assert.equal(attached.grounded,false);assert.ok(attached.jumpFlight);
});

test('external control reads the attached-object frame matrix like 0x491410',()=>{
  // REA1615: [[obj+0x122] + slot*0x44 + 0x40] + [obj+0x104]*0x40, 16 dwords.
  const frames=n=>Float32Array.from({length:n*16},(_,i)=>i+0.5);
  const object={frame:2,records:[{matrices:frames(1)},{matrices:frames(3)}]};
  const matrix=nativeAttachedObjectMatrix(object,1);
  assert.equal(matrix.length,16);assert.equal(matrix[0],32.5);assert.equal(matrix[12],44.5);
  assert.deepEqual(nativeExternalControlTranslation({object,slot:1}),{x:44.5,y:45.5,z:46.5});
  assert.equal(nativeAttachedObjectMatrix(object,0),null,'Slot 0 has one frame only');
  assert.equal(nativeAttachedObjectMatrix(object,-1),null,'+0x5f4 = -1 is the detached value');
  assert.equal(nativeAttachedObjectMatrix(null,1),null,'Sector mode creates no +0x15c object');
  assert.deepEqual(nativeExternalControlTranslation({translation:{x:1,y:2,z:3}}),{x:1,y:2,z:3});
  const wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  const local=makeWorld(sector,geometry);
  local.volumes.splice(0,local.volumes.length,wide(90,1),wide(80),wide(35,0));
  const attached=actionBot('hs');attached.world=local;attached.spawn=[0,40,0];attached.reset();
  const clip=attached.motion.groups[5];
  attached.motion.frameMovementParameters[clip.first]=-10;attached.motion.nativeParameters['42']=16;
  attached.walkPerTick=10;attached.radius=1;attached.facing=0;
  Object.assign(attached,{x:0,y:40,z:0,grounded:false,jumpGroup:5,actionDirection:[1,0],jumpFlight:{group:5,age:0,baseY:40}});
  attached.setGroup(5);
  attached.externalControl={anchor:{x:2,y:3,z:-3},object,slot:1};
  tick(attached);
  const placed=nativeExternalControlPosition({x:2,y:3,z:-3},{x:44.5,y:45.5,z:46.5});
  assert.equal(attached.x,placed.x);assert.equal(attached.z,placed.z);
  assert.equal(attached.y,placed.y,'Y 48.5 is above 5 and is stored');
  assert.ok(attached.jumpFlight);
  attached.externalControl={anchor:{x:2,y:3,z:-3},object:null,slot:1};
  Object.assign(attached,{x:0,y:40,z:0,jumpFlight:{group:5,age:0,baseY:40}});attached.setGroup(5);
  assert.throws(()=>tick(attached),/external-control/,'No +0x15c object means no native position');
});

test('player OBJ landing containment uses current Y and the recovered rail footprint',()=>{
  const local=makeWorld(sector,geometry),volume={...boxVolume(),translation:[0,0,0],kind:0,height:80};
  volume.planes.push([0,1,0,-95]);local.volumes.splice(0,local.volumes.length,volume);
  assert.equal(local.playerMapLanding(0,0,100,0,0),null,'Proposed Y is inside the planes but the current point is outside');
  assert.equal(local.playerMapLanding(0,0,100,0,5).y,80,'Plane-radius tangency is included');
  assert.equal(world.playerMapLanding(-3073.6,-3533.2,100,0,53).y,world.volumes.find(v=>v.kind===0&&v.id===10).height);
});

test('enemy landing crosses the authored rail top downwards and applies the native 2.5 offset',()=>{
  const height=world.volumes.find(v=>v.kind===0&&v.id===10).height;
  assert.equal(world.monsterLanding(-3073.6,-3533.2,100,0,53),height+2.5);
  assert.equal(world.monsterLanding(-3073.6,-3533.2,0,100,53),null,'Ascending crossings do not land');
  assert.equal(world.monsterLanding(-3073.6,-3533.2,height-.01,0,53),null,'Must cross the top from above');
  assert.equal(world.monsterLanding(-3073.6,-3533.2,100,height+.01,53),null,'Must reach the top');
  assert.equal(world.monsterLanding(-3396,-3346,100,0,53),null);
  assert.equal(world.monsterLanding(-3073.6,-3533.2,100,-Infinity,53),null);
});

test('enemy landing preserves first matching OBJ order and tests planes at the proposed Y',()=>{
  const local=makeWorld(sector,geometry),volume=height=>({...boxVolume(),translation:[0,0,0],kind:0,height});
  local.volumes.splice(0,local.volumes.length,{...volume(90),kind:1},volume(20),volume(80));
  assert.equal(local.monsterLanding(0,0,100,0,0),22.5,'Native585 takes the first crossing, not the highest top');
  local.volumes[1].planes.push([0,1,0,1]);
  assert.equal(local.monsterLanding(0,0,100,0,0),82.5,'Plane Y includes the proposed position');
  assert.equal(local.monsterLanding(0,0,100,-2,0),22.5);
  assert.equal(local.monsterLanding(0,0,100,0,-1),null);
});

test('NPC side correction takes one unit along the nearest face pair within the block',()=>{
  const local=makeWorld(sector,geometry);
  const volume={...boxVolume(),translation:[0,0,0],kind:0,height:10};
  local.volumes.splice(0,local.volumes.length,volume);
  const bounds={xMin:-5,xMax:5,zMin:-5,zMax:5};
  const unit=Math.SQRT1_2;
  assert.deepEqual(local.monsterSideCorrection(1,0,1,0,bounds),[Math.fround(1+unit),0,Math.fround(1+unit)]);
  assert.deepEqual(local.monsterSideCorrection(1,0,1,0,{...bounds,xMax:1}),[1,0,1]);
  assert.deepEqual(local.monsterSideCorrection(1,10,1,0,bounds),[1,10,1]);
});

test('a player below an authored top is not lifted through it, and a jump lands at its native height',()=>{
  const p=actionBot('hs');p.world=world;p.spawn=[-3073.6,0,-3533.2];p.reset();
  assert.ok(p.y<0);assert.equal(p.floorAt(p.x,p.z,p.y),p.y);
  tick(p,{jump:true});let peak=p.y;
  for(let i=0;i<40&&!p.grounded;i++){tick(p,{});peak=Math.max(peak,p.y);}
  assert.ok(peak>180);assert.equal(p.grounded,true);assert.equal(p.y,world.volumes.find(v=>v.kind===0&&v.id===10).height);
  assert.equal(p.floorAt(p.x,p.z,p.y+8),p.y,'Player shadow/support query agrees with the authored top');
});

test('simultaneous Body and FLU contacts resolve both FLU type 2 query outcomes during jump flight',async()=>{
  const {SectorCombat,decodeCombatMotion}=await import('../src/sector-combat.js');
  const hero=decodeCombatMotion(data('sector-hs.json'));
  const models=new Map(['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04','..\\iobjs\\iobj_tong']
    .map(name=>[name,decodeCombatMotion(data('sector-'+(name.startsWith('..')?'iobj_tong':name)+'.json'))]));
  const local=makeWorld(sector,geometry);
  const wide=(height,kind=2)=>({kind,height,translation:[0,0,0],bounds:[-500,500,-1,1,-500,500],planes:[[1,0,0,-500],[-1,0,0,-500],[0,0,1,-500],[0,0,-1,-500]]});
  local.volumes.splice(0,local.volumes.length,wide(90,1),wide(40,2),wide(20,0));
  const sim=new SectorSimulation(local,{spawn:[0,40,0],speed:1000,motion:hero.motion});
  const combat=new SectorCombat(sector,local,sim,{name:'Pilot',level:1,hp:500,attackMin:10,attackMax:10,guardReduction:0,defense:0,speed:1000,activeSkill:0},hero,models,{progression:false});
  local.setSectorBounds({xMin:-500,xMax:500,zMin:-500,zMax:500});
  const enemyModel={meshes:hero.meshes,motion:{...hero.motion,radius:40}};
  combat.enemies=[{id:1,active:true,state:'idle',hp:100,x:25,y:40,z:0,facing:0,scale:1,model:enemyModel,definition:{combat:{bodyCollision:true},fields:[]}}];
  const clip=sim.motion.groups[5];
  sim.motion.frameMovementParameters[clip.first]=0;
  const startJump=()=>{
    Object.assign(sim,{x:0,y:40,z:0,grounded:false,jumpGroup:5,facing:0,actionDirection:[1,0],jumpFlight:{group:5,age:0,baseY:40}});
    sim.setGroup(5);
  };
  startJump();
  // The first FLU top equals the proposal, so 0x48f5e0 returns 0.
  combat.stepPlayer({right:true},1/30);
  assert.ok(sim.x>0,'Body+FLU type 2 EAX=0 keeps forward jump displacement');
  assert.equal(sim.y,40,'Assigns kind2 height 40 ahead of body response');
  const proposedX=sim.x;

  // Commit still selects the first top. The query continues to the higher one.
  local.volumes.push(wide(80));
  startJump();
  assert.equal(combat.playerBodyQuery(proposedX,40,0,40)?.type,4);
  assert.equal(nativeFluContact(local.volumes,proposedX,0,40,40,sim.radius).y,40);
  assert.equal(nativeFluQuery(local.volumes,proposedX,0,40,40,sim.radius),1);
  combat.stepPlayer({right:true},1/30);
  assert.deepEqual([sim.x,sim.y,sim.z],[0,40,0]);
  assert.equal(sim.grounded,false);
  assert.ok(sim.jumpFlight);
});

test('a descending Sector proposal can report NPC body, FLU and OBJ contacts at once',async()=>{
  const {nativePlayerBodyContactType}=await import('../src/sector-combat.js');
  const local=makeWorld(sector,geometry);
  const flu={...boxVolume(),translation:[0,0,0],kind:2,height:120};
  const obj={...boxVolume(),translation:[0,0,0],kind:0,height:60};
  local.volumes.splice(0,local.volumes.length,flu,obj);

  const currentY=100,proposedY=40;
  assert.equal(nativePlayerBodyContactType(currentY,proposedY,40),3);
  assert.equal(nativeFluContact(local.volumes,0,0,currentY,proposedY,0)?.type,3);
  assert.equal(local.playerMapLanding(0,0,currentY,proposedY,0)?.volume,obj);
});

test('HeatCORE-I and HeatCORE-I-Elite seam trim plates support walking across bridges without clipping while preserving real jump gaps',()=>{
  const hero=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-hs.json',import.meta.url),'utf8'));
  for(const file of ['sector-8.json','sector-6.json']){
    const map=data(file);
    const mapGeometry=[];
    for(const entry of map.geometry??[])mapGeometry[entry.resource]=data(entry.file);
    const valGeometry=[];
    for(const entry of map.valGeometry??[])valGeometry[entry.resource]=data(entry.file);
    const heatWorld=makeWorld(map,mapGeometry,valGeometry);
    for(const [label,spawn,input,steps] of [
      ['Room0->Room1',[5856,0,-6880],{left:true},120],
      ['Bridge1->Room2',[4500,0,-5100],{up:true},50],
      ['Room2->Bridge2',[4200,0,-4200],{left:true},140],
      ['Room3->Bridge3',[1800,0,-4200],{left:true},140],
      ['Bridge3->Room4',[-200,0,-4200],{left:true},60],
    ]){
      const sim=new SectorSimulation(heatWorld,{spawn,speed:1000,motion:hero.motion});
      for(let i=0;i<steps;i++)sim.step(input,1/30);
      assert.equal(sim.grounded,true,`${file} ${label} stayed grounded`);
      assert.ok(sim.y>=-20&&sim.y<=SETTINGS.stepHeight,`${file} ${label} stayed on arena deck (y=${sim.y})`);
    }
    if(file==='sector-8.json')assert.equal(heatWorld.ground(4500,-6220),-Infinity,`${file} keeps real Room1->Bridge1 jump gap`);
    else assert.ok(Number.isFinite(heatWorld.ground(4500,-6220)),`${file} keeps continuous Room1->Bridge1 deck`);
    assert.equal(heatWorld.ground(2300,-4200),-Infinity,`${file} keeps real Bridge2->Room3 jump gap`);
  }
});

test('landing on a kind2 FLU platform stays grounded while moving instead of flickering 0 <-> 4/5',()=>{
  const hero=data('sector-hs.json');
  const flu={kind:2,height:334.74,translation:[0,0,0],bounds:[-400,400,0,334.74,-400,400],
    planes:[[1,0,0,-400],[-1,0,0,-400],[0,1,0,-334.74],[0,-1,0,0],[0,0,1,-400],[0,0,-1,-400]]};
  const fluWorld={
    ground:()=>0,
    playerGround:()=>0,
    blocked:()=>false,
    volumes:[flu],
    playerFluLanding:(x,z,prevY,propY,r)=>{
      if(Math.abs(x)>400+r||Math.abs(z)>400+r)return null;
      if(prevY>=flu.height&&propY<=flu.height)return {type:1,y:flu.height,volume:flu};
      return null;
    },
    playerMapLanding:()=>null,
  };
  const sim=new SectorSimulation(fluWorld,{spawn:[0,480,0],speed:1000,radius:53,motion:hero.motion});
  Object.assign(sim,{y:480,grounded:false,jumpGroup:6,actionDirection:[1,0],jumpFlight:{group:6,age:0.8,baseY:334.74}});
  sim.setGroup(6);
  const dt=1/SETTINGS.updatesPerSecond;
  while(!sim.grounded)sim.step({right:true,run:true},dt);
  assert.equal(sim.y,flu.height);
  assert.equal(sim.group,0);
  sim.ledgeFalls.length=0;
  for(let i=0;i<15;i++){
    sim.step({right:true,run:true},dt);
    assert.equal(sim.grounded,true,`tick ${i} remains supported on kind2 FLU top`);
    assert.equal(sim.y,flu.height);
    assert.ok(![4,5,6].includes(sim.group),`tick ${i} stays out of jump fall group`);
  }
  assert.equal(sim.ledgeFalls.length,0);
});

test('0x2f54 death check updates phase and deathReadyAt before frame emit so authoritative match-state-patch opens the 5s revive window',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:20000});
  const sessions=new ClientSessions();
  const token='death-patch-token';
  const game=new GameConnection();
  Object.assign(game,{
    connected:true,
    ready:true,
    clientNumber:7,
    character:{name:'SoloBot'},
    room:{number:601,ownSlot:0,players:[{slot:0,name:'SoloBot'},{slot:1,name:'WingBot'}]},
    sector:{run:11,rule:2,map:0,phase:'playing',playStartedAt:10000},
  });
  sessions.sessions.set(token,{token,username:'solo',game,channels:[],touched:Date.now()});
  const relay=new RoomMatchRelay(sessions);
  relay.matchAuthority={isPeerInAuthoritativeMatch:()=>true,onGameFrame:()=>{}};
  const parser=new WsFrameParser(),frames=[];
  let handshakeDone=false;
  const socket=Object.assign(new EventEmitter(),{
    destroyed:false,
    writable:true,
    setNoDelay(){},
    end(){this.destroyed=true;},
    destroy(){this.destroyed=true;},
    write(buf){
      const raw=Buffer.isBuffer(buf)?buf:Buffer.from(buf);
      if(!handshakeDone){
        const sep=raw.indexOf('\r\n\r\n');
        if(sep>=0){
          handshakeDone=true;
          const rest=raw.subarray(sep+4);
          if(rest.length)for(const f of parser.push(rest))if(f.opcode===0x1)frames.push(JSON.parse(f.payload.toString('utf8')));
        }
        return;
      }
      for(const f of parser.push(raw))if(f.opcode===0x1)frames.push(JSON.parse(f.payload.toString('utf8')));
    },
  });
  try{
    relay.acceptUpgrade({
      url:'/api/client/match-ws',
      headers:{
        host:'localhost',
        'sec-websocket-key':'dGhlIHNhbXBsZSBub25jZQ==',
        authorization:`Bearer ${token}`,
      },
    },socket);
    frames.length=0;

    // Simulate real TCP arrival order: send(0x2b6f) -> teammate 0x2f54 first, then own 0x2f54.
    const sent=[];
    game.send=(command,payload)=>{
      sent.push(command);
      if(command===0x2b6f){
        const peerFrame={commandId:0x2f54,payload:Buffer.from([1,0,1,0])};
        game.consume(peerFrame);
        game.emit('frame',peerFrame);
        const ownFrame={commandId:0x2f54,payload:Buffer.from([1,0,0,0])};
        game.consume(ownFrame);
        game.emit('frame',ownFrame);
      }
    };

    await game.beginSectorDeath(11);
    assert.deepEqual(sent,[0x2b6f]);
    const ownPatch=frames.filter(f=>f.type==='match-state-patch'&&f.commandId===0x2f54).at(-1);
    assert.ok(ownPatch,'ws-relay must push 0x2f54 match-state-patch during authoritative match');
    assert.equal(ownPatch.sector.phase,'dying','0x2f54 patch must carry phase=dying so browser hides body and shows 5s revive HUD');
    assert.equal(ownPatch.sector.deathReadyAt,26000,'0x2f54 patch must carry the 6000ms deathReadyAt deadline');
    assert.equal(game.sector.deathReadyAt,26000,'beginSectorDeath preserves the deathReadyAt pushed on the wire');

    // Teammate stays alive -> enterSectorSpectating transitions phase to spectating and pushes patch.
    game.sector.deadSlots=[0];
    frames.length=0;
    assert.equal(game.enterSectorSpectating(),true);
    assert.equal(game.sector.phase,'spectating');
    const specPatch=frames.find(f=>f.type==='match-state-patch'&&f.commandId===0x2f54);
    assert.ok(specPatch);
    assert.equal(specPatch.sector.phase,'spectating');
  }finally{
    relay.close();
    sessions.close();
  }
});
