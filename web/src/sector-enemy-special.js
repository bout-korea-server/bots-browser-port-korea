const digit=(value,place)=>Math.trunc(value/place)%10;

export function nativeEnemySpecial(definition,group){
  if(!Number.isInteger(group)||group<31||group>35)return null;
  const index=group-31;
  const word=Number(definition.fields?.[42+index]??0)|0;
  //60c920 reads the high digits for31 before reducing field42. Its later
  //high-digit reads for32..35 use that already reduced field42.
  const highDigits=index===0?word:(Number(definition.fields?.[42]??0)|0)%1000;
  return {
    cooldownSeconds:word%1000,
    damageMultiplier:digit(word,100000),
    impact:digit(highDigits,1000000),
    forceContact:(definition.combat?.guardBypassFlags?.[index]??digit(highDigits,10000000))===1,
    vulnerable:digit(word,10000)!==0,
    stationary:digit(word,1000)!==0||Number(definition.fields?.[67]??0)!==0
  };
}

export function nativeEnemySpecialReady(seconds,nowMs,receivedAtMs){
  //5f3630 compares the unsigned elapsed clock with a strict JA.
  return seconds!==0&&((nowMs-receivedAtMs)>>>0)>(Math.imul(seconds,1000)>>>0);
}
