import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {SectorSimulation,SETTINGS} from '../src/sector-simulation.js';
import {SectorCombat,decodeCombatMotion,nativeFacingDirection,sweptAttackHit} from '../src/sector-combat.js';

const data=name=>JSON.parse(fs.readFileSync(new URL('../../assets/meshes/'+name+'.json',import.meta.url),'utf8'));
const sector=data('sector-0'),hero=decodeCombatMotion(data('sector-hs'));
const stems=['planet01_mon01','planet01_mon02','planet01_mon03','planet01_mon04'];
const models=new Map([...stems.map(stem=>[stem,decodeCombatMotion(data('sector-'+stem))]),
  ['..\\iobjs\\iobj_tong',decodeCombatMotion(data('sector-iobj_tong'))]]);
const flat={ground:()=>0,blocked:()=>false},dt=1/SETTINGS.updatesPerSecond;
const pose=(x=0,z=0,group=0,frame=0,facing=0,y=0)=>({x,y,z,group,frame,facing});

function contact(stem,distance,angle){
  const x=Math.sin(angle)*distance,z=-Math.cos(angle)*distance;
  const player=new SectorSimulation(flat,{spawn:[x,0,z],motion:hero.motion});
  const combat=new SectorCombat(sector,flat,player,{hp:1000,attackMin:1,attackMax:1,guardReduction:0,
    criticalChance:0,evade:0,transDefense:0},hero,models,{random:()=>.5,progression:false});
  const enemy=combat.enemies.find(entity=>entity.image===stem);combat.enemies=[enemy];
  Object.assign(enemy,{active:true,hp:1000,scale:1,x:0,y:0,z:0,facing:nativeFacingDirection(x,z)*Math.PI/4,
    engaged:true,frameTime:0,jumpDecision:false});
  enemy.definition={...enemy.definition,combat:{...enemy.definition.combat,guardChance:0,jumpAttackChance:0,
    detectionRange:10000,pursuitRange:10000}};
  combat.setAction(enemy,'attack',7);
  for(let i=0;i<80;i++){combat.step(dt);if(combat.hp<1000)break;}
  return {hp:combat.hp,hits:combat.events.filter(event=>event.type==='player-hit').length};
}

test('every melee model connects while the player is adjacent at all eight facings',()=>{
  for(const stem of stems)for(const distance of [10,40,80])for(let facing=0;facing<8;facing++){
    const result=contact(stem,distance,facing*Math.PI/4);
    assert.equal(result.hits,1,`${stem} distance ${distance} facing ${facing}`);
    assert.ok(result.hp<1000,`${stem} distance ${distance} facing ${facing}`);
  }
});

test('overlapping bodies behind the attacker do not connect',()=>{
  const ganda=models.get('planet01_mon03');
  assert.equal(sweptAttackHit(ganda,pose(0,0,7,22,0),hero,pose(0,10)),false);
  assert.equal(sweptAttackHit(ganda,pose(0,0,7,22,0),hero,pose(0,-10)),true);
});

test('inactive markers and far bodies stay misses',()=>{
  for(const stem of stems){
    const model=models.get(stem);
    assert.equal(sweptAttackHit(model,pose(0,0,7,22),hero,pose(0,-700)),false,`${stem} far target`);
    assert.equal(sweptAttackHit(model,pose(0,0,0,0),hero,pose(0,-10)),false,`${stem} idle marker`);
  }
});
