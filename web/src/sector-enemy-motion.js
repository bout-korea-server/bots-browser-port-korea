//5fd330/5fcbb0/5fd0c0: per-tick reactive movement, along current NPC facing.
export function nativeEnemyReactiveTravel(motion,group,counter){
  const parameter={17:'50',18:'54',19:'58'}[group];
  if(parameter)return -motion.nativeParameters[parameter];
  if(![15,16,28].includes(group))throw Error('Unsupported native reactive motion');
  const clip=motion.groups[group],tick=group===28?Math.max(0,counter)%clip.length:Math.min(clip.length-1,Math.max(0,counter));
  return motion.frameMovementParameters[clip.first+tick];
}

//5fb8e0/5fbb90 and5fbe40..5fc900: finite brake3, running-attack14 and
//special31..35 use signed BON floats,
// with scale1.0, current facing, and no pursuit steering or axis retry.
export function nativeEnemySlideTravel(motion,group,counter){
  if(![3,14,31,32,33,34,35].includes(group))throw Error('Unsupported native slide motion');
  const clip=motion.groups[group],tick=Math.min(clip.length-1,Math.max(0,counter));
  return motion.frameMovementParameters[clip.first+tick];
}

// Some shipped monster BONs (e.g. planet03_mon04b First-Nimba, planet03_mon03a)
// author 0.0 across all frames of group 14. Detecting zero-slide clips prevents
// run-attack triggers from stalling far outside melee reach.
export function nativeEnemyGroupHasSlide(motion,group){
  const clip=motion?.groups?.[group];
  if(!clip?.length)return false;
  const params=motion.frameMovementParameters;
  if(!params)return false;
  for(let i=0;i<clip.length;i++){
    if(params[clip.first+i])return true;
  }
  return false;
}

//5fe100 omits12/13 from its speed switch: moving air-attack player queries
// use zero travel even though5fd5f0 uses walk/run travel for NPC neighbors.
export function nativeEnemyPlayerProbeDistance(group,distance){
  return [12,13].includes(group)?0:distance;
}

// 609e59..609f3d uses the cumulative bounds from 4c60c5..4c61ec.
export function nativeEnemyInsideBounds({x,z},radius,{xMin,xMax,zMin,zMax}){
  return x+radius+5<xMax&&x-radius-5>xMin&&z+radius+5<zMax&&z-radius+32>zMin;
}

//5fae20/5fb3b0 also own moving jump5/6 and air-attack12/13 travel.
//NPC BON table basebc7208 makes bc722a/bc722e header offsets34/38;
//the separate player jump-speed fields42/46 are not used by these helpers.
export function nativeEnemyLocomotionTravel(motion,group){
  if([1,5,12,47].includes(group))return motion.nativeParameters['34'];
  if([2,6,13].includes(group))return motion.nativeParameters['38'];
  throw Error('Unsupported native NPC locomotion');
}
