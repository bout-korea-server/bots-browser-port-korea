import test from 'node:test';
import {sectorAbilityHud,abilityCooldownSweepGeometry,ABILITY_SWEEP_STEPS,ABILITY_SWEEP_COMPLETED_ALPHA,ABILITY_SWEEP_REMAINING_ALPHA,NATIVE_WAIT_BOX_ASSET,NATIVE_WAIT_BOX_URL,NATIVE_WAIT_BOX_RECT,NATIVE_WAIT_PLAYER_SLOTS,NATIVE_WAIT_COLOR_LOADING,NATIVE_WAIT_COLOR_LOADED,nativeWaitingPlayersState} from '../src/sector-feedback.js';

test('Sector HUD draws the equipped passive, active and first mercenary slots at native positions with 0x5c1160 cooldown sweep',()=>{
  const equipment=Array(19).fill(0);
  equipment[11]=4010100;equipment[12]=4020001;equipment[15]=4051101;equipment[16]=4050801;
  assert.deepEqual(sectorAbilityHud(equipment,25,true,2,40),[
    {id:4010100,rect:[70,55,100,85],opacity:1,cooldownPercent:null},
    {id:4020001,rect:[102,55,132,85],opacity:1,cooldownPercent:25},
    {id:4051101,rect:[134,55,164,85],opacity:1,cooldownPercent:40},
  ]);
  for(const nonSectorRule of [0,1,3]){
    assert.deepEqual(sectorAbilityHud(equipment,null,true,nonSectorRule),[
      {id:4010100,rect:[70,55,100,85],opacity:1,cooldownPercent:null},
      {id:4020001,rect:[102,55,132,85],opacity:1,cooldownPercent:null},
    ],`rule ${nonSectorRule} must omit Sector mercenary slot 15`);
  }
  assert.deepEqual(sectorAbilityHud(equipment.map((v,i)=>i===16?v:0)),[]);

  // Verify 0x5c1160 200-step clockwise perimeter sweep from 12 o'clock.
  assert.equal(abilityCooldownSweepGeometry(null),null);
  const sweep25=abilityCooldownSweepGeometry(25,30,30);
  assert.equal(sweep25.triangles.length,ABILITY_SWEEP_STEPS);
  assert.deepEqual(sweep25.triangles[0].points[0],[15,15]);
  assert.deepEqual(sweep25.triangles[0].points[1],[15,0],'starts at 12 o clock top center');
  assert.deepEqual(sweep25.triangles[25].points[1],[30,0],'step 25 reaches top-right corner');
  assert.equal(sweep25.completedCutoff,50);
  assert.equal(sweep25.triangles[50].completed,true,'step <= pct*2 uses 0x50 alpha');
  assert.equal(sweep25.triangles[50].alpha,ABILITY_SWEEP_COMPLETED_ALPHA);
  assert.equal(sweep25.triangles[51].completed,false,'step > pct*2 uses 0xbb alpha');
  assert.equal(sweep25.triangles[51].alpha,ABILITY_SWEEP_REMAINING_ALPHA);

  const sectorSrc=fs.readFileSync(new URL('../src/sector.js',import.meta.url),'utf8');
  assert.match(sectorSrc,/setClockRect\(sweep,\s*\[rect\[0\],rect\[1\],rect\[2\]-rect\[0\],rect\[3\]-rect\[1\]\]\)/);
  assert.match(sectorSrc,/sweep\.style\.zIndex='5'/,'sweep canvas must layer above .item-icon (z-index: 4)');
});
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {createSectorChat} from '../src/sector-chat.js';
import {damageFrame,damageDigits,damageAnchor,damageGlyphRects,DamageTimeline,combatLabelCode,combatLabelRect,combatLabelAnchor,monsterPlateState,monsterPlateRect,playerPlateState,playerPlateAnchor,playerPlateLayout,sectorMercenaryCountLayout,sectorMercenaryHudPlate,CombatLabelTimeline,sectorEndBannerFrame,SECTOR_END_BANNER_TICKS,SECTOR_END_BANNER_WIN_TICKS} from '../src/sector-feedback.js';
const contract=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/combat-labels.json',import.meta.url),'utf8'));
const sector=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-0.json',import.meta.url),'utf8'));
const plateEnemy=(hp=65,maxHp=65)=>({active:true,state:'idle',hp,maxHp,definition:sector.monsterDefinitions.records.find(r=>r.id===0)});

test('normal player label heights come from the original first-frame BON body references',()=>{
  for(const [stem,height]of [['hs',108],['az',118],['gr',100]]){
    const model=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-'+stem+'.json',import.meta.url),'utf8'));
    const sourceUrl=new URL('../../Bots/'+model.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),model.provenance.skeleton.sha256);
      const proof=model.provenance.bodyHeight,ref=model.motion.references.find(r=>r.type===0);
      assert.equal(proof.sourceFrame,0);assert.equal(proof.bone,ref.boneName);assert.deepEqual(proof.referenceRange,ref.sourceRange);
      const start=ref.sourceRange[0];assert.equal(source[start+64],0);assert.equal(source[start+65],8);
      const matrix=Array.from({length:16},(_,i)=>source.readFloatLE(proof.matrixOffset+i*4));
      const ys=Array.from({length:8},(_,i)=>{
        const offset=start+79+i*12;
        return Math.fround(source.readFloatLE(offset)*matrix[1]+source.readFloatLE(offset+4)*matrix[5]+source.readFloatLE(offset+8)*matrix[9]+matrix[13]);
      });
      assert.equal(Math.max(...ys),proof.transformedMaxY);assert.equal(Math.trunc(Math.max(...ys)),height);
    }
    assert.equal(model.motion.bodyHeight,height);
    assert.deepEqual(combatLabelAnchor(contract,{x:12,y:43,z:-17},model.motion),{x:12,y:43+height+60,z:-17});
    assert.deepEqual(combatLabelAnchor(contract,{x:-9,y:143,z:71,facing:Math.PI},model.motion),{x:-9,y:143+height+60,z:71});
  }
  assert.throws(()=>combatLabelAnchor(contract,{x:0,y:0,z:0},{}),/recovered player body height/);
});

test('monster gauges select color using truncated integer percentages at76 and35',()=>{
  for(const [hp,maxHp,percent,gauge]of [[1000,1000,100,1],[760,1000,76,1],[759,1000,75,2],[350,1000,35,2],[349,1000,34,3],
    [50,65,76,1],[49,65,75,2],[23,65,35,2],[22,65,33,3],[0,65,0,3]]){
    const state=monsterPlateState(contract,plateEnemy(hp,maxHp));
    assert.equal(state.visible,true);assert.equal(state.percent,percent);assert.equal(state.gauge,gauge);
  }
});

test('monster gauge fill retains fractional widths instead of integer color percentages',()=>{
  assert.equal(monsterPlateState(contract,plateEnemy()).fillWidth,84);
  assert.equal(monsterPlateState(contract,plateEnemy(0)).fillWidth,0);
  assert.equal(monsterPlateState(contract,plateEnemy(49)).fillWidth,63.32307815551758);
  const hp759=monsterPlateState(contract,plateEnemy(759,1000));
  assert.equal(hp759.percent,75);assert.equal(hp759.fillWidth,Math.fround(84*.759));
  assert.notEqual(hp759.fillWidth,84*.75,'The original UV/width ratio is independent of the color-tier integer');
});

test('monster plate rectangles use native dimensions, half-pixel quads and integer text bounds',()=>{
  assert.equal(contract.monsterPlate.heightOffset,135);
  assert.deepEqual(monsterPlateRect(contract,400,300),{left:353.5,top:289.5,width:91,height:19,gaugeLeft:4,gaugeTop:3,gaugeWidth:84,gaugeHeight:14,textLeft:4.5,textTop:3.5});
  const rect=monsterPlateRect(contract,399.9,299.9);
  assert.equal(rect.left,352.5);assert.equal(rect.top,288.5);
  assert.equal(rect.left+rect.textLeft,357);assert.equal(rect.top+rect.textTop,292);
  const offscreen=monsterPlateRect(contract,-25.9,-10.9);
  assert.equal(offscreen.left,-71.5);assert.equal(offscreen.top,-20.5,'The native caller does not clamp the projected center to the viewport');
  for(const [x,y]of [[NaN,0],[0,Infinity]])assert.equal(monsterPlateRect(contract,x,y),null);
});

test('script fields control boss art and suppression, including the optional barrel and final Bubbleboy',()=>{
  for(const definition of sector.monsterDefinitions.records){
    assert.equal(definition.combat.bossPlate,Number(definition.fields[7])!==0);
    assert.equal(definition.combat.nameplateSuppressed,Number(definition.fields[21])===1||Number(definition.fields[65])!==0);
  }
  const barrel=sector.monsterDefinitions.records.find(r=>r.id===82),bubbleboy=sector.monsterDefinitions.records.find(r=>r.id===102);
  assert.equal(monsterPlateState(contract,{...plateEnemy(),definition:barrel}).visible,false);
  assert.equal(monsterPlateState(contract,{...plateEnemy(),id:36,definition:bubbleboy}).boss,false);
  const ordinary=plateEnemy();ordinary.definition={...ordinary.definition,combat:{...ordinary.definition.combat,bossPlate:true}};
  assert.equal(monsterPlateState(contract,ordinary).boss,true,'A boss flag selects its plate independently of spawn identity');
});

test('zeroHP enemy plates remain during reaction and death clips until terminal removal',()=>{
  for(const state of ['dying','death'])assert.equal(monsterPlateState(contract,{...plateEnemy(0),state}).visible,true);
  assert.equal(monsterPlateState(contract,{...plateEnemy(0),state:'dead'}).visible,false);
  assert.equal(monsterPlateState(contract,{...plateEnemy(),active:false}).visible,false);
  for(const maxHp of [0,NaN,Infinity])assert.equal(monsterPlateState(contract,plateEnemy(1,maxHp)).visible,false);
});
test('damage sprites preserve native decimal slots and twenty-update pop/fade boundaries',()=>{
  assert.equal(damageDigits(7),'7');assert.equal(damageDigits(30),'30');assert.equal(damageDigits(1299),'1299');assert.equal(damageDigits(10000),'0000');
  assert.throws(()=>damageDigits(NaN));assert.throws(()=>damageDigits(-1));
  assert.equal(damageFrame(0,contract).widthScale,5);assert.equal(damageFrame(0,contract).opacity,127/255);
  assert.deepEqual(damageFrame(6,contract),{widthScale:1,opacity:1});assert.equal(damageFrame(15,contract).opacity,1);
  assert.ok(damageFrame(19,contract).opacity>0&&damageFrame(19,contract).opacity<.21);
  assert.equal(damageFrame(20,contract),null);assert.equal(damageFrame(-1,contract),null);
});

test('damage initializer retains float32 widths and the original truncated fade alpha',()=>{
  assert.deepEqual(contract.damage.frames.slice(0,6).map(f=>f.widthScale),[5,4.333333492279053,3.6666667461395264,3,2.3333332538604736,1.6666666269302368]);
  assert.deepEqual(contract.damage.frames.map(f=>f.alpha),[127,148,170,191,212,233,255,255,255,255,255,255,255,255,255,255,203,152,101,50]);
  for(const frame of [NaN,Infinity,-1,20])assert.equal(damageFrame(frame,contract),null);
});

test('damage glyphs use native overlapping19x22 rectangles for one through four decimal slots',()=>{
  for(const [damage,lefts]of [[7,[389.5]],[30,[385.5,399.5]],[123,[385.5,399.5,413.5]],[1299,[371.5,385.5,399.5,413.5]],[10000,[371.5,385.5,399.5,413.5]]]){
    const rects=damageGlyphRects(contract,{damage,type:0,frame:6},400,300);
    assert.deepEqual(rects.map(r=>r.left),lefts);assert.deepEqual(rects.map(r=>r.digit).join(''),damageDigits(damage));
    for(const rect of rects){assert.equal(rect.top,288.5);assert.equal(rect.width,19);assert.equal(rect.height,22);assert.equal(rect.opacity,1);}
  }
  const pop=damageGlyphRects(contract,{damage:30,type:0,frame:0},400,300);
  assert.deepEqual(pop.map(r=>[r.left,r.width,r.height]),[[329.5,95,22],[399.5,95,22]]);
  assert.equal(damageGlyphRects(contract,{damage:7,type:0,frame:4},400,300)[0].width,45,'The float32 argument store rounds420.999999 to421 before integer conversion');
});

test('damage quads preserve native clamps, half-pixel positions, UV ranges and small-type scaling',()=>{
  const pop={damage:9,type:0,frame:6};
  const left=damageGlyphRects(contract,pop,-100,-100)[0],right=damageGlyphRects(contract,pop,999,999)[0];
  assert.equal(left.left,21.5);assert.equal(left.top,-2.5);assert.equal(right.left,756.5);assert.equal(right.top,578.5);
  assert.equal(left.u0,Math.fround(9*Math.fround(.1)));assert.equal(left.u1,1);
  for(const type of [4,5]){
    const rect=damageGlyphRects(contract,{...pop,type},400,300)[0];
    assert.deepEqual([rect.left,rect.top,rect.width,rect.height],[394.5,293.5,9,11]);
  }
  assert.equal(damageGlyphRects(contract,pop,NaN,300),null);assert.equal(damageGlyphRects(contract,{...pop,frame:20},400,300),null);
});

test('damage spawn anchors use two native rand remainders and freeze float32 world coordinates',()=>{
  const event={x:100,y:20,z:-50};
  assert.deepEqual(damageAnchor(contract,event,0,19),{x:90,y:79,z:-50});
  assert.deepEqual(damageAnchor(contract,event,19,0),{x:109,y:60,z:-50});
  assert.deepEqual(damageAnchor(contract,event,32767,32767),{x:97,y:67,z:-50});
  assert.deepEqual(damageAnchor(contract,{x:100.0000001,y:20.0000001,z:-50.0000001},10,10),{x:100,y:70,z:-50});
  for(const value of [-1,32768,NaN,.5])assert.throws(()=>damageAnchor(contract,event,value,0),/random integer/);
});

test('damage events distinguish outgoing, ordinary incoming and guard chip artwork',()=>{
  let reads=0;const timeline=new DamageTimeline(contract,{randomInt:()=>{reads++;return 10;}});
  const events=[{eventId:1,type:'enemy-hit',damage:30,x:10,y:0,z:1},{eventId:2,type:'player-hit',damage:7,x:20,y:1,z:2},
    {eventId:3,type:'guard',damage:0,x:30,y:2,z:3},{eventId:4,type:'player-evade',x:40,y:0,z:4},
    {eventId:5,type:'guard',targetSlot:-1,damage:0,x:50,y:0,z:5},
    {eventId:6,type:'enemy-hit',showDamage:false,damage:10,x:60,y:0,z:6}];
  timeline.step(events);
  assert.deepEqual(timeline.instances.map(p=>[p.type,p.damage,p.target]),[[0,30,'enemy'],[1,7,'player'],[2,0,'player']]);
  assert.equal(contract.damage.types[0],'ui_play_damfont1.tga');assert.equal(contract.damage.types[2],'ui_play_damfont3.tga');assert.equal(reads,6);
  events[0].x=999;timeline.step(events);assert.equal(timeline.instances[0].anchor.x,10);assert.equal(reads,6,'Event-ring reads do not reroll an existing anchor');
  assert.deepEqual(timeline.instances.map(p=>p.frame),[1,1,1]);
});

test('damage entries expire at update20 independently and retry clears event identity',()=>{
  const timeline=new DamageTimeline(contract,{randomInt:()=>0});
  const event={eventId:1,type:'enemy-hit',damage:30,x:0,y:0,z:0};timeline.step([event]);
  for(let i=0;i<10;i++)timeline.step([]);
  timeline.step([{...event,eventId:2}]);assert.deepEqual(timeline.instances.map(p=>p.frame),[11,0]);
  for(let i=0;i<8;i++)timeline.step([]);
  assert.deepEqual(timeline.instances.map(p=>p.frame),[19,8]);timeline.step([]);
  assert.deepEqual(timeline.instances.map(p=>[p.id,p.frame]),[[2,9]]);
  for(let i=0;i<11;i++)timeline.step([]);
  assert.equal(timeline.instances.length,0);timeline.step([event]);assert.equal(timeline.instances.length,0);
  timeline.reset();timeline.step([event]);assert.equal(timeline.instances[0].frame,0);assert.equal(timeline.instances[0].id,1);
});

test('all native damage atlases preserve original source identity and200x23 pixels',()=>{
  const ui=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  for(const name of new Set(Object.values(contract.damage.types))){
    const entry=ui[name],sourceUrl=new URL('../../Bots/'+entry.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
    }
    assert.equal(entry.width,200);assert.equal(entry.height,23);
    const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));assert.equal(png.readUInt32BE(16),200);assert.equal(png.readUInt32BE(20),23);
  }
});

test('Sector, Battle and Base banners use every authored frame at the original screen center',()=>{
  const ui=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  assert.equal(sectorEndBannerFrame(ui,null,0),null);
  assert.equal(SECTOR_END_BANNER_WIN_TICKS,8);
  for(const [outcome,rule,script,expectedCount]of [
    ['clear',2,'06',SECTOR_END_BANNER_TICKS],
    ['clear',0,'03',SECTOR_END_BANNER_WIN_TICKS],
    ['clear',1,'03',SECTOR_END_BANNER_WIN_TICKS],
    ['clear',3,'03',SECTOR_END_BANNER_WIN_TICKS],
    ['die',2,'04',SECTOR_END_BANNER_TICKS],
    ['die',0,'04',SECTOR_END_BANNER_TICKS],
    ['timeout',2,'08',SECTOR_END_BANNER_TICKS],
    ['timeout',3,'08',SECTOR_END_BANNER_TICKS],
  ]){
    const sctUrl=new URL(`../../Bots/script/ui_playtext_${script}.sct`,import.meta.url);
    if(fs.existsSync(sctUrl)){
      const [count,...names]=fs.readFileSync(sctUrl,'utf8').trim().split(/\s+/);
      assert.equal(Number(count),expectedCount);
      for(let tick=0;tick<Number(count);tick++){
        const entry=ui[names[tick]],frame=sectorEndBannerFrame(ui,outcome,tick,rule);
        const source=fs.readFileSync(new URL('../../Bots/'+entry.source,import.meta.url));
        const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));
        assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
        assert.deepEqual(frame,{url:entry.url,left:400-Math.floor(png.readUInt32BE(16)/2),top:300-Math.floor(png.readUInt32BE(20)/2)});
      }
      assert.deepEqual(sectorEndBannerFrame(ui,outcome,60,rule),sectorEndBannerFrame(ui,outcome,Number(count)-1,rule));
    }
  }
  const staleUi=Object.fromEntries(Object.entries(ui).filter(([k])=>!k.startsWith('ui_play_text_win_')));
  assert.deepEqual(sectorEndBannerFrame(staleUi,'clear',0,0),sectorEndBannerFrame(staleUi,'clear',0,2));
  assert.equal(sectorEndBannerFrame({},'clear',0,0),null);
});

test('critical, evade and ammo-reload labels use the original source artwork and dimensions',()=>{
  const ui=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  for(const [code,name,width,height]of [[3,'ui_text_crthit.tga',110,22],[5,'ui_text_miss.tga',71,22],[8,'ui_text_shell.tga',126,25]]){
    assert.equal(contract.labels[code].asset,name);const entry=ui[name];assert.equal(entry.width,width);assert.equal(entry.height,height);
    const sourceUrl=new URL('../../Bots/'+entry.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
    }
    const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));
    assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),width);assert.equal(png.readUInt32BE(20),height);
  }
  assert.equal(contract.heightOffset,60);assert.equal(contract.frames.length,45);
});

test('label schedule retains the native float32 scale, pixel rise and final seven alpha halvings',()=>{
  assert.deepEqual(contract.frames[0],{scale:2.5,alpha:127,rise:0});
  assert.deepEqual(contract.frames[1],{scale:1.75,alpha:191,rise:0});
  assert.equal(contract.frames[3].scale,1.187999963760376);
  assert.deepEqual(contract.frames[10],{scale:1,alpha:255,rise:0});
  assert.deepEqual(contract.frames[37],{scale:1,alpha:255,rise:54});
  assert.deepEqual(contract.frames.slice(38).map(f=>f.alpha),[128,64,32,16,8,4,2]);
  assert.deepEqual(contract.frames[44],{scale:1,alpha:2,rise:68});
});

test('label rectangles preserve source centering, integer scaled dimensions and half-pixel coordinates',()=>{
  const anchor={x:400,y:300,width:110,height:22};
  assert.deepEqual(combatLabelRect(contract,0,anchor),{left:262.5,top:272.5,width:273,height:53,opacity:127/255});
  assert.deepEqual(combatLabelRect(contract,10,anchor),{left:344.5,top:288.5,width:109,height:21,opacity:1});
  assert.deepEqual(combatLabelRect(contract,38,anchor),{left:344.5,top:232.5,width:109,height:21,opacity:128/255});
  assert.equal(combatLabelRect(contract,10,{...anchor,width:71}).width,69);
  assert.equal(combatLabelRect(contract,10,{...anchor,x:-25,y:10}).left,-80.5,'Native rectangles are not clamped to a HUD safe area');
  for(const frame of [-1,45,NaN,Infinity])assert.equal(combatLabelRect(contract,frame,anchor),null);
  assert.equal(combatLabelRect(contract,0,{...anchor,x:NaN}),null);
});

test('only critical enemy hits, successful evades and ammo pickups create the corresponding local player labels',()=>{
  const timeline=new CombatLabelTimeline(contract);
  timeline.step([{eventId:1,type:'enemy-hit',critical:false},{eventId:2,type:'player-hit'},{eventId:3,type:'guard'},{eventId:4,type:'enemy-hit',critical:true},{eventId:5,type:'player-evade'},{eventId:6,type:'ammo-pickup',dropType:10}]);
  assert.deepEqual(timeline.instances,[{id:4,code:3,frame:0},{id:5,code:5,frame:0},{id:6,code:8,frame:0}]);
  timeline.step([{eventId:4,type:'enemy-hit',critical:true},{eventId:5,type:'player-evade'},{eventId:6,type:'ammo-pickup',dropType:10}]);
  assert.deepEqual(timeline.instances.map(x=>[x.id,x.frame]),[[4,1],[5,1],[6,1]],'Re-reading the combat event ring does not append labels again');
});

test('labels expire exactly at update45 and repeated same-type notifications retain independent entries',()=>{
  const timeline=new CombatLabelTimeline(contract);timeline.step([{eventId:1,type:'enemy-hit',critical:true},{eventId:2,type:'enemy-hit',critical:true}]);
  for(let frame=1;frame<=44;frame++)timeline.step([]);
  assert.deepEqual(timeline.instances.map(x=>[x.id,x.frame]),[[1,44],[2,44]]);
  timeline.step([]);assert.equal(timeline.instances.length,0);
  timeline.step([{eventId:3,type:'player-evade'}]);assert.equal(timeline.instances[0].frame,0);
});

test('later labels neither rewind older ones nor survive owner removal and retry',()=>{
  const timeline=new CombatLabelTimeline(contract);timeline.step([{eventId:1,type:'enemy-hit',critical:true}]);
  for(let tick=0;tick<19;tick++)timeline.step([]);
  timeline.step([{eventId:2,type:'player-evade'}]);assert.deepEqual(timeline.instances.map(x=>[x.code,x.frame]),[[3,20],[5,0]]);
  for(let tick=0;tick<25;tick++)timeline.step([]);
  assert.deepEqual(timeline.instances,[{id:2,code:5,frame:25}]);
  timeline.step([{eventId:3,type:'enemy-hit',critical:true}],false);assert.equal(timeline.instances.length,0);
  timeline.step([{eventId:3,type:'enemy-hit',critical:true}]);assert.equal(timeline.instances.length,0,'Owner reactivation does not replay expired notifications');
  timeline.reset();timeline.step([{eventId:1,type:'player-evade'}]);assert.deepEqual(timeline.instances,[{id:1,code:5,frame:0}]);
});

test('all eleven native 0x444310 PlayUI combat labels export losslessly and map via combatLabelCode',()=>{
  const ui=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  const expected=[
    [0,'ui_text_battery.tga',75,48,{eventId:1,type:'battery-pickup'}],
    [1,'ui_text_col.tga',61,25,{eventId:2,type:'col-pickup'}],
    [2,'ui_text_counter.tga',110,22,{eventId:3,type:'counter-guard'}],
    [3,'ui_text_crthit.tga',110,22,{eventId:4,type:'enemy-hit',critical:true}],
    [4,'ui_text_hpup.tga',102,24,{eventId:5,type:'hp-pickup'}],
    [5,'ui_text_miss.tga',71,22,{eventId:6,type:'player-evade'}],
    [6,'ui_text_nobul.tga',101,52,{eventId:7,type:'field-gun-fired',ammo:0,labelCode:6}],
    [7,'ui_text_rebirth.tga',150,33,{eventId:8,type:'revival-pack'}],
    [8,'ui_text_shell.tga',126,25,{eventId:9,type:'ammo-pickup'}],
    [9,'ui_text_strans.tga',92,48,{eventId:10,type:'transform-received',reason:3,alternateModel:1}],
    [10,'ui_text_gcrush.tga',91,46,{eventId:11,type:'guard',broken:true}]
  ];
  assert.deepEqual(Object.keys(contract.labels).sort((a,b)=>Number(a)-Number(b)),expected.map(([code])=>String(code)));
  for(const [code,name,width,height]of expected){
    assert.equal(contract.labels[String(code)].asset,name);
    const entry=ui[name];
    assert.equal(entry.width,width);assert.equal(entry.height,height);
    const sourceUrl=new URL('../../Bots/'+entry.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
    }
    const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));
    assert.equal(png.readUInt32BE(16),width);assert.equal(png.readUInt32BE(20),height);
  }
  const timeline=new CombatLabelTimeline(contract);
  timeline.step([
    {eventId:100,type:'guard'},
    {eventId:101,type:'player-hit'},
    {eventId:102,type:'enemy-hit',critical:false},
    {eventId:103,type:'field-gun-fired',ammo:5,labelCode:null},
    {eventId:104,type:'transform-received',reason:1},
    {eventId:105,type:'transform-received',reason:2},
    {eventId:106,type:'transform-received',reason:3,alternateModel:0},
    {eventId:107,type:'transform-received',reason:4,alternateModel:1},
    {eventId:108,type:'player-form-changed',transformed:true,alternateModel:1},
    {eventId:109,type:'player-form-changed',transformed:false},
    ...expected.map(([, , , ,ev],i)=>({...ev,eventId:200+i}))
  ]);
  assert.deepEqual(timeline.instances.map(x=>[x.code,x.frame]),expected.map(([code])=>[code,0]));
  assert.equal(combatLabelCode({type:'drop-pickup',dropType:0}),0);
  assert.equal(combatLabelCode({type:'drop-pickup',dropType:1}),1);
  assert.equal(combatLabelCode({type:'drop-pickup',dropType:4}),4);
});

test('transformed starter BON first-frame body heights (119, 103, 114) anchor combat labels natively',()=>{
  for(const [stem,height]of [['hs',119],['az',103],['gr',114]]){
    const model=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-'+stem+'-transformed.json',import.meta.url),'utf8'));
    const sourceUrl=new URL('../../Bots/'+model.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),model.provenance.skeleton.sha256);
    }
    assert.equal(model.motion.bodyHeight,height);
    assert.equal(Math.trunc(model.provenance.bodyHeight.transformedMaxY),height);
    assert.deepEqual(combatLabelAnchor(contract,{x:12,y:43,z:-17},model.motion),{x:12,y:43+height+60,z:-17});
  }
});

test('later-level sector boss definitions (fields[7] !== 0) drive the 92x20 boss plate across sectors 1..30',()=>{
  const ui=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  for(const name of ['ui_play_name_mob_plate.dds','ui_play_name_mob_plate_boss.dds']){
    const entry=ui[name],sourceUrl=new URL('../../Bots/'+entry.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
    }
    assert.equal(entry.width,92);assert.equal(entry.height,20);
  }
  let bossCount=0,strongKlez=null;
  for(let id=1;id<=30;id++){
    const map=JSON.parse(fs.readFileSync(new URL(`../../assets/meshes/sector-${id}.json`,import.meta.url),'utf8'));
    for(const def of map.monsterDefinitions.records){
      const isBoss=Number(def.fields[7])!==0;
      assert.equal(def.combat.bossPlate,isBoss);
      const state=monsterPlateState(contract,{active:true,state:'idle',hp:100,maxHp:100,definition:def});
      if(isBoss)bossCount++;
      if(def.combat.nameplateSuppressed)assert.equal(state.visible,false);
      else{
        assert.equal(state.visible,true);
        assert.equal(state.boss,isBoss,`${def.name} in sector-${id}`);
      }
      if(isBoss&&def.id===11)strongKlez=state;
    }
  }
  assert.equal(bossCount,123);
  assert.equal(strongKlez?.boss,true);
  assert.equal(strongKlez?.visible,true);
});

test('overhead nameplate font matches native 0x44cfd0/0x44e090 regular white Courier New with zero text-shadow',()=>{
  assert.deepEqual(contract.nameFont,{
    face:'Courier New Bold',family:'Courier New',weight:400,gdiHeight:16,cssSize:13,
    color:'#ffffff',format:0x105,shadow:false,
  });
  const css=fs.readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
  const rule=css.match(/\.sector-plate-name\{([^}]*)\}/)?.[1]??'';
  assert.match(rule,/font:13px\/14px var\(--game-font\)/);
  assert.match(rule,/white-space:pre/);
  assert.match(rule,/overflow:visible/);
  assert.doesNotMatch(rule,/text-shadow/);
});

test('player overhead nameplate anchors normal and transformed forms (+35), centers 84x14 text and hides on death',()=>{
  const baseMotion=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-hs.json',import.meta.url),'utf8')).motion;
  const transMotion=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-hs-transformed.json',import.meta.url),'utf8')).motion;
  assert.deepEqual(playerPlateAnchor(contract,{x:10,y:20,z:-5},baseMotion),{x:10,y:20+108+35,z:-5});
  assert.deepEqual(playerPlateAnchor(contract,{x:10,y:20,z:-5},transMotion),{x:10,y:20+119+35,z:-5});
  assert.equal(playerPlateState(contract,{hp:100,maxHp:100,deathComplete:true}).visible,false);
  assert.equal(playerPlateState(contract,{hp:0,maxHp:100,deathComplete:false}).visible,true);
  const layout=playerPlateLayout(contract,400.7,300.9,265);
  assert.deepEqual(layout.plate,{left:353.5,top:289.5,width:91,height:19});
  assert.deepEqual(layout.text,{left:358,top:293,width:84,height:14});
  assert.equal(layout.digits.length,1);
  assert.equal(layout.digits[0].digit,9,'265 & 0xff == 9');
  assert.deepEqual([layout.digits[0].v0,layout.digits[0].v1],[0,0.5]);
});

test('mercenary HUD renders fixed (210,62) nameplate, overhead plate (+135) and remaining summon digits at (175,78)',()=>{
  const mercs=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/sector-mercenaries.json',import.meta.url),'utf8'));
  const mercDef=mercs.records[0];
  assert.equal(contract.monsterPlate.heightOffset,135);
  assert.equal(mercDef.combat.bossPlate,false);
  assert.equal(mercDef.combat.nameplateSuppressed,false);
  // 0x5d13e0: remaining summons 3..0 at (175, 78) via ui_play_minidigit.dds upper row.
  for(const used of [0,1,2,3,4]){
    const count=sectorMercenaryCountLayout(contract,used);
    assert.equal(count.remaining,Math.max(0,3-used));
    assert.equal(count.asset,'ui_play_minidigit.dds');
    assert.equal(count.digits.length,1);
    assert.equal(count.digits[0].digit,count.remaining);
    assert.equal(count.digits[0].left,168.5);
    assert.equal(count.digits[0].top,71.5);
    assert.equal(count.digits[0].width,11);
    assert.equal(count.digits[0].height,11);
    assert.deepEqual([count.digits[0].v0,count.digits[0].v1],[0,0.5]);
  }
  assert.throws(()=>sectorMercenaryCountLayout(contract,-1),/Invalid mercenary activation count/);
  // 0x609280 -> 0x5c40d0: fixed local mercenary HUD plate at (210, 62), hidden if inactive/dead or non-mercenary.
  const activeMerc={id:128,active:true,state:'idle',hp:80,maxHp:100,name:mercDef.name,definition:mercDef};
  const hudPlate=sectorMercenaryHudPlate(contract,activeMerc);
  assert.equal(hudPlate.visible,true);
  assert.equal(hudPlate.boss,false);
  assert.equal(hudPlate.gauge,1);
  assert.deepEqual(hudPlate.rect,{left:163.5,top:51.5,width:91,height:19,gaugeLeft:4,gaugeTop:3,gaugeWidth:84,gaugeHeight:14,textLeft:4.5,textTop:3.5});
  assert.equal(sectorMercenaryHudPlate(contract,{...activeMerc,active:false}).visible,false);
  assert.equal(sectorMercenaryHudPlate(contract,{...activeMerc,state:'dead'}).visible,false);
  assert.equal(sectorMercenaryHudPlate(contract,{...activeMerc,id:0}).visible,false);
});

test('createSectorChat mounts All/Whisper/Guild upward dropdown at [500,581,595,601] and switches mode',t=>{
  const makeNode=(tag)=>{
    const listeners=new Map();
    const node={
      tagName:tag.toUpperCase(),
      style:{},
      children:[],
      dataset:{},
      attributes:{},
      className:'',
      hidden:false,
      value:'',
      textContent:'',
      append(...items){
        for(const item of items){
          item.parentNode=node;
          node.children.push(item);
        }
      },
      setAttribute(k,v){node.attributes[k]=String(v);},
      getAttribute(k){return node.attributes[k];},
      addEventListener(type,fn){
        if(!listeners.has(type))listeners.set(type,[]);
        listeners.get(type).push(fn);
      },
      dispatchEvent(ev){
        for(const fn of listeners.get(ev.type)??[])fn(ev);
      },
      contains(target){
        let cur=target;
        while(cur){if(cur===node)return true;cur=cur.parentNode;}
        return false;
      },
      focus(){},
      setSelectionRange(){},
      classList:{
        _set:new Set(),
        toggle(c,on){if(on)this._set.add(c);else this._set.delete(c);},
        contains(c){return this._set.has(c);},
      },
      clientHeight:60,
      scrollHeight:60,
      scrollTop:0,
    };
    return node;
  };
  const prevDoc=globalThis.document;
  t.after(()=>{globalThis.document=prevDoc;});
  globalThis.document={createElement:tag=>makeNode(tag),activeElement:null};

  const mount=makeNode('div');
  const chat=createSectorChat(mount,{inGuild:true,onSend:()=>{},onOpen:()=>{},onClose:()=>{},onError:()=>{}});
  const root=mount.children[0];
  const modeRoot=root.children.find(c=>c.className==='sector-chat-mode');
  assert.ok(modeRoot);
  const [field,arrow,menu]=modeRoot.children;
  assert.deepEqual([field.style.left,field.style.top,field.style.width,field.style.height],['500px','581px','74px','17px']);
  assert.deepEqual([arrow.style.left,arrow.style.top,arrow.style.width,arrow.style.height],['574px','580px','21px','21px']);
  assert.equal(menu.hidden,true);
  assert.deepEqual([menu.style.left,menu.style.top,menu.style.width,menu.style.height],['502px','534px','93px','45px']);
  assert.equal(chat.getMode(),'all');
  assert.equal(menu.children.length,3);

  field.onclick();
  assert.equal(menu.hidden,false);
  assert.equal(field.getAttribute('aria-expanded'),'true');

  menu.children[2].onclick();
  assert.equal(chat.getMode(),'guild');
  assert.equal(menu.hidden,true);
  assert.equal(field.getAttribute('aria-label'),'Chat mode, Guild');

  arrow.onclick();
  assert.equal(menu.hidden,false);
  modeRoot.dispatchEvent({type:'keydown',key:'Escape',preventDefault(){},stopPropagation(){}});
  assert.equal(menu.hidden,true);
});

test('createSectorChat enforces whisper targeting without hiding All log lines when picking a peer',async t=>{
  const makeNode=(tag)=>{
    const listeners=new Map();
    const node={
      tagName:tag.toUpperCase(),
      style:{},
      children:[],
      dataset:{},
      attributes:{},
      className:'',
      hidden:false,
      value:'',
      textContent:'',
      append(...items){
        for(const item of items){
          item.parentNode=node;
          node.children.push(item);
        }
      },
      replaceChildren(...items){
        node.children=[];
        node.append(...items);
      },
      setAttribute(k,v){node.attributes[k]=String(v);},
      getAttribute(k){return node.attributes[k];},
      addEventListener(type,fn){
        if(!listeners.has(type))listeners.set(type,[]);
        listeners.get(type).push(fn);
      },
      dispatchEvent(ev){
        for(const fn of listeners.get(ev.type)??[])fn(ev);
      },
      contains(target){
        let cur=target;
        while(cur){if(cur===node)return true;cur=cur.parentNode;}
        return false;
      },
      focus(){},
      setSelectionRange(){},
      classList:{
        _set:new Set(),
        toggle(c,on){if(on)this._set.add(c);else this._set.delete(c);},
        contains(c){return this._set.has(c);},
      },
      clientHeight:60,
      scrollHeight:60,
      scrollTop:0,
    };
    return node;
  };
  const prevDoc=globalThis.document;
  t.after(()=>{globalThis.document=prevDoc;});
  globalThis.document={createElement:tag=>makeNode(tag),activeElement:null};

  const sent=[];
  const errors=[];
  const newMessages=[];
  const mount=makeNode('div');
  const chat=createSectorChat(mount,{
    inGuild:true,
    getTargets:()=>({inGuild:true,names:['Wingmate']}),
    onSend:(message,mode,recipient)=>sent.push({message,mode,recipient}),
    onOpen:()=>{},
    onClose:()=>{},
    onError:err=>errors.push(err.message),
    onMessage:message=>newMessages.push(message.sequence),
  });
  const root=mount.children[0];
  const history=root.children.find(c=>c.className==='sector-chat-history');
  const modeRoot=root.children.find(c=>c.className==='sector-chat-mode');
  const input=root.children.find(c=>c.className==='sector-chat-input');
  const [field,,menu]=modeRoot.children;

  const historyMessages=[
    {sequence:1,text:'[AllUser] hi',color:0},
    {sequence:2,text:'[Wingmate]Whisper : psst',color:3,whisper:true},
  ];
  chat.update(historyMessages,{historyOnly:true});
  chat.update(historyMessages);
  assert.deepEqual(newMessages,[]);
  assert.equal(history.children.length,2);
  assert.deepEqual(history.children.map(r=>r.hidden),[false,false]);

  // Switch to Whisper with no target -> filters to whisper only, and blocks send cleanly
  field.onclick();
  menu.children[1].onclick();
  assert.deepEqual(history.children.map(r=>r.hidden),[true,false]);
  const enter={code:'Enter',isComposing:false,repeat:false,preventDefault(){}};
  chat.keydown(enter);
  input.value='hello';
  chat.keydown(enter);
  assert.deepEqual(errors,['This player is not logged in.']);
  assert.equal(sent.length,0);
  // Inline error row is appended and remains visible even under the Whisper filter
  assert.equal(history.children.length,3);
  assert.equal(history.children[2].className,'sector-chat-error-line');
  assert.deepEqual(history.children.map(r=>r.hidden),[true,false,false]);

  // Switch back to All, then pick peer Wingmate -> keeps All messages visible and sends whisper
  field.onclick();
  menu.children[0].onclick();
  assert.deepEqual(history.children.map(r=>r.hidden),[false,false,false]);
  field.onclick();
  menu.children[3].onclick();
  assert.deepEqual(history.children.map(r=>r.hidden),[false,false,false]);
  chat.keydown(enter);
  input.value='watch left';
  chat.keydown(enter);
  await Promise.resolve();
  assert.deepEqual(sent,[{message:'watch left',mode:'whisper',recipient:'Wingmate'}]);

  // Switch to Whisper filter -> retains lastWhisperRecipient 'Wingmate' and shows target name
  field.onclick();
  menu.children[1].onclick();
  assert.deepEqual(history.children.map(r=>r.hidden),[true,false,false]);
  assert.equal(field.getAttribute('aria-label'),'Chat mode, Whisper to Wingmate');
  chat.keydown(enter);
  input.value='follow up';
  chat.keydown(enter);
  await Promise.resolve();
  assert.deepEqual(sent,[
    {message:'watch left',mode:'whisper',recipient:'Wingmate'},
    {message:'follow up',mode:'whisper',recipient:'Wingmate'},
  ]);
  const liveRow={sequence:3,text:'[Wingmate] lol',color:0};
  chat.update([liveRow]);
  chat.update([liveRow]);
  assert.deepEqual(newMessages,[3]);
});

test('native waiting-for-players box (0x5bb866) exports ui_play_wait.tga 480x102 and formats 4x2 loaded slots',()=>{
  const battleUi=JSON.parse(fs.readFileSync(new URL('../assets/ui/battle-ui.json',import.meta.url),'utf8'));
  const entry=battleUi[NATIVE_WAIT_BOX_ASSET];
  assert.ok(entry,'ui_play_wait.tga must be indexed in battle-ui.json');
  assert.equal(entry.url,NATIVE_WAIT_BOX_URL);
  assert.equal(entry.width,480);
  assert.equal(entry.height,102);
  const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));
  assert.equal(png.readUInt32BE(16),480);
  assert.equal(png.readUInt32BE(20),102);
  assert.deepEqual(NATIVE_WAIT_BOX_RECT,[160,250,480,102]);
  assert.equal(NATIVE_WAIT_PLAYER_SLOTS.length,8);
  const players=[
    {slot:5,name:'SlotFive'},
    {slot:0,name:'HostBot'},
    {slot:1,name:'WingBot'},
  ];
  const state=nativeWaitingPlayersState(players,[5],{localSlot:0,localReady:true});
  assert.equal(state.asset,'ui_play_wait.tga');
  assert.equal(state.visible,true);
  assert.deepEqual(state.rect,[160,250,480,102]);
  assert.deepEqual(state.slots,[
    {slot:0,name:'HostBot',x:186,y:300,loaded:true,color:NATIVE_WAIT_COLOR_LOADED,shadow:[185,301,'#000000']},
    {slot:1,name:'WingBot',x:301,y:300,loaded:false,color:NATIVE_WAIT_COLOR_LOADING,shadow:[300,301,'#000000']},
    {slot:5,name:'SlotFive',x:301,y:323,loaded:true,color:NATIVE_WAIT_COLOR_LOADED,shadow:[300,324,'#000000']},
  ]);
});

test('waiting box displays during loading state in both solo and multiplayer rosters (0x5bb866, 0x57510c)',()=>{
  const local={slot:3,name:'Local'},peer={slot:5,name:'Peer'},other={slot:7,name:'Other'};
  const state=(players,loadedSlots,localReady=true)=>nativeWaitingPlayersState(players,loadedSlots,{localSlot:3,localReady});
  assert.equal(state([],[],false).visible,false);
  const soloLoading=state([local],[],false);
  assert.equal(soloLoading.visible,true,'Solo loading shows wait box with gray local name');
  assert.equal(soloLoading.slots[0].color,NATIVE_WAIT_COLOR_LOADING);
  const soloReady=state([local],[],true);
  assert.equal(soloReady.visible,true,'Solo ready keeps wait box with white local name until 0x2f24 start');
  assert.equal(soloReady.slots[0].color,NATIVE_WAIT_COLOR_LOADED);
  assert.equal(state([local,peer],[],false).visible,true);
  assert.equal(state([local,peer],[peer.slot],false).visible,true);
  const multi=state([local,peer,other],new Set([peer.slot]),true);
  assert.equal(multi.visible,true);
  assert.deepEqual(multi.slots.map(s=>[s.slot,s.loaded,s.color]),[
    [3,true,NATIVE_WAIT_COLOR_LOADED],
    [5,true,NATIVE_WAIT_COLOR_LOADED],
    [7,false,NATIVE_WAIT_COLOR_LOADING],
  ]);
});
