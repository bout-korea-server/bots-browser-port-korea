import {sectorUnlockedBounds,enforceForwardLock,freezeVoidActor} from './sector-forward-lock.js';
import {npcDeathPlaybackRate} from './npc-death-rate.js';
import {koMonsterName} from './ko-world-text.js';
import {SETTINGS,SECTOR_VOID_Y,transformPoint,sectorMonsterSpawns,sectorSpawnUnused,matchPlayerStart,nativeBaseRoomStatAverages,nativeBaseNpcStats,nativePlayerHeight,nativePlayerHeightStep,nativeAirborneHoldFrame,playerJumpAnimation,nativeObjQuery,nativeFluContact,nativeFluQuery,nativeFluSideStep,nativeFacingOctant,nativeReversedOctant,nativeYawOffset,nativeBulletVolumeHit,nativeExternalControlPosition,nativeExternalControlTranslation,nativeRingOfFighterRopeHazard,isLegacyDiscreteDt,authoredStepScale} from './sector-simulation.js';
import {sampleClipFrames,interpolateTrackMatrix} from './native-animation.js';
import {encodeSectorBlockAdvancePacket,encodePlayerActionPacket,encodePlayerRecoveryLandingPacket,encodePlayerTransformPacket,encodePlayerVitalsPacket,encodePlayerReactionPosePacket,encodePlayerCombatLabelPacket,encodePlayerTransformLifecyclePacket,encodePlayerGuardHitPacket,encodePlayerHitPacket,encodeNpcTargetPacket,encodeNpcJumpPacket,encodeNpcActionPacket,encodeNpcRangedShotPacket,encodeNpcPlayerHitPacket,encodeMercenaryStatePacket,encodeBaseCommandPacket,nativeHolodeckTileBreakPacket,nativePushableObjectHitPacket,encodePeerPingPacket,encodePeerPongPacket,decodeNativeMatchPacket,isNativeBroadcastPlayerGroup,isSectorPeerRecovery,nativePlayerHitReactionGroup,nativePlayerBulletRecoilSuppressed,NATIVE_PEER_PING_INTERVAL_MS,NATIVE_PEER_RTT_WINDOW,nativePeerLinkStale} from './sector-net.js';
import {nativeTransformRecharge,nativeTransformGaugeTick} from './sector-transformation.js';
import {nativeSectorAttackBase,nativeSectorIncomingBase,nativeScaledPlayerTravel} from './sector-form-combat.js';
import {nativeLocalRunStopAbility,nativeLocalWingRunAbility} from './sector-run-stop.js';
import {canStartSectorEmote,isSectorEmoteGroup} from './sector-emotes.js';
import {SectorTransformPreview} from './sector-transform-preview.js';
import {nativeActiveSkillFlags,nativeActiveSkillDamage,nativeRevivalPackReady,nativeActiveSkillCooldownMs,nativeStartActiveSkillCooldown,nativeHpPackHeal,HP_PACK_IDS,MERCENARY_COOLDOWN_MS,ACTIVE_SKILL_GROUPS,ACTIVE_SKILL_SLIDE_GROUPS,ACTIVE_SKILL_FALL_GROUPS,ACTIVE_SKILL_UPPER_GROUPS} from './sector-active-skill.js';
import {nativeRandMod,nativeRandInt} from './native-rng.js';
import {nativeCounterCriticalChance,nativeGuardPacketDamage} from './sector-guard.js';
import {nativePlayerRecoveryLandingGroup,nativePlayerRecentNpcHitCount} from './sector-recovery.js';
import {nativeEnemyTargetEligible,nativeEnemyComboContinuation,nativeEnemyAirCounterRoll,nativeEnemyRunApproachAction,nativeEnemyFleeRoll,nativeEnemyFleeEnded,nativeEnemyGuardThreat,nativeEnemyGuardRoll,nativeEnemyBlocksPlayerStrike} from './sector-enemy-combo.js';
import {nativeEnemyGuardCounterRoll,nativeEnemyProtectionDeadline,nativeEnemyProtectionExpired} from './sector-enemy-defense.js';
import {nativeEnemyRetaliationAttacker,nativeEnemyStaggerCount,nativeEnemyHasActionArmor,NATIVE_ENEMY_RETALIATION_ACTION,NATIVE_ENEMY_CRISIS_ESCAPE_ACTION,nativeEnemyCrisisEscapeReady} from './sector-enemy-retaliation.js';
import {nativeEnemyFinisherReceive,nativeEnemyAlternateFinisher,nativeEnemyFinisherProtection,nativeEnemyFinisherDamageBase,nativeEnemyFinisher40UsesFlinch} from './sector-enemy-finishers.js';
import {nativeEnemyRecentAttackerCount,nativeEnemyDeferredRecoveryRequested,nativeEnemyRecovery30Completion} from './sector-enemy-recovery.js';
import {encodeBattleConveyorSwitch} from './sector-net.js';
import {containsVolume} from './sector-simulation.js';
import {nativeEnemyReactiveTravel,nativeEnemySlideTravel,nativeEnemyGroupHasSlide,nativeEnemyPlayerProbeDistance,nativeEnemyLocomotionTravel,nativeEnemyInsideBounds} from './sector-enemy-motion.js';
import {nativeEnemyObstacleJump} from './sector-enemy-obstacles.js';
import {nativeEnemySpecial,nativeEnemySpecialReady} from './sector-enemy-special.js';
import {nativeNpcMeleePacket,nativeNpcMeleeReceive,nativeNpcGuardPacket} from './sector-npc-melee.js';
import {encodeSectorDamageEpoch,encodeSectorNpcGenerations} from './sector-net.js';
import {nativeEnemyRangedPlanReady,nativeEnemyRangedAligned,nativeEnemyRangedSteer,nativeEnemyProjectileAzimuth,nativeEnemyBulletDefinition,nativeEnemyBulletHeading,nativeEnemyBulletPosition,nativeEnemyBulletTerrainHit,nativeMonsterBulletImpactPacket,nativeMonsterBulletImpactReceive,nativeMonsterBulletRecoilPacket,nativeMonsterBulletRecoilReceive} from './sector-enemy-ranged.js';
import {FIELD_GUN_ACTION,FIELD_GUN_AMMO_DROP,FIELD_GUN_MUZZLE,NATIVE_FIELD_GUN_NO_BULLET_ARGUMENT,SectorFieldGun,nativeFieldGunBlocked,nativePlayerFieldGunBlocked,nativeFieldGunSpawnPacket,nativeFieldGunReceive,nativeFieldGunImpactPacket,nativeFieldGunImpactReceive} from './sector-field-gun.js';
import {baseHpMaxMultiplier,nativeBaseMapRespawnFields,nativeBaseNpcHealStep} from './sector-clock.js';
import {nativeDropPickupNotice} from './sector-drops.js';
export {nativeTransformRecharge} from './sector-transformation.js';

const FACES=[[6,7,2,3],[5,4,1,0],[4,5,6,7],[2,3,0,1],[4,6,0,2],[7,5,3,1]];
const FACE_PLANES=[[6,2,3],[4,5,1],[4,6,7],[1,3,2],[4,0,2],[5,7,3]];
const BODY_EDGES=[[0,1],[0,2],[0,4],[1,3],[1,5],[2,3],[2,6],[3,7],[4,5],[4,6],[5,7],[6,7]];
const TYPES={1:[1,2],2:[1],3:[2],4:[3,4],5:[3],6:[4]};
const ENEMY_LOOPING_GROUPS=new Set([0,1,2,28,47]);
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export function nativeSectorTransformHitGain(contract,value,capacity,kind){
  if(!Number.isFinite(value)||!Number.isInteger(capacity)||capacity<=0)throw Error('Invalid transformation gauge state');
  if(!Object.values(contract.eventKinds).includes(kind))throw Error('Unsupported Sector transformation event');
  // REA952: event3 in Sector mode2 and event4 store maximum/1000 to a
  // float32 local first, then add10 times that local and store charge again.
  const unit=Math.fround(capacity/contract.denominator);
  return Math.min(capacity,Math.max(0,Math.fround(Math.fround(value)+unit*contract.eventScale)));
}
export function decodeCombatMotion(data){
  data.motion.decoded??=new Map(Object.entries(data.motion.tracks).map(([name,value])=>{
    const bytes=Uint8Array.from(atob(value),c=>c.charCodeAt(0));return [name,new Float32Array(bytes.buffer)];
  }));return data;
}
export function clipFrame(model,actor,previous=false){
  const rawClip=model.motion.groups[actor.group];
  const clip=rawClip?.length>0?rawClip:(model.motion.groups[0]?.length>0?model.motion.groups[0]:null);
  if(!clip)throw Error('Missing combat animation '+actor.group);
  const tick=actor.frame??Math.floor((actor.frameTime+1e-9)*SETTINGS.updatesPerSecond);
  // 49a2c0 (decompiled/706 lines 932/1057, walk 704/790): for state 1 and
  // state 2||0x4b, a completed clip (+0x5c8) resets +0x848 to 0, so 75 loops
  // exactly like run 2.
  const looping=[0,1,2,28,31,75].includes(actor.group)||actor.state==='ranged-align';
  const local=looping?tick%clip.length:Math.min(tick,clip.length-1);
  return clip.first+Math.max(0,local-(previous?1:0));
}
export function smoothDisplayOffset(actor){
  const correction=actor.positionCorrection;
  const span=actor.positionCorrectionSpan??20;
  if(!correction||actor.positionCorrectionFrame>=span)return [0,0,0];
  return correction.map(component=>Math.fround(component*(1-actor.positionCorrectionFrame/span)));
}
export const npcDisplayOffset=smoothDisplayOffset;
export const playerDisplayOffset=smoothDisplayOffset;
function applySmoothedNetPosition(actor,position,span=20){
  const sameTarget=actor.hasNetPose&&Math.hypot(actor.x-position[0],actor.y-position[1],actor.z-position[2])<=0.01;
  if(sameTarget){
    [actor.x,actor.y,actor.z]=position;
    return;
  }
  const [ox,oy,oz]=smoothDisplayOffset(actor);
  const dx=actor.x+ox-position[0],dy=actor.y+oy-position[1],dz=actor.z+oz-position[2];
  const distSq=dx*dx+dy*dy+dz*dz;
  if(actor.hasNetPose&&distSq>1e-4&&distSq<600*600){
    actor.positionCorrection=[Math.fround(dx),Math.fround(dy),Math.fround(dz)];
    actor.positionCorrectionFrame=0;
    actor.positionCorrectionSpan=span;
  }else{
    actor.positionCorrection=null;
    actor.positionCorrectionFrame=0;
  }
  [actor.x,actor.y,actor.z]=position;
  actor.hasNetPose=true;
}
const COMBAT_REF_MAT_SCRATCH=new Float32Array(16);
export function worldReference(model,actor,reference,previous=false){
  const track=model.motion.decoded.get(reference.boneName);
  if(!track)throw Error('Missing combat bone '+reference.boneName);
  const f=clipFrame(model,actor,previous);
  const matrix=track.subarray(f*16,f*16+16);
  const c=Math.cos(actor.facing),s=Math.sin(actor.facing);
  const scale=actor.scale??1;
  const [offsetX,offsetY,offsetZ]=npcDisplayOffset(actor);
  return reference.points.map(p=>{
    const [x,y,z]=transformPoint(p,matrix);
    return [actor.x+offsetX+(c*x+s*z)*scale,actor.y+offsetY+y*scale,actor.z+offsetZ+(-s*x+c*z)*scale];
  });
}
function worldReferenceAt(model,actor,reference,timeSeconds){
  if(actor.frame!==undefined)return worldReference(model,actor,reference,false);
  const clip=model.motion.groups[actor.group];
  if(!clip)return worldReference(model,actor,reference,false);
  const track=model.motion.decoded.get(reference.boneName);
  if(!track)throw Error('Missing combat bone '+reference.boneName);
  const looping=[0,1,2,28,31,75].includes(actor.group)||actor.state==='ranged-align';
  const sample=sampleClipFrames(clip,timeSeconds,SETTINGS.updatesPerSecond,looping);
  const matrix=interpolateTrackMatrix(track,sample.f0,sample.f1,sample.alpha,COMBAT_REF_MAT_SCRATCH);
  const c=Math.cos(actor.facing),s=Math.sin(actor.facing);
  const scale=actor.scale??1;
  const [offsetX,offsetY,offsetZ]=npcDisplayOffset(actor);
  return reference.points.map(p=>{
    const [x,y,z]=transformPoint(p,matrix);
    return [actor.x+offsetX+(c*x+s*z)*scale,actor.y+offsetY+y*scale,actor.z+offsetZ+(-s*x+c*z)*scale];
  });
}
function authoredCurveValue(motion,group,timeSeconds){
  const clip=motion.groups[group];
  const u=Math.max(0,timeSeconds)*SETTINGS.updatesPerSecond;
  const i=Math.min(clip.length-1,Math.floor(u+1e-9));
  const next=Math.min(clip.length-1,i+1);
  const alpha=i===next||i>u?0:Math.max(0,Math.min(1,u-i));
  const p0=motion.frameMovementParameters[clip.first+i],p1=motion.frameMovementParameters[clip.first+next];
  return alpha===0?p0:p0+(p1-p0)*alpha;
}
function sweepPlane(a,b,c){
  const normal=cross(sub(b,a).map(Math.fround),sub(c,a).map(Math.fround)).map(Math.fround);
  const length=Math.hypot(...normal);
  if(!(length>0))return null;
  const unitNormal=normal.map(value=>Math.fround(value/length));
  return {normal:unitNormal,offset:Math.fround(-dot(unitNormal,a))};
}
function sweepPlanePoint(before,after,{normal,offset}){
  //606920 stores the two dot products and the intersection parameter as
  //floats. Endpoints and equal projected distances do not intersect.
  const previousProjection=Math.fround(dot(normal,before));
  const currentProjection=Math.fround(dot(normal,after));
  if(previousProjection===currentProjection)return null;
  const t=Math.fround(-(currentProjection+offset)/(previousProjection-currentProjection));
  return t>0&&t<1?after.map((v,i)=>Math.fround((1-t)*v+t*before[i])):null;
}
function nativeTriangleContains(point,a,b,c){
  //5d6f20: at each vertex, dot the two stored cross products. Zero is
  //accepted on an edge; a negative dot is rejected without an epsilon.
  for(const [root,next,previous]of [[a,b,c],[c,a,b],[b,c,a]]){
    const p=sub(point,root).map(Math.fround);
    const u=cross(sub(next,root).map(Math.fround),p).map(Math.fround);
    const v=cross(p,sub(previous,root).map(Math.fround)).map(Math.fround);
    if(dot(u,v)<0)return false;
  }
  return true;
}
export function segmentTriangle(from,to,a,b,c){
  [from,to,a,b,c]=[from,to,a,b,c].map(point=>point.map(Math.fround));
  const plane=sweepPlane(a,b,c),point=plane&&sweepPlanePoint(from,to,plane);
  return !!point&&nativeTriangleContains(point,a,b,c);
}
export function projectileSweepsBody(points,[dx,dz],previous,next,model,actor){
  const body=model.motion.references.find(reference=>reference.type===0);
  if(!body||body.points.length!==8)return false;
  const box=worldReference(model,actor,body);
  const offset=([x,y,z],position)=>[
    Math.fround(position[0]-dz*x-dx*z),
    Math.fround(position[1]+y),
    Math.fround(position[2]+dx*x-dz*z)
  ];
  const segments=points.map(point=>[offset(point,previous),offset(point,next)]);
  return FACES.some(face=>{
    const [a,b,c,d]=face.map(index=>box[index]);
    return segments.some(([from,to])=>segmentTriangle(from,to,a,b,c)||segmentTriangle(from,to,b,c,d));
  });
}
function bodyContainsPoint(bounds,point){
  //Close-range adapter: an attack reference point inside the target's body
  //bounds still connects even when the swept segment starts inside the body.
  return point.every((value,axis)=>value>=bounds.min[axis]-1e-6&&value<=bounds.max[axis]+1e-6);
}
function elbenBladeIntersectsBody(points,box,bounds){
  // The Elben type-4 reference has ten duplicate points followed by a
  // 5-by-5 grid. Fill that authored panel between the sampled attack points.
  const blade=[points[10],points[14],points[34],points[30]];
  for(let axis=0;axis<3;axis++){
    if(blade.every(point=>point[axis]<bounds.min[axis])||blade.every(point=>point[axis]>bounds.max[axis]))return false;
  }
  const [a,b,c,d]=blade;
  for(const [i,j] of BODY_EDGES){
    if(segmentTriangle(box[i],box[j],a,b,c)||segmentTriangle(box[i],box[j],a,c,d))return true;
  }
  for(const [i,start] of blade.entries()){
    const end=blade[(i+1)%blade.length];
    for(const face of FACES){
      const [a,b,c,d]=face.map(j=>box[j]);
      if(segmentTriangle(start,end,a,b,c)||segmentTriangle(start,end,b,c,d))return true;
    }
  }
  return false;
}
function bodyHasClosedVolume(body){
  // Native 5d72b0/606920 only test swept segment crossings against the 6
  // authored face planes (no point-in-box or body-AABB overlap fallback).
  // Collapsed/open BON bodies such as iobj_tong (duplicate vertices p5===p0,
  // p7===p2 and NaN stored planes) have no bottom horizontal face, so ground
  // sweeps only connect when they cross an authored face (e.g. jump attacks
  // crossing the top face). Keep the port-only close-range AABB adapters
  // restricted to closed 8-vertex bodies so open bodies obey pure native sweep.
  if(!body||body.points?.length!==8)return false;
  if(body.planes?.some(plane=>!Array.isArray(plane)||plane.some(value=>value===null||!Number.isFinite(value))))return false;
  for(let i=0;i<body.points.length;i++){
    const a=body.points[i];
    for(let j=i+1;j<body.points.length;j++){
      const b=body.points[j];
      if(Math.abs(a[0]-b[0])<=1e-4&&Math.abs(a[1]-b[1])<=1e-4&&Math.abs(a[2]-b[2])<=1e-4)return false;
    }
  }
  return true;
}
function isMercenaryUnreachableObject(actor){
  // Native 5f2dd0/613480/616d20 do not filter breakable barrels (team 0, f60=0),
  // while 607be0 uses the exact same strict 6-face sweep as 5d72b0. On open/
  // collapsed objects such as iobj_tong (p5===p0, p7===p2; no bottom/+X/-Z
  // faces), mercenaries lock onto the barrel, fail to follow their owner, and
  // whiff ground melee attacks (or close-range shots) indefinitely. Skip open-
  // body breakable objects in mercenary target acquisition and owner-follow
  // while keeping closed-body objects (iobj_lbox, turrets, control rooms) and
  // real monsters targetable.
  if(!actor?.isObject)return false;
  const body=actor.model?.motion?.references?.find(r=>r.type===0);
  return body?!bodyHasClosedVolume(body):/iobj_tong/i.test(actor.image??'');
}
// Native606920/5d72b0: metadata byte0 selects attack references. Test one
// crossing against each authored body face plane, then its two triangles.
// The preceding/current vertices and target body all use current world poses.
export function sweptAttackHit(attackerModel,attacker,targetModel,target,dt=1/SETTINGS.updatesPerSecond){
  const flag=attackerModel.motion.frameMetadata[clipFrame(attackerModel,attacker)][0];
  const types=TYPES[flag];if(!types)return false;
  const body=targetModel.motion.references.find(r=>r.type===0);
  if(!body||body.points.length!==8)throw Error('Unsupported native combat body');
  const closedBody=bodyHasClosedVolume(body);
  const discrete=attacker.frame!==undefined||Math.abs(dt*SETTINGS.updatesPerSecond-1)<1e-6;
  const box=(discrete?worldReference(targetModel,target,body):worldReferenceAt(targetModel,target,body,target.frameTime??0)).map(point=>point.map(Math.fround));
  const planes=FACE_PLANES.map(indices=>sweepPlane(...indices.map(i=>box[i])));
  const bounds={min:[0,1,2].map(axis=>Math.min(...box.map(point=>point[axis]))),
    max:[0,1,2].map(axis=>Math.max(...box.map(point=>point[axis])))};
  for(const reference of attackerModel.motion.references.filter(r=>types.includes(r.type))){
    const before=(discrete?worldReference(attackerModel,attacker,reference,true):worldReferenceAt(attackerModel,attacker,reference,Math.max(0,(attacker.frameTime??0)-dt))).map(point=>point.map(Math.fround));
    const after=(discrete?worldReference(attackerModel,attacker,reference):worldReferenceAt(attackerModel,attacker,reference,attacker.frameTime??0)).map(point=>point.map(Math.fround));
    if(closedBody)for(const point of after)if(bodyContainsPoint(bounds,point))return true;
    for(let face=0;face<FACES.length;face++){
      const plane=planes[face];if(!plane)continue;
      const [a,b,c,d]=FACES[face].map(i=>box[i]);
      for(let i=0;i<after.length;i++){
        const point=sweepPlanePoint(before[i],after[i],plane);
        if(point&&(nativeTriangleContains(point,a,b,c)||nativeTriangleContains(point,b,c,d)))return true;
      }
    }
    if(attacker.group===31&&reference.type===4&&after.length===35&&/^planet08_mon04[ab]$/i.test(attacker.image)&&
       elbenBladeIntersectsBody(after,box,bounds))return true;
  }
  //The port allows the player and an enemy to interpenetrate (the native
  //server owns body correction). If both authored body boxes overlap and the
  //attacker still faces the target, an active attack marker connects.
  if(!closedBody)return false;
  const attackerBody=attackerModel.motion.references.find(r=>r.type===0);
  if(attackerBody){
    const [aOx,,aOz]=npcDisplayOffset(attacker);
    const [tOx,,tOz]=npcDisplayOffset(target);
    const dx=(target.x+tOx)-(attacker.x+aOx),dz=(target.z+tOz)-(attacker.z+aOz),distance=Math.hypot(dx,dz);
    const forwardX=-Math.sin(attacker.facing),forwardZ=-Math.cos(attacker.facing);
    if(distance>1e-6&&(forwardX*dx+forwardZ*dz)/distance<=0)return false;
    const attackerBox=worldReference(attackerModel,attacker,attackerBody).map(point=>point.map(Math.fround));
    const attackerBounds={min:[0,1,2].map(axis=>Math.min(...attackerBox.map(point=>point[axis]))),
      max:[0,1,2].map(axis=>Math.max(...attackerBox.map(point=>point[axis])))};
    if(attackerBounds.min.every((value,axis)=>value<=bounds.max[axis]&&attackerBounds.max[axis]>=bounds.min[axis]))return true;
  }
  return false;
}

export function nativeDamage(base,random=Math.random){
  const spread=Math.max(2,Math.trunc(base/10));
  return Math.max(0,Math.trunc(base)-Math.trunc(spread/2)+nativeRandMod(random,spread));
}
export function nativeGuardDamage(damage,reduction){
  // Native732 at5e3a5e..5e3a7b: signed integer multiply/divide, per1000.
  return Math.trunc(Math.imul(Math.trunc(damage),1000-reduction)/1000);
}
export const PLAYER_RECOIL=[17,18,19,26,41];
export const IMPACT_REACTION=[17,18,19,18,18,26,41];
export const AIR_HIT_GROUPS=[4,5,6,11,12,13,76];
// REA777: script fields72..79 compare NPC facing to these player offsets.
export const HIT_IMMUNITY_OFFSETS=[6,5,4,3,2,1,0,7];
const recoilParameter=group=>[19,26].includes(group)?'58':[18,41].includes(group)?'54':'50';
// FUN_004836e0 actions 0x11/0x12/0x13 only. Groups 26 and 41 use the
// default heading +0x854 and (speed/1000)*BON[34].
const recoilSideParameter=group=>group===17?'50':group===18?'54':group===19?'58':null;
const recoilDefaultSide=group=>group===26||group===41;

// REA577 initializes these eight Y-rotation angles as float32 constants.
export const DIRECTION_ANGLES=Array.from(new Float32Array(new Uint32Array([0,0x3f490fdb,0x3fc90fdb,0x4016cbe4,0x40490fdb,0x407b53d2,0x4096cbe4,0x40afede0]).buffer));
export const DIRECTIONS=DIRECTION_ANGLES.map(a=>[Math.fround(-Math.sin(a)),Math.fround(-Math.cos(a))]);
export function nativeFacingDirection(dx,dz,flee=false){
  if(typeof flee==='object'&&flee!==null)flee=!!flee.flee;
  let best=-Infinity,direction=-1;
  // Native565: later slots win exact ties; plan10 flips best toward-target slot by +4 mod8.
  for(let i=0;i<8;i++){const score=DIRECTIONS[i][0]*dx+DIRECTIONS[i][1]*dz;if(best<=score){best=score;direction=i;}}
  return direction!==-1&&flee?(direction+4)%8:direction;
}
export function nativeDetourDirection(dx,dz,canStep,flee=false){
  if(typeof flee==='object'&&flee!==null)flee=!!flee.flee;
  let best=flee?Infinity:-Infinity,direction=-1;
  // Native564: later slots win exact ties; pursuit requires score>=0, plan10 minimizes score<=0.
  for(let i=0;i<8;i++)if(canStep(i)){const score=DIRECTIONS[i][0]*dx+DIRECTIONS[i][1]*dz;if(flee?(score<=best&&score<=0):(best<=score&&score>=0)){best=score;direction=i;}}
  return direction;
}
export function nativeBodyContact(a,b,radius){
  // Native569/572 explicitly zero Y and compare squared distance strictly.
  const dx=a.x-b.x,dz=a.z-b.z;return dx*dx+dz*dz<radius*radius;
}
export function nativePlayerBodyContact(a,b,radius){
  // Native490660 differs from608e50: float32 deltas and squared-distance
  // store, inclusive radius tangency. Y is classified separately by5d96e0.
  if(![a.x,a.z,b.x,b.z,radius].every(Number.isFinite)||radius<0)return false;
  const dx=Math.fround(a.x-b.x),dz=Math.fround(a.z-b.z);
  return Math.fround(dx*dx+dz*dz)<=radius*radius;
}
export function nativePlayerBodyContactType(previousY,proposedY,enemyY,topOffset=75,bottomSlack=5){
  // REA358/685: classify the proposal before the separate +5 lower probe.
  // Only a descending main-band contact from above is type1 (top escape).
  // Type5 rejects height for an ascending lower-probe-only contact.
  const top=enemyY+topOffset;
  if(proposedY>=enemyY&&proposedY<=top){
    return proposedY>previousY?3:proposedY<previousY?(previousY<=top?3:1):4;
  }
  if(proposedY+bottomSlack>=enemyY&&proposedY+bottomSlack<=top)return proposedY>previousY?5:proposedY<previousY?3:4;
  return 0;
}
export function nativeBodyEscapeDirection(player,enemy,radius,facing,canCandidate){
  // REA671/680: first free candidate wins ties. The facing exclusion applies
  // only when replacing that first candidate with a strictly farther one.
  let best=null;
  for(let direction=0;direction<8;direction++){
    const [dx,dz]=DIRECTIONS[direction],point={x:Math.fround(player.x+Math.fround(dx*radius)),y:player.y,z:Math.fround(player.z+Math.fround(dz*radius))};
    if(!canCandidate(point))continue;
    const distance=Math.fround(Math.hypot(Math.fround(point.x-enemy.x),Math.fround(point.y-enemy.y),Math.fround(point.z-enemy.z)));
    if(!best||(distance>best.distance&&(direction+2)%8!==facing))best={direction,distance,point};
  }
  return best;
}

// Solo sector combat. Script/BON values and swept hit testing are native;
// steering around map geometry is the browser traversal collider. Specialized
// counter/bullet and special jump AI branches still need further recovery.
export const SECTOR_REBIRTH_SECONDS=5;
const ENEMY_PROJECTILE_IDS_PER_OWNER=0x20000000;
export class SectorCombat{
  constructor(sector,world,player,character,playerModel,models,{random=Math.random,progression=true,transformGaugeContract=null,transformedModel=null,transformedModels=null,transformationRules=null,transformPreview=false,damageScales={outgoing:1,incoming:1},rule=2,matchSeed=0,localPlayerSlot=0,localPlayerPosition=0,localTeamIndex=0,hostSlot=localPlayerSlot,fieldGun=null,fieldGunBullets=null,bulletEffects=null,mercenary=null,remoteMercenaries=[],baseMercenaries=[],remotePlayers=[],debugCheats=null,mapRecord=null,authorityMode='solo',serverPlayersProvider=null,onServerEnemyPlayerHit=null,onServerBulletPlayerHit=null,onServerNpcDefeated=null,onServerNpcDamage=null,onServerBaseTeamHpScale=null}={}){
    this.authorityMode=['solo','client','server'].includes(authorityMode)?authorityMode:'solo';
    this.serverPlayersProvider=serverPlayersProvider;
    this.onServerEnemyPlayerHit=onServerEnemyPlayerHit;
    this.onServerBulletPlayerHit=onServerBulletPlayerHit;
    this.onServerNpcDefeated=onServerNpcDefeated;
    this.onServerNpcDamage=onServerNpcDamage;
    this.onServerBaseTeamHpScale=onServerBaseTeamHpScale;
    if(!Number.isFinite(character.hp)||character.hp<=0||!Number.isFinite(character.attackMin)||!Number.isFinite(character.attackMax))throw Error('Missing server combat stats; sign in again');
    if(!Number.isInteger(character.guardReduction)||character.guardReduction<0||character.guardReduction>1000)throw Error('Missing or invalid server guard reduction; sign in again');
    const criticalChance=character.criticalChance??0;
    if(!Number.isInteger(criticalChance)||criticalChance< -32768||criticalChance>32767)throw Error('Invalid server critical chance; sign in again');
    const evade=character.evade??0;
    if(!Number.isInteger(evade)||evade< -32768||evade>32767)throw Error('Invalid server evasion stat; sign in again');
    const capacity=character.transformGaugeCapacity;
    if(capacity!=null&&(!Number.isInteger(capacity)||capacity<0||capacity>32767))throw Error('Invalid server transformation gauge capacity; sign in again');
    if(capacity>0&&!transformGaugeContract)throw Error('Missing recovered transformation gauge contract');
    this.transformGaugeContract=transformGaugeContract;
    this.transformationRules=transformationRules;
    this.sector=sector;this.world=world;this.player=player;this.character=character;
    this.fieldGun=fieldGun?new SectorFieldGun(fieldGun):null;
    this.mercenarySpawn=mercenary;
    this.remoteMercenarySpawns=remoteMercenaries;
    this.baseMercenarySpawns=Array.isArray(baseMercenaries)?baseMercenaries:[];
    this.fieldGunBullets=fieldGunBullets;
    this.bulletEffects=bulletEffects;
    player.fieldGun=this.fieldGun;
    if(!Number.isInteger(localPlayerSlot)||localPlayerSlot<0||localPlayerSlot>7)throw Error('Invalid local Sector player slot');
    this.rule=[0,1,2,3].includes(rule)?rule:2;
    this.mapRecord=mapRecord??sector?.mapRecord??null;
    this.baseRespawnConfig=nativeBaseMapRespawnFields(this.mapRecord);
    this.matchSeed=matchSeed??0;
    this.localPlayerPosition=localPlayerPosition??0;
    this.localTeamIndex=localTeamIndex??0;
    this.deaths=0;
    this.slotKills=Array(8).fill(0);
    this.slotDeaths=Array(8).fill(0);
    this.baseCommands=Array(8).fill(3);
    this.baseTeamHpMultiplier=[1.0,1.0];
    this.baseWarningTick=-1;
    this.basePlayerCommandTicks=Array(8).fill(-1);
    this.baseNpcCommandTicks=Array(8).fill(-1);
    this.pvpRespawnAt=null;
    this.pvpRespawnDuration=0;
    this.baseWinnerTeam=0;
    this.outcome=null;
    this.localPlayerSlot=localPlayerSlot;
    this.hostSlot=Number.isInteger(hostSlot)&&hostSlot>=0&&hostSlot<=7?hostSlot:localPlayerSlot;
    // 0x58615a / 0x5df763 (Play+0xa8: 3d3014/3d302f/3d3032) & 0x597110 (Play+0xb0: 3d3016).
    this.passiveA8=Boolean(character.passiveA8??[0x3d3014,0x3d302f,0x3d3032].includes(character.equipment?.[11]));
    this.passiveB0=Boolean(character.passiveB0??[0x3d3016].includes(character.equipment?.[11]));
    this.initialRemotePlayers=Array.isArray(remotePlayers)?remotePlayers:[];
    this.remotePlayers=new Map();
    this.outboundMatchPackets=[];
    this.debugCheats={infiniteHp:Boolean(debugCheats?.infiniteHp),oneHitKill:Boolean(debugCheats?.oneHitKill)};
    const counterGuardAbility=character.counterGuardAbility??0,guardTurnAbility=character.guardTurnAbility??0;
    if(![0,1,2].includes(counterGuardAbility)||![0,1].includes(guardTurnAbility))throw Error('Invalid recovered guard abilities');
    Object.assign(player,{counterGuardAbility,guardTurnAbility});
    this.quickRecoveryAbility=character.quickRecoveryAbility??0;
    if(![0,1].includes(this.quickRecoveryAbility))throw Error('Invalid recovered quick recovery ability');
    const runStopAbility=character.runStopAbility??0;
    if(![0,1].includes(runStopAbility))throw Error('Invalid recovered run-stop ability');
    player.runStopAbility=runStopAbility;
    const wingRunAbility=character.wingRunAbility??0;
    if(![0,1].includes(wingRunAbility))throw Error('Invalid recovered wing-run ability');
    player.wingRunAbility=wingRunAbility;
    // 47ddc0 Play+88..98 from the equipped active skill pack (49a2c0 selector).
    player.activeSkillFlags=nativeActiveSkillFlags(character.activeSkill??0);
    player.skillCooldown.durationMs=nativeActiveSkillCooldownMs(character.activeSkill??0);
    this.normalPlayerModel=decodeCombatMotion(playerModel);
    this.transformedPlayerModel=transformedModel?decodeCombatMotion(transformedModel):null;
    this.defaultTransformedPlayerModel=this.transformedPlayerModel;
    this.transformedModels=new Map();
    if(transformedModels)for(const [key,model]of transformedModels instanceof Map?transformedModels.entries():Object.entries(transformedModels))if(model)this.transformedModels.set(key,decodeCombatMotion(model));
    this.normalMovement={radius:player.radius,walkPerTick:player.walkPerTick,runPerTick:player.runPerTick,motion:player.motion};
    this.playerModel=this.normalPlayerModel;this.damageScales={...damageScales};this.models=models;this.random=random;this.randomInt=()=>nativeRandInt(this.random);this.progression=progression;
    for(const model of models.values())decodeCombatMotion(model);
    this.bindPlayerBodyContacts(this.player,()=>this.playerModel,()=>this.playerReaction);
    this.restart();
    this.transformPreview=transformPreview?new SectorTransformPreview(this,transformationRules):null;
  }
  bindPlayerBodyContacts(player,getModel,getReaction,slot=this.localPlayerSlot,position=this.localPlayerPosition){
    const queryOpts=this.rule===3?{slot,position,getGroup:()=>getReaction()?.group??player.group}:null;
    player.bodyBlocked=(x,y,z,proposedY=y)=>{
      const opts=queryOpts?{slot:queryOpts.slot,position:queryOpts.position,group:queryOpts.getGroup()}:null;
      const contact=this.playerBodyQuery(x,y,z,proposedY,(this.rule===2||this.rule===3)?player:null,getModel(),opts);
      // Keep the query point for a simultaneous OBJ or FLU landing/arbitration
      // in 0x5da1f0 (0x5dae62..0x5db205): during jump flight or recoil, FLU
      // types 1/2/3/5 take precedence over body rejection.
      if(contact?.type===3&&this.world.playerMapLanding?.(x,z,y,proposedY,player.radius))return false;
      if((contact?.type===3||contact?.type===4)&&(player.jumpFlight||PLAYER_RECOIL.includes(getReaction()?.group))&&this.world.volumes){
        const flu=nativeFluContact(this.world.volumes,x,z,y,proposedY<5?0:proposedY,player.radius);
        if(flu&&[1,2,3,5].includes(flu.type))return false;
      }
      return contact?.type===3||contact?.type===4;
    };
    if(this.rule===2){
      player.sectorNpcContact=(x,y,z,proposedY,from)=>this.playerBodyQuery(x,y,z,proposedY,from,getModel());
      player.baseModeMotionArbitration=null;
    }else if(this.rule===3){
      // Base mode (rule 3) installs alternate motion vtable 0x9d3134 (0x5426e0 / 0x542800):
      // team-filtered Base NPC classifier 0x545710 (+0x8fc) + other-player classifier 0x48fcf0 (+0x8f8)
      // feeding 0x5da1f0's Base-mode stationary & moving priority hierarchy.
      player.sectorNpcContact=(x,y,z,proposedY,from,group=player.group)=>this.playerBodyQuery(x,y,z,proposedY,from,getModel(),{slot,position,group});
      player.baseModeMotionArbitration=(ctx)=>this.resolveBaseModeMotion(player,getModel,slot,position,ctx);
    }else{
      player.baseModeMotionArbitration=null;
    }
    player.bodyHeightContact=(previousY,proposedY,group,floor,origin,stationary)=>this.playerBodyHeightContact(previousY,proposedY,group,floor,origin,stationary,player,getModel(),queryOpts?{slot,position,group}:null);
  }
  setDebugCheats(next={}){
    this.debugCheats={infiniteHp:Boolean(next?.infiniteHp),oneHitKill:Boolean(next?.oneHitKill)};
    if(this.debugCheats.infiniteHp&&!this.dead)this.hp=this.maxHp;
    return this.debugCheats;
  }
  restart(){
    this.transformPreview?.reset();
    this.alternateModel=false;
    this.setPlayerForm(false);
    this.player.reset();this.player.skillCooldown.durationMs=nativeActiveSkillCooldownMs(this.character.activeSkill??0);this.mercenaryCooldown={ready:true,startMs:0,durationMs:MERCENARY_COOLDOWN_MS};this.player.respawns=0;this.hp=this.character.hp;this.maxHp=this.character.hp;this.playerReaction=null;this.voidDefeat=false;this.deathWindowOpen=false;
    this.deferredRecoveryAction=null;this.recoveryAction30Completions=0;this.playerRecentNpcHits=new Map();
    this.maxTransformGauge=this.character.transformGaugeCapacity>0?this.character.transformGaugeCapacity:null;this.transformGauge=0;
    this.playerAction=-1;this.playerGroup=0;this.playerProtectionUntil=0;this.playerHits=new Set();this.playerHitCounts=new Map();this.pvpLightHitCounts=new Map();this.events=[];this.eventId=0;this.time=0;this.gearTick=0;this.authoredTickFloat=0;this._lastAuthoredStepTick=-1;this.lastStepDt=1/SETTINGS.updatesPerSecond;this.damageDealt=0;this.damageTaken=0;this.blocks=0;this.guardEffectPulse=0;
    this.forwardLockIndex=0;this.player.forwardLockIndex=0;this.blockIndex=-1;this.blockEnteredAt=0;this.blockClockVersion=0;this.peerSection=0;this.completed=false;this.kills=0;this.objectsDestroyed=0;
    // Ordinary NPC deaths awaiting the 2b3a monster-die report (server kill ledger).
    this.pendingKillReports=[];
    this.pendingNetSysStateReports=[];
    this.peerKillReports=new Map();
    this.channelNpcDefeats=new Map();
    this.terminalConfirmed=false;this.timedOut=false;this.hitCredit=0;
    //100-slot CMonsterBullet manager. Slots are advanced by authored frame;
    //the browser keeps the live subset and uses the same frame->position rule.
    this.enemyProjectiles=[];this.enemyProjectileId=1;this.enemyBulletIds=new Map();this.enemyExpandedTargetRadius=false;this.enemyBulletAge=0;
    this.receivedEnemyBulletIds=new Map();
    this.pendingEnemyBulletImpacts=new Map();
    this.receivedPlayerBulletImpacts=new Set();
    this.departedNpcOwners=new Map();
    this.departedPeerSlots=new Set();
    this.fieldGun?.reset();
    this.world?.resetPushableObjects?.();
    this.world?.resetConveyor?.();
    this.fieldGunProjectiles=[];this.fieldGunProjectileId=0;
    this.remoteFieldGunIds=new Map();
    this.pendingFieldGunImpacts=new Map();
    this.seenPeerShots=new Set();
    this.recoveryEpoch=0;
    this.pendingRecoveryDamage=[];
    this.pendingNpcGenerationPackets=[];
    this.baseCommands?.fill(3);
    this.baseTeamHpMultiplier=[1.0,1.0];
    this.baseWarningTick=-1;
    this.baseHealAccumulatorSec=0;
    this.basePlayerCommandTicks?.fill(-1);
    this.baseNpcCommandTicks?.fill(-1);
    this.slotDeaths?.fill(0);
    this.pvpRespawnAt=null;
    this.pvpRespawnDuration=0;
    this.pvpVitalsSyncAt=0;
    const ids=[...new Set(this.sector.dungeon.blocks.flatMap(block=>block.valid))];
    this.enemies=sectorMonsterSpawns(this.sector,this.world,ids).map(spawn=>this.makeEnemy(spawn));
    if(this.rule===3&&this.baseMercenarySpawns?.length){
      for(const spawn of this.baseMercenarySpawns){
        if(!this.models.has(spawn.image))continue;
        if(this.enemies.some(e=>e.id===spawn.id))continue;
        const enemy=this.makeEnemy(spawn);
        enemy.active=true;
        this.enemies.push(enemy);
      }
      this.enemies.sort((a,b)=>a.id-b.id);
    }
    if(this.mercenarySpawn){
      this.mercenary=this.makeEnemy(this.mercenarySpawn);
      Object.assign(this.mercenary,{team:3,plan:13,mercenaryActivations:0});
      this.enemies.push(this.mercenary);
    }
    for(const spawn of this.remoteMercenarySpawns){
      const enemy=this.makeEnemy(spawn);
      Object.assign(enemy,{team:3,plan:13,mercenaryActivations:0});
      this.enemies.push(enemy);
    }
    this.pendingMercenaryActivation=false;
    this.npcMeleeReceives=[];
    // 60b200 zeros all 136 NPC slots (script index 0) and loads every .dun
    // placement into slot +0x10 regardless of block valid lists; 6003f0 then
    // indexes that table by the qualifying attacker slot for field61.
    this.nativeEnemyDefinitions=new Map();
    const defsById=new Map((this.sector?.monsterDefinitions?.records??[]).map(rec=>[rec.id,rec]));
    for(const placement of this.sector?.monsterPlacements??[]){
      const def=defsById.get(placement.monster);
      if(Number.isInteger(placement?.id)&&def)this.nativeEnemyDefinitions.set(placement.id,def);
    }
    for(const enemy of this.enemies)this.nativeEnemyDefinitions.set(enemy.id,enemy.definition);
    this.outboundMatchPackets=[];
    this.lastBroadcastActionId=-1;
    this.lastBroadcastPoseGroup=-1;
    this.lastBroadcastDirection=-1;
    this.connectedPeerSlots=null;
    this.lastPeerPingAtMs=0;
    this.netSysStateReported=false;
    this.localWsDisconnected=false;
    this.setRemotePlayers(this.initialRemotePlayers);
    this.enterBlock(0);
  }
  setRemotePlayers(remotePlayers=[]){
    this.remotePlayers=new Map();
    const roster=[{slot:this.localPlayerSlot,position:this.localPlayerPosition},...remotePlayers.map(r=>({slot:r?.slot??0,position:r?.position??0}))];
    const teamIdxFor=entry=>{
      if(Number.isInteger(entry.teamIndex))return entry.teamIndex;
      const team=(entry.position??0)&1;
      return roster.filter(p=>p.slot<entry.slot&&((p.position??0)&1)===team).length;
    };
    for(const entry of remotePlayers){
      if(!entry||!Number.isInteger(entry.slot)||entry.slot===this.localPlayerSlot||entry.slot<0||entry.slot>7)continue;
      const start=entry.x===undefined
        ?matchPlayerStart(this.sector,{rule:this.rule,slot:entry.slot,position:entry.position??0,seed:this.matchSeed,teamIndex:teamIdxFor(entry),world:this.world})
        :null;
      const [x,y,z]=start?.position??[entry.x,entry.y??0,entry.z??0];
      const maxHp=entry.maxHp??entry.hp??1000;
      this.remotePlayers.set(entry.slot,{
        slot:entry.slot,
        name:entry.name??`Player ${entry.slot+1}`,
        type:entry.type??1,
        level:entry.level??1,
        equipment:entry.equipment??null,
        x,y,z,
        vx:0,vy:0,vz:0,
        facing:entry.facing??start?.facing??((entry.direction??0)*Math.PI/4),
        group:entry.group??0,
        frameTime:entry.frameTime??0,
        actionSerial:0,
        hp:entry.hp??maxHp,
        maxHp,
        ...(entry.attackMin!==undefined||entry.character?.attackMin!==undefined?{attackMin:entry.attackMin??entry.character.attackMin}:{}),
        ...(entry.attackMax!==undefined||entry.character?.attackMax!==undefined?{attackMax:entry.attackMax??entry.character.attackMax}:{}),
        ...(entry.character?{character:entry.character}:{}),
        transformed:Boolean(entry.transformed),
        transformModelKey:entry.transformModelKey??null,
        transformPending:false,
        alternateModel:Boolean(entry.alternateModel),
        specialMode:Boolean(entry.specialMode),
        transformTarget:null,
        normalModel:entry.normalModel?.motion?.tracks?decodeCombatMotion(entry.normalModel):(entry.normalModel??null),
        transformedModel:entry.transformedModel?.motion?.tracks?decodeCombatMotion(entry.transformedModel):(entry.transformedModel??null),
        alternateTransformedModel:entry.alternateTransformedModel?.motion?.tracks?decodeCombatMotion(entry.alternateTransformedModel):(entry.alternateTransformedModel??null),
        dead:Boolean(entry.dead)||(entry.hp??maxHp)<=0,
        defeatReady:Boolean(entry.defeatReady),
        loaded:Boolean(entry.loaded),
        passiveA8:Boolean(entry.passiveA8??[0x3d3014,0x3d302f,0x3d3032].includes(entry.equipment?.[11])),
        passiveB0:Boolean(entry.passiveB0??[0x3d3016].includes(entry.equipment?.[11])),
        position:entry.position??0,
        speed:entry.speed>0?entry.speed:1000,
        walkPerTick:entry.walkPerTick??entry.normalModel?.motion?.nativeParameters?.['34']??10.4,
        runPerTick:entry.runPerTick??entry.normalModel?.motion?.nativeParameters?.['38']??14.133333,
        runStopAbility:entry.runStopAbility??(Array.isArray(entry.equipment)&&entry.equipment.length===19?nativeLocalRunStopAbility(entry.equipment):0),
        wingRunAbility:entry.wingRunAbility??(Array.isArray(entry.equipment)&&entry.equipment.length===19?nativeLocalWingRunAbility(entry.equipment):0),
        counterGuardAbility:entry.counterGuardAbility??([0x3d3025,0x3d3028].includes(entry.equipment?.[11])?2:entry.equipment?.[11]===0x3d3011?1:0),
        guardTurnAbility:entry.guardTurnAbility??([0x3d3018,0x3d302f,0x3d3032].includes(entry.equipment?.[11])?1:0),
        guardReduction:entry.guardReduction??0,
        evade:entry.evade??0,
        transDefense:entry.transDefense??0,
        attackMin:entry.attackMin??0,
        attackMax:entry.attackMax??0,
        protectionUntil:0,
        guardEffectPulse:0,
        skillParam:-1,
        recoil:null,
        push:null,
        positionCorrection:null,
        positionCorrectionFrame:0,
        jumpGroup:4,
        jumpAge:0,
        flag5ec:false,
        hasNetPose:false,
        wsDisconnected:this.connectedPeerSlots?!this.connectedPeerSlots.has(entry.slot):false,
        rttMs:null,
        lastPongAt:0,
        lastPacketAt:0,
        livenessGraceStartMs:0,
        linkStale:false,
        rttSamples:Array.from({length:NATIVE_PEER_RTT_WINDOW},()=>({valid:false,rttMs:0})),
      });
    }
    this.multiplayerEnabled=this.remotePlayers.size>0||this.authorityMode==='server';
  }
  ownsNpc(enemy){
    return this.authorityMode==='server'||enemy?.ownerSlot===this.localPlayerSlot;
  }
  remotePlayerModel(remote){
    if(remote?.transformed){
      return (remote.alternateModel&&remote.alternateTransformedModel)||remote.transformedModel||this.transformedPlayerModel||this.playerModel;
    }
    return remote?.normalModel||this.normalPlayerModel;
  }
  playPlayerGuardImpact(model,pose,slot=this.localPlayerSlot){
    this.onGuardSound?.(model,pose);
    this.onPlayerGuardEffect?.(model,pose,slot);
  }
  queueMatchPacket(packet,targetNpc,sourceNpc){
    if(this.authorityMode!=='solo'||!this.multiplayerEnabled||!packet)return;
    const bytes=targetNpc?encodeSectorNpcGenerations(packet,targetNpc.reborn??0,sourceNpc?.reborn??0):packet;
    this.outboundMatchPackets.push(encodeSectorDamageEpoch(bytes,this.recoveryEpoch));
  }
  setRecoveryEpoch(epoch,applyRecovery){
    if(epoch<this.recoveryEpoch)return;
    const changed=epoch!==this.recoveryEpoch;
    this.recoveryEpoch=epoch;
    applyRecovery();
    if(!changed)return;
    const pending=this.pendingRecoveryDamage;
    this.pendingRecoveryDamage=pending.filter(entry=>entry.epoch>epoch);
    for(const entry of pending)if(entry.epoch===epoch)this.applyMatchPacket(entry.bytes);
  }
  initializeInheritedNpc(enemy){
    if(['jump','air-attack'].includes(enemy.state)&&!enemy.flight){
      const flightGroup=[4,5,6].includes(enemy.group)?enemy.group:Math.max(4,Math.min(6,enemy.group-7));
      enemy.flight={group:flightGroup,age:enemy.frameTime,groundY:enemy.baseY??enemy.y,baseY:enemy.baseY??enemy.y,attackAt:Infinity};
    }
    if(['hurt','dying'].includes(enemy.state)&&[17,18,19,26].includes(enemy.group)&&!enemy.recoil){
      enemy.recoil={baseY:enemy.baseY??enemy.y,groundY:enemy.baseY??enemy.y};
    }
    if(enemy.state==='attack'&&enemy.group>=31&&enemy.group<=35){
      enemy.specialReceivedAtMs[enemy.group-31]=Math.floor(this.time*1000+1e-6)>>>0;
    }
    if(enemy.group===45&&enemy.state==='ranged-shot'&&enemy.model?.motion?.groups?.[45]?.length&&
      enemy.rangedEmissionFrame===null&&this.enemyProjectiles.some(shot=>shot.shooterId===enemy.id&&shot.state==='flight'&&(shot.frame??0)<=2)){
      enemy.rangedEmissionFrame=clipFrame(enemy.model,enemy);
    }
  }
  updateConnectedSlots(slots){
    if(slots===null){
      this.localWsDisconnected=true;
      return;
    }
    if(!Array.isArray(slots))return;
    this.localWsDisconnected=false;
    const nowMs=Math.floor(this.time*1000+1e-6)>>>0;
    const connected=new Set(slots.filter(s=>Number.isInteger(s)&&s>=0&&s<=7));
    connected.add(this.localPlayerSlot);
    this.connectedPeerSlots=connected;
    for(const remote of this.remotePlayers.values()){
      const wasDisconnected=remote.wsDisconnected;
      remote.wsDisconnected=!connected.has(remote.slot);
      if(wasDisconnected&&!remote.wsDisconnected){
        remote.livenessGraceStartMs=nowMs;
        remote.linkStale=false;
        remote.rttSamples=Array.from({length:NATIVE_PEER_RTT_WINDOW},()=>({valid:false,rttMs:0}));
      }else if(remote.wsDisconnected){
        remote.linkStale=false;
      }
    }
    const activeSlots=[this.localPlayerSlot,...[...this.remotePlayers.values()].filter(r=>!r.wsDisconnected).map(r=>r.slot)];
    const fallbackOwner=Math.min(...activeSlots);
    for(const enemy of this.enemies){
      if(enemy.id>=128)continue;
      if(enemy.ownerSlot!==this.localPlayerSlot&&!connected.has(enemy.ownerSlot)){
        enemy.temporaryOwnerFrom??=enemy.ownerSlot;
        enemy.ownerSlot=fallbackOwner;
        enemy.lastBroadcastTargetSlot=undefined;
        enemy.lastBroadcastDirection=undefined;
        if(enemy.ownerSlot===this.localPlayerSlot)this.initializeInheritedNpc(enemy);
      }
    }
  }
  hasTemporaryNpcHandoffFor(slot){
    return this.enemies.some(enemy=>enemy.id<128&&(enemy.active||enemy.rebirthAt)&&enemy.ownerSlot===this.localPlayerSlot&&enemy.temporaryOwnerFrom===slot);
  }
  finishTemporaryNpcHandoff(slot){
    for(const enemy of this.enemies){
      if(enemy.id<128&&enemy.temporaryOwnerFrom===slot){
        enemy.ownerSlot=slot;
        delete enemy.temporaryOwnerFrom;
        enemy.lastBroadcastTargetSlot=undefined;
        enemy.lastBroadcastDirection=undefined;
      }
    }
  }
  updateRoomPlayers(players){
    const slots=new Set(players.map(player=>player.slot));
    if(!slots.has(this.localPlayerSlot))return;
    const firstSlot=Math.min(...slots);
    this.hostSlot=players.find(player=>player.host)?.slot??firstSlot;
    this.initialRemotePlayers=this.initialRemotePlayers.filter(player=>slots.has(player.slot));
    for(const slot of this.remotePlayers.keys())if(!slots.has(slot)){
      this.remotePlayers.delete(slot);
      this.departedPeerSlots.add(slot);
      this.netSysStateReported=false;
    }
    this.multiplayerEnabled=this.remotePlayers.size>0||this.authorityMode==='server';
    for(const enemy of this.enemies){
      if(enemy.id>=128){
        if(!slots.has(enemy.ownerSlot)&&enemy.active)this.receiveMercenaryRemoval(enemy);
        continue;
      }
      if(enemy.temporaryOwnerFrom!==undefined&&!slots.has(enemy.temporaryOwnerFrom)){
        delete enemy.temporaryOwnerFrom;
      }
      if(!slots.has(enemy.ownerSlot)){
        if(!this.departedNpcOwners.has(enemy.id))this.departedNpcOwners.set(enemy.id,new Set());
        this.departedNpcOwners.get(enemy.id).add(enemy.ownerSlot);
        delete enemy.temporaryOwnerFrom;
        enemy.ownerSlot=firstSlot;
        enemy.lastBroadcastTargetSlot=undefined;
        enemy.lastBroadcastDirection=undefined;
        if(enemy.ownerSlot===this.localPlayerSlot)this.initializeInheritedNpc(enemy);
      }
      if(enemy.planTarget>=0&&enemy.planTarget<8&&!slots.has(enemy.planTarget))enemy.planTarget=-1;
    }
    if(this.connectedPeerSlots)this.updateConnectedSlots([...this.connectedPeerSlots]);
    for(const [key,{id,monster,slot}] of this.peerKillReports){
      const enemy=this.enemies.find(actor=>actor.id===id);
      if(enemy?.ownerSlot===this.localPlayerSlot&&!slots.has(slot)){
        this.pendingKillReports.push({id,monster,slot:this.localPlayerSlot});
        this.peerKillReports.delete(key);
      }
    }
  }
  applyRemoteLife(deadSlots=[]){
    for(const remote of this.remotePlayers.values()){
      if(deadSlots.includes(remote.slot)){
        remote.confirmedDown=true;
        remote.dead=true;
        remote.hp=0;
        remote.transformPending=false;
        remote.transformTarget=null;
        remote.recoil=null;
        remote.push=null;
      }else if(remote.confirmedDown){
        remote.confirmedDown=false;
        remote.dead=false;
        remote.deathClipComplete=false;
        remote.transformPending=false;
        remote.transformTarget=null;
        remote.recoil=null;
        remote.push=null;
        if(remote.group===22){remote.group=0;remote.frameTime=0;}
        if(remote.hp<=0)remote.hp=remote.maxHp;
      }
    }
  }
  takeOutboundMatchPackets(){
    return this.outboundMatchPackets.splice(0);
  }
  queuePlayerPose({forceRefresh=false,groupOverride=null,forceArg4Nz=false}={}){
    const pose=this.playerPose;
    const targetGroup=groupOverride??pose.group;
    if(isSectorEmoteGroup(targetGroup))return;
    const changed=targetGroup!==this.lastBroadcastPoseGroup||(pose.actionId??0)!==this.lastBroadcastActionId;
    const rawDir=nativeFacingDirection(-Math.sin(pose.facing),-Math.cos(pose.facing),false);
    const direction=rawDir<0?0:rawDir;
    this.lastBroadcastActionId=pose.actionId??0;
    this.lastBroadcastPoseGroup=pose.group;
    this.lastBroadcastDirection=direction;
    let sendVy=pose.vy??0;
    if(!this.playerReaction&&[4,5,6,11,12,13,76].includes(targetGroup)&&this.player.jumpFlight){
      const jg=this.player.jumpGroup??targetGroup;
      const clipLen=this.player.clipLength(jg);
      const descendSec=(Math.trunc(clipLen/2)+1)/SETTINGS.updatesPerSecond;
      if(this.player.jumpFlight.entry==='ledge'||this.player.jumpFlight.age+1e-9>=descendSec){
        sendVy=Math.min(sendVy,-100);
      }
    }
    const altModel=Boolean(this.transformed&&(this.alternateModel||this.transformPreview?.flags?.alternateModel));
    if(this.isPvpRule()&&[15,16,17,18,19,20,21,22,26,28,31,41,71].includes(targetGroup)){
      this.queueMatchPacket(encodePlayerReactionPosePacket({
        slot:this.localPlayerSlot,group:targetGroup,direction,
        position:[pose.x,pose.y,pose.z],velocity:[pose.vx??0,sendVy,pose.vz??0],
        actionSerial:this.lastBroadcastActionId,transformed:this.transformed,alternateModel:altModel,
      }));
      return;
    }
    let broadcastGroup=targetGroup;
    if(forceRefresh){
      if(broadcastGroup===28||broadcastGroup===31)broadcastGroup=27;
      else if(broadcastGroup===69)broadcastGroup=68;
      else if(!isNativeBroadcastPlayerGroup(broadcastGroup)||broadcastGroup===23)broadcastGroup=this.dead?-1:0;
    }
    if(!isNativeBroadcastPlayerGroup(broadcastGroup)||broadcastGroup===23)return;
    this.queueMatchPacket(encodePlayerActionPacket({
      slot:this.localPlayerSlot,group:broadcastGroup,direction,
      position:[pose.x,pose.y,pose.z],velocity:[pose.vx??0,sendVy,pose.vz??0],
      actionSerial:this.lastBroadcastActionId,transformed:this.transformed,
      alternateModel:altModel,
      guardTurnAbility:this.player.guardTurnAbility,
      arg4Nz:Boolean(forceRefresh||changed||forceArg4Nz),
      flag5ec:Boolean(pose.actionDirection?.some(v=>v!==0)),
      skillParam:-1,
    }));
  }
  queueTransformLifecycle({reason=0,alternateModel=0,specialMode=0}={}){
    if(!this.multiplayerEnabled)return;
    const pose=this.playerPose;
    this.lastBroadcastActionId=pose.actionId??0;
    this.lastBroadcastPoseGroup=pose.group;
    const direction=nativeFacingDirection(-Math.sin(pose.facing),-Math.cos(pose.facing),false);
    this.queueMatchPacket(encodePlayerTransformLifecyclePacket({
      slot:this.localPlayerSlot,direction:direction<0?0:direction,
      position:[pose.x,pose.y,pose.z],velocity:[pose.vx??0,pose.vy??0,pose.vz??0],
      actionSerial:this.lastBroadcastActionId,reason,
      alternateModel:Boolean(alternateModel),specialMode:Boolean(specialMode),
    }));
  }
  queueMatchPoses(){
    if(!this.multiplayerEnabled)return;
    this.queuePlayerPose({forceRefresh:true});
    for(const enemy of this.enemies){
      if(enemy.active&&enemy.ownerSlot===this.localPlayerSlot)this.queueNpcPose(enemy);
    }
  }
  matchRecoverySnapshot({handoffToSlot=null}={}){
    const mercenary=this.mercenary;
    const npcHandoff=Boolean(handoffToSlot!==null&&this.hasTemporaryNpcHandoffFor(handoffToSlot));
    const conveyor=this.world?.conveyor;
    const pushableObjects=this.world?.pushableObjects;
    const dynamicObjects=this.world?.dynamicObjects;
    return {
      epoch:this.recoveryEpoch,section:this.blockIndex,blockElapsedMs:this.blockElapsedMs,
      playerHp:this.hp,transformed:this.transformed,
      alternateModel:Boolean(this.transformed&&(this.alternateModel||this.transformPreview?.flags?.alternateModel)),
      ...(this.world?.isHolodeck?{holodeckTiles:this.world.holodeckTiles.filter(tile=>tile.resource>1)
        .map(({instanceIndex,resource,animGroup,animFrame})=>({instanceIndex,resource,animGroup,animFrame}))}:{}),
      ...(conveyor&&this.localPlayerSlot===this.hostSlot?{conveyor:{direction:conveyor.direction,frame:conveyor.frame,
        switchGroup:conveyor.switchGroup,switchFrame:conveyor.switchFrame}}:{}),
      ...(pushableObjects?.length&&this.localPlayerSlot===this.hostSlot?{pushableCores:pushableObjects.map(
        ({instanceIndex,x,y,z,dirX,dirZ,speed})=>({instanceIndex,x,y,z,dirX,dirZ,speed}))}:{}),
      ...(dynamicObjects?.length&&this.localPlayerSlot===this.hostSlot?{dynamicMapFrames:dynamicObjects.map(
        ({slot,frame})=>({slot,frame}))}:{}),
      ...(this.rule===3?{baseCommand:this.baseCommands[this.localPlayerSlot],bases:this.enemies.filter(enemy=>enemy.isBaseObjective)
        .map(enemy=>({id:enemy.id,generation:enemy.reborn??0,hp:enemy.hp,healEpoch:enemy.healEpoch??0}))}:{}),
      ...(npcHandoff?{npcHandoff:true}:{}),
      npcs:this.enemies.filter(enemy=>enemy.id<128&&!enemy.isBaseObjective&&enemy.active&&enemy.hp>0&&enemy.ownerSlot===this.localPlayerSlot)
        .map(enemy=>({
          id:enemy.id,generation:enemy.reborn??0,hp:enemy.hp,
          ...(npcHandoff&&enemy.temporaryOwnerFrom===handoffToSlot
            ?{handoff:true,x:enemy.x,y:enemy.y,z:enemy.z,facing:enemy.facing,group:enemy.group,state:enemy.state}
            :{}),
        })),
      rebirths:this.enemies.filter(enemy=>enemy.id<128&&!enemy.active&&enemy.rebirthAt&&enemy.ownerSlot===this.localPlayerSlot&&enemy.rebirthAt.block===this.blockIndex)
        .map(enemy=>({
          id:enemy.id,block:enemy.rebirthAt.block,monster:enemy.rebirthAt.monster,
          remainingSec:Math.max(0,enemy.rebirthAt.time-this.time),
          ...(npcHandoff&&enemy.temporaryOwnerFrom===handoffToSlot?{handoff:true}:{}),
        })),
      mercenary:mercenary?{active:mercenary.active,activations:mercenary.mercenaryActivations,hp:mercenary.hp}:null,
      enemyShots:this.enemyProjectiles.filter(shot=>shot.tracked&&!shot.visualOnly&&shot.ownerSlot===this.localPlayerSlot&&shot.state==='flight')
        .map(({shooterId,bulletId,bulletType,origin,headingDegrees,frame})=>({shooterId,bulletId,bulletType,origin,headingDegrees,frame})),
      fieldGunShots:this.fieldGunProjectiles.filter(shot=>!shot.remote&&shot.state==='flight')
        .map(({bulletId,bulletType,origin,heading,frame})=>({bulletId,bulletType,origin,heading,frame})),
    };
  }
  rememberPeerShot(key){
    if(this.seenPeerShots.size>=512)this.seenPeerShots.delete(this.seenPeerShots.values().next().value);
    this.seenPeerShots.add(key);
  }
  applyMatchRecovery(slot,snapshot){
    const remote=this.remotePlayers.get(slot);
    if(!remote||!isSectorPeerRecovery(snapshot)||snapshot.epoch!==this.recoveryEpoch)return;
    this.applyPeerSection(snapshot.section);
    if(this.world?.conveyor&&slot===this.hostSlot&&snapshot.conveyor){
      const {direction,frame,switchGroup,switchFrame}=snapshot.conveyor;
      Object.assign(this.world.conveyor,{direction,frame,framePos:frame,_syncFrame:frame,switchGroup,switchFrame,switchFramePos:switchFrame,_syncSwitchFrame:switchFrame});
    }
    if(slot===this.hostSlot&&snapshot.pushableCores)this.world?.restorePushableCores?.(snapshot.pushableCores);
    if(slot===this.hostSlot&&snapshot.dynamicMapFrames&&this.world?.restoreDynamicMapFrames?.(snapshot.dynamicMapFrames))
      this.player.attachedDynamicPlatform=null;
    if(this.world?.isHolodeck&&snapshot.holodeckTiles){
      for(const {instanceIndex,resource,animGroup,animFrame} of snapshot.holodeckTiles)
        this.world.setHolodeckTileState(instanceIndex,resource,animGroup,animFrame);
    }
    // Base HP only decreases within a healEpoch. Track monotonic healEpoch for
    // negative-amount Base AoE healing so missed healing recovers on reconnect
    // without letting delayed snapshots overwrite newer damage or resurrection.
    if(this.rule===3&&snapshot.bases){
      for(const entry of snapshot.bases){
        const base=this.enemies.find(enemy=>enemy.isBaseObjective&&enemy.id===entry.id);
        if(!base||(base.reborn??0)!==entry.generation||base.hp===0)continue;
        const entryHealEpoch=entry.healEpoch??0,baseHealEpoch=base.healEpoch??0;
        if(entry.hp===0){
          base.hp=0;
          base.healEpoch=Math.max(baseHealEpoch,entryHealEpoch);
        }else if(entryHealEpoch>baseHealEpoch){
          base.healEpoch=entryHealEpoch;
          base.hp=Math.min(entry.hp,base.maxHp);
        }else if(entryHealEpoch===baseHealEpoch){
          base.hp=Math.min(base.hp,entry.hp,base.maxHp);
        }
        if(base.hp===0&&base.active&&base.state!=='dying')this.setAction(base,'dying',17);
        base.push=null;base.flight=null;base.recoil=null;
      }
    }
    if(snapshot.blockElapsedMs!==undefined&&snapshot.section===this.blockIndex&&snapshot.blockElapsedMs>this.blockElapsedMs){
      this.blockEnteredAt=this.time-snapshot.blockElapsedMs/1000;
      this.blockClockVersion++;
    }
    if(!remote.confirmedDown){
      remote.hp=Math.min(snapshot.playerHp,remote.maxHp);
      remote.dead=remote.hp===0;
      if(snapshot.transformed!==undefined)remote.transformed=snapshot.transformed;
      if(snapshot.alternateModel!==undefined)remote.alternateModel=Boolean(remote.transformed&&snapshot.alternateModel);
    }
    for(const entry of snapshot.npcs){
      const {id,generation,hp}=entry;
      const enemy=this.enemies.find(actor=>actor.id===id);
      if(!enemy?.active||enemy.isBaseObjective||(enemy.reborn??0)!==generation||enemy.hp<=0||hp<=0||this.channelNpcDefeated(enemy))continue;
      const entryHandoff=Boolean(snapshot.npcHandoff&&(entry.handoff??(enemy.ownerSlot===this.localPlayerSlot&&Number.isFinite(entry.x))));
      if(entryHandoff){
        enemy.ownerSlot=this.localPlayerSlot;
        delete enemy.temporaryOwnerFrom;
        enemy.hp=Math.min(hp,enemy.maxHp);
        if(Number.isFinite(entry.x)&&Number.isFinite(entry.y)&&Number.isFinite(entry.z)){
          [enemy.x,enemy.y,enemy.z]=[entry.x,entry.y,entry.z];
          enemy.positionCorrection=null;enemy.positionCorrectionFrame=0;enemy.hasNetPose=true;
        }
        if(Number.isFinite(entry.facing))enemy.facing=entry.facing;
        if(Number.isInteger(entry.group)&&enemy.model?.motion?.groups?.[entry.group]?.length){
          enemy.group=entry.group;enemy.frameTime=0;
        }
        if(typeof entry.state==='string')enemy.state=entry.state;
        this.initializeInheritedNpc(enemy);
        this.queueNpcPose(enemy);
      }else{
        if(enemy.ownerSlot===this.localPlayerSlot&&enemy.temporaryOwnerFrom!==undefined&&slot!==this.localPlayerSlot){
          enemy.ownerSlot=slot;
          enemy.lastBroadcastTargetSlot=undefined;
          enemy.lastBroadcastDirection=undefined;
        }
        if(enemy.ownerSlot===slot)enemy.hp=Math.min(hp,enemy.maxHp);
      }
    }
    if(Array.isArray(snapshot.rebirths)){
      for(const {id,block,monster,remainingSec,handoff} of snapshot.rebirths){
        const enemy=this.enemies.find(actor=>actor.id===id);
        if(!enemy||enemy.id>=128||block!==this.blockIndex||!this.block?.rebirth?.includes(enemy.id)||enemy.active)continue;
        if(snapshot.npcHandoff&&handoff){
          enemy.ownerSlot=this.localPlayerSlot;
          delete enemy.temporaryOwnerFrom;
          enemy.rebirthAt={time:this.time+remainingSec,block,monster};
        }else{
          if(enemy.ownerSlot===this.localPlayerSlot&&enemy.temporaryOwnerFrom!==undefined&&slot!==this.localPlayerSlot){
            enemy.ownerSlot=slot;
            enemy.lastBroadcastTargetSlot=undefined;
            enemy.lastBroadcastDirection=undefined;
          }
          if(enemy.ownerSlot===slot)enemy.rebirthAt={time:this.time+remainingSec,block,monster};
        }
      }
    }
    const saved=snapshot.mercenary;
    const mercenary=saved&&this.enemies.find(actor=>actor.id===128+slot);
    if(mercenary&&saved.activations>=mercenary.mercenaryActivations){
      if(saved.active&&(!mercenary.active||saved.activations>mercenary.mercenaryActivations)){
        this.receiveMercenaryActivation(slot,saved.activations);
      }else if(!saved.active&&mercenary.active)this.receiveMercenaryRemoval(mercenary);
      mercenary.mercenaryActivations=saved.activations;
      mercenary.hp=saved.active?Math.min(saved.hp,mercenary.maxHp):0;
    }
    if(this.rule===3&&snapshot.baseCommand!==undefined&&this.baseCommands[slot]!==snapshot.baseCommand)
      this.applyBaseCommand(slot,snapshot.baseCommand);
    for(const shot of snapshot.enemyShots){
      const enemy=this.enemies.find(actor=>actor.id===shot.shooterId);
      if(enemy?.ownerSlot===slot)this.spawnEnemyProjectile(enemy,{...shot,gun:1,remote:true,visualOnly:true,damage:0});
    }
    for(const shot of snapshot.fieldGunShots){
      this.receiveFieldGunSpawn(slot,{...shot,rangeAttack:shot.bulletType,direction:shot.heading},shot.frame);
    }
  }
  makeEnemy(spawn){
    const definition=spawn.definition??this.sector.monsterDefinitions.records.find(d=>d.id===spawn.monster);
    const model=this.models.get(spawn.image);if(!model)throw Error('Missing original enemy model');
    const scale=definition.combat.scalePercent/100,markerY=spawn.markerY??spawn.y;
    const isBaseMercenary=Boolean(this.rule===3&&spawn.isBaseMercenary);
    const isBaseObjective=Boolean(this.rule===3&&!isBaseMercenary&&(spawn.team===1||spawn.team===2));
    const y=isBaseObjective&&Number.isFinite(spawn.y)?spawn.y:(this.world.monsterInitialFloor?.(spawn.x,markerY,spawn.z,Math.fround(model.motion.radius*scale/2+5),Number(definition.fields?.[66]??0))??spawn.y);
    const baseStats=isBaseObjective?nativeBaseNpcStats(definition,this.baseRoomStatAverages()):null;
    const maxHp=isBaseMercenary
      ?(spawn.baseMaxHp??Math.max(1,definition.lifeColumn))
      :isBaseObjective?baseStats.maxHp:definition.lifeColumn;
    return {...spawn,name:koMonsterName(spawn.name??definition.name),y,home:[spawn.x,markerY,spawn.z],baseX:spawn.x,baseY:y,baseZ:spawn.z,baseFacing:(spawn.direction??0)*Math.PI/4,fallSpeed:0,supported:false,definition,model,maxHp,hp:maxHp,
      baseTeam:spawn.team??0,isBaseObjective,isBaseMercenary,baseCommand:3,healEpoch:0,
      respawnCount:0,deadAt:null,respawnAt:null,respawnDuration:0,
      ...(isBaseMercenary?{attackMin:spawn.attackMin??40,attackMax:spawn.attackMax??60,rangedDamage:spawn.rangedDamage??0}:{}),
      ...(isBaseObjective?{attackMin:baseStats.attackMin,attackMax:baseStats.attackMax,rangedDamage:baseStats.rangedDamage}:{}),
      scale,active:isBaseMercenary,isObject:/^\.\.[\\/]iobjs[\\/]/i.test(spawn.image),
      fixedGate:/^planet05_mon05[a-e]$/i.test(spawn.image)&&Number(definition.fields?.[67])===1,
      stationary:isBaseObjective||Number(definition.fields?.[67])===1,
      fixedFacing:isBaseObjective||Number(definition.fields?.[63])===1,
      ownerSlot:Number.isInteger(spawn.ownerSlot)?spawn.ownerSlot:(spawn.id>=128?spawn.id-128:this.hostSlot),obstacleJumpAtMs:0,pendingObstacleJump:null,pendingAirFollowup:null,
      vip:(this.block?.vip??[]).includes(spawn.id),activationBlock:this.blockIndex,
      specialReceivedAtMs:Array(5).fill(0),pendingSpecial:null,
      facing:spawn.direction*Math.PI/4,group:0,frameTime:0,state:'idle',engaged:false,fleeing:false,navigationBlocked:false,guardReactionMs:0,guardPushback:false,guardEffectPulse:0,protectionActive:false,protectionDeadlineMs:0,staggerHitCounts:new Map(),recentHitTimes:new Map(),deferredRecovery:false,recovery30Completions:0,recoveryRequestBlocked:false,pendingRetaliation:null,normalFinisherCount:0,alternate36:false,alternate40:false,hit:false,hits:new Set(),targetAction:0,comboStage:0,missed:false,flash:0,flight:null,jumpDecision:true};
  }
  requestMercenaryActivation(){
    const mercenary=this.mercenary;
    if(!mercenary||!this.canControl||this.pendingMercenaryActivation||(!mercenary.active&&mercenary.mercenaryActivations>=3))return false;
    this.pendingMercenaryActivation=true;
    this.record({type:'mercenary-request',packet:[0x47,0x0c,0,0,this.localPlayerSlot,0]});
    return true;
  }
  serverMercenaryCooldownRemaining(slot){
    const enemy=this.enemies.find(actor=>actor.id===128+slot);
    return Math.max(0,Math.ceil((enemy?.mercenaryReadyAt??0)-this.time*1000));
  }
  activateServerMercenary(slot){
    if(this.authorityMode==='server'&&!this.serverMercenaryCooldownRemaining(slot))this.receiveMercenaryActivation(slot);
  }
  receiveMercenaryActivation(slot=this.localPlayerSlot,restoredActivations=null){
    const local=slot===this.localPlayerSlot;
    if(local)this.pendingMercenaryActivation=false;
    const spawn=local?this.mercenarySpawn:this.remoteMercenarySpawns.find(spawn=>spawn.id===128+slot);
    const enemy=spawn&&this.enemies.find(actor=>actor.id===spawn.id);
    const server=this.authorityMode==='server';
    const owner=server?this.allCombatPlayers().find(player=>player.slot===slot):local?this.player:this.remotePlayers.get(slot);
    if(!enemy||!owner||owner.dead||!enemy.active&&enemy.mercenaryActivations>=3&&restoredActivations===null)return;
    const {x,y,z,facing}=owner;
    const fresh=this.makeEnemy({...spawn,x,y,z,markerY:y});
    const stats=server?owner.character:local?this.character:owner;
    const maxHp=Math.trunc(Number(enemy.definition.fields[14])*(server||local?stats.hp:stats.maxHp)/100);
    const hp=enemy.active?enemy.hp:maxHp;
    const mercenaryActivations=restoredActivations??(enemy.mercenaryActivations+Number(!enemy.active));
    Object.assign(enemy,fresh,{x,y,z,facing,baseY:y,hp,maxHp,mercenaryActivations,active:true,team:3,plan:13,planTarget:-1,
      recoil:null,positionCorrection:null,positionCorrectionFrame:0,
      attackMin:Math.trunc(Number(enemy.definition.fields[15])*stats.attackMin/100),
      attackMax:Math.trunc(Number(enemy.definition.fields[16])*stats.attackMax/100),
      rangedDamage:Math.trunc(Number(enemy.definition.fields[17])*stats.attackMax/100)});
    enemy.pendingMercenaryJump=server||local;
    if(server)enemy.mercenaryReadyAt=this.time*1000+MERCENARY_COOLDOWN_MS;
    enemy.specialReceivedAtMs.fill(Math.floor(this.time*1000+1e-6)>>>0);
    if(local&&restoredActivations===null)nativeStartActiveSkillCooldown(this.mercenaryCooldown,Math.floor(this.time*1000+1e-6)>>>0);
    this.record({type:'mercenary-activated',id:enemy.id,hp,activations:mercenaryActivations});
    if(local&&!server)this.queueMatchPacket(encodeMercenaryStatePacket(slot,true));
  }
  receiveMercenaryRemoval(enemy){
    // C48 resolves the owner slot, then 617450 restores the inactive flag.
    const packet=[0x48,0x0c,0,0,enemy.ownerSlot,0];
    enemy.active=false;enemy.hp=0;enemy.supported=false;
    enemy.pendingMercenaryJump=false;
    this.record({type:'mercenary-removed',id:enemy.id,packet});
    if(enemy.ownerSlot===this.localPlayerSlot)this.queueMatchPacket(encodeMercenaryStatePacket(this.localPlayerSlot,false));
  }
  finalizeEnemyMapContact(enemy){
    if(!this.world.monsterSideCorrection)return;
    const radius=Math.fround(enemy.model.motion.radius*enemy.scale/2+5);
    const bounds=enemy.team===3?(this.bounds??this.block?.bounds):(this.sector.dungeon.blocks[enemy.activationBlock]??this.block)?.bounds;
    [enemy.x,enemy.y,enemy.z]=this.world.monsterSideCorrection(enemy.x,enemy.y,enemy.z,radius,bounds);
  }
  stepEnemySupport(enemy,dt){
    if(!this.world.monsterInitialFloor||Number(enemy.definition.fields?.[67])||enemy.flight||[17,18,19,26,41].includes(enemy.group))return;
    const step=dt*SETTINGS.updatesPerSecond;
    const stepOnce=scale=>{
      enemy.supported||=this.world.monsterValSupport(enemy.x,enemy.y,enemy.z);
      if(enemy.supported){
        // 60fe57 sets A80 on entering a VAL fall volume. Its own path
        // descends by the 30/-500 constants at 610470 and 610496.
        enemy.y=Math.fround(enemy.y-30*scale);
        if(enemy.y>=-500)return false;
        enemy.hp=0;
        this.setAction(enemy,'dead',22);
        if(enemy.team===3)this.receiveMercenaryRemoval(enemy);
        else{
          enemy.active=false;
          if(!enemy.blockCleanup&&!enemy.terminalCleanup){
            this.reportNpcDefeat(enemy,{killerSlot:enemy.ownerSlot});
            this.rebirthAfterDeath(enemy);
          }
        }
        return true;
      }
      const previousY=enemy.y;
      enemy.fallSpeed=Math.fround(enemy.fallSpeed+5*scale);
      enemy.y=Math.fround(enemy.y-enemy.fallSpeed*scale);
      if(enemy.y<0)enemy.y=enemy.baseY=enemy.fallSpeed=0;
      const landing=this.world.monsterLanding(enemy.x,enemy.z,previousY,enemy.y,Math.fround(enemy.model.motion.radius*enemy.scale/2+5));
      if(landing!==null){enemy.y=enemy.baseY=landing;enemy.fallSpeed=0;}
      this.finalizeEnemyMapContact(enemy);
      return false;
    };
    if(Math.abs(step-1)<1e-6){
      enemy.supportAge=(enemy.supportAge??0)+step;
      while(enemy.supportAge+1e-9>=1){
        enemy.supportAge-=1;
        if(stepOnce(1))break;
      }
      return;
    }
    stepOnce(step);
  }
  // p_monai.bin column 59 ("rebirth"): 60f780 replaces a dead NPC with that
  // record type at its own marker (60c1b0 position, 60c300 direction) and
  // resets its state. A block's rebirth list respawns the same spawn while the
  // block is current; 60f780 throttles that request by 5000 ms (GetTickCount).
  rebirthAfterDeath(enemy){
    if(enemy.id>=128||this.completed||this.timedOut)return;
    const next=enemy.definition.rebirthType;
    if(Number.isInteger(next)&&next>=0){
      const definition=this.sector.monsterDefinitions.records.find(d=>d.id===next);
      // A self-reborn type that gates block completion would never clear.
      const endless=next===enemy.monster&&this.block?.trigger.includes(enemy.id);
      if(definition&&this.models.has(definition.image)&&!endless){this.rebornEnemy(enemy,definition);return;}
    }
    if(this.block?.rebirth?.includes(enemy.id))enemy.rebirthAt={time:this.time+SECTOR_REBIRTH_SECONDS,block:this.blockIndex,monster:enemy.monster};
  }
  rebornEnemy(enemy,definition){
    const [x,y,z]=enemy.home;
    const {vip,activationBlock,ownerSlot,reborn=0}=enemy;
    const fresh=this.makeEnemy({id:enemy.id,monster:definition.id,image:definition.image,name:definition.name,x,y,z,direction:enemy.direction,reserved:false});
    for(const key of Object.keys(enemy))if(!(key in fresh))delete enemy[key];
    Object.assign(enemy,fresh,{active:true,vip,activationBlock,ownerSlot,reborn:reborn+1});
    this.nativeEnemyDefinitions?.set(enemy.id,definition);
    this.setAction(enemy,'idle',0);
    enemy.specialReceivedAtMs.fill(Math.floor(this.time*1000+1e-6)>>>0);
    this.record({type:'enemy-reborn',enemy:enemy.id,monster:definition.id});
    this.applyChannelNpcDefeat(enemy);
    for(const packet of this.pendingNpcGenerationPackets.splice(0))this.applyMatchPacket(packet);
  }
  stepRebirths(){
    for(const enemy of this.enemies){
      const due=enemy.rebirthAt;
      if(!due||enemy.active||this.time+1e-9<due.time)continue;
      enemy.rebirthAt=null;
      if(due.block!==this.blockIndex||this.completed||this.teamDefeated)continue;
      const definition=this.sector.monsterDefinitions.records.find(d=>d.id===due.monster);
      if(definition)this.rebornEnemy(enemy,definition);
    }
  }
  get block(){return this.sector.dungeon.blocks[this.blockIndex];}
  get blockElapsedMs(){return Math.max(0,Math.round((this.time-this.blockEnteredAt)*1000));}
  get triggerRemaining(){return this.block.trigger.filter(id=>this.enemies.some(e=>e.id===id&&e.active)).length;}
  enterBlock(index){
    const block=this.sector.dungeon.blocks[index];if(!block)throw Error('Missing recovered sector block');
    // Native 5df370 (0x5e2f51..0x5e30ee, evidence 420) zeroes HP (+0x268 = 0) and
    // calls FUN_006003f0(i, 0x13, ...) on active non-death (group != 22),
    // non-exceptional actors from the previous block so they play knockback (19)
    // -> death (22) instead of disappearing instantly.
    if(this.block)for(const enemy of this.enemies){
      if(enemy.team===3){enemy.activationBlock=index;continue;}
      const originalBlock=this.sector.dungeon.blocks[enemy.activationBlock];
      if(enemy.id<128&&enemy.active&&enemy.hp>0&&enemy.group!==22&&!originalBlock?.exceptional.includes(enemy.id)){
        const baseY=enemy.recoil?.baseY??enemy.flight?.baseY??enemy.y;
        const groundY=enemy.recoil?.groundY??enemy.flight?.groundY??enemy.y;
        const heading=nativeFacingDirection(-Math.sin(enemy.facing??0),-Math.cos(enemy.facing??0));
        enemy.hp=0;enemy.flight=null;enemy.recoil={baseY,groundY};
        enemy.push=DIRECTIONS[heading].map(value=>-value);
        enemy.pendingSpecial=null;enemy.pendingAirFollowup=null;
        enemy.pendingObstacleJump=null;enemy.pendingRetaliation=null;
        enemy.blockCleanup=true;
        this.setAction(enemy,'dying',19);
        this.record({type:'block-cleanup',id:enemy.id,group:19});
      }
    }
    this.blockIndex=index;
    this.blockEnteredAt=this.time;
    this.blockClockVersion++;
    for(const id of block.valid){
      if(sectorSpawnUnused(this.sector,id))continue;
      const enemy=this.enemies.find(e=>e.id===id);if(!enemy)throw Error('Missing native block monster');
      if(enemy.active)continue;
      // 4c5290 loads the block VIP list into +0x722e0; 60eaee copies it into the
      // spawned NPC's +0xd14 (see nativeVipLifeStrike / the passive reset skip).
      enemy.vip=(block.vip??[]).includes(id);
      enemy.activationBlock=index;
      // Marker37 is an exceptional reserve outside the recovered floor. Keep its
      // original identity/data without inventing a location on the playable map.
      if(!enemy.reserved){
        enemy.active=true;this.setAction(enemy,'idle',0);
        enemy.specialReceivedAtMs.fill(Math.floor(this.time*1000+1e-6)>>>0);
        enemy.pendingSpecial=null;enemy.pendingAirFollowup=null;
        this.applyChannelNpcDefeat(enemy);
      }
    }
    for(const id of block.trigger)if(!sectorSpawnUnused(this.sector,id)&&!this.enemies.some(e=>e.id===id&&!e.reserved))throw Error('Unresolved native completion target');
    // Keep shared collision bounds open for every player. Only each actor's
    // forward gate is narrowed after that actor crosses into a later region.
    const globalBounds=sectorUnlockedBounds(this.sector.dungeon.blocks,index,0);
    this.bounds=sectorUnlockedBounds(this.sector.dungeon.blocks,index,this.authorityMode==='server'?0:this.forwardLockIndex);
    if(globalBounds)this.world.setSectorBounds?.(globalBounds);
    this.record({type:'block-entered',block:index});
  }
  updateProgression(){
    if(!this.progression||this.completed||this.timedOut)return;
    if(this.rule===0||this.rule===1)return;
    if(this.rule===3){
      const bases=this.enemies.filter(e=>e.isBaseObjective);
      if(!bases.length)return;
      const t1Alive=bases.some(e=>e.baseTeam===1&&e.hp>0);
      const t2Alive=bases.some(e=>e.baseTeam===2&&e.hp>0);
      let winner=0;
      if(!t1Alive&&t2Alive)winner=2;
      else if(!t2Alive&&t1Alive)winner=1;
      if(winner){
        this.completed=true;
        this.baseWinnerTeam=winner;
        const localWon=this.playerTeam(this.localPlayerSlot,this.localPlayerPosition)===winner;
        this.outcome=localWon?'clear':'die';
        this.player.cancelBufferedInput();
        this.record({type:'base-win',winnerTeam:winner,localWon});
      }
      return;
    }
    if(this.teamDefeated)return;
    if((this.authorityMode!=='server'&&this.advanceConfirmedPeerSections())||this.triggerRemaining)return;
    this.record({type:'block-cleared',block:this.blockIndex});
    if(this.blockIndex+1<this.sector.dungeon.blocks.length){
      const next=this.blockIndex+1;
      if(this.multiplayerEnabled&&this.authorityMode==='solo')this.queueMatchPacket(encodeSectorBlockAdvancePacket(this.localPlayerSlot,next));
      this.enterBlock(next);
    }
    else{this.completed=true;this.player.cancelBufferedInput();this.record({type:'sector-cleared',kills:this.kills});}
  }
  applyPeerSection(section){
    if(!Number.isInteger(section)||section<=this.blockIndex||section>=this.sector.dungeon.blocks.length)return;
    this.peerSection=Math.max(this.peerSection,section);
    this.advanceConfirmedPeerSections();
  }
  advanceConfirmedPeerSections(){
    if(!this.progression||this.teamDefeated||this.completed||this.timedOut)return false;
    const original=this.blockIndex;
    while(this.blockIndex<this.peerSection&&this.block.trigger.every(id=>this.peerSectionObjectiveComplete(id))){
      this.record({type:'block-cleared',block:this.blockIndex});
      this.enterBlock(this.blockIndex+1);
    }
    return this.blockIndex!==original;
  }
  peerSectionObjectiveComplete(id){
    if(sectorSpawnUnused(this.sector,id))return true;
    if(!this.channelNpcDefeats.has(id))return false;
    const enemy=this.enemies.find(actor=>actor.id===id);
    if(!enemy?.active)return true;
    const next=enemy.definition.rebirthType;
    return this.channelNpcDefeated(enemy)&&!this.block.rebirth?.includes(id)&&
      (!Number.isInteger(next)||next<0||next===enemy.monster);
  }
  takeKillReports(){const reports=this.pendingKillReports;this.pendingKillReports=[];return reports;}
  takeNetSysStateReports(){const reports=this.pendingNetSysStateReports;this.pendingNetSysStateReports=[];return reports;}
  confirmNpcDefeats(ids=[],forms={}){
    for(const id of ids){
      const form=forms[id]??0;
      if(!Number.isInteger(form)||form<0||form<=(this.channelNpcDefeats.get(id)??-1))continue;
      const enemy=this.enemies.find(actor=>actor.id===id&&actor.id<128);
      if(!enemy)continue;
      this.channelNpcDefeats.set(id,form);
      for(const [key,report] of this.peerKillReports){
        if(report.id===id&&report.form<=form)this.peerKillReports.delete(key);
      }
      this.applyChannelNpcDefeat(enemy);
    }
    this.advanceConfirmedPeerSections();
  }
  channelNpcDefeated(enemy){
    return (this.channelNpcDefeats.get(enemy.id)??-1)>=(enemy.reborn??0);
  }
  applyChannelNpcDefeat(enemy){
    if(!enemy.active||!this.channelNpcDefeated(enemy)||enemy.hp===0&&['dying','death','dead'].includes(enemy.state))return;
    if(enemy.state==='hurt'&&[17,18,19,26].includes(enemy.group)){
      enemy.hp=0;
      enemy.state='dying';
      enemy.lethalRecoilApplied=true;
      return;
    }
    enemy.hp=0;
    enemy.flight=null;enemy.recoil=null;
    this.setAction(enemy,'death',22);
  }
  reportNpcDefeat(enemy,{cleanup=false,killerSlot=this.localPlayerSlot}={}){
    if(this.authorityMode==='server'){
      if(enemy.id>=128)return;
      if(!cleanup){
        if(enemy.isObject||enemy.isBaseObjective)this.objectsDestroyed++;
        else this.kills++;
      }
      this.onServerNpcDefeated?.(enemy,{cleanup,killerSlot});
      return;
    }
    if(enemy.id>=128||this.channelNpcDefeated(enemy))return;
    if(!cleanup){
      if(enemy.isObject||enemy.isBaseObjective)this.objectsDestroyed++;
      else this.kills++;
    }
    if(enemy.isBaseObjective)return;
    const departed=this.departedPeerSlots.has(killerSlot);
    if(killerSlot===this.localPlayerSlot||departed&&enemy.ownerSlot===this.localPlayerSlot)
      this.pendingKillReports.push({id:enemy.id,monster:enemy.monster,slot:this.localPlayerSlot});
    else if(this.remotePlayers.has(killerSlot)||departed){
      const form=enemy.reborn??0,key=enemy.id*256+form;
      if(!this.peerKillReports.has(key))this.peerKillReports.set(key,{id:enemy.id,monster:enemy.monster,slot:killerSlot,form});
    }
  }
  get dead(){return this.hp<=0;}
  get teamDefeated(){
    return this.multiplayerEnabled
      ?this.allCombatPlayers().every(pl=>pl.dead||pl.hp<=0)
      :this.dead;
  }
  get allRemoteLinksStale(){
    return this.remotePlayers.size>0&&[...this.remotePlayers.values()].every(remote=>remote.linkStale);
  }
  enemyTeamDefeated(enemy){
    if(this.authorityMode==='server'&&enemy.team===3)return !this.allCombatPlayers().some(pl=>pl.slot===enemy.ownerSlot&&pl.hp>0&&!pl.dead&&!pl.wsDisconnected);
    return this.multiplayerEnabled&&enemy.team!==3?this.teamDefeated:this.dead;
  }
  // 49a2c0 permits the equipped pack while down, including the death-check
  // window after action 22 finishes. One use per run.
  revivalPackReady(spectating=false){return this.rule===2&&nativeRevivalPackReady({packId:this.character.revivalPack??0,count:this.revivalPackCount??this.character.revivalPackCount??0,used:false,down:this.dead&&(!this.defeatReady||this.deathWindowOpen||this.voidDefeat||spectating)&&!this.completed&&!this.timedOut&&!this.terminalConfirmed});}
  useRevivalPack(spectating=false){
    if(!this.revivalPackReady(spectating))return false;
    this.consumeRevivalPack();
    this.playerReaction=null;this.hp=this.maxHp;this.deathWindowOpen=false;this.voidDefeat=false;
    this.playerHitCounts.clear();this.playerRecentNpcHits.clear();this.pvpLightHitCounts.clear();
    this.deferredRecoveryAction=null;this.recoveryAction30Completions=0;
    this.player.reset();
    if(this.multiplayerEnabled)this.queuePlayerPose();
    this.record({type:'revival-pack'});
    return true;
  }
  consumeRevivalPack(){
    this.revivalPackCount=Math.max(0,(this.revivalPackCount??this.character.revivalPackCount??1)-1);
    if(this.character)this.character.revivalPackCount=this.revivalPackCount;
  }
  // 0x49a560..0x49a9d9: raw DIK 0x22 (G) while alive uses slot-2 Sector HP packs.
  hpPackReady(){
    if(this.rule!==2)return false;
    const packId=this.character.hpPack??this.character.revivalPack??0;
    const count=this.hpPackCount??this.revivalPackCount??this.character.hpPackCount??this.character.revivalPackCount??1;
    return nativeHpPackHeal({packId,count,down:this.dead||this.completed||this.timedOut,hp:this.hp,maxHp:this.maxHp})>0;
  }
  syncHpPackCount(count){
    this.hpPackCount=this.revivalPackCount=count;
    this.character.hpPackCount=this.character.revivalPackCount=count;
    if(!count)this.character.hpPack=this.character.revivalPack=0;
  }
  useHpPack(acceptedRemaining=null){
    if(this.rule!==2)return false;
    const packId=this.character.hpPack??this.character.revivalPack??0;
    const count=this.hpPackCount??this.revivalPackCount??this.character.hpPackCount??this.character.revivalPackCount??1;
    const heal=nativeHpPackHeal({packId,count,down:this.dead||this.completed||this.timedOut,hp:this.hp,maxHp:this.maxHp});
    if(acceptedRemaining!==null)this.syncHpPackCount(acceptedRemaining);
    if(heal<=0)return false;
    if(acceptedRemaining===null)this.syncHpPackCount(count-1);
    this.hp=Math.min(this.maxHp,this.hp+heal);
    this.record({type:'hp-pack',packId,heal,hp:this.hp});
    if(this.multiplayerEnabled){
      this.queueMatchPacket(encodePlayerCombatLabelPacket({
        slot:this.localPlayerSlot,
        targetSlot:this.localPlayerSlot,
        labelCode:4,
      }));
    }
    return true;
  }
  get defeatReady(){return this.dead&&(this.voidDefeat||this.playerReaction?.group===22&&this.playerReaction.frameTime+1e-9>=this.playerModel.motion.groups[22].length/SETTINGS.updatesPerSecond);}
  get sectorOutcome(){
    if(this.timedOut)return 'timeout';
    if(this.isPvpRule())return this.completed?(this.outcome??'clear'):null;
    return this.completed?'clear':this.defeatReady?'die':null;
  }
  respawnLocalPvpPlayer(){
    if(this.rule!==3||this.completed||this.timedOut)return;
    const start=matchPlayerStart(this.sector,{
      rule:this.rule,slot:this.localPlayerSlot,position:this.localPlayerPosition,
      seed:this.matchSeed,teamIndex:this.localTeamIndex,world:this.world,
    });
    this.hp=this.maxHp;
    this.voidDefeat=false;
    this.pvpRespawnAt=null;
    this.pvpRespawnDuration=0;
    this.playerReaction=null;
    this.pvpLightHitCounts.clear();
    this.playerProtectionUntil=this.time+2.0;
    this.pvpSpawnProtectedUntil=this.time+2.0;
    this.deaths++;
    this.slotDeaths[this.localPlayerSlot]=(this.slotDeaths[this.localPlayerSlot]??0)+1;
    [this.player.x,this.player.y,this.player.z]=start.position;
    this.player.vx=0;this.player.vy=0;this.player.vz=0;
    this.player.grounded=true;this.player.jumpFlight=null;this.player.skillFlight=false;
    this.player.lastLandedGroup=null;
    this.player.facing=start.facing??0;
    this.player.setGroup(0);
    this.player.frameTime=0;
    if(this.multiplayerEnabled){
      this.queueMatchPacket(encodePlayerVitalsPacket({slot:this.localPlayerSlot,hp:this.hp,flags:1}));
    }
    this.queuePlayerPose({forceRefresh:true});
    this.record({type:'pvp-respawn',slot:this.localPlayerSlot,position:start.position});
  }
  get sectorHitCredit(){return Math.trunc(this.hitCredit)&0xffff;}
  get sectorCleanupPending(){return this.enemies.some(enemy=>enemy.terminalCleanup&&enemy.active);}
  applySectorTimeOver(){
    if(this.terminalConfirmed)return;
    this.timedOut=true;
    this.player.cancelBufferedInput();
    this.enemyProjectiles=[];
    this.fieldGunProjectiles=[];
    this.acknowledgeSectorOutcome();
  }
  acknowledgeSectorOutcome(){
    if(!this.sectorOutcome||this.terminalConfirmed)return;
    this.terminalConfirmed=true;
    if(this.sectorOutcome!=='clear')return;
    const isServer=this.authorityMode==='server';
    for(const enemy of this.enemies){
      // 5e68c0 sends C43 action19 with maximum life for active local NPCs.
      // 0x572430 skips Base objectives (enemy + 0xd48 == -1) and cleans up losing-team Base mercenaries.
      if(enemy.id>=128||enemy.isBaseObjective||!enemy.active||enemy.hp<=0)continue;
      if(!isServer&&enemy.ownerSlot!==this.localPlayerSlot)continue;
      if(this.rule===3&&this.baseWinnerTeam>0&&enemy.baseTeam===this.baseWinnerTeam)continue;
      const baseY=enemy.recoil?.baseY??enemy.flight?.baseY??enemy.y;
      const groundY=enemy.recoil?.groundY??enemy.flight?.groundY??enemy.y;
      const heading=nativeFacingDirection(-Math.sin(enemy.facing??0),-Math.cos(enemy.facing??0));
      const auxiliary=this.npcRecoilBase(enemy);
      if(this.multiplayerEnabled&&!isServer){
        this.queueMatchPacket(nativeMonsterBulletRecoilPacket({
          slot:this.localPlayerSlot,
          targetId:enemy.id,
          heading,
          damage:enemy.maxHp,
          position:[enemy.x,enemy.y,enemy.z],
          auxiliary,
          parameter:enemy.recoilParameter??0,
          playerFrame:0,
          reaction:19,
        }),enemy);
      }
      enemy.hp=0;enemy.flight=null;enemy.recoil={baseY,groundY};
      enemy.push=DIRECTIONS[heading].map(value=>-value);
      enemy.terminalCleanup=true;
      this.setAction(enemy,'dying',19);
      // The clear animation breaks surviving barrels too. Let the local
      // channel evaluate their drop rules without counting a mob kill.
      if(enemy.isObject){
        if(isServer)this.onServerNpcDefeated?.(enemy,{cleanup:true});
        else this.reportNpcDefeat(enemy,{cleanup:true});
      }
      this.record({type:'sector-cleanup',id:enemy.id,group:19});
    }
  }
  get alive(){return this.enemies.filter(e=>e.active&&e.hp>0&&!e.isObject).length;}
  get canControl(){return !this.dead&&!this.completed&&!this.timedOut&&!this.playerReaction;}
  setPlayerForm(transformed,modelKey=null){
    if(typeof transformed!=='boolean')throw Error('Invalid native player form');
    if(transformed){
      const selected=(modelKey&&this.transformedModels?.get(modelKey))||this.transformedPlayerModel;
      if(!selected)throw Error('Missing original transformed player model');
      // Fail before swapping any body state if the required attack sheet is
      // absent. Activation is still owned by the traced23-completion path.
      for(const key of ['transformedAttackMin','transformedAttackMax'])if(!Number.isInteger(this.character[key])||this.character[key]< -0x80000000||this.character[key]>0x7fffffff)throw Error('Missing or invalid '+key);
      if(this.maxTransformGauge&&(!this.transformationRules||!Number.isInteger(this.character.transformEfficiencyAbility)))throw Error('Missing recovered transformed gauge rules or efficiency ability');
      const motion=selected.motion;
      if(![motion.radius,motion.nativeParameters['34'],motion.nativeParameters['38']].every(Number.isFinite))throw Error('Missing original transformed movement parameters');
      this.playerModel=selected;
      Object.assign(this.player,{motion,radius:motion.radius/2+5,walkPerTick:motion.nativeParameters['34'],runPerTick:motion.nativeParameters['38']});
    }else{
      this.playerModel=this.normalPlayerModel;Object.assign(this.player,this.normalMovement);
    }
    // Keep the same speed stat, action/counters, position, HP and charge. The
    // lifecycle caller selects24 after toggling form; this method only binds it.
    this.transformed=transformed;
    this.alternateModel=Boolean(transformed&&(this.transformPreview?.flags?.alternateModel||(modelKey&&modelKey===(this.character.alternateTransformDescriptor?.key??'spt_char000'))));
    this.player.transformed=transformed;
    if(!this.transformPreview?.enabled&&this.authorityMode==='solo')this.queueMatchPacket(encodePlayerTransformPacket({slot:this.localPlayerSlot,reason:transformed?1:0,modelKey:modelKey?1:0}));
  }
  triggerHolodeckTileLanding(group){
    if(this.authorityMode==='client'||!this.world?.isHolodeck)return null;
    const step=(this.transformed||group===59||group===60)?2:1;
    const hit=this.world.damageHolodeckTileAt(this.player.x,this.player.y,this.player.z,this.player.radius,step);
    if(!hit)return null;
    this.queueMatchPacket(nativeHolodeckTileBreakPacket({slot:this.localPlayerSlot,instanceIndex:hit.instanceIndex,resource:hit.resource}));
    this.record({type:'holodeck-tile-damage',instanceIndex:hit.instanceIndex,resource:hit.resource,group});
    return hit;
  }
  enforceForwardProgression({advance=true,serverIndex=null}={}){
    if(this.rule!==2||this.authorityMode==='server'||this.blockIndex<0)return;
    const blocks=this.sector.dungeon.blocks;
    if(Number.isInteger(serverIndex)&&serverIndex>=0&&serverIndex<=this.blockIndex){
      // The server is the source of truth, including on reconnect and prediction correction.
      this.player.forwardLockIndex=serverIndex;
      this.forwardLockIndex=serverIndex;
      this.bounds=sectorUnlockedBounds(blocks,this.blockIndex,serverIndex);
      return;
    }
    if(this.voidDefeat)return;
    const {index}=enforceForwardLock(blocks,this.blockIndex,this.player,{advance});
    this.forwardLockIndex=index;
    this.bounds=sectorUnlockedBounds(blocks,this.blockIndex,index);
  }
  stepPlayer(input,dt){
    if(this.timedOut||this.voidDefeat)return;
    this.enforceForwardProgression();
    // A reaction owns movement. Integrating the old jump as well applies two
    // trajectories and keeps moving air attacks travelling after a hit.
    if(!this.playerReaction){
      // The clear banner and result overlay leave the winning player in play.
      const controls=this.canControl||this.completed&&!this.dead?input:{};
      if(!this.transformPreview?.stepPlayer(controls,dt))this.player.step(controls,dt);
      if(this.player.lastLandedGroup!=null){
        const landed=this.player.lastLandedGroup;
        this.player.lastLandedGroup=null;
        this.triggerHolodeckTileLanding(landed);
        this.onPlayerLanding?.(this.playerModel,{...this.player,group:landed},this.localPlayerSlot);
      }
    }
    this.enforceForwardProgression();
    if(this.authorityMode!=='client')this.checkVoidDefeat();
  }
  playChatEmote(slot,group){
    if(this.completed||this.timedOut||this.terminalConfirmed)return false;
    if(slot===this.localPlayerSlot){
      if(!this.canControl||!canStartSectorEmote(this.player,{transformed:this.transformed,motion:this.playerModel.motion},group))return false;
      this.player.actionDirection=[0,0];
      this.player.queuedAttack=null;
      if(this.player.group===group){this.player.frameTime=0;this.player.actionId++;}
      else this.player.setGroup(group);
      return true;
    }
    const remote=this.remotePlayers.get(slot);
    if(!remote||remote.dead||remote.confirmedDown||remote.hp<=0||remote.wsDisconnected||
      !canStartSectorEmote(remote,{transformed:remote.transformed,motion:this.remotePlayerModel(remote)?.motion},group))return false;
    remote.group=group;
    remote.frameTime=0;
    return true;
  }
  checkVoidDefeat(){
    if(this.completed||this.timedOut||this.voidDefeat||!(this.player.y<=SECTOR_VOID_Y))return;
    this.voidDefeat=true;
    this.hp=0;
    this.playerReaction=null;
    freezeVoidActor(this.player);
    if(this.isPvpRule()&&this.multiplayerEnabled){
      const rawDir=nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing),false);
      this.queueMatchPacket(encodePlayerVitalsPacket({slot:this.localPlayerSlot,hp:0,flags:2}));
      this.queueMatchPacket(encodePlayerReactionPosePacket({
        slot:this.localPlayerSlot,group:22,direction:rawDir<0?0:rawDir,
        position:[this.player.x,this.player.y,this.player.z],velocity:[0,0,0],
        actionSerial:this.player.actionId??0,transformed:this.transformed,
        alternateModel:Boolean(this.transformed&&(this.alternateModel||this.transformPreview?.flags?.alternateModel)),
      }));
    }
    this.record({type:'player-died',cause:'void'});
  }
  nativeProtectionDuration(){return this.rule===3?0.25:1.5;}
  armRemoteProtection(remote){remote.protectionUntil=Math.max(remote.protectionUntil??0,this.time+this.nativeProtectionDuration());}
  get recoveryProtected(){return this.time+1e-9<this.playerProtectionUntil;}
  get playerPose(){return this.playerReaction?{...this.player,group:this.playerReaction.group,frameTime:this.playerReaction.frameTime,actionId:this.playerReaction.serial??this.player.actionId}:this.player;}
  record(event){this.events.push({...event,eventId:++this.eventId,time:Number(this.time.toFixed(3))});if(this.events.length>32)this.events.shift();}
  recordEnemyLightHit(enemy,attackerSlot=this.localPlayerSlot){
    if(!Number.isInteger(attackerSlot)||attackerSlot<0||attackerSlot>7)throw Error('Invalid enemy light-hit player slot');
    // Sector15/16 receive updates both510 count and2d0 timestamp columns.
    enemy.staggerHitCounts.set(attackerSlot,nativeEnemyStaggerCount(enemy.staggerHitCounts.get(attackerSlot)));
    enemy.recentHitTimes.set(attackerSlot,Math.floor(this.time*1000+1e-6)>>>0);
  }
  requestEnemyRecovery(enemy){
    // C3a receive checks nativeD14, then setsA20 and clears all2d0 columns.
    // It does not change the current action, protection deadline orA24 counter.
    if(enemy.vip||enemy.recoveryRequestBlocked)return false;
    enemy.deferredRecovery=true;enemy.recentHitTimes.clear();
    this.record({type:'enemy-recovery-deferred',id:enemy.id,group:30});return true;
  }
  queueEnemyRetaliation(enemy){
    const chance=enemy.definition.combat.retaliationChance??Number(enemy.definition.fields?.[41]??0);
    const attacker=nativeEnemyRetaliationAttacker(enemy.staggerHitCounts,chance,this.random);
    if(attacker===-1)return;
    const defaultSource=this.sector?.monsterDefinitions?.records?.find(rec=>rec.id===0)??null;
    const timerSource=this.nativeEnemyDefinitions.get(attacker)??this.nativeEnemyDefinitions.get(attacker-8)??defaultSource;
    const duration=timerSource?(timerSource.combat?.protectionMs??Number(timerSource.fields?.[61]??0)):0;
    enemy.protectionActive=true;
    enemy.protectionDeadlineMs=nativeEnemyProtectionDeadline(Math.floor(this.time*1000+1e-6),duration);
    // Native 0x6003f0 sets stage260=3 then sends request 7 (0xc2a selector 3 -> action 10,
    // never 36/40 even when +0xd04/+0xd08 are already armed). Preserve pre-hit heading.
    enemy.pendingRetaliation={group:NATIVE_ENEMY_RETALIATION_ACTION,facing:enemy.facing};
    enemy.staggerHitCounts.clear();
    this.record({type:'enemy-retaliation-request',id:enemy.id,attackerSlot:attacker,group:NATIVE_ENEMY_RETALIATION_ACTION,protectionMs:duration});
  }
  setAction(enemy,state,group){
    const requestedIdle=group===0;
    if(requestedIdle&&enemy.group===21&&enemy.deferredRecovery){
      //6003f0 clears the idle target ledger BEFORE converting21->0 into30.
      group=30;state='recovery';enemy.deferredRecovery=false;enemy.recovery30Completions=0;
    }
    if([17,18,19,26].includes(group))enemy.staggerHitCounts.clear();
    else if([15,16].includes(group))this.queueEnemyRetaliation(enemy);
    if(group===37||(group===0&&enemy.group===21&&!enemy.protectionActive)){
      // Native6003f0 arms18/1c on37, or idle0 from get-up21 if18 is clear.
      // Other transitions preserve the timer. Counter37 always refreshes it.
      const duration=enemy.definition.combat.protectionMs??Number(enemy.definition.fields?.[61]??0);
      enemy.protectionActive=true;
      enemy.protectionDeadlineMs=nativeEnemyProtectionDeadline(Math.floor(this.time*1000+1e-6),duration);
    }
    enemy.state=state;enemy.group=group;enemy.frameTime=0;enemy.actionSerial=(enemy.actionSerial??0)+1;enemy.hits.clear();enemy.hit=false;
    enemy.rangedEmissionFrame=null;
    enemy.fleeing=state==='flee';
    enemy.comboStage=state==='attack'&&[36,40].includes(group)?enemy.comboStage:state==='attack'&&group>=7&&group<=10?Math.min(3,group-6):0;
    const stats=enemy.definition.combat;
    Object.assign(enemy,nativeEnemyFinisherReceive(enemy,group,stats.finisher36Threshold??Number(enemy.definition.fields?.[47]??0),stats.finisher40Threshold??Number(enemy.definition.fields?.[53]??0)));
    // Native6003f0 clears the target-action table at20 only on entering idle0.
    // It is distinct from per-action sweep deduplication and the7e0 hit counts.
    if(requestedIdle){enemy.targetAction=0;enemy.npcContactActions?.clear();}
    if(!['chase','brake'].includes(state))enemy.runPlan=null;
    if(state!=='guard'||group!==28)enemy.guardPushback=false;
    if(state!=='flinch'){enemy.flinchSlide=false;enemy.flinchDirection=null;}
    if(enemy.ownerSlot===this.localPlayerSlot)this.queueNpcPose(enemy);
  }
  queueNpcPose(enemy){
    if(!this.multiplayerEnabled)return;
    const rawDir=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing),false);
    const dir=rawDir<0?0:rawDir;
    enemy.lastBroadcastDirection=dir;
    enemy.lastBroadcastTick=this.gearTick;
    if(enemy.state==='jump'&&enemy.flight&&[4,5,6].includes(enemy.flight.group)&&enemy.lastBroadcastJumpSerial!==enemy.actionSerial){
      enemy.lastBroadcastJumpSerial=enemy.actionSerial;
      this.queueMatchPacket(encodeNpcJumpPacket({
        slot:this.localPlayerSlot,npcId:enemy.id,direction:dir,
        position:[enemy.x,enemy.y,enemy.z],selector:enemy.flight.group-4,actionSerial:enemy.actionSerial,
        attackFrame:Number.isFinite(enemy.flight.attackAt)?enemy.flight.attackAt:0xffffffff,
      }),enemy);
      return;
    }
    this.queueMatchPacket(encodeNpcActionPacket({
      slot:this.localPlayerSlot,npcId:enemy.id,group:enemy.group,direction:dir,
      position:[enemy.x,enemy.y,enemy.z],actionSerial:enemy.actionSerial,
    }),enemy);
  }
  duration(actor){
    const groups=actor.model?.motion?.groups;
    const len=groups?.[actor.group]?.length;
    const effective=len>0?len:(groups?.[0]?.length>0?groups[0].length:0);
    return effective/SETTINGS.updatesPerSecond;
  }
  faceTarget(enemy,target=this.player){
    if(!target||enemy.fixedGate||enemy.fixedFacing)return;
    const direction=nativeFacingDirection(target.x-enemy.x,target.z-enemy.z,enemy.fleeing);
    if(direction!==-1)enemy.facing=DIRECTION_ANGLES[direction];
  }
  tryEnemyAirCounter(enemy,target=this.playerPose){
    if(!enemy.model.motion.groups[39]?.length)return false;
    const chance=enemy.definition.combat.airCounterChance??Number(enemy.definition.fields?.[52]??0);
    if(!nativeEnemyAirCounterRoll(target.group,chance,this.random,{npcTarget:target?.id!==undefined}))return false;
    // Native6130c0 requests39 with current facing, resets stage260 via602d70
    // and clears plan7129c without clearing target ledger20.
    this.setAction(enemy,'attack',39);
    if(enemy.team===3)enemy.plan=0;
    this.record({type:'enemy-air-counter',id:enemy.id,group:39,targetGroup:target.group});
    return true;
  }
  enemyPlayerInDetectionRange(enemy){
    if(this.rule===3&&enemy.isBaseObjective)return Boolean(this.selectBaseObjectiveTarget(enemy));
    if(this.multiplayerEnabled&&enemy.id<128)return Boolean(this.selectEnemyPlayerTarget(enemy));
    if(this.isFriendlyBaseActor(enemy))return false;
    const {x,y,z}=this.player;
    const dx=Math.fround(x-enemy.x),dy=Math.fround(y-enemy.y),dz=Math.fround(z-enemy.z);
    const distance=Math.fround(dx*dx+dy*dy+dz*dz);
    const range=Math.fround(enemy.definition.combat.detectionRange);
    return distance<Math.fround(range*range);
  }
  enemySpecialTarget(enemy,excludedPlayerSlot=-1,excludedNpcId=-1){
    // 5f2dd0 / 613480 search NPC slots first, then player slots.
    const fields=enemy.definition.fields;
    const range=Math.fround(enemy.definition.combat.detectionRange);
    const upper=Number(fields?.[26]??0),lower=Number(fields?.[27]??0);
    let bestDistance=Math.fround(range*range),target=null;
    for(const other of this.enemies){
      if(other===enemy||other.id===excludedNpcId||other.id>=136||!other.active||other.hp<=0||other.supported||other.protectionActive||
         other.definition.combat.damageImmunity||(other.team??0)===(enemy.team??0)||
         (enemy.team===3&&isMercenaryUnreachableObject(other)))continue;
      if(other.group===22||(!other.definition.combat.hitDuringRecovery&&[17,18,19,20,21,23,24,26].includes(other.group)))continue;
      const dx=Math.fround(other.x-enemy.x),dy=Math.fround(other.y-enemy.y),dz=Math.fround(other.z-enemy.z);
      const [,sourceY]=npcDisplayOffset(enemy),[,targetY]=npcDisplayOffset(other);
      const displayedY=Math.fround(dy+targetY-sourceY);
      if((upper&&displayedY>upper)||(lower&&displayedY < -lower))continue;
      const distance=Math.fround(dx*dx+dy*dy+dz*dz);
      if(distance<bestDistance||(distance===bestDistance&&target&&other.id<target.actor.id)){
        bestDistance=distance;target={actor:other,slot:other.id};
      }
    }
    if(enemy.id>=128)return target;
    // E2 multi-player target-slot filtering across local + remote slots.
    if(this.multiplayerEnabled){
      const alternate=Math.fround(Number(fields?.[33]??0)),altSq=Math.fround(alternate*alternate);
      let playerTarget=target;
      for(const candidate of this.allCombatPlayers()){
        if(candidate.slot===excludedPlayerSlot||candidate.dead||candidate.wsDisconnected||!nativeEnemyTargetEligible(candidate.group,candidate.protection))continue;
        if(this.isFriendlyBaseActor(enemy,candidate.slot,candidate.position??0))continue;
        const dx=Math.fround(candidate.x-enemy.x),dy=Math.fround(candidate.y-enemy.y),dz=Math.fround(candidate.z-enemy.z);
        const distance=Math.fround(dx*dx+dy*dy+dz*dz);
        if(distance<bestDistance||(this.enemyExpandedTargetRadius&&distance<altSq)){
          bestDistance=distance;playerTarget={actor:candidate,slot:candidate.slot};
        }
      }
      return playerTarget;
    }
    if(excludedPlayerSlot===this.localPlayerSlot||this.defeatReady||this.isFriendlyBaseActor(enemy)||
       !nativeEnemyTargetEligible(this.playerPose.group,this.recoveryProtected))return target;
    const dx=Math.fround(this.player.x-enemy.x),dy=Math.fround(this.player.y-enemy.y),dz=Math.fround(this.player.z-enemy.z);
    const distance=Math.fround(dx*dx+dy*dy+dz*dz),alternate=Math.fround(Number(fields?.[33]??0));
    if(distance<bestDistance||(this.enemyExpandedTargetRadius&&distance<Math.fround(alternate*alternate))){
      return {actor:this.player,slot:this.localPlayerSlot};
    }
    return target;
  }
  isEnemyGrounded(enemy){
    return !enemy.flight&&Math.abs(enemy.y-(enemy.baseY??enemy.y))<1e-4;
  }
  advanceEnemyIdleFrame(enemy,dt){
    const dur=this.duration(enemy);
    enemy.frameTime+=dt;
    if(dur>0&&enemy.frameTime+1e-9>=dur){
      if(enemy.group===0){enemy.hits.clear();enemy.hit=false;}
      const rem=enemy.frameTime-dur;
      enemy.frameTime=rem>1e-6?(rem%dur):0;
    }
  }
  queueEnemySpecial(enemy){
    //5f3630 polls these ground poses in index order. The solo controller
    //authors requests only for its own active NPCs and one local player.
    if(!enemy.active||enemy.pendingSpecial||enemy.hp<=0||!this.isEnemyGrounded(enemy)||!this.ownsNpc(enemy)||
       ![0,1,2,15,16].includes(enemy.group)||this.enemyTeamDefeated(enemy)||this.completed)return false;
    if(!this.enemySpecialTarget(enemy))return false;
    const now=Math.floor(this.time*1000+1e-6)>>>0;
    for(let index=0;index<5;index++){
      const group=31+index;
      const special=nativeEnemySpecial(enemy.definition,group);
      if(special.cooldownSeconds===0||!enemy.model.motion.groups[group]?.length||
         !nativeEnemySpecialReady(special.cooldownSeconds,now,enemy.specialReceivedAtMs[index]))continue;
      //C3F carries the current facing and pose. The cooldown belongs to
      //receipt, so queueing this action leaves its timestamp unchanged.
      enemy.pendingSpecial={group,facing:enemy.facing,position:[enemy.x,enemy.y,enemy.z]};
      this.record({type:'enemy-special-request',id:enemy.id,group,index});
      return true;
    }
    return false;
  }
  applyEnemySpecial(enemy){
    const pending=enemy.pendingSpecial;enemy.pendingSpecial=null;
    if(!pending||enemy.hp<=0||this.enemyTeamDefeated(enemy)||this.completed)return;
    enemy.specialReceivedAtMs[pending.group-31]=Math.floor(this.time*1000+1e-6)>>>0;
    this.setAction(enemy,'attack',pending.group);
    [enemy.x,enemy.y,enemy.z]=pending.position;enemy.facing=pending.facing;
    enemy.flight=null;enemy.recoil=null;
    this.record({type:'enemy-special',id:enemy.id,group:pending.group});
  }
  findEnemyGuardThreat(enemy){
    const guardRange=enemy.definition.combat.guardRange??Number(enemy.definition.fields?.[38]??0);
    if(!this.multiplayerEnabled||enemy.team===3){
      if(enemy.team===3)return {status:this.pollMercenaryGuard(enemy,false),actor:this.player};
      if(this.isFriendlyBaseActor(enemy))return {status:-1,actor:null};
      const pose=this.playerPose;
      const dx=Math.fround(pose.x-enemy.x),dy=Math.fround(pose.y-enemy.y),dz=Math.fround(pose.z-enemy.z);
      const distSq=Math.fround(Math.fround(dx*dx+dy*dy)+dz*dz);
      const npcToPlayer=nativeFacingDirection(pose.x-enemy.x,pose.z-enemy.z,false);
      const playerDir=nativeFacingDirection(-Math.sin(pose.facing),-Math.cos(pose.facing),false);
      const status=nativeEnemyGuardThreat(pose.group,distSq,guardRange,npcToPlayer,playerDir,enemy.guardReactionMs??0,{playerAlive:!this.dead});
      if(status>=0)enemy.guardReactionMs=0;
      return {status,actor:this.player};
    }
    let bestStatus=-1,bestActor=null,bestDistSq=Infinity;
    for(const pl of this.allCombatPlayers()){
      if(pl.dead||pl.hp<=0||pl.wsDisconnected||this.isFriendlyBaseActor(enemy,pl.slot,pl.position??0))continue;
      const dx=Math.fround(pl.x-enemy.x),dy=Math.fround(pl.y-enemy.y),dz=Math.fround(pl.z-enemy.z);
      const distSq=Math.fround(Math.fround(dx*dx+dy*dy)+dz*dz);
      const npcToPlayer=nativeFacingDirection(pl.x-enemy.x,pl.z-enemy.z,false);
      const playerDir=nativeFacingDirection(-Math.sin(pl.facing),-Math.cos(pl.facing),false);
      const status=nativeEnemyGuardThreat(pl.group,distSq,guardRange,npcToPlayer,playerDir,enemy.guardReactionMs??0,{playerAlive:true});
      if(status>=0&&distSq<bestDistSq){
        bestDistSq=distSq;bestStatus=status;bestActor=pl;
      }else if(bestStatus===-1&&status===-2){
        bestStatus=-2;
      }
    }
    if(bestStatus>=0)enemy.guardReactionMs=0;
    return {status:bestStatus,actor:bestActor};
  }
  pollEnemyGuardThreat(enemy){
    return this.findEnemyGuardThreat(enemy).status;
  }
  pollMercenaryGuard(enemy,bullet){
    const radius=Number(enemy.definition.fields[38]);
    let distance=Math.fround(radius*radius),status=-1,selected=null;
    const threats=bullet?this.enemyProjectiles:this.enemies;
    const timers=enemy.guardNpcTimes??=new Map();
    for(const threat of threats){
      if(bullet?threat.state!=='flight':!threat.active||threat.hp<=0||threat.protectionActive||
         ![7,8,9,10,11,12,13,14,31,32,33,34,35,39].includes(threat.group)||(threat.team??0)===enemy.team)continue;
      const [x,y,z]=bullet?threat.position:[threat.x,threat.y,threat.z];
      const dx=x-enemy.x,dy=y-enemy.y,dz=z-enemy.z;
      const squared=Math.fround(dx*dx+dy*dy+dz*dz);
      if(squared>=distance)continue;
      const direction=nativeFacingDirection(dx,dz);
      const incoming=bullet?nativeFacingDirection(threat.direction[0],threat.direction[2]):
        nativeFacingDirection(-Math.sin(threat.facing),-Math.cos(threat.facing));
      if(direction<0||![0,1,7].includes((direction-incoming+4)&7))continue;
      const slot=bullet?threat.shooterId:threat.id;
      if(status===-1)status=-2;
      if(Math.floor(((enemy.guardReactionMs??0)-(timers.get(slot)??0))+1e-6)<300)continue;
      distance=squared;
      status=direction;
      selected=slot;
    }
    if(status>=0)timers.set(selected,enemy.guardReactionMs??0);
    return status;
  }
  tryEnemyGuard(enemy){
    const groups=enemy.model.motion.groups;
    if(!groups[27]?.length||!groups[28]?.length||!groups[29]?.length)return false;
    const chance=enemy.definition.combat.guardChance??Number(enemy.definition.fields?.[36]??0);
    const {status,actor}=this.findEnemyGuardThreat(enemy);
    if(enemy.team===3){
      const melee=status>=0&&nativeRandMod(this.random,100)<chance;
      const projectile=melee?-1:this.pollMercenaryGuard(enemy,true);
      if(!melee&&(projectile<0||nativeRandMod(this.random,100)>=Number(enemy.definition.fields[37])))return false;
      enemy.facing=DIRECTION_ANGLES[melee?status:projectile];
      enemy.plan=0;
      this.setAction(enemy,'guard',27);
      this.record({type:'enemy-guard',id:enemy.id,group:27});
      return true;
    }
    if(!nativeEnemyGuardRoll(status,chance,this.random))return false;
    // Native5f3630 case0/case3: face target, request27, clear712ac and plan7129c
    // while retaining engaged target712a0 and targetAction ledger20.
    this.faceTarget(enemy,actor??this.player);enemy.facingAt=this.time;
    this.setAction(enemy,'guard',27);
    this.record({type:'enemy-guard',id:enemy.id,group:27,targetGroup:actor?.group??this.playerPose.group});
    return true;
  }
  baseObjectiveBodyContact(point,enemy,playerHalfRadius=26.5){
    const radius=Math.fround(playerHalfRadius+enemy.model.motion.radius*enemy.scale/2);
    if(nativePlayerBodyContact(point,enemy,radius))return true;
    const ref0=enemy.model?.motion?.references?.find(r=>r.type===0);
    if(!ref0||ref0.points.length!==8)return false;
    const box=worldReference(enemy.model,enemy,ref0);
    const margin=Math.min(20,playerHalfRadius*0.75);
    let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
    for(const [px,,pz]of box){
      if(px<minX)minX=px;if(px>maxX)maxX=px;
      if(pz<minZ)minZ=pz;if(pz>maxZ)maxZ=pz;
    }
    return point.x>=minX-margin&&point.x<=maxX+margin&&point.z>=minZ-margin&&point.z<=maxZ+margin;
  }
  playerBodyQuery(x,y,z,proposedY=y,from=null,playerModel=this.playerModel,opts=null){
    if(![y,proposedY].every(Number.isFinite))return null;
    // Base mode (0x545710): skips actions 0x3b (59) / 0x3f (63) and filters to opposing-team NPCs.
    const baseFilter=this.rule===3;
    const actionGroup=opts?.group??this.player?.group??0;
    if(baseFilter&&(actionGroup===59||actionGroup===63))return null;
    const myTeam=baseFilter?this.playerTeam(opts?.slot??this.localPlayerSlot,opts?.position??this.localPlayerPosition):0;
    const rushAction=baseFilter&&(actionGroup===61||actionGroup===62||actionGroup===64);
    // REA358: body queries use player BON radius/2 + scaled NPC BON
    // radius/2, not the player's terrain radius (which includes +5).
    // REA324 initializes NPC body height A94 to150, independently of model
    // scale;358 classifies the proposal with its half-height band and a
    // second Y+5 probe. Responses are separate from this query.
    const halfRadius=playerModel.motion.radius/2;
    for(const enemy of this.enemies??[]){
      if(enemy.id>=128||!enemy.active||enemy.state==='dead')continue;
      if(baseFilter){
        const npcTeam=this.actorBaseTeam(enemy);
        if(myTeam&&npcTeam===myTeam)continue;
        if(rushAction&&![27,28,29].includes(enemy.group)&&!enemy.stationary&&!enemy.isBaseObjective)continue;
      }
      if(enemy.isBaseObjective){
        if(enemy.hp<=0)continue;
        const type=nativePlayerBodyContactType(y,proposedY,enemy.y,300,64);
        if(type&&this.baseObjectiveBodyContact({x,z},enemy,halfRadius))return {enemy,type};
        continue;
      }
      if(!enemy.definition.combat.bodyCollision)continue;
      const type=nativePlayerBodyContactType(y,proposedY,enemy.y);
      if(!type)continue;
      const radius=Math.fround((playerModel.motion.radius+enemy.model.motion.radius*enemy.scale)/2);
      if(!nativePlayerBodyContact({x,z},enemy,radius))continue;
      if(from&&(type===3||type===4)&&nativePlayerBodyContactType(y,y,enemy.y)&&nativePlayerBodyContact(from,enemy,radius)){
        // A bounded movement step may leave an existing overlap. Checking
        // the direction at the origin also rules out crossing the center.
        const dx=x-from.x,dz=z-from.z;
        if((dx!==0||dz!==0)&&(from.x-enemy.x)*dx+(from.z-enemy.z)*dz>=0)continue;
      }
      return {enemy,type};
    }
    return null;
  }
  playerOtherPlayerQuery(x,y,z,proposedY=y,group=0,selfSlot=this.localPlayerSlot,playerModel=this.playerModel,externalControl=null,from=null){
    // 0x57f970 / 0x542800 (vtable 0x9d3134): +0x8f8 other-player classifier (0x48fcf0) is reachable
    // in Base mode (rule === 3) ONLY; Sector (rule === 2) never calls 0x48fcf0 so +0x8f8 stays 0.
    if(this.rule!==3||externalControl||![y,proposedY].every(Number.isFinite))return null;
    if([59,61,62,63,64].includes(group))return null;
    const selfRadius=playerModel?.motion?.radius??0;
    for(const other of this.allCombatPlayers()){
      if(!other||other.slot===selfSlot||other.dead||other.confirmedDown||other.hp<=0||other.group===22)continue;
      const type=nativePlayerBodyContactType(y,proposedY,other.y,75,5);
      if(!type)continue;
      const otherModel=other.model??this.remotePlayerModel(other)??playerModel;
      const otherRadius=otherModel?.motion?.radius??selfRadius;
      const radius=Math.fround((selfRadius+otherRadius)/2);
      if(!nativePlayerBodyContact({x,z},other,radius))continue;
      if(from&&(type===3||type===4)&&nativePlayerBodyContactType(y,y,other.y,75,5)&&nativePlayerBodyContact(from,other,radius)){
        const dx=x-from.x,dz=z-from.z;
        if((dx!==0||dz!==0)&&(from.x-other.x)*dx+(from.z-other.z)*dz>=0)continue;
      }
      return {player:other,type};
    }
    return null;
  }
  resolveOtherPlayerEscape(p,other,previousY,proposedY,group,motionOrigin,playerModel,slot,position){
    // 0x482fc0: 8-direction body escape away from other player.
    const origin={x:motionOrigin?.x??p.x,y:previousY,z:motionOrigin?.z??p.z};
    let queryY=0;
    const otherModel=other.model??this.remotePlayerModel(other)??playerModel;
    const probeRadius=Math.fround(otherModel?.motion?.radius??playerModel?.motion?.radius??53);
    const facing=nativeFacingDirection(-Math.sin(other.facing??0),-Math.cos(other.facing??0));
    const volumes=this.world?.volumes??null;
    const choice=nativeBodyEscapeDirection(origin,other,probeRadius,facing,point=>{
      if(this.playerOtherPlayerQuery(point.x,queryY,point.z,queryY,group,slot,playerModel,p.externalControl))return false;
      if(this.playerBodyQuery(point.x,queryY,point.z,queryY,null,playerModel,{slot,position,group}))return false;
      queryY=proposedY;
      if(!volumes)return !this.world?.blocked?.(point.x,point.z,previousY,p.radius);
      return nativeObjQuery(volumes,point.x,point.z,previousY,queryY,p.radius)===0
        &&nativeFluQuery(volumes,point.x,point.z,previousY,queryY,p.radius)===0;
    });
    const reaction=PLAYER_RECOIL.includes(group);
    if(choice){
      const [dx,dz]=DIRECTIONS[choice.direction];
      const nx=Math.fround(origin.x+Math.fround(dx*20));
      const nz=Math.fround(origin.z+Math.fround(dz*20));
      if(!ACTIVE_SKILL_GROUPS.includes(group))p.facing=DIRECTION_ANGLES[choice.direction];
      this.record({type:'player-other-body-escape',slot,otherSlot:other.slot,direction:choice.direction,from:[origin.x,previousY,origin.z],to:[nx,previousY,nz]});
      return {x:nx,y:previousY,z:nz,cancelFlight:false,recoilBodyEscapeBlocked:reaction,escaped:true};
    }
    const y=reaction?Math.fround(other.y+150):previousY;
    this.record({type:'player-other-body-escape-blocked',slot,otherSlot:other.slot,group,y});
    return {x:origin.x,y,z:origin.z,cancelFlight:!reaction,recoilBodyEscapeBlocked:reaction,escaped:false};
  }
  resolveOtherPlayerSlide(p,other,previousY,proposedY,group,motionOrigin,dt,playerModel,slot){
    // 0x482ab0: lateral side-step around other player (scaled by 60 Hz authoredStepScale).
    const origin={x:motionOrigin?.x??p.x,z:motionOrigin?.z??p.z};
    const heading=nativeFacingOctant(p.facing)??0;
    const step=nativeScaledPlayerTravel(p.walkPerTick??10.4,p.speed??1000)*authoredStepScale(dt);
    for(const delta of [1,-1]){
      const octant=(heading+delta+8)%8;
      const offset=nativeYawOffset(octant,step);
      if(!offset)continue;
      const cx=Math.fround(origin.x+offset.x),cz=Math.fround(origin.z+offset.z);
      if(this.playerOtherPlayerQuery(cx,previousY,cz,proposedY,group,slot,playerModel,p.externalControl))continue;
      if(this.world?.blocked?.(cx,cz,previousY,p.radius,false))continue;
      return {x:cx,z:cz,octant,slid:true};
    }
    return {x:origin.x,z:origin.z,octant:null,slid:false};
  }
  resolveBaseModeMotion(p,getModel,slot,position,ctx){
    if(this.rule!==3)return null;
    const playerModel=getModel();
    const qx=ctx.stationary?ctx.originX:ctx.proposalX;
    const qz=ctx.stationary?ctx.originZ:ctx.proposalZ;
    const origin={x:ctx.originX,z:ctx.originZ};
    const P=this.playerOtherPlayerQuery(qx,ctx.previousY,qz,ctx.proposedY,ctx.group,slot,playerModel,p.externalControl,ctx.stationary?null:origin);
    const N=this.playerBodyQuery(qx,ctx.previousY,qz,ctx.proposedY,null,playerModel,{slot,position,group:ctx.group});
    const O=ctx.objAt(qx,qz);
    const F=ctx.fluAt(qx,qz);
    const externalPlace=()=>{
      const placed=nativeExternalControlPosition(p.externalControl.anchor,nativeExternalControlTranslation(p.externalControl));
      if(!placed)throw Error('Missing original external-control position');
      return placed;
    };
    // 0x5da1f0 stationary path (w1-c27 L713-755): Player (+0x8f8) strictly outranks NPC (+0x8fc).
    if(ctx.stationary&&(ctx.proposedY===ctx.previousY||ctx.group===0)){
      if(P){
        const esc=this.resolveOtherPlayerEscape(p,P.player,ctx.previousY,ctx.proposedY,ctx.group,origin,playerModel,slot,position);
        return {handled:true,mode:'stationary-player',x:esc.x,y:esc.y,z:esc.z,vy:0,cancelFlight:esc.cancelFlight,recoilBodyEscapeBlocked:esc.recoilBodyEscapeBlocked,blockAscent:false};
      }
      if(N)return {handled:false,stationaryNpc:true};
      return null;
    }
    const resolvePlayerWithObj=(modePrefix)=>{
      if(O.type===1||O.type===2){
        let nx=ctx.originX,nz=ctx.originZ,cancelFlight=false,recoilBodyEscapeBlocked=false;
        if(P.type===1){
          const esc=this.resolveOtherPlayerEscape(p,P.player,ctx.previousY,ctx.proposedY,ctx.group,origin,playerModel,slot,position);
          nx=esc.x;nz=esc.z;cancelFlight=esc.cancelFlight;recoilBodyEscapeBlocked=esc.recoilBodyEscapeBlocked;
        }else if(P.type===3&&p.externalControl){
          const placed=externalPlace();nx=placed.x;nz=placed.z;
        }
        return {handled:true,mode:modePrefix,x:nx,y:O.y,z:nz,land:ctx.clipCompleting,cancelFlight,recoilBodyEscapeBlocked,blockAscent:false};
      }
      return {handled:true,mode:`${modePrefix}-hold`,x:ctx.originX,y:ctx.previousY,z:ctx.originZ,vy:0,land:ctx.clipCompleting,blockAscent:false};
    };
    const resolvePlayerWithFlu=(modePrefix)=>{
      if(F.type===1||F.type===2){
        let nx=ctx.originX,nz=ctx.originZ,cancelFlight=false,recoilBodyEscapeBlocked=false;
        if(P.type===1){
          const esc=this.resolveOtherPlayerEscape(p,P.player,ctx.previousY,ctx.proposedY,ctx.group,origin,playerModel,slot,position);
          nx=esc.x;nz=esc.z;cancelFlight=esc.cancelFlight;recoilBodyEscapeBlocked=esc.recoilBodyEscapeBlocked;
        }else if(P.type===4){
          const slide=this.resolveOtherPlayerSlide(p,P.player,ctx.previousY,ctx.proposedY,ctx.group,origin,ctx.dt,playerModel,slot);
          nx=slide.x;nz=slide.z;
        }else if(P.type===3&&p.externalControl){
          const placed=externalPlace();nx=placed.x;nz=placed.z;
        }
        return {handled:true,mode:modePrefix,x:nx,y:F.y,z:nz,land:ctx.clipCompleting,cancelFlight,recoilBodyEscapeBlocked,blockAscent:false};
      }
      return {handled:true,mode:`${modePrefix}-hold`,x:ctx.originX,y:ctx.previousY,z:ctx.originZ,vy:0,land:ctx.clipCompleting,blockAscent:false};
    };
    // 0x5da1f0 moving 3-contact precedence (w1-c27 L73-87, L542-711):
    // 1. Player + NPC + OBJ (L664-711, highest priority)
    if(P&&N&&O)return resolvePlayerWithObj('player-npc-obj');
    // 2. Player + NPC + FLU (L615-661, second priority)
    if(P&&N&&F)return resolvePlayerWithFlu('player-npc-flu');
    // 3. NPC + FLU + OBJ (L542-612, third priority) -> fall through to existing Sector three-way OBJ dispatch.
    if(N&&F&&O)return null;
    // 3b. Player + OBJ (no NPC) and Player + FLU (no NPC/OBJ): preserve other-player body blocking on OBJ/FLU surfaces.
    if(P&&O&&!N)return resolvePlayerWithObj('player-obj');
    if(P&&F&&!N)return resolvePlayerWithFlu('player-flu');
    // 4 & 5. Player + NPC (no OBJ/FLU, L290-332) or Player-only (no N/O/F, L139-177):
    if(P&&!O&&!F){
      if(P.type===1){
        const esc=this.resolveOtherPlayerEscape(p,P.player,ctx.previousY,ctx.proposedY,ctx.group,origin,playerModel,slot,position);
        return {handled:true,mode:'player-escape',x:esc.x,y:esc.y,z:esc.z,vy:0,cancelFlight:esc.cancelFlight,recoilBodyEscapeBlocked:esc.recoilBodyEscapeBlocked,blockAscent:false};
      }
      if(P.type===2||P.type===4){
        return {handled:true,mode:'player-hold',x:ctx.originX,y:ctx.previousY,z:ctx.originZ,vy:0,land:ctx.clipCompleting,blockAscent:false};
      }
      if(P.type===3){
        let nx=ctx.originX,nz=ctx.originZ,ny=ctx.proposedY;
        if(p.externalControl){const placed=externalPlace();nx=placed.x;nz=placed.z;ny=placed.y;}
        ny=ny<=5?0:ny;
        return {handled:true,mode:'player-vertical',x:nx,y:ny,z:nz,land:ctx.clipCompleting&&(Boolean(p.externalControl)||ny===0),blockAscent:false};
      }
      if(P.type===5){
        return {handled:true,mode:'player-underside',allowHorizontal:true,x:ctx.proposalX,y:ctx.previousY,z:ctx.proposalZ,vy:0,blockAscent:true};
      }
    }
    return null;
  }
  playerBodyContact(x,y,z){return this.playerBodyQuery(x,y,z)?.enemy??null;}
  playerBodyHeightContact(previousY,proposedY,group,floor,motionOrigin=null,stationary=false,p=this.player,playerModel=this.playerModel,opts=null){
    const baseFilter=this.rule===3;
    if(baseFilter&&(group===59||group===63))return null;
    const myTeam=baseFilter?this.playerTeam(opts?.slot??this.localPlayerSlot,opts?.position??this.localPlayerPosition):0;
    const rushAction=baseFilter&&(group===61||group===62||group===64);
    const halfRadius=playerModel.motion.radius/2;
    for(const enemy of this.enemies??[]){
      if(enemy.id>=128||!enemy.active||enemy.state==='dead')continue;
      if(baseFilter){
        const npcTeam=this.actorBaseTeam(enemy);
        if(myTeam&&npcTeam===myTeam)continue;
        if(rushAction&&![27,28,29].includes(enemy.group)&&!enemy.stationary&&!enemy.isBaseObjective)continue;
      }
      const baseObj=Boolean(enemy.isBaseObjective);
      if(baseObj?enemy.hp<=0:!enemy.definition.combat.bodyCollision)continue;
      const type=nativePlayerBodyContactType(previousY,proposedY,enemy.y,baseObj?300:75,baseObj?64:5);
      if(!type)continue;
      const hit=baseObj?this.baseObjectiveBodyContact(p,enemy,halfRadius):nativePlayerBodyContact(p,enemy,Math.fround((playerModel.motion.radius+enemy.model.motion.radius*enemy.scale)/2));
      if(!hit)continue;
      if(!stationary&&type===5){
        // REA669 body-only case5 ->482550(player,1,0,0): retain the
        // horizontal proposal, reject height, without resetting the action.
        this.record({type:'player-body-underside',id:enemy.id,group,fromY:previousY,proposedY});
        return {y:previousY,blockAscent:true};
      }
      // Native358 stops at the first classified NPC, including side contacts.
      // Authored OBJ landings resolve before this body-only response.
      if(!stationary&&(type!==1||floor>=enemy.y+(baseObj?300:75)))return null;
      // Native691 queries current position + motion, but671's escape starts
      // from the uncommitted current position rather than that query point.
      const origin={x:motionOrigin?.x??p.x,y:previousY,z:motionOrigin?.z??p.z};let queryY=0;
      const facing=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
      const volumes=(this.rule===2||this.rule===3)?this.world.volumes:null;
      const choice=nativeBodyEscapeDirection(origin,enemy,Math.fround(enemy.model.motion.radius*enemy.scale),facing,point=>{
        // Native671 starts this local at0, and assigns the vertical proposal
        // only after an actor-free candidate reaches the map queries.
        if(this.playerBodyQuery(point.x,queryY,point.z,queryY,null,playerModel,opts))return false;
        queryY=proposedY;
        if(!volumes)return !this.world.blocked(point.x,point.z,previousY,p.radius);
        return nativeObjQuery(volumes,point.x,point.z,previousY,queryY,p.radius)===0
          &&nativeFluQuery(volumes,point.x,point.z,previousY,queryY,p.radius)===0;
      });
      const reaction=PLAYER_RECOIL.includes(group);
      if(choice){
        const [dx,dz]=DIRECTIONS[choice.direction];
        p.x=Math.fround(origin.x+Math.fround(dx*20));p.z=Math.fround(origin.z+Math.fround(dz*20));
        if(!ACTIVE_SKILL_GROUPS.includes(group))p.facing=DIRECTION_ANGLES[choice.direction];
        this.record({type:'player-body-escape',id:enemy.id,direction:choice.direction,from:[origin.x,previousY,origin.z],to:[p.x,previousY,p.z]});
        // Native 0x5dcbe0 0x5dd0b7 runs the 0x4994b0 clip-completion check for
        // both succeeded and blocked actor-top escapes during recoil.
        return {y:previousY,recoilBodyEscapeBlocked:reaction};
      }
      const y=reaction?Math.fround(enemy.y+150):previousY;
      if(reaction){p.x=origin.x;p.z=origin.z;}
      this.record({type:'player-body-escape-blocked',id:enemy.id,group,y});
      // Native671/679: ordinary jump -> idle; special recoil keeps its group
      // and uses NPC Y+150. No arbitrary radial teleport is substituted.
      return {y,cancelFlight:!reaction,recoilBodyEscapeBlocked:reaction};
    }
    return null;
  }
  enemyGround(enemy,x,z,previousY){
    const mesh=this.world.ground(x,z,previousY+SETTINGS.stepHeight);
    // Keep the bounded browser traversal probe/mesh fallback, but retain an
    // authored top after landing instead of snapping back to its render mesh.
    return this.world.monsterLanding?.(x,z,previousY,mesh,enemy.model.motion.radius*enemy.scale/2+5)??mesh;
  }
  probeEnemyStep(enemy,direction,distance,playerProbeGroup=enemy.group,escapeBodies){
    const [dx,dz]=DIRECTIONS[direction],radius=enemy.model.motion.radius*enemy.scale/2;
    const result={x:enemy.x+dx*distance,z:enemy.z+dz*distance};
    if(distance&&Number(enemy.definition.fields?.[67]))return {blocked:'terrain'};
    const playerDistance=nativeEnemyPlayerProbeDistance(playerProbeGroup,distance);
    const playerProposal={x:enemy.x+dx*playerDistance,z:enemy.z+dz*playerDistance};
    if(this.world.monsterInitialFloor){
      const blocked=this.probeEnemyBodies(enemy,result,playerProposal,escapeBodies);
      if(blocked)return {blocked};
      const bounds=this.world.getSectorBounds();
      if((bounds&&!nativeEnemyInsideBounds(result,radius,bounds))||
        this.world.monsterMapContact(result.x,result.z,enemy.y,radius)||
        (!enemy.supported&&this.world.monsterValPreflight(enemy.x,enemy.y,enemy.z,result.x,result.z)))return {blocked:'terrain'};
      if(this.finalEnemyLosesFloor(enemy,result))return {blocked:'floor'};
      return {...result,ground:enemy.flight?.groundY??enemy.y};
    }
    if(!enemy.supported&&this.world.monsterValPreflight?.(enemy.x,enemy.y,enemy.z,result.x,result.z))return {blocked:'terrain'};
    if(this.world.monsterMapContact?.(result.x,result.z,enemy.y,radius))return {blocked:'terrain'};
    const startGround=enemy.flight?.groundY??enemy.y,count=Math.max(1,Math.ceil(Math.abs(distance)/10));
    let ground=startGround;
    for(let i=1;i<=count;i++){
      const x=enemy.x+dx*distance*i/count,z=enemy.z+dz*distance*i/count;
      const floor=this.enemyGround(enemy,x,z,ground);
      if(!Number.isFinite(floor)||Math.abs(floor-ground)>SETTINGS.stepHeight)return {blocked:'floor'};
      if(this.world.blocked(x,z,enemy.y,radius))return {blocked:'terrain'};
      ground=floor;
    }
    result.ground=ground;
    const blocked=this.probeEnemyBodies(enemy,result,playerProposal,escapeBodies);
    return blocked?{blocked}:result;
  }
  finalEnemyLosesFloor(enemy,point){
    if(this.blockIndex!==this.sector.dungeon.blocks.length-1||!this.block.trigger.includes(enemy.id))return false;
    const y=enemy.flight?.groundY??enemy.recoil?.groundY??enemy.y;
    const floor=this.world.ground(enemy.x,enemy.z,y+SETTINGS.stepHeight);
    if(!Number.isFinite(floor))return false;
    // Keep the solo clear target reachable on the existing player floor.
    return this.world.monsterValSupport?.(point.x,y,point.z)||
      this.world.ground(point.x,point.z,y+SETTINGS.stepHeight)<floor-SETTINGS.stepHeight;
  }
  probeEnemyBodies(enemy,proposal,playerProposal=proposal,escapeBodies){
    const radius=enemy.model.motion.radius*enemy.scale/2;
    //5fd5f0: field58 gates NPC neighbors only, on both participants.
    if(enemy.definition.combat.bodyCollision)for(const other of this.enemies){
      if(other===enemy||!other.active||other.state==='dead'||!other.definition.combat.bodyCollision)continue;
      if(!nativeBodyContact(proposal,other,radius+other.model.motion.radius*other.scale/2))continue;
      if(escapeBodies?.has(other)&&
          Math.hypot(proposal.x-other.x,proposal.z-other.z)>Math.hypot(enemy.x-other.x,enemy.z-other.z))continue;
      return 'actor';
    }
    //5fe100 is independent of field58.48c200 tests completed removal5b8,
    // not HP; its switch uses zero displacement for moving air attacks12/13.
    if(enemy.id<128){
      if(this.authorityMode==='server'){
        for(const pl of this.allCombatPlayers()){
          if(pl.dead||pl.hp<=0)continue;
          const r=pl.model?.motion?.radius??this.playerModel.motion.radius;
          if(nativeBodyContact(playerProposal,pl,radius+r/2))return 'player';
        }
        return null;
      }
      if(!this.defeatReady&&nativeBodyContact(playerProposal,this.player,radius+this.playerModel.motion.radius/2))return 'player';
      if(this.multiplayerEnabled){
        for(const remote of this.remotePlayers.values()){
          if(remote.dead||remote.confirmedDown||remote.hp<=0)continue;
          const remoteRadius=this.remotePlayerModel(remote)?.motion?.radius??this.playerModel.motion.radius;
          if(nativeBodyContact(playerProposal,remote,radius+remoteRadius/2))return 'player';
        }
      }
    }
    return null;
  }
  applyEnemyStep(enemy,step){
    if(step.blocked)return false;
    enemy.x=step.x;enemy.z=step.z;
    if(enemy.flight)enemy.flight.groundY=step.ground;else enemy.y=enemy.baseY=step.ground;
    return true;
  }
  navigateEnemy(enemy,distance,target=this.player){
    // Native505/506: refresh every>=200ms, except the moving air-attack groups.
    if(target&&![12,13].includes(enemy.group)&&(enemy.facingAt==null||this.time-enemy.facingAt+1e-9>=.2)){
      if(enemy.group===47)enemy.facing=DIRECTION_ANGLES[nativeEnemyRangedSteer(target.x-enemy.x,target.z-enemy.z)];
      else this.faceTarget(enemy,target);
      enemy.facingAt=this.time;
    }
    if(this.queueEnemyObstacleJump(enemy))return false;
    let direction=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
    let step=this.probeEnemyStep(enemy,direction,distance);
    if(step.blocked){
      if(!target){
        if(!enemy.navigationBlocked)this.record({type:'enemy-blocked',id:enemy.id,reason:step.blocked});
        enemy.navigationBlocked=true;return false;
      }
      const from=direction,reason=step.blocked;
      //60c4f0 receives base travel action1/2 for candidate probes, even when
      //the direct5fae20/5fb3b0 player query received moving-air action12/13.
      const walking=[1,5,12,47].includes(enemy.group),candidateGroup=walking?1:2;
      const dx=target.x-enemy.x,dz=target.z-enemy.z;
      let escapeBodies;
      const canStep=i=>!this.probeEnemyStep(enemy,i,distance,candidateGroup,escapeBodies).blocked;
      direction=enemy.fleeing&&reason==='player'?-1:nativeDetourDirection(dx,dz,canStep,enemy.fleeing);
      if(direction===-1&&reason==='actor'&&[1,2,47].includes(enemy.group)){
        // Authored spawns can overlap barrels or other NPCs. Allow outward
        // steps only after the ordinary detour search is exhausted.
        const radius=enemy.model.motion.radius*enemy.scale/2;
        escapeBodies=new Set(this.enemies.filter(other=>other!==enemy&&
          other.active&&other.state!=='dead'&&other.definition.combat.bodyCollision&&
          nativeBodyContact(enemy,other,radius+other.model.motion.radius*other.scale/2)));
        if(escapeBodies.size){
          direction=nativeDetourDirection(dx,dz,canStep,enemy.fleeing);
          if(direction===-1)direction=nativeDetourDirection(dx,dz,canStep,!enemy.fleeing);
        }
      }
      if(direction===-1){
        if(!enemy.navigationBlocked)this.record({type:'enemy-blocked',id:enemy.id,reason});
        enemy.navigationBlocked=true;return false;
      }
      enemy.facing=DIRECTION_ANGLES[direction];
      // Walking detours reset the native timer; the run helper leaves it alone.
      if(walking)enemy.facingAt=this.time;
      this.record({type:'enemy-detour',id:enemy.id,from,to:direction,reason});
      step=this.probeEnemyStep(enemy,direction,distance,candidateGroup,escapeBodies);
    }
    enemy.navigationBlocked=false;return this.applyEnemyStep(enemy,step);
  }
  tryEnemyRangedPlan(enemy,distance,target=this.player){
    if(!this.ownsNpc(enemy)||!enemy.model.motion.groups[45]?.length||
       !nativeEnemyRangedPlanReady(enemy.definition.fields,distance,enemy.y-target.y,this.random))return false;
    this.record({type:'enemy-ranged-plan',id:enemy.id});
    if(enemy.group===2)this.setAction(enemy,'ranged-brake',3);
    else this.resolveEnemyRangedAim(enemy,target);
    return true;
  }
  resolveEnemyRangedAim(enemy,target=this.player){
    const fields=enemy.definition.fields,tolerance=Number(fields[68]);
    const dx=target.x-enemy.x,dy=target.y-enemy.y,dz=target.z-enemy.z;
    const direction=nativeFacingDirection(dx,dz);
    if(tolerance===0||enemy.isBaseObjective||nativeEnemyRangedAligned(dx,dy,dz,DIRECTIONS[direction],tolerance)){
      if(tolerance!==0||enemy.isBaseObjective)enemy.facing=DIRECTION_ANGLES[direction];
      this.setAction(enemy,'ranged-shot',45);
      this.record({type:'enemy-ranged-shot',id:enemy.id,group:45});
    }else if(Number(fields[67])===0&&enemy.model.motion.groups[47]?.length){
      const [,sourceOffsetY]=npcDisplayOffset(enemy);
      const targetOffsetY=target.model?npcDisplayOffset(target)[1]:0;
      const relativeY=Math.fround(dy+targetOffsetY-sourceOffsetY);
      const upper=Number(fields[26]),lower=Number(fields[27]);
      if(enemy.team===3&&((upper&&relativeY>upper)||(lower&&relativeY< -lower))){
        enemy.plan=0;enemy.planTarget=-1;
        this.setAction(enemy,'idle',0);
        this.record({type:'mercenary-target',id:enemy.id,slot:-1,plan:0,opcode:0xc36});
        return;
      }
      if(enemy.group!==47){
        this.setAction(enemy,'ranged-align',47);
        this.record({type:'enemy-ranged-align',id:enemy.id,group:47});
      }
    }else enemy.state='ranged-hold';
  }
  emitEnemyProjectileRequests(enemy){
    const frame=clipFrame(enemy.model,enemy),motion=enemy.model.motion;
    if(frame===enemy.rangedEmissionFrame||!motion.frameMetadata[frame][0])return;
    enemy.rangedEmissionFrame=frame;
    const point=boneName=>worldReference(enemy.model,enemy,{boneName,points:[[0,0,0]]})[0].map(Math.fround);
    //5fec40 scans consecutive muzzle/direction bone pairs starting at01.
    for(let gun=1;;gun++){
      const muzzle='bone_shoot'+String(gun).padStart(2,'0'),direction=muzzle+'_dir';
      if(!motion.decoded.has(muzzle)||!motion.decoded.has(direction))break;
      const origin=point(muzzle),headingDegrees=nativeEnemyProjectileAzimuth(sub(point(direction),origin).map(Math.fround));
      const request={type:'enemy-projectile-request',id:enemy.id,gun,origin,headingDegrees,pitchDegrees:0,
        bulletType:Number(enemy.definition.fields[22]),damage:(enemy.team===3||enemy.isBaseMercenary||enemy.isBaseObjective)?enemy.rangedDamage:Number(enemy.definition.fields[6])};
      this.record(request);
      const projectile=this.spawnEnemyProjectile(enemy,request);
      if(projectile&&this.multiplayerEnabled&&this.ownsNpc(enemy)){
        this.queueMatchPacket(encodeNpcRangedShotPacket({
          slot:this.localPlayerSlot,npcId:enemy.id,bulletType:request.bulletType,angleDeg:headingDegrees,
          position:origin,velocity:[0,0,0],actionSerial:enemy.actionSerial??0,bulletId:projectile.bulletId,
          launchDamage:projectile.damage,
        }));
      }
    }
  }
  recoverTeam(position){
    if(this.timedOut||this.terminalConfirmed&&!this.completed)return;
    const revivedLocal=this.dead;
    if(revivedLocal){
      this.player.reset();
      if(position)Object.assign(this.player,{x:position.x,y:position.y,z:position.z,grounded:false});
      this.playerReaction=null;
      this.deathWindowOpen=this.voidDefeat=false;
      this.playerHitCounts.clear();this.playerRecentNpcHits.clear();this.pvpLightHitCounts.clear();
      this.deferredRecoveryAction=null;this.recoveryAction30Completions=0;
    }
    this.hp=this.maxHp;
    if(revivedLocal&&this.multiplayerEnabled)this.queuePlayerPose();
    for(const mercenary of this.enemies)if(mercenary.team===3&&mercenary.active&&mercenary.hp>0)mercenary.hp=mercenary.maxHp;
    for(const remote of this.remotePlayers.values()){
      if(remote.dead||remote.hp<=0){
        const start=matchPlayerStart(this.sector,{slot:remote.slot,world:this.world,seed:this.matchSeed});
        const [x,y,z]=position?[position.x,position.y,position.z]:start.position;
        Object.assign(remote,{confirmedDown:false,dead:false,deathClipComplete:false,defeatReady:false,
          transformPending:false,transformTarget:null,recoil:null,push:null,
          x,y,z,vx:0,vy:0,vz:0,facing:start.facing,group:0,frameTime:0,protectionUntil:0});
      }
      remote.hp=remote.maxHp;
    }
  }
  applyBattleDropPickup(type,position,pickerSlot){
    // 590c80 (Battle 0/1), distinct from 573420 (Base) / 5e77b0 (Sector).
    const picker=pickerSlot===this.localPlayerSlot?this.player:this.remotePlayers.get(pickerSlot);
    if(!picker)return false;
    if(type===5){
      if(pickerSlot===this.localPlayerSlot){
        if(!this.dead)this.hp=Math.min(this.maxHp,this.hp+Math.trunc(this.maxHp/10));
        this.record({type:'hp-pickup',dropType:type,hp:this.hp});
      }else{
        picker.hp=Math.min(picker.maxHp,picker.hp+Math.trunc(picker.maxHp/10));
        this.record({type:'remote-label',slot:pickerSlot,labelCode:4});
      }
    }else if(type===6){
      // Native Battle only displays label 7; it does not run team recovery.
      this.record({type:'remote-label',slot:pickerSlot,labelCode:7});
    }else if(type===9){
      if(pickerSlot===this.localPlayerSlot&&this.maxTransformGauge)
        this.transformGauge=Math.fround(this.transformGauge+Math.trunc(this.maxTransformGauge/5));
      this.record({type:'remote-label',slot:pickerSlot,labelCode:0});
    }else{
      if(!position||![position.x,position.y,position.z].every(Number.isFinite))return false;
      // Each client evaluates only its local victim, then sends the native hit.
      // Individual excludes the picker; Team excludes the entire picker's side.
      if(this.dead||this.rule===0&&pickerSlot===this.localPlayerSlot)return true;
      const pickerPosition=pickerSlot===this.localPlayerSlot?this.localPlayerPosition:picker.position??0;
      if(this.rule===1&&this.playerTeam(pickerSlot,pickerPosition)===this.playerTeam(this.localPlayerSlot,this.localPlayerPosition))return true;
      const dx=Math.fround(this.player.x-position.x),dy=Math.fround(this.player.y-position.y),dz=Math.fround(this.player.z-position.z);
      if(Math.fround(Math.hypot(dx,dy,dz))>=500)return true;
      const direction=nativeFacingDirection(this.player.x-picker.x,this.player.z-picker.z,false);
      const heading=direction<0?0:direction;
      const damage=this.debugCheats.infiniteHp?0:type===8?Math.trunc(this.maxHp/3):0;
      if(type===7){
        // 590c80 sends 0x0bd7 (action 30 -> deferredRecoveryAction +0x920 = 1)
        // followed by zero-damage heavy hit 17 so the victim plays 17->20->21->30.
        if(this.playerPose.group!==30)this.deferredRecoveryAction=30;
        this.queueMatchPacket(encodePlayerActionPacket({slot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,
          group:30,direction:heading,position:[this.player.x,this.player.y,this.player.z],velocity:[0,0,0],actionSerial:this.player.actionSerial??0}));
      }
      this.hp=Math.max(0,this.hp-damage);this.damageTaken+=damage;
      this.setPlayerReactionHeading(17,heading);
      // 4b0a70's local-victim sender writes its own slot in both source/target.
      this.queueMatchPacket(encodePlayerHitPacket({slot:this.localPlayerSlot,sourceSlot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,
        heading,position:[this.player.x,this.player.y,this.player.z],velocity:[0,0,0],impactClass:1,damage,targetHp:this.hp,
        sourceFrame:0,actionSerial:this.player.actionSerial??0}));
      this.record({type:'player-hit',dropType:type,damage,hp:this.hp});
    }
    return true;
  }
  applyDropPickup(type,position,pickerSlot=this.localPlayerSlot){
    if(this.authorityMode==='client'&&(type===7||type===8))return true;
    if((this.rule===0||this.rule===1)&&type>=5&&type<=9)return this.applyBattleDropPickup(type,position,pickerSlot);
    // 5e77b0 dispatches after the server acknowledges the pickup.
    if(type===6){
      this.recoverTeam(position);
      this.record({type:'rebirth-pickup',dropType:type,hp:this.hp,slot:pickerSlot});
    }else if(type===5&&pickerSlot!==this.localPlayerSlot){
      const remote=this.remotePlayers.get(pickerSlot);
      if(remote&&!remote.dead&&remote.hp>0){
        remote.hp=remote.maxHp;
        this.record({type:'remote-label',slot:pickerSlot,labelCode:4});
      }
      const mercenary=this.enemies.find(enemy=>enemy.id===128+pickerSlot);
      if(mercenary?.active&&mercenary.hp>0)mercenary.hp=mercenary.maxHp;
    }else if(type===5){
      if(this.dead)return false;
      this.hp=this.maxHp;
      if(this.mercenary?.active&&this.mercenary.hp>0)this.mercenary.hp=this.mercenary.maxHp;
      this.record({type:'hp-pickup',dropType:type,hp:this.hp});
    }else if((type===7||type===8)&&position){
      // 5e7db1 / 5e806c compare the full 3D distance strictly below 500.
      for(const enemy of this.enemies){
        if(enemy.id>=128||!enemy.active||enemy.hp<=0||enemy.ownerSlot!==this.localPlayerSlot)continue;
        const dx=Math.fround(enemy.x-position.x),dy=Math.fround(enemy.y-position.y),dz=Math.fround(enemy.z-position.z);
        if(Math.fround(Math.hypot(dx,dy,dz))>=500)continue;
        if(type===7){
          this.requestEnemyRecovery(enemy);
          this.queueMatchPacket(encodeNpcActionPacket({slot:this.localPlayerSlot,opcode:0x0c3a,npcId:enemy.id,
            position:[enemy.x,enemy.y,enemy.z],velocity:this.npcRecoilBase(enemy),actionSerial:enemy.actionSerial??0}),enemy);
        }
        const fraction=Math.trunc(enemy.maxHp/(enemy.vip?4:2));
        // 573420 Base sends current HP (type 7), or current HP minus the
        // half/quarter maximum (type 8). Sector sends zero / that fraction.
        const damage=this.rule===3?(type===7?enemy.hp:enemy.hp-fraction):(type===7?0:fraction);
        const direction=nativeFacingDirection(this.player.x-enemy.x,this.player.z-enemy.z,false);
        const heading=direction<0?0:direction;
        const pose=this.playerPose;
        const playerFrame=clipFrame(this.playerModel,pose)-this.playerModel.motion.groups[pose.group].first;
        const packet=nativeMonsterBulletRecoilPacket({slot:this.localPlayerSlot,targetId:enemy.id,heading,damage,
          position:[enemy.x,enemy.y,enemy.z],auxiliary:this.npcRecoilBase(enemy),reaction:17,
          parameter:enemy.recoilParameter??0,playerFrame});
        this.queueMatchPacket(packet,enemy);
        this.receiveMonsterBulletRecoil(packet,'pack-npc-hit');
      }
    }else if(pickerSlot!==this.localPlayerSlot){
      const labelCode=type===9?0:type===FIELD_GUN_AMMO_DROP?8:(type>=1&&type<=4||type>=0x33&&type<=0x39)?1:null;
      if(labelCode!==null)this.record({type:'remote-label',slot:pickerSlot,labelCode});
      return false;
    }
    else if(type===9){
      if(this.maxTransformGauge)this.transformGauge=Math.fround(this.transformGauge+this.maxTransformGauge);
      this.record({type:'battery-pickup',dropType:type});
    }else if(type===FIELD_GUN_AMMO_DROP){
      this.fieldGun?.applyPickup(type);
      this.record({type:'ammo-pickup',dropType:type,ammo:this.fieldGun?.ammo??null});
    }else if(type>=1&&type<=4||type>=0x33&&type<=0x39){
      this.record({type:'col-pickup',dropType:type});
    }else{
      const notice=nativeDropPickupNotice(type);
      if(!notice)return false;
      this.record({type:'drop-pickup-notice',dropType:type,text:notice});
      return true;
    }
    const notice=nativeDropPickupNotice(type);
    if(notice&&pickerSlot===this.localPlayerSlot)this.record({type:'drop-pickup-notice',dropType:type,text:notice});
    return true;
  }
  bulletModelMetadata(model){
    const row=String(model??'').replace(/^fgun_bullet_/,'');
    return this.bulletEffects?.bullets?.[row]??null;
  }
  enterProjectileImpact(projectile,nativeState){
    projectile.state='impact';
    projectile.nativeState=nativeState;
    projectile.impactAge=0;
    projectile.impactFrames=projectile.nativeGroups[nativeState];
  }
  applyMonsterProjectileImpact(projectile,target,impact){
    if(projectile.endFrame!==undefined||impact.endFrame<0||impact.endFrame>=projectile.maxFrames)return false;
    projectile.endFrame=impact.endFrame;
    projectile.position=nativeEnemyBulletPosition(projectile.origin,projectile.direction,projectile.speed,impact.endFrame);
    this.enterProjectileImpact(projectile,impact.nativeState);
    if(target?.active&&(impact.targetGeneration??0)===(target.reborn??0))target.flinchSlide=true;
    return true;
  }
  receiveMonsterProjectileImpact(shooterId,impact,target){
    const shot=this.enemyProjectiles.find(shot=>shot.shooterId===shooterId&&shot.bulletId===impact.bulletId);
    const shooter=shot??this.enemies.find(enemy=>enemy.id===shooterId);
    if(impact.kind==='field-gun-impact'){
      if(!shooter||!target||(shooter.team===3?shooter.ownerSlot!==impact.slot:
        target.ownerSlot!==impact.slot&&!this.departedNpcOwners.get(target.id)?.has(impact.slot)))return;
    }
    if(shot){
      this.applyMonsterProjectileImpact(shot,target,impact);
      return;
    }
    if(!shooter||impact.endFrame<0)return;
    const key=shooterId+':'+impact.bulletId;
    if(this.pendingEnemyBulletImpacts.has(key))return;
    if(this.pendingEnemyBulletImpacts.size>=100)this.pendingEnemyBulletImpacts.delete(this.pendingEnemyBulletImpacts.keys().next().value);
    this.pendingEnemyBulletImpacts.set(key,{impact,target,expiresAt:this.time+2});
  }
  spawnEnemyProjectile(enemy,request,ownerSlot=enemy.ownerSlot??this.localPlayerSlot){
    const definition=nativeEnemyBulletDefinition(request.bulletType);
    const meta=definition&&this.bulletModelMetadata(definition.model);
    const frame=request.frame??0;
    if(!meta||(frame>0&&frame>=meta.groups[0]))return null;
    const tracked=request.bulletId!==undefined||!request.remote&&(this.multiplayerEnabled||ownerSlot!==0);
    const ownerPrefix=ownerSlot*ENEMY_PROJECTILE_IDS_PER_OWNER;
    const key=enemy.id+':'+ownerSlot;
    let bulletId=request.bulletId;
    if(bulletId!==undefined){
      const latest=this.receivedEnemyBulletIds.get(key)??-1;
      const shotKey=`npc:${enemy.id}:${bulletId}`;
      if(bulletId>>>29!==ownerSlot||(request.visualOnly?this.seenPeerShots.has(shotKey):bulletId<=latest))return null;
      this.receivedEnemyBulletIds.set(key,Math.max(latest,bulletId));
      this.rememberPeerShot(shotKey);
    }
    if(this.enemyProjectiles.length>=100)return null;
    if(bulletId===undefined){
      const serial=this.enemyBulletIds.get(key)??0;
      this.enemyBulletIds.set(key,(serial+1)%ENEMY_PROJECTILE_IDS_PER_OWNER);
      bulletId=(tracked?ownerPrefix:0)+serial;
    }
    const origin=request.origin.map(Math.fround),speed=definition.speed;
    const direction=nativeEnemyBulletHeading(request.headingDegrees);
    const occupied=new Set(this.enemyProjectiles.map(bullet=>bullet.poolSlot));
    let poolSlot=0;
    while(occupied.has(poolSlot))poolSlot++;
    const projectile={id:this.enemyProjectileId++,bulletId,poolSlot,shooterId:enemy.id,ownerSlot,tracked,team:enemy.team??0,baseTeam:this.actorBaseTeam(enemy),gun:request.gun,
      bulletType:request.bulletType,model:definition.model,speed,damage:request.damage,
      nativeState:0,nativeGroups:meta.groups,points:meta.points,origin,
      position:frame?nativeEnemyBulletPosition(origin,direction,speed,frame):origin,
      direction,headingDegrees:request.headingDegrees,frame,age:0,maxFrames:meta.groups[0],visualOnly:!!request.visualOnly,
      state:'flight',impactAge:0};
    this.enemyProjectiles.push(projectile);
    const impactKey=enemy.id+':'+bulletId;
    const pending=this.pendingEnemyBulletImpacts.get(impactKey);
    if(pending){
      this.pendingEnemyBulletImpacts.delete(impactKey);
      if(pending.expiresAt>this.time)this.receiveMonsterProjectileImpact(enemy.id,pending.impact,pending.target);
    }
    this.record({type:'enemy-projectile-spawn',id:projectile.id,shooterId:enemy.id,gun:request.gun,
      bulletType:request.bulletType,model:definition.model,speed,damage:request.damage,
      origin,headingDegrees:request.headingDegrees,maxFrames:projectile.maxFrames});
    return projectile;
  }
  resolveMonsterBulletPlayerImpact(projectile,target,{character,transformed,passiveB0,random=this.random}){
    const shotHeading=nativeFacingDirection(...projectile.direction),heading=(shotHeading+4)&7;
    const evaded=nativeRandMod(random,1000)<(character.evade??0);
    const guardHeading=nativeFacingDirection(-Math.sin(target.facing),-Math.cos(target.facing));
    const guarded=!evaded&&[28,31].includes(target.group)&&[heading,(heading+7)&7,(heading+1)&7].includes(guardHeading);
    transformed=!evaded&&!guarded&&transformed;
    const recoilSuppressed=!evaded&&!guarded&&nativePlayerBulletRecoilSuppressed({passiveB0,transformed});
    const hit=!evaded&&!guarded&&!transformed&&!recoilSuppressed;
    const damage=evaded?0:guarded?Math.max(0,nativeGuardDamage(projectile.damage,character.guardReduction??0)):projectile.damage;
    return {shotHeading,heading,evaded,guarded,transformed,hit,recoilSuppressed,damage};
  }
  prepareMonsterBulletPlayerImpact(projectile,target){
    const result=this.resolveMonsterBulletPlayerImpact(projectile,target,this);
    const {shotHeading,hit,evaded,damage,transformed,recoilSuppressed}=result;
    const packet=nativeMonsterBulletImpactPacket({slot:this.localPlayerSlot,bulletId:recoilSuppressed&&!projectile.tracked?0:projectile.bulletId,
      shooterId:projectile.shooterId,endFrame:projectile.frame-1,heading:shotHeading,hit,evaded,damage,transformed,tracked:projectile.tracked});
    return {...result,packet};
  }
  hitPlayerWithMonsterBullet(projectile,target,request=this.prepareMonsterBulletPlayerImpact(projectile,target)){
    if(this.debugCheats.infiniteHp){
      this.hp=this.maxHp;
      return {...nativeMonsterBulletImpactReceive(request.packet),damage:0,state:0};
    }
    const {packet,heading,evaded,guarded,transformed,hit,recoilSuppressed}=request;
    const impact=nativeMonsterBulletImpactReceive(packet);
    const {x,y,z}=target;
    if(evaded){
      this.setPlayerReactionHeading(36,heading);
      this.record({type:'player-evade',id:impact.shooterId,avoidedDamage:projectile.damage,hp:this.hp,x,y,z});
    }else{
      this.hp=Math.max(0,this.hp-impact.damage);this.damageTaken+=impact.damage;
      this.gainTransformHit('incoming');
      if(guarded)this.blocks++;
      const reaction=hit||this.dead?(transformed?18:17):null;
      if(reaction!==null)this.setPlayerReactionHeading(reaction,heading);
      this.record({type:guarded?'guard':'player-hit',id:impact.shooterId,damage:impact.damage,
        rawDamage:projectile.damage,hp:this.hp,reaction,recoilSuppressed:Boolean(recoilSuppressed),x,y,z});
      if(this.dead)this.record({type:'player-died'});
    }
    this.queueMatchPacket(packet);
    this.record({type:'enemy-projectile-hit',id:projectile.id,shooterId:impact.shooterId,gun:projectile.gun,
      bulletType:projectile.bulletType,damage:impact.damage,frame:projectile.frame,x,y,z,hp:this.hp,packet:[...packet]});
    return impact;
  }
  enemyBulletTerrainHit(previous,next){
    // 0x5ecb00 skips Holodeck (rule in (0, 1) && mapId == 5 / glasscastle) and tests
    // full-map static kind-0 OBJ volumes via nativeBulletVolumeHit (dot <= 0 at prevPos, next.y <= nativeTop).
    const isHolodeckBattle=(this.rule===0||this.rule===1)&&
      Boolean(this.world?.isHolodeck||this.mapRecord?.folder==='glasscastle'||this.sector?.folder==='glasscastle'||this.sector?.id===5);
    if(isHolodeckBattle)return false;
    if(Array.isArray(this.world?.staticObjVolumes)){
      return this.world.staticObjVolumes.some(volume=>nativeBulletVolumeHit(volume,previous,next));
    }
    if(Array.isArray(this.world?.volumes)){
      return this.world.volumes.some(volume=>volume.kind===0&&nativeBulletVolumeHit(volume,previous,next));
    }
    return nativeEnemyBulletTerrainHit(this.world,next,0,previous);
  }
  stepEnemyProjectiles(dt,localReceives=null){
    for(const [key,pending] of this.pendingEnemyBulletImpacts)if(pending.expiresAt<=this.time)this.pendingEnemyBulletImpacts.delete(key);
    if(this.completed){this.enemyProjectiles=[];return;}
    if(!this.enemyProjectiles.length){this.enemyBulletAge=0;return;}
    const discrete=isLegacyDiscreteDt(dt);
    const authoredStep=authoredStepScale(dt);
    const stepAll=(stepScale)=>{
      const useDiscrete=Math.abs(stepScale-1)<1e-6;
      const receives=[],target={...this.playerPose};
      const targets=this.enemies.filter(enemy=>enemy.active&&enemy.hp>0&&
        !enemy.protectionActive&&!enemy.definition.combat.damageImmunity&&!(enemy.group>=17&&enemy.group<=22)).sort((a,b)=>a.id-b.id);
      this.enemyProjectiles.sort((a,b)=>a.poolSlot-b.poolSlot);
      for(const projectile of this.enemyProjectiles){
        if(projectile.state==='impact'){
          projectile.impactAgeFloat=(projectile.impactAgeFloat??projectile.impactAge??0)+stepScale;
          projectile.impactAge=Math.floor(projectile.impactAgeFloat+1e-9);
          continue;
        }
        const previous=projectile.position;
        const nextAge=(projectile.age??projectile.frame??0)+stepScale;
        const next=nativeEnemyBulletPosition(projectile.origin,projectile.direction,projectile.speed,useDiscrete?(projectile.frame+1):nextAge);
        projectile.age=nextAge;
        projectile.frame=useDiscrete?(projectile.frame+1):Math.floor(nextAge+1e-9);
        // 0x5e54e0/0x571300/0x5ead30/0x5509b0: +0x214 frustum visibility is render-only (0x5e9c70);
        // player, NPC, and authoritative terrain contact NEVER depend on camera frustum.
        if(this.authorityMode==='server'){
          if(!projectile.visualOnly&&projectile.shooterId<128){
            const candidates=this.allCombatPlayers();
            let hitTarget=null;
            for(const pl of candidates){
              if(pl.dead||pl.hp<=0||pl.protection||this.isFriendlyBaseActor(projectile,pl.slot,pl.position??0))continue;
              if((pl.group>=17&&pl.group<=24)||!pl.model)continue;
              if(projectileSweepsBody(projectile.points,projectile.direction,previous,next,pl.model,pl)){
                hitTarget=pl;break;
              }
            }
            if(hitTarget){
              receives.push(()=>{
                const impact=this.onServerBulletPlayerHit?.(hitTarget,projectile);
                this.enterProjectileImpact(projectile,impact?.state??1);
                projectile.position=previous;
              });
              continue;
            }
          }
        }else if(!projectile.visualOnly&&!this.dead&&!this.recoveryProtected&&projectile.shooterId<128&&!this.isFriendlyBaseActor(projectile)&&!(target.group>=17&&target.group<=24)&&
           projectileSweepsBody(projectile.points,projectile.direction,previous,next,this.playerModel,target)){
          const request=this.prepareMonsterBulletPlayerImpact(projectile,target);
          receives.push(()=>{
            const impact=this.hitPlayerWithMonsterBullet(projectile,target,request);
            this.enterProjectileImpact(projectile,impact.state);
            projectile.position=previous;
          });
          continue;
        }
        const mercenaryShot=projectile.team===3;
        const projBaseTeam=this.actorBaseTeam(projectile);
        const npc=!projectile.visualOnly&&(!mercenaryShot||this.authorityMode==='server'||projectile.ownerSlot===this.localPlayerSlot)&&targets.find(enemy=>
          (mercenaryShot||this.rule===3||this.ownsNpc(enemy))&&
          (projBaseTeam?this.actorBaseTeam(enemy)!==projBaseTeam:(enemy.team??0)!==projectile.team)&&
          projectileSweepsBody(projectile.points,projectile.direction,previous,next,enemy.model,enemy));
        if(npc){
          const targetGeneration=npc.reborn??0;
          const heading=nativeFacingDirection(...projectile.direction),facing=nativeFacingDirection(-Math.sin(npc.facing),-Math.cos(npc.facing));
          const guarded=nativeFieldGunBlocked(npc.group,facing,heading);
          if(!guarded){
            const recoilPacket=this.requestMonsterBulletRecoil(npc,projectile.damage,(heading+4)&7);
            if(mercenaryShot||npc.team===3)this.queueMatchPacket(recoilPacket,npc);
            receives.push(()=>{
              if((npc.reborn??0)===targetGeneration)this.receiveMonsterBulletRecoil(recoilPacket,undefined,
                this.authorityMode==='server'&&(mercenaryShot||this.rule===3)?projectile.ownerSlot:null,projectile.shooterId);
            });
          }
          const packet=nativeFieldGunImpactPacket({ownerSlot:this.localPlayerSlot,targetId:npc.id,bulletId:projectile.bulletId,
            frame:Math.max(0,projectile.frame-1),hit:!guarded,attackerSlot:projectile.shooterId,applyEnd:false,endFrame:Math.max(0,projectile.frame-1)});
          if(mercenaryShot||npc.team===3)this.queueMatchPacket(packet,npc);
          receives.push(()=>{
            const impact=nativeFieldGunImpactReceive(packet);
            this.applyMonsterProjectileImpact(projectile,npc,{...impact,targetGeneration});
            this.record({type:'enemy-projectile-npc-hit',id:projectile.id,shooterId:projectile.shooterId,targetId:npc.id,
              damage:guarded?0:projectile.damage,guarded,frame:projectile.frame,packet:[...packet]});
          });
        }else if(this.enemyBulletTerrainHit(previous,next)){
          this.enterProjectileImpact(projectile,2);
          this.record({type:'enemy-projectile-impact',id:projectile.id,shooterId:projectile.shooterId,kind:'terrain',
            bulletType:projectile.bulletType,frame:projectile.frame,x:previous[0],y:previous[1],z:previous[2]});
        }else if((useDiscrete?projectile.frame:projectile.age+1e-9)>=projectile.maxFrames){
          this.enterProjectileImpact(projectile,3);
          if(!useDiscrete)projectile.impactAgeFloat=Math.max(0,projectile.age-projectile.maxFrames);
        }else projectile.position=next;
      }
      this.enemyProjectiles=this.enemyProjectiles.filter(projectile=>{
        const age=(projectile.impactAgeFloat??projectile.impactAge??0);
        if(projectile.state!=='impact'||(useDiscrete?projectile.impactAge:age+1e-9)<projectile.impactFrames)return true;
        this.record({type:'enemy-projectile-expire',id:projectile.id,shooterId:projectile.shooterId,
          bulletType:projectile.bulletType,frame:projectile.frame,x:projectile.position[0],y:projectile.position[1],z:projectile.position[2]});
        return false;
      });
      if(localReceives)localReceives.push(...receives);
      else for(const receive of receives)receive();
    };
    if(discrete){
      this.enemyBulletAge+=1;
      while(this.enemyBulletAge+1e-9>=1){
        this.enemyBulletAge-=1;
        stepAll(1);
      }
      return;
    }
    if(authoredStep>1.02){
      let remaining=authoredStep;
      while(remaining>=1-1e-6&&this.enemyProjectiles.length){
        stepAll(1);
        remaining-=1;
      }
      if(remaining>1e-6&&this.enemyProjectiles.length)stepAll(remaining);
      return;
    }
    stepAll(authoredStep);
  }
  emitFieldGunProjectile(dt=1/SETTINGS.updatesPerSecond){
    if(!this.fieldGun||!this.canControl||this.transformed)return;
    const p=this.player,frame=clipFrame(this.playerModel,p),marker=p.group===FIELD_GUN_ACTION&&this.playerModel.motion.frameMetadata[frame][0];
    const shot=this.fieldGun.tick({group:p.group,actionId:p.actionId,marker,transformed:this.transformed,step:dt*SETTINGS.updatesPerSecond});
    if(!shot||this.fieldGunProjectiles.length>=100)return;
    const bullet=nativeEnemyBulletDefinition(shot.bulletType),geometry=this.fieldGunBullets?.[bullet?.model];
    if(!geometry)return;
    const heading=nativeFacingDirection(-Math.sin(p.facing),-Math.cos(p.facing));
    const origin=worldReference(this.playerModel,p,{boneName:FIELD_GUN_MUZZLE,points:[[0,0,0]]})[0].map(Math.fround);
    const remainingAmmo=this.fieldGun.ammo;
    const bulletId=this.fieldGunProjectileId;
    const spawnPacket=nativeFieldGunSpawnPacket({
      slot:this.localPlayerSlot,origin,direction:heading,action:p.actionId,rangeAttack:shot.bulletType,
      transformed:this.transformed,frameOrSeed:p.frame??frame,lastRound:remainingAmmo===0,
      argument:remainingAmmo===0?NATIVE_FIELD_GUN_NO_BULLET_ARGUMENT:-1,
      bulletId:this.multiplayerEnabled?bulletId:undefined
    });
    const received=nativeFieldGunReceive(spawnPacket);
    if(!received?.spawned)return;
    this.fieldGunProjectileId++;
    const id='field-gun-'+bulletId;
    const projectile={...shot,id,bulletId,ownerSlot:this.localPlayerSlot,model:bullet.model,nativeState:0,heading,direction:DIRECTIONS[heading],origin,position:origin,
      speed:bullet.speed,geometry,frame:0,age:0,state:'flight',spawnPacket,labelCode:received.labelCode};
    this.fieldGunProjectiles.push(projectile);
    this.queueMatchPacket(spawnPacket);
    this.record({type:'field-gun-fired',...shot,id,bulletId,heading,origin,labelCode:received.labelCode});
  }
  stepFieldGunProjectiles(dt,localReceives=null){
    for(const [key,pending] of this.pendingFieldGunImpacts)if(pending.expiresAt<=this.time)this.pendingFieldGunImpacts.delete(key);
    if(this.completed||this.timedOut){this.fieldGunProjectiles=[];return;}
    const authoredStep=authoredStepScale(dt);
    const discrete=isLegacyDiscreteDt(dt)||authoredStep>1.02;
    const advanceShot=(shot,nextAge,nextFrame,useDiscrete)=>{
      const next=nativeEnemyBulletPosition(shot.origin,shot.direction,shot.speed,useDiscrete?nextFrame:nextAge);
      const previous=shot.position;
      const targets=!shot.remote?this.fieldGunTargets(shot,next):[];
      const playerTargets=!shot.remote&&!targets.length&&this.isPvpRule()?this.fieldGunPlayerTargets(shot,next):[];
      const contacts=targets.map(enemy=>({enemy,guarded:nativeFieldGunBlocked(enemy.group,
        nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing)),shot.heading)}));
      const pContacts=playerTargets.map(remote=>({remote,guarded:nativePlayerFieldGunBlocked(remote.group,
        nativeFacingDirection(-Math.sin(remote.facing),-Math.cos(remote.facing)),shot.heading)}));
      const hit=contacts.some(contact=>!contact.guarded)||pContacts.some(contact=>!contact.guarded);
      for(const {enemy,guarded} of contacts){
        const generation=enemy.reborn??0;
        const receive=()=>{if((enemy.reborn??0)===generation)this.hitWithFieldGun(shot,enemy,guarded);};
        if(localReceives)localReceives.push(receive);else receive();
      }
      for(const {remote,guarded} of pContacts){
        const receive=()=>this.hitRemotePlayerWithFieldGun(shot,remote,guarded);
        if(localReceives)localReceives.push(receive);else receive();
      }
      shot.position=next;
      shot.frame=nextFrame;
      const maxF=shot.geometry.groups[0];
      const terrain=nativeEnemyBulletTerrainHit(this.world,next,0,previous);
      if(targets.length||playerTargets.length||terrain||(useDiscrete?shot.frame>=maxF:nextAge+1e-9>=maxF)){
        // 586d35 applies the 0xc32 hit reply to the slot; local solo resolves it
        // here so subsequent ticks cannot reapply the same contact.
        let state=terrain?2:3;
        if(targets.length){
          shot.impactPacket=nativeFieldGunImpactPacket({
            ownerSlot:this.localPlayerSlot,targetId:targets[0].id??-1,bulletId:shot.bulletId??0,
            frame:nextFrame,hit,attackerSlot:this.localPlayerSlot,applyEnd:true
          });
          this.queueMatchPacket(shot.impactPacket,targets[0]);
          const impact=nativeFieldGunImpactReceive(shot.impactPacket);
          state=impact?.nativeState??(hit?1:2);
          shot.endFrame=impact?.endFrame??nextFrame;
        }else if(playerTargets.length){
          state=hit?1:2;
          shot.endFrame=nextFrame;
        }
        shot.state='impact';shot.impactAge=0;
        shot.impactAgeFloat=(!targets.length&&!playerTargets.length&&!terrain&&!useDiscrete)?Math.max(0,nextAge-maxF):0;
        shot.nativeState=state;
        shot.impactFrames=Math.max(1,shot.geometry.groups[state]??1);
      }
    };
    const survivors=[];
    for(const shot of this.fieldGunProjectiles){
      shot.age+=authoredStep;
      if(discrete){
        while(Math.floor(shot.age+1e-9)>shot.frame+(shot.impactAge??0)){
          if(shot.state==='impact'){shot.impactAge++;shot.impactAgeFloat=shot.impactAge;continue;}
          advanceShot(shot,shot.frame+1,shot.frame+1,true);
        }
      }else{
        if(shot.state==='impact'){
          shot.impactAgeFloat=(shot.impactAgeFloat??shot.impactAge??0)+authoredStep;
          shot.impactAge=Math.floor(shot.impactAgeFloat+1e-9);
        }else{
          advanceShot(shot,shot.age,Math.floor(shot.age+1e-9),false);
        }
      }
      const impAge=shot.impactAgeFloat??shot.impactAge??0;
      if(shot.state==='flight'||(discrete?shot.impactAge<shot.impactFrames:impAge+1e-9<shot.impactFrames))survivors.push(shot);
    }
    this.fieldGunProjectiles=survivors;
  }
  applyFieldGunImpact(shot,pkt){
    if(shot.endFrame!==undefined||pkt.endFrame<0||pkt.endFrame>shot.geometry.groups[0])return;
    shot.endFrame=pkt.endFrame;
    shot.position=nativeEnemyBulletPosition(shot.origin,shot.direction,shot.speed,pkt.endFrame);
    shot.frame=shot.age=pkt.endFrame;
    shot.state='impact';shot.impactAge=0;shot.nativeState=pkt.nativeState;
    shot.impactFrames=Math.max(1,shot.geometry.groups[pkt.nativeState]??1);
  }
  receiveFieldGunSpawn(slot,pkt,restoredFrame=null){
    const frame=restoredFrame??0;
    if(!Number.isInteger(frame)||frame<0)return;
    const next=this.remoteFieldGunIds.get(slot)??0;
    const bulletId=pkt.bulletId??next;
    const shotKey=`field:${slot}:${bulletId}`;
    if(restoredFrame===null?bulletId<next:this.seenPeerShots.has(shotKey))return;
    const bullet=nativeEnemyBulletDefinition(pkt.rangeAttack);
    const geometry=this.fieldGunBullets?.[bullet?.model];
    if(frame>0&&(!geometry||frame>=geometry.groups[0]))return;
    this.remoteFieldGunIds.set(slot,Math.max(next,bulletId+1));
    this.rememberPeerShot(shotKey);
    if(!geometry||this.fieldGunProjectiles.length>=100)return;
    const heading=pkt.direction&7,direction=DIRECTIONS[heading];
    const remote=slot!==this.localPlayerSlot?this.remotePlayers.get(slot):null;
    if(restoredFrame===null&&remote&&!remote.confirmedDown&&[0,1,2,27,28,31].includes(remote.group)){
      remote.group=FIELD_GUN_ACTION;
      remote.frameTime=0;
      remote.facing=DIRECTION_ANGLES[heading]??remote.facing;
    }
    const shot={
      id:`remote-fg-${slot}-${bulletId}`,bulletId,ownerSlot:slot,remote:true,
      model:bullet.model,nativeState:0,heading,direction,origin:pkt.origin,
      position:frame?nativeEnemyBulletPosition(pkt.origin,direction,bullet.speed,frame):pkt.origin,
      speed:bullet.speed,damage:0,geometry,frame,age:frame,state:'flight',
    };
    this.fieldGunProjectiles.push(shot);
    const key=slot+':'+bulletId;
    const pending=this.pendingFieldGunImpacts.get(key);
    if(pending){
      this.pendingFieldGunImpacts.delete(key);
      if(pending.expiresAt>this.time)this.applyFieldGunImpact(shot,pending.pkt);
    }
  }
  fieldGunTargets(shot,next){
    // 5d3ad0 sweeps the projectile OBJ reference points against the NPC's
    // current type-0 BON reference, testing the two triangles per face.
    return this.enemies.filter(enemy=>{
      if(enemy.id>=128||!enemy.active||enemy.hp<=0||enemy.protectionActive||
          enemy.definition.combat.damageImmunity||[17,18,19,20,21,22].includes(enemy.group))return false;
      if(this.isFriendlyBaseActor(enemy))return false;
      return projectileSweepsBody(shot.geometry.points,shot.direction,shot.position,next,enemy.model,enemy);
    });
  }
  fieldGunPlayerTargets(shot,next){
    if(!this.isPvpRule())return [];
    const results=[];
    for(const remote of this.remotePlayers.values()){
      if(!this.canStrikeRemotePlayer(remote))continue;
      const remoteModel=this.remotePlayerModel(remote);
      if(remoteModel&&projectileSweepsBody(shot.geometry.points,shot.direction,shot.position,next,remoteModel,remote)){
        results.push(remote);
      }
    }
    return results;
  }
  hitRemotePlayerWithFieldGun(shot,remote,guarded){
    const damage=Math.max(0,shot.damage|0);
    if(guarded){
      const chip=Math.max(0,nativeGuardDamage(damage,remote.guardReduction??0));
      const wasAlive=remote.hp>0;
      remote.hp=Math.max(0,remote.hp-chip);
      remote.guardEffectPulse=(remote.guardEffectPulse??0)+1;
      this.playPlayerGuardImpact(this.remotePlayerModel(remote),remote,remote.slot);
      if(wasAlive&&remote.hp===0){
        remote.dead=true;
        this.kills++;
        this.slotKills[this.localPlayerSlot]=(this.slotKills[this.localPlayerSlot]??0)+1;
      }
      this.queueMatchPacket(encodePlayerGuardHitPacket({
        slot:this.localPlayerSlot,attackerSlot:this.localPlayerSlot,targetSlot:remote.slot,
        position:[remote.x,remote.y,remote.z],velocity:[0,0,0],direction:shot.heading&7,
        actionSerial:remote.actionSerial??0,damage,
      }));
      this.record({type:'pvp-field-gun-blocked',targetSlot:remote.slot,damage:chip,x:remote.x,y:remote.y,z:remote.z});
      return false;
    }
    const wasAlive=remote.hp>0;
    const nextHp=Math.max(0,remote.hp-damage);
    remote.hp=nextHp;
    if(wasAlive&&nextHp===0){
      this.kills++;
      this.slotKills[this.localPlayerSlot]=(this.slotKills[this.localPlayerSlot]??0)+1;
    }
    const reactionHeading=((shot.heading??0)+4)&7;
    const reactionGroup=nativePlayerHitReactionGroup(nextHp===0?1:0,{
      passiveA8:remote.passiveA8,transformed:remote.transformed,randomBit:0,
    });
    this.applyRemoteReaction(remote,reactionGroup,reactionHeading,null,{localInitiated:true});
    this.queueMatchPacket(encodePlayerHitPacket({
      slot:this.localPlayerSlot,heading:reactionHeading,sourceSlot:this.localPlayerSlot,targetSlot:remote.slot,
      position:[remote.x,remote.y,remote.z],velocity:[0,0,0],impactClass:nextHp===0?1:0,
      sourceFrame:0,damage,targetHp:nextHp,slide:false,actionSerial:0,
    }));
    this.record({type:'pvp-field-gun-hit',targetSlot:remote.slot,damage,hp:nextHp,x:remote.x,y:remote.y,z:remote.z});
    return true;
  }
  hitWithFieldGun(shot,enemy,guarded=nativeFieldGunBlocked(enemy.group,
    nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing)),shot.heading)){
    if(guarded){
      this.record({type:'field-gun-blocked',id:enemy.id,projectile:shot.id});
      return false;
    }
    if(enemy.hp>0)this.hurtEnemy(enemy,shot.damage,false,shot.heading);
    this.record({type:'field-gun-hit',id:enemy.id,projectile:shot.id,damage:shot.damage});
    return true;
  }
  queueEnemyObstacleJump(enemy){
    const now=Math.floor(this.time*1000+1e-6)>>>0;
    const enabled=Number(enemy.definition.fields?.[20]??0);
    const group=nativeEnemyObstacleJump(enemy.group,enabled,this.ownsNpc(enemy)?this.localPlayerSlot:enemy.ownerSlot,this.localPlayerSlot,now,enemy.obstacleJumpAtMs??0);
    if(!group||enemy.pendingObstacleJump||!this.world.monsterMapContact||!enemy.model.motion.groups[group]?.length)return false;
    // The obstacle branch asks for a fresh target direction even before the
    // normal 200ms heading timer expires (ranged-align 47 uses 6163e0 steer and
    // walk 1 travel at 0x5fae20; flee 2 reverses target direction).
    const engagedMaxRange=enemy.engaged?Math.max(enemy.definition.combat.detectionRange,enemy.definition.combat.pursuitRange??0):null;
    const target=enemy.team===3
      ?this.enemyPlanTarget(enemy)
      :(this.rule===3&&enemy.isBaseObjective
        ?this.selectBaseObjectiveTarget(enemy,engagedMaxRange)
        :(this.multiplayerEnabled&&enemy.id<128?(this.selectEnemyPlayerTarget(enemy,engagedMaxRange)??(this.authorityMode==='server'?null:this.player)):this.player));
    if(!target)return false;
    let direction=enemy.group===47
      ?nativeEnemyRangedSteer(target.x-enemy.x,target.z-enemy.z)
      :nativeFacingDirection(target.x-enemy.x,target.z-enemy.z,enemy.fleeing);
    if(direction===-1)direction=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
    const [dx,dz]=DIRECTIONS[direction],distance=nativeEnemyLocomotionTravel(enemy.model.motion,enemy.group===47?1:enemy.group);
    const contact=this.world.monsterMapContact(enemy.x+dx*distance,enemy.z+dz*distance,enemy.y,enemy.model.motion.radius*enemy.scale/2);
    if(!contact)return false;
    // 600be0 sends C29 (selector 1/2), through the existing native local queue.
    // It does not roll a jump-attack delay or change the current action here.
    enemy.pendingObstacleJump={group,direction,position:[enemy.x,enemy.y,enemy.z],
      resumeGroup:enemy.group,resumeState:enemy.state,resumePlan:enemy.runPlan,fleeing:!!enemy.fleeing};
    enemy.obstacleJumpAtMs=now;
    this.record({type:'enemy-obstacle-jump-request',id:enemy.id,group,direction});
    return true;
  }
  applyEnemyObstacleJump(enemy){
    const pending=enemy.pendingObstacleJump;enemy.pendingObstacleJump=null;
    if(!pending||enemy.hp<=0)return;
    [enemy.x,enemy.y,enemy.z]=pending.position;enemy.facing=DIRECTION_ANGLES[pending.direction];enemy.recoil=null;
    enemy.flight={group:pending.group,age:0,groundY:enemy.y,baseY:enemy.y,attackAt:Infinity,
      entry:'obstacle',resumeGroup:pending.resumeGroup,resumeState:pending.resumeState,
      resumePlan:pending.resumePlan,fleeing:!!pending.fleeing};
    this.setAction(enemy,'jump',pending.group);
    enemy.fleeing=!!pending.fleeing;
    this.record({type:'enemy-obstacle-jump',id:enemy.id,group:pending.group,direction:pending.direction});
  }
  enemyAirFollowup(enemy){
    if(![11,12,13,41].includes(enemy.group))return null;
    const currentTarget=enemy.flight?.targetSlot??(enemy.engaged?this.localPlayerSlot:-1);
    const target=this.enemySpecialTarget(enemy,currentTarget<8?currentTarget:-1,currentTarget>=8?currentTarget-8:-1);
    //604c70 rolls field55 after querying a replacement, even on a query miss.
    const chance=Number(enemy.definition.fields?.[55]??0);
    const rolled=nativeRandMod(this.random,100)<chance;
    if(!target||!rolled||enemy.ownerSlot!==this.localPlayerSlot||!enemy.model.motion.groups[5]?.length)return null;
    const direction=nativeFacingDirection(target.actor.x-enemy.x,target.actor.z-enemy.z);
    return {direction,position:[enemy.x,enemy.y,enemy.z],targetSlot:target.slot+(target.actor===this.player?0:8),
      baseY:enemy.flight?.baseY??enemy.y,groundY:enemy.flight?.groundY??enemy.y,
      previousAttackFrame:enemy.group===41?0:clipFrame(enemy.model,enemy)-enemy.model.motion.groups[enemy.group].first};
  }
  applyEnemyAirFollowup(enemy){
    const pending=enemy.pendingAirFollowup;enemy.pendingAirFollowup=null;
    if(!pending||enemy.hp<=0||this.enemyTeamDefeated(enemy)||this.completed)return;
    // 60c400 receives C36 before the C29 selector-1 action receive.
    this.receiveEnemyTarget(enemy,pending.targetSlot,pending.position,DIRECTION_ANGLES[pending.direction]);
    this.record({type:'enemy-followup-target-received',id:enemy.id,opcode:0xc36,targetSlot:pending.targetSlot,plan:enemy.plan});
    enemy.recoil=null;
    enemy.engaged=true;enemy.jumpDecision=true;
    enemy.flight={group:5,age:0,groundY:pending.groundY,baseY:pending.baseY,attackAt:Infinity,targetSlot:pending.targetSlot};
    this.setAction(enemy,'jump',5);
    this.record({type:'enemy-air-followup',id:enemy.id,opcode:0xc29,group:5,targetSlot:pending.targetSlot,previousAttackFrame:pending.previousAttackFrame});
  }
  receiveEnemyTarget(enemy,slot,position,facing,fleeing=false){
    // 60c400 preserves the owner-follow plan on a normal target update.
    enemy.planTarget=slot;
    if(fleeing)enemy.plan=10;
    else if(enemy.plan!==13)enemy.plan=1;
    [enemy.x,enemy.y,enemy.z]=position;
    enemy.facing=facing;
  }
  reevaluateEnemyFollowup(enemy){
    if(enemy.plan!==1||!enemy.flight)return;
    this.chooseEnemyJumpPlan(enemy,this.enemyPlanTarget(enemy));
    if(enemy.plan!==6&&enemy.plan!==7)return;
    enemy.flight.attackAt=enemy.planJumpDelay;
    enemy.flight.followupJump=enemy.plan===6?4:5;
  }
  enemyPlanTarget(enemy){
    if(!Number.isInteger(enemy.planTarget)||enemy.planTarget<0)return undefined;
    if(enemy.planTarget<8){
      if(this.authorityMode==='server')return this.allCombatPlayers().find(p=>p.slot===enemy.planTarget);
      if(enemy.planTarget===this.localPlayerSlot)return this.player;
      return this.remotePlayers.get(enemy.planTarget);
    }
    return this.enemies.find(other=>other.id===enemy.planTarget-8&&other.active);
  }
  chooseEnemyJumpPlan(enemy,target){
    enemy.plan=2;
    if(!target)return;
    const dx=target.x-enemy.x,dz=target.z-enemy.z,distance=Math.fround(Math.hypot(dx,dz));
    this.faceTarget(enemy,target);
    const fields=enemy.definition.fields;
    const plan=distance<Math.fround(Number(fields[30])*enemy.scale)?6:distance<Number(fields[31])?7:2;
    if(plan===2||nativeRandMod(this.random,100)>=Number(fields[34]))return;
    const clip=enemy.model.motion.groups[plan===6?4:12],delayRange=Math.trunc((clip?.length??0)/2);
    if(delayRange===0)return;
    enemy.plan=plan;
    enemy.planJumpDelay=nativeRandMod(this.random,delayRange);
  }
  requestMonsterBulletRecoil(enemy,damage,heading){
    // The C43 sender copies the raw position and the separate stored base.
    this.gainTransformHit('outgoing');
    const pose=this.playerPose;
    return nativeMonsterBulletRecoilPacket({slot:this.localPlayerSlot,targetId:enemy.id,heading,damage,
      position:[enemy.x,enemy.y,enemy.z],auxiliary:this.npcRecoilBase(enemy),parameter:enemy.recoilParameter??0,
      playerFrame:clipFrame(this.playerModel,pose)-this.playerModel.motion.groups[pose.group].first});
  }
  receiveMonsterBulletRecoil(packet,eventType='enemy-projectile-npc-recoil',ownerSlot=null,shooterId=null){
    const hit=nativeMonsterBulletRecoilReceive(packet);
    const enemy=hit&&this.enemies.find(candidate=>candidate.id===hit.targetId);
    if(!enemy?.active||enemy.hp===0&&(this.channelNpcDefeated(enemy)||enemy.terminalCleanup||enemy.blockCleanup))return;
    const reaction=hit.reaction??17;
    const isTerminalCleanup=!enemy.isBaseObjective&&reaction===19&&hit.damage>=enemy.maxHp&&(this.sectorOutcome==='clear'||this.completed||this.terminalConfirmed||enemy.terminalCleanup);
    if(isTerminalCleanup){
      const baseY=hit.auxiliary[1]??enemy.recoil?.baseY??enemy.flight?.baseY??enemy.baseY??enemy.y;
      const groundY=enemy.recoil?.groundY??enemy.flight?.groundY??enemy.y;
      enemy.hp=0;enemy.flash=.12;enemy.terminalCleanup=true;
      this.setAction(enemy,'dying',19);
      enemy.supported=false;
      if(!enemy.fixedGate&&!enemy.fixedFacing)enemy.facing=DIRECTION_ANGLES[hit.heading];
      enemy.push=DIRECTIONS[hit.heading].map(value=>-value);
      enemy.flight=null;enemy.recoil={baseY,groundY};
      enemy.plan=0;enemy.planTarget=-1;
      this.applyNpcHitPose(enemy,hit);
      if(enemy.isObject&&enemy.ownerSlot===this.localPlayerSlot)this.reportNpcDefeat(enemy,{cleanup:true});
      this.record({type:'sector-cleanup',id:enemy.id,group:19});
      return;
    }
    this.enemyExpandedTargetRadius=true;
    const attackerSlot=ownerSlot??hit.slot;
    enemy.lastHitOwner=attackerSlot;
    enemy.recentHitTimes.set(attackerSlot,Math.floor(this.time*1000+1e-6)>>>0);
    const light=(reaction===15||reaction===16)&&enemy.hp>hit.damage;
    if(light&&hit.slot>=0&&hit.slot<=7)this.recordEnemyLightHit(enemy,hit.slot);
    const killerSlot=attackerSlot<0?enemy.ownerSlot:attackerSlot;
    const source=Number.isInteger(shooterId)?this.enemies.find(candidate=>candidate.id===shooterId):null;
    this.receiveNpcDamage(enemy,hit.damage,reaction,hit.heading,hit.auxiliary[1],Infinity,killerSlot);
    if(this.authorityMode==='server'&&hit.damage>0){
      this.onServerNpcDamage?.({source,target:enemy,damage:hit.damage,ranged:eventType!=='enemy-npc-contact',ownerSlot:attackerSlot});
    }
    if(enemy.state==='flinch'){
      enemy.flinchSlide=Boolean(hit.slide);
      enemy.flinchDirection=hit.heading&7;
      enemy.flinchSlideLogged=false;
    }
    this.applyNpcHitPose(enemy,hit);
    if(hit.slot>=0&&hit.slot!==this.localPlayerSlot){
      const attacker=this.remotePlayers.get(hit.slot);
      if(attacker){
        const attackerModel=this.remotePlayerModel(attacker);
        const first=attackerModel?.motion?.groups?.[attacker.group]?.first??0;
        const contactPose={...attacker,frame:first+(hit.playerFrame??0),frameTime:(hit.playerFrame??0)/SETTINGS.updatesPerSecond};
        this.onMeleeSound?.(attackerModel,contactPose);
        this.onPlayerMeleeEffect?.(attackerModel,contactPose,hit.slot);
      }
    }
    if(hit.slot===this.localPlayerSlot){
      const weight=Number(enemy.definition.fields[7])!==0?1.5:.25;
      this.hitCredit=Math.fround(this.hitCredit+Math.fround(Math.fround(hit.damage/15)*weight));
    }
    this.record({type:eventType,targetId:enemy.id,damage:hit.damage,reaction,packet:[...packet]});
  }
  npcRecoilBase(enemy){
    const baseY=enemy.recoil?.baseY??enemy.flight?.baseY??enemy.baseY??enemy.y;
    return [enemy.baseX??enemy.x,baseY,enemy.baseZ??enemy.z];
  }
  applyNpcHitPose(enemy,hit,oldOffset=npcDisplayOffset(enemy)){
    const correction=[enemy.x,enemy.y,enemy.z].map((component,index)=>Math.fround(component+oldOffset[index]-hit.position[index]));
    enemy.positionCorrection=Math.trunc(Math.hypot(...correction))>=5?correction:null;
    enemy.positionCorrectionFrame=0;
    [enemy.x,enemy.y,enemy.z]=hit.position;
    [enemy.baseX,enemy.baseY,enemy.baseZ]=hit.auxiliary;
    enemy.recoilParameter=hit.parameter;
  }
  receiveNpcMelee(packet){
    const hit=nativeNpcMeleeReceive(packet);
    const target=hit&&this.enemies.find(enemy=>enemy.id===hit.targetId);
    const source=hit&&this.enemies.find(enemy=>enemy.id===hit.sourceId);
    if(!target?.active||!source||target.hp===0&&this.channelNpcDefeated(target))return;
    source.npcContactActions??=new Map();
    source.npcContactActions.set(target.id,source.group);
    if(source.planTarget===target.id+8)source.targetAction=source.group;
    target.lastHitOwner=source.team===3?source.ownerSlot:-1;
    if(target.id<128)this.enemyExpandedTargetRadius=true;
    const now=Math.floor(this.time*1000+1e-6)>>>0;
    const attackerSlot=source.id+8;
    target.recentHitTimes.set(attackerSlot,now);
    const light=hit.reaction===15||hit.reaction===16;
    if(light)target.staggerHitCounts.set(attackerSlot,nativeEnemyStaggerCount(target.staggerHitCounts.get(attackerSlot)));
    target.flinchSlide=light&&hit.slide;
    const oldOffset=npcDisplayOffset(target);
    const killerSlot=source.team===3?source.ownerSlot:target.ownerSlot;
    this.receiveNpcDamage(target,hit.damage,hit.reaction,hit.heading,hit.auxiliary[1],target.maxHp,killerSlot);
    if(this.authorityMode==='server'&&hit.damage>0){
      this.onServerNpcDamage?.({source,target,damage:hit.damage,ranged:false,ownerSlot:source.ownerSlot});
    }
    this.applyNpcHitPose(target,hit,oldOffset);
    this.onMeleeSound?.(source.model,{...source,frame:hit.sourceFrame});
    const sourceFirst=source.model?.motion?.groups?.[source.group]?.first??0;
    const sourceRel=Math.max(0,(hit.sourceFrame??sourceFirst)-sourceFirst);
    this.onEnemyMeleeEffect?.({...source,frame:hit.sourceFrame,frameTime:sourceRel/SETTINGS.updatesPerSecond});
    if(target.ownerSlot===this.localPlayerSlot&&[...target.recentHitTimes].some(([slot,at])=>{
      if(slot===attackerSlot||((now-at)>>>0)>=10000)return false;
      if(slot<8)return (target.team??0)===0;
      const actor=this.enemies.find(enemy=>enemy.id===slot-8);
      return actor&&(actor.team??0)!==(target.team??0);
    }))this.requestEnemyRecovery(target);
    this.record({type:'enemy-npc-contact',id:source.id,targetId:target.id,group:source.group,damage:hit.damage,packet:[...packet]});
  }
  drainNpcMeleeReceives(){
    for(const receive of this.npcMeleeReceives.splice(0))receive();
  }
  receiveNpcDamage(enemy,damage,reaction,heading,receivedBaseY,lifeCap=Infinity,killerSlot=this.localPlayerSlot){
    const alive=enemy.hp>0;
    if(!alive&&receivedBaseY===undefined)return;
    const baseY=receivedBaseY??enemy.recoil?.baseY??enemy.flight?.baseY??enemy.baseY??enemy.y;
    const groundY=enemy.recoil?.groundY??enemy.flight?.groundY??enemy.y;
    const previousHp=enemy.hp;
    enemy.hp=Math.max(0,Math.min(lifeCap,enemy.hp-damage));
    if(enemy.isBaseObjective&&alive&&enemy.hp>previousHp)enemy.healEpoch=(enemy.healEpoch??0)+1;
    if(this.rule===3&&enemy.isBaseObjective&&alive&&damage>0&&this.isFriendlyBaseActor(enemy)){
      this.baseWarningTick=0;
    }
    enemy.flash=.12;
    const group=enemy.hp===0&&reaction<17?17:reaction;
    const flinch=group===15||group===16;
    if(enemy.hp===0&&[17,18,19,26].includes(group))enemy.lethalRecoilApplied=true;
    if(enemy.isBaseObjective){
      if(enemy.hp===0)this.setAction(enemy,'dying',17);
      enemy.push=null;enemy.flight=null;enemy.recoil=null;
      enemy.plan=0;enemy.planTarget=-1;
      if(alive&&enemy.hp===0)this.reportNpcDefeat(enemy,{killerSlot});
      return;
    }
    this.setAction(enemy,enemy.hp===0?'dying':flinch?'flinch':'hurt',group);
    enemy.supported=false;
    if(!enemy.fixedGate&&!enemy.fixedFacing)enemy.facing=DIRECTION_ANGLES[heading];
    enemy.push=DIRECTIONS[heading].map(value=>-value);
    enemy.flight=null;
    enemy.recoil=flinch?null:{baseY,groundY};
    if(!flinch){enemy.plan=0;enemy.planTarget=-1;}
    if(alive&&enemy.hp===0)this.reportNpcDefeat(enemy,{killerSlot});
  }
  receiveNpcGuardPushback(enemy,{rewind=true,group=enemy?.group,frame}={}){
    if(!enemy?.active||enemy.hp<=0)return false;
    const impactPose={...enemy,group,frame};
    this.onGuardSound?.(enemy.model,impactPose);
    this.onNpcGuardEffect?.(impactPose);
    if(rewind){
      enemy.guardPushback=true;
      enemy.frameTime=0;
    }
    enemy.guardEffectPulse=(enemy.guardEffectPulse??0)+1;
    return true;
  }
  dispatchEnemyNpcContact(enemy,special){
    // 602dc0 handles melee; group 45 is sent through the bullet manager.
    if(enemy.group===45||!this.ownsNpc(enemy))return;
    const heading=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
    enemy.npcContactCounts??=new Map();
    enemy.npcContactActions??=new Map();
    for(const target of this.enemies.toSorted((a,b)=>a.id-b.id)){
      if(!target.active||target.hp<=0||target.supported)continue;
      const stats=target.definition.combat;
      const facing=nativeFacingDirection(-Math.sin(target.facing),-Math.cos(target.facing));
      if(stats.damageImmunity||target.group===22)continue;
      const sameSide=this.rule===3
        ?(this.actorBaseTeam(target)===this.actorBaseTeam(enemy))
        :((target.team??0)===(enemy.team??0));
      if(sameSide||
         (target.protectionActive||(!stats.hitDuringRecovery&&[17,18,19,20,21,26].includes(target.group)))&&!special?.forceContact){
        enemy.npcContactCounts.delete(target.id);
        continue;
      }
      if(stats.hitImmunityDirections?.[HIT_IMMUNITY_OFFSETS.indexOf((heading-facing+8)%8)])continue;
      if(enemy.hits.has(target.id)){
        enemy.npcContactCounts.delete(target.id);
        continue;
      }
      const contact=sweptAttackHit(enemy.model,enemy,target.model,target,this.lastStepDt);
      // 602dc0 advances the target loop when this slot fails the BON sweep.
      if(!contact&&!special?.forceContact)continue;
      const count=(enemy.npcContactCounts.get(target.id)??0)+1;
      enemy.npcContactCounts.set(target.id,count);
      const light=[7,8,9].includes(enemy.group)&&count<6;
      const earlyFinisher=enemy.group===40&&nativeEnemyFinisher40UsesFlinch(enemy.model.motion,clipFrame(enemy.model,enemy));
      const fields=enemy.definition.fields,targetFields=target.definition.fields;
      const usesMinimum=[7,8,9,40].includes(enemy.group);
      const isMercAttacker=enemy.id>=128||enemy.isBaseMercenary;
      const source=isMercAttacker?(usesMinimum?enemy.attackMin:enemy.attackMax):enemy.definition.damageColumns[usesMinimum?0:1];
      let base=special?Math.imul(source,special.damageMultiplier):Math.trunc(Math.trunc(enemy.group===40?source/5:source)*
        (isMercAttacker?this.damageScales.outgoing:this.damageScales.incoming));
      if(Number(targetFields[7]))base=Math.trunc(base*Number(fields[12])/1000);
      if(Number(fields[7]))base=Math.trunc(base*(1-Number(targetFields[13])/1000));
      const damage=nativeDamage(base,this.random);
      const towardAttacker=(heading+4)&7;
      const impact=special?.impact??Number(fields[49]);
      const guarded=impact!==3&&!special?.forceContact&&target.group===28&&[0,1,7].includes((facing-towardAttacker+8)%8);
      const targetGeneration=target.reborn??0,sourceGeneration=enemy.reborn??0;
      const sameActors=()=>(target.reborn??0)===targetGeneration&&(enemy.reborn??0)===sourceGeneration;
      if(guarded&&damage<target.hp){
        enemy.hits.add(target.id);
        // C3E rewinds the guard and sets its pushback flag at receive.
        const packet=nativeNpcGuardPacket(this.localPlayerSlot,target,facing,this.npcRecoilBase(target));
        if(enemy.team===3||target.team===3)this.queueMatchPacket(packet,target);
        this.npcMeleeReceives.push(()=>{
          if(!sameActors()||!this.receiveNpcGuardPushback(target))return;
          this.record({type:'enemy-npc-contact',id:enemy.id,targetId:target.id,group:enemy.group,damage:0,guarded:true,opcode:0xc3e,packet:[...packet]});
        });
      }else{
        const airborne=[4,5,6,11,12,13].includes(target.group);
        if(!guarded&&light&&airborne){enemy.plan=0;enemy.comboStage=0;}
        if(!guarded&&light&&!airborne&&target.group!==30){
          if(enemy.npcContactActions.get(target.id)===enemy.group)continue;
          enemy.npcContactActions.set(target.id,enemy.group);
        }
        if(!guarded&&!earlyFinisher&&this.enemyAirFollowupIntoNpc(enemy))return;
        const recoil=target.group===30?17:(!guarded&&(earlyFinisher||light&&!airborne&&damage<target.hp))?
          (nativeRandMod(this.random,2)!==0?15:16):([17,18,19,18,18,target.id>=128?19:26,19][impact]??17);
        if(impact===4&&recoil===18)this.npcMeleeReceives.push(()=>{if(sameActors())this.requestEnemyRecovery(target);});
        if(!guarded&&recoil>=17&&target.group!==30){enemy.plan=0;enemy.comboStage=0;}
        if((recoil===15||recoil===16)&&damage>=target.hp){
          const packet=this.requestMonsterBulletRecoil(target,damage,towardAttacker);
          if(enemy.team===3||target.team===3)this.queueMatchPacket(packet,target);
          this.npcMeleeReceives.push(()=>{if(sameActors())this.receiveMonsterBulletRecoil(packet,'enemy-npc-contact',
            this.authorityMode==='server'&&(enemy.team===3||this.rule===3)?enemy.ownerSlot:null,enemy.id);});
        }else{
          const sourceFrame=clipFrame(enemy.model,enemy)-enemy.model.motion.groups[enemy.group].first;
          const packet=nativeNpcMeleePacket({slot:[17,18].includes(recoil)?enemy.id:this.localPlayerSlot,source:enemy.id,target,reaction:recoil,
            heading:towardAttacker,damage,sourceFrame,auxiliary:this.npcRecoilBase(target)});
          if(enemy.team===3||target.team===3)this.queueMatchPacket(packet,target,enemy);
          this.npcMeleeReceives.push(()=>{if(sameActors())this.receiveNpcMelee(packet);});
        }
      }
      enemy.hit=true;
    }
  }
  enemyAirFollowupIntoNpc(enemy){
    const pending=this.enemyAirFollowup(enemy);
    if(!pending)return false;
    enemy.pendingAirFollowup=pending;
    return true;
  }
  mercenaryCanFollowOwner(enemy){
    // 616d20 scans hostile slots before checking the team-3 owner leash.
    const fields=enemy.definition.fields;
    if(Number(fields[67]))return false;
    const upper=Number(fields[26]),lower=Number(fields[27]),range=Math.fround(Number(fields[23])**2);
    const [,ownY]=npcDisplayOffset(enemy);
    const hostileNearby=this.enemies.some(other=>{
      if(other===enemy||!other.active||other.hp<=0||(other.team??0)===(enemy.team??0)||other.group===22||
         other.protectionActive||other.definition.combat.damageImmunity||isMercenaryUnreachableObject(other))return false;
      const dy=other.y-enemy.y;
      const [,displayY]=npcDisplayOffset(other);
      const displayedDifference=dy+displayY-ownY;
      return (!upper||displayedDifference<=upper)&&(!lower||displayedDifference>=-lower)&&
        Math.fround((other.x-enemy.x)**2+dy**2+(other.z-enemy.z)**2)<range;
    });
    const owner=this.authorityMode==='server'
      ?this.allCombatPlayers().find(p=>p.slot===enemy.ownerSlot&&!p.dead)
      :this.player;
    return !hostileNearby&&Boolean(owner)&&Math.fround((owner.x-enemy.x)**2+(owner.y-enemy.y)**2+(owner.z-enemy.z)**2)>16384;
  }
  issueBaseCommand(command){
    if(this.rule!==3||this.dead||this.terminalConfirmed||(command!==2&&command!==3))return false;
    this.queueMatchPacket(encodeBaseCommandPacket({slot:this.localPlayerSlot,command}));
    this.applyBaseCommand(this.localPlayerSlot,command);
    return true;
  }
  applyBaseCommand(slot,command){
    if(!Number.isInteger(slot)||slot<0||slot>7||(command!==2&&command!==3))return;
    this.baseCommands[slot]=command;
    const issuer=this.authorityMode==='server'
      ?this.allCombatPlayers().find(p=>p.slot===slot)
      :null;
    const issuerPos=issuer?(issuer.position??0):(slot===this.localPlayerSlot?this.localPlayerPosition:(this.remotePlayers.get(slot)?.position??0));
    const issuerTeam=this.playerTeam(slot,issuerPos);
    if(this.rule===3&&issuerTeam===this.playerTeam(this.localPlayerSlot,this.localPlayerPosition)){
      this.basePlayerCommandTicks[slot]=0;
      this.baseNpcCommandTicks[slot]=0;
    }
    for(const enemy of this.enemies){
      if(enemy.id<128&&enemy.active&&!enemy.isBaseObjective&&enemy.ownerSlot===slot){
        // Native 0x56f644..0x56f6be: 0x0c46 updates +0xd58 ONLY for NPCs owned by packet slot (+0xd48 == slot).
        enemy.baseCommand=command;
      }
    }
    this.record({type:'base-command',slot,command});
  }
  nearestEnemyBaseObjective(enemy){
    // Native FUN_00562880: scans active living opposing Base objectives using
    // weighted vertical distance (2 * dy) and __ftol() integer truncation.
    let best=null,bestDist=0x7fffffff;
    for(const base of this.enemies){
      if(!base.isBaseObjective||!base.active||base.hp<=0||base.baseTeam===enemy.baseTeam)continue;
      const dx=base.x-enemy.x,dy=(base.y-enemy.y)*2,dz=base.z-enemy.z;
      const dist=Math.trunc(Math.hypot(dx,dy,dz));
      if(dist<bestDist){bestDist=dist;best=base;}
    }
    return best;
  }
  stepBaseAllyPlan(enemy,dt){
    // Native FUN_00563510 + FUN_00553a70 (case 0xd): Base mercenary G/B routing.
    if(enemy.isBaseObjective||enemy.stationary)return false;
    const sight=Math.fround(enemy.definition.combat.detectionRange),sightSq=Math.fround(sight*sight);
    const fields=enemy.definition.fields??[];
    const upMax=Number(fields[26])||0,downMax=Number(fields[27])||0;
    const inVertGate=dy=>(upMax===0||dy<=upMax)&&(downMax===0||dy>=-downMax);
    const canRanged=Number(fields[35])>0&&Boolean(enemy.model?.motion?.groups?.[45]?.length);
    const rangedMin=Number(fields[28])||0,rangedMax=Math.min(Number(fields[29])||0,sight);
    const moveGroup=(enemy.model.motion.groups[2]?.length??0)>1
      ?2:((enemy.model.motion.groups[1]?.length??0)>1?1:(enemy.model.motion.groups[2]?.length?2:1));
    const moveToward=goal=>{
      if(enemy.group!==moveGroup||enemy.state!=='chase')this.setAction(enemy,'chase',moveGroup);
      this.navigateEnemy(enemy,nativeEnemyLocomotionTravel(enemy.model.motion,moveGroup)*SETTINGS.updatesPerSecond*dt,goal);
      this.advanceEnemyIdleFrame(enemy,dt);
    };
    const engageNpc=goal=>{
      const dx=goal.x-enemy.x,dz=goal.z-enemy.z,dist=Math.hypot(dx,dz);
      if(canRanged&&dist>=rangedMin&&dist<=rangedMax){
        this.faceTarget(enemy,goal);
        this.setAction(enemy,'ranged-shot',45);
        return true;
      }
      const reach=enemy.definition.combat.meleeRange*enemy.scale+(goal.model?.motion?.radius??0)*goal.scale/2;
      if(dist<=reach){
        this.faceTarget(enemy,goal);
        this.setAction(enemy,'attack',7);
      }else{
        moveToward(goal);
      }
      return true;
    };
    let nearestPlayerSq=Infinity;
    for(const player of this.allCombatPlayers()){
      if(player.dead||player.hp<=0||player.group===22||this.playerTeam(player.slot,player.position)===enemy.baseTeam)continue;
      const dx=player.x-enemy.x,dy=player.y-enemy.y,dz=player.z-enemy.z;
      if(!inVertGate(dy))continue;
      const sq=Math.fround(dx*dx+dy*dy+dz*dz);
      if(sq<sightSq&&sq<nearestPlayerSq)nearestPlayerSq=sq;
    }
    let nearestHostileNpc=null,nearestHostileNpcSq=Infinity;
    for(const other of this.enemies){
      if(!other.active||other.hp<=0||other.group===22||other.id===enemy.id||other.isBaseObjective||other.baseTeam===enemy.baseTeam)continue;
      const dx=other.x-enemy.x,dy=other.y-enemy.y,dz=other.z-enemy.z;
      if(!inVertGate(dy))continue;
      const sq=Math.fround(dx*dx+dy*dy+dz*dz);
      if(sq<sightSq&&sq<nearestHostileNpcSq){nearestHostileNpcSq=sq;nearestHostileNpc=other;}
    }
    if(nearestPlayerSq<Infinity&&nearestPlayerSq<=nearestHostileNpcSq)return false;
    if(nearestHostileNpc)return engageNpc(nearestHostileNpc);
    if(enemy.baseCommand===3){
      const nearestBase=this.nearestEnemyBaseObjective(enemy);
      if(!nearestBase){
        if(enemy.group!==0)this.setAction(enemy,'idle',0);
        else this.advanceEnemyIdleFrame(enemy,dt);
        return true;
      }
      const owner=this.allCombatPlayers().find(p=>p.slot===enemy.ownerSlot&&!p.dead&&p.hp>0);
      if(!owner){
        enemy.baseCommand=1;
      }else{
        const dyOwner=owner.y-enemy.y;
        if(!inVertGate(dyOwner)){
          // 0x563510 lines 196-229: commander outside vertical gate transitions 3 -> 1.
          enemy.baseCommand=1;
        }else{
          const npcBaseSq=Math.fround((nearestBase.x-enemy.x)**2+(nearestBase.y-enemy.y)**2+(nearestBase.z-enemy.z)**2);
          const ownerBaseSq=Math.fround((nearestBase.x-owner.x)**2+(nearestBase.y-owner.y)**2+(nearestBase.z-owner.z)**2);
          const ownerDistSq=Math.fround((owner.x-enemy.x)**2+dyOwner*dyOwner+(owner.z-enemy.z)**2);
          // 0x563510 lines 201-221: already closer to enemy base than commander OR within 128u 3D of commander -> 1.
          if(npcBaseSq<ownerBaseSq||ownerDistSq<=16384){
            enemy.baseCommand=1;
          }else{
            moveToward(owner);
            return true;
          }
        }
      }
    }
    if(enemy.baseCommand===2){
      const dx=(enemy.baseX??enemy.x)-enemy.x,dz=(enemy.baseZ??enemy.z)-enemy.z;
      if(Math.fround(dx*dx+dz*dz)<=16384){
        // 0x563510 lines 171-176: restore spawn facing (0x60c300) and idle at home.
        if(Number.isFinite(enemy.baseFacing))enemy.facing=enemy.baseFacing;
        if(enemy.group!==0)this.setAction(enemy,'idle',0);
        else this.advanceEnemyIdleFrame(enemy,dt);
      }else{
        moveToward({x:enemy.baseX??enemy.x,y:enemy.baseY??enemy.y,z:enemy.baseZ??enemy.z});
      }
      return true;
    }
    if(enemy.baseCommand===1){
      const best=this.nearestEnemyBaseObjective(enemy);
      if(!best){
        if(enemy.group!==0)this.setAction(enemy,'idle',0);
        else this.advanceEnemyIdleFrame(enemy,dt);
        return true;
      }
      return engageNpc(best);
    }
    return false;
  }
  stepMercenaryPlan(enemy,target,dt){
    const fields=enemy.definition.fields;
    const aim=this.enemyPlanTarget(enemy);
    const distance=aim?Math.fround(Math.hypot(aim.x-enemy.x,aim.z-enemy.z)):Infinity;
    const walkRange=Number(fields[25]),pursuitRange=Number(fields[24]);
    const eligible=aim&&enemy.planTarget>=8&&aim.hp>0&&!aim.protectionActive&&
      ![17,18,19,20,21,22,23,24,26].includes(aim.group);
    const stop=()=>{
      enemy.plan=0;enemy.planTarget=-1;enemy.fleeing=false;
      if(enemy.group===2)this.setAction(enemy,'brake-idle',3);
      else if(enemy.group!==0)this.setAction(enemy,'idle',0);
    };
    const move=(group,actor,state='chase')=>{
      if(enemy.group!==group||enemy.state!==state)this.setAction(enemy,state,group);
      this.navigateEnemy(enemy,nativeEnemyLocomotionTravel(enemy.model.motion,group)*SETTINGS.updatesPerSecond*dt,actor);
    };
    const select=(actor,plan)=>{
      const slot=actor===this.player?this.localPlayerSlot:Number.isInteger(actor?.id)?actor.id+8:Number.isInteger(actor?.slot)?actor.slot:-1;
      if(actor)this.faceTarget(enemy,actor);
      const position=[enemy.x,enemy.y,enemy.z],facing=enemy.facing;
      enemy.planTarget=slot;
      enemy.plan=plan;
      this.npcMeleeReceives.push(()=>{
        if(!enemy.active||enemy.hp<=0)return;
        this.receiveEnemyTarget(enemy,slot,position,facing,plan===10);
        this.record({type:'mercenary-target',id:enemy.id,slot,plan:enemy.plan,opcode:0xc36});
      });
    };
    switch(enemy.plan){
    case 0:
      if(this.tryEnemyGuard(enemy))break;
      if(this.mercenaryCanFollowOwner(enemy)){enemy.plan=13;break;}
      if(!target){stop();break;}
      enemy.fleeing=nativeRandMod(this.random,100)<Number(fields[50]);
      select(target,enemy.fleeing?10:1);
      break;
    case 1:
      this.chooseEnemyJumpPlan(enemy,aim);
      break;
    case 2:
      if(!eligible){stop();break;}
      if(enemy.group===3){this.setAction(enemy,'idle',0);break;}
      if(this.tryEnemyRangedPlan(enemy,distance,aim)){
        if(enemy.state!=='idle')enemy.plan=enemy.group===45?0:12;
        break;
      }
      if(distance>=pursuitRange){stop();break;}
      if(distance<walkRange){enemy.plan=3;break;}
      enemy.plan=4;
      enemy.runPlan=nativeRandMod(this.random,100)<Number(fields[39])?0:
        nativeRandMod(this.random,100)<Number(fields[34])?2:1;
      if(enemy.runPlan===2){
        const half=Math.trunc((enemy.model.motion.groups[13]?.length??0)/2);
        enemy.planJumpDelay=half?nativeRandMod(this.random,half):0;
      }
      break;
    case 3:
      if(target!==aim){select(target,1);break;}
      if(enemy.group===2){this.setAction(enemy,'brake',3);break;}
      if(enemy.group===1&&this.tryEnemyGuard(enemy)){enemy.plan=0;break;}
      if(!aim){stop();break;}
      move(1,aim);
      enemy.plan=distance<Number(fields[30])*enemy.scale+aim.model.motion.radius*aim.scale/2?11:2;
      break;
    case 4:
      if(target!==aim){select(target,1);break;}
      if(!aim){stop();break;}
      move(2,aim);
      enemy.plan=distance>=walkRange||enemy.runPlan?5:3;
      break;
    case 5:
      if(!eligible){stop();break;}
      if(this.tryEnemyRangedPlan(enemy,distance,aim)){
        if(enemy.state!=='idle')enemy.plan=enemy.group===45?0:12;
        break;
      }
      if(distance>=pursuitRange){stop();break;}
      enemy.plan=distance<Number(fields[32])?
        (enemy.runPlan===2?8:enemy.runPlan===1&&distance<Number(fields[31])&&nativeEnemyGroupHasSlide(enemy.model.motion,14)?9:4):4;
      move(2,aim);
      break;
    case 6:
    case 7:
    case 8:
      if(!aim){stop();break;}
      this.faceTarget(enemy,aim);
      if(!this.startJump(enemy,distance,enemy.plan-2,enemy.planJumpDelay))stop();
      break;
    case 9:
    case 11:
      if(!aim||enemy.plan===9&&enemy.group!==2){stop();break;}
      this.faceTarget(enemy,aim);
      if(enemy.plan===9||!this.tryEnemyAirCounter(enemy,aim))this.setAction(enemy,'attack',enemy.plan===9?14:7);
      break;
    case 10:
      if(!aim||nativeEnemyFleeEnded(distance,pursuitRange,enemy.navigationBlocked)){stop();break;}
      move(2,aim,'flee');
      break;
    case 13: {
      const owner=this.authorityMode==='server'
        ?(this.allCombatPlayers().find(p=>p.slot===enemy.ownerSlot&&!p.dead)??null)
        :this.player;
      const ownerSlot=this.authorityMode==='server'
        ?(Number.isInteger(owner?.slot)?owner.slot:enemy.ownerSlot)
        :this.localPlayerSlot;
      if(!owner||!this.mercenaryCanFollowOwner(enemy)){stop();break;}
      if(enemy.planTarget!==ownerSlot){select(owner,13);this.setAction(enemy,'chase',2);break;}
      move(2,owner);
      break;
    }
    }
    if(ENEMY_LOOPING_GROUPS.has(enemy.group))this.advanceEnemyIdleFrame(enemy,dt);
    else enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
  }
  finishEnemyFlight(enemy,flight){
    enemy.flight=null;
    if(!['jump','air-attack'].includes(enemy.state))return;
    if(flight.entry==='obstacle'){
      const resumeState=flight.resumeState??(flight.fleeing||enemy.fleeing?'flee':flight.resumeGroup===47?'ranged-align':'chase');
      // 5f3630's walking/aligning approach retains 5 until complete then resumes;
      // running/fleeing approach retains 6 and resumes group 2 / runPlan.
      this.setAction(enemy,resumeState,flight.resumeGroup);enemy.runPlan=flight.resumePlan;
    }else{
      this.setAction(enemy,'idle',0);
      if(enemy.team===3&&[6,7,8].includes(enemy.plan))enemy.plan=0;
    }
  }
  probeEnemyReactionStep(enemy,direction,distance){
    const [dx,dz]=DIRECTIONS[direction],radius=enemy.model.motion.radius*enemy.scale/2;
    const proposal={x:enemy.x+dx*distance,z:enemy.z+dz*distance};
    if(Number(enemy.definition.fields?.[67])||this.world.monsterInitialFloor&&this.finalEnemyLosesFloor(enemy,proposal))return {blocked:'terrain'};
    if(enemy.group===41&&!enemy.supported&&this.world.monsterValPreflight?.(enemy.x,enemy.y,enemy.z,proposal.x,proposal.z))return {blocked:'terrain'};
    const bounds=this.world.getSectorBounds?.();
    if(bounds&&!nativeEnemyInsideBounds(proposal,radius,bounds))return {blocked:'terrain'};
    const blocked=this.probeEnemyBodies(enemy,proposal);
    if(blocked)return {blocked};
    if(this.world.monsterMapContact?.(proposal.x,proposal.z,enemy.y,radius))return {blocked:'terrain'};
    let ground=enemy.recoil?.groundY??enemy.flight?.groundY??enemy.y;
    if(this.world.monsterInitialFloor)return {...proposal,ground};
    const count=Math.max(1,Math.ceil(Math.abs(distance)/10));
    for(let i=1;i<=count;i++){
      const x=enemy.x+dx*distance*i/count,z=enemy.z+dz*distance*i/count;
      const floor=this.enemyGround(enemy,x,z,ground);
      if(!Number.isFinite(floor)||Math.abs(floor-ground)>SETTINGS.stepHeight)return {blocked:'floor'};
      if(this.world.blocked(x,z,enemy.y,radius))return {blocked:'terrain'};
      ground=floor;
    }
    return {...proposal,ground};
  }
  stepEnemyReactionMotion(enemy,dt){
    const tick=Math.floor((enemy.frameTime+1e-9)*SETTINGS.updatesPerSecond);
    const travel=nativeEnemyReactiveTravel(enemy.model.motion,enemy.group,tick);
    if(travel===0)return {zero:true};
    const direction=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
    const step=this.probeEnemyReactionStep(enemy,direction,Math.max(-12,Math.min(12,travel*0.4))*SETTINGS.updatesPerSecond*dt);
    if(!step.blocked){
      enemy.x=step.x;enemy.z=step.z;
      if(enemy.recoil)enemy.recoil.groundY=step.ground;
      else if(enemy.flight)enemy.flight.groundY=step.ground;
      else enemy.y=step.ground;
    }
    return step;
  }
  stepEnemySlideMotion(enemy,dt){
    const tick=Math.floor((enemy.frameTime+1e-9)*SETTINGS.updatesPerSecond);
    const distance=nativeEnemySlideTravel(enemy.model.motion,enemy.group,tick)*SETTINGS.updatesPerSecond*dt;
    const direction=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
    const step=enemy.group>=31?this.probeEnemyReactionStep(enemy,direction,distance):this.probeEnemyStep(enemy,direction,distance);
    this.applyEnemyStep(enemy,step);
    return step;
  }
  startJump(enemy,distance,group=distance<enemy.definition.combat.meleeRange*enemy.scale?4:5,attackAt){
    const attack=enemy.model.motion.groups[group+7];
    if(!enemy.model.motion.groups[group]?.length||!attack?.length)return false;
    // Native396 selects a delay in the first half of the jump-attack clip.
    enemy.flight={group,age:0,groundY:enemy.y,baseY:enemy.y,attackAt:attackAt??Math.floor(this.random()*Math.floor(attack.length/2)),
      targetSlot:enemy.team===3?enemy.planTarget:enemy.engaged?this.localPlayerSlot:-1};
    this.setAction(enemy,'jump',group);
    this.record({type:'enemy-jump',id:enemy.id,group});return true;
  }
  stepFlight(enemy,dt){
    const flight=enemy.flight;if(!flight)return;
    if(enemy.group===41){
      this.stepEnemyDive(enemy,flight,dt);
      return;
    }
    const previousY=enemy.y;
    flight.age+=dt;
    const clip=enemy.model.motion.groups[flight.group],tick=Math.floor((flight.age+1e-9)*SETTINGS.updatesPerSecond);
    const discrete=Math.abs(dt*SETTINGS.updatesPerSecond-1)<1e-6;
    const proposedY=flight.baseY+(discrete
      ?enemy.model.motion.frameMovementParameters[clip.first+Math.min(tick,clip.length-1)]
      :authoredCurveValue(enemy.model.motion,flight.group,flight.age));
    const landing=this.world.monsterLanding?.(enemy.x,enemy.z,previousY,proposedY,enemy.model.motion.radius*enemy.scale/2+5);
    if(landing!=null){
      enemy.y=enemy.baseY=landing;enemy.fallSpeed=0;
      this.finalizeEnemyMapContact(enemy);this.finishEnemyFlight(enemy,flight);
      this.record({type:'enemy-landed',id:enemy.id,support:'map-volume',y:landing});return;
    }
    if(tick>=clip.length){
      if(!this.world.monsterInitialFloor)enemy.y=flight.groundY;
      this.finishEnemyFlight(enemy,flight);
      this.record({type:'enemy-landed',id:enemy.id});return;
    }
    // Native485: jump4/11 uses the group4 height curve,5/12 group5,6/13 group6.
    // Switching to the attack clip must not restart that independent clock.
    enemy.y=this.world.monsterInitialFloor?Math.fround(proposedY):Math.max(flight.groundY,proposedY);
    this.finalizeEnemyMapContact(enemy);
  }
  stepEnemyDive(enemy,flight,dt){
    //5fce90 attempts fixed travel before5fec40 subtracts the descent step.
    const travel=Math.fround(20*SETTINGS.updatesPerSecond*dt);
    const direction=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
    const step=this.probeEnemyReactionStep(enemy,direction,travel);
    this.applyEnemyStep(enemy,step);
    const y=Math.fround(enemy.y-travel);
    const landing=this.world.monsterLanding?.(enemy.x,enemy.z,enemy.y,y,enemy.model.motion.radius*enemy.scale/2+5);
    if(landing!=null){enemy.y=landing;flight.groundY=landing;}
    else if(y<(this.world.monsterInitialFloor?0:flight.groundY)){
      enemy.y=this.world.monsterInitialFloor?0:flight.groundY;enemy.engaged=false;
      this.finishEnemyFlight(enemy,flight);this.record({type:'enemy-landed',id:enemy.id});
    }else enemy.y=y;
    this.finalizeEnemyMapContact(enemy);
  }
  hurtEnemy(enemy,damage,critical=false,fieldGunHeading=null){
    if(this.debugCheats.oneHitKill&&enemy.hp>0)damage=Math.max(damage,enemy.hp);
    // C43 sets manager +0xc; 5ef680 clears it after the NPC pass.
    if(fieldGunHeading===null&&enemy.id<128)this.enemyExpandedTargetRadius=true;
    const recent=nativeEnemyRecentAttackerCount(enemy.recentHitTimes,Math.floor(this.time*1000+1e-6));
    if(fieldGunHeading===null&&nativeEnemyDeferredRecoveryRequested(this.player.group,enemy.group,recent,this.player.group===35))this.requestEnemyRecovery(enemy);
    const airborne=[4,5,6,11,12,13].includes(enemy.group),baseY=enemy.recoil?.baseY??enemy.flight?.baseY??enemy.y,groundY=enemy.recoil?.groundY??enemy.flight?.groundY??enemy.y;
    if(enemy.fleeing){enemy.engaged=false;enemy.navigationBlocked=false;}
    const lifeBefore=enemy.hp;
    enemy.hp=Math.max(0,enemy.hp-damage);enemy.flash=.12;this.damageDealt+=damage;
    // C43 local attacker credit: float damage/15, then script column 7 weight.
    const creditWeight=Number(enemy.definition.fields[7])!==0?1.5:.25;
    this.hitCredit=Math.fround(this.hitCredit+Math.fround(Math.fround(damage/15)*creditWeight));
    this.gainTransformHit('outgoing');
    // REA379: ordinary nonlethal ground punches7..9 and Guard-Crush 34 choose15/16 equally.
    // Airborne targets and lethal light hits select17. `critical` requests the
    // recovered critical19 reaction; stronger normal hits use17, transformed
    // hits use18. Nonlethal grounded7..9/34 still flinch in either form.
    const fieldGunHit=fieldGunHeading!==null;
    // 5d3808 sends 15. The 5d8550 action dispatcher promotes to 17 only
    // when the damage exceeds the pre-hit life.
    const flinch=fieldGunHit?damage<=lifeBefore:!critical&&[7,8,9,34].includes(this.player.group)&&!airborne&&enemy.hp>0;
    const group=flinch?(fieldGunHit||nativeRandMod(this.random,2)!==0?15:16):critical?19:!fieldGunHit&&this.transformed?18:17;
    if(!fieldGunHit&&this.player.group===34&&!airborne)this.record({type:'guard-crush',id:enemy.id,x:this.player.x,y:this.player.y,z:this.player.z});
    if(this.multiplayerEnabled&&!fieldGunHit){
      if(this.player.group===34&&!airborne)this.queueMatchPacket(encodePlayerCombatLabelPacket({slot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,labelCode:10}));
      else if(critical)this.queueMatchPacket(encodePlayerCombatLabelPacket({slot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,labelCode:3}));
    }
    // Native Sector hit receiver increments NPC+510[packet attacker] only
    // for15/16, before6003f0 scans the counters. Idle/action changes retain it.
    if(flinch)this.recordEnemyLightHit(enemy);
    // Native396:15/16 complete into idle;17..19 -> down20 -> get-up21,
    // or death22 with zero HP. Light flinch must not impose down/get-up immunity.
    if(enemy.hp===0&&[17,18,19,26].includes(group))enemy.lethalRecoilApplied=true;
    const radial=!fieldGunHit&&[57,58,59,60].includes(this.player.group)?nativeFacingDirection(this.player.x-enemy.x,this.player.z-enemy.z):-1;
    const hit=fieldGunHeading!==null?(fieldGunHeading+4)%8:radial!==-1?radial:(nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing))+4)%8;
    if(enemy.isBaseObjective){
      if(enemy.hp===0)this.setAction(enemy,'dying',17);
      enemy.push=null;enemy.flight=null;enemy.recoil=null;
    }else{
      this.setAction(enemy,enemy.hp===0?'dying':flinch?'flinch':'hurt',group);
      // REA773/379: Ion-Wave 57..60 computes radial NPC->player facing; other hits reverse attacker heading.
      if(!enemy.fixedGate&&!enemy.fixedFacing)enemy.facing=DIRECTION_ANGLES[hit];
      enemy.push=DIRECTIONS[hit].map(v=>-v);
      if(flinch){
        // Native379 copies player5ec to NPC A88. Hit-facing5d9670 returns
        // (attacker direction+4)%8;658 applies the signed BON float along that
        // facing. Negative floats move backwards, away along the attack heading.
        enemy.flinchSlide=!fieldGunHit&&this.player.actionDirection.some(v=>v!==0);
        enemy.flinchDirection=hit;enemy.flinchSlideLogged=false;
      }
    }
    this.record({type:'enemy-hit',id:enemy.id,damage,hp:enemy.hp,reaction:group,critical:!!critical,directional:flinch?enemy.flinchSlide:undefined,x:enemy.x,y:enemy.y,z:enemy.z});
    // Native600 resets counter284;485 replaces jump height with the reaction
    // curve relative to stored base2c4, not the height of the airborne body.
    // REA592 transmits the existing stored base;600 applies that base and resets
    // counter284. A repeated hit must not use the body's raised current Y.
    if(!enemy.isBaseObjective){
      enemy.recoil=flinch?null:{baseY,groundY};
      enemy.flight=null;
      enemy.jumpDecision=true;
    }
    if(this.multiplayerEnabled&&enemy.id<128){
      const pose=this.playerPose;
      const clipFirst=this.playerModel?.motion?.groups?.[pose?.group]?.first;
      const playerFrame=!fieldGunHit&&Number.isInteger(clipFirst)?Math.max(0,clipFrame(this.playerModel,pose)-clipFirst):0;
      this.queueMatchPacket(nativeMonsterBulletRecoilPacket({
        slot:this.localPlayerSlot,targetId:enemy.id,heading:hit,damage,
        position:[enemy.x,enemy.y,enemy.z],auxiliary:this.npcRecoilBase(enemy),
        parameter:enemy.recoilParameter??0,playerFrame,reaction:group,slide:Boolean(flinch&&enemy.flinchSlide),
      }),enemy);
    }
    if(enemy.hp===0){this.reportNpcDefeat(enemy);this.record({type:enemy.isObject?'object-destroyed':'enemy-died',id:enemy.id});}
  }
  strikeEnemy(enemy){
    const group=this.player.group;
    const attacker=nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing),false);
    const defender=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing),false);
    const npcToPlayer=nativeFacingDirection(this.player.x-enemy.x,this.player.z-enemy.z,false);
    if(nativeEnemyBlocksPlayerStrike(enemy.group,defender,group,attacker,npcToPlayer)){
      const chance=enemy.definition.combat.guardCounterChance??Number(enemy.definition.fields?.[48]??0);
      if(enemy.model.motion.groups[37]?.length&&nativeEnemyGuardCounterRoll(chance,this.random)){
        // 5d5790 selects37 instead of46 and does not latch player+7ac.
        // Keep facing and target ledger;37 is a finite D2 attack, not a combo.
        this.playerHits.delete(enemy.id);
        this.setAction(enemy,'attack',37);
        if(this.multiplayerEnabled&&enemy.id<128&&enemy.ownerSlot!==this.localPlayerSlot)this.queueNpcPose(enemy);
        this.record({type:'enemy-guard-counter',id:enemy.id,group:37,attackerGroup:group,x:enemy.x,y:enemy.y,z:enemy.z});
        return;
      }
      // Native5d5790/5df370 (0xc3e): zero damage and no transform gain, assert
      // pushback712ac, rewind clip tick274=0 and replay BON28 guard-spark effect.
      this.receiveNpcGuardPushback(enemy);
      if(this.multiplayerEnabled&&enemy.id<128){
        this.queueMatchPacket(nativeNpcGuardPacket(this.localPlayerSlot,enemy,defender<0?0:defender,this.npcRecoilBase(enemy)),enemy);
      }
      this.record({type:'enemy-guard-block',id:enemy.id,group:enemy.group,attackerGroup:group,x:enemy.x,y:enemy.y,z:enemy.z});
      return;
    }
    this.onMeleeSound?.(this.playerModel,this.player);
    this.onPlayerMeleeEffect?.(this.playerModel,this.player);
    // 0x5d5f06..0x5d5fb7: skill actions 0x39..0x43 x1.5 (ftol), II another x1.5,
    // BEFORE damageScales.outgoing and BEFORE _rand() jitter.
    const unscaledBase=nativeSectorAttackBase(this.character,group,enemy.definition,{transformed:this.transformed,scale:1});
    const skillBase=nativeActiveSkillDamage(unscaledBase,group,this.player.activeSkillFlags);
    const base=Math.trunc(skillBase*Math.fround(this.damageScales.outgoing));
    let damage=nativeDamage(base,this.random);
    // REA763/764: normal combo finisher10 rolls per1000 after damage jitter.
    // REA767 recovers1.5f, then ftol truncation. Other ordinary actions do not
    // roll. Counter33 also rolls, with a doubled chance only for passive tier2.
    // Transformed hits do not roll either normal-body critical branch.
    const chance=group===33?nativeCounterCriticalChance(this.character.criticalChance??0,this.player.counterGuardAbility):this.character.criticalChance??0;
    const critical=!this.transformed&&[10,33].includes(group)&&nativeRandMod(this.random,1000)<chance;
    if(critical)damage=Math.trunc(damage*1.5);
    this.hurtEnemy(enemy,damage,critical);
  }
  canStrikeEnemy(enemy){
    const stats=enemy.definition.combat;
    // REA777/778/1156: field60 rejects1, death22 is untargetable, and5ef680
    // asserts NPC+18 during anti-air39 so5d5790 skips player strikes.
    if(enemy.team===3||!enemy.active||enemy.hp<=0||enemy.protectionActive||stats.damageImmunity===1||[22,39].includes(enemy.group))return false;
    if(this.isFriendlyBaseActor(enemy))return false;
    if(!stats.hitDuringRecovery&&[17,18,19,20,21].includes(enemy.group))return false;
    const attacker=nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing));
    const defender=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
    const relative=(defender-attacker+8)%8;
    return !stats.hitImmunityDirections?.[HIT_IMMUNITY_OFFSETS.indexOf(relative)];
  }
  isPvpRule(){
    return this.rule===0||this.rule===1||this.rule===3;
  }
  actorBaseTeam(actor){
    if(this.rule!==3||!actor)return 0;
    return actor.baseTeam||actor.team||0;
  }
  isFriendlyBaseActor(actor,playerSlot=this.localPlayerSlot,playerPosition=this.localPlayerPosition){
    const team=this.actorBaseTeam(actor);
    return Boolean(team&&team===this.playerTeam(playerSlot,playerPosition));
  }
  playerTeam(slot,position=0){
    if(this.rule===0)return (slot|0)+1;
    if(this.rule===1||this.rule===3)return (position&1)?2:1;
    return 0;
  }
  canStrikeRemotePlayer(remote){
    if(!this.isPvpRule()||!remote||remote.dead||remote.confirmedDown||remote.hp<=0)return false;
    if(this.time+1e-9<(remote.protectionUntil??0))return false;
    // FUN_0048a530:93-104 excludes recoil (17..19, 26, 41), knockdown/getup/death (20..22), transform (23..24), and evade (36).
    if([17,18,19,20,21,22,23,24,26,36,41].includes(remote.group))return false;
    return this.playerTeam(this.localPlayerSlot,this.localPlayerPosition)!==this.playerTeam(remote.slot,remote.position??0);
  }
  isRemotePlayerGuarding(remote){
    if(![28,31].includes(remote.group))return false;
    const radial=[57,58,59,60].includes(this.player.group)
      ?nativeFacingDirection(this.player.x-remote.x,this.player.z-remote.z):-1;
    const hit=radial>=0?radial:(nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing))+4)%8;
    const guard=nativeFacingDirection(-Math.sin(remote.facing),-Math.cos(remote.facing));
    return guard===hit||guard===(hit+7)%8||guard===(hit+1)%8;
  }
  teamScores(){
    let team1Kills=0,team2Kills=0;
    const localTeam=this.playerTeam(this.localPlayerSlot,this.localPlayerPosition);
    if(localTeam===1)team1Kills+=this.slotKills[this.localPlayerSlot]??0;
    else if(localTeam===2)team2Kills+=this.slotKills[this.localPlayerSlot]??0;
    for(const remote of this.remotePlayers.values()){
      const team=this.playerTeam(remote.slot,remote.position??0);
      if(team===1)team1Kills+=this.slotKills[remote.slot]??0;
      else if(team===2)team2Kills+=this.slotKills[remote.slot]??0;
    }
    const bases=this.enemies.filter(e=>e.isBaseObjective).map(e=>({id:e.id,team:e.baseTeam,hp:e.hp,maxHp:e.maxHp}));
    return {slotKills:[...this.slotKills],team1Kills,team2Kills,bases};
  }
  strikeRemotePlayer(remote){
    const p=this.player,group=p.group;
    const attackerDir=nativeFacingDirection(-Math.sin(p.facing),-Math.cos(p.facing),false);
    const radial=[57,58,59,60].includes(group)?nativeFacingDirection(remote.x-p.x,remote.z-p.z):-1;
    const attackHeading=radial>=0?radial:attackerDir<0?0:attackerDir;
    const heading=(attackHeading+4)&7;
    const unscaledBase=nativeSectorAttackBase(this.character,group,{fields:Array(15).fill('0')},{transformed:this.transformed,scale:1});
    let skillBase=nativeActiveSkillDamage(unscaledBase,group,p.activeSkillFlags);
    // 48ad07..48ae94: player-vs-player form modifiers precede jitter.
    // Normal defenders resist transformed attackers with Play+60. A normal
    // attacker uses Play+64 against a transformed defender, then IDIV 3.
    if(this.transformed&&!remote.transformed)skillBase=Math.trunc(skillBase*(1000-(remote.transDefense??0))/1000);
    if(!this.transformed&&remote.transformed){
      const attack=this.character.transBotAttack??1000;
      const enhanced=p.activeSkillFlags&&(p.activeSkillFlags.ion===2||p.activeSkillFlags.rush===2||p.activeSkillFlags.upper===2);
      skillBase=Math.trunc(skillBase*(enhanced?1000+2*(attack-1000):attack)/1000);
    }
    if(remote.transformed)skillBase=Math.trunc(skillBase/3);
    const base=Math.trunc(skillBase*Math.fround(this.damageScales.outgoing));
    let damage=nativeDamage(base,this.random);
    const guardCrush=group===34;
    const wasGuarding=this.isRemotePlayerGuarding(remote);
    if(!guardCrush&&wasGuarding){
      if(remote.group===31&&!remote.transformed){
        this.armRemoteProtection(remote);
        remote.group=33;remote.frameTime=0;
      }else{
        const chip=Math.max(0,nativeGuardDamage(damage,remote.guardReduction??0));
        const wasAlive=remote.hp>0;
        remote.hp=Math.max(0,remote.hp-chip);
        remote.guardEffectPulse=(remote.guardEffectPulse??0)+1;
        if(wasAlive&&remote.hp===0){
          remote.dead=true;
          this.kills++;
          this.slotKills[this.localPlayerSlot]=(this.slotKills[this.localPlayerSlot]??0)+1;
        }
        this.playPlayerGuardImpact(this.remotePlayerModel(remote),remote,remote.slot);
        this.record({type:'pvp-guard-hit',targetSlot:remote.slot,damage:chip,rawDamage:damage,hp:remote.hp,x:remote.x,y:remote.y,z:remote.z});
      }
      this.queueMatchPacket(encodePlayerGuardHitPacket({
        slot:this.localPlayerSlot,attackerSlot:this.localPlayerSlot,targetSlot:remote.slot,
        position:[remote.x,remote.y,remote.z],velocity:[0,0,0],direction:heading,
        actionSerial:remote.actionSerial??0,damage,
      }));
      return;
    }
    const lightAttack=[7,8,9,34].includes(group);
    // 0x48a530:361-371 — non-light PvP melee rolls untransformed defender evade (per 1000).
    if(!lightAttack&&!remote.transformed&&nativeRandMod(this.random,1000)<(remote.evade??0)){
      this.applyRemoteReaction(remote,36,heading,null,{localInitiated:true});
      if(this.multiplayerEnabled){
        this.queueMatchPacket(encodePlayerCombatLabelPacket({slot:this.localPlayerSlot,targetSlot:remote.slot,labelCode:5}));
        this.queueMatchPacket(encodePlayerActionPacket({slot:this.localPlayerSlot,targetSlot:remote.slot,
          group:36,direction:heading,position:[remote.x,remote.y,remote.z],velocity:[0,0,0],actionSerial:remote.actionSerial??0}));
      }
      this.record({type:'remote-label',slot:remote.slot,labelCode:5});
      return;
    }
    this.onMeleeSound?.(this.playerModel,p);
    this.onPlayerMeleeEffect?.(this.playerModel,p);
    const chance=group===33?nativeCounterCriticalChance(this.character.criticalChance??0,p.counterGuardAbility):this.character.criticalChance??0;
    const critical=!this.transformed&&[10,33].includes(group)&&nativeRandMod(this.random,1000)<chance;
    if(critical)damage=Math.trunc(damage*1.5);
    if(this.debugCheats.oneHitKill)damage=Math.max(damage,remote.hp);
    const wasAlive=remote.hp>0;
    const nextHp=Math.max(0,remote.hp-Math.max(0,damage));
    remote.hp=nextHp;
    this.damageDealt+=Math.max(0,damage);
    this.gainTransformHit('outgoing');
    if(this.multiplayerEnabled){
      if(guardCrush&&wasGuarding)this.queueMatchPacket(encodePlayerCombatLabelPacket({slot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,labelCode:10}));
      else if(critical)this.queueMatchPacket(encodePlayerCombatLabelPacket({slot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,labelCode:3}));
    }
    const targetStunned=remote.group===30;
    const targetAirborne=AIR_HIT_GROUPS.includes(remote.group);
    let impactClass=1,slide=false;
    if(lightAttack){
      if(targetStunned){
        impactClass=2;
        this.pvpLightHitCounts.set(remote.slot,0);
      }else if(targetAirborne||nextHp===0){
        impactClass=this.transformed?2:1;
        this.pvpLightHitCounts.set(remote.slot,0);
      }else{
        slide=Boolean(p.actionDirection&&(p.actionDirection[0]!==0||p.actionDirection[1]!==0));
        const lightHits=this.pvpLightHitCounts.get(remote.slot)??0;
        if(lightHits<3){
          impactClass=0;
          this.pvpLightHitCounts.set(remote.slot,lightHits+1);
        }else{
          impactClass=1;
          slide=false;
          this.pvpLightHitCounts.set(remote.slot,0);
        }
      }
    }else{
      this.pvpLightHitCounts.set(remote.slot,0);
      impactClass=critical?3:this.transformed?2:1;
    }
    const reactionGroup=nativePlayerHitReactionGroup(impactClass,{
      passiveA8:remote.passiveA8,transformed:remote.transformed,
      randomBit:impactClass===0?nativeRandMod(this.random,2):0,
    });
    this.applyRemoteReaction(remote,reactionGroup,heading,null,{localInitiated:true,slide});
    if(wasAlive&&nextHp===0){
      this.kills++;
      this.slotKills[this.localPlayerSlot]=(this.slotKills[this.localPlayerSlot]??0)+1;
    }
    const sourceFirst=this.playerModel?.motion?.groups?.[p.group]?.first??0;
    this.queueMatchPacket(encodePlayerHitPacket({
      slot:this.localPlayerSlot,heading,sourceSlot:this.localPlayerSlot,targetSlot:remote.slot,
      position:[remote.x,remote.y,remote.z],velocity:[0,0,0],impactClass,
      sourceFrame:Math.max(0,clipFrame(this.playerModel,p)-sourceFirst),damage,targetHp:nextHp,slide,
      actionSerial:p.actionId??p.actionSerial??0,
    }));
    // 0x48a530:408-414: only Stun-Attack (group 35 / +0x8d0) emits deferred stun 0x0bd7.
    if(group===35&&nextHp>0&&!targetStunned){
      this.queueMatchPacket(encodePlayerActionPacket({slot:this.localPlayerSlot,group:30,targetSlot:remote.slot,
        direction:heading,position:[remote.x,remote.y,remote.z],velocity:[0,0,0],actionSerial:remote.actionSerial??0}));
    }
    this.record({type:'pvp-hit',targetSlot:remote.slot,damage,critical,hp:nextHp,impactClass,slide,x:remote.x,y:remote.y,z:remote.z});
  }
  isGuarding(enemy){
    if(![28,31].includes(this.player.group)||!this.player.grounded)return false;
    // Native703/704: compare defender direction with the reversed NPC attack
    // heading and its immediate neighbors, independently of actor positions.
    const hit=(nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing))+4)%8;
    const guard=nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing));
    return guard===hit||guard===(hit+7)%8||guard===(hit+1)%8;
  }
  gainTransformHit(route){
    // Native495d30 accepts only the local, not-yet-removed player. This solo
    // adapter represents removal with the existing completed death clip.
    if(!this.maxTransformGauge||this.defeatReady)return;
    this.transformGauge=nativeSectorTransformHitGain(this.transformGaugeContract,this.transformGauge,this.maxTransformGauge,this.transformGaugeContract.eventKinds[route]);
  }
  incomingDamage(enemy,overrides=null){
    const special=nativeEnemySpecial(enemy.definition,enemy.group);
    //604c70's special branch multiplies D2 by the decoded digit directly.
    //It joins common defense and jitter after the ordinary level-scale step.
    let base;
    if(enemy.isBaseMercenary){
      const usesMin=[7,8,9,40].includes(enemy.group);
      const src=usesMin?(enemy.attackMin??40):(enemy.attackMax??60);
      base=special?Math.imul(enemy.attackMax??60,special.damageMultiplier):(enemy.group===40?Math.trunc(src/5):src);
    }else{
      base=special?Math.imul(enemy.definition.damageColumns[1],special.damageMultiplier):nativeEnemyFinisherDamageBase(enemy.group,enemy.definition);
    }
    const scale=special?1:(overrides?.damageScales?.incoming??this.damageScales.incoming);
    const transformed=overrides?.transformed??this.transformed;
    const character=overrides?.character??overrides?.char??this.character;
    return nativeDamage(nativeSectorIncomingBase(base,enemy.definition,{transformed,scale,character}),this.random);
  }
  hurtPlayer(enemy,damage,receivedNpcHits=this.playerRecentNpcHits){
    if(this.isFriendlyBaseActor(enemy))return;
    if(this.debugCheats.infiniteHp){this.hp=this.maxHp;return;}
    const special=nativeEnemySpecial(enemy.definition,enemy.group);
    const specialBypass=special?.forceContact===true;
    if(this.recoveryProtected&&!specialBypass)return;
    const targetGroup=this.playerPose.group;
    // Native781 checks the evasion pose before contact geometry/counter gain.
    if(targetGroup===36&&!specialBypass){this.playerHitCounts.set(enemy.id,0);return;}
    // REA752/755 increments NPC+7e0[player] before guard/reaction selection.
    // It survives NPC action changes and completed light flinches.
    const hitCount=(this.playerHitCounts.get(enemy.id)??0)+1;
    this.playerHitCounts.set(enemy.id,hitCount);
    const impact=special?.impact??enemy.definition.combat.impactType;
    const front=this.isGuarding(enemy),bypass=impact===3||specialBypass;
    const lightBranch=[7,8,9].includes(enemy.group)&&hitCount<6;
    // Native710 compares current LIFE830 with unreduced damage. Equality is
    // a failed guard; no independent stamina pool or regeneration is present.
    if(front&&!bypass&&this.hp>damage){
      this.playerHitCounts.set(enemy.id,0);
      if(targetGroup===31&&!this.transformed){
        // 5e3ab2..5e3be9: a successful counter guard takes no chip, sets
        // protection178/time864 and selects33 without a normal impact pulse.
        this.blocks++;this.playerProtectionUntil=this.time+this.nativeProtectionDuration();
        this.player.cancelBufferedInput();this.player.guardImpactCounter=null;
        this.player.actionDirection=[0,0];this.player.setGroup(33);
        this.record({type:'counter-guard',id:enemy.id,rawDamage:damage,hp:this.hp,x:this.player.x,y:this.player.y,z:this.player.z});
        return 'guard';
      }
      const packetDamage=nativeGuardPacketDamage(damage,this.damageScales.incoming);
      const chip=nativeGuardDamage(packetDamage,this.character.guardReduction);
      this.hp-=chip;this.damageTaken+=chip;this.blocks++;this.guardEffectPulse++;
      this.player.beginGuardImpact();
      this.playPlayerGuardImpact(this.playerModel,this.playerPose);
      this.onEnemyMeleeEffect?.(enemy);
      if(this.multiplayerEnabled){
        const guardDir=nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing),false);
        this.queueMatchPacket(encodePlayerGuardHitPacket({
          slot:this.localPlayerSlot,attackerSlot:enemy.id,targetSlot:this.localPlayerSlot,
          position:[this.player.x,this.player.y,this.player.z],
          direction:guardDir<0?0:guardDir,actionSerial:this.player.actionId??0,
          damage:packetDamage,
        }));
      }
      this.record({type:'guard',id:enemy.id,damage:chip,rawDamage:damage,packetDamage,hp:this.hp,x:this.player.x,y:this.player.y,z:this.player.z});
      return 'guard';
    }
    // Native782 at605c6e: only the general reaction route rolls evasion.
    // First-five light hits and a front guard's own capacity-failure route do
    // not roll. Flagged special hits bypass this chance too.
    if(!this.transformed&&!(front&&!bypass)&&!lightBranch&&!specialBypass&&targetGroup!==30&&nativeRandMod(this.random,1000)<(this.character.evade??0)){
      this.playerHitCounts.set(enemy.id,0);
      this.setPlayerReaction(36,enemy);
      if(this.multiplayerEnabled){
        const evadeDir=nativeFacingDirection(-Math.sin(this.player.facing),-Math.cos(this.player.facing),false);
        this.queueMatchPacket(encodePlayerCombatLabelPacket({slot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,labelCode:5}));
        this.queueMatchPacket(encodePlayerActionPacket({
          slot:this.localPlayerSlot,group:36,direction:evadeDir<0?0:evadeDir,
          position:[this.player.x,this.player.y,this.player.z],
          velocity:[0,0,0],actionSerial:this.player.actionId??0,
          sourceSlot:enemy.id,targetSlot:this.localPlayerSlot,evadeVal:36,guardVal:0,
        }));
      }
      this.record({type:'player-evade',id:enemy.id,avoidedDamage:damage,hp:this.hp,hitCount,x:this.player.x,y:this.player.y,z:this.player.z});
      return;
    }
    const nowMs=Math.floor(this.time*1000+1e-6)>>>0;
    const generalReaction=!(front&&!bypass)&&!lightBranch&&targetGroup!==30;
    const recentAttackers=generalReaction?nativePlayerRecentNpcHitCount(receivedNpcHits,nowMs):0;
    const earlyFinisher=generalReaction&&enemy.group===40&&nativeEnemyFinisher40UsesFlinch(enemy.model.motion,clipFrame(enemy.model,enemy));
    const airFollowup=generalReaction?this.enemyAirFollowup(enemy):null;
    const lightFlinch=lightBranch&&this.hp>damage&&!AIR_HIT_GROUPS.includes(targetGroup)&&targetGroup!==30;
    if((!airFollowup&&!earlyFinisher&&!lightFlinch&&impact===4&&targetGroup!==30)||recentAttackers>1){
      //BD7 clears the recent hit history and arms920 before C44 is received.
      this.playerRecentNpcHits.clear();
      this.deferredRecoveryAction=30;
      this.record({type:'player-recovery-deferred',id:enemy.id,action:30,impact,recentAttackers});
    }
    if(airFollowup){
      enemy.pendingAirFollowup=airFollowup;
      this.record({type:'enemy-air-followup-request',id:enemy.id,group:5,targetSlot:airFollowup.targetSlot});
      return;
    }
    if(front)this.record({type:bypass?'guard-bypassed':'guard-break',id:enemy.id,impact,damage,lifeBefore:this.hp});
    const flinchRequested=earlyFinisher||lightFlinch;
    const flinchGroup=flinchRequested?nativePlayerHitReactionGroup(0,{passiveA8:this.passiveA8,transformed:this.transformed,randomBit:nativeRandMod(this.random,2)}):0;
    this.hp=Math.max(0,this.hp-damage);this.damageTaken+=damage;
    //Sector C44 grants incoming transform charge. Guard BD6 and evasion exit earlier.
    this.gainTransformHit('incoming');
    //614660 upgrades a lethal flinch request to recoil17.
    let group=targetGroup===30?17:IMPACT_REACTION[impact]??17;
    if(flinchRequested)group=this.dead?17:flinchGroup;
    if(enemy.id>=0&&enemy.id<128)this.playerRecentNpcHits.set(enemy.id,nowMs);
    // REA732 at5dfbe2 clears this victim's count in every NPC slot when
    // receiving recoil classes1..5. A successful guard clears only its NPC.
    if(group!==15&&group!==16&&group!==71){
      this.playerHitCounts.clear();
      //604c70 clears stage260 and plan7129c after its general recoil and
      //airborne light-hit routes. The already playing attack can finish.
      if((generalReaction&&!earlyFinisher)||(!(front&&!bypass)&&lightBranch&&AIR_HIT_GROUPS.includes(targetGroup))){
        enemy.comboStage=0;enemy.engaged=false;
      }
    }
    this.record({type:'player-hit',id:enemy.id,group:enemy.group,airborne:!!enemy.flight,damage,hp:this.hp,reaction:group,hitCount,x:this.player.x,y:this.player.y,z:this.player.z});
    this.onMeleeSound?.(enemy.model,enemy);
    this.onEnemyMeleeEffect?.(enemy);
    this.setPlayerReaction(group,enemy);
    if(this.multiplayerEnabled){
      const hitHeading=(nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing))+4)&7;
      const packetImpactClass=({15:0,16:0,71:0,17:1,18:2,19:3,26:4,41:5})[group]??1;
      this.queueMatchPacket(encodeNpcPlayerHitPacket({
        slot:this.localPlayerSlot,heading:hitHeading,npcId:enemy.id,targetSlot:this.localPlayerSlot,
        position:[this.player.x,this.player.y,this.player.z],
        impactClass:packetImpactClass,sourceGroup:enemy.group??7,sourceFrame:clipFrame(enemy.model,enemy),
        damage,actionSerial:this.player.actionId??0,
      }));
    }
    if(this.dead)this.record({type:'player-died'});
  }
  checkEnemyActiveMeleeContact(enemy,special,receivedNpcHits){
    if(this.authorityMode==='client')return receivedNpcHits;
    const frame=clipFrame(enemy.model,enemy);
    const flagged=special?.forceContact===true;
    const attacking=enemy.model.motion.frameMetadata[frame][0]!==0;
    if(this.authorityMode==='server'){
      if(attacking&&enemy.id<128){
        enemy.targetAction=enemy.group;
        for(const pl of this.allCombatPlayers()){
          if(pl.dead||pl.hp<=0||this.isFriendlyBaseActor(enemy,pl.slot,pl.position??0))continue;
          const targetEligible=nativeEnemyTargetEligible(pl.group,pl.protection,flagged);
          if(!targetEligible)continue;
          if(pl.group===36&&!flagged){pl.hitCounts?.set(enemy.id,0);continue;}
          const hitKey=(enemy.group===40?`${frame}:${pl.slot}`:`player:${pl.slot}`);
          if(flagged||(!enemy.hits.has(`player:${pl.slot}`)&&!enemy.hits.has(hitKey)&&pl.model&&sweptAttackHit(enemy.model,enemy,pl.model,pl,this.lastStepDt))){
            enemy.hit=true;
            const result=this.onServerEnemyPlayerHit?.(pl,enemy,special);
            enemy.hits.add(result==='guard'?`player:${pl.slot}`:hitKey);
          }
        }
      }
      if(attacking&&(this.rule===3||enemy.team===3||this.enemies.some(actor=>actor.team===3&&actor.active)))this.dispatchEnemyNpcContact(enemy,special);
      return receivedNpcHits;
    }
    const targetGroup=this.playerPose.group;
    const targetEligible=enemy.id<128&&!this.isFriendlyBaseActor(enemy)&&nativeEnemyTargetEligible(targetGroup,this.recoveryProtected,flagged);
    if(attacking&&targetEligible){
      enemy.targetAction=enemy.group;
      if(targetGroup===36&&!flagged)this.playerHitCounts.set(enemy.id,0);
      else{
        const hitKey=enemy.group===40?frame:'player';
        if(flagged||(!enemy.hits.has('player')&&!enemy.hits.has(hitKey)&&sweptAttackHit(enemy.model,enemy,this.playerModel,this.playerPose,this.lastStepDt))){
          enemy.hit=true;
          receivedNpcHits??=new Map(this.playerRecentNpcHits);
          const result=this.hurtPlayer(enemy,this.incomingDamage(enemy),receivedNpcHits);
          enemy.hits.add(result==='guard'?'player':hitKey);
        }
      }
    }
    if(attacking&&(enemy.team===3||this.enemies.some(actor=>actor.team===3&&actor.active)))this.dispatchEnemyNpcContact(enemy,special);
    return receivedNpcHits;
  }
  setPlayerReaction(group,enemy){
    // REA753 sends the reversed attack heading, independent of actor positions.
    const hit=(nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing))+4)%8;
    this.setPlayerReactionHeading(group,hit);
  }
  applyRemoteReaction(target,group,heading,position=null,{localInitiated=false,slide=false}={}){
    if(heading!==undefined)target.facing=DIRECTION_ANGLES[heading&7]??target.facing;
    target.vx=0;target.vy=0;target.vz=0;
    if(position)[target.x,target.y,target.z]=position;
    if(!this.isPvpRule()&&target.hp<=0){
      target.group=22;target.frameTime=0;target.dead=true;target.deathClipComplete=false;target.recoil=null;target.push=null;target.flinchSlide=false;
      target.transformPending=false;target.transformTarget=null;
      return;
    }
    const reactionGroup=target.hp<=0&&!PLAYER_RECOIL.includes(group)?17:group;
    target.group=reactionGroup;target.frameTime=0;target.dead=false;target.deathClipComplete=false;
    const isRecoil=PLAYER_RECOIL.includes(reactionGroup);
    const isLightSlide=[15,16,71].includes(reactionGroup)&&Boolean(slide);
    target.flinchSlide=isLightSlide;
    if(isRecoil||isLightSlide){target.positionCorrection=null;target.positionCorrectionFrame=0;}
    if(localInitiated)target.localHitReactionUntil=this.time+(isRecoil?0.45:0.15);
    if(target.hp<=0){
      target.localDeathSyncUntil=Math.max(target.localDeathSyncUntil??0,this.time+1.0);
      if(this.rule===3&&target.pvpRespawnAt==null){
        const dur=this.baseRespawnDuration(this.slotDeaths?.[target.slot]??0,false);
        target.pvpRespawnDuration=dur;
        target.pvpRespawnAt=this.time+dur;
      }
    }
    if(reactionGroup===30)target.stunCycles=0;
    if(isRecoil){
      this.pvpLightHitCounts?.set(target.slot,0);
      target.push=DIRECTIONS[heading&7].map(v=>-v);
      target.recoil={baseY:target.y,groundY:target.y};
      target.transformPending=false;target.transformTarget=null;
    }else{
      target.push=null;target.recoil=null;
    }
  }
  setPlayerReactionHeading(group,hit,{slide=false}={}){
    const dir=Number.isInteger(hit)?(hit&7):0;
    this.player.cancelBufferedInput();this.player.setGroup(0);
    // Native602 resets counter85c for a hit.
    this.player.jumpFlight=null;this.player.guardImpactCounter=null;this.player.vy=0;this.player.actionDirection=[0,0];
    this.player.facing=DIRECTION_ANGLES[dir];const push=DIRECTIONS[dir].map(v=>-v);
    this.playerReactionSerial=(this.playerReactionSerial??0)+1;
    this.playerReaction={group,frameTime:0,push,slide:[15,16,71].includes(group)&&Boolean(slide),serial:`r-${this.playerReactionSerial}`};
  }
  stepPlayerHeight(reaction,proposedY=null,motionOrigin=null,p=this.player,motion=this.playerModel.motion,dt=1/SETTINGS.updatesPerSecond,stationary=false,proposedObj=null){
    const oldY=p.y;
    if(PLAYER_RECOIL.includes(reaction.group)){
      const tick=Math.floor((reaction.frameTime+1e-9)*SETTINGS.updatesPerSecond);
      p.y=proposedY??nativePlayerHeight(motion,reaction.group,tick,p.y);
    }
    const proposedHeight=p.y<5?0:p.y;
    const flu=this.world.volumes?nativeFluContact(this.world.volumes,p.x,p.z,oldY,proposedHeight,p.radius):null;
    const mixed=proposedObj??p.mixedNpcFluResponse(p.x,p.z,oldY,proposedHeight,reaction.group,flu,stationary,motionOrigin);
    if(mixed?.stationaryBody){
      p.y=p.resolveBodyHeight(oldY,proposedHeight,reaction.group,-Infinity,motionOrigin,true);
      p.vy=0;
      return PLAYER_RECOIL.includes(reaction.group)?{kind:'stationary-body'}:undefined;
    }
    if(mixed?.objType){
      const recover=p.applyMixedNpcFluObjPosition(mixed.objType,oldY,proposedHeight,motionOrigin);
      p.vy=0;
      return PLAYER_RECOIL.includes(reaction.group)?{kind:'mixed-obj',recover}:undefined;
    }
    const sideKey=recoilSideParameter(reaction.group);
    if(!mixed?.landing&&flu?.type===3&&(sideKey||recoilDefaultSide(reaction.group))){
      // +0x5c4 == 0 calls 0x4836e0. Actions 0x11/0x12/0x13 use the reversed
      // heading and raw BON 50/54/58. Groups 26 and 41 use +0x854 and
      // (speed/1000)*BON[34]. +0x5c4 != 0 calls FUN_00491240(player, 0, 0),
      // which replaces the position and does not probe a side.
      const external=!!p.externalControl;
      if(external){
        const placed=nativeExternalControlPosition(p.externalControl.anchor,nativeExternalControlTranslation(p.externalControl));
        if(!placed)throw Error('Missing original external-control position');
        p.x=placed.x;p.z=placed.z;p.y=placed.y<=5?0:placed.y;
      }else{
        const step=(sideKey?Math.fround(motion.nativeParameters[sideKey]):nativeScaledPlayerTravel(p.walkPerTick,p.speed))*authoredStepScale(dt);
        const heading=sideKey?nativeReversedOctant(nativeFacingOctant(p.facing)):undefined;
        const side=nativeFluSideStep(this.world.volumes,motionOrigin?.x??p.x,oldY,motionOrigin?.z??p.z,p.facing,step,p.radius,heading);
        p.x=(motionOrigin?.x??p.x)+(side?.dx??0);p.z=(motionOrigin?.z??p.z)+(side?.dz??0);
        p.y=proposedHeight<=5?0:proposedHeight;
      }
      p.vy=0;p.grounded=false;p.bodyAscentBlocked=false;
      return {kind:'flu-type3',external};
    }
    // Native605 probes the translated body point at the current height; its
    // proposed vertical height is a separate classification argument.
    if(!mixed?.landing&&flu?.type===5){
      p.x=motionOrigin?.x??p.x;p.z=motionOrigin?.z??p.z;p.y=oldY;
      p.vy=0;p.grounded=false;p.bodyAscentBlocked=false;
      return {kind:'flu-type5'};
    }
    const fluLanding=mixed?.landing?null:this.world.playerFluLanding?.(p.x,p.z,oldY,proposedHeight,p.radius);
    if(fluLanding?.type===2){
      // Type 2 waits for clip completion before 0x4994b0. EAX 0 keeps the move
      // and the classified height. EAX 1 restores the pre-move point.
      if(!fluLanding.keepMove){p.x=motionOrigin?.x??p.x;p.z=motionOrigin?.z??p.z;p.y=oldY;}
      else p.y=fluLanding.y;
      p.vy=0;p.grounded=false;return null;
    }
    const mapLanding=mixed?.landing??fluLanding??this.world.playerMapLanding?.(p.x,p.z,oldY,proposedHeight,p.radius);
    if(mapLanding){
      if(mapLanding.dynamicPlatform){
        // 0x4d5090 and 0x4d32c0 attach at the contact point on the current bone.
        p.attachedDynamicPlatform={...mapLanding.dynamicPlatform};
        p._attachedDynFramePos=mapLanding.framePos??null;
      }else{
        // 0x5da1f0 type 1 keeps the pre-move X/Z for static kind2 or kind0 support.
        p.x=motionOrigin?.x??p.x;p.z=motionOrigin?.z??p.z;
      }
      p.y=mapLanding.y;
      p.bodyAscentBlocked=false;p.grounded=!mapLanding.waitForClip;p.vy=0;return mapLanding;
    }
    const floor=p.floorAt(p.x,p.z,Math.max(oldY,p.y)+SETTINGS.stepHeight,oldY);
    // Native368 clamps proposed heights below5 to its zero floor. The browser
    // uses recovered mesh floors (spawn is -9), so apply that threshold relative
    // to this floor; native collision-volume parity is still partial.
    if(PLAYER_RECOIL.includes(reaction.group)&&Number.isFinite(floor)&&p.y-floor<5)p.y=floor;
    if(!PLAYER_RECOIL.includes(reaction.group)&&(!Number.isFinite(floor)||([20,21,22].includes(reaction.group)&&p.y>floor))&&dt>0){
      p.vy=(p.vy??0)-SETTINGS.gravity*dt;
      p.y+=p.vy*dt;
      if(Number.isFinite(floor)&&p.y<floor)p.y=floor;
    }
    p.y=p.resolveBodyHeight(oldY,p.y,reaction.group,floor,motionOrigin);
    p.grounded=!p.bodyAscentBlocked&&Number.isFinite(floor)&&p.y<=floor;
    if(p.grounded){p.y=floor;p.vy=0;}
    if(p.recoilBodyEscapeBlocked)return {kind:'actor-top-blocked'};
  }
  finishRecoilLanding(reaction,ctx=this){
    const nextGroup=nativePlayerRecoveryLandingGroup(ctx.hp,ctx.transformed,ctx.quickRecoveryAbility);
    reaction.group=nextGroup;reaction.frameTime=0;
    // 0x499ddc / 0x499e90: quick-recovery or transformed survivors broadcast 0x0bd9 (group 21) on landing.
    if(nextGroup===21&&this.multiplayerEnabled&&this.authorityMode!=='server')this.queueMatchPacket(encodePlayerRecoveryLandingPacket(ctx.slot??this.localPlayerSlot));
  }
  stepEnemyRecoilHeight(enemy,dt=1/SETTINGS.updatesPerSecond){
    const recoil=enemy.recoil,clip=enemy.model.motion.groups[enemy.group];
    if(!recoil||!clip)return;
    const discrete=Math.abs(dt*SETTINGS.updatesPerSecond-1)<1e-6;
    const tick=Math.min(clip.length-1,Math.floor((enemy.frameTime+1e-9)*SETTINGS.updatesPerSecond));
    const offset=discrete
      ?enemy.model.motion.frameMovementParameters[clip.first+tick]
      :authoredCurveValue(enemy.model.motion,enemy.group,enemy.frameTime);
    const proposedY=Math.fround(recoil.baseY+Math.max(-30,Math.min(45,offset*0.55)));
    // Native485 applies the group's absolute BON height, then native585 checks
    // descending contacts for recoil as well as jumps. A contact updates base2c4;
    // retaining the old base/mesh floor would undo that landing on the next tick.
    const landing=this.world.monsterLanding?.(enemy.x,enemy.z,enemy.y,proposedY,enemy.model.motion.radius*enemy.scale/2+5);
    if(landing!=null){
      enemy.y=enemy.baseY=landing;recoil.baseY=landing;recoil.groundY=landing;
      this.record({type:'enemy-recoil-landed',id:enemy.id,group:enemy.group,support:'map-volume',y:landing});
    }else enemy.y=this.world.monsterInitialFloor?proposedY:Math.max(recoil.groundY,proposedY);
    this.finalizeEnemyMapContact(enemy);
  }
  stepEnemyFlinch(enemy,dt){
    if(!enemy.flinchSlide)return;
    const clip=enemy.model.motion.groups[enemy.group],tick=Math.min(clip.length-1,Math.floor((enemy.frameTime+1e-9)*SETTINGS.updatesPerSecond));
    const displacement=enemy.model.motion.frameMovementParameters[clip.first+tick];
    if(displacement===0)return;
    // Native658 uses the clip float directly along current facing. The common
    // reactive probe refuses the full move; no pursuit steering/detour applies.
    const from=[enemy.x,enemy.z],step=this.stepEnemyReactionMotion(enemy,dt);
    if(!enemy.flinchSlideLogged){
      this.record({type:'enemy-flinch-slide',id:enemy.id,group:enemy.group,frame:tick,displacement,direction:nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing)),from,to:[enemy.x,enemy.z],blocked:step.blocked??null});
      enemy.flinchSlideLogged=true;
    }
  }
  stepRemotePlayerMotion(remote,model,dt){
    if(remote.positionCorrection){
      remote.positionCorrectionFrame+=dt*SETTINGS.updatesPerSecond;
      if(remote.positionCorrectionFrame>=(remote.positionCorrectionSpan??20))remote.positionCorrection=null;
    }
    if(remote.dead)return;
    if(PLAYER_RECOIL.includes(remote.group)&&remote.recoil&&remote.push)return;
    const radius=(model?.motion?.radius??96)/2+5;
    const speed=remote.speed??1000;
    const fx=-Math.sin(remote.facing),fz=-Math.cos(remote.facing);
    const clip=model?.motion?.groups?.[remote.group];
    const tick=clip?Math.min(clip.length-1,Math.floor((remote.frameTime+1e-9)*SETTINGS.updatesPerSecond)):0;
    const groundAt=(x,z,ceiling)=>this.world?.playerGround
      ?this.world.playerGround(x,z,ceiling,radius,remote.y)
      :this.world?.ground?.(x,z,ceiling);
    const checkBlocked=(fromX,fromZ,toX,toZ)=>this.world?.blockedMove
      ?this.world.blockedMove(fromX,fromZ,toX,toZ,remote.y,radius)
      :this.world?.blocked?.(toX,toZ,remote.y,radius);
    const moveHorizontal=(distance)=>{
      if(!distance)return;
      const steps=Math.max(1,Math.ceil(Math.abs(distance)/(radius/3)));
      for(let i=0;i<steps;i++){
        let nx=remote.x+fx*distance/steps,nz=remote.z+fz*distance/steps;
        if(checkBlocked(remote.x,remote.z,nx,remote.z)||this.playerBodyContact(nx,remote.y,remote.z))nx=remote.x;
        if(checkBlocked(nx,remote.z,nx,nz)||this.playerBodyContact(nx,remote.y,nz))nz=remote.z;
        remote.x=nx;remote.z=nz;
      }
    };
    const walkPerTick=model?.motion?.nativeParameters?.['34']??remote.walkPerTick??10.4;
    const runPerTick=model?.motion?.nativeParameters?.['38']??remote.runPerTick??14.133333;
    const g=remote.group;
    if(g===1){
      moveHorizontal(nativeScaledPlayerTravel(walkPerTick,speed)*SETTINGS.updatesPerSecond*dt);
      const floor=groundAt(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
      if(Number.isFinite(floor)&&Math.abs(remote.y-floor)<=SETTINGS.stepHeight)remote.y=floor;
      return;
    }
    if(g===2||g===75){
      moveHorizontal(nativeScaledPlayerTravel(runPerTick,speed)*SETTINGS.updatesPerSecond*dt);
      const floor=groundAt(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
      if(Number.isFinite(floor)&&Math.abs(remote.y-floor)<=SETTINGS.stepHeight)remote.y=floor;
      return;
    }
    if([4,5,6,11,12,13,76].includes(g)){
      if(remote.predictedJumpLanding)return;
      const jg=remote.jumpGroup??([11,12,13].includes(g)?g-7:g);
      const param=[6,76].includes(jg)?(model?.motion?.nativeParameters?.['46']??runPerTick)
        :jg===5?(model?.motion?.nativeParameters?.['42']??walkPerTick):0;
      if(param)moveHorizontal(nativeScaledPlayerTravel(param,speed)*SETTINGS.updatesPerSecond*dt);
      const age=remote.jumpAge??0;
      const jClip=model?.motion?.groups?.[jg];
      if(jClip&&model?.motion?.frameMovementParameters){
        const jTick=Math.floor((age+1e-9)*SETTINGS.updatesPerSecond);
        let proposedY=nativePlayerHeightStep(model.motion,jg,age,dt,remote.y);
        const landing=(proposedY<remote.y)
          ?(this.world?.playerFluLanding?.(remote.x,remote.z,remote.y,proposedY<5?0:proposedY,radius)
            ??this.world?.playerMapLanding?.(remote.x,remote.z,remote.y,proposedY<5?0:proposedY,radius))
          :null;
        if(landing&&landing.type!==2&&Number.isFinite(landing.y)){
          remote.y=landing.y;remote.predictedJumpLanding=true;
        }else{
          const floor=groundAt(remote.x,remote.z,remote.y);
          if(landing?.type!==2&&Number.isFinite(floor)&&floor<=remote.y&&proposedY<=floor&&jTick>0&&proposedY<=remote.y){
            remote.y=floor;remote.predictedJumpLanding=true;
          }else{
            remote.y=proposedY;remote.jumpAge=age+dt;
          }
        }
        if(remote.predictedJumpLanding)this.onPlayerLanding?.(model,remote,remote.slot);
      }else{
        remote.jumpAge=age+dt;
      }
      return;
    }
    if([15,16,71].includes(g)&&remote.flinchSlide){
      const rate=clip&&model?.motion?.frameMovementParameters?(model.motion.frameMovementParameters[clip.first+tick]??0):0;
      if(rate)moveHorizontal(rate*SETTINGS.updatesPerSecond*dt);
      const floor=groundAt(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
      if(Number.isFinite(floor)&&Math.abs(remote.y-floor)<=SETTINGS.stepHeight)remote.y=floor;
      return;
    }
    if([3,14,FIELD_GUN_ACTION,66,73].includes(g)||(g>=7&&g<=10)||ACTIVE_SKILL_SLIDE_GROUPS.includes(g)){
      let rate=0;
      if(g===66)rate=nativeScaledPlayerTravel(walkPerTick,1000);
      else if(g<7||g>10||remote.flag5ec){
        rate=clip&&model?.motion?.frameMovementParameters?(model.motion.frameMovementParameters[clip.first+tick]??0):0;
      }
      if(rate)moveHorizontal(rate*SETTINGS.updatesPerSecond*dt);
      const floor=groundAt(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
      if(Number.isFinite(floor)&&Math.abs(remote.y-floor)<=SETTINGS.stepHeight)remote.y=floor;
      return;
    }
    if(ACTIVE_SKILL_FALL_GROUPS.includes(g)){
      const proposedY=remote.y-50*SETTINGS.updatesPerSecond*dt;
      const floor=groundAt(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
      if(Number.isFinite(floor)&&proposedY<=floor){
        remote.y=floor;remote.group=g===59?60:64;remote.frameTime=0;
      }else remote.y=proposedY;
      return;
    }
    if(ACTIVE_SKILL_UPPER_GROUPS.includes(g)){
      if(clip&&model?.motion?.frameMovementParameters){
        const proposedY=nativePlayerHeightStep(model.motion,g,remote.frameTime,dt,remote.y);
        const floor=groundAt(remote.x,remote.z,Math.max(remote.y,proposedY)+SETTINGS.stepHeight);
        if(Number.isFinite(floor)&&proposedY<=floor&&tick>0&&proposedY<=remote.y){
          remote.y=floor;remote.group=0;remote.frameTime=0;
        }else remote.y=proposedY;
      }
      return;
    }
  }
  stepDynamicMapObjects(){
    if(this.dead||this.defeatReady||this.completed||this.timedOut)return;
    if(this.player.attachedDynamicPlatform&&(!this.playerReaction||this.player.grounded&&!PLAYER_RECOIL.includes(this.playerReaction.group))){
      const carry=this.world?.dynamicPlatformCarry?.(this.player.attachedDynamicPlatform,this.player.x,this.player.z,this.player.radius,this.player._attachedDynFramePos);
      if(carry?.inside&&this.player.applyDynamicPlatformCarry?.(carry)){
        if(this.player.grounded){
          if([4,5,6,11,12,13,76].includes(this.player.group)){
            this.player.lastLandedGroup=this.player.group;
            this.player.airAttackUsed=false;
            this.player.setGroup(0);
          }else if(this.player.group===59||this.player.group===63){
            // Native 0x4d3e70 (Heatsink case 1): airborne falling skills 0x3b/0x3f land via 0x482680.
            this.player.skillFlight=false;
            this.player.setGroup(this.player.group===59?60:64);
          }
        }
        return;
      }
      this.player.attachedDynamicPlatform=null;
      this.player._attachedDynFramePos=null;
    }
    const contact=this.world?.evaluateDynamicObjectContact?.(this.player.x,this.player.y,this.player.z,this.player.radius);
    if(!contact)return;
    if(contact.kind==='platform'){
      if(!this.playerReaction){
        if(contact.object?.mode===1){
          const jumping=this.player.jumpFlight||this.player.skillFlight||[4,5,6,11,12,13,59,63,76].includes(this.player.group);
          if(this.player.grounded||jumping||this.player.vy<=0){
            this.player.attachedDynamicPlatform={slot:contact.object.slot,boneLower:contact.boneLower,frame:-1};
            this.player.applyDynamicPlatformCarry?.({
              slot:contact.object.slot,
              boneLower:contact.boneLower,
              frame:contact.frame,
              platformY:contact.platformY,
              prevPlatformY:contact.prevPlatformY??contact.platformY,
              dx:contact.dx??0,
              dy:contact.dy??0,
              dz:contact.dz??0,
              inside:true,
            });
            if(this.player.grounded){
              if([4,5,6,11,12,13,76].includes(this.player.group)){
                this.player.lastLandedGroup=this.player.group;
                this.player.airAttackUsed=false;
                this.player.setGroup(0);
              }else if(this.player.group===59||this.player.group===63){
                this.player.skillFlight=false;
                this.player.setGroup(this.player.group===59?60:64);
              }
            }
          }
          return;
        }
        if(this.player.vy<=0&&!(this.player.group>=4&&this.player.group<=6)&&![11,12,13,76].includes(this.player.group)){
          this.player.attachedDynamicPlatform={slot:contact.object.slot,boneLower:contact.boneLower,frame:contact.frame};
          this.player._attachedDynFramePos=contact.framePos??null;
          this.player.y=contact.platformY;
          this.player.vy=0;
          this.player.grounded=true;
        }
      }
      return;
    }
    if(contact.kind==='hazard'){
      if(this.authorityMode==='client')return;
      const g=this.playerPose.group;
      if([17,18,19].includes(g)||this.recoveryProtected)return;
      const damage=Math.max(1,Math.trunc(this.maxHp/12));
      const dir=nativeFacingDirection(this.player.x-contact.boneX,this.player.z-contact.boneZ,false);
      const heading=contact.heading??(dir<0?0:(dir+4)&7);
      this.hp=Math.max(0,this.hp-damage);this.damageTaken+=damage;
      this.gainTransformHit('incoming');
      const reaction=this.dead?17:(contact.reaction??17);
      this.setPlayerReactionHeading(reaction,heading);
      this.onMeleeSound?.(this.playerModel,this.playerPose);
      if(this.multiplayerEnabled){
        this.queueMatchPacket(encodePlayerHitPacket({
          slot:this.localPlayerSlot,heading,sourceSlot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,
          position:[this.player.x,this.player.y,this.player.z],velocity:[0,0,0],
          impactClass:reaction===18?2:1,sourceFrame:0,damage,targetHp:this.hp,slide:false,
          actionSerial:this.player.actionId??0,
        }));
      }
      this.record({type:'player-hit',id:-1,damage,hp:this.hp,reaction,x:this.player.x,y:this.player.y,z:this.player.z});
      if(this.dead)this.record({type:'player-died'});
    }
  }
  stepRingOfFighterRopes(){
    const touched=Boolean(this.player.lastRopeContact);
    this.player.lastRopeContact=false;
    if(!this.world?.isRingOfFighter)return false;
    const hit=touched||this.world.ringRopeContact?.(this.player.x,this.player.y,this.player.z,this.player.radius);
    if(!hit)return false;
    const hazard=nativeRingOfFighterRopeHazard({
      rule:this.rule,
      mapId:this.sector?.id??0,
      group:this.playerPose.group,
      protected:this.recoveryProtected,
      facing:this.player.facing,
      maxHp:this.maxHp,
    });
    if(!hazard)return false;
    const damage=Math.max(0,hazard.damage);
    if(damage>0){this.hp=Math.max(0,this.hp-damage);this.damageTaken+=damage;}
    this.gainTransformHit('incoming');
    this.setPlayerReactionHeading(hazard.reactionGroup,hazard.headingOctant);
    if(this.multiplayerEnabled){
      this.queueMatchPacket(encodePlayerHitPacket({
        slot:this.localPlayerSlot,heading:hazard.headingOctant,sourceSlot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,
        position:[this.player.x,this.player.y,this.player.z],velocity:[0,0,0],
        impactClass:1,sourceFrame:0,damage,targetHp:this.hp,slide:false,
        actionSerial:this.player.actionId??0,
      }));
    }
    this.record({type:'player-hit',id:-1,hazard:true,damage,hp:this.hp,reaction:hazard.reactionGroup,heading:hazard.headingOctant,x:this.player.x,y:this.player.y,z:this.player.z});
    if(this.dead)this.record({type:'player-died'});
    return true;
  }
  stepPushableObjects(dt=1/SETTINGS.updatesPerSecond){
    const pushables=this.world?.pushableObjects;
    if(!pushables?.length)return;
    const riding=(this.player.grounded&&!this.dead)?this.world.findRidingPushable?.(this.player.x,this.player.y,this.player.z,this.player.radius):null;
    const {bounces}=this.world.stepPushableObjects(dt);
    if(this.authorityMode!=='client'){
      for(const bounce of bounces){
        this.onPushableSound?.(bounce.crashSound,{x:bounce.x,y:bounce.y,z:bounce.z});
        this.record({type:'pushable-object-bounce',...bounce});
      }
    }
    if(riding&&(riding.dx||riding.dz)){
      const nx=this.player.x+riding.dx,nz=this.player.z+riding.dz;
      const rideY=riding.y+riding.maxY;
      if(!this.world.blocked(nx,this.player.z,rideY,this.player.radius))this.player.x=nx;
      if(!this.world.blocked(this.player.x,nz,rideY,this.player.radius))this.player.z=nz;
      this.player.y=rideY;
    }else if(!this.dead){
      const sep=this.world.resolvePushablePlayerOverlap?.(this.player.x,this.player.y,this.player.z,this.player.radius);
      if(sep){this.player.x=sep.x;this.player.z=sep.z;}
    }
    if(this.authorityMode==='client'||this.dead||this.defeatReady||this.completed||this.timedOut)return;
    const g=this.playerPose.group;
    if([17,18,19,26,41].includes(g)||this.recoveryProtected)return;
    for(const obj of pushables){
      if(obj.speed<=obj.cfg.minSpeed)continue;
      const wb=this.world.pushableWorldBounds(obj);
      if(this.player.y>=wb.maxY-4)continue;
      const nearX=Math.max(wb.minX,Math.min(this.player.x,wb.maxX));
      const nearZ=Math.max(wb.minZ,Math.min(this.player.z,wb.maxZ));
      if(Math.hypot(this.player.x-nearX,this.player.z-nearZ)>this.player.radius+2)continue;
      const raw=obj.cfg.defaultDmg+obj.speed*obj.cfg.speedDmg;
      const damage=Math.max(1,Math.trunc(this.transformed?raw/3:raw));
      const awayDir=nativeFacingDirection(this.player.x-wb.cx,this.player.z-wb.cz,false);
      const heading=awayDir<0?0:(awayDir+4)&7;
      this.hp=Math.max(0,this.hp-damage);this.damageTaken+=damage;
      this.gainTransformHit('incoming');
      this.setPlayerReactionHeading(17,heading);
      this.onPushableSound?.(obj.cfg.crashSound,{x:wb.cx,y:obj.y,z:wb.cz});
      if(this.multiplayerEnabled){
        this.queueMatchPacket(encodePlayerHitPacket({
          slot:this.localPlayerSlot,heading,sourceSlot:this.localPlayerSlot,targetSlot:this.localPlayerSlot,
          position:[this.player.x,this.player.y,this.player.z],velocity:[0,0,0],
          impactClass:1,sourceFrame:0,damage,targetHp:this.hp,slide:false,
          actionSerial:this.player.actionId??0,
        }));
      }
      this.record({type:'player-hit',id:-1,pushableInstanceIndex:obj.instanceIndex,damage,hp:this.hp,reaction:17,x:this.player.x,y:this.player.y,z:this.player.z});
      if(this.dead)this.record({type:'player-died'});
      break;
    }
  }
  step(dt,opts=null){
    if(this.timedOut||!Number.isFinite(dt)||dt<=0)return;dt=Math.min(dt,.1);this.time+=dt;
    this.lastStepDt=dt;
    const authoredStep=dt*SETTINGS.updatesPerSecond;
    const authoredTickEdge=this.gearTick!==this._lastAuthoredStepTick;
    if(!opts?.skipWorldStep){
      this.world?.stepHolodeckTiles?.(dt,{idleOnly:this.authorityMode==='client'});
      this.world?.stepConveyor?.(dt);
    }
    if(this.authorityMode!=='server'&&!this.dead&&!this.voidDefeat&&this.player.y>SECTOR_VOID_Y)this.world?.carryConveyor?.(this.player,dt);
    if(this.authorityMode!=='server'&&this.authorityMode!=='client'&&!this.dead&&!this.defeatReady&&!this.completed&&!this.timedOut){
      this.stepRingOfFighterRopes();
    }
    if(!opts?.skipWorldStep)this.world?.stepDynamicObjects?.(dt);
    if(this.authorityMode!=='server'){
      this.stepDynamicMapObjects();
      this.stepPushableObjects(dt);
    }
    if(this.authorityMode==='client'){
      // Client authoritative mode: step predicted local reaction and transform gauge
      // while world/NPCs/HP and confirmed hit audio/effects are server-driven.
      this.stepLocalPlayerReaction(dt);
      this.enforceForwardProgression();
      this.stepLocalTransformGauge(authoredStep);
      this.playerAction=this.player.actionId;
      if(this.rule===3)this.stepBaseHudAndClamping(dt);
      this._lastAuthoredStepTick=this.gearTick;
      this.authoredTickFloat=(this.authoredTickFloat??this.gearTick)+authoredStep;
      this.gearTick=Math.floor(this.authoredTickFloat+1e-9);
      return;
    }
    for(const enemy of this.enemies){
      if(!enemy.pendingMercenaryJump)continue;
      enemy.pendingMercenaryJump=false;
      if(enemy.hp>0){
        this.setAction(enemy,'jump',4);
        enemy.flight={group:4,age:0,groundY:enemy.y,baseY:enemy.y,attackAt:Infinity};
      }
    }
    if(this.authorityMode!=='server'){
      if(this.pendingMercenaryActivation)this.receiveMercenaryActivation();
      if(this.mercenary?.active&&authoredTickEdge&&this.gearTick%3===0)this.queueNpcPose(this.mercenary);
    }
    this.stepRebirths();
    this.stepBaseNpcHealing(dt);
    // 58b860 scans player projectiles before monster projectiles, then
    // the local packet queue drains after the contact pass.
    if(this.authorityMode!=='server'){
      this.emitFieldGunProjectile(dt);
    }
    const projectileReceives=[];
    if(this.authorityMode!=='server'){
      this.stepFieldGunProjectiles(dt,projectileReceives);
      this.stepEnemyProjectiles(dt,projectileReceives);
      this.drainNpcMeleeReceives();
      for(const receive of projectileReceives)receive();
    }
    if(this.authorityMode!=='server'){
      // Native230 clears recovery protection when the fourth attack finishes.
      if(this.playerGroup===10&&this.player.group!==10)this.playerProtectionUntil=0;
      this.playerGroup=this.player.group;
      this.stepLocalPlayerReaction(dt);
      this.enforceForwardProgression();
      this.checkVoidDefeat();
      this.stepLocalTransformGauge(authoredStep);
    }
    if(this.authorityMode!=='server'&&this.multiplayerEnabled){
      for(const remote of this.remotePlayers.values()){
        const model=this.remotePlayerModel(remote);
        const clip=model?.motion?.groups?.[remote.group];
        if(!remote.dead&&PLAYER_RECOIL.includes(remote.group)&&remote.recoil&&remote.push){
          const tick=Math.floor((remote.frameTime+1e-9)*SETTINGS.updatesPerSecond);
          const radius=(model?.motion?.radius??0)/2+5;
          const dist=Number(model?.motion?.nativeParameters?.[recoilParameter(remote.group)]??0)*SETTINGS.updatesPerSecond*dt;
          const bounds=this.world?.getSectorBounds?.();
          const steps=Math.max(1,Math.ceil(Math.abs(dist)/(radius/3)));
          const checkBlocked=(fromX,fromZ,toX,toZ)=>!((!bounds||nativeEnemyInsideBounds({x:toX,z:toZ},radius,bounds))&&
            !(this.world?.blockedMove?this.world.blockedMove(fromX,fromZ,toX,toZ,remote.y,radius):this.world?.blocked?.(toX,toZ,remote.y,radius)));
          for(let s=0;s<steps;s++){
            let nx=Math.fround(remote.x+remote.push[0]*dist/steps),nz=Math.fround(remote.z+remote.push[1]*dist/steps);
            if(checkBlocked(remote.x,remote.z,nx,remote.z))nx=remote.x;
            if(checkBlocked(nx,remote.z,nx,nz))nz=remote.z;
            remote.x=nx;remote.z=nz;
          }
          let ny=nativePlayerHeightStep(model.motion,remote.group,remote.frameTime,dt,remote.y);
          const landing=(ny<remote.y)
            ?(this.world?.playerFluLanding?.(remote.x,remote.z,remote.y,ny<5?0:ny,radius)
              ??this.world?.playerMapLanding?.(remote.x,remote.z,remote.y,ny<5?0:ny,radius))
            :null;
          const floor=(landing&&landing.type!==2&&Number.isFinite(landing.y))
            ?landing.y
            :(this.world?.playerGround
              ?this.world.playerGround(remote.x,remote.z,Math.max(remote.y,ny)+SETTINGS.stepHeight,radius,remote.y)
              :this.world?.ground?.(remote.x,remote.z,Math.max(remote.y,ny)+SETTINGS.stepHeight));
          if(Number.isFinite(floor)&&ny-floor<5)ny=floor;
          remote.y=Math.fround(ny);
        }
        this.stepRemotePlayerMotion(remote,model,dt);
        if(this.world?.conveyor&&!remote.dead&&!AIR_HIT_GROUPS.includes(remote.group)&&
          !PLAYER_RECOIL.includes(remote.group)&&!ACTIVE_SKILL_FALL_GROUPS.includes(remote.group)){
          const floor=this.world.ground(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
          if(Math.abs(remote.y-floor)<=SETTINGS.stepHeight)this.world.carryConveyor(remote,dt);
        }
        remote.frameTime+=dt;
        if(playerJumpAnimation(remote.group)&&clip?.length&&!remote.dead){
          const maxHoldTime=nativeAirborneHoldFrame(model.motion,remote.group)/SETTINGS.updatesPerSecond;
          if(remote.frameTime>maxHoldTime)remote.frameTime=maxHoldTime;
        }
        if(clip?.length&&remote.frameTime+1e-9>=clip.length/SETTINGS.updatesPerSecond){
          if(remote.group===27){remote.group=(!remote.transformed&&remote.counterGuardAbility)?31:28;remote.frameTime=0;}
          else if(remote.group===23){
            const nextTransformed=remote.transformTarget??!remote.transformed;
            remote.transformTarget=null;
            remote.transformed=nextTransformed;
            if(!nextTransformed){remote.alternateModel=false;remote.specialMode=false;}
            remote.group=24;remote.frameTime=0;
          }else if([17,18,19,26,41].includes(remote.group)){
            let landed=true;
            if(PLAYER_RECOIL.includes(remote.group)){
              const floor=this.world?.ground?.(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
              if(this.world?.ground&&(!Number.isFinite(floor)||remote.y>floor+5)){
                remote.frameTime=(clip.length-1)/SETTINGS.updatesPerSecond;
                landed=false;
              }else{
                if(Number.isFinite(floor)&&remote.y<floor+5)remote.y=floor;
                remote.recoil=null;remote.push=null;
              }
            }
            if(landed){remote.group=20;remote.frameTime=0;}
          }else if(remote.group===20){
            if(remote.hp<=0||remote.confirmedDown){remote.group=22;remote.dead=true;remote.deathClipComplete=false;}
            else remote.group=21;
            remote.frameTime=0;
          }else if(remote.group===21){
            if(remote.hp<=0||remote.confirmedDown){remote.group=22;remote.dead=true;remote.deathClipComplete=false;}
            else{
              remote.group=0;
              this.armRemoteProtection(remote);
            }
            remote.frameTime=0;
          }else if(remote.group===22){
            if(remote.frameTime+1e-9>=(clip.length/SETTINGS.updatesPerSecond)+dt*0.5){
              remote.deathClipComplete=true;
              remote.frameTime=(clip.length-1)/SETTINGS.updatesPerSecond;
            }
          }else if(remote.group===30){
            remote.stunCycles=(remote.stunCycles??0)+1;
            if(remote.stunCycles>1){remote.group=0;remote.stunCycles=0;}
            remote.frameTime=0;
          }else if(ACTIVE_SKILL_FALL_GROUPS.includes(remote.group)){
            remote.frameTime=(clip.length-1)/SETTINGS.updatesPerSecond;
          }else if(ACTIVE_SKILL_UPPER_GROUPS.includes(remote.group)){
            const floor=this.world?.ground?.(remote.x,remote.z,remote.y+SETTINGS.stepHeight);
            if(Number.isFinite(floor)&&remote.y<=floor+1e-3){remote.group=0;remote.frameTime=0;}
            else remote.frameTime=(clip.length-1)/SETTINGS.updatesPerSecond;
          }else if(remote.group===68){
            remote.group=69;remote.frameTime=0;
          }else if([0,1,2,28,31,69,75].includes(remote.group)){
            const dur=clip.length/SETTINGS.updatesPerSecond;
            const rem=dur>0?remote.frameTime-dur:0;
            remote.frameTime=rem>1e-6?(rem%dur):0;
          }else if(isSectorEmoteGroup(remote.group)||[3,7,8,9,10,14,15,16,24,FIELD_GUN_ACTION,29,32,33,34,35,36,57,58,60,61,62,64,70,71,73].includes(remote.group)){
            remote.flinchSlide=false;
            const floor=this.world?.ground?this.world.ground(remote.x,remote.z,remote.y+SETTINGS.stepHeight):remote.y;
            if(!Number.isFinite(floor)||remote.y>floor+5){
              const fallLen=model?.motion?.groups?.[4]?.length??30;
              const fallAge=(Math.trunc(fallLen/2)+1)/SETTINGS.updatesPerSecond;
              remote.group=4;remote.jumpGroup=4;remote.frameTime=fallAge;remote.jumpAge=fallAge;
            }else{
              remote.group=0;remote.frameTime=0;
            }
          }
        }
      }
      const p=this.playerPose;
      const transientGroups=!this.playerReaction&&Array.isArray(this.player.stepGroups)?this.player.stepGroups.splice(0):[];
      const transientGroup=[...transientGroups].reverse().find(g=>[27,29,68,70].includes(g)&&g!==p.group);
      const curRawDir=nativeFacingDirection(-Math.sin(p.facing),-Math.cos(p.facing),false);
      const curDir=curRawDir<0?0:curRawDir;
      const guardTurnActive=Boolean(this.player.guardTurnAbility&&!this.transformed&&[27,28,31].includes(p.group));
      const dirChanged=curDir!==this.lastBroadcastDirection&&([1,2,4,5,6,11,12,13,75,76].includes(p.group)||guardTurnActive||p.vx||p.vz);
      const releaseHold=p.group===0&&[29,70].includes(this.lastBroadcastPoseGroup)&&p.actionId===this.lastBroadcastActionId;
      const period=this.isPvpRule()?2:3;
      if(transientGroup!==undefined&&([28,31,69].includes(p.group)||([29,70].includes(transientGroup)&&p.group===0))){
        this.queuePlayerPose({groupOverride:transientGroup,forceArg4Nz:true});
      }else if(p.actionId!==this.lastBroadcastActionId||(p.group!==this.lastBroadcastPoseGroup&&!releaseHold)||dirChanged||
        (authoredTickEdge&&this.gearTick%Math.ceil(SETTINGS.updatesPerSecond)===0)||
        (authoredTickEdge&&this.gearTick%period===0&&(p.vx||p.vy||p.vz||p.group!==0)))this.queuePlayerPose({forceRefresh:Boolean(dirChanged&&[28,31].includes(p.group))});
      if(this.isPvpRule()&&this.time+1e-9>=(this.pvpVitalsSyncAt??0)){
        this.pvpVitalsSyncAt=this.time+1.0;
        this.queueMatchPacket(encodePlayerVitalsPacket({slot:this.localPlayerSlot,hp:this.dead?0:this.hp,flags:this.voidDefeat?2:0}));
      }
      const nowMs=Math.floor(this.time*1000+1e-6)>>>0;
      if(this.remotePlayers.size>0&&!this.localWsDisconnected&&((nowMs-this.lastPeerPingAtMs)>>>0)>NATIVE_PEER_PING_INTERVAL_MS){
        this.lastPeerPingAtMs=nowMs;
        this.queueMatchPacket(encodePeerPingPacket({slot:this.localPlayerSlot,timestamp:nowMs}));
      }
      for(const remote of this.remotePlayers.values()){
        if(this.localWsDisconnected||this.connectedPeerSlots?.has(remote.slot)||remote.wsDisconnected){
          remote.linkStale=false;
        }else{
          remote.linkStale=nativePeerLinkStale(remote,nowMs,0);
        }
      }
      if(this.allRemoteLinksStale&&!this.netSysStateReported){
        this.netSysStateReported=true;
        const peerSlot=this.localPlayerSlot===0?1:0;
        const peerLastPongAt=(this.remotePlayers.get(peerSlot)?.lastPongAt??0)>>>0;
        const report={reason:3,peerSlot,peerLastPongAt,peerLastPongLow16:peerLastPongAt&0xffff};
        this.pendingNetSysStateReports.push(report);
        this.record({type:'peer-link-stale',...report});
      }
    }
    if(this.player.actionId!==this.playerAction){this.playerAction=this.player.actionId;this.playerHits.clear();}
    // The native contact pass queues C44 and BD7. Its stun check sees only
    // hits that were received before the pass, even if other contacts land here.
    let receivedNpcHits;
    const localTeamDefeat=this.multiplayerEnabled?this.allCombatPlayers().every(pl=>pl.dead):this.defeatReady;
    const orderedEnemies=this.authorityMode==='server'?this.enemies.toSorted((a,b)=>a.id-b.id):this.enemies;
    for(const enemy of orderedEnemies){
      if(!enemy.active){
        if(this.rule===3&&enemy.isBaseMercenary&&enemy.respawnAt!=null&&!this.completed&&
           (this.authorityMode==='server'||enemy.ownerSlot===this.localPlayerSlot)&&this.time+1e-9>=enemy.respawnAt){
          enemy.respawnCount=(enemy.respawnCount??0)+1;
          enemy.x=enemy.baseX??enemy.home[0];
          enemy.y=enemy.baseY??enemy.home[1];
          enemy.z=enemy.baseZ??enemy.home[2];
          enemy.facing=(enemy.direction??0)*Math.PI/4;
          enemy.hp=enemy.maxHp;
          enemy.active=true;
          enemy.deadAt=null;
          enemy.respawnAt=null;
          enemy.respawnDuration=0;
          enemy.recoil=null;
          enemy.flight=null;
          enemy.engaged=false;
          enemy.fleeing=false;
          enemy.hits?.clear?.();
          enemy.baseCommand=this.baseCommands?.[enemy.ownerSlot]??3;
          this.setAction(enemy,'idle',0);
          this.record({type:'base-mercenary-respawn',id:enemy.id,ownerSlot:enemy.ownerSlot,respawnCount:enemy.respawnCount});
        }else{
          continue;
        }
      }
      if(!this.ownsNpc(enemy)){
        if(enemy.positionCorrection){
          enemy.positionCorrectionFrame+=dt*SETTINGS.updatesPerSecond;
          if(enemy.positionCorrectionFrame>=20)enemy.positionCorrection=null;
        }
        // Mercenary positions arrive from their owner, including the fall before removal.
        if(enemy.team!==3){
          this.stepFlight(enemy,dt);
          this.stepEnemySupport(enemy,dt);
        }
        enemy.flash=Math.max(0,enemy.flash-dt);
        const special=enemy.id<128?nativeEnemySpecial(enemy.definition,enemy.group):null;
        if(['flinch','hurt','dying'].includes(enemy.state)){
          if(enemy.state==='flinch')this.stepEnemyFlinch(enemy,dt);
          else if([17,18,19,26].includes(enemy.group)){this.stepEnemyReactionMotion(enemy,dt);this.stepEnemyRecoilHeight(enemy,dt);}
        }else if(enemy.team!==3&&enemy.hp>0&&!enemy.supported){
          if(enemy.group===28&&enemy.guardPushback)this.stepEnemyReactionMotion(enemy,dt);
          else if((enemy.state==='brake'&&enemy.frameTime+1e-9<this.duration(enemy))||
            (['attack','air-attack'].includes(enemy.state)&&(enemy.group===14||(special&&!special.stationary))))
            this.stepEnemySlideMotion(enemy,dt);
          else if(!enemy.flight&&[1,2,47].includes(enemy.group)&&enemy.model?.motion?.groups?.[enemy.group]?.length){
            const direction=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
            const rate=nativeEnemyLocomotionTravel(enemy.model.motion,enemy.group);
            if(rate)this.applyEnemyStep(enemy,this.probeEnemyStep(enemy,direction,rate*SETTINGS.updatesPerSecond*dt));
          }
        }
        if(enemy.id<128&&enemy.hp>0&&!enemy.supported&&!localTeamDefeat&&(['attack','air-attack'].includes(enemy.state)||enemy.group===0)){
          receivedNpcHits=this.checkEnemyActiveMeleeContact(enemy,special,receivedNpcHits);
        }
        if(ENEMY_LOOPING_GROUPS.has(enemy.group))this.advanceEnemyIdleFrame(enemy,dt);
        else enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
        if(enemy.team!==3&&enemy.hp>0&&!enemy.supported&&enemy.flight&&['jump','air-attack'].includes(enemy.state)&&enemy.flight.group!==4&&enemy.group!==41){
          const direction=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing));
          const rate=nativeEnemyLocomotionTravel(enemy.model.motion,enemy.flight.group);
          this.applyEnemyStep(enemy,this.probeEnemyStep(enemy,direction,rate*SETTINGS.updatesPerSecond*dt));
        }
        if(enemy.hp>0&&!enemy.dead&&enemy.team!==3&&enemy.model?.motion?.groups?.[enemy.group]?.length&&enemy.frameTime+1e-9>=this.duration(enemy)){
          if(enemy.group===27&&enemy.model.motion.groups[28]?.length){
            enemy.state='guard';enemy.group=28;enemy.frameTime=0;
          }else if(enemy.state==='hurt'){
            if(enemy.recoil){if(!this.world?.monsterInitialFloor)enemy.y=enemy.recoil.groundY;enemy.recoil=null;enemy.push=null;}
            enemy.state='knockdown';enemy.group=20;enemy.frameTime=0;
          }else if(enemy.state==='knockdown'){
            enemy.state='getup';enemy.group=21;enemy.frameTime=0;
          }else if(['flinch','brake','brake-idle','getup'].includes(enemy.state)||[3,7,8,9,10,14,15,16,21,29,31,32,33,34,35,45].includes(enemy.group)){
            enemy.state='idle';enemy.group=0;enemy.frameTime=0;
          }
        }
        if(enemy.hp===0&&(enemy.isBaseObjective||this.channelNpcDefeated(enemy)||enemy.terminalCleanup||enemy.blockCleanup)&&enemy.frameTime+1e-9>=this.duration(enemy)){
          if(enemy.recoil){if(!this.world.monsterInitialFloor)enemy.y=enemy.recoil.groundY;enemy.recoil=null;}
          if(enemy.state==='dying')this.setAction(enemy,'death',22);
          else if(enemy.state==='death'){
            this.setAction(enemy,'dead',22);
            enemy.active=false;
            if(!enemy.terminalCleanup&&!enemy.blockCleanup)this.rebirthAfterDeath(enemy);
          }
        }
        continue;
      }
      if(localTeamDefeat&&enemy.hp>0){
        if(enemy.state!=='idle'||enemy.group!==0)this.setAction(enemy,'idle',0);
        this.advanceEnemyIdleFrame(enemy,dt);
        continue;
      }
      if(enemy.pendingObstacleJump)this.applyEnemyObstacleJump(enemy);
      if(enemy.pendingAirFollowup)this.applyEnemyAirFollowup(enemy);
      this.reevaluateEnemyFollowup(enemy);
      if(enemy.pendingSpecial)this.applyEnemySpecial(enemy);
      if(enemy.pendingRetaliation){
        const pending=enemy.pendingRetaliation;enemy.pendingRetaliation=null;
        if(enemy.hp>0){
          this.setAction(enemy,'attack',pending.group);enemy.facing=pending.facing;
          enemy.flight=null;enemy.recoil=null;enemy.engaged=false;
          enemy.plan=0;enemy.planTarget=-1;
          this.record({type:'enemy-retaliation',id:enemy.id,group:pending.group});
        }
      }
      enemy.guardReactionMs=(enemy.guardReactionMs??0)+dt*1000;
      if(enemy.positionCorrection){
        enemy.positionCorrectionFrame+=dt*SETTINGS.updatesPerSecond;
        if(enemy.positionCorrectionFrame>=20)enemy.positionCorrection=null;
      }
      const wasDiving=enemy.group===41;
      this.stepFlight(enemy,dt);
      this.stepEnemySupport(enemy,dt);
      enemy.flash=Math.max(0,enemy.flash-dt);
      if(enemy.supported||!enemy.active){
        if(enemy.active&&ENEMY_LOOPING_GROUPS.has(enemy.group))this.advanceEnemyIdleFrame(enemy,dt);
        else enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
        continue;
      }
      if(wasDiving&&enemy.group!==41)continue;
      if(this.queueEnemySpecial(enemy)){
        if(ENEMY_LOOPING_GROUPS.has(enemy.group))this.advanceEnemyIdleFrame(enemy,dt);
        else enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
        continue;
      }
      if(enemy.hp<=0||['flinch','hurt','knockdown','getup','recovery'].includes(enemy.state)){
        if(enemy.state==='flinch')this.stepEnemyFlinch(enemy,dt);
        if(!enemy.isBaseObjective&&['hurt','dying'].includes(enemy.state)&&[17,18,19,26].includes(enemy.group)){
          this.stepEnemyReactionMotion(enemy,dt);
          this.stepEnemyRecoilHeight(enemy,dt);
        }
        enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
        if(enemy.frameTime+1e-9>=this.duration(enemy)){
          if(enemy.recoil){if(!this.world.monsterInitialFloor)enemy.y=enemy.recoil.groundY;enemy.recoil=null;}
          if(enemy.state==='dying')this.setAction(enemy,'death',22);
          else if(enemy.state==='death'){
            this.setAction(enemy,'dead',22);
            if(enemy.team===3)this.receiveMercenaryRemoval(enemy);
            else if(this.rule===3&&enemy.isBaseMercenary){
              enemy.active=false;
              enemy.deadAt=this.time;
              const limit=this.baseRespawnConfig?.revivalLimit??5;
              if(!enemy.terminalCleanup&&!this.completed&&(limit<=0||(enemy.respawnCount??0)+1<limit)){
                enemy.respawnDuration=this.baseRespawnDuration(enemy.respawnCount??0,true);
                enemy.respawnAt=this.time+enemy.respawnDuration;
              }else{
                enemy.respawnDuration=0;
                enemy.respawnAt=null;
              }
            }else{
              enemy.active=false;
              if(!enemy.terminalCleanup&&!enemy.blockCleanup)this.rebirthAfterDeath(enemy);
            }
          }
          else if(enemy.state==='hurt')this.setAction(enemy,'knockdown',20);
          else if(enemy.state==='flinch'){
            if(enemy.hp>0&&nativeEnemyCrisisEscapeReady({enemy,nearbyLivingPlayers:this.countNearbyLivingPlayersForEnemy(enemy),random:this.random})){
              enemy.protectionActive=true;
              enemy.hits.clear();
              this.setAction(enemy,'attack',NATIVE_ENEMY_CRISIS_ESCAPE_ACTION);
              this.record({type:'enemy-crisis-escape',id:enemy.id,group:NATIVE_ENEMY_CRISIS_ESCAPE_ACTION});
            }else{
              this.setAction(enemy,'idle',0);
            }
          }
          else if(enemy.state==='knockdown')this.setAction(enemy,'getup',21);
          else if(enemy.state==='recovery'&&enemy.group===30){
            const next=nativeEnemyRecovery30Completion(enemy.recovery30Completions,true);
            enemy.recovery30Completions=next.completions;
            if(next.exit)this.setAction(enemy,'idle',0);
            else enemy.frameTime=0;
          }
          else if(enemy.hp>0)this.setAction(enemy,'idle',0);
        }
        continue;
      }
      if(this.enemyTeamDefeated(enemy)||this.completed){if(enemy.state!=='idle')this.setAction(enemy,'idle',0);this.advanceEnemyIdleFrame(enemy,dt);continue;}
      const target=enemy.team===3?this.enemySpecialTarget(enemy)?.actor??null:null;
      const designated=enemy.team===3?this.enemyPlanTarget(enemy):null;
      const engagedMaxRange=(enemy.engaged||['ranged-brake','ranged-align','ranged-hold'].includes(enemy.state))
        ?Math.max(enemy.definition.combat.detectionRange,enemy.definition.combat.pursuitRange??0,Number(enemy.definition.fields?.[29]??0))
        :null;
      const baseObjectiveTarget=this.rule===3&&enemy.isBaseObjective?this.selectBaseObjectiveTarget(enemy,engagedMaxRange):null;
      const slotTarget=this.rule===3&&enemy.isBaseObjective?baseObjectiveTarget:(this.multiplayerEnabled&&enemy.id<128?this.selectEnemyPlayerTarget(enemy,engagedMaxRange):null);
      const fallbackPlayer=(this.authorityMode==='server'||this.isFriendlyBaseActor(enemy)||(this.rule===3&&enemy.isBaseObjective))?null:this.player;
      const aim=designated??target??slotTarget??fallbackPlayer;
      if(this.multiplayerEnabled&&enemy.id<128&&enemy.ownerSlot===this.localPlayerSlot){
        const chosenSlot=slotTarget&&Number.isInteger(slotTarget.slot)?slotTarget.slot:-1;
        if(enemy.lastBroadcastTargetSlot!==chosenSlot){
          enemy.lastBroadcastTargetSlot=chosenSlot;
          const dir=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing),false);
          this.queueMatchPacket(encodeNpcTargetPacket({
            slot:this.localPlayerSlot,npcId:enemy.id,direction:dir<0?0:dir,
            position:[enemy.x,enemy.y,enemy.z],velocity:[0,0,0],actionSerial:enemy.actionSerial??0,targetSlot:chosenSlot,
          }),enemy);
        }
      }
      const dx=aim?aim.x-enemy.x:0,dz=aim?aim.z-enemy.z:0,distance=aim?Math.hypot(dx,dz):Infinity,stats=enemy.definition.combat;
      if(enemy.state==='ranged-shot'){
        this.emitEnemyProjectileRequests(enemy);enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
        if(enemy.frameTime+1e-9>=this.duration(enemy)){
          enemy.engaged=false;this.setAction(enemy,'idle',0);
          if(enemy.team===3)enemy.plan=0;
        }
        continue;
      }
      if(enemy.state==='ranged-brake'&&enemy.frameTime+1e-9<this.duration(enemy)){
        this.stepEnemySlideMotion(enemy,dt);enemy.frameTime+=dt;continue;
      }
      if(['ranged-brake','ranged-align','ranged-hold'].includes(enemy.state)){
        if(enemy.team===3&&(!designated||designated.hp<=0)){
          enemy.plan=0;enemy.planTarget=-1;
          this.setAction(enemy,'idle',0);
          continue;
        }
        const aimEligible=aim?.isBaseMercenary
          ?(aim.active&&aim.hp>0&&aim.group!==22)
          :nativeEnemyTargetEligible(aim?.group??this.playerPose.group,aim?.protection??this.recoveryProtected);
        if(!aim||(enemy.state==='ranged-hold'&&(distance>Number(enemy.definition.fields[29])||(enemy.team!==3&&!aimEligible)))){
          enemy.engaged=false;
          this.setAction(enemy,'idle',0);
          continue;
        }
        const wasAligning=enemy.state==='ranged-align';
        this.resolveEnemyRangedAim(enemy,aim);
        if(wasAligning&&enemy.state==='ranged-align'){
          this.navigateEnemy(enemy,nativeEnemyLocomotionTravel(enemy.model.motion,47)*SETTINGS.updatesPerSecond*dt,aim);
          this.advanceEnemyIdleFrame(enemy,dt);
        }else if(enemy.state==='ranged-hold'&&enemy.group!==3){
          if(ENEMY_LOOPING_GROUPS.has(enemy.group))this.advanceEnemyIdleFrame(enemy,dt);
          else enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
        }
        continue;
      }
      if(enemy.state==='brake'||enemy.state==='brake-idle'){
        //5f3630 uses brake3 for both a walk transition and a plan0 stop.
        this.stepEnemySlideMotion(enemy,dt);
        enemy.frameTime+=dt*npcDeathPlaybackRate(enemy);
        if(enemy.frameTime+1e-9>=this.duration(enemy)){
          if(enemy.state==='brake-idle')this.setAction(enemy,'idle',0);
          else this.setAction(enemy,'chase',1);
        }
        continue;
      }
      if(enemy.state==='guard'){
        if(enemy.group===27){
          enemy.frameTime+=dt;
          if(enemy.frameTime+1e-9>=this.duration(enemy))this.setAction(enemy,'guard',28);
        }else if(enemy.group===28){
          if(enemy.guardPushback){
            // Native5ff6a0/5fd0c0: step BON clip28 float (scale1.0) along current
            // 8-way facing while pushback712ac!=0, without steering or detouring.
            this.stepEnemyReactionMotion(enemy,dt);
          }
          if(this.pollEnemyGuardThreat(enemy)===-1&&(enemy.team!==3||this.pollMercenaryGuard(enemy,true)===-1)){
            this.setAction(enemy,'guard',29);
            this.record({type:'enemy-guard-release',id:enemy.id,group:29});
          }else this.advanceEnemyIdleFrame(enemy,dt);
        }else if(enemy.group===29){
          enemy.frameTime+=dt;
          if(enemy.frameTime+1e-9>=this.duration(enemy)){
            if(enemy.engaged)enemy.jumpDecision=true;
            this.setAction(enemy,'idle',0);
          }
        }
        continue;
      }
      if(enemy.state==='jump'){
        const flight=enemy.flight;
        if(flight.followupJump===4&&flight.group===5){
          this.setAction(enemy,'jump',4);flight.group=4;flight.age=0;
          continue;
        }
        enemy.frameTime+=dt;
        if(Math.floor((flight.age+1e-9)*SETTINGS.updatesPerSecond)>=flight.attackAt){
          //5f3630 plans6/7 can pick the fixed-heading dive. Plan8 always uses13.
          const chance=stats.airSpecialChance??Number(enemy.definition.fields?.[54]??0);
          const dive=flight.group!==6&&nativeRandMod(this.random,100)<chance&&enemy.model.motion.groups[41]?.length;
          if(!dive)this.faceTarget(enemy,aim);
          this.setAction(enemy,'air-attack',dive?41:flight.group+7);
          this.record({type:'enemy-jump-attack',id:enemy.id,group:enemy.group,y:enemy.y});
        }
      }
      if(enemy.state==='attack'||enemy.state==='air-attack'){
        const special=nativeEnemySpecial(enemy.definition,enemy.group);
        if(enemy.group===14||(special&&!special.stationary)){
          // Finite slides use the current BON float along current facing.
          //5fec40 can suppress special travel independently of its hit frames.
          this.stepEnemySlideMotion(enemy,dt);
        }
        receivedNpcHits=this.checkEnemyActiveMeleeContact(enemy,special,receivedNpcHits);
        enemy.frameTime+=dt;
        if(enemy.frameTime+1e-9>=this.duration(enemy)&&enemy.state==='attack'){
          // Plan 13 can retain the owner slot through a mercenary special.
          // The owner resolves to SectorSimulation, with the separate player BON.
          const npcTarget=enemy.planTarget>=8?designated:null;
          const aimModel=npcTarget?npcTarget.model:(aim?(aim.model??(aim!==this.player?this.remotePlayerModel(aim):this.playerModel)):this.playerModel);
          const radius=aimModel?.motion?.radius?aimModel.motion.radius*(npcTarget?.scale??1):this.playerModel.motion.radius;
          const ledger=npcTarget?enemy.npcContactActions?.get(npcTarget.id):enemy.targetAction;
          const next=aim?nativeEnemyComboContinuation(enemy.group,enemy.comboStage,ledger,distance,stats.meleeRange*enemy.scale+radius/2):0;
          if(next){
            if(!this.tryEnemyAirCounter(enemy,npcTarget??(aim===this.player?this.playerPose:aim))){
              this.faceTarget(enemy,aim);
              this.setAction(enemy,'attack',next===10?nativeEnemyAlternateFinisher(enemy.alternate36,enemy.alternate40):next);
            }
          }else{
            if(special)enemy.engaged=false;
            else if(![14,39].includes(enemy.group))enemy.missed=!enemy.hit;
            enemy.jumpDecision=true;this.setAction(enemy,'idle',0);
            if(enemy.team===3)enemy.plan=0;
          }
        }
      }else if(enemy.state!=='jump'){
        if(enemy.group===0)receivedNpcHits=this.checkEnemyActiveMeleeContact(enemy,null,receivedNpcHits);
        if(enemy.id>=128){
          this.stepMercenaryPlan(enemy,target,dt);
          continue;
        }
        if(this.rule===3&&!enemy.isBaseObjective&&(this.authorityMode==='server'||enemy.ownerSlot===this.localPlayerSlot)&&this.stepBaseAllyPlan(enemy,dt)){
          continue;
        }
        if(this.multiplayerEnabled&&enemy.id<128){
          if((enemy.group===0||(!enemy.fleeing&&enemy.state==='chase'&&enemy.group===1))&&this.tryEnemyGuard(enemy))continue;
          if(!aim){
            if(enemy.engaged){enemy.engaged=false;enemy.fleeing=false;this.record({type:'lost-target',id:enemy.id});}
            if(enemy.group===2)this.setAction(enemy,'brake-idle',3);
            else{if(enemy.group!==0)this.setAction(enemy,'idle',0);this.advanceEnemyIdleFrame(enemy,dt);}
            continue;
          }
          const aimDead=aim===this.player?this.dead:(aim.dead||aim.hp<=0);
          const aimGroup=aim===this.player?this.playerPose.group:aim.group;
          const aimProtection=aim===this.player?this.recoveryProtected:aim.protection;
          const targetEligiblePlayer=!enemy.fleeing&&!aimDead&&nativeEnemyTargetEligible(aimGroup,aimProtection);
          if(!enemy.fleeing&&!targetEligiblePlayer){
            enemy.engaged=false;
            if(enemy.group===2)this.setAction(enemy,'brake-idle',3);
            else{if(enemy.group!==0)this.setAction(enemy,'idle',0);this.advanceEnemyIdleFrame(enemy,dt);}
            continue;
          }
          if(!enemy.engaged&&slotTarget){enemy.engaged=true;enemy.jumpDecision=true;this.faceTarget(enemy,aim);this.record({type:'aggro',id:enemy.id});}
        }else{
          if(!aim){this.advanceEnemyIdleFrame(enemy,dt);continue;}
          if((enemy.group===0||(!enemy.fleeing&&enemy.state==='chase'&&enemy.group===1))&&this.tryEnemyGuard(enemy))continue;
          //5f2dd0 cannot acquire a recovering player. The ordinary pursuit
          //decision in5f3630 plan2 also drops its plan on the same exclusions.
          if(!enemy.fleeing&&!nativeEnemyTargetEligible(this.playerPose.group,this.recoveryProtected)){
            enemy.engaged=false;
            if(enemy.group===2)this.setAction(enemy,'brake-idle',3);
            else{
              if(enemy.group!==0)this.setAction(enemy,'idle',0);
              this.advanceEnemyIdleFrame(enemy,dt);
            }
            continue;
          }
        }
        let acquiredFlee=false;
        if(!enemy.engaged&&enemy.id<128&&this.enemyPlayerInDetectionRange(enemy)){
          const fleeChance=stats.fleeChance??Number(enemy.definition.fields?.[50]??0);
          enemy.engaged=true;
          if(nativeEnemyFleeRoll(fleeChance,this.random)){
            enemy.fleeing=true;enemy.navigationBlocked=false;enemy.jumpDecision=false;
            this.record({type:'aggro',id:enemy.id});
            this.record({type:'enemy-flee',id:enemy.id});
            acquiredFlee=true;
          }else{
            enemy.jumpDecision=true;this.faceTarget(enemy,aim);this.record({type:'aggro',id:enemy.id});
          }
        }
        if(enemy.fleeing){
          // Native5f3630 case10: run2 away until float32 XZ distance>pursuitRange
          // or5fb3b0 sets NPC+d10!=0, then return to idle0 and clear target=-1.
          if(nativeEnemyFleeEnded(distance,stats.pursuitRange,enemy.navigationBlocked)){
            const reason=enemy.navigationBlocked?'blocked':'pursuit-range';
            enemy.engaged=false;enemy.navigationBlocked=false;
            this.setAction(enemy,'idle',0);
            this.record({type:'enemy-flee-ended',id:enemy.id,reason});
          }else{
            if(acquiredFlee||enemy.group!==2){
              this.faceTarget(enemy,aim);enemy.facingAt=this.time;
              this.setAction(enemy,'flee',2);enemy.navigationBlocked=false;
            }
            this.navigateEnemy(enemy,nativeEnemyLocomotionTravel(enemy.model.motion,2)*SETTINGS.updatesPerSecond*dt,aim);
            this.advanceEnemyIdleFrame(enemy,dt);
          }
          continue;
        }
        if(enemy.engaged&&this.tryEnemyRangedPlan(enemy,distance,aim))continue;
        if(enemy.engaged&&distance>stats.pursuitRange){enemy.engaged=false;this.record({type:'lost-target',id:enemy.id});}
        if(enemy.engaged){
          if(enemy.facingAt==null)this.faceTarget(enemy,aim);
          const aimRadius=aim!==this.player?((aim.model??this.remotePlayerModel(aim))?.motion?.radius??this.playerModel.motion.radius):this.playerModel.motion.radius;
          if(enemy.stationary){
            const reach=stats.meleeRange>0?stats.meleeRange*enemy.scale+aimRadius/2:0;
            if(reach>0&&Math.fround(distance)<reach&&!this.tryEnemyAirCounter(enemy,aim)){
              this.faceTarget(enemy,aim);this.setAction(enemy,'attack',7);
            }else{if(enemy.group!==0)this.setAction(enemy,'idle',0);this.advanceEnemyIdleFrame(enemy,dt);}
            continue;
          }
          if(enemy.jumpDecision){
            enemy.jumpDecision=false;
            // Native396 case1: one decision on acquisition/re-engagement, not
            // a20% roll on every rendered frame. Ordinary moving/stationary jumps.
            if(distance<(stats.jumpRange??Number(enemy.definition.fields[31]))&&stats.jumpAttackChance>0&&Math.floor(this.random()*100)<stats.jumpAttackChance&&this.startJump(enemy,distance))continue;
          }
          //5f3630 walk plan3 uses the authored reach. The browser approach
          //after a miss can help close the gap on its adapted map collision,
          //but a failed approach must allow a retry within native reach.
          const reach=stats.meleeRange*enemy.scale+aimRadius/2;
          const withinReach=Math.fround(distance)<reach;
          const closeAfterMiss=enemy.missed&&distance>=(enemy.model.motion.radius*enemy.scale+aimRadius)/2+5;
          let attackNow=withinReach&&!closeAfterMiss;
          if(!attackNow){
            // Native5f3630 cases2/4/5/8/9 choose a run plan once, and retain it
            // while approaching: plan0 brakes3 at walkRange, plan2 jumps6 at
            // runJumpRange, and plan1 enters running attack14 at jumpRange.
            let group=1;
            if(enemy.group===2&&enemy.runPlan!=null){
              const approach=nativeEnemyRunApproachAction(enemy.runPlan,distance,{walkRange:stats.walkRange,jumpRange:stats.jumpRange??Number(enemy.definition.fields[31]),runJumpRange:stats.runJumpRange});
              if(approach===3){this.setAction(enemy,'brake',3);this.record({type:'enemy-brake',id:enemy.id});continue;}
              if(approach===6&&this.startJump(enemy,distance,6))continue;
              if(approach===14&&enemy.model.motion.groups[14]?.length&&nativeEnemyGroupHasSlide(enemy.model.motion,14)){
                this.faceTarget(enemy,aim);this.setAction(enemy,'attack',14);
                this.record({type:'enemy-run-attack',id:enemy.id,group:14});continue;
              }
              group=2;
            }else if(distance>=stats.walkRange){
              enemy.runPlan=Math.floor(this.random()*100)<stats.timidityChance?0:Math.floor(this.random()*100)<stats.jumpAttackChance?2:1;
              group=2;this.record({type:'enemy-run',id:enemy.id,plan:enemy.runPlan});
            }
            if(enemy.group!==group)this.setAction(enemy,'chase',group);else enemy.state='chase';
            const rate=nativeEnemyLocomotionTravel(enemy.model.motion,group);
            const moved=this.navigateEnemy(enemy,rate*SETTINGS.updatesPerSecond*dt,aim);
            if(withinReach&&!enemy.pendingObstacleJump){
              const distanceAfter=Math.fround(Math.hypot(aim.x-enemy.x,aim.z-enemy.z));
              attackNow=distanceAfter<reach&&(!moved||distanceAfter>=Math.fround(distance));
            }
            if(!attackNow)this.advanceEnemyIdleFrame(enemy,dt);
          }
          if(attackNow&&!this.tryEnemyAirCounter(enemy,aim)){this.faceTarget(enemy,aim);this.setAction(enemy,'attack',7);}
        }else{if(enemy.group!==0)this.setAction(enemy,'idle',0);this.advanceEnemyIdleFrame(enemy,dt);}
      }
      if(enemy.flight&&['jump','air-attack'].includes(enemy.state)&&enemy.flight.group!==4&&enemy.group!==41){
        const rate=nativeEnemyLocomotionTravel(enemy.model.motion,enemy.flight.group);
        this.navigateEnemy(enemy,rate*SETTINGS.updatesPerSecond*dt,aim);
      }
    }
    this.enemyExpandedTargetRadius=false;
    // Native5ef680 calls the NPC AI before testing18/1c. In particular, an
    // already-armed flag at21->0 prevents rearming even if it expires this tick.
    for(const enemy of orderedEnemies)if(enemy.active){
      if(enemy.protectionActive&&nativeEnemyProtectionExpired(enemy.protectionDeadlineMs,Math.floor(this.time*1000+1e-6)))enemy.protectionActive=false;
      const special=nativeEnemySpecial(enemy.definition,enemy.group);
      if(nativeEnemyHasActionArmor(enemy.group,enemy.alternate36)||nativeEnemyFinisherProtection(enemy.group,enemy.alternate36)||(special&&this.isEnemyGrounded(enemy)&&!special.vulnerable))enemy.protectionActive=true;
      if(this.multiplayerEnabled&&enemy.ownerSlot===this.localPlayerSlot&&enemy.id<128&&enemy.hp>0){
        const rawDir=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing),false);
        const dir=rawDir<0?0:rawDir;
        if(enemy.group===0&&enemy.lastBroadcastDirection===undefined)enemy.lastBroadcastDirection=dir;
        const movingGroup=[1,2,4,5,6,11,12,13,14,47].includes(enemy.group);
        if(dir!==enemy.lastBroadcastDirection||(movingGroup&&authoredTickEdge&&(this.gearTick-(enemy.lastBroadcastTick??-1))>=6)){
          this.queueNpcPose(enemy);
        }
      }
    }
    if(this.authorityMode==='server'){
      this.drainNpcMeleeReceives();
      this.stepEnemyProjectiles(dt,projectileReceives);
      for(const receive of projectileReceives)receive();
    }
    // Resolve a player swing once per target/action, even when a BON marker spans
    // multiple frames. Reactions and dead bodies cannot continue dealing damage.
    const p=this.player;
    if(this.authorityMode!=='server'&&!this.dead&&!this.completed&&!this.playerReaction&&![FIELD_GUN_ACTION,27,28,29].includes(p.group)&&this.playerModel.motion.frameMetadata[clipFrame(this.playerModel,p)][0]){
      for(const enemy of this.enemies){
        if(!this.canStrikeEnemy(enemy)||this.playerHits.has(enemy.id))continue;
        if(sweptAttackHit(this.playerModel,p,enemy.model,enemy,dt)){
          this.playerHits.add(enemy.id);
          this.strikeEnemy(enemy);
        }
      }
      if(this.isPvpRule()){
        for(const remote of this.remotePlayers.values()){
          const hitKey='p:'+remote.slot;
          if(!this.canStrikeRemotePlayer(remote)||this.playerHits.has(hitKey))continue;
          const remoteModel=this.remotePlayerModel(remote);
          if(remoteModel&&sweptAttackHit(this.playerModel,p,remoteModel,remote,dt)){
            this.playerHits.add(hitKey);
            this.strikeRemotePlayer(remote);
          }
        }
      }
      if(this.world?.pushableObjects?.length){
        const facingDx=-Math.sin(p.facing),facingDz=-Math.cos(p.facing);
        const reach=this.playerModel.motion.radius*1.2+55;
        const probeX=p.x+facingDx*reach*0.5,probeZ=p.z+facingDz*reach*0.5,probeR=p.radius+reach*0.5;
        const attackBase=nativeSectorAttackBase(this.character,p.group,{fields:Array(15).fill('0')},{transformed:this.transformed,scale:1});
        const strikeDamage=nativeActiveSkillDamage(attackBase,p.group,p.activeSkillFlags);
        for(const obj of this.world.pushableObjects){
          const hitKey='pushable:'+obj.instanceIndex;
          if(this.playerHits.has(hitKey))continue;
          const wb=this.world.pushableWorldBounds(obj);
          if(p.y>wb.maxY+SETTINGS.stepHeight)continue;
          const nearX=Math.max(wb.minX,Math.min(probeX,wb.maxX));
          const nearZ=Math.max(wb.minZ,Math.min(probeZ,wb.maxZ));
          if(Math.hypot(probeX-nearX,probeZ-nearZ)>probeR)continue;
          this.playerHits.add(hitKey);
          const pushed=this.world.hitPushableObject(obj.instanceIndex,facingDx,facingDz,strikeDamage);
          if(pushed){
            const frame=Math.max(0,Math.floor(this.playerPose.frameTime*SETTINGS.updatesPerSecond));
            if(this.multiplayerEnabled){
              this.queueMatchPacket(nativePushableObjectHitPacket({
                slot:this.localPlayerSlot,
                group:this.playerPose.group,
                frame,
                matrix:pushed.matrix,
                objId:pushed.objId,
                instanceIndex:pushed.instanceIndex,
                defaultSpeed:pushed.cfg.defaultSpeed,
                power:pushed.cfg.power,
                dir:[pushed.dirX,0,pushed.dirZ],
                speed:pushed.speed,
                friction:pushed.cfg.friction,
                minSpeed:pushed.cfg.minSpeed,
              }));
            }
            const center=this.world.pushableWorldBounds(pushed);
            this.onPushableSound?.(pushed.cfg.crashSound,{x:center.cx,y:pushed.y,z:center.cz});
            this.record({type:'pushable-object-hit',instanceIndex:pushed.instanceIndex,speed:pushed.speed,dir:[pushed.dirX,0,pushed.dirZ],damage:strikeDamage,crashSound:pushed.cfg.crashSound});
          }
        }
      }
      if(this.world?.conveyor?.switchGroup===0){
        const types=TYPES[this.playerModel.motion.frameMetadata[clipFrame(this.playerModel,p)][0]];
        if(types){
          const points=this.playerModel.motion.references.filter(reference=>types.includes(reference.type))
            .flatMap(reference=>[...worldReference(this.playerModel,p,reference,true),...worldReference(this.playerModel,p,reference)]);
          const control=this.world.conveyor.switches.find(({volumes})=>volumes.some(volume=>
            p.y+50<volume.height&&points.some(([x,y,z])=>containsVolume(volume,x,z,0,y))));
          if(control){
            const direction=this.world.conveyor.direction===1?2:this.world.conveyor.direction===2?1:control.resource-1;
            if(this.world.activateConveyor(direction)){
              this.queueMatchPacket(encodeBattleConveyorSwitch({slot:this.localPlayerSlot,direction}));
              this.record({type:'battle-conveyor-switch',direction});
            }
          }
        }
      }
    }
    this.updateProgression();
    this.enforceForwardProgression();
    if(this.rule===3)this.stepBaseHudAndClamping(dt);
    if(this.authorityMode!=='server'&&this.rule===3&&this.dead&&!this.completed&&!this.timedOut){
      if(this.pvpRespawnAt==null){
        const deaths=this.slotDeaths?.[this.localPlayerSlot]??this.deaths??0;
        const limit=this.baseRespawnConfig?.revivalLimit??0;
        if(!(limit>0&&deaths+1>=limit)){
          const dur=this.baseRespawnDuration(deaths,false);
          this.pvpRespawnDuration=dur;
          this.pvpRespawnAt=this.time+dur;
        }
      }
      if(this.pvpRespawnAt!=null&&this.time+1e-9>=this.pvpRespawnAt)this.respawnLocalPvpPlayer();
    }else if(this.authorityMode!=='server'&&(this.rule===0||this.rule===1)&&!this.completed&&!this.timedOut){
      // Native CBattlePlay elimination rules: dead players stay eliminated;
      // Individual (0) ends when <= 1 player survives; Team (1) ends when one team is wiped out.
      const peers=[...this.remotePlayers.values()];
      const localAlive=!this.dead;
      const localDownReady=!this.dead||this.defeatReady;
      const peerDown=r=>Boolean(r.dead||r.confirmedDown||r.hp<=0);
      const peerDownReady=r=>!peerDown(r)||Boolean(r.deathClipComplete||r.confirmedDown||r.voidDefeat);
      if(this.rule===0){
        const total=1+peers.length;
        const aliveCount=(localAlive?1:0)+peers.filter(r=>!peerDown(r)).length;
        const finished=total>=2?aliveCount<=1:aliveCount===0;
        if(finished&&localDownReady&&peers.every(peerDownReady)){
          this.completed=true;
          this.outcome=localAlive?'clear':'die';
        }
      }else{
        const myTeam=this.playerTeam(this.localPlayerSlot,this.localPlayerPosition);
        let t1Total=myTeam===1?1:0,t2Total=myTeam===2?1:0;
        let t1Alive=myTeam===1&&localAlive?1:0,t2Alive=myTeam===2&&localAlive?1:0;
        for(const r of peers){
          const rt=this.playerTeam(r.slot,r.position);
          if(rt===1){t1Total++;if(!peerDown(r))t1Alive++;}
          else{t2Total++;if(!peerDown(r))t2Alive++;}
        }
        const bothPresent=t1Total>0&&t2Total>0;
        const finished=bothPresent?(t1Alive===0||t2Alive===0):(t1Alive+t2Alive===0);
        if(finished&&localDownReady&&peers.every(peerDownReady)){
          const winnerTeam=t1Alive>0&&t2Alive===0?1:(t2Alive>0&&t1Alive===0?2:0);
          this.completed=true;
          this.outcome=(winnerTeam>0&&myTeam===winnerTeam)?'clear':'die';
        }
      }
    }
    this.transformPreview?.afterStep();
    this._lastAuthoredStepTick=this.gearTick;
    this.authoredTickFloat=(this.authoredTickFloat??this.gearTick)+authoredStep;
    this.gearTick=Math.floor(this.authoredTickFloat+1e-9);
  }
  stepLocalPlayerReaction(dt,ctx=this){
    if(ctx.voidDefeat||!ctx.playerReaction)return;
    const hadReaction=true;
    const reaction=ctx.playerReaction;
    const p=ctx.player,motion=ctx.playerModel.motion,motionOrigin={x:p.x,z:p.z};let proposedY=null,stationary=true,proposedObj=null;
    if(PLAYER_RECOIL.includes(reaction.group)){
      proposedY=nativePlayerHeightStep(motion,reaction.group,reaction.frameTime,dt,p.y);
      const distance=motion.nativeParameters[recoilParameter(reaction.group)]*SETTINGS.updatesPerSecond*dt;
      stationary=distance===0||(reaction.push[0]===0&&reaction.push[1]===0);
      if(!stationary&&p.sectorNpcContact&&this.world.volumes){
        const x=p.x+reaction.push[0]*distance,z=p.z+reaction.push[1]*distance,mapY=proposedY<5?0:proposedY;
        const flu=nativeFluContact(this.world.volumes,x,z,p.y,mapY,p.radius);
        const mixed=p.mixedNpcFluResponse(x,z,p.y,mapY,reaction.group,flu,false,motionOrigin);
        if(mixed?.objType)proposedObj=mixed;
      }
      if(!proposedObj)p.move(...reaction.push,distance,(x,z)=>{
        const mapY=proposedY<5?0:proposedY;
        const flu=this.world.volumes?nativeFluContact(this.world.volumes,x,z,p.y,mapY,p.radius):null;
        const mixed=p.mixedNpcFluResponse(x,z,p.y,mapY,reaction.group,flu,stationary,motionOrigin);
        if(mixed?.landing||mixed?.objType)return mapY;
        const fluType=flu?.type;
        const type3=fluType===5||((recoilSideParameter(reaction.group)||recoilDefaultSide(reaction.group))&&fluType===3);
        if(!type3&&(this.world.playerFluLanding?.(x,z,p.y,mapY,p.radius)??this.world.playerMapLanding?.(x,z,p.y,mapY,p.radius)))return mapY;
        const floor=p.floorAt(x,z,Math.max(p.y,proposedY)+SETTINGS.stepHeight,p.y);
        return Number.isFinite(floor)&&proposedY-floor<5?floor:proposedY;
      });
    }else if([15,16,71].includes(reaction.group)&&reaction.slide){
      const slideClip=motion.groups[reaction.group];
      const tick=slideClip?Math.min(slideClip.length-1,Math.floor((reaction.frameTime+1e-9)*SETTINGS.updatesPerSecond)):0;
      const raw=slideClip&&motion.frameMovementParameters?(motion.frameMovementParameters[slideClip.first+tick]??0):0;
      const stepDist=Math.max(0,-raw)*SETTINGS.updatesPerSecond*dt;
      if(stepDist>0){stationary=reaction.push[0]===0&&reaction.push[1]===0;p.move(...reaction.push,stepDist);}
    }
    const mapLanding=this.stepPlayerHeight(reaction,proposedY,motionOrigin,p,motion,dt,stationary,proposedObj);reaction.frameTime+=dt;
    const reactionClip=motion.groups[reaction.group];
    if(!reactionClip){ctx.playerReaction=null;}
    else{
    const duration=reactionClip.length/SETTINGS.updatesPerSecond;
    const complete=reaction.frameTime+1e-9>=duration;
    if(mapLanding?.kind==='flu-type5'){
      if(complete)this.finishRecoilLanding(reaction,ctx);
    }else if(mapLanding?.kind==='flu-type3'){
      if(complete&&(mapLanding.external||p.y<=5))this.finishRecoilLanding(reaction,ctx);
    }else if(mapLanding?.kind==='stationary-body'){
      if(complete)this.finishRecoilLanding(reaction,ctx);
    }else if(mapLanding?.kind==='mixed-obj'){
      if(complete&&mapLanding.recover)this.finishRecoilLanding(reaction,ctx);
    }else if(mapLanding?.kind==='actor-top-blocked'){
      // 5dcbe0 finalizes a completed recoil when blocked on an NPC top.
      // Retrying descent from NPC Y+150 can repeat this contact forever.
      if(complete)this.finishRecoilLanding(reaction,ctx);
    }else if(PLAYER_RECOIL.includes(reaction.group)&&(mapLanding?.waitForClip?complete:p.grounded&&(mapLanding||complete))){
      p.grounded=true;
      if(ctx===this)this.triggerHolodeckTileLanding(reaction.group);
      else ctx.onHolodeckLanding?.(reaction.group);
      this.record({type:'player-recoil-landed',group:reaction.group,updates:Math.round(reaction.frameTime*SETTINGS.updatesPerSecond),y:p.y,support:mapLanding?'map-volume':'floor'});
      this.finishRecoilLanding(reaction,ctx);
    }
    else if(complete){
      if([15,16,36,71].includes(reaction.group)){if(reaction.group===36)p.frameTime=0;ctx.playerReaction=null;}
      else if(reaction.group===20){reaction.group=(ctx.hp<=0)?22:21;reaction.frameTime=0;}
      else if(reaction.group===21&&ctx.hp>0){
        if(ctx.deferredRecoveryAction===30){
          ctx.deferredRecoveryAction=null;reaction.group=30;reaction.frameTime=0;
          this.record({type:'player-recovery-action',action:30});
        }else{
          ctx.playerReaction=null;
          ctx.playerProtectionUntil=this.time+this.nativeProtectionDuration();
        }
      }
      else if(reaction.group===30){
        ctx.recoveryAction30Completions++;
        if(ctx.recoveryAction30Completions>1){
          ctx.recoveryAction30Completions=0;ctx.deferredRecoveryAction=null;
          ctx.playerReaction=null;p.frameTime=0;
          this.record({type:'player-recovery-action',action:0});
        }else reaction.frameTime=0;
      }
    }
    }
    if(ctx===this&&hadReaction&&!ctx.playerReaction&&this.multiplayerEnabled)this.queuePlayerPose({forceRefresh:true});
  }
  stepLocalTransformGauge(authoredStep){
    if(this.maxTransformGauge){
      if(this.transformed||this.transformPreview?.enabled){
        const state=this.transformPreview?.enabled?this.transformPreview.state():{value:this.transformGauge,capacity:this.maxTransformGauge,action:this.playerPose.group,
          transformed:true,deathComplete:this.defeatReady,efficiencyAbility:this.character.transformEfficiencyAbility};
        const next=nativeTransformGaugeTick(this.transformationRules,state,authoredStep);
        this.transformGauge=next.value;
        if(next.request){this.record({type:'transform-return-request',...next.request});this.transformPreview?.dispatchRequest(next.request);}
      }else if(!this.defeatReady&&this.playerPose.group!==69)this.transformGauge=nativeTransformRecharge(this.transformGaugeContract,this.transformGauge,this.maxTransformGauge,authoredStep);
    }
  }
  baseRespawnDuration(deaths=0,isNpc=false){
    const cfg=this.baseRespawnConfig??nativeBaseMapRespawnFields(this.mapRecord);
    if(this.rule!==3)return 3.0;
    const base=isNpc?cfg.npcRespawnBase:cfg.playerRespawnBase;
    const step=isNpc?cfg.npcRespawnStep:cfg.playerRespawnStep;
    return base>0?base+step*Math.max(0,deaths):3.0;
  }
  stepBaseHudAndClamping(dt=1/SETTINGS.updatesPerSecond){
    const rawStep=authoredStepScale(dt);
    if(this.baseWarningTick>=0){
      this.baseWarningTick+=rawStep;
      if(this.baseWarningTick>14)this.baseWarningTick=-1;
    }
    for(let s=0;s<8;s++){
      if(this.basePlayerCommandTicks[s]>=0){
        this.basePlayerCommandTicks[s]+=rawStep;
        if(this.basePlayerCommandTicks[s]>64)this.basePlayerCommandTicks[s]=-1;
      }
      if(this.baseNpcCommandTicks[s]>=0){
        this.baseNpcCommandTicks[s]+=rawStep;
        if(this.baseNpcCommandTicks[s]>64)this.baseNpcCommandTicks[s]=-1;
      }
    }
    for(const enemy of this.enemies){
      if(enemy.isBaseObjective)continue;
      if(enemy.active&&enemy.hp<=0){
        enemy.deadAt??=this.time;
        enemy.respawnDuration??=this.baseRespawnDuration(enemy.respawnCount??0,true);
      }else if(enemy.active&&enemy.hp>0&&enemy.deadAt!=null){
        enemy.deadAt=null;
        enemy.respawnDuration=0;
        enemy.respawnCount=(enemy.respawnCount??0)+1;
      }
    }
    for(const team of [1,2]){
      let hpSum=0,maxSum=0,count=0;
      for(const enemy of this.enemies){
        if(!enemy.isBaseObjective||enemy.baseTeam!==team)continue;
        hpSum+=Math.max(0,enemy.hp);
        maxSum+=Math.max(0,enemy.maxHp);
        count++;
      }
      if(!count||!(maxSum>0))continue;
      const ratio=Math.max(0,hpSum/count)/(maxSum/count);
      const mult=baseHpMaxMultiplier(ratio);
      if(mult<this.baseTeamHpMultiplier[team-1]){
        this.onServerBaseTeamHpScale?.(team,mult);
        if(!this.dead&&this.hp>0&&this.playerTeam(this.localPlayerSlot,this.localPlayerPosition)===team){
          const cap=Math.trunc(this.maxHp*mult);
          if(this.hp>cap)this.hp=cap;
        }
        for(const remote of this.remotePlayers.values()){
          if(!remote.dead&&remote.hp>0&&this.playerTeam(remote.slot,remote.position??0)===team){
            const cap=Math.trunc(remote.maxHp*mult);
            if(remote.hp>cap)remote.hp=cap;
          }
        }
        for(const enemy of this.enemies){
          if(enemy.active&&!enemy.isBaseObjective&&enemy.hp>0&&this.actorBaseTeam(enemy)===team){
            const cap=Math.trunc(enemy.maxHp*mult);
            if(enemy.hp>cap)enemy.hp=cap;
          }
        }
      }
      this.baseTeamHpMultiplier[team-1]=mult;
    }
  }
  allCombatPlayers(){
    if(this.authorityMode==='server'&&this.serverPlayersProvider){
      return this.serverPlayersProvider().sort((a,b)=>a.slot-b.slot);
    }
    const localPose=this.playerPose;
    const players=[{
      slot:this.localPlayerSlot,local:true,position:this.localPlayerPosition,name:this.character.name,type:this.character.type,level:this.character.level,
      x:localPose.x,y:localPose.y,z:localPose.z,facing:localPose.facing,group:localPose.group,frameTime:localPose.frameTime,
      hp:this.hp,maxHp:this.maxHp,transformed:this.transformed,dead:this.defeatReady,protection:this.recoveryProtected,
      deaths:this.slotDeaths?.[this.localPlayerSlot]??this.deaths??0,
      pvpRespawnAt:this.pvpRespawnAt,pvpRespawnDuration:this.pvpRespawnDuration,
      command:this.baseCommands?.[this.localPlayerSlot]??3,
      model:this.playerModel,
    }];
    for(const remote of this.remotePlayers.values()){
      players.push({
        ...remote,local:false,protection:this.time+1e-9<(remote.protectionUntil??0),
        deaths:this.slotDeaths?.[remote.slot]??0,
        command:this.baseCommands?.[remote.slot]??3,
        model:this.remotePlayerModel(remote),
      });
    }
    return players.sort((a,b)=>a.slot-b.slot);
  }
  acceptNpcGenerationPacket(pkt,bytes){
    const target=this.enemies.find(enemy=>enemy.id===(pkt.npcId??pkt.targetId));
    if(!target)return false;
    const targetGeneration=pkt.targetGeneration??0;
    const currentTarget=target.reborn??0;
    if(targetGeneration<currentTarget)return false;
    let future=targetGeneration>currentTarget;
    if(pkt.kind==='npc-npc-hit'){
      const source=this.enemies.find(enemy=>enemy.id===pkt.sourceId);
      if(!source)return false;
      const sourceGeneration=pkt.sourceGeneration??0;
      const currentSource=source.reborn??0;
      if(sourceGeneration<currentSource)return false;
      future||=sourceGeneration>currentSource;
    }
    if(future&&this.pendingNpcGenerationPackets.length<100)this.pendingNpcGenerationPackets.push(bytes);
    return !future;
  }
  baseRoomStatAverages(){
    if(this.authorityMode==='server'&&this.serverPlayersProvider){
      return nativeBaseRoomStatAverages(this.serverPlayersProvider());
    }
    const remotes=this.remotePlayers.size?Array.from(this.remotePlayers.values()):(this.initialRemotePlayers??[]);
    const players=[this.character,...remotes.map(r=>r.character??r)];
    return nativeBaseRoomStatAverages(players);
  }
  stepBaseNpcHealing(dt){
    if(this.rule!==3||this.completed||this.timedOut||this.authorityMode==='client')return;
    this.baseHealAccumulatorSec=(this.baseHealAccumulatorSec??0)+dt;
    while(this.baseHealAccumulatorSec+1e-9>=1){
      this.baseHealAccumulatorSec-=1;
      for(const enemy of this.enemies){
        if(enemy.id>=128||!enemy.active||enemy.hp<=0||!(enemy.isBaseObjective||enemy.isBaseMercenary))continue;
        const team=this.actorBaseTeam(enemy);
        const teamHpScale=(team===1||team===2)?(this.baseTeamHpMultiplier?.[team-1]??1):1;
        const step=nativeBaseNpcHealStep({
          definition:enemy.definition,hp:enemy.hp,maxHp:enemy.maxHp,group:enemy.group,teamHpScale,
        });
        if(step.heal>0){
          enemy.hp=step.nextHp;
          if(enemy.isBaseObjective)enemy.healEpoch=(enemy.healEpoch??0)+1;
          this.record({type:'base-npc-heal',id:enemy.id,heal:step.heal,hp:enemy.hp});
        }
      }
    }
  }
  selectBaseObjectiveTarget(enemy,maxRange=null){
    const fields=enemy.definition?.fields??[];
    const range=Math.fround(maxRange??enemy.definition.combat.detectionRange);
    const upper=Number(fields[26]??0),lower=Number(fields[27]??0);
    let bestDistance=Math.fround(range*range),chosen=null;
    const [,sourceY]=npcDisplayOffset(enemy);
    for(const player of this.allCombatPlayers()){
      if(player.dead||player.hp<=0||player.wsDisconnected||!nativeEnemyTargetEligible(player.group,player.protection))continue;
      if(this.isFriendlyBaseActor(enemy,player.slot,player.position??0))continue;
      const dx=Math.fround(player.x-enemy.x),dy=Math.fround(player.y-enemy.y),dz=Math.fround(player.z-enemy.z);
      if((upper&&dy>upper)||(lower&&dy < -lower))continue;
      const distance=Math.fround(dx*dx+dy*dy+dz*dz);
      if(distance<bestDistance){bestDistance=distance;chosen=player;}
    }
    for(const other of this.enemies){
      if(!other.isBaseMercenary||!other.active||other.hp<=0||other.group===22||other.protectionActive)continue;
      if(this.actorBaseTeam(other)===this.actorBaseTeam(enemy))continue;
      const dx=Math.fround(other.x-enemy.x),dy=Math.fround(other.y-enemy.y),dz=Math.fround(other.z-enemy.z);
      const [,targetY]=npcDisplayOffset(other);
      const displayedY=Math.fround(dy+targetY-sourceY);
      if((upper&&displayedY>upper)||(lower&&displayedY < -lower))continue;
      const distance=Math.fround(dx*dx+dy*dy+dz*dz);
      if(distance<bestDistance){bestDistance=distance;chosen=other;}
    }
    return chosen;
  }
  countNearbyLivingPlayersForEnemy(enemy){
    const radius=Math.fround(Number(enemy?.definition?.fields?.[30]??0)*(enemy?.scale??1));
    if(!(radius>0))return 0;
    const radiusSq=Math.fround(radius*radius);
    let count=0;
    for(const player of this.allCombatPlayers()){
      if(player.dead||player.hp<=0||player.wsDisconnected)continue;
      if(this.isFriendlyBaseActor(enemy,player.slot,player.position??0))continue;
      const dx=Math.fround(player.x-enemy.x),dz=Math.fround(player.z-enemy.z);
      if(Math.fround(dx*dx+dz*dz)<radiusSq)count++;
    }
    return count;
  }
  selectEnemyPlayerTarget(enemy,maxRange=null){
    const fields=enemy.definition.fields,range=Math.fround(maxRange??enemy.definition.combat.detectionRange);
    const alternate=Math.fround(Number(fields?.[33]??0)),altSq=Math.fround(alternate*alternate);
    let bestDistance=Math.fround(range*range),chosen=null;
    for(const player of this.allCombatPlayers()){
      if(player.dead||player.hp<=0||player.wsDisconnected||!nativeEnemyTargetEligible(player.group,player.protection))continue;
      if(this.isFriendlyBaseActor(enemy,player.slot,player.position??0))continue;
      const dx=Math.fround(player.x-enemy.x),dy=Math.fround(player.y-enemy.y),dz=Math.fround(player.z-enemy.z);
      const distance=Math.fround(dx*dx+dy*dy+dz*dz);
      if(distance<bestDistance||(this.enemyExpandedTargetRadius&&distance<altSq)){
        bestDistance=distance;chosen=player;
      }
    }
    return chosen;
  }
  applyMatchPacket(bytes){
    const pkt=decodeNativeMatchPacket(bytes);
    if(!pkt)return null;
    if(pkt.recoveryEpoch!==undefined&&pkt.recoveryEpoch!==this.recoveryEpoch){
      if(pkt.recoveryEpoch>this.recoveryEpoch&&this.remotePlayers.has(pkt.slot)&&this.pendingRecoveryDamage.length<100)
        this.pendingRecoveryDamage.push({bytes,epoch:pkt.recoveryEpoch});
      return pkt;
    }
    if(pkt.slot===this.localPlayerSlot&&pkt.targetSlot!==this.localPlayerSlot)return pkt;
    const remote=this.remotePlayers.get(pkt.slot);
    if(remote){
      const nowMs=Math.floor(this.time*1000+1e-6)>>>0;
      if(remote.wsDisconnected){
        remote.wsDisconnected=false;
        if(this.connectedPeerSlots)this.connectedPeerSlots.add(remote.slot);
        remote.livenessGraceStartMs=nowMs;
        remote.linkStale=false;
        remote.rttSamples=Array.from({length:NATIVE_PEER_RTT_WINDOW},()=>({valid:false,rttMs:0}));
      }
      if(pkt.kind!=='peer-ping'&&pkt.kind!=='peer-pong')remote.lastPacketAt=nowMs;
    }
    if(pkt.kind==='loaded'&&remote){
      remote.loaded=true;
      remote.livenessGraceStartMs=Math.floor(this.time*1000+1e-6)>>>0;
      if(this.gearTick>0)this.queueMatchPoses();
      return pkt;
    }
    if(pkt.kind==='sector-section'&&remote){
      this.applyPeerSection(pkt.section);
      return pkt;
    }
    if(pkt.kind==='peer-ping'&&remote){
      this.queueMatchPacket(encodePeerPongPacket({slot:this.localPlayerSlot,timestamp:pkt.timestamp}));
      return pkt;
    }
    if(pkt.kind==='peer-pong'&&remote){
      const nowMs=Math.floor(this.time*1000+1e-6)>>>0;
      const rttMs=(nowMs-(pkt.timestamp>>>0))>>>0;
      remote.rttMs=rttMs;
      remote.lastPongAt=nowMs;
      remote.rttSamples??=Array.from({length:NATIVE_PEER_RTT_WINDOW},()=>({valid:false,rttMs:0}));
      remote.rttSamples.shift();
      remote.rttSamples.push({valid:true,rttMs});
      remote.linkStale=(this.localWsDisconnected||this.connectedPeerSlots?.has(remote.slot)||remote.wsDisconnected)
        ?false
        :nativePeerLinkStale(remote,nowMs,0);
      return pkt;
    }
    if(pkt.kind==='player-action'&&pkt.opcode===0x0bd7&&remote){
      // 0x5dfcc7: 0x0bd7 writes player[target] + 0x920 = 1 (deferred recovery action 30
      // consumed in 0x4874c0 when get-up group 21 completes).
      if(pkt.targetSlot===this.localPlayerSlot){
        if(!this.dead&&!this.recoveryProtected&&this.playerPose.group!==30)this.deferredRecoveryAction=30;
      }else{
        const target=this.remotePlayers.get(pkt.targetSlot);
        if(target&&!target.dead&&!target.confirmedDown&&![17,18,19,20,21,26,41].includes(target.group))this.applyRemoteReaction(target,30,pkt.direction&7);
      }
      return pkt;
    }
    if(pkt.kind==='player-recovery-landing'&&remote){
      if(!remote.confirmedDown&&!remote.dead&&remote.hp>0){
        remote.group=21;remote.frameTime=0;remote.recoil=null;remote.push=null;remote.flinchSlide=false;
      }
      return pkt;
    }
    if(pkt.kind==='player-vitals'&&remote){
      const nextHp=Math.max(0,Math.min(remote.maxHp,pkt.hp));
      const wasDown=remote.dead||remote.confirmedDown||remote.hp<=0;
      remote.hp=nextHp;
      if(nextHp<=0){
        if((pkt.flags&2)!==0){
          remote.dead=true;remote.deathClipComplete=true;remote.group=22;
          remote.recoil=null;remote.push=null;remote.flinchSlide=false;
        }else if(remote.group===22||![17,18,19,20,21,26,41].includes(remote.group)){
          remote.dead=true;remote.deathClipComplete=false;
          if(remote.group!==22){remote.group=22;remote.frameTime=0;}
          remote.recoil=null;remote.push=null;remote.flinchSlide=false;
        }
        if(this.rule===3&&remote.pvpRespawnAt==null){
          const dur=this.baseRespawnDuration(this.slotDeaths?.[remote.slot]??0,false);
          remote.pvpRespawnDuration=dur;
          remote.pvpRespawnAt=this.time+dur;
        }
      }else if((pkt.flags&1)!==0||(this.rule===3&&wasDown)){
        if(this.rule===3&&remote.pvpRespawnAt!=null)this.slotDeaths[remote.slot]=(this.slotDeaths[remote.slot]??0)+1;
        remote.dead=false;remote.deathClipComplete=false;remote.confirmedDown=false;
        remote.pvpRespawnAt=null;remote.pvpRespawnDuration=0;
        remote.recoil=null;remote.push=null;remote.flinchSlide=false;
        remote.localHitReactionUntil=0;remote.localDeathSyncUntil=0;
        remote.positionCorrection=null;remote.positionCorrectionFrame=0;
        if((pkt.flags&1)!==0){
          remote.protectionUntil=this.time+2.0;
          if(remote.group===22){remote.group=0;remote.frameTime=0;}
        }
      }
      return pkt;
    }
    if(pkt.kind==='player-action'&&remote){
      const resolvedGroup=(pkt.opcode===0x0bc8&&!remote.transformed&&remote.runStopAbility)?73:pkt.group;
      const wasDown=remote.dead||remote.hp<=0;
      if(this.rule===3&&wasDown&&![17,18,19,20,21,22].includes(resolvedGroup)&&(pkt.opcode===0x0bd4||this.time+1e-9>=(remote.localDeathSyncUntil??0))){
        remote.dead=false;
        remote.deathClipComplete=false;
        remote.confirmedDown=false;
        remote.hp=remote.maxHp;
        if(remote.pvpRespawnAt!=null)this.slotDeaths[remote.slot]=(this.slotDeaths[remote.slot]??0)+1;
        remote.pvpRespawnAt=null;remote.pvpRespawnDuration=0;
        remote.protectionUntil=this.time+2.0;
        remote.recoil=null;remote.push=null;remote.flinchSlide=false;
        this.pvpLightHitCounts.delete(remote.slot);
        remote.localHitReactionUntil=0;remote.localDeathSyncUntil=0;
        remote.positionCorrection=null;remote.positionCorrectionFrame=0;
        [remote.x,remote.y,remote.z]=pkt.position;
      }
      if(remote.confirmedDown)return pkt;
      const reactionPose=[15,16,17,18,19,20,21,22,26,30,36,41,68,70,71].includes(resolvedGroup);
      const activeReaction=[15,16,17,18,19,20,21,22,26,30,71].includes(remote.group);
      const recoilInFlight=PLAYER_RECOIL.includes(remote.group)&&remote.recoil&&!reactionPose&&pkt.opcode!==0x0bd4&&
        ((pkt.actionSerial??0)<=(remote.actionSerial??0)||remote.y>(remote.recoil.groundY??0)+5);
      if((activeReaction&&!reactionPose&&pkt.opcode!==0x0bd4&&(wasDown||this.time+1e-9<(remote.localHitReactionUntil??0)))||recoilInFlight){
        remote.actionSerial=pkt.actionSerial??remote.actionSerial;
        return pkt;
      }
      if(remote.group===21&&!reactionPose&&!wasDown&&!remote.dead&&remote.hp>0&&!(this.time+1e-9<(remote.protectionUntil??0))){
        remote.protectionUntil=this.time+this.nativeProtectionDuration();
      }
      if(remote.group===10&&resolvedGroup!==10)remote.protectionUntil=0;
      if(!(PLAYER_RECOIL.includes(remote.group)&&resolvedGroup===remote.group)){remote.recoil=null;remote.push=null;}
      if(![15,16,71].includes(resolvedGroup)||resolvedGroup!==remote.group)remote.flinchSlide=false;
      const snapDist=Math.hypot(pkt.position[0]-remote.x,pkt.position[1]-remote.y,pkt.position[2]-remote.z);
      if(snapDist>300){
        [remote.x,remote.y,remote.z]=pkt.position;
        remote.positionCorrection=null;remote.positionCorrectionFrame=0;remote.hasNetPose=true;
      }else{
        applySmoothedNetPosition(remote,pkt.position,6);
      }
      [remote.vx,remote.vy,remote.vz]=pkt.velocity;
      remote.predictedJumpLanding=false;
      remote.facing=DIRECTION_ANGLES[pkt.direction&7]??remote.facing;
      const carryJumpFrame=(remote.group===4&&resolvedGroup===11)||(remote.group===5&&resolvedGroup===12)||((remote.group===6||remote.group===76)&&resolvedGroup===13);
      const keepGuardHold=[28,31].includes(remote.group)&&pkt.opcode===0x0bd4&&!pkt.arg4Nz&&pkt.actionSerial===remote.actionSerial;
      // A matching refresh can correct position without replaying the jump.
      const sameJumpContinuation=[4,5,6,11,12,13,76].includes(resolvedGroup)&&resolvedGroup===remote.group&&
        (!pkt.arg4Nz||pkt.actionSerial===remote.actionSerial)&&(remote.jumpAge??0)>0;
      const emoteRefresh=isSectorEmoteGroup(remote.group)&&!pkt.arg4Nz&&!pkt.transformed&&
        pkt.actionSerial===remote.actionSerial&&[0,1,2,75].includes(resolvedGroup);
      if(carryJumpFrame){
        remote.group=resolvedGroup;
      }else if(!emoteRefresh&&!keepGuardHold&&!sameJumpContinuation&&(pkt.opcode===0x0bd4||resolvedGroup!==remote.group||(!activeReaction&&pkt.actionSerial!==remote.actionSerial)||pkt.arg4Nz)){
        remote.group=resolvedGroup;remote.frameTime=0;
        if([4,5,6,76].includes(resolvedGroup)){
          remote.jumpGroup=resolvedGroup;
          if((pkt.velocity?.[1]??0)<-10){
            const clipLen=this.remotePlayerModel(remote)?.motion?.groups?.[resolvedGroup]?.length??30;
            const fallAge=(Math.trunc(clipLen/2)+1)/SETTINGS.updatesPerSecond;
            remote.frameTime=fallAge;remote.jumpAge=fallAge;
          }else remote.jumpAge=0;
        }else if([11,12,13].includes(resolvedGroup)){
          remote.jumpGroup=resolvedGroup===11?4:resolvedGroup===12?5:6;
          remote.jumpAge=0;
        }
      }
      remote.actionSerial=pkt.actionSerial??remote.actionSerial;
      if(pkt.transformed!==undefined){
        remote.transformed=pkt.transformed;
        if(!pkt.transformed){remote.alternateModel=false;remote.specialMode=false;}
      }
      if(pkt.alternateModel!==undefined&&remote.transformed)remote.alternateModel=pkt.alternateModel;
      remote.transformTarget=null;
      remote.flag5ec=Boolean(pkt.flag5ec);
      remote.skillParam=pkt.skillParam??-1;
      if(pkt.opcode===0x0bc6&&Number.isInteger(pkt.skillParam)&&pkt.skillParam>=0&&pkt.skillParam<=11){
        this.record({type:'remote-label',slot:pkt.slot,labelCode:pkt.skillParam});
      }
      if(pkt.opcode===0x0bdd){
        const evadeModel=this.remotePlayerModel(remote);
        const evadeGroup=(Number.isInteger(pkt.evadeGroup)&&pkt.evadeGroup>0)?pkt.evadeGroup:36;
        const evadeFrame=Number.isInteger(pkt.evadeFrame)?pkt.evadeFrame:0;
        const first=evadeModel?.motion?.groups?.[evadeGroup]?.first??0;
        const evadePose={...remote,group:evadeGroup,frame:first+evadeFrame,frameTime:evadeFrame/SETTINGS.updatesPerSecond};
        this.onMeleeSound?.(evadeModel,evadePose);
        this.onPlayerMeleeEffect?.(evadeModel,evadePose,pkt.slot);
      }
      if(resolvedGroup===33)remote.protectionUntil=Math.max(remote.protectionUntil??0,this.time+this.nativeProtectionDuration());
      remote.dead=remote.hp<=0&&resolvedGroup===22;
      return pkt;
    }
    if(pkt.kind==='player-combat-label'&&(remote||pkt.targetSlot===this.localPlayerSlot)&&pkt.slot!==this.localPlayerSlot){
      const labelTarget=pkt.targetSlot===this.localPlayerSlot?{confirmedDown:this.defeatReady}:this.remotePlayers.get(pkt.targetSlot)??remote;
      if(!labelTarget?.confirmedDown){
        if(labelTarget&&pkt.targetSlot!==this.localPlayerSlot)labelTarget.lastCombatLabel=pkt.labelCode;
        this.record({type:'remote-label',slot:pkt.targetSlot??pkt.slot,labelCode:pkt.labelCode});
      }
      return pkt;
    }
    if(pkt.kind==='player-transform'&&remote){
      if(remote.confirmedDown)return pkt;
      remote.transformed=pkt.reason!==0;
      remote.group=24;remote.frameTime=0;
      if([3,4].includes(pkt.reason))this.armRemoteProtection(remote);
      if(pkt.reason===3&&pkt.modelKey!==0)this.record({type:'remote-label',slot:pkt.slot,labelCode:9});
      return pkt;
    }
    if(pkt.kind==='player-transform-lifecycle'&&remote){
      if(remote.confirmedDown)return pkt;
      [remote.x,remote.y,remote.z]=pkt.position;
      [remote.vx,remote.vy,remote.vz]=pkt.velocity;
      remote.facing=DIRECTION_ANGLES[pkt.direction&7]??remote.facing;
      remote.actionSerial=pkt.actionSerial??remote.actionSerial;
      if(pkt.reason===0){
        remote.transformPending=false;
      }else if(pkt.reason===1){
        remote.transformPending=false;
        remote.group=32;remote.frameTime=0;
      }else if(pkt.reason===2){
        remote.transformPending=true;
      }else if(pkt.reason===3){
        remote.transformPending=false;
        remote.group=23;remote.frameTime=0;remote.transformTarget=true;
        this.armRemoteProtection(remote);
        if(pkt.specialMode){
          remote.specialMode=true;
        }else{
          remote.specialMode=false;
          remote.alternateModel=Boolean(pkt.alternateModel);
          if(pkt.alternateModel)this.record({type:'remote-label',slot:pkt.slot,labelCode:9});
        }
      }else if(pkt.reason===4){
        remote.transformPending=false;
        remote.group=23;remote.frameTime=0;remote.transformTarget=false;
        this.armRemoteProtection(remote);
      }else if(pkt.reason===5){
        remote.transformPending=false;
        remote.transformed=false;remote.specialMode=true;remote.alternateModel=false;
        remote.group=23;remote.frameTime=0;remote.transformTarget=true;
        this.armRemoteProtection(remote);
      }
      return pkt;
    }
    if(pkt.kind==='field-gun-spawn'&&pkt.spawned&&(remote||(this.departedPeerSlots.has(pkt.slot)&&pkt.bulletId!==undefined))){
      this.receiveFieldGunSpawn(pkt.slot,pkt);
      if(remote&&!remote.confirmedDown&&pkt.labelCode===6)this.record({type:'remote-label',slot:pkt.slot,labelCode:6});
      return pkt;
    }
    if(pkt.kind==='field-gun-impact'){
      if(!pkt.applyEnd){
        const target=this.enemies.find(enemy=>enemy.id===pkt.targetId);
        this.receiveMonsterProjectileImpact(pkt.attackerSlot,pkt,target);
        return pkt;
      }
      if(pkt.attackerSlot!==pkt.slot)return pkt;
      const shot=this.fieldGunProjectiles.find(s=>s.ownerSlot===pkt.slot&&s.bulletId===pkt.bulletId);
      if(shot)this.applyFieldGunImpact(shot,pkt);
      else if((remote||this.departedPeerSlots.has(pkt.slot))&&pkt.bulletId>=(this.remoteFieldGunIds.get(pkt.slot)??0)){
        const key=pkt.slot+':'+pkt.bulletId;
        if(!this.pendingFieldGunImpacts.has(key)){
          if(this.pendingFieldGunImpacts.size>=100)this.pendingFieldGunImpacts.delete(this.pendingFieldGunImpacts.keys().next().value);
          this.pendingFieldGunImpacts.set(key,{pkt,expiresAt:this.time+2});
        }
      }
      return pkt;
    }
    if(pkt.kind==='npc-guard-pushback'){
      if((remote||this.departedPeerSlots.has(pkt.slot))&&this.acceptNpcGenerationPacket(pkt,bytes))
        this.receiveNpcGuardPushback(this.enemies.find(enemy=>enemy.id===pkt.npcId));
      return pkt;
    }
    if(pkt.kind==='player-guard-hit'){
      if(pkt.targetSlot===this.localPlayerSlot){
        if(this.debugCheats.infiniteHp){this.hp=this.maxHp;return pkt;}
        if(this.playerPose.group===31&&!this.transformed){
          this.blocks++;this.playerProtectionUntil=this.time+this.nativeProtectionDuration();
          this.player.cancelBufferedInput();this.player.guardImpactCounter=null;
          this.player.actionDirection=[0,0];this.player.setGroup(33);
          this.record({type:'counter-guard',id:pkt.attackerSlot,rawDamage:pkt.damage,hp:this.hp,x:this.player.x,y:this.player.y,z:this.player.z});
        }else{
          const chip=Math.max(0,nativeGuardDamage(pkt.damage,this.character.guardReduction??0));
          this.hp=Math.max(0,this.hp-chip);this.damageTaken+=chip;this.blocks++;this.guardEffectPulse++;
          this.player.beginGuardImpact();
          this.playPlayerGuardImpact(this.playerModel,this.playerPose);
          this.record({type:'guard',id:pkt.attackerSlot,damage:chip,rawDamage:pkt.damage,hp:this.hp,x:this.player.x,y:this.player.y,z:this.player.z});
        }
        if(this.isPvpRule()&&this.multiplayerEnabled){
          this.queueMatchPacket(encodePlayerVitalsPacket({slot:this.localPlayerSlot,hp:this.dead?0:this.hp,flags:0}));
        }
      }else{
        const target=this.remotePlayers.get(pkt.targetSlot);
        if(target&&!target.confirmedDown){
          if(target.group===31&&!target.transformed){
            this.armRemoteProtection(target);
            target.group=33;target.frameTime=0;
            this.record({type:'remote-label',slot:pkt.targetSlot,labelCode:2});
          }else{
            const chip=Math.max(0,nativeGuardDamage(pkt.damage,target.guardReduction??0));
            target.hp=Math.max(0,target.hp-chip);
            target.guardEffectPulse=(target.guardEffectPulse??0)+1;
            this.playPlayerGuardImpact(this.remotePlayerModel(target),target,target.slot);
            if(pkt.attackerSlot>=0&&pkt.attackerSlot<128){
              const attacker=this.enemies.find(e=>e.id===pkt.attackerSlot&&e.active);
              if(attacker)this.onEnemyMeleeEffect?.(attacker);
            }
          }
        }
      }
      return pkt;
    }
    if(pkt.kind==='player-hit'||pkt.kind==='npc-player-hit'){
      const playAttackerContact=()=>{
        if(pkt.kind!=='player-hit')return;
        const attacker=pkt.sourceSlot===this.localPlayerSlot?this.player:this.remotePlayers.get(pkt.sourceSlot);
        const attackerModel=pkt.sourceSlot===this.localPlayerSlot?this.playerModel:this.remotePlayerModel(attacker);
        if(!attacker||!attackerModel)return;
        const first=attackerModel?.motion?.groups?.[attacker.group]?.first??0;
        const rel=Number.isInteger(pkt.sourceFrame)?pkt.sourceFrame:Math.max(0,clipFrame(attackerModel,attacker)-first);
        const contactPose={...attacker,frame:first+rel,frameTime:rel/SETTINGS.updatesPerSecond};
        this.onMeleeSound?.(attackerModel,contactPose);
        this.onPlayerMeleeEffect?.(attackerModel,contactPose,pkt.sourceSlot);
      };
      if(pkt.targetSlot===this.localPlayerSlot){
        if(this.debugCheats.infiniteHp){this.hp=this.maxHp;return pkt;}
        const spawnProtected=this.isPvpRule()&&this.time+1e-9<(this.pvpSpawnProtectedUntil??0);
        const inHardDown=Boolean(this.playerReaction&&[20,21,22].includes(this.playerReaction.group));
        const canAccept=pkt.kind==='player-hit'
          ?(!this.dead&&!this.defeatReady&&!spawnProtected&&!inHardDown)
          :(!this.recoveryProtected&&!this.defeatReady);
        if(canAccept){
          const group=nativePlayerHitReactionGroup(pkt.impactClass,{
            passiveA8:this.passiveA8,transformed:this.transformed,randomBit:nativeRandMod(this.random,2),
          });
          const wasAlive=this.hp>0;
          this.hp=Math.max(0,this.hp-Math.max(0,pkt.damage));this.damageTaken+=Math.max(0,pkt.damage);
          if(wasAlive&&this.hp===0&&pkt.kind==='player-hit'&&pkt.sourceSlot>=0&&pkt.sourceSlot<8){
            this.slotKills[pkt.sourceSlot]=(this.slotKills[pkt.sourceSlot]??0)+1;
          }
          this.gainTransformHit('incoming');
          this.setPlayerReactionHeading(this.dead&&!PLAYER_RECOIL.includes(group)?17:group,pkt.heading&7,{slide:pkt.slide});
          playAttackerContact();
          this.record({type:'player-hit',id:pkt.kind==='npc-player-hit'?pkt.npcId:pkt.sourceSlot,damage:pkt.damage,hp:this.hp,reaction:this.dead&&!PLAYER_RECOIL.includes(group)?17:group,x:this.player.x,y:this.player.y,z:this.player.z});
          if(this.dead)this.record({type:'player-died'});
        }
        if(this.isPvpRule()&&this.multiplayerEnabled){
          this.queueMatchPacket(encodePlayerVitalsPacket({slot:this.localPlayerSlot,hp:this.dead?0:this.hp,flags:0}));
        }
      }else{
        const target=this.remotePlayers.get(pkt.targetSlot);
        if(target&&!target.confirmedDown){
          const group=nativePlayerHitReactionGroup(pkt.impactClass,{
            passiveA8:target.passiveA8,transformed:target.transformed,randomBit:0,
          });
          if(pkt.kind==='npc-player-hit'){
            const attacker=this.enemies.find(e=>e.id===pkt.npcId);
            if(attacker?.active){
              attacker.hit=true;
              const srcGroup=(Number.isInteger(pkt.sourceGroup)&&pkt.sourceGroup>0)?pkt.sourceGroup:attacker.group;
              attacker.targetAction=srcGroup;
              if(pkt.impactClass>=1){attacker.comboStage=0;attacker.engaged=false;}
              const first=attacker.model?.motion?.groups?.[srcGroup]?.first??0;
              const srcFrame=Number.isInteger(pkt.sourceFrame)?pkt.sourceFrame:clipFrame(attacker.model,attacker);
              const relFrame=Math.max(0,srcFrame-first);
              const contactEnemy={...attacker,group:srcGroup,frame:srcFrame,frameTime:relFrame/SETTINGS.updatesPerSecond};
              this.onEnemyMeleeEffect?.(contactEnemy);
              this.onMeleeSound?.(attacker.model,contactEnemy);
            }
          }else{
            playAttackerContact();
          }
          const targetWasAlive=target.hp>0;
          target.hp=pkt.targetHp!==undefined?pkt.targetHp:Math.max(0,target.hp-Math.max(0,pkt.damage));
          if(target.hp===0){
            if(targetWasAlive&&pkt.kind==='player-hit'&&pkt.sourceSlot>=0&&pkt.sourceSlot<8){
              this.slotKills[pkt.sourceSlot]=(this.slotKills[pkt.sourceSlot]??0)+1;
            }
          }
          this.applyRemoteReaction(target,target.hp===0&&!PLAYER_RECOIL.includes(group)?17:group,pkt.heading&7,pkt.position,{slide:pkt.slide});
        }
      }
      return pkt;
    }
    if(pkt.kind==='bullet-player-impact'){
      if(this.rule===3){
        const shooter=this.enemies.find(candidate=>candidate.id===pkt.shooterId);
        const targetPos=pkt.slot===this.localPlayerSlot?this.localPlayerPosition:(remote?.position??0);
        if(shooter&&this.isFriendlyBaseActor(shooter,pkt.slot,targetPos))return pkt;
      }
      if((remote||this.departedPeerSlots.has(pkt.slot))&&pkt.tracked){
        const key=pkt.shooterId+':'+pkt.bulletId+':'+pkt.slot;
        if(this.receivedPlayerBulletImpacts.has(key))return pkt;
        if(this.receivedPlayerBulletImpacts.size>=512)this.receivedPlayerBulletImpacts.delete(this.receivedPlayerBulletImpacts.values().next().value);
        this.receivedPlayerBulletImpacts.add(key);
        this.receiveMonsterProjectileImpact(pkt.shooterId,{...pkt,nativeState:pkt.state});
      }
      const reactionHeading=((pkt.heading??0)+4)&7;
      if(pkt.slot===this.localPlayerSlot){
        if(this.debugCheats.infiniteHp){this.hp=this.maxHp;return pkt;}
        if(pkt.label===5){
          this.setPlayerReactionHeading(36,reactionHeading);
          this.record({type:'player-evade',id:pkt.shooterId,avoidedDamage:pkt.damage,hp:this.hp,x:this.player.x,y:this.player.y,z:this.player.z});
        }else{
          const suppressed=nativePlayerBulletRecoilSuppressed({passiveB0:this.passiveB0,transformed:this.transformed});
          const wasAlive=this.hp>0;
          this.hp=Math.max(0,this.hp-Math.max(0,pkt.damage));this.damageTaken+=Math.max(0,pkt.damage);
          if(wasAlive&&this.hp===0&&pkt.kind==='player-hit'&&pkt.sourceSlot>=0&&pkt.sourceSlot<8){
            this.slotKills[pkt.sourceSlot]=(this.slotKills[pkt.sourceSlot]??0)+1;
          }
          if(!suppressed&&pkt.state===1)this.setPlayerReactionHeading(this.transformed?18:17,reactionHeading);
          this.record({type:'player-hit',id:pkt.shooterId,damage:pkt.damage,hp:this.hp,recoilSuppressed:suppressed,x:this.player.x,y:this.player.y,z:this.player.z});
          if(this.dead)this.record({type:'player-died'});
        }
      }else if(remote&&!remote.confirmedDown){
        if(pkt.label===5){
          this.applyRemoteReaction(remote,36,reactionHeading);
          this.record({type:'remote-label',slot:pkt.slot,labelCode:5});
        }else{
          const suppressed=nativePlayerBulletRecoilSuppressed({passiveB0:remote.passiveB0,transformed:remote.transformed});
          remote.hp=Math.max(0,remote.hp-Math.max(0,pkt.damage));
          if(remote.hp<=0){
            remote.dead=true;remote.deathClipComplete=false;remote.group=22;remote.frameTime=0;remote.recoil=null;remote.push=null;
          }else if(!suppressed&&pkt.state===1){
            this.applyRemoteReaction(remote,remote.transformed?18:17,reactionHeading);
          }
        }
      }
      return pkt;
    }
    if(pkt.kind==='bullet-npc-recoil'){
      if((remote||this.departedPeerSlots.has(pkt.slot)||pkt.slot===-1)&&this.acceptNpcGenerationPacket(pkt,bytes))
        this.receiveMonsterBulletRecoil(pkt.nativeBytes??bytes);
      return pkt;
    }
    if(pkt.kind==='npc-npc-hit'){
      const source=this.enemies.find(enemy=>enemy.id===pkt.sourceId);
      const currentOwner=Boolean(remote&&source?.ownerSlot===pkt.slot);
      const departedOwner=Boolean(source&&this.departedPeerSlots.has(pkt.slot)&&
        (source.team===3?source.ownerSlot===pkt.slot:this.departedNpcOwners.get(source.id)?.has(pkt.slot)));
      if((pkt.sourceId>=128||pkt.targetId>=128)&&!currentOwner&&!departedOwner)return pkt;
      if(this.acceptNpcGenerationPacket(pkt,bytes))this.receiveNpcMelee(pkt.nativeBytes??bytes);
      return pkt;
    }
    if(pkt.kind==='npc-recovery-request'){
      const enemy=this.enemies.find(e=>e.id===pkt.npcId);
      if(enemy?.active&&enemy.ownerSlot===pkt.slot&&remote&&this.acceptNpcGenerationPacket(pkt,bytes))this.requestEnemyRecovery(enemy);
      return pkt;
    }
    if(pkt.kind==='npc-target'||pkt.kind==='npc-jump'||pkt.kind==='npc-action'){
      const enemy=this.enemies.find(e=>e.id===pkt.npcId);
      const guardCounter=pkt.kind==='npc-action'&&pkt.group===37&&enemy?.id<128&&
        [27,28].includes(enemy.group)&&(remote||this.departedPeerSlots.has(pkt.slot));
      if(!enemy||(!guardCounter&&(enemy.ownerSlot!==pkt.slot||!remote))||(enemy.team===3&&!enemy.active))return pkt;
      if(!this.acceptNpcGenerationPacket(pkt,bytes))return pkt;
      if(enemy.hp===0&&(enemy.blockCleanup||enemy.terminalCleanup||(enemy.state==='death'||enemy.state==='dead')&&(enemy.isBaseObjective||this.channelNpcDefeated(enemy))))return pkt;
      applySmoothedNetPosition(enemy,pkt.position);
      enemy.facing=DIRECTION_ANGLES[pkt.direction&7]??enemy.facing;
      if(pkt.kind==='npc-target'){
        enemy.planTarget=pkt.targetSlot;
      }else if(pkt.kind==='npc-jump'){
        if(enemy.receivedActionSerial!==pkt.actionSerial){
          const group=[4,5,6][pkt.selector]??4;
          const attackAt=pkt.attackFrame===0xffffffff?Infinity:(pkt.attackFrame??Infinity);
          enemy.flight={group,age:0,groundY:enemy.y,baseY:enemy.y,attackAt};
          this.setAction(enemy,'jump',group);
          enemy.receivedActionSerial=pkt.actionSerial;
        }
      }else if(enemy.model.motion.groups[pkt.group]?.length&&
        (enemy.group!==pkt.group||enemy.receivedActionSerial!==pkt.actionSerial)){
        if(enemy.hp===0&&['dying','death','dead'].includes(enemy.state)&&[17,18,19,26].includes(pkt.group)){
          enemy.receivedActionSerial=pkt.actionSerial;
          return pkt;
        }
        if(enemy.hp===0&&enemy.state==='dying'&&pkt.group===22&&enemy.frameTime+1e-9<this.duration(enemy)){
          return pkt;
        }
        const state=({0:'idle',1:'chase',2:'chase',3:'brake',4:'jump',5:'jump',6:'jump',
          11:'air-attack',12:'air-attack',13:'air-attack',15:'flinch',16:'flinch',
          17:'hurt',18:'hurt',19:'hurt',20:'knockdown',21:'getup',22:'death',27:'guard',28:'guard',
          29:'guard',30:'recovery',41:'air-attack',45:'ranged-shot',47:'ranged-align'})[pkt.group]??'attack';
        if([4,5,6].includes(pkt.group)&&!enemy.flight){
          enemy.flight={group:pkt.group,age:0,groundY:enemy.y,baseY:enemy.y,attackAt:Infinity};
        }else if([11,12,13,41].includes(pkt.group)&&!enemy.flight){
          enemy.flight={group:pkt.group===41?41:Math.max(4,Math.min(6,pkt.group-7)),age:0,groundY:enemy.y,baseY:enemy.y,attackAt:Infinity};
        }
        if([17,18,19,26].includes(pkt.group)&&!enemy.recoil){
          enemy.recoil={baseY:enemy.baseY??enemy.y,groundY:enemy.baseY??enemy.y};
          enemy.push=[Math.sin(enemy.facing),Math.cos(enemy.facing)];
        }
        if([0,1,2,27,28,47].includes(pkt.group)){
          enemy.flight=null;enemy.recoil=null;enemy.push=null;
        }
        this.setAction(enemy,state,pkt.group);
        if(pkt.group>=31&&pkt.group<=35)enemy.specialReceivedAtMs[pkt.group-31]=Math.floor(this.time*1000+1e-6)>>>0;
        enemy.receivedActionSerial=pkt.actionSerial;
      }
      return pkt;
    }
    if(pkt.kind==='npc-ranged-shot'){
      const enemy=this.enemies.find(e=>e.id===pkt.npcId);
      if(!enemy)return pkt;
      const currentOwner=enemy.ownerSlot===pkt.slot&&remote;
      // The departure can reach this peer before the last authenticated launch.
      const departedOwner=this.departedPeerSlots.has(pkt.slot)&&pkt.bulletId!==undefined&&
        (enemy.team===3?enemy.ownerSlot===pkt.slot:this.departedNpcOwners.get(enemy.id)?.has(pkt.slot));
      if(departedOwner||currentOwner&&(enemy.team!==3||enemy.active||pkt.launchDamage!==undefined)){
        if(currentOwner&&enemy.group===45&&enemy.model?.motion?.groups?.[45]?.length){
          enemy.rangedEmissionFrame=clipFrame(enemy.model,enemy);
        }
        this.spawnEnemyProjectile(enemy,{
          gun:1,origin:pkt.position,headingDegrees:pkt.angleDeg,bulletType:pkt.bulletType,
          bulletId:pkt.bulletId,remote:true,visualOnly:!!departedOwner,
          damage:pkt.launchDamage??(departedOwner?0:enemy.team===3?enemy.rangedDamage:Number(enemy.definition.fields[6])),
        },pkt.slot);
      }
      return pkt;
    }
    if(pkt.kind==='base-command'){
      if(this.rule===3&&remote)this.applyBaseCommand(pkt.slot,pkt.command);
      return pkt;
    }
    if((pkt.kind==='mercenary-summon'||pkt.kind==='mercenary-remove')&&remote){
      if(pkt.kind==='mercenary-summon')this.receiveMercenaryActivation(pkt.slot);
      else{
        const enemy=this.enemies.find(actor=>actor.id===128+pkt.slot);
        if(enemy?.active)this.receiveMercenaryRemoval(enemy);
      }
      return pkt;
    }
    if(pkt.kind==='holodeck-tile-break'){
      if(remote)this.world?.setHolodeckTileState?.(pkt.instanceIndex,pkt.resource);
      return pkt;
    }
    if(pkt.kind==='pushable-object-hit'){
      const synced=this.world?.applyPushableObjectSync?.(pkt);
      if(synced){
        const center=this.world.pushableWorldBounds(synced);
        this.onPushableSound?.(synced.cfg.crashSound,{x:center.cx,y:synced.y,z:center.cz});
        this.record({type:'pushable-object-sync',instanceIndex:synced.instanceIndex,speed:synced.speed});
      }
      return pkt;
    }
    if(pkt.kind==='battle-conveyor-switch'){
      if(remote)this.world?.activateConveyor?.(pkt.direction);
      return pkt;
    }
    return pkt;
  }
  applyAuthoritativeLocalState(local,{includeKinematics=false,includeReaction=true}={}){
    if(!local)return;
    if(includeKinematics){
      this.player.x=local.x;this.player.y=local.y;this.player.z=local.z;
      this.player.facing=local.facing;
      this.player.vx=local.vx??0;this.player.vy=local.vy??0;this.player.vz=local.vz??0;
      this.player.grounded=Boolean(local.grounded);
      this.player.bodyAscentBlocked=Boolean(local.bodyAscentBlocked);
      this.player.group=local.group??0;
      this.player.jumpGroup=local.jumpGroup??4;
      this.player.frameTime=local.frameTime??0;
      this.player.airAttackUsed=Boolean(local.airAttackUsed);
      this.player.skillFlight=Boolean(local.skillFlight);
    }
    const terminalDefeated=this.terminalConfirmed&&this.sectorOutcome==='die';
    if(terminalDefeated){
      this.hp=0;
      if(!this.defeatReady&&!this.voidDefeat&&this.playerModel?.motion?.groups?.[22]?.length){
        this.playerReaction={group:22,frameTime:this.playerModel.motion.groups[22].length/SETTINGS.updatesPerSecond};
      }
    }else if(includeReaction&&local.hasReaction&&local.reactionGroup){
      const restarted=this.playerReaction&&this.playerReaction.group===local.reactionGroup&&
        local.reactionFrameTime!==undefined&&local.reactionFrameTime+0.05<this.playerReaction.frameTime;
      const sameReaction=Boolean(this.playerReaction&&this.playerReaction.group===local.reactionGroup&&!restarted);
      const facingAngle=local.facing??this.player.facing;
      const dir=nativeFacingDirection(-Math.sin(facingAngle),-Math.cos(facingAngle),false);
      const fallbackPush=(DIRECTIONS[dir<0?0:dir]??[0,0]).map(v=>-v);
      const existingPush=this.playerReaction?.push;
      const hasExistingPush=Array.isArray(existingPush)&&(existingPush[0]!==0||existingPush[1]!==0);
      this.playerReaction={
        group:local.reactionGroup,
        frameTime:sameReaction?this.playerReaction.frameTime:(local.reactionFrameTime??0),
        push:sameReaction&&hasExistingPush?existingPush:fallbackPush,
        slide:local.flinchSlide!==undefined?Boolean(local.flinchSlide):Boolean(this.playerReaction?.slide),
        serial:sameReaction&&this.playerReaction.serial!=null?this.playerReaction.serial:'r-'+(++this.playerReactionSerial),
      };
    }else if(includeReaction&&!local.hasReaction){
      this.playerReaction=null;
    }
    if(!terminalDefeated)this.hp=local.hp??this.hp;
    if(local.maxHp>0)this.maxHp=local.maxHp;
    if(this.maxTransformGauge&&local.transformGauge!==undefined){
      const targetGauge=Math.min(this.maxTransformGauge,local.transformGauge);
      if(targetGauge>=this.maxTransformGauge||targetGauge===0||Math.abs(targetGauge-this.transformGauge)>2){
        this.transformGauge=targetGauge;
      }
    }
    if(this.transformPreview?.enabled&&local.transformPending!==undefined){
      const nextPending=Boolean(local.transformPending);
      if(nextPending&&!this.transformPreview.flags.inhibited&&!this.transformPreview.flags.pendingSince){
        this.transformPreview.flags.pendingSince=this.transformPreview.now();
      }
      this.transformPreview.flags.inhibited=nextPending;
    }
    if(local.transformed!==undefined&&local.transformed!==this.transformed){
      try{
        this.setPlayerForm(Boolean(local.transformed),local.alternateModel?(this.character.alternateTransformDescriptor?.key??null):null);
      }catch{
        this.transformed=Boolean(local.transformed);
      }
    }
    this.alternateModel=Boolean(local.alternateModel&&this.transformed);
    this.voidDefeat=Boolean(local.voidDefeat);
    if(this.voidDefeat){this.playerReaction=null;freezeVoidActor(this.player);}
    if(local.protected)this.playerProtectionUntil=Math.max(this.playerProtectionUntil??0,this.time+0.1);
    else if(!local.hasReaction)this.playerProtectionUntil=0;
    if(this.fieldGun&&local.fieldGunAmmo!==undefined)this.fieldGun.ammo=local.fieldGunAmmo;
    if(Number.isInteger(local.hpPackCount)&&HP_PACK_IDS.includes(this.character.hpPack??this.character.revivalPack))
      this.syncHpPackCount(local.hpPackCount);
    if(this.mercenary&&Number.isInteger(local.mercenaryCooldownRemMs)){
      this.mercenaryCooldown.ready=local.mercenaryCooldownRemMs<=0;
      this.mercenaryCooldown.startMs=Math.floor(this.time*1000+1e-6)-this.mercenaryCooldown.durationMs+local.mercenaryCooldownRemMs;
    }
    if(this.player.skillCooldown&&local.skillCooldownRemMs!==undefined){
      if(local.skillCooldownRemMs<=0)this.player.skillCooldown.ready=true;
      else{
        this.player.skillCooldown.ready=false;
        this.player.skillCooldown.startMs=this.player.simTimeMs-(this.player.skillCooldown.durationMs-local.skillCooldownRemMs);
      }
    }
  }
  applyAuthoritativeWorldState(snap,{dynamicLeadTicks=0,syncDynamicFrames=true}={}){
    if(!snap)return;
    const tick=Number.isInteger(snap.serverTick)?snap.serverTick:null;
    const isFirstWorldSync=this._lastWorldSyncTick===undefined;
    if(tick!==null&&!isFirstWorldSync&&tick<=this._lastWorldSyncTick)return;
    if(tick!==null)this._lastWorldSyncTick=tick;
    if(Number.isInteger(snap.blockIndex)&&snap.blockIndex>this.blockIndex&&snap.blockIndex<this.sector.dungeon.blocks.length){
      while(this.blockIndex<snap.blockIndex)this.enterBlock(this.blockIndex+1);
    }
    if(Number.isInteger(snap.forwardLockIndex))this.enforceForwardProgression({serverIndex:snap.forwardLockIndex});
    if(this.world?.conveyor&&snap.conveyor){
      const {direction,frame,switchGroup,switchFrame}=snap.conveyor;
      Object.assign(this.world.conveyor,{direction,frame,framePos:frame,_syncFrame:frame,switchGroup,switchFrame,switchFramePos:switchFrame,_syncSwitchFrame:switchFrame});
    }
    if(snap.pushableCores)this.world?.restorePushableCores?.(snap.pushableCores);
    if(syncDynamicFrames&&snap.dynamicMapFrames){
      if(this.world?.syncDynamicMapFrames){
        const syncRes=this.world.syncDynamicMapFrames(snap.dynamicMapFrames,{leadTicks:dynamicLeadTicks,force:isFirstWorldSync});
        if(syncRes.detached){
          this.player.attachedDynamicPlatform=null;
          this.player._attachedDynFramePos=null;
        }
      }else if(this.world?.restoreDynamicMapFrames?.(snap.dynamicMapFrames)){
        this.player.attachedDynamicPlatform=null;
        this.player._attachedDynFramePos=null;
      }
    }
    if(this.world?.isHolodeck&&snap.holodeckTiles){
      for(const {instanceIndex,resource,animGroup,animFrame} of snap.holodeckTiles){
        this.world.setHolodeckTileState(instanceIndex,resource,animGroup,animFrame,{force:true});
      }
    }
  }
  applyAuthoritativeSnapshot(sampled){
    if(!sampled)return;
    this.applyAuthoritativeWorldState(sampled,{syncDynamicFrames:false});
    for(const rp of sampled.players??[]){
      if(rp.slot===this.localPlayerSlot){
        this.slotDeaths[rp.slot]=rp.deaths??this.slotDeaths[rp.slot]??0;
        this.slotKills[rp.slot]=rp.kills??this.slotKills[rp.slot]??0;
        continue;
      }
      const remote=this.remotePlayers.get(rp.slot);
      if(!remote)continue;
      const prevRemoteGroup=remote.group;
      remote.x=rp.x;remote.y=rp.y;remote.z=rp.z;
      remote.vx=rp.vx??0;remote.vy=rp.vy??0;remote.vz=rp.vz??0;
      remote.facing=rp.facing;
      remote.group=rp.group;
      remote.actionSerial=rp.actionSerial??remote.actionSerial;
      remote.frameTime=rp.frameTime??0;
      remote.hp=rp.hp;
      if(rp.maxHp>0)remote.maxHp=rp.maxHp;
      if(rp.transformGauge!==undefined)remote.transformGauge=rp.transformGauge;
      remote.transformed=Boolean(rp.transformed);
      remote.alternateModel=Boolean(rp.alternateModel&&rp.transformed);
      remote.specialMode=Boolean(rp.specialMode);
      remote.transformPending=Boolean(rp.transformPending);
      remote.dead=Boolean(rp.dead);
      remote.confirmedDown=Boolean(rp.confirmedDown);
      remote.deathClipComplete=Boolean(rp.confirmedDown);
      if([4,5,6,11,12,13,76].includes(prevRemoteGroup)&&[0,1,2,75].includes(rp.group)&&!remote.dead){
        const rModel=this.remotePlayerModel(remote);
        if(rModel)this.onPlayerLanding?.(rModel,{...remote,group:prevRemoteGroup},remote.slot);
      }
      if(!rp.respawnActive&&!rp.dead){
        remote.pvpRespawnAt=null;
        remote.pvpRespawnDuration=0;
      }
      if(rp.protected)remote.protectionUntil=Math.max(remote.protectionUntil??0,this.time+0.1);
      else remote.protectionUntil=0;
      if(rp.guardEffect)remote.guardEffectPulse=(remote.guardEffectPulse??0)+1;
      remote.flinchSlide=Boolean(rp.flinchSlide);
      remote.flag5ec=Boolean(rp.flag5ec);
      remote.positionCorrection=null;remote.positionCorrectionFrame=0;remote.hasNetPose=true;
      this.slotDeaths[rp.slot]=rp.deaths??this.slotDeaths[rp.slot]??0;
      this.slotKills[rp.slot]=rp.kills??this.slotKills[rp.slot]??0;
    }
    for(const sn of sampled.npcs??[]){
      const enemy=this.enemies.find(e=>e.id===sn.id);
      if(!enemy)continue;
      if((sn.reborn??0)!==(enemy.reborn??0)){
        const nextType=enemy.definition?.rebirthType;
        const def=Number.isInteger(nextType)&&nextType>=0
          ?this.sector.monsterDefinitions.records.find(d=>d.id===nextType)
          :null;
        if(def&&this.models.has(def.image)){
          const [hx,hy,hz]=enemy.home;
          const fresh=this.makeEnemy({id:enemy.id,monster:def.id,image:def.image,name:def.name,x:hx,y:hy,z:hz,direction:enemy.direction,reserved:false});
          Object.assign(enemy,fresh,{reborn:sn.reborn});
        }else{
          enemy.reborn=sn.reborn;
        }
      }
      if(enemy.team===3)enemy.mercenaryActivations=sn.mercenaryActivations??0;
      if(enemy.isBaseMercenary){
        const prevActive=enemy.active;
        enemy.respawnCount=sn.mercenaryActivations??0;
        if(prevActive&&!sn.active&&sn.hp<=0){
          enemy.deadAt=this.time;
          const limit=this.baseRespawnConfig?.revivalLimit??5;
          enemy.respawnDuration=(limit<=0||(enemy.respawnCount+1)<limit)?this.baseRespawnDuration(enemy.respawnCount,true):0;
        }else if(sn.active&&sn.hp>0){
          enemy.deadAt=null;enemy.respawnDuration=0;
        }
      }
      const prevHp=enemy.hp;
      enemy.active=Boolean(sn.active);
      enemy.group=sn.group;
      enemy.state=sn.state;
      enemy.x=sn.x;enemy.y=sn.y;enemy.z=sn.z;
      enemy.facing=sn.facing;
      enemy.actionSerial=sn.actionSerial??enemy.actionSerial;
      enemy.frameTime=sn.frameTime??0;
      enemy.hp=sn.hp;
      if(enemy.id<128&&!enemy.isBaseObjective&&prevHp>0&&sn.hp<=0){
        if(enemy.isObject)this.objectsDestroyed++;
        else this.kills++;
      }
      if(sn.maxHp>0)enemy.maxHp=sn.maxHp;
      enemy.flash=sn.hurtFlash?0.12:0;
      enemy.guardPushback=Boolean(sn.guardPushback);
      enemy.protectionActive=Boolean(sn.protectionActive);
      enemy.flinchSlide=Boolean(sn.flinchSlide);
      enemy.positionCorrection=null;enemy.positionCorrectionFrame=0;enemy.hasNetPose=true;
    }
    if(Array.isArray(sampled.projectiles)){
      const prevById=new Map([...this.enemyProjectiles,...this.fieldGunProjectiles].map(p=>[p.id,p]));
      const nextEnemy=[],nextFg=[];
      const authoredStep=(this.lastStepDt??SETTINGS.simulationStep)*SETTINGS.updatesPerSecond;
      for(const pr of sampled.projectiles){
        const def=nativeEnemyBulletDefinition(pr.bulletType);
        const model=def?.model??'fgun_bullet_00';
        const direction=pr.kind===1?(DIRECTIONS[pr.angleDeg&7]??[0,0,1]):nativeEnemyBulletHeading(pr.angleDeg);
        const id=(pr.kind===1?'fg-':'npc-')+pr.ownerSlot+'-'+pr.id;
        const prev=prevById.get(id);
        const speed=def?.speed??40;
        const stateCode=pr.stateCode??0;
        const dist=Math.hypot((pr.x??0)-(pr.ox??0),(pr.z??0)-(pr.oz??0));
        const flightAge=speed>0?dist/speed:((prev?.age??0)+authoredStep);
        const frame=stateCode===0
          ?Math.max(0,Math.floor(flightAge+1e-9))
          :(prev?.frame??Math.max(0,Math.round(flightAge)));
        const impactAgeFloat=stateCode>0
          ?(prev&&prev.nativeState===stateCode?(prev.impactAgeFloat??prev.impactAge??0)+authoredStep:0)
          :0;
        const nativeGroups=this.bulletModelMetadata(model)?.groups;
        const entry={
          id,
          bulletId:pr.id,
          shooterId:pr.kind===1?undefined:pr.ownerSlot,
          ownerSlot:pr.ownerSlot,
          bulletType:pr.bulletType,
          model,
          ...(nativeGroups?{nativeGroups}:{}),
          nativeState:stateCode,
          state:stateCode>0?'impact':'flight',
          origin:[pr.ox,pr.oy,pr.oz],
          position:[pr.x,pr.y,pr.z],
          direction,
          speed,
          frame,
          age:stateCode===0?flightAge:(prev?.age??flightAge),
          impactAge:Math.floor(impactAgeFloat+1e-9),
          impactAgeFloat,
        };
        if(pr.kind===1)nextFg.push(entry);
        else nextEnemy.push(entry);
      }
      this.enemyProjectiles=nextEnemy;
      this.fieldGunProjectiles=nextFg;
    }
  }
  applyAuthoritativeEvents(events=[]){
    const buildContactPose=(actor,model,ev)=>{
      const group=Number.isInteger(ev.attackGroup)&&model?.motion?.groups?.[ev.attackGroup]?ev.attackGroup:actor.group;
      const frame=Number.isInteger(ev.attackFrame)?ev.attackFrame:undefined;
      return frame!==undefined?{...actor,group,frame,frameTime:frame/SETTINGS.updatesPerSecond}:{...actor,group};
    };
    for(const ev of events){
      if(!ev||typeof ev!=='object')continue;
      if(ev.type==='player-hit'||ev.type==='npc-player-hit'){
        if(ev.targetSlot===this.localPlayerSlot){
          this.hp=ev.hp??this.hp;
          if(ev.damage!==undefined)this.damageTaken+=Math.max(0,ev.damage);
          if(ev.reaction!==undefined){
            this.setPlayerReactionHeading(ev.reaction,ev.heading??0,{slide:Boolean(ev.slide)});
          }
          if(ev.guarded)this.blocks++;
          if(ev.crashSound!=null)this.onPushableSound?.(ev.crashSound,{x:ev.x??0,y:ev.y??0,z:ev.z??0});
          this.record({type:ev.guarded?'guard':'player-hit',id:ev.npcId??ev.sourceId??ev.sourceSlot??-1,damage:ev.damage??0,hp:this.hp,reaction:ev.reaction,x:ev.x??this.player.x,y:ev.y??this.player.y,z:ev.z??this.player.z});
        }else{
          const target=this.remotePlayers.get(ev.targetSlot);
          if(ev.sourceSlot===this.localPlayerSlot){
            this.damageDealt+=Math.max(0,ev.damage??0);
          }
          this.record({
            type:ev.type==='npc-player-hit'?'player-hit':'pvp-hit',
            targetSlot:ev.targetSlot,
            showDamage:ev.sourceSlot===this.localPlayerSlot,
            damage:ev.damage??0,
            critical:Boolean(ev.critical),
            hp:ev.hp??target?.hp??0,
            reaction:ev.reaction??17,
            x:ev.x??target?.x??0,
            y:ev.y??target?.y??0,
            z:ev.z??target?.z??0,
          });
        }
        if(ev.sourceSlot!=null&&ev.sourceSlot>=0&&!ev.projectile&&!ev.hazard){
          const atk=ev.sourceSlot===this.localPlayerSlot?this.player:this.remotePlayers.get(ev.sourceSlot);
          const atkModel=ev.sourceSlot===this.localPlayerSlot?this.playerModel:this.remotePlayerModel(atk);
          if(atk&&atkModel){
            const contactPose=buildContactPose(atk,atkModel,ev);
            this.onMeleeSound?.(atkModel,contactPose);
            this.onPlayerMeleeEffect?.(atkModel,contactPose,ev.sourceSlot);
          }
        }else if(ev.npcId!=null&&!ev.projectile){
          const npc=this.enemies.find(e=>e.id===ev.npcId);
          if(npc?.model){
            const contactPose=buildContactPose(npc,npc.model,ev);
            this.onMeleeSound?.(npc.model,contactPose);
            this.onEnemyMeleeEffect?.(contactPose);
          }
        }
      }else if(ev.type==='enemy-hit'){
        const npc=this.enemies.find(e=>e.id===ev.id);
        if(ev.sourceSlot===this.localPlayerSlot){
          this.damageDealt+=Math.max(0,ev.damage??0);
        }
        if(ev.sourceSlot!=null&&ev.sourceSlot>=0&&!ev.projectile&&!ev.hazard){
          const atk=ev.sourceSlot===this.localPlayerSlot?this.player:this.remotePlayers.get(ev.sourceSlot);
          const atkModel=ev.sourceSlot===this.localPlayerSlot?this.playerModel:this.remotePlayerModel(atk);
          if(atk&&atkModel){
            const contactPose=buildContactPose(atk,atkModel,ev);
            this.onMeleeSound?.(atkModel,contactPose);
            this.onPlayerMeleeEffect?.(atkModel,contactPose,ev.sourceSlot);
          }
        }
        // Authoritative critical label 3 is emitted separately via {type:'label', slot, labelCode:3}.
        this.record({type:'enemy-hit',id:ev.id,damage:ev.damage??0,hp:ev.hp??npc?.hp??0,reaction:ev.reaction??17,critical:false,showDamage:ev.sourceSlot===this.localPlayerSlot,x:ev.x??npc?.x??0,y:ev.y??npc?.y??0,z:ev.z??npc?.z??0});
      }else if(ev.type==='npc-npc-hit'){
        const npc=this.enemies.find(e=>e.id===ev.npcId);
        if(npc?.model){
          const contactPose=buildContactPose(npc,npc.model,ev);
          this.onMeleeSound?.(npc.model,contactPose);
          this.onEnemyMeleeEffect?.(contactPose);
        }
      }else if(ev.type==='enemy-guard-block'||(ev.type==='guard'&&ev.targetSlot===-1)){
        const enemy=this.enemies.find(e=>e.id===ev.id);
        if(enemy?.active&&(ev.reborn===undefined||ev.reborn===(enemy.reborn??0))){
          this.receiveNpcGuardPushback(enemy,{rewind:false,group:ev.group,frame:ev.frame});
          this.record({type:'enemy-guard-block',id:enemy.id});
        }
      }else if(ev.type==='guard'||ev.type==='counter-guard'||ev.type==='pvp-guard-hit'){
        const local=ev.targetSlot===this.localPlayerSlot;
        const target=local?this.playerPose:this.remotePlayers.get(ev.targetSlot);
        if(local){
          this.hp=ev.hp??this.hp;
          if(ev.type==='counter-guard')this.player.setGroup(33);
          else{
            this.player.beginGuardImpact();
            this.guardEffectPulse++;
          }
        }else if(target&&ev.type!=='counter-guard'){
          target.guardEffectPulse=(target.guardEffectPulse??0)+1;
        }
        if(target){
          const model=local?this.playerModel:this.remotePlayerModel(target);
          const pose={...target,group:ev.guardGroup??target.group,frame:ev.guardFrame??target.frame};
          this.playPlayerGuardImpact(model,pose,ev.targetSlot);
        }
        if(ev.type==='counter-guard'&&!local&&Number.isInteger(ev.targetSlot)){
          this.record({type:'remote-label',slot:ev.targetSlot,labelCode:2});
        }else{
          this.record({...ev,showDamage:local||ev.sourceSlot===this.localPlayerSlot,damage:ev.damage??0,x:ev.x??target?.x??0,y:ev.y??target?.y??0,z:ev.z??target?.z??0});
        }
      }else if(ev.type==='player-evade'){
        if(ev.targetSlot===this.localPlayerSlot&&ev.reaction!==undefined)this.setPlayerReactionHeading(ev.reaction,ev.heading??0);
        if(ev.targetSlot===undefined||ev.targetSlot===this.localPlayerSlot)this.record({...ev});
        else if(Number.isInteger(ev.targetSlot))this.record({type:'remote-label',slot:ev.targetSlot,labelCode:5});
      }else if(ev.type==='hp-pack'){
        if(ev.slot===undefined||ev.slot===this.localPlayerSlot)this.record(ev);
        else if(Number.isInteger(ev.slot))this.record({type:'remote-label',slot:ev.slot,labelCode:4});
      }else if(ev.type==='label'){
        this.record({type:'remote-label',slot:ev.slot,labelCode:ev.labelCode});
      }else if(ev.type==='base-command'){
        this.applyBaseCommand(ev.slot,ev.command);
      }else if(ev.type==='base-warning'){
        this.baseWarningTick=0;
      }else if(ev.type==='pushable-bounce'||ev.type==='pushable-hit'){
        if(ev.crashSound!=null)this.onPushableSound?.(ev.crashSound,{x:ev.x??0,y:ev.y??0,z:ev.z??0});
      }else if(ev.type==='pvp-respawn-start'){
        if(ev.slot===this.localPlayerSlot){
          this.pvpRespawnDuration=ev.duration??3;
          this.pvpRespawnAt=this.time+this.pvpRespawnDuration;
        }else{
          const remote=this.remotePlayers.get(ev.slot);
          if(remote){
            remote.pvpRespawnDuration=ev.duration??3;
            remote.pvpRespawnAt=this.time+remote.pvpRespawnDuration;
          }
        }
      }else if(ev.type==='pvp-respawn'){
        if(ev.slot===this.localPlayerSlot){
          this.hp=ev.hp??this.maxHp;
          this.playerReaction=null;
          this.voidDefeat=false;
          this.pvpRespawnAt=null;
          this.pvpRespawnDuration=0;
          this.playerProtectionUntil=this.time+2.0;
          if(this.transformed){
            try{this.setPlayerForm(false);}catch{this.transformed=false;}
          }
          this.transformPreview?.reset();
          if(ev.x!==undefined)this.player.x=ev.x;
          if(ev.y!==undefined)this.player.y=ev.y;
          if(ev.z!==undefined)this.player.z=ev.z;
          if(ev.facing!==undefined)this.player.facing=ev.facing;
          this.player.vx=0;this.player.vy=0;this.player.vz=0;
          this.player.grounded=true;this.player.jumpFlight=null;
          this.player.setGroup(0);this.player.frameTime=0;
          this.record({...ev});
        }else{
          const remote=this.remotePlayers.get(ev.slot);
          if(remote){
            remote.dead=false;remote.confirmedDown=false;remote.deathClipComplete=false;
            remote.transformed=false;remote.alternateModel=false;remote.specialMode=false;
            remote.hp=ev.hp??remote.maxHp;
            remote.pvpRespawnAt=null;remote.pvpRespawnDuration=0;
            if(ev.x!==undefined)remote.x=ev.x;
            if(ev.y!==undefined)remote.y=ev.y;
            if(ev.z!==undefined)remote.z=ev.z;
            if(ev.facing!==undefined)remote.facing=ev.facing;
            remote.group=0;remote.frameTime=0;
          }
        }
      }else if(ev.type==='pvp-win'){
        const won=this.rule===0
          ?(this.localPlayerSlot+1===ev.winner)
          :(this.playerTeam(this.localPlayerSlot,this.localPlayerPosition)===ev.winner);
        this.completed=true;
        this.outcome=won?'clear':'die';
      }else if(ev.type==='drop-picked'){
        if(!(ev.dropType===6&&this.rule===3))this.applyDropPickup(ev.dropType,{x:ev.x,y:ev.y,z:ev.z},ev.slot);
      }else if(ev.type==='team-recovered'){
        const sameTeam=this.rule===2||(this.rule===3&&(!ev.team||ev.team===this.playerTeam(this.localPlayerSlot,this.localPlayerPosition)));
        if(sameTeam){
          this.voidDefeat=false;
          this.deathWindowOpen=false;
          this.playerReaction=null;
          if(ev.packSlot===this.localPlayerSlot)this.consumeRevivalPack();
          this.record({type:'team-recovered',packSlot:ev.packSlot,team:ev.team});
        }
      }else if(ev.type==='emote'){
        this.playChatEmote(ev.slot,ev.group);
      }
    }
  }
}

export function computePlayerNpcStrike({character,player,playerModel,transformed,damageScales,enemy,random=Math.random,oneHitKill=false}){
  const group=player.group;
  const attacker=nativeFacingDirection(-Math.sin(player.facing),-Math.cos(player.facing),false);
  const defender=nativeFacingDirection(-Math.sin(enemy.facing),-Math.cos(enemy.facing),false);
  const npcToPlayer=nativeFacingDirection(player.x-enemy.x,player.z-enemy.z,false);
  if(nativeEnemyBlocksPlayerStrike(enemy.group,defender,group,attacker,npcToPlayer)){
    const chance=enemy.definition.combat.guardCounterChance??Number(enemy.definition.fields?.[48]??0);
    if(enemy.model.motion.groups[37]?.length&&nativeEnemyGuardCounterRoll(chance,random)){
      return {blocked:true,counter:true,damage:0,critical:false};
    }
    return {blocked:true,counter:false,damage:0,critical:false,defender};
  }
  const unscaledBase=nativeSectorAttackBase(character,group,enemy.definition,{transformed,scale:1});
  const skillBase=nativeActiveSkillDamage(unscaledBase,group,player.activeSkillFlags);
  const base=Math.trunc(skillBase*Math.fround(damageScales?.outgoing??1));
  let damage=nativeDamage(base,random);
  const chance=group===33?nativeCounterCriticalChance(character.criticalChance??0,player.counterGuardAbility):character.criticalChance??0;
  const critical=!transformed&&[10,33].includes(group)&&nativeRandMod(random,1000)<chance;
  if(critical)damage=Math.trunc(damage*1.5);
  if(oneHitKill&&enemy.hp>0)damage=Math.max(damage,enemy.hp);
  return {blocked:false,counter:false,damage,critical,guardCrush:group===34};
}

export function computePlayerPvpStrike({attackerChar,attackerSim,attackerTransformed,defenderState,damageScales,random=Math.random,oneHitKill=false,pvpLightHits=0,defenderGuardingOverride=null}){
  const group=attackerSim.group;
  const attackerDir=nativeFacingDirection(-Math.sin(attackerSim.facing),-Math.cos(attackerSim.facing),false);
  const radial=[57,58,59,60].includes(group)?nativeFacingDirection(defenderState.x-attackerSim.x,defenderState.z-attackerSim.z):-1;
  const attackHeading=radial>=0?radial:attackerDir<0?0:attackerDir;
  const heading=(attackHeading+4)&7;
  const unscaledBase=nativeSectorAttackBase(attackerChar,group,{fields:Array(15).fill('0')},{transformed:attackerTransformed,scale:1});
  let skillBase=nativeActiveSkillDamage(unscaledBase,group,attackerSim.activeSkillFlags);
  if(attackerTransformed&&!defenderState.transformed)skillBase=Math.trunc(skillBase*(1000-(defenderState.transDefense??0))/1000);
  if(!attackerTransformed&&defenderState.transformed){
    const attack=attackerChar.transBotAttack??1000;
    const enhanced=attackerSim.activeSkillFlags&&(attackerSim.activeSkillFlags.ion===2||attackerSim.activeSkillFlags.rush===2||attackerSim.activeSkillFlags.upper===2);
    skillBase=Math.trunc(skillBase*(enhanced?1000+2*(attack-1000):attack)/1000);
  }
  if(defenderState.transformed)skillBase=Math.trunc(skillBase/3);
  const base=Math.trunc(skillBase*Math.fround(damageScales?.outgoing??1));
  let damage=nativeDamage(base,random);
  const guardCrush=group===34;
  let guarding=false;
  if(defenderGuardingOverride!==null){
    guarding=Boolean(defenderGuardingOverride);
  }else if([28,31].includes(defenderState.group)){
    const hit=radial>=0?((radial+4)&7):(nativeFacingDirection(-Math.sin(attackerSim.facing),-Math.cos(attackerSim.facing))+4)%8;
    const guard=nativeFacingDirection(-Math.sin(defenderState.facing),-Math.cos(defenderState.facing));
    guarding=guard===hit||guard===(hit+7)%8||guard===(hit+1)%8;
  }
  if(!guardCrush&&guarding){
    const counterGuard=defenderState.group===31&&!defenderState.transformed;
    const chip=counterGuard?0:Math.max(0,nativeGuardDamage(damage,defenderState.guardReduction??0));
    return {evaded:false,guarded:true,counterGuard,chip,rawDamage:damage,heading,critical:false,guardCrush:false,guardCrushed:false};
  }
  const lightAttack=[7,8,9,34].includes(group);
  // 0x48a530:361-371: heavy/special PvP melee rolls untransformed defender evade (per 1000).
  if(!lightAttack&&!defenderState.transformed&&nativeRandMod(random,1000)<(defenderState.evade??0)){
    return {
      evaded:true,guarded:false,counterGuard:false,damage:0,nextHp:defenderState.hp,
      critical:false,guardCrush:false,guardCrushed:false,heading,impactClass:0,
      slide:false,nextLightHits:0,reactionGroup:36,stunApplied:false,
    };
  }
  const chance=group===33?nativeCounterCriticalChance(attackerChar.criticalChance??0,attackerSim.counterGuardAbility):attackerChar.criticalChance??0;
  const critical=!attackerTransformed&&[10,33].includes(group)&&nativeRandMod(random,1000)<chance;
  if(critical)damage=Math.trunc(damage*1.5);
  if(oneHitKill)damage=Math.max(damage,defenderState.hp);
  const nextHp=Math.max(0,defenderState.hp-Math.max(0,damage));
  const targetStunned=defenderState.group===30;
  const targetAirborne=AIR_HIT_GROUPS.includes(defenderState.group);
  let impactClass=1,slide=false,nextLightHits=0;
  if(lightAttack){
    if(targetStunned)impactClass=2;
    else if(targetAirborne||nextHp===0)impactClass=attackerTransformed?2:1;
    else{
      slide=Boolean(attackerSim.actionDirection&&(attackerSim.actionDirection[0]!==0||attackerSim.actionDirection[1]!==0));
      if(pvpLightHits<3){impactClass=0;nextLightHits=pvpLightHits+1;}
      else{impactClass=1;slide=false;nextLightHits=0;}
    }
  }else{
    impactClass=critical?3:attackerTransformed?2:1;
  }
  const reactionGroup=nativePlayerHitReactionGroup(impactClass,{
    passiveA8:defenderState.passiveA8,transformed:defenderState.transformed,
    randomBit:impactClass===0?nativeRandMod(random,2):0,
  });
  // 0x48a530:408-414: only Stun-Attack (group 35 / +0x8d0) requests deferred recovery 30.
  const stunApplied=Boolean(group===35&&nextHp>0&&defenderState.group!==30);
  return {
    evaded:false,guarded:false,counterGuard:false,damage,nextHp,critical,
    guardCrush,guardCrushed:Boolean(guardCrush&&guarding),
    heading,impactClass,slide,nextLightHits,reactionGroup,stunApplied,
  };
}

export function applySectorRecoveryState({combat,sector,state,spectating=false,onResume=()=>{}}){
  if(!combat||!sector)return;
  const epoch=sector.recoveryEpoch??0;
  combat.setRecoveryEpoch(epoch,()=>{
    if(epoch>state.appliedRecoveryEpoch){
      state.appliedRecoveryEpoch=epoch;
      if(sector.phase==='playing'){
        if(Number.isInteger(sector.recoveryPackSlot)){
          state.appliedPackEpochs.add(epoch);
          const wasDown=combat.dead;
          if(sector.recoveryPackSlot===combat.localPlayerSlot&&!combat.useRevivalPack(spectating))combat.consumeRevivalPack();
          combat.recoverTeam();
          if(wasDown&&!combat.dead)onResume();
        }else if(sector.recoveryPackSlot===null){
          const wasDown=combat.dead;
          const anyRemoteDown=[...combat.remotePlayers.values()].some(remote=>remote.dead||remote.confirmedDown);
          if(wasDown||anyRemoteDown){
            combat.recoverTeam();
            if(wasDown&&!combat.dead)onResume();
          }
        }
      }
    }else if(sector.phase==='playing'&&Number.isInteger(sector.recoveryPackSlot)&&!state.appliedPackEpochs.has(epoch)){
      state.appliedPackEpochs.add(epoch);
      const wasDown=combat.dead;
      if(sector.recoveryPackSlot===combat.localPlayerSlot&&!combat.useRevivalPack(spectating))combat.consumeRevivalPack();
      combat.recoverTeam();
      if(wasDown&&!combat.dead)onResume();
    }else if(sector.recoveryEpoch===undefined&&sector.recoveryPackSlot===undefined&&sector.phase==='playing'&&(sector.revivalPackUsed||sector.revivedSlots?.length)){
      const wasDown=combat.dead;
      const anyRemoteDown=[...combat.remotePlayers.values()].some(remote=>remote.dead||remote.confirmedDown);
      if(wasDown||anyRemoteDown){
        if(sector.revivalPackUsed&&sector.revivedSlots?.includes(combat.localPlayerSlot)&&!state.appliedPackEpochs.has(0)){
          state.appliedPackEpochs.add(0);
          if(!combat.useRevivalPack(spectating))combat.consumeRevivalPack();
        }
        combat.recoverTeam();
        if(wasDown&&!combat.dead)onResume();
      }
    }
    if(combat.authorityMode!=='client'&&!(combat.isPvpRule()&&['ended','result'].includes(sector.phase))){
      combat.applyRemoteLife(sector.deadSlots??[]);
    }
  });
}
