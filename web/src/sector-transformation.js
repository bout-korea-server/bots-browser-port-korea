// Recovered local transformation rules. Request generation is deliberately
// separate from receive/completion: native 491930 sends0xbcb; it does not
// immediately flip5cc. See research/transformation-lifecycle-findings.md.
import {nativeLocalGuardAbilities} from './sector-guard.js';
import {nativeLocalQuickRecoveryAbility} from './sector-recovery.js';
import {nativeLocalRunStopAbility,nativeLocalWingRunAbility} from './sector-run-stop.js';
function validateGauge(value,capacity){
  if(!Number.isFinite(value)||!Number.isInteger(capacity)||capacity<=0)throw Error('Invalid transformation gauge state');
}
function clampGauge(value,capacity){return Math.min(capacity,Math.max(0,Math.fround(value)));}
function nativeClock(value){
  if(!Number.isInteger(value)||value<0||value>0xffffffff)throw Error('Missing or invalid native transformation clock');
  return value;
}
function signedStat(value){
  if(!Number.isInteger(value)||value< -0x80000000||value>0x7fffffff)throw Error('Missing or invalid native transformation stat');
  return value;
}
export function nativeLocalTransformAbilities(rules,equipment){
  if(!Array.isArray(equipment)||equipment.length!==19||Array.from(equipment).some(id=>!Number.isInteger(id)||id<0||id>0xffffffff))throw Error('Missing original room equipment record');
  const skill=equipment[rules.abilities.passiveSlot];
  return {transformChargeAbility:rules.abilities.chargeEnhanced.includes(skill)?2:skill===rules.abilities.charge?1:0,
    transformEfficiencyAbility:skill===rules.abilities.efficiency?1:0};
}
const TRANSFORM_STEMS=['hs','az','gr'];
export const BODY_TRANSFORM_MODELS=Object.freeze([0,10,20,30,40,50,60,70,80,90,100,110]);
export const TRANS_PACK_MODELS=Object.freeze([10,20,30,40,50,60,70,80,90,100,110,120,130,140,150,160,200,220,230,240]);
export const SPECIAL_TRANSFORM_MODELS=Object.freeze([0,10,20,30,40]);

function partCode(id){return id?Math.trunc((id%10000)/10):0;}
function isHeadCoinId(id){
  if(!Number.isInteger(id)||id<=0)return false;
  const cat=Math.trunc(id/1000000),sub=Math.trunc(id/10000)%10;
  return cat===7||(cat===9&&sub===1);
}

// 0x4955e0 / 0x4957c0 transformed model selector precedence:
// specialMode (+0x5d4: tpk_000) > equipment[14] (+0x1a: tpk_%03d) >
// alternateModel (+0x5d0: spt_char%03d from +0x18) > stem_trans_%03d (+0x14).
export function nativeTransformedModelDescriptor({botType=1,equipment=null,alternateModel=0,specialMode=0,specialTrans=0}={}){
  const stem=TRANSFORM_STEMS[(botType??1)-1];
  if(!stem)throw Error('Invalid bot type for transformation descriptor');
  const eq=Array.isArray(equipment)?equipment:null;
  const bodyCode=eq?partCode(eq[1]):0;
  const transPackCode=eq?partCode(eq[14]):0;
  const headCoinCode=eq?partCode(eq[17]):0;
  const altCode=Math.trunc(Number.isFinite(specialTrans)?specialTrans:0)*10;
  const pad=v=>String(Math.max(0,v)).padStart(3,'0');
  const alternateKey=`spt_char${pad(altCode)}`;
  if(specialMode){
    return {kind:'special-mode',stem,modelCode:0,key:'tpk_000',bon:'tpk_000.bon',bsc:'tpk_000.bsc',file:null,supported:false,headCoinCode,alternateKey};
  }
  if(transPackCode!==0){
    const key=`tpk_${pad(transPackCode)}`;
    const supported=TRANS_PACK_MODELS.includes(transPackCode);
    return {kind:'trans-pack',stem,modelCode:transPackCode,key,bon:`${key}.bon`,bsc:`${key}.bsc`,file:supported?`transformed--${key}.json`:null,supported,headCoinCode,alternateKey};
  }
  if(alternateModel){
    const key=`spt_char${pad(altCode)}`;
    const supported=SPECIAL_TRANSFORM_MODELS.includes(altCode);
    return {kind:'alternate',stem,modelCode:altCode,key,bon:`${key}.bon`,bsc:`${key}.bsc`,file:supported?`transformed--${key}.json`:null,supported,headCoinCode,alternateKey};
  }
  const key=`${stem}_trans_${pad(bodyCode)}`;
  const supported=BODY_TRANSFORM_MODELS.includes(bodyCode);
  const file=supported?(bodyCode===0?`sector-${stem}-transformed.json`:`transformed--${key}.json`):null;
  return {kind:'body',stem,modelCode:bodyCode,key,bon:`${key}.bon`,bsc:`${key}.bsc`,file,supported,headCoinCode,alternateKey};
}

export function resolveRemotePlayerModel(view,remote){
  if(!view)return null;
  if(remote?.transformed){
    if(remote.alternateModel&&view.altTransformedBody?.data)return view.altTransformedBody.data;
    return view.transformedData??view.data;
  }
  return view.data;
}

export function sectorTransformCharacter(character,roomPlayer,rules,{catalogue=null,specialTrans=0}={}){
  if(!roomPlayer)throw Error('Missing own room player');
  const abilities=nativeLocalTransformAbilities(rules,roomPlayer.equipment);
  const guardAbilities=nativeLocalGuardAbilities(roomPlayer.equipment);
  const quickRecoveryAbility=nativeLocalQuickRecoveryAbility(roomPlayer.equipment);
  const runStopAbility=nativeLocalRunStopAbility(roomPlayer.equipment);
  const wingRunAbility=nativeLocalWingRunAbility(roomPlayer.equipment);
  // 47ddc0's local-slot branch decodes the sheet cache; roomPlayer carries
  // equipment here, never replacement local combat stats (including zeros).
  for(const key of ['preparationSpeed','alternateChance','transformedAttackMin','transformedAttackMax',
    'guardReduction','criticalChance','evade','transformGaugeCapacity','transDefense','transBotAttack','activeSkill'])signedStat(character[key]);
  const equipment=roomPlayer.equipment,botType=character.type??roomPlayer.type??1,bodyIndex=partCode(equipment[1]);
  const transformDescriptor=nativeTransformedModelDescriptor({botType,equipment,alternateModel:0,specialMode:0,specialTrans});
  const alternateTransformDescriptor=nativeTransformedModelDescriptor({botType,equipment,alternateModel:1,specialMode:0,specialTrans});
  if(!catalogue){
    const transformSupport=bodyIndex===0&&equipment[14]===0&&equipment[17]===0&&character.alternateChance===0;
    return {...character,...abilities,...guardAbilities,quickRecoveryAbility,runStopAbility,wingRunAbility,transformSupport,transformDescriptor,alternateTransformDescriptor,
      transformSupportReason:transformSupport?'':'Only the original default transformation is supported for this equipment.'};
  }
  const models=catalogue.models??catalogue;
  const hasModel=key=>Boolean(models instanceof Map?models.has(key):models&&Object.hasOwn(models,key));
  const headCoinOk=equipment[17]===0||isHeadCoinId(equipment[17]);
  const primaryOk=(equipment[14]===0||transformDescriptor.kind==='trans-pack')&&transformDescriptor.supported&&hasModel(transformDescriptor.key);
  const alternateOk=character.alternateChance<=0||(alternateTransformDescriptor.supported&&hasModel(alternateTransformDescriptor.key));
  const transformSupport=headCoinOk&&primaryOk&&alternateOk;
  const transformSupportReason=transformSupport?'':!headCoinOk?'Unsupported coin-head item for Sector preview.':!primaryOk?'Transformed model assets are unavailable for this equipment.':'Alternate transformation model assets are unavailable.';
  return {...character,...abilities,...guardAbilities,quickRecoveryAbility,runStopAbility,wingRunAbility,transformSupport,transformDescriptor,alternateTransformDescriptor,transformSupportReason};
}
export function nativeTransformRecharge(contract,value,capacity,step=1){
  validateGauge(value,capacity);
  // 4962a0 keeps the expression in x87 precision until the final float store.
  const delta=Math.abs(step-1)<1e-6
    ?capacity/contract.denominator*contract.passiveRate
    :(capacity/contract.denominator)*contract.passiveRate*step;
  return clampGauge(Math.fround(value)+delta,capacity);
}
export function nativeTransformGaugeTick(rules,state,step=1){
  const {value,capacity,action,transformed=false,deathComplete=false,chargeAbility=0,efficiencyAbility=0}=state;
  validateGauge(value,capacity);
  if(deathComplete)return {value,request:null};
  const gauge=rules.gauge,current=Math.fround(value);
  // Test zero BEFORE subtracting. Crossing zero on this update cannot request
  // reversion until a later update with an eligible current action.
  if(transformed&&current===0&&gauge.revertActions.includes(action))return {value:current,request:{action:rules.switch.entry,reason:gauge.revertReason,applyLocally:false}};
  const scale=Math.abs(step-1)<1e-6?1:step;
  let next;
  if(transformed){
    const efficient=efficiencyAbility!==0&&gauge.efficientActions.includes(action);
    next=current-(efficient?gauge.efficientDrain:gauge.drain)*scale;
  }else{
    const rate=action===rules.charge.hold?(chargeAbility===2?gauge.chargeRate2:gauge.chargeRate):gauge.passiveRate;
    next=current+capacity/gauge.denominator*rate*scale;
  }
  return {value:clampGauge(next,capacity),request:null};
}
export function nativeTransformInputAction(rules,state,{pressed=false,held=false}={}){
  const {action,value,capacity,transformed=false,deathComplete=false,removed=false,inhibited=false,chargeAbility=0}=state;
  if(deathComplete||removed)return null;
  // Release69 remains possible while inhibited. A held full gauge requests23
  // without needing another press. This path is only for the normal body.
  if(action===rules.charge.hold&&!transformed){
    if(!held)return {action:rules.charge.exit,reason:0,applyLocally:true};
    if(!inhibited&&capacity>0&&value===capacity)return {action:rules.switch.entry,reason:rules.switch.inputReason,applyLocally:false};
    return null;
  }
  if(inhibited||transformed||!rules.input.supportedActions.includes(action)||!(capacity>0))return null;
  if(pressed&&value===capacity)return {action:rules.switch.entry,reason:rules.switch.inputReason,applyLocally:false};
  // Idle has an additional held-key charging branch. Walking/running only
  // enter it on a press; merely holding Z while moving does not suffice.
  if(value<capacity&&chargeAbility!==0&&(pressed||(action===0&&held)))return {action:rules.charge.entry,reason:0,applyLocally:true};
  return null;
}
export function nativeTransformReceive(rules,state,{reason,alternateModel=0,specialMode=0,now}={}){
  // Native receive reasons differ from request reasons:1 starts32,2 inhibits
  // input and starts the clock,3 starts23,4 starts return23. Position/heading
  // application still belongs to the native packet/movement adapter.
  switch(reason){
    case 0:return {...state,inhibited:false};
    case 1:return {...state,action:rules.switch.preparation,counter:0,completionReady:false,inhibited:false};
    case 2:return {...state,inhibited:true,pendingSince:nativeClock(now),pendingLastUpdate:now};
    case 3:return {...state,action:rules.switch.entry,counter:0,completionReady:false,inhibited:false,protected:true,protectionSince:nativeClock(now),
      alternateModel:specialMode?state.alternateModel:(alternateModel?1:0),specialMode:specialMode?1:0};
    case 4:return {...state,action:rules.switch.entry,counter:0,completionReady:false,inhibited:false,protected:true,protectionSince:nativeClock(now)};
    case 5:return {...state,action:rules.switch.entry,counter:0,completionReady:false,inhibited:false,protected:true,protectionSince:nativeClock(now),
      transformed:false,specialMode:1,alternateModel:0};
    default:throw Error('Unsupported transformation receive reason');
  }
}
export function nativeTransformPendingRequest(rules,state,now,randomInt){
  if(!state.inhibited)return null;
  const pending=rules.pending;
  // Heavy recoil cancellation precedes the elapsed-time/stat/RNG path. Sending
  // it does not clear inhibition: the reason0 receive does that.
  if(pending.cancelActions.includes(state.action))return {action:rules.switch.entry,reason:pending.cancelReason,applyLocally:false};
  const elapsed=(nativeClock(now)-nativeClock(state.pendingSince))>>>0;
  // Preserve signed32 subtraction and the original unclamped deadline. x87
  // compares the exact unsigned elapsed value; there is no float32 clock store.
  const deadline=nativePreparationDeadline(pending,state.preparationSpeed);
  if(elapsed<deadline||!pending.readyActions.includes(state.action))return null;
  const chance=signedStat(state.alternateChance);
  if(typeof randomInt!=='function')throw Error('Missing native transformation random source');
  const roll=randomInt();
  if(!Number.isInteger(roll)||roll<0||roll>pending.randomMax)throw Error('Invalid native transformation random value');
  // One CRT draw even at chance0/1000. Pending calls may repeat before the
  // receive acknowledges them; no invented one-shot/deduplication latch.
  return {action:rules.switch.entry,reason:rules.switch.acceptedReason,applyLocally:false,alternateModel:roll%pending.randomModulus<chance?1:0};
}

function nativePreparationDeadline({statBase,durationMs,denominator},speed){
  return ((statBase-signedStat(speed))|0)*durationMs/denominator;
}

// 47b8c0 uses the receive's pending clock and the same duration
// as the transformation request. The original foreground is 32 pixels wide.
export function nativeTransformPreparationFill(rules,state,now){
  if(!state.inhibited||state.removed)return null;
  const deadline=nativePreparationDeadline(rules.pending,state.preparationSpeed);
  const elapsed=(nativeClock(now)-nativeClock(state.pendingSince))>>>0;
  return deadline<=0?1:Math.min(1,Math.fround(elapsed/deadline));
}
export function nativeTransformProtectionTick(rules,state,now,{mode=2}={}){
  if(!state.protected)return state;
  const elapsed=(nativeClock(now)-nativeClock(state.protectionSince))>>>0;
  const duration=mode===rules.protection.shortMode?rules.protection.shortMs:rules.protection.ordinaryMs;
  return elapsed>=duration?{...state,protected:false,protectionSince:0}:state;
}
export function nativeTransformRestCompletion(rules,state,context){
  // Bounded483c90 stationary, zero-height, no-contact path ->4994b0 ->idle0.
  // A clip completion alone is insufficient. Require explicit native movement
  // query facts; do not treat missing collision evidence as an empty floor.
  if(!rules.rest.actions.includes(state.action)||!state.completionReady||state.removed)return null;
  if(!context||context.externalControl!==false||context.y!==0||context.proposedY!==0
    ||!Array.isArray(context.motion)||context.motion.length!==3||![0,1,2].every(i=>context.motion[i]===0)
    ||!Array.isArray(context.contacts)||context.contacts.length!==3||![0,1,2].every(i=>context.contacts[i]===0))return null;
  return {...state,action:rules.rest.action,counter:0,completionReady:false};
}
export function nativeTransformCompletionRequest(rules,state){
  // 4874c0 requests reason2 after preparation32; the receive path still owns
  // entry23. This pure selector does not emulate retry/transport timing.
  return state.action===rules.switch.preparation&&state.completionReady&&!state.removed?{action:rules.switch.entry,reason:rules.switch.preparedReason,applyLocally:false}:null;
}
export function nativeTransformClipCompletion(rules,state,{held=false}={}){
  // Caller supplies a completed BON clip, not elapsed wall-clock time. Native
  // 4874c0 switches the model flag at this exact23->24 boundary in both directions.
  if(state.action===rules.switch.entry){
    const transformed=!state.transformed;
    return {...state,transformed,action:rules.switch.exit,counter:0,completionReady:false,
      alternateModel:transformed?state.alternateModel:0,specialMode:transformed?state.specialMode:0};
  }
  if(!state.transformed){
    if(state.action===rules.charge.entry)return {...state,action:held?rules.charge.hold:rules.charge.exit,counter:0,completionReady:false};
    if(state.action===rules.charge.hold&&held)return {...state,counter:0,completionReady:false};
    if(state.action===rules.charge.exit)return {...state,action:0,counter:0,completionReady:false};
  }
  //24 settles through native terrain/default-motion arbitration, not a
  // universal clip-end rule. Do not invent an unconditional24->idle here.
  return null;
}
