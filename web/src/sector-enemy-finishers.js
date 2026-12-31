// Sector receive5df370: D00 count, D04/D08 thresholds and alternate finishers.
export function nativeEnemyFinisherReceive(state,group,threshold36,threshold40){
  let {normalFinisherCount=0,alternate36=false,alternate40=false}=state;
  if(group===7){
    // A previously armed cycle is consumed only by the next first-punch receive.
    if(alternate36||alternate40)normalFinisherCount=0;
    alternate36=threshold36>0&&normalFinisherCount>=threshold36;
    alternate40=threshold40>0&&normalFinisherCount>=threshold40;
  }else if(group===10)normalFinisherCount=(normalFinisherCount+1)|0;
  else if(group===36||group===40)normalFinisherCount=0;
  return {normalFinisherCount,alternate36,alternate40};
}
export function nativeEnemyAlternateFinisher(alternate36,alternate40){return alternate36?36:alternate40?40:10;}
export function nativeEnemyFinisherProtection(group,alternate36){
  //5ef680 asserts flag18 after deadline expiry without changing deadline1c.
  return !!alternate36&&[7,8,9,36].includes(group)||[40,41].includes(group);
}
export function nativeEnemyFinisherDamageBase(group,definition){
  //604c70's40 branch IDIV5 uses script73100 (field4, D1), BEFORE scale/ftol.
  return group===40?Math.trunc(definition.damageColumns[0]/5):definition.damageColumns[(group>=7&&group<=9)?0:1];
}

export function nativeEnemyFinisher40UsesFlinch(motion,frame){
  const clip=motion.groups[40];
  let remaining=0;
  for(let i=frame;i<clip.first+clip.length;i++)if(motion.frameMetadata[i][0])remaining++;
  return remaining!==1;
}
