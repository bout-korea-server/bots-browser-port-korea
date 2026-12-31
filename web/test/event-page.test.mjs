import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,readFile,rm,rmdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {createApp} from '../server.mjs';
import {ClientSessions,GameConnection} from '../server/client-session.mjs';
import {characterSheet} from '../server/native-wire.mjs';
import {EVENT_PAGE_LIMIT} from '../server/event-page.mjs';
import {NATIVE_EVENT_URL_LAYOUT, NATIVE_TRADE_BOARD_LAYOUT} from '../src/native-ui-layout.js';
import {shouldClearLobbyPlayerSelection} from '../src/native-lobby.js';

test('the configuration editor saves Event HTML and serves it with a sandbox policy',async t=>{
  const temp=await mkdtemp(path.join(tmpdir(),'bots-events-'));
  const eventPageFile=path.join(temp,'events.html');
  t.after(async()=>{await rm(eventPageFile,{force:true});await rmdir(temp);});
  const server=await createApp({eventPageFile});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const api=origin+'/api/event-page';
  const save=(html,from=origin)=>fetch(api,{
    method:'PUT',headers:{origin:from,'Content-Type':'application/json'},body:JSON.stringify({html}),
  });
  assert.match((await fetch(api).then(res=>res.json())).html,/No events/);
  assert.equal((await save('Rejected','https://example.org')).status,403);
  assert.equal((await save('é'.repeat(EVENT_PAGE_LIMIT/2+1))).status,400);
  const html='<h1>Weekend Event</h1><p>Training Camp</p>';
  assert.equal((await save(html)).status,200);
  assert.equal(await readFile(eventPageFile,'utf8'),html);
  assert.equal((await fetch(api).then(res=>res.json())).html,html);
  const page=await fetch(origin+'/events.html');
  assert.equal(await page.text(),html);
  assert.match(page.headers.get('content-security-policy'),/^sandbox; default-src 'none';/);
  assert.equal(page.headers.get('cache-control'),'no-store');

  const market=await fetch(origin+'/market.html');
  assert.equal(market.status,200);
  assert.match(await market.text(),/BOTS Market Board/);
  assert.match(market.headers.get('content-security-policy'),/^sandbox; default-src 'none';/);
  assert.equal(market.headers.get('cache-control'),'no-store');
});

test('Events modal uses native ui_event_frame.tga chrome, ui_eventurl.sct Close sprite, and DLU content rect without synthetic close buttons',async()=>{
  assert.deepEqual(NATIVE_EVENT_URL_LAYOUT,{
    backdrop:{texture:'data/ui/ui_event_frame.tga',rect:[19,17,802,581]},
    contentRect:[29,53,769,483],
    closeRect:[335,507,451,551],
  });
  const manifest=JSON.parse(await readFile(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
  const closeSpec=manifest.layouts.eventurl.sections.Button.find(x=>x.name==='Close');
  assert.deepEqual(closeSpec.rect,[335,507,451,551]);
  assert.equal(closeSpec.texture,'data/ui/ui_804.tga');
  assert.ok(manifest.images['data/ui/ui_event_frame.tga']);

  const clientSrc=await readFile(new URL('../src/client.js',import.meta.url),'utf8');
  assert.match(clientSrc,/NATIVE_EVENT_URL_LAYOUT\.backdrop/);
  assert.match(clientSrc,/row\('eventurl','Button','Close'\)/);
  assert.match(clientSrc,/clearStageButtonHover\(\)/);
  assert.match(clientSrc,/onClose:\(\)=>quiet\(async\(\)=>\{state=await request\('inventory-refresh-sheet'\)/);
  assert.doesNotMatch(clientSrc,/event-page-close/);

  const cssSrc=await readFile(new URL('../src/client.css',import.meta.url),'utf8');
  assert.match(cssSrc,/\.event-page-modal iframe\{[^}]*left:29px;top:53px;width:740px;height:430px/);
  assert.match(cssSrc,/\.tradeboard-page-modal iframe\{[^}]*left:73px;top:53px;width:650px;height:430px/);
  assert.doesNotMatch(cssSrc,/event-page-close|control-help-close/);
});

test('closing Events requests and applies the native lobby character sheet and inventory',async t=>{
  const sessions=new ClientSessions();
  const game=new GameConnection();
  Object.assign(game,{username:'Tester',clientNumber:0x42,ready:true,connected:true,character:{name:'Pilot',gigas:10}});
  sessions.sessions.set('tester',{token:'tester',username:'Tester',game,touched:Date.now()});
  let sent=0;
  game.send=(opcode,payload)=>{
    sent++;
    assert.equal(opcode,0x2af9);
    assert.deepEqual(payload,characterSheet(0x42,'Tester'));
    const inventory=Buffer.alloc(138);
    inventory[2]=15;
    inventory.writeUInt32LE(1120100,3);
    game.consume({commandId:0x2e40,payload:inventory});
    const sheet=Buffer.alloc(1374);
    sheet[0]=1;
    sheet.write('Pilot',2);
    sheet.writeUInt32LE(900,195);
    const reply={commandId:0x2ee1,payload:sheet};
    game.consume(reply);
    game.emit('frame',reply);
  };
  const server=await createApp({sessions});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  const refresh=()=>fetch(origin+'/api/client/inventory-refresh-sheet',{
    method:'POST',headers:{origin,'Content-Type':'application/json','x-bots-session':'tester'},body:'{}',
  });
  const response=await refresh();
  assert.equal(response.status,200);
  const state=await response.json();
  assert.equal(state.game.character.gigas,900);
  assert.equal(state.game.inventory[0],1120100);
  game.room={number:1};
  assert.equal((await (await refresh()).json()).code,'IN_ROOM');
  assert.equal(sent,1);
});

test('Market modal uses native ui_tradeboard_frame.tga chrome and lobby outside-click clears player selection cleanly',async()=>{
  assert.deepEqual(NATIVE_TRADE_BOARD_LAYOUT,{
    backdrop:{texture:'data/ui/ui_tradeboard_frame.tga',rect:[59,17,761,581]},
    contentRect:[73,53,723,483],
    closeRect:[335,507,451,551],
  });
  const manifest=JSON.parse(await readFile(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));
  const tradeBoardBtn=manifest.layouts.lobby.sections['Main Button'].find(x=>x.name==='TradeBoard');
  assert.deepEqual(tradeBoardBtn.rect,[375,16,536,71]);
  assert.equal(tradeBoardBtn.texture,'data/ui/ui_lobby_btn_trade_board.dds');
  assert.ok(manifest.images['data/ui/ui_tradeboard_frame.tga']);
  assert.ok(manifest.images['data/ui/ui_lobby_btn_trade_board.dds']);

  const clientSrc=await readFile(new URL('../src/client.js',import.meta.url),'utf8');
  assert.match(clientSrc,/spec\.name==='TradeBoard'.*openTradeBoardPage/);
  assert.match(clientSrc,/NATIVE_TRADE_BOARD_LAYOUT\.backdrop/);

  const mkTarget=matched=>({closest:sel=>matched.some(tok=>sel.includes(tok))});
  assert.equal(shouldClearLobbyPlayerSelection(mkTarget([])),true);
  assert.equal(shouldClearLobbyPlayerSelection(mkTarget(['.player-item'])),false);
  assert.equal(shouldClearLobbyPlayerSelection(mkTarget(['.lobby-context-menu'])),false);
  assert.equal(shouldClearLobbyPlayerSelection(mkTarget(['[data-preserve-player-selection]'])),false);
  assert.equal(shouldClearLobbyPlayerSelection(mkTarget(['#lobby-guild-buttons'])),false);
  assert.equal(shouldClearLobbyPlayerSelection(mkTarget(['#chat-entry'])),false);
});
