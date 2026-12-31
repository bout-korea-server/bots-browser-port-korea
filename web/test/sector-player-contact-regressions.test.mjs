import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SectorSimulation,SETTINGS} from '../src/sector-simulation.js';
import {SectorCombat,decodeCombatMotion,segmentTriangle,sweptAttackHit} from '../src/sector-combat.js';
import {DamageTimeline} from '../src/sector-feedback.js';
const read=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
const sector=read('sector-0'),labels=read('combat-labels');
const playerModels=['hs','az','gr'].map(stem=>decodeCombatMotion(read('sector-'+stem)));
const stems=['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04'];
const models=new Map([...stems.map(stem=>[stem,decodeCombatMotion(read('sector-'+stem))]),['..\\iobjs\\iobj_tong',decodeCombatMotion(read('sector-iobj_tong'))]]);
const dt=1/SETTINGS.updatesPerSecond,flat={ground:()=>0,blocked:()=>false};
function fixture(playerModel=playerModels[0]){
  const player=new SectorSimulation(flat,{spawn:[0,0,0],motion:playerModel.motion});
  const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:1,attackMax:1,guardReduction:1000,criticalChance:0,evade:0},playerModel,models,{random:()=>.5,progression:false});
  const enemy=combat.enemies.find(e=>e.image==='planet01_mon01'),peer=combat.enemies.find(e=>e.id!==enemy.id&&e.image==='planet01_mon01');assert.ok(peer);
  combat.enemies=[enemy,peer];
  for(const e of combat.enemies){
    e.definition={...e.definition,combat:{...e.definition.combat,detectionRange:0}};
    Object.assign(e,{active:true,x:0,y:0,z:0,facing:0,engaged:false,jumpDecision:false});
  }
  return {combat,player,enemy,peer,playerModel};
}

test('a cancelled jump between two NPCs accepts idle movement and escapes without teleporting to a floor',()=>{
  for(const model of playerModels)for(const input of [{up:true},{down:true},{up:true,run:true}]){
    const {combat,player,enemy,peer}=fixture(model);
    enemy.x=-25;peer.x=25;
    Object.assign(player,{x:0,y:100,z:0,grounded:false,jumpGroup:4});player.setGroup(4);
    player.jumpFlight={group:4,age:.4,baseY:0};player.actionDirection=[0,0];
    player.y=player.resolveBodyHeight(100,60,4,0);
    assert.equal(player.group,0);assert.equal(player.jumpFlight,null);assert.equal(player.grounded,false);assert.equal(player.y,100);
    assert.ok(combat.events.some(e=>e.type==='player-body-escape-blocked'));
    combat.stepPlayer(input,dt);
    assert.notEqual(player.z,0,'Native idle input remains available when physical support is absent');
    let updates=1;while(!player.grounded&&updates++<120)combat.stepPlayer(input,dt);
    assert.ok(updates<120);assert.equal(player.y,0);assert.equal(player.jumpFlight,null);
    const radius=(model.motion.radius+enemy.model.motion.radius*enemy.scale)/2;
    for(const e of [enemy,peer])assert.ok(Math.hypot(player.x-e.x,player.z-e.z)>radius);
    assert.equal(combat.hp,1000);
  }
});

test('no-candidate actor-top cancellation keeps current height and does not require a jump key to regain horizontal control',()=>{
  const {combat,player,enemy,peer}=fixture();enemy.x=-25;peer.x=25;
  Object.assign(player,{x:0,y:100,z:0,grounded:false,jumpGroup:4});player.setGroup(4);player.jumpFlight={group:4,age:.4,baseY:0};
  player.y=player.resolveBodyHeight(100,60,4,0);
  combat.stepPlayer({},dt);assert.equal(player.y,100,'The floor adapter enters a late fall without a floor teleport');
  //Let that late fall dispatch the same native idle fallback, then move.
  for(let i=0;i<30&&player.group!==0;i++)combat.stepPlayer({},dt);
  assert.equal(player.group,0);const before=[player.x,player.z];combat.stepPlayer({down:true},dt);
  assert.notDeepEqual([player.x,player.z],before);assert.equal(combat.hp,1000);
});

test('a hit on an enemy landing exits recoil even when all eight body escape directions are blocked',()=>{
  for(const step of [dt,1/60]){
    const {combat,player,enemy,peer}=fixture();
    let crowded=true;
    combat.world=player.world={...flat,blocked:()=>crowded};
    enemy.x=-25;peer.x=25;enemy.group=10;
    enemy.definition.combat.impactType=0;
    Object.assign(player,{y:80,vy:-200,grounded:false,jumpGroup:4,jumpFlight:{group:4,age:.4,baseY:0}});
    player.setGroup(4);

    combat.hurtPlayer(enemy,7);
    assert.equal(combat.playerReaction.group,17);
    assert.equal(player.jumpFlight,null);
    enemy.group=0;
    for(let i=0;i<120&&combat.playerReaction?.group===17;i++)combat.step(step);
    assert.ok(combat.events.some(e=>e.type==='player-body-escape-blocked'&&e.group===17));
    assert.equal(combat.playerReaction?.group,20);
    for(let i=0;i<180&&combat.playerReaction;i++)combat.step(step);
    assert.equal(combat.playerReaction,null);
    assert.equal(combat.canControl,true);

    crowded=false;
    const before=[player.x,player.z];
    for(let i=0;i<120;i++)combat.stepPlayer({down:true},step);
    assert.equal(player.grounded,true);
    assert.equal(player.y,0);
    assert.notDeepEqual([player.x,player.z],before);
  }
});

test('the fallback control fix does not let ground input cancel an active authored jump or its air attack',()=>{
  for(const group of [4,5,6,11,12,13]){
    const {combat,player,enemy,peer}=fixture();enemy.active=false;peer.active=false;
    Object.assign(player,{x:0,y:200,z:0,grounded:false,jumpGroup:group>10?group-7:group});player.setGroup(group);
    const flight={group:player.jumpGroup,age:2*dt,baseY:0};player.jumpFlight=flight;
    combat.stepPlayer({guard:true,up:true},dt);
    assert.equal(player.jumpFlight,flight);assert.equal(player.group,group);assert.equal(player.grounded,false);
  }
});

test('native sweep crossings accept a shallow segment and triangle edge while rejecting endpoints and outside points',()=>{
  const triangle=[[-1,-1,0],[1,-1,0],[0,1,0]];
  assert.equal(segmentTriangle([0,0,-1e-12],[0,0,1e-12],...triangle),true);
  assert.equal(segmentTriangle([0,-1,-1],[0,-1,1],...triangle),true);
  const outside=-1-2**-23;
  assert.equal(segmentTriangle([0,outside,-1],[0,outside,1],...triangle),false);
  assert.equal(segmentTriangle([0,0,-1],[0,0,0],...triangle),false);
  assert.equal(segmentTriangle([0,0,0],[0,0,1],...triangle),false);
  assert.equal(segmentTriangle([0,0,1],[.1,0,1],...triangle),false);
});

test('a Slapper can land its original swing after a miss from beyond the old reduced range even when it cannot step closer',()=>{
  const {combat,enemy,peer,player,playerModel}=fixture();peer.active=false;
  Object.assign(enemy,{z:-150,facing:Math.PI,engaged:true});player.facing=0;
  player.y=500;
  combat.setAction(enemy,'attack',10);
  for(let i=0;i<enemy.model.motion.groups[10].length;i++)combat.step(dt);
  assert.equal(enemy.group,0);assert.equal(enemy.missed,true);assert.equal(combat.hp,1000);

  player.y=0;player.frameTime=13*dt;enemy.jumpDecision=false;
  combat.world={...flat,blocked:()=>true};
  assert.equal(sweptAttackHit(enemy.model,{...enemy,group:7,frame:11},playerModel,player),true);
  combat.step(dt);
  assert.equal(enemy.group,7);assert.equal(enemy.z,-150);
  for(let i=0;i<12;i++)combat.step(dt);
  assert.equal(combat.hp,993);
  assert.equal(combat.events.filter(event=>event.type==='player-hit').length,1);
});

test('the native ordinary melee entry range keeps its strict float32 boundary after a miss',()=>{
  for(const offset of [-.01,-1e-7,0,.01]){
    const {combat,enemy,peer,playerModel}=fixture();peer.active=false;
    const reach=enemy.definition.combat.meleeRange*enemy.scale+playerModel.motion.radius/2;
    Object.assign(enemy,{z:-(reach+offset),engaged:true,missed:true});
    combat.world={...flat,blocked:()=>true};
    combat.step(dt);
    assert.equal(enemy.group===7,offset===-.01);
  }
});

test('accepted combat events use orange incoming digits and gray guard chips with the original atlas mapping',()=>{
  for(const kind of ['ordinary','guard','guard-break']){
    const {combat,enemy,player}=fixture();
    combat.setAction(enemy,'attack',10);enemy.facing=Math.PI;player.facing=0;
    if(kind!=='ordinary')player.setGroup(28);
    if(kind==='guard-break')combat.hp=7;
    combat.hurtPlayer(enemy,7);
    const timeline=new DamageTimeline(labels,{randomInt:()=>10});timeline.step(combat.events);
    assert.equal(timeline.instances.length,1);
    const [popup]=timeline.instances;
    assert.equal(popup.damage,kind==='guard'?0:7);
    assert.equal(labels.damage.types[popup.type],kind==='guard'?'ui_play_damfont3.tga':'ui_play_damfont2.tga');
    assert.equal(popup.target,'player');
  }
});

test('knockback recoil landing on top of a knocked-down enemy exits recoil on clip completion instead of staying locked until outside its box',()=>{
  for(const step of [dt,1/60]){
    const {combat,player,enemy,peer}=fixture();
    peer.active=false;
    // Knocked-down enemy lying at origin (group 20)
    Object.assign(enemy,{active:true,x:0,y:0,z:0,group:20,state:'down',facing:0});
    // Player knocked back into the knocked-down enemy's top band with active push
    const clipLen=playerModels[0].motion.groups[17].length;
    Object.assign(player,{x:0,y:95,z:-25,grounded:false});
    combat.playerReaction={group:17,frameTime:(clipLen-2)/SETTINGS.updatesPerSecond,push:[0,1],slide:false};
    // Step until recoil clip finishes — must transition to 20 right at completion (0x5dcbe0 0x5dd0b7)
    for(let i=0;i<10&&combat.playerReaction?.group===17;i++)combat.step(step);
    assert.ok(combat.events.some(e=>e.type==='player-body-escape'),'escaped off knocked enemy top');
    assert.equal(combat.playerReaction?.group,20,'recoil completes into down 20 instead of staying locked in 17');
    for(let i=0;i<180&&combat.playerReaction;i++)combat.step(step);
    assert.equal(combat.playerReaction,null,'finishes down -> get-up -> full control');
    assert.equal(player.grounded,true);
    assert.equal(player.y,0);
  }
});
