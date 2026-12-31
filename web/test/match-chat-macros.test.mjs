import assert from 'node:assert/strict';
import test from 'node:test';
import {GameConnection} from '../server/client-session.mjs';
import {NATIVE_DEFAULT_OPTIONS} from '../src/native-options.js';
import {handleMatchChatMacro,MATCH_CHAT_MACRO_KEYS,MATCH_CHAT_MACRO_MAX_LENGTH} from '../src/match-chat-macros.js';

test('F5–F8 read current macro settings, cancel browser shortcuts, and ignore held keys',()=>{
  const settings={...NATIVE_DEFAULT_OPTIONS,macroF8:'  Custom macro  '};
  const messages=[];
  const invoke=(code,props={})=>{
    const event=Object.assign(new Event('keydown',{cancelable:true}),{code,...props});
    const handled=handleMatchChatMacro(event,key=>settings['macro'+key],(...args)=>messages.push(args));
    assert.equal(event.defaultPrevented,handled);
    return handled;
  };
  for(const key of MATCH_CHAT_MACRO_KEYS)assert.equal(invoke(key),true);
  assert.deepEqual(messages,MATCH_CHAT_MACRO_KEYS.map(key=>[settings['macro'+key].trim(),key]));
  assert.equal(invoke('F5',{repeat:true}),true);
  assert.equal(invoke('F5',{ctrlKey:true}),false);
  assert.equal(invoke('F6',{isComposing:true}),false);
  assert.equal(invoke('F4'),false);
  settings.macroF5=' ';
  assert.equal(invoke('F5'),true);
  assert.equal(messages.length,4);
});

test('match chat macros use the selected channel and their own 38-character limit',()=>{
  const game=new GameConnection();
  Object.assign(game,{ready:true,character:{name:'Pilot'},sector:{phase:'playing'},room:{players:[{slot:0}]}});
  const macro=NATIVE_DEFAULT_OPTIONS.macroF5;
  assert.ok(macro.length>23);
  assert.throws(()=>game.chat(macro,true),{code:'INVALID_INPUT'});
  game.chat(macro,true,null,'all','F5');
  assert.equal(game.sector.chat.at(-1).text,'[Pilot] '+macro);
  assert.throws(()=>game.chat('x'.repeat(MATCH_CHAT_MACRO_MAX_LENGTH+1),true,null,'all','F5'),{code:'INVALID_INPUT'});
  assert.throws(()=>game.chat(macro,true,null,'all','F4'),{code:'INVALID_INPUT'});
  assert.throws(()=>game.chat(macro,false,null,'all','F5'),{code:'INVALID_INPUT'});

  const sent=[];
  game.send=(opcode,payload)=>sent.push({opcode,payload});
  game.room.players.push({slot:1});
  game.chat(macro,true,null,'all','F5');
  game.chat(macro,true,'Member','whisper','F6');
  game.guild.status=2;
  game.chat(macro,true,null,'guild','F7');
  assert.deepEqual(sent.map(({opcode})=>opcode),[0x271a,0x2b44,0x271a]);
  assert.match(sent[1].payload.toString('latin1'),/\[Pilot\]Whisper : Please click the Ready Button\./);
  assert.equal(sent[2].payload.readUInt16LE(4),5);
  game.sector.phase='result';
  assert.throws(()=>game.chat(macro,true,null,'guild','F7'),{code:'NO_SECTOR'});
});
