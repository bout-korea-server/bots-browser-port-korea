import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import * as THREE from 'three';
import {DDSLoader} from 'three/addons/loaders/DDSLoader.js';
import {TGALoader} from 'three/addons/loaders/TGALoader.js';
import {createSector} from '../src/sector.js';
import {clearAssetCaches} from '../src/asset-cache.js';
import {GEAR_SLOTS,GUN_HIDDEN_ARM_BONES,equippedGear,roomGearRecord,gearAttachBone,gunHiddenArmBones,hasBothFlagsEquipped,gearFrame,gearMeshMatrix,multiplyD3D,bindGearPiece,updateGearMeshes,gearFile,miniBotEffectEntry,wingEffectEntry} from '../src/sector-gear.js';
import {SectorEffectTimeline} from '../src/sector-effect-timeline.js';
import {SectorCombat} from '../src/sector-combat.js';
import {gearSlot,updateSectorWorldGear} from '../src/sector-gear.js';

const asset=name=>JSON.parse(readFileSync(new URL('../../assets/meshes/'+name,import.meta.url),'utf8'));
const decode=motion=>new Map(Object.entries(motion?.tracks??{}).map(([k,v])=>{const b=Buffer.from(v,'base64');return [k,new Float32Array(b.buffer,b.byteOffset,b.length/4)];}));

test('the stage aura stays on the queried platform while the Mini-Bot follows the jumping actor',()=>{
  const worldGroup=new THREE.Group(),aura=new THREE.Group(),mini=new THREE.Group();
  worldGroup.add(aura,mini);
  const view={worldGroup,pieces:[{def:gearSlot('minibot'),node:mini},{def:gearSlot('efield'),node:aura}]};
  updateSectorWorldGear(view,15,120,25,40);
  assert.deepEqual(aura.getWorldPosition(new THREE.Vector3()).toArray(),[15,40,25]);
  assert.deepEqual(mini.getWorldPosition(new THREE.Vector3()).toArray(),[15,120,25]);
  updateSectorWorldGear(view,15,120,25,-Infinity);
  assert.equal(aura.visible,false);
  updateSectorWorldGear(view,15,60,25,60);
  assert.equal(aura.visible,true);
  assert.equal(aura.position.y,0);
});

test('57ae70 gear slots map the sheet gear group with the mini coin override',()=>{
  assert.deepEqual(GEAR_SLOTS.map(s=>s.prefix),['mini_','fg_','aura_','wing_','shield_','shoulder_','flag1st_','flag2nd_']);
  const pieces=equippedGear({gear:{minibot:3010100,gun:3020110,efield:0,wing:3040100,shield:3050130,armpart:3060120,flag1:3070401,flag2:3080401},coin:{minibotCoin:8000180}});
  assert.deepEqual(pieces.map(p=>[p.key,p.model,p.file]),[
    ['minibot',18,'gear-mini_018.json'],['gun',11,'gear-fg_011.json'],['wing',10,'gear-wing_010.json'],
    ['shield',13,'gear-shield_013.json'],['armpart',12,'gear-shoulder_012.json'],
    ['flag1',40,'gear-flag1st_040.json'],['flag2',40,'gear-flag2nd_040.json']]);
  assert.deepEqual(equippedGear(null),[]);
  assert.deepEqual(equippedGear({gear:{minibot:0}}),[]);
  const room=Array(19).fill(0);
  room[3]=3010100;room[4]=3020110;room[6]=3040100;room[7]=3050130;room[8]=3060120;room[9]=3070401;room[10]=3080401;room[18]=8000180;
  assert.deepEqual(equippedGear(roomGearRecord(room)).map(p=>[p.key,p.model]),pieces.map(p=>[p.key,p.model]));
  assert.equal(roomGearRecord({gear:{gun:1}}).gear.gun,1);
});

test('every gear OBJ export exists and each mesh binds to a gear bone',()=>{
  const index=asset('gear-models.json');
  for(const def of GEAR_SLOTS){
    const models=index.models[def.prefix.slice(0,-1)];
    assert.ok(models?.length,def.prefix);
    const model=asset(gearFile(def.prefix,models[0]));
    assert.ok(model.meshes.every(m=>m.gearBone&&model.motion.tracks[m.gearBone]),def.prefix);
  }
});

test('wing, shield and shoulder ride their named player bones; the gun rides Bone100-102',()=>{
  const body=asset('sector-hs.json'),names=Object.keys(body.motion.tracks);
  assert.equal(gearAttachBone(GEAR_SLOTS[3],names),'bonewing');
  assert.equal(gearAttachBone(GEAR_SLOTS[4],names),'bone_shield');
  assert.equal(gearAttachBone(GEAR_SLOTS[5],names),'bone_shoulder');
  assert.ok(['Bone100','Bone101','Bone102'].includes(gearAttachBone(GEAR_SLOTS[1],names)));
  assert.equal(gearAttachBone(GEAR_SLOTS[0],names),null);
  assert.equal(gearAttachBone(GEAR_SLOTS[3],['Bone01']),null);
});

test('bone pieces compose gearBone x playerBone; the gun uses the body bone; world pieces their own frame',()=>{
  const body=asset('sector-hs.json'),bodyTracks=decode(body.motion);
  const wing=asset('gear-wing_010.json');
  const piece=bindGearPiece(GEAR_SLOTS[3],wing,bodyTracks,decode);
  const mesh=wing.meshes[0],gearTrack=piece.tracks.get(mesh.gearBone),out=new Float32Array(16);
  gearMeshMatrix(out,piece.def,gearTrack,2,piece.boneTrack,5);
  const expected=new Float32Array(16);multiplyD3D(expected,gearTrack,32,piece.boneTrack,80);
  assert.deepEqual([...out],[...expected]);
  // Row-vector order: the translation row of gear x bone equals gearT * boneR + boneT.
  const g=gearTrack.subarray(32,48),bo=piece.boneTrack.subarray(80,96);
  const tx=g[12]*bo[0]+g[13]*bo[4]+g[14]*bo[8]+bo[12];
  assert.ok(Math.abs(out[12]-tx)<1e-4);
  const gun=bindGearPiece(GEAR_SLOTS[1],asset('gear-fg_011.json'),bodyTracks,decode);
  gearMeshMatrix(out,gun.def,null,0,gun.boneTrack,3);
  assert.deepEqual([...out],[...gun.boneTrack.subarray(48,64)]);
  const mini=asset('gear-mini_018.json'),miniPiece=bindGearPiece(GEAR_SLOTS[0],mini,bodyTracks,decode);
  const miniTrack=miniPiece.tracks.get(mini.meshes[0].gearBone);
  gearMeshMatrix(out,miniPiece.def,miniTrack,1,null,0);
  assert.deepEqual([...out],[...miniTrack.subarray(16,32)]);
});

test('gear frames loop the first authored group at one frame per update and drive the meshes',()=>{
  const wing=asset('gear-wing_010.json'),first=wing.animationHeader.frameGroupLengths[0]||wing.motion.frameCount;
  assert.equal(gearFrame(wing,0),0);
  assert.equal(gearFrame(wing,first),0);
  assert.equal(gearFrame(wing,first+1),1%first);
  assert.equal(gearFrame(wing,-1),first-1);
  const body=asset('sector-hs.json'),piece=bindGearPiece(GEAR_SLOTS[3],wing,decode(body.motion),decode);
  const matrices=[];
  piece.meshes=[{userData:{gearTrack:piece.tracks.get(wing.meshes[0].gearBone)},matrix:{fromArray(a){matrices.push([...a]);}}}];
  updateGearMeshes([piece],4,2);
  assert.equal(matrices.length,1);assert.ok(matrices[0].every(Number.isFinite));
});

test('authored wing effects follow the equipped wing through the run and jump OBJ groups',()=>{
  const bodyTracks=decode(asset('sector-hs.json').motion);
  const effects=asset('gear-wing-effects.json');
  const timeline=new SectorEffectTimeline({effects:effects.effects,actors:{}});
  const mana=bindGearPiece(GEAR_SLOTS[3],asset('gear-wing_210.json'),bodyTracks,decode);
  const ribbon=bindGearPiece(GEAR_SLOTS[3],asset('gear-wing_010.json'),bodyTracks,decode);
  mana.wingVariant=4;
  ribbon.wingVariant=4;
  const pose={group:75,x:50,y:9,z:15,facing:0};
  const bodyFrame=5;
  const step=()=>timeline.step(1/30,[
    wingEffectEntry(mana,pose,bodyFrame,true,'wing'),
    wingEffectEntry(ribbon,pose,bodyFrame,true,'remote-wing-1'),
  ]);
  step();
  const spark=timeline.instances.find(i=>i.key==='wing'&&i.event.effectId===197);
  assert.ok(spark,'ManaWing emits its first run effect');
  const expected=new Float32Array(16);
  multiplyD3D(expected,mana.tracks.get(spark.event.bone),mana.wingFrame*16,mana.boneTrack,bodyFrame*16);
  assert.deepEqual(spark.bone,expected);
  step();
  assert.ok(timeline.instances.some(i=>i.key==='remote-wing-1'&&i.event.effectId===123&&i.ribbonVertices?.length===30));
  pose.group=76;
  step();
  step();
  assert.ok(timeline.history.some(e=>e.owner==='wing'&&e.group===76&&e.effectId===197));

  const lowerVariant=bindGearPiece(GEAR_SLOTS[3],mana.model,bodyTracks,decode);
  lowerVariant.wingVariant=1;
  const lowerEntry=wingEffectEntry(lowerVariant,{...pose,group:75},bodyFrame,true,'lower-variant');
  assert.deepEqual(lowerEntry.events,[],'the native variant offset places these rows beyond the run clip');
  const {first,length}=mana.wingClip;
  mana.wingFrame=first+length-2;
  wingEffectEntry(mana,pose,bodyFrame,true,'wing');
  assert.equal(mana.wingFrame,first,'the wing clock wraps before displaying the last OBJ frame');
});

test('the Sector and preview load the gear module, bind flags cleanly, and hide right forearm meshes on Field-Gun',()=>{
  const sector=readFileSync(new URL('../src/sector.js',import.meta.url),'utf8');
  assert.match(sector,/buildGearView\(world,gearEquipment,bodyData\)/);
  assert.match(sector,/updateGearMeshes\(gearView\.pieces,normal\.sample\?\?normal\.frame/);
  assert.match(sector,/gunHiddenArmBones\(character\.type/);
  const preview=readFileSync(new URL('../src/client-model.js',import.meta.url),'utf8');
  assert.match(preview,/bindGearPiece\(def, model, tracks, decodePreviewTracks, \{ hasBothFlags \}\)/);
  assert.match(preview,/gunHiddenArmBones\(stem, gear\)/);
  if (existsSync(new URL('../../research/tools/export-gear-models.py', import.meta.url))) {
    assert.ok(existsSync(new URL('../../research/tools/export-gear-models.py',import.meta.url)));
  }
  for(const bot of ['hs','az','gr']){
    const names=Object.keys(asset(`sector-${bot}.json`).motion.tracks);
    assert.equal(gearAttachBone(GEAR_SLOTS[6],names,false),'bone_flag1');
    assert.equal(gearAttachBone(GEAR_SLOTS[7],names,false),'bone_flag2');
    assert.equal(gearAttachBone(GEAR_SLOTS[6],names,true),'bone_bothflag1');
    assert.equal(gearAttachBone(GEAR_SLOTS[7],names,true),'bone_bothflag2');
  }
  assert.equal(hasBothFlagsEquipped([{slot:6},{slot:7}]),true);
  assert.equal(hasBothFlagsEquipped([{slot:6}]),false);
  assert.deepEqual([...gunHiddenArmBones('hs',[{slot:1}])],GUN_HIDDEN_ARM_BONES.hs);
  assert.deepEqual([...gunHiddenArmBones('az',{gun:3020110})],GUN_HIDDEN_ARM_BONES.az);
  assert.deepEqual([...gunHiddenArmBones(3,[{key:'gun'}])],GUN_HIDDEN_ARM_BONES.gr);
  assert.equal(gunHiddenArmBones('hs',[{slot:3}]).size,0);
  const flagModel=asset('gear-flag1st_010.json');
  assert.equal(flagModel.meshes[0].renderState.cullMode,3);
});

test('fully equipped Sector renders Mini-Bots, ability icons, aura shadow gating and the Mine Entrance FLU',async t=>{
  class Element extends EventTarget {
    children=[];style={};dataset={};attributes=new Map();
    append(...children){for(const child of children){child.parent=this;this.children.push(child);}}
    setAttribute(key,value){this.attributes.set(key,value);}
    getAttribute(key){return this.attributes.get(key);}
    remove(){if(this.parent)this.parent.children=this.parent.children.filter(child=>child!==this);}
    replaceChildren(...children){this.children=[];this.append(...children);}
    focus(){}
  }
  const events=new EventTarget();
  events.createElement=()=>new Element();
  let paint,chatFixture;
  const reads=new Set();
  const root=new URL('../../',import.meta.url);
  const globals={document:events,window:new EventTarget(),devicePixelRatio:1,
    Image:class {async decode(){}},cancelAnimationFrame:()=>{},requestAnimationFrame:fn=>{paint=fn;return 1;},
    fetch:async path=>{
      const url=new URL(path,'http://localhost');
      if(url.pathname==='/asset'){
        const file=readFileSync(new URL('assets/game-data/'+url.searchParams.get('path'),root));
        return new Response(file);
      }
      const name=url.searchParams.get('name');
      if(name)reads.add(name);
      if(chatFixture&&name==='sector-0.json')return Response.json(chatFixture);
      return new Response(readFileSync(new URL(name?'assets/meshes/'+name:'web'+url.pathname,root)));
    }};
  for(const [key,value] of Object.entries(globals)){
    const previous=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>previous?Object.defineProperty(globalThis,key,previous):delete globalThis[key]);
  }
  for(const loader of [THREE.TextureLoader,DDSLoader,TGALoader])t.mock.method(loader.prototype,'loadAsync',async()=>new THREE.Texture());
  const equipment={parts:{head:1110100,body:1120100,arm:1130100},
    gear:{minibot:3010180,gun:3020111,efield:3030100,wing:3040100,shield:3050100,armpart:3060100,flag1:3070101,flag2:3080101},
    pack:{passiveSkill:4010100,activeSkill:4020100,pack:4030101}};
  const slot=[...Object.values(equipment.parts),...Object.values(equipment.gear),...Object.values(equipment.pack),0,0,0,0,0];
  const character={name:'Fixture',type:1,level:10,hp:1000,speed:1000,attackMin:30,attackMax:35,
    preparationSpeed:0,alternateChance:0,transformedAttackMin:30,transformedAttackMax:35,guardReduction:0,
    criticalChance:0,evade:0,transformGaugeCapacity:1000,transDefense:0,transBotAttack:0,activeSkill:4020100,revivalPack:4030101,rangeAttack:1000};
  for(const [coin,wireId] of [[0,0],[8014209,0],[0,2]]){
    let rendered;
    const queuedSounds=[];
    reads.clear();
    clearAssetCaches();
    slot[18]=coin;
    equipment.coin={minibotCoin:coin};
    const mount=new Element();
    const view=createSector(mount,{character,equipment:coin?null:equipment,roomPlayer:{slot:0,level:10,equipment:slot},
      mapRecord:{mode:1,wireId,level:wireId===2?5:1,name:wireId===2?'Mine Entrance':'Training Camp'},
      renderAbilityIcon:(id,rect,parent)=>{const icon=new Element();icon.dataset.id=id;icon.dataset.rect=rect;parent.append(icon);return icon;},
      audio:{updateFrame(){},queuePositionalGameSound(id){queuedSounds.push(id);}},
      createRenderer:()=>({domElement:new Element(),setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},render(scene){rendered=scene;}})});
    try{
      const waitBox=mount.children.find(node=>node.className==='sector-wait-box');
      const loading=mount.children.find(node=>node.className==='sector-loading');
      assert.equal(waitBox.hidden,false,'Solo loading immediately shows the native wait box');
      assert.equal(loading.hidden,true,'No custom Loading overlay is shown during normal load');
      assert.equal(loading.textContent,'');
      await view.ready;
      assert.equal(waitBox.hidden,false,'Solo wait box stays visible with local name until server start');
      view.start(Date.now(),0);
      assert.equal(mount.children.includes(waitBox),false);
      assert.equal(mount.children.includes(loading),false);
      const now=performance.now()+10000;
      paint(now);paint(now+33);
      assert.ok(rendered?.isScene);
      const world=rendered.children.find(node=>node.scale.z===-1);
      const hud=mount.children.find(node=>node.className==='sector-hud');
      assert.deepEqual(hud.children.filter(el=>el.dataset.id).map(el=>el.dataset.id),[4010100,4020100]);
      const canvas=mount.children.find(node=>node.className==='sector-scene').children[0];
      assert.equal(canvas.dataset.actorShadow,'false','an equipped aura suppresses the native player blob');
      if(wireId===2){
        assert.ok(reads.has('sector-fluids-2.json'));
        const lava=world.children.find(node=>node.name==='Original Sector FLU data/maps/planet03_dun01/0000.flu');
        assert.ok(lava?.children[0].material.map,'Mine Entrance draws its recovered lava texture');
        assert.equal(lava.children[0].matrixAutoUpdate,false);
        continue;
      }
      const ammo=mount.children.find(node=>node.className==='sector-ammo');
      assert.equal(ammo.hidden,false);
      assert.equal(ammo.getAttribute('aria-label'),'Field-Gun ammo 15');
      assert.equal(ammo.children[0].src,'/assets/ui/gameui--fg_011.png');
      assert.deepEqual(ammo.children.slice(1).map(node=>node.style.backgroundPosition),['-32px 0px','-160px 0px']);
      const [npc]=JSON.parse(canvas.dataset.enemies);
      const pickup={npc:npc.id,kind:1,type:10,frame:0};
      view.announceDrops([pickup]);
      view.announceDrops([{...pickup,picked:true}]);
      view.announceDrops([{...pickup,picked:true}]);
      await new Promise(resolve=>setImmediate(resolve));
      paint(now+66);
      assert.equal(ammo.getAttribute('aria-label'),'Field-Gun ammo 18');
      assert.equal(queuedSounds.filter(id=>id===160).length,1,'confirmed pickup plays the original pdi_29 sound once');
      for(const entry of equippedGear(equipment))assert.ok(reads.has(entry.file),entry.file);
      assert.ok(reads.has('sector-field-guns.json'));
      if(!coin)for(const part of ['head','body','arm'])assert.ok(reads.has('data--models--hs_010_'+part+'.json'));
      assert.equal(reads.has('gear-mini_420.json'),Boolean(coin));
      assert.equal(reads.has('gear-mini_018.json'),!coin);
      const player=world.children.find(node=>node.children.length===3&&node.children.every(child=>child.isGroup));
      assert.ok(player,'player contains normal and transformed bodies plus the gear attachment group');
      assert.ok(player.children[0].children.length>0);
      assert.equal(player.children[2].children.length,6);
      const gearWorld=world.children.find(node=>node.children.length===2&&node.children.every(child=>child.isGroup));
      assert.ok(gearWorld,'Mini-bot and Aura are attached to the world');
      for(const group of [player.children[2],gearWorld])group.traverse(node=>{
        if(node.isMesh)assert.ok(node.matrix.elements.every(Number.isFinite));
      });
    }finally{view.dispose();}
  }
  await t.test('lost graphics pause input while the match keeps ticking and resume on the same scene',async t=>{
    const mount=new Element(),statuses=[];
    let draws=0,scene,steps=0;
    const step=SectorCombat.prototype.step;
    t.mock.method(SectorCombat.prototype,'step',function(dt){steps++;return step.call(this,dt);});
    const view=createSector(mount,{character,equipment,roomPlayer:{slot:0,level:10,equipment:slot},mapRecord:{mode:1,wireId:0,level:1},
      onStatus:status=>statuses.push(status),audio:{updateFrame(){}},
      createRenderer:()=>({domElement:new Element(),setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},
        render(next){if(scene)assert.equal(next,scene);scene=next;draws++;}})});
    try{
      await view.ready;
      view.start(Date.now(),0);
      const canvas=mount.children.find(node=>node.className==='sector-scene').children[0];
      const pause=mount.children.find(node=>node.className==='sector-pause');
      const resume=pause.children.find(node=>node.textContent==='Resume match');
      const now=performance.now()+10000;
      paint(now);paint(now+40);
      const previousDraws=draws,previousSteps=steps;
      const lost=new Event('webglcontextlost',{cancelable:true});
      canvas.dispatchEvent(lost);
      assert.equal(lost.defaultPrevented,true);
      assert.equal(resume.disabled,true);
      window.dispatchEvent(Object.assign(new Event('keydown'),{code:'Escape'}));
      paint(now+80);
      assert.equal(pause.hidden,false);
      assert.equal(draws,previousDraws);
      assert.ok(steps>previousSteps);
      assert.match(statuses.at(-1),/Waiting for it to recover/);
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      paint(now+120);
      assert.equal(draws,previousDraws+1);
      assert.equal(resume.disabled,false);
      resume.onclick();
      assert.equal(pause.hidden,true);
      view.dispose();
      const statusCount=statuses.length;
      canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));
      assert.equal(statuses.length,statusCount);
    }finally{view.dispose();}
  });
  await t.test('a queued screenshot expires on focus loss and the next Print Screen still works',async t=>{
    const mount=new Element(),canvas=new Element();
    let captures=0;
    const view=createSector(mount,{character,equipment,roomPlayer:{slot:0,level:10,equipment:slot},mapRecord:{mode:1,wireId:0,level:1},
      audio:{updateFrame(){}},
      createRenderer:()=>({domElement:canvas,setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},render(){}})});
    const printScreen=type=>window.dispatchEvent(Object.assign(new Event(type,{cancelable:true}),{code:'PrintScreen'}));
    try{
      await view.ready;
      view.start(Date.now(),0);
      const createElement=document.createElement;
      t.mock.method(document,'createElement',tag=>tag==='canvas'?{
        getContext:()=>({drawImage(source){assert.equal(source,canvas);captures++;}}),
        toBlob:done=>done(null),
      }:createElement(tag));
      const now=performance.now()+500;
      printScreen('keydown');
      window.dispatchEvent(new Event('blur'));
      printScreen('keyup');
      paint(now);
      assert.equal(captures,0,'Releasing the old press after blur does not request another capture');

      printScreen('keyup');
      document.hidden=true;
      document.dispatchEvent(new Event('visibilitychange'));
      printScreen('keyup');
      document.hidden=false;
      paint(now+20);
      assert.equal(captures,0,'A hidden page cannot queue a capture for the next visible frame');

      printScreen('keyup');
      paint(now+40);
      assert.equal(captures,1,'Keyup-only Print Screen still works after focus returns');
      await new Promise(resolve=>setImmediate(resolve));
    }finally{delete document.hidden;view.dispose();}
  });
  await t.test('positional audio drains on simulation ticks even when the renderer cannot draw',async()=>{
    const mount=new Element();
    let audioFrames=0,flushes=0,draws=0;
    const view=createSector(mount,{character,equipment,roomPlayer:{slot:0,level:10,equipment:slot},mapRecord:{mode:1,wireId:0,level:1},
      audio:{updateFrame(){audioFrames++;},frameQueue:{flush(){flushes++;}}},
      createRenderer:()=>({domElement:new Element(),setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},render(){draws++;}})});
    try{
      await view.ready;
      view.start(Date.now(),0);
      const canvas=mount.children.find(node=>node.className==='sector-scene').children[0];
      const now=performance.now()+10000;
      paint(now);
      const previousDraws=draws;
      canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));
      paint(now+105);
      assert.equal(audioFrames,6);
      assert.equal(draws,previousDraws);
      document.hidden=true;
      document.dispatchEvent(new Event('visibilitychange'));
      assert.equal(flushes,1);
      paint(now+210);
      assert.equal(audioFrames,6);
      document.hidden=false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      paint(now+245);
      assert.equal(audioFrames,8);
      assert.equal(draws,previousDraws+1);
    }finally{delete document.hidden;view.dispose();}
  });
  await t.test('MiniTank runs the live Sector update and displays its original BON effects',async t=>{
    const mount=new Element();
    slot[15]=4052101;
    const stepPlayer=SectorCombat.prototype.stepPlayer;
    let positioned=false;
    t.mock.method(SectorCombat.prototype,'stepPlayer',function(input,dt){
      if(!positioned){
        positioned=true;
        const enemy=this.enemies.find(entity=>entity.active&&entity.id<128&&!entity.isObject);
        Object.assign(this.player,{x:enemy.x,y:enemy.y,z:enemy.z+75,facing:0});
        enemy.hp=enemy.maxHp=1000;
      }
      return stepPlayer.call(this,input,dt);
    });
    const view=createSector(mount,{character,equipment,roomPlayer:{slot:0,level:10,equipment:slot},mapRecord:{mode:1,wireId:0,level:1},
      audio:{updateFrame(){}},
      createRenderer:()=>({domElement:new Element(),setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},render(){}})});
    try{
      await view.ready;
      view.start(Date.now(),0);
      const start=performance.now()+500;
      const canvas=mount.children.find(node=>node.className==='sector-scene').children[0];
      let seenEffect=false;
      for(let tick=0;tick<630;tick++){
        paint(start+tick*33);
        if(tick===2)window.dispatchEvent(Object.assign(new Event('keydown'),{code:'KeyD'}));
        const effects=JSON.parse(canvas.dataset.effectEvents);
        seenEffect||=effects.some(event=>event.stem==='base_cashmerc14'&&event.group===7&&event.frame===6&&event.effectId===174);
      }
      assert.ok(seenEffect,'MiniTank emits its original attack effect during a full Sector render');
      assert.ok(Number(canvas.dataset.seconds)>20,'the Sector keeps updating with MiniTank active');
    }finally{slot[15]=0;view.dispose();}
  });
  await t.test('Sector hides the defeated player at the death reply and holds terminal banners before requesting results',async t=>{
    let wall=10000;
    t.mock.method(Date,'now',()=>wall);
    let activeCombat;
    const stepPlayer=SectorCombat.prototype.stepPlayer;
    t.mock.method(SectorCombat.prototype,'stepPlayer',function(input,dt){
      activeCombat=this;
      return stepPlayer.call(this,input,dt);
    });
    for(const outcome of ['revive','die','clear','spectate','team-revive']){
      const mount=new Element(),calls=[];
      const equipped=outcome==='revive';
      let scene,draws=0;
      const view=createSector(mount,{character:{...character,revivalPack:equipped?4030101:0},equipment,roomPlayer:{slot:0,level:10,equipment:slot},
        mapRecord:{mode:1,wireId:0,level:1},onDeathCheck:async()=>{calls.push('death-check');return {phase:'dying',deathReadyAt:wall+6000};},
        onRevival:async()=>{calls.push('revive');return {game:{sector:{phase:'playing',revivalPackUsed:true,revivedSlots:[0]}}};},
        onTerminal:async result=>{
          calls.push(result);
          if((outcome==='spectate'||outcome==='team-revive')&&calls.length===2)return {phase:'spectating'};
          return {outcome:result};
        },onResults:async()=>{calls.push('scoreboard');},audio:{updateFrame(){}},
        createRenderer:()=>({domElement:new Element(),setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},render(next){scene=next;draws++;}})});
      try{
        await view.ready;
        view.start(wall,0);
        let now=performance.now()+300;
        paint(now);paint(now+=33);
        const player=scene.children.find(node=>node.scale.z===-1).children.find(node=>node.children.length===3&&node.children.every(part=>part.isGroup));
        const [banner,prompt,digit]=mount.children.filter(node=>node.className==='sector-end-banner');
        if(outcome!=='clear'){
          activeCombat.hp=0;
          activeCombat.playerReaction={group:22,frameTime:100, push:[0,0]};
          paint(now+=33);
          assert.deepEqual(calls,['death-check']);
          assert.ok(player.children[0].visible);
          await Promise.resolve();
          paint(now+=33);
          assert.equal(player.children[0].visible,false);
          assert.equal(prompt.hidden,false);
          assert.match(prompt.src,equipped?/rebirth_01/:/rebirth_02/);
          assert.equal(digit.getAttribute('aria-label'),'5 seconds to revive');
          wall+=5999;
          paint(now+=33);
          assert.deepEqual(calls,['death-check']);
          assert.equal(digit.getAttribute('aria-label'),'0 seconds to revive');
          if(equipped){
            window.dispatchEvent(Object.assign(new Event('keydown'),{code:'KeyG'}));
            await Promise.resolve();
            paint(now+=33);
            assert.deepEqual(calls,['death-check','revive']);
            assert.equal(player.children[0].visible,true);
            assert.equal(prompt.hidden,true);
            continue;
          }
          wall++;
        }else activeCombat.completed=true;
        paint(now+=33);await Promise.resolve();
        paint(now+=33);
        if(outcome==='team-revive'){
          assert.equal(activeCombat.dead,true);
          view.applyLifeState({phase:'playing',deadSlots:[],revivedSlots:[1]});
          paint(now+=33);
          assert.equal(activeCombat.hp,activeCombat.maxHp);
          assert.equal(activeCombat.revivalPackUsed,undefined);
          assert.equal(player.children[0].visible,true);
          assert.equal(banner.hidden,true);
          activeCombat.hp=activeCombat.maxHp-1;
          view.applyLifeState({phase:'playing',deadSlots:[],revivedSlots:[1]});
          assert.equal(activeCombat.hp,activeCombat.maxHp-1);
          continue;
        }
        if(outcome==='spectate'){
          assert.equal(activeCombat.terminalConfirmed,false);
          assert.equal(banner.hidden,true);
          assert.equal(prompt.hidden,true);
          paint(now+=5300);
          assert.deepEqual(calls,['death-check','die']);
          view.applyLifeState({phase:'dying',deathReadyAt:wall+6000});
          paint(now+=33);
          assert.equal(prompt.hidden,false);
          wall+=6000;
          paint(now+=33);await Promise.resolve();
          paint(now+=33);
          assert.equal(banner.hidden,false);
          assert.match(banner.src,/_lose_01/);
          paint(now+5200);
          assert.deepEqual(calls,['death-check','die','die','scoreboard']);
          continue;
        }
        assert.equal(prompt.hidden,true);
        assert.equal(digit.hidden,true);
        assert.equal(banner.hidden,false);
        assert.match(banner.src,outcome==='die'?/_lose_01/:/_pc_01/);
        // Training Camp marker zero opens toward the interior along ArrowDown.
        const [x,z]=[activeCombat.player.x,activeCombat.player.z];
        if(outcome==='clear')window.dispatchEvent(Object.assign(new Event('keydown'),{code:'ArrowDown'}));
        paint(now+5199);
        if(outcome==='clear'){
          assert.notDeepEqual([activeCombat.player.x,activeCombat.player.z],[x,z]);
          window.dispatchEvent(Object.assign(new Event('keyup'),{code:'ArrowDown'}));
        }
        assert.match(banner.src,outcome==='die'?/_lose_06/:/_pc_06/);
        assert.equal(calls.at(-1),outcome);
        paint(now+5200);
        assert.equal(calls.at(-1),'scoreboard');
        await Promise.resolve();
        const resultScene=scene,resultDraws=draws;
        if(outcome==='clear'){
          Object.assign(activeCombat.player,{x,z});
          window.dispatchEvent(Object.assign(new Event('keydown'),{code:'ArrowDown'}));
          paint(now+5550);
          assert.notDeepEqual([activeCombat.player.x,activeCombat.player.z],[x,z],'win scoreboard leaves movement open');
          window.dispatchEvent(Object.assign(new Event('keyup'),{code:'ArrowDown'}));
        }else{
          const npc=scene.getObjectByName('Ganda 0');
          const before=npc.children.map(mesh=>mesh.matrix.elements.slice());
          paint(now+5550);
          assert.equal(player.children[0].visible,false);
          assert.equal(npc.visible,true,'the defeated bot leaves the NPC world visible');
          assert.notDeepEqual(npc.children.map(mesh=>mesh.matrix.elements),before,'the NPC idle animation advances beneath the results');
        }
        assert.equal(scene,resultScene);
        assert.ok(draws>resultDraws);
        assert.equal(banner.hidden,true);
        assert.equal(calls.filter(call=>call==='scoreboard').length,1);
      }finally{view.dispose();}
    }
  });
  await t.test('Sector chat uses the native lower-right layout and Escape reveals the idle cursor',async()=>{
    const mount=new Element(),messages=[];
    clearAssetCaches();
    chatFixture=asset('sector-0.json');
    const [first,next]=chatFixture.dungeon.blocks;
    first.trigger=[];
    const view=createSector(mount,{character,equipment,roomPlayer:{slot:0,level:10,equipment:slot},
      mapRecord:{mode:1,wireId:0,level:1},onChat:message=>messages.push(message),audio:{updateFrame(){}},
      createRenderer:()=>({domElement:new Element(),setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},render(){}})});
    const press=code=>window.dispatchEvent(Object.assign(new Event('keydown'),{code}));
    try{
      await view.ready;
      assert.ok(!mount.children.some(node=>['sector-menu','sector-tutorial'].includes(node.className)));
      const chat=mount.children.find(node=>node.className==='sector-chat');
      const history=chat.children.find(node=>node.className==='sector-chat-history');
      const editor=chat.children.find(node=>node.className==='sector-chat-input');
      const pause=mount.children.find(node=>node.className==='sector-pause');
      const thumb=chat.children.find(node=>node.getAttribute('role')==='scrollbar');
      const up=chat.children.find(node=>node.getAttribute('aria-label')==='Older chat messages');
      const down=chat.children.find(node=>node.getAttribute('aria-label')==='Newer chat messages');
      Object.assign(history,{scrollTop:0,clientHeight:60,scrollHeight:60});
      view.start(Date.now(),0);
      assert.deepEqual(history.style,{left:'500px',top:'520px',width:'275px',height:'60px'});
      assert.deepEqual(thumb.style,{left:'781px',top:'562px',width:'16px',height:'16px'});
      assert.match(thumb.children[0].style.backgroundImage,/ui_003\.png/);
      assert.equal(up.children[0].style.top,'-2px');
      assert.equal(history.children.length,0);
      const now=performance.now();
      paint(now);paint(now+40);paint(now+80);
      assert.deepEqual(history.children.map(node=>node.textContent),[first.message,next.message]);
      assert.ok(history.children.every(node=>node.className==='sector-chat-map-line'));
      assert.equal(editor.hidden,true);
      press('Enter');assert.equal(editor.hidden,false);
      editor.value='Clear the boss';press('Enter');await Promise.resolve();
      assert.deepEqual(messages,['Clear the boss']);
      const reply=[{text:'[Fixture] Clear the boss',sequence:1}];
      view.updateChat(reply);view.updateChat(reply);
      assert.deepEqual(history.children.map(node=>node.textContent),[first.message,next.message,reply[0].text]);
      // The test DOM supplies layout metrics as if four more rows can scroll.
      Object.assign(history,{scrollTop:60,scrollHeight:120});
      history.dispatchEvent(new Event('scroll'));
      assert.equal(thumb.style.top,'561px');
      up.onclick();assert.equal(history.scrollTop,45);
      assert.equal(thumb.style.top,'556px');
      down.onclick();assert.equal(history.scrollTop,60);
      thumb.getBoundingClientRect=()=>({height:32});
      thumb.setPointerCapture=id=>assert.equal(id,1);
      const pointer=(type,y)=>thumb.dispatchEvent(Object.assign(new Event(type),{button:0,pointerId:1,clientY:y}));
      pointer('pointerdown',200);pointer('pointermove',160);
      assert.equal(history.scrollTop,0);
      assert.equal(thumb.style.top,'541px');
      thumb.dispatchEvent(new Event('lostpointercapture'));
      pointer('pointermove',200);
      assert.equal(history.scrollTop,0);
      const mouseMove=x=>mount.dispatchEvent(Object.assign(new Event('pointermove'),{pointerType:'mouse',clientX:x}));
      mouseMove(100);
      paint(now+6000);assert.equal(mount.dataset.sectorCursorHidden,'');
      mouseMove(100);assert.equal(mount.dataset.sectorCursorHidden,'');
      mouseMove(101);assert.equal(mount.dataset.sectorCursorHidden,undefined);
      paint(now+6100);assert.equal(mount.dataset.sectorCursorHidden,'');
      press('Escape');assert.equal(pause.hidden,false);
      assert.equal(mount.dataset.sectorCursorHidden,undefined);
      press('Escape');assert.equal(pause.hidden,true);
    }finally{view.dispose();chatFixture=null;}
  });
  await t.test('authoritative Sector hides the dead player body and displays the 5s revive HUD even when 0x2f54 arrives before the lethal snapshot',async t=>{
    let wall=10000;
    t.mock.method(Date,'now',()=>wall);
    let activeCombat;
    const stepPlayer=SectorCombat.prototype.stepPlayer;
    t.mock.method(SectorCombat.prototype,'stepPlayer',function(input,dt){
      activeCombat=this;
      return stepPlayer.call(this,input,dt);
    });
    for(const order of ['death-then-patch','patch-before-snapshot']){
      const mount=new Element();
      let scene;
      const view=createSector(mount,{
        character:{...character,revivalPack:4030101,revivalPackCount:1},
        equipment,roomPlayer:{slot:0,level:10,equipment:slot},
        mapRecord:{mode:1,wireId:0,level:1},
        netConfig:{authoritativeMatches:true,webrtcEnabled:false},
        onTerminal:async()=>({}),
        onResults:async()=>{},
        audio:{updateFrame(){}},
        createRenderer:()=>({domElement:new Element(),setSize(){},setPixelRatio(){},dispose(){},forceContextLoss(){},render(next){scene=next;}}),
      });
      try{
        await view.ready;
        view.start(wall,0);
        let now=performance.now()+300;
        paint(now);paint(now+=33);
        const player=scene.children.find(node=>node.scale.z===-1).children.find(node=>node.children.length===3&&node.children.every(part=>part.isGroup));
        const [,prompt,digit]=mount.children.filter(node=>node.className==='sector-end-banner');
        if(order==='death-then-patch'){
          activeCombat.hp=0;
          activeCombat.playerReaction={group:22,frameTime:100,push:[0,0]};
          paint(now+=33);
          assert.equal(player.children[0].visible,true,'body remains visible until 0x2f54 death reply arrives');
          assert.equal(prompt.hidden,true);
          view.applyLifeState({phase:'dying',deathReadyAt:wall+6000,deadSlots:[0]});
          paint(now+=33);
        }else{
          // 0x2f54 match-state-patch arrives over WS slightly before the 30Hz snapshot sets hp=0.
          view.applyLifeState({phase:'dying',deathReadyAt:wall+6000,deadSlots:[0]});
          paint(now+=33);
          assert.equal(player.children[0].visible,true,'living player stays visible until snapshot marks dead');
          activeCombat.hp=0;
          activeCombat.voidDefeat=true;
          paint(now+=33);
        }
        assert.equal(player.children[0].visible,false,`${order}: player body hides once 0x2f54 death window opens`);
        assert.equal(prompt.hidden,false,`${order}: 5s revive prompt appears`);
        assert.equal(digit.hidden,false,`${order}: 5s revive countdown digit appears`);
        assert.equal(digit.getAttribute('aria-label'),'5 seconds to revive');
      }finally{view.dispose();}
    }
  });
});

test('Mini-Bot models retain OBJ events, 26 EFF rows export cleanly and SectorEffectTimeline fires on gearFrame',()=>{
  const miniEffects=JSON.parse(readFileSync(new URL('../../assets/meshes/gear-mini-effects.json',import.meta.url),'utf8'));
  const mini013=JSON.parse(readFileSync(new URL('../../assets/meshes/gear-mini_013.json',import.meta.url),'utf8'));
  assert.equal(Object.keys(miniEffects.effects).length,26);
  assert.deepEqual(miniEffects.unreadableEffects,[]);
  assert.equal(mini013.events.length,38);
  assert.equal(mini013.events[0].group,0);
  const piece=bindGearPiece(GEAR_SLOTS[0],mini013,new Map(),()=>new Map(),{stem:'mini_013'});
  const entry=miniBotEffectEntry(piece,{x:12,y:0,z:-8},0,true);
  assert.equal(entry.stem,'mini_013');
  assert.equal(entry.pose.group,0);
  const timeline=new SectorEffectTimeline({effects:miniEffects.effects,actors:{mini_013:{events:mini013.events}}});
  timeline.step(1/30,[entry]);
  assert.ok(timeline.instances.some(i=>i.key==='minibot'&&i.event.effectId===mini013.events[0].effectId));
});

test('all shipped Mini-Bot models preserve the matching effect actor stem', t =>{
  const modelsDir = new URL('../../Bots/data/models/',import.meta.url);
  if (!existsSync(modelsDir)) return t.skip('raw native model OBJs not bundled');
  const files=readdirSync(modelsDir).filter(name=>/^mini_\d+\.obj$/i.test(name));
  assert.equal(files.length,52);
  const effects=asset('gear-mini-effects.json').effects;
  for(const file of files){
    const stem=file.slice(0,-4).toLowerCase();
    const model=asset('gear-'+stem+'.json');
    const piece=bindGearPiece(GEAR_SLOTS[0],model,new Map(),()=>new Map(),{stem});
    const actor=miniBotEffectEntry(piece,{x:0,y:0,z:0},0);
    if(!model.events.length){assert.equal(actor,null);continue;}
    assert.equal(actor.stem,stem);
    for(const event of model.events)assert.ok(effects[event.effectId],`${stem}: ${event.effectId}`);
  }
});
