/**
 * Native Player Info View (CUserInfoView)
 * Reconstructed from bots.exe disassembly and Bots/script/ui_userinfoview.sct:
 *
 * Wire Protocol:
 * - 0x50ce20: CLobby::RequestUserInfo - sends 17-byte command 0x2b41
 *             (clientNumber u16 LE + 15-byte CP949 target name)
 * - 0x42ba2f: Packet dispatcher maps opcode 0x2f27 to CLobby::ReplyUserInfo (0x50cfb0)
 * - 0x50cfb0: Validates success byte at offset 0x3e (62). If 1, constructs CUserInfoView
 *             and sets lobby state to 0xa (LOBBY_STATE_USER_INFO = 10).
 *             If != 1, invokes error dialog 0x404435 with error code at offset 0x3f (63).
 *
 * CUserInfoView:
 * - 0x53c8d0: CUserInfoView constructor copies exactly 79 (0x4f) bytes from packet payload
 *             into this + 0x1afa.
 * - 0x53cae0: CUserInfoView::Init loads texture data/ui/ui_723.tga and layout script/ui_userinfoview.sct.
 * - 0x53d270: CUserInfoView::Draw:
 *             - Background texture ui_723.tga at rect [251, 103, 547, 495] (296x392 px)
 *             - Close button from script/ui_userinfoview.sct: Closed [338, 424, 454, 468], texture ui_804.tga
 *             - 3D Character stage preview (head, body, legs, 8 accessories, transform item, skill pack)
 *             - Header label at (320, 350) in color 0xff0080ff (#0080ff):
 *               sprintf("Lv %d   %s", level, name) (format string at 0x9d2ebc)
 *             - Subtitle label at (320, 365) in color 0xff000000 (#000000):
 *               - If self: sprintf("EXP : %d/%d", exp, maxExp) (string 356)
 *               - If other:
 *                 - locationStatus == 0: "is in lobby." (string 357)
 *                 - roomNumber >= 1200: "in the Base room No.%d." (string 464, room - 1200)
 *                 - roomNumber >= 600: "in the Sector room No.%d." (string 354, room - 600)
 *                 - roomNumber < 600: "in the Match room No.%d." (string 355, room)
 * - 0x53d1c0: CUserInfoView::Update:
 *             - ESC key or Right Mouse Click sets close flag at this + 0x1af8 to 1
 *             - Clicking Closed button sets close flag at this + 0x1af8 to 1
 *
 * Level EXP:
 * - 0x424160: 110-element maxExp table lookup for levels 0..109
 */

import {
  encodeNativeNameBuffer,
  decodeNativeNameBuffer,
} from './native-name-validation.js';
import {
  createNativeButtonState,
  nativeButtonUpdate,
  nativeButtonFrameIndex,
  nativeButtonBackgroundPosition,
} from './native-ui-button.js';
import {previewParts} from './native-inventory-view.js';
import {equippedGear} from './sector-gear.js';
import {createUiText} from './ui-text.js';

export function userInfoPreviewOptions(info,selfEquipment=null){
  const equipment=selfEquipment??[
    ...Array.from({length:3},(_,slot)=>info.equipment?.[slot]??0),
    ...Array.from({length:8},(_,slot)=>info.accessories?.[slot]??0),
  ];
  return {equipment:previewParts(equipment,info.botType),gear:equippedGear(equipment)};
}

export const NATIVE_USER_INFO_WIRE = Object.freeze({
  REQUEST_COMMAND: 0x2b41,
  RESPONSE_COMMAND: 0x2f27,
  LEGACY_RESPONSE_COMMAND: 0x272b,
  REQUEST_PAYLOAD_SIZE: 15, // Native 0x50ce20 passes 0xf (15 bytes) character name
  LEGACY_REQUEST_PAYLOAD_SIZE: 17, // Staged / emulator framed clientNumber (u16) + name (15 bytes)
  RESPONSE_PAYLOAD_SIZE: 79,
  MIN_ERROR_PAYLOAD_SIZE: 64, // Status byte at offset 0x3e (62), errorCode at offset 0x3f (63)
});

export const NATIVE_USER_INFO_LAYOUT = Object.freeze({
  dialog: {
    // 0x53d270: SetRect(&rect, 0xfb, 0x67, 0x223, 0x1ef) -> (251, 103, 547, 495)
    rect: [251, 103, 547, 495],
    width: 296,
    height: 392,
    texture: 'data/ui/ui_723.tga',
    webAsset: '/assets/ui/ui_723.png',
  },
  closeButton: {
    // Bots/script/ui_userinfoview.sct:
    // Closed 338 424 454 468 338 424 1 4 data/ui/ui_804.tga
    rect: [338, 424, 454, 468],
    draw: [338, 424],
    width: 116,
    height: 44,
    pieces: [1, 4],
    texture: 'data/ui/ui_804.tga',
    webAsset: '/assets/ui/ui_804.png',
  },
  headerText: {
    // 0x53d4de: X=0x140 (320), Y=0x15e (350), color=0xff0080ff
    x: 320,
    y: 350,
    color: '#0080ff',
  },
  subtitleText: {
    // 0x53d550: X=0x140 (320), Y=0x16d (365), color=0xff000000
    x: 320,
    y: 365,
    color: '#000000',
  },
  previewStage: {
    // 3D character preview viewport within the dialog
    x: 271,
    y: 125,
    width: 256,
    height: 215,
  },
});

export const NATIVE_USER_INFO_STRINGS = Object.freeze({
  FORMAT_HEADER: '레벨 %d   %s', // 0x9d2ebc
  EXP: '경험치: %d/%d', // String ID 356 (0x164)
  IN_LOBBY: '로비에 있습니다.', // String ID 357 (0x165)
  IN_SECTOR_ROOM: '행성전 %d번 방에 있습니다.', // String ID 354 (0x162)
  IN_MATCH_ROOM: '대전 %d번 방에 있습니다.', // String ID 355 (0x163)
  IN_BASE_ROOM: '기지전 %d번 방에 있습니다.', // String ID 464 (0x1d0)
});

/**
 * 110-entry EXP display table from the 2008 Acclaim client routine FUN_00424160.
 */
export const NATIVE_EXP_TABLE = Object.freeze([
  0, 23, 68, 135, 225, 338, 473, 630, 810, 1013,
  1238, 1485, 1755, 2048, 2363, 2700, 3060, 3443, 3848, 4275,
  4725, 5198, 5693, 6210, 6750, 7313, 7898, 8505, 9135, 9788,
  10463, 11160, 11880, 12623, 13388, 14175, 14985, 15818, 16673, 17550,
  18450, 19373, 20318, 21285, 22275, 23288, 24323, 25380, 26460, 27563,
  28688, 29835, 31005, 32198, 33413, 34650, 35910, 37193, 38498, 39825,
  41175, 42548, 43943, 45360, 46800, 48263, 49748, 51255, 52785, 54338,
  55913, 57510, 59130, 60773, 62438, 64125, 65835, 67568, 69323, 71100,
  72900, 74723, 76568, 78435, 80325, 82238, 84173, 86130, 88110, 90113,
  92138, 94185, 96255, 98348, 100463, 102600, 104760, 106943, 109148, 111375,
  116676, 119613, 123192, 126231, 128932, 131970, 135347, 139736, 145138, 200000
]);

/**
 * Returns required maximum experience points for a given level according to 0x424160.
 */
export function getNativeMaxExp(level) {
  const lvl = Number.isFinite(level) ? Math.max(0, Math.floor(level)) : 0;
  if (lvl >= NATIVE_EXP_TABLE.length) {
    return NATIVE_EXP_TABLE[NATIVE_EXP_TABLE.length - 1];
  }
  return NATIVE_EXP_TABLE[lvl];
}

// BotClass.expToNext/addExp store progress within the current level.
export function getChannelExpToNext(level){
  const current=Math.max(1,Math.trunc(level)||1);
  return current>=125?0:100+current*current*20;
}

/**
 * Formats user info header string matching native sprintf("Lv %d   %s", level, name).
 */
export function formatUserInfoHeader(level, name) {
  const lvl = Number.isFinite(level) ? Math.floor(level) : 1;
  return `레벨 ${lvl}   ${name ?? ''}`;
}

/**
 * Formats user info subtitle string matching native 0x53d270 branch logic:
 * - If self: "EXP : %d/%d" (String ID 356)
 * - If other:
 *   - locationStatus == 0: "is in lobby." (String ID 357)
 *   - roomNumber >= 1200: "in the Base room No.%d." (String ID 464, room - 1200)
 *   - roomNumber >= 600: "in the Sector room No.%d." (String ID 354, room - 600)
 *   - roomNumber < 600: "in the Match room No.%d." (String ID 355, room)
 */
export function formatUserInfoSubtitle(info, { isSelf = false, maxExp = null } = {}) {
  if (isSelf) {
    const max = maxExp ?? getNativeMaxExp(info.level ?? 1);
    return `경험치: ${info.exp ?? 0}/${max}`;
  }
  const status = info.locationStatus ?? 0;
  if (status === 3) {
    return '오프라인 상태입니다.';
  }
  if (status === 0) {
    return '로비에 있습니다.';
  }
  const room = info.roomNumber ?? 0;
  if (room > 1200) {
    return `기지전 ${room - 1200}번 방에 있습니다.`;
  }
  if (room > 600) {
    return `행성전 ${room - 600}번 방에 있습니다.`;
  }
  return `대전 ${room}번 방에 있습니다.`;
}

/**
 * Encodes user info request packet payload for command 0x2b41 (0x50ce20).
 * - Native bots.exe 0x50ce20 passes 0xf (15 bytes) name buffer directly.
 * - Staged / emulator wire format supports 17 bytes (u16 LE clientNumber + 15 bytes name).
 */
export function encodeNativeUserInfoRequest(clientNumberOrName, targetName) {
  let clientNumber = null;
  let name = clientNumberOrName;
  if (typeof targetName === 'string') {
    clientNumber = clientNumberOrName;
    name = targetName;
  }
  if (typeof name !== 'string' || name.length < 1) {
    throw new TypeError('Invalid user info request name');
  }
  const nameBuf = encodeNativeNameBuffer(name, 15);
  if (clientNumber !== null && clientNumber !== undefined) {
    if (!Number.isInteger(clientNumber) || clientNumber < 0 || clientNumber > 65535) {
      throw new TypeError('Invalid client number');
    }
    const p = new Uint8Array(17);
    const view = new DataView(p.buffer);
    view.setUint16(0, clientNumber, true);
    p.set(nameBuf, 2);
    return p;
  }
  return nameBuf;
}

/**
 * Encodes 79-byte user info response packet payload for command 0x2f27 (0x50cfb0 / 0x53c8d0).
 */
export function encodeNativeUserInfoPayload(info = {}) {
  const p = new Uint8Array(79);
  const view = new DataView(p.buffer);

  view.setUint32(0, (info.exp ?? 0) >>> 0, true);
  view.setUint16(4, (info.level ?? 1) & 0xffff, true);
  view.setUint16(6, (info.roomNumber ?? 0) & 0xffff, true);

  // 3 starter/body parts (Head, Body, Legs)
  const equipment = Array.isArray(info.equipment) ? info.equipment : [];
  for (let i = 0; i < 3; i++) {
    view.setUint32(8 + i * 4, (equipment[i] ?? 0) >>> 0, true);
  }

  // 8 accessory slots
  const accessories = Array.isArray(info.accessories) ? info.accessories : [];
  for (let i = 0; i < 8; i++) {
    view.setUint32(20 + i * 4, (accessories[i] ?? 0) >>> 0, true);
  }

  view.setUint32(52, (info.transformItem ?? 0) >>> 0, true);
  view.setUint32(56, (info.skillPack ?? 0) >>> 0, true);
  p[60] = (info.locationStatus ?? 0) & 0xff;
  p[61] = (info.botType ?? 1) & 0xff;
  p[62] = (info.success ?? 1) & 0xff;
  p[63] = (info.errorCode ?? 0) & 0xff;

  const nameBuf = encodeNativeNameBuffer(info.name ?? '', 15);
  p.set(nameBuf, 64);
  return p;
}

/**
 * Decodes user info response packet payload (0x50cfb0 / 0x53c8d0).
 * Handles full 79-byte success payloads as well as 64-byte failure responses.
 */
export function decodeNativeUserInfoPayload(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length < 64) {
    throw new TypeError('Invalid user info buffer length');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const success = bytes[62];
  const errorCode = bytes[63];

  if (success !== 1 && bytes.length < 79) {
    return {
      exp: 0,
      level: 0,
      roomNumber: 0,
      equipment: [0, 0, 0],
      accessories: [0, 0, 0, 0, 0, 0, 0, 0],
      transformItem: 0,
      skillPack: 0,
      locationStatus: 0,
      botType: 1,
      success,
      errorCode,
      name: bytes.length >= 79 ? decodeNativeNameBuffer(bytes.subarray(64, 79)) : '',
    };
  }

  if (bytes.length < 79) {
    throw new TypeError('Invalid user info buffer length');
  }

  const exp = view.getUint32(0, true);
  const level = view.getUint16(4, true);
  const roomNumber = view.getUint16(6, true);

  const equipment = [
    view.getUint32(8, true),
    view.getUint32(12, true),
    view.getUint32(16, true),
  ];

  const accessories = [];
  for (let i = 0; i < 8; i++) {
    accessories.push(view.getUint32(20 + i * 4, true));
  }

  const transformItem = view.getUint32(52, true);
  const skillPack = view.getUint32(56, true);
  const locationStatus = bytes[60];
  const botType = bytes[61];
  const name = decodeNativeNameBuffer(bytes.subarray(64, 79));

  return {
    exp,
    level,
    roomNumber,
    equipment,
    accessories,
    transformItem,
    skillPack,
    locationStatus,
    botType,
    success,
    errorCode,
    name,
  };
}

/**
 * Renders the native user info view modal (CUserInfoView) into the DOM.
 */
export function renderNativeUserInfoDialog(parent, {
  info,
  isSelf = false,
  maxExp = getNativeMaxExp(info?.level ?? 1),
  onClose = () => {},
  previewMountCallback = null,
  assetUrlResolver,
} = {}) {
  const modal = document.createElement('div');
  modal.className = 'ui-modal native-userinfo-dialog';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', `캐릭터 정보 - ${info?.name ?? '알 수 없음'}`);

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
  dialogWindow.className = 'userinfo-window';
  const layout = NATIVE_USER_INFO_LAYOUT;
  const [dx, dy, dw, dh] = [
    layout.dialog.rect[0],
    layout.dialog.rect[1],
    layout.dialog.width,
    layout.dialog.height,
  ];

  const bgUrl = assetUrlResolver?.(layout.dialog.texture) ?? layout.dialog.webAsset;
  Object.assign(dialogWindow.style, {
    position: 'absolute',
    left: `${dx}px`,
    top: `${dy}px`,
    width: `${dw}px`,
    height: `${dh}px`,
    backgroundImage: `url("${bgUrl}")`,
    backgroundSize: '100% 100%',
    backgroundRepeat: 'no-repeat',
    pointerEvents: 'auto',
  });
  modal.append(dialogWindow);

  // 3D Character Preview stage mount
  const stageMount = document.createElement('div');
  stageMount.className = 'userinfo-stage-mount';
  const [sx, sy, sw, sh] = [
    layout.previewStage.x - dx,
    layout.previewStage.y - dy,
    layout.previewStage.width,
    layout.previewStage.height,
  ];
  Object.assign(stageMount.style, {
    position: 'absolute',
    left: `${sx}px`,
    top: `${sy}px`,
    width: `${sw}px`,
    height: `${sh}px`,
    overflow: 'hidden',
  });
  dialogWindow.append(stageMount);

  const [headerEl,subtitleEl]=[
    ['userinfo-header',layout.headerText,formatUserInfoHeader(info?.level??1,info?.name??'')],
    ['userinfo-subtitle',layout.subtitleText,formatUserInfoSubtitle(info,{isSelf,maxExp})]
  ].map(([className,field,value])=>{
    const label=createUiText({className,color:field.color});
    label.draw(value,field.x-dx,field.y-dy,dw-(field.x-dx)-14,15);
    dialogWindow.append(label.root);
    return label.root;
  });

  // Closed button (Bots/script/ui_userinfoview.sct)
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sprite userinfo-close-btn';
  closeBtn.setAttribute('aria-label', 'Close');
  const [bx, by, bw, bh] = [
    layout.closeButton.rect[0] - dx,
    layout.closeButton.rect[1] - dy,
    layout.closeButton.width,
    layout.closeButton.height,
  ];
  const btnUrl = assetUrlResolver?.(layout.closeButton.texture) ?? layout.closeButton.webAsset;
  const btnCols = layout.closeButton.pieces[0];
  const btnRows = layout.closeButton.pieces[1];

  const btnFrame = document.createElement('span');
  Object.assign(btnFrame.style, {
    pointerEvents: 'none',
    position: 'absolute',
    left: '0px',
    top: '0px',
    width: `${bw}px`,
    height: `${bh}px`,
    backgroundImage: `url("${btnUrl}")`,
    backgroundRepeat: 'no-repeat',
  });
  closeBtn.append(btnFrame);

  Object.assign(closeBtn.style, {
    position: 'absolute',
    left: `${bx}px`,
    top: `${by}px`,
    width: `${bw}px`,
    height: `${bh}px`,
    cursor: 'pointer',
    background: 'transparent',
    border: 'none',
    padding: '0',
  });

  const btnState = createNativeButtonState({ enabled: true, drawDisabled: true });
  function renderBtnFrame() {
    const idx = nativeButtonFrameIndex(btnState, btnCols, btnRows);
    if (idx < 0) {
      btnFrame.style.display = 'none';
      return;
    }
    btnFrame.style.display = '';
    // Single column of 4 rows: frame height is 45px (180/4)
    const frameHeight = 45;
    btnFrame.style.backgroundPosition = `0px -${idx * frameHeight}px`;
  }
  renderBtnFrame();

  closeBtn.addEventListener('mouseenter', () => {
    nativeButtonUpdate(btnState, { mouseInside: true, mouseDown: btnState.pressed === 1 });
    renderBtnFrame();
  });
  closeBtn.addEventListener('mouseleave', () => {
    nativeButtonUpdate(btnState, { mouseInside: false, mouseDown: btnState.pressed === 1 });
    renderBtnFrame();
  });
  closeBtn.addEventListener('mousedown', (e) => {
    if (e.button === 0 && btnState.enabled) {
      nativeButtonUpdate(btnState, { mouseInside: true, mouseDown: true });
      renderBtnFrame();
    }
  });

  let isClosed = false;
  function closeDialog() {
    if (isClosed) return;
    isClosed = true;
    window.removeEventListener('keydown', onKeyDown);
    if (modal.parentElement) {
      modal.remove();
    }
    onClose();
  }

  // Ensure external modal.remove() (e.g. from clear() or other navigation) also detaches window listener
  const originalRemove = modal.remove.bind(modal);
  modal.remove = () => {
    if (!isClosed) {
      isClosed = true;
      window.removeEventListener('keydown', onKeyDown);
      onClose();
    }
    originalRemove();
  };

  closeBtn.onclick = () => {
    closeDialog();
  };
  dialogWindow.append(closeBtn);

  // 0x53d1c0: Update checks ESC key or Right Mouse Click
  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDialog();
    }
  }
  window.addEventListener('keydown', onKeyDown);

  // Backdrop click dismiss
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeDialog();
    }
  });

  // Native 0x53d1c0 right click dismiss (anywhere on modal / dialog window)
  const onContextMenu = (e) => {
    e.preventDefault?.();
    closeDialog();
  };
  modal.addEventListener('contextmenu', onContextMenu);
  dialogWindow.addEventListener('contextmenu', onContextMenu);

  parent.append(modal);

  if (typeof previewMountCallback === 'function') {
    previewMountCallback(stageMount, info);
  }

  return {
    modal,
    dialogWindow,
    stageMount,
    headerEl,
    subtitleEl,
    closeBtn,
    close: closeDialog,
  };
}
