import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import { DDSLoader } from 'three/addons/loaders/DDSLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import {
  NATIVE_P2P_OPCODE,
  NATIVE_AUX_OPCODE,
  encodeMatchChatPacket,
  encodePlayerLoadedPacket,
  encodeSectorBlockAdvancePacket,
  encodeSectorDamageEpoch,
  encodeSectorNpcGenerations,
  encodePlayerActionPacket,
  encodePlayerRecoveryLandingPacket,
  encodePlayerTransformPacket,
  encodePlayerCombatLabelPacket,
  encodePlayerTransformLifecyclePacket,
  encodePlayerGuardHitPacket,
  encodePlayerHitPacket,
  encodeNpcTargetPacket,
  encodeNpcJumpPacket,
  encodeNpcActionPacket,
  encodeNpcRangedShotPacket,
  encodeNpcPlayerHitPacket,
  encodeNpcNpcHitPacket,
  encodeMercenaryStatePacket,
  encodePeerPingPacket,
  encodePeerPongPacket,
  NATIVE_PEER_PING_INTERVAL_MS,
  NATIVE_PEER_LIVENESS_GRACE_MS,
  NATIVE_PEER_RTT_WINDOW,
  NATIVE_PEER_RTT_BAD_MS,
  NATIVE_PEER_SILENCE_MS,
  nativePeerLinkStale,
  decodeNativeMatchPacket,
  isNativeBroadcastPlayerGroup,
  isSectorPeerRecovery,
  nativePlayerActionOpcode,
  nativePlayerHitReactionGroup,
  nativePlayerBulletRecoilSuppressed,
  nativeMonsterBulletRecoilPacket,
  nativeFieldGunImpactPacket,
  nativeFieldGunSpawnPacket,
} from '../src/sector-net.js';
import {
  packNativeUdpBatch,
  unpackNativeUdpBatch,
  encodeAuxRoomInfoRequest,
  decodeAuxRoomInfoRequest,
  encodeAuxRelayBatch,
  decodeAuxRelayBatch,
  SECTOR_REVIVAL_EVENT,
  SECTOR_NET_SYS_STATE_COMMAND,
  SECTOR_NET_SYS_STATE_REPLY,
  sectorNetSysState,
  decodeSectorNetSysStateReply,
} from '../server/native-wire.mjs';
import { SectorCombat, decodeCombatMotion, applySectorRecoveryState, npcDisplayOffset, playerDisplayOffset } from '../src/sector-combat.js';
import { FIELD_GUN_ACTION, nativeFieldGunLoadout } from '../src/sector-field-gun.js';
import { SectorEffectTimeline } from '../src/sector-effect-timeline.js';
import { createMatchSocket } from '../src/match-socket.js';
import { makeWorld, SectorSimulation, SETTINGS, sectorMercenaryDefinition, sectorModelFile } from '../src/sector-simulation.js';
import { nativeNpcGuardPacket, nativeNpcMeleePacket } from '../src/sector-npc-melee.js';
import { nativeEnemyBulletPosition, nativeMonsterBulletImpactPacket } from '../src/sector-enemy-ranged.js';
import { sectorResultRowNumbers, decodeSectorResultSlots, sortSectorResultRows } from '../src/sector-result.js';
import { CombatLabelTimeline, sectorSpectatorHudState, resolveSpectatorSlot, SECTOR_SPECTATOR_TEXT_RECT, SECTOR_SPECTATOR_COLOR } from '../src/sector-feedback.js';
import { sectorTransformCharacter, nativeTransformedModelDescriptor, resolveRemotePlayerModel } from '../src/sector-transformation.js';
import { miniBotEffectEntry } from '../src/sector-gear.js';
import { GameConnection } from '../server/client-session.mjs';
import { RoomMatchRelay, WsFrameParser } from '../server/ws-relay.mjs';
import { createApp } from '../server.mjs';
import { createSector } from '../src/sector.js';
import { sectorEmoteFromChat } from '../src/sector-emotes.js';

const readAsset = async name => JSON.parse(await fs.readFile(new URL('../../assets/meshes/' + name + '.json', import.meta.url), 'utf8'));
const sector = await readAsset('sector-0');
const hs = decodeCombatMotion(await readAsset('sector-hs'));
const hsTransformed = decodeCombatMotion(await readAsset('sector-hs-transformed'));
const labelContract = await readAsset('combat-labels');
const transformRules = await readAsset('player-transformation');
const fieldGunAssets = await readAsset('sector-field-guns');
const bulletEffectAssets = await readAsset('sector-bullet-effects');
const mercenaryDefinition = sectorMercenaryDefinition(await readAsset('sector-mercenaries'),4050801);
const guestMercenary = {id:129,monster:mercenaryDefinition.id,definition:mercenaryDefinition,
  image:mercenaryDefinition.image,name:mercenaryDefinition.name,x:120,y:0,z:0,direction:0};
const enemyFiles = new Map();
for (const name of ['planet01_mon01', 'planet01_mon02', 'planet01_mon03', 'planet01_mon04', '..\\iobjs\\iobj_tong']) {
  enemyFiles.set(name, decodeCombatMotion(await readAsset('sector-' + (name.startsWith('..') ? 'iobj_tong' : name))));
}
enemyFiles.set(guestMercenary.image,decodeCombatMotion(await readAsset(sectorModelFile(guestMercenary.image).slice(0,-5))));

function makePlayerChar(overrides = {}) {
  return {
    name: 'HeroBot', type: 1, level: 10, hp: 500, attackMin: 30, attackMax: 40,
    transformedAttackMin: 50, transformedAttackMax: 70, guardReduction: 800,
    criticalChance: 0, evade: 0, transformGaugeCapacity: 1000, transformEfficiencyAbility: 0,
    speed: 1000, equipment: Array(19).fill(0), ...overrides,
  };
}

const flatWorld = { ground: () => 0, blocked: () => false, volumes: [] };

function makeCombatPair(withMercenary=false) {
  const world = flatWorld;
  const simHost = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const simGuest = new SectorSimulation(world, { spawn: [120, 0, 0], speed: 1000, motion: hs.motion });
  const hostChar = makePlayerChar({ name: 'HostBot' });
  const guestChar = makePlayerChar({ name: 'GuestBot', equipment: (() => { const eq = Array(19).fill(0); eq[11] = 0x3d3014; return eq; })() });
  const hostCombat = new SectorCombat(sector, world, simHost, hostChar, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 0,
    hostSlot: 0,
    fieldGunBullets: fieldGunAssets.bullets,
    bulletEffects: bulletEffectAssets,
    remoteMercenaries:withMercenary?[guestMercenary]:[],
    remotePlayers: [{ slot: 1, name: 'GuestBot', type: 1, level: 10, hp: 500, attackMin:30,attackMax:40,x: 120, y: 0, z: 0, passiveA8: true }],
  });
  const guestCombat = new SectorCombat(sector, world, simGuest, guestChar, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 1,
    hostSlot: 0,
    fieldGunBullets: fieldGunAssets.bullets,
    bulletEffects: bulletEffectAssets,
    mercenary:withMercenary?guestMercenary:null,
    remotePlayers: [{ slot: 0, name: 'HostBot', type: 1, level: 10, hp: 500, x: 0, y: 0, z: 0 }],
  });
  return { hostCombat, guestCombat };
}

test('match emote chat uses the sender, native case-sensitive matching, and the final matching table',()=>{
  const players=[{slot:2,name:'HostBot'},{slot:3,name:'lol'}];
  const match=(text,flags={})=>sectorEmoteFromChat({text,...flags},players);
  for(const [offset,word] of ["c'mon",'sorry','ready','bored','shy','lol','cry','nya'].entries()){
    assert.deepEqual(match(`[HostBot] ${word}`),{slot:2,group:49+offset});
  }
  assert.deepEqual(match('[HostBot] nyah, lol'),{slot:2,group:56});
  assert.equal(match('[lol] READY'),null);
  assert.equal(match('[SomeoneElse] lol'),null);
  assert.equal(match('[HostBot] lol',{color:5}),null);
  assert.equal(match('[HostBot] lol',{whisper:true}),null);
  assert.equal(match('[HostBot] obtained a reward',{color:'item-award'}),null);
});

test('match emotes animate local and remote bodies without a combat pose packet and finish at idle',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const remote=guestCombat.remotePlayers.get(0);
  const dt=SETTINGS.tickMs/1000;
  const length=hs.motion.groups[54].length;
  assert.equal(hostCombat.playChatEmote(0,54),true);
  assert.equal(guestCombat.playChatEmote(0,54),true);
  hostCombat.takeOutboundMatchPackets();
  hostCombat.queuePlayerPose({forceRefresh:true});
  assert.equal(hostCombat.takeOutboundMatchPackets().length,0);
  for(let tick=0;tick<length-1;tick++){
    hostCombat.stepPlayer({},dt);
    guestCombat.step(dt);
  }
  assert.equal(hostCombat.playerPose.group,54);
  assert.equal(remote.group,54);
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:0,actionSerial:remote.actionSerial}));
  assert.equal(remote.group,54);
  hostCombat.stepPlayer({},dt);
  guestCombat.step(dt);
  assert.equal(hostCombat.playerPose.group,0);
  assert.equal(remote.group,0);
  assert.equal(hostCombat.playChatEmote(0,54),true);
  hostCombat.stepPlayer({up:true},dt);
  assert.equal(hostCombat.playerPose.group,1);
  guestCombat.playChatEmote(0,54);
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:1,actionSerial:10,arg4Nz:true}));
  assert.equal(remote.group,1);
});

test('match emotes respect busy, transformed, defeated and missing actors',()=>{
  const {hostCombat}=makeCombatPair();
  const remote=hostCombat.remotePlayers.get(1);
  hostCombat.player.setGroup(7);
  assert.equal(hostCombat.playChatEmote(0,54),false);
  remote.transformed=true;
  assert.equal(hostCombat.playChatEmote(1,54),false);
  remote.transformed=false;
  remote.confirmedDown=true;
  assert.equal(hostCombat.playChatEmote(1,54),false);
  assert.equal(hostCombat.playChatEmote(7,54),false);
});

test('a peer loaded notice refreshes existing player and owned NPC poses without replaying hits',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const npc=hostCombat.enemies.find(enemy=>enemy.active&&enemy.id<128);
  const remoteNpc=guestCombat.enemies.find(enemy=>enemy.id===npc.id);
  hostCombat.step(.033);
  hostCombat.takeOutboundMatchPackets();
  hostCombat.player.x=310;
  npc.x=170;
  const expectedHp=remoteNpc.hp;
  hostCombat.applyMatchPacket(encodePlayerLoadedPacket(1));
  const packets=hostCombat.takeOutboundMatchPackets();
  assert.ok(packets.length>1);
  for(const bytes of packets){
    assert.ok(['player-action','npc-action'].includes(decodeNativeMatchPacket(bytes).kind));
    guestCombat.applyMatchPacket(bytes);
  }
  assert.equal(guestCombat.remotePlayers.get(0).x,310);
  assert.equal(remoteNpc.x,170);
  assert.equal(remoteNpc.hp,expectedHp);
});

test('an idle peer sends a pose after its action transition was missed',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  hostCombat.step(.033);
  hostCombat.takeOutboundMatchPackets();
  hostCombat.player.x=410;
  for(let frame=0;frame<32;frame++)hostCombat.step(.033);
  const idle=hostCombat.takeOutboundMatchPackets().find(bytes=>decodeNativeMatchPacket(bytes)?.opcode===0x0bc4);
  assert.ok(idle);
  guestCombat.applyMatchPacket(idle);
  assert.equal(guestCombat.remotePlayers.get(0).x,410);
});

test('a channel defeat catches up a missed lethal hit without an extra kill report',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const npcId=hostCombat.block.trigger.find(id=>hostCombat.enemies.some(enemy=>enemy.id===id&&enemy.active));
  const enemy=guestCombat.enemies.find(actor=>actor.id===npcId);
  assert.ok(enemy.hp>0);
  const before=guestCombat.triggerRemaining;
  guestCombat.confirmNpcDefeats([npcId]);
  assert.equal(enemy.hp,0);
  assert.equal(enemy.state,'death');
  const latePose=encodeNpcActionPacket({slot:0,npcId,group:0,position:[88,0,99],actionSerial:9});
  guestCombat.applyMatchPacket(latePose);
  guestCombat.applyMatchPacket(nativeMonsterBulletRecoilPacket({
    slot:0,targetId:npcId,damage:10,position:[88,0,99],auxiliary:[88,0,99],
  }));
  assert.equal(enemy.state,'death');
  const frames=enemy.model.motion.groups[22].length;
  for(let frame=0;frame<=frames;frame++)guestCombat.step(.033);
  assert.equal(guestCombat.triggerRemaining,before-1);
  assert.deepEqual(guestCombat.takeKillReports(),[]);
  assert.equal(guestCombat.kills,0);
  guestCombat.confirmNpcDefeats([npcId]);
  assert.equal(enemy.active,false);
});

test('a defeat for a later block stays pending until that NPC becomes active',()=>{
  const {guestCombat}=makeCombatPair();
  const id=guestCombat.sector.dungeon.blocks[1].trigger[0];
  const npc=guestCombat.enemies.find(enemy=>enemy.id===id);
  guestCombat.confirmNpcDefeats([id]);
  assert.equal(npc.active,false);
  assert.ok(npc.hp>0);
  guestCombat.enterBlock(1);
  assert.equal(npc.hp,0);
  assert.equal(npc.state,'death');
  assert.deepEqual(guestCombat.takeKillReports(),[]);
});

test('native section advance carries the next index and precedes new NPC poses',()=>{
  const {hostCombat}=makeCombatPair();
  const packet=encodeSectorBlockAdvancePacket(2,3);
  assert.equal(packet.length,0x29);
  assert.deepEqual([...packet.slice(0,6)],[0x38,0x0c,0,0,2,0]);
  assert.deepEqual([...packet.slice(0x25)],[3,0,0,0]);
  assert.deepEqual(decodeNativeMatchPacket(packet),{opcode:0x0c38,kind:'sector-section',slot:2,section:3});
  assert.equal(decodeNativeMatchPacket(packet.subarray(0,0x28)),null);
  for(const enemy of hostCombat.enemies){
    if(hostCombat.block.trigger.includes(enemy.id))enemy.active=false;
  }
  hostCombat.takeOutboundMatchPackets();
  hostCombat.updateProgression();
  const packets=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(packets[0].kind,'sector-section');
  assert.equal(packets[0].section,1);
  assert.ok(packets.some(packet=>packet.kind==='npc-action'));
});

test('a peer section hint waits for every intervening channel-confirmed objective',()=>{
  const {guestCombat}=makeCombatPair();
  const [first,second,third,final]=guestCombat.sector.dungeon.blocks;
  guestCombat.takeOutboundMatchPackets();
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(7,2));
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,99));
  guestCombat.confirmNpcDefeats(first.trigger);
  assert.equal(guestCombat.blockIndex,0);

  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,2));
  assert.equal(guestCombat.blockIndex,1);
  guestCombat.confirmNpcDefeats([...second.trigger.slice(0,-1),...third.trigger,...final.trigger]);
  assert.equal(guestCombat.blockIndex,1);
  guestCombat.confirmNpcDefeats(second.trigger.slice(-1));
  assert.equal(guestCombat.blockIndex,2);
  assert.equal(guestCombat.completed,false);
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,1));
  assert.equal(guestCombat.blockIndex,2);
  assert.ok(guestCombat.takeOutboundMatchPackets().every(packet=>decodeNativeMatchPacket(packet).kind!=='sector-section'));
  assert.deepEqual(guestCombat.takeKillReports(),[]);
});

test('a reconnect snapshot catches up sections while retaining an exceptional actor from its origin',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const [first,second,third]=guestCombat.sector.dungeon.blocks;
  const carried=guestCombat.enemies.find(enemy=>enemy.active);
  guestCombat.sector={...guestCombat.sector,dungeon:{...guestCombat.sector.dungeon,blocks:[
    {...first,trigger:first.trigger.filter(id=>id!==carried.id),exceptional:[carried.id]},
    {...second,valid:[...second.valid,carried.id]},third,...guestCombat.sector.dungeon.blocks.slice(3),
  ]}};
  carried.hp=2;
  guestCombat.confirmNpcDefeats([...guestCombat.block.trigger,...second.trigger]);
  hostCombat.enterBlock(1);
  hostCombat.enterBlock(2);
  guestCombat.applyMatchRecovery(0,hostCombat.matchRecoverySnapshot());
  assert.equal(guestCombat.blockIndex,2);
  assert.deepEqual([carried.active,carried.hp,carried.activationBlock],[true,2,0]);
  assert.deepEqual(guestCombat.bounds,{
    xMin:Math.min(first.bounds.xMin,second.bounds.xMin,third.bounds.xMin),
    xMax:Math.max(first.bounds.xMax,second.bounds.xMax,third.bounds.xMax),
    zMin:Math.min(first.bounds.zMin,second.bounds.zMin,third.bounds.zMin),
    zMax:Math.max(first.bounds.zMax,second.bounds.zMax,third.bounds.zMax),
  });
});

test('the first defeat of a multi-form objective cannot prove a section advance',()=>{
  const {guestCombat}=makeCombatPair();
  const ids=guestCombat.block.trigger;
  const enemy=guestCombat.enemies.find(actor=>actor.id===ids[0]);
  const next=guestCombat.sector.monsterDefinitions.records.find(definition=>
    definition.id!==enemy.monster&&guestCombat.models.has(definition.image));
  enemy.definition={...enemy.definition,rebirthType:next.id};
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,1));
  guestCombat.confirmNpcDefeats(ids);
  assert.equal(guestCombat.blockIndex,0);
  const frames=enemy.model.motion.groups[22].length;
  for(let frame=0;frame<=frames;frame++)guestCombat.step(.033);
  assert.equal(guestCombat.blockIndex,0);
  assert.equal(enemy.reborn,1);
  assert.ok(enemy.active&&enemy.hp>0);
  guestCombat.confirmNpcDefeats(ids,{[enemy.id]:1});
  assert.equal(guestCombat.blockIndex,1);
  assert.deepEqual(guestCombat.takeKillReports(),[]);
});

test('a reconnect can consume a cumulative later-form defeat before the first form finishes',()=>{
  const {guestCombat}=makeCombatPair();
  const ids=guestCombat.block.trigger;
  const enemy=guestCombat.enemies.find(actor=>actor.id===ids[0]);
  const next=guestCombat.sector.monsterDefinitions.records.find(definition=>
    definition.id!==enemy.monster&&guestCombat.models.has(definition.image));
  enemy.definition={...enemy.definition,rebirthType:next.id};
  guestCombat.confirmNpcDefeats(ids,{[enemy.id]:1});
  guestCombat.confirmNpcDefeats(ids);
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,1));
  assert.equal(guestCombat.blockIndex,0);
  const frames=enemy.model.motion.groups[22].length;
  for(let frame=0;frame<=frames;frame++)guestCombat.step(.033);
  assert.equal(enemy.reborn,1);
  assert.equal(enemy.hp,0);
  assert.equal(guestCombat.blockIndex,1);
  assert.deepEqual(guestCombat.takeKillReports(),[]);
});

test('old recoil cannot damage a successor and early recoil waits for that successor',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const target=guestCombat.enemies.find(enemy=>enemy.active&&!enemy.isObject);
  const native=nativeMonsterBulletRecoilPacket({slot:0,targetId:target.id,heading:0,damage:2,
    position:[60,0,25],auxiliary:[60,0,25]});
  const old=encodeSectorNpcGenerations(native,0);
  const next=encodeSectorNpcGenerations(native,1);
  assert.deepEqual(next.subarray(0,native.length),native);
  assert.equal(decodeNativeMatchPacket(next).targetGeneration,1);
  guestCombat.applyMatchPacket(next);
  assert.equal(target.hp,target.maxHp);
  assert.equal(guestCombat.pendingNpcGenerationPackets.length,1);
  guestCombat.rebornEnemy(target,target.definition);
  assert.equal(target.hp,target.maxHp-2);
  assert.equal(target.x,60);
  assert.equal(guestCombat.pendingNpcGenerationPackets.length,0);
  guestCombat.applyMatchPacket(old);
  guestCombat.applyMatchPacket(native);
  assert.equal(target.hp,target.maxHp-2);

  const ownerNpc=hostCombat.enemies.find(actor=>actor.id===target.id);
  hostCombat.rebornEnemy(ownerNpc,ownerNpc.definition);
  hostCombat.hurtEnemy(ownerNpc,1);
  const recorded=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket)
    .find(packet=>packet?.kind==='bullet-npc-recoil');
  assert.equal(recorded.targetGeneration,1);
});

test('NPC contact waits for both generations and avoids changing a replacement attacker',()=>{
  const {guestCombat}=makeCombatPair();
  const [source,target]=guestCombat.enemies.filter(enemy=>enemy.active&&!enemy.isObject);
  const hit=nativeNpcMeleePacket({slot:0,source:source.id,target,reaction:17,heading:0,damage:2,
    sourceFrame:0,auxiliary:[target.x,target.y,target.z]});
  const early=encodeSectorNpcGenerations(hit,1,1);
  assert.equal(decodeNativeMatchPacket(early).sourceGeneration,1);
  guestCombat.applyMatchPacket(early);
  guestCombat.rebornEnemy(target,target.definition);
  assert.equal(target.hp,target.maxHp);
  guestCombat.rebornEnemy(source,source.definition);
  assert.equal(target.hp,target.maxHp-2);
  guestCombat.applyMatchPacket(encodeSectorNpcGenerations(hit,1,0));
  assert.equal(target.hp,target.maxHp-2);
});

test('a stale guard or pose leaves the successor untouched while its projectile can finish',()=>{
  const {guestCombat}=makeCombatPair();
  const [source,target]=guestCombat.enemies.filter(enemy=>enemy.active&&!enemy.isObject);
  const shot=guestCombat.spawnEnemyProjectile(source,{origin:[0,50,0],headingDegrees:270,bulletType:5,bulletId:5});
  const guard=nativeNpcGuardPacket(0,target,0,[target.x,target.y,target.z]);
  const pose=encodeNpcActionPacket({slot:0,npcId:target.id,group:0,position:[25,0,55]});
  const impact=nativeFieldGunImpactPacket({ownerSlot:0,targetId:target.id,attackerSlot:source.id,
    bulletId:shot.bulletId,applyEnd:false,endFrame:2});
  guestCombat.rebornEnemy(target,target.definition);
  target.frameTime=.2;
  const position=[target.x,target.y,target.z];
  guestCombat.applyMatchPacket(encodeSectorNpcGenerations(guard,0));
  guestCombat.applyMatchPacket(encodeSectorNpcGenerations(pose,0));
  guestCombat.applyMatchPacket(encodeSectorNpcGenerations(impact,0));
  assert.deepEqual([target.x,target.y,target.z],position);
  assert.equal(target.frameTime,.2);
  assert.equal(target.guardPushback,false);
  assert.equal(target.flinchSlide,false);
  assert.equal(shot.endFrame,2);
});

test('reconnect HP applies only to the sender and their living NPCs in the current recovery epoch',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const npc=hostCombat.enemies.find(enemy=>enemy.active&&enemy.id<128);
  const mirror=guestCombat.enemies.find(enemy=>enemy.id===npc.id);
  hostCombat.hp=180;
  npc.hp=2;
  const snapshot=hostCombat.matchRecoverySnapshot();
  const remote=guestCombat.remotePlayers.get(0);
  guestCombat.applyMatchRecovery(1,snapshot);
  assert.equal(guestCombat.hp,guestCombat.maxHp);
  guestCombat.applyMatchRecovery(0,{...snapshot,epoch:1});
  assert.equal(remote.hp,remote.maxHp);
  guestCombat.applyMatchRecovery(0,snapshot);
  assert.equal(remote.hp,180);
  assert.equal(mirror.hp,2);
  mirror.ownerSlot=1;
  remote.confirmedDown=true;
  remote.hp=0;
  guestCombat.applyMatchRecovery(0,{...snapshot,npcs:[{id:npc.id,generation:0,hp:1}]});
  assert.equal(mirror.hp,2);
  assert.equal(remote.hp,0);
});

test('reconnect restores a missed mercenary summon and removal without counting them twice',()=>{
  const {hostCombat,guestCombat}=makeCombatPair(true);
  const owner=guestCombat.mercenary;
  const mirror=hostCombat.enemies.find(enemy=>enemy.id===owner.id);
  for(let count=1;count<=3;count++){
    guestCombat.receiveMercenaryActivation();
    if(count<3)guestCombat.receiveMercenaryRemoval(owner);
  }
  owner.hp=15;
  const active=guestCombat.matchRecoverySnapshot();
  hostCombat.applyMatchRecovery(1,active);
  assert.deepEqual([mirror.active,mirror.hp,mirror.mercenaryActivations],[true,15,3]);
  mirror.frameTime=.2;
  hostCombat.applyMatchRecovery(1,active);
  assert.equal(mirror.frameTime,.2);
  guestCombat.receiveMercenaryRemoval(owner);
  hostCombat.applyMatchRecovery(1,guestCombat.matchRecoverySnapshot());
  assert.deepEqual([mirror.active,mirror.hp,mirror.mercenaryActivations],[false,0,3]);
});

test('reconnect restores missed projectile visuals at their current frame without duplicating shots',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const shooter=hostCombat.enemies.find(enemy=>enemy.active&&!enemy.isObject);
  const origin=[0,50,-60];
  const shot=hostCombat.spawnEnemyProjectile(shooter,{origin,bulletType:5,headingDegrees:270,damage:99,frame:3});
  hostCombat.fieldGunProjectiles.push({bulletId:3,bulletType:5,origin,heading:0,frame:4,state:'flight'});
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({
    slot:0,npcId:shooter.id,bulletId:shot.bulletId+1,bulletType:5,position:origin,
  }));
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:0,bulletId:4,rangeAttack:5,direction:0,origin}));
  const snapshot=hostCombat.matchRecoverySnapshot();
  guestCombat.applyMatchRecovery(0,snapshot);
  const restored=guestCombat.enemyProjectiles.find(projectile=>projectile.bulletId===shot.bulletId);
  const restoredFieldGun=guestCombat.fieldGunProjectiles.find(projectile=>projectile.bulletId===3);
  assert.deepEqual([restored.frame,restored.damage,restored.visualOnly],[3,0,true]);
  assert.deepEqual(restored.position,shot.position);
  assert.deepEqual([restoredFieldGun.frame,restoredFieldGun.remote],[4,true]);
  assert.deepEqual(restoredFieldGun.position,nativeEnemyBulletPosition(origin,restoredFieldGun.direction,restoredFieldGun.speed,4));
  guestCombat.applyMatchRecovery(0,snapshot);
  assert.equal(guestCombat.enemyProjectiles.length,2);
  assert.equal(guestCombat.fieldGunProjectiles.length,2);
});

test('relay binds reconnect snapshots to the sender slot, current run, and selected peer',()=>{
  const relay=new RoomMatchRelay();
  const players=[{slot:0},{slot:1},{slot:2}];
  const peer=(ownSlot,run,number=601)=>{
    const inbox=[];
    const socket={writable:true,write:packet=>inbox.push(packet)};
    const sector={run,phase:'playing',playStartedAt:Date.now()-1000};
    return {game:{room:{number,ownSlot,players},sector},socket,inbox};
  };
  const sender=peer(0,7),target=peer(1,7),spectator=peer(2,7),otherRun=peer(1,8),otherRoom=peer(1,7,602);
  for(const connection of [sender,target,spectator,otherRun,otherRoom])relay.peers.add(connection);
  const snapshot=makeCombatPair().hostCombat.matchRecoverySnapshot();
  const send=(run,state)=>relay.routePeerFrame(sender,{opcode:1,payload:Buffer.from(JSON.stringify({
    type:'sector-recovery',slot:7,targetSlot:1,run,state,
  }))});
  send(8,snapshot);
  send(7,{...snapshot,epoch:1});
  assert.equal(target.inbox.length,0);
  send(7,snapshot);
  assert.deepEqual([sender,target,spectator,otherRun,otherRoom].map(connection=>connection.inbox.length),[0,1,0,0,0]);
  const [frame]=new WsFrameParser().push(target.inbox[0]);
  assert.deepEqual(JSON.parse(frame.payload),{type:'sector-recovery',run:7,slot:0,state:snapshot});
  const section=Buffer.from(encodeSectorBlockAdvancePacket(7,1));
  relay.routePeerFrame(sender,{opcode:2,payload:section.subarray(0,0x28)});
  assert.equal(spectator.inbox.length,0);
  relay.routePeerFrame(sender,{opcode:2,payload:section});
  assert.deepEqual([target,spectator,otherRun,otherRoom].map(connection=>connection.inbox.length),[2,1,0,0]);
  const [advance]=new WsFrameParser().push(spectator.inbox[0]);
  assert.deepEqual(decodeNativeMatchPacket(advance.payload),{opcode:0x0c38,kind:'sector-section',slot:0,section:1});
});

test('native P2P match packet codecs, zlib UDP batches, and 0xa038 aux relay roundtrip cleanly', () => {
  const packets = [
    encodeMatchChatPacket({ slot: 2, text: '[P3] Go!' }),
    encodePlayerLoadedPacket(2),
    encodePlayerActionPacket({ slot: 1, group: 2, direction: 3, position: [10, 0, -25], velocity: [4, 0, -8], actionSerial: 9, transformed: true }),
    encodePlayerActionPacket({ slot: 1, group: 5, direction: 2, position: [10, 12, -25], velocity: [0, 5, 0], actionSerial: 10 }),
    encodePlayerActionPacket({ slot: 1, group: 57, direction: 4, position: [15, 0, -20], velocity: [0, 0, 0], actionSerial: 11, skillParam: 99 }),
    encodePlayerTransformPacket({ slot: 1, reason: 1, modelKey: 2 }),
    encodePlayerGuardHitPacket({ slot: 0, attackerSlot: -1, targetSlot: 1, damage: 50 }),
    encodePlayerHitPacket({ slot: 0, heading: 2, sourceSlot: 0, targetSlot: 1, position: [1, 2, 3], impactClass: 0, damage: 35, targetHp: 465, actionSerial: 12 }),
    encodeNpcTargetPacket({ slot: 0, npcId: 7, direction: 1, position: [40, 0, 50], targetSlot: 1 }),
    encodeNpcJumpPacket({ slot: 0, npcId: 7, selector: 1, position: [40, 10, 50], attackFrame: 4 }),
    encodeNpcActionPacket({ slot: 0, npcId: 7, group: 31, direction: 5, position: [42, 0, 52], actionSerial: 3 }),
    encodeNpcRangedShotPacket({ slot: 0, npcId: 8, bulletType: 1, angleDeg: 180, position: [10, 20, 30] }),
    encodeNpcPlayerHitPacket({ slot: 0, heading: 6, npcId: 7, targetSlot: 1, position: [5, 0, 6], impactClass: 0, damage: 22 }),
    encodeNpcNpcHitPacket({ slot: 0, heading: 1, targetId: 3, sourceId: 128, reaction: 17, damage: 40, targetHp: 60 }),
    encodeMercenaryStatePacket(1, true),
    encodeMercenaryStatePacket(1, false),
  ];

  const batch = packNativeUdpBatch(packets);
  const unpacked = unpackNativeUdpBatch(batch);
  assert.equal(unpacked.length, packets.length);
  const decoded = unpacked.map(p => decodeNativeMatchPacket(p));
  assert.equal(decoded[0].kind, 'chat');
  assert.equal(decoded[0].text, '[P3] Go!');
  assert.equal(decoded[1].opcode, NATIVE_P2P_OPCODE.PLAYER_LOADED);
  assert.equal(decoded[2].group, 2);
  assert.equal(decoded[2].transformed, true);
  assert.equal(decoded[3].group, 5);
  assert.equal(decoded[4].group, 57);
  assert.equal(decoded[4].skillParam, 99);
  assert.equal(decoded[5].reason, 1);
  assert.equal(decoded[6].damage, 50);
  assert.equal(decoded[7].targetSlot, 1);
  assert.equal(decoded[8].targetSlot, 1);
  assert.equal(decoded[9].selector, 1);
  assert.equal(decoded[10].group, 31);
  assert.equal(decoded[11].bulletType, 1);
  assert.equal(decoded[12].npcId, 7);
  assert.equal(decoded[13].sourceId, 128);
  assert.equal(decoded[14].kind, 'mercenary-summon');
  assert.equal(decoded[15].kind, 'mercenary-remove');

  const auxWrapped = encodeAuxRelayBatch(packets.slice(0, 3), { auxId: 0x22, slot: 1, roomKey: 10601 });
  assert.equal(auxWrapped.readUInt16LE(2), auxWrapped.length - 4);
  assert.equal(auxWrapped.readUInt16LE(2), auxWrapped.readUInt16LE(14) + 12);
  const auxDecoded = decodeAuxRelayBatch(auxWrapped);
  assert.equal(auxDecoded.opcode, NATIVE_AUX_OPCODE.UDP_RELAY_BATCH);
  assert.equal(auxDecoded.slot, 1);
  assert.equal(auxDecoded.roomKey, 10601);
  assert.equal(auxDecoded.packets.length, 3);
  const legacyWrapper = Buffer.from(auxWrapped);
  legacyWrapper.writeUInt16LE(legacyWrapper.length, 2);
  assert.deepEqual(decodeAuxRelayBatch(legacyWrapper), auxDecoded);
  assert.equal(decodeAuxRelayBatch(auxWrapped.subarray(0, -4)), null);
  const wrongLength = Buffer.from(auxWrapped);
  wrongLength.writeUInt16LE(wrongLength.length - 1, 2);
  assert.equal(decodeAuxRelayBatch(wrongLength), null);

  const req = encodeAuxRoomInfoRequest({ auxId: 7, roomKey: 10601, slot: 0 });
  assert.deepEqual(decodeAuxRoomInfoRequest(req), { opcode: NATIVE_AUX_OPCODE.ROOM_INFO_REQ, length: 12, auxId: 7, slot: 0, roomKey: 10601 });
});

test('a peer mercenary mirrors summon, recall, damage, recovery and removal in its reserved slot', () => {
  const {hostCombat,guestCombat}=makeCombatPair(true);
  const mirror=hostCombat.enemies.find(enemy=>enemy.id===129);
  const owner=guestCombat.mercenary;
  const toHost=()=>{for(const packet of guestCombat.takeOutboundMatchPackets())hostCombat.applyMatchPacket(packet);};
  hostCombat.takeOutboundMatchPackets();
  assert.equal(mirror.active,false);
  guestCombat.receiveMercenaryActivation();
  toHost();
  assert.equal(mirror.ownerSlot,1);
  assert.equal(mirror.active,true);
  assert.equal(mirror.hp,owner.hp);
  assert.deepEqual([mirror.x,mirror.y,mirror.z],[120,0,0]);
  const pose=encodeNpcActionPacket({slot:1,npcId:129,group:1,position:[320,0,0],actionSerial:88});
  hostCombat.applyMatchPacket(pose);
  mirror.frameTime=0.2;
  hostCombat.applyMatchPacket(pose);
  assert.equal(mirror.x,320);
  assert.equal(mirror.frameTime,0.2);

  const attacker=hostCombat.enemies.find(enemy=>enemy.id<128&&enemy.active);
  const before=mirror.hp;
  const melee=nativeNpcMeleePacket({slot:0,source:attacker.id,target:mirror,reaction:17,heading:0,damage:7,sourceFrame:0,auxiliary:[320,0,0]});
  hostCombat.receiveNpcMelee(melee);
  guestCombat.applyMatchPacket(melee);
  assert.equal(mirror.hp,before-7);
  assert.equal(owner.hp,mirror.hp);
  guestCombat.receiveMercenaryActivation();
  toHost();
  assert.equal(mirror.hp,before-7);
  assert.equal(mirror.mercenaryActivations,1);
  hostCombat.applyDropPickup(5,undefined,1);
  assert.equal(mirror.hp,mirror.maxHp);
  mirror.hp=1;
  hostCombat.recoverTeam();
  assert.equal(mirror.hp,mirror.maxHp);
  owner.hp=0;
  guestCombat.setAction(owner,'death',22);
  owner.frameTime=guestCombat.duration(owner);
  guestCombat.step(1/30);
  assert.equal(owner.active,false);
  toHost();
  hostCombat.applyMatchPacket(pose);
  hostCombat.recoverTeam();
  assert.deepEqual([mirror.active,mirror.hp],[false,0]);
  assert.deepEqual(hostCombat.takeKillReports(),[]);

  guestCombat.receiveMercenaryActivation();
  toHost();
  assert.equal(mirror.mercenaryActivations,2);
  hostCombat.updateRoomPlayers([{slot:0,host:true}]);
  assert.equal(mirror.active,false);
  hostCombat.applyMatchPacket(encodeMercenaryStatePacket(1,true));
  assert.equal(mirror.active,false);
});

test('mercenary melee crosses peers through C45 and keeps the summoner’s kill credit', () => {
  const {hostCombat,guestCombat}=makeCombatPair(true);
  guestCombat.receiveMercenaryActivation();
  for(const packet of guestCombat.takeOutboundMatchPackets())hostCombat.applyMatchPacket(packet);
  const mercenary=guestCombat.mercenary;
  const victim=guestCombat.enemies.find(enemy=>enemy.active&&!enemy.isObject&&enemy.id<128);
  const hostVictim=hostCombat.enemies.find(enemy=>enemy.id===victim.id);
  for(const enemy of guestCombat.enemies)if(enemy!==victim&&enemy!==mercenary)enemy.active=false;
  victim.hp=hostVictim.hp=1;
  mercenary.group=10;
  guestCombat.dispatchEnemyNpcContact(mercenary,{forceContact:true,damageMultiplier:1,impact:1});
  guestCombat.drainNpcMeleeReceives();
  const hit=guestCombat.takeOutboundMatchPackets().find(packet=>decodeNativeMatchPacket(packet)?.kind==='npc-npc-hit');
  assert.ok(hit);
  hit[4]=1; // The WebSocket relay stamps the sender slot.
  hostCombat.applyMatchPacket(hit);
  assert.equal(hostVictim.hp,0);
  assert.equal(hostVictim.lastHitOwner,1);
  assert.deepEqual(hostCombat.takeKillReports(),[]);
  assert.deepEqual(guestCombat.takeKillReports(),[{id:victim.id,monster:victim.monster,slot:1}]);
});

test('C3E from the attacking peer rewinds the owner’s mercenary guard without changing HP or position',()=>{
  const {guestCombat}=makeCombatPair(true);
  guestCombat.receiveMercenaryActivation();
  const mercenary=guestCombat.mercenary;
  Object.assign(mercenary,{group:28,state:'guard',frameTime:0.2});
  const hp=mercenary.hp;
  const position=[mercenary.x,mercenary.y,mercenary.z];
  let sounds=0;
  guestCombat.onGuardSound=()=>sounds++;
  const packet=nativeNpcGuardPacket(0,{id:mercenary.id,x:999,y:50,z:777},0,[0,0,0]);
  guestCombat.applyMatchPacket(packet);
  assert.deepEqual([mercenary.hp,mercenary.group,mercenary.frameTime,mercenary.guardPushback],[hp,28,0,true]);
  assert.deepEqual([mercenary.x,mercenary.y,mercenary.z],position);
  assert.equal(mercenary.guardEffectPulse,1);
  assert.equal(sounds,1);
  guestCombat.receiveMercenaryRemoval(mercenary);
  guestCombat.applyMatchPacket(packet);
  assert.equal(sounds,1);
});

test('mercenary C32 rewinds the correct projectile and leaves the Field-Gun pool alone',()=>{
  const {hostCombat,guestCombat}=makeCombatPair(true);
  guestCombat.receiveMercenaryActivation();
  for(const packet of guestCombat.takeOutboundMatchPackets())hostCombat.applyMatchPacket(packet);
  const source=guestCombat.mercenary;
  const victim=guestCombat.enemies.find(enemy=>enemy.active&&!enemy.isObject&&enemy.id<128);
  const mirror=hostCombat.enemies.find(enemy=>enemy.id===victim.id);
  for(const enemy of guestCombat.enemies)if(enemy!==victim&&enemy!==source)enemy.active=false;
  Object.assign(victim,{model:hs,scale:1,x:0,y:0,z:0,hp:100,group:0});
  mirror.hp=100;
  const origin=[0,50,-60],bulletType=5,headingDegrees=270;
  const shot=guestCombat.spawnEnemyProjectile(source,{origin,bulletType,headingDegrees,damage:11});
  hostCombat.applyMatchPacket(encodeNpcRangedShotPacket({slot:1,npcId:source.id,bulletType,
    position:origin,angleDeg:headingDegrees,bulletId:shot.bulletId}));
  const visual=hostCombat.enemyProjectiles[0];
  const fieldGun={ownerSlot:1,bulletId:shot.bulletId,state:'flight',
    geometry:fieldGunAssets.bullets.fgun_bullet_03,origin,direction:visual.direction,speed:visual.speed};
  hostCombat.fieldGunProjectiles.push(fieldGun);
  hostCombat.stepEnemyProjectiles(1/30);
  assert.equal(visual.state,'flight');
  guestCombat.stepEnemyProjectiles(1/30);
  const packets=guestCombat.takeOutboundMatchPackets();
  const recoil=packets.find(packet=>decodeNativeMatchPacket(packet)?.kind==='bullet-npc-recoil');
  const impact=packets.find(packet=>decodeNativeMatchPacket(packet)?.kind==='field-gun-impact');
  assert.ok(recoil&&impact);
  hostCombat.enterProjectileImpact(visual,2);
  hostCombat.applyMatchPacket(recoil);
  hostCombat.applyMatchPacket(impact);
  assert.equal(mirror.hp,89);
  assert.equal(mirror.flinchSlide,true);
  assert.equal(visual.state,'impact');
  assert.equal(visual.nativeState,1);
  assert.deepEqual(visual.position,shot.position);
  visual.impactAge=2;
  hostCombat.applyMatchPacket(impact);
  assert.equal(visual.impactAge,2);
  assert.equal(fieldGun.state,'flight');
  hostCombat.applyMatchPacket(nativeFieldGunImpactPacket({ownerSlot:1,attackerSlot:1,bulletId:shot.bulletId}));
  assert.equal(fieldGun.state,'impact');
});

test('mercenary shots already in flight keep their visuals after the summoner leaves',()=>{
  const {hostCombat}=makeCombatPair(true);
  hostCombat.applyMatchPacket(encodeMercenaryStatePacket(1,true));
  const mercenary=hostCombat.enemies.find(enemy=>enemy.id===129);
  const origin=[0,50,-60];
  hostCombat.applyMatchPacket(encodeNpcRangedShotPacket({slot:1,npcId:129,bulletType:5,position:origin,angleDeg:270}));
  hostCombat.applyMatchPacket(encodeNpcRangedShotPacket({slot:1,npcId:129,bulletType:5,position:origin,angleDeg:270}));
  const [flight,confirmed]=hostCombat.enemyProjectiles;
  const victim=hostCombat.enemies.find(enemy=>enemy.active&&!enemy.isObject&&enemy.id<128);
  Object.assign(victim,{model:hs,scale:1,x:0,y:0,z:0,hp:100,group:0});
  hostCombat.updateRoomPlayers([{slot:0,host:true}]);
  assert.equal(mercenary.active,false);
  hostCombat.stepEnemyProjectiles(1/30);
  assert.equal(victim.hp,100);
  assert.equal(flight.state,'flight');
  assert.deepEqual(flight.position,nativeEnemyBulletPosition(origin,flight.direction,flight.speed,1));
  const guard=nativeFieldGunImpactPacket({ownerSlot:1,attackerSlot:129,bulletId:confirmed.bulletId,
    targetId:victim.id,hit:false,applyEnd:false,endFrame:0});
  hostCombat.applyMatchPacket(guard);
  assert.equal(confirmed.nativeState,2);
  assert.equal(flight.state,'flight');
  hostCombat.stepEnemyProjectiles((flight.maxFrames+40)/30);
  assert.deepEqual(hostCombat.enemyProjectiles,[]);
});

test('explicit volley IDs survive skipped and duplicate spawn frames',()=>{
  const {guestCombat}=makeCombatPair();
  const shooter=guestCombat.enemies.find(actor=>actor.active&&!actor.isObject);
  const spawn=bulletId=>encodeNpcRangedShotPacket({slot:0,npcId:shooter.id,bulletId,bulletType:5,position:[0,50,0]});
  guestCombat.applyMatchPacket(spawn(2));
  guestCombat.applyMatchPacket(spawn(2));
  guestCombat.applyMatchPacket(spawn(4));
  guestCombat.applyMatchPacket(spawn(3));
  assert.deepEqual(guestCombat.enemyProjectiles.map(({bulletId})=>bulletId),[2,4]);
  assert.equal(decodeNativeMatchPacket(spawn(4)).actionSerial,0);
  const legacy=encodeNpcRangedShotPacket({npcId:shooter.id,bulletType:5});
  assert.equal(legacy.length,0x2c);
  assert.equal(decodeNativeMatchPacket(legacy).bulletId,undefined);
});

test('an NPC muzzle record carries launch damage while legacy records still decode',()=>{
  const {guestCombat}=makeCombatPair();
  const shooter=guestCombat.enemies.find(enemy=>enemy.active&&!enemy.isObject);
  const launchDamage=17;
  const fields={slot:0,npcId:shooter.id,bulletType:5,angleDeg:270,position:[0,50,0]};
  const late=encodeNpcRangedShotPacket({...fields,bulletId:5,launchDamage});
  assert.equal(late.length,0x34);
  assert.equal(decodeNativeMatchPacket(late).launchDamage,launchDamage);
  assert.equal(decodeNativeMatchPacket(late.subarray(0,0x33)),null);
  assert.throws(()=>encodeNpcRangedShotPacket({...fields,launchDamage}));
  const invalid=Buffer.from(late);
  invalid.writeInt32LE(-1,0x30);
  assert.equal(decodeNativeMatchPacket(invalid),null);

  guestCombat.applyMatchPacket(late);
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({...fields,bulletId:6,launchDamage:0}));
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({...fields,bulletId:7}));
  assert.deepEqual(guestCombat.enemyProjectiles.map(({damage})=>damage),
    [launchDamage,0,Number(shooter.definition.fields[6])]);
});

test('a late mercenary launch resolves an impact received after the mercenary was removed',()=>{
  const {hostCombat}=makeCombatPair(true);
  hostCombat.applyMatchPacket(encodeMercenaryStatePacket(1,true));
  hostCombat.applyMatchPacket(encodeMercenaryStatePacket(1,false));
  const target=hostCombat.enemies.find(enemy=>enemy.active&&enemy.id<128);
  const bulletId=0x20000000;
  hostCombat.applyMatchPacket(nativeFieldGunImpactPacket({ownerSlot:1,attackerSlot:129,targetId:target.id,
    bulletId,applyEnd:false,endFrame:2}));
  hostCombat.applyMatchPacket(encodeNpcRangedShotPacket({slot:1,npcId:129,bulletType:5,angleDeg:270,
    position:[0,50,0],bulletId,launchDamage:17}));
  const [shot]=hostCombat.enemyProjectiles;
  assert.deepEqual([shot.damage,shot.state,shot.endFrame],[17,'impact',2]);
  assert.equal(hostCombat.pendingEnemyBulletImpacts.size,0);
});

test('a player impact arriving before its spawn updates HP once and restores the late visual',()=>{
  const {hostCombat}=makeCombatPair();
  const shooter=hostCombat.enemies.find(actor=>actor.active&&!actor.isObject);
  const packet=nativeMonsterBulletImpactPacket({slot:1,shooterId:shooter.id,bulletId:7,endFrame:2,
    hit:false,tracked:true,damage:19});
  const remote=hostCombat.remotePlayers.get(1);
  const hp=remote.hp;
  hostCombat.applyMatchPacket(packet);
  hostCombat.applyMatchPacket(packet);
  assert.equal(remote.hp,hp-19);
  const shot=hostCombat.spawnEnemyProjectile(shooter,{bulletType:5,origin:[0,50,0],headingDegrees:270,bulletId:7});
  assert.equal(shot.state,'impact');
  assert.equal(shot.endFrame,2);
  assert.deepEqual(shot.position,nativeEnemyBulletPosition(shot.origin,shot.direction,shot.speed,2));
  assert.equal(hostCombat.pendingEnemyBulletImpacts.size,0);
});

test('a handoff keeps old and new shooter IDs distinct and accepts a late impact from the former target owner',()=>{
  const {guestCombat}=makeCombatPair();
  const [shooter,target]=guestCombat.enemies.filter(actor=>actor.active&&!actor.isObject);
  const origin=[0,50,0];
  const oldSpawn=encodeNpcRangedShotPacket({slot:0,npcId:shooter.id,bulletId:0,bulletType:5,position:origin});
  guestCombat.applyMatchPacket(oldSpawn);
  const oldShot=guestCombat.enemyProjectiles[0];
  guestCombat.updateRoomPlayers([{slot:1,host:true}]);
  const newShot=guestCombat.spawnEnemyProjectile(shooter,{bulletType:5,origin,headingDegrees:270});
  assert.equal(shooter.ownerSlot,1);
  assert.equal(newShot.bulletId,0x20000000);
  assert.notEqual(oldShot.bulletId,newShot.bulletId);
  guestCombat.applyMatchPacket(oldSpawn);
  assert.equal(guestCombat.enemyProjectiles.length,2);
  guestCombat.applyMatchPacket(nativeFieldGunImpactPacket({ownerSlot:0,attackerSlot:shooter.id,bulletId:0,
    targetId:target.id,hit:false,applyEnd:false,endFrame:1}));
  assert.equal(oldShot.nativeState,2);
  assert.equal(newShot.state,'flight');
});

test('a launch overtaken by departure keeps its old owner and can match an early impact',()=>{
  const {guestCombat}=makeCombatPair();
  guestCombat.setRemotePlayers([{slot:0,hp:500},{slot:2,hp:500}]);
  const [shooter,target]=guestCombat.enemies.filter(actor=>actor.active&&!actor.isObject);
  guestCombat.updateRoomPlayers([{slot:1,host:true}]);
  const fields={npcId:shooter.id,bulletType:5,angleDeg:270,position:[0,50,-60],launchDamage:30};
  const late=encodeNpcRangedShotPacket({...fields,slot:0,bulletId:5});
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({...fields,slot:2,bulletId:0x40000000}));
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({...fields,slot:0,bulletId:0x20000000}));
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({...fields,slot:0,launchDamage:undefined}));
  assert.equal(guestCombat.enemyProjectiles.length,0);

  guestCombat.applyMatchPacket(nativeFieldGunImpactPacket({ownerSlot:0,attackerSlot:shooter.id,
    targetId:target.id,bulletId:5,applyEnd:false,endFrame:2}));
  guestCombat.applyMatchPacket(late);
  guestCombat.applyMatchPacket(late);
  const [old]=guestCombat.enemyProjectiles;
  assert.equal(guestCombat.enemyProjectiles.length,1);
  assert.deepEqual([old.ownerSlot,old.bulletId,old.damage,old.visualOnly,old.endFrame],[0,5,30,true,2]);
  assert.equal(guestCombat.pendingEnemyBulletImpacts.size,0);
  assert.equal(shooter.ownerSlot,1);
  guestCombat.player.x=0;
  const hp=guestCombat.hp;
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({...fields,slot:0,bulletId:6}));
  guestCombat.stepEnemyProjectiles(1/SETTINGS.updatesPerSecond);
  assert.equal(guestCombat.hp,hp);
  const next=guestCombat.spawnEnemyProjectile(shooter,{bulletType:5,origin:fields.position,headingDegrees:270});
  assert.equal(next.bulletId,0x20000000);
});

test('the relay can deliver a launch after the receiver sees departure until the sender leaves its run',()=>{
  const relay=new RoomMatchRelay();
  const players=[{slot:0,host:true},{slot:1,host:false}];
  const makePeer=(slot,run)=>{
    const game=new GameConnection(),inbox=[];
    game.room={number:601,ownSlot:slot,players:players.map(player=>({...player}))};
    game.sector={run,phase:'playing',playStartedAt:Date.now()-1};
    const peer={game,inbox,socket:{writable:true,write:packet=>inbox.push(packet)}};
    relay.peers.add(peer);
    return peer;
  };
  const sender=makePeer(0,11),survivor=makePeer(1,11),otherRun=makePeer(1,12);
  const departure={commandId:0x272e,payload:Buffer.from([1,0,0,1,0,0x70,0,0,0,0,0,0])};
  const send=id=>{
    const payload=encodeNpcRangedShotPacket({slot:7,npcId:3,bulletType:5,bulletId:id,launchDamage:30});
    relay.routePeerFrame(sender,{opcode:2,payload});
  };
  survivor.game.consume(departure);
  assert.deepEqual(survivor.game.room.players.map(player=>player.slot),[1]);
  send(0x20000000);
  assert.equal(survivor.inbox.length,0);
  send(5);
  assert.equal(survivor.inbox.length,1);
  assert.equal(otherRun.inbox.length,0);
  const [frame]=new WsFrameParser().push(survivor.inbox[0]);
  assert.deepEqual([decodeNativeMatchPacket(frame.payload).slot,decodeNativeMatchPacket(frame.payload).bulletId],[0,5]);
  sender.game.consume(departure);
  send(6);
  assert.equal(survivor.inbox.length,1);
});

test('a late lethal recoil from a departed peer is reported by the surviving NPC owner',()=>{
  const {guestCombat}=makeCombatPair();
  const target=guestCombat.enemies.find(actor=>actor.active&&!actor.isObject);
  const position=[target.x,target.y,target.z];
  const hit=nativeMonsterBulletRecoilPacket({slot:0,targetId:target.id,heading:0,damage:target.hp,
    position,auxiliary:position,parameter:0,playerFrame:0});
  guestCombat.updateRoomPlayers([{slot:1,host:true}]);
  guestCombat.applyMatchPacket(hit);
  guestCombat.applyMatchPacket(hit);
  assert.equal(target.lastHitOwner,0);
  assert.deepEqual(guestCombat.takeKillReports(),[{id:target.id,monster:target.monster,slot:1}]);
});

test('Field-Gun shots track each shooter independently and buffer an impact before spawn',()=>{
  const {hostCombat}=makeCombatPair();
  hostCombat.setRemotePlayers([{slot:1,hp:500},{slot:2,hp:500}]);
  const origin=[0,50,0];
  const impact=nativeFieldGunImpactPacket({ownerSlot:1,attackerSlot:1,bulletId:4,hit:false,endFrame:2});
  hostCombat.applyMatchPacket(impact);
  const spawn=slot=>nativeFieldGunSpawnPacket({slot,origin,rangeAttack:5,direction:0,bulletId:4});
  hostCombat.applyMatchPacket(spawn(2));
  hostCombat.applyMatchPacket(spawn(1));
  hostCombat.applyMatchPacket(spawn(1));
  const [other,hit]=hostCombat.fieldGunProjectiles;
  assert.equal(hostCombat.fieldGunProjectileId,0);
  assert.equal(hostCombat.fieldGunProjectiles.length,2);
  assert.equal(other.state,'flight');
  assert.equal(hit.nativeState,2);
  assert.deepEqual(hit.position,nativeEnemyBulletPosition(origin,hit.direction,hit.speed,2));
  hit.impactAge=1;
  hostCombat.applyMatchPacket(impact);
  assert.equal(hit.impactAge,1);
  hostCombat.fieldGunTargets=()=>assert.fail('peer shots leave contact damage to their shooter');
  hostCombat.hp=0;
  hostCombat.stepFieldGunProjectiles(1/30);
  assert.equal(other.frame,1);
});

test('team recovery ignores earlier damage and applies future damage after the recovery snapshot',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  hostCombat.takeOutboundMatchPackets();
  const hit=damage=>encodeNpcPlayerHitPacket({slot:0,npcId:1,targetSlot:1,damage});
  hostCombat.queueMatchPacket(hit(80));
  const [oldHit]=hostCombat.takeOutboundMatchPackets();
  hostCombat.setRecoveryEpoch(1,()=>{});
  hostCombat.queueMatchPacket(hit(20));
  const [newHit]=hostCombat.takeOutboundMatchPackets();
  assert.equal(decodeNativeMatchPacket(oldHit).recoveryEpoch,0);
  assert.equal(decodeNativeMatchPacket(newHit).recoveryEpoch,1);
  guestCombat.hp=0;
  guestCombat.applyMatchPacket(newHit);
  assert.equal(guestCombat.hp,0);
  guestCombat.setRecoveryEpoch(1,()=>guestCombat.recoverTeam());
  assert.equal(guestCombat.hp,guestCombat.maxHp-20);
  guestCombat.applyMatchPacket(oldHit);
  assert.equal(guestCombat.hp,guestCombat.maxHp-20);
});

test('damage for the second recovery survives the first snapshot and older damage stays discarded',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  hostCombat.takeOutboundMatchPackets();
  const hit=(epoch,damage)=>{
    hostCombat.setRecoveryEpoch(epoch,()=>{});
    hostCombat.queueMatchPacket(encodeNpcPlayerHitPacket({slot:0,npcId:1,targetSlot:1,damage}));
    return hostCombat.takeOutboundMatchPackets()[0];
  };
  const first=hit(1,20),second=hit(2,30);
  guestCombat.hp=0;
  guestCombat.applyMatchPacket(second);
  guestCombat.applyMatchPacket(first);
  guestCombat.setRecoveryEpoch(1,()=>guestCombat.recoverTeam());
  assert.equal(guestCombat.hp,guestCombat.maxHp-20);
  guestCombat.setRecoveryEpoch(2,()=>guestCombat.recoverTeam());
  assert.equal(guestCombat.hp,guestCombat.maxHp-30);
  guestCombat.setRecoveryEpoch(1,()=>assert.fail('an old snapshot must not reapply recovery'));
  guestCombat.applyMatchPacket(first);
  assert.equal(guestCombat.hp,guestCombat.maxHp-30);
  assert.deepEqual(guestCombat.pendingRecoveryDamage,[]);
});

test('Play+0xa8 selects 0x47 on untransformed light hits and Play+0xb0 suppresses bullet recoil', () => {
  assert.equal(nativePlayerHitReactionGroup(0, { passiveA8: true, transformed: false, randomBit: 1 }), 0x47);
  assert.equal(nativePlayerHitReactionGroup(0, { passiveA8: true, transformed: true, randomBit: 1 }), 15);
  assert.equal(nativePlayerBulletRecoilSuppressed({ passiveB0: true, transformed: false }), true);
  assert.equal(nativePlayerBulletRecoilSuppressed({ passiveB0: true, transformed: true }), false);

  const { guestCombat } = makeCombatPair();
  // Guest has Play+a8 (0x3d3014) -> incoming 0x0c42 light hit triggers reaction 0x47 instead of 0x0f.
  guestCombat.applyMatchPacket(encodePlayerHitPacket({
    slot: 0, heading: 2, sourceSlot: 0, targetSlot: 1, position: [120, 0, 0], impactClass: 0, damage: 25,
  }));
  assert.equal(guestCombat.hp, 475);
  assert.equal(guestCombat.playerReaction?.group, 0x47);

  // When transformed, Play+a8 bypass does not apply and regular 15/16 flinch runs.
  guestCombat.playerReaction = null;
  guestCombat.setPlayerForm(true);
  guestCombat.applyMatchPacket(encodeNpcPlayerHitPacket({
    slot: 0, heading: 2, npcId: 1, targetSlot: 1, position: [120, 0, 0], impactClass: 0, damage: 25,
  }));
  assert.ok([15, 16].includes(guestCombat.playerReaction?.group));

  // Play+b0 (0x3d3016) suppresses bullet recoil while taking damage.
  const simB0 = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const b0Char = makePlayerChar({ equipment: (() => { const eq = Array(19).fill(0); eq[11] = 0x3d3016; return eq; })() });
  const b0Combat = new SectorCombat(sector, flatWorld, simB0, b0Char, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 0,
  });
  const proj = { bulletId: 3, shooterId: 1, frame: 5, damage: 30, direction: [1, 0] };
  const prep = b0Combat.prepareMonsterBulletPlayerImpact(proj, b0Combat.playerPose);
  assert.equal(prep.recoilSuppressed, true);
  assert.equal(prep.hit, false);
  assert.equal(decodeNativeMatchPacket(prep.packet).bulletId,0);
  const tracked=b0Combat.prepareMonsterBulletPlayerImpact({...proj,tracked:true},b0Combat.playerPose);
  assert.equal(decodeNativeMatchPacket(tracked.packet).bulletId,3);
  assert.equal(decodeNativeMatchPacket(tracked.packet).tracked,true);
  b0Combat.hitPlayerWithMonsterBullet(proj, { ...b0Combat.playerPose }, prep);
  assert.equal(b0Combat.playerReaction, null);
  assert.equal(b0Combat.hp, 470);
});

test('E2 target-slot filtering and host-authoritative NPC + Field-Gun sync across peers', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const enemy = hostCombat.enemies.find(e => e.active && e.id < 128);
  assert.ok(enemy);
  assert.equal(enemy.ownerSlot, 0);
  assert.equal(guestCombat.enemies.find(e => e.id === enemy.id).ownerSlot, 0);

  // Position Guest (slot 1) closer to enemy than Host (slot 0).
  const guestRemote = hostCombat.remotePlayers.get(1);
  guestRemote.x = enemy.x + 10; guestRemote.y = enemy.y; guestRemote.z = enemy.z;
  hostCombat.player.x = enemy.x + 800; hostCombat.player.z = enemy.z + 800;
  const chosen = hostCombat.selectEnemyPlayerTarget(enemy);
  assert.equal(chosen?.slot, 1);

  // If Guest is dead, E2 target-slot filtering excludes slot 1 and selects Host.
  guestRemote.dead = true;
  guestRemote.hp = 0;
  enemy.definition.combat.detectionRange = 2000;
  const fallback = hostCombat.selectEnemyPlayerTarget(enemy);
  assert.equal(fallback?.slot, 0);
  guestRemote.dead = false;
  guestRemote.hp = 500;

  // Host steps and syncs packets to Guest: Guest receives remote player action & NPC target/action packets without running AI.
  hostCombat.stepPlayer({ right: true }, 1 / 30);
  hostCombat.step(1 / 30);
  const hostPackets = hostCombat.takeOutboundMatchPackets();
  assert.ok(hostPackets.length > 0);
  for (const pkt of hostPackets) guestCombat.applyMatchPacket(pkt);
  const remoteHost = guestCombat.remotePlayers.get(0);
  assert.ok(remoteHost);
  assert.equal(remoteHost.slot, 0);

  // Guest sends Field-Gun / movement action (0x0bc7 -> hostCombat.remotePlayers reflects remote group).
  guestCombat.setPlayerForm(false);
  const fgPacket = encodePlayerActionPacket({ slot: 1, group: 2, direction: 1, position: [120, 0, 0] });
  hostCombat.applyMatchPacket(fgPacket);
  assert.equal(hostCombat.remotePlayers.get(1).group, 2);
});

test('only the credited peer queues a kill report when both clients apply the same lethal hit', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const guestEnemy = guestCombat.enemies.find(e => e.active && e.id < 128);
  const hostEnemy = hostCombat.enemies.find(e => e.id === guestEnemy.id);
  guestCombat.hurtEnemy(guestEnemy, guestEnemy.hp);
  for (const packet of guestCombat.takeOutboundMatchPackets()) hostCombat.applyMatchPacket(packet);
  assert.equal(hostEnemy.hp, 0);
  assert.equal(hostEnemy.lastHitOwner, 1);
  assert.deepEqual(hostCombat.takeKillReports(), []);
  assert.deepEqual(guestCombat.takeKillReports(), [{ id: guestEnemy.id, monster: guestEnemy.monster, slot: 1 }]);

  const next = hostCombat.enemies.find(e => e.active && e.id !== hostEnemy.id);
  const unclaimed = nativeMonsterBulletRecoilPacket({
    slot: -1, targetId: next.id, heading: 0, damage: next.hp,
    position: [next.x, next.y, next.z], auxiliary: [next.x, next.y, next.z], parameter: 0, playerFrame: 0,
  });
  hostCombat.applyMatchPacket(unclaimed);
  guestCombat.applyMatchPacket(unclaimed);
  assert.deepEqual(hostCombat.takeKillReports(), [{ id: next.id, monster: next.monster, slot: 0 }]);
  assert.deepEqual(guestCombat.takeKillReports(), []);
});

test('Sector departure transfers only orphaned NPCs to the lowest occupied slot', () => {
  const { guestCombat } = makeCombatPair();
  guestCombat.setRemotePlayers([{ slot: 0 }, { slot: 4, hp: 240 }]);
  const [orphan, retained] = guestCombat.enemies.filter(enemy => enemy.id < 128);
  retained.ownerSlot = 4;
  orphan.planTarget = 0;
  const survivor = guestCombat.remotePlayers.get(4);
  guestCombat.updateRoomPlayers([{ slot: 4, host: true }, { slot: 1 }]);
  assert.equal(orphan.ownerSlot, 1);
  assert.equal(orphan.planTarget, -1);
  assert.equal(retained.ownerSlot, 4);
  assert.equal(guestCombat.remotePlayers.get(4), survivor);
  assert.equal(guestCombat.remotePlayers.has(0), false);
  guestCombat.rebornEnemy(orphan, orphan.definition);
  assert.equal(orphan.ownerSlot, 1);

  const action = slot => encodeNpcActionPacket({
    slot, npcId: retained.id, group: 2, direction: 0, position: [123, 0, 0],
  });
  guestCombat.applyMatchPacket(action(0));
  assert.notEqual(retained.x, 123);
  guestCombat.applyMatchPacket(action(4));
  assert.equal(retained.x, 123);
});

test('remote pickup effects respect the collector and Rebirth restores downed actors at the item', () => {
  const { hostCombat } = makeCombatPair();
  const guest = hostCombat.remotePlayers.get(1);
  hostCombat.applyRemoteLife([1]);
  hostCombat.applyMatchPacket(encodePlayerActionPacket({
    slot: 1, group: 2, direction: 0, position: [123, 0, 0],
  }));
  assert.equal(guest.dead,true);
  assert.equal(guest.hp,0);
  assert.notEqual(guest.x,123);
  hostCombat.hp=20;
  hostCombat.applyDropPickup(5,undefined,1);
  assert.equal(hostCombat.hp,20);
  assert.equal(guest.hp,0);
  hostCombat.applyDropPickup(6,{x:123,y:32,z:44},0);
  assert.equal(guest.dead,false);
  assert.equal(guest.hp,guest.maxHp);
  assert.equal(guest.group,0);
  assert.deepEqual([guest.x,guest.y,guest.z],[123,32,44]);
  assert.equal(hostCombat.hp,hostCombat.maxHp);
  guest.hp=12;
  hostCombat.hp=20;
  hostCombat.applyDropPickup(5,undefined,1);
  assert.equal(guest.hp,guest.maxHp);
  assert.equal(hostCombat.hp,20);
  hostCombat.applyRemoteLife([1]);
  assert.equal(guest.dead,true);
  assert.equal(guest.hp,0);
});

test('the surviving owner reports a defeat observed before its credited peer departed', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const enemy = hostCombat.enemies.find(actor => actor.active && actor.id < 128);
  hostCombat.hurtEnemy(enemy, enemy.hp);
  for (const packet of hostCombat.takeOutboundMatchPackets()) guestCombat.applyMatchPacket(packet);
  assert.deepEqual(guestCombat.takeKillReports(), []);

  const roster = [{ slot: 1, host: true }];
  guestCombat.updateRoomPlayers(roster);
  assert.equal(guestCombat.multiplayerEnabled, false);
  assert.deepEqual(guestCombat.takeKillReports(), [{ id: enemy.id, monster: enemy.monster, slot: 1 }]);
  guestCombat.updateRoomPlayers(roster);
  assert.deepEqual(guestCombat.takeKillReports(), []);

  const next = guestCombat.enemies.find(actor => actor.active && actor.hp > 0 && actor.id < 128);
  guestCombat.hurtEnemy(next, next.hp);
  assert.deepEqual(guestCombat.takeKillReports(), [{ id: next.id, monster: next.monster, slot: 1 }]);
  guestCombat.restart();
  assert.equal(guestCombat.remotePlayers.size, 0);
});

test('multi-player scoreboard sorting, per-row offsets, and F6 spectator HUD text', () => {
  const raw = Buffer.alloc(0xfa);
  raw[0] = 1;
  raw.writeUInt32LE(5000, 4);
  // Slot 0: 100 pts; Slot 1: 250 pts (boosted -> 375 pts); Slot 2: 180 pts
  raw[0x5e + 1] = 1;
  raw[0x66 + 1] = 1;
  raw[0x6e + 0] = 12; raw[0x6e + 1] = 15; raw[0x6e + 2] = 9;
  raw.writeUInt16LE(100, 0x96 + 0 * 2);
  raw.writeUInt16LE(250, 0x96 + 1 * 2);
  raw.writeUInt16LE(180, 0x96 + 2 * 2);
  raw.writeUInt16LE(12, 0xc6 + 1 * 2);
  raw.writeUInt16LE(300, 0x76 + 1 * 2);

  const rows = decodeSectorResultSlots(raw, [
    { slot: 0, name: 'Host', dead: false },
    { slot: 1, name: 'GuestTop', dead: false },
    { slot: 2, name: 'FallenAlly', dead: true },
  ]);
  assert.deepEqual(rows.map(r => r.slot), [1, 2, 0]);
  assert.equal(rows[0].points, 375);
  assert.equal(rows[0].levelUp, true);
  assert.equal(rows[1].dead, true);

  const row1Glyphs = sectorResultRowNumbers(rows[1], 1);
  assert.ok(row1Glyphs.every(g => g.top === 247 + 30 - Math.trunc(g.height / 2)));

  const sortedTies = sortSectorResultRows([{ slot: 0, points: 50 }, { slot: 1, points: 50 }, { slot: 2, points: 90 }]);
  assert.deepEqual(sortedTies.map(r => r.slot), [2, 1, 0]);

  // F6 spectator HUD owner tracking & <name>'s Screen rect.
  const specAlive = sectorSpectatorHudState({
    localSlot: 0, observedSlot: 0, localDead: false,
    players: [{ slot: 0, name: 'Host' }, { slot: 1, name: 'Guest' }],
  });
  assert.equal(specAlive.spectating, false);
  assert.equal(specAlive.text, '');

  const specDead = sectorSpectatorHudState({
    localSlot: 0, observedSlot: 1, localDead: true,
    players: [{ slot: 0, name: 'Host' }, { slot: 1, name: 'Guest' }],
  });
  assert.equal(specDead.spectating, true);
  assert.equal(specDead.text, "Guest's Screen");
  assert.deepEqual(specDead.rect, SECTOR_SPECTATOR_TEXT_RECT);
  assert.equal(specDead.color, SECTOR_SPECTATOR_COLOR);
});

test('server HTTP + WebSocket match relay routes binary P2P packets and room state events between peers', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `ws://127.0.0.1:${port}/api/client/match-ws`;
  try {
    const createMockGame = (name, roomNumber, ownSlot, players) => {
      const g = new GameConnection();
      Object.assign(g, {
        connected: true, ready: true, clientNumber: ownSlot + 1,
        character: { name, type: 1, level: 10, gigas: 0, revivalPack: 4030101, revivalPackCount: 2 },
        room: { number: roomNumber, map: 0, rule: 2, ownSlot, players: players.map(p => ({ ...p })) },
        send() {},
      });
      return g;
    };
    const players = [{ slot: 0, name: 'Host', host: true, ready: true }, { slot: 1, name: 'Guest', host: false, ready: true }];
    const gHost = createMockGame('Host', 601, 0, players);
    const gGuest = createMockGame('Guest', 601, 1, players);
    const gOtherRoom = createMockGame('Other', 602, 0, [{ slot: 0, name: 'Other', host: true, ready: true }]);

    server.sessions.sessions.set('tok-host', { token: 'tok-host', username: 'u0', touched: Date.now(), game: gHost });
    server.sessions.sessions.set('tok-guest', { token: 'tok-guest', username: 'u1', touched: Date.now(), game: gGuest });
    server.sessions.sessions.set('tok-other', { token: 'tok-other', username: 'u2', touched: Date.now(), game: gOtherRoom });

    const connectWs = token => new Promise((resolve, reject) => {
      const ws = new WebSocket(`${baseUrl}?token=${token}`);
      ws.binaryType = 'arraybuffer';
      const inbox = [];
      ws.addEventListener('message', ev => inbox.push(ev.data));
      ws.addEventListener('open', () => resolve({ ws, inbox }));
      ws.addEventListener('error', reject);
    });

    const hostConn = await connectWs('tok-host');
    const guestConn = await connectWs('tok-guest');
    const otherConn = await connectWs('tok-other');

    // Spoof slot=5 in packet from Host (slot 0); relay must stamp byte 4 = 0 and deliver to Guest only.
    const spoofedAction = encodePlayerActionPacket({ slot: 5, group: 2, direction: 4, position: [7, 0, -9] });
    hostConn.ws.send(spoofedAction);
    await new Promise(r => setTimeout(r, 80));

    const guestBinary = guestConn.inbox.filter(m => m instanceof ArrayBuffer);
    assert.equal(guestBinary.length, 1);
    const received = decodeNativeMatchPacket(new Uint8Array(guestBinary[0]));
    assert.equal(received.slot, 0, 'relay stamps authoritative sender slot');
    assert.equal(received.group, 2);
    assert.equal(otherConn.inbox.filter(m => m instanceof ArrayBuffer).length, 0, 'cross-room isolation');

    // Simulate server TCP push (0x2ef3 + 0x2f24 + 0x2f25 + 0x2f23) on gGuest -> state-event pushed over WS!
    const startPayload = Buffer.alloc(14);
    startPayload[0] = 1;
    startPayload.writeUInt16LE(601, 2);
    startPayload.writeUInt16LE(0, 4);
    startPayload.writeUInt32LE(777, 8);
    gGuest.consume({ commandId: 0x2ef3, payload: startPayload });
    gGuest.emit('frame', { commandId: 0x2ef3, payload: startPayload });
    assert.equal(gGuest.sector.phase, 'loading');
    assert.equal(gGuest.sector.scope, 'multiplayer-sync');

    gGuest.consume({ commandId: 0x2f24, payload: Buffer.from([0xcc]) });
    gGuest.emit('frame', { commandId: 0x2f24, payload: Buffer.from([0xcc]) });
    assert.equal(gGuest.sector.phase, 'playing');

    const dropFrame = Buffer.from([1, 0, 5, 0, 0, 0, 1, 0, 21, 0x12]);
    gGuest.consume({ commandId: 0x2f25, payload: dropFrame });
    assert.equal(gGuest.sector.drops.length, 1);
    assert.equal(gGuest.sector.drops[0].picked, false);

    gGuest.consume({ commandId: 0x2f23, payload: Buffer.from([0, 0, 21, 0x12]) });
    assert.equal(gGuest.sector.drops[0].picked, true);
    assert.equal(gGuest.sector.drops[0].pickedBy, 0);

    await new Promise(r => setTimeout(r, 80));
    const events = guestConn.inbox
      .filter(m => typeof m === 'string')
      .map(m => JSON.parse(m))
      .filter(m => m.type === 'state-event');
    assert.ok(events.some(e => e.commandId === 0x2f24 && e.state.game.sector.phase === 'playing'));

    // Multi-player death puts Guest in 'spectating' while Host is alive, until Revival or Host also dies.
    gGuest.request = async command => {
      if (command === 0x2b6f) return { payload: Buffer.from([1, 0, 1, 0]) };
      throw new Error('should not send 2b3b while teammate alive');
    };
    gGuest.sector.playStartedAt = Date.now() - 5000;
    await gGuest.beginSectorDeath(777);
    assert.deepEqual(gGuest.sector.deadSlots, [1]);
    gGuest.sector.deathReadyAt = Date.now() - 1;
    await gGuest.finishSector(777, 'die');
    assert.equal(gGuest.sector.phase, 'spectating');

    const departure = { commandId: 0x272e, payload: Buffer.from([1, 0, 0, 1, 0, 0x70, 0, 0, 0, 0, 0, 0]) };
    gHost.consume(departure);
    gGuest.consume(departure);
    gGuest.emit('frame', departure);
    await new Promise(r => setTimeout(r, 80));
    const departureEvent = guestConn.inbox.filter(message => typeof message === 'string')
      .map(JSON.parse).find(event => event.commandId === 0x272e);
    assert.deepEqual(departureEvent?.state.game.room.players.map(({ slot, host }) => [slot, host]), [[1, true]]);
    assert.equal(departureEvent.state.game.sector.run, 777);
    assert.equal(departureEvent.state.game.sector.phase, 'dying');
    assert.ok(departureEvent.state.game.sector.deathReadyAt > Date.now());

    const revivalPayload=Buffer.from([1,0,1,0]);
    const revival={commandId:SECTOR_REVIVAL_EVENT,payload:revivalPayload};
    gGuest.consume(revival);
    gGuest.emit('frame',revival);
    await new Promise(r => setTimeout(r, 80));
    const revivalPush=guestConn.inbox.filter(message=>typeof message==='string').map(JSON.parse)
      .find(event=>event.commandId===SECTOR_REVIVAL_EVENT);
    assert.equal(revivalPush?.state.game.sector.phase,'playing');
    assert.deepEqual(revivalPush.state.game.sector.deadSlots,[]);
    assert.deepEqual(revivalPush.state.game.sector.revivedSlots,[1]);

    hostConn.ws.close();
    guestConn.ws.close();
    otherConn.ws.close();
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('match socket reconnects through loading, play, results and room return', async () => {
  const server=await createApp();
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url=`ws://127.0.0.1:${server.address().port}/api/client/match-ws?token=tok-reconnect`;
  const game=new GameConnection();
  const players=[{slot:0,host:true},{slot:1,host:false},{slot:2,host:false}];
  Object.assign(game,{
    connected:true,character:{name:'Guest'},
    room:{number:601,ownSlot:1,players},
    sector:{phase:'loading',run:777,localLoaded:true},
  });
  server.sessions.sessions.set('tok-reconnect',{token:'tok-reconnect',game,touched:Date.now()});
  const cookieToken='a'.repeat(64);
  const otherGame=new GameConnection();
  otherGame.connected=true;
  server.sessions.sessions.set(cookieToken,{token:cookieToken,game:otherGame,touched:Date.now()});
  let upgradeCookie;
  server.on('upgrade',req=>{upgradeCookie=req.headers.cookie;});
  const events=new EventEmitter();
  const wait=event=>once(events,event,{signal:AbortSignal.timeout(3000)});
  const socket=createMatchSocket({
    openSocket:()=>new WebSocket(url,{headers:{Cookie:`bots_session=${cookieToken}`}}),
    onState:(state,welcome)=>events.emit(welcome?'welcome':'state',state),
    onPacket:()=>{},
    onRecovery:message=>events.emit('recovery',message),
    retryMs:20,
  });
  const push=(commandId,payload)=>{
    const frame={commandId,payload};
    game.consume(frame);
    game.emit('frame',frame);
  };
  const dropSocket=()=>[...server.matchRelay.peers][0].socket.destroy();
  try{
    const first=wait('welcome');
    socket.connect();
    const [initial]=await first;
    assert.equal(upgradeCookie,`bots_session=${cookieToken}`);
    assert.equal(initial.game.sector.phase,'loading');
    assert.equal(initial.game.room.players.length,3);

    const loading=wait('welcome');
    dropSocket();
    push(0x272e,Buffer.from([1,0,0,1,0,0x70,0x40,0,0,0,0,0]));
    const [reduced]=await loading;
    assert.deepEqual(reduced.game.room.players.map(({slot,host})=>[slot,host]),[[1,true],[2,false]]);
    assert.equal(reduced.game.sector.phase,'loading');
    assert.equal(reduced.game.sector.localLoaded,true);

    const opening=wait('welcome');
    dropSocket();
    push(0x2f24,Buffer.from([0xcc]));
    const playStartedAt=game.sector.playStartedAt;
    const [opened]=await opening;
    assert.equal(opened.game.sector.run,777);
    assert.equal(opened.game.sector.phase,'playing');
    assert.equal(opened.game.sector.playStartedAt,playStartedAt);
    assert.ok(playStartedAt>Date.now());

    const duringFight=wait('welcome');
    dropSocket();
    game.sector.playStartedAt=Date.now()-1000;
    const noDropDefeat=Buffer.alloc(8);
    noDropDefeat[0]=1;
    noDropDefeat.writeUInt16LE(35,2);
    push(0x2f25,noDropDefeat);
    push(0x2f25,noDropDefeat);
    const [recovered]=await duringFight;
    assert.deepEqual(recovered.game.sector.confirmedKillIds,[35]);
    assert.equal(recovered.game.sector.confirmedKills,1);
    assert.deepEqual(recovered.game.sector.drops,[]);

    const allyGame=new GameConnection();
    Object.assign(allyGame,{connected:true,room:{...game.room,ownSlot:2},sector:{...game.sector}});
    server.sessions.sessions.set('tok-ally',{token:'tok-ally',game:allyGame,touched:Date.now()});
    const ally=new WebSocket(url.replace('tok-reconnect','tok-ally'));
    await once(ally,'open',{signal:AbortSignal.timeout(3000)});
    const battleState=wait('recovery');
    const snapshot={...makeCombatPair().hostCombat.matchRecoverySnapshot(),playerHp:185};
    ally.send(JSON.stringify({type:'sector-recovery',targetSlot:1,run:777,state:snapshot}));
    const [peerState]=await battleState;
    assert.equal(peerState.slot,2);
    assert.equal(peerState.state.playerHp,185);
    ally.close();

    const next=wait('state');
    push(0x272e,Buffer.from([1,0,2,1,0,0x70,0,0,0,0,0,0]));
    const [departed]=await next;
    assert.deepEqual(departed.game.room.players.map(({slot})=>slot),[1]);
    assert.equal(departed.game.sector.playStartedAt,recovered.game.sector.playStartedAt);

    const resultWelcome=wait('welcome');
    dropSocket();
    game.character.gigas=1000;
    push(0x272a,Buffer.from([1,0]));
    const resultPayload=Buffer.alloc(0xfa);
    resultPayload[0]=1;
    resultPayload.writeUInt32LE(1050,4);
    resultPayload.writeUInt16LE(12,0x76+2);
    push(0x2f1f,resultPayload);
    const [result]=await resultWelcome;
    assert.equal(result.game.sector.phase,'result');
    assert.equal(result.game.sector.result.gigas,50);
    assert.equal(result.game.sector.result.totalExp,12);

    const returnedWelcome=wait('welcome');
    dropSocket();
    push(0x2f2a,Buffer.alloc(0));
    const [returned]=await returnedWelcome;
    assert.equal(returned.game.sector,null);
    assert.equal(returned.game.room.number,601);
    assert.equal(returned.game.character.gigas,1050);
    assert.deepEqual(returned.game.room.players.map(({slot,ready})=>[slot,ready]),[[1,true]]);
  }finally{
    socket.disconnect();
    server.matchRelay.close();
    await new Promise(resolve=>server.close(resolve));
  }
});

test('disconnecting cancels a pending match socket reconnect', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const sockets=[];
  const channel=createMatchSocket({
    openSocket:()=>{
      const socket=new EventTarget();
      socket.close=()=>socket.dispatchEvent(new Event('close'));
      sockets.push(socket);
      return socket;
    },
    onState:()=>assert.fail('A closed socket must not apply snapshots'),
    onPacket:()=>{},
  });
  channel.connect();
  sockets[0].close();
  channel.disconnect();
  sockets[0].dispatchEvent(new MessageEvent('message',{data:'{"type":"welcome","state":{}}'}));
  t.mock.timers.tick(1000);
  assert.equal(sockets.length,1);
  assert.equal(channel.send(new Uint8Array(6)),false);
});

test('in-flight and late Field-Gun shots finish visually after shooter departure',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const origin=[0,50,0];
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:0,origin,rangeAttack:5,direction:0,bulletId:1}));
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:0,origin,rangeAttack:5,direction:0,bulletId:2}));
  const [flight,resolved]=guestCombat.fieldGunProjectiles;
  const target=guestCombat.enemies.find(enemy=>enemy.active&&!enemy.isObject&&enemy.id<128);
  Object.assign(target,{model:hs,scale:1,x:0,y:0,z:30,hp:100,group:0});
  guestCombat.takeOutboundMatchPackets();

  guestCombat.updateRoomPlayers([{slot:1,host:true}]);
  guestCombat.fieldGunTargets=()=>assert.fail('departed peer Field-Gun shots must not run collision damage');
  guestCombat.stepFieldGunProjectiles(1/30);
  assert.equal(flight.state,'flight');
  assert.equal(target.hp,100);
  assert.deepEqual(guestCombat.takeOutboundMatchPackets(),[]);

  guestCombat.applyMatchPacket(nativeFieldGunImpactPacket({
    ownerSlot:0,attackerSlot:0,targetId:target.id,bulletId:2,hit:true,endFrame:2,
  }));
  assert.deepEqual([resolved.state,resolved.nativeState,resolved.endFrame],['impact',1,2]);

  guestCombat.applyMatchPacket(nativeFieldGunImpactPacket({
    ownerSlot:0,attackerSlot:0,targetId:target.id,bulletId:3,hit:false,endFrame:2,
  }));
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:0,origin,rangeAttack:5,direction:0,bulletId:3}));
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:0,origin,rangeAttack:5,direction:0,bulletId:3}));
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:0,origin,rangeAttack:5,direction:0,bulletId:4}));
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:0,origin,rangeAttack:5,direction:0}));
  guestCombat.applyMatchPacket(nativeFieldGunSpawnPacket({slot:2,origin,rangeAttack:5,direction:0,bulletId:1}));
  const lateMatches=guestCombat.fieldGunProjectiles.filter(shot=>shot.bulletId>=3);
  assert.deepEqual(lateMatches.map(shot=>[shot.ownerSlot,shot.bulletId,shot.state]),[
    [0,3,'impact'],
    [0,4,'flight'],
  ]);
  assert.equal(lateMatches[0].nativeState,2);
  assert.equal(guestCombat.pendingFieldGunImpacts.size,0);

  guestCombat.applyMatchPacket(nativeMonsterBulletRecoilPacket({
    slot:0,targetId:target.id,heading:0,damage:target.hp,
    position:[target.x,target.y,target.z],auxiliary:[target.x,target.y,target.z],
  }));
  assert.equal(target.hp,0);
  assert.deepEqual(guestCombat.takeKillReports(),[{id:target.id,monster:target.monster,slot:1}]);

  guestCombat.stepFieldGunProjectiles((flight.geometry.groups[0]+20)/30);
  assert.deepEqual(guestCombat.fieldGunProjectiles,[]);

  // Verify outbound impact stamps generation onto the queued copy while keeping shot.impactPacket at 0x15 bytes.
  const geometry=Object.values(hostCombat.fieldGunBullets)[0];
  const localShot={id:'fg-local',bulletId:9,ownerSlot:0,model:'fg_test',origin:[0,50,0],
    direction:[0,0,1],position:[0,50,0],speed:20,geometry,frame:0,age:0,damage:10,heading:0,state:'flight'};
  const localTarget=hostCombat.enemies.find(enemy=>enemy.active&&enemy.id<128);
  localTarget.reborn=2;
  hostCombat.fieldGunTargets=()=>[localTarget];
  hostCombat.hurtEnemy=(enemy)=>enemy;
  hostCombat.takeOutboundMatchPackets();
  hostCombat.fieldGunProjectiles=[localShot];
  hostCombat.stepFieldGunProjectiles(1/30);
  assert.equal(localShot.impactPacket.byteLength,0x15);
  const [stampedImpact]=hostCombat.takeOutboundMatchPackets();
  assert.equal(decodeNativeMatchPacket(stampedImpact).targetGeneration,2);
});

test('the relay scopes Field-Gun spawn and impact packets to the live Sector run and validates attackerSlot',()=>{
  const relay=new RoomMatchRelay();
  const players=[{slot:0,host:true},{slot:1,host:false}];
  const makePeer=(slot,run)=>{
    const game=new GameConnection(),inbox=[];
    game.room={number:601,ownSlot:slot,players:players.map(player=>({...player}))};
    game.sector={run,phase:'playing',playStartedAt:Date.now()-1};
    const peer={game,inbox,socket:{writable:true,write:packet=>inbox.push(packet)}};
    relay.peers.add(peer);
    return peer;
  };
  const sender=makePeer(0,11),survivor=makePeer(1,11),otherRun=makePeer(1,12),loading=makePeer(1,11);
  loading.game.sector.phase='loading';
  const departure={commandId:0x272e,payload:Buffer.from([1,0,0,1,0,0x70,0,0,0,0,0,0])};
  survivor.game.consume(departure);

  relay.routePeerFrame(sender,{opcode:2,payload:nativeFieldGunSpawnPacket({slot:7,bulletType:5,rangeAttack:5,bulletId:1})});
  relay.routePeerFrame(sender,{opcode:2,payload:nativeFieldGunImpactPacket({ownerSlot:7,attackerSlot:7,bulletId:1,applyEnd:true,hit:true,frame:2})});
  relay.routePeerFrame(sender,{opcode:2,payload:nativeFieldGunImpactPacket({ownerSlot:0,attackerSlot:0,bulletId:1,applyEnd:true,hit:true,frame:2})});
  assert.equal(survivor.inbox.length,2);
  assert.equal(otherRun.inbox.length,0);
  assert.equal(loading.inbox.length,0);
  const [f1]=new WsFrameParser().push(survivor.inbox[0]);
  const [f2]=new WsFrameParser().push(survivor.inbox[1]);
  assert.deepEqual([decodeNativeMatchPacket(f1.payload).slot,decodeNativeMatchPacket(f1.payload).bulletId],[0,1]);
  assert.deepEqual([decodeNativeMatchPacket(f2.payload).slot,decodeNativeMatchPacket(f2.payload).attackerSlot],[0,0]);

  sender.game.consume(departure);
  relay.routePeerFrame(sender,{opcode:2,payload:nativeFieldGunSpawnPacket({slot:0,rangeAttack:5,bulletId:2})});
  assert.equal(survivor.inbox.length,2);
});

test('late 0x0bce, 0x0c45, 0x0c3e, and 0x0c43 after departure finish visuals and honor ownership',()=>{
  const {hostCombat,guestCombat}=makeCombatPair(true);
  const [hostNpc,secondNpc]=hostCombat.enemies.filter(actor=>actor.active&&!actor.isObject&&actor.id<128);
  const gNpc1=guestCombat.enemies.find(e=>e.id===hostNpc.id);
  const gNpc2=guestCombat.enemies.find(e=>e.id===secondNpc.id);
  const bulletId=0;
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({
    slot:0,npcId:gNpc1.id,bulletType:5,angleDeg:270,position:[0,50,-60],bulletId,
  }));
  // Slot 0 is confirmedDown before tracked 0x0bce arrives: confirmedDown state is preserved.
  guestCombat.applyRemoteLife([0]);
  const downedHost=guestCombat.remotePlayers.get(0);
  assert.equal(downedHost.confirmedDown,true);
  guestCombat.applyMatchPacket(nativeMonsterBulletImpactPacket({
    slot:0,shooterId:gNpc1.id,bulletId,endFrame:2,hit:false,tracked:true,damage:50,
  }));
  assert.deepEqual([downedHost.hp,downedHost.dead],[0,true]);

  // Bullet 1 fired by slot-0 NPC; slot 0 departs before tracked 0x0bce arrives -> visual still finishes on survivor!
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({
    slot:0,npcId:gNpc1.id,bulletType:5,angleDeg:270,position:[0,50,-60],bulletId:1,
  }));
  const shot1=guestCombat.enemyProjectiles.find(s=>s.bulletId===1);
  assert.equal(shot1.state,'flight');
  guestCombat.updateRoomPlayers([{slot:1,host:true}]);
  guestCombat.applyMatchPacket(nativeMonsterBulletImpactPacket({
    slot:0,shooterId:gNpc1.id,bulletId:1,endFrame:3,hit:true,tracked:true,damage:25,
  }));
  assert.deepEqual([shot1.state,shot1.nativeState,shot1.endFrame],['impact',1,3]);

  // Departed guest mercenary melee (0x0c45) landing lethally on hostile NPC promotes defeat report to surviving NPC owner.
  hostCombat.applyMatchPacket(encodeMercenaryStatePacket(1,true));
  const guestMerc=hostCombat.enemies.find(e=>e.id===129);
  hostNpc.hp=30;
  hostCombat.updateRoomPlayers([{slot:0,host:true}]);
  assert.equal(guestMerc.active,false);
  const lateMercMelee=encodeSectorNpcGenerations(nativeNpcMeleePacket({
    slot:1,source:guestMerc.id,target:hostNpc,reaction:17,heading:0,damage:30,
    auxiliary:[hostNpc.x,hostNpc.y,hostNpc.z],
  }),hostNpc.reborn??0,guestMerc.reborn??0);
  hostCombat.applyMatchPacket(lateMercMelee);
  assert.equal(hostNpc.hp,0);
  assert.deepEqual(hostCombat.takeKillReports(),[{id:hostNpc.id,monster:hostNpc.monster,slot:0}]);

  // Transferred hostile NPC (previously owned by slot 0, departed) hitting surviving guest's mercenary via late 0x0c45.
  guestCombat.receiveMercenaryActivation(1);
  const survivingMerc=guestCombat.enemies.find(e=>e.id===129);
  assert.equal(gNpc2.ownerSlot,1);
  const beforeMercHp=survivingMerc.hp;
  const transferredMelee=encodeSectorNpcGenerations(nativeNpcMeleePacket({
    slot:0,source:gNpc2.id,target:survivingMerc,reaction:17,heading:0,damage:15,
    auxiliary:[survivingMerc.x,survivingMerc.y,survivingMerc.z],
  }),survivingMerc.reborn??0,gNpc2.reborn??0);
  const spoofedMelee=encodeSectorNpcGenerations(nativeNpcMeleePacket({
    slot:3,source:gNpc2.id,target:survivingMerc,reaction:17,heading:0,damage:40,
    auxiliary:[survivingMerc.x,survivingMerc.y,survivingMerc.z],
  }),survivingMerc.reborn??0,gNpc2.reborn??0);
  guestCombat.applyMatchPacket(spoofedMelee);
  assert.equal(survivingMerc.hp,beforeMercHp);
  guestCombat.applyMatchPacket(transferredMelee);
  assert.equal(survivingMerc.hp,beforeMercHp-15);

  // Late 0x0c3e guard pushback from departed slot 0 succeeds on matching generation.
  gNpc2.guardPushback=false;gNpc2.hp=80;
  guestCombat.applyMatchPacket(encodeSectorNpcGenerations(nativeNpcGuardPacket(0,gNpc2,0,[gNpc2.x,gNpc2.y,gNpc2.z]),gNpc2.reborn??0));
  assert.equal(gNpc2.guardPushback,true);

  // 0x0c43 accepts departed slot 0 and -1, rejects unknown slot 5.
  guestCombat.applyMatchPacket(nativeMonsterBulletRecoilPacket({
    slot:5,targetId:gNpc2.id,heading:0,damage:10,position:[gNpc2.x,gNpc2.y,gNpc2.z],auxiliary:[gNpc2.x,gNpc2.y,gNpc2.z],
  }));
  assert.equal(gNpc2.hp,80);
  guestCombat.applyMatchPacket(nativeMonsterBulletRecoilPacket({
    slot:0,targetId:gNpc2.id,heading:0,damage:10,position:[gNpc2.x,gNpc2.y,gNpc2.z],auxiliary:[gNpc2.x,gNpc2.y,gNpc2.z],
  }));
  guestCombat.applyMatchPacket(nativeMonsterBulletRecoilPacket({
    slot:-1,targetId:gNpc2.id,heading:0,damage:10,position:[gNpc2.x,gNpc2.y,gNpc2.z],auxiliary:[gNpc2.x,gNpc2.y,gNpc2.z],
  }));
  assert.equal(gNpc2.hp,60);

  // Early 0x0bce / 0x0c32 buffers for an already-defeated hostile NPC until late 0x0c40 arrives.
  gNpc2.active=false;gNpc2.hp=0;
  guestCombat.applyMatchPacket(nativeMonsterBulletImpactPacket({
    slot:0,shooterId:gNpc2.id,bulletId:9,endFrame:2,hit:false,tracked:true,damage:0,
  }));
  assert.equal(guestCombat.pendingEnemyBulletImpacts.size,1);
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({
    slot:0,npcId:gNpc2.id,bulletType:5,angleDeg:270,position:[0,50,-60],bulletId:9,launchDamage:30,
  }));
  const lateShot=guestCombat.enemyProjectiles.find(s=>s.shooterId===gNpc2.id&&s.bulletId===9);
  assert.deepEqual([lateShot.state,lateShot.endFrame,lateShot.damage],['impact',2,30]);
  assert.equal(guestCombat.pendingEnemyBulletImpacts.size,0);
});

test('non-owner hostile NPC melee hits Guests locally and syncs 0x0c44, 0x0bd6, 0x0c3e, and counter 37',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  hostCombat.remotePlayers.get(1).guardReduction=guestCombat.character.guardReduction;
  const hostNpc=hostCombat.enemies.find(e=>e.active&&!e.isObject&&e.id<128&&e.model.motion.groups[7]?.length);
  const guestNpc=guestCombat.enemies.find(e=>e.id===hostNpc.id);
  const hitFrameOffset=guestNpc.model.motion.frameMetadata
    .slice(guestNpc.model.motion.groups[7].first,guestNpc.model.motion.groups[7].first+guestNpc.model.motion.groups[7].length)
    .findIndex(meta=>meta[0]!==0);
  assert.ok(hitFrameOffset>=0);

  // Align host-owned NPC overlapping Guest locally and drive attack group 7 on Guest without Guest owning the NPC.
  Object.assign(guestNpc,{x:guestCombat.player.x,y:guestCombat.player.y,z:guestCombat.player.z,facing:0});
  assert.equal(guestNpc.ownerSlot,0);
  guestCombat.setRecoveryEpoch(2,()=>{});
  hostCombat.setRecoveryEpoch(2,()=>{});
  guestCombat.setAction(guestNpc,'attack',7);
  guestNpc.frameTime=hitFrameOffset/SETTINGS.updatesPerSecond;
  guestCombat.takeOutboundMatchPackets();
  const guestHpBefore=guestCombat.hp;
  guestCombat.step(1/SETTINGS.updatesPerSecond);
  assert.ok(guestCombat.hp<guestHpBefore);
  const npcHitPkt=guestCombat.takeOutboundMatchPackets().find(b=>decodeNativeMatchPacket(b)?.kind==='npc-player-hit');
  assert.ok(npcHitPkt);
  assert.equal(decodeNativeMatchPacket(npcHitPkt).recoveryEpoch,2);
  hostCombat.applyMatchPacket(npcHitPkt);
  const remoteGuestOnHost=hostCombat.remotePlayers.get(1);
  assert.equal(remoteGuestOnHost.hp,guestCombat.hp);

  // Guarding against a host-owned NPC's melee hit emits epoch-stamped 0x0bd6 guard impact and syncs chip onto Host.
  guestCombat.playerReaction=null;
  guestCombat.player.setGroup(28);
  guestCombat.player.facing=0;
  guestCombat.playerHits.clear();
  Object.assign(guestNpc,{x:guestCombat.player.x,y:guestCombat.player.y,z:guestCombat.player.z-25,facing:Math.PI});
  guestCombat.setAction(guestNpc,'attack',7);
  guestNpc.frameTime=hitFrameOffset/SETTINGS.updatesPerSecond;
  guestCombat.takeOutboundMatchPackets();
  const guardedHpBefore=guestCombat.hp;
  const hostRemoteBefore=remoteGuestOnHost.hp;
  guestCombat.step(1/SETTINGS.updatesPerSecond);
  const guardPkt=guestCombat.takeOutboundMatchPackets().find(b=>decodeNativeMatchPacket(b)?.kind==='player-guard-hit');
  assert.ok(guardPkt);
  assert.equal(decodeNativeMatchPacket(guardPkt).recoveryEpoch,2);
  hostCombat.applyMatchPacket(guardPkt);
  assert.ok(guestCombat.hp<=guardedHpBefore);
  assert.equal(remoteGuestOnHost.hp,guestCombat.hp);
  assert.ok(remoteGuestOnHost.hp<=hostRemoteBefore);

  // Guest striking guarding Host NPC emits 0x0c3e guard pushback (or group-37 counter) and syncs onto Host.
  hostNpc.x=guestNpc.x=0;hostNpc.y=guestNpc.y=0;hostNpc.z=guestNpc.z=0;
  hostNpc.facing=Math.PI;guestNpc.facing=Math.PI;
  guestCombat.player.facing=0;
  hostCombat.setAction(hostNpc,'guard',28);
  guestCombat.setAction(guestNpc,'guard',28);
  guestCombat.player.setGroup(7);
  guestCombat.random=()=>0.99;
  guestCombat.takeOutboundMatchPackets();
  guestCombat.strikeEnemy(guestNpc);
  const pushPkt=guestCombat.takeOutboundMatchPackets().find(b=>decodeNativeMatchPacket(b)?.kind==='npc-guard-pushback');
  assert.ok(pushPkt);
  hostNpc.guardPushback=false;
  hostCombat.applyMatchPacket(pushPkt);
  assert.equal(hostNpc.guardPushback,true);

  // With counter group 37 and winning roll, Guest emits group-37 counter sync accepted while hostNpc is in guard; non-guard arbitrary group is ignored.
  guestNpc.model={...guestNpc.model,motion:{...guestNpc.model.motion,groups:{...guestNpc.model.motion.groups,37:guestNpc.model.motion.groups[7]}}};
  hostNpc.model={...hostNpc.model,motion:{...hostNpc.model.motion,groups:{...hostNpc.model.motion.groups,37:hostNpc.model.motion.groups[7]}}};
  guestNpc.definition={...guestNpc.definition,combat:{...guestNpc.definition.combat,guardCounterChance:100}};
  guestCombat.random=()=>0;
  guestCombat.setAction(guestNpc,'guard',28);
  hostCombat.setAction(hostNpc,'guard',28);
  guestCombat.takeOutboundMatchPackets();
  guestCombat.strikeEnemy(guestNpc);
  const counterPkt=guestCombat.takeOutboundMatchPackets().find(b=>decodeNativeMatchPacket(b)?.kind==='npc-action'&&decodeNativeMatchPacket(b).group===37);
  assert.ok(counterPkt);
  hostCombat.applyMatchPacket(counterPkt);
  assert.equal(hostNpc.group,37);
  hostCombat.applyMatchPacket(encodeNpcActionPacket({slot:1,npcId:hostNpc.id,group:7,direction:0,position:[0,0,0]}));
  assert.equal(hostNpc.group,37);

  // ConfirmedDown protects remote player state from late 0x0c42 / 0x0c44 / 0x0bd6.
  hostCombat.applyRemoteLife([1]);
  assert.deepEqual([remoteGuestOnHost.hp,remoteGuestOnHost.dead],[0,true]);
  hostCombat.applyMatchPacket(encodePlayerHitPacket({slot:1,sourceSlot:1,targetSlot:1,damage:10,targetHp:250,impactClass:1}));
  hostCombat.applyMatchPacket(encodeNpcPlayerHitPacket({slot:1,npcId:hostNpc.id,targetSlot:1,damage:10,impactClass:1}));
  hostCombat.applyMatchPacket(encodePlayerGuardHitPacket({slot:1,attackerSlot:hostNpc.id,targetSlot:1,damage:10}));
  assert.deepEqual([remoteGuestOnHost.hp,remoteGuestOnHost.dead,remoteGuestOnHost.confirmedDown],[0,true,true]);
});

test('relay scopes all Sector combat opcodes to matching live runs while leaving 0x0bc7 and 0x0bb9 unscoped',()=>{
  const relay=new RoomMatchRelay();
  const makePeer=(game,sector)=>{
    const inbox=[];
    const peer={game:{...game,sector},inbox,socket:{writable:true,write:packet=>inbox.push(packet)}};
    relay.peers.add(peer);
    return peer;
  };
  const baseGame={room:{number:601,ownSlot:0,players:[{slot:0},{slot:1}]}};
  const sender=makePeer(baseGame,{run:5,phase:'playing',playStartedAt:Date.now()-1});
  const liveGuest=makePeer({room:{number:601,ownSlot:1,players:baseGame.room.players}},{run:5,phase:'playing',playStartedAt:Date.now()-1});
  const sameGame=makePeer(sender.game.room===undefined?baseGame:baseGame,{run:5,phase:'playing',playStartedAt:Date.now()-1});
  sameGame.game=sender.game;
  const loading=makePeer({room:{number:601,ownSlot:1,players:baseGame.room.players}},{run:5,phase:'loading',playStartedAt:Date.now()-1});
  const countdown=makePeer({room:{number:601,ownSlot:1,players:baseGame.room.players}},{run:5,phase:'playing',playStartedAt:Date.now()+60000});
  const finished=makePeer({room:{number:601,ownSlot:1,players:baseGame.room.players}},{run:5,phase:'result',outcome:'clear',playStartedAt:Date.now()-1});
  const otherRun=makePeer({room:{number:601,ownSlot:1,players:baseGame.room.players}},{run:6,phase:'playing',playStartedAt:Date.now()-1});

  const dummyNpc={id:3,x:0,y:0,z:0,facing:0};
  const validPackets=[
    nativeMonsterBulletImpactPacket({slot:0,shooterId:3,bulletId:1,endFrame:2,hit:true,tracked:true,damage:10}),
    encodePlayerGuardHitPacket({slot:0,attackerSlot:3,targetSlot:0,damage:10}),
    encodePlayerHitPacket({slot:0,sourceSlot:0,targetSlot:1,damage:10}),
    encodePlayerHitPacket({slot:0,sourceSlot:0,targetSlot:0,damage:10}),
    encodeSectorDamageEpoch(encodePlayerHitPacket({slot:0,sourceSlot:0,targetSlot:1,damage:10}),0),
    nativeMonsterBulletRecoilPacket({slot:0,targetId:3,heading:0,damage:10,position:[0,0,0],auxiliary:[0,0,0],parameter:0,playerFrame:0}),
    encodeNpcPlayerHitPacket({slot:0,npcId:3,targetSlot:0,damage:10}),
    encodeNpcNpcHitPacket({slot:0,targetId:3,sourceId:4,damage:10}),
    nativeNpcGuardPacket(0,dummyNpc,0,[0,0,0]),
    encodeNpcActionPacket({slot:0,npcId:3,group:7}),
    encodeMercenaryStatePacket(0,true),
    encodeMercenaryStatePacket(0,false),
  ];
  for(const payload of validPackets)relay.routePeerFrame(sender,{opcode:2,payload});
  assert.equal(liveGuest.inbox.length,validPackets.length);
  for(const isolated of [sameGame,loading,countdown,finished,otherRun])assert.equal(isolated.inbox.length,0);

  // Truncated/malformed Sector combat packet is rejected before delivery.
  for(const badOpcode of [0x0bce,0x0bd6,0x0c3e,0x0c3f,0x0c42,0x0c43,0x0c44,0x0c45]){
    const truncated=Buffer.alloc(6);
    truncated.writeUInt16LE(badOpcode,0);
    relay.routePeerFrame(sender,{opcode:2,payload:truncated});
  }
  relay.routePeerFrame(sender,{opcode:2,payload:encodePlayerHitPacket({slot:0,sourceSlot:1,targetSlot:0,damage:10})});
  relay.routePeerFrame(sender,{opcode:2,payload:Buffer.concat([validPackets[2],Buffer.alloc(1)])});
  assert.equal(liveGuest.inbox.length,validPackets.length);

  // Non-live sender drops Sector-scoped combat opcodes, while 0x0bc7 and 0x0bb9 remain non-sector-scoped.
  const loadingSender=makePeer({room:{number:601,ownSlot:0,players:baseGame.room.players}},{run:5,phase:'loading',playStartedAt:Date.now()-1});
  relay.routePeerFrame(loadingSender,{opcode:2,payload:validPackets[0]});
  assert.equal(liveGuest.inbox.length,validPackets.length);
  relay.routePeerFrame(loadingSender,{opcode:2,payload:encodePlayerLoadedPacket(0)});
  relay.routePeerFrame(loadingSender,{opcode:2,payload:encodePlayerActionPacket({slot:0,group:2})});
  assert.equal(liveGuest.inbox.length,validPackets.length+2);
  assert.equal(loading.inbox.length,2);
});

test('spectator target handoff cycles cleanly and resets when the observed peer dies or leaves',()=>{
  const mk=(slot,name,dead=false)=>({slot,name,dead,hp:dead?0:250});
  // First frame down picks the lowest living teammate and hides own screen on alive/revive.
  assert.equal(resolveSpectatorSlot({
    localSlot:0,observedSlot:0,localDead:true,
    players:[mk(0,'Host',true),mk(1,'AllyA'),mk(2,'AllyB')],
  }),1);

  // Edge-step cycles +1 and -1 with wrap-around; held key (step=0) preserves selection.
  const living3=[mk(0,'Host',true),mk(1,'AllyA'),mk(2,'AllyB')];
  assert.equal(resolveSpectatorSlot({localSlot:0,observedSlot:1,localDead:true,players:living3,step:1}),2);
  assert.equal(resolveSpectatorSlot({localSlot:0,observedSlot:2,localDead:true,players:living3,step:1}),1);
  assert.equal(resolveSpectatorSlot({localSlot:0,observedSlot:1,localDead:true,players:living3,step:-1}),2);
  assert.equal(resolveSpectatorSlot({localSlot:0,observedSlot:2,localDead:true,players:living3,step:0}),2);

  // Watched peer dying retargets next living teammate.
  assert.equal(resolveSpectatorSlot({
    localSlot:0,observedSlot:2,localDead:true,
    players:[mk(0,'Host',true),mk(1,'AllyA'),mk(2,'AllyB',true)],
  }),1);

  // All peers dead retains present slot while peer remains in room, then falls back to localSlot when that peer leaves.
  assert.equal(resolveSpectatorSlot({
    localSlot:0,observedSlot:2,localDead:true,
    players:[mk(0,'Host',true),mk(1,'AllyA',true),mk(2,'AllyB',true)],
  }),2);
  const soloSlot=resolveSpectatorSlot({
    localSlot:0,observedSlot:2,localDead:true,
    players:[mk(0,'Host',true)],
  });
  assert.equal(soloSlot,0);
  const soloHud=sectorSpectatorHudState({
    localSlot:0,observedSlot:soloSlot,localDead:true,players:[mk(0,'Host',true)],
  });
  assert.equal(soloHud.spectating,false);

  // Local revival resets observedSlot to localSlot.
  assert.equal(resolveSpectatorSlot({
    localSlot:0,observedSlot:2,localDead:false,
    players:[mk(0,'Host',false),mk(1,'AllyA'),mk(2,'AllyB')],
  }),0);
});

test('in-flight local Field-Gun shots survive shooter death in matchRecoverySnapshot and restore at current frame',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const origin=[0,50,0];
  const geometry=Object.values(hostCombat.fieldGunBullets)[0];
  const shot={id:'field-gun-7',bulletId:7,bulletType:5,ownerSlot:0,model:'fg_test',origin,
    direction:[0,0,1],position:origin,speed:20,geometry,frame:0,age:0,damage:10,heading:0,state:'flight'};
  hostCombat.fieldGunProjectiles=[shot];
  hostCombat.hp=0;
  hostCombat.stepFieldGunProjectiles(3/30);
  assert.equal(shot.frame,3);
  const snap=hostCombat.matchRecoverySnapshot();
  assert.equal(snap.playerHp,0);
  assert.deepEqual(snap.fieldGunShots,[{bulletId:7,bulletType:5,origin,heading:0,frame:3}]);
  guestCombat.applyMatchRecovery(0,snap);
  const restored=guestCombat.fieldGunProjectiles.find(p=>p.bulletId===7);
  assert.ok(restored);
  assert.equal(restored.frame,3);
  assert.deepEqual(restored.position,nativeEnemyBulletPosition(origin,restored.direction,restored.speed,3));
  guestCombat.applyMatchRecovery(0,snap);
  assert.equal(guestCombat.fieldGunProjectiles.filter(p=>p.bulletId===7).length,1);
});

test('Revival Pack and Rebirth drop recoveries attribute packs per epoch, clear confirmedDown, and broadcast revival poses',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const state={appliedRecoveryEpoch:0,appliedPackEpochs:new Set()};
  hostCombat.character.revivalPack=4030101;
  hostCombat.revivalPackCount=2;
  hostCombat.hp=0;
  hostCombat.deathWindowOpen=true;
  hostCombat.playerHitCounts.set(1,4);
  hostCombat.playerRecentNpcHits.set(1,900);
  hostCombat.deferredRecoveryAction=30;
  hostCombat.takeOutboundMatchPackets();

  // First Revival Pack by slot 0 (epoch 1) consumes one pack, clears local hit/recovery ledgers, and emits a pose.
  let resumed=0;
  applySectorRecoveryState({
    combat:hostCombat,spectating:false,state,onResume:()=>resumed++,
    sector:{phase:'playing',recoveryEpoch:1,recoveryPackSlot:0,revivedSlots:[0],deadSlots:[]},
  });
  assert.equal(resumed,1);
  assert.equal(hostCombat.revivalPackCount,1);
  assert.equal(hostCombat.hp,hostCombat.maxHp);
  assert.equal(hostCombat.playerHitCounts.size,0);
  assert.equal(hostCombat.playerRecentNpcHits.size,0);
  assert.equal(hostCombat.deferredRecoveryAction,null);
  assert.ok(hostCombat.takeOutboundMatchPackets().some(b=>decodeNativeMatchPacket(b)?.kind==='player-action'));

  // Subsequent Rebirth drop (epoch 2, recoveryPackSlot: null) after applyDropPickup(6, pos) preserves position and keeps pack count at 1.
  hostCombat.hp=0;
  hostCombat.applyDropPickup(6,{x:240,y:15,z:-90},1);
  applySectorRecoveryState({
    combat:hostCombat,spectating:false,state,onResume:()=>resumed++,
    sector:{phase:'playing',recoveryEpoch:2,recoveryPackSlot:null,revivedSlots:[0],deadSlots:[]},
  });
  assert.equal(hostCombat.revivalPackCount,1);
  assert.equal(hostCombat.player.x,240);

  // Repeat Revival Pack by slot 0 (epoch 3, recoveryPackSlot: 0) deducts second pack accurately.
  hostCombat.hp=0;
  hostCombat.deathWindowOpen=true;
  applySectorRecoveryState({
    combat:hostCombat,spectating:false,state,onResume:()=>resumed++,
    sector:{phase:'playing',recoveryEpoch:3,recoveryPackSlot:0,revivedSlots:[0],deadSlots:[]},
  });
  assert.equal(hostCombat.revivalPackCount,0);
  assert.equal(resumed,2);

  // applyRemoteLife clears confirmedDown & dead when slot 1 leaves deadSlots.
  const remoteGuest=hostCombat.remotePlayers.get(1);
  remoteGuest.group=22;
  hostCombat.applyRemoteLife([1]);
  assert.deepEqual([remoteGuest.confirmedDown,remoteGuest.dead,remoteGuest.hp],[true,true,0]);
  hostCombat.applyRemoteLife([]);
  assert.deepEqual([remoteGuest.confirmedDown,remoteGuest.dead,remoteGuest.hp,remoteGuest.group],[false,false,remoteGuest.maxHp,0]);

  // Reconnecting / lagging peer recovering from a Rebirth drop snapshot (recoveryPackSlot: null) recovers downed team without spending any pack.
  const guestState={appliedRecoveryEpoch:0,appliedPackEpochs:new Set()};
  guestCombat.hp=0;
  guestCombat.deathWindowOpen=true;
  guestCombat.revivalPackCount=2;
  applySectorRecoveryState({
    combat:guestCombat,spectating:false,state:guestState,
    sector:{phase:'playing',recoveryEpoch:2,recoveryPackSlot:null,revivedSlots:[0],deadSlots:[]},
  });
  assert.equal(guestCombat.hp,guestCombat.maxHp);
  assert.equal(guestCombat.revivalPackCount,2);
});

test('non-owner hostile NPCs decay positionCorrection, slide guard 28 / brake 3 / attack 14, and advance moving jumps',()=>{
  const {guestCombat}=makeCombatPair();
  const enemy=guestCombat.enemies.find(e=>e.active&&e.id<128);
  assert.ok(enemy);
  enemy.ownerSlot=0;
  enemy.facing=0;
  enemy.x=100;enemy.y=0;enemy.z=200;

  // 20-tick positionCorrection decay on non-owner NPCs (0x616070).
  enemy.positionCorrection=[10,0,0];
  enemy.positionCorrectionFrame=0;
  for(let i=0;i<19;i++)guestCombat.step(1/30,{});
  assert.ok(enemy.positionCorrection);
  guestCombat.step(1/30,{});
  assert.equal(enemy.positionCorrection,null);

  // Guard 28 pushback slide (0x5fd0c0 + 0x0c3e) clears on group 29 release.
  const zBeforeGuard=enemy.z;
  guestCombat.applyMatchPacket(encodeNpcActionPacket({slot:0,npcId:enemy.id,group:28,direction:0,position:[enemy.x,enemy.y,zBeforeGuard],actionSerial:2}));
  guestCombat.applyMatchPacket(encodeNpcActionPacket({slot:0,opcode:0x0c3e,npcId:enemy.id,direction:0,position:[enemy.x,enemy.y,zBeforeGuard],actionSerial:3}));
  assert.equal(enemy.group,28);
  assert.equal(enemy.guardPushback,true);
  for(let i=0;i<6;i++)guestCombat.step(1/30,{});
  assert.notEqual(enemy.z,zBeforeGuard);
  guestCombat.applyMatchPacket(encodeNpcActionPacket({slot:0,npcId:enemy.id,group:29,direction:0,position:[enemy.x,enemy.y,enemy.z],actionSerial:4}));
  assert.equal(enemy.guardPushback,false);

  // Group 3 brake and Group 14 running attack map to native states and slide without obstacle/AI steering.
  guestCombat.applyMatchPacket(encodeNpcActionPacket({slot:0,npcId:enemy.id,group:3,direction:0,position:[100,0,200],actionSerial:5}));
  assert.equal(enemy.state,'brake');
  guestCombat.step(1/30,{});
  assert.notEqual(enemy.z,200);

  if(enemy.model.motion.groups[14]?.length){
    enemy.x=100;enemy.z=200;
    guestCombat.applyMatchPacket(encodeNpcActionPacket({slot:0,npcId:enemy.id,group:14,direction:0,position:[100,0,200],actionSerial:6}));
    assert.equal(enemy.state,'attack');
    for(let i=0;i<6;i++)guestCombat.step(1/30,{});
    assert.notEqual(enemy.z,200);
  }

  // Group 12 maps to air-attack and 0x0c29 moving jump (selector 1 -> group 5) advances along facing.
  guestCombat.applyMatchPacket(encodeNpcActionPacket({slot:0,npcId:enemy.id,group:12,direction:0,position:[100,0,200],actionSerial:7}));
  assert.equal(enemy.state,'air-attack');

  if(enemy.model.motion.groups[5]?.length){
    enemy.x=100;enemy.y=0;enemy.z=200;
    guestCombat.applyMatchPacket(encodeNpcJumpPacket({slot:0,npcId:enemy.id,selector:1,direction:0,position:[100,0,200],attackFrame:99,actionSerial:8}));
    assert.equal(enemy.state,'jump');
    assert.equal(enemy.flight?.group,5);
    guestCombat.step(1/30,{});
    assert.notEqual(enemy.z,200);
  }
});

test('0x491930 player pose broadcast parity, 0x0bc6/0x0bd5/0x0bd7 codecs, and remote clip progression',()=>{
  // Codec verification against 0x491930 / 0x583850 tables.
  for(const [group,selector] of [[7,0],[8,1],[9,2],[10,3]]){
    assert.equal(nativePlayerActionOpcode(group),0x0bc6);
    const pkt=encodePlayerActionPacket({slot:1,group,direction:2,position:[1,2,3],velocity:[4,5,6],actionSerial:99});
    const dec=decodeNativeMatchPacket(pkt);
    assert.equal(dec.kind,'player-action');
    assert.equal(dec.selector,selector);
    assert.equal(dec.group,group);
  }
  assert.equal(nativePlayerActionOpcode(29),0x0bd5);
  const guardRel=encodePlayerActionPacket({slot:1,group:29,direction:3,position:[10,0,20],velocity:[0,0,0],actionSerial:12});
  assert.equal(guardRel.byteLength,0x23);
  const guardRelDec=decodeNativeMatchPacket(guardRel);
  assert.deepEqual([guardRelDec.opcode,guardRelDec.kind,guardRelDec.group],[0x0bd5,'player-action',29]);

  assert.equal(nativePlayerActionOpcode(30),0x0bd7);
  const rec30=encodePlayerActionPacket({slot:1,group:30,targetSlot:1,direction:5,position:[7,0,8],velocity:[1,2,3],actionSerial:44});
  assert.equal(rec30.byteLength,0x25);
  const rec30Dec=decodeNativeMatchPacket(rec30);
  assert.deepEqual([rec30Dec.opcode,rec30Dec.kind,rec30Dec.group,rec30Dec.targetSlot,rec30Dec.actionSerial],[0x0bd7,'player-action',30,1,44]);
  const legacyReset=new Uint8Array(8);
  new DataView(legacyReset.buffer).setUint16(0,0x0bd7,true);
  legacyReset[4]=1;
  new DataView(legacyReset.buffer).setUint16(6,2,true);
  assert.deepEqual(decodeNativeMatchPacket(legacyReset),{opcode:0x0bd7,kind:'stun-reset',slot:1,targetSlot:2});

  for(const nonBroadcast of [17,20,21,22,24,28,31,79])assert.equal(isNativeBroadcastPlayerGroup(nonBroadcast),false);
  for(const broadcast of [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,27,29,30,33,36,68,70,75,76])assert.equal(isNativeBroadcastPlayerGroup(broadcast),true);

  const {hostCombat,guestCombat}=makeCombatPair();
  // Local pose suppression for guard hold 28 and reactions 17..21, with immediate emits for 27, 29, 30.
  hostCombat.takeOutboundMatchPackets();
  hostCombat.player.setGroup(27);
  hostCombat.step(1/30,{});
  const enterPackets=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(enterPackets.some(p=>p.opcode===0x0bd4&&p.group===27),true);

  hostCombat.player.setGroup(28);
  for(let i=0;i<6;i++)hostCombat.step(1/30,{});
  const holdPackets=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(holdPackets.some(p=>p.kind==='player-action'),false);

  hostCombat.player.setGroup(29);
  hostCombat.step(1/30,{});
  const relPackets=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(relPackets.some(p=>p.opcode===0x0bd5&&p.group===29),true);

  hostCombat.playerReaction={group:21,frameTime:0,push:[0,0]};
  hostCombat.step(1/30,{});
  const react21Packets=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(react21Packets.some(p=>p.kind==='player-action'),false);

  hostCombat.playerReaction={group:30,frameTime:0,push:[0,0]};
  hostCombat.step(1/30,{});
  const react30Packets=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(react30Packets.some(p=>p.opcode===0x0bd7&&p.group===30),true);
  hostCombat.playerReaction=null;

  // Remote player clip progression: 27 -> 28, 17 -> 20 -> 21 -> 0 (+1.5s protection), and 20 -> 22 when hp<=0.
  const remoteHost=guestCombat.remotePlayers.get(0);
  const clipLen=g=>guestCombat.normalPlayerModel.motion.groups[g].length;
  remoteHost.group=27;remoteHost.frameTime=0;
  for(let i=0;i<clipLen(27);i++)guestCombat.step(1/30,{});
  assert.equal(remoteHost.group,28);

  remoteHost.hp=500;remoteHost.dead=false;
  remoteHost.group=17;remoteHost.frameTime=0;
  for(let i=0;i<clipLen(17);i++)guestCombat.step(1/30,{});
  assert.equal(remoteHost.group,20);
  for(let i=0;i<clipLen(20);i++)guestCombat.step(1/30,{});
  assert.equal(remoteHost.group,21);
  for(let i=0;i<clipLen(21);i++)guestCombat.step(1/30,{});
  assert.equal(remoteHost.group,0);
  assert.ok(remoteHost.protectionUntil>guestCombat.time);

  // Enemy target selection skips recovering remote player while protectionUntil > time, then acquires after 1.5s.
  const probeEnemy=guestCombat.enemies.find(e=>e.active&&e.id<128);
  guestCombat.hp=0;guestCombat.playerReaction={group:22,frameTime:0,push:[0,0]};
  probeEnemy.x=remoteHost.x;probeEnemy.y=remoteHost.y;probeEnemy.z=remoteHost.z;
  assert.equal(guestCombat.selectEnemyPlayerTarget(probeEnemy),null);
  remoteHost.protectionUntil=guestCombat.time-0.01;
  assert.equal(guestCombat.selectEnemyPlayerTarget(probeEnemy)?.slot,0);

  // Only 33 (counter-guard) grants protectionUntil; 68/70 (Transform Charge) do NOT; 0x0bd9 triggers Break-fall 21 -> 0 protection; 20 -> 22 sets dead when hp <= 0; confirmedDown blocks 0x0bdb transform.
  remoteHost.protectionUntil=0;
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:33,direction:0,position:[remoteHost.x,remoteHost.y,remoteHost.z],velocity:[0,0,0],actionSerial:233}));
  assert.ok(remoteHost.protectionUntil>guestCombat.time,'group 33 counter-guard should grant remote protection');
  for(const grp of [68,70]){
    remoteHost.protectionUntil=0;
    guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:grp,direction:0,position:[remoteHost.x,remoteHost.y,remoteHost.z],velocity:[0,0,0],actionSerial:200+grp}));
    assert.equal(remoteHost.protectionUntil,0,`group ${grp} Transform Charge must not grant +0x5e0 protection`);
  }
  remoteHost.protectionUntil=0;remoteHost.group=17;remoteHost.dead=false;remoteHost.hp=500;
  guestCombat.applyMatchPacket(encodePlayerRecoveryLandingPacket(0));
  assert.equal(remoteHost.group,21,'0x0bd9 must transition remote survivor immediately to Break-fall group 21');
  for(let i=0;i<=clipLen(21);i++)guestCombat.step(1/30,{});
  assert.equal(remoteHost.group,0);
  assert.ok(remoteHost.protectionUntil>guestCombat.time,'21 -> 0 after 0x0bd9 arms post-recovery protection');
  remoteHost.hp=0;remoteHost.dead=false;remoteHost.group=20;remoteHost.frameTime=0;
  for(let i=0;i<clipLen(20);i++)guestCombat.step(1/30,{});
  assert.deepEqual([remoteHost.group,remoteHost.dead],[22,true]);

  remoteHost.confirmedDown=true;remoteHost.transformed=false;
  guestCombat.applyMatchPacket(encodePlayerTransformPacket({slot:0,reason:1,modelKey:1}));
  assert.deepEqual([remoteHost.group,remoteHost.transformed],[22,false]);
});

test('remote players sync active skills, guard impacts and counter, and NPC contact cues',()=>{
  // Ordinary remote animation skips contact-only records and passive guard effects.
  const effectId=1;
  const group57=hs.motion.groups[57]?57:7;
  const timeline=new SectorEffectTimeline({
    effects:{[effectId]:{frameCount:10}},
    actors:{hs:{events:[
      {index:0,group:group57,frame:0,effectId,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],flags:[0,0,0],scale:1,linked:false,bone:''},
      {index:1,group:group57,frame:0,effectId,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],flags:[0,1,0],scale:1,linked:false,bone:''},
      {index:2,group:28,frame:0,effectId,matrix:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],flags:[0,0,0],scale:1,linked:false,bone:''},
    ]}},
  });
  const remoteEntry={key:'remote-0',pose:{x:0,y:0,z:0,facing:0,group:group57,frameTime:0},model:hs,stem:'hs',serial:5,active:true};
  timeline.step(1/30,[remoteEntry],0);
  assert.equal(timeline.history.length,1);
  assert.equal(timeline.history[0].group,group57);

  remoteEntry.pose.group=28;remoteEntry.serial=6;
  timeline.step(1/30,[remoteEntry],0);
  assert.equal(timeline.history.length,1);

  const {hostCombat,guestCombat}=makeCombatPair();
  // Active skill 0x0bc6 carries signed PlayUI label sentinel -1 unless an overhead label 0..11 is requested.
  hostCombat.character.activeSkill=4020001;
  hostCombat.player.setGroup(57);
  hostCombat.takeOutboundMatchPackets();
  hostCombat.step(1/30,{});
  const skillPkts=hostCombat.takeOutboundMatchPackets();
  for(const raw of skillPkts)guestCombat.applyMatchPacket(raw);
  const remoteHost=guestCombat.remotePlayers.get(0);
  assert.equal(remoteHost.group,57);
  assert.equal(remoteHost.skillParam,-1);
  assert.equal(guestCombat.events.some(e=>e.type==='remote-label'),false);

  // Explicit 0x0bc6 skillParam 10 (Guard-Crush) emits remote-label on the sender slot.
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:34,direction:0,position:[0,0,0],velocity:[0,0,0],actionSerial:99,skillParam:10}));
  assert.equal(remoteHost.skillParam,10);
  assert.deepEqual(guestCombat.events.filter(e=>e.type==='remote-label').map(e=>[e.slot,e.labelCode]),[[0,10]]);

  // Remote 0x0bd6 guard hit increments guardEffectPulse and fires onGuardSound; group 31 enters 33 with zero chip and 1.5s protection.
  const guardSounds=[];
  guestCombat.onGuardSound=(_model,actor)=>guardSounds.push(actor.slot??actor);
  guestCombat.onPlayerGuardEffect=(model,pose,slot)=>timeline.guardImpact({...remoteEntry,key:'remote-'+slot,model,pose});
  remoteHost.hp=800;remoteHost.group=28;remoteHost.frameTime=0;remoteHost.guardReduction=200;
  guestCombat.applyMatchPacket(encodePlayerGuardHitPacket({slot:0,attackerSlot:9,targetSlot:0,damage:100}));
  assert.equal(remoteHost.hp,720);
  assert.equal(remoteHost.guardEffectPulse,1);
  assert.deepEqual(guardSounds,[0]);
  assert.deepEqual(timeline.history.map(e=>e.group),[group57,28]);

  remoteHost.group=31;remoteHost.transformed=false;remoteHost.protectionUntil=0;
  guestCombat.applyMatchPacket(encodePlayerGuardHitPacket({slot:0,attackerSlot:9,targetSlot:0,damage:100}));
  assert.equal(remoteHost.hp,720);
  assert.equal(remoteHost.group,33);
  assert.ok(remoteHost.protectionUntil>guestCombat.time);
  assert.equal(timeline.history.length,2);

  // Remote 0x0c44 triggers onEnemyMeleeEffect and onMeleeSound for the attacking NPC.
  const hostNpc=guestCombat.enemies.find(e=>e.active&&e.id<128);
  const npcEffects=[],npcSounds=[];
  guestCombat.onEnemyMeleeEffect=enemy=>npcEffects.push(enemy.id);
  guestCombat.onMeleeSound=(_model,actor)=>npcSounds.push(actor.id);
  guestCombat.applyMatchPacket(encodeNpcPlayerHitPacket({slot:0,heading:2,npcId:hostNpc.id,targetSlot:0,position:[10,0,20],impactClass:0,damage:25}));
  assert.deepEqual(npcEffects,[hostNpc.id]);
  assert.deepEqual(npcSounds,[hostNpc.id]);
});

test('remote player heavy hits step BON recoil arc/pushback through 17->20->21->0 and 0x0bce honors passiveB0',()=>{
  const {guestCombat}=makeCombatPair();
  const remoteHost=guestCombat.remotePlayers.get(0);
  remoteHost.hp=900;remoteHost.passiveB0=false;remoteHost.transformed=false;
  const clipLen=g=>guestCombat.normalPlayerModel.motion.groups[g].length;

  // Heavy melee hit (heading=0 -> facing 0, push [0, 1]) moves remote player backward along Z with rising/falling Y arc.
  guestCombat.applyMatchPacket(encodeNpcPlayerHitPacket({slot:0,heading:0,npcId:1,targetSlot:0,position:[100,0,200],impactClass:1,damage:50}));
  assert.equal(remoteHost.group,17);
  assert.equal(remoteHost.facing,0);
  assert.ok(remoteHost.recoil&&remoteHost.push);
  let maxY=remoteHost.y;
  for(let i=0;i<clipLen(17);i++){
    guestCombat.step(1/30,{});
    if(remoteHost.y>maxY)maxY=remoteHost.y;
  }
  assert.ok(maxY>0,'remote recoil rises off ground during clip 17');
  assert.ok(remoteHost.z>200,'remote recoil pushes backward along heading');
  assert.equal(remoteHost.group,20);
  assert.equal(remoteHost.recoil,null);
  assert.equal(remoteHost.push,null);
  for(let i=0;i<clipLen(20)+clipLen(21);i++)guestCombat.step(1/30,{});
  assert.equal(remoteHost.group,0);

  // Subsequent player-action clears active recoil state cleanly.
  guestCombat.applyMatchPacket(encodeNpcPlayerHitPacket({slot:0,heading:2,npcId:1,targetSlot:0,position:[100,0,200],impactClass:1,damage:50}));
  assert.ok(remoteHost.recoil);
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:0,direction:0,position:[105,0,205],velocity:[0,0,0],actionSerial:99}));
  assert.deepEqual([remoteHost.recoil,remoteHost.push],[null,null]);

  // Remote 0x0bce hit=true (state=1) triggers group 17 (or 18 if transformed) unless passiveB0 is active without transform.
  const bce=(bulletId,damage=10)=>nativeMonsterBulletImpactPacket({slot:0,shooterId:1,bulletId,hit:true,evaded:false,damage,heading:4});
  remoteHost.passiveB0=true;remoteHost.transformed=false;remoteHost.group=0;
  guestCombat.applyMatchPacket(bce(11,20));
  assert.equal(remoteHost.hp,780);
  assert.equal(remoteHost.group,0);

  remoteHost.transformed=true;
  guestCombat.applyMatchPacket(bce(12,20));
  assert.equal(remoteHost.hp,760);
  assert.equal(remoteHost.group,18);
  assert.ok(remoteHost.recoil);
});

test('host NPCs broadcast 0x0c29 jumps and surviving guests inherit mid-flight jumps, specials, and recoils cleanly',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  const hostNpc=hostCombat.enemies.find(e=>e.active&&e.id<128&&e.model.motion.groups[5]?.length&&e.model.motion.groups[12]?.length);
  const guestNpc=guestCombat.enemies.find(e=>e.id===hostNpc.id);
  assert.ok(hostNpc&&guestNpc);

  // startJump emits 0x0c29 with selector & attackFrame and initializes flight on guest.
  hostCombat.takeOutboundMatchPackets();
  assert.equal(hostCombat.startJump(hostNpc,200,5,3),true);
  const jumpPkts=hostCombat.takeOutboundMatchPackets();
  assert.equal(jumpPkts.map(decodeNativeMatchPacket).some(p=>p.kind==='npc-jump'&&p.selector===1&&p.attackFrame===3),true);
  for(const raw of jumpPkts)guestCombat.applyMatchPacket(raw);
  assert.equal(guestNpc.state,'jump');
  assert.equal(guestNpc.flight?.group,5);
  assert.equal(guestNpc.flight?.attackAt,3);

  // Obstacle jump emits 0x0c29 with sentinel attackFrame 0xffffffff (-> Infinity).
  hostNpc.pendingObstacleJump={group:5,direction:0,position:[100,0,200],resumeGroup:1,resumeState:'chase',resumePlan:null,fleeing:false};
  hostCombat.applyEnemyObstacleJump(hostNpc);
  const obsPkts=hostCombat.takeOutboundMatchPackets();
  assert.equal(obsPkts.map(decodeNativeMatchPacket).some(p=>p.kind==='npc-jump'&&p.attackFrame===0xffffffff),true);
  for(const raw of obsPkts)guestCombat.applyMatchPacket(raw);
  assert.equal(guestNpc.flight?.attackAt,Infinity);

  // Host departure mid-jump transfers ownership to Guest; Guest lands the jump cleanly and re-emits C36 target.
  guestNpc.lastBroadcastTargetSlot=0;
  guestNpc.flight=null;
  guestNpc.state='jump';guestNpc.group=5;guestNpc.frameTime=0.1;guestNpc.baseY=0;
  guestCombat.updateRoomPlayers([{slot:1,name:'Guest',host:true}]);
  assert.equal(guestNpc.ownerSlot,1);
  assert.equal(guestNpc.lastBroadcastTargetSlot,undefined);
  assert.equal(guestNpc.flight?.group,5);
  const inheritedFlight=guestNpc.flight;
  const jumpLen=guestNpc.model.motion.groups[5].length;
  guestCombat.events.length=0;
  for(let i=0;i<=jumpLen&&guestNpc.flight===inheritedFlight;i++)guestCombat.step(1/30,{});
  assert.notEqual(guestNpc.flight,inheritedFlight);
  assert.equal(guestCombat.events.some(e=>e.type==='enemy-landed'&&e.id===guestNpc.id),true);

  // Mid-recoil (17) and mid-special (31) inheritance initialize recoil & special cooldown stamp cleanly.
  const hostSpecialNpc=guestCombat.enemies.find(e=>e.active&&e.id<128&&e!==guestNpc);
  hostSpecialNpc.ownerSlot=0;hostSpecialNpc.state='hurt';hostSpecialNpc.group=17;hostSpecialNpc.frameTime=0;hostSpecialNpc.recoil=null;hostSpecialNpc.baseY=0;
  const specIdx=[31,32,33,34,35].findIndex(g=>hostNpc.model.motion.groups[g]?.length);
  if(specIdx>=0){
    guestNpc.ownerSlot=0;guestNpc.state='attack';guestNpc.group=31+specIdx;guestNpc.specialReceivedAtMs=[0,0,0,0,0];
  }
  guestCombat.updateRoomPlayers([{slot:1,name:'Guest',host:true}]);
  assert.ok(hostSpecialNpc.recoil);
  const hurtLen=hostSpecialNpc.model.motion.groups[17].length;
  for(let i=0;i<hurtLen;i++)guestCombat.step(1/30,{});
  assert.equal(hostSpecialNpc.group,20);
  if(specIdx>=0)assert.ok(guestNpc.specialReceivedAtMs[specIdx]>0);
});

test('host-owned hostile NPCs keep targeting, chasing, and guarding against living guests when host is dead until all team dies',()=>{
  const {hostCombat}=makeCombatPair();
  const hostNpc=hostCombat.enemies.find(e=>e.active&&e.id<128&&e.model.motion.groups[27]?.length);
  assert.ok(hostNpc);

  // Place dead Host far away and living Guest within detectionRange & guardRange facing the NPC.
  hostCombat.hp=0;
  hostCombat.playerReaction={group:22,frameTime:100,push:[0,0]};
  hostCombat.player.x=-500;hostCombat.player.z=-500;
  const remoteGuest=hostCombat.remotePlayers.get(1);
  remoteGuest.hp=500;remoteGuest.dead=false;
  remoteGuest.x=hostNpc.x;remoteGuest.y=hostNpc.y;remoteGuest.z=hostNpc.z+80;

  hostCombat.takeOutboundMatchPackets();
  hostCombat.step(1/30,{});
  const pkts=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(pkts.some(p=>p.kind==='npc-target'&&p.npcId===hostNpc.id&&p.targetSlot===1),true);
  assert.equal(hostNpc.engaged,true);

  // Living Guest attacking nearby triggers NPC guard facing Guest even though Host is dead.
  remoteGuest.group=7;
  remoteGuest.facing=0; // facing -Z toward hostNpc at z = remoteGuest.z - 10
  remoteGuest.x=hostNpc.x;remoteGuest.z=hostNpc.z+10;
  hostCombat.setAction(hostNpc,'idle',0);
  hostNpc.facing=0; // facing away (-Z); guarding against Guest at +Z turns to ~Math.PI
  hostNpc.guardReactionMs=1000;
  hostNpc.definition.combat.guardChance=100;
  hostNpc.definition.fields[36]='100';
  hostNpc.definition.combat.guardRange=200;
  hostNpc.definition.fields[38]='200';
  hostCombat.step(1/30,{});
  assert.equal(hostNpc.group,27);
  assert.ok(Math.abs(hostNpc.facing-Math.PI)<1e-5);

  // Once Guest also dies (team wipe), Host NPC returns to idle 0.
  remoteGuest.hp=0;remoteGuest.dead=true;
  hostCombat.step(1/30,{});
  assert.equal(hostNpc.group,0);
});

test('0x0c12/0x0c13 peer ping/pong roundtrips at 10 bytes, routes unscoped through relay, and tracks peer RTT',()=>{
  const pingBytes=encodePeerPingPacket({slot:0,timestamp:12345});
  const pongBytes=encodePeerPongPacket({slot:1,timestamp:12345});
  assert.equal(pingBytes.byteLength,0x0a);
  assert.equal(pongBytes.byteLength,0x0a);
  assert.deepEqual(decodeNativeMatchPacket(pingBytes),{opcode:NATIVE_P2P_OPCODE.PEER_PING,kind:'peer-ping',slot:0,timestamp:12345});
  assert.deepEqual(decodeNativeMatchPacket(pongBytes),{opcode:NATIVE_P2P_OPCODE.PEER_PONG,kind:'peer-pong',slot:1,timestamp:12345});

  // Malformed < 10-byte 0x0c12 / 0x0c13 is rejected cleanly.
  assert.equal(decodeNativeMatchPacket(pingBytes.subarray(0,8)),null);

  // RoomMatchRelay routes 0x0c12 unscoped across loading/playing room peers and stamps authoritative sender slot.
  const relay=new RoomMatchRelay({sessions:{}});
  const makePeer=(ownSlot,phase)=>{
    const inbox=[];
    const peer={game:{room:{number:601,ownSlot,players:[{slot:0},{slot:1}]},sector:{run:9,phase,playStartedAt:Date.now()-1}},inbox,socket:{writable:true,write:p=>inbox.push(p)}};
    relay.peers.add(peer);
    return peer;
  };
  const hostPeer=makePeer(0,'loading');
  const guestPeer=makePeer(1,'loading');
  relay.routePeerFrame(hostPeer,{opcode:2,payload:encodePeerPingPacket({slot:6,timestamp:5000})});
  assert.equal(guestPeer.inbox.length,1);
  const relayed=decodeNativeMatchPacket(new WsFrameParser().push(Buffer.concat(guestPeer.inbox))[0].payload);
  assert.deepEqual(relayed,{opcode:0x0c12,kind:'peer-ping',slot:0,timestamp:5000});

  // Combat peer automatically echoes 0x0c13 pong and sender records RTT & lastPongAt.
  const {hostCombat,guestCombat}=makeCombatPair();
  hostCombat.time=1.0;
  guestCombat.takeOutboundMatchPackets();
  const ts=900;
  guestCombat.applyMatchPacket(encodePeerPingPacket({slot:0,timestamp:ts}));
  const replies=guestCombat.takeOutboundMatchPackets();
  assert.equal(replies.length,1);
  const replyDecoded=decodeNativeMatchPacket(replies[0]);
  assert.deepEqual(replyDecoded,{opcode:0x0c13,kind:'peer-pong',slot:1,timestamp:ts});
  hostCombat.applyMatchPacket(replies[0]);
  const remoteGuest=hostCombat.remotePlayers.get(1);
  assert.equal(remoteGuest.rttMs,100);
  assert.equal(remoteGuest.lastPongAt,1000);
});

test('spectating peers continue rebirths, 0x0c38 section catch-up, and final clear until teamDefeated',()=>{
  const {guestCombat}=makeCombatPair();
  const blocks=guestCombat.sector.dungeon.blocks;
  const firstTrigger=blocks[0].trigger;
  const remoteHost=guestCombat.remotePlayers.get(0);
  remoteHost.hp=500;remoteHost.dead=false;

  // Put Guest in defeated/spectating state while Host is alive.
  guestCombat.hp=0;
  guestCombat.playerReaction={group:22,frameTime:100,push:[0,0]};
  assert.equal(guestCombat.dead,true);
  assert.equal(guestCombat.teamDefeated,false);

  // Pending multi-form rebirth still triggers while spectating.
  const rebornNpc=guestCombat.enemies.find(e=>e.active&&e.id<128&&!firstTrigger.includes(e.id))
    ??guestCombat.enemies.find(e=>e.active&&e.id<128);
  rebornNpc.active=false;
  rebornNpc.hp=0;
  rebornNpc.rebirthAt={block:0,time:guestCombat.time-0.01,monster:rebornNpc.definition.id};
  guestCombat.stepRebirths();
  assert.equal(rebornNpc.active,true);
  assert.ok(rebornNpc.hp>0);

  // Peer 0x0c38 section advance + channel-confirmed defeats advance the spectator to section 1.
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,1));
  assert.equal(guestCombat.blockIndex,0);
  guestCombat.confirmNpcDefeats(firstTrigger);
  assert.equal(guestCombat.blockIndex,0);
  guestCombat.confirmNpcDefeats(firstTrigger,{[rebornNpc.id]:rebornNpc.reborn});
  assert.equal(guestCombat.blockIndex,1);

  // Clearing the final block while spectating sets completed & sectorOutcome === 'clear'.
  guestCombat.enterBlock(blocks.length-1);
  for(const id of guestCombat.block.trigger){
    const target=guestCombat.enemies.find(e=>e.id===id);
    if(target){target.active=false;target.hp=0;}
  }
  guestCombat.updateProgression();
  assert.equal(guestCombat.completed,true);
  assert.equal(guestCombat.sectorOutcome,'clear');

  // Once all teammates also die (teamDefeated), progression and rebirths halt.
  guestCombat.completed=false;
  remoteHost.hp=0;remoteHost.dead=true;
  assert.equal(guestCombat.teamDefeated,true);
  rebornNpc.active=false;
  rebornNpc.rebirthAt={block:guestCombat.blockIndex,time:guestCombat.time-0.01,monster:rebornNpc.definition.id};
  guestCombat.stepRebirths();
  assert.equal(rebornNpc.active,false);
  const lastBlock=guestCombat.blockIndex;
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,lastBlock+1));
  assert.equal(guestCombat.blockIndex,lastBlock);
});

test('0x593780 schedules 0x0c12 pings strictly > 1000ms in multiplayer and tracks 10-sample RTT liveness',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  hostCombat.takeOutboundMatchPackets();

  // First 1000ms (20 * 0.05s) stays within the strict > 0x3e8 gate: zero 0x0c12 emitted.
  for(let i=0;i<20;i++)hostCombat.step(0.05,{});
  assert.equal(Math.floor(hostCombat.time*1000+1e-6),NATIVE_PEER_PING_INTERVAL_MS);
  assert.equal(hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).filter(p=>p?.kind==='peer-ping').length,0);

  // Next tick crosses > 1000ms -> emits first 0x0c12 with timestamp 1050.
  hostCombat.step(0.05,{});
  const firstPings=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).filter(p=>p?.kind==='peer-ping');
  assert.equal(firstPings.length,1);
  assert.equal(firstPings[0].timestamp,1050);

  // Exact +1000ms (2050ms) does not fire; next tick (2100ms) fires second 0x0c12.
  for(let i=0;i<20;i++)hostCombat.step(0.05,{});
  assert.equal(hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).filter(p=>p?.kind==='peer-ping').length,0);
  hostCombat.step(0.05,{});
  const secondPings=hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).filter(p=>p?.kind==='peer-ping');
  assert.equal(secondPings.length,1);
  assert.equal(secondPings[0].timestamp,2100);

  // Solo mode never emits 0x0c12.
  const soloSim=new SectorSimulation(flatWorld,{spawn:[0,0,0],speed:1000,motion:hs.motion});
  const soloCombat=new SectorCombat(sector,flatWorld,soloSim,makePlayerChar(),hs,enemyFiles,{transformGaugeContract:labelContract.mainHud.transformGauge,remotePlayers:[]});
  for(let i=0;i<30;i++)soloCombat.step(0.05,{});
  assert.equal(soloCombat.takeOutboundMatchPackets().length,0);

  // Liveness stays false during the 15000ms grace period even with invalid RTT samples.
  const remoteGuest=hostCombat.remotePlayers.get(1);
  assert.equal(remoteGuest.rttSamples.length,NATIVE_PEER_RTT_WINDOW);
  assert.equal(nativePeerLinkStale(remoteGuest,NATIVE_PEER_LIVENESS_GRACE_MS,0),false);
  assert.equal(nativePeerLinkStale(remoteGuest,NATIVE_PEER_LIVENESS_GRACE_MS+1,0),true);

  // Six healthy <= 2000ms pongs clear linkStale; >= 5 missing/slow (> 2000ms) or > 100000ms silence mark stale.
  hostCombat.time=20.0;
  for(let i=0;i<6;i++){
    hostCombat.applyMatchPacket(encodePeerPongPacket({slot:1,timestamp:19950+i}));
  }
  assert.equal(remoteGuest.rttSamples.filter(s=>s.valid).length,6);
  assert.equal(remoteGuest.linkStale,false);
  assert.equal(nativePeerLinkStale(remoteGuest,20000,0),false);

  // Once healthy samples leave the front, pushing 5 slow (> 2000ms) samples hits the >= 5 bad limit.
  for(let i=0;i<5;i++)hostCombat.applyMatchPacket(encodePeerPongPacket({slot:1,timestamp:20000-(NATIVE_PEER_RTT_BAD_MS+1)}));
  assert.equal(remoteGuest.linkStale,true);

  // Ten healthy samples, then > 100000ms silence -> stale.
  guestCombat.takeOutboundMatchPackets();
  for(let i=0;i<10;i++)hostCombat.applyMatchPacket(encodePeerPongPacket({slot:1,timestamp:19990}));
  assert.equal(remoteGuest.linkStale,false);
  assert.equal(nativePeerLinkStale(remoteGuest,20000+NATIVE_PEER_SILENCE_MS,0),false);
  assert.equal(nativePeerLinkStale(remoteGuest,20000+NATIVE_PEER_SILENCE_MS+1,0),true);
});

test('0x0bc6 -1 sentinel, 0x490b20 jump->air frame carry / arg4Nz reset, and 0x444ae0/0x444bf0 remote PlayUI labels',()=>{
  // encodePlayerActionPacket defaults skillParam to -1 (0xffffffff on wire) and decodes signed int32 -1.
  const attackPkt=encodePlayerActionPacket({slot:0,group:7,direction:0,position:[0,0,0],velocity:[0,0,0],actionSerial:1});
  assert.equal(new DataView(attackPkt.buffer).getInt32(0x2a,true),-1);
  assert.equal(decodeNativeMatchPacket(attackPkt).skillParam,-1);

  const {guestCombat}=makeCombatPair();
  const remoteHost=guestCombat.remotePlayers.get(0);

  // 0x490b20 preserves remote.frameTime on jump -> air-attack transitions (4->11, 5->12, 6->13, 76->13).
  for(const [jumpGroup,airGroup] of [[4,11],[5,12],[6,13],[76,13]]){
    remoteHost.group=jumpGroup;
    remoteHost.frameTime=0.25;
    remoteHost.actionSerial=5;
    guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:airGroup,direction:0,position:[0,0,0],velocity:[0,0,0],actionSerial:6,arg4Nz:true}));
    assert.equal(remoteHost.group,airGroup);
    assert.equal(remoteHost.frameTime,0.25);
  }

  // arg4Nz: true forces remote.frameTime = 0 even when group and actionSerial match; false leaves it intact.
  remoteHost.group=7;remoteHost.frameTime=0.3;remoteHost.actionSerial=10;
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:7,direction:0,position:[0,0,0],velocity:[0,0,0],actionSerial:10,arg4Nz:false}));
  assert.equal(remoteHost.frameTime,0.3);
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:7,direction:0,position:[0,0,0],velocity:[0,0,0],actionSerial:10,arg4Nz:true}));
  assert.equal(remoteHost.frameTime,0);

  // Remote PlayUI labels: 0x0bc6 (0..11), 0x0bd6 counter-guard (31->33 => 2), 0x0bdb alt transform (9), and remote drop pickups.
  guestCombat.applyMatchPacket(encodePlayerActionPacket({slot:0,group:35,direction:0,position:[0,0,0],velocity:[0,0,0],actionSerial:11,skillParam:3}));
  remoteHost.group=31;remoteHost.transformed=false;
  guestCombat.applyMatchPacket(encodePlayerGuardHitPacket({slot:0,attackerSlot:9,targetSlot:0,damage:50}));
  guestCombat.applyMatchPacket(encodePlayerTransformPacket({slot:0,reason:3,modelKey:1}));
  remoteHost.hp=100;remoteHost.dead=false;
  guestCombat.applyDropPickup(5,undefined,0);
  guestCombat.applyDropPickup(9,undefined,0);
  guestCombat.applyDropPickup(10,undefined,0);
  guestCombat.applyDropPickup(1,undefined,0);
  guestCombat.applyDropPickup(6,{x:5,y:0,z:5},0);
  assert.equal(guestCombat.fieldGun?.ammo??null,null);

  const timeline=new CombatLabelTimeline(labelContract);
  const active=new Set([0,1]);
  timeline.step(guestCombat.events,true,active);
  assert.deepEqual(
    timeline.instances.map(inst=>[inst.slot,inst.code]),
    [[0,3],[0,2],[0,9],[0,4],[0,0],[0,8],[0,1],[0,7]]
  );

  // 0x444bf0 removes a departed peer's active overhead labels immediately, while 45 ticks expire local/active ones.
  for(let t=0;t<10;t++)timeline.step([],true,active);
  assert.equal(timeline.instances.length,8);
  timeline.step([{eventId:999999,type:'player-evade'}],true,new Set([1]));
  assert.deepEqual(timeline.instances.map(inst=>[inst.slot,inst.code]),[[undefined,5]]);
  assert.equal(timeline.instances[0].frame,0);
});

test('0x592ad0 (0x2b4a) RequestGameNetSysState wire codec and one-shot peer-link-stale event', () => {
  assert.equal(SECTOR_NET_SYS_STATE_COMMAND, 0x2b4a);
  const wire = sectorNetSysState(0x1234, 3, 0x00ab4567, 0x0089);
  assert.equal(wire.length, 8);
  assert.equal(wire.readUInt16LE(0), 0x1234);
  assert.equal(wire.readUInt16LE(2), 3);
  assert.equal(wire.readUInt16LE(4), 0x4567);
  assert.equal(wire.readUInt16LE(6), 0x0089);

  const sim=new SectorSimulation(flatWorld,{spawn:[0,0,0],speed:1000,motion:hs.motion});
  const combat=new SectorCombat(sector,flatWorld,sim,makePlayerChar(),hs,enemyFiles,{
    transformGaugeContract:labelContract.mainHud.transformGauge,
    localPlayerSlot:0,
    remotePlayers:[
      {slot:1,type:1,level:10,x:0,y:0,z:0,hp:1000,lastPongAt:0},
      {slot:2,type:1,level:10,x:10,y:0,z:0,hp:1000,lastPongAt:0},
    ],
  });
  combat.time=10;
  combat.step(0.05);
  assert.equal(combat.allRemoteLinksStale,false);
  assert.equal(combat.events.some(event=>event.type==='peer-link-stale'),false);

  // One fresh peer prevents reporting even after the 15s grace period.
  const remote1=combat.remotePlayers.get(1);
  const remote2=combat.remotePlayers.get(2);
  remote1.lastPongAt=0x00024567;
  remote2.lastPongAt=16050;
  for(let i=0;i<NATIVE_PEER_RTT_WINDOW;i++)remote2.rttSamples[i]={valid:true,rttMs:40};
  combat.time=16;
  combat.step(0.05);
  assert.equal(remote1.linkStale,true);
  assert.equal(remote2.linkStale,false);
  assert.equal(combat.allRemoteLinksStale,false);
  assert.equal(combat.events.some(event=>event.type==='peer-link-stale'),false);

  // When all peers go stale past 15s grace, SectorCombat emits peer-link-stale once.
  for(let i=0;i<NATIVE_PEER_RTT_WINDOW;i++)remote2.rttSamples[i]={valid:true,rttMs:NATIVE_PEER_RTT_BAD_MS+100};
  combat.time=17;
  combat.step(0.05);
  assert.equal(combat.allRemoteLinksStale,true);
  const staleEvents=combat.events.filter(event=>event.type==='peer-link-stale');
  assert.equal(staleEvents.length,1);
  assert.equal(staleEvents[0].reason,3);
  assert.equal(staleEvents[0].peerSlot,1);
  assert.equal(staleEvents[0].peerLastPongAt,0x00024567);
  assert.equal(staleEvents[0].peerLastPongLow16,0x4567);

  // One-shot guard (DAT_00b17dc8): later ticks do not re-emit peer-link-stale.
  combat.events.length=0;
  combat.time=18;
  combat.step(0.05);
  assert.equal(combat.events.filter(event=>event.type==='peer-link-stale').length,0);
});

test('0x491930 (0x0bcb) 39-byte transformation lifecycle codec, preview broadcast, and remote state machine', () => {
  // Codec round-trip across reasons 0..5, alternateModel, specialMode, and legacy 0x0bdb compatibility.
  for (const [reason, alternateModel, specialMode] of [[0, false, false], [1, false, false], [2, false, false], [3, true, false], [4, false, false], [5, false, true]]) {
    const raw = encodePlayerTransformLifecyclePacket({
      slot: 1, direction: 5, position: [12, 3, -8], velocity: [1, 0, -2],
      actionSerial: 42 + reason, reason, alternateModel, specialMode,
    });
    assert.equal(raw.byteLength, 0x27);
    const dec = decodeNativeMatchPacket(raw);
    assert.equal(dec.opcode, 0x0bcb);
    assert.equal(dec.kind, 'player-transform-lifecycle');
    assert.equal(dec.slot, 1);
    assert.equal(dec.group, 23);
    assert.equal(dec.direction, 5);
    assert.equal(dec.actionSerial, 42 + reason);
    assert.equal(dec.reason, reason);
    assert.equal(dec.alternateModel, alternateModel);
    assert.equal(dec.specialMode, specialMode);
  }
  const legacyDec = decodeNativeMatchPacket(encodePlayerTransformPacket({ slot: 1, reason: 3, modelKey: 1 }));
  assert.equal(legacyDec.kind, 'player-transform');

  // Solo preview never broadcasts 0x0bcb; multiplayer SectorTransformPreview broadcasts 0x0bcb on receive().
  const transModels = new Map([['hs_trans_000', hsTransformed], ['spt_char000', hsTransformed]]);
  const transChar = sectorTransformCharacter(makePlayerChar({
    preparationSpeed: 0,
    alternateChance: 500,
    transDefense: 0,
    transBotAttack: 1000,
    activeSkill: 0,
  }), { equipment: Array(19).fill(0) }, transformRules, { catalogue: transModels });
  const soloSim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const soloCombat = new SectorCombat(sector, flatWorld, soloSim, transChar, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    transformedModels: transModels,
    transformPreview: true,
    remotePlayers: [],
  });
  soloCombat.transformPreview.receive(1, 1000, 0);
  assert.equal(soloCombat.takeOutboundMatchPackets().length, 0);

  const mpHostSim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const mpHostCombat = new SectorCombat(sector, flatWorld, mpHostSim, transChar, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    transformedModels: transModels,
    transformPreview: true,
    localPlayerSlot: 0,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'GuestBot', type: 1, level: 10, hp: 500, x: 120, y: 0, z: 0 }],
  });
  mpHostCombat.takeOutboundMatchPackets();
  mpHostCombat.transformPreview.receive(2, 1000, 0);
  mpHostCombat.transformPreview.receive(3, 1500, 1);
  mpHostCombat.transformPreview.receive(4, 2000, 0);
  const previewPackets = mpHostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).filter(p => p?.kind === 'player-transform-lifecycle');
  assert.equal(previewPackets.length, 3);
  assert.deepEqual(
    previewPackets.map(p => [p.reason, p.alternateModel, p.specialMode]),
    [[2, false, false], [3, true, false], [4, false, false]],
  );

  const { guestCombat } = makeCombatPair();

  // Remote state machine: reason 1 -> 32 -> 0, reason 2 -> pending, reason 0 -> clear.
  const remoteHost = guestCombat.remotePlayers.get(0);
  guestCombat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 1, actionSerial: 10 }));
  assert.equal(remoteHost.group, 32);
  assert.equal(remoteHost.transformPending, false);
  const clip32Ticks = Math.max(1, hs.motion.groups[32]?.length ?? 1);
  for (let i = 0; i <= clip32Ticks; i++) guestCombat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(remoteHost.group, 0);

  guestCombat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 2, actionSerial: 11 }));
  assert.equal(remoteHost.transformPending, true);
  guestCombat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 0, actionSerial: 12 }));
  assert.equal(remoteHost.transformPending, false);

  // Reason 3 (alternateModel: true): enters group 23, emits label 9, grants 1.5s protection, then flips transformed at 23 -> 24.
  guestCombat.events.length = 0;
  guestCombat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 3, alternateModel: true, actionSerial: 13 }));
  assert.equal(remoteHost.group, 23);
  assert.equal(remoteHost.transformed, false);
  assert.equal(remoteHost.alternateModel, true);
  assert.ok(remoteHost.protectionUntil >= guestCombat.time + 1.49);
  assert.equal(guestCombat.events.some(e => e.type === 'remote-label' && e.slot === 0 && e.labelCode === 9), true);
  const clip23NormalTicks = hs.motion.groups[23].length;
  for (let i = 0; i <= clip23NormalTicks && remoteHost.group === 23; i++) guestCombat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(remoteHost.group, 24);
  assert.equal(remoteHost.transformed, true);
  assert.equal(remoteHost.alternateModel, true);

  // Reason 4: enters group 23 on transformed clip, then clears transformed/alternateModel at 23 -> 24 -> 0.
  guestCombat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 4, actionSerial: 14 }));
  assert.equal(remoteHost.group, 23);
  assert.equal(remoteHost.transformed, true);
  const clip23TransTicks = hsTransformed.motion.groups[23].length;
  for (let i = 0; i <= clip23TransTicks && remoteHost.group === 23; i++) guestCombat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(remoteHost.group, 24);
  assert.equal(remoteHost.transformed, false);
  assert.equal(remoteHost.alternateModel, false);

  // Reason 5: forces normal specialMode entry at 23 -> flips transformed at 23 -> 24.
  guestCombat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 5, actionSerial: 15 }));
  assert.equal(remoteHost.group, 23);
  assert.equal(remoteHost.specialMode, true);
  assert.equal(remoteHost.alternateModel, false);
  for (let i = 0; i <= clip23NormalTicks && remoteHost.group === 23; i++) guestCombat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(remoteHost.transformed, true);
  assert.equal(remoteHost.specialMode, true);

  // confirmedDown blocks 0x0bcb updates just like 0x0bdb.
  remoteHost.confirmedDown = true;
  guestCombat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 4, actionSerial: 16 }));
  assert.equal(remoteHost.transformed, true);
});

test('remote transform model resolution handles trans-pack/body/alternate descriptors and terminal spectator hide', () => {
  // Equipped trans-pack (equipment[14]) takes priority over both alternateModel and body-tier (equipment[1]).
  const transPackEquip = Array(19).fill(0);
  transPackEquip[1] = 2000100; // partCode 10 -> hs_trans_010
  transPackEquip[14] = 7400100; // partCode 10 -> tpk_010
  const tpPrimary = nativeTransformedModelDescriptor({ botType: 1, equipment: transPackEquip, alternateModel: 0, specialMode: 0 });
  const tpAlt = nativeTransformedModelDescriptor({ botType: 1, equipment: transPackEquip, alternateModel: 1, specialMode: 0 });
  assert.equal(tpPrimary.kind, 'trans-pack');
  assert.equal(tpPrimary.key, 'tpk_010');
  assert.equal(tpPrimary.file, 'transformed--tpk_010.json');
  assert.equal(tpAlt.kind, 'trans-pack');
  assert.equal(tpAlt.key, 'tpk_010');

  const bodyOnlyEquip = Array(19).fill(0);
  bodyOnlyEquip[1] = 2000100;
  const bodyPrimary = nativeTransformedModelDescriptor({ botType: 1, equipment: bodyOnlyEquip, alternateModel: 0, specialMode: 0 });
  const bodyAlt = nativeTransformedModelDescriptor({ botType: 1, equipment: bodyOnlyEquip, alternateModel: 1, specialMode: 0 });
  assert.equal(bodyPrimary.kind, 'body');
  assert.equal(bodyPrimary.key, 'hs_trans_010');
  assert.equal(bodyPrimary.file, 'transformed--hs_trans_010.json');
  assert.equal(bodyAlt.kind, 'alternate');
  assert.equal(bodyAlt.key, 'spt_char000');

  const normalModel = { tag: 'normal' };
  const primaryTransModel = { tag: 'primary-trans' };
  const altTransModel = { tag: 'alt-trans' };
  const view = { data: normalModel, transformedData: primaryTransModel, altTransformedBody: { data: altTransModel } };
  assert.equal(resolveRemotePlayerModel(null, { transformed: false }), null);
  assert.equal(resolveRemotePlayerModel(view, { transformed: false, alternateModel: true }), normalModel);
  assert.equal(resolveRemotePlayerModel(view, { transformed: true, alternateModel: false }), primaryTransModel);
  assert.equal(resolveRemotePlayerModel(view, { transformed: true, alternateModel: true }), altTransModel);
  const viewNoAlt = { data: normalModel, transformedData: primaryTransModel, altTransformedBody: null };
  assert.equal(resolveRemotePlayerModel(viewNoAlt, { transformed: true, alternateModel: true }), primaryTransModel);

  // Spectator banner hides once combat.terminalConfirmed becomes true.
  const { guestCombat } = makeCombatPair();
  const sim = guestCombat.player;
  const peers = [{ slot: 0, name: 'HostBot', dead: false }, { slot: 1, name: 'GuestBot', dead: true }];
  guestCombat.hp = 0;
  guestCombat.playerReaction = { group: 22, frameTime: sim.motion.groups[22].length / SETTINGS.updatesPerSecond };
  assert.equal(guestCombat.defeatReady, true);
  assert.equal(guestCombat.terminalConfirmed, false);
  const beforeTerminal = sectorSpectatorHudState({
    localSlot: guestCombat.localPlayerSlot, observedSlot: 0,
    localDead: guestCombat.defeatReady && !guestCombat.terminalConfirmed, players: peers,
  });
  assert.equal(beforeTerminal.spectating, true);
  guestCombat.acknowledgeSectorOutcome();
  assert.equal(guestCombat.terminalConfirmed, true);
  const afterTerminal = sectorSpectatorHudState({
    localSlot: guestCombat.localPlayerSlot, observedSlot: 0,
    localDead: guestCombat.defeatReady && !guestCombat.terminalConfirmed, players: peers,
  });
  assert.equal(afterTerminal.spectating, false);
});

test('Sector spectator HUD shows ui_play_observer2.tga, live allCombatPlayers name, and keypad cam indicator', async () => {
  const { nativeBattleObserverHud, nativeSpectatorCameraHud } = await import('../src/sector-feedback.js');
  const { existsSync } = await import('node:fs');
  const { guestCombat } = makeCombatPair();
  const sim = guestCombat.player;
  guestCombat.hp = 0;
  guestCombat.playerReaction = { group: 22, frameTime: sim.motion.groups[22].length / SETTINGS.updatesPerSecond };

  const allPlayers = guestCombat.allCombatPlayers();
  const observedSlot = resolveSpectatorSlot({
    localSlot: guestCombat.localPlayerSlot,
    observedSlot: guestCombat.localPlayerSlot,
    localDead: guestCombat.defeatReady,
    players: allPlayers,
  });
  assert.equal(observedSlot, 0);

  const spec = sectorSpectatorHudState({
    localSlot: guestCombat.localPlayerSlot,
    observedSlot,
    localDead: guestCombat.defeatReady && !guestCombat.terminalConfirmed,
    players: allPlayers,
  });
  assert.equal(spec.spectating, true);
  assert.equal(spec.text, "HostBot's Screen");

  const observerHud = nativeBattleObserverHud(2, spec.spectating);
  assert.deepEqual(observerHud, { asset: 'ui_play_observer2.tga', rect: [597, 10, 193, 35] });

  const camHud = nativeSpectatorCameraHud(2, spec.spectating, spec.observedSlot);
  assert.deepEqual(camHud, {
    offAsset: 'ui_play_camoff.tga',
    offRect: [715, 57, 73, 52],
    activeAsset: 'ui_play_camon_num1.tga',
    activeRect: [747, 84, 13, 12],
  });
  assert.equal(existsSync(new URL('../assets/ui/gameui--ui_play_camoff.png', import.meta.url)), true);
  for (let n = 1; n <= 8; n++) {
    assert.equal(existsSync(new URL(`../assets/ui/gameui--ui_play_camon_num${n}.png`, import.meta.url)), true);
  }
});

test('host migration and reconnect preserve special cooldowns, blockElapsedMs, transform state, and block rebirths', () => {
  // Backward compatibility: legacy recovery snapshots without new optional fields still validate; bad optional fields fail.
  const baseSnapshot = { epoch: 0, section: 0, playerHp: 500, npcs: [], mercenary: null, enemyShots: [], fieldGunShots: [] };
  assert.equal(isSectorPeerRecovery(baseSnapshot), true);
  assert.equal(isSectorPeerRecovery({ ...baseSnapshot, blockElapsedMs: -1 }), false);
  assert.equal(isSectorPeerRecovery({ ...baseSnapshot, transformed: 'yes' }), false);
  assert.equal(isSectorPeerRecovery({ ...baseSnapshot, rebirths: [{ id: 1, block: 0, monster: 1, remainingSec: 99 }] }), false);

  // Remote 0x0c3f groups 31..35 stamp specialReceivedAtMs on non-owner NPCs so host migration preserves cooldowns.
  const { hostCombat, guestCombat } = makeCombatPair();
  const hostNpc = hostCombat.enemies.find(e => e.active && e.id < 128);
  const guestNpc = guestCombat.enemies.find(e => e.id === hostNpc.id);
  const specIdx = [31, 32, 33, 34, 35].findIndex(g => guestNpc.model.motion.groups[g]?.length);
  assert.ok(specIdx >= 0);
  guestCombat.time = 12.5;
  guestNpc.specialReceivedAtMs.fill(0);
  guestCombat.applyMatchPacket(encodeNpcActionPacket({
    slot: 0, npcId: guestNpc.id, group: 31 + specIdx, direction: 0,
    position: [guestNpc.x, guestNpc.y, guestNpc.z], actionSerial: 91,
  }));
  assert.equal(guestNpc.specialReceivedAtMs[specIdx], 12500);

  // Reconnect advances blockElapsedMs (and bumps blockClockVersion) without rewinding, and restores transform flags.
  const baseVersion = guestCombat.blockClockVersion;
  hostCombat.time = 14.25;
  const snapAhead = hostCombat.matchRecoverySnapshot();
  assert.equal(snapAhead.blockElapsedMs, 14250);
  guestCombat.applyMatchRecovery(0, { ...snapAhead, transformed: true, alternateModel: true });
  assert.equal(guestCombat.blockElapsedMs, 14250);
  assert.equal(guestCombat.blockClockVersion, baseVersion + 1);
  assert.equal(guestCombat.remotePlayers.get(0).transformed, true);
  assert.equal(guestCombat.remotePlayers.get(0).alternateModel, true);

  guestCombat.applyMatchRecovery(0, { ...baseSnapshot, section: 0, blockElapsedMs: 3000 });
  assert.equal(guestCombat.blockElapsedMs, 14250);
  assert.equal(guestCombat.blockClockVersion, baseVersion + 1);

  // Block-rebirth timer continuity using a shallow-cloned sector so shared fixtures stay untouched.
  const rebirthBlock0 = { ...sector.dungeon.blocks[0], rebirth: [hostNpc.id] };
  const rebirthSector = {
    ...sector,
    dungeon: { ...sector.dungeon, blocks: [rebirthBlock0, ...sector.dungeon.blocks.slice(1)] },
  };
  const rHostSim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const rGuestSim = new SectorSimulation(flatWorld, { spawn: [120, 0, 0], speed: 1000, motion: hs.motion });
  const rHost = new SectorCombat(rebirthSector, flatWorld, rHostSim, makePlayerChar({ name: 'HostBot' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    localPlayerSlot: 0, hostSlot: 0, remotePlayers: [{ slot: 1, name: 'GuestBot', type: 1, level: 10, hp: 500, x: 120, y: 0, z: 0 }],
  });
  const rGuest = new SectorCombat(rebirthSector, flatWorld, rGuestSim, makePlayerChar({ name: 'GuestBot' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    localPlayerSlot: 1, hostSlot: 0, remotePlayers: [{ slot: 0, name: 'HostBot', type: 1, level: 10, hp: 500, x: 0, y: 0, z: 0 }],
  });
  const rHostNpc = rHost.enemies.find(e => e.id === hostNpc.id);
  const rGuestNpc = rGuest.enemies.find(e => e.id === hostNpc.id);
  rHostNpc.active = false;
  rHostNpc.hp = 0;
  rHostNpc.rebirthAt = { time: 5.5, block: 0, monster: rHostNpc.monster };
  rHost.time = 3.0;
  rGuestNpc.active = false;
  rGuestNpc.hp = 0;
  rGuestNpc.rebirthAt = null;
  rGuest.confirmNpcDefeats([rGuestNpc.id]);
  rGuest.time = 3.0;

  const rebirthSnap = rHost.matchRecoverySnapshot();
  assert.deepEqual(rebirthSnap.rebirths, [{ id: rHostNpc.id, block: 0, monster: rHostNpc.monster, remainingSec: 2.5 }]);
  rGuest.applyMatchRecovery(0, rebirthSnap);
  assert.deepEqual(rGuestNpc.rebirthAt, { time: 5.5, block: 0, monster: rHostNpc.monster });

  // Host leaves; Guest inherits and respawns the block-rebirth NPC on schedule.
  rGuest.updateRoomPlayers([{ slot: 1, name: 'GuestBot', host: true }]);
  rGuest.time = 5.4;
  rGuest.step(0.05);
  assert.equal(rGuestNpc.active, false);
  rGuest.step(0.06);
  assert.equal(rGuestNpc.active, true);
  assert.equal(rGuestNpc.ownerSlot, 1);
});

test('0x42a200 / 0x592bf0 end-to-end 0x2b4a -> 0x2f2e transport, latch reset, and string 273 exit chat', async () => {
  // decodeSectorNetSysStateReply validation
  const okReply = Buffer.alloc(2);
  okReply.writeUInt16LE(1, 0);
  assert.deepEqual(decodeSectorNetSysStateReply(okReply), { slot: 1 });
  assert.throws(() => decodeSectorNetSysStateReply(Buffer.alloc(1)));
  const badSlot = Buffer.alloc(2);
  badSlot.writeUInt16LE(8, 0);
  assert.throws(() => decodeSectorNetSysStateReply(badSlot));

  // SectorCombat queues takeNetSysStateReports() once and resets netSysStateReported when a peer departs.
  const sim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const combat = new SectorCombat(sector, flatWorld, sim, makePlayerChar(), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    localPlayerSlot: 0,
    remotePlayers: [
      { slot: 1, type: 1, level: 10, x: 0, y: 0, z: 0, hp: 1000 },
      { slot: 2, type: 1, level: 10, x: 10, y: 0, z: 0, hp: 1000 },
    ],
  });
  combat.remotePlayers.get(1).lastPongAt = 0x00012345;
  combat.time = 17;
  combat.step(0.05);
  const queued = combat.takeNetSysStateReports();
  assert.equal(queued.length, 1);
  assert.deepEqual(queued[0], { reason: 3, peerSlot: 1, peerLastPongAt: 0x00012345, peerLastPongLow16: 0x2345 });
  assert.deepEqual(combat.takeNetSysStateReports(), []);
  assert.equal(combat.netSysStateReported, true);

  // Removing slot 1 via updateRoomPlayers resets netSysStateReported so a remaining stale peer can be reported.
  combat.updateRoomPlayers([{ slot: 0, name: 'Host', host: true }, { slot: 2, name: 'Peer2', host: false }]);
  assert.equal(combat.netSysStateReported, false);
  combat.step(0.05);
  assert.equal(combat.netSysStateReported, true);
  assert.equal(combat.takeNetSysStateReports().length, 1);

  // GameConnection.reportSectorNetSysState sends 0x2b4a once per latch; 0x2f2e resets latch and logs "%s has exited.".
  const sent = [];
  const game = new GameConnection();
  Object.assign(game, {
    connected: true, ready: true, clientNumber: 0x0102, socket: {},
    character: { name: 'Host', type: 1, level: 10, gigas: 0 },
    room: {
      number: 500, map: 0, rule: 2, ownSlot: 0,
      players: [{ slot: 0, name: 'Host', host: true, ready: true }, { slot: 1, name: 'Guest', host: false, ready: true }],
    },
    sector: { run: 77, map: 0, phase: 'playing', chat: [], deadSlots: [1] },
    send(cmd, payload) { sent.push({ cmd, payload: Buffer.from(payload) }); },
  });
  await game.reportSectorNetSysState(77, 3, 0x00012345, 0x0009);
  await game.reportSectorNetSysState(77, 3, 0x00012345, 0x0009);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cmd, SECTOR_NET_SYS_STATE_COMMAND);
  assert.deepEqual(sent[0].payload, sectorNetSysState(0x0102, 3, 0x00012345, 0x0009));

  const peerEvict = Buffer.alloc(2);
  peerEvict.writeUInt16LE(1, 0);
  game.consume({ commandId: SECTOR_NET_SYS_STATE_REPLY, payload: peerEvict });
  assert.equal(game.sector.netSysStateReported, false);
  assert.deepEqual(game.room.players.map(p => p.slot), [0]);
  assert.deepEqual(game.sector.deadSlots, []);
  assert.equal(game.messages.at(-1).color, 2);
  assert.equal(game.messages.at(-1).text, 'Guest has exited.');
  assert.equal(game.sector.chat.at(-1).color, 2);
  assert.equal(game.sector.chat.at(-1).text, 'Guest has exited.');

  // 0x2f2e for ownSlot returns cleanly to lobby with code 28 and refreshes room list (0x2b0a).
  sent.length = 0;
  const selfEvict = Buffer.alloc(2);
  selfEvict.writeUInt16LE(0, 0);
  game.consume({ commandId: SECTOR_NET_SYS_STATE_REPLY, payload: selfEvict });
  assert.equal(game.room, null);
  assert.equal(game.sector, null);
  assert.equal(game.lastRoomEvent.type, 'net-sys-state');
  assert.equal(game.lastRoomEvent.code, 28);
  assert.equal(sent.some(entry => entry.cmd === 0x2b0a), true);
});

test('0x0bc3/0x0bc4/0x0bc7/0x0be1 +0x24 alternateModel sync, 0x0bdb preview suppression, and remote miniBotEffectEntry key', () => {
  // 0x0bc3/0x0bc4/0x0bc7/0x0be1 roundtrip both alternateModel and subflag at offset 0x24.
  for (const group of [0, 1, 2, 75]) {
    const raw = encodePlayerActionPacket({
      slot: 1, group, direction: 2, position: [1, 2, 3], velocity: [0, 0, 0],
      actionSerial: 7, transformed: true, alternateModel: true,
    });
    assert.equal(raw.byteLength, 0x25);
    assert.equal(raw[0x24], 1);
    const dec = decodeNativeMatchPacket(raw);
    assert.equal(dec.transformed, true);
    assert.equal(dec.alternateModel, true);
    assert.equal(dec.subflag, true);
  }

  // SectorTransformPreview suppresses redundant 0x0bdb while broadcasting alternateModel on locomotion poses.
  const transModels = new Map([['hs_trans_000', hsTransformed], ['spt_char000', hsTransformed]]);
  const transChar = sectorTransformCharacter(makePlayerChar({
    preparationSpeed: 0, alternateChance: 1000, transDefense: 0, transBotAttack: 1000, activeSkill: 0,
  }), { equipment: Array(19).fill(0) }, transformRules, { catalogue: transModels });
  const sim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const hostCombat = new SectorCombat(sector, flatWorld, sim, transChar, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    transformedModels: transModels,
    transformPreview: true,
    localPlayerSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Guest', type: 1, level: 10, hp: 500, x: 10, y: 0, z: 0 }],
  });
  hostCombat.takeOutboundMatchPackets();
  hostCombat.transformPreview.receive(3, 1000, 1);
  const clip23 = hs.motion.groups[23].length;
  for (let i = 0; i <= clip23 && hostCombat.player.group === 23; i++) {
    hostCombat.stepPlayer({}, 1 / SETTINGS.updatesPerSecond);
    hostCombat.step(1 / SETTINGS.updatesPerSecond);
  }
  assert.equal(hostCombat.transformed, true);
  assert.equal(hostCombat.alternateModel, true);
  const transitionKinds = hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).map(p => p?.kind);
  assert.equal(transitionKinds.includes('player-transform'), false);
  assert.equal(transitionKinds.includes('player-transform-lifecycle'), true);

  hostCombat.player.setGroup(1);
  hostCombat.queuePlayerPose();
  const poseDec = hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-action');
  assert.equal(poseDec.transformed, true);
  assert.equal(poseDec.alternateModel, true);

  // Receiver syncs remote.alternateModel from locomotion and clears it on transformed: false.
  const { guestCombat } = makeCombatPair();
  const remoteHost = guestCombat.remotePlayers.get(0);
  guestCombat.applyMatchPacket(encodePlayerActionPacket({ slot: 0, group: 0, transformed: true, alternateModel: true, actionSerial: 1 }));
  assert.equal(remoteHost.transformed, true);
  assert.equal(remoteHost.alternateModel, true);
  guestCombat.applyMatchPacket(encodePlayerActionPacket({ slot: 0, group: 0, transformed: false, alternateModel: false, actionSerial: 2 }));
  assert.equal(remoteHost.transformed, false);
  assert.equal(remoteHost.alternateModel, false);
  assert.equal(remoteHost.specialMode, false);

  // Per-peer mini-bot effect key
  const mockPiece = {
    def: { slot: 0 },
    stem: 'mini_001',
    tracks: new Map(),
    model: { animationHeader: { frameGroupLengths: [10] }, events: [{ frame: 0 }] },
  };
  assert.equal(miniBotEffectEntry(mockPiece, remoteHost, 3, true)?.key, 'minibot');
  assert.equal(miniBotEffectEntry(mockPiece, remoteHost, 3, true, 'remote-minibot-1')?.key, 'remote-minibot-1');
});

test('per-peer BON model drives remote clip timing and recoil; heavy hits/death/revival clear transformPending', () => {
  const mkMotionModel = (clip23Len, recoilSpeed) => {
    const groups = { ...hs.motion.groups, 23: { first: 0, length: clip23Len }, 17: { first: 0, length: 4 }, 20: { first: 0, length: 2 }, 21: { first: 0, length: 2 }, 22: { first: 0, length: 2 }, 24: { first: 0, length: 2 } };
    const total = Math.max(20, clip23Len, ...Object.values(groups).map(g => g.first + g.length));
    const frameMovementParameters = Array(total).fill(0);
    frameMovementParameters[0] = 0; frameMovementParameters[1] = 20; frameMovementParameters[2] = 10; frameMovementParameters[3] = 0;
    return {
      motion: {
        ...hs.motion,
        groups,
        frameMovementParameters,
        nativeParameters: { ...hs.motion.nativeParameters, 50: recoilSpeed },
      },
    };
  };
  const customNormal = mkMotionModel(3, 6);
  const customTrans = mkMotionModel(2, 12);
  const customAlt = mkMotionModel(4, 18);

  const sim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const combat = new SectorCombat(sector, flatWorld, sim, makePlayerChar(), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformedModel: hsTransformed,
    localPlayerSlot: 1,
    remotePlayers: [{
      slot: 0, name: 'AzPeer', type: 2, level: 10, hp: 500, x: 0, y: 0, z: 0,
      normalModel: customNormal, transformedModel: customTrans, alternateTransformedModel: customAlt,
    }],
  });
  const remote = combat.remotePlayers.get(0);
  assert.equal(combat.remotePlayerModel(remote), customNormal);

  // Reason 3 completes after customNormal's 3-frame group 23 clip (much shorter than local hs group 23).
  assert.ok(hs.motion.groups[23].length > 5);
  combat.applyMatchPacket(encodePlayerTransformLifecyclePacket({ slot: 0, reason: 3, alternateModel: true, actionSerial: 1 }));
  for (let i = 0; i < 3; i++) combat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(remote.group, 24);
  assert.equal(remote.transformed, true);
  assert.equal(remote.alternateModel, true);
  assert.equal(combat.remotePlayerModel(remote), customAlt);

  // Heavy recoil uses customAlt's nativeParameters[50] (18) pushback and clears pending/target state.
  remote.transformPending = true;
  remote.transformTarget = false;
  combat.applyRemoteReaction(remote, 17, 2);
  assert.equal(remote.transformPending, false);
  assert.equal(remote.transformTarget, null);
  combat.step(1 / SETTINGS.updatesPerSecond);
  assert.equal(remote.x, 18);

  // Death, applyRemoteLife, and recoverTeam clear leftover transformPending/transformTarget/recoil.
  remote.transformPending = true;
  remote.transformTarget = true;
  remote.hp = 0;
  combat.applyRemoteReaction(remote, 17, 0);
  assert.equal(remote.group, 22);
  assert.equal(remote.transformPending, false);
  assert.equal(remote.transformTarget, null);

  remote.transformPending = true;
  remote.transformTarget = false;
  combat.applyRemoteLife([0]);
  assert.equal(remote.confirmedDown, true);
  assert.equal(remote.transformPending, false);
  assert.equal(remote.transformTarget, null);

  remote.transformPending = true;
  remote.transformTarget = true;
  combat.applyRemoteLife([]);
  assert.equal(remote.confirmedDown, false);
  assert.equal(remote.transformPending, false);

  remote.dead = true;
  remote.hp = 0;
  remote.transformPending = true;
  remote.transformTarget = false;
  combat.recoverTeam({ x: 5, y: 0, z: 6 });
  assert.equal(remote.dead, false);
  assert.equal(remote.transformPending, false);
  assert.equal(remote.transformTarget, null);
  assert.equal(remote.recoil, null);
});

test('reconnect pose refresh maps holds (28->27, 69->68, transient->0) and host migration deduplicates ranged emission frame', () => {
  // queueMatchPoses() on 0x0bb9 remaps non-broadcast holds/transients while regular step skips them.
  const { hostCombat, guestCombat } = makeCombatPair();
  hostCombat.setPlayerForm(true);
  hostCombat.alternateModel = true;
  hostCombat.gearTick = 1;
  hostCombat.player.x = 44;
  hostCombat.player.z = -55;
  hostCombat.player.facing = Math.PI / 2;

  hostCombat.player.setGroup(28);
  hostCombat.takeOutboundMatchPackets();
  hostCombat.applyMatchPacket(encodePlayerLoadedPacket(1));
  const guardRefresh = hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-action');
  assert.deepEqual([guardRefresh.opcode, guardRefresh.group], [0x0bd4, 27]);
  assert.deepEqual(guardRefresh.position, [44, 0, -55]);

  hostCombat.player.setGroup(69);
  hostCombat.applyMatchPacket(encodePlayerLoadedPacket(1));
  const chargeRefresh = hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-action');
  assert.deepEqual([chargeRefresh.opcode, chargeRefresh.group], [0x0bdf, 68]);

  hostCombat.player.setGroup(24);
  hostCombat.applyMatchPacket(encodePlayerLoadedPacket(1));
  const idleRefresh = hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket).find(p => p?.kind === 'player-action');
  assert.deepEqual([idleRefresh.opcode, idleRefresh.group, idleRefresh.transformed, idleRefresh.alternateModel], [0x0bc4, 0, true, true]);

  // Host fires npc-ranged-shot on emission frame and immediately disconnects; surviving guest does not double-fire that frame.
  const rangedNpc = guestCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject);
  assert.ok(rangedNpc);
  if (!rangedNpc.model.motion.groups[45]?.length) {
    const first = rangedNpc.model.motion.groups[0].first;
    const identityFrames = new Float32Array((first + 3) * 16);
    for (let f = 0; f < first + 3; f++) {
      identityFrames[f * 16] = 1; identityFrames[f * 16 + 5] = 1; identityFrames[f * 16 + 10] = 1; identityFrames[f * 16 + 15] = 1;
    }
    const dirFrames = new Float32Array(identityFrames);
    dirFrames[(first + 1) * 16 + 14] = 10;
    const decoded = new Map(rangedNpc.model.motion.decoded);
    decoded.set('bone_shoot01', identityFrames);
    decoded.set('bone_shoot01_dir', dirFrames);
    const frameMetadata = rangedNpc.model.motion.frameMetadata.map(m => [...m]);
    while (frameMetadata.length <= first + 2) frameMetadata.push([0, 0, 0]);
    frameMetadata[first + 1] = [1, 0, 0];
    rangedNpc.model = {
      ...rangedNpc.model,
      motion: {
        ...rangedNpc.model.motion,
        groups: { ...rangedNpc.model.motion.groups, 45: { first, length: 3 } },
        decoded,
        frameMetadata,
      },
    };
  }
  const clip45 = rangedNpc.model.motion.groups[45];
  const emitOffset = Array.from({ length: clip45.length }, (_, k) => k).find(k => rangedNpc.model.motion.frameMetadata[clip45.first + k][0]);
  assert.ok(Number.isInteger(emitOffset));
  rangedNpc.active = true;
  rangedNpc.hp = 100;
  rangedNpc.ownerSlot = 0;
  rangedNpc.state = 'ranged-shot';
  rangedNpc.group = 45;
  rangedNpc.frameTime = emitOffset / SETTINGS.updatesPerSecond;
  rangedNpc.rangedEmissionFrame = null;
  guestCombat.enemyProjectiles.length = 0;
  guestCombat.applyMatchPacket(encodeNpcRangedShotPacket({
    slot: 0, npcId: rangedNpc.id, bulletType: Number(rangedNpc.definition.fields[22]) || 1,
    angleDeg: 0, position: [10, 20, 30], actionSerial: 1, bulletId: 77,
  }));
  assert.equal(rangedNpc.rangedEmissionFrame, clip45.first + emitOffset);
  assert.equal(guestCombat.enemyProjectiles.length, 1);

  guestCombat.updateRoomPlayers([{ slot: 1, name: 'GuestBot', host: true }]);
  assert.equal(rangedNpc.ownerSlot, 1);
  guestCombat.emitEnemyProjectileRequests(rangedNpc);
  assert.equal(guestCombat.enemyProjectiles.length, 1);

  // Also test backfill when an inherited ranged-shot NPC has an active frame<=2 shot before packet stamp.
  rangedNpc.rangedEmissionFrame = null;
  rangedNpc.ownerSlot = 0;
  guestCombat.remotePlayers.set(0, { ...guestCombat.remotePlayers.get(0) ?? {}, slot: 0 });
  guestCombat.enemyProjectiles[0].frame = 1;
  guestCombat.updateRoomPlayers([{ slot: 1, name: 'GuestBot', host: true }]);
  assert.equal(rangedNpc.rangedEmissionFrame, clip45.first + emitOffset);
});

test('0x5d8550 (0x0c43) syncs player-vs-NPC reactions 15..26, stagger counts, flinch slide, and remote/0x0c45 contact audio & effects', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const hostNpc = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject);
  const guestNpc = guestCombat.enemies.find(e => e.id === hostNpc.id);
  assert.ok(hostNpc && guestNpc);

  // Nonlethal melee hit (group 7 with actionDirection) emits 0x0c43 with reaction 15/16, playerFrame, and slide=true.
  hostNpc.hp = 500;
  guestNpc.hp = 500;
  hostCombat.player.setGroup(7);
  hostCombat.player.frameTime = 2 / SETTINGS.updatesPerSecond;
  hostCombat.player.actionDirection = [0, 1];
  hostCombat.takeOutboundMatchPackets();
  hostCombat.hurtEnemy(hostNpc, 25, false);
  const c43Raw = hostCombat.takeOutboundMatchPackets().find(b => decodeNativeMatchPacket(b)?.kind === 'bullet-npc-recoil');
  assert.ok(c43Raw);
  const c43 = decodeNativeMatchPacket(c43Raw);
  assert.ok(c43.reaction === 15 || c43.reaction === 16);
  assert.equal(c43.playerFrame, 2);
  assert.equal(c43.slide, true);

  const playerSounds = [], playerEffects = [];
  const hostView = guestCombat.remotePlayers.get(0);
  hostView.group = 7;
  guestCombat.onMeleeSound = (model, pose) => playerSounds.push({ model, frame: pose.frame, group: pose.group });
  guestCombat.onPlayerMeleeEffect = (model, pose, slot) => playerEffects.push({ model, frame: pose.frame, slot });
  guestCombat.applyMatchPacket(c43Raw);

  assert.equal(guestNpc.state, 'flinch');
  assert.equal(guestNpc.group, c43.reaction);
  assert.equal(guestNpc.staggerHitCounts.get(0), 1);
  assert.equal(guestNpc.flinchSlide, true);
  assert.equal(guestNpc.flinchDirection, c43.heading & 7);
  assert.equal(playerSounds.length, 1);
  assert.equal(playerSounds[0].frame, guestCombat.remotePlayerModel(hostView).motion.groups[7].first + 2);
  assert.deepEqual([playerEffects[0].slot, playerEffects[0].frame], [0, playerSounds[0].frame]);

  // Heavy reactions (17, 18, 19, 26) clear staggerHitCounts and flinchSlide on receive.
  for (const heavyReaction of [17, 18, 19, 26]) {
    guestNpc.hp = 500;
    guestNpc.staggerHitCounts.set(0, 3);
    guestNpc.flinchSlide = true;
    const heavyRaw = nativeMonsterBulletRecoilPacket({
      slot: 0, targetId: guestNpc.id, heading: 2, damage: 30, reaction: heavyReaction, slide: false,
      position: [guestNpc.x, guestNpc.y, guestNpc.z], auxiliary: [guestNpc.x, guestNpc.y, guestNpc.z],
      parameter: 0, playerFrame: 1,
    });
    guestCombat.applyMatchPacket(heavyRaw);
    assert.equal(guestNpc.group, heavyReaction);
    assert.equal(guestNpc.staggerHitCounts.get(0), undefined);
    assert.equal(guestNpc.flinchSlide, false);
  }

  // Receiving 0x0c45 triggers onEnemyMeleeEffect alongside onMeleeSound for the NPC source frame.
  const [srcNpc, dstNpc] = guestCombat.enemies.filter(e => e.active && e.id < 128 && !e.isObject);
  const npcSounds = [], npcEffects = [];
  guestCombat.onMeleeSound = (_model, actor) => npcSounds.push({ id: actor.id, frame: actor.frame });
  guestCombat.onEnemyMeleeEffect = enemy => npcEffects.push({ id: enemy.id, frame: enemy.frame });
  guestCombat.receiveNpcMelee(nativeNpcMeleePacket({
    slot: 0, source: srcNpc.id, target: dstNpc, reaction: 17, heading: 1, damage: 15,
    sourceFrame: 4, auxiliary: [dstNpc.x, dstNpc.y, dstNpc.z],
  }));
  assert.deepEqual(npcSounds, [{ id: srcNpc.id, frame: 4 }]);
  assert.deepEqual(npcEffects, [{ id: srcNpc.id, frame: 4 }]);
});

test('0x614660 (0x0c44) syncs sourceGroup/sourceFrame, updates NPC combo ledger against remote targets, and uses remote target metrics', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const npc = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject && e.model.motion.groups[8]?.length);
  assert.ok(npc);

  // Guest hurtPlayer emits 0x0c44 carrying NPC sourceGroup and sourceFrame.
  const guestNpc = guestCombat.enemies.find(e => e.id === npc.id);
  guestNpc.group = 7;
  guestNpc.frameTime = 3 / SETTINGS.updatesPerSecond;
  guestCombat.hp = 1000;
  guestCombat.takeOutboundMatchPackets();
  guestCombat.hurtPlayer(guestNpc, 25);
  const c44Raw = guestCombat.takeOutboundMatchPackets().find(b => decodeNativeMatchPacket(b)?.kind === 'npc-player-hit');
  assert.ok(c44Raw);
  const c44 = decodeNativeMatchPacket(c44Raw);
  const expectedFirst = guestNpc.model.motion.groups[7].first;
  assert.equal(c44.sourceGroup, 7);
  assert.equal(c44.sourceFrame, expectedFirst + 3);
  assert.equal(c44.impactClass, 0);

  // Host receives guest 0x0c44 (light flinch -> updates attacker.targetAction & hit and plays contact sound/effect at sourceGroup/sourceFrame).
  const npcSounds = [], npcEffects = [];
  hostCombat.onMeleeSound = (_model, actor) => npcSounds.push({ group: actor.group, frame: actor.frame });
  hostCombat.onEnemyMeleeEffect = enemy => npcEffects.push({ group: enemy.group, frame: enemy.frame });
  npc.group = 7;
  npc.hit = false;
  npc.targetAction = 0;
  npc.comboStage = 1;
  npc.engaged = true;
  hostCombat.applyMatchPacket(c44Raw);
  assert.equal(npc.hit, true);
  assert.equal(npc.targetAction, 7);
  assert.equal(npc.comboStage, 1);
  assert.equal(npc.engaged, true);
  assert.deepEqual(npcSounds, [{ group: 7, frame: expectedFirst + 3 }]);
  assert.deepEqual(npcEffects, [{ group: 7, frame: expectedFirst + 3 }]);

  // Heavy guest 0x0c44 (impactClass 1) resets attacker comboStage and engaged.
  const heavyC44 = encodeNpcPlayerHitPacket({
    slot: 1, heading: 0, npcId: npc.id, targetSlot: 1, position: [0, 0, 0],
    impactClass: 1, sourceGroup: 10, sourceFrame: 2, damage: 40,
  });
  hostCombat.applyMatchPacket(heavyC44);
  assert.equal(npc.targetAction, 10);
  assert.equal(npc.comboStage, 0);
  assert.equal(npc.engaged, false);

  // Remote 0x0bd6 guard hit uses remotePlayerModel and fires onEnemyMeleeEffect for NPC attacker.
  const guestView = hostCombat.remotePlayers.get(1);
  guestView.group = 28;
  guestView.hp = 500;
  const guardSounds = [], guardNpcEffects = [];
  hostCombat.onGuardSound = (model) => guardSounds.push(model);
  hostCombat.onEnemyMeleeEffect = enemy => guardNpcEffects.push(enemy.id);
  hostCombat.applyMatchPacket(encodePlayerGuardHitPacket({ slot: 1, attackerSlot: npc.id, targetSlot: 1, damage: 30 }));
  assert.equal(guardSounds.length, 1);
  assert.equal(guardSounds[0], hostCombat.remotePlayerModel(guestView));
  assert.deepEqual(guardNpcEffects, [npc.id]);

  // Remote detection & air-counter target remote players in range when local host is far away.
  hostCombat.player.x = 5000;
  guestView.x = npc.x + 10;
  guestView.z = npc.z + 10;
  guestView.y = npc.y;
  guestView.dead = false;
  guestView.hp = 500;
  guestView.group = 4;
  assert.equal(hostCombat.enemyPlayerInDetectionRange(npc), true);
});

test('0x0bdb combat labels 3/5/10, 0x0bdd remote melee evade audio/effects, 0x0bcd NO BULLET (6), and 0x0bce reversed heading & evade (5)', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const hostNpc = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject);
  assert.ok(hostNpc);

  // 1. Legacy 0x0bdb modelKey 0..2 stays player-transform; 3/5/10 decodes as player-combat-label.
  assert.equal(decodeNativeMatchPacket(encodePlayerTransformPacket({ slot: 0, reason: 3, modelKey: 1 })).kind, 'player-transform');
  for (const labelCode of [3, 5, 10]) {
    const raw = encodePlayerCombatLabelPacket({ slot: 0, targetSlot: 0, labelCode });
    assert.deepEqual(decodeNativeMatchPacket(raw), {
      opcode: 0x0bdb, kind: 'player-combat-label', slot: 0, reason: 0, targetSlot: 0, modelKey: labelCode, labelCode,
    });
  }

  // Critical hit (label 3) and Guard Crush group 34 (label 10) emit 0x0bdb packets and feed guest PlayUI labels.
  hostCombat.takeOutboundMatchPackets();
  hostCombat.player.setGroup(10);
  hostCombat.hurtEnemy(hostNpc, 20, true);
  hostNpc.hp = 500;
  hostCombat.player.setGroup(34);
  hostCombat.hurtEnemy(hostNpc, 20, false);
  const labelPkts = hostCombat.takeOutboundMatchPackets().filter(b => decodeNativeMatchPacket(b)?.kind === 'player-combat-label');
  assert.deepEqual(labelPkts.map(b => decodeNativeMatchPacket(b).labelCode), [3, 10]);

  const timeline = new CombatLabelTimeline(labelContract);
  for (const raw of labelPkts) guestCombat.applyMatchPacket(raw);
  timeline.step(guestCombat.events, true, new Set([0, 1]));
  assert.deepEqual(timeline.instances.filter(i => i.slot === 0).map(i => i.code), [3, 10]);

  // 2. Melee evade emits 0x0bdb (5) + 0x0bdd (group 36) and remote 0x0bdd triggers evade BON sound & effect.
  hostCombat.takeOutboundMatchPackets();
  const hostEvadeNpc = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject);
  hostCombat.transformed = false;
  hostCombat.player.setGroup(0);
  hostCombat.character.evade = 1000;
  hostCombat.hurtPlayer(hostEvadeNpc, 30);
  const evadeOut = hostCombat.takeOutboundMatchPackets().map(decodeNativeMatchPacket);
  assert.equal(evadeOut.some(p => p?.kind === 'player-combat-label' && p.labelCode === 5), true);
  const bdd = evadeOut.find(p => p?.opcode === 0x0bdd);
  assert.ok(bdd && bdd.group === 36 && bdd.evadeGroup === 36);

  const remoteEvadeSounds = [], remoteEvadeEffects = [];
  guestCombat.onMeleeSound = (model, pose) => remoteEvadeSounds.push({ model, group: pose.group });
  guestCombat.onPlayerMeleeEffect = (_model, pose, slot) => remoteEvadeEffects.push({ group: pose.group, slot });
  guestCombat.applyMatchPacket(encodePlayerCombatLabelPacket({ slot: 0, targetSlot: 0, labelCode: 5 }));
  guestCombat.applyMatchPacket(encodePlayerActionPacket({
    slot: 0, group: 36, direction: 1, position: [10, 0, 20], velocity: [0, 0, 0],
    actionSerial: 5, sourceSlot: hostEvadeNpc.id, targetSlot: 0, evadeVal: 36, guardVal: 0,
  }));
  timeline.step(guestCombat.events, true, new Set([0, 1]));
  assert.equal(timeline.instances.some(i => i.slot === 0 && i.code === 5), true);
  assert.deepEqual(remoteEvadeSounds.map(s => s.group), [36]);
  assert.deepEqual(remoteEvadeEffects, [{ group: 36, slot: 0 }]);

  // 3. Remote 0x0bcd last-round NO BULLET (argument 6 -> labelCode 6) records remote-label 6.
  const bcd = nativeFieldGunSpawnPacket({
    slot: 0, origin: [0, 10, 0], direction: 0, action: 5, rangeAttack: 1,
    transformed: false, lastRound: true, argument: 6, bulletId: 0,
  });
  guestCombat.applyMatchPacket(bcd);
  timeline.step(guestCombat.events, true, new Set([0, 1]));
  assert.equal(timeline.instances.some(i => i.slot === 0 && i.code === 6), true);

  // 4. Remote 0x0bce uses reversed heading (heading + 4) & 7 and handles evade label=5 -> group 36 + label 5.
  const remoteHost = guestCombat.remotePlayers.get(0);
  remoteHost.hp = 500;
  remoteHost.transformed = false;
  guestCombat.applyMatchPacket(nativeMonsterBulletImpactPacket({
    slot: 0, shooterId: hostEvadeNpc.id, bulletId: 90, endFrame: 2,
    heading: 1, hit: true, evaded: false, damage: 25,
  }));
  assert.equal(remoteHost.facing, new Float32Array(new Uint32Array([0x407b53d2]).buffer)[0]);
  guestCombat.applyMatchPacket(nativeMonsterBulletImpactPacket({
    slot: 0, shooterId: hostEvadeNpc.id, bulletId: 91, endFrame: 2,
    heading: 2, hit: false, evaded: true, damage: 0,
  }));
  assert.equal(remoteHost.group, 36);
  assert.equal(remoteHost.facing, new Float32Array(new Uint32Array([0x4096cbe4]).buffer)[0]);
  timeline.step(guestCombat.events, true, new Set([0, 1]));
  assert.equal(timeline.instances.filter(i => i.slot === 0 && i.code === 5).length >= 2, true);
});

test('multiplayer Sector HP pack heals locally, emits 0x0bdb label 4, syncs recovery, and persists 0x2b36', async () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  hostCombat.character.hpPack = 4030301;
  hostCombat.character.revivalPack = 4030301;
  hostCombat.character.hpPackCount = 5;
  hostCombat.character.revivalPackCount = 5;
  hostCombat.hpPackCount = 5;
  hostCombat.revivalPackCount = 5;
  hostCombat.hp = 150;
  hostCombat.maxHp = 500;
  hostCombat.takeOutboundMatchPackets();

  assert.equal(hostCombat.useHpPack(), true);
  assert.equal(hostCombat.hp, 350);
  assert.equal(hostCombat.hpPackCount, 4);
  assert.equal(hostCombat.character.hpPackCount, 4);
  assert.equal(hostCombat.character.revivalPackCount, 4);

  const rawLabels = hostCombat.takeOutboundMatchPackets().filter(b => decodeNativeMatchPacket(b)?.kind === 'player-combat-label');
  assert.equal(rawLabels.length, 1);
  assert.deepEqual(decodeNativeMatchPacket(rawLabels[0]), {
    opcode: 0x0bdb, kind: 'player-combat-label', slot: 0, reason: 0, targetSlot: 0, modelKey: 4, labelCode: 4,
  });

  guestCombat.applyMatchPacket(rawLabels[0]);
  const remoteHost = guestCombat.remotePlayers.get(0);
  assert.equal(remoteHost.lastCombatLabel, 4);
  const timeline = new CombatLabelTimeline(labelContract);
  timeline.step(guestCombat.events, true, new Set([0, 1]));
  assert.equal(timeline.instances.some(i => i.slot === 0 && i.code === 4), true);

  // Reconnect recovery carries the healed HP from host snapshot to peer.
  guestCombat.applyMatchRecovery(0, hostCombat.matchRecoverySnapshot());
  assert.equal(remoteHost.hp, 350);

  // GameConnection reconciles the equipped count from the staged channel reply.
  const sent = [];
  const game = new GameConnection();
  Object.assign(game, {
    connected: true, ready: true, clientNumber: 0x0102,
    socket: {},
    send: (cmd, body) => {
      sent.push({ cmd, body: Buffer.from(body) });
      const payload = Buffer.alloc(8);
      body.copy(payload, 0, 2, 6);
      payload.writeInt32LE(4, 4);
      game.emit('frame', { commandId: 0x2f5c, payload });
    },
    character: { name: 'HeroBot', revivalPack: 4030301, revivalPackCount: 5 },
    room: { number: 1, ownSlot: 0, players: [{ slot: 0, host: true }] },
    sector: { run: 7, phase: 'playing' },
  });
  await game.useHpPack(7);
  assert.equal(game.character.revivalPackCount, 4);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cmd, 0x2b78);
  assert.equal(sent[0].body.length, 14);
  assert.equal(sent[0].body.readUInt16LE(0), 0x0102);
  assert.equal(sent[0].body.readUInt32LE(6), 7);
  assert.equal(sent[0].body.readUInt32LE(10), 4030301);
});

test('0x5e68c0 clear cleanup broadcasts 0x0c43 reaction 19 and remote peers finish dying->death->dead without counting kills', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const survivor = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject && e.ownerSlot === 0);
  assert.ok(survivor);
  const guestView = guestCombat.enemies.find(e => e.id === survivor.id);
  assert.ok(guestView && guestView.hp > 0);
  hostCombat.takeOutboundMatchPackets();

  // Host acknowledges sector clear: broadcasts 0x0c43 reaction=19, damage=maxHp for surviving owned NPC.
  hostCombat.completed = true;
  hostCombat.acknowledgeSectorOutcome();
  const cleanupEntries = hostCombat.takeOutboundMatchPackets()
    .map(raw => ({ raw, decoded: decodeNativeMatchPacket(raw) }))
    .filter(({ decoded }) => decoded?.kind === 'bullet-npc-recoil' && decoded.targetId === survivor.id);
  assert.equal(cleanupEntries.length, 1);
  assert.equal(cleanupEntries[0].decoded.reaction, 19);
  assert.equal(cleanupEntries[0].decoded.damage, survivor.maxHp);
  assert.equal(cleanupEntries[0].decoded.playerFrame, 0);

  // Guest receives the cleanup 0x0c43 after clear without inflating kills or queueing a kill report.
  guestCombat.completed = true;
  const killsBefore = guestCombat.kills;
  guestCombat.applyMatchPacket(cleanupEntries[0].raw);
  assert.equal(guestView.terminalCleanup, true);
  assert.equal(guestView.hp, 0);
  assert.equal(guestView.state, 'dying');
  assert.equal(guestView.group, 19);
  assert.equal(guestCombat.kills, killsBefore);
  assert.deepEqual(guestCombat.takeKillReports(), []);

  // Guest advances non-owner dying(19) -> death(22) -> dead -> inactive without channelNpcDefeated.
  for (let i = 0; i < 120 && guestView.state === 'dying'; i++) guestCombat.step(1 / 30);
  assert.equal(guestView.state, 'death');
  assert.equal(guestView.group, 22);
  for (let i = 0; i < 120 && guestView.active; i++) guestCombat.step(1 / 30);
  assert.equal(guestView.state, 'dead');
  assert.equal(guestView.active, false);
});

test('probeEnemyBodies blocks remote players, host migration keeps group-26 recoil/support, queuePlayerPose syncs flag5ec, and 0x0c42 syncs sourceFrame contact feedback', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const npc = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject && e.ownerSlot === 0);
  assert.ok(npc);

  // 1. probeEnemyBodies checks living remote players (and skips confirmedDown/dead peers).
  hostCombat.player.x = 5000;
  const remoteGuest = hostCombat.remotePlayers.get(1);
  remoteGuest.dead = false;
  remoteGuest.confirmedDown = false;
  remoteGuest.hp = 400;
  remoteGuest.x = npc.x + 10;
  remoteGuest.y = npc.y;
  remoteGuest.z = npc.z;
  assert.equal(hostCombat.probeEnemyBodies(npc, { x: npc.x, z: npc.z }, { x: remoteGuest.x, z: remoteGuest.z }), 'player');
  remoteGuest.dead = true;
  assert.equal(hostCombat.probeEnemyBodies(npc, { x: npc.x, z: npc.z }, { x: remoteGuest.x, z: remoteGuest.z }), null);

  // 2. Host migration initializes recoil on inherited group-26 reaction and stepEnemySupport skips falling in group 26.
  const migrated = guestCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject && e.ownerSlot === 0);
  assert.ok(migrated);
  migrated.state = 'dying';
  migrated.group = 26;
  migrated.recoil = null;
  migrated.baseY = 123;
  guestCombat.updateRoomPlayers([{ slot: 1, host: true }]);
  assert.equal(migrated.ownerSlot, 1);
  assert.deepEqual(migrated.recoil, { baseY: 123, groundY: 123 });
  const prevSupportWorld = guestCombat.world;
  let valSupportCalled = false;
  guestCombat.world = { ...prevSupportWorld, monsterInitialFloor: () => 0, monsterValSupport: () => { valSupportCalled = true; return false; } };
  guestCombat.stepEnemySupport(migrated, 1 / 30);
  assert.equal(valSupportCalled, false);
  guestCombat.world = prevSupportWorld;

  // 3. queuePlayerPose encodes flag5ec from actionDirection and peer stores remote.flag5ec on 0x0bc6.
  const { hostCombat: h2, guestCombat: g2 } = makeCombatPair();
  h2.takeOutboundMatchPackets();
  h2.player.setGroup(7);
  h2.player.actionDirection = [1, 0];
  h2.queuePlayerPose();
  const c6Pkts = h2.takeOutboundMatchPackets().filter(b => decodeNativeMatchPacket(b)?.opcode === 0x0bc6);
  assert.equal(c6Pkts.length, 1);
  assert.equal(decodeNativeMatchPacket(c6Pkts[0]).flag5ec, true);
  g2.applyMatchPacket(c6Pkts[0]);
  assert.equal(g2.remotePlayers.get(0).flag5ec, true);

  // 4. 0x0c42 encodes/decodes sourceFrame at +0x25 u16 and triggers attacker onMeleeSound + onPlayerMeleeEffect.
  const c42Raw = encodePlayerHitPacket({
    slot: 0, heading: 2, sourceSlot: 0, targetSlot: 1, position: [120, 0, 0],
    impactClass: 1, sourceFrame: 3, damage: 25, targetHp: 475, actionSerial: 19,
  });
  const decodedC42 = decodeNativeMatchPacket(c42Raw);
  assert.equal(decodedC42.kind, 'player-hit');
  assert.equal(decodedC42.sourceFrame, 3);

  const remoteHost = g2.remotePlayers.get(0);
  remoteHost.group = 7;
  const hostFirst = g2.remotePlayerModel(remoteHost).motion.groups[7].first;
  const hitSounds = [], hitEffects = [];
  g2.onMeleeSound = (model, pose) => hitSounds.push({ model, frame: pose.frame, group: pose.group });
  g2.onPlayerMeleeEffect = (_model, pose, sourceSlot) => hitEffects.push({ frame: pose.frame, sourceSlot });
  g2.applyMatchPacket(c42Raw);
  assert.deepEqual(hitSounds.map(s => s.frame), [hostFirst + 3]);
  assert.deepEqual(hitEffects, [{ frame: hostFirst + 3, sourceSlot: 0 }]);
});

function wireRelayPair(hostCombat, guestCombat, { run = 9 } = {}) {
  const players = [{ slot: 0 }, { slot: 1 }];
  const sharedRoom = { id: 601, number: 601, players };
  const sessionMap = new Map([
    ['t0', { game: { connected: true, room: { ...sharedRoom, ownSlot: 0 }, sector: { run, phase: 'playing', playStartedAt: Date.now() - 1000 } } }],
    ['t1', { game: { connected: true, room: { ...sharedRoom, ownSlot: 1 }, sector: { run, phase: 'playing', playStartedAt: Date.now() - 1000 } } }],
  ]);
  const relay = new RoomMatchRelay({
    require: token => sessionMap.get(token),
    state: token => ({ room: sessionMap.get(token).game.room, sector: sessionMap.get(token).game.sector }),
  });
  const parsers = [new WsFrameParser(), new WsFrameParser()];
  const receivedPackets = [[], []];
  const makePeer = (slot, targetCombat, parser, inboxList) => ({
    token: `t${slot}`,
    game: sessionMap.get(`t${slot}`).game,
    socket: {
      destroyed: false,
      writable: true,
      write: buf => {
        for (const frame of parser.push(buf)) {
          if (frame.opcode === 0x2) {
            inboxList.push(Buffer.from(frame.payload));
            targetCombat.applyMatchPacket(frame.payload);
          } else if (frame.opcode === 0x1) {
            const msg = JSON.parse(frame.payload.toString('utf8'));
            if (msg.type === 'sector-recovery') targetCombat.applyMatchRecovery(msg.slot, msg.state);
          }
        }
      },
      destroy() { this.destroyed = true; this.writable = false; },
    },
  });
  const hostPeer = makePeer(0, hostCombat, parsers[0], receivedPackets[0]);
  const guestPeer = makePeer(1, guestCombat, parsers[1], receivedPackets[1]);
  relay.peers.add(hostPeer);
  relay.peers.add(guestPeer);
  const flush = () => {
    for (const bytes of hostCombat.takeOutboundMatchPackets()) {
      relay.routePeerFrame(hostPeer, { opcode: 2, payload: Buffer.from(bytes) });
    }
    for (const bytes of guestCombat.takeOutboundMatchPackets()) {
      relay.routePeerFrame(guestPeer, { opcode: 2, payload: Buffer.from(bytes) });
    }
  };
  return { relay, hostPeer, guestPeer, receivedPackets, flush };
}

test('Bug 4 E2E via RoomMatchRelay: local Guard press/hold/release syncs 0x0bd4 -> 28/31 -> 0x0bd5 -> 0 and active-skill heartbeats do not reset frameTime', () => {
  const world = flatWorld;
  const simHost = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const simGuest = new SectorSimulation(world, { spawn: [120, 0, 0], speed: 1000, motion: hs.motion });
  const eqCounter = Array(19).fill(0);
  eqCounter[11] = 0x3d3011;
  const hostCombat = new SectorCombat(sector, world, simHost, makePlayerChar({ name: 'Host', counterGuardAbility: 1, equipment: eqCounter }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 0,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Guest', type: 1, level: 10, hp: 500, x: 120, y: 0, z: 0 }],
  });
  const guestCombat = new SectorCombat(sector, world, simGuest, makePlayerChar({ name: 'Guest' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 1,
    hostSlot: 0,
    remotePlayers: [{ slot: 0, name: 'Host', type: 1, level: 10, hp: 500, x: 0, y: 0, z: 0, equipment: eqCounter }],
  });
  const { receivedPackets, flush } = wireRelayPair(hostCombat, guestCombat);

  // Guard press: stepPlayer transitions 27 -> 31 inside one 30 Hz tick; relay must still emit 0x0bd4.
  hostCombat.stepPlayer({ guard: true }, 1 / 30);
  hostCombat.step(1 / 30);
  assert.equal(hostCombat.player.group, 31);
  flush();
  const guardEnter = receivedPackets[1].map(decodeNativeMatchPacket).find(p => p?.opcode === 0x0bd4);
  assert.ok(guardEnter, 'Expected 0x0bd4 guard entry relayed to Guest');
  const remoteHost = guestCombat.remotePlayers.get(0);
  assert.equal(remoteHost.group, 27);

  // Next Guest tick advances 27 -> 31 (counterGuardAbility=1) and holds across >1s of ticks/heartbeats.
  guestCombat.step(1 / 30);
  assert.equal(remoteHost.group, 31);
  for (let i = 0; i < 36; i++) {
    hostCombat.stepPlayer({ guard: true }, 1 / 30);
    hostCombat.step(1 / 30);
    flush();
    guestCombat.step(1 / 30);
    assert.equal(remoteHost.group, 31);
  }

  // Normal guard (counterGuardAbility = 0) holds in group 28.
  remoteHost.counterGuardAbility = 0;
  hostCombat.stepPlayer({ guard: false }, 1 / 30);
  hostCombat.step(1 / 30);
  flush();
  const guardRelease = receivedPackets[1].map(decodeNativeMatchPacket).filter(p => p?.opcode === 0x0bd5);
  assert.equal(guardRelease.length, 1);
  assert.equal(remoteHost.group, 29);
  guestCombat.step(1 / 30);
  assert.equal(remoteHost.group, 0);

  hostCombat.player.counterGuardAbility = 0;
  hostCombat.stepPlayer({ guard: true }, 1 / 30);
  hostCombat.step(1 / 30);
  flush();
  guestCombat.step(1 / 30);
  assert.equal(remoteHost.group, 28);

  // Release normal guard cleanly.
  hostCombat.stepPlayer({ guard: false }, 1 / 30);
  hostCombat.step(1 / 30);
  flush();
  assert.equal(remoteHost.group, 29);
  guestCombat.step(1 / 30);
  assert.equal(remoteHost.group, 0);

  // Active-skill heartbeat (gearTick % 30 === 0) must keep arg4Nz: false so remote frameTime does not reset.
  receivedPackets[1].length = 0;
  hostCombat.player.setGroup(57);
  hostCombat.step(1 / 30);
  flush();
  for (let i = 0; i < 4; i++) {
    hostCombat.step(1 / 30);
    flush();
    guestCombat.step(1 / 30);
  }
  const beforeHeartbeat = remoteHost.frameTime;
  assert.ok(beforeHeartbeat >= 4 / 30 - 1e-6);
  receivedPackets[1].length = 0;
  hostCombat.gearTick = 30;
  hostCombat.step(1 / 30);
  flush();
  const hb = receivedPackets[1].map(decodeNativeMatchPacket).find(p => p?.kind === 'player-action' && p.group === 57);
  assert.ok(hb, 'Expected periodic active-skill heartbeat');
  assert.equal(hb.arg4Nz, false);
  assert.ok(remoteHost.frameTime >= beforeHeartbeat - 1e-6);
});

test('Bug 3 E2E via RoomMatchRelay: peer without Field-Gun loads bullets and sees remote 0x0bcd shot, group 25 pose, and 0x0c32 impact', async () => {
  const sectorSource = await fs.readFile(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(sectorSource, /needsFieldGunAssets\s*=\s*Boolean\(gunId\|\|peerPlayers\.length>1/);
  assert.match(sectorSource, /const fieldGun=gunId&&fieldGunAssets&&nativeFieldGunLoadout/);

  const world = flatWorld;
  const simHost = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const simGuest = new SectorSimulation(world, { spawn: [250, 0, 0], speed: 1000, motion: hs.motion });
  const loadout = nativeFieldGunLoadout(fieldGunAssets, 3021100, 1250, true);
  const hostCombat = new SectorCombat(sector, world, simHost, makePlayerChar({ name: 'Gunner', rangeAttack: 1250 }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 0,
    hostSlot: 0,
    fieldGun: loadout,
    fieldGunBullets: fieldGunAssets.bullets,
    bulletEffects: bulletEffectAssets,
    remotePlayers: [{ slot: 1, name: 'UnarmedPeer', type: 1, level: 10, hp: 500, x: 250, y: 0, z: 0 }],
  });
  const guestCombat = new SectorCombat(sector, world, simGuest, makePlayerChar({ name: 'UnarmedPeer' }), hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 1,
    hostSlot: 0,
    fieldGun: null,
    fieldGunBullets: fieldGunAssets.bullets,
    bulletEffects: bulletEffectAssets,
    remotePlayers: [{ slot: 0, name: 'Gunner', type: 1, level: 10, hp: 500, x: 0, y: 0, z: 0 }],
  });
  const { receivedPackets, flush } = wireRelayPair(hostCombat, guestCombat);

  // Put an enemy in front of Host so the Field-Gun impact (0x0c32) also triggers across the relay.
  const targetEnemy = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject);
  const guestEnemy = guestCombat.enemies.find(e => e.id === targetEnemy.id);
  simHost.facing = Math.PI; // -sin=0, -cos=1 (+Z)
  targetEnemy.x = guestEnemy.x = 0;
  targetEnemy.y = guestEnemy.y = 0;
  targetEnemy.z = guestEnemy.z = 80;

  let sawSpawn = false;
  let sawImpact = false;
  let sawRemoteShotAnim = false;
  for (let i = 0; i < 20; i++) {
    hostCombat.stepPlayer({ guard: true, attack: true }, 1 / 30);
    hostCombat.step(1 / 30);
    flush();
    guestCombat.step(1 / 30);
    const decoded = receivedPackets[1].map(decodeNativeMatchPacket);
    if (decoded.some(p => p?.opcode === 0x0bcd && p.kind === 'field-gun-spawn')) sawSpawn = true;
    if (decoded.some(p => p?.opcode === 0x0c32 && p.kind === 'field-gun-impact')) sawImpact = true;
    if (guestCombat.remotePlayers.get(0).group === FIELD_GUN_ACTION) sawRemoteShotAnim = true;
    if (guestCombat.fieldGunProjectiles.some(s => s.remote && s.state === 'flight')) sawSpawn = true;
    if (sawSpawn && sawImpact) break;
  }
  assert.equal(sawSpawn, true, 'Guest without local gun must spawn relayed 0x0bcd projectile');
  assert.equal(sawRemoteShotAnim, true, 'Guest must animate gunner in group 25');
  assert.equal(sawImpact, true, 'Guest must receive relayed 0x0c32 impact');

  // Verify group 25 cleanly returns to 0 on remote clip end even if 0x0bc4 is not re-sent.
  const remoteHost = guestCombat.remotePlayers.get(0);
  remoteHost.group = FIELD_GUN_ACTION;
  remoteHost.frameTime = 0;
  for (let i = 0; i < 15; i++) guestCombat.step(1 / 30);
  assert.equal(remoteHost.group, 0);
});

test('Bug 1 E2E via RoomMatchRelay: smooth 30 Hz remote player locomotion between packets, 20-tick playerDisplayOffset smoothing, and immediate turn emit', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const { receivedPackets, flush } = wireRelayPair(hostCombat, guestCombat);
  const remoteHost = guestCombat.remotePlayers.get(0);

  const renderedX = [];
  for (let tick = 0; tick < 10; tick++) {
    hostCombat.stepPlayer({ right: true, run: true }, 1 / 30);
    hostCombat.step(1 / 30);
    const prevCount = receivedPackets[1].length;
    flush();
    const gotPacket = receivedPackets[1].length > prevCount;
    guestCombat.step(1 / 30);
    renderedX.push({ x: remoteHost.x + playerDisplayOffset(remoteHost)[0], gotPacket });
  }
  // Host sends at 10 Hz (ticks 0, 3, 6, 9), yet Guest rendered X must advance smoothly on intermediate ticks too.
  for (let i = 1; i < renderedX.length; i++) {
    assert.ok(renderedX[i].x - renderedX[i - 1].x > 8, `Tick ${i} stalled (delta=${renderedX[i].x - renderedX[i - 1].x}, gotPacket=${renderedX[i].gotPacket})`);
  }

  // Stop cleanly in idle 0 so remote catches up and clears prior correction, then inject moderate drift.
  hostCombat.player.setGroup(0);
  hostCombat.step(1 / 30);
  flush();
  for (let f = 0; f < 20; f++) guestCombat.step(1 / 30);
  hostCombat.player.x += 18;
  hostCombat.gearTick = 30;
  hostCombat.step(1 / 30);
  flush();
  const initialOff = playerDisplayOffset(remoteHost)[0];
  assert.ok(Math.abs(initialOff) > 10 && Math.abs(initialOff) < 25, `Expected smoothed offset, got ${initialOff}`);
  for (let f = 0; f < 20; f++) guestCombat.step(1 / 30);
  assert.deepEqual(playerDisplayOffset(remoteHost), [0, 0, 0]);

  // Turning facing octant during run emits 0x0bc7 immediately on a non-(gearTick%3) tick.
  hostCombat.gearTick = 1;
  hostCombat.stepPlayer({ right: true, run: true }, 1 / 30);
  hostCombat.step(1 / 30);
  flush();
  receivedPackets[1].length = 0;
  hostCombat.gearTick = 2;
  hostCombat.stepPlayer({ up: true, run: true }, 1 / 30);
  hostCombat.step(1 / 30);
  flush();
  const turnPkt = receivedPackets[1].map(decodeNativeMatchPacket).find(p => p?.opcode === 0x0bc7);
  assert.ok(turnPkt, 'Expected immediate 0x0bc7 emission when turning while moving');
});

test('Bug 2 E2E via RoomMatchRelay: host-owned mobs step smoothly on Guest without frameTime reset or teleporting and play guard/flinch/attack clips', async () => {
  const sectorSource = await fs.readFile(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(sectorSource, /pose\(monster\.object,monster\.data,entity\.group,mFrameTime,\[0,1,2,28,47\]\.includes\(entity\.group\)\)/);

  const { hostCombat, guestCombat } = makeCombatPair();
  const { receivedPackets, flush } = wireRelayPair(hostCombat, guestCombat);
  const hostNpc = hostCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject && e.ownerSlot === 0);
  const guestNpc = guestCombat.enemies.find(e => e.id === hostNpc.id);

  // Place NPC well within detection/chase range but outside melee reach for 12 ticks of continuous chase.
  hostNpc.x = guestNpc.x = 0;
  hostNpc.z = guestNpc.z = -300;
  hostNpc.y = guestNpc.y = hostNpc.baseY = guestNpc.baseY = 0;
  hostNpc.engaged = true;
  hostNpc.facing = Math.PI; // +Z toward Host at (0,0,0)

  const trace = [];
  for (let i = 0; i < 12; i++) {
    const beforePkts = receivedPackets[1].length;
    hostCombat.step(1 / 30);
    flush();
    const gotPacket = receivedPackets[1].length > beforePkts;
    guestCombat.step(1 / 30);
    trace.push({ z: guestNpc.z + npcDisplayOffset(guestNpc)[2], group: guestNpc.group, frameTime: guestNpc.frameTime, gotPacket });
  }
  assert.ok(trace.some(s => [1, 2].includes(s.group)), 'Guest NPC should enter chase animation');
  const firstChase = trace.findIndex(s => [1, 2].includes(s.group));
  for (let i = firstChase + 1; i < trace.length; i++) {
    assert.ok(trace[i].z > trace[i - 1].z, `Non-owner NPC stalled at tick ${i}: prev=${trace[i - 1].z}, cur=${trace[i].z}`);
  }
  // Same-serial periodic pose updates must not rewind guestNpc.frameTime back to 0.
  const periodicSample = trace.find((s, i) => i > firstChase + 1 && s.gotPacket && s.group === trace[i - 1].group);
  if (periodicSample) assert.ok(periodicSample.frameTime > 1 / 30);

  // Drift between packets creates npcDisplayOffset instead of an instant visual teleport.
  hostNpc.z += 20;
  hostCombat.queueNpcPose(hostNpc);
  flush();
  assert.ok(Math.abs(npcDisplayOffset(guestNpc)[2]) > 10);

  // Deterministic non-owner clip transitions: 27 -> 28 guard hold, 15 -> 0 flinch, 7 -> 0 attack.
  hostCombat.setAction(hostNpc, 'guard', 27);
  flush();
  assert.equal(guestNpc.group, 27);
  for (let i = 0; i < 6 && guestNpc.group === 27; i++) guestCombat.step(1 / 30);
  assert.equal(guestNpc.group, 28);

  hostCombat.setAction(hostNpc, 'flinch', 15);
  flush();
  assert.equal(guestNpc.group, 15);
  for (let i = 0; i < 30 && guestNpc.group === 15; i++) guestCombat.step(1 / 30);
  assert.equal(guestNpc.group, 0);

  hostCombat.setAction(hostNpc, 'attack', 7);
  flush();
  assert.equal(guestNpc.group, 7);
  for (let i = 0; i < 60 && guestNpc.group === 7; i++) guestCombat.step(1 / 30);
  assert.equal(guestNpc.group, 0);
});

test('Bug 5 E2E via RoomMatchRelay + createMatchSocket: closing Host WS hands NPCs to Guest immediately, then Host WS reconnect restores live HP/coords via npcHandoff', () => {
  function encodeMaskedWsFrame(payload, opcode = 0x2) {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    const len = buf.length;
    const headerLen = len < 126 ? 2 : 4;
    const out = Buffer.allocUnsafe(headerLen + 4 + len);
    out[0] = 0x80 | (opcode & 0x0f);
    if (len < 126) out[1] = 0x80 | len;
    else { out[1] = 0x80 | 126; out.writeUInt16BE(len, 2); }
    const mask = Buffer.from([1, 2, 3, 4]);
    mask.copy(out, headerLen);
    for (let i = 0; i < len; i++) out[headerLen + 4 + i] = buf[i] ^ mask[i & 3];
    return out;
  }

  const roomPlayers = [{ slot: 0, host: true, name: 'Host' }, { slot: 1, host: false, name: 'Guest' }];
  const sectorState = { run: 12, phase: 'playing', playStartedAt: Date.now() - 2000 };
  const sessionMap = new Map([
    ['t0', { game: Object.assign(new EventEmitter(), { connected: true, room: { id: 700, number: 700, ownSlot: 0, players: roomPlayers }, sector: sectorState }) }],
    ['t1', { game: Object.assign(new EventEmitter(), { connected: true, room: { id: 700, number: 700, ownSlot: 1, players: roomPlayers }, sector: sectorState }) }],
  ]);
  const relay = new RoomMatchRelay({
    require: token => sessionMap.get(token),
    state: token => ({ room: sessionMap.get(token).game.room, sector: sessionMap.get(token).game.sector }),
  });

  function openRelayClientSocket(token, combatGetter, extraCallbacks = {}) {
    const serverSocket = new EventEmitter();
    serverSocket.destroyed = false;
    serverSocket.writable = true;
    serverSocket.destroy = () => {
      if (serverSocket.destroyed) return;
      serverSocket.destroyed = true;
      serverSocket.writable = false;
      serverSocket.emit('close');
    };
    let rx = Buffer.alloc(0);
    let upgraded = false;
    const clientParser = new WsFrameParser();
    const ws = new EventTarget();
    ws.readyState = 1;
    ws.binaryType = 'arraybuffer';
    ws.send = data => {
      if (ws.readyState !== 1 || serverSocket.destroyed) return;
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
      serverSocket.emit('data', encodeMaskedWsFrame(buf, typeof data === 'string' ? 0x1 : 0x2));
    };
    ws.close = () => {
      if (ws.readyState === 3) return;
      ws.readyState = 3;
      serverSocket.destroy();
      ws.dispatchEvent(new Event('close'));
    };
    serverSocket.write = chunk => {
      rx = Buffer.concat([rx, Buffer.from(chunk)]);
      if (!upgraded) {
        const end = rx.indexOf('\r\n\r\n');
        if (end === -1) return true;
        rx = rx.subarray(end + 4);
        upgraded = true;
      }
      if (!rx.length) return true;
      const frames = clientParser.push(rx);
      rx = Buffer.alloc(0);
      for (const frame of frames) {
        if (frame.opcode === 0x1) ws.dispatchEvent(new MessageEvent('message', { data: frame.payload.toString('utf8') }));
        else if (frame.opcode === 0x2) {
          const ab = frame.payload.buffer.slice(frame.payload.byteOffset, frame.payload.byteOffset + frame.payload.byteLength);
          ws.dispatchEvent(new MessageEvent('message', { data: ab }));
        }
      }
      return true;
    };

    const socket = createMatchSocket({
      openSocket: () => ws,
      onPacket: data => {
        const combat = combatGetter();
        const bytes = new Uint8Array(data);
        const pkt = combat?.applyMatchPacket(bytes);
        if (pkt && combat?.remotePlayers.has(pkt.slot)) {
          const handoff = combat.hasTemporaryNpcHandoffFor(pkt.slot);
          if (pkt.kind === 'loaded' || handoff) {
            socket.send(JSON.stringify({
              type: 'sector-recovery',
              targetSlot: pkt.slot,
              run: sectorState.run,
              state: combat.matchRecoverySnapshot(handoff ? { handoffToSlot: pkt.slot } : {}),
            }));
            if (handoff || pkt.kind === 'loaded') combat.finishTemporaryNpcHandoff(pkt.slot);
          }
        }
      },
      onRecovery: msg => combatGetter()?.applyMatchRecovery(msg.slot, msg.state),
      onPresence: slots => {
        extraCallbacks.onPresence?.(slots);
        if (Array.isArray(slots)) combatGetter()?.updateConnectedSlots(slots);
      },
      onState: () => {},
      retryMs: 60000,
    });
    socket.connect();
    relay.acceptUpgrade({
      url: '/api/client/match-ws',
      headers: {
        host: '127.0.0.1:8080',
        origin: 'http://127.0.0.1:8080',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        authorization: `Bearer ${token}`,
      },
    }, serverSocket);
    return { socket, serverSocket };
  }

  let { hostCombat, guestCombat } = makeCombatPair();
  const hostPresence = [];
  const guestPresence = [];
  const hostConn = openRelayClientSocket('t0', () => hostCombat, { onPresence: s => hostPresence.push(s) });
  const guestConn = openRelayClientSocket('t1', () => guestCombat, { onPresence: s => guestPresence.push(s) });
  assert.deepEqual(guestPresence.at(-1), [0, 1]);

  const guestNpc = guestCombat.enemies.find(e => e.active && e.id < 128 && !e.isObject);
  assert.equal(guestNpc.ownerSlot, 0);
  // Put Host close to NPC and Guest slightly further, then close Host's WS!
  hostCombat.player.x = 0; hostCombat.player.z = 0;
  guestNpc.x = 0; guestNpc.z = -150; guestNpc.y = guestNpc.baseY = 0;
  guestCombat.remotePlayers.get(0).x = 0;
  guestCombat.remotePlayers.get(0).z = 0;
  guestCombat.player.x = 180; guestCombat.player.z = 0;

  // 1. Host closes Chrome window (WS closes while TCP session stays in room).
  hostConn.socket.disconnect();
  assert.deepEqual(guestPresence.at(-1), [1]);
  assert.equal(guestCombat.remotePlayers.get(0).wsDisconnected, true);
  assert.equal(guestNpc.ownerSlot, 1, 'Guest must immediately inherit NPC ownership on Host WS close');
  assert.equal(guestNpc.temporaryOwnerFrom, 0);

  // Enemies skip disconnected Host slot 0 and chase/fight Guest slot 1!
  const targetForGuestNpc = guestCombat.selectEnemyPlayerTarget(guestNpc);
  assert.equal(targetForGuestNpc?.slot, 1, 'Enemy AI must target live Guest instead of WS-disconnected Host');
  const initialZ = guestNpc.z;
  const initialX = guestNpc.x;
  for (let i = 0; i < 12; i++) guestCombat.step(1 / 30);
  assert.ok(guestNpc.x !== initialX || guestNpc.z !== initialZ, 'Enemy must resume moving/fighting Guest while Host WS is closed');
  guestNpc.hp = Math.max(10, guestNpc.hp - 40);
  const movedState = { hp: guestNpc.hp, x: guestNpc.x, y: guestNpc.y, z: guestNpc.z };

  // 2. Host reopens Chrome window -> fresh SectorCombat -> peer-presence [0, 1] arrives BEFORE 0x0bb9 loaded!
  hostCombat = makeCombatPair().hostCombat;
  const restoredHostNpc = hostCombat.enemies.find(e => e.id === guestNpc.id);
  const preLoadedSpawnHp = restoredHostNpc.maxHp;
  const hostConn2 = openRelayClientSocket('t0', () => hostCombat);
  // Must NOT hand back NPCs on peer-presence [0,1] alone before Host sends loaded!
  assert.equal(guestNpc.ownerSlot, 1);
  assert.equal(guestNpc.temporaryOwnerFrom, 0);

  // Host finishes Sector asset load and sends 0x0bb9 (loaded).
  hostConn2.socket.send(encodePlayerLoadedPacket(0));
  assert.equal(guestNpc.ownerSlot, 0, 'Guest restores Host NPC ownership after sending npcHandoff recovery');
  assert.equal(guestNpc.temporaryOwnerFrom, undefined);
  assert.equal(restoredHostNpc.ownerSlot, 0);
  assert.equal(restoredHostNpc.hp, movedState.hp, 'Host inherits updated NPC HP from Guest');
  assert.notEqual(restoredHostNpc.hp, preLoadedSpawnHp);
  assert.deepEqual([restoredHostNpc.x, restoredHostNpc.y, restoredHostNpc.z], [movedState.x, movedState.y, movedState.z]);

  hostConn2.socket.disconnect();
  guestConn.socket.disconnect();
});

test('2-peer Sector 0x0c12/0x0c13 exchange stays healthy over extended time and never fires 0x2b4a', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  hostCombat.updateConnectedSlots([0, 1]);
  guestCombat.updateConnectedSlots([0, 1]);
  const relayDeliver = (from, to) => {
    for (const pkt of from.takeOutboundMatchPackets()) {
      to.applyMatchPacket(pkt);
      // Mirror sector.js applyMatchPacket immediate flush so 0x0c13 replies are delivered without waiting for rAF.
      for (const reply of to.takeOutboundMatchPackets()) from.applyMatchPacket(reply);
    }
  };
  for (let tick = 0; tick < 600; tick++) {
    hostCombat.step(1 / 30);
    guestCombat.step(1 / 30);
    relayDeliver(hostCombat, guestCombat);
    relayDeliver(guestCombat, hostCombat);
  }
  assert.equal(hostCombat.time >= 19.9, true);
  assert.equal(hostCombat.allRemoteLinksStale, false);
  assert.equal(guestCombat.allRemoteLinksStale, false);
  assert.equal(hostCombat.takeNetSysStateReports().length, 0);
  assert.equal(guestCombat.takeNetSysStateReports().length, 0);
  assert.ok(hostCombat.remotePlayers.get(1).lastPongAt > 18000);
  assert.ok(guestCombat.remotePlayers.get(0).lastPongAt > 18000);
});

test('background-throttled / rAF-paused peer neither triggers nor suffers false 0x2b4a self-eviction on focus resume', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  hostCombat.updateConnectedSlots([0, 1]);
  guestCombat.updateConnectedSlots([0, 1]);

  // Guest tab is backgrounded (rAF paused, step() does not run) while Host steps past the 15s grace period.
  // Guest still receives WS onmessage (applyMatchPacket) and flushes 0x0c13 immediately.
  for (let tick = 0; tick < 600; tick++) {
    hostCombat.step(1 / 30);
    for (const pkt of hostCombat.takeOutboundMatchPackets()) {
      guestCombat.applyMatchPacket(pkt);
      for (const reply of guestCombat.takeOutboundMatchPackets()) hostCombat.applyMatchPacket(reply);
    }
  }
  assert.equal(hostCombat.allRemoteLinksStale, false);
  assert.equal(hostCombat.takeNetSysStateReports().length, 0);
  assert.ok(hostCombat.remotePlayers.get(1).lastPongAt > 18000);

  // Even if Guest's WS onmessage was also stalled by browser throttling for > 2s, active WS presence prevents false kick.
  hostCombat.applyMatchPacket(encodePeerPongPacket({ slot: 1, timestamp: 1000 }));
  for (let i = 0; i < 6; i++) {
    hostCombat.step(1.0);
    hostCombat.applyMatchPacket(encodePeerPongPacket({ slot: 1, timestamp: Math.floor(hostCombat.time * 1000) - 3500 }));
  }
  assert.equal(hostCombat.allRemoteLinksStale, false);
  assert.equal(hostCombat.takeNetSysStateReports().length, 0);

  // Guest regains focus and resumes stepping past 15s: neither tab self-evicts.
  for (let tick = 0; tick < 500; tick++) {
    guestCombat.step(1 / 30);
    for (const pkt of guestCombat.takeOutboundMatchPackets()) {
      hostCombat.applyMatchPacket(pkt);
      for (const reply of hostCombat.takeOutboundMatchPackets()) guestCombat.applyMatchPacket(reply);
    }
  }
  assert.equal(guestCombat.allRemoteLinksStale, false);
  assert.equal(guestCombat.takeNetSysStateReports().length, 0);
});

test('wsDisconnected peer during reload-recovery and local WS disconnect never cause surviving peer to self-evict', () => {
  const { hostCombat } = makeCombatPair();
  hostCombat.updateConnectedSlots([0, 1]);
  const remoteGuest = hostCombat.remotePlayers.get(1);

  // Peer closes WS for reload-recovery: surviving Host must not mark linkStale or queue 0x2b4a past 15s.
  hostCombat.updateConnectedSlots([0]);
  assert.equal(remoteGuest.wsDisconnected, true);
  hostCombat.time = 20;
  hostCombat.step(0.05);
  assert.equal(remoteGuest.linkStale, false);
  assert.equal(hostCombat.allRemoteLinksStale, false);
  assert.equal(hostCombat.takeNetSysStateReports().length, 0);

  // Local WS disconnect (null presence) also never self-evicts.
  hostCombat.updateConnectedSlots(null);
  assert.equal(hostCombat.localWsDisconnected, true);
  hostCombat.time = 25;
  hostCombat.step(0.05);
  assert.equal(hostCombat.allRemoteLinksStale, false);
  assert.equal(hostCombat.takeNetSysStateReports().length, 0);

  // Peer reconnects and loads: gets fresh 15s grace window even if tested without relay presence later.
  hostCombat.updateConnectedSlots([0, 1]);
  assert.equal(hostCombat.localWsDisconnected, false);
  assert.equal(remoteGuest.wsDisconnected, false);
  assert.equal(remoteGuest.livenessGraceStartMs, 25050);
  hostCombat.connectedPeerSlots = null;
  hostCombat.time = 30;
  hostCombat.step(0.05);
  assert.equal(remoteGuest.linkStale, false);
});

test('genuine broken/unresponsive link still triggers nativePeerLinkStale and 0x2b4a without relay presence', () => {
  const { hostCombat } = makeCombatPair();
  const remoteGuest = hostCombat.remotePlayers.get(1);
  // Without ws-relay presence (connectedPeerSlots === null), native 0x593780/0x592ad0 behavior holds.
  assert.equal(hostCombat.connectedPeerSlots, null);
  hostCombat.time = 16;
  hostCombat.step(0.05);
  assert.equal(remoteGuest.linkStale, true);
  assert.equal(hostCombat.allRemoteLinksStale, true);
  const reports = hostCombat.takeNetSysStateReports();
  assert.equal(reports.length, 1);
  assert.equal(reports[0].reason, 3);
  assert.equal(reports[0].peerSlot, 1);

  // Live incoming non-pong packets also refresh liveness silence window.
  remoteGuest.lastPacketAt = 20000;
  for (let i = 0; i < NATIVE_PEER_RTT_WINDOW; i++) remoteGuest.rttSamples[i] = { valid: true, rttMs: 30 };
  assert.equal(nativePeerLinkStale(remoteGuest, 20000 + NATIVE_PEER_SILENCE_MS, 0), false);
});

test('RoomMatchRelay routes peer-presence using room.number before createSector mounts SectorCombat', () => {
  function encodeMaskedWsFrame(payload, opcode = 0x2) {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    const len = buf.length;
    const headerLen = len < 126 ? 2 : 4;
    const out = Buffer.allocUnsafe(headerLen + 4 + len);
    out[0] = 0x80 | (opcode & 0x0f);
    if (len < 126) out[1] = 0x80 | len;
    else { out[1] = 0x80 | 126; out.writeUInt16BE(len, 2); }
    const mask = Buffer.from([1, 2, 3, 4]);
    mask.copy(out, headerLen);
    for (let i = 0; i < len; i++) out[headerLen + 4 + i] = buf[i] ^ mask[i & 3];
    return out;
  }

  // Real GameConnection rooms only have room.number (no room.id!).
  const roomPlayers = [{ slot: 0, host: true, name: 'Host' }, { slot: 1, host: false, name: 'Guest' }];
  const sessionMap = new Map([
    ['t0', { game: Object.assign(new EventEmitter(), { connected: true, room: null, sector: null }) }],
    ['t1', { game: Object.assign(new EventEmitter(), { connected: true, room: null, sector: null }) }],
  ]);
  const relay = new RoomMatchRelay({
    require: token => sessionMap.get(token),
    state: token => ({ room: sessionMap.get(token).game.room, sector: sessionMap.get(token).game.sector }),
  });

  function openLobbySocket(token) {
    const serverSocket = new EventEmitter();
    serverSocket.destroyed = false;
    serverSocket.writable = true;
    serverSocket.destroy = () => { serverSocket.destroyed = true; serverSocket.writable = false; serverSocket.emit('close'); };
    let rx = Buffer.alloc(0), upgraded = false;
    const clientParser = new WsFrameParser();
    const ws = new EventTarget();
    ws.readyState = 1;
    ws.binaryType = 'arraybuffer';
    ws.send = data => {
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
      serverSocket.emit('data', encodeMaskedWsFrame(buf, typeof data === 'string' ? 0x1 : 0x2));
    };
    ws.close = () => { ws.readyState = 3; serverSocket.destroy(); ws.dispatchEvent(new Event('close')); };
    serverSocket.write = chunk => {
      rx = Buffer.concat([rx, Buffer.from(chunk)]);
      if (!upgraded) {
        const end = rx.indexOf('\r\n\r\n');
        if (end === -1) return true;
        rx = rx.subarray(end + 4);
        upgraded = true;
      }
      if (!rx.length) return true;
      const frames = clientParser.push(rx);
      rx = Buffer.alloc(0);
      for (const frame of frames) {
        if (frame.opcode === 0x1) ws.dispatchEvent(new MessageEvent('message', { data: frame.payload.toString('utf8') }));
      }
      return true;
    };
    let cachedSlots = null;
    const socket = createMatchSocket({
      openSocket: () => ws,
      onPacket: () => {},
      onPresence: slots => { cachedSlots = Array.isArray(slots) ? slots : null; },
      onState: () => {},
      retryMs: 60000,
    });
    socket.connect();
    relay.acceptUpgrade({
      url: '/api/client/match-ws',
      headers: { host: '127.0.0.1:8080', origin: 'http://127.0.0.1:8080', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', authorization: `Bearer ${token}` },
    }, serverSocket);
    return { socket, getCachedSlots: () => cachedSlots };
  }

  // Both clients connect in the lobby before joining a room.
  const hostConn = openLobbySocket('t0');
  const guestConn = openLobbySocket('t1');
  assert.equal(hostConn.getCachedSlots(), null);
  assert.equal(guestConn.getCachedSlots(), null);

  // Host creates room 700 (0x2f28) and Guest joins room 700 (0x2f28), then Sector starts (0x2ef3).
  sessionMap.get('t0').game.room = { number: 700, ownSlot: 0, players: [roomPlayers[0]] };
  sessionMap.get('t0').game.emit('frame', { commandId: 0x2f28 });
  sessionMap.get('t1').game.room = { number: 700, ownSlot: 1, players: roomPlayers };
  sessionMap.get('t1').game.emit('frame', { commandId: 0x2f28 });
  sessionMap.get('t0').game.room.players = roomPlayers;
  const sectorState = { run: 15, phase: 'playing', playStartedAt: Date.now() - 2000 };
  sessionMap.get('t0').game.sector = sectorState;
  sessionMap.get('t1').game.sector = sectorState;
  sessionMap.get('t0').game.emit('frame', { commandId: 0x2ef3 });
  sessionMap.get('t1').game.emit('frame', { commandId: 0x2ef3 });

  // Both cached presence lists have [0, 1] before SectorCombat mounts!
  assert.deepEqual(hostConn.getCachedSlots(), [0, 1]);
  assert.deepEqual(guestConn.getCachedSlots(), [0, 1]);

  // Seeding SectorCombat with cached slots prevents String 28 even with stalled pongs past 15s.
  const { hostCombat } = makeCombatPair();
  hostCombat.updateConnectedSlots(hostConn.getCachedSlots());
  assert.deepEqual([...hostCombat.connectedPeerSlots], [0, 1]);
  hostCombat.time = 25;
  hostCombat.step(0.05);
  assert.equal(hostCombat.allRemoteLinksStale, false);
  assert.equal(hostCombat.takeNetSysStateReports().length, 0);

  hostConn.socket.disconnect();
  guestConn.socket.disconnect();
});

test('createSector background 30Hz ticker steps Host NPC AI and Guest combat/0x0c44 hits when rAF stalls, without double-stepping on focus resume', async t => {
  class Element extends EventTarget {
    children = []; style = {}; dataset = {}; attributes = new Map();
    append(...children) { for (const child of children) { child.parent = this; this.children.push(child); } }
    setAttribute(key, value) { this.attributes.set(key, value); }
    getAttribute(key) { return this.attributes.get(key); }
    remove() { if (this.parent) this.parent.children = this.parent.children.filter(child => child !== this); }
    replaceChildren(...children) { this.children = []; this.append(...children); }
    focus() {}
  }
  const events = new EventTarget();
  events.createElement = () => new Element();
  events.hidden = false;
  const root = new URL('../../', import.meta.url);
  let wallNow = 10000;
  const rafFns = [];
  let hostBgTick = null, guestBgTick = null;
  let hostBgStopped = 0, guestBgStopped = 0;

  const globals = {
    document: events,
    window: new EventTarget(),
    devicePixelRatio: 1,
    Image: class { async decode() {} },
    cancelAnimationFrame: () => {},
    requestAnimationFrame: fn => {
      if (!rafFns.includes(fn)) rafFns.push(fn);
      return rafFns.indexOf(fn) + 1;
    },
    fetch: async path => {
      const url = new URL(path, 'http://localhost');
      if (url.pathname === '/asset') return new Response(readFileSync(new URL('assets/game-data/' + url.searchParams.get('path'), root)));
      const name = url.searchParams.get('name');
      return new Response(readFileSync(new URL(name ? 'assets/meshes/' + name : 'web' + url.pathname, root)));
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  t.mock.method(performance, 'now', () => wallNow);
  t.mock.method(Date, 'now', () => wallNow);
  for (const loader of [THREE.TextureLoader, DDSLoader, TGALoader]) {
    t.mock.method(loader.prototype, 'loadAsync', async () => new THREE.Texture());
  }

  const slotGear = [1110100, 1120100, 1130100, 3010180, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const makeChar = name => ({
    name, type: 1, level: 10, hp: 1000, speed: 1000, attackMin: 30, attackMax: 35,
    preparationSpeed: 0, alternateChance: 0, transformedAttackMin: 30, transformedAttackMax: 35,
    guardReduction: 0, criticalChance: 0, evade: 0, transformGaugeCapacity: 1000,
    transDefense: 0, transBotAttack: 0, activeSkill: 0, revivalPack: 0, rangeAttack: 1000,
    equipment: slotGear,
  });
  const roomPlayers = [
    { slot: 0, host: true, name: 'Host', type: 1, level: 10, hp: 1000, equipment: slotGear },
    { slot: 1, host: false, name: 'Guest', type: 1, level: 10, hp: 1000, equipment: slotGear },
  ];
  const hostOut = [], guestOut = [];
  let hostDraws = 0, guestDraws = 0;
  let hostCombatRef = null, guestCombatRef = null;
  const origStepPlayer = SectorCombat.prototype.stepPlayer;
  t.mock.method(SectorCombat.prototype, 'stepPlayer', function (ctrl, dt) {
    if (this.localPlayerSlot === 0 && !hostCombatRef) hostCombatRef = this;
    if (this.localPlayerSlot === 1 && !guestCombatRef) guestCombatRef = this;
    return origStepPlayer.call(this, ctrl, dt);
  });

  const hostMount = new Element(), guestMount = new Element();
  let hostView, guestView;
  hostView = createSector(hostMount, {
    character: makeChar('Host'), roomPlayer: roomPlayers[0], roomPlayers,
    mapRecord: { mode: 1, wireId: 0, level: 1, name: 'Training Camp' },
    initialConnectedSlots: [0, 1],
    sendMatchPacket: pkt => hostOut.push(pkt),
    audio: { updateFrame() {} },
    createBackgroundTicker: fn => { hostBgTick = fn; return () => { hostBgStopped++; }; },
    createRenderer: () => ({ domElement: new Element(), setSize() {}, setPixelRatio() {}, dispose() {}, forceContextLoss() {}, render() { hostDraws++; } }),
  });
  guestView = createSector(guestMount, {
    character: makeChar('Guest'), roomPlayer: roomPlayers[1], roomPlayers,
    mapRecord: { mode: 1, wireId: 0, level: 1, name: 'Training Camp' },
    initialConnectedSlots: [0, 1],
    sendMatchPacket: pkt => guestOut.push(pkt),
    audio: { updateFrame() {} },
    createBackgroundTicker: fn => { guestBgTick = fn; return () => { guestBgStopped++; }; },
    createRenderer: () => ({ domElement: new Element(), setSize() {}, setPixelRatio() {}, dispose() {}, forceContextLoss() {}, render() { guestDraws++; } }),
  });

  try {
    const hostWaitBox = hostMount.children.find(node => node.className === 'sector-wait-box');
    const guestWaitBox = guestMount.children.find(node => node.className === 'sector-wait-box');
    assert.equal(hostWaitBox.hidden, false, 'Native wait box displays immediately during local asset loading');
    await Promise.all([hostView.ready, guestView.ready]);
    assert.equal(hostWaitBox.hidden, false, 'A locally ready host can see that the guest is pending');
    assert.equal(guestWaitBox.hidden, false);
    hostView.applyMatchPacket(encodePlayerLoadedPacket(1));
    assert.equal(hostWaitBox.hidden, false, 'Native wait box remains visible with loaded names until server start (0x2f24)');
    hostView.start(wallNow, 0);
    guestView.start(wallNow, 0);
    assert.equal(hostMount.children.includes(hostWaitBox), false, 'Server start removes the host wait box');
    assert.equal(guestMount.children.includes(guestWaitBox), false, 'Server start removes the window even without a peer readiness packet');
    const [paintHost, paintGuest] = rafFns;

    // 1. Both tabs tick normally via rAF; calling bgTick immediately (<80ms) must NOT double-step.
    paintHost(wallNow);
    paintGuest(wallNow);
    const drawsBeforeBg = hostDraws;
    wallNow += 34;
    paintHost(wallNow);
    paintGuest(wallNow);
    const hostSecondsBefore = Number(hostMount.children[0].children[0].dataset.seconds);
    hostBgTick();
    guestBgTick();
    wallNow += 1;
    paintHost(wallNow);
    assert.equal(Number(hostMount.children[0].children[0].dataset.seconds), hostSecondsBefore, 'bgTick within <80ms of rAF does not double-step');
    assert.equal(hostDraws, drawsBeforeBg + 2);

    // 2. Host tab becomes occluded/unfocused (rAF stops, document.hidden = true) while Guest stays focused.
    //    Place Guest within NPC aggro range so Host's background ticker drives NPC AI & sends packets.
    events.hidden = true;
    const drawsWhileHidden = hostDraws;
    hostOut.length = 0;
    guestOut.length = 0;
    const hostCanvas = hostMount.children[0].children[0];
    const targetEnemy = hostCombatRef.enemies.find(e => e.active && e.id < 128 && !e.isObject);
    const beforeEnemyPos = { x: targetEnemy.x, z: targetEnemy.z };
    hostView.applyMatchPacket(encodePlayerActionPacket({
      slot: 1, group: 0, direction: 0,
      position: [targetEnemy.x, targetEnemy.y, targetEnemy.z + 120],
      velocity: [0, 0, 0], actionSerial: 1,
    }));
    const hostPacketKinds = [];
    wallNow += 90;
    hostBgTick();
    for (let i = 0; i < 45; i++) {
      wallNow += 33;
      hostBgTick();
      for (const pkt of hostOut.splice(0)) {
        const dec = decodeNativeMatchPacket(pkt);
        if (dec) hostPacketKinds.push(dec.kind);
        guestView.applyMatchPacket(pkt);
      }
      paintGuest(wallNow);
      for (const pkt of guestOut.splice(0)) hostView.applyMatchPacket(pkt);
    }
    assert.equal(hostDraws, drawsWhileHidden, 'hidden Host skips wasted WebGL renders');
    assert.ok(hostOut.length === 0);

    // Refocus Host: renderFrame runs cleanly without a 30-tick burst or double-step.
    events.hidden = false;
    wallNow += 33;
    paintHost(wallNow);
    const hostSecondsAfter = Number(hostCanvas.dataset.seconds);
    assert.ok(hostSecondsAfter - hostSecondsBefore > 1.3 && hostSecondsAfter - hostSecondsBefore < 1.8, 'elapsed advances smoothly at 30Hz via background ticker without double-stepping');
    assert.ok(targetEnemy.x !== beforeEnemyPos.x || targetEnemy.z !== beforeEnemyPos.z, 'Host NPC AI kept moving while Host rAF was stalled');
    assert.ok(hostPacketKinds.includes('npc-target') || hostPacketKinds.includes('npc-action'), 'Host background ticker emitted NPC AI packets while rAF stalled');

    // 3. Guest tab becomes occluded/unfocused while Host stays focused: Guest background ticker keeps
    //    processing Host NPC attacks, detecting victim-authored melee contact (0x0c44), and sending 0x0c13 pongs.
    const guestEnemy = guestCombatRef.enemies.find(e => e.id === targetEnemy.id);
    Object.assign(guestCombatRef.player, { x: guestEnemy.x, y: guestEnemy.y, z: guestEnemy.z + 20 });
    Object.assign(hostCombatRef.remotePlayers.get(1), { x: targetEnemy.x, y: targetEnemy.y, z: targetEnemy.z + 20 });
    events.hidden = true;
    guestOut.length = 0;
    const guestPacketKinds = [];
    wallNow += 90;
    guestBgTick();
    for (let i = 0; i < 60; i++) {
      wallNow += 33;
      paintHost(wallNow);
      for (const pkt of hostOut.splice(0)) guestView.applyMatchPacket(pkt);
      guestBgTick();
      for (const pkt of guestOut.splice(0)) {
        const dec = decodeNativeMatchPacket(pkt);
        if (dec) guestPacketKinds.push(dec.kind);
      }
    }
    assert.ok(guestPacketKinds.includes('peer-pong'), 'occluded Guest keeps answering 0x0c12 with 0x0c13');
    assert.ok(guestPacketKinds.includes('player-action'), 'occluded Guest keeps broadcasting 30Hz player poses');
    assert.ok(guestPacketKinds.includes('npc-player-hit'), 'occluded Guest keeps running victim-authored melee contact and sending 0x0c44');
  } finally {
    hostView.dispose();
    guestView.dispose();
    assert.equal(hostBgStopped, 1, 'Host background ticker cleans up on dispose');
    assert.equal(guestBgStopped, 1, 'Guest background ticker cleans up on dispose');
  }
});

test('owner NPC jump does not re-emit 0x0c36 on periodic 6-tick cadence and remote ignores duplicate jump serials', () => {
  const dt = 1 / 30;
  const hostSim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], motion: hs.motion });
  const hostCombat = new SectorCombat(sector, flatWorld, hostSim,
    { hp: 500, attackMin: 50, attackMax: 50, guardReduction: 1000, criticalChance: 0, evade: 0, transDefense: 0 },
    hs, enemyFiles, { random: () => 0.5, progression: false, localPlayerSlot: 0, hostSlot: 0, remotePlayers: [{ slot: 1, hp: 500 }] });
  const guestSim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], motion: hs.motion });
  const guestCombat = new SectorCombat(sector, flatWorld, guestSim,
    { hp: 500, attackMin: 50, attackMax: 50, guardReduction: 1000, criticalChance: 0, evade: 0, transDefense: 0 },
    hs, enemyFiles, { random: () => 0.5, progression: false, localPlayerSlot: 1, hostSlot: 0, remotePlayers: [{ slot: 0, hp: 500 }] });

  const hostEnemy = hostCombat.enemies.find(e => e.active);
  const guestEnemy = guestCombat.enemies.find(e => e.id === hostEnemy.id);
  hostCombat.takeOutboundMatchPackets();

  assert.equal(hostCombat.startJump(hostEnemy, 0, 4, 99), true);
  const initialPackets = hostCombat.takeOutboundMatchPackets().map(b => decodeNativeMatchPacket(b));
  assert.equal(initialPackets.filter(p => p?.kind === 'npc-jump').length, 1);

  for (const pkt of initialPackets) {
    // Re-apply initial jump packet twice; second one must not reset flight.age.
    guestCombat.applyMatchPacket(encodeNpcJumpPacket({
      slot: 0, npcId: hostEnemy.id, direction: 0, position: [hostEnemy.x, hostEnemy.y, hostEnemy.z],
      selector: 0, actionSerial: hostEnemy.actionSerial, attackFrame: 99,
    }));
  }
  guestCombat.step(dt * 3);
  const ageBeforeDup = guestEnemy.flight.age;
  guestCombat.applyMatchPacket(encodeNpcJumpPacket({
    slot: 0, npcId: hostEnemy.id, direction: 0, position: [hostEnemy.x, hostEnemy.y, hostEnemy.z],
    selector: 0, actionSerial: hostEnemy.actionSerial, attackFrame: 99,
  }));
  assert.equal(guestEnemy.flight.age, ageBeforeDup);

  // Advance host 10 ticks while jumping: periodic cadence must emit npc-action (0x0c3f), never a second npc-jump (0x0c36).
  const laterKinds = [];
  for (let i = 0; i < 10; i++) {
    hostCombat.step(dt);
    for (const b of hostCombat.takeOutboundMatchPackets()) {
      const dec = decodeNativeMatchPacket(b);
      if (dec) laterKinds.push(dec.kind);
    }
  }
  assert.equal(laterKinds.includes('npc-jump'), false);
});

test('Batch 1 E2E via RoomMatchRelay: lethal punch knocks enemy back and lands far away on peer screen before death 22', () => {
  const { hostCombat, guestCombat } = makeCombatPair();
  const { flush } = wireRelayPair(hostCombat, guestCombat);

  // Case A: 0x0c43 arrives before Java 0x2f25 confirmNpcDefeats (and 0x0c3f pose updates must not clobber dying).
  const [hostNpc, hostNpc2] = hostCombat.enemies.filter(e => e.active && e.id < 128 && !e.isObject && e.ownerSlot === 0);
  const guestNpc = guestCombat.enemies.find(e => e.id === hostNpc.id);
  assert.ok(hostNpc && hostNpc2 && guestNpc);

  hostNpc.x = guestNpc.x = 0;
  hostNpc.z = guestNpc.z = -100;
  hostNpc.y = guestNpc.y = hostNpc.baseY = guestNpc.baseY = 0;
  hostCombat.player.facing = 0; // facing -Z toward enemy
  const startZ = guestNpc.z;

  hostCombat.hurtEnemy(hostNpc, hostNpc.hp);
  flush();
  guestCombat.confirmNpcDefeats([guestNpc.id], { [guestNpc.id]: 0 });
  assert.equal(guestNpc.state, 'dying');
  assert.equal(guestNpc.group, 17);
  assert.ok(guestNpc.recoil, 'peer should initialize enemy.recoil for lethal knockback');

  for (let i = 0; i < 40 && guestNpc.state === 'dying'; i++) {
    hostCombat.step(1 / 30);
    flush();
    guestCombat.step(1 / 30);
  }
  assert.equal(guestNpc.state, 'death');
  assert.equal(guestNpc.group, 22);
  assert.ok(Math.abs(guestNpc.z - startZ) > 50, `expected peer enemy to fly back from ${startZ}, got z=${guestNpc.z}`);
  assert.ok(Math.abs(guestNpc.z - hostNpc.z) < 10, `expected peer enemy z=${guestNpc.z} to match host z=${hostNpc.z}`);

  // Case B: 0x0c3f (group 17) arrives, then fast Java 0x2f25 confirmNpcDefeats arrives before 0x0c43.
  const guestNpc2 = guestCombat.enemies.find(e => e.id === hostNpc2.id);
  hostNpc2.x = guestNpc2.x = 0;
  hostNpc2.z = guestNpc2.z = -100;
  hostNpc2.y = guestNpc2.y = hostNpc2.baseY = guestNpc2.baseY = 0;
  const startZ2 = guestNpc2.z;

  guestCombat.applyMatchPacket(encodeNpcActionPacket({
    slot: 0, npcId: hostNpc2.id, group: 17, direction: 0, position: [0, 0, startZ2], actionSerial: 50,
  }));
  assert.equal(guestNpc2.state, 'hurt');
  guestCombat.confirmNpcDefeats([guestNpc2.id], { [guestNpc2.id]: 0 });
  assert.equal(guestNpc2.state, 'dying');
  assert.equal(guestNpc2.group, 17);
  assert.ok(guestNpc2.recoil);

  for (let i = 0; i < 40 && guestNpc2.state === 'dying'; i++) {
    guestCombat.step(1 / 30);
  }
  assert.equal(guestNpc2.state, 'death');
  assert.equal(guestNpc2.group, 22);
  assert.ok(Math.abs(guestNpc2.z - startZ2) > 15, `expected peer enemy2 to fly back from ${startZ2}, got z=${guestNpc2.z}`);
});

test('3-peer RoomMatchRelay staggered WS disconnect & out-of-order reconnect keeps npcHandoff atomic', () => {
  function encodeMaskedWsFrame(payload, opcode = 0x2) {
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    const len = buf.length;
    const headerLen = len < 126 ? 2 : 4;
    const out = Buffer.allocUnsafe(headerLen + 4 + len);
    out[0] = 0x80 | (opcode & 0x0f);
    if (len < 126) out[1] = 0x80 | len;
    else { out[1] = 0x80 | 126; out.writeUInt16BE(len, 2); }
    const mask = Buffer.from([1, 2, 3, 4]);
    mask.copy(out, headerLen);
    for (let i = 0; i < len; i++) out[headerLen + 4 + i] = buf[i] ^ mask[i & 3];
    return out;
  }

  function makeThreePeerCombats() {
    const world = flatWorld;
    const specs = [
      { slot: 0, spawn: [0, 0, 0], name: 'Peer0' },
      { slot: 1, spawn: [120, 0, 0], name: 'Peer1' },
      { slot: 2, spawn: [240, 0, 0], name: 'Peer2' },
    ];
    return specs.map(s => {
      const sim = new SectorSimulation(world, { spawn: s.spawn, speed: 1000, motion: hs.motion });
      const ch = makePlayerChar({ name: s.name });
      return new SectorCombat(sector, world, sim, ch, hs, enemyFiles, {
        transformGaugeContract: labelContract.mainHud.transformGauge,
        transformationRules: transformRules,
        transformedModel: hsTransformed,
        localPlayerSlot: s.slot,
        hostSlot: 0,
        fieldGunBullets: fieldGunAssets.bullets,
        bulletEffects: bulletEffectAssets,
        remotePlayers: specs.filter(o => o.slot !== s.slot).map(o => ({
          slot: o.slot, name: o.name, type: 1, level: 10, hp: 500, x: o.spawn[0], y: 0, z: 0,
        })),
      });
    });
  }

  const roomPlayers = [
    { slot: 0, host: true, name: 'Peer0' },
    { slot: 1, host: false, name: 'Peer1' },
    { slot: 2, host: false, name: 'Peer2' },
  ];
  const sectorState = { run: 42, phase: 'playing', playStartedAt: Date.now() - 2000 };
  const sessionMap = new Map([
    ['t0', { game: Object.assign(new EventEmitter(), { connected: true, room: { id: 701, number: 701, ownSlot: 0, players: roomPlayers }, sector: sectorState }) }],
    ['t1', { game: Object.assign(new EventEmitter(), { connected: true, room: { id: 701, number: 701, ownSlot: 1, players: roomPlayers }, sector: sectorState }) }],
    ['t2', { game: Object.assign(new EventEmitter(), { connected: true, room: { id: 701, number: 701, ownSlot: 2, players: roomPlayers }, sector: sectorState }) }],
  ]);
  const relay = new RoomMatchRelay({
    require: token => sessionMap.get(token),
    state: token => ({ room: sessionMap.get(token).game.room, sector: sessionMap.get(token).game.sector }),
  });

  function openRelayClientSocket(token, combatGetter) {
    const serverSocket = new EventEmitter();
    serverSocket.destroyed = false;
    serverSocket.writable = true;
    serverSocket.destroy = () => {
      if (serverSocket.destroyed) return;
      serverSocket.destroyed = true;
      serverSocket.writable = false;
      serverSocket.emit('close');
    };
    let rx = Buffer.alloc(0);
    let upgraded = false;
    const clientParser = new WsFrameParser();
    const ws = new EventTarget();
    ws.readyState = 1;
    ws.binaryType = 'arraybuffer';
    ws.send = data => {
      if (ws.readyState !== 1 || serverSocket.destroyed) return;
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : Buffer.from(data);
      serverSocket.emit('data', encodeMaskedWsFrame(buf, typeof data === 'string' ? 0x1 : 0x2));
    };
    ws.close = () => {
      if (ws.readyState === 3) return;
      ws.readyState = 3;
      serverSocket.destroy();
      ws.dispatchEvent(new Event('close'));
    };
    serverSocket.write = chunk => {
      rx = Buffer.concat([rx, Buffer.from(chunk)]);
      if (!upgraded) {
        const end = rx.indexOf('\r\n\r\n');
        if (end === -1) return true;
        rx = rx.subarray(end + 4);
        upgraded = true;
      }
      if (!rx.length) return true;
      const frames = clientParser.push(rx);
      rx = Buffer.alloc(0);
      for (const frame of frames) {
        if (frame.opcode === 0x1) ws.dispatchEvent(new MessageEvent('message', { data: frame.payload.toString('utf8') }));
        else if (frame.opcode === 0x2) {
          const ab = frame.payload.buffer.slice(frame.payload.byteOffset, frame.payload.byteOffset + frame.payload.byteLength);
          ws.dispatchEvent(new MessageEvent('message', { data: ab }));
        }
      }
      return true;
    };
    const socket = createMatchSocket({
      openSocket: () => ws,
      onPacket: data => {
        const combat = combatGetter();
        const bytes = new Uint8Array(data);
        const pkt = combat?.applyMatchPacket(bytes);
        if (pkt && combat?.remotePlayers.has(pkt.slot)) {
          const handoff = combat.hasTemporaryNpcHandoffFor(pkt.slot);
          if (pkt.kind === 'loaded' || handoff) {
            socket.send(JSON.stringify({
              type: 'sector-recovery',
              targetSlot: pkt.slot,
              run: sectorState.run,
              state: combat.matchRecoverySnapshot(handoff ? { handoffToSlot: pkt.slot } : {}),
            }));
          }
          if (handoff || pkt.kind === 'loaded' || !combat.remotePlayers.get(pkt.slot)?.wsDisconnected) {
            combat.finishTemporaryNpcHandoff(pkt.slot);
          }
        }
      },
      onRecovery: msg => combatGetter()?.applyMatchRecovery(msg.slot, msg.state),
      onPresence: slots => { if (Array.isArray(slots)) combatGetter()?.updateConnectedSlots(slots); },
      onState: () => {},
      retryMs: 60000,
    });
    socket.connect();
    relay.acceptUpgrade({
      url: '/api/client/match-ws',
      headers: {
        host: '127.0.0.1:8080',
        origin: 'http://127.0.0.1:8080',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        authorization: `Bearer ${token}`,
      },
    }, serverSocket);
    return { socket, serverSocket };
  }

  let [c0, c1, c2] = makeThreePeerCombats();
  const [npcA, npcB] = c2.enemies.filter(e => e.active && e.id < 128 && !e.isObject);
  assert.ok(npcA && npcB && npcA.id !== npcB.id);
  // Assign distinct original owners: npcA -> slot 0, npcB -> slot 1
  for (const c of [c0, c1, c2]) {
    c.enemies.find(e => e.id === npcA.id).ownerSlot = 0;
    c.enemies.find(e => e.id === npcB.id).ownerSlot = 1;
  }

  const conn0 = openRelayClientSocket('t0', () => c0);
  const conn1 = openRelayClientSocket('t1', () => c1);
  const conn2 = openRelayClientSocket('t2', () => c2);

  // 1. Slot 0 drops WS -> Slot 1 inherits npcA (temporaryOwnerFrom = 0)
  conn0.socket.disconnect();
  assert.equal(c1.enemies.find(e => e.id === npcA.id).ownerSlot, 1);
  assert.equal(c1.enemies.find(e => e.id === npcA.id).temporaryOwnerFrom, 0);
  assert.equal(npcA.ownerSlot, 1);
  assert.equal(npcA.temporaryOwnerFrom, 0);

  // 2. Slot 1 drops WS before Slot 0 returns -> Slot 2 inherits both npcA (temporaryOwnerFrom=0) and npcB (temporaryOwnerFrom=1)
  conn1.socket.disconnect();
  assert.equal(npcA.ownerSlot, 2);
  assert.equal(npcA.temporaryOwnerFrom, 0);
  assert.equal(npcB.ownerSlot, 2);
  assert.equal(npcB.temporaryOwnerFrom, 1);

  npcA.hp = Math.max(10, npcA.hp - 35);
  npcA.x = 77; npcA.z = -120;
  npcB.hp = Math.max(10, npcB.hp - 50);
  npcB.x = -88; npcB.z = -160;

  // 3. Slot 1 rejoins FIRST (out of order!) with fresh SectorCombat while Slot 0 is still disconnected
  c1 = makeThreePeerCombats()[1];
  c1.enemies.find(e => e.id === npcA.id).ownerSlot = 0;
  c1.enemies.find(e => e.id === npcB.id).ownerSlot = 1;
  const conn1b = openRelayClientSocket('t1', () => c1);
  conn1b.socket.send(encodePlayerLoadedPacket(1));

  // Slot 2 must hand off ONLY npcB to Slot 1, and keep npcA (temporaryOwnerFrom=0)!
  assert.equal(npcB.ownerSlot, 1);
  assert.equal(npcB.temporaryOwnerFrom, undefined);
  assert.equal(npcA.ownerSlot, 2);
  assert.equal(npcA.temporaryOwnerFrom, 0);

  // Slot 1 must receive npcB's live HP/coords AND defer npcA ownership to Slot 2 (no split-brain!)
  const c1NpcA = c1.enemies.find(e => e.id === npcA.id);
  const c1NpcB = c1.enemies.find(e => e.id === npcB.id);
  assert.equal(c1NpcB.ownerSlot, 1);
  assert.equal(c1NpcB.hp, npcB.hp);
  assert.deepEqual([c1NpcB.x, c1NpcB.z], [npcB.x, npcB.z]);
  assert.equal(c1NpcA.ownerSlot, 2, 'rejoined Slot 1 must defer npcA ownership to Slot 2 instead of split-braining');
  assert.equal(c1NpcA.hp, npcA.hp);

  // 4. Now Slot 0 rejoins -> Slot 2 hands off npcA to Slot 0
  c0 = makeThreePeerCombats()[0];
  c0.enemies.find(e => e.id === npcA.id).ownerSlot = 0;
  c0.enemies.find(e => e.id === npcB.id).ownerSlot = 1;
  const conn0b = openRelayClientSocket('t0', () => c0);
  conn0b.socket.send(encodePlayerLoadedPacket(0));

  assert.equal(npcA.ownerSlot, 0);
  assert.equal(npcA.temporaryOwnerFrom, undefined);
  const c0NpcA = c0.enemies.find(e => e.id === npcA.id);
  assert.equal(c0NpcA.ownerSlot, 0);
  assert.equal(c0NpcA.hp, npcA.hp);
  assert.deepEqual([c0NpcA.x, c0NpcA.z], [npcA.x, npcA.z]);

  conn0b.socket.disconnect();
  conn1b.socket.disconnect();
  conn2.socket.disconnect();
});

test('remote player geared speed and wingRunAbility stay aligned in 30Hz prediction', () => {
  const world = flatWorld;
  const equipWithWing = Array(19).fill(0);
  equipWithWing[6] = 0x1001; // nonzero equipwing -> wingRunAbility = 1
  const gearedSpeed = 1450;

  const simHost = new SectorSimulation(world, {
    spawn: [0, 0, 0],
    speed: gearedSpeed,
    walkPerTick: hs.motion.nativeParameters['34'],
    runPerTick: hs.motion.nativeParameters['38'],
    motion: hs.motion,
  });
  const hostChar = makePlayerChar({ name: 'GearedHost', speed: gearedSpeed, equipment: equipWithWing, wingRunAbility: 1 });
  const hostCombat = new SectorCombat(sector, world, simHost, hostChar, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 0,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Observer', type: 1, level: 10, hp: 500, x: 120, y: 0, z: 0 }],
  });

  const simGuest = new SectorSimulation(world, { spawn: [120, 0, 0], speed: 1000, motion: hs.motion });
  const guestChar = makePlayerChar({ name: 'Observer' });
  const guestCombat = new SectorCombat(sector, world, simGuest, guestChar, hs, enemyFiles, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    localPlayerSlot: 1,
    hostSlot: 0,
    remotePlayers: [{
      slot: 0, name: 'GearedHost', type: 1, level: 10, hp: 500,
      speed: gearedSpeed,
      equipment: equipWithWing,
      normalModel: hs,
      transformedModel: hsTransformed,
      x: 0, y: 0, z: 0,
    }],
  });

  const remote0 = guestCombat.remotePlayers.get(0);
  assert.equal(remote0.speed, gearedSpeed);
  assert.equal(remote0.wingRunAbility, 1);

  // Local player runs with wing-run (group 75) and moves 6 ticks at 30 Hz
  hostCombat.stepPlayer({ up: true, run: true }, 1 / 30);
  hostCombat.step(1 / 30);
  assert.equal(hostCombat.player.group, 75);
  for (const pkt of hostCombat.takeOutboundMatchPackets()) guestCombat.applyMatchPacket(pkt);
  assert.equal(remote0.group, 75);

  for (let i = 0; i < 6; i++) {
    hostCombat.stepPlayer({ up: true, run: true }, 1 / 30);
    hostCombat.step(1 / 30);
    const pkts = hostCombat.takeOutboundMatchPackets();
    if (pkts.length) {
      for (const pkt of pkts) guestCombat.applyMatchPacket(pkt);
    } else {
      guestCombat.step(1 / 30);
    }
  }
  assert.ok(Math.abs(remote0.z - hostCombat.player.z) < 2, `expected geared wing-run z (${remote0.z}) to stay aligned with host (${hostCombat.player.z})`);
});

test('multiplayer block advance destroys non-owned surviving enemies via 19 -> 22 and ignores stale npc-action packets',()=>{
  const {hostCombat,guestCombat}=makeCombatPair();
  for(const c of [hostCombat,guestCombat]){
    const b0=c.sector.dungeon.blocks[0];
    c.sector={...c.sector,dungeon:{...c.sector.dungeon,blocks:[
      {...b0,trigger:[0],exceptional:[]},
      ...c.sector.dungeon.blocks.slice(1),
    ]}};
  }
  const guestSurvivor=guestCombat.enemies.find(e=>e.id===1);
  assert.equal(guestCombat.ownsNpc(guestSurvivor),false,'slot 1 does not own host-owned NPC 1');
  guestCombat.confirmNpcDefeats([0]);
  guestCombat.applyMatchPacket(encodeSectorBlockAdvancePacket(0,1));
  assert.equal(guestCombat.blockIndex,1);
  assert.equal(guestSurvivor.active,true);
  assert.equal(guestSurvivor.hp,0);
  assert.equal(guestSurvivor.state,'dying');
  assert.equal(guestSurvivor.group,19);
  assert.equal(guestSurvivor.blockCleanup,true);

  // A stale in-flight chase pose from the owner must not revive the dying survivor.
  const hostSurvivor=hostCombat.enemies.find(e=>e.id===1);
  hostCombat.setAction(hostSurvivor,'chase',2);
  for(const pkt of hostCombat.takeOutboundMatchPackets())guestCombat.applyMatchPacket(pkt);
  assert.equal(guestSurvivor.state,'dying');
  assert.equal(guestSurvivor.group,19);

  let sawDeath22=false;
  for(let tick=0;tick<200&&guestSurvivor.active;tick++){
    guestCombat.step(1/30);
    if(guestSurvivor.state==='death'&&guestSurvivor.group===22&&guestSurvivor.active)sawDeath22=true;
  }
  assert.equal(sawDeath22,true,'non-owned survivor plays action 22 before disappearing');
  assert.equal(guestSurvivor.active,false);
  assert.equal(guestSurvivor.state,'dead');
  assert.deepEqual(guestCombat.takeKillReports(),[]);
});
