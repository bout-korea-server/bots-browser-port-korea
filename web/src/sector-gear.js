// Equipped gear models (mini-bot, gun, aura, wing, shield, shoulder) for the
// Sector body and the 3D previews. Native trace (research/gear-attachment-findings.md):
//
// - 57ae70 walks the 8 gear slots of the sheet (+0xe + slot*4; slot 0 takes the
//   mini coin at +0x4a when it is nonzero). It loads "%s%03d.obj" with model
//   (id % 10000) / 10 and the prefixes mini_, fg_, aura_, wing_, shield_,
//   shoulder_, flag1st_ and flag2nd_.
// - Each gear OBJ carries its own bone tracks. A mesh binds to the gear bone of
//   the same name (strcmp in 57c650 and 470410).
// - 470410 (Sector) and 4a3b50 (preview) draw wing, shield and shoulder on the
//   player bone found by name ("bonewing", "bone_shield", "bone_shoulder") with
//   gearBone(gear frame +0x59c) x playerBone(+0x850 + +0x848) x world.
// - The gun has no own motion: every fg_ mesh rides the first player bone named
//   Bone100, Bone101 or Bone102 at the body frame, gated by sheet slot 1 (+0x12).
// - 57c650 draws the mini-bot (slot 0) and 57cc70 the aura (slot 2) unrotated at
//   the player position (+0x874 plus the 4ad000 follower offset +0x898, which
//   is zero outside the 20-tick launch ease). Both blend SRCALPHA/INVSRCALPHA;
//   the aura also turns z-write off. The browser anchors its stage aura to
//   the surface below that world position.
import {partModelNumber} from './native-inventory-view.js';
import {SETTINGS} from './sector-simulation.js';
import {interpolateTrackMatrix} from './native-animation.js';

export const GEAR_SLOTS=Object.freeze([
  {slot:0,key:'minibot',prefix:'mini_',attach:'world',blend:true,depthWrite:true},
  {slot:1,key:'gun',prefix:'fg_',attach:'bone',bones:['Bone100','Bone101','Bone102'],ownMotion:false},
  {slot:2,key:'efield',prefix:'aura_',attach:'world',blend:true,depthWrite:false},
  {slot:3,key:'wing',prefix:'wing_',attach:'bone',bones:['bonewing'],lowercase:true},
  {slot:4,key:'shield',prefix:'shield_',attach:'bone',bones:['bone_shield'],lowercase:true},
  {slot:5,key:'armpart',prefix:'shoulder_',attach:'bone',bones:['bone_shoulder'],lowercase:true},
  {slot:6,key:'flag1',prefix:'flag1st_',attach:'bone',bones:['bone_flag1'],bothBone:'bone_bothflag1',lowercase:true,ownMotion:true},
  {slot:7,key:'flag2',prefix:'flag2nd_',attach:'bone',bones:['bone_flag2'],bothBone:'bone_bothflag2',lowercase:true,ownMotion:true},
].map(Object.freeze));

// 0x470d75..0x470f17 (Sector) & 0x4a71ca..0x4a7310 (Preview): when a Field-Gun
// (sheet gun != 0) is equipped, bots.exe skips drawing the bot's right forearm/
// hand meshes so the arm does not clip through the attached gun.
export const GUN_HIDDEN_ARM_BONES=Object.freeze({
  hs:Object.freeze(['Bone63','Bone64','Bone65']),
  az:Object.freeze(['Bone10','Bone11']),
  gr:Object.freeze(['Bone30','Bone31']),
});
export function gunHiddenArmBones(stemOrType,gear){
  const hasGun=Array.isArray(gear)?gear.some(g=>g?.slot===1||g?.key==='gun'):Boolean(gear?.gun||gear?.gear?.gun);
  if(!hasGun)return new Set();
  const stem=typeof stemOrType==='number'?(['hs','az','gr'][stemOrType-1]??'hs'):String(stemOrType??'').toLowerCase();
  return new Set(GUN_HIDDEN_ARM_BONES[stem]??[]);
}
export function hasBothFlagsEquipped(gear){
  if(!gear)return false;
  if(Array.isArray(gear)){const slots=new Set(gear.map(g=>g?.slot));return slots.has(6)&&slots.has(7);}
  const g=gear.gear??gear;
  return Boolean(g.flag1&&g.flag2);
}

// Room player record (generateUserPack): 19 dwords, BotClass.getEquipAll order.
// parts 0..2, gear 3..10 (minibot, gun, efield, wing, shield, armpart, flag1, flag2),
// pack 11..16, coin 17..18. Wing run already reads index 6.
const ROOM_GEAR_INDEX={minibot:3,gun:4,efield:5,wing:6,shield:7,armpart:8,flag1:9,flag2:10};
export function roomGearRecord(equipment){
  if(equipment?.gear)return equipment;
  if(!Array.isArray(equipment))return null;
  const gear={};
  for(const [key,index] of Object.entries(ROOM_GEAR_INDEX))gear[key]=equipment[index]??0;
  return {gear,coin:{headCoin:equipment[17]??0,minibotCoin:equipment[18]??0}};
}

const gearStem=(prefix,model)=>prefix+String(model).padStart(3,'0');

// Returns the native model stem alongside the recovered mesh filename.
export function equippedGear(equipment){
  equipment=roomGearRecord(equipment);
  const gear=equipment?.gear;if(!gear)return [];
  const pieces=[];
  for(const def of GEAR_SLOTS){
    let id=gear[def.key]??0;
    if(def.slot===0&&equipment?.coin?.minibotCoin)id=equipment.coin.minibotCoin;
    if(!id)continue;
    const model=partModelNumber(id);
    const stem=gearStem(def.prefix,model);
    pieces.push({slot:def.slot,key:def.key,model,stem,file:gearFile(def.prefix,model)});
  }
  return pieces;
}
export function gearFile(prefix,model){return `gear-${gearStem(prefix,model)}.json`;}
export function gearSlot(key){return GEAR_SLOTS.find(def=>def.key===key)??null;}

export function updateSectorWorldGear(view,x,y,z,floor){
  if(!view)return;
  view.worldGroup.position.set(x,y,z);
  const aura=view.pieces.find(piece=>piece.def.key==='efield');
  if(!aura)return;
  aura.node.visible=Number.isFinite(floor);
  if(aura.node.visible)aura.node.position.y=floor-y;
}

// Player bone that carries a bone-attached piece, in skeleton (track) order.
export function gearAttachBone(def,trackNames,hasBothFlags=false){
  if(def.attach!=='bone')return null;
  const targets=hasBothFlags&&def.bothBone?[def.bothBone]:def.bones;
  for(const name of trackNames){
    const probe=def.lowercase?name.toLowerCase():name;
    if(targets.includes(probe))return name;
  }
  return null;
}

// Gear OBJ frame: the gear clock loops the first authored group (all frames
// when the OBJ declares none). One frame per 33 ms native update.
export function gearFrame(model,tick){
  const lengths=model?.animationHeader?.frameGroupLengths??[];
  const count=lengths[0]>0?lengths[0]:(model?.motion?.frameCount??1);
  return count>0?((Math.trunc(tick)%count)+count)%count:0;
}

export function gearSample(model,tickFloat){
  const lengths=model?.animationHeader?.frameGroupLengths??[];
  const count=lengths[0]>0?lengths[0]:(model?.motion?.frameCount??1);
  if(!(count>0))return {f0:0,f1:0,alpha:0};
  const pos=Number.isFinite(tickFloat)?((tickFloat%count)+count)%count:0;
  const f0=Math.floor(pos+1e-9)%count;
  const f1=(f0+1)%count;
  const alpha=count<=1||f0>pos?0:Math.max(0,Math.min(1,pos-f0));
  return {f0,f1,alpha};
}

// Row-major D3DXMatrixMultiply: out = a(aOffset) x b(bOffset), 16 floats each.
export function multiplyD3D(out,a,aOffset,b,bOffset){
  for(let r=0;r<4;r++)for(let c=0;c<4;c++){
    let sum=0;
    for(let k=0;k<4;k++)sum+=a[aOffset+r*4+k]*b[bOffset+k*4+c];
    out[r*4+c]=sum;
  }
  return out;
}

const IDENTITY=new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
const GEAR_MAT_SCRATCH=new Float32Array(16);
const BODY_MAT_SCRATCH=new Float32Array(16);
// Local matrix (D3D row-major, parent = body node) of one gear mesh.
export function gearMeshMatrix(out,def,gearTrack,gearFrameIndex,boneTrack,bodyFrame){
  if(def.attach==='world')return out.set(gearTrack?gearTrack.subarray(gearFrameIndex*16,gearFrameIndex*16+16):IDENTITY),out;
  if(!boneTrack)return out.set(IDENTITY),out;
  if(def.ownMotion===false||!gearTrack)return out.set(boneTrack.subarray(bodyFrame*16,bodyFrame*16+16)),out;
  return multiplyD3D(out,gearTrack,gearFrameIndex*16,boneTrack,bodyFrame*16);
}

// Decoded gear piece for the views: tracks by gear bone name plus the attach bone.
export function bindGearPiece(def,model,bodyTracks,decode,{hasBothFlags=false,stem}={}){
  const tracks=decode(model.motion);
  const bone=gearAttachBone(def,[...bodyTracks.keys()],hasBothFlags);
  if(def.attach==='bone'&&!bone)return null;
  return {def,model,stem,tracks,bone,boneTrack:bone?bodyTracks.get(bone):null};
}

// Updates every mesh of the bound pieces; meshes carry userData.gearTrack.
export function updateGearMeshes(pieces,bodyFrameOrSample,tick,scratch=new Float32Array(16)){
  const hasBodySample=bodyFrameOrSample&&typeof bodyFrameOrSample==='object';
  const bf0=hasBodySample?bodyFrameOrSample.f0:(bodyFrameOrSample|0);
  const bf1=hasBodySample?bodyFrameOrSample.f1:bf0;
  const bAlpha=hasBodySample?bodyFrameOrSample.alpha:0;
  for(const piece of pieces){
    let gf0,gf1,gAlpha;
    if(piece.wingSample){
      ({f0:gf0,f1:gf1,alpha:gAlpha}=piece.wingSample);
    }else if(piece.wingFrame!==undefined){
      gf0=gf1=piece.wingFrame;gAlpha=0;
    }else{
      ({f0:gf0,f1:gf1,alpha:gAlpha}=gearSample(piece.model,tick));
    }
    for(const mesh of piece.meshes){
      const gt=mesh.userData.gearTrack,bt=piece.boneTrack;
      if(piece.def.attach==='world'){
        if(gt)interpolateTrackMatrix(gt,gf0,gf1,gAlpha,scratch);
        else scratch.set(IDENTITY);
      }else if(!bt){
        scratch.set(IDENTITY);
      }else if(piece.def.ownMotion===false||!gt){
        interpolateTrackMatrix(bt,bf0,bf1,bAlpha,scratch);
      }else{
        interpolateTrackMatrix(gt,gf0,gf1,gAlpha,GEAR_MAT_SCRATCH);
        interpolateTrackMatrix(bt,bf0,bf1,bAlpha,BODY_MAT_SCRATCH);
        multiplyD3D(scratch,GEAR_MAT_SCRATCH,0,BODY_MAT_SCRATCH,0);
      }
      mesh.matrix.fromArray(scratch);mesh.matrixWorldNeedsUpdate=true;
    }
  }
}

// 488b82 advances the wing frame through the OBJ range for the current action.
export function wingEffectEntry(piece,pose,bodyFrame,active,key,dt=1/SETTINGS.updatesPerSecond){
  if(!piece)return null;
  const lengths=piece.model.animationHeader?.frameGroupLengths??[];
  const group=pose.group;
  if(!lengths[group])return null;
  if(piece.wingClip?.group!==group){
    const length=lengths[group];
    const first=lengths.slice(0,group).reduce((sum,value)=>sum+value,0);
    const variant=piece.wingVariant;
    // 57d9d1 indexes the local frame minus the group stride and one; 57db2b uses the local frame.
    const shift=variant===4?0:lengths[0]*group+1;
    const events=variant>=1&&variant<=4?(piece.model.events??[])
      .filter(event=>event.group===group&&event.frame+shift<Math.max(1,length-1))
      .map(event=>({...event,frame:event.frame+shift})):[];
    piece.wingClip={group,first,length,events};
  }
  const {first,length,events}=piece.wingClip;
  const step=dt*SETTINGS.updatesPerSecond;
  const loopEnd=first+Math.max(1,length-1);
  const loopLen=Math.max(1,loopEnd-first);
  if(Math.abs(step-1)<1e-6&&(piece.wingFramePos===undefined||piece.wingFramePos===Math.floor(piece.wingFramePos))){
    const next=(piece.wingFrame??0)+1;
    piece.wingFrame=next<first||next>=first+length-1?first:next;
    piece.wingFramePos=piece.wingFrame;
    piece.wingSample={f0:piece.wingFrame,f1:piece.wingFrame,alpha:0};
  }else{
    const cur=piece.wingFramePos??piece.wingFrame??first;
    let nextPos=(cur<first||cur>=loopEnd)?first:cur+step;
    if(nextPos+1e-9>=loopEnd)nextPos=first+((nextPos-first)%loopLen);
    piece.wingFramePos=nextPos;
    const f0=Math.max(first,Math.min(loopEnd-1,Math.floor(nextPos+1e-9)));
    const f1=f0+1>=loopEnd?first:f0+1;
    const alpha=loopLen<=1||f0>nextPos?0:Math.max(0,Math.min(1,nextPos-f0));
    piece.wingFrame=f0;
    piece.wingSample={f0,f1,alpha};
  }
  const frame=(piece.wingFramePos??piece.wingFrame)-first;
  return {key,stem:piece.stem,active,events,
    pose:{x:pose.x,y:pose.y,z:pose.z,facing:pose.facing,group,frameTime:frame/SETTINGS.updatesPerSecond},
    model:{motion:{groups:{[group]:{first,length}}}},
    boneMatrixAt(name,absoluteFrame){
      const track=piece.tracks.get(name);
      if(!track||absoluteFrame*16+16>track.length)return null;
      return gearMeshMatrix(new Float32Array(16),piece.def,track,absoluteFrame,piece.boneTrack,bodyFrame);
    },
  };
}

// 0x4889f3 + 0x57d440: Mini-Bot (slot 0) uses group 0 cycling across its OBJ
// frame length and emits its authored OBJ events synced to gearFrame.
export function miniBotEffectEntry(piece,playerPose,tick,active=true,key='minibot'){
  if(!piece||piece.def?.slot!==0||!piece.model?.events?.length)return null;
  const lengths=piece.model.animationHeader?.frameGroupLengths??[];
  const count=lengths[0]>0?lengths[0]:(piece.model.motion?.frameCount??1);
  if(count<=0)return null;
  const frame=((tick%count)+count)%count;
  return {
    key,
    stem:piece.stem,
    active,
    serial:0,
    pose:{x:playerPose.x,y:playerPose.y,z:playerPose.z,facing:0,scale:1,group:0,frameTime:frame/SETTINGS.updatesPerSecond},
    model:{motion:{groups:{0:{first:0,length:count}},decoded:piece.tracks}},
  };
}

// 0x57d691..0x57d742: Field-Gun (slot 1) emits authored OBJ group 1 muzzle-flash
// events at player world transform while action group 11 (FIELD_GUN_ACTION) plays.
export function fieldGunEffectEntry(piece,pose,serial=0,active=true,key='fg'){
  if(!piece||piece.def?.key!=='gun'||!piece.model?.events?.length||!pose)return null;
  const lengths=piece.model.animationHeader?.frameGroupLengths??[];
  const first=lengths[0]>0?lengths[0]:13;
  const length=lengths[1]>0?lengths[1]:6;
  const firing=Boolean(active&&pose.group===11);
  if(!firing){
    return {
      key,
      stem:piece.stem,
      active:false,
      serial,
      events:piece.model.events,
      pose:{x:pose.x,y:pose.y,z:pose.z,facing:pose.facing??0,scale:pose.scale??1,group:0,frameTime:0},
      model:{motion:{groups:{0:{first:0,length:1}}}},
    };
  }
  return {
    key,
    stem:piece.stem,
    active:true,
    serial,
    events:piece.model.events,
    pose:{x:pose.x,y:pose.y,z:pose.z,facing:pose.facing??0,scale:pose.scale??1,group:1,frameTime:pose.frameTime??0},
    model:{motion:{groups:{1:{first,length}},decoded:piece.tracks}},
  };
}
