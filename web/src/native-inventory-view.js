// H1/H2 browser view state over web/assets/ui/items.json (item.bin/shop.bin).
import {getChannelExpToNext} from './native-user-info.js';
import {NATIVE_LOBBY_BOT_TYPES} from './native-ui-layout.js';
// The native pre-checks below read the same item.bin record the client keeps
// at CShop+0x54c: 4e8330 (buy) refuses with message 0xc6 when gigas < +0x25
// (buyGigas, byte 37) and 0x1cc when byte +0x32 is zero; 4e8480 (coin buy,
// REA1838) refuses with 0xc8 when coins < +0x29 (buyCoins, byte 41) and the
// same 0x1cc; 5305a0 (sell) refuses with 0xce when byte +0x34 is zero.
export const SHOP_MESSAGE={NO_GIGAS:0xc6,NO_COINS:0xc8,NOT_FOR_SALE:0x1cc,SELL_NOTHING:0xcd,NOT_SELLABLE:0xce};
export const COMBINATION_COUPON_ID=5041200;
export const TRANSFORM_COUPON_ID=5010200;
export const STASH_ITEM_ID=5010300;
export const STASH_MAX_TABS=5;
export const COMBINE_MESSAGE=Object.freeze({DIFF_PARTS:513,ONLY_SAME_TYPE:514,INSUFFICIENT_PARTS:515,SUCCESS:516,SELECT_ITEM:517,MAX_UPGRADE:518});
export const TRANSFORM_MESSAGE=Object.freeze({CONFIRM:533,SUCCESS:535});
export const STASH_MESSAGE=Object.freeze({FULL:61,BUY_PROMPT:384,NEED_COINS:200});
export const SHOP_PARTS_DROPDOWN='19. 상점 - 종족선택';
export const INVENTORY_PAGE_CELLS=10;
// ui_shop.sct: 8 "Shop Item Slot" cells (ui_413) and 10 "Page Button" digits.
export const SHOP_PAGE_ENTRIES=8;
export const SHOP_PAGE_BUTTONS=10;
// The ui_400 pager is a dark window between ShopPagePrev (151..171) and
// ShopPageNext (231..251); the sct Page Button digits (129..283, y 519) fall
// outside it, so the page is printed centred in the window.
export const SHOP_PAGER_RECT=Object.freeze([173,505,230,525]);
export const BUY_OPTION_SELECT_RECT=Object.freeze([223,227,580,246]);
export const BUY_CONFIRM_BACKGROUND_RECT=Object.freeze([186,169,614,430]);
export const BUY_CONFIRM_ICON_RECT=Object.freeze([243,259,303,319]);
export const BUY_CONFIRM_PRICE_RECT=Object.freeze([315,305,585,375]);

// Native panel art (REA1812-1816, 1825). CMyInfo 519010 loads ui_700 and
// CShop 52b840 loads ui_400 as full 800x600 frames; CInventory 4f4c80 loads
// ui_713 (406,9), ui_713a/b/c (415,46), ui_713d0 (422,48) and Special panels
// (415,46); CShop loads ui_412 (16,15), ui_416a..e (23,48), ui_419 (21,79).
// CShop::Init (52bcc3..52bd8d) moves AttachRemove and PackRemove (ui_705) from
// MyInfo [563,307,633,328] to [609,307,679,329] so ResetParts (517..587) sits clear.
export const MYINFO_REMOVE_RECT=Object.freeze([563,307,633,328]);
export const SHOP_REMOVE_RECT=Object.freeze([609,307,679,329]);
// CInventory Special sub-tabs (0x4f4c80 / 0x4f6840 / 0x4f7b80 / 0x4f8ad0):
// Sub-tabs 0 (Combine, +0x3f29) and 1 (Transform, +0x3f2b) are interactive when
// their coupon is present; sub-tabs 2 (Game: ui_713d3.tga baked Auto Trigger /
// Auto Jump) and 3 (Effect: ui_713d4.tga baked -10 Trick / +10 Trick) clear both
// flags and render static showcase panels with zero interactive slots or packets.
export const NATIVE_SPECIAL_SUBTABS=Object.freeze([
  Object.freeze({index:0,id:'combine',label:'Combine',panel:'data/ui/ui_713d5.tga',couponId:COMBINATION_COUPON_ID,interactive:true,showsPreview:false}),
  Object.freeze({index:1,id:'transform',label:'Transform',panel:'data/ui/ui_713d6.tga',couponId:TRANSFORM_COUPON_ID,interactive:true,showsPreview:true}),
  Object.freeze({index:2,id:'game',label:'Game',panel:'data/ui/ui_713d3.tga',couponId:0,interactive:false,showsPreview:false,staticShowcase:Object.freeze(['Auto Trigger','Auto Jump'])}),
  Object.freeze({index:3,id:'effect',label:'Effect',panel:'data/ui/ui_713d4.tga',couponId:0,interactive:false,showsPreview:false,staticShowcase:Object.freeze(['-10 Trick','+10 Trick'])}),
]);
export function resolveSpecialSubTabState({inventoryTab=0,specialSub=0,stashOpen=false,inventory=[]}={}){
  const idx=Number.isInteger(specialSub)&&specialSub>=0&&specialSub<NATIVE_SPECIAL_SUBTABS.length?specialSub:0;
  const spec=NATIVE_SPECIAL_SUBTABS[idx];
  const onSpecial=!stashOpen&&inventoryTab===3;
  const list=Array.isArray(inventory)?inventory:[];
  const combineActive=onSpecial&&idx===0&&list.includes(COMBINATION_COUPON_ID);
  const transformActive=onSpecial&&idx===1&&list.includes(TRANSFORM_COUPON_ID);
  return {
    index:idx,
    spec,
    onSpecial,
    panelTexture:spec.panel,
    combineActive,
    transformActive,
    interactive:combineActive||transformActive,
    showsPreview:transformActive,
  };
}
export const NATIVE_PANEL={
  myinfoBackground:{texture:'data/ui/ui_700.tga',x:0,y:0},
  shopBackground:{texture:'data/ui/ui_400.tga',x:0,y:0},
  inventoryTabs:{texture:'data/ui/ui_713.tga',x:406,y:9,columns:1,rows:4},
  inventoryPanels:{x:415,y:46,textures:['data/ui/ui_713a.tga','data/ui/ui_713b.tga','data/ui/ui_713c.tga']},
  specialSubTabs:{texture:'data/ui/ui_713d0.tga',x:422,y:48,columns:1,rows:4},
  specialPanels:['data/ui/ui_713d5.tga','data/ui/ui_713d6.tga','data/ui/ui_713d3.tga','data/ui/ui_713d4.tga'],
  // FUN_0052dc30 SetRect(16, 15, 386, 55) then blits ui_412 frame = shop tab.
  shopTabs:{texture:'data/ui/ui_412.tga',x:16,y:15,columns:1,rows:5},
  shopSubTabs:{x:23,y:48,textures:['data/ui/ui_416a.tga','data/ui/ui_416b.tga','data/ui/ui_416c.tga','data/ui/ui_416d.tga','data/ui/ui_416e.tga'],rows:[5,3,8,6,5]},
  shopEmpty:{texture:'data/ui/ui_419.tga',x:21,y:79},
  buyOption:{texture:'data/ui/ui_shop_popup_buyoption.dds',x:170,y:116},
};

// CMyInfo tooltips (519010 -> 51ac30 slots 0..12, +0x6eb0). The ui_myinfo.sct
// Tooltip_* buttons are in the same order. 51acf0 draws the hovered texture
// with its bottom-left corner on the cursor: x..x+w, (y-h)..y.
export const MYINFO_TOOLTIPS={Tooltip_AP1:'ap1',Tooltip_AP2:'ap2',Tooltip_ATA:'ata',Tooltip_ATD:'atd',Tooltip_Speed:'auxspeed',Tooltip_BulAP:'bulap',Tooltip_Critic:'critical',Tooltip_HP:'hp',Tooltip_Luck:'luck',Tooltip_Miss:'miss',Tooltip_Mode:'mode',Tooltip_ST:'spt',Tooltip_TG:'tg'};
export function myInfoTooltipTexture(name){const key=MYINFO_TOOLTIPS[name];return key?`data/ui/ui_myinfo_tooltip_${key}.tga`:null;}
export function tooltipRect(cursorX,cursorY,width,height){return [cursorX,cursorY-height,cursorX+width,cursorY];}

export function indexItems(catalog){const map=new Map();for(const item of catalog?.items??[])if(!map.has(item.id))map.set(item.id,item);return map;}

export function shopTabs(catalog){return (catalog?.shop?.layout??[]).map(t=>({tab:t.tab,subTabs:t.subTabs.map(s=>s.subTab)}));}

// FUN_0052e630 + FUN_0052c4d0 shop category mapping:
// Tab 1 (Recommend): uiSub 1..5 -> subTab 1..5.
// Tab 2 (Parts): ((botType - 1) * 3) + uiSub (1..3 Patch/Hypersuit, 4..6 Surge/Azonas, 7..9 Ram/Geren).
// Tabs 3/4/5 (Acce/Pack/Special): uiSub 1 -> 0 (ALL items across tab), uiSub >= 2 -> subTab (uiSub - 1).
function normalizeBotType(botType){const b=Number(botType);return b===1||b===2||b===3?b:1;}
export function shopCatalogSub(tab,subTab,botType){
  if(tab===2)return ((normalizeBotType(botType))-1)*3+subTab;
  if(tab>=3)return Math.max(0,subTab-1);
  return subTab;
}
export function shopEntries(catalog,tab,subTab,botType){
  const target=shopCatalogSub(tab,subTab,botType),all=catalog?.shop?.entries??[];
  const filtered=all.filter(entry=>entry&&entry.tab===tab&&(target===0||entry.subTab===target));
  if(tab!==2)return filtered;
  const bot=normalizeBotType(botType),byId=indexItems(catalog);
  return filtered.filter(entry=>{
    const first=(entry.itemIds??[]).map(id=>byId.get(id)).find(Boolean);
    return !first?.bot||first.bot===bot;
  });
}
export function shopPageCount(entries){return Math.max(1,Math.min(SHOP_PAGE_BUTTONS,Math.ceil((entries?.length??0)/SHOP_PAGE_ENTRIES)));}
export function clampShopPage(page,entries){return Math.max(0,Math.min(shopPageCount(entries)-1,page|0));}
export function shopPage(entries,page){const p=clampShopPage(page,entries);return (entries??[]).slice(p*SHOP_PAGE_ENTRIES,(p+1)*SHOP_PAGE_ENTRIES);}
// Buy-option popup: each shop.bin entry lists the purchasable item ids.
export function shopOptions(entry,items){return (entry?.itemIds??[]).map(id=>items.get(id)).filter(Boolean);}
export function priceOf(item){return item?.priceType===2||(!item?.buyGigas&&item?.buyCoins)?{currency:'coins',amount:item.buyCoins}:{currency:'gigas',amount:item?.buyGigas??0};}

// CShop::Draw/Update (0x52dfc4..0x52e076, 0x52d6d5..0x52d74d) check item byte +0x33 (unknown51);
// CGiftManagement (0x4ef84e..0x4ef876) checks item byte +0x31 (unknown49) before gifting (string 146).
export function canShopGiftItem(item){return Boolean(item&&Number(item.unknown51??0)!==0);}
export function canShopGiftEntry(entry,items){return shopOptions(entry,items).some(canShopGiftItem);}
export function canInventoryGiftItem(item){return Boolean(item&&Number(item.unknown49??0)!==0);}

export function buyCheck(item,gigas){
  if(!item)return {ok:false,message:SHOP_MESSAGE.NOT_FOR_SALE};
  if(gigas<item.buyGigas)return {ok:false,message:SHOP_MESSAGE.NO_GIGAS};
  if(!item.unknown50)return {ok:false,message:SHOP_MESSAGE.NOT_FOR_SALE};
  return {ok:true};
}
// The supplied server never sends a coin balance, so `coins` is null and the
// coin comparison is left to Shop.buycoin (EC2E [00 code] on refusal).
export function coinBuyCheck(item,coins=null){
  if(!item)return {ok:false,message:SHOP_MESSAGE.NOT_FOR_SALE};
  if(coins!=null&&coins<item.buyCoins)return {ok:false,message:SHOP_MESSAGE.NO_COINS};
  if(!item.unknown50)return {ok:false,message:SHOP_MESSAGE.NOT_FOR_SALE};
  return {ok:true};
}
// These unused special records have a zero-Gigas entry in the local shop database.
const SPECIAL_ITEM_CLEANUP_IDS=new Set([5010100,5010400,5020500,5020600,5020700,5030800,5030900,5041000,5041100]);
export function sellCheck(item){
  if(!item)return {ok:false,message:SHOP_MESSAGE.SELL_NOTHING};
  if(SPECIAL_ITEM_CLEANUP_IDS.has(item.id))return {ok:true};
  if(!item.unknown52)return {ok:false,message:SHOP_MESSAGE.NOT_SELLABLE};
  return {ok:true};
}
export function sellConfirmationText(item,text){
  if(SPECIAL_ITEM_CLEANUP_IDS.has(item.id))return `Remove ${item.name} from your inventory for 0 Gigas?`;
  return text(253).replace(/%[sd]/g,token=>token==='%s'?item.name:String(item.sellGigas));
}

// Equipment groups from the 1374-byte sheet in display order.
export function equippedRows(equipment,items){
  const rows=[];
  for(const [group,slots] of Object.entries(equipment??{}))
    for(const [slot,id] of Object.entries(slots))rows.push({group,slot,index:Object.keys(slots).indexOf(slot),id,name:id?items.get(id)?.name??String(id):''});
  return rows;
}
// CInventory tabs: 0 parts (Parts Slot), 1 gear (Accessaries Slot), 2 pack
// (Pack Slot) and 3 special. Equipped slots map to the sheet groups in order.
export const INVENTORY_TAB_GROUP=['parts','gear','pack'];
export const INVENTORY_TAB_SLOTS=['Parts Slot','Accessaries Slot','Pack Slot'];

// 422950 builds the 0x39-byte preview record from the sheet: per part
// category id/1000000 and model (id % 10000) / 10; 4a2350 loads
// data/models/<bot>_<model %03d>_<part>.bsc and a nonzero coin-head model
// replaces the head (REA1833-1836).
const BOT_STEMS=['hs','az','gr'];
export function partModelNumber(id){return id?Math.trunc((id%10000)/10):0;}
function previewPartIds(equipment){
  return Array.isArray(equipment)?{head:equipment[0],body:equipment[1],arm:equipment[2]}:(equipment?.parts??{});
}
// 4ab9a0 / 4ab770 read the base part IDs, including when a coin head supplies the mesh.
export function previewPartMaterialModes(equipment,items){
  const {head,body,arm}=previewPartIds(equipment);
  return {head:items?.get(head)?.unknown130??0,body:items?.get(body)?.unknown130??0,arm:items?.get(arm)?.unknown130??0};
}
export function previewParts(equipment,botType){
  const stem=BOT_STEMS[(botType??1)-1]??'hs';
  const ids=previewPartIds(equipment);
  const model={head:partModelNumber(ids.head),body:partModelNumber(ids.body),arm:partModelNumber(ids.arm)};
  const coin=Array.isArray(equipment)?partModelNumber(equipment[17]):partModelNumber(equipment?.coin?.headCoin);
  if(coin)model.head=coin;
  const name=(part)=>`${stem}_${String(model[part]).padStart(3,'0')}_${part}`;
  return {head:name('head'),body:name('body'),arm:name('arm')};
}

// Item icons. CInventory 4fddb0 loads the slot_*.dds atlases into: +0x1202d8
// parts[bot][head,body,arm], +0x1202dc gear[mini,ftgun,aura,wing,shiled,
// shoulder,cash_flag1,cash_flag2], +0x1202e0 pack[skill2pk,skill1pk,skill3pk,
// transpk,mercpk], +0x1202e4 spt, +0x1202e8 colections, +0x1202ec cash_head,
// +0x1202f0 cash_mini. 4fea00 picks the atlas from id/1000000 (jump table
// 0x4fed3a): 1,2 -> parts[(id/100000)%10-1][(id/10000)%10-1]; 3 -> gear[sub-1];
// 4 -> pack[sub-1]; 5 -> spt; 6 -> colections; 7 -> cash_head; 8 -> cash_mini;
// 9 -> sub 1 cash_head, 2 cash_mini, 7 gear[6] (cash_flag1), others none.
// FUN_004168e0 sets the cell to texture/columns. 4fddb0 pushes (rows, columns)
// per file. Every cell is 64 px. Byte 134 is the frame, row*columns+col.
const PART_ATLAS=['head','body','arm'];
const GEAR_ATLAS=['slot_mini','slot_ftgun','slot_aura','slot_wing','slot_shiled','slot_shoulder','slot_cash_flag1','slot_cash_flag2'];
const PACK_ATLAS=['slot_skill2pk','slot_skill1pk','slot_skill3pk','slot_transpk','slot_mercpk'];
export const ICON_CELL=64,ICON_COLUMNS=8;
// Columns from the 4fddb0 pushes. 8-wide sheets are 512 px; 4-wide are 256 px
// (transpk 256×384, mercpk 256×512); colections is 128 px, 2 columns.
export const ICON_COLUMNS_BY_ATLAS=Object.freeze({
  slot_hs_head:8,slot_hs_body:8,slot_hs_arm:8,slot_az_head:8,slot_az_body:8,slot_az_arm:8,slot_gr_head:8,slot_gr_body:8,slot_gr_arm:8,
  slot_mini:8,slot_ftgun:8,slot_aura:8,slot_wing:8,slot_cash_flag1:8,slot_cash_flag2:8,slot_cash_head:8,slot_cash_mini:8,
  slot_shiled:4,slot_shoulder:4,slot_skill2pk:4,slot_skill1pk:4,slot_skill3pk:4,slot_spt:4,slot_transpk:4,slot_mercpk:4,
  slot_colections:2,
});
export function iconColumns(atlas){
  const name=String(atlas??'').split('/').pop().replace(/\.(dds|tga|png)$/i,'');
  return ICON_COLUMNS_BY_ATLAS[name]??0;
}
export function itemIconAtlas(id){
  const category=Math.trunc(id/1000000),sub=Math.trunc(id/10000)%10,bot=Math.trunc(id/100000)%10;
  const atlas=name=>name?`data/ui/${name}.dds`:null;
  switch(category){
    case 1:case 2:{const stem=BOT_STEMS[bot-1],part=PART_ATLAS[sub-1];return stem&&part?atlas(`slot_${stem}_${part}`):null;}
    case 3:return atlas(GEAR_ATLAS[sub-1]);
    case 4:return atlas(PACK_ATLAS[sub-1]);
    case 5:return atlas('slot_spt');
    case 6:return atlas('slot_colections');
    case 7:return atlas('slot_cash_head');
    case 8:return atlas('slot_cash_mini');
    case 9:return sub===1?atlas('slot_cash_head'):sub===2?atlas('slot_cash_mini'):sub===7?atlas(GEAR_ATLAS[6]):null;
    default:return null;
  }
}
export function itemIcon(item){
  if(!item)return null;const atlas=itemIconAtlas(item.id);const columns=iconColumns(atlas);if(!atlas||!columns)return null;
  const cell=item.unknown134??0;return {atlas,x:(cell%columns)*ICON_CELL,y:Math.trunc(cell/columns)*ICON_CELL,size:ICON_CELL};
}

// CInventory 4f4c80 sets the MyInfo/Shop preview camera with 4a9a50(3):
// eye (0,160,-140), target (0,60,0), SetRect(492,57,703,305) - the ui_700 /
// ui_400 preview well - and an initial D3DXMatrixRotationY(-pi/6) of the eye.
// (4fb080's 4a9a50(10) is the bot-type selector, not this panel.)
export const INVENTORY_PREVIEW_SLOT=3,INVENTORY_PREVIEW_ANGLE=-Math.PI/6;

// CShop try-on: the clicked item replaces the matching preview record slot
// (422950 + 57ae70 routing): parts by the part digit, coin heads (7, 9/1) the
// head, gear by its sub digit, mini-bot coins (8, 9/2) the mini-bot.
const GEAR_KEYS=['minibot','gun','efield','wing','shield','armpart','flag1','flag2'];
export function tryOnEquipment(equipment,item,botType){
  if(!item)return equipment;
  const id=item.id,category=Math.trunc(id/1000000),sub=Math.trunc(id/10000)%10,bot=Math.trunc(id/100000)%10;
  const next={parts:{head:0,body:0,arm:0,...(equipment?.parts??{})},gear:{...(equipment?.gear??{})},pack:{...(equipment?.pack??{})},coin:{headCoin:0,minibotCoin:0,...(equipment?.coin??{})}};
  if(category===1||category===2){if(bot!==(botType??1)||!PART_ATLAS[sub-1])return null;next.parts[PART_ATLAS[sub-1]]=id;if(sub===1)next.coin.headCoin=0;return next;}
  if(category===7||(category===9&&sub===1)){next.coin.headCoin=id;return next;}
  if(category===8||(category===9&&sub===2)){next.coin.minibotCoin=id;return next;}
  if(category===3&&GEAR_KEYS[sub-1]){next.gear[GEAR_KEYS[sub-1]]=id;if(sub===1)next.coin.minibotCoin=0;return next;}
  return null;
}

// Shop cell / buy-option text: item.bin +56 days (0 = permanent) and the
// +58..114 stat block.
export const STAT_LABELS=[['hpp','HP'],['attmin','ATK Min'],['attmax','ATK Max'],['atttransmin','Trans ATK Min'],['atttransmax','Trans ATK Max'],['transgauge','Trans Gauge'],['crit','Critical'],['evade','Evade'],['spectrans','Special Trans'],['speed','Speed'],['transbotdef','Trans Def'],['transbotatt','TransBot ATK'],['transspeed','Trans Speed'],['rangeatt','Range ATK'],['luk','Luck']];
export function itemStatLines(item){return STAT_LABELS.filter(([key])=>item?.stats?.[key]).map(([key,label])=>`${label} ${item.stats[key]>0?'+':''}${item.stats[key]}`);}
export function itemTerm(item){return item?.days?`${item.days} Day${item.days===1?'':'s'}`:'Permanent';}
export function priceLabel(item){const p=priceOf(item);return `${p.amount} ${p.currency==='coins'?'Coins':'Gigas'}`;}
export function optionLabel(item,text){
  const days=item.days??0,unit=item.unknown55??0;
  let term=text(448);
  if(unit===1)term=[Math.trunc(days/365)?`${Math.trunc(days/365)}${text(449)}`:'',days%365?`${days%365}${text(450)}`:''].filter(Boolean).join(' ');
  if(unit===2||unit===3)term=`${days}${text(449+unit)}`;
  const stats=item.stats??{},benefits=[];
  if(stats.hpp>0)benefits.push(`HP +${stats.hpp}`);
  for(const [id,keys] of [[317,['attmin','attmax']],[318,['atttransmin','atttransmax']],[319,['evade']],[320,['crit']],[321,['spectrans']],[322,['transgauge']],[323,['speed']],[324,['transbotatt']],[325,['transbotdef']],[326,['rangeatt']],[327,['transspeed']],[328,['luk']]]){
    const values=keys.map(key=>stats[key]??0);
    if(values.some(value=>value>0))benefits.push(text(id).replace(/%d/g,()=>String(values.shift())));
  }
  return [`(${term})`,...benefits].join(', ');
}
export function buyPriceText(item,text,confirmation=false){
  const price=priceOf(item),coins=price.currency==='coins';
  return text((confirmation?240:378)+Number(coins)).replace('%d',String(price.amount));
}
export function buyItemTypeText(item,text){
  const category=Math.trunc(item.id/1000000),sub=Math.trunc(item.id/10000)%10;
  const ids=category===1||category===2?[0,280,281,282]:category===3?[0,263,264,265,284,285,286,432,433]:category===4?[0,289,290,291,292,293]:null;
  const id=ids?.[sub];
  return id?text(id):'';
}
export const INVENTORY_MESSAGE_NO_SELECTION=0x9c;
export const INVENTORY_MESSAGE_NO_REMOVE_SELECTION=0x9f;
export const INVENTORY_MESSAGE_LEVEL_LOW=93;
export const INVENTORY_MESSAGE_PACK_LEVEL_LOW=95;
export function equipLevelCheck(item,playerLevel=1){
  if(!item||(item.level??0)<=(playerLevel??1))return {ok:true};
  return {ok:false,message:Math.trunc((item.id??0)/1000000)===4?INVENTORY_MESSAGE_PACK_LEVEL_LOW:INVENTORY_MESSAGE_LEVEL_LOW};
}
const BOT_TYPE_LABELS={1:'BOT Type: Patch',2:'BOT Type: Surge',3:'BOT Type: Ram'};
const PART_TYPE_LABELS={1:'Part Type: HEAD',2:'Part Type: BODY',3:'Part Type: ARM'};
const GEAR_TYPE_LABELS={1:'Item Type: Mini Bot',2:'Item Type: Gun',3:'Item Type: Energy Field',4:'Item Type: Wing',5:'Item Type: Shield',6:'Item Type: Shoulder',7:'Item Type: 1st Flag',8:'Item Type: 2nd Flag'};
const PACK_TYPE_LABELS={1:'Pack Type: Passive',2:'Pack Type: Active',3:'Pack Type: Special',4:'Pack Type: Trans',5:'Pack Type: Mercenary'};
function itemTypeLabel(item){
  const cat=Math.trunc(item.id/1000000),sub=Math.trunc(item.id/10000)%10;
  if(cat===1||cat===2)return PART_TYPE_LABELS[sub]??'';
  if(cat===3)return GEAR_TYPE_LABELS[sub]??'';
  if(cat===4)return PACK_TYPE_LABELS[sub]??'';
  if(cat===7||(cat===9&&sub===1))return PART_TYPE_LABELS[1];
  if(cat===8||(cat===9&&sub===2))return GEAR_TYPE_LABELS[cat===8?sub:1]??'';
  return '';
}
function itemBotLabel(item){
  const bot=Math.trunc((item?.id??0)/100000)%10;
  return BOT_TYPE_LABELS[bot]??'BOT Type: Any';
}
export function itemDurationText(item){
  if(!item)return '';
  const unit=item.unknown55??0,days=item.days??0;
  if(unit===2)return `Duration: ${days} times`;
  if(unit===3)return `Duration: ${days} games`;
  if(unit===1){
    const years=Math.trunc(days/365),rem=days%365;
    const span=[years?`${years} Years`:'',rem?`${rem} Days`:''].filter(Boolean).join(' ');
    return `Duration: ${span}`;
  }
  return '';
}
// CShopItemSlot::GetToolTip (5336c0) / CItemSlot::GetToolTip (4ffd50): ordered
// native color lines & <br><br> blank gaps from Bots/script/string.bin.
export function itemTooltipSections(item){
  if(!item)return [];
  const lines=[{text:item.name,color:'#00ff00'},{text:'',blank:true}];
  const bot=itemBotLabel(item);if(bot)lines.push({text:bot,color:'#9b9b9b'});
  const kind=itemTypeLabel(item);if(kind)lines.push({text:kind,color:'#9b9b9b'});
  const p=priceOf(item);
  if(p.amount>0)lines.push({text:p.currency==='coins'?`Price: ${p.amount} Coins`:`Price: ${p.amount} Gigas`,color:'#9b9b9b'});
  if((item.level??0)>0)lines.push({text:`Req. Level: ${item.level}`,color:'#9b9b9b'});
  const duration=itemDurationText(item);
  if(duration)lines.push({text:duration,color:'#ffc600'});
  const sellable=sellCheck(item).ok;
  if(!item.unknown49||!item.unknown53||!sellable){
    lines.push({text:'',blank:true});
    lines.push({text:'Limited:',color:'#ff0000'});
    if(!item.unknown49)lines.push({text:'Cannot be gifted after purchase.',color:'#ff0000'});
    if(!item.unknown53)lines.push({text:'Cannot be traded.',color:'#ff0000'});
    if(!sellable)lines.push({text:'Cannot be sold to the store.',color:'#ff0000'});
  }
  const s=item.stats??{},benefits=[];
  if((s.hpp??0)>0)benefits.push(`HP +${s.hpp}`);
  if((s.attmin??0)>0||(s.attmax??0)>0)benefits.push(`Attack (Basic) +${s.attmin??0} ~ +${s.attmax??0}`);
  if((s.atttransmin??0)>0||(s.atttransmax??0)>0)benefits.push(`Attack (Trans) +${s.atttransmin??0} ~ +${s.atttransmax??0}`);
  for(const [k,label] of [['evade','Evade'],['crit','Critical'],['spectrans','Special Transformation'],['transgauge','Transformation Gauge'],['speed','Speed'],['transbotatt','Trans Bot Attack'],['transbotdef','Trans Bot Def'],['rangeatt','Ranged Attack'],['transspeed','Trans Speed'],['luk','Luck']]){
    if((s[k]??0)>0)benefits.push(`${label} +${s[k]}`);
  }
  if(benefits.length){
    lines.push({text:'',blank:true});
    lines.push({text:'Benefit:',color:'#9b9b9b'});
    for(const line of benefits)lines.push({text:line,color:'#9b9b9b'});
  }
  if(item.description&&!item.description.startsWith(';')){
    lines.push({text:'',blank:true});
    lines.push({text:item.description,color:'#ffffff'});
  }
  return lines;
}
export function equippedTooltipSections(itemsList){
  const list=Array.isArray(itemsList)?itemsList.filter(Boolean):[itemsList].filter(Boolean);
  const out=[];
  for(const entry of list){
    const secs=itemTooltipSections(entry);
    if(!secs.length)continue;
    if(out.length)out.push({text:'',blank:true});
    out.push(...secs);
  }
  return out;
}
// CToolTip::Render (537db0..537e55): anchor (mx, my+32), flip left if x+w > 800,
// flip above cursor if y+h > 600, clamped within 800x600 viewport.
export function itemTooltipPosition(cursorX,cursorY,width,height,viewportWidth=800,viewportHeight=600){
  let x=cursorX,y=cursorY+32;
  if(x+width>viewportWidth)x=cursorX-width;
  if(y+height>viewportHeight)y=y-(height+34);
  return [Math.max(0,Math.min(viewportWidth-width,Math.round(x))),Math.max(0,Math.min(viewportHeight-height,Math.round(y)))];
}
export function itemDetails(item){return item?[item.name,item.description,itemStatLines(item).join(', ')].filter(Boolean).join('\n'):'';}
export function itemHoverText(item){return equippedTooltipSections(item).map(line=>line.blank?'':line.text).join('\n');}

// CShopItemSlot::Render uses 12px row spacing and original duration/currency atlases.
export const SHOP_CELL_ICON=60;
export const SHOP_CELL_ICON_RECT=Object.freeze([6,6,67,67]);
export const SHOP_CELL_NAME=Object.freeze({left:73,top:12,color:'#0000ff'});
export const SHOP_CELL_LVTAG=Object.freeze([18,74,42,90]);
export const SHOP_CELL_PRICE=Object.freeze({right:0x3c,top:0x2e,color:'#ffffff'});
export const SHOP_CELL_MARKER=Object.freeze({right:0x3a,top:6,color:'#00aa00'});
export function shopCardRows(options){
  return (options??[]).slice(0,3).flatMap((item,index)=>{
    if(!item)return [];
    const unit=item.unknown55??0,days=item.days??0,y=index*12;
    const frame=unit===1&&days%365===0?2:unit===0?0:unit===1?1:unit+1;
    const duration=frame===0?null:frame===2?days/365:days;
    return [{...priceOf(item),duration:frame<=4?duration:null,unitFrame:frame<=4?frame:null,
      unitRect:frame===0?[73,32+y,89,45+y]:[89,32+y,105,45+y],
      durationAnchor:[82,37+y],priceAnchor:[136,37+y],currencyRect:[134,32+y,162,44+y]}];
  });
}

// 534dd0 centers duration digits and right-aligns prices. Atlas row 1 is the
// unaffordable price, and duration digits use the separate ui_uminidigit sheet.
export function shopDigits(value,[x,y],size,overlap,right=false){
  const digits=String(value);
  const advance=size-overlap;
  const length=right?digits.length:digits.length/2-0.5;
  const start=Math.trunc(x-advance*length);
  return [...digits].map((digit,i)=>{
    const left=start+i*advance-Math.trunc(size/2),top=y-Math.trunc(size/2);
    return {digit:Number(digit),rect:[left,top,left+size,top+size]};
  });
}
export function shopCellPriceText(item){
  if(!item)return '';
  const term=item.days?itemTerm(item):'';
  const price=priceLabel(item);
  return term?`${term} ${price}`:price;
}
export function slotUpgradeBadge(item){
  if(!item||(item.unknown55??0)!==0)return '';
  const text=String(item.id>>>0);
  if(text.length!==7||text.charCodeAt(0)!==0x31||text.charCodeAt(6)===0x30)return '';
  return `+${text[6]}`;
}
// CItemSlot::Render (0x4ff500): draws [id u32][value u32][flag u8] duration bar
// on 60x60 slots when flag != 0 (1=hours->Years/Days/Hours, 2=Times, 3=Games, 4=Not Used).
export function slotDurationLabel(entry,text=id=>({300:'%dHours',302:'%dTimes',303:'%dGames',304:' Not Used',449:'Years',450:'Days'}[id]??'')){
  const flag=entry?.flag??0,value=entry?.days??0;
  if(!flag)return '';
  if(flag===4)return text(304,' Not Used');
  if(flag===2)return text(302,'%dTimes').replace('%d',String(value));
  if(flag===3)return text(303,'%dGames').replace('%d',String(value));
  if(flag===1){
    const totalDays=Math.trunc(value/24);
    if(totalDays<1)return text(300,'%dHours').replace('%d',String(value%24));
    const years=Math.trunc(totalDays/365),remDays=totalDays%365;
    return [years?`${years}${text(449,'Years')}`:'',remDays?`${remDays}${text(450,'Days')}`:''].filter(Boolean).join(' ');
  }
  return '';
}
export function defaultTransformTarget(botType){const b=normalizeBotType(botType);return b<3?b+1:1;}
export function transformPartId(id,targetType){
  if(!id)return 0;
  const cat=Math.trunc(id/1000000),bot=Math.trunc(id/100000)%10;
  if((cat!==1&&cat!==2)||bot<1||bot>3)return id;
  return (cat*10+normalizeBotType(targetType))*100000+(id%100000);
}
export function transformPreviewEquipment(equipment,targetType,itemsMap){
  const parts={...(equipment?.parts??{})};
  for(const slot of ['head','body','arm']){
    const next=transformPartId(parts[slot],targetType);
    if(next&&(!itemsMap||itemsMap.has(next)))parts[slot]=next;
  }
  return {...(equipment??{}),parts};
}
export function shopCellMarker(item){return slotUpgradeBadge(item);}
export function canAddToCombine(item){
  if(!item)return {ok:false,message:COMBINE_MESSAGE.SELECT_ITEM};
  if(Math.trunc((item.id??0)/1000000)!==1)return {ok:false,message:COMBINE_MESSAGE.ONLY_SAME_TYPE};
  if((item.id%10)>=5)return {ok:false,message:COMBINE_MESSAGE.MAX_UPGRADE};
  return {ok:true};
}
export function combinePreviewResult(itemsMap,inventory,couponSlot,slots){
  if(!Number.isInteger(couponSlot)||couponSlot<0||couponSlot>=INVENTORY_PAGE_CELLS||inventory?.[couponSlot]!==COMBINATION_COUPON_ID)
    return {ok:false,message:COMBINE_MESSAGE.SELECT_ITEM};
  const clean=(slots??[]).filter(slot=>Number.isInteger(slot)&&slot>=0&&slot<INVENTORY_PAGE_CELLS&&slot!==couponSlot);
  if(clean.length!==3||new Set(clean).size!==3)return {ok:false,message:COMBINE_MESSAGE.INSUFFICIENT_PARTS};
  const ids=clean.map(slot=>inventory[slot]??0);
  if(ids.some(id=>id<=0))return {ok:false,message:COMBINE_MESSAGE.INSUFFICIENT_PARTS};
  const first=ids[0];
  if(Math.trunc(first/1000000)!==1||ids.some(id=>id!==first))return {ok:false,message:COMBINE_MESSAGE.DIFF_PARTS};
  if((first%10)>=5)return {ok:false,message:COMBINE_MESSAGE.MAX_UPGRADE};
  const upgraded=itemsMap?.get(first+1);
  if(!upgraded)return {ok:false,message:COMBINE_MESSAGE.DIFF_PARTS};
  return {ok:true,baseId:first,targetItem:upgraded};
}

// CMyInfo 519900..51a0e6: every value is printed centred on x (text left =
// x - width/2) at top y; level/EXP use colour 0xffffcf00, the rest 0xff80ffff.
export const MYINFO_STATS=Object.freeze([
  {key:'botModel',x:293,y:54,color:'#ffffff'},
  {key:'level',x:90,y:110,color:'#ffcf00'},{key:'exp',x:226,y:110,color:'#ffcf00'},
  {key:'hp',x:90,y:194},{key:'evade',x:192,y:194},{key:'speed',x:270,y:194},{key:'transDefense',x:345,y:194},
  {key:'attack',x:90,y:264},{key:'criticalChance',x:192,y:264},{key:'transBotAttack',x:270,y:264},{key:'rangeAttack',x:345,y:264},
  {key:'transformedAttack',x:90,y:337},{key:'transformGaugeCapacity',x:192,y:337},{key:'alternateChance',x:270,y:337},{key:'transSpeed',x:345,y:337},
  {key:'luck',x:345,y:397},{key:'botStract',x:65,y:511},
].map(Object.freeze));
export function myInfoStatText(character,key){
  const c=character??{};
  if(key==='botModel')return NATIVE_LOBBY_BOT_TYPES[c.type??1]?.name??'';
  if(key==='exp')return `${c.exp??0}/${getChannelExpToNext(c.level)}`;
  if(key==='attack')return `${c.attackMin??0} ~ ${c.attackMax??0}`;
  if(key==='transformedAttack')return `${c.transformedAttackMin??0} ~ ${c.transformedAttackMax??0}`;
  return String(c[key]??0);
}
