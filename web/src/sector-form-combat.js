// REA1027/1028/1031: bounded ordinary Sector damage stages before jitter.
// Source offsets and qualifications: research/transformation-combat-findings.md
// and research/sector-damage-scaling-findings.md.
function integer(value,label){
  if(!Number.isInteger(value)||value< -0x80000000||value>0x7fffffff)throw Error('Missing or invalid '+label);
  return value;
}
function multiplier(value){
  if(!Number.isFinite(value))throw Error('Missing or invalid native damage scale');
  return Math.fround(value);
}
function monsterField(definition,column){
  const value=definition?.fields?.[column];
  if(typeof value!=='string'||!/^-?\d+$/.test(value))throw Error('Missing original monster damage field '+column);
  return integer(Number(value),'monster damage field '+column);
}
// 46c390: mode2/3 compare the map record's recommended level with the local
// signed16 level. Both scales are stored as float32 before the clamp tests.
export function nativeSectorLevelDamageScales(playerLevel,mapLevel){
  integer(playerLevel,'local player level');integer(mapLevel,'original map level');
  if(playerLevel< -32768||playerLevel>32767)throw Error('Invalid local player level');
  const delta=(mapLevel-playerLevel)|0;
  if(delta<1)return {outgoing:1,incoming:1};
  return {outgoing:Math.max(Math.fround(.1),Math.fround(1-delta*Math.fround(.03))),
    incoming:Math.min(4,Math.fround(1+delta*Math.fround(.1)))};
}
export function nativeEnhancedBotAttack(activeSkill){
  integer(activeSkill,'local active skill');
  // 47ddc0 sets Play+90/+94/+98 to2 for these complete IDs. Matching the
  // skill family (ID%10000) alone does not select the enhanced multiplier.
  return [0x3d5735,0x3d5738,0x3d573f,0x3d5742,0x3d5749,0x3d574c].includes(activeSkill);
}
export function nativeSectorAttackBase(character,action,target,{transformed=false,scale=1}={}){
  scale=multiplier(scale);
  const minimum=[7,8,9].includes(action);
  const key=transformed?(minimum?'transformedAttackMin':'transformedAttackMax'):(minimum?'attackMin':'attackMax');
  let base=integer(character[key],key);
  if(transformed){
    // NPC73124 = original p_monai column13. This is target resistance;
    // Play+60 (the player's transDefense) is not used in this branch.
    base=Math.trunc(base*(1-monsterField(target,13)/1000));
  }else if(monsterField(target,7)!==0){
    // 5d5790: ordinary normal-body attacks against a flagged monster use
    // Play+64. Enhanced active skills double only its deviation from1000.
    const attack=integer(character.transBotAttack,'local transBotAttack');
    const numerator=nativeEnhancedBotAttack(character.activeSkill)?1000+2*((attack-1000)|0):attack;
    base=Math.trunc(base*(numerator/1000));
  }
  // Native applies the actor manager's float scale after resistance and its
  // first integer conversion, then converts again before damage jitter.
  return Math.trunc(base*scale);
}
export function nativeSectorIncomingBase(base,source,{transformed=false,scale=1,character}={}){
  base=Math.trunc(integer(base,'monster base damage')*multiplier(scale));
  if(transformed){
    // Native IDIV3 truncates FIRST, then multiplies by NPC73120 (column12).
    // The player's transDefense is not a replacement for this monster field.
    base=Math.trunc(Math.trunc(base/3)*(monsterField(source,12)/1000));
  }else if(monsterField(source,7)!==0){
    // 604c70: the scale and its integer conversion precede normal-body
    // Play+60 defense. This branch is bypassed by the transformed body.
    const defense=integer(character?.transDefense,'local transDefense');
    base=Math.trunc(base*(((1000-defense)|0)/1000));
  }
  return base;
}
export function nativeScaledPlayerTravel(parameter,speed){
  if(!Number.isFinite(parameter))throw Error('Missing original BON travel parameter');
  integer(speed,'player movement speed');
  // REA1029: selected BON + normal Play+5c in both forms; FSTP at the vector
  // argument is the final float32 store. Preparation speed at+68 is unrelated.
  return Math.fround((speed/1000)*Math.fround(parameter));
}
