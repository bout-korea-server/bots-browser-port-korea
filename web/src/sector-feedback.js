import {SETTINGS} from './sector-simulation.js';

// REA855: these are float32 width stores and truncated alpha values from
// the original initializer, including its float32 fade coefficient.
export function damageFrame(frame,contract){
  if(!Number.isFinite(frame)||frame<0)return null;
  const f0=Math.floor(frame),alpha=frame-f0;
  const s0=contract.damage.frames[f0];
  if(!s0)return null;
  const s1=alpha>1e-6?contract.damage.frames[f0+1]:null;
  if(!s1)return {widthScale:s0.widthScale,opacity:s0.alpha/255};
  return {
    widthScale:s0.widthScale+(s1.widthScale-s0.widthScale)*alpha,
    opacity:(s0.alpha+(s1.alpha-s0.alpha)*alpha)/255,
  };
}
export function damageDigits(value){
  if(!Number.isFinite(value)||value<0)throw Error('Invalid damage value');
  value=Math.trunc(value);
  // The original draw routine has four decimal slots and takes each modulo10.
  return String(value%10000).padStart(value>=1000?4:value>=100?3:value>=10?2:1,'0');
}

export function damageAnchor(contract,event,randomX,randomY){
  const cfg=contract.damage;
  for(const value of [randomX,randomY])if(!Number.isInteger(value)||value<0||value>cfg.randomMax)throw Error('Invalid native damage random integer');
  return {x:Math.fround(Math.fround(event.x)+(randomX%cfg.randomModulus-cfg.jitterSubtract)),
    y:Math.fround(Math.fround(event.y)+(randomY%cfg.randomModulus+cfg.heightOffset-cfg.jitterSubtract)),z:Math.fround(event.z)};
}

export function damageGlyphRects(contract,instance,x,y){
  const state=damageFrame(instance.frame,contract),cfg=contract.damage;
  if(!state||![x,y].every(Number.isFinite))return null;
  const cx=Math.min(cfg.clamp[2],Math.max(cfg.clamp[0],Math.fround(x))),cy=Math.min(cfg.clamp[3],Math.max(cfg.clamp[1],Math.fround(y)));
  const digits=damageDigits(instance.damage),size=[4,5].includes(instance.type)?1/cfg.smallDivisor:1;
  const bounds=cfg.glyphRects[digits.length];
  return [...digits].map((digit,i)=>{
    // Each native helper argument is stored to float32 before ftol.
    const left=Math.trunc(Math.fround(cx+bounds[i][0]*state.widthScale*size))-cfg.pixelOffset;
    const right=Math.trunc(Math.fround(cx+bounds[i][1]*state.widthScale*size))-cfg.pixelOffset;
    const top=Math.trunc(Math.fround(cy-cfg.halfHeight*size))-cfg.pixelOffset,bottom=Math.trunc(Math.fround(cy+cfg.halfHeight*size))-cfg.pixelOffset;
    return {digit:Number(digit),left,top,width:right-left,height:bottom-top,opacity:state.opacity,
      u0:Math.fround(Number(digit)*cfg.uvStep),u1:Math.fround((Number(digit)+1)*cfg.uvStep)};
  });
}

export class DamageTimeline{
  constructor(contract,{randomInt=()=>Math.floor(Math.random()*(contract.damage.randomMax+1))}={}){this.contract=contract;this.randomInt=randomInt;this.reset();}
  reset(){this.instances=[];this.lastEventId=0;}
  step(events,dt=1/SETTINGS.updatesPerSecond){
    const rawStep=dt*SETTINGS.updatesPerSecond;
    const step=Math.abs(rawStep-1)<1e-6?1:rawStep;
    this.instances=this.instances.filter(instance=>{
      instance.frame+=step;
      return instance.frame<this.contract.damage.frames.length-1e-6;
    });
    for(const event of events){
      if(event.eventId<=this.lastEventId)continue;
      this.lastEventId=event.eventId;
      if(event.showDamage===false||event.type==='guard'&&event.targetSlot===-1)continue;
      //5df370 C44 appends ordinary incoming hits with type1; both branches
      //of the separate BD6 guard receive use type2, including zero chip.
      const type=(event.type==='enemy-hit'||event.type==='pvp-hit'||event.type==='pvp-field-gun-hit')?0
        :event.type==='player-hit'?1
        :(event.type==='guard'||event.type==='pvp-guard-hit'||event.type==='pvp-field-gun-blocked')?2
        :null;
      if(type===null)continue;
      damageDigits(event.damage);
      this.instances.push({id:event.eventId,damage:event.damage,type,frame:0,target:type===0?'enemy':'player',
        anchor:damageAnchor(this.contract,event,this.randomInt(),this.randomInt())});
    }
  }
}

// Native444310/444d40: float32 schedule, integer scaled dimensions, centered
// RECT with right/bottom minus1, then the D3D half-pixel vertex adjustment.
export function combatLabelRect(contract,frame,{x,y,width,height}){
  if(!Number.isFinite(frame)||frame<0||![x,y,width,height].every(Number.isFinite)||width<=0||height<=0)return null;
  const f0=Math.floor(frame),alpha=frame-f0;
  const s0=contract.frames[f0];
  if(!s0)return null;
  const s1=alpha>1e-6?contract.frames[f0+1]:null;
  const rise=s1?s0.rise+(s1.rise-s0.rise)*alpha:s0.rise;
  const scale=s1?s0.scale+(s1.scale-s0.scale)*alpha:s0.scale;
  const labelAlpha=s1?s0.alpha+(s1.alpha-s0.alpha)*alpha:s0.alpha;
  const cx=Math.fround(x),cy=Math.fround(y-rise);
  const halfWidth=Math.trunc(width*scale)>>>1,halfHeight=Math.trunc(height*scale)>>>1;
  const left=Math.trunc(cx-halfWidth)-.5,top=Math.trunc(cy-halfHeight)-.5;
  const right=Math.trunc(cx+halfWidth-1)-.5,bottom=Math.trunc(cy+halfHeight-1)-.5;
  return {left,top,width:right-left,height:bottom-top,opacity:labelAlpha/255};
}

export function combatLabelAnchor(contract,actor,motion){
  if(!Number.isInteger(motion.bodyHeight))throw Error('Missing recovered player body height');
  return {x:actor.x,y:actor.y+motion.bodyHeight+contract.heightOffset,z:actor.z};
}

export const SECTOR_END_BANNER_TICKS=6;
export const SECTOR_END_BANNER_WIN_TICKS=8;
export const SECTOR_DEATH_BANNER_TICKS=102;
export const SECTOR_STAGE_CLEAR_BANNER_TICKS=7;
export const SECTOR_STAGE_CLEAR_HOLD_TICKS=45;
// Staged Room.sendResult DELAY_1F2F. 5c5570 holds the final image.
export const SECTOR_END_BANNER_HOLD_MS=5200;
export function sectorDeathBannerFrame(assets,tick){
  if(!assets||!Number.isFinite(tick)||tick<0||tick>=SECTOR_DEATH_BANNER_TICKS)return null;
  const t=Math.trunc(tick);
  const frame=t<7?t+1:t<96?7:SECTOR_DEATH_BANNER_TICKS-t;
  const asset=assets[`ui_play_text_death_0${frame}.tga`];
  if(!asset)return null;
  return {url:asset.url,frame,left:400-Math.floor(asset.width/2),top:300-Math.floor(asset.height/2)};
}
export function sectorStageClearBannerFrame(assets,tick){
  if(!assets||!Number.isFinite(tick)||tick<0||tick>=SECTOR_STAGE_CLEAR_HOLD_TICKS)return null;
  const frame=Math.min(Math.trunc(tick)+1,SECTOR_STAGE_CLEAR_BANNER_TICKS);
  const asset=assets[`ui_play_text_sc_0${frame}.tga`];
  if(!asset)return null;
  return {url:asset.url,frame,left:400-Math.floor(asset.width/2),top:300-Math.floor(asset.height/2)};
}
export function shouldShowNonTerminalDeathBanner({rule=2,localDead=false,localSlot=0,localTeam=0,terminalConfirmed=false,revivalOpen=false,players=[]}={}){
  if(!localDead||terminalConfirmed||rule===3)return false;
  const living=(players??[]).filter(p=>p&&!p.dead&&(p.hp??0)>0&&!p.wsDisconnected);
  if(rule===0)return living.filter(p=>p.slot!==localSlot).length>=2;
  if(rule===1)return living.some(p=>p.slot!==localSlot&&(p.team??((p.position??0)&1?2:1))===localTeam);
  if(rule===2)return !revivalOpen&&living.some(p=>p.slot!==localSlot);
  return false;
}
// 1516-hud-timer-5c0000.c: screen-edge directional arrows toward offscreen living players
// (filtered to teammates in Base mode). Returns 32x32 centered placements and rotation angle.
export function sectorOffscreenRadarState({rule=2,localSlot=0,localPos=null,localTeam=0,localDead=false,players=[],projectPoint=null,flashSlots=null,width=800,height=600,margin=16}={}){
  if(localDead||!localPos||typeof projectPoint!=='function')return [];
  const originRaw=projectPoint(localPos.x,localPos.y,localPos.z);
  const origin=originRaw&&originRaw.inFront!==false&&Number.isFinite(originRaw.x)&&Number.isFinite(originRaw.y)
    ?{x:originRaw.x,y:originRaw.y}
    :{x:width/2,y:height/2};
  const borderMinX=8,borderMinY=8,borderMaxX=width-8,borderMaxY=height-8;
  const sorted=[...(players??[])].filter(Boolean).sort((a,b)=>(a.slot??0)-(b.slot??0));
  const arrows=[];
  for(const p of sorted){
    if(p.slot===localSlot||p.dead||!(p.hp>0)||p.wsDisconnected)continue;
    const team=p.team===1||p.team===2?p.team:((p.position??0)&1?2:1);
    if(rule===3&&team!==localTeam)continue;
    const proj=projectPoint(p.x,p.y,p.z);
    if(!proj||!Number.isFinite(proj.x)||!Number.isFinite(proj.y))continue;
    const inFront=proj.inFront!==false;
    if(inFront&&proj.x>=margin&&proj.x<=width-margin&&proj.y>=margin&&proj.y<=height-margin)continue;
    let dx=proj.x-origin.x,dy=proj.y-origin.y;
    if(!inFront){dx=-dx;dy=-dy;}
    if(Math.hypot(dx,dy)<1e-4){dx=0;dy=1;}
    let bestT=Infinity;
    if(dx>1e-6)bestT=Math.min(bestT,(borderMaxX-origin.x)/dx);
    else if(dx<-1e-6)bestT=Math.min(bestT,(borderMinX-origin.x)/dx);
    if(dy>1e-6)bestT=Math.min(bestT,(borderMaxY-origin.y)/dy);
    else if(dy<-1e-6)bestT=Math.min(bestT,(borderMinY-origin.y)/dy);
    if(!Number.isFinite(bestT)||bestT<0)bestT=0;
    const cx=Math.max(16,Math.min(width-16,origin.x+dx*bestT));
    const cy=Math.max(16,Math.min(height-16,origin.y+dy*bestT));
    const angleRad=Math.atan2(dx,-dy);
    const suffix=(rule===1||rule===3)?(team===1?'r':team===2?'b':'n'):'n';
    const variant=flashSlots?.has?.(p.slot)?'flash':'blue';
    arrows.push({
      slot:p.slot,
      x:Math.round(cx-16),
      y:Math.round(cy-16),
      cx,
      cy,
      size:32,
      angleRad,
      asset:`ui_play_int_rs_${variant}_${suffix}.tga`,
    });
  }
  return arrows;
}
// 894-player-healthplate-draw-fresh.c:147-203: Base mode disabled HP cap region.
export function plateDisabledOverlayState(rule,teamHpScale=1,gaugeWidth=85){
  if(rule!==3||!Number.isFinite(teamHpScale)||teamHpScale>=1-1e-6){
    return {visible:false,ratio:1,clipLeftPct:100,startPx:gaugeWidth};
  }
  const ratio=Math.max(0,Math.min(1,teamHpScale));
  return {visible:true,ratio,clipLeftPct:ratio*100,startPx:Math.fround(gaugeWidth*ratio)};
}
export function playerPlateTeamColor(rule,team=0){
  if((rule===1||rule===3)&&team===1)return '#ff9a9a';
  if((rule===1||rule===3)&&team===2)return '#9ad0ff';
  return '#ffffff';
}
export function sectorRevivalHud(remainingMs,packId){
  if(!Number.isFinite(remainingMs)||remainingMs<=0)return null;
  const equipped=Math.trunc(packId/10)===403010;
  return {
    message:`ui_play_fieldpack_msg_rebirth_0${equipped?1:2}.tga`,
    equipped,
    digit:Math.min(5,Math.floor(remainingMs/1000)),
    messageRect:[186,197,427,205],digitRect:[226,267,59,80],
  };
}
export function sectorEndBannerFrame(assets,outcome,tick,rule=2){
  // 5bb6f0 switches outcome 1 by rule: Battle (0,1) and Base (3) play 8-frame WIN (ui_playtext_03);
  // Sector (2) plays 6-frame SECTOR CLEAR (ui_playtext_06).
  const isPvpOrBaseWin=outcome==='clear'&&(rule===0||rule===1||rule===3);
  const stem=isPvpOrBaseWin?'win':outcome==='clear'?'pc':outcome==='die'?'lose':outcome==='timeout'?'tover':null;
  if(!stem||!assets)return null;
  const maxFrames=isPvpOrBaseWin?SECTOR_END_BANNER_WIN_TICKS:SECTOR_END_BANNER_TICKS;
  const frame=String(Math.min(tick+1,maxFrames)).padStart(2,'0');
  const asset=assets[`ui_play_text_${stem}_${frame}.tga`]
    ??(isPvpOrBaseWin?assets[`ui_play_text_pc_${String(Math.min(tick+1,SECTOR_END_BANNER_TICKS)).padStart(2,'0')}.tga`]:null);
  if(!asset)return null;
  // 5be310 centers the original image dimensions on the 800×600 screen.
  return {url:asset.url,left:400-Math.floor(asset.width/2),top:300-Math.floor(asset.height/2)};
}

export function monsterPlateState(contract,enemy){
  const stats=enemy.definition.combat,cfg=contract.monsterPlate;
  if(!enemy.active||enemy.state==='dead'||stats.nameplateSuppressed)return {visible:false};
  const health=nativeGaugeState(cfg,enemy.hp,enemy.maxHp);
  return health?{visible:true,...health,boss:!!stats.bossPlate}:{visible:false};
}

function nativeGaugeState(cfg,hp,maxHp){
  if(!Number.isFinite(hp)||!Number.isFinite(maxHp)||maxHp<=0)return null;
  // REA836/837: integer percentage decides color; float32 ratio crops the
  // authored gauge. REA883/894 use the same operations for player plates.
  const percent=Math.trunc(Math.imul(Math.trunc(hp),100)/Math.trunc(maxHp));
  const gauge=percent>=cfg.highThreshold?1:percent>=cfg.lowThreshold?2:3;
  const gaugeWidth=cfg.gaugeRect[2]-cfg.gaugeRect[0];
  const fillWidth=Math.fround(gaugeWidth*Math.fround(hp)/Math.fround(maxHp));
  return {percent,gauge,fillWidth};
}

export function playerPlateState(contract,{hp,maxHp,active=true,deathComplete=false,removed=false}){
  if(!active||deathComplete||removed)return {visible:false};
  const health=nativeGaugeState(contract.playerPlate,hp,maxHp);
  return health?{visible:true,...health}:{visible:false};
}

export function playerPlateAnchor(contract,actor,motion){
  if(!Number.isInteger(motion.bodyHeight))throw Error('Missing recovered player body height');
  // Native4ad5e0 adds displayed displacement898 to base position874. The
  // current solo renderer has no separate native interpolation displacement.
  const offset=actor.displayOffset??{x:0,y:0,z:0};
  return {x:Math.fround(actor.x+offset.x),y:Math.fround(Math.fround(actor.y+offset.y)+motion.bodyHeight+contract.playerPlate.heightOffset),z:Math.fround(actor.z+offset.z)};
}

export function playerPlateLayout(contract,x,y,level){
  if(![x,y].every(Number.isFinite))return null;
  if(!Number.isInteger(level)||level<0||level>65535)throw Error('Invalid player level');
  const cfg=contract.playerPlate,cx=Math.trunc(Math.fround(x)),cy=Math.trunc(Math.fround(y));
  const quad=(rect,dx=0,dy=0)=>({left:cx+dx+rect[0]-cfg.pixelOffset,top:cy+dy+rect[1]-cfg.pixelOffset,width:rect[2]-rect[0],height:rect[3]-rect[1]});
  const digits=String(level&cfg.levelMask),advance=cfg.levelDigitRect[2]-cfg.levelDigitRect[0]-cfg.levelOverlap;
  const start=Math.trunc(cx+cfg.levelOrigin[0]-Math.fround(digits.length/2-.5)*advance);
  return {plate:quad(cfg.plateRect),gauge:quad(cfg.gaugeRect),
    text:{left:cx+cfg.gaugeRect[0],top:cy+cfg.gaugeRect[1],width:cfg.gaugeRect[2]-cfg.gaugeRect[0],height:cfg.gaugeRect[3]-cfg.gaugeRect[1]},
    levelTag:quad(cfg.levelTagRect),digits:[...digits].map((digit,i)=>({...quad(cfg.levelDigitRect,start-cx+i*advance,cfg.levelOrigin[1]),digit:Number(digit),
      u0:Math.fround(Number(digit)*cfg.levelUVStep+cfg.levelUVOffset),u1:Math.fround((Number(digit)+1)*cfg.levelUVStep+cfg.levelUVOffset),v0:cfg.levelVRange[0],v1:cfg.levelVRange[1]}))};
}

export function updateMainHudHealthAccessibility(hud,{name,hp,maxHp}){
  hud.root.setAttribute('aria-label',`${name} HP ${hp}/${maxHp}`);
  hud.life.setAttribute('aria-valuenow',String(hp));
  hud.life.setAttribute('aria-valuemax',String(maxHp));
}

export class MainHudTimeline{
  constructor(contract){this.contract=contract;this.reset();}
  reset(){this.displayedCharge=0;this.readyPhase=false;this.lastPhaseFlipAt=null;}
  draw({hp,maxHp,transformGauge=0,maxTransformGauge=null},nowMs=null){
    const cfg=this.contract.mainHud;
    const quad=rect=>({left:rect[0]-cfg.pixelOffset,top:rect[1]-cfg.pixelOffset,width:rect[2]-rect[0],height:rect[3]-rect[1]});
    const life=quad(cfg.lifeRect),transform=quad(cfg.transformRect);
    life.visible=Number.isFinite(hp)&&Number.isFinite(maxHp)&&maxHp>0;
    if(life.visible){
      const percent=Math.trunc(Math.imul(Math.trunc(hp),100)/Math.trunc(maxHp));
      life.gauge=percent>=cfg.highThreshold?1:percent>=cfg.lowThreshold?2:3;life.percent=percent;
      life.asset=cfg.lifeAssets[life.gauge-1];life.ratio=Math.fround(Math.fround(hp)/maxHp);
      life.fillWidth=Math.fround(cfg.lifeWidth*Math.fround(hp)/maxHp);
    }
    transform.visible=Number.isFinite(transformGauge)&&Number.isFinite(maxTransformGauge)&&maxTransformGauge>0;
    if(transform.visible){
      // REA907: the texture branch reads the previous draw's integer-charge
      // cache before REA905 replaces it. Falling below full preserves phase.
      let index=0;
      if(this.displayedCharge===Math.fround(maxTransformGauge)){
        index=this.readyPhase?0:1;
        if(nowMs===null||this.lastPhaseFlipAt===null||nowMs-this.lastPhaseFlipAt>=SETTINGS.tickMs-0.5){
          this.readyPhase=!this.readyPhase;
          if(nowMs!==null)this.lastPhaseFlipAt=nowMs;
        }
      }else if(nowMs!==null){
        this.lastPhaseFlipAt=null;
      }
      this.displayedCharge=Math.fround(Math.trunc(Math.fround(transformGauge)));
      transform.asset=cfg.transformAssets[index];transform.ratio=Math.fround(this.displayedCharge/maxTransformGauge);
      transform.fillWidth=Math.fround(cfg.transformWidth*this.displayedCharge/maxTransformGauge);
    }
    return {background:{...quad(cfg.backgroundRect),asset:cfg.backgroundAsset},life,transform};
  }
}

export function monsterPlateRect(contract,x,y){
  if(![x,y].every(Number.isFinite))return null;
  const {plateRect:p,gaugeRect:g,pixelOffset}=contract.monsterPlate;
  return {left:Math.trunc(Math.fround(x))+p[0]-pixelOffset,top:Math.trunc(Math.fround(y))+p[1]-pixelOffset,
    width:p[2]-p[0],height:p[3]-p[1],gaugeLeft:g[0]-p[0],gaugeTop:g[1]-p[1],gaugeWidth:g[2]-g[0],gaugeHeight:g[3]-g[1],
    // Native text receives the integer RECT, without the quad half-pixel shift.
    textLeft:g[0]-p[0]+pixelOffset,textTop:g[1]-p[1]+pixelOffset};
}

// 0x444310: map local Sector events onto PlayUI label indices 0..11.
export function combatLabelCode(event){
  if(!event)return null;
  if(Number.isInteger(event.labelCode)&&event.labelCode>=0&&event.labelCode<=11)return event.labelCode;
  switch(event.type){
    case 'battery-pickup':return 0;
    case 'col-pickup':
    case 'coin-pickup':return 1;
    case 'drop-pickup':
      return event.dropType===0?0:event.dropType===1?1:event.dropType===4?4:event.dropType===6?7:event.dropType===10?8:null;
    case 'counter-guard':return 2;
    case 'enemy-hit':return event.critical?3:null;
    case 'hp-pack':
    case 'hp-pickup':return 4;
    case 'player-evade':return 5;
    case 'field-gun-empty':return 6;
    case 'field-gun-fired':return event.ammo===0||event.remaining===0?6:null;
    case 'revival-pack':
    case 'rebirth-pickup':return 7;
    case 'ammo-pickup':return 8;
    case 'transform-received':return event.reason===3&&event.alternateModel===1?9:null;
    case 'guard-crush':return 10;
    case 'guard':return event.broken?10:null;
    default:return null;
  }
}

export class CombatLabelTimeline{
  constructor(contract){this.contract=contract;this.reset();}
  reset(){this.instances=[];this.lastEventId=0;}
  step(events,active=true,activeSlots=null,dt=1/SETTINGS.updatesPerSecond){
    const rawStep=dt*SETTINGS.updatesPerSecond;
    const step=Math.abs(rawStep-1)<1e-6?1:rawStep;
    this.instances=this.instances.filter(instance=>{
      instance.frame+=step;
      return instance.frame<this.contract.frames.length-1e-6&&active&&
        (activeSlots===null||instance.slot===undefined||activeSlots.has(instance.slot));
    });
    for(const event of events){
      if(event.eventId<=this.lastEventId)continue;
      this.lastEventId=event.eventId;
      const code=combatLabelCode(event);
      const slot=Number.isInteger(event.slot)?event.slot:null;
      if(active&&code!==null&&this.contract.labels?.[String(code)]&&
        (activeSlots===null||slot===null||activeSlots.has(slot))){
        this.instances.push({id:event.eventId,code,...(slot!==null?{slot}:{}),frame:0});
      }
    }
  }
}
// 0x5c1160: 200-step clockwise perimeter triangle fan starting at 12 o'clock.
export const ABILITY_SWEEP_STEPS=200;
export const ABILITY_SWEEP_COMPLETED_ALPHA=0x50/255;
export const ABILITY_SWEEP_REMAINING_ALPHA=0xbb/255;
export function abilityCooldownPerimeterPoint(step,width=30,height=30){
  const s=((Math.trunc(step)%ABILITY_SWEEP_STEPS)+ABILITY_SWEEP_STEPS)%ABILITY_SWEEP_STEPS;
  const cx=width/2;
  if(step===ABILITY_SWEEP_STEPS)return [cx,0];
  if(s<25)return [cx+(cx*s)/25,0];
  if(s<75)return [width,(height*(s-25))/50];
  if(s<125)return [width-(width*(s-75))/50,height];
  if(s<175)return [0,height-(height*(s-125))/50];
  return [(cx*(s-175))/25,0];
}
export function abilityCooldownSweepGeometry(percent,width=30,height=30){
  if(typeof percent!=='number'||!Number.isFinite(percent))return null;
  const pct=Math.max(0,Math.min(100,Math.trunc(percent)));
  const completedCutoff=pct*2;
  const center=[width/2,height/2];
  const triangles=[];
  for(let i=0;i<ABILITY_SWEEP_STEPS;i++){
    const a=abilityCooldownPerimeterPoint(i,width,height);
    const b=abilityCooldownPerimeterPoint(i+1,width,height);
    const completed=!(completedCutoff<i);
    triangles.push({points:[center,a,b],completed,alpha:completed?ABILITY_SWEEP_COMPLETED_ALPHA:ABILITY_SWEEP_REMAINING_ALPHA});
  }
  return {percent:pct,completedCutoff,triangles};
}
export function drawAbilityCooldownSweep(canvas,percent){
  if(!canvas)return false;
  const sweep=abilityCooldownSweepGeometry(percent,canvas.width||30,canvas.height||30);
  if(!sweep){canvas.hidden=true;return false;}
  canvas.hidden=false;
  const ctx=canvas.getContext?.('2d');
  if(!ctx)return true;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  for(const tri of sweep.triangles){
    ctx.fillStyle=`rgba(0,0,0,${tri.alpha})`;
    ctx.beginPath();
    ctx.moveTo(tri.points[0][0],tri.points[0][1]);
    ctx.lineTo(tri.points[1][0],tri.points[1][1]);
    ctx.lineTo(tri.points[2][0],tri.points[2][1]);
    ctx.closePath();
    ctx.fill();
  }
  return true;
}
// 5c1e00 and 274: passive, active and Sector-only (rule 2) mercenary slot 15.
// 0x5c1e00 draws equipped slot 12 at full opacity and overlays 0x5c1160 on cooldown.
export function sectorAbilityHud(equipment,activeSkillState=true,mercenaryActive=false,rule=2,mercenaryCooldownPercent=null){
  const activeCooldownPercent=typeof activeSkillState==='number'&&Number.isFinite(activeSkillState)?activeSkillState:(activeSkillState===false?0:null);
  const mercPercent=typeof mercenaryCooldownPercent==='number'&&Number.isFinite(mercenaryCooldownPercent)?mercenaryCooldownPercent:null;
  return [
    {id:equipment?.[11],rect:[70,55,100,85],opacity:1,cooldownPercent:null},
    {id:equipment?.[12],rect:[102,55,132,85],opacity:1,cooldownPercent:activeCooldownPercent},
    ...(rule===2?[{id:equipment?.[15],rect:[134,55,164,85],opacity:mercenaryActive?1:80/255,cooldownPercent:mercPercent}]:[]),
  ].filter(({id})=>id>0);
}
// 5d13e0: remaining mercenary summons count (3 - used) using ui_play_minidigit.dds at (175, 78).
export function sectorMercenaryCountLayout(contract,activations=0){
  if(!Number.isFinite(activations)||activations<0)throw Error('Invalid mercenary activation count');
  const cfg=contract.mercenaryHud,remaining=Math.max(0,cfg.maxSummons-Math.trunc(activations));
  const digits=String(remaining),width=cfg.digitRect[2]-cfg.digitRect[0],height=cfg.digitRect[3]-cfg.digitRect[1];
  const startX=Math.trunc(cfg.countCenter[0]-Math.fround(digits.length/2)*cfg.digitAdvance),cy=Math.trunc(cfg.countCenter[1]);
  return {remaining,asset:cfg.digitAsset,digits:[...digits].map((digit,i)=>({
    digit:Number(digit),left:startX+i*cfg.digitAdvance-cfg.pixelOffset,top:cy+cfg.digitRect[1]-cfg.pixelOffset,width,height,
    u0:Math.fround(Number(digit)*cfg.digitUVStep+cfg.digitUVOffset),u1:Math.fround((Number(digit)+1)*cfg.digitUVStep+cfg.digitUVOffset),
    v0:cfg.digitVRange[0],v1:cfg.digitVRange[1]}))};
}
// 609280 -> 5c40d0: fixed local mercenary HUD nameplate anchored at (210, 62).
export function sectorMercenaryHudPlate(contract,enemy){
  if(!enemy||enemy.id<128)return {visible:false};
  const health=monsterPlateState(contract,enemy);
  if(!health.visible)return {visible:false};
  const [ax,ay]=contract.mercenaryHud.plateAnchor;
  return {...health,rect:monsterPlateRect(contract,ax,ay)};
}

// 0x5b88f5 (SetRect(this+0x51c, 0x27e, 0xd, 0x313, 0x17)), string 436 ("'s Screen"), #ffffff.
export const SECTOR_SPECTATOR_TEXT_RECT=Object.freeze([638,13,787,23]);
export const SECTOR_SPECTATOR_SUFFIX="'s Screen";
export const SECTOR_SPECTATOR_COLOR='#ffffff';

// 5bb6f0 uses rect 8/sprite 9 (Battle), 9/10 (Sector), and 11/11 + 12/12 (Base);
// 5b8730 initializes [597,10,790,45] (193x35) and [639,32,780,36] (141x4).
export const NATIVE_SPECTATOR_CAM_HUD = Object.freeze({
  offAsset: 'ui_play_camoff.tga',
  offRect: Object.freeze([715, 57, 73, 52]),
  slotButtons: Object.freeze([
    Object.freeze({ asset: 'ui_play_camon_num1.tga', rect: Object.freeze([747, 84, 13, 12]) }),
    Object.freeze({ asset: 'ui_play_camon_num2.tga', rect: Object.freeze([761, 84, 13, 12]) }),
    Object.freeze({ asset: 'ui_play_camon_num3.tga', rect: Object.freeze([775, 84, 13, 12]) }),
    Object.freeze({ asset: 'ui_play_camon_num4.tga', rect: Object.freeze([747, 71, 13, 12]) }),
    Object.freeze({ asset: 'ui_play_camon_num5.tga', rect: Object.freeze([761, 71, 13, 12]) }),
    Object.freeze({ asset: 'ui_play_camon_num6.tga', rect: Object.freeze([775, 71, 13, 12]) }),
    Object.freeze({ asset: 'ui_play_camon_num7.tga', rect: Object.freeze([747, 58, 13, 12]) }),
    Object.freeze({ asset: 'ui_play_camon_num8.tga', rect: Object.freeze([761, 58, 13, 12]) }),
  ]),
});

export function nativeSpectatorCameraHud(rule, spectating, observedSlot) {
  if (!spectating || ![0, 1, 2, 3].includes(rule)) return null;
  const active = NATIVE_SPECTATOR_CAM_HUD.slotButtons[observedSlot] ?? null;
  return {
    offAsset: NATIVE_SPECTATOR_CAM_HUD.offAsset,
    offRect: NATIVE_SPECTATOR_CAM_HUD.offRect,
    activeAsset: active?.asset ?? null,
    activeRect: active?.rect ?? null,
  };
}

export function nativeBattleObserverHud(rule,spectating,options={}){
  if(rule===0||rule===1){
    return spectating?{asset:'ui_play_observer.tga',rect:[597,10,193,35]}:null;
  }
  if(rule===2){
    return spectating?{asset:'ui_play_observer2.tga',rect:[597,10,193,35]}:null;
  }
  if(rule===3){
    if(!spectating&&!options?.respawning)return null;
    const gaugeRatio=Math.max(0,Math.min(1,Number(options?.respawnRatio??0)||0));
    return {
      asset:'ui_play_observer3.tga',
      rect:[597,10,193,35],
      gaugeAsset:'ui_play_observer3_gauge.tga',
      gaugeRect:[639,32,141,4],
      gaugeRatio,
    };
  }
  return null;
}

// 5bb6f0 draws rect 0x39 (5b8730 +0x80c: [297,485,479,541]) with sprite 0x49
// (ui_play_base_merc_rush.dds) for command 1/3 or 0x4a (merc_defence) for 2.
export function nativeBaseCommandHud(rule,command){
  if(rule!==3||(command!==1&&command!==2&&command!==3))return null;
  const rush=command===1||command===3;
  return {asset:rush?'ui_play_base_merc_rush.dds':'ui_play_base_merc_defence.dds',
    url:rush?'/assets/ui/gameui--ui_play_base_merc_rush.png':'/assets/ui/gameui--ui_play_base_merc_defence.png',
    command,rect:[297,485,182,56]};
}


const spectatorDirections={
  ArrowLeft:['x',-1],ArrowRight:['x',1],ArrowUp:['z',1],ArrowDown:['z',-1],
};
const SPECTATOR_AXIS_BY_BINDING={left:['x',-1],right:['x',1],up:['z',1],down:['z',-1]};

function buildSpectatorDirectionMap(bindings=null){
  const map={...spectatorDirections};
  if(bindings&&typeof bindings==='object'){
    for(const [action,vec] of Object.entries(SPECTATOR_AXIS_BY_BINDING)){
      const code=bindings[action];
      if(typeof code==='string'&&code)map[code]=vec;
    }
  }
  return map;
}

export function isSpectatorCameraKey(code,bindings=null){
  if(code==='Space'||/^Digit[1-8]$/.test(code))return true;
  const map=buildSpectatorDirectionMap(bindings);
  return Object.hasOwn(map,code);
}

export function resolveSpectatorSlot({localSlot=0,observedSlot=localSlot,localDead=false,players=[],step=0,key,rule=null,localPosition=null,bindings=null}={}){
  if(!localDead||players.length<=1)return localSlot;
  const teamLocked=(rule===1||rule===3)&&localPosition!=null;
  const localTeam=teamLocked?(localPosition&1):null;
  const living=players.filter(player=>{
    if(player.slot===localSlot||player.dead||!(player.hp>0)||player.wsDisconnected)return false;
    if(teamLocked&&((player.position??0)&1)!==localTeam)return false;
    return true;
  });
  living.sort((a,b)=>a.slot-b.slot);
  if(living.length===0)return players.some(player=>player.slot===observedSlot&&!player.wsDisconnected&&(!teamLocked||((player.position??0)&1)===localTeam))?observedSlot:localSlot;
  if(typeof key==='string'&&/^Digit[1-8]$/.test(key)){
    const targetSlot=Number(key[5])-1;
    if(living.some(player=>player.slot===targetSlot))return targetSlot;
    return living.some(player=>player.slot===observedSlot)?observedSlot:living[0].slot;
  }
  const current=living.findIndex(player=>player.slot===observedSlot);
  if(current===-1)return living[0].slot;
  if(key==='Space')step=1;
  const dirMap=buildSpectatorDirectionMap(bindings);
  if(Object.hasOwn(dirMap,key)){
    const [axis,sign]=dirMap[key];
    const origin=living[current];
    let nearest=Infinity;
    let slot=observedSlot;
    for(const candidate of living){
      if((candidate[axis]-origin[axis])*sign<=100)continue;
      const distance=Math.hypot(candidate.x-origin.x,candidate.y-origin.y,candidate.z-origin.z);
      if(distance<nearest){nearest=distance;slot=candidate.slot;}
    }
    return slot;
  }
  if(step!==0&&living.length>1)return living[(current+(step>0?1:living.length-1))%living.length].slot;
  return observedSlot;
}

export function sectorSpectatorHudState({localSlot=0,observedSlot=localSlot,localDead=false,players=[]}={}){
  const observedPlayer=players.find(player=>player.slot===observedSlot)||null;
  const spectating=Boolean(localDead&&observedPlayer&&observedSlot!==localSlot);
  return {
    observedSlot:observedPlayer?observedPlayer.slot:localSlot,
    observedPlayer,
    spectating,
    text:spectating?`${observedPlayer.name}${SECTOR_SPECTATOR_SUFFIX}`:'',
    rect:SECTOR_SPECTATOR_TEXT_RECT,
    color:SECTOR_SPECTATOR_COLOR,
  };
}

export function resolveSectorAudioListener({localSlot=0,observedSlot=localSlot,localDead=false,players=[],remotePlayers=null,localPos=null}={}){
  const slot=observedSlot!==localSlot
    ?observedSlot
    :(localDead?resolveSpectatorSlot({localSlot,observedSlot,localDead,players}):localSlot);
  if(slot!==localSlot){
    const observed=players?.find?.(player=>player.slot===slot)??remotePlayers?.get?.(slot);
    if(observed&&Number.isFinite(observed.x)&&Number.isFinite(observed.y)&&Number.isFinite(observed.z)){
      return {x:observed.x,y:observed.y,z:observed.z};
    }
  }
  return localPos&&Number.isFinite(localPos.x)&&Number.isFinite(localPos.y)&&Number.isFinite(localPos.z)
    ?{x:localPos.x,y:localPos.y,z:localPos.z}
    :{x:0,y:0,z:0};
}

// 0x5d23c0: permanent bottom-left Field Pack HUD (Revival Pack 403010x / HP Pack 4030201..4030401)
// at (20,100) 40x40 + 3 ui_digit.tga glyphs at x=59/81/103, y=105 (red row 1 when <= 3).
export const FIELD_PACK_HUD_RECTS=Object.freeze({
  icon:[20,100,60,140],
  digits:[[59,105,32,32],[81,105,32,32],[103,105,32,32]],
});

export function nativeFieldPackHud(packId,count){
  if(!Number.isInteger(packId)||(Math.trunc(packId/10)!==403010&&(packId<4030201||packId>4030401)))return null;
  if(!Number.isFinite(count)||count<0)return null;
  const n=Math.max(0,Math.trunc(count))>>>0;
  return {
    itemId:packId,
    count:n,
    row:n<=3?1:0,
    digits:[Math.trunc(n/100)%10,Math.trunc(n/10)%10,n%10],
  };
}

export const NATIVE_WAIT_BOX_ASSET='ui_play_wait.tga';
export const NATIVE_WAIT_BOX_URL='/assets/ui/gameui--ui_play_wait.png';
export const NATIVE_WAIT_BOX_RECT=Object.freeze([160,250,480,102]);
export const NATIVE_WAIT_PLAYER_SLOTS=Object.freeze([
  Object.freeze([186,300]),Object.freeze([301,300]),Object.freeze([414,300]),Object.freeze([523,300]),
  Object.freeze([186,323]),Object.freeze([301,323]),Object.freeze([414,323]),Object.freeze([523,323]),
]);
export const NATIVE_WAIT_COLOR_LOADING='#808080';
export const NATIVE_WAIT_COLOR_LOADED='#ffffff';

// 0x5bb866..0x5bb88b + 0x57510c / 0x58e1b6 / 0x5ad457: loading wait box (480x102 at [160,250])
// with 8 player-name slots (#808080 while loading, #ffffff when loaded, black shadow at x-1,y+1).
// Drawn unconditionally while BattlePlay+0x17c == 1 (including solo matches) until 0x2f24 starts play.
export function nativeWaitingPlayersState(players=[],loadedSlots=[],{localSlot=0,localReady=false}={}){
  const loadedSet=loadedSlots instanceof Set?loadedSlots:new Set(loadedSlots||[]);
  const bySlot=new Map();
  for(const player of players||[]){
    if(!player||!Number.isInteger(player.slot)||player.slot<0||player.slot>=8||bySlot.has(player.slot))continue;
    bySlot.set(player.slot,player);
  }
  const slots=[];
  for(let slot=0;slot<8;slot++){
    const player=bySlot.get(slot);
    if(!player?.name)continue;
    const [x,y]=NATIVE_WAIT_PLAYER_SLOTS[slot];
    const loaded=Boolean((localReady&&slot===localSlot)||loadedSet.has(slot));
    slots.push({
      slot,
      name:String(player.name),
      x,
      y,
      loaded,
      color:loaded?NATIVE_WAIT_COLOR_LOADED:NATIVE_WAIT_COLOR_LOADING,
      shadow:[x-1,y+1,'#000000'],
    });
  }
  return {
    asset:NATIVE_WAIT_BOX_ASSET,
    url:NATIVE_WAIT_BOX_URL,
    rect:NATIVE_WAIT_BOX_RECT,
    visible:slots.length>0,
    slots,
  };
}

