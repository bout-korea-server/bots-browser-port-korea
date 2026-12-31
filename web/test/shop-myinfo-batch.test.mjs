import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {indexItems,itemIcon,itemIconAtlas,tryOnEquipment,optionLabel,buyPriceText,BUY_OPTION_SELECT_RECT,BUY_CONFIRM_PRICE_RECT,itemStatLines,itemTerm,shopOptions,shopEntries,MYINFO_STATS,myInfoStatText,INVENTORY_PREVIEW_SLOT,INVENTORY_PREVIEW_ANGLE,SHOP_PAGER_RECT,previewParts} from '../src/native-inventory-view.js';
import {NATIVE_PREVIEW_SLOTS} from '../src/native-preview-camera.js';
import {decodeCoinBalance,stashRequest,decodeStashReply,decodeStash,deleteBotRequest,STASH_COMMAND,STASH_SHEET,DELETE_BOT_COMMAND} from '../server/native-inventory.mjs';
import {decodeCharacter,GameConnection} from '../server/client-session.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json',import.meta.url),'utf8'));
const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
const items=indexItems(catalog);

test('4fea00 atlas: the part digit picks head/body/arm and every bot has its own atlas',()=>{
  assert.equal(itemIconAtlas(1110100),'data/ui/slot_hs_head.dds');
  assert.equal(itemIconAtlas(1120100),'data/ui/slot_hs_body.dds');
  assert.equal(itemIconAtlas(1130100),'data/ui/slot_hs_arm.dds');
  assert.equal(itemIconAtlas(1230100),'data/ui/slot_az_arm.dds');
  assert.equal(itemIconAtlas(1320100),'data/ui/slot_gr_body.dds');
  assert.equal(itemIconAtlas(4010001),'data/ui/slot_skill2pk.dds','pack container starts with skill2pk');
  assert.equal(itemIconAtlas(4020001),'data/ui/slot_skill1pk.dds');
  assert.equal(itemIconAtlas(9020000),'data/ui/slot_cash_mini.dds');
  assert.equal(itemIconAtlas(9070000),'data/ui/slot_cash_flag1.dds');
  assert.equal(itemIconAtlas(9080000),null,'4fea00 draws nothing for 9/8');
});

test('every catalogue item outside 9/8 resolves to an exported atlas; parts never share the head atlas',()=>{
  for(const item of items.values()){
    const category=Math.trunc(item.id/1000000),sub=Math.trunc(item.id/10000)%10;
    if(category===9&&sub===8)continue;
    const icon=itemIcon(item);assert.ok(icon&&manifest.images[icon.atlas],`${item.id} ${item.name}`);
    if(category===1)assert.ok(icon.atlas.endsWith(`_${['head','body','arm'][sub-1]}.dds`),String(item.id));
  }
});

test('CShop try-on replaces the matching preview slot',()=>{
  const eq={parts:{head:1110100,body:1120100,arm:1130100},gear:{minibot:0,gun:0},pack:{},coin:{headCoin:0,minibotCoin:0}};
  assert.equal(previewParts(tryOnEquipment(eq,{id:1130200},1),1).arm,'hs_020_arm');
  assert.equal(tryOnEquipment(eq,{id:1230200},1),null,'another bot part is not worn');
  assert.equal(tryOnEquipment(eq,{id:4040500},1),null,'transformation pack is not worn as preview');
  assert.equal(tryOnEquipment(eq,{id:4052100},1),null,'mercenary pack is not worn as preview');
  assert.equal(tryOnEquipment(eq,{id:4010020},1),null,'skill pack is not worn as preview');
  assert.equal(tryOnEquipment(eq,{id:5010200},1),null,'special item is not worn as preview');
  assert.equal(tryOnEquipment(eq,{id:7415801},1).coin.headCoin,7415801);
  assert.equal(tryOnEquipment(eq,{id:8014201},1).coin.minibotCoin,8014201);
  assert.equal(tryOnEquipment(eq,{id:3020100},1).gear.gun,3020100);
  const chained=tryOnEquipment(tryOnEquipment(eq,{id:1110200},1),{id:3044000},1);
  assert.equal(chained.parts.head,1110200);
  assert.equal(chained.gear.wing,3044000);
  assert.equal(eq.parts.arm,1130100,'the sheet itself is untouched');
});

test('buy picker uses native duration and benefit labels with price in its separate box',()=>{
  const entry=catalog.shop.entries.find(e=>e.name==='AllStars'),options=shopOptions(entry,items);
  const text=id=>manifest.strings[id];
  const labels=options.map(item=>optionLabel(item,text));
  assert.match(labels[0],/^\(7Days\)/);
  assert.match(labels.at(-1),/^\(1Years\)/);
  assert.equal(optionLabel({unknown55:0,stats:{hpp:66}},text),'(Permanance), HP +66');
  assert.equal(buyPriceText(options[0],text),'120 Coins');
  assert.equal(buyPriceText(options[0],text,true),'120 coins are needed.');
  assert.equal(buyPriceText(items.get(1120100),text,true),'Price: 490 Gigas. Click OK to buy.');
  const sctUrl=new URL('../../Bots/script/dropdownlist.sct',import.meta.url);
  if(fs.existsSync(sctUrl)){
    const strings=fs.readFileSync(sctUrl,'latin1');
    assert.match(strings,/223\s+227\s+559\s+246\s+560\s+226\s+580\s+246/);
  }
  assert.deepEqual(BUY_OPTION_SELECT_RECT,[223,227,580,246]);
  assert.deepEqual(BUY_CONFIRM_PRICE_RECT,[315,305,585,375]);
  const client=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  const picker=client.slice(client.indexOf('function openBuyOption'),client.indexOf('async function renderShop'));
  assert.match(picker,/confirmPurchase\(selection,rerender\)/);
  assert.match(picker,/selectBox\('20\. 상점 - 맞춰사기',choices,null/);
  assert.doesNotMatch(picker,/new Option/);
  assert.doesNotMatch(picker,/description|buy-stats|inventory-buy/);
  assert.equal(itemTerm({days:0}),'Permanent');
  assert.deepEqual(itemStatLines(items.get(1110100)),['HP +66']);
  assert.ok(shopEntries(catalog,1,1).length);
});

test('CMyInfo 519900..51a0e6 coordinates include trans speed, luck and bot stract (0 shown)',()=>{
  const keys=Object.fromEntries(MYINFO_STATS.map(s=>[s.key,[s.x,s.y]]));
  assert.deepEqual(keys.transSpeed,[345,337]);assert.deepEqual(keys.luck,[345,397]);assert.deepEqual(keys.botStract,[65,511]);assert.deepEqual(keys.rangeAttack,[345,264]);
  assert.equal(myInfoStatText({},'luck'),'0');assert.equal(myInfoStatText({},'botStract'),'0');
  assert.equal(myInfoStatText({attackMin:3,attackMax:9},'attack'),'3 ~ 9');
  const sheet=Buffer.alloc(1374);sheet.writeUInt16LE(1,0);sheet.write('Tester',2,'latin1');sheet.writeInt16LE(7,51);sheet.writeInt16LE(4,53);sheet.writeInt16LE(2,55);sheet.writeUInt32LE(5,57);
  sheet[STASH_SHEET.count]=2;sheet.writeUInt32LE(1110100,STASH_SHEET.cells+(10+3)*9);
  const c=decodeCharacter(sheet);
  assert.deepEqual([c.transSpeed,c.rangeAttack,c.luck,c.botStract],[7,4,2,5]);
  assert.equal(c.stash.count,2);assert.equal(c.stash.tabs[1][3],1110100);
});

test('My Info displays the Acclaim model names from strings 330 through 332',()=>{
  const names=[1,2,3].map(type=>myInfoStatText({type},'botModel'));
  assert.deepEqual(names,['Patch','Surge','Ram']);
  assert.deepEqual(names,[330,331,332].map(id=>manifest.strings[id]));
  assert.deepEqual(MYINFO_STATS.find(({key})=>key==='botModel'),{key:'botModel',x:293,y:54,color:'#ffffff'});
});

test('4f4c80 previews on camera slot 3 inside the ui_700/ui_400 well',()=>{
  assert.equal(INVENTORY_PREVIEW_SLOT,3);assert.ok(Math.abs(INVENTORY_PREVIEW_ANGLE+Math.PI/6)<1e-9);
  assert.deepEqual({...NATIVE_PREVIEW_SLOTS[3].rect},{left:492,top:57,right:703,bottom:305});
  assert.deepEqual(SHOP_PAGER_RECT,[173,505,230,525]);
});

test('372F coins, stash 2b68/2b69 and delete 2afb layouts',()=>{
  assert.equal(decodeCoinBalance(Buffer.from([1,0,0x2c,1,0,0,...Array(16).fill(0)])),300);
  assert.equal(decodeCoinBalance(Buffer.from([0,5])),null);
  const put=stashRequest(STASH_COMMAND.PUT_IN,7,'andrew',4,1);
  assert.equal(put.length,27);assert.equal(put.readUInt16LE(0),7);assert.equal(put.toString('latin1',2,9),'Handrew');assert.deepEqual([put[25],put[26]],[4,1]);
  assert.throws(()=>stashRequest(STASH_COMMAND.TAKE_OUT,7,'andrew',10,0));
  const reply=Buffer.alloc(184);reply[0]=1;reply[2]=2;reply.writeUInt32LE(1120100,3+2*9);reply[0x5d]=1;reply.writeUInt32LE(1110100,0x5e+9);
  const r=decodeStashReply(reply);assert.equal(r.inventory[2],1120100);assert.equal(r.tab,1);assert.equal(r.cells[1],1110100);
  assert.deepEqual(decodeStashReply(Buffer.from([0,0x61])),{ok:false,code:0x61});
  assert.equal(decodeStash(Buffer.alloc(10)),null);
  const del=deleteBotRequest(7,'andrew','Tester');assert.equal(del.length,40);assert.equal(del.toString('latin1',25,31),'Tester');assert.equal(DELETE_BOT_COMMAND,0x2afb);
});

test('GameConnection keeps the 372F coin balance and applies stash replies',async()=>{
  const g=new GameConnection();g.character={name:'Tester',type:1,stash:{count:1,tabs:Array.from({length:5},()=>Array(10).fill(0))}};g.username='andrew';g.clientNumber=3;
  g.consumeInventory(0x2f37,Buffer.from([1,0,0x10,0x27,0,0,...Array(16).fill(0)]));
  assert.equal(g.inventoryState().coins,10000);
  const reply=Buffer.alloc(184);reply[0]=1;reply[0x5d]=0;reply.writeUInt32LE(1110100,0x5e);
  const sent=[];g.request=async(command,payload,expected)=>{sent.push({command,length:payload.length,expected});return {payload:reply};};
  const s=await g.stashMove('put',0,0);
  assert.deepEqual(sent,[{command:0x2b68,length:27,expected:0x2f4d}]);
  assert.equal(g.character.stash.tabs[0][0],1110100);assert.equal(s.inventory[0],0);
});
