// Ordinary NPC plan11, running attack14 (plan9), flee run2 (plan10), guard27..29 and anti-air39, from5f3630/604c70/6003f0/611ca0/6130c0/5fbb90/5fd0c0.
const UNAVAILABLE_PLAYER_ACTIONS=new Set([17,18,19,20,21,22,23,24,26,41]);
const PLAYER_AIR_COUNTER_ACTIONS=new Set([4,5,6,76,11,12,13]);
const NPC_AIR_COUNTER_ACTIONS=new Set([4,5,6,11,12,13]);
const PLAYER_GUARD_THREAT_ACTIONS=new Set([7,8,9,10,11,12,13,14,57,58,59,60,61,62,63,64,65,66,67]);
const PLAYER_RADIAL_SPIN_ACTIONS=new Set([57,58,59,60]);
export function nativeEnemyTargetEligible(group,protectedTarget=false,specialBypass=false){
  // Flagged31..35 can bypass the native recovery/protection exclusions.
  // Evasion36 is deliberately eligible here: the ledger write precedes its exit.
  return specialBypass||(!protectedTarget&&!UNAVAILABLE_PLAYER_ACTIONS.has(group));
}
export function nativeEnemyComboContinuation(group,stage,targetAction,distance,reach){
  // Completion flag14 is checked by the caller. Plan11 stages1/2/3 require
  // target ledger7/8/9 respectively. Equality at the XZ reach boundary aborts.
  if(![7,8,9].includes(group)||stage!==group-6||targetAction!==group||!(Math.fround(distance)<reach))return 0;
  // Return the baseline10; the caller applies the traced36/40 flag priority.
  return group+1;
}
export function nativeEnemyRunApproachAction(runPlan,distance,{walkRange=0,jumpRange=0,runJumpRange=0}={}){
  // Native5f3630 cases4/5 store XZ distance to float32 before strict FCOMP:
  // case4: runPlan0 && d<walkRange -> brake3 (plan3).
  // case5: d<runJumpRange -> runPlan2 selects jump6 (plan8); else d<jumpRange && runPlan1 selects run-attack14 (plan9).
  const d=Math.fround(distance);
  if(runPlan===0)return d<walkRange?3:2;
  if(d<runJumpRange){
    if(runPlan===2)return 6;
    if(runPlan===1&&d<jumpRange)return 14;
  }
  return 2;
}
export function nativeEnemyAirCounterEligible(group,{npcTarget=false}={}){
  // Native6130c0 checks player+844 against4/5/6/76/11/12/13; NPC+270 omits76.
  return (npcTarget?NPC_AIR_COUNTER_ACTIONS:PLAYER_AIR_COUNTER_ACTIONS).has(group);
}
export function nativeEnemyAirCounterRoll(group,chance,random=Math.random,options={}){
  // Non-air targets exit before _rand()%100; eligible air targets roll <field52.
  if(!nativeEnemyAirCounterEligible(group,options))return false;
  return Math.floor(random()*100)<Math.trunc(chance);
}
export function nativeEnemyFleeRoll(chance,random=Math.random){
  // Native5f3630 case0 (5f4ae5..5f4b1d) rolls _rand()%100 < field50 (+73194).
  // Skip RNG when field50<=0 since _rand()%100 is nonnegative.
  const limit=Math.trunc(chance);
  return limit>0&&Math.floor(random()*100)<limit;
}
export function nativeEnemyFleeEnded(distance,pursuitRange,navigationBlocked=false){
  // Native5f3630 case10 (5f778c..5f77db) stores XZ distance to float32 before
  // FCOMP pursuitRange (+7314c) with TEST AH,0x1 (strict d>pursuitRange or NaN),
  // or exits when5fb3b0 sets NPC+d10!=0 on blocked step/detour.
  return Boolean(navigationBlocked)||!(Math.fround(distance)<=pursuitRange);
}
export function nativeEnemyGuardThreat(playerGroup,distanceSq,guardRange,npcToPlayerOctant,playerOctant,reactionMs,{playerAlive=true}={}){
  // Native611ca0 (vtable+0x1c): 3D distSq < float32(field38*field38), player+844
  // in7..14 or57..67, and612de0 cone check (bypassed for radial spins57..60).
  const r=Math.trunc(guardRange);
  if(!playerAlive||r<=0||!PLAYER_GUARD_THREAT_ACTIONS.has(playerGroup))return -1;
  const limitSq=Math.fround(Math.imul(r,r));
  if(!(Math.fround(distanceSq)<limitSq))return -1;
  if(!PLAYER_RADIAL_SPIN_ACTIONS.has(playerGroup)){
    if(npcToPlayerOctant<0||playerOctant<0)return -1;
    const opp=(playerOctant+4)&7,toward=npcToPlayerOctant&7;
    if(opp!==((toward+7)&7)&&opp!==toward&&opp!==((toward+1)&7))return -1;
  }
  // Native611ca0 sets -2 (hold28) on active threat, and returns slot0 only when
  // NPC+ac0[slot] > 299ms (6165e0 accumulator), resetting that timer in caller.
  return Math.floor(reactionMs+1e-6)>299?0:-2;
}
export function nativeEnemyGuardRoll(threatStatus,chance,random=Math.random){
  // Native5f3630 case0/case3: only threatStatus != -1 && != -2 rolls _rand()%100 < field36.
  if(threatStatus===-1||threatStatus===-2)return false;
  const limit=Math.trunc(chance);
  return limit>0&&Math.floor(random()*100)<limit;
}
export function nativeEnemyBlocksPlayerStrike(enemyGroup,enemyOctant,playerGroup,playerOctant,npcToPlayerOctant,{unblockable=playerGroup===34}={}){
  // Native5d5790 (379:221..260): NPC in27/28 blocks within +/-1 octant of
  // incoming heading ((playerOctant+4)&7, or faceTarget octant for57..60),
  // unless player+8d4!=0 (guard-break34 in249:429). Release29 does not block.
  if((enemyGroup!==27&&enemyGroup!==28)||unblockable||enemyOctant<0)return false;
  const incoming=PLAYER_RADIAL_SPIN_ACTIONS.has(playerGroup)?npcToPlayerOctant:(playerOctant<0?-1:(playerOctant+4)&7);
  if(incoming<0)return false;
  const def=enemyOctant&7,inc=incoming&7;
  return def===((inc+7)&7)||def===inc||def===((inc+1)&7);
}
