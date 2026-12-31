// Local passive AC and run-stop selection recovered from47ddc0 /49a2c0.
// See research/run-stop-abilities-findings.md.
export function nativeLocalRunStopAbility(equipment){
  if(!Array.isArray(equipment)||equipment.length!==19||Array.from(equipment).some(value=>!Number.isInteger(value)||value<0||value>0xffffffff))throw Error('Missing or invalid original equipment');
  return [0x3d3015,0x3d302f,0x3d3032].includes(equipment[11])?1:0;
}
// 49a2c0 (decompiled/706 lines 633-674, 1270-1287): starting a run picks 0x4b
// (75) instead of 2, and its jump picks 0x4c (76) instead of 6, when room
// record +0x1a (raw equipment slot 6, bout_characters.equipwing) is nonzero
// and +0x173 (transformed) is 0. 368 moves 75 like 2 and 76 like 6; 6, 0xd
// and 0x4c share 497330's flight branch, and an air attack from 76 is 0xd.
export function nativeLocalWingRunAbility(equipment){
  if(!Array.isArray(equipment)||equipment.length!==19||Array.from(equipment).some(value=>!Number.isInteger(value)||value<0||value>0xffffffff))throw Error('Missing or invalid original equipment');
  return equipment[6]!==0?1:0;
}
export function nativeRunGroup(transformed,ability){
  if(typeof transformed!=='boolean'||![0,1].includes(ability))throw Error('Missing or invalid native wing-run flags');
  return !transformed&&ability!==0?75:2;
}
export function nativeRunJumpGroup(transformed,ability){
  return nativeRunGroup(transformed,ability)===75?76:6;
}
export function nativeJumpAttackGroup(jumpGroup){
  if(jumpGroup===76)return 13;
  if(![4,5,6].includes(jumpGroup))throw Error('Missing native jump group');
  return jumpGroup+7;
}
export function nativeRunStopGroup(transformed,ability){
  if(typeof transformed!=='boolean'||![0,1].includes(ability))throw Error('Missing or invalid native run-stop flags');
  return !transformed&&ability!==0?73:3;
}
