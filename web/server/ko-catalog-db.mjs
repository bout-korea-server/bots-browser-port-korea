import {readFile} from 'node:fs/promises';
import {runMariaDbSql} from './account-admin.mjs';
import {localizeItemCatalogue} from '../src/ko-text.js';
import {monsterNames} from '../src/ko-world-text.js';
export const localizedCatalogue=localizeItemCatalogue(JSON.parse(await readFile(new URL('../assets/ui/items.json',import.meta.url),'utf8')));
const hex=value=>"CONVERT(UNHEX('"+Buffer.from(String(value??''),'utf8').toString('hex')+"') USING utf8mb4)";
export async function syncKoreanCatalogue(run=runMariaDbSql){
 await run('CREATE TABLE IF NOT EXISTS bout_item_locale_ko (item_id INT UNSIGNED PRIMARY KEY, original_name VARCHAR(255) NOT NULL, name_ko VARCHAR(255) NOT NULL, description_ko TEXT NOT NULL) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
 const items=[...new Map(localizedCatalogue.items.map(i=>[i.id,i])).values()];
 for(let i=0;i<items.length;i+=100){
  const rows=items.slice(i,i+100).map(item=>'('+Number(item.id)+','+hex(item.originalName)+','+hex(item.name)+','+hex(item.description)+')');
  await run('INSERT INTO bout_item_locale_ko (item_id,original_name,name_ko,description_ko) VALUES '+rows.join(',')+' ON DUPLICATE KEY UPDATE original_name=VALUES(original_name),name_ko=VALUES(name_ko),description_ko=VALUES(description_ko)');
 }
 await run('CREATE TABLE IF NOT EXISTS bout_monster_locale_ko (original_name VARCHAR(255) PRIMARY KEY, name_ko VARCHAR(255) NOT NULL) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
 await run('INSERT INTO bout_monster_locale_ko (original_name,name_ko) VALUES '+Object.entries(monsterNames).map(([a,b])=>'('+hex(a)+','+hex(b)+')').join(',')+' ON DUPLICATE KEY UPDATE name_ko=VALUES(name_ko)');
 await run('CREATE TABLE IF NOT EXISTS bout_character_type_locale_ko (type_id INT PRIMARY KEY, original_name VARCHAR(40) NOT NULL, name_ko VARCHAR(40) NOT NULL) CHARACTER SET utf8mb4');
 await run('INSERT INTO bout_character_type_locale_ko VALUES '+[[1,'Patch','패치'],[2,'Surge','서지'],[3,'Ram','램']].map(([id,a,b])=>'('+id+','+hex(a)+','+hex(b)+')').join(',')+' ON DUPLICATE KEY UPDATE name_ko=VALUES(name_ko)');
 return {items:items.length,monsters:Object.keys(monsterNames).length,types:3};
}
export async function syncCharacterDisplayName(account,name,run=runMariaDbSql){
 await run('CREATE TABLE IF NOT EXISTS bout_character_display_ko (account_key VARCHAR(40) PRIMARY KEY, display_name VARCHAR(64) NOT NULL) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
 await run('INSERT INTO bout_character_display_ko (account_key,display_name) VALUES ('+hex(account)+','+hex(name)+') ON DUPLICATE KEY UPDATE display_name=VALUES(display_name)');
}
export async function removeCharacterDisplayName(account,run=runMariaDbSql){
 await run('DELETE FROM bout_character_display_ko WHERE account_key='+hex(account));
}

export async function syncAccountDisplayName(account,name,run=runMariaDbSql){
 if(account===name)return;
 await run('CREATE TABLE IF NOT EXISTS bout_account_display_ko (account_key VARCHAR(40) PRIMARY KEY, display_name VARCHAR(64) NOT NULL) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin');
 await run('INSERT INTO bout_account_display_ko (account_key,display_name) VALUES ('+hex(account)+','+hex(name)+') ON DUPLICATE KEY UPDATE display_name=VALUES(display_name)');
}
export async function withLocalizedAccountNames(accounts,run=runMariaDbSql){
 const maps=await Promise.all(['bout_account_display_ko','bout_character_display_ko'].map(async table=>{
   try{return new Map(String(await run('SELECT account_key, HEX(display_name) FROM '+table)).trim().split(/\r?\n/).filter(Boolean).map(line=>{const [key,value]=line.split('\t');return [key,Buffer.from(value??'','hex').toString('utf8')];}));}catch{return new Map();}
 }));
 return accounts.map(account=>({...account,displayUsername:maps[0].get(account.username)||account.username,characterName:account.characterName?(maps[1].get(account.username)||account.characterName):account.characterName}));
}
