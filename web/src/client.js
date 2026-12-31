import {koShopTerm,koOwnedTerm,bindOwnedSlot} from './shop-presentation-ko.js';
import {applyUiOverrides,validateUiProfile} from './ui-overrides.js';
let uiProfile={},rawUiManifest=null,pendingUiProfile=null;
import {koText,koSystemMessage,koProfileText,koDialogText,koItemName,koItemDescription,koMapName,localizeItemCatalogue} from './ko-text.js';
import {sectorResultGlyphs,sectorResultLayout,sectorResultPanelOffset,sectorResultNumbers,sectorResultRowNumbers,sectorResultTime,sectorResultTeamMark,sectorResultAwards,sectorResultAwardAnimationGroup,sectorResultHeadIcon} from './sector-result.js';
import {lobbyRoomPageGroup} from './native-ui-layout.js';
import {attachNativeButtonFrames,nativeDropdownLayout,nativeDropdownMenuRect,nativeDropdownThumbTop} from './native-ui-button.js';
import {NATIVE_TEXT_METRICS,NATIVE_LISTBOX_SPECS,NATIVE_ROOM_LIST_COLOR,getNativeRoomRowLayout,getNativeRoomNumberDigits,getNativeChannelColumns,getNativeChannelPopulationState,getNativeChannelPopulationPercent} from './native-ui-layout.js';
import {NATIVE_CHAT_INPUT_RECTS,NATIVE_CHAT_RECIPIENT_LAYOUT,NATIVE_LOBBY_CHAT_MAX_LENGTH,NATIVE_LOBBY_BOT_TYPES,NATIVE_CREATE_BOT_DESCRIPTION,nativeStagePlacement} from './native-ui-layout.js';
import {NATIVE_LOBBY_CONTEXT_MENU,getNativeFriendRowText,getNativeFriendRowColor,getNativeGuildMemberRowText,NATIVE_TRADE_LAYOUT,NATIVE_GUILD_POPUP_LAYOUT,NATIVE_INPUT_DIALOG_LAYOUT,NATIVE_MEMO_LAYOUT,formatNativeMemoRow,NATIVE_GIFT_LAYOUT,formatNativeGiftRow,NATIVE_RANK_LAYOUT,NATIVE_EVENT_URL_LAYOUT,NATIVE_TRADE_BOARD_LAYOUT,NATIVE_UI_BUTTON_DIALOG,getNativePlayerRowLayout,GUILD_CLIENT_RULES,NATIVE_ROOM_SLOT_TEXT_OFFSETS,NATIVE_CHAT_COLORS} from './native-ui-layout.js';
import {attachNativeListboxScrollbar,nativeChatRecipientTarget,shouldClearLobbyPlayerSelection,updateNativeListbox,updateLobbyMailboxBadges} from './native-lobby.js';
import {createWhisperSession,parseChatCommand,resolveLobbyRecipient,buildChatRecipientOptions,formatWhisperDisplay,extractReplyTarget,filterChatEntries,eqCI} from './chat-whisper.js';
import {attachNativeEditCaret,focusNativeEdit} from './native-edit.js';
import {NATIVE_NAME_RULES,validateNativeName,filterNativeNameInput,getNativeNameByteLength} from './native-name-validation.js';
import {getGlobalOptionsManager,renderNativeOptionsDialog} from './native-options.js';
import {getChannelExpToNext,renderNativeUserInfoDialog,userInfoPreviewOptions} from './native-user-info.js';
import {previewPartMaterialModes} from './native-inventory-view.js';
import {indexItems,shopEntries,shopPage,shopPageCount,clampShopPage,shopOptions,priceOf,buyCheck,coinBuyCheck,sellCheck,sellConfirmationText,equipLevelCheck,itemIcon,previewParts,myInfoTooltipTexture,tooltipRect,NATIVE_PANEL,MYINFO_REMOVE_RECT,SHOP_REMOVE_RECT,NATIVE_SPECIAL_SUBTABS,resolveSpecialSubTabState,INVENTORY_TAB_GROUP,INVENTORY_TAB_SLOTS,INVENTORY_PAGE_CELLS,INVENTORY_MESSAGE_NO_REMOVE_SELECTION,SHOP_MESSAGE,SHOP_PAGER_RECT,INVENTORY_PREVIEW_SLOT,INVENTORY_PREVIEW_ANGLE,tryOnEquipment,optionLabel,buyPriceText,buyItemTypeText,BUY_CONFIRM_BACKGROUND_RECT,BUY_CONFIRM_ICON_RECT,BUY_CONFIRM_PRICE_RECT,itemTooltipSections,itemTooltipPosition,SHOP_CELL_ICON_RECT,SHOP_CELL_NAME,SHOP_CELL_MARKER,slotUpgradeBadge,COMBINATION_COUPON_ID,TRANSFORM_COUPON_ID,COMBINE_MESSAGE,TRANSFORM_MESSAGE,SHOP_PARTS_DROPDOWN,defaultTransformTarget,transformPreviewEquipment,canAddToCombine,combinePreviewResult,STASH_ITEM_ID,STASH_MAX_TABS,STASH_MESSAGE,MYINFO_STATS,myInfoStatText,canShopGiftItem,canShopGiftEntry,canInventoryGiftItem} from './native-inventory-view.js';
import {equippedGear,roomGearRecord} from './sector-gear.js';
import {ROOM_PLAYER_CAMERA_SLOTS,NATIVE_PREVIEW_SLOTS,NATIVE_ROOM_CARD_VIEWPORT,createResultAwardCameraParams} from './native-preview-camera.js';
import {EQUIP_UI_SOUND,getGlobalNativeAudio} from './native-audio.js';
import {createUiText,wrapUiText} from './ui-text.js';
import {createMatchSocket,selectNewerClientState,selectTerminalMatchState} from './match-socket.js';
import {NET_PROTOCOL_VERSION} from './net-protocol.js';
import {encodePlayerLoadedPacket} from './sector-net.js';
import {createDebugMenuController} from './debug-menu.js';
import {createDebugItemBrowser} from './debug-items.js';
import {handleControlHelpKey,isControlHelpOpen,toggleControlHelp} from './control-help.js';
import {RoomPreviewEmotes} from './room-preview-emotes.js';
import {NATIVE_ROOM_SLOT_OVERLAYS,nativeConnectionQualityFrame,nativeRoomSlotBadges} from './room-slot-overlays.js';
import {fetchCachedJson,preloadImage,preloadImages,resolveAssetUrl,setAssetBaseUrl,setAssetCacheVersion,setBinaryMeshesEnabled} from './asset-cache.js';
import {createModClient} from './mod-client.js';

const game=document.getElementById('game');
game.addEventListener('contextmenu',event=>{
  event.preventDefault();
  if(contextMenu&&!contextMenu.contains(event.target)){contextMenu.remove();contextMenu=null;}
  const recMenu=document.getElementById('chat-recipient-menu');
  if(recMenu&&!recMenu.hidden&&!recMenu.contains(event.target)){
    recMenu.hidden=true;
    recMenu.parentElement?.querySelector?.('[aria-controls="chat-recipient-menu"]')?.setAttribute('aria-expanded','false');
  }
  for(const pop of game.querySelectorAll('.bitmap-select-popup:not([hidden])')){
    if(!pop.contains(event.target))pop.hidden=true;
  }
});
document.addEventListener('click',event=>{
  if(screen!=='lobby'||!selectedPlayerName||modal||busy)return;
  if(!shouldClearLobbyPlayerSelection(event.target))return;
  selectedPlayerName=null;
  updateLobby();
});
const shell=document.getElementById('game-shell');
const stage=document.getElementById('game-position');
const status=document.getElementById('connection-status');
const registerLink=document.getElementById('register-link');
const modFooterSlot=document.getElementById('mod-footer-slot');
const modOverlayRoot=document.getElementById('mod-overlay-root');
const fullscreenToggle=document.getElementById('fullscreen-toggle');
const modClient=createModClient({
  footerSlot:modFooterSlot,
  overlayRoot:modOverlayRoot,
  getNetConfig:()=>netConfig,
  getState:()=>state,
  getScreen:()=>screen,
  getSessionToken:()=>sessionToken,
  onGuestStarted:async result=>{
    if(result?.token){
      sessionToken=result.token;
      try{window.sessionStorage?.setItem('bots_session',result.token);}catch{}
      claimSessionTab(result.token);
    }
    state=result.state;
    if(state?.debugCheats)debugMenu.syncCheats(state.debugCheats);
    syncDebugMenu();
    renderWorld();
  },
  onGuestUpgraded:async result=>{
    state=result.state;
    if(state?.debugCheats)debugMenu.syncCheats(state.debugCheats);
    syncDebugMenu();
    syncFooterControls();
    if(screen==='lobby'&&state?.game?.ready)renderLobby();
    else if(screen==='channels')renderChannels();
    else if(screen==='world')renderWorld();
    else if(status)status.textContent=`${state.displayUsername??state.username} · account saved`;
  },
  onNotice:msg=>message(msg),
});
function syncFooterControls(){
  if(registerLink){
    registerLink.hidden=!(screen==='login'&&netConfig?.serverConfig?.registrationEnabled!==false);
  }
  modClient.sync();
}
if(fullscreenToggle){
  const canFullscreen=typeof document.documentElement?.requestFullscreen==='function'&&document.fullscreenEnabled!==false;
  if(!canFullscreen){
    fullscreenToggle.hidden=true;
  }else{
    const syncFullscreenLabel=()=>{
      fullscreenToggle.textContent=document.fullscreenElement?'전체 화면 종료':'전체 화면';
    };
    fullscreenToggle.addEventListener?.('click',()=>{
      const op=document.fullscreenElement?document.exitFullscreen?.():document.documentElement.requestFullscreen?.();
      op?.catch?.(()=>{});
    });
    document.addEventListener?.('fullscreenchange',()=>{syncFullscreenLabel();fit();});
    syncFullscreenLabel();
  }
}
const optionsManager=getGlobalOptionsManager();
const nativeAudio=getGlobalNativeAudio({optionsManager});
let manifest,mapCatalog,shopUi,state=null,screen='login',busy=false,mode=1,page=0,model=null,modal=null,roomPopup=null,modelGeneration=0,roomSignature='',sectorView=null;
let playerTab=0,selectedPlayerName=null,selectedGuildApplicant=null,selectedRoomSlot=-1,roomFocusModel=null,roomFocusedSlot=-1,contextMenu=null,tradeSelectedArmory=-1,tradeOfferSlots=[-1,-1,-1],tradeOfferGigas=0,tradeOfferBotstract=0,tradeChatCount=0;const handledSocialKeys=new Set();
const roomModels=new Set();
const resultAwardModels=new Set();
let roomPreviewHost=null,resultAwardPreviewHost=null;
const roomEmotes=new RoomPreviewEmotes();
let roomFocusRequest=0;
const canStartSector=(room,catalog)=>{
  if(!room||![0,1,2,3].includes(room.rule)||room.players.length<1||room.players.length>8||!room.players.every(p=>p.host||p.ready))return false;
  if(room.rule===0&&room.players.length<2)return false;
  if(room.rule===1||room.rule===3){
    if(room.players.length<2)return false;
    const team0=room.players.filter(p=>((p.position??0)&1)===0).length;
    const team1=room.players.length-team0;
    if(team0<1||team1<1||team0!==team1)return false;
  }
  if(room.rule===2)return catalog.planet.records.some(m=>m.wireId===room.map);
  const table=room.rule===3?catalog.base:catalog.battle;
  return room.map===0||table.records.some(m=>m.wireId===room.map);
};
const ROOM_RANK_MARKS=['mark_1st','mark_2nd','mark_3rd','mark_4th','mark_5th','mark_6th','mark_7th','mark_8th'];
let connectedRoomSlots=null,matchSocketOffline=false;
let netConfig={protocolVersion:NET_PROTOCOL_VERSION,authoritativeMatches:true,webrtcEnabled:true,iceServers:[]};
let pendingInviteRoom=(()=>{try{const n=Number(new URLSearchParams(globalThis.location?.search??'').get('room'));return Number.isInteger(n)&&n>0?n:null;}catch{return null;}})();
const pendingSectorPackets=[];
const matchSocket=createMatchSocket({
  openSocket:()=>{
    const url=new URL('/api/client/match-ws',location.href);
    url.protocol=url.protocol==='https:'?'wss:':'ws:';
    return sessionToken?new WebSocket(url,['bots-v1',`bots-session.${sessionToken}`]):new WebSocket(url);
  },
  onPacket:packet=>{
    const bytes=new Uint8Array(packet);
    if(sectorView)sectorView.applyMatchPacket(bytes);
    else if(screen==='sector')pendingSectorPackets.push(bytes);
  },
  onSignal:msg=>{
    sectorView?.handleNetSignal?.(msg);
  },
  onPatch:patch=>{
    if(!state?.game)return;
    const merged={
      ...state,
      game:{
        ...state.game,
        ...(patch.sessionId!==undefined?{sessionId:patch.sessionId}:{}),
        ...(patch.stateVersion!==undefined?{stateVersion:patch.stateVersion}:{}),
        ...(patch.room?{room:patch.room}:{}),
        ...(patch.sector!==undefined?{sector:patch.sector}:{}),
        ...(patch.messages?{messages:patch.messages}:{}),
      },
    };
    const next=selectNewerClientState(state,merged);
    if(next===state)return;
    if(screen==='sector'&&sectorView){
      sectorView.__onServerEvent(next,false);
    }else{
      state=next;
      syncServerBlockedUsers(state);
    }
  },
  onRecovery:message=>{
    if(message.run===state?.game?.sector?.run)sectorView?.applyMatchRecovery(message.slot,message.state);
  },
  onPresence:(slots,slotRttMs)=>{
    if(Array.isArray(slots)){
      const wasOffline=matchSocketOffline;
      connectedRoomSlots=slots;
      if(slotRttMs!==undefined)roomSlotRtts=slotRttMs;
      matchSocketOffline=false;
      sectorView?.updateConnectedSlots?.(slots);
      updateRoomSlotConnectionIcons(state?.game?.room);
      if(wasOffline&&screen==='sector')status.textContent='대전 서버에 재접속했습니다.';
    }else{
      connectedRoomSlots=null;
      roomSlotRtts=null;
      matchSocketOffline=true;
      sectorView?.updateConnectedSlots?.(null);
      updateRoomSlotConnectionIcons(state?.game?.room);
      if(screen==='sector')status.textContent='대전 서버 연결 복구 중…';
    }
  },
  onState:(next,welcome)=>{
    const resolved=welcome?next:selectNewerClientState(state,next);
    if(!welcome&&resolved===state)return;
    if(screen==='sector'&&sectorView){
      sectorView.__onServerEvent(resolved,welcome);
      return;
    }
    state=resolved;
    syncDebugMenu();
    if(screen==='room'){
      if(state.game?.sector)void renderSector();
      else if(state.game?.room)updateRoom();
      else{renderLobby();checkIncomingRoomEvents(state.game);}
    }else if(screen==='trade'){
      handleTradeStateUpdate(state.game);
    }else if(screen==='lobby')updateLobby();
  },
});
const $=(tag,attributes={})=>Object.assign(document.createElement(tag),attributes);
const source=p=>{const info=manifest?.images?.[p.toLowerCase()];if(!info)return null;const url=resolveAssetUrl(info.url);return url===info.url?info:{...info,url};};
const position=(node,rect)=>Object.assign(node.style,{left:rect[0]+'px',top:rect[1]+'px',width:(rect[2]-rect[0])+'px',height:(rect[3]-rect[1])+'px'});
function image(path,x=0,y=0,width,height,parent=game){const custom=parent===game&&screen!=='sector'&&x===0&&y===0&&width===800&&height===600?uiProfile.backgrounds?.[screen]:null;const info=source(custom??path);if(!info)return null;if(parent===game&&screen!=='sector'&&x===0&&y===0&&width===800&&height===600)shell.style.setProperty('--wide-bg',`url("${info.url}")`);const node=$('img',{src:info.url,alt:''});Object.assign(node.style,{position:'absolute',left:x+'px',top:y+'px',width:(width??info.width)+'px',height:(height??info.height)+'px'});if(custom)node.style.objectFit='contain';parent.append(node);return node;}
function label(value,x,y,color='#fff',parent=game){
  const output=createUiText({className:'label',color});
  output.draw(String(value??''),x,y);
  parent.append(output.root);
  return output.root;
}
function row(layout,section,name){return manifest.layouts[layout]?.sections[section]?.find(x=>x.name===name);}
function sprite(spec,callback,{disabled=false,staticFrame=null,parent=game,ariaLabel=spec?.name,unclipped=false}={}) {
  if(!spec?.texture&&!spec?.uiImage)return null;
  const asset=source(spec.texture??'');if(!asset&&!spec.uiImage)return null;
  const cols=spec.pieces?.[0]??1,rows=spec.pieces?.[1]??1;
  const button=$('button',{type:'button',className:'sprite',disabled});button.setAttribute('aria-label',ariaLabel);
  position(button,spec.rect);
  if(spec.uiImage){button.style.backgroundImage=`url("${spec.uiImage}")`;button.style.backgroundSize='contain';button.style.backgroundPosition='center';button.style.backgroundRepeat='no-repeat';if(callback&&staticFrame==null)button.onclick=()=>{if(!busy&&!button.disabled)callback();};parent.append(button);return button;}
  if(unclipped)button.style.overflow='visible';
  const frame=$('span');const naturalW=asset.width/cols,naturalH=asset.height/rows;const factor=spec.uiResize?Math.min((spec.rect[2]-spec.rect[0])/naturalW,(spec.rect[3]-spec.rect[1])/naturalH):1;const width=naturalW*factor,height=naturalH*factor;
  Object.assign(frame.style,{pointerEvents:'none',position:'absolute',left:((spec.draw?.[0]??spec.rect[0])-spec.rect[0])+'px',top:((spec.draw?.[1]??spec.rect[1])-spec.rect[1])+'px',width:width+'px',height:height+'px',backgroundImage:`url("${asset.url}")`,backgroundRepeat:'no-repeat',backgroundSize:(asset.width*factor)+'px '+(asset.height*factor)+'px'});
  if(staticFrame!=null){
    button.setAttribute('aria-disabled','true');
    button.style.cursor='default';
    frame.style.backgroundPosition=`${-(staticFrame%cols)*width}px ${-Math.floor(staticFrame/cols)*height}px`;
  }else{
    attachNativeButtonFrames(button,frame,{cols,rows,width,height});
    if(callback)button.addEventListener('click',()=>{if(!busy&&!button.disabled){nativeAudio.playUiSound('BIG_BUTTON_CLICK');callback();}});
  }
  button.append(frame);
  parent.append(button);return button;
}
let sessionToken = null;
try { sessionToken = window.sessionStorage?.getItem('bots_session'); } catch {}
const OVERLAPPING_LOGIN_TEXT = 'This account was signed in from another browser. You have been logged out.';
const OVERLAPPING_TAB_TEXT = 'This account was opened in another browser tab. You have been logged out.';
const clientTabId = Math.random().toString(36).slice(2) + Date.now().toString(36);
const sessionTabChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('bots-active-session') : null;
function claimSessionTab(token) {
  if (!token || !sessionTabChannel) return;
  try { sessionTabChannel.postMessage({ type: 'claim', token, tabId: clientTabId }); } catch {}
}
function forceReturnToLogin(reasonMessage = null) {
  sessionToken = null;
  try { window.sessionStorage?.removeItem('bots_session'); } catch {}
  try { matchSocket?.disconnect?.(); } catch {}
  state = null;
  renderLogin();
  if (reasonMessage) message(reasonMessage);
}
sessionTabChannel?.addEventListener('message', event => {
  const data = event?.data;
  if (data?.type === 'claim' && data.tabId !== clientTabId && data.token && data.token === sessionToken && screen !== 'login') {
    forceReturnToLogin(OVERLAPPING_TAB_TEXT);
  }
});
function field(spec,{type='text',value='',maxLength=21,label:name,onEnter,parent=game}={}){
  const input=$('input',{type,className:'game-input',value,maxLength,autocomplete:type==='password'?'current-password':'off',spellcheck:false});
  input.setAttribute('aria-label',name??spec.name);
  position(input,spec.rect);
  if(onEnter)input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229){event.preventDefault();onEnter();}});
  parent.append(input);
  attachNativeEditCaret(input,parent);
  return input;
}
function syncServerBlockedUsers(nextState){
  if(Array.isArray(nextState?.game?.blockedUsers)){
    optionsManager.setBlockedUsers(nextState.game.blockedUsers);
  }
}
async function handleServerBlockAdd(name){
  try{
    const next=await request('block-add',{name});
    state=next;
    syncServerBlockedUsers(next);
    return {ok:true};
  }catch(err){
    return {ok:false,error:err?.message??'Cannot find this BOT, check the name and try again.'};
  }
}
async function handleServerBlockDelete(name){
  try{
    const next=await request('block-delete',{name});
    state=next;
    syncServerBlockedUsers(next);
    return {ok:true};
  }catch(err){
    return {ok:false,error:err?.message??'You cannot delete this BOT at this time, try again later.'};
  }
}
async function request(action,input={}){
  const headers={'Content-Type':'application/json'};
  if(sessionToken)headers['x-bots-session']=sessionToken;
  const response=await fetch('/api/client/'+action,{method:'POST',headers,body:JSON.stringify(input)});
  const result=await response.json();
  if(!response.ok){
    if(response.status===401&&action!=='login'){
      forceReturnToLogin();
      throw Error(result.reason==='overlapping-login'?OVERLAPPING_LOGIN_TEXT:(result.error??'Please log in'));
    }
    const err=Error(result.error??'Server unavailable');
    if(result.code)err.code=result.code;
    if(result.feature)err.feature=result.feature;
    if(result.moduleId)err.moduleId=result.moduleId;
    throw err;
  }
  if(action==='login'&&result.token){
    sessionToken=result.token;
    try{window.sessionStorage?.setItem('bots_session',result.token);}catch{}
    claimSessionTab(result.token);
  }else if(action==='logout'){
    sessionToken=null;
    try{window.sessionStorage?.removeItem('bots_session');}catch{}
  }
  syncServerBlockedUsers(result);
  return result;
}
function text(id,fallback){return koProfileText(id,manifest.strings[String(id)]??fallback,uiProfile.strings?.[String(id)]);}
function messageText(parent,content){
  const box=$('div',{className:'modal-message',textContent:koDialogText(content)});
  parent.append(box);
}
function message(content){modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Game message');game.append(modal);image('data/ui/ui_910.tga',186,169,undefined,undefined,modal);messageText(modal,content);const spec=row('messagebox','Error Message Box Button','Ok');sprite(spec,()=>{modal?.remove();modal=null;},{parent:modal,ariaLabel:'OK'});}
// Native RenderStartWindow() (0x44c130, thunk 0x403a3f): black 800x600 screen with

// Native CLogin / CServerSelect "Logging In..." modal (0x514620 & 0x5299a1):
// ui_110 (275,135), 10-frame battery ui_111 (379,201), blinking ui_112 (350,239) when ms%1000>400.
function loading(){
  const root=$('div',{className:'ui-modal'});
  image('data/ui/ui_110.tga',275,135,undefined,undefined,root);
  const batteryInfo=source('data/ui/ui_111.tga');
  let batteryFrame=0,batteryEl=null;
  if(batteryInfo){
    const frameH=batteryInfo.height/10;
    batteryEl=$('div');
    Object.assign(batteryEl.style,{position:'absolute',left:'379px',top:'201px',width:batteryInfo.width+'px',height:frameH+'px',backgroundImage:`url("${batteryInfo.url}")`,backgroundRepeat:'no-repeat',backgroundPosition:'0px 0px'});
    root.append(batteryEl);
  }
  const labelEl=image('data/ui/ui_112.tga',350,239,undefined,undefined,root);
  const tick=()=>{
    if(batteryEl&&batteryInfo){
      batteryFrame=(batteryFrame+1)%10;
      batteryEl.style.backgroundPosition=`0px ${-batteryFrame*(batteryInfo.height/10)}px`;
    }
    if(labelEl)labelEl.style.visibility=(Date.now()%1000)>400?'visible':'hidden';
  };
  tick();
  const timer=setInterval(tick,80);
  const origRemove=root.remove.bind(root);
  root.remove=()=>{clearInterval(timer);origRemove();};
  game.append(root);
  return root;
}
async function action(operation){if(busy)return;busy=true;const wait=loading();try{await operation();}catch(error){if(!modClient.handleClientError(error))message(error.message);}finally{wait.remove();busy=false;syncDebugMenu?.();}}
function clear(next){if(pendingUiProfile&&rawUiManifest){uiProfile=pendingUiProfile;pendingUiProfile=null;manifest=applyUiOverrides(structuredClone(rawUiManifest),uiProfile);applyUiPresentation();}modelGeneration++;previewRequest++;contextMenu?.remove();contextMenu=null;if(next!==screen){lobbyChatFilter='all';if(['login','world','channels'].includes(next))whisperSession.reset();if(['room','sector','login','world','channels'].includes(next))selectedPlayerName=null;}if(next!=='shop')shopTryOn=null;if(next!=='trade'){tradeSelectedArmory=-1;tradeOfferSlots=[-1,-1,-1];tradeOfferGigas=0;tradeOfferBotstract=0;tradeChatCount=0;}if(next!=='myinfo'&&next!=='shop'){disposeInventoryPreview();stashOpen=false;transformTarget=0;shopPartsBot=0;}if(next!=='room'){roomFocusModel?.dispose?.();roomFocusModel=null;roomFocusedSlot=-1;if(next!=='sector')selectedRoomSlot=-1;}pendingSectorPackets.length=0;sectorView?.dispose();sectorView=null;disposeResultAwardModels();model?.dispose();model=null;for(const preview of roomModels)preview.dispose();roomModels.clear();if(next!=='room'){roomPreviewHost?.dispose?.();roomPreviewHost=null;}modal?.remove();modal=null;roomPopup?.remove();roomPopup=null;game.replaceChildren();screen=next;game.dataset.screen=next;queueMicrotask(()=>{fit();renderUiExtras();});const fps=document.getElementById('render-fps');if(fps)fps.hidden=next!=='sector';selectMusic();
  if(next!=='room')roomEmotes.reset();
  else roomFocusModel=null;
  const keepMatchSocket=['lobby','room','sector','trade'].includes(next)||next==='myinfo'||next==='shop';
  if(keepMatchSocket&&state?.game?.connected&&typeof WebSocket!=='undefined')matchSocket.connect();
  else if(!state?.game?.connected||!keepMatchSocket)matchSocket.disconnect();
  syncDebugMenu?.();
  syncFooterControls();
}
function applyUiPresentation(){game.style.setProperty('--game-font-size',(uiProfile.fontSize??11)+'px');if(uiProfile.serverName)document.title=uiProfile.serverName;}
async function pollUiProfile(){if(!rawUiManifest)return;try{const res=await fetch('/api/ui-profile',{cache:'no-store'});if(!res.ok)return;const next=validateUiProfile(await res.json(),rawUiManifest);if(JSON.stringify(next)===JSON.stringify(uiProfile))return;pendingUiProfile=next;if(!busy&&!modal&&screen!=='sector'){game.style.setProperty('--game-font-size',(next.fontSize??11)+'px');}}catch{}}
function renderUiExtras(){
 for(const node of game.querySelectorAll('.added-ui-element'))node.remove();
 const rule=state?.game?.room?.rule??state?.game?.sector?.rule;
 const map=state?.game?.sector?.map;
 const actions={fullscreen:()=>fullscreenToggle?.click(),options:()=>{if(screen==='lobby'||screen==='room')openOptionsDialog();},channels:()=>{if(state?.channels&&!state?.game?.connected)renderChannels();},lobby:()=>{if(state?.game?.ready&&!state.game.room)renderLobby();},shop:()=>{if(screen==='lobby'&&state?.game?.ready&&!state.game.room)void renderShop();},myinfo:()=>{if(screen==='lobby'&&state?.game?.ready&&!state.game.room)void renderMyInfo();}};
 for(const extra of uiProfile.extras??[]){if(extra.screen!==screen||extra.map&&extra.map!==rule+':'+map)continue;const clickable=extra.action!=='none'&&actions[extra.action];const node=$ (clickable?'button':'div',{className:'added-ui-element',textContent:extra.label??''});Object.assign(node.style,{position:'absolute',left:extra.x+'px',top:extra.y+'px',width:extra.w+'px',height:extra.h+'px'});const url=extra.image?.startsWith('data:')?extra.image:source(extra.image??'')?.url;if(url)node.style.backgroundImage=`url("${url}")`;if(clickable)node.onclick=actions[extra.action];else node.style.pointerEvents='none';game.append(node);}
}
function base(){const custom=uiProfile.backgrounds?.[screen];const bg=source(custom??'data/ads/adban_main.jpg');if(bg)shell.style.setProperty('--wide-bg',`url("${bg.url}")`);const node=image(custom??'data/ads/adban_main.jpg',0,0,800,600);if(custom&&node)node.style.objectFit='contain';}
function renderLogin(){playerTab=0;selectedPlayerName=null;clear('login');base();image('data/ui/ui_100.tga',0,0,800,600);image('data/ads/adban_login.tga',16,489,327,94);
  const build=manifest.native.login.buildText,[x,y]=build.position;
  for(const [dx,dy] of NATIVE_TEXT_METRICS.CARDINAL_OUTLINE_OFFSETS)label(build.text,x+dx,y+dy,'#000000').setAttribute('aria-hidden','true');
  label(build.text,x,y,'#ffff00');
  let user,password;
  const submit=()=>{if(!document.fullscreenElement&&document.fullscreenEnabled!==false)document.documentElement.requestFullscreen?.().catch(()=>{});if(!user.value.trim())return message(text(174,'Please enter your User ID.'));if(!password.value)return message(text(175,'Please enter your password.'));return action(async()=>{const result=await request('login',{username:user.value,password:password.value});password.value='';password.dispatchEvent(new Event('input'));if(!result.login?.ok){if(result.login?.status==='maintenance'&&result.login?.message)throw Error(result.login.message);const ids={'incorrect-password':161,'unknown-user':162,'banned':163,'already-logged-in':173};throw Error(text(ids[result.login?.status],`Login failed: ${result.login?.status??'unavailable'}`));}state=result.state;if(state?.debugCheats)debugMenu.syncCheats(state.debugCheats);syncDebugMenu();renderWorld();});};
  user=field(row('login','Main EditBox','ID'),{label:'User ID',onEnter:submit});password=field(row('login','Main EditBox','Password'),{type:'password',maxLength:32,label:'Password',onEnter:submit});
  sprite(row('login','Main Button','Connection'),submit,{ariaLabel:'Login'});sprite(row('login','Main Button','Exit'),()=>message('브라우저 탭을 닫으면 게임을 종료할 수 있습니다.'),{ariaLabel:'Exit game'});
  status.textContent=netConfig?.publicPlay?'온라인 · 아이디와 비밀번호 입력':'로그인';
  syncFooterControls();
  focusNativeEdit(user);
}
function renderWorld(){clear('world');base();image('data/ui/ui_130.tga',0,0,800,600);image('data/ui/ui_150.tga',282,124);sprite(row('mainserver','Main Button','Server1'),()=>renderChannels(),{ariaLabel:'Select server'});sprite(row('mainserver','Main Button','Exit'),logout,{ariaLabel:'Back to login'});status.textContent=`${state.displayUsername??state.username} · server selection`;}
function renderChannels(){clear('channels');base();image('data/ui/ui_130.tga',0,0,800,600);image('data/ui/ui_131.tga',180,10);
  for(const channel of state.channels??[]){const spec=row('serverselect','Main Button','Server'+(channel.slot+1));if(!spec)continue;
    const choice={...spec,draw:spec.rect.slice(0,2),pieces:[1,4],texture:'data/ui/ui_131a.tga'};
    // 0x526e56: percent = ftol(playerWord * 100 / 500). Above 100 the row is shut off.
    const percent=getNativeChannelPopulationPercent(channel.players);
    sprite(choice,()=>action(async()=>{state=await request('channel',{slot:channel.slot});page=0;playerTab=0;selectedPlayerName=null;if(state.game.character)await enterLobby();else renderCreate();}),{disabled:percent>100,ariaLabel:`Join ${channel.name}`});
    const cols=getNativeChannelColumns(spec.rect),pop=getNativeChannelPopulationState(percent);
    // ui_133 is 4×1 (0x526549 push 4, push 1). The piece is 12×12 at base+10,+7.
    const dot=nativeStrip('data/ui/ui_133.tga',cols.indicator[0],cols.indicator[1],4,1,pop.dotFrame);if(dot)dot.style.zIndex='4';
    label(channel.name,cols.name[0],cols.name[1]);label(String(channel.minLevel),cols.minLevel[0],cols.minLevel[1]);label(String(channel.maxLevel),cols.maxLevel[0],cols.maxLevel[1]);
    // ui_132 is 1×3 (0x5265a0). FUN_00527570 draws the chosen row into the bar rect.
    if(pop.barFrame>=0&&pop.barWidth>0){const info=source('data/ui/ui_132.tga');if(info){
      const [x,y,,barSpan]=cols.populationBar,frameH=info.height/3,bar=$('div',{className:'channel-population'});
      Object.assign(bar.style,{position:'absolute',zIndex:'4',pointerEvents:'none',left:x+'px',top:y+'px',width:pop.barWidth+'px',height:(barSpan+1)+'px',overflow:'hidden',backgroundImage:`url("${info.url}")`,backgroundRepeat:'no-repeat',backgroundPosition:`0px ${-pop.barFrame*frameH}px`});
      game.append(bar);
    }}
  }
  sprite(row('serverselect','Main Button','Exit'),renderWorld,{ariaLabel:'Back to servers'});status.textContent=`${state.displayUsername??state.username} · ${state.channels.length} channel${state.channels.length===1?'':'s'} available`;
}
async function enterLobby(nextMode=mode,nextPage=page){
  state=await request('lobby',{mode:nextMode,page:nextPage});
  renderLobby();
}
function returnToLobbyFast(){
  renderLobby();
  const gen=modelGeneration;
  if(state?.game?.connected){
    request('lobby',{mode,page}).then(next=>{
      if(screen==='lobby'&&generationMatches(gen)){state=next;updateLobby();}
    }).catch(()=>{});
  }
}
function generationMatches(gen){return gen===modelGeneration;}
async function renderCreate(){clear('create');base();image('data/ui/ui_130.tga',0,0,800,600);image('data/ui/ui_120.tga',142,92);
  let selected=1;let name;const section='Sub Button ( Create Character Popup Window )';
  const description=createUiText({className:'create-bot-description',color:'#000000',lineHeight:15});
  const [descX,descY,descRight]=NATIVE_CREATE_BOT_DESCRIPTION.rect;
  description.root.setAttribute('aria-live','polite');
  game.append(description.root);
  const choose=async type=>{
    selected=type;
    description.draw(text(NATIVE_CREATE_BOT_DESCRIPTION.stringIds[type-1],''),descX,descY,descRight-descX-10);
    await showBot(['hs','az','gr'][type-1]);
  };
  for(const [index,key]of ['Hypersuit','Azonas','Geren'].entries())sprite(row('serverselect',section,key),()=>choose(index+1),{ariaLabel:koText(NATIVE_LOBBY_BOT_TYPES[index+1].name)});
  const submit=()=>{
    const check=validateNativeName(name.value);
    if(!check.valid){
      if(check.errorCode===NATIVE_NAME_RULES.ERROR_CODE_TOO_SHORT){
        return message(text(191,'Invalid BOT name.  The name must be at least 4 characters long.'));
      }
      return message(text(192,'Invalid BOT name.  The name can only contain letters and numbers.'));
    }
    return quiet(async()=>{state=await request('character',{name:name.value,type:selected});await enterLobby();});
  };
  name=field(row('serverselect','Sub EditBox ( Create Character Popup Window )','Name'),{maxLength:14,label:'Character name',onEnter:submit});
  name.style.color='#000';
  const applyFilter=()=>{
    const filtered=filterNativeNameInput(name.value);
    if(filtered!==name.value){name.value=filtered;name.dispatchEvent(new Event('input'));}
  };
  name.addEventListener('input',e=>{if(!e?.isComposing)applyFilter();});
  name.addEventListener('compositionend',applyFilter);
  sprite(row('serverselect',section,'Create'),submit,{ariaLabel:'Create character'});sprite(row('serverselect',section,'Cancel'),renderChannels,{ariaLabel:'Cancel character creation'});
  status.textContent=`${state.displayUsername??state.username} · create an original starter bot`;
  // The CREATE viewport (300,180,331×221) covers the Name edit (417,370,586,386).
  // Native D3D draws inside that rect and the EditBox still takes the click.
  // Focus on entry, including the path back from delete-bot, and again after
  // the preview canvas is appended. Starter switches do not steal it.
  name.focus();
  await choose(1);
  if(screen==='create'&&name.isConnected)name.focus();
}
let previewQueue=Promise.resolve(),previewRequest=0;
function showBot(stem){const request=++previewRequest;const task=previewQueue.then(()=>request===previewRequest&&screen==='create'?showBotNow(stem):undefined);previewQueue=task.catch(()=>{});return task;}
async function showBotNow(stem){const generation=++modelGeneration;if(model&&model.renderer?.domElement?.isConnected){try{await model.update({stem});return;}catch{}}model?.dispose();model=null;const mount=$('div',{className:'character-stage'});game.append(mount);try{const {showCharacter,prewarmCharacterAssets}=await import('./client-model.js');void prewarmCharacterAssets(['hs','az','gr'].filter(s=>s!==stem));if(screen!=='create'||generation!==modelGeneration){mount.remove();return;}const next=await showCharacter(mount,stem);if(screen!=='create'||generation!==modelGeneration)next.dispose();else model=next;}catch{mount.remove();status.textContent='캐릭터 미리보기를 불러오지 못했습니다.';}}
function nativeStrip(path,x,y,columns,rows,frame,parent=game){const info=source(path);if(!info)return null;const node=$('div');Object.assign(node.style,{position:'absolute',left:x+'px',top:y+'px',width:info.width/columns+'px',height:info.height/rows+'px',backgroundImage:`url("${info.url}")`,backgroundPosition:`${-(frame%columns)*info.width/columns}px ${-Math.floor(frame/columns)*info.height/rows}px`});parent.append(node);return node;}
// H1/H2 panels. CMyInfo/CShop/CInventory art and rects (REA1812-1839):
// ui_700/ui_400 frames, ui_713/ui_412/ui_416 tab strips, ui_myinfo_tooltip_*,
// slot_*.dds item icons (item.bin byte 134) and the slot-10 3D preview, whose
// parts follow 422950/4a2350 and are rebuilt after every equip/unequip.
let itemCatalog=null,rawItemCatalog=null,itemCatalogConfigKey=null,shopTab=2,shopSub=1,shopPageIndex=0,selectedCell=-1,inventoryTab=0,specialSub=0;
let itemCatalogPromise=null;
function openMyInfoPanel(){
  inventoryTab=0;specialSub=0;stashOpen=false;stashCell=-1;equippedPick=[-1,-1,-1];selectedCell=-1;resetCombine();resetTransform();
  return renderMyInfo();
}
function openShopPanel(){
  inventoryTab=0;specialSub=0;stashOpen=false;stashCell=-1;equippedPick=[-1,-1,-1];selectedCell=-1;resetCombine();resetTransform();
  shopTab=2;shopSub=1;shopPageIndex=0;shopTryOn=null;shopPartsBot=state.game?.character?.type??1;
  return renderShop();
}
// CInventory equipped selection: parts +0x3f10, gear +0x3f18, pack +0x3f20.
// -1 means RequestRemove* sends nothing. The slot click stores the index.
let equippedPick=[-1,-1,-1];
const INVENTORY_MESSAGE_NO_SELECTION=0x9c;
function catalogMultiplierKey(cfg=netConfig?.serverConfig){
  return `${cfg?.shopGigasPriceMultiplier??1}|${cfg?.shopCoinPriceMultiplier??1}|${cfg?.shopSellPriceMultiplier??1}|${JSON.stringify(cfg?.shopOverrides??{})}|${JSON.stringify(cfg?.shopBulkRules??[])}`;
}
function itemMatchesBulkRuleClient(item,rule){
  const f=rule?.filter??{};
  const lv=Number(item?.level??0);
  if(f.minLevel!==undefined&&lv<f.minLevel)return false;
  if(f.maxLevel!==undefined&&lv>f.maxLevel)return false;
  if(f.bot!==undefined&&Number(item?.bot??0)!==f.bot)return false;
  if(f.part!==undefined&&Number(item?.part??0)!==f.part)return false;
  if(f.priceType==='gigas'&&!(Number(item?.buyGigas??0)>0))return false;
  if(f.priceType==='coins'&&!(Number(item?.buyCoins??0)>0))return false;
  return true;
}
function scaleCatalogForServerConfig(data){
  const cfg=netConfig?.serverConfig;
  const gMult=cfg?.shopGigasPriceMultiplier??1;
  const cMult=cfg?.shopCoinPriceMultiplier??1;
  const sMult=cfg?.shopSellPriceMultiplier??1;
  const overrides=cfg?.shopOverrides??{};
  const bulkRules=Array.isArray(cfg?.shopBulkRules)?cfg.shopBulkRules:[];
  const hasOverrides=Object.keys(overrides).length>0||bulkRules.length>0;
  if(gMult===1&&cMult===1&&sMult===1&&!hasOverrides)return {data,items:indexItems(data)};
  const hiddenIds=new Set();
  const scaledItems=(data?.items??[]).map(item=>{
    const ov=overrides[String(item.id)];
    let igMult=gMult,icMult=cMult,isMult=sMult,bulkBuyable;
    for(const rule of bulkRules){
      if(!itemMatchesBulkRuleClient(item,rule))continue;
      if(rule.gigasPriceMultiplier!==undefined)igMult*=rule.gigasPriceMultiplier;
      if(rule.coinPriceMultiplier!==undefined)icMult*=rule.coinPriceMultiplier;
      if(rule.sellPriceMultiplier!==undefined)isMult*=rule.sellPriceMultiplier;
      if(rule.buyable!==undefined)bulkBuyable=rule.buyable;
    }
    const buyableOverride=ov?.buyable!==undefined?ov.buyable:bulkBuyable;
    if(buyableOverride===false)hiddenIds.add(item.id);
    return {
      ...item,
      buyGigas:ov?.buyGigas!==undefined?ov.buyGigas:(item.buyGigas?Math.max(0,Math.round(item.buyGigas*igMult)):item.buyGigas),
      buyCoins:ov?.buyCoins!==undefined?ov.buyCoins:(item.buyCoins?Math.max(0,Math.round(item.buyCoins*icMult)):item.buyCoins),
      sellGigas:ov?.sellGigas!==undefined?ov.sellGigas:(item.sellGigas?Math.max(0,Math.round(item.sellGigas*isMult)):item.sellGigas),
      level:ov?.level!==undefined?ov.level:item.level,
      ...(ov?.stats?{stats:{...(item.stats??{}),...ov.stats}}:{}),
      ...(buyableOverride!==undefined?{buyableOverride}:{}),
    };
  });
  const scaledShop=hiddenIds.size&&Array.isArray(data?.shop?.entries)?{
    ...data.shop,
    entries:data.shop.entries
      .map(entry=>({...entry,itemIds:(entry.itemIds??[]).filter(id=>!hiddenIds.has(id))}))
      .filter(entry=>(entry.itemIds?.length??0)>0),
  }:data?.shop;
  const scaled={
    ...data,
    items:scaledItems,
    ...(scaledShop!==data?.shop?{shop:scaledShop}:{}),
  };
  return {data:scaled,items:indexItems(scaled)};
}
function refreshCatalogScaling(){
  const key=catalogMultiplierKey();
  if(!rawItemCatalog||itemCatalogConfigKey===key)return itemCatalog;
  itemCatalogConfigKey=key;
  return itemCatalog=scaleCatalogForServerConfig(rawItemCatalog);
}
async function catalog(){
  const key=catalogMultiplierKey();
  if(itemCatalog&&itemCatalogConfigKey===key)return itemCatalog;
  if(rawItemCatalog)return refreshCatalogScaling();
  return itemCatalogPromise??=fetchCachedJson('/assets/ui/items.json',{pin:true})
    .then(data=>{rawItemCatalog=localizeItemCatalogue(data);itemCatalogConfigKey=catalogMultiplierKey();return itemCatalog=scaleCatalogForServerConfig(rawItemCatalog);})
    .finally(()=>{itemCatalogPromise=null;});
}
function loadShopUi(){
  return shopUi?Promise.resolve(shopUi):fetchCachedJson('/assets/ui/sector-ui.json',{pin:true}).then(ui=>{shopUi=ui;return ui;});
}
function itemIconNode(item,rect,parent=game){return atlasIconNode(itemIcon(item),rect,parent);}
function atlasIconNode(icon,rect,parent){const info=icon&&source(icon.atlas);if(!info)return null;const w=rect[2]-rect[0],h=rect[3]-rect[1],scale=Math.min(w,h)/icon.size;const node=$('div',{className:'item-icon'});Object.assign(node.style,{position:'absolute',left:rect[0]+(w-icon.size*scale)/2+'px',top:rect[1]+(h-icon.size*scale)/2+'px',width:icon.size*scale+'px',height:icon.size*scale+'px',backgroundImage:`url("${info.url}")`,backgroundSize:`${info.width*scale}px ${info.height*scale}px`,backgroundPosition:`${-icon.x*scale}px ${-icon.y*scale}px`,pointerEvents:'none'});parent.append(node);return node;}
function selectFrame(button){
  const info=source('data/ui/ui_721.tga');
  if(!info)return;
  const img=$('img',{src:info.url,alt:'',className:'slot-select-frame'});
  button.append(img);
}
function itemSlotNode(item,rect,parent=game,meta=null){
  const icon=itemIconNode(item,rect,parent);
  const badge=slotUpgradeBadge(item);
  if(badge){
    const tag=createUiText({className:'slot-upgrade-badge',color:SHOP_CELL_MARKER.color,align:'right'});
    tag.draw(badge,rect[0]+58,rect[1]+6);
    parent.append(tag.root);
  }
  const dur=koOwnedTerm(meta,item);
  if(dur){
    const bar=image('data/ui/ui_722.tga',rect[0],rect[1]+43,60,15,parent);
    if(bar){bar.className='slot-dur-bar';bar.style.pointerEvents='none';}
    const labelNode=$('div',{className:'slot-term-v9'});
    const span=$('span',{textContent:dur});labelNode.append(span);
    position(labelNode,[rect[0],rect[1]+43,rect[0]+60,rect[1]+58]);
    parent.append(labelNode);
  }
  return icon;
}
function hitArea(rect,label,onClick,current=false){const b=$('button',{type:'button',className:'sprite'});b.setAttribute('aria-label',label);b.setAttribute('aria-current',current?'page':'false');position(b,rect);b.onclick=()=>{nativeAudio.playUiSound('SMALL_BUTTON_CLICK');onClick();};game.append(b);return b;}
// Native text draw (401c6c): left x (or centred on x like CMyInfo 519900), top y.
function nativeText(value,x,y,{color='#80ffff',center=false,align,parent=game}={}){
  const output=createUiText({className:'native-text',color,align:align??(center?'center':'left')});
  output.draw(String(value??''),x,y);
  parent.append(output.root);
  return output.root;
}
// 53706c takes the tooltip width and row pitch from the first ui_723 strip.
function itemHover(node,item,baseItem=null,meta=null){
  if(!node||!item)return node;
  const sections=(baseItem?[baseItem,item]:[item]).flatMap((entry,i)=>{
    const lines=itemTooltipSections(entry),term=entry===item&&meta?koOwnedTerm(meta,entry):koShopTerm(entry);
    const durationIndex=lines.findIndex(line=>line.text.startsWith('Duration:'));
    const termLine={text:(entry===item&&meta?'남은 사용량: ':'기간: ')+term,color:'#ffc600'};
    if(term){if(durationIndex>=0)lines[durationIndex]=termLine;else {const at=lines.findIndex((line,index)=>index>1&&line.blank);lines.splice(at<0?lines.length:at,0,termLine);}}
    else if(durationIndex>=0)lines.splice(durationIndex,1);
    return [...(i?[{text:'',blank:true}]:[]),...lines];
  }).map(line=>({...line,text:koText(koItemDescription(koItemName(line.text)))}));if(!sections.length)return node;
  let tip=null;
  const place=e=>{
    if(!tip)return;
    const box=game.getBoundingClientRect(),s=box.width/800||1;
    const [tx,ty]=itemTooltipPosition((e.clientX-box.left)/s,(e.clientY-box.top)/(box.height/600||1),tip.offsetWidth||180,tip.offsetHeight||80);
    tip.style.left=tx+'px';tip.style.top=ty+'px';
  };
  node.addEventListener('mouseenter',e=>{
    tip?.remove();
    tip=$('div',{className:'item-tip'});
    const top='data/ui/ui_723a.tga',middle='data/ui/ui_723b.tga',bottom='data/ui/ui_723c.tga';
    const {width,height:pitch}=source(top);
    const measure=document.createElement('canvas').getContext('2d');
    measure.font='11px "Malgun Gothic", Arial, sans-serif';
    const rows=sections.flatMap(section=>{
      if(section.blank)return [null];
      // 537fd2 draws colored rows at +10 and 5380b1 draws description rows at +4.
      const left=section.color==='#ffffff'?4:10;
      const maxWidth=section.color==='#ffffff'?width-20:width-2*left;
      return wrapUiText(section.text,maxWidth,value=>measure.measureText(value).width)
        .map(value=>({value,left,color:section.color}));
    });
    tip.style.width=width+'px';tip.style.height=((rows.length+2)*pitch)+'px';
    image(top,0,0,undefined,undefined,tip);
    rows.forEach((line,index)=>{
      const y=(index+1)*pitch;
      image(middle,0,y,undefined,undefined,tip);
      if(line){const node=label(line.value,line.left,y,line.color,tip);if(node?.style){node.style.fontSize='11px';node.style.lineHeight=pitch+'px';}}
    });
    image(bottom,0,(rows.length+1)*pitch,undefined,undefined,tip);
    game.append(tip);
    place(e);
  });
  node.addEventListener('mousemove',place);
  const hideTip=()=>{tip?.remove();tip=null;};
  node.addEventListener('mouseleave',hideTip);
  node.addEventListener('pointerdown',hideTip);
  node.addEventListener('click',hideTip);
  return node;
}
// Quiet navigation for post-login menus, rooms, and modals: no blocking ui_110 ("Logging In...") box.
function quiet(operation){if(busy)return;busy=true;return Promise.resolve().then(operation).catch(error=>{if(!modClient.handleClientError(error))message(error.message);}).finally(()=>{busy=false;syncDebugMenu?.();});}
// The supplied 512B handler is the only source of the inventory list and the
// 372F coin balance, so it is requested once per session, not per panel switch.
let ensureInventoryPromise=null;
async function ensureInventory(){
  if(state?.game?.inventory&&state?.game?.coins!=null)return;
  if(!ensureInventoryPromise){
    ensureInventoryPromise=request('inventory-open-shop').then(next=>{state=next;return next;}).finally(()=>{ensureInventoryPromise=null;});
  }
  await ensureInventoryPromise;
}
// Persistent CInventory preview (4f4c80 -> 4a9a50(3)): one WebGL canvas kept
// across MyInfo <-> Shop and tab switches; equipment changes swap meshes only.
let invPreview=null,shopTryOn=null,stashOpen=false,stashTab=0,stashCell=-1,mixSlots=[-1,-1,-1],mixPick=-1,transformTarget=0,shopPartsBot=0,roomMapSeq=0;
const resetCombine=()=>{mixSlots=[-1,-1,-1];mixPick=-1;};
const resetTransform=()=>{transformTarget=0;};
function activeTransformTarget(){
  const c=state.game?.character??{};
  if(stashOpen||inventoryTab!==3||specialSub!==1)return 0;
  if(!(state.game?.inventory??[]).includes(TRANSFORM_COUPON_ID))return 0;
  return transformTarget&&transformTarget!==(c.type??1)?transformTarget:defaultTransformTarget(c.type??1);
}
function previewEquipment(){
  const c=state.game?.character??{},eq=state.game?.equipment??c.equipment;
  const nextBot=activeTransformTarget();
  if(nextBot)return transformPreviewEquipment(eq,nextBot,itemCatalog?.items);
  if(screen==='shop'&&shopTryOn)return shopTryOn;
  return eq;
}
function inventoryPreviewVisible(){return !stashOpen&&(inventoryTab<3||Boolean(activeTransformTarget()));}
function mountInventoryPreview(){
  const visible=inventoryPreviewVisible(),slot=activeTransformTarget()?10:INVENTORY_PREVIEW_SLOT;
  const r=NATIVE_PREVIEW_SLOTS[slot].rect;
  if(!invPreview){const mount=$('div',{className:'inventory-bot'});position(mount,[r.left,r.top,r.right+1,r.bottom+1]);invPreview={mount,model:null,key:'',loading:null};}
  else position(invPreview.mount,[r.left,r.top,r.right+1,r.bottom+1]);
  invPreview.mount.hidden=!visible;
  game.append(invPreview.mount);
  if(visible)void refreshInventoryPreview();
}
async function refreshInventoryPreview(){
  const p=invPreview;if(!p)return;
  if(!inventoryPreviewVisible()){p.mount.hidden=true;return;}
  p.mount.hidden=false;
  const c=state.game?.character??{},eq=previewEquipment(),targetBot=activeTransformTarget(),botType=targetBot||(c.type??1),stem=['hs','az','gr'][botType-1]??'hs';
  const slot=targetBot?10:INVENTORY_PREVIEW_SLOT,r=NATIVE_PREVIEW_SLOTS[slot].rect,width=r.right-r.left+1,height=r.bottom-r.top+1;
  position(p.mount,[r.left,r.top,r.right+1,r.bottom+1]);
  const options={stem,slot,width,height,equipment:previewParts(eq,botType),gear:equippedGear(eq),
    partMaterialModes:previewPartMaterialModes(eq,itemCatalog?.items)};
  const key=JSON.stringify(options);
  if(key===p.key)return;p.key=key;
  try{
    if(p.model){await p.model.update(options);return;}
    if(p.loading)return;
    p.loading=import('./client-model.js').then(({showCharacter})=>showCharacter(p.mount,stem,{...options,angle:INVENTORY_PREVIEW_ANGLE}));
    const next=await p.loading;p.loading=null;
    if(invPreview!==p){next.dispose();return;}
    p.model=next;if(p.key!==key){p.key='';await refreshInventoryPreview();}
  }catch{p.key='';p.loading=null;}
}
function disposeInventoryPreview(){invPreview?.model?.dispose();invPreview?.mount.remove();invPreview=null;}
// OverParts/OverAcce Slot1 (ui_inventory.sct) draw the equipped coin head and
// mini-bot coin over slot 0; BotClass.deequip(0) removes the coin item first.
const COIN_OVERLAY={parts:'headCoin',gear:'minibotCoin'};
function confirmTransform(targetType,rerender){
  const botLabel=text(329+targetType,['Patch','Surge','Ram'][targetType-1]??'');
  modal?.remove();
  const panel=$('div',{className:'ui-modal'});
  modal=panel;game.append(panel);
  panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Confirm transformation');
  image('data/ui/ui_910.tga',186,169,undefined,undefined,panel);
  messageText(panel,text(TRANSFORM_MESSAGE.CONFIRM).replace('%s',botLabel));
  const close=()=>{panel.remove();modal=null;},spec=name=>row('myinfo','Sub Button - QuestionBox',name);
  sprite(spec('Ok'),()=>{
    close();
    quiet(async()=>{
      state=await request('inventory-transform',{targetType});
      shopTryOn=null;resetTransform();selectedCell=-1;
      await rerender();
      message(text(TRANSFORM_MESSAGE.SUCCESS));
    });
  },{parent:panel,ariaLabel:'Confirm bot transformation'});
  sprite(spec('Cancel'),close,{parent:panel,ariaLabel:'Cancel bot transformation'});
}
function selectInventoryButton(button,selector){
  for(const other of game.querySelectorAll(selector+'.selected')){
    other.classList.remove('selected');other.querySelector('.slot-select-frame')?.remove();
  }
  button.classList.add('selected');selectFrame(button);
}
// Right-hand CInventory panel shared by MyInfo and Shop.
function inventoryPanel(cat,rerender){
  const inv=manifest.layouts.inventory.sections,eq=state.game?.equipment??null,button=name=>inv['Main Button'].find(x=>x.name===name);
  const list=state.game?.inventory??[],invMeta=state.game?.inventoryMeta??[],eqMeta=state.game?.equipmentMeta??null,currentBot=state.game?.character?.type??1;
  const equipSlot=(index,id)=>{
    if(!id||state.game?.inventory?.[index]!==id)return;
    const item=cat.items.get(id),lvCheck=equipLevelCheck(item,state.game?.character?.level??1);
    if(!lvCheck.ok)return message(text(lvCheck.message,'아이템 장착에 필요한 레벨이 부족합니다.'));
    return quiet(async()=>{
      state=await request('inventory-equip',{index,expectedItemId:id});
      const sound=EQUIP_UI_SOUND[state.equippedFamily];if(sound)void nativeAudio.playUiSound(sound);
      shopTryOn=null;selectedCell=-1;await rerender();
    });
  };
  const unequipSlot=(family,slot,id,tab)=>quiet(async()=>{
    state=await request('inventory-unequip',{family,slot,expectedItemId:id});
    shopTryOn=null;equippedPick[tab]=-1;await rerender();
  });
  const combineActive=!stashOpen&&inventoryTab===3&&specialSub===0&&list.includes(COMBINATION_COUPON_ID);
  const transformActive=!stashOpen&&inventoryTab===3&&specialSub===1&&list.includes(TRANSFORM_COUPON_ID);
  if(!combineActive)resetCombine();
  if(!transformActive)resetTransform();
  else if(!transformTarget||transformTarget===currentBot)transformTarget=defaultTransformTarget(currentBot);
  mountInventoryPreview();
  if(stashOpen)stashPanel(cat,rerender);
  else{
    if(inventoryTab<3){const p=NATIVE_PANEL.inventoryPanels;image(p.textures[inventoryTab],p.x,p.y);}
    else{const subState=resolveSpecialSubTabState({inventoryTab,specialSub,stashOpen,inventory:list});
      image(subState.panelTexture,NATIVE_PANEL.inventoryPanels.x,NATIVE_PANEL.inventoryPanels.y);const s=NATIVE_PANEL.specialSubTabs;nativeStrip(s.texture,s.x,s.y,s.columns,s.rows,subState.index);
      inv['Sub Tab - Special'].forEach((spec,i)=>hitArea(spec.rect,`Special tab ${i+1} (${NATIVE_SPECIAL_SUBTABS[i]?.label??''})`,()=>{nativeAudio.playUiSound('SMALL_BUTTON_CLICK');resetCombine();resetTransform();specialSub=i;rerender();},specialSub===i));}
    const t=NATIVE_PANEL.inventoryTabs;nativeStrip(t.texture,t.x,t.y,t.columns,t.rows,inventoryTab);
    inv['Tab Button'].forEach((spec,i)=>hitArea(spec.rect,['Parts','Gear','Packs','Special'][i]+' tab',()=>{nativeAudio.playUiSound('SMALL_BUTTON_CLICK');resetCombine();resetTransform();inventoryTab=i;rerender();},inventoryTab===i));
    if(inventoryTab<3){
      const group=INVENTORY_TAB_GROUP[inventoryTab],slots=Object.entries(eq?.[group]??{});
      inv[INVENTORY_TAB_SLOTS[inventoryTab]].forEach((spec,i)=>{const [slot,baseId]=slots[i]??[];if(!slot)return;
        const coin=i===0&&COIN_OVERLAY[group]?eq?.coin?.[COIN_OVERLAY[group]]??0:0,id=coin||baseId,item=cat.items.get(id),baseItem=coin&&baseId?cat.items.get(baseId):null;
        const slotMeta=coin?(eqMeta?.coin?.[COIN_OVERLAY[group]]??null):(eqMeta?.[group]?.[slot]??null);
        if(id)itemSlotNode(item,spec.rect,game,slotMeta);
        const selected=Boolean(id&&equippedPick[inventoryTab]===i);
        const b=$('button',{type:'button',className:'equipped-slot'+(selected?' selected':''),disabled:!id});b.setAttribute('aria-label',`${coin?COIN_OVERLAY[group]:slot}${id?': '+(item?.name??id):' (empty)'}`);position(b,spec.rect);
        if(selected)selectFrame(b);
        if(id)itemHover(b,item,baseItem,slotMeta);
        const tab=inventoryTab;
        bindOwnedSlot(b,()=>{if(!id)return;equippedPick[tab]=i;selectInventoryButton(b,'.equipped-slot');},()=>{if(id&&inventoryTab===tab)unequipSlot(group,i,id,tab);});
        game.append(b);});
      // ui_inventory.sct: AttachRemove on Parts, PackRemove on Gear and Pack.
      // MyInfo uses [563,307,633,328]; CShop::Init (52bcc3..52bd8d) moves both
      // to [609,307,679,329]. Hidden on Special and while stash is open (4fd8c0).
      // FUN_004fa480 / 4fa5a0 / 4fa6c0 show message 0x9f when slot === -1.
      const baseRemoveSpec=button(inventoryTab===0?'AttachRemove':'PackRemove');
      const removeRect=screen==='shop'?SHOP_REMOVE_RECT:MYINFO_REMOVE_RECT;
      const removeSpec={...baseRemoveSpec,rect:removeRect,draw:[removeRect[0],removeRect[1]]};
      sprite(removeSpec,()=>{const tab=inventoryTab,slot=equippedPick[tab];if(slot<0)return message(text(INVENTORY_MESSAGE_NO_REMOVE_SELECTION,'제거할 아이템을 선택해 주세요.'));const family=INVENTORY_TAB_GROUP[tab],id=(slot===0&&COIN_OVERLAY[family]?eq?.coin?.[COIN_OVERLAY[family]]:0)||Object.values(eq?.[family]??{})[slot];if(id)unequipSlot(family,slot,id,tab);},{ariaLabel:'Remove',unclipped:true});
    }else if(combineActive){
      inv['MixBox Slot'].forEach((spec,m)=>{const slotIndex=mixSlots[m],id=slotIndex>=0?(list[slotIndex]??0):0,item=cat.items.get(id),slotMeta=slotIndex>=0?(invMeta[slotIndex]??null):null;
        if(id)itemSlotNode(item,spec.rect,game,slotMeta);
        const selected=Boolean(id&&mixPick===m);
        const box=$('button',{type:'button',className:'inventory-cell'+(selected?' selected':''),disabled:!id});box.setAttribute('aria-label',`Combine slot ${m+1}${id?': '+(item?.name??id):''}`);position(box,spec.rect);if(selected)selectFrame(box);if(id)itemHover(box,item);box.onclick=()=>{if(!id)return;mixPick=m;rerender();};game.append(box);});
      sprite(button('AddItem'),()=>{const slot=selectedCell,id=slot>=0&&!mixSlots.includes(slot)?(list[slot]??0):0,candidate=id?cat.items.get(id):null;
        const check=canAddToCombine(candidate);if(!check.ok)return message(text(check.message));
        const free=mixSlots.indexOf(-1);if(free<0)return;
        mixSlots[free]=slot;selectedCell=-1;rerender();},{ariaLabel:'Add item to combine'});
      sprite(button('MinusItem'),()=>{if(mixPick<0||mixSlots[mixPick]<0)return message(text(COMBINE_MESSAGE.SELECT_ITEM));
        mixSlots[mixPick]=-1;mixPick=-1;rerender();},{ariaLabel:'Remove item from combine'});
      sprite(button('Ok'),()=>{const couponSlot=list.indexOf(COMBINATION_COUPON_ID);
        const check=combinePreviewResult(cat.items,list,couponSlot,mixSlots);if(!check.ok)return message(text(check.message));
        const slots=[...mixSlots];
        quiet(async()=>{state=await request('inventory-combine',{couponSlot,slots});void nativeAudio.playUiSound('SUCCESS_UPGRADE');resetCombine();selectedCell=-1;await rerender();
          const upgraded=cat.items.get(state.game?.inventory?.[couponSlot]??0)??check.targetItem;
          message(text(COMBINE_MESSAGE.SUCCESS).replace('%s',upgraded?.name??''));});},{ariaLabel:'Combine items'});
      sprite(button('Cancel'),()=>{resetCombine();rerender();},{ariaLabel:'Cancel combine'});
    }else if(transformActive){
      for(const [idx,btnName] of ['Hypersuit','Azonas','Geren'].entries()){
        const botId=idx+1,spec=inv['TransCharacter Button']?.find(x=>x.name===btnName);
        if(!spec)continue;
        const btn=sprite(spec,()=>{transformTarget=botId;rerender();},{disabled:botId===currentBot,ariaLabel:`Transform to ${text(329+botId)}`});
        if(btn&&botId===transformTarget)btn.setAttribute('aria-pressed','true');
      }
      const okSpec=inv['TransCharacter Button']?.find(x=>x.name==='TransOK');
      if(okSpec)sprite(okSpec,()=>confirmTransform(transformTarget,rerender),{ariaLabel:'Transform OK'});
    }
  }
  inv['Armory Slot'].slice(0,INVENTORY_PAGE_CELLS).forEach((spec,i)=>{const staged=combineActive&&mixSlots.includes(i),id=staged?0:(list[i]??0),item=cat.items.get(id),slotMeta=id?(invMeta[i]??null):null;
    if(selectedCell===i&&!id)selectedCell=-1;
    if(id)itemSlotNode(item,spec.rect,game,slotMeta);
    const selected=Boolean(id&&i===selectedCell);
    const cell=$('button',{type:'button',className:'inventory-cell owned-inventory-cell'+(selected?' selected':''),disabled:!id});
    cell.setAttribute('aria-label',`보유 아이템 ${i+1}${id?': '+(item?.name??id):''}`);
    position(cell,spec.rect);if(selected)selectFrame(cell);if(id)itemHover(cell,item,null,slotMeta);
    bindOwnedSlot(cell,()=>{if(!id)return;selectedCell=i;selectInventoryButton(cell,'.owned-inventory-cell');},!stashOpen&&!combineActive&&!transformActive?()=>equipSlot(i,id):null);
    game.append(cell);});
  sprite(button('Wear'),()=>{
    if(selectedCell<0)return message(text(INVENTORY_MESSAGE_NO_SELECTION,'아이템을 선택해 주세요.'));
    const id=(combineActive&&mixSlots.includes(selectedCell))?0:(state.game?.inventory?.[selectedCell]??0);
    if(!id)return message(text(INVENTORY_MESSAGE_NO_SELECTION,'아이템을 선택해 주세요.'));
    equipSlot(selectedCell,id);
  },{ariaLabel:'Wear selected item',unclipped:true});
  sprite(button(stashOpen?'CloseStash':'OpenStash'),()=>{resetCombine();resetTransform();stashOpen=!stashOpen;stashCell=-1;rerender();},{ariaLabel:stashOpen?'Close stash':'Open stash',unclipped:true});
  // Cash (ui_411) opens the billing page natively; the refresh button (ui_411a) re-reads the balances.
  sprite(button('Cash'),()=>message('Coins are charged on the account website.'),{ariaLabel:'Charge coins'});
  sprite(inv['Main Button'].find(x=>x.texture==='data/ui/ui_411a.tga'),()=>quiet(async()=>{state=await request('inventory-open-shop');await rerender();}),{ariaLabel:'Refresh balances'});
  // CInventory 4f7dc3/4f7dfe: gigas (DAT_00a90fa2) at (589,519), coins (DAT_00a91524) at (711,519), 0xffffcf00.
  nativeText(String(state.game?.character?.gigas??0),589,519,{color:'#ffcf00'});
  nativeText(String(state.game?.coins??0),711,519,{color:'#ffcf00'});
}
function confirmBuyStash(cat,rerender){
  const stash=state.game?.character?.stash??{count:1,tabs:[]};
  if((stash.count??1)>=STASH_MAX_TABS)return message(text(STASH_MESSAGE.FULL,'You can have up to 5 stashes.'));
  const price=cat.items.get(STASH_ITEM_ID)?.buyCoins??280;
  modal?.remove();
  const panel=$('div',{className:'ui-modal'});
  modal=panel;game.append(panel);
  panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Buy stash');
  image('data/ui/ui_910.tga',186,169,undefined,undefined,panel);
  messageText(panel,text(STASH_MESSAGE.BUY_PROMPT).replace('%d',String(price)));
  const close=()=>{panel.remove();modal=null;};
  const btn=name=>row('stash','Stash Buy Menu Button',name);
  sprite(btn('Ok'),()=>{
    close();
    if((state.game?.coins??0)<price)return message(text(STASH_MESSAGE.NEED_COINS));
    quiet(async()=>{state=await request('inventory-stash-buy',{itemId:STASH_ITEM_ID});void nativeAudio.playUiSound('SUCCESS_BUY_ITEM');if(stashTab>=state.game?.character?.stash?.count)stashTab=0;await rerender();});
  },{parent:panel,ariaLabel:'Confirm stash purchase'});
  sprite(btn('Cancel'),close,{parent:panel,ariaLabel:'Cancel stash purchase'});
}
// CStash (ui_stash.sct / ui_stash.dds): 5 tabs (On/Off/Yet), 10 cells,
// PutIn 2b68 with the selected inventory cell, TakeOut 2b69 with the stash cell.
function stashPanel(cat,rerender){
  const st=manifest.layouts.stash.sections,stash=state.game?.character?.stash??{count:1,tabs:[]};
  image('data/ui/ui_stash.dds',417,22);
  for(let n=1;n<=STASH_MAX_TABS;n++){const kind=n-1===stashTab?'On':n<=stash.count?'Off':'Yet',spec=st['Main Button'].find(x=>x.name===`Stash${n}${kind}`);
    sprite(spec,kind==='Yet'?()=>confirmBuyStash(cat,rerender):()=>{stashTab=n-1;stashCell=-1;rerender();},{ariaLabel:`Stash tab ${n}${kind==='Yet'?' (locked)':''}`});}
  const cells=stash.tabs?.[stashTab]??[],cellsMeta=stash.tabsMeta?.[stashTab]??[];
  st['Armory Slot'].forEach((spec,i)=>{const id=cells[i]??0,item=cat.items.get(id),slotMeta=id?(cellsMeta[i]??null):null;
    if(stashCell===i&&!id)stashCell=-1;
    if(id)itemSlotNode(item,spec.rect,game,slotMeta);
    const selected=Boolean(id&&i===stashCell);
    const b=$('button',{type:'button',className:'inventory-cell'+(selected?' selected':''),disabled:!id});b.setAttribute('aria-label',`Stash slot ${i+1}${id?': '+(item?.name??id):''}`);position(b,spec.rect);if(selected)selectFrame(b);if(id)itemHover(b,item);b.onclick=()=>{if(!id)return;stashCell=i;rerender();};game.append(b);});
  const button=name=>st['Main Button'].find(x=>x.name===name);
  sprite(button('PutIn'),()=>quiet(async()=>{if(selectedCell<0||!state.game?.inventory?.[selectedCell])return message(text(INVENTORY_MESSAGE_NO_SELECTION,'Items have not been selected!'));state=await request('inventory-stash-put',{cell:selectedCell,tab:stashTab});selectedCell=-1;await rerender();}),{ariaLabel:'Put the selected item in the stash',unclipped:true});
  sprite(button('TakeOut'),()=>quiet(async()=>{if(stashCell<0||!cells[stashCell])return message(text(INVENTORY_MESSAGE_NO_SELECTION,'Items have not been selected!'));state=await request('inventory-stash-take',{cell:stashCell,tab:stashTab});stashCell=-1;await rerender();}),{ariaLabel:'Take the selected item out of the stash',unclipped:true});
}
function myInfoTooltip(spec){
  const texture=myInfoTooltipTexture(spec.name),info=texture&&source(texture);if(!info)return;
  const area=$('div',{className:'tooltip-area'});area.setAttribute('aria-label',spec.name.slice(8));position(area,spec.rect);let tip=null;
  const place=e=>{const box=game.getBoundingClientRect(),s=box.width/800;const r=tooltipRect((e.clientX-box.left)/s,(e.clientY-box.top)/(box.height/600||1),info.width,info.height);Object.assign(tip.style,{left:r[0]+'px',top:r[1]+'px'});};
  area.addEventListener('mouseenter',e=>{tip=image(texture,0,0);tip.style.pointerEvents='none';tip.style.zIndex=20;place(e);});
  area.addEventListener('mousemove',e=>{if(tip)place(e);});area.addEventListener('mouseleave',()=>{tip?.remove();tip=null;});game.append(area);
}
// 51aa50: CharDelete -> QuestionBox Ok -> 2afb; the supplied FB2A replies E32E.
function confirmDeleteBot(){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Delete bot');game.append(modal);image('data/ui/ui_910.tga',186,169,undefined,undefined,modal);
  messageText(modal,`캐릭터 ${state.game?.character?.name??''}을(를) 삭제하시겠습니까? 삭제 후에는 복구할 수 없습니다.`);
  const close=()=>{modal?.remove();modal=null;},spec=name=>row('myinfo','Sub Button - QuestionBox',name);
  sprite(spec('Ok'),()=>{close();quiet(async()=>{state=await request('inventory-delete-bot');disposeInventoryPreview();renderChannels();});},{parent:modal,ariaLabel:'Confirm delete bot'});
  sprite(spec('Cancel'),close,{parent:modal,ariaLabel:'Cancel delete bot'});
}
async function renderMyInfo(){
  const cat=await catalog();await ensureInventory();clear('myinfo');const bg=NATIVE_PANEL.myinfoBackground;image(bg.texture,bg.x,bg.y,800,600);
  const c=state.game?.character??{};
  nativeText(c.name,116,54,{color:'#ffffff',center:true});
  // 519846..51a0e6: model name, level/EXP, combat stats, luck and bot stract.
  for(const s of MYINFO_STATS)nativeText(({Ram:"램",Patch:"패치",Surge:"서지"})[myInfoStatText(c,s.key)]??myInfoStatText(c,s.key),s.x,s.y,{color:s.color??'#80ffff',center:true});
  for(const spec of manifest.layouts.myinfo.sections['Main Button']){
    if(spec.name.startsWith('Tooltip_'))myInfoTooltip(spec);
    if(spec.name==='CharDelete')sprite(spec,confirmDeleteBot,{ariaLabel:'Delete bot'});
    if(spec.name==='Exit')sprite(spec,()=>quiet(returnToLobbyFast),{ariaLabel:'Back to lobby'});
    if(spec.name==='Shop')sprite(spec,()=>quiet(openShopPanel),{ariaLabel:'Shop'});
  }
  inventoryPanel(cat,renderMyInfo);
}
const SHOP_SUB_SECTIONS=['Shop Sub Recommend','Shop Sub Parts','Shop Sub Acce','Shop Sub Pack','Shop Sub Special'];
function confirmSale(cat,index){
  const id=state.game?.inventory?.[index]??0,item=cat.items.get(id),check=sellCheck(item);
  if(!check.ok)return message(text(check.message,`Native message ${check.message}`));
  modal?.remove();
  const panel=$('div',{className:'ui-modal'});
  modal=panel;game.append(panel);
  panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Confirm sale');
  image('data/ui/ui_910.tga',186,169,undefined,undefined,panel);
  messageText(panel,sellConfirmationText(item,text));
  const close=()=>{panel.remove();modal=null;},spec=name=>row('shop','Sub Button - QuestionBox',name);
  sprite(spec('Ok'),()=>{
    close();
    quiet(async()=>{state=await request('inventory-sell',{index,itemId:id});selectedCell=-1;await renderShop();});
  },{parent:panel,ariaLabel:'Confirm sale'});
  sprite(spec('Cancel'),close,{parent:panel,ariaLabel:'Cancel sale'});
}
function confirmPurchase(item,rerender){
  modal?.remove();
  const panel=$('div',{className:'ui-modal'});
  modal=panel;game.append(panel);
  panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Confirm purchase');
  const [x,y,right,bottom]=BUY_CONFIRM_BACKGROUND_RECT;
  image('data/ui/ui_910.tga',x,y,right-x,bottom-y,panel);
  itemIconNode(item,BUY_CONFIRM_ICON_RECT,panel);
  const textAt=(value,left,top,color='#000000')=>{
    const line=createUiText({className:'shop-dialog-text',color});
    line.draw(value,left,top);
    panel.append(line.root);
  };
  textAt(koItemName(item.name),315,240,'#0000ff');
  const type=buyItemTypeText(item,text);
  if(type)textAt(type,315,255);
  const playerLevel=state.game?.character?.level??0;
  const family=Math.trunc(item.id/1000000);
  if(family<=2){
    const botType=text(276+Math.trunc(item.id/100000)%10);
    textAt(botType,315,270);
  }
  if(family<=3&&playerLevel<item.level)textAt(text(283).replace('%d',String(item.level)),315,285,'#ff0000');
  textAt(buyPriceText(item,text,true),BUY_CONFIRM_PRICE_RECT[0],BUY_CONFIRM_PRICE_RECT[1]);
  const close=()=>{panel.remove();modal=null;};
  sprite(row('buy','Main Button','Ok'),()=>{
    const coins=priceOf(item).currency==='coins';
    const check=coins?coinBuyCheck(item,state.game?.coins??null):buyCheck(item,state.game?.character?.gigas??0);
    close();
    if(item.id===STASH_ITEM_ID&&(state.game?.character?.stash?.count??1)>=STASH_MAX_TABS)return message(text(STASH_MESSAGE.FULL,'You can have up to 5 stashes.'));
    if(!check.ok)return message(text(check.message,`Native message ${check.message}`));
    quiet(async()=>{state=await request(item.id===STASH_ITEM_ID?'inventory-stash-buy':coins?'inventory-buy-coin':'inventory-buy',{itemId:item.id});void nativeAudio.playUiSound('SUCCESS_BUY_ITEM');await rerender();if(item.id===5041300||item.id===5041400)message(text(529,'Guild expansion has succeeded.!'));});
  },{parent:panel,ariaLabel:'Confirm purchase'});
  sprite(row('buy','Main Button','Cancel'),close,{parent:panel,ariaLabel:'Cancel purchase'});
}
function openBuyOption(cat,entry,rerender,onSelect=selection=>confirmPurchase(selection,rerender),optionsOverride=null){
  const options=optionsOverride??shopOptions(entry,cat.items);
  if(!options.length)return message(text(SHOP_MESSAGE.NOT_FOR_SALE));
  if(options.length===1)return onSelect(options[0]);
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Buy '+entry.name);game.append(modal);
  const b=NATIVE_PANEL.buyOption;image(b.texture,b.x,b.y,460,368,modal);
  const spec=name=>row('shop','Option Buy Popup',name);
  const money=createUiText({className:'shop-dialog-text',color:'#000000'});
  const [moneyX,moneyY]=spec('MoneyDisplay').rect;
  const updatePrice=index=>money.draw(buyPriceText(options[index],text),moneyX,moneyY);
  const choices=options.map((item,value)=>({value,label:koText(optionLabel(item,text)).replace(/^\([^)]*\)/,'('+koShopTerm(item)+')')}));
  const picker=selectBox('20. 상점 - 맞춰사기',choices,null,'Purchase option',{onChange:updatePrice,parent:modal,placeholder:text(334)});
  modal.append(money.root);
  const close=()=>{modal?.remove();modal=null;};
  sprite(spec('Ok'),()=>{const selection=options[picker.value];if(selection)onSelect(selection);},
    {parent:modal,ariaLabel:'Continue to purchase confirmation'});
  sprite(spec('Cancel'),close,{parent:modal,ariaLabel:'Cancel purchase'});
}
async function renderShop(){
  const [cat]=await Promise.all([catalog(),ensureInventory()]);
  clear('shop');const bg=NATIVE_PANEL.shopBackground;image(bg.texture,bg.x,bg.y,800,600);
  const layout=manifest.layouts.shop.sections;
  const t=NATIVE_PANEL.shopTabs;nativeStrip(t.texture,t.x,t.y,t.columns,t.rows,shopTab-1);
  layout['Shop Tab'].forEach((spec,i)=>hitArea(spec.rect,'Shop tab '+(i+1),()=>quiet(async()=>{shopTab=i+1;shopSub=1;shopPageIndex=0;if(shopTab===2)shopPartsBot=state.game?.character?.type??1;await renderShop();}),shopTab===i+1));
  const sub=NATIVE_PANEL.shopSubTabs,frames=sub.rows[shopTab-1];
  if(frames){nativeStrip(sub.textures[shopTab-1],sub.x,sub.y,1,frames,Math.min(frames,shopSub)-1);
    (layout[SHOP_SUB_SECTIONS[shopTab-1]]??[]).forEach((spec,i)=>hitArea(spec.rect,`Shop sub tab ${i+1}`,()=>quiet(async()=>{shopSub=i+1;shopPageIndex=0;await renderShop();}),shopSub===i+1));}
  const activePartsBot=shopTab===2?(shopPartsBot||(state.game?.character?.type??1)):(state.game?.character?.type??1);
  if(shopTab===2){
    const choices=[1,2,3].map(v=>({value:v,label:text(329+v,['Patch','Surge','Ram'][v-1])}));
    const dd=selectBox(SHOP_PARTS_DROPDOWN,choices,activePartsBot,'Shop parts bot',{
      onChange:next=>{shopPartsBot=Number(next);shopPageIndex=0;quiet(renderShop);}
    });
    dd.id='shop-parts-bot';
  }
  const entries=shopEntries(cat.data,shopTab,shopSub,activePartsBot),pages=shopPageCount(entries);shopPageIndex=clampShopPage(shopPageIndex,entries);
  if(!entries.length){const e=NATIVE_PANEL.shopEmpty;image(e.texture,e.x,e.y);}
  const char=state.game?.character??{},playerBot=char.type??1,playerLevel=char.level??1,playerGigas=char.gigas??0,playerCoins=state.game?.coins??0;
  shopPage(entries,shopPageIndex).forEach((entry,i)=>{
    const slot=layout['Shop Item Slot'][i],options=shopOptions(entry,cat.items),item=options[0],[x,y]=slot.rect;
    // 533660 copies the shop row to slot+223. The card reads the three
    // display IDs at slot+229, while the option picker reads the variant IDs.
    // 532804..532860 sets +0x222 = 0 (ui_413 frame 3) for parts of another bot;
    // 52edd0 ignores non-wearable categories (4/5/6/9) without resetting the preview.
    const catId=Math.trunc((item?.id??0)/1000000),itemBot=Math.trunc((item?.id??0)/100000)%10;
    const wrongBotPart=(catId===1||catId===2)&&itemBot!==playerBot;
    const card=wrongBotPart
      ?sprite(slot,null,{staticFrame:3,ariaLabel:entry.name})
      :sprite(slot,()=>{const next=tryOnEquipment(previewEquipment(),item,playerBot);if(!next)return;shopTryOn=next;void refreshInventoryPreview();},{ariaLabel:'Preview '+entry.name});
    itemHover(card,item);
    itemIconNode(item,[x+SHOP_CELL_ICON_RECT[0],y+SHOP_CELL_ICON_RECT[1],x+SHOP_CELL_ICON_RECT[2],y+SHOP_CELL_ICON_RECT[3]]);
    const title=createUiText({className:'shop-card-name',color:SHOP_CELL_NAME.color});
    title.draw(koItemName(entry.name||item?.name||''),x+SHOP_CELL_NAME.left,y+SHOP_CELL_NAME.top);
    game.append(title.root);
    if((item?.level??0)>0){
      const level=$('div',{className:'shop-level-v9'+(playerLevel<item.level?' shop-unavailable-v9':'')});
      level.append($('span',{textContent:`레벨 ${item.level}`}));
      position(level,[x+3,y+74,x+67,y+90]);game.append(level);
    }
    const durationItems=entry.headIds.slice(1,4).map(id=>cat.items.get(id));
    durationItems.forEach((variant,rowIndex)=>{
      if(!variant)return;
      const {amount,currency}=priceOf(variant),canAfford=(currency==='coins'?playerCoins:playerGigas)>=amount;
      const line=$('div',{className:'shop-metrics-v9'});
      const term=$('span',{className:'shop-term-v9',textContent:koShopTerm(variant)});
      const price=$('span',{className:'shop-amount-v9'+(canAfford?'':' shop-unavailable-v9'),textContent:String(amount??0)});
      if(price.textContent.length>6)price.style.fontSize=Math.max(6,Math.min(10,60/price.textContent.length))+'px';
      const money=$('span',{className:'shop-currency-v9',textContent:currency==='coins'?'코인':'기가'});
      line.append(term,price,money);
      position(line,[x+71,y+30+rowIndex*12,x+164,y+42+rowIndex*12]);game.append(line);
    });
    sprite(layout['Buy Button'][i],()=>openBuyOption(cat,entry,renderShop),{ariaLabel:'Buy '+entry.name,unclipped:true});
    if(canShopGiftEntry(entry,cat.items)){
      sprite(layout['Gift Button'][i],()=>openShopGiftModal(cat,entry),{ariaLabel:'Gift '+entry.name,unclipped:true});
    }
  });
  const go=p=>quiet(async()=>{shopPageIndex=clampShopPage(p,entries);await renderShop();});
  for(const spec of layout['Main Button']){
    if(spec.name==='Exit')sprite(spec,()=>quiet(returnToLobbyFast),{ariaLabel:'Back to lobby'});
    if(spec.name==='MyInfo')sprite(spec,()=>quiet(openMyInfoPanel),{ariaLabel:'My info'});
    if(spec.name==='ShopPageStart')sprite(spec,()=>go(0),{disabled:shopPageIndex===0,ariaLabel:'First shop page'});
    if(spec.name==='ShopPagePrev')sprite(spec,()=>go(shopPageIndex-1),{disabled:shopPageIndex===0,ariaLabel:'Previous shop page'});
    if(spec.name==='ShopPageNext')sprite(spec,()=>go(shopPageIndex+1),{disabled:shopPageIndex>=pages-1,ariaLabel:'Next shop page'});
    if(spec.name==='ShopPageEnd')sprite(spec,()=>go(pages-1),{disabled:shopPageIndex>=pages-1,ariaLabel:'Last shop page'});
    // FUN_0052dc30 draws button 7 only when the inventory tab word != 3 and the stash flag is 0.
    if(spec.name==='ResetParts'&&inventoryTab!==3&&!stashOpen)sprite(spec,()=>{shopTryOn=null;void refreshInventoryPreview();},{ariaLabel:'Reset preview parts',unclipped:true});
    if(spec.name==='Sell')sprite(spec,()=>confirmSale(cat,selectedCell),{ariaLabel:'Sell selected item',unclipped:true});
  }
  const pager=createUiText({className:'shop-pager',color:'#f6e64d',align:'center',valign:'center'});
  pager.draw(`${shopPageIndex+1} / ${pages}`,SHOP_PAGER_RECT[0],SHOP_PAGER_RECT[1],SHOP_PAGER_RECT[2]-SHOP_PAGER_RECT[0],SHOP_PAGER_RECT[3]-SHOP_PAGER_RECT[1]);
  pager.root.setAttribute('aria-label',`Shop page ${shopPageIndex+1} of ${pages}`);
  game.append(pager.root);
  inventoryPanel(cat,renderShop);
}
function lobbyListbox(className,id,label,layout,{preservePlayerSelection=false}={}){
  const list=$('div',{className,id});
  list.setAttribute('aria-label',label);
  if(layout?.totalRect)position(list,layout.totalRect);
  game.append(list);
  attachNativeListboxScrollbar(list,layout,(spec,callback,ariaLabel)=>{
    const btn=sprite(spec,callback,{ariaLabel,unclipped:true});
    if(btn&&preservePlayerSelection)btn.dataset.preservePlayerSelection='1';
    return btn;
  });
  return list;
}
let lobbyChatFilter='all';
const whisperSession=createWhisperSession();
function setLobbyWhisperTarget(name,focusChat=false){
  const ownName=state?.game?.character?.name??'';
  if(!name||eqCI(name,ownName))return false;
  const everyone=text(122,'All'),whisperLabel=text(123,'Whisper'),guildLabel=text(465,'Guild');
  if(!whisperSession.recordPartner(name,ownName,[everyone,whisperLabel,guildLabel]))return false;
  const rec=document.getElementById('chat-recipient');
  if(rec){rec.value=name;rec.dispatchEvent(new Event('input'));}
  if(lobbyChatFilter==='guild'){lobbyChatFilter='all';updateLobbyChat(state?.game?.messages??[]);}
  if(focusChat){const msgInput=document.getElementById('chat-entry');if(msgInput)focusNativeEdit(msgInput);}
  return true;
}
function chatRecipient(value,focusMessage,onFilterChange){
  const everyone=text(122,'All');
  const whisperLabel=text(123,'Whisper');
  const guildLabel=text(465,'Guild');
  const labels={everyone,whisper:whisperLabel,guild:guildLabel};
  const layout=NATIVE_CHAT_RECIPIENT_LAYOUT,root=$('div',{className:'chat-recipient'});
  game.append(root);
  const inGuild=()=>state?.game?.guild?.status===2;
  const resolve=()=>resolveLobbyRecipient(input.value,{lastTarget:whisperSession.lastTarget,inGuild:inGuild(),labels});
  const initialRaw=String(value??'').trim();
  const initialValue=!initialRaw||eqCI(initialRaw,everyone)||eqCI(initialRaw,'All')||eqCI(initialRaw,'To everyone')
    ?everyone
    :(inGuild()&&(eqCI(initialRaw,guildLabel)||eqCI(initialRaw,'Guild')))
      ?guildLabel
      :(eqCI(initialRaw,whisperLabel)||eqCI(initialRaw,'Whisper'))
        ?(whisperSession.lastTarget||whisperLabel)
        :(nativeChatRecipientTarget(initialRaw,everyone)??everyone);
  const commitInputTarget=()=>{
    const resolved=resolve();
    const ownName=state?.game?.character?.name??'';
    if(resolved.mode==='whisper'&&resolved.recipient&&!eqCI(resolved.recipient,ownName)){
      whisperSession.recordPartner(resolved.recipient,ownName,[everyone,whisperLabel,guildLabel]);
      if(lobbyChatFilter==='guild'){lobbyChatFilter='all';onFilterChange?.();}
    }
    focusMessage();
  };
  const input=field({name:'Chat recipient',rect:layout.edit},{value:initialValue,maxLength:15,parent:root,onEnter:commitInputTarget});
  input.id='chat-recipient';
  input.classList.add('native-chat-input');
  const setValue=nextVal=>{input.value=nextVal;input.dispatchEvent(new Event('input'));};
  const syncColor=()=>{
    const raw=input.value.trim();
    input.style.color=(eqCI(raw,guildLabel)&&inGuild())?'#00aa00':(!raw||eqCI(raw,everyone)||eqCI(raw,'All')||eqCI(raw,'To everyone'))?'#000000':'#4687ff';
  };
  input.addEventListener('input',syncColor);
  syncColor();
  const menu=$('div',{id:'chat-recipient-menu',className:'chat-recipient-menu',hidden:true});
  menu.setAttribute('role','group');
  menu.setAttribute('aria-label','Chat recipients');
  const rowHeight=15,maxRows=5;
  let menuButtons=[];
  const button=sprite({rect:layout.button,pieces:[4,1],texture:'data/ui/ui_001.tga'},()=>{
    if(!menu.hidden){close();return;}
    const current=state?.game;
    const items=buildChatRecipientOptions({
      ownName:current?.character?.name??'',
      inGuild:current?.guild?.status===2,
      recentPartners:whisperSession.recentPartners,
      roomPlayers:current?.room?.players??[],
      friends:current?.friends??[],
      labels,
      playerColor:'#ffffff',
    });
    const visibleRows=Math.min(maxRows,items.length);
    const menuBottom=layout.menu[3];
    const menuTop=Math.max(layout.menu[1],menuBottom-visibleRows*rowHeight);
    position(menu,[layout.menu[0],menuTop,layout.menu[2],menuBottom]);
    const currentRaw=input.value.trim();
    menuButtons=[];
    menu.replaceChildren(...items.map(item=>{
      const option=$('button',{type:'button'});
      const line=createUiText({valign:'center',color:item.color});
      line.draw(item.label,5,0,layout.menu[2]-layout.menu[0]-10,rowHeight);
      option.append(line.root);
      const isSelected=item.id==='whisper'
        ?lobbyChatFilter==='whisper'&&eqCI(currentRaw,whisperLabel)
        :eqCI(currentRaw,item.label);
      option.classList.toggle('selected',isSelected);
      option.onclick=()=>{
        if(item.id==='all'){
          setValue(everyone);
          lobbyChatFilter='all';onFilterChange?.();
          close();focusMessage();
        }else if(item.id==='guild'&&current?.guild?.status===2){
          setValue(guildLabel);
          lobbyChatFilter='guild';onFilterChange?.();
          close();focusMessage();
        }else if(item.id==='whisper'){
          lobbyChatFilter='whisper';onFilterChange?.();
          if(whisperSession.lastTarget){
            setValue(whisperSession.lastTarget);
            close();focusMessage();
          }else{
            setValue(whisperLabel);
            close();focusNativeEdit(input);input.select();
          }
        }else if(item.recipient){
          whisperSession.recordPartner(item.recipient,current?.character?.name??'',[everyone,whisperLabel,guildLabel]);
          setValue(item.recipient);
          if(lobbyChatFilter==='guild'){lobbyChatFilter='all';onFilterChange?.();}
          close();focusMessage();
        }
      };
      menuButtons.push(option);
      return option;
    }));
    menu.hidden=false;
    button.setAttribute('aria-expanded','true');
    const selectedBtn=menuButtons.find(btn=>btn.classList.contains('selected'))??menuButtons[0];
    selectedBtn?.focus({preventScroll:true});
  },{parent:root,ariaLabel:'Choose a chat recipient'});
  button.setAttribute('aria-controls',menu.id);
  button.setAttribute('aria-expanded','false');
  root.append(menu);
  function close(){menu.hidden=true;button.setAttribute('aria-expanded','false');}
  root.addEventListener('focusout',event=>{if(!root.contains(event.relatedTarget))close();});
  root.addEventListener('keydown',event=>{
    if(menu.hidden)return;
    if(event.key==='Escape'){event.preventDefault();close();focusMessage();return;}
    if(!menuButtons.length)return;
    const idx=menuButtons.indexOf(document.activeElement);
    if(event.key==='ArrowDown'){event.preventDefault();menuButtons[(idx+1)%menuButtons.length]?.focus({preventScroll:true});}
    else if(event.key==='ArrowUp'){event.preventDefault();menuButtons[(idx-1+menuButtons.length)%menuButtons.length]?.focus({preventScroll:true});}
    else if(event.key==='Home'){event.preventDefault();menuButtons[0]?.focus({preventScroll:true});}
    else if(event.key==='End'){event.preventDefault();menuButtons[menuButtons.length-1]?.focus({preventScroll:true});}
  });
  input.addEventListener('focus',()=>{if(eqCI(input.value,everyone)||eqCI(input.value,whisperLabel))input.select();});
  input.addEventListener('blur',()=>{
    const raw=input.value.trim();
    if(!raw)setValue(everyone);
    else if(raw!==input.value)setValue(raw);
  });
  return {resolve,setValue,whisperLabel,everyone,guildLabel};
}
function lobbyChat(screen,value='',recipient){
  const isRoom=screen==='room';
  const history=lobbyListbox(screen+'-chat','chat-history',isRoom?'Room chat':'Lobby chat',
    isRoom?NATIVE_LISTBOX_SPECS.ROOM_CHAT:NATIVE_LISTBOX_SPECS.LOBBY_CHAT);
  history.setAttribute('role','log');
  const input=field({name:'Chat',rect:NATIVE_CHAT_INPUT_RECTS[screen]},{value,maxLength:NATIVE_LOBBY_CHAT_MAX_LENGTH,
    label:isRoom?'Room chat message':'Lobby chat message',onEnter:async()=>{
      const rawInput=input.value;
      if(!rawInput.trim())return;
      const ownName=state?.game?.character?.name??'';
      const inGuild=state?.game?.guild?.status===2;
      const parsed=parseChatCommand(rawInput,{lastTarget:whisperSession.lastTarget,inGuild});
      if(parsed.kind==='error'){
        messageDialog(parsed.message);
        return;
      }
      if(parsed.kind==='target'){
        if(parsed.mode==='whisper'){
          if(eqCI(parsed.recipient,ownName)){
            messageDialog(text(23,'You cannot whisper to yourself!'));
            return;
          }
          setLobbyWhisperTarget(parsed.recipient,false);
        }else if(parsed.mode==='guild'){
          recipientPicker.setValue(recipientPicker.guildLabel);
          lobbyChatFilter='guild';
          updateLobbyChat(state?.game?.messages??[]);
        }else{
          recipientPicker.setValue(recipientPicker.everyone);
          lobbyChatFilter='all';
          updateLobbyChat(state?.game?.messages??[]);
        }
        input.value='';input.dispatchEvent(new Event('input'));
        return;
      }
      let sendMode,recTarget,message;
      if(parsed.kind==='send'){
        sendMode=parsed.mode;
        recTarget=parsed.recipient;
        message=parsed.message;
      }else{
        const resolved=recipientPicker.resolve();
        sendMode=resolved.mode;
        recTarget=resolved.recipient;
        message=parsed.message;
      }
      if(message.length>NATIVE_LOBBY_CHAT_MAX_LENGTH){
        messageDialog(`채팅은 최대 ${NATIVE_LOBBY_CHAT_MAX_LENGTH}글자까지 입력할 수 있습니다.`);
        return;
      }
      if(sendMode==='whisper'){
        if(!recTarget){
          messageDialog(text(100,'This player is not logged in.'));
          return;
        }
        if(eqCI(recTarget,ownName)){
          messageDialog(text(23,'You cannot whisper to yourself!'));
          return;
        }
        whisperSession.recordPartner(recTarget,ownName,[recipientPicker.everyone,recipientPicker.whisperLabel,recipientPicker.guildLabel]);
        if(lobbyChatFilter==='guild')lobbyChatFilter='all';
      }
      nativeAudio.playUiSound('SMALL_BUTTON_CLICK');
      const generation=modelGeneration;
      input.value='';input.dispatchEvent(new Event('input'));
      try{
        const next=await request('chat',{message,recipient:recTarget,mode:sendMode});
        if(generation!==modelGeneration)return;
        state=selectNewerClientState(state,next);
        if(isRoom)updateRoom();else updateLobby();
      }
      catch(error){if(generation===modelGeneration){input.value=rawInput;input.dispatchEvent(new Event("input"));}messageDialog(koText(error.message));}
    }});
  input.id='chat-entry';
  input.classList.add('native-chat-input');
  const syncMaxLength=()=>{
    input.maxLength=input.value.trimStart().startsWith('/')?NATIVE_LOBBY_CHAT_MAX_LENGTH+20:NATIVE_LOBBY_CHAT_MAX_LENGTH;
  };
  input.addEventListener('input',syncMaxLength);
  syncMaxLength();
  const recipientPicker=chatRecipient(recipient,()=>focusNativeEdit(input),()=>updateLobbyChat(state?.game?.messages??[]));
  focusNativeEdit(input);
}
function updateLobbyChat(messages){
  const ownName=state?.game?.character?.name??'';
  const visible=messages.filter(m=>!optionsManager.isMessageBlocked(m,{ownName:ownName.toLowerCase()}));
  const ingested=whisperSession.ingestMessages(visible,{ownName});
  if(ingested.newIncomingCount>0)nativeAudio.playUiSound('SMALL_BUTTON_CLICK');
  const filtered=filterChatEntries(visible,lobbyChatFilter);
  updateNativeListbox(document.getElementById('chat-history'),filtered,entry=>{
    const cls=entry.whisper?'whisper'
      :entry.color===1?'gm'
      :(entry.color===2||entry.color===7)?'notice-red'
      :entry.color===3?'notice-yellow'
      :entry.color===4?'system'
      :(entry.color===5||entry.color===8)?'guild'
      :'';
    const rowEl=$('p',{className:cls,textContent:entry.whisperError?koSystemMessage(entry.text):!entry.whisper&&(entry.color===2||entry.color===7)?koSystemMessage(formatWhisperDisplay(entry,ownName)):formatWhisperDisplay(entry,ownName)});
    if(cls==='system')rowEl.style.color=NATIVE_CHAT_COLORS[4];
    const replyTarget=extractReplyTarget(entry,ownName);
    if(replyTarget){
      rowEl.style.cursor='pointer';
      rowEl.onclick=()=>setLobbyWhisperTarget(replyTarget,true);
    }
    return rowEl;
  },{stickToBottom:true});
}
function clearStageButtonHover(){
  for(const button of game.querySelectorAll('button.sprite'))button.resetNativeHover?.();
}

function toggleStageControlHelp(){
  if(!modal||isControlHelpOpen(game)){
    clearStageButtonHover();
    modal=toggleControlHelp(game,{onClose:()=>{modal=null;clearStageButtonHover();}});
  }
}

function openEmbeddedWebDialog({modalClass,ariaLabel,src,frameTitle,layout,closeAriaLabel,onClose}){
  if(modal)return;
  const opener=document.activeElement;
  clearStageButtonHover();
  const panel=$('div',{className:`ui-modal ${modalClass}`});
  panel.setAttribute('role','dialog');
  panel.setAttribute('aria-modal','true');
  panel.setAttribute('aria-label',ariaLabel);
  const frame=$('iframe',{src,title:frameTitle});
  frame.setAttribute('sandbox','');
  panel.append(frame);
  const bd=layout.backdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],panel);
  const close=()=>{
    if(modal!==panel)return;
    panel.remove();modal=null;
    if(opener?.isConnected)opener.focus();
    clearStageButtonHover();
    onClose?.();
  };
  const closeBtn=sprite(row('eventurl','Button','Close'),close,{parent:panel,ariaLabel:closeAriaLabel,unclipped:true});
  panel.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!event.repeat){event.preventDefault();if(closeBtn)closeBtn.click();else close();}
  });
  game.append(panel);
  modal=panel;
  (closeBtn??panel).focus();
}

function openEventPage(){
  if(netConfig?.serverConfig?.lobbyEventsButtonEnabled===false)return;
  return openEmbeddedWebDialog({
    modalClass:'event-page-modal',
    ariaLabel:'Events',
    src:'/events.html',
    frameTitle:'BOTS Events',
    layout:{...NATIVE_EVENT_URL_LAYOUT,backdrop:NATIVE_EVENT_URL_LAYOUT.backdrop},
    closeAriaLabel:'Close events',
    onClose:()=>quiet(async()=>{state=await request('inventory-refresh-sheet');}),
  });
}

function openTradeBoardPage(){
  if(netConfig?.serverConfig?.lobbyMarketButtonEnabled===false||modal)return;
  openEmbeddedWebDialog({
    modalClass:'tradeboard-page-modal',
    ariaLabel:'마켓',src:'/market.html',frameTitle:'마켓 안내',
    layout:{...NATIVE_TRADE_BOARD_LAYOUT,backdrop:NATIVE_TRADE_BOARD_LAYOUT.backdrop},
    closeAriaLabel:'마켓 닫기',
  });
  const panel=modal;if(!panel)return;
  const actions=$('div',{className:'market-actions'});
  for(const [label,go,enabled] of [
    ['상점 열기',()=>quiet(renderShop),true],
    ['플레이어 거래',openTradePrompt,netConfig?.serverConfig?.tradeEnabled!==false],
    ['선물함',()=>quiet(openGiftListModal),netConfig?.serverConfig?.giftsEnabled!==false],
  ]){
    const btn=$('button',{type:'button',textContent:label});btn.disabled=!enabled;
    btn.onclick=()=>{if(modal!==panel)return;panel.remove();modal=null;go();};actions.append(btn);
  }
  panel.append(actions);
}

function refreshNetConfigForLobby(){
  fetch('/api/net-config').then(r=>r.ok?r.json():null).then(next=>{
    if(!next||typeof next!=='object')return;
    netConfig=next;
    refreshCatalogScaling();
    if(screen==='lobby'){
      const flags={
        TradeBoard:netConfig?.serverConfig?.lobbyMarketButtonEnabled===false,
        '이벤트URL':netConfig?.serverConfig?.lobbyEventsButtonEnabled===false,
        Trade:netConfig?.serverConfig?.tradeEnabled===false,
        Gift:netConfig?.serverConfig?.giftsEnabled===false,
        Memo:netConfig?.serverConfig?.memosEnabled===false,
      };
      for(const [name,isOff] of Object.entries(flags)){
        const el=game.querySelector(`[data-lobby-button="${name}"]`);
        if(el)el.setDisabled?.(isOff);
      }
    }
    syncFooterControls();
    syncDebugMenu();
  }).catch(()=>{});
}

let lobbyPageGroup=0;
function renderLobby(){
  const prevScreen=screen;
  const inviteRoomToJoin=(pendingInviteRoom&&state?.game?.connected)?pendingInviteRoom:null;
  if(inviteRoomToJoin){
    pendingInviteRoom=null;
    try{history.replaceState?.(null,'',location.pathname);}catch{}
  }
  connectedRoomSlots=null;
  const draft=screen==='lobby'?document.getElementById('chat-entry')?.value:'';
  const recipient=screen==='lobby'?document.getElementById('chat-recipient')?.value:undefined;
  mode=state.game.lobbyMode??mode;page=state.game.lobbyPage??page;
  if(screen!=='lobby')lobbyPageGroup=lobbyRoomPageGroup(Math.floor(page/10)).index;
  clear('lobby');image('data/ui/ui_200.tga',0,0,800,600);nativeStrip('data/ui/ui_211.tga',572,107,1,3,playerTab);nativeStrip('data/ui/ui_lobby_tab_gamerooms.dds',22,78,1,3,mode);
  if(inviteRoomToJoin){
    queueMicrotask(()=>{
      if(screen!=='lobby'||!state?.game?.connected)return;
      const listed=state.game.rooms?.find(r=>r.number===inviteRoomToJoin);
      if(listed?.locked){joinListedRoom(listed);return;}
      void request('room-join',{number:inviteRoomToJoin}).then(next=>{
        if(screen!=='lobby')return;
        state=next;
      syncServerBlockedUsers(state);renderRoom();
      }).catch(err=>{
        if(screen!=='lobby')return;
        if(/password|locked/i.test(String(err?.message??''))){
          joinListedRoom({number:inviteRoomToJoin,locked:true});
        }else{
          message(err?.message||'Could not join the invited room.');
        }
      });
    });
  }
  // FUN_00504a50 blits CLobby+0x1c34 (ui_200, 0,0–799,599), +0x1c4c (ui_211) and
  // +0x1c60 (game tabs). adban_lobby.tga is loaded at +0x1c74 and is not blitted;
  // the framed advertisement is the art already inside ui_200.
  const buttons=manifest.layouts.lobby.sections['Main Button'];
  const modePrefix=mode===1?'Planet':mode===0?'Battle':'Base';
  const pageArrows=new Map(),pageLabels=[];
  const shownPage=index=>lobbyRoomPageGroup(lobbyPageGroup).firstPage+index;
  function changePageGroup(delta){
    const group=lobbyRoomPageGroup(lobbyPageGroup+delta);
    lobbyPageGroup=group.index;
    pageArrows.get('RoomPrevPage').disabled=group.index===0;
    pageArrows.get('RoomNextPage').disabled=group.index===group.lastGroup;
    for(const update of pageLabels)update(false);
  }
  for(const spec of buttons){if(/^(Battle|Planet|Base)(CreateGame|QuickJoin)$/.test(spec.name)&&!spec.name.startsWith(modePrefix))continue;
    let callback=null,disabled=true;
    if(spec.name==='Exit'){callback=()=>quiet(async()=>{state=await request('channel-exit');renderChannels();});disabled=false;}
    if(spec.name===modePrefix+'CreateGame'){callback=renderCreateRoom;disabled=false;}
    if(spec.name===modePrefix+'QuickJoin'){callback=()=>quiet(async()=>{state=await request('room-quickjoin',{mode});renderRoom();});disabled=false;}
    if(spec.name==='Trade'){callback=openTradePrompt;disabled=netConfig?.serverConfig?.tradeEnabled===false;}
    if(spec.name==='Memo'){callback=()=>quiet(openMemoListModal);disabled=netConfig?.serverConfig?.memosEnabled===false;}
    if(spec.name==='Gift'){callback=()=>quiet(openGiftListModal);disabled=netConfig?.serverConfig?.giftsEnabled===false;}
    if(spec.name==='Rank'){callback=()=>quiet(()=>openRankModal(0));disabled=false;}
    if(spec.name==='Option'){callback=openOptionsDialog;disabled=false;}
    if(spec.name==='Help'){callback=toggleStageControlHelp;disabled=false;}
    if(spec.name==='이벤트URL'){callback=openEventPage;disabled=netConfig?.serverConfig?.lobbyEventsButtonEnabled===false;}
    if(spec.name==='TradeBoard'){callback=openTradeBoardPage;disabled=netConfig?.serverConfig?.lobbyMarketButtonEnabled===false;}
    if(spec.name==='MyInfo'){callback=()=>quiet(openMyInfoPanel);disabled=false;}
    if(spec.name==='Shop'){callback=()=>quiet(openShopPanel);disabled=false;}
    if(spec.name==='RoomPrevPage'){callback=()=>changePageGroup(-1);disabled=false;}
    if(spec.name==='RoomNextPage'){callback=()=>changePageGroup(1);disabled=false;}
    const btn=sprite(spec,callback,{disabled,ariaLabel:spec.name==='Exit'?'Exit to channels':spec.name==='이벤트URL'?'Events':spec.name==='TradeBoard'?'Market':spec.name});
    if(btn&&['TradeBoard','이벤트URL','Trade','Gift','Memo'].includes(spec.name))btn.dataset.lobbyButton=spec.name;
    if(btn&&['RoomPrevPage','RoomNextPage'].includes(spec.name))pageArrows.set(spec.name,btn);
    if(btn&&['Trade','Memo','Gift'].includes(spec.name))btn.dataset.preservePlayerSelection='1';
  }
  for(const [index,spec] of manifest.layouts.lobby.sections['Page Button'].entries()){
    const button=$('button',{type:'button',className:'sprite page-number'});
    position(button,spec.rect);
    const number=createUiText({align:'center'});
    const width=spec.rect[2]-spec.rect[0];
    const update=highlight=>{
      const value=shownPage(index),selected=value===page;
      number.draw(String(value),0,3,width,0,selected?'#00ff00':highlight?'#ffff00':'#ffffff');
      button.setAttribute('aria-label','Room page '+value);
      button.setAttribute('aria-current',selected?'page':'false');
    };
    pageLabels.push(update);
    button.append(number.root);
    for(const event of ['mouseenter','focus'])button.addEventListener(event,()=>update(true));
    for(const event of ['mouseleave','blur'])button.addEventListener(event,()=>update(false));
    button.onclick=()=>{const value=shownPage(index);if(value!==page)quiet(async()=>{nativeAudio.playUiSound('SMALL_BUTTON_CLICK');await enterLobby(mode,value);});};
    game.append(button);
  }
  changePageGroup(0);
  const tabs=manifest.layouts.lobby.sections['GameType Tab Button'];for(const [title,value]of [['PlanetBattle',1],['Battle',0],['BaseBattle',2]]){const spec=tabs.find(x=>x.name===title);const btn=$('button',{type:'button',className:'sprite'});btn.setAttribute('aria-label',({'PlanetBattle':'섹터전','Battle':'대전','BaseBattle':'기지전'})[title]);position(btn,spec.rect);btn.onclick=()=>{if(value!==mode)quiet(async()=>{nativeAudio.playUiSound('SMALL_BUTTON_CLICK');lobbyPageGroup=0;await enterLobby(value,0);});};game.append(btn);}
  for(const [tabName,tabIndex,actionName] of [['Lobby',0,'lobby-roster'],['Friends',1,'friend-list'],['Guild',2,'guild-refresh']]){
    const btn=$('button',{type:'button',className:'sprite'});
    position(btn,row('lobby','Player Tab Button',tabName).rect);
    btn.setAttribute('aria-label',`${tabName} player list`);
    btn.setAttribute('aria-controls','player-list');
    btn.setAttribute('aria-current',playerTab===tabIndex?'page':'false');
    btn.onclick=()=>quiet(async()=>{
      nativeAudio.playUiSound('SMALL_BUTTON_CLICK');
      playerTab=tabIndex;
      selectedPlayerName=null;
      state=await request(actionName);
      renderLobby();
    });
    game.append(btn);
  }
  if(playerTab===2)renderLobbyGuildButtons();
  lobbyChat('lobby',draft,recipient);
  game.append($('div',{className:'room-list',id:'room-list'}));
  lobbyListbox('player-list','player-list','Players in the lobby',NATIVE_LISTBOX_SPECS.PLAYER_LIST,{preservePlayerSelection:true});
  const activeChannel=state.channels?.find(c=>c.slot===state.channelSlot);
  status.textContent=`${state.displayUsername??state.username} · ${state.game.character.name} · ${activeChannel?.name??state.channels[0]?.name??'local channel'}`;updateLobby();
  warmLobbyAssets();
  if(prevScreen!=='lobby')refreshNetConfigForLobby();
}
let lobbyUiAssetsWarmed=false;
function warmLobbyAssets(){
  const char=state?.game?.character;
  const botType=char?.type??1;
  const ownStem=['hs','az','gr'][botType-1]??'hs';
  const eq=state?.game?.equipment??char?.equipment;
  if(state?.game?.connected&&(!state.game.inventory||state.game.coins==null)){
    ensureInventory().catch(()=>{});
  }
  void import('./client-model.js').then(({prewarmCharacterAssets})=>prewarmCharacterAssets([ownStem],{
    equipment:eq?previewParts(eq,botType):null,
    gear:eq?equippedGear(eq):[],
  }));
  if(lobbyUiAssetsWarmed||!manifest?.images)return;
  lobbyUiAssetsWarmed=true;
  const schedule=globalThis.requestIdleCallback??(fn=>setTimeout(fn,120));
  schedule(()=>{
    const menuFrames=['data/ui/ui_300.tga','data/ui/ui_400.tga','data/ui/ui_700.tga','data/ui/ui_910.tga','data/ui/ui_216.tga','data/ui/ui_217.tga','data/ui/ui_280.tga','data/ui/ui_290.tga','data/ui/ui_306.tga','data/ui/ui_308.tga','data/ui/ui_309.tga','data/ui/ui_310.tga','data/ui/ui_312.tga'];
    const slotAtlases=Object.keys(manifest.images).filter(k=>k.startsWith('data/ui/slot_'));
    const urls=[...menuFrames,...slotAtlases].map(p=>source(p)?.url).filter(Boolean);
    void preloadImages(urls,{priority:'low',concurrency:4});
  });
}
function messageDialog(content){message(content);}
function openUserInfo(targetName){
  if(!targetName)return;
  quiet(async()=>{
    const res=await request('user-info',{name:targetName});
    if(!res.userInfo||res.userInfo.success===0){
      throw Error(text(res.userInfo?.errorCode??482,'Could not retrieve user info'));
    }
    const isSelf=Boolean(state.game?.character?.name&&state.game.character.name.toLowerCase()===targetName.toLowerCase());
    const selfEquipment=isSelf?state.game.equipment:null;
    let userInfoModel=null;
    modal?.remove();
    const dialog=renderNativeUserInfoDialog(game,{
      info:res.userInfo,
      isSelf,
      maxExp:getChannelExpToNext(res.userInfo.level),
      onClose:()=>{
        userInfoModel?.dispose();
        userInfoModel=null;
        if(modal===dialog.modal){
          modal=null;
          const chat=document.getElementById('chat-entry');
          if(chat)focusNativeEdit(chat);
        }
      },
      previewMountCallback:async(mount,info)=>{
        const generation=modelGeneration;
        try{
          const {showCharacter}=await import('./client-model.js');
          if(modal!==dialog.modal||generation!==modelGeneration)return;
          const stem=['hs','az','gr'][(info.botType??1)-1]??'hs';
          const preview=await showCharacter(mount,stem,{width:256,height:215,slot:5,...userInfoPreviewOptions(info,selfEquipment)});
          if(modal!==dialog.modal||generation!==modelGeneration){
            preview.dispose();
          }else{
            userInfoModel=preview;
          }
        }catch{
          mount.remove();
        }
      }
    });
    modal=dialog.modal;
  });
}
function updateLobby(){if(screen!=='lobby'||!state?.game)return;updateWidePanels();const g=state.game;
  if(g.trade){void openTradeScreen();return;}
  updateLobbyChat(g.messages);
  const cols=NATIVE_LISTBOX_SPECS.PLAYER_LIST.columns;
  const rowHeight=NATIVE_LISTBOX_SPECS.PLAYER_LIST.itemSize[1];
  const entries=playerTab===1?(g.friends??[]):playerTab===2?(g.guild?.status===2?(g.guild.members??[]):[]):(g.players??[]);
  updateNativeListbox(document.getElementById('player-list'),entries,entry=>{
    const item=$('button',{type:'button',className:'player-item'+(selectedPlayerName===entry.name?' selected':'')});
    if(playerTab===1){
      item.setAttribute('aria-label',`${entry.name}, Lv ${entry.level}, ${entry.online?'online':'offline'}`);
      const color=getNativeFriendRowColor(entry.online);
      const lvl=createUiText({color,align:'center',valign:'center'});
      lvl.draw(`Lv${Math.max(1,Math.trunc(entry.level||1))}`,cols.type.left,0,cols.type.width,rowHeight);
      lvl.root.style.fontSize='10px';
      const name=createUiText({color,valign:'center'});
      name.draw(entry.name,cols.name.left,0,cols.name.width,rowHeight);
      item.append(lvl.root,name.root);
    }else if(playerTab===2){
      item.setAttribute('aria-label',entry.name);
      const name=createUiText({color:'#000000',valign:'center'});
      name.draw(entry.name,cols.name.left,0,cols.name.width,rowHeight);
      item.append(name.root);
    }else{
      const bot=NATIVE_LOBBY_BOT_TYPES[entry.type];
      item.setAttribute('aria-label',bot?`${entry.name}, ${koText(bot.name)}`:entry.name);
      const name=createUiText({color:'#000000',valign:'center'});
      name.draw(entry.name,cols.name.left,0,cols.name.width,rowHeight);
      const type=createUiText({color:'#000000',align:'center',valign:'center'});
      type.draw(bot?.letter??'',cols.type.left,0,cols.type.width,rowHeight);
      item.append(type.root,name.root);
    }
    item.onclick=()=>{
      selectedPlayerName=entry.name;
      setLobbyWhisperTarget(entry.name,false);
      updateLobby();
    };
    item.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();selectedPlayerName=entry.name;updateLobby();if(playerTab!==2)openLobbyContextMenu(e,entry.name);};
    item.ondblclick=()=>openUserInfo(entry.name);
    return item;
  },{selectedKey:selectedPlayerName??''});
  if(playerTab===2){
    const sig=JSON.stringify([g.guild?.status??0,Boolean(g.guild?.isMaster)]);
    const wrap=document.getElementById('lobby-guild-buttons');
    if(wrap&&wrap.dataset.sig!==sig)renderLobbyGuildButtons();
  }
  const list=document.getElementById('room-list');const signature=JSON.stringify(g.rooms);if(list.dataset.rooms!==signature){list.dataset.rooms=signature;list.replaceChildren();for(const room of g.rooms){const row=getNativeRoomRowLayout(room.index,room.number);const button=$('button',{type:'button',className:'sprite listed-room'});position(button,row.buttonRect);button.setAttribute('aria-label',`Join room ${room.number}: ${room.name}`);button.onclick=()=>{if(!busy)joinListedRoom(room);};list.append(button);const [rx,ry,right,bottom]=row.buttonRect;const rw=right-rx,rh=bottom-ry;
const roomField=(value,x,w,align='center')=>{const field=createUiText({className:'label room-aligned-text',color:NATIVE_ROOM_LIST_COLOR,align,valign:'center'});field.draw(value,rx+rw*x,ry,rw*w,rh);list.append(field.root);};
roomField(String(room.number>1200?room.number-1200:room.number>600?room.number-600:room.number),0.025,0.055);
if(room.locked){const lk=nativeStrip('data/ui/ui_215.tga',row.lock.left,row.lock.top,1,4,0,list);if(lk)lk.style.pointerEvents='none';}
roomField(room.name,0.15,0.40,'left');
if(room.rule===0||room.rule===1)roomField(room.rule===1?'팀전':'개인전',0.56,0.13);
roomField(String(room.level),0.73,0.13);
roomField(room.status>=2?'게임 중':'대기 중',0.86,0.13);
}}
  checkIncomingRoomEvents(g);
  checkIncomingSocialPrompts(g);
  updateLobbyUnreadBadge(g);
  if(!g.connected)status.textContent='게임 서버 연결이 종료되었습니다.';
}
function updateLobbyUnreadBadge(g){
  if(screen!=='lobby')return;
  updateLobbyMailboxBadges(game,g,source,kind=>{
    if(!modal)quiet(kind==='gift'?openGiftListModal:openMemoListModal);
  });
}
async function logout(){await quiet(async()=>{await request('logout');try{matchSocket?.disconnect?.();}catch{}state=null;renderLogin();});}
const wideMode=document.getElementById('wide-mode');
const frameTarget=document.getElementById('frame-target');
try{frameTarget.value=localStorage.getItem('bots-frame-target')==='100'?'100':'60';}catch{}
frameTarget?.addEventListener('change',()=>{try{localStorage.setItem('bots-frame-target',frameTarget.value);}catch{}});
wideMode.value='auto';
wideMode?.addEventListener('change',()=>{try{localStorage.setItem('bots-wide-mode',wideMode.value);}catch{}fit();});
function updateWidePanels(){shell.querySelectorAll(".wide-panel").forEach(el=>el.remove());}
function fit(){
  const bounds=shell.getBoundingClientRect();
  const mode=wideMode?.value??'auto';
  const ratio=mode==='16:9'?16/9:mode==='21:9'?21/9:mode==='4:3'?4/3:Infinity;
  const usable=Math.min(bounds.width,bounds.height*ratio);
  const viewport={left:bounds.left+(bounds.width-usable)/2,top:bounds.top,width:usable,height:bounds.height};
  shell.dataset.wideWidth=String(usable);
  const {zoom,left,top}=nativeStagePlacement(viewport,window.devicePixelRatio);
  if(!zoom)return;
  const fillX=screen==='sector'?1:Math.max(1,usable/(800*zoom));
  Object.assign(stage.style,{left:((fillX>1?0:left)+(bounds.width-usable)/2)+'px',top:top+'px'});
  game.style.transformOrigin='top left';game.style.transform=fillX>1?'scaleX('+fillX+')':'';game.style.setProperty('--menu-inverse-x',String(1/fillX));
  game.style.zoom=zoom;
  game.style.setProperty('--wide-extra',Math.max(0,(usable/zoom-800)/2)+'px');
  game.style.setProperty('--sector-hold-scale',String(Math.max(1,usable/(800*zoom))));
  shell.style.setProperty('--wide-extra-px',Math.max(0,(usable-800*zoom)/2)+'px');shell.style.setProperty('--wide-stage-half',400*zoom+'px');
  game.dispatchEvent(new Event('stage-fit'));
  updateWidePanels();
}
new ResizeObserver(fit).observe(shell);
window.addEventListener('resize',fit);
let sessionPollTick=0;
setInterval(async()=>{
  sessionPollTick++;
  if(screen==='login'||busy)return;
  const passiveScreen=!['lobby','room','sector','trade'].includes(screen);
  if(passiveScreen){if(sessionPollTick%2!==0)return;}
  else if(matchSocket.isWelcomed())return;
  const generation=modelGeneration;
  const previous=state;
  try{
    const headers=sessionToken?{'x-bots-session':sessionToken}:{};
    const response=await fetch('/api/client/state',{headers});const next=await response.json();
    if(busy||generation!==modelGeneration||state!==previous)return;
    if(!next.authenticated){forceReturnToLogin(next.reason==='overlapping-login'?OVERLAPPING_LOGIN_TEXT:null);return;}
    if(passiveScreen)return;
    if(!next.game?.connected)matchSocket.disconnect();
    if(screen==='sector'&&sectorView){
      const resolved=selectNewerClientState(state,next);
      if(resolved!==state)sectorView.__onServerEvent(resolved);
      return;
    }
    state=selectNewerClientState(state,next);
    syncServerBlockedUsers(state);
    const g=state.game;
    if(screen==='sector'){
      if(!g?.sector||!g.connected){if(g?.room)renderRoom();else renderLobby();}
    }else if(g?.sector)await renderSector();
    else if(screen==='room'){if(g?.room)updateRoom();else{renderLobby();checkIncomingRoomEvents(g);}}
    else if(g?.room)renderRoom();
    else if(screen==='trade'){await handleTradeStateUpdate(g);}
    else updateLobby();
  }catch{if(!passiveScreen){sectorView?.pause();status.textContent='서버 연결이 끊겼습니다.';}}
},1000);
const MASTER_AUDIO_STORAGE_KEY='bots_master_audio';
function loadMasterAudioPrefs(){
  try{
    const raw=globalThis.localStorage?.getItem(MASTER_AUDIO_STORAGE_KEY);
    if(!raw)return {muted:false,volume:1};
    const parsed=JSON.parse(raw);
    const volume=Number.isFinite(Number(parsed?.volume))?Math.max(0,Math.min(1,Number(parsed.volume))):1;
    return {muted:Boolean(parsed?.muted),volume};
  }catch{return {muted:false,volume:1};}
}
function saveMasterAudioPrefs(){
  try{
    globalThis.localStorage?.setItem(MASTER_AUDIO_STORAGE_KEY,JSON.stringify({
      muted:Boolean(nativeAudio.masterMuted),
      volume:Number(nativeAudio.masterVolume??1),
    }));
  }catch{}
}
const initialMasterAudio=loadMasterAudioPrefs();
nativeAudio.setMasterVolume(initialMasterAudio.volume);
nativeAudio.setMasterMuted(initialMasterAudio.muted);
function syncMasterAudioControls(){
  const toggle=document.getElementById('audio-toggle');
  if(toggle)toggle.textContent=nativeAudio.masterMuted?'소리 끄기':'소리 켜기';
  const slider=document.getElementById('audio-volume');
  if(slider)slider.value=String(Math.round((nativeAudio.masterVolume??1)*100));
  const blurMute=document.getElementById('audio-mute-blur');
  if(blurMute)blurMute.checked=Boolean(optionsManager.settings.muteOnBlur);
}
function applyAudioSettings(){nativeAudio.applyOptions(optionsManager.settings);syncMasterAudioControls();}
if (typeof window !== 'undefined') window.__applyAudioSettings = applyAudioSettings;
function openOptionsDialog(){
  renderNativeOptionsDialog(game,optionsManager,{
    localizeText:(id,fallback)=>text(id,fallback),
    playUiSound:event=>nativeAudio.playUiSound(event),
    onClose:()=>{if(screen==='lobby')renderLobby();else if(screen==='room')updateLobbyChat(state?.game?.messages??[]);applyAudioSettings();},
    onAudioChange:()=>applyAudioSettings(),
    onBlockChange:()=>{if(screen==='lobby'||screen==='room')updateLobbyChat(state?.game?.messages??[]);},
    onBlockAdd:name=>handleServerBlockAdd(name),
    onBlockDelete:name=>handleServerBlockDelete(name),
    onAlert:msg=>messageDialog(msg)
  });
}
function bgmStateForScreen(s){
  if(s==='login'||s==='world'||s==='channels')return 'login';
  if(s==='lobby'||s==='create')return 'lobby';
  if(s==='room')return 'room';
  if(s==='sector'){
    const sec=state?.game?.sector;
    if(['ended','result'].includes(sec?.phase))return sec.outcome==='clear'?'sector_win':'sector_lose';
    if(!sec||sec.phase==='loading')return 'sector_loading';
    return 'sector_playing';
  }
  return 'login';
}
function selectMusic(){
  applyAudioSettings();
  const bgmState=bgmStateForScreen(screen);
  if(bgmState==='sector_loading'){nativeAudio.bgmManager.stop();return;}
  if(screen==='sector'&&bgmState==='sector_playing')return;
  nativeAudio.bgmManager.transition(bgmState).catch(()=>{});
}
const audioToggle=document.getElementById('audio-toggle');
const audioVolume=document.getElementById('audio-volume');
const audioMuteBlur=document.getElementById('audio-mute-blur');
syncMasterAudioControls();
if(audioToggle){
  audioToggle.onclick=()=>{
    nativeAudio.setMasterMuted(!nativeAudio.masterMuted);
    saveMasterAudioPrefs();
    syncMasterAudioControls();
    nativeAudio.unlock();
  };
}
if(audioVolume){
  audioVolume.oninput=()=>{
    const volume=Math.max(0,Math.min(1,Number(audioVolume.value)/100));
    if(volume>0&&nativeAudio.masterMuted)nativeAudio.setMasterMuted(false);
    nativeAudio.setMasterVolume(volume);
    saveMasterAudioPrefs();
    syncMasterAudioControls();
    nativeAudio.unlock();
  };
}
if(audioMuteBlur){
  audioMuteBlur.onchange=()=>{
    optionsManager.settings.muteOnBlur=audioMuteBlur.checked?1:0;
    optionsManager.save();
    applyAudioSettings();
  };
}
let debugMenuPanel=null,debugMenuSummary=null,debugMenuMessage=null,debugLevelInput=null,debugGigasInput=null,debugCoinsInput=null,debugInfHpInput=null,debugOneHitInput=null,debugItemBrowser=null,debugStatRows=[],debugCheatsRow=null;
function getDebugModuleConfig(){
  const mod=netConfig?.modules?.['debug-mode'];
  return mod?.enabled?(mod.config??{}):null;
}
function isDebugModeAvailable(){
  const cfg=getDebugModuleConfig();
  if(!cfg)return false;
  if(cfg.allowAllPlayers)return true;
  if(state?.username){
    return typeof state.debugAllowed==='boolean'
      ?state.debugAllowed
      :Boolean(state.isAdmin||(cfg.allowGmAccounts!==false&&state.isGm));
  }
  return !netConfig?.publicPlay;
}
async function requestDebugMod(endpoint,input={}){
  const headers={'Content-Type':'application/json'};
  if(sessionToken)headers['x-bots-session']=sessionToken;
  const response=await fetch('/api/mods/debug-mode/'+endpoint,{method:'POST',headers,body:JSON.stringify(input)});
  const result=await response.json().catch(()=>({}));
  if(!response.ok){
    if(response.status===401){
      forceReturnToLogin();
      throw Error(result.reason==='overlapping-login'?OVERLAPPING_LOGIN_TEXT:(result.error??'Please log in'));
    }
    if(response.status===404||result.code==='MODULE_DISABLED'||result.code==='MOD_ROUTE_NOT_FOUND'){
      if(netConfig?.modules)delete netConfig.modules['debug-mode'];
      debugMenu.resetCheats();
      debugMenu.close();
      sectorView?.setDebugCheats({infiniteHp:false,oneHitKill:false});
      syncDebugMenu();
    }
    const err=Error(result.error??'Debug mode unavailable');
    if(result.code)err.code=result.code;
    throw err;
  }
  return result;
}
function syncDebugMenu(){
  if(!debugMenuPanel)return;
  if(!isDebugModeAvailable()){
    if(debugMenu.isOpen())debugMenu.close();
    debugMenu.resetCheats();
    sectorView?.setDebugCheats({infiniteHp:false,oneHitKill:false});
    debugMenuPanel.hidden=true;
    return;
  }
  const open=debugMenu.isOpen();
  debugMenuPanel.hidden=!open;
  if(!open)return;
  const cfg=getDebugModuleConfig()??{};
  for(const rowEl of debugStatRows)rowEl.hidden=cfg.allowStatAdjust===false;
  if(debugCheatsRow)debugCheatsRow.hidden=cfg.allowCombatCheats===false;
  if(debugItemBrowser?.root)debugItemBrowser.root.hidden=cfg.allowItemGrant===false;
  const ch=state?.game?.character;
  const hasChar=Boolean(state?.game?.connected&&ch);
  const netM=debugMenu.getNetMetrics?.();
  const netInfo=netM?.authoritative
    ?` · Net ${netM.transportMode} RTT ${netM.rttMs}ms Jitter ${netM.jitterMs}ms Loss ${netM.packetLossPct}% Reconcile ${netM.reconciliationCount??0}`
    :'';
  const gmTag=state?.isGm?' [GM]':'';
  debugMenuSummary.textContent=hasChar
    ?`${ch.name}${gmTag} · Lv ${ch.level} · HP ${ch.hp} · Gigas ${ch.gigas?.toLocaleString()??0} · Coins ${state.game?.coins??'-'} [${screen}]${netInfo}`
    :`Not loaded in channel [${screen}]${gmTag}`;
  for(const btn of debugMenuPanel.querySelectorAll('button[data-dbg-requires-char]'))btn.disabled=!hasChar;
  debugItemBrowser?.sync();
  const cheats=debugMenu.getCheats();
  if(debugInfHpInput)debugInfHpInput.checked=cheats.infiniteHp;
  if(debugOneHitInput)debugOneHitInput.checked=cheats.oneHitKill;
}
async function applyDebugAdjustment(op,value){
  if(debugMenuMessage){debugMenuMessage.textContent='Updating...';debugMenuMessage.className='debug-menu-msg';}
  try{
    state=await requestDebugMod('adjust',{op,value:Math.trunc(Number(value))});
    if(screen==='lobby'&&!modal)renderLobby();
    else if(screen==='room'&&!modal)updateRoom();
    else if(screen==='shop'&&!modal)await renderShop();
    else if(screen==='myinfo'&&!modal)await renderMyInfo();
    if(debugMenuMessage){debugMenuMessage.textContent='Updated.';debugMenuMessage.className='debug-menu-msg ok';}
  }catch(error){
    if(debugMenuMessage){debugMenuMessage.textContent=error.message||'Debug adjust failed';debugMenuMessage.className='debug-menu-msg err';}
  }
  syncDebugMenu();
}
async function syncServerDebugCheats(cheats){
  if(!state?.username)return;
  try{
    state=await requestDebugMod('cheats',cheats);
    if(debugMenuMessage&&debugMenu.isOpen()){debugMenuMessage.textContent='Updated.';debugMenuMessage.className='debug-menu-msg ok';}
  }catch(error){
    if(state?.debugCheats)debugMenu.syncCheats(state.debugCheats);
    sectorView?.setDebugCheats(debugMenu.getCheats());
    if(debugMenuMessage){debugMenuMessage.textContent=error.message||'Debug cheats failed';debugMenuMessage.className='debug-menu-msg err';}
    syncDebugMenu();
  }
}
const debugMenu=createDebugMenuController({
  isEnabled:isDebugModeAvailable,
  onOpenChange:()=>{syncDebugMenu();},
  onCheatsChange:cheats=>{sectorView?.setDebugCheats(cheats);syncDebugMenu();void syncServerDebugCheats(cheats);},
  onAdjust:applyDebugAdjustment,
});
{
  debugMenuPanel=$('aside',{id:'debug-menu',className:'debug-menu',hidden:true});
  debugMenuPanel.setAttribute('role','region');debugMenuPanel.setAttribute('aria-label','Developer Debug Menu');
  debugMenuPanel.addEventListener('keydown',event=>{if(event.key!=='F2')event.stopPropagation();});
  const header=$('div',{className:'debug-menu-head'});
  header.append($('strong',{textContent:'Dev Debug (F2)'}));
  const closeBtn=$('button',{type:'button',textContent:'×',className:'debug-menu-close'});
  closeBtn.setAttribute('aria-label','Close debug menu');closeBtn.onclick=()=>debugMenu.close();
  header.append(closeBtn);
  debugMenuSummary=$('div',{className:'debug-menu-summary'});
  debugMenuMessage=$('div',{className:'debug-menu-msg'});
  const mkBtn=(labelText,onClick,requiresChar=true)=>{
    const b=$('button',{type:'button',textContent:labelText});
    if(requiresChar)b.dataset.dbgRequiresChar='1';
    b.onclick=()=>void onClick();
    return b;
  };
  const lvRow=$('div',{className:'debug-menu-row'});
  debugLevelInput=$('input',{type:'number',min:'1',max:'125',value:'10','aria-label':'Custom level'});
  lvRow.append(
    mkBtn('+1 Lv',()=>debugMenu.adjust('add-level',1)),
    mkBtn('+10 Lv',()=>debugMenu.adjust('add-level',10)),
    debugLevelInput,
    mkBtn('Set Lv',()=>debugMenu.adjust('set-level',debugLevelInput.value))
  );
  const gRow=$('div',{className:'debug-menu-row'});
  debugGigasInput=$('input',{type:'number',min:'0',max:'999999999',value:'50000','aria-label':'Custom Gigas'});
  gRow.append(
    mkBtn('+10k G',()=>debugMenu.adjust('add-gigas',10000)),
    mkBtn('+100k G',()=>debugMenu.adjust('add-gigas',100000)),
    debugGigasInput,
    mkBtn('+Gigas',()=>debugMenu.adjust('add-gigas',debugGigasInput.value))
  );
  const cRow=$('div',{className:'debug-menu-row'});
  debugCoinsInput=$('input',{type:'number',min:'0',max:'999999999',value:'5000','aria-label':'Custom Coins'});
  cRow.append(
    mkBtn('+1k C',()=>debugMenu.adjust('add-coins',1000)),
    mkBtn('+10k C',()=>debugMenu.adjust('add-coins',10000)),
    debugCoinsInput,
    mkBtn('+Coins',()=>debugMenu.adjust('add-coins',debugCoinsInput.value))
  );
  const sRow=$('div',{className:'debug-menu-cheats'});
  const infLbl=$('label',{});debugInfHpInput=$('input',{type:'checkbox'});
  debugInfHpInput.onchange=()=>debugMenu.setCheat('infiniteHp',debugInfHpInput.checked);
  infLbl.append(debugInfHpInput,document.createTextNode(' Infinite HP (Sector)'));
  const ohkLbl=$('label',{});debugOneHitInput=$('input',{type:'checkbox'});
  debugOneHitInput.onchange=()=>debugMenu.setCheat('oneHitKill',debugOneHitInput.checked);
  ohkLbl.append(debugOneHitInput,document.createTextNode(' 1-Hit Kill Enemies (Sector)'));
  sRow.append(infLbl,ohkLbl);
  debugItemBrowser=createDebugItemBrowser({
    loadCatalogue:async()=> (await catalog()).data,
    iconAsset:path=>manifest&&source(path),
    drawIcon:itemIconNode,
    canGrant:()=>Boolean(state?.game?.connected&&state.game.character&&!state.game.room&&['lobby','myinfo','shop'].includes(screen)),
    grantItem:async itemId=>{
      state=await requestDebugMod('grant-item',{itemId});
      const slot=state.debugGrantedSlot;
      if(!modal&&screen==='myinfo')void renderMyInfo().catch(error=>message(error.message));
      if(!modal&&screen==='shop')void renderShop().catch(error=>message(error.message));
      syncDebugMenu();
      return slot;
    },
  });
  debugStatRows=[lvRow,gRow,cRow];
  debugCheatsRow=sRow;
  debugMenuPanel.append(header,debugMenuSummary,lvRow,gRow,cRow,sRow,debugMenuMessage,debugItemBrowser.root);
  document.body?.append(debugMenuPanel);
  window.addEventListener('keydown',event=>{debugMenu.handleKeyDown(event);});
  syncDebugMenu();
}
window.addEventListener('keydown',event=>{
  if(screen==='lobby'||screen==='room')handleControlHelpKey(event,toggleStageControlHelp);
});

function popup(path,x,y,title){roomPopup?.remove();roomPopup=$('div',{className:'ui-modal room-popup'});roomPopup.setAttribute('role','dialog');roomPopup.setAttribute('aria-label',title);game.append(roomPopup);image(path,x,y,undefined,undefined,roomPopup);return roomPopup;}
function closeRoomPopup(){roomPopup?.remove();roomPopup=null;const chat=document.getElementById('chat-entry');if(chat)focusNativeEdit(chat);}
function selectBox(section,choices,value,name,{onChange,parent=game,disabled=false,placeholder='',fieldColor='#ffffff'}={}){
  const layout=nativeDropdownLayout(manifest.layouts.dropdownlist.sections[section]);
  const {editRect,arrow:arrowSpec,maxPage,listWidth,rowHeight,textInset,scrollBarArea,scrollUp,scrollDown,scrollBar}=layout;
  const [x,y,right,bottom]=editRect;
  const root=$('div',{className:'bitmap-select'});
  const popupWrap=$('div',{className:'bitmap-select-popup',hidden:true});
  const menu=$('div',{className:'bitmap-select-options'});
  menu.setAttribute('role','group');menu.setAttribute('aria-label',name);
  const menuRect=nativeDropdownMenuRect(layout,choices.length);
  position(menu,menuRect);
  const field=$('button',{type:'button',className:'bitmap-select-field',disabled});
  position(field,editRect);
  const line=createUiText({color:fieldColor,valign:'center'});
  field.append(line.root);
  popupWrap.append(menu);
  let syncScrollbar=()=>{};
  const hasScrollbar=Boolean(scrollUp&&scrollDown&&scrollBar&&scrollBarArea[3]>scrollBarArea[1]&&choices.length>maxPage);
  if(hasScrollbar){
    const [,trackTop,,trackBottom]=scrollBarArea;
    const thumbTravel=trackBottom-trackTop;
    const thumbHeight=scrollBar.rect[3]-scrollBar.rect[1];
    const max=()=>Math.max(0,choices.length*rowHeight-maxPage*rowHeight);
    const scrollTo=next=>{
      const limit=max();
      const clamped=Math.min(limit,Math.max(0,next));
      menu.scrollTop=Math.min(limit,Math.round(clamped/rowHeight)*rowHeight);
      syncScrollbar();
    };
    const track=$('div',{className:'bitmap-select-track'});
    position(track,[scrollBar.rect[0],trackTop,scrollBar.rect[2],trackBottom+thumbHeight]);
    track.addEventListener('pointerdown',event=>{
      if(event.button!==0||!max())return;
      const box=track.getBoundingClientRect();
      const ratio=box.height>0?Math.max(0,Math.min(1,(event.clientY-box.top)/box.height)):0;
      scrollTo(ratio*max());
    });
    const up=sprite(scrollUp,()=>scrollTo(menu.scrollTop-rowHeight),{parent:popupWrap,ariaLabel:'Scroll '+name.toLowerCase()+' up',unclipped:true});
    const down=sprite(scrollDown,()=>scrollTo(menu.scrollTop+rowHeight),{parent:popupWrap,ariaLabel:'Scroll '+name.toLowerCase()+' down',unclipped:true});
    const thumb=sprite(scrollBar,null,{parent:popupWrap,ariaLabel:name+' scrollbar',unclipped:true});
    if(thumb){
      thumb.classList.add('native-listbox-thumb');
      thumb.setAttribute('role','scrollbar');
      thumb.setAttribute('aria-orientation','vertical');
      thumb.setAttribute('aria-valuemin','0');
      let drag=null;
      thumb.addEventListener('pointerdown',event=>{
        if(event.button!==0||!max())return;
        drag={id:event.pointerId,y:event.clientY,top:menu.scrollTop,scale:thumb.getBoundingClientRect().height/thumbHeight};
        thumb.setPointerCapture(event.pointerId);
      });
      thumb.addEventListener('pointermove',event=>{
        if(drag?.id!==event.pointerId||!drag.scale)return;
        scrollTo(drag.top+(event.clientY-drag.y)*max()/(thumbTravel*drag.scale));
      });
      thumb.addEventListener('lostpointercapture',()=>{drag=null;});
    }
    syncScrollbar=()=>{
      const limit=max(),top=menu.scrollTop;
      if(thumb){
        thumb.style.top=nativeDropdownThumbTop(layout,top,limit)+'px';
        thumb.setAttribute('aria-valuemax',String(limit));
        thumb.setAttribute('aria-valuenow',String(Math.round(top)));
      }
      up?.setDisabled?.(top<=0);
      down?.setDisabled?.(top>=limit);
    };
    menu.addEventListener('scroll',syncScrollbar);
    for(const control of [menu,track,up,down,thumb].filter(Boolean)){
      control.addEventListener('wheel',event=>{
        if(!event.deltaY)return;
        event.preventDefault();
        scrollTo(menu.scrollTop+Math.sign(event.deltaY)*rowHeight);
      },{passive:false});
    }
    popupWrap.append(track);
  }
  popupWrap.addEventListener('mousedown',event=>{
    if(!event.target.closest('button'))event.preventDefault();
  });
  function focusOption(button){
    if(!button)return;
    button.focus({preventScroll:true});
    const top=button.offsetTop,optBottom=top+button.offsetHeight;
    if(top<menu.scrollTop)menu.scrollTop=top;
    else if(optBottom>menu.scrollTop+menu.clientHeight)menu.scrollTop=optBottom-menu.clientHeight;
    syncScrollbar();
  }
  const setOpen=open=>{
    popupWrap.hidden=!open;
    field.setAttribute('aria-expanded',String(open));
    if(open){
      focusOption(buttons[choices.indexOf(selected)]??buttons[0]);
      syncScrollbar();
    }
  };
  const toggle=()=>{
    if(disabled)return;
    setOpen(popupWrap.hidden);
  };
  field.onclick=toggle;
  const arrow=sprite(arrowSpec,toggle,
    {parent:root,disabled,ariaLabel:'Choose '+name.toLowerCase(),unclipped:true});
  if(arrow)arrow.style.pointerEvents='auto';
  root.append(field,popupWrap);
  parent.append(root);
  let selected;
  const buttons=[];
  function setValue(next){
    selected=next==null?undefined:choices.find(choice=>choice.value===Number(next));
    const label=selected?.label??placeholder;
    line.draw(label,3,0,right-x-3,bottom-y);
    field.setAttribute('aria-label',label?name+', '+label:name);
    buttons.forEach((btn,index)=>btn.classList.toggle('selected',choices[index]===selected));
  }
  for(const {value:choiceValue,label:choiceLabel,color:choiceColor} of choices){
    const button=$('button',{type:'button'});
    button.style.height=rowHeight+'px';
    const option=createUiText({color:choiceColor??'#ffffff',valign:'center'});
    option.draw(choiceLabel,textInset,0,listWidth-textInset,rowHeight);
    button.append(option.root);
    button.onclick=()=>{
      setValue(choiceValue);setOpen(false);field.focus({preventScroll:true});
      if(onChange){nativeAudio.playUiSound('SMALL_BUTTON_CLICK');onChange(choiceValue);}
    };
    menu.append(button);
    buttons.push(button);
  }
  root.addEventListener('focusout',event=>{
    if(!root.contains(event.relatedTarget))setOpen(false);
  });
  root.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!popupWrap.hidden){
      setOpen(false);field.focus({preventScroll:true});event.preventDefault();return;
    }
    const direction={ArrowDown:1,ArrowUp:-1}[event.key];
    if(direction&&buttons.length){
      if(popupWrap.hidden)setOpen(true);
      const current=buttons.indexOf(event.target);
      focusOption(buttons[Math.max(0,Math.min(buttons.length-1,current+direction))]);
      event.preventDefault();
    }
  });
  field.setAttribute('aria-expanded','false');
  Object.defineProperty(root,'value',{get:()=>selected?.value,set:setValue});
  setValue(value);
  return root;
}
function renderCreateRoom(){
  const panel=popup('data/ui/ui_216.tga',185,131,'Create a room');
  const name=field(row('lobby','Sub EditBox(Create Game)','Name'),{value:text(352,"%s 's room").replace('%s',state.game.character.name),maxLength:26,label:'Room name',parent:panel});
  const password=field(row('lobby','Sub EditBox(Create Game)','Password'),{type:'password',maxLength:10,label:'Room password',parent:panel});
  name.style.color=password.style.color='#000';password.autocomplete='off';
  const rules=mode===0?[{value:0,label:text(348,'Individual battle')},{value:1,label:text(349,'Team battle')}]:[{value:mode===1?2:3,label:text(mode===1?350:351,mode===1?'Sector battle':'Base battle')}];
  const rule=selectBox('1. Lobby - CreateRoom (GameRule)',rules,rules[0].value,'Game rule',{parent:panel,fieldColor:'#000000'});
  // 0x505250/0x505d40/0x505e70 never initialize, draw, or read a Max Level dropdown.
  const submit=()=>{if(getNativeNameByteLength(name.value)<4)return message(text(211,'Room names must be at least 4 characters long.'));return quiet(async()=>{state=await request('room-create',{name:name.value,password:password.value,rule:Number(rule.value),maxLevel:0});password.value='';renderRoom();});};
  name.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit();}});
  sprite(row('lobby','Sub Button (Create Game)','Ok'),submit,{parent:panel,ariaLabel:'Create room'});
  sprite(row('lobby','Sub Button (Create Game)','Cancel'),closeRoomPopup,{parent:panel,ariaLabel:'Cancel room creation'});
  focusNativeEdit(name);
}
function renderChangePassword(){
  const panel=popup('data/ui/ui_217.tga',184,167,'Change room password');
  const password=field(row('lobby','Sub EditBox(Join Game)','Password'),{type:'password',maxLength:10,label:'New password',parent:panel});
  password.style.color='#000';password.autocomplete='off';
  const submit=()=>quiet(async()=>{
    state=await request('room-update',{password:password.value});
    closeRoomPopup();
    updateRoom();
    message(text(361,'The password has been changed.'));
  });
  password.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();submit();}});
  sprite(row('lobby','Sub Button (Join Game)','Ok'),submit,{parent:panel,ariaLabel:'Confirm password'});
  sprite(row('lobby','Sub Button (Join Game)','Cancel'),closeRoomPopup,{parent:panel,ariaLabel:'Cancel password change'});
  focusNativeEdit(password);
}
function joinListedRoom(room){
  const submit=password=>quiet(async()=>{state=await request('room-join',{number:room.number,password});renderRoom();});
  if(!room.locked)return submit('');
  const panel=popup('data/ui/ui_217.tga',184,167,'Join a room');
  const password=field(row('lobby','Sub EditBox(Join Game)','Password'),{type:'password',maxLength:10,label:'Join room password',parent:panel,onEnter:()=>submit(password.value)});password.style.color='#000';password.autocomplete='off';
  sprite(row('lobby','Sub Button (Join Game)','Ok'),()=>submit(password.value),{parent:panel,ariaLabel:'Join room'});
  sprite(row('lobby','Sub Button (Join Game)','Cancel'),closeRoomPopup,{parent:panel,ariaLabel:'Cancel room join'});
  focusNativeEdit(password);
}
async function roomPreview(mount,type,width,height,slotIndex=null,options={}){
  const generation=modelGeneration;
  const isCurrent=()=>screen==='room'&&generation===modelGeneration&&mount.isConnected&&(options.isCurrent?.()??true);
  try{
    const [{showCharacter,createSharedPreviewHost},cat]=await Promise.all([import('./client-model.js'),catalog().catch(()=>null)]);
    if(!isCurrent())return;
    roomPreviewHost??=createSharedPreviewHost();
    const cameraSlot=slotIndex!=null?(ROOM_PLAYER_CAMERA_SLOTS[slotIndex]??ROOM_PLAYER_CAMERA_SLOTS[5]):8;
    const preview=await showCharacter(mount,['hs','az','gr'][type-1]??'hs',{
      width,height,slot:cameraSlot,interactive:slotIndex==null,parts:options.parts,equipment:Array.isArray(options.equipment)?previewParts(options.equipment,type):options.equipment,transformed:options.transformed,
      partMaterialModes:previewPartMaterialModes(options.equipment,cat?.items),
      // Room records carry the same 19 ids as BotClass.getEquipAll (parts, gear, pack, coin).
      gear:options.gear??equippedGear(roomGearRecord(options.equipment)),
      getEmote:options.player?()=>roomEmotes.forPlayer(options.player):undefined,
      sharedHost:roomPreviewHost
    });
    if(!isCurrent())preview.dispose();
    else{roomModels.add(preview);return preview;}
  }catch{if(isCurrent())mount.replaceChildren();}
  return null;
}
async function renderSector(){
  const sector=state.game?.sector;
  if(!sector)return renderRoom();
  const prior=game.querySelector('.sector-entry-hold');
  let hold=prior?.cloneNode(true)??null;
  if(!hold){
    hold=$('div',{className:'sector-entry-hold'});
    if(screen==='room'){
      const snapshot=$('div',{className:'sector-entry-room'});
      for(const child of game.children){
        if(child.matches('.ui-modal,.room-popup,.mod-overlay-root'))continue;
        snapshot.append(child.cloneNode(true));
      }
      snapshot.querySelectorAll('canvas,video,iframe').forEach(node=>node.remove());
      snapshot.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
      snapshot.inert=true;hold.append(snapshot);
    }
    hold.setAttribute('aria-hidden','true');
  }
  clear('sector');const generation=modelGeneration;game.append(hold);
  const rule=state.game.room?.rule??sector.rule??2;
  const tableKey=rule===2?'planet':rule===3?'base':'battle';
  const mount=$('div',{className:'sector-mount'});game.append(mount);status.textContent='불러오는 중: '+(mapCatalog[tableKey]?.records?.find(r=>r.wireId===sector.map)?.name??'Sector')+'…';
  try{const [{createSector},cat]=await Promise.all([import('./sector.js'),catalog()]);if(screen!=='sector'||generation!==modelGeneration)return;
    if(!state.game.sector)return renderRoom();
    if(state.game.sector.run!==sector.run)return renderSector();
    // 47ddc0 selects the character-sheet cache for the local slot. The room
    // stat record is the remote-player branch; its zeros must not replace ours.
    const me=state.game.room.players.find(p=>p.slot===state.game.room.ownSlot);
    const character={...state.game.character};
    const killReports=[];
    const mapRecord=mapCatalog[tableKey].records.find(record=>record.wireId===state.game.sector.map)??mapCatalog[tableKey].records[0];
    let assetsReady=false,appliedOutcome=null;
    const reportPeerLoaded=()=>{
      if(assetsReady&&state.game.room?.players.length>1)matchSocket.send(encodePlayerLoadedPacket(me.slot));
    };
    const applyServerState=(nextState,welcome)=>{
      if(screen!=='sector'||generation!==modelGeneration)return;
      const prevSector=state?.game?.sector;
      const cur=nextState.game?.sector;
      if(cur?.run===sector.run&&cur.phase==='loading'&&prevSector?.phase!=='loading')return;
      state=nextState;
      if(!cur){renderRoom();return;}
      if(cur.run!==sector.run){void renderSector();return;}
      if(state.game.room?.players)view.updateRoomPlayers(state.game.room.players);
      if(cur.loadedSlots?.length)view.updateLoadedSlots(cur.loadedSlots);
      if(['ended','result'].includes(cur.phase)&&nativeAudio.bgmManager.currentState!==bgmStateForScreen('sector')){
        selectMusic();
      }
      if(!assetsReady)return;
      if(cur.phase!=='loading')view.start(cur.playStartedAt,cur.timeLimitSeconds,cur.deathReadyAt,
        cur.phase==='result'?cur.outcome:null,cur.phase);
      if(cur.outcome&&cur.outcome!==appliedOutcome){
        view.applyServerOutcome(cur.outcome);
        appliedOutcome=cur.outcome;
      }
      if(cur.drops?.length)view.announceDrops(cur.drops,cur.recoveryEpoch);
      view.updateLuckyBanner(cur.luckyStartedAt);
      view.confirmNpcDefeats(cur.confirmedKillIds,cur.confirmedKillForms);
      view.applyLifeState(cur);
      if(welcome){
        reportPeerLoaded();
        if(netConfig?.authoritativeMatches)view.handleWsReconnect?.();
        else view.refreshMatchPoses();
      }
      view.updateChat(cur.chat);
      view.updateItemAwards(cur.itemAwards);
      if(cur.phase==='result'&&!game.querySelector('.sector-result')){
        renderSectorResult(cur,cat);
      }
    };
    const view=createSector(mount,{onFirstFrame:()=>{if(screen==='sector'&&generation===modelGeneration)hold.remove();},character,roomPlayer:me,roomPlayers:state.game.room?.players??[me],rule,matchSeed:sector.seed??0,mapRecord,equipment:state.game.equipment??null,itemCatalogue:cat.items,matchTimerRecord:mapRecord,optionsManager,audio:nativeAudio,onStatus:value=>{status.textContent=koText(value);},
      onBlockAdd:name=>handleServerBlockAdd(name),
      onBlockDelete:name=>handleServerBlockDelete(name),
      netConfig,
      sendMatchSignal:obj=>matchSocket.send(JSON.stringify(obj)),
      onNetMetrics:metrics=>{
        debugMenu.setNetMetrics(metrics);
        syncDebugMenu();
        if(metrics?.rttMs!=null&&state?.game?.room){
          roomSlotRtts={...(roomSlotRtts??{}),[state.game.room.ownSlot]:metrics.rttMs};
        }
      },
      inGuild:Boolean(character.guild||state.game?.guild?.status===2),
      whisperSession,
      getChatTargets:()=>{
        const g=state.game,own=(g?.character?.name??'').toLowerCase(),names=new Map();
        const add=p=>{
          const name=String(typeof p==='string'?p:(p?.name??'')).trim(),k=name.toLowerCase();
          if(k&&k!==own&&!names.has(k))names.set(k,name);
        };
        for(const partner of whisperSession.recentPartners)add(partner);
        for(const p of g?.room?.players??[])add(p);
        const friends=[...(g?.friends??[])].sort((a,b)=>Number(Boolean(b?.online))-Number(Boolean(a?.online)));
        let friendCount=0;
        for(const f of friends){
          const before=names.size;add(f);
          if(names.size>before&&++friendCount>=10)break;
        }
        return {inGuild:Boolean(g?.character?.guild||g?.guild?.status===2),names:[...names.values()]};
      },
      debugCheats:debugMenu.getCheats(),
      initialConnectedSlots:matchSocketOffline?null:(connectedRoomSlots??undefined),
      initialLoadedSlots:sector.loadedSlots??[],
      sendMatchPacket:matchSocket.send,
      sendMatchRecovery:(snapshot,targetSlot)=>matchSocket.send(JSON.stringify({
        type:'sector-recovery',run:sector.run,targetSlot,state:snapshot,
      })),
      renderAbilityIcon:(id,rect,parent)=>{
        const item=cat.items.get(id),node=itemIconNode(item,rect,parent);
        if(node){node.setAttribute('role','img');node.setAttribute('aria-label',item.name);node.title=item.name;}
        return node;
      },
      onDeathCheck:async()=>{
        if(netConfig?.authoritativeMatches)return state?.game?.sector;
        const next=await request('sector-death-check',{run:sector.run});
        return next.game.sector;
      },
      onTerminal:async(outcome,hitCredit,winnerTeam)=>{
        if(netConfig?.authoritativeMatches)return state?.game?.sector;
        await Promise.all(killReports);
        const next=await request('sector-finish',{run:sector.run,outcome,hitCredit,winnerTeam});
        if(screen!=='sector'||generation!==modelGeneration)return;
        const selected=selectTerminalMatchState(state,next,sector.run);
        if(selected===state)return state.game?.sector;
        const reply=selected.game?.sector;
        if(reply?.run!==sector.run){applyServerState(selected);return;}
        state=selected;selectMusic();return reply;
      },
      onKill:report=>{
        if(netConfig?.authoritativeMatches)return Promise.resolve(state);
        const pending=request('sector-kill',{run:sector.run,...report});killReports.push(pending.catch(()=>{}));return pending;
      },
      onNetSysState:report=>{
        if(netConfig?.authoritativeMatches)return Promise.resolve(state);
        return request('sector-net-sys-state',{run:sector.run,...report});
      },
      onPickup:async drop=>{
        if(netConfig?.authoritativeMatches)return state;
        const next=await request('sector-pickup',{run:sector.run,...drop});
        const reply=next.game?.sector;
        if(screen==='sector'&&generation===modelGeneration&&reply?.run===sector.run){
          view.updateChat(reply.chat);
          view.updateItemAwards(reply.itemAwards);
        }
        return next;
      },
      onChat:async(message,mode='all',recipient=null,macroKey=null)=>{
        const next=await request('sector-chat',{message,mode,recipient,macroKey});
        if(screen==='sector'&&generation===modelGeneration){
          state=selectNewerClientState(state,next);
          view.updateChat(state.game?.sector?.chat??next.game.sector.chat);
        }
      },
      onRevival:()=>request('sector-revival',{run:sector.run}),
      onHpPack:()=>request('sector-hp-pack',{run:sector.run}),
      onResults:async summary=>{
        const next=await request('sector-result',{run:sector.run,playerKills:summary?.playerKills??null});
        if(screen!=='sector'||generation!==modelGeneration)return;
        state=next;
      syncServerBlockedUsers(state);
        if(!state.game.sector)return renderRoom();
        renderSectorResult(state.game.sector,cat,summary);
      },
      onExit:()=>quiet(async()=>{state=await request('room-leave');renderLobby();})});
    view.updateChat(sector.chat,{historyOnly:true});
    view.__onServerEvent=applyServerState;
    sectorView=view;
    for(const bytes of pendingSectorPackets.splice(0))view.applyMatchPacket(bytes);
    if(matchSocketOffline)view.updateConnectedSlots(null);
    else if(connectedRoomSlots)view.updateConnectedSlots(connectedRoomSlots);
    await view.ready;if(screen!=='sector'||generation!==modelGeneration)return;
    assetsReady=true;
    if(matchSocketOffline)view.updateConnectedSlots(null);
    else if(connectedRoomSlots)view.updateConnectedSlots(connectedRoomSlots);
    reportPeerLoaded();
    const beforeLoading=state;
    let next=state;
    if(state.game.sector.phase==='loading'){
      const reply=await request('sector-loaded');
      if(screen!=='sector'||generation!==modelGeneration)return;
      // The room socket can deliver a newer roster or opening while the HTTP reply is in flight.
      next=state!==beforeLoading&&reply.game.sector?.phase==='loading'?state:reply;
    }
    if(next.game.sector?.phase==='ended'){
      next=await request('sector-result',{run:sector.run});
      if(screen!=='sector'||generation!==modelGeneration)return;
    }
    applyServerState(next);
    if(state.game.sector?.phase==='loading')status.textContent='다른 플레이어의 로딩을 기다리는 중…';
  }catch(error){if(screen==='sector'&&generation===modelGeneration){hold.remove();mount.style.visibility='visible';sectorView?.pause();message(error.message);}}
}
async function startRoomSector(){
  const next=await request('sector-start');
  if(screen!=='room')return;
  state=next;
  void renderSector();
}
function disposeResultAwardModels(){
  for(const preview of resultAwardModels)preview.dispose();
  resultAwardModels.clear();
  resultAwardPreviewHost?.dispose?.();
  resultAwardPreviewHost=null;
}
async function mountResultAwardPreview(mount,award,recipientPlayer,generation,{animationGroup=42,startTime=null}={}){
  if(!mount||!award||!recipientPlayer)return null;
  const isCurrent=()=>screen==='sector'&&generation===modelGeneration&&mount.isConnected;
  try{
    const {showCharacter,createSharedPreviewHost}=await import('./client-model.js');
    if(!isCurrent())return null;
    resultAwardPreviewHost??=createSharedPreviewHost();
    const type=recipientPlayer.type??1;
    const stem=['hs','az','gr'][type-1]??'hs';
    const cameraParams=createResultAwardCameraParams(award.cameraPreset);
    // Native 0x5b4250/0x5b2cf0 -> 0x4a3b50 + 0x4a8a60 always renders base parts + gear
    // on the base skeleton with looping group 42 (0x2a, win) or 43 (0x2b, lose).
    const preview=await showCharacter(mount,stem,{
      width:cameraParams.width,
      height:cameraParams.height,
      cameraParams,
      parts:['head','body','arm'],
      equipment:Array.isArray(recipientPlayer.equipment)?previewParts(recipientPlayer.equipment,type):recipientPlayer.equipment,
      gear:equippedGear(roomGearRecord(recipientPlayer.equipment)),
      transformed:false,
      animationGroup,
      startTime,
      interactive:false,
      sharedHost:resultAwardPreviewHost,
    });
    if(!isCurrent()){preview.dispose();return null;}
    resultAwardModels.add(preview);
    return preview;
  }catch{
    return null;
  }
}
function renderSectorResult(sector,cat,summary){
  disposeResultAwardModels();
  game.querySelector('.sector-result')?.remove();
  const generation=modelGeneration;
  const cleared=sector.outcome==='clear';
  const timedOut=sector.outcome==='timeout';
  const resultRule=sector.rule??state.game.room?.rule??2;
  const table=resultRule===2?mapCatalog.planet:resultRule===3?mapCatalog.base:mapCatalog.battle;
  const record0=table.records.find(r=>r.wireId===sector.map),name=record0?record0.name.replace(/^\[[^\]]*\]\s*/,'').replace(/-/g,' '):'Match';
  const title=cleared?koMapName(record0?.name??name)+' 클리어':timedOut?'시간 초과':koMapName(record0?.name??name)+' 패배';
  status.textContent=summary?`${title} · 적 ${summary.kills}마리 처치`:title;
  if(sector.phase==='result'){
    const overlay=$('div',{className:'sector-result'});
    const panel=$('div',{className:'sector-result-centered'});overlay.append(panel);
    const record=sector.result;
    panel.setAttribute('role','region');
    panel.setAttribute('aria-label',`${title}. Acquired Gigas ${record.gigas}. Points ${record.points}. Player kills ${record.playerKills}. Mob kills ${record.mobKills}. Total experience ${record.totalExp}. Play time ${sectorResultTime(record.elapsedMs)}.`);
    const resultImage=(name,rect,alt='')=>{
      const node=$('img',{src:`/assets/ui/gameui--ui_play_result_${name}.png`,alt});
      position(node,rect);panel.append(node);
    };
    const room=state.game.room,ownSlot=room?.ownSlot??0,player=room?.players.find(entry=>entry.slot===ownSlot);
    function resultHead(member,local,rect){
      const icon=sectorResultHeadIcon(member,local?equipment:null,local?state.game.character.type:null,cat.items);
      const node=atlasIconNode(icon,rect,panel);
      if(node){node.setAttribute('role','img');node.setAttribute('aria-label',icon.label);}
    }
    const rows=sector.resultRows;
    const activeAwards=sectorResultAwards(rows??[],resultRule,sector.resultMvpBonus??0,sector.resultSecondaryBonus??0,{
      showUnpaidBadges:(rows?.length??0)>=2&&(cleared||resultRule!==2),
    });
    const [offsetX,offsetY]=sectorResultPanelOffset(activeAwards.length>0);
    panel.style.transform=`translate(${offsetX}px,${offsetY}px)`;
    const awardClockStart=performance.now();
    for(const award of activeAwards){
      const animationGroup=sectorResultAwardAnimationGroup(award,{
        outcome:sector.outcome,
        rule:resultRule,
        ownSlot,
        ownPosition:player?.position??null,
      });
      const previewMount=$('div',{className:'sector-result-award-preview'});
      previewMount.dataset.cameraPreset=String(award.cameraPreset);
      previewMount.dataset.previewSlot=String(award.previewSlot);
      previewMount.dataset.recipientSlot=String(award.recipient.slot);
      previewMount.dataset.animationGroup=String(animationGroup);
      position(previewMount,[0,0,800,600]);
      panel.append(previewMount);
      const recipientPlayer=room?.players?.find(entry=>entry.slot===award.recipient.slot);
      void mountResultAwardPreview(previewMount,award,recipientPlayer,generation,{
        animationGroup,
        startTime:awardClockStart,
      });
    }
    resultImage(cleared?'smallwin':timedOut?'smallto':'smalllose',sectorResultLayout.outcome);
    
    resultImage('table',sectorResultLayout.table);
    resultImage('cashplus',sectorResultLayout.experience);
    const equipment=state.game.equipment;
    const atlases={0:'damfont1',1:'damfont2',3:'minidigit'};
    const drawGlyphs=list=>{
      for(const {digit,atlas,left,top,width,height} of list){
        const glyph=$('span',{className:'sector-result-glyph'});
        glyph.setAttribute('aria-hidden','true');
        Object.assign(glyph.style,{left:left+'px',top:top+'px',width:width+'px',height:height+'px',
          backgroundImage:`url("/assets/ui/gameui--ui_play_${atlases[atlas]}.png")`,
          backgroundSize:`${10*width}px ${atlas===3?height*2:height}px`,backgroundPosition:`-${digit*width}px 0`});
        panel.append(glyph);
      }
    };
    for(const award of activeAwards){
      resultImage(award.sprite,award.banner,award.label);
      
      const awardName=createUiText({className:'sector-result-name',valign:'center'});
      const [left,top,right,bottom]=award.name;
      awardName.draw(award.recipient.name,left,top-2,right-left,Math.max(18,bottom-top));panel.append(awardName.root);
      if(award.recipient.slot===ownSlot&&award.bonus!==0){
        resultImage('stamp',award.stamp,award.label+' bonus');
        drawGlyphs(sectorResultGlyphs(award.bonus,...award.center,20,23,0));
      }
    }
    if(!rows||rows.length<=1){
      resultImage('mytag',sectorResultLayout.localRow);
      if(record.levelUp)resultImage('lvuptag',sectorResultLayout.levelUp);
      // 5b4250 uses the row's place sprite and the room head IDs at +0x46 and +2.
      resultImage('mark_1st',sectorResultLayout.placement,'1st place');
      resultHead(player,true,sectorResultLayout.head);
      const name=createUiText({className:'sector-result-name',valign:'center'});
      const [left,top,right,bottom]=sectorResultLayout.name;
      name.draw(state.game.character.name,left,top,right-left,bottom-top);
      panel.append(name.root);
    }else{
      const shiftRect=(rect,dy)=>[rect[0],rect[1]+dy,rect[2],rect[3]+dy];
      for(const [rowIndex,rowData] of rows.slice(0,8).entries()){
        const dy=rowIndex*30;
        const roomMember=room?.players?.find(entry=>entry.slot===rowData.slot);
        if(rowData.slot===ownSlot)resultImage('mytag',shiftRect(sectorResultLayout.localRow,dy));
        if(rowData.levelUp)resultImage('lvuptag',shiftRect(sectorResultLayout.levelUp,dy));
        const teamMark=sectorResultTeamMark(room?.rule,rowData.position);
        if(teamMark)resultImage(teamMark,[335,219+dy,350,234+dy],(rowData.position&1)?'Red team':'Blue team');
        resultImage(ROOM_RANK_MARKS[rowIndex]??'mark_8th',shiftRect(sectorResultLayout.placement,dy),`${rowIndex+1}${rowIndex===0?'st':rowIndex===1?'nd':rowIndex===2?'rd':'th'} place`);
        resultHead(roomMember,rowData.slot===ownSlot,shiftRect(sectorResultLayout.head,dy));
        const name=createUiText({className:'sector-result-name',valign:'center'});
        const [left,top,right,bottom]=shiftRect(sectorResultLayout.name,dy);
        name.draw(rowData.name,left,top,right-left,bottom-top);
        panel.append(name.root);
        if(rowData.dead)resultImage('stamp',[512,219+dy,524,231+dy],'Defeated');
        if(rowData.slot!==ownSlot)drawGlyphs(sectorResultRowNumbers(rowData,rowIndex));
      }
    }
    drawGlyphs(sectorResultNumbers(record,Math.max(0,rows?.findIndex(row=>row.slot===ownSlot)??0)));
    game.append(overlay);
  }
}
function updateRoomFocusPreview(room){
  if(!room)return;
  const me=room.players.find(p=>p.slot===room.ownSlot);
  const focused=room.players.find(p=>p.slot===selectedRoomSlot);
  const mount=document.getElementById('room-focus-mount');
  const lbl=document.getElementById('room-focus-label');
  const focusedLevel=focused?(focused.slot===room.ownSlot?(state.game.character?.level??focused.level):focused.level):0;
  const sig=focused?JSON.stringify([focused.slot,focused.type,focused.equipment,focusedLevel,focused.name]):'';
  if(mount&&mount.dataset.sig!==sig){
    const focusRequest=++roomFocusRequest;
    mount.dataset.sig=sig;
    if(roomFocusModel){roomModels.delete(roomFocusModel);roomFocusModel.dispose?.();roomFocusModel=null;}
    mount.replaceChildren();
    mount.classList.toggle('has-preview',Boolean(focused));
    if(focused){
      mount.ondblclick=()=>openUserInfo(focused.name);
      const {width,height}=NATIVE_PREVIEW_SLOTS[8];
      const isCurrent=()=>focusRequest===roomFocusRequest;
      void roomPreview(mount,focused.type,width,height,null,{equipment:focused.equipment,player:focused,isCurrent}).then(p=>{
        if(p&&mount.isConnected&&isCurrent())roomFocusModel=p;
      });
    }else{mount.ondblclick=null;}
  }
  if(lbl){
    lbl.textContent=focused?`Lv ${focusedLevel}  ${focused.name}`:'';
  }
  const closedBtn=game.querySelector('button[aria-label="Closed"]');
  if(closedBtn){
    const canCloseOrKick=Boolean(me?.host&&selectedRoomSlot>=0&&selectedRoomSlot!==room.ownSlot);
    if(closedBtn.setDisabled)closedBtn.setDisabled(!canCloseOrKick);
    else closedBtn.disabled=!canCloseOrKick;
  }
  for(const hit of game.querySelectorAll('.room-slot-hit')){
    hit.classList.toggle('selected',Number(hit.dataset.slot)===selectedRoomSlot);
  }
  for(const sel of game.querySelectorAll('.room-slot-select')){
    sel.hidden=Number(sel.dataset.slot)!==selectedRoomSlot;
  }
}
function renderRoom(){
  const draft=screen==='room'?document.getElementById('chat-entry')?.value:'';
  const recipient=screen==='room'?document.getElementById('chat-recipient')?.value:undefined;
  const room=state.game.room;if(!room)return renderLobby();
  if(selectedRoomSlot<0||selectedRoomSlot>7)selectedRoomSlot=room.ownSlot??-1;
  clear('room');roomSignature=roomLayoutSignature(room);
  image('data/ui/ui_300.tga',0,0,800,600);label(text(239,'room : %d').replace('%d',room.number>1200?room.number-1200:room.number>600?room.number-600:room.number),24,16);const roomLock=nativeStrip('data/ui/ui_215.tga',115,13,1,4,0);if(roomLock){roomLock.id='room-lock-icon';roomLock.hidden=!room.locked;}label(room.name,129,16);label(text(235+room.rule,['Indiv battle','Team battle','Sector battle','Base battle'][room.rule]),685,6);
  const me=room.players.find(p=>p.slot===room.ownSlot);
  const closedSet=new Set(room.closedSlots??[]);
  for(const spec of manifest.layouts.roomplayerslot.sections['Player Slot']){
    const slot=Number(spec.name.slice(-2))-1;
    const player=room.players.find(p=>p.slot===slot);
    const closed=!player&&closedSet.has(slot);
    const teamFrame=(room.rule===1||room.rule===3)&&player?((player.position&1)?2:1):0;
    const [x,y,right,bottom]=spec.rect;
    const bg=nativeStrip('data/ui/ui_308.tga',spec.draw[0],spec.draw[1],1,3,teamFrame);
    if(bg)bg.classList.add('room-slot-bg');
    if(player){
      const mount=$('div',{className:'room-bot'});
      Object.assign(mount.style,{
        left:(x+NATIVE_ROOM_CARD_VIEWPORT.offsetX)+'px',
        top:(y+NATIVE_ROOM_CARD_VIEWPORT.offsetY)+'px',
        width:NATIVE_ROOM_CARD_VIEWPORT.width+'px',
        height:NATIVE_ROOM_CARD_VIEWPORT.height+'px'
      });
      game.append(mount);
      roomPreview(mount,player.type,NATIVE_ROOM_CARD_VIEWPORT.width,NATIVE_ROOM_CARD_VIEWPORT.height,slot,{equipment:player.equipment,player});
    }
    const frame=nativeStrip(spec.texture,spec.draw[0],spec.draw[1],1,3,teamFrame);
    if(frame)frame.classList.add('room-slot-frame');
    if(closed){
      const [cx,cy]=NATIVE_ROOM_SLOT_TEXT_OFFSETS.closedBadgeOffset;
      const cImg=image('data/ui/ui_312.tga',x+cx,y+cy);
      if(cImg)cImg.classList.add('room-slot-badge');
    }else if(player){
      const hasEquip=player.equipment?.[15]>0||player.equipment?.[16]>0;
      if(hasEquip&&!itemCatalog&&!roomCatalogRequested){
        roomCatalogRequested=true;
        catalog().then(()=>{if(screen==='room'&&state.game?.room)renderRoom();}).catch(()=>{});
      }
      if((room.rule===2||room.rule===3)&&hasEquip&&!sectorMercenaries&&!sectorMercenariesPromise){
        sectorMercenariesPromise=fetchCachedJson('/api/mesh?name=sector-mercenaries.json',{pin:true,cacheKey:'mesh:sector-mercenaries.json'})
          .then(data=>{sectorMercenaries=data;if(screen==='room'&&state.game?.room)renderRoom();})
          .catch(()=>{});
      }
      const badges=nativeRoomSlotBadges(player,{
        rule:room.rule,
        ownSlot:room.ownSlot,
        connectedSlots:matchSocketOffline?[]:connectedRoomSlots,
        rttBySlot:roomSlotRtts,
        sectorMercenaryPacks:sectorMercenaries?.packs??null,
      });
      if(badges.clover){
        const cl=image(NATIVE_ROOM_SLOT_OVERLAYS.clover.texture,x+5,y+5,23,23);
        if(cl)cl.classList.add('room-slot-badge');
      }
      const connImg=nativeStrip(NATIVE_ROOM_SLOT_OVERLAYS.connQuality.texture,x+111,y+5,4,1,badges.connFrame);
      if(connImg){
        connImg.classList.add('room-slot-badge','room-slot-conn');
        connImg.dataset.connSlot=String(slot);
        connImg.dataset.isLocal=player.slot===room.ownSlot?'1':'0';
      }
      if(badges.revivalPack){
        const rv=image(NATIVE_ROOM_SLOT_OVERLAYS.revivalPack.texture,x+6,y+88,19,19);
        if(rv)rv.classList.add('room-slot-badge');
      }
      for(const merc of badges.mercItemIds){
        const item=itemCatalog?.items?.get?.(merc.itemId);
        if(item){
          const icon=itemIconNode(item,[x+merc.offset[0],y+merc.offset[1],x+merc.offset[0]+merc.size[0],y+merc.offset[1]+merc.size[1]],game);
          if(icon)icon.classList.add('room-slot-badge');
        }
      }
      if(badges.candy){
        const cn=image(NATIVE_ROOM_SLOT_OVERLAYS.candy.texture,x+108,y+85,23,23);
        if(cn)cn.classList.add('room-slot-badge');
      }
      if(player.guild){
        const guildLabel=createUiText({className:'label room-slot-name',color:NATIVE_ROOM_SLOT_TEXT_OFFSETS.guildColor,align:'center'});
        guildLabel.draw(`[${player.guild}]`,x,y+NATIVE_ROOM_SLOT_TEXT_OFFSETS.guildY,right-x);
        game.append(guildLabel.root);
      }
      const nameY=y+(player.guild?NATIVE_ROOM_SLOT_TEXT_OFFSETS.nameWithGuildY:NATIVE_ROOM_SLOT_TEXT_OFFSETS.nameOnlyY);
      const slotLabel=createUiText({className:'label room-slot-name',color:NATIVE_ROOM_SLOT_TEXT_OFFSETS.nameColor,align:'center'});
      slotLabel.draw(player.name,x,nameY,right-x);
      game.append(slotLabel.root);
      if(player.host){
        const hostBadge=image('data/ui/ui_310.tga',x+24,y+2);
        if(hostBadge)hostBadge.classList.add('room-slot-badge');
      }else{
        const badge=image('data/ui/ui_309.tga',x+26,y+4);
        if(badge){badge.id='ready-'+slot;badge.alt='Ready';badge.hidden=!player.ready;badge.classList.add('room-slot-badge');}
      }
    }
    const selImg=image('data/ui/ui_306.tga',x,y);
    if(selImg){selImg.classList.add('room-slot-select');selImg.dataset.slot=String(slot);selImg.hidden=selectedRoomSlot!==slot;}
    const hit=$('button',{type:'button',className:'room-slot-hit'+(selectedRoomSlot===slot?' selected':'')});
    hit.dataset.slot=String(slot);
    hit.setAttribute('aria-label',player?`Room slot ${slot+1}: ${player.name}`:closed?`Room slot ${slot+1} (Closed)`:`Room slot ${slot+1} (Empty)`);
    position(hit,[x,y,right,bottom]);
    hit.onclick=()=>{selectedRoomSlot=slot;updateRoomFocusPreview(state.game?.room??room);};
    if(player)hit.ondblclick=()=>openUserInfo(player.name);
    game.append(hit);
  }
  const focusRect=NATIVE_PREVIEW_SLOTS[8].rect;
  const focusMount=$('div',{id:'room-focus-mount',className:'room-bot'});
  position(focusMount,[focusRect.left,focusRect.top,focusRect.right+1,focusRect.bottom+1]);
  game.append(focusMount);
  const focusLbl=label('',20,317,'#ffcf00');
  focusLbl.id='room-focus-label';
  for(const spec of manifest.layouts.battleroom.sections['Main Button']){
    if(spec.name==='Ready'&&me?.host||spec.name==='StartGame'&&!me?.host)continue;
    let disabled=true,callback=null;
    if(spec.name==='Closed'){
      disabled=!(me?.host&&selectedRoomSlot>=0&&selectedRoomSlot!==room.ownSlot);
      callback=()=>{
        const curRoom=state.game?.room;
        if(!curRoom||!(me?.host&&selectedRoomSlot>=0&&selectedRoomSlot!==curRoom.ownSlot))return;
        const targetPlayer=curRoom.players.find(p=>p.slot===selectedRoomSlot);
        if(targetPlayer){
          quiet(async()=>{const target=selectedRoomSlot;state=await request('room-kick',{slot:target});selectedRoomSlot=-1;updateRoom();});
        }else{
          quiet(async()=>{state=await request('room-slot-toggle',{slot:selectedRoomSlot});updateRoom();});
        }
      };
    }
    if(spec.name==='Exit'){disabled=false;callback=()=>quiet(async()=>{state=await request('room-leave');renderLobby();});}
    if(spec.name==='Ready'&&!me?.host){disabled=false;callback=()=>quiet(async()=>{state=await request('room-ready');updateRoom();});}
    if(spec.name==='StartGame'&&me?.host){disabled=!canStartSector(room,mapCatalog);callback=()=>quiet(startRoomSector);}
    if(spec.name==='Team'){disabled=room.rule!==1&&room.rule!==3;callback=()=>quiet(async()=>{state=await request('room-team');updateRoom();});}
    if(spec.name==='암호변경'){disabled=!me?.host;callback=renderChangePassword;}
    sprite(spec,callback,{disabled,ariaLabel:spec.name==='Exit'?'Leave room':spec.name==='암호변경'?'Change password':spec.name});
  }
  const key=room.rule===2?'planet':room.rule===3?'base':'battle';const maps=mapCatalog[key].records;
  const choices=maps.map(map=>({value:map.wireId,label:koMapName(map.name)}));if(key!=='planet')choices.unshift({value:0,label:text(364,'Random')});
  if(typeof Image!=='undefined'){
    for(const url of new Set(['data/ui/ui_minimap000.tga',...maps.map(m=>m?.minimap)].filter(Boolean).map(p=>source(p)?.url).filter(Boolean))){
      const pre=new Image();pre.src=url;pre.decode?.().catch(()=>{});
    }
  }
  const mapSelect=selectBox('3. BattleRoom - Map Select',choices,room.map,'Room map',{
    onChange:nextMap=>{
      const target=Number(nextMap),prev=state.game?.room?.map;
      if(!state.game?.room||target===prev)return;
      state.game.room.map=target;
      const chosen=maps.find(m=>m.wireId===target),img=document.getElementById('room-minimap');
      if(img)img.src=source(chosen?.minimap??'data/ui/ui_minimap000.tga')?.url??img.src;
      const start=game.querySelector('button[aria-label="StartGame"]');
      if(start){const dis=!canStartSector(state.game.room,mapCatalog);if(start.setDisabled)start.setDisabled(dis);else start.disabled=dis;}
      const seq=++roomMapSeq;
      request('room-map',{map:target}).then(next=>{
        if(seq!==roomMapSeq||!state?.game?.room)return;
        state=next;
      syncServerBlockedUsers(state);updateRoom();
      }).catch(error=>{
        if(seq!==roomMapSeq)return;
        if(state?.game?.room){state.game.room.map=prev;updateRoom();}
        message(error.message);
      });
    },disabled:!me?.host
  });mapSelect.id='room-map';
  const map=maps.find(m=>m.wireId===room.map);image(map?.minimap??'data/ui/ui_minimap000.tga',578,405).id='room-minimap';
  lobbyChat('room',draft,recipient);
  status.textContent=`${state.displayUsername??state.username} · ${state.game.character.name} · room ${room.number} · ${me?.host?'host':'guest'} `;
  const inviteBtn=$('button',{type:'button',textContent:'Copy Invite Link',style:'margin-left:8px;font-size:11px;padding:1px 6px;cursor:pointer;'});
  inviteBtn.onclick=()=>{
    const url=`${location.origin}/?room=${room.number}`;
    navigator.clipboard?.writeText?.(url).then(()=>{inviteBtn.textContent='Copied!';setTimeout(()=>{if(inviteBtn.isConnected)inviteBtn.textContent='Copy Invite Link';},1500);}).catch(()=>{prompt('Share invite link:',url);});
  };
  status.append(inviteBtn);
  updateRoom();
}
let roomSlotRtts=null,sectorMercenaries=null,sectorMercenariesPromise=null,roomCatalogRequested=false;
function updateRoomSlotConnectionIcons(room){
  if(screen!=='room'||!room)return;
  for(const el of game.querySelectorAll('.room-slot-conn')){
    const slot=Number(el.dataset.connSlot);
    const isLocal=el.dataset.isLocal==='1';
    const frame=nativeConnectionQualityFrame({
      isLocal,
      connected:!matchSocketOffline&&(connectedRoomSlots==null||connectedRoomSlots.includes(slot)),
      rttMs:roomSlotRtts?.[slot]??null,
    });
    const frameW=parseFloat(el.style.width)||21;
    el.style.backgroundPosition=`${-frame*frameW}px 0px`;
  }
}
function updateRoom(){
  if(screen!=='room'||!state.game.room)return;
  const room=state.game.room;if(roomSignature!==roomLayoutSignature(room))return renderRoom();
  roomEmotes.update(room,state.game.messages??[],performance.now());
  const key=room.rule===2?'planet':room.rule===3?'base':'battle';const map=mapCatalog[key].records.find(m=>m.wireId===room.map);document.getElementById('room-map').value=String(room.map);document.getElementById('room-minimap').src=source(map?.minimap??'data/ui/ui_minimap000.tga').url;
  const start=game.querySelector('button[aria-label="StartGame"]');if(start){const dis=!canStartSector(room,mapCatalog);if(start.setDisabled)start.setDisabled(dis);else start.disabled=dis;}
  const roomLock=document.getElementById('room-lock-icon');if(roomLock)roomLock.hidden=!room.locked;
  for(const player of room.players){const badge=document.getElementById('ready-'+player.slot);if(badge)badge.hidden=!player.ready;}
  updateRoomSlotConnectionIcons(room);
  updateRoomFocusPreview(room);
  updateLobbyChat(state.game.messages);
  if(!state.game.connected)status.textContent='게임 서버 연결이 종료되었습니다.';
}
function roomLayoutSignature(room){return JSON.stringify([room.number,room.name,room.rule,room.capacity,room.ownSlot,room.closedSlots??[],room.players.map(({ready,...player})=>player)]);}

function checkIncomingRoomEvents(g){
  if(!g?.lastRoomEvent)return;
  if(g.lastRoomEvent.type==='kicked'){
    const k=`kick:${g.lastRoomEvent.at}`;
    if(!handledSocialKeys.has(k)){
      handledSocialKeys.add(k);
      message(text(131,'The room master has forced you out of the room.  Please try a different room or make your own.'));
    }
  }else if(g.lastRoomEvent.type==='net-sys-state'){
    const k=`net-sys:${g.lastRoomEvent.at}`;
    if(!handledSocialKeys.has(k)){
      handledSocialKeys.add(k);
      message(text(28,g.lastRoomEvent.message??'Due to system overload, the game is temporarily unavailable.'));
    }
  }
}

const FRIEND_REQUEST_TIMEOUT_MS=20000;
function formatCountdownSeconds(deadline){
  return Math.max(0,Math.ceil((deadline-Date.now())/1000));
}
function attachModalCountdown(parent,deadline){
  const box=createUiText({className:'label',color:'#ff0000'});
  parent.append(box.root);
  const draw=()=>{
    box.draw(text(353,'%d seconds').replace('%d',String(formatCountdownSeconds(deadline))),390,320);
  };
  draw();
  const interval=setInterval(draw,250);
  return ()=>clearInterval(interval);
}
function openConfirmDialog(bodyText,onConfirm,onCancel=null){
  if(modal)return;
  const spec=NATIVE_UI_BUTTON_DIALOG;
  modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label',bodyText);game.append(modal);
  image(spec.backdrop.texture,spec.backdrop.rect[0],spec.backdrop.rect[1],undefined,undefined,modal);
  messageText(modal,bodyText);
  let settled=false;
  const onKeyDown=event=>{
    if(event.key==='Enter'){event.preventDefault();finish(onConfirm);}
    else if(event.key==='Escape'){event.preventDefault();finish(onCancel);}
  };
  const finish=fn=>{
    if(settled)return;
    settled=true;
    document.removeEventListener('keydown',onKeyDown);
    if(modal){modal.remove();modal=null;}
    fn?.();
  };
  document.addEventListener('keydown',onKeyDown);
  sprite({rect:spec.ok.rect,draw:spec.ok.draw,pieces:spec.ok.pieces,texture:spec.ok.texture},()=>finish(onConfirm),{parent:modal,ariaLabel:'Ok'});
  sprite({rect:spec.cancel.rect,draw:spec.cancel.draw,pieces:spec.cancel.pieces,texture:spec.cancel.texture},()=>finish(onCancel),{parent:modal,ariaLabel:'Cancel'});
}
function openConsentModal(key,bodyText,onAccept,onDecline,{timeoutMs=10000,expiresAt=null,showCountdown=false,onOpen=null}={}){
  const dedup=/^(?:fr|tr|gi|me|ge):/.test(String(key));
  if(modal||(dedup&&handledSocialKeys.has(key)))return;
  if(dedup)handledSocialKeys.add(key);
  onOpen?.();
  modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label',bodyText);game.append(modal);
  image('data/ui/ui_910.tga',186,169,undefined,undefined,modal);
  messageText(modal,bodyText);
  const effectiveTimeout=Number.isFinite(expiresAt)?Math.max(0,Math.min(timeoutMs,expiresAt-Date.now())):timeoutMs;
  const deadline=Number.isFinite(expiresAt)?expiresAt:(Date.now()+effectiveTimeout);
  const stopCountdown=showCountdown?attachModalCountdown(modal,deadline):null;
  let settled=false;
  const onKeyDown=event=>{
    if(event.key==='Enter'){event.preventDefault();finish(onAccept);}
    else if(event.key==='Escape'){event.preventDefault();finish(onDecline);}
  };
  const finish=fn=>{
    if(settled)return;
    settled=true;
    clearTimeout(timer);
    stopCountdown?.();
    document.removeEventListener('keydown',onKeyDown);
    if(modal){modal.remove();modal=null;}
    fn?.();
  };
  document.addEventListener('keydown',onKeyDown);
  const timer=setTimeout(()=>finish(onDecline),effectiveTimeout);
  sprite(row('lobby','Sub Button (Consent/Refusal)','Consent'),()=>finish(onAccept),{parent:modal,ariaLabel:'Accept'});
  sprite(row('lobby','Sub Button (Consent/Refusal)','refusal'),()=>finish(onDecline),{parent:modal,ariaLabel:'Decline'});
}
function openFriendWaitModal(targetName){
  modal?.remove();
  modal=$('div',{className:'ui-modal'});
  const body=text(242,"Waiting for (%s)'s answer.").replace('%s',targetName);
  modal.setAttribute('role','dialog');
  modal.setAttribute('aria-label',body);
  game.append(modal);
  image('data/ui/ui_910.tga',186,169,undefined,undefined,modal);
  messageText(modal,body);
  const stopCountdown=attachModalCountdown(modal,Date.now()+FRIEND_REQUEST_TIMEOUT_MS);
  const root=modal;
  return ()=>{
    stopCountdown();
    if(modal===root)modal=null;
    root.remove();
  };
}
function checkIncomingSocialPrompts(g){
  if(!g||screen!=='lobby'||modal)return;
  const fresh=at=>!at||Date.now()-at<=10000;
  if(g.lastMemoEvent?.type==='arrived'){
    const k=`me:${g.lastMemoEvent.at}`;
    if(fresh(g.lastMemoEvent.at)&&!handledSocialKeys.has(k)){
      handledSocialKeys.add(k);
      message(text(431,'New memo arrived!'));
      return;
    }
  }
  if(g.lastGuildEvent?.code){
    const k=`ge:${g.lastGuildEvent.at}`;
    if(fresh(g.lastGuildEvent.at)&&!handledSocialKeys.has(k)){
      handledSocialKeys.add(k);
      const map={1:421,2:422,3:423};
      message(text(map[g.lastGuildEvent.code]??421,'Guild status updated.'));
      return;
    }
  }
  if(g.friendRequest?.requester){
    const k=`fr:${g.friendRequest.requester}:${g.friendRequest.expiresAt}`;
    if(optionsManager.isUserBlocked(g.friendRequest.requester)){
      if(!handledSocialKeys.has(k)){
        handledSocialKeys.add(k);
        quiet(async()=>{state=await request('friend-reply',{accept:false});updateLobby();});
      }
      return;
    }
    openConsentModal(k,text(243,'(%s) has asked to be a buddy.').replace('%s',g.friendRequest.requester),
      ()=>quiet(async()=>{state=await request('friend-reply',{accept:true});updateLobby();}),
      ()=>quiet(async()=>{state=await request('friend-reply',{accept:false});updateLobby();}),
      {timeoutMs:FRIEND_REQUEST_TIMEOUT_MS,expiresAt:g.friendRequest.expiresAt,showCountdown:true,onOpen:()=>void nativeAudio.playUiSound('INVITE_FRIEND')});
    return;
  }
  if(g.tradeInvite?.sender){
    const k=`tr:${g.tradeInvite.sender}:${g.tradeInvite.expiresAt}`;
    if(optionsManager.isUserBlocked(g.tradeInvite.sender)){
      if(!handledSocialKeys.has(k)){
        handledSocialKeys.add(k);
        quiet(async()=>{state=await request('trade-reply',{accept:false});updateLobby();});
      }
      return;
    }
    openConsentModal(k,text(245,'(%s) has asked to trade.  Do you accept?').replace('%s',g.tradeInvite.sender),
      ()=>quiet(async()=>{await ensureInventory();state=await request('trade-reply',{accept:true});if(state.game?.trade)await openTradeScreen();}),
      ()=>quiet(async()=>{state=await request('trade-reply',{accept:false});updateLobby();}));
    return;
  }
  if(g.guildInvite?.inviter){
    const k=`gi:${g.guildInvite.inviter}:${g.guildInvite.expiresAt}`;
    if(optionsManager.isUserBlocked(g.guildInvite.inviter)){
      if(!handledSocialKeys.has(k)){
        handledSocialKeys.add(k);
        quiet(async()=>{state=await request('guild-invite-reply',{accept:false});updateLobby();});
      }
      return;
    }
    openConsentModal(k,text(392,'%s  has invited you to a guild.  Do you accept?').replace('%s',g.guildInvite.inviter),
      ()=>quiet(async()=>{state=await request('guild-invite-reply',{accept:true});updateLobby();}),
      ()=>quiet(async()=>{state=await request('guild-invite-reply',{accept:false});updateLobby();}),
      {onOpen:()=>void nativeAudio.playUiSound('INVITE_FRIEND')});
  }
}
function openLobbyContextMenu(event,targetName){
  contextMenu?.remove();contextMenu=null;
  if(!targetName)return;
  const own=(state?.game?.character?.name??'').toLowerCase();
  if(targetName.toLowerCase()===own){
    message(text(215,'This function only applies to other players. Go to My Info to find out about yourself.'));
    return;
  }
  const stageRect=game.getBoundingClientRect();
  const scale=stageRect.width?stageRect.width/800:1;
  const rawX=event?.clientX!=null?(event.clientX-stageRect.left)/scale:620;
  const rawY=event?.clientY!=null?(event.clientY-stageRect.top)/(stageRect.height/600||1):160;
  const menu=$('div',{className:'lobby-context-menu'});
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label',`${targetName} actions`);
  menu.style.left=Math.max(0,Math.min(680,Math.round(rawX+NATIVE_LOBBY_CONTEXT_MENU.offsetX)))+'px';
  menu.style.top=Math.max(0,Math.min(520,Math.round(rawY+NATIVE_LOBBY_CONTEXT_MENU.offsetY)))+'px';
  menu.style.height=(NATIVE_LOBBY_CONTEXT_MENU.items.length*NATIVE_LOBBY_CONTEXT_MENU.rowHeight)+'px';
  const close=()=>{contextMenu?.remove();contextMenu=null;};
  for(const entry of NATIVE_LOBBY_CONTEXT_MENU.items){
    const btn=$('button',{type:'button'});
    btn.setAttribute('role','menuitem');
    const lbl=createUiText({color:NATIVE_LOBBY_CONTEXT_MENU.color,valign:'center'});
    lbl.draw(text(entry.stringId,entry.label),6,0,NATIVE_LOBBY_CONTEXT_MENU.width-12,NATIVE_LOBBY_CONTEXT_MENU.rowHeight);
    btn.append(lbl.root);
    btn.onclick=()=>{
      close();
      const own=state.game?.character?.name?.toLowerCase();
      if(entry.action==='examine')openUserInfo(targetName);
      else if(entry.action==='addFriend'){
        if(targetName.toLowerCase()===own)return message(text(223,'You cannot register yourself as your buddy.  Please try again.'));
        if(busy)return;
        busy=true;
        const closeWait=openFriendWaitModal(targetName);
        request('friend-add',{name:targetName}).then(next=>{
          void nativeAudio.playUiSound('INVITE_FRIEND');
          closeWait();
          state=next;
      syncServerBlockedUsers(state);
          updateLobby();
        }).catch(error=>{
          closeWait();
          message(error.message);
        }).finally(()=>{
          busy=false;
          syncDebugMenu?.();
        });
      }else if(entry.action==='message'){
        openSendMemoModal(targetName);
      }else if(entry.action==='deleteFriend'){
        const has=playerTab===1||(state.game?.friends??[]).some(f=>f.name.toLowerCase()===targetName.toLowerCase());
        if(!has)return message(text(225,"You can only delete a friend already on your friend's list."));
        quiet(async()=>{state=await request('friend-delete',{name:targetName});updateLobby();});
      }else if(entry.action==='gift'){
        void openSendGiftModal({recipient:targetName});
      }
    };
    menu.append(btn);
  }
  game.append(menu);
  contextMenu=menu;
  setTimeout(()=>{
    const onOutside=e=>{if(contextMenu&&!contextMenu.contains(e.target)){close();document.removeEventListener('pointerdown',onOutside);}};
    document.addEventListener('pointerdown',onOutside);
  },0);
}
function openInputPrompt({backdrop=NATIVE_INPUT_DIALOG_LAYOUT.backdrop.texture,bx=186,by=167,bw=428,bh=265,title='Input',promptText='',fieldLabel='',initialValue='',maxLength=20,type='text',onSubmit}){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label',title);game.append(modal);
  image(backdrop,bx,by,bw,bh,modal);
  const txt=createUiText({className:'ui-text-wrap',color:'#000000',lineHeight:14});
  const tb=fieldLabel?row('chpwd','Ohter','TextBoxContents').rect:row('inputdata','Ohter','TextBox').rect;
  txt.draw(koText(promptText),tb[0],tb[1],tb[2]-tb[0],0);
  modal.append(txt.root);
  if(fieldLabel){
    const lbl=createUiText({color:'#000000',align:'right',valign:'center'});
    const fn=row('chpwd','Ohter','TextBoxName').rect;
    lbl.draw(koText(fieldLabel),fn[0],fn[1],fn[2]-fn[0],fn[3]-fn[1]);
    modal.append(lbl.root);
  }
  const edSpec=fieldLabel?row('chpwd','Ohter','EditBox'):row('inputdata','Ohter','EditBox');
  const input=field({name:title,rect:edSpec.rect},{type,value:initialValue,maxLength,label:title,parent:modal,onEnter:()=>submit()});
  input.style.color='#000';
  input.style.caretColor='#000';
  const close=()=>{modal?.remove();modal=null;};
  const submit=()=>{const v=input.value;close();onSubmit(v);};
  sprite(row(fieldLabel?'chpwd':'inputdata','Button','Ok'),submit,{parent:modal,ariaLabel:'Confirm'});
  sprite(row(fieldLabel?'chpwd':'inputdata','Button','Cancel'),close,{parent:modal,ariaLabel:'Cancel'});
  focusNativeEdit(input);
}
function openTradePrompt(){
  const own=state.game?.character?.name??'';
  const prefill=selectedPlayerName&&selectedPlayerName.toLowerCase()!==own.toLowerCase()?selectedPlayerName:'';
  openInputPrompt({
    backdrop:'data/ui/ui_060.tga',bx:186,by:167,bw:428,bh:265,title:'거래 요청',
    promptText:text(333,'Enter the name of the BOT you wish to trade with and click ok to begin trading.'),
    fieldLabel:text(335,'BOT Name :'),initialValue:prefill,maxLength:15,
    onSubmit:name=>{
      const target=String(name??'').trim();
      if(!target)return message(text(229,'Please enter a BOT name'));
      if(target.toLowerCase()===own.toLowerCase())return message(text(230,'You cannot trade with yourself.'));
      quiet(async()=>{
        await ensureInventory();
        state=await request('trade-invite',{name:target});
        if(state.game?.trade)await openTradeScreen();
      });
    }
  });
}
function renderLobbyGuildButtons(){
  document.getElementById('lobby-guild-buttons')?.remove();
  const wrap=$('div',{id:'lobby-guild-buttons'});
  const g=state.game?.guild??{};
  wrap.dataset.sig=JSON.stringify([g.status??0,Boolean(g.isMaster)]);
  game.append(wrap);
  const bSpec=name=>row('lobby','Guild Button',name);
  if(g.status!==2){
    const pending=g.status===1;
    sprite(bSpec('CREATE_BUTTON'),()=>openInputPrompt({
      title:'길드 생성',
      promptText:text(377,'Please name your guild. Guild names must be at least 4 characters long. You will be charged 30,000 Gigas to create a guild.').replace('30,000',Number(netConfig?.serverConfig?.guildCreateGigasCost??GUILD_CLIENT_RULES.createCost).toLocaleString('ko-KR')),
      fieldLabel:text(380,'Guild Name :'),maxLength:20,
      onSubmit:name=>quiet(async()=>{state=await request('guild-create',{name});renderLobby();message(text(367,'A new guild has been made. You are the guild master.'));})
    }),{parent:wrap,disabled:pending,ariaLabel:'Create guild',unclipped:true});
    sprite(bSpec('SUBSCRIBE_BUTTON'),()=>{
      if(pending){
        openConfirmDialog(text(382,'Do you want to change your mind about applying to the guild?'),
          ()=>quiet(async()=>{state=await request('guild-cancel-apply');renderLobby();}));
      }else{
        openInputPrompt({
          title:'길드 가입 신청',
          promptText:text(381,'Type in the name of the guild you want to join.'),
          fieldLabel:text(380,'Guild Name :'),maxLength:20,
          onSubmit:name=>quiet(async()=>{state=await request('guild-apply',{name});renderLobby();message(text(398,'You have applied to join a guild.'));})
        });
      }
    },{parent:wrap,ariaLabel:pending?'Cancel guild application':'Apply to guild',unclipped:true});
    return;
  }
  const master=Boolean(g.isMaster);
  sprite(bSpec('INVITE_BUTTIN'),()=>openInputPrompt({
    title:'길드 초대',
    promptText:text(383,'Please enter the name of the BOT you wish to invite to the guild.'),
    fieldLabel:text(385,'BOT name :'),maxLength:15,
    onSubmit:name=>quiet(async()=>{state=await request('guild-invite',{name});void nativeAudio.playUiSound('INVITE_FRIEND');renderLobby();message(text(396,'%s has been added to your guild.').replace('%s',name));})
  }),{parent:wrap,disabled:!master,ariaLabel:'Invite to guild',unclipped:true});
  sprite(bSpec('BANISH_BUTTON'),()=>{
    const target=selectedPlayerName;
    if(!target)return message(text(222,'A player has not been selected from the player list.'));
    if(target.toLowerCase()===(state.game?.character?.name??'').toLowerCase())return message(text(386,'You cannot force yourself out of the guild.'));
    openConfirmDialog(text(387,'Would you like to expel (%s) out of the guild?').replace('%s',target),
      ()=>quiet(async()=>{selectedPlayerName=null;state=await request('guild-kick',{name:target});renderLobby();}));
  },{parent:wrap,disabled:!master,ariaLabel:'Expel guild member',unclipped:true});
  sprite(bSpec('REQUESTS_BUTTON'),()=>quiet(async()=>{
    state=await request('guild-requests');
    openGuildRequestsPopup();
  }),{parent:wrap,disabled:!master,ariaLabel:'Guild join requests',unclipped:true});
  sprite(bSpec('EXPANSION'),()=>{
    const tier=GUILD_CLIENT_RULES.expansionTiers.find(t=>t.maxMembers>(g.maxMembers??10));
    if(!tier)return message(text(408,'The guild cannot be expanded anymore'));
    const msg=text(389,'Do you want to increase the capacity of your guild from(%d) to (%d)? The amount of Gigas needed to extend the guild is (%s)Gigas.')
      .replace('%d',String(g.maxMembers??10)).replace('%d',String(tier.maxMembers)).replace('%s',tier.cost.toLocaleString('ko-KR'));
    openConfirmDialog(msg,
      ()=>quiet(async()=>{state=await request('guild-expand');renderLobby();message(text(407,'The guild has been expanded.  Check [GUILD INFO] to confirm.'));}));
  },{parent:wrap,disabled:!master,ariaLabel:'Expand guild capacity',unclipped:true});
  sprite(bSpec('UNSUBSCRIBE_BUTTON'),()=>openConfirmDialog(
    text(391,'Please confirm that you want to quit the guild.'),
    ()=>quiet(async()=>{state=await request('guild-withdraw');renderLobby();message(text(406,'You have been withdrawn from the guild.'));})),
    {parent:wrap,ariaLabel:'Leave guild',unclipped:true});
  sprite(bSpec('IMPEACHMENT_BUTTON'),null,{parent:wrap,disabled:true,ariaLabel:'Transfer master (unavailable)',unclipped:true});
  sprite(bSpec('INFO'),()=>quiet(async()=>{state=await request('guild-refresh');openGuildInfoPopup();}),{parent:wrap,ariaLabel:'Guild info',unclipped:true});
}
function openGuildInfoPopup(){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','길드 정보');game.append(modal);
  // The legacy graphic contains English text. Instead of painting Korean over
  // that graphic, use a readable localized information panel; original asset untouched.
  const g=state.game?.guild??{};
  const panel=$('section',{className:'guild-info-ko'});
  const add=(parent,tag,content,className='')=>{const el=$(tag,{textContent:content,className});parent.append(el);return el;};
  add(panel,'h2','길드 정보');
  add(panel,'h3','기본 정보');
  const lines=$('div',{className:'guild-info-ko-details'});panel.append(lines);
  for(const s of [
    text(411,'Guild Name: %s').replace('%s',g.name??''),
    text(412,'Date Created: %s').replace('%s',g.createdAt??''),
    text(413,'Guild Size: %d (Max: %d)').replace('%d',String(g.memberCount??g.members?.length??0)).replace('%d',String(g.maxMembers??10)),
    text(414,'Guild Points: %d point').replace('%d',String(g.points??0)),
    text(420,'Guild Master : %s').replace('%s',g.master??''),
  ])add(lines,'div',s);
  add(panel,'h3','길드원 순위');
  add(panel,'p','게임에서 승리하면 길드 점수를 얻습니다. 점수가 높을수록 순위가 올라갑니다.');
  const row=(rank,name,points,header=false)=>{
    const el=$('div',{className:'guild-info-ko-row'+(header?' guild-info-ko-header':'')});
    for(const v of [rank,name,points])add(el,'span',String(v));
    return el;
  };
  panel.append(row('순위','캐릭터 이름','길드 점수',true));
  const list=$('div',{className:'guild-info-ko-list'});panel.append(list);
  const sorted=[...(g.members??[])].sort((a,b)=>(b.points??0)-(a.points??0));
  for(const [i,m] of sorted.entries())list.append(row(i+1,m.name??'',Math.trunc(m.points??0).toLocaleString('ko-KR')+'점'));
  add(panel,'h3','길드 공지');
  add(panel,'p','길드원이 로비에 접속하면 채팅창에 길드 공지가 표시됩니다.');
  const notice=$('div',{className:'guild-info-ko-notice'});
  const noticeInput=$('input',{type:'text',value:g.notice??'',maxLength:100,readOnly:!g.isMaster});
  noticeInput.setAttribute('aria-label','길드 공지');notice.append(noticeInput);
  const save=$('button',{type:'button',textContent:'등록',disabled:!g.isMaster});
  save.onclick=()=>quiet(async()=>{
    state=await request('guild-notice',{notice:noticeInput.value});
    openGuildInfoPopup();
    const status=modal.querySelector('.guild-info-ko-status');
    if(status)status.textContent=text(527,'Guild notice has been updated!');
  });
  notice.append(save);panel.append(notice);
  const footer=$('div',{className:'guild-info-ko-footer'});
  const status=add(footer,'span','','guild-info-ko-status');status.setAttribute('role','status');
  const close=$('button',{type:'button',textContent:'닫기'});
  close.onclick=()=>{modal?.remove();modal=null;};footer.append(close);panel.append(footer);
  modal.append(panel);
}
function openGuildRequestsPopup(){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','길드 가입 신청 목록');game.append(modal);
  const lay=NATIVE_GUILD_POPUP_LAYOUT;
  const [bx,by,br,bb]=lay.requestsBackdrop.rect;
  image(lay.requestsBackdrop.texture,bx,by,br-bx,bb-by,modal);
  selectedGuildApplicant=null;
  const list=$('div',{className:'guild-popup-list'});
  position(list,NATIVE_LISTBOX_SPECS.GUILD_REQUESTS.totalRect);
  const drawRows=()=>{
    list.replaceChildren();
    const apps=state.game?.guild?.requests??[];
    for(const app of apps){
      const btn=$('button',{type:'button',className:'guild-popup-row'+(selectedGuildApplicant===app.name?' selected':''),textContent:text(419,'[Level%d]%s').replace('%d',String(app.level??1)).replace('%s',app.name)});
      btn.onclick=()=>{selectedGuildApplicant=app.name;drawRows();};
      list.append(btn);
    }
  };
  drawRows();
  modal.append(list);
  const decide=accept=>{
    if(!selectedGuildApplicant)return message(text(222,'A player has not been selected.'));
    const who=selectedGuildApplicant;
    quiet(async()=>{
      state=await request('guild-request-decide',{name:who,accept});
      selectedGuildApplicant=null;
      drawRows();
      updateLobby();
    });
  };
  sprite(row('guild','GuildRequests','Accept'),()=>decide(true),{parent:modal,ariaLabel:'Accept applicant'});
  sprite(row('guild','GuildRequests','Refuse'),()=>decide(false),{parent:modal,ariaLabel:'Refuse applicant'});
  sprite(row('guild','GuildRequests','Close'),()=>{modal?.remove();modal=null;},{parent:modal,ariaLabel:'Close requests'});
}
async function openTradeScreen(){
  if(screen==='trade')return;
  await Promise.all([catalog(),ensureInventory()]);
  tradeSelectedArmory=-1;tradeOfferSlots=[-1,-1,-1];tradeOfferGigas=0;tradeOfferBotstract=0;tradeChatCount=0;
  await renderTrade();
}
async function renderTrade(){
  const tr=state.game?.trade;if(!tr)return renderLobby();
  clear('trade');
  const cat=await catalog();
  if(!state.game?.trade)return renderLobby();
  const bd=NATIVE_TRADE_LAYOUT.backdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2],bd.rect[3]);
  const pageLbl=createUiText({color:'#80ffff',align:'center'});
  pageLbl.draw('1 / 1',NATIVE_TRADE_LAYOUT.armoryPagePos[0]-30,NATIVE_TRADE_LAYOUT.armoryPagePos[1],60);
  game.append(pageLbl.root);
  const armoryMount=$('div',{id:'trade-armory-slots'});
  const playerMount=$('div',{id:'trade-player-slots'});
  const targetMount=$('div',{id:'trade-target-slots'});
  const textMount=$('div',{id:'trade-amounts'});
  const bannerMount=$('div',{id:'trade-banners'});
  game.append(armoryMount,playerMount,targetMount,textMount,bannerMount);
  lobbyListbox('trade-chat-list','trade-chat-list','Trade chat',NATIVE_LISTBOX_SPECS.TRADE_CHAT);
  const chatInput=field({name:'Trade chat',rect:NATIVE_TRADE_LAYOUT.chatInputRect},{maxLength:NATIVE_TRADE_LAYOUT.chatMaxLength??55,label:'Trade chat message',onEnter:async()=>{
    if(!chatInput.value.trim())return;
    const msg=chatInput.value.trim();chatInput.value='';chatInput.dispatchEvent(new Event('input'));
    try{const next=await request('trade-chat',{message:msg});state=selectNewerClientState(state,next);await updateTrade();}catch(e){message(e.message);}
  }});
  chatInput.id='trade-chat-input';chatInput.style.color='#000';
  const btnSpec=name=>row('trade','Button',name);
  const btns={};
  btns.Close=sprite(btnSpec('Close'),()=>quiet(async()=>{state=await request('trade-cancel');renderLobby();}),{ariaLabel:'Cancel trade'});
  btns.Add=sprite(btnSpec('Add'),()=>{
    if(tradeSelectedArmory<0||!(state.game?.inventory?.[tradeSelectedArmory]))return message(text(INVENTORY_MESSAGE_NO_SELECTION,'Select an item first.'));
    if(tradeOfferSlots.includes(tradeSelectedArmory))return;
    const freeIdx=tradeOfferSlots.indexOf(-1);
    if(freeIdx<0)return;
    tradeOfferSlots[freeIdx]=tradeSelectedArmory;
    void updateTrade(cat);
  },{ariaLabel:'Add item to trade'});
  btns.Reset=sprite(btnSpec('Reset'),()=>{tradeOfferSlots=[-1,-1,-1];tradeOfferGigas=0;tradeOfferBotstract=0;void updateTrade(cat);},{ariaLabel:'Reset staged trade'});
  btns.InputMoney=sprite(btnSpec('InputMoney'),()=>openInputPrompt({
    backdrop:'data/ui/ui_060.tga',bx:186,by:167,bw:428,bh:265,title:'기가 거래',
    promptText:'Enter the amount of Gigas to offer:',initialValue:String(tradeOfferGigas||0),maxLength:10,
    onSubmit:val=>{const n=Math.max(0,Math.trunc(Number(val)||0));if(n>(state.game?.character?.gigas??0))return message(text(371,'Insufficient Gigas.'));tradeOfferGigas=n;void updateTrade(cat);}
  }),{ariaLabel:'Input Gigas'});
  btns.InputOil=sprite(btnSpec('InputOil'),()=>openInputPrompt({
    backdrop:'data/ui/ui_060.tga',bx:186,by:167,bw:428,bh:265,title:'봇스트랙트 거래',
    promptText:'Enter the amount of Bot-stract to offer:',initialValue:String(tradeOfferBotstract||0),maxLength:10,
    onSubmit:val=>{const n=Math.max(0,Math.trunc(Number(val)||0));if(n>(state.game?.character?.botStract??0))return message('Insufficient Bot-stract.');tradeOfferBotstract=n;void updateTrade(cat);}
  }),{ariaLabel:'Input Bot-stract'});
  const stageToggle=complete=>quiet(async()=>{state=await request('trade-stage',{complete,slots:tradeOfferSlots,gigas:tradeOfferGigas,botstract:tradeOfferBotstract});if(screen!=='trade')return;if(state.game?.trade)await updateTrade(cat);else handleTradeStateUpdate(state.game);});
  btns.Ready1=sprite(btnSpec('Ready1'),()=>stageToggle(true),{ariaLabel:'Complete trade offer'});
  btns.Ready2=sprite(btnSpec('Ready2'),()=>stageToggle(false),{ariaLabel:'Cancel complete'});
  btns.Ok1=sprite(btnSpec('Ok1'),()=>quiet(async()=>{state=await request('trade-accept',{accept:true});if(screen!=='trade')return;if(state.game?.trade)await updateTrade(cat);else{renderLobby();message('Trade completed!');}}),{ariaLabel:'Accept trade'});
  btns.Ok2=sprite(btnSpec('Ok2'),()=>quiet(async()=>{state=await request('trade-accept',{accept:false});if(screen!=='trade')return;if(state.game?.trade)await updateTrade(cat);else handleTradeStateUpdate(state.game);}),{ariaLabel:'Cancel accept'});
  game._tradeRefs={btns,armoryMount,playerMount,targetMount,textMount,bannerMount};
  await updateTrade(cat);
  focusNativeEdit(chatInput);
}
async function handleTradeStateUpdate(g){
  if(screen!=='trade')return;
  if(g?.trade){await updateTrade();return;}
  renderLobby();
  if(g?.lastTradeEvent?.type==='cancelled')message('거래가 취소되었습니다.');
  else if(g?.lastTradeEvent?.type==='completed')message('Trade completed!');
}
async function updateTrade(cat){
  if(screen!=='trade'||!state?.game?.trade)return;
  const resolvedCat=cat??await catalog();
  if(screen!=='trade'||!state?.game?.trade)return;
  const tr=state.game.trade,refs=game._tradeRefs;if(!refs)return;
  const inv=state.game.inventory??[],meta=state.game.inventoryMeta??[];
  const {armoryMount,playerMount,targetMount,textMount,bannerMount,btns}=refs;
  for(const tip of game.querySelectorAll('.item-tip'))tip.remove();
  armoryMount.replaceChildren();playerMount.replaceChildren();targetMount.replaceChildren();textMount.replaceChildren();bannerMount.replaceChildren();
  const armorySpecs=manifest.layouts.trade.sections['Armory Slot'];
  for(let i=0;i<10;i++){
    const rect=armorySpecs[i].rect,id=inv[i]??0,item=id?resolvedCat.items.get(id):null;
    const btn=$('button',{type:'button',className:'trade-slot'+(tradeSelectedArmory===i?' selected':''),disabled:Boolean(tr.myComplete)});
    position(btn,rect);
    if(item){itemSlotNode(item,rect,armoryMount,meta[i]);itemHover(btn,item);}
    btn.onclick=()=>{tradeSelectedArmory=i;void updateTrade(resolvedCat);};
    armoryMount.append(btn);
    if(tradeSelectedArmory===i)selectFrame(btn);
  }
  const pSpecs=manifest.layouts.trade.sections['Trade - Player Slot'];
  for(let i=0;i<3;i++){
    const slotIdx=tradeOfferSlots[i];
    const offered=tr.myComplete?tr.myOffer?.items?.[i]:(slotIdx>=0?{id:inv[slotIdx]??0,days:meta[slotIdx]?.days??0,flag:meta[slotIdx]?.flag??0}:null);
    const item=offered?.id?resolvedCat.items.get(offered.id):null;
    if(item){
      const hit=$('div',{className:'trade-slot'});position(hit,pSpecs[i].rect);itemSlotNode(item,pSpecs[i].rect,playerMount,offered);itemHover(hit,item);playerMount.append(hit);
    }
  }
  const tSpecs=manifest.layouts.trade.sections['Trade - Target Slot'];
  for(let i=0;i<3;i++){
    const offered=tr.oppComplete?tr.oppOffer?.items?.[i]:null;
    const item=offered?.id?resolvedCat.items.get(offered.id):null;
    if(item){
      const hit=$('div',{className:'trade-slot'});position(hit,tSpecs[i].rect);itemSlotNode(item,tSpecs[i].rect,targetMount,offered);itemHover(hit,item);targetMount.append(hit);
    }
  }
  const addBanner=(spec,active)=>{
    const info=source(spec.texture);if(!info)return;
    const [x,y,r,b]=spec.rect,w=r-x,h=b-y;
    const div=$('div',{className:'trade-banner'});
    Object.assign(div.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',backgroundImage:`url("${info.url}")`,backgroundPosition:`0px ${active?-(info.height/2):0}px`});
    bannerMount.append(div);
  };
  addBanner(NATIVE_TRADE_LAYOUT.oppCompleteBanner,tr.oppComplete);
  addBanner(NATIVE_TRADE_LAYOUT.oppAcceptBanner,tr.oppAccept);
  const putNum=(val,pos)=>{const d=$('span',{className:'trade-amount',textContent:String(Math.trunc(val||0))});d.style.left=pos[0]+'px';d.style.top=pos[1]+'px';textMount.append(d);};
  const showMyGig=tr.myComplete?(tr.myOffer?.gigas??0):tradeOfferGigas;
  const showMyBst=tr.myComplete?(tr.myOffer?.botstract??0):tradeOfferBotstract;
  putNum(showMyGig,NATIVE_TRADE_LAYOUT.myGigasPos);
  putNum(showMyBst,NATIVE_TRADE_LAYOUT.myBotstractPos);
  if(tr.oppComplete){
    putNum(tr.oppOffer?.gigas??0,NATIVE_TRADE_LAYOUT.oppGigasPos);
    putNum(tr.oppOffer?.botstract??0,NATIVE_TRADE_LAYOUT.oppBotstractPos);
  }
  putNum(Math.max(0,(state.game.character?.gigas??0)-showMyGig),NATIVE_TRADE_LAYOUT.remainGigasPos);
  putNum(Math.max(0,(state.game.character?.botStract??0)-showMyBst),NATIVE_TRADE_LAYOUT.remainBotstractPos);
  const setBtn=(b,vis,dis)=>{if(!b)return;b.hidden=!vis;if(b.setDisabled)b.setDisabled(dis);else b.disabled=dis;};
  setBtn(btns.Add,true,Boolean(tr.myComplete));
  setBtn(btns.Reset,true,Boolean(tr.myComplete));
  setBtn(btns.InputMoney,true,Boolean(tr.myComplete));
  setBtn(btns.InputOil,true,Boolean(tr.myComplete));
  setBtn(btns.Ready1,!tr.myComplete,Boolean(tr.myComplete));
  setBtn(btns.Ready2,Boolean(tr.myComplete),!tr.myComplete);
  if(!tr.myComplete||!tr.oppComplete){setBtn(btns.Ok1,true,true);setBtn(btns.Ok2,false,true);}
  else if(!tr.myAccept){setBtn(btns.Ok1,true,false);setBtn(btns.Ok2,false,true);}
  else{setBtn(btns.Ok1,false,true);setBtn(btns.Ok2,true,false);}
  const chatLines=(tr.chat??[]).map((line,idx)=>({text:line,sys:idx<9&&line.startsWith('[Trading')||/^\d+\./.test(line)}));
  updateNativeListbox(document.getElementById('trade-chat-list'),chatLines,entry=>$('p',{className:entry.sys?'sys':'',textContent:entry.text}),{stickToBottom:true});
}

// --- H5 Memo UI (ui_memo.sct + ui_280 / ui_281 / ui_285) ---
async function openMemoListModal(fetchFresh=true){
  if(fetchFresh)state=await request('memo-list');
  updateLobbyUnreadBadge(state.game);
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Memo Inbox');game.append(modal);
  const bd=NATIVE_MEMO_LAYOUT.listBackdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
  let selectedId=null;
  const spec=NATIVE_LISTBOX_SPECS.MEMO_LIST;
  const list=$('div',{className:'guild-popup-list memo-list',id:'memo-listbox'});
  position(list,spec.totalRect);
  modal.append(list);
  attachNativeListboxScrollbar(list,spec,(s,cb,aria)=>sprite(s,cb,{parent:modal,ariaLabel:aria,unclipped:true}));
  const drawRows=()=>{
    const rows=state.game?.memos??[];
    if(selectedId&&!rows.some(m=>m.id===selectedId))selectedId=null;
    updateNativeListbox(list,rows,m=>{
      const btn=$('button',{type:'button',className:'guild-popup-row'+(selectedId===m.id?' selected':''),textContent:formatNativeMemoRow(m.sender,m.date)});
      btn.onclick=()=>{selectedId=m.id;drawRows();};
      btn.ondblclick=()=>quiet(()=>openReadMemo(m.id));
      return btn;
    },{selectedKey:String(selectedId??'')});
  };
  const openReadMemo=async id=>{
    if(!id)return message(text(180,'You did not select a message to read.  Please try again.'));
    state=await request('memo-read',{id});
    updateLobbyUnreadBadge(state.game);
    if(state.game?.lastMemo)openViewMemoModal(state.game.lastMemo);
  };
  drawRows();
  const btnSpec=name=>row('memo','Memo List Button',name);
  sprite(btnSpec('NewMemo'),()=>openSendMemoModal(),{parent:modal,ariaLabel:'New memo',unclipped:true});
  sprite(btnSpec('Read'),()=>quiet(()=>openReadMemo(selectedId)),{parent:modal,ariaLabel:'Read memo',unclipped:true});
  sprite(btnSpec('Closed'),()=>{modal?.remove();modal=null;},{parent:modal,ariaLabel:'Close memo box',unclipped:true});
  sprite(btnSpec('Delete'),()=>{
    if(!selectedId)return message(text(180,'You did not select a message to read.  Please try again.'));
    quiet(async()=>{state=await request('memo-delete',{id:selectedId});selectedId=null;updateLobbyUnreadBadge(state.game);drawRows();});
  },{parent:modal,ariaLabel:'Delete memo',unclipped:true});
}
function openSendMemoModal(prefillRecipient=''){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Send Memo');game.append(modal);
  const bd=NATIVE_MEMO_LAYOUT.sendBackdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
  const nameRect=row('memo','Other','NameEditBox').rect;
  const bodyRect=row('memo','Other','MemoEditBox/TextBox').rect;
  const nameInput=field({name:'Recipient',rect:nameRect},{value:prefillRecipient||selectedPlayerName||'',maxLength:15,label:'Recipient',parent:modal});
  nameInput.style.color='#000';nameInput.style.caretColor='#000';
  const bodyArea=$('textarea',{className:'game-input memo-textarea',maxLength:100,placeholder:''});
  bodyArea.setAttribute('aria-label','Message content');
  position(bodyArea,bodyRect);
  modal.append(bodyArea);
  const closeToList=()=>void openMemoListModal(false);
  sprite(row('memo','Send Memo Button','Send'),()=>{
    const recipient=nameInput.value.trim();
    const messageText=bodyArea.value.trim();
    const own=state.game?.character?.name??'';
    if(!recipient)return message(text(229,'Please enter a BOT name'));
    if(recipient.toLowerCase()===own.toLowerCase())return message(text(438,'You cannot send a message to yourself.'));
    if(!messageText)return message(text(178,'There is no message entered  Please try again.'));
    quiet(async()=>{state=await request('memo-send',{recipient,message:messageText});await openMemoListModal();message(text(430,'Message sent!'));});
  },{parent:modal,ariaLabel:'Send memo',unclipped:true});
  sprite(row('memo','Send Memo Button','Cancel'),closeToList,{parent:modal,ariaLabel:'Cancel memo',unclipped:true});
  focusNativeEdit(prefillRecipient?bodyArea:nameInput);
}
function openViewMemoModal(memo){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','View Memo');game.append(modal);
  const bd=NATIVE_MEMO_LAYOUT.viewBackdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
  const nameRect=row('memo','Other','NameEditBox').rect;
  const bodyRect=row('memo','Other','MemoEditBox/TextBox').rect;
  const fromLbl=createUiText({color:'#000000',valign:'center'});
  fromLbl.draw(memo.sender??'',nameRect[0]+2,nameRect[1],nameRect[2]-nameRect[0]-4,nameRect[3]-nameRect[1]);
  modal.append(fromLbl.root);
  const msgTxt=createUiText({className:'ui-text-wrap',color:'#000000',lineHeight:14});
  msgTxt.draw(memo.message??'',bodyRect[0]+2,bodyRect[1]+2,bodyRect[2]-bodyRect[0]-4,bodyRect[3]-bodyRect[1]);
  modal.append(msgTxt.root);
  sprite(row('memo','View Memo Button','Answer'),()=>openSendMemoModal(memo.sender??''),{parent:modal,ariaLabel:'Reply to memo',unclipped:true});
  sprite(row('memo','View Memo Button','Cancel'),()=>void openMemoListModal(false),{parent:modal,ariaLabel:'Close memo',unclipped:true});
}

// --- H6 Gift UI (ui_gift.sct + ui_putitem.sct + ui_290..298 / ui_063) ---
async function openGiftListModal(fetchFresh=true){
  const [cat]=await Promise.all([catalog(),ensureInventory()]);
  if(fetchFresh)state=await request('gift-list');
  updateLobbyUnreadBadge(state.game);
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Gift Box');game.append(modal);
  const bd=NATIVE_GIFT_LAYOUT.listBackdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
  let selectedIdx=-1;
  const spec=NATIVE_LISTBOX_SPECS.GIFT_LIST;
  const list=$('div',{className:'guild-popup-list memo-list',id:'gift-listbox'});
  position(list,spec.totalRect);
  modal.append(list);
  attachNativeListboxScrollbar(list,spec,(s,cb,aria)=>sprite(s,cb,{parent:modal,ariaLabel:aria,unclipped:true}));
  const drawRows=()=>{
    const rows=state.game?.gifts??[];
    if(selectedIdx>=rows.length)selectedIdx=-1;
    updateNativeListbox(list,rows,(g,idx)=>{
      const btn=$('button',{type:'button',className:'guild-popup-row'+(selectedIdx===idx?' selected':''),textContent:formatNativeGiftRow(g.sender,g.title,g.date)});
      btn.style.color=g.claimed?NATIVE_GIFT_LAYOUT.claimedColor:NATIVE_GIFT_LAYOUT.unclaimedColor;
      btn.onclick=()=>{selectedIdx=idx;drawRows();};
      btn.ondblclick=()=>{if(!g.claimed)openViewGiftModal(cat,g);};
      return btn;
    },{selectedKey:String(selectedIdx)});
  };
  drawRows();
  const btnSpec=name=>row('gift','Gift List Button',name);
  sprite(btnSpec('NewGift'),()=>void openSendGiftModal(),{parent:modal,ariaLabel:'New gift'});
  sprite(btnSpec('GiftView'),()=>{
    const g=(state.game?.gifts??[])[selectedIdx];
    if(!g)return message(text(152,'Gifts have not been selected.  Please check and try again.'));
    if(g.claimed)return message(text(149,'You have nothing.  Please check and try again.'));
    openViewGiftModal(cat,g);
  },{parent:modal,ariaLabel:'View gift'});
  sprite(btnSpec('Closed'),()=>{modal?.remove();modal=null;},{parent:modal,ariaLabel:'Close gift box'});
  sprite(btnSpec('DeleteGift'),()=>{
    if(selectedIdx<0)return message(text(155,'The gift you wish to delete has not been selected.  Please select one and try again.'));
    quiet(async()=>{state=await request('gift-delete',{index:selectedIdx});selectedIdx=-1;updateLobbyUnreadBadge(state.game);drawRows();});
  },{parent:modal,ariaLabel:'Delete gift'});
}
async function openSendGiftModal({recipient=''}={}){
  const [cat]=await Promise.all([catalog(),ensureInventory()]);
  let giftType=0,selectedSlot=-1,gigasAmt=0,botstractAmt=0,recVal=recipient||selectedPlayerName||'',titleVal='';
  const render=()=>{
    modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Send Gift');game.append(modal);
    const bd=NATIVE_GIFT_LAYOUT.sendBackdrop;
    image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
    const st=NATIVE_GIFT_LAYOUT.sendStrip;
    const stripEl=image(st.texture,st.rect[0],st.rect[1],st.rect[2]-st.rect[0],(st.rect[3]-st.rect[1])*3,modal);
    if(stripEl){const sh=st.rect[3]-st.rect[1];stripEl.style.top=(st.rect[1]-giftType*sh)+'px';stripEl.style.clipPath=`inset(${giftType*sh}px 0 ${(2-giftType)*sh}px 0)`;}
    const nameInput=field({name:'Recipient',rect:row('gift','Send Gift Other','NameEditBox').rect},{value:recVal,maxLength:15,label:'Gift recipient',parent:modal});
    nameInput.style.color='#000';nameInput.style.caretColor='#000';
    nameInput.addEventListener('input',()=>{recVal=nameInput.value;});
    const titleInput=field({name:'Gift Title',rect:row('gift','Send Gift Other','GiftTitleEditBox').rect},{value:titleVal,maxLength:29,label:'Gift subject',parent:modal});
    titleInput.style.color='#000';titleInput.style.caretColor='#000';
    titleInput.addEventListener('input',()=>{titleVal=titleInput.value;});
    const typeChoices=NATIVE_GIFT_LAYOUT.typeOptions.map(opt=>({value:opt.mode,label:text(opt.stringId,opt.label)}));
    selectBox(NATIVE_GIFT_LAYOUT.typeDropdownSection,typeChoices,giftType,'선물 종류',{
      parent:modal,
      fieldColor:'#000000',
      onChange:next=>{giftType=Number(next);render();},
    });
    const btn=name=>row('gift','Send Gift Button',name);
    if(giftType===0){
      const slotRect=row('gift','Send Gift Other','ItemSlot').rect;
      if(selectedSlot>=0){
        const iid=state.game?.inventory?.[selectedSlot]??0;
        const item=iid?cat.items.get(iid):null;
        if(item)itemSlotNode(item,slotRect,modal,state.game?.inventoryMeta?.[selectedSlot]);
      }
      sprite(btn('PutItem'),()=>openPutItemPicker(cat,selectedSlot,slotIdx=>{selectedSlot=slotIdx;render();}),{parent:modal,ariaLabel:'Select armory item'});
      sprite(btn('OutItem'),()=>{selectedSlot=-1;render();},{parent:modal,ariaLabel:'Clear gift item'});
    }else if(giftType===1){
      const mr=row('gift','Send Gift Other','MoneyTextBox').rect;
      const amtLbl=createUiText({color:'#000000',valign:'center'});
      amtLbl.draw(String(gigasAmt),mr[0],mr[1],mr[2]-mr[0],mr[3]-mr[1]);
      modal.append(amtLbl.root);
      sprite(btn('GoldEdit'),()=>openInputPrompt({
        title:'기가 선물',
        promptText:text(457,'Please enter the amount of Gigas.')+' '+text(459,'(max : %d)').replace('%d',String(state.game?.character?.gigas??0)),
        initialValue:String(gigasAmt||''),maxLength:10,
        onSubmit:v=>{gigasAmt=Math.max(0,Math.trunc(Number(v)||0));render();}
      }),{parent:modal,ariaLabel:'Edit Gigas gift amount'});
    }else{
      const br=row('gift','Send Gift Other','BoltTextBox').rect;
      const amtLbl=createUiText({color:'#000000',valign:'center'});
      amtLbl.draw(String(botstractAmt),br[0],br[1],br[2]-br[0],br[3]-br[1]);
      modal.append(amtLbl.root);
      sprite(btn('BoltEdit'),()=>openInputPrompt({
        title:'봇스트랙트 선물',
        promptText:text(458,'Please enter the amount of Bot-stract.')+' '+text(459,'(max : %d)').replace('%d',String(state.game?.character?.botStract??0)),
        initialValue:String(botstractAmt||''),maxLength:10,
        onSubmit:v=>{botstractAmt=Math.max(0,Math.trunc(Number(v)||0));render();}
      }),{parent:modal,ariaLabel:'Edit Bot-stract gift amount'});
    }
    sprite(btn('Send'),()=>{
      const target=nameInput.value.trim(),subj=titleInput.value.trim();
      const own=state.game?.character?.name??'';
      if(!target)return message(text(229,'Please enter a BOT name'));
      if(target.toLowerCase()===own.toLowerCase())return message(text(437,'There is not a possibility of sending the futures to oneself.'));
      if(!subj)return message(text(150,'This has no gift title.  Please check and try again.'));
      if(giftType===0&&selectedSlot<0)return message(text(152,'Gifts have not been selected.  Please check and try again.'));
      if(giftType===0){
        const giftItemId=state.game?.inventory?.[selectedSlot]??0;
        if(!canInventoryGiftItem(giftItemId?cat.items.get(giftItemId):null))
          return message(text(146,'The selected item cannot be sent to someone else as a gift.'));
      }
      if(giftType===1&&(gigasAmt<=0||gigasAmt>(state.game?.character?.gigas??0)))return message(text(153,'game points have not been input.  Please try again.'));
      if(giftType===2&&(botstractAmt<=0||botstractAmt>(state.game?.character?.botStract??0)))return message(text(154,'Collected items have not been input.  Please try again.'));
      quiet(async()=>{
        state=await request('gift-send',{giftType,recipient:target,title:subj,itemSlot:selectedSlot,gigas:gigasAmt,botstract:botstractAmt});
        await openGiftListModal();
        message('Gift sent!');
      });
    },{parent:modal,ariaLabel:'Send gift'});
    sprite(btn('Closed'),()=>quiet(openGiftListModal),{parent:modal,ariaLabel:'Close send gift'});
    focusNativeEdit(nameInput);
  };
  render();
}
function openPutItemPicker(cat,currentSlot,onDone){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Select Armory Item');game.append(modal);
  const bd=NATIVE_GIFT_LAYOUT.putItemBackdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
  let picked=currentSlot;
  const slots=manifest.layouts.putitem.sections['Armory Slot'];
  const inv=state.game?.inventory??[],meta=state.game?.inventoryMeta??[];
  const cells=[];
  for(let i=0;i<10;i++){
    const rect=slots[i].rect,iid=inv[i]??0,item=iid?cat.items.get(iid):null;
    const btn=$('button',{type:'button',className:'trade-slot'+(picked===i?' selected':'')});
    position(btn,rect);
    const giftable=canInventoryGiftItem(item);
    if(item){
      itemSlotNode(item,rect,modal,meta[i]);itemHover(btn,item);
      if(!giftable)btn.style.opacity='.45';
    }
    btn.onclick=()=>{if(!item||!giftable)return;picked=i;cells.forEach((c,k)=>c.classList.toggle('selected',k===i));};
    modal.append(btn);cells.push(btn);
  }
  sprite(row('putitem','Main Button','Put'),()=>onDone(picked),{parent:modal,ariaLabel:'Confirm armory item'});
  sprite(row('putitem','Main Button','Closed'),()=>onDone(currentSlot),{parent:modal,ariaLabel:'Close item picker'});
}
function openViewGiftModal(cat,gift){
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','View Gift');game.append(modal);
  const bd=NATIVE_GIFT_LAYOUT.viewBackdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
  const gt=gift.giftType??0;
  const st=NATIVE_GIFT_LAYOUT.viewStrip;
  const stripEl=image(st.texture,st.rect[0],st.rect[1],st.rect[2]-st.rect[0],(st.rect[3]-st.rect[1])*3,modal);
  if(stripEl){const sh=st.rect[3]-st.rect[1];stripEl.style.top=(st.rect[1]-gt*sh)+'px';stripEl.style.clipPath=`inset(${gt*sh}px 0 ${(2-gt)*sh}px 0)`;}
  const nr=row('gift','Get Gift Other','NameTextBox').rect;
  const tr=row('gift','Get Gift Other','GiftTitleEditBox').rect;
  const senderLbl=createUiText({color:'#000000',valign:'center'});
  senderLbl.draw(gift.sender??'',nr[0],nr[1],nr[2]-nr[0],nr[3]-nr[1]);
  const titleLbl=createUiText({color:'#000000',valign:'center'});
  titleLbl.draw(gift.title??'',tr[0],tr[1],tr[2]-tr[0],tr[3]-tr[1]);
  modal.append(senderLbl.root,titleLbl.root);
  if(gt===0&&gift.itemId>0){
    const item=cat.items.get(gift.itemId);
    if(item)itemSlotNode(item,row('gift','Get Gift Other','ItemSlot').rect,modal,{id:gift.itemId,days:gift.itemDur,flag:gift.itemFlag});
  }else if(gt===1){
    const mr=row('gift','Get Gift Other','MoneyTextBox').rect;
    const l=createUiText({color:'#000000',valign:'center'});
    l.draw(String(gift.gigas??0),mr[0],mr[1],mr[2]-mr[0],mr[3]-mr[1]);
    modal.append(l.root);
  }else if(gt===2){
    const br=row('gift','Get Gift Other','BoltTextBox').rect;
    const l=createUiText({color:'#000000',valign:'center'});
    l.draw(String(gift.botstract??0),br[0],br[1],br[2]-br[0],br[3]-br[1]);
    modal.append(l.root);
  }
  sprite(row('gift','Get Gift Button','Get'),()=>quiet(async()=>{
    state=await request('gift-claim',{index:gift.index,giftType:gt});
    await openGiftListModal(false);
    message('Gift received!');
  }),{parent:modal,disabled:Boolean(gift.claimed),ariaLabel:'Accept gift'});
  sprite(row('gift','Get Gift Button','Closed'),()=>quiet(openGiftListModal),{parent:modal,ariaLabel:'Close view gift'});
}
function openShopGiftModal(cat,entry,pickedItem=null){
  const options=shopOptions(entry,cat.items).filter(canShopGiftItem);
  if(!options.length)return message(text(146,'The selected item cannot be sent to someone else as a gift.'));
  if(!pickedItem&&options.length>1){
    return openBuyOption(cat,entry,renderShop,selection=>openShopGiftModal(cat,entry,selection),options);
  }
  const selectedItem=pickedItem||options[0],recVal=selectedPlayerName||'',titleVal='';
  modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','Gift '+entry.name);game.append(modal);
  const bd=NATIVE_GIFT_LAYOUT.sendBackdrop;
  image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
  const st=NATIVE_GIFT_LAYOUT.sendStrip;
  const stripEl=image(st.texture,st.rect[0],st.rect[1],st.rect[2]-st.rect[0],(st.rect[3]-st.rect[1])*3,modal);
  if(stripEl){const sh=st.rect[3]-st.rect[1];stripEl.style.clipPath=`inset(0 0 ${sh*2}px 0)`;}
  const nameInput=field({name:'Gift recipient',rect:row('gift','Send Gift Other','NameEditBox').rect},{value:recVal,maxLength:15,label:'Gift recipient',parent:modal});
  nameInput.style.color='#000';nameInput.style.caretColor='#000';
  const titleInput=field({name:'Gift subject',rect:row('gift','Send Gift Other','GiftTitleEditBox').rect},{value:titleVal,maxLength:29,label:'Gift subject',parent:modal});
  titleInput.style.color='#000';titleInput.style.caretColor='#000';
  selectBox(NATIVE_GIFT_LAYOUT.typeDropdownSection,[{value:0,label:text(445,'General item')}],0,'선물 종류',{
    parent:modal,
    disabled:true,
    fieldColor:'#000000',
  });
  const iconMount=$('div',{});modal.append(iconMount);
  itemSlotNode(selectedItem,row('gift','Send Gift Other','ItemSlot').rect,iconMount);
  const priceLabel=createUiText({color:'#000000'});priceLabel.draw(buyPriceText(selectedItem,text),426,304,165,16);iconMount.append(priceLabel.root);
  sprite(row('gift','Send Gift Button','Send'),()=>{
    const recipient=nameInput.value.trim(),title=titleInput.value.trim();
    const own=state.game?.character?.name??'';
    if(!recipient)return message(text(229,'Please enter a BOT name'));
    if(recipient.toLowerCase()===own.toLowerCase())return message(text(437,'There is not a possibility of sending the futures to oneself.'));
    if(!title)return message(text(150,'This has no gift title.  Please check and try again.'));
    quiet(async()=>{
      state=await request('gift-shop',{recipient,title,itemId:selectedItem.id});
      modal?.remove();modal=null;
      await renderShop();
      message('선물을 보냈습니다!');
    });
  },{parent:modal,ariaLabel:'Send shop gift'});
  sprite(row('gift','Send Gift Button','Closed'),()=>{modal?.remove();modal=null;},{parent:modal,ariaLabel:'Close shop gift'});
  focusNativeEdit(nameInput);
}

// --- H7 Ranking UI (ui_rank.sct + ui_ranking_frame.dds) ---
async function openRankModal(initialTab=0,initialQuery=''){
  let activeTab=initialTab,searchQuery=initialQuery;
  const loadAndDraw=async()=>{
    state=await request('rank-list',{tab:activeTab,query:searchQuery});
    modal?.remove();modal=$('div',{className:'ui-modal'});modal.setAttribute('role','dialog');modal.setAttribute('aria-label','순위');game.append(modal);
    const bd=NATIVE_RANK_LAYOUT.backdrop;
    image(bd.texture,bd.rect[0],bd.rect[1],bd.rect[2]-bd.rect[0],bd.rect[3]-bd.rect[1],modal);
    const body=$('div',{className:'rank-viewport'});
    position(body,NATIVE_RANK_LAYOUT.contentRect);
    const bar=$('div',{className:'rank-toolbar'});
    const pBtn=$('button',{type:'button',className:'rank-tab'+(activeTab===0?' active':''),textContent:'캐릭터 순위'});
    const gBtn=$('button',{type:'button',className:'rank-tab'+(activeTab===1?' active':''),textContent:'길드 순위'});
    pBtn.onclick=()=>{if(activeTab!==0){activeTab=0;quiet(loadAndDraw);}};
    gBtn.onclick=()=>{if(activeTab!==1){activeTab=1;quiet(loadAndDraw);}};
    const qInput=$('input',{type:'search',className:'rank-search',value:searchQuery,placeholder:'이름 검색',maxLength:15,'aria-label':'순위 검색'});
    const goBtn=$('button',{type:'button',className:'rank-search-btn',textContent:'검색'});
    const runSearch=()=>{searchQuery=qInput.value.trim();quiet(loadAndDraw);};
    goBtn.onclick=runSearch;
    qInput.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)runSearch();};
    bar.append(pBtn,gBtn,qInput,goBtn);
    const tableWrap=$('div',{className:'rank-table-wrap'});
    const tbl=$('table',{className:'rank-table'});
    const thead=$('thead'),trh=$('tr');
    const cols=activeTab===1?['순위','길드','길드장','인원','점수']:['순위','이름','유형','레벨','경험치','길드'];
    cols.forEach(c=>trh.append($('th',{textContent:c})));
    thead.append(trh);
    const tbody=$('tbody');
    const rows=state.game?.rankings?.entries??[];
    if(!rows.length){
      const tr=$('tr');tr.append($('td',{colSpan:cols.length,className:'rank-empty',textContent:'검색 결과가 없습니다.'}));tbody.append(tr);
    }else{
      for(const r of rows){
        const tr=$('tr');
        if(activeTab===1){
          [String(r.rank),r.name,r.extra,`${r.level}/${r.secondaryMetric}`,String(r.primaryMetric)].forEach(v=>tr.append($('td',{textContent:v})));
        }else{
          const botLabel=r.botTypeName??koText(NATIVE_LOBBY_BOT_TYPES[r.botType]?.name??'-');
          [String(r.rank),r.name,botLabel,String(r.level),String(r.primaryMetric),r.extra||'-'].forEach(v=>tr.append($('td',{textContent:v})));
        }
        tbody.append(tr);
      }
    }
    tbl.append(thead,tbody);
    tableWrap.append(tbl);
    body.append(bar,tableWrap);
    modal.append(body);
    sprite(row('rank','Button','Close'),()=>{modal?.remove();modal=null;},{parent:modal,ariaLabel:'순위 창 닫기',unclipped:true});
  };
  await loadAndDraw();
}

fit();
// F5 is the game macro key, not a browser reload shortcut. Ctrl+F5 is still available.
document.addEventListener('keydown',event=>{
  if(event.code==='F5'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey&&
    (screen!=='sector'||!sectorView))event.preventDefault();
},{capture:true});
try{
  const headers=sessionToken?{'x-bots-session':sessionToken}:{};
  const netReq=fetch('/api/net-config').then(r=>r.ok?r.json():netConfig).catch(()=>netConfig);
  const stateReq=fetch('/api/client/state',{headers}).then(r=>r.json());
  const mapsReq=fetchCachedJson('/assets/ui/maps.json',{pin:true});
  const itemsReq=catalog().catch(()=>null);
  const shopUiReq=loadShopUi().catch(()=>null);
  const response=await fetch('/assets/ui/manifest.json');
  if(!response.ok)throw Error('UI resources unavailable');
  const [manifestData,mapsData,netData,active]=await Promise.all([response.json(),mapsReq,netReq,stateReq,itemsReq,shopUiReq]);
  uiProfile=await fetch('/api/ui-profile',{cache:'no-store'}).then(r=>r.ok?r.json():{}).catch(()=>({}));
  rawUiManifest=manifestData;uiProfile=validateUiProfile(uiProfile,rawUiManifest);manifest=applyUiOverrides(structuredClone(manifestData),uiProfile);applyUiPresentation();
  setInterval(pollUiProfile,5000);
  setInterval(()=>{if(!document.hidden&&screen!=='sector')refreshNetConfigForLobby();},5000);
  if(uiProfile.serverName){document.title=uiProfile.serverName;const title=document.createElement('span');title.textContent=uiProfile.serverName;title.className='server-display-name';document.querySelector('footer')?.prepend(title);}
  mapCatalog=mapsData.tables;
  netConfig=netData;
  syncFooterControls();
  syncDebugMenu();
  refreshCatalogScaling();
  if(netConfig?.assetBaseUrl)setAssetBaseUrl(netConfig.assetBaseUrl);
  if(netConfig?.assetVersion)setAssetCacheVersion(netConfig.assetVersion);
  if(netConfig?.binaryMeshes)setBinaryMeshesEnabled(true);
  // Warm immediate screen art & tiny UI SFX (200 KB) before showing the initial screen, with zero artificial delay.
  const initialImages=active.authenticated
    ?(active.game?.room?['data/ui/ui_300.tga']:active.game?.ready||active.game?.character?['data/ui/ui_200.tga']:['data/ads/adban_main.jpg','data/ui/ui_130.tga','data/ui/ui_150.tga','data/ui/ui_131.tga'])
    :['data/ads/adban_main.jpg','data/ui/ui_100.tga','data/ads/adban_login.tga','data/ui/ui_110.tga','data/ui/ui_111.tga','data/ui/ui_112.tga'];
  void nativeAudio.preloadUiSounds();
  await Promise.all(initialImages.map(p=>preloadImage(source(p)?.url,{priority:'high'})));
  if(active.authenticated){
    if(active.token){sessionToken=active.token;try{window.sessionStorage?.setItem('bots_session',active.token);}catch{}claimSessionTab(active.token);}
    state=active;
    syncServerBlockedUsers(state);
    if(state.debugCheats)debugMenu.syncCheats(state.debugCheats);
    syncDebugMenu();
    if(state.game?.sector)await renderSector();
    else if(state.game?.room)renderRoom();
    else if(state.game?.ready)renderLobby();
    else if(state.game?.connected){if(state.game.character)await enterLobby();else renderCreate();}
    else renderWorld();
  }else renderLogin();
  fit();
}catch(error){status.textContent=error.message;const errorText=$('p',{className:'startup-error-v9',textContent:'게임 연결에 실패했습니다. '+error.message});game.replaceChildren(errorText);}


// ESC follows existing navigation buttons, preserving server leave operations.
window.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.repeat||event.defaultPrevented||event.isComposing||busy||modal||roomPopup||contextMenu)return;
  if(event.target?.closest?.('input,textarea,[contenteditable=true]'))return;
  const labels={world:'Back to login',channels:'Back to servers',lobby:'Exit to channels',room:'Leave room',shop:'Back to lobby',myinfo:'Back to lobby'};
  const label=labels[screen];if(!label)return;
  const button=game.querySelector('button[aria-label="'+label+'"]');
  if(button&&!button.disabled){event.preventDefault();button.click();}
});
