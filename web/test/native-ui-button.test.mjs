import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  NATIVE_BUTTON_STATES,
  createNativeButtonState,
  nativeButtonUpdate,
  nativeButtonFrameIndex,
  nativeButtonBackgroundPosition,
  nativeButtonDrawRect,
  pointInNativeButtonRect,
  getNativeGlobalMouseCapture,
  setNativeGlobalMouseCapture,
  resetNativeGlobalMouseCapture,
  nativeDropdownLayout,
  attachNativeButtonFrames,
} from '../src/native-ui-button.js';

test('Create Room dropdowns resolve their original arrows, list positions and frame grids',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../assets/ui/manifest.json',import.meta.url)));
  const sections=manifest.layouts.dropdownlist.sections;
  for(const [section,editRect,arrowRect,draw,listRect] of [
    ['1. Lobby - CreateRoom (GameRule)',[356,288,503,302],[507,287,523,303],[505,285],[356,306,505,381]],
    ['2. Lobby - CreateRoom (Limited Level)',[356,329,503,343],[507,328,523,344],[507,328],[356,347,505,377]],
    ['3. BattleRoom - Map Select',[580,383,748,401],[749,382,769,402],[749,382],[580,404,749,494]],
    ['20. 상점 - 맞춰사기',[223,227,559,246],[560,226,580,246],[560,226],[223,249,559,399]]
  ]){
    const layout=nativeDropdownLayout(sections[section]);
    assert.deepEqual(layout.editRect,editRect);
    assert.deepEqual(layout.arrow,{rect:arrowRect,draw,pieces:[4,1],texture:'data/ui/ui_002.tga'});
    assert.deepEqual(layout.listRect,listRect);
    assert.equal(layout.rowHeight,15);
    assert.equal(layout.textInset,5);
    assert.equal(manifest.images[layout.arrow.texture].width,84);
  }
});

test('Create Room uses dark field text, omits uninitialized Max Level dropdown, and renders native dropdown scrollbars',()=>{
  const client=readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  const css=readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
  const picker=client.slice(client.indexOf('function selectBox'),client.indexOf('function renderCreateRoom'));
  const create=client.slice(client.indexOf('function renderCreateRoom'),client.indexOf('function renderChangePassword'));
  assert.match(create,/selectBox\('1\. Lobby - CreateRoom \(GameRule\)',rules,rules\[0\]\.value,'Game rule',\{parent:panel,fieldColor:'#000000'\}\)/);
  assert.doesNotMatch(create,/Limited Level|Max level/);
  assert.match(picker,/createUiText\(\{color:fieldColor,valign:'center'\}\)/);
  assert.match(picker,/createUiText\(\{color:choiceColor\?\?'#ffffff',valign:'center'\}\)/);
  assert.match(picker,/button\.focus\(\{preventScroll:true\}\)/);
  assert.match(picker,/nativeDropdownThumbTop/);
  assert.doesNotMatch(picker,/\$\('select'/);
  assert.match(css,/\.bitmap-select-options\{[^}]*scrollbar-width:none[^}]*ui_017\.png/);
  assert.match(css,/\.bitmap-select-options::-webkit-scrollbar\{display:none\}/);
});

test('Create Room OK, Cancel and dropdown arrow show Over and Down even when the click moves focus',t=>{
  const manifest=JSON.parse(readFileSync(new URL('../assets/ui/manifest.json',import.meta.url)));
  const buttons=manifest.layouts.lobby.sections['Sub Button (Create Game)'];
  const dropdown=nativeDropdownLayout(manifest.layouts.dropdownlist.sections['1. Lobby - CreateRoom (GameRule)']);
  const client=readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
  assert.match(client,/attachNativeButtonFrames\(button,frame,\{cols,rows,width,height\}\)/);
  assert.match(client,/sprite\(row\('lobby','Sub Button \(Create Game\)','Ok'\),submit/);
  assert.match(client,/sprite\(row\('lobby','Sub Button \(Create Game\)','Cancel'\),closeRoomPopup/);
  t.after(resetNativeGlobalMouseCapture);
  for(const spec of [...buttons,dropdown.arrow]){
    const view=new EventTarget(),button=new EventTarget(),frame={style:{}};
    const [left,top,right,bottom]=spec.rect;
    const [cols,rows]=spec.pieces;
    const asset=manifest.images[spec.texture],width=asset.width/cols,height=asset.height/rows;
    Object.assign(button,{disabled:false,ownerDocument:{defaultView:view},
      getBoundingClientRect:()=>({left,top,right,bottom})});
    attachNativeButtonFrames(button,frame,{cols,rows,width,height});
    const check=idx=>{
      const {x,y}=nativeButtonBackgroundPosition(idx,width,height,cols);
      assert.equal(frame.style.backgroundPosition,`${x}px ${y}px`);
    };
    check(0);
    button.dispatchEvent(new Event('mouseenter'));check(1);
    button.dispatchEvent(Object.assign(new Event('mousedown'),{button:0}));check(2);
    button.dispatchEvent(new Event('focus'));check(2);
    view.dispatchEvent(Object.assign(new Event('mouseup'),{button:0,clientX:left,clientY:top}));check(1);
    button.dispatchEvent(new Event('mouseleave'));check(0);
    button.dispatchEvent(Object.assign(new Event('mousedown'),{button:0}));check(2);
    view.dispatchEvent(new Event('blur'));check(0);
    assert.equal(getNativeGlobalMouseCapture(),0);
  }
});

test('native button state constants match bots.exe disassembly', () => {
  assert.equal(NATIVE_BUTTON_STATES.NORMAL, 0);
  assert.equal(NATIVE_BUTTON_STATES.HOVER, 1);
  assert.equal(NATIVE_BUTTON_STATES.PRESSED, 2);
  assert.equal(NATIVE_BUTTON_STATES.DISABLED, 3);
});

test('createNativeButtonState initializes fields matching FUN_0040d400 and FUN_0040e0b0', () => {
  const enabledBtn = createNativeButtonState({ enabled: true, drawDisabled: true });
  assert.equal(enabledBtn.enabled, 1);
  assert.equal(enabledBtn.drawDisabled, 1);
  assert.equal(enabledBtn.click, 0);
  assert.equal(enabledBtn.pressed, 0);
  assert.equal(enabledBtn.heldTicks, 0);
  assert.equal(enabledBtn.frame, NATIVE_BUTTON_STATES.NORMAL);

  const disabledBtn = createNativeButtonState({ enabled: false, drawDisabled: true });
  assert.equal(disabledBtn.enabled, 0);
  assert.equal(disabledBtn.drawDisabled, 1);
  assert.equal(disabledBtn.frame, NATIVE_BUTTON_STATES.DISABLED);

  const disabledHidden = createNativeButtonState({ enabled: false, drawDisabled: false });
  assert.equal(disabledHidden.enabled, 0);
  assert.equal(disabledHidden.drawDisabled, 0);
  assert.equal(disabledHidden.frame, -1);
});

test('pointInNativeButtonRect implements native Win32 PtInRect inclusive left/top and exclusive right/bottom', () => {
  const rect = [100, 200, 300, 250];

  // Inside
  assert.equal(pointInNativeButtonRect(rect, 100, 200), true, 'Top-left corner is inclusive');
  assert.equal(pointInNativeButtonRect(rect, 200, 225), true, 'Interior point is inclusive');
  assert.equal(pointInNativeButtonRect(rect, 299, 249), true, 'One pixel inside bottom-right is inclusive');

  // Boundaries (exclusive endpoints in PtInRect)
  assert.equal(pointInNativeButtonRect(rect, 300, 200), false, 'Right endpoint is exclusive');
  assert.equal(pointInNativeButtonRect(rect, 100, 250), false, 'Bottom endpoint is exclusive');
  assert.equal(pointInNativeButtonRect(rect, 300, 250), false, 'Bottom-right corner is exclusive');

  // Outside
  assert.equal(pointInNativeButtonRect(rect, 99, 200), false);
  assert.equal(pointInNativeButtonRect(rect, 100, 199), false);
  assert.equal(pointInNativeButtonRect(rect, 400, 400), false);
});

test('button hover transition activates state 1 and reverts to state 0 on leave', () => {
  const btn = createNativeButtonState();
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.NORMAL);

  nativeButtonUpdate(btn, { mouseInside: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.HOVER);
  assert.equal(btn.click, 0);

  nativeButtonUpdate(btn, { mouseInside: false });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.NORMAL);
  assert.equal(btn.click, 0);
});

test('button mousedown activates state 2 (pressed) and tracks held ticks (0x40e630)', () => {
  resetNativeGlobalMouseCapture();
  const btn = createNativeButtonState();
  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.PRESSED);
  assert.equal(btn.pressed, 1);
  assert.equal(btn.heldTicks, 1);
  assert.equal(btn.click, 0);
  assert.equal(getNativeGlobalMouseCapture(), 1);

  // Subsequent tick held down continues incrementing heldTicks
  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.PRESSED);
  assert.equal(btn.pressed, 1);
  assert.equal(btn.heldTicks, 2);
  resetNativeGlobalMouseCapture();
});

test('mouse dragging out while pressed changes visual frame to 1 but retains capture (0x40e630)', () => {
  resetNativeGlobalMouseCapture();
  const btn = createNativeButtonState();
  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.PRESSED);
  assert.equal(btn.pressed, 1);

  // Drag outside while still down: native sets *(ushort*)(+0x84) = (pressed != 0) -> 1
  nativeButtonUpdate(btn, { mouseInside: false, mouseDown: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.HOVER);
  assert.equal(btn.pressed, 1);
  assert.equal(btn.heldTicks, 2, 'heldTicks must increment unconditionally on mouseDown');

  // Drag back inside while still down: restores pressed frame 2
  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.PRESSED);
  assert.equal(btn.pressed, 1);
  assert.equal(btn.heldTicks, 3);
  resetNativeGlobalMouseCapture();
});

test('button mouseup inside resets frame to 0 (NORMAL), triggers click, and clears capture (0x40e630)', () => {
  resetNativeGlobalMouseCapture();
  const btn = createNativeButtonState();
  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.pressed, 1);

  // On release inside: native FUN_0040e630 sets *(undefined2*)(+0x84) = 0 unconditionally
  nativeButtonUpdate(btn, { mouseInside: true, mouseUp: true });
  assert.equal(btn.click, 1, 'Click action must be 1 on release inside captured button');
  assert.equal(btn.pressed, 0, 'Capture must be cleared');
  assert.equal(btn.heldTicks, 0, 'heldTicks must be reset');
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.NORMAL, 'Native 0x40e630 sets frame to 0 on mouseUp');
  assert.equal(getNativeGlobalMouseCapture(), 0, 'Global capture DAT_00a90374 must be cleared to 0');

  // On subsequent idle tick with mouse inside: frame transitions to HOVER (1)
  nativeButtonUpdate(btn, { mouseInside: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.HOVER);
  assert.equal(btn.click, 0);
});

test('button mouseup outside cancels click and resets capture (0x40e630)', () => {
  resetNativeGlobalMouseCapture();
  const btn = createNativeButtonState();
  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.pressed, 1);

  // Drag out and release outside
  nativeButtonUpdate(btn, { mouseInside: false, mouseUp: true });
  assert.equal(btn.click, 0, 'Click action must NOT trigger when released outside');
  assert.equal(btn.pressed, 0);
  assert.equal(btn.heldTicks, 0);
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.NORMAL);
  assert.equal(getNativeGlobalMouseCapture(), 0);
});

test('mousedown outside advances heldTicks and prevents capture on subsequent drag-in', () => {
  resetNativeGlobalMouseCapture();
  const btn = createNativeButtonState();

  // Mouse pressed outside the button
  nativeButtonUpdate(btn, { mouseInside: false, mouseDown: true });
  assert.equal(btn.pressed, 0, 'Cannot capture when pressed outside');
  assert.equal(btn.heldTicks, 1, 'heldTicks must advance on mouseDown outside');
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.NORMAL);

  // Drag into button while still down: because heldTicks > 0, button cannot capture
  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.pressed, 0, 'Cannot acquire capture if mouseDown started outside');
  assert.equal(btn.heldTicks, 2);

  // Mouse release inside: does NOT trigger click
  nativeButtonUpdate(btn, { mouseInside: true, mouseUp: true });
  assert.equal(btn.click, 0, 'Must not click if drag started from outside');
  assert.equal(btn.pressed, 0);
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.NORMAL);
});

test('global capture latching DAT_00a90374 prevents adjacent buttons from hovering or pressing', () => {
  resetNativeGlobalMouseCapture();
  const btnA = createNativeButtonState();
  const btnB = createNativeButtonState();

  // Tick 1: user presses down on Button A
  nativeButtonUpdate(btnA, { mouseInside: true, mouseDown: true });
  nativeButtonUpdate(btnB, { mouseInside: false, mouseDown: true });

  assert.equal(btnA.pressed, 1);
  assert.equal(btnA.frame, NATIVE_BUTTON_STATES.PRESSED);
  assert.equal(btnB.pressed, 0);
  assert.equal(btnB.frame, NATIVE_BUTTON_STATES.NORMAL);
  assert.equal(getNativeGlobalMouseCapture(), 1);

  // Tick 2: user drags over Button B while mouse is still down
  nativeButtonUpdate(btnA, { mouseInside: false, mouseDown: true });
  nativeButtonUpdate(btnB, { mouseInside: true, mouseDown: true });

  assert.equal(btnA.frame, NATIVE_BUTTON_STATES.HOVER, 'Btn A indicates drag-out');
  assert.equal(btnB.frame, NATIVE_BUTTON_STATES.NORMAL, 'Btn B must remain NORMAL because Btn A owns capture');
  assert.equal(btnB.pressed, 0, 'Btn B must not acquire capture');

  // Tick 3: user releases mouse over Button B
  nativeButtonUpdate(btnA, { mouseInside: false, mouseUp: true });
  nativeButtonUpdate(btnB, { mouseInside: true, mouseUp: true });

  assert.equal(btnA.click, 0, 'Btn A click cancelled because released outside');
  assert.equal(btnB.click, 0, 'Btn B must not click because it never owned capture');
  assert.equal(getNativeGlobalMouseCapture(), 0, 'Capture released');
});

test('right mouse button release triggers action 2 (0x40e630)', () => {
  const btn = createNativeButtonState();
  nativeButtonUpdate(btn, { mouseInside: true, rightMouseUp: true });
  assert.equal(btn.click, 2, 'Right click action must be 2');

  // Right release outside does not trigger action
  const btnOutside = createNativeButtonState();
  nativeButtonUpdate(btnOutside, { mouseInside: false, rightMouseUp: true });
  assert.equal(btnOutside.click, 0);
});

test('disabled button ignores mouse events and remains in state 3', () => {
  const btn = createNativeButtonState({ enabled: false, drawDisabled: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.DISABLED);

  nativeButtonUpdate(btn, { mouseInside: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.DISABLED);
  assert.equal(btn.click, 0);

  nativeButtonUpdate(btn, { mouseInside: true, mouseDown: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.DISABLED);
  assert.equal(btn.pressed, 0);
  assert.equal(btn.click, 0);

  nativeButtonUpdate(btn, { mouseInside: true, mouseUp: true });
  assert.equal(btn.frame, NATIVE_BUTTON_STATES.DISABLED);
  assert.equal(btn.click, 0);
});

test('nativeButtonFrameIndex maps visual states to sprite atlas pieces (0x40e100)', () => {
  const btn = createNativeButtonState({ enabled: true });

  // 4 pieces (1 col, 4 rows)
  btn.frame = NATIVE_BUTTON_STATES.NORMAL;
  assert.equal(nativeButtonFrameIndex(btn, 1, 4), 0);
  btn.frame = NATIVE_BUTTON_STATES.HOVER;
  assert.equal(nativeButtonFrameIndex(btn, 1, 4), 1);
  btn.frame = NATIVE_BUTTON_STATES.PRESSED;
  assert.equal(nativeButtonFrameIndex(btn, 1, 4), 2);

  btn.enabled = 0;
  assert.equal(nativeButtonFrameIndex(btn, 1, 4), 3);

  // 3 pieces (1 col, 3 rows) - disabled clamps to frame 2
  assert.equal(nativeButtonFrameIndex(btn, 1, 3), 2);

  // 1 piece (1 col, 1 row) - clamps to frame 0
  assert.equal(nativeButtonFrameIndex(btn, 1, 1), 0);

  // Disabled with drawDisabled = false returns -1 (hidden)
  btn.drawDisabled = 0;
  assert.equal(nativeButtonFrameIndex(btn, 1, 4), -1);
});

test('nativeButtonBackgroundPosition calculates pixel offsets for CSS background-position', () => {
  assert.deepEqual(nativeButtonBackgroundPosition(0, 132, 33, 1), { x: -0, y: -0 });
  assert.deepEqual(nativeButtonBackgroundPosition(1, 132, 33, 1), { x: -0, y: -33 });
  assert.deepEqual(nativeButtonBackgroundPosition(2, 132, 33, 1), { x: -0, y: -66 });
  assert.deepEqual(nativeButtonBackgroundPosition(3, 132, 33, 1), { x: -0, y: -99 });

  // Multi-column atlas (e.g. 2 cols x 2 rows)
  assert.deepEqual(nativeButtonBackgroundPosition(2, 50, 40, 2), { x: -0, y: -40 });
  assert.deepEqual(nativeButtonBackgroundPosition(3, 50, 40, 2), { x: -50, y: -40 });

  // Horizontal strip atlas (e.g. 4 cols x 1 row, ui_221.tga)
  assert.deepEqual(nativeButtonBackgroundPosition(0, 37, 27, 4), { x: -0, y: -0 });
  assert.deepEqual(nativeButtonBackgroundPosition(1, 37, 27, 4), { x: -37, y: -0 });
  assert.deepEqual(nativeButtonBackgroundPosition(2, 37, 27, 4), { x: -74, y: -0 });
  assert.deepEqual(nativeButtonBackgroundPosition(3, 37, 27, 4), { x: -111, y: -0 });
});

test('nativeButtonDrawRect preserves native inclusive Right-1 and Bottom-1 endpoints (0x40e100)', () => {
  // Connection button rect from ui_login.sct: [467, 544, 597, 575]
  const rect = [467, 544, 597, 575];
  const draw = nativeButtonDrawRect(rect);
  assert.equal(draw.left, 467);
  assert.equal(draw.top, 544);
  assert.equal(draw.right, 596);
  assert.equal(draw.bottom, 574);
  assert.equal(draw.width, 130);
  assert.equal(draw.height, 31);
});

test('non-keyboard focus does not stick hover and resetNativeHover clears hovered frame cleanly', () => {
  const view = new EventTarget();
  const button = new EventTarget();
  const frame = { style: {} };
  let focusVisible = false;
  Object.assign(button, {
    disabled: false,
    ownerDocument: { defaultView: view },
    matches: sel => sel === ':focus-visible' && focusVisible,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 40 }),
  });
  attachNativeButtonFrames(button, frame, { cols: 1, rows: 4, width: 100, height: 40 });
  const check = idx => {
    const { x, y } = nativeButtonBackgroundPosition(idx, 100, 40, 1);
    assert.equal(frame.style.backgroundPosition, `${x}px ${y}px`);
  };
  check(0);

  // Programmatic / pointer focus without :focus-visible does not stick HOVER (1)
  button.dispatchEvent(new Event('focus'));
  check(0);

  // Mouse click opening modal leaves HOVER until resetNativeHover() clears it
  button.dispatchEvent(new Event('mouseenter'));
  check(1);
  button.dispatchEvent(Object.assign(new Event('mousedown'), { button: 0 }));
  view.dispatchEvent(Object.assign(new Event('mouseup'), { button: 0, clientX: 10, clientY: 10 }));
  check(1);
  button.resetNativeHover();
  check(0);

  // Keyboard focus (:focus-visible) still shows HOVER and clears on resetNativeHover
  focusVisible = true;
  button.dispatchEvent(new Event('focus'));
  check(1);
  button.resetNativeHover();
  check(0);
});
