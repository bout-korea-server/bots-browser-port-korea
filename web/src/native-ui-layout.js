/**
 * Native Text Layout, Font Metrics and Listbox Row Alignment
 * reconstructed from bots.exe disassembly and Bots/script/listbox.sct:
 *
 * Text Rendering Routine:
 * - 0x44dfc0: FUN_0044dfc0(param_1 = x, param_2 = y, param_3 = color, param_4 = text)
 *   - SetRect(&local_18, x, y, x + 200, y + 20) (bounding box default 200x20)
 *   - ID3DXFont::DrawTextA(pSprite=NULL, pString=text, Count=-1, pRect=&local_18, Format=0x100 (DT_NOCLIP), Color=color)
 *   - Outline: 4 cardinal offsets (-1, 0), (+1, 0), (0, -1), (0, +1) with D3DCOLOR 0xff000000 (black)
 *   - Drop shadow: offset (+1, +1) with D3DCOLOR 0xff000000 (black)
 *
 * Listbox Row Layouts:
 * - Bots/script/listbox.sct:
 *   - [1. BaseChat Listbox (Lobby, Room)]: FirstItem (42, 410), Size 460x15, MaxPage 6, Area (526, 425, 542, 472)
 *   - [2. Room Chat Listbox]: FirstItem (42, 410), Size 310x15, MaxPage 6, Area (374, 425, 390, 472)
 *   - [4. Player Listbox(Lobby) ]: FirstItem (587, 144), Size 147x18, MaxPage 7, Area (746, 160, 762, 237)
 *   - [10. Lobby RoomListbox]: FirstItem (34, 176), Size 510x28, MaxPage 6
 * - 0x4ded50 / 0x4df220: Lobby listbox layout and destructor routines
 * - 0x502490 / 0x504a50: Lobby init and lobby draw routines
 * - 0x527570 (069-channel-input.c): Channel selection row layout with column offsets +0x14/+0x1e, +0x6e, +0xc0
 */

export function nativeStagePlacement({left,top,width,height},pixelRatio){
  const zoom=Math.min(width/800,height/600);
  const centered=(start,size,stageSize)=>{
    const inset=(size-stageSize*zoom)/2;
    return Math.max(0,Math.min(2*inset,Math.round((start+inset)*pixelRatio)/pixelRatio-start));
  };
  return {zoom,left:centered(left,width,800),top:centered(top,height,600)};
}

export const NATIVE_TEXT_METRICS = {
  DEFAULT_WIDTH: 200,
  DEFAULT_LINE_HEIGHT: 20, // 0x14 from FUN_0044dfc0
  FORMAT_DT_NOCLIP: 0x100, // Win32 / Direct3D DrawText flag
  CARDINAL_OUTLINE_OFFSETS: Object.freeze([
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]),
  DROP_SHADOW_OFFSET: Object.freeze([1, 1]),
};

export const NATIVE_LISTBOX_SPECS = Object.freeze({
  LOBBY_CHAT: Object.freeze({
    id: 1,
    name: 'BaseChat Listbox (Lobby, Room)',
    maxPage: 6,
    firstItem: Object.freeze([42, 410]),
    itemSize: Object.freeze([460, 15]),
    totalRect: Object.freeze([42, 410, 502, 500]),
    scrollBarArea: Object.freeze([526, 425, 542, 472]),
    scrollUp: Object.freeze([523, 404, 543, 424]),
    scrollDown: Object.freeze([523, 488, 543, 508]),
    scrollBar: Object.freeze([525, 471, 541, 487]),
    slotUsed: 1,
  }),
  ROOM_CHAT: Object.freeze({
    id: 2,
    name: 'Room Chat Listbox',
    maxPage: 6,
    firstItem: Object.freeze([42, 410]),
    itemSize: Object.freeze([310, 15]),
    totalRect: Object.freeze([42, 410, 352, 500]),
    scrollBarArea: Object.freeze([374, 425, 390, 472]),
    scrollUp: Object.freeze([371, 404, 391, 424]),
    scrollDown: Object.freeze([371, 488, 391, 508]),
    scrollBar: Object.freeze([373, 471, 389, 487]),
    slotUsed: 1,
  }),
  PLAYER_LIST: Object.freeze({
    id: 4,
    name: 'Player Listbox(Lobby)',
    maxPage: 7,
    firstItem: Object.freeze([587, 144]),
    itemSize: Object.freeze([147, 18]),
    totalRect: Object.freeze([587, 144, 734, 270]),
    scrollBarArea: Object.freeze([746, 160, 762, 237]),
    scrollUp: Object.freeze([745, 139, 765, 159]),
    scrollDown: Object.freeze([745, 253, 765, 273]),
    scrollBar: Object.freeze([747, 158, 764, 175]),
    slotUsed: 1,
    // 0x508b52 formats "   %c   %s"; ui_200.png paints 7 pills across x=592..624 (+5..+37 relative to 587).
    columns: Object.freeze({
      type: Object.freeze({ left: 5, width: 33 }),
      name: Object.freeze({ left: 41, width: 106 }),
    }),
  }),
  GAMEPLAY_CHAT: Object.freeze({
    id: 3,
    name: 'GamePlay Chat Listbox',
    maxPage: 4,
    firstItem: Object.freeze([500, 520]),
    itemSize: Object.freeze([275, 15]),
    totalRect: Object.freeze([500, 520, 775, 580]),
    scrollBarArea: Object.freeze([781, 541, 797, 561]),
    scrollUp: Object.freeze([781, 522, 797, 538]),
    scrollDown: Object.freeze([781, 581, 797, 597]),
    scrollBar: Object.freeze([781, 562, 797, 578]),
    slotUsed: 1,
  }),
  ROOM_LIST: Object.freeze({
    id: 10,
    name: 'Lobby RoomListbox',
    maxPage: 6,
    firstItem: Object.freeze([34, 176]),
    itemSize: Object.freeze([510, 28]),
    totalRect: Object.freeze([34, 176, 544, 344]),
    scrollBarArea: Object.freeze([0, 0, 0, 0]),
    slotUsed: 1,
    columns: Object.freeze({
      // CRoomListBox::Draw (0x522080..0x52273d): rowTop = 176 + i*28, baseY = rowTop + 8.
      // Digits (ui_213.tga, 10x1, 14x15) at y=rowTop+6, lock (ui_215.tga, 1x4, 14x17) at (94, rowTop+5),
      // name at (114, rowTop+8), PvP mode at (354, rowTop+8), master Lv at (429, rowTop+8),
      // status (ui_214.tga, 1x2, 47x14) at (474, rowTop+7).
      number: Object.freeze({ left: 54, onesOffset: 20, tensOffset: 14, hundredsOffset: 8, yOffset: 6, texture: 'data/ui/ui_213.tga', columns: 10, rows: 1 }),
      lock: Object.freeze({ left: 94, yOffset: 5, width: 14, height: 17, texture: 'data/ui/ui_215.tga', columns: 1, rows: 4 }),
      name: Object.freeze({ left: 114, yOffset: 8 }),
      mode: Object.freeze({ left: 354, yOffset: 8 }),
      level: Object.freeze({ left: 429, yOffset: 8 }),
      status: Object.freeze({ left: 474, yOffset: 7, width: 47, height: 14, texture: 'data/ui/ui_214.tga', columns: 1, rows: 2 }),
    }),
  }),
  TRADE_CHAT: Object.freeze({
    id: 12,
    name: 'Trade Listbox',
    maxPage: 15,
    firstItem: Object.freeze([379, 328]),
    itemSize: Object.freeze([372, 15]),
    totalRect: Object.freeze([379, 328, 751, 553]),
    scrollBarArea: Object.freeze([762, 346, 783, 522]),
    scrollUp: Object.freeze([762, 325, 782, 345]),
    scrollDown: Object.freeze([762, 536, 782, 556]),
    scrollBar: Object.freeze([764, 346, 780, 362]),
    slotUsed: 0,
  }),
  GUILD_INFO_MEMBERS: Object.freeze({
    id: 13,
    name: 'Guild user info Listbox',
    maxPage: 7,
    firstItem: Object.freeze([210, 285]),
    itemSize: Object.freeze([364, 15]),
    totalRect: Object.freeze([210, 285, 574, 390]),
    scrollBarArea: Object.freeze([581, 303, 597, 356]),
    scrollUp: Object.freeze([569, 282, 589, 302]),
    scrollDown: Object.freeze([569, 372, 589, 392]),
    scrollBar: Object.freeze([570, 303, 588, 319]),
    slotUsed: 0,
  }),
  GUILD_REQUESTS: Object.freeze({
    id: 14,
    name: 'Guild Requests Listbox',
    maxPage: 7,
    firstItem: Object.freeze([226, 216]),
    itemSize: Object.freeze([364, 15]),
    totalRect: Object.freeze([226, 216, 590, 321]),
    scrollBarArea: Object.freeze([597, 234, 613, 302]),
    scrollUp: Object.freeze([595, 213, 615, 233]),
    scrollDown: Object.freeze([595, 303, 615, 323]),
    scrollBar: Object.freeze([597, 231, 613, 248]),
    slotUsed: 1,
  }),
  MEMO_LIST: Object.freeze({
    id: 8,
    name: 'Memo Listbox',
    maxPage: 10,
    firstItem: Object.freeze([151, 218]),
    itemSize: Object.freeze([466, 15]),
    totalRect: Object.freeze([151, 218, 617, 368]),
    scrollBarArea: Object.freeze([620, 239, 636, 345]),
    scrollUp: Object.freeze([620, 220, 636, 236]),
    scrollDown: Object.freeze([620, 365, 636, 381]),
    scrollBar: Object.freeze([620, 239, 636, 255]),
    slotUsed: 1,
  }),
  GIFT_LIST: Object.freeze({
    id: 9,
    name: 'Gift Listbox',
    maxPage: 10,
    firstItem: Object.freeze([151, 218]),
    itemSize: Object.freeze([466, 15]),
    totalRect: Object.freeze([151, 218, 617, 368]),
    scrollBarArea: Object.freeze([620, 239, 636, 345]),
    scrollUp: Object.freeze([620, 220, 636, 236]),
    scrollDown: Object.freeze([620, 365, 636, 381]),
    scrollBar: Object.freeze([620, 239, 636, 255]),
    slotUsed: 1,
  }),
});

export const NATIVE_ROOM_LIST_COLOR = '#000000'; // 0xff000000 in FUN_0050a8d0 / FUN_0041af60

// Shared chat edit control at 409987. The room backdrop ends at x392,
// so the browser clips the field to its inset rather than the lobby width.
export const NATIVE_CHAT_INPUT_RECTS=Object.freeze({
  lobby:Object.freeze([164,515,540,529]),
  room:Object.freeze([164,515,389,529]),
});
export const NATIVE_LOBBY_CHAT_MAX_LENGTH=52;
// dropdownlist.sct [17. Whisper - Lobby], selected by 4099fc.
export const NATIVE_CHAT_RECIPIENT_LAYOUT=Object.freeze({
  edit:Object.freeze([39,515,130,529]),
  button:Object.freeze([134,512,154,532]),
  menu:Object.freeze([36,436,157,511]),
});
export const NATIVE_LOBBY_BOT_TYPES=Object.freeze({
  1:Object.freeze({name:'Patch',letter:'P'}),
  2:Object.freeze({name:'Surge',letter:'S'}),
  3:Object.freeze({name:'Ram',letter:'R'}),
});

// 527f30 creates this text box. 528660 replaces its text on starter selection.
export const NATIVE_CREATE_BOT_DESCRIPTION=Object.freeze({
  rect:Object.freeze([330,170,630,227]),
  stringIds:Object.freeze([249,251,252]),
});

/**
 * Convert 32-bit ARGB D3DCOLOR (e.g. 0xffffff00) to CSS rgba / hex color string.
 */
export function nativeArgbToCss(argb) {
  const u = Number(argb) >>> 0;
  const a = ((u >>> 24) & 0xff) / 255;
  const r = (u >>> 16) & 0xff;
  const g = (u >>> 8) & 0xff;
  const b = u & 0xff;
  if (a >= 0.999) {
    const hex = ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
    return `#${hex}`;
  }
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(3))})`;
}

/**
 * Returns native text bounding RECT [left, top, right, bottom]
 * matching FUN_0044dfc0: SetRect(&rect, x, y, x + 200, y + 20)
 */
export function getNativeTextBoundingRect(x, y, width = NATIVE_TEXT_METRICS.DEFAULT_WIDTH, height = NATIVE_TEXT_METRICS.DEFAULT_LINE_HEIGHT) {
  return [x, y, x + width, y + height];
}

/**
 * Returns 4 cardinal outline draw coordinates and 1 foreground coordinate
 * matching the 5-pass text render in FUN_00513c40 (064-login-draw.c).
 */
export function getNativeCardinalOutlineOffsets(x, y, distance = 1) {
  return [
    { x: x - distance, y, pass: 'outline' },
    { x: x + distance, y, pass: 'outline' },
    { x, y: y - distance, pass: 'outline' },
    { x, y: y + distance, pass: 'outline' },
    { x, y, pass: 'foreground' },
  ];
}

/**
 * Returns drop shadow coordinates matching FUN_0044dfc0 callers (e.g. FUN_0058e300).
 */
export function getNativeDropShadowOffsets(x, y, dx = 1, dy = 1) {
  return {
    shadow: { x: x + dx, y: y + dy, pass: 'shadow' },
    foreground: { x, y, pass: 'foreground' },
  };
}

/**
 * Returns CSS text-shadow string matching native multi-pass text rendering.
 */
export function getNativeTextShadowCss(type = 'cardinal', color = '#000000') {
  if (type === 'cardinal') {
    return `-1px 0 ${color}, 1px 0 ${color}, 0 -1px ${color}, 0 1px ${color}`;
  }
  if (type === 'dropshadow') {
    return `1px 1px ${color}`;
  }
  return 'none';
}

/**
 * Calculates row coordinates for a listbox row according to listbox.sct specs.
 */
export function getNativeListboxRowBounds(spec, rowIndex) {
  const row = Number.isInteger(rowIndex) ? rowIndex : Math.trunc(Number(rowIndex)) || 0;
  const max = (spec?.maxPage ?? 1) - 1;
  const idx = Math.max(0, Math.min(row, max));
  const left = spec.firstItem[0];
  const top = spec.firstItem[1] + idx * spec.itemSize[1];
  const width = spec.itemSize[0];
  const height = spec.itemSize[1];
  return {
    rowIndex: idx,
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    rect: [left, top, left + width, top + height],
  };
}

/**
 * Calculates native room number digit sprite placements from CRoomListBox::Draw (0x522080..0x522300).
 */
export function getNativeRoomNumberDigits(number, rowTop) {
  const raw = Math.trunc(Number(number) || 0);
  const display = raw > 1200 ? raw - 1200 : raw > 600 ? raw - 600 : raw;
  const cols = NATIVE_LISTBOX_SPECS.ROOM_LIST.columns;
  const baseX = NATIVE_LISTBOX_SPECS.ROOM_LIST.firstItem[0];
  const top = rowTop + cols.number.yOffset;
  if (display >= 100) {
    return [
      { digit: Math.trunc(display / 100) % 10, left: baseX + 0x08, top },
      { digit: Math.trunc(display / 10) % 10, left: baseX + 0x14, top },
      { digit: display % 10, left: baseX + 0x20, top },
    ];
  }
  if (display >= 10) {
    return [
      { digit: Math.trunc(display / 10), left: baseX + 0x0e, top },
      { digit: display % 10, left: baseX + 0x1a, top },
    ];
  }
  return [{ digit: Math.max(0, display % 10), left: baseX + 0x14, top }];
}

/**
 * Calculates room list row button rect and column positions for Lobby RoomListbox.
 */
export function getNativeRoomRowLayout(rowIndex, number = 1) {
  const rowBounds = getNativeListboxRowBounds(NATIVE_LISTBOX_SPECS.ROOM_LIST, rowIndex);
  const cols = NATIVE_LISTBOX_SPECS.ROOM_LIST.columns;
  const top = rowBounds.top;

  return {
    rowIndex: rowBounds.rowIndex,
    buttonRect: rowBounds.rect, // [34, top, 544, top + 28]
    number: { left: cols.number.left, top: top + cols.number.yOffset },
    numberDigits: getNativeRoomNumberDigits(number, top),
    lock: { left: cols.lock.left, top: top + cols.lock.yOffset, width: cols.lock.width, height: cols.lock.height, texture: cols.lock.texture },
    name: { left: cols.name.left, top: top + cols.name.yOffset },
    mode: { left: cols.mode.left, top: top + cols.mode.yOffset },
    level: { left: cols.level.left, top: top + cols.level.yOffset },
    status: { left: cols.status.left, top: top + cols.status.yOffset, width: cols.status.width, height: cols.status.height, texture: cols.status.texture },
  };
}

/**
 * Calculates player list row layout and pill/name columns for Player Listbox (Lobby).
 */
export function getNativePlayerRowLayout(rowIndex) {
  const rowBounds = getNativeListboxRowBounds(NATIVE_LISTBOX_SPECS.PLAYER_LIST, rowIndex);
  const cols = NATIVE_LISTBOX_SPECS.PLAYER_LIST.columns;
  return {
    ...rowBounds,
    botTypeRect: [rowBounds.left + cols.type.left, rowBounds.top, rowBounds.left + cols.type.left + cols.type.width, rowBounds.bottom],
    nameRect: [rowBounds.left + cols.name.left, rowBounds.top, rowBounds.left + cols.name.left + cols.name.width, rowBounds.bottom],
  };
}

// 0x5afcf9..0x5afd55 + dropdownlist.sct [22. InGame - Chat] (CPlayChat + 0x398 / +0x854).
// 0x5b0253 draws ui_018.tga + 1px black border inside [500, 581, 574, 598]; ui_001.tga opens upward.
export const NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT = Object.freeze({
  fieldRect: Object.freeze([500, 581, 574, 598]),
  editRect: Object.freeze([501, 582, 595, 603]),
  arrow: Object.freeze({
    rect: Object.freeze([574, 580, 595, 601]),
    draw: Object.freeze([574, 581]),
    pieces: Object.freeze([4, 1]),
    texture: 'data/ui/ui_001.tga',
  }),
  maxPage: 5,
  listRect: Object.freeze([502, 504, 595, 579]),
  listWidth: 93,
  rowHeight: 15,
  textInset: 5,
  scrollBarArea: Object.freeze([505, 525, 523, 542]),
  scrollUp: Object.freeze({
    rect: Object.freeze([574, 504, 595, 525]),
    draw: Object.freeze([574, 504]),
    pieces: Object.freeze([4, 1]),
    texture: 'data/ui/ui_001.tga',
  }),
  scrollDown: Object.freeze({
    rect: Object.freeze([574, 560, 595, 572]),
    draw: Object.freeze([574, 560]),
    pieces: Object.freeze([4, 1]),
    texture: 'data/ui/ui_002.tga',
  }),
  scrollBar: Object.freeze({
    rect: Object.freeze([574, 527, 591, 544]),
    draw: Object.freeze([574, 527]),
    pieces: Object.freeze([4, 1]),
    texture: 'data/ui/ui_003.tga',
  }),
  direction: 'up',
});

// 0x409a11..0x409ae9: CChatBase populates ID 122 ("All", white), ID 123 ("Whisper", 0xff4687ff),
// and ID 465 ("Guild" in string.bin, 0xff00aa00) when in a guild (byte[0xa911f4] == 2).
export const NATIVE_SECTOR_CHAT_MODES = Object.freeze([
  Object.freeze({ id: 'all', stringId: 122, label: 'All', color: '#ffffff', guildOnly: false }),
  Object.freeze({ id: 'whisper', stringId: 123, label: 'Whisper', color: '#4687ff', guildOnly: false }),
  Object.freeze({ id: 'guild', stringId: 465, label: 'Guild', color: '#00aa00', guildOnly: true }),
]);

export function getNativeSectorChatModes({ inGuild = false } = {}) {
  return NATIVE_SECTOR_CHAT_MODES.filter((mode) => !mode.guildOnly || inGuild);
}

/**
 * Returns column positions for Channel rows reconstructed from FUN_00527570 (069-channel-input.c).
 * In native FUN_00527570:
 * - Indicator dot RECT: [baseX + 10, baseY + 7, baseX + 21, baseY + 18] (12x12 px piece)
 * - Channel name: (aiStack_d8 + 0x14, baseY + 7) = (baseX + 10 + 20, baseY + 7) = (baseX + 30, baseY + 7)
 * - Min level: (aiStack_d8 + 0x6e, baseY + 7) = (baseX + 10 + 110, baseY + 7) = (baseX + 120, baseY + 7)
 * - Max level: (aiStack_d8 + 0xc0, baseY + 7) = (baseX + 10 + 192, baseY + 7) = (baseX + 202, baseY + 7)
 * - Population bar: (baseX + 263, baseY + 12), width 101, height 2
 */
export function getNativeChannelColumns(baseRect) {
  const baseX = baseRect[0];
  const baseY = baseRect[1];
  return {
    indicator: [baseX + 10, baseY + 7, 48, 12],
    name: [baseX + 30, baseY + 7],
    minLevel: [baseX + 120, baseY + 7],
    maxLevel: [baseX + 202, baseY + 7],
    populationBar: [baseX + 263, baseY + 12, 101, 2],
  };
}

/**
 * Evaluates channel population indicator and bar state matching FUN_00527570 lines 46-93.
 */
// FUN_00526820 at 0x526e56: movsx the channel word at DAT_00a961d8 (the
// 26-byte list record's player count), imul 100, fdiv the float 500.0 at
// 0x9cec20, then ftol (0x77100c). A negative word hides the row.
export const NATIVE_CHANNEL_POPULATION_DIVISOR = 500;

export function getNativeChannelPopulationPercent(players) {
  const count = Number(players);
  if (!Number.isInteger(count) || count < 0 || count > 0x7fff) return 0;
  return Math.trunc((count * 100) / NATIVE_CHANNEL_POPULATION_DIVISOR);
}

export function getNativeChannelPopulationState(percent) {
  const p = Math.max(0, Math.min(100, Number(percent) || 0));
  const barWidth = Math.floor((101 * p) / 100);
  if (p < 1) {
    return { dotFrame: 0, barFrame: -1, barWidth: 0 };
  }
  if (p < 51) {
    return { dotFrame: 0, barFrame: 0, barWidth };
  }
  if (p < 91) {
    return { dotFrame: 1, barFrame: 1, barWidth };
  }
  if (p < 100) {
    return { dotFrame: 1, barFrame: 2, barWidth };
  }
  return { dotFrame: 3, barFrame: 2, barWidth: 101 };
}

export const NATIVE_LOBBY_CONTEXT_MENU = Object.freeze({
  texture: 'data/ui/ui_017.tga',
  offsetX: 40,
  offsetY: 10,
  width: 120,
  rowHeight: 15,
  color: '#ffff00',
  items: Object.freeze([
    Object.freeze({ index: 0, action: 'examine', stringId: 294, label: 'Examine player' }),
    Object.freeze({ index: 1, action: 'addFriend', stringId: 295, label: 'Add as Friend' }),
    Object.freeze({ index: 2, action: 'message', stringId: 296, label: 'Send a message' }),
    Object.freeze({ index: 3, action: 'deleteFriend', stringId: 297, label: 'Delete as Friend' }),
    Object.freeze({ index: 4, action: 'gift', stringId: 298, label: 'Send a gift' }),
  ]),
});

export function getNativeFriendRowText(name, level = 1) {
  return ` Lv${String(Math.max(1, Math.trunc(level || 1))).padEnd(3, ' ')} ${String(name ?? '')}`;
}

export function getNativeFriendRowColor(online) {
  return online ? '#000000' : '#808080';
}

export function getNativeGuildMemberRowText(name) {
  return `       ${String(name ?? '')}`;
}

export function getNativeGuildRankRowText(rank, name, points = 0) {
  return `${String(rank).padStart(3, ' ')}   ${String(name ?? '').padEnd(14, ' ')} ${Math.trunc(points || 0)} points`;
}

export const NATIVE_TRADE_LAYOUT = Object.freeze({
  backdrop: Object.freeze({ texture: 'data/ui/ui_trade_frame.dds', rect: Object.freeze([0, 0, 800, 600]) }),
  oppCompleteBanner: Object.freeze({ texture: 'data/ui/ui_trade_ban_oppcomplete.dds', rect: Object.freeze([15, 453, 170, 484]) }),
  oppAcceptBanner: Object.freeze({ texture: 'data/ui/ui_trade_ban_oppaccept.dds', rect: Object.freeze([15, 487, 170, 518]) }),
  myGigasPos: Object.freeze([204, 347]),
  myBotstractPos: Object.freeze([204, 422]),
  oppGigasPos: Object.freeze([70, 347]),
  oppBotstractPos: Object.freeze([70, 422]),
  remainGigasPos: Object.freeze([540, 248]),
  remainBotstractPos: Object.freeze([702, 248]),
  armoryPagePos: Object.freeze([589, 49]),
  chatInputRect: Object.freeze([379, 570, 774, 584]),
  chatMaxLength: 55,
});

export const NATIVE_CHAT_COLORS = Object.freeze({
  0: '#000000',
  1: '#ff8000',
  2: '#ff0000',
  3: '#ffff00',
  4: '#00ff00',
  5: '#00aa00',
  7: '#ff0000',
  8: '#00aa00',
  whisper: '#4687ff',
});

export const LOBBY_ROOM_PAGE_GROUP_SIZE=10;
export const LOBBY_ROOM_MAX_PAGE=99;

export function lobbyRoomPageGroup(group){
  const lastGroup=Math.floor(LOBBY_ROOM_MAX_PAGE/LOBBY_ROOM_PAGE_GROUP_SIZE);
  const index=Math.max(0,Math.min(lastGroup,Math.trunc(group)||0));
  return {index,lastGroup,firstPage:index*LOBBY_ROOM_PAGE_GROUP_SIZE};
}

export const NATIVE_ROOM_SLOT_TEXT_OFFSETS = Object.freeze({
  nameOnlyY: 0x7c,
  guildY: 0x75,
  nameWithGuildY: 0x83,
  guildColor: '#ffffff',
  nameColor: '#000000',
  closedBadgeOffset: Object.freeze([7, 0x38]),
});

export const NATIVE_GUILD_POPUP_LAYOUT = Object.freeze({
  infoBackdrop: Object.freeze({ texture: 'data/ui/ui_lobby_popup_guildinfo.dds', rect: Object.freeze([165, 19, 633, 595]) }),
  requestsBackdrop: Object.freeze({ texture: 'data/ui/ui_lobby_popup_guildrequests.dds', rect: Object.freeze([191, 74, 655, 474]) }),
  // Verified in 0x4ec360 / 0x4ec8a0 / 0x4ebd70 / 0x4f4750: all ui_chpwd & ui_inputdata modals draw ui_060.tga at SetRect(186, 167, 613, 431).
  inputBackdrop: Object.freeze({ texture: 'data/ui/ui_060.tga', rect: Object.freeze([186, 167, 614, 432]) }),
  infoLinesY: Object.freeze([90, 104, 118, 132, 184, 210]),
  infoTextX: 210,
});

export const NATIVE_INPUT_DIALOG_LAYOUT = Object.freeze({
  backdrop: Object.freeze({ texture: 'data/ui/ui_060.tga', rect: Object.freeze([186, 167, 614, 432]) }),
  promptRectChpwd: Object.freeze([225, 240, 561, 320]),
  promptRectInputData: Object.freeze([225, 240, 585, 283]),
  fieldLabelRect: Object.freeze([335, 308, 436, 320]),
  editRect: Object.freeze([441, 306, 561, 320]),
  okRect: Object.freeze([255, 363, 371, 407]),
  cancelRect: Object.freeze([420, 363, 536, 407]),
});

// Verified in 0x517100..0x5180a6 + script/ui_memo.sct
export const NATIVE_MEMO_LAYOUT = Object.freeze({
  listBackdrop: Object.freeze({ texture: 'data/ui/ui_281.tga', rect: Object.freeze([101, 114, 699, 490]) }),
  sendBackdrop: Object.freeze({ texture: 'data/ui/ui_280.tga', rect: Object.freeze([186, 142, 614, 458]) }),
  viewBackdrop: Object.freeze({ texture: 'data/ui/ui_285.tga', rect: Object.freeze([186, 142, 614, 458]) }),
  unreadBadgeRect: Object.freeze([752, 0, 777, 24]), // 0x4ded50 SetRect(0x2f0, 0, 0x309, 0x18)
  unreadMemoTexture: 'data/ui/ui_062.tga',
  maxListCount: 20,
});

export function formatNativeMemoRow(sender, dateStr = '') {
  return `  ${String(sender ?? '').padEnd(14, ' ')}       ${String(dateStr ?? '')}`;
}

// Verified in 0x4efc80..0x4f3e1c + 0x51eee0..0x51f310 + script/ui_gift.sct + script/ui_putitem.sct
export const NATIVE_GIFT_LAYOUT = Object.freeze({
  unreadBadgeRect: Object.freeze([726, 0, 751, 24]), // Browser placement beside the native memo badge.
  unreadGiftTexture: 'data/ui/ui_061.tga',
  listBackdrop: Object.freeze({ texture: 'data/ui/ui_296.tga', rect: Object.freeze([101, 114, 699, 486]) }),
  sendBackdrop: Object.freeze({ texture: 'data/ui/ui_290.tga', rect: Object.freeze([161, 111, 639, 488]) }),
  sendStrip: Object.freeze({ texture: 'data/ui/ui_291.tga', rect: Object.freeze([193, 285, 603, 378]), pieces: Object.freeze([1, 3]) }),
  viewBackdrop: Object.freeze({ texture: 'data/ui/ui_297.tga', rect: Object.freeze([161, 111, 639, 488]) }),
  viewStrip: Object.freeze({ texture: 'data/ui/ui_298.tga', rect: Object.freeze([193, 285, 603, 378]), pieces: Object.freeze([1, 3]) }),
  putItemBackdrop: Object.freeze({ texture: 'data/ui/ui_063.tga', rect: Object.freeze([180, 143, 619, 457]) }),
  maxListCount: 15,
  unclaimedColor: '#0080ff',
  claimedColor: '#808080',
  typeDropdownSection: '18. Gift - 선물 종류',
  typeOptions: Object.freeze([
    Object.freeze({ mode: 0, stringId: 445, label: 'General item' }),
    Object.freeze({ mode: 1, stringId: 446, label: 'Gigas' }),
    Object.freeze({ mode: 2, stringId: 447, label: 'Collection item' }),
  ]),
});

export function formatNativeGiftRow(sender, title, dateStr = '') {
  return ` ${String(sender ?? '').padEnd(14, ' ')}    ${String(title ?? '').padEnd(29, ' ')}${String(dateStr ?? '')}`;
}

// Verified in 0x51f8c0, 0x51fa10, 0x51faf0, 0x51fd30 + script/ui_rank.sct
export const NATIVE_RANK_LAYOUT = Object.freeze({
  backdrop: Object.freeze({ texture: 'data/ui/ui_ranking_frame.dds', rect: Object.freeze([172, 13, 646, 596]) }),
  // Transparent cutout inside ui_ranking_frame.dds (474x583 at 172,13) spans screen [192, 55, 594, 481].
  contentRect: Object.freeze([192, 55, 594, 481]),
  closeRect: Object.freeze([335, 507, 451, 551]),
});

// Verified in 0x4ee330..0x4ee9b9 + RT_DIALOG 0xa0 (370x215 DLU) + script/ui_eventurl.sct
export const NATIVE_EVENT_URL_LAYOUT = Object.freeze({
  backdrop: Object.freeze({ texture: 'data/ui/ui_event_frame.tga', rect: Object.freeze([19, 17, 802, 581]) }),
  contentRect: Object.freeze([29, 53, 769, 483]),
  closeRect: Object.freeze([335, 507, 451, 551]),
});

// Verified in 0x53b410..0x53b989 + RT_DIALOG 0xa4 (325x215 DLU) + script/ui_eventurl.sct
export const NATIVE_TRADE_BOARD_LAYOUT = Object.freeze({
  backdrop: Object.freeze({ texture: 'data/ui/ui_tradeboard_frame.tga', rect: Object.freeze([59, 17, 761, 581]) }),
  contentRect: Object.freeze([73, 53, 723, 483]),
  closeRect: Object.freeze([335, 507, 451, 551]),
});

export const NATIVE_UI_BUTTON_DIALOG = Object.freeze({
  backdrop: Object.freeze({ texture: 'data/ui/ui_910.tga', rect: Object.freeze([186, 169, 614, 431]) }),
  ok: Object.freeze({ rect: Object.freeze([255, 363, 371, 407]), draw: Object.freeze([255, 363]), pieces: Object.freeze([1, 4]), texture: 'data/ui/ui_801.tga' }),
  cancel: Object.freeze({ rect: Object.freeze([420, 363, 536, 407]), draw: Object.freeze([420, 363]), pieces: Object.freeze([1, 4]), texture: 'data/ui/ui_802.tga' }),
});

export const GUILD_CLIENT_RULES = Object.freeze({
  minLevel: 30,
  createCost: 30000,
  maxCapacity: 100,
  expansionTiers: Object.freeze([
    Object.freeze({ maxMembers: 20, cost: 50000 }),
    Object.freeze({ maxMembers: 30, cost: 100000 }),
    Object.freeze({ maxMembers: 40, cost: 200000 }),
    Object.freeze({ maxMembers: 50, cost: 400000 }),
    Object.freeze({ maxMembers: 60, cost: 800000 }),
    Object.freeze({ maxMembers: 70, cost: 1600000 }),
    Object.freeze({ maxMembers: 80, cost: 3200000 }),
    Object.freeze({ maxMembers: 90, cost: 6400000 }),
    Object.freeze({ maxMembers: 100, cost: 12800000 }),
  ]),
});



