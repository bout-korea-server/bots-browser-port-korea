import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {sectorPickup,decodeSectorPickup,decodeSectorMonsterDie} from '../server/native-wire.mjs';
import {ClientSessions,GameConnection} from '../server/client-session.mjs';
import {SECTOR_ITEM_GRANT,decodeSectorItemGrant,sectorItemAwardRect,sectorItemAwardText} from '../src/sector-item-award.js';
import {SectorDropField,sectorDropKey,SECTOR_DROP_PICKUP_MARGIN,SECTOR_DROP_BOX_TYPE,advanceSectorDrop,sectorDropMotionFrame,sectorDropYaw,sectorDropEffectEntry,playSectorDropPickupEffects} from '../src/sector-drops.js';
import {SectorEffectTimeline} from '../src/sector-effect-timeline.js';
import {makeWorld,nativeMonsterCellIndex,SETTINGS} from '../src/sector-simulation.js';

test('3c2b pickup and 2f23 acknowledgement use the supplied Room.useItem layout',()=>{
  assert.deepEqual([...sectorPickup(1,7,0x56)],[1,0,7,0x56]);
  assert.throws(()=>sectorPickup(1,0,0x56),/pickup/,'kind 0 is not an item entry in 5e73a0');
  assert.throws(()=>sectorPickup(1,256,0));
  assert.deepEqual(decodeSectorPickup(Buffer.from([0,0,7,0x56])),{slot:0,kind:7,type:0x56});
  assert.throws(()=>decodeSectorPickup(Buffer.from([0,0,7])));
});

test('the staged box entry (count 1, handle kind, 0x56 visual) decodes as one 463a30 record',()=>{
  // Room.monsterKilled: [01 00][num u16][00 00][01 00][handle][56]
  const died=decodeSectorMonsterDie(Buffer.from([1,0,12,0,0,0,1,0,3,0x56]));
  assert.deepEqual(died,{ok:true,slot:12,seed:0,drops:[{kind:3,type:0x56,frame:0,raisesFlag:false}]});
});

test('one native kill reply spawns independent red and brown boxes with their authored idle sparkle',()=>{
  const native=decodeSectorMonsterDie(Buffer.from([1,0,12,0,2,0,2,0,3,0x12,4,0x15]));
  assert.deepEqual(native.drops.map(({type,frame})=>[type,frame]),[[18,2],[21,5]]);
  const models=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-items.json',import.meta.url))).types;
  const effects=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-effects.json',import.meta.url)));
  const field=new SectorDropField(),position={x:6,y:0,z:7};
  const [red,brown]=field.announce(native.drops,()=>position);
  const timeline=new SectorEffectTimeline(effects);
  for(const box of [red,brown])Object.assign(box,{model:models[box.type],group:1});
  timeline.step(1/SETTINGS.updatesPerSecond,[red,brown].map(sectorDropEffectEntry));
  assert.deepEqual(timeline.instances.map(i=>[i.key,i.event.effectId]),[['drop-3:18',25],['drop-4:21',25]]);
  assert.match(timeline.instances[0].effect.provenance.source,/photonc\.eff/i);
  field.resolve(red.key,true);timeline.removeOwner('drop-'+red.key);
  assert.deepEqual(timeline.instances.map(i=>i.key),['drop-4:21']);
  const [reused]=field.announce([{...native.drops[0],spawnId:200}],()=>position);
  assert.equal(reused.key,red.key);
  field.announce([{...native.drops[0],picked:true}],()=>position);
  assert.equal(field.items.get(red.key),reused);
});

function connection(){
  const g=new GameConnection();
  g.connected=true;g.clientNumber=1;g.username='alpha';g.character={name:'AlphaBot',gigas:1000};
  g.room={ownSlot:0,number:601};
  return g;
}

test('a committed item grant reaches the collector and same-run party members',async t=>{
  const sessions=new ClientSessions();
  t.after(()=>sessions.close());
  t.mock.method(GameConnection.prototype,'openCharacter',async function(username){
    const slot=['alpha','bravo','charlie'].indexOf(username);
    this.connected=true;
    this.room={ownSlot:slot,number:601,players:[{slot:0,name:'AlphaBot'},{slot:1,name:'BravoBot'},{slot:2,name:'CharlieBot'}]};
    this.sector={run:slot===2?5:4,phase:'playing'};
  });
  for(const token of ['alpha','bravo','charlie']){
    sessions.current={token,username:token,channels:[{slot:0}]};
    await sessions.channel(token,0);
  }
  const [collector,member,outsider]=['alpha','bravo','charlie'].map(token=>sessions.require(token).game);
  let updates=0;
  member.on('frame',frame=>{if(frame.commandId===SECTOR_ITEM_GRANT)updates++;});
  const receive=payload=>collector.consume({commandId:SECTOR_ITEM_GRANT,wireCommand:'2C2F',payload});
  receive(Buffer.from([0,0x44]));
  assert.match(collector.sector.chat[0].text,/inventory is full/);
  assert.equal(member.sector.chat,undefined);
  assert.equal(collector.sector.itemAwards,undefined);

  const itemId=1120101;
  const grant=Buffer.alloc(12);
  grant[0]=1;
  grant.writeUInt32LE(itemId,2);
  receive(grant.subarray(0,11));
  assert.equal(collector.sector.itemAwards,undefined);
  receive(grant);
  assert.deepEqual(decodeSectorItemGrant(grant),{itemId});
  assert.equal(collector.sector.itemAwards[0].itemId,itemId);
  assert.deepEqual(member.sector.itemAwards,collector.sector.itemAwards);
  assert.match(member.sector.chat[0].text,/^\[AlphaBot\] has obtained <Part Type: BODY:.+>\.$/);
  assert.equal(member.sector.chat[0].color,'item-award');
  assert.equal(outsider.sector.itemAwards,undefined);
  assert.equal(updates,1);
});

test('reward icon follows native blink timing, projected rectangle, and expiry',()=>{
  const point={x:100,y:80},expires=7499;
  assert.equal(sectorItemAwardText('Pilot',{id:4030101,name:'RevivalPack'}),'[Pilot] has obtained <RevivalPack>.');
  assert.deepEqual(sectorItemAwardRect(point,expires,0),[68,48,131,111]);
  assert.equal(sectorItemAwardRect(point,expires,500),null);
  assert.deepEqual(sectorItemAwardRect(point,expires,1000),[68,48,131,111]);
  assert.equal(sectorItemAwardRect(point,expires,7499),null);
  assert.equal(sectorItemAwardRect(null,expires,0),null);
});

test('session keeps announced boxes and picks each once through 3c2b',async()=>{
  const g=connection(),sent=[];
  g.sector={run:4,phase:'playing',number:601};
  g.request=async(command,payload,expected)=>{
    sent.push([command,expected,[...payload]]);
    if(command===0x2b3a)return {payload:Buffer.from([1,0,payload[0],0,0,0,1,0,9,0x56])};
    return {payload:Buffer.from([0,0,payload[2],payload[3]])};
  };
  await g.reportSectorKill(4,2,1,0);
  assert.deepEqual(g.sector.drops.map(d=>[d.kind,d.type,d.npc,d.picked]),[[9,0x56,2,false]]);
  await assert.rejects(g.pickupSectorDrop(4,8,0x56),/not announced/);
  await g.pickupSectorDrop(4,9,0x56);
  assert.deepEqual(sent.at(-1),[0x2b3c,[0x2f23,0x272d],[1,0,9,0x56]]);
  assert.equal(g.sector.drops[0].picked,true);
  assert.equal(g.sector.pickups,1);
  await assert.rejects(g.pickupSectorDrop(4,9,0x56),/not announced/,'a picked box is gone');
  await assert.rejects(g.pickupSectorDrop(5,9,0x56),/no longer active/);
});

test('clear-banner pickups serialize, and a foreign acknowledgement does not consume the box',async()=>{
  const g=connection();let calls=0;
  g.sector={run:1,phase:'playing',drops:[{kind:2,type:0x56,npc:1,picked:false}]};
  g.request=async()=>{calls++;return {payload:Buffer.from([3,0,2,0x56])};};
  await g.pickupSectorDrop(1,2,0x56);
  assert.equal(g.sector.drops[0].picked,false);
  g.sector.outcome='clear';
  await g.pickupSectorDrop(1,2,0x56);
  assert.equal(calls,1);
  g.sector.phase='ended';
  g.sector.drops.push({kind:3,type:5,npc:1,picked:false});
  let outstanding=0;
  g.request=async(_cmd,payload)=>{
    assert.equal(outstanding++,0);
    await Promise.resolve();
    outstanding--;
    if(payload[2]===2)g.character.botStract=35;
    return {payload:Buffer.from([0,0,payload[2],payload[3]])};
  };
  await Promise.all([g.pickupSectorDrop(1,2,0x56),g.pickupSectorDrop(1,3,5)]);
  assert.ok(g.sector.drops.every(drop=>drop.picked));
  assert.equal(g.sector.drops[0].botStractAward,35);
  assert.equal(g.sector.drops[1].botStractAward,undefined);
});

test('pickup submits the bomb OBJ effect rows at the drop position',()=>{
  const model=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-items.json',import.meta.url))).types[7];
  const assets=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-effects.json',import.meta.url)));
  const timeline=new SectorEffectTimeline(assets);
  playSectorDropPickupEffects(timeline,{key:'7:7',spawnId:1,x:42,y:10,z:15,frame:0},model,0);
  assert.ok(timeline.instances.length>0);
  assert.deepEqual(timeline.instances.map(instance=>instance.event.effectId),
    model.events.filter(event=>event.group===2&&event.frame===0&&assets.effects[event.effectId]).map(event=>event.effectId));
  assert.deepEqual(timeline.instances[0].captured,{x:42,y:10,z:15,facing:0,scale:1});
});

test('a peer pickup cannot resolve an unrelated pickup or count an acknowledgement twice',async()=>{
  const g=connection(),sent=[];
  const drops=[{kind:2,type:5,picked:false},{kind:3,type:5,picked:false},{kind:4,type:5,picked:false}];
  g.sector={run:1,phase:'playing',drops};
  const receive=(slot,kind)=>{
    const frame={commandId:0x2f23,payload:Buffer.from([slot,0,kind,5])};
    g.consume(frame);
    g.emit('frame',frame);
  };
  g.send=(_command,payload)=>sent.push(payload[2]);
  const local=g.pickupSectorDrop(1,2,5);
  const queued=g.pickupSectorDrop(1,4,5);
  await new Promise(resolve=>setImmediate(resolve));
  receive(1,3);
  receive(1,4);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[2]);
  assert.equal(drops[0].picked,false);
  receive(0,2);
  receive(0,2);
  await Promise.all([local,queued]);
  assert.deepEqual(sent,[2]);
  assert.deepEqual(drops.map(drop=>drop.pickedBy),[0,1,1]);
  assert.equal(g.sector.pickups,3);
});

test('Time Over settles accepted pickups, drops the late acknowledgement and shares the result request',async()=>{
  const g=connection(),sent=[];
  const drops=[{kind:2,type:5,picked:false},{kind:3,type:6,picked:false},{kind:4,type:5,picked:false}];
  g.sector={run:1,phase:'playing',drops};
  g.room.players=[{slot:0,name:'AlphaBot'}];
  g.send=(command,payload)=>sent.push([command,payload[2]]);
  const receive=(commandId,bytes)=>{
    const frame={commandId,payload:Buffer.from(bytes)};
    g.consume(frame);
    g.emit('frame',frame);
  };
  const accepted=g.pickupSectorDrop(1,2,5);
  await new Promise(resolve=>setImmediate(resolve));
  receive(0x2f23,[0,0,2,5]);
  await accepted;
  const inFlight=g.pickupSectorDrop(1,3,6);
  const queued=g.pickupSectorDrop(1,4,5);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent,[[0x2b3c,2],[0x2b3c,3]]);
  receive(0x2f54,[1,0,0,0]);
  receive(0x272d,[]);
  const first=g.requestSectorResult(1),second=g.requestSectorResult(1);
  await Promise.all([inFlight,queued]);
  receive(0x2f23,[0,0,3,6]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(sent.map(([command])=>command),[0x2b3c,0x2b3c,0x2b38]);
  const result=Buffer.alloc(0xfa);
  result[0]=1;
  result.writeUInt32LE(1050,4);
  receive(0x2f1f,result);
  await Promise.all([first,second]);
  assert.deepEqual(drops.map(drop=>drop.picked),[true,false,false]);
  assert.equal(g.sector.pickups,1);
  assert.equal(g.sector.recoveryEpoch,undefined);
  assert.equal(g.sector.aliveAtTimeout,false);
  assert.equal(g.sector.result.gigas,50);
});

test('drop field places boxes at the NPC position and requests contact once',()=>{
  const field=new SectorDropField({radius:30});
  const at={2:{x:100,y:0,z:50}};
  const added=field.announce([{kind:9,type:0x12,frame:5,npc:2,picked:false},{kind:4,type:0x12,frame:0,npc:77,picked:false}],npc=>at[npc]??null);
  assert.deepEqual(added.map(i=>[i.key,i.x,i.z,i.frame]),[[sectorDropKey(9,0x12),100,50,5]]);
  assert.equal(field.announce([{kind:9,type:0x12,frame:5,npc:2}],npc=>at[npc]).length,0,'announced once');
  assert.deepEqual(field.touching(at[2]),[],'the launch phase is not yet collectible');
  added[0].group=1;
  assert.deepEqual(field.touching({x:100+30+SECTOR_DROP_PICKUP_MARGIN+1,y:0,z:50}),[]);
  const hit=field.touching({x:100+30+SECTOR_DROP_PICKUP_MARGIN,y:0,z:50});
  assert.equal(hit.length,1);
  assert.deepEqual(field.touching({x:100,y:0,z:50}),[],'in flight');
  field.resolve(hit[0].key,false);
  assert.equal(field.touching({x:100,y:0,z:50}).length,1,'a rejected request may retry');
  field.resolve(hit[0].key,true);
  assert.equal(field.list.length,0);
  field.announce([{kind:9,type:0x12,npc:2,picked:true}],()=>at[2]);
  assert.equal(field.list.length,0);
});

test('native 4673a0/490660 contact: horizontal circle of BON radius + 10.0f, no height term',()=>{
  assert.equal(SECTOR_DROP_PICKUP_MARGIN,10,'[0x9cc6b0] = 0x41200000');
  const field=new SectorDropField({radius:96});
  const [item]=field.announce([{kind:1,type:6,frame:0,npc:1}],()=>({x:0,y:0,z:0}));
  item.group=1;
  // 3-4-5 triangle scaled to the exact boundary 106.
  assert.deepEqual(field.touching({x:63.61,y:0,z:84.81}),[],'just outside');
  assert.equal(field.touching({x:63.6,y:500,z:84.8}).length,1,'boundary hit regardless of height');
});

test('462b00 ground-item table: 27 shipped OBJ rows, including every +0xffc10 flag type',()=>{
  const items=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-items.json',import.meta.url),'utf8'));
  const types=Object.keys(items.types).map(Number).sort((a,b)=>a-b);
  assert.equal(types.length,27);
  for(const flag of [0x12,0x13,0x14,0x15,0x16,0x17,0x23,0x24])assert.ok(types.includes(flag),'flag type '+flag);
  assert.equal(items.types[6].model,'pdi_25');
  assert.equal(items.types[1].model,'col_oil1');
  assert.ok(!types.includes(0x56),'the supplied server box visual is outside the native table');
  for(const data of Object.values(items.types))for(const mesh of data.meshes)assert.match(mesh.texture??'',/^data\/models\/.+\.o[a-z][02]$/);
});

test('staged drop box type 0x12 draws the native pdi_30 cube',()=>{
  const items=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-items.json',import.meta.url),'utf8'));
  assert.equal(SECTOR_DROP_BOX_TYPE,0x12);
  const box=items.types[SECTOR_DROP_BOX_TYPE];
  assert.equal(box.model,'pdi_30');
  assert.equal(box.meshes.length,1);
  assert.equal(box.meshes[0].positions.length/3,24,'six quads');
  const room=fs.readFileSync(new URL('../../runtime/room_compat.py',import.meta.url),'utf8');
  assert.match(room,/NATIVE_SECTOR_BOX_TYPE=0x12;/);
});

test('an announced reward box rises on the pdi_30 curve, lands and loops its idle OBJ track',()=>{
  const models=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-items.json',import.meta.url),'utf8'));
  const model=models.types[SECTOR_DROP_BOX_TYPE],field=new SectorDropField();
  const [box]=field.announce([{npc:1,kind:1,type:SECTOR_DROP_BOX_TYPE,frame:14}],()=>({x:0,y:0,z:0}));
  const scene={width:10,height:10,tileSize:100};
  advanceSectorDrop(box,model,scene);
  assert.equal(box.y,Math.fround(model.launchHeights[1]-model.launchHeights[0]));
  assert.ok(Math.abs(Math.hypot(box.x,box.z)-10.4)<1e-5);
  assert.ok(box.x>0&&box.z<0);
  assert.equal(sectorDropMotionFrame(box,model),1);
  assert.equal(sectorDropYaw(box.frame),Math.fround(14*Math.PI/8));
  while(box.group===0)advanceSectorDrop(box,model,scene);
  assert.equal(box.y,0);
  assert.equal(sectorDropMotionFrame(box,model),38);
  const track=Buffer.from(model.motion.tracks[model.meshes[0].boneName],'base64');
  advanceSectorDrop(box,model,scene);
  assert.notDeepEqual(track.subarray(38*64,39*64),track.subarray(39*64,40*64));
  for(let i=1;i<101;i++)advanceSectorDrop(box,model,scene);
  assert.equal(sectorDropMotionFrame(box,model),38);

  const [edge]=field.announce([{npc:2,kind:2,type:SECTOR_DROP_BOX_TYPE,frame:14}],()=>({x:490,y:0,z:0}));
  advanceSectorDrop(edge,model,scene);
  assert.equal(edge.frame,14);
  edge.x+=1;advanceSectorDrop(edge,model,scene);
  assert.equal(edge.frame,7);
});

test('airborne drop lands on an authored OBJ top or deflects from its side',()=>{
  const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const points=[[-25,0,-25],[25,50,25]];
  const planes=[[1,0,0,-25],[-1,0,0,-25],[0,0,1,-25],[0,0,-1,-25]];
  const scene={instances:[{kind:0,resource:0,id:0,matrix}],
    resources:[{kind:0,decoded:{volumes:[{height:50,points,planes}]}}]};
  const world=makeWorld({scene},{meshes:[]});
  const model={animationHeader:{frameGroupLengths:[3,5]},launchHeights:[0,20,0]};
  const descending={x:0,y:55,z:0,group:0,counter:1,frame:0};
  world.dropValHole=()=>true;
  advanceSectorDrop(descending,model,null,world);
  assert.deepEqual(descending,{x:0,y:50,z:0,group:1,counter:1,frame:0});
  world.dropValHole=()=>false;
  const rising={x:0,y:5,z:0,group:0,counter:0,frame:0};
  advanceSectorDrop(rising,model,null,world);
  assert.equal(rising.frame,9);
  assert.ok(rising.z>0,'side contact turns the toss away from its original heading');
});

test('Macro FLU surfaces catch descending drops and deflect rising drops',()=>{
  const model={animationHeader:{frameGroupLengths:[3,5]},launchHeights:[0,20,0]};
  for(const [id,x,z] of [[15,-2362.436,-3131.839],[17,-7674.436,6084.161],[19,-7674.436,6084.161]]){
    const map=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-'+id+'.json',import.meta.url)));
    const world=makeWorld(map,{meshes:[]});
    const top=334.7435607910156;
    const box={x,y:top+5,z,group:0,counter:1,frame:0};
    assert.equal(world.dropObjectContact(x,z,top+5,top-15),null);
    advanceSectorDrop(box,model,map.scene,world);
    assert.deepEqual(box,{x,y:top,z,group:1,counter:1,frame:0});

    const rising={x,y:top-25,z,group:0,counter:0,frame:0};
    advanceSectorDrop(rising,model,map.scene,world);
    assert.equal(rising.frame,9);
    assert.equal(rising.group,0);
    assert.equal(world.dropFluContact(x,z,top+5,top),null,'the proposed height must be below the authored top');
  }
});

test('the drop FLU pass uses cell +23 and runs after the OBJ pass',()=>{
  const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const grid=Buffer.alloc(4*25,255);
  grid.writeUInt16LE(0,19);
  grid.writeUInt16LE(9,23);
  const volume=height=>({height,points:[[-25,0,-25],[25,height,25]],
    planes:[[1,0,0,-25],[-1,0,0,-25],[0,0,1,-25],[0,0,-1,-25]]});
  const scene={width:2,height:2,tileSize:100,grid:{stride:25,hex:grid.toString('hex')},
    instances:[{kind:0,resource:0,id:0,matrix},{kind:2,resource:0,id:9,matrix}],
    resources:[{kind:0,decoded:{volumes:[volume(50)]}},{kind:2,decoded:{volumes:[volume(80)]}}]};
  const world=makeWorld({scene,mapRecord:{cameraObjectSelection:true}},{meshes:[]});
  world.updateProjectileVolumes(()=>false);
  assert.equal(world.dropFluContact(0,60,85,70),null);
  world.updateProjectileVolumes(()=>true);
  assert.deepEqual(world.dropFluContact(35,0,85,70),{landingY:80});
  assert.equal(world.dropFluContact(35.01,0,85,70),null);

  const model={animationHeader:{frameGroupLengths:[3,5]},launchHeights:[0,20,0]};
  const descending={x:0,y:55,z:0,group:0,counter:1,frame:0};
  advanceSectorDrop(descending,model,null,world);
  assert.equal(descending.y,50,'an OBJ landing skips the FLU pass');
  const rising={x:0,y:5,z:0,group:0,counter:0,frame:0};
  advanceSectorDrop(rising,model,null,world);
  assert.equal(rising.frame,2,'OBJ and FLU each add nine when both deflect');
});

test('a selected VAL hole latches the 50-unit fall and ignores the fallback floor',()=>{
  const matrix=[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1];
  const dimensions={width:4,height:4,tileSize:100};
  const cells=Buffer.alloc(16*25,255);
  cells.writeUInt16LE(9,nativeMonsterCellIndex(dimensions,0,0)*25+21);
  const planes=[[1,0,0,60],[-1,0,0,60],[0,0,1,60],[0,0,-1,60]];
  const scene={...dimensions,grid:{hex:cells.toString('hex'),stride:25},
    instances:[{kind:0,resource:0,id:0,matrix},{kind:1,resource:0,id:9,matrix}],
    resources:[{kind:0,decoded:{volumes:[]}},{kind:1,decoded:{volumes:[{height:0,points:[[-60,-50,-60],[60,50,60]],planes}]}}]};
  const world=makeWorld({scene},{meshes:[]});
  world.ground=()=>0;
  assert.equal(world.dropValHole(30,0,0),false,'plane distance must be strictly greater than 30');
  const model={animationHeader:{frameGroupLengths:[3,5]},launchHeights:[0,20,0]};
  const box={x:0,y:0,z:0,group:0,counter:0,frame:0};
  for(let i=1;i<=20;i++){
    assert.deepEqual(advanceSectorDrop(box,model,null,world),{voidDespawn:false});
    assert.equal(box.y,-50*i);
  }
  assert.equal(box.valFalling,true);
  assert.deepEqual(advanceSectorDrop(box,model,null,world),{voidDespawn:true});
  const data=file=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+file,import.meta.url),'utf8'));
  for(const [mapId,x,z] of [[0,-2722.769,-2491.179],[29,-4772.97,-5510.54]]){
    const map=data('sector-'+mapId+'.json');
    const authoredWorld=makeWorld(map,map.geometry.map(({file})=>data(file)));
    assert.equal(authoredWorld.ground(x,z,28),-Infinity);
    const authoredDrop={x,y:0,z,group:0,counter:0,frame:0};
    advanceSectorDrop(authoredDrop,model,map.scene,authoredWorld);
    assert.equal(authoredDrop.y,-50);
    assert.equal(authoredDrop.valFalling,true);
  }
});

test('multiplayer drop pickup race handles peer-picked drops, reused handles, and timeout contention',async()=>{
  const g=connection();
  g.room={ownSlot:0,number:601,players:[{slot:0},{slot:1}]};
  g.sector={run:1,phase:'playing',drops:[
    {kind:5,type:9,npc:1,picked:true,pickedBy:1,spawnId:100},
    {kind:5,type:9,npc:2,picked:false,spawnId:200},
  ]};
  // recordSectorPickup skips the earlier picked entry and picks the unpicked entry cleanly.
  g.consume({commandId:0x2f23,payload:Buffer.from([1,0,5,9])});
  assert.equal(g.sector.drops[1].picked,true);
  assert.equal(g.sector.drops[1].pickedBy,1);
  assert.equal(g.sector.pickups,1);

  // If a peer already claimed (kind=5, type=9), Peer 0 touching it returns cleanly without sending 0x2b3c.
  let sent=0;
  g.request=async()=>{sent++;return {payload:Buffer.alloc(0)};};
  await g.pickupSectorDrop(1,5,9);
  assert.equal(sent,0);

  // Duplicate pickup of a locally claimed drop still rejects with INVALID_INPUT.
  g.sector.drops.push({kind:6,type:5,npc:3,picked:true,pickedBy:0,spawnId:300});
  await assert.rejects(g.pickupSectorDrop(1,6,5),/not announced/);

  // Concurrent contention: in-flight 0x2b3c receives peer 0x2f23 or times out once drop.picked flips.
  const contested={kind:7,type:0x56,npc:4,picked:false,spawnId:400};
  g.sector.drops.push(contested);
  g.request=async()=>{
    g.consume({commandId:0x2f23,payload:Buffer.from([1,0,7,0x56])});
    const err=new Error('Timed out');err.code='TIMEOUT';throw err;
  };
  await g.pickupSectorDrop(1,7,0x56);
  assert.equal(contested.picked,true);
  assert.equal(contested.pickedBy,1);
  assert.equal(g.character.botStract,undefined);
});

test('a drop over a missing floor falls by 30/tick past 0 and despawns below -1000',()=>{
  const models=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-items.json',import.meta.url),'utf8'));
  const model=models.types[SECTOR_DROP_BOX_TYPE],field=new SectorDropField();
  const [box]=field.announce([{npc:1,kind:9,type:SECTOR_DROP_BOX_TYPE,frame:0}],()=>({x:0,y:20,z:0}));
  box.counter=model.animationHeader.frameGroupLengths[0];
  let result={voidDespawn:false};
  for(let i=0;i<50&&!result.voidDespawn;i++)result=advanceSectorDrop(box,model,null,{ground:()=>-Infinity});
  assert.equal(result.voidDespawn,true);
  assert.ok(box.y<-1000);
  assert.equal(field.remove(box.key),true);
  assert.equal(field.list.length,0);
});

test('drop field prefers authoritative spawn coordinates over drifted client NPC lookup',()=>{
  const field=new SectorDropField({radius:30});
  const [box]=field.announce(
    [{kind:3,type:0x12,frame:0,npc:50,spawnId:5100,spawnX:120,spawnY:10,spawnZ:-80,picked:false}],
    ()=>({x:999,y:0,z:999}),
  );
  assert.deepEqual([box.x,box.y,box.z],[120,10,-80]);
});

test('reward boxes remain collectible during the Sector clear leaderboard (phase === result) while defeat/timeout stay closed',async()=>{
  const g=connection();
  g.room={ownSlot:0,number:601,players:[{slot:0,name:'AlphaBot'}]};
  g.sector={run:12,phase:'result',outcome:'clear',drops:[
    {kind:3,type:SECTOR_DROP_BOX_TYPE,npc:1,picked:false},
    {kind:4,type:SECTOR_DROP_BOX_TYPE,npc:2,picked:false},
  ]};
  const sent=[];
  g.request=async(command,payload)=>{
    sent.push([command,payload[2],payload[3]]);
    return {payload:Buffer.from([0,0,payload[2],payload[3]])};
  };
  await g.pickupSectorDrop(12,3,SECTOR_DROP_BOX_TYPE);
  assert.deepEqual(sent,[[0x2b3c,3,SECTOR_DROP_BOX_TYPE]]);
  assert.equal(g.sector.drops[0].picked,true);
  assert.equal(g.sector.drops[0].pickedBy,0);
  assert.equal(g.sector.pickups,1);

  // Item grant during the clear leaderboard still records the award icon and item-award chat line.
  const itemId=1120101;
  const grant=Buffer.alloc(12);
  grant[0]=1;
  grant.writeUInt32LE(itemId,2);
  g.consume({commandId:SECTOR_ITEM_GRANT,wireCommand:'2C2F',payload:grant});
  assert.equal(g.sector.itemAwards?.[0]?.itemId,itemId);
  assert.equal(g.sector.chat?.at(-1)?.color,'item-award');
  assert.match(g.sector.chat?.at(-1)?.text??'',/^\[AlphaBot\] has obtained <.+>\.$/);

  // Defeat or timeout results still block pickups and item awards.
  g.sector.outcome='die';
  await g.pickupSectorDrop(12,4,SECTOR_DROP_BOX_TYPE);
  assert.equal(sent.length,1);
  assert.equal(g.sector.drops[1].picked,false);
  g.consume({commandId:0x2f23,payload:Buffer.from([0,0,4,SECTOR_DROP_BOX_TYPE])});
  assert.equal(g.sector.drops[1].picked,false);
  assert.equal(g.recordSectorItemAward({slot:0,itemId,expiresAt:Date.now()+5000,sequence:2}),false);

  // Staged channel server keeps nativeSectorPickup open after nativeSectorResultDraft for Sector clear.
  const roomCompat=fs.readFileSync(new URL('../../runtime/room_compat.py',import.meta.url),'utf8');
  assert.match(roomCompat,/nativeSectorResultDraft!=null && !\(roomtyp==2 && nativeSectorOutcome==1\)/);
});
