// Equipped active skill packs (sheet pack slot activeSkill, item family 402xxxx)
// in the Sector. Native trace: research/active-skill-revival-findings.md.
//
// 47ddc0 / 59a630 build the local Play flags from the raw id (0xa910e9):
//   Play+88 stun  = (id % 10000 == 1)
//   Play+8c crush = (id % 10000 == 2)
//   Play+90 ion   = (id % 10000 == 3), 2 for 4020021 / 4020024 (Ion-WaveII)
//   Play+94 rush  = (id % 10000 == 4), 2 for 4020031 / 4020034 (RushII)
//   Play+98 upper = (id % 10000 == 5), 2 for 4020041 / 4020044 (Upper-cutII)
// 49a2c0 runs the selector only for an untransformed body (+0x5cc == 0) when
// the input object's code (4514f0) is 2: guard held (key +0x18) with jump
// (key +0x14), the "guard(X) + jump(C)" of the item text. Source actions
// (+0x844) pick the clip:
//   stun 35 / crush 34 from 0, 1, 28, 31;
//   ion 57 / 58 / 59, rush 61 / 62 / 63, upper 65 / 66 / 67 from
//   {0, 1, 28, 31} / {2, 75} / {4, 5, 6, 76} (ground / run / air).
//   59 / 63 land into 60 / 64 (0x482680 -> 0x491520 / 0x4915c0).
// Every other source action leaves the selector without a skill.
// 48a530 / 5d5f06..5d5f81 multiplies NPC damage by 1.5 (ftol) for actions
// 0x39..0x43, and by a further 1.5 when the ion, rush or upper flag is 2,
// before outgoing level scale and damage jitter.
export const ACTIVE_SKILL_ACTIONS=Object.freeze({stun:35,crush:34,ion:[57,58,59],rush:[61,62,63],upper:[65,66,67]});
export const ACTIVE_SKILL_GROUPS=Object.freeze([34,35,57,58,59,60,61,62,63,64,65,66,67]);
export const ACTIVE_SKILL_SLIDE_GROUPS=Object.freeze([58,60,61,62,64]);
export const ACTIVE_SKILL_FALL_GROUPS=Object.freeze([59,63]);
export const ACTIVE_SKILL_UPPER_GROUPS=Object.freeze([65,66,67]);
export const RUSH_CANCEL_GROUPS=Object.freeze([61,62,64]);
export const ACTIVE_SKILL_DAMAGE_SCALE=1.5;
const GROUND_SOURCES=[0,1,28,31],RUN_SOURCES=[2,75],AIR_SOURCES=[4,5,6,76];

// Decoded directly from Bots/script/skillpk.bin + 0x580065 / 0x48c390.
export const ACTIVE_SKILL_COOLDOWN_MS=Object.freeze({
  4020001:250,4020002:150,
  4020003:130,4020020:130,4020021:130,4020024:130,
  4020004:180,4020030:180,4020031:180,4020034:180,
  4020005:120,4020040:120,4020041:120,4020044:120,
});
// Bots/script/skillpk.bin rows 4050801..4052207 all declare 10000 ms (0x2710).
export const MERCENARY_COOLDOWN_MS=10000;

export function nativeActiveSkillCooldownMs(id){
  return ACTIVE_SKILL_COOLDOWN_MS[Number.isInteger(id)?id:0]??0;
}
export function nativeActiveSkillReady(cooldown,nowMs=0){
  if(!cooldown||cooldown.ready)return true;
  const elapsed=((nowMs>>>0)-(cooldown.startMs>>>0))>>>0;
  if(elapsed>(cooldown.durationMs>>>0)){cooldown.ready=true;cooldown.startMs=0;return true;}
  return false;
}
export function nativeStartActiveSkillCooldown(cooldown,nowMs=0){
  if(!cooldown)return;
  cooldown.ready=false;cooldown.startMs=nowMs>>>0;
}
// 0x5cc4c0 + 0x5c1e00: returns integer 0..100 recharge percent while active, else null.
export function nativeAbilityCooldownPercent(cooldown,nowMs=0){
  if(nativeActiveSkillReady(cooldown,nowMs))return null;
  const duration=cooldown.durationMs>>>0;
  if(!duration)return null;
  const elapsed=((nowMs>>>0)-(cooldown.startMs>>>0))>>>0;
  return Math.max(0,Math.min(100,Math.trunc((elapsed*100)/duration)));
}

export function nativeActiveSkillFlags(id){
  const raw=Number.isInteger(id)?id:0,kind=raw%10000;
  const tier=(base,ii)=>kind===base?1:ii.includes(raw)?2:0;
  return {stun:kind===1?1:0,crush:kind===2?1:0,ion:tier(3,[4020021,4020024]),rush:tier(4,[4020031,4020034]),upper:tier(5,[4020041,4020044])};
}
export function hasActiveSkill(flags){return !!flags&&Object.values(flags).some(Boolean);}

// Clip selected by 49a2c0 for input code 2, or null.
export function nativeActiveSkillAction(flags,{group,transformed,code}){
  if(transformed||code!==2||!flags)return null;
  if(flags.stun)return GROUND_SOURCES.includes(group)?ACTIVE_SKILL_ACTIONS.stun:null;
  if(flags.crush)return GROUND_SOURCES.includes(group)?ACTIVE_SKILL_ACTIONS.crush:null;
  for(const key of ['ion','rush','upper']){
    if(!flags[key])continue;
    const [ground,run,air]=ACTIVE_SKILL_ACTIONS[key];
    return GROUND_SOURCES.includes(group)?ground:RUN_SOURCES.includes(group)?run:AIR_SOURCES.includes(group)?air:null;
  }
  return null;
}

// 0x4512f0 + 0x4514f0 chord tracker:
//   guardTicks (+0x676) increments while Guard (+0x698) is held, otherwise zeroes +0x674..+0x67d.
//   Attack (+0x690) > Jump (+0x694) > Trans (+0x69c) are mutually exclusive per tick.
//   0x4514f0 returns 1 (Field-Gun), 2 (Active Skill), or 3 (Transform) once per Guard hold
//   when !consumed (+0x674), keyTicks > 0, and guardTicks >= keyTicks, latching consumed=true.
export function nativeInputChordStep(state,input){
  if(input?.guard){state.guardTicks++;}
  else{state.consumed=false;state.guardTicks=0;state.attackTicks=0;state.jumpTicks=0;state.transTicks=0;}
  if(input?.attack){state.attackTicks++;state.jumpTicks=0;state.transTicks=0;}
  else{
    state.attackTicks=0;
    if(input?.jump){state.jumpTicks++;state.attackTicks=0;state.transTicks=0;}
    else{
      state.jumpTicks=0;
      if(input?.transform){state.transTicks++;state.attackTicks=0;state.jumpTicks=0;}
      else{state.transTicks=0;}
    }
  }
  if(state.consumed||state.guardTicks<=0)return 0;
  if(state.attackTicks>0&&state.guardTicks>=state.attackTicks){state.consumed=true;return 1;}
  if(state.jumpTicks>0&&state.guardTicks>=state.jumpTicks){state.consumed=true;return 2;}
  if(state.transTicks>0&&state.guardTicks>=state.transTicks){state.consumed=true;return 3;}
  return 0;
}

// Input code 2 of 4514f0: the jump key goes down while guard is held.
export function nativeSkillInputCode(input,jumpPressed,chordCode=null){
  if(chordCode!==null)return chordCode===2?2:0;
  return input?.guard&&jumpPressed?2:0;
}

export function nativeRushCancelAction({group,tick=0,jumpPressed=false,attackPressed=false,transformed=false,wingRunAbility=0}){
  // 0x49f629..0x49f901: Rush 61/62/64 when frame > DAT_00a92e2c (0 in Sector):
  //   Jump+Attack -> 13, Jump -> (!transformed && wingRunAbility ? 76 : 6), Attack -> 14.
  if(!RUSH_CANCEL_GROUPS.includes(group)||tick<=0)return null;
  if(jumpPressed&&attackPressed)return 13;
  if(jumpPressed)return !transformed&&wingRunAbility?76:6;
  if(attackPressed)return 14;
  return null;
}

export function nativeActiveSkillDamage(damage,group,flags){
  if(group<0x39||group>0x43)return damage;
  let value=Math.trunc(damage*ACTIVE_SKILL_DAMAGE_SCALE);
  if(flags&&(flags.rush===2||flags.ion===2||flags.upper===2))value=Math.trunc(value*ACTIVE_SKILL_DAMAGE_SCALE);
  return value;
}

// RevivalPack (49a2c0 0x49a390..0x49a570) & Sector HP Packs (0x49a575..0x49a9d9).
// Raw DirectInput key 0x22 (G, not remappable):
//   When down (+0x5b8 != 0): 4030101..4030104 revives at spawn.
//   When alive (+0x5b8 == 0 && hp < maxHp):
//     4030201..4030203 -> full HP, 4030301 -> +200, 4030401 -> +400, PlayUI label 4, 2b36 slot 2.
export const REVIVAL_PACK_KEY='KeyG',REVIVAL_PACK_SLOT=2,REVIVAL_PACK_COMMAND=0x2b36;
export const REVIVAL_PACK_IDS=Object.freeze([4030101,4030102,4030103,4030104]);
export const HP_PACK_HEAL=Object.freeze({4030201:Infinity,4030202:Infinity,4030203:Infinity,4030301:200,4030401:400});
export const HP_PACK_IDS=Object.freeze([4030201,4030202,4030203,4030301,4030401]);
export function nativeRevivalPackReady({packId,count=1,used=false,down}){
  return REVIVAL_PACK_IDS.includes(packId)&&count>0&&!used&&!!down;
}
export function nativeHpPackHeal({packId,count=1,down=false,hp=0,maxHp=0}){
  if(down||count<=0||!HP_PACK_IDS.includes(packId)||hp>=maxHp)return 0;
  const amount=HP_PACK_HEAL[packId];
  const nextHp=amount===Infinity?maxHp:Math.min(maxHp,hp+amount);
  return Math.max(0,nextHp-hp);
}
