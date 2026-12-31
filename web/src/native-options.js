import {koManifestText,koText} from './ko-text.js';
import {attachNativeEditCaret} from './native-edit.js';
import {attachNativeButtonFrames,nativeDropdownLayout,nativeDropdownMenuRect,nativeDropdownThumbTop} from './native-ui-button.js';
import {attachNativeListboxScrollbar,updateNativeListbox} from './native-lobby.js';
import {createUiText} from './ui-text.js';
import {MATCH_CHAT_MACRO_KEYS,MATCH_CHAT_MACRO_MAX_LENGTH} from './match-chat-macros.js';

/**
 * Native Options and Input Configuration
 * Reconstructed from bots.exe disassembly and Bots/script/ui_option.sct, dropdownlist.sct:
 *
 * Persistence & Registry:
 * - 0x422dc0: FUN_00422dc0 loads settings from HKEY_LOCAL_MACHINE\SOFTWARE\N-Log Soft\Bots
 * - 0x423ac0: FUN_00423ac0 saves settings to HKEY_LOCAL_MACHINE\SOFTWARE\N-Log Soft\Bots
 *
 * COption UI & Handlers:
 * - 0x51b380: COption constructor (vtable 0x9d1d40)
 * - 0x51b680: COption::Init - dialog layout, background (ui_260.tga), tab strips (ui_262.tga, 5 frames)
 * - 0x51c5f0 / 0x51c650: COption::Update - tab button dispatch (tabs 0..3: Sound, Graphic, Macro, Control)
 * - 0x51c6f0 / 0x51d2f0: Key remapping assignment & duplicate key conflict check (error 181)
 * - 0x51caf0: Sound tab volume calculation & DirectSound millibels conversion
 * - 0x51cf20 / 0x51cfff: Control tab Default button handler (resetting 8 keybindings)
 * - 0x51bdc0: Complete 68 DirectInput scan code (DIK) and label lookup table
 */

export const NATIVE_OPTIONS_REGISTRY_PATH = 'SOFTWARE\\N-Log Soft\\Bots';
export const LOCAL_STORAGE_OPTIONS_KEY = 'bots_options';

export const NATIVE_OPTION_TABS = Object.freeze({
  SOUND: 0,
  GRAPHIC: 1,
  MACRO: 2,
  CONTROL: 3,
  BLOCK: 4,
});

export const NATIVE_ERROR_STRINGS = Object.freeze({
  KEY_ALREADY_IN_USE: 'This key is already being used.  Please check and try again.', // String ID 181 (0xb5)
  BLOCK_LIST_FULL: 'You cannot add anymore BOTS to your Block List.  (Limit 20)', // String ID 479 (0x1df)
  BLOCK_ALREADY_LISTED: 'This BOT is already on the list! ', // String ID 481 (0x1e1)
});

export const NATIVE_BLOCK_LIST_MAX = 20;

/**
 * Extracts `[Sender]` prefix matching native FUN_0040c150 (`msg[0] == '['` -> up to `']'`).
 */
export function extractBracketSender(text) {
  if (typeof text !== 'string' || !text.startsWith('[')) return null;
  const closeIdx = text.indexOf(']');
  if (closeIdx <= 1) return null;
  const sender = text.slice(1, closeIdx).trim();
  return sender || null;
}

/**
 * DirectSound volume attenuation in millibels (hundredths of a decibel, -10000 to 0).
 * Native FUN_0051caf0 uses:
 * - Mute / Off: -10000 mB (-100 dB) -> linear gain 0.0
 * - BGM On: -1000 mB (-10 dB) -> linear gain 10^(-10/20) = 10^(-0.5) ~ 0.316227766
 * - FX Sound On: 0 mB (0 dB) -> linear gain 1.0 (100%)
 */
export const NATIVE_SOUND_MILLIBELS = Object.freeze({
  MUTE: -10000,
  BGM_ON: -1000,
  FX_ON: 0,
});

/**
 * Converts DirectSound millibels (-10000..0) to linear gain (0.0..1.0).
 */
export function millibelsToGain(mb) {
  if (mb <= -10000) return 0.0;
  return Math.pow(10, mb / 2000);
}

/**
 * Native default settings from registry read routine FUN_00422dc0 and COption::Init.
 */
export const NATIVE_DEFAULT_OPTIONS = Object.freeze({
  screenWidth: 800,
  screenHeight: 600,
  bgm: 1, // 0 = Off, 1 = On (DAT_00a94e80)
  fxSound: 1, // 0 = Off, 1 = On (DAT_00a94e84)
  muteOnBlur: 0, // 0 = Off, 1 = Mute when browser tab/window is unfocused
  graphicEffect: 0, // 0 = High, 1 = Low, 2 = None (DAT_00a94e8c)
  graphicTexture: 0, // 0 = Auto, 1 = High, 2 = Low (DAT_00a94e90)
  help: 1, // DAT_00a94e88
  useWindowsMode: 0, // DAT_00a7efd0
  debugTextActive: 0, // DAT_00a94ed0
  autoReady: 0, // DAT_00a94ed4
  isViewHelp: 0, // DAT_00a94f0c
  blockOption: 0, // 0 = Chat (section 21)
  blockedUsers: Object.freeze([]),
  macroF5: '준비 버튼을 눌러 주세요.', // String ID 453 (0x1c5)
  macroF6: '안녕하세요!',                           // String ID 454 (0x1c6)
  macroF7: "함께 싸워요!",                 // String ID 455 (0x1c7)
  macroF8: '도와주세요!',                  // String ID 456 (0x1c8)
  keys: Object.freeze({
    up: 200,    // 0xC8 = DIK_UP (ArrowUp)
    down: 208,  // 0xD0 = DIK_DOWN (ArrowDown)
    left: 203,  // 0xCB = DIK_LEFT (ArrowLeft)
    right: 205, // 0xCD = DIK_RIGHT (ArrowRight)
    attack: 47, // 0x2F = DIK_V (KeyV)
    jump: 46,   // 0x2E = DIK_C (KeyC)
    defend: 45, // 0x2D = DIK_X (KeyX)
    trans: 44,  // 0x2C = DIK_Z (KeyZ)
    skill1: 30, // 0x1E = DIK_A (KeyA)
    skill2: 31, // 0x1F = DIK_S (KeyS)
    skill3: 32, // 0x20 = DIK_D (KeyD)
  }),
});

/**
 * Exactly 68 DirectInput scan codes supported in COption key remapping dropdowns (0x51bdc0).
 */
export const NATIVE_DIK_TABLE = Object.freeze([
  { dik: 0x29, code: 'Backquote', label: '`' },
  { dik: 0x02, code: 'Digit1', label: '1' },
  { dik: 0x03, code: 'Digit2', label: '2' },
  { dik: 0x04, code: 'Digit3', label: '3' },
  { dik: 0x05, code: 'Digit4', label: '4' },
  { dik: 0x06, code: 'Digit5', label: '5' },
  { dik: 0x07, code: 'Digit6', label: '6' },
  { dik: 0x08, code: 'Digit7', label: '7' },
  { dik: 0x09, code: 'Digit8', label: '8' },
  { dik: 0x0a, code: 'Digit9', label: '9' },
  { dik: 0x0b, code: 'Digit0', label: '0' },
  { dik: 0x4a, code: 'Minus', label: '-' },
  { dik: 0x0d, code: 'Equal', label: '=' },
  { dik: 0x2b, code: 'Backslash', label: '\\' },
  { dik: 0x0e, code: 'Backspace', label: 'Back Space' },
  { dik: 0x0f, code: 'Tab', label: 'TAB' },
  { dik: 0x10, code: 'KeyQ', label: 'Q' },
  { dik: 0x11, code: 'KeyW', label: 'W' },
  { dik: 0x12, code: 'KeyE', label: 'E' },
  { dik: 0x13, code: 'KeyR', label: 'R' },
  { dik: 0x14, code: 'KeyT', label: 'T' },
  { dik: 0x15, code: 'KeyY', label: 'Y' },
  { dik: 0x16, code: 'KeyU', label: 'U' },
  { dik: 0x17, code: 'KeyI', label: 'I' },
  { dik: 0x18, code: 'KeyO', label: 'O' },
  { dik: 0x19, code: 'KeyP', label: 'P' },
  { dik: 0x1a, code: 'BracketLeft', label: '[' },
  { dik: 0x1b, code: 'BracketRight', label: ']' },
  { dik: 0x3a, code: 'CapsLock', label: 'Caps Lock' },
  { dik: 0x1e, code: 'KeyA', label: 'A' },
  { dik: 0x1f, code: 'KeyS', label: 'S' },
  { dik: 0x20, code: 'KeyD', label: 'D' },
  { dik: 0x21, code: 'KeyF', label: 'F' },
  { dik: 0x22, code: 'KeyG', label: 'G' },
  { dik: 0x23, code: 'KeyH', label: 'H' },
  { dik: 0x24, code: 'KeyJ', label: 'J' },
  { dik: 0x25, code: 'KeyK', label: 'K' },
  { dik: 0x26, code: 'KeyL', label: 'L' },
  { dik: 0x27, code: 'Semicolon', label: ';' },
  { dik: 0x28, code: 'Quote', label: '\'' },
  { dik: 0x1c, code: 'Enter', label: 'Enter' },
  { dik: 0x2a, code: 'ShiftLeft', label: 'L_Shift' },
  { dik: 0x2c, code: 'KeyZ', label: 'Z' },
  { dik: 0x2d, code: 'KeyX', label: 'X' },
  { dik: 0x2e, code: 'KeyC', label: 'C' },
  { dik: 0x2f, code: 'KeyV', label: 'V' },
  { dik: 0x30, code: 'KeyB', label: 'B' },
  { dik: 0x31, code: 'KeyN', label: 'N' },
  { dik: 0x32, code: 'KeyM', label: 'M' },
  { dik: 0x33, code: 'Comma', label: ',' },
  { dik: 0x53, code: 'Period', label: '.' },
  { dik: 0x35, code: 'Slash', label: '/' },
  { dik: 0x36, code: 'ShiftRight', label: 'R_Shift' },
  { dik: 0x1d, code: 'ControlLeft', label: 'L_Ctrl' },
  { dik: 0x38, code: 'AltLeft', label: 'L_Alt' },
  { dik: 0x39, code: 'Space', label: 'Space' },
  { dik: 0xb8, code: 'AltRight', label: 'R_Alt' },
  { dik: 0x9d, code: 'ControlRight', label: 'R_Ctrl' },
  { dik: 0xd2, code: 'Insert', label: 'Insert' },
  { dik: 0xd3, code: 'Delete', label: 'Delete' },
  { dik: 0xc7, code: 'Home', label: 'Home' },
  { dik: 0xcf, code: 'End', label: 'End' },
  { dik: 0xc9, code: 'PageUp', label: 'Page Up' },
  { dik: 0xd1, code: 'PageDown', label: 'Page Down' },
  { dik: 0xc8, code: 'ArrowUp', label: 'Up' },
  { dik: 0xd0, code: 'ArrowDown', label: 'Down' },
  { dik: 0xcb, code: 'ArrowLeft', label: 'Left' },
  { dik: 0xcd, code: 'ArrowRight', label: 'Right' },
]);

const DIK_BY_CODE = new Map(NATIVE_DIK_TABLE.map(entry => [entry.code, entry.dik]));
const CODE_BY_DIK = new Map(NATIVE_DIK_TABLE.map(entry => [entry.dik, entry.code]));
const LABEL_BY_DIK = new Map(NATIVE_DIK_TABLE.map(entry => [entry.dik, entry.label]));
const DIK_BY_LABEL = new Map(NATIVE_DIK_TABLE.map(entry => [entry.label, entry.dik]));

export function getDikByCode(code) {
  return DIK_BY_CODE.get(code) ?? null;
}

export function getCodeByDik(dik) {
  return CODE_BY_DIK.get(dik) ?? null;
}

export function getLabelByDik(dik) {
  return LABEL_BY_DIK.get(dik) ?? `Key(0x${dik.toString(16)})`;
}

export function getDikByLabel(label) {
  return DIK_BY_LABEL.get(label) ?? null;
}

/**
 * 8 remappable gameplay actions configured in COption dropdowns (controls 5..12).
 */
export const NATIVE_REMAPPABLE_ACTIONS = Object.freeze([
  'up',
  'down',
  'left',
  'right',
  'attack',
  'jump',
  'defend',
  'trans',
]);

/**
 * UI Layout Metrics from ui_option.sct, dropdownlist.sct, and COption::Init.
 */
export const NATIVE_OPTION_LAYOUT = Object.freeze({
  dialog: Object.freeze({
    rect: Object.freeze([124, 92, 675, 506]), // 552x416
    texture: 'data/ui/ui_260.tga',
    webAsset: '/assets/ui/ui_260.png',
  }),
  tabSheet: Object.freeze({
    rect: Object.freeze([172, 173, 622, 441]), // 450x268 active sheet matching ui_262.tga (450x1340 5-frame strip)
    texture: 'data/ui/ui_262.tga',
    webAsset: '/assets/ui/ui_262.png',
    frames: 5,
  }),
  tabs: Object.freeze({
    Sound: Object.freeze([173, 181, 262, 214]),
    Graphic: Object.freeze([263, 181, 352, 214]),
    Macro: Object.freeze([353, 181, 442, 214]),
    Control: Object.freeze([443, 181, 532, 214]),
    Block: Object.freeze([533, 181, 622, 214]),
  }),
  buttons: Object.freeze({
    Closed: Object.freeze({
      rect: Object.freeze([335, 388, 451, 432]),
      texture: 'data/ui/ui_804.tga',
      webAsset: '/assets/ui/ui_804.png',
      pieces: Object.freeze([1, 4]),
      frameSize: Object.freeze([120, 45]),
    }),
    Default: Object.freeze({
      rect: Object.freeze([497, 392, 572, 432]),
      texture: 'data/ui/ui_815.tga',
      webAsset: '/assets/ui/ui_815.png',
      pieces: Object.freeze([1, 4]),
      frameSize: Object.freeze([76, 41]),
    }),
    BlockAdd: Object.freeze({
      rect: Object.freeze([457, 265, 532, 305]),
      texture: 'data/ui/ui_btn_add.dds',
      webAsset: '/assets/ui/ui_btn_add.png',
      pieces: Object.freeze([1, 4]),
      frameSize: Object.freeze([76, 41]),
    }),
    BlockDelete: Object.freeze({
      rect: Object.freeze([457, 310, 532, 350]),
      texture: 'data/ui/ui_btn_delete.dds',
      webAsset: '/assets/ui/ui_btn_delete.png',
      pieces: Object.freeze([1, 4]),
      frameSize: Object.freeze([76, 41]),
    }),
  }),
  soundDropdowns: Object.freeze({
    bgm: Object.freeze({ rect: Object.freeze([308, 229, 370, 243]), section: 4 }),
    fx: Object.freeze({ rect: Object.freeze([308, 268, 370, 282]), section: 5 }),
  }),
  graphicDropdowns: Object.freeze({
    effect: Object.freeze({ rect: Object.freeze([313, 230, 377, 244]), section: 6 }),
    texture: Object.freeze({ rect: Object.freeze([313, 269, 377, 283]), section: 7 }),
  }),
  macroEditBoxes: Object.freeze({
    F5: Object.freeze([275, 266, 569, 280]),
    F6: Object.freeze([275, 299, 569, 313]),
    F7: Object.freeze([275, 332, 569, 346]),
    F8: Object.freeze([275, 365, 569, 379]),
  }),
  controlDropdowns: Object.freeze({
    up: Object.freeze({ rect: Object.freeze([275, 266, 354, 280]), section: 9, action: 'up' }),
    down: Object.freeze({ rect: Object.freeze([275, 298, 354, 312]), section: 10, action: 'down' }),
    left: Object.freeze({ rect: Object.freeze([275, 330, 354, 344]), section: 11, action: 'left' }),
    right: Object.freeze({ rect: Object.freeze([275, 363, 354, 377]), section: 12, action: 'right' }),
    attack: Object.freeze({ rect: Object.freeze([468, 266, 547, 280]), section: 13, action: 'attack' }),
    jump: Object.freeze({ rect: Object.freeze([468, 298, 547, 312]), section: 14, action: 'jump' }),
    defend: Object.freeze({ rect: Object.freeze([468, 330, 547, 344]), section: 15, action: 'defend' }),
    trans: Object.freeze({ rect: Object.freeze([468, 363, 547, 377]), section: 16, action: 'trans' }),
  }),
  blockDropdown: Object.freeze({
    rect: Object.freeze([200, 235, 320, 251]),
    section: 21,
    options: Object.freeze([
      'Chat',   // String ID 472
      'Gift',   // String ID 473
      'Memo',   // String ID 474
      'Trade',  // String ID 475
      'Friend', // String ID 476
      'Guild',  // String ID 477
    ]),
  }),
  blockListBox: Object.freeze({
    rect: Object.freeze([200, 255, 414, 380]),
    maxPage: 5,
    firstItem: Object.freeze([200, 280]),
    itemSize: Object.freeze([214, 15]),
    totalRect: Object.freeze([200, 280, 414, 355]),
    scrollBarArea: Object.freeze([419, 301, 435, 327]),
    scrollUp: Object.freeze([417, 280, 437, 300]),
    scrollDown: Object.freeze([417, 343, 437, 363]),
    scrollBar: Object.freeze([419, 301, 435, 317]),
  }),
});

function makeDropdownSpec(editValues, listValues, scrollButtons = null) {
  const zero = Object.freeze({ name: 'Zero', values: Object.freeze([0, 0, 0, 0]), raw: '0' });
  return Object.freeze([
    Object.freeze({ name: String(editValues[0]), values: Object.freeze(editValues), raw: `${editValues.join(' ')} data/ui/ui_002.tga` }),
    Object.freeze({ name: String(listValues[0]), values: Object.freeze(listValues), raw: listValues.join(' ') }),
    scrollButtons?.up
      ? Object.freeze({ name: 'ScrollUp', values: Object.freeze(scrollButtons.up), raw: `${scrollButtons.up.join(' ')} data/ui/ui_001.tga` })
      : zero,
    scrollButtons?.down
      ? Object.freeze({ name: 'ScrollDown', values: Object.freeze(scrollButtons.down), raw: `${scrollButtons.down.join(' ')} data/ui/ui_002.tga` })
      : zero,
    scrollButtons?.bar
      ? Object.freeze({ name: 'ScrollBar', values: Object.freeze(scrollButtons.bar), raw: `${scrollButtons.bar.join(' ')} data/ui/ui_003.tga` })
      : zero,
  ]);
}

/**
 * Exact Bots/script/dropdownlist.sct specs for COption sections 4..7, 9..16, and 21.
 */
export const NATIVE_OPTION_DROPDOWNS = Object.freeze({
  bgm: makeDropdownSpec([308, 229, 370, 243, 373, 228, 389, 244, 371, 226, 4, 1], [2, 308, 247, 0, 0, 0, 0, 63, 15, 5, 1]),
  fx: makeDropdownSpec([308, 268, 370, 282, 373, 267, 389, 283, 371, 265, 4, 1], [2, 308, 286, 0, 0, 0, 0, 63, 15, 5, 1]),
  effect: makeDropdownSpec([313, 230, 377, 244, 380, 229, 397, 245, 378, 227, 4, 1], [3, 313, 248, 0, 0, 0, 0, 65, 15, 5, 1]),
  texture: makeDropdownSpec([313, 269, 377, 283, 380, 268, 396, 284, 378, 266, 4, 1], [3, 313, 287, 0, 0, 0, 0, 65, 15, 5, 1]),
  up: makeDropdownSpec([275, 266, 354, 280, 357, 265, 373, 281, 355, 263, 4, 1], [5, 275, 284, 357, 305, 373, 321, 80, 15, 5, 1], {
    up: [357, 286, 373, 302, 355, 284, 4, 1], down: [357, 340, 373, 356, 355, 338, 4, 1], bar: [357, 322, 373, 338, 357, 322, 4, 1],
  }),
  down: makeDropdownSpec([275, 298, 354, 312, 357, 297, 373, 313, 355, 295, 4, 1], [5, 275, 316, 357, 335, 373, 353, 80, 15, 5, 1], {
    up: [357, 318, 373, 334, 355, 316, 4, 1], down: [357, 372, 373, 388, 355, 370, 4, 1], bar: [357, 354, 373, 370, 357, 354, 4, 1],
  }),
  left: makeDropdownSpec([275, 330, 354, 344, 357, 329, 373, 345, 355, 327, 4, 1], [5, 275, 348, 357, 369, 373, 385, 80, 15, 5, 1], {
    up: [357, 350, 373, 366, 355, 348, 4, 1], down: [357, 404, 373, 420, 355, 402, 4, 1], bar: [357, 386, 373, 402, 355, 386, 4, 1],
  }),
  right: makeDropdownSpec([275, 363, 354, 377, 357, 362, 373, 378, 353, 360, 4, 1], [5, 275, 381, 357, 402, 373, 418, 80, 15, 5, 1], {
    up: [357, 383, 373, 399, 355, 381, 4, 1], down: [357, 437, 373, 453, 355, 435, 4, 1], bar: [357, 419, 373, 435, 357, 419, 4, 1],
  }),
  attack: makeDropdownSpec([468, 266, 547, 280, 550, 265, 566, 281, 548, 263, 4, 1], [5, 468, 284, 550, 305, 566, 321, 80, 15, 5, 1], {
    up: [550, 286, 566, 302, 548, 284, 4, 1], down: [550, 340, 566, 356, 548, 338, 4, 1], bar: [550, 322, 566, 338, 548, 322, 4, 1],
  }),
  jump: makeDropdownSpec([468, 298, 547, 312, 550, 297, 566, 313, 548, 295, 4, 1], [5, 468, 316, 550, 335, 566, 353, 80, 15, 5, 1], {
    up: [550, 318, 566, 334, 548, 316, 4, 1], down: [550, 372, 566, 388, 548, 370, 4, 1], bar: [550, 354, 566, 370, 548, 354, 4, 1],
  }),
  defend: makeDropdownSpec([468, 330, 547, 344, 550, 329, 566, 345, 548, 327, 4, 1], [5, 468, 348, 550, 369, 566, 385, 80, 15, 5, 1], {
    up: [550, 350, 566, 366, 548, 348, 4, 1], down: [550, 404, 566, 420, 548, 402, 4, 1], bar: [550, 386, 566, 402, 548, 386, 4, 1],
  }),
  trans: makeDropdownSpec([468, 363, 547, 377, 550, 362, 566, 378, 548, 360, 4, 1], [5, 468, 381, 550, 402, 566, 418, 80, 15, 5, 1], {
    up: [550, 383, 566, 399, 548, 381, 4, 1], down: [550, 437, 566, 453, 548, 435, 4, 1], bar: [550, 419, 566, 435, 550, 419, 4, 1],
  }),
  block: makeDropdownSpec([200, 235, 320, 251, 303, 235, 319, 251, 301, 233, 4, 1], [6, 200, 255, 0, 0, 0, 0, 100, 15, 5, 1]),
});

/**
 * Native InputData Layout from Bots/script/ui_inputdata.sct and 0x4f4750.
 */
export const NATIVE_INPUTDATA_LAYOUT = Object.freeze({
  dialog: Object.freeze({
    rect: Object.freeze([186, 170, 614, 435]), // 428x265 centered on 800x600
    texture: 'data/ui/ui_060.tga',
    webAsset: '/assets/ui/ui_060.png',
  }),
  prompt: Object.freeze({
    rect: Object.freeze([225, 240, 585, 283]),
    text: 'Enter the BOT Name who will not be able to send messages to you.', // String ID 478
  }),
  label: Object.freeze({
    rect: Object.freeze([240, 306, 430, 320]),
    text: 'BOT Name :', // String ID 335
  }),
  editBox: Object.freeze({
    rect: Object.freeze([441, 306, 561, 320]),
    maxLength: 14,
  }),
  buttons: Object.freeze({
    Ok: Object.freeze({
      rect: Object.freeze([255, 363, 371, 407]),
      texture: 'data/ui/ui_801.tga',
      webAsset: '/assets/ui/ui_801.png',
      pieces: Object.freeze([1, 4]),
      frameSize: Object.freeze([120, 45]),
    }),
    Cancel: Object.freeze({
      rect: Object.freeze([420, 363, 536, 407]),
      texture: 'data/ui/ui_802.tga',
      webAsset: '/assets/ui/ui_802.png',
      pieces: Object.freeze([1, 4]),
      frameSize: Object.freeze([120, 45]),
    }),
  }),
});

/**
 * Validates key remapping assignment matching native FUN_0051c6f0 / FUN_0051d2f0.
 * Controls 5..12 cannot share the same key. Conflict triggers string ID 181.
 */
export function validateKeyAssignment(keys, targetAction, newDik) {
  for (const action of NATIVE_REMAPPABLE_ACTIONS) {
    if (action !== targetAction && keys[action] === newDik) {
      return {
        ok: false,
        conflictAction: action,
        error: NATIVE_ERROR_STRINGS.KEY_ALREADY_IN_USE,
        stringId: 181,
      };
    }
  }
  return { ok: true };
}

/**
 * Returns audio gain levels matching DirectSound millibels.
 */
export function getAudioGains(options) {
  return {
    bgm: options.bgm ? millibelsToGain(NATIVE_SOUND_MILLIBELS.BGM_ON) : millibelsToGain(NATIVE_SOUND_MILLIBELS.MUTE),
    fx: options.fxSound ? millibelsToGain(NATIVE_SOUND_MILLIBELS.FX_ON) : millibelsToGain(NATIVE_SOUND_MILLIBELS.MUTE),
  };
}

/**
 * Native Options Manager with storage persistence and key conflict resolution.
 */
export class NativeOptionsManager {
  constructor(storage = null) {
    this.storage = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
    this.settings = this.cloneDefaults();
    this.load();
  }

  cloneDefaults() {
    return {
      screenWidth: NATIVE_DEFAULT_OPTIONS.screenWidth,
      screenHeight: NATIVE_DEFAULT_OPTIONS.screenHeight,
      bgm: NATIVE_DEFAULT_OPTIONS.bgm,
      fxSound: NATIVE_DEFAULT_OPTIONS.fxSound,
      muteOnBlur: NATIVE_DEFAULT_OPTIONS.muteOnBlur,
      graphicEffect: NATIVE_DEFAULT_OPTIONS.graphicEffect,
      graphicTexture: NATIVE_DEFAULT_OPTIONS.graphicTexture,
      help: NATIVE_DEFAULT_OPTIONS.help,
      useWindowsMode: NATIVE_DEFAULT_OPTIONS.useWindowsMode,
      debugTextActive: NATIVE_DEFAULT_OPTIONS.debugTextActive,
      autoReady: NATIVE_DEFAULT_OPTIONS.autoReady,
      isViewHelp: NATIVE_DEFAULT_OPTIONS.isViewHelp,
      blockOption: NATIVE_DEFAULT_OPTIONS.blockOption,
      blockedUsers: [...NATIVE_DEFAULT_OPTIONS.blockedUsers],
      macroF5: NATIVE_DEFAULT_OPTIONS.macroF5,
      macroF6: NATIVE_DEFAULT_OPTIONS.macroF6,
      macroF7: NATIVE_DEFAULT_OPTIONS.macroF7,
      macroF8: NATIVE_DEFAULT_OPTIONS.macroF8,
      keys: { ...NATIVE_DEFAULT_OPTIONS.keys },
    };
  }

  load() {
    if (!this.storage) return this.settings;
    try {
      const raw = this.storage.getItem(LOCAL_STORAGE_OPTIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.settings = {
          ...this.cloneDefaults(),
          ...parsed,
          muteOnBlur: Number(parsed.muteOnBlur ?? NATIVE_DEFAULT_OPTIONS.muteOnBlur) ? 1 : 0,
          blockOption: Number(parsed.blockOption ?? NATIVE_DEFAULT_OPTIONS.blockOption),
          blockedUsers: Array.isArray(parsed.blockedUsers) ? [...parsed.blockedUsers] : [],
          keys: {
            ...NATIVE_DEFAULT_OPTIONS.keys,
            ...(parsed.keys ?? {}),
          },
        };
      }
    } catch {
      this.settings = this.cloneDefaults();
    }
    return this.settings;
  }

  save() {
    if (!this.storage) return;
    try {
      this.storage.setItem(LOCAL_STORAGE_OPTIONS_KEY, JSON.stringify(this.settings));
    } catch {}
  }

  resetDefaults() {
    this.settings = this.cloneDefaults();
    this.save();
    return this.settings;
  }

  addBlockedUserChecked(name) {
    const trimmed = String(name ?? '').trim();
    if (!trimmed) return { ok: false, code: 'empty', error: null };
    const lower = trimmed.toLowerCase();
    if (this.settings.blockedUsers.some(existing => String(existing).trim().toLowerCase() === lower)) {
      return { ok: false, code: 'duplicate', error: NATIVE_ERROR_STRINGS.BLOCK_ALREADY_LISTED };
    }
    if (this.settings.blockedUsers.length >= NATIVE_BLOCK_LIST_MAX) {
      return { ok: false, code: 'full', error: NATIVE_ERROR_STRINGS.BLOCK_LIST_FULL };
    }
    this.settings.blockedUsers.push(trimmed);
    this.save();
    return { ok: true, code: null, error: null };
  }

  addBlockedUser(name) {
    return this.addBlockedUserChecked(name).ok;
  }

  setBlockedUsers(users) {
    const next = [];
    const seen = new Set();
    if (Array.isArray(users)) {
      for (const entry of users) {
        const clean = String(entry ?? '').trim();
        if (!clean) continue;
        const lower = clean.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        next.push(clean);
        if (next.length >= NATIVE_BLOCK_LIST_MAX) break;
      }
    }
    this.settings.blockedUsers = next;
    this.save();
    return this.settings.blockedUsers;
  }

  isUserBlocked(name) {
    const trimmed = String(name ?? '').trim();
    if (!trimmed || !this.settings.blockedUsers.length) return false;
    const lower = trimmed.toLowerCase();
    return this.settings.blockedUsers.some(existing => String(existing).trim().toLowerCase() === lower);
  }

  /**
   * Matches native FUN_0040c220 (`IsBlockedUser`) called from Lobby (`0x40a670`),
   * Whisper (`0x40aee0`), Room (`0x521980`), and In-Match (`0x5b1100`) chat paths.
   */
  isMessageBlocked(entryOrText, { ownName = '' } = {}) {
    if (!this.settings.blockedUsers.length) return false;
    const isObj = entryOrText && typeof entryOrText === 'object';
    if (isObj && (entryOrText.color === 4 || entryOrText.color === 8 || entryOrText.color === 'item-award')) {
      return false;
    }
    const text = isObj ? String(entryOrText.text ?? '') : String(entryOrText ?? '');
    const sender = (isObj && typeof entryOrText.sender === 'string' && entryOrText.sender.trim())
      ? entryOrText.sender.trim()
      : extractBracketSender(text);
    if (!sender) return false;
    if (ownName && sender.toLowerCase() === String(ownName).trim().toLowerCase()) return false;
    return this.isUserBlocked(sender);
  }

  removeBlockedUser(index) {
    if (index >= 0 && index < this.settings.blockedUsers.length) {
      this.settings.blockedUsers.splice(index, 1);
      this.save();
      return true;
    }
    return false;
  }

  setBlockOption(option) {
    this.settings.blockOption = Number(option);
    this.save();
  }

  /**
   * Resets only keybindings to default matching native FUN_0051cf20 / FUN_0051cfff.
   */
  resetControlDefaults() {
    this.settings.keys = {
      ...this.settings.keys,
      up: NATIVE_DEFAULT_OPTIONS.keys.up,
      down: NATIVE_DEFAULT_OPTIONS.keys.down,
      left: NATIVE_DEFAULT_OPTIONS.keys.left,
      right: NATIVE_DEFAULT_OPTIONS.keys.right,
      attack: NATIVE_DEFAULT_OPTIONS.keys.attack,
      jump: NATIVE_DEFAULT_OPTIONS.keys.jump,
      defend: NATIVE_DEFAULT_OPTIONS.keys.defend,
      trans: NATIVE_DEFAULT_OPTIONS.keys.trans,
    };
    this.save();
    return this.settings.keys;
  }

  setKey(action, newDik) {
    if (!NATIVE_REMAPPABLE_ACTIONS.includes(action)) {
      throw new Error(`Unsupported remappable action: ${action}`);
    }
    const validation = validateKeyAssignment(this.settings.keys, action, newDik);
    if (!validation.ok) {
      return validation;
    }
    this.settings.keys[action] = newDik;
    this.save();
    return { ok: true };
  }

  getKeyBrowserCode(action) {
    const dik = this.settings.keys[action];
    return getCodeByDik(dik);
  }

  getKeyLabel(action) {
    const dik = this.settings.keys[action];
    return getLabelByDik(dik);
  }

  getKeybindings() {
    const bindings = {};
    for (const action of NATIVE_REMAPPABLE_ACTIONS) {
      bindings[action] = this.getKeyBrowserCode(action);
    }
    return bindings;
  }

  getActiveBrowserCodes() {
    return Array.from(new Set(NATIVE_REMAPPABLE_ACTIONS.map(action => this.getKeyBrowserCode(action)).filter(Boolean)));
  }

  getAudioGains() {
    return getAudioGains(this.settings);
  }
}

let globalOptionsManager = null;

export function getGlobalOptionsManager() {
  if (!globalOptionsManager) {
    globalOptionsManager = new NativeOptionsManager();
  }
  return globalOptionsManager;
}

/**
 * Creates DOM dialog for InputData modal (0x4f4750 / Bots/script/ui_inputdata.sct).
 */
export function renderNativeInputDataDialog(parent, { onConfirm = (name) => {}, onCancel = () => {} } = {}) {
  const modal = document.createElement('div');
  modal.className = 'ui-modal native-inputdata-dialog';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', 'Input Data');
  Object.assign(modal.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    width: '800px',
    height: '600px',
    zIndex: '200',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  });

  const dialogWindow = document.createElement('div');
  dialogWindow.className = 'inputdata-window';
  const layout = NATIVE_INPUTDATA_LAYOUT;
  const [dx, dy, dw, dh] = [
    layout.dialog.rect[0],
    layout.dialog.rect[1],
    layout.dialog.rect[2] - layout.dialog.rect[0],
    layout.dialog.rect[3] - layout.dialog.rect[1],
  ];
  Object.assign(dialogWindow.style, {
    position: 'absolute',
    left: `${dx}px`,
    top: `${dy}px`,
    width: `${dw}px`,
    height: `${dh}px`,
    backgroundImage: `url("${layout.dialog.webAsset}")`,
    backgroundSize: 'cover',
  });
  modal.append(dialogWindow);

  // Prompt text
  const promptEl = document.createElement('div');
  promptEl.className = 'inputdata-prompt';
  promptEl.textContent = layout.prompt.text;
  const [px, py, pw, ph] = [
    layout.prompt.rect[0] - dx,
    layout.prompt.rect[1] - dy,
    layout.prompt.rect[2] - layout.prompt.rect[0],
    layout.prompt.rect[3] - layout.prompt.rect[1],
  ];
  Object.assign(promptEl.style, {
    position: 'absolute',
    left: `${px}px`,
    top: `${py}px`,
    width: `${pw}px`,
    height: `${ph}px`,
    fontSize: 'var(--game-font-size, 12px)',
    color: '#000',
    display: 'flex',
    alignItems: 'center',
    textAlign: 'center',
    justifyContent: 'center',
  });
  dialogWindow.append(promptEl);

  // Label text: "BOT Name :"
  const labelEl = document.createElement('span');
  labelEl.className = 'inputdata-label';
  labelEl.textContent = layout.label.text;
  const [lx, ly, lw, lh] = [
    layout.label.rect[0] - dx,
    layout.label.rect[1] - dy,
    layout.label.rect[2] - layout.label.rect[0],
    layout.label.rect[3] - layout.label.rect[1],
  ];
  Object.assign(labelEl.style, {
    position: 'absolute',
    left: `${lx}px`,
    top: `${ly}px`,
    width: `${lw}px`,
    height: `${lh}px`,
    fontSize: 'var(--game-font-size, 12px)',
    color: '#000',
    textAlign: 'right',
    lineHeight: `${lh}px`,
  });
  dialogWindow.append(labelEl);

  // EditBox
  const editBox = document.createElement('input');
  editBox.type = 'text';
  editBox.className = 'inputdata-editbox';
  editBox.maxLength = layout.editBox.maxLength;
  editBox.setAttribute('aria-label', layout.label.text);
  const [ex, ey, ew, eh] = [
    layout.editBox.rect[0] - dx,
    layout.editBox.rect[1] - dy,
    layout.editBox.rect[2] - layout.editBox.rect[0],
    layout.editBox.rect[3] - layout.editBox.rect[1],
  ];
  Object.assign(editBox.style, {
    position: 'absolute',
    left: `${ex}px`,
    top: `${ey}px`,
    width: `${ew}px`,
    height: `${eh}px`,
    fontSize: '12px',
    backgroundColor: 'transparent',
    color: '#000',
    border: 'none',
    outline: 'none',
    padding: '0 2px',
    boxSizing: 'border-box',
  });
  dialogWindow.append(editBox);
  attachNativeEditCaret(editBox,dialogWindow);

  // Ok Button
  const okBtn = document.createElement('button');
  okBtn.type = 'button';
  okBtn.className = 'sprite inputdata-ok-btn';
  okBtn.setAttribute('aria-label', 'OK');
  const [ox, oy, ow, oh] = [
    layout.buttons.Ok.rect[0] - dx,
    layout.buttons.Ok.rect[1] - dy,
    layout.buttons.Ok.rect[2] - layout.buttons.Ok.rect[0],
    layout.buttons.Ok.rect[3] - layout.buttons.Ok.rect[1],
  ];
  Object.assign(okBtn.style, {
    position: 'absolute',
    left: `${ox}px`,
    top: `${oy}px`,
    width: `${ow}px`,
    height: `${oh}px`,
    cursor: 'pointer',
    backgroundImage: `url("${layout.buttons.Ok.webAsset}")`,
    backgroundPosition: '0px 0px',
    backgroundRepeat: 'no-repeat',
    border: 'none',
  });
  const { pieces: [okCols, okRows], frameSize: [okW, okH] } = layout.buttons.Ok;
  attachNativeButtonFrames(okBtn, okBtn, { cols: okCols, rows: okRows, width: okW, height: okH });
  const handleConfirm = () => {
    const val = editBox.value.trim();
    if (val) {
      modal.remove();
      onConfirm(val);
    }
  };
  okBtn.onclick = handleConfirm;
  editBox.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleConfirm();
    }
  };
  dialogWindow.append(okBtn);

  // Cancel Button
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'sprite inputdata-cancel-btn';
  cancelBtn.setAttribute('aria-label', 'Cancel');
  const [cx, cy, cw, ch] = [
    layout.buttons.Cancel.rect[0] - dx,
    layout.buttons.Cancel.rect[1] - dy,
    layout.buttons.Cancel.rect[2] - layout.buttons.Cancel.rect[0],
    layout.buttons.Cancel.rect[3] - layout.buttons.Cancel.rect[1],
  ];
  Object.assign(cancelBtn.style, {
    position: 'absolute',
    left: `${cx}px`,
    top: `${cy}px`,
    width: `${cw}px`,
    height: `${ch}px`,
    cursor: 'pointer',
    backgroundImage: `url("${layout.buttons.Cancel.webAsset}")`,
    backgroundPosition: '0px 0px',
    backgroundRepeat: 'no-repeat',
    border: 'none',
  });
  const { pieces: [canCols, canRows], frameSize: [canW, canH] } = layout.buttons.Cancel;
  attachNativeButtonFrames(cancelBtn, cancelBtn, { cols: canCols, rows: canRows, width: canW, height: canH });
  cancelBtn.onclick = () => {
    modal.remove();
    onCancel();
  };
  dialogWindow.append(cancelBtn);

  parent.append(modal);
  return {
    modal,
    close: () => {
      modal.remove();
      onCancel();
    },
  };
}

/**
 * Creates DOM dialog matching native COption layout.
 */
export function renderNativeOptionsDialog(parent, optionsManager, { onClose = () => {}, onAlert = (msg) => {}, onAudioChange = () => {}, onBlockChange = () => {}, onBlockAdd = null, onBlockDelete = null, playUiSound = () => {}, localizeText=koManifestText } = {}) {
  let activeTab = NATIVE_OPTION_TABS.SOUND;

  const modal = document.createElement('div');
  modal.className = 'ui-modal native-options-dialog';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', '설정');
  Object.assign(modal.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    width: '800px',
    height: '600px',
    zIndex: '100',
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  });

  const dialogWindow = document.createElement('div');
  dialogWindow.className = 'options-window';
  const [dx, dy, dw, dh] = [
    NATIVE_OPTION_LAYOUT.dialog.rect[0],
    NATIVE_OPTION_LAYOUT.dialog.rect[1],
    NATIVE_OPTION_LAYOUT.dialog.rect[2] - NATIVE_OPTION_LAYOUT.dialog.rect[0],
    NATIVE_OPTION_LAYOUT.dialog.rect[3] - NATIVE_OPTION_LAYOUT.dialog.rect[1],
  ];
  Object.assign(dialogWindow.style, {
    position: 'absolute',
    left: `${dx}px`,
    top: `${dy}px`,
    width: `${dw}px`,
    height: `${dh}px`,
    backgroundImage: `url("${NATIVE_OPTION_LAYOUT.dialog.webAsset}")`,
    backgroundSize: 'cover',
  });
  modal.append(dialogWindow);

  // Tab Strip / Sheet background
  const [sx, sy, sw, sh] = [
    NATIVE_OPTION_LAYOUT.tabSheet.rect[0] - dx,
    NATIVE_OPTION_LAYOUT.tabSheet.rect[1] - dy,
    NATIVE_OPTION_LAYOUT.tabSheet.rect[2] - NATIVE_OPTION_LAYOUT.tabSheet.rect[0],
    NATIVE_OPTION_LAYOUT.tabSheet.rect[3] - NATIVE_OPTION_LAYOUT.tabSheet.rect[1],
  ];
  const tabSheet = document.createElement('div');
  tabSheet.className = 'options-tab-sheet';
  Object.assign(tabSheet.style, {
    position: 'absolute',
    left: `${sx}px`,
    top: `${sy}px`,
    width: `${sw}px`,
    height: `${sh}px`,
    overflow: 'hidden',
    backgroundImage: `url("${NATIVE_OPTION_LAYOUT.tabSheet.webAsset}")`,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: `0px -${activeTab * sh}px`,
  });
  dialogWindow.append(tabSheet);

  // Active Tab Controls Layer
  const tabContent = document.createElement('div');
  tabContent.className = 'options-tab-content';
  Object.assign(tabContent.style, {
    position: 'absolute',
    left: '0px',
    top: '0px',
    width: '100%',
    height: '100%',
  });
  dialogWindow.append(tabContent);

  const toUiPng = (asset) => asset
    ? `/assets/ui/${String(asset).split('/').pop().replace(/\.(tga|dds)$/i, '.png')}`
    : '';
  const shiftRect = (rect) => rect ? [rect[0] - dx, rect[1] - dy, rect[2] - dx, rect[3] - dy] : null;
  const shiftPoint = (pt) => pt ? [pt[0] - dx, pt[1] - dy] : null;

  let closeActiveDropdown = null;
  const dismissActiveDropdown = () => {
    const closeFn = closeActiveDropdown;
    closeActiveDropdown = null;
    closeFn?.();
  };
  let activePopupRoot = null;
  modal.addEventListener('pointerdown', (event) => {
    if (activePopupRoot && !activePopupRoot.contains?.(event.target)) {
      dismissActiveDropdown();
    }
  });

  // Bottom Buttons: Closed & Default
  const closedBtn = document.createElement('button');
  closedBtn.type = 'button';
  closedBtn.className = 'sprite options-closed-btn';
  closedBtn.setAttribute('aria-label', '설정 닫기');
  const [cx, cy, cw, ch] = [
    NATIVE_OPTION_LAYOUT.buttons.Closed.rect[0] - dx,
    NATIVE_OPTION_LAYOUT.buttons.Closed.rect[1] - dy,
    NATIVE_OPTION_LAYOUT.buttons.Closed.rect[2] - NATIVE_OPTION_LAYOUT.buttons.Closed.rect[0],
    NATIVE_OPTION_LAYOUT.buttons.Closed.rect[3] - NATIVE_OPTION_LAYOUT.buttons.Closed.rect[1],
  ];
  Object.assign(closedBtn.style, {
    position: 'absolute',
    left: `${cx}px`,
    top: `${cy}px`,
    width: `${cw}px`,
    height: `${ch}px`,
    cursor: 'pointer',
    backgroundImage: `url("${NATIVE_OPTION_LAYOUT.buttons.Closed.webAsset}")`,
    backgroundPosition: '0px 0px',
    backgroundRepeat: 'no-repeat',
    border: 'none',
  });
  const {pieces:[closeCols,closeRows],frameSize:[closeWidth,closeHeight]}=NATIVE_OPTION_LAYOUT.buttons.Closed;
  attachNativeButtonFrames(closedBtn,closedBtn,{cols:closeCols,rows:closeRows,width:closeWidth,height:closeHeight});
  closedBtn.onclick = () => {
    dismissActiveDropdown();
    void playUiSound('SMALL_BUTTON_CLICK');
    optionsManager.save();
    modal.remove();
    onClose();
  };
  dialogWindow.append(closedBtn);

  const defaultBtn = document.createElement('button');
  defaultBtn.type = 'button';
  defaultBtn.className = 'sprite options-default-btn';
  defaultBtn.setAttribute('aria-label', '기본값 복원');
  const [dfx, dfy, dfw, dfh] = [
    NATIVE_OPTION_LAYOUT.buttons.Default.rect[0] - dx,
    NATIVE_OPTION_LAYOUT.buttons.Default.rect[1] - dy,
    NATIVE_OPTION_LAYOUT.buttons.Default.rect[2] - NATIVE_OPTION_LAYOUT.buttons.Default.rect[0],
    NATIVE_OPTION_LAYOUT.buttons.Default.rect[3] - NATIVE_OPTION_LAYOUT.buttons.Default.rect[1],
  ];
  Object.assign(defaultBtn.style, {
    position: 'absolute',
    left: `${dfx}px`,
    top: `${dfy}px`,
    width: `${dfw}px`,
    height: `${dfh}px`,
    cursor: 'pointer',
    backgroundImage: `url("${NATIVE_OPTION_LAYOUT.buttons.Default.webAsset}")`,
    backgroundPosition: '0px 0px',
    backgroundRepeat: 'no-repeat',
    border: 'none',
  });
  const { pieces: [defCols, defRows], frameSize: [defWidth, defHeight] } = NATIVE_OPTION_LAYOUT.buttons.Default;
  attachNativeButtonFrames(defaultBtn, defaultBtn, { cols: defCols, rows: defRows, width: defWidth, height: defHeight });
  defaultBtn.onclick = () => {
    if (activeTab === NATIVE_OPTION_TABS.CONTROL) {
      optionsManager.resetControlDefaults();
      renderActiveTab();
    } else {
      optionsManager.resetDefaults();
      renderActiveTab();
      onAudioChange();
    }
  };
  dialogWindow.append(defaultBtn);

  // Tab Buttons (Sound, Graphic, Macro, Control, Block)
  const tabNames = ['Sound', 'Graphic', 'Macro', 'Control', 'Block'];
  const tabButtons = [];
  tabNames.forEach((name, index) => {
    const rect = NATIVE_OPTION_LAYOUT.tabs[name];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `options-tab-btn options-tab-${name.toLowerCase()}`;
    btn.setAttribute('aria-label', `${['소리','그래픽','매크로','조작','차단'][index]} 탭`);
    btn.textContent=['소리','그래픽','매크로','조작','차단'][index];
    Object.assign(btn.style, {
      position: 'absolute',
      left: `${rect[0] - dx}px`,
      top: `${rect[1] - dy}px`,
      width: `${rect[2] - rect[0]}px`,
      height: `${rect[3] - rect[1]}px`,
      cursor: 'pointer',
      background: '#ded9cb', color:'#292522', font:'bold 12px var(--game-font)',
      border: '1px solid #8a8175',
    });
    btn.onclick = () => {
      activeTab = index;
      renderActiveTab();
    };
    dialogWindow.append(btn);
    tabButtons.push(btn);
  });

  function createNativeScrollButton(spec, callback, ariaLabel) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sprite options-scroll-btn';
    btn.setAttribute('aria-label', ariaLabel);
    const draw = spec.draw ?? spec.rect.slice(0, 2);
    const isThumb = String(spec.texture ?? '').includes('ui_003');
    const fw = isThumb ? 17 : 21;
    const fh = isThumb ? 17 : 21;
    Object.assign(btn.style, {
      position: 'absolute',
      left: `${draw[0]}px`,
      top: `${draw[1]}px`,
      width: `${fw}px`,
      height: `${fh}px`,
      cursor: 'pointer',
      backgroundImage: `url("${toUiPng(spec.texture)}")`,
      backgroundPosition: '0px 0px',
      backgroundRepeat: 'no-repeat',
      border: 'none',
      padding: '0',
      backgroundColor: 'transparent',
      pointerEvents: 'auto',
    });
    attachNativeButtonFrames(btn, btn, { cols: spec.pieces?.[0] ?? 4, rows: spec.pieces?.[1] ?? 1, width: fw, height: fh });
    btn.setDisabled = (disabled) => {
      btn.disabled = !!disabled;
      if (disabled) btn.style.backgroundPosition = `-${3 * fw}px 0px`;
      else btn.style.backgroundPosition = '0px 0px';
    };
    if (callback) {
      btn.onclick = (event) => {
        event?.stopPropagation?.();
        callback(event);
      };
    }
    return btn;
  }

  function createNativeOptionDropdown(rawSpec, choices, selectedValue, onChange, ariaLabel, extraClass = '') {
    const rawLayout = nativeDropdownLayout(rawSpec);
    const layout = {
      ...rawLayout,
      editRect: shiftRect(rawLayout.editRect),
      arrow: {
        ...rawLayout.arrow,
        rect: shiftRect(rawLayout.arrow.rect),
        draw: shiftPoint(rawLayout.arrow.draw),
      },
      listRect: shiftRect(rawLayout.listRect),
      scrollBarArea: rawLayout.scrollBar ? shiftRect(rawLayout.scrollBarArea) : [0, 0, 0, 0],
      scrollUp: rawLayout.scrollUp ? { ...rawLayout.scrollUp, rect: shiftRect(rawLayout.scrollUp.rect), draw: shiftPoint(rawLayout.scrollUp.draw) } : null,
      scrollDown: rawLayout.scrollDown ? { ...rawLayout.scrollDown, rect: shiftRect(rawLayout.scrollDown.rect), draw: shiftPoint(rawLayout.scrollDown.draw) } : null,
      scrollBar: rawLayout.scrollBar ? { ...rawLayout.scrollBar, rect: shiftRect(rawLayout.scrollBar.rect), draw: shiftPoint(rawLayout.scrollBar.draw) } : null,
    };

    const normalized = choices.map((entry, idx) => (
      typeof entry === 'object' && entry !== null
        ? { value: String(entry.value), label: String(entry.label) }
        : { value: String(idx), label: String(entry) }
    ));

    const wrap = document.createElement('div');
    wrap.className = ['options-dropdown', extraClass].filter(Boolean).join(' ');
    wrap.setAttribute('aria-label', ariaLabel);
    Object.assign(wrap.style, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
    });

    const [el, et, er, eb] = layout.editRect;
    const textMaxRight = layout.arrow?.rect ? Math.min(er, layout.arrow.rect[0]) : er;
    const field = document.createElement('button');
    field.type = 'button';
    field.className = 'options-dropdown-field';
    field.setAttribute('aria-label', ariaLabel);
    field.setAttribute('aria-haspopup', 'listbox');
    field.setAttribute('aria-expanded', 'false');
    Object.assign(field.style, {
      position: 'absolute',
      left: `${el}px`,
      top: `${et}px`,
      width: `${Math.max(16, textMaxRight - el)}px`,
      height: `${Math.max(12, eb - et)}px`,
      background: 'transparent',
      border: 'none',
      padding: '0 3px',
      color: '#000',
      fontSize: 'var(--game-font-size, 12px)',
      lineHeight: `${Math.max(12, eb - et)}px`,
      textAlign: 'left',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      cursor: 'pointer',
      pointerEvents: 'auto',
    });
    wrap.append(field);

    const arrowDraw = layout.arrow.draw ?? layout.arrow.rect.slice(0, 2);
    const arrowBtn = document.createElement('button');
    arrowBtn.type = 'button';
    arrowBtn.className = 'sprite options-dropdown-arrow';
    arrowBtn.setAttribute('aria-label', `${ariaLabel} list`);
    arrowBtn.setAttribute('aria-expanded', 'false');
    Object.assign(arrowBtn.style, {
      position: 'absolute',
      left: `${arrowDraw[0]}px`,
      top: `${arrowDraw[1]}px`,
      width: '21px',
      height: '21px',
      cursor: 'pointer',
      backgroundImage: `url("${toUiPng(layout.arrow.texture)}")`,
      backgroundPosition: '0px 0px',
      backgroundRepeat: 'no-repeat',
      backgroundColor: 'transparent',
      border: 'none',
      padding: '0',
      pointerEvents: 'auto',
    });
    attachNativeButtonFrames(arrowBtn, arrowBtn, {
      cols: layout.arrow.pieces?.[0] ?? 4,
      rows: layout.arrow.pieces?.[1] ?? 1,
      width: 21,
      height: 21,
    });
    wrap.append(arrowBtn);

    const popup = document.createElement('div');
    popup.className = 'options-dropdown-popup';
    popup.hidden = true;
    Object.assign(popup.style, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
      zIndex: '25',
    });

    const menuRect = nativeDropdownMenuRect(layout, normalized.length);
    const [ml, mt, mr, mb] = menuRect;
    const hasScroll = Boolean(layout.scrollUp && layout.scrollDown && layout.scrollBar && normalized.length > layout.maxPage);
    const menu = document.createElement('div');
    menu.className = 'options-dropdown-menu';
    menu.setAttribute('role', 'listbox');
    Object.assign(menu.style, {
      position: 'absolute',
      left: `${ml}px`,
      top: `${mt}px`,
      width: `${mr - ml}px`,
      height: `${mb - mt}px`,
      backgroundImage: 'url("/assets/ui/ui_017.png")',
      backgroundSize: '100% 100%',
      backgroundRepeat: 'no-repeat',
      overflowX: 'hidden',
      overflowY: hasScroll ? 'auto' : 'hidden',
      pointerEvents: 'auto',
      zIndex: '25',
    });

    let currentValue = String(selectedValue ?? normalized[0]?.value ?? '');
    const optionButtons = [];

    function syncSelectedUi() {
      const matched = normalized.find((c) => c.value === currentValue) ?? normalized[0];
      if (matched) {
        field.textContent = matched.label;
        field.dataset.value = matched.value;
      }
      optionButtons.forEach((btn) => {
        const isSel = btn.dataset.value === currentValue;
        btn.classList?.toggle?.('selected', isSel);
        btn.setAttribute('aria-selected', isSel ? 'true' : 'false');
      });
    }

    function closePopup() {
      popup.hidden = true;
      field.setAttribute('aria-expanded', 'false');
      arrowBtn.setAttribute('aria-expanded', 'false');
      if (activePopupRoot === wrap) activePopupRoot = null;
      if (closeActiveDropdown === closePopup) closeActiveDropdown = null;
    }

    let syncMenuScroll = () => {};
    if (hasScroll) {
      const totalHeight = normalized.length * layout.rowHeight;
      const visibleHeight = layout.maxPage * layout.rowHeight;
      const maxScroll = () => Math.max(0, Math.max(menu.scrollHeight || 0, totalHeight) - (menu.clientHeight || visibleHeight));
      const upBtn = createNativeScrollButton(layout.scrollUp, () => scrollBy(-layout.rowHeight), `Scroll ${ariaLabel} up`);
      const downBtn = createNativeScrollButton(layout.scrollDown, () => scrollBy(layout.rowHeight), `Scroll ${ariaLabel} down`);
      const thumbBtn = createNativeScrollButton(layout.scrollBar, null, `Scroll ${ariaLabel} position`);
      thumbBtn.classList?.add?.('native-dropdown-thumb');
      const [, sbStart, , sbEnd] = layout.scrollBarArea;
      syncMenuScroll = () => {
        const limit = maxScroll();
        const top = Math.min(limit, Math.max(0, menu.scrollTop || 0));
        thumbBtn.style.top = `${nativeDropdownThumbTop(layout, top, limit)}px`;
        upBtn.setDisabled(top <= 0);
        downBtn.setDisabled(top >= limit);
      };
      const scrollBy = (delta) => {
        const limit = maxScroll();
        menu.scrollTop = Math.min(limit, Math.max(0, (menu.scrollTop || 0) + delta));
        syncMenuScroll();
      };
      menu.addEventListener('scroll', syncMenuScroll);
      for (const ctrl of [menu, upBtn, downBtn, thumbBtn]) {
        ctrl.addEventListener('wheel', (event) => {
          if (!event.deltaY) return;
          event.preventDefault();
          scrollBy(Math.sign(event.deltaY) * layout.rowHeight);
        }, { passive: false });
      }
      let drag = null;
      thumbBtn.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !maxScroll()) return;
        drag = {
          id: event.pointerId,
          y: event.clientY,
          top: menu.scrollTop || 0,
          scale: (thumbBtn.getBoundingClientRect?.().height || 17) / (thumbBtn.offsetHeight || 17),
        };
        thumbBtn.setPointerCapture?.(event.pointerId);
      });
      thumbBtn.addEventListener('pointermove', (event) => {
        if (drag?.id !== event.pointerId || !drag.scale || sbEnd <= sbStart) return;
        const limit = maxScroll();
        menu.scrollTop = Math.min(limit, Math.max(0, drag.top + (event.clientY - drag.y) * limit / ((sbEnd - sbStart) * drag.scale)));
        syncMenuScroll();
      });
      thumbBtn.addEventListener('lostpointercapture', () => { drag = null; });
      popup.append(upBtn, downBtn, thumbBtn);
    }

    normalized.forEach(({ value, label }) => {
      const opt = document.createElement('button');
      opt.type = 'button';
      opt.className = 'options-dropdown-item';
      opt.setAttribute('role', 'option');
      opt.dataset.value = value;
      opt.textContent = label;
      Object.assign(opt.style, {
        display: 'block',
        width: '100%',
        height: `${layout.rowHeight}px`,
        padding: `0 ${layout.textInset}px`,
        color: '#ffffff',
        backgroundColor: 'transparent',
        border: 'none',
        textAlign: 'left',
        fontSize: 'var(--game-font-size, 12px)',
        lineHeight: `${layout.rowHeight}px`,
        cursor: 'pointer',
      });
      opt.onclick = (event) => {
        event?.stopPropagation?.();
        currentValue = value;
        syncSelectedUi();
        closePopup();
        void playUiSound('SMALL_BUTTON_CLICK');
        wrap.onchange?.();
      };
      menu.append(opt);
      optionButtons.push(opt);
    });

    popup.append(menu);
    wrap.append(popup);

    function openPopup() {
      dismissActiveDropdown();
      popup.hidden = false;
      field.setAttribute('aria-expanded', 'true');
      arrowBtn.setAttribute('aria-expanded', 'true');
      activePopupRoot = wrap;
      closeActiveDropdown = closePopup;
      if (hasScroll) {
        const idx = Math.max(0, normalized.findIndex((c) => c.value === currentValue));
        const limit = Math.max(0, normalized.length * layout.rowHeight - layout.maxPage * layout.rowHeight);
        menu.scrollTop = Math.min(limit, Math.max(0, (idx - Math.floor(layout.maxPage / 2)) * layout.rowHeight));
        syncMenuScroll();
      }
    }

    const togglePopup = (event) => {
      event?.stopPropagation?.();
      void playUiSound('SMALL_BUTTON_CLICK');
      if (popup.hidden) openPopup();
      else closePopup();
    };
    field.onclick = togglePopup;
    arrowBtn.onclick = togglePopup;

    Object.defineProperty(wrap, 'value', {
      get: () => currentValue,
      set: (next) => {
        currentValue = String(next);
        syncSelectedUi();
      },
      enumerable: true,
    });
    Object.defineProperty(wrap, 'options', {
      get: () => optionButtons,
      enumerable: true,
    });
    wrap.onchange = () => onChange(currentValue);
    syncSelectedUi();
    return wrap;
  }

  function renderActiveTab() {
    dismissActiveDropdown();
    tabSheet.style.backgroundPosition = `0px -${activeTab * sh}px`;
    tabContent.replaceChildren();
    // Default button is only enabled/drawn natively in the Control tab (0x51c800 / 0x51cf20)
    defaultBtn.style.display = activeTab === NATIVE_OPTION_TABS.CONTROL ? 'block' : 'none';

    if (activeTab === NATIVE_OPTION_TABS.SOUND) {
      // BGM dropdown
      const bgmSelect = createNativeOptionDropdown(
        NATIVE_OPTION_DROPDOWNS.bgm,
        ['끄기', '켜기'],
        optionsManager.settings.bgm,
        (val) => {
          optionsManager.settings.bgm = Number(val);
          optionsManager.save();
          onAudioChange();
        },
        '배경 음악',
        'options-dropdown-bgm'
      );
      tabContent.append(bgmSelect);

      // FX dropdown
      const fxSelect = createNativeOptionDropdown(
        NATIVE_OPTION_DROPDOWNS.fx,
        ['끄기', '켜기'],
        optionsManager.settings.fxSound,
        (val) => {
          optionsManager.settings.fxSound = Number(val);
          optionsManager.save();
          onAudioChange();
        },
        '효과음',
        'options-dropdown-fx'
      );
      tabContent.append(fxSelect);
    } else if (activeTab === NATIVE_OPTION_TABS.GRAPHIC) {
      // Effect dropdown: High (0), Low (1), None (2)
      const effSelect = createNativeOptionDropdown(
        NATIVE_OPTION_DROPDOWNS.effect,
        ['높음', '낮음', '없음'],
        optionsManager.settings.graphicEffect,
        (val) => {
          optionsManager.settings.graphicEffect = Number(val);
          optionsManager.save();
        },
        '그래픽 효과',
        'options-dropdown-effect'
      );
      tabContent.append(effSelect);

      // Texture dropdown: Automatic (0), High (1), Low (2)
      const texSelect = createNativeOptionDropdown(
        NATIVE_OPTION_DROPDOWNS.texture,
        ['자동', '높음', '낮음'],
        optionsManager.settings.graphicTexture,
        (val) => {
          optionsManager.settings.graphicTexture = Number(val);
          optionsManager.save();
        },
        '텍스처 품질',
        'options-dropdown-texture'
      );
      tabContent.append(texSelect);
    } else if (activeTab === NATIVE_OPTION_TABS.MACRO) {
      // Macro editboxes F5..F8 (transparent over ui_262.png beveled boxes)
      MATCH_CHAT_MACRO_KEYS.forEach((key) => {
        const rect = NATIVE_OPTION_LAYOUT.macroEditBoxes[key];
        const prop = `macro${key}`;
        const input = document.createElement('input');
        input.type = 'text';
        input.className = `options-macro-input options-macro-${key.toLowerCase()}`;
        input.maxLength = MATCH_CHAT_MACRO_MAX_LENGTH;
        input.value = optionsManager.settings[prop];
        input.setAttribute('aria-label', `매크로 ${key}`);
        Object.assign(input.style, {
          position: 'absolute',
          left: `${rect[0] - dx}px`,
          top: `${rect[1] - dy}px`,
          width: `${rect[2] - rect[0]}px`,
          height: `${rect[3] - rect[1]}px`,
          border: 'none',
          outline: 'none',
          backgroundColor: 'transparent',
          color: '#000',
          fontSize: '11px',
          lineHeight: '14px',
          fontFamily: 'var(--game-font)',
          padding: '0 4px',
          boxSizing: 'border-box',
        });
        const persistMacro = () => {
          optionsManager.settings[prop] = input.value;
          optionsManager.save();
        };
        input.oninput = persistMacro;
        input.onchange = persistMacro;
        tabContent.append(input);
        attachNativeEditCaret(input,tabContent);
      });
    } else if (activeTab === NATIVE_OPTION_TABS.CONTROL) {
      // 8 Control key bitmap dropdowns
      const keyNames={'Up':'위','Down':'아래','Left':'왼쪽','Right':'오른쪽','Space':'스페이스','Enter':'엔터','Back Space':'백스페이스','Page Up':'페이지 위','Page Down':'페이지 아래'};
      const dikChoices = NATIVE_DIK_TABLE.map(({ dik, label }) => ({ value: String(dik), label:keyNames[label]??label }));
      for (const [action] of Object.entries(NATIVE_OPTION_LAYOUT.controlDropdowns)) {
        const currentDik = optionsManager.settings.keys[action];
        const ddSpec = NATIVE_OPTION_DROPDOWNS[action];
        const select = createNativeOptionDropdown(
          ddSpec,
          dikChoices,
          currentDik,
          (val) => {
            const targetDik = Number(val);
            const result = optionsManager.setKey(action, targetDik);
            if (!result.ok) {
              onAlert(koText(result.error));
              select.value = String(optionsManager.settings.keys[action]);
            }
          },
          `Key for ${action}`,
          `options-key-select options-key-${action}`
        );
        tabContent.append(select);
      }
    } else if (activeTab === NATIVE_OPTION_TABS.BLOCK) {
      // Block Option dropdown (section 21)
      const blockSpec = NATIVE_OPTION_LAYOUT.blockDropdown;
      const blockSelect = createNativeOptionDropdown(
        NATIVE_OPTION_DROPDOWNS.block,
        blockSpec.options.map((label,i)=>localizeText(472+i,label)),
        optionsManager.settings.blockOption,
        (val) => {
          optionsManager.setBlockOption(Number(val));
        },
        '차단 종류',
        'options-dropdown-block'
      );
      tabContent.append(blockSelect);

      // Blocked users ListBox (transparent rows over ui_262.png + native ui_001/002/003 scrollbar)
      const listSpec = NATIVE_OPTION_LAYOUT.blockListBox;
      const [ll, lt, lr, lb] = shiftRect(listSpec.totalRect);
      const listbox = document.createElement('div');
      listbox.id = 'options-block-listbox';
      listbox.className = 'options-block-listbox';
      listbox.setAttribute('role', 'listbox');
      listbox.setAttribute('aria-label', '차단한 캐릭터 목록');
      Object.assign(listbox.style, {
        position: 'absolute',
        left: `${ll}px`,
        top: `${lt}px`,
        width: `${lr - ll}px`,
        height: `${lb - lt}px`,
        fontSize: 'var(--game-font-size, 12px)',
        backgroundColor: 'transparent',
        color: '#000',
        border: 'none',
        overflowX: 'hidden',
        overflowY: 'auto',
      });
      let selectedBlockIndex = -1;
      const syncSelectedRow = () => {
        for (let i = 0; i < listbox.children.length; i++) {
          const row = listbox.children[i];
          const active = i === selectedBlockIndex;
          row.classList?.toggle?.('selected', active);
          row.setAttribute?.('aria-selected', active ? 'true' : 'false');
        }
      };
      Object.defineProperty(listbox, 'selectedIndex', {
        get: () => selectedBlockIndex,
        set: (idx) => {
          const next = Number(idx);
          selectedBlockIndex = Number.isInteger(next) && next >= 0 && next < optionsManager.settings.blockedUsers.length ? next : -1;
          syncSelectedRow();
        },
        enumerable: true,
      });

      const shiftedListLayout = {
        ...listSpec,
        itemSize: [...listSpec.itemSize],
        totalRect: shiftRect(listSpec.totalRect),
        scrollBarArea: shiftRect(listSpec.scrollBarArea),
        scrollUp: shiftRect(listSpec.scrollUp),
        scrollDown: shiftRect(listSpec.scrollDown),
        scrollBar: shiftRect(listSpec.scrollBar),
      };
      attachNativeListboxScrollbar(listbox, shiftedListLayout, (spec, callback, label) => {
        const btn = createNativeScrollButton(spec, callback, label);
        tabContent.append(btn);
        return btn;
      });
      const blockEntries = optionsManager.settings.blockedUsers.map((name, idx) => ({ name, idx }));
      updateNativeListbox(listbox, blockEntries, ({ name, idx }) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'options-block-row';
        row.setAttribute('role', 'option');
        row.dataset.index = String(idx);
        row.textContent = name;
        Object.assign(row.style, {
          display: 'block',
          width: `${listSpec.itemSize[0]}px`,
          height: `${listSpec.itemSize[1]}px`,
          padding: '0 4px',
          border: 'none',
          backgroundColor: 'transparent',
          color: '#000',
          fontSize: 'var(--game-font-size, 12px)',
          lineHeight: `${listSpec.itemSize[1]}px`,
          textAlign: 'left',
          cursor: 'pointer',
        });
        row.onclick = () => {
          selectedBlockIndex = idx;
          syncSelectedRow();
        };
        return row;
      });
      tabContent.append(listbox);

      // BlockAdd Button (0x51d850 -> ui_inputdata.sct)
      const addSpec = NATIVE_OPTION_LAYOUT.buttons.BlockAdd;
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'sprite options-block-add-btn';
      addBtn.setAttribute('aria-label', '차단 추가');
      Object.assign(addBtn.style, {
        position: 'absolute',
        left: `${addSpec.rect[0] - dx}px`,
        top: `${addSpec.rect[1] - dy}px`,
        width: `${addSpec.rect[2] - addSpec.rect[0]}px`,
        height: `${addSpec.rect[3] - addSpec.rect[1]}px`,
        cursor: 'pointer',
        backgroundImage: `url("${addSpec.webAsset}")`,
        backgroundPosition: '0px 0px',
        backgroundRepeat: 'no-repeat',
        border: 'none',
      });
      attachNativeButtonFrames(addBtn, addBtn, {
        cols: addSpec.pieces?.[0] ?? 1,
        rows: addSpec.pieces?.[1] ?? 4,
        width: addSpec.frameSize?.[0] ?? 76,
        height: addSpec.frameSize?.[1] ?? 41,
      });
      addBtn.onclick = () => {
        renderNativeInputDataDialog(modal, {
          onConfirm: (userName) => {
            if (typeof onBlockAdd === 'function') {
              Promise.resolve(onBlockAdd(userName)).then((result) => {
                if (result && result.ok === false) {
                  if (result.error) onAlert(koText(result.error));
                } else {
                  onBlockChange(optionsManager.settings.blockedUsers);
                }
                renderActiveTab();
              }).catch((err) => {
                onAlert(err?.message ?? NATIVE_ERROR_STRINGS.BLOCK_NOT_FOUND);
                renderActiveTab();
              });
              return;
            }
            const result = optionsManager.addBlockedUserChecked(userName);
            if (!result.ok && result.error) {
              onAlert(koText(result.error));
            } else if (result.ok) {
              onBlockChange(optionsManager.settings.blockedUsers);
            }
            renderActiveTab();
          },
        });
      };
      tabContent.append(addBtn);

      // BlockDelete Button (0x51dbb0)
      const delSpec = NATIVE_OPTION_LAYOUT.buttons.BlockDelete;
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'sprite options-block-delete-btn';
      delBtn.setAttribute('aria-label', '차단 해제');
      Object.assign(delBtn.style, {
        position: 'absolute',
        left: `${delSpec.rect[0] - dx}px`,
        top: `${delSpec.rect[1] - dy}px`,
        width: `${delSpec.rect[2] - delSpec.rect[0]}px`,
        height: `${delSpec.rect[3] - delSpec.rect[1]}px`,
        cursor: 'pointer',
        backgroundImage: `url("${delSpec.webAsset}")`,
        backgroundPosition: '0px 0px',
        backgroundRepeat: 'no-repeat',
        border: 'none',
      });
      attachNativeButtonFrames(delBtn, delBtn, {
        cols: delSpec.pieces?.[0] ?? 1,
        rows: delSpec.pieces?.[1] ?? 4,
        width: delSpec.frameSize?.[0] ?? 76,
        height: delSpec.frameSize?.[1] ?? 41,
      });
      delBtn.onclick = () => {
        const selectedIndex = listbox.selectedIndex;
        if (selectedIndex >= 0) {
          if (typeof onBlockDelete === 'function') {
            const targetName = optionsManager.settings.blockedUsers[selectedIndex];
            Promise.resolve(onBlockDelete(targetName, selectedIndex)).then((result) => {
              if (result && result.ok === false) {
                if (result.error) onAlert(koText(result.error));
              } else {
                onBlockChange(optionsManager.settings.blockedUsers);
              }
              renderActiveTab();
            }).catch((err) => {
              onAlert(err?.message ?? NATIVE_ERROR_STRINGS.BLOCK_DELETE_FAILED);
              renderActiveTab();
            });
            return;
          }
          if (optionsManager.removeBlockedUser(selectedIndex)) {
            onBlockChange(optionsManager.settings.blockedUsers);
          }
          renderActiveTab();
        }
      };
      tabContent.append(delBtn);
    }
  }

  renderActiveTab();
  parent.append(modal);
  return {
    modal,
    close: () => {
      dismissActiveDropdown();
      modal.remove();
      onClose();
    },
    setTab: (index) => {
      activeTab = index;
      renderActiveTab();
    },
  };
}
