// Native5d5790/5df370/6003f0/5f3630: deferred NPC recovery30.
const LIGHT_ACTIONS=new Set([7,8,9,34]);
const AIR_TARGETS=new Set([4,5,6,11,12,13]);
export function nativeEnemyRecentAttackerCount(times,nowMs){
  let count=0;
  // Only the first8 player columns are consulted by this producer. The map
  // contains observed receives; untouched native boot-time zero columns are
  // intentionally not synthesized by the browser's zero-based simulation clock.
  for(let slot=0;slot<8;slot++)if(times.has(slot)&&(((nowMs>>>0)-(times.get(slot)>>>0))>>>0)<10000)count++;
  return count;
}
export function nativeEnemyDeferredRecoveryRequested(playerGroup,targetGroup,recentAttackers,forcedFlag=false){
  // Light attacks consult the window only for airborne NPC targets. The
  // general branch also accepts local player8d0; its special input is unported.
  return LIGHT_ACTIONS.has(playerGroup)?AIR_TARGETS.has(targetGroup)&&recentAttackers>1:recentAttackers>1||!!forcedFlag;
}
export function nativeEnemyRecovery30Completion(completions,complete){
  if(!complete)return {completions,exit:false};
  return completions<1?{completions:(completions+1)|0,exit:false}:{completions,exit:true};
}
