// 5d8550 serializes NPC-attacker reactions as C45.
export function nativeNpcMeleePacket({slot,source,target,reaction,heading,damage,sourceFrame,auxiliary}){
  const bytes=new Uint8Array(0x30),view=new DataView(bytes.buffer);
  view.setUint16(0,0xc45,true);
  view.setUint8(4,slot);
  view.setUint8(6,heading);
  view.setUint16(7,target.id,true);
  view.setInt16(9,source,true);
  [target.x,target.y,target.z,...auxiliary].forEach((component,index)=>view.setFloat32(0xb+4*index,component,true));
  view.setUint16(0x23,reaction,true);
  view.setUint16(0x25,sourceFrame,true);
  view.setInt32(0x27,damage,true);
  view.setInt32(0x2c,target.recoilParameter??0,true);
  return bytes;
}

export function nativeNpcMeleeReceive(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.byteLength!==0x30||view.getUint16(0,true)!==0xc45)return null;
  return {slot:view.getUint8(4),heading:view.getUint8(6),targetId:view.getUint16(7,true),sourceId:view.getInt16(9,true),
    position:[0xb,0xf,0x13].map(offset=>view.getFloat32(offset,true)),
    auxiliary:[0x17,0x1b,0x1f].map(offset=>view.getFloat32(offset,true)),
    reaction:view.getUint16(0x23,true),sourceFrame:view.getUint16(0x25,true),damage:view.getInt32(0x27,true),
    slide:view.getUint8(0x2b)!==0,parameter:view.getInt32(0x2c,true)};
}

// 600be0 selector 46 sends C3E. 5df370 reads the target slot and rewinds its guard.
export function nativeNpcGuardPacket(slot,target,heading,auxiliary){
  const bytes=new Uint8Array(0x25),view=new DataView(bytes.buffer);
  view.setUint16(0,0xc3e,true);
  view.setUint8(4,slot);
  view.setUint16(6,target.id,true);
  view.setUint8(8,heading);
  [target.x,target.y,target.z,...auxiliary].forEach((component,index)=>view.setFloat32(9+4*index,component,true));
  view.setInt32(0x21,target.recoilParameter??0,true);
  return bytes;
}
