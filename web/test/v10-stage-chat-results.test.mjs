import test from 'node:test';
import assert from 'node:assert/strict';
import {sectorUnlockedBounds,resolveForwardLock,enforceForwardLock} from '../src/sector-forward-lock.js';
import {encodeWorldSnapshot,decodeWorldSnapshot} from '../src/net-protocol.js';
import {sectorResultLayout,sectorResultPanelOffset,sectorResultNumbers,sectorResultRowNumbers,SECTOR_RESULT_COLUMNS,SECTOR_RESULT_TOTALS} from '../src/sector-result.js';
import {V10_SECTOR_CHAT_LAYOUT,V10_CHAT_MODE_LAYOUT,SECTOR_CHAT_INPUT_RECT} from '../src/sector-chat.js';
import {koSystemMessage} from '../src/ko-text.js';
import fs from 'node:fs';
// Existing map-1 progression test documents the first block's bounds and opening x.
const blocks=[{bounds:{xMin:-4096,xMax:-128,zMin:-4032,zMax:3520}},
  {bounds:{xMin:-128,xMax:1152,zMin:-4032,zMax:3520}},
  {bounds:{xMin:1152,xMax:2624,zMin:-4032,zMax:3520}},
  {bounds:{xMin:2624,xMax:4032,zMin:-4032,zMax:3520}}];
test('block 1 cannot lock the actor before it reaches the next room',()=>{
  const a={x:-200,z:-3296,radius:53,vx:100};
  assert.equal(enforceForwardLock(blocks,1,a).index,0);
  a.x=-100;
  assert.equal(enforceForwardLock(blocks,1,a).index,0,'body still crosses the opening');
  a.x=-70;
  assert.equal(enforceForwardLock(blocks,1,a).index,1);
  a.x=-200;a.vx=-300;
  assert.equal(enforceForwardLock(blocks,1,a).corrected,true);
  assert.equal(a.x,-75);assert.equal(a.vx,0);
});
test('teammates have independent forward locks and can continue without teleport',()=>{
  const slow={x:-800,z:-3296,radius:53},fast={x:1300,z:-3296,radius:53};
  assert.equal(enforceForwardLock(blocks,2,slow).index,0);
  assert.equal(slow.x,-800);
  assert.equal(enforceForwardLock(blocks,2,fast).index,2);
  fast.x=300;enforceForwardLock(blocks,2,fast);
  assert.equal(fast.x,1205);
  slow.x=-70;assert.equal(enforceForwardLock(blocks,2,slow).index,1);
  slow.x=-300;enforceForwardLock(blocks,2,slow);assert.equal(slow.x,-75);
  assert.equal(sectorUnlockedBounds(blocks,2,0).xMin,-4096);
});
test('repeated progression, backward attacks and z-axis stages preserve monotonic lock',()=>{
  const zBlocks=[{bounds:{xMin:-200,xMax:200,zMin:-500,zMax:0}},{bounds:{xMin:-200,xMax:200,zMin:0,zMax:500}}];
  const actor={x:0,z:60,radius:40,vz:30};
  assert.equal(resolveForwardLock(zBlocks,1,actor,0),1);
  enforceForwardLock(zBlocks,1,actor);actor.z=-70;actor.vz=-400;
  enforceForwardLock(zBlocks,1,actor);
  assert.equal(actor.z,40);assert.equal(actor.vz,0);
});
test('forward lock survives full, delta and reconnect snapshot without changing old packets',()=>{
  const a={rule:2,phase:'playing',serverTick:10,ackInputTick:3,blockIndex:1,forwardLockIndex:1,local:{x:-75,y:0,z:-3296},players:[],npcs:[]};
  const full=decodeWorldSnapshot(encodeWorldSnapshot(a));
  assert.equal(full.forwardLockIndex,1);assert.equal(full.local.x,-75);
  const b={...a,serverTick:12,blockIndex:2,forwardLockIndex:2};
  const delta=decodeWorldSnapshot(encodeWorldSnapshot(b,a),full);
  assert.equal(delta.forwardLockIndex,2);assert.equal(delta.blockIndex,2);
  const legacy=decodeWorldSnapshot(encodeWorldSnapshot({...a,forwardLockIndex:undefined}));
  assert.equal(legacy.forwardLockIndex,undefined);
});
test('all eight result rows and every digit stay within art columns and horizontal grid lines',()=>{
  const values={points:4294967295,playerKills:10000000,mobKills:98765,totalExp:1000000,gigas:100000000,baseExp:1000000,partyExp:600000,coinExp:800000,elapsedMs:62000};
  for(let i=0;i<8;i++){
    const row=sectorResultRowNumbers(values,i);
    const [left,top,right,bottom]=sectorResultLayout.localRow;
    for(const g of row){
      assert.ok(g.left>=left&&g.left+g.width<=right);
      assert.ok(g.top>=top+i*30&&g.top+g.height<=bottom+i*30);
      assert.ok(SECTOR_RESULT_COLUMNS.some(c=>g.left>=c.x-c.width/2-0.001&&g.left+g.width<=c.x+c.width/2+0.001));
    }
    assert.equal(row.length,[values.points,values.playerKills,values.mobKills,values.totalExp].reduce((n,v)=>n+String(v).length,0));
  }
  const nums=sectorResultNumbers(values);
  assert.ok(nums.some(g=>g.top>=77&&g.top+g.height<=107&&g.left>=680),'party exp aligned');
  const [dx,dy]=sectorResultPanelOffset(false);
  assert.equal((245+763)/2+dx,400);assert.equal((16+488)/2+dy,300);
  assert.deepEqual(sectorResultPanelOffset(true),[0,0]);
});
test('enlarged chat keeps history, thumb, dropdown and text input in separate regions',()=>{
  const {totalRect,backgroundRect,scrollUp,scrollDown,scrollBarArea,scrollBar}=V10_SECTOR_CHAT_LAYOUT;
  assert.ok(totalRect[3]-totalRect[1]>=100);
  assert.equal(backgroundRect[2],800);assert.equal(scrollUp[2],800);
  assert.ok(totalRect[2]<=scrollUp[0]);
  assert.ok(scrollDown[3]<SECTOR_CHAT_INPUT_RECT[1]);
  assert.ok(scrollBarArea[3]+scrollBar[3]-scrollBar[1]<=scrollDown[1]);
  assert.ok(V10_CHAT_MODE_LAYOUT.fieldRect[2]<=V10_CHAT_MODE_LAYOUT.arrow.rect[0]);
  assert.ok(V10_CHAT_MODE_LAYOUT.arrow.rect[2]<SECTOR_CHAT_INPUT_RECT[0]);
  assert.ok(SECTOR_CHAT_INPUT_RECT[3]<=600);
});
test('room entry and exit notices preserve original nickname and translate system text',()=>{
  assert.equal(koSystemMessage('GSSDF has entered.'),'GSSDF 님이 입장했습니다.');
  assert.equal(koSystemMessage('한글닉네임 has exited.'),'한글닉네임 님이 퇴장했습니다.');
  assert.equal(koSystemMessage('GSSDF 님이 입장했습니다.'),'GSSDF 님이 입장했습니다.');
  assert.equal(koSystemMessage('hello my friend'),'hello my friend');
  const server=fs.readFileSync(new URL('../server/client-session.mjs',import.meta.url),'utf8');
  assert.match(server,/koSystemMessage\(`\$\{player\.name\} has entered\.`\)/);
});

import {freezeVoidActor} from '../src/sector-forward-lock.js';
import {formatUserInfoHeader,formatUserInfoSubtitle} from '../src/native-user-info.js';
import {formatWhisperDisplay,extractReplyTarget} from '../src/chat-whisper.js';
import {koText,koManifestText} from '../src/ko-text.js';

test('void death freezes velocity and all movement sources without teleporting',()=>{
  const a={x:123,y:-1000,z:456,vx:30,vy:-900,vz:2,grounded:true,jumpFlight:{age:1},skillFlight:true,attachedDynamicPlatform:{slot:4},queuedAttack:{},pendingAttack:{},cancelBufferedInput(){this.cancelled=true;}};
  freezeVoidActor(a);freezeVoidActor(a);
  assert.deepEqual([a.x,a.y,a.z],[123,-1000,456]);
  assert.deepEqual([a.vx,a.vy,a.vz],[0,0,0]);
  assert.equal(a.jumpFlight,null);assert.equal(a.skillFlight,false);assert.equal(a.attachedDynamicPlatform,null);
  assert.equal(a.queuedAttack,null);assert.ok(a.cancelled);
  const server=fs.readFileSync(new URL('../server/match-room.mjs',import.meta.url),'utf8');
  const client=fs.readFileSync(new URL('../src/sector.js',import.meta.url),'utf8');
  assert.match(server,/if\(this\.rule===2&&r\.voidDefeat\)\{freezeVoidActor\(r\.sim\);return;\}/);
  assert.match(client,/if\(snap\.local\?\.voidDefeat\)/);
  assert.match(client,/voidDeathHudAt\?\?=Date\.now\(\)\+6000/);
});
test('user information uses Korean without changing names and room numbers',()=>{
  assert.equal(formatUserInfoHeader(120,'GSSDF'),'레벨 120   GSSDF');
  assert.equal(formatUserInfoSubtitle({locationStatus:0}),'로비에 있습니다.');
  assert.equal(formatUserInfoSubtitle({locationStatus:1,roomNumber:601}),'행성전 1번 방에 있습니다.');
  assert.equal(formatUserInfoSubtitle({locationStatus:1,roomNumber:1202}),'기지전 2번 방에 있습니다.');
  assert.equal(formatUserInfoSubtitle({locationStatus:1,roomNumber:42}),'대전 42번 방에 있습니다.');
  assert.equal(formatUserInfoSubtitle({locationStatus:3}),'오프라인 상태입니다.');
  assert.equal(formatUserInfoSubtitle({exp:50},{isSelf:true,maxExp:100}),'경험치: 50/100');
});
test('whispers display Korean for both directions while reply targets and user text remain unchanged',()=>{
  const entry={whisper:true,sender:'나',recipient:'GSSDF',text:'[나]Whisper : 안녕 Whisper : test'};
  assert.equal(formatWhisperDisplay(entry,'나'),'[GSSDF 님에게] 귓속말 : 안녕 Whisper : test');
  assert.equal(extractReplyTarget(entry,'나'),'GSSDF');
  assert.equal(formatWhisperDisplay({...entry,sender:'친구',recipient:'나',text:'[친구]Whisper : ㅎㅎ'},'나'),'[친구 님에게서] 귓속말 : ㅎㅎ');
  assert.equal(formatWhisperDisplay({color:0,text:'Whisper : test'},'나'),'Whisper : test');
});
test('friend and memo messages are translated at the shared presentation boundary',()=>{
  assert.equal(koText("You can only delete a friend already on your friend's list."),'친구 목록에 등록된 친구만 삭제할 수 있습니다.');
  assert.match(koManifestText(215,''),/내 정보/);
  assert.equal(koText('Message sent!'),'메시지를 보냈습니다!');
  assert.equal(koManifestText(430,''),'메시지를 보냈습니다!');
});
test('gift dropdown translations retain the original selection IDs',()=>{
  assert.equal(koManifestText(445,'General item'),'일반 아이템');
  assert.equal(koManifestText(446,'Gigas'),'기가');
  assert.equal(koManifestText(447,'Collection item'),'수집 아이템');
});
test('gift completion and guild prompt are localized',()=>{
  assert.equal(koText('Gift sent!'),'선물을 보냈습니다!');
  assert.equal(koManifestText(380,'Guild Name :'),'길드 이름:');
  assert.match(koManifestText(377,''),/30,000 기가/);
});
test('V10.1 trade prompt and guild referral messages are translated',()=>{
  const full='Enter the name of the BOT you wish to trade with and click ok to begin trading. During the trade, you must both click confirm to accept the trade.';
  assert.match(koManifestText(333,full),/두 플레이어/);
  assert.match(koText(full),/두 플레이어/);
  assert.equal(koText('either has already been referred or was an ex-member'),'이미 추천되었거나 이전에 가입한 적이 있는 캐릭터입니다.');
  assert.equal(koText('Trade completed!'),'거래가 완료되었습니다!');
  assert.equal(koText('Enter the amount of Gigas to offer:'),'거래할 기가 수량을 입력해 주세요.');
});

test('summary values align to visible two-line label centers at any digit count',()=>{
  const artCenters=[165.5,47.5,86.5,124.5,165.5];
  for(const value of [0,9,100,987654321,Number.MAX_SAFE_INTEGER]){
    const record=Object.fromEntries(SECTOR_RESULT_TOTALS.map(c=>[c.key,value]));
    const glyphs=sectorResultNumbers(record);
    for(const [i,c] of SECTOR_RESULT_TOTALS.entries()){
      const len=String(value).length;
      const row=glyphs.slice(i*len,(i+1)*len);
      assert.equal(row.length,len);
      assert.equal(c.y,artCenters[i]);
      for(const g of row){
        assert.ok(Math.abs(g.top+g.height/2-artCenters[i])<0.0001);
        assert.ok(g.left>=c.x-c.width/2-0.001&&g.left+g.width<=c.x+c.width/2+0.001);
      }
    }
  }
});
