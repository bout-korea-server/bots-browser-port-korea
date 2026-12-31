export const FIELD_GUN_ACTION=0x19;
export const FIELD_GUN_MUZZLE='Bone100';
export const FIELD_GUN_AMMO_DROP=0x0a;
export const FIELD_GUN_HUD_RECTS=Object.freeze({
  icon:[700,20,40,40],
  digits:[[740,24,32,32],[762,24,32,32]],
});

export function nativeFieldGunHud(itemId,ammo,{transformed=false,deathReplyReceived=false}={}){
  if(!itemId||transformed||deathReplyReceived)return null;
  const model=Math.trunc(itemId%10000/10);
  const row=ammo<=5?1:0;
  // 5bbbc7 / 5bbc28 use unsigned quotient and remainder. The D3D sampler
  // wraps the texture, so even counts above 99 still use the ten columns.
  return {icon:`fg_${String(model).padStart(3,'0')}.tga`,row,
    digits:[Math.trunc((ammo>>>0)/10)%10,(ammo>>>0)%10]};
}

// 49a2c0 accepts code 1 from 4514f0 in idle, walk, and guard hold.
export function nativeFieldGunReady(group,transformed,ammo){
  return !transformed&&ammo>0&&(group===0||group===1||group===28||group===31);
}

export function nativeFieldGunLoadout(asset,itemId,rangeAttack,hasMuzzle){
  if(!Number.isInteger(itemId)||itemId<=0||!Number.isInteger(rangeAttack)||!hasMuzzle)return null;
  const key=itemId%10000;
  const item=asset.items[key],gun=asset.guns[Math.trunc(key/10)];
  if(!item||!gun||gun.alternateMuzzles>=2)return null;
  return {itemId,item,gun,rangeAttack};
}

export class SectorFieldGun {
  constructor(loadout){this.loadout=loadout;this.reset();}
  reset(){this.ammo=this.loadout.item.initialAmmo;this.frame=null;this.framePos=null;this.armedAction=null;}
  // 5e82c8 adds the ftinfo +0x10 increment directly to the current count.
  applyPickup(type){
    if(type!==FIELD_GUN_AMMO_DROP)return false;
    this.ammo+=this.loadout.item.refillAmmo;
    return true;
  }
  tick({group,actionId,marker,transformed=false,step=1}){
    if(transformed)return null;
    const {gun}=this.loadout;
    // 5e5ab2 arms from the body BON; 57e533 checks the separate gun OBJ.
    // 57169c/5e5aca only arm when Play+0x5cc == 0 (not transformed).
    if(group===FIELD_GUN_ACTION&&marker&&this.armedAction!==actionId&&this.ammo>0){
      this.armedAction=actionId;
      this.frame=gun.startFrame;
      this.framePos=gun.startFrame;
    }
    if(this.frame===null)return null;
    const fireFrames=gun.fireFrames?.length?gun.fireFrames:[gun.startFrame];
    if(fireFrames.includes(this.frame)){
      this.ammo--;
      this.frame=null;
      this.framePos=null;
      const {item,itemId,rangeAttack}=this.loadout;
      return {itemId,bulletType:item.bullet,damage:Math.trunc(item.damage*(rangeAttack/1000)),
        ammo:this.ammo,action:0x4f,opcode:0xbcd,argument:this.ammo===0?6:-1};
    }
    const nextPos=(this.framePos??this.frame)+step;
    const nextFrame=Math.floor(nextPos+1e-9);
    if(nextFrame>=gun.frameCount){this.frame=null;this.framePos=null;}
    else{this.framePos=nextPos;this.frame=nextFrame;}
    return null;
  }
}

// 5d3510: NPC guard action 28 covers the reverse octant and its neighbors (NPC action 31 is special attack 0).
export function nativeFieldGunBlocked(group,defender,heading){
  return group===28&&[3,4,5].includes((defender-heading+8)%8);
}

// 597110: player guard actions 28 (0x1c) and Counter Guard 31 (0x1f) both block Field-Gun shots
// with ordinary guard chip damage (no melee counter-attack 33).
export function nativePlayerFieldGunBlocked(group,defender,heading){
  return (group===28||group===31)&&[3,4,5].includes((defender-heading+8)%8);
}

export const NATIVE_FIELD_GUN_SPAWN_OPCODE=0x0bcd;
export const NATIVE_FIELD_GUN_SPAWN_SIZE=0x31;
export const NATIVE_FIELD_GUN_IMPACT_OPCODE=0x0c32;
export const NATIVE_FIELD_GUN_IMPACT_SIZE=0x15;
export const NATIVE_FIELD_GUN_NO_BULLET_ARGUMENT=6;

// 0x493a96 -> 0x4cac50: 0x31-byte local/UDP projectile spawn packet (0x0bcd).
export function nativeFieldGunSpawnPacket({
  slot=0,origin=[0,0,0],rotation=[0,0,0],direction=0,action=0,rangeAttack=0,
  transformed=false,frameOrSeed=0,ammo,bulletId,
  lastRound=ammo!==undefined?ammo<=1:false,
  argument=ammo===0?NATIVE_FIELD_GUN_NO_BULLET_ARGUMENT:-1
}={}){
  const buffer=new ArrayBuffer(NATIVE_FIELD_GUN_SPAWN_SIZE+(bulletId===undefined?0:4));
  const view=new DataView(buffer);
  view.setUint16(0x00,NATIVE_FIELD_GUN_SPAWN_OPCODE,true);
  view.setUint16(0x02,0,true);
  view.setUint8(0x04,slot&0xff);
  view.setUint8(0x05,0);
  for(let i=0;i<3;i++){
    view.setFloat32(0x06+i*4,origin[i]??0,true);
    view.setFloat32(0x12+i*4,rotation[i]??0,true);
  }
  view.setUint8(0x1e,direction&0xff);
  view.setUint32(0x1f,action>>>0,true);
  view.setUint32(0x23,rangeAttack>>>0,true);
  // 0x493b78: Play+0x5cc == 0 ? 1 : 0 (0 rejects spawn at 0x595886).
  view.setUint8(0x27,transformed?0:1);
  view.setUint32(0x28,frameOrSeed>>>0,true);
  // 0x493bcd: ammo > 1 ? 0 : 1; 0x571705/0x57e58c pass argument 6 when empty.
  view.setUint8(0x2c,lastRound?1:0);
  view.setInt32(0x2d,argument|0,true);
  if(bulletId!==undefined)view.setUint32(0x31,bulletId,true);
  return new Uint8Array(buffer);
}

// 0x586a45 -> 0x595850: unpack 0x0bcd and enforce +0x27 != 0 (arg40 == 1).
export function nativeFieldGunReceive(bytes){
  const view=bytes instanceof DataView?bytes:new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if((view.byteLength!==NATIVE_FIELD_GUN_SPAWN_SIZE&&view.byteLength!==NATIVE_FIELD_GUN_SPAWN_SIZE+4)||view.getUint16(0x00,true)!==NATIVE_FIELD_GUN_SPAWN_OPCODE)return null;
  const untransformedFlag=view.getUint8(0x27);
  const frameOrSeed=view.getUint32(0x28,true);
  const argument=view.getInt32(0x2d,true);
  const arg40=untransformedFlag===0?0:1;
  return {
    opcode:view.getUint16(0x00,true),
    slot:view.getUint8(0x04),
    origin:[view.getFloat32(0x06,true),view.getFloat32(0x0a,true),view.getFloat32(0x0e,true)],
    rotation:[view.getFloat32(0x12,true),view.getFloat32(0x16,true),view.getFloat32(0x1a,true)],
    direction:view.getUint8(0x1e),
    action:view.getUint32(0x1f,true),
    rangeAttack:view.getUint32(0x23,true),
    untransformedFlag,
    arg40,
    arg44:untransformedFlag===0?0:frameOrSeed,
    frameOrSeed,
    lastRound:view.getUint8(0x2c)!==0,
    argument,
    labelCode:argument!==-1?argument:null,
    spawned:arg40===1,
    ...(view.byteLength===0x35?{bulletId:view.getUint32(0x31,true)}:{})
  };
}

// 0x5d38c2 / 0x5d3711 -> 0x5e27ab: 0x15-byte projectile impact/guard packet (0x0c32).
export function nativeFieldGunImpactPacket({
  ownerSlot=0,targetId=-1,bulletId=0,frame=0,hit=true,attackerSlot=0,applyEnd=true,
  endFrame=hit?frame:Math.max(0,frame-1)
}={}){
  const buffer=new ArrayBuffer(NATIVE_FIELD_GUN_IMPACT_SIZE);
  const view=new DataView(buffer);
  const hitByte=hit?1:0;
  // 0x5d3762: guard block sends hit=0 and endFrame=frame-1.
  view.setUint16(0x00,NATIVE_FIELD_GUN_IMPACT_OPCODE,true);
  view.setUint16(0x02,0,true);
  view.setUint8(0x04,ownerSlot&0xff);
  view.setUint8(0x05,0);
  view.setInt16(0x06,targetId,true);
  view.setUint32(0x08,bulletId>>>0,true);
  view.setUint32(0x0c,endFrame>>>0,true);
  view.setUint8(0x10,hitByte);
  view.setInt16(0x11,attackerSlot,true);
  view.setUint8(0x13,0);
  view.setUint8(0x14,applyEnd?1:0);
  return new Uint8Array(buffer);
}

// 0x586d35: unpack 0x0c32 impact/guard-block packet.
export function nativeFieldGunImpactReceive(bytes){
  const view=bytes instanceof DataView?bytes:new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.byteLength<NATIVE_FIELD_GUN_IMPACT_SIZE||view.getUint16(0x00,true)!==NATIVE_FIELD_GUN_IMPACT_OPCODE)return null;
  const hit=view.getUint8(0x10)!==0;
  return {
    opcode:view.getUint16(0x00,true),
    ownerSlot:view.getUint8(0x04),
    targetId:view.getInt16(0x06,true),
    bulletId:view.getUint32(0x08,true),
    endFrame:view.getUint32(0x0c,true),
    hit,
    nativeState:hit?1:2,
    attackerSlot:view.getInt16(0x11,true),
    applyEnd:view.getUint8(0x14)!==0
  };
}
