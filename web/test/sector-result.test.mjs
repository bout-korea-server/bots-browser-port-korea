import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {selectTerminalMatchState} from '../src/match-socket.js';
import {sectorResultGlyphs,sectorResultLayout,sectorResultNumbers,sectorResultTime,sectorResultHeadIcon} from '../src/sector-result.js';

test('result heads preserve equipped items and use a class atlas when starter equipment is empty',()=>{
  const coin={id:7410000,name:'Coin head',unknown134:8},standard={id:1310100,name:'Mohawk',unknown134:2};
  const items=new Map([coin,standard].map(item=>[item.id,item]));
  const equipment=Array(19).fill(0);
  for(const [type,stem] of [[1,'hs'],[2,'az'],[3,'gr']]){
    assert.equal(sectorResultHeadIcon({type,equipment},null,null,items).atlas,`data/ui/slot_${stem}_head.dds`);
  }
  equipment[0]=standard.id;
  equipment[17]=coin.id;
  assert.equal(sectorResultHeadIcon({type:3,equipment},null,null,items).label,coin.name);
  equipment[17]=12345;
  assert.equal(sectorResultHeadIcon({type:3,equipment},null,null,items).label,standard.name);
  assert.equal(sectorResultHeadIcon(null,null,null,items),null);
});

test('a terminal HTTP response cannot replace a newer result or reopen a returned match',()=>{
  const playing={game:{sector:{run:7,phase:'playing'}}};
  const ended={game:{sector:{run:7,phase:'ended',outcome:'clear'}}};
  const result={game:{sector:{run:7,phase:'result',outcome:'clear'}}};
  const waiting={game:{sector:null}};
  const nextRun={game:{sector:{run:8,phase:'loading'}}};
  assert.equal(selectTerminalMatchState(playing,ended,7),ended);
  assert.equal(selectTerminalMatchState(result,ended,7),result);
  assert.equal(selectTerminalMatchState(waiting,ended,7),waiting);
  assert.equal(selectTerminalMatchState(ended,waiting,7),waiting);
  assert.equal(selectTerminalMatchState(nextRun,ended,7),nextRun);
  const dying={game:{sector:{run:7,phase:'dying',deathReadyAt:200}}};
  const staleDeath={game:{sector:{run:7,phase:'spectating',deathReadyAt:100}}};
  assert.equal(selectTerminalMatchState(dying,staleDeath,7),dying);
});

test('result art retains its original source and native screen rectangles',()=>{
  const assets=JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json',import.meta.url),'utf8'));
  for(const name of ['smalllose','smallwin','smallto','table','mytag','lvuptag','cashplus','mark_1st']){
    const entry=assets[`ui_play_result_${name}.dds`];
    const sourceUrl=new URL('../../Bots/'+entry.source,import.meta.url);
    if(fs.existsSync(sourceUrl)){
      const source=fs.readFileSync(sourceUrl);
      assert.equal(createHash('sha256').update(source).digest('hex'),entry.sha256);
    }
    const png=fs.readFileSync(new URL('..'+entry.url,import.meta.url));
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[entry.width,entry.height]);
  }
  assert.deepEqual(sectorResultLayout.outcome,[245,16,544,135]);
  assert.deepEqual(sectorResultLayout.table,[335,148,762,488]);
  assert.deepEqual(sectorResultLayout.localRow,[335,233,762,264]);
  assert.deepEqual(sectorResultLayout.placement,[356,240,380,256]);
  assert.deepEqual(sectorResultLayout.head,[384,233,414,263]);
});

test('the scoreboard is layered over the active scene and uses the room head atlas fallback',()=>{
  const css=fs.readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
  const render=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8').split('function renderSectorResult(')[1].split('function renderRoom(')[0];
  assert.doesNotMatch(render,/clear\('sector'\)|sectorView.*dispose/);
  assert.match(render,/resultImage\('mark_1st',sectorResultLayout\.placement,'1st place'\)/);
  assert.match(render,/resultHead\(player,true,sectorResultLayout\.head\)/);
  assert.match(render,/resultHead\(roomMember,rowData\.slot===ownSlot,shiftRect\(sectorResultLayout\.head,dy\)\)/);
  assert.match(css,/\.sector-result\{[^}]*pointer-events:none/);
  assert.match(css,/\.sector-result\{[^}]*background:rgba\(0,0,0,0\.5019607843\)/);
  assert.doesNotMatch(render,/sector-result-return|Return to room/);
});

test('result time wraps native minutes and places four mini digits in the table',()=>{
  assert.equal(sectorResultTime(0),'00:00');
  assert.equal(sectorResultTime(61099),'01:01');
  assert.equal(sectorResultTime(3661000),'01:01');
  const result={gigas:0,baseExp:0,totalExp:0,points:0,playerKills:0,mobKills:0,partyExp:0,coinExp:0,elapsedMs:125999};
  assert.deepEqual(sectorResultNumbers(result).filter(g=>g.atlas===3).map(g=>[g.digit,g.left,g.top]),
    [[0,429,468],[2,439,468],[0,469,468],[5,479,468]]);
});

test('the native result number strip centers unsigned words with four pixels of overlap',()=>{
  assert.deepEqual(sectorResultGlyphs(123,100,50,12,14,0).map(g=>[g.digit,g.left,g.top]),
    [[1,86,43],[2,94,43],[3,102,43]]);
  assert.deepEqual(sectorResultGlyphs(-1,100,50,12,14,0).map(g=>g.digit),[6,5,5,3,5]);
});


test('Battle/Base result teams and secondary awards use native team parity and +a6 score',async()=>{
  const {decodeSectorResultSlots,sectorResultMvp,sectorResultSecondaryRecipient,sectorResultTeamMark}=await import('../src/sector-result.js');
  const bytes=Buffer.alloc(250);bytes[0]=1;
  bytes.writeUInt16LE(90,0x96);bytes.writeUInt16LE(50,0x98);
  bytes.writeUInt16LE(2,0xa6);bytes.writeUInt16LE(9,0xa8);
  const rows=decodeSectorResultSlots(bytes,[{slot:0,position:0x70},{slot:1,position:0x51}]);
  assert.equal(sectorResultMvp(rows).slot,0);
  assert.equal(sectorResultSecondaryRecipient(rows,3).slot,1);
  assert.equal(sectorResultTeamMark(1,rows[0].position),'mark_blue');
  assert.equal(sectorResultTeamMark(3,rows[1].position),'mark_red');
  assert.equal(sectorResultTeamMark(0,0x51),null);
  assert.equal(sectorResultMvp([]),null);
  assert.equal(sectorResultSecondaryRecipient([{slot:0,secondaryScore:9},{slot:1,secondaryScore:9}],3).slot,0);
});

test('Sector rule 2 emits Boss Killer award with native camera presets 8 and 9',async()=>{
  const {sectorResultAwards}=await import('../src/sector-result.js');
  const rows=[
    {slot:0,name:'Alpha',points:120,secondaryScore:4},
    {slot:2,name:'BossAce',points:80,secondaryScore:19},
  ];
  const awards=sectorResultAwards(rows,2,50,75);
  assert.equal(awards.length,2);
  assert.equal(awards[0].sprite,'tag_gamemvp');
  assert.equal(awards[0].label,'Game MVP');
  assert.equal(awards[0].recipient.slot,0);
  assert.equal(awards[0].cameraPreset,8);
  assert.equal(awards[0].previewSlot,1);
  assert.equal(awards[0].projMode,1);
  assert.equal(awards[1].sprite,'tag_bosskiller');
  assert.equal(awards[1].label,'Boss Killer');
  assert.equal(awards[1].recipient.slot,2);
  assert.equal(awards[1].cameraPreset,9);
  assert.equal(awards[1].previewSlot,2);
  assert.equal(awards[1].projMode,2);

  const clientJs=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  assert.match(clientJs,/sector-result-award-preview/);
  assert.match(clientJs,/createResultAwardCameraParams\(award\.cameraPreset\)/);
  const clientModelJs=fs.readFileSync(new URL('../src/client-model.js',import.meta.url),'utf8');
  assert.match(clientModelJs,/OrthographicCamera/);
});

test('client.js boots cleanly to the login screen without TDZ initialization errors',async t=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
  const maps=JSON.parse(fs.readFileSync(new URL('../assets/ui/maps.json',import.meta.url),'utf8'));
  const saved=Object.fromEntries(['document','window','location','fetch','ResizeObserver','BroadcastChannel','setInterval','clearInterval','requestAnimationFrame']
    .map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  const intervals=[];
  const stubDocument={
    body:null,
    defaultView:null,
    getElementById:id=>byId.get(id)??null,
    createElement:tag=>makeNode(tag),
    createTextNode:text=>({textContent:text}),
    createDocumentFragment:()=>makeNode('#fragment'),
    addEventListener(){},
  };
  const makeNode=(tag,id='')=>{
    const node={
      tagName:String(tag).toUpperCase(),
      id,
      ownerDocument:stubDocument,
      style:{},
      dataset:{},
      children:[],
      textContent:'',
      hidden:false,
      disabled:false,
      value:'',
      className:'',
      setAttribute(){},
      addEventListener(){},
      dispatchEvent(){},
      append(...items){this.children.push(...items);},
      replaceChildren(...items){this.children=[...items];},
      remove(){},
      contains(){return false;},
      querySelector(){return null;},
      querySelectorAll(){return [];},
      focus(){},
      select(){},
      getBoundingClientRect:()=>({left:0,top:0,width:800,height:600}),
    };
    return node;
  };
  stubDocument.body=makeNode('body');
  const byId=new Map([
    ['game',makeNode('div','game')],
    ['game-shell',makeNode('div','game-shell')],
    ['game-position',makeNode('div','game-position')],
    ['connection-status',makeNode('div','connection-status')],
  ]);
  const stubWindow={
    devicePixelRatio:1,
    innerWidth:1024,
    innerHeight:768,
    addEventListener(){},
    getComputedStyle:()=>({fontFamily:'sans-serif',fontSize:'12px',paddingLeft:'0px',paddingRight:'0px'}),
    sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}},
    localStorage:{getItem:()=>null,setItem(){},removeItem(){}},
  };
  stubDocument.defaultView=stubWindow;
  Object.assign(globalThis,{
    document:stubDocument,
    window:stubWindow,
    location:{href:'http://127.0.0.1:8080/'},
    ResizeObserver:class{observe(){}},
    BroadcastChannel:undefined,
    requestAnimationFrame:()=>0,
    setInterval:(fn,ms)=>{const id=saved.setInterval.value(fn,ms);id?.unref?.();intervals.push(id);return id;},
    fetch:async url=>{
      if(url==='/assets/ui/manifest.json')return {ok:true,json:async()=>manifest};
      if(url==='/assets/ui/maps.json')return {ok:true,json:async()=>maps};
      if(url==='/api/client/state')return {ok:true,json:async()=>({authenticated:false})};
      throw Error('Unexpected fetch during login boot: '+url);
    },
  });
  t.after(()=>{
    for(const id of intervals)clearInterval(id);
    for(const [key,desc]of Object.entries(saved)){
      if(desc)Object.defineProperty(globalThis,key,desc);
      else delete globalThis[key];
    }
  });
  await import(`../src/client.js?boot=${Date.now()}`);
  const statusText=byId.get('connection-status').textContent;
  assert.equal(statusText,'BOTS · Login');
  assert.equal(byId.get('game').children.filter(n=>n.tagName==='INPUT').length,2);
});

test('CGameResult MVP & secondary award animations use native 0x4a8a60 groups 42 (win) and 43 (lose)',async()=>{
  const {decodeSectorResultSlots,sectorResultAwards,sectorResultAwardAnimationGroup,RESULT_AWARD_ANIMATION_GROUPS}=await import('../src/sector-result.js');
  const {NATIVE_LOOPING_GROUPS}=await import('../src/native-animation.js');
  const {previewPoseSample}=await import('../src/client-model.js');

  assert.equal(RESULT_AWARD_ANIMATION_GROUPS.win,42);
  assert.equal(RESULT_AWARD_ANIMATION_GROUPS.lose,43);
  assert.equal(RESULT_AWARD_ANIMATION_GROUPS.draw,44);
  assert.ok(NATIVE_LOOPING_GROUPS.has(42)&&NATIVE_LOOPING_GROUPS.has(43)&&NATIVE_LOOPING_GROUPS.has(44));

  // Verify exported preview & sector bot skeletons contain native groups 42..44 with exact BON lengths.
  const expectedLengths={hs:[95,174,80],az:[99,111,63],gr:[96,116,83]};
  for(const [stem,[l42,l43,l44]] of Object.entries(expectedLengths)){
    for(const prefix of ['preview','sector']){
      const data=JSON.parse(fs.readFileSync(new URL(`../../assets/meshes/${prefix}-${stem}.json`,import.meta.url),'utf8'));
      assert.equal(data.motion.groups['42']?.length,l42,`${prefix}-${stem} group 42 length`);
      assert.equal(data.motion.groups['43']?.length,l43,`${prefix}-${stem} group 43 length`);
      assert.equal(data.motion.groups['44']?.length,l44,`${prefix}-${stem} group 44 length`);
    }
  }

  // Wire 0x2f1f[0x5e + slot] preserves boosted (row +0x3b9) and maps to 42 vs 43.
  const raw=Buffer.alloc(250);raw[0]=1;
  raw[0x5e+0]=1;raw[0x5e+1]=0;
  raw.writeUInt16LE(100,0x96);raw.writeUInt16LE(80,0x98);
  const rows=decodeSectorResultSlots(raw,[{slot:0,name:'Winner',position:0x70},{slot:1,name:'Loser',position:0x51}]);
  assert.equal(rows[0].boosted,true);
  assert.equal(rows[1].boosted,false);

  const awards=sectorResultAwards(rows,3,50,25);
  assert.equal(sectorResultAwardAnimationGroup(awards[0],{outcome:null,rule:3}),42);
  assert.equal(sectorResultAwardAnimationGroup({recipient:rows[1],primary:false},{outcome:null,rule:3}),43);

  // Default pointsBoost=false path: Sector clear -> 42, Sector defeat/timeout -> 43.
  const unboostedMvp={recipient:{slot:0,position:0x70,boosted:false},primary:true};
  const unboostedOpp={recipient:{slot:1,position:0x51,boosted:false},primary:false};
  assert.equal(sectorResultAwardAnimationGroup(unboostedMvp,{outcome:'clear',rule:2,ownSlot:0,ownPosition:0x70}),42);
  assert.equal(sectorResultAwardAnimationGroup(unboostedMvp,{outcome:'die',rule:2,ownSlot:0,ownPosition:0x70}),43);
  assert.equal(sectorResultAwardAnimationGroup(unboostedMvp,{outcome:'timeout',rule:2,ownSlot:0,ownPosition:0x70}),43);
  // Team/Base PvP: winning team gets 42, losing team gets 43.
  assert.equal(sectorResultAwardAnimationGroup(unboostedMvp,{outcome:'clear',rule:3,ownSlot:0,ownPosition:0x70}),42);
  assert.equal(sectorResultAwardAnimationGroup(unboostedOpp,{outcome:'clear',rule:3,ownSlot:0,ownPosition:0x70}),43);
  assert.equal(sectorResultAwardAnimationGroup(unboostedOpp,{outcome:'die',rule:3,ownSlot:0,ownPosition:0x70}),42);
  assert.equal(sectorResultAwardAnimationGroup(unboostedMvp,{outcome:'die',rule:3,ownSlot:0,ownPosition:0x70}),43);
  // Individual PvP: winner gets 42, 2nd place Acha gets 43.
  assert.equal(sectorResultAwardAnimationGroup(unboostedMvp,{outcome:'clear',rule:0,ownSlot:0}),42);
  assert.equal(sectorResultAwardAnimationGroup(unboostedOpp,{outcome:'clear',rule:0,ownSlot:0}),43);
  assert.equal(sectorResultAwardAnimationGroup(unboostedMvp,{outcome:'die',rule:0,ownSlot:1}),42);

  // previewPoseSample loops across group 42 and group 43 frames cleanly.
  const previewHs=JSON.parse(fs.readFileSync(new URL('../../assets/meshes/preview-hs.json',import.meta.url),'utf8'));
  const g42=previewHs.motion.groups['42'],g43=previewHs.motion.groups['43'];
  const s42Start=previewPoseSample(previewHs.motion,0,0,null,42);
  const s42Mid=previewPoseSample(previewHs.motion,1000,0,null,42);
  const s42Loop=previewPoseSample(previewHs.motion,Math.round((g42.length+5)*33),0,null,42);
  assert.equal(s42Start.sample.f0,g42.first);
  assert.ok(s42Mid.sample.f0>g42.first&&s42Mid.sample.f0<g42.first+g42.length);
  assert.equal(s42Loop.sample.local0,5,'group 42 must loop back to start after clip end');
  const s43Start=previewPoseSample(previewHs.motion,0,0,null,43);
  assert.equal(s43Start.sample.f0,g43.first);
});

