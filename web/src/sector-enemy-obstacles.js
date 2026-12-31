// 5fae20/5fb3b0: locally owned NPCs with script field20 nonzero may request
// an obstacle jump after strict unsigned elapsed>9ms. Moving-air and brake
// actions do not enter this branch; group 47 (ranged align) walks with 5.
export function nativeEnemyObstacleJump(group,enabled,ownerSlot,localSlot,nowMs,lastJumpMs){
  if(!enabled||ownerSlot!==localSlot||((nowMs-lastJumpMs)>>>0)<=9)return 0;
  return group===1||group===47?5:group===2?6:0;
}
