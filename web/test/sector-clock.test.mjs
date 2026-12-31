import test from 'node:test';
import assert from 'node:assert/strict';
import fs, {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {
  SECTOR_OPENING_TICKS,
  SECTOR_OPENING_MS,
  createSectorCursorTimer,
  SECTOR_BLOCK_TIMER_RECTS,
  SECTOR_BLOCK_TIMER_ALT_RECTS,
  SECTOR_BLOCK_TIMER_DIGIT_STEP_U,
  sectorBlockTimerRects,
  sectorBlockTimerDigitUv,
  sectorOpeningFrame,
  sectorBlockTime,
  SECTOR_MATCH_TIMER_RECTS,
  SECTOR_MATCH_TIMER_DEFAULT_WARNING_SECONDS,
  SECTOR_MATCH_TIMER_DIGIT_STEP_U,
  sectorMatchTimerDigitUv,
  sectorMatchTimerState,
  nativeSectorMatchTimerFields
} from '../src/sector-clock.js';
import {SETTINGS} from '../src/sector-simulation.js';

const read=path=>readFileSync(new URL(path,import.meta.url));
const ui=JSON.parse(read('../assets/ui/sector-ui.json'));

test('Training Camp can import the Sector renderer and its timer dependencies',async()=>{
  const {createSector}=await import('../src/sector.js');
  assert.equal(typeof createSector,'function');
});

test('Sector cursor expires after five seconds and horizontal motion restores it',()=>{
  const timer=createSectorCursorTimer();
  timer.reset(100);
  assert.equal(timer.move(20,100),true);
  assert.equal(timer.move(20,5099),false,'vertical motion leaves the native X coordinate unchanged');
  assert.equal(timer.visible(5099),true);
  assert.equal(timer.visible(5100),false);
  assert.equal(timer.move(21,5101),true);
  assert.equal(timer.visible(5101),true);
  assert.equal(timer.visible(10101),false);
  timer.reset(10200);
  assert.equal(timer.visible(10200),true);
  assert.equal(timer.visible(15200),false);
});

test('the Sector opening uses the exact 100 authored frames at native render cadence',()=>{
  const opening=JSON.parse(read('../../assets/meshes/sector-opening.json'));
  const scriptUrl=new URL('../../Bots/'+opening.source,import.meta.url);
  if(fs.existsSync(scriptUrl)){
    const script=read('../../Bots/'+opening.source);
    const [count,...frames]=script.toString().trim().split(/\s+/);
    assert.equal(opening.sha256,createHash('sha256').update(script).digest('hex'));
    assert.equal(SECTOR_OPENING_TICKS,Number(count));
    assert.deepEqual(opening.frames,frames);
  }
  const frames=opening.frames;
  for(const name of new Set(frames)){
    const image=ui[name];
    if(fs.existsSync(new URL('../../Bots/'+image.source,import.meta.url))){
      assert.equal(image.sha256,createHash('sha256').update(read('../../Bots/'+image.source)).digest('hex'));
    }
    assert.equal(read('..'+image.url).readUInt32BE(16),image.width);
  }
  const frame=ms=>sectorOpeningFrame(opening,ms,SETTINGS.tickMs);
  assert.equal(SECTOR_OPENING_MS,3333);
  assert.equal(frame(-1),null);
  assert.equal(frame(0),frames[0]);
  assert.equal(frame(32),frames[0]);
  assert.equal(frame(33),frames[1]);
  assert.equal(frame(3299),frames[99]);
  assert.equal(frame(3300),null);
  assert.equal(frame(3332),null);
  assert.equal(frame(3333),null);
});

test('the native block clock truncates to whole seconds and Training Camp disables it',()=>{
  const sector=JSON.parse(read('../../assets/meshes/sector-0.json'));
  assert.deepEqual(sector.dungeon.blocks.map(block=>block.countdown),[0,0,0,0]);
  assert.deepEqual(sector.dungeon.blocks.map(block=>sectorBlockTime(block.countdown,0)),[null,null,null,null]);
  assert.deepEqual(sectorBlockTime(754,0),[1,2,3,4]);
  assert.deepEqual(sectorBlockTime(60,1),[0,0,5,9]);
  assert.deepEqual(sectorBlockTime(60,59000),[0,0,0,1]);
  assert.deepEqual(sectorBlockTime(60,59001),[0,0,0,0]);
  assert.deepEqual(sectorBlockTime(60,61000),[0,0,0,0]);
  for(const [name,width,height] of [['frame',69,25],['font',104,14]]){
    const entry=ui[`ui_play_minitimer_${name}.tga`];
    if(fs.existsSync(new URL('../../Bots/'+entry.source,import.meta.url))){
      assert.equal(entry.sha256,createHash('sha256').update(read('../../Bots/'+entry.source)).digest('hex'));
    }
    assert.deepEqual([entry.width,entry.height],[width,height]);
  }
});

test('native Sector level timer layout rects, font UV slicing, and countdown formatting match 5b8730 and 5c6b10',()=>{
  // Native 5b8730 Rects 48-52
  assert.deepEqual(SECTOR_BLOCK_TIMER_RECTS.frame,[361,17,69,24]);
  assert.deepEqual(SECTOR_BLOCK_TIMER_RECTS.digits,[
    [381,23,9,12],
    [391,23,9,12],
    [407,23,9,12],
    [417,23,9,12],
  ]);
  // 7px gap between digit 1 (right edge 400) and digit 2 (left edge 407) holds colon baked into frame
  assert.equal(SECTOR_BLOCK_TIMER_RECTS.digits[2][0]-(SECTOR_BLOCK_TIMER_RECTS.digits[1][0]+SECTOR_BLOCK_TIMER_RECTS.digits[1][2]),7);

  // Native 5b8730 Rects 76-80 (shifted down to Y=67 for top-banner clearance)
  assert.deepEqual(SECTOR_BLOCK_TIMER_ALT_RECTS.frame,[361,67,69,24]);
  assert.deepEqual(SECTOR_BLOCK_TIMER_ALT_RECTS.digits,[
    [381,73,9,12],
    [391,73,9,12],
    [407,73,9,12],
    [417,73,9,12],
  ]);

  // Native 5c6b10 UV constant _DAT_009cc6ac = 0.1f (10 digit slots across 104px atlas)
  assert.equal(SECTOR_BLOCK_TIMER_DIGIT_STEP_U,0.1);
  for(let digit=0;digit<=9;digit++){
    const [u0,u1,v0,v1]=sectorBlockTimerDigitUv(digit);
    assert.equal(Number(u0.toFixed(4)),Number((digit*0.1).toFixed(4)));
    assert.equal(Number(u1.toFixed(4)),Number(((digit+1)*0.1).toFixed(4)));
    assert.equal(v0,0.0);
    assert.equal(v1,1.0);
  }
  // Out of range clamping
  assert.deepEqual(sectorBlockTimerDigitUv(-5),[0.0,0.1,0.0,1.0]);
  assert.deepEqual(sectorBlockTimerDigitUv(99),[0.9,1.0,0.0,1.0]);

  // Zero countdown disables display (native 5c6b10 null check on 593fe0 stage limit)
  assert.equal(sectorBlockTime(0,0),null);
  assert.equal(sectorBlockTime(-10,0),null);

  // Positive countdown formats MM:SS into 4 digits [M10, M1, S10, S1]
  assert.deepEqual(sectorBlockTime(180,0),[0,3,0,0]);     // 3:00
  assert.deepEqual(sectorBlockTime(180,65000),[0,1,5,5]); // 1:55 remaining
  assert.deepEqual(sectorBlockTime(180,179999),[0,0,0,0]); // 0:00 clamp
  assert.deepEqual(sectorBlockTime(180,200000),[0,0,0,0]); // post-expiration clamp
});

test('sectorBlockTimerRects exposes Mode 2 standard (0x5c6b10) and Mode 3 alternate (0x5d0b30) layouts',()=>{
  assert.equal(sectorBlockTimerRects(false),SECTOR_BLOCK_TIMER_RECTS);
  assert.equal(sectorBlockTimerRects(true),SECTOR_BLOCK_TIMER_ALT_RECTS);

  // Sector Mode (mode 2, 0x5c6b10) strictly uses Rects 48-52 at Y=17..23
  assert.equal(SECTOR_BLOCK_TIMER_RECTS.frame[1],17);
  for(let i=0;i<4;i++){
    assert.equal(SECTOR_BLOCK_TIMER_RECTS.digits[i][1],23);
  }

  // Base Battle / Mode 3 (0x5d0b30) strictly uses alternate Rects 76-80 at Y=67..73
  assert.equal(SECTOR_BLOCK_TIMER_ALT_RECTS.frame[1],67);
  for(let i=0;i<4;i++){
    assert.equal(SECTOR_BLOCK_TIMER_ALT_RECTS.digits[i][1],73);
  }

  // Native 0x5bb6f0 mode gate:
  // Mode 2 (Sector) calls 0x5c6b10 (always standard rects).
  // Mode 3 (Base Battle) calls 0x5d0b30 (alternate rects).
  const modeTimerRects=mode=>sectorBlockTimerRects(mode===3);
  assert.equal(modeTimerRects(2),SECTOR_BLOCK_TIMER_RECTS);
  assert.equal(modeTimerRects(3),SECTOR_BLOCK_TIMER_ALT_RECTS);
  assert.equal(modeTimerRects(0),SECTOR_BLOCK_TIMER_RECTS);
  assert.equal(modeTimerRects(1),SECTOR_BLOCK_TIMER_RECTS);
});

test('native big match timer and warning countdown (0x5c6060 and Rects 26-30) layout, UVs and state breakdown',()=>{
  // Native 5b8730 Rects 26-30
  assert.deepEqual(SECTOR_MATCH_TIMER_RECTS.frame,[292,59,215,31]);
  assert.deepEqual(SECTOR_MATCH_TIMER_RECTS.digits,[
    [389,59,30,31],
    [409,59,30,31],
    [439,59,30,31],
    [459,59,30,31],
  ]);
  assert.equal(SECTOR_MATCH_TIMER_DEFAULT_WARNING_SECONDS,10);
  assert.equal(SECTOR_MATCH_TIMER_DIGIT_STEP_U,0.1);

  // Font UV slicing across 320x64 atlas (2 rows of 32x32 digits)
  for(let digit=0;digit<=9;digit++){
    // Normal row (V = 0.0..0.5)
    const [u0,u1,v0,v1]=sectorMatchTimerDigitUv(digit,false);
    assert.equal(Number(u0.toFixed(4)),Number((digit*0.1).toFixed(4)));
    assert.equal(Number(u1.toFixed(4)),Number(((digit+1)*0.1).toFixed(4)));
    assert.equal(v0,0.0);
    assert.equal(v1,0.5);

    // Warning row (V = 0.5..1.0)
    const [wu0,wu1,wv0,wv1]=sectorMatchTimerDigitUv(digit,true);
    assert.equal(Number(wu0.toFixed(4)),Number((digit*0.1).toFixed(4)));
    assert.equal(Number(wu1.toFixed(4)),Number(((digit+1)*0.1).toFixed(4)));
    assert.equal(wv0,0.5);
    assert.equal(wv1,1.0);
  }

  // 0x5c6060 state machine:
  // 1. Inactive or 0 duration
  assert.equal(sectorMatchTimerState(0,0),null);
  assert.equal(sectorMatchTimerState(-1,0),null);

  // 2. Minute reminder mode (remaining > 10s):
  // 180s total (3 min). At elapsed 10s -> remaining 170s = 2:50. Second in min = 50 -> fade in!
  const state50=sectorMatchTimerState(180,10500); // 169.5s remaining (second 49? elapsed 10.5s -> 169.5s remaining -> 2m 49.5s)
  // Let's test exact second 50: remaining = 170.0s -> 2 min 50 sec.
  const stateAt50=sectorMatchTimerState(180,9500); // remaining 170.5s -> 2 min 50.5s -> second 50, subMs 500
  assert.equal(stateAt50.visible,true);
  assert.equal(stateAt50.isWarning,false);
  assert.equal(stateAt50.frameAsset,'ui_play_timer1.tga');
  assert.equal(stateAt50.alpha,Math.floor((500*255)/1000)); // 127 fade in

  // Mid-minute (e.g. 2:30 remaining): remaining = 150s. seconds = 30 -> hidden!
  const stateAt30=sectorMatchTimerState(180,30000); // 150s remaining -> 2 min 30 sec
  assert.equal(stateAt30.visible,false);
  assert.equal(stateAt30.alpha,0);

  // Minute boundary fade out (second 60 / turn of minute: 2:00 remaining -> seconds = 0 -> secInMin = 60)
  const stateAtMinute=sectorMatchTimerState(180,60000-500); // 120.5s remaining -> 2 min 0.5s -> second 0, subMs 500
  assert.equal(stateAtMinute.visible,true);
  assert.equal(stateAtMinute.isWarning,false);
  assert.equal(stateAtMinute.frameAsset,'ui_play_timer1.tga');
  assert.equal(stateAtMinute.alpha,255-Math.floor((500*255)/1000)); // 128 fade out

  // 3. Warning countdown mode (remaining <= 10s):
  // At 10s: warning mode active, uses red frame ui_play_timer2.tga
  const stateWarn10=sectorMatchTimerState(180,170000); // 10s remaining
  assert.equal(stateWarn10.visible,true);
  assert.equal(stateWarn10.isWarning,true);
  assert.equal(stateWarn10.frameAsset,'ui_play_timer2.tga');
  assert.deepEqual(stateWarn10.digits,[0,0,1,0]);

  // At 5s remaining: digits [0, 0, 0, 5], full alpha, permanently visible
  const stateWarn5=sectorMatchTimerState(180,175000);
  assert.equal(stateWarn5.visible,true);
  assert.equal(stateWarn5.isWarning,true);
  assert.equal(stateWarn5.alpha,255);
  assert.deepEqual(stateWarn5.digits,[0,0,0,5]);

  // At 0s (timeout): digits [0, 0, 0, 0], permanently visible
  const stateTimeout=sectorMatchTimerState(180,185000);
  assert.equal(stateTimeout.visible,true);
  assert.equal(stateTimeout.isWarning,true);
  assert.equal(stateTimeout.remainingSec,0);
  assert.deepEqual(stateTimeout.digits,[0,0,0,0]);
});

test('native big match timer textures and atlas match recovered GameUI assets',()=>{
  for(const [name,width,height] of [['ui_play_timer1.tga',216,32],['ui_play_timer2.tga',216,32],['ui_digit.tga',320,64]]){
    const entry=ui[name];
    assert.ok(entry,`missing ${name} in sector-ui.json`);
    if(fs.existsSync(new URL('../../Bots/'+entry.source,import.meta.url))){
      assert.equal(entry.sha256,createHash('sha256').update(read('../../Bots/'+entry.source)).digest('hex'));
    }
    assert.deepEqual([entry.width,entry.height],[width,height]);
  }
});

test('Sector match timer duration and warning come from map_planet.bin record +0x1410 / +0x1414',()=>{
  // REA1642: FUN_0042ec70 stores columns 6..11 at +0x1404..+0x1418.
  const planet=JSON.parse(read('../assets/ui/maps.json')).tables.planet.records;
  const camp=planet.find(record=>record.wireId===0);
  assert.equal(camp.name,'[Lv1]Training-Camp');
  assert.deepEqual(nativeSectorMatchTimerFields(camp),{durationSeconds:450,warningSeconds:45});
  for(const record of planet)assert.ok(nativeSectorMatchTimerFields(record),record.name);
  assert.equal(nativeSectorMatchTimerFields({fields:camp.fields.slice(0,11)}),null);
  assert.equal(nativeSectorMatchTimerFields({fields:[...camp.fields.slice(0,9),'x','45','1']}),null);
  assert.equal(nativeSectorMatchTimerFields(null),null);
  // FUN_005c6060: 450 s from the gameplay-start tick, warning at <= 45 s.
  const start=sectorMatchTimerState(450,0,45);
  assert.deepEqual(start.digits,[0,7,3,0]);assert.equal(start.isWarning,false);
  const warning=sectorMatchTimerState(450,(450-44)*1000,45);
  assert.equal(warning.isWarning,true);assert.equal(warning.visible,true);assert.equal(warning.frameAsset,'ui_play_timer2.tga');
  assert.equal(sectorMatchTimerState(450,(450-46)*1000,45).isWarning,false);
});

test('match timer record is the map_planet.bin row at the map number (FUN_004b14a0 begin + map*0x141c)',()=>{
  const planet=JSON.parse(read('../assets/ui/maps.json')).tables.planet.records;
  assert.equal(planet.length,31);
  // Column-0 ids skip 21/24/27/30; the native vector index is the row position.
  assert.equal(planet[21].id,22);assert.ok(!planet.some(record=>record.id===21));
  assert.deepEqual(nativeSectorMatchTimerFields(planet[0]),{durationSeconds:450,warningSeconds:45});
  assert.equal(nativeSectorMatchTimerFields(planet[21]).durationSeconds,Number(planet[21].fields[9]));
  const client=readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  assert.match(client,/matchTimerRecord:mapRecord/);
});

test('Base Mode elapsed timer (0x5d0b30), compact status (0x5c83f0), and warning ramp (0x5c8ce0)',async()=>{
  const {
    baseElapsedTimeDigits,BASE_STATUS_HUD_RECTS,baseStatusHudState,BASE_WARNING_RECT,baseAttackWarningState,
  }=await import('../src/sector-clock.js');
  assert.deepEqual(baseElapsedTimeDigits(0),[0,0,0,0]);
  assert.deepEqual(baseElapsedTimeDigits(65400),[0,1,0,5]);
  assert.deepEqual(baseElapsedTimeDigits((12*60+34)*1000+999),[1,2,3,4]);

  assert.deepEqual(BASE_STATUS_HUD_RECTS.frame,[277,553,224,32]);
  assert.deepEqual(BASE_STATUS_HUD_RECTS.team1Gauge,[329,560,160,8]);
  assert.deepEqual(BASE_STATUS_HUD_RECTS.team2Gauge,[329,570,160,8]);
  const st=baseStatusHudState([
    {team:1,hp:1000,maxHp:2500},{team:1,hp:1500,maxHp:2500},
    {team:2,hp:500,maxHp:2000},
  ]);
  assert.equal(st.frameAsset,'ui_play_base_status.dds');
  assert.equal(st.team1.asset,'ui_play_base_status_rbase.dds');
  assert.equal(st.team1.avgHp,1250);assert.equal(st.team1.avgMaxHp,2500);assert.equal(st.team1.ratio,0.5);
  assert.equal(st.team2.asset,'ui_play_base_status_bbase.dds');
  assert.equal(st.team2.avgHp,500);assert.equal(st.team2.avgMaxHp,2000);assert.equal(st.team2.ratio,0.25);

  assert.deepEqual(BASE_WARNING_RECT,[329,93,147,83]);
  assert.equal(baseAttackWarningState(-1).visible,false);
  assert.equal(baseAttackWarningState(15).visible,false);
  assert.equal(baseAttackWarningState(0).alpha,0);
  assert.equal(baseAttackWarningState(2).alpha,0.5);
  assert.equal(baseAttackWarningState(6).alpha,1.0);
  assert.equal(baseAttackWarningState(12).alpha,0.5);
  assert.equal(baseAttackWarningState(14).alpha,0);
});

test('Base Mode world callout curve (0x5c91b0), world respawn bar (0x5c7390), and remaining lives (0x5d0140)',async()=>{
  const {
    baseHpMaxMultiplier,baseCommandCalloutState,baseWorldRespawnGaugeState,baseRemainingLivesDigits,nativeBaseMapRespawnFields,
  }=await import('../src/sector-clock.js');
  assert.equal(baseHpMaxMultiplier(1.0),1.0);
  assert.equal(baseHpMaxMultiplier(0.81),1.0);
  assert.equal(baseHpMaxMultiplier(0.8),0.8);
  assert.equal(baseHpMaxMultiplier(0.6),0.6);
  assert.equal(baseHpMaxMultiplier(0.4),0.4);
  assert.equal(baseHpMaxMultiplier(0.1),0.4);

  const pRushStart=baseCommandCalloutState(5,3,true);
  assert.equal(pRushStart.visible,true);
  assert.equal(pRushStart.asset,'ui_play_base_comrush_com.dds');
  assert.equal(pRushStart.scale,1.0);assert.equal(pRushStart.alpha,1.0);
  assert.deepEqual(pRushStart.baseRect,[-26,-18,25,17]);
  assert.equal(pRushStart.yOffset,140.0);
  const pBounce=baseCommandCalloutState(7,2,true);
  assert.equal(pBounce.asset,'ui_play_base_comdefence_com.dds');
  assert.ok(Math.abs(pBounce.scale-1.1)<1e-6);
  const npcFade=baseCommandCalloutState(54,2,false);
  assert.equal(npcFade.asset,'ui_play_base_comdefence_rep.dds');
  assert.deepEqual(npcFade.baseRect,[-22,-16,21,15]);
  assert.ok(Math.abs(npcFade.alpha-0.18)<1e-6);
  assert.equal(baseCommandCalloutState(65,3,true).visible,false);

  const r1=baseWorldRespawnGaugeState(200,1000);
  assert.deepEqual(r1.fillV,[0.5,0.75]);assert.deepEqual(r1.bgV,[0.75,1.0]);
  const r2=baseWorldRespawnGaugeState(500,1000);
  assert.deepEqual(r2.fillV,[0.25,0.5]);
  const r3=baseWorldRespawnGaugeState(800,1000);
  assert.deepEqual(r3.fillV,[0.0,0.25]);

  const lives=baseRemainingLivesDigits(5,400,300);
  assert.equal(lives.asset,'ui_play_minidigit.dds');
  assert.equal(lives.digits.length,1);
  assert.equal(lives.digits[0].left,Math.trunc(400-6));
  assert.equal(lives.digits[0].top,294);
  assert.deepEqual([lives.digits[0].width,lives.digits[0].height],[11,11]);

  const maps=JSON.parse(read('../assets/ui/maps.json')).tables.base.records;
  assert.deepEqual(nativeBaseMapRespawnFields(maps[0]),{
    playerRespawnBase:15,playerRespawnStep:0,npcRespawnBase:15,npcRespawnStep:0,revivalLimit:5,
  });
});

test('Base Mode top Base HP bars swap sides/colors (0x5cac50) and Tab cycles 8-slot roster cards (0x5cc500)',async()=>{
  const {baseTopHealthHudState,BASE_ROSTER_CARD_ORIGINS,baseRosterCardsState}=await import('../src/sector-clock.js');
  const bases=[{team:1,hp:2500,maxHp:2500},{team:2,hp:500,maxHp:2500}];
  const normal=baseTopHealthHudState(bases,false);
  assert.equal(normal.left.team,1);
  assert.equal(normal.left.frameAsset,'ui_play_base_leftrbase_frame.dds');
  assert.equal(normal.left.gaugeAsset,'ui_play_base_leftrbase_gauge.dds');
  assert.equal(normal.left.direction,'ltr');
  assert.deepEqual(normal.left.digits.map(d=>d.digit),[2,5,0,0]);
  // "2500" -> len=4, startX = trunc(73 - (2 - 0.5)*11) = trunc(56.5) = 56
  assert.equal(normal.left.digits[0].left,56);
  assert.equal(normal.right.team,2);
  assert.equal(normal.right.frameAsset,'ui_play_base_rightbbase_frame.dds');
  assert.equal(normal.right.gaugeAsset,'ui_play_base_rightbbase_gauge.dds');
  assert.equal(normal.right.direction,'rtl');
  assert.deepEqual(normal.right.digits.map(d=>d.digit),[5,0,0]);
  // "500" -> len=3, startX = trunc(715 - (1.5 - 0.5)*11) = 704
  assert.equal(normal.right.digits[0].left,704);

  const swapped=baseTopHealthHudState(bases,true);
  assert.equal(swapped.left.team,2);
  assert.equal(swapped.left.frameAsset,'ui_play_base_leftbbase_frame.dds');
  assert.equal(swapped.right.team,1);
  assert.equal(swapped.right.frameAsset,'ui_play_base_rightrbase_frame.dds');

  assert.equal(BASE_ROSTER_CARD_ORIGINS[0].length,8);
  assert.equal(BASE_ROSTER_CARD_ORIGINS[1].length,8);
  const players=[
    {slot:0,team:1,name:'Red0',hp:500,maxHp:1000,command:3},
    {slot:1,team:2,name:'Blue1',hp:0,maxHp:1000,dead:true,respawnRatio:0.4,command:2},
  ];
  const m0=baseRosterCardsState(players,0);
  assert.equal(m0.length,2);
  const redCard=m0.find(c=>c.slot===0),blueCard=m0.find(c=>c.slot===1);
  // Team 2 gets cardIndex 0 (bottom [4,535]), Team 1 gets cardIndex 4 (bottom [707,535])
  assert.equal(blueCard.cardIndex,0);
  assert.deepEqual(blueCard.origin,[4,535]);
  assert.equal(blueCard.frameAsset,'ui_play_base_users_blue_frame.dds');
  assert.equal(blueCard.gaugeAsset,'ui_play_base_users_diedgauge.dds');
  assert.equal(blueCard.commandAsset,'ui_play_base_users_defence.dds');
  assert.equal(redCard.cardIndex,4);
  assert.deepEqual(redCard.origin,[707,535]);
  assert.equal(redCard.frameAsset,'ui_play_base_users_red_frame.dds');
  assert.equal(redCard.gaugeAsset,'ui_play_base_users_red_gauge.dds');
  assert.equal(redCard.commandAsset,'ui_play_base_users_rush.dds');

  const m1=baseRosterCardsState(players,1);
  assert.deepEqual(m1.find(c=>c.slot===1).origin,[4,39]);
  assert.deepEqual(m1.find(c=>c.slot===0).origin,[707,39]);
  assert.deepEqual(baseRosterCardsState(players,2),[]);
});

test('Sector GO directional arrow follows 0x4c6460 bounds check, 250 ms blink, 8 directions, and shipped GameUI sprites',async()=>{
  const {SECTOR_GO_ARROW_RECT,SECTOR_GO_BLINK_MS,sectorGoArrowDirection,sectorGoArrowState}=await import('../src/sector-clock.js');
  assert.deepEqual(SECTOR_GO_ARROW_RECT,[612,56,183,59]);
  assert.equal(SECTOR_GO_BLINK_MS,250);

  const bounds={xMin:-100,xMax:100,zMin:-100,zMax:100};
  // Inside block -> hidden
  assert.equal(sectorGoArrowState({rule:2,bounds,x:0,z:0,elapsedMs:0}).outside,false);
  assert.equal(sectorGoArrowState({rule:2,bounds,x:0,z:0,elapsedMs:0}).visible,false);
  // Non-Sector mode -> always hidden even outside bounds
  assert.equal(sectorGoArrowState({rule:0,bounds,x:-500,z:0,elapsedMs:0}).visible,false);
  assert.equal(sectorGoArrowState({rule:1,bounds,x:-500,z:0,elapsedMs:0}).visible,false);
  assert.equal(sectorGoArrowState({rule:3,bounds,x:-500,z:0,elapsedMs:0}).visible,false);

  // All 8 compass octants pointing from player (px,pz) toward block center (0,0)
  const cases=[
    [0,-300,0,'ui_play_text_go0.tga'],
    [1,-300,300,'ui_play_text_go1.tga'],
    [2,0,300,'ui_play_text_go2.tga'],
    [3,300,300,'ui_play_text_go3.tga'],
    [4,300,0,'ui_play_text_go4.tga'],
    [5,300,-300,'ui_play_text_go5.tga'],
    [6,0,-300,'ui_play_text_go6.tga'],
    [7,-300,-300,'ui_play_text_go7.tga'],
  ];
  for(const [expected,x,z,asset] of cases){
    assert.equal(sectorGoArrowDirection(x,z,bounds),expected);
    const on=sectorGoArrowState({rule:2,bounds,x,z,elapsedMs:0});
    assert.equal(on.outside,true);
    assert.equal(on.visible,true);
    assert.equal(on.direction,expected);
    assert.equal(on.asset,asset);
    const off=sectorGoArrowState({rule:2,bounds,x,z,elapsedMs:250});
    assert.equal(off.outside,true);
    assert.equal(off.visible,false);
    assert.equal(off.asset,asset);
    assert.equal(sectorGoArrowState({rule:2,bounds,x,z,elapsedMs:500}).visible,true);

    const entry=ui[asset];
    assert.ok(entry,`missing ${asset} in sector-ui.json`);
    assert.deepEqual([entry.width,entry.height],[183,59]);
    if(fs.existsSync(new URL('../../Bots/'+entry.source,import.meta.url))){
      assert.equal(entry.sha256,createHash('sha256').update(read('../../Bots/'+entry.source)).digest('hex'));
    }
  }
});
