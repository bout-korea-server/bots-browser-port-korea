import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {MainHudTimeline,playerPlateState,resolveSpectatorSlot,updateMainHudHealthAccessibility} from '../src/sector-feedback.js';
import {nativeTransformRecharge,nativeSectorTransformHitGain} from '../src/sector-combat.js';
const contract=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/combat-labels.json',import.meta.url),'utf8'));
const state=(hp=1000,transformGauge=0,maxTransformGauge=1000)=>({hp,maxHp:1000,transformGauge,maxTransformGauge});

test('main HUD reports the watched health through target changes and local recovery',()=>{
  const timeline=new MainHudTimeline(contract);
  const rootAttributes=new Map(),lifeAttributes=new Map();
  const hud={
    root:{setAttribute:(name,value)=>rootAttributes.set(name,value)},
    life:{setAttribute:(name,value)=>lifeAttributes.set(name,value)},
  };
  const local={slot:0,name:'Local',hp:0,maxHp:1000,dead:true};
  const first={slot:2,name:'First',hp:321,maxHp:800};
  const second={slot:5,name:'Second',hp:500,maxHp:1200};
  const players=[local,first,second];
  let observedSlot=local.slot;
  function draw(expected,expectedPercent){
    observedSlot=resolveSpectatorSlot({localSlot:local.slot,observedSlot,localDead:local.dead,players});
    const source=players.find(player=>player.slot===observedSlot);
    const {life}=timeline.draw({...state(),...source});
    updateMainHudHealthAccessibility(hud,source);
    assert.equal(observedSlot,expected.slot);
    assert.equal(life.percent,expectedPercent);
    assert.equal(rootAttributes.get('aria-label'),`${expected.name} HP ${expected.hp}/${expected.maxHp}`);
    assert.equal(lifeAttributes.get('aria-valuenow'),String(expected.hp));
    assert.equal(lifeAttributes.get('aria-valuemax'),String(expected.maxHp));
  }
  draw(first,40);
  first.wsDisconnected=true;
  draw(second,41);
  Object.assign(local,{hp:750,dead:false});
  draw(local,75);
});

test('main HP uses native76/30 thresholds independently of overhead76/35 colors',()=>{
  const hud=new MainHudTimeline(contract);
  for(const [hp,percent,gauge]of [[1000,100,1],[760,76,1],[759,75,2],[350,35,2],[320,32,2],[300,30,2],[299,29,3],[0,0,3]]){
    const {life}=hud.draw(state(hp));assert.equal(life.percent,percent);assert.equal(life.gauge,gauge);assert.equal(life.asset,contract.mainHud.lifeAssets[gauge-1]);
  }
  assert.equal(playerPlateState(contract,state(320)).gauge,3);assert.equal(hud.draw(state(320)).life.gauge,2);
});

test('main HUD maps native half-pixel frame, life and transformation rectangles',()=>{
  const hud=new MainHudTimeline(contract),layout=hud.draw(state());
  for(const [key,expected]of [['background',[9.5,9.5,305,57]],['life',[72.5,22.5,232,11]],['transform',[68.5,39.5,173,6]]]){
    const rect=layout[key];assert.deepEqual([rect.left,rect.top,rect.width,rect.height],expected);
  }
  assert.equal(layout.life.fillWidth,232);assert.equal(layout.transform.fillWidth,0);
});

test('main HP crop keeps fractional source ratios and stays visible with zeroHP after death',()=>{
  const hud=new MainHudTimeline(contract),life=hud.draw(state(759)).life;
  assert.equal(life.fillWidth,Math.fround(232*.759));assert.equal(life.ratio,Math.fround(.759));assert.notEqual(life.fillWidth,232*.75);
  assert.equal(hud.draw({...state(0),deathComplete:true}).life.visible,true);
  assert.equal(hud.draw(state(0)).life.fillWidth,0);
  assert.equal(hud.draw({...state(),maxHp:0}).life.visible,false);
});

test('transformation display truncates stored charge while combat recharge retains native fractions',()=>{
  const cfg=contract.mainHud.transformGauge,hud=new MainHudTimeline(contract);
  assert.equal(cfg.denominator,1000);assert.equal(cfg.passiveRate,.699999988079071);
  const first=nativeTransformRecharge(cfg,0,1000),second=nativeTransformRecharge(cfg,first,1000);
  assert.equal(first,.699999988079071);assert.equal(second,1.399999976158142);
  assert.equal(hud.draw(state(1000,first)).transform.fillWidth,0);
  assert.equal(hud.draw(state(1000,second)).transform.fillWidth,Math.fround(173/1000));
  assert.equal(hud.draw(state(1000,100.999)).transform.fillWidth,Math.fround(17.3));
  let charge=0;for(let i=0;i<2000;i++)charge=nativeTransformRecharge(cfg,charge,1000);
  assert.equal(charge,1000);assert.equal(nativeTransformRecharge(cfg,999.9,1000),1000);
  assert.equal(nativeTransformRecharge(cfg,0,2000),second);
});

test('full transformation art uses the previous draw cache and native persistent alternation phase',()=>{
  const hud=new MainHudTimeline(contract),draw=charge=>hud.draw(state(1000,charge,10)).transform.asset;
  const [normal,ready]=contract.mainHud.transformAssets;
  assert.equal(draw(9),normal);assert.equal(draw(10),normal,'The branch precedes the charge-cache update');
  assert.equal(draw(10),ready);assert.equal(draw(10),normal);
  assert.equal(draw(5),ready,'The branch still sees the previous full cache on the falling draw');
  assert.equal(draw(10),normal);assert.equal(draw(10),normal,'A below-full draw preserves the previous phase');assert.equal(draw(10),ready);
  hud.reset();assert.equal(draw(10),normal);assert.equal(draw(10),ready);
});

test('missing or zero transformation capacity hides its gauge without guessing a server stat',()=>{
  const hud=new MainHudTimeline(contract);
  for(const capacity of [null,0,NaN])assert.equal(hud.draw(state(1000,0,capacity)).transform.visible,false);
  for(const capacity of [0,-1,NaN])assert.throws(()=>nativeTransformRecharge(contract.mainHud.transformGauge,0,capacity),/gauge state/);
});

test('Sector hit gauge events preserve the native intermediate float32 capacity ratio and saturation',()=>{
  const cfg=contract.mainHud.transformGauge;
  assert.equal(cfg.sectorMode,2);assert.deepEqual(cfg.eventKinds,{outgoing:3,incoming:4});assert.equal(cfg.eventScale,10);
  for(const kind of [3,4]){
    assert.equal(nativeSectorTransformHitGain(cfg,0,1000,kind),10);
    assert.equal(nativeSectorTransformHitGain(cfg,0,12345,kind),123.45000457763672);
    assert.notEqual(nativeSectorTransformHitGain(cfg,0,12345,kind),Math.fround(12345*.01),'The capacity ratio is stored before multiplication');
    assert.equal(nativeSectorTransformHitGain(cfg,999,1000,kind),1000);
    assert.equal(nativeSectorTransformHitGain(cfg,1000,1000,kind),1000);
  }
  assert.throws(()=>nativeSectorTransformHitGain(cfg,0,1000,1),/Unsupported Sector/);
  for(const capacity of [0,-1,NaN])assert.throws(()=>nativeSectorTransformHitGain(cfg,0,capacity,3),/gauge state/);
});

test('main HUD background, all HP tiers and both transformation textures retain original identities',()=>{
  const ui=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  for(const [name,width,height]of [[contract.mainHud.backgroundAsset,305,57],...contract.mainHud.lifeAssets.map(name=>[name,232,11]),...contract.mainHud.transformAssets.map(name=>[name,173,6])]){
    const entry=ui[name],sourceUrl=new URL('../../Bots/'+entry.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
    }
    assert.equal(entry.width,width);assert.equal(entry.height,height);
    const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));assert.equal(png.readUInt32BE(16),width);assert.equal(png.readUInt32BE(20),height);
  }
});
