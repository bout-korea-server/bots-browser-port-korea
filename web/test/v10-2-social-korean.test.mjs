import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {koText,koManifestText} from '../src/ko-text.js';
import {formatWhisperDisplay,extractReplyTarget} from '../src/chat-whisper.js';
const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8')).strings;
const groups={
  guild:[367,368,369,370,371,372,373,374,375,376,377,380,381,382,383,385,386,387,388,389,391,392,393,394,395,396,397,398,399,400,401,402,403,404,405,406,407,408,409,410,411,412,413,414,415,416,417,418,419,420,421,422,423,424,425,465,477,527,528,529,530],
  friends:[76,77,78,79,96,100,213,214,218,219,221,222,223,224,225,226,228,242,243,294,295,296,297,476],
  gifts:[83,84,85,86,119,140,141,142,143,144,145,146,147,148,149,150,151,152,153,154,155,184,185,186,187,298,434,437,445,446,447,457,458,459,473],
  whispers:[23,100,123],
  memos:[80,81,82,177,178,180,430,431,438,474]
};
for(const [name,ids] of Object.entries(groups))test('all '+name+' native strings are Korean and template markers stay intact',()=>{
 for(const id of ids){
   const source=manifest[id];assert.equal(typeof source,'string',String(id));
   const ko=koManifestText(id,source);
   assert.match(ko,/[가-힣]/u,'ID '+id+' was not Korean: '+ko);
   const fmt=/%(?:-?\d+)?[ds]/g;
   assert.deepEqual(ko.match(fmt)??[],source.match(fmt)??[],'ID '+id+' format markers');
 }
});
test('guild events use verified native event IDs and gift success differs from purchase',()=>{
  assert.equal(koManifestText(421,manifest[421]),'길드에 가입했습니다.');
  assert.equal(koManifestText(422,manifest[422]),'길드에서 추방되었습니다.');
  assert.equal(koManifestText(423,manifest[423]),'길드 가입 신청이 거절되었습니다.');
  assert.equal(koManifestText(204,manifest[204]),'코인 아이템을 구매했습니다.');
  assert.equal(koText('Gift sent!'),'선물을 보냈습니다!');
  assert.equal(koText('Gift received!'),'선물을 받았습니다!');
  assert.equal(koText('Only guild masters can purchase the item.!'),'길드장만 구매할 수 있는 아이템입니다!');
  assert.equal(koText('홍길동 has been referred.  A mini bot has been sent to you as a gift.  Please check your gift box.'),'홍길동 님을 추천했습니다. 미니봇이 선물로 지급되었습니다. 선물함을 확인해 주세요.');
});
test('whisper errors translate, but chat contents and reply names do not change',()=>{
  assert.equal(formatWhisperDisplay({color:4,whisperError:true,text:'This player is not logged in.'},'나'),'접속 중인 플레이어가 아닙니다.');
  assert.equal(formatWhisperDisplay({color:0,text:'Gift received!'},'나'),'Gift received!');
  const e={whisper:true,sender:'나',recipient:'Alice',text:'[나]Whisper : Gift sent!'};
  assert.equal(formatWhisperDisplay(e,'나'),'[Alice 님에게] 귓속말 : Gift sent!');
  assert.equal(extractReplyTarget(e,'나'),'Alice');
});
test('server-facing social errors are Korean, existing operation checks preserved',()=>{
  const src=fs.readFileSync(new URL('../server/client-session.mjs',import.meta.url),'utf8');
  assert.match(src,/fail\('NOT_GUILD_MASTER','길드장만 길드원을 추방할 수 있습니다\.'/);
  assert.match(src,/fail\('GIFT_REJECTED','나를 차단한 플레이어에게 선물을 보낼 수 없습니다\.'/);
  assert.match(src,/fail\('GUILD_REJECTED','길드를 생성하지 못했습니다\.'|\?\?'길드를 생성하지 못했습니다\.'/);
  assert.match(src,/message=\{\.\.\.decoded,text:koSystemMessage\(decoded.text\)\}/);
  assert.equal(koText('Unable to delete gift.'),'선물을 삭제하지 못했습니다.');
});
