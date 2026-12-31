import {syncCharacterDisplayName,removeCharacterDisplayName} from './ko-catalog-db.mjs';
import {localizeItemCatalogue,koSystemMessage,koNativeMessage} from '../src/ko-text.js';
import {isChatText,isChatMessageText,decodeChatText} from '../src/ko-wire.js';
import net from 'node:net';
import { createHmac, randomBytes } from 'node:crypto';
import { EventEmitter, on } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import fs from 'node:fs/promises';
import {SECTOR_OPENING_MS} from '../src/sector-clock.js';
import {SECTOR_REVIVAL_EVENT,SECTOR_NET_SYS_STATE_COMMAND,SECTOR_NET_SYS_STATE_REPLY,sectorNetSysState,decodeSectorNetSysStateReply} from './native-wire.mjs';
import {SECTOR_CHAT_MAX_LENGTH} from '../src/sector-chat.js';
import {MATCH_CHAT_MACRO_KEYS,MATCH_CHAT_MACRO_MAX_LENGTH} from '../src/match-chat-macros.js';
import {SECTOR_ITEM_GRANT,SECTOR_ITEM_AWARD_DURATION,decodeSectorItemGrant,sectorItemAwardText} from '../src/sector-item-award.js';
import {LOBBY_ROOM_MAX_PAGE,NATIVE_LOBBY_CHAT_MAX_LENGTH} from '../src/native-ui-layout.js';
import {HP_PACK_IDS,nativeRevivalPackReady} from '../src/sector-active-skill.js';
import {validateNativeName,decodeNativeNameBuffer} from '../src/native-name-validation.js';
import {sectorEquippedParts} from '../src/sector-equipment.js';
import {decodeSectorResultSlots} from '../src/sector-result.js';
import { FrameDecoder, encodeFrame, loginLocal, discoverChannelsLocal, ProtocolError } from './legacy-protocol.mjs';
import { gameHello, characterSheet, roomList, clampRoomPage, createCharacter as nativeCreateCharacter, createRoom, joinRoom, roomPasswordUpdate, quickJoin, resolveQuickJoinRule, NATIVE_QUICK_JOIN_WIRE, leaveRoom, roomMap, roomReady, roomSlotToggle, roomKick, encodeMatchStart, sectorStart, sectorLoaded, GAME_HIT_INFO_COMMAND, gameHitInfo, sectorDie, sectorClear, baseWin, sectorResult, sectorMonsterDie, decodeSectorMonsterDie, sectorPickup, decodeSectorPickup,sectorResultPoll, sectorDeathCheck, userInfoRequest, encodeUserInfo, decodeUserInfo, NATIVE_CHAT_TYPE, encodeChatPacket, friendRequestSimple, friendReplyRequest, decodeFriendList, decodeFriendInvite, tradeInviteRequest, tradeInviteResponse, decodeTradeInviteResponse, tradeCompleteRequest, tradeAcceptRequest, tradeCancelRequest, tradeChatPacket, decodeTradeState, decodeTradeFlags, decodeTradeResult, GUILD_CREATE_MIN_LEVEL, GUILD_CREATE_COST, GUILD_EXPANSION_TIERS, guildNameRequest, guildIdentityRequest, guildInviteRequest, guildInviteResponse, guildMemberActionRequest, guildExpandRequest, guildNoticeRequest, decodeGuildStateReply, decodeGuildInfoReply, decodeGuildMemberList, decodeGuildRequestList, decodeGuildSimpleResult, memoListRequest, memoSendRequest, memoReadRequest, memoDeleteRequest, decodeMemoListReply, decodeMemoBodyReply, decodeMemoDeleteReply, decodeMemoUnreadCount, giftListRequest, giftSendRequest, shopGiftRequest, giftClaimRequest, giftDeleteRequest, decodeGiftListReply, decodeGiftBalanceReply, rankListRequest, decodeRankListReply, DEBUG_ADJUST_OP, debugAdjustRequest, decodeDebugAdjustReply, BLOCK_ADD_COMMAND, BLOCK_DELETE_COMMAND, BLOCK_LIST_REPLY_COMMAND, BLOCK_ADD_REPLY_COMMAND, BLOCK_DELETE_REPLY_COMMAND, BLOCK_LIST_MAX_ENTRIES, blockAddRequest, blockDeleteRequest, decodeBlockListReply, decodeBlockMutateReply } from './native-wire.mjs';
import { containsProfanity, loadEffectiveSlangs, NATIVE_PROFANITY_ERROR } from './profanity-filter.mjs';
import {decodeRoomState,decodeRoomPlayer,roomRejection,NATIVE_ROOM_ERROR_CODES,validateRoomStart} from './room-state.mjs';
import {SECTOR_LUCKY_WINDOW_MS} from '../src/sector-lucky.js';
import {lobbyEntry,lobbyIdentity,decodeLobbyRoster,encodeChatWhisper,decodeChatWhisper} from './native-wire.mjs';
import {offShopItemIndex} from '../src/debug-items.js';
import {DEBUG_GRANT_COMMAND,DEBUG_GRANT_REPLY,debugGrantRequest,decodeDebugGrantReply} from './native-inventory.mjs';
import {defaultAccountAdmin} from './account-admin.mjs';
import {readServerConfig,readServerConfigSync,SERVER_CONFIG_DEFAULTS} from './server-config.mjs';
const mapTables=JSON.parse(await fs.readFile(new URL('../assets/ui/maps.json',import.meta.url),'utf8')).tables;
const {finalObjectives:sectorFinalObjectives,defeatForms:sectorDefeatForms}=JSON.parse(await fs.readFile(new URL('../assets/ui/sector-drop-sources.json',import.meta.url),'utf8'));
const sectorConfirmedForm=(sector,id)=>sector.confirmedKillForms?.[id]??(sector.confirmedKillIds?.has(id)?0:-1);
const sectorFinalForm=(sector,id)=>(sectorDefeatForms[sector.map]?.[id]?.length??1)-1;
const itemCatalogue=localizeItemCatalogue(JSON.parse(await fs.readFile(new URL('../assets/ui/items.json',import.meta.url),'utf8')));
const itemsById=new Map(itemCatalogue.items.map(i=>[i.id,i]));
const offShopItems=offShopItemIndex(itemCatalogue);
const INVENTORY_LEVEL_TEXT={[INVENTORY_MESSAGE.LEVEL_LOW]:'아이템 장착에 필요한 레벨이 부족합니다.',[INVENTORY_MESSAGE.PACK_LEVEL_LOW]:'스킬팩 장착에 필요한 레벨이 부족합니다.'};

const text = (data, start=0, length=data.length-start) => data.subarray(start,start+length).toString('latin1').split('\0')[0];
const fail = (code,message) => new ProtocolError(code,message);
const GATEWAY_CHANNEL_PORT = 11003;
const GATEWAY_CHANNEL_CHALLENGE = 0xf001;

import {revivalPackRequest,INVENTORY_FRAME,INVENTORY_SLOTS,BALANCE_FRAMES,INVENTORY_COMMAND,INVENTORY_MESSAGE,decodeInventoryList,decodeInventoryBalance,decodeShopError,decodeEquipment,decodeEquipmentMeta,decodeEquipError,decodeCoinBalance,STASH_COMMAND,STASH_FRAME,STASH_BUY_COMMAND,STASH_BUY_FRAME,STASH_ITEM_ID,stashRequest,decodeStashReply,decodeStash,buyStashRequest,decodeBuyStashReply,COMBINE_COMMAND,COMBINE_FRAME,combineRequest,decodeCombineReply,TRANSFORM_COMMAND,TRANSFORM_FRAME,transformRequest,decodeTransformReply,DELETE_BOT_COMMAND,DELETE_BOT_REPLY,deleteBotRequest,openShopRequest,buyRequest,coinBuyRequest,sellRequest,equipRequest,unequipRequest,nativeEquipFamily} from './native-inventory.mjs';
// BotClass.equip/deequip reply headers per request (E42E/E52E/192F/1A2F/1B2F).
const EQUIP_REPLY={[INVENTORY_COMMAND.EQUIP_PARTS]:0x2ee4,[INVENTORY_COMMAND.UNEQUIP_PARTS]:0x2ee5,[INVENTORY_COMMAND.EQUIP_GEAR]:0x2f19,[INVENTORY_COMMAND.UNEQUIP_GEAR]:0x2f1a,[INVENTORY_COMMAND.EQUIP_PACK]:0x2f1b,[INVENTORY_COMMAND.UNEQUIP_PACK]:0x2f1c};
const SHEET_REPLIES=Object.values(EQUIP_REPLY);
export function decodeCharacter(data) {
  if (data.length!==1374) throw fail('BAD_CHARACTER','Unexpected character record length');
  if (data[0]===0 && data[1]===0x35) return null;
  if (data.readUInt16LE(0)!==1) throw fail('BAD_CHARACTER','Unrecognized character record status');
  return {name:decodeNativeNameBuffer(data.subarray(2,17)),type:data.readUInt16LE(17),exp:data.readUInt32LE(19),level:data.readUInt16LE(23),hp:data.readUInt16LE(25),gigas:data.readUInt32LE(195),
    speed:data.readInt16LE(45),attackMin:data.readInt16LE(27),attackMax:data.readInt16LE(29),guardReduction:data.readInt16LE(35),criticalChance:data.readInt16LE(39),
    transformedAttackMin:data.readInt16LE(31),transformedAttackMax:data.readInt16LE(33),
    transformGaugeCapacity:data.readInt16LE(37),transBotAttack:data.readInt16LE(49),
    preparationSpeed:data.readInt16LE(51),alternateChance:data.readInt16LE(43),
    evade:data.readInt16LE(41),transDefense:data.readInt16LE(47),activeSkill:data.readInt32LE(522),
    // getpacketcinfo(): +51 transspeed, +53 rangeatt, +55 luk, +57 botstract (u32);
    // CMyInfo 519900..51a0e6 draws them at (345,337), (345,264), (345,397), (65,511).
    transSpeed:data.readInt16LE(51),rangeAttack:data.readInt16LE(53),luck:data.readInt16LE(55),botStract:data.readUInt32LE(57),
    stash:decodeStash(data),
    // Pack slot 2 (0xa910f2 id, 0xa910f6 count): the RevivalPack test in 49a2c0.
    revivalPack:data.readInt32LE(531),revivalPackCount:data.readInt32LE(535),
    equipment:[0,1,2].map(i=>data.readUInt32LE(77+i*9))};
}

export function decodeRooms(data) {
  if (data.length!==290 || data.readUInt16LE(0)!==1) throw fail('BAD_ROOMS','Unrecognized room-list record');
  return Array.from({length:6},(_,i)=>{
    const p=2+i*48;
    const number=data.readUInt16LE(p);if (!number) return null;
    return {number,index:i,rule:data[p+40],name:decodeChatText(data.subarray(p+2,p+29)),locked:Boolean(data[p+29]),capacity:data[p+41],status:data[p+42],level:data[p+43],minLevel:data[p+44],maxLevel:data[p+45]};
  }).filter(Boolean);
}

export function decodeSectorResult(payload,slot,previousGigas,elapsedMs){
  if(payload.length<0xfa||payload[0]!==1||!Number.isInteger(slot)||slot<0||slot>7)
    throw fail('BAD_SECTOR','The server did not supply a Sector result');
  const word=offset=>payload.readUInt16LE(offset+slot*2);
  const baseExp=word(0x76),partyExp=word(0xda),coinExp=word(0xea);
  const points=payload[0x5e+slot]!==0?Math.trunc(payload.readInt16LE(0x96+slot*2)*1.5)&0xffff:word(0x96);
  return {gigas:(payload.readUInt32LE(4)-previousGigas)&0xffff,baseExp,partyExp,coinExp,
    totalExp:(baseExp+partyExp+coinExp)&0xffff,points,
    playerKills:word(0xb6),mobKills:word(0xc6),levelUp:payload[0x66+slot]!==0,elapsedMs};
}

const NATIVE_TRADE_INSTRUCTIONS = Object.freeze([
  '[Trading Instructions]',
  '1. Select goods to trade.',
  '2. Press the [Complete] button to confirm your choices.',
  '3. When your choices are confirmed, the other player can see the goods offered.',
  '4. The other player should also confirm goods for you to see.',
  '5. Check to make sure the expected goods are present.',
  '6. If you press the [Complete] button at this time, the trade will be canceled.',
  '7. If you are satisfied, press the [ACCEPT] button.',
  '8. When the other player presses the [ACCEPT] button, the trade will be finalized.',
]);
const emptyGuildState = () => ({ guildId: 0, status: 0, isMaster: false, name: '', master: '', createdAt: '', memberCount: 0, maxMembers: 10, points: 0, rank: 0, notice: '', members: [], requests: [] });

export const FRIEND_REQUEST_TIMEOUT_MS = 20000;

export class GameConnection extends EventEmitter {
  roomChatSequence=0;
  constructor({serverConfigFile,profanityOverridesFile}={}) { super();this.sessionId=randomBytes(8).toString('hex');this.stateVersion=0;this.serverConfigFile=serverConfigFile;this.profanityOverridesFile=profanityOverridesFile;this.frames=[];this.decoder=new FrameDecoder();this.connected=false;this.character=null;this.rooms=[];this.players=[];this.messages=[];this.pendingWhisperRecipients=[];this.ready=false;this.clientNumber=0;this.room=null;this.sector=null;this.currentMap=0;this.friends=[];this.friendRequest=null;this.friendRequestTimer=null;this.tradeInvite=null;this.trade=null;this.guild=emptyGuildState();this.guildInvite=null;this.lastGuildEvent=null;this.lastTradeEvent=null;this.lastRoomEvent=null;this.lastRoomLeave=null;this.isGm=false;this.memos=[];this.unreadMemos=0;this.lastMemo=null;this.lastMemoEvent=null;this.gifts=[];this.lastGiftEvent=null;this.rankings={tab:0,entries:[]};this.blockedUsers=[]; }
  assertCleanText(value){
    if(this.getLiveServerConfig().profanityFilterEnabled!==false){
      const catalog=this.profanityOverridesFile?loadEffectiveSlangs({overridesFile:this.profanityOverridesFile}):loadEffectiveSlangs();
      if(containsProfanity(value,catalog)){
        throw fail('PROFANITY_BLOCKED',NATIVE_PROFANITY_ERROR);
      }
    }
  }
  getLiveServerConfig(){return readServerConfigSync(this.serverConfigFile);}
  isSectorLevelGateBypassed(){
    const mode=this.getLiveServerConfig().sectorLevelGate;
    if(mode==='bypass')return true;
    if(mode==='enforce')return false;
    return process.env.BOTS_SECTOR_IGNORE_LEVEL==='1';
  }
  clearFriendRequestTimer() {
    if (this.friendRequestTimer) { clearTimeout(this.friendRequestTimer); this.friendRequestTimer = null; }
  }
  expireFriendRequest(requester) {
    this.clearFriendRequestTimer();
    if (!this.friendRequest || this.friendRequest.requester !== requester) return;
    this.friendRequest = null;
    if (this.connected && this.character) {
      try { this.send(0x2b24, friendReplyRequest(this.clientNumber, false, this.character.name, requester)); } catch {}
    }
  }
  connect(gatewayKey) {
    return new Promise((resolve,reject)=>{
      const socket=this.socket=net.createConnection({host:'127.0.0.1',port:gatewayKey ? GATEWAY_CHANNEL_PORT : 11002});
      socket.setNoDelay?.(true);
      const timer=setTimeout(()=>{this.close();reject(fail('TIMEOUT','Local game server did not respond'));},4000);
      const finishConnect=challenge=>{clearTimeout(timer);this.connected=true;resolve(challenge);};
      socket.once('connect',()=>{if(this.socket===socket&&!gatewayKey)finishConnect();});
      socket.on('error',error=>{clearTimeout(timer);if(this.socket!==socket)return;this.lastError='Local game connection unavailable';this.emit('fault',error);reject(fail('GAME_UNAVAILABLE',this.lastError));});
      socket.once('close',()=>{
        clearTimeout(timer);
        if(this.socket===socket)this.close();
        reject(fail('DISCONNECTED','Game connection closed during channel entry'));
      });
      socket.on('data',chunk=>{
        if(this.socket!==socket)return;
        try {
          for(const frame of this.decoder.push(chunk)) {
            if(gatewayKey&&!this.connected) {
              if(frame.commandId!==GATEWAY_CHANNEL_CHALLENGE||frame.payload.length!==32)
                throw fail('BAD_CHANNEL_CHALLENGE','Invalid gateway channel challenge');
              finishConnect(frame.payload);
              continue;
            }
            this.consume(frame);
            this.emit('frame',frame);
          }
        } catch(error) {reject(error);this.lastError=error.message;this.emit('fault',error);this.close();}
      });
    });
  }
  consume(frame) {
    const {commandId:id,payload:p}=frame;
    if(id!==1)this.stateVersion++;
    this.frames.push({command:frame.wireCommand,bytes:p.length});if(this.frames.length>64)this.frames.shift();
    if(id===1 && p.length===1 && p[0]===0xcc) this.send(2,Buffer.from([0xcc]));
    if(id===0x2ee0 && p.length===4)this.clientNumber=p.readUInt16LE(0);
    if(id===0x2ee1){this.character=decodeCharacter(p);this.equipment=this.character?decodeEquipment(p):null;this.equipmentMeta=this.character?decodeEquipmentMeta(p):null;}
    this.consumeInventory(id,p);
    if(id===0x2eef)this.rooms=decodeRooms(p);
    if(id===0x2ef2){
      const roster=decodeLobbyRoster(p);
      if(roster)this.players=roster;
    }
    if(id===0x0840 && p.length===1)this.ready=true;
    if(id===0x271a && p.length>=6){
      const color=p.readUInt16LE(4);
      const chatText=decodeChatText(p.subarray(6));
      const message={color,text:color===2||color===7?koSystemMessage(chatText):chatText};
      if(!this.sector&&this.room&&color===NATIVE_CHAT_TYPE.ALL)message.roomChatSequence=++this.roomChatSequence;
      this.appendChat(message);
      if(color===NATIVE_CHAT_TYPE.GUILD_NOTICE&&this.guild?.status===2){
        const prefix='[Guild Notice] ';
        if(chatText.startsWith(prefix))this.guild={...this.guild,notice:chatText.slice(prefix.length)};
      }
      if(this.sector&&this.sector.phase!=='result'&&chatText){
        const history=this.sector.chat??[];
        const sequence=(history.at(-1)?.sequence??0)+1;
        this.sector.chat=[...history,{color,text:chatText,sequence}].slice(-100);
      }
    }
    if(id===0x2f0e||id===0x2f0c||id===0x2f0d){
      const res=decodeFriendList(p);
      if(res.ok)this.friends=res.friends;
      this.emit('friendResult',{commandId:id,...res});
    }
    if(id===0x2f0f){
      const inv=decodeFriendInvite(p);
      if(inv){
        if(this.friendRequest&&this.friendRequest.expiresAt<=Date.now()){
          this.clearFriendRequestTimer();
          this.friendRequest=null;
        }
        const busy=Boolean(this.room||this.sector||this.trade||this.friendRequest||this.tradeInvite||this.guildInvite);
        if(busy&&this.character)this.send(0x2b24,friendReplyRequest(this.clientNumber,false,this.character.name,inv.requester));
        else{
          this.clearFriendRequestTimer();
          this.friendRequest={requester:inv.requester,expiresAt:Date.now()+FRIEND_REQUEST_TIMEOUT_MS};
          this.friendRequestTimer=setTimeout(()=>this.expireFriendRequest(inv.requester),FRIEND_REQUEST_TIMEOUT_MS);
          this.friendRequestTimer.unref?.();
        }
      }
    }
    if(id===0x2b53&&p.length>=17){
      const sender=decodeNativeNameBuffer(p.subarray(2,17));
      if(sender){
        const busy=Boolean(this.room||this.sector||this.trade||this.tradeInvite||this.friendRequest||this.guildInvite);
        if(busy&&this.character)this.send(0x2f39,tradeInviteResponse({ok:false,reason:0,clientNumber:this.clientNumber,myName:this.character.name,partnerName:sender}));
        else this.tradeInvite={sender,expiresAt:Date.now()+10000};
      }
    }
    if(id===0x2f39){
      const res=decodeTradeInviteResponse(p);
      if(res){
        if(res.ok){
          const own=(this.character?.name??'').toLowerCase();
          const partner=res.senderName&&res.senderName.toLowerCase()!==own?res.senderName:res.targetName;
          const blankItems=()=>[{id:0,days:0,flag:0},{id:0,days:0,flag:0},{id:0,days:0,flag:0}];
          this.tradeInvite=null;
          this.trade={partner,myComplete:false,myAccept:false,oppComplete:false,oppAccept:false,myOffer:{items:blankItems(),gigas:0,botstract:0},oppOffer:{items:blankItems(),gigas:0,botstract:0},chat:[...NATIVE_TRADE_INSTRUCTIONS],updatedAt:Date.now()};
        }
        this.emit('tradeInviteReply',res);
      }
    }
    if(id===0x2735){
      const st=decodeTradeState(p);
      if(st&&this.trade){
        this.trade.oppOffer=st.oppOffer;
        if(this.trade.myComplete)this.trade.myOffer=st.myOffer;
        this.trade.updatedAt=Date.now();
      }
    }
    if(id===0x2736){
      const fl=decodeTradeFlags(p);
      if(fl&&this.trade){
        this.trade.myComplete=fl.myComplete;
        this.trade.myAccept=fl.myAccept;
        this.trade.oppComplete=fl.oppComplete;
        this.trade.oppAccept=fl.oppAccept;
        this.trade.updatedAt=Date.now();
      }
    }
    if(id===0x2733){
      const done=decodeTradeResult(p);
      if(done?.ok){
        this.inventory=done.items;
        this.inventoryMeta=done.meta;
        if(this.character){this.character.gigas=done.gigas;this.character.botStract=done.botstract;}
        this.trade=null;
        this.lastTradeEvent={type:'completed',at:Date.now()};
      }
    }
    if(id===0x2734){
      this.trade=null;
      this.tradeInvite=null;
      this.lastTradeEvent={type:'cancelled',at:Date.now()};
    }
    if(id===0x2737){
      const msg=decodeChatText(p);
      if(msg&&this.trade){
        this.trade.chat=[...this.trade.chat,msg].slice(-80);
        this.trade.updatedAt=Date.now();
      }
    }
    if(id===0x2f46){
      const gs=decodeGuildStateReply(p);
      if(gs){
        const prevStatus=this.guild.status;
        this.guild={...this.guild,guildId:gs.guildId,status:gs.status,isMaster:gs.isMaster,name:gs.name};
        if(gs.status!==2){
          this.guild.members=[];this.guild.requests=[];
          if(prevStatus===2){this.guild.master='';this.guild.createdAt='';this.guild.memberCount=0;this.guild.maxMembers=10;this.guild.points=0;this.guild.rank=0;this.guild.notice='';}
        }
        if(this.character)this.character.guild=gs.status===2?gs.name:'';
      }
    }
    if(id===0x2f45){
      const gi=decodeGuildInfoReply(p);
      if(gi)this.guild={...this.guild,...gi};
    }
    if(id===0x2f48){
      this.guild={...this.guild,members:decodeGuildMemberList(p)};
    }
    if(id===0x2f49){
      if(p.length>=25)this.guild={...this.guild,requests:decodeGuildRequestList(p)};
      else if(p.length>=2&&[1,2,3].includes(p[0]))this.lastGuildEvent={code:p[0],at:Date.now()};
    }
    if(id===0x2b62&&p.length>=17){
      const inviter=decodeNativeNameBuffer(p.subarray(2,17));
      if(inviter){
        const busy=Boolean(this.room||this.sector||this.trade||this.tradeInvite||this.friendRequest||this.guildInvite||this.guild.status!==0);
        if(busy&&this.character)this.send(0x2f47,guildInviteResponse({ok:false,reason:0,clientNumber:this.clientNumber,myName:this.character.name,inviterName:inviter}));
        else this.guildInvite={inviter,expiresAt:Date.now()+10000};
      }
    }
    if(id===0x2f47){
      const r=decodeTradeInviteResponse(p);
      if(r){
        if(r.ok&&this.character&&this.guild.status===2&&this.guild.isMaster&&r.senderName){
          this.send(0x2b58,guildMemberActionRequest(this.clientNumber,this.guild.guildId,this.character.name,r.senderName));
        }
        this.emit('guildInviteReply',r);
      }
    }
    if(id===0x2f10){
      const mr=decodeMemoListReply(p);
      if(mr.ok)this.memos=mr.memos;
    }
    if(id===0x2f11&&p.length>=4&&p[0]===1){
      const sub=p.readUInt16LE(2);
      this.lastMemoEvent={type:sub===2?'arrived':'sent',at:Date.now()};
    }
    if(id===0x2f12){
      const mb=decodeMemoBodyReply(p);
      if(mb.ok)this.lastMemo={sender:mb.sender,message:mb.message};
    }
    if(id===0x2f13){
      const md=decodeMemoDeleteReply(p);
      if(md.ok&&md.memoId)this.memos=this.memos.filter(m=>m.id!==md.memoId);
    }
    if(id===0x2f14){
      this.unreadMemos=decodeMemoUnreadCount(p);
    }
    if(id===0x2f15){
      const gl=decodeGiftListReply(p);
      if(gl.ok)this.gifts=gl.gifts;
    }
    if(id===0x2f16||id===0x2f18){
      const gb=decodeGiftBalanceReply(p);
      if(gb.ok&&gb.items){
        this.inventory=gb.items;this.inventoryMeta=gb.meta;
        if(this.character){this.character.gigas=gb.gigas;this.character.botStract=gb.botstract;}
      }
    }
    if(id===0x2f4b&&p.length>=1&&p[0]===1){
      this.lastGiftEvent={type:'shop-sent',at:Date.now()};
    }
    if(id===BLOCK_LIST_REPLY_COMMAND){
      const parsed=decodeBlockListReply(p);
      if(parsed.status===1)this.blockedUsers=parsed.users;
    }
    if(id===BLOCK_ADD_REPLY_COMMAND){
      const parsed=decodeBlockMutateReply(p);
      if(parsed.status===1&&parsed.name){
        const lower=parsed.name.toLowerCase();
        if(!this.blockedUsers.some(u=>u.toLowerCase()===lower)&&this.blockedUsers.length<BLOCK_LIST_MAX_ENTRIES){
          this.blockedUsers=[...this.blockedUsers,parsed.name];
        }
      }
    }
    if(id===BLOCK_DELETE_REPLY_COMMAND){
      const parsed=decodeBlockMutateReply(p);
      if(parsed.status===1&&parsed.name){
        const lower=parsed.name.toLowerCase();
        this.blockedUsers=this.blockedUsers.filter(u=>u.toLowerCase()!==lower);
      }
    }
    if(id===0x2f59){
      const rk=decodeRankListReply(p);
      if(rk.ok)this.rankings={tab:rk.tab,entries:rk.entries.map(r=>({...r,botTypeName:({1:'패치',2:'서지',3:'램'})[r.botType]??''}))};
    }
    if(id===0x2f5a){
      const dbg=decodeDebugAdjustReply(p);
      if(dbg.ok){
        if(this.character){
          this.character.level=dbg.level;
          this.character.exp=dbg.exp;
          this.character.hp=dbg.hp;
          this.character.attackMin=dbg.attackMin;
          this.character.attackMax=dbg.attackMax;
          this.character.transformedAttackMin=dbg.transformedAttackMin;
          this.character.transformedAttackMax=dbg.transformedAttackMax;
          this.character.gigas=dbg.gigas;
        }
        this.coins=dbg.coins;
        if(this.room?.players&&this.character?.name){
          const me=this.room.players.find(pl=>pl.name===this.character.name);
          if(me)me.level=dbg.level;
        }
      }
    }
    if(id===0x2f2b){
      const decoded=decodeChatWhisper(p);
      if(decoded){
        const now=Date.now();
        this.pendingWhisperRecipients=(this.pendingWhisperRecipients??[]).filter(item=>now-item.at<=15000);
        let message=decoded;
        if(decoded.whisperError){
          message={...decoded,text:koSystemMessage(decoded.text)};
          this.pendingWhisperRecipients.shift();
        }else if(decoded.whisper&&decoded.sender&&this.character?.name&&decoded.sender.toLowerCase()===this.character.name.toLowerCase()&&this.pendingWhisperRecipients.length){
          let matchIdx=this.pendingWhisperRecipients.findIndex(item=>item.text===decoded.text);
          if(matchIdx<0)matchIdx=0;
          const [matched]=this.pendingWhisperRecipients.splice(matchIdx,1);
          if(matched?.recipient)message={...decoded,recipient:matched.recipient};
        }
        this.appendChat(message);
        if(this.sector&&this.sector.phase!=='result'&&message.text){
          const history=this.sector.chat??[];
          const sequence=(history.at(-1)?.sequence??0)+1;
          const sectorEntry=message.whisperError
            ?{color:4,text:message.text,whisperError:true,sequence}
            :{color:3,text:message.text,sender:message.sender,...(message.recipient?{recipient:message.recipient}:{}),whisper:true,sequence};
          this.sector.chat=[...history,sectorEntry].slice(-100);
        }
      }
    }
    if(id===0x2727 && p.length>=19){const name=decodeNativeNameBuffer(p.subarray(2,17));if(name){this.players=this.players.filter(x=>x.name!==name);if(p[18]===1)this.players.push({name,type:p[17]});}}
    if(id===0x2f28 && p.length===1715 && p.readUInt16LE(0)===1){this.room=decodeRoomState(p);this.room.ownSlot=this.room.players.find(x=>x.name===this.character?.name)?.slot??-1;this.currentMap=this.room.map;}
    if(id===0x2f38 && p.length>=2 && this.room && p[0]===1){
      const pw=decodeChatText(p.subarray(2));
      this.room.password=pw;this.room.locked=Boolean(pw);
    }
    if(id===0x2f4a && p.length===4 && p.readUInt16LE(0)===1){this.currentMap=p.readUInt16LE(2);if(this.room)this.room.map=this.currentMap;}
    if(id===0x2729 && p.length===208 && this.room){const player=decodeRoomPlayer(p);if(player){const existed=this.room.players.some(x=>x.slot===player.slot);this.room.players=this.room.players.filter(x=>x.slot!==player.slot);this.room.players.push(player);if(!existed&&player.slot!==this.room.ownSlot&&player.name)this.appendChat({color:2,text:koSystemMessage(`${player.name} has entered.`),system:true});}}
    if(id===0x2f20 && p.length===10 && this.room){
      const slot=p.readUInt16LE(0),action=p.readUInt16LE(4),value=p.readUInt32LE(6);
      if(action===0){
        const closed=new Set(this.room.closedSlots??[]);
        if(value)closed.add(slot);else closed.delete(slot);
        this.room.closedSlots=[...closed].sort((a,b)=>a-b);
      }else if(action===2){
        const player=this.room.players.find(x=>x.slot===slot);
        if(player)player.position=(player.host?0x70:0x50)|(value?1:0);
      }else{
        const player=this.room.players.find(x=>x.slot===slot);
        if(player)player.ready=Boolean(value);
      }
    }
    if(id===0x2f21 && p.length>=4 && this.room){
      const slot=p.readUInt16LE(2);
      if(slot===this.room.ownSlot){
        this.lastRoomLeave={number:this.room.number,slot:this.room.ownSlot,run:this.sector?.run??null};
        this.sectorDeathWait?.abort();
        this.room=null;this.sector=null;this.messages=[];this.currentMap=0;
        this.lastRoomEvent={type:'kicked',code:131,at:Date.now()};
        if(this.socket&&this.connected&&this.ready&&this.character){
          this.send(0x2b0a,roomList(this.clientNumber,clampRoomPage(this.lobbyPage??0),this.lobbyMode??1,this.character.name));
        }
      }else{
        const kicked=this.room.players.find(player=>player.slot===slot);
        const hadLiving=this.hasLivingSectorPlayer();
        this.room.players=this.room.players.filter(player=>player.slot!==slot);
        if(kicked?.name)this.appendSectorSystemChat(`${kicked.name} has exited.`,2);
        if(this.sector?.deadSlots)this.sector.deadSlots=this.sector.deadSlots.filter(dead=>dead!==slot);
        if(hadLiving)this.openTeamDefeatWindow();
      }
    }
    if(id===0x272e && p.length===12 && this.room){
      const slot=p[2];
      if(slot===this.room.ownSlot){
        this.lastRoomLeave={number:this.room.number,slot:this.room.ownSlot,run:this.sector?.run??null};
        this.sectorDeathWait?.abort();this.room=null;this.sector=null;
      }
      else{
        const leaver=this.room.players.find(player=>player.slot===slot);
        const hadLiving=this.hasLivingSectorPlayer();
        this.room.players=this.room.players.filter(player=>player.slot!==slot);
        for(const player of this.room.players){
          player.position=p[4+player.slot];
          player.host=(player.position&0x20)!==0;
        }
        if(leaver?.name)this.appendSectorSystemChat(`${leaver.name} has exited.`,2);
        if(this.sector?.deadSlots)this.sector.deadSlots=this.sector.deadSlots.filter(dead=>dead!==slot);
        if(hadLiving)this.openTeamDefeatWindow();
      }
    }
    if(id===SECTOR_NET_SYS_STATE_REPLY && p.length>=2 && this.room){
      if(this.sector)this.sector.netSysStateReported=false;
      let slot;
      try{({slot}=decodeSectorNetSysStateReply(p));}catch{return;}
      if(slot===this.room.ownSlot){
        this.lastRoomLeave={number:this.room.number,slot:this.room.ownSlot,run:this.sector?.run??null};
        this.sectorDeathWait?.abort();
        this.room=null;this.sector=null;this.messages=[];this.currentMap=0;
        this.lastRoomEvent={type:'net-sys-state',code:28,message:'Due to system overload, the game is temporarily unavailable.',at:Date.now()};
        if(this.socket&&this.connected&&this.ready&&this.character){
          this.send(0x2b0a,roomList(this.clientNumber,clampRoomPage(this.lobbyPage??0),this.lobbyMode??1,this.character.name));
        }
      }else{
        const evicted=this.room.players.find(player=>player.slot===slot);
        const hadLiving=this.hasLivingSectorPlayer();
        this.room.players=this.room.players.filter(player=>player.slot!==slot);
        if(evicted?.host&&this.room.players.length){
          // The staged channel promotes the lowest occupied slot. 2f2e carries only the evicted slot.
          const successor=this.room.players.reduce((lowest,player)=>player.slot<lowest.slot?player:lowest);
          successor.host=true;
          successor.position=0x70|(successor.position&1);
        }
        if(evicted?.name)this.appendSectorSystemChat(`${evicted.name} has exited.`,2);
        if(this.sector?.deadSlots)this.sector.deadSlots=this.sector.deadSlots.filter(dead=>dead!==slot);
        if(hadLiving)this.openTeamDefeatWindow();
      }
    }
    if(id===0x2ef3 && p.length===14 && p[0]===1 && !this.sector && this.room){
      this.lastSectorReturn=null;
      this.lastRoomLeave=null;
      this.sector={map:p.readUInt16LE(4),number:p.readUInt16LE(2),seed:p.readUInt16LE(6),run:p.readUInt32LE(8),rule:this.room.rule??2,phase:'loading',loadedSlots:[],scope:this.room.players.length>1?'multiplayer-sync':'local-combat'};
    }
    if(id===0x2f24 && this.sector?.phase==='loading'){
      this.sector.playStartedAt=Date.now()+SECTOR_OPENING_MS;
      this.sector.phase='playing';
    }
    if(id===0x2f25 && this.sector && this.sector.outcome!=='timeout'){
      try{this.recordSectorMonsterDefeat(decodeSectorMonsterDie(p));}catch{}
    }
    if(id===0x2f23 && this.sector){
      try{this.recordSectorPickup(decodeSectorPickup(p));}catch{}
    }
    if(id===SECTOR_ITEM_GRANT && this.sector && this.room){
      const grant=decodeSectorItemGrant(p);
      if(grant?.full)this.appendSectorSystemChat('Items cannot be obtained because your inventory is full.','item-award');
      if(grant?.itemId){
        const slot=this.room.ownSlot;
        const sequence=(this.sector.itemAwards?.[slot]?.sequence??0)+1;
        const award={slot,itemId:grant.itemId,expiresAt:Date.now()+SECTOR_ITEM_AWARD_DURATION,sequence};
        if(this.recordSectorItemAward(award))this.emit('sector-item-award',award);
      }
    }
    if(id===0x2f54 && this.sector && !this.sector.outcome && p.length>=3 && p[0]===1 && this.room?.players.some(player=>player.slot===p[2])){
      const hadLiving=this.hasLivingSectorPlayer();
      this.sector.deadSlots??=[];
      const deadSlot=p[2];
      if(!this.sector.deadSlots.includes(deadSlot))this.sector.deadSlots.push(deadSlot);
      if(deadSlot===this.room.ownSlot && this.sector.phase==='playing'){
        this.sector.phase='dying';
        this.sector.deathReadyAt=Date.now()+5000;
      }else if(hadLiving)this.openTeamDefeatWindow();
    }
    if(id===SECTOR_REVIVAL_EVENT&&p.length===4&&p.readUInt16LE(2)===1&&this.sector&&
      this.room?.players.some(player=>player.slot===p.readUInt16LE(0))){
      this.applySectorRevival(p.readUInt16LE(0));
    }
    if(id===0x272a && this.sector && p.length===2){
      const cleared=p.readInt16LE(0)===1;
      if(!this.sector.outcome){
        this.sector.outcome=cleared?'clear':'die';
        this.sector.phase='ended';
        this.sector.endedAt=Date.now();
        this.sectorDeathWait?.abort();
      }
    }
    if(id===0x272d&&['playing','dying','spectating'].includes(this.sector?.phase)&&Date.now()>=(this.sector.playStartedAt??0)){
      this.sector.aliveAtTimeout=this.sector.phase==='playing'&&!this.sector.deadSlots?.includes(this.room?.ownSlot);
      this.sector.outcome='timeout';this.sector.phase='ended';this.sector.endedAt=Date.now();
      this.sectorDeathWait?.abort();
    }
    if(id===0x2f22 && ['playing','dying','spectating'].includes(this.sector?.phase) && p.length>=8 && p[0]===1 && p[2]===this.room?.ownSlot)this.sector.deathAcknowledged=true;
    if(id===0x2f1f&&this.sector?.phase==='ended'&&this.room){
      try{this.applySectorResult(this.sector,p);}catch{}
    }
    if(id===0x2f2a&&this.sector){
      if(this.sector.phase==='result')this.applySectorReturn();
      else if(this.sector.phase==='ended')this.sector.returnPending=true;
    }
    if((id===0x2f27||id===0x272b)&&p.length>=79){
      this.lastUserInfo=decodeUserInfo(p);
      this.emit('userInfo',this.lastUserInfo);
    }
  }
  send(command,payload=Buffer.alloc(0)) {
    if(!this.connected)throw fail('DISCONNECTED','Game connection is closed');
    this.socket.write(encodeFrame(command,payload));
  }
  // H1/H2: 402E list/slot, EA/EB/EC balances and the full sheet carried by
  // E42E/E52E/192F/1A2F/1B2F (BotClass.equip/deequip -> getpacketcinfo()).
  consumeInventory(id,p){
    if(id===INVENTORY_FRAME.LIST){
      const list=decodeInventoryList(p);
      if(list?.kind==='list'){this.inventory=list.items;this.inventoryMeta=list.meta;}
      else if(list?.kind==='slot'){this.inventory=[...(this.inventory??Array(INVENTORY_SLOTS).fill(0))];this.inventory[list.slot]=list.id;this.inventoryMeta=[...(this.inventoryMeta??Array.from({length:INVENTORY_SLOTS},()=>({id:0,days:0,flag:0})))];this.inventoryMeta[list.slot]={id:list.id,days:list.quantity,flag:list.flag};}
    }
    if(id===INVENTORY_FRAME.SHOP_STATE){const coins=decodeCoinBalance(p);if(coins!=null)this.coins=coins;}
    if(BALANCE_FRAMES.includes(id)){
      const balance=decodeInventoryBalance(p);
      if(balance){this.inventory=balance.items;this.inventoryMeta=balance.meta;if(this.character)this.character.gigas=balance.gigas;}
    }
    if(SHEET_REPLIES.includes(id)&&p.length===1374){
      const sheet=decodeCharacter(p);
      if(sheet){this.character=sheet;this.equipment=decodeEquipment(p);this.equipmentMeta=decodeEquipmentMeta(p);}
    }
  }
  inventoryState(){return {inventory:this.inventory??Array(INVENTORY_SLOTS).fill(0),inventoryMeta:this.inventoryMeta??null,equipment:this.equipment??null,equipmentMeta:this.equipmentMeta??null,gigas:this.character?.gigas??0,coins:this.coins??null};}
  // CStash put-in / take-out (2b68/2b69 -> 2f4d/2f4e); the reply refreshes the
  // inventory and the touched tab of the stash carried in the character sheet.
  async stashMove(direction,cell,tab){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    const command=direction==='put'?STASH_COMMAND.PUT_IN:STASH_COMMAND.TAKE_OUT;
    const reply=await this.request(command,stashRequest(command,this.clientNumber,this.username,cell,tab),direction==='put'?STASH_FRAME.PUT_IN:STASH_FRAME.TAKE_OUT,5000);
    const result=decodeStashReply(reply.payload);
    if(!result?.ok)throw fail('INVENTORY_REJECTED',`The server refused the stash request (code ${result?.code??'?'})`);
    this.inventory=result.inventory;if(result.inventoryMeta)this.inventoryMeta=result.inventoryMeta;
    const stash=this.character.stash??{count:1,tabs:Array.from({length:5},()=>Array(10).fill(0))};
    stash.tabs[result.tab]=result.cells;
    if(result.cellsMeta){stash.tabsMeta??=Array.from({length:5},()=>Array(10).fill({id:0,days:0,flag:0}));stash.tabsMeta[result.tab]=result.cellsMeta;}
    this.character.stash=stash;
    return this.inventoryState();
  }
  // CStash::RequestBuyStash (2b67 -> 2f4c): unlocks one additional stash tab up to 5.
  async buyStash(itemId=STASH_ITEM_ID){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    let result;
    await this.request(STASH_BUY_COMMAND,buyStashRequest(this.clientNumber,this.username,itemId),
      [STASH_BUY_FRAME,INVENTORY_FRAME.SHOP_STATE],5000,(payload,id)=>{
        if(id===INVENTORY_FRAME.SHOP_STATE)return result?.ok&&decodeCoinBalance(payload)!==null;
        result=decodeBuyStashReply(payload);
        return !result?.ok;
      });
    if(!result?.ok){
      const msg=result?.code===0x41?'Insufficient coins!  Please check your balance and try again.':`The server refused the stash purchase (code ${result?.code??'?'})`;
      throw fail('INVENTORY_REJECTED',msg);
    }
    const stash=this.character.stash??{count:1,tabs:Array.from({length:5},()=>Array(10).fill(0))};
    stash.count=result.count;this.character.stash=stash;
    return this.inventoryState();
  }
  // CInventory::RequestCombine (2b70 -> 2f55): combines 3 identical base parts + coupon.
  async combineItems(couponSlot,slots){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    const reply=await this.request(COMBINE_COMMAND,combineRequest(this.clientNumber,couponSlot,slots),COMBINE_FRAME,5000);
    const result=decodeCombineReply(reply.payload);
    if(!result?.ok)throw fail('INVENTORY_REJECTED',`The server refused the combine request (code ${result?.code??'?'})`);
    this.inventory=result.inventory;if(result.meta)this.inventoryMeta=result.meta;
    return this.inventoryState();
  }
  // CInventory::RequestClassChange (2b72 -> 2f57): transforms bot type & equipped parts.
  async transformBot(targetType){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    const reply=await this.request(TRANSFORM_COMMAND,transformRequest(this.clientNumber,targetType,this.character.name),TRANSFORM_FRAME,5000);
    const result=decodeTransformReply(reply.payload);
    if(!result?.ok)throw fail('INVENTORY_REJECTED',`The server refused the transform request (code ${result?.code??'?'})`);
    this.character.type=result.botType;
    this.inventory=result.inventory;this.inventoryMeta=result.inventoryMeta;
    this.equipment={...(this.equipment??{}),parts:result.parts};
    this.equipmentMeta={...(this.equipmentMeta??{}),parts:{head:result.partsMeta[0],body:result.partsMeta[1],arm:result.partsMeta[2]}};
    this.character.equipment=[result.parts.head,result.parts.body,result.parts.arm];
    return this.inventoryState();
  }
  // 51aa50 CMyInfo delete: 2afb -> E32E [01 00] from the supplied FB2A handler; [00 c4] (-0x3c) = string 120.
  async deleteBot(){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    const reply=await this.request(DELETE_BOT_COMMAND,deleteBotRequest(this.clientNumber,this.username,this.character.name),[DELETE_BOT_REPLY,0x2f0a],5000);
    if(reply.commandId!==DELETE_BOT_REPLY||reply.payload[0]!==1){
      if(reply.commandId===DELETE_BOT_REPLY&&reply.payload[1]===0xc4){
        throw fail('INVENTORY_REJECTED','길드에 가입되어 있거나 코인 아이템을 장착 중인 캐릭터는 삭제할 수 없습니다. 확인 후 다시 시도해 주세요.');
      }
      throw fail('INVENTORY_REJECTED','The server refused to delete the bot');
    }
    void removeCharacterDisplayName(this.username).catch(()=>{});this.character=null;this.equipment=null;this.inventory=null;
    this.friends=[];this.guild=emptyGuildState();this.memos=[];this.gifts=[];this.blockedUsers=[];
  }
  inventoryFail(reply){const e=decodeEquipError(reply.payload);return fail('INVENTORY_REJECTED',`서버에서 요청을 거절했습니다. (오류 코드: ${e?e.code:'?'})`);}
  async openShop(){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    await this.request(INVENTORY_COMMAND.OPEN_SHOP,openShopRequest(this.clientNumber,this.username),INVENTORY_FRAME.BALANCE_SHOP,4000);
    return this.inventoryState();
  }
  async buyItem(itemId){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    let accepted=false;
    const reply=await this.request(INVENTORY_COMMAND.BUY,buyRequest(this.username,this.character.name,itemId),
      [INVENTORY_FRAME.BALANCE_BUY,INVENTORY_FRAME.BALANCE_SHOP],5000,(payload,id)=>{
        if(id===INVENTORY_FRAME.BALANCE_SHOP)return accepted&&Boolean(decodeInventoryBalance(payload));
        accepted=Boolean(decodeInventoryBalance(payload));
        return !accepted;
      });
    if(!decodeInventoryBalance(reply.payload)){
      const code=decodeShopError(reply.payload);
      const message={
        0x31:'길드 인원이 최대 정원에 도달하여 더 이상 확장할 수 없습니다.',
        0x41:'You do not have enough Gigas.',
        0x42:'구매할 수 없는 아이템입니다.',
        0x44:'인벤토리가 가득 찼습니다.',
        0x7d:'길드장만 구매할 수 있는 아이템입니다!',
      }[code];
      throw fail('INVENTORY_REJECTED',message??`The server refused the Gigas purchase (code ${code??'?'})`);
    }
    if(Number(itemId)===5041400&&this.ready)await this.refreshGuild().catch(()=>{});
    return this.inventoryState();
  }
  // 2b04 -> 042B (Shop.buycoin): EC2E carries the 97-byte list, or [00 code] + 0xCC fill.
  async buyCoinItem(itemId){
    if(Number(itemId)===STASH_ITEM_ID)return this.buyStash(itemId);
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    let balances=0;
    const reply=await this.request(INVENTORY_COMMAND.COIN_BUY,coinBuyRequest(this.clientNumber,this.username,this.character.name,itemId),
      INVENTORY_FRAME.BALANCE_COIN,6000,payload=>!decodeInventoryBalance(payload)||++balances===2);
    if(!decodeInventoryBalance(reply.payload)){
      const code=reply.payload[1];
      const message={
        0x31:'길드 인원이 최대 정원에 도달하여 더 이상 확장할 수 없습니다.',
        0x41:'코인이 부족합니다.',
        0x42:'구매할 수 없는 아이템입니다.',
        0x44:'인벤토리가 가득 찼습니다.',
        0x7d:'길드장만 구매할 수 있는 아이템입니다!',
      }[code];
      throw fail('INVENTORY_REJECTED',message??`코인 아이템 구매에 실패했습니다. (오류: ${code??'?'})`);
    }
    if(Number(itemId)===5041300&&this.ready)await this.refreshGuild().catch(()=>{});
    return this.inventoryState();
  }
  async sellItem(index,itemId){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    if(!Number.isInteger(index)||index<0||index>=INVENTORY_SLOTS)throw fail('INVALID_INPUT','Invalid inventory slot');
    const reply=await this.request(INVENTORY_COMMAND.SELL,sellRequest(this.username,this.character.name,index,itemId),INVENTORY_FRAME.BALANCE_SHOP,5000);
    if(!decodeInventoryBalance(reply.payload)){
      const code=decodeShopError(reply.payload);
      throw fail('INVENTORY_REJECTED',code===0x42?'판매할 수 없거나 해당 위치에 아이템이 없습니다.':`아이템 판매에 실패했습니다. (오류: ${code??'?'})`);
    }
    return this.inventoryState();
  }
  async equipItem(index,expectedItemId=null){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    if(!Number.isInteger(index)||index<0||index>=INVENTORY_SLOTS)throw fail('INVALID_INPUT','잘못된 인벤토리 슬롯입니다.');
    const itemId=this.inventory?.[index]??0;
    if(expectedItemId!==null&&expectedItemId!==itemId)throw fail('INVENTORY_REJECTED','아이템 정보가 변경되었습니다. 다시 선택해 주세요.');
    if(!itemId)throw fail('INVENTORY_MESSAGE',koNativeMessage(INVENTORY_MESSAGE.NO_SELECTION));
    const route=nativeEquipFamily(itemId,this.character.type);
    if(!route.family)throw fail('INVENTORY_MESSAGE',route.error==null?'이 아이템은 장착 요청을 할 수 없습니다.':koNativeMessage(route.error));
    const item=itemsById.get(itemId);
    if((item?.level??0)>(this.character.level??1)){
      const code=route.family==='pack'?INVENTORY_MESSAGE.PACK_LEVEL_LOW:INVENTORY_MESSAGE.LEVEL_LOW;
      throw fail('INVENTORY_MESSAGE',INVENTORY_LEVEL_TEXT[code]);
    }
    const {command,payload}=equipRequest(route.family,this.clientNumber,this.username,this.character.name,index);
    const reply=await this.request(command,payload,EQUIP_REPLY[command],5000);
    if(reply.payload.length!==1374||reply.payload[0]!==1)throw this.inventoryFail(reply);
    return {...this.inventoryState(),equippedFamily:route.family};
  }
  async unequipItem(family,slot,expectedItemId=null){
    if(!this.character)throw fail('NO_CHARACTER','Load a character first');
    if(!['parts','gear','pack'].includes(family)||!Number.isInteger(slot)||slot<0||slot>={parts:3,gear:8,pack:6}[family])throw fail('INVALID_INPUT','잘못된 장착 슬롯입니다.');
    if(expectedItemId!==null){
      const coin=slot===0?(family==='parts'?this.equipment?.coin?.headCoin:family==='gear'?this.equipment?.coin?.minibotCoin:0):0;
      const actual=coin||Object.values(this.equipment?.[family]??{})[slot]||0;
      if(!actual||actual!==expectedItemId)throw fail('INVENTORY_REJECTED','장착 아이템이 변경되었습니다. 다시 선택해 주세요.');
    }
    const {command,payload}=unequipRequest(family,this.clientNumber,this.username,this.character.name,slot);
    const reply=await this.request(command,payload,EQUIP_REPLY[command],5000);
    if(reply.payload.length!==1374)throw this.inventoryFail(reply);
    return this.inventoryState();
  }
  request(command,payload,expected,timeout=4000,accept=()=>true) {
    return new Promise((resolve,reject)=>{
      const finish=(error,value)=>{clearTimeout(timer);this.off('frame',onFrame);this.off('closed',onClosed);this.off('fault',onFault);error?reject(error):resolve(value);};
      const onFrame=frame=>{
        const matches=Array.isArray(expected)?expected.includes(frame.commandId):frame.commandId===expected;
        if(matches&&accept(frame.payload,frame.commandId))finish(null,frame);
      };
      const onClosed=()=>finish(fail('DISCONNECTED','Game connection closed while waiting for a reply'));
      const onFault=error=>finish(error);
      const timer=setTimeout(()=>finish(fail('TIMEOUT','Game server reply timed out')),timeout);
      this.on('frame',onFrame);this.once('closed',onClosed);this.once('fault',onFault);
      try { this.send(command,payload); } catch(error) { finish(error); }
    });
  }
  async openCharacter(username,gatewayKey) {
    this.username=username;
    const challenge=await this.connect(gatewayKey);
    const hello=gameHello(username);
    const payload=gatewayKey
      ? Buffer.concat([hello,createHmac('sha256',gatewayKey).update(challenge).update(hello).digest()])
      : hello;
    await this.request(0x2af8,payload,0x2ee0);
    await this.request(0x2af9,characterSheet(this.clientNumber,username),0x2ee1);
  }
  async enterLobby(mode=1,page=0) {
    if(!this.character)throw fail('NO_CHARACTER','Create a character before entering the lobby');
    if(this.room)throw fail('IN_ROOM','Leave the room before returning to the lobby');
    const clampedPage=clampRoomPage(page);
    const settings=roomList(this.clientNumber,clampedPage,mode,this.character.name);
    if(this.ready)await this.request(0x2b0a,settings,0x2eef);
    else{
      this.send(0x2b0a, settings);
      await this.request(0x2b74, lobbyEntry(this.clientNumber, this.character.name), 0x0840);
      this.ready = true;
    }
    this.lobbyMode=mode;this.lobbyPage=clampedPage;
  }
  async refreshLobbyRoster(){
    if(!this.ready||!this.character||this.room)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    await this.request(0x2b26,lobbyIdentity(this.clientNumber,this.character.name),0x2ef2);
  }
  async refreshLobbyCharacterSheet(){
    if(!this.ready||!this.character||!this.username||this.room)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    await this.request(0x2af9,characterSheet(this.clientNumber,this.username),0x2ee1);
  }
  async exitChannel(){
    if(this.room)throw fail('IN_ROOM','Leave the room before changing channels');
    if(this.ready&&this.connected&&this.character){
      await this.request(0x2b22,lobbyIdentity(this.clientNumber,this.character.name),0x2f0a);
    }
    this.close();
  }
  async createRoom(name,password,rule,maxLevel=0,minLevel=0){
    if(!this.ready||!this.character||this.room)throw fail('NOT_IN_LOBBY','Enter the lobby before creating a room');
    this.assertCleanText(name);
    const minLv=Number(minLevel??0),maxLv=Number(maxLevel??0);
    if(!Number.isInteger(minLv)||minLv<0||minLv>125||!Number.isInteger(maxLv)||maxLv<0||maxLv>125||(maxLv>0&&minLv>maxLv)){
      throw fail('INVALID_INPUT','Invalid room level limits');
    }
    if(minLv>0&&(this.character.level??1)<minLv)throw fail('LEVEL_RESTRICTED',NATIVE_ROOM_ERROR_CODES[149].message);
    if(maxLv>0&&(this.character.level??1)>maxLv)throw fail('LEVEL_RESTRICTED',NATIVE_ROOM_ERROR_CODES[155].message);
    let payload;try{payload=createRoom(name,password,rule,8,{minLevel:minLv,maxLevel:maxLv});}catch(error){throw fail('INVALID_INPUT',error.message);}
    this.currentMap=0;const reply=await this.request(0x2b09,payload,0x2f28);const rejected=roomRejection(reply.payload);if(rejected)throw rejected;
    if(!this.room)throw fail('BAD_ROOM','Server did not supply a room snapshot');
    this.room.password=typeof password==='string'?password:'';
    this.room.locked=Boolean(this.room.password);
    this.room.minLevel=minLv;
    this.room.maxLevel=maxLv;
    if(maxLv>=0)this.room.level=maxLv;
    this.lastRoomEvent=null;
    this.lastRoomLeave=null;
    this.messages=[];
  }
  async joinRoom(number,password){
    if(!this.ready||this.room)throw fail('NOT_IN_LOBBY','Leave the current room first');
    const listing=this.rooms.find(x=>x.number===number);if(!listing)throw fail('INVALID_INPUT','Select a listed room; refresh the room list if needed');
    if(listing.maxLevel>0&&this.character&&this.character.level>listing.maxLevel){
      throw fail('LEVEL_RESTRICTED',NATIVE_ROOM_ERROR_CODES[155].message);
    }
    if(listing.minLevel>0&&this.character&&this.character.level<listing.minLevel){
      throw fail('LEVEL_RESTRICTED',NATIVE_ROOM_ERROR_CODES[149].message);
    }
    let payload;try{payload=joinRoom(number,listing.name,password);}catch(error){throw fail('INVALID_INPUT',error.message);}
    this.currentMap=0;const reply=await this.request(0x2b06,payload,0x2f28);const rejected=roomRejection(reply.payload);if(rejected)throw rejected;
    if(!this.room)throw fail('BAD_ROOM','Server did not supply a room snapshot');
    this.room.password=typeof password==='string'?password:'';
    this.room.locked=Boolean(listing.locked||this.room.password);
    this.lastRoomEvent=null;this.lastRoomLeave=null;this.messages=[];
  }
  async updateRoom(name,password,rule){
    if(this.sector)throw fail('IN_SECTOR','Cannot modify room during an active match');
    if(!this.room)throw fail('NO_ROOM','No room is open');
    const me=this.room.players.find(x=>x.slot===this.room.ownSlot);
    if(!me?.host)throw fail('NOT_HOST','Only the room host can modify room settings');
    const newPass=typeof password==='string'?password:'';
    const actor=this.username||this.character?.name||'';
    let payload;try{payload=roomPasswordUpdate(this.clientNumber,actor,newPass);}catch(error){throw fail('INVALID_INPUT',error.message);}
    const reply=await this.request(0x2b52,payload,0x2f38,3000);
    if(reply.payload[0]!==1)throw fail('ROOM_UPDATE_REJECTED','Password change was rejected');
    const confirmed=decodeChatText(reply.payload.subarray(2));
    this.room.password=confirmed;this.room.locked=Boolean(confirmed);
  }
  async toggleTeam(){
    if(this.sector)throw fail('IN_SECTOR','Cannot modify room during an active match');
    if(!this.room)throw fail('NO_ROOM','No room is open');
    if(this.room.rule!==1&&this.room.rule!==3)throw fail('INVALID_RULE','Team selection is only available in Team Battle or Base Mode');
    const me=this.room.players.find(x=>x.slot===this.room.ownSlot);
    if(!me)throw fail('NOT_IN_ROOM','Player not found in room');
    const identity=leaveRoom(this.clientNumber,this.character.name);
    const p=Buffer.alloc(23);
    identity.copy(p,0,0,2);
    p.writeUInt32LE(me.slot,2);
    p.writeUInt16LE(2,6);
    identity.copy(p,8,2);
    let updatedByServer=false;
    try{
      const reply=await this.request(0x2b39,p,0x2f20,1000);
      updatedByServer=reply?.payload?.length===10&&reply.payload.readUInt16LE(0)===me.slot&&reply.payload.readUInt16LE(4)===2;
    }catch(e){if(e.code!=='TIMEOUT')throw e;}
    if(!updatedByServer)me.position=(me.host?0x70:0x50)|((me.position&1)?0:1);
  }
  async quickJoin(mode, command = NATIVE_QUICK_JOIN_WIRE.COMMAND_NATIVE){
    if(!this.ready||!this.character||this.room)throw fail('NOT_IN_LOBBY','Leave the current room first');
    const tabMode=mode??this.lobbyMode??1;
    const resolvedRule=resolveQuickJoinRule(tabMode);
    const payload=quickJoin(this.clientNumber,resolvedRule);
    this.currentMap=0;
    const reply=await this.request(command,payload,0x2f28);
    const rejected=roomRejection(reply.payload);
    if(rejected)throw rejected;
    if(!this.room)throw fail('BAD_ROOM','Server did not supply a room snapshot');
    this.lastRoomEvent=null;
    this.lastRoomLeave=null;
    this.messages=[];
  }
  async leaveRoom(){
    if(!this.room)throw fail('NO_ROOM','No room is open');
    await this.request(0x2b42,leaveRoom(this.clientNumber,this.character.name),0x272e);this.room=null;this.sector=null;this.messages=[];this.currentMap=0;
    await this.enterLobby(this.lobbyMode??1,this.lobbyPage??0);
  }
  async selectMap(map){
    if(this.sector)throw fail('IN_SECTOR','Leave the sector before changing maps');
    const me=this.room?.players.find(x=>x.slot===this.room.ownSlot);if(!me?.host)throw fail('NOT_HOST','Only the room host can select the map');
    const key=this.room.rule===2?'planet':this.room.rule===3?'base':'battle';
    const mapRecord=mapTables[key]?.records.find(x=>x.wireId===map);
    if(!Number.isInteger(map)||!(mapRecord||(key!=='planet'&&map===0)))throw fail('INVALID_INPUT','Select an original map for this game rule');
    if(!this.isSectorLevelGateBypassed()&&mapRecord?.level!=null&&this.character&&this.character.level<mapRecord.level){
      throw fail('LEVEL_RESTRICTED',`이 맵의 입장 조건은 레벨 ${mapRecord.level} 이상입니다.`);
    }
    await this.request(0x2b65,roomMap(this.clientNumber,map),0x2f4a);
  }
  async toggleReady(){
    if(this.sector)throw fail('IN_SECTOR','Cannot modify room during an active match');
    const me=this.room?.players.find(x=>x.slot===this.room.ownSlot);if(!me||me.host)throw fail('NOT_GUEST','Only a joined player can toggle ready');
    await this.request(0x2b39,roomReady(this.clientNumber,me.slot,this.character.name),0x2f20);
  }
  async kickRoomSlot(slot){
    if(this.sector)throw fail('IN_SECTOR','Cannot modify room during an active match');
    const me=this.room?.players.find(x=>x.slot===this.room.ownSlot);
    if(!me?.host)throw fail('NOT_HOST','Only the room host can kick players');
    if(!Number.isInteger(slot)||slot<0||slot>7||slot===this.room.ownSlot)throw fail('INVALID_INPUT','Select another slot');
    if(!this.room.players.some(x=>x.slot===slot))throw fail('INVALID_INPUT','Selected slot is empty');
    await this.request(0x2b40,roomKick(this.clientNumber,this.character.name,slot),0x2f21,3000,buf=>buf.length>=4&&buf.readUInt16LE(2)===slot);
  }
  async toggleRoomSlot(slot){
    if(this.sector)throw fail('IN_SECTOR','Cannot modify room during an active match');
    const me=this.room?.players.find(x=>x.slot===this.room.ownSlot);
    if(!me?.host)throw fail('NOT_HOST','Only the room host can close or open slots');
    if(!Number.isInteger(slot)||slot<0||slot>7||slot===this.room.ownSlot)throw fail('INVALID_INPUT','Select another slot');
    if(this.room.players.some(x=>x.slot===slot))throw fail('INVALID_INPUT','Selected slot is occupied');
    await this.request(0x2b39,roomSlotToggle(this.clientNumber,slot,this.character.name),0x2f20,3000,buf=>buf.length===10&&buf.readUInt16LE(0)===slot&&buf.readUInt16LE(4)===0);
  }
  async startSector(){
    const room=this.room,me=room?.players.find(x=>x.slot===room.ownSlot);
    if(!me?.host)throw fail('NOT_HOST',NATIVE_ROOM_ERROR_CODES[0x6e].message);
    if(this.sector)throw fail('IN_SECTOR','The sector is already open');
    const rule=room.rule??2;
    if(![0,1,2,3].includes(rule)||room.players.length<1||room.players.length>8)throw fail('UNSUPPORTED_SECTOR','Match play supports 1 to 8 players');
    const tableKey=rule===2?'planet':rule===3?'base':'battle';
    const records=mapTables[tableKey]?.records??[];
    const mapRecord=rule!==2&&room.map===0&&records.length
      ?records[Math.floor(Math.random()*records.length)]
      :records.find(x=>x.wireId===room.map);
    if(!mapRecord)throw fail('UNSUPPORTED_SECTOR','Select a valid map before starting');
    if(rule===2&&!this.isSectorLevelGateBypassed()&&mapRecord?.level!=null&&this.character&&this.character.level<mapRecord.level){
      throw fail('LEVEL_RESTRICTED',`이 맵의 입장 조건은 레벨 ${mapRecord.level} 이상입니다.`);
    }
    if(room.players.some(p=>!p.host&&!p.ready))throw fail('NOT_READY',NATIVE_ROOM_ERROR_CODES[0x6c].message);
    const startCheck=validateRoomStart(room,room.ownSlot);
    if(!startCheck.ok){
      const err=fail('ROOM_REJECTED',startCheck.message);
      err.nativeCode=startCheck.code;
      throw err;
    }
    const targetMap=mapRecord.wireId;
    const startPayload=rule===2?sectorStart(room.number,targetMap,Date.now()&65535):encodeMatchStart(room.number,targetMap,Date.now()&65535);
    const reply=await this.request(0x2b0b,startPayload,0x2ef3);
    const rejected=roomRejection(reply.payload);
    if(rejected)throw rejected;
    const p=reply.payload;
    if(p.length!==14||p.readUInt16LE(2)!==room.number||p.readUInt16LE(4)!==targetMap)throw fail('BAD_SECTOR','Unexpected sector start record');
    if(!this.sector&&this.room===room)this.consume({commandId:0x2ef3,payload:p});
  }
  async loadedSector(){
    const sector=this.sector;
    if(!sector)throw fail('NO_SECTOR','Start the Sector first');
    if(sector.phase!=='loading'||sector.localLoaded)return;
    const payload=sectorLoaded(this.clientNumber,this.character.name);
    const isMulti=(this.room?.players?.length??1)>1;
    if(!isMulti){
      sector.localLoaded=true;
      try{
        await this.request(0x2b3e,payload,0x2f24);
        if(this.sector===sector&&sector.phase==='loading')throw fail('BAD_SECTOR','Unexpected loading acknowledgement');
      }catch(error){
        sector.localLoaded=false;
        throw error;
      }
      return;
    }
    this.send(0x2b3e,payload);
    sector.localLoaded=true;
  }
  hasLivingSectorPlayer(){
    return this.room?.players.some(player=>!this.sector?.deadSlots?.includes(player.slot))??false;
  }
  openTeamDefeatWindow(){
    const sector=this.sector;
    if(!['dying','spectating'].includes(sector?.phase)||sector.outcome||!this.room?.players.length||this.hasLivingSectorPlayer())return;
    sector.phase='dying';
    if(!Number.isFinite(sector.deathReadyAt))sector.deathReadyAt=Date.now()+5000;
  }
  enterSectorSpectating(authoritativeLiving=false){
    const sector=this.sector;
    if(!sector||sector.outcome||sector.phase!=='dying'||(!authoritativeLiving&&!this.hasLivingSectorPlayer()))return false;
    sector.phase='spectating';
    this.stateVersion++;
    this.emit('frame',{commandId:0x2f54,payload:Buffer.alloc(0)});
    return true;
  }
  async beginSectorDeath(run){
    const sector=this.sector;
    if(!sector||sector.run!==run)throw fail('NO_SECTOR','This Sector run is no longer active');
    if(sector.outcome==='timeout'||sector.phase==='dying')return;
    if(sector.phase!=='playing'||Date.now()<(sector.playStartedAt??0))throw fail('BAD_SECTOR','The Sector is not in play');
    const {payload}=await this.request(0x2b6f,sectorDeathCheck(this.clientNumber),[0x2f54,0x272d],4000,
      (reply,cmd)=>cmd===0x272d||reply.length<3||reply[0]!==1||reply[2]===this.room?.ownSlot);
    if(sector.outcome==='timeout')return;
    if(payload.length<3||payload[0]!==1||payload[2]!==this.room.ownSlot)throw fail('BAD_SECTOR','Unexpected Sector death check');
    sector.deadSlots??=[];
    if(!sector.deadSlots.includes(this.room.ownSlot))sector.deadSlots.push(this.room.ownSlot);
    if(sector.phase!=='dying'){
      sector.phase='dying';
      sector.deathReadyAt=Date.now()+5000;
    }else if(!Number.isFinite(sector.deathReadyAt)){
      sector.deathReadyAt=Date.now()+5000;
    }
  }
  waitForSectorObjectives(sector){
    const objectives=sectorFinalObjectives[sector.map]??[];
    const ready=()=>objectives.every(id=>sectorConfirmedForm(sector,id)>=sectorFinalForm(sector,id));
    return this.waitForSectorConfirmation(sector,ready,'The server has not confirmed the final Sector objective');
  }
  async waitForSectorConfirmation(sector,ready,message){
    if(ready()||sector.outcome)return;
    const signal=AbortSignal.timeout(4000);
    try{
      for await(const _ of on(this,'frame',{signal,close:['closed','fault']})){
        if(this.sector!==sector)break;
        if(ready()||sector.outcome)return;
      }
    }catch(error){
      if(!signal.aborted)throw error;
      throw fail('BAD_SECTOR',message);
    }
    throw fail('NO_SECTOR','This Sector run is no longer active');
  }
  reportGameHitInfo(run,primaryHitScore=0,secondaryHitScore=0){
    if(!this.connected||!this.sector||this.sector.run!==run)return false;
    const primary=Math.max(0,Math.min(0xffff,Math.trunc(Number(primaryHitScore)||0)));
    const secondary=Math.max(0,Math.min(0xffff,Math.trunc(Number(secondaryHitScore)||0)));
    try{
      this.send(GAME_HIT_INFO_COMMAND,gameHitInfo(this.clientNumber,primary,secondary));
    }catch{
      return false;
    }
    this.sector.lastHitInfo={primary,secondary};
    return true;
  }
  async finishSector(run,outcome,hitCredit=0,winnerTeam=0,options={}){
    const sector=this.sector;
    if(!Number.isInteger(run)||run<0||run>0xffffffff||!['die','clear'].includes(outcome))throw fail('INVALID_INPUT','Invalid Sector result report');
    if(!sector||sector.run!==run||sector.phase==='loading')throw fail('NO_SECTOR','This Sector run is no longer active');
    if(Date.now()<(sector.playStartedAt??0))throw fail('BAD_SECTOR','Wait for the Sector opening to finish');
    if(sector.outcome==='timeout')return;
    if(sector.rule!==3&&sector.outcome&&sector.outcome!==outcome)throw fail('BAD_SECTOR','The Sector outcome is already fixed');
    if(sector.phase==='ended'||sector.phase==='result')return;
    if(sector.outcome&&sector.outcome!==outcome)throw fail('BAD_SECTOR','The Sector outcome is already fixed');
    if(!Number.isInteger(hitCredit)||hitCredit<0||hitCredit>0xffff)throw fail('INVALID_INPUT','Invalid Sector hit credit');
    const opts=options&&typeof options==='object'?options:{};
    const hasSecondaryOpt=opts.secondaryHitScore!==undefined&&opts.secondaryHitScore!==null;
    const clampedSecondary=hasSecondaryOpt?Math.max(0,Math.min(0xffff,Math.trunc(Number(opts.secondaryHitScore)||0))):0;
    const maybeReportHitInfo=primaryScore=>{
      const pScore=Math.max(0,Math.min(0xffff,Math.trunc(Number(primaryScore)||0)));
      const prev=sector.lastHitInfo;
      if(hasSecondaryOpt){
        if(!prev||prev.primary!==pScore||prev.secondary!==clampedSecondary){
          try{this.reportGameHitInfo(run,pScore,clampedSecondary);}catch{}
        }
      }else if(pScore>0){
        if(!prev){
          try{this.reportGameHitInfo(run,pScore,0);}catch{}
        }else if(prev.primary!==pScore){
          try{this.reportGameHitInfo(run,pScore,prev.secondary);}catch{}
        }
      }
    };
    if(sector.rule===3&&(winnerTeam===1||winnerTeam===2)){
      if(sector.finishWirePromise)return sector.finishWirePromise;
      const op=(async()=>{
        try{
          maybeReportHitInfo(hitCredit);
          const response=await this.request(0x2b54,baseWin(this.clientNumber,winnerTeam,run),[0x272a,0x272d]);
          if(sector.outcome==='timeout'||sector.phase==='ended'||sector.phase==='result')return;
          if(response.payload.length!==2)throw fail('BAD_SECTOR','Unexpected Base end reason');
          sector.outcome=outcome;
          if(sector.phase!=='ended'){sector.phase='ended';sector.endedAt=Date.now();}
        }catch(error){
          if(sector.phase==='ended'||sector.phase==='result')return;
          throw error;
        }
      })();
      sector.finishWirePromise=op;
      try{await op;}
      finally{if(sector.finishWirePromise===op)delete sector.finishWirePromise;}
      return;
    }
    // Kill reports precede the terminal report on the wire, as the native
    // client sends 2b3a at each death before the final 2b46.
    if(sector.killChain)await sector.killChain;
    if(sector.outcome==='timeout')return;
    const cleared=outcome==='clear';
    const isEliminationPvp=sector.rule===0||sector.rule===1;
    if(cleared&&sector.phase==='dying')throw fail('BAD_SECTOR','A Sector death window is active');
    if(cleared&&!isEliminationPvp)await this.waitForSectorObjectives(sector);
    if(!cleared&&!isEliminationPvp&&sector.phase==='playing')await this.beginSectorDeath(run);
    if(sector.outcome==='timeout')return;
    if(sector.phase==='ended'||sector.phase==='result')return;
    while(!isEliminationPvp&&sector.phase==='dying'){
      const deadline=sector.deathReadyAt;
      const remaining=deadline-Date.now();
      if(!(remaining>0))break;
      const controller=new AbortController();
      this.sectorDeathWait=controller;
      try{await delay(remaining,undefined,{signal:controller.signal});}
      catch(error){if(this.sector===sector&&this.connected&&sector.phase==='dying'&&sector.deathReadyAt===deadline)throw error;}
      finally{this.sectorDeathWait=null;}
      if(sector.outcome==='timeout')return;
      if(this.sector!==sector||!this.connected)throw fail('NO_SECTOR','This Sector run is no longer active');
      if(sector.phase!=='dying')return;
    }
    if(!cleared&&!isEliminationPvp&&!opts.authoritativeAllDead&&this.hasLivingSectorPlayer()){
      sector.phase='spectating';
      return;
    }
    sector.hitCredit??=hitCredit;
    if(sector.phase==='playing'||sector.phase==='dying'||((cleared||opts.authoritativeAllDead)&&sector.phase==='spectating')){
      if(sector.finishWirePromise&&sector.finishWireOutcome===outcome)return sector.finishWirePromise;
      const op=(async()=>{
        maybeReportHitInfo(cleared?hitCredit:sector.hitCredit);
        const effectiveRule=sector.rule??this.room?.rule??2;
        const killerSlot=effectiveRule===2||opts.killerSlot===undefined||opts.killerSlot===null
          ?0xffff:(Math.trunc(Number(opts.killerSlot))&0xffff);
        const deathReason=opts.deathReason!==undefined&&opts.deathReason!==null
          ?(Number(opts.deathReason)?1:0)
          :(effectiveRule===2?1:0);
        const report=cleared
          ?sectorClear(this.clientNumber,this.character.name,run)
          :sectorDie(this.clientNumber,sector.hitCredit,killerSlot,deathReason);
        const response=await this.request(cleared?0x2b46:0x2b3b,report,[0x272a,0x272d]).catch(error=>{
          if(!cleared&&error.code==='TIMEOUT'&&['playing','spectating'].includes(sector.phase))return null;
          throw error;
        });
        if(!response)return;
        const {payload}=response;
        if(sector.outcome==='timeout'||sector.phase==='ended'||sector.phase==='result')return;
        const confirmedDefeat=isEliminationPvp||sector.deathAcknowledged||(sector.phase==='ended'&&sector.outcome==='die');
        if(payload.length!==2||payload.readInt16LE(0)!==Number(cleared)||(!cleared&&!confirmedDefeat))throw fail('BAD_SECTOR','Unexpected Sector end reason');
        sector.outcome=outcome;
        if(sector.phase!=='ended'){sector.phase='ended';sector.endedAt=Date.now();}
      })();
      sector.finishWireOutcome=outcome;
      sector.finishWirePromise=op;
      try{await op;}
      finally{
        if(sector.finishWirePromise===op){
          delete sector.finishWirePromise;
          delete sector.finishWireOutcome;
        }
      }
    }
  }
  async reportSectorNetSysState(run,reason=3,peerLastPongAt=0,ownStat=0){
    if(!Number.isInteger(run)||run<0||run>0xffffffff)throw fail('INVALID_INPUT','Invalid Sector run');
    const sector=this.sector;
    if(!sector||sector.run!==run)throw fail('NO_SECTOR','This Sector run is no longer active');
    if(!['playing','dying','spectating'].includes(sector.phase)||sector.outcome||(this.room?.players?.length??0)<=1||sector.netSysStateReported)return;
    sector.netSysStateReported=true;
    this.send(SECTOR_NET_SYS_STATE_COMMAND,sectorNetSysState(this.clientNumber,reason,peerLastPongAt,ownStat));
  }
  async reportSectorKill(run,id,monster,slot){
    const sector=this.sector;
    if(!Number.isInteger(run)||run<0||run>0xffffffff)throw fail('INVALID_INPUT','Invalid Sector run');
    let payload;try{payload=sectorMonsterDie(id,monster,slot);}catch(error){throw fail('INVALID_INPUT',error.message);}
    if(!sector||sector.run!==run)throw fail('NO_SECTOR','This Sector run is no longer active');
    if(slot!==this.room?.ownSlot)throw fail('INVALID_INPUT','Kill reports carry the local player slot');
    const forms=sectorDefeatForms[sector.map]?.[id];
    const form=forms?forms.indexOf(monster):0;
    if(form<0)throw fail('INVALID_INPUT','Unknown monster form for this spawn');
    const key=id*256+form;
    sector.reportedKills??=new Set();
    const playing=(sector.phase==='playing'||sector.phase==='spectating')&&!sector.outcome;
    const clearing=sector.phase==='ended'&&sector.outcome==='clear';
    if(!(playing||clearing)||sector.reportedKills.has(key)||sectorConfirmedForm(sector,id)>=form)return sector.killChain;
    sector.reportedKills.add(key);
    if(form>0){
      const hasPrevious=()=>sectorConfirmedForm(sector,id)>=form-1;
      try{await this.waitForSectorConfirmation(sector,hasPrevious,'The server has not confirmed the previous NPC form');}
      catch{sector.reportedKills.delete(key);return;}
      if(!hasPrevious()||sector.outcome==='timeout'){sector.reportedKills.delete(key);return;}
    }
    sector.killChain=Promise.resolve(sector.killChain).then(async()=>{
      try{
        if(this.sector!==sector||sector.outcome==='timeout'||sectorConfirmedForm(sector,id)>=form)return;
        const {payload:reply}=await this.request(0x2b3a,payload,[0x2f25,0x272d],2000,
          reply=>reply.length===0&&sector.outcome==='timeout'||
            reply.length>=8&&reply.readUInt16LE(2)===id&&(reply[0]!==1||reply[1]===form));
        if(this.sector!==sector||sector.outcome==='timeout')return;
        const died=decodeSectorMonsterDie(reply);
        if(died.slot===id&&(died.form??0)===form)this.recordSectorMonsterDefeat(died);
      }catch{}finally{sector.reportedKills.delete(key);}
    });
    return sector.killChain;
  }
  recordSectorMonsterDefeat({ok,slot,form=0,drops}){
    if(!ok)return;
    const sector=this.sector;
    if(slot<0||slot>127||form>sectorFinalForm(sector,slot))return;
    sector.confirmedKillIds??=new Set();
    if(!sector.confirmedKillIds.has(slot)){
      sector.confirmedKillIds.add(slot);
      sector.confirmedKills=(sector.confirmedKills??0)+1;
    }
    sector.confirmedKillForms??={};
    sector.confirmedKillForms[slot]=Math.max(sectorConfirmedForm(sector,slot),form);
    sector.drops??=[];
    if(form!==0||!drops.length)return;
    sector.announcedKillDrops??=new Set();
    if(sector.announcedKillDrops.has(slot))return;
    sector.announcedKillDrops.add(slot);
    if(drops.some(drop=>drop.raisesFlag)){
      const now=Date.now();
      if(now-(sector.luckyStartedAt??-Infinity)>=SECTOR_LUCKY_WINDOW_MS)sector.luckyStartedAt=now;
    }
    const handles=new Set(drops.map(drop=>drop.kind));
    sector.drops=[
      ...sector.drops.filter(drop=>!handles.has(drop.kind)),
      ...drops.map((drop,index)=>({...drop,npc:slot,picked:false,spawnId:(slot+1)*100+index})),
    ];
  }
  // 49a2c0 RevivalPack -> 592f80(2): 2b36, 21 bytes [client u16][slot u32 = 2][name 15].
  async useRevivalPack(run){
    const sector=this.sector;
    if(!sector||sector.run!==run)throw fail('NO_SECTOR','This Sector run is no longer active');
    if((sector.rule??2)!==2)return;
    if(sector.phase!=='dying'||sector.outcome||!Number.isFinite(sector.deathReadyAt)||Date.now()>=sector.deathReadyAt)return;
    const {revivalPack,revivalPackCount}=this.character??{};
    if(!nativeRevivalPackReady({packId:revivalPack,count:revivalPackCount??0,used:false,down:true}))return;
    if(sector.revivalRequestPending)return;
    const slot=this.room.ownSlot;
    sector.revivalRequestPending=true;
    try{await this.request(0x2b36,revivalPackRequest(this.clientNumber,this.character.name),SECTOR_REVIVAL_EVENT,4000,
      payload=>payload.length===4&&payload.readUInt16LE(0)===slot);}
    finally{sector.revivalRequestPending=false;}
  }
  syncPackEquipmentMeta(){
    if(!this.character)return;
    const remaining=Math.max(0,this.character.revivalPackCount??this.character.hpPackCount??0);
    if(remaining<=0){
      this.character.revivalPack=0;
      this.character.revivalPackCount=0;
      this.character.hpPack=0;
      this.character.hpPackCount=0;
      if(this.equipment?.pack)this.equipment.pack.pack=0;
      if(this.equipmentMeta?.pack)this.equipmentMeta.pack.pack=null;
    }else if(this.equipmentMeta?.pack?.pack){
      this.equipmentMeta.pack.pack.days=remaining;
    }
  }
  async useHpPack(run){
    const sector=this.sector;
    if(!sector||sector.run!==run)throw fail('NO_SECTOR','This Sector run is no longer active');
    if((sector.rule??2)!==2||sector.phase!=='playing'||sector.outcome||this.hpPackPending)return null;
    const packId=this.character?.hpPack??this.character?.revivalPack??0;
    const count=this.character?.hpPackCount??this.character?.revivalPackCount??0;
    if(!HP_PACK_IDS.includes(packId)||count<=0)return null;
    this.hpPackPending=true;
    try{
      const requestId=this.hpPackRequestId=((this.hpPackRequestId??0)+1)>>>0;
      const payload=Buffer.alloc(14);
      payload.writeUInt16LE(this.clientNumber);
      payload.writeUInt32LE(requestId,2);
      payload.writeUInt32LE(run,6);
      payload.writeUInt32LE(packId,10);
      const reply=await this.request(0x2b78,payload,0x2f5c,4000,
        body=>body.length===8&&body.readUInt32LE(0)===requestId);
      const remaining=reply.payload.readInt32LE(4);
      if(remaining<0)return null;
      this.character.hpPackCount=this.character.revivalPackCount=remaining;
      this.syncPackEquipmentMeta();
      return remaining;
    }finally{this.hpPackPending=false;}
  }
  applySectorRevival(slot){
    const sector=this.sector;
    if(!['playing','dying','spectating'].includes(sector.phase)||sector.outcome)return;
    sector.revivedSlots??=[];
    if(!sector.revivedSlots.includes(slot))sector.revivedSlots.push(slot);
    if(slot===this.room.ownSlot){
      if(this.character.revivalPackCount>0)this.character.revivalPackCount--;
      if(this.character.hpPackCount>0&&this.character.hpPackCount>this.character.revivalPackCount)this.character.hpPackCount=this.character.revivalPackCount;
      this.syncPackEquipmentMeta();
    }
    this.recoverSectorTeam(slot);
  }
  recoverSectorTeam(packSlot=null){
    const sector=this.sector;
    if(['ended','result'].includes(sector.phase)&&sector.outcome==='clear'){
      sector.deadSlots=[];
      return;
    }
    if(!['playing','dying','spectating'].includes(sector.phase)||sector.outcome)return;
    sector.recoveryEpoch=(sector.recoveryEpoch??0)+1;
    sector.recoveryPackSlot=packSlot;
    sector.deadSlots=[];
    sector.phase='playing';
    delete sector.deathReadyAt;
    this.sectorDeathWait?.abort();
  }
  recordSectorItemAward(award){
    const sector=this.sector;
    if(!sector||!['playing','dying','spectating','ended','result'].includes(sector.phase)||
      (sector.outcome&&sector.outcome!=='clear')||(sector.phase==='result'&&sector.outcome!=='clear'))return false;
    const player=this.room?.players.find(player=>player?.slot===award.slot);
    const item=itemsById.get(award.itemId);
    if(!player?.name||!item?.name)return false;
    sector.itemAwards={...sector.itemAwards,[award.slot]:award};
    this.appendSectorSystemChat(sectorItemAwardText(player.name,item),'item-award');
    return true;
  }
  recordSectorPickup(ack){
    const sector=this.sector;
    if(sector.outcome&&!(sector.outcome==='clear'&&['ended','result'].includes(sector.phase)))return;
    const drop=(sector.drops??[]).find(item=>(item.kind&255)===ack.kind&&(item.type&255)===ack.type&&!item.picked);
    if(!drop)return;
    drop.picked=true;
    drop.pickedBy=ack.slot;
    sector.pickups=(sector.pickups??0)+1;
    if(ack.type===6){this.recoverSectorTeam();drop.recoveryEpoch=sector.recoveryEpoch;}
    const pending=this.pendingSectorPickup;
    if(pending?.drop===drop&&ack.slot===this.room?.ownSlot){
      const gained=(this.character?.botStract??0)-pending.before;
      if(gained>0)drop.botStractAward=gained;
    }
  }
  // 3c2b -> 2f23. Serialize pickups so a same-tick pair can't share a waiter.
  async pickupSectorDrop(run,kind,type){
    const sector=this.sector;
    if(!Number.isInteger(run)||run<0||run>0xffffffff)throw fail('INVALID_INPUT','Invalid Sector run');
    let payload;try{payload=sectorPickup(this.clientNumber,kind,type);}catch(error){throw fail('INVALID_INPUT',error.message);}
    if(!sector||sector.run!==run)throw fail('NO_SECTOR','This Sector run is no longer active');
    const drop=(sector.drops??[]).find(d=>d.kind===kind&&(d.type&255)===type&&!d.picked);
    if(!drop){
      if((sector.drops??[]).some(d=>d.kind===kind&&(d.type&255)===type&&d.picked&&Number.isInteger(d.pickedBy)&&d.pickedBy!==this.room?.ownSlot))return;
      throw fail('INVALID_INPUT','That Sector drop was not announced');
    }
    const open=()=>this.sector===sector&&
      (sector.phase==='playing'&&!sector.outcome||['ended','result'].includes(sector.phase)&&sector.outcome==='clear');
    if(!open()||drop.pending)return;
    drop.pending=true;
    const operation=Promise.resolve(sector.pickupChain).then(async()=>{
      if(!open()||drop.picked||!sector.drops.includes(drop))return;
      const pending=this.pendingSectorPickup={drop,before:this.character?.botStract??0};
      try{
        const {payload:reply}=await this.request(0x2b3c,payload,[0x2f23,0x272d],2000,
          reply=>reply.length===0&&sector.outcome==='timeout'||reply.length>=4&&reply[2]===kind&&reply[3]===type).catch(error=>{
          if(error.code==='TIMEOUT'&&(drop.picked||sector.outcome==='timeout'))return {payload:Buffer.alloc(0)};
          throw error;
        });
        if(!reply.length||this.sector!==sector||!sector.drops.includes(drop))return;
        const ack=decodeSectorPickup(reply);
        if(ack.slot===this.room?.ownSlot&&ack.kind===kind&&ack.type===type)this.recordSectorPickup(ack);
      }finally{
        if(this.pendingSectorPickup===pending)this.pendingSectorPickup=null;
      }
    });
    sector.pickupChain=operation.catch(()=>{});
    try{await operation;}finally{drop.pending=false;}
  }
  async requestSectorResult(run,playerKills=null){
    const sector=this.sector;
    if(!sector&&this.lastSectorReturn?.run===run&&this.lastSectorReturn.number===this.room?.number)return;
    if(sector&&sector.run===run&&sector.phase==='playing'){
      await this.waitForSectorConfirmation(sector,()=>['ended','result'].includes(sector.phase),'Confirm this Sector outcome before requesting results').catch(()=>{});
    }
    if(!sector||sector.run!==run||!['ended','result'].includes(sector.phase))throw fail('BAD_SECTOR','Confirm this Sector outcome before requesting results');
    if(sector.phase==='result')return;
    if(sector.resultRequest)return sector.resultRequest;
    const operation=this.settleSectorResult(sector,playerKills);
    sector.resultRequest=operation;
    try{await operation;}finally{delete sector.resultRequest;}
  }
  async settleSectorResult(sector,playerKills=null){
    await sector.killChain;
    await sector.pickupChain;
    if(sector.phase==='result')return;
    if(this.sector!==sector||!this.room)throw fail('NO_SECTOR','This Sector run is no longer active');
    const alive=sector.outcome==='clear'||(sector.outcome==='timeout'&&sector.aliveAtTimeout);
    const slot=this.room.ownSlot;
    sector.previousGigas??=this.character.gigas;
    const {payload}=await this.request(0x2b38,sectorResult(this.clientNumber,this.character.name,slot,alive,playerKills),0x2f1f);
    if(sector.phase==='result')return;
    if(this.sector!==sector||!this.room)throw fail('NO_SECTOR','This Sector run is no longer active');
    this.applySectorResult(sector,payload);
  }
  applySectorResult(sector,payload){
    const slot=this.room.ownSlot;
    const alive=sector.outcome==='clear'||(sector.outcome==='timeout'&&sector.aliveAtTimeout);
    const endedAt=sector.endedAt??Date.now();
    const elapsedMs=Math.max(0,endedAt-(sector.playStartedAt??endedAt));
    sector.result=decodeSectorResult(payload,slot,sector.previousGigas??this.character.gigas,elapsedMs);
    sector.resultMvpBonus=payload.readInt16LE(0xd6);
    sector.resultSecondaryBonus=payload.readInt16LE(0xd8);
    const deadSet=new Set(sector.deadSlots??[]);
    sector.resultRows=decodeSectorResultSlots(payload,(this.room?.players??[]).map(player=>({
      ...player,dead:player.slot===this.room.ownSlot?!alive:deadSet.has(player.slot),
    })));
    // +4 is the server's absolute post-award balance.
    this.character.gigas=payload.readUInt32LE(4);
    sector.phase='result';
    if(sector.returnPending)this.applySectorReturn();
  }
  applySectorReturn(){
    const sector=this.sector;
    if(!sector)return;
    this.lastSectorReturn={run:sector.run,number:sector.number};
    this.sector=null;
    for(const player of this.room?.players??[])player.ready=Boolean(player.host);
    if(this.username){try{this.send(0x2af9,characterSheet(this.clientNumber,this.username));}catch{}}
  }
  async returnFromSector(run){
    if(!Number.isInteger(run)||run<0||run>0xffffffff)throw fail('INVALID_INPUT','Invalid Sector run');
    if(!this.sector&&this.lastSectorReturn?.run===run&&this.lastSectorReturn.number===this.room?.number)return;
    if(this.sector?.run!==run||this.sector?.phase!=='result')throw fail('BAD_SECTOR','Finish this Sector run before returning to the room');
    await this.request(0x2b3f,sectorResultPoll(this.clientNumber),0x2f2a);
  }
  async createCharacter(username,name,type) {
    const check=validateNativeName(name,{strictAlphanumeric:false});
    if(!check.valid||![1,2,3].includes(type))throw fail('INVALID_INPUT',check.message??'Use 4–14 letters, numbers or underscores in the character name');
    this.assertCleanText(name);
    if(this.character)throw fail('HAS_CHARACTER','This account already has a character');
    const body=nativeCreateCharacter(this.clientNumber,username,name,type);
    const reply=await this.request(0x2afa,body,0x2ee2);
    if(reply.payload.readUInt16LE(0)!==1)throw fail('CREATE_REJECTED',reply.payload[1]===0x36?'이미 사용 중인 캐릭터 이름입니다.':'캐릭터 생성이 거부되었습니다. 이름과 서버 설정을 확인해 주세요.');
    await this.request(0x2af9,characterSheet(this.clientNumber,username),0x2ee1);
    if(this.character?.name===name)void syncCharacterDisplayName(username,name).catch(err=>console.warn('Korean character display DB:',err.message));
  }
  appendChat(message){
    this.stateVersion++;
    this.messages.push(message);
    if(this.messages.length>100)this.messages.shift();
  }
  appendSectorSystemChat(text,color=2){
    text=koSystemMessage(text);
    this.appendChat({color,text});
    if(this.sector&&(this.sector.phase!=='result'||(this.sector.outcome==='clear'&&color==='item-award'))&&text){
      const history=this.sector.chat??[];
      const sequence=(history.at(-1)?.sequence??0)+1;
      this.sector.chat=[...history,{color,text,sequence}].slice(-100);
    }
  }
  waitForChatEcho(expected,timeoutMs=250){
    if(!expected||!this.connected||!this.socket)return Promise.resolve();
    const limit=expected.timeoutMs??timeoutMs;
    return new Promise(resolve=>{
      let settled=false;
      const done=()=>{
        if(settled)return;
        settled=true;
        clearTimeout(timer);
        this.off('frame',onFrame);
        this.off('closed',done);
        resolve();
      };
      const onFrame=frame=>{
        if(frame.commandId!==expected.commandId)return;
        if(expected.commandId===0x271a){
          if(expected.body){
            const incoming=frame.payload.length>=6?decodeChatText(frame.payload.subarray(6)):'';
            if(!incoming.includes(expected.body))return;
          }
          done();
          return;
        }
        if(expected.commandId===0x2737){
          if(expected.body){
            const incoming=decodeChatText(frame.payload);
            if(!incoming.includes(expected.body))return;
          }
          done();
          return;
        }
        if(expected.commandId===0x2f2b){
          const incoming=decodeChatWhisper(frame.payload);
          if(!incoming)return;
          if(incoming.whisperError){done();return;}
          if(expected.text&&incoming.text!==expected.text)return;
          done();
          return;
        }
        done();
      };
      const timer=setTimeout(done,limit);
      timer.unref?.();
      this.on('frame',onFrame);
      this.once('closed',done);
    });
  }
  chat(message,inSector=false,recipient=null,mode='all',macroKey=null) {
    if(!this.ready || !this.character)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    if(macroKey!==null){
      if(!inSector||!MATCH_CHAT_MACRO_KEYS.includes(macroKey))throw fail('INVALID_INPUT','사용할 수 없는 채팅 매크로입니다.');
      if(!this.sector||this.sector.phase==='result')throw fail('NO_SECTOR','먼저 행성전에 입장해 주세요.');
    }
    const limit=macroKey!==null?MATCH_CHAT_MACRO_MAX_LENGTH:inSector?SECTOR_CHAT_MAX_LENGTH:NATIVE_LOBBY_CHAT_MAX_LENGTH;
    if(typeof message==='string')message=message.normalize('NFC');
    const isCommand=typeof message==='string'&&message.startsWith('@');
    if(!isChatMessageText(message,limit)||(isCommand&&!this.isGm))throw fail('INVALID_INPUT',`메시지는 최대 ${limit}글자이며 한글·영문·숫자와 지원되는 기호를 사용할 수 있습니다.`);
    if(!(this.isGm&&isCommand))this.assertCleanText(message);
    const line=`[${this.character.name}] ${message}`;
    if(this.isGm&&isCommand){
      this.send(0x271a,encodeChatPacket(line,NATIVE_CHAT_TYPE.ALL));
      return {commandId:0x271a,timeoutMs:150};
    }
    if(mode==='guild'){
      if(this.guild?.status!==2)throw fail('NOT_IN_GUILD','길드에 가입한 후 길드 채팅을 이용해 주세요.');
      this.send(0x271a,encodeChatPacket(line,NATIVE_CHAT_TYPE.GUILD));
      if(inSector&&this.sector&&this.sector.phase!=='result'&&(this.room?.players?.length??0)<=1){
        const history=this.sector.chat??[];
        const sequence=(history.at(-1)?.sequence??0)+1;
        this.sector.chat=[...history,{color:NATIVE_CHAT_TYPE.GUILD,text:line,sequence}].slice(-100);
        this.stateVersion++;
        return null;
      }
      return {commandId:0x271a,body:message};
    }
    if(mode==='whisper'&&(recipient===null||recipient===undefined||!String(recipient).trim())){
      throw fail('INVALID_INPUT','접속 중인 플레이어가 아닙니다.');
    }
    if(recipient!==null){
      if(!validateNativeName(recipient,{strictAlphanumeric:false}).valid)
        throw fail('INVALID_INPUT','올바른 캐릭터 이름을 입력해 주세요.');
      if(recipient.toLowerCase()===this.character.name.toLowerCase())
        throw fail('INVALID_INPUT','자기 자신에게 귓속말을 보낼 수 없습니다.');
      const cleanRecipient=String(recipient).trim();
      const whisperText=`[${this.character.name}]Whisper : ${message}`;
      const now=Date.now();
      this.pendingWhisperRecipients=[...(this.pendingWhisperRecipients??[]).filter(item=>now-item.at<=15000),{recipient:cleanRecipient,text:whisperText,at:now}].slice(-10);
      this.send(0x2b44,encodeChatWhisper(this.character.name,cleanRecipient,message));
      return {commandId:0x2f2b,text:whisperText};
    }
    if(inSector){
      if(!this.sector||this.sector.phase==='result')throw fail('NO_SECTOR','먼저 행성전에 입장해 주세요.');
      if((this.room?.players?.length??0)>1){
        this.send(0x271a,encodeChatPacket(line,NATIVE_CHAT_TYPE.ALL));
        return {commandId:0x271a,body:message};
      }
      const history=this.sector.chat??[];
      const sequence=(history.at(-1)?.sequence??0)+1;
      const entry=this.isGm?{color:NATIVE_CHAT_TYPE.GM,text:`[*${this.character.name}*] ${message}`,sequence}:{text:line,sequence};
      this.sector.chat=[...history,entry].slice(-100);
      this.stateVersion++;
      return null;
    }
    // compareChat requires zero flags at byte4 and '[' at byte6.
    this.send(0x271a,encodeChatPacket(line,NATIVE_CHAT_TYPE.ALL));
    return {commandId:0x271a,body:message};
  }
  async requestUserInfo(targetName) {
    if(!this.connected)throw fail('DISCONNECTED','Game connection is closed');
    const req=userInfoRequest(targetName);
    const frame=await this.request(0x2b41,req,[0x2f27,0x272b],3000);
    return decodeUserInfo(frame.payload);
  }
  async refreshFriends(){
    if(!this.ready||!this.character)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    await this.request(0x2b26,lobbyIdentity(this.clientNumber,this.character.name),0x2f0e,3000);
    return this.friends;
  }
  async addFriend(targetName,{timeoutMs=FRIEND_REQUEST_TIMEOUT_MS}={}){
    if(!this.ready||!this.character||this.room)throw fail('NOT_IN_LOBBY','친구는 로비에서만 추가할 수 있습니다.');
    const trimmed=String(targetName??'').trim();
    if(!trimmed)throw fail('INVALID_INPUT','플레이어 목록에서 캐릭터를 선택해 주세요.');
    if(trimmed.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','자기 자신을 친구로 등록할 수 없습니다.');
    if(this.friends.some(f=>f.name.toLowerCase()===trimmed.toLowerCase()))throw fail('INVALID_INPUT','이미 친구로 등록되어 있습니다.');
    if(this.friends.length>=10)throw fail('INVALID_INPUT','친구는 최대 10명까지 등록할 수 있습니다.');
    return await new Promise((resolve,reject)=>{
      const onResult=res=>{clearTimeout(t);this.off('friendResult',onResult);if(res.ok)resolve(res.friends);else reject(fail('FRIEND_REJECTED',res.errorCode===3?'로비에 있는 플레이어만 친구로 추가할 수 있습니다.':'친구 요청이 거절되었거나 상대방이 현재 요청을 받을 수 없습니다.'));};
      const t=setTimeout(()=>{this.off('friendResult',onResult);reject(fail('TIMEOUT','친구 요청 시간이 초과되었습니다.'));},timeoutMs);
      t.unref?.();
      this.on('friendResult',onResult);
      try{this.send(0x2b27,friendRequestSimple(this.clientNumber,this.character.name,trimmed));}
      catch(e){clearTimeout(t);this.off('friendResult',onResult);reject(e);}
    });
  }
  async replyFriendRequest(accept){
    if(!this.character||!this.friendRequest)throw fail('NO_REQUEST','대기 중인 친구 요청이 없습니다.');
    const requester=this.friendRequest.requester;
    this.clearFriendRequestTimer();
    this.friendRequest=null;
    if(accept){
      await this.request(0x2b24,friendReplyRequest(this.clientNumber,true,this.character.name,requester),0x2f0c,4000);
    }else{
      this.send(0x2b24,friendReplyRequest(this.clientNumber,false,this.character.name,requester));
    }
  }
  async deleteFriend(targetName){
    if(!this.ready||!this.character)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    const trimmed=String(targetName??'').trim();
    if(!trimmed)throw fail('INVALID_INPUT','삭제할 친구를 선택해 주세요.');
    const reply=await this.request(0x2b25,friendRequestSimple(this.clientNumber,this.character.name,trimmed),0x2f0d,4000);
    const res=decodeFriendList(reply.payload);
    if(!res.ok)throw fail('FRIEND_REJECTED','친구 목록에 등록된 친구만 삭제할 수 있습니다.');
  }
  async inviteTrade(targetName){
    if(!this.ready||!this.character||this.room||this.trade)throw fail('NOT_IN_LOBBY','거래는 로비에서만 시작할 수 있습니다.');
    const trimmed=String(targetName??'').trim();
    if(!trimmed)throw fail('INVALID_INPUT','캐릭터 이름을 입력해 주세요.');
    if(trimmed.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','자기 자신과는 거래할 수 없습니다.');
    return await new Promise((resolve,reject)=>{
      const onReply=res=>{clearTimeout(t);this.off('tradeInviteReply',onReply);if(res.ok)resolve(this.trade);else reject(fail('TRADE_REJECTED',res.reason===1?'상대방이 거래 요청을 거절했습니다.':'상대방이 접속 중이 아니거나 현재 거래할 수 없습니다. 잠시 후 다시 시도해 주세요.'));};
      const t=setTimeout(()=>{this.off('tradeInviteReply',onReply);reject(fail('TIMEOUT','거래 요청에 응답이 없습니다.'));},12000);
      this.on('tradeInviteReply',onReply);
      try{this.send(0x2b53,tradeInviteRequest(this.clientNumber,this.character.name,trimmed));}
      catch(e){clearTimeout(t);this.off('tradeInviteReply',onReply);reject(e);}
    });
  }
  async replyTradeInvite(accept){
    if(!this.character||!this.tradeInvite)throw fail('NO_REQUEST','대기 중인 거래 요청이 없습니다.');
    const sender=this.tradeInvite.sender;
    this.tradeInvite=null;
    if(accept){
      await this.request(0x2f39,tradeInviteResponse({ok:true,reason:0,clientNumber:this.clientNumber,myName:this.character.name,partnerName:sender}),0x2f39,4000);
    }else{
      this.send(0x2f39,tradeInviteResponse({ok:false,reason:1,clientNumber:this.clientNumber,myName:this.character.name,partnerName:sender}));
    }
  }
  async stageTrade({complete=true,slots=[-1,-1,-1],gigas=0,botstract=0}={}){
    if(!this.character||!this.trade)throw fail('NO_TRADE','진행 중인 거래가 없습니다.');
    const cleanSlots=[0,1,2].map(i=>Number.isInteger(slots[i])&&slots[i]>=0&&slots[i]<=9?slots[i]:-1);
    const cleanGigas=Math.max(0,Math.trunc(Number(gigas)||0));
    const cleanBst=Math.max(0,Math.trunc(Number(botstract)||0));
    if(cleanGigas>(this.character.gigas??0)||cleanBst>(this.character.botStract??0))throw fail('INVALID_INPUT','기가 또는 봇스트랙트가 부족합니다.');
    const items=cleanSlots.map(s=>s>=0&&this.inventory?.[s]?{id:this.inventory[s],days:this.inventoryMeta?.[s]?.days??0,flag:this.inventoryMeta?.[s]?.flag??0}:{id:0,days:0,flag:0});
    this.trade.myOffer={items,gigas:cleanGigas,botstract:cleanBst};
    this.trade.myComplete=Boolean(complete);
    await this.request(0x2731,tradeCompleteRequest({clientNumber:this.clientNumber,myName:this.character.name,complete,slots:cleanSlots,gigas:cleanGigas,botstract:cleanBst}),0x2736,4000);
  }
  async acceptTrade(accept=true){
    if(!this.character||!this.trade)throw fail('NO_TRADE','진행 중인 거래가 없습니다.');
    if(!this.trade.myComplete||!this.trade.oppComplete)throw fail('TRADE_NOT_READY','두 플레이어 모두 거래 준비 완료 버튼을 먼저 눌러 주세요.');
    await this.request(0x2732,tradeAcceptRequest({clientNumber:this.clientNumber,myName:this.character.name,accept}),[0x2736,0x2733],4000);
  }
  async cancelTrade(){
    if(!this.character||!this.trade)return;
    try{await this.request(0x2734,tradeCancelRequest({clientNumber:this.clientNumber,myName:this.character.name}),0x2734,2000);}catch{}
    this.trade=null;
  }
  sendTradeChat(message){
    if(!this.character||!this.trade)throw fail('NO_TRADE','진행 중인 거래가 없습니다.');
    const cleaned=String(message??'').trim().slice(0,80);
    if(!isChatMessageText(cleaned,80))throw fail('INVALID_INPUT','거래 채팅은 최대 80글자이며 한글과 영문을 사용할 수 있습니다.');
    this.assertCleanText(cleaned);
    this.send(0x2737,tradeChatPacket(cleaned));
    return {commandId:0x2737,body:cleaned};
  }
  async refreshGuild(){
    if(!this.ready||!this.character)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    await this.request(0x2b60,guildIdentityRequest(this.clientNumber,this.character.name,this.guild.guildId),0x2f46,3000);
    if(this.guild.status===2){
      try{await this.request(0x2b63,guildIdentityRequest(this.clientNumber,this.character.name,this.guild.guildId,true),0x2f48,3000);}catch{}
    }
    return this.guild;
  }
  async createGuild(guildName){
    if(!this.ready||!this.character)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    const cfg=this.getLiveServerConfig();
    const minLevel=cfg.guildCreateMinLevel??GUILD_CREATE_MIN_LEVEL;
    const createCost=cfg.guildCreateGigasCost??GUILD_CREATE_COST;
    const trimmed=String(guildName??'').trim();
    if(trimmed.length<4||trimmed.length>20)throw fail('INVALID_INPUT',`길드 이름은 4~20글자로 입력해 주세요. 길드 생성에 ${createCost.toLocaleString()} 기가가 필요합니다.`);
    if(!/^[A-Za-z0-9]{4,20}$/.test(trimmed))throw fail('INVALID_INPUT','길드 이름이 올바르지 않습니다. 영문과 숫자만 사용할 수 있습니다.');
    this.assertCleanText(trimmed);
    if((this.character.level??1)<minLevel)throw fail('GUILD_REJECTED',`길드를 생성하려면 레벨 ${minLevel} 이상이어야 합니다.`);
    if((this.character.gigas??0)<createCost)throw fail('GUILD_REJECTED','기가가 부족합니다.');
    const reply=await this.request(0x2b55,guildNameRequest(this.clientNumber,this.character.name,trimmed),0x2f3a,4000);
    const res=decodeGuildSimpleResult(reply.payload);
    if(!res.ok){
      const errMap={1:'이미 같은 이름의 길드가 있습니다.',2:`길드를 생성하려면 레벨 ${minLevel} 이상이어야 합니다.`,3:'기가가 부족합니다.',4:'길드 이름이 올바르지 않습니다. 영문과 숫자만 사용할 수 있습니다.',5:'이미 길드에 가입되어 있습니다.'};
      throw fail('GUILD_REJECTED',errMap[res.errorCode]??'길드를 생성하지 못했습니다.');
    }
    this.character.gigas-=createCost;
    await this.refreshGuild();
  }
  async applyGuild(guildName){
    if(!this.ready||!this.character)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    const trimmed=String(guildName??'').trim();
    if(!trimmed)throw fail('INVALID_INPUT','가입할 길드 이름을 입력해 주세요.');
    const reply=await this.request(0x2b56,guildNameRequest(this.clientNumber,this.character.name,trimmed),0x2f3c,4000);
    const res=decodeGuildSimpleResult(reply.payload);
    if(!res.ok){
      const errMap={1:'가입하려는 길드가 존재하지 않습니다.',2:'이미 길드에 가입되어 있습니다.',3:'길드 인원이 가득 찼습니다.',4:'이미 가입 요청을 보냈습니다.'};
      throw fail('GUILD_REJECTED',errMap[res.errorCode]??'길드 가입 요청을 처리하지 못했습니다.');
    }
    await this.refreshGuild();
  }
  async cancelGuildApplication(){
    if(!this.ready||!this.character)throw fail('NOT_IN_LOBBY','먼저 로비에 입장해 주세요.');
    const reply=await this.request(0x2b57,guildIdentityRequest(this.clientNumber,this.character.name,this.guild.guildId),0x2f3e,4000);
    if(!decodeGuildSimpleResult(reply.payload).ok)throw fail('GUILD_REJECTED','대기 중인 길드 가입 신청이 없습니다.');
    await this.refreshGuild();
  }
  async inviteGuild(targetName){
    if(!this.ready||!this.character||!this.guild.isMaster||this.guild.status!==2)throw fail('NOT_GUILD_MASTER','길드장만 플레이어를 초대할 수 있습니다.');
    const trimmed=String(targetName??'').trim();
    if(!trimmed)throw fail('INVALID_INPUT','길드에 초대할 캐릭터 이름을 입력해 주세요.');
    if(trimmed.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','자기 자신을 초대할 수 없습니다.');
    return await new Promise((resolve,reject)=>{
      const onReply=res=>{clearTimeout(t);this.off('guildInviteReply',onReply);if(res.ok)resolve(true);else reject(fail('GUILD_REJECTED',res.reason===1?'상대방이 길드 초대를 거절했습니다.':'상대방이 접속 중이 아니거나 현재 요청에 응답할 수 없습니다.'));};
      const t=setTimeout(()=>{this.off('guildInviteReply',onReply);reject(fail('TIMEOUT','길드 초대에 응답이 없습니다.'));},12000);
      this.on('guildInviteReply',onReply);
      try{this.send(0x2b62,guildInviteRequest(this.clientNumber,this.character.name,trimmed));}
      catch(e){clearTimeout(t);this.off('guildInviteReply',onReply);reject(e);}
    });
  }
  async replyGuildInvite(accept){
    if(!this.character||!this.guildInvite)throw fail('NO_REQUEST','대기 중인 길드 초대가 없습니다.');
    const inviter=this.guildInvite.inviter;
    this.guildInvite=null;
    this.send(0x2f47,guildInviteResponse({ok:Boolean(accept),reason:accept?0:1,clientNumber:this.clientNumber,myName:this.character.name,inviterName:inviter}));
    if(accept){try{await delay(120);await this.refreshGuild();}catch{}}
  }
  async kickGuildMember(targetName){
    if(!this.ready||!this.character||!this.guild.isMaster||this.guild.status!==2)throw fail('NOT_GUILD_MASTER','길드장만 길드원을 추방할 수 있습니다.');
    const trimmed=String(targetName??'').trim();
    if(!trimmed||trimmed.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','자기 자신을 길드에서 추방할 수 없습니다.');
    const reply=await this.request(0x2b59,guildMemberActionRequest(this.clientNumber,this.guild.guildId,this.character.name,trimmed),0x2f3f,4000);
    if(!decodeGuildSimpleResult(reply.payload).ok)throw fail('GUILD_REJECTED','길드원을 추방하지 못했습니다.');
    await this.refreshGuild();
  }
  async fetchGuildRequests(){
    if(!this.ready||!this.character||!this.guild.isMaster||this.guild.status!==2)throw fail('NOT_GUILD_MASTER','길드장만 가입 신청 목록을 확인할 수 있습니다.');
    await this.request(0x2b64,guildIdentityRequest(this.clientNumber,this.character.name,this.guild.guildId,true),0x2f49,3000,buf=>buf.length>=25);
    return this.guild.requests;
  }
  async decideGuildRequest(applicant,accept){
    if(!this.ready||!this.character||!this.guild.isMaster||this.guild.status!==2)throw fail('NOT_GUILD_MASTER','길드장만 가입 신청을 승인하거나 거절할 수 있습니다.');
    const cmd=accept?0x2b5a:0x2b5b;
    await this.request(cmd,guildMemberActionRequest(this.clientNumber,this.guild.guildId,this.character.name,applicant),0x2f49,4000,buf=>buf.length>=25);
    await this.refreshGuild();
  }
  async expandGuild(){
    if(!this.ready||!this.character||!this.guild.isMaster||this.guild.status!==2)throw fail('NOT_GUILD_MASTER','길드장만 길드를 확장할 수 있습니다.');
    const cfg=this.getLiveServerConfig();
    const maxCap=cfg.guildMaxMembersCap??100;
    const baseCost=cfg.guildExpandBaseCost??50000;
    if(this.guild.maxMembers>=maxCap)throw fail('GUILD_REJECTED','길드 정원을 더 이상 늘릴 수 없습니다.');
    const tierStep=Math.max(0,Math.floor((this.guild.maxMembers-(cfg.guildStartMaxMembers??10))/10));
    const cost=Math.min(0x7fffffff,baseCost*Math.pow(2,Math.min(tierStep,20)));
    if((this.character.gigas??0)<cost)throw fail('GUILD_REJECTED','길드 확장에 필요한 기가가 부족합니다.');
    const reply=await this.request(0x2b5c,guildExpandRequest(this.clientNumber,this.guild.guildId,this.character.name,cost),0x2f40,4000);
    const res=decodeGuildSimpleResult(reply.payload);
    if(!res.ok)throw fail('GUILD_REJECTED',res.errorCode===3?'길드 확장에 필요한 기가가 부족합니다.':'길드 정원을 더 이상 늘릴 수 없습니다.');
    this.character.gigas-=cost;
    await this.refreshGuild();
  }
  async withdrawGuild(){
    if(!this.ready||!this.character||this.guild.status!==2)throw fail('NOT_IN_GUILD','가입한 길드가 없습니다.');
    if(this.guild.isMaster&&(this.guild.memberCount>1||this.guild.members.length>1))throw fail('GUILD_REJECTED','길드를 해산하려면 다른 길드원이 모두 탈퇴하거나 추방되어야 합니다.');
    const reply=await this.request(0x2b5d,guildIdentityRequest(this.clientNumber,this.character.name,this.guild.guildId),0x2f42,4000);
    if(!decodeGuildSimpleResult(reply.payload).ok)throw fail('GUILD_REJECTED','길드에서 탈퇴하지 못했습니다.');
    this.guild=emptyGuildState();
    this.character.guild='';
  }
  async updateGuildNotice(notice){
    if(!this.ready||!this.character||!this.guild.isMaster||this.guild.status!==2)throw fail('NOT_GUILD_MASTER','길드장만 길드 공지를 변경할 수 있습니다.');
    const cleaned=String(notice??'').slice(0,100);
    this.assertCleanText(cleaned);
    const reply=await this.request(0x2b73,guildNoticeRequest(this.clientNumber,this.guild.guildId,this.character.name,cleaned),0x2f58,4000);
    if(!decodeGuildSimpleResult(reply.payload).ok)throw fail('GUILD_REJECTED','길드 공지를 변경하지 못했습니다.');
    this.guild.notice=cleaned;
  }
  async fetchMemoList(){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const reply=await this.request(0x2b28,memoListRequest(this.clientNumber,this.character.name),0x2f10,4000);
    const parsed=decodeMemoListReply(reply.payload);
    if(!parsed.ok)throw fail('MEMO_REJECTED','쪽지 목록을 불러오지 못했습니다.');
    this.memos=parsed.memos;
    return this.memos;
  }
  async sendMemo(recipient,messageText){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const target=String(recipient??'').trim();
    const msg=String(messageText??'').trim();
    if(!target)throw fail('INVALID_INPUT','캐릭터 이름을 입력해 주세요.');
    if(target.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','자기 자신에게 메시지를 보낼 수 없습니다.');
    if(!msg)throw fail('INVALID_INPUT','메시지를 입력해 주세요.');
    this.assertCleanText(msg);
    const reply=await this.request(0x2b29,memoSendRequest(this.clientNumber,this.character.name,target,msg),0x2f11,4000);
    if(reply.payload[0]!==1){
      if(reply.payload[1]===6)throw fail('MEMO_REJECTED','나를 차단한 플레이어에게 쪽지를 보낼 수 없습니다.');
      throw fail('MEMO_REJECTED','쪽지를 보내지 못했습니다. 상대방의 접속 정보와 쪽지함 용량을 확인해 주세요.');
    }
    return true;
  }
  async readMemo(memoId){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const id=Number(memoId);
    if(!Number.isInteger(id)||id<=0)throw fail('INVALID_INPUT','읽을 메시지를 선택해 주세요.');
    const reply=await this.request(0x2b2a,memoReadRequest(this.clientNumber,this.character.name,id),0x2f12,4000);
    const body=decodeMemoBodyReply(reply.payload);
    if(!body.ok)throw fail('MEMO_REJECTED','쪽지를 열지 못했습니다.');
    this.lastMemo={id,sender:body.sender,message:body.message};
    return this.lastMemo;
  }
  async deleteMemo(memoId){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const id=Number(memoId);
    if(!Number.isInteger(id)||id<=0)throw fail('INVALID_INPUT','읽을 메시지를 선택해 주세요.');
    const reply=await this.request(0x2b2b,memoDeleteRequest(this.clientNumber,this.character.name,id),0x2f13,4000);
    const res=decodeMemoDeleteReply(reply.payload);
    if(!res.ok)throw fail('MEMO_REJECTED','쪽지를 삭제하지 못했습니다.');
    return true;
  }
  async fetchGiftList(){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const reply=await this.request(0x2b2d,giftListRequest(this.clientNumber,this.character.name),0x2f15,4000);
    const parsed=decodeGiftListReply(reply.payload);
    if(!parsed.ok)throw fail('GIFT_REJECTED','선물 목록을 불러오지 못했습니다.');
    this.gifts=parsed.gifts;
    return this.gifts;
  }
  async sendGift({giftType=0,recipient='',title='',itemSlot=-1,gigas=0,botstract=0}={}){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const target=String(recipient??'').trim();
    const subj=String(title??'').trim();
    if(!target)throw fail('INVALID_INPUT','캐릭터 이름을 입력해 주세요.');
    if(target.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','자기 자신에게 선물을 보낼 수 없습니다.');
    if(!subj)throw fail('INVALID_INPUT','선물 제목을 입력해 주세요.');
    this.assertCleanText(subj);
    const t=Number(giftType);
    if(t===0&&(!Number.isInteger(itemSlot)||itemSlot<0||itemSlot>9||!(this.inventory?.[itemSlot])))throw fail('INVALID_INPUT','선물을 먼저 선택해 주세요.');
    if(t===1&&(!Number.isInteger(gigas)||gigas<=0||gigas>(this.character.gigas??0)))throw fail('INVALID_INPUT','선물할 기가 수량을 입력해 주세요.');
    if(t===2&&(!Number.isInteger(botstract)||botstract<=0||botstract>(this.character.botStract??0)))throw fail('INVALID_INPUT','선물할 수집 아이템 수량을 입력해 주세요.');
    const reply=await this.request(0x2b2e,giftSendRequest({clientNumber:this.clientNumber,giftType:t,senderName:this.character.name,recipientName:target,title:subj,itemSlotOrId:itemSlot,gigas,botstract}),0x2f16,4000);
    const res=decodeGiftBalanceReply(reply.payload);
    if(!res.ok){
      if(res.errorCode===10)throw fail('GIFT_REJECTED','나를 차단한 플레이어에게 선물을 보낼 수 없습니다.');
      throw fail('GIFT_REJECTED',res.errorCode===0x42?'선택한 아이템은 다른 플레이어에게 선물할 수 없습니다.':'선물 전송에 실패했습니다. 캐릭터 이름, 보유 재화 및 상대방 선물함을 확인해 주세요.');
    }
    return true;
  }
  async sendShopGift({username='',recipient='',title='',itemId=0}={}){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const target=String(recipient??'').trim();
    const subj=String(title??'').trim();
    const id=Number(itemId);
    if(!target)throw fail('INVALID_INPUT','캐릭터 이름을 입력해 주세요.');
    if(target.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','자기 자신에게 선물을 보낼 수 없습니다.');
    if(!subj)throw fail('INVALID_INPUT','선물 제목을 입력해 주세요.');
    this.assertCleanText(subj);
    if(!Number.isInteger(id)||id<=0)throw fail('INVALID_INPUT','선물을 먼저 선택해 주세요.');
    let accepted=false,balanceReceived=false;
    const reply=await this.request(0x2b66,shopGiftRequest({clientNumber:this.clientNumber,username,recipientName:target,title:subj,itemId:id}),
      [0x2f4b,INVENTORY_FRAME.BALANCE_SHOP,INVENTORY_FRAME.SHOP_STATE],4000,(payload,command)=>{
        if(command===0x2f4b){accepted=payload[0]===1;return !accepted;}
        if(command===INVENTORY_FRAME.BALANCE_SHOP){balanceReceived=accepted&&Boolean(decodeInventoryBalance(payload));return false;}
        return balanceReceived&&decodeCoinBalance(payload)!==null;
      });
    if(reply.commandId===0x2f4b){
      const code=reply.payload[1];
      if(code===10)throw fail('GIFT_REJECTED','나를 차단한 플레이어에게 선물을 보낼 수 없습니다.');
      throw fail('GIFT_REJECTED',code===0x41?'아이템 선물에 필요한 재화가 부족합니다.':code===0x42?'선택한 아이템은 다른 플레이어에게 선물할 수 없습니다.':'상점 아이템 선물에 실패했습니다.');
    }
    return true;
  }
  async claimGift(listIndex,giftType=0){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const idx=Number(listIndex);
    if(!Number.isInteger(idx)||idx<0||idx>=15)throw fail('INVALID_INPUT','선물을 선택해 주세요.');
    let res;
    await this.request(0x2b31,giftClaimRequest(this.clientNumber,giftType,idx,this.character.name),[0x2f18,0x2f15],4000,(payload,id)=>{
      if(id===0x2f15)return Boolean(res?.ok);
      res=decodeGiftBalanceReply(payload);
      return !res.ok;
    });
    if(!res.ok)throw fail('GIFT_REJECTED',res.errorCode===0x61?'인벤토리가 가득 찼습니다.':'선물을 받지 못했습니다.');
    return true;
  }
  async deleteGift(listIndex){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const idx=Number(listIndex);
    if(!Number.isInteger(idx)||idx<0||idx>=15)throw fail('INVALID_INPUT','삭제할 선물을 선택해 주세요.');
    const reply=await this.request(0x2b30,giftDeleteRequest(this.clientNumber,this.character.name,idx),0x2f17,4000);
    if(reply.payload[0]!==1)throw fail('GIFT_REJECTED','선물을 삭제하지 못했습니다.');
    await this.fetchGiftList();
    return true;
  }
  async fetchRankList(tab=0,query=''){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const t=Number(tab)===1?1:0;
    if(query&&!isChatText(query,15))throw fail('INVALID_INPUT','검색어는 최대 15바이트(한글 7글자)입니다.');
    const reply=await this.request(0x2b75,rankListRequest(this.clientNumber,t,query),0x2f59,4000);
    const parsed=decodeRankListReply(reply.payload);
    if(!parsed.ok)throw fail('RANK_REJECTED','순위 정보를 불러오지 못했습니다.');
    this.rankings={tab:parsed.tab,entries:parsed.entries.map(r=>({...r,botTypeName:({1:'패치',2:'서지',3:'램'})[r.botType]??''}))};
    return this.rankings;
  }
  async debugAdjust(op,value){
    if(!this.connected||!this.character)throw fail('NO_CHARACTER','Load a character first');
    const ops={
      'add-level':DEBUG_ADJUST_OP.ADD_LEVEL,
      'set-level':DEBUG_ADJUST_OP.SET_LEVEL,
      'add-gigas':DEBUG_ADJUST_OP.ADD_GIGAS,
      'set-gigas':DEBUG_ADJUST_OP.SET_GIGAS,
      'add-coins':DEBUG_ADJUST_OP.ADD_COINS,
      'set-coins':DEBUG_ADJUST_OP.SET_COINS,
    };
    const code=typeof op==='string'?ops[op]:Number(op);
    const num=Number(value);
    if(!Number.isInteger(code)||code<1||code>6||!Number.isFinite(num)||!Number.isInteger(num)){
      throw fail('INVALID_INPUT','Invalid debug adjustment parameters');
    }
    const reply=await this.request(0x2b76,debugAdjustRequest(this.clientNumber,this.character.name,code,num),0x2f5a,4000);
    const parsed=decodeDebugAdjustReply(reply.payload);
    if(!parsed.ok)throw fail('DEBUG_REJECTED','Server rejected debug adjustment.');
    return parsed;
  }
  async debugGrantItem(itemId){
    if(!this.connected||!this.character)throw fail('NO_CHARACTER','Load a character first');
    if(this.room)throw fail('IN_ROOM','Return to the lobby to grant an item.');
    if(!Number.isInteger(itemId)||!offShopItems.has(itemId))throw fail('INVALID_INPUT','Select an off-shop item from the catalogue.');
    const reply=await this.request(DEBUG_GRANT_COMMAND,debugGrantRequest(itemId),DEBUG_GRANT_REPLY,4000);
    const result=decodeDebugGrantReply(reply.payload,itemId);
    if(result?.code===0x44)throw fail('INVENTORY_FULL','Inventory is full. Free a slot and try again.');
    if(!result?.inventory)throw fail('DEBUG_REJECTED','The channel could not grant the item.');
    this.inventory=result.inventory.items;
    this.inventoryMeta=result.inventory.meta;
    return result.slot;
  }
  async addBlockedUser(name){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const target=String(name??'').trim();
    if(!target)throw fail('INVALID_INPUT','캐릭터 이름을 입력해 주세요.');
    if(target.toLowerCase()===this.character.name.toLowerCase())throw fail('INVALID_INPUT','Cannot find this BOT, check the name and try again.');
    if(this.blockedUsers.some(u=>u.toLowerCase()===target.toLowerCase()))throw fail('BLOCK_REJECTED','This BOT is already on the list!');
    if(this.blockedUsers.length>=BLOCK_LIST_MAX_ENTRIES)throw fail('BLOCK_REJECTED','You cannot add anymore BOTS to your Block List.  (Limit 20)');
    const reply=await this.request(BLOCK_ADD_COMMAND,blockAddRequest(this.clientNumber,target),BLOCK_ADD_REPLY_COMMAND,4000);
    const res=decodeBlockMutateReply(reply.payload);
    if(res.status!==1){
      const errMap={
        0xbd:'Cannot find this BOT, check the name and try again.',
        0xbe:'This BOT is already on the list!',
        0xbf:'You cannot add anymore BOTS to your Block List.  (Limit 20)',
      };
      throw fail('BLOCK_REJECTED',errMap[res.errorCode]??'Cannot find this BOT, check the name and try again.');
    }
    return this.blockedUsers;
  }
  async removeBlockedUser(name){
    if(!this.ready||!this.character)throw fail('NOT_READY','먼저 로비에 입장해 주세요.');
    const target=String(name??'').trim();
    if(!target)throw fail('INVALID_INPUT','Please select a BOT to delete.');
    const reply=await this.request(BLOCK_DELETE_COMMAND,blockDeleteRequest(this.clientNumber,target),BLOCK_DELETE_REPLY_COMMAND,4000);
    const res=decodeBlockMutateReply(reply.payload);
    if(res.status!==1)throw fail('BLOCK_REJECTED','You cannot delete this BOT at this time, try again later.');
    return this.blockedUsers;
  }
  snapshot() {const now=Date.now(),fresh=ev=>ev&&(!ev.at||now-ev.at<=10000)?ev:null;const activeFriendReq=this.friendRequest&&(!this.friendRequest.expiresAt||this.friendRequest.expiresAt>now)?this.friendRequest:null;return {sessionId:this.sessionId,stateVersion:this.stateVersion,connected:this.connected,character:this.character,inventory:this.inventory??null,inventoryMeta:this.inventoryMeta??null,equipment:this.equipment??null,equipmentMeta:this.equipmentMeta??null,coins:this.coins??null,room:this.room,sector:this.sector?{...this.sector,confirmedKillIds:[...this.sector.confirmedKillIds??[]],confirmedKillForms:{...this.sector.confirmedKillForms}}:null,rooms:this.rooms,players:this.players,messages:this.messages,ready:this.ready,lobbyMode:this.lobbyMode??null,lobbyPage:this.lobbyPage??null,lastError:this.lastError??null,frames:this.frames,friends:this.friends,friendRequest:activeFriendReq,tradeInvite:this.tradeInvite,trade:this.trade,guild:this.guild,guildInvite:this.guildInvite,lastGuildEvent:fresh(this.lastGuildEvent),lastTradeEvent:fresh(this.lastTradeEvent),lastRoomEvent:fresh(this.lastRoomEvent),memos:this.memos,unreadMemos:this.unreadMemos,lastMemo:this.lastMemo,lastMemoEvent:fresh(this.lastMemoEvent),gifts:this.gifts,unreadGifts:this.gifts.filter(g=>!g.claimed).length,lastGiftEvent:this.lastGiftEvent,rankings:this.rankings,blockedUsers:[...this.blockedUsers]};}
  close() {this.clearFriendRequestTimer();this.ready=false;this.connected=false;this.room=null;this.trade=null;this.tradeInvite=null;this.friendRequest=null;this.guildInvite=null;this.lastRoomEvent=null;this.sectorDeathWait?.abort();this.sectorDeathWait=null;this.sector=null;const sock=this.socket;this.socket=null;sock?.destroy();this.emit('closed');}
}

/** Per-token session tracking allowing multiple independent browser tabs/sessions without collision. */
export class ClientSessions {
  constructor({gatewayKey=process.env.BOTS_GATEWAY_CHANNEL_KEY,accountAdmin=defaultAccountAdmin,serverConfigFile,profanityOverridesFile,telemetry=null,moduleHost=null,loginFn=loginLocal,discoverChannelsFn=discoverChannelsLocal}={}){
    if(gatewayKey!==undefined&&!/^[0-9a-fA-F]{64}$/.test(gatewayKey))
      throw new TypeError('Invalid gateway channel key');
    this.gatewayKey=gatewayKey===undefined?undefined:Buffer.from(gatewayKey,'hex');
    this.accountAdmin=accountAdmin;
    this.serverConfigFile=serverConfigFile;
    this.profanityOverridesFile=profanityOverridesFile;
    this.telemetry=telemetry;
    this.moduleHost=moduleHost;
    this.loginFn=loginFn;
    this.discoverChannelsFn=discoverChannelsFn;
    this.sessions=new Map();
    this.evictedSessions=new Map();
    this.pendingLogins=new Map();
    this.closed=false;
    this.cleanup=setInterval(()=>{
      this.cleanupStale();
    },60000);
    this.cleanup.unref();
  }
  cleanupStale(now=Date.now(),maxAgeMs=30*60*1000){
    let purged=0;
    for(const [token,session] of this.sessions.entries()){
      if(now-session.touched>maxAgeMs){
        this.logout(token);
        purged++;
      }
    }
    for(const [token,entry] of this.evictedSessions.entries()){
      if(now-entry.at>maxAgeMs)this.evictedSessions.delete(token);
    }
    return purged;
  }
  evictionReason(token,now=Date.now(),maxAgeMs=30*60*1000){
    if(!token)return null;
    const entry=this.evictedSessions.get(token);
    if(!entry)return null;
    if(now-entry.at>maxAgeMs){
      this.evictedSessions.delete(token);
      return null;
    }
    return entry.reason;
  }
  evictUserSessions(username,reason='overlapping-login',excludeToken=null){
    const target=String(username??'').trim().toLowerCase();
    if(!target)return 0;
    let evicted=0;
    for(const [token,session] of Array.from(this.sessions.entries())){
      if(token===excludeToken)continue;
      if(String(session.username??'').trim().toLowerCase()===target){
        this.evictedSessions.set(token,{reason,at:Date.now()});
        if(this.evictedSessions.size>512){
          const oldest=this.evictedSessions.keys().next().value;
          if(oldest!==undefined)this.evictedSessions.delete(oldest);
        }
        this.logout(token);
        evicted++;
      }
    }
    return evicted;
  }
  get current(){return this.sessions.values().next().value??null;}
  set current(session){
    if(!session){this.sessions.clear();return;}
    const token=session.token??'default-session';
    session.token=token;
    this.sessions.set(token,session);
  }
  async login(username,password,displayUsername=username) {
    const accountKey=String(username??'').trim().toLowerCase();
    if(!accountKey){
      const result=await this.loginFn({username,password,format:'ohka',timeoutMs:4000});
      return {login:result};
    }
    const previous=this.pendingLogins.get(accountKey)??Promise.resolve();
    let release;
    const current=new Promise(resolve=>{release=resolve;});
    const tail=previous.catch(()=>{}).then(()=>current);
    this.pendingLogins.set(accountKey,tail);
    await previous.catch(()=>{});
    try{
      await this.accountAdmin?.expireTimedBanIfDue?.(username).catch(()=>null);
      const result=await this.loginFn({username,password,format:'ohka',timeoutMs:4000});
      if(!result.ok)return {login:result};
      const [discovery,isGm,muteUntil,cfg]=await Promise.all([
        this.discoverChannelsFn({timeoutMs:2000}),
        this.accountAdmin?.isAccountGm?.(username).catch(()=>false)??Promise.resolve(false),
        this.accountAdmin?.getAccountMuteUntil?.(username).catch(()=>0)??Promise.resolve(0),
        readServerConfig(this.serverConfigFile).catch(()=>({...SERVER_CONFIG_DEFAULTS})),
      ]);
      if(cfg.maintenanceMode&&!isGm){
        return {login:{ok:false,status:'maintenance',message:cfg.maintenanceMessage||SERVER_CONFIG_DEFAULTS.maintenanceMessage}};
      }
      // Evict any active session for the same account after credentials succeed
      // so two browsers cannot access the same account simultaneously.
      this.evictUserSessions(username,'overlapping-login');
      const session={
        token:randomBytes(32).toString('hex'),
        username,displayUsername,
        isGm:Boolean(isGm),
        muteUntil:Number(muteUntil)||0,
        debugCheats:{infiniteHp:false,oneHitKill:false},
        touched:Date.now(),
        channels:discovery.channels,
        channelSlot:null,
        game:null,
      };
      this.sessions.set(session.token,session);
      if(this.moduleHost){
        await this.moduleHost.runOnLogin({session,username});
      }
      return {token:session.token,login:result,state:this.state(session.token)};
    }finally{
      release();
      if(this.pendingLogins.get(accountKey)===tail)this.pendingLogins.delete(accountKey);
    }
  }
  async diagnosticLogin(options) {
    return await loginLocal(options);
  }
  isGmSession(token){return Boolean(token&&this.sessions.get(token)?.isGm);}
  evictUsername(username,reason='admin-evicted'){
    return this.evictUserSessions(username,reason);
  }
  broadcastNotice(message){
    const textMsg=`[공지] ${String(message??'').trim()}`;
    let delivered=0;
    for(const session of this.sessions.values()){
      const g=session?.game;
      if(!g?.connected)continue;
      const entry={color:2,text:textMsg};
      if(g.sector){
        const history=g.sector.chat??[];
        const sequence=(history.at(-1)?.sequence??0)+1;
        g.sector.chat=[...history,{sequence,...entry}].slice(-120);
      }else{
        g.messages.push(entry);
        if(g.messages.length>80)g.messages.shift();
      }
      g.emit('frame',{commandId:0x271a,payload:Buffer.alloc(0)});
      delivered++;
    }
    return delivered;
  }
  async refreshUsernameSheet(username){
    const target=String(username??'').toLowerCase();
    let refreshed=0,deferred=0;
    for(const session of this.sessions.values()){
      if(String(session.username??'').toLowerCase()!==target)continue;
      const g=session.game;
      if(!g?.connected||!g.ready||!g.character||g.room||g.trade){deferred++;continue;}
      try{await this.withInventoryOperation(session,()=>g.refreshLobbyCharacterSheet());refreshed++;}catch{deferred++;}
    }
    return {refreshed,deferred};
  }
  setUsernameGm(username,isGm){
    const target=String(username??'').trim().toLowerCase();
    if(!target)return;
    const next=Boolean(isGm);
    for(const session of this.sessions.values()){
      if(String(session.username??'').toLowerCase()===target){
        session.isGm=next;
        if(session.game)session.game.isGm=next;
      }
    }
  }
  setUsernameMuted(username,muteUntil){
    const target=String(username??'').trim().toLowerCase();
    if(!target)return;
    const next=Number(muteUntil)||0;
    for(const session of this.sessions.values()){
      if(String(session.username??'').toLowerCase()===target){
        session.muteUntil=next;
      }
    }
  }
  listLiveSessions(now=Date.now()){
    const out=[];
    for(const s of this.sessions.values()){
      const g=s.game;
      const screen=g?.sector?'match':g?.room?'room':g?.ready?'lobby':g?.connected?'character':'channel-select';
      out.push({
        username:s.username,
        characterName:g?.character?.name??'',
        level:g?.character?.level??0,
        isGm:Boolean(s.isGm),
        isGuest:Boolean(s.isGuest),
        channelSlot:s.channelSlot??null,
        connected:Boolean(g?.connected),
        screen,
        roomNumber:g?.room?.number??null,
        roomName:g?.room?.name??'',
        idleSec:Math.max(0,Math.round((now-(s.touched??now))/1000)),
        muteUntil:Number(s.muteUntil)||0,
      });
    }
    return out;
  }
  setDebugCheats(token,input={}){
    const s=this.require(token);
    s.debugCheats={
      infiniteHp:Boolean(input?.infiniteHp),
      oneHitKill:Boolean(input?.oneHitKill),
    };
    this.matchAuthority?.setSessionDebugCheats?.(s,s.debugCheats);
    return this.state(token);
  }
  require(token){if(!token||!this.sessions.has(token))throw fail('UNAUTHENTICATED','Please log in');const s=this.sessions.get(token);s.touched=Date.now();return s;}
  state(token){const s=this.require(token);const debugEnabled=!this.moduleHost||Boolean(this.moduleHost.isModuleEnabled?.('debug-mode'));const debugCheats=debugEnabled?{...(s.debugCheats??{infiniteHp:false,oneHitKill:false})}:{infiniteHp:false,oneHitKill:false};const base={username:s.username,displayUsername:s.displayUsername??s.username,isGm:Boolean(s.isGm),debugCheats,channels:s.channels,channelSlot:s.channelSlot??null,game:s.game?.snapshot()??null,mode:'multi-session',token:s.token};return this.moduleHost?this.moduleHost.extendSessionState(s,base):base;}
  async runWithModuleHooks(s,action,operation,input,fn){
    const serverConfig=this.readLiveServerConfig();
    if(this.moduleHost){
      await this.moduleHost.runBeforeAction({session:s,action,operation,input,serverConfig});
    }
    const result=await fn();
    if(this.moduleHost){
      await this.moduleHost.runAfterAction({session:s,action,operation,input,serverConfig,result});
    }
    return result;
  }
  async channel(token,slot){
    const s=this.require(token);
    if(!s.channels.some(x=>x.slot===slot))throw fail('INVALID_CHANNEL','Channel unavailable');
    if(s.pendingChannelOperation||s.game?.pendingInventoryOperation)throw fail('BUSY','A channel or inventory operation is already running');
    if(s.game?.connected && s.channelSlot===slot)return this.state(token);
    s.pendingChannelOperation=true;
    try{
      if(s.game){
        await s.game.exitChannel();
        this.require(token);
      }
      const game=new GameConnection({serverConfigFile:this.serverConfigFile,profanityOverridesFile:this.profanityOverridesFile});
      game.isGm=Boolean(s.isGm);
      game.on('sector-item-award',award=>{
        for(const peer of this.sessions.values()){
          const target=peer.game;
          if(!target||target===game||target.room?.number!==game.room.number||
            target.sector?.run!==game.sector.run)continue;
          if(target.recordSectorItemAward(award))target.emit('frame',{commandId:SECTOR_ITEM_GRANT});
        }
      });
      s.game=game;
      s.channelSlot=slot;
      try{await game.openCharacter(s.username,this.gatewayKey);}
      catch(error){game.close();s.game=null;s.channelSlot=null;throw error;}
      return this.state(token);
    }finally{s.pendingChannelOperation=false;}
  }
  async exitChannel(token){
    const s=this.require(token);
    if(s.pendingChannelOperation||s.game?.pendingInventoryOperation)throw fail('BUSY','A channel or inventory operation is already running');
    s.pendingChannelOperation=true;
    try{
      if(s.game)await s.game.exitChannel();
      s.game=null;s.channelSlot=null;
      return this.state(token);
    }finally{s.pendingChannelOperation=false;}
  }
  async lobbyRoster(token){
    const s=this.require(token);
    if(!s.game)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    await s.game.refreshLobbyRoster();
    return this.state(token);
  }
  async character(token,name,type){const s=this.require(token);if(!s.game)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');return this.runWithModuleHooks(s,'character','create',{name,type},async()=>{await s.game.createCharacter(s.username,name,type);return this.state(token);});}
  async lobby(token,mode,page){const s=this.require(token);if(!s.game)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');if(![0,1,2].includes(mode)||!Number.isInteger(page)||page<0||page>LOBBY_ROOM_MAX_PAGE)throw fail('INVALID_INPUT','Invalid lobby page');return this.runWithModuleHooks(s,'lobby','enter',{mode,page},async()=>{await s.game.enterLobby(mode,page);return this.state(token);});}
  readLiveServerConfig(){
    return readServerConfigSync(this.serverConfigFile);
  }
  async roomOperation(token,operation,input){const s=this.require(token),g=s.game;if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');if(g.pendingRoomOperation)throw fail('BUSY','A room operation is already running');const cfg=this.readLiveServerConfig();if(this.moduleHost)await this.moduleHost.runBeforeAction({session:s,action:'room',operation,input,serverConfig:cfg});if(operation==='create'){if((input.rule===0||input.rule===1)&&cfg.pvpModeEnabled===false)throw fail('FEATURE_DISABLED','PvP modes are disabled by the server administrator.');if(input.rule===3&&cfg.baseModeEnabled===false)throw fail('FEATURE_DISABLED','Base mode is disabled by the server administrator.');if((g.rooms?.length??0)>=cfg.maxRoomsPerChannel)throw fail('ROOM_LIMIT',`Channel room limit reached (${cfg.maxRoomsPerChannel}).`);}if(operation==='join'){const target=g.rooms?.find(r=>r.number===input.number);if(target&&(target.players??0)>=cfg.maxPlayersPerRoom)throw fail('ROOM_FULL',`Room is full (server cap: ${cfg.maxPlayersPerRoom} players).`);}g.pendingRoomOperation=true;try{if(operation==='create')await g.createRoom(input.name,input.password??'',input.rule,input.maxLevel??0,input.minLevel??0);else if(operation==='join')await g.joinRoom(input.number,input.password??'');else if(operation==='quickjoin')await g.quickJoin(input.mode??input.rule??g.lobbyMode??1,input.command??NATIVE_QUICK_JOIN_WIRE.COMMAND_NATIVE);else if(operation==='leave')await g.leaveRoom();else if(operation==='map')await g.selectMap(input.map);else if(operation==='ready')await g.toggleReady();else if(operation==='update')await g.updateRoom(input.name,input.password,input.rule);else if(operation==='team')await g.toggleTeam();else if(operation==='kick')await g.kickRoomSlot(input.slot);else if(operation==='slot-toggle')await g.toggleRoomSlot(input.slot);else throw fail('INVALID_INPUT','Unknown room operation');const result=this.state(token);if(this.moduleHost)await this.moduleHost.runAfterAction({session:s,action:'room',operation,input,serverConfig:cfg,result});return result;}finally{g.pendingRoomOperation=false;}}
  async chat(token,message,inSector=false,recipient=null,mode='all',macroKey=null){
    const s=this.require(token);
    const muteUntil=Number(s.muteUntil)||0;
    if(muteUntil===-1){
      throw fail('MUTED','You have been permanently muted by a server administrator.');
    }
    if(muteUntil>0){
      const remainMs=muteUntil-Date.now();
      if(remainMs>0){
        const remainText=remainMs>=60_000?`${Math.ceil(remainMs/60_000)} minute(s)`:`${Math.ceil(remainMs/1000)} second(s)`;
        throw fail('MUTED',`You are muted for ${remainText}.`);
      }
      s.muteUntil=0;
      this.accountAdmin?.setAccountMuted?.(s.username,{muted:false}).catch(()=>{});
    }
    const g=s.game;
    if(this.moduleHost){
      await this.moduleHost.runBeforeAction({session:s,action:'chat',operation:inSector?'sector':'lobby',input:{message,recipient,mode,macroKey},serverConfig:this.readLiveServerConfig()});
      const trimmed=typeof message==='string'?message.trim():'';
      if(trimmed.startsWith('/')){
        const spaceIdx=trimmed.indexOf(' ');
        const command=(spaceIdx===-1?trimmed.slice(1):trimmed.slice(1,spaceIdx)).toLowerCase();
        const args=spaceIdx===-1?'':trimmed.slice(spaceIdx+1).trim();
        if(command){
          const cmdRes=await this.moduleHost.runChatCommand({session:s,command,args,raw:trimmed,inSector,mode});
          if(cmdRes?.handled){
            if(cmdRes.reply&&g){
              const entry={color:2,text:String(cmdRes.reply)};
              if(g.sector){
                const history=g.sector.chat??[];
                const sequence=(history.at(-1)?.sequence??0)+1;
                g.sector.chat=[...history,{sequence,...entry}].slice(-120);
              }else if(Array.isArray(g.messages)){
                g.messages.push(entry);
                if(g.messages.length>80)g.messages.shift();
              }
              g.emit?.('frame',{commandId:0x271a,payload:Buffer.alloc(0)});
            }
            return this.state(token);
          }
        }
      }
    }
    const expected=g?.chat(message,inSector,recipient,mode,macroKey);
    if(expected&&typeof g?.waitForChatEcho==='function')await g.waitForChatEcho(expected);
    return this.state(token);
  }
  async friendOperation(token,operation,input={}){
    const s=this.require(token),g=s.game;if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    return this.runWithModuleHooks(s,'friend',operation,input,async()=>{
      if(operation==='list')await g.refreshFriends();
      else if(operation==='add')await g.addFriend(input.name);
      else if(operation==='reply')await g.replyFriendRequest(Boolean(input.accept));
      else if(operation==='delete')await g.deleteFriend(input.name);
      else throw fail('INVALID_INPUT','알 수 없는 친구 요청입니다.');
      return this.state(token);
    });
  }
  async tradeOperation(token,operation,input={}){
    const s=this.require(token),g=s.game;if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    if(this.readLiveServerConfig().tradeEnabled===false)throw fail('FEATURE_DISABLED','관리자가 거래 기능을 비활성화했습니다.');
    return this.runWithModuleHooks(s,'trade',operation,input,async()=>{
      if(operation==='invite')await g.inviteTrade(input.name);
      else if(operation==='reply')await g.replyTradeInvite(Boolean(input.accept));
      else if(operation==='stage')await this.withInventoryOperation(s,()=>g.stageTrade(input));
      else if(operation==='accept')await this.withInventoryOperation(s,()=>g.acceptTrade(input.accept!==false));
      else if(operation==='cancel')await this.withInventoryOperation(s,()=>g.cancelTrade());
      else if(operation==='chat'){const expected=g.sendTradeChat(input.message);if(expected&&typeof g.waitForChatEcho==='function')await g.waitForChatEcho(expected);}
      else throw fail('INVALID_INPUT','알 수 없는 거래 요청입니다.');
      return this.state(token);
    });
  }
  async guildOperation(token,operation,input={}){
    const s=this.require(token),g=s.game;if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    if(operation!=='refresh'&&this.readLiveServerConfig().guildsEnabled===false)throw fail('FEATURE_DISABLED','관리자가 길드 기능을 비활성화했습니다.');
    return this.runWithModuleHooks(s,'guild',operation,input,async()=>{
      if(operation==='refresh')await g.refreshGuild();
      else if(operation==='create')await this.withInventoryOperation(s,()=>g.createGuild(input.name));
      else if(operation==='apply')await g.applyGuild(input.name);
      else if(operation==='cancel-apply')await g.cancelGuildApplication();
      else if(operation==='invite')await g.inviteGuild(input.name);
      else if(operation==='invite-reply')await g.replyGuildInvite(Boolean(input.accept));
      else if(operation==='kick')await g.kickGuildMember(input.name);
      else if(operation==='requests')await g.fetchGuildRequests();
      else if(operation==='request-decide')await g.decideGuildRequest(input.name,Boolean(input.accept));
      else if(operation==='expand')await this.withInventoryOperation(s,()=>g.expandGuild());
      else if(operation==='withdraw')await g.withdrawGuild();
      else if(operation==='notice')await g.updateGuildNotice(input.notice);
      else throw fail('INVALID_INPUT','알 수 없는 길드 요청입니다.');
      return this.state(token);
    });
  }
  async memoOperation(token,operation,input={}){
    const s=this.require(token),g=s.game;
    if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    if(this.readLiveServerConfig().memosEnabled===false)throw fail('FEATURE_DISABLED','관리자가 쪽지 기능을 비활성화했습니다.');
    return this.runWithModuleHooks(s,'memo',operation,input,async()=>{
      if(operation==='list')await g.fetchMemoList();
      else if(operation==='send')await g.sendMemo(input.recipient,input.message);
      else if(operation==='read')await g.readMemo(input.id);
      else if(operation==='delete')await g.deleteMemo(input.id);
      else throw fail('INVALID_INPUT','알 수 없는 쪽지 요청입니다.');
      return this.state(token);
    });
  }
  async giftOperation(token,operation,input={}){
    const s=this.require(token),g=s.game;
    if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    if(this.readLiveServerConfig().giftsEnabled===false)throw fail('FEATURE_DISABLED','관리자가 선물 기능을 비활성화했습니다.');
    return this.runWithModuleHooks(s,'gift',operation,input,()=>this.withInventoryOperation(s,async()=>{
      if(operation==='list')await g.fetchGiftList();
      else if(operation==='send')await g.sendGift({giftType:Number(input.giftType??0),recipient:input.recipient,title:input.title,itemSlot:Number(input.itemSlot??-1),gigas:Number(input.gigas??0),botstract:Number(input.botstract??0)});
      else if(operation==='shop')await g.sendShopGift({username:s.username,recipient:input.recipient,title:input.title,itemId:Number(input.itemId??0)});
      else if(operation==='claim')await g.claimGift(Number(input.index),Number(input.giftType??0));
      else if(operation==='delete')await g.deleteGift(Number(input.index));
      else throw fail('INVALID_INPUT','알 수 없는 선물 요청입니다.');
      return this.state(token);
    }));
  }
  async rankOperation(token,input={}){
    const s=this.require(token),g=s.game;
    if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    await g.fetchRankList(Number(input.tab??0),input.query??'');
    return this.state(token);
  }
  async blockOperation(token,operation,input={}){
    const s=this.require(token),g=s.game;
    if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    if(operation==='add')await g.addBlockedUser(input.name);
    else if(operation==='delete')await g.removeBlockedUser(input.name);
    else throw fail('INVALID_INPUT','Unknown block operation');
    return this.state(token);
  }
  async debugAdjust(token,input={}){
    const s=this.require(token),g=s.game;
    if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    await g.debugAdjust(input.op,input.value);
    return this.state(token);
  }
  async debugGrantItem(token,input={}){
    const s=this.require(token),g=s.game;
    if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    return this.withInventoryOperation(s,async()=>{
      const slot=await g.debugGrantItem(input.itemId);
      return {...this.state(token),debugGrantedSlot:slot};
    });
  }
  recordSectorLoadedSlot(roomNumber,run,slot){
    if(!Number.isInteger(roomNumber)||!Number.isInteger(run)||!Number.isInteger(slot)||slot<0||slot>=8)return [];
    const merged=new Set([slot]);
    const matching=[];
    for(const session of this.sessions.values()){
      const g=session?.game;
      if(g?.room?.number===roomNumber&&g.sector?.run===run){
        matching.push(g.sector);
        for(const existing of g.sector.loadedSlots??[])merged.add(existing);
      }
    }
    const sorted=[...merged].sort((a,b)=>a-b);
    for(const sector of matching)sector.loadedSlots=sorted;
    return sorted;
  }
  async sectorOperation(token,operation,input){
    const s=this.require(token),g=s.game;
    if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    if(this.moduleHost){
      await this.moduleHost.runBeforeAction({session:s,action:'sector',operation,input,serverConfig:this.readLiveServerConfig()});
    }
    const inAuthoritativeMatch=Boolean(
      this.matchAuthority?.isPeerInAuthoritativeOrPendingMatch?.(s)
      ?? this.matchAuthority?.isPeerInAuthoritativeMatch?.(s)
    );
    const authoritativeEnforced=Boolean(
      this.matchAuthority&&(inAuthoritativeMatch||this.strictAuthoritativeMatches)
    );
    // Kill reports run beside the terminal operation; the session chains them.
    if(operation==='kill'){
      if(authoritativeEnforced)throw fail('AUTHORITATIVE_MATCH','Combat kill reports are server-authoritative during active matches');
      await g.reportSectorKill(input.run,input.id,input.monster,input.slot);
      return this.state(token);
    }
    if(operation==='net-sys-state'){
      if(authoritativeEnforced)throw fail('AUTHORITATIVE_MATCH','Net-sys state reports are server-authoritative during active matches');
      await g.reportSectorNetSysState(input.run,input.reason,input.peerLastPongAt,input.ownStat);
      return this.state(token);
    }
    if(operation==='pickup'){
      if(authoritativeEnforced)throw fail('AUTHORITATIVE_MATCH','Drop pickups are server-authoritative during active matches');
      await g.pickupSectorDrop(input.run,input.kind,input.type);
      return this.state(token);
    }
    if(operation==='revival'){
      if(inAuthoritativeMatch){
        const authRoom=this.matchAuthority?.getRoom?.(g.room?.number);
        const slotRuntime=authRoom&&authRoom.run===g.sector?.run?authRoom.players?.get?.(g.room?.ownSlot):null;
        if(!authRoom||authRoom.rule!==2||!slotRuntime?.dead){
          throw fail('AUTHORITATIVE_MATCH','Revival is only permitted while down in an active Sector match');
        }
      }else if(this.strictAuthoritativeMatches){
        throw fail('AUTHORITATIVE_MATCH','Revival is only permitted while down in an active Sector match');
      }
      await g.useRevivalPack(input.run);
      return this.state(token);
    }
    if(operation==='hp-pack'){
      if(authoritativeEnforced)return {...this.state(token),hpPackRemaining:null};
      const hpPackRemaining=await g.useHpPack(input.run);
      return {...this.state(token),hpPackRemaining};
    }
    if(g.pendingRoomOperation)throw fail('BUSY','A game operation is already running');
    g.pendingRoomOperation=true;
    try{
      if(operation==='start')await g.startSector();
      else if(operation==='loaded'){
        if(g.room&&g.sector&&Number.isInteger(g.room.ownSlot)){
          this.recordSectorLoadedSlot(g.room.number,g.sector.run,g.room.ownSlot);
        }
        await g.loadedSector();
        if(g.sector?.phase==='playing')this.matchAuthority?.ensureMatchRoomForGame?.(g)?.catch?.(()=>{});
      }
      else if(operation==='death-check'){
        if(authoritativeEnforced)throw fail('AUTHORITATIVE_MATCH','Death checks are server-authoritative during active matches');
        await g.beginSectorDeath(input.run);
      }
      else if(operation==='finish'){
        if(authoritativeEnforced)throw fail('AUTHORITATIVE_MATCH','Match finish is server-authoritative during active matches');
        const finishOptions={};
        if(input.secondaryHitScore!==undefined)finishOptions.secondaryHitScore=input.secondaryHitScore;
        if(input.killerSlot!==undefined)finishOptions.killerSlot=input.killerSlot;
        if(input.deathReason!==undefined)finishOptions.deathReason=input.deathReason;
        await g.finishSector(input.run,input.outcome,input.hitCredit,input.winnerTeam,finishOptions);
      }
      else if(operation==='result'){
        const authRoom=this.matchAuthority?.getRoom?.(g.room?.number);
        const authoritativeKills=authRoom&&authRoom.run===input.run
          ? Array.from({length:8},(_,slot)=>authRoom.players?.get?.(slot)?.kills??0)
          : (this.strictAuthoritativeMatches ? null : (input.playerKills??null));
        await g.requestSectorResult(input.run,authoritativeKills);
      }
      else if(operation==='return')await g.returnFromSector(input.run);
      else throw fail('INVALID_INPUT','Unknown sector operation');
      return this.state(token);
    }finally{g.pendingRoomOperation=false;}
  }
  async withInventoryOperation(s,action){
    const g=s.game;
    if(s.pendingChannelOperation||g.pendingInventoryOperation)throw fail('BUSY','A channel or inventory operation is already running');
    g.pendingInventoryOperation=true;
    try{return await action();}
    finally{g.pendingInventoryOperation=false;}
  }
  async inventoryOperation(token,operation,input={}){
    const s=this.require(token);const g=s.game;if(!g?.connected)throw fail('NO_GAME','먼저 채널에 접속해 주세요.');
    if(g.room)throw fail('IN_ROOM','Inventory and shop are lobby panels');
    return this.runWithModuleHooks(s,'inventory',operation,input,()=>this.withInventoryOperation(s,async()=>{
      if(operation==='open-shop')await g.openShop();
      else if(operation==='refresh-sheet')await g.refreshLobbyCharacterSheet();
      else if(operation==='buy'){
        const prevGigas=g.character?.gigas??0;
        await g.buyItem(input.itemId);
        this.telemetry?.recordShopTransaction({type:'buy',itemId:input.itemId,gigas:Math.max(0,prevGigas-(g.character?.gigas??prevGigas))});
      }
      else if(operation==='buy-coin'){
        const prevCoins=g.character?.coins??0;
        await g.buyCoinItem(input.itemId);
        this.telemetry?.recordShopTransaction({type:'buy-coin',itemId:input.itemId,coins:Math.max(0,prevCoins-(g.character?.coins??prevCoins))});
      }
      else if(operation==='sell'){
        const prevGigas=g.character?.gigas??0;
        await g.sellItem(input.index,input.itemId);
        this.telemetry?.recordShopTransaction({type:'sell',itemId:input.itemId,gigas:Math.max(0,(g.character?.gigas??prevGigas)-prevGigas)});
      }
      else if(operation==='equip'){
        const {equippedFamily}=await g.equipItem(input.index,input.expectedItemId);
        return {...this.state(token),equippedFamily};
      }
      else if(operation==='unequip')await g.unequipItem(input.family,input.slot,input.expectedItemId);
      else if(operation==='stash-put'||operation==='stash-take')await g.stashMove(operation.slice(6),input.cell,input.tab);
      else if(operation==='stash-buy')await g.buyStash(input.itemId??STASH_ITEM_ID);
      else if(operation==='combine')await g.combineItems(input.couponSlot,input.slots);
      else if(operation==='transform')await g.transformBot(input.targetType);
      else if(operation==='delete-bot'){await g.deleteBot();g.close();s.game=null;s.channelSlot=null;}
      else throw fail('INVALID_INPUT','Unknown inventory operation');
      return this.state(token);
    }));
  }
  async userInfo(token,targetName){
    const s=this.require(token);
    if(!targetName||typeof targetName!=='string'||!targetName.trim())throw fail('INVALID_INPUT','Target name is required');
    const trimmed=targetName.trim();
    const nameCheck=validateNativeName(trimmed,{strictAlphanumeric:false});
    if(!nameCheck.valid){
      return {userInfo:{
        exp:0,level:0,roomNumber:0,
        equipment:[0,0,0],accessories:[0,0,0,0,0,0,0,0],
        transformItem:0,skillPack:0,locationStatus:0,botType:1,
        success:0,errorCode:183,name:trimmed
      }};
    }
    const normalized=trimmed.toLowerCase();
    if(s.game?.character&&s.game.character.name.toLowerCase()===normalized){
      const char=s.game.character;
      return {userInfo:{
        exp:char.exp??0,
        level:char.level??1,
        roomNumber:s.game.room?.number??0,
        equipment:char.equipment??[0,0,0],
        accessories:[0,0,0,0,0,0,0,0],
        transformItem:0,
        skillPack:char.activeSkill??0,
        locationStatus:s.game.sector?2:s.game.room?1:0,
        botType:char.type??1,
        success:1,
        errorCode:0,
        name:char.name
      }};
    }
    if(s.game?.connected){
      try{
        const remote=await s.game.requestUserInfo(trimmed);
        return {userInfo:remote};
      }catch{
        // Fallback to local session resolution
      }
    }
    for(const session of this.sessions.values()){
      if(session.game?.character&&session.game.character.name.toLowerCase()===normalized){
        const char=session.game.character;
        return {userInfo:{
          exp:char.exp??0,
          level:char.level??1,
          roomNumber:session.game.connected?(session.game.room?.number??0):0,
          equipment:char.equipment??[0,0,0],
          accessories:[0,0,0,0,0,0,0,0],
          transformItem:0,
          skillPack:char.activeSkill??0,
          locationStatus:!session.game.connected?3:session.game.sector?2:session.game.room?1:0,
          botType:char.type??1,
          success:1,
          errorCode:0,
          name:char.name
        }};
      }
    }
    if(s.game?.room?.players){
      const roomPlayer=s.game.room.players.find(p=>p.name.toLowerCase()===normalized);
      if(roomPlayer){
        return {userInfo:{
          exp:0,
          level:roomPlayer.level??1,
          roomNumber:s.game.room.number,
          equipment:[0,0,0],
          accessories:[0,0,0,0,0,0,0,0],
          transformItem:0,
          skillPack:0,
          locationStatus:s.game.sector?2:1,
          botType:roomPlayer.type??1,
          success:1,
          errorCode:0,
          name:roomPlayer.name
        }};
      }
    }
    return {userInfo:{
      exp:0,
      level:0,
      roomNumber:0,
      equipment:[0,0,0],
      accessories:[0,0,0,0,0,0,0,0],
      transformItem:0,
      skillPack:0,
      locationStatus:0,
      botType:1,
      success:0,
      errorCode:482,
      name:trimmed
    }};
  }
  logout(token){if(this.sessions.has(token)){const s=this.sessions.get(token);this.moduleHost?.runOnLogout?.({session:s});s.game?.close?.();this.sessions.delete(token);}}
  close(){clearInterval(this.cleanup);for(const token of Array.from(this.sessions.keys())){this.logout(token);}this.evictedSessions.clear();this.closed=true;}
}
