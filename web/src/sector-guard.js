// Local passive abilities and counter critical rules from47ddc0/5d5790.
// See research/enhanced-guard-findings.md; IDs refer to original equipped items.
export function nativeLocalGuardAbilities(equipment){
  if(!Array.isArray(equipment)||equipment.length!==19||Array.from(equipment).some(value=>!Number.isInteger(value)||value<0||value>0xffffffff))throw Error('Missing or invalid original equipment');
  const skill=equipment[11];
  return {counterGuardAbility:[0x3d3025,0x3d3028].includes(skill)?2:skill===0x3d3011?1:0,
    guardTurnAbility:[0x3d3018,0x3d302f,0x3d3032].includes(skill)?1:0};
}
export function nativeCounterCriticalChance(chance,ability){
  if(!Number.isInteger(chance)||chance< -0x80000000||chance>0x7fffffff)throw Error('Invalid local critical chance');
  if(![0,1,2].includes(ability))throw Error('Invalid counter guard ability');
  // IMUL is signed32. The native comparison is strict per1000, without a cap.
  return ability===2?Math.imul(chance,2):chance;
}
export function nativeGuardPacketDamage(damage,scale){
  if(!Number.isInteger(damage)||!Number.isFinite(scale))throw Error('Invalid guard packet damage or scale');
  // Sector5d94b0 applies incoming Play+8 again when forming0xbd6. Capacity
  // compared the earlier jittered damage; chip reduction consumes THIS value.
  return Math.trunc(damage*Math.fround(scale));
}
