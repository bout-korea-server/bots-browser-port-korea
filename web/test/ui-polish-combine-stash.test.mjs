import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  indexItems,
  itemTooltipSections,
  equippedTooltipSections,
  itemHoverText,
  itemDurationText,
  slotUpgradeBadge,
  slotDurationLabel,
  shopCellMarker,
  shopEntries,
  canAddToCombine,
  combinePreviewResult,
  COMBINATION_COUPON_ID,
  TRANSFORM_COUPON_ID,
  COMBINE_MESSAGE,
  TRANSFORM_MESSAGE,
  SHOP_PARTS_DROPDOWN,
  defaultTransformTarget,
  transformPartId,
  transformPreviewEquipment,
  STASH_ITEM_ID,
  STASH_MAX_TABS,
  STASH_MESSAGE
} from '../src/native-inventory-view.js';
import {
  STASH_BUY_COMMAND,
  STASH_BUY_FRAME,
  COMBINE_COMMAND,
  COMBINE_FRAME,
  TRANSFORM_COMMAND,
  TRANSFORM_FRAME,
  buyStashRequest,
  decodeBuyStashReply,
  combineRequest,
  decodeCombineReply,
  decodeEquipmentMeta,
  transformRequest,
  decodeTransformReply
} from '../server/native-inventory.mjs';
import {GameConnection} from '../server/client-session.mjs';

const catalog=JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json',import.meta.url),'utf8'));
const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
const client=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
const viewSource=fs.readFileSync(new URL('../src/native-inventory-view.js',import.meta.url),'utf8');
const items=indexItems(catalog);

test('manifest strings and UI replace legacy Money Points with native Coins from string.bin',()=>{
  for(const [id,value] of Object.entries(manifest.strings)){
    assert.doesNotMatch(value,/money points/i,`manifest string ${id}`);
  }
  assert.doesNotMatch(viewSource,/money points/i);
  assert.doesNotMatch(client,/money points/i);
  assert.equal(manifest.strings[309],'<br>Price: %d Coins');
  assert.equal(manifest.strings[379],'%d Coins');
  assert.equal(manifest.strings[384],'You have no stash.\\nDo you want to add a stash? (price : %d Coins.)');
  assert.equal(manifest.strings[516],'%s Item is succesfully combined. Please check inventory.');
});

test('tooltip layout matches 5336c0/4ffd50 section order, blank gaps, Duration, and red Limited flags',()=>{
  const allStars=items.get(3070401);
  assert.ok(allStars);
  const secs=itemTooltipSections(allStars);
  assert.deepEqual(secs.slice(0,11),[
    {text:allStars.name,color:'#00ff00'},
    {text:'',blank:true},
    {text:'BOT Type: Any',color:'#9b9b9b'},
    {text:'Item Type: 1st Flag',color:'#9b9b9b'},
    {text:`Price: ${allStars.buyCoins} Coins`,color:'#9b9b9b'},
    {text:`Req. Level: ${allStars.level}`,color:'#9b9b9b'},
    {text:'Duration: 7 Days',color:'#ffc600'},
    {text:'',blank:true},
    {text:'Limited:',color:'#ff0000'},
    {text:'Cannot be gifted after purchase.',color:'#ff0000'},
    {text:'Cannot be traded.',color:'#ff0000'}
  ]);
  const gifted=items.get(1121103);
  const gSecs=itemTooltipSections(gifted);
  const limIdx=gSecs.findIndex(s=>s.text==='Limited:');
  assert.ok(limIdx>0&&gSecs[limIdx-1].blank,'blank row before Limited:');
  assert.deepEqual(gSecs[limIdx+1],{text:'Cannot be traded.',color:'#ff0000'});
  const benefitIdx=gSecs.findIndex(s=>s.text==='Benefit:');
  assert.ok(benefitIdx>limIdx&&gSecs[benefitIdx-1].blank,'blank row before Benefit:');
  const descIdx=gSecs.findIndex(s=>s.color==='#ffffff');
  assert.ok(descIdx>benefitIdx&&gSecs[descIdx-1].blank,'blank row before Description:');
  assert.equal(itemDurationText({unknown55:1,days:395}),'Duration: 1 Years 30 Days');
  assert.equal(itemDurationText({unknown55:2,days:5}),'Duration: 5 times');
  assert.equal(itemDurationText({unknown55:3,days:10}),'Duration: 10 games');
  assert.equal(itemDurationText(items.get(1120100)),'');
});

test('dual tooltip stacks standard head/minibot first, one blank row, then overlaid coin item',()=>{
  const baseHead=items.get(1110100);
  const coinHead=[...items.values()].find(i=>Math.trunc(i.id/1000000)===7&&i.unknown55===1&&i.buyCoins>0)??items.get(7410000);
  const baseMini=items.get(3010100);
  const coinMini=items.get(8010000);
  const headDual=equippedTooltipSections([baseHead,coinHead]);
  const firstLen=itemTooltipSections(baseHead).length;
  assert.deepEqual(headDual[firstLen],{text:'',blank:true});
  assert.deepEqual(headDual[firstLen+1],{text:coinHead.name,color:'#00ff00'});
  const miniDual=equippedTooltipSections([baseMini,coinMini]);
  const miniLen=itemTooltipSections(baseMini).length;
  assert.deepEqual(miniDual[miniLen],{text:'',blank:true});
  assert.deepEqual(miniDual[miniLen+1],{text:coinMini.name,color:'#00ff00'});
  const hover=itemHoverText([baseHead,coinHead]);
  assert.ok(hover.includes(`\n\n${coinHead.name}\n\n`));
  assert.match(client,/const coin=i===0&&COIN_OVERLAY\[group\]\?eq\?\.coin\?\.\[COIN_OVERLAY\[group\]\]\?\?0:0,id=coin\|\|baseId,item=cat\.items\.get\(id\),baseItem=coin&&baseId\?cat\.items\.get\(baseId\):null;/);
  assert.match(client,/if\(id\)itemHover\(b,item,baseItem\);/);
});

test('4ff500 +N upgrade badge and Combination Coupon rules, wire frames and UI gating',async()=>{
  const plus1=items.get(1110101),plus5=items.get(1110105),base=items.get(1110100);
  assert.equal(slotUpgradeBadge(base),'');
  assert.equal(slotUpgradeBadge(plus1),'+1');
  assert.equal(shopCellMarker(plus5),'+5');
  assert.equal(slotUpgradeBadge(items.get(7410000)),'');
  assert.equal(slotUpgradeBadge({...plus1,unknown55:1}),'');
  assert.ok((plus1.stats.crit??0)>(base.stats.crit??0));
  assert.deepEqual(canAddToCombine(base),{ok:true});
  assert.deepEqual(canAddToCombine(plus5),{ok:false,message:COMBINE_MESSAGE.MAX_UPGRADE});
  assert.deepEqual(canAddToCombine(items.get(3010100)),{ok:false,message:COMBINE_MESSAGE.ONLY_SAME_TYPE});
  const inv=[COMBINATION_COUPON_ID,1110100,1110100,1110100,1110200,0,0,0,0,0];
  assert.deepEqual(combinePreviewResult(items,inv,0,[1,2]).message,COMBINE_MESSAGE.INSUFFICIENT_PARTS);
  assert.deepEqual(combinePreviewResult(items,inv,0,[1,2,4]).message,COMBINE_MESSAGE.DIFF_PARTS);
  const ok=combinePreviewResult(items,inv,0,[1,2,3]);
  assert.equal(ok.ok,true);
  assert.equal(ok.targetItem.id,1110101);
  const req=combineRequest(9,0,[1,2,3]);
  assert.deepEqual([...req],[9,0,0,1,2,3]);
  const reply=Buffer.alloc(93);reply[0]=1;reply[2]=2;reply.writeUInt32LE(1110101,3);
  const dec=decodeCombineReply(reply);
  assert.equal(dec.ok,true);
  assert.equal(dec.inventory[0],1110101);
  assert.equal(dec.inventory[1],0);
  assert.deepEqual(decodeCombineReply(Buffer.from([0,0x60])),{ok:false,code:0x60});

  const g=new GameConnection();g.character={name:'Tester',type:1};g.username='andrew';g.clientNumber=9;
  const sent=[];g.request=async(command,payload,expected)=>{sent.push({command,payload:[...payload],expected});return {payload:reply};};
  const state=await g.combineItems(0,[1,2,3]);
  assert.deepEqual(sent,[{command:COMBINE_COMMAND,payload:[9,0,0,1,2,3],expected:COMBINE_FRAME}]);
  assert.equal(state.inventory[0],1110101);
  assert.match(client,/combineActive=!stashOpen&&inventoryTab===3&&specialSub===0&&list\.includes\(COMBINATION_COUPON_ID\)/);
  assert.match(client,/request\('inventory-combine',\{couponSlot,slots\}\)/);
});

test('5363c0 Additional Stash buy packet, bridge routing and confirmBuyStash UI',async()=>{
  assert.equal(STASH_ITEM_ID,5010300);
  assert.equal(STASH_MAX_TABS,5);
  const req=buyStashRequest(7,'andrew',STASH_ITEM_ID);
  assert.equal(req.length,29);
  assert.equal(req.readUInt16LE(0),7);
  assert.equal(req.toString('latin1',2,9),'Handrew');
  assert.equal(req.readUInt32LE(25),STASH_ITEM_ID);
  assert.deepEqual(decodeBuyStashReply(Buffer.from([1,0,3])),{ok:true,count:3});
  assert.deepEqual(decodeBuyStashReply(Buffer.from([0,0x41])),{ok:false,code:0x41});

  const g=new GameConnection();
  g.character={name:'Tester',type:1,stash:{count:1,tabs:Array.from({length:5},()=>Array(10).fill(0))}};
  g.username='andrew';g.clientNumber=7;g.coins=500;
  const sent=[];
  g.send=(command,payload)=>sent.push({command,length:payload.length});
  const receive=(commandId,payload)=>{
    const frame={commandId,payload};
    g.consume(frame);
    g.emit('frame',frame);
  };
  const purchase=g.buyCoinItem(STASH_ITEM_ID);
  receive(STASH_BUY_FRAME,Buffer.from([1,0,2]));
  await Promise.resolve();
  assert.equal(g.character.stash.count,1);
  assert.equal(g.listenerCount('frame'),1);
  receive(0x2f37,Buffer.from([1,0,220,0,0,0,...Array(16).fill(0)]));
  await purchase;
  assert.deepEqual(sent,[{command:STASH_BUY_COMMAND,length:29}]);
  assert.equal(g.character.stash.count,2);
  assert.equal(g.inventoryState().coins,220);
  const refused=g.buyCoinItem(STASH_ITEM_ID);
  receive(STASH_BUY_FRAME,Buffer.from([0,0x41]));
  await assert.rejects(refused,{code:'INVENTORY_REJECTED'});
  assert.equal(g.character.stash.count,2);
  assert.match(client,/row\('stash','Stash Buy Menu Button',name\)/);
  assert.match(client,/request\('inventory-stash-buy',\{itemId:STASH_ITEM_ID\}\)/);
  assert.match(client,/STASH_MESSAGE\.BUY_PROMPT/);
});

test('4ff500 slotDurationLabel formats hours, years/days, times, games, and Not Used with ui_722',()=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
  const t=id=>manifest.strings[String(id)]??'';
  assert.equal(slotDurationLabel({flag:0,days:99},t),'');
  assert.equal(slotDurationLabel({flag:1,days:12},t),'12Hours');
  assert.equal(slotDurationLabel({flag:1,days:72},t),'3Days');
  assert.equal(slotDurationLabel({flag:1,days:(365+3)*24},t),'1Years 3Days');
  assert.equal(slotDurationLabel({flag:2,days:10},t),'10Times');
  assert.equal(slotDurationLabel({flag:3,days:20},t),'20Games');
  assert.equal(slotDurationLabel({flag:4,days:168},t),' Not Used');
  const s=Buffer.alloc(1374);
  s.writeUInt32LE(3022101,441+7*9);s.writeUInt32LE(19,441+7*9+4);s[441+7*9+8]=3;
  const meta=decodeEquipmentMeta(s);
  assert.deepEqual(meta.gear.flag2,{id:3022101,days:19,flag:3});
  assert.match(client,/image\('data\/ui\/ui_722\.tga',rect\[0\],rect\[1\]\+43,60,15,parent\)/);
  assert.match(client,/labelNode\.draw\(dur,rect\[0\]\+60,rect\[1\]\+46\)/);
});

test('4ff500 / 4ff2c0 slot selection draws ui_721 rounded frame and blocks empty cells',()=>{
  const css=fs.readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
  assert.doesNotMatch(css,/\.inventory-cell\.selected,\.equipped-slot\.selected\{border-color:#f0c040\}/);
  assert.match(css,/\.slot-select-frame\{[^}]*left:-1px;top:-1px;width:calc\(100% \+ 2px\);height:calc\(100% \+ 2px\)/);
  assert.match(client,/function selectFrame\(button\)[\s\S]*data\/ui\/ui_721\.tga[\s\S]*className:'slot-select-frame'/);
  assert.match(client,/disabled:!id/);
  assert.match(client,/cell\.onclick=\(\)=>\{if\(!id\)return;selectedCell=i;rerender\(\);\}/);
});

test('Transform-Coupon 5010200 preview, 0x2b72/0x2f57 wire, bridge transformBot, and Special subtab 1 UI',async()=>{
  assert.equal(TRANSFORM_COUPON_ID,5010200);
  assert.equal(defaultTransformTarget(1),2);
  assert.equal(defaultTransformTarget(2),3);
  assert.equal(defaultTransformTarget(3),1);
  assert.equal(transformPartId(1110101,2),1210101);
  assert.equal(transformPartId(1220100,3),1320100);
  const previewEq=transformPreviewEquipment({parts:{head:1110100,body:1120100,arm:1130100}},2,items);
  assert.deepEqual(previewEq.parts,{head:1210100,body:1220100,arm:1230100});
  const req=transformRequest(5,3,'HeroBot');
  assert.equal(req.length,21);
  assert.equal(req.readUInt16LE(0),5);
  assert.equal(req.readUInt32LE(2),3);
  assert.equal(req.subarray(6,13).toString('latin1'),'HeroBot');
  const reply=Buffer.alloc(124);
  reply[0]=1;reply.writeUInt16LE(3,2);reply[6]=2;
  reply.writeUInt32LE(1310100,97);reply.writeUInt32LE(1320100,97+9);reply.writeUInt32LE(1330100,97+18);
  const dec=decodeTransformReply(reply);
  assert.equal(dec.ok,true);
  assert.equal(dec.botType,3);
  assert.deepEqual(dec.parts,{head:1310100,body:1320100,arm:1330100});
  assert.deepEqual(decodeTransformReply(Buffer.from([0,0x60])),{ok:false,code:0x60});

  const g=new GameConnection();
  g.character={name:'HeroBot',type:1,equipment:[1110100,1120100,1130100]};
  g.equipment={parts:{head:1110100,body:1120100,arm:1130100},gear:{},pack:{},coin:{}};
  g.username='andrew';g.clientNumber=5;
  const sent=[];g.request=async(command,payload,expected)=>{sent.push({command,length:payload.length,expected});return {payload:reply};};
  const next=await g.transformBot(3);
  assert.deepEqual(sent,[{command:TRANSFORM_COMMAND,length:21,expected:TRANSFORM_FRAME}]);
  assert.equal(g.character.type,3);
  assert.deepEqual(next.equipment.parts,{head:1310100,body:1320100,arm:1330100});
  assert.match(client,/transformActive=!stashOpen&&inventoryTab===3&&specialSub===1&&list\.includes\(TRANSFORM_COUPON_ID\)/);
  assert.match(client,/request\('inventory-transform',\{targetType\}\)/);
});

test('Shop Parts dropdown 19 filters Parts entries by selected bot, shop.bin Stash string, and non-blocking room-map',()=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
  assert.ok(manifest.layouts.dropdownlist.sections[SHOP_PARTS_DROPDOWN]);
  assert.deepEqual([330,331,332].map(id=>manifest.strings[String(id)]),['Patch','Surge','Ram']);
  const patchParts=shopEntries(catalog,2,1,1),ramParts=shopEntries(catalog,2,1,3);
  assert.ok(patchParts.some(e=>Math.trunc(e.headIds[0]/100000)%10===1));
  assert.ok(ramParts.some(e=>Math.trunc(e.headIds[0]/100000)%10===3));
  assert.ok(!ramParts.some(e=>[1,2].includes(Math.trunc(e.headIds[0]/100000)%10)));
  const stashEntry=catalog.shop.entries.find(e=>e.headIds.includes(5010300));
  assert.equal(stashEntry.name,'AddStash');
  assert.equal(items.get(5010300).name,'Stash');
  assert.match(client,/if\(shopTab===2\)shopPartsBot=state\.game\?\.character\?\.type\?\?1/);
  assert.match(client,/selectBox\(SHOP_PARTS_DROPDOWN,choices,activePartsBot/);
  const roomFn=client.slice(client.indexOf('function renderRoom()'),client.indexOf('function updateRoom()'));
  assert.doesNotMatch(roomFn,/onChange:map=>action\(/);
  assert.match(roomFn,/request\('room-map',\{map:target\}\)/);
});

test('Transform-Coupon preview stacks above panel art in slot 10, switches bot stems cleanly, and shares preview caches',()=>{
  const css=fs.readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
  assert.match(css,/\.inventory-bot\{[^}]*z-index:2/);
  assert.match(client,/const slot=targetBot\?10:INVENTORY_PREVIEW_SLOT/);
  assert.match(client,/p\.model\.update\(options\)/);
  assert.match(client,/prewarmCharacterAssets\(/);
  const modelSrc=fs.readFileSync(new URL('../src/client-model.js',import.meta.url),'utf8');
  const cacheSrc=fs.readFileSync(new URL('../src/asset-cache.js',import.meta.url),'utf8');
  assert.match(modelSrc,/from '\.\/asset-cache\.js'/);
  assert.match(modelSrc,/loadSharedMesh/);
  assert.match(modelSrc,/loadSharedTextureTemplate/);
  assert.doesNotMatch(modelSrc,/const sharedMeshCache\s*=\s*new Map/);
  assert.doesNotMatch(modelSrc,/const sharedTextureTemplateCache\s*=\s*new Map/);
  assert.match(cacheSrc,/sharedMeshCache\s*=\s*new Map/);
  assert.match(cacheSrc,/sharedTextureTemplateCache\s*=\s*new Map/);
  assert.match(modelSrc,/if \(nextStem && nextStem !== stem\) \{ stem = nextStem; motionLoaded = false; \}/);
});
