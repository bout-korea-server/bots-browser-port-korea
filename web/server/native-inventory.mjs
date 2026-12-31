// H1/H2 inventory, equipment and shop frames of the supplied channel server
// (Server/dev-channel ChannelServerConnection.java / BotClass.java). The live
// runtime is the contract, so every layout below is the one those handlers
// write or parse; see research/inventory-shop-findings.md.

export const INVENTORY_SLOTS=10;
const ITEM_STRIDE=9; // [id u32][days u32][flag u8]

// Frame ids as the browser session sees them (u16 LE of the two header bytes).
export const INVENTORY_FRAME={
  LIST:0x2e40,          // 402E: 138-byte login list or 13-byte single-slot update
  SHOP_OPEN:0x0340,     // 4003: 13-byte shop/equip acknowledgement
  SHOP_STATE:0x2f37,    // 372F: 22-byte shop state ([01 00] + zeros)
  BALANCE_BUY:0x2eea,   // EA2E: inventory + gigas
  BALANCE_SHOP:0x2eeb,  // EB2E: inventory + gigas
  BALANCE_COIN:0x2eec,  // EC2E: inventory + gigas (coin purchase path)
  EQUIP_PART:0x2ee4,    // E42E: parts equip, full 1374-byte sheet or [00 60]
  UNEQUIP_PART:0x2ee5,  // E52E: parts unequip, full sheet or [00 60]/[00 61]
};
export const BALANCE_FRAMES=[INVENTORY_FRAME.BALANCE_BUY,INVENTORY_FRAME.BALANCE_SHOP,INVENTORY_FRAME.BALANCE_COIN];

// BotClass.equip()/deequip() uses the short [00 code] form.
export const EQUIP_ERROR={0x60:'rejected',0x61:'inventory-full'};

function item(payload,offset){
  const id=payload.readUInt32LE(offset);
  return {id,days:payload.readUInt32LE(offset+4),flag:payload[offset+8]};
}

// 402E-138 (build402E138): [00 00][0F][15 x item]; the server fills slots 0..9.
// 402E-13 (build402E13): [01 00][01][slot][id u32][qty u32][flag].
export function decodeInventoryList(payload){
  if(payload.length===138&&payload.readUInt16LE(0)===0&&payload[2]===15)
    { const meta=Array.from({length:INVENTORY_SLOTS},(_,i)=>item(payload,3+i*ITEM_STRIDE)); return {kind:'list',items:meta.map(e=>e.id),meta}; }
  if(payload.length===13&&payload.readUInt16LE(0)===1&&payload[2]===1&&payload[3]<INVENTORY_SLOTS)
    return {kind:'slot',slot:payload[3],id:payload.readUInt32LE(4),quantity:payload.readUInt32LE(8),flag:payload[12]};
  return null;
}

// Local debug adapter. The success body embeds the native full inventory list.
export const DEBUG_GRANT_COMMAND=0x2b77;
export const DEBUG_GRANT_REPLY=0x2f5b;
export function debugGrantRequest(id){
  const payload=Buffer.alloc(4);
  payload.writeUInt32LE(id);
  return payload;
}
export function decodeDebugGrantReply(payload,id){
  if(payload.length===2&&payload[0]===0)return {code:payload[1]};
  if(payload.length!==140||payload[0]!==1||payload[1]>=INVENTORY_SLOTS)return null;
  const inventory=decodeInventoryList(payload.subarray(2));
  return inventory?.items?.[payload[1]]===id?{slot:payload[1],inventory}:null;
}

// getInventPacket(head): [01 00][01][10 x item][gigas u32] = 97 bytes.
export function decodeInventoryBalance(payload){
  if(payload.length!==97||payload.readUInt16LE(0)!==1||payload[2]!==1)return null;
  const meta=Array.from({length:INVENTORY_SLOTS},(_,i)=>item(payload,3+i*ITEM_STRIDE));
  return {items:meta.map(e=>e.id),meta,gigas:payload.readUInt32LE(93)};
}

// Shop.getErrorPacket pads [00 code] to 97 bytes with 0xCC.
export function decodeShopError(payload){
  return payload.length>=2&&payload[0]===0?payload[1]:null;
}

// getpacketcinfo() equipment blocks inside the 1374-byte sheet (2EE1/E42E/E52E).
export const EQUIPMENT_LAYOUT=Object.freeze({
  parts:{offset:77,names:['head','body','arm']},
  gear:{offset:441,names:['minibot','gun','efield','wing','shield','armpart','flag1','flag2']},
  pack:{offset:513,names:['passiveSkill','activeSkill','pack','transbot','merc','merc2']},
  coin:{offset:767,names:['headCoin','minibotCoin']},
});
export function decodeEquipment(sheet){
  if(sheet.length!==1374)return null;
  const out={};
  for(const [group,{offset,names}] of Object.entries(EQUIPMENT_LAYOUT))
    out[group]=Object.fromEntries(names.map((name,i)=>[name,sheet.readUInt32LE(offset+i*ITEM_STRIDE)]));
  return out;
}

export function decodeEquipmentMeta(sheet){
  if(sheet.length!==1374)return null;
  const out={};
  for(const [group,{offset,names}] of Object.entries(EQUIPMENT_LAYOUT))
    out[group]=Object.fromEntries(names.map((name,i)=>[name,item(sheet,offset+i*ITEM_STRIDE)]));
  return out;
}

export function decodeEquipError(payload){
  if(payload.length!==2||payload[0]!==0)return null;
  return {code:payload[1],reason:EQUIP_ERROR[payload[1]]??'error'};
}

// ---- Native requests (REA1756-1770). Every sender goes through 0x43b870,
// which writes the buffer as-is. DAT_00a90ec8 = client number, DAT_00a90eca =
// 23-byte account ('H' + login, as in 2afa), DAT_00a90ee1 = 15-byte name.
import {encodeNativeNameBuffer} from '../src/native-name-validation.js';
export const INVENTORY_COMMAND={OPEN_SHOP:0x2b51,BUY:0x2b02,SELL:0x2b03,COIN_BUY:0x2b04,EQUIP_PARTS:0x2afc,EQUIP_GEAR:0x2b32,EQUIP_PACK:0x2b34,UNEQUIP_PARTS:0x2afd,UNEQUIP_GEAR:0x2b33,UNEQUIP_PACK:0x2b35};
// Native client message ids raised before a request is sent.
export const INVENTORY_MESSAGE={LEVEL_LOW:93,PACK_LEVEL_LOW:95,NO_SELECTION:0x9c,WRONG_BOT:0x9d,NOT_WEARABLE:0x9e,NOTHING_EQUIPPED:0x9f,NO_GIGAS:0xc6,COIN_SHOP_CLOSED:0xc7,NO_COINS:0xc8,NOT_FOR_SALE:0x1cc,SELL_NOTHING:0xcd,NOT_SELLABLE:0xce};
function client(n){if(!Number.isInteger(n)||n<0||n>65535)throw new TypeError('Invalid client number');return n;}
function accountField(username){if(typeof username!=='string'||!/^[A-Za-z0-9_]{1,21}$/.test(username))throw new TypeError('Invalid account');return 'H'+username;}
function u32(v,label){if(!Number.isInteger(v)||v<0||v>0xffffffff)throw new TypeError('Invalid '+label);return v;}
// (page - 1) * 10 + selected cell, both from CInventory/CShop (+0x6e50/+0x6e54).
export function inventoryIndex(page,cell){if(!Number.isInteger(page)||page<1||!Number.isInteger(cell)||cell<0||cell>9)throw new TypeError('Invalid inventory cell');return (page-1)*10+cell;}

// 4faf40 CMyInfo -> shop: 25 bytes [client u16][account 23].
export function openShopRequest(clientNumber,username){const p=Buffer.alloc(0x19);p.writeUInt16LE(client(clientNumber),0);p.write(accountField(username),2,'latin1');return p;}
// 4e8330 CShop::RequestBuy: 42 bytes [account 23][name 15][item id u32].
export function buyRequest(username,name,itemId){const p=Buffer.alloc(0x2a);p.write(accountField(username),0,'latin1');p.set(encodeNativeNameBuffer(name,15),23);p.writeUInt32LE(u32(itemId,'item'),38);return p;}
// 4e8480 CShop::RequestBuyCoin (REA1838): 44 bytes [client u16][name 15][account 23][item id u32].
// The native pre-checks are DAT_00b17dc5 (msg 0xc7), coins DAT_00a91524 < item +0x29 (buyCoins, msg 0xc8)
// and item +0x32 == 0 (0x1cc); item 0x4c737c alone takes the 2b67 branch, which the supplied server lacks.
export function coinBuyRequest(clientNumber,username,name,itemId){const p=Buffer.alloc(0x2c);p.writeUInt16LE(client(clientNumber),0);p.set(encodeNativeNameBuffer(name,15),2);p.write(accountField(username),17,'latin1');p.writeUInt32LE(u32(itemId,'item'),40);return p;}
// 5305a0 CShop::RequestSell: 46 bytes [account 23][name 15][index i32][item id u32].
export function sellRequest(username,name,index,itemId){const p=Buffer.alloc(0x2e);p.write(accountField(username),0,'latin1');p.set(encodeNativeNameBuffer(name,15),23);p.writeInt32LE(u32(index,'index'),38);p.writeUInt32LE(u32(itemId,'item'),42);return p;}
// 4f99a0 CInventory::RequestWearParts. Parts: 29 bytes [client][account 23][index i32];
// gear 2b32 / pack 2b34: 21 bytes [client][index i32][name 15].
export function equipRequest(family,clientNumber,username,name,index){
  u32(index,'index');
  if(family==='parts'){const p=Buffer.alloc(0x1d);p.writeUInt16LE(client(clientNumber),0);p.write(accountField(username),2,'latin1');p.writeInt32LE(index,25);return {command:INVENTORY_COMMAND.EQUIP_PARTS,payload:p};}
  if(family==='gear'||family==='pack'){const p=Buffer.alloc(0x15);p.writeUInt16LE(client(clientNumber),0);p.writeInt32LE(index,2);p.set(encodeNativeNameBuffer(name,15),6);return {command:family==='gear'?INVENTORY_COMMAND.EQUIP_GEAR:INVENTORY_COMMAND.EQUIP_PACK,payload:p};}
  throw new TypeError('Invalid equip family');
}
// 4fa480 RequestRemoveParts: 29 bytes [client][account 23][part u32 (+0x3f10)].
// 4fa5a0 RequestRemoveAcce: 21 bytes [client][slot u32 (+0x3f18)][name 15].
// 4fa6c0 RequestRemoveSkillPack (REA1839): 2b35, 21 bytes [client][slot u32 (+0x3f20)][name 15].
export function unequipRequest(family,clientNumber,username,name,slot){
  u32(slot,'slot');
  if(family==='parts'){const p=Buffer.alloc(0x1d);p.writeUInt16LE(client(clientNumber),0);p.write(accountField(username),2,'latin1');p.writeUInt32LE(slot,25);return {command:INVENTORY_COMMAND.UNEQUIP_PARTS,payload:p};}
  if(family==='gear'||family==='pack'){const p=Buffer.alloc(0x15);p.writeUInt16LE(client(clientNumber),0);p.writeUInt32LE(slot,2);p.set(encodeNativeNameBuffer(name,15),6);return {command:family==='gear'?INVENTORY_COMMAND.UNEQUIP_GEAR:INVENTORY_COMMAND.UNEQUIP_PACK,payload:p};}
  throw new TypeError('Invalid unequip family');
}

// 4f99a0's switch on id / 1000000 (cases are category - 1). Parts carry the bot
// digit (id / 100000) % 10 and are refused with 0x9d for another bot.
export function nativeEquipFamily(itemId,botType){
  const category=Math.trunc(itemId/1000000);
  if(category===1||category===2||category===7){
    const bot=Math.trunc(itemId/100000)%10;
    if(bot!==0&&bot<4&&bot!==botType)return {error:INVENTORY_MESSAGE.WRONG_BOT};
    return {family:'parts'};
  }
  if(category===3||category===8)return {family:'gear'};
  if(category===4)return {family:'pack'};
  if(category===9){const sub=Math.trunc(itemId/10000)%10;if(sub===1)return {family:'parts'};if(sub===2||sub===7)return {family:'gear'};return {error:null};}
  return {error:INVENTORY_MESSAGE.NOT_WEARABLE};
}

// 49a2c0 RevivalPack -> 592f80(2): 2b36, 21 bytes [client u16][pack slot u32][name 15].
export const REVIVAL_PACK_COMMAND=0x2b36;
export function revivalPackRequest(clientNumber,name,slot=2){
  const p=Buffer.alloc(0x15);p.writeUInt16LE(client(clientNumber),0);p.writeUInt32LE(slot,2);p.set(encodeNativeNameBuffer(name,15),6);return p;
}

// ---- Coins, stash and delete-bot (2026-11-11 capstone trace, research/inventory-shop-findings.md).
// 0x2f37 (372F) dispatches through 428fc0 to 4fb010: byte 0 == 1 stores the
// u32 at payload +2 in DAT_00a91524 (the coin balance read by 4e8480/53325e).
export function decodeCoinBalance(payload){
  if(payload.length<6||payload[0]!==1)return null;
  return payload.readUInt32LE(2);
}
// CStash (536750 RequestPutIn / 536a30 RequestTakeOut): 27 bytes
// [client u16][account 23][cell u8 @25][tab u8 @26]. PutIn's cell is the
// inventory cell, TakeOut's the stash cell (+0x2c); tab is CStash+0x28.
export const STASH_COMMAND={PUT_IN:0x2b68,TAKE_OUT:0x2b69};
// 0x2f4d -> 434600 -> 5368a0 (ReplyPutIn), 0x2f4e -> 434670 -> 536b30 (ReplyTakeOut).
export const STASH_FRAME={PUT_IN:0x2f4d,TAKE_OUT:0x2f4e};
export const STASH_TABS=5,STASH_CELLS=10;
// The stash rides the character block: DAT_00a9120e (sheet +815) is the
// number of opened tabs and DAT_00a9120f (+816) holds 5 x 10 9-byte cells.
export const STASH_SHEET=Object.freeze({count:815,cells:816});
export function stashRequest(command,clientNumber,username,cell,tab){
  if(command!==STASH_COMMAND.PUT_IN&&command!==STASH_COMMAND.TAKE_OUT)throw new TypeError('Invalid stash command');
  if(!Number.isInteger(cell)||cell<0||cell>=STASH_CELLS||!Number.isInteger(tab)||tab<0||tab>=STASH_TABS)throw new TypeError('Invalid stash cell');
  const p=Buffer.alloc(0x1b);p.writeUInt16LE(client(clientNumber),0);p.write(accountField(username),2,'latin1');p[25]=cell;p[26]=tab;return p;
}
// Replies: [01][..][91 bytes copied to sheet +104 (marker + 10 inventory
// items)][tab u8 @0x5d][10 stash items @0x5e] = 184 bytes; [00 code] on refusal.
export function decodeStashReply(payload){
  if(payload.length>=2&&payload[0]!==1)return {ok:false,code:payload[1]};
  if(payload.length<0x5e+STASH_CELLS*ITEM_STRIDE)return null;
  const inventoryMeta=Array.from({length:INVENTORY_SLOTS},(_,i)=>item(payload,3+i*ITEM_STRIDE));
  const cellsMeta=Array.from({length:STASH_CELLS},(_,i)=>item(payload,0x5e+i*ITEM_STRIDE));
  return {ok:true,inventory:inventoryMeta.map(e=>e.id),inventoryMeta,tab:payload[0x5d],
    cells:cellsMeta.map(e=>e.id),cellsMeta};
}
export function decodeStash(sheet){
  if(sheet?.length!==1374)return null;
  const tabsMeta=Array.from({length:STASH_TABS},(_,t)=>Array.from({length:STASH_CELLS},(_,i)=>item(sheet,STASH_SHEET.cells+(t*STASH_CELLS+i)*ITEM_STRIDE)));
  return {count:Math.min(STASH_TABS,sheet[STASH_SHEET.count]),
    tabs:tabsMeta.map(row=>row.map(e=>e.id)),tabsMeta};
}
// 51aa50 CMyInfo delete bot: 2afb, 40 bytes [client u16][account 23][name 15];
// the supplied FB2A answers with sendBye(2) = E32E [01 00] (0x2ee3 -> 51ab40).
export const DELETE_BOT_COMMAND=0x2afb,DELETE_BOT_REPLY=0x2ee3;
export function deleteBotRequest(clientNumber,username,name){
  const p=Buffer.alloc(0x28);p.writeUInt16LE(client(clientNumber),0);p.write(accountField(username),2,'latin1');p.set(encodeNativeNameBuffer(name,15),25);return p;
}

// CStash::RequestBuyStash (5363c0 -> 53661f): 2b67, 29 bytes [client u16][account 23][0x4c737c u32].
// Reply 0x2f4c: [01][00][count u8] (3 bytes) on success; [00 code] on refusal.
export const STASH_BUY_COMMAND=0x2b67,STASH_BUY_FRAME=0x2f4c,STASH_ITEM_ID=5010300;
export function buyStashRequest(clientNumber,username,itemId=STASH_ITEM_ID){
  const p=Buffer.alloc(0x1d);p.writeUInt16LE(client(clientNumber),0);p.write(accountField(username),2,'latin1');p.writeUInt32LE(u32(itemId,'item'),25);return p;
}
export function decodeBuyStashReply(payload){
  if(!payload||payload.length<2)return null;
  if(payload[0]!==1)return {ok:false,code:payload[1]};
  if(payload.length<3)return null;
  return {ok:true,count:Math.min(STASH_TABS,payload[2])};
}

// CInventory::RequestCombine (4fd340): 2b70, 6 bytes [client u16][couponSlot u8][slot0 u8][slot1 u8][slot2 u8].
// Reply 0x2f55 (4fd4a0): [01 00][marker 02][10 x 9-byte inventory] = 93 bytes; [00 code] on refusal.
export const COMBINE_COMMAND=0x2b70,COMBINE_FRAME=0x2f55,COMBINATION_COUPON_ID=5041200;
export function combineRequest(clientNumber,couponSlot,slots){
  if(!Number.isInteger(couponSlot)||couponSlot<0||couponSlot>=INVENTORY_SLOTS)throw new TypeError('Invalid coupon slot');
  if(!Array.isArray(slots)||slots.length!==3)throw new TypeError('Combine requires 3 slots');
  for(const slot of slots)if(!Number.isInteger(slot)||slot<0||slot>=INVENTORY_SLOTS||slot===couponSlot)throw new TypeError('Invalid combine slot');
  if(new Set(slots).size!==3)throw new TypeError('Combine slots must be distinct');
  const p=Buffer.alloc(6);p.writeUInt16LE(client(clientNumber),0);p[2]=couponSlot;p[3]=slots[0];p[4]=slots[1];p[5]=slots[2];return p;
}
export function decodeCombineReply(payload){
  if(!payload||payload.length<2)return null;
  if(payload[0]!==1)return {ok:false,code:payload[1]};
  if(payload.length<3+INVENTORY_SLOTS*ITEM_STRIDE)return null;
  const meta=Array.from({length:INVENTORY_SLOTS},(_,i)=>item(payload,3+i*ITEM_STRIDE));
  return {ok:true,inventory:meta.map(e=>e.id),meta};
}

// CInventory::RequestClassChange (4fbf60): 2b72, 21 bytes [client u16][targetBot u32][name 15].
// Reply 0x2f57 (4fc050): [01 00][botType u16][00 00][02][10 x 9B inventory][3 x 9B parts] = 124 bytes; [00 code] on refusal.
export const TRANSFORM_COMMAND=0x2b72,TRANSFORM_FRAME=0x2f57,TRANSFORM_COUPON_ID=5010200;
export function transformRequest(clientNumber,targetBotType,name){
  if(![1,2,3].includes(targetBotType))throw new TypeError('Invalid target bot type');
  const p=Buffer.alloc(0x15);p.writeUInt16LE(client(clientNumber),0);p.writeUInt32LE(targetBotType,2);p.set(encodeNativeNameBuffer(name,15),6);return p;
}
export function decodeTransformReply(payload){
  if(!payload||payload.length<2)return null;
  if(payload[0]!==1)return {ok:false,code:payload[1]};
  if(payload.length<124)return null;
  const botType=payload.readUInt16LE(2);
  const inventoryMeta=Array.from({length:INVENTORY_SLOTS},(_,i)=>item(payload,7+i*ITEM_STRIDE));
  const partsMeta=Array.from({length:3},(_,i)=>item(payload,97+i*ITEM_STRIDE));
  return {ok:true,botType,inventory:inventoryMeta.map(e=>e.id),inventoryMeta,
    parts:{head:partsMeta[0].id,body:partsMeta[1].id,arm:partsMeta[2].id},partsMeta};
}
