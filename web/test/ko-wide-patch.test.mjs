import test from 'node:test';
import assert from 'node:assert/strict';
import {isChatText,decodeChatText} from '../src/ko-wire.js';
import {encodeChatPacket,encodeChatWhisper,decodeChatWhisper,tradeChatPacket} from '../server/native-wire.mjs';
import {wideLogicalWidth,safePixelRatio} from '../src/webgl-resolution.js';
import {validateUiProfile,applyUiOverrides,uiKey} from '../src/ui-overrides.js';
import {koManifestText} from '../src/ko-text.js';
test('Korean chat, whisper and trade wire round trip',()=>{
  const message='[한글] 안녕하세요 뷁';
  assert.equal(decodeChatText(encodeChatPacket(message).subarray(6)),message);
  assert.equal(decodeChatText(tradeChatPacket('한글 채팅')),'한글 채팅');
  const w=encodeChatWhisper('한글','친구','안녕'),hdr=Buffer.alloc(4);
  hdr.writeUInt16LE(1);hdr.writeUInt16LE(w.readUInt16LE(0),2);
  assert.equal(decodeChatWhisper(Buffer.concat([hdr,w.subarray(17)])).text,'[한글]Whisper : 안녕');
  assert.equal(isChatText('한글',4),true);assert.equal(isChatText('한글',3),false);
  assert.equal(isChatText('hi\n안녕',100),false);
});
test('wide camera keeps vertical logical scale and GPU budget',()=>{
  assert.equal(wideLogicalWidth(1920,1440),1066);
  assert.equal(wideLogicalWidth(0,0),800);
  assert.equal(wideLogicalWidth(1080,1080),800);
  assert.ok(safePixelRatio({},1800,600,4)**2*1800*600<=3500001);
});
test('UI profile moves hitbox and sprite together, validates assets and translation',()=>{
  const m={layouts:{l:{sections:{s:[{rect:[10,20,30,40],draw:[11,22],texture:'old'}]}}},images:{old:{},new:{}},strings:{1:'Text'}};
  const id=uiKey('l','s',0),p=validateUiProfile({serverName:'테스트',positions:{[id]:{x:100,y:90,texture:'new'}},backgrounds:{login:'old',room:'missing'},strings:{1:'한글',2:'bad'}},m);
  assert.equal(p.backgrounds.room,undefined);assert.equal(p.strings[2],undefined);
  applyUiOverrides(m,p);assert.deepEqual(m.layouts.l.sections.s[0].rect,[100,90,120,110]);assert.deepEqual(m.layouts.l.sections.s[0].draw,[101,92]);assert.equal(koManifestText(23,''),'자기 자신에게 귓속말을 보낼 수 없습니다.');
});
