import {nativeRandMod} from './native-rng.js';

// NPC+510 per-attacker light flinches and 6003f0's field41 counter request.
// Native 0x6003f0 sets comboStage (+0x260) = 3 and calls 0x600be0(npc, 7, facing, 0),
// which emits 0xc2a selector 3 -> 0x5e0468 (Sector) / 0x56b3a0 (Base) -> action 10
// unconditionally (never 36 or 40 even if +0xd04/+0xd08 are already armed),
// incrementing normalFinisherCount (+0xd00) by 1.
export const NATIVE_ENEMY_RETALIATION_ACTION = 10;
export const NATIVE_ENEMY_CRISIS_ESCAPE_ACTION = 38;
export const NATIVE_ENEMY_UNCONDITIONAL_ARMOR_GROUPS = Object.freeze([38, 39, 40, 41]);

export function nativeEnemyRetaliationAttacker(counts,chance,random=Math.random){
  // Native scans 144 signed counters in ascending slot order. A failed roll
  // preserves all counts; the caller clears the table on the first success.
  for(let slot=0;slot<144;slot++)if((counts.get(slot)??0)>=6){
    if(Math.floor(random()*100)<Math.trunc(chance))return slot;
  }
  return -1;
}
export function nativeEnemyStaggerCount(count){return ((count??0)+1)|0;}
export function nativeEnemyHasActionArmor(group,alternate36){
  // 0x5ef680: +0xd04 protects 7/8/9/36; actions 38/39/40/41 assert protection +0x18 unconditionally.
  return (Boolean(alternate36)&&[7,8,9,36].includes(group))||NATIVE_ENEMY_UNCONDITIONAL_ARMOR_GROUPS.includes(group);
}
// 396-native-monster-ai.c:312-348 (p_monai.bin col 51 = +0x73198 = +0x1cc66):
// When finishing light flinch (15/16) with > 2 living opposing players inside
// fields[30] * scale XZ radius and _rand() % 100 < col51, break out with armored group 38 (0x26).
export function nativeEnemyCrisisEscapeReady({enemy,nearbyLivingPlayers=0,random=Math.random}={}){
  const chance=Number(enemy?.definition?.fields?.[51]??0);
  if(!(chance>0)||!(nearbyLivingPlayers>2))return false;
  if(!(enemy?.model?.motion?.groups?.[NATIVE_ENEMY_CRISIS_ESCAPE_ACTION]?.length>0))return false;
  return nativeRandMod(random,100)<Math.trunc(chance);
}
