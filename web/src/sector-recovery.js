// REA47ddc0 /4994b0: own-slot passive A0 and recoil landing selection.
// See research/recovery-abilities-findings.md.
export function nativeLocalQuickRecoveryAbility(equipment){
  if(!Array.isArray(equipment)||equipment.length!==19||Array.from(equipment).some(value=>!Number.isInteger(value)||value<0||value>0xffffffff))throw Error('Missing or invalid original equipment');
  return [0x3d3012,0x3d302f,0x3d3032].includes(equipment[11])?1:0;
}
export function nativePlayerRecoveryLandingGroup(hp,transformed,quickRecoveryAbility){
  if(!Number.isInteger(hp)||hp< -0x80000000||hp>0x7fffffff)throw Error('Missing or invalid native player life');
  if(typeof transformed!=='boolean'||![0,1].includes(quickRecoveryAbility))throw Error('Missing or invalid native recovery flags');
  // The native test is LIFE==0, not an invented minimum-health threshold.
  // Transformed survivors skip20 independently of the equipped A0 flag.
  return hp!==0&&(transformed||quickRecoveryAbility!==0)?21:20;
}

export function nativePlayerRecentNpcHitCount(times,nowMs){
  //604c70 counts distinct C44 attacker slots with unsigned age below 5000ms.
  let count=0;
  for(const [slot,time] of times)if(slot>=0&&slot<128&&((nowMs-time)>>>0)<5000)count++;
  return count;
}
