import {nativeBulletVolumeHit} from './sector-simulation.js';
import {nativeRandMod} from './native-rng.js';

const HALF_PI=1.5707963705062866;
const PI_OVER_EIGHT=0.39269909262657166;
const TWO_PI=6.2831854820251465;
const DEGREES_PER_RADIAN=57.2957763671875;

export function nativeEnemyRangedPlanReady(fields,distance,relativeY,random){
  //5f3630 plans2/5 compare stored XZ length, then roll before the height gate.
  const range=Math.fround(distance);
  if(range<Number(fields[28])||range>Number(fields[29]))return false;
  return nativeRandMod(random,100)<Number(fields[35])&&Math.abs(Math.trunc(relativeY))<=Number(fields[68]);
}

export function nativeEnemyRangedAligned(dx,dy,dz,[forwardX,forwardZ],tolerance){
  //616230/616570 use perpendicular error from an eight-way aim line.
  const x=Math.fround(dx),y=Math.fround(dy),z=Math.fround(dz);
  const projection=Math.fround(x*forwardX+z*forwardZ);
  return Math.trunc(x*x+y*y+z*z-projection*projection)<=Math.imul(tolerance,tolerance);
}

export function nativeEnemyRangedSteer(dx,dz){
  //6163e0 measures source minus target, with strict pi/8 slice boundaries.
  let angle=Math.fround(Math.atan2(Math.fround(0-dx),Math.fround(0-dz))-HALF_PI);
  while(angle<0)angle=Math.fround(angle+TWO_PI);
  let slice=0;
  while(angle>PI_OVER_EIGHT){angle=Math.fround(angle-PI_OVER_EIGHT);slice++;}
  return (slice%2===0?slice/2+4:(slice+1)/2)%8;
}

export function nativeEnemyProjectileAzimuth([x,y,z]){
  const length=Math.hypot(x,y,z);
  const radians=Math.atan2(length?Math.fround(x/length):0,length?Math.fround(z/length):0);
  const degrees=Math.trunc((radians-HALF_PI)*DEGREES_PER_RADIAN);
  return (degrees%360+360)%360;
}

// REA1400/1398: bulinfo.sys stores index, name, TYPE, model, and flight speed.
// Code type 1 inverts each byte. REA1402/1403 move the model speed units per
// authored frame; there is no gravity term and pitch is zero.
export const ENEMY_BULLET_DEFINITIONS=Object.freeze([
  {index:0,name:'그냥 총알',type:0,model:'fgun_bullet_00',speed:30},
  {index:1,name:'레이저(굵은 것)',type:0,model:'fgun_bullet_01',speed:30},
  {index:2,name:'전기',type:0,model:'fgun_bullet_02',speed:30},
  {index:3,name:'푸른레이저',type:0,model:'fgun_bullet_03',speed:30},
  {index:4,name:'왕총알',type:0,model:'fgun_bullet_04',speed:30},
  {index:5,name:'푸른레이저',type:0,model:'fgun_bullet_03',speed:60},
  {index:6,name:'실날레이저',type:0,model:'fgun_bullet_05',speed:40},
  {index:7,name:'방사화염',type:0,model:'fgun_bullet_07',speed:20},
  {index:8,name:'오렌지레이저',type:0,model:'fgun_bullet_06',speed:20},
  {index:9,name:'실날레이저',type:0,model:'fgun_bullet_05',speed:17},
  {index:10,name:'방사화염',type:0,model:'fgun_bullet_07',speed:5},
  {index:11,name:'레이저(굵고느림)',type:0,model:'fgun_bullet_01',speed:40},
  {index:12,name:'땡글탄',type:0,model:'fgun_bullet_10',speed:30},
  {index:13,name:'하이빔라이플',type:0,model:'fgun_bullet_11',speed:60},
  {index:14,name:'스마일브라덜',type:0,model:'fgun_bullet_12',speed:10},
  {index:15,name:'라이트필라',type:0,model:'fgun_bullet_13',speed:28},
  {index:16,name:'웨이브가드',type:0,model:'fgun_bullet_14',speed:28},
  {index:17,name:'마인레이어',type:0,model:'fgun_bullet_15',speed:1},
  {index:18,name:'광자빔',type:0,model:'fgun_bullet_16',speed:10},
].map(Object.freeze));

export function nativeEnemyBulletDefinition(type){
  const index=Number(type);
  return Number.isInteger(index)?ENEMY_BULLET_DEFINITIONS[index]??null:null;
}

export function nativeEnemyBulletHeading(degrees){
  //616230/616570 fire in the fresh target heading; the spawn record stores the
  //integer azimuth whose inverse is sin(deg+90), cos(deg+90).
  const radians=Math.fround((Number(degrees)+90)*Math.PI/180);
  return [Math.fround(Math.sin(radians)),Math.fround(Math.cos(radians))];
}

export function nativeEnemyBulletPosition(origin,[directionX,directionZ],speed,frame){
  //598b20/5ea700 translate by speed*frame along the stored muzzle matrix.
  const distance=Math.fround(Math.fround(speed)*Math.fround(frame));
  return [
    Math.fround(Math.fround(origin[0])+Math.fround(directionX*distance)),
    Math.fround(origin[1]),
    Math.fround(Math.fround(origin[2])+Math.fround(directionZ*distance)),
  ];
}

// 5eb411 / 5eb19e / 5eaee6 send 35-byte BCE packets to the local receive queue.
export function nativeMonsterBulletImpactPacket({slot,bulletId,shooterId,endFrame,heading,hit,evaded,damage,transformed,tracked=false}){
  const packet=new Uint8Array(0x23),view=new DataView(packet.buffer);
  view.setUint16(0,0xbce,true);
  view.setUint8(4,slot);
  view.setUint32(6,bulletId,true);
  view.setInt32(0xa,endFrame,true);
  view.setUint8(0xe,hit?1:0);
  view.setInt32(0xf,evaded?5:-1,true);
  view.setUint8(0x13,hit||transformed?0:1);
  view.setInt32(0x14,heading,true);
  view.setInt16(0x18,shooterId,true);
  view.setInt32(0x1a,damage,true);
  view.setInt32(0x1e,transformed?1:0,true);
  if(tracked)view.setUint8(0x22,1);
  return packet;
}

export function nativeMonsterBulletImpactReceive(packet){
  const view=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
  if(view.byteLength!==0x23||view.getUint16(0,true)!==0xbce)return null;
  return {
    slot:view.getUint8(4),bulletId:view.getUint32(6,true),endFrame:view.getInt32(0xa,true),
    state:view.getUint8(0xe)?1:2,label:view.getInt32(0xf,true),heading:view.getInt32(0x14,true),
    shooterId:view.getInt16(0x18,true),damage:view.getInt32(0x1a,true),
    ...(view.getUint8(0x22)===1?{tracked:true}:{})
  };
}

// 5d8550 actions 15, 16, 17, 18, 19, 26 with attacker -1 request a 46-byte C43.
// The room slot in C43 is independent of the NPC shooter ID in C32.
export function nativeMonsterBulletRecoilPacket({slot,targetId,heading,position,auxiliary,parameter=0,playerFrame=0,damage=0,reaction=17,slide=false}){
  const reactionCode=[15,16,17,18,19,26].includes(Number(reaction))?Number(reaction):17;
  const packet=new Uint8Array(0x2e),view=new DataView(packet.buffer);
  view.setUint16(0,0xc43,true);
  view.setUint8(4,slot);
  view.setUint8(6,heading);
  view.setUint16(7,targetId,true);
  position.forEach((component,index)=>view.setFloat32(9+4*index,component,true));
  auxiliary.forEach((component,index)=>view.setFloat32(0x15+4*index,component,true));
  view.setUint16(0x21,reactionCode,true);
  view.setUint16(0x23,playerFrame,true);
  view.setInt32(0x25,damage,true);
  view.setUint8(0x29,(reactionCode===15||reactionCode===16)&&slide?1:0);
  view.setInt32(0x2a,parameter,true);
  return packet;
}

export function nativeMonsterBulletRecoilReceive(packet){
  const view=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
  if(view.byteLength!==0x2e||view.getUint16(0,true)!==0xc43)return null;
  const reaction=view.getUint16(0x21,true);
  if(![15,16,17,18,19,26].includes(reaction))return null;
  return {
    slot:view.getInt8(4),heading:view.getUint8(6),targetId:view.getUint16(7,true),
    position:[9,13,17].map(offset=>view.getFloat32(offset,true)),
    auxiliary:[0x15,0x19,0x1d].map(offset=>view.getFloat32(offset,true)),
    reaction,
    playerFrame:view.getUint16(0x23,true),damage:view.getInt32(0x25,true),
    slide:(reaction===15||reaction===16)&&view.getUint8(0x29)!==0,
    parameter:view.getInt32(0x2a,true)
  };
}

export function nativeEnemyBulletTerrainHit(world,position,radius,previous=position){
  if(Array.isArray(world?.projectileVolumes))return world.projectileVolumes.some(volume=>nativeBulletVolumeHit(volume,previous,position));
  if(Array.isArray(world?.volumes))return world.volumes.some(volume=>nativeBulletVolumeHit(volume,previous,position));
  const [x,y,z]=position;
  if(world?.blocked?.(x,z,y,radius))return true;
  const ground=world?.ground?.(x,z);
  return Number.isFinite(ground)&&y<ground;
}

