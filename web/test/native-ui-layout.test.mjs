import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {inflateSync} from 'node:zlib';
import {nativeChatRecipientTarget,nativeListboxThumbTop,updateNativeListbox} from '../src/native-lobby.js';
import {attachNativeEditCaret,focusNativeEdit} from '../src/native-edit.js';

test('blank and public aliases resolve to the Acclaim All recipient label',()=>{
  const manifest=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url)));
  const label=manifest.strings['122'];
  const sourceUrl=new URL('../../Bots/script/string.bin',import.meta.url);
  if(fs.existsSync(sourceUrl)){
    const source=fs.readFileSync(sourceUrl);
    const strings=source.subarray(8,8+source.readUInt32LE(4)).map(byte=>byte^255).toString('latin1');
    assert.equal(strings.match(/^122\t([^\r\n]+)$/m)[1],'All');
  }
  assert.equal(label,'All');
  for(const value of [undefined,'','   ','All','TO EVERYONE']){
    assert.equal(nativeChatRecipientTarget(value,label)??label,label);
  }
  assert.equal(nativeChatRecipientTarget('  Partner  ',label),'Partner');
});
import {
  NATIVE_TEXT_METRICS,
  NATIVE_LISTBOX_SPECS,
  NATIVE_ROOM_LIST_COLOR,
  NATIVE_CHAT_INPUT_RECTS,
  NATIVE_LOBBY_CHAT_MAX_LENGTH,
  NATIVE_LOBBY_BOT_TYPES,
  NATIVE_CHAT_COLORS,
  lobbyRoomPageGroup,
  NATIVE_CREATE_BOT_DESCRIPTION,
  NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT,
  NATIVE_SECTOR_CHAT_MODES,
  getNativeSectorChatModes,
  nativeArgbToCss,
  getNativeTextBoundingRect,
  getNativeCardinalOutlineOffsets,
  getNativeDropShadowOffsets,
  getNativeTextShadowCss,
  getNativeListboxRowBounds,
  getNativeRoomRowLayout,
  getNativePlayerRowLayout,
  getNativeChannelColumns,
  getNativeChannelPopulationState,
} from '../src/native-ui-layout.js';

test('lobby room arrows shift the range by ten and leave the selected page separate',()=>{
  assert.deepEqual(lobbyRoomPageGroup(-1),{index:0,lastGroup:9,firstPage:0});
  assert.deepEqual(lobbyRoomPageGroup(1),{index:1,lastGroup:9,firstPage:10});
  assert.deepEqual(lobbyRoomPageGroup(10),{index:9,lastGroup:9,firstPage:90});
});

test('lobby system chat paints the native bright green',()=>{
  assert.equal(NATIVE_CHAT_COLORS[4],'#00ff00');
  const source=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  assert.match(source,/if\(cls==='system'\)rowEl\.style\.color=NATIVE_CHAT_COLORS\[4\]/);
});
import {
  nativeDropdownLayout,
  nativeDropdownMenuRect,
  nativeDropdownThumbTop,
} from '../src/native-ui-button.js';

test('lobby and room use the native chat edit origin and shipped pointer and caret',()=>{
  assert.deepEqual(NATIVE_CHAT_INPUT_RECTS.lobby,[164,515,540,529]);
  assert.deepEqual(NATIVE_CHAT_INPUT_RECTS.room,[164,515,389,529]);
  assert.equal(NATIVE_LOBBY_CHAT_MAX_LENGTH,52);
  assert.deepEqual(Object.values(NATIVE_LOBBY_BOT_TYPES),[
    {name:'Patch',letter:'P'},{name:'Surge',letter:'S'},{name:'Ram',letter:'R'},
  ]);
  const assets=JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json',import.meta.url)));
  for(const [stem,size] of [['ui_950',32],['ui_carat',16]]){
    const file='data/ui/'+stem+'.tga',asset=assets.images[file];
    const rawUrl=new URL('../../Bots/'+file,import.meta.url);
    assert.deepEqual([asset.width,asset.height],[size,size]);
    if(fs.existsSync(rawUrl)){
      const bytes=fs.readFileSync(rawUrl);
      assert.equal(asset.sha256,createHash('sha256').update(bytes).digest('hex'));
    }
  }
  const css=fs.readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
  assert.match(css,/\.page-number\[aria-current=page\]\{color:#0f0/);
});

test('the caret PNG preserves Acclaim’s transparent background and black outline',t=>{
  const tgaUrl=new URL('../../Bots/data/ui/ui_carat.tga',import.meta.url);
  if(!fs.existsSync(tgaUrl))return t.skip('raw UI TGA not bundled (PNG/WebP bundled)');
  const tga=fs.readFileSync(tgaUrl);
  const png=fs.readFileSync(new URL('../assets/ui/ui_carat.png',import.meta.url));
  const width=tga.readUInt16LE(12),height=tga.readUInt16LE(14),stride=width*4;
  const pixelOffset=18+tga[0];
  const pixels=Buffer.from(tga.subarray(pixelOffset,pixelOffset+height*stride));
  // The source is BGRA and the PNG is RGBA.
  for(let i=0;i<pixels.length;i+=4){
    const blue=pixels[i];
    pixels[i]=pixels[i+2];
    pixels[i+2]=blue;
  }
  assert.equal(pixels.filter((value,i)=>i%4===3&&value===0).length,190);

  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20),png[24],png[25],png[28]], [width,height,8,6,0]);
  const idat=[];
  for(let start=8;start<png.length;){
    const size=png.readUInt32BE(start);
    if(png.toString('ascii',start+4,start+8)==='IDAT')idat.push(png.subarray(start+8,start+8+size));
    start+=size+12;
  }
  const scanlines=inflateSync(Buffer.concat(idat));
  assert.equal(scanlines.length,height*(stride+1));
  for(let y=0;y<height;y++){
    const row=y*(stride+1),filter=scanlines[row];
    assert.ok(filter<=4);
    for(let x=0;x<stride;x++){
      const i=y*stride+x;
      const left=x>=4?pixels[i-4]:0,up=y?pixels[i-stride]:0;
      const upperLeft=y&&x>=4?pixels[i-stride-4]:0;
      const distances=[Math.abs(up-upperLeft),Math.abs(left-upperLeft),Math.abs(left+up-2*upperLeft)];
      const paeth=[left,up,upperLeft][distances.indexOf(Math.min(...distances))];
      const predictor=[0,left,up,Math.floor((left+up)/2),paeth][filter];
      assert.equal(scanlines[row+1+x],(pixels[i]-predictor)&255,`row ${y}, byte ${x}`);
    }
  }
});

test('new chat lines preserve a scrolled position and update the native listbox thumb',()=>{
  let syncs=0;
  const list={clientHeight:90,scrollHeight:150,scrollTop:15,dataset:{},
    replaceChildren(...children){this.scrollHeight=children.length*15;},syncScrollbar(){syncs++;}};
  const entries=Array.from({length:12},(_,i)=>String(i));
  updateNativeListbox(list,entries,line=>line,{stickToBottom:true});
  assert.equal(list.scrollTop,15);
  assert.equal(nativeListboxThumbTop(NATIVE_LISTBOX_SPECS.LOBBY_CHAT,15,90),432);
  assert.equal(nativeListboxThumbTop(NATIVE_LISTBOX_SPECS.ROOM_CHAT,90,90),472);
  updateNativeListbox(list,entries,line=>line,{stickToBottom:true});
  assert.equal(syncs,1);
  list.scrollTop=90;
  updateNativeListbox(list,[...entries,'new'],line=>line,{stickToBottom:true});
  assert.equal(list.scrollTop,list.scrollHeight);
});

test('a focused native edit displays the sprite at the insertion point, including masked fields',t=>{
  const measured=[];
  class Element extends EventTarget{
    style={};children=[];type='text';value='Pilot';offsetLeft=20;offsetTop=35;offsetWidth=95;
    clientWidth=95;clientLeft=0;scrollLeft=0;selectionStart=0;selectionEnd=0;
    append(child){this.children.push(child);}
    setAttribute(){}
    focus(){document.activeElement=this;this.dispatchEvent(new Event('focus'));}
    setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;this.dispatchEvent(new Event('select'));}
  }
  const oldDocument=globalThis.document,oldStyle=globalThis.getComputedStyle;
  t.after(()=>{globalThis.document=oldDocument;globalThis.getComputedStyle=oldStyle;});
  globalThis.document={activeElement:null,createElement:tag=>tag==='canvas'
    ?{getContext:()=>({measureText:text=>{measured.push(text);return {width:6*text.length};}})}
    :new Element()};
  globalThis.getComputedStyle=()=>({font:'12px monospace',letterSpacing:'0px',paddingLeft:'3px'});
  const input=new Element(),parent=new Element();
  attachNativeEditCaret(input,parent);
  const [clip]=parent.children,[caret]=clip.children;
  assert.equal(clip.hidden,true);
  focusNativeEdit(input);
  assert.equal(clip.hidden,false);
  assert.equal(caret.style.left,'30px');
  input.type='password';
  input.setSelectionRange(2,2);
  assert.equal(measured.at(-1),'••');
  assert.equal(caret.style.left,'12px');
  input.setSelectionRange(1,4);
  assert.equal(clip.hidden,true);
});

test('lobby mode navigation is quiet and the chat and create room fields take initial focus',()=>{
  const client=fs.readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  assert.match(client,/if\(value!==mode\)quiet\(async\(\)=>\{[^}]*enterLobby\(value,0\)/);
  assert.match(client,/function lobbyChat[\s\S]*?focusNativeEdit\(input\)/);
  assert.match(client,/function renderCreateRoom[\s\S]*?focusNativeEdit\(name\)/);
  assert.match(client,/function renderLogin[\s\S]*?focusNativeEdit\(user\)/);
});

test('native text metrics match bots.exe 0x44dfc0 (FUN_0044dfc0)', () => {
  assert.equal(NATIVE_TEXT_METRICS.DEFAULT_WIDTH, 200);
  assert.equal(NATIVE_TEXT_METRICS.DEFAULT_LINE_HEIGHT, 20); // 0x14 in SetRect(&rect, x, y, x + 200, y + 0x14)
  assert.equal(NATIVE_TEXT_METRICS.FORMAT_DT_NOCLIP, 0x100);
  assert.deepEqual(NATIVE_TEXT_METRICS.CARDINAL_OUTLINE_OFFSETS, [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ]);
  assert.deepEqual(NATIVE_TEXT_METRICS.DROP_SHADOW_OFFSET, [1, 1]);
});

test('native text bounding rect matches Win32 SetRect in FUN_0044dfc0', () => {
  const rect = getNativeTextBoundingRect(5, 15);
  assert.deepEqual(rect, [5, 15, 205, 35]);

  const customRect = getNativeTextBoundingRect(100, 50, 300, 18);
  assert.deepEqual(customRect, [100, 50, 400, 68]);

  // Long text / overflow: DT_NOCLIP format anchors to (x, y) without changing top-left origin
  const longTextRect = getNativeTextBoundingRect(5, 15, 500, 20);
  assert.equal(longTextRect[0], 5);
  assert.equal(longTextRect[1], 15);
  assert.equal(longTextRect[2], 505);
});

test('native cardinal outline offsets match login build text 5-pass draw (FUN_00513c40)', () => {
  const passes = getNativeCardinalOutlineOffsets(5, 15, 1);
  assert.equal(passes.length, 5);
  assert.deepEqual(passes[0], { x: 4, y: 15, pass: 'outline' }); // (-1, 0)
  assert.deepEqual(passes[1], { x: 6, y: 15, pass: 'outline' }); // (+1, 0)
  assert.deepEqual(passes[2], { x: 5, y: 14, pass: 'outline' }); // (0, -1)
  assert.deepEqual(passes[3], { x: 5, y: 16, pass: 'outline' }); // (0, +1)
  assert.deepEqual(passes[4], { x: 5, y: 15, pass: 'foreground' }); // (0, 0)
});

test('native drop shadow offsets match label routines (FUN_0058e300)', () => {
  const coords = getNativeDropShadowOffsets(100, 200, 1, 1);
  assert.deepEqual(coords.shadow, { x: 101, y: 201, pass: 'shadow' });
  assert.deepEqual(coords.foreground, { x: 100, y: 200, pass: 'foreground' });
});

test('native text-shadow CSS string generation', () => {
  const cardinalCss = getNativeTextShadowCss('cardinal', '#000');
  assert.equal(cardinalCss, '-1px 0 #000, 1px 0 #000, 0 -1px #000, 0 1px #000');

  const shadowCss = getNativeTextShadowCss('dropshadow', '#000000');
  assert.equal(shadowCss, '1px 1px #000000');

  assert.equal(getNativeTextShadowCss('unknown'), 'none');
});

test('nativeArgbToCss converts 32-bit ARGB D3DCOLOR correctly including edge cases', () => {
  assert.equal(nativeArgbToCss(0xffffff00), '#ffff00'); // Yellow
  assert.equal(nativeArgbToCss(0xff000000), '#000000'); // Black
  assert.equal(nativeArgbToCss(0xffffffff), '#ffffff'); // White
  assert.equal(nativeArgbToCss(0xffff0000), '#ff0000'); // Red
  assert.equal(nativeArgbToCss(0xff808080), '#808080'); // Gray
  assert.equal(nativeArgbToCss(0x80ff0000), 'rgba(255, 0, 0, 0.502)'); // 50% opacity
  assert.equal(nativeArgbToCss(-1), '#ffffff'); // Signed -1 == 0xffffffff
  assert.equal(nativeArgbToCss(0), 'rgba(0, 0, 0, 0)'); // Zero alpha
  assert.equal(nativeArgbToCss(NATIVE_ROOM_LIST_COLOR ? 0xff000000 : 0), '#000000');
  assert.equal(NATIVE_ROOM_LIST_COLOR, '#000000');
});

test('native listbox specs match Bots/script/listbox.sct exactly', () => {
  // 1. BaseChat Listbox (Lobby, Room)
  const chat = NATIVE_LISTBOX_SPECS.LOBBY_CHAT;
  assert.equal(chat.id, 1);
  assert.equal(chat.maxPage, 6);
  assert.deepEqual(chat.firstItem, [42, 410]);
  assert.deepEqual(chat.itemSize, [460, 15]);
  assert.deepEqual(chat.totalRect, [42, 410, 502, 500]);
  assert.deepEqual(chat.scrollBarArea, [526, 425, 542, 472]);
  assert.deepEqual(chat.scrollUp, [523, 404, 543, 424]);
  assert.deepEqual(chat.scrollDown, [523, 488, 543, 508]);
  assert.deepEqual(chat.scrollBar, [525, 471, 541, 487]);

  // 2. Room Chat Listbox
  const roomChat = NATIVE_LISTBOX_SPECS.ROOM_CHAT;
  assert.equal(roomChat.id, 2);
  assert.equal(roomChat.maxPage, 6);
  assert.deepEqual(roomChat.firstItem, [42, 410]);
  assert.deepEqual(roomChat.itemSize, [310, 15]);
  assert.deepEqual(roomChat.totalRect, [42, 410, 352, 500]);
  assert.deepEqual(roomChat.scrollBarArea, [374, 425, 390, 472]);

  // 3. GamePlay Chat Listbox
  const gpChat = NATIVE_LISTBOX_SPECS.GAMEPLAY_CHAT;
  assert.equal(gpChat.id, 3);
  assert.equal(gpChat.maxPage, 4);
  assert.deepEqual(gpChat.firstItem, [500, 520]);
  assert.deepEqual(gpChat.itemSize, [275, 15]);
  assert.deepEqual(gpChat.totalRect, [500, 520, 775, 580]);
  assert.deepEqual(gpChat.scrollBarArea, [781, 541, 797, 561]);
  assert.deepEqual(gpChat.scrollUp, [781, 522, 797, 538]);
  assert.deepEqual(gpChat.scrollDown, [781, 581, 797, 597]);
  assert.deepEqual(gpChat.scrollBar, [781, 562, 797, 578]);

  // 4. Player Listbox(Lobby)
  const playerList = NATIVE_LISTBOX_SPECS.PLAYER_LIST;
  assert.equal(playerList.id, 4);
  assert.equal(playerList.maxPage, 7);
  assert.deepEqual(playerList.firstItem, [587, 144]);
  assert.deepEqual(playerList.itemSize, [147, 18]);
  assert.deepEqual(playerList.totalRect, [587, 144, 734, 270]);
  assert.deepEqual(playerList.scrollBarArea, [746, 160, 762, 237]);

  // 10. Lobby RoomListbox
  const roomList = NATIVE_LISTBOX_SPECS.ROOM_LIST;
  assert.equal(roomList.id, 10);
  assert.equal(roomList.maxPage, 6);
  assert.deepEqual(roomList.firstItem, [34, 176]);
  assert.deepEqual(roomList.itemSize, [510, 28]);
  assert.deepEqual(roomList.totalRect, [34, 176, 544, 344]);
});

test('getNativeListboxRowBounds calculates correct row Y coordinates and clamps indices', () => {
  const spec = NATIVE_LISTBOX_SPECS.LOBBY_CHAT;

  // Row 0
  const row0 = getNativeListboxRowBounds(spec, 0);
  assert.equal(row0.rowIndex, 0);
  assert.equal(row0.left, 42);
  assert.equal(row0.top, 410);
  assert.equal(row0.width, 460);
  assert.equal(row0.height, 15);
  assert.equal(row0.bottom, 425);
  assert.deepEqual(row0.rect, [42, 410, 502, 425]);

  // Row 5 (last visible row in 6-row box)
  const row5 = getNativeListboxRowBounds(spec, 5);
  assert.equal(row5.rowIndex, 5);
  assert.equal(row5.left, 42);
  assert.equal(row5.top, 410 + 5 * 15); // 485
  assert.equal(row5.bottom, 500);

  // Clamping negative index to 0
  const rowNeg = getNativeListboxRowBounds(spec, -2);
  assert.equal(rowNeg.rowIndex, 0);
  assert.equal(rowNeg.top, 410);

  // Clamping overflow index to maxPage - 1
  const rowOver = getNativeListboxRowBounds(spec, 99);
  assert.equal(rowOver.rowIndex, 5);
  assert.equal(rowOver.top, 485);

  // Non-integer inputs
  const rowFloat = getNativeListboxRowBounds(spec, 2.7);
  assert.equal(rowFloat.rowIndex, 2);
  assert.equal(rowFloat.top, 410 + 2 * 15);

  const rowNaN = getNativeListboxRowBounds(spec, NaN);
  assert.equal(rowNaN.rowIndex, 0);
  assert.equal(rowNaN.top, 410);
});

test('getNativeRoomRowLayout returns exact native coordinates for row buttons and columns', () => {
  // Row 0
  const row0 = getNativeRoomRowLayout(0, 7);
  assert.equal(row0.rowIndex, 0);
  assert.deepEqual(row0.buttonRect, [34, 176, 544, 204]); // 34 + 510 = 544, 176 + 28 = 204
  assert.deepEqual(row0.number, { left: 54, top: 182 }); // 176 + 6
  assert.deepEqual(row0.numberDigits, [{ digit: 7, left: 54, top: 182 }]);
  assert.deepEqual(row0.lock, { left: 94, top: 181, width: 14, height: 17, texture: 'data/ui/ui_215.tga' }); // 176 + 5
  assert.deepEqual(row0.name, { left: 114, top: 184 }); // 176 + 8
  assert.deepEqual(row0.mode, { left: 354, top: 184 });
  assert.deepEqual(row0.level, { left: 429, top: 184 });
  assert.deepEqual(row0.status, { left: 474, top: 183, width: 47, height: 14, texture: 'data/ui/ui_214.tga' }); // 176 + 7

  // Row 1 (2-digit Sector room number 612 -> displays as 12)
  const row1 = getNativeRoomRowLayout(1, 612);
  assert.equal(row1.rowIndex, 1);
  assert.deepEqual(row1.buttonRect, [34, 204, 544, 232]);
  assert.deepEqual(row1.number, { left: 54, top: 210 });
  assert.deepEqual(row1.numberDigits, [
    { digit: 1, left: 48, top: 210 },
    { digit: 2, left: 60, top: 210 },
  ]);
  assert.deepEqual(row1.name, { left: 114, top: 212 });

  // Row 5 (last visible row, 3-digit number 123)
  const row5 = getNativeRoomRowLayout(5, 123);
  const top5 = 176 + 5 * 28; // 316
  assert.equal(row5.rowIndex, 5);
  assert.deepEqual(row5.buttonRect, [34, top5, 544, top5 + 28]);
  assert.deepEqual(row5.number, { left: 54, top: top5 + 6 });
  assert.deepEqual(row5.numberDigits, [
    { digit: 1, left: 42, top: top5 + 6 },
    { digit: 2, left: 54, top: top5 + 6 },
    { digit: 3, left: 66, top: top5 + 6 },
  ]);
  assert.deepEqual(row5.lock, { left: 94, top: top5 + 5, width: 14, height: 17, texture: 'data/ui/ui_215.tga' });
  assert.deepEqual(row5.name, { left: 114, top: top5 + 8 });
  assert.deepEqual(row5.mode, { left: 354, top: top5 + 8 });
  assert.deepEqual(row5.level, { left: 429, top: top5 + 8 });
  assert.deepEqual(row5.status, { left: 474, top: top5 + 7, width: 47, height: 14, texture: 'data/ui/ui_214.tga' });
});

test('getNativePlayerRowLayout calculates 7 rows with 18px line height and ui_200 pill/name columns', () => {
  const row0 = getNativePlayerRowLayout(0);
  assert.equal(row0.left, 587);
  assert.equal(row0.top, 144);
  assert.equal(row0.width, 147);
  assert.equal(row0.height, 18);
  assert.deepEqual(row0.rect, [587, 144, 734, 162]);
  // ui_200.png paints left bot pill across 592..624 and name column to the right
  assert.deepEqual(row0.botTypeRect, [592, 144, 625, 162]);
  assert.deepEqual(row0.nameRect, [628, 144, 734, 162]);

  const row6 = getNativePlayerRowLayout(6);
  assert.equal(row6.top, 144 + 6 * 18); // 252
  assert.equal(row6.bottom, 270);
  assert.deepEqual(row6.rect, [587, 252, 734, 270]);
});

test('BattleRoom Map Select dropdown layout includes native scrollbar geometry and thumb math across all maps', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json', import.meta.url)));
  const maps = JSON.parse(fs.readFileSync(new URL('../assets/ui/maps.json', import.meta.url))).tables;
  const mapLayout = nativeDropdownLayout(manifest.layouts.dropdownlist.sections['3. BattleRoom - Map Select']);
  assert.equal(mapLayout.maxPage, 6);
  assert.equal(mapLayout.direction, 'down');
  assert.deepEqual(mapLayout.editRect, [580, 383, 748, 401]);
  assert.deepEqual(mapLayout.listRect, [580, 404, 749, 494]);
  assert.deepEqual(mapLayout.scrollBarArea, [751, 423, 767, 461]);
  assert.deepEqual(mapLayout.scrollUp.rect, [751, 405, 767, 422]);
  assert.deepEqual(mapLayout.scrollDown.rect, [751, 477, 767, 493]);
  assert.deepEqual(mapLayout.scrollBar.rect, [751, 459, 767, 474]);

  const planetMaps = maps.planet.records;
  assert.ok(planetMaps.length > mapLayout.maxPage);
  assert.deepEqual(nativeDropdownMenuRect(mapLayout, planetMaps.length), [580, 404, 749, 494]);
  const maxScroll = (planetMaps.length - mapLayout.maxPage) * mapLayout.rowHeight;
  assert.equal(nativeDropdownThumbTop(mapLayout, 0, maxScroll), 423);
  assert.equal(nativeDropdownThumbTop(mapLayout, maxScroll, maxScroll), 461);
  const mid = nativeDropdownThumbTop(mapLayout, maxScroll / 2, maxScroll);
  assert.equal(mid, Math.trunc(423 + (461 - 423) * 0.5));
});

test('InGame Sector chat All dropdown matches CPlayChat +0x398/+0x854 and dropdownlist.sct [22. InGame - Chat]', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json', import.meta.url)));
  const sct = nativeDropdownLayout(manifest.layouts.dropdownlist.sections['22. InGame - Chat']);
  assert.equal(sct.direction, 'up');
  assert.deepEqual(sct.arrow.rect, [574, 580, 595, 601]);
  assert.deepEqual(sct.listRect, [502, 504, 595, 579]);
  assert.deepEqual(NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT.fieldRect, [500, 581, 574, 598]);
  assert.deepEqual(NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT.arrow.draw, [574, 581]);
  assert.equal(NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT.arrow.texture, 'data/ui/ui_001.tga');
  assert.deepEqual(nativeDropdownMenuRect(NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT, 2), [502, 549, 595, 579]);
  assert.deepEqual(nativeDropdownMenuRect(NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT, 3), [502, 534, 595, 579]);
  assert.deepEqual(nativeDropdownMenuRect(NATIVE_SECTOR_CHAT_DROPDOWN_LAYOUT, 5), [502, 504, 595, 579]);

  assert.deepEqual(NATIVE_SECTOR_CHAT_MODES.map((m) => [m.id, m.stringId, m.label, m.color]), [
    ['all', 122, 'All', '#ffffff'],
    ['whisper', 123, 'Whisper', '#4687ff'],
    ['guild', 465, 'Guild', '#00aa00'],
  ]);
  assert.deepEqual(getNativeSectorChatModes({ inGuild: false }).map((m) => m.label), ['All', 'Whisper']);
  assert.deepEqual(getNativeSectorChatModes({ inGuild: true }).map((m) => m.label), ['All', 'Whisper', 'Guild']);
});

test('getNativeChannelColumns computes column positions from FUN_00527570', () => {
  const baseRect = [180, 50, 400, 90];
  const cols = getNativeChannelColumns(baseRect);

  // In FUN_00527570 lines 36-39: aiStack_d8 is shifted by +10 in X and +7 in Y
  assert.deepEqual(cols.indicator, [190, 57, 48, 12]);   // baseX + 10, baseY + 7, w: 48, h: 12
  assert.deepEqual(cols.name, [210, 57]);               // (baseX + 10) + 0x14 = baseX + 30
  assert.deepEqual(cols.minLevel, [300, 57]);           // (baseX + 10) + 0x6e = baseX + 120 (0x6e = 110)
  assert.deepEqual(cols.maxLevel, [382, 57]);           // (baseX + 10) + 0xc0 = baseX + 202 (0xc0 = 192)
  assert.deepEqual(cols.populationBar, [443, 62, 101, 2]); // baseX + 0x107 (263), baseY + 0xc (12), w: 101, h: 2
});

test('getNativeChannelPopulationState calculates native dot frame and bar fill', () => {
  // < 1%: dot 0, bar hidden
  assert.deepEqual(getNativeChannelPopulationState(0), { dotFrame: 0, barFrame: -1, barWidth: 0 });

  // < 51% (0x33): dot 0, bar 0
  const p25 = getNativeChannelPopulationState(25);
  assert.equal(p25.dotFrame, 0);
  assert.equal(p25.barFrame, 0);
  assert.equal(p25.barWidth, Math.floor((101 * 25) / 100)); // 25

  // < 91% (0x5b): dot 1, bar 1
  const p70 = getNativeChannelPopulationState(70);
  assert.equal(p70.dotFrame, 1);
  assert.equal(p70.barFrame, 1);
  assert.equal(p70.barWidth, Math.floor((101 * 70) / 100)); // 70

  // < 100%: dot 1, bar 2
  const p95 = getNativeChannelPopulationState(95);
  assert.equal(p95.dotFrame, 1);
  assert.equal(p95.barFrame, 2);
  assert.equal(p95.barWidth, Math.floor((101 * 95) / 100)); // 95

  // >= 100%: dot 3, bar 2, full width 101
  const p100 = getNativeChannelPopulationState(100);
  assert.deepEqual(p100, { dotFrame: 3, barFrame: 2, barWidth: 101 });
});
