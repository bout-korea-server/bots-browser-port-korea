import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {NATIVE_LISTBOX_SPECS,NATIVE_GIFT_LAYOUT,NATIVE_RANK_LAYOUT,NATIVE_TRADE_LAYOUT,NATIVE_GUILD_POPUP_LAYOUT,NATIVE_ROOM_SLOT_TEXT_OFFSETS,NATIVE_CHAT_COLORS,NATIVE_CHANNEL_POPULATION_DIVISOR,getNativeChannelPopulationPercent,getNativeChannelPopulationState} from '../src/native-ui-layout.js';
import {createDebugMenuController} from '../src/debug-menu.js';

const css=readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
const client=readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
const manifest=JSON.parse(readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));

function sliceBetween(source,start,end){
  const from=source.indexOf(start);
  const to=source.indexOf(end,from+start.length);
  assert.ok(from>=0&&to>from,`${start} .. ${end}`);
  return source.slice(from,to);
}

test('the port uses the pre-trace Courier New typography without loading font assets',()=>{
  assert.match(css,/--game-font:"Courier New",monospace;--game-font-size:12px/);
  assert.match(css,/\.sector-plate-name\{font:13px\/14px var\(--game-font\)/);
  assert.match(css,/\.shop-card-name\{[^}]*font:var\(--game-font-size\)/);
  assert.doesNotMatch(css,/@font-face|image-rendering:pixelated/);
  assert.doesNotMatch(client,/loadAcclaimFont|native-bitmap-font/);
});

test('Sector chat uses the native history font size and yellow map text',()=>{
  assert.match(css,/\.sector-chat-history\{[^}]*font-size:13px/);
  assert.match(css,/\.sector-chat-history \.sector-chat-map-line\{[^}]*color:#ffff00/);
});

test('shop cell text and icons stack above the ui_413 slot button',()=>{
  const sprite=css.match(/\.sprite\{[^}]*\}/)[0];
  assert.match(sprite,/z-index:3/);
  assert.match(sprite,/overflow:hidden/);
  assert.match(css,/\.panel-value,\.shop-name,\.shop-price\{[^}]*z-index:4/);
  assert.match(css,/\.shop-card-name,\.shop-dialog-text\{[^}]*z-index:4/);
  assert.match(css,/\.shop-card-glyph\{[^}]*z-index:4/);
  assert.match(css,/\.item-icon\{[^}]*z-index:4/);
  assert.doesNotMatch(css,/\.shop-cell-mark/);
  assert.match(css,/\.label\{[^}]*z-index:4/);
  const shop=sliceBetween(client,'async function renderShop','function renderLobby');
  assert.doesNotMatch(shop,/shop-cell-mark/);
  assert.match(shop,/wrongBotPart[\s\S]*staticFrame:3/);
  assert.match(shop,/const next=tryOnEquipment\(previewEquipment\(\),item,playerBot\);if\(!next\)return;shopTryOn=next;/);
  assert.match(shop,/itemIconNode\(item,\[x\+SHOP_CELL_ICON_RECT\[0\],y\+SHOP_CELL_ICON_RECT\[1\],x\+SHOP_CELL_ICON_RECT\[2\],y\+SHOP_CELL_ICON_RECT\[3\]\]\)/);
  assert.doesNotMatch(shop,/shop-stats/);
  assert.match(shop,/shop-card-name/);
  assert.match(shop,/shopCardRows\(entry\.headIds\.slice\(1\)/);
  assert.match(shop,/shopEntries\(cat\.data,shopTab,shopSub,activePartsBot\)/);
  assert.match(shop,/selectBox\(SHOP_PARTS_DROPDOWN,/);
});

test('Shop Buy art paints the full sprite while the original hit rectangles stay fixed',()=>{
  const {images,layouts}=manifest;
  const sections=layouts.shop.sections;
  const asset=images['data/ui/ui_414.tga'];
  const shop=sliceBetween(client,'async function renderShop','function renderLobby');
  assert.match(shop,/sprite\(layout\['Buy Button'\]\[i\][^\n]*unclipped:true/);
  assert.match(client,/if\(unclipped\)button\.style\.overflow='visible'/);
  sections['Buy Button'].forEach((button,index)=>{
    const card=sections['Shop Item Slot'][index].rect;
    const [x,y]=button.draw;
    assert.ok(x>=card[0]&&y>=card[1]&&x+asset.width<=card[2]&&y+asset.height/4<=card[3]);
    assert.ok(x+asset.width<406,'art stops before the native inventory panel');
    assert.equal(x-button.rect[0],index%2===0?0:3);
  });
});

test('Shop ResetParts keeps the native ui_415 strip and restores the try-on',()=>{
  const reset=manifest.layouts.shop.sections['Main Button'].find(row=>row.name==='ResetParts');
  assert.deepEqual(reset.rect,[517,307,587,328]);
  assert.deepEqual(reset.draw,[517,307]);
  assert.deepEqual(reset.pieces,[1,4]);
  assert.equal(reset.texture,'data/ui/ui_415.tga');
  const image=manifest.images['data/ui/ui_415.tga'];
  assert.equal(image.width,71);
  assert.equal(image.height,88);
  const shop=sliceBetween(client,'async function renderShop','function renderLobby');
  assert.match(shop,/spec\.name==='ResetParts'&&inventoryTab!==3&&!stashOpen\)sprite\(spec,\(\)=>\{shopTryOn=null;/);
  assert.doesNotMatch(shop,/['"]Restore['"]/);
});

test('lobby draw does not blit the loaded adban_lobby sheet',()=>{
  const lobby=sliceBetween(client,'function renderLobby','function messageDialog');
  assert.match(lobby,/image\('data\/ui\/ui_200\.tga',0,0,800,600\)/);
  assert.match(lobby,/nativeStrip\('data\/ui\/ui_211\.tga',572,107,1,3,playerTab\)/);
  assert.doesNotMatch(lobby,/image\('data\/ads\/adban_lobby\.tga'/);
  assert.match(lobby,/\+0x1c74/);
  const ad=manifest.images['data/ads/adban_lobby.tga'];
  assert.equal(ad.width,200);
  assert.equal(ad.height,140);
});

test('lobby player names use the listbox first item and 18px rows',()=>{
  const spec=NATIVE_LISTBOX_SPECS.PLAYER_LIST;
  assert.deepEqual(spec.firstItem,[587,144]);
  assert.deepEqual(spec.itemSize,[147,18]);
  assert.equal(spec.maxPage,7);
  const height=spec.maxPage*spec.itemSize[1];
  assert.match(css,new RegExp(`\\.player-list\\{[^}]*z-index:4;left:${spec.firstItem[0]}px;top:${spec.firstItem[1]}px;width:${spec.itemSize[0]}px;height:${height}px`));
  assert.match(css,new RegExp(`\\.player-item\\{[^}]*height:${spec.itemSize[1]}px;line-height:12px;margin:0;padding:0`));
  assert.match(css,/\:root \.player-list\{[^}]*left:587px;top:144px;[^}]*line-height:12px;padding:0/);
  assert.doesNotMatch(css,/left:581px/);
  assert.doesNotMatch(css,/top:163px/);
  const update=sliceBetween(client,'function updateLobby','function renderCreateRoom');
  assert.match(update,/className:'player-item'/);
  assert.match(update,/NATIVE_LISTBOX_SPECS\.PLAYER_LIST\.columns/);
  assert.match(update,/createUiText\(\{color:'#000000',valign:'center'\}\)/);
  assert.match(update,/cols\.name\.left,0,cols\.name\.width,rowHeight/);
  assert.match(update,/cols\.type\.left,0,cols\.type\.width,rowHeight/);
});

test('Create Room matches native ui_lobby.sct controls without Max Level dropdown and native dropdowns include scrollbar controls',()=>{
  const create=sliceBetween(client,'function renderCreateRoom','function renderChangePassword');
  assert.match(create,/popup\('data\/ui\/ui_216\.tga',185,131/);
  assert.match(create,/row\('lobby','Sub EditBox\(Create Game\)','Name'\)/);
  assert.match(create,/row\('lobby','Sub EditBox\(Create Game\)','Password'\)/);
  assert.match(create,/selectBox\('1\. Lobby - CreateRoom \(GameRule\)'/);
  assert.doesNotMatch(create,/Limited Level|Max level/);
  const selectFn=sliceBetween(client,'function selectBox','function renderCreateRoom');
  assert.match(selectFn,/scrollUp&&scrollDown&&scrollBar/);
  assert.match(selectFn,/bitmap-select-track/);
  assert.match(selectFn,/native-listbox-thumb/);
  assert.match(css,/\.sector-chat-mode-field\{[^}]*ui_018\.png/);
  assert.match(css,/\.sector-chat-mode-menu\{[^}]*ui_017\.png/);
});

test('channel rows draw the native name, levels, ui_133 dot and ui_132 bar',()=>{
  assert.equal(NATIVE_CHANNEL_POPULATION_DIVISOR,500);
  assert.equal(getNativeChannelPopulationPercent(0),0);
  assert.equal(getNativeChannelPopulationPercent(3),0);
  assert.equal(getNativeChannelPopulationPercent(5),1);
  assert.equal(getNativeChannelPopulationPercent(250),50);
  assert.equal(getNativeChannelPopulationPercent(455),91);
  assert.equal(getNativeChannelPopulationPercent(500),100);
  assert.equal(getNativeChannelPopulationPercent(-1),0);
  assert.equal(getNativeChannelPopulationPercent(1.5),0);
  assert.equal(getNativeChannelPopulationPercent(0x8000),0);
  // players=3 is under 1%, so the name still draws and the bar stays off.
  assert.deepEqual(getNativeChannelPopulationState(getNativeChannelPopulationPercent(3)),{dotFrame:0,barFrame:-1,barWidth:0});
  assert.equal(getNativeChannelPopulationState(getNativeChannelPopulationPercent(250)).barFrame,0);
  const view=sliceBetween(client,'function renderChannels','async function enterLobby');
  assert.match(view,/getNativeChannelPopulationPercent\(channel\.players\)/);
  assert.match(view,/getNativeChannelPopulationState\(percent\)/);
  assert.match(view,/label\(channel\.name,cols\.name\[0\],cols\.name\[1\]\)/);
  assert.match(view,/label\(String\(channel\.minLevel\),cols\.minLevel\[0\],cols\.minLevel\[1\]\)/);
  assert.match(view,/label\(String\(channel\.maxLevel\),cols\.maxLevel\[0\],cols\.maxLevel\[1\]\)/);
  assert.match(view,/nativeStrip\('data\/ui\/ui_133\.tga',cols\.indicator\[0\],cols\.indicator\[1\],4,1,pop\.dotFrame\)/);
  assert.match(view,/className:'channel-population'/);
  assert.match(view,/source\('data\/ui\/ui_132\.tga'\)/);
  assert.match(view,/height:\(barSpan\+1\)\+'px'/);
  assert.match(view,/disabled:percent>100/);
  const dot=manifest.images['data/ui/ui_133.tga'];
  const bar=manifest.images['data/ui/ui_132.tga'];
  assert.deepEqual([dot.width,dot.height],[48,12]);
  assert.deepEqual([bar.width,bar.height],[102,9]);
});

test('Create Guild / input prompt uses native ui_060.tga (186,167,428,265) and aligns ui_chpwd / ui_inputdata controls cleanly',()=>{
  const promptFn=sliceBetween(client,'function openInputPrompt','function openTradePrompt');
  assert.match(promptFn,/NATIVE_INPUT_DIALOG_LAYOUT\.backdrop\.texture/);
  assert.match(promptFn,/bx=186,by=167,bw=428,bh=265/);
  assert.doesNotMatch(promptFn,/ui_lobby_popup_input/);
  assert.match(promptFn,/row\('chpwd','Ohter','TextBoxContents'\)/);
  assert.match(promptFn,/row\('chpwd','Ohter','TextBoxName'\)/);
  assert.match(promptFn,/row\(fieldLabel\?'chpwd':'inputdata','Button','Ok'\)/);
  const bg=manifest.images['data/ui/ui_060.tga'];
  assert.deepEqual([bg.width,bg.height],[428,265]);
  const chpwd=manifest.layouts.chpwd.sections;
  assert.deepEqual(chpwd.Button.find(b=>b.name==='Ok').rect,[255,363,371,407]);
  assert.deepEqual(chpwd.Button.find(b=>b.name==='Cancel').rect,[420,363,536,407]);
});

test('H5 Memo, H6 Gift, and H7 Ranking buttons use native layouts without stubs',()=>{
  const lobbyFn=sliceBetween(client,'function renderLobby','function messageDialog');
  assert.match(lobbyFn,/spec\.name==='Memo'[^\n]*openMemoListModal/);
  assert.match(lobbyFn,/spec\.name==='Gift'[^\n]*openGiftListModal/);
  assert.match(lobbyFn,/spec\.name==='Rank'[^\n]*openRankModal/);
  const shopFn=sliceBetween(client,'async function renderShop','function renderLobby');
  assert.match(shopFn,/layout\['Gift Button'\]\[i\][^\n]*openShopGiftModal/);
  assert.doesNotMatch(shopFn,/no server handler/);
  const ctxFn=sliceBetween(client,'function openLobbyContextMenu','function openInputPrompt');
  assert.match(ctxFn,/openSendGiftModal\(\{recipient:targetName\}\)/);
  assert.doesNotMatch(ctxFn,/Milestone H6/);
});

test('Ranking Close draws unclipped inside [192,55,592,485] dark cutout and Send Gift uses native dropdown 18 + buyoption',()=>{
  assert.deepEqual(NATIVE_RANK_LAYOUT.backdrop.rect,[172,13,646,596]);
assert.deepEqual(NATIVE_RANK_LAYOUT.contentRect,[192,55,594,481]);
assert.deepEqual(NATIVE_TRADE_LAYOUT.armoryPagePos,[589,49]);
assert.deepEqual(NATIVE_TRADE_LAYOUT.chatInputRect,[379,570,774,584]);
assert.equal(NATIVE_TRADE_LAYOUT.chatMaxLength,55);
assert.equal(NATIVE_CHAT_COLORS[2],'#ff0000');
assert.equal(NATIVE_CHAT_COLORS[8],'#00aa00');
assert.equal(NATIVE_ROOM_SLOT_TEXT_OFFSETS.guildY,0x75);
assert.equal(NATIVE_ROOM_SLOT_TEXT_OFFSETS.nameWithGuildY,0x83);
  assert.equal(NATIVE_GIFT_LAYOUT.typeDropdownSection,'18. Gift - 선물 종류');
  const rankFn=client.slice(client.indexOf('async function openRankModal'));
  assert.match(rankFn,/sprite\(row\('rank','Button','Close'\)[^\n]*unclipped:true/);
  assert.match(css,/\.rank-viewport\{[^}]*background:#14171f/);
  const sendGiftFn=sliceBetween(client,'async function openSendGiftModal','function openPutItemPicker');
  assert.match(sendGiftFn,/selectBox\(NATIVE_GIFT_LAYOUT\.typeDropdownSection,/);
  assert.doesNotMatch(sendGiftFn,/gift-type-tabs/);
  assert.doesNotMatch(css,/gift-type-tabs|shop-gift-select/);
  const shopGiftFn=sliceBetween(client,'function openShopGiftModal','// --- H7 Ranking UI');
  assert.match(shopGiftFn,/openBuyOption\(cat,entry,renderShop/);
  assert.match(shopGiftFn,/selectBox\(NATIVE_GIFT_LAYOUT\.typeDropdownSection,/);
  assert.doesNotMatch(shopGiftFn,/shop-gift-select/);
});

test('the debug menu toggles on F2 and mounts outside the native 800x600 stage',()=>{
  let prevented=0;
  let cheatSnap=null;
  const ctrl=createDebugMenuController({onCheatsChange:next=>{cheatSnap=next;}});
  assert.equal(ctrl.isOpen(),false);
  assert.equal(ctrl.handleKeyDown({key:'F2',ctrlKey:true,preventDefault:()=>prevented++}),false);
  assert.equal(ctrl.handleKeyDown({key:'F1',preventDefault:()=>prevented++}),false);
  assert.equal(ctrl.isOpen(),false);
  assert.equal(ctrl.handleKeyDown({key:'F2',preventDefault:()=>prevented++}),true);
  assert.equal(prevented,1);
  assert.equal(ctrl.isOpen(),true);
  ctrl.setCheat('infiniteHp',true);
  ctrl.setCheat('oneHitKill',true);
  assert.deepEqual(cheatSnap,{infiniteHp:true,oneHitKill:true});
  assert.equal(ctrl.handleKeyDown({key:'F2',preventDefault:()=>prevented++}),true);
  assert.equal(ctrl.isOpen(),false);
  const disabledCtrl=createDebugMenuController({isEnabled:()=>false});
  assert.equal(disabledCtrl.handleKeyDown({key:'F2',preventDefault:()=>prevented++}),false);
  assert.equal(disabledCtrl.open(),false);
  assert.equal(disabledCtrl.isOpen(),false);
  assert.deepEqual(disabledCtrl.setCheat('infiniteHp',true),{infiniteHp:false,oneHitKill:false});
  assert.deepEqual(disabledCtrl.getCheats(),{infiniteHp:false,oneHitKill:false});
  assert.match(client,/debugCheats:debugMenu\.getCheats\(\)/);
  assert.match(client,/document\.body\?\.append\(debugMenuPanel\)/);
  assert.ok(client.indexOf('const $=(tag')>=0&&client.indexOf('const $=(tag')<client.indexOf('debugMenuPanel=$('),'$ helper must initialize before debugMenuPanel mount');
  assert.ok(client.indexOf('let debugMenuPanel=null')>=0&&client.indexOf('let debugMenuPanel=null')<client.indexOf("await fetch('/assets/ui/manifest.json')"),'debugMenuPanel must initialize before top-level await startup');
  assert.ok(client.indexOf('const debugMenu=createDebugMenuController')>=0&&client.indexOf('const debugMenu=createDebugMenuController')<client.indexOf("await fetch('/assets/ui/manifest.json')"),'debugMenu must initialize before top-level await startup');
});

test('Playtest fixes: Whisper #4687ff, Lobby room sprites & auto-refresh, Memo/Trade/Social modals, and Sector non-pause Esc/blur',()=>{
  const sectorChat=readFileSync(new URL('../src/sector-chat.js',import.meta.url),'utf8');
  const sectorJs=readFileSync(new URL('../src/sector.js',import.meta.url),'utf8');
  const nativeLobby=readFileSync(new URL('../src/native-lobby.js',import.meta.url),'utf8');

  // 1. Whisper blue #4687ff everywhere
  const chatWhisper=readFileSync(new URL('../src/chat-whisper.js',import.meta.url),'utf8');
  assert.match(css,/\.lobby-chat p\.whisper,\.room-chat p\.whisper,\.sector-chat-history \.sector-chat-whisper-line\{color:#4687ff\}/);
  assert.match(sectorChat,/isGuild\?'sector-chat-guild-line':isWhisper\?'sector-chat-whisper-line':/);
  assert.match(chatWhisper,/id:\s*'whisper',\s*kind:\s*'mode',\s*label:\s*whisper,\s*color:\s*'#4687ff'/);
  assert.match(chatWhisper,/id:\s*'guild',\s*kind:\s*'mode',\s*label:\s*guild,\s*color:\s*'#00aa00'/);
assert.doesNotMatch(client,/\ballLabel\b/);

  // 2. Default Lobby tab reset, realtime room-list refresh, and ui_213/ui_214/ui_215 room rows
  assert.match(client,/function renderLogin\(\)\{playerTab=0;selectedPlayerName=null;/);
  assert.match(client,/else if\(screen==='lobby'\)updateLobby\(\);/);
  assert.match(client,/\['lobby','room','sector','trade'\]\.includes\(next\)/);
  assert.match(client,/ui_213\.tga/);
  assert.match(client,/ui_214\.tga/);
  assert.match(client,/ui_215\.tga/);
  assert.deepEqual([manifest.images['data/ui/ui_213.tga'].width,manifest.images['data/ui/ui_213.tga'].height],[140,15]);
  assert.deepEqual([manifest.images['data/ui/ui_214.tga'].width,manifest.images['data/ui/ui_214.tga'].height],[47,28]);
  assert.deepEqual([manifest.images['data/ui/ui_215.tga'].width,manifest.images['data/ui/ui_215.tga'].height],[14,68]);

  // 3. Selection visual feedback + Guild tab single-click selection + Memo/Trade/Social modals
  assert.match(nativeLobby,/selectedKey=''[^\n]*\n[^\n]*selectedKey/);
  assert.match(css,/\.player-item\.selected\{background:#74249e55;box-shadow:inset 0 0 0 1px #ffffff;font-weight:bold\}/);
  assert.match(css,/\.guild-popup-row\.selected\{background:#74249e55;box-shadow:inset 0 0 0 1px #ffffff;font-weight:bold\}/);
  assert.match(css,/\.item-tip\{position:absolute;z-index:30;pointer-events:none\}/);
  assert.match(client,/if\(playerTab!==2\)openLobbyContextMenu\(e,entry\.name\);/);
  assert.match(client,/if\(layout\?\.totalRect\)position\(list,layout\.totalRect\);/);
  assert.match(client,/for\(const tip of game\.querySelectorAll\('\.item-tip'\)\)tip\.remove\(\);/);
  assert.match(client,/handledSocialKeys\.has\(key\)/);
  assert.match(client,/openMemoListModal\(false\)/);

  // 4. Sector Esc/blur keep game simulation live while paused
  assert.match(sectorJs,/function blur\(\)\{input\.clear\(\);simulation\?\.cancelBufferedInput\(\);/);
  assert.match(sectorJs,/if\(started&&fightStarted\)\{/);

  // 5. Parts tab defaults on Shop/MyInfo entry, native chat colors & room card layering
  assert.match(client,/shopTab=2,shopSub=1/);
  assert.match(client,/openShopPanel\(\)/);
  assert.match(client,/openMyInfoPanel\(\)/);
  assert.match(client,/entry\.color===2\|\|entry\.color===7\)\?'notice-red'/);
  assert.match(client,/room-slot-frame/);
  assert.match(client,/room-slot-hit/);
  assert.match(client,/Lv\$\{Math\.max\(1,Math\.trunc\(entry\.level\|\|1\)\)\}/);
});

test('Playtest UI & social batch: chat filter/colors, lobby clicks/guild panel, shop native messages/unclipped, global right-click & room selection',()=>{
  // 1 & 9: Chat [All, Whisper, Guild?] options, native colors (#000000 / #4687ff / #00aa00), and whisper session lifecycle
  const chatWhisper=readFileSync(new URL('../src/chat-whisper.js',import.meta.url),'utf8');
  assert.match(client,/let lobbyChatFilter='all';/);
  assert.match(client,/const whisperSession=createWhisperSession\(\);/);
  assert.match(client,/if\(next!==screen\)\{lobbyChatFilter='all';if\(\['login','world','channels'\]\.includes\(next\)\)whisperSession\.reset\(\);if\(\['room','sector','login','world','channels'\]\.includes\(next\)\)selectedPlayerName=null;\}/);
  assert.match(client,/input\.style\.color=\(eqCI\(raw,guildLabel\)&&inGuild\(\)\)\?'#00aa00':\(!raw\|\|eqCI\(raw,everyone\)\|\|eqCI\(raw,'All'\)\|\|eqCI\(raw,'To everyone'\)\)\?'#000000':'#4687ff'/);
  assert.match(chatWhisper,/color:\s*'#00aa00'/);
  assert.match(chatWhisper,/color:\s*'#4687ff'/);
  const recipientFn=sliceBetween(client,'function chatRecipient','function lobbyChat');
  assert.match(recipientFn,/buildChatRecipientOptions/);
  assert.match(recipientFn,/whisperSession\.recordPartner/);
  const lobbyChatFn=sliceBetween(client,'function lobbyChat','function updateLobbyChat');
  assert.match(lobbyChatFn,/text\(100,'This player is not logged in\.'\)/);
  assert.match(lobbyChatFn,/text\(23,'You cannot whisper to yourself!'\)/);
  assert.match(lobbyChatFn,/request\('chat',\{message,recipient:recTarget,mode:sendMode\}\)/);
  assert.doesNotMatch(lobbyChatFn,/mode:sendMode==='whisper'\?'all':sendMode/);

  // 2 & 5: Lobby player left-click selects without opening context menu; right-click skips Guild tab (playerTab===2) and self uses text(215)
  const lobbyPlayerList=sliceBetween(client,'function updateLobby','function updateLobbyUnreadBadge');
  assert.match(lobbyPlayerList,/item\.oncontextmenu=e=>\{[^}]*if\(playerTab!==2\)openLobbyContextMenu\(e,entry\.name\);/);
  assert.doesNotMatch(sliceBetween(lobbyPlayerList,'item.onclick=','item.oncontextmenu='),/openLobbyContextMenu/);
  const ctxMenu=sliceBetween(client,'function openLobbyContextMenu','function openInputPrompt');
  assert.match(ctxMenu,/text\(215,/);
  assert.match(ctxMenu,/entry\.action==='message'\)\{\s*openSendMemoModal\(targetName\);/);

  // 3: Shop/Inventory localize 0x9c/0x9f/check errors cleanly and mark Restore/Remove/Shop buttons unclipped
  assert.doesNotMatch(client,/`Native message \$\{INVENTORY_MESSAGE_/);
  assert.match(client,/text\(INVENTORY_MESSAGE_NO_REMOVE_SELECTION,/);
  assert.match(client,/text\(INVENTORY_MESSAGE_NO_SELECTION,/);
  assert.match(client,/ariaLabel:'Remove',unclipped:true/);
  assert.match(client,/ariaLabel:'Reset preview parts',unclipped:true/);

  // 4: Guild info/requests popups render 1:1 native 468x576 and 464x400 backdrops + unclipped buttons
  const guildPopup=sliceBetween(client,'function openGuildInfoPopup','function openGuildRequestsPopup');
  assert.match(guildPopup,/NATIVE_GUILD_POPUP_LAYOUT|lay\.infoBackdrop\.rect/);
  assert.deepEqual(NATIVE_GUILD_POPUP_LAYOUT.infoBackdrop.rect,[165,19,633,595]);
  assert.deepEqual(NATIVE_GUILD_POPUP_LAYOUT.requestsBackdrop.rect,[191,74,655,474]);

  // 6 & 7 & 8: Global #game contextmenu suppression, text-selection guard, and ui_306.tga room slot selection
  assert.match(client,/game\.addEventListener\('contextmenu'/);
  assert.match(client,/const selImg=image\('data\/ui\/ui_306\.tga'/);
  assert.match(css,/#game\{[^}]*user-select:none/);
  assert.match(css,/\.room-slot-select/);
  assert.doesNotMatch(css,/\.room-slot-hit\.selected\{[^}]*box-shadow/);
});
