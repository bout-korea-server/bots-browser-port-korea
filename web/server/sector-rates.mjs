import fs from 'node:fs/promises';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';

const readCatalog=name=>JSON.parse(readFileSync(new URL('../assets/ui/'+name+'.json',import.meta.url),'utf8'));
const catalog=readCatalog('sector-drop-catalog');
const dropSourcesCatalog=readCatalog('sector-drop-sources');
const enemies=new Set(dropSourcesCatalog.definitions.map(({id})=>id));
const sources=new Set([...Object.keys(catalog.sources),...Array.from(enemies,id=>'enemy-'+id)]);
const boxTypes=Object.keys(catalog.boxModels).map(Number);
const planetRecords=readCatalog('maps').tables.planet.records;
const sectorMaps=new Set(planetRecords.map(({wireId})=>wireId));
export const SECTOR_MAP_METADATA=new Map(planetRecords.map((rec,idx)=>{
  const rowSources=dropSourcesCatalog.maps?.[idx]??[];
  const isElite=/elite/i.test(rec.name??'')||rowSources.includes('elite');
  return [rec.wireId,Object.freeze({
    wireId:rec.wireId,
    name:rec.name,
    requiredLevel:Number.isFinite(rec.level)?rec.level:1,
    difficulty:isElite?'elite':'normal',
  })];
}));
const placeholderSchema=readCatalog('sector-reward-placeholders');
const placeholderCatalogs={maps:sectorMaps,enemies,sources:new Set(Object.keys(catalog.sources))};
const placeholderFields=new Map(placeholderSchema.fields.flatMap(({fields})=>fields).map(([key,,type])=>[key,type]));
const placeholderTables=new Map(placeholderSchema.tables.map(table=>[table.key,table]));
const awardCoefficients=Object.freeze({
  expBase:200, expPerKill:15, gigasBase:150, gigasPerKill:10, pointsBase:0, pointsPerKill:0,
});
const formulaDefaults=Object.freeze({
  ...awardCoefficients,
  partyExpPercent:0, coinExpPercent:0, pointsBoost:false,
  defeatMultiplier:0, timeoutMultiplier:0, dropChanceMultiplier:1,
  pvpMvpGigasBonus:0, pvpSecondaryGigasBonus:0, sectorBossKillerGigasBonus:0,
});

export const BATTLE_DROP_TYPES=Object.freeze([5,7,8,9,10]);
export const BASE_DROP_TYPES=Object.freeze([5,6,7,8,9,10]);
export const DEFAULT_BATTLE_DROP_WEIGHTS=Object.freeze({5:30,7:20,8:20,9:20,10:10});
export const DEFAULT_BASE_DROP_WEIGHTS=Object.freeze({5:25,6:10,7:20,8:20,9:15,10:10});
const arenaDropDefaults=Object.freeze({
  battleDropsEnabled:true,battleDropIntervalSec:20,battleDropMaxActive:4,battleDropWeights:DEFAULT_BATTLE_DROP_WEIGHTS,
  baseDropsEnabled:true,baseDropIntervalSec:25,baseDropMaxActive:4,baseDropWeights:DEFAULT_BASE_DROP_WEIGHTS,
});

// Reward boxes are opt-in through per-source rules.
export const SECTOR_RATE_DEFAULTS=Object.freeze({
  dropPool:'own-bot',expMultiplier:1,gigasMultiplier:1,
  botStractAmount:0,...formulaDefaults,dropRules:Object.freeze([]),mapRewards:Object.freeze([]),
  placeholders:Object.freeze({}),...arenaDropDefaults,
});
export const SECTOR_RATES_SCHEMA_META=Object.freeze({
  dropPool:{enum:Object.freeze(['own-bot','all-items','off-shop-drops']),default:'own-bot'},
  botStractAmount:{type:'integer',minimum:0,maximum:0x7fffffff,default:0},
  expBase:{type:'integer',minimum:0,maximum:65535,default:200},
  expPerKill:{type:'integer',minimum:0,maximum:65535,default:15},
  expMultiplier:{type:'number',minimum:0,maximum:16,default:1},
  gigasBase:{type:'integer',minimum:0,maximum:65535,default:150},
  gigasPerKill:{type:'integer',minimum:0,maximum:65535,default:10},
  gigasMultiplier:{type:'number',minimum:0,maximum:16,default:1},
  pointsBase:{type:'integer',minimum:0,maximum:65535,default:0},
  pointsPerKill:{type:'integer',minimum:0,maximum:65535,default:0},
  pointsBoost:{type:'boolean',default:false},
  partyExpPercent:{type:'number',minimum:0,maximum:100,default:0},
  coinExpPercent:{type:'number',minimum:0,maximum:100,default:0},
  defeatMultiplier:{type:'number',minimum:0,maximum:16,default:0},
  timeoutMultiplier:{type:'number',minimum:0,maximum:16,default:0},
  dropChanceMultiplier:{type:'number',minimum:0,maximum:16,default:1},
  pvpMvpGigasBonus:{type:'integer',minimum:0,maximum:32767,default:0},
  pvpSecondaryGigasBonus:{type:'integer',minimum:0,maximum:32767,default:0},
  sectorBossKillerGigasBonus:{type:'integer',minimum:0,maximum:32767,default:0},
  battleDropsEnabled:{type:'boolean',default:true},
  battleDropIntervalSec:{type:'number',minimum:1,maximum:600,default:20},
  battleDropMaxActive:{type:'integer',minimum:0,maximum:20,default:4},
  battleDropWeights:Object.freeze({types:BATTLE_DROP_TYPES,minimum:0,maximum:1000,default:DEFAULT_BATTLE_DROP_WEIGHTS}),
  baseDropsEnabled:{type:'boolean',default:true},
  baseDropIntervalSec:{type:'number',minimum:1,maximum:600,default:25},
  baseDropMaxActive:{type:'integer',minimum:0,maximum:20,default:4},
  baseDropWeights:Object.freeze({types:BASE_DROP_TYPES,minimum:0,maximum:1000,default:DEFAULT_BASE_DROP_WEIGHTS}),
  validSourcesCount:sources.size,
  validItems:Object.freeze(Object.keys(catalog.items)),
  validBoxTypes:Object.freeze([...boxTypes]),
  sectorMapCount:sectorMaps.size,
});
const fields=Object.keys(SECTOR_RATE_DEFAULTS).filter(key=>!['dropRules','mapRewards','placeholders','battleDropWeights','baseDropWeights'].includes(key));
const legacyFields=['dropPool','expMultiplier','gigasMultiplier'];
export const sectorRatesFile=process.env.BOTS_SECTOR_RATES_FILE||
  fileURLToPath(new URL('../../runtime/state/sector-rates.properties',import.meta.url));

function validPercent(rate){return Number.isFinite(rate)&&rate>=0&&rate<=100;}

function validPlaceholder(typeName,value) {
  const type=placeholderSchema.types[typeName];
  if(type.catalog)return placeholderCatalogs[type.catalog].has(value);
  if(type.options)return typeof value==='string'&&Object.hasOwn(type.options,value);
  if(type.maxLength)return typeof value==='string'&&value.trim()===value&&value.length>0&&value.length<=type.maxLength;
  return Number.isFinite(value)&&value>=type.min&&value<=type.max&&(type.step==='any'||Number.isInteger(value));
}

function validatePlaceholderTable(table,rows) {
  if(!Array.isArray(rows)||rows.length>100)throw new RangeError('Use up to 100 rows for '+table.label);
  const [matchKey,,matchType]=table.match;
  const rewardFields=table.rewards?placeholderSchema.rewardFields:[];
  const fields=new Map([...rewardFields,...(table.fields??[])].map(([key,,type])=>[key,type]));
  const seen=new Set();
  for(const row of rows){
    if(!row||!validPlaceholder(matchType,row[matchKey])||(!table.allowRepeat&&seen.has(row[matchKey])))
      throw new RangeError('Enter a valid row key for '+table.label+' and check for duplicates');
    const settings=Object.entries(row).filter(([key])=>key!==matchKey);
    if(!settings.length||!settings.every(([key,value])=>fields.has(key)&&validPlaceholder(fields.get(key),value)))
      throw new RangeError('Enter at least one valid setting per row for '+table.label);
    if(row.minRequiredLevel>row.maxRequiredLevel)throw new RangeError('Minimum required level exceeds maximum');
    seen.add(row[matchKey]);
  }
}

function validatePlaceholders(value) {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new RangeError('Invalid reward placeholders');
  for(const [key,setting] of Object.entries(value)){
    if(placeholderTables.has(key))validatePlaceholderTable(placeholderTables.get(key),setting);
    else if(!placeholderFields.has(key)||!validPlaceholder(placeholderFields.get(key),setting))
      throw new RangeError('Invalid reward placeholder '+key);
  }
  return value;
}

function readPlaceholders(raw) {
  if(!raw)return {};
  try{return validatePlaceholders(JSON.parse(raw));}
  catch(error){
    if(error instanceof RangeError||error instanceof SyntaxError)return {};
    throw error;
  }
}

function readSetting(key,value) {
  if(key==='dropPool')return value;
  if(key==='pointsBoost'||key==='battleDropsEnabled'||key==='baseDropsEnabled')return ({true:true,false:false})[value?.trim()];
  return value?.trim()?Number(value):NaN;
}

function validateArenaDropWeights(raw,allowedTypes,defaults,label) {
  if(raw===undefined)return {...defaults};
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new RangeError('Invalid '+label+' drop weights');
  const allowed=new Set(allowedTypes);
  for(const key of Object.keys(raw)){
    const num=Number(key);
    if(!/^\d+$/.test(key)||!allowed.has(num))throw new RangeError('Invalid '+label+' drop type '+key);
  }
  const out={};
  for(const type of allowedTypes){
    const val=Object.hasOwn(raw,type)?raw[type]:Object.hasOwn(raw,String(type))?raw[String(type)]:defaults[type];
    if(!Number.isInteger(val)||val<0||val>1000)throw new RangeError(label+' drop weights must be whole numbers from 0 to 1000');
    out[type]=val;
  }
  return out;
}

function validateArenaDropSettings(value) {
  const battleDropsEnabled=Object.hasOwn(value,'battleDropsEnabled')?value.battleDropsEnabled:arenaDropDefaults.battleDropsEnabled;
  const battleDropIntervalSec=Object.hasOwn(value,'battleDropIntervalSec')?value.battleDropIntervalSec:arenaDropDefaults.battleDropIntervalSec;
  const battleDropMaxActive=Object.hasOwn(value,'battleDropMaxActive')?value.battleDropMaxActive:arenaDropDefaults.battleDropMaxActive;
  const baseDropsEnabled=Object.hasOwn(value,'baseDropsEnabled')?value.baseDropsEnabled:arenaDropDefaults.baseDropsEnabled;
  const baseDropIntervalSec=Object.hasOwn(value,'baseDropIntervalSec')?value.baseDropIntervalSec:arenaDropDefaults.baseDropIntervalSec;
  const baseDropMaxActive=Object.hasOwn(value,'baseDropMaxActive')?value.baseDropMaxActive:arenaDropDefaults.baseDropMaxActive;
  if(typeof battleDropsEnabled!=='boolean'||typeof baseDropsEnabled!=='boolean')
    throw new RangeError('Arena drop toggles must be true or false');
  if(![battleDropIntervalSec,baseDropIntervalSec].every(n=>Number.isFinite(n)&&n>=1&&n<=600))
    throw new RangeError('Arena drop interval must be between 1 and 600 seconds');
  if(![battleDropMaxActive,baseDropMaxActive].every(n=>Number.isInteger(n)&&n>=0&&n<=20))
    throw new RangeError('Arena drop max active count must be a whole number from 0 to 20');
  return {
    battleDropsEnabled,
    battleDropIntervalSec,
    battleDropMaxActive,
    battleDropWeights:validateArenaDropWeights(value.battleDropWeights,BATTLE_DROP_TYPES,DEFAULT_BATTLE_DROP_WEIGHTS,'Battle'),
    baseDropsEnabled,
    baseDropIntervalSec,
    baseDropMaxActive,
    baseDropWeights:validateArenaDropWeights(value.baseDropWeights,BASE_DROP_TYPES,DEFAULT_BASE_DROP_WEIGHTS,'Base'),
  };
}

export function pickWeightedArenaDropType(weights,randModFn,{allowedTypes=null}={}){
  if(!weights||typeof weights!=='object'||typeof randModFn!=='function')return null;
  const allowed=allowedTypes?new Set(allowedTypes):null;
  const entries=[];
  let total=0;
  for(const [k,v] of Object.entries(weights)){
    const type=Number(k);
    const weight=Math.trunc(Number(v)||0);
    if(!Number.isInteger(type)||weight<=0||(allowed&&!allowed.has(type)))continue;
    entries.push([type,weight]);
    total+=weight;
  }
  if(total<=0)return null;
  let roll=randModFn(total);
  for(const [type,weight] of entries){
    if(roll<weight)return type;
    roll-=weight;
  }
  return entries[entries.length-1]?.[0]??null;
}

function validateFormula(value) {
  const formula=Object.fromEntries(Object.entries(formulaDefaults).map(([key, fallback])=>
    [key, Object.hasOwn(value,key) ? value[key] : fallback]));
  const isWord=amount=>Number.isInteger(amount)&&amount>=0&&amount<=65535;
  if(!Object.keys(awardCoefficients).every(key=>isWord(formula[key])))
    throw new RangeError('Reward coefficients must be whole numbers from 0 to 65535');
  if(![formula.partyExpPercent,formula.coinExpPercent].every(validPercent)||typeof formula.pointsBoost!=='boolean')
    throw new RangeError('Invalid EXP bonus percentage or points boost');
  if(![formula.defeatMultiplier,formula.timeoutMultiplier,formula.dropChanceMultiplier]
      .every(rate=>Number.isFinite(rate)&&rate>=0&&rate<=16))
    throw new RangeError('Multipliers must be between 0 and 16');
  const isShortWord=amount=>Number.isInteger(amount)&&amount>=0&&amount<=32767;
  if(![formula.pvpMvpGigasBonus,formula.pvpSecondaryGigasBonus,formula.sectorBossKillerGigasBonus].every(isShortWord))
    throw new RangeError('Match award Gigas bonuses must be whole numbers from 0 to 32767');
  const mapRewards=Object.hasOwn(value,'mapRewards')?value.mapRewards:[];
  if(!Array.isArray(mapRewards)||mapRewards.length>sectorMaps.size)throw new RangeError('Invalid map reward overrides');
  const seen=new Set();
  const overrides=mapRewards.map(rule=>{
    if(!rule||typeof rule!=='object'||!sectorMaps.has(rule.map)||seen.has(rule.map))
      throw new RangeError('Choose one override per Sector map');
    const coefficients=Object.entries(rule).filter(([key])=>key!=='map');
    if(!coefficients.length||!coefficients.every(([key,amount])=>Object.hasOwn(awardCoefficients,key)&&isWord(amount)))
      throw new RangeError('Enter at least one valid reward coefficient for each map override');
    seen.add(rule.map);
    return {map:rule.map,...Object.fromEntries(coefficients)};
  });
  return {...formula,mapRewards:overrides};
}

export function validateSectorRates(value){
  if(!value||typeof value!=='object'||Array.isArray(value)||!legacyFields.every(key=>Object.hasOwn(value,key)))
    throw new RangeError('Enter all Sector settings');
  const {dropPool,expMultiplier,gigasMultiplier,botStractAmount=0,dropRules=[],placeholders={}}=value;
  if(!['own-bot','all-items','off-shop-drops'].includes(dropPool))throw new RangeError('Choose a drop pool');
  if(![expMultiplier,gigasMultiplier].every(rate=>Number.isFinite(rate)&&rate>=0&&rate<=16))throw new RangeError('Multipliers must be between 0 and 16');
  if(!Number.isInteger(botStractAmount)||botStractAmount<0||botStractAmount>0x7fffffff)throw new RangeError('Invalid Bot-stract amount');
  if(!Array.isArray(dropRules)||dropRules.length>1000)throw new RangeError('Invalid drop rules');
  const seen=new Set();
  const rules=dropRules.map(rule=>{
    if(!rule||typeof rule!=='object')throw new RangeError('Invalid drop rule');
    const {source,item,rate,count,boxType:model}=rule;
    if(!sources.has(source)||typeof item!=='string'||!Object.hasOwn(catalog.items,item)||!validPercent(rate))
      throw new RangeError('Choose a source, an item and a chance from 0 to 100 percent');
    if(count!==undefined&&(!Number.isInteger(count)||count<1||count>100))throw new RangeError('Invalid drop count');
    if(model!==undefined&&(!['box','botStract'].includes(item)||!boxTypes.includes(model)))throw new RangeError('Invalid box model override');
    const key=source+'.'+item;
    if(seen.has(key))throw new RangeError('Each source and item pair can have one rule');
    seen.add(key);
    return {source,item,rate,...(count===undefined?{}:{count}),...(model===undefined?{}:{boxType:model})};
  });
  return {dropPool,expMultiplier,gigasMultiplier,botStractAmount,dropRules:rules,...validateFormula(value),
    placeholders:validatePlaceholders(placeholders),...validateArenaDropSettings(value)};
}

export async function readSectorRates(file=sectorRatesFile){
  try{
    const raw=await fs.readFile(file,'utf8');
    const properties=Object.fromEntries(raw.split(/\r?\n/).filter(line=>line.includes('=')).map(line=>{
      const separator=line.indexOf('=');
      return [line.slice(0,separator),line.slice(separator+1)];
    }));
    const value=Object.fromEntries(fields.filter(key=>Object.hasOwn(properties,key))
      .map(key=>[key,readSetting(key,properties[key])]));
    value.dropRules=Object.entries(properties).filter(([key])=>key.startsWith('dropRule.')).map(([key,entry])=>{
      const [,source,item]=key.split('.'),[rate,count,boxType]=entry.split(',').map(Number);
      return {source,item,rate,...(count?{count}:{}),...(boxType?{boxType}:{})};
    });
    const mapRewards=new Map();
    for(const [key,entry] of Object.entries(properties).filter(([key])=>key.startsWith('mapReward.'))){
      const [,row,field,extra]=key.split('.');
      if(!/^\d+$/.test(row)||extra!==undefined||!Object.hasOwn(awardCoefficients,field)||!entry?.trim())
        throw new RangeError('Invalid map reward property');
      const map=Number(row);
      if(!mapRewards.has(map))mapRewards.set(map,{map});
      mapRewards.get(map)[field]=Number(entry);
    }
    value.mapRewards=[...mapRewards.values()];
    const readWeights=(prefix,defaults)=>{
      const entries=Object.entries(properties).filter(([key])=>key.startsWith(prefix));
      if(!entries.length)return undefined;
      const out={...defaults};
      for(const [key,entry] of entries){
        const type=key.slice(prefix.length);
        if(!/^\d+$/.test(type)||!entry?.trim())throw new RangeError('Invalid arena drop weight property');
        out[Number(type)]=Number(entry);
      }
      return out;
    };
    const battleDropWeights=readWeights('battleDropWeight.',DEFAULT_BATTLE_DROP_WEIGHTS);
    if(battleDropWeights)value.battleDropWeights=battleDropWeights;
    const baseDropWeights=readWeights('baseDropWeight.',DEFAULT_BASE_DROP_WEIGHTS);
    if(baseDropWeights)value.baseDropWeights=baseDropWeights;
    value.placeholders=readPlaceholders(properties.placeholders);
    return validateSectorRates(value);
  }catch(error){
    if(error.code==='ENOENT'||error instanceof RangeError)return {...SECTOR_RATE_DEFAULTS};
    throw error;
  }
}

function flattenPlaceholdersForJava(placeholders={}) {
  const lines=[];
  const scalarKeys=[
    'clearMultiplier','pointsMultiplier','aliveMultiplier',
    'requiredLevelCoefficient','characterLevelCoefficient','elapsedSecondsCoefficient',
    'eventDropMultiplier','luckDropMultiplier','event',
  ];
  for(const key of scalarKeys){
    if(placeholders[key]!==undefined)lines.push(`ph.${key}=${placeholders[key]}`);
  }
  for(const row of placeholders.byMapRow??[]){
    for(const [k,v] of Object.entries(row)){
      if(k!=='map')lines.push(`ph.byMap.${row.map}.${k}=${v}`);
    }
  }
  for(const row of placeholders.byDifficulty??[]){
    for(const [k,v] of Object.entries(row)){
      if(k!=='difficulty')lines.push(`ph.byDiff.${row.difficulty}.${k}=${v}`);
    }
  }
  for(const row of placeholders.byPartySize??[]){
    for(const [k,v] of Object.entries(row)){
      if(k!=='partySize')lines.push(`ph.byParty.${row.partySize}.${k}=${v}`);
    }
  }
  if(placeholders.event){
    const activeEvent=(placeholders.byEvent??[]).find(r=>r.event===placeholders.event);
    if(activeEvent){
      for(const [k,v] of Object.entries(activeEvent)){
        if(k!=='event')lines.push(`ph.activeEvent.${k}=${v}`);
      }
    }
  }
  const filters=placeholders.dropPoolFilters??[];
  lines.push(`ph.dropFilterCount=${filters.length}`);
  filters.forEach((f,i)=>{
    const cols=[
      f.itemId??'',
      f.weight??1,
      f.botType??'',
      f.minRequiredLevel??'',
      f.maxRequiredLevel??'',
      f.map??'',
      f.difficulty??'',
      f.source??'',
      f.enemy??'',
      f.fieldGunEquipped??'',
      f.outcome??'',
    ];
    lines.push(`ph.dropFilter.${i}=${cols.join(',')}`);
  });
  return lines;
}

const BOT_TYPE_BY_ID={1:'patch',2:'surge',3:'ram'};

export function evaluateSectorRewards(rates=SECTOR_RATE_DEFAULTS,serverConfig={},context={}){
  const {
    map=0,outcome='clear',kills=0,partySize=1,alive=true,
    characterLevel=1,elapsedSeconds=0,equippedLuck=0,
  }=context;
  const meta=SECTOR_MAP_METADATA.get(map)??{wireId:map,name:`Map ${map}`,requiredLevel:1,difficulty:'normal'};
  const difficulty=context.difficulty??meta.difficulty;
  const mapRequiredLevel=meta.requiredLevel;
  const ph=rates?.placeholders??{};
  const mapOverride=(rates?.mapRewards??[]).find(r=>r.map===map)??null;
  const byMapRow=(ph.byMapRow??[]).find(r=>r.map===map)??null;
  const byDiff=(ph.byDifficulty??[]).find(r=>r.difficulty===difficulty)??null;
  const byParty=(ph.byPartySize??[]).find(r=>r.partySize===partySize)??null;
  const eventName=context.event??ph.event;
  const activeEvent=eventName?(ph.byEvent??[]).find(r=>r.event===eventName)??null:null;

  const pickCoeff=(field,fallback)=>{
    if(mapOverride?.[field]!==undefined)return mapOverride[field];
    if(byParty?.[field]!==undefined)return byParty[field];
    if(byDiff?.[field]!==undefined)return byDiff[field];
    if(activeEvent?.[field]!==undefined)return activeEvent[field];
    return rates?.[field]??fallback;
  };
  const outcomeRate=outcome==='clear'
    ?(ph.clearMultiplier??1)
    :outcome==='timeout'
      ?(rates?.timeoutMultiplier??0)
      :(rates?.defeatMultiplier??0);
  const aliveMult=(alive&&ph.aliveMultiplier!==undefined)?ph.aliveMultiplier:1;
  const additive=
    (ph.requiredLevelCoefficient??0)*mapRequiredLevel+
    (ph.characterLevelCoefficient??0)*characterLevel+
    (ph.elapsedSecondsCoefficient??0)*elapsedSeconds;

  const multFor=key=>
    (byMapRow?.[key]??1)*
    (byDiff?.[key]??1)*
    (byParty?.[key]??1)*
    (activeEvent?.[key]??1);

  const rawExpBase=pickCoeff('expBase',awardCoefficients.expBase)+pickCoeff('expPerKill',awardCoefficients.expPerKill)*kills+additive;
  const rawGigasBase=pickCoeff('gigasBase',awardCoefficients.gigasBase)+pickCoeff('gigasPerKill',awardCoefficients.gigasPerKill)*kills+additive;
  const rawPointsBase=pickCoeff('pointsBase',awardCoefficients.pointsBase)+pickCoeff('pointsPerKill',awardCoefficients.pointsPerKill)*kills;

  const exp=outcomeRate>0
    ?Math.min(0xffff,Math.max(0,Math.round(Math.max(0,rawExpBase)*(rates?.expMultiplier??1)*(serverConfig?.eventExpMultiplier??1)*multFor('expMultiplier')*outcomeRate*aliveMult)))
    :0;
  const partyExpPct=byParty?.partyExpPercent??rates?.partyExpPercent??0;
  const coinExpPct=rates?.coinExpPercent??0;
  const partyExp=outcomeRate>0?Math.min(0xffff-exp,Math.round(exp*partyExpPct/100)):0;
  const coinExp=outcomeRate>0?Math.min(0xffff-exp-partyExp,Math.round(exp*coinExpPct/100)):0;
  const gigas=outcomeRate>0
    ?Math.min(0xffff,Math.max(0,Math.round(Math.max(0,rawGigasBase)*(rates?.gigasMultiplier??1)*(serverConfig?.eventGigasMultiplier??1)*multFor('gigasMultiplier')*outcomeRate*aliveMult)))
    :0;
  const pointsCap=rates?.pointsBoost?32767:0xffff;
  const points=outcomeRate>0
    ?Math.min(pointsCap,Math.max(0,Math.round(Math.max(0,rawPointsBase)*(ph.pointsMultiplier??1)*multFor('pointsMultiplier')*outcomeRate*aliveMult)))
    :0;
  const luckScale=1+(Math.max(0,equippedLuck)*(serverConfig?.luckDropChancePerPoint??0)*(ph.luckDropMultiplier??1))/100;
  const effectiveDropChanceMultiplier=
    (rates?.dropChanceMultiplier??1)*
    (serverConfig?.eventDropMultiplier??1)*
    (ph.eventDropMultiplier??1)*
    (activeEvent?.dropMultiplier??1)*
    luckScale;

  return {
    exp,partyExp,coinExp,totalExp:exp+partyExp+coinExp,gigas,points,
    effectiveDropChanceMultiplier,difficulty,mapRequiredLevel,
  };
}

export function selectWeightedDropItem(dropPoolFilters=[],context={},randIntFn=n=>Math.floor(Math.random()*n)){
  if(!Array.isArray(dropPoolFilters)||dropPoolFilters.length===0)return null;
  const botKey=typeof context.botType==='number'?BOT_TYPE_BY_ID[context.botType]:context.botType;
  const fgKey=context.fieldGunEquipped===true?'yes':context.fieldGunEquipped===false?'no':context.fieldGunEquipped;
  const candidates=[];
  let totalWeight=0;
  for(const entry of dropPoolFilters){
    if(!entry||!Number.isInteger(entry.itemId)||entry.itemId<=0)continue;
    const weight=entry.weight===undefined?1:Number(entry.weight);
    if(!Number.isFinite(weight)||weight<=0)continue;
    if(entry.map!==undefined&&context.map!==undefined&&entry.map!==context.map)continue;
    if(entry.difficulty!==undefined&&context.difficulty!==undefined&&entry.difficulty!==context.difficulty)continue;
    if(entry.source!==undefined&&context.source!==undefined&&entry.source!==context.source)continue;
    if(entry.enemy!==undefined&&context.enemy!==undefined&&entry.enemy!==context.enemy)continue;
    if(entry.botType!==undefined&&botKey!==undefined&&entry.botType!==botKey)continue;
    if(entry.minRequiredLevel!==undefined&&context.playerLevel!==undefined&&context.playerLevel<entry.minRequiredLevel)continue;
    if(entry.maxRequiredLevel!==undefined&&context.playerLevel!==undefined&&context.playerLevel>entry.maxRequiredLevel)continue;
    if(entry.outcome!==undefined&&context.outcome!==undefined&&entry.outcome!==context.outcome)continue;
    if(entry.fieldGunEquipped!==undefined&&fgKey!==undefined&&entry.fieldGunEquipped!==fgKey)continue;
    candidates.push([entry.itemId,weight]);
    totalWeight+=weight;
  }
  if(totalWeight<=0||candidates.length===0)return null;
  let roll=randIntFn(totalWeight);
  for(const [itemId,weight] of candidates){
    if(roll<weight)return {itemId,totalWeight,candidateCount:candidates.length};
    roll-=weight;
  }
  return {itemId:candidates[candidates.length-1][0],totalWeight,candidateCount:candidates.length};
}

export async function saveSectorRates(value,file=sectorRatesFile){
  const rates=validateSectorRates(value);
  await fs.mkdir(path.dirname(file),{recursive:true});
  const temp=file+'.'+randomUUID()+'.tmp';
  try{
    const rules=rates.dropRules.map(({source,item,rate,count=0,boxType=0})=>`dropRule.${source}.${item}=${rate},${count},${boxType}`);
    const mapRewards=rates.mapRewards.flatMap(({map,...coefficients})=>
      Object.entries(coefficients).map(([key,amount])=>`mapReward.${map}.${key}=${amount}`));
    const battleWeights=Object.entries(rates.battleDropWeights).map(([type,weight])=>`battleDropWeight.${type}=${weight}`);
    const baseWeights=Object.entries(rates.baseDropWeights).map(([type,weight])=>`baseDropWeight.${type}=${weight}`);
    const placeholders='placeholders='+JSON.stringify(rates.placeholders);
    const flatPh=flattenPlaceholdersForJava(rates.placeholders);
    await fs.writeFile(temp,[...fields.map(key=>key+'='+rates[key]),...battleWeights,...baseWeights,...mapRewards,...rules,placeholders,...flatPh].join('\n')+'\n',{flag:'wx'});
    await fs.rename(temp,file);
  }finally{
    await fs.rm(temp,{force:true});
  }
  return rates;
}
