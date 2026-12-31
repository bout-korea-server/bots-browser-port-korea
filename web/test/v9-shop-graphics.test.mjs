import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {koShopTerm,koOwnedTerm,bindOwnedSlot} from '../src/shop-presentation-ko.js';
import {localizeItemCatalogue,koManifestText} from '../src/ko-text.js';
import {trackWebGLResolution,configureModelTextureSampling,preferGraphicsAntialias} from '../src/webgl-resolution.js';
import {nativeEquipFamily} from '../server/native-inventory.mjs';
const catalogue=JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json',import.meta.url),'utf8'));
const items=new Map(catalogue.items.map(item=>[item.id,item]));
test('all original shop variants retain actual server catalogue units',()=>{
  const counts={};
  for(const entry of catalogue.shop.entries)for(const id of entry.headIds.slice(1,4)){
    const item=items.get(id);if(!item)continue;
    const term=koShopTerm(item),unit=item.unknown55??0;
    counts[unit]=(counts[unit]??0)+1;
    if(unit===0)assert.equal(term,'영구');
    if(unit===1)assert.match(term,/^\d+(일|년)$/);
    if(unit===2)assert.equal(term,item.days+'회');
    if(unit===3)assert.equal(term,item.days+'판');
  }
  for(const unit of [0,1,2,3])assert.ok(counts[unit]>0,'catalogue unit '+unit);
});
test('remaining server instance quantity uses its flag (not purchased duration)',()=>{
  assert.equal(koOwnedTerm({flag:1,days:7*24},{unknown55:1}),'7일');
  assert.equal(koOwnedTerm({flag:1,days:12},{unknown55:1}),'12시간');
  assert.equal(koOwnedTerm({flag:1,days:365*24},{unknown55:1}),'1년');
  assert.equal(koOwnedTerm({flag:2,days:20},{unknown55:2}),'20회');
  assert.equal(koOwnedTerm({flag:3,days:100},{unknown55:3}),'100판');
  assert.equal(koOwnedTerm({flag:0,days:0},{unknown55:0}),'영구');
  assert.equal(koOwnedTerm({flag:4,days:100},{unknown55:3}),'미사용');
  assert.equal(koOwnedTerm(null,{unknown55:1}),'');
  assert.equal(koManifestText(303),'%d판');
});
test('localized fallback text uses same quantity unit',()=>{
  for(const unit of [0,1,2,3]){
    const i={id:1234567,name:'Test',description:'An unknown description.',unknown55:unit,days:20};
    assert.ok(localizeItemCatalogue({items:[i]}).items[0].description.includes(koShopTerm(i)));
  }
});
test('single click selects; double click activates once; disabled / special mode safe',()=>{
  const calls=[],button={disabled:false};
  const ev={preventDefault(){},stopPropagation(){}};
  bindOwnedSlot(button,()=>calls.push('select'),()=>calls.push('equip'));
  button.onclick();button.onclick();button.ondblclick(ev);
  assert.deepEqual(calls,['select','select','equip']);
  button.disabled=true;button.onclick();button.ondblclick(ev);
  assert.equal(calls.length,3);
  button.disabled=false;bindOwnedSlot(button,()=>calls.push('select'),null);button.ondblclick(ev);
  assert.equal(calls.length,3);
  for(const [id,type,family] of [[1110100,1,'parts'],[3010001,1,'gear'],[4010001,1,'pack'],[7010001,1,'parts'],[8020001,1,'gear']])
    assert.equal(nativeEquipFamily(id,type).family,family);
  assert.equal(nativeEquipFamily(5010001,1).family,undefined);
});
test('deferred resize only clears the backing buffer at render time',()=>{
  const stage=new EventTarget(),view=Object.assign(new EventTarget(),{devicePixelRatio:1});
  let bounds={width:800,height:600};
  const calls=[];
  const canvas=Object.assign(new EventTarget(),{closest:()=>stage,ownerDocument:{defaultView:view},getBoundingClientRect:()=>bounds});
  const renderer={domElement:canvas,setPixelRatio:r=>calls.push(['ratio',r]),setSize:(w,h)=>calls.push(['size',w,h])};
  const dispose=trackWebGLResolution(renderer,800,600,{deferToFrame:true});
  assert.deepEqual(calls,[['ratio',1],['size',800,600]]);
  bounds={width:1600,height:1200};stage.dispatchEvent(new Event('stage-fit'));view.dispatchEvent(new Event('resize'));
  assert.equal(calls.length,2);
  dispose.flush();assert.deepEqual(calls.at(-1),['ratio',2]);assert.equal(calls.length,3);
  dispose.flush();assert.equal(calls.length,3);
  dispose();bounds={width:800,height:600};stage.dispatchEvent(new Event('stage-fit'));dispose.flush();assert.equal(calls.length,3);
});
test('high-quality texture sampling retains valid compressed mipmaps and low-device AA adapts',()=>{
  const filters={LinearFilter:1,LinearMipmapLinearFilter:2},renderer={capabilities:{getMaxAnisotropy:()=>8}};
  const rgba=configureModelTextureSampling({image:{width:128,height:64}},renderer,filters);
  assert.equal(rgba.minFilter,2);assert.equal(rgba.generateMipmaps,true);assert.equal(rgba.anisotropy,8);
  const dds=configureModelTextureSampling({isCompressedTexture:true,image:{width:8,height:8},mipmaps:Array(4)},renderer,filters);
  assert.equal(dds.minFilter,2);assert.equal(dds.generateMipmaps,false);
  const incomplete=configureModelTextureSampling({isCompressedTexture:true,image:{width:8,height:8},mipmaps:[]},renderer,filters);
  assert.equal(incomplete.minFilter,1);
  assert.equal(preferGraphicsAntialias({deviceMemory:2,hardwareConcurrency:8}),false);
  assert.equal(preferGraphicsAntialias({deviceMemory:8,hardwareConcurrency:8}),true);
});
test('screen transitions hide incomplete HUD, retain previous room and suppress plain F5 reload',()=>{
  const client=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  const sector=fs.readFileSync(new URL('../src/sector.js',import.meta.url),'utf8');
  const html=fs.readFileSync(new URL('../client.html',import.meta.url),'utf8');
  assert.match(client,/onFirstFrame:[^\n]*hold\.remove/);
  assert.match(sector,/mount\.style\.visibility='hidden'/);
  assert.match(sector,/renderer\.render\(scene,camera\);[\s\S]*?mount\.style\.visibility='visible';onFirstFrame/);
  assert.match(sector,/stopResolutionTracking\?\.flush\?\.\(\);\s*renderFrame\(now\)/);
  assert.match(sector,/event\.code==='F5'[\s\S]*?chat\.keydown\(event\);\s*event\.preventDefault\(\);return;/);
  assert.doesNotMatch(html,/boot-splash|ui_firstsplash/);
});
