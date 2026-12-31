import {koMonsterName as displayMonsterName} from './ko-world-text.js';
import {freezeVoidActor} from './sector-forward-lock.js';
import {npcDeathPlaybackRate} from './npc-death-rate.js';
import {SafeImageLoader} from './safe-image-loader.js';
import {koMapName} from './ko-text.js';
import * as THREE from 'three';
import {TGALoader} from 'three/addons/loaders/TGALoader.js';
import {SafeDDSLoader as DDSLoader} from './dds-safe-loader.js';
import {detectTextureFormat,fetchNativeTexture,nativeTextureQualityPath} from './texture-format.js';
import {makeWorld,SectorSimulation,SETTINGS,sectorMonsterSpawns,SectorInputTimeline,matchPlayerStart,sectorModelFile,sectorImageStem,sectorTitle,sectorMercenarySpawn,baseMercenarySpawns,nativeDynamicMapObjectDescriptors,transformDynamicObjectTracks,playerJumpAnimation,decodeBase64Track,resolveKinbeltScreenCameras} from './sector-simulation.js';
import {sectorEquippedParts,sectorPartFile,sectorEquippedModel} from './sector-equipment.js';
import {SectorCombat,DIRECTIONS,nativeFacingDirection,clipFrame,npcDisplayOffset,playerDisplayOffset,applySectorRecoveryState} from './sector-combat.js';
import {damageDigits,damageGlyphRects,DamageTimeline,combatLabelRect,combatLabelAnchor,monsterPlateState,monsterPlateRect,playerPlateState,playerPlateAnchor,playerPlateLayout,MainHudTimeline,updateMainHudHealthAccessibility,CombatLabelTimeline,sectorEndBannerFrame,SECTOR_END_BANNER_TICKS,SECTOR_END_BANNER_WIN_TICKS,SECTOR_END_BANNER_HOLD_MS,sectorDeathBannerFrame,sectorStageClearBannerFrame,shouldShowNonTerminalDeathBanner,sectorOffscreenRadarState,plateDisabledOverlayState,playerPlateTeamColor,sectorRevivalHud,sectorAbilityHud,drawAbilityCooldownSweep,sectorMercenaryCountLayout,sectorMercenaryHudPlate,sectorSpectatorHudState,resolveSectorAudioListener,nativeBattleObserverHud,nativeSpectatorCameraHud,nativeBaseCommandHud,isSpectatorCameraKey,resolveSpectatorSlot,FIELD_PACK_HUD_RECTS,nativeFieldPackHud} from './sector-feedback.js';
import {decodeNativeMatchPacket,encodePlayerLoadedPacket} from './sector-net.js';
import {createSectorEffects,actorShadow} from './sector-effects.js';
import {SectorDropField,sectorDropKey,sectorDropYaw,advanceSectorDrop,sectorDropMotionFrame,sectorDropMotionSample,sectorDropEffectEntry,playSectorDropPickupEffects} from './sector-drops.js';
import {sampleClipFrames,interpolateTrackMatrix} from './native-animation.js';
import {createEnemyProjectileView} from './sector-projectiles.js';
import {sectorTransformCharacter,nativeTransformPreparationFill,nativeTransformedModelDescriptor,resolveRemotePlayerModel} from './sector-transformation.js';
import {createNativeCrtRng} from './native-rng.js';
import {updatePlayerBodyView,createPlayerAfterimageView,createEquippedPartMaterialUpdater} from './sector-player-body.js';
import {previewPartMaterialModes} from './native-inventory-view.js';
import {GEAR_SLOTS,equippedGear,bindGearPiece,gunHiddenArmBones,hasBothFlagsEquipped,updateGearMeshes,miniBotEffectEntry,wingEffectEntry,fieldGunEffectEntry,roomGearRecord,updateSectorWorldGear} from './sector-gear.js';
import {FIELD_GUN_ACTION,FIELD_GUN_MUZZLE,FIELD_GUN_HUD_RECTS,nativeFieldGunHud,nativeFieldGunLoadout} from './sector-field-gun.js';
import {REVIVAL_PACK_KEY,nativeAbilityCooldownPercent} from './sector-active-skill.js';
import {nativeNpcDrawStyle,npcStyleActive,npcStyleColumns,setNativeNpcStyle} from './sector-npc-style.js';
import {nativeSectorLevelDamageScales} from './sector-form-combat.js';
import {nativeLocalRunStopAbility,nativeLocalWingRunAbility} from './sector-run-stop.js';
import {SECTOR_OPENING_MS,SECTOR_BLOCK_TIMER_RECTS,sectorBlockTimerRects,sectorOpeningFrame,sectorBlockTime,baseElapsedTimeDigits,baseStatusHudState,baseHudVisibilityState,baseAttackWarningState,baseCommandCalloutState,baseWorldRespawnGaugeState,baseRemainingLivesDigits,baseTopHealthHudState,baseRosterCardsState,SECTOR_MATCH_TIMER_RECTS,sectorMatchTimerDigitUv,sectorMatchTimerState,nativeSectorMatchTimerFields,createSectorCursorTimer,SECTOR_GO_ARROW_RECT,sectorGoArrowState} from './sector-clock.js';
import {NATIVE_DEFAULT_OPTIONS,renderNativeOptionsDialog} from './native-options.js';
import {NativeSectorCameraTracker,NATIVE_CAMERA_CONFIG,nativeSectorCameraBounds} from './native-scene.js';
import {createNativeMaterialOptions,nativeActorMaterialOptions,cloneNativeActorMaterial,nativeMapMaterialOptions,sectorMapDecal,sectorMapCoplanarBias,sectorObjMaterialCullCW,sectorFluidMaterialOptions,nativeMapStageOneTexturePath,applyNativeMapStageOne,nativeDiffuseRgba,applyNativeActorLighting,nativePlayerBodyDrawn,nativeTransformFlashStep,nativePlayerStatusTint,setNativeActorTint} from './native-geometry.js';
import {getGlobalNativeAudio} from './native-audio.js';
import {SectorMotionAudio,sectorMotionSounds,sectorMotionContactSounds,sectorMotionLandingSounds,sectorObjectSounds} from './sector-motion-audio.js';
import {createSectorChat} from './sector-chat.js';
import {sectorItemAwardRect} from './sector-item-award.js';
import {SectorLuckyBanner,SECTOR_LUCKY_ASSET,sectorLuckyRect} from './sector-lucky.js';
import {captureSectorScreenshot} from './sector-screenshot.js';
import {sectorEmoteFromChat} from './sector-emotes.js';
import {createUiText} from './ui-text.js';
import {trackWebGLResolution,wideLogicalWidth,configureModelTextureSampling,preferGraphicsAntialias} from './webgl-resolution.js';
import {handleControlHelpKey,isControlHelpOpen,toggleControlHelp} from './control-help.js';
import {MatchNetTransport} from './net-transport.js';
import {ClientPredictionController} from './net-prediction.js';
import {SnapshotInterpolationBuffer} from './net-interpolation.js';
import {isModernNetFrame} from './net-protocol.js';
import {fetchCachedJson,loadSharedMesh,loadSharedTextureTemplate,resolveAssetUrl} from './asset-cache.js';

export function resolveHolodeckPartTrack(partName,tracks){
  return partName&&tracks?(tracks.get(partName)??null):null;
}

export function resolveSectorMapSpec(rule,mapRecord){
  const sectorId=mapRecord?.wireId??0;
  const mapAssetPrefix=rule===2?'sector':rule===3?'base':'battle';
  const mapAssetId=rule===2?sectorId:(mapRecord?.id??Math.max(0,sectorId-1));
  const expectedMode=rule===2?1:rule===3?2:0;
  const expectedRecordId=rule===2?mapRecord?.wireId:mapRecord?.id;
  return {mapAssetPrefix,mapAssetId,expectedMode,expectedRecordId};
}

export function validateSectorMapRecord(rule,mapRecord,sector){
  const {expectedMode,expectedRecordId}=resolveSectorMapSpec(rule,mapRecord);
  if(mapRecord?.mode!==expectedMode||expectedRecordId!==sector?.id||
    (mapRecord.folder&&mapRecord.folder!==sector.mapRecord?.folder))throw Error('Missing original Sector map record');
}

export function nativeLocalBodyHidden({isPvp=false,voidDefeat=false,defeatReady=false,deathReplyReceived=false}={}){
  return Boolean(voidDefeat||(isPvp?defeatReady:!nativePlayerBodyDrawn({deathReplyReceived})));
}

export function nativeRemoteBodyHidden({isPvp=false,dead=false,confirmedDown=false,deathClipComplete=false,group=0}={}){
  return isPvp?Boolean(deathClipComplete||(dead&&group!==22)):Boolean(dead||confirmedDown);
}

export function createSector(mount,{character,roomPlayer,roomPlayers=[],rule=2,matchSeed=0,mapRecord,equipment=null,itemCatalogue=null,matchTimerRecord,onFirstFrame=()=>{},onStatus=()=>{},onTerminal,onResults,onDeathCheck,onKill=null,onNetSysState=null,onPickup=null,onRevival=null,onHpPack=null,onChat=null,onExit=()=>{},onBlockAdd=null,onBlockDelete=null,sendMatchPacket=null,sendMatchRecovery=null,sendMatchSignal=null,netConfig=null,onNetMetrics=null,optionsManager=null,audio=null,inGuild=false,whisperSession=null,getChatTargets=null,debugCheats=null,debugTelemetry=null,renderAbilityIcon=null,initialConnectedSlots=undefined,initialLoadedSlots=[],createBackgroundTicker=null,createRenderer=options=>new THREE.WebGLRenderer(options)}){
  const soundEngine=audio??getGlobalNativeAudio({optionsManager});
  const title0=koMapName(mapRecord?.name??sectorTitle(mapRecord));
  const {mapAssetPrefix,mapAssetId}=resolveSectorMapSpec(rule,mapRecord);
  // map_planet.bin column 4 names each Sector's BGM (sound/bgm_*.wav).
  const bgmFile=String((rule===0||rule===1?mapRecord?.fields?.[3]:mapRecord?.fields?.[4])??'sound/bgm_planet01.wav').split('/').pop();
  const sectorBgm={file:bgmFile,path:'/sound/'+bgmFile,loop:true};
  let disposed=false,started=false,paused=true,frame=0,last=0,elapsed=0,accumulator=0,simulation,combat,bot,renderer,camera,cameraTracker,scene,mainHud,uiAssets,lastStatus='';
  let graphicsLost=false,loadFailed=false,pausedBeforeGraphicsLoss=false;
  let motionSounds,stopResolutionTracking,stopBackgroundPump=null,lastRafAt=0;
  const motionAudio=new SectorMotionAudio();
  const initialBindings=optionsManager?.getKeybindings()??null;
  const geometries=new Set(),materials=new Set(),textures=new Set(),textureCache=new Map(),trackedMaterials=new Map(),input=new SectorInputTimeline(initialBindings);
  const monsters=[],monsterTemplates=new Map();
  const playerBodies=new Map();
  let updateLocalPartMaterials;
  let playerAfterimages;
  const abilityIcons=[];
  const fluidMeshes=[];
  const fluidEventViews=[];
  const dynamicObjectViews=[];
  const holodeckTileViews=[];
  const conveyorViews=[];
  const kinbeltAmbientViews=[];
  let kinbeltRtt=null;
  const pushableObjectViews=[];
  let gearView=null;
  const remoteViews=new Map();
  const luckyBanner=new SectorLuckyBanner(),luckyNodes=new Map();
  let observedSlot=roomPlayer?.slot??0;
  let cameraSlot=observedSlot;
  let spectatorLabel=null;
  let screenshotRequested=false,screenshotPending=false,screenshotKeyDown=false;
  const normalizeWaitPlayer=p=>p&&!p.name&&p.slot===(roomPlayer?.slot??0)&&character?.name?{...p,name:character.name}:p;
  let peerPlayers=(Array.isArray(roomPlayers)&&roomPlayers.length?roomPlayers:[roomPlayer]).filter(Boolean).map(normalizeWaitPlayer);
  const authoritativeMode=Boolean(netConfig?.authoritativeMatches);
  const predictionCtrl=authoritativeMode?new ClientPredictionController({redundancy:4}):null;
  const interpBuffer=authoritativeMode?new SnapshotInterpolationBuffer({tickRate:60,snapshotRate:30}):null;
  let hpPackPending=false;
  const pendingNetActions={packOrBaseG:false,baseB:false,mercD:false,emoteGroup:0};
  let netTransport=null;
  let lastIdleAckSnapshotTick=-1;
  const applySrvSimState=(simTarget,srv)=>{
    if(!simTarget||!srv)return;
    if(srv.x!==undefined)simTarget.x=srv.x;
    if(srv.y!==undefined)simTarget.y=srv.y;
    if(srv.z!==undefined)simTarget.z=srv.z;
    if(srv.facing!==undefined)simTarget.facing=srv.facing;
    if(srv.vx!==undefined)simTarget.vx=srv.vx;
    if(srv.vy!==undefined)simTarget.vy=srv.vy;
    if(srv.vz!==undefined)simTarget.vz=srv.vz;
    if(srv.group!==undefined)simTarget.group=srv.group;
    if(srv.jumpGroup!==undefined)simTarget.jumpGroup=srv.jumpGroup;
    if(srv.frameTime!==undefined)simTarget.frameTime=srv.frameTime;
    if(srv.grounded!==undefined)simTarget.grounded=Boolean(srv.grounded);
    if(srv.bodyAscentBlocked!==undefined)simTarget.bodyAscentBlocked=Boolean(srv.bodyAscentBlocked);
    if(srv.airAttackUsed!==undefined)simTarget.airAttackUsed=Boolean(srv.airAttackUsed);
    if(srv.skillFlight!==undefined)simTarget.skillFlight=Boolean(srv.skillFlight);
    if(srv.guardImpact!==undefined)simTarget.guardImpactCounter=srv.guardImpact?(simTarget.guardImpactCounter??0):null;
    if(simTarget.grounded){
      simTarget.jumpFlight=null;
    }else if(playerJumpAnimation(simTarget.group)){
      const jg=srv.jumpGroup??simTarget.jumpGroup??4;
      simTarget.jumpFlight={
        group:jg,
        age:srv.jumpAge??simTarget.jumpFlight?.age??0,
        baseY:srv.jumpBaseY??simTarget.jumpFlight?.baseY??simTarget.y,
      };
    }
    if(combat){
      const terminalDefeated=combat.terminalConfirmed&&combat.sectorOutcome==='die';
      if(terminalDefeated){
        combat.hp=0;
        if(!combat.defeatReady&&!combat.voidDefeat&&combat.playerModel?.motion?.groups?.[22]?.length){
          combat.playerReaction={group:22,frameTime:combat.playerModel.motion.groups[22].length/SETTINGS.updatesPerSecond};
        }
      }else if(srv.hasReaction&&srv.reactionGroup){
        const facingAngle=srv.facing??simTarget.facing;
        const dir=nativeFacingDirection(-Math.sin(facingAngle),-Math.cos(facingAngle),false);
        const push=(DIRECTIONS[dir<0?0:dir]??[0,0]).map(v=>-v);
        combat.playerReaction={
          group:srv.reactionGroup,
          frameTime:srv.reactionFrameTime??0,
          push,
          slide:Boolean(srv.flinchSlide),
        };
      }else{
        combat.playerReaction=null;
      }
      if(combat.transformPreview?.enabled&&srv.transformPending!==undefined){
        const nextPending=Boolean(srv.transformPending);
        if(nextPending&&!combat.transformPreview.flags.inhibited&&!combat.transformPreview.flags.pendingSince){
          combat.transformPreview.flags.pendingSince=combat.transformPreview.now();
        }
        combat.transformPreview.flags.inhibited=nextPending;
      }
    }
  };
  let lastAuthoritativeSnapshotTick=0;
  let minRespawnSnapshotTick=0;
  let pendingInitialAuthoritativeSnap=null;
  let hasSyncedInitialAuthoritativeSnap=false;
  const reattachDynamicPlatformForReplay=(simTarget,frames)=>{
    if(!frames||!collisionWorld?.dynamicObjects?.length)return;
    collisionWorld.restoreDynamicMapFrames(frames,{preservePrev:true});
    simTarget.attachedDynamicPlatform=null;
    simTarget._attachedDynFramePos=null;
    if(!simTarget.grounded||combat?.playerReaction)return;
    // Server already stepped dynamic objects and carried srv.x/y/z to current framePos.
    const contact=collisionWorld.evaluateDynamicObjectContact?.(simTarget.x,simTarget.y,simTarget.z,simTarget.radius);
    if(contact?.kind==='platform'){
      simTarget.attachedDynamicPlatform={slot:contact.object.slot,boneLower:contact.boneLower,frame:contact.frame};
      simTarget._attachedDynFramePos=contact.framePos??null;
    }
  };
  const applyAuthoritativeSnapshotFrame=snap=>{
    if(!combat||!simulation||!snap)return;
    const firstSync=!hasSyncedInitialAuthoritativeSnap;
    hasSyncedInitialAuthoritativeSnap=true;
    pendingInitialAuthoritativeSnap=null;
    const pendingCount=predictionCtrl
      ?predictionCtrl.history.filter(entry=>entry.tick>(snap.ackInputTick??0)).length
      :0;
    // Sync authoritative world state (Holodeck tiles, platforms, conveyor, pushables)
    // BEFORE prediction reconciliation, leading dynamic platforms by pending unacked ticks
    // so standing on a moving train/elevator stays phase-locked without 30 Hz snap stutter.
    combat.applyAuthoritativeWorldState?.(snap,{dynamicLeadTicks:pendingCount});
    // Ignore stale pre-respawn snapshots for local player kinematics/life after a reliable pvp-respawn event.
    if(Number.isInteger(snap.serverTick)&&snap.serverTick<minRespawnSnapshotTick)return;
    const wasDead=combat.dead;
    const wasVoidDefeat=combat.voidDefeat;
    combat.applyAuthoritativeLocalState(snap.local,{includeKinematics:false,includeReaction:!predictionCtrl});
    const localRespawned=(wasDead&&!snap.local?.dead)||(wasVoidDefeat&&!snap.local?.voidDefeat);
    if(localRespawned)pendingDeathState=null;
    else if(combat.dead&&pendingDeathState){
      const nextDeath=pendingDeathState;
      pendingDeathState=null;
      applyDeathState(nextDeath);
    }
    const preInputSync=(!snap.ackInputTick||snap.ackInputTick<=0)&&(!predictionCtrl||predictionCtrl.history.length===0);
    const unackedLargeTeleport=predictionCtrl&&snap.ackInputTick<=predictionCtrl.lastAckedInputTick&&
      Math.hypot((snap.local?.x??0)-simulation.x,(snap.local?.y??0)-simulation.y,(snap.local?.z??0)-simulation.z)>250;
    if(firstSync){
      combat.applyAuthoritativeSnapshot(snap);
    }
    if(snap.local?.voidDefeat){
      applySrvSimState(simulation,snap.local);
      freezeVoidActor(simulation);combat.playerReaction=null;input.clear();
      if(predictionCtrl){predictionCtrl.history.length=0;predictionCtrl.visualError=[0,0,0];predictionCtrl.acknowledgeInputTick(snap.ackInputTick);}
      return;
    }
    if(localRespawned||preInputSync||firstSync||unackedLargeTeleport){
      applySrvSimState(simulation,snap.local);
      if(snap.dynamicMapFrames)reattachDynamicPlatformForReplay(simulation,snap.dynamicMapFrames);
      if(predictionCtrl){
        predictionCtrl.history.length=0;
        predictionCtrl.visualError=[0,0,0];
        predictionCtrl.acknowledgeInputTick(snap.ackInputTick);
      }
      return;
    }
    if(predictionCtrl&&snap.ackInputTick<=predictionCtrl.lastAckedInputTick&&pendingCount===0){
      combat.applyAuthoritativeLocalState(snap.local,{includeKinematics:false,includeReaction:true});
      const idleDrift=Math.hypot((snap.local?.x??0)-simulation.x,(snap.local?.y??0)-simulation.y,(snap.local?.z??0)-simulation.z);
      if(paused||idleDrift>1){
        applySrvSimState(simulation,snap.local);
        if(snap.dynamicMapFrames)reattachDynamicPlatformForReplay(simulation,snap.dynamicMapFrames);
      }
      return;
    }
    const preX=simulation.x,preY=simulation.y,preZ=simulation.z;
    const preSnaps=predictionCtrl?.snaps??0;
    const hasDynObjects=Boolean(snap.dynamicMapFrames&&collisionWorld?.dynamicObjects?.length);
    const reconciled=predictionCtrl?.reconcile({
      ackInputTick:snap.ackInputTick,
      serverLocalState:snap.local,
      sim:simulation,
      applyServerStateFn:(srv,ackedPredicted)=>{
        if(ackedPredicted){
          if(ackedPredicted.chordState)simulation.chordState={...ackedPredicted.chordState};
          if(ackedPredicted.skillCooldown)simulation.skillCooldown={...ackedPredicted.skillCooldown};
          simulation.lastJump=Boolean(ackedPredicted.lastJump);
          simulation.lastAttack=Boolean(ackedPredicted.lastAttack);
          simulation.fieldGunChordUsed=Boolean(ackedPredicted.fieldGunChordUsed);
          simulation.queuedAttack=ackedPredicted.queuedAttack?{direction:ackedPredicted.queuedAttack.direction?[...ackedPredicted.queuedAttack.direction]:null}:null;
          simulation.pendingAttack=ackedPredicted.pendingAttack?{direction:ackedPredicted.pendingAttack.direction?[...ackedPredicted.pendingAttack.direction]:null}:null;
          simulation.actionDirection=ackedPredicted.actionDirection?[...ackedPredicted.actionDirection]:[0,0];
          simulation.guardImpactCounter=ackedPredicted.guardImpactCounter??null;
          if(ackedPredicted.simTimeMs!==undefined)simulation.simTimeMs=ackedPredicted.simTimeMs;
        }
        applySrvSimState(simulation,srv);
        if(hasDynObjects)reattachDynamicPlatformForReplay(simulation,snap.dynamicMapFrames);
      },
      stepTickFn:ctrl=>{
        if(combat.playerReaction)combat.stepLocalPlayerReaction(SIM_STEP);
        else if(!combat.transformPreview?.stepPlayer(ctrl,SIM_STEP))simulation.step(ctrl,SIM_STEP);
        if(!combat.dead&&!combat.voidDefeat&&simulation.y>-1000&&collisionWorld?.conveyor)collisionWorld.carryConveyor(simulation,SIM_STEP);
        if(hasDynObjects){
          collisionWorld.stepDynamicObjects(SIM_STEP);
          combat.stepDynamicMapObjects();
        }
        if(collisionWorld?.pushableObjects?.length)combat.stepPushableObjects(SIM_STEP);
        combat.enforceForwardProgression();
      },
      captureStateFn:()=>({
        ...simulation.capturePredictionState(),
        hasReaction:Boolean(combat.playerReaction),
        reactionGroup:combat.playerReaction?.group??0,
        reactionFrameTime:combat.playerReaction?.frameTime??0,
      }),
    });
    if(reconciled&&predictionCtrl&&predictionCtrl.snaps===preSnaps&&prevRenderSnap.player){
      prevRenderSnap.player.x+=simulation.x-preX;
      prevRenderSnap.player.y+=simulation.y-preY;
      prevRenderSnap.player.z+=simulation.z-preZ;
    }
  };
  if(authoritativeMode){
    netTransport=new MatchNetTransport({
      sendWsBinary:packet=>sendMatchPacket?.(packet),
      sendWsSignal:msg=>sendMatchSignal?.(msg),
      iceServers:netConfig?.iceServers??[{urls:'stun:stun.l.google.com:19302'}],
      webrtcEnabled:netConfig?.webrtcEnabled!==false,
      resolveBaseline:tick=>interpBuffer?.getBaseline(tick)??null,
      onSnapshot:snap=>{
        if(!snap||snap.missingBaseline)return;
        interpBuffer?.push(snap,performance.now());
        if(Number.isInteger(snap.serverTick)&&snap.serverTick<lastAuthoritativeSnapshotTick)return;
        if(Number.isInteger(snap.serverTick))lastAuthoritativeSnapshotTick=snap.serverTick;
        if(combat&&simulation){
          applyAuthoritativeSnapshotFrame(snap);
        }else{
          pendingInitialAuthoritativeSnap=snap;
        }
      },
      onCombatEvents:(events,serverTick)=>{
        combat?.applyAuthoritativeEvents?.(events);
        if(Array.isArray(events)&&dropField){
          for(const ev of events){
            if(ev?.type==='arena-drop-spawned'){
              announceDrops([{kind:ev.kind,type:ev.dropType,spawnId:ev.spawnId,frame:ev.frame,npc:-1,spawnX:ev.x,spawnY:ev.y,spawnZ:ev.z}],combat?.recoveryEpoch);
              const addedItem=dropField.items.get(sectorDropKey(ev.kind,ev.dropType));
              if(addedItem){addedItem.group=1;addedItem.arenaDrop=true;}
            }else if(ev?.type==='drop-picked'){
              const key=sectorDropKey(ev.kind,ev.dropType);
              const pickedItem=dropField.resolve(key,true);
              removeDrop(key);
              const playPicked=model=>{
                if(disposed||!model)return;
                playMotionSounds(sectorObjectSounds(model,2,0,false),pickedItem);
                playSectorDropPickupEffects(effects.timeline,pickedItem,model,optionsManager?.settings?.graphicEffect??0);
              };
              if(pickedItem){
                if(pickedItem.model)playPicked(pickedItem.model);
                else if(itemModels)void itemModels.then(assets=>playPicked(assets.types?.[pickedItem.type]));
              }
            }
          }
        }
        if(combat&&Array.isArray(events)&&events.some(ev=>ev?.type==='pvp-respawn'&&ev.slot===combat.localPlayerSlot)){
          if(Number.isInteger(serverTick))minRespawnSnapshotTick=Math.max(minRespawnSnapshotTick,serverTick);
          if(predictionCtrl){
            predictionCtrl.history.length=0;
            predictionCtrl.visualError=[0,0,0];
          }
        }
      },
      onMetrics:metrics=>{
        onNetMetrics?.({
          ...metrics,
          authoritative:true,
          interpDelayMs:Math.round((interpBuffer?.targetDelayTicks?.()??4.2)*16.6667),
          reconciliationCount:predictionCtrl?.reconciliations??0,
        });
      },
    });
  }
  const loadedSlots=new Set((initialLoadedSlots||[]).filter(slot=>Number.isInteger(slot)&&slot>=0&&slot<8));
  let localAssetsReady=false;
  let hasConnectedSlotState=initialConnectedSlots===null||Array.isArray(initialConnectedSlots);
  let latestConnectedSlots=Array.isArray(initialConnectedSlots)?initialConnectedSlots:null;
  const hostSlot=peerPlayers.find(p=>p?.host)?.slot??roomPlayer?.slot??0;
  const npcStyleClock={value:0};
  const SIM_STEP=SETTINGS.simulationStep;
  const SECTOR_MAT_SCRATCH=new Float32Array(16);
  const lerpVal=(a,b,t)=>a+(b-a)*t;
  const lerpAngle=(a,b,t)=>{
    const d=((b-a+Math.PI)%(Math.PI*2)+Math.PI*2)%(Math.PI*2)-Math.PI;
    return a+d*t;
  };
  const prevRenderSnap={
    captured:false,
    player:null,
    remotes:new Map(),
    monsters:new Map(),
    drops:new Map(),
    pushables:new Map(),
    projectiles:new Map(),
    camera:null,
    authoredTickFloat:0,
  };
  let lastBaseRosterKey='';
  let lastPlayerPlateKey='';
  let lastMatchClockKey='';
  const mainHudKeys={background:'',life:'',transform:''};
  const hudProjectVec=new THREE.Vector3(),hudViewVec=new THREE.Vector3();
  const baseWorldPool=new Map();
  const radarPool=new Map(),radarFlashUntil=new Map();
  let lastRadarEventId=0;
  let cameraBoundsLock=-1;
  let stageClearBannerAt=null,deathBannerAt=null,wasLocalDeadForBanner=false;
  const debugTelemetryEnabled=debugTelemetry??(typeof process!=='undefined'||(typeof location!=='undefined'&&new URLSearchParams(location.search).get('debugDataset')==='1'));
  let renderInterpPlayers=null,renderInterpEnemies=null,lastPickupNoticeEventId=0;
  const bulletFrustum=new THREE.Frustum(),bulletViewProjection=new THREE.Matrix4(),bulletProjectionMatrix=new THREE.Matrix4(),bulletViewPoint=new THREE.Vector3();
  const transformFlash={pending:false,clock:0};
  let effects,dropField,dropScene,itemModels=null,dropWorld=null,dropNodes=new Map(),dropTemplates=new Map(),projectileView,collisionWorld,playerShadow,playerStem,labelTimeline,damageTimeline,playerPlate,mercenaryHud=null,hudTimeline,primaryTransformedBody=null,altTransformedBody=null;
  const modelEffectStems=new Map();
  const labelNodes=new Map();
  const itemAwards=new Map();
  function updateItemAwards(awards={}){
    const now=Date.now();
    for(const award of Object.values(awards)){
      const previous=itemAwards.get(award.slot);
      if(award.expiresAt<=now||(previous&&award.sequence<=previous.sequence))continue;
      previous?.node?.remove();
      itemAwards.set(award.slot,{...award,node:null});
    }
  }
  const damageNodes=new Map();
  function clearDamage(){lastPickupNoticeEventId=0;for(const {node}of damageNodes.values())node.remove();damageNodes.clear();damageTimeline?.reset();labelTimeline?.reset();hudTimeline?.reset();for(const node of labelNodes.values())node.remove();labelNodes.clear();}
  const controller=new AbortController();
  const cursorTimer=createSectorCursorTimer();
  mount.addEventListener('pointermove',event=>{
    if(event.pointerType!=='touch'&&cursorTimer.move(event.clientX,performance.now()))delete mount.dataset.sectorCursorHidden;
  },{signal:controller.signal});
  // Do not show a partially constructed scene or HUD. Reveal together only after a full draw.
  mount.style.visibility='hidden';
  let firstFramePresented=false,awaitingRestoredFrame=false;
  const layer=document.createElement('div');layer.className='sector-scene';mount.append(layer);
  const progress=document.createElement('div');progress.className='sector-loading';progress.hidden=true;mount.append(progress);
  // No native waiting overlay: keep the actual network readiness barrier.
  function renderWaitingBox(){
    if(disposed||started||loadFailed)return;
    progress.hidden=true;
    progress.textContent='';
  }
  function markPlayerLoaded(slot){
    if(!Number.isInteger(slot)||slot<0||slot>=8)return false;
    const added=!loadedSlots.has(slot);
    loadedSlots.add(slot);
    if(combat?.remotePlayers?.has(slot))combat.remotePlayers.get(slot).loaded=true;
    renderWaitingBox();
    return added;
  }
  renderWaitingBox();
  const pause=document.createElement('div');pause.className='sector-pause';pause.hidden=true;
  const title=document.createElement('strong');title.textContent=title0;pause.append(title);
  const help=document.createElement('p');pause.append(help);
  function updateHelp() {
    const jumpKey = optionsManager?.getKeyLabel('jump') ?? 'C';
    const attackKey = optionsManager?.getKeyLabel('attack') ?? 'V';
    const guardKey = optionsManager?.getKeyLabel('defend') ?? 'X';
    const transKey = optionsManager?.getKeyLabel('trans') ?? 'Z';
    const upKey = optionsManager?.getKeyLabel('up') ?? 'Up';
    const downKey = optionsManager?.getKeyLabel('down') ?? 'Down';
    const leftKey = optionsManager?.getKeyLabel('left') ?? 'Left';
    const rightKey = optionsManager?.getKeyLabel('right') ?? 'Right';
    const isArrows = upKey === 'Up' && downKey === 'Down' && leftKey === 'Left' && rightKey === 'Right';
    const moveText = isArrows ? 'Arrows: move' : `${upKey}/${leftKey}/${downKey}/${rightKey}: move`;
    const runText = isArrows ? 'Double-tap and hold an arrow: run' : 'Double-tap and hold direction: run';
    let text = `${moveText} · ${runText} · ${jumpKey}: jump · ${attackKey}: punch / jump attack · Tap ${attackKey} again to chain · ${guardKey}: guard`;
    if(combat?.fieldGun)text+=` · Hold ${guardKey} and tap ${attackKey}: Field-Gun`;
    if(combat?.mercenary)text+=' · D: call mercenary';
    if (combat?.transformPreview?.enabled) {
      text += ` · ${transKey}: transform at full gauge`;
    }
    help.textContent = text;
  }
  updateHelp();
  const scope=document.createElement('p');scope.textContent=authoritativeMode?'Authoritative multiplayer match in progress (match continues while menu is open).':(rule===2?'Sector mission paused.':rule===3?'Base match paused.':'Battle match paused.');pause.append(scope);
  const results=document.createElement('p');results.hidden=true;pause.append(results);
  const resume=document.createElement('button');resume.type='button';resume.textContent='계속하기';resume.onclick=()=>setPaused(false);pause.append(resume);
  const retry=document.createElement('button');retry.type='button';retry.textContent='Retry result request';retry.hidden=true;pause.append(retry);
  const optionsBtn=document.createElement('button');optionsBtn.type='button';optionsBtn.className='sector-options-btn';optionsBtn.textContent='Options';
  optionsBtn.onclick=()=>{
    if(!optionsManager)return;
    renderNativeOptionsDialog(mount,optionsManager,{
      playUiSound:event=>soundEngine?.playUiSound?.(event),
      onClose:()=>{
        input.setKeybindings(optionsManager.getKeybindings());
        updateHelp();
        soundEngine?.applyOptions(optionsManager.settings);
        if(typeof window!=='undefined'&&typeof window.__applyAudioSettings==='function')window.__applyAudioSettings();
        void reloadTexturesForQuality(optionsManager.settings?.graphicTexture??0);
      },
      onAudioChange:()=>{
        soundEngine?.applyOptions(optionsManager.settings);
        if(typeof window!=='undefined'&&typeof window.__applyAudioSettings==='function')window.__applyAudioSettings();
      },
      onBlockAdd,
      onBlockDelete,
    });
  };
  pause.append(optionsBtn);
  const controlsBtn=document.createElement('button');controlsBtn.type='button';controlsBtn.textContent='Control keys';
  function toggleMatchControlHelp(){
    blur();
    toggleControlHelp(mount);
  }
  controlsBtn.onclick=toggleMatchControlHelp;
  pause.append(controlsBtn);
  const exit=document.createElement('button');exit.type='button';exit.textContent='로비로 나가기';exit.onclick=onExit;pause.append(exit);mount.append(pause); title.style.display=help.style.display=scope.style.display=optionsBtn.style.display=controlsBtn.style.display="none";
  const chat=createSectorChat(mount,{inGuild,ownName:character?.name??'',whisperSession,getTargets:getChatTargets,
    onWhisperReceived:()=>soundEngine?.playUiSound?.('SMALL_BUTTON_CLICK'),
    readMacro:key=>(optionsManager?.settings??NATIVE_DEFAULT_OPTIONS)['macro'+key],
    isBlockedMessage:message=>Boolean(optionsManager?.isMessageBlocked?.(message,{ownName:character?.name??''})),
    onMessage:message=>{
      if(!combat||!fightStarted||resultReportStarted)return;
      const emote=sectorEmoteFromChat(message,peerPlayers);
      if(emote){
        if(authoritativeMode&&emote.slot===roomPlayer?.slot){
          pendingNetActions.emoteGroup=emote.group;
        }else{
          combat.playChatEmote(emote.slot,emote.group);
        }
      }
    },
    onSend:(message,mode,recipient,macroKey)=>onChat?.(message,mode,recipient,macroKey),onOpen:()=>{input.clear();simulation.cancelBufferedInput();},
    onClose:()=>renderer?.domElement.focus(),onError:error=>onStatus(error.message)});
  const endBanner=document.createElement('img');endBanner.className='sector-end-banner';endBanner.hidden=true;mount.append(endBanner);
  const goArrow=document.createElement('img');goArrow.className='sector-go-banner';goArrow.alt='Go to next area';goArrow.hidden=true;
  Object.assign(goArrow.style,{left:SECTOR_GO_ARROW_RECT[0]+'px',top:SECTOR_GO_ARROW_RECT[1]+'px',width:SECTOR_GO_ARROW_RECT[2]+'px',height:SECTOR_GO_ARROW_RECT[3]+'px'});
  mount.append(goArrow);
  const revivalMessage=document.createElement('img'),revivalDigit=document.createElement('span');
  for(const node of [revivalMessage,revivalDigit]){
    node.className='sector-end-banner';node.hidden=true;mount.append(node);
  }
  revivalDigit.setAttribute('role','timer');
  const preparationGauge=['ui_trans.tga','ui_trans_bar.tga'].map(()=>{
    const node=document.createElement('img');node.className='sector-combat-label';node.alt='';node.hidden=true;mount.append(node);return node;
  });
  const blockClockRects=sectorBlockTimerRects(rule===3);
  const timer=document.createElement('div');timer.className='sector-block-clock';timer.setAttribute('role','timer');timer.hidden=true;mount.append(timer);
  const timerFrame=document.createElement('img');timerFrame.alt='';timer.append(timerFrame);
  const timerDigits=blockClockRects.digits.map(rect=>{
    const node=document.createElement('span');setClockRect(node,rect);timer.append(node);return node;
  });
  setClockRect(timerFrame,blockClockRects.frame);
  const matchTimer=document.createElement('div');matchTimer.className='sector-match-clock';matchTimer.setAttribute('role','timer');matchTimer.hidden=true;mount.append(matchTimer);
  const matchTimerFrame=document.createElement('img');matchTimerFrame.alt='';matchTimer.append(matchTimerFrame);
  const matchTimerDigits=SECTOR_MATCH_TIMER_RECTS.digits.map(rect=>{
    const node=document.createElement('span');setClockRect(node,rect);matchTimer.append(node);return node;
  });
  setClockRect(matchTimerFrame,SECTOR_MATCH_TIMER_RECTS.frame);
  const ammoHud=document.createElement('div');ammoHud.className='sector-ammo';ammoHud.hidden=true;mount.append(ammoHud);
  const ammoIcon=document.createElement('img');ammoIcon.alt='';setClockRect(ammoIcon,FIELD_GUN_HUD_RECTS.icon);ammoHud.append(ammoIcon);
  const ammoDigits=FIELD_GUN_HUD_RECTS.digits.map(rect=>{
    const node=document.createElement('span');setClockRect(node,rect);ammoHud.append(node);return node;
  });
  const fieldPackHud=document.createElement('div');fieldPackHud.className='sector-fieldpack';fieldPackHud.hidden=true;mount.append(fieldPackHud);
  let fieldPackIcon=null,fieldPackIconId=0;
  const fieldPackDigits=FIELD_PACK_HUD_RECTS.digits.map(rect=>{
    const node=document.createElement('span');setClockRect(node,rect);fieldPackHud.append(node);return node;
  });
  const pvpHud=document.createElement('div');pvpHud.className='sector-pvp-hud';
  Object.assign(pvpHud.style,{position:'absolute',inset:'0',pointerEvents:'none',zIndex:'12'});
  mount.append(pvpHud);
  const radarLayer=document.createElement('div');radarLayer.className='sector-radar-layer';
  Object.assign(radarLayer.style,{position:'absolute',inset:'0',pointerEvents:'none',zIndex:'11'});
  mount.append(radarLayer);
  const baseGauges=[];
  let baseTopContainer=null;
  let baseStatusContainer=null;
  let baseCommandImg=null;
  let baseStatusGauges=null;
  let baseWarningImg=null;
  let baseWorldLayer=null;
  let baseRosterLayer=null;
  // 0 = active player compact HUD (DAT_00a94ec4==0); 1..3 = broadcast HUD with Tab roster modes 0..2.
  let baseHudCycle=0;
  const currentBaseVis=()=>baseHudVisibilityState({rule,broadcastMode:rule===3&&baseHudCycle>0,tabMode:Math.max(0,baseHudCycle-1)});
  const battleUiUrl=asset=>`/assets/ui/gameui--${asset.replace(/\.(tga|dds)$/i,'.png')}`;
  if(rule===3){
    // 5b8730 RECTs +86c/+87c frames, +88c/+89c gauges + 5cac50 side-swap & minidigit counts.
    baseTopContainer=document.createElement('div');baseTopContainer.className='sector-base-top-hud';
    Object.assign(baseTopContainer.style,{position:'absolute',inset:'0',pointerEvents:'none'});
    baseTopContainer.hidden=true;
    pvpHud.append(baseTopContainer);
    const initialTop=baseTopHealthHudState([],false);
    for(const [sideKey,sideState] of [['left',initialTop.left],['right',initialTop.right]]){
      const image=(asset,rect)=>{
        const node=document.createElement('img');node.alt='';node.src=battleUiUrl(asset);
        node.style.position='absolute';setClockRect(node,rect);baseTopContainer.append(node);return node;
      };
      const frame=image(sideState.frameAsset,sideState.frameRect);
      const fill=image(sideState.gaugeAsset,sideState.gaugeRect);
      fill.setAttribute('role','progressbar');fill.setAttribute('aria-label',`Team ${sideState.team} Base HP`);
      baseGauges.push({sideKey,frame,fill,digits:[]});
    }
    baseRosterLayer=document.createElement('div');baseRosterLayer.className='sector-base-roster';
    Object.assign(baseRosterLayer.style,{position:'absolute',inset:'0',pointerEvents:'none'});
    baseRosterLayer.hidden=true;
    pvpHud.append(baseRosterLayer);
    // 5c83f0 compact bottom Base status bar (+0x7dc/+0x7ec/+0x7fc).
    baseStatusContainer=document.createElement('div');baseStatusContainer.className='sector-base-status-hud';
    Object.assign(baseStatusContainer.style,{position:'absolute',inset:'0',pointerEvents:'none'});
    pvpHud.append(baseStatusContainer);
    const initialStatus=baseStatusHudState();
    const statusFrame=document.createElement('img');statusFrame.alt='';statusFrame.src=battleUiUrl(initialStatus.frameAsset);
    statusFrame.style.position='absolute';setClockRect(statusFrame,initialStatus.frameRect);baseStatusContainer.append(statusFrame);
    const makeStatusBar=(entry,label)=>{
      const node=document.createElement('img');node.alt='';node.src=battleUiUrl(entry.asset);
      node.style.position='absolute';setClockRect(node,entry.rect);node.setAttribute('role','progressbar');node.setAttribute('aria-label',label);
      baseStatusContainer.append(node);return node;
    };
    baseStatusGauges={
      team1:makeStatusBar(initialStatus.team1,'Team 1 Compact Base HP'),
      team2:makeStatusBar(initialStatus.team2,'Team 2 Compact Base HP'),
    };
    baseWarningImg=document.createElement('img');baseWarningImg.alt='Base Under Attack';baseWarningImg.hidden=true;
    baseWarningImg.src=battleUiUrl('ui_play_base_basewarning.dds');baseWarningImg.style.position='absolute';
    pvpHud.append(baseWarningImg);
    baseCommandImg=document.createElement('div');baseCommandImg.className='ko-base-command';baseCommandImg.setAttribute('aria-label','기지전 명령');baseCommandImg.hidden=true;
    baseCommandImg.style.position='absolute';pvpHud.append(baseCommandImg);
    baseWorldLayer=document.createElement('div');baseWorldLayer.className='sector-base-world-hud';
    Object.assign(baseWorldLayer.style,{position:'absolute',inset:'0',pointerEvents:'none'});
    pvpHud.append(baseWorldLayer);
  }
  const battleObserverFrame=document.createElement('img');battleObserverFrame.alt='Observer';battleObserverFrame.hidden=true;
  Object.assign(battleObserverFrame.style,{position:'absolute',pointerEvents:'none',zIndex:'5'});
  battleObserverFrame.src='/assets/ui/gameui--ui_play_observer.png';mount.append(battleObserverFrame);
  const battleObserverGauge=document.createElement('img');battleObserverGauge.alt='';battleObserverGauge.hidden=true;
  Object.assign(battleObserverGauge.style,{position:'absolute',pointerEvents:'none',zIndex:'6'});
  battleObserverGauge.src='/assets/ui/gameui--ui_play_observer3_gauge.png';mount.append(battleObserverGauge);
  const battleObserverCamFrame=document.createElement('img');battleObserverCamFrame.alt='';battleObserverCamFrame.hidden=true;
  Object.assign(battleObserverCamFrame.style,{position:'absolute',pointerEvents:'none',zIndex:'5'});
  battleObserverCamFrame.src='/assets/ui/gameui--ui_play_camoff.png';mount.append(battleObserverCamFrame);
  const battleObserverCamActive=document.createElement('img');battleObserverCamActive.alt='';battleObserverCamActive.hidden=true;
  Object.assign(battleObserverCamActive.style,{position:'absolute',pointerEvents:'none',zIndex:'6'});
  battleObserverCamActive.src='/assets/ui/gameui--ui_play_camon_num1.png';mount.append(battleObserverCamActive);
  function updatePvpHud(projectHud=null){
    pvpHud.hidden=rule!==3||!combat;
    if(pvpHud.hidden)return;
    const baseVis=currentBaseVis();
    if(baseTopContainer)baseTopContainer.hidden=!baseVis.showBaseTopBars;
    if(baseStatusContainer)baseStatusContainer.hidden=!baseVis.showBaseCompactStatus;
    if(baseRosterLayer)baseRosterLayer.hidden=!baseVis.showBaseRoster;
    const scores=combat.teamScores();
    const slot0Player=combat.localPlayerSlot===0?{position:combat.localPlayerPosition}:combat.remotePlayers.get(0);
    const swapSides=slot0Player?(combat.playerTeam(0,slot0Player.position??0)===2):false;
    const topHud=baseTopHealthHudState(scores.bases,swapSides);
    const miniDigitUrl=uiAssets?.['ui_play_minidigit.dds']?.url;
    if(baseVis.showBaseTopBars){
      for(const entry of baseGauges){
        const side=topHud[entry.sideKey];
        if(entry.frame.dataset.asset!==side.frameAsset){entry.frame.dataset.asset=side.frameAsset;entry.frame.src=battleUiUrl(side.frameAsset);}
        if(entry.fill.dataset.asset!==side.gaugeAsset){entry.fill.dataset.asset=side.gaugeAsset;entry.fill.src=battleUiUrl(side.gaugeAsset);}
        entry.fill.style.clipPath=side.direction==='ltr'?`inset(0 ${(1-side.ratio)*100}% 0 0)`:`inset(0 0 0 ${(1-side.ratio)*100}%)`;
        entry.fill.setAttribute('aria-label',`Team ${side.team} Base HP`);
        entry.fill.setAttribute('aria-valuemin','0');entry.fill.setAttribute('aria-valuemax',String(Math.round(side.avgMaxHp)));entry.fill.setAttribute('aria-valuenow',String(Math.round(side.avgHp)));
        if(miniDigitUrl&&baseTopContainer)applyMiniDigits(baseTopContainer,entry.digits,side.digits,miniDigitUrl);
      }
    }
    if(baseStatusGauges&&baseVis.showBaseCompactStatus){
      const statusHud=baseStatusHudState(scores.bases);
      for(const [key,entry] of [['team1',statusHud.team1],['team2',statusHud.team2]]){
        const bar=baseStatusGauges[key];
        bar.style.clipPath=`inset(0 ${(1-entry.ratio)*100}% 0 0)`;
        bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(Math.round(entry.avgMaxHp)));bar.setAttribute('aria-valuenow',String(Math.round(entry.avgHp)));
      }
    }
    if(baseWarningImg){
      const warn=baseAttackWarningState(combat.baseWarningTick??-1);
      baseWarningImg.hidden=!baseVis.showBaseWarning||!warn.visible;
      if(!baseWarningImg.hidden){
        setClockRect(baseWarningImg,warn.rect);
        baseWarningImg.style.opacity=String(warn.alpha);
      }
    }
    if(baseCommandImg){
      const cmd=nativeBaseCommandHud(rule,combat.baseCommands?.[combat.localPlayerSlot]);
      baseCommandImg.hidden=!baseVis.showBaseCommand||!cmd||spectating;
      if(!baseCommandImg.hidden){
        if(typeof cmd.asset==='string'&&cmd.asset){
          baseCommandImg.textContent='';baseCommandImg.style.backgroundImage=`url("${battleUiUrl(cmd.asset)}")`;baseCommandImg.style.backgroundSize='100% 100%';
        }else{baseCommandImg.style.backgroundImage='none';baseCommandImg.textContent='ATTACK G   DEFENSE B';}
        baseCommandImg.dataset.command=String(combat.baseCommands?.[combat.localPlayerSlot]??3);
        setClockRect(baseCommandImg,cmd.rect);
      }
    }
    if(baseWorldLayer&&projectHud){
      const activeKeys=new Set();
      const localTeam=combat.playerTeam(combat.localPlayerSlot,combat.localPlayerPosition);
      const players=combat.allCombatPlayers();
      const revivalLimit=combat.baseRespawnConfig?.revivalLimit??0;
      const miniDigitUrl=uiAssets?.['ui_play_minidigit.dds']?.url;
      const putRespawnBar=(poolKey,pt,elapsedMs,totalMs)=>{
        activeKeys.add(poolKey);
        const bar=baseWorldRespawnGaugeState(elapsedMs,totalMs);
        const sig=`${pt.x}|${pt.y}|${bar.fillWidth}|${bar.asset}`;
        let entry=baseWorldPool.get(poolKey);
        if(!entry){
          const bg=document.createElement('span');
          const fg=document.createElement('span');
          bg.append(fg);
          baseWorldLayer.append(bg);
          entry={node:bg,fg,sig:''};
          baseWorldPool.set(poolKey,entry);
        }
        if(entry.sig!==sig){
          entry.sig=sig;
          Object.assign(entry.node.style,{
            position:'absolute',left:(pt.x+bar.rect[0])+'px',top:(pt.y+bar.rect[1])+'px',
            width:bar.width+'px',height:bar.height+'px',
            backgroundImage:`url("${battleUiUrl(bar.asset)}")`,
            backgroundSize:`${bar.width}px ${bar.height*4}px`,
            backgroundPosition:`0px -${bar.bgV[0]*(bar.height*4)}px`,
          });
          Object.assign(entry.fg.style,{
            position:'absolute',left:'0px',top:'0px',
            width:bar.fillWidth+'px',height:bar.height+'px',
            backgroundImage:`url("${battleUiUrl(bar.asset)}")`,
            backgroundSize:`${bar.width}px ${bar.height*4}px`,
            backgroundPosition:`0px -${bar.fillV[0]*(bar.height*4)}px`,
          });
        }
      };
      const putLives=(poolKey,pt,remaining)=>{
        if(!miniDigitUrl)return;
        activeKeys.add(poolKey);
        const layout=baseRemainingLivesDigits(remaining,pt.x,pt.y);
        const sig=`${pt.x}|${pt.y}|${remaining}`;
        let entry=baseWorldPool.get(poolKey);
        if(!entry){
          const container=document.createElement('div');
          Object.assign(container.style,{position:'absolute',left:'0',top:'0',pointerEvents:'none'});
          baseWorldLayer.append(container);
          entry={node:container,glyphs:[],sig:''};
          baseWorldPool.set(poolKey,entry);
        }
        if(entry.sig!==sig){
          entry.sig=sig;
          applyMiniDigits(entry.node,entry.glyphs,layout.digits,miniDigitUrl);
        }
      };
      const putCallout=(poolKey,cpt,call,command)=>{
        activeKeys.add(poolKey);
        const [rl,rt,rr,rb]=call.baseRect;
        const left=cpt.x+rl*call.scale,top=cpt.y+rt*call.scale,width=(rr-rl)*call.scale,height=(rb-rt)*call.scale;
        const sig=`${command}|${call.asset}|${left}|${top}|${width}|${height}|${call.alpha}`;
        let entry=baseWorldPool.get(poolKey);
        if(!entry){
          const img=document.createElement('img');img.alt='';img.style.position='absolute';img.style.pointerEvents='none';
          baseWorldLayer.append(img);
          entry={node:img,asset:'',sig:''};
          baseWorldPool.set(poolKey,entry);
        }
        if(entry.sig!==sig){
          entry.sig=sig;
          entry.node.src=battleUiUrl(call.asset);
          Object.assign(entry.node.style,{opacity:String(call.alpha),left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
        }
      };
      for(const p of players){
        const dp=renderInterpPlayers?.get(p.slot)??p;
        const pt=projectHud(dp.x,dp.y,dp.z);
        if(!pt)continue;
        if(p.hp>0&&!p.dead){
          if(combat.playerTeam(p.slot,p.position??0)===localTeam){
            const tick=combat.basePlayerCommandTicks?.[p.slot]??-1;
            const call=baseCommandCalloutState(tick,combat.baseCommands?.[p.slot]??3,true);
            if(call.visible){
              const cpt=projectHud(dp.x,dp.y+call.yOffset,dp.z);
              if(cpt)putCallout('p-call-'+p.slot,cpt,call,combat.baseCommands?.[p.slot]??3);
            }
          }
          if(revivalLimit>0)putLives('p-lives-'+p.slot,pt,revivalLimit-(p.deaths??0));
        }else if(p.pvpRespawnAt!=null&&(!revivalLimit||(authoritativeMode?(p.deaths??0)<revivalLimit:(p.deaths??0)+1<revivalLimit))){
          const dur=Math.max(1,(p.pvpRespawnDuration||3)*1000);
          const rem=Math.max(0,(p.pvpRespawnAt-combat.time)*1000);
          putRespawnBar('p-respawn-'+p.slot,pt,dur-rem,dur);
        }
      }
      for(const enemy of combat.enemies){
        if((!enemy.active&&!(enemy.isBaseMercenary&&enemy.deadAt!=null))||enemy.isBaseObjective||enemy.id>=128)continue;
        const de=renderInterpEnemies?.get(enemy.id)??enemy;
        const pt=projectHud(de.x,de.y,de.z);
        if(!pt)continue;
        if(enemy.hp>0){
          if(combat.actorBaseTeam(enemy)===localTeam&&Number.isInteger(enemy.ownerSlot)){
            const tick=combat.baseNpcCommandTicks?.[enemy.ownerSlot]??-1;
            const call=baseCommandCalloutState(tick,combat.baseCommands?.[enemy.ownerSlot]??3,false);
            if(call.visible){
              const cpt=projectHud(de.x,de.y+call.yOffset,de.z);
              if(cpt)putCallout('e-call-'+enemy.id,cpt,call,combat.baseCommands?.[enemy.ownerSlot]??3);
            }
          }
          if(revivalLimit>0)putLives('e-lives-'+enemy.id,pt,revivalLimit-(enemy.respawnCount??0));
        }else if(enemy.deadAt!=null&&(!revivalLimit||(enemy.respawnCount??0)+1<revivalLimit)){
          const dur=Math.max(1,(enemy.respawnDuration||3)*1000);
          putRespawnBar('e-respawn-'+enemy.id,pt,Math.max(0,(combat.time-enemy.deadAt)*1000),dur);
        }
      }
      for(const [key,entry] of baseWorldPool){
        if(!activeKeys.has(key)){entry.node.remove();baseWorldPool.delete(key);}
      }
    }
    if(baseRosterLayer&&baseVis.showBaseRoster){
      const revivalLimit=combat.baseRespawnConfig?.revivalLimit??0;
      const cardsInput=combat.allCombatPlayers().map(p=>{
        const dur=Math.max(1,p.pvpRespawnDuration||3);
        const respawnRatio=p.pvpRespawnAt!=null?Math.max(0,Math.min(1,(dur-Math.max(0,p.pvpRespawnAt-combat.time))/dur)):0;
        const ownedMercs=combat.enemies.filter(e=>!e.isBaseObjective&&e.id<128&&e.ownerSlot===p.slot);
        return {
          ...p,
          team:combat.playerTeam(p.slot,p.position??0),
          respawnRatio,
          merc1Dead:ownedMercs[0]?ownedMercs[0].hp<=0&&revivalLimit>0&&(ownedMercs[0].respawnCount??0)+1>=revivalLimit:false,
          merc2Dead:ownedMercs[1]?ownedMercs[1].hp<=0&&revivalLimit>0&&(ownedMercs[1].respawnCount??0)+1>=revivalLimit:false,
        };
      });
      const cards=baseRosterCardsState(cardsInput,baseVis.rosterTabMode);
      const rosterKey=baseVis.rosterTabMode+'|'+cards.map(c=>`${c.slot}:${c.team}:${c.dead?1:0}:${c.gaugeRatio.toFixed(3)}:${c.commandAsset}:${c.merc1Dead?1:0}:${c.merc2Dead?1:0}:${c.name}`).join(';');
      if(rosterKey!==lastBaseRosterKey){
        lastBaseRosterKey=rosterKey;
        const nodes=[];
        for(const card of cards){
          const root=document.createElement('div');
          Object.assign(root.style,{position:'absolute',left:'0',top:'0',width:'800px',height:'600px',pointerEvents:'none'});
          const addImg=(asset,rect,clipRatio=null)=>{
            const img=document.createElement('img');img.alt='';img.src=battleUiUrl(asset);
            img.style.position='absolute';setClockRect(img,rect);
            if(clipRatio!==null)img.style.clipPath=`inset(0 ${(1-clipRatio)*100}% 0 0)`;
            root.append(img);return img;
          };
          addImg(card.frameAsset,card.frameRect);
          addImg(card.gaugeAsset,card.gaugeRect,card.gaugeRatio);
          addImg(card.commandAsset,card.commandRect);
          if(card.merc1Dead)addImg(card.mercDiedAsset,card.merc1Rect);
          if(card.merc2Dead)addImg(card.mercDiedAsset,card.merc2Rect);
          const name=createUiText({className:'sector-plate-name',valign:'center'});
          name.draw(card.name,...card.nameRect);root.append(name.root);
          nodes.push(root);
        }
        baseRosterLayer.replaceChildren(...nodes);
      }
    }
  }
  let terminalReportStarted=false,resultReportStarted=false,endStartedAt=null,terminalMusicPlayed=false;
  function playTerminalMusic(outcome){
    if(terminalMusicPlayed||!outcome)return;
    terminalMusicPlayed=true;
    soundEngine?.bgmManager?.transition(outcome==='clear'?'sector_win':'sector_lose')?.catch?.(()=>{});
  }
  let deathCheckPending=false,deathReadyAt=null,revivalPending=false,pendingDeathState=null,voidDeathHudAt=null;
  let spectating=false;
  const recoveryState={appliedRecoveryEpoch:0,appliedPackEpochs:new Set()};
  let fightStarted=false,openingEndsAt=0,opening,blockClockBlock=-1,blockClockVersion=-1,announcedBlock=-1,blockClockStartedAt=0,matchClockDuration=0;
  const playerInputOpen=()=>fightStarted&&(!combat.sectorOutcome||combat.sectorOutcome==='clear');
  // FUN_004b14a0 indexes the map_planet.bin vector by row position (map *
  // 0x141c), not by column-0 id, so the caller passes records[map].
  const nativeMatchTimer=nativeSectorMatchTimerFields(matchTimerRecord);
  function setClockRect(node,[left,top,width,height]){
    Object.assign(node.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
  }
  function createMonsterPlateDom(ui,parent=mount){
    const label=document.createElement('div');label.className='sector-enemy-label';label.setAttribute('role','progressbar');label.setAttribute('aria-valuemin','0');
    const plate=document.createElement('img');plate.className='sector-mob-plate';plate.src=ui['ui_play_name_mob_plate.dds'].url;
    const gauge=document.createElement('img');gauge.className='sector-mob-gauge';gauge.src=ui['ui_play_name_mob_gauge1.tga'].url;
    const disabled=document.createElement('img');disabled.className='sector-mob-disabled';disabled.alt='';disabled.hidden=true;
    if(ui['ui_play_name_mob_disabled.tga'])disabled.src=ui['ui_play_name_mob_disabled.tga'].url;
    disabled.style.position='absolute';
    const nameTag=createUiText({className:'sector-plate-name',align:'center',valign:'center'});
    label.append(plate,gauge,disabled,nameTag.root);parent.append(label);
    return {label,plate,gauge,disabled,nameTag};
  }
  function applyMiniDigits(container,glyphs,digits,assetUrl){
    while(glyphs.length>digits.length)glyphs.pop().remove();
    while(glyphs.length<digits.length){
      const glyph=document.createElement('span');glyph.className='sector-player-level';
      glyph.style.backgroundImage=`url("${assetUrl}")`;
      container.append(glyph);glyphs.push(glyph);
    }
    for(const [i,rect]of digits.entries()){
      const atlasWidth=rect.width/(rect.u1-rect.u0),atlasHeight=rect.height/(rect.v1-rect.v0);
      Object.assign(glyphs[i].style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',
        backgroundSize:`${atlasWidth}px ${atlasHeight}px`,backgroundPosition:`${-rect.u0*atlasWidth}px ${-rect.v0*atlasHeight}px`});
    }
  }
  function applyMonsterPlate(dom,entity,health,rect){
    const plateAsset=health.boss?'ui_play_name_mob_plate_boss.dds':'ui_play_name_mob_plate.dds';
    const gaugeAsset=`ui_play_name_mob_gauge${health.gauge}.tga`;
    if(dom.plate.dataset.asset!==plateAsset){dom.plate.dataset.asset=plateAsset;dom.plate.src=uiAssets[plateAsset].url;}
    if(dom.gauge.dataset.asset!==gaugeAsset){dom.gauge.dataset.asset=gaugeAsset;dom.gauge.src=uiAssets[gaugeAsset].url;}
    const vis=rect?'visible':'hidden';
    if(dom.label.style.visibility!==vis)dom.label.style.visibility=vis;
    if(!rect)return;
    const mercTeam=entity.isBaseMercenary&&!entity.isBaseObjective?combat?.actorBaseTeam?.(entity)??0:0;
    const capState=plateDisabledOverlayState(rule,mercTeam?(combat.baseTeamHpMultiplier?.[mercTeam-1]??1):1,rect.gaugeWidth);
    const plateKey=`${rect.left}|${rect.top}|${rect.width}|${rect.height}|${health.fillWidth}|${entity.name}|${capState.visible?capState.ratio:1}`;
    if(dom.lastPlateKey===plateKey)return;
    dom.lastPlateKey=plateKey;
    const offset=labelTimeline.contract.monsterPlate.pixelOffset;
    Object.assign(dom.label.style,{left:rect.left+offset+'px',top:rect.top+offset+'px',width:rect.width+'px',height:rect.height+'px'});
    Object.assign(dom.plate.style,{left:-offset+'px',top:-offset+'px',width:rect.width+'px',height:rect.height+'px'});
    Object.assign(dom.gauge.style,{left:rect.gaugeLeft-offset+'px',top:rect.gaugeTop-offset+'px',width:rect.gaugeWidth+'px',height:rect.gaugeHeight+'px'});
    if(dom.disabled){
      dom.disabled.hidden=!capState.visible;
      if(capState.visible){
        Object.assign(dom.disabled.style,{left:rect.gaugeLeft-offset+'px',top:rect.gaugeTop-offset+'px',width:rect.gaugeWidth+'px',height:rect.gaugeHeight+'px',clipPath:`inset(0 0 0 ${capState.clipLeftPct}%)`});
      }
    }
    dom.nameTag.draw(displayMonsterName(entity.name),rect.gaugeLeft-offset,rect.gaugeTop-offset,rect.gaugeWidth,rect.gaugeHeight);
    dom.gauge.style.clipPath=`inset(0 ${rect.gaugeWidth-health.fillWidth}px 0 0)`;
  }
  function drawFieldGunHud(){
    const gun=combat.fieldGun;
    const state=started&&gun&&nativeFieldGunHud(gun.loadout.itemId,gun.ammo,{
      transformed:combat.transformed,deathReplyReceived:deathReadyAt!==null,
    });
    ammoHud.hidden=!state;
    if(!state)return;
    const icon=uiAssets[state.icon];
    ammoIcon.hidden=!icon;
    if(icon&&ammoIcon.getAttribute('src')!==icon.url)ammoIcon.src=icon.url;
    ammoHud.setAttribute('aria-label',`Field-Gun ammo ${gun.ammo}`);
    for(const [i,digit] of state.digits.entries())ammoDigits[i].style.backgroundPosition=`${-digit*32}px ${-state.row*32}px`;
  }
  function drawFieldPackHud(){
    if(rule!==2){fieldPackHud.hidden=true;return;}
    const packId=character.revivalPack||character.hpPack||roomPlayer.equipment?.[13]||0;
    const isHpPack=packId>=4030201&&packId<=4030401;
    const count=isHpPack?(combat.hpPackCount??character.hpPackCount??combat.revivalPackCount??character.revivalPackCount??0):(combat.revivalPackCount??character.revivalPackCount??0);
    const state=started&&!combat.terminalConfirmed?nativeFieldPackHud(packId,count):null;
    fieldPackHud.hidden=!state;
    if(!state)return;
    if(fieldPackIconId!==state.itemId){
      fieldPackIcon?.remove();
      fieldPackIcon=renderAbilityIcon?.(state.itemId,FIELD_PACK_HUD_RECTS.icon,fieldPackHud)??null;
      fieldPackIconId=state.itemId;
    }
    fieldPackHud.setAttribute('aria-label',`Field Pack ${state.count}`);
    for(const [i,digit] of state.digits.entries())fieldPackDigits[i].style.backgroundPosition=`${-digit*32}px ${-state.row*32}px`;
  }
  function drawRevivalHud(){
    // Start a visual countdown immediately on authoritative void confirmation;
    // the server death deadline replaces this temporary display once received.
    if(rule===2&&combat.voidDefeat&&!spectating&&!combat.terminalConfirmed)voidDeathHudAt??=Date.now()+5000;
    else voidDeathHudAt=null;
    const deadline=deathReadyAt??voidDeathHudAt;
    const hud=rule!==2||spectating||deadline===null||combat.terminalConfirmed?null:sectorRevivalHud(deadline>Date.now()?deadline-Date.now()+999:0,(combat.revivalPackCount??character.revivalPackCount??0)>0?character.revivalPack:0);
    revivalMessage.hidden=revivalDigit.hidden=!hud;
    if(!hud)return;
    const url=uiAssets[hud.message].url;
    if(revivalMessage.getAttribute('src')!==url){
      revivalMessage.src=url;
      revivalMessage.alt=hud.equipped?'You can revive anytime after dying by pressing the G key.':'You can equip the Revival Pack to respawn after dying and continue playing the game.';
      setClockRect(revivalMessage,hud.messageRect);
      setClockRect(revivalDigit,hud.digitRect);
      revivalDigit.style.backgroundImage='url('+uiAssets['ui_play_fieldpack_msg_rebirth_cnt.tga'].url+')';
      revivalDigit.style.backgroundSize=(hud.digitRect[2]*6)+'px '+hud.digitRect[3]+'px';
    }
    revivalDigit.style.backgroundPositionX=(-hud.digit*hud.digitRect[2])+'px';
    revivalDigit.setAttribute('aria-label',hud.digit+' seconds to revive');
  }
  function drawBlockClock(now){
    if(!fightStarted)return;
    if(rule===3){
      const digits=baseElapsedTimeDigits(now-openingEndsAt);
      timer.hidden=false;
      timer.setAttribute('aria-label',`Elapsed time ${digits.slice(0,2).join('')}:${digits.slice(2).join('')}`);
      digits.forEach((digit,i)=>{timerDigits[i].style.backgroundPositionX=`-${digit*9}px`;});
      return;
    }
    if(blockClockBlock!==combat.blockIndex||blockClockVersion!==combat.blockClockVersion){
      blockClockStartedAt=blockClockBlock===-1&&combat.blockElapsedMs===0?openingEndsAt:now-combat.blockElapsedMs;
      blockClockBlock=combat.blockIndex;
      blockClockVersion=combat.blockClockVersion;
    }
    const digits=sectorBlockTime(combat.block.countdown,now-blockClockStartedAt);
    timer.hidden=!digits;
    if(!digits)return;
    timer.setAttribute('aria-label',`Section time ${digits.slice(0,2).join('')}:${digits.slice(2).join('')}`);
    digits.forEach((digit,i)=>{timerDigits[i].style.backgroundPositionX=`-${digit*9}px`;});
  }
  function drawMatchClock(now){
    if(!fightStarted)return;
    // FUN_005c6060 reads +0x184 (map record +0x1410) and +0x190, the tick of
    // the 3 -> 2 state change in FUN_005c4ca0 once the opening ticks elapse.
    const duration=nativeMatchTimer?.durationSeconds||matchClockDuration||combat.matchDurationSeconds||0;
    if(!duration){matchTimer.hidden=true;return;}
    const state=sectorMatchTimerState(duration,now-openingEndsAt,nativeMatchTimer?.warningSeconds);
    if(!state||!state.visible){matchTimer.hidden=true;return;}
    const clockKey=`${state.frameAsset}|${state.alpha}|${state.isWarning?1:0}|${state.digits.join('')}`;
    if(clockKey===lastMatchClockKey){matchTimer.hidden=false;return;}
    lastMatchClockKey=clockKey;
    matchTimer.hidden=false;
    matchTimer.style.opacity=String(state.alpha/255);
    if(matchTimerFrame.dataset.asset!==state.frameAsset){
      matchTimerFrame.dataset.asset=state.frameAsset;
      matchTimerFrame.src=uiAssets[state.frameAsset].url;
    }
    matchTimer.setAttribute('aria-label',`Match time ${state.digits.slice(0,2).join('')}:${state.digits.slice(2).join('')}`);
    state.digits.forEach((digit,i)=>{
      const rect=SECTOR_MATCH_TIMER_RECTS.digits[i];
      const [u0,,v0]=sectorMatchTimerDigitUv(digit,state.isWarning);
      const atlasW=rect[2]/0.1,atlasH=rect[3]/0.5;
      Object.assign(matchTimerDigits[i].style,{backgroundSize:`${atlasW}px ${atlasH}px`,backgroundPosition:`${-u0*atlasW}px ${-v0*atlasH}px`});
    });
  }
  function timeOver(){
    if(!started||disposed||combat.terminalConfirmed)return;
    combat.applySectorTimeOver();
    combat.deathWindowOpen=false;
    terminalReportStarted=true;
    playTerminalMusic('timeout');
    setPaused(false);
  }
  async function reportOutcome(){
    terminalReportStarted=true;
    retry.hidden=true;exit.disabled=true;
    try{
      if(!combat.terminalConfirmed){
        const reportedDeadline=deathReadyAt;
        const reply=await onTerminal(combat.sectorOutcome,combat.sectorHitCredit,combat.baseWinnerTeam);
        if(disposed)return;
        if(reply?.outcome==='timeout'){timeOver();return;}
        if(!reply?.outcome){
          if(combat.terminalConfirmed)return;
          if(reply?.phase==='spectating'&&reportedDeadline===deathReadyAt){
            applyDeathState(reply);
            terminalReportStarted=false;
          }
          else terminalReportStarted=false;
          if(paused)setPaused(false);
          return;
        }
        combat.acknowledgeSectorOutcome();
        playTerminalMusic(reply.outcome);
        spectating=false;
        if(paused)setPaused(false);
      }else{
        resultReportStarted=true;
        await onResults({kills:combat.kills,playerKills:combat.slotKills,seconds:Math.floor(elapsed),hp:combat.hp,maxHp:combat.maxHp});
      }
    }
    catch(error){
      if(disposed)return;
      if(!combat.terminalConfirmed)terminalReportStarted=false;
      resultReportStarted=false;
      setPaused(true);results.textContent=error.message;retry.hidden=false;exit.disabled=false;
    }
  }
  function applyDeathState(sector){
    if(disposed||combat?.terminalConfirmed)return;
    if(!sector||sector.phase==='playing'){
      pendingDeathState=null;
      return;
    }
    if(!combat?.dead){
      if(sector.phase==='spectating'||(sector.phase==='dying'&&Number.isFinite(sector.deathReadyAt))){
        pendingDeathState={phase:sector.phase,deathReadyAt:sector.deathReadyAt};
      }
      return;
    }
    pendingDeathState=null;
    if(sector.phase==='spectating'){
      spectating=true;
      combat.deathWindowOpen=false;
      terminalReportStarted=false;
    }else if(sector.phase==='dying'&&Number.isFinite(sector.deathReadyAt)&&
      (spectating||deathReadyAt!==sector.deathReadyAt)){
      if(spectating)terminalReportStarted=false;
      spectating=false;
      deathReadyAt=sector.deathReadyAt;
      combat.deathWindowOpen=true;
    }
  }
  function applyLifeState(sector){
    if(disposed||!combat)return;
    applySectorRecoveryState({combat,sector,state:recoveryState,spectating,onResume:resumeAfterRecovery});
    applyDeathState(sector);
  }
  function resumeAfterRecovery(){
    deathReadyAt=null;voidDeathHudAt=null;
    pendingDeathState=null;
    spectating=false;
    if(!combat.completed&&!combat.terminalConfirmed)terminalReportStarted=false;
  }
  async function checkDeathWindow(){
    deathCheckPending=true;
    retry.hidden=true;exit.disabled=true;
    try{
      const reply=await onDeathCheck();
      if(disposed)return;
      if(reply.outcome==='timeout'){timeOver();return;}
      applyDeathState(reply);
      setPaused(false);
    }catch(error){
      if(!disposed){
        setPaused(true);results.textContent=error.message;retry.hidden=false;exit.disabled=false;
      }
    }finally{deathCheckPending=false;}
  }
  async function revive(){
    revivalPending=true;
    try{
      if(!authoritativeMode&&onDeathCheck&&deathReadyAt===null){
        await checkDeathWindow();
        if(disposed||combat.terminalConfirmed||deathReadyAt===null)return;
      }
      const deadline=deathReadyAt??voidDeathHudAt;
      if(!Number.isFinite(deadline)||Date.now()>=deadline||!combat.revivalPackReady(false))return;
      const reply=await onRevival?.();
      const sector=reply?.game?.sector;
      if(disposed)return;
      if(onRevival&&sector)applyLifeState(sector);
      else if(!onRevival&&combat.useRevivalPack())resumeAfterRecovery();
    }catch(error){if(!disposed)onStatus(error.message);}
    finally{revivalPending=false;}
  }
  retry.onclick=()=>combat.sectorOutcome==='die'&&deathReadyAt===null&&onDeathCheck?checkDeathWindow():reportOutcome();
  function setPaused(value){
    if(!value&&(!started||graphicsLost))return;
    paused=value;input.clear();simulation?.cancelBufferedInput();prevRenderSnap.captured=false;if(!started){last=0;accumulator=0;}pause.hidden=!value;
    cursorTimer.reset(performance.now());delete mount.dataset.sectorCursorHidden;
    if(value)chat.close();
    if(value&&combat){
      if(rule===2&&combat.voidDefeat&&!spectating&&!combat.terminalConfirmed)voidDeathHudAt??=Date.now()+5000;
    const outcome=combat.sectorOutcome;
      title.textContent=outcome==='clear'?title0+' 클리어':outcome==='die'?'캐릭터가 쓰러졌습니다':outcome==='timeout'?'시간 초과':title0;
      resume.hidden=Boolean(outcome);results.hidden=!outcome;
      help.hidden=Boolean(outcome);scope.hidden=Boolean(outcome);
      optionsBtn.hidden=Boolean(outcome);
      updateHelp();
    }
    if(!value)renderer?.domElement.focus();
  }
  const getActiveCodes=()=>optionsManager?optionsManager.getActiveBrowserCodes():['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyC','KeyV','KeyX','KeyZ'];
  const screenshotAvailable=()=>started&&renderer&&!document.hidden&&!graphicsLost&&!resultReportStarted&&!isControlHelpOpen(mount);
  function keydown(event){
    // Preserve the Korean F5 chat macro; even a paused/loading match must not refresh.
    if(event.code==='F5'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey){
      if(started&&!paused&&!resultReportStarted&&!isControlHelpOpen(mount)&&!event.isComposing)chat.keydown(event);
      event.preventDefault();return;
    }
    if((event.isComposing||event.keyCode===229)&&event.target?.matches?.('input,textarea,[contenteditable=true]'))return;
    if(handleControlHelpKey(event,toggleMatchControlHelp)||isControlHelpOpen(mount))return;
    if(event.code==='PrintScreen'&&screenshotAvailable()){
      event.preventDefault();
      if(!event.repeat&&!screenshotPending)screenshotRequested=true;
      screenshotKeyDown=true;
      return;
    }
    if(started&&!paused&&!resultReportStarted&&chat.keydown(event))return;
    if(fightStarted&&!paused&&!resultReportStarted&&combat.defeatReady&&!(rule===2&&(combat.deathWindowOpen||combat.voidDefeat&&!spectating))&&!combat.terminalConfirmed&&isSpectatorCameraKey(event.code,optionsManager?.getKeybindings?.())){
      event.preventDefault();
      if(!event.repeat){
        observedSlot=resolveSpectatorSlot({localSlot:combat.localPlayerSlot,observedSlot,localDead:true,
          players:combat.allCombatPlayers(),key:event.code,rule,localPosition:combat.localPlayerPosition,bindings:optionsManager?.getKeybindings?.()});
      }
      return;
    }
    if(rule===2&&event.code==='KeyD'&&fightStarted&&!paused&&!event.repeat&&
        (authoritativeMode?combat?.mercenary&&playerInputOpen():combat?.requestMercenaryActivation())){
      if(authoritativeMode)pendingNetActions.mercD=true;
      event.preventDefault();
      return;
    }
    if(rule===3&&!event.repeat&&!paused&&playerInputOpen()&&(event.code==='KeyG'||event.code==='KeyB')){
      if(authoritativeMode){
        if(!combat.dead&&!combat.terminalConfirmed&&!combat.playerReaction){
          soundEngine?.playUiSound?.('BIG_BUTTON_CLICK');
          if(event.code==='KeyG')pendingNetActions.packOrBaseG=true;
          else pendingNetActions.baseB=true;
          event.preventDefault();return;
        }
      }else if(combat?.issueBaseCommand(event.code==='KeyG'?3:2)){soundEngine?.playUiSound?.('BIG_BUTTON_CLICK');
        event.preventDefault();return;
      }
    }
    if(rule===3&&event.code==='Tab'&&!paused&&playerInputOpen()){
      event.preventDefault();
      if(!event.repeat)baseHudCycle=(baseHudCycle+1)%4;
      return;
    }
    // 49a2c0: raw DIK 0x22 (G) uses the equipped RevivalPack while down, or Sector HP pack while alive (Sector rule 2 only).
    if(rule===2&&event.code===REVIVAL_PACK_KEY&&!event.repeat&&!paused){
      if(!deathCheckPending&&!revivalPending&&(!spectating&&Number.isFinite(deathReadyAt??voidDeathHudAt)&&(deathReadyAt??voidDeathHudAt)>Date.now())&&combat?.revivalPackReady(false)){
        event.preventDefault();void revive();return;
      }
      if(fightStarted&&combat?.hpPackReady()){
        event.preventDefault();
        if(authoritativeMode){
          pendingNetActions.packOrBaseG=true;
        }else if(!hpPackPending&&onHpPack){
          hpPackPending=true;
          void Promise.resolve().then(onHpPack).then(reply=>{
            if(!disposed&&Number.isInteger(reply?.hpPackRemaining))combat.useHpPack(reply.hpPackRemaining);
          }).catch(()=>{}).finally(()=>{hpPackPending=false;});
        }
        return;
      }
    }
    if(event.code==='Escape'){event.preventDefault();if(!event.repeat&&started&&(!combat?.sectorOutcome||combat.sectorOutcome==='clear'&&!resultReportStarted))setPaused(!paused);return;}
    if(getActiveCodes().includes(event.code)){event.preventDefault();if(!paused&&!event.repeat&&playerInputOpen())input.record(event.code,true,performance.now());}
  }
  function keyup(event){
    if(event.code==='PrintScreen'){
      if(screenshotAvailable()){
        event.preventDefault();
        if(!screenshotKeyDown&&!screenshotPending)screenshotRequested=true;
      }
      screenshotKeyDown=false;
      return;
    }
    if(fightStarted&&getActiveCodes().includes(event.code))input.record(event.code,false,performance.now());
  }
  function blur(){input.clear();simulation?.cancelBufferedInput();screenshotRequested=false;}
  function visibility(){
    if(!document.hidden)return;
    blur();
    soundEngine?.frameQueue?.flush();
  }
  window.addEventListener('keydown',keydown);window.addEventListener('keyup',keyup);window.addEventListener('blur',blur);document.addEventListener('visibilitychange',visibility);
  async function json(url,cache='default'){
    if(url.startsWith('/api/mesh?name=')){
      const name=decodeURIComponent(url.slice('/api/mesh?name='.length));
      return loadSharedMesh(name,{signal:controller.signal});
    }
    return fetchCachedJson(url,{cache,signal:controller.signal,pin:url.startsWith('/assets/ui/')});
  }
  let textureQuality=optionsManager?.settings?.graphicTexture??0;
  async function reloadTexturesForQuality(nextQuality){
    if(disposed||nextQuality===textureQuality)return;
    textureQuality=nextQuality;
    textureCache.clear();
    const paths=new Set();
    for(const info of trackedMaterials.values()){
      if(info.mapPath)paths.add(info.mapPath);
      if(info.stageOnePath)paths.add(info.stageOnePath);
    }
    const loaded=new Map();
    await Promise.all([...paths].map(async p=>{
      const tex=await texture(p).catch(()=>null);
      if(tex)loaded.set(p,tex);
    }));
    if(disposed)return;
    const oldTextures=new Set();
    for(const [mat,info] of trackedMaterials.entries()){
      if(info.mapPath&&loaded.has(info.mapPath)){
        if(mat.map&&mat.map!==loaded.get(info.mapPath))oldTextures.add(mat.map);
        mat.map=loaded.get(info.mapPath);
        mat.needsUpdate=true;
      }
      if(info.stageOnePath&&loaded.has(info.stageOnePath)){
        if(mat.alphaMap&&mat.alphaMap!==loaded.get(info.stageOnePath))oldTextures.add(mat.alphaMap);
        applyNativeMapStageOne(mat,loaded.get(info.stageOnePath));
        if(mat.alphaMap&&mat.alphaMap!==loaded.get(info.stageOnePath))textures.add(mat.alphaMap);
        mat.needsUpdate=true;
      }
    }
    const stillUsed=new Set();
    for(const mat of trackedMaterials.keys()){
      if(mat.map)stillUsed.add(mat.map);
      if(mat.alphaMap)stillUsed.add(mat.alphaMap);
    }
    for(const oldTex of oldTextures){
      if(!stillUsed.has(oldTex)){
        textures.delete(oldTex);
        oldTex.dispose?.();
      }
    }
  }
  async function texture(path){
    const key=nativeTextureQualityPath(path,textureQuality);
    if(!textureCache.has(key))textureCache.set(key,(async()=>{
      const template=await loadSharedTextureTemplate(path,textureQuality,{
        createLoader:kind=>kind==='DDS'?new DDSLoader():kind==='TGA'?new TGALoader():new SafeImageLoader(),
        colorSpace:THREE.NoColorSpace,
        signal:controller.signal,
        throwOnError:true,
      });
      if(disposed)throw Error('Sector closed');
      const t=template.clone();t.source=new THREE.Source(template.image);
      if(typeof t.image?.decode==='function')await t.image.decode().catch(()=>{});
      if(disposed){t.dispose?.();throw Error('Sector closed');}
      t.colorSpace=THREE.NoColorSpace;t.flipY=false;t.wrapS=t.wrapT=THREE.RepeatWrapping;configureModelTextureSampling(t,renderer,THREE);
      textures.add(t);
      return t;
    })());return textureCache.get(key);
  }
  async function object(data,animated=false,cullCW=false,partMaterialModes=null,fluidMaterial=null){
    const group=new THREE.Group();const cache=new Map();
    const texturePaths=new Set();
    for(const mesh of data.meshes){
      if(mesh.texture)texturePaths.add(mesh.texture);
      if(!animated&&!fluidMaterial&&mesh.materialFlags===2){
        const stageOne=nativeMapStageOneTexturePath(mesh.texture);
        if(!stageOne)throw Error('Missing original stage-1 map texture name');
        texturePaths.add(stageOne);
      }
    }
    const maps=new Map(await Promise.all([...texturePaths].map(async path=>[path,await texture(path)])));
    if(disposed)throw Error('Sector closed');
    const coplanarBiases=!animated&&!fluidMaterial?sectorMapCoplanarBias(data.meshes):null;
    for(let meshIndex=0;meshIndex<data.meshes.length;meshIndex++){
      const mesh=data.meshes[meshIndex];
      if(disposed)throw Error('Sector closed');
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(mesh.positions,3));geometry.setAttribute('normal',new THREE.Float32BufferAttribute(mesh.normals,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(mesh.uvs,2));geometry.setIndex(mesh.indices);geometries.add(geometry);
      const flags=Number.isInteger(mesh.materialFlags)?mesh.materialFlags:0;
      const decal=!animated&&!fluidMaterial&&sectorMapDecal(mesh);
      const coplanarBias=decal?0:Math.min(coplanarBiases?.get(meshIndex)??0,4);
      const partMode=partMaterialModes?.[mesh.part]??0;
      const key=`${mesh.texture??''}|${animated?'a':'m'}|${flags}|${cullCW?1:0}|${decal?1:0}|${coplanarBias}|${partMode}`;
      if(!cache.has(key)){
        const mapTex=maps.get(mesh.texture)??null;
        // D3DRS_LIGHTING is 0. Map flags come from FUN_004bd610 / FUN_004c10f0.
        // Actor flags come from FUN_00470410. The exported src/dest blend bytes
        // are not D3DBLEND values on the Training Camp map, so they are not read.
        // CCW is FrontSide under world.scale.z = -1 and the negated camera Z.
        const options=fluidMaterial??(animated?nativeActorMaterialOptions(flags,THREE):nativeMapMaterialOptions(flags,{cullCW},THREE));
        if(decal)Object.assign(options,{depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
        else if(coplanarBias>0)Object.assign(options,{polygonOffset:true,polygonOffsetFactor:coplanarBias,polygonOffsetUnits:coplanarBias*2});
        // Map stage 0 is MODULATE(TEXTURE, DIFFUSE) with the FVF 0x252 vertex
        // diffuse copied verbatim from the file (REA1628/1629/1644).
        // Actors are drawn lit (470410 / 5f1330 LIGHTING 1) with the light and
        // material that 4b2370 sets up, then the texture modulates the lit colour.
        const material=new THREE.MeshBasicMaterial({map:mapTex,...options,vertexColors:true});
        if(animated)applyNativeActorLighting(material);
        if(partMode)material.userData.partMaterialMode=partMode;
        // FUN_004c10f0: map flags == 2 bind the record +8 texture to stage 1
        // (TEXCOORDINDEX 1, alpha SELECTARG1 TEXTURE). Actors do not use it.
        if(!animated&&!fluidMaterial&&flags===2){
          const stageOneTex=maps.get(nativeMapStageOneTexturePath(mesh.texture));
          applyNativeMapStageOne(material,stageOneTex);
          if(material.alphaMap&&material.alphaMap!==stageOneTex)textures.add(material.alphaMap);
        }
        trackedMaterials.set(material,{
          mapPath:mesh.texture??null,
          stageOnePath:(!animated&&!fluidMaterial&&flags===2)?nativeMapStageOneTexturePath(mesh.texture):null,
        });
        cache.set(key,material);materials.add(material);
      }
      {
        const rgba=nativeDiffuseRgba(mesh.colors);
        if(!rgba||rgba.length!==mesh.positions.length/3*4)throw Error('Missing original vertex diffuse');
        geometry.setAttribute('color',new THREE.Float32BufferAttribute(rgba,4));
      }
      if(!animated&&!fluidMaterial&&flags===2){
        if(!mesh.uvs2)throw Error('Missing original second UV set');
        geometry.setAttribute('uv1',new THREE.Float32BufferAttribute(mesh.uvs2,2));
      }
      const node=new THREE.Mesh(geometry,cache.get(key));node.name=mesh.name;
      if(!animated&&!fluidMaterial)node.renderOrder=decal?-999:-1000;
      if(animated){
        if(!data.motion?.decoded&&data.motion?.tracks)decodeMotion(data);
        node.matrixAutoUpdate=false;node.userData.track=data.motion.decoded.get(mesh.boneName);if(!node.userData.track)throw Error('Missing original bone track');
      }
      group.add(node);
    }
    return group;
  }
  // Equipped gear (sector-gear.js): bone pieces ride the normal body, the mini
  // follows the player position. The stage aura stays on the surface below.
  const gearModelCache=new Map();
  async function buildGearView(world,sheetEquipment,bodyData,parentBot=bot){
    const pieces=[],boneGroup=new THREE.Group(),worldGroup=new THREE.Group();
    const gearEntries=equippedGear(sheetEquipment),hasBothFlags=hasBothFlagsEquipped(gearEntries);
    for(const entry of gearEntries){
      const def=GEAR_SLOTS[entry.slot];
      if(!gearModelCache.has(entry.file))gearModelCache.set(entry.file,json('/api/mesh?name='+entry.file).catch(()=>null));
      const model=await gearModelCache.get(entry.file);
      if(!model?.meshes?.length||disposed)continue;
      const piece=bindGearPiece(def,model,bodyData.motion.decoded,motion=>decodeMotion({motion}).motion.decoded,{hasBothFlags,stem:entry.stem});
      if(!piece)continue;
      if(def.key==='wing')piece.wingVariant=(roomGearRecord(sheetEquipment)?.gear?.wing??0)%10;
      const shaped={...model,motion:{decoded:new Map(piece.tracks)},meshes:model.meshes.map(mesh=>({...mesh,boneName:mesh.gearBone}))};
      for(const mesh of shaped.meshes)if(!shaped.motion.decoded.has(mesh.boneName))shaped.motion.decoded.set(mesh.boneName,new Float32Array(16));
      const node=await object(shaped,true);
      piece.node=node;
      piece.meshes=[...node.children];
      for(const [idx,mesh]of piece.meshes.entries()){
        mesh.userData.gearTrack=piece.tracks.get(model.meshes[idx].gearBone)??null;
        const rs=model.meshes[idx]?.renderState;
        const side=rs?createNativeMaterialOptions(rs,THREE).side:undefined;
        if(def.blend||(side!==undefined&&mesh.material.side!==side)){
          mesh.material=mesh.material.clone();
          materials.add(mesh.material);
          if(side!==undefined)mesh.material.side=side;
          if(def.blend){mesh.material.transparent=true;mesh.material.blending=THREE.NormalBlending;mesh.material.depthWrite=def.depthWrite;if(!def.depthWrite)mesh.renderOrder=10;}
          applyNativeActorLighting(mesh.material);
        }
      }
      (def.attach==='world'?worldGroup:boneGroup).add(node);pieces.push(piece);
    }
    if(!pieces.length)return null;
    parentBot.add(boneGroup);world.add(worldGroup);
    return {pieces,boneGroup,worldGroup};
  }
  function decodeMotion(data){
    if(!data?.motion)return data;
    if(!data.motion.decoded&&data.motion.tracks){
      data.motion.decoded=new Map(Object.entries(data.motion.tracks).map(([name,value])=>[name,decodeBase64Track(value)]));
    }
    return data;
  }
  function pose(object,data,group,time,looping=true){
    const clip=data.motion.groups[String(group)];
    if(!clip)return;
    const sample=sampleClipFrames(clip,time,SETTINGS.updatesPerSecond,looping);
    for(const mesh of object.children){
      interpolateTrackMatrix(mesh.userData.track,sample.f0,sample.f1,sample.alpha,SECTOR_MAT_SCRATCH);
      mesh.matrix.fromArray(SECTOR_MAT_SCRATCH);
      mesh.matrixWorldNeedsUpdate=true;
    }
  }
  function cloneMonsterParts(parts,ownMaterials){
    const map=ownMaterials?new Map():null;
    const owned=ownMaterials?[]:null;
    const meshes=[];
    for(const part of parts){
      let material=part.material;
      if(ownMaterials){
        material=map.get(part.material);
        if(!material){
          material=cloneNativeActorMaterial(part.material);
          map.set(part.material,material);
          owned.push(material);
          materials.add(material);
        }
      }
      const mesh=new THREE.Mesh(part.geometry,material);
      mesh.name=part.name;
      mesh.renderOrder=part.renderOrder;
      mesh.matrixAutoUpdate=false;
      mesh.userData.track=part.userData.track;
      meshes.push(mesh);
    }
    return {meshes,owned};
  }
  function disposeMonsterOwnedMaterials(monster){
    if(!monster?.ownedMaterials?.length)return;
    for(const mat of monster.ownedMaterials){
      mat.dispose?.();
      materials.delete(mat);
    }
    monster.ownedMaterials=null;
  }
  function ensureMonsterOwnedMaterials(monster){
    if(monster.ownedMaterials)return;
    const map=new Map();
    const owned=[];
    for(const mesh of monster.object.children){
      let mat=map.get(mesh.material);
      if(!mat){
        mat=cloneNativeActorMaterial(mesh.material);
        map.set(mesh.material,mat);
        owned.push(mat);
        materials.add(mat);
      }
      mesh.material=mat;
    }
    monster.ownedMaterials=owned;
  }
  function audioListenerPos(players=null){
    return resolveSectorAudioListener({
      localSlot:combat?.localPlayerSlot??0,
      observedSlot,
      localDead:Boolean(combat?.defeatReady),
      players:players??(combat&&observedSlot===combat.localPlayerSlot&&combat.defeatReady?combat.allCombatPlayers():[]),
      remotePlayers:combat?.remotePlayers??null,
      localPos:simulation,
    });
  }
  function playMotionSounds(ids,actor){
    if(typeof document!=='undefined'&&document.hidden)return;
    const listener=audioListenerPos();
    for(const id of ids)soundEngine?.queuePositionalGameSound?.(id,actor,listener);
  }
  function playGearSounds(view,actor,serial){
    if(!view?.pieces?.length||!actor)return;
    for(const piece of view.pieces){
      const sounds=piece.model?.sounds;
      if(!sounds)continue;
      if(piece.def.key==='gun'){
        if(actor.group===FIELD_GUN_ACTION){
          if(piece.lastSoundSerial!==serial){
            piece.lastSoundSerial=serial;
            playMotionSounds(sectorObjectSounds(piece.model,1,0),actor);
          }
        }else piece.lastSoundSerial=null;
      }
    }
  }
  function isDeathClipActive(actor,model,local){
    if(!actor||actor.group!==22)return false;
    if(local)return !combat.defeatReady;
    return !actor.deathClipComplete;
  }
  function playerEffectEntry(model=combat.playerModel,pose=combat.playerPose,slot=null){
    if(Number.isInteger(slot)&&slot!==combat.localPlayerSlot){
      const view=remoteViews.get(slot);
      const remote=combat.remotePlayers.get(slot);
      const rModel=model??(view&&remote?resolveRemotePlayerModel(view,remote):combat.playerModel);
      const rStem=modelEffectStems.get(rModel)??((view?.stem??playerStem)+(remote?.transformed?'-transformed':''));
      const rPose=pose??remote;
      return {key:'remote-'+slot,pose:rPose,model:rModel,stem:rStem,serial:pose?.actionSerial??remote?.actionSerial??0,active:!!rPose&&(!remote?.dead||isDeathClipActive(rPose,rModel,false))};
    }
    const stem=modelEffectStems.get(model)??(playerStem+(combat.transformed?'-transformed':''));
    return {key:'player',pose,model,stem,serial:simulation.actionId,active:!combat.defeatReady};
  }
  function remoteEffectEntries(){
    const entries=[];
    for(const [slot,view]of remoteViews.entries()){
      const remote=combat.remotePlayers.get(slot);
      if(!remote){
        effects?.timeline?.removeOwner('remote-'+slot);
        effects?.timeline?.removeOwner('remote-minibot-'+slot);
        effects?.timeline?.removeOwner('remote-wing-'+slot);
        effects?.timeline?.removeOwner('remote-fg-'+slot);
        motionAudio.remove('remote-'+slot);
        continue;
      }
      const rModel=resolveRemotePlayerModel(view,remote);
      const rStem=modelEffectStems.get(rModel)??(view.stem+(remote.transformed?'-transformed':''));
      entries.push({key:'remote-'+slot,pose:remote,model:rModel,stem:rStem,serial:remote.actionSerial,active:!remote.dead||isDeathClipActive(remote,rModel,false)});
      const rMini=view.gearView?.pieces.find(p=>p.def.slot===0);
      const rMiniEntry=miniBotEffectEntry(rMini,remote,combat.authoredTickFloat??combat.gearTick,!remote.dead,'remote-minibot-'+slot);
      if(rMiniEntry)entries.push(rMiniEntry);
      const rFg=view.gearView?.pieces.find(p=>p.def.key==='gun');
      const rFgEntry=fieldGunEffectEntry(rFg,remote,remote.actionSerial,!remote.transformed&&!remote.dead,'remote-fg-'+slot);
      if(rFgEntry)entries.push(rFgEntry);
      const wingPiece=!remote.transformed&&view.gearView?.pieces.find(p=>p.def.key==='wing');
      if(wingPiece){
        const wing=wingEffectEntry(wingPiece,remote,
          clipFrame(rModel,remote),!remote.dead,'remote-wing-'+slot,SIM_STEP);
        if(wing)entries.push(wing);
      }
    }
    return entries;
  }
  function defaultBackgroundTicker(onTick,intervalMs){
    if(typeof Worker==='function'&&typeof Blob==='function'&&typeof URL?.createObjectURL==='function'){
      let url=null,worker=null;
      try{
        const code=`const id=setInterval(()=>postMessage(0),${intervalMs});onmessage=e=>{if(e.data==="stop"){clearInterval(id);close();}};`;
        url=URL.createObjectURL(new Blob([code],{type:'application/javascript'}));
        worker=new Worker(url);
        worker.onmessage=()=>onTick();
        worker.onerror=()=>{};
        return ()=>{
          try{worker.postMessage('stop');}catch{}
          try{worker.terminate();}catch{}
          if(url){try{URL.revokeObjectURL(url);}catch{}url=null;}
        };
      }catch{
        if(url){try{URL.revokeObjectURL(url);}catch{}url=null;}
        if(worker)try{worker.terminate();}catch{}
      }
    }
    const id=setInterval(onTick,intervalMs);
    return ()=>clearInterval(id);
  }
  function updateObservedCamera(forceSnap=false,dt=SIM_STEP){
    if(!combat||!cameraTracker)return null;
    const allPlayers=combat.allCombatPlayers();
    const canSpectate=combat.defeatReady&&!(rule===2&&(combat.deathWindowOpen||combat.voidDefeat&&!spectating));
    observedSlot=resolveSpectatorSlot({
      localSlot:combat.localPlayerSlot,observedSlot,localDead:canSpectate,players:allPlayers,rule,localPosition:combat.localPlayerPosition,bindings:optionsManager?.getKeybindings?.(),
    });
    const baseTarget=allPlayers.find(p=>p.slot===observedSlot)??{x:simulation.x,y:simulation.y,z:simulation.z};
    const predErr=observedSlot===combat.localPlayerSlot?(predictionCtrl?.visualError??null):null;
    const observedTarget=predErr&&(predErr[0]||predErr[1]||predErr[2])
      ?{x:baseTarget.x+predErr[0],y:baseTarget.y+predErr[1],z:baseTarget.z+predErr[2]}
      :baseTarget;
    const switched=cameraSlot!==observedSlot;
    if(rule===2&&combat.voidDefeat&&!spectating&&observedSlot===combat.localPlayerSlot)return allPlayers;
    if(switched&&rule===2){
      const bounds=observedSlot===combat.localPlayerSlot?combat.bounds:combat.world?.getSectorBounds?.();
      cameraTracker.bounds=nativeSectorCameraBounds(combat.sector.scene,bounds??combat.block?.bounds,[cameraTracker.offset.x,cameraTracker.offset.y,cameraTracker.offset.z]);
    }
    if(forceSnap&&!switched)return allPlayers;
    cameraTracker.update(observedTarget,{snap:forceSnap||switched,dt});
    if(forceSnap||switched)prevRenderSnap.camera=null;
    cameraSlot=observedSlot;
    return allPlayers;
  }
  function captureRenderSnapshot(){
    prevRenderSnap.captured=true;
    const pp=combat.playerPose;
    prevRenderSnap.player={x:pp.x,y:pp.y,z:pp.z,facing:pp.facing,group:pp.group,frameTime:pp.frameTime};
    prevRenderSnap.authoredTickFloat=combat.authoredTickFloat??combat.gearTick;
    prevRenderSnap.remotes.clear();
    for(const [slot,remote]of combat.remotePlayers){
      prevRenderSnap.remotes.set(slot,{x:remote.x,y:remote.y,z:remote.z,facing:remote.facing,group:remote.group,frameTime:remote.frameTime});
    }
    prevRenderSnap.monsters.clear();
    for(const enemy of combat.enemies){
      if(enemy.active)prevRenderSnap.monsters.set(enemy.id,{x:enemy.x,y:enemy.y,z:enemy.z,facing:enemy.facing,group:enemy.group,frameTime:enemy.frameTime});
    }
    prevRenderSnap.drops.clear();
    for(const item of dropField.list){
      prevRenderSnap.drops.set(item.key,{x:item.x,y:item.y,z:item.z,yaw:sectorDropYaw(item.frame)});
    }
    prevRenderSnap.pushables.clear();
    for(const obj of collisionWorld.pushableObjects??[]){
      prevRenderSnap.pushables.set(obj.instanceIndex,Float32Array.from(obj.matrix));
    }
    prevRenderSnap.projectiles.clear();
    for(const pr of combat.enemyProjectiles??[]){
      if(pr.position)prevRenderSnap.projectiles.set(pr.id,[pr.position[0],pr.position[1],pr.position[2]]);
    }
    for(const pr of combat.fieldGunProjectiles??[]){
      if(pr.position)prevRenderSnap.projectiles.set(pr.id,[pr.position[0],pr.position[1],pr.position[2]]);
    }
    if(cameraTracker){
      prevRenderSnap.camera={
        eyeX:cameraTracker.eye.x,eyeY:cameraTracker.eye.y,eyeZ:cameraTracker.eye.z,
        targetX:cameraTracker.target.x,targetY:cameraTracker.target.y,targetZ:cameraTracker.target.z,
      };
    }
  }
  function advanceSimulation(now){
    if(disposed)return;
    if(started&&!fightStarted&&now>=openingEndsAt){
      fightStarted=true;input.clear();last=0;accumulator=0;prevRenderSnap.captured=false;
      if(!terminalMusicPlayed)soundEngine?.bgmManager?.transition('sector_playing',sectorBgm);
    }
    // Run the 60 Hz gameplay simulation independently of rendering with sub-tick
    // render interpolation. A one-second catch-up budget bounds work after stalls.
    const dt=last?Math.min(Math.max(0,(now-last)/1000),0.15):0;last=now;
    if(started&&fightStarted){
      accumulator+=dt;
      while(accumulator+1e-9>=SIM_STEP){
        captureRenderSnapshot();
        playerAfterimages.step(combat.transformed||combat.defeatReady?null:combat.playerPose,SIM_STEP);
        for(const [slot,view] of remoteViews){
          const remote=combat.remotePlayers.get(slot);
          if(remote&&!remote.transformed&&!remote.dead){
            const [dx,dy,dz]=playerDisplayOffset(remote);
            view.afterimages.step({...remote,x:remote.x+dx,y:remote.y+dy,z:remote.z+dz},SIM_STEP);
          }else view.afterimages.step(null,SIM_STEP);
        }
        let pendingBatchInput=null;
        if(playerInputOpen()){
          const controls=paused?{left:false,right:false,up:false,down:false,attack:false,jump:false,run:false,guard:false,attackPressed:false,jumpPressed:false}:input.sample(now-(accumulator-SIM_STEP)*1000);
          combat.stepPlayer(controls,SIM_STEP);
          if(!combat.sectorOutcome)elapsed+=SIM_STEP;
          if(authoritativeMode&&predictionCtrl&&netTransport&&!paused){
            const actionHint=pendingNetActions.emoteGroup&0xff;
            const netControls={
              ...controls,
              packOrBaseG:pendingNetActions.packOrBaseG,
              baseB:pendingNetActions.baseB,
              mercD:pendingNetActions.mercD,
              emote:pendingNetActions.emoteGroup>0,
            };
            pendingNetActions.packOrBaseG=false;
            pendingNetActions.baseB=false;
            pendingNetActions.mercD=false;
            pendingNetActions.emoteGroup=0;
            pendingBatchInput={netControls,actionHint};
          }
        }
        if(authoritativeMode&&netTransport&&(!playerInputOpen()||paused)){
          const ackTick=netTransport.lastSnapshotTick??0;
          if(ackTick!==lastIdleAckSnapshotTick){
            netTransport.sendSnapshotAck?.(interpBuffer?.getRenderTick?.()??0,ackTick);
            lastIdleAckSnapshotTick=ackTick;
          }
        }
        combat.step(SIM_STEP);
        if(pendingBatchInput){
          const batch=predictionCtrl.recordLocalTick(pendingBatchInput.netControls,{
            ...simulation.capturePredictionState(),
            hasReaction:Boolean(combat.playerReaction),
            reactionGroup:combat.playerReaction?.group??0,
            reactionFrameTime:combat.playerReaction?.frameTime??0,
          },pendingBatchInput.actionHint);
          netTransport.sendInputBatch(batch.commands,interpBuffer.getRenderTick(),netTransport.lastSnapshotTick,batch.latestInputTick);
          lastIdleAckSnapshotTick=netTransport.lastSnapshotTick;
        }
        if(authoritativeMode){
          predictionCtrl?.stepVisualError(SIM_STEP);
          const sampled=interpBuffer?.sample(performance.now());
          if(sampled)combat?.applyAuthoritativeSnapshot(sampled);
        }
        luckyBanner.step(SIM_STEP);
        for(const view of holodeckTileViews){
          const {tile,stages}=view;
          const prev=view.lastSoundState;
          if(!prev||prev.resource!==tile.resource||prev.group!==tile.animGroup||prev.frame!==tile.animFrame){
            view.lastSoundState={resource:tile.resource,group:tile.animGroup,frame:tile.animFrame};
            const stage=stages.get(tile.resource);
            if(stage?.sounds)playMotionSounds(sectorObjectSounds(stage,tile.animGroup,tile.animFrame),view.soundOrigin);
          }
        }
        for(const view of dynamicObjectViews){
          if(!view.sounds)continue;
          const dynObj=collisionWorld.dynamicObjects?.find(o=>o.slot===view.slot);
          const dynFrame=dynObj?dynObj.frame:(combat.gearTick%view.frameCount);
          if(dynFrame===view.lastSoundFrame)continue;
          view.lastSoundFrame=dynFrame;
          const posMesh=view.meshes.find(m=>m.track&&dynFrame*16+16<=m.track.length&&(m.track[dynFrame*16+12]||m.track[dynFrame*16+13]||m.track[dynFrame*16+14]))??view.meshes.find(m=>m.track&&dynFrame*16+16<=m.track.length);
          const actor=posMesh?{x:posMesh.track[dynFrame*16+12],y:posMesh.track[dynFrame*16+13],z:posMesh.track[dynFrame*16+14]}:null;
          playMotionSounds(sectorObjectSounds(view,0,dynFrame),actor);
        }
        for(const view of conveyorViews){
          if(view.resource===0)continue;
          const {switchGroup,switchFrame}=collisionWorld.conveyor;
          if(view.lastSoundState?.group!==switchGroup||view.lastSoundState?.frame!==switchFrame){
            view.lastSoundState={group:switchGroup,frame:switchFrame};
            playMotionSounds(sectorObjectSounds(view.geo,switchGroup,switchFrame),view.origin);
          }
        }
        for(const view of fluidEventViews){
          if(!view.sounds||!(view.length>0))continue;
          const localFrame=((combat.gearTick%view.length)+view.length)%view.length;
          if(localFrame===view.lastSoundFrame)continue;
          view.lastSoundFrame=localFrame;
          playMotionSounds(sectorObjectSounds(view,view.group,localFrame),view.origin);
        }
        for(const packet of combat.takeOutboundMatchPackets())sendMatchPacket?.(packet);
        for(const item of dropField.list){
          if(!(item.model?.animationHeader.groupCount>=2))continue;
          const {group,counter}=item;
          if(group===1)collisionWorld.carryConveyor(item,SIM_STEP);
          const dropStep=advanceSectorDrop(item,item.model,dropScene,collisionWorld,SIM_STEP);
          if(dropStep?.voidDespawn){
            dropField.remove(item.key);
            removeDrop(item.key);
            continue;
          }
          if(group!==item.group||counter!==item.counter)playMotionSounds(sectorObjectSounds(item.model,item.group,item.counter),item);
        }
        {
          const player=combat.playerPose;
          if(!combat.defeatReady||isDeathClipActive(player,combat.playerModel,true)){
            playMotionSounds(motionAudio.step('player',motionSounds,combat.playerModel,player,player.actionId),player);
            if(!combat.transformed&&!combat.defeatReady)playGearSounds(gearView,player,player.actionId);
          }else motionAudio.remove('player');
          for(const enemy of combat.enemies){
            if(!enemy.active||enemy.state==='dead')motionAudio.remove(enemy.id);
            else playMotionSounds(motionAudio.step(enemy.id,motionSounds,enemy.model,enemy,enemy.actionSerial),enemy);
          }
          for(const [slot,view]of remoteViews.entries()){
            const remote=combat.remotePlayers.get(slot);
            const rModel=remote?resolveRemotePlayerModel(view,remote):null;
            if(!remote||(remote.dead&&!isDeathClipActive(remote,rModel,false)))motionAudio.remove('remote-'+slot);
            else{
              playMotionSounds(motionAudio.step('remote-'+slot,motionSounds,rModel,remote,remote.actionSerial),remote);
              if(!remote.transformed&&!remote.dead)playGearSounds(view.gearView,remote,remote.actionSerial);
            }
          }
        }
        labelTimeline.step(combat.events,true,new Set(combat.allCombatPlayers().map(p=>p.slot)),SIM_STEP);
        damageTimeline.step(combat.events,SIM_STEP);
        for(const ev of combat.events){
          if(ev.type==='drop-pickup-notice'&&ev.id>lastPickupNoticeEventId){
            lastPickupNoticeEventId=ev.id;
            chat?.announcePickup?.(ev.text);
          }
          if(ev.eventId>lastRadarEventId){
            lastRadarEventId=ev.eventId;
            if(ev.type==='pvp-hit'||ev.type==='pvp-field-gun-hit'||ev.type==='player-hit'){
              const victimSlot=Number.isInteger(ev.targetSlot)?ev.targetSlot:(Number.isInteger(ev.slot)?ev.slot:null);
              if(victimSlot!==null)radarFlashUntil.set(victimSlot,performance.now()+600);
            }
          }
        }
        const miniPiece=gearView?.pieces.find(p=>p.def.slot===0);
        const miniEntry=miniBotEffectEntry(miniPiece,combat.playerPose,combat.authoredTickFloat??combat.gearTick,!combat.defeatReady);
        const fgPiece=gearView?.pieces.find(p=>p.def.key==='gun');
        const fgEntry=fieldGunEffectEntry(fgPiece,combat.playerPose,simulation.actionId,!combat.transformed&&!combat.defeatReady,'fg');
        const wingPiece=!combat.transformed&&gearView?.pieces.find(p=>p.def.key==='wing');
        const wing=wingPiece&&wingEffectEntry(wingPiece,
          combat.playerPose,clipFrame(combat.playerModel,combat.playerPose),!combat.defeatReady,'wing',SIM_STEP);
        const mapEffectEntries=[];
        for(const view of holodeckTileViews){
          const stage=view.stages.get(view.tile.resource);
          if(!stage?.events?.length)continue;
          const groupLen=stage.groups?.[view.tile.animGroup]??1;
          const first=view.tile.animGroup>0?(stage.groups?.[0]??0):0;
          mapEffectEntries.push({
            key:'holo-'+view.tile.instanceIndex,stem:'holo-'+view.tile.resource,active:view.tile.resource>=2&&view.tile.resource<=5,
            serial:view.tile.resource*10+view.tile.animGroup,events:stage.events,
            pose:{x:view.soundOrigin.x,y:view.soundOrigin.y,z:view.soundOrigin.z,facing:0,scale:1,group:view.tile.animGroup,frameTime:view.tile.animFrame/SETTINGS.updatesPerSecond},
            model:{motion:{groups:{[view.tile.animGroup]:{first,length:groupLen}},decoded:stage.tracks}},
          });
        }
        for(const view of dynamicObjectViews){
          if(!view.events?.length)continue;
          const dynObj=collisionWorld.dynamicObjects?.find(o=>o.slot===view.slot);
          const dynFrame=dynObj?dynObj.frame:(combat.gearTick%Math.max(1,view.frameCount));
          mapEffectEntries.push({
            key:'dyn-'+view.slot,stem:'dyn-'+view.slot,active:true,serial:0,events:view.events,
            pose:{x:0,y:0,z:0,facing:0,scale:1,group:0,frameTime:dynFrame/SETTINGS.updatesPerSecond},
            model:{motion:{groups:{0:{first:0,length:Math.max(1,view.frameCount)}},decoded:view.worldTracks}},
          });
        }
        for(const [kIdx,view] of kinbeltAmbientViews.entries()){
          if(!view.events?.length)continue;
          const f=((combat.gearTick%Math.max(1,view.totalFrames))+Math.max(1,view.totalFrames))%Math.max(1,view.totalFrames);
          mapEffectEntries.push({
            key:'kbamb-'+kIdx,stem:'kbamb-'+view.resource,active:true,serial:0,events:view.events,
            pose:{x:view.origin.x,y:view.origin.y,z:view.origin.z,facing:0,scale:1,group:0,frameTime:f/SETTINGS.updatesPerSecond},
            model:{motion:{groups:{0:{first:0,length:Math.max(1,view.totalFrames)}},decoded:view.decodedTracks}},
          });
        }
        for(const view of fluidEventViews){
          if(!view.events?.length||!(view.length>0))continue;
          const f=((combat.gearTick%view.length)+view.length)%view.length;
          mapEffectEntries.push({
            key:view.key,stem:view.key,active:true,serial:0,events:view.events,
            pose:{x:view.origin.x,y:view.origin.y,z:view.origin.z,facing:0,scale:1,group:view.group,frameTime:f/SETTINGS.updatesPerSecond},
            model:{motion:{groups:{[view.group]:{first:view.start+view.offset,length:view.length}},decoded:view.tracks}},
          });
        }
        const effectQuality=optionsManager?.settings?.graphicEffect??0;
        effects.step(SIM_STEP,[
          playerEffectEntry(),
          ...remoteEffectEntries(),
          ...(miniEntry?[miniEntry]:[]),
          ...(fgEntry?[fgEntry]:[]),
          ...(wing?[wing]:[]),
          ...mapEffectEntries,
          ...dropField.list.map(sectorDropEffectEntry).filter(Boolean),
          ...monsters.map(m=>{const e=combat.enemies.find(e=>e.id===m.id);return {key:'enemy-'+e.id,pose:e,model:m.data,stem:sectorImageStem(e.image),active:e.active&&e.state!=='dead',serial:e.actionSerial};})
        ],effectQuality);
        projectileView?.step?.(SIM_STEP,[...combat.enemyProjectiles,...combat.fieldGunProjectiles],effectQuality);
        const audioPlayers=updateObservedCamera(false);
        if(!document.hidden&&soundEngine){
          soundEngine.updateFrame(audioListenerPos(audioPlayers));
        }
        accumulator-=SIM_STEP;
      }
    }
    // 2f25 drop entries become 463a30 ground items at the defeated actor's position.
    if(!authoritativeMode){
      for(const report of combat.takeKillReports())void Promise.resolve(onKill?.(report)).then(next=>{
        const sector=next?.game?.sector;
        if(sector?.outcome==='timeout')timeOver();
        announceDrops(sector?.drops,sector?.recoveryEpoch);
        updateLuckyBanner(sector?.luckyStartedAt);
      }).catch(()=>{});
      for(const report of combat.takeNetSysStateReports()){
        console.warn('[sector] reporting 0x2b4a net-sys-state',{
          ...report,
          localSlot:combat.localPlayerSlot,
          localWsDisconnected:combat.localWsDisconnected,
          connectedPeerSlots:combat.connectedPeerSlots?[...combat.connectedPeerSlots]:null,
          peers:[...combat.remotePlayers.values()].map(r=>({
            slot:r.slot,wsDisconnected:r.wsDisconnected,linkStale:r.linkStale,
            lastPongAt:r.lastPongAt,lastPacketAt:r.lastPacketAt,rttMs:r.rttMs,
          })),
        });
        void Promise.resolve(onNetSysState?.(report)).catch(()=>{});
      }
      if(dropField&&!paused&&(!resultReportStarted||combat.sectorOutcome==='clear')&&playerInputOpen()&&!combat.dead&&onPickup)for(const item of dropField.touching(simulation,combat.playerModel?.motion?.radius)){
        void Promise.resolve(onPickup({kind:item.kind,type:item.type})).then(next=>{
          if(dropField.items.get(item.key)!==item)return;
          const drops=next?.game?.sector?.drops;
          const drop=drops?.find(d=>(d.kind&255)===item.kind&&(d.type&255)===item.type&&(d.spawnId??0)===item.spawnId)
            ??drops?.find(d=>(d.kind&255)===item.kind&&(d.type&255)===item.type);
          if(next?.game?.sector?.outcome==='timeout')timeOver();
          if(drop?.picked){
            confirmDropPickup(item.key,drop,next.game.sector.recoveryEpoch);
            applyLifeState(next.game.sector);
          }
          else dropField.resolve(item.key,false);
        }).catch(()=>{if(dropField.items.get(item.key)===item)dropField.resolve(item.key,false);});
      }
    }else{
      combat.takeKillReports();
      combat.takeNetSysStateReports();
    }
    if(combat.dead&&pendingDeathState){
      const nextDeath=pendingDeathState;
      pendingDeathState=null;
      applyDeathState(nextDeath);
    }
    const outcome=combat.sectorOutcome;
    const status=outcome?(combat.terminalConfirmed?(outcome==='clear'?title0+' 클리어':outcome==='timeout'?'시간 초과':title0+' 패배'):spectating?'관전 중':combat.deathWindowOpen?'부활':'게임 서버 응답 대기 중…'):`${title0} · 구간 ${combat.blockIndex+1}/${combat.sector.dungeon.blocks.length} · ${combat.alive} 적 남음`;
    if(!graphicsLost&&status!==lastStatus){lastStatus=status;onStatus(status);}
    if(outcome&&(outcome==='clear'||!spectating)&&!terminalReportStarted&&!revivalPending){
      if(outcome!=='clear')input.clear();
      if(authoritativeMode&&combat.isPvpRule()){
        combat.deathWindowOpen=false;
      }else if(authoritativeMode){
        // Authoritative Sector/Base death-check and terminal settlement are server-driven.
      }else if(outcome==='die'&&onDeathCheck&&deathReadyAt===null&&rule===2){
        if(!deathCheckPending)void checkDeathWindow();
      }else if(outcome==='clear'||(deathReadyAt??voidDeathHudAt??0)<=Date.now()){
        combat.deathWindowOpen=false;
        void reportOutcome();
      }
    }
    if(combat.terminalConfirmed&&endStartedAt===null)endStartedAt=now;
    if(endStartedAt!==null&&now>=endStartedAt+SECTOR_END_BANNER_HOLD_MS&&!resultReportStarted&&!paused)void reportOutcome();
  }
  function renderFrame(now){
    if(started&&!paused&&!resultReportStarted&&!cursorTimer.visible(now))mount.dataset.sectorCursorHidden??='';
    else delete mount.dataset.sectorCursorHidden;
    if(fightStarted&&!resultReportStarted&&(announcedBlock!==combat.blockIndex||cameraBoundsLock!==combat.forwardLockIndex)){
      if(rule===2&&announcedBlock>=0&&combat.blockIndex>announcedBlock&&!combat.terminalConfirmed){
        stageClearBannerAt=now;
      }
      if(announcedBlock!==combat.blockIndex)chat.announceBlock(combat.block);
      announcedBlock=combat.blockIndex;
      cameraBoundsLock=combat.forwardLockIndex;
      if(cameraTracker){
        cameraTracker.bounds=nativeSectorCameraBounds(combat.sector.scene,rule===2?((observedSlot===combat.localPlayerSlot?combat.bounds:combat.world?.getSectorBounds?.())??combat.block?.bounds):null,[cameraTracker.offset.x,cameraTracker.offset.y,cameraTracker.offset.z]);
      }
    }
    const renderAlpha=(!started||!fightStarted||paused||!prevRenderSnap.captured)?1:Math.max(0,Math.min(1,accumulator/SIM_STEP));
    const subTickSec=(!started||!fightStarted||paused)?0:Math.max(0,accumulator);
    const {x,y,z,group,frameTime,facing}=simulation,playerPose=combat.playerPose;
    const prevP=prevRenderSnap.player;
    const snapLocal=!prevP||renderAlpha>=1||Math.hypot(playerPose.x-prevP.x,playerPose.y-prevP.y,playerPose.z-prevP.z)>150;
    const predErr=combat.voidDefeat?[0,0,0]:(predictionCtrl?.visualError??[0,0,0]);
    let drawX=(snapLocal?x:lerpVal(prevP.x,playerPose.x,renderAlpha))+predErr[0];
    const drawY=(snapLocal?y:lerpVal(prevP.y,playerPose.y,renderAlpha))+predErr[1];
    let drawZ=(snapLocal?z:lerpVal(prevP.z,playerPose.z,renderAlpha))+predErr[2];
    if(rule===2&&combat.forwardLockIndex>0&&!combat.voidDefeat&&combat.bounds){
      const b=combat.bounds,r=simulation.radius??0;
      const rx=Math.min(r,(b.xMax-b.xMin)*.499),rz=Math.min(r,(b.zMax-b.zMin)*.499);
      drawX=Math.max(b.xMin+rx,Math.min(b.xMax-rx,drawX));
      drawZ=Math.max(b.zMin+rz,Math.min(b.zMax-rz,drawZ));
    }
    const drawFacing=snapLocal?facing:lerpAngle(prevP.facing,playerPose.facing,renderAlpha);
    const activeModel=combat.playerModel;
    if(altTransformedBody){
      const targetBody=combat.transformed&&activeModel===altTransformedBody.data?altTransformedBody:primaryTransformedBody;
      playerBodies.set('transformed',targetBody);
      if(targetBody!==primaryTransformedBody)primaryTransformedBody.node.visible=false;
      if(targetBody!==altTransformedBody)altTransformedBody.node.visible=false;
    }
    const drawFrameTime=(!paused&&fightStarted&&prevP&&prevP.group===playerPose.group&&subTickSec>0)?playerPose.frameTime+subTickSec:playerPose.frameTime;
    const hasPredErr=drawX!==x||drawY!==y||drawZ!==z;
    const drawPlayerPose=(snapLocal&&drawFrameTime===playerPose.frameTime)
      ?(hasPredErr?{...playerPose,x:drawX,y:drawY,z:drawZ}:playerPose)
      :{...playerPose,x:drawX,y:drawY,z:drawZ,facing:drawFacing,frameTime:drawFrameTime};
    const activePlayerBody=updatePlayerBodyView(playerBodies,drawPlayerPose,combat.transformed,activeModel);
    const drawGearTick=(combat.authoredTickFloat??combat.gearTick)+subTickSec*SETTINGS.updatesPerSecond;
    {const pending=combat.transformPreview?.flags.inhibited??false,renderNow=performance.now();
      if(pending&&!transformFlash.pending)transformFlash.clock=Math.trunc(renderNow)>>>0;
      transformFlash.pending=pending;
      let flashLit=false;if(pending){const step=nativeTransformFlashStep(transformFlash.clock,renderNow);transformFlash.clock=step.clock;flashLit=step.lit;}
      // Native 470410 uses team 0 in Sector/Individual and 1/2 in Team/Base Battle.
      const localTeam=(rule===1||rule===3)?combat.playerTeam(combat.localPlayerSlot,combat.localPlayerPosition):0;
      const tint=nativePlayerStatusTint({recoveryProtected:combat.recoveryProtected,transformPending:pending,flashLit,transformed:combat.transformed,team:localTeam});
      const activeBodies=[...playerBodies.values(),...(altTransformedBody?[altTransformedBody]:[])];
      if(nativeLocalBodyHidden({isPvp:combat.isPvpRule(),voidDefeat:combat.voidDefeat,defeatReady:combat.defeatReady,deathReplyReceived:deathReadyAt!==null||combat.terminalConfirmed&&combat.sectorOutcome==='die'}))for(const body of activeBodies)body.node.visible=false;
      if(gearView){const normal=playerBodies.get('normal'),shown=normal.node.visible;gearView.boneGroup.visible=gearView.worldGroup.visible=shown;
        if(shown)updateGearMeshes(gearView.pieces,normal.sample??normal.frame??0,drawGearTick);
        gearView.boneGroup.traverse(o=>{if(o.material)setNativeActorTint(o.material,tint);});}
      updateLocalPartMaterials(renderNow,{transformPending:pending,tint});
      for(const body of activeBodies)if(body!==playerBodies.get('normal'))body.node.traverse(o=>{if(o.material)setNativeActorTint(o.material,tint);});}
    playerAfterimages.draw(playerBodies.get('normal').node.visible);
    // Update the camera on the 60 Hz simulation tick and interpolate sub-tick eye/target on high-Hz monitors.
    const allPlayers=combat.allCombatPlayers();
    const canSpectate=combat.defeatReady&&!(rule===2&&(combat.deathWindowOpen||combat.voidDefeat&&!spectating));
    observedSlot=resolveSpectatorSlot({
      localSlot:combat.localPlayerSlot,observedSlot,localDead:canSpectate,players:allPlayers,rule,localPosition:combat.localPlayerPosition,bindings:optionsManager?.getKeybindings?.(),
    });
    const switchedSpec=cameraSlot!==observedSlot;
    if(switchedSpec)updateObservedCamera(true);
    if(cameraTracker){
      const prevCam=prevRenderSnap.camera;
      if(!switchedSpec&&prevCam&&renderAlpha<1&&Math.hypot(cameraTracker.eye.x-prevCam.eyeX,cameraTracker.eye.y-prevCam.eyeY,cameraTracker.eye.z-prevCam.eyeZ)<150){
        camera.position.set(lerpVal(prevCam.eyeX,cameraTracker.eye.x,renderAlpha),lerpVal(prevCam.eyeY,cameraTracker.eye.y,renderAlpha),-lerpVal(prevCam.eyeZ,cameraTracker.eye.z,renderAlpha));
        camera.lookAt(lerpVal(prevCam.targetX,cameraTracker.target.x,renderAlpha),lerpVal(prevCam.targetY,cameraTracker.target.y,renderAlpha)+cameraTracker.targetOffsetY,-lerpVal(prevCam.targetZ,cameraTracker.target.z,renderAlpha));
        camera.updateMatrixWorld();
      }else{
        cameraTracker.applyToThreeCamera(camera);
      }
    }
    const snapPx=v=>Math.abs(v-Math.round(v))<1e-4?Math.round(v):v;
    const projectHud=(wx,wy,wz)=>{
      hudProjectVec.set(wx,wy,-wz).project(camera);
      return hudProjectVec.z>=-1&&hudProjectVec.z<=1?{x:snapPx(hudProjectVec.x*camera.aspect*300+400),y:snapPx((1-hudProjectVec.y)*300)}:null;
    };
    const projectHudRaw=(wx,wy,wz)=>{
      hudViewVec.set(wx,wy,-wz).applyMatrix4(camera.matrixWorldInverse);
      hudProjectVec.set(wx,wy,-wz).project(camera);
      return {x:hudProjectVec.x*camera.aspect*300+400,y:(1-hudProjectVec.y)*300,inFront:hudViewVec.z<0};
    };
    const interpRemotes=new Map();
    for(const [slot]of remoteViews.entries()){
      const remote=combat.remotePlayers.get(slot);
      if(!remote)continue;
      const [rox,roy,roz]=playerDisplayOffset(remote);
      const prevR=prevRenderSnap.remotes.get(slot);
      const snapR=!prevR||renderAlpha>=1||Math.hypot(remote.x-prevR.x,remote.y-prevR.y,remote.z-prevR.z)>150;
      const rx=snapR?remote.x:lerpVal(prevR.x,remote.x,renderAlpha);
      const ry=snapR?remote.y:lerpVal(prevR.y,remote.y,renderAlpha);
      const rz=snapR?remote.z:lerpVal(prevR.z,remote.z,renderAlpha);
      const rfacing=snapR?remote.facing:lerpAngle(prevR.facing,remote.facing,renderAlpha);
      const rFrameTime=(!paused&&fightStarted&&prevR&&prevR.group===remote.group&&subTickSec>0)?remote.frameTime+subTickSec:remote.frameTime;
      const dispRemote=(rox||roy||roz||!snapR||rFrameTime!==remote.frameTime)
        ?{...remote,x:rx+rox,y:ry+roy,z:rz+roz,facing:rfacing,frameTime:rFrameTime}:remote;
      interpRemotes.set(slot,{dispRemote,rFrameTime});
    }
    const effectPoseOverrides=new Map([
      ['player',drawPlayerPose],
      ['wing',drawPlayerPose],
      ['minibot',drawPlayerPose],
    ]);
    for(const [slot,{dispRemote}]of interpRemotes.entries()){
      effectPoseOverrides.set('remote-'+slot,dispRemote);
    }
    const interpPlayers=new Map([[combat.localPlayerSlot,drawPlayerPose]]);
    for(const [slot,{dispRemote}]of interpRemotes.entries())interpPlayers.set(slot,dispRemote);
    const interpEnemies=new Map();
    drawLuckyBanner(allPlayers,projectHud,interpPlayers);
    const awardNow=Date.now();
    for(const [slot,award] of itemAwards){
      if(award.expiresAt<=awardNow){
        award.node?.remove();
        itemAwards.delete(slot);
        continue;
      }
      const actor=slot===combat.localPlayerSlot?drawPlayerPose:(interpRemotes.get(slot)?.dispRemote??combat.remotePlayers.get(slot));
      const rect=sectorItemAwardRect(actor&&projectHud(actor.x,actor.y+190,actor.z),award.expiresAt,awardNow);
      if(!rect){if(award.node)award.node.hidden=true;continue;}
      if(!award.node){
        award.node=renderAbilityIcon?.(award.itemId,rect,mount);
        award.node?.classList.add('sector-combat-label');
      }
      if(award.node){
        award.node.hidden=false;
        award.node.style.left=rect[0]+'px';
        award.node.style.top=rect[1]+'px';
      }
    }
    const preview=combat.transformPreview;
    const preparation=preview?.enabled?nativeTransformPreparationFill(preview.rules,preview.state(),preview.now()):null;
    const screenAnchor=preparation===null?null:projectHud(drawX,drawY+activeModel.motion.bodyHeight+35,drawZ);
    for(const [i,node] of preparationGauge.entries()){
      node.hidden=!screenAnchor;
      if(node.hidden)continue;
      // 47bebb: world nameplate rectangle adds +70 / +112 after projection.
      const left=Math.trunc(screenAnchor.x-21)+5*i,right=Math.trunc(screenAnchor.x+20)-5*i;
      const top=Math.trunc(screenAnchor.y+70),bottom=Math.trunc(screenAnchor.y+112);
      Object.assign(node.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
      if(i)node.style.clipPath=`inset(0 ${(1-preparation)*100}% 0 0)`;
    }
    bulletFrustum.setFromProjectionMatrix(bulletViewProjection.multiplyMatrices(bulletProjectionMatrix,camera.matrixWorldInverse));
    collisionWorld.updateProjectileVolumes(collisionWorld.monsterBulletInView);
    const activeDamage=new Set(damageTimeline.instances.map(pop=>pop.id));
    for(const [id,{node}]of damageNodes)if(!activeDamage.has(id)){node.remove();damageNodes.delete(id);}
    for(const pop of damageTimeline.instances){
      let entry=damageNodes.get(pop.id);
      if(!entry){
        const node=document.createElement('div');node.className='sector-damage';node.setAttribute('role','img');
        node.setAttribute('aria-label',`${pop.target==='enemy'?'Damage dealt':pop.type===2?'Guard damage':'Damage taken'} ${pop.damage}`);
        node.dataset.damage=String(pop.damage);node.dataset.target=pop.target;
        const atlas=uiAssets[damageTimeline.contract.damage.types[pop.type]].url,glyphs=[];
        for(const digit of damageDigits(pop.damage)){const glyph=document.createElement('span');glyph.style.backgroundImage=`url("${atlas}")`;node.append(glyph);glyphs.push(glyph);}
        mount.append(node);entry={node,glyphs};damageNodes.set(pop.id,entry);
      }
      const point=projectHud(pop.anchor.x,pop.anchor.y,pop.anchor.z);
      const rects=point?damageGlyphRects(damageTimeline.contract,pop,point.x,point.y):null;
      entry.node.style.visibility=rects?'visible':'hidden';
      if(rects)for(const [i,rect]of rects.entries()){
        const atlasWidth=rect.width/(rect.u1-rect.u0);
        Object.assign(entry.glyphs[i].style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px',opacity:rect.opacity,
          backgroundSize:`${atlasWidth}px ${rect.height}px`,backgroundPosition:`${-rect.u0*atlasWidth}px 0`});
      }
    }
    const activeLabels=new Set(labelTimeline.instances.map(label=>label.id));
    for(const [id,node]of labelNodes)if(!activeLabels.has(id)){node.remove();labelNodes.delete(id);}
    for(const label of labelTimeline.instances){
      const entry=labelTimeline.contract.labels[label.code],asset=uiAssets[entry.asset];
      let node=labelNodes.get(label.id);
      if(!node){node=document.createElement('img');node.className='sector-combat-label';node.src=asset.url;node.alt=entry.label;node.dataset.label=String(label.code);mount.append(node);labelNodes.set(label.id,node);}
      const remoteSlot=Number.isInteger(label.slot)&&label.slot!==combat.localPlayerSlot?label.slot:null;
      const remoteActor=remoteSlot!==null?combat.remotePlayers.get(remoteSlot):null;
      if(remoteSlot!==null&&!remoteActor){node.style.visibility='hidden';continue;}
      const remoteView=remoteSlot!==null?remoteViews.get(remoteSlot):null;
      const labelPose=remoteActor?(interpRemotes.get(remoteSlot)?.dispRemote??remoteActor):drawPlayerPose;
      const labelMotion=(remoteActor?(resolveRemotePlayerModel(remoteView,remoteActor)??(remoteActor.transformed?(combat.transformedPlayerModel??combat.playerModel):combat.normalPlayerModel)):activeModel).motion;
      const anchor=combatLabelAnchor(labelTimeline.contract,labelPose,labelMotion);
      const point=projectHud(anchor.x,anchor.y,anchor.z);
      const rect=point?combatLabelRect(labelTimeline.contract,label.frame,{x:point.x,y:point.y,width:asset.width,height:asset.height}):null;
      node.style.visibility=rect?'visible':'hidden';
      if(rect){node.style.left=rect.left+'px';node.style.top=rect.top+'px';node.style.width=rect.width+'px';node.style.height=rect.height+'px';node.style.opacity=rect.opacity;}
    }
    const baseVis=currentBaseVis();
    const localTeamId=combat.playerTeam(combat.localPlayerSlot,combat.localPlayerPosition);
    const localCap=plateDisabledOverlayState(rule,combat.baseTeamHpMultiplier?.[localTeamId-1]??1,labelTimeline.contract.playerPlate.gaugeRect[2]-labelTimeline.contract.playerPlate.gaugeRect[0]);
    const playerHealth=playerPlateState(labelTimeline.contract,{hp:combat.hp,maxHp:combat.maxHp,deathComplete:combat.defeatReady});
    playerPlate.root.hidden=!playerHealth.visible;
    if(playerHealth.visible){
      playerPlateAnchor(labelTimeline.contract,drawPlayerPose,activeModel.motion);
      const plateOffset=drawPlayerPose.displayOffset??{x:0,y:0,z:0};
      const point=projectHud(drawX+plateOffset.x,drawY+plateOffset.y+activeModel.motion.bodyHeight+labelTimeline.contract.playerPlate.heightOffset,drawZ+plateOffset.z);
      const layout=point?playerPlateLayout(labelTimeline.contract,point.x,point.y,character.level):null;
      const plateVis=layout?'visible':'hidden';
      if(playerPlate.root.style.visibility!==plateVis)playerPlate.root.style.visibility=plateVis;
      if(layout){
        const plateKey=`${layout.plate.left}|${layout.plate.top}|${playerHealth.gauge}|${playerHealth.fillWidth}|${character.level}|${combat.hp}|${combat.maxHp}|${localTeamId}|${localCap.visible?localCap.ratio:1}`;
        if(plateKey!==lastPlayerPlateKey){
          lastPlayerPlateKey=plateKey;
          const place=(node,rect)=>Object.assign(node.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
          place(playerPlate.plate,layout.plate);place(playerPlate.gauge,layout.gauge);place(playerPlate.tag,layout.levelTag);
          if(playerPlate.disabled){
            playerPlate.disabled.hidden=!localCap.visible;
            if(localCap.visible){place(playerPlate.disabled,layout.gauge);playerPlate.disabled.style.clipPath=`inset(0 0 0 ${localCap.clipLeftPct}%)`;}
          }
          const {left,top,width,height}=layout.gauge;
          playerPlate.name.draw(character.name,left,top,width,height,playerPlateTeamColor(rule,localTeamId));
          const gaugeAsset=labelTimeline.contract.playerPlate.gaugeAssets[playerHealth.gauge-1];
          if(playerPlate.gauge.dataset.asset!==gaugeAsset){
            playerPlate.gauge.dataset.asset=gaugeAsset;
            playerPlate.gauge.src=uiAssets[gaugeAsset].url;
          }
          playerPlate.gauge.style.clipPath=`inset(0 ${layout.gauge.width-playerHealth.fillWidth}px 0 0)`;
          applyMiniDigits(playerPlate.root,playerPlate.digits,layout.digits,uiAssets[labelTimeline.contract.playerPlate.levelDigitsAsset].url);
          playerPlate.root.setAttribute('aria-valuenow',String(combat.hp));playerPlate.root.setAttribute('aria-valuemax',String(combat.maxHp));
          playerPlate.root.setAttribute('aria-label',`${character.name} level ${character.level&labelTimeline.contract.playerPlate.levelMask} HP ${combat.hp}/${combat.maxHp}`);
        }
      }
    }
    for(const [slot,view]of remoteViews.entries()){
      const remote=combat.remotePlayers.get(slot);
      if(!remote){
        view.node.visible=false;
        view.afterimages.draw(false);
        view.plate.root.hidden=true;
        if(view.shadow)view.shadow.node.visible=false;
        if(view.gearView)view.gearView.boneGroup.visible=view.gearView.worldGroup.visible=false;
        continue;
      }
      const remoteHidden=nativeRemoteBodyHidden({isPvp:combat.isPvpRule(),dead:remote.dead,confirmedDown:remote.confirmedDown,deathClipComplete:remote.deathClipComplete,group:remote.group});
      view.node.visible=!remoteHidden;
      const rModel=resolveRemotePlayerModel(view,remote);
      const {dispRemote,rFrameTime}=interpRemotes.get(slot)??{dispRemote:remote,rFrameTime:remote.frameTime};
      view.shadow?.update(dispRemote,collisionWorld.ground(dispRemote.x,dispRemote.z,dispRemote.y+SETTINGS.stepHeight),!remoteHidden&&!remote.dead,rModel.motion.radius);
      view.node.position.set(dispRemote.x,dispRemote.y,dispRemote.z);view.node.rotation.y=dispRemote.facing;
      if(view.altTransformedBody){
        const targetBody=remote.transformed&&rModel===view.altTransformedBody.data?view.altTransformedBody:view.primaryTransformedBody;
        view.bodies.set('transformed',targetBody);
        if(targetBody!==view.primaryTransformedBody)view.primaryTransformedBody.node.visible=false;
        if(targetBody!==view.altTransformedBody)view.altTransformedBody.node.visible=false;
      }
      updatePlayerBodyView(view.bodies,{group:remote.group,frameTime:rFrameTime},remote.transformed,rModel);
      view.afterimages.draw(!remoteHidden&&!remote.transformed&&!remote.dead);
      {
        const rPending=Boolean(remote.transformPending),renderNow=performance.now();
        if(rPending&&!view.flash.pending)view.flash.clock=Math.trunc(renderNow)>>>0;
        view.flash.pending=rPending;
        let rFlashLit=false;if(rPending){const step=nativeTransformFlashStep(view.flash.clock,renderNow);view.flash.clock=step.clock;rFlashLit=step.lit;}
        const rProtected=(combat.time+1e-9)<(remote.protectionUntil??0);
        const rTeam=(rule===1||rule===3)?combat.playerTeam(remote.slot,remote.position??0):0;
        const rTint=nativePlayerStatusTint({recoveryProtected:rProtected,transformPending:rPending,flashLit:rFlashLit,transformed:remote.transformed,team:rTeam});
        const rBodiesList=[...view.bodies.values(),...(view.altTransformedBody?[view.altTransformedBody]:[])];
        if(view.gearView){
          const rNormal=view.bodies.get('normal'),rShown=!remoteHidden&&rNormal.node.visible;
          view.gearView.boneGroup.visible=view.gearView.worldGroup.visible=rShown;
          if(rShown)updateGearMeshes(view.gearView.pieces,rNormal.sample??rNormal.frame??0,drawGearTick);
          view.gearView.boneGroup.traverse(o=>{if(o.material)setNativeActorTint(o.material,rTint);});
          updateSectorWorldGear(view.gearView,dispRemote.x,dispRemote.y,dispRemote.z,
            collisionWorld.playerGround(dispRemote.x,dispRemote.z,remote.y,(rModel.motion.radius??96)/2+5,remote.y));
        }
        view.updatePartMaterials(renderNow,{transformPending:rPending,tint:rTint});
        for(const body of rBodiesList)if(body!==view.bodies.get('normal'))body.node.traverse(o=>{if(o.material)setNativeActorTint(o.material,rTint);});
      }
      const rHealth=playerPlateState(labelTimeline.contract,{hp:remote.hp,maxHp:remote.maxHp,deathComplete:remote.dead||remote.hp<=0});
      view.plate.root.hidden=!rHealth.visible;
      if(rHealth.visible){
        playerPlateAnchor(labelTimeline.contract,dispRemote,rModel.motion);
        const rOff=dispRemote.displayOffset??{x:0,y:0,z:0};
        const point=projectHud(dispRemote.x+rOff.x,dispRemote.y+rOff.y+rModel.motion.bodyHeight+labelTimeline.contract.playerPlate.heightOffset,dispRemote.z+rOff.z);
        const layout=point?playerPlateLayout(labelTimeline.contract,point.x,point.y,remote.level):null;
        const rVis=layout?'visible':'hidden';
        if(view.plate.root.style.visibility!==rVis)view.plate.root.style.visibility=rVis;
        if(layout){
          const rTeam=(rule===1||rule===3)?combat.playerTeam(remote.slot,remote.position??0):0;
          const rCap=plateDisabledOverlayState(rule,rTeam?(combat.baseTeamHpMultiplier?.[rTeam-1]??1):1,layout.gauge.width);
          const rPlateKey=`${layout.plate.left}|${layout.plate.top}|${rHealth.gauge}|${rHealth.fillWidth}|${remote.level}|${remote.name}|${rTeam}|${rCap.visible?rCap.ratio:1}`;
          if(view.lastPlateKey!==rPlateKey){
            view.lastPlateKey=rPlateKey;
            const place=(node,rect)=>Object.assign(node.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
            place(view.plate.plate,layout.plate);place(view.plate.gauge,layout.gauge);place(view.plate.tag,layout.levelTag);
            if(view.plate.disabled){
              view.plate.disabled.hidden=!rCap.visible;
              if(rCap.visible){place(view.plate.disabled,layout.gauge);view.plate.disabled.style.clipPath=`inset(0 0 0 ${rCap.clipLeftPct}%)`;}
            }
            const {left,top,width,height}=layout.gauge;
            view.plate.name.draw(remote.name,left,top,width,height,playerPlateTeamColor(rule,rTeam));
            const rGaugeAsset=labelTimeline.contract.playerPlate.gaugeAssets[rHealth.gauge-1];
            if(view.plate.gauge.dataset.asset!==rGaugeAsset){
              view.plate.gauge.dataset.asset=rGaugeAsset;
              view.plate.gauge.src=uiAssets[rGaugeAsset].url;
            }
            view.plate.gauge.style.clipPath=`inset(0 ${layout.gauge.width-rHealth.fillWidth}px 0 0)`;
            applyMiniDigits(view.plate.root,view.plate.digits,layout.digits,uiAssets[labelTimeline.contract.playerPlate.levelDigitsAsset].url);
          }
        }
      }
    }
    for(const monster of monsters){
      const entity=combat.enemies.find(e=>e.id===monster.id);
      if(entity.image!==monster.image&&monsterTemplates.has(entity.image)){
        // p_monai column 59 rebirth into another record type: swap the body.
        const template=monsterTemplates.get(entity.image);
        disposeMonsterOwnedMaterials(monster);
        monster.object.clear();
        const {meshes:rebornMeshes,owned}=cloneMonsterParts(template.object.children,npcStyleActive(entity.definition));
        for(const mesh of rebornMeshes)monster.object.add(mesh);
        monster.ownedMaterials=owned;
        monster.styled=false;
        monster.image=entity.image;monster.data=template.data;monster.name=entity.name;
      }
      monster.object.visible=entity.active&&entity.state!=='dead';
      const health=monsterPlateState(labelTimeline.contract,entity);monster.label.hidden=!health.visible;
      if(monster.shadow)monster.shadow.node.visible=entity.active&&entity.state!=='dead';
      if(!entity.active)continue;
      const prevM=prevRenderSnap.monsters.get(entity.id);
      const snapM=!prevM||renderAlpha>=1||Math.hypot(entity.x-prevM.x,entity.y-prevM.y,entity.z-prevM.z)>150;
      const mx=snapM?entity.x:lerpVal(prevM.x,entity.x,renderAlpha);
      const my=snapM?entity.y:lerpVal(prevM.y,entity.y,renderAlpha);
      const mz=snapM?entity.z:lerpVal(prevM.z,entity.z,renderAlpha);
      const mfacing=snapM?entity.facing:lerpAngle(prevM.facing,entity.facing,renderAlpha);
      const mFrameTime=(!paused&&fightStarted&&prevM&&prevM.group===entity.group&&subTickSec>0)?entity.frameTime+subTickSec*npcDeathPlaybackRate(entity):entity.frameTime;
      pose(monster.object,monster.data,entity.group,mFrameTime,[0,1,2,28,47].includes(entity.group));
      const isDeathReply=entity.state==='death'||(entity.hp<=0&&entity.group===22);
      const active=npcStyleActive(entity.definition)||isDeathReply;
      if(active||monster.styled){
        if(active)ensureMonsterOwnedMaterials(monster);
        const style=nativeNpcDrawStyle({definition:entity.definition,deathReply:isDeathReply,npcY:my,playerY:drawY,now:performance.now(),clock:npcStyleClock});
        monster.styled=active;
        if(monster.ownedMaterials){
          for(const mesh of monster.object.children)setNativeNpcStyle(mesh.material,active?style:{mode:'texture',alpha:1});
        }
      }
      const [dx,dy,dz]=npcDisplayOffset(entity);
      const interpMonster={...entity,x:mx+dx,y:my+dy,z:mz+dz,facing:mfacing,frameTime:mFrameTime};
      interpEnemies.set(entity.id,interpMonster);
      effectPoseOverrides.set('enemy-'+entity.id,interpMonster);
      monster.object.position.set(mx+dx,my+dy,mz+dz);monster.object.rotation.y=mfacing;monster.object.scale.setScalar(entity.scale);
      monster.shadow?.update({x:mx,y:my,z:mz,scale:entity.scale},entity.flight?.groundY??collisionWorld.ground(mx,mz,my+SETTINGS.stepHeight),entity.active&&entity.state!=='dead');
      const mAriaKey=`${entity.name}|${entity.hp}|${entity.maxHp}`;
      if(monster.lastAriaKey!==mAriaKey){
        monster.lastAriaKey=mAriaKey;
        monster.label.setAttribute('aria-label',`${displayMonsterName(entity.name)} HP ${entity.hp}/${entity.maxHp}`);
        monster.label.setAttribute('aria-valuenow',String(entity.hp));monster.label.setAttribute('aria-valuemax',String(entity.maxHp));
      }
      if(health.visible){
        const projected=projectHud(mx+dx,my+dy+labelTimeline.contract.monsterPlate.heightOffset,mz+dz);
        const rect=projected?monsterPlateRect(labelTimeline.contract,projected.x,projected.y):null;
        applyMonsterPlate(monster,entity,health,rect);
      }
    }
    bot.position.set(drawX,drawY,drawZ);bot.rotation.y=drawFacing;
    const playerFloor=simulation.grounded?drawY:simulation.floorAt(drawX,drawZ,drawY);
    updateSectorWorldGear(gearView,drawX,drawY,drawZ,playerFloor);
    for(const {mesh,track,start,length,offset} of fluidMeshes){
      const pos=((drawGearTick%length)+length)%length;
      const l0=Math.floor(pos+1e-9)%length,l1=(l0+1)%length;
      const fAlpha=length<=1||l0>pos?0:Math.max(0,Math.min(1,pos-l0));
      interpolateTrackMatrix(track,start+l0+offset,start+l1+offset,fAlpha,SECTOR_MAT_SCRATCH);
      mesh.matrix.fromArray(SECTOR_MAT_SCRATCH);
      mesh.matrixWorldNeedsUpdate=true;
    }
    for(const view of dynamicObjectViews){
      const dynObj=collisionWorld.dynamicObjects?.find(o=>o.slot===view.slot);
      const fc=Math.max(1,view.frameCount);
      const rawPos=dynObj?(dynObj.framePos??dynObj.frame)+subTickSec*SETTINGS.updatesPerSecond:drawGearTick;
      const pos=((rawPos%fc)+fc)%fc;
      const f0=Math.floor(pos+1e-9)%fc,f1=(f0+1)%fc;
      const dAlpha=fc<=1||f0>pos?0:Math.max(0,Math.min(1,pos-f0));
      for(const {mesh,track} of view.meshes){
        if(track&&f0*16+16<=track.length&&f1*16+16<=track.length){
          interpolateTrackMatrix(track,f0,f1,dAlpha,SECTOR_MAT_SCRATCH);
          mesh.matrix.fromArray(SECTOR_MAT_SCRATCH);
          mesh.matrixWorldNeedsUpdate=true;
        }
      }
    }
    for(const view of holodeckTileViews){
      const {tile,tileGroup,stages}=view;
      const shown=tile.resource>=1&&tile.resource<=5;
      tileGroup.visible=shown;
      if(!shown)continue;
      for(const [resId,stage]of stages.entries()){
        stage.node.visible=resId===tile.resource;
        if(!stage.node.visible||!stage.tracks)continue;
        const baseFrame=resId===5?(tile.animGroup===0?0:31):resId>=2&&resId<=4?(tile.animGroup===0?0:17):0;
        const totalLen=stage.groups?.reduce((s,n)=>s+n,0)||1;
        const rawPos=(tile.animFramePos??tile.animFrame)+subTickSec*SETTINGS.updatesPerSecond;
        const local0=Math.max(0,Math.min(totalLen-1-baseFrame,Math.floor(rawPos+1e-9)));
        const f0=Math.max(0,Math.min(totalLen-1,baseFrame+local0));
        let f1=f0;
        if(resId===1){
          f1=(local0+1)%20;
        }else if(f0+1<totalLen){
          f1=f0+1;
        }
        const hAlpha=f0===f1||local0>rawPos?0:Math.max(0,Math.min(1,rawPos-local0));
        for(const part of stage.meshes){
          const track=resolveHolodeckPartTrack(part.name,stage.tracks);
          if(track&&f0*16+16<=track.length&&f1*16+16<=track.length){
            part.matrixAutoUpdate=false;
            interpolateTrackMatrix(track,f0,f1,hAlpha,SECTOR_MAT_SCRATCH);
            part.matrix.fromArray(SECTOR_MAT_SCRATCH);
            part.matrixWorldNeedsUpdate=true;
          }
        }
      }
    }
    for(const {resource,geo,meshes} of conveyorViews){
      const {frame,framePos,switchGroup,switchFrame,switchFramePos,direction}=collisionWorld.conveyor;
      if(resource===0){
        const beltFrames=geo.animationHeader.frameGroupLengths[0];
        const adv=direction===1?1:direction===2?-1:0;
        const pos=(((framePos??frame)+beltFrames+adv*subTickSec*SETTINGS.updatesPerSecond)%beltFrames+beltFrames)%beltFrames;
        const f0=Math.floor(pos+1e-9)%beltFrames;
        const f1=(f0+beltFrames+(adv||1))%beltFrames;
        const cAlpha=adv===0||f0>pos?0:Math.max(0,Math.min(1,pos-f0));
        for(const {mesh,track} of meshes){
          interpolateTrackMatrix(track,f0,f1,cAlpha,SECTOR_MAT_SCRATCH);
          mesh.matrix.fromArray(SECTOR_MAT_SCRATCH);
          mesh.matrixWorldNeedsUpdate=true;
        }
      }else{
        const baseOff=switchGroup===1?geo.animationHeader.frameGroupLengths[0]:0;
        const len=geo.animationHeader.frameGroupLengths[switchGroup]??1;
        const pos=Math.max(0,Math.min(len-1,(switchFramePos??switchFrame)+subTickSec*SETTINGS.updatesPerSecond));
        const l0=Math.floor(pos+1e-9),l1=Math.min(len-1,l0+1);
        const cAlpha=l0===l1||l0>pos?0:Math.max(0,Math.min(1,pos-l0));
        for(const {mesh,track} of meshes){
          interpolateTrackMatrix(track,baseOff+l0,baseOff+l1,cAlpha,SECTOR_MAT_SCRATCH);
          mesh.matrix.fromArray(SECTOR_MAT_SCRATCH);
          mesh.matrixWorldNeedsUpdate=true;
        }
      }
    }
    for(const {totalFrames,meshes} of kinbeltAmbientViews){
      const pos=((elapsed*SETTINGS.updatesPerSecond)%totalFrames+totalFrames)%totalFrames;
      const f0=Math.floor(pos+1e-9)%totalFrames;
      const f1=(f0+1)%totalFrames;
      const aAlpha=f0>pos?0:Math.max(0,Math.min(1,pos-f0));
      for(const {mesh,track} of meshes){
        interpolateTrackMatrix(track,f0,f1,aAlpha,SECTOR_MAT_SCRATCH);
        mesh.matrix.fromArray(SECTOR_MAT_SCRATCH);
        mesh.matrixWorldNeedsUpdate=true;
      }
    }
    for(const view of pushableObjectViews){
      const obj=collisionWorld.pushableObjects?.find(o=>o.instanceIndex===view.instanceIndex);
      if(obj){
        const prevMat=prevRenderSnap.pushables.get(view.instanceIndex);
        if(prevMat&&renderAlpha<1){
          for(let k=0;k<16;k++)SECTOR_MAT_SCRATCH[k]=lerpVal(prevMat[k],obj.matrix[k],renderAlpha);
          view.node.matrix.fromArray(SECTOR_MAT_SCRATCH);
        }else{
          view.node.matrix.fromArray(obj.matrix);
        }
        view.node.matrixWorldNeedsUpdate=true;
      }
    }
    for(const item of dropField.list){
      const view=dropNodes.get(item.key);
      if(!view)continue;
      const {node,data}=view,sample=sectorDropMotionSample(item,data);
      const prevD=prevRenderSnap.drops.get(item.key);
      const currYaw=sectorDropYaw(item.frame);
      const snapD=!prevD||renderAlpha>=1||Math.hypot(item.x-prevD.x,item.y-prevD.y,item.z-prevD.z)>150;
      // 4668d8 applies the drop's 16-entry rotation table before translation.
      node.rotation.y=snapD?currYaw:lerpAngle(prevD.yaw,currYaw,renderAlpha);
      node.position.set(snapD?item.x:lerpVal(prevD.x,item.x,renderAlpha),snapD?item.y:lerpVal(prevD.y,item.y,renderAlpha),snapD?item.z:lerpVal(prevD.z,item.z,renderAlpha));
      for(const mesh of node.children)if(mesh.userData.track){
        interpolateTrackMatrix(mesh.userData.track,sample.f0,sample.f1,sample.alpha,SECTOR_MAT_SCRATCH);
        mesh.matrix.fromArray(SECTOR_MAT_SCRATCH);
        mesh.matrixWorldNeedsUpdate=true;
      }
    }
    // 58cb12/58dbe6 skip the native shadow when room gear +0x16 has an aura.
    playerShadow.update({x:drawX,y:drawY,z:drawZ,scale:simulation.scale},simulation.floorAt(drawX,drawZ,drawY+SETTINGS.stepHeight),
      !combat.defeatReady&&!roomGearRecord(roomPlayer.equipment)?.gear.efield,activeModel.motion.radius);
    effects.draw(effectPoseOverrides,(!paused&&fightStarted)?subTickSec:0);
    const allProjectiles=[...combat.enemyProjectiles,...combat.fieldGunProjectiles];
    let projectilePosOverrides=null;
    if(allProjectiles.length&&renderAlpha<1&&prevRenderSnap.projectiles.size){
      projectilePosOverrides=new Map();
      for(const pr of allProjectiles){
        const prevPos=prevRenderSnap.projectiles.get(pr.id);
        if(prevPos&&pr.position&&Math.hypot(pr.position[0]-prevPos[0],pr.position[1]-prevPos[1],pr.position[2]-prevPos[2])<=200){
          projectilePosOverrides.set(pr.id,[
            lerpVal(prevPos[0],pr.position[0],renderAlpha),
            lerpVal(prevPos[1],pr.position[1],renderAlpha),
            lerpVal(prevPos[2],pr.position[2],renderAlpha),
          ]);
        }
      }
    }
    projectileView?.sync(allProjectiles,{subTickSec:(!paused&&fightStarted)?subTickSec:0,positionOverrides:projectilePosOverrides,quality:optionsManager?.settings?.graphicEffect??0});
    // Recovered base camera offset/projection; sector-specific tracking is pending comparison.
    if(mainHud?.root)mainHud.root.hidden=!baseVis.showMainHud;
    const watched=combat.multiplayerEnabled?allPlayers.find(p=>p.slot===observedSlot):null;
    const hudSource=watched??{hp:combat.hp,maxHp:combat.maxHp,transformGauge:combat.transformGauge,maxTransformGauge:combat.maxTransformGauge,name:character.name};
    const hudState=hudTimeline.draw({hp:hudSource.hp,maxHp:hudSource.maxHp,transformGauge:watched?.local===false?(watched.transformGauge??0):combat.transformGauge,maxTransformGauge:combat.maxTransformGauge},now);
    for(const key of ['background','life','transform']){
      const state=hudState[key],node=mainHud[key];node.hidden=!baseVis.showMainHud||state.visible===false;
      if(node.hidden)continue;
      const hudKey=`${state.asset}|${state.left}|${state.top}|${state.width}|${state.height}|${state.fillWidth??''}`;
      if(mainHudKeys[key]!==hudKey){
        mainHudKeys[key]=hudKey;
        if(node.dataset.asset!==state.asset){node.dataset.asset=state.asset;node.src=uiAssets[state.asset].url;}
        Object.assign(node.style,{left:state.left+'px',top:state.top+'px',width:state.width+'px',height:state.height+'px'});
        if(key!=='background')node.style.clipPath=`inset(0 ${state.width-state.fillWidth}px 0 0)`;
      }
    }
    updateMainHudHealthAccessibility(mainHud,hudSource);
    if(spectatorLabel){
      const localDead=combat.defeatReady&&!(rule===2&&(combat.deathWindowOpen||combat.voidDefeat&&!spectating))&&!combat.terminalConfirmed;
      const spec=sectorSpectatorHudState({
        localSlot:combat.localPlayerSlot,observedSlot,localDead,players:allPlayers,
      });
      spectatorLabel.root.hidden=!spec.spectating;
      const respawning=rule===3&&localDead&&combat.pvpRespawnAt!=null;
      const respawnDuration=combat.pvpRespawnDuration>0?combat.pvpRespawnDuration:3.0;
      const respawnRatio=respawning?Math.max(0,Math.min(1,(respawnDuration-Math.max(0,combat.pvpRespawnAt-combat.time))/respawnDuration)):0;
      const observerHud=nativeBattleObserverHud(rule,spec.spectating,{respawning,respawnRatio});
      battleObserverFrame.hidden=!observerHud;
      if(observerHud){
        if(battleObserverFrame.dataset.asset!==observerHud.asset){
          battleObserverFrame.dataset.asset=observerHud.asset;
          battleObserverFrame.src=battleUiUrl(observerHud.asset);
        }
        setClockRect(battleObserverFrame,observerHud.rect);
      }
      battleObserverGauge.hidden=!observerHud?.gaugeAsset;
      if(observerHud?.gaugeAsset){
        if(battleObserverGauge.dataset.asset!==observerHud.gaugeAsset){
          battleObserverGauge.dataset.asset=observerHud.gaugeAsset;
          battleObserverGauge.src=battleUiUrl(observerHud.gaugeAsset);
        }
        setClockRect(battleObserverGauge,observerHud.gaugeRect);
        battleObserverGauge.style.clipPath=`inset(0 ${(1-observerHud.gaugeRatio)*100}% 0 0)`;
      }
      const camHud=nativeSpectatorCameraHud(rule,spec.spectating,spec.observedSlot);
      battleObserverCamFrame.hidden=!camHud;
      if(camHud)setClockRect(battleObserverCamFrame,camHud.offRect);
      battleObserverCamActive.hidden=!camHud?.activeAsset;
      if(camHud?.activeAsset){
        if(battleObserverCamActive.dataset.asset!==camHud.activeAsset){
          battleObserverCamActive.dataset.asset=camHud.activeAsset;
          battleObserverCamActive.src=battleUiUrl(camHud.activeAsset);
        }
        setClockRect(battleObserverCamActive,camHud.activeRect);
      }
      if(spec.spectating){
        const [sl,st,sr,sb]=spec.rect;
        spectatorLabel.draw(spec.text,sl,st,sr-sl,sb-st);
      }
    }
    const activeSkillPct=nativeAbilityCooldownPercent(simulation.skillCooldown,Math.floor(simulation.simTimeMs+subTickSec*1000+1e-6)>>>0);
    const mercCooldownPct=nativeAbilityCooldownPercent(combat.mercenaryCooldown,Math.floor((combat.time+subTickSec)*1000+1e-6)>>>0);
    sectorAbilityHud(roomPlayer.equipment,activeSkillPct,combat.mercenary?.active,rule,mercCooldownPct).forEach(({opacity,cooldownPercent},index)=>{
      const slot=abilityIcons[index];
      if(!slot)return;
      slot.icon.style.opacity=String(opacity);
      if(slot.lastPct!==cooldownPercent){
        slot.lastPct=cooldownPercent;
        drawAbilityCooldownSweep(slot.sweep,cooldownPercent);
      }
    });
    if(mercenaryHud){
      const hasMercenary=rule===2&&Boolean(combat.mercenary);
      mercenaryHud.root.hidden=!hasMercenary;
      if(hasMercenary){
        const countLayout=sectorMercenaryCountLayout(labelTimeline.contract,combat.mercenary.mercenaryActivations);
        applyMiniDigits(mercenaryHud.root,mercenaryHud.digits,countLayout.digits,uiAssets[countLayout.asset].url);
        const hudPlate=sectorMercenaryHudPlate(labelTimeline.contract,combat.mercenary);
        mercenaryHud.plate.label.hidden=!hudPlate.visible;
        if(hudPlate.visible){
          mercenaryHud.plate.label.setAttribute('aria-label',`${combat.mercenary.name} HP ${combat.mercenary.hp}/${combat.mercenary.maxHp}`);
          mercenaryHud.plate.label.setAttribute('aria-valuenow',String(combat.mercenary.hp));
          mercenaryHud.plate.label.setAttribute('aria-valuemax',String(combat.mercenary.maxHp));
          applyMonsterPlate(mercenaryHud.plate,combat.mercenary,hudPlate,hudPlate.rect);
        }
      }
    }
    mainHud.transform.setAttribute('aria-valuenow',String(Math.trunc(combat.transformGauge)));mainHud.transform.setAttribute('aria-valuemax',String(combat.maxTransformGauge??0));
    drawFieldGunHud();
    if(!baseVis.showMainHud)ammoHud.hidden=true;
    drawFieldPackHud();
    if(!baseVis.showMainHud)fieldPackHud.hidden=true;
    renderInterpPlayers=interpPlayers;renderInterpEnemies=interpEnemies;
    updatePvpHud(projectHud);
    {
      const activeRadarSlots=new Set();
      if(started&&fightStarted&&!combat.terminalConfirmed&&baseVis.showMainHud){
        const flashSlots=new Set();
        for(const [fSlot,until] of radarFlashUntil){
          if(until>now)flashSlots.add(fSlot);
          else radarFlashUntil.delete(fSlot);
        }
        const radarPlayers=allPlayers.map(p=>{
          const dp=interpPlayers.get(p.slot)??p;
          return {...p,x:dp.x,y:dp.y,z:dp.z,team:combat.playerTeam(p.slot,p.position??0)};
        });
        const arrows=sectorOffscreenRadarState({
          rule,localSlot:combat.localPlayerSlot,localPos:drawPlayerPose,localTeam:localTeamId,
          localDead:combat.defeatReady,players:radarPlayers,projectPoint:projectHudRaw,flashSlots,
        });
        for(const arrow of arrows){
          const asset=uiAssets?.[arrow.asset];
          if(!asset)continue;
          activeRadarSlots.add(arrow.slot);
          let img=radarPool.get(arrow.slot);
          if(!img){
            img=document.createElement('img');img.alt='';img.className='sector-radar-arrow';
            img.style.position='absolute';img.style.width='32px';img.style.height='32px';
            radarLayer.append(img);radarPool.set(arrow.slot,img);
          }
          if(img.dataset.asset!==arrow.asset){img.dataset.asset=arrow.asset;img.src=asset.url;}
          img.hidden=false;
          img.style.left=arrow.x+'px';
          img.style.top=arrow.y+'px';
          img.style.transform=`rotate(${arrow.angleRad}rad)`;
        }
      }
      for(const [rSlot,img] of radarPool){
        if(!activeRadarSlots.has(rSlot))img.hidden=true;
      }
    }
    const outcome=combat.sectorOutcome;
    drawRevivalHud();
    const showDeathBanner=shouldShowNonTerminalDeathBanner({
      rule,localDead:combat.defeatReady,localSlot:combat.localPlayerSlot,localTeam:localTeamId,
      terminalConfirmed:combat.terminalConfirmed,revivalOpen:combat.deathWindowOpen||deathReadyAt!==null,
      players:allPlayers.map(p=>({...p,team:combat.playerTeam(p.slot,p.position??0)})),
    });
    if(showDeathBanner&&!wasLocalDeadForBanner){deathBannerAt=now;wasLocalDeadForBanner=true;}
    else if(!combat.defeatReady||combat.terminalConfirmed){deathBannerAt=null;wasLocalDeadForBanner=false;}
    const endElapsed=endStartedAt===null?0:now-endStartedAt;
    const openingAsset=started&&!fightStarted?uiAssets[sectorOpeningFrame(opening,now-openingEndsAt+SECTOR_OPENING_MS,SETTINGS.tickMs)]:null;
    const deathBanner=deathBannerAt!==null?sectorDeathBannerFrame(uiAssets,Math.floor((now-deathBannerAt)/SETTINGS.tickMs)):null;
    const stageClearBanner=stageClearBannerAt!==null?sectorStageClearBannerFrame(uiAssets,Math.floor((now-stageClearBannerAt)/SETTINGS.tickMs)):null;
    if(stageClearBannerAt!==null&&!stageClearBanner)stageClearBannerAt=null;
    const banner=combat.terminalConfirmed
      ?(resultReportStarted?null:sectorEndBannerFrame(uiAssets,outcome,Math.floor(endElapsed/SETTINGS.tickMs),rule))
      :(openingAsset?{url:openingAsset.url,left:400-Math.floor(openingAsset.width/2),top:300-Math.floor(openingAsset.height/2),alt:'Opening countdown'}
        :deathBanner?{...deathBanner,alt:'Down'}
        :stageClearBanner?{...stageClearBanner,alt:'Stage clear'}
        :null);
    endBanner.hidden=!banner;
    if(banner){
      if(endBanner.getAttribute('src')!==banner.url){
        endBanner.src=banner.url;endBanner.alt=banner.alt??(outcome==='clear'?((rule===0||rule===1||rule===3)?'Win':title0+' 클리어'):outcome==='die'?'Defeat':outcome==='timeout'?'시간 초과':'Opening countdown');
        Object.assign(endBanner.style,{left:banner.left+'px',top:banner.top+'px'});
      }
    }
    drawBlockClock(now);
    drawMatchClock(now);
    const goState=sectorGoArrowState({rule,bounds:combat.block?.bounds,x:drawX,z:drawZ,elapsedMs:now,active:fightStarted&&!combat.sectorOutcome&&!combat.dead});
    if(goState.visible&&uiAssets?.[goState.asset]){
      if(goArrow.dataset.asset!==goState.asset){
        goArrow.dataset.asset=goState.asset;
        goArrow.src=uiAssets[goState.asset].url;
      }
      goArrow.hidden=false;
    }else goArrow.hidden=true;
    const canvas=renderer.domElement;
    if(debugTelemetryEnabled){
      Object.assign(canvas.dataset,{x:x.toFixed(2),y:y.toFixed(2),z:z.toFixed(2),motion:String(playerPose.group),motionFrame:String(simulation.motionFrame),motions:simulation.motionHistory.join(','),queuedAttack:String(!!simulation.queuedAttack),grounded:String(simulation.grounded),paused:String(paused),respawns:String(simulation.respawns),seconds:elapsed.toFixed(2),monsters:String(combat.enemies.filter(e=>e.active).length),section:String(combat.blockIndex+1),completed:String(combat.completed),triggersRemaining:String(combat.triggerRemaining),kills:String(combat.kills),objectsDestroyed:String(combat.objectsDestroyed),alive:String(combat.alive),hp:String(combat.hp),damageDealt:String(combat.damageDealt),damageTaken:String(combat.damageTaken),blocks:String(combat.blocks),enemies:JSON.stringify(combat.enemies.filter(e=>e.active).map(e=>({id:e.id,x:+e.x.toFixed(1),z:+e.z.toFixed(1),hp:e.hp,state:e.state,group:e.group}))),combatEvents:JSON.stringify(combat.events)});
      canvas.dataset.recoveryProtected=String(combat.recoveryProtected);
      canvas.dataset.recoveryProtectionRemaining=Math.max(0,combat.playerProtectionUntil-combat.time).toFixed(3);
      canvas.dataset.airborneEnemies=JSON.stringify(combat.enemies.filter(e=>e.active&&e.flight).map(e=>({id:e.id,group:e.group,y:e.y,groundY:e.flight.groundY,age:e.flight.age})));
      canvas.dataset.ledgeFalls=JSON.stringify(simulation.ledgeFalls);
      canvas.dataset.directionalAttack=String([7,8,9,10].includes(simulation.group)&&simulation.actionDirection.some(v=>v!==0));
      canvas.dataset.flinches=JSON.stringify(combat.enemies.filter(e=>e.active&&e.state==='flinch').map(e=>({id:e.id,group:e.group,slide:!!e.flinchSlide,direction:e.flinchDirection,frame:Math.floor((e.frameTime+1e-9)*SETTINGS.updatesPerSecond),x:e.x,z:e.z})));
      canvas.dataset.reactions=JSON.stringify({player:combat.playerReaction?{group:combat.playerReaction.group,y:simulation.y,grounded:simulation.grounded,jump:!!simulation.jumpFlight,age:combat.playerReaction.frameTime,waitingForLanding:[17,18,19,26,41].includes(combat.playerReaction.group)&&combat.playerReaction.frameTime+1e-9>=combat.playerModel.motion.groups[combat.playerReaction.group].length/SETTINGS.updatesPerSecond&&!simulation.grounded}:null,enemies:combat.enemies.filter(e=>e.active&&e.recoil).map(e=>({id:e.id,group:e.group,y:e.y,baseY:e.recoil.baseY,groundY:e.recoil.groundY,jump:!!e.flight}))});
      canvas.dataset.effectEvents=JSON.stringify(effects.timeline.history);
      canvas.dataset.activeEffects=String(effects.timeline.instances.length);
      canvas.dataset.actorShadow=String(playerShadow.node.visible);
      canvas.dataset.tickMs=String(SETTINGS.tickMs);
      canvas.dataset.transformed=String(combat.transformed);
      canvas.dataset.transformPending=String(combat.transformPreview?.flags.inhibited??false);
      canvas.dataset.transformGauge=String(combat.transformGauge);
      canvas.dataset.enemyNavigation=JSON.stringify(combat.enemies.filter(e=>e.active&&e.state!=='dead').map(e=>({id:e.id,x:e.x,z:e.z,radius:e.model.motion.radius*e.scale/2,bodyCollision:e.definition.combat.bodyCollision,blocked:!!e.navigationBlocked,facing:e.facing,facingAt:e.facingAt,state:e.state})));
    }
    if(kinbeltRtt){
      kinbeltRtt.counter+=(Math.min(100,Math.max(0,now-(kinbeltRtt.lastRenderAt??now)))/ (1000/60));kinbeltRtt.lastRenderAt=now;
      if(kinbeltRtt.counter>kinbeltRtt.interval||!kinbeltRtt.initialized){
        kinbeltRtt.counter=0;
        kinbeltRtt.initialized=true;
        const prevTarget=renderer.getRenderTarget();
        const prevLeftVis=kinbeltRtt.leftMesh?.visible??false;
        const prevRightVis=kinbeltRtt.rightMesh?.visible??false;
        if(kinbeltRtt.rightMesh){
          kinbeltRtt.rightMesh.visible=false;
          if(kinbeltRtt.leftMesh)kinbeltRtt.leftMesh.visible=prevLeftVis;
          renderer.setRenderTarget(kinbeltRtt.rightRt);
          renderer.clear();
          renderer.render(scene,kinbeltRtt.rightCam);
        }
        if(kinbeltRtt.leftMesh){
          if(kinbeltRtt.rightMesh)kinbeltRtt.rightMesh.visible=prevRightVis;
          kinbeltRtt.leftMesh.visible=false;
          renderer.setRenderTarget(kinbeltRtt.leftRt);
          renderer.clear();
          renderer.render(scene,kinbeltRtt.leftCam);
        }
        if(kinbeltRtt.leftMesh)kinbeltRtt.leftMesh.visible=prevLeftVis;
        if(kinbeltRtt.rightMesh)kinbeltRtt.rightMesh.visible=prevRightVis;
        renderer.setRenderTarget(prevTarget);
      }
    }
    renderer.setRenderTarget(null);
    renderer.setScissorTest(false);
    renderer.render(scene,camera);
    if(!renderer.getContext?.()?.isContextLost?.()){
      if(awaitingRestoredFrame){awaitingRestoredFrame=false;renderer.domElement.style.visibility='visible';}
      if(!firstFramePresented){firstFramePresented=true;mount.style.visibility='visible';onFirstFrame();}
    }
    if(screenshotRequested){
      screenshotRequested=false;
      if(!screenshotAvailable())return;
      screenshotPending=true;
      void captureSectorScreenshot(canvas).catch(error=>{
        if(!disposed)onStatus(error.message);
      }).finally(()=>{screenshotPending=false;});
    }
  }
  let lastRenderAt=-Infinity,averageFrameMs=0,frameSamples=0,lastQualityAt=0,lastFpsAt=0,nextRenderAt=-Infinity,lastTarget=0,qualityCap=8;
  let adaptiveTarget=60, previousRaf=0, rafMean=0, rafCount=0, lastAdapt=0;
  function animate(now){
    if(previousRaf && now-previousRaf<100){const dt=now-previousRaf;rafMean=rafCount?rafMean*.97+dt*.03:dt;rafCount++;}
    previousRaf=now;
    if(rafCount>120 && now-lastAdapt>3000){
      const hz=1000/rafMean;
      adaptiveTarget=Math.min(240,Math.max(60,Math.round(hz)));
      lastAdapt=now;
    }
    if(disposed)return;
    frame=requestAnimationFrame(animate);
    lastRafAt=performance.now();
    advanceSimulation(now);
    if(graphicsLost||typeof document!=='undefined'&&document.hidden){lastRenderAt=-Infinity;nextRenderAt=-Infinity;averageFrameMs=0;frameSamples=0;return;}
    const target=adaptiveTarget;
    const period=1000/target;
    if(target!==lastTarget){lastTarget=target;nextRenderAt=now;}
    if(now+0.8<nextRenderAt)return;
    nextRenderAt=now-nextRenderAt>period*2?now+period:nextRenderAt+period;
    const frameMs=now-lastRenderAt;
    lastRenderAt=now;
    if(Number.isFinite(frameMs)&&frameMs>0){
      averageFrameMs=frameSamples?averageFrameMs*0.95+frameMs*0.05:frameMs;frameSamples++;
      // Avoid resizing every frame. Reduce GPU cost only after sustained slow rendering.
      if(now-lastFpsAt>1000){const fps=document.getElementById('render-fps');if(fps)fps.textContent=Math.round(1000/averageFrameMs)+' FPS';lastFpsAt=now;}
      if(frameSamples>60&&now-lastQualityAt>2000){
        const ratio=renderer.getPixelRatio?.()??1;
        if(averageFrameMs>period*1.15&&ratio>0.7){qualityCap=Math.max(0.7,ratio*0.85);renderer.domElement.closest('.stage')?.dispatchEvent(new Event('stage-fit'));lastQualityAt=now;}
        else if(averageFrameMs<period*1.03&&now-lastQualityAt>12000&&qualityCap<8){qualityCap=Math.min(8,qualityCap*1.12);renderer.domElement.closest('.stage')?.dispatchEvent(new Event('stage-fit'));lastQualityAt=now;}
      }
    }
    // A canvas resize clears its back buffer. Apply changes immediately before this draw,
    // not in a separate animation frame after the scene was rendered.
    stopResolutionTracking?.flush?.();
    renderFrame(now);
  }
  function loseGraphics(event){
    if(disposed)return;
    event.preventDefault();
    if(graphicsLost)return;
    pausedBeforeGraphicsLoss=paused;
    graphicsLost=true;
    renderer.domElement.style.visibility='hidden';
    screenshotRequested=false;
    screenshotKeyDown=false;
    setPaused(true);
    resume.disabled=true;
    onStatus('그래픽 연결이 끊겼습니다. 복구 중…');
  }
  function restoreGraphics(){
    if(disposed||!graphicsLost)return;
    graphicsLost=false;
    renderer.resetState?.();
    awaitingRestoredFrame=true;
    for(const t of textures)t.needsUpdate=true;
    for(const m of materials)m.needsUpdate=true;
    if(kinbeltRtt){kinbeltRtt.initialized=false;kinbeltRtt.counter=kinbeltRtt.interval;}
    resume.disabled=loadFailed;
    lastStatus='';
    if(started&&!loadFailed&&!pausedBeforeGraphicsLoss){
      setPaused(false);
      onStatus('Graphics context restored.');
    }else{
      onStatus('Graphics context restored. Click Resume to continue.');
    }
  }
  function backgroundTick(){
    if(disposed)return;
    const now=performance.now();
    if(now-lastRafAt<40)return;
    advanceSimulation(now);
  }
  function disposeGpuResources(){
    effects?.dispose();effects=null;
    projectileView?.dispose();projectileView=null;
    if(kinbeltRtt){kinbeltRtt.leftRt?.dispose();kinbeltRtt.rightRt?.dispose();kinbeltRtt=null;}
    geometries.forEach(g=>g.dispose());geometries.clear();
    materials.forEach(m=>m.dispose());materials.clear();
    textures.forEach(t=>t.dispose());textures.clear();
    trackedMaterials.clear();
    textureCache.clear();
  }
  function dispose(){
    if(disposed)return;disposed=true;controller.abort();cancelAnimationFrame(frame);stopBackgroundPump?.();stopBackgroundPump=null;netTransport?.close();netTransport=null;input.clear();window.removeEventListener('keydown',keydown);window.removeEventListener('keyup',keyup);window.removeEventListener('blur',blur);document.removeEventListener('visibilitychange',visibility);
    delete mount.dataset.sectorCursorHidden;
    if(soundEngine.stopGameSounds)soundEngine.stopGameSounds();
    else soundEngine.frameQueue?.flush();
    stopResolutionTracking?.();clearDamage();disposeGpuResources();renderer?.dispose();renderer?.forceContextLoss();mount.replaceChildren();
  }
  const ready=(async()=>{
    try{
      const stem=['hs','az','gr'][character.type-1]??'hs';
      playerStem=stem;
      const mapJson=name=>json('/api/mesh?name='+encodeURIComponent(name));
      const [sector,sounds,data,rawUi,rawEffectAssets,labelContract,transformedData,transformRules,bulletEffectAssets,openingScript,miniEffectAssets,transformCatalogue,wingEffectAssets]=await Promise.all([mapJson(mapAssetPrefix+'-'+mapAssetId+'.json'),json('/api/mesh?name=sector-motion-sounds.json'),json('/api/mesh?name=sector-'+stem+'.json'),json('/assets/ui/sector-ui.json'),json('/api/mesh?name=sector-effects.json'),json('/api/mesh?name=combat-labels.json'),json('/api/mesh?name=sector-'+stem+'-transformed.json'),json('/api/mesh?name=player-transformation.json'),json('/api/mesh?name=sector-bullet-effects.json'),json('/api/mesh?name=sector-opening.json'),json('/api/mesh?name=gear-mini-effects.json').catch(()=>null),json('/api/mesh?name=transformed-models-catalogue.json').catch(()=>null),json('/api/mesh?name=gear-wing-effects.json').catch(()=>null)]);
      const ui=Object.fromEntries(Object.entries(rawUi).map(([k,v])=>[k,v?.url?{...v,url:resolveAssetUrl(v.url)}:v]));
      const effectAssets={...rawEffectAssets,effects:{...rawEffectAssets.effects,...(miniEffectAssets?.effects??{}),...(wingEffectAssets?.effects??{})}};
      validateSectorMapRecord(rule,mapRecord,sector);
      motionSounds=sounds;
      preparationGauge[0].src=ui['ui_trans.tga'].url;
      preparationGauge[1].src=ui['ui_trans_bar.tga'].url;
      dropScene=sector.scene;
      if(disposed)return;uiAssets=ui;opening=openingScript;
      // Equipped head/body/arm parts ride on the starter skeleton (422950/4a2350).
      const equippedParts=sectorEquippedParts(equipment??character.equipment,character.type);
      const loadGeometry=async entries=>{
        const geometry=[];
        await Promise.all(entries.map(async ({resource,file})=>{geometry[resource]=await mapJson(file);}));
        return geometry;
      };
      const loadMonsterModels=async images=>new Map(await Promise.all([...new Set(images)].map(async image=>[
        image,await json('/api/mesh?name='+sectorModelFile(image)),
      ])));
      const [mapGeometry,valGeometry,fluidGeometry,partModels,dynamicModels,monsterModels]=await Promise.all([
        loadGeometry(sector.geometry?.length?sector.geometry:[{resource:0,file:'data--maps--planet01_dun01--0000.json'}]),
        loadGeometry(sector.valGeometry??[]),
        sector.scene.instances.some(i=>i.kind===2)?mapJson(mapAssetPrefix+'-fluids-'+mapAssetId+'.json'):[],
        Promise.all(Object.entries(equippedParts).map(async ([part,name])=>[
          part,await json('/api/mesh?name='+sectorPartFile(name)).catch(()=>null),
        ])).then(Object.fromEntries),
        Promise.all(nativeDynamicMapObjectDescriptors(sector,rule).map(async desc=>({
          ...desc,model:await mapJson(desc.file).catch(()=>null),
        }))),
        loadMonsterModels(sector.monsterDefinitions.records.map(r=>r.image)),
      ]);
      const bodyData=sectorEquippedModel(data,partModels);
      if(disposed)return;
      timerFrame.src=ui['ui_play_minitimer_frame.tga'].url;
      const timerFont=ui['ui_play_minitimer_font.tga'].url;
      for(const digit of timerDigits)digit.style.backgroundImage=`url("${timerFont}")`;
      if(ui['ui_digit.tga']){
        const matchDigitFont=ui['ui_digit.tga'].url;
        for(const digit of [...matchTimerDigits,...ammoDigits,...fieldPackDigits])digit.style.backgroundImage=`url("${matchDigitFont}")`;
      }
      const terminalUrls=['clear','die','timeout'].flatMap(outcome=>{
        const count=outcome==='clear'&&(rule===0||rule===1||rule===3)?SECTOR_END_BANNER_WIN_TICKS:SECTOR_END_BANNER_TICKS;
        return Array.from({length:count},(_,tick)=>sectorEndBannerFrame(ui,outcome,tick,rule)?.url).filter(Boolean);
      });
      const revivalUrls=['01','02','cnt'].map(suffix=>ui[`ui_play_fieldpack_msg_rebirth_${suffix}.tga`].url);
      const extraBannerUrls=[1,2,3,4,5,6,7].flatMap(n=>[ui[`ui_play_text_death_0${n}.tga`]?.url,ui[`ui_play_text_sc_0${n}.tga`]?.url]).filter(Boolean);
      const preloadBanner=(url,priority)=>{
        const image=new Image();image.fetchPriority=priority;image.src=url;
        return image.decode();
      };
      for(const url of new Set([...terminalUrls,...revivalUrls,...extraBannerUrls]))preloadBanner(url,'low').catch(()=>{});
      await Promise.all([...new Set(opening.frames)].map(name=>preloadBanner(ui[name].url,'high')));
      if(disposed)return;
      character=sectorTransformCharacter(character,roomPlayer,transformRules,{catalogue:transformCatalogue});
      const primaryDescriptor=character.transformDescriptor,altDescriptor=character.alternateTransformDescriptor;
      const [primaryTransformedData,altTransformedData]=await Promise.all([
        (character.transformSupport&&primaryDescriptor?.file&&primaryDescriptor.file!=='sector-'+stem+'-transformed.json')?json('/api/mesh?name='+primaryDescriptor.file).catch(()=>transformedData):transformedData,
        (character.transformSupport&&character.alternateChance>0&&altDescriptor?.file)?json('/api/mesh?name='+altDescriptor.file).catch(()=>null):null,
      ]);
      // 46c390 reads the own-slot level from the208-byte user table. Combat
      // stat authority is separate: 47ddc0 uses the local character-sheet cache.
      const damageScales=rule===2?nativeSectorLevelDamageScales(roomPlayer.level,mapRecord.level):{outgoing:1,incoming:1};
      const sectorRng=createNativeCrtRng();
      labelTimeline=new CombatLabelTimeline(labelContract);
      damageTimeline=new DamageTimeline(labelContract,{randomInt:()=>sectorRng.nextInt()%(labelContract.damage.randomMax+1)});
      hudTimeline=new MainHudTimeline(labelContract);
      decodeMotion(data);
      decodeMotion(transformedData);
      if(primaryTransformedData&&primaryTransformedData!==transformedData)decodeMotion(primaryTransformedData);
      if(altTransformedData)decodeMotion(altTransformedData);
      const transformedModels=new Map();
      modelEffectStems.set(data,stem);
      if(primaryDescriptor?.key&&primaryTransformedData){
        transformedModels.set(primaryDescriptor.key,primaryTransformedData);
        modelEffectStems.set(primaryTransformedData,primaryDescriptor.key);
      }
      if(altDescriptor?.key&&altTransformedData){
        transformedModels.set(altDescriptor.key,altTransformedData);
        modelEffectStems.set(altTransformedData,altDescriptor.key);
      }
      const gunId=roomGearRecord(roomPlayer.equipment)?.gear.gun;
      const needsFieldGunAssets=Boolean(gunId||peerPlayers.length>1||peerPlayers.some(peer=>roomGearRecord(peer?.equipment)?.gear.gun));
      const [fieldGunAssets,mercenaryAssets]=await Promise.all([
        needsFieldGunAssets?json('/api/mesh?name=sector-field-guns.json'):null,
        (rule===2||rule===3)&&peerPlayers.some(peer=>peer?.equipment?.[15]||peer?.equipment?.[16])?json('/api/mesh?name=sector-mercenaries.json'):null,
      ]);
      if(disposed)return;
      const fieldGun=gunId&&fieldGunAssets&&nativeFieldGunLoadout(fieldGunAssets,gunId,character.rangeAttack,
        bodyData.motion.decoded.has(FIELD_GUN_MUZZLE));
      const mercenaryPack=rule===2?roomPlayer.equipment?.[15]:0;
      collisionWorld=makeWorld(sector,mapGeometry,valGeometry,dynamicModels.filter(entry=>entry.model),fluidGeometry);
      const teamIdxFor=player=>{
        const team=(player?.position??0)&1;
        return peerPlayers.filter(p=>p.slot<player.slot&&((p.position??0)&1)===team).length;
      };
      const localTeamIndex=teamIdxFor(roomPlayer);
      const localStart=matchPlayerStart(sector,{rule,slot:roomPlayer?.slot??0,position:roomPlayer?.position??0,seed:matchSeed,teamIndex:localTeamIndex,world:collisionWorld});
      const spawns=(rule===2||rule===3)?sectorMonsterSpawns(sector,collisionWorld,[...new Set(sector.dungeon.blocks.flatMap(block=>block.valid))]):[];
      simulation=new SectorSimulation(collisionWorld,{spawn:localStart.position,spawnFacing:localStart.facing,useAuthoredSpawnHeight:rule===2,speed:character.speed,radius:data.motion.radius/2+5,walkPerTick:data.motion.nativeParameters['34'],runPerTick:data.motion.nativeParameters['38'],motion:data.motion});
      const mercenaries=rule===2?peerPlayers.flatMap(peer=>{
        const start=matchPlayerStart(sector,{slot:peer.slot,seed:matchSeed,world:collisionWorld});
        const spawn=sectorMercenarySpawn(mercenaryAssets,peer.equipment?.[15],peer.slot,start.position);
        return spawn?[spawn]:[];
      }):[];
      const baseMercenaries=rule===3&&mercenaryAssets?baseMercenarySpawns(mercenaryAssets,sector,collisionWorld,peerPlayers):[];
      const mercenary=mercenaries.find(spawn=>spawn.id===128+roomPlayer.slot);
      spawns.push(...mercenaries,...baseMercenaries);
      scene=new THREE.Scene();scene.background=new THREE.Color(0x111521);camera=new THREE.PerspectiveCamera(sector.camera.fov,800/600,sector.camera.near,sector.camera.far);
      bulletProjectionMatrix.copy(camera.projectionMatrix);
      cameraTracker=new NativeSectorCameraTracker({presetIndex:0,mode:NATIVE_CAMERA_CONFIG.TRACKING_MODE_NATIVE,bounds:nativeSectorCameraBounds(sector.scene,rule===2?sector.dungeon?.blocks?.[0]?.bounds:null)});cameraTracker.update({x:simulation.x,y:simulation.y,z:simulation.z},{snap:true});cameraTracker.applyToThreeCamera(camera);
      bulletFrustum.setFromProjectionMatrix(bulletViewProjection.multiplyMatrices(bulletProjectionMatrix,camera.matrixWorldInverse));
      // 4626f0 accepts the projectile origin up to 64 units outside each camera plane.
      collisionWorld.monsterBulletInView=([x,y,z],radius=0)=>{
        bulletViewPoint.set(x,y,-z);
        return bulletFrustum.planes.every(plane=>plane.distanceToPoint(bulletViewPoint)>=-(64+radius));
      };
      collisionWorld.updateProjectileVolumes(collisionWorld.monsterBulletInView);
      renderer=createRenderer({antialias:preferGraphicsAntialias(),stencil:true,powerPreference:'high-performance'});renderer.setSize(800,600);renderer.outputColorSpace=THREE.LinearSRGBColorSpace;
      const canvas=renderer.domElement;canvas.tabIndex=0;canvas.setAttribute('aria-label',title0+' gameplay');canvas.setAttribute('role','application');canvas.onclick=()=>{if(!paused)canvas.focus();};
      canvas.addEventListener('webglcontextlost',loseGraphics,{signal:controller.signal});
      canvas.addEventListener('webglcontextrestored',restoreGraphics,{signal:controller.signal});
      layer.append(canvas);
      stopResolutionTracking=trackWebGLResolution(renderer,800,600,{deferToFrame:true,maxRatio:()=>qualityCap,layout:()=>{
        const stage=mount.closest('.stage'),shell=stage?.closest('#game-shell');
        const w=wideLogicalWidth(Number(shell?.dataset.wideWidth)||shell?.getBoundingClientRect().width,stage?.getBoundingClientRect().width);
        return {width:w,height:600,apply:()=>{
          canvas.style.width=w+'px';
          camera.aspect=w/600;camera.updateProjectionMatrix();
          // Gameplay culling uses its existing native projection so wide clients do not gain different collision rules.
        }};
      }});
      const world=new THREE.Group();world.scale.z=-1;scene.add(world);dropWorld=world;
      // Each kind0 instance draws its own resource with its own matrix and
      // cull record; instances of one resource share GPU geometry/materials.
      const mapTemplates=new Map();
      const holodeckStageTracks=new Map();
      const buildStaticPart=(part,geo)=>{
        const boneMap=geo?.boneTransforms?new Map(Object.entries(geo.boneTransforms).map(([k,v])=>[k.toLowerCase(),v])):null;
        const mesh=new THREE.Mesh(part.geometry,part.material);mesh.name=part.name;mesh.renderOrder=part.renderOrder;
        const lowerName=part.name.toLowerCase(),bm=boneMap?.get(lowerName);
        if(bm){mesh.matrixAutoUpdate=false;mesh.matrix.fromArray(bm);}
        return {mesh,lowerName};
      };
      if(collisionWorld.isHolodeck){
        for(const resId of [1,2,3,4,5]){
          const geo=mapGeometry[resId];
          if(!geo)continue;
          const cull=false,key='0|'+resId+'|'+cull;
          if(!mapTemplates.has(key)){const tmpl=await object(geo,false,cull);if(disposed)return;mapTemplates.set(key,tmpl);}
          if((geo.motion?.decoded||geo.motion?.tracks)&&!holodeckStageTracks.has(resId)){
            holodeckStageTracks.set(resId,{tracks:decodeMotion({motion:geo.motion}).motion.decoded,groups:geo.motion.groups??geo.animationHeader?.frameGroupLengths});
          }
        }
      }
      let hasAlwaysBackdrop=false;
      for(const [instanceIndex,instance] of sector.scene.instances.entries()){
        if(!(instance.kind===0&&mapGeometry[instance.resource]||instance.kind===1&&valGeometry[instance.resource]))continue;
        if(collisionWorld.isHolodeck&&instance.kind===0&&instanceIndex>=1){
          if(instance.resource===6)continue;
          const tile=collisionWorld.holodeckTiles?.find(t=>t.instanceIndex===instanceIndex);
          if(tile){
            const tileGroup=new THREE.Group();
            tileGroup.matrixAutoUpdate=false;tileGroup.matrix.fromArray(instance.matrix);
            const stages=new Map();
            for(const resId of [1,2,3,4,5]){
              const geo=mapGeometry[resId],template=mapTemplates.get('0|'+resId+'|false');
              if(!geo||!template)continue;
              const stageNode=new THREE.Group();
              const meshes=[];
              for(const part of template.children){
                const {mesh}=buildStaticPart(part,geo);
                stageNode.add(mesh);meshes.push(mesh);
              }
              stageNode.visible=resId===tile.resource;
              tileGroup.add(stageNode);
              const meta=holodeckStageTracks.get(resId);
              stages.set(resId,{node:stageNode,meshes,tracks:meta?.tracks??null,groups:meta?.groups??null,sounds:geo.sounds??null,events:geo.events??null});
            }
            world.add(tileGroup);
            const soundOrigin={x:instance.matrix[12]??0,y:instance.matrix[13]??0,z:instance.matrix[14]??0};
            holodeckTileViews.push({
              tile,tileGroup,stages,soundOrigin,
              lastSoundState:{resource:tile.resource,group:tile.animGroup,frame:tile.animFrame},
            });
            continue;
          }
        }
        const source=instance.kind===1?valGeometry:mapGeometry,geo=source[instance.resource];
        const cull=instance.kind===0&&sectorObjMaterialCullCW(instance),key=instance.kind+'|'+instance.resource+'|'+cull;
        let template=mapTemplates.get(key);
        if(!template){template=await object(geo,false,cull);if(disposed)return;mapTemplates.set(key,template);}
        const mapObject=new THREE.Group();
        for(const part of template.children){
          const {mesh,lowerName}=buildStaticPart(part,geo);
          if(lowerName.includes('always')){mesh.frustumCulled=false;hasAlwaysBackdrop=true;}
          if((rule===0||rule===1)&&mapAssetId===7&&instance.kind===1){
            if(lowerName==='boneleftscreen'||lowerName==='bonerightscreen'){
              if(!kinbeltRtt)kinbeltRtt={leftMesh:null,rightMesh:null,leftRt:null,rightRt:null,leftCam:null,rightCam:null,counter:0,interval:20,initialized:false};
              if(lowerName==='boneleftscreen')kinbeltRtt.leftMesh=mesh;
              else kinbeltRtt.rightMesh=mesh;
            }
          }
          mapObject.add(mesh);
        }
        mapObject.matrixAutoUpdate=false;mapObject.matrix.fromArray(instance.matrix);world.add(mapObject);
        if(collisionWorld.conveyor&&instance.kind===0&&[0,2,3].includes(instance.resource)){
          const tracks=(geo.motion.decoded??decodeMotion(geo).motion.decoded);
          const meshes=mapObject.children.flatMap(mesh=>{
            const track=tracks.get(mesh.name.toLowerCase());
            if(!track)return [];
            mesh.matrixAutoUpdate=false;
            return [{mesh,track}];
          });
          const [x,y,z]=instance.matrix.slice(12,15);
          conveyorViews.push({resource:instance.resource,geo,meshes,origin:{x,y,z}});
        }else if(collisionWorld.conveyor&&instance.kind===0&&[1,4,5].includes(instance.resource)&&geo.motion?.tracks&&Object.keys(geo.motion.tracks).length){
          const totalFrames=Number(geo.animationHeader?.frameCount??0);
          if(totalFrames>1){
            const tracks=(geo.motion.decoded??decodeMotion(geo).motion.decoded);
            const meshes=mapObject.children.flatMap(mesh=>{
              const track=tracks.get(mesh.name.toLowerCase());
              if(!track)return [];
              mesh.matrixAutoUpdate=false;
              return [{mesh,track}];
            });
            if(meshes.length){
              const [kx,ky,kz]=instance.matrix.slice(12,15);
              kinbeltAmbientViews.push({resource:instance.resource,totalFrames,meshes,events:geo.events??null,decodedTracks:tracks,origin:{x:kx,y:ky,z:kz}});
            }
          }
        }
        if(instance.kind===0&&collisionWorld.pushableObjects?.some(o=>o.instanceIndex===instanceIndex)){
          pushableObjectViews.push({instanceIndex,node:mapObject});
        }
      }
      if(disposed)return;
      if(hasAlwaysBackdrop){camera.far=Math.max(sector.camera.far,50000);camera.updateProjectionMatrix();}
      if(kinbeltRtt){
        const screenCams=resolveKinbeltScreenCameras(sector,valGeometry);
        if(screenCams){
          const makeCam=spec=>{
            const cam=new THREE.PerspectiveCamera(screenCams.fovDeg,screenCams.aspect,camera.near,camera.far);
            cam.position.set(spec.eye[0],spec.eye[1],-spec.eye[2]);
            cam.lookAt(spec.target[0],spec.target[1],-spec.target[2]);
            cam.updateMatrixWorld();
            return cam;
          };
          const rtOpts={minFilter:THREE.LinearFilter,magFilter:THREE.LinearFilter};
          kinbeltRtt.leftRt=new THREE.WebGLRenderTarget(screenCams.size,screenCams.size,rtOpts);
          kinbeltRtt.rightRt=new THREE.WebGLRenderTarget(screenCams.size,screenCams.size,rtOpts);
          kinbeltRtt.leftCam=makeCam(screenCams.leftScreen);
          kinbeltRtt.rightCam=makeCam(screenCams.rightScreen);
          kinbeltRtt.interval=screenCams.updateIntervalFrames;
          if(kinbeltRtt.leftMesh){
            const mat=new THREE.MeshBasicMaterial({map:kinbeltRtt.leftRt.texture,side:THREE.DoubleSide});
            materials.add(mat);kinbeltRtt.leftMesh.material=mat;
          }
          if(kinbeltRtt.rightMesh){
            const mat=new THREE.MeshBasicMaterial({map:kinbeltRtt.rightRt.texture,side:THREE.DoubleSide});
            materials.add(mat);kinbeltRtt.rightMesh.material=mat;
          }
        }else{
          kinbeltRtt=null;
        }
      }
      const fluidTemplates=new Map();
      const fluidPlacements=sector.scene.instances.filter(i=>i.kind===2).map(instance=>{
        const data=decodeMotion(fluidGeometry[instance.resource]);
        const options=sectorFluidMaterialOptions(instance,{rule,mapId:mapAssetId},THREE);
        const key=instance.resource+'|'+options.side;
        if(!fluidTemplates.has(key))fluidTemplates.set(key,object(data,false,false,null,options));
        return {instance,data,template:fluidTemplates.get(key)};
      });
      const loadedFluids=await Promise.all(fluidPlacements.map(async placement=>({...placement,template:await placement.template})));
      if(disposed)return;
      const placementCount=loadedFluids.length;
      const resourceCounts=new Map();
      for(const {instance} of loadedFluids)resourceCounts.set(instance.resource,(resourceCounts.get(instance.resource)??0)+1);
      const resourceLayerBase=new Map();
      let nextGlobalLayer=0;
      for(const {instance,template} of loadedFluids){
        if(!resourceLayerBase.has(instance.resource)){
          resourceLayerBase.set(instance.resource,nextGlobalLayer);
          nextGlobalLayer+=template.children.length;
        }
      }
      const orderStep=Math.min(1,400/Math.max(1,nextGlobalLayer*placementCount));
      const fluidLayerMaterials=new Map();
      for(const [placementIndex,{instance,data,template}] of loadedFluids.entries()){
        const root=new THREE.Group(),record=new DataView(Uint8Array.from(instance.recordHex.match(/../g),byte=>parseInt(byte,16)).buffer);
        const group=record.getInt16(0x4c,true),offset=record.getInt16(0x4e,true);
        const lengths=data.animationHeader.frameGroupLengths;
        const start=lengths.slice(0,group).reduce((total,frames)=>total+frames,0),length=lengths[group];
        root.matrixAutoUpdate=false;root.matrix.fromArray(instance.matrix);root.renderOrder=-1;
        const dedupeOverlap=(resourceCounts.get(instance.resource)??0)>1;
        const layerBase=resourceLayerBase.get(instance.resource)??0;
        for(const [layerIndex,part] of template.children.entries()){
          const globalLayer=layerBase+layerIndex;
          let material=part.material;
          if(dedupeOverlap){
            const layerKey=`${instance.resource}|${part.material.side}|${globalLayer}`;
            material=fluidLayerMaterials.get(layerKey);
            if(!material){
              material=part.material.clone();
              material.setValues(sectorFluidMaterialOptions(instance,{rule,mapId:mapAssetId,layerIndex:globalLayer,dedupeOverlap},THREE));
              fluidLayerMaterials.set(layerKey,material);
              materials.add(material);
            }
          }
          const mesh=new THREE.Mesh(part.geometry,material),track=data.motion.decoded.get(part.name);
          mesh.frustumCulled=false;
          mesh.renderOrder=-500+(globalLayer*placementCount+placementIndex)*orderStep;
          mesh.name=part.name;root.add(mesh);
          if(track&&length&&start+offset>=0&&start+offset+length<=track.length/16){
            mesh.matrixAutoUpdate=false;fluidMeshes.push({mesh,track,start,length,offset});
          }
        }
        if(data.events?.length||data.sounds){
          fluidEventViews.push({
            key:'fluid-'+placementIndex,
            origin:{x:instance.matrix[12]??0,y:instance.matrix[13]??0,z:instance.matrix[14]??0},
            group,start,length,offset,tracks:data.motion.decoded,
            events:data.events??null,sounds:data.sounds??null,lastSoundFrame:-1,
          });
        }
        root.name='Original Sector FLU '+data.source;world.add(root);
      }
      const dynOrigin=sector.scene.instances.find(i=>i.kind===0)?.matrix?.slice(12,15)??[0,0,0];
      for(const entry of dynamicModels){
        const data=entry.model;
        if(!data)continue;
        decodeMotion(data);
        const worldTracks=transformDynamicObjectTracks(data.motion.decoded?Object.fromEntries(data.motion.decoded):data.motion.tracks,entry.mode,dynOrigin);
        data.motion.decoded=worldTracks;
        const template=await object(data);
        if(disposed)return;
        const root=new THREE.Group();
        const meshes=[];
        const trackByLower=new Map([...worldTracks.entries()].map(([k,v])=>[k.toLowerCase(),v]));
        for(const part of template.children){
          const mesh=new THREE.Mesh(part.geometry,part.material);
          mesh.name=part.name;
          mesh.renderOrder=part.renderOrder;
          mesh.matrixAutoUpdate=false;
          const track=worldTracks.get(part.name)??trackByLower.get(part.name.toLowerCase())??null;
          if(track&&track.length>=16)mesh.matrix.fromArray(track,0);
          root.add(mesh);
          meshes.push({mesh,track});
        }
        root.name='Original Battle Dynamic '+data.source;
        world.add(root);
        dynamicObjectViews.push({
          slot:entry.slot,
          frameCount:data.animationHeader?.frameCount??data.motion?.frameCount??1,
          meshes,
          sounds:data.sounds??null,
          events:data.events??null,
          worldTracks,
          lastSoundFrame:-1,
        });
      }
      if(collisionWorld.fallbackFloor!==null&&(sector.mapRecord?.mode??1)===1){
        // Adapted floor for tiled sectors whose .map cell floor is not decoded.
        const b=sector.dungeon.blocks.map(block=>block.bounds);
        const xMin=Math.min(...b.map(v=>v.xMin)),xMax=Math.max(...b.map(v=>v.xMax)),zMin=Math.min(...b.map(v=>v.zMin)),zMax=Math.max(...b.map(v=>v.zMax));
        const floorGeometry=new THREE.PlaneGeometry(xMax-xMin,zMax-zMin);geometries.add(floorGeometry);
        const floorColor=new THREE.Color().setRGB(0x2a/255,0x2f/255,0x3a/255,THREE.LinearSRGBColorSpace);
        const floorMaterial=new THREE.MeshBasicMaterial({color:floorColor,side:THREE.DoubleSide});materials.add(floorMaterial);
        const floor=new THREE.Mesh(floorGeometry,floorMaterial);floor.rotation.x=-Math.PI/2;floor.position.set((xMin+xMax)/2,collisionWorld.fallbackFloor-2.0,(zMin+zMax)/2);floor.name='Adapted sector floor';world.add(floor);
      }
      const gearEquipment=equipment??character.equipment??roomPlayer.equipment;
      const hiddenArmBones=gunHiddenArmBones(character.type,equippedGear(gearEquipment));
      const partMaterialModes=previewPartMaterialModes(gearEquipment,itemCatalogue);
      bot=new THREE.Group();
      for(const [form,model]of [['normal',bodyData],['transformed',primaryTransformedData]]){
        const filtered=form==='normal'&&hiddenArmBones.size?{...model,meshes:model.meshes.filter(m=>!hiddenArmBones.has(m.boneName||m.name))}:model;
        const node=await object(filtered,true,false,form==='normal'?partMaterialModes:null);
        if(disposed)return;
        node.visible=form==='normal';bot.add(node);playerBodies.set(form,{node,data:model});
      }
      updateLocalPartMaterials=createEquippedPartMaterialUpdater(playerBodies);
      primaryTransformedBody=playerBodies.get('transformed');
      if(altTransformedData){
        const altNode=await object(altTransformedData,true);
        if(disposed)return;
        altNode.visible=false;bot.add(altNode);altTransformedBody={node:altNode,data:altTransformedData};
      }
      world.add(bot);
      playerAfterimages=createPlayerAfterimageView(world,playerBodies.get('normal'),materials);
      gearView=await buildGearView(world,gearEquipment,bodyData);
      if(disposed)return;
      for(const piece of gearView?.pieces??[])if(piece.def.slot===0&&piece.model.events?.length)effectAssets.actors[piece.stem]={events:piece.model.events};
      const templates=monsterTemplates;
      // Spawn images plus the column-59 rebirth types recovered with them.
      for(const [image,model] of await loadMonsterModels(spawns.map(s=>s.image).filter(image=>!monsterModels.has(image))))monsterModels.set(image,model);
      if(disposed)return;
      const loadedTemplates=await Promise.all([...monsterModels].map(async ([image,data])=>{
        const model=decodeMotion(data);
        return [image,{data:model,object:await object(model,true)}];
      }));
      if(disposed)return;
      for(const [image,template] of loadedTemplates){
        const model=template.data;
        const actorStem=sectorImageStem(image);
        if(model.events?.length&&!effectAssets.actors[actorStem])effectAssets.actors[actorStem]={events:model.events};
        templates.set(image,template);
      }
      const baseTeamTemplateCache=new Map();
      async function resolveMonsterParts(spawn,template,definition){
        if(rule===3&&(spawn.team===1||spawn.team===2)){
          const suffix=spawn.team===1?'_teamr':'_teamb';
          const cacheKey=spawn.image+'|'+suffix;
          if(!baseTeamTemplateCache.has(cacheKey)){
            const remapped={
              ...template.data,
              meshes:template.data.meshes.map(m=>{
                if(!m.texture)return m;
                const dot=m.texture.lastIndexOf('.');
                if(dot<0||/_team[rb]$/i.test(m.texture.slice(0,dot)))return m;
                return {...m,texture:m.texture.slice(0,dot)+suffix+m.texture.slice(dot)};
              }),
            };
            const built=await object(remapped,true).catch(()=>null);
            baseTeamTemplateCache.set(cacheKey,built??template.object);
          }
          return baseTeamTemplateCache.get(cacheKey).children;
        }
        return template.object.children;
      }
      for(const spawn of spawns){
        const template=templates.get(spawn.image),node=new THREE.Group();
        // Share immutable GPU resources and packed tracks between instances.
        // Object3D.clone JSON-copies userData, including every matrix float.
        // Any 5f1330 styled NPC (column 57 == 3 or column 69 != 0) owns cloned
        // materials so uniform/blending mutations never leak into shared templates.
        const definition=spawn.definition??sector.monsterDefinitions.records.find(d=>d.id===spawn.monster);
        const parts=await resolveMonsterParts(spawn,template,definition);
        if(disposed)return;
        const {meshes:instancedParts,owned:ownedMaterials}=cloneMonsterParts([...parts],npcStyleActive(definition));
        for(const mesh of instancedParts)node.add(mesh);
        node.position.set(spawn.x,spawn.y,spawn.z);
        // Eight-way direction IDs are native; the render angle convention is pending comparison.
        node.rotation.y=spawn.direction*Math.PI/4;node.name=spawn.name+' '+spawn.id;
        world.add(node);monsters.push({...spawn,data:template.data,object:node,ownedMaterials,...createMonsterPlateDom(ui)});
      }
      const remotePlayers=[];
      const peerModelCache=new Map([[stem,{data,transformedData}]]);
      const peerTransformFileCache=new Map([['sector-'+stem+'-transformed.json',transformedData]]);
      if(primaryDescriptor?.file&&primaryTransformedData)peerTransformFileCache.set(primaryDescriptor.file,primaryTransformedData);
      if(altDescriptor?.file&&altTransformedData)peerTransformFileCache.set(altDescriptor.file,altTransformedData);
      async function loadPeerTransformModel(file,fallback=null){
        if(!file)return fallback;
        if(!peerTransformFileCache.has(file)){
          const loaded=await json('/api/mesh?name='+file).catch(()=>null);
          if(loaded)decodeMotion(loaded);
          peerTransformFileCache.set(file,loaded);
        }
        return peerTransformFileCache.get(file)??fallback;
      }
      const shadowTex=await texture('data/models/shadow.tga');
      if(disposed)return;
      for(const peer of peerPlayers){
        if(!peer||peer.slot===roomPlayer.slot)continue;
        const pStem=['hs','az','gr'][(peer.type??1)-1]??'hs';
        let basePair=peerModelCache.get(pStem);
        if(!basePair){
          const [pData,pTrans]=await Promise.all([json('/api/mesh?name=sector-'+pStem+'.json'),json('/api/mesh?name=sector-'+pStem+'-transformed.json')]);
          if(disposed)return;
          decodeMotion(pData);decodeMotion(pTrans);
          basePair={data:pData,transformedData:pTrans};peerModelCache.set(pStem,basePair);
          peerTransformFileCache.set('sector-'+pStem+'-transformed.json',pTrans);
        }
        const pEquip=sectorEquippedParts(peer.equipment,peer.type??1),pParts={};
        for(const [part,name]of Object.entries(pEquip))pParts[part]=await json('/api/mesh?name='+sectorPartFile(name)).catch(()=>null);
        const pBodyData=sectorEquippedModel(basePair.data,pParts);
        decodeMotion(pBodyData);
        const pPrimaryDesc=nativeTransformedModelDescriptor({botType:peer.type??1,equipment:peer.equipment,alternateModel:0,specialMode:0});
        const pAltDesc=nativeTransformedModelDescriptor({botType:peer.type??1,equipment:peer.equipment,alternateModel:1,specialMode:0});
        const pPrimaryTrans=await loadPeerTransformModel(pPrimaryDesc?.supported?pPrimaryDesc.file:null,basePair.transformedData);
        const pAltTrans=(pAltDesc?.supported&&pAltDesc.file)?await loadPeerTransformModel(pAltDesc.file,null):null;
        const pHiddenArmBones=gunHiddenArmBones(peer.type??1,equippedGear(peer.equipment));
        const peerPartMaterialModes=previewPartMaterialModes(peer.equipment,itemCatalogue);
        const rNode=new THREE.Group(),rBodies=new Map();
        for(const [form,model]of [['normal',pBodyData],['transformed',pPrimaryTrans]]){
          const filtered=form==='normal'&&pHiddenArmBones.size?{...model,meshes:model.meshes.filter(m=>!pHiddenArmBones.has(m.boneName||m.name))}:model;
          const n=await object(filtered,true,false,form==='normal'?peerPartMaterialModes:null);
          if(disposed)return;
          n.visible=form==='normal';rNode.add(n);rBodies.set(form,{node:n,data:model});
        }
        const rPrimaryTransBody=rBodies.get('transformed');
        let rAltTransBody=null;
        if(pAltTrans){
          const altNode=await object(pAltTrans,true);
          if(disposed)return;
          altNode.visible=false;rNode.add(altNode);
          rAltTransBody={node:altNode,data:pAltTrans};
        }
        world.add(rNode);
        const rGearView=await buildGearView(world,peer.equipment,pBodyData,rNode);
        if(disposed)return;
        for(const piece of rGearView?.pieces??[])if(piece.def.slot===0&&piece.model.events?.length)effectAssets.actors[piece.stem]={events:piece.model.events};
        const rPlateRoot=document.createElement('div');rPlateRoot.className='sector-player-label';rPlateRoot.setAttribute('role','progressbar');rPlateRoot.setAttribute('aria-valuemin','0');
        const rPlateImg=document.createElement('img'),rGauge=document.createElement('img'),rTag=document.createElement('img');
        const rDisabled=document.createElement('img');rDisabled.className='sector-plate-disabled';rDisabled.alt='';rDisabled.hidden=true;
        if(ui['ui_play_name_disabled.tga'])rDisabled.src=ui['ui_play_name_disabled.tga'].url;
        rDisabled.style.position='absolute';
        const rName=createUiText({className:'sector-plate-name',align:'center',valign:'center'});
        rPlateImg.src=ui[labelContract.playerPlate.plateAsset].url;rTag.src=ui[labelContract.playerPlate.levelTagAsset].url;
        rPlateRoot.append(rPlateImg,rGauge,rDisabled,rName.root,rTag);mount.append(rPlateRoot);
        modelEffectStems.set(pBodyData,pStem);
        modelEffectStems.set(pPrimaryTrans,pPrimaryDesc?.key??(pStem+'-transformed'));
        if(pAltTrans&&pAltDesc?.key)modelEffectStems.set(pAltTrans,pAltDesc.key);
        const rShadow=actorShadow({world,map:shadowTex,radius:pBodyData.motion.radius,geometries,materials});
        remoteViews.set(peer.slot,{node:rNode,bodies:rBodies,data:pBodyData,transformedData:pPrimaryTrans,
          afterimages:createPlayerAfterimageView(world,rBodies.get('normal'),materials),
          updatePartMaterials:createEquippedPartMaterialUpdater(rBodies),
          primaryTransformedBody:rPrimaryTransBody,altTransformedBody:rAltTransBody,
          gearView:rGearView,stem:pStem,shadow:rShadow,flash:{pending:false,clock:0},
          plate:{root:rPlateRoot,plate:rPlateImg,gauge:rGauge,disabled:rDisabled,name:rName,tag:rTag,digits:[]}});
        const hp=peer.hp>0?peer.hp:1000;
        remotePlayers.push({...peer,hp,maxHp:hp,
          speed:peer.speed>0?peer.speed:1000,
          walkPerTick:pBodyData.motion.nativeParameters['34']??10.4,
          runPerTick:pBodyData.motion.nativeParameters['38']??14.133333,
          runStopAbility:Array.isArray(peer.equipment)&&peer.equipment.length===19?nativeLocalRunStopAbility(peer.equipment):0,
          wingRunAbility:Array.isArray(peer.equipment)&&peer.equipment.length===19?nativeLocalWingRunAbility(peer.equipment):0,
          normalModel:pBodyData,transformedModel:pPrimaryTrans,alternateTransformedModel:pAltTrans});
      }
      combat=new SectorCombat(sector,collisionWorld,simulation,character,bodyData,new Map([...templates].map(([name,value])=>[name,value.data])),{transformGaugeContract:labelContract.mainHud.transformGauge,
        authorityMode:authoritativeMode?'client':'solo',
        random:sectorRng,transformedModel:primaryTransformedData,transformedModels,transformationRules:transformRules,transformPreview:true,damageScales,rule,matchSeed,localPlayerSlot:roomPlayer.slot,localPlayerPosition:roomPlayer.position??0,localTeamIndex,hostSlot,
        fieldGun,fieldGunBullets:fieldGunAssets?.bullets,bulletEffects:bulletEffectAssets,mercenary,
        remoteMercenaries:mercenaries.filter(spawn=>spawn!==mercenary),baseMercenaries,remotePlayers,debugCheats,mapRecord:sector.mapRecord??mapRecord});
      combat.updateRoomPlayers(peerPlayers);
      for(const slot of loadedSlots){const remote=combat.remotePlayers?.get(slot);if(remote)remote.loaded=true;}
      if(hasConnectedSlotState)combat.updateConnectedSlots(latestConnectedSlots);
      if(authoritativeMode&&pendingInitialAuthoritativeSnap&&!hasSyncedInitialAuthoritativeSnap){
        applyAuthoritativeSnapshotFrame(pendingInitialAuthoritativeSnap);
      }
      combat.onMeleeSound=(model,actor)=>playMotionSounds(sectorMotionContactSounds(motionSounds,model,actor),actor);
      combat.onGuardSound=(model,actor)=>playMotionSounds(sectorMotionSounds(motionSounds,model,actor),actor);
      combat.onPushableSound=(soundId,origin)=>playMotionSounds([soundId],origin);
      updateHelp();
      if(authoritativeMode){
        const modeLabel=['Individual Battle','Team Battle','Sector','Base Battle'][rule]??'Match';
        scope.textContent=`60 Hz Authoritative ${modeLabel} (${peerPlayers.length} ${peerPlayers.length===1?'player':'players'}). Server-authoritative simulation with client prediction and WebRTC/WS sync.`;
      }else if(combat.multiplayerEnabled){
        scope.textContent=`Multiplayer Sector (${peerPlayers.length} players). Native P2P movement, combat, Field-Gun, NPC sync and HUD observer active.`;
      }else if(combat.transformPreview.enabled){
        scope.textContent='Solo level preview. Native body/trans-pack/alternate transformations enabled.';
      }else scope.textContent=combat.transformPreview.reason;
      effects=await createSectorEffects({assets:effectAssets,world,camera,geometries,materials,textures,isDisposed:()=>disposed});
      if(disposed)return;
      combat.onPlayerMeleeEffect=(model,pose,slot=null)=>{
        effects.timeline.playerContact(playerEffectEntry(model,pose,slot),optionsManager?.settings?.graphicEffect??0);
      };
      combat.onPlayerGuardEffect=(model,pose,slot)=>{
        effects.timeline.guardImpact(playerEffectEntry(model,pose,slot),optionsManager?.settings?.graphicEffect??0);
      };
      combat.onPlayerLanding=(model,pose,slot)=>{
        playMotionSounds(sectorMotionLandingSounds(motionSounds,model,pose.group),pose);
        effects.timeline.playerLanding(playerEffectEntry(model,pose,slot),optionsManager?.settings?.graphicEffect??0);
      };
      combat.onEnemyMeleeEffect=(enemy)=>{
        if(!enemy?.model)return;
        effects.timeline.actorContact({
          key:'enemy-'+enemy.id,pose:enemy,model:enemy.model,
          stem:sectorImageStem(enemy.image),active:enemy.active&&enemy.state!=='dead',
          serial:enemy.actionSerial,
        },optionsManager?.settings?.graphicEffect??0);
      };
      combat.onNpcGuardEffect=(enemy)=>{
        effects.timeline.guardImpact({
          key:'enemy-'+enemy.id,pose:enemy,model:enemy.model,
          stem:sectorImageStem(enemy.image),serial:enemy.actionSerial,
        },optionsManager?.settings?.graphicEffect??0);
      };
      dropField=new SectorDropField({radius:data.motion.radius});
      // Only these two native OBJ rows have mesh geometry. The others draw EFFs.
      const bulletMeshes=Object.fromEntries(await Promise.all(['00','04'].map(async row=>{
        const name='fgun_bullet_'+row;
        return [name,await json('/api/mesh?name=data--models--'+name+'.json')];
      })));
      if(disposed)return;
      projectileView=await createEnemyProjectileView({assets:bulletEffectAssets,bulletMeshes,world,camera,geometries,materials,textures,
        isDisposed:()=>disposed,loadTexture:texture,onSound:(id,projectile)=>{
          // 58b995 suppresses the Field-Gun event scan for culled shots.
          if(projectile.shooterId===undefined&&!collisionWorld.monsterBulletInView(projectile.position))return;
          const [x,y,z]=projectile.position;playMotionSounds([id],{x,y,z});
        }});
      if(disposed)return;
      const pShadowMap=await texture('data/models/shadow.tga');
      if(disposed)return;
      playerShadow=actorShadow({world,map:pShadowMap,radius:data.motion.radius,geometries,materials});
      for(const monster of monsters){
        const entity=combat.enemies.find(e=>e.id===monster.id);
        // Native524 excludes records with shadow flags at columns21/64.
        if(Number(entity.definition.fields[21])!==1&&Number(entity.definition.fields[64])===0){
          const mShadowMap=await texture('data/models/shadow.tga');
          if(disposed)return;
          monster.shadow=actorShadow({world,map:mShadowMap,radius:monster.data.motion.radius,geometries,materials,monster:true});
        }
      }
      if(disposed)return;
      const playerPlateRoot=document.createElement('div');playerPlateRoot.className='sector-player-label';playerPlateRoot.setAttribute('role','progressbar');playerPlateRoot.setAttribute('aria-valuemin','0');
      const playerPlateImage=document.createElement('img'),playerGauge=document.createElement('img'),playerTag=document.createElement('img');
      const playerDisabled=document.createElement('img');playerDisabled.className='sector-plate-disabled';playerDisabled.alt='';playerDisabled.hidden=true;
      if(ui['ui_play_name_disabled.tga'])playerDisabled.src=ui['ui_play_name_disabled.tga'].url;
      playerDisabled.style.position='absolute';
      const playerName=createUiText({className:'sector-plate-name',align:'center',valign:'center'});
      playerPlateImage.src=ui[labelContract.playerPlate.plateAsset].url;playerTag.src=ui[labelContract.playerPlate.levelTagAsset].url;
      playerPlateRoot.append(playerPlateImage,playerGauge,playerDisabled,playerName.root,playerTag);mount.append(playerPlateRoot);
      playerPlate={root:playerPlateRoot,plate:playerPlateImage,gauge:playerGauge,disabled:playerDisabled,name:playerName,tag:playerTag,digits:[]};
      const hud=document.createElement('div');hud.className='sector-hud';
      mainHud={root:hud};
      for(const key of ['background','life','transform']){
        const img=document.createElement('img');img.alt='';
        if(key!=='background'){img.setAttribute('role','progressbar');img.setAttribute('aria-label',key==='life'?'HP':'Transformation gauge');img.setAttribute('aria-valuemin','0');}
        hud.append(img);mainHud[key]=img;
      }
      mount.append(hud);
      for(const {id,rect} of sectorAbilityHud(roomPlayer.equipment,true,false,rule)){
        if(id===mercenaryPack&&!mercenaryAssets?.packs?.[id]){abilityIcons.push(null);continue;}
        const icon=renderAbilityIcon?.(id,rect,hud);
        if(!icon){abilityIcons.push(null);continue;}
        const sweep=document.createElement('canvas');
        sweep.className='sector-ability-sweep';
        sweep.width=rect[2]-rect[0];sweep.height=rect[3]-rect[1];
        sweep.hidden=true;
        sweep.style.position='absolute';
        sweep.style.zIndex='5';
        sweep.style.pointerEvents='none';
        setClockRect(sweep,[rect[0],rect[1],rect[2]-rect[0],rect[3]-rect[1]]);
        hud.append(sweep);
        abilityIcons.push({icon,sweep,lastPct:undefined});
      }
      const mercRoot=document.createElement('div');mercRoot.className='sector-merc-hud';mercRoot.hidden=true;mount.append(mercRoot);
      const mercPlate=createMonsterPlateDom(ui,mercRoot);mercPlate.label.hidden=true;
      mercenaryHud={root:mercRoot,digits:[],plate:mercPlate};
      spectatorLabel=createUiText({className:'sector-spectator-label',color:'#ffffff',align:'center',valign:'center'});
      spectatorLabel.root.hidden=true;
      mount.append(spectatorLabel.root);
      // Complete texture uploads before the first gameplay frame.
      if(!renderer.getContext?.()?.isContextLost?.())for(const texture of textures)renderer.initTexture?.(texture);
      lastRafAt=performance.now();
      localAssetsReady=true;
      // Perform the first draw inside the load try/catch, so a real rendering failure
      // reaches the existing error dialog instead of leaving an endless cover.
      if(!renderer.getContext?.()?.isContextLost?.()){stopResolutionTracking?.flush?.();renderFrame(lastRafAt);}
      frame=requestAnimationFrame(animate);
      stopBackgroundPump=(createBackgroundTicker??defaultBackgroundTicker)(backgroundTick,Math.max(8,Math.round(SETTINGS.simulationTickMs)));
      markPlayerLoaded(roomPlayer?.slot??0);
    }catch(error){if(!disposed){loadFailed=true;mount.style.visibility='visible';progress.hidden=false;progress.textContent=title0+' 불러오기 실패: '+error.message;setPaused(true);resume.disabled=true;onStatus(progress.textContent);throw error;}}
    finally{if(disposed)disposeGpuResources();}
  })();
  // 462b00 loads g_ItemData[type] from Data/Models/<row>.obj (sector-items.json).
  // Types outside that table (the supplied server's 0x56 box) have an empty
  // g_ItemData row and draw nothing, as in the native client.
  function loadDropTemplate(type,data){
    if(!dropTemplates.has(type)){
      const promise=object(data).catch(err=>{dropTemplates.delete(type);throw err;});
      dropTemplates.set(type,promise);
    }
    return dropTemplates.get(type);
  }
  async function placeDrop(item){
    itemModels??=json('/api/mesh?name=sector-items.json').catch(()=>({types:{}}));
    const data=(await itemModels).types?.[item.type];
    if(disposed||dropField.items.get(item.key)!==item)return;
    if(data&&dropWorld){
      item.model=data;
      playMotionSounds(sectorObjectSounds(data,0,0),item);
      const tracks=decodeMotion(data).motion.decoded;
      const template=await loadDropTemplate(item.type,data);
      if(disposed||dropField.items.get(item.key)!==item)return;
      const node=new THREE.Group();
      for(const [index,part] of template.children.entries()){
        const mesh=new THREE.Mesh(part.geometry,part.material);
        mesh.name=part.name;
        mesh.renderOrder=0;
        const track=tracks.get(data.meshes[index]?.boneName);
        if(track){mesh.matrixAutoUpdate=false;mesh.userData.track=track;}
        node.add(mesh);
      }
      node.name='Original ground item '+data.model;node.position.set(item.x,item.y,item.z);dropWorld.add(node);dropNodes.set(item.key,{node,data});
    }
  }
  function removeDrop(key){
    effects.timeline.removeOwner('drop-'+key);
    const view=dropNodes.get(key);if(view){dropWorld?.remove(view.node);dropNodes.delete(key);}
  }
  function confirmDropPickup(key,drop,recoveryEpoch=combat.recoveryEpoch){
    if(disposed)return;
    const item=dropField.resolve(key,true);
    if(!item)return;
    removeDrop(key);
    if(combat.timedOut||drop?.recoveryEpoch!==undefined&&drop.recoveryEpoch<Math.max(recoveryEpoch,combat.recoveryEpoch))return;
    const wasDown=combat.dead;
    combat.applyDropPickup(item.type,item,drop?.pickedBy);
    if(wasDown&&!combat.dead)resumeAfterRecovery();
    if(drop?.botStractAward>0&&item.type!==32)chat.announceBotStract();
    function playPickup(model){
      if(disposed||!model)return;
      playMotionSounds(sectorObjectSounds(model,2,0,false),item);
      playSectorDropPickupEffects(effects.timeline,item,model,optionsManager?.settings?.graphicEffect??0);
    }
    if(item.model)playPickup(item.model);
    else if(itemModels)void itemModels.then(assets=>playPickup(assets.types?.[item.type]));
  }
  function announceDrops(drops,recoveryEpoch){
    if(disposed||!dropField||!combat)return;
    for(const drop of drops??[])if(drop.picked){
      const key=sectorDropKey(drop.kind,drop.type);
      if(dropField.items.get(key)?.spawnId===(drop.spawnId??0))confirmDropPickup(key,drop,recoveryEpoch);
    }
    for(const item of dropField.announce(drops,npc=>{const e=combat.enemies.find(e=>e.id===npc);return e?{x:e.x,y:e.y,z:e.z}:null;})){
      removeDrop(item.key);
      void placeDrop(item).catch(()=>{});
    }
  }
  function updateLuckyBanner(startedAt){
    if(rule===2)luckyBanner.update(startedAt,Date.now());
  }
  function drawLuckyBanner(players,project,interpPlayers=null){
    if(luckyBanner.tick===0||luckyBanner.tick>=64){
      for(const node of luckyNodes.values())node.remove();
      luckyNodes.clear();
      return;
    }
    const visibleSlots=new Set();
    for(const player of players){
      if(player.dead||(!player.local&&(player.wsDisconnected||!remoteViews.has(player.slot))))continue;
      const dp=interpPlayers?.get(player.slot)??player;
      const rect=sectorLuckyRect(project(dp.x,dp.y+140,dp.z),luckyBanner.tick);
      if(!rect)continue;
      visibleSlots.add(player.slot);
      let node=luckyNodes.get(player.slot);
      if(!node){
        node=document.createElement('img');
        node.className='sector-combat-label';
        node.src=uiAssets[SECTOR_LUCKY_ASSET].url;
        node.alt='';node.setAttribute('aria-hidden','true');
        mount.append(node);
        luckyNodes.set(player.slot,node);
      }
      const {left,top,width,height,opacity}=rect;
      Object.assign(node.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px',opacity});
    }
    for(const [slot,node] of luckyNodes){
      if(!visibleSlots.has(slot)){node.remove();luckyNodes.delete(slot);}
    }
  }
  return {ready,dispose,timeOver,announceDrops,applyLifeState,updateItemAwards,updateChat:chat.update,pause:()=>setPaused(true),
    updateLuckyBanner,
    setDebugCheats(next){return disposed?null:(combat?.setDebugCheats(next)??null);},
    applyMatchPacket(bytes){
      if(disposed)return null;
      if(isModernNetFrame(bytes)){
        netTransport?.handleBinaryPacket(bytes);
        return null;
      }
      const decoded=decodeNativeMatchPacket(bytes);
      if(decoded?.kind==='loaded'){
        const added=markPlayerLoaded(decoded.slot);
        if(added&&!started&&localAssetsReady&&decoded.slot!==(roomPlayer?.slot??0)&&peerPlayers.length>1){
          sendMatchPacket?.(encodePlayerLoadedPacket(roomPlayer?.slot??0));
        }
        if(!combat)return decoded;
      }
      if(!combat)return null;
      const packet=combat.applyMatchPacket(bytes);
      for(const out of combat.takeOutboundMatchPackets())sendMatchPacket?.(out);
      if(fightStarted&&packet&&combat.remotePlayers.has(packet.slot)){
        const handoff=combat.hasTemporaryNpcHandoffFor(packet.slot);
        if(packet.kind==='loaded'||handoff){
          sendMatchRecovery?.(combat.matchRecoverySnapshot(handoff?{handoffToSlot:packet.slot}:{}),packet.slot);
        }
        if(handoff||packet.kind==='loaded'||!combat.remotePlayers.get(packet.slot)?.wsDisconnected){
          combat.finishTemporaryNpcHandoff(packet.slot);
        }
      }
      return packet;
    },
    updateConnectedSlots(slots){
      hasConnectedSlotState=slots===null||Array.isArray(slots);
      latestConnectedSlots=Array.isArray(slots)?slots:null;
      if(!disposed&&hasConnectedSlotState)combat?.updateConnectedSlots(latestConnectedSlots);
    },
    refreshMatchPoses(){
      if(disposed||!fightStarted||authoritativeMode||!combat.multiplayerEnabled)return;
      sendMatchRecovery?.(combat.matchRecoverySnapshot());
      combat.queueMatchPoses();
    },
    handleWsReconnect(){
      if(disposed||!started||!authoritativeMode)return;
      lastIdleAckSnapshotTick=-1;
      netTransport?.handleWsReconnect?.();
    },
    applyMatchRecovery(slot,snapshot){
      if(!disposed&&combat&&!combat.terminalConfirmed)combat.applyMatchRecovery(slot,snapshot);
    },
    confirmNpcDefeats(ids,forms){if(!disposed)combat?.confirmNpcDefeats(ids,forms);},
    updateLoadedSlots(slots){
      if(disposed||!Array.isArray(slots))return;
      let changed=false;
      for(const slot of slots){
        if(!Number.isInteger(slot)||slot<0||slot>=8)continue;
        if(!loadedSlots.has(slot)){loadedSlots.add(slot);changed=true;}
        if(combat?.remotePlayers?.has(slot))combat.remotePlayers.get(slot).loaded=true;
      }
      if(changed)renderWaitingBox();
    },
    updateRoomPlayers(players){
      if(disposed||!players.some(player=>player.slot===roomPlayer.slot))return;
      peerPlayers=players.map(normalizeWaitPlayer);
      renderWaitingBox();
      combat?.updateRoomPlayers(players);
      if(combat){
        observedSlot=resolveSpectatorSlot({
          localSlot:combat.localPlayerSlot,observedSlot,localDead:combat.defeatReady,
          players:combat.allCombatPlayers(),
        });
      }
    },
    applyServerOutcome(outcome){
      if(disposed||!combat)return;
      if(outcome==='clear'){
        combat.completed=true;
        if(combat.isPvpRule())combat.outcome='clear';
      }else if(outcome==='timeout'){
        combat.applySectorTimeOver();
      }else if(outcome==='die'){
        combat.hp=0;combat.deathWindowOpen=false;
        if(combat.isPvpRule()){
          combat.completed=true;
          combat.outcome='die';
        }
        if(!combat.defeatReady&&!combat.voidDefeat&&combat.playerModel?.motion?.groups?.[22]?.length){
          combat.playerReaction={group:22,frameTime:combat.playerModel.motion.groups[22].length/SETTINGS.updatesPerSecond};
        }
      }
      combat.acknowledgeSectorOutcome();
      playTerminalMusic(outcome);
      if(combat.terminalConfirmed){spectating=false;terminalReportStarted=true;}
    },
    handleNetSignal(msg){netTransport?.handleSignal(msg);},
    getNetworkMetrics(){
      return {
        ...(netTransport?.getMetrics()??{transportMode:'solo',rttMs:0,jitterMs:0,packetLossPct:0}),
        authoritative:authoritativeMode,
        interpDelayMs:Math.round((interpBuffer?.targetDelayTicks?.()??0)*16.6667),
        reconciliationCount:predictionCtrl?.reconciliations??0,
      };
    },
    start(playStartedAt,matchDurationSeconds,restoredDeathReadyAt,restoredResult=null,restoredPhase=null){
    if(disposed||started)return;
    netTransport?.start();
    matchClockDuration=matchDurationSeconds??combat.matchDurationSeconds??0;
    openingEndsAt=performance.now()+((playStartedAt??Date.now())-Date.now());
    if(restoredResult==='die'||restoredPhase==='spectating'||Number.isFinite(restoredDeathReadyAt)){
      deathReadyAt=restoredDeathReadyAt??null;
      spectating=restoredPhase==='spectating';
      combat.hp=0;combat.deathWindowOpen=!spectating;
      combat.playerReaction={group:22,frameTime:combat.playerModel.motion.groups[22].length/SETTINGS.updatesPerSecond};
    }
    if(restoredResult){
      combat.completed=restoredResult==='clear';
      if(restoredResult==='timeout')combat.applySectorTimeOver();
      combat.deathWindowOpen=false;
      combat.acknowledgeSectorOutcome();
      combat.takeKillReports();
      terminalReportStarted=resultReportStarted=fightStarted=terminalMusicPlayed=true;
    }
    started=true;progress.remove();chat.show();setPaused(false);
    if(!restoredResult)soundEngine?.bgmManager?.transition('sector_opening');
  }};
}
