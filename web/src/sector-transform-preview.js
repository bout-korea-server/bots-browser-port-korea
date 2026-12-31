import {SETTINGS} from './sector-simulation.js';
import {isSectorEmoteGroup} from './sector-emotes.js';
import {nativeRandInt} from './native-rng.js';
import {nativeTransformInputAction,nativeTransformReceive,nativeTransformClipCompletion,nativeTransformCompletionRequest,nativeTransformPendingRequest} from './sector-transformation.js';

// Local delivery adapter for the existing solo simulation. Native command
// reasons, clips and clocks are preserved; no0xbcb packet is sent to the server.
export class SectorTransformPreview{
  constructor(combat,rules){
    this.combat=combat;this.rules=rules;
    this.enabled=combat.character.transformSupport===true&&combat.maxTransformGauge>0;
    this.reason=combat.character.transformSupportReason||'Transformation gauge is unavailable.';
    if(this.enabled){
      if(!rules||!combat.transformedPlayerModel)throw Error('Missing recovered transformation assets/rules');
      for(const key of ['preparationSpeed','alternateChance','transformChargeAbility','transformEfficiencyAbility'])if(!Number.isInteger(combat.character[key]))throw Error('Missing native transformation stat '+key);
      const altKey=combat.character.alternateTransformDescriptor?.key??'spt_char000';
      if(combat.character.alternateChance!==0&&!combat.transformedModels?.has(altKey))throw Error('Alternate transformation assets are not connected');
    }
    this.reset();
  }
  reset(){this.flags={inhibited:false,protected:false,alternateModel:0,specialMode:0,completionReady:false};this.lastHeld=false;this.clock=0;}
  now(){return Math.round(this.combat.time*1000)>>>0;}
  state(){
    const c=this.combat,pose=c.playerPose;
    return {...this.flags,action:pose.group,counter:Math.floor((pose.frameTime+1e-9)*SETTINGS.updatesPerSecond),
      transformed:c.transformed,value:c.transformGauge,capacity:c.maxTransformGauge??0,
      deathComplete:c.defeatReady,removed:c.defeatReady,chargeAbility:c.character.transformChargeAbility,
      efficiencyAbility:c.character.transformEfficiencyAbility,preparationSpeed:c.character.preparationSpeed,alternateChance:c.character.alternateChance};
  }
  applyAction(action){
    const c=this.combat,p=c.player;
    c.playerReaction=null;p.cancelBufferedInput();p.jumpFlight=null;p.actionDirection=[0,0];p.vy=0;
    if(p.group===action){p.frameTime=0;p.actionId++;}else p.setGroup(action);
    this.flags.completionReady=false;
  }
  protectionDurationSec(){
    if(typeof this.combat.nativeProtectionDuration==='function')return this.combat.nativeProtectionDuration();
    const p=this.rules?.protection;
    if(!p)return 1.5;
    return (this.combat.rule===p.shortMode?p.shortMs:p.ordinaryMs)/1000;
  }
  receive(reason,now=this.now(),alternateModel=0){
    const altKey=this.combat.character.alternateTransformDescriptor?.key??'spt_char000';
    if((reason===3&&alternateModel&&!this.combat.transformedModels?.has(altKey))||reason===5)throw Error('Only the original default transformation is connected');
    this.flags=nativeTransformReceive(this.rules,this.state(),{reason,now,alternateModel});
    if([1,3,4].includes(reason))this.applyAction(this.flags.action);
    if([3,4].includes(reason)){
      const dur=this.protectionDurationSec();
      if(typeof this.combat.armTransformProtection==='function')this.combat.armTransformProtection(dur);
      else this.combat.playerProtectionUntil=now/1000+dur;
    }
    this.combat.queueTransformLifecycle?.({reason,alternateModel:alternateModel?1:0,specialMode:0});
    this.combat.record({type:'transform-received',reason,alternateModel:alternateModel?1:0,clockMs:now,delivery:'solo-preview'});
  }
  dispatchRequest(request,now=this.now()){
    if(!this.enabled||!request)return;
    this.combat.record({type:'transform-request',reason:request.reason,action:request.action,clockMs:now,delivery:'solo-preview'});
    if(request.applyLocally){this.applyAction(request.action);return;}
    this.receive(request.reason,now,request.alternateModel??0);
  }
  finishSupportedRest(){
    //483c90 ->4994b0 selects idle after completion and movement arbitration.
    // Use the existing browser collider's grounded result here. This is the
    // solo terrain adapter, not fabricated native map/body/fluid query records.
    if(!this.combat.player.grounded)return;
    this.applyAction(0);
    this.combat.record({type:'transform-rest-complete',support:'browser-terrain-adapter'});
  }
  stepPlayer(input,dt){
    if(!this.enabled)return false;
    const c=this.combat,p=c.player;
    if(!Number.isFinite(dt)||dt<=0)return [23,24,32,68,69,70].includes(p.group);
    dt=Math.min(dt,.1);this.clock=Math.round((c.time+dt)*1000)>>>0;
    const held=!!input.transform,pressed=input.transformPressed??(held&&!this.lastHeld);this.lastHeld=held;
    const state=this.state();
    if(pressed&&isSectorEmoteGroup(state.action))state.action=0;
    const command=nativeTransformInputAction(this.rules,state,{pressed,held});
    if(command)this.dispatchRequest(command,this.clock);
    if(![23,24,32,68,69,70].includes(p.group))return false;
    p.frameTime+=dt;
    if(p.frameTime+1e-9<p.clipLength()/SETTINGS.updatesPerSecond)return true;
    this.flags.completionReady=true;
    if(p.group===32){
      this.dispatchRequest(nativeTransformCompletionRequest(this.rules,this.state()),this.clock);
      this.finishSupportedRest();
    }else if(p.group===24)this.finishSupportedRest();
    else{
      const next=nativeTransformClipCompletion(this.rules,this.state(),{held});
      if(next){
        const oldForm=c.transformed;this.flags=next;
        if(oldForm!==next.transformed){
          const modelKey=next.transformed?(next.alternateModel?(c.character.alternateTransformDescriptor?.key??'spt_char000'):(c.character.transformDescriptor?.key??null)):null;
          c.setPlayerForm(next.transformed,modelKey);
          c.record({type:'player-form-changed',transformed:next.transformed,alternateModel:next.alternateModel,modelKey,clockMs:this.clock});
        }
        if(next.action===p.group){p.frameTime=0;this.flags.completionReady=false;}else this.applyAction(next.action);
      }
    }
    return true;
  }
  afterStep(){
    const c=this.combat;
    if(!this.enabled||c.completed||c.defeatReady)return;
    const dur=this.protectionDurationSec();
    this.flags.protected=c.recoveryProtected;
    this.flags.protectionSince=c.recoveryProtected?Math.round((c.playerProtectionUntil-dur)*1000)>>>0:0;
    const request=nativeTransformPendingRequest(this.rules,this.state(),this.now(),()=>nativeRandInt(c.random,this.rules.pending.randomMax));
    if(request)this.dispatchRequest(request);
  }
}
