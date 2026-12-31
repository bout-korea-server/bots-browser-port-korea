import test from 'node:test';
import assert from 'node:assert/strict';
import {isSpectatorCameraKey,resolveSpectatorSlot} from '../src/sector-feedback.js';
import {NativeSectorCameraTracker} from '../src/native-scene.js';
import {captureSectorScreenshot,sectorScreenshotFilename} from '../src/sector-screenshot.js';

test('observer arrows pick the nearest eligible player beyond the native directional threshold',()=>{
  const player=(slot,x,z,y=0,extra={})=>({slot,x,y,z,hp:250,...extra});
  const players=[
    player(7,110,0,300),player(6,0,-130),player(0,120,0),player(5,101,0,0,{wsDisconnected:true}),
    player(4,180,0),player(2,0,0),player(3,100,0),player(1,-120,140),
  ];
  const state={localSlot:0,localDead:true,observedSlot:2,players};
  const target=key=>resolveSpectatorSlot({...state,key});
  assert.equal(target('ArrowRight'),4);
  assert.equal(target('ArrowLeft'),1);
  assert.equal(target('ArrowUp'),1);
  assert.equal(target('ArrowDown'),6);
  assert.equal(target('Space'),3);
  assert.equal(resolveSpectatorSlot({...state,observedSlot:7,key:'Space'}),1);
  assert.equal(resolveSpectatorSlot({...state,observedSlot:1,key:'ArrowUp'}),1);
  const disconnected=[player(0,120,0),player(2,0,0,0,{wsDisconnected:true})];
  assert.equal(resolveSpectatorSlot({...state,players:disconnected}),0);
  assert.equal(resolveSpectatorSlot({...state,localDead:false,key:'Space'}),0);
  assert.equal(isSpectatorCameraKey('Space'),true);
  assert.equal(isSpectatorCameraKey('KeyG'),false);
});

test('a spectator target switch snaps the camera before resuming normal vertical tracking',()=>{
  const tracker=new NativeSectorCameraTracker();
  tracker.update({x:200,y:350,z:1000},{snap:true});
  assert.deepEqual(tracker.target,{x:200,y:350,z:1000});
  tracker.update({x:200,y:410,z:1000});
  assert.equal(tracker.target.y,370);
});

test('screenshot copies the current frame before JPEG encoding and downloads a timestamped file',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const source={width:1600,height:1200};
  const date=new Date(2026,10,23,15,4,9);
  const image=new Blob(['rendered image'],{type:'image/jpeg'});
  const events=[];
  let finishEncoding;
  const canvas={
    getContext(type){
      assert.equal(type,'2d');
      return {drawImage(...args){assert.deepEqual(args,[source,0,0]);events.push('copy');}};
    },
    toBlob(callback,type){
      assert.equal(type,'image/jpeg');
      events.push('encode');
      finishEncoding=callback;
    },
  };
  const link={click(){events.push('download');}};
  const doc={createElement:tag=>tag==='a'?link:canvas};
  const urls={
    createObjectURL(blob){assert.equal(blob,image);return 'blob:game-frame';},
    revokeObjectURL(url){assert.equal(url,'blob:game-frame');events.push('revoke');},
  };
  const capture=captureSectorScreenshot(source,date,doc,urls);
  assert.deepEqual(events,['copy','encode']);
  assert.deepEqual([canvas.width,canvas.height],[1600,1200]);
  finishEncoding(image);
  await capture;
  assert.equal(link.download,'2026_11_23_15_04_09.jpg');
  assert.equal(link.href,'blob:game-frame');
  assert.deepEqual(events,['copy','encode','download']);
  t.mock.timers.tick(1000);
  assert.deepEqual(events,['copy','encode','download','revoke']);
  assert.equal(sectorScreenshotFilename(new Date(2026,0,2,0,0,0)),'2026_01_02_00_00_00.jpg');
});

test('screenshot reports encoding failure without creating a download',async()=>{
  const canvas={getContext:()=>({drawImage(){}}),toBlob:callback=>callback(null)};
  const doc={createElement(tag){assert.equal(tag,'canvas');return canvas;}};
  await assert.rejects(captureSectorScreenshot({width:800,height:600},new Date(),doc,{}),/Could not encode/);
});
