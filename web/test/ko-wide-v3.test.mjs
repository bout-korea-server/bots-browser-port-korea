import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {koItemName,localizeItemCatalogue,koText,koSystemMessage} from '../src/ko-text.js';
import {koMonsterName,koMapMessage,monsterNames} from '../src/ko-world-text.js';
import {npcDeathPlaybackRate} from '../src/npc-death-rate.js';
import {rankListRequest,encodeRankListReply,decodeRankListReply} from '../server/native-wire.mjs';
import {syncKoreanCatalogue} from '../server/ko-catalog-db.mjs';
test('all supplied shop and item names translate; catalog retains IDs and original descriptions',()=>{
 const raw=JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json',import.meta.url)));
 const ko=localizeItemCatalogue(raw);
 assert.equal(ko.items.length,2654);
 for(const item of [...raw.items,...raw.shop.entries])assert.notEqual(koItemName(item.name),item.name,item.name);
 assert.deepEqual(ko.items.map(i=>i.id),raw.items.map(i=>i.id));
 assert.deepEqual(ko.items.map(i=>i.originalDescription),raw.items.map(i=>i.description));
 assert.equal(koText('Patch'),'패치');
 assert.deepEqual(localizeItemCatalogue(ko),ko);
});
test('all creature aliases and map dialogue use Korean presentation',()=>{
 assert.equal(Object.keys(monsterNames).length,121);
 assert.equal(koMonsterName('Crypto-King'),'크립토 킹');
 assert.equal(koMapMessage('The elite troop\'s resistance is getting stronger!  But don\'t be discouraged, they might have some good spare parts you can pick up.'),'엘리트 부대의 저항이 강해지고 있습니다! 포기하지 마세요. 좋은 부품을 얻을 수도 있습니다.');
 assert.match(koSystemMessage('[테스트] has obtained <Item Type: Wing:황금 날개>.'),/획득했습니다/);
});
test('only dead normal monster animation accelerates',()=>{
 const enemy={id:1,hp:0,state:'death'};assert.equal(npcDeathPlaybackRate(enemy),1.8);
 assert.equal(npcDeathPlaybackRate({...enemy,state:'dying'}),1.35);
 for(const other of [{hp:1},{id:128},{isBaseObjective:true},{isBaseMercenary:true},{isObject:true},{team:3},{state:'hurt'}])assert.equal(npcDeathPlaybackRate({...enemy,...other}),1);
});
test('Korean rank search and names survive native protocol',()=>{
 assert.ok(rankListRequest(1,0,'한글검색').length===19);
 const e=decodeRankListReply(encodeRankListReply(0,[{name:'한글봇',extra:'길드',botType:1}])).entries[0];
 assert.equal(e.name,'한글봇');assert.equal(e.extra,'길드');
});
test('DB sync uses separate idempotent UTF8 tables and no writes to legacy names',async()=>{
 const sql=[];const result=await syncKoreanCatalogue(async s=>sql.push(s));
 assert.equal(result.monsters,121);assert.equal(result.types,3);assert.ok(result.items>2600);
 assert.ok(sql.every(s=>/bout_(item|monster|character_type)_locale_ko/.test(s)));
 assert.ok(sql.some(s=>s.includes('utf8mb4')));assert.ok(sql.some(s=>s.includes(Buffer.from('패치').toString('hex'))));
 assert.ok(sql.every(s=>/^(CREATE TABLE IF NOT EXISTS|INSERT INTO) /.test(s)));
});
test('result content has its separate centered transform; old wait frame absent',()=>{
 const css=fs.readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
 const client=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
 const sector=fs.readFileSync(new URL('../src/sector.js',import.meta.url),'utf8');
 assert.match(css,/sector-result-centered\{[^}]*translate\(-114px,48px\)/);
 assert.match(client,/overlay.append\(panel\)/);assert.doesNotMatch(sector,/waitFrame\.src/);
});
import {isChatMessageText,encodeChatText,decodeChatText} from '../src/ko-wire.js';
test('Korean jamo and 52 Korean character chat are allowed, unsafe controls still rejected',()=>{
 for(const s of ['ㅋㅋㅋ ㅎㅎㅎ','ㅂㅂ','한글'.repeat(26)]){assert.ok(isChatMessageText(s,52));assert.equal(decodeChatText(encodeChatText(s)),s);}
 assert.equal(isChatMessageText('가'.repeat(53),52),false);assert.equal(isChatMessageText('한글\n',52),false);
});
import {koItemDescription} from '../src/ko-text.js';
test('English description coverage for all original supplied item records',()=>{
 const raw=JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json',import.meta.url)));
 for(const item of raw.items)if(/[A-Za-z]/.test(item.description))assert.notEqual(koItemDescription(item.description),item.description);
});
