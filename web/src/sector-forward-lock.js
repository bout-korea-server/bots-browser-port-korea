// Per-player forward progression. The shared world still opens sections for
// lagging co-op players; a player who has entered a newer block cannot return.
const finiteBounds=b=>b&&['xMin','xMax','zMin','zMax'].every(k=>Number.isFinite(b[k]))&&b.xMin<b.xMax&&b.zMin<b.zMax;
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export function sectorUnlockedBounds(blocks,activeIndex,lockIndex=0){
  if(!Array.isArray(blocks)||!Number.isInteger(activeIndex)||activeIndex<0||activeIndex>=blocks.length)return null;
  const start=clamp(Number.isInteger(lockIndex)?lockIndex:0,0,activeIndex);
  const list=blocks.slice(start,activeIndex+1).map(b=>b?.bounds);
  if(!list.length||!list.every(finiteBounds))return null;
  return {xMin:Math.min(...list.map(b=>b.xMin)),xMax:Math.max(...list.map(b=>b.xMax)),zMin:Math.min(...list.map(b=>b.zMin)),zMax:Math.max(...list.map(b=>b.zMax))};
}
function innerBounds(b,radius){
  // In narrow authored rooms the inset must never invert the rectangle.
  const x=Math.min(Math.max(0,radius),(b.xMax-b.xMin)/2-0.01);
  const z=Math.min(Math.max(0,radius),(b.zMax-b.zMin)/2-0.01);
  return {xMin:b.xMin+x,xMax:b.xMax-x,zMin:b.zMin+z,zMax:b.zMax-z};
}
export function resolveForwardLock(blocks,activeIndex,actor,previous=0){
  if(!sectorUnlockedBounds(blocks,activeIndex,0)||!Number.isFinite(actor?.x)||!Number.isFinite(actor?.z))return Math.max(0,previous||0);
  const lock=clamp(Number.isInteger(previous)?previous:0,0,activeIndex);
  const radius=Number.isFinite(actor.radius)?Math.max(0,actor.radius):0;
  // Each player crosses independently, including a slow teammate still in block 0.
  // Wait until the whole player body enters; never close the opening mid-crossing.
  for(let i=activeIndex;i>lock;i--){
    const b=blocks[i]?.bounds;
    if(!finiteBounds(b))continue;
    const q=innerBounds(b,radius);
    if(actor.x>=q.xMin&&actor.x<=q.xMax&&actor.z>=q.zMin&&actor.z<=q.zMax)return i;
  }
  return lock;
}
export function enforceForwardLock(blocks,activeIndex,actor,{advance=true}={}){
  if(!actor||!sectorUnlockedBounds(blocks,activeIndex,0))return {index:0,corrected:false};
  const previous=clamp(Number.isInteger(actor.forwardLockIndex)?actor.forwardLockIndex:0,0,activeIndex);
  const index=advance?resolveForwardLock(blocks,activeIndex,actor,previous):previous;
  actor.forwardLockIndex=index;
  if(index===0||!Number.isFinite(actor.x)||!Number.isFinite(actor.z))return {index,corrected:false};
  const b=sectorUnlockedBounds(blocks,activeIndex,index);
  const q=innerBounds(b,Number.isFinite(actor.radius)?actor.radius:0);
  const x=clamp(actor.x,q.xMin,q.xMax),z=clamp(actor.z,q.zMin,q.zMax);
  const corrected=x!==actor.x||z!==actor.z;
  if(x!==actor.x){actor.x=x;if(Number.isFinite(actor.vx))actor.vx=0;}
  if(z!==actor.z){actor.z=z;if(Number.isFinite(actor.vz))actor.vz=0;}
  return {index,corrected};
}

// Stop every movement source on a void death without teleporting the actor.
export function freezeVoidActor(actor){
  if(!actor)return;
  actor.cancelBufferedInput?.();
  Object.assign(actor,{vx:0,vy:0,vz:0,jumpFlight:null,skillFlight:false,
    grounded:false,actionDirection:[0,0],queuedAttack:null,pendingAttack:null,
    attachedDynamicPlatform:null,_attachedDynFramePos:null,lastLandedGroup:null,
    airAttackUsed:false,guardImpactCounter:null});
}
