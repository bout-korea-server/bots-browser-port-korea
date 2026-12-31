import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHmac} from 'node:crypto';
import {EventEmitter} from 'node:events';
import net from 'node:net';
import {alternatingMask,encodeNativePayload,decodeNativePayload,gameHello,characterSheet,roomList,createCharacter,createRoom,joinRoom,leaveRoom,roomMap,roomReady} from '../server/native-wire.mjs';
import {encodeFrame} from '../server/legacy-protocol.mjs';
import {encodeChatWhisper,decodeChatWhisper} from '../server/native-wire.mjs';
import {decodeRoomPlayer,decodeRoomState,roomRejection} from '../server/room-state.mjs';
import {decodeCharacter,decodeRooms,ClientSessions,GameConnection} from '../server/client-session.mjs';

test('whispers use the native private opcode and NUL-inclusive destination framing',()=>{
  const game=new GameConnection();
  Object.assign(game,{ready:true,character:{name:'Pilot'},room:{number:601}});
  const sent=[];
  game.send=(opcode,payload)=>sent.push({opcode,payload});
  game.chat('hello');
  game.chat('hello',false,'Partner');
  assert.deepEqual(sent.map(frame=>frame.opcode),[0x271a,0x2b44]);
  const payload=sent[1].payload;
  assert.deepEqual(payload,encodeChatWhisper('Pilot','Partner','hello'));
  assert.equal(payload.readUInt16LE(0),payload.length-17);
  assert.equal(payload.subarray(2,17).toString('latin1'),'Partner\0\0\0\0\0\0\0\0');
  assert.equal(payload.subarray(17).toString('latin1'),'[Pilot]Whisper : hello\0');
  const reply=Buffer.concat([Buffer.from([1,0,payload[0],payload[1]]),payload.subarray(17)]);
  game.consume({commandId:0x2f2b,payload:reply});
  assert.deepEqual(game.messages,[{color:3,text:'[Pilot]Whisper : hello',sender:'Pilot',recipient:'Partner',whisper:true}]);
  assert.equal(decodeChatWhisper(reply.subarray(0,-1)),null);
  game.consume({commandId:0x2f2b,payload:Buffer.from([0,0x6b,0,0])});
  assert.equal(game.messages.at(-1).text,'This player is not logged in.');
  assert.equal(game.messages.at(-1).whisperError,true);
  assert.throws(()=>game.chat('hello',false,'pilot'),{code:'INVALID_INPUT',message:'You cannot whisper to yourself!'});
  const countBefore=sent.length;
  assert.throws(()=>game.chat('hello',false,null,'whisper'),{code:'INVALID_INPUT',message:'This player is not logged in.'});
  assert.throws(()=>game.chat('hello',false,'','whisper'),{code:'INVALID_INPUT',message:'This player is not logged in.'});
  assert.equal(sent.length,countBefore);
});

test('native rolling transform matches independently evaluated decompiler constants and inverts every byte',()=>{
  assert.equal(encodeNativePayload(Buffer.alloc(25)).toString('hex'),'d12fbc176448c4af88bd8badc51cd9c4caff730c4e73e1992f');
  const every=Buffer.from(Array.from({length:1024},(_,i)=>i%256));
  assert.deepEqual(decodeNativePayload(encodeNativePayload(every)),every);
  assert.deepEqual(alternatingMask(alternatingMask(every)),every);
});
test('native hello, character sheet, and creation field boundaries match recovered structures',()=>{
  const hello=decodeNativePayload(gameHello('test',7));
  assert.equal(hello.length,92);assert.equal(hello.subarray(0,16).toString(),'1122334455667788');assert.equal(hello[32],7);assert.equal(hello.subarray(33,39).toString(),'Htest\0');
  const sheet=decodeNativePayload(characterSheet(0x1234,'test'));
  assert.equal(sheet.length,25);assert.equal(sheet.readUInt16LE(0),0x1234);assert.equal(sheet.subarray(2,8).toString(),'Htest\0');
  const create=createCharacter(2,'test','Pilot123',3);
  assert.equal(create.length,44);assert.equal(create.readUInt16LE(0),2);assert.equal(create.readUInt32LE(2),3);assert.equal(create.subarray(6,12).toString(),'Htest\0');assert.equal(create.subarray(29,37).toString(),'Pilot123');
  assert.throws(()=>createCharacter(2,'test','abc',1));assert.throws(()=>characterSheet(-1,'test'));
  const rooms=roomList(0x1234,9,2,'Pilot123');
  assert.equal(rooms.length,21);assert.deepEqual([...rooms.subarray(0,6)],[0x34,0x12,9,0,2,0]);assert.equal(rooms.subarray(6).toString('latin1'),'Pilot123\0\0\0\0\0\0\0');
  assert.throws(()=>roomList(1,100,0,'Pilot123'));
});
test('character and room snapshots distinguish missing records, source field offsets, and malformed lengths',()=>{
  const absent=Buffer.alloc(1374);absent[1]=0x35;assert.equal(decodeCharacter(absent),null);
  const record=Buffer.alloc(1374);record.writeUInt16LE(1,0);record.write('SourceBot',2);record.writeUInt16LE(3,17);record.writeUInt32LE(9123,19);record.writeUInt16LE(12,23);record.writeUInt16LE(1200,25);record.writeUInt16LE(1000,45);record.writeUInt32LE(987654,195);
  for(const [offset,value] of [[27,25],[29,38],[31,45],[33,70],[35,800],[37,1000],[39,333],[41,12],[43,123],[47,90],[49,1200],[51,456]])record.writeUInt16LE(value,offset);
  record.writeInt32LE(0x3d5735,522);
  assert.deepEqual(decodeCharacter(record),{name:'SourceBot',type:3,exp:9123,level:12,hp:1200,gigas:987654,speed:1000,attackMin:25,attackMax:38,guardReduction:800,criticalChance:333,transformedAttackMin:45,transformedAttackMax:70,transformGaugeCapacity:1000,transBotAttack:1200,preparationSpeed:456,alternateChance:123,evade:12,transDefense:90,activeSkill:0x3d5735,transSpeed:456,rangeAttack:0,luck:0,botStract:0,stash:{count:0,tabs:Array.from({length:5},()=>Array(10).fill(0)),tabsMeta:Array.from({length:5},()=>Array.from({length:10},()=>({id:0,days:0,flag:0})))},revivalPack:0,revivalPackCount:0,equipment:[0,0,0]});
  record.writeInt16LE(-1,39);assert.equal(decodeCharacter(record).criticalChance,-1);
  record.writeInt16LE(-1,41);assert.equal(decodeCharacter(record).evade,-1);
  for(const [offset,key]of [[37,'transformGaugeCapacity'],[47,'transDefense'],[49,'transBotAttack']]){
    record.writeInt16LE(-123,offset);assert.equal(decodeCharacter(record)[key],-123);
  }
  record.writeInt32LE(-1,522);assert.equal(decodeCharacter(record).activeSkill,-1);
  const roomPlayer=Buffer.alloc(208);roomPlayer.write('LevelBot',172);roomPlayer.writeInt16LE(-1,0);
  assert.equal(decodeRoomPlayer(roomPlayer).level,-1,'46c390 loads the own-slot room level with MOVSX');
  roomPlayer.writeUInt16LE(30,133);
  roomPlayer.writeUInt16LE(45,135);
  roomPlayer.writeUInt16LE(500,141);
  const {attackMin,attackMax,hp}=decodeRoomPlayer(roomPlayer);
  assert.deepEqual([attackMin,attackMax,hp],[30,45,500]);
  assert.throws(()=>decodeCharacter(Buffer.alloc(1373)));
  const rooms=Buffer.alloc(290);rooms.writeUInt16LE(1,0);assert.deepEqual(decodeRooms(rooms),[]);assert.throws(()=>decodeRooms(Buffer.alloc(3)));
});
test('unknown browser tokens cannot access an account and closed sessions release their timer',()=>{
  const sessions=new ClientSessions();try{assert.throws(()=>sessions.state('unknown'),{code:'UNAUTHENTICATED'});sessions.logout('unknown');}finally{sessions.close();}assert.equal(sessions.closed,true);
});

test('channel selection signs only the logged-in account after receiving the gateway challenge',async t=>{
  const key=Buffer.alloc(32,0xcd);
  const challenge=Buffer.alloc(32,0x9a);
  const socket=new EventEmitter();
  socket.destroy=()=>socket.emit('close');
  const frames=[];
  socket.write=frame=>{
    frames.push(frame);
    if(frame.readUInt16LE(0)===0x2af8)socket.emit('data',encodeFrame(0x2ee0,Buffer.from([13,0,1,0])));
    if(frame.readUInt16LE(0)===0x2af9){
      const missing=Buffer.alloc(1374);
      missing[1]=0x35;
      socket.emit('data',encodeFrame(0x2ee1,missing));
    }
  };
  const connect=t.mock.method(net,'createConnection',()=>socket);
  const sessions=new ClientSessions({gatewayKey:key.toString('hex')});
  t.after(()=>sessions.close());
  sessions.current={username:'Pilot',channels:[{slot:0}]};
  const pending=sessions.channel(sessions.current.token,0);
  assert.deepEqual(connect.mock.calls[0].arguments,[{host:'127.0.0.1',port:11003}]);
  socket.emit('connect');
  const wireChallenge=encodeFrame(0xf001,challenge);
  socket.emit('data',wireChallenge.subarray(0,7));
  assert.equal(frames.length,0);
  socket.emit('data',wireChallenge.subarray(7));
  await pending;

  const hello=gameHello('Pilot');
  const signature=createHmac('sha256',key).update(challenge).update(hello).digest();
  assert.deepEqual(frames,[
    encodeFrame(0x2af8,Buffer.concat([hello,signature])),
    encodeFrame(0x2af9,characterSheet(13,'Pilot')),
  ]);
});

test('a configured gateway rejects an unexpected challenge without a native fallback',async t=>{
  const socket=new EventEmitter();
  socket.destroy=()=>socket.emit('close');
  socket.write=t.mock.fn();
  const connect=t.mock.method(net,'createConnection',()=>socket);
  const sessions=new ClientSessions({gatewayKey:'cd'.repeat(32)});
  t.after(()=>sessions.close());
  sessions.current={username:'Pilot',channels:[{slot:0}]};
  const pending=sessions.channel(sessions.current.token,0);
  socket.emit('data',encodeFrame(0xf001,Buffer.alloc(31)));
  await assert.rejects(pending,{code:'BAD_CHANNEL_CHALLENGE'});
  assert.equal(connect.mock.callCount(),1);
  assert.equal(socket.write.mock.callCount(),0);
});

test('failed sends release reply listeners immediately and same-channel selection preserves the live connection',async t=>{
  t.mock.method(GameConnection.prototype,'openCharacter',async()=>{throw Object.assign(Error('Fixture channel unavailable'),{code:'GAME_UNAVAILABLE'});});
  const game=new GameConnection();
  await assert.rejects(game.request(1,Buffer.alloc(0),2),{code:'DISCONNECTED'});
  for(const name of ['frame','closed','fault'])assert.equal(game.listenerCount(name),0);
  const sessions=new ClientSessions();
  const active=new GameConnection();active.connected=true;
  sessions.current={token:'fixture',username:'test',touched:Date.now(),channels:[{slot:0}],channelSlot:0,game:active};
  try {
    assert.equal((await sessions.channel('fixture',0)).game.connected,true);
    assert.equal(sessions.current.game,active);
    const secondSession={token:'fixture2',username:'test2',touched:Date.now(),channels:[{slot:0}],channelSlot:0,game:null};
    sessions.sessions.set('fixture2',secondSession);
    assert.equal(sessions.state('fixture').username,'test');
    assert.equal(sessions.state('fixture2').username,'test2');
    active.connected=false;
    await assert.rejects(sessions.channel('fixture',0),{code:'GAME_UNAVAILABLE'});
    assert.equal(active.connected,false);
  }finally{sessions.close();}
});

test('lobby refresh waits for the room list without repeating the initial-entry trigger',async()=>{
  const game=new GameConnection(),sent=[];
  game.character={name:'Pilot123'};game.clientNumber=0x1234;
  game.send=(command,payload)=>{
    sent.push({command,payload});
    if(command===0x2b74)queueMicrotask(()=>game.emit('frame',{commandId:0x0840,payload:Buffer.from([0x6f])}));
    else if(game.ready)queueMicrotask(()=>game.emit('frame',{commandId:0x2eef,payload:Buffer.alloc(290)}));
  };
  await game.enterLobby(1,0);assert.deepEqual(sent.map(x=>x.command),[0x2b0a,0x2b74]);assert.equal(game.ready,true);
  sent.length=0;await game.enterLobby(2,19);assert.deepEqual(sent.map(x=>x.command),[0x2b0a]);
  assert.deepEqual(sent[0].payload,roomList(0x1234,19,2,'Pilot123'));
});

test('native room request boundaries preserve u16 numbers, password terminators and map/client fields',()=>{
  const create=createRoom('Original room','abcdefghij',3);
  assert.equal(create.length,40);assert.equal(create.subarray(0,14).toString(),'Original room\0');assert.equal(create.subarray(27,38).toString(),'abcdefghij\0');assert.deepEqual([...create.subarray(38)],[8,3]);
  const join=joinRoom(1201,'Original room','abcdefghij');assert.equal(join.length,42);assert.equal(join.readUInt16LE(0),1201);assert.equal(join.subarray(29,40).toString(),'abcdefghij\0');assert.deepEqual([...join.subarray(40)],[0,0]);
  assert.deepEqual(roomMap(0x1234,31),Buffer.from('34121f00','hex'));
  assert.deepEqual(leaveRoom(0x1234,'Pilot123'),Buffer.from('341250696c6f7431323300000000000000','hex'));
  const ready=roomReady(0x1234,7,'Pilot123');assert.equal(ready.length,23);assert.equal(ready.readUInt32LE(2),7);assert.equal(ready.readUInt16LE(6),1);assert.equal(ready.subarray(8,16).toString(),'Pilot123');
  assert.throws(()=>createRoom('abc','',2));assert.throws(()=>createRoom('A'.repeat(27),'',2));assert.throws(()=>createRoom('Valid room','x'.repeat(11),2));assert.throws(()=>roomMap(1,-1));
});

test('captured dynamic Java room snapshot decodes real account/type and rejects damaged or duplicate slots',()=>{
  // Captured from the staged Java server via the reserved QA peer; no replay blob.
  const bytes=readFileSync(new URL('./fixtures/room-native-qa.bin',import.meta.url));
  const room=decodeRoomState(bytes);assert.equal(room.number,601);assert.equal(room.name,'Native Locked QA');assert.equal(room.rule,2);assert.equal(room.capacity,8);assert.equal(room.players.length,1);
  assert.deepEqual(room.players.map(p=>[p.slot,p.name,p.type,p.level,p.host]),[[0,'NativeUIBot',3,1,true]]);
  assert.equal(room.players[0].guardReduction,0,'Active room data differs from the character sheet800');
  const guarded=Buffer.from(bytes);guarded.writeInt16LE(625,2+143);assert.equal(decodeRoomState(guarded).players[0].guardReduction,625);
  assert.equal(room.players[0].transformGaugeCapacity,bytes.readInt16LE(2+145));
  const charged=Buffer.from(bytes);charged.writeInt16LE(1750,2+145);assert.equal(decodeRoomState(charged).players[0].transformGaugeCapacity,1750);
  charged.writeInt16LE(-1,2+145);assert.equal(decodeRoomState(charged).players[0].transformGaugeCapacity,-1,'The native capacity stat is signed');
  assert.equal(room.players[0].criticalChance,0);
  const critical=Buffer.from(bytes);critical.writeInt16LE(333,2+147);assert.equal(decodeRoomState(critical).players[0].criticalChance,333);
  critical.writeInt16LE(-1,2+147);assert.equal(decodeRoomState(critical).players[0].criticalChance,-1);
  const evading=Buffer.from(bytes);evading.writeInt16LE(333,2+149);assert.equal(decodeRoomState(evading).players[0].evade,333);
  evading.writeInt16LE(-1,2+149);assert.equal(decodeRoomState(evading).players[0].evade,-1);
  assert.throws(()=>decodeRoomState(bytes.subarray(0,-1)),{code:'BAD_ROOM'});
  const duplicate=Buffer.from(bytes);duplicate.copy(duplicate,210,2,210);assert.throws(()=>decodeRoomState(duplicate),{code:'BAD_ROOM'});
  assert.equal(roomRejection(Buffer.from([1,0])),null);assert.match(roomRejection(Buffer.from([0,0x3e])).message,/password/);
  assert.throws(()=>roomRejection(Buffer.alloc(1)),{code:'BAD_ROOM'});
});

test('lobby status events remove players who enter rooms or disconnect',()=>{
  const game=new GameConnection(),payload=Buffer.alloc(19);payload.writeUInt16LE(1);payload.write('PeerBot',2);payload[17]=3;payload[18]=1;
  game.consume({commandId:0x2727,wireCommand:'2727',payload});assert.deepEqual(game.players,[{name:'PeerBot',type:3}]);
  payload[18]=2;game.consume({commandId:0x2727,wireCommand:'2727',payload});assert.deepEqual(game.players,[]);
  payload[18]=1;game.consume({commandId:0x2727,wireCommand:'2727',payload});payload[18]=0xff;game.consume({commandId:0x2727,wireCommand:'2727',payload});assert.deepEqual(game.players,[]);
  game.room={number:601};game.ready=true;game.connected=true;game.close();assert.equal(game.room,null);assert.equal(game.ready,false);assert.equal(game.connected,false);
});
