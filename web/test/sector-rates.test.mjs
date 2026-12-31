import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {once} from 'node:events';
import {createApp} from '../server.mjs';
import {SECTOR_RATE_DEFAULTS,readSectorRates} from '../server/sector-rates.mjs';

test('the standalone rates page reads, validates, persists and resets local settings',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bots-rates-'));
  const ratesFile=path.join(directory,'rates.properties');
  const server=await createApp({ratesFile});
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));await fs.rm(directory,{recursive:true,force:true});});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const origin='http://127.0.0.1:'+server.address().port;
  const endpoint=origin+'/api/sector-rates';
  const initial=await (await fetch(endpoint)).json();
  assert.deepEqual(initial,{rates:SECTOR_RATE_DEFAULTS,defaults:SECTOR_RATE_DEFAULTS});
  const html=await (await fetch(origin+'/config.html')).text();
  assert.match(html,/Restore staged defaults/);
  assert.match(html,/<option value="off-shop-drops">Off-shop \(Drop\) items<\/option>/);
  assert.match(html,/Add drop rule/);
  assert.match(html,/Add map override/);
  assert.match(html,/Reward and drop placeholders/);
  const schema=await (await fetch(origin+'/assets/ui/sector-reward-placeholders.json')).json();
  const draftFields=schema.fields.flatMap(group=>group.fields.map(([key])=>key));
  for(const key of ['hitCredit','equippedLuck','levelCap','auxiliaryResultWord'])assert.ok(draftFields.includes(key));
  assert.deepEqual(schema.tables.map(table=>table.key),['byMapRow','byDifficulty','byPartySize','byEvent','dropPoolFilters']);
  for(const key of Object.keys(SECTOR_RATE_DEFAULTS).filter(key=>!['dropRules','mapRewards','placeholders','battleDropWeights','baseDropWeights'].includes(key))){
    assert.ok(html.includes(`name="${key}"`),`config control for ${key}`);
  }
  assert.doesNotMatch(html,/name="(?:dropRate|boxesPerDrop|boxType)"/);
  const put=(rates,from=origin)=>fetch(endpoint,{method:'PUT',
    headers:{Origin:from,'Content-Type':'application/json'},body:JSON.stringify(rates)});
  const overrides={...SECTOR_RATE_DEFAULTS,dropPool:'all-items',expMultiplier:2.5,gigasMultiplier:0.5,
    expBase:42,expPerKill:4,gigasBase:50,gigasPerKill:3,pointsBase:12,pointsPerKill:2,
    partyExpPercent:25,coinExpPercent:10,pointsBoost:true,defeatMultiplier:0.5,timeoutMultiplier:0.25,
    dropChanceMultiplier:0.75,pvpMvpGigasBonus:120,pvpSecondaryGigasBonus:45,sectorBossKillerGigasBonus:90,
    mapRewards:[{map:3,expBase:0,pointsPerKill:5}],
    placeholders:{
      hitCredit:0,equippedLuck:10,alive:'no',elapsedSecondsCoefficient:-0.25,event:'EXP=2×',
      byMapRow:[{map:0,gigasMultiplier:2}],
      byDifficulty:[{difficulty:'elite',expBase:50}],
      byPartySize:[{partySize:1,partyExpPercent:0},{partySize:4,partyExpPercent:25}],
      byEvent:[{event:'EXP=2×',expMultiplier:2,dropMultiplier:1.25}],
      dropPoolFilters:[{itemId:1120100,map:3,weight:30,enemy:163,minRequiredLevel:5,maxRequiredLevel:10}],
    },
    botStractAmount:200,dropRules:[
      {source:'boss',item:'box',rate:100,count:3,boxType:21},
      {source:'subboss',item:'box',rate:0},
      {source:'breakable',item:'5',rate:0.5},
      {source:'enemy-163',item:'botStract',rate:0},
    ]};
  assert.equal((await put(overrides,'http://example.test')).status,403);
  assert.equal((await put(overrides)).status,200);
  assert.deepEqual(await readSectorRates(ratesFile),overrides);
  const saved=await fs.readFile(ratesFile,'utf8');
  assert.match(saved,/mapReward\.3\.expBase=0\nmapReward\.3\.pointsPerKill=5\n/);
  assert.match(saved,/dropRule\.boss\.box=100,3,21\ndropRule\.subboss\.box=0,0,0\ndropRule\.breakable\.5=0\.5,0,0\ndropRule\.enemy-163\.botStract=0,0,0\n/);
  assert.match(saved,/^placeholders=\{/m);
  const tagged={...overrides,dropPool:'off-shop-drops'};
  assert.equal((await put(tagged)).status,200);
  assert.deepEqual((await (await fetch(endpoint)).json()).rates,tagged);
  assert.deepEqual(await readSectorRates(ratesFile),tagged);
  assert.match(await fs.readFile(ratesFile,'utf8'),/^dropPool=off-shop-drops$/m);
  for(const invalid of [{expMultiplier:17},{dropPool:'unknown-pool'},
    {expBase:65536},{pointsPerKill:-1},{partyExpPercent:101},{pointsBoost:'true'},{dropChanceMultiplier:-1},
    {pvpMvpGigasBonus:-1},{pvpMvpGigasBonus:32768},{pvpSecondaryGigasBonus:1.5},{sectorBossKillerGigasBonus:32768},
    {mapRewards:[{map:31,expBase:1}]},
    {mapRewards:[{map:3}]},
    {mapRewards:[{map:3,expBase:1},{map:3,pointsBase:2}]},
    {placeholders:{hitCredit:-1}},
    {placeholders:{levelCap:1.5}},
    {placeholders:{unknown:1}},
    {placeholders:{byPartySize:[{partySize:9,partyExpPercent:1}]}},
    {placeholders:{byEvent:[{event:'Double EXP',expMultiplier:1},{event:'Double EXP',expMultiplier:2}]}},
    {placeholders:{dropPoolFilters:[{itemId:1120100,minRequiredLevel:20,maxRequiredLevel:5}]}},
    {dropRules:[{source:'enemy-65535',item:'8',rate:99}]},
    {dropRules:[{source:'boss',item:'5',rate:99,boxType:21}]},
    {dropRules:[overrides.dropRules[0],overrides.dropRules[0]]}]){
    assert.equal((await put({...overrides,...invalid})).status,400);
  }
  assert.deepEqual(await readSectorRates(ratesFile),tagged);
  assert.equal((await put(initial.defaults)).status,200);
  assert.deepEqual(await readSectorRates(ratesFile),SECTOR_RATE_DEFAULTS);
});

test('rates keep legacy settings and enumerate all recovered ground models',async t=>{
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'bots-rates-legacy-'));
  t.after(()=>fs.rm(directory,{recursive:true,force:true}));
  const file=path.join(directory,'rates.properties');
  const legacy={dropPool:'own-bot',expMultiplier:1,gigasMultiplier:1};
  await fs.writeFile(file,Object.entries({dropRate:100,boxesPerDrop:3,boxType:21,...legacy}).map(([key,value])=>`${key}=${value}`).join('\n'));
  assert.deepEqual(await readSectorRates(file),SECTOR_RATE_DEFAULTS);
  await fs.appendFile(file,'\nexpBase=42\nplaceholders={broken json');
  assert.deepEqual(await readSectorRates(file),{...SECTOR_RATE_DEFAULTS,expBase:42});
  const read=async relative=>JSON.parse(await fs.readFile(new URL(relative,import.meta.url),'utf8'));
  const catalog=await read('../assets/ui/sector-drop-catalog.json');
  const items=await read('../../assets/meshes/sector-items.json');
  assert.deepEqual([...Object.keys(catalog.items).filter(key=>/^\d+$/.test(key)),...Object.keys(catalog.boxModels)],Object.keys(items.types));
  const sources=await read('../assets/ui/sector-drop-sources.json');
  assert.equal(sources.maps[0][0],'normal');
  assert.equal(sources.maps[0][18],'breakable');
  assert.equal(sources.maps[0][36],'boss','Training Camp Bubbleboy clears the Sector without a boss plate');
  assert.equal(sources.maps[5][45],'boss','Mine Entrance Crypto-King clears the Sector without a boss plate');
  assert.equal(sources.maps[14][60],'boss','Storage-Master clears the Sector without a boss plate');
  assert.equal(sources.maps[22][88],'breakable','a final objective box keeps its breakable category');
  assert.equal(sources.finalObjectives.length,31);
  assert.deepEqual(sources.finalObjectives[0],[36]);
  assert.deepEqual(sources.finalObjectives[22],[88],'breakable objectives still gate the clear');
  assert.equal(sources.maps[3][0],'elite');
  assert.equal(sources.maps[3][49],'boss');
  assert.equal(sources.maps[6][5],'subboss','HeatCORE-Shock has a boss plate before the final section');
  assert.equal(sources.maps[6][32],'boss','Bugbear-Alpha clears HeatCORE-I');
});
