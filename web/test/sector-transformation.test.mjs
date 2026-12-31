import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {readFileSync as readTransformationAsset} from 'node:fs';
import {nativeTransformRecharge,nativeTransformGaugeTick,nativeTransformInputAction,nativeTransformReceive,nativeTransformClipCompletion,nativeTransformCompletionRequest,nativeTransformPendingRequest,nativeTransformProtectionTick,nativeTransformRestCompletion,BODY_TRANSFORM_MODELS,TRANS_PACK_MODELS,SPECIAL_TRANSFORM_MODELS,nativeTransformedModelDescriptor,sectorTransformCharacter} from '../src/sector-transformation.js';
import {decodeCombatMotion,SectorCombat} from '../src/sector-combat.js';
import {previewParts} from '../src/native-inventory-view.js';
import {SectorSimulation,SETTINGS} from '../src/sector-simulation.js';
import {createNativeCrtRng} from '../src/native-rng.js';
import {combatLabelCode} from '../src/sector-feedback.js';
import {nativeTransformPreparationFill} from '../src/sector-transformation.js';
const root=new URL('../../',import.meta.url);
const data=name=>JSON.parse(fs.readFileSync(new URL('assets/meshes/'+name+'.json',root),'utf8'));
const rules=data('player-transformation');
const initial=()=>({action:0,counter:0,value:1000,capacity:1000,transformed:false,inhibited:false,alternateModel:0,specialMode:0});
const tick=(state)=>nativeTransformGaugeTick(rules,state);
const input=(state,keys)=>nativeTransformInputAction(rules,state,keys);

test('the overhead preparation gauge follows the native receive clock and stat',()=>{
  const at=0xffffff00,state={...initial(),preparationSpeed:200};
  const clock=elapsed=>(at+elapsed)>>>0;
  assert.equal(nativeTransformPreparationFill(rules,state,at),null);
  const pending=nativeTransformReceive(rules,state,{reason:2,now:at});
  assert.equal(nativeTransformPreparationFill(rules,pending,at),0);
  assert.equal(nativeTransformPreparationFill(rules,pending,clock(2000)),0.5);
  assert.equal(nativeTransformPreparationFill(rules,pending,clock(4000)),1);
  assert.equal(nativeTransformPreparationFill(rules,{...pending,removed:true},clock(4000)),null);
  const accepted=nativeTransformReceive(rules,pending,{reason:3,now:clock(4000)});
  assert.equal(nativeTransformPreparationFill(rules,accepted,clock(4000)),null);
  const ui=JSON.parse(fs.readFileSync(new URL('web/assets/ui/sector-ui.json',root),'utf8'));
  for(const [name,width] of [['ui_trans.tga',42],['ui_trans_bar.tga',32]]){
    assert.deepEqual([ui[name].width,ui[name].height],[width,42]);
    assert.ok(fs.existsSync(new URL('web'+ui[name].url,root)));
  }
});

test('retained transformation contract uses original key reset and float constants with resolvable evidence',()=>{
  assert.equal(rules.input.defaultKey,'KeyZ');assert.equal(rules.input.directInputScanCode,44);
  assert.deepEqual([rules.gauge.passiveRate,rules.gauge.chargeRate,rules.gauge.chargeRate2,rules.gauge.drain,rules.gauge.efficientDrain],
    [.699999988079071,1.75,3.5,2,.6666666865348816]);
  for(const name of rules.evidence){
    const evUrl=new URL('research/evidence/'+name,root);
    if(fs.existsSync(evUrl))assert.ok(fs.existsSync(evUrl),name);
  }
});

test('charge69 uses the equipped-rate branch while other normal clips retain passive charge',()=>{
  const samples=[];
  for(const [action,chargeAbility] of [[0,2],[69,1],[69,2]]){
    let state={...initial(),action,chargeAbility,capacity:123,value:0};
    for(let i=0;i<37;i++)state={...state,...tick(state)};
    samples.push(state.value);
  }
  assert.deepEqual(samples,[3.1857011318206787,7.964250087738037,15.928500175476074]);
  // Native69's rate switch tests ==2; all other ability values take1.75.
  for(const ability of [0,-1,1,3])assert.equal(tick({...initial(),action:69,chargeAbility:ability,value:0}).value,1.75);
  assert.equal(tick({...initial(),action:69,chargeAbility:2,value:999}).value,1000);
});

test('normal gauge arithmetic remains identical through the live combat recharge export',()=>{
  const oldContract=data('combat-labels').mainHud.transformGauge;
  for(const capacity of [1,123,1000,32767])for(const value of [0,.1,capacity-1,capacity]){
    assert.equal(tick({...initial(),capacity,value}).value,nativeTransformRecharge(oldContract,value,capacity));
  }
  for(const capacity of [0,-1,NaN,1.5])assert.throws(()=>tick({...initial(),capacity}),/gauge/);
});

test('transformed drain is per native update and efficiency affects only the recovered five actions',()=>{
  for(let action=0;action<78;action++){
    const normal=tick({...initial(),transformed:true,action});assert.equal(normal.value,998);
    const efficient=tick({...initial(),transformed:true,action,efficiencyAbility:1});
    assert.equal(efficient.value,[2,3,27,28,29].includes(action)?999.3333129882812:998,'action '+action);
  }
  let state={...initial(),transformed:true,action:2,efficiencyAbility:2};
  for(let i=0;i<40;i++)state={...state,...tick(state)};
  assert.equal(state.value,973.33251953125);
});

test('zero crossing defers the return request until a later eligible update',()=>{
  const drained=tick({...initial(),transformed:true,value:1});
  assert.deepEqual(drained,{value:0,request:null});
  const zero={...initial(),transformed:true,value:0};
  for(let action=0;action<78;action++){
    const result=tick({...zero,action});
    assert.equal(result.value,0);
    assert.deepEqual(result.request,[0,1,2,28,31,75].includes(action)?{action:23,reason:4,applyLocally:false}:null,'action '+action);
  }
  assert.equal(tick({...zero,action:7}).request,null,'An unfinished attack cannot auto revert');
  assert.equal(tick({...zero,action:0}).request.reason,4);
});

test('death completion freezes charge and drain, while zero HP alone does not',()=>{
  for(const transformed of [false,true]){
    assert.deepEqual(tick({...initial(),value:123,transformed,deathComplete:true}),{value:123,request:null});
    assert.notEqual(tick({...initial(),value:123,transformed,hp:0}).value,123);
    assert.equal(tick({...initial(),value:0,transformed,deathComplete:true}).request,null);
  }
});

test('full charge requests preparation only from supported movement actions and never flips state',()=>{
  for(const action of [0,1,2,75]){
    const state=initial();state.action=action;const before={...state};
    assert.deepEqual(input(state,{pressed:true,held:true}),{action:23,reason:1,applyLocally:false});
    assert.deepEqual(state,before);
    assert.equal(input({...state,value:999.999},{pressed:true}),null,'Requires exact maximum, not displayed100%');
    for(const flag of ['transformed','inhibited','deathComplete','removed'])assert.equal(input({...state,[flag]:true},{pressed:true}),null,flag);
  }
  for(const action of [3,4,7,10,14,17,23,24,27,28,29,32,68,70])assert.equal(input({...initial(),action},{pressed:true,held:true}),null,'action '+action);
  assert.equal(input(initial(),{held:true}),null,'A full ordinary gauge needs an edge');
});

test('manual charge entry needs an ability and distinguishes idle hold from moving press',()=>{
  const state={...initial(),value:100};
  for(const action of [0,1,2,75]){
    assert.equal(input({...state,action},{pressed:true,held:true}),null);
    assert.deepEqual(input({...state,action,chargeAbility:1},{pressed:true,held:true}),{action:68,reason:0,applyLocally:true});
    assert.equal(input({...state,action,chargeAbility:2},{held:true})?.action,action===0?68:undefined);
  }
  assert.equal(input({...state,action:7,chargeAbility:2},{pressed:true,held:true}),null);
});

test('charge completion and key release preserve the separate68,69,70 lifecycle',()=>{
  const entry={...initial(),value:10,action:68};
  const hold=nativeTransformClipCompletion(rules,entry,{held:true});assert.equal(hold.action,69);
  assert.deepEqual(nativeTransformClipCompletion(rules,{...hold,counter:25},{held:true}),{...hold,counter:0});
  assert.equal(nativeTransformClipCompletion(rules,entry,{held:false}).action,70);
  assert.deepEqual(input({...hold,inhibited:true},{}),{action:70,reason:0,applyLocally:true},'Release is not blocked by pending preparation');
  assert.deepEqual(input({...hold,value:1000},{held:true}),{action:23,reason:1,applyLocally:false});
  assert.equal(input({...hold,value:1000,inhibited:true},{held:true}),null);
  const released={...hold,action:70};assert.equal(nativeTransformClipCompletion(rules,released).action,0);
  assert.equal(nativeTransformClipCompletion(rules,{...entry,transformed:true},{held:true}),null);
});

test('receive reasons preserve preparation, inhibit and actual switch as separate stages',()=>{
  const original=initial(),prepared=nativeTransformReceive(rules,original,{reason:1});
  assert.equal(prepared.action,32);assert.equal(prepared.transformed,false);assert.equal(prepared.value,1000);
  assert.equal(nativeTransformCompletionRequest(rules,prepared),null,'Preparation must finish before requesting reason2');
  assert.deepEqual(nativeTransformCompletionRequest(rules,{...prepared,completionReady:true}),{action:23,reason:2,applyLocally:false});
  assert.equal(nativeTransformCompletionRequest(rules,original),null);
  const waiting=nativeTransformReceive(rules,prepared,{reason:2,now:100});assert.equal(waiting.inhibited,true);assert.equal(waiting.action,32);
  assert.equal(nativeTransformReceive(rules,waiting,{reason:0}).inhibited,false);
  const accepted=nativeTransformReceive(rules,waiting,{reason:3,now:5100});assert.equal(accepted.action,23);assert.equal(accepted.counter,0);assert.equal(accepted.transformed,false);assert.equal(accepted.inhibited,false);
  assert.deepEqual(original,initial(),'Receive reduction must not mutate the previous state');
  assert.throws(()=>nativeTransformReceive(rules,original,{reason:6}),/Unsupported/,'Unrecognized reasons cannot silently act as an ordinary switch');
});

test('accepted alternate flags follow reason3 precedence and return4 preserves the old flags',()=>{
  const original={...initial(),alternateModel:1,specialMode:1};
  const ordinary=nativeTransformReceive(rules,original,{reason:3,now:1234});assert.equal(ordinary.alternateModel,0);assert.equal(ordinary.specialMode,0);
  const alternate=nativeTransformReceive(rules,original,{reason:3,alternateModel:1,now:1234});assert.equal(alternate.alternateModel,1);assert.equal(alternate.specialMode,0);
  const special=nativeTransformReceive(rules,original,{reason:3,alternateModel:0,specialMode:1,now:1234});assert.equal(special.specialMode,1);assert.equal(special.alternateModel,1,'Special branch does not overwrite5d0');
  const returning=nativeTransformReceive(rules,{...special,transformed:true},{reason:4,now:2345});assert.equal(returning.action,23);assert.equal(returning.alternateModel,1);assert.equal(returning.specialMode,1);
});

test('23 completion changes form before24 and only reversion clears the alternate flags',()=>{
  const state={...initial(),action:23,counter:17,alternateModel:1,specialMode:1};
  const transformed=nativeTransformClipCompletion(rules,state);
  assert.deepEqual(transformed,{...state,action:24,counter:0,completionReady:false,transformed:true});
  const returning=nativeTransformClipCompletion(rules,{...transformed,action:23,counter:17});
  assert.deepEqual(returning,{...state,action:24,counter:0,completionReady:false,transformed:false,alternateModel:0,specialMode:0});
  assert.equal(returning.value,1000,'Switching does not arbitrarily empty the gauge');
  assert.equal(nativeTransformClipCompletion(rules,transformed),null,'24 needs native support/default-motion arbitration');
});

const pending=(overrides={})=>({...initial(),inhibited:true,pendingSince:100,preparationSpeed:0,alternateChance:0,...overrides});
const resting=()=>({motion:[0,0,0],y:0,proposedY:0,contacts:[0,0,0],externalControl:false});

test('preparation waits the native5000ms and applies the signed speed stat without clamping',()=>{
  let rolls=0;const random=()=>{rolls++;return 0;};
  for(const [preparationSpeed,delay] of [[0,5000],[200,4000],[-100,5500],[999,5]]){
    const state=pending({preparationSpeed});
    const before=rolls;assert.equal(nativeTransformPendingRequest(rules,state,100+delay-1,random),null);assert.equal(rolls,before);
    assert.deepEqual(nativeTransformPendingRequest(rules,state,100+delay,random),{action:23,reason:3,applyLocally:false,alternateModel:0});assert.equal(rolls,before+1);
  }
  for(const preparationSpeed of [1000,1200])assert.equal(nativeTransformPendingRequest(rules,pending({preparationSpeed}),100,random).reason,3);
  // The integer subtraction is signed32 before FILD, not a saturating percent.
  assert.equal(nativeTransformPendingRequest(rules,pending({preparationSpeed:-2147483648}),100,random).reason,3);
});

test('pending elapsed time wraps as uint32 and reason2 refreshes both original clock fields',()=>{
  const state=pending({pendingSince:0xfffffff0});
  const forbidden=()=>assert.fail('A pending deadline cannot consume random before it is ready');
  assert.equal(nativeTransformPendingRequest(rules,state,4983,forbidden),null);
  assert.equal(nativeTransformPendingRequest(rules,state,4984,()=>0).reason,3);
  const received=nativeTransformReceive(rules,pending(),{reason:2,now:4900});
  assert.equal(received.pendingSince,4900);assert.equal(received.pendingLastUpdate,4900);
  assert.equal(nativeTransformPendingRequest(rules,received,9899,forbidden),null);
  assert.equal(nativeTransformPendingRequest(rules,received,9900,()=>0).reason,3);
  const cancelled=nativeTransformReceive(rules,received,{reason:0});
  assert.equal(cancelled.inhibited,false);assert.equal(cancelled.pendingSince,4900,'reason0 clears the flag, not its timestamps');
  assert.equal(nativeTransformPendingRequest(rules,cancelled,10000,forbidden),null);
});

test('heavy reactions cancel preparation before deadline or randomness; other states use the exact readiness list',()=>{
  const cancel=[17,18,19,26,41],ready=[0,1,2,3,15,16,71,72,73,75];
  for(let action=0;action<78;action++){
    const state=pending({action}),before={...state};let rolls=0;
    const result=nativeTransformPendingRequest(rules,state,5100,()=>{rolls++;return 0;});
    assert.equal(result?.reason,cancel.includes(action)?0:ready.includes(action)?3:undefined,'action '+action);
    assert.equal(rolls,ready.includes(action)?1:0,'action '+action);
    assert.deepEqual(state,before,'Requests do not mutate the pending receive-owned flag');
    if(cancel.includes(action))assert.deepEqual(nativeTransformPendingRequest(rules,{action,inhibited:true},undefined),{action:23,reason:0,applyLocally:false});
  }
  assert.equal(nativeTransformPendingRequest(rules,pending({action:7}),1000000,()=>assert.fail('An attack cannot roll the pending transform')),null);
});

test('alternate transformation uses one original CRT modulo roll even for zero or certain chance',()=>{
  for(const [alternateChance,roll,expected] of [[0,0,0],[1000,32767,1],[1,1000,1],[767,32767,0],[768,32767,1],[-1,0,0],[999,999,0]]){
    let rolls=0;const result=nativeTransformPendingRequest(rules,pending({alternateChance}),5100,()=>{rolls++;return roll;});
    assert.equal(result.alternateModel,expected);assert.equal(rolls,1);
  }
  const state=pending({alternateChance:500});let rolls=0;
  const random=()=>{rolls++;return rolls===1?499:500;};
  assert.equal(nativeTransformPendingRequest(rules,state,5100,random).alternateModel,1);
  assert.equal(nativeTransformPendingRequest(rules,state,5133,random).alternateModel,0);
  assert.equal(rolls,2,'While receive is pending, the native update can request and roll again');
  const accepted=nativeTransformReceive(rules,state,{reason:3,now:5133});
  assert.equal(nativeTransformPendingRequest(rules,accepted,5166,()=>assert.fail('Acknowledged requests stop rolling')),null);
});

test('pending research does not invent gauge, form, HP or completed-death conditions absent from the timer routine',()=>{
  const state=pending({value:0,transformed:true,hp:0,deathComplete:true});
  assert.equal(nativeTransformPendingRequest(rules,state,5100,()=>0).reason,3);
  assert.equal(nativeTransformPendingRequest(rules,{...state,inhibited:false},5100,()=>assert.fail('An inactive pending flag cannot roll')),null);
});

test('timed transformation reducers require clock/stat evidence and do not silently synthesize missing inputs',()=>{
  for(const now of [undefined,-1,0x100000000,1.5,NaN]){
    assert.throws(()=>nativeTransformReceive(rules,initial(),{reason:2,now}),/clock/);
    assert.throws(()=>nativeTransformPendingRequest(rules,pending(),now,()=>0),/clock/);
  }
  for(const reason of [3,4,5])assert.throws(()=>nativeTransformReceive(rules,initial(),{reason}),/clock/);
  assert.throws(()=>nativeTransformPendingRequest(rules,pending({preparationSpeed:undefined}),5100,()=>0),/stat/);
  assert.throws(()=>nativeTransformPendingRequest(rules,pending({alternateChance:undefined}),5100,()=>0),/stat/);
  assert.throws(()=>nativeTransformPendingRequest(rules,pending(),5100),/random source/);
  for(const roll of [-1,32768,.5,NaN])assert.throws(()=>nativeTransformPendingRequest(rules,pending(),5100,()=>roll),/random value/);
});

test('switch receive starts1500ms Sector protection at receipt, with250ms confined to mode3',()=>{
  for(const reason of [3,4,5]){
    const received=nativeTransformReceive(rules,initial(),{reason,now:700});
    assert.equal(received.protected,true);assert.equal(received.protectionSince,700);
    assert.equal(nativeTransformProtectionTick(rules,received,2199).protected,true);
    const expired=nativeTransformProtectionTick(rules,received,2200);assert.equal(expired.protected,false);assert.equal(expired.protectionSince,0);
    assert.equal(nativeTransformProtectionTick(rules,received,949,{mode:3}).protected,true);
    assert.equal(nativeTransformProtectionTick(rules,received,950,{mode:3}).protected,false);
    assert.equal(received.protected,true,'Clock reduction must not mutate the previous snapshot');
  }
  const state={...initial(),protected:true,protectionSince:700};
  for(const mode of [0,1,2,4,255])assert.equal(nativeTransformProtectionTick(rules,state,950,{mode}).protected,true);
});

test('protection wraps its native clock, is not restarted by switch clip completion, and retains inactive timestamps',()=>{
  const received=nativeTransformReceive(rules,initial(),{reason:3,now:0xfffffff0});
  assert.equal(nativeTransformProtectionTick(rules,received,1483).protected,true);
  assert.equal(nativeTransformProtectionTick(rules,received,1484).protected,false);
  const switched=nativeTransformClipCompletion(rules,received);
  assert.equal(switched.protectionSince,received.protectionSince);
  const inactive={...initial(),protected:false,protectionSince:123};
  assert.equal(nativeTransformProtectionTick(rules,inactive,9999),inactive);
});

test('receive reason5 first forces the normal form, then uses the ordinary23 boundary to enter special form',()=>{
  const state={...initial(),transformed:true,specialMode:0,alternateModel:1};
  const accepted=nativeTransformReceive(rules,state,{reason:5,now:100});
  assert.equal(accepted.action,23);assert.equal(accepted.transformed,false);assert.equal(accepted.alternateModel,0);assert.equal(accepted.specialMode,1);
  assert.equal(accepted.protected,true);assert.equal(accepted.value,state.value);
  const complete=nativeTransformClipCompletion(rules,accepted);
  assert.equal(complete.action,24);assert.equal(complete.transformed,true);assert.equal(complete.specialMode,1);
});

test('completed preparation and post-switch poses return to idle only with explicit stationary zero-height contact facts',()=>{
  for(const action of [24,32])for(const transformed of [false,true]){
    const state={...pending(),action,counter:17,completionReady:true,transformed,protected:true,protectionSince:100};
    const complete=nativeTransformRestCompletion(rules,state,resting());
    assert.deepEqual(complete,{...state,action:0,counter:0,completionReady:false});
    assert.equal(input(complete,{pressed:true}),null,'Rest completion cannot clear the receive-owned inhibit flag');
    for(const overrides of [{completionReady:false},{removed:true},{action:23},{action:7}])assert.equal(nativeTransformRestCompletion(rules,{...state,...overrides},resting()),null);
    assert.equal(state.action,action);
  }
});

test('unsupported slopes, motion, contacts and external-control paths do not silently use the flat rest rule',()=>{
  const state={...initial(),action:24,completionReady:true};
  for(const context of [undefined,{}, {...resting(),y:1},{...resting(),y:-1},{...resting(),proposedY:1},
    {...resting(),motion:[.00001,0,0]},{...resting(),motion:[NaN,0,0]},{...resting(),motion:[]},{...resting(),motion:new Array(3)},
    {...resting(),contacts:[1,0,0]},{...resting(),contacts:[0,1,0]},{...resting(),contacts:[0,0,1]},
    {...resting(),contacts:undefined},{...resting(),contacts:new Array(3)},{...resting(),externalControl:true},{...resting(),externalControl:undefined}]){
    assert.equal(nativeTransformRestCompletion(rules,state,context),null);
  }
  assert.equal(nativeTransformClipCompletion(rules,state),null,'Animation completion still cannot invent its own contact facts');
});

test('the recovered preparation-clock-switch-rest sequence composes with the original old/new BON clip counts',()=>{
  for(const stem of ['hs','az','gr']){
    const normal=data('sector-'+stem).motion,transformed=data('sector-'+stem+'-transformed').motion;
    let state=nativeTransformReceive(rules,initial(),{reason:1});
    const clipDone=(motion)=>{
      const length=motion.groups[state.action].length;
      for(let tick=0;tick<length;tick++){
        assert.equal(state.counter,tick);
        if(tick+1<length)state={...state,counter:tick+1};
      }
      state={...state,completionReady:true};
    };
    clipDone(normal);assert.equal(nativeTransformCompletionRequest(rules,state).reason,2);
    state=nativeTransformRestCompletion(rules,state,resting());assert.equal(state.action,0);
    state=nativeTransformReceive(rules,state,{reason:2,now:462});
    Object.assign(state,{preparationSpeed:0,alternateChance:0});
    assert.equal(nativeTransformPendingRequest(rules,state,5461,()=>assert.fail('Too early')),null);
    const request=nativeTransformPendingRequest(rules,state,5462,()=>1000);
    state=nativeTransformReceive(rules,state,{reason:request.reason,alternateModel:request.alternateModel,now:5462});
    clipDone(normal);state=nativeTransformClipCompletion(rules,state);assert.equal(state.transformed,true);assert.equal(state.action,24);
    // The native group setter resets5c8 along with the new counter.
    assert.equal(state.completionReady,false);
    clipDone(transformed);state=nativeTransformRestCompletion(rules,state,resting());assert.equal(state.action,0);assert.equal(state.transformed,true);
    state={...state,value:0};assert.equal(tick(state).request.reason,4);
    state=nativeTransformReceive(rules,state,{reason:4,now:8000});
    clipDone(transformed);state=nativeTransformClipCompletion(rules,state);assert.equal(state.transformed,false);
    clipDone(normal);state=nativeTransformRestCompletion(rules,state,resting());assert.equal(state.action,0);assert.equal(state.value,0);
  }
});

for(const stem of ['hs','az','gr'])test(`${stem.toUpperCase()} transformed geometry, all BON tracks and both switch clips match original bytes`,t=>{
  const transformed=decodeCombatMotion(data('sector-'+stem+'-transformed')),normal=data('sector-'+stem);
  const rawUrl=new URL('assets/game-data/'+transformed.source,root);
  if(!fs.existsSync(rawUrl))return t.skip('raw native BON/BSC files not bundled');
  const raw=fs.readFileSync(rawUrl);
  assert.equal(crypto.createHash('sha256').update(raw).digest('hex'),transformed.provenance.skeleton.sha256);
  assert.equal(Object.keys(transformed.motion.groups).length,42);
  assert.equal(transformed.motion.frameCount,raw.readUInt16LE(9));
  for(const group of [23,24]){
    assert.equal(normal.motion.groups[group].length,18);assert.equal(transformed.motion.groups[group].length,18);
  }
  for(const group of [32,68,69,70])assert.ok(normal.motion.groups[group].length>0);
  for(const bone of Object.keys(transformed.motion.tracks)){
    const frames=transformed.motion.decoded.get(bone);assert.equal(frames.length,transformed.motion.frameCount*16);
    for(const value of frames)assert.ok(Number.isFinite(value));
  }
  const bsc=fs.readFileSync(new URL('Bots/data/models/'+stem+'_trans_000.bsc',root));
  for(const mesh of transformed.meshes){
    assert.ok(transformed.motion.decoded.has(mesh.boneName));assert.ok(fs.existsSync(new URL('assets/game-data/'+mesh.texture,root)));
    for(let i=0;i<mesh.positions.length/3;i++)for(let axis=0;axis<3;axis++)assert.equal(mesh.positions[i*3+axis],bsc.readFloatLE(mesh.sourceRange.vertexOffset+i*44+axis*4));
  }
  const boneCount=raw[8],groupCount=raw[11],frameCount=raw.readUInt16LE(9),metadataOffset=74+groupCount*4;
  assert.equal(transformed.motion.decoded.size,boneCount);
  for(const [group,clip] of Object.entries(transformed.motion.groups)){
    for(let i=0;i<clip.length;i++){
      assert.deepEqual(transformed.motion.frameMetadata[clip.first+i],Array.from(raw.subarray(metadataOffset+(clip.sourceFirstFrame+i)*3,metadataOffset+(clip.sourceFirstFrame+i)*3+3)),group);
      assert.equal(transformed.motion.frameMovementParameters[clip.first+i],raw.readFloatLE(metadataOffset+frameCount*3+(clip.sourceFirstFrame+i)*4),group);
    }
  }
  // Compare every exported matrix against its native source range, including
  //23 on the old body and24 on the new one; no interpolation/re-timing here.
  let offset=transformed.provenance.skeleton.boneStart;
  for(let i=0;i<boneCount;i++){
    const name=raw.subarray(offset,offset+64).toString('ascii').split('\0')[0];
    assert.equal(Buffer.from(transformed.motion.tracks[name],'base64').equals(raw.subarray(offset+68,offset+68+frameCount*64)),true,name);
    offset+=68+frameCount*64;
  }
});

const readAssetJson=name=>JSON.parse(readTransformationAsset(new URL('../../assets/meshes/'+name,import.meta.url),'utf8'));

test('transformed-models-catalogue.json exports all 61 native models and nativeTransformedModelDescriptor enforces native priority',()=>{
  const catalogue=readAssetJson('transformed-models-catalogue.json');
  assert.equal(catalogue.count,61);
  const entries=Object.values(catalogue.models);
  assert.equal(entries.length,61);
  assert.equal(entries.filter(e=>e.kind==='body').length,36,'12 models x 3 stems hs/az/gr (000..110)');
  assert.equal(entries.filter(e=>e.kind==='trans-pack').length,20,'20 tpk models (010..240)');
  assert.equal(entries.filter(e=>e.kind==='alternate').length,5,'5 spt_char models (000..040)');
  assert.deepEqual(BODY_TRANSFORM_MODELS,[0,10,20,30,40,50,60,70,80,90,100,110]);
  assert.deepEqual(TRANS_PACK_MODELS,[10,20,30,40,50,60,70,80,90,100,110,120,130,140,150,160,200,220,230,240]);
  assert.deepEqual(SPECIAL_TRANSFORM_MODELS,[0,10,20,30,40]);

  const eq=(map)=>{const arr=Array(19).fill(0);for(const [k,v]of Object.entries(map))arr[Number(k)]=v;return arr;};
  // Priority: specialMode (tpk_000) > equipment[14] (tpk_%03d) > alternateModel (spt_char%03d) > <stem>_trans_%03d
  assert.equal(nativeTransformedModelDescriptor({botType:1,equipment:eq({1:1120100,14:4050100}),alternateModel:1,specialMode:1}).key,'tpk_000');
  const transPack=nativeTransformedModelDescriptor({botType:1,equipment:eq({1:1120100,14:4050100}),alternateModel:1,specialMode:0});
  assert.equal(transPack.kind,'trans-pack');
  assert.equal(transPack.key,'tpk_010');
  assert.equal(transPack.file,'transformed--tpk_010.json');
  assert.equal(transPack.supported,true);

  const alt=nativeTransformedModelDescriptor({botType:2,equipment:eq({1:1120100}),alternateModel:1,specialMode:0});
  assert.equal(alt.kind,'alternate');
  assert.equal(alt.key,'spt_char000');
  assert.equal(alt.file,'transformed--spt_char000.json');
  assert.equal(alt.supported,true);

  const body=nativeTransformedModelDescriptor({botType:3,equipment:eq({1:1120100}),alternateModel:0,specialMode:0});
  assert.equal(body.kind,'body');
  assert.equal(body.key,'gr_trans_010');
  assert.equal(body.file,'transformed--gr_trans_010.json');
  assert.equal(body.supported,true);
});

test('previewParts, sectorTransformCharacter({catalogue}), and SectorTransformPreview select hs_trans_010, tpk_010, headCoin 7411500, and alternate spt_char000',()=>{
  const catalogue=readAssetJson('transformed-models-catalogue.json');
  const eq=(map)=>{const arr=Array(19).fill(0);for(const [k,v]of Object.entries(map))arr[Number(k)]=v;return arr;};
  const baseChar={type:1,preparationSpeed:1000,alternateChance:0,transformedAttackMin:40,transformedAttackMax:50,guardReduction:500,criticalChance:0,evade:0,transformGaugeCapacity:1000,transDefense:10,transBotAttack:10,activeSkill:0,hp:500,attackMin:20,attackMax:30};

  // Normal headCoin 7411500 overrides normal head model to hs_150_head
  assert.deepEqual(previewParts(eq({17:7411500}),1),{head:'hs_150_head',body:'hs_000_body',arm:'hs_000_arm'});

  // Body 1120100 -> hs_trans_010; Trans pack 4050100 -> tpk_010; invalid 12345 -> unsupported
  const withBody=sectorTransformCharacter(baseChar,{equipment:eq({1:1120100})},rules,{catalogue});
  assert.equal(withBody.transformSupport,true);
  assert.equal(withBody.transformDescriptor.key,'hs_trans_010');

  const withPack=sectorTransformCharacter(baseChar,{equipment:eq({1:1120100,14:4050100})},rules,{catalogue});
  assert.equal(withPack.transformSupport,true);
  assert.equal(withPack.transformDescriptor.key,'tpk_010');

  const withInvalid=sectorTransformCharacter(baseChar,{equipment:eq({1:12345})},rules,{catalogue});
  assert.equal(withInvalid.transformSupport,false);

  // Alternate transform switch: alternateChance = 1000 uses shared CRT RNG & transformedModels -> spt_char000
  const withAltChar=sectorTransformCharacter({...baseChar,alternateChance:1000},{equipment:eq({1:1120100,17:7411500})},rules,{catalogue});
  assert.equal(withAltChar.transformSupport,true);
  assert.equal(withAltChar.transformDescriptor.headCoinCode,150);
  assert.equal(withAltChar.alternateTransformDescriptor.key,'spt_char000');

  const world={ground:()=>0,blocked:()=>false};
  const emptySector={dungeon:{blocks:[{valid:[],exceptional:[],trigger:[],bounds:{xMin:-1000,xMax:1000,zMin:-1000,zMax:1000}}],spawns:[]},monsterPlacements:[],monsterDefinitions:{records:[]}};
  const heroModel=decodeCombatMotion(readAssetJson('sector-hs.json'));
  const primaryModel=readAssetJson('transformed--hs_trans_010.json');
  const altModel=readAssetJson('transformed--spt_char000.json');
  const contract=readAssetJson('combat-labels.json').mainHud.transformGauge;
  const player=new SectorSimulation(world,{spawn:[0,0,0],motion:heroModel.motion});
  const sharedRng=createNativeCrtRng(1);
  const combat=new SectorCombat(emptySector,world,player,withAltChar,heroModel,new Map(),{
    random:sharedRng,progression:false,transformGaugeContract:contract,
    transformedModel:primaryModel,transformedModels:{hs_trans_010:primaryModel,spt_char000:altModel},
    transformationRules:rules,transformPreview:true
  });

  combat.transformGauge=1000;
  const dt=1/SETTINGS.updatesPerSecond;
  const step=(input={})=>{combat.stepPlayer(input,dt);combat.step(dt);};
  step({transform:true,transformPressed:true}); // enters preparation 32
  assert.equal(combat.playerPose.group,32);
  for(let i=0;i<60&&combat.playerPose.group===32;i++)step(); // finishes prep -> idle with pending inhibited=true
  for(let i=0;i<200&&combat.playerPose.group===0;i++)step(); // waits 5000ms pending -> draws sharedRng & enters 23
  assert.equal(combat.playerPose.group,23);
  const recv=combat.events.find(e=>e.type==='transform-received'&&e.reason===3);
  assert.ok(recv,'transform-received reason 3 emitted');
  assert.equal(recv.alternateModel,1);
  assert.equal(combatLabelCode(recv),9);
  for(let i=0;i<100&&combat.playerPose.group===23;i++)step(); // clip 23 completion swaps player form
  assert.equal(combat.transformed,true);
  const switched=combat.events.find(e=>e.type==='player-form-changed'&&e.transformed);
  assert.ok(switched,'player-form-changed emitted on form toggle');
  assert.equal(switched.alternateModel,1);
  assert.equal(switched.modelKey,'spt_char000');
  assert.equal(combat.playerModel.name,altModel.name);
});
