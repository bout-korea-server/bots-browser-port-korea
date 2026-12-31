import test from 'node:test';
import assert from 'node:assert/strict';
import {INVENTORY_FRAME,INVENTORY_COMMAND,INVENTORY_MESSAGE,decodeInventoryList,decodeInventoryBalance,decodeEquipment,decodeEquipError,
  openShopRequest,buyRequest,sellRequest,equipRequest,unequipRequest,nativeEquipFamily,inventoryIndex} from '../server/native-inventory.mjs';
import {ClientSessions, GameConnection} from '../server/client-session.mjs';
import {EQUIP_UI_SOUND,UI_SOUND_EVENTS} from '../src/native-audio.js';
import {FrameDecoder,encodeFrame} from '../server/legacy-protocol.mjs';
import {readFileSync} from 'node:fs';

test('402E list (138) and single-slot update (13) follow build402E138/build402E13',()=>{
  const list=Buffer.alloc(138);list[2]=15;list.writeUInt32LE(1120100,3);list.writeUInt32LE(3070401,3+9*9);
  const meta=Array.from({length:10},()=>({id:0,days:0,flag:0}));meta[0]={id:1120100,days:0,flag:0};meta[9]={id:3070401,days:0,flag:0};
  assert.deepEqual(decodeInventoryList(list),{kind:'list',items:[1120100,0,0,0,0,0,0,0,0,3070401],meta});
  const slot=Buffer.from([1,0,1,4, 0x64,0x17,0x11,0, 0,0,0,0, 0]);
  assert.deepEqual(decodeInventoryList(slot),{kind:'slot',slot:4,id:0x111764,quantity:0,flag:0});
  assert.equal(decodeInventoryList(Buffer.alloc(12)),null);
});

test('EA/EB/EC 2E balance: [01 00][01][10 x 9][gigas]',()=>{
  const p=Buffer.alloc(97);p.writeUInt16LE(1,0);p[2]=1;p.writeUInt32LE(1110103,3);p.writeUInt32LE(4321,93);
  const meta=Array.from({length:10},()=>({id:0,days:0,flag:0}));meta[0]={id:1110103,days:0,flag:0};
  assert.deepEqual(decodeInventoryBalance(p),{items:[1110103,0,0,0,0,0,0,0,0,0],meta,gigas:4321});
  assert.equal(decodeInventoryBalance(Buffer.from([0,0x60])),null);
  assert.deepEqual(decodeEquipError(Buffer.from([0,0x61])),{code:0x61,reason:'inventory-full'});
});

test('item sale distinguishes a padded 0x2eeb rejection from a balance update', async () => {
  const game = new GameConnection();
  game.username = 'Tester';
  game.character = { name: 'Pilot', gigas: 100 };
  game.inventory = [1110103];
  let sent = 0;
  let body = Buffer.alloc(97, 0xcc);
  body.set([0, 0x42]);
  game.send = command => {
    assert.equal(command, 0x2b03);
    sent++;
    const frame = { commandId: 0x2eeb, payload: body };
    game.consume(frame);
    game.emit('frame', frame);
  };
  await assert.rejects(game.sellItem(10, 1110103), { code: 'INVALID_INPUT' });
  assert.equal(sent, 0);
  await assert.rejects(game.sellItem(0, 1110103), { code: 'INVENTORY_REJECTED' });
  assert.equal(game.inventory[0], 1110103);
  assert.equal(game.character.gigas, 100);
  body = Buffer.alloc(97);
  body.set([1, 0, 1]);
  body.writeUInt32LE(125, 93);
  const result = await game.sellItem(0, 1110103);
  assert.equal(result.inventory[0], 0);
  assert.equal(result.gigas, 125);
});

test('an inventory request owns its shared 0x2eeb reply until it settles', async t => {
  const sessions = new ClientSessions();
  t.after(() => sessions.close());
  const game = new GameConnection();
  Object.assign(game, { connected: true, username: 'Tester', character: { name: 'Pilot' } });
  sessions.sessions.set('tester', { token: 'tester', game, touched: Date.now() });
  const sent = [];
  game.send = command => sent.push(command);

  const selling = sessions.inventoryOperation('tester', 'sell', { index: 0, itemId: 1110103 });
  await assert.rejects(sessions.inventoryOperation('tester', 'open-shop'), { code: 'BUSY' });
  await assert.rejects(sessions.exitChannel('tester'), { code: 'BUSY' });
  assert.deepEqual(sent, [0x2b03]);
  const rejection = Buffer.alloc(97, 0xcc);
  rejection.set([0, 0x42]);
  game.emit('frame', { commandId: 0x2eeb, payload: rejection });
  await assert.rejects(selling, { code: 'INVENTORY_REJECTED' });

  const opening = sessions.inventoryOperation('tester', 'open-shop');
  assert.deepEqual(sent, [0x2b03, 0x2b51]);
  const balance = Buffer.alloc(97);
  balance.set([1, 0, 1]);
  game.emit('frame', { commandId: 0x2eeb, payload: balance });
  await opening;
});

test('equipment blocks inside the 1374-byte sheet (getpacketcinfo)',()=>{
  const s=Buffer.alloc(1374);s.writeUInt32LE(1110103,77);s.writeUInt32LE(3040001,441+3*9);s.writeUInt32LE(4020001,522);s.writeUInt32LE(8000001,776);
  const e=decodeEquipment(s);
  assert.equal(e.parts.head,1110103);assert.equal(e.gear.wing,3040001);assert.equal(e.pack.activeSkill,4020001);assert.equal(e.coin.minibotCoin,8000001);
});

test('a refreshed character sheet preserves the Games flag at zero without consuming a Times pack',()=>{
  const game=new GameConnection();
  const sheet=Buffer.alloc(1374);
  sheet[0]=1;
  sheet.write('Pilot',2);
  sheet.writeUInt32LE(3022101,441);
  sheet[449]=3;
  sheet.writeUInt32LE(4030101,531);
  sheet.writeUInt32LE(3,535);
  sheet[539]=2;
  game.consume({ commandId:0x2ee1,wireCommand:'E12E',payload:sheet });
  assert.deepEqual(game.equipmentMeta.gear.minibot,{id:3022101,days:0,flag:3});
  assert.deepEqual(game.equipmentMeta.pack.pack,{id:4030101,days:3,flag:2});
  assert.equal(game.character.revivalPackCount,3);
});

test('native request layouts (4faf40, 4e8330, 5305a0, 4f99a0, 4fa480, 4fa5a0)',()=>{
  const open=openShopRequest(1,'tester');assert.equal(open.length,25);assert.equal(open.readUInt16LE(0),1);assert.equal(open.toString('latin1',2,9),'Htester');
  const buy=buyRequest('tester','Hero',1120100);assert.equal(buy.length,42);assert.equal(buy.toString('latin1',0,7),'Htester');assert.equal(buy.toString('latin1',23,27),'Hero');assert.equal(buy.readUInt32LE(38),1120100);
  const sell=sellRequest('tester','Hero',3,1120100);assert.equal(sell.length,46);assert.equal(sell.readInt32LE(38),3);assert.equal(sell.readUInt32LE(42),1120100);
  const parts=equipRequest('parts',1,'tester','Hero',inventoryIndex(1,2));assert.equal(parts.command,INVENTORY_COMMAND.EQUIP_PARTS);assert.equal(parts.payload.length,29);assert.equal(parts.payload.readInt32LE(25),2);
  const gear=equipRequest('gear',1,'tester','Hero',5);assert.equal(gear.command,0x2b32);assert.equal(gear.payload.length,21);assert.equal(gear.payload.readInt32LE(2),5);assert.equal(gear.payload.toString('latin1',6,10),'Hero');
  assert.equal(equipRequest('pack',1,'tester','Hero',0).command,0x2b34);
  const off=unequipRequest('parts',1,'tester','Hero',2);assert.equal(off.command,0x2afd);assert.equal(off.payload.length,29);assert.equal(off.payload.readUInt32LE(25),2);
  const offGear=unequipRequest('gear',1,'tester','Hero',3);assert.equal(offGear.command,0x2b33);assert.equal(offGear.payload.length,21);
  assert.equal(inventoryIndex(2,0),10);
});

test('4f99a0 category switch on id / 1000000 and the bot digit check',()=>{
  assert.deepEqual(nativeEquipFamily(1120100,1),{family:'parts'});
  assert.deepEqual(nativeEquipFamily(1120100,2),{error:INVENTORY_MESSAGE.WRONG_BOT});
  assert.deepEqual(nativeEquipFamily(3070401,1),{family:'gear'});
  assert.deepEqual(nativeEquipFamily(8000001,1),{family:'gear'});
  assert.deepEqual(nativeEquipFamily(4020001,1),{family:'pack'});
  assert.deepEqual(nativeEquipFamily(9010001,1),{family:'parts'});
  assert.deepEqual(nativeEquipFamily(5000001,1),{error:INVENTORY_MESSAGE.NOT_WEARABLE});
});

test('session tracks inventory/equipment frames and routes equip replies',async()=>{
  const g=new GameConnection();g.username='tester';g.clientNumber=1;
  g.character={name:'Hero',type:1,gigas:0};
  const list=Buffer.alloc(138);list[2]=15;list.writeUInt32LE(1120100,3);
  g.consumeInventory(INVENTORY_FRAME.LIST,list);
  assert.equal(g.inventoryState().inventory[0],1120100);
  const sent=[],reply=Buffer.alloc(1374);reply[0]=1;
  g.request=async(command,payload,expected)=>{sent.push({command,length:payload.length,expected});return {payload:reply};};
  const cases=[
    [1120100,0x2afc,29,0x2ee4,'ui_030.wav'],
    [3070401,0x2b32,21,0x2f19,'ui_031.wav'],
    [4010003,0x2b34,21,0x2f1b,'ui_032.wav'],
  ];
  for(const [itemId,command,length,expected,file] of cases){
    g.inventory[0]=itemId;
    const {equippedFamily}=await g.equipItem(0);
    assert.deepEqual(sent.at(-1),{command,length,expected});
    assert.equal(UI_SOUND_EVENTS.find(({event})=>event===EQUIP_UI_SOUND[equippedFamily])?.file,file);
  }
  await assert.rejects(g.equipItem(1),/Native message 156/);
  g.request=async()=>({payload:Buffer.from([0,0x60])});
  await assert.rejects(g.equipItem(0));
});

test('equip keeps separate durations for two copies of the same item ID',async()=>{
  const game=new GameConnection();
  const id=1111400;
  Object.assign(game,{username:'tester',clientNumber:1,character:{name:'Pilot',type:1,level:100},inventory:[id]});
  const receive=(commandId,payload)=>{
    const frame={commandId,payload};
    game.consume(frame);
    game.emit('frame',frame);
  };
  game.send=command=>{
    assert.equal(command,INVENTORY_COMMAND.EQUIP_PARTS);
    const slot=Buffer.alloc(13);
    slot.set([1,0,1,0]);
    slot.writeUInt32LE(id,4);
    slot.writeUInt32LE(52,8);
    slot[12]=1;
    receive(INVENTORY_FRAME.LIST,slot);
    const sheet=Buffer.alloc(1374);
    sheet[0]=1;
    sheet.write('Pilot',2);
    sheet.writeUInt16LE(1,17);
    sheet.writeUInt16LE(100,23);
    sheet.writeUInt32LE(id,77);
    sheet.writeUInt32LE(120,81);
    sheet[85]=1;
    receive(INVENTORY_FRAME.EQUIP_PART,sheet);
  };
  const equipped=await game.equipItem(0);
  assert.deepEqual(equipped.inventoryMeta[0],{id,days:52,flag:1});
  assert.deepEqual(equipped.equipmentMeta.parts.head,{id,days:120,flag:1});

  game.send=command=>{
    assert.equal(command,INVENTORY_COMMAND.UNEQUIP_PARTS);
    receive(INVENTORY_FRAME.UNEQUIP_PART,Buffer.from([0,0x60]));
  };
  await assert.rejects(game.unequipItem('parts',0),{code:'INVENTORY_REJECTED'});
  assert.deepEqual(game.inventoryState().inventoryMeta[0],{id,days:52,flag:1});
  assert.deepEqual(game.inventoryState().equipmentMeta.parts.head,{id,days:120,flag:1});
});

test('Gigas buys for Spiker and Charging complete on EB2E with an updated inventory and balance',async()=>{
  const catalogue=JSON.parse(readFileSync(new URL('../assets/ui/items.json',import.meta.url)));
  const game=new GameConnection();
  Object.assign(game,{connected:true,username:'tester',character:{name:'Hero',gigas:980}});
  const frames=new FrameDecoder();
  const purchased=[];
  let reply;
  game.socket={write(raw){
    const [request]=frames.push(raw);
    assert.equal(request.wireCommand,'022B');
    assert.equal(request.payload.length,42);
    assert.equal(request.payload.toString('latin1',0,7),'Htester');
    assert.equal(request.payload.toString('latin1',23,27),'Hero');
    const id=request.payload.readUInt32LE(38);
    const item=catalogue.items.find(i=>i.id===id);
    const payload=Buffer.alloc(97);
    assert.equal(item.buyGigas,490);
    purchased.push(id);
    payload.writeUInt16LE(1,0);payload[2]=1;
    purchased.forEach((value,i)=>payload.writeUInt32LE(value,3+9*i));
    payload.writeUInt32LE(game.character.gigas-item.buyGigas,93);
    [reply]=game.decoder.push(encodeFrame(INVENTORY_FRAME.BALANCE_BUY,payload));
    game.consume(reply);game.emit('frame',reply);
    setImmediate(()=>{
      [reply]=game.decoder.push(encodeFrame(INVENTORY_FRAME.BALANCE_SHOP,payload));
      game.consume(reply);game.emit('frame',reply);
    });
  }};
  assert.equal((await game.buyItem(1220100)).gigas,490);
  const result=await game.buyItem(4010003);
  assert.equal(result.gigas,0);
  assert.deepEqual(result.inventory.slice(0,2),[1220100,4010003]);
  assert.equal(reply.wireCommand,'EB2E');
});

test('Gigas purchase holds the inventory gateway until the split final balance arrives', async t => {
  const sessions = new ClientSessions();
  t.after(() => sessions.close());
  const game = new GameConnection();
  Object.assign(game, { connected: true, username: 'Tester', character: { name: 'Pilot' } });
  sessions.sessions.set('tester', { token: 'tester', game, touched: Date.now() });
  const sent = [];
  game.send = command => sent.push(command);
  const balance = Buffer.alloc(97);
  balance.set([1, 0, 1]);
  const receive = commandId => game.emit('frame', { commandId, payload: balance });

  const buying = sessions.inventoryOperation('tester', 'buy', { itemId: 1220100 });
  receive(0x2eeb);
  receive(0x2eea);
  await assert.rejects(sessions.inventoryOperation('tester', 'open-shop'), { code: 'BUSY' });
  assert.deepEqual(sent, [0x2b02]);
  receive(0x2eeb);
  await buying;
  const opening = sessions.inventoryOperation('tester', 'open-shop');
  assert.deepEqual(sent, [0x2b02, 0x2b51]);
  receive(0x2eeb);
  await opening;
});

test('coin purchase waits for both staged balance frames but rejects on a single error', async () => {
  const game = new GameConnection();
  Object.assign(game, { username: 'Tester', character: { name: 'Pilot' } });
  game.send = command => assert.equal(command, 0x2b04);
  const balance = Buffer.alloc(97);
  balance.set([1, 0, 1]);
  const emitBalance = payload => {
    const frame = { commandId: 0x2eec, payload };
    game.consume(frame);
    game.emit('frame', frame);
  };

  const purchase = game.buyCoinItem(7410000);
  emitBalance(balance);
  assert.equal(game.listenerCount('frame'), 1);
  emitBalance(balance);
  await purchase;
  assert.equal(game.listenerCount('frame'), 0);

  const rejected = game.buyCoinItem(7410000);
  const error = Buffer.alloc(97, 0xcc);
  error.set([0, 0x41]);
  emitBalance(error);
  await assert.rejects(rejected, { code: 'INVENTORY_REJECTED' });
  assert.equal(game.listenerCount('frame'), 0);
});

test('shop gift returns updated balances and keeps inventory actions blocked until then', async t => {
  const sessions = new ClientSessions();
  t.after(() => sessions.close());
  const game = new GameConnection();
  Object.assign(game, { connected: true, ready: true, username: 'Tester', character: { name: 'Pilot', gigas: 100 }, coins: 50 });
  sessions.sessions.set('tester', { token: 'tester', username: 'Tester', game, touched: Date.now() });
  game.send = command => assert.equal(command, 0x2b66);
  const receive = (commandId, payload) => {
    const frame = { commandId, payload };
    game.consume(frame);
    game.emit('frame', frame);
  };

  const input = { recipient: 'Ally', title: 'Gift', itemId: 1210100 };
  const gifting = sessions.giftOperation('tester', 'shop', input);
  receive(0x2f4b, Buffer.from([1, 0]));
  const balance = Buffer.alloc(97);
  balance.set([1, 0, 1]);
  balance.writeUInt32LE(80, 93);
  receive(0x2eeb, balance);
  await assert.rejects(sessions.inventoryOperation('tester', 'open-shop'), { code: 'BUSY' });
  const coins = Buffer.alloc(22);
  coins[0] = 1;
  coins.writeUInt32LE(30, 2);
  receive(0x2f37, coins);
  const result = await gifting;
  assert.equal(result.game.character.gigas, 80);
  assert.equal(result.game.coins, 30);

  const rejected = sessions.giftOperation('tester', 'shop', input);
  receive(0x2f4b, Buffer.from([0, 0x41]));
  await assert.rejects(rejected, { code: 'GIFT_REJECTED', message: 'Insufficient balance to gift item.' });
});

test('a padded EA2E refusal ends the Gigas request without overwriting the balance',async()=>{
  const game=new GameConnection();
  Object.assign(game,{connected:true,username:'tester',character:{name:'Hero',gigas:489}});
  game.socket={write(){
    const payload=Buffer.alloc(97,0xcc);
    payload[0]=0;payload[1]=0x41;
    const [reply]=game.decoder.push(encodeFrame(INVENTORY_FRAME.BALANCE_BUY,payload));
    game.consume(reply);game.emit('frame',reply);
  }};
  await assert.rejects(game.buyItem(4010003),{code:'INVENTORY_REJECTED',message:'You do not have enough Gigas.'});
  assert.equal(game.inventoryState().gigas,489);
  assert.equal(game.listenerCount('frame'),0);
});

import {coinBuyRequest} from '../server/native-inventory.mjs';
test('4e8480 2b04 coin buy (44 B) and 4fa6c0 2b35 pack unequip (21 B), REA1838-1839',()=>{
  const p=coinBuyRequest(7,'player','Bot1',7410000);
  assert.equal(p.length,44);assert.equal(p.readUInt16LE(0),7);assert.equal(p.subarray(2,6).toString('latin1'),'Bot1');
  assert.equal(p.subarray(17,24).toString('latin1'),'Hplayer');assert.equal(p.readUInt32LE(40),7410000);
  assert.equal(INVENTORY_COMMAND.COIN_BUY,0x2b04);
  const u=unequipRequest('pack',7,'player','Bot1',3);
  assert.equal(u.command,0x2b35);assert.equal(u.payload.length,21);assert.equal(u.payload.readUInt32LE(2),3);assert.equal(u.payload.subarray(6,10).toString('latin1'),'Bot1');
});
