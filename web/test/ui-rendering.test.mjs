import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {paintSpriteFrame} from '../src/ui-sprites.js';
import {nativeStagePlacement} from '../src/native-ui-layout.js';
import {trackWebGLResolution} from '../src/webgl-resolution.js';

const read=path=>readFileSync(new URL(path,import.meta.url));

test('Shop price, level and duration sprites keep their source rectangles and smooth scaling',()=>{
  const image={naturalWidth:120,naturalHeight:24};
  const draws=[];
  const context={drawImage(...args){draws.push(args);}};
  const canvas={getContext:()=>context};
  paintSpriteFrame(canvas,image,12,12,10,2,17);
  assert.equal(context.imageSmoothingEnabled,true);
  assert.deepEqual(draws.pop(),[image,84,12,12,12,0,0,12,12]);
  const units={naturalWidth:16,naturalHeight:60};
  paintSpriteFrame(canvas,units,16,13,1,5,1);
  assert.deepEqual(draws.pop(),[units,0,12,16,12,0,0,16,13]);
  assert.deepEqual([canvas.width,canvas.height],[16,13]);
});

test('WebGL uses the fitted physical resolution and releases resize listeners on disposal',()=>{
  const stage=new EventTarget(),view=Object.assign(new EventTarget(),{devicePixelRatio:2});
  let bounds={width:1200,height:900};
  const ratios=[];
  const renderer={domElement:{closest:()=>stage,ownerDocument:{defaultView:view},getBoundingClientRect:()=>bounds},
    setPixelRatio:ratio=>ratios.push(ratio)};
  const dispose=trackWebGLResolution(renderer,800,600);
  stage.dispatchEvent(new Event('stage-fit'));
  assert.deepEqual(ratios,[2]);
  bounds={width:960,height:720};
  stage.dispatchEvent(new Event('stage-fit'));
  view.devicePixelRatio=1;
  view.dispatchEvent(new Event('resize'));
  assert.deepEqual(ratios,[2,1.2]);
  dispose();
  bounds={width:800,height:600};
  stage.dispatchEvent(new Event('stage-fit'));
  view.dispatchEvent(new Event('resize'));
  assert.deepEqual(ratios,[2,1.2]);
});

test('fit fills the limiting viewport axis at any device pixel ratio',()=>{
  for(const [rect,dpr] of [
    [{left:0,top:0,width:1920,height:1052},1],
    [{left:0.25,top:7.5,width:1351,height:999},1.25],
    [{left:0,top:0,width:1024,height:725},2],
    [{left:0,top:0,width:640,height:500},1]
  ]){
    const {zoom,left,top}=nativeStagePlacement(rect,dpr);
    assert.equal(zoom,Math.min(rect.width/800,rect.height/600));
    assert.ok(left>=0&&left+800*zoom<=rect.width+1e-8);
    assert.ok(top>=0&&top+600*zoom<=rect.height+1e-8);
    assert.ok(Math.abs(left-(rect.width-800*zoom)/2)<=1/dpr);
    assert.ok(Math.abs(top-(rect.height-600*zoom)/2)<=1/dpr);
  }
  const client=read('../src/client.js').toString();
  assert.match(client,/game\.style\.zoom=zoom/);
  assert.match(client,/game\.style\.transform=fillX>1/);
  assert.match(client,/screen==='sector'\|\|mode==='4:3'\?1/);
});

