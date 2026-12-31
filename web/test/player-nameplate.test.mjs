import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {playerPlateState,playerPlateAnchor,playerPlateLayout} from '../src/sector-feedback.js';
const read=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
const contract=read('combat-labels');

test('player overhead health uses native integer76/35 tiers independently of fractional fill',()=>{
  for(const [hp,percent,gauge]of [[1000,100,1],[760,76,1],[759,75,2],[350,35,2],[349,34,3],[0,0,3]]){
    const state=playerPlateState(contract,{hp,maxHp:1000});
    assert.equal(state.visible,true);assert.equal(state.percent,percent);assert.equal(state.gauge,gauge);assert.equal(state.fillWidth,Math.fround(84*hp/1000));
  }
  const fraction=playerPlateState(contract,{hp:49,maxHp:65});assert.equal(fraction.percent,75);assert.equal(fraction.fillWidth,63.32307815551758);
});

test('player plates retain zeroHP during the death clip and honor terminal presence flags',()=>{
  assert.equal(playerPlateState(contract,{hp:0,maxHp:1000}).visible,true);
  assert.equal(playerPlateState(contract,{hp:0,maxHp:1000,deathComplete:true}).visible,false);
  assert.equal(playerPlateState(contract,{hp:1000,maxHp:1000,removed:true}).visible,false);
  assert.equal(playerPlateState(contract,{hp:1000,maxHp:1000,active:false}).visible,false);
  for(const maxHp of [0,NaN,Infinity])assert.equal(playerPlateState(contract,{hp:0,maxHp}).visible,false);
});

test('all starter player plates use displayed position plus normal BON height plus35',()=>{
  for(const [stem,height]of [['hs',108],['az',118],['gr',100]]){
    const model=read('sector-'+stem),actor={x:12,y:43,z:-17};
    assert.deepEqual(playerPlateAnchor(contract,actor,model.motion),{x:12,y:43+height+35,z:-17});
    assert.deepEqual(playerPlateAnchor(contract,{...actor,y:143,displayOffset:{x:2,y:7,z:-3}},model.motion),{x:14,y:143+7+height+35,z:-20});
  }
  assert.deepEqual(playerPlateAnchor(contract,{x:100.0000001,y:20.0000001,z:-50.0000001},{bodyHeight:108}),{x:100,y:163,z:-50});
  assert.throws(()=>playerPlateAnchor(contract,{x:0,y:0,z:0},{}),/recovered player body height/);
});

test('player plate, gauge, name and level tag preserve native integer and half-pixel rectangles',()=>{
  const layout=playerPlateLayout(contract,400,300,1);
  assert.deepEqual(layout.plate,{left:353.5,top:289.5,width:91,height:19});
  assert.deepEqual(layout.gauge,{left:357.5,top:292.5,width:84,height:14});
  assert.deepEqual(layout.text,{left:358,top:293,width:84,height:14});
  assert.deepEqual(layout.levelTag,{left:377.5,top:306.5,width:23,height:15});
  assert.deepEqual([layout.digits[0].left,layout.digits[0].top,layout.digits[0].width,layout.digits[0].height],[403.5,308.5,11,11]);
});

test('native level digits overlap by5, center their6-pixel advance and use the low level byte',()=>{
  for(const [level,text,lefts]of [[1,'1',[403.5]],[10,'10',[400.5,406.5]],[100,'100',[397.5,403.5,409.5]],
    [255,'255',[397.5,403.5,409.5]],[256,'0',[403.5]],[257,'1',[403.5]],[65535,'255',[397.5,403.5,409.5]]]){
    const {digits}=playerPlateLayout(contract,400,300,level);
    assert.equal(digits.map(r=>r.digit).join(''),text);assert.deepEqual(digits.map(r=>r.left),lefts);
    for(const rect of digits){
      assert.equal(rect.u0,Math.fround(rect.digit*Math.fround(.1)));assert.equal(rect.u1,Math.fround((rect.digit+1)*Math.fround(.1)));
      assert.equal(rect.v0,0);assert.equal(rect.v1,.5,'The native level font selects only the upper half of the source atlas');
    }
  }
});

test('player world plates truncate projected centers and keep offscreen rectangles unclamped',()=>{
  const layout=playerPlateLayout(contract,399.9,299.9,10);
  assert.equal(layout.plate.left,352.5);assert.equal(layout.plate.top,288.5);assert.equal(layout.text.left,357);
  const offscreen=playerPlateLayout(contract,-25.9,-10.9,1);assert.equal(offscreen.plate.left,-71.5);assert.equal(offscreen.plate.top,-20.5);
  for(const [x,y]of [[NaN,0],[0,Infinity]])assert.equal(playerPlateLayout(contract,x,y,1),null);
  for(const level of [-1,.5,65536,NaN])assert.throws(()=>playerPlateLayout(contract,400,300,level),/player level/);
});

test('player plate art, all health tiers, level tag and digit atlas preserve original source identities',()=>{
  const ui=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  for(const [name,width,height]of [[contract.playerPlate.plateAsset,92,20],...contract.playerPlate.gaugeAssets.map(name=>[name,85,15]),
    [contract.playerPlate.levelTagAsset,24,16],[contract.playerPlate.levelDigitsAsset,120,24]]){
    const entry=ui[name],sourceUrl=new URL('../../Bots/'+entry.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
    }
    assert.equal(entry.width,width);assert.equal(entry.height,height);
    const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.equal(png.readUInt32BE(16),width);assert.equal(png.readUInt32BE(20),height);
  }
});
