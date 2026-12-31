// FUN_005f1330 NPC draw styles from p_monai.bin columns 57 (+0x73234) and 69
// (+0x73264), traced in 0x5f159e-0x5f20a8 (REA1699 and the local disassembly in
// research/gear-attachment-findings.md#npc-draw-styles).
//
// - +0x71294 (death reply 5e73a0, byte 0 == 1): ALPHABLEND on, TFACTOR
//   0x80ffffff, ALPHAOP SELECTARG1 with ALPHAARG1 TFACTOR, so alpha is 0x80.
// - Column 69 (both column-57 branches):
//   1: COLORARG1 = TEXTURE|COMPLEMENT (inverted texel; the column-57 == 3
//      branch also sets COLOROP MODULATE, which is the default in the other).
//   2: blink. now - clock <= 1000 ms: TFACTOR 0x000f0fff, COLOROP ADDSMOOTH
//      (ARG1 TEXTURE, ARG2 TFACTOR). Over 2000 ms the clock takes now. The
//      clock is the shared manager field +0xf77c8 (timeGetTime).
//   3: COLOROP MODULATE with ARG2 TFACTOR: 0xa060a0 when column 57 != 3 and
//      0xffa0a0 when column 57 == 3.
// - Column 57 == 3 adds a height fade while the NPC is below the local player
//   (npc +0x2a4 < player +0x87c): a = 0xff - min(0xff, ftol(dy) / 3), ALPHABLEND
//   SRCALPHA/INVSRCALPHA, ALPHAOP MODULATE with ALPHAARG2 TFACTOR.
export const NPC_BLINK_ON_MS=1000,NPC_BLINK_PERIOD_MS=2000;
export const NPC_STYLE_TFACTOR=Object.freeze({blink:0x0f0fff,modulate:0xa060a0,modulateFade:0xffa0a0,deathAlpha:0x80});

export function npcStyleColumns(definition){
  const fields=definition?.fields??[];
  const value=index=>{const n=Number.parseInt(fields[index],10);return Number.isFinite(n)?n:0;};
  return {column57:value(57),column69:value(69)};
}
export function npcStyleActive(definition){const {column57,column69}=npcStyleColumns(definition);return column57===3||column69!==0;}

function rgb(color){return [((color>>>16)&255)/255,((color>>>8)&255)/255,(color&255)/255];}

// clock: {value} shared like +0xf77c8 (unsigned timeGetTime). Returns the draw
// state: mode 'texture' | 'invert' | 'addsmooth' | 'modulate', color [r,g,b]
// for the TFACTOR modes, and alpha in 0..1.
export function nativeNpcDrawStyle({definition,deathReply=false,npcY=0,playerY=0,now=0,clock={value:0}}){
  const {column57,column69}=npcStyleColumns(definition);
  const out={mode:'texture',color:null,alpha:1,fade:false};
  if(deathReply)out.alpha=NPC_STYLE_TFACTOR.deathAlpha/255;
  if(column69===1)out.mode='invert';
  else if(column69===2){
    const elapsed=(Math.trunc(now)-clock.value)>>>0;
    if(elapsed<=NPC_BLINK_ON_MS){out.mode='addsmooth';out.color=rgb(NPC_STYLE_TFACTOR.blink);}
    else if(elapsed>NPC_BLINK_PERIOD_MS)clock.value=Math.trunc(now)>>>0;
  }else if(column69===3){out.mode='modulate';out.color=rgb(column57===3?NPC_STYLE_TFACTOR.modulateFade:NPC_STYLE_TFACTOR.modulate);}
  if(column57===3&&!deathReply&&npcY<playerY){
    const step=Math.min(0xff,Math.trunc(Math.trunc(playerY-npcY)/3));
    out.alpha=(0xff-step)/255;out.fade=true;
  }
  return out;
}

const MODE_ID={texture:0,addsmooth:1,invert:2,modulate:3};
// Writes a draw state to the uniforms installed by applyNativeActorLighting.
export function setNativeNpcStyle(material,style){
  const u=material?.userData;if(!u?.nativeStyle)return;
  u.nativeStyle.value=MODE_ID[style.mode]??0;
  if(style.color)u.nativeStyleColor.value=style.color;
  u.nativeAlpha.value=style.alpha;
  const blended=style.alpha<1||u.nativeBaseTransparent;
  if(material.transparent!==blended){
    material.transparent=blended;
    // Opaque actor materials use NoBlending; the fade turns SRCALPHA/INVSRCALPHA on.
    material.blending=style.alpha<1&&!u.nativeBaseTransparent?1:u.nativeBaseBlending;
    material.needsUpdate=true;
  }
}

// Block VIP list (dungeon "vip", 4c5290 -> +0x722e0, 60eaee -> NPC +0xd14).
// The flag has three native readers:
// - 573420 (received skill-object strike, packet action 0x11): the new life is
//   hp - maxHp/4 for a VIP NPC and hp - maxHp/2 otherwise (signed division).
// - 569140 / 5df370 (received passives, room rule 2): a VIP NPC skips the
//   +0xa20 reset that clears the 0x88/0x90 AI dwords at +0x2c0.
// - 5e77b0 mirrors 573420 for the remote branch.
// The solo Sector never receives those packets; the flag is kept per NPC.
export function nativeVipLifeStrike(enemy){
  const divisor=enemy?.vip?4:2,max=Math.trunc(enemy?.maxHp??0);
  return Math.trunc(enemy?.hp??0)-Math.trunc(max/divisor);
}
