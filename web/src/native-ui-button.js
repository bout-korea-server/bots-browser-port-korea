/**
 * Native button sprite states and input logic reconstructed from bots.exe:
 * - 0x40df50: Button constructor (vtable 0x9cc1e8, size 0x88)
 * - 0x40d290: Base constructor
 * - 0x40d400: Button base field initialization (FUN_0040d400)
 * - 0x40e0b0: Button extended initialization (FUN_0040e0b0: +0x80 = -1, +0x84 = 0)
 * - 0x40e100: Button Draw (FUN_0040e100)
 * - 0x40de90: PtInRect mouse hit-test (FUN_0040de90)
 * - 0x40e630: Button Input / Tick Update (FUN_0040e630)
 */

export const NATIVE_BUTTON_STATES = {
  NORMAL: 0,
  HOVER: 1,
  PRESSED: 2,
  DISABLED: 3,
};

let globalMouseCapture = 0; // DAT_00a90374 in bots.exe

export function getNativeGlobalMouseCapture() {
  return globalMouseCapture;
}

export function setNativeGlobalMouseCapture(value) {
  globalMouseCapture = value ? 1 : 0;
}

export function resetNativeGlobalMouseCapture() {
  globalMouseCapture = 0;
}

/**
 * Initialize button state matching FUN_0040d400 and FUN_0040e0b0.
 */
export function createNativeButtonState({ enabled = true, drawDisabled = true } = {}) {
  return {
    enabled: enabled ? 1 : 0,           // +0x24: int32 enabled flag (FUN_0040d400)
    drawDisabled: drawDisabled ? 1 : 0, // +0x28: int32 draw disabled frame flag (FUN_0040d400)
    click: 0,                           // +0x2c: int16 (0: none, 1: left click, 2: right click)
    pressed: 0,                         // +0x30: int32 mouse capture / pressed state
    heldTicks: 0,                       // +0x34: int32 held duration
    frame: enabled ? NATIVE_BUTTON_STATES.NORMAL : (drawDisabled ? NATIVE_BUTTON_STATES.DISABLED : -1), // +0x84
  };
}

/**
 * Native Win32 PtInRect hit-test from FUN_0040de90:
 * PtInRect((RECT *)(local_8 + 4), *pPVar1);
 * Left and Top inclusive, Right and Bottom exclusive.
 */
export function pointInNativeButtonRect(rect, x, y) {
  return x >= rect[0] && x < rect[2] && y >= rect[1] && y < rect[3];
}

/**
 * Update button state on mouse/input events matching native FUN_0040e630 exactly:
 *
 * void FUN_0040e630(void) {
 *   *(undefined2 *)(in_ECX + 0x2c) = 0;
 *   if (*(int *)(in_ECX + 0x24) != 0) {
 *     local_8 = in_ECX;
 *     local_c = thunk_FUN_0040e8a0(0);
 *     if (local_c == 1) {
 *       iVar1 = thunk_FUN_0040de90();
 *       if (iVar1 == 0) {
 *         *(ushort *)(local_8 + 0x84) = (ushort)(*(int *)(local_8 + 0x30) != 0);
 *       } else {
 *         if (*(int *)(local_8 + 0x34) == 0) {
 *           DAT_00a90374 = 1;
 *           *(undefined4 *)(local_8 + 0x30) = 1;
 *         }
 *         if (DAT_00a90374 == 0) {
 *           *(undefined2 *)(local_8 + 0x84) = 1;
 *         } else {
 *           *(ushort *)(local_8 + 0x84) = -(ushort)(*(int *)(local_8 + 0x30) != 0) & 2;
 *         }
 *       }
 *       *(int *)(local_8 + 0x34) = *(int *)(local_8 + 0x34) + 1;
 *     } else if (local_c == 2) {
 *       iVar1 = thunk_FUN_0040de90();
 *       if ((iVar1 != 0) && (*(int *)(local_8 + 0x30) != 0)) {
 *         *(undefined2 *)(local_8 + 0x2c) = 1;
 *       }
 *       DAT_00a90374 = 0;
 *       *(undefined4 *)(local_8 + 0x30) = 0;
 *       *(undefined2 *)(local_8 + 0x84) = 0;
 *       *(undefined4 *)(local_8 + 0x34) = 0;
 *     } else {
 *       iVar1 = thunk_FUN_0040de90();
 *       *(ushort *)(local_8 + 0x84) = (ushort)(iVar1 != 0);
 *       *(undefined4 *)(local_8 + 0x34) = 0;
 *       iVar1 = thunk_FUN_0040e8a0(1);
 *       if ((iVar1 == 2) && (iVar1 = thunk_FUN_0040de90(), iVar1 != 0)) {
 *         *(undefined2 *)(local_8 + 0x2c) = 2;
 *       }
 *     }
 *   }
 * }
 *
 * @param {object} state - Button state created by createNativeButtonState
 * @param {object} input
 * @param {boolean} [input.mouseInside=false] - Whether mouse cursor is within collision RECT (PtInRect)
 * @param {boolean} [input.mouseDown=false] - Left mouse button held down (thunk_FUN_0040e8a0(0) == 1)
 * @param {boolean} [input.mouseUp=false] - Left mouse button released this frame (thunk_FUN_0040e8a0(0) == 2)
 * @param {boolean} [input.rightMouseUp=false] - Right mouse button released this frame (thunk_FUN_0040e8a0(1) == 2)
 * @param {object} [input.globalCapture=null] - Optional capture override object with .captured boolean
 */
export function nativeButtonUpdate(state, {
  mouseInside = false,
  mouseDown = false,
  mouseUp = false,
  rightMouseUp = false,
  globalCapture = null,
} = {}) {
  // *(undefined2 *)(in_ECX + 0x2c) = 0;
  state.click = 0;

  // if (*(int *)(in_ECX + 0x24) != 0)
  if (!state.enabled) {
    state.frame = state.drawDisabled ? NATIVE_BUTTON_STATES.DISABLED : -1;
    state.pressed = 0;
    state.heldTicks = 0;
    return;
  }

  const captureOwner = globalCapture !== null ? globalCapture : {
    get captured() { return globalMouseCapture !== 0; },
    set captured(v) { globalMouseCapture = v ? 1 : 0; },
  };

  if (mouseDown) {
    // local_c == 1
    if (!mouseInside) {
      // *(ushort *)(local_8 + 0x84) = (ushort)(*(int *)(local_8 + 0x30) != 0);
      state.frame = state.pressed ? NATIVE_BUTTON_STATES.HOVER : NATIVE_BUTTON_STATES.NORMAL;
    } else {
      // if (*(int *)(local_8 + 0x34) == 0) { DAT_00a90374 = 1; *(undefined4 *)(local_8 + 0x30) = 1; }
      if (state.heldTicks === 0) {
        captureOwner.captured = true;
        state.pressed = 1;
      }
      if (!captureOwner.captured) {
        // if (DAT_00a90374 == 0) *(undefined2 *)(local_8 + 0x84) = 1;
        state.frame = NATIVE_BUTTON_STATES.HOVER;
      } else {
        // *(ushort *)(local_8 + 0x84) = -(ushort)(*(int *)(local_8 + 0x30) != 0) & 2;
        state.frame = state.pressed ? NATIVE_BUTTON_STATES.PRESSED : NATIVE_BUTTON_STATES.NORMAL;
      }
    }
    // *(int *)(local_8 + 0x34) = *(int *)(local_8 + 0x34) + 1; (UNCONDITIONAL on mouseDown)
    state.heldTicks++;
  } else if (mouseUp) {
    // local_c == 2
    if (mouseInside && state.pressed) {
      // *(undefined2 *)(local_8 + 0x2c) = 1;
      state.click = 1;
    }
    captureOwner.captured = false;              // DAT_00a90374 = 0;
    state.pressed = 0;                          // *(undefined4 *)(local_8 + 0x30) = 0;
    state.frame = NATIVE_BUTTON_STATES.NORMAL;  // *(undefined2 *)(local_8 + 0x84) = 0;
    state.heldTicks = 0;                        // *(undefined4 *)(local_8 + 0x34) = 0;
  } else {
    // local_c == 0 (idle / mouse up)
    // *(ushort *)(local_8 + 0x84) = (ushort)(iVar1 != 0);
    state.frame = mouseInside ? NATIVE_BUTTON_STATES.HOVER : NATIVE_BUTTON_STATES.NORMAL;
    state.heldTicks = 0;                        // *(undefined4 *)(local_8 + 0x34) = 0;
    if (rightMouseUp && mouseInside) {
      // *(undefined2 *)(local_8 + 0x2c) = 2;
      state.click = 2;
    }
  }
}

/**
 * Compute the 0-based texture frame index according to native FUN_0040e100.
 *
 * @param {object} state
 * @param {number} cols
 * @param {number} rows
 * @returns {number} Frame index into the sprite atlas, or -1 if hidden
 */
export function nativeButtonFrameIndex(state, cols = 1, rows = 1) {
  const maxFrame = Math.max(0, cols * rows - 1);

  if (!state.enabled) {
    if (!state.drawDisabled) return -1;
    return Math.min(NATIVE_BUTTON_STATES.DISABLED, maxFrame);
  }

  switch (state.frame) {
    case NATIVE_BUTTON_STATES.NORMAL:
      return 0;
    case NATIVE_BUTTON_STATES.HOVER:
      return Math.min(NATIVE_BUTTON_STATES.HOVER, maxFrame);
    case NATIVE_BUTTON_STATES.PRESSED:
      return Math.min(NATIVE_BUTTON_STATES.PRESSED, maxFrame);
    default:
      return 0;
  }
}

/**
 * Returns backgroundPosition style offsets for the given frame in a grid atlas.
 */
export function nativeButtonBackgroundPosition(frameIndex, width, height, cols = 1) {
  if (frameIndex < 0) return { x: 0, y: 0 };
  const col = frameIndex % cols;
  const row = Math.floor(frameIndex / cols);
  return {
    x: -(col * width),
    y: -(row * height),
  };
}

function nativeDropdownScrollbarButton(entry){
  if(!entry?.values)return null;
  const [l,t,r,b,dx,dy,cols,rows]=entry.values;
  if(!(l||t||r||b))return null;
  const texture=entry.raw?.trim().split(/\s+/).at(-1);
  if(!texture)return null;
  return {rect:[l,t,r,b],draw:[dx??l,dy??t],pieces:[cols??1,rows??1],texture};
}

// Dropdown manifest rows store every number in values; the texture stays in raw.
export function nativeDropdownLayout([edit,list,scrollUpEntry,scrollDownEntry,scrollBarEntry]){
  const [x,y,right,bottom,bx,by,br,bb,drawX,drawY,cols,rows]=edit.values;
  const [count,listX,listY,sbLeft=0,sbTop=0,sbRight=0,sbBottom=0,listWidth,rowHeight,textInset,slotUsed=0]=list.values;
  const listBottom=listY+count*rowHeight;
  return {
    editRect:[x,y,right,bottom],
    arrow:{rect:[bx,by,br,bb],draw:[drawX,drawY],pieces:[cols,rows],texture:edit.raw.trim().split(/\s+/).at(-1)},
    maxPage:count,
    listRect:[listX,listY,listX+listWidth,listBottom],
    listWidth,rowHeight,textInset,slotUsed,
    direction:listY<y?'up':'down',
    scrollBarArea:[sbLeft,sbTop,sbRight,sbBottom],
    scrollUp:nativeDropdownScrollbarButton(scrollUpEntry),
    scrollDown:nativeDropdownScrollbarButton(scrollDownEntry),
    scrollBar:nativeDropdownScrollbarButton(scrollBarEntry),
  };
}

// Computes exact visible [left, top, right, bottom] for downward or upward native dropdown lists.
export function nativeDropdownMenuRect(layout,itemCount){
  const [listLeft,listTop,listRight,listBottom]=layout.listRect;
  const visibleRows=Math.max(1,Math.min(layout.maxPage??Math.max(1,Math.trunc((listBottom-listTop)/layout.rowHeight)),itemCount));
  const height=visibleRows*layout.rowHeight;
  if(layout.direction==='up'||listTop<layout.editRect[1]){
    const top=Math.max(listTop,listBottom-height);
    return [listLeft,top,listRight,top+height];
  }
  return [listLeft,listTop,listRight,Math.min(listBottom,listTop+height)];
}

// 0x4194d0 cListBox thumb positioning: maps scrollTop in [0..maxScroll] onto scrollBarArea [start..end].
export function nativeDropdownThumbTop(layout,scrollTop,maxScroll){
  const [,start,,end]=layout.scrollBarArea??[0,0,0,0];
  if(maxScroll>0&&end>start){
    return Math.trunc(start+(end-start)*Math.min(maxScroll,Math.max(0,scrollTop))/maxScroll);
  }
  return layout.scrollBar?.rect?.[1]??start;
}

export function attachNativeButtonFrames(button,frame,{cols,rows,width,height}){
  const view=button.ownerDocument.defaultView;
  const state=createNativeButtonState({enabled:!button.disabled});
  function paint(){
    const index=nativeButtonFrameIndex(state,cols,rows);
    const {x,y}=nativeButtonBackgroundPosition(index,width,height,cols);
    frame.style.backgroundPosition=`${x}px ${y}px`;
  }
  function update(input){
    nativeButtonUpdate(state,input);
    paint();
  }
  function release(mouseInside){
    view.removeEventListener('mouseup',mouseUp);
    view.removeEventListener('blur',cancelPress);
    update({mouseInside,mouseUp:true});
    if(mouseInside)update({mouseInside:true});
  }
  function cancelPress(){release(false);}
  function mouseUp(event){
    if(event.button!==0)return;
    const {left,top,right,bottom}=button.getBoundingClientRect();
    release(pointInNativeButtonRect([left,top,right,bottom],event.clientX,event.clientY));
  }
  button.addEventListener('mouseenter',()=>update({mouseInside:true,mouseDown:state.pressed===1}));
  button.addEventListener('mouseleave',()=>update({mouseInside:false,mouseDown:state.pressed===1}));
  button.addEventListener('mousedown',event=>{
    if(event.button!==0||!state.enabled)return;
    view.addEventListener('mouseup',mouseUp);
    view.addEventListener('blur',cancelPress);
    update({mouseInside:true,mouseDown:true});
  });
  // The browser focuses a clicked button between mousedown and mouseup; only show focus hover for keyboard focus.
  button.addEventListener('focus',()=>{if(!state.pressed&&button.matches?.(':focus-visible'))update({mouseInside:true});});
  button.addEventListener('blur',()=>{if(!state.pressed)update({mouseInside:false});});
  button.resetNativeHover=()=>{
    if(state.pressed)cancelPress();
    else update({mouseInside:false});
  };
  button.setDisabled=disabled=>{
    if(state.pressed)cancelPress();
    button.disabled=disabled;
    state.enabled=disabled?0:1;
    update({});
  };
  paint();
}

/**
 * Native inclusive rectangle mapping: (Left, Top) to (Right - 1, Bottom - 1)
 * from FUN_0040e100 lines:
 *   local_18 = *puVar1;
 *   local_14 = puVar1[1];
 *   local_10 = puVar1[2] + -1;
 *   local_c = puVar1[3] + -1;
 */
export function nativeButtonDrawRect(rect) {
  return {
    left: rect[0],
    top: rect[1],
    right: rect[2] - 1,
    bottom: rect[3] - 1,
    width: rect[2] - rect[0],
    height: rect[3] - rect[1],
  };
}
