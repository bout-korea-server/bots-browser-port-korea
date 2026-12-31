// Source BON group/frame events and EFF lifetimes. No renderer or wall clock.
import {SETTINGS} from './sector-simulation.js';
import {clipFrame} from './sector-combat.js';

function resolveBoneTrack(model,name){
  if(!name||!model?.motion)return null;
  const decoded=model.motion.decoded?.get(name);
  if(decoded)return decoded;
  const encoded=model.motion.tracks?.[name];
  if(!encoded)return null;
  const bytes=typeof Buffer!=='undefined'
    ?Uint8Array.from(Buffer.from(encoded,'base64'))
    :Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  const track=new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
  if(!model.motion.decoded)model.motion.decoded=new Map();
  model.motion.decoded.set(name,track);
  return track;
}

function jumpLandingEvent(event){
  return [4,5,6,76].includes(event.group)&&event.frame>0&&[4,9].includes(event.effectId);
}

export function effectBoneMatrix(entry,name,frameIndex){
  if(entry.boneMatrixAt)return entry.boneMatrixAt(name,frameIndex);
  const track=resolveBoneTrack(entry.model,name),off=frameIndex*16;
  return track&&off+16<=track.length?track.subarray(off,off+16):null;
}

function worldBoneOrigin(matrix,pose){
  if(!matrix)return null;
  const lx=matrix[12],ly=matrix[13],lz=matrix[14];
  const facing=pose.facing??0,scale=pose.scale??1;
  const c=Math.cos(facing),s=Math.sin(facing);
  return [
    pose.x+(c*lx+s*lz)*scale,
    pose.y+ly*scale,
    pose.z+(-s*lx+c*lz)*scale,
  ];
}

// 487-native-bon-effect-event.c (0x4573d0): capture 5 interpolated world pairs
// [bone (V=1), bone2 (V=0)] across consecutive frames for event.flags[0] ribbons.
export function computeRibbonVertices(entry,event){
  const {model,pose}=entry;
  const clip=model?.motion?.groups?.[event.group];
  if(!clip||!clip.length)return null;
  const currLocal=Math.min(Math.max(0,event.frame),clip.length-1);
  const prevLocal=currLocal>0?currLocal-1:0;
  const nextLocal=currLocal>0?currLocal:Math.min(1,clip.length-1);
  const prevIdx=clip.first+prevLocal,currIdx=clip.first+nextLocal;
  const origin=(name,frame)=>worldBoneOrigin(effectBoneMatrix(entry,name,frame),pose);
  const prevB1=origin(event.bone,prevIdx),prevB2=origin(event.bone2,prevIdx);
  const currB1=origin(event.bone,currIdx),currB2=origin(event.bone2,currIdx);
  if(!prevB1||!prevB2||!currB1||!currB2)return null;
  const sub3=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
  const len3=v=>Math.hypot(v[0],v[1],v[2]);
  const dPrev=sub3(prevB2,prevB1),dCurr=sub3(currB2,currB1);
  const lenPrev=len3(dPrev),lenCurr=len3(dCurr);
  if(lenPrev<=1e-6&&lenCurr<=1e-6)return null;
  const vertices=new Float32Array(30);
  for(let k=0;k<5;k++){
    const t=k/4;
    const p0x=prevB1[0]+(currB1[0]-prevB1[0])*t;
    const p0y=prevB1[1]+(currB1[1]-prevB1[1])*t;
    const p0z=prevB1[2]+(currB1[2]-prevB1[2])*t;
    const r1x=prevB2[0]+(currB2[0]-prevB2[0])*t;
    const r1y=prevB2[1]+(currB2[1]-prevB2[1])*t;
    const r1z=prevB2[2]+(currB2[2]-prevB2[2])*t;
    let dx=r1x-p0x,dy=r1y-p0y,dz=r1z-p0z;
    let mag=Math.hypot(dx,dy,dz);
    if(mag<=1e-6){
      dx=dPrev[0]+(dCurr[0]-dPrev[0])*t;
      dy=dPrev[1]+(dCurr[1]-dPrev[1])*t;
      dz=dPrev[2]+(dCurr[2]-dPrev[2])*t;
      mag=Math.hypot(dx,dy,dz)||1;
    }
    const len=(lenPrev+(lenCurr-lenPrev)*t)/mag;
    const base=k*6;
    vertices[base]=p0x;vertices[base+1]=p0y;vertices[base+2]=p0z;
    vertices[base+3]=p0x+dx*len;vertices[base+4]=p0y+dy*len;vertices[base+5]=p0z+dz*len;
  }
  return vertices;
}

export class SectorEffectTimeline{
  constructor(assets){this.assets=assets;this.reset();}
  reset(){this.time=0;this.nextId=0;this.owners=new Map();this.instances=[];this.history=[];}
  // A world-placed looping effect with no owner actor (ground drop boxes).
  // startFrame offsets the loop, e.g. the 5e73a0 item frame.
  addPersistent(key,effectId,position,startFrame=0){
    const effect=this.assets.effects[effectId];if(!effect)return null;
    this.removePersistent(key);
    const end=Math.max(1,effect.frameCount-1),frame=((startFrame%end)+end)%end;
    const event={index:-1,group:-1,frame:0,effectId,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],flags:[0,0,0,0,0,0,0,0,0],scale:1,linked:false,bone:''};
    const instance={id:++this.nextId,key,serial:0,event,effect,age:frame/SETTINGS.updatesPerSecond,frame,frameFloat:frame,persistent:true,
      captured:{x:position.x,y:position.y,z:position.z,facing:0,scale:1}};
    this.instances.push(instance);return instance;
  }
  removePersistent(key){this.instances=this.instances.filter(i=>!(i.persistent&&i.key===key));}
  removeOwner(key){
    this.owners.delete(key);
    this.instances=this.instances.filter(instance=>instance.key!==key);
  }
  emit(entry,event,quality){
    const {key,serial=0,stem,pose,model}=entry;
    if(quality===2||quality===1&&event.quality)return;
    if(event.linked&&this.instances.some(i=>i.key===key&&i.event.index===event.index&&i.serial===serial))return;
    const effect=this.assets.effects[event.effectId];if(!effect)return;
    let ribbonVertices=null;
    if(event.flags?.[0]){
      ribbonVertices=computeRibbonVertices(entry,event);
      if(!ribbonVertices)return;
    }
    const captured={x:pose.x,y:pose.y,z:pose.z,facing:pose.facing,scale:pose.scale??1};
    const clip=model?.motion?.groups?.[event.group];
    const frame=clip?clip.first+Math.min(Math.max(0,event.frame),Math.max(0,clip.length-1)):0;
    const bone=event.flags[2]&&event.bone&&clip?effectBoneMatrix(entry,event.bone,frame):null;
    this.instances.push({id:++this.nextId,key,serial,event,effect,age:0,captured,bone,ribbonVertices,frame:0,frameFloat:0});
    this.history.push({id:this.nextId,owner:key,stem,effectId:event.effectId,group:pose.group,frame:event.frame,time:this.time});
    if(this.history.length>64)this.history.shift();
  }
  actorContact(entry,quality=0){
    const {model,pose,stem}=entry;
    const clip=model?.motion?.groups?.[pose.group];
    if(!clip)return;
    const frame=clipFrame(model,pose)-clip.first;
    for(const event of this.assets.actors[stem]?.events??[]){
      if(event.group===pose.group&&event.frame===frame&&event.flags[1])this.emit(entry,event,quality);
    }
  }
  playerContact(entry,quality=0){return this.actorContact(entry,quality);}
  guardImpact(entry,quality=0){
    const {model,pose,stem}=entry;
    const clip=model?.motion?.groups?.[pose.group];
    if(!clip)return;
    const frame=clipFrame(model,pose)-clip.first;
    for(const event of this.assets.actors[stem]?.events??[]){
      if(event.group===pose.group&&event.frame===frame&&!event.flags[1])this.emit(entry,event,quality);
    }
  }
  playerLanding(entry,quality=0){
    for(const event of this.assets.actors[entry.stem]?.events??[]){
      if(event.group===entry.pose.group&&jumpLandingEvent(event))this.emit(entry,event,quality);
    }
  }
  step(dt,entries,quality=0){
    this.time+=dt;
    for(const owner of this.owners.values())owner.active=false;
    for(const entry of entries){
      const {key,pose,model,stem,active=true,serial=0}=entry;
      const clip=model.motion.groups[pose.group];if(!clip)continue;
      const looping=[0,1,2,28,31,75].includes(pose.group),tick=Math.floor((pose.frameTime+1e-9)*SETTINGS.updatesPerSecond);
      const frame=looping?tick%clip.length:Math.min(tick,clip.length-1);
      const previous=this.owners.get(key),same=previous&&previous.group===pose.group&&previous.serial===serial;
      const from=same&&frame>=previous.frame?previous.frame:-1;
      const owner={...entry,active,frame,group:pose.group,serial};this.owners.set(key,owner);
      if(!active)continue;
      // 49950b, 482955 and 60ae3b defer hold effects to the guard receive.
      if(pose.group===28&&(key==='player'||/^remote-\d+$/.test(key)||key.startsWith('enemy-')))continue;
      for(const event of entry.events??this.assets.actors[stem]?.events??[]){
        if(event.group!==pose.group||event.frame<=from||event.frame>frame)continue;
        if((key==='player'||key.startsWith('remote-'))&&jumpLandingEvent(event))continue;
        // 491660 only submits the ordinary BON records with +0xcc clear.
        if((key==='player'||key.startsWith('remote-')||key.startsWith('enemy-')||entry.events)&&event.flags[1])continue;
        this.emit(entry,event,quality);
      }
    }
    this.instances=this.instances.filter(instance=>{
      const end=Math.max(1,instance.effect.frameCount-1),owner=this.owners.get(instance.key);
      instance.frameFloat=instance.age*SETTINGS.updatesPerSecond;
      instance.frame=Math.floor((instance.age+1e-9)*SETTINGS.updatesPerSecond);
      if(instance.frame>=end){
        if(instance.persistent||(instance.event.linked&&owner?.active&&owner.group===instance.event.group)){
          instance.age%=end/SETTINGS.updatesPerSecond;
          instance.frameFloat=instance.age*SETTINGS.updatesPerSecond;
          instance.frame%=end;
        }
        else return false;
      }
      instance.age+=dt;return true;
    });
  }
}
