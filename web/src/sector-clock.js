// 5c4ca0 uses frame count / 30 for the start gate. The render clock uses 33 ms.
export const SECTOR_OPENING_TICKS=100;
export const SECTOR_OPENING_MS=Math.trunc(SECTOR_OPENING_TICKS*1000/30);

export function createSectorCursorTimer(){
  // 412350 resets five one-second ticks when the horizontal position changes.
  let x,visibleUntil=0;
  return {
    reset(now){visibleUntil=now+5000;},
    move(nextX,now){
      if(nextX===x)return false;
      x=nextX;visibleUntil=now+5000;
      return true;
    },
    visible(now){return now<visibleUntil;},
  };
}

export const SECTOR_BLOCK_TIMER_RECTS=Object.freeze({
  frame:[361,17,69,24],
  digits:[[381,23,9,12],[391,23,9,12],[407,23,9,12],[417,23,9,12]],
});
// Native 5b8730 Rects 76-80 (used strictly in Game Mode 3 / Base Battle via 0x5d0b30; Sector Mode 2 strictly uses Rects 48-52 at Y=17 via 0x5c6b10)
export const SECTOR_BLOCK_TIMER_ALT_RECTS=Object.freeze({
  frame:[361,67,69,24],
  digits:[[381,73,9,12],[391,73,9,12],[407,73,9,12],[417,73,9,12]],
});
export function sectorBlockTimerRects(useAlt=false){
  return useAlt?SECTOR_BLOCK_TIMER_ALT_RECTS:SECTOR_BLOCK_TIMER_RECTS;
}
// Native 5c6b10 UV constant _DAT_009cc6ac = 0.1f (10 digit slots across 104px atlas)
export const SECTOR_BLOCK_TIMER_DIGIT_STEP_U=0.1;
export function sectorBlockTimerDigitUv(digit){
  const d=Math.max(0,Math.min(9,Math.trunc(digit)));
  return [d*SECTOR_BLOCK_TIMER_DIGIT_STEP_U,(d+1)*SECTOR_BLOCK_TIMER_DIGIT_STEP_U,0.0,1.0];
}

// Native 5b8730 Rects 26-30 (big match timer / warning countdown)
export const SECTOR_MATCH_TIMER_RECTS=Object.freeze({
  frame:[292,59,215,31],
  digits:[[389,59,30,31],[409,59,30,31],[439,59,30,31],[459,59,30,31]],
});
export const SECTOR_MATCH_TIMER_DEFAULT_WARNING_SECONDS=10;
export const SECTOR_MATCH_TIMER_DIGIT_STEP_U=0.1;

// Sector match-timer parameters from the map_planet.bin record (REA1632-1643).
// FUN_0042ec70 reads /script/map_planet.bin into the 0x141c-byte vector at
// 0xa94f10: column 0 -> +0, five strings, then columns 6..11 -> +0x1404,
// +0x1408, +0x140c, +0x1410, +0x1414, +0x1418. In mode 2 FUN_0057fe80 stores
// record(DAT_00a961d4)+0x1410 into DAT_00a96a20+0x184 (seconds). FUN_005c6060
// compares remaining seconds with record+0x1414. FUN_004b14a0 indexes the
// vector as begin + map*0x141c.
export function nativeSectorMatchTimerFields(mapRecord){
  const fields=mapRecord?.fields;
  if(!Array.isArray(fields))return null;
  const integer=value=>/^-?\d+$/.test(String(value).trim())?Number.parseInt(value,10):null;
  if(mapRecord?.mode===2&&fields.length>=8){
    const durationSeconds=integer(fields[6]),warningSeconds=integer(fields[7]);
    if(durationSeconds===null||warningSeconds===null)return null;
    return {durationSeconds,warningSeconds};
  }
  if(mapRecord?.mode===0){
    return {durationSeconds:300,warningSeconds:30};
  }
  if(fields.length<12)return null;
  const durationSeconds=integer(fields[9]),warningSeconds=integer(fields[10]);
  if(durationSeconds===null||warningSeconds===null)return null;
  return {durationSeconds,warningSeconds};
}

export function sectorMatchTimerDigitUv(digit,isWarning=false){
  const d=Math.max(0,Math.min(9,Math.trunc(digit)));
  return [d*SECTOR_MATCH_TIMER_DIGIT_STEP_U,(d+1)*SECTOR_MATCH_TIMER_DIGIT_STEP_U,isWarning?0.5:0.0,isWarning?1.0:0.5];
}

// Native 5c6060 match timer renderer: periodic minute reminder + final warning countdown
export function sectorMatchTimerState(durationSeconds,elapsedMs,warningThreshold=SECTOR_MATCH_TIMER_DEFAULT_WARNING_SECONDS){
  if(!(durationSeconds>0))return null;
  const remainingMs=Math.max(0,durationSeconds*1000-Math.max(0,elapsedMs));
  const subMs=remainingMs%1000;
  const remainingSec=Math.floor(remainingMs/1000);
  const isWarning=remainingSec<=warningThreshold;
  const minutes=Math.floor(remainingSec/60);
  const seconds=remainingSec%60;
  const digits=[
    Math.floor(minutes/10),
    minutes%10,
    Math.floor(seconds/10),
    seconds%10,
  ];

  let alpha=255;
  let visible=true;

  if(remainingSec>warningThreshold){
    // Minute notification: only displays during seconds 50..60 of each minute
    const secInMin=seconds===0?60:seconds;
    if(secInMin<50){
      visible=false;
    }else if(secInMin===60){
      alpha=255-Math.floor((subMs*255)/1000); // fade out at minute boundary
    }else if(secInMin===50){
      alpha=Math.floor((subMs*255)/1000);     // fade in at second 50
    }
  }else if(remainingSec===warningThreshold){
    alpha=255-Math.floor((subMs*255)/1000);   // blend transition into warning
  }

  return {
    visible:visible&&alpha>0,
    remainingSec,
    isWarning,
    digits,
    alpha:visible?Math.min(255,Math.max(0,alpha)):0,
    frameAsset:isWarning?'ui_play_timer2.tga':'ui_play_timer1.tga',
  };
}

export function sectorOpeningFrame(opening,elapsedMs,tickMs){
  if(elapsedMs<0||elapsedMs>=SECTOR_OPENING_MS)return null;
  return opening.frames[Math.floor(elapsedMs/tickMs)]??null;
}

// 5c6b10 is a HUD reader. A script value of zero disables the display.
export function sectorBlockTime(seconds,elapsedMs){
  if(!(seconds>0))return null;
  const remaining=Math.floor(Math.max(0,seconds*1000-Math.max(0,elapsedMs))/1000);
  const minutes=Math.floor(remaining/60);
  return [Math.floor(minutes/10),minutes%10,Math.floor(remaining%60/10),remaining%10];
}

// 5d0b30 renders Base Mode elapsed match time MM:SS using alt clock rects (Y=67).
export function baseElapsedTimeDigits(elapsedMs){
  const totalSec=Math.floor(Math.max(0,Number(elapsedMs)||0)/1000);
  const mm=Math.floor(totalSec/60)%100;
  const ss=totalSec%60;
  return [Math.floor(mm/10),mm%10,Math.floor(ss/10),ss%10];
}

// 5b8730 +0x7dc/+0x7ec/+0x7fc (277..501, 553..585; gauges 329..489).
export const BASE_STATUS_HUD_RECTS=Object.freeze({
  frame:Object.freeze([277,553,224,32]),
  team1Gauge:Object.freeze([329,560,160,8]),
  team2Gauge:Object.freeze([329,570,160,8]),
});

function averageBaseHealth(bases,team){
  let hpSum=0,maxSum=0,count=0;
  for(const base of bases??[]){
    if(base?.team!==team)continue;
    hpSum+=Number(base.hp??0);
    maxSum+=Math.max(0,Number(base.maxHp??0));
    count++;
  }
  if(!count)return {avgHp:0,avgMaxHp:0,ratio:0};
  const avgHp=Math.max(0,hpSum/count);
  const avgMaxHp=maxSum/count;
  const ratio=avgMaxHp>0?Math.max(0,Math.min(1,avgHp/avgMaxHp)):0;
  return {avgHp,avgMaxHp,ratio};
}

// 5c83f0: compact bottom Base HP frame (Team 1 rbase, Team 2 bbase).
export function baseStatusHudState(bases=[]){
  const t1=averageBaseHealth(bases,1);
  const t2=averageBaseHealth(bases,2);
  return {
    frameRect:BASE_STATUS_HUD_RECTS.frame,
    frameAsset:'ui_play_base_status.dds',
    team1:{rect:BASE_STATUS_HUD_RECTS.team1Gauge,asset:'ui_play_base_status_rbase.dds',...t1},
    team2:{rect:BASE_STATUS_HUD_RECTS.team2Gauge,asset:'ui_play_base_status_bbase.dds',...t2},
  };
}

// 279-native-hud-draw.c:155-174: DAT_00a94ec4==0 (active player) shows standard HUD +
// compact bottom Base bar + command badge; DAT_00a94ec4!=0 (observer/broadcast) hides
// standard HUD and shows top dual Base HP bars + Tab-cycled roster cards (zero overlap).
export function baseHudVisibilityState({rule=2,broadcastMode=false,tabMode=0}={}){
  if(rule!==3){
    return {
      showMainHud:true,
      showBaseTopBars:false,
      showBaseRoster:false,
      showBaseCompactStatus:false,
      showBaseCommand:false,
      showBaseWarning:false,
      rosterTabMode:2,
    };
  }
  if(!broadcastMode){
    return {
      showMainHud:true,
      showBaseTopBars:false,
      showBaseRoster:false,
      showBaseCompactStatus:true,
      showBaseCommand:true,
      showBaseWarning:true,
      rosterTabMode:2,
    };
  }
  const normalized=((Number(tabMode)||0)%3+3)%3;
  return {
    showMainHud:false,
    showBaseTopBars:true,
    showBaseRoster:normalized!==2,
    showBaseCompactStatus:false,
    showBaseCommand:false,
    showBaseWarning:false,
    rosterTabMode:normalized,
  };
}

// 5b8730 +0x85c [329,93,476,176] and 5c8ce0 (0..14 tick alpha ramp).
export const BASE_WARNING_RECT=Object.freeze([329,93,147,83]);

export function baseAttackWarningState(tick){
  if(!Number.isFinite(tick)||tick<0||tick>14){
    return {visible:false,alpha:0,rect:BASE_WARNING_RECT,asset:'ui_play_base_basewarning.dds'};
  }
  const factor=tick<5?tick*0.25:tick<10?1.0:(4-(tick-10))*0.25;
  const alpha=Math.max(0,Math.min(1,factor));
  return {visible:alpha>0,alpha,rect:BASE_WARNING_RECT,asset:'ui_play_base_basewarning.dds'};
}

// 5ca5a0: Base HP ratio steps team max-HP clamp down through 1.0, 0.8, 0.6, 0.4.
export function baseHpMaxMultiplier(baseRatio){
  if(!(baseRatio>0.4))return 0.4;
  if(!(baseRatio>0.6))return 0.6;
  if(!(baseRatio>0.8))return 0.8;
  return 1.0;
}

// 0x576460 (PE bytes at 0x175df3): 1 Hz passive Base NPC heal.
// Uses p_monai.bin col 8 (0x73110) / 1000.0 * maxHp, capped by teamBaseHpScale when col 10 == 0.
export const BASE_HEAL_BLOCKED_GROUPS=Object.freeze([15,16,17,18,19,20,21,22,30,31,32,33,34,35]);
export function nativeBaseNpcHealStep({definition,hp=0,maxHp=0,group=0,teamHpScale=1}={}){
  const curHp=Math.trunc(Number(hp)||0);
  const fullHp=Math.trunc(Number(maxHp)||0);
  if(curHp<=0||fullHp<=0||BASE_HEAL_BLOCKED_GROUPS.includes(group))return {heal:0,nextHp:curHp,capHp:fullHp};
  const fields=definition?.fields??[];
  const healPermille=Number(fields[8]??0);
  if(!(healPermille>0))return {heal:0,nextHp:curHp,capHp:fullHp};
  const uncapped=Number(fields[10]??0)!==0;
  const capHp=uncapped?fullHp:Math.trunc(fullHp*Math.max(0,Number(teamHpScale)||1));
  if(curHp>=capHp)return {heal:0,nextHp:curHp,capHp};
  const rawHeal=Math.trunc((healPermille/1000)*fullHp);
  const heal=rawHeal>0?Math.min(rawHeal,capHp-curHp):0;
  return {heal,nextHp:curHp+heal,capHp};
}

// 5c91b0 + 5ca5a0: world Rush/Defence command callouts above players/NPCs (0..64 ticks, Y+140).
export function baseCommandCalloutState(tick,command,isPlayer=true){
  const asset=isPlayer
    ?(command===2?'ui_play_base_comdefence_com.dds':'ui_play_base_comrush_com.dds')
    :(command===2?'ui_play_base_comdefence_rep.dds':'ui_play_base_comrush_rep.dds');
  const baseRect=isPlayer?[-26,-18,25,17]:[-22,-16,21,15];
  if(!Number.isFinite(tick)||tick<0||tick>64){
    return {visible:false,scale:0,alpha:0,asset,baseRect,yOffset:140.0};
  }
  const scale=tick<6?tick*0.2
    :tick<10?(9-tick)*0.05+1.0
    :tick<55?1.0
    :tick<59?(tick-55)*0.05+1.0
    :(64-tick)*0.2;
  const alpha=tick<10?1.0:Math.max(0,Math.min(1,(64-tick)*0.018));
  return {visible:scale>0&&alpha>0,scale,alpha,asset,baseRect,yOffset:140.0};
}

// 5c7390: world respawn bar (5b8730 +0x7cc [-30,-3,29,2], ui_play_gauge_respawn.dds).
export function baseWorldRespawnGaugeState(elapsedMs,totalMs){
  const ratio=totalMs>0?Math.max(0,Math.min(1,elapsedMs/totalMs)):0;
  const fillV=ratio<=0.33?[0.5,0.75]:ratio<=0.66?[0.25,0.5]:[0.0,0.25];
  return {
    asset:'ui_play_gauge_respawn.dds',
    rect:[-30,-3,29,2],
    width:59,
    height:5,
    ratio,
    bgV:[0.75,1.0],
    fillV,
    fillWidth:59*ratio,
  };
}

// 5d0140: remaining revival lives digits (5b8730 +0x92c [-6,-6,5,5], stride 12, ui_play_minidigit.dds).
export function baseRemainingLivesDigits(remainingLives,screenX,screenY){
  const remaining=Math.max(0,Math.trunc(Number(remainingLives)||0));
  const str=String(remaining);
  const startX=Math.trunc(screenX-(str.length/2)*12);
  const top=Math.trunc(screenY)-6;
  return {
    asset:'ui_play_minidigit.dds',
    remaining,
    digits:[...str].map((ch,i)=>{
      const digit=Number(ch);
      return {
        digit,
        left:startX+i*12,
        top,
        width:11,
        height:11,
        u0:digit*0.1,
        u1:(digit+1)*0.1,
        v0:0,
        v1:0.5,
      };
    }),
  };
}

// 42f180 -> +0x140c..+0x141c in map_base.bin records (fields 8..12).
export function nativeBaseMapRespawnFields(mapRecord){
  const fields=mapRecord?.fields;
  return {
    playerRespawnBase:Math.max(0,Math.trunc(Number(fields?.[8])||0)),
    playerRespawnStep:Math.max(0,Math.trunc(Number(fields?.[9])||0)),
    npcRespawnBase:Math.max(0,Math.trunc(Number(fields?.[10])||0)),
    npcRespawnStep:Math.max(0,Math.trunc(Number(fields?.[11])||0)),
    revivalLimit:Math.max(0,Math.trunc(Number(fields?.[12])||0)),
  };
}

function baseTopDigits(avgHp,centerX){
  const text=String(Math.trunc(Math.max(0,avgHp)));
  const startX=Math.trunc(centerX-(text.length/2-0.5)*11);
  return [...text].map((ch,i)=>{
    const digit=Number(ch);
    return {digit,left:startX+i*11,top:12,width:15,height:15,u0:digit*0.1,u1:(digit+1)*0.1,v0:0,v1:0.5};
  });
}

// 5cac50 + 4c6970 (+0xffc20): Team 1=rbase, Team 2=bbase, swapping sides when slot 0 is Team 2.
export function baseTopHealthHudState(bases=[],swapSides=false){
  const leftTeam=swapSides?2:1,rightTeam=swapSides?1:2;
  const leftColor=leftTeam===1?'r':'b',rightColor=rightTeam===1?'r':'b';
  const leftStats=averageBaseHealth(bases,leftTeam);
  const rightStats=averageBaseHealth(bases,rightTeam);
  return {
    swapSides:Boolean(swapSides),
    left:{
      team:leftTeam,direction:'ltr',
      frameAsset:`ui_play_base_left${leftColor}base_frame.dds`,frameRect:[4,4,371,31],
      gaugeAsset:`ui_play_base_left${leftColor}base_gauge.dds`,gaugeRect:[48,13,299,15],
      digitsAsset:'ui_play_minidigit.dds',digits:baseTopDigits(leftStats.avgHp,73.0),
      ...leftStats,
    },
    right:{
      team:rightTeam,direction:'rtl',
      frameAsset:`ui_play_base_right${rightColor}base_frame.dds`,frameRect:[424,4,371,31],
      gaugeAsset:`ui_play_base_right${rightColor}base_gauge.dds`,gaugeRect:[456,13,299,15],
      digitsAsset:'ui_play_minidigit.dds',digits:baseTopDigits(rightStats.avgHp,715.0),
      ...rightStats,
    },
  };
}

// 5cc500 + 448e60: 3-state Tab roster card origins (0=bottom, 1=edges, 2=hidden); Team 2 cards 0..3, Team 1 cards 4..7.
export const BASE_ROSTER_CARD_ORIGINS=Object.freeze({
  0:Object.freeze([[4,535],[95,535],[186,535],[276,535],[707,535],[617,535],[527,535],[437,535]].map(p=>Object.freeze(p))),
  1:Object.freeze([[4,39],[4,104],[4,169],[4,234],[707,39],[707,104],[707,169],[707,234]].map(p=>Object.freeze(p))),
});

export function baseRosterCardsState(players=[],tabMode=0){
  const mode=((Number(tabMode)||0)%3+3)%3;
  if(mode===2)return [];
  const origins=BASE_ROSTER_CARD_ORIGINS[mode];
  const sorted=[...players].filter(Boolean).sort((a,b)=>(a.slot??0)-(b.slot??0));
  let team2Next=0,team1Next=4;
  const cards=[];
  for(const player of sorted){
    const team=player.team===1||player.team===2?player.team:((player.position??0)&1?2:1);
    const cardIndex=team===2?team2Next++:team1Next++;
    if((team===2&&cardIndex>=4)||(team===1&&cardIndex>=8))continue;
    const [ox,oy]=origins[cardIndex];
    const dead=Boolean(player.dead||(player.hp??0)<=0);
    const maxHp=Math.max(0,Number(player.maxHp??0));
    const hpRatio=maxHp>0?Math.max(0,Math.min(1,Number(player.hp??0)/maxHp)):0;
    const gaugeRatio=dead?Math.max(0,Math.min(1,Number(player.respawnRatio??0))):hpRatio;
    const isRed=team===1;
    cards.push({
      slot:player.slot??0,
      team,
      cardIndex,
      origin:[ox,oy],
      frameAsset:isRed?'ui_play_base_users_red_frame.dds':'ui_play_base_users_blue_frame.dds',
      frameRect:[ox,oy,91,63],
      name:String(player.name??''),
      nameRect:[ox+7,oy+5,74,10],
      dead,
      gaugeAsset:dead?'ui_play_base_users_diedgauge.dds':(isRed?'ui_play_base_users_red_gauge.dds':'ui_play_base_users_blue_gauge.dds'),
      gaugeRect:[ox+7,oy+20,74,6],
      gaugeRatio,
      commandAsset:player.command===2?'ui_play_base_users_defence.dds':'ui_play_base_users_rush.dds',
      commandRect:[ox+32,oy+36,27,15],
      merc1Rect:[ox+7,oy+32,23,23],
      merc2Rect:[ox+58,oy+32,23,23],
      merc1Dead:Boolean(player.merc1Dead),
      merc2Dead:Boolean(player.merc2Dead),
      mercDiedAsset:'ui_play_base_users_diedmerc.dds',
    });
  }
  const cardsRet = cards;
  return cardsRet;
}

// 0x5b8a88..0x5b8aa1 (`SetRect` 0x264,0x38,0x31a,0x72), 0x5bc1e2 (`0xfa` = 250ms blink), 0x4c6460, 0x5bc2e7..0x5bc4da.
export const SECTOR_GO_ARROW_RECT=Object.freeze([612,56,183,59]);
export const SECTOR_GO_BLINK_MS=250;

export function sectorGoArrowDirection(playerX,playerZ,bounds){
  if(!bounds||![playerX,playerZ,bounds.xMin,bounds.xMax,bounds.zMin,bounds.zMax].every(Number.isFinite))return -1;
  const tx=(bounds.xMin+bounds.xMax)/2;
  const tz=(bounds.zMin+bounds.zMax)/2;
  const dx=tx-playerX,dz=tz-playerZ;
  let best=-Infinity,dir=0;
  for(let k=0;k<8;k++){
    const angle=k*Math.PI/4;
    const vx=Math.cos(angle),vz=-Math.sin(angle);
    const dot=vx*dx+vz*dz;
    if(dot>=best){best=dot;dir=k;}
  }
  return dir;
}

export function sectorGoArrowState({rule=2,bounds=null,x=0,z=0,elapsedMs=0,active=true}={}){
  if(rule!==2||!active||!bounds||![x,z,bounds.xMin,bounds.xMax,bounds.zMin,bounds.zMax].every(Number.isFinite)){
    return {outside:false,visible:false,direction:-1,asset:null,rect:SECTOR_GO_ARROW_RECT};
  }
  const outside=x<bounds.xMin||x>bounds.xMax||z<bounds.zMin||z>bounds.zMax;
  if(!outside){
    return {outside:false,visible:false,direction:-1,asset:null,rect:SECTOR_GO_ARROW_RECT};
  }
  const direction=sectorGoArrowDirection(x,z,bounds);
  const visible=Math.floor(Math.max(0,elapsedMs)/SECTOR_GO_BLINK_MS)%2===0;
  return {outside:true,visible,direction,asset:`ui_play_text_go${direction}.tga`,rect:SECTOR_GO_ARROW_RECT};
}
