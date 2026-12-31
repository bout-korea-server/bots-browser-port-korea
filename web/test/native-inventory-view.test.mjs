import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {indexItems,shopTabs,shopEntries,buyCheck,sellCheck,equippedRows,SHOP_MESSAGE} from '../src/native-inventory-view.js';

const catalog=JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json',import.meta.url),'utf8'));
const items=indexItems(catalog);

test('shop layout from shop.bin drives tabs and entries',()=>{
  const tabs=shopTabs(catalog);
  assert.deepEqual(tabs.map(t=>t.tab),[1,2,3,4,5]);
  const first=shopEntries(catalog,1,1);
  assert.equal(first[0].name,'AllStars');
  for(const entry of first)for(const id of entry.itemIds)assert.ok(items.has(id));
});

test('4e8330/5305a0 pre-checks read item.bin +0x25, +0x32 and +0x34',()=>{
  const hammer=items.get(1120100);
  assert.equal(buyCheck(hammer,hammer.buyGigas-1).message,SHOP_MESSAGE.NO_GIGAS);
  assert.deepEqual(buyCheck(hammer,hammer.buyGigas),{ok:true});
  assert.equal(buyCheck({...hammer,unknown50:0},1e9).message,SHOP_MESSAGE.NOT_FOR_SALE);
  assert.deepEqual(sellCheck(hammer),{ok:true});
  assert.equal(sellCheck({...hammer,unknown52:0}).message,SHOP_MESSAGE.NOT_SELLABLE);
  assert.equal(sellCheck(undefined).message,SHOP_MESSAGE.SELL_NOTHING);
});

test('equipped rows name items from the catalogue',()=>{
  const rows=equippedRows({parts:{head:0,body:1120100,arm:0},gear:{minibot:0}},items);
  const body=rows.find(r=>r.slot==='body');
  assert.equal(body.name,items.get(1120100).name);assert.equal(body.index,1);
});

import {shopPage,shopPageCount,clampShopPage,shopOptions,priceOf,coinBuyCheck,previewParts,previewPartMaterialModes,partModelNumber,itemIcon,itemIconAtlas,myInfoTooltipTexture,tooltipRect,NATIVE_PANEL,SHOP_PAGE_ENTRIES,INVENTORY_TAB_GROUP} from '../src/native-inventory-view.js';
const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));

test('422950 preview record: model (id % 10000) / 10, coin head overrides the head (REA1836)',()=>{
  assert.equal(partModelNumber(1110100),10);assert.equal(partModelNumber(1110205),20);assert.equal(partModelNumber(0),0);
  assert.deepEqual(previewParts({parts:{head:1110200,body:0,arm:0},coin:{headCoin:0}},1),{head:'hs_020_head',body:'hs_000_body',arm:'hs_000_arm'});
  assert.deepEqual(previewParts([1210100,0,0],2),{head:'az_010_head',body:'az_000_body',arm:'az_000_arm'});
  assert.equal(previewParts({parts:{head:1110100},coin:{headCoin:7410300}},1).head,'hs_030_head');
  for(const part of Object.values(previewParts({parts:{head:1110100}},1)))
    assert.ok(fs.existsSync(new URL(`../../assets/meshes/data--models--${part}.json`,import.meta.url)),part+' exported');
});

test('preview material modes use full equipped item IDs independently of the mesh',()=>{
  assert.deepEqual(previewPartMaterialModes([1310403,1320404,1330405],items),{head:0,body:3,arm:2});
  const equip={parts:{head:1310405,body:1320404,arm:1330405},coin:{headCoin:7410300}};
  assert.deepEqual(previewPartMaterialModes(equip,items),{head:2,body:3,arm:2});
  assert.equal(previewParts(equip,3).head,'gr_030_head');
  assert.deepEqual(previewParts([1310400,1320400,1330400],3),previewParts([1310405,1320404,1330405],3));
  assert.deepEqual(previewPartMaterialModes(null,items),{head:0,body:0,arm:0});
});

test('shop paging: 8 ui_413 cells per page, at most 10 page digits',()=>{
  const entries=shopEntries(catalog,2,1);assert.ok(entries.length>SHOP_PAGE_ENTRIES);
  assert.equal(shopPage(entries,0).length,SHOP_PAGE_ENTRIES);assert.equal(shopPageCount(entries),Math.min(10,Math.ceil(entries.length/8)));
  assert.equal(clampShopPage(99,entries),shopPageCount(entries)-1);assert.equal(clampShopPage(-1,entries),0);
  assert.equal(shopPageCount([]),1);assert.deepEqual(shopPage([],3),[]);
  assert.equal(manifest.layouts.shop.sections['Shop Item Slot'].length,SHOP_PAGE_ENTRIES);
  assert.ok(shopOptions(entries[0],items).length>=1);
});

test('4e8480 coin pre-checks: 0xc8 below buyCoins, 0x1cc when +0x32 is zero, unknown balance defers to the server',()=>{
  const coin={id:7410000,buyGigas:0,buyCoins:50,unknown50:1};
  assert.deepEqual(coinBuyCheck(coin,10),{ok:false,message:0xc8});
  assert.deepEqual(coinBuyCheck(coin,null),{ok:true});
  assert.deepEqual(coinBuyCheck({...coin,unknown50:0},100),{ok:false,message:0x1cc});
  assert.equal(priceOf(coin).currency,'coins');assert.equal(priceOf(items.get(1110100)).currency,'gigas');
});

test('item icons: byte 134 cell in the category slot atlas (8x8, 64 px)',()=>{
  assert.deepEqual(itemIcon(items.get(1110100)),{atlas:'data/ui/slot_hs_head.dds',x:0,y:0,size:64});
  const santa=[...items.values()].find(i=>i.name==='SantaHelmet'&&Math.trunc(i.id/100000)%10===1);
  assert.deepEqual(itemIcon(santa),{atlas:'data/ui/slot_hs_head.dds',x:3*64,y:5*64,size:64});
  for(const id of [1110100,1210100,1310100,3011100,3021100,3031100,3041108,3050100,3060100,4010001,4040208,4050100,7410000,8010000])
    assert.ok(manifest.images[itemIconAtlas(id)],'atlas for '+id);
});

test('native panel art exists in the manifest at the registered sizes',()=>{
  const tex=[NATIVE_PANEL.myinfoBackground,NATIVE_PANEL.shopBackground,NATIVE_PANEL.inventoryTabs,NATIVE_PANEL.specialSubTabs,NATIVE_PANEL.shopTabs,NATIVE_PANEL.shopEmpty,NATIVE_PANEL.buyOption].map(x=>x.texture)
    .concat(NATIVE_PANEL.inventoryPanels.textures,NATIVE_PANEL.specialPanels,NATIVE_PANEL.shopSubTabs.textures);
  for(const t of tex)assert.ok(manifest.images[t],t);
  assert.equal(manifest.images['data/ui/ui_412.tga'].height/5,41);
  NATIVE_PANEL.shopSubTabs.textures.forEach((t,i)=>assert.equal(manifest.images[t].height/NATIVE_PANEL.shopSubTabs.rows[i],30,'sub-tab rows 48..77'));
  const sub=['Shop Sub Recommend','Shop Sub Parts','Shop Sub Acce','Shop Sub Pack','Shop Sub Special'].map(s=>manifest.layouts.shop.sections[s].length);
  assert.deepEqual(sub,NATIVE_PANEL.shopSubTabs.rows,'52b840 frame counts match the sct sub tabs');
  assert.deepEqual(INVENTORY_TAB_GROUP,['parts','gear','pack']);
});

test('51acf0 tooltips: 13 ui_myinfo Tooltip_* rects, bottom-left at the cursor',()=>{
  const specs=manifest.layouts.myinfo.sections['Main Button'].filter(s=>s.name.startsWith('Tooltip_'));
  assert.equal(specs.length,13);for(const s of specs)assert.ok(manifest.images[myInfoTooltipTexture(s.name)],s.name);
  assert.deepEqual(tooltipRect(100,200,148,28),[100,172,248,200]);
});
