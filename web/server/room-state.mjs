import {decodeChatText} from '../src/ko-wire.js';
import {ProtocolError} from './legacy-protocol.mjs';
import {decodeNativeNameBuffer} from '../src/native-name-validation.js';
const fail=message=>new ProtocolError('BAD_ROOM',message);
const text=(b,p,n)=>b.subarray(p,p+n).toString('latin1').split('\0')[0];
export function decodeRoomPlayer(data){
  if(data.length!==208)throw fail('Unexpected room-player record length');
  const name=decodeNativeNameBuffer(data.subarray(172,187));if(!name)return null;
  const guild=decodeNativeNameBuffer(data.subarray(187,208));
  const host=(data[112]&0x20)!==0;
  return {slot:data[167],name,guild,level:data.readInt16LE(0),clover:data.readInt16LE(163),candy:data[169],type:data.readUInt16LE(165),guardReduction:data.readInt16LE(143),transformGaugeCapacity:data.readInt16LE(145),criticalChance:data.readInt16LE(147),evade:data.readInt16LE(149),
    attackMin:data.readUInt16LE(133),attackMax:data.readUInt16LE(135),hp:data.readUInt16LE(141),
    speed:data.readInt16LE(153),transDefense:data.readInt16LE(155),transBotAttack:data.readInt16LE(157),transSpeed:data.readInt16LE(159),
    equipment:Array.from({length:19},(_,i)=>data.readUInt32LE(2+i*4)),host,ready:host,position:data[112]};
}
export function decodeRoomState(data){
  if(data.length!==1715||data.readUInt16LE(0)!==1)throw fail('Unexpected room snapshot');
  const players=[],closedSlots=[];
  for(let i=0;i<8;i++){
    const slice=data.subarray(2+i*208,2+(i+1)*208);
    const p=decodeRoomPlayer(slice);
    if(p)players.push(p);
    else if((slice[112]&0x10)!==0)closedSlots.push(i);
  }
  if(players.some((p,i)=>p.slot>7||players.findIndex(x=>x.slot===p.slot)!==i))throw fail('Invalid player slots');
  return {number:data.readUInt16LE(1666),name:decodeChatText(data.subarray(1668,1695)),rule:data[1706],capacity:data[1707],map:data.readUInt16LE(1712),players,closedSlots};
}
export const NATIVE_ROOM_ERROR_CODES = Object.freeze({
  0x3e: Object.freeze({ id: 51, message: 'Incorrect room password' }),
  0x3b: Object.freeze({ id: 48, message: '이미 게임이 시작된 방입니다.' }),
  0x50: Object.freeze({ id: 74, message: 'This room is full' }),
  0x3f: Object.freeze({ id: 132, message: 'This room is no longer available' }),
  0x6c: Object.freeze({ id: 101, message: 'In order to start the game, everybody has to be ready.' }),
  0x6d: Object.freeze({ id: 102, message: 'The game cannot be started because the room number is incorrect.' }),
  0x6e: Object.freeze({ id: 103, message: 'Only the room master can start the game.' }),
  0x6f: Object.freeze({ id: 104, message: 'Game cannot be started without opponents' }),
  0x70: Object.freeze({ id: 105, message: 'The room master is not present.' }),
  0x71: Object.freeze({ id: 106, message: 'Players are not present.' }),
  0x75: Object.freeze({ id: 112, message: 'The game can only be started when there are an equal number of players in both teams.' }),
  0x76: Object.freeze({ id: 118, message: 'You were recently kicked from this room. Please wait before rejoining.' }),
  47: Object.freeze({ id: 47, message: 'There is no available room at the moment. Please try later or make your own room.' }),
  48: Object.freeze({ id: 48, message: 'This game has already started!' }),
  74: Object.freeze({ id: 74, message: 'The selected room is full! Please try another room.' }),
  132: Object.freeze({ id: 132, message: 'This room does not exist. Please select another room or make a new one.' }),
  149: Object.freeze({ id: 149, message: 'You do not meet the level requirements to enter this room.' }),
  150: Object.freeze({ id: 150, message: 'There are no available rooms to enter.' }),
  154: Object.freeze({ id: 154, message: 'You do not meet the minimum level for this map.' }),
  155: Object.freeze({ id: 155, message: 'Your level exceeds the maximum level limit for this room.' }),
  211: Object.freeze({ id: 211, message: 'Invalid room name. Room names must be at least 4 characters long.' }),
  220: Object.freeze({ id: 220, message: 'This room is locked. Please select another room or make your own.' }),
  227: Object.freeze({ id: 227, message: 'You cannot enter the room through a observer mode. Please try again.' })
});

export function roomRejection(payload){
  if(!payload||payload.length<2)throw fail('Truncated room reply');
  const view=Buffer.isBuffer(payload)?payload:Buffer.from(payload.buffer??payload,payload.byteOffset??0,payload.byteLength??payload.length);
  if(view.readUInt16LE(0)===1)return null;
  const code=view[1];
  const info=NATIVE_ROOM_ERROR_CODES[code];
  return new ProtocolError('ROOM_REJECTED',info?.message??`Room request rejected (${code})`);
}

/**
 * Validates native room start requirements across Sector (2) and PvP modes (0, 1, 3).
 */
export function validateRoomStart(room, requesterSlot = room?.ownSlot) {
  if (!room || !Array.isArray(room.players)) {
    return { ok: false, code: 0x6d, ...NATIVE_ROOM_ERROR_CODES[0x6d] };
  }
  const players = room.players;
  if (requesterSlot != null) {
    const requester = players.find((p) => p.slot === requesterSlot);
    if (!requester?.host) {
      return { ok: false, code: 0x6e, ...NATIVE_ROOM_ERROR_CODES[0x6e] };
    }
  } else if (!players.some((p) => p.host)) {
    return { ok: false, code: 0x70, ...NATIVE_ROOM_ERROR_CODES[0x70] };
  }
  if (players.some((p) => !p.host && !p.ready)) {
    return { ok: false, code: 0x6c, ...NATIVE_ROOM_ERROR_CODES[0x6c] };
  }
  if (players.length < 1 || players.length > 8) {
    return { ok: false, code: 0x71, ...NATIVE_ROOM_ERROR_CODES[0x71] };
  }
  const rule = room.rule ?? 2;
  if (![0, 1, 2, 3].includes(rule)) {
    return { ok: false, code: 0x3b, ...NATIVE_ROOM_ERROR_CODES[0x3b] };
  }
  if (rule === 2) return { ok: true };
  if (rule === 0) {
    return players.length >= 2
      ? { ok: true }
      : { ok: false, code: 0x71, ...NATIVE_ROOM_ERROR_CODES[0x71] };
  }
  if (players.length < 2) {
    return { ok: false, code: 0x71, ...NATIVE_ROOM_ERROR_CODES[0x71] };
  }
  let team0 = 0;
  let team1 = 0;
  for (const player of players) {
    if (((player.position ?? 0) & 1) === 0) team0++;
    else team1++;
  }
  if (team0 === 0 || team1 === 0) {
    return { ok: false, code: 0x6f, ...NATIVE_ROOM_ERROR_CODES[0x6f] };
  }
  if (team0 !== team1) {
    return { ok: false, code: 0x75, ...NATIVE_ROOM_ERROR_CODES[0x75] };
  }
  return { ok: true };
}
