import {encodeChatText,decodeChatText,isChatText} from '../src/ko-wire.js';
/** Static contracts recovered from this exact bots.exe; see research/native-ui-findings.md. */
import zlib from 'node:zlib';
import {LOBBY_ROOM_MAX_PAGE} from '../src/native-ui-layout.js';
import {validateNativeName,encodeNativeNameBuffer,decodeNativeNameBuffer} from '../src/native-name-validation.js';
import {NATIVE_AUX_OPCODE,packAuxRelayPacket,unpackAuxRelayPacket} from '../src/sector-net.js';
export * from '../src/sector-net.js';
export {createNativePeerProtection} from './native-peer-protection.mjs';
function bytes(value){if(!(value instanceof Uint8Array))throw new TypeError('Expected bytes');return Buffer.from(value);}
function account(value){if(typeof value!=='string'||!/^[A-Za-z0-9_]{1,21}$/.test(value))throw new TypeError('Invalid account');return 'H'+value;}
export function alternatingMask(value){const result=bytes(value);for(let i=0;i<result.length;i++)result[i]^=i%2?0xa8:0x8a;return result;}
export function rollingEncode(value){const input=bytes(value),output=Buffer.alloc(input.length);let key=0x5b7f;for(let i=0;i<input.length;i++){output[i]=input[i]^((key>>>8)&255);key=(Math.imul((key+output[i])|0,0xd0d0)+0x86d0)>>>0;}return output;}
export function rollingDecode(value){const input=bytes(value),output=Buffer.alloc(input.length);let key=0x5b7f;for(let i=0;i<input.length;i++){output[i]=input[i]^((key>>>8)&255);key=(Math.imul((key+input[i])|0,0xd0d0)+0x86d0)>>>0;}return output;}
export const encodeNativePayload=value=>rollingEncode(alternatingMask(value));
export const decodeNativePayload=value=>alternatingMask(rollingDecode(value));
export function gameHello(username,loginType=0){const result=Buffer.alloc(92);result.write('1122334455667788',0,'ascii');result[32]=loginType;result.write(account(username),33,'latin1');return encodeNativePayload(result);}
export function characterSheet(clientNumber,username){if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>65535)throw new TypeError('Invalid client number');const result=Buffer.alloc(25);result.writeUInt16LE(clientNumber,0);result.write(account(username),2,'latin1');return encodeNativePayload(result);}
export function roomList(clientNumber,page,mode,name){
  if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>65535||!Number.isInteger(page)||page<0||page>LOBBY_ROOM_MAX_PAGE||![0,1,2].includes(mode)||typeof name!=='string'||name.length<1)throw new TypeError('Invalid room-list fields');
  let nameBuf;try{nameBuf=encodeNativeNameBuffer(name,15);}catch{throw new TypeError('Invalid room-list fields');}
  const result=Buffer.alloc(21);result.writeUInt16LE(clientNumber,0);result.writeUInt16LE(page,2);result.writeUInt16LE(mode,4);result.set(nameBuf,6);return result;
}
export function clampRoomPage(page) {
  if (typeof page !== 'number' || Number.isNaN(page)) return 0;
  return Math.max(0, Math.min(LOBBY_ROOM_MAX_PAGE, Math.trunc(page)));
}
// 50a4f0 (presence / roster) and 50b890 (channel exit).
export function lobbyIdentity(clientNumber,name){
  const payload=Buffer.alloc(17);
  payload.writeUInt16LE(clientNumber);
  payload.set(encodeNativeNameBuffer(name,15),2);
  return payload;
}

// 512120 sends the same identity with a zero-extended client number.
export function lobbyEntry(clientNumber, name) {
  const identity = lobbyIdentity(clientNumber, name);
  const payload = Buffer.alloc(19);
  identity.copy(payload, 0, 0, 2);
  identity.copy(payload, 4, 2);
  return payload;
}

// 40b5c4 builds a length including NUL, a 15-byte destination and the text.
export function encodeChatWhisper(sender,recipient,message){
  const senderBytes=encodeNativeNameBuffer(sender,15);
  const terminator=senderBytes.indexOf(0);
  const line=Buffer.concat([Buffer.from('['),senderBytes.subarray(0,terminator<0?15:terminator),
    Buffer.from(encodeChatText(']Whisper : '+message+'\0'))]);
  const header=Buffer.alloc(17);
  header.writeUInt16LE(line.length);
  header.set(encodeNativeNameBuffer(recipient,15),2);
  return Buffer.concat([header,line]);
}

export function decodeChatWhisper(payload){
  if(payload.length<4)return null;
  if(payload[0]===0&&payload[1]===0x6b)return {color:4,text:'This player is not logged in.',whisperError:true};
  if(payload.readUInt16LE(0)!==1||payload.readUInt16LE(2)!==payload.length-4||payload.at(-1)!==0)return null;
  const line=payload.subarray(4,-1),end=line.indexOf(0x5d);
  if(line[0]!==0x5b||end<2||end>16)return null;
  const sender=decodeNativeNameBuffer(line.subarray(1,end));
  return {color:3,text:'['+sender+decodeChatText(line.subarray(end)),sender,whisper:true};
}

export function decodeLobbyRoster(data){
  if(data.length<4||data.readUInt16LE(0)!==1)return null;
  const count=data.readUInt16LE(2);
  if(data.length!==4+17*count)return null;
  const roster=new Map();
  for(let offset=4;offset<data.length;offset+=17){
    if(data[offset+16]!==1)continue;
    const name=decodeNativeNameBuffer(data.subarray(offset,offset+15));
    if(name)roster.set(name,{name,type:data[offset+15]});
  }
  return [...roster.values()];
}
const validRoomPassword=value=>typeof value==='string'&&(value===''||isChatText(value,10));
function roomText(name,password){if(!isChatText(name,26)||encodeChatText(name).length<4||!validRoomPassword(password))throw new TypeError('방 제목은 4~26바이트, 비밀번호는 최대 10바이트입니다. 한글과 영문을 사용할 수 있습니다.');}
export function createRoom(name,password,rule,capacity=8,{minLevel=0,maxLevel=0}={}){
  roomText(name,password);
  if(![0,1,2,3].includes(rule))throw new TypeError('Invalid game rule');
  if(!Number.isInteger(capacity)||capacity<1||capacity>8)throw new TypeError('Invalid room capacity');
  const minLv=Number(minLevel??0);
  const maxLv=Number(maxLevel??0);
  if(!Number.isInteger(minLv)||minLv<0||minLv>125||!Number.isInteger(maxLv)||maxLv<0||maxLv>125||(maxLv>0&&minLv>maxLv)){
    throw new TypeError('Invalid room level limits');
  }
  const hasLimits=minLv>0||maxLv>0;
  const p=Buffer.alloc(hasLimits?42:40);
  p.set(encodeChatText(name),0);
  p.set(encodeChatText(password),27);
  p[38]=capacity;
  p[39]=rule;
  if(hasLimits){
    p[40]=minLv;
    p[41]=maxLv;
  }
  return p;
}
export function decodeCreateRoom(buf) {
  if (!Buffer.isBuffer(buf) && !(buf instanceof Uint8Array)) throw new TypeError('Expected buffer');
  const view = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.length < 40) throw new TypeError('Invalid create room buffer length');
  const name = decodeChatText(view.subarray(0,27));
  const password = decodeChatText(view.subarray(27,38));
  const capacity = view[38];
  const rule = view[39];
  const minLevel = view.length >= 42 ? view[40] : 0;
  const maxLevel = view.length >= 42 ? view[41] : 0;
  return { name, password, capacity, rule, minLevel, maxLevel };
}
export function joinRoom(number,name,password){roomText(name,password);if(!Number.isInteger(number)||number<1||number>1800)throw new TypeError('Invalid room number');const p=Buffer.alloc(42);p.writeUInt16LE(number,0);p.set(encodeChatText(name),2);p.set(encodeChatText(password),29);return p;}
export function updateRoomSettings(number,name,password='',flag=0){
  roomText(name,password);
  if(!Number.isInteger(number)||number<1||number>1800)throw new TypeError('Invalid room number');
  const p=Buffer.alloc(42);
  p.writeUInt16LE(number,0);
  p.set(encodeChatText(name),2);
  p.set(encodeChatText(password),29);
  p[41]=flag&0xff;
  return p;
}
export function decodeRoomJoinOrUpdate(buf){
  if (!Buffer.isBuffer(buf) && !(buf instanceof Uint8Array)) throw new TypeError('Expected buffer');
  const view = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.length < 42) throw new TypeError('Invalid room join/update buffer length');
  const number = view.readUInt16LE(0);
  const name = decodeChatText(view.subarray(2,29));
  const password = decodeChatText(view.subarray(29,41));
  const flag = view[41];
  return { number, name, password, flag };
}
export function roomPasswordUpdate(clientNumber,username,password=''){
  if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>65535)throw new TypeError('Invalid client number');
  if(typeof username!=='string'||username.length<1||username.length>22||/[^\x20-\x7e\xa0-\xff]/.test(username))throw new TypeError('Invalid username');
  if(!validRoomPassword(password))throw new TypeError('방 비밀번호는 최대 10바이트입니다.');
  const p=Buffer.alloc(36);
  p.writeUInt16LE(clientNumber,0);
  p.write(username,2,'latin1');
  p.set(encodeChatText(password),25);
  return p;
}
export function decodeRoomPasswordUpdate(buf){
  if(!Buffer.isBuffer(buf)&&!(buf instanceof Uint8Array))throw new TypeError('Expected buffer');
  const view=Buffer.isBuffer(buf)?buf:Buffer.from(buf.buffer,buf.byteOffset,buf.byteLength);
  if(view.length<36)throw new TypeError('Invalid room password update buffer length');
  return {
    clientNumber:view.readUInt16LE(0),
    username:view.subarray(2,25).toString('latin1').split('\0')[0],
    password:decodeChatText(view.subarray(25,36)),
  };
}
export function leaveRoom(clientNumber,name){
  if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>65535||typeof name!=='string'||name.length<1)throw new TypeError('Invalid room exit fields');
  let nameBuf;try{nameBuf=encodeNativeNameBuffer(name,15);}catch{throw new TypeError('Invalid room exit fields');}
  const p=Buffer.alloc(17);p.writeUInt16LE(clientNumber,0);p.set(nameBuf,2);return p;
}
export function roomMap(clientNumber,map){if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>65535||!Number.isInteger(map)||map<0||map>65535)throw new TypeError('Invalid room map');const p=Buffer.alloc(4);p.writeUInt16LE(clientNumber,0);p.writeUInt16LE(map,2);return p;}
export function roomReady(clientNumber,slot,name){const identity=leaveRoom(clientNumber,name);if(!Number.isInteger(slot)||slot<0||slot>7)throw new TypeError('Invalid player slot');const p=Buffer.alloc(23);identity.copy(p,0,0,2);p.writeUInt32LE(slot,2);p.writeUInt16LE(1,6);identity.copy(p,8,2);return p;}
export function roomSlotToggle(clientNumber,slot,name){const identity=leaveRoom(clientNumber,name);if(!Number.isInteger(slot)||slot<0||slot>7)throw new TypeError('Invalid player slot');const p=Buffer.alloc(23);identity.copy(p,0,0,2);p.writeUInt32LE(slot,2);p.writeUInt16LE(0,6);identity.copy(p,8,2);return p;}
export function roomKick(clientNumber,name,targetSlot){const identity=leaveRoom(clientNumber,name);if(!Number.isInteger(targetSlot)||targetSlot<0||targetSlot>7)throw new TypeError('Invalid player slot');const p=Buffer.alloc(21);identity.copy(p,0,0,17);p.writeUInt32LE(targetSlot,17);return p;}
// REA 181: room number, resolved map row, timeGetTime low 16 bits.
export function encodeMatchStart(number, map, seed) {
  const payload = Buffer.alloc(6);
  payload.writeUInt16LE(number, 0);
  payload.writeUInt16LE(map, 2);
  payload.writeUInt16LE(seed, 4);
  return payload;
}

function isStartSeed(seed) {
  return Number.isInteger(seed) && seed >= 0 && seed <= 0xffff;
}

export function sectorStart(number, map, seed) {
  if (!Number.isInteger(number) || number < 601 || number > 1200 ||
      !Number.isInteger(map) || map < 0 || map > 30 || !isStartSeed(seed)) {
    throw new TypeError('Invalid sector start');
  }
  return encodeMatchStart(number, map, seed);
}

/** Individual and Team Battle share the map selection branch at 0x4e46a0. */
export function battleStart(number, selection, seed, records, rng) {
  if (!Number.isInteger(number) || number < 1 || number > 600 ||
      !Array.isArray(records) || records.length === 0 || records.length > 0xffff ||
      !Number.isInteger(selection) || selection < 0 || selection > records.length ||
      !isStartSeed(seed)) {
    throw new TypeError('Invalid Battle start');
  }
  if (selection !== 0) return encodeMatchStart(number, selection - 1, seed);

  const isRandomEligible = record => {
    const flag = Number(record?.fields?.[5]);
    return Number.isInteger(flag) && flag !== 0;
  };
  if (!records.some(isRandomEligible) || typeof rng?.nextMod !== 'function') {
    throw new TypeError('Random Battle start needs an eligible map and a native RNG');
  }
  let map;
  do {
    map = rng.nextMod(records.length);
  } while (!isRandomEligible(records[map]));
  return encodeMatchStart(number, map, seed);
}
export const sectorLoaded=leaveRoom; // REA 258: same native 17-byte identity record, command 2b3e.
export const SECTOR_REVIVAL_EVENT=0x273a;
// 0x590720 / 0x576e30 RequestGameHitInfo (0x2b3d, 6 bytes):
// [clientNumber u16][primaryHitScore u16][secondaryHitScore u16] — exact producer of 2f1f +0xa6.
export const GAME_HIT_INFO_COMMAND=0x2b3d;
export function gameHitInfo(clientNumber,primaryHitScore=0,secondaryHitScore=0){
  if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>0xffff)throw new TypeError('Invalid client number');
  const primary=Math.max(0,Math.min(0xffff,Math.trunc(Number(primaryHitScore)||0)));
  const secondary=Math.max(0,Math.min(0xffff,Math.trunc(Number(secondaryHitScore)||0)));
  const p=Buffer.alloc(6);
  p.writeUInt16LE(clientNumber,0);p.writeUInt16LE(primary,2);p.writeUInt16LE(secondary,4);
  return p;
}
// 0x590560 RequestMatchGameUserDie (0x2b3b, 8 bytes):
// [clientNumber u16][hitScore u16][killerSlot u16 (0xffff in Sector)][reason u16 (0=combat, 1=void/Sector timeout)].
// Defaults preserve backwards compatibility with existing 2-arg Sector callers (0xffff, 1).
export function sectorDie(clientNumber,hitCredit=0,killerSlot=0xffff,reason=1){
  if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>0xffff)throw new TypeError('Invalid client number');
  const p=Buffer.alloc(8);
  p.writeUInt16LE(clientNumber,0);
  p.writeUInt16LE(Math.max(0,Math.min(0xffff,Math.trunc(Number(hitCredit)||0))),2);
  p.writeUInt16LE(killerSlot&0xffff,4);
  p.writeUInt16LE(reason&0xffff,6);
  return p;
}
export function baseWin(clientNumber,winnerTeam,token){
  if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>65535||![1,2].includes(winnerTeam)||!Number.isInteger(token))throw new TypeError('Invalid Base win fields');
  const p=Buffer.alloc(8);
  p.writeUInt16LE(clientNumber,0);
  p.writeUInt16LE(winnerTeam,2);
  p.writeUInt32LE(token>>>0,4);
  return p;
}
// 0x592ad0 CBattlePlay::RequestGameNetSysState(): [client u16][reason u16][peerLastPongLow16 u16][ownStat u16].
export const SECTOR_NET_SYS_STATE_COMMAND=0x2b4a;
export const SECTOR_NET_SYS_STATE_REPLY=0x2f2e;
export function sectorNetSysState(clientNumber,reason=3,peerLastPongAt=0,ownStat=0){
  const p=Buffer.alloc(8);
  p.writeUInt16LE(clientNumber&0xffff,0);p.writeUInt16LE(reason&0xffff,2);
  p.writeUInt16LE(peerLastPongAt&0xffff,4);p.writeUInt16LE(ownStat&0xffff,6);
  return p;
}
// 0x42a200 / 0x592bf0 ReplyGameNetSysState(): [evictedSlot u16].
export function decodeSectorNetSysStateReply(payload){
  if(!Buffer.isBuffer(payload)||payload.length<2)throw new TypeError('Short Sector net-sys-state reply');
  const slot=payload.readUInt16LE(0);
  if(slot<0||slot>7)throw new TypeError('Invalid Sector net-sys-state slot');
  return {slot};
}
// 4e49d0 and 5e68c0 use inverse XOR transforms on the start token.
export function sectorClear(clientNumber,name,startToken){
  const p=Buffer.alloc(21);
  leaveRoom(clientNumber,name).copy(p);p.writeUInt32LE(startToken,17);
  return p;
}
export function sectorResult(clientNumber,name,slot,alive,playerKills=null){
  if(!Number.isInteger(slot)||slot<0||slot>7)throw new TypeError('Invalid Sector result slot');
  const p=Buffer.alloc(41);
  leaveRoom(clientNumber,name).copy(p);p[17+slot]=Number(alive);
  if(Array.isArray(playerKills)){
    for(let i=0;i<8;i++)p.writeUInt16LE((playerKills[i]|0)&0xffff,25+i*2);
  }
  return p;
}
// Monster-die report read by the supplied channel's 3A2B handler:
// [spawn number u16, monster type u16, killer slot u16].
export function sectorMonsterDie(number,type,slot){
  for(const [value,max] of [[number,127],[type,0xffff],[slot,7]])if(!Number.isInteger(value)||value<0||value>max)throw new TypeError('Invalid Sector monster-die report');
  const p=Buffer.alloc(6);p.writeUInt16LE(number,0);p.writeUInt16LE(type,2);p.writeUInt16LE(slot,4);return p;
}
// 2f25 CDungeonPlay::ReplyGameMonsterDie (5e73a0): ok u8, staged form u8, slot i16,
// seed u16, entry count i16, then count (kind u8, type i8) drop entries. Each
// nonzero kind spawns an item at the NPC +0x29c position with frame
// (seed + i*3) signed-mod 16; types 0x12-0x17, 0x23 and 0x24 also raise the
// global flag at +0xffc10.
export function decodeSectorMonsterDie(payload){
  if(!Buffer.isBuffer(payload)||payload.length<8)throw new TypeError('Short Sector monster-die reply');
  const count=payload.readInt16LE(6);
  if(count<0||payload.length<8+count*2)throw new TypeError('Truncated Sector monster-die drop list');
  const seed=payload.readUInt16LE(4),drops=[];
  for(let i=0;i<count;i++){
    const kind=payload[8+i*2],type=payload.readInt8(9+i*2);if(!kind)continue;
    const frame=((seed+i*3)|0)%16;
    drops.push({kind,type,frame,raisesFlag:[0x12,0x13,0x14,0x15,0x16,0x17,0x23,0x24].includes(type)});
  }
  return {ok:payload[0]===1,slot:payload.readInt16LE(2),seed,drops,...(payload[1]?{form:payload[1]}:{})};
}
// Ground-box pickup read by the supplied channel's 3C2B handler
// (ChannelServerConnection -> Room.useItem): [client u16, kind u8, type u8].
// The kind/type pair is the handle announced by the 2f25 drop entry.
export function sectorPickup(clientNumber,kind,type){
  for(const [value,max] of [[clientNumber,0xffff],[kind,255],[type,255]])if(!Number.isInteger(value)||value<0||value>max)throw new TypeError('Invalid Sector pickup');
  if(!kind)throw new TypeError('Invalid Sector pickup');
  const p=Buffer.alloc(4);p.writeUInt16LE(clientNumber,0);p[2]=kind;p[3]=type;return p;
}
// 2f23 pickup acknowledgement (Room.useItem): [slot u16, kind u8, type u8].
export function decodeSectorPickup(payload){
  if(!Buffer.isBuffer(payload)||payload.length<4)throw new TypeError('Short Sector pickup reply');
  return {slot:payload.readUInt16LE(0),kind:payload[2],type:payload[3]};
}
export function sectorResultPoll(clientNumber){
  const p=Buffer.alloc(2);p.writeUInt16LE(clientNumber);return p;
}
export function sectorDeathCheck(clientNumber){
  const p=Buffer.alloc(4);p.writeUInt16LE(clientNumber);return p;
}
export function createCharacter(clientNumber,username,name,type){
  if(!Number.isInteger(clientNumber)||clientNumber<0||clientNumber>65535||![1,2,3].includes(type))throw new TypeError('Invalid character values');
  const check=validateNativeName(name,{strictAlphanumeric:false});
  if(!check.valid)throw new TypeError('Invalid character name');
  const result=Buffer.alloc(44);
  result.writeUInt16LE(clientNumber,0);
  result.writeUInt32LE(type,2);
  result.write(account(username),6,'latin1');
  const nameBuf=encodeNativeNameBuffer(name,15);
  result.set(nameBuf,29);
  return result;
}

// 0x50ce20: CLobby::RequestUserInfo sends 15-byte command 0x2b41 (CP949 name) or 17-byte framed (u16 clientNumber + 15-byte name).
export function userInfoRequest(clientNumber, name) {
  if (typeof clientNumber === 'string' && name === undefined) {
    name = clientNumber;
    clientNumber = undefined;
  }
  if (clientNumber !== undefined && clientNumber !== null) {
    return leaveRoom(clientNumber, name);
  }
  if (typeof name !== 'string' || name.length < 1) throw new TypeError('Invalid user info target name');
  return Buffer.from(encodeNativeNameBuffer(name, 15));
}

export function encodeUserInfo(info = {}) {
  const buf = Buffer.alloc(79);
  buf.writeUInt32LE((info.exp ?? 0) >>> 0, 0);
  buf.writeUInt16LE((info.level ?? 1) & 0xffff, 4);
  buf.writeUInt16LE((info.roomNumber ?? 0) & 0xffff, 6);
  const equipment = Array.isArray(info.equipment) ? info.equipment : [];
  for (let i = 0; i < 3; i++) buf.writeUInt32LE((equipment[i] ?? 0) >>> 0, 8 + i * 4);
  const accessories = Array.isArray(info.accessories) ? info.accessories : [];
  for (let i = 0; i < 8; i++) buf.writeUInt32LE((accessories[i] ?? 0) >>> 0, 20 + i * 4);
  buf.writeUInt32LE((info.transformItem ?? 0) >>> 0, 52);
  buf.writeUInt32LE((info.skillPack ?? 0) >>> 0, 56);
  buf[60] = (info.locationStatus ?? 0) & 0xff;
  buf[61] = (info.botType ?? 1) & 0xff;
  buf[62] = (info.success ?? 1) & 0xff;
  buf[63] = (info.errorCode ?? 0) & 0xff;
  buf.set(encodeNativeNameBuffer(info.name ?? '', 15), 64);
  return buf;
}

export function decodeUserInfo(buf) {
  if (buf.length < 64) throw new TypeError('Invalid user info buffer length');
  const success = buf[62];
  const errorCode = buf[63];
  if (success !== 1 && buf.length < 79) {
    return {
      exp: 0,
      level: 0,
      roomNumber: 0,
      equipment: [0, 0, 0],
      accessories: [0, 0, 0, 0, 0, 0, 0, 0],
      transformItem: 0,
      skillPack: 0,
      locationStatus: 0,
      botType: 1,
      success,
      errorCode,
      name: buf.length >= 79 ? decodeNativeNameBuffer(buf.subarray(64, 79)) : ''
    };
  }
  if (buf.length < 79) throw new TypeError('Invalid user info buffer length');
  const exp = buf.readUInt32LE(0);
  const level = buf.readUInt16LE(4);
  const roomNumber = buf.readUInt16LE(6);
  const equipment = [buf.readUInt32LE(8), buf.readUInt32LE(12), buf.readUInt32LE(16)];
  const accessories = [];
  for (let i = 0; i < 8; i++) accessories.push(buf.readUInt32LE(20 + i * 4));
  const transformItem = buf.readUInt32LE(52);
  const skillPack = buf.readUInt32LE(56);
  const offline = success === 1 && buf[60] === 0 && errorCode === 0xff;
  const locationStatus = offline ? 3 : buf[60];
  const botType = buf[61];
  const name = decodeNativeNameBuffer(buf.subarray(64, 79));
  return { exp, level, roomNumber, equipment, accessories, transformItem, skillPack, locationStatus, botType, success, errorCode: offline ? 0 : errorCode, name };
}

export const NATIVE_QUICK_JOIN_WIRE = Object.freeze({
  COMMAND_NATIVE: 0x2b0e,
  COMMAND_ALIAS: 0x2b43,
  BYTE_SIZE: 13,
  ERROR_NO_ROOMS: 150,
  ERROR_STRING: 'There are no available rooms to enter.'
});

export function resolveQuickJoinRule(tabMode, randomFn = Math.random) {
  if (tabMode === 0) {
    return randomFn() < 0.5 ? 0 : 1;
  }
  if (tabMode === 1) return 2;
  if (tabMode === 2) return 3;
  if ([0, 1, 2, 3].includes(tabMode)) return tabMode;
  throw new TypeError('Invalid quick join lobby tab mode');
}

export function quickJoin(clientNumber, rule) {
  if (rule === undefined && Number.isInteger(clientNumber) && [0, 1, 2, 3].includes(clientNumber)) {
    rule = clientNumber;
    clientNumber = 0;
  }
  rule = rule ?? 0;
  if (!Number.isInteger(clientNumber) || clientNumber < 0 || clientNumber > 65535) {
    throw new TypeError('Invalid client number');
  }
  if (!Number.isInteger(rule) || ![0, 1, 2, 3].includes(rule)) {
    throw new TypeError('Invalid quick join rule');
  }
  const p = Buffer.alloc(13);
  p.writeUInt16LE(clientNumber, 0);
  p.writeUInt32LE(rule, 8);
  return p;
}

export function decodeQuickJoin(buf) {
  if (!Buffer.isBuffer(buf) && !(buf instanceof Uint8Array)) {
    throw new TypeError('Expected buffer');
  }
  const view = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.length >= 13) {
    const clientNumber = view.readUInt16LE(0);
    const rule = view.readUInt32LE(8);
    const flag = view[12];
    return { clientNumber, rule, flag };
  }
  if (view.length >= 4) {
    const clientNumber = view.readUInt16LE(0);
    const rule = view.readUInt16LE(2);
    return { clientNumber, rule, flag: 0 };
  }
  throw new TypeError('Invalid quick join buffer length');
}

export function matchmakeRoom(rooms, mode) {
  if (!Array.isArray(rooms)) return null;
  const targetRule = typeof mode === 'number' ? mode : Number(mode);
  if (!Number.isInteger(targetRule)) return null;
  const candidates = rooms.filter(r => {
    if (!r || typeof r.number !== 'number') return false;
    if (r.rule !== targetRule) return false;
    if (r.status !== undefined && r.status !== 1) return false;
    if (r.locked || (typeof r.password === 'string' && r.password.length > 0)) return false;
    const count = Array.isArray(r.players)
      ? r.players.filter(Boolean).length
      : (typeof r.playerCount === 'number' ? r.playerCount : 0);
    const cap = typeof r.capacity === 'number' && r.capacity > 0 ? r.capacity : 8;
    if (count >= cap) return false;
    return true;
  });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.number - b.number);
  return candidates[0];
}

// 0x4cd3b0 / 0x4ccd00: [count u16][bodyLen u16][batch body].
// The zlib stream contains [innerLen u16][innerBytes] records.
export function packNativeUdpBatch(packets = [], {protection,counter,padding} = {}) {
  const innerParts = [];
  for (const pkt of packets) {
    const raw = Buffer.isBuffer(pkt) ? pkt : Buffer.from(pkt.buffer, pkt.byteOffset, pkt.byteLength);
    const len = Buffer.allocUnsafe(2);
    len.writeUInt16LE(raw.length, 0);
    innerParts.push(len, raw);
  }
  const compressed = zlib.deflateSync(Buffer.concat(innerParts));
  const body = protection ? protection.protect(compressed,{counter,padding}) : compressed;
  const header = Buffer.allocUnsafe(4);
  header.writeUInt16LE(packets.length, 0);
  header.writeUInt16LE(body.length, 2);
  return Buffer.concat([header, body]);
}

export function unpackNativeUdpBatch(buffer, {protection,maxOutputLength} = {}) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  if (buf.length < 4) throw new TypeError('Short native UDP batch packet');
  const count = buf.readUInt16LE(0);
  const bodyLength = buf.readUInt16LE(2);
  if (4 + bodyLength > buf.length) throw new TypeError('Truncated native UDP batch packet');
  const body = buf.subarray(4, 4 + bodyLength);
  const compressed = protection ? protection.unprotect(body).compressed : body;
  const stream = zlib.inflateSync(compressed,{maxOutputLength});
  const packets = [];
  let pos = 0;
  for (let i = 0; i < count; i++) {
    if (pos + 2 > stream.length) throw new TypeError('Truncated inner packet header');
    const len = stream.readUInt16LE(pos);
    pos += 2;
    if (pos + len > stream.length) throw new TypeError('Truncated inner packet body');
    packets.push(Buffer.from(stream.subarray(pos, pos + len)));
    pos += len;
  }
  return packets;
}

export function encodeAuxRoomInfoRequest({ auxId = 0, roomKey = 0, slot = 0 } = {}) {
  const out = Buffer.alloc(12);
  out.writeUInt16LE(NATIVE_AUX_OPCODE.ROOM_INFO_REQ, 0);
  out.writeUInt16LE(12, 2);
  out.writeUInt16LE(auxId & 0xffff, 4);
  out.writeUInt8(slot & 0xff, 6);
  out.writeUInt32LE(roomKey >>> 0, 8);
  return out;
}

export function decodeAuxRoomInfoRequest(buf) {
  const view = Buffer.isBuffer(buf) ? buf : Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength);
  if (view.length < 12 || view.readUInt16LE(0) !== NATIVE_AUX_OPCODE.ROOM_INFO_REQ) return null;
  return {
    opcode: NATIVE_AUX_OPCODE.ROOM_INFO_REQ,
    length: view.readUInt16LE(2),
    auxId: view.readUInt16LE(4),
    slot: view.readUInt8(6),
    roomKey: view.readUInt32LE(8),
  };
}

export function encodeAuxRelayBatch(packets, options = {}) {
  return Buffer.from(packAuxRelayPacket(packNativeUdpBatch(packets, options), options));
}

export function decodeAuxRelayBatch(buf, options = {}) {
  const header = unpackAuxRelayPacket(buf);
  if (!header) return null;
  return { ...header, packets: unpackNativeUdpBatch(header.payload, options) };
}

export const NATIVE_CHAT_TYPE = Object.freeze({
  ALL: 0,
  GM: 1,
  ROOM_NOTICE: 2,
  SYSTEM: 4,
  GUILD: 5,
  GUILD_NOTICE: 8,
});

export function encodeChatPacket(text, chatType = NATIVE_CHAT_TYPE.ALL) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(chatType & 0xffff, 4);
  return Buffer.concat([header, Buffer.from(encodeChatText(text+'\0'))]);
}

// --- Friends (0x2b24..0x2b27 -> 0x2f0c..0x2f0f) ---
export const FRIEND_MAX_ENTRIES = 10;
export const FRIEND_RECORD_SIZE = 23; // 15B name + u32 level + u32 online
export const FRIEND_LIST_BYTES = FRIEND_MAX_ENTRIES * FRIEND_RECORD_SIZE; // 230

export function friendRequestSimple(clientNumber, myName, targetName) {
  const out = Buffer.alloc(32);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 2);
  out.set(encodeNativeNameBuffer(targetName ?? '', 15), 17);
  return out;
}

export function friendReplyRequest(clientNumber, accept, myName, requesterName) {
  const out = Buffer.alloc(36);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.writeUInt32LE(accept ? 1 : 0, 2);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 6);
  out.set(encodeNativeNameBuffer(requesterName ?? '', 15), 21);
  return out;
}

export function encodeFriendListReply(ok = true, errorCode = 0, friends = []) {
  if (!ok) return Buffer.from([0, errorCode & 0xff]);
  const out = Buffer.alloc(2 + FRIEND_LIST_BYTES);
  out[0] = 1;
  out[1] = 0;
  for (let i = 0; i < Math.min(FRIEND_MAX_ENTRIES, friends.length); i++) {
    const entry = friends[i];
    if (!entry?.name) continue;
    const off = 2 + i * FRIEND_RECORD_SIZE;
    out.set(encodeNativeNameBuffer(entry.name, 15), off);
    out.writeUInt32LE((entry.level ?? 1) >>> 0, off + 15);
    out.writeUInt32LE(entry.online ? 1 : 0, off + 19);
  }
  return out;
}

export function decodeFriendList(buf) {
  if (!buf || buf.length < 2) return { ok: false, errorCode: 0, friends: [] };
  const ok = buf[0] === 1;
  const errorCode = buf[1];
  if (!ok) return { ok: false, errorCode, friends: [] };
  const friends = [];
  for (let i = 0; i < FRIEND_MAX_ENTRIES; i++) {
    const off = 2 + i * FRIEND_RECORD_SIZE;
    if (off + FRIEND_RECORD_SIZE > buf.length) break;
    const name = decodeNativeNameBuffer(buf.subarray(off, off + 15));
    if (!name) continue;
    friends.push({
      name,
      level: buf.readUInt32LE(off + 15),
      online: buf.readUInt32LE(off + 19) !== 0,
    });
  }
  return { ok: true, errorCode: 0, friends };
}

export function decodeFriendInvite(buf) {
  if (!buf || buf.length < 17 || buf[0] !== 1) return null;
  const requester = decodeNativeNameBuffer(buf.subarray(2, 17));
  return requester ? { ok: true, errorCode: buf[1], requester } : null;
}

// --- H3 Trade (0x2b53, 0x2f39, 0x2731..0x2737) ---
export function tradeInviteRequest(clientNumber, myName, targetName) {
  return friendRequestSimple(clientNumber, myName, targetName); // 32B [u16][15B][15B]
}

export function tradeInviteResponse({ ok = true, reason = 0, clientNumber = 0, myName = '', partnerName = '' } = {}) {
  const out = Buffer.alloc(34);
  out[0] = ok ? 1 : 0;
  out[1] = reason & 0xff;
  out.writeUInt16LE(clientNumber & 0xffff, 2);
  out.set(encodeNativeNameBuffer(myName, 15), 4);
  out.set(encodeNativeNameBuffer(partnerName, 15), 19);
  return out;
}

export function decodeTradeInviteResponse(buf) {
  if (!buf || buf.length < 2) return null;
  return {
    ok: buf[0] === 1,
    reason: buf[1],
    clientNumber: buf.length >= 4 ? buf.readUInt16LE(2) : 0,
    senderName: buf.length >= 19 ? decodeNativeNameBuffer(buf.subarray(4, 19)) : '',
    targetName: buf.length >= 34 ? decodeNativeNameBuffer(buf.subarray(19, 34)) : '',
  };
}

export function tradeCompleteRequest({ clientNumber = 0, myName = '', complete = true, slots = [-1, -1, -1], gigas = 0, botstract = 0 } = {}) {
  const out = Buffer.alloc(38);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName, 15), 2);
  out[17] = complete ? 1 : 0;
  for (let i = 0; i < 3; i++) {
    const val = Number.isInteger(slots[i]) ? slots[i] : -1;
    out.writeInt32LE(val, 18 + i * 4);
  }
  out.writeInt32LE(Math.max(0, Math.trunc(gigas || 0)), 30);
  out.writeInt32LE(Math.max(0, Math.trunc(botstract || 0)), 34);
  return out;
}

export function tradeAcceptRequest({ clientNumber = 0, myName = '', accept = true } = {}) {
  const out = Buffer.alloc(18);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName, 15), 2);
  out[17] = accept ? 1 : 0;
  return out;
}

export function tradeCancelRequest({ clientNumber = 0, myName = '' } = {}) {
  const out = Buffer.alloc(17);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName, 15), 2);
  return out;
}

export function tradeChatPacket(message) {
  return Buffer.from(encodeChatText(String(message??'')+'\0'));
}

function writeTradeSideOffer(buf, offset, offer = {}) {
  const items = Array.isArray(offer.items) ? offer.items : [];
  for (let i = 0; i < 3; i++) {
    const entry = items[i] ?? null;
    const itemId = typeof entry === 'number' ? entry : (entry?.id ?? 0);
    const days = typeof entry === 'object' && entry ? (entry.days ?? 0) : 0;
    const flag = typeof entry === 'object' && entry ? (entry.flag ?? 0) : 0;
    const pos = offset + i * 9;
    buf.writeUInt32LE(itemId >>> 0, pos);
    buf.writeUInt32LE(days >>> 0, pos + 4);
    buf[pos + 8] = flag & 0xff;
  }
  buf.writeInt32LE(Math.max(0, Math.trunc(offer.gigas || 0)), offset + 27);
  buf.writeInt32LE(Math.max(0, Math.trunc(offer.botstract || 0)), offset + 31);
}

function readTradeSideOffer(buf, offset) {
  const items = [];
  for (let i = 0; i < 3; i++) {
    const pos = offset + i * 9;
    const id = buf.readUInt32LE(pos);
    const days = buf.readUInt32LE(pos + 4);
    const flag = buf[pos + 8];
    items.push({ id, days, flag });
  }
  return {
    items,
    gigas: buf.readInt32LE(offset + 27),
    botstract: buf.readInt32LE(offset + 31),
  };
}

export function encodeTradeState({ myOffer = {}, oppOffer = {} } = {}) {
  const out = Buffer.alloc(70);
  writeTradeSideOffer(out, 0, myOffer);
  writeTradeSideOffer(out, 35, oppOffer);
  return out;
}

export function decodeTradeState(buf) {
  if (!buf || buf.length < 70) return null;
  return {
    myOffer: readTradeSideOffer(buf, 0),
    oppOffer: readTradeSideOffer(buf, 35),
  };
}

export function encodeTradeFlags({ myComplete = false, myAccept = false, oppComplete = false, oppAccept = false } = {}) {
  return Buffer.from([myComplete ? 1 : 0, myAccept ? 1 : 0, oppComplete ? 1 : 0, oppAccept ? 1 : 0]);
}

export function decodeTradeFlags(buf) {
  if (!buf || buf.length < 4) return null;
  return {
    myComplete: buf[0] !== 0,
    myAccept: buf[1] !== 0,
    oppComplete: buf[2] !== 0,
    oppAccept: buf[3] !== 0,
  };
}

export function decodeTradeResult(buf) {
  if (!buf || buf.length < 2) return null;
  if (buf[0] !== 1) return { ok: false, errorCode: buf[1] };
  if (buf.length < 100) return null;
  const items = [];
  const meta = [];
  for (let i = 0; i < 10; i++) {
    const off = 2 + i * 9;
    const id = buf.readUInt32LE(off);
    const days = buf.readUInt32LE(off + 4);
    const flag = buf[off + 8];
    items.push(id);
    meta.push({ id, days, flag });
  }
  return {
    ok: true,
    errorCode: 0,
    items,
    meta,
    gigas: buf.readInt32LE(92),
    botstract: buf.readInt32LE(96),
  };
}

// --- H4 Guild / Clan (0x2b55..0x2b64, 0x2b73, 0x2b4d, 0x2f3a..0x2f58) ---
export const GUILD_CREATE_MIN_LEVEL = 30;
export const GUILD_CREATE_COST = 30000;
export const GUILD_MAX_CAPACITY = 100;
export const GUILD_EXPANSION_TIERS = Object.freeze([
  { maxMembers: 20, cost: 50000 },
  { maxMembers: 30, cost: 100000 },
  { maxMembers: 40, cost: 200000 },
  { maxMembers: 50, cost: 400000 },
  { maxMembers: 60, cost: 800000 },
  { maxMembers: 70, cost: 1600000 },
  { maxMembers: 80, cost: 3200000 },
  { maxMembers: 90, cost: 6400000 },
  { maxMembers: 100, cost: 12800000 },
]);

export function guildNameRequest(clientNumber, myName, guildName) {
  const out = Buffer.alloc(38);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 2);
  out.set(encodeNativeNameBuffer(guildName ?? '', 21), 17);
  return out;
}

export function guildIdentityRequest(clientNumber, myName, guildId = 0, shortForm = false) {
  const out = Buffer.alloc(shortForm ? 17 : 21);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 2);
  if (!shortForm) out.writeUInt32LE(guildId >>> 0, 17);
  return out;
}

export function guildInviteRequest(clientNumber, myName, targetName) {
  return friendRequestSimple(clientNumber, myName, targetName); // 32B
}

export function guildInviteResponse({ ok = true, reason = 0, clientNumber = 0, myName = '', inviterName = '' } = {}) {
  return tradeInviteResponse({ ok, reason, clientNumber, myName, partnerName: inviterName }); // 34B
}

export function guildMemberActionRequest(clientNumber, guildId, myName, targetName) {
  const out = Buffer.alloc(36);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.writeUInt32LE(guildId >>> 0, 2);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 6);
  out.set(encodeNativeNameBuffer(targetName ?? '', 15), 21);
  return out;
}

export function guildExpandRequest(clientNumber, guildId, myName, cost = 0) {
  const out = Buffer.alloc(25);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.writeUInt32LE(guildId >>> 0, 2);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 6);
  out.writeUInt32LE(cost >>> 0, 21);
  return out;
}

export function guildNoticeRequest(clientNumber, guildId, myName, notice) {
  const out = Buffer.alloc(123);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.writeUInt32LE(guildId >>> 0, 2);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 6);
  out.set(encodeNativeNameBuffer(notice ?? '', 102), 21);
  return out;
}

export function encodeGuildStateReply({ guildId = 0, status = 0, isMaster = false, name = '' } = {}) {
  const out = Buffer.alloc(46);
  out.writeUInt32LE(guildId >>> 0, 0);
  out.writeUInt32LE(status >>> 0, 4);
  out[26] = isMaster ? 1 : 0;
  out.set(encodeNativeNameBuffer(name ?? '', 19), 27);
  return out;
}

export function decodeGuildStateReply(buf) {
  if (!buf || buf.length < 28) return null;
  return {
    guildId: buf.readUInt32LE(0),
    status: buf.readUInt32LE(4), // 0=none, 1=pending, 2=member
    isMaster: buf[26] !== 0,
    name: decodeNativeNameBuffer(buf.subarray(27, Math.min(buf.length, 48))),
  };
}

export function encodeGuildInfoReply({
  ok = true,
  guildId = 0,
  name = '',
  master = '',
  createdAt = '',
  memberCount = 0,
  maxMembers = 10,
  points = 0,
  rank = 0,
  notice = '',
} = {}) {
  const out = Buffer.alloc(192);
  out[0] = ok ? 1 : 0;
  out[1] = 0;
  out.writeUInt32LE(guildId >>> 0, 2);
  out.set(encodeNativeNameBuffer(name, 17), 6);
  out.set(encodeNativeNameBuffer(master, 15), 23);
  out.set(encodeNativeNameBuffer(createdAt, 20), 44);
  out.writeUInt32LE(memberCount >>> 0, 64);
  out.writeUInt32LE(maxMembers >>> 0, 68);
  out.writeUInt32LE(points >>> 0, 72);
  out.writeUInt32LE(rank >>> 0, 76);
  out.set(encodeNativeNameBuffer(notice, 102), 80);
  return out;
}

export function decodeGuildInfoReply(buf) {
  if (!buf || buf.length < 80 || buf[0] !== 1) return null;
  return {
    guildId: buf.readUInt32LE(2),
    name: decodeNativeNameBuffer(buf.subarray(6, 23)),
    master: decodeNativeNameBuffer(buf.subarray(23, 38)),
    createdAt: decodeNativeNameBuffer(buf.subarray(44, 64)),
    memberCount: buf.readUInt32LE(64),
    maxMembers: buf.readUInt32LE(68),
    points: buf.readUInt32LE(72),
    rank: buf.readUInt32LE(76),
    notice: buf.length >= 182 ? decodeNativeNameBuffer(buf.subarray(80, 182)) : '',
  };
}

export function encodeGuildMemberList(members = []) {
  const out = Buffer.alloc(100 * 19);
  for (let i = 0; i < Math.min(100, members.length); i++) {
    const member = members[i];
    if (!member?.name) continue;
    const off = i * 19;
    out.set(encodeNativeNameBuffer(member.name, 15), off);
    out.writeInt32LE(Math.trunc(member.points || 0), off + 15);
  }
  return out;
}

export function decodeGuildMemberList(buf) {
  if (!buf || buf.length < 19) return [];
  const members = [];
  const count = Math.min(100, Math.floor(buf.length / 19));
  for (let i = 0; i < count; i++) {
    const off = i * 19;
    const name = decodeNativeNameBuffer(buf.subarray(off, off + 15));
    if (!name) continue;
    members.push({ name, points: buf.readInt32LE(off + 15) });
  }
  return members;
}

export function encodeGuildRequestList(applicants = []) {
  const out = Buffer.alloc(2 + 100 * 23);
  out[0] = 1;
  out[1] = 0;
  for (let i = 0; i < Math.min(100, applicants.length); i++) {
    const app = applicants[i];
    if (!app?.name) continue;
    const off = 2 + i * 23;
    out.set(encodeNativeNameBuffer(app.name, 15), off);
    out.writeUInt32LE((app.level ?? 1) >>> 0, off + 15);
  }
  return out;
}

export function decodeGuildRequestList(buf) {
  if (!buf || buf.length < 2 || buf[0] !== 1) return [];
  const requests = [];
  const count = Math.min(100, Math.floor((buf.length - 2) / 23));
  for (let i = 0; i < count; i++) {
    const off = 2 + i * 23;
    const name = decodeNativeNameBuffer(buf.subarray(off, off + 15));
    if (!name) continue;
    requests.push({ name, level: buf.readUInt32LE(off + 15) });
  }
  return requests;
}

export function decodeGuildSimpleResult(buf) {
  if (!buf || buf.length < 1) return { ok: false, errorCode: 0 };
  return { ok: buf[0] === 1, errorCode: buf.length >= 2 ? buf[1] : 0 };
}

// --- H5 Memo (0x2b28..0x2b2b -> 0x2f10..0x2f14) ---
// Verified in 0x5180f0..0x518b6f and 0x50c760..0x50c7d0.
export const MEMO_MAX_ENTRIES = 20;
export const MEMO_LIST_RECORD_SIZE = 36; // [id u32][sender 15B][date 17B]

export function memoListRequest(clientNumber, myName) {
  return lobbyIdentity(clientNumber, myName); // 17B [u16][15B]
}

export function memoSendRequest(clientNumber, senderName, recipientName, message) {
  const out = Buffer.alloc(133); // 0x85
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(senderName ?? '', 15), 2);
  out.set(encodeNativeNameBuffer(recipientName ?? '', 15), 17);
  const cleaned = String(message ?? '').replace(/'/g, '`').slice(0, 100);
  out.write(cleaned, 32, 'latin1');
  return out;
}

export function memoReadRequest(clientNumber, myName, memoId) {
  const out = Buffer.alloc(21); // 0x15
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 2);
  out.writeUInt32LE(memoId >>> 0, 17);
  return out;
}

export function memoDeleteRequest(clientNumber, myName, memoId) {
  return memoReadRequest(clientNumber, myName, memoId); // 21B
}

export function encodeMemoListReply(ok = true, errorCode = 0, memos = []) {
  if (!ok) return Buffer.from([0, errorCode & 0xff]);
  const count = Math.min(MEMO_MAX_ENTRIES, memos.length);
  const out = Buffer.alloc(4 + count * MEMO_LIST_RECORD_SIZE);
  out[0] = 1;
  out[1] = 0;
  out.writeUInt16LE(count, 2);
  for (let i = 0; i < count; i++) {
    const m = memos[i];
    const off = 4 + i * MEMO_LIST_RECORD_SIZE;
    out.writeUInt32LE((m.id ?? 0) >>> 0, off);
    out.set(encodeNativeNameBuffer(m.sender ?? '', 15), off + 4);
    out.write(String(m.date ?? '').slice(0, 16), off + 19, 'latin1');
  }
  return out;
}

export function decodeMemoListReply(buf) {
  if (!buf || buf.length < 2) return { ok: false, errorCode: 0, memos: [] };
  if (buf[0] !== 1) return { ok: false, errorCode: buf[1] ?? 0, memos: [] };
  if (buf.length < 4) return { ok: true, errorCode: 0, memos: [] };
  const count = Math.min(MEMO_MAX_ENTRIES, buf.readUInt16LE(2));
  const memos = [];
  for (let i = 0; i < count; i++) {
    const off = 4 + i * MEMO_LIST_RECORD_SIZE;
    if (off + MEMO_LIST_RECORD_SIZE > buf.length) break;
    const id = buf.readUInt32LE(off);
    const sender = decodeNativeNameBuffer(buf.subarray(off + 4, off + 19));
    const date = decodeNativeNameBuffer(buf.subarray(off + 19, off + 36));
    memos.push({ id, sender, date });
  }
  return { ok: true, errorCode: 0, memos };
}

export function encodeMemoBodyReply(ok = true, errorCode = 0, sender = '', message = '') {
  if (!ok) return Buffer.from([0, errorCode & 0xff]);
  const out = Buffer.alloc(118);
  out[0] = 1;
  out[1] = 0;
  out.set(encodeNativeNameBuffer(sender ?? '', 15), 2);
  out.write(String(message ?? '').slice(0, 100), 17, 'latin1');
  return out;
}

export function decodeMemoBodyReply(buf) {
  if (!buf || buf.length < 2) return { ok: false, errorCode: 0, sender: '', message: '' };
  if (buf[0] !== 1) return { ok: false, errorCode: buf[1] ?? 0, sender: '', message: '' };
  const sender = decodeNativeNameBuffer(buf.subarray(2, Math.min(17, buf.length)));
  const msgSlice = buf.subarray(17);
  const nul = msgSlice.indexOf(0);
  const message = msgSlice.subarray(0, nul < 0 ? msgSlice.length : nul).toString('latin1');
  return { ok: true, errorCode: 0, sender, message };
}

export function decodeMemoDeleteReply(buf) {
  if (!buf || buf.length < 2) return { ok: false, errorCode: 0, memoId: 0 };
  if (buf[0] !== 1) return { ok: false, errorCode: buf[1] ?? 0, memoId: 0 };
  return { ok: true, errorCode: 0, memoId: buf.length >= 6 ? buf.readUInt32LE(2) : 0 };
}

export function decodeMemoUnreadCount(buf) {
  if (!buf || buf.length < 6) return 0;
  return buf.readUInt32LE(2);
}

// --- H6 Gift (0x2b2d..0x2b31, 0x2b66 -> 0x2f15..0x2f18, 0x2f4b) ---
// Verified in 0x4f2380..0x4f4040, 0x50c850, 0x5304a0.
export const GIFT_MAX_ENTRIES = 15;
export const GIFT_RECORD_SIZE = 88; // 0x58

export function giftListRequest(clientNumber, myName) {
  return lobbyIdentity(clientNumber, myName); // 17B [u16][15B]
}

export function giftSendRequest({ clientNumber = 0, giftType = 0, senderName = '', recipientName = '', title = '', itemSlotOrId = 0, gigas = 0, botstract = 0 } = {}) {
  const out = Buffer.alloc(88); // 0x58
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.writeUInt16LE(giftType & 0xffff, 2);
  out.set(encodeNativeNameBuffer(senderName ?? '', 15), 4);
  out.set(encodeNativeNameBuffer(recipientName ?? '', 15), 19);
  const cleanedTitle = String(title ?? '').replace(/'/g, '`').slice(0, 29);
  out.write(cleanedTitle, 34, 'latin1');
  if (giftType === 0) out.writeInt32LE(itemSlotOrId | 0, 64);
  else if (giftType === 1) out.writeInt32LE(gigas | 0, 68);
  else if (giftType === 2) out.writeInt32LE(botstract | 0, 72);
  return out;
}

export function shopGiftRequest({ clientNumber = 0, username = '', recipientName = '', title = '', itemId = 0 } = {}) {
  const out = Buffer.alloc(74); // 0x4a
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.write(account(username), 2, 'latin1');
  out.set(encodeNativeNameBuffer(recipientName ?? '', 15), 25);
  const cleanedTitle = String(title ?? '').replace(/'/g, '`').slice(0, 29);
  out.write(cleanedTitle, 40, 'latin1');
  out.writeUInt32LE(itemId >>> 0, 70);
  return out;
}

export function giftClaimRequest(clientNumber, giftType, listIndex, myName) {
  const out = Buffer.alloc(23); // 0x17
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.writeUInt16LE(giftType & 0xffff, 2);
  out.writeUInt32LE(listIndex >>> 0, 4);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 8);
  return out;
}

export function giftDeleteRequest(clientNumber, myName, listIndex) {
  const out = Buffer.alloc(21); // 0x15
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 2);
  out.writeUInt32LE(listIndex >>> 0, 17);
  return out;
}

export function formatGiftDateParts(isoOrDisplay = '') {
  const m = /^(\d{4})[-/](\d{2})[-/](\d{2})[ T](\d{2}):(\d{2})/.exec(String(isoOrDisplay ?? ''));
  if (!m) return { year: '2026', month: '01', day: '01', hour: '00', min: '00', display: '' };
  const [, year, month, day, hour, min] = m;
  return { year, month, day, hour, min, display: `${year}-${month}-${day} ${hour}:${min}` };
}

export function encodeGiftListReply(ok = true, errorCode = 0, gifts = []) {
  if (!ok) return Buffer.from([0, errorCode & 0xff]);
  const out = Buffer.alloc(2 + GIFT_MAX_ENTRIES * GIFT_RECORD_SIZE); // 1322B
  out[0] = 1;
  out[1] = 0;
  for (let i = 0; i < Math.min(GIFT_MAX_ENTRIES, gifts.length); i++) {
    const g = gifts[i];
    if (!g?.sender) continue;
    const off = 2 + i * GIFT_RECORD_SIZE;
    out.set(encodeNativeNameBuffer(g.sender, 15), off);
    out.set(encodeNativeNameBuffer(g.title ?? '', 31), off + 15);
    out.writeInt32LE((g.gigas ?? 0) | 0, off + 0x2e);
    out.writeInt32LE((g.itemId ?? 0) | 0, off + 0x32);
    out.writeInt32LE((g.itemDur ?? 0) | 0, off + 0x36);
    out[off + 0x3a] = (g.itemFlag ?? 0) & 0xff;
    out.writeInt32LE((g.botstract ?? 0) | 0, off + 0x3b);
    const dt = formatGiftDateParts(g.createdAt);
    out.write(dt.year.slice(0, 4).padEnd(4, '0'), off + 0x4b, 'latin1');
    out.write(dt.month.slice(0, 2).padEnd(2, '0'), off + 0x4f, 'latin1');
    out.write(dt.day.slice(0, 2).padEnd(2, '0'), off + 0x51, 'latin1');
    out.write(dt.hour.slice(0, 2).padEnd(2, '0'), off + 0x53, 'latin1');
    out.write(dt.min.slice(0, 2).padEnd(2, '0'), off + 0x55, 'latin1');
  }
  return out;
}

export function decodeGiftListReply(buf) {
  if (!buf || buf.length < 2) return { ok: false, errorCode: 0, gifts: [] };
  if (buf[0] !== 1) return { ok: false, errorCode: buf[1] ?? 0, gifts: [] };
  const gifts = [];
  for (let i = 0; i < GIFT_MAX_ENTRIES; i++) {
    const off = 2 + i * GIFT_RECORD_SIZE;
    if (off + GIFT_RECORD_SIZE > buf.length) break;
    const sender = decodeNativeNameBuffer(buf.subarray(off, off + 15));
    if (!sender) continue;
    const title = decodeNativeNameBuffer(buf.subarray(off + 15, off + 46));
    const gigas = buf.readInt32LE(off + 0x2e);
    const itemId = buf.readInt32LE(off + 0x32);
    const itemDur = buf.readInt32LE(off + 0x36);
    const itemFlag = buf[off + 0x3a];
    const botstract = buf.readInt32LE(off + 0x3b);
    const yr = buf.subarray(off + 0x4b, off + 0x4f).toString('latin1').replace(/\0/g, '');
    const mo = buf.subarray(off + 0x4f, off + 0x51).toString('latin1').replace(/\0/g, '');
    const dy = buf.subarray(off + 0x51, off + 0x53).toString('latin1').replace(/\0/g, '');
    const hr = buf.subarray(off + 0x53, off + 0x55).toString('latin1').replace(/\0/g, '');
    const mn = buf.subarray(off + 0x55, off + 0x57).toString('latin1').replace(/\0/g, '');
    const date = yr ? `${yr}-${mo}-${dy} ${hr}:${mn}` : '';
    const giftType = gigas > 0 ? 1 : itemId > 0 ? 0 : 2;
    const claimed = itemId === 0 && gigas === 0 && botstract === 0;
    gifts.push({
      index: gifts.length,
      sender,
      title,
      giftType,
      gigas,
      itemId,
      itemDur,
      itemFlag,
      botstract,
      date,
      claimed,
    });
  }
  return { ok: true, errorCode: 0, gifts };
}

export function encodeGiftBalanceReply({ ok = true, errorCode = 0, gigas = 0, botstract = 0, items = Array(10).fill(0), meta = [] } = {}) {
  if (!ok) return Buffer.from([0, errorCode & 0xff]);
  const out = Buffer.alloc(113); // 0x71: 0x4f3830 & 0x50c850
  out[0] = 1;
  out[1] = 0;
  out.writeUInt32LE(gigas >>> 0, 2);
  out.writeUInt32LE(botstract >>> 0, 6);
  for (let i = 0; i < 10; i++) {
    const off = 22 + i * 9;
    out.writeUInt32LE((items[i] ?? 0) >>> 0, off);
    out.writeUInt32LE((meta[i]?.days ?? 0) >>> 0, off + 4);
    out[off + 8] = (meta[i]?.flag ?? 0) & 0xff;
  }
  return out;
}

export function decodeGiftBalanceReply(buf) {
  if (!buf || buf.length < 2) return { ok: false, errorCode: 0 };
  if (buf[0] !== 1) return { ok: false, errorCode: buf[1] ?? 0 };
  if (buf.length < 112) return { ok: true, errorCode: 0 };
  const gigas = buf.readUInt32LE(2);
  const botstract = buf.readUInt32LE(6);
  const meta = [];
  for (let i = 0; i < 10; i++) {
    const off = 22 + i * 9;
    meta.push({
      id: buf.readUInt32LE(off),
      days: buf.readUInt32LE(off + 4),
      flag: buf[off + 8],
    });
  }
  return { ok: true, errorCode: 0, gigas, botstract, items: meta.map((e) => e.id), meta };
}

// --- H7 Ranking Local Bridge (0x2b75 -> 0x2f59) ---
// Native client 0x51faf0 loaded http://bots.acclaim.com/game/ranking.jsp inside ui_ranking_frame.dds.
// Web-port extension queries live bout_characters & bout_guilds over ChannelServerConnection.
export const RANK_RECORD_SIZE = 46; // [rank u16][type u8][level u16][metric1 u32][metric2 u32][name 15B][extra 18B]

export function rankListRequest(clientNumber, tab = 0, query = '') {
  const out = Buffer.alloc(19);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out[2] = tab & 0xff; // 0 = individual bots, 1 = guilds
  out.set(encodeNativeNameBuffer(String(query ?? '').slice(0, 15), 16), 3);
  return out;
}

export function encodeRankListReply(tab = 0, entries = []) {
  const count = Math.min(100, entries.length);
  const out = Buffer.alloc(4 + count * RANK_RECORD_SIZE);
  out[0] = 1;
  out[1] = tab & 0xff;
  out.writeUInt16LE(count, 2);
  for (let i = 0; i < count; i++) {
    const e = entries[i];
    const off = 4 + i * RANK_RECORD_SIZE;
    out.writeUInt16LE((e.rank ?? (i + 1)) & 0xffff, off);
    out[off + 2] = (e.botType ?? 0) & 0xff;
    out.writeUInt16LE((e.level ?? 0) & 0xffff, off + 3);
    out.writeUInt32LE((e.primaryMetric ?? 0) >>> 0, off + 5); // exp or guild points
    out.writeUInt32LE((e.secondaryMetric ?? 0) >>> 0, off + 9); // maxMembers (guilds) or 0
    out.set(encodeNativeNameBuffer(e.name ?? '', 15), off + 13);
    out.set(encodeNativeNameBuffer(e.extra ?? '', 18), off + 28); // guild name or master name
  }
  return out;
}

export function decodeRankListReply(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 1) return { ok: false, tab: 0, entries: [] };
  const tab = buf[1];
  const count = Math.min(100, buf.readUInt16LE(2));
  const entries = [];
  for (let i = 0; i < count; i++) {
    const off = 4 + i * RANK_RECORD_SIZE;
    if (off + RANK_RECORD_SIZE > buf.length) break;
    entries.push({
      rank: buf.readUInt16LE(off),
      botType: buf[off + 2],
      level: buf.readUInt16LE(off + 3),
      primaryMetric: buf.readUInt32LE(off + 5),
      secondaryMetric: buf.readUInt32LE(off + 9),
      name: decodeNativeNameBuffer(buf.subarray(off + 13, off + 28)),
      extra: decodeNativeNameBuffer(buf.subarray(off + 28, off + 46)),
    });
  }
  return { ok: true, tab, entries };
}

// --- Local Dev Debug Helper (0x2b76 -> 0x2f5a) ---
export const DEBUG_ADJUST_OP = Object.freeze({
  ADD_LEVEL: 1,
  SET_LEVEL: 2,
  ADD_GIGAS: 3,
  SET_GIGAS: 4,
  ADD_COINS: 5,
  SET_COINS: 6,
});

export function debugAdjustRequest(clientNumber, myName, op, value) {
  const out = Buffer.alloc(22);
  out.writeUInt16LE(clientNumber & 0xffff, 0);
  out.set(encodeNativeNameBuffer(myName ?? '', 15), 2);
  out[17] = op & 0xff;
  out.writeInt32LE(Math.trunc(Number(value ?? 0)) | 0, 18);
  return out;
}

export function encodeDebugAdjustReply({
  ok = true,
  errorCode = 0,
  level = 1,
  exp = 0,
  hp = 100,
  attackMin = 10,
  attackMax = 15,
  transformedAttackMin = 15,
  transformedAttackMax = 20,
  gigas = 0,
  coins = 0,
} = {}) {
  if (!ok) return Buffer.from([0, errorCode & 0xff]);
  const out = Buffer.alloc(26);
  out[0] = 1;
  out[1] = 0;
  out.writeUInt16LE(level & 0xffff, 2);
  out.writeUInt32LE(exp >>> 0, 4);
  out.writeUInt16LE(hp & 0xffff, 8);
  out.writeUInt16LE(attackMin & 0xffff, 10);
  out.writeUInt16LE(attackMax & 0xffff, 12);
  out.writeUInt16LE(transformedAttackMin & 0xffff, 14);
  out.writeUInt16LE(transformedAttackMax & 0xffff, 16);
  out.writeUInt32LE(gigas >>> 0, 18);
  out.writeUInt32LE(coins >>> 0, 22);
  return out;
}

export function decodeDebugAdjustReply(buf) {
  if (!buf || buf.length < 2) return { ok: false, errorCode: 0 };
  if (buf[0] !== 1) return { ok: false, errorCode: buf[1] ?? 0 };
  if (buf.length < 26) return { ok: false, errorCode: 0 };
  return {
    ok: true,
    errorCode: 0,
    level: buf.readUInt16LE(2),
    exp: buf.readUInt32LE(4),
    hp: buf.readUInt16LE(8),
    attackMin: buf.readUInt16LE(10),
    attackMax: buf.readUInt16LE(12),
    transformedAttackMin: buf.readUInt16LE(14),
    transformedAttackMax: buf.readUInt16LE(16),
    gigas: buf.readUInt32LE(18),
    coins: buf.readUInt32LE(22),
  };
}

// --- Rollbook (0x2b4e -> 0x2f34) — Proven Unshipped Dead Stub ---
// CRollBook (CLobby + 0x30f8, 0x520530..0x520902) is a proven unshipped dead stub in
// bots.exe: Update/Draw/Request all have 0 callers, only a lone Close button exists in
// ui_rollbook.sct, and reply fields +0x90 (u32) and +0x94 (u16) are write-only and never
// read anywhere in bots.exe (see research/native-ui-findings.md §Rollbook).
export const ROLLBOOK_REQUEST_COMMAND = 0x2b4e;
export const ROLLBOOK_REPLY_COMMAND = 0x2f34;

export function rollbookRequest(clientNumber, username) {
  if (!Number.isInteger(clientNumber) || clientNumber < 0 || clientNumber > 0xffff) {
    throw new TypeError('Invalid client number');
  }
  const out = Buffer.alloc(25);
  out.writeUInt16LE(clientNumber, 0);
  out.write(account(username), 2, 'latin1');
  return out;
}

export function decodeRollbookReply(payload) {
  if (!Buffer.isBuffer(payload) && !(payload instanceof Uint8Array)) {
    throw new TypeError('Expected buffer');
  }
  const view = Buffer.isBuffer(payload) ? payload : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  if (view.length < 8) {
    throw new TypeError('Short Rollbook reply payload');
  }
  return {
    status: view.readInt8(0),
    errorCode: view.readUInt8(1),
    field90: view.readUInt32LE(2),
    field94: view.readUInt16LE(6),
  };
}

// Native Block List protocol (COption::RequestBlockAdd 0x51d9b0 -> 0x2b6b,
// COption::RequestBlockDelete 0x51dbb0 -> 0x2b6c, login list 0x429b60 -> 0x2f4f,
// ReplyBlockAdd 0x51da90 -> 0x2f50, ReplyBlockDelete 0x51dc90 -> 0x2f51).
export const BLOCK_ADD_COMMAND = 0x2b6b;
export const BLOCK_DELETE_COMMAND = 0x2b6c;
export const BLOCK_LIST_REPLY_COMMAND = 0x2f4f;
export const BLOCK_ADD_REPLY_COMMAND = 0x2f50;
export const BLOCK_DELETE_REPLY_COMMAND = 0x2f51;
export const BLOCK_LIST_MAX_ENTRIES = 20;

function encodeBlockNameRequest(clientNumber, botName) {
  if (!Number.isInteger(clientNumber) || clientNumber < 0 || clientNumber > 0xffff) {
    throw new TypeError('Invalid client number');
  }
  const clean = String(botName ?? '').trim();
  if (!clean) throw new TypeError('Missing blocked bot name');
  const out = Buffer.alloc(17);
  out.writeUInt16LE(clientNumber, 0);
  out.write(clean.slice(0, 14), 2, 'latin1');
  return out;
}

export function blockAddRequest(clientNumber, botName) {
  return encodeBlockNameRequest(clientNumber, botName);
}

export function blockDeleteRequest(clientNumber, botName) {
  return encodeBlockNameRequest(clientNumber, botName);
}

export function decodeBlockListReply(payload) {
  if (!Buffer.isBuffer(payload) && !(payload instanceof Uint8Array)) {
    throw new TypeError('Expected buffer');
  }
  const view = Buffer.isBuffer(payload) ? payload : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  if (view.length < 2) throw new TypeError('Short BlockList reply payload');
  const status = view.readInt8(0);
  const errorCode = view.readUInt8(1);
  if (status !== 1) return { status, errorCode, headerWord: 0, count: 0, users: [] };
  if (view.length < 6) throw new TypeError('Short BlockList success payload');
  const headerWord = view.readUInt16LE(2);
  const rawCount = view.readInt16LE(4);
  const count = Math.max(0, Math.min(BLOCK_LIST_MAX_ENTRIES, rawCount));
  const users = [];
  for (let i = 0; i < count; i++) {
    const start = 6 + i * 15;
    if (start + 15 > view.length) break;
    const raw = view.subarray(start, start + 15);
    const nul = raw.indexOf(0);
    const name = raw.subarray(0, nul >= 0 ? nul : 15).toString('latin1').trim();
    if (name) users.push(name);
  }
  return { status, errorCode, headerWord, count, users };
}

export function decodeBlockMutateReply(payload) {
  if (!Buffer.isBuffer(payload) && !(payload instanceof Uint8Array)) {
    throw new TypeError('Expected buffer');
  }
  const view = Buffer.isBuffer(payload) ? payload : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  if (view.length < 2) throw new TypeError('Short Block mutate reply payload');
  const status = view.readInt8(0);
  const errorCode = view.readUInt8(1);
  if (status !== 1) return { status, errorCode, name: '' };
  const raw = view.subarray(2, Math.min(view.length, 17));
  const nul = raw.indexOf(0);
  const name = raw.subarray(0, nul >= 0 ? nul : raw.length).toString('latin1').trim();
  return { status, errorCode, name };
}




