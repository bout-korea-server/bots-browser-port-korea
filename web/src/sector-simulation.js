// Native557 initializes a33ms period; native554 accumulates elapsed periods and
// native512 executes the Sector update that many times. Floor detection and
// spawn rules remain adapted. Player flight uses native536/368 BON heights;
// supported ledge entries use native 0x481d70's late-counter selector.
import {interpolateTrackMatrix} from './native-animation.js';
import {nativeScaledPlayerTravel} from './sector-form-combat.js';
import {nativeRunStopGroup,nativeRunGroup,nativeRunJumpGroup,nativeJumpAttackGroup} from './sector-run-stop.js';
import {nativeActiveSkillAction,nativeSkillInputCode,nativeInputChordStep,nativeRushCancelAction,nativeActiveSkillReady,nativeStartActiveSkillCooldown,ACTIVE_SKILL_GROUPS,ACTIVE_SKILL_SLIDE_GROUPS,ACTIVE_SKILL_FALL_GROUPS,ACTIVE_SKILL_UPPER_GROUPS} from './sector-active-skill.js';
import {FIELD_GUN_ACTION,nativeFieldGunReady} from './sector-field-gun.js';
import {isSectorEmoteGroup} from './sector-emotes.js';
export const SETTINGS=Object.freeze({
  tickMs:33,
  updatesPerSecond:1000/33,
  simulationFps:60,
  simulationTickMs:1000/60,
  simulationStep:1/60,
  gravity:1200,
  jumpSpeed:650,
  stepHeight:8,
  spawn:[-3396,0,-3346],
});
// 497ec8 compares player Y against the float at 9ceb9c.
export const SECTOR_VOID_Y=-1000;
// Visual lava/abyss/water backdrops (e.g. Hacken-Core 0000.oa0 at -181.45, Heatsink -344.1,
// Aquaden Dock -190.2) sit below -100 while all playable decks stay >= -100.
export const MIN_WALKABLE_FLOOR_Y=-100;
export const MAX_WALKABLE_FLOOR_Y=1500;
export const OVERHEAD_CLEARANCE_Y=100;
export function playerJumpAnimation(group){
  return group===4||group===5||group===6||group===11||group===12||group===13||group===76;
}
export function nativeAirborneHoldFrame(motion,group){
  // 48779d leaves +0x848 at its last valid frame when the next frame
  // reaches the clip length. The independent height clock still runs.
  return Math.max(0,(motion?.groups?.[group]?.length??1)-1);
}
// REA536/368: independent counter85c adds authored height differences. At
// the last counter it instead subtracts curve[last-3], on every further update
// until floor collision changes the action. This is not a gravity impulse.
export function nativePlayerHeight(motion,group,counter,currentY){
  const clip=motion.groups[group],tick=Math.min(clip.length-1,counter);
  const curve=i=>motion.frameMovementParameters[clip.first+i];
  return currentY+(tick===clip.length-1?-curve(Math.max(0,tick-3)):curve(tick)-(tick?curve(tick-1):0));
}
function authoredCumulativeHeight(motion,group,u){
  const clip=motion.groups[group],len=clip.length;
  const curve=i=>motion.frameMovementParameters[clip.first+i];
  const tailStep=curve(Math.max(0,len-4));
  const knot=k=>{
    if(k<=0)return 0;
    if(k<len)return curve(k-1);
    return curve(Math.max(0,len-2))-(k-(len-1))*tailStep;
  };
  const i=Math.floor(Math.max(0,u)),frac=Math.max(0,u-i);
  const k0=knot(i);
  return frac===0?k0:k0+frac*(knot(i+1)-k0);
}
export function isLegacyDiscreteDt(dt){
  return Math.abs(dt*SETTINGS.updatesPerSecond-1)<1e-6||Math.abs(dt*30-1)<1e-6;
}
export function authoredStepScale(dt){
  return isLegacyDiscreteDt(dt)?1:dt*SETTINGS.updatesPerSecond;
}
export function nativePlayerHeightStep(motion,group,ageSeconds,dt,currentY){
  if(isLegacyDiscreteDt(dt)){
    return nativePlayerHeight(motion,group,Math.floor((ageSeconds+1e-9)*SETTINGS.updatesPerSecond),currentY);
  }
  const u0=Math.max(0,ageSeconds)*SETTINGS.updatesPerSecond;
  const u1=Math.max(0,ageSeconds+dt)*SETTINGS.updatesPerSecond;
  return currentY+(authoredCumulativeHeight(motion,group,u1)-authoredCumulativeHeight(motion,group,u0));
}
export const DEFAULT_SECTOR_KEYBINDINGS = Object.freeze({
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  attack: 'KeyV',
  jump: 'KeyC',
  defend: 'KeyX',
  trans: 'KeyZ',
  skill1: 'KeyA',
  skill2: 'KeyS',
  skill3: 'KeyD',
});

function resolveSectorKeybindings(overrides = null) {
  const result = { ...DEFAULT_SECTOR_KEYBINDINGS };
  if (overrides && typeof overrides === 'object') {
    for (const [k, v] of Object.entries(overrides)) {
      if (typeof v === 'string' && v.length > 0) {
        result[k] = v;
      }
    }
  }
  return result;
}

// Timestamp input so a slow render frame cannot apply a new key to time before
// it was pressed. Short jump/attack taps survive between simulation ticks.
export class SectorInputTimeline{
  constructor(keybindings=null){
    this.keybindings = resolveSectorKeybindings(keybindings);
    this.clear();
  }
  setKeybindings(keybindings){
    this.keybindings = resolveSectorKeybindings(keybindings);
    this.clear();
  }
  clear(){
    this.events=[];
    this.keys=new Set();
    const dirs = [this.keybindings.up, this.keybindings.down, this.keybindings.left, this.keybindings.right];
    this.runHistory=new Map(dirs.map(code=>[code,{heldTicks:0,presses:0,time:0}]));
  }
  record(code,down,time){this.events.push({code,down,time});}
  sample(time){
    const pressed=new Set(),released=new Set(),pressTimes=new Map();
    while(this.events.length&&this.events[0].time<=time){
      const event=this.events.shift();
      if(event.down){
        if(!this.keys.has(event.code)){
          pressed.add(event.code);
          pressTimes.set(event.code,event.time);
        }
        this.keys.add(event.code);
      }else{this.keys.delete(event.code);released.add(event.code);}
    }
    // Native539/541/543: four independent direction histories. Only an idle
    // key sample expires a history (>300ms); release itself keeps the count.
    // Once a second press qualifies, any movement retains run until idle reset.
    const b = this.keybindings;
    const dirs = [b.up, b.down, b.left, b.right];
    const moving=dirs.some(code=>this.keys.has(code));
    let run=false;
    for(const [code,history]of this.runHistory){
      if(moving&&history.presses>=2){run=true;break;}
      if(this.keys.has(code)){
        // Preserve a release/repress delivered between browser updates. The
        // native poll has the same held/press counters, but can miss such edges.
        if(released.has(code))history.heldTicks=0;
        if(history.heldTicks===0){history.presses=(history.presses+1)&0xffff;history.time=pressTimes.get(code)??time;}
        history.heldTicks++;
      }else if(released.has(code)){
        if(pressed.has(code)&&history.heldTicks===0){history.presses=(history.presses+1)&0xffff;history.time=pressTimes.get(code);}
        history.heldTicks=0;
      }else if(time-history.time>300){history.heldTicks=0;history.presses=0;history.time=0;}
      if(moving&&history.presses>=2){run=true;break;}
    }
    const has=code=>this.keys.has(code),tap=code=>has(code)||pressed.has(code);
    return {
      left:has(b.left),
      right:has(b.right),
      up:has(b.up),
      down:has(b.down),
      jump:tap(b.jump),
      attack:tap(b.attack),
      jumpPressed:pressed.has(b.jump),
      attackPressed:pressed.has(b.attack),
      transform:has(b.trans),
      transformPressed:pressed.has(b.trans),
      guard:has(b.defend),
      run
    };
  }
}
export function decodeBase64Track(encoded){
  if(!encoded)return null;
  const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(encoded):
    typeof Buffer!=='undefined'?Uint8Array.from(Buffer.from(encoded,'base64')):
      Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
  return new Float32Array(bytes.buffer,bytes.byteOffset,bytes.byteLength/4);
}
export function nativeDynamicMapObjectDescriptors(sector,rule){
  // Sector and Base reuse Battle's numeric row IDs. Sector exports omit mode.
  if(rule!==undefined&&rule!==0&&rule!==1)return [];
  if(sector?.mapRecord?.mode!==0)return [];
  if(Array.isArray(sector.dynamicObjects)&&sector.dynamicObjects.length)return sector.dynamicObjects;
  if(sector.id===1)return [{slot:0,mode:0,file:'data--maps--wasteland--train.json',source:'data/maps/wasteland/train.obj'}];
  if(sector.id===3)return [{slot:0,mode:1,file:'data--maps--moongate--elevator.json',source:'data/maps/moongate/elevator.obj'}];
  if(sector.id===6)return [
    {slot:0,mode:2,file:'data--maps--deathvalley--traina.json',source:'data/maps/deathvalley/traina.obj'},
    {slot:1,mode:3,file:'data--maps--deathvalley--trainb.json',source:'data/maps/deathvalley/trainb.obj'},
  ];
  return [];
}
const TRAIN_DECK_BONES=new Set(['bone12','bone13','bone14','bone15']);
const TRAIN_HAZARD_BONES=new Set(['bone09','bone11']);
export function nativeWasteLandTrainHeading(x,z,boneX,boneZ){
  // 4d6560 selects a diagonal from the two signed boundaries for bone09/11.
  const difference=Math.fround((x-z)+Math.fround(boneZ-boneX));
  const sum=Math.fround((x+z)-Math.fround(boneZ+boneX));
  const right=x>boneX, forward=z>boneZ;
  let direction;
  if(difference<0&&sum>=0)direction=right?1:7;
  else if(difference>=0&&sum>0)direction=forward?1:3;
  else if(difference>0&&sum<=0)direction=right?3:5;
  else direction=forward?7:5;
  return (direction+4)&7;
}
export function transformDynamicObjectTracks(tracks,mode,mapOffset=[0,0,0]){
  const [ox=0,oy=0,oz=0]=mapOffset;
  const out=new Map();
  const zBias=mode===2||mode===3?-256:0;
  for(const [boneName,raw]of Object.entries(tracks??{})){
    const src=raw instanceof Float32Array?raw:decodeBase64Track(raw);
    if(!src)continue;
    const copy=new Float32Array(src);
    const lower=boneName.toLowerCase();
    const zeroY=mode===0&&!TRAIN_DECK_BONES.has(lower);
    const addY=mode!==1;
    for(let i=0;i+15<copy.length;i+=16){
      copy[i+12]=Math.fround(copy[i+12]+ox);
      copy[i+13]=zeroY?0:(addY?Math.fround(copy[i+13]+oy):copy[i+13]);
      copy[i+14]=Math.fround(copy[i+14]+oz+zBias);
    }
    out.set(boneName,copy);
  }
  return out;
}
function inverseMatrix3(m){
  const [a,b,c,d,e,f,g,h,i]=[m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10]];
  const A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C;
  if(!Number.isFinite(det)||Math.abs(det)<1e-9)return null;
  return [A/det,-(b*i-c*h)/det,(b*f-c*e)/det,B/det,(a*i-c*g)/det,-(a*f-c*d)/det,C/det,-(a*h-b*g)/det,(a*e-b*d)/det];
}
function dynamicVolumeHit(volume,matrix,x,y,z,radius,previousMatrix=null){
  const points=volume.points;
  if(!points?.length||!volume.planes?.length)return null;
  const pad=radius+5;
  let xMin=Infinity,xMax=-Infinity,zMin=Infinity,zMax=-Infinity;
  for(const p of points){
    const wp=transformPoint(p,matrix);
    if(wp[0]<xMin)xMin=wp[0];if(wp[0]>xMax)xMax=wp[0];
    if(wp[2]<zMin)zMin=wp[2];if(wp[2]>zMax)zMax=wp[2];
  }
  if(x<xMin-pad||x>xMax+pad||z<zMin-pad||z>zMax+pad)return null;
  let lx=x-matrix[12],ly=y-matrix[13],lz=z-matrix[14];
  const inv=inverseMatrix3(matrix);
  if(!inv)return null;
  [lx,ly,lz]=[lx*inv[0]+ly*inv[3]+lz*inv[6],lx*inv[1]+ly*inv[4]+lz*inv[7],lx*inv[2]+ly*inv[5]+lz*inv[8]];
  for(const [a,b,c,d]of volume.planes){
    if(Math.fround(a*lx+b*ly+c*lz+d)>radius)return null;
  }
  const dx=previousMatrix?Math.fround(matrix[12]-previousMatrix[12]):0;
  const dy=previousMatrix?Math.fround(matrix[13]-previousMatrix[13]):0;
  const dz=previousMatrix?Math.fround(matrix[14]-previousMatrix[14]):0;
  return {volume,boneX:matrix[12],boneY:matrix[13],boneZ:matrix[14],dx,dy,dz,xMin,xMax,zMin,zMax};
}
export function transformPoint(point,m){const [x,y,z]=point;return [x*m[0]+y*m[4]+z*m[8]+m[12],x*m[1]+y*m[5]+z*m[9]+m[13],x*m[2]+y*m[6]+z*m[10]+m[14]];}
function localVolumeCoords(volume,x,y,z){
  const [tx,ty,tz]=volume.translation;
  let lx=x-tx,ly=y-ty,lz=z-tz;
  // Rotated map instances (later sectors): test in the resource's local frame.
  const r=volume.inverse;
  if(r)[lx,ly,lz]=[lx*r[0]+ly*r[3]+lz*r[6],lx*r[1]+ly*r[4]+lz*r[7],lx*r[2]+ly*r[5]+lz*r[8]];
  return [lx,ly,lz];
}
export function nativeBulletVolumeHit(volume,previous,next){
  // 0x599d00: kind-0 convex OBJ planes at p0 (dot <= 0 with zero radius/pad),
  // and p1.y <= nativeTop (offset +0x43).
  if(volume?.kind!==0||!Array.isArray(volume.planes)||!volume.planes.length)return false;
  const p0=previous??next;
  if(![p0[0],p0[1],p0[2],next[1]].every(Number.isFinite))return false;
  const [lx,ly,lz]=localVolumeCoords(volume,p0[0],p0[1],p0[2]);
  for(const [a,b,c,d] of volume.planes){
    const distance=Math.fround(a*lx+b*ly+c*lz+d);
    if(!Number.isFinite(distance)||distance>0)return false;
  }
  return next[1]<=(volume.nativeTop??volume.height);
}
export function volumeContact(volume,x,y,z,radius=0){
  if(![x,y,z,radius].every(Number.isFinite)||radius<0)return null;
  [x,y,z]=localVolumeCoords(volume,x,y,z);
  const b=volume.bounds;
  // Native625/626: inclusive X/Z broad phase with an additional5-unit pad;
  // then full plane distances, with no invented epsilon at the radius boundary.
  if(x<b[0]-radius-5||x>b[1]+radius+5||z<b[4]-radius-5||z>b[5]+radius+5)return null;
  const distances=volume.planes.map(([a,b,c,d])=>Math.fround(a*x+b*y+c*z+d));
  if(distances.some(d=>!Number.isFinite(d)||d>radius)||distances.length<2)return null;
  let first=-1,second=-1;
  for(let i=0;i<distances.length;i++)if(first<0||distances[first]<=distances[i])first=i;
  for(let i=0;i<distances.length;i++)if(i!==first&&(second<0||distances[second]<=distances[i]))second=i;
  // Later planes win ties. The native optional response normal is the normalized
  // sum of the nearest two face normals; it is not the single nearest face.
  let normal=volume.planes[first].slice(0,3).map((v,i)=>v+volume.planes[second][i]);
  const m=volume.rotation;
  if(m)normal=[normal[0]*m[0]+normal[1]*m[4]+normal[2]*m[8],normal[0]*m[1]+normal[1]*m[5]+normal[2]*m[9],normal[0]*m[2]+normal[1]*m[6]+normal[2]*m[10]];
  const length=Math.hypot(...normal);
  return {planes:[first,second],distance:distances[first],normal:normal.map(v=>length?v/length:0)};
}
export function containsVolume(volume,x,z,radius=0,y=0){return !!volumeContact(volume,x,y,z,radius);}
function volumeHorizontalDepth(volume,x,y,z){
  const [lx,ly,lz]=localVolumeCoords(volume,x,y,z);
  let max=-Infinity,any=false;
  for(const [a,b,c,d] of volume.planes){
    if(Math.hypot(a,c)<=1e-4)continue;
    any=true;
    const dist=Math.fround(a*lx+b*ly+c*lz+d);
    if(dist>max)max=dist;
  }
  return any?max:null;
}
// FUN_0048e600 (0x48e600): proposed against current. Equal is 0, descending is 2,
// ascending is 1. A NaN comparison fails the first <= and returns 1.
export function nativeVerticalContactMode(currentY,proposedY){
  if(proposedY<=currentY)return currentY<=proposedY?0:2;
  return 1;
}
// 0x48ecf0 commit mode. An ascent stops at the first side contact. For
// descent or equal height, the highest positive top outranks side contacts.
export function nativeObjContact(volumes,x,z,currentY,proposedY,radius){
  if(![x,z,currentY,proposedY,radius].every(Number.isFinite)||radius<0||proposedY<0)return null;
  const mode=nativeVerticalContactMode(currentY,proposedY);
  let contact=null,highest=0;
  for(const volume of volumes){
    if(volume.kind!==0||!(proposedY<=volume.height)||!containsVolume(volume,x,z,radius,currentY))continue;
    if(mode===1)return {type:3,volume};
    if(currentY<volume.height){
      if(highest===0)contact={type:3,volume};
    }else if(volume.height>highest){
      highest=volume.height;
      contact={type:mode===2?1:2,y:highest,volume};
    }
  }
  return contact;
}
// FUN_0048f5e0 (0x48f5e0) commit mode. Kind 2 only, in array order. Containment
// uses the current-height point. The first proposed height inside [0, top]
// classifies and stops. 0x9cd7cc is float 0. Mode 1 stores type 3; mode 2 stores
// type 3 when current is below the top and type 1 otherwise; mode 0 stores type
// 3 at proposed 0 and type 2 above it.
export function nativeFluContact(volumes,x,z,currentY,proposedY,radius){
  if(![x,z,currentY,proposedY,radius].every(Number.isFinite)||radius<0)return null;
  const mode=nativeVerticalContactMode(currentY,proposedY);
  for(const volume of volumes){
    if(volume.kind!==2||!containsVolume(volume,x,z,radius,currentY))continue;
    const height=volume.height;
    if(!(0<=proposedY&&proposedY<=height))continue;
    const type=mode===1?3:mode===2?(currentY<height?3:1):proposedY<=0?3:2;
    return {type,y:height,volume,mode};
  }
  return null;
}
// 0x48ecf0 and 0x48f5e0 query mode use a strict top boundary independently
// of the commit-mode classifier. Containment still uses the current Y.
function nativeMapVolumeQuery(volumes,kind,x,z,currentY,proposedY,radius){
  if(![x,z,currentY,proposedY,radius].every(Number.isFinite)||radius<0||proposedY<0)return 0;
  for(const volume of volumes){
    if(volume.kind===kind&&proposedY<volume.height&&containsVolume(volume,x,z,radius,currentY))return 1;
  }
  return 0;
}
export function nativeObjQuery(volumes,x,z,currentY,proposedY,radius){
  return nativeMapVolumeQuery(volumes,0,x,z,currentY,proposedY,radius);
}
export function nativeFluQuery(volumes,x,z,currentY,proposedY,radius){
  return nativeMapVolumeQuery(volumes,2,x,z,currentY,proposedY,radius);
}
// FUN_0046c5a0 writes these eight angles into DAT_00b35400 with FUN_006274c3,
// which the UI trace identifies as D3DXMatrixRotationY. Little-endian bits.
const NATIVE_FACING_YAW_BITS=[0,0x3f490fdb,0x3fc90fdb,0x4016cbe4,0x40490fdb,0x407b53d2,0x4096cbe4,0x40afede0];
const nativeYawView=new DataView(new ArrayBuffer(4));
export const NATIVE_FACING_YAW=Object.freeze(NATIVE_FACING_YAW_BITS.map(bits=>{
  nativeYawView.setUint32(0,bits,true);
  return nativeYawView.getFloat32(0,true);
}));
// +0x854 selects one of those matrices. Live facing is atan2(-dx,-dz), the same
// yaw, so the stored octant is the nearest k*π/4. Keyboard headings land on it.
export function nativeFacingOctant(facing){
  if(!Number.isFinite(facing))return null;
  return ((Math.round(facing/(Math.PI/4))%8)+8)%8;
}
// FUN_005d9670, sector vtable +0x30 (0x9d6d7c → thunk 0x4016cc). Assembly
// 0x5d96a0 adds 4 to +0x854, then applies the signed 8-residue. Actions
// 0x11/0x12/0x13 store that EAX as the side-step heading.
export function nativeReversedOctant(octant){
  if(!Number.isInteger(octant)||octant<0||octant>7)return null;
  let index=(octant+4)&0x80000007;
  if(index<0)index=((index-1)|0xfffffff8)+1;
  return index;
}
// D3DXVec3TransformCoord of (0,0,-step) by that RotationY matrix:
// x' = -step*sin(angle), z' = -step*cos(angle). The final stores are float32.
export function nativeYawOffset(octant,step){
  if(!Number.isInteger(octant)||octant<0||octant>7||!Number.isFinite(step))return null;
  const angle=NATIVE_FACING_YAW[octant],distance=Math.fround(step);
  const axis=value=>{const stored=Math.fround(value);return stored===0?0:stored;};
  return {x:axis(-distance*Math.sin(angle)),z:axis(-distance*Math.cos(angle))};
}
// FUN_004836e0 param_2==0. Probe heading+1, then heading-1, wrapped into
// 0..7. The default heading is +0x854. Actions 0x11/0x12/0x13 pass the
// reversed octant from FUN_005d9670 instead. Query proposed height is 0:
// EAX 0 is a free side and the first one wins. Both blocked leaves the
// lateral offset at zero. The caller still copies +0x90c onto Y.
export function nativeFluSideStep(volumes,x,y,z,facing,step,radius,headingOctant=undefined){
  if(![x,y,z,step,radius].every(Number.isFinite)||radius<0)return null;
  const origin=headingOctant===undefined?nativeFacingOctant(facing):headingOctant;
  if(!Number.isInteger(origin)||origin<0||origin>7)return null;
  for(const delta of [1,-1]){
    let octant=origin+delta;
    if(octant>7)octant-=8;
    if(octant<0)octant+=8;
    const offset=nativeYawOffset(octant,step);
    if(nativeFluQuery(volumes,x+offset.x,z+offset.z,y,0,radius)===0)return {dx:offset.x,dz:offset.z,octant,blocked:false};
  }
  return {dx:0,dz:0,octant:null,blocked:true};
}
// FUN_00491240(player, 0, 0), assembly 0x491306 / 0x49132f / 0x491358.
// Each store is float32(matrixTranslation + anchor). The 16-float block is
// copied to EBP-0x44 and elements 12, 13, and 14 are those translation
// floats. param_3 replaces anchor Y with +0x90c before the add; the type-3
// caller passes 0, so omit proposedY. param_2 calls thunk 0x40283d and is
// not this path. The matrix source is the pair of calls at 0x4046ec and
// 0x403648. REA1612/1613: those thunks are JMP 0x461690 and JMP 0x491410.
// REA1614: 0x461690 returns [ECX + 0x15c] with ECX = DAT_00bc1e40 (plain RET).
// REA1615: 0x491410 (RET 0x8) copies 16 dwords from
// [[obj + 0x122] + slot*0x44 + 0x40] + [obj + 0x104]*0x40, slot = player
// +0x5f4. Here `records[slot].matrices` is that 0x40-stride frame array and
// `frame` is obj +0x104. FUN_004b2370 creates obj only for modes 0/1 on map
// numbers 1, 3 and 6, so Sector mode (2) never supplies one.
export function nativeAttachedObjectMatrix(object,slot){
  if(!object||!Number.isInteger(slot)||slot<0||!Number.isInteger(object.frame)||object.frame<0)return null;
  const matrices=object.records?.[slot]?.matrices;
  const base=object.frame*16;
  if(!matrices||base+16>matrices.length)return null;
  return Float32Array.from(matrices.slice(base,base+16));
}
export function nativeExternalControlTranslation(control){
  if(!control)return null;
  if(control.translation)return control.translation;
  const matrix=nativeAttachedObjectMatrix(control.object,control.slot);
  return matrix?{x:matrix[12],y:matrix[13],z:matrix[14]}:null;
}
export function nativeExternalControlPosition(anchor,translation,proposedY=undefined){
  if(!anchor||!translation)return null;
  const parts=[anchor.x,anchor.y,anchor.z,translation.x,translation.y,translation.z];
  if(proposedY!==undefined)parts.push(proposedY);
  if(!parts.every(Number.isFinite))return null;
  const anchorY=proposedY===undefined?Math.fround(anchor.y):Math.fround(proposedY);
  const axis=(offset,base)=>Math.fround(Math.fround(offset)+Math.fround(base));
  return {x:axis(translation.x,anchor.x),y:axis(translation.y,anchorY),z:axis(translation.z,anchor.z)};
}
function inverseRotation(m){
  // Row-vector convention of transformPoint: world = local * M (upper 3x3).
  const [a,b,c,d,e,f,g,h,i]=[m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10]];
  const A=e*i-f*h,B=-(d*i-f*g),C=d*h-e*g,det=a*A+b*B+c*C;
  if(!Number.isFinite(det)||Math.abs(det)<1e-9)throw Error('Unsupported collision instance transform');
  return [A/det,-(b*i-c*h)/det,(b*f-c*e)/det,B/det,(a*i-c*g)/det,-(a*f-c*d)/det,C/det,-(a*h-b*g)/det,(a*e-b*d)/det];
}
const isTranslation=m=>m.every((v,i)=>i>=12||Math.abs(v-([0,5,10].includes(i)?1:0))<1e-6);
export function nativeMonsterCellIndex({width,height,tileSize},x,z){
  // 4c4740 truncates coordinates before the signed integer divisions.
  const row=Math.trunc(Math.trunc(height*tileSize/2-Math.trunc(z))/tileSize)+1;
  const column=Math.trunc(Math.trunc(Math.trunc(x)-width*tileSize/2)/tileSize)-1;
  const cell=row*width+column;
  return cell>=0&&cell<width*height?cell:-1;
}
export function nativeMonsterValSupport(volumes,x,y,z){
  // 610ba0 uses world XZ bounds padded by five, then strictly positive
  // signed distances from every plane of the selected VAL reference.
  return volumes.some(volume=>{
    const [minX,maxX,minZ,maxZ]=volume.worldXZ;
    if(x<minX-5||x>maxX+5||z<minZ-5||z>maxZ+5)return false;
    const [lx,ly,lz]=localVolumeCoords(volume,x,y,z);
    return volume.planes.length>0&&volume.planes.every(([a,b,c,d])=>Math.fround(a*lx+b*ly+c*lz+d)>0);
  });
}
export function nativeCameraObjectVolumes(scene,cells,objects,inView,kind=0){
  const {width,height,tileSize,grid}=scene,stride=width+1;
  const selected=new Set();
  const point=index=>[(index%stride)*tileSize-Math.trunc(width*tileSize/2),0,
    Math.trunc(height*tileSize/2)-Math.trunc(index/stride)*tileSize];
  function visit(a,b,c,d){
    const first=point(a),last=point(d);
    const leaf=b-a<=1||c-a<=stride;
    const center=a===0&&d===stride*stride-1?[0,0,0]:[(first[0]+last[0])/2,0,(first[2]+last[2])/2];
    const radius=leaf?0:Math.fround(Math.hypot(last[0]-first[0],last[2]-first[2])/2);
    if(!inView(center,radius))return;
    if(leaf){
      if(b-a>1||c-a>stride)return;
      const cell=Math.trunc(a/stride)*width+a%stride,offset=cell*grid.stride+19+kind*2;
      if(cell>=width*height)return;
      const id=cells[offset]|cells[offset+1]<<8;
      if(objects.has(id))selected.add(id);
      return;
    }
    const ab=Math.trunc((a+b)/2),ac=Math.trunc((a+c)/2),bd=Math.trunc((b+d)/2);
    const cd=Math.trunc((c+d)/2),mid=Math.trunc((a+b+c+d)/4);
    visit(a,ab,ac,mid);
    visit(ab,b,mid,bd);
    visit(ac,mid,c,cd);
    visit(mid,bd,cd,d);
  }
  visit(0,width,width*stride,width*stride+width);
  const ordered=[...selected].map(id=>objects.get(id));
  if(kind===2)return ordered.flat();
  for(let i=0;i<ordered.length;i++)for(let j=i+1;j<ordered.length;j++){
    if(ordered[i].length&&ordered[j].length&&ordered[i][0].nativeTop>ordered[j][0].nativeTop){
      [ordered[i],ordered[j]]=[ordered[j],ordered[i]];
    }
  }
  return ordered.flat();
}
// FUN_004b5d50 (0x4b6fde..0x4b71a0): each kind-0 OBJ resource sorts its
// 0x4f-byte collision volume array in ascending order of authored height (+0x43)
// immediately after reading it from disk. Kind-1 (VAL) and kind-2 (FLU) keep
// their file order.
export function sortNativeObjVolumes(volumes){
  const ordered=Array.isArray(volumes)?[...volumes]:[];
  for(let i=0;i<ordered.length-1;i++){
    for(let j=i+1;j<ordered.length;j++){
      if(ordered[j].height<ordered[i].height){
        [ordered[i],ordered[j]]=[ordered[j],ordered[i]];
      }
    }
  }
  return ordered;
}
// geometry: one OBJ export (applied to the first kind0 instance, as Training
// Camp's single map object) or an array indexed by kind0 resource, in which
// case every kind0 instance draws/collides with its own resource and matrix.
export function makeWorld(sector,geometry,valGeometry=[],dynamicModels=null,fluidGeometry=null){
  let sectorBounds=null;
  const instance=sector.scene.instances.find(i=>i.kind===0);
  if(!instance)throw Error('Missing original map transform');
  const isHolodeck=Boolean(sector&&(sector.mapRecord?.folder==='glasscastle'||sector.folder==='glasscastle'||(sector.mapRecord?.mode===0&&sector.id===5)));
  const isKinbelt=Boolean(sector&&(sector.mapRecord?.folder==='kinbelt'||sector.folder==='kinbelt'||(sector.mapRecord?.mode===0&&sector.id===7)));
  const isRingOfFighter=Boolean(sector&&(sector.mapRecord?.folder==='ringoffighter'||sector.folder==='ringoffighter'||(sector.mapRecord?.mode===0&&sector.id===0)));
  const conveyor=isKinbelt&&geometry?.[0]?.motion
    ?{direction:0,frame:0,framePos:0,_syncFrame:0,switchGroup:0,switchFrame:0,switchFramePos:0,_syncSwitchFrame:0,switches:[]} : null;
  const pushableConfigs=new Map((sector?.pushableObjects??[]).map(cfg=>[cfg.objId,cfg]));
  const volumes=[],valVolumes=new Map(),objVolumes=new Map(),fluVolumes=new Map(),holodeckTiles=[],holodeckTileByInstance=new Map();
  const initialVolumes={0:[],2:[]};
  let holodeckBounds=null;
  const pushableObjects=[],pushableByInstance=new Map(),staticBlockerBoxes=[];
  const grid=sector.scene.grid;
  const cells=grid&&Uint8Array.from(grid.hex.match(/../g)??[],byte=>parseInt(byte,16));
  for(const [instanceIndex,placed] of sector.scene.instances.entries()){
    const m=placed.matrix;
    const resource=sector.scene.resources.filter(r=>r.kind===placed.kind)[placed.resource];
    if(!resource)throw Error('Missing collision resource');
    const isPushable=placed.kind===0&&pushableConfigs.has(placed.resource);
    const rotated=!isTranslation(m);
    const inverse=rotated?inverseRotation(m):null;
    const references=[];
    const sourceVolumes=placed.kind===0?sortNativeObjVolumes(resource.decoded.volumes):resource.decoded.volumes;
    for(const v of sourceVolumes){
      const bounds=[0,1,2].flatMap(axis=>[Math.min(...v.points.map(p=>p[axis])),Math.max(...v.points.map(p=>p[axis]))]);
      const minY=rotated?Math.min(...v.points.map(p=>transformPoint(p,m)[1])):(bounds[2]+m[13]);
      const volume={...v,kind:placed.kind,translation:m.slice(12,15),bounds,minY,nativeTop:v.height,height:v.height+m[13],...(rotated?{inverse,rotation:m.slice(0,12)}:{})};
      if(placed.kind===1||placed.kind===2){
        const points=v.points.map(point=>transformPoint(point,m));
        volume.worldXZ=[0,2].flatMap(axis=>[Math.min(...points.map(p=>p[axis])),Math.max(...points.map(p=>p[axis]))]);
      }
      references.push(volume);
      initialVolumes[placed.kind]?.push(volume);
      if(!(isHolodeck&&placed.kind===0&&instanceIndex>=1))volumes.push(volume);
      if(pushableConfigs.size>0&&!isPushable&&((placed.kind===0&&volume.height>0)||(placed.kind===2&&volume.height>50))){
        const pts=v.points.map(pt=>transformPoint(pt,m));
        if(pts.length){
          staticBlockerBoxes.push({
            minX:Math.min(...pts.map(p=>p[0])),
            maxX:Math.max(...pts.map(p=>p[0])),
            minZ:Math.min(...pts.map(p=>p[2])),
            maxZ:Math.max(...pts.map(p=>p[2])),
          });
        }
      }
    }
    if(conveyor&&placed.kind===0&&[2,3].includes(placed.resource))
      conveyor.switches.push({instanceIndex,resource:placed.resource,volumes:references});
    if(isPushable){
      const cfg=pushableConfigs.get(placed.resource);
      const pts=resource.decoded.volumes.flatMap(v=>v.points.map(pt=>transformPoint(pt,m)));
      const wMinX=pts.length?Math.min(...pts.map(p=>p[0])):m[12]-50;
      const wMaxX=pts.length?Math.max(...pts.map(p=>p[0])):m[12]+50;
      const wMinZ=pts.length?Math.min(...pts.map(p=>p[2])):m[14]-50;
      const wMaxZ=pts.length?Math.max(...pts.map(p=>p[2])):m[14]+50;
      const obj={
        instanceIndex,
        id:placed.id??instanceIndex,
        objId:placed.resource,
        cfg,
        baseMatrix:Float32Array.from(m),
        matrix:Float32Array.from(m),
        volumes:references,
        baseX:m[12],baseY:m[13],baseZ:m[14],
        x:m[12],y:m[13],z:m[14],
        dx:0,dz:0,
        offsetCenterX:(wMinX+wMaxX)/2-m[12],
        offsetCenterZ:(wMinZ+wMaxZ)/2-m[14],
        halfX:Math.max(10,(wMaxX-wMinX)/2),
        halfZ:Math.max(10,(wMaxZ-wMinZ)/2),
        maxY:references.length?Math.max(...references.map(v=>v.nativeTop??v.height)):100,
        dirX:0,dirZ:0,speed:0,
      };
      pushableObjects.push(obj);
      pushableByInstance.set(instanceIndex,obj);
      continue;
    }
    if(isHolodeck&&placed.kind===0&&instanceIndex>=1){
      const tile={instanceIndex,id:placed.id??instanceIndex,initialResource:placed.resource,resource:placed.resource,animGroup:0,animFrame:0,animFramePos:0,volumes:references};
      holodeckTiles.push(tile);
      holodeckTileByInstance.set(instanceIndex,tile);
      for(const v of references){
        const vxMin=v.bounds[0]+v.translation[0],vxMax=v.bounds[1]+v.translation[0];
        const vzMin=v.bounds[4]+v.translation[2],vzMax=v.bounds[5]+v.translation[2];
        if(!holodeckBounds)holodeckBounds={minX:vxMin,maxX:vxMax,minZ:vzMin,maxZ:vzMax};
        else{
          if(vxMin<holodeckBounds.minX)holodeckBounds.minX=vxMin;
          if(vxMax>holodeckBounds.maxX)holodeckBounds.maxX=vxMax;
          if(vzMin<holodeckBounds.minZ)holodeckBounds.minZ=vzMin;
          if(vzMax>holodeckBounds.maxZ)holodeckBounds.maxZ=vzMax;
        }
      }
      continue;
    }
    if(placed.kind===0)objVolumes.set(placed.id,references);
    if(placed.kind===1)valVolumes.set(placed.id,references);
    if(placed.kind===2)fluVolumes.set(placed.id,references);
  }
  const staticObjVolumes=[...objVolumes.values()].flat();
  let projectileVolumes=[...staticObjVolumes],dropFluVolumes=[...fluVolumes.values()].flat();
  function updateProjectileVolumes(inView){
    if(!sector.mapRecord?.cameraObjectSelection||!cells)return;
    projectileVolumes=nativeCameraObjectVolumes(sector.scene,cells,objVolumes,inView);
    if(fluVolumes.size)dropFluVolumes=nativeCameraObjectVolumes(sector.scene,cells,fluVolumes,inView,2);
  }
  function monsterValCell(x,z){
    if(!cells)return [];
    const index=nativeMonsterCellIndex(sector.scene,x,z);
    if(index<0)return [];
    const offset=index*grid.stride+21;
    return valVolumes.get(cells[offset]|cells[offset+1]<<8)??[];
  }
  function playerValHole(x,y,z){
    // Native FUN_00496cf0(valInstId, slot): world XZ AABB padded by 5.0, then
    // every plane of the cell's VAL volume must satisfy dot(plane, pos) >= 0.0.
    return monsterValCell(x,z).some(volume=>{
      const [minX,maxX,minZ,maxZ]=volume.worldXZ;
      if(x<minX-5||x>maxX+5||z<minZ-5||z>maxZ+5)return false;
      const [lx,ly,lz]=localVolumeCoords(volume,x,y,z);
      return volume.planes.length>0&&volume.planes.every(([a,b,c,d])=>Math.fround(a*lx+b*ly+c*lz+d)>=0);
    });
  }
  function isHolodeckVoidAt(x,z){
    // Native FUN_0058a270 (0x58a920..0x58aa49): loops tile instances with
    // FUN_004cfa30(..., radius = 0.0f); last matched tile determines whether
    // the spot is an open hole (res === 6 || (res === 5 && animGroup >= 1)).
    if(!isHolodeck)return false;
    let matched=null;
    for(const tile of holodeckTiles){
      if(tile.volumes.some(v=>containsVolume(v,x,z,0,0)))matched=tile;
    }
    if(matched)return matched.resource===6||(matched.resource===5&&matched.animGroup>=1);
    // Inside the 84-tile Holodeck bounding box, any gap not inside a res=6 or
    // shattered res=5 tile is a yellow hex or glass-to-yellow seam (solid y=0).
    // Outside the outer ring of res=6 tiles is void.
    if(holodeckBounds&&(x<holodeckBounds.minX||x>holodeckBounds.maxX||z<holodeckBounds.minZ||z>holodeckBounds.maxZ))return true;
    return false;
  }
  function isNativeVoidHole(x,y,z){
    if(isHolodeck)return isHolodeckVoidAt(x,z);
    // Native FUN_0058a270 (0x58a4b0..0x58a51f): Xchange (kinbelt) explicit pit bounds.
    if(isKinbelt&&(x<-1200||x>1000)&&z>-1550)return true;
    if(cells&&valVolumes.size>0)return playerValHole(x,y,z);
    return false;
  }
  function dropValHole(x,y,z){
    // 467fc0 tests the selected VAL reference at the item's current origin.
    return monsterValCell(x,z).some(volume=>{
      const [minX,maxX,minZ,maxZ]=volume.worldXZ;
      if(x<minX-500||x>maxX+500||z<minZ-500||z>maxZ+500)return false;
      const [lx,ly,lz]=localVolumeCoords(volume,x,y,z);
      return volume.planes.length>0&&volume.planes.every(([a,b,c,d])=>Math.fround(a*lx+b*ly+c*lz+d)>30);
    });
  }
  function ringRopeContact(x,y,z,radius=0){
    if(!isRingOfFighter)return null;
    for(const volume of volumes){
      if(volume.kind===0&&isVolumeBlockingAtHeight(volume,y,false)&&containsVolume(volume,x,z,radius,y))return volume;
    }
    return null;
  }
  function dropDynamicPlatformContact(x,z,previousY,proposedY){
    if(!dynamicObjects.length)return null;
    const probeR=10;
    for(const obj of dynamicObjects){
      syncDynamicFrames(obj);
      const curPos=obj.framePos??obj.frame;
      if(obj.mode===0){
        for(const vol of obj.volumes){
          if(TRAIN_HAZARD_BONES.has(vol.boneLower))continue;
          const m=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
          const top=vol.height;
          if(proposedY<previousY&&previousY>top&&proposedY<=top&&dynamicVolumeHit(vol,m,x,Math.min(previousY,top*0.5),z,probeR)){
            return {
              landingY:top,
              attachedPlatform:{
                slot:obj.slot,
                boneLower:vol.boneLower,
                anchorX:Math.fround(x-m[12]),
                anchorZ:Math.fround(z-m[14]),
                y:top,
              },
            };
          }
        }
      }else if(obj.mode===1){
        for(const state of dynamicMode1Bones(obj)){
          const top=state.platformY;
          if(x<state.xMin-probeR||x>state.xMax+probeR||z<state.zMin-probeR||z>state.zMax+probeR)continue;
          const bandLow=Math.min(state.platformY,state.prevPlatformY);
          if(proposedY<previousY&&(previousY>=bandLow-5)&&proposedY<=top){
            return {
              landingY:top,
              attachedPlatform:{
                slot:obj.slot,
                boneLower:state.boneLower,
                anchorX:Math.fround(x-state.boneX),
                anchorZ:Math.fround(z-state.boneZ),
                y:top,
              },
            };
          }
        }
      }
    }
    return null;
  }
  function dropDynamicPlatformPosition(attached){
    if(!attached||!dynamicObjects.length)return null;
    const obj=dynamicObjects.find(entry=>entry.slot===attached.slot);
    if(!obj)return null;
    syncDynamicFrames(obj);
    const curPos=obj.framePos??obj.frame;
    if(obj.mode===0){
      const vol=obj.volumes.find(v=>v.boneLower===attached.boneLower&&!TRAIN_HAZARD_BONES.has(v.boneLower));
      if(!vol)return null;
      const m=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
      return {
        x:Math.fround(attached.anchorX+m[12]),
        y:attached.y,
        z:Math.fround(attached.anchorZ+m[14]),
      };
    }
    if(obj.mode===1){
      const state=dynamicMode1BoneBounds(obj,attached.boneLower,curPos);
      if(!state)return null;
      return {
        x:Math.fround(attached.anchorX+state.boneX),
        y:state.platformY,
        z:Math.fround(attached.anchorZ+state.boneZ),
      };
    }
    return null;
  }
  function dropObjectContact(x,z,previousY,proposedY){
    // 467500 uses the current origin, a 10-unit plane threshold, and authored top.
    for(const volume of projectileVolumes){
      const top=volume.nativeTop;
      if(proposedY<0||proposedY>=top||!containsVolume(volume,x,z,10,previousY))continue;
      if(proposedY<previousY&&previousY>top)return {landingY:top};
      if(proposedY!==previousY||proposedY>0)return {deflect:true};
    }
    return null;
  }
  function dropFluContact(x,z,previousY,proposedY){
    // 4685f0 uses the authored top and the current point for its plane tests.
    if(proposedY<0)return null;
    for(const volume of dropFluVolumes){
      const top=volume.nativeTop;
      if(proposedY>=top)continue;
      const [minX,maxX,minZ,maxZ]=volume.worldXZ;
      if(x<minX-500||x>maxX+500||z<minZ-500||z>maxZ+500)continue;
      const [lx,ly,lz]=localVolumeCoords(volume,x,previousY,z);
      if(volume.planes.some(([a,b,c,d])=>Math.fround(a*lx+b*ly+c*lz+d)>10))continue;
      if(proposedY<previousY&&previousY>top)return {landingY:top};
      return proposedY===0&&previousY===0?null:{deflect:true};
    }
    return null;
  }
  function monsterInitialFloor(x,y,z,radius,field66){
    if(field66!==0)return 0;
    for(const volume of volumes){
      if(volume.kind===0&&y<=volume.nativeTop&&containsVolume(volume,x,z,radius,y))return Math.fround(volume.nativeTop+2.5);
    }
    return 0;
  }
  const placedGeometry=Array.isArray(geometry)
    ?sector.scene.instances.flatMap((i,instanceIndex)=>{
      if(i.kind!==0||!geometry[i.resource])return [];
      if(isHolodeck&&i.resource===6)return [];
      if(pushableByInstance.has(instanceIndex))return [];
      return [{geometry:geometry[i.resource],matrix:i.matrix,holodeckInstanceIndex:isHolodeck&&instanceIndex>=1?instanceIndex:undefined}];
    })
    :[{geometry,matrix:instance.matrix}];
  // Kind1 VAL instances with render meshes are the tiled cell floors (Micro):
  // the cell's u16 at 21 names the kind1 instance (4bc970). Their triangles
  // support the floor like the kind0 meshes.
  for(const placed of sector.scene.instances)if(placed.kind===1&&valGeometry?.[placed.resource])placedGeometry.push({geometry:valGeometry[placed.resource],matrix:placed.matrix});
  if(fluidGeometry&&!placedGeometry.some(entry=>entry.geometry?.meshes?.length)){
    for(const placed of sector.scene.instances)if(placed.kind===2&&fluidGeometry?.[placed.resource])placedGeometry.push({geometry:fluidGeometry[placed.resource],matrix:placed.matrix});
  }
  const buckets=new Map(),bucketSize=128,triangles=[];
  const add=(x,z,t)=>{const key=`${x},${z}`;if(!buckets.has(key))buckets.set(key,[]);buckets.get(key).push(t);};
  for(const {geometry:model,matrix,holodeckInstanceIndex}of placedGeometry){
    const boneMap=model.boneTransforms?new Map(Object.entries(model.boneTransforms).map(([k,v])=>[k.toLowerCase(),v])):null;
    for(const mesh of model.meshes){
      const bm=boneMap?.get((mesh.name??'').toLowerCase());
      const p=mesh.positions,points=Array.from({length:p.length/3},(_,i)=>{
        const local=p.slice(i*3,i*3+3);
        return transformPoint(bm?transformPoint(local,bm):local,matrix);
      });
    for(let i=0;i<mesh.indices.length;i+=3){
      const [a,b,c]=mesh.indices.slice(i,i+3).map(n=>points[n]);
      const det=(b[2]-c[2])*(a[0]-c[0])+(c[0]-b[0])*(a[2]-c[2]);
      const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
      const ny=uz*vx-ux*vz,normal=Math.hypot(uy*vz-uz*vy,ny,ux*vy-uy*vx);
      if(Math.abs(det)<1e-6||Math.abs(ny)/normal<.7||Math.max(a[1],b[1],c[1])<MIN_WALKABLE_FLOOR_Y||Math.max(a[1],b[1],c[1])>MAX_WALKABLE_FLOOR_Y)continue;
      const t={a,b,c,det,...(holodeckInstanceIndex!==undefined?{holodeckInstanceIndex}:{})};triangles.push(t);
      for(let x=Math.floor(Math.min(a[0],b[0],c[0])/bucketSize);x<=Math.floor(Math.max(a[0],b[0],c[0])/bucketSize);x++)
        for(let z=Math.floor(Math.min(a[2],b[2],c[2])/bucketSize);z<=Math.floor(Math.max(a[2],b[2],c[2])/bucketSize);z++)add(x,z,t);
    }
  }
  }
  // When most authored markers still have no floor triangle (no VAL floor
  // supplied), a flat y=0 floor stands in wherever no triangle exists.
  let fallbackFloor=null;
  const hasHeatCoreDoorwaySeams=['planet05_dun01','planet_elite02'].includes(sector.mapRecord?.folder);
  const usesDmEliteBaseFloor=sector.mapRecord?.folder==='planet_elite01';
  function ground(x,z,ceiling=Infinity){
    const y=objectGround(x,z,ceiling);
    if(y!==-Infinity)return y;
    // Doorway seam trim plates (e.g. HeatCORE 0000.oc0 at Y=+0.1 above Y=-19 floors)
    // bridge room/corridor seams where only the trim sits above stepHeight.
    if(hasHeatCoreDoorwaySeams&&ceiling>=-30&&ceiling<=SETTINGS.stepHeight){
      const trimY=objectGround(x,z,SETTINGS.stepHeight);
      if(Number.isFinite(trimY)&&trimY>=-30&&trimY<=SETTINGS.stepHeight)return Math.min(trimY,ceiling-SETTINGS.stepHeight);
    }
    if(fallbackFloor!==null&&fallbackFloor<=ceiling+.001)return fallbackFloor;
    // Holodeck hex seams (between solid yellow hexes and intact glass tiles)
    // stay supported at y=0 while outside native res=6/broken res=5 holes.
    if(isHolodeck&&ceiling>=-.001&&!isHolodeckVoidAt(x,z))return 0;
    return -Infinity;
  }
  function objectGround(x,z,ceiling=Infinity){
    let y=-Infinity;
    for(const {a,b,c,det,holodeckInstanceIndex} of buckets.get(`${Math.floor(x/bucketSize)},${Math.floor(z/bucketSize)}`)??[]){
      if(holodeckInstanceIndex!==undefined){
        const tile=holodeckTileByInstance.get(holodeckInstanceIndex);
        if(tile&&(tile.resource===6||(tile.resource===5&&tile.animGroup>=1)))continue;
      }
      const u=((b[2]-c[2])*(x-c[0])+(c[0]-b[0])*(z-c[2]))/det;
      const v=((c[2]-a[2])*(x-c[0])+(a[0]-c[0])*(z-c[2]))/det;
      if(u<-.0001||v<-.0001||u+v>1.0001)continue;
      const h=u*a[1]+v*b[1]+(1-u-v)*c[1];
      // A sloped decoration can straddle the cutoff even when its top survives the mesh filter.
      if(h>=MIN_WALKABLE_FLOOR_Y&&h<=MAX_WALKABLE_FLOOR_Y&&h<=ceiling+.001&&h>y)y=h;
    }
    return y;
  }
  function isVolumeBlockingAtHeight(v,y,includeFlu=true){
    if(v.kind===0)return y+SETTINGS.stepHeight<v.height&&(v.minY===undefined||v.minY<=y+OVERHEAD_CLEARANCE_Y);
    return Boolean(includeFlu&&v.kind===2&&y<v.height);
  }
  function blocked(x,z,y,radius,includeFlu=true){
    return (!!sectorBounds&&(x-radius<sectorBounds.xMin||x+radius>sectorBounds.xMax||z-radius<sectorBounds.zMin||z+radius>sectorBounds.zMax))
      ||volumes.some(v=>isVolumeBlockingAtHeight(v,y,includeFlu)&&containsVolume(v,x,z,radius,y));
  }
  function blockedMove(fromX,fromZ,toX,toZ,y,radius,includeFlu=true){
    if(sectorBounds){
      if(toX-radius<sectorBounds.xMin&&!(fromX-radius<sectorBounds.xMin&&toX>fromX))return true;
      if(toX+radius>sectorBounds.xMax&&!(fromX+radius>sectorBounds.xMax&&toX<fromX))return true;
      if(toZ-radius<sectorBounds.zMin&&!(fromZ-radius<sectorBounds.zMin&&toZ>fromZ))return true;
      if(toZ+radius>sectorBounds.zMax&&!(fromZ+radius>sectorBounds.zMax&&toZ<fromZ))return true;
    }
    for(const v of volumes){
      if(!isVolumeBlockingAtHeight(v,y,includeFlu))continue;
      const next=volumeContact(v,toX,y,toZ,radius);
      if(!next)continue;
      const prev=volumeContact(v,fromX,y,fromZ,radius);
      if(!prev)return true;
      const nextD=volumeHorizontalDepth(v,toX,y,toZ)??next.distance;
      const prevD=volumeHorizontalDepth(v,fromX,y,fromZ)??prev.distance;
      if(nextD<=prevD+1e-4)return true;
    }
    return false;
  }
  const DYN_SCRATCH_M=new Float32Array(16);
  const DYN_SCRATCH_PM=new Float32Array(16);
  function syncDynamicFrames(obj){
    if(obj.frame!==obj._syncFrame){obj.framePos=obj._syncFrame=obj.frame;}
    if(obj.prevFrame!==obj._syncPrevFrame){obj.prevFramePos=obj._syncPrevFrame=obj.prevFrame;}
  }
  function sampleDynamicTrackMatrix(track,framePos,frameCount,out){
    const pos=Number.isFinite(framePos)?((framePos%frameCount)+frameCount)%frameCount:0;
    const f0=Math.floor(pos+1e-9)%frameCount;
    const f1=(f0+1)%frameCount;
    const alpha=f0>pos?0:Math.max(0,Math.min(1,pos-f0));
    return interpolateTrackMatrix(track,f0,f1,alpha,out);
  }
  function dynamicMode1BoneBounds(obj,boneLower,frameIdx=obj.framePos??obj.frame){
    let track=null,xMin=Infinity,xMax=-Infinity,zMin=Infinity,zMax=-Infinity;
    let boneX=0,boneY=0,boneZ=0;
    for(const vol of obj.volumes){
      if(vol.boneLower!==boneLower)continue;
      const m=sampleDynamicTrackMatrix(vol.track,frameIdx,obj.frameCount,DYN_SCRATCH_M);
      if(!track){track=vol.track;boneX=m[12];boneY=m[13];boneZ=m[14];}
      for(const p of vol.points){
        const wp=transformPoint(p,m);
        if(wp[0]<xMin)xMin=wp[0];if(wp[0]>xMax)xMax=wp[0];
        if(wp[2]<zMin)zMin=wp[2];if(wp[2]>zMax)zMax=wp[2];
      }
    }
    if(!track)return null;
    return {xMin,xMax,zMin,zMax,boneX,boneY,boneZ,platformY:boneY};
  }
  function dynamicMode1BoneState(obj,boneLower){
    syncDynamicFrames(obj);
    const cur=dynamicMode1BoneBounds(obj,boneLower,obj.framePos??obj.frame);
    if(!cur)return null;
    const prev=dynamicMode1BoneBounds(obj,boneLower,obj.prevFramePos??obj.prevFrame);
    const prevPlatformY=prev?prev.platformY:cur.platformY;
    return {
      slot:obj.slot,
      boneLower,
      frame:obj.frame,
      framePos:obj.framePos??obj.frame,
      ...cur,
      prevPlatformY,
      dx:prev?Math.fround(cur.boneX-prev.boneX):0,
      dy:prev?Math.fround(cur.boneY-prev.boneY):0,
      dz:prev?Math.fround(cur.boneZ-prev.boneZ):0,
    };
  }
  function dynamicMode1Bones(obj){
    const bones=[];
    const seen=new Set();
    for(const vol of obj.volumes){
      if(seen.has(vol.boneLower))continue;
      seen.add(vol.boneLower);
      const state=dynamicMode1BoneState(obj,vol.boneLower);
      if(state)bones.push(state);
    }
    return bones;
  }
  function dynamicPlatformCarry(attached,x,z,radius=0,attachedFramePos=undefined){
    if(!attached||!dynamicObjects.length||!Number.isFinite(radius)||radius<0)return null;
    const obj=dynamicObjects.find(entry=>entry.slot===attached.slot);
    if(!obj)return null;
    syncDynamicFrames(obj);
    const probeR=Math.fround(radius+5);
    if(obj.mode===0){
      const vol=obj.volumes.find(volume=>volume.boneLower===attached.boneLower&&!TRAIN_HAZARD_BONES.has(volume.boneLower));
      if(!vol)return null;
      const curPos=obj.framePos??obj.frame,prevPos=obj.prevFramePos??obj.prevFrame;
      const matrix=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
      const previous=sampleDynamicTrackMatrix(vol.track,prevPos,obj.frameCount,DYN_SCRATCH_PM);
      const moved=(attachedFramePos!==undefined&&attachedFramePos!==null)?attachedFramePos!==curPos:attached.frame!==obj.frame;
      const dx=moved?Math.fround(matrix[12]-previous[12]):0;
      const dz=moved?Math.fround(matrix[14]-previous[14]):0;
      const inside=Boolean(dynamicVolumeHit(vol,matrix,x+dx,vol.height*0.5,z+dz,probeR));
      return {slot:obj.slot,boneLower:vol.boneLower,frame:obj.frame,framePos:curPos,platformY:vol.height,prevPlatformY:vol.height,dx,dy:0,dz,inside};
    }
    if(obj.mode!==1)return null;
    const state=dynamicMode1BoneState(obj,attached.boneLower);
    if(!state)return null;
    const inside=x>=state.xMin-probeR&&x<=state.xMax+probeR&&z>=state.zMin-probeR&&z<=state.zMax+probeR;
    return {...state,inside};
  }
  function dynamicPlatformGround(x,z,ceiling=Infinity,radius=0){
    let top=-Infinity;
    if(!dynamicObjects.length)return top;
    const probeR=Math.fround(radius+5);
    for(const obj of dynamicObjects){
      syncDynamicFrames(obj);
      if(obj.mode===0){
        const curPos=obj.framePos??obj.frame;
        for(const vol of obj.volumes){
          if(TRAIN_HAZARD_BONES.has(vol.boneLower))continue;
          const m=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
          if(vol.height<=ceiling&&vol.height>top&&dynamicVolumeHit(vol,m,x,vol.height*0.5,z,probeR))top=vol.height;
        }
      }else if(obj.mode===1){
        for(const state of dynamicMode1Bones(obj)){
          const sweptAscent=state.dy>0&&state.prevPlatformY<=ceiling+1e-3;
          if((state.platformY>ceiling&&!sweptAscent)||state.platformY<=top)continue;
          if(x>=state.xMin-probeR&&x<=state.xMax+probeR&&z>=state.zMin-probeR&&z<=state.zMax+probeR)top=state.platformY;
        }
      }
    }
    return top;
  }
  function playerBaseFloor(x,z){
    return usesDmEliteBaseFloor&&nativeMonsterCellIndex(sector.scene,x,z)>=0&&!isNativeVoidHole(x,0,z)?0:null;
  }
  function playerGround(x,z,ceiling=Infinity,radius=0,y=0){
    let top=-Infinity;
    // Native605/610 use authored map top heights and inflated containment.
    for(const volume of volumes)if(volume.kind===0&&volume.height<=ceiling&&volume.height>top&&containsVolume(volume,x,z,radius,y))top=volume.height;
    const dynTop=dynamicPlatformGround(x,z,ceiling,radius);
    if(dynTop>top)top=dynTop;
    // DM-Entrance-Elite has a lower render strip beneath solid Y=0 ground.
    // Keep authored pits open but prevent the strip from becoming player support.
    const base=ceiling>=0?(playerBaseFloor(x,z)??-Infinity):-Infinity;
    top=Math.max(top,base);
    if(top===base&&Number.isFinite(base))return Math.max(base,ground(x,z,ceiling));
    if(Number.isFinite(top))return top;
    const meshY=ground(x,z,ceiling);
    // Native bots.exe player floor (FUN_0058a270 / FUN_00571300 / FUN_005e54e0):
    // flat Y=0 base ground everywhere inside the cell grid outside explicit native
    // void holes (Holodeck res=6/broken res=5, Kinbelt pit bounds, or cell VAL
    // holes via FUN_00496cf0). Clamp negative visual mesh strips (e.g. -10..-33
    // in Macro-Storage, HeatCORE, Training-Ring, Main-Core) up to Y=0 so the
    // player stays aligned with Y=0 NPC/barrel bodies instead of clipping below
    // their -5 vertical contact band, and never falls through visual mesh seams.
    const nativeBase=hasNativeBaseFloor&&ceiling>=-.001&&!isNativeVoidHole(x,0,z)&&(!cells||isHolodeck||isKinbelt||nativeMonsterCellIndex(sector.scene,x,z)>=0);
    if(Number.isFinite(meshY))return nativeBase&&meshY<0?0:meshY;
    if(nativeBase)return 0;
    return -Infinity;
  }
  function playerMapLanding(x,z,previousY,proposedY,radius){
    if(![x,z,previousY,proposedY,radius].every(Number.isFinite)||radius<0)return null;
    // REA605/693: descending OBJ contact, tested at the current-height point.
    // Highest strictly positive top wins; the first equal-height top remains.
    let contact=null,highest=-Infinity;
    if(proposedY<previousY&&proposedY>=0){
      const obj=nativeObjContact(volumes,x,z,previousY,proposedY,radius);
      highest=obj?.type===1?obj.y:0;
      if(obj?.type===1)contact={y:obj.y,volume:obj.volume};
    }
    if(dynamicObjects.length){
      const probeR=Math.fround(radius+5);
      for(const obj of dynamicObjects){
        syncDynamicFrames(obj);
        if(obj.mode===0&&proposedY<previousY){
          const curPos=obj.framePos??obj.frame;
          for(const vol of obj.volumes){
            if(TRAIN_HAZARD_BONES.has(vol.boneLower)||vol.height<=highest||vol.height>previousY||vol.height<proposedY)continue;
            const m=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
            if(!dynamicVolumeHit(vol,m,x,vol.height*0.5,z,probeR))continue;
            highest=vol.height;
            contact={y:highest,keepMove:true,framePos:curPos,dynamicPlatform:{slot:obj.slot,boneLower:vol.boneLower,frame:obj.frame}};
          }
        }
        if(obj.mode!==1)continue;
        for(const state of dynamicMode1Bones(obj)){
          if(x<state.xMin-probeR||x>state.xMax+probeR||z<state.zMin-probeR||z>state.zMax+probeR)continue;
          const crossedNormal=proposedY<=previousY&&proposedY<=state.platformY&&previousY>=state.platformY-1e-3;
          const sweptAscent=state.dy>0&&proposedY<=state.platformY&&previousY>=state.prevPlatformY-6;
          if((crossedNormal||sweptAscent)&&state.platformY>highest){
            highest=state.platformY;
            contact={y:state.platformY,keepMove:true,framePos:state.framePos,dynamicPlatform:{slot:obj.slot,boneLower:state.boneLower,frame:obj.frame}};
          }
        }
      }
    }
    return contact;
  }
  function playerFluLanding(x,z,previousY,proposedY,radius){
    // 0x5da1f0 type 1 assigns the kind2 height. Type 2 re-queries 0x48f5e0.
    // EAX 0 keeps the horizontal proposal and assigns that height. EAX 1 leaves
    // the position unchanged. Type 3 is the 0x4836e0 side step. It is not a
    // support height: returning it here would make recoil treat it as a floor.
    const contact=nativeFluContact(volumes,x,z,previousY,proposedY,radius);
    if(!contact||contact.type===3)return null;
    if(contact.type===1)return contact;
    if(contact.type!==2)return null;
    // The stored height is assigned only when the query returns 0.
    return nativeFluQuery(volumes,x,z,previousY,proposedY,radius)===0
      ?{...contact,keepMove:true}
      :{type:2,volume:contact.volume,mode:contact.mode};
  }
  function monsterLanding(x,z,previousY,proposedY,radius){
    if(![x,z,previousY,proposedY,radius].every(Number.isFinite)||radius<0||proposedY>previousY)return null;
    // REA585/638/639: first OBJ reference crossed downwards, in file order;
    // containment uses the proposed position and BON radius*scale/2+5.
    // NPCs stand 2.5 units above the authored top. This is not playerGround's
    // highest-contact selector, and VAL/FLU must not participate in this path.
    for(const volume of volumes){
      const top=volume.nativeTop??volume.height;
      if(volume.kind===0&&proposedY<=top&&top<=previousY&&containsVolume(volume,x,z,radius,proposedY))return Math.fround(top+2.5);
    }
    return null;
  }
  function monsterSideCorrection(x,y,z,radius,bounds){
    // 615050 normalizes the two nearest world-space face normals and
    // applies the unit displacement when 4c6460 accepts the current block.
    const origin=[x,y,z];
    for(const volume of volumes){
      if(volume.kind!==0||origin[1]>=(volume.nativeTop??volume.height))continue;
      const contact=volumeContact(volume,...origin,radius);
      if(!contact)continue;
      const next=[x,y,z].map((value,index)=>Math.fround(value+contact.normal[index]));
      if(next[0]<bounds.xMin||next[0]>bounds.xMax||next[2]<bounds.zMin||next[2]>bounds.zMax)continue;
      [x,y,z]=next;
    }
    return [x,y,z];
  }
  function monsterMapContact(x,z,y,bodyRadius){
    if(![x,z,y,bodyRadius].every(Number.isFinite)||bodyRadius<0)return null;
    //60a1d0: endpoint at CURRENT NPC height, BON radius*scale/2+5,
    //OBJ table only, and strictly below the authored top. No8-unit step pad.
    const radius=Math.fround(bodyRadius+5);
    for(const volume of volumes)if(volume.kind===0&&y<(volume.nativeTop??volume.height)&&containsVolume(volume,x,z,radius,y))return volume;
    return null;
  }
  const mapOrigin=instance.matrix.slice(12,15);
  const dynamicObjects=(Array.isArray(dynamicModels)?dynamicModels:[]).map((entry,idx)=>{
    const model=entry?.model??entry;
    const mode=entry?.mode??(sector.id===1?0:sector.id===3?1:2+idx);
    const frameCount=model?.animationHeader?.frameCount??model?.motion?.frameCount??0;
    if(!model||frameCount<=0)return null;
    const trackSource=model.motion?.decoded instanceof Map?Object.fromEntries(model.motion.decoded):(model.motion?.tracks??{});
    const tracks=transformDynamicObjectTracks(trackSource,mode,mapOrigin);
    const trackByLower=new Map([...tracks.entries()].map(([k,v])=>[k.toLowerCase(),v]));
    const dynVols=(model.volumes??[]).map(v=>({
      ...v,
      boneLower:String(v.boneName??'').toLowerCase(),
      track:tracks.get(v.boneName)??trackByLower.get(String(v.boneName??'').toLowerCase())??null,
    })).filter(v=>v.track);
    return {slot:entry?.slot??idx,mode,frame:0,prevFrame:0,framePos:0,prevFramePos:0,_syncFrame:0,_syncPrevFrame:0,frameCount,model,tracks,trackByLower,volumes:dynVols};
  }).filter(Boolean);
  function stepDynamicObjects(dt=1/SETTINGS.updatesPerSecond){
    const authoredStep=authoredStepScale(dt);
    for(const obj of dynamicObjects){
      syncDynamicFrames(obj);
      obj.prevFramePos=obj.framePos??obj.frame;
      obj.prevFrame=obj.frame;
      obj.framePos=((obj.framePos??obj.frame)+authoredStep)%obj.frameCount;
      obj.frame=Math.floor(obj.framePos+1e-9)%obj.frameCount;
      obj._syncFrame=obj.frame;
      obj._syncPrevFrame=obj.prevFrame;
    }
  }
  function restoreDynamicMapFrames(frames,{preservePrev=false}={}){
    if(frames.length!==dynamicObjects.length||!frames.length)return false;
    const bySlot=new Map(frames.map(entry=>[entry.slot,entry]));
    if(bySlot.size!==frames.length||!dynamicObjects.every(obj=>{
      const entry=bySlot.get(obj.slot);
      if(!entry)return false;
      const hasPos=Number.isFinite(entry.framePos);
      const pos=hasPos?entry.framePos:entry.frame;
      if(!hasPos&&!Number.isInteger(entry.frame))return false;
      return Number.isFinite(pos)&&pos>=0&&pos<obj.frameCount;
    }))return false;
    const step=authoredStepScale(1/60);
    let changed=false;
    for(const obj of dynamicObjects){
      syncDynamicFrames(obj);
      const entry=bySlot.get(obj.slot);
      const rawPos=Number.isFinite(entry.framePos)?entry.framePos:entry.frame;
      const frame=Math.floor(rawPos+1e-9)%obj.frameCount;
      if(Math.abs((obj.framePos??obj.frame)-rawPos)<1e-4&&obj.frame===frame&&!preservePrev)continue;
      if(preservePrev){
        const prevPos=((rawPos-step)%obj.frameCount+obj.frameCount)%obj.frameCount;
        obj.prevFramePos=prevPos;
        obj.prevFrame=Math.floor(prevPos+1e-9)%obj.frameCount;
      }else{
        obj.prevFramePos=rawPos;
        obj.prevFrame=frame;
      }
      obj.framePos=rawPos;
      obj.frame=frame;
      obj._syncFrame=obj.frame;
      obj._syncPrevFrame=obj.prevFrame;
      changed=true;
    }
    return changed;
  }
  function syncDynamicMapFrames(frames,{leadTicks=0,snapThreshold=0.75,detachThreshold=5,force=false}={}){
    if(!Array.isArray(frames)||frames.length!==dynamicObjects.length||!frames.length)return {changed:false,detached:false};
    const bySlot=new Map(frames.map(entry=>[entry.slot,entry]));
    if(bySlot.size!==frames.length||!dynamicObjects.every(obj=>{
      const entry=bySlot.get(obj.slot);
      if(!entry)return false;
      const pos=Number.isFinite(entry.framePos)?entry.framePos:entry.frame;
      return Number.isFinite(pos)&&pos>=0&&pos<obj.frameCount;
    }))return {changed:false,detached:false};
    const step=authoredStepScale(1/60);
    let changed=false,detached=false;
    for(const obj of dynamicObjects){
      syncDynamicFrames(obj);
      const entry=bySlot.get(obj.slot);
      const rawPos=Number.isFinite(entry.framePos)?entry.framePos:entry.frame;
      const fc=obj.frameCount;
      const targetPos=((rawPos+leadTicks*step)%fc+fc)%fc;
      const curPos=obj.framePos??obj.frame;
      let delta=targetPos-curPos;
      if(delta>fc/2)delta-=fc;
      else if(delta<-fc/2)delta+=fc;
      const absDelta=Math.abs(delta);
      if(force||absDelta>snapThreshold){
        const prevPos=((targetPos-step)%fc+fc)%fc;
        obj.framePos=targetPos;
        obj.frame=Math.floor(targetPos+1e-9)%fc;
        obj.prevFramePos=force?targetPos:prevPos;
        obj.prevFrame=force?obj.frame:Math.floor(prevPos+1e-9)%fc;
        obj._syncFrame=obj.frame;
        obj._syncPrevFrame=obj.prevFrame;
        changed=true;
        if(force||absDelta>detachThreshold)detached=true;
      }else if(absDelta>0.02){
        // Gently phase-lock both current and previous framePos so per-tick carry velocity stays exact.
        const nudge=delta*0.15;
        const nextPos=((curPos+nudge)%fc+fc)%fc;
        const nextPrev=(((obj.prevFramePos??obj.prevFrame)+nudge)%fc+fc)%fc;
        obj.framePos=nextPos;
        obj.frame=Math.floor(nextPos+1e-9)%fc;
        obj.prevFramePos=nextPrev;
        obj.prevFrame=Math.floor(nextPrev+1e-9)%fc;
        obj._syncFrame=obj.frame;
        obj._syncPrevFrame=obj.prevFrame;
        changed=true;
      }
    }
    return {changed,detached};
  }
  function evaluateDynamicObjectContact(x,y,z,radius){
    if(!dynamicObjects.length||!Number.isFinite(radius)||radius<0)return null;
    const probeR=Math.fround(radius+5);
    for(const obj of dynamicObjects){
      syncDynamicFrames(obj);
      const curPos=obj.framePos??obj.frame,prevPos=obj.prevFramePos??obj.prevFrame;
      if(obj.mode===2||obj.mode===3){
        for(const vol of obj.volumes){
          const m=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
          const pm=sampleDynamicTrackMatrix(vol.track,prevPos,obj.frameCount,DYN_SCRATCH_PM);
          const hit=dynamicVolumeHit(vol,m,x,y,z,probeR,pm);
          if(hit){
            // 4d6560 uses the contacted train's current-minus-previous Z.
            const direction=obj.mode===2?(hit.dz>0?1:3):(hit.dz>0?7:5);
            return {kind:'hazard',reaction:17,heading:(direction+4)&7,object:obj,...hit};
          }
        }
      }else if(obj.mode===0){
        for(const vol of obj.volumes){
          const m=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
          const pm=sampleDynamicTrackMatrix(vol.track,prevPos,obj.frameCount,DYN_SCRATCH_PM);
          if(TRAIN_HAZARD_BONES.has(vol.boneLower)){
            const hit=dynamicVolumeHit(vol,m,x,y,z,probeR,pm);
            if(hit)return {kind:'hazard',reaction:18,heading:nativeWasteLandTrainHeading(x,z,hit.boneX,hit.boneZ),object:obj,...hit};
          }
        }
        for(const vol of obj.volumes){
          if(TRAIN_HAZARD_BONES.has(vol.boneLower))continue;
          const m=sampleDynamicTrackMatrix(vol.track,curPos,obj.frameCount,DYN_SCRATCH_M);
          const pm=sampleDynamicTrackMatrix(vol.track,prevPos,obj.frameCount,DYN_SCRATCH_PM);
          const hit=dynamicVolumeHit(vol,m,x,Math.min(y,vol.height*0.5),z,probeR,pm);
          if(hit&&y>=vol.height-25&&y<=vol.height+30)return {kind:'platform',platformY:vol.height,object:obj,frame:obj.frame,framePos:curPos,boneLower:vol.boneLower,...hit};
          if(hit&&y>=0&&y<vol.height-25)return {kind:'hazard',reaction:18,heading:nativeWasteLandTrainHeading(x,z,hit.boneX,hit.boneZ),object:obj,boneLower:vol.boneLower,...hit};
        }
      }else if(obj.mode===1){
        for(const state of dynamicMode1Bones(obj)){
          if(x>=state.xMin-probeR&&x<=state.xMax+probeR&&z>=state.zMin-probeR&&z<=state.zMax+probeR){
            const bandLow=Math.min(state.platformY,state.prevPlatformY);
            const bandHigh=Math.max(state.platformY,state.prevPlatformY);
            if(y>=bandLow-28&&y<=bandHigh+35){
              return {kind:'platform',platformY:state.platformY,prevPlatformY:state.prevPlatformY,object:obj,boneLower:state.boneLower,frame:obj.frame,framePos:state.framePos,
                boneX:state.boneX,boneY:state.boneY,boneZ:state.boneZ,dx:state.dx,dy:state.dy,dz:state.dz};
            }
            // Native 0x4d5090: vertical crush band [M[13] - 100.0, deckLip) triggers recoil 18 + maxHp/12.
            if(y>=Math.max(0,bandLow-100)&&y<bandLow-28){
              return {kind:'hazard',reaction:18,object:obj,boneLower:state.boneLower,boneX:state.boneX,boneY:state.boneY,boneZ:state.boneZ,dx:0,dy:0,dz:0};
            }
          }
        }
      }
    }
    return null;
  }
  function setSectorBounds(bounds){
    if(!bounds||!['xMin','xMax','zMin','zMax'].every(key=>Number.isFinite(bounds[key]))||bounds.xMin>=bounds.xMax||bounds.zMin>=bounds.zMax)throw Error('Invalid recovered sector bounds');
    sectorBounds={...bounds};
  }
  const isBaseMode=sector.mapRecord?.mode===2;
  const isPvpOrBase=sector.mapRecord?.mode===0||isBaseMode;
  const hasNativeBaseFloor=Array.isArray(geometry)&&(isHolodeck||isKinbelt||isPvpOrBase||Boolean(cells));
  const checkPoints=[...(sector.monsterPlacements??[]),...(sector.playerStarts??[]),...(isBaseMode?[]:(sector.individualStarts??[]))];
  if(Array.isArray(geometry)&&checkPoints.length){
    const missing=checkPoints.filter(p=>objectGround(p.position[0],p.position[2],MAX_WALKABLE_FLOOR_Y)===-Infinity).length;
    if(missing/checkPoints.length>.25||(isPvpOrBase&&!triangles.length))fallbackFloor=0;
  }
  function findHolodeckTile(x,y,z,radius=0){
    if(!isHolodeck||Math.abs(y)>40)return null;
    for(const tile of holodeckTiles){
      if(tile.volumes.some(v=>containsVolume(v,x,z,radius,y)))return tile;
    }
    return null;
  }
  function damageHolodeckTileAt(x,y,z,radius=0,step=1){
    if(!isHolodeck||Math.abs(y)>40)return null;
    for(const tile of holodeckTiles){
      if(tile.resource<1||tile.resource>=5)continue;
      if(!tile.volumes.some(v=>containsVolume(v,x,z,radius,y)))continue;
      tile.resource=Math.min(5,tile.resource+Math.max(1,step));
      tile.animGroup=0;
      tile.animFrame=0;
      tile.animFramePos=0;
      return {instanceIndex:tile.instanceIndex,resource:tile.resource};
    }
    return null;
  }
  function setHolodeckTileState(instanceIndex,resource,animGroup=0,animFrame=0,{force=false}={}){
    const tile=holodeckTileByInstance.get(instanceIndex);
    if(!tile||resource<1||resource>6)return null;
    if(force){
      if(tile.resource===resource&&tile.animGroup===animGroup&&tile.animFrame===animFrame)return null;
    }else if(resource<tile.resource||(resource===tile.resource&&
      (animGroup<tile.animGroup||(animGroup===tile.animGroup&&animFrame<=tile.animFrame)))){
      return null;
    }
    tile.resource=resource;
    tile.animGroup=animGroup;
    tile.animFrame=animFrame;
    tile.animFramePos=animFrame;
    return tile;
  }
  function stepHolodeckTiles(dt=1/SETTINGS.updatesPerSecond,{idleOnly=false}={}){
    if(!isHolodeck)return;
    const step=authoredStepScale(dt);
    for(const tile of holodeckTiles){
      if(idleOnly&&tile.resource!==1)continue;
      if(tile.resource===1){
        tile.animFramePos=((tile.animFramePos??tile.animFrame)+step)%20;
        tile.animFrame=Math.floor(tile.animFramePos+1e-9)%20;
      }else if(tile.resource>=2&&tile.resource<=4){
        if(tile.animGroup===0){
          tile.animFramePos=(tile.animFramePos??tile.animFrame)+step;
          if(tile.animFramePos+1e-9>=17){tile.animGroup=1;tile.animFrame=0;tile.animFramePos=0;}
          else tile.animFrame=Math.floor(tile.animFramePos+1e-9);
        }
      }else if(tile.resource===5){
        tile.animFramePos=(tile.animFramePos??tile.animFrame)+step;
        if(tile.animGroup===0&&tile.animFramePos+1e-9>=31){tile.animGroup=1;tile.animFrame=0;tile.animFramePos=0;}
        else if(tile.animGroup===1&&tile.animFramePos+1e-9>=66){tile.resource=6;tile.animGroup=0;tile.animFrame=0;tile.animFramePos=0;}
        else tile.animFrame=Math.floor(tile.animFramePos+1e-9);
      }
    }
  }
  function activateConveyor(direction){
    if(!conveyor||conveyor.switchGroup!==0||(direction!==1&&direction!==2))return false;
    conveyor.direction=direction;
    conveyor.switchGroup=1;
    conveyor.switchFrame=0;
    conveyor.switchFramePos=0;
    conveyor._syncSwitchFrame=0;
    return true;
  }
  function stepConveyor(dt=1/SETTINGS.updatesPerSecond){
    if(!conveyor)return;
    if(conveyor.frame!==conveyor._syncFrame){conveyor.framePos=conveyor._syncFrame=conveyor.frame;}
    if(conveyor.switchFrame!==conveyor._syncSwitchFrame){conveyor.switchFramePos=conveyor._syncSwitchFrame=conveyor.switchFrame;}
    const step=authoredStepScale(dt);
    const beltFrames=geometry[0].animationHeader.frameGroupLengths[0];
    const advance=conveyor.direction===1?1:conveyor.direction===2?-1:0;
    conveyor.framePos=((conveyor.framePos??conveyor.frame)+beltFrames+advance*step)%beltFrames;
    conveyor.frame=Math.floor(conveyor.framePos+1e-9)%beltFrames;
    conveyor.switchFramePos=(conveyor.switchFramePos??conveyor.switchFrame)+step;
    conveyor.switchFrame=Math.floor(conveyor.switchFramePos+1e-9);
    if(conveyor.switchFramePos+1e-9>=geometry[2].animationHeader.frameGroupLengths[conveyor.switchGroup]){
      conveyor.switchGroup=0;
      conveyor.switchFrame=0;
      conveyor.switchFramePos=0;
    }
    conveyor._syncFrame=conveyor.frame;
    conveyor._syncSwitchFrame=conveyor.switchFrame;
  }
  function carryConveyor(actor,dt=1/SETTINGS.updatesPerSecond){
    if(!conveyor||actor.x<=-1210||actor.x>=1010)return;
    // 4b2866: bone20 frame 1 X minus frame 0 X in kinbelt/0000.obj.
    const step=authoredStepScale(dt);
    const speed=5.45220947265625*step;
    let x=actor.x+(conveyor.direction===1?speed:conveyor.direction===2?-speed:0);
    if(x<-800)x-=4*step;
    if(x>700)x+=4*step;
    actor.x=Math.fround(x);
  }
  function resetConveyor(){
    if(conveyor)Object.assign(conveyor,{direction:0,frame:0,framePos:0,_syncFrame:0,switchGroup:0,switchFrame:0,switchFramePos:0,_syncSwitchFrame:0});
  }
  function syncPushableVolume(obj){
    obj.matrix[12]=obj.x;obj.matrix[13]=obj.y;obj.matrix[14]=obj.z;
    for(const v of obj.volumes){
      v.translation[0]=obj.x;v.translation[1]=obj.y;v.translation[2]=obj.z;
      v.minY=v.bounds[2]+obj.y;
      v.height=(v.nativeTop??0)+obj.y;
    }
  }
  function pushableWorldBounds(obj){
    const cx=obj.x+obj.offsetCenterX,cz=obj.z+obj.offsetCenterZ;
    return {minX:cx-obj.halfX,maxX:cx+obj.halfX,minZ:cz-obj.halfZ,maxZ:cz+obj.halfZ,cx,cz,halfX:obj.halfX,halfZ:obj.halfZ,minY:obj.y,maxY:obj.y+obj.maxY};
  }
  function findRidingPushable(x,y,z,radius=0){
    for(const obj of pushableObjects){
      const top=obj.y+obj.maxY;
      if(y<top-SETTINGS.stepHeight||y>top+SETTINGS.stepHeight)continue;
      if(obj.volumes.some(v=>containsVolume(v,x,z,radius,y)))return obj;
    }
    return null;
  }
  function resolvePushablePlayerOverlap(x,y,z,radius=0){
    for(const obj of pushableObjects){
      if(y+SETTINGS.stepHeight>=obj.y+obj.maxY)continue;
      if(!obj.volumes.some(v=>containsVolume(v,x,z,radius,y)))continue;
      const wb=pushableWorldBounds(obj);
      for(const pad of [radius+2,radius+6,radius+12]){
        const candidates=[
          [wb.minX-pad,z],
          [wb.maxX+pad,z],
          [x,wb.minZ-pad],
          [x,wb.maxZ+pad],
        ].sort((a,b)=>Math.hypot(a[0]-x,a[1]-z)-Math.hypot(b[0]-x,b[1]-z));
        for(const [cx,cz] of candidates){
          if(!blocked(cx,cz,y,radius,true))return {x:cx,z:cz,instanceIndex:obj.instanceIndex};
        }
      }
      const fallback=[
        [wb.minX-radius-6,z],[wb.maxX+radius+6,z],[x,wb.minZ-radius-6],[x,wb.maxZ+radius+6],
      ].sort((a,b)=>Math.hypot(a[0]-x,a[1]-z)-Math.hypot(b[0]-x,b[1]-z))[0];
      return {x:fallback[0],z:fallback[1],instanceIndex:obj.instanceIndex};
    }
    return null;
  }
  function hitPushableObject(instanceIndex,dirX,dirZ,damage=0){
    const obj=pushableByInstance.get(instanceIndex);
    if(!obj||obj.speed>obj.cfg.minPushableSpeed)return null;
    const len=Math.hypot(dirX,dirZ);
    if(!(len>1e-6))return null;
    obj.dirX=dirX/len;
    obj.dirZ=dirZ/len;
    obj.speed=Math.max(0,damage*obj.cfg.power+obj.cfg.defaultSpeed);
    syncPushableVolume(obj);
    return obj;
  }
  function applyPushableObjectSync(pkt){
    if(!pkt)return null;
    const obj=pushableByInstance.get(pkt.instanceIndex);
    if(!obj||obj.objId!==pkt.objId)return null;
    if(Array.isArray(pkt.matrix)&&pkt.matrix.length===16){
      obj.matrix.set(pkt.matrix);
      obj.x=obj.matrix[12];obj.y=obj.matrix[13];obj.z=obj.matrix[14];
    }
    const len=Math.hypot(pkt.dir?.[0]??0,pkt.dir?.[2]??0);
    if(len>1e-6&&(pkt.speed??0)>0){
      obj.dirX=pkt.dir[0]/len;
      obj.dirZ=pkt.dir[2]/len;
      obj.speed=pkt.speed;
    }else{
      obj.dirX=0;obj.dirZ=0;obj.speed=0;
    }
    syncPushableVolume(obj);
    return obj;
  }
  function restorePushableCores(cores){
    if(cores.length!==pushableObjects.length||!cores.every(core=>pushableByInstance.has(core.instanceIndex)))return;
    for(const {instanceIndex,x,y,z,dirX,dirZ,speed} of cores){
      const obj=pushableByInstance.get(instanceIndex);
      Object.assign(obj,{x,y,z,dirX,dirZ,speed,dx:0,dz:0});
      syncPushableVolume(obj);
    }
  }
  function stepPushableObjects(dt=1/SETTINGS.updatesPerSecond){
    const bounces=[];
    if(!pushableObjects.length)return {bounces};
    const step=authoredStepScale(dt);
    const prevPos=pushableObjects.map(o=>[o.x,o.z]);
    for(const obj of pushableObjects){
      if(obj.speed<=0)continue;
      obj.x+=obj.dirX*obj.speed*step;
      obj.z+=obj.dirZ*obj.speed*step;
      for(const box of staticBlockerBoxes){
        const cx=obj.x+obj.offsetCenterX,cz=obj.z+obj.offsetCenterZ;
        const ox=Math.min(cx+obj.halfX,box.maxX)-Math.max(cx-obj.halfX,box.minX);
        const oz=Math.min(cz+obj.halfZ,box.maxZ)-Math.max(cz-obj.halfZ,box.minZ);
        if(ox>0&&oz>0){
          if(ox<=oz){
            const sign=cx<(box.minX+box.maxX)/2?-1:1;
            obj.x+=sign*ox;
            if(obj.dirX*sign<0)obj.dirX=-obj.dirX;
          }else{
            const sign=cz<(box.minZ+box.maxZ)/2?-1:1;
            obj.z+=sign*oz;
            if(obj.dirZ*sign<0)obj.dirZ=-obj.dirZ;
          }
          bounces.push({instanceIndex:obj.instanceIndex,crashSound:obj.cfg.crashSound,x:obj.x+obj.offsetCenterX,y:obj.y,z:obj.z+obj.offsetCenterZ});
        }
      }
      if(sectorBounds){
        const cx=obj.x+obj.offsetCenterX,cz=obj.z+obj.offsetCenterZ;
        if(cx-obj.halfX<sectorBounds.xMin){obj.x=sectorBounds.xMin+obj.halfX-obj.offsetCenterX;if(obj.dirX<0)obj.dirX=-obj.dirX;bounces.push({instanceIndex:obj.instanceIndex,crashSound:obj.cfg.crashSound,x:obj.x+obj.offsetCenterX,y:obj.y,z:obj.z+obj.offsetCenterZ});}
        else if(cx+obj.halfX>sectorBounds.xMax){obj.x=sectorBounds.xMax-obj.halfX-obj.offsetCenterX;if(obj.dirX>0)obj.dirX=-obj.dirX;bounces.push({instanceIndex:obj.instanceIndex,crashSound:obj.cfg.crashSound,x:obj.x+obj.offsetCenterX,y:obj.y,z:obj.z+obj.offsetCenterZ});}
        if(cz-obj.halfZ<sectorBounds.zMin){obj.z=sectorBounds.zMin+obj.halfZ-obj.offsetCenterZ;if(obj.dirZ<0)obj.dirZ=-obj.dirZ;bounces.push({instanceIndex:obj.instanceIndex,crashSound:obj.cfg.crashSound,x:obj.x+obj.offsetCenterX,y:obj.y,z:obj.z+obj.offsetCenterZ});}
        else if(cz+obj.halfZ>sectorBounds.zMax){obj.z=sectorBounds.zMax-obj.halfZ-obj.offsetCenterZ;if(obj.dirZ>0)obj.dirZ=-obj.dirZ;bounces.push({instanceIndex:obj.instanceIndex,crashSound:obj.cfg.crashSound,x:obj.x+obj.offsetCenterX,y:obj.y,z:obj.z+obj.offsetCenterZ});}
      }
    }
    for(let i=0;i<pushableObjects.length;i++){
      const a=pushableObjects[i];
      for(let j=i+1;j<pushableObjects.length;j++){
        const b=pushableObjects[j];
        const cax=a.x+a.offsetCenterX,caz=a.z+a.offsetCenterZ;
        const cbx=b.x+b.offsetCenterX,cbz=b.z+b.offsetCenterZ;
        const ox=Math.min(cax+a.halfX,cbx+b.halfX)-Math.max(cax-a.halfX,cbx-b.halfX);
        const oz=Math.min(caz+a.halfZ,cbz+b.halfZ)-Math.max(caz-a.halfZ,cbz-b.halfZ);
        if(ox<=0||oz<=0)continue;
        let nx=0,nz=0,pen=0;
        if(ox<=oz){nx=cax<cbx?-1:1;pen=ox;}else{nz=caz<cbz?-1:1;pen=oz;}
        a.x+=nx*pen*0.5;a.z+=nz*pen*0.5;
        b.x-=nx*pen*0.5;b.z-=nz*pen*0.5;
        const vax=a.dirX*a.speed,vaz=a.dirZ*a.speed;
        const vbx=b.dirX*b.speed,vbz=b.dirZ*b.speed;
        const rv=(vax-vbx)*nx+(vaz-vbz)*nz;
        if(rv<0){
          const nax=vax-rv*nx,naz=vaz-rv*nz;
          const nbx=vbx+rv*nx,nbz=vbz+rv*nz;
          a.speed=Math.hypot(nax,naz);
          if(a.speed>1e-6){a.dirX=nax/a.speed;a.dirZ=naz/a.speed;}else{a.dirX=0;a.dirZ=0;a.speed=0;}
          b.speed=Math.hypot(nbx,nbz);
          if(b.speed>1e-6){b.dirX=nbx/b.speed;b.dirZ=nbz/b.speed;}else{b.dirX=0;b.dirZ=0;b.speed=0;}
          bounces.push({instanceIndex:a.instanceIndex,otherInstanceIndex:b.instanceIndex,crashSound:a.cfg.crashSound,x:(cax+cbx)/2,y:a.y,z:(caz+cbz)/2});
        }
      }
    }
    for(let i=0;i<pushableObjects.length;i++){
      const obj=pushableObjects[i];
      obj.dx=obj.x-prevPos[i][0];
      obj.dz=obj.z-prevPos[i][1];
      if(obj.speed>0){
        obj.speed=Math.max(0,obj.speed+obj.cfg.friction*step);
        if(obj.speed<=0){obj.speed=0;obj.dirX=0;obj.dirZ=0;}
      }
      syncPushableVolume(obj);
    }
    return {bounces};
  }
  function resetPushableObjects(){
    for(const obj of pushableObjects){
      obj.matrix.set(obj.baseMatrix);
      obj.x=obj.baseX;obj.y=obj.baseY;obj.z=obj.baseZ;
      obj.dx=0;obj.dz=0;
      obj.dirX=0;obj.dirZ=0;obj.speed=0;
      syncPushableVolume(obj);
    }
  }
  function initialSectorFloor(x,z){
    for(const list of [initialVolumes[0],initialVolumes[2]]){
      for(const volume of list){
        if(volume.nativeTop<=5)continue;
        const [lx,ly,lz]=localVolumeCoords(volume,x,5,z);
        const [xmin,xmax,,,zmin,zmax]=volume.bounds;
        if(lx<xmin-500||lx>xmax+500||lz<zmin-500||lz>zmax+500)continue;
        if(volume.planes.length&&volume.planes.every(([a,b,c,d])=>Math.fround(a*lx+b*ly+c*lz+d)<=0))return volume.nativeTop;
      }
    }
    return 0;
  }
  return {ground,playerGround,playerBaseFloor,initialSectorFloor,get fallbackFloor(){return fallbackFloor;},playerValHole,isHolodeckVoidAt,isNativeVoidHole,playerMapLanding,playerFluLanding,dropValHole,dropObjectContact,dropFluContact,dropDynamicPlatformContact,dropDynamicPlatformPosition,
    isRingOfFighter,ringRopeContact,
    isHolodeck,holodeckTiles,findHolodeckTile,damageHolodeckTileAt,setHolodeckTileState,stepHolodeckTiles,
    conveyor,activateConveyor,stepConveyor,carryConveyor,resetConveyor,
    pushableObjects,pushableWorldBounds,findRidingPushable,resolvePushablePlayerOverlap,hitPushableObject,applyPushableObjectSync,stepPushableObjects,resetPushableObjects,
    restorePushableCores,
    monsterInitialFloor,monsterLanding,monsterSideCorrection,monsterMapContact,
    monsterValSupport:(x,y,z)=>nativeMonsterValSupport(monsterValCell(x,z),x,y,z),
    monsterValPreflight:(x,y,z,nextX,nextZ)=>nativeMonsterValSupport(monsterValCell(nextX,nextZ),nextX,y,nextZ),
    updateProjectileVolumes,get projectileVolumes(){return projectileVolumes;},staticObjVolumes,
    dynamicObjects,stepDynamicObjects,restoreDynamicMapFrames,syncDynamicMapFrames,evaluateDynamicObjectContact,dynamicPlatformCarry,blocked,blockedMove,setSectorBounds,getSectorBounds:()=>sectorBounds,volumes,triangles,source:sector.scene.provenance};
}
// p_monimg.bin image names are relative to data/monster ("..\iobjs\x" is an
// interactive object). Exported models are research/assets/sector-<stem>.json.
export function sectorImageStem(image){return String(image).split(/[\\/]/).pop();}
export function sectorModelFile(image){return 'sector-'+sectorImageStem(image)+'.json';}

export function sectorMercenarySpawn(catalogue,packId,slot,[x,y,z]){
  const definition=sectorMercenaryDefinition(catalogue,packId);
  return definition?{x,y,z,direction:0,id:128+slot,monster:definition.id,definition,image:definition.image,name:definition.name}:null;
}
export function sectorMercenaryDefinition(catalogue,packId){
  const id=catalogue?.packs[packId];
  return id==null?null:catalogue.records.find(record=>record.id===id)??null;
}
export function baseMercenaryDefinition(catalogue,packId){
  if(!catalogue||!packId)return null;
  const baseId=catalogue.basePacks?.[packId];
  if(baseId!=null){
    const rec=catalogue.baseRecords?.find(record=>record.id===baseId)??catalogue.records?.find(record=>record.id===baseId);
    if(rec)return rec;
  }
  return sectorMercenaryDefinition(catalogue,packId);
}
// Native 0x552460: Base mercenaries (id < 16) and Base objectives (id >= 16, defs 1000..1003)
// scale HP/attack from room player averages × p_monai.bin fields[14..17] / 100.
export function nativeBaseRoomStatAverages(players=[]){
  let sumHp=0,sumMin=0,sumMax=0,count=0;
  for(const p of players){
    if(!p)continue;
    const c=p.character??p;
    const hp=Number(c.maxHp??c.hp);
    const minAtk=Number(c.attackMin);
    const maxAtk=Number(c.attackMax);
    sumHp+=Number.isFinite(hp)&&hp>0?hp:1000;
    sumMin+=Number.isFinite(minAtk)&&minAtk>0?minAtk:40;
    sumMax+=Number.isFinite(maxAtk)&&maxAtk>0?maxAtk:60;
    count++;
  }
  return {
    avgHp:count>0?Math.trunc(sumHp/count):1000,
    avgMin:count>0?Math.trunc(sumMin/count):40,
    avgMax:count>0?Math.trunc(sumMax/count):60,
  };
}
export function nativeBaseNpcStats(definition,averages={}){
  const avgHp=Number.isFinite(averages.avgHp)&&averages.avgHp>0?averages.avgHp:1000;
  const avgMin=Number.isFinite(averages.avgMin)&&averages.avgMin>0?averages.avgMin:40;
  const avgMax=Number.isFinite(averages.avgMax)&&averages.avgMax>0?averages.avgMax:60;
  const f=definition?.fields??[];
  return {
    maxHp:Math.max(1,Math.trunc((Number(f[14])||80)*avgHp/100)),
    attackMin:Math.max(1,Math.trunc((Number(f[15])||100)*avgMin/100)),
    attackMax:Math.max(1,Math.trunc((Number(f[16])||100)*avgMax/100)),
    rangedDamage:Math.max(0,Math.trunc((Number(f[17])||0)*avgMax/100)),
  };
}
// Native 0x4c6970 + 0x551bc0 + 0x552460: Base mode loads both equipment[15] & [16]
// (Gigas & Coin packs via mercinfo.bin column 3) into NPC slots 0..15 at markers 8..23
// and scales HP/attack from room player averages × p_monai.bin fields[14..17] / 100.
export function baseMercenarySpawns(catalogue,sector,world,players=[]){
  if(!catalogue||!sector?.scene?.markers?.length||!Array.isArray(players)||!players.length)return [];
  const activePlayers=players.filter(p=>p&&Number.isInteger(p.slot)).sort((a,b)=>a.slot-b.slot);
  if(!activePlayers.length)return [];
  const averages=nativeBaseRoomStatAverages(activePlayers);
  const {tileSize:size,width,height,markers}=sector.scene;
  const spawnAt=npcId=>{
    const marker=markers[npcId+8]??markers[npcId]??markers[0];
    if(!marker)return {x:0,y:0,z:0,direction:0};
    const x=size/2+(marker.cell%width)*size-width*size/2;
    const z=height*size/2-(size/2+Math.floor(marker.cell/height)*size);
    const floor=world?nearbyFloor(world,x,z):NaN;
    return {x,y:Number.isFinite(floor)?floor:0,z,direction:(marker.direction+6)&7};
  };
  let team1Order=0,team2Order=0;
  const out=[];
  for(const p of activePlayers){
    const baseTeam=((p.position??0)&1)?2:1;
    const spawnOrder=baseTeam===1?team1Order++:(4+team2Order++);
    if(spawnOrder>=8)continue;
    const equipment=p.character?.equipment??p.equipment;
    const slots=spawnOrder<4?[spawnOrder,spawnOrder+4]:[spawnOrder+4,spawnOrder+8];
    const packIds=[equipment?.[15]??0,equipment?.[16]??0];
    for(let i=0;i<2;i++){
      const packId=packIds[i];
      if(!packId)continue;
      const definition=baseMercenaryDefinition(catalogue,packId);
      if(!definition)continue;
      const npcId=slots[i];
      const pos=spawnAt(npcId);
      const {maxHp,attackMin,attackMax,rangedDamage}=nativeBaseNpcStats(definition,averages);
      out.push({
        id:npcId,
        monster:definition.id,
        definition,
        image:definition.image,
        name:definition.name,
        x:pos.x,y:pos.y,z:pos.z,markerY:pos.y,
        direction:pos.direction,
        team:baseTeam,
        ownerSlot:p.slot,
        isBaseMercenary:true,
        baseMaxHp:maxHp,
        attackMin,
        attackMax,
        rangedDamage,
      });
    }
  }
  return out;
}
// Sector title from the map_planet.bin name ("[Lv3]Training-Ring" -> "Training Ring").
export function sectorTitle(mapRecord){
  if(!mapRecord||mapRecord.wireId===0)return 'Training Camp';
  return String(mapRecord.name??'Sector').replace(/^\[[^\]]*\]\s*/,'').replace(/-/g,' ');
}
// Later dungeon scripts list unused spawn indices with monster -1 (and some
// block lists name them). Native spawning creates nothing for those rows.
export function sectorSpawnUnused(sector,id){
  const row=sector.dungeon.spawns.find(s=>s.id===id);
  return !row||row.monster<0;
}
function nearbyFloor(world,x,z){
  let y=world.ground(x,z);
  if(Number.isFinite(y))return y;
  if(world.playerGround){y=world.playerGround(x,z,Infinity,0,0);if(Number.isFinite(y))return y;}
  // Markers are cell centres; probe the surrounding half cells for a floor.
  for(const r of [16,32,48])for(let k=0;k<8;k++){
    const a=k*Math.PI/4,h=world.ground(x+Math.cos(a)*r,z+Math.sin(a)*r);
    if(Number.isFinite(h))return h;
  }
  return NaN;
}
export function sectorMonsterSpawns(sector,world,ids){
  const reserved=new Set(sector.dungeon.blocks.flatMap(block=>block.exceptional));
  return ids.filter(id=>!sectorSpawnUnused(sector,id)).map(id=>{
    const spawn=sector.monsterPlacements.find(p=>p.id===id);
    if(!spawn)throw Error('Missing native monster placement');
    const definition=sector.monsterDefinitions.records.find(d=>d.id===spawn.monster);
    if(!definition)throw Error('Missing native monster definition');
    const [x,markerY,z]=spawn.position,y=sector.id?nearbyFloor(world,x,z):world.ground(x,z);
    if(!Number.isFinite(y)&&!reserved.has(id))throw Error('Native monster marker has no recovered floor');
    return {id,monster:spawn.monster,image:definition.image,name:definition.name,x,y:Number.isFinite(y)?y:0,z,markerY,direction:spawn.direction,
      team:spawn.team??0,reserved:!Number.isFinite(y)};
  });
}
// 0x448e60: 20-row x 8-slot Individual/Sector spawn permutation table and Team/Base table.
export const NATIVE_INDIVIDUAL_SPAWN_TABLE=[
  [0,1,2,3,4,5,6,7],[7,6,5,4,3,2,1,0],[1,2,3,4,5,6,7,0],[6,5,4,3,2,1,0,7],
  [2,3,4,5,6,7,0,1],[5,4,3,2,1,0,7,6],[3,4,5,6,7,0,1,2],[4,3,2,1,0,7,6,5],
  [4,5,6,7,0,1,2,3],[3,2,1,0,7,6,5,4],[5,6,7,0,1,2,3,4],[2,1,0,7,6,5,4,3],
  [6,7,0,1,2,3,4,5],[1,0,7,6,5,4,3,2],[7,0,1,2,3,4,5,6],[0,7,6,5,4,3,2,1],
  [0,2,4,6,1,3,5,7],[7,5,3,1,6,4,2,0],[1,3,5,7,0,2,4,6],[6,4,2,0,7,5,3,1],
];
export const NATIVE_TEAM_SPAWN_TABLE=[
  [0,1,2,3,3,3,3,3],
  [4,5,6,7,7,7,7,7],
];
function resolveSpawnFloor(world,x,z,preferLow=false){
  // Native FUN_004ac0b0(x, z): probe kind=0 OBJ then kind=2 FLU volumes at
  // (x, 5.0, z) with radius 0; if 5.0 < volume.height, spawn at volume.height.
  // This places Login (battle-0) Individual spawns atop the Y=127 FLU ring
  // while keeping Wasteland (battle-1) Team spawns below Y=285 overhangs.
  if(world?.volumes?.length){
    for(const kind of [0,2]){
      for(const v of world.volumes){
        if(v.kind===kind&&v.height>5&&containsVolume(v,x,z,0,5))return v.height;
      }
    }
  }
  if(preferLow){
    const nearY=world.playerGround?world.playerGround(x,z,72,0,0):world.ground(x,z,72);
    if(Number.isFinite(nearY)&&!world.blocked?.(x,z,nearY,0,false))return nearY;
  }
  const lowY=world.playerGround?world.playerGround(x,z,72,0,0):world.ground(x,z,72);
  if(Number.isFinite(lowY))return lowY;
  const highY=world.playerGround?world.playerGround(x,z,SETTINGS.stepHeight+MAX_WALKABLE_FLOOR_Y,0,MAX_WALKABLE_FLOOR_Y):world.ground(x,z,MAX_WALKABLE_FLOOR_Y);
  if(Number.isFinite(highY))return highY;
  return lowY;
}
function resolveUnblockedSpawn(world,x,y,z,radius=53,preferLow=false){
  if(!world?.blocked||!world.blocked(x,z,y,radius,false))return [x,y,z];
  for(const dist of [16,32,48,64,96,128,160,192]){
    for(let a=0;a<16;a++){
      const angle=a*(Math.PI/8);
      const nx=x+Math.cos(angle)*dist,nz=z+Math.sin(angle)*dist;
      const ny=resolveSpawnFloor(world,nx,nz,preferLow);
      if(Number.isFinite(ny)&&Math.abs(ny-y)<=48&&!world.blocked(nx,nz,ny,radius,false)){
        return [nx,ny,nz];
      }
    }
  }
  return [x,y,z];
}
export function matchPlayerStart(sector,{rule=2,slot=0,position=0,seed=0,teamIndex=0,world=null}={}){
  if(rule===2)return sectorPlayerStart(sector,slot,world,seed);
  if(!sector){return {position:[...SETTINGS.spawn],facing:0,direction:0};}
  const starts=rule===0&&(sector.individualStarts?.length)?sector.individualStarts:(sector.playerStarts??[]);
  if(!starts.length)return {position:[...SETTINGS.spawn],facing:0,direction:0};
  let markerSlot=Math.max(0,slot|0)%starts.length;
  if(rule===0){
    const row=NATIVE_INDIVIDUAL_SPAWN_TABLE[Math.abs(seed|0)%NATIVE_INDIVIDUAL_SPAWN_TABLE.length];
    markerSlot=row[Math.max(0,slot|0)&7]%starts.length;
  }else if(rule===1||rule===3){
    const team=(position&1)?2:1;
    const flip=rule===3?0:(seed&1);
    const side=team===1?flip:(flip^1);
    markerSlot=NATIVE_TEAM_SPAWN_TABLE[side][Math.max(0,Math.min(7,teamIndex|0))]%starts.length;
  }
  const chosen=starts[markerSlot]??starts[0];
  const floorAt=([x,,z])=>resolveSpawnFloor(world,x,z,false);
  const isSafeStart=candidate=>{
    if(!Number.isFinite(floorAt(candidate)))return false;
    if(world.isHolodeck){
      const tile=world.findHolodeckTile?.(candidate[0],0,candidate[2],26);
      if(tile&&tile.resource>=5)return false;
    }
    return true;
  };
  let pos=chosen.position;
  if(world){
    if(!isSafeStart(pos)){
      const fallback=starts.find(s=>isSafeStart(s.position))??starts.find(s=>Number.isFinite(floorAt(s.position)));
      if(fallback)pos=fallback.position;
    }
    const y=floorAt(pos);
    const sy=Number.isFinite(y)?y:0;
    pos=resolveUnblockedSpawn(world,pos[0],sy,pos[2],26,false);
  }else{
    pos=[pos[0],0,pos[2]];
  }
  const dir=chosen.direction??0;
  return {position:pos,direction:dir,facing:dir*Math.PI/4};
}
// Sector opening and stock revival use the authored marker and raw height query.
export function sectorPlayerSpawn(sector,slot=0,world=null,seed=0){
  return sectorPlayerStart(sector,slot,world,seed).position;
}
function sectorPlayerStart(sector,slot,world,seed){
  if(!sector?.playerStarts?.length)return {position:[...SETTINGS.spawn],facing:0,direction:0};
  const row=NATIVE_INDIVIDUAL_SPAWN_TABLE[Math.abs(seed|0)%NATIVE_INDIVIDUAL_SPAWN_TABLE.length];
  const chosen=sector.playerStarts[row[Math.max(0,slot|0)&7]%sector.playerStarts.length];
  const [x,,z]=chosen.position;
  const direction=chosen.direction??0;
  return {position:[x,world?.initialSectorFloor?.(x,z)??0,z],direction,facing:direction*Math.PI/4};
}
export function initialMonsterSpawns(sector,world){return sectorMonsterSpawns(sector,world,sector.dungeon.blocks[0].valid);}
export class SectorSimulation{
  constructor(world,{speed=1000,radius=53,walkPerTick=10.4,runPerTick=14.133333,spawn=SETTINGS.spawn,motion=null,spawnFacing=Math.PI,useAuthoredSpawnHeight=false}={}){
    if(!Number.isInteger(speed)||speed< -0x80000000||speed>0x7fffffff)throw Error('Invalid native player movement speed');
    this.world=world;this.radius=radius;this.speed=speed;this.walkPerTick=walkPerTick;this.runPerTick=runPerTick;this.spawn=[...spawn];this.motion=motion;this.respawns=0;
    this.spawnFacing=spawnFacing;this.useAuthoredSpawnHeight=useAuthoredSpawnHeight;
    this.counterGuardAbility=0;this.guardTurnAbility=0;this.runStopAbility=0;this.wingRunAbility=0;this.activeSkillFlags=null;this.transformed=false;this.reset();
  }
  reset(){
    [this.x,this.y,this.z]=this.spawn;
    const floor=this.useAuthoredSpawnHeight?this.y:this.floorAt(this.x,this.z,this.y+SETTINGS.stepHeight);
    if(!Number.isFinite(floor))throw Error('Sector spawn has no recovered floor');
    this.y=floor;this.vy=0;this.grounded=true;this.bodyAscentBlocked=false;this.group=0;this.frameTime=0;this.facing=this.spawnFacing;
    this.lastJump=false;this.lastAttack=false;this.fieldGunChordUsed=false;this.chordState={consumed:false,guardTicks:0,attackTicks:0,jumpTicks:0,transTicks:0};this.simTimeMs=0;this.skillCooldown={ready:true,startMs:0,durationMs:this.skillCooldown?.durationMs??0};this.skillFlight=false;this.queuedAttack=null;this.pendingAttack=null;this.jumpGroup=4;
    this.airAttackUsed=false;this.jumpFlight=null;this.attachedDynamicPlatform=null;this._attachedDynFramePos=null;this.guardImpactCounter=null;this.actionDirection=[0,0];this.motionHistory=[0];this.ledgeFalls=[];this.stepGroups=[];this.vx=0;this.vz=0;this.ledgeFallEnteredThisTick=false;this.lastRopeContact=false;
    this.actionId=(this.actionId??0)+1;
  }
  capturePredictionState(){
    return {
      x:this.x,y:this.y,z:this.z,vx:this.vx,vy:this.vy,vz:this.vz,facing:this.facing,
      grounded:this.grounded,bodyAscentBlocked:this.bodyAscentBlocked,
      group:this.group,frameTime:this.frameTime,jumpGroup:this.jumpGroup,
      jumpFlight:this.jumpFlight?{...this.jumpFlight}:null,
      airAttackUsed:this.airAttackUsed,skillFlight:this.skillFlight,
      skillCooldown:{...this.skillCooldown},
      chordState:{...this.chordState},
      lastJump:this.lastJump,lastAttack:this.lastAttack,fieldGunChordUsed:this.fieldGunChordUsed,
      queuedAttack:this.queuedAttack?{direction:this.queuedAttack.direction?[...this.queuedAttack.direction]:null}:null,
      pendingAttack:this.pendingAttack?{direction:this.pendingAttack.direction?[...this.pendingAttack.direction]:null}:null,
      guardImpactCounter:this.guardImpactCounter,
      attachedDynamicPlatform:this.attachedDynamicPlatform?{...this.attachedDynamicPlatform}:null,
      _attachedDynFramePos:this._attachedDynFramePos,
      actionDirection:[...this.actionDirection],
      actionId:this.actionId,
      simTimeMs:this.simTimeMs,
      lastLandedGroup:this.lastLandedGroup??null,
      transformed:this.transformed,
    };
  }
  restorePredictionState(snap){
    if(!snap)return;
    this.x=snap.x;this.y=snap.y;this.z=snap.z;
    this.vx=snap.vx??0;this.vy=snap.vy??0;this.vz=snap.vz??0;
    this.facing=snap.facing;
    this.grounded=Boolean(snap.grounded);
    this.bodyAscentBlocked=Boolean(snap.bodyAscentBlocked);
    this.group=snap.group;
    this.frameTime=snap.frameTime;
    this.jumpGroup=snap.jumpGroup;
    this.jumpFlight=snap.jumpFlight?{...snap.jumpFlight}:null;
    this.airAttackUsed=Boolean(snap.airAttackUsed);
    this.skillFlight=Boolean(snap.skillFlight);
    if(snap.skillCooldown)this.skillCooldown={...snap.skillCooldown};
    if(snap.chordState)this.chordState={...snap.chordState};
    this.lastJump=Boolean(snap.lastJump);
    this.lastAttack=Boolean(snap.lastAttack);
    this.fieldGunChordUsed=Boolean(snap.fieldGunChordUsed);
    this.queuedAttack=snap.queuedAttack?{direction:snap.queuedAttack.direction?[...snap.queuedAttack.direction]:null}:null;
    this.pendingAttack=snap.pendingAttack?{direction:snap.pendingAttack.direction?[...snap.pendingAttack.direction]:null}:null;
    this.guardImpactCounter=snap.guardImpactCounter??null;
    this.attachedDynamicPlatform=snap.attachedDynamicPlatform?{...snap.attachedDynamicPlatform}:null;
    this._attachedDynFramePos=snap._attachedDynFramePos??null;
    this.actionDirection=snap.actionDirection?[...snap.actionDirection]:[0,0];
    if(snap.actionId!==undefined)this.actionId=snap.actionId;
    if(snap.simTimeMs!==undefined)this.simTimeMs=snap.simTimeMs;
    this.lastLandedGroup=snap.lastLandedGroup??null;
    if(snap.transformed!==undefined)this.transformed=Boolean(snap.transformed);
  }
  applyDynamicPlatformCarry(carry){
    if(!carry?.inside){
      this.attachedDynamicPlatform=null;
      this._attachedDynFramePos=null;
      return false;
    }
    if(this.attachedDynamicPlatform&&this.attachedDynamicPlatform.frame===carry.frame&&
      (carry.framePos===undefined||this._attachedDynFramePos===carry.framePos))return true;
    if(carry.dx||carry.dz){
      const nx=this.x+carry.dx,nz=this.z+carry.dz;
      const checkY=this.grounded?carry.platformY:Math.max(this.y+carry.dy,carry.platformY);
      if(!this.world.blocked(nx,this.z,checkY,this.radius))this.x=nx;
      if(!this.world.blocked(this.x,nz,checkY,this.radius))this.z=nz;
    }
    if(this.grounded){
      this.y=carry.platformY;
      this.vy=0;
    }else if(this.jumpFlight||this.skillFlight||[4,5,6,11,12,13,59,63,76].includes(this.group)){
      this.y+=carry.dy;
      if(this.jumpFlight)this.jumpFlight.baseY+=carry.dy;
      if(this.vy<=0&&this.y<=carry.platformY){
        this.y=carry.platformY;
        this.vy=0;
        this.grounded=true;
        this.jumpFlight=null;
        this.skillFlight=false;
      }
    }else if(this.y<carry.platformY&&this.y>=Math.min(carry.platformY,carry.prevPlatformY)-28){
      this.y=carry.platformY;
    }
    if(!this.attachedDynamicPlatform){
      this.attachedDynamicPlatform={slot:carry.slot,boneLower:carry.boneLower,frame:carry.frame};
    }else{
      this.attachedDynamicPlatform.frame=carry.frame;
    }
    this._attachedDynFramePos=carry.framePos??null;
    return true;
  }
  floorAt(x,z,ceiling,y=this.y){
    if(y<0&&ceiling<0){
      const base=this.world.playerBaseFloor?.(x,z);
      if(base!=null)return base;
    }
    return this.world.playerGround?this.world.playerGround(x,z,ceiling,this.radius,y):this.world.ground(x,z,ceiling);
  }
  isContinuousSlopeStep(oldX,oldZ,oldY,floor){
    if(!this.world?.triangles?.length||oldY-floor>SETTINGS.stepHeight*2)return false;
    const midFloor=this.floorAt((oldX+this.x)/2,(oldZ+this.z)/2,oldY+SETTINGS.stepHeight,oldY);
    return Number.isFinite(midFloor)&&oldY-midFloor<=SETTINGS.stepHeight&&midFloor-floor<=SETTINGS.stepHeight&&midFloor<=oldY+1e-3&&floor<=midFloor+1e-3;
  }
  beginGuardImpact(){this.guardImpactCounter=0;}
  mixedNpcFluResponse(x,z,previousY,proposedY,group,flu,stationary=false,from=null){
    if(!flu||!this.sectorNpcContact||ACTIVE_SKILL_FALL_GROUPS.includes(group))return null;
    if(!this.sectorNpcContact(x,previousY,z,proposedY,stationary?null:from))return null;
    if(stationary&&(proposedY===previousY||group===0))return {stationaryBody:true};
    const obj=nativeObjContact(this.world.volumes,x,z,previousY,proposedY,this.radius);
    if(!obj)return null;
    // 0x5daac0: the OBJ classifier selects the three-way response.
    if(obj.type===1)return {landing:{y:obj.y,volume:obj.volume,waitForClip:flu.type!==3}};
    return {objType:obj.type};
  }
  applyMixedNpcFluObjPosition(type,previousY,proposedY,origin){
    // Type 2 requires a positive, equal-height proposal, which yields FLU
    // type 2. The finalizer's FLU-type-3 gate therefore leaves position alone.
    this.x=origin?.x??this.x;
    this.z=origin?.z??this.z;
    this.bodyAscentBlocked=false;
    this.recoilBodyEscapeBlocked=false;
    if(type===2){this.y=previousY;return false;}
    // OBJ type 3 copies the vertical proposal with no lateral probe.
    if(this.externalControl){
      const placed=nativeExternalControlPosition(this.externalControl.anchor,nativeExternalControlTranslation(this.externalControl));
      if(!placed)throw Error('Missing original external-control position');
      this.x=placed.x;this.z=placed.z;proposedY=placed.y;
    }
    this.y=proposedY<=5?0:proposedY;
    if(this.y!==previousY)this.grounded=false;
    return !!this.externalControl||this.y===0;
  }
  resolveBodyHeight(previousY,proposedY,group=this.group,floor=-Infinity,motionOrigin=null,stationary=false){
    const contact=this.bodyHeightContact?.(previousY,proposedY,group,floor,motionOrigin,stationary);
    this.bodyAscentBlocked=!!contact?.blockAscent;
    this.recoilBodyEscapeBlocked=!!contact?.recoilBodyEscapeBlocked;
    if(!contact)return proposedY;
    if(!stationary)this.grounded=false;
    if(contact.cancelFlight){this.jumpFlight=null;this.vy=0;this.actionDirection=[0,0];this.cancelBufferedInput();this.setGroup(0);}
    return contact.y;
  }
  clipLength(group=this.group){
    const len=this.motion?.groups[group]?.length;
    return len>0?len:(this.motion?.groups[0]?.length>0?this.motion.groups[0].length:30);
  }
  get motionFrame(){return Math.min(Math.floor((this.frameTime+1e-9)*SETTINGS.updatesPerSecond),this.clipLength()-1);}
  setGroup(group){
    if(this.group===group)return;
    this.group=group;this.frameTime=0;this.pendingAttack=null;this.actionId++;this.motionHistory.push(group);
    if(this.motionHistory.length>24)this.motionHistory.shift();
    this.stepGroups?.push(group);
  }
  cancelBufferedInput(){this.queuedAttack=null;this.pendingAttack=null;this.lastJump=false;this.lastAttack=false;this.fieldGunChordUsed=false;this.chordState={consumed:false,guardTicks:0,attackTicks:0,jumpTicks:0,transTicks:0};}
  beginLedgeFall(){
    if(!this.motion)return false;
    // FUN_00481d70 (0x481d70): +0x844 selects the fall. Both +0x848 and +0x85c
    // become trunc(destination clip length/2)+1. Unlisted actions are unchanged.
    // Stationary jump 4: 0, 1, 3, 14, 28, 31, 58, 61, 62, 64, 73.
    // Moving jump 5: 2, 7, 8, 9, 10, 75.
    const group=[2,7,8,9,10,75].includes(this.group)?5:[0,1,3,14,28,31,58,61,62,64,73].includes(this.group)?4:null;
    if(group==null)return false;
    const counter=Math.trunc(this.clipLength(group)/2)+1;
    this.jumpGroup=group;this.jumpFlight={group,age:counter/SETTINGS.updatesPerSecond,baseY:this.y,entry:'ledge'};
    this.airAttackUsed=false;this.grounded=false;this.vy=0;
    this.queuedAttack=null;this.pendingAttack=null;
    this.actionDirection=group===5?[-Math.sin(this.facing),-Math.cos(this.facing)]:[0,0];
    this.setGroup(group);this.frameTime=counter/SETTINGS.updatesPerSecond;this.ledgeFallEnteredThisTick=true;
    this.ledgeFalls.push({group,counter,x:this.x,y:this.y,z:this.z});if(this.ledgeFalls.length>8)this.ledgeFalls.shift();
    return true;
  }
  move(dx,dz,distance,bodyHeightAt=null){
    const count=Math.max(1,Math.ceil(Math.abs(distance)/(this.radius/3)));
    const keepHeading=ACTIVE_SKILL_SLIDE_GROUPS.includes(this.group)&&dx!==0&&dz!==0;
    const includeFlu=!bodyHeightAt&&!this.world.blocked(this.x,this.z,this.y,this.radius,true);
    const checkBlocked=(fromX,fromZ,toX,toZ)=>this.world.blockedMove
      ?this.world.blockedMove(fromX,fromZ,toX,toZ,this.y,this.radius,includeFlu)
      :this.world.blocked(toX,toZ,this.y,this.radius,includeFlu);
    for(let i=0;i<count;i++){
      let nx=this.x+dx*distance/count,nz=this.z+dz*distance/count;
      if(keepHeading){
        const bx=checkBlocked(this.x,this.z,nx,this.z);
        const bz=checkBlocked(this.x,this.z,this.x,nz);
        const bxz=checkBlocked(this.x,this.z,nx,nz);
        if(bx||bz||bxz){
          if(this.world.isRingOfFighter&&(this.world.ringRopeContact?.(nx,this.y,this.z,this.radius)||this.world.ringRopeContact?.(this.x,this.y,nz,this.radius)||this.world.ringRopeContact?.(nx,this.y,nz,this.radius)))this.lastRopeContact=true;
          nx=this.x;nz=this.z;
        }
      }else{
        if(checkBlocked(this.x,this.z,nx,this.z)){
          if(this.world.isRingOfFighter&&this.world.ringRopeContact?.(nx,this.y,this.z,this.radius))this.lastRopeContact=true;
          nx=this.x;
        }
        if(checkBlocked(nx,this.z,nx,nz)){
          if(this.world.isRingOfFighter&&this.world.ringRopeContact?.(nx,this.y,nz,this.radius))this.lastRopeContact=true;
          nz=this.z;
        }
      }
      // Native358/610/611 reject the ordinary side contact's horizontal
      // proposal. Keep terrain axis sliding/substeps as the existing adapter,
      // but commit both horizontal coordinates together for body contacts.
      if(!this.bodyBlocked?.(nx,this.y,nz,bodyHeightAt?.(nx,nz)??this.y)){this.x=nx;this.z=nz;}
    }
  }
  frameMovement(){
    const clip=this.motion?.groups[this.group];
    return clip?this.motion.frameMovementParameters[clip.first+this.motionFrame]:0;
  }
  comboWindowOpen(){
    const clip=this.motion?.groups[this.group];
    if(!clip||this.group<7||this.group>9)return false;
    // 589a60 requires flag 5e8; the sector movement path sets it when the
    // first BON metadata byte becomes nonzero. It then stays ready for the clip.
    return this.motion.frameMetadata.slice(clip.first,clip.first+this.motionFrame+1).some(bytes=>bytes[0]!==0);
  }
  step(input,dt){
    if(!Number.isFinite(dt)||dt<=0)return;dt=Math.min(dt,.1);
    this.stepGroups=[];this.ledgeFallEnteredThisTick=false;this.lastRopeContact=false;
    if(this.attachedDynamicPlatform){
      const carry=this.world.dynamicPlatformCarry?.(this.attachedDynamicPlatform,this.x,this.z,this.radius,this._attachedDynFramePos);
      this.applyDynamicPlatformCarry(carry);
    }
    const oldStepX=this.x,oldStepZ=this.z;
    let dx=Number(!!input.right)-Number(!!input.left),dz=Number(!!input.up)-Number(!!input.down);
    const moving=Math.hypot(dx,dz)>0;if(moving){const length=Math.hypot(dx,dz);dx/=length;dz/=length;}
    const jumpPressed=input.jumpPressed??(input.jump&&!this.lastJump);
    const attackPressed=input.attackPressed??(input.attack&&!this.lastAttack);
    this.lastJump=!!input.jump;this.lastAttack=!!input.attack;
    this.simTimeMs+=dt*1000;
    const nowMs=Math.floor(this.simTimeMs+1e-6)>>>0;
    const chordCode=nativeInputChordStep(this.chordState,{guard:!!input.guard,attack:!!(input.attack||attackPressed),jump:!!(input.jump||jumpPressed),transform:!!(input.transform||input.transformPressed)});
    if(isSectorEmoteGroup(this.group)&&(moving||jumpPressed||attackPressed||input.guard))this.setGroup(0);
    // Accept fresh Attack edges throughout a Guard hold even if 4514f0's latch
    // was consumed earlier during a non-ready pose (attack, jump, brake, guard
    // entry, or another chord). Keep 4514f0's hold latch for Jump/Transform
    // chords and 49a2c0's ready-pose/ammo/normal-form check.
    if(!input.guard)this.fieldGunChordUsed=false;
    const gunChord=!!this.fieldGun&&(chordCode===1||(input.guard&&attackPressed));

    // 49a2c0 / 4514f0 / 48c390: input code 2 (guard + jump) starts the equipped
    // active skill when slot-1 cooldown is ready, before ordinary dispatch.
    // Accept fresh Jump edges throughout a Guard hold (keeping Attack > Jump
    // priority) even if 4514f0's latch was consumed earlier by a Field-Gun shot
    // or during a non-ready pose.
    const skillInputCode=nativeSkillInputCode(input,jumpPressed,chordCode)||(chordCode===0&&input.guard&&jumpPressed&&!attackPressed?2:0);
    const skillAction=nativeActiveSkillReady(this.skillCooldown,nowMs)?nativeActiveSkillAction(this.activeSkillFlags,{group:this.group,transformed:this.transformed,code:skillInputCode}):null;
    const rushCancel=nativeRushCancelAction({group:this.group,tick:this.motionFrame,jumpPressed,attackPressed,transformed:this.transformed,wingRunAbility:this.wingRunAbility});
    if(skillAction!==null&&this.motion?.groups[skillAction]){
      nativeStartActiveSkillCooldown(this.skillCooldown,nowMs);
      this.actionDirection=[0,0];this.queuedAttack=null;this.pendingAttack=null;
      if(ACTIVE_SKILL_FALL_GROUPS.includes(skillAction)){
        this.jumpFlight=null;this.skillFlight=true;this.grounded=false;this.vy=0;
      }else if(ACTIVE_SKILL_UPPER_GROUPS.includes(skillAction)){
        this.skillFlight=false;this.jumpFlight=this.motion?{group:skillAction,age:0,baseY:this.y}:null;this.grounded=false;this.vy=0;
      }
      this.setGroup(skillAction);
    }else if(rushCancel!==null){
      this.queuedAttack=null;this.pendingAttack=null;this.skillFlight=false;
      if([6,76,13].includes(rushCancel)){
        this.jumpGroup=rushCancel===13?(this.wingRunAbility&&!this.transformed?76:6):rushCancel;
        this.airAttackUsed=rushCancel===13;
        this.jumpFlight=this.motion?{group:this.jumpGroup,age:0,baseY:this.y}:null;
        this.grounded=false;this.vy=0;this.actionDirection=[-Math.sin(this.facing),-Math.cos(this.facing)];
        this.setGroup(rushCancel);
      }else{
        this.actionDirection=[-Math.sin(this.facing),-Math.cos(this.facing)];
        this.setGroup(rushCancel);
      }
    }
    // Native 490450/4905c0 advance/select four attack stages. 4874c0
    // consumes one buffered continuation at the end of groups 7, 8 and 9.
    if(gunChord&&this.motion?.groups[FIELD_GUN_ACTION]&&
        nativeFieldGunReady(this.group,this.transformed,this.fieldGun?.ammo??0)){
      this.actionDirection=[0,0];this.queuedAttack=null;
      this.fieldGunChordUsed=true;
      this.setGroup(FIELD_GUN_ACTION);
    }else if(skillAction!==null||rushCancel!==null||ACTIVE_SKILL_GROUPS.includes(this.group)){
      // Skill clips are finite: only Rush 61/62/64 supports mid-clip cancels above.
    }else if([27,28,29,31].includes(this.group)){
      // Native705: release interrupts entry/hold into29. Other input waits
      // through the release clip; the ordinary guard keeps its facing.
      if(this.group!==29&&!input.guard)this.setGroup(29);
      else if([28,31].includes(this.group)&&input.guard&&!this.transformed&&this.guardTurnAbility&&moving){
        const facing=Math.atan2(-dx,-dz);
        // 49a2c0: an equipped turn ability changes direction and re-enters27;
        // it never translates the guarded player or restarts on the same aim.
        if(Math.abs(Math.atan2(Math.sin(facing-this.facing),Math.cos(facing-this.facing)))>1e-9){this.facing=facing;this.setGroup(27);this.actionDirection=[0,0];}
      }
    }else if(isSectorEmoteGroup(this.group)){
      // The emote owns the idle pose until the clip ends or a control interrupts it.
    }else if([3,14,FIELD_GUN_ACTION,33,73].includes(this.group)){
      // 49a2c0 has no ordinary movement/jump/attack cancel branch for these
      // finite actions. They keep their authored motion and current facing.
    }else if(this.group>=7&&this.group<=10){
      if(attackPressed&&this.group<10&&!this.queuedAttack)this.pendingAttack={direction:moving?[dx,dz]:null};
      if(!input.attack)this.pendingAttack=null;
      if(this.pendingAttack&&this.comboWindowOpen()){
        this.queuedAttack=this.pendingAttack;this.pendingAttack=null;
      }
    }else if(this.grounded||(!this.jumpFlight&&[0,1,2,75].includes(this.group))){
      //5dcbe0's no-candidate landing requests idle via499070 without
      //teleporting the player to a floor.249/49a2c0 dispatch input by action;
      //idle/walk/run must accept input even while the floor adapter reports
      //airborne. Otherwise a cancelled stationary4 traps the player forever
      //in an air-input branch that cannot supply horizontal travel.
      if(input.guard&&[0,1].includes(this.group)){this.setGroup(27);this.actionDirection=[0,0];this.queuedAttack=null;this.pendingAttack=null;}
      else if(jumpPressed&&this.grounded){
        this.jumpGroup=moving?(input.run?nativeRunJumpGroup(this.transformed,this.wingRunAbility):5):4;this.airAttackUsed=false;
        this.actionDirection=moving?[dx,dz]:[0,0];
        if(moving)this.facing=Math.atan2(-dx,-dz);
        this.jumpFlight=this.motion?{group:this.jumpGroup,age:0,baseY:this.y}:null;
        this.vy=this.motion?0:SETTINGS.jumpSpeed;this.grounded=false;
        this.setGroup(attackPressed?nativeJumpAttackGroup(this.jumpGroup):this.jumpGroup);
        this.airAttackUsed=!!attackPressed;
      }else if(attackPressed){
        this.actionDirection=moving?[dx,dz]:[0,0];
        if(moving)this.facing=Math.atan2(-dx,-dz);
        this.setGroup(input.run&&moving?14:7);
      }else if(this.group!==14){
        if([2,75].includes(this.group)&&!moving)this.setGroup(nativeRunStopGroup(this.transformed,this.runStopAbility));
        else if(moving){this.facing=Math.atan2(-dx,-dz);this.actionDirection=[dx,dz];this.setGroup(input.run?nativeRunGroup(this.transformed,this.wingRunAbility):1);}
        else this.setGroup(0);
      }
    }else if(!this.grounded){
      // Preserve the jump clock and velocity when switching to its attack clip.
      if(attackPressed&&!this.airAttackUsed){this.airAttackUsed=true;this.setGroup(nativeJumpAttackGroup(this.jumpGroup));}
      if(moving){this.facing=Math.atan2(-dx,-dz);if(this.jumpGroup!==4)this.actionDirection=[dx,dz];}
    }

    let movement=0,direction=this.actionDirection;
    // 368 case 0x4b is case 2's formula (same speed and BON parameter).
    if([1,2,75].includes(this.group)){movement=nativeScaledPlayerTravel(this.group===1?this.walkPerTick:this.runPerTick,this.speed);direction=[dx,dz];}
    else if(this.group===28&&this.guardImpactCounter!==null&&this.motion){
      // Native740: keep animation848; counter85c consumes signed hold-clip
      // floats separately. Clear8cc when the following sample is exactly zero.
      const clip=this.motion.groups[28],rawCounter=this.guardImpactCounter,counter=Math.min(Math.floor(rawCounter+1e-9),clip.length-1);
      movement=this.motion.frameMovementParameters[clip.first+counter];
      direction=[-Math.sin(this.facing),-Math.cos(this.facing)];
      const nextCounter=Math.min(rawCounter+dt*SETTINGS.updatesPerSecond,clip.length-1);
      const nextIdx=Math.min(Math.floor(nextCounter+1e-9),clip.length-1);
      this.guardImpactCounter=nextCounter;
      if(this.motion.frameMovementParameters[clip.first+nextIdx]===0)this.guardImpactCounter=null;
    }
    else if(ACTIVE_SKILL_GROUPS.includes(this.group)){
      if(ACTIVE_SKILL_SLIDE_GROUPS.includes(this.group)){movement=this.frameMovement();direction=[-Math.sin(this.facing),-Math.cos(this.facing)];}
      else if(this.group===66){movement=nativeScaledPlayerTravel(this.walkPerTick,1000);direction=[-Math.sin(this.facing),-Math.cos(this.facing)];}
    }
    else if([3,14,FIELD_GUN_ACTION,73].includes(this.group)){
      // 47f070 applies these signed BON floats unconditionally along current
      // facing; a stale/cleared combo direction does not cancel their travel.
      movement=this.frameMovement();direction=[-Math.sin(this.facing),-Math.cos(this.facing)];
    }
    else if(this.group>=7&&this.group<=10){
      // Ground combo displacement is separately conditional on actionDirection.
      movement=this.frameMovement();
    }
    else if(!this.grounded){
      const parameter=[6,76].includes(this.jumpGroup)?(this.motion?.nativeParameters['46']??this.runPerTick):this.jumpGroup===5?(this.motion?.nativeParameters['42']??this.walkPerTick):0;
      movement=nativeScaledPlayerTravel(parameter,this.speed);
    }
    const oldY=this.y,motionOrigin={x:this.x,z:this.z},flight=this.jumpFlight;
    const rawY=flight?nativePlayerHeightStep(this.motion,flight.group,flight.age,dt,oldY):null;
    // Native368 clamps a proposal below 5 to zero before the volume queries.
    const proposedHeight=flight?(rawY<5?0:rawY):null;
    const volumes=this.world.volumes;
    // Actions 0x11/0x12/0x13 are the recoil tick. This jump uses the
    // default probe, (speed/1000)*BON[34] and +0x854, while +0x5c4 is clear.
    // externalControl is FUN_00491240(player, 0, 0) for +0x5c4 != 0.
    const defaultSideStep=!!(flight&&volumes&&![17,18,19].includes(this.group));
    const contactY=flight?proposedHeight:oldY;
    const fluContactAt=(x,z)=>defaultSideStep||(!flight&&this.grounded&&volumes)?nativeFluContact(volumes,x,z,oldY,contactY,this.radius):null;
    const distance=movement*SETTINGS.updatesPerSecond*dt;
    const stationary=distance===0||(direction[0]===0&&direction[1]===0);
    // Native691 classifies the horizontal proposal using its separate height
    // proposal. Keep bounded terrain/body substeps as the browser adapter.
    const authoredLanding=(x,z,flu,mixed)=>{
      if(mixed)return mixed.landing??null;
      if(flu?.type===3||flu?.type===5)return null;
      return this.world.playerFluLanding?.(x,z,oldY,proposedHeight,this.radius)??this.world.playerMapLanding?.(x,z,oldY,proposedHeight,this.radius);
    };
    // Side and equal-height OBJ responses consume the original proposal. The
    // terrain substeps would clip away a wall entry before it can classify.
    const proposalX=this.x+direction[0]*distance,proposalZ=this.z+direction[1]*distance;
    const baseArb=this.baseModeMotionArbitration?.({
      proposalX,proposalZ,originX:motionOrigin.x,originZ:motionOrigin.z,
      previousY:oldY,proposedY:contactY,rawY,group:this.group,stationary,dt,
      flight:Boolean(flight),
      clipCompleting:this.frameTime+dt+1e-9>=this.clipLength()/SETTINGS.updatesPerSecond,
      fluAt:fluContactAt,
      objAt:(x,z)=>volumes?nativeObjContact(volumes,x,z,oldY,contactY,this.radius):null,
    })??null;
    const proposedObj=baseArb||stationary?null:this.mixedNpcFluResponse(proposalX,proposalZ,oldY,contactY,this.group,fluContactAt(proposalX,proposalZ),false,motionOrigin);
    if(baseArb?.handled&&baseArb.allowHorizontal){
      this.move(...direction,distance,null);
    }else if(!baseArb?.handled&&!baseArb?.stationaryNpc&&!proposedObj?.objType)this.move(...direction,distance,flight?(x,z)=>{
      // Native368 clamps to zero before the 0x48f5e0 / 0x48ecf0 queries. A
      // confirmed authored landing keeps that proposal for the horizontal probe.
      const mapY=rawY<5?0:rawY;
      const flu=fluContactAt(x,z);
      const mixed=this.mixedNpcFluResponse(x,z,oldY,mapY,this.group,flu,stationary,this);
      if(mixed?.objType||authoredLanding(x,z,flu,mixed))return mapY;
      const floor=this.floorAt(x,z,oldY,oldY);
      return Number.isFinite(floor)&&rawY-floor<5?floor:rawY;
    }:null);
    const fluContact=fluContactAt(this.x,this.z);
    const fluSupport=flight?null:fluContact;
    const mixed=baseArb?null:(proposedObj?.objType?proposedObj:this.mixedNpcFluResponse(this.x,this.z,oldY,contactY,this.group,fluContact,stationary,motionOrigin));
    const mapLanding=flight&&!baseArb?authoredLanding(this.x,this.z,fluContact,mixed):null;
    const floor=mapLanding?.y??Math.max(
      this.floorAt(this.x,this.z,oldY+(this.grounded?SETTINGS.stepHeight:0),oldY),
      oldY>0&&fluSupport?.type===2&&Math.abs(oldY-fluSupport.volume.height)<=SETTINGS.stepHeight?fluSupport.volume.height:-Infinity
    );
    if(baseArb?.handled){
      if(flight)flight.age+=dt;
      if(!baseArb.allowHorizontal){this.x=baseArb.x;this.z=baseArb.z;}
      this.y=baseArb.y;
      this.bodyAscentBlocked=Boolean(baseArb.blockAscent);
      this.recoilBodyEscapeBlocked=Boolean(baseArb.recoilBodyEscapeBlocked);
      this.vy=baseArb.vy!==undefined?baseArb.vy:(this.y-oldY)/dt;
      if(baseArb.cancelFlight){
        this.jumpFlight=null;this.vy=0;this.actionDirection=[0,0];this.cancelBufferedInput();this.setGroup(0);
      }else if(flight&&baseArb.land){
        this.vy=0;this.grounded=true;this.jumpFlight=null;
      }else if(baseArb.allowHorizontal){
        this.grounded=false;
      }else if(!flight&&this.y!==oldY){
        const supportFloor=this.floorAt(this.x,this.z,this.y+SETTINGS.stepHeight,this.y);
        this.grounded=Number.isFinite(supportFloor)&&Math.abs(this.y-supportFloor)<=SETTINGS.stepHeight;
      }
    }else if(baseArb?.stationaryNpc||mixed?.stationaryBody){
      if(flight)flight.age+=dt;
      this.y=this.resolveBodyHeight(oldY,contactY,this.group,floor,motionOrigin,true);
      this.vy=0;
    }else if(mixed?.objType){
      if(flight)flight.age+=dt;
      const recover=this.applyMixedNpcFluObjPosition(mixed.objType,oldY,contactY,motionOrigin);
      this.vy=(this.y-oldY)/dt;
      if(flight&&recover&&this.frameTime+dt+1e-9>=this.clipLength()/SETTINGS.updatesPerSecond){
        this.vy=0;this.grounded=true;this.jumpFlight=null;
      }
    }else if(this.jumpFlight){
      // Native536/368: jump counter85c reads the original group's BON float
      // curve, independently of the attack frame counter848. No impulse tuning.
      let proposedY=rawY;this.vy=(proposedY-oldY)/dt;flight.age+=dt;
      if(!mapLanding&&fluContact?.type===5){
        // 0x5db1dc: preserve current position without invoking body height resolution.
        this.x=motionOrigin.x;this.z=motionOrigin.z;this.y=oldY;this.vy=0;this.grounded=false;this.bodyAscentBlocked=false;
      }else if(!mapLanding&&fluContact?.type===3){
        // 00482550(player,0,1,0) copies +0x90c and does not add the forward
        // motion. A free side then adds only the rotated X/Z. The caller
        // stores 0 when that Y is <= DAT_009cdf08 (float 5). Flight stays up.
        // +0x5c4 != 0 replaces that probe with FUN_00491240(player, 0, 0).
        if(this.externalControl){
          const placed=nativeExternalControlPosition(this.externalControl.anchor,nativeExternalControlTranslation(this.externalControl));
          if(!placed)throw Error('Missing original external-control position');
          this.x=placed.x;this.z=placed.z;this.y=placed.y<=5?0:placed.y;
        }else{
          const side=nativeFluSideStep(volumes,motionOrigin.x,oldY,motionOrigin.z,this.facing,nativeScaledPlayerTravel(this.walkPerTick,this.speed)*authoredStepScale(dt),this.radius);
          this.x=motionOrigin.x+(side?.dx??0);this.z=motionOrigin.z+(side?.dz??0);
          this.y=proposedHeight<=5?0:proposedHeight;
        }
        this.vy=(this.y-oldY)/dt;
      }else{
        if(Number.isFinite(floor)&&proposedY-floor<5)proposedY=floor;
        if(mapLanding?.type===2){
          // Query EAX 0 applies the proposal. EAX 1 keeps the pre-move point and
          // the current height. Neither result ends the flight before +0x5c8.
          if(!mapLanding.keepMove){this.x=motionOrigin.x;this.z=motionOrigin.z;this.y=oldY;}
          else this.y=mapLanding.y;
          this.vy=(this.y-oldY)/dt;
        }else if(mapLanding){
          if(mapLanding.dynamicPlatform){
            this.y=mapLanding.y;
            this.bodyAscentBlocked=false;
            this.attachedDynamicPlatform={...mapLanding.dynamicPlatform};
            this._attachedDynFramePos=mapLanding.framePos??null;
          }else{
            // 0x5da1f0 type 1 assigns the kind2 or kind0 height. Local jump landing
            // keeps the pre-move X/Z, matching 0x482680(player,1) after stub 0x482a60.
            this.x=motionOrigin.x;this.z=motionOrigin.z;this.y=mapLanding.y;
            this.bodyAscentBlocked=false;
          }
        }else this.y=this.resolveBodyHeight(oldY,proposedY,this.group,floor,motionOrigin);
        if(this.y!==proposedY)this.vy=(this.y-oldY)/dt;
        // Native body-only type5 clears support without changing the action.
        // A rejected launch sample at floor height must not end its jump clock.
        const waitForClip=mapLanding?.waitForClip&&this.frameTime+dt+1e-9<this.clipLength()/SETTINGS.updatesPerSecond;
        if(!waitForClip&&mapLanding?.type!==2&&!this.bodyAscentBlocked&&this.vy<=0&&Number.isFinite(floor)&&this.y<=floor){this.y=floor;this.vy=0;this.grounded=true;this.jumpFlight=null;}
      }
    }
    else if(this.grounded&&Number.isFinite(floor)&&(oldY-floor<=SETTINGS.stepHeight||(oldY>=-45&&oldY<=SETTINGS.stepHeight&&floor>=-45&&floor<=SETTINGS.stepHeight)||this.isContinuousSlopeStep(oldStepX,oldStepZ,oldY,floor)))this.y=floor;
    // Native 0x5da1f0 applies the current proposal, then 0x481d70 selects the
    // late jump counter. Its first descent is on the next movement update,
    // without lift. Missing floors (-Infinity) also enter native ledge fall so
    // the bot never keeps looping walk/run animations while falling to the void.
    else if(this.beginLedgeFall()){
      // Keep the entry height; the selected counter is consumed next update.
    }
    else if(ACTIVE_SKILL_FALL_GROUPS.includes(this.group)){
      // 47f070 cases 0x3b/0x3f: vertical -50.0f/tick descent until landing;
      // 0x482680 -> 0x491520/0x4915c0 transitions 59 -> 60 and 63 -> 64.
      this.grounded=false;this.vy=-50*SETTINGS.updatesPerSecond;
      const landingObj=this.world.playerFluLanding?.(this.x,this.z,oldY,Math.max(0,this.y-50*SETTINGS.updatesPerSecond*dt),this.radius)??this.world.playerMapLanding?.(this.x,this.z,oldY,Math.max(0,this.y-50*SETTINGS.updatesPerSecond*dt),this.radius);
      const targetFloor=landingObj?.y??floor;
      let proposedY=this.y-50*SETTINGS.updatesPerSecond*dt;
      if(Number.isFinite(targetFloor)&&proposedY<=targetFloor)proposedY=targetFloor;
      this.y=this.resolveBodyHeight(oldY,proposedY,this.group,targetFloor,motionOrigin);
      if(Number.isFinite(targetFloor)&&this.y<=targetFloor){
        this.y=targetFloor;this.vy=0;this.grounded=true;this.skillFlight=false;
        const landedGroup=this.group;
        this.setGroup(this.group===59?60:64);
        this.lastLandedGroup=landedGroup;
      }
    }
    else{this.grounded=false;this.vy-=SETTINGS.gravity*dt;let proposedY=this.y+this.vy*dt;if(this.vy<=0&&Number.isFinite(floor)&&proposedY<=floor)proposedY=floor;this.y=this.resolveBodyHeight(oldY,proposedY,this.group,floor);if(this.vy<=0&&Number.isFinite(floor)&&this.y<=floor){this.y=floor;this.vy=0;this.grounded=true;}}
    if(this.grounded){
      const plat=this.world.evaluateDynamicObjectContact?.(this.x,this.y,this.z,this.radius);
      if(plat?.kind==='platform'&&(plat.object?.mode===0||plat.object?.mode===1)&&Math.abs(this.y-plat.platformY)<=SETTINGS.stepHeight){
        this.attachedDynamicPlatform={slot:plat.object.slot,boneLower:plat.boneLower,frame:plat.frame,framePos:plat.framePos};
        this._attachedDynFramePos=plat.framePos??null;
      }else{
        this.attachedDynamicPlatform=null;
        this._attachedDynFramePos=null;
      }
    }
    if(!this.ledgeFallEnteredThisTick)this.frameTime+=dt;
    this.ledgeFallEnteredThisTick=false;
    if(this.grounded&&playerJumpAnimation(this.group)){this.lastLandedGroup=this.group;this.airAttackUsed=false;this.setGroup(0);}
    else if(playerJumpAnimation(this.group)){
      const holdFrame=this.motion?nativeAirborneHoldFrame(this.motion,this.group):this.clipLength()-1;
      const maxHoldTime=holdFrame/SETTINGS.updatesPerSecond;
      if(this.frameTime>maxHoldTime)this.frameTime=maxHoldTime;
    }else if(this.frameTime+1e-9>=this.clipLength()/SETTINGS.updatesPerSecond){
      if(ACTIVE_SKILL_FALL_GROUPS.includes(this.group)&&!this.grounded){
        // Hold final falling pose at clipLength-1 until landing (0x4874c0..0x48779d).
        this.frameTime=(this.clipLength()-1)/SETTINGS.updatesPerSecond;
      }else if(this.group===27)this.setGroup(input.guard?(!this.transformed&&this.counterGuardAbility?31:28):29);
      else if([0,1,2,28,31,69,75].includes(this.group)){
        const clipDuration=this.clipLength()/SETTINGS.updatesPerSecond;
        const rem=clipDuration>0?this.frameTime-clipDuration:0;
        this.frameTime=rem>1e-6?(rem%clipDuration):0;
      }
      else if(this.group===29)this.setGroup(0);
      else if(this.group===33){this.setGroup(0);if(!this.grounded)this.beginLedgeFall();}
      else if(this.group>=7&&this.group<10&&this.queuedAttack){
        const queued=this.queuedAttack;this.queuedAttack=null;
        // REA230 samples each continuation's own direction and clears5ec when
        // absent; a stationary follow-up must not retain the previous slide.
        this.actionDirection=queued.direction??[0,0];
        if(queued.direction)this.facing=Math.atan2(-queued.direction[0],-queued.direction[1]);
        this.setGroup(this.group+1);
      }else if(this.group===3||this.group===14||this.group===FIELD_GUN_ACTION||this.group===73||isSectorEmoteGroup(this.group)||(this.group>=7&&this.group<=10)){
        this.queuedAttack=null;this.setGroup(0);if(!this.grounded)this.beginLedgeFall();
      }else if(ACTIVE_SKILL_UPPER_GROUPS.includes(this.group)){
        if(this.grounded){const completed=this.group;this.skillFlight=false;this.jumpFlight=null;this.setGroup(0);if([65,66,67].includes(completed))this.lastLandedGroup=completed;}
        else this.frameTime=(this.clipLength()-1)/SETTINGS.updatesPerSecond;
      }else if(ACTIVE_SKILL_GROUPS.includes(this.group)){
        const completed=this.group;this.skillFlight=false;this.setGroup(0);if([65,66,67].includes(completed))this.lastLandedGroup=completed;
        if(!this.grounded)this.beginLedgeFall();
      }
    }
    this.vx=(this.x-oldStepX)/dt;
    this.vz=(this.z-oldStepZ)/dt;
  }
}

// Native Battle dynamic moving-platform attachment dispatch (0x4c48a0):
// mapId 1 (Train -> 0x4d3510 / 0x4d5660 / 0x4d32c0), mapId 3 (Heatsink -> 0x4d3e70 / 0x4d5090 / 0x4d33f0),
// mapId 6 (New-Transistor-Valley -> 0x4d4bd0 / 0x4d5d10). Attached position resolves via 0x491240 (anchor + M[12..14]).
export const NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES=Object.freeze({
  1:Object.freeze({map:'Train',controller:'0x4d3510',classifier:'0x4d5660',anchorSetter:'0x4d32c0',hazardBones:Object.freeze(['bone09','bone11']),hazardReaction:18,damageDivisor:12,descendStep:30}),
  3:Object.freeze({map:'Heatsink',controller:'0x4d3e70',classifier:'0x4d5090',anchorSetter:'0x4d33f0',bandBelow:100,bandAbove:5,levelAttachTolerance:7,hazardReaction:18,damageDivisor:12,landingGroups:Object.freeze([11,12,13,59,63])}),
  6:Object.freeze({map:'New-Transistor-Valley',controller:'0x4d4bd0',classifier:'0x4d5d10',hazardReaction:17,damageDivisor:12}),
});

// Native Battle map 0 (Login / ringoffighter) electrified ring ropes (0x483c90):
// groups 15..19, 25, 28, 31, 71, 72 reverse the current facing octant; others keep facing.
const RING_ROPE_REVERSE_GROUPS=new Set([15,16,17,18,19,25,28,31,71,72]);
export function nativeRingOfFighterRopeHazard({rule,mapId,group=0,protected:isProtected=false,facing=0,maxHp=0}={}){
  if((rule!==0&&rule!==1)||mapId!==0||group===26||isProtected)return null;
  const octant=nativeFacingOctant(facing);
  const headingOctant=RING_ROPE_REVERSE_GROUPS.has(group)?((octant+4)&7):octant;
  const damage=Math.trunc(Math.max(0,maxHp)/12);
  return {triggered:true,reactionGroup:26,headingOctant,damage};
}

// Native Battle map 7 (Xchange / kinbelt) dual 256x256 arena RTT screens
// (0x58c425..0x58d203, 0x4bd610: left screen displays right camera, right screen displays left camera).
export function resolveKinbeltScreenCameras(sector,valGeometry){
  if(!sector?.scene?.instances||!Array.isArray(valGeometry)||!valGeometry.length)return null;
  const valInstance=sector.scene.instances.find(i=>i.kind===1&&valGeometry[i.resource]?.boneTransforms);
  if(!valInstance)return null;
  const bones=valGeometry[valInstance.resource].boneTransforms;
  const lower=new Map(Object.entries(bones).map(([k,v])=>[k.toLowerCase(),v]));
  const point=name=>{
    const m=lower.get(name);
    if(!Array.isArray(m)||m.length<15)return null;
    return transformPoint([m[12],m[13],m[14]],valInstance.matrix);
  };
  const leftCamEye=point('boneleftcamerapos');
  const leftCamTarget=point('boneleftcameratarget');
  const rightCamEye=point('bonerightcamerapos');
  const rightCamTarget=point('bonerightcameratarget');
  if(!leftCamEye||!leftCamTarget||!rightCamEye||!rightCamTarget)return null;
  return {
    // 0x4bd610 binds RT 0x3e1ac (rendered from boneleftcamera*) onto bonerightscreen,
    // and RT 0x3e1b0 (rendered from bonerightcamera*) onto boneleftscreen.
    rightScreen:{eye:leftCamEye,target:leftCamTarget},
    leftScreen:{eye:rightCamEye,target:rightCamTarget},
    fovDeg:45,
    aspect:1,
    size:256,
    updateIntervalFrames:20,
  };
}

export function nativeDynamicPlatformAnchorPosition(anchor,matrix){
  if(!anchor||!matrix||matrix.length<15)return null;
  return {
    x:Math.fround(anchor.x+matrix[12]),
    y:Math.fround(anchor.y+matrix[13]),
    z:Math.fround(anchor.z+matrix[14]),
  };
}

// Mirrors 0x4d5660 return codes (0=detach, 1=attach, 2=crush/recoil18, 3=wall-attached-stop, 5=above-deck-descend, 6=airborne-wall-clamp).
export function classifyNativeTrainPlatform({overlappingCount=0,hasHazardBone=false,attached=false,verticalDir=0,airborne=false,storedY=0,proposedY=0,volHeight=0}={}){
  if(overlappingCount<=0)return 0;
  if(hasHazardBone){
    if(!attached)return 2;
    if(verticalDir===2&&airborne)return 6;
    return 3;
  }
  if(storedY<0||storedY>volHeight)return 5;
  if(verticalDir===1)return attached?5:2;
  if(verticalDir===2)return proposedY<volHeight?2:1;
  return attached?1:2;
}

// Mirrors 0x4d5090 return codes (0=detach, 1=attach/land, 2=crush/recoil18, 3=above-band-attached, 5=ascending-attached).
export function classifyNativeHeatsinkPlatform({overlappingCount=0,attached=false,verticalDir=0,storedY=0,boneY=0}={}){
  if(overlappingCount<=0)return 0;
  if(storedY<boneY-100||storedY>boneY+5)return attached?3:0;
  if(verticalDir===1)return attached?5:2;
  if(verticalDir===2)return 1;
  if(!attached)return Math.abs(storedY-boneY)<7?1:2;
  return 1;
}
