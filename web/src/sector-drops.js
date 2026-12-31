// Sector ground drops (F7). Pure state, no renderer.
//
// 5e73a0 (CDungeonPlay::ReplyGameMonsterDie) builds one 0x4c-byte item record
// per nonzero 2f25 entry and hands it to item object 463a30: active=1, frame
// (seed+i*3) signed-mod 16, type (signed byte), kind (unsigned byte) and the
// dead NPC's current +0x29c position. The supplied server uses kind as a
// rolling box handle; its 3C2B reader
// takes that same pair back as the pickup (Room.useItem -> 232F echo).
//
// Native contact (REA1776-1798): 592720 walks the 100 slots, 4651a0 updates
// each box and calls 4673a0, which tests the record +0x28 position against the
// local player (CharManager +0x874) with 490660:
//   (z-pz)^2 + (x-px)^2 <= (FUN_00495a80(me) + [0x9cc6b0])^2
// 495a80 is the BON body radius and 0x9cc6b0 holds 10.0f; there is no height
// term. A hit marks the box and 592720 sends it by value through vtable
// 0x9d6e10 slot +0x24 (0x9d6e34 -> 0x401050 -> 5e7710, 2b3c).
//
// 462b00 fills only the 27 OBJ rows of g_ItemData (memset 0x1518 first), so a
// type outside them (the supplied server's original 0x56) has no model and
// draws nothing natively. The staged channel therefore announces type 0x12,
// the first box row (pdi_30, a 24-vertex 55x54x55 cube; 5e73a0 flags
// 0x12-0x17/0x23/0x24 at +0xffc10), so the box draws its native model.
import {SETTINGS} from './sector-simulation.js';

export const SECTOR_DROP_BOX_TYPE=0x12;
export const SECTOR_DROP_PICKUP_MARGIN=10;
export const SECTOR_DROP_VOID_Y=-1000;
const SECTOR_DROP_TOSS_STEP=Math.fround(10.4);

// Native 0x5e77b0 jump table (0x5e8837 -> 0x5e87ef) mapping drop type to string.bin ID (color 2).
export const NATIVE_DROP_PICKUP_STRING_IDS=Object.freeze({
  31:270, // 0x10e: energy field
  32:271, // 0x10f: Bot-stract
  33:272, // 0x110: disk
  39:519, // 0x207: green chest
  40:531, // 0x213: blank in shipped US string.bin
  41:545, // 0x221
  42:546, // 0x222
  43:526, // 0x20e: 'S'
  44:525, // 0x20d: 'T'
});
export const NATIVE_DROP_PICKUP_FALLBACK_TEXT=Object.freeze({
  270:'Congratulations!  You have obtained an energy field.',
  271:'Congratulations!  You have obtained Bot-stract.',
  272:'Congratulations!  You have obtained a disk.',
  519:'Congratulations!  You got a green chest!',
  525:"Congratulations!  You got a 'T' !",
  526:"Congratulations!  You got a 'S' !",
});
export function nativeDropPickupNotice(dropType,strings=null){
  const id=NATIVE_DROP_PICKUP_STRING_IDS[dropType&255];
  if(id===undefined)return null;
  const text=strings?.[id]??NATIVE_DROP_PICKUP_FALLBACK_TEXT[id]??null;
  if(!text||text==='blank')return null;
  return text;
}

export function sectorDropKey(kind,type){return `${kind&255}:${type&255}`;}

// 465970 initializes 16 Y rotations. 46531e advances the index by nine
// when 46a320's map-border predicate returns true.
export function sectorDropYaw(frame){
  return Math.fround((frame&15)*Math.PI/8);
}

function launchHeightAt(launchHeights,u){
  const len=launchHeights.length;
  if(u<=0)return launchHeights[0]??0;
  if(u<=len-1){
    const i=Math.floor(u),frac=u-i;
    return frac===0?launchHeights[i]:launchHeights[i]+frac*(launchHeights[i+1]-launchHeights[i]);
  }
  return (launchHeights[len-1]??0)-30*(u-(len-1));
}

export function advanceSectorDrop(item,model,scene,world,dt=1/SETTINGS.updatesPerSecond){
  const [launch,idle]=model.animationHeader.frameGroupLengths;
  const step=dt*SETTINGS.updatesPerSecond;
  const discrete=Math.abs(step-1)<1e-6&&(item.counterPos===undefined||item.counterPos===Math.floor(item.counterPos));
  if(item.group===1){
    if(item.attachedPlatform&&world?.dropDynamicPlatformPosition){
      const moved=world.dropDynamicPlatformPosition(item.attachedPlatform);
      if(moved){item.x=moved.x;item.y=moved.y;item.z=moved.z;}
    }
    if(discrete){
      item.counter=item.counter+1<idle?item.counter+1:0;
      item.counterPos=item.counter;
    }else{
      item.counterPos=((item.counterPos??item.counter??0)+step)%Math.max(1,idle);
      item.counter=Math.floor(item.counterPos+1e-9)%Math.max(1,idle);
    }
    return {voidDespawn:false};
  }
  const previousY=item.y;
  const prevPos=item.counterPos??item.counter??0;
  const next=item.counter+1;
  const nextPos=prevPos+step;
  const proposedY=discrete
    ?Math.fround(item.valFalling?previousY-50:next<launch
      ?previousY+model.launchHeights[next]-model.launchHeights[next-1]:previousY-30)
    :Math.fround(item.valFalling?previousY-50*step
      :previousY+launchHeightAt(model.launchHeights,nextPos)-launchHeightAt(model.launchHeights,prevPos));
  const object=world?.dropObjectContact?.(item.x,item.z,previousY,proposedY);
  if(object?.deflect)item.frame=(item.frame+9)&15;
  const dynPlat=object?.landingY===undefined?world?.dropDynamicPlatformContact?.(item.x,item.z,previousY,proposedY):null;
  // The FLU pass follows OBJ and observes its transition to idle.
  const fluY=!item.valFalling&&proposedY<5?0:proposedY;
  const fluid=object?.landingY===undefined&&dynPlat?.landingY===undefined?world?.dropFluContact?.(item.x,item.z,previousY,fluY):null;
  const landingY=object?.landingY??dynPlat?.landingY??fluid?.landingY;
  if(landingY!==undefined){
    item.y=landingY;
    if(dynPlat?.attachedPlatform)item.attachedPlatform=dynPlat.attachedPlatform;
    item.group=1;
    if(item.counter>=idle){item.counter=0;item.counterPos=0;}
    return {voidDespawn:false};
  }
  if(fluid?.deflect)item.frame=(item.frame+9)&15;
  if(scene){
    const {width,height,tileSize}=scene;
    if(Math.abs(item.x)+10>width*tileSize/2||Math.abs(item.z)+10>height*tileSize/2)item.frame=(item.frame+9)&15;
  }
  // 4651a0 resolves OBJ and FLU contact before it can latch a new VAL fall.
  if(!item.valFalling&&world?.dropValHole?.(item.x,previousY,item.z))item.valFalling=true;
  const y=item.valFalling?Math.fround(previousY-50*step):proposedY;
  const yaw=sectorDropYaw(item.frame);
  const tossStep=discrete?SECTOR_DROP_TOSS_STEP:Math.fround(SECTOR_DROP_TOSS_STEP*step);
  const x=Math.fround(item.x-Math.fround(tossStep*Math.sin(yaw)));
  const z=Math.fround(item.z-Math.fround(tossStep*Math.cos(yaw)));
  const floorY=item.valFalling?-Infinity:world?world.ground(x,z,previousY+8):0;
  const hasFloor=Number.isFinite(floorY);
  if((discrete?next>=launch:nextPos+1e-9>=launch)&&hasFloor&&previousY<=floorY+5&&idle){
    item.group=1;item.counter=0;item.counterPos=0;
    return {voidDespawn:false};
  }
  item.x=x;item.z=z;
  item.y=hasFloor&&y<floorY+5?floorY:y;
  if(!item.valFalling){
    if(discrete){
      if(next<launch){item.counter=next;item.counterPos=next;}
    }else{
      item.counterPos=nextPos;
      if(nextPos+1e-9<launch)item.counter=Math.min(launch-1,Math.floor(nextPos+1e-9));
    }
  }
  return {voidDespawn:item.y<SECTOR_DROP_VOID_Y};
}

export function sectorDropMotionFrame(item,model){
  return (item.group===1?model.animationHeader.frameGroupLengths[0]:0)+item.counter;
}

export function sectorDropMotionSample(item,model){
  const [launch=0,idle=1]=model.animationHeader.frameGroupLengths??[];
  const base=item.group===1?launch:0;
  const len=item.group===1?Math.max(1,idle):Math.max(1,launch);
  const rawPos=Number.isFinite(item.counterPos)?item.counterPos:(item.counter??0);
  const clamped=item.group===1?((rawPos%len)+len)%len:Math.max(0,Math.min(len-1,rawPos));
  const l0=Math.floor(clamped+1e-9)%len;
  const l1=item.group===1?(l0+1)%len:Math.min(len-1,l0+1);
  const alpha=l0===l1||l0>clamped?0:Math.max(0,Math.min(1,clamped-l0));
  return {f0:base+l0,f1:base+l1,alpha};
}

// 466f90 submits the item OBJ's state-local frame and its own emitter slot.
export function sectorDropEffectEntry(item){
  const model=item.model;
  if(!model?.events?.length)return null;
  const {x,y,z,group,counter}=item;
  const pos=Number.isFinite(item.counterPos)&&group===1?item.counterPos:counter;
  return {key:'drop-'+item.key,stem:model.model,model,events:model.events,
    pose:{x,y,z,group,frameTime:pos/SETTINGS.updatesPerSecond,facing:sectorDropYaw(item.frame)}};
}

// Use the OBJ pickup group that 466f90 submits after the contact transition.
export function playSectorDropPickupEffects(timeline,item,model,quality){
  const entry=sectorDropEffectEntry({...item,model,group:2,counter:0});
  if(!entry)return;
  entry.key='pickup-'+item.key+'-'+item.spawnId;
  for(const event of entry.events)if(event.group===2&&event.frame===0)timeline.emit(entry,event,quality);
}

export class SectorDropField{
  constructor({radius=30}={}){this.radius=radius;this.items=new Map();this.announced=new Map();}
  reset(){this.items.clear();this.announced.clear();}
  // drops: session drops ({kind,type,frame,npc,picked}); locate(npc) -> {x,y,z}|null
  announce(drops,locate){
    const added=[];
    for(const drop of drops??[]){
      const key=sectorDropKey(drop.kind,drop.type);
      const spawnId=drop.spawnId??0,previous=this.announced.get(key)??-1;
      if(spawnId<previous)continue;
      if(drop.picked){this.announced.set(key,spawnId);this.items.delete(key);continue;}
      if(spawnId===previous)continue;
      const at=Number.isFinite(drop.spawnX)&&Number.isFinite(drop.spawnY)&&Number.isFinite(drop.spawnZ)
        ?{x:drop.spawnX,y:drop.spawnY,z:drop.spawnZ}
        :locate?.(drop.npc);
      if(!at||![at.x,at.y,at.z].every(Number.isFinite))continue;
      this.announced.set(key,spawnId);
      const item={key,kind:drop.kind&255,type:drop.type&255,spawnId,frame:drop.frame|0,npc:drop.npc,x:at.x,y:at.y,z:at.z,requested:false,group:0,counter:0};
      this.items.set(key,item);added.push(item);
    }
    return added;
  }
  // Boxes the player is touching this tick; each is requested once until released.
  touching(player,bodyRadius=this.radius){
    const reach=bodyRadius+SECTOR_DROP_PICKUP_MARGIN,hits=[];
    for(const item of this.items.values()){
      if(item.requested||item.group!==1)continue;
      const dx=item.x-player.x,dz=item.z-player.z;
      if(dz*dz+dx*dx<=reach*reach){item.requested=true;hits.push(item);}
    }
    return hits;
  }
  // 2f23 acknowledged: the box disappears. A rejected request may retry.
  resolve(key,picked){
    const item=this.items.get(key);if(!item)return null;
    if(picked)this.items.delete(key);else item.requested=false;
    return item;
  }
  remove(key){return this.items.delete(key);}
  get list(){return [...this.items.values()];}
}
