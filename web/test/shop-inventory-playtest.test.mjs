import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {myInfoStatText,sellConfirmationText} from '../src/native-inventory-view.js';
import {indexItems,itemIcon,itemIconAtlas,iconColumns,ICON_COLUMNS_BY_ATLAS,shopEntries,shopOptions,shopCatalogSub,itemHoverText,itemTooltipSections,itemTooltipPosition,itemDurationText,shopCardRows,itemStatLines,equipLevelCheck,SHOP_CELL_ICON,SHOP_CELL_ICON_RECT,SHOP_CELL_NAME,SHOP_CELL_LVTAG,NATIVE_PANEL,MYINFO_REMOVE_RECT,SHOP_REMOVE_RECT,INVENTORY_MESSAGE_NO_REMOVE_SELECTION,INVENTORY_MESSAGE_LEVEL_LOW,INVENTORY_MESSAGE_PACK_LEVEL_LOW} from '../src/native-inventory-view.js';

const catalog=JSON.parse(readFileSync(new URL('../assets/ui/items.json',import.meta.url),'utf8'));
const manifest=JSON.parse(readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
const client=readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
const items=indexItems(catalog);

test('My Info pairs the staged channel’s per-level EXP with its actual level-up threshold',()=>{
  assert.equal(myInfoStatText({level:6,exp:635},'exp'),'635/820');
  assert.equal(myInfoStatText({level:5,exp:287},'exp'),'287/600');
});

test('Shop quotes the selected item and staged sale proceeds before its sell command',()=>{
  const item=items.get(1120100);
  assert.equal(sellConfirmationText(item,id=>manifest.strings[id]),
    `sell (${item.name}) for (${item.sellGigas}) Gigas to the store?`);
  const ui=sliceBetween(client,'function confirmSale','function confirmPurchase');
  assert.match(ui,/sellConfirmationText\(item,text\)/);
  assert.match(ui,/sprite\(spec\('Ok'\)[\s\S]*request\('inventory-sell',\{index,itemId:id\}\)/);
  assert.match(ui,/sprite\(spec\('Cancel'\),close/);
});

function sliceBetween(source,start,end){
  const from=source.indexOf(start);
  const to=source.indexOf(end,from+start.length);
  assert.ok(from>=0&&to>from,`${start} .. ${end}`);
  return source.slice(from,to);
}

test('RushII and Ion-WaveII use distinct slot_skill1pk cells on the 4-column grid',()=>{
  const rush=items.get(4020030),ion=items.get(4020020);
  assert.equal(rush.name,'RushII');
  assert.equal(ion.name,'Ion-WaveII');
  assert.equal(iconColumns(itemIconAtlas(rush.id)),4);
  const rushIcon=itemIcon(rush),ionIcon=itemIcon(ion);
  assert.equal(rushIcon.atlas,'data/ui/slot_skill1pk.dds');
  assert.equal(ionIcon.atlas,rushIcon.atlas);
  assert.deepEqual([rushIcon.x,rushIcon.y,rushIcon.size],[3*64,2*64,64]);
  assert.deepEqual([ionIcon.x,ionIcon.y,ionIcon.size],[2*64,2*64,64]);
  assert.notDeepEqual([rushIcon.x,rushIcon.y],[ionIcon.x,ionIcon.y]);
  const image=manifest.images[rushIcon.atlas];
  assert.ok(rushIcon.x+64<=image.width&&rushIcon.y+64<=image.height);
  assert.ok(ionIcon.x+64<=image.width&&ionIcon.y+64<=image.height);
});

test('each slot atlas uses its 4fddb0 column count and every cell stays on that sheet',()=>{
  const seen=new Set();
  for(const item of items.values()){
    const atlas=itemIconAtlas(item.id);
    if(!atlas)continue;
    const columns=iconColumns(atlas);
    assert.ok(columns>0,atlas);
    const icon=itemIcon(item);
    assert.equal(icon.x,(item.unknown134%columns)*64);
    assert.equal(icon.y,Math.trunc(item.unknown134/columns)*64);
    const image=manifest.images[atlas];
    assert.ok(image,atlas);
    assert.ok(icon.x+icon.size<=image.width&&icon.y+icon.size<=image.height,`${item.id} ${item.name} cell ${item.unknown134}`);
    seen.add(atlas.replace(/^data\/ui\//,'').replace(/\.dds$/,''));
  }
  for(const name of Object.keys(ICON_COLUMNS_BY_ATLAS))assert.ok(seen.has(name),name);
  const head=itemIcon(items.get(1110100));
  assert.equal(iconColumns(head.atlas),8);
  assert.equal(iconColumns('data/ui/slot_transpk.dds'),4);
  assert.equal(iconColumns('data/ui/slot_colections.dds'),2);
});

test('shop Parts follows the equipped bot; Acce/Pack/Special start with All and offset subTabs',()=>{
  assert.equal(shopCatalogSub(2,2,1),2);
  assert.equal(shopCatalogSub(2,2,2),5);
  assert.equal(shopCatalogSub(2,1,3),7);
  assert.equal(shopCatalogSub(1,2,3),2);
  assert.equal(shopCatalogSub(3,1,1),0,'Acce uiSub 1 = All');
  assert.equal(shopCatalogSub(3,8,1),7,'Acce uiSub 8 = Flags (catalog subTab 7)');
  assert.equal(shopCatalogSub(4,1,1),0,'Pack uiSub 1 = All');
  assert.equal(shopCatalogSub(4,2,1),1,'Pack uiSub 2 = Active (RushII/Ion-WaveII)');
  assert.equal(shopCatalogSub(4,6,1),5,'Pack uiSub 6 = Special (HP-Pack)');
  assert.equal(shopCatalogSub(5,2,1),1,'Special uiSub 2 = catalog subTab 1');
  const body=bot=>shopEntries(catalog,2,2,bot);
  assert.equal(Math.trunc(body(1)[0].itemIds[0]/100000)%10,1);
  assert.equal(Math.trunc(body(2)[0].itemIds[0]/100000)%10,2);
  assert.equal(Math.trunc(body(3)[0].itemIds[0]/100000)%10,3);
  assert.notEqual(body(1)[0].itemIds[0],body(2)[0].itemIds[0]);
  assert.equal(shopEntries(catalog,2,2)[0].itemIds[0],body(1)[0].itemIds[0]);
  const heads=bot=>shopEntries(catalog,2,1,bot).map(entry=>entry.itemIds[0]).join(',');
  assert.notEqual(heads(1),heads(2));
  assert.equal(shopEntries(catalog,1,1,3)[0].name,'AllStars');
  assert.equal(shopEntries(catalog,3,1,1).length,91);
  assert.ok(shopEntries(catalog,3,8,1).some(e=>e.name==='AllStars'));
  assert.equal(shopEntries(catalog,4,1,1).length,46);
  assert.ok(shopEntries(catalog,4,2,1).some(e=>e.name==='RushII'));
  assert.ok(shopEntries(catalog,4,6,1).some(e=>e.name==='HP-Pack'));
  assert.equal(shopEntries(catalog,5,2,1).length,5);
});

test('shop tab strip, sub-tabs, grid, pager and loadout controls keep the traced rects',()=>{
  assert.equal(NATIVE_PANEL.shopTabs.x,16);
  assert.equal(NATIVE_PANEL.shopTabs.y,15);
  assert.equal(NATIVE_PANEL.shopSubTabs.x,23);
  assert.equal(NATIVE_PANEL.shopSubTabs.y,48);
  assert.equal(NATIVE_PANEL.shopEmpty.y,79);
  assert.equal(NATIVE_PANEL.inventoryTabs.y,9);
  assert.deepEqual([NATIVE_PANEL.inventoryPanels.x,NATIVE_PANEL.inventoryPanels.y],[415,46]);
  assert.deepEqual(MYINFO_REMOVE_RECT,[563,307,633,328]);
  assert.deepEqual(SHOP_REMOVE_RECT,[609,307,679,329]);
  assert.equal(INVENTORY_MESSAGE_NO_REMOVE_SELECTION,0x9f);
  const shop=manifest.layouts.shop.sections;
  assert.deepEqual(shop['Shop Tab'].map(row=>row.rect),[[18,18,87,47],[90,18,157,47],[160,18,227,47],[230,18,297,47],[300,18,367,47]]);
  assert.deepEqual(shop['Shop Sub Parts'].map(row=>row.rect),[[23,48,64,77],[65,48,102,77],[103,48,137,77]]);
  assert.deepEqual(shop['Shop Item Slot'][0].rect,[31,86,197,182]);
  assert.deepEqual(shop['Shop Item Slot'][7].rect,[203,389,369,485]);
  assert.deepEqual(shop['Main Button'].find(row=>row.name==='ShopPagePrev').rect,[151,505,171,525]);
  assert.deepEqual(shop['Main Button'].find(row=>row.name==='ShopPageNext').rect,[231,505,251,525]);
  const inventory=manifest.layouts.inventory.sections;
  assert.deepEqual(inventory['Tab Button'].map(row=>row.rect),[[414,16,498,44],[499,16,583,44],[584,16,668,44],[669,16,754,44]]);
  assert.deepEqual(inventory['Parts Slot'][0].rect,[422,54,481,113]);
  const attach=inventory['Main Button'].find(row=>row.name==='AttachRemove');
  const pack=inventory['Main Button'].find(row=>row.name==='PackRemove');
  assert.deepEqual(attach.rect,MYINFO_REMOVE_RECT);
  assert.deepEqual(pack.rect,attach.rect);
  assert.deepEqual(attach.pieces,[1,4]);
  assert.equal(attach.texture,'data/ui/ui_705.tga');
  assert.equal(pack.texture,attach.texture);
  assert.deepEqual([manifest.images['data/ui/ui_705.tga'].width,manifest.images['data/ui/ui_705.tga'].height],[70,88]);
});

test('Restore is gated off the Special tab and Remove unequips the selected slot or warns 0x9f',()=>{
  const shop=sliceBetween(client,'async function renderShop','function renderLobby');
  assert.match(shop,/spec\.name==='ResetParts'&&inventoryTab!==3&&!stashOpen\)sprite/);
  assert.match(shop,/shopTryOn=null/);
  const panel=sliceBetween(client,'function inventoryPanel','function confirmBuyStash');
  assert.match(panel,/button\(inventoryTab===0\?'AttachRemove':'PackRemove'\)/);
  assert.match(panel,/screen==='shop'\?SHOP_REMOVE_RECT:MYINFO_REMOVE_RECT/);
  assert.match(panel,/draw:\[removeRect\[0\],removeRect\[1\]\]/);
  assert.match(panel,/b\.onclick=\(\)=>\{if\(!id\)return;equippedPick\[inventoryTab\]=i;rerender\(\);\}/);
  assert.match(panel,/const slot=equippedPick\[inventoryTab\];if\(slot<0\)return message\(text\(INVENTORY_MESSAGE_NO_REMOVE_SELECTION,/);
  assert.match(panel,/quiet\(async\(\)=>\{const family=INVENTORY_TAB_GROUP\[inventoryTab\];state=await request\('inventory-unequip',\{family,slot\}\)/);
  assert.match(panel,/equipLevelCheck\(item,state\.game\?\.character\?\.level\?\?1\)/);
  assert.match(panel,/quiet\(async\(\)=>\{\s*state=await request\('inventory-equip'[^\n]+\n\s*const sound=EQUIP_UI_SOUND\[state\.equippedFamily\];\s*if\(sound\)void nativeAudio\.playUiSound\(sound\)/);
  assert.doesNotMatch(panel,/sprite\(removeSpec,\(\)=>action\(/);
  assert.doesNotMatch(panel,/sprite\(button\('Wear'\),\(\)=>action\(/);
  assert.doesNotMatch(panel,/request\('inventory-unequip',\{family:group,slot:i\}\)/);
});

test('shop cards use 532b28 ui_413 card layout and hover renders 5336c0/537db0 stat tooltip',()=>{
  assert.equal(SHOP_CELL_ICON,60);
  assert.deepEqual(SHOP_CELL_ICON_RECT,[6,6,67,67]);
  assert.deepEqual(SHOP_CELL_NAME,{left:73,top:12,color:'#0000ff'});
  assert.deepEqual(SHOP_CELL_LVTAG,[18,74,42,90]);
  const hammer=items.get(1120100);
  const [permanent]=shopCardRows([hammer]);
  assert.equal(permanent.unitFrame,0);
  assert.equal(permanent.duration,null);
  assert.deepEqual(permanent.unitRect,[73,32,89,45]);
  assert.deepEqual(permanent.currencyRect,[134,32,162,44]);
  const allStars=catalog.shop.entries.find(e=>e.name==='AllStars');
  assert.deepEqual(shopCardRows(allStars.headIds.slice(1).map(id=>items.get(id))).map(({duration,unitFrame,unitRect,amount,currency})=>[duration,unitFrame,unitRect,amount,currency]),[
    [7,1,[89,32,105,45],120,'coins'],
    [30,1,[89,44,105,57],300,'coins'],
    [1,2,[89,56,105,69],750,'coins'],
  ]);
  const sections=itemTooltipSections(hammer);
  assert.deepEqual(sections[0],{text:'Hammer-Head',color:'#00ff00'});
  assert.ok(sections.some(s=>s.text==='BOT Type: Patch'&&s.color==='#9b9b9b'));
  assert.ok(sections.some(s=>s.text==='Part Type: BODY'&&s.color==='#9b9b9b'));
  assert.equal(sections.some(s=>/Duration/i.test(s.text)),false);
  const limited=itemTooltipSections(items.get(1121103));
  assert.ok(limited.some(s=>s.text==='Limited:'&&s.color==='#ff0000'));
  assert.ok(limited.some(s=>s.text==='Cannot be traded.'&&s.color==='#ff0000'));
  const hover=itemHoverText(hammer);
  assert.match(hover,/Hammer-Head/);
  assert.match(hover,/Attack \(Trans\) \+18 ~ \+21/);
  assert.doesNotMatch(hover,/Duration:/);
  assert.match(hover,/Price: 490 Gigas/);
  assert.match(itemHoverText(items.get(1110100)),/HP \+66/);
  assert.doesNotMatch(hover,/Guard/);
  assert.deepEqual(itemStatLines(hammer).some(line=>line.startsWith('Guard')),false);
  assert.deepEqual(itemTooltipPosition(720,520,200,150,800,600),[520,368]);
  assert.deepEqual(equipLevelCheck(items.get(1110200),1),{ok:false,message:INVENTORY_MESSAGE_LEVEL_LOW});
  assert.deepEqual(equipLevelCheck(items.get(4040107),1),{ok:false,message:INVENTORY_MESSAGE_PACK_LEVEL_LOW});
  assert.deepEqual(equipLevelCheck(items.get(4040107),5),{ok:true});
  assert.deepEqual(equipLevelCheck(items.get(1110200),8),{ok:true});
  const shop=sliceBetween(client,'async function renderShop','function renderLobby');
  assert.match(shop,/itemHover\(card,item\)/);
  assert.match(shop,/itemIconNode\(item,\[x\+SHOP_CELL_ICON_RECT\[0\],y\+SHOP_CELL_ICON_RECT\[1\],x\+SHOP_CELL_ICON_RECT\[2\],y\+SHOP_CELL_ICON_RECT\[3\]\]\)/);
  assert.match(shop,/shop-card-name/);
  assert.match(shop,/shopCardRows\(entry\.headIds\.slice\(1\)/);
  assert.match(shop,/glyph\.digit\+\(playerLevel<item\.level\?10:0\)/);
  assert.match(shop,/glyph\.digit\+\(canAfford\?0:10\)/);
  assert.match(shop,/ui_413a\.tga/);
  assert.doesNotMatch(shop,/shop-stats/);
  const panel=sliceBetween(client,'function inventoryPanel','function confirmBuyStash');
  assert.match(panel,/itemHover\(b,item,baseItem\)/);
  assert.match(panel,/itemHover\(cell,item\)/);
  const css=readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
  assert.match(shop,/createUiText\(\{className:'shop-card-name',color:SHOP_CELL_NAME.color\}\)/);
  assert.doesNotMatch(css,/\.shop-card-name\{[^}]*overflow:hidden/);
  const session=readFileSync(new URL('../server/client-session.mjs',import.meta.url),'utf8');
  assert.match(session,/\(item\?\.level\?\?0\)>\(this\.character\.level\?\?1\)/);
  const compat=readFileSync(new URL('../../runtime/room_compat.py',import.meta.url),'utf8');
  assert.match(compat,/private void agendaLoja/);
  assert.match(compat,/if \(reqlvl > this\.level\)/);
});
