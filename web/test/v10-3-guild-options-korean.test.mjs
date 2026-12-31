import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import {koDialogText,koNativeMessage,koProfileText} from '../src/ko-text.js';
const strings=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8')).strings;
test('saved English profile strings use the Korean source while Korean customizations are preserved',()=>{
 for(const id of [222,386,389,391,412,413,414,420,472,473,474,475,476,477]){
   const en=strings[id];
   assert.match(koProfileText(id,en,en),/[가-힣]/u);
 }
 assert.equal(koProfileText(391,strings[391],'정말 길드를 나가시겠습니까?'),'정말 길드를 나가시겠습니까?');
});
test('rendered guild confirmations localize dynamic values and names',()=>{
 assert.equal(koDialogText('Do you want to increase the capacity of your guild from(10) to (20)? The amount of Gigas needed to extend the guild is (50,000)Gigas.'),'길드 정원을 10명에서 20명으로 늘리시겠습니까? 확장 비용은 50,000 기가입니다.');
 assert.equal(koDialogText('Do you want to increase the capacity of your guild from(10) to (20)?  The amount of Gigas needed to extend the guild is (50,000)Gigas.'),'길드 정원을 10명에서 20명으로 늘리시겠습니까? 확장 비용은 50,000 기가입니다.');
 assert.equal(koDialogText('Would you like to expel (GSSDF) out of the guild?'),'GSSDF 님을 길드에서 추방하시겠습니까?');
 assert.equal(koDialogText('Guild Master : GSSDF'),'길드장: GSSDF');
 assert.equal(koDialogText('Date Created: 2026-12-31'),'생성일: 2026-12-31');
 assert.equal(koDialogText('Guild Size: 1 (Max: 10)'),'길드 인원: 1명 (최대 10명)');
 assert.equal(koDialogText('Guild Points: 0 point'),'길드 점수: 0점');
 assert.equal(koDialogText('A player has not been selected from the player list. Please select one and try again.'),'플레이어 목록에서 캐릭터를 선택해 주세요.');
});
test('inventory native message IDs become Korean and unknown IDs retain a Korean error number',()=>{
 assert.equal(koDialogText('Native message 158'),'장착할 수 없는 아이템입니다.');
 assert.equal(koNativeMessage(157),'캐릭터 유형과 맞지 않는 아이템입니다.');
 assert.equal(koNativeMessage(156),'아이템을 선택해 주세요.');
 assert.equal(koNativeMessage(9999),'요청을 처리하지 못했습니다. (메시지 번호: 9999)');
 const src=fs.readFileSync(new URL('../server/client-session.mjs',import.meta.url),'utf8');
 assert.match(src,/route.error==null\?/);
 assert.match(src,/koNativeMessage\(route.error\)/);
});
