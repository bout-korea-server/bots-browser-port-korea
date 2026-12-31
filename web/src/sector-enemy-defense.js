// NPC guard counter and protection clock, traced in5d5790/6003f0/5ef680.
export function nativeEnemyGuardCounterRoll(chance,random=Math.random){
  // Called only for a blockable frontal contact in27/28. Native uses < per100.
  const limit=Math.trunc(chance);
  return limit>0&&Math.floor(random()*100)<limit;
}
export function nativeEnemyProtectionDeadline(nowMs,durationMs){
  // GetTickCount and its stored deadline are unsigned32, including addition.
  return ((nowMs>>>0)+Math.trunc(durationMs))>>>0;
}
export function nativeEnemyProtectionExpired(deadlineMs,nowMs){
  // Native compares absolute unsigned values, not a signed elapsed difference.
  return (deadlineMs>>>0)<=(nowMs>>>0);
}
