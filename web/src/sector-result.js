import {ICON_CELL,itemIcon,itemIconAtlas} from './native-inventory-view.js';
import {NATIVE_LOBBY_BOT_TYPES} from './native-ui-layout.js';

// 5b4250 tries the coin head before the standard room equipment head.
// New staged characters can have zero in both slots.
export function sectorResultHeadIcon(roomPlayer,equipment,botType,items){
  const ids=[
    roomPlayer?.equipment?.[17]||equipment?.coin?.headCoin,
    roomPlayer?.equipment?.[0]||equipment?.parts?.head,
  ];
  for(const id of ids){
    const item=items.get(id),icon=itemIcon(item);
    if(icon)return {...icon,label:item.name};
  }
  const type=roomPlayer?.type??botType,bot=NATIVE_LOBBY_BOT_TYPES[type];
  if(!bot)return null;
  return {atlas:itemIconAtlas(1010000+type*100000),x:0,y:0,size:ICON_CELL,label:bot.name+' head'};
}

// CGameResult initialization and battle result draw, REA 1476/1477.
export const sectorResultLayout=Object.freeze({
  outcome:[245,16,544,135],
  table:[335,148,763,488],
  experience:[580,30,754,145],
  localRow:[335,212,763,242],
  // Result sprites use inclusive RECT edges in 416f60.
  placement:[353,219,377,235],
  head:[384,212,414,242],
  name:[415,212,510,242],
  levelUp:[284,217,335,236],
});

export function sectorResultTime(elapsedMs){
  const seconds=Math.floor(elapsedMs/1000);
  const minutes=String(Math.floor(seconds/60)%60).padStart(2,'0');
  return minutes+':'+String(seconds%60).padStart(2,'0');
}

export function sectorResultGlyphs(value,x,y,width,height,atlas){
  const digits=String(value&0xffff);
  const center=Math.trunc(x-(digits.length/2-.5)*(width-4));
  const left=center-Math.trunc(width/2),top=y-Math.trunc(height/2);
  return [...digits].map((digit,index)=>({
    digit:Number(digit),atlas,left:left+index*(width-4),top,width,height,
  }));
}

// Digit textures are centered and proportionally reduced only if a long value
// would exceed its column. The original digits and labels remain unmodified.
export function fitSectorResultGlyphs(value,centerX,centerY,width,height,atlas,maxWidth){
  const n=Number(value),digits=String(Number.isFinite(n)?Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.trunc(n))):0);
  const natural=width+(digits.length-1)*(width-4);
  const factor=Math.min(1,maxWidth/natural);
  const w=width*factor,h=height*factor,advance=(width-4)*factor;
  const left=centerX-(w+(digits.length-1)*advance)/2;
  return [...digits].map((digit,i)=>({digit:Number(digit),atlas,left:left+i*advance,top:centerY-h/2,width:w,height:h}));
}
export const SECTOR_RESULT_COLUMNS=Object.freeze([
  {key:'points',x:551,width:52,glyphWidth:12,glyphHeight:14,atlas:0},
  {key:'playerKills',x:609,width:53,glyphWidth:12,glyphHeight:14,atlas:0},
  {key:'mobKills',x:657,width:43,glyphWidth:12,glyphHeight:14,atlas:0},
  {key:'totalExp',x:720,width:64,glyphWidth:14,glyphHeight:17,atlas:1},
]);
// Centers measured from the visible label bounds in the installed result-table
// (y=148) and cashplus (y=30) images, not from the bottom of each text block.
export const SECTOR_RESULT_TOTALS=Object.freeze([
  {key:'gigas',x:499,y:165.5,width:82},
  {key:'baseExp',x:715,y:47.5,width:70},
  {key:'partyExp',x:715,y:86.5,width:70},
  {key:'coinExp',x:715,y:124.5,width:70},
  {key:'totalExp',x:715,y:165.5,width:70},
]);
export function sectorResultNumbers(result,rowIndex=0){
  const time=sectorResultTime(Math.max(0,Number(result.elapsedMs)||0));
  const fields=[
    ...SECTOR_RESULT_TOTALS.map(c=>[result[c.key],c.x,c.y,20,23,1,c.width]),
    ...[time[0],time[1],time[3],time[4]].map((digit,i)=>[Number(digit),[439,449,469,479][i],463,12,14,3,12]),
  ];
  return [...fields.flatMap(field=>fitSectorResultGlyphs(...field)),...sectorResultRowNumbers(result,rowIndex)];
}

// Center the complete scorecard. If an award preview is present its authored
// 800x600 panel already occupies the full logical viewport.
export function sectorResultPanelOffset(hasAwards=false){
  return hasAwards?[0,0]:[400-(245+763)/2,300-(16+488)/2];
}

// 0x5b6de0 (1431-sector-result-record.c): extract all 0..7 slots from 0x2f1f (250 bytes).
export function decodeSectorResultSlots(payload,players=[]){
  const view=payload instanceof DataView?payload:new DataView(payload.buffer,payload.byteOffset,payload.byteLength);
  if(view.byteLength<0xfa||view.getUint8(0)!==1)return [];
  const ordered=[...players]
    .filter(player=>Number.isInteger(player?.slot)&&player.slot>=0&&player.slot<=7)
    .sort((a,b)=>a.slot-b.slot);
  const rows=[];
  for(const player of ordered){
    const slot=player.slot;
    const baseExp=view.getUint16(0x76+slot*2,true);
    const partyExp=view.getUint16(0xda+slot*2,true);
    const coinExp=view.getUint16(0xea+slot*2,true);
    const rawPoints=view.getInt16(0x96+slot*2,true);
    const boosted=view.getUint8(0x5e+slot)!==0;
    const points=boosted?Math.trunc(rawPoints*1.5)&0xffff:view.getUint16(0x96+slot*2,true);
    rows.push({
      slot,
      name:player.name??'',
      type:player.type??1,
      equipment:player.equipment??null,
      guild:player.guild??0,
      position:player.position??0,
      points,
      secondaryScore:view.getInt16(0xa6+slot*2,true),
      playerKills:view.getUint16(0xb6+slot*2,true),
      mobKills:view.getUint16(0xc6+slot*2,true),
      baseExp,partyExp,coinExp,
      totalExp:(baseExp+partyExp+coinExp)&0xffff,
      level:view.getUint8(0x6e+slot),
      levelUp:view.getUint8(0x66+slot)!==0,
      boosted,
      dead:Boolean(player.dead),
    });
  }
  return sortSectorResultRows(rows);
}

// 0x5b4250 / 0x5b2cf0 -> 0x4a8a60(slot, equip, 1, row[+0x3b9] == 0):
// 0x2a (42) victory loop, 0x2b (43) defeat loop, 0x2c (44) param_4 == 2 loop.
export const RESULT_AWARD_ANIMATION_GROUPS=Object.freeze({win:42,lose:43,draw:44});

export function sectorResultAwardAnimationGroup(award,{outcome=null,rule=2,ownSlot=null,ownPosition=null}={}){
  const recipient=award?.recipient;
  if(!recipient)return RESULT_AWARD_ANIMATION_GROUPS.win;
  if(recipient.boosted===true)return RESULT_AWARD_ANIMATION_GROUPS.win;
  if(outcome==='clear'){
    if(rule===2)return RESULT_AWARD_ANIMATION_GROUPS.win;
    if(rule===1||rule===3){
      if(ownPosition!=null&&recipient.position!=null){
        return (recipient.position&1)===(ownPosition&1)
          ?RESULT_AWARD_ANIMATION_GROUPS.win:RESULT_AWARD_ANIMATION_GROUPS.lose;
      }
      return RESULT_AWARD_ANIMATION_GROUPS.win;
    }
    return (recipient.slot===ownSlot||award.primary)
      ?RESULT_AWARD_ANIMATION_GROUPS.win:RESULT_AWARD_ANIMATION_GROUPS.lose;
  }
  if(outcome==='die'){
    if(rule===2)return RESULT_AWARD_ANIMATION_GROUPS.lose;
    if(rule===1||rule===3){
      if(ownPosition!=null&&recipient.position!=null){
        return (recipient.position&1)!==(ownPosition&1)
          ?RESULT_AWARD_ANIMATION_GROUPS.win:RESULT_AWARD_ANIMATION_GROUPS.lose;
      }
      return RESULT_AWARD_ANIMATION_GROUPS.lose;
    }
    return (award.primary&&recipient.slot!==ownSlot)
      ?RESULT_AWARD_ANIMATION_GROUPS.win:RESULT_AWARD_ANIMATION_GROUPS.lose;
  }
  if(outcome==='timeout')return RESULT_AWARD_ANIMATION_GROUPS.lose;
  return recipient.boosted?RESULT_AWARD_ANIMATION_GROUPS.win:RESULT_AWARD_ANIMATION_GROUPS.lose;
}

// 5b4250: the +d6 Game MVP award belongs to the first points-sorted row.
export function sectorResultMvp(rows){return rows[0]??null;}

// +d8 is a separate award: second place (Acha) in Battle; strict maximum
// signed +a6 (Boss Killer in Sector / Base Destroyer in Base). It is not Game MVP score.
export function sectorResultSecondaryRecipient(rows,rule){
  if(rule===0||rule===1)return rows[1]??null;
  return rows.reduce((best,row)=>!best||((row.secondaryScore??0)<<16>>16)>((best.secondaryScore??0)<<16>>16)?row:best,null);
}

const SECTOR_RESULT_SECONDARY_TAGS={
  0:{sprite:'tag_acha',label:'Acha'},
  1:{sprite:'tag_acha',label:'Acha'},
  2:{sprite:'tag_bosskiller',label:'Boss Killer'},
  3:{sprite:'tag_basedest',label:'Base Destroyer'},
};

// Native RECTs from 5b1a70; texture & camera associations verified in 5b4250 assembly.
export function sectorResultAwards(rows,rule,mvpBonus=0,secondaryBonus=0,{showUnpaidBadges=false}={}){
  const secondaryTag=SECTOR_RESULT_SECONDARY_TAGS[rule];
  if(!secondaryTag)return [];
  const definitions=[
    {recipient:sectorResultMvp(rows),bonus:mvpBonus,sprite:'tag_gamemvp',label:'Game MVP',
      cameraPreset:8,previewSlot:1,projMode:1,primary:true,
      banner:[0,461,175,508],name:[13,491,164,501],stamp:[15,304,146,435],center:[79,398]},
    {recipient:sectorResultSecondaryRecipient(rows,rule),bonus:secondaryBonus,
      sprite:secondaryTag.sprite,label:secondaryTag.label,
      cameraPreset:9,previewSlot:2,projMode:2,primary:false,
      banner:[626,541,801,588],name:[643,571,794,581],stamp:[550,458,681,589],center:[614,552]},
  ];
  return definitions.filter(award=>{
    if(!award.recipient||!Number.isInteger(award.bonus))return false;
    if(award.bonus!==0)return true;
    if(!showUnpaidBadges||(rows?.length??0)<2)return false;
    return award.primary||rule===0||rule===1||((award.recipient.secondaryScore??0)<<16>>16)>0;
  });
}

export function sectorResultTeamMark(rule,position){
  return rule===1||rule===3?((position&1)?'mark_red':'mark_blue'):null;
}

// 0x5b62b0 (1479-sector-results-result-sort.c): strict descending sort by points (+0x3c2).
export function sortSectorResultRows(rows){
  const sorted=rows.map(row=>({...row}));
  for(let i=0;i<sorted.length-1;i++){
    for(let j=i+1;j<sorted.length;j++){
      if((sorted[i].points<<16>>16)<(sorted[j].points<<16>>16)){
        const tmp=sorted[i];sorted[i]=sorted[j];sorted[j]=tmp;
      }
    }
  }
  return sorted;
}

// 0x5b4250 / 0x5b1a70: per-row Y offsets at +30px (`0x1e`) for ranks 0..7.
export function sectorResultRowNumbers(row,rowIndex=0){
  const y=227+Math.max(0,Math.min(7,Math.trunc(rowIndex)||0))*30;
  return SECTOR_RESULT_COLUMNS.flatMap(c=>fitSectorResultGlyphs(row[c.key],c.x,y,c.glyphWidth,c.glyphHeight,c.atlas,c.width));
}
