import test from 'node:test';
import assert from 'node:assert/strict';
import {createRoom,decodeCreateRoom,joinRoom,decodeRoomJoinOrUpdate,roomPasswordUpdate,decodeRoomPasswordUpdate} from '../server/native-wire.mjs';
import {koreanAccountCredentials} from '../server/ko-account.mjs';
import {decodeDdsRgba} from '../src/dds-uncompressed.js';
import {koText,koMapName,koItemName} from '../src/ko-text.js';
test('room title/password preserve CP949 bytes at every gateway boundary',()=>{
 const name='한글방 테스트',password='비밀번호';
 assert.equal(decodeCreateRoom(createRoom(name,password,2)).name,name);
 assert.equal(decodeCreateRoom(createRoom(name,password,2)).password,password);
 assert.equal(decodeRoomJoinOrUpdate(joinRoom(1,name,password)).name,name);
 assert.equal(decodeRoomPasswordUpdate(roomPasswordUpdate(1,'test',password)).password,password);
 assert.throws(()=>createRoom('한',password,2));assert.throws(()=>createRoom('한글방','가나다라마바사',2));
});
test('Korean credentials map consistently without changing ordinary accounts',()=>{
 const a=koreanAccountCredentials('한글아이디','비밀번호',{register:true}),b=koreanAccountCredentials('한글아이디','비밀번호');
 assert.deepEqual(a,b);assert.match(a.username,/^[a-z0-9_]{20}$/);assert.equal(a.password.length,32);assert.equal(a.displayUsername,'한글아이디');
 assert.deepEqual(koreanAccountCredentials('existing','Pass123'),{username:'existing',password:'Pass123',displayUsername:'existing'});
 assert.throws(()=>koreanAccountCredentials(a.username,'abc',{register:true}));
});
test('single-level DDS BC1 decodes to visible uncompressed RGBA',()=>{
 const bytes=new Uint8Array(136),v=new DataView(bytes.buffer);
 v.setUint32(0,0x20534444,true);v.setUint32(4,124,true);v.setUint32(12,4,true);v.setUint32(16,4,true);
 bytes.set([68,88,84,49],84);v.setUint16(128,0xf800,true);
 const image=decodeDdsRgba(bytes);assert.equal(image.width,4);assert.equal(image.height,4);
 assert.deepEqual([...image.data.slice(0,4)],[255,0,0,255]);assert.throws(()=>decodeDdsRgba(bytes.subarray(0,131)));
});
test('known UI text translates while item IDs remain unchanged',()=>{
 assert.equal(koMapName('[Lv10]Data-Mine'),'[Lv10] 데이터 광산');assert.equal(koItemName('GoldLion'),'황금 사자');
 assert.equal(koText('Coins are charged on the account website.'),'코인은 계정 웹사이트에서 충전할 수 있습니다.');
});
import {validateUiProfile,applyUiOverrides,uiKey} from '../src/ui-overrides.js';
test('visual editor allows safe extra images and aspect-bounded size while blocking unsafe action/URLs',()=>{
 const m={layouts:{login:{sections:{buttons:[{name:'Connection',rect:[0,0,100,30],texture:'old'}]}}},images:{old:{},new:{}},strings:{}};
 const id=uiKey('login','buttons',0);
 const profile=validateUiProfile({fontSize:999,positions:{[id]:{x:10,y:20,w:120,h:40,texture:'new',textureData:'data:image/svg+xml;base64,AAAA'}},extras:[{screen:'sector',x:20,y:30,w:100,h:30,action:'shop',image:'javascript:alert(1)',map:'2:10'},{screen:'login',x:795,y:595,w:100,h:30,action:'fullscreen',image:'data:image/png;base64,AAAA'}]},m);
 assert.equal(profile.fontSize,14);assert.equal(profile.positions[id].textureData,undefined);
 assert.equal(profile.extras[0].action,'none');assert.equal(profile.extras[0].image,undefined);
 assert.equal(profile.extras[1].w,5);assert.equal(profile.extras[1].action,'fullscreen');
 applyUiOverrides(m,profile);assert.deepEqual(m.layouts.login.sections.buttons[0].rect,[10,20,130,60]);
});
