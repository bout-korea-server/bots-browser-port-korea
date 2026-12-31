import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  NATIVE_USER_INFO_WIRE,
  NATIVE_USER_INFO_LAYOUT,
  NATIVE_USER_INFO_STRINGS,
  NATIVE_EXP_TABLE,
  getNativeMaxExp,
  formatUserInfoHeader,
  formatUserInfoSubtitle,
  encodeNativeUserInfoRequest,
  encodeNativeUserInfoPayload,
  decodeNativeUserInfoPayload,
  renderNativeUserInfoDialog,
  userInfoPreviewOptions,
} from '../src/native-user-info.js';
import {
  userInfoRequest,
  encodeUserInfo,
  decodeUserInfo,
} from '../server/native-wire.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';

test('the self preview uses the equipped coin head and gear with the local EXP sheet',async()=>{
  const sessions=new ClientSessions(),game=new GameConnection();
  try{
    game.connected=true;
    game.character={name:'Pilot',type:1,level:7,exp:139,equipment:[1110100,1120200,1130300]};
    game.equipment={parts:{head:1110100,body:1120200,arm:1130300},gear:{wing:3040400},coin:{headCoin:7010500}};
    game.requestUserInfo=()=>assert.fail('the legacy response contains placeholder EXP for self');
    sessions.sessions.set('pilot',{token:'pilot',game});
    const {userInfo}=await sessions.userInfo('pilot','pilot');
    assert.equal(userInfo.level,7);
    assert.equal(userInfo.exp,139);
    assert.deepEqual(userInfoPreviewOptions(userInfo,game.equipment),{
      equipment:{head:'hs_050_head',body:'hs_020_body',arm:'hs_030_arm'},
      gear:[{slot:3,key:'wing',model:40,stem:'wing_040',file:'gear-wing_040.json'}],
    });
    const remote=userInfoPreviewOptions({...userInfo,accessories:[0,0,0,3040400]});
    assert.equal(remote.equipment.head,'hs_010_head');
    assert.equal(remote.gear[0].model,40);
  }finally{sessions.close();}
});

class MockElement {
  constructor(tag, attributes = {}) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.attributes = new Map();
    this.style = {};
    this.listeners = new Map();
    this.className = attributes.className ?? '';
    this.textContent = attributes.textContent ?? '';
    this.type = attributes.type ?? 'button';
    this.disabled = false;
    this.value = attributes.value ?? '';
    this.dataset = {};
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === 'string') continue;
      node.parentElement = this;
      this.children.push(node);
    }
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
    }
  }
  addEventListener(event, handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, []);
    this.listeners.get(event).push(handler);
  }
  removeEventListener(event, handler) {
    if (!this.listeners.has(event)) return;
    this.listeners.set(event, this.listeners.get(event).filter((h) => h !== handler));
  }
  dispatchEvent(event) {
    event.target ??= this;
    const list = this.listeners.get(event.type) ?? [];
    for (const handler of list) {
      handler(event);
    }
    if (!event.cancelBubble && this.parentElement) {
      this.parentElement.dispatchEvent(event);
    }
  }
  findByClass(className) {
    if (this.className?.includes(className)) return this;
    for (const child of this.children) {
      const found = child.findByClass?.(className);
      if (found) return found;
    }
    return null;
  }
}

test('native user info layout matches verified bots.exe disassembly and ui_userinfoview.sct', () => {
  // 0x53d270: SetRect(&rect, 0xfb, 0x67, 0x223, 0x1ef) -> (251, 103, 547, 495)
  assert.deepEqual(NATIVE_USER_INFO_LAYOUT.dialog.rect, [251, 103, 547, 495]);
  assert.equal(NATIVE_USER_INFO_LAYOUT.dialog.width, 296);
  assert.equal(NATIVE_USER_INFO_LAYOUT.dialog.height, 392);
  assert.equal(NATIVE_USER_INFO_LAYOUT.dialog.texture, 'data/ui/ui_723.tga');

  // Bots/script/ui_userinfoview.sct: Closed 338 424 454 468 338 424 1 4 data/ui/ui_804.tga
  assert.deepEqual(NATIVE_USER_INFO_LAYOUT.closeButton.rect, [338, 424, 454, 468]);
  assert.equal(NATIVE_USER_INFO_LAYOUT.closeButton.width, 116);
  assert.equal(NATIVE_USER_INFO_LAYOUT.closeButton.height, 44);
  assert.equal(NATIVE_USER_INFO_LAYOUT.closeButton.texture, 'data/ui/ui_804.tga');
  assert.deepEqual(NATIVE_USER_INFO_LAYOUT.closeButton.pieces, [1, 4]);

  // Labels: 0x53d4de at (320, 350) in color 0xff0080ff, 0x53d550 at (320, 365) in color 0xff000000
  assert.equal(NATIVE_USER_INFO_LAYOUT.headerText.x, 320);
  assert.equal(NATIVE_USER_INFO_LAYOUT.headerText.y, 350);
  assert.equal(NATIVE_USER_INFO_LAYOUT.headerText.color, '#0080ff');
  assert.equal(NATIVE_USER_INFO_LAYOUT.subtitleText.x, 320);
  assert.equal(NATIVE_USER_INFO_LAYOUT.subtitleText.y, 365);
  assert.equal(NATIVE_USER_INFO_LAYOUT.subtitleText.color, '#000000');
});

test('native wire commands and payload sizes match 0x50ce20 / 0x42ba2f / 0x53c8d0', () => {
  assert.equal(NATIVE_USER_INFO_WIRE.REQUEST_COMMAND, 0x2b41);
  assert.equal(NATIVE_USER_INFO_WIRE.RESPONSE_COMMAND, 0x2f27);
  assert.equal(NATIVE_USER_INFO_WIRE.LEGACY_RESPONSE_COMMAND, 0x272b);
  assert.equal(NATIVE_USER_INFO_WIRE.REQUEST_PAYLOAD_SIZE, 15);
  assert.equal(NATIVE_USER_INFO_WIRE.LEGACY_REQUEST_PAYLOAD_SIZE, 17);
  assert.equal(NATIVE_USER_INFO_WIRE.RESPONSE_PAYLOAD_SIZE, 79);
  assert.equal(NATIVE_USER_INFO_WIRE.MIN_ERROR_PAYLOAD_SIZE, 64);
});

test('encodeNativeUserInfoRequest serializes 15-byte native and 17-byte framed command 0x2b41 packet', () => {
  // 15-byte native 0x50ce20 payload (passes name buffer directly)
  const nativeReq = encodeNativeUserInfoRequest('TargetPlayer');
  assert.equal(nativeReq.length, 15);
  assert.equal(Buffer.from(nativeReq).toString('latin1').split('\0')[0], 'TargetPlayer');

  // DBCS Korean Hangul support in native 15-byte request
  const koreanReq = encodeNativeUserInfoRequest('홍길동');
  assert.equal(koreanReq.length, 15);

  // 17-byte framed payload (u16 clientNumber + 15 bytes name)
  const req = encodeNativeUserInfoRequest(0x0402, 'TargetPlayer');
  assert.equal(req.length, 17);
  const view = new DataView(req.buffer);
  assert.equal(view.getUint16(0, true), 0x0402);
  const nameSlice = Buffer.from(req.subarray(2));
  assert.equal(nameSlice.toString('latin1').split('\0')[0], 'TargetPlayer');

  // Rejects invalid client numbers and names
  assert.throws(() => encodeNativeUserInfoRequest(-1, 'ValidName'));
  assert.throws(() => encodeNativeUserInfoRequest(65536, 'ValidName'));
  assert.throws(() => encodeNativeUserInfoRequest('invalid', 'ValidName'));
  assert.throws(() => encodeNativeUserInfoRequest(1, ''));
  assert.throws(() => encodeNativeUserInfoRequest(''));
});

test('79-byte user info payload roundtrips all fields across exact native byte offsets', () => {
  const info = {
    exp: 98765,
    level: 42,
    roomNumber: 750,
    equipment: [1001, 1002, 1003],
    accessories: [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008],
    transformItem: 3001,
    skillPack: 4001,
    locationStatus: 1, // in room
    botType: 2, // Azonas
    success: 1,
    errorCode: 0,
    name: 'NeoPilot',
  };

  const bytes = encodeNativeUserInfoPayload(info);
  assert.equal(bytes.length, 79);

  // Directly verify byte offsets from 0x53c8d0 / 0x53d270:
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 98765); // offset 0: exp
  assert.equal(view.getUint16(4, true), 42);    // offset 4: level
  assert.equal(view.getUint16(6, true), 750);   // offset 6: roomNumber
  assert.equal(view.getUint32(8, true), 1001);  // offset 8: Head part
  assert.equal(view.getUint32(12, true), 1002); // offset 12: Body part
  assert.equal(view.getUint32(16, true), 1003); // offset 16: Legs part
  assert.equal(view.getUint32(20, true), 2001); // offset 20: Accessory 1
  assert.equal(view.getUint32(48, true), 2008); // offset 48: Accessory 8
  assert.equal(view.getUint32(52, true), 3001); // offset 52: transformItem
  assert.equal(view.getUint32(56, true), 4001); // offset 56: skillPack
  assert.equal(bytes[60], 1);                   // offset 60: locationStatus
  assert.equal(bytes[61], 2);                   // offset 61: botType
  assert.equal(bytes[62], 1);                   // offset 62: success flag (0x3e)
  assert.equal(bytes[63], 0);                   // offset 63: error code (0x3f)

  const decoded = decodeNativeUserInfoPayload(bytes);
  assert.equal(decoded.exp, 98765);
  assert.equal(decoded.level, 42);
  assert.equal(decoded.roomNumber, 750);
  assert.deepEqual(decoded.equipment, [1001, 1002, 1003]);
  assert.deepEqual(decoded.accessories, [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008]);
  assert.equal(decoded.transformItem, 3001);
  assert.equal(decoded.skillPack, 4001);
  assert.equal(decoded.locationStatus, 1);
  assert.equal(decoded.botType, 2);
  assert.equal(decoded.success, 1);
  assert.equal(decoded.errorCode, 0);
  assert.equal(decoded.name, 'NeoPilot');

  // Truncated buffer checks
  assert.throws(() => decodeNativeUserInfoPayload(new Uint8Array(63)));
  const truncatedSuccess = new Uint8Array(78);
  truncatedSuccess[62] = 1;
  assert.throws(() => decodeNativeUserInfoPayload(truncatedSuccess));

  // Truncated error packet (>= 64 bytes) parses failure state safely
  const errorPacket = new Uint8Array(64);
  errorPacket[62] = 0; // failure
  errorPacket[63] = 226; // 482 & 0xff
  const decodedError = decodeNativeUserInfoPayload(errorPacket);
  assert.equal(decodedError.success, 0);
  assert.equal(decodedError.errorCode, 226);

  // DBCS Korean name roundtrip in payload
  const koreanInfo = { ...info, name: '홍길동' };
  const koreanBytes = encodeNativeUserInfoPayload(koreanInfo);
  assert.equal(koreanBytes.length, 79);
  const decodedKorean = decodeNativeUserInfoPayload(koreanBytes);
  assert.equal(decodedKorean.name, '홍길동');
});

test('server native-wire userInfoRequest and encodeUserInfo/decodeUserInfo match', () => {
  // 15-byte native request
  const nativeReq = userInfoRequest('PlayerOne');
  assert.equal(nativeReq.length, 15);

  // 17-byte framed request
  const req = userInfoRequest(5, 'PlayerOne');
  assert.equal(req.length, 17);
  assert.equal(req.readUInt16LE(0), 5);

  const payload = encodeUserInfo({
    exp: 1234,
    level: 10,
    roomNumber: 0,
    botType: 3,
    success: 1,
    name: 'RamMaster',
  });
  assert.equal(payload.length, 79);
  const decoded = decodeUserInfo(payload);
  assert.equal(decoded.exp, 1234);
  assert.equal(decoded.level, 10);
  assert.equal(decoded.roomNumber, 0);
  assert.equal(decoded.botType, 3);
  assert.equal(decoded.name, 'RamMaster');

  // 64-byte failure packet decoding
  const failBuf = Buffer.alloc(64);
  failBuf[62] = 0;
  failBuf[63] = 482 & 0xff;
  const decodedFail = decodeUserInfo(failBuf);
  assert.equal(decodedFail.success, 0);
  assert.equal(decodedFail.errorCode, 482 & 0xff);
});

test('Acclaim EXP display table has 110 entries and uses 200000 at the fallback boundary', () => {
  assert.equal(NATIVE_EXP_TABLE.length, 110);
  assert.equal(NATIVE_EXP_TABLE[0], 0);
  assert.equal(NATIVE_EXP_TABLE[1], 23);
  assert.equal(NATIVE_EXP_TABLE[2], 68);
  assert.equal(NATIVE_EXP_TABLE[3], 135);
  assert.equal(NATIVE_EXP_TABLE[10], 1238);
  assert.equal(NATIVE_EXP_TABLE[50], 28688);
  assert.equal(NATIVE_EXP_TABLE[109], 200000);

  assert.equal(getNativeMaxExp(1), 23);
  assert.equal(getNativeMaxExp(2), 68);
  assert.equal(getNativeMaxExp(109), 200000);
  assert.equal(getNativeMaxExp(150), 200000); // clamped beyond 109 in the port
  assert.equal(getNativeMaxExp(0), 0);
  assert.equal(getNativeMaxExp(NaN), 0);
  assert.equal(getNativeMaxExp(undefined), 0);
  assert.equal(getNativeMaxExp(null), 0);
});

test('formatUserInfoHeader matches native format string 0x9d2ebc', () => {
  assert.equal(formatUserInfoHeader(1, 'Alpha'), 'Lv 1   Alpha');
  assert.equal(formatUserInfoHeader(42, 'HyperBot'), 'Lv 42   HyperBot');
  assert.equal(formatUserInfoHeader(undefined, null), 'Lv 1   ');
});

test('formatUserInfoSubtitle matches native branch logic for self and other players', () => {
  // Self: string ID 356 "EXP : %d/%d"
  assert.equal(
    formatUserInfoSubtitle({ exp: 15, level: 1 }, { isSelf: true }),
    'EXP : 15/23'
  );
  assert.equal(
    formatUserInfoSubtitle({ exp: 50, level: 2 }, { isSelf: true }),
    'EXP : 50/68'
  );
  assert.equal(
    formatUserInfoSubtitle({ exp: 50, level: 109 }, { isSelf: true }),
    'EXP : 50/200000'
  );

  // Other in lobby (locationStatus == 0): string ID 357
  assert.equal(
    formatUserInfoSubtitle({ locationStatus: 0, roomNumber: 0 }, { isSelf: false }),
    'is in lobby.'
  );

  // Other in Match room (< 600): string ID 355
  assert.equal(
    formatUserInfoSubtitle({ locationStatus: 1, roomNumber: 5 }, { isSelf: false }),
    'in the Match room No.5.'
  );

  // Other in Sector room (600..1200): string ID 354 (roomNumber - 600)
  assert.equal(
    formatUserInfoSubtitle({ locationStatus: 1, roomNumber: 605 }, { isSelf: false }),
    'in the Sector room No.5.'
  );

  // Other in Base room (> 1200): string ID 464 (roomNumber - 1200)
  assert.equal(
    formatUserInfoSubtitle({ locationStatus: 1, roomNumber: 1203 }, { isSelf: false }),
    'in the Base room No.3.'
  );
});

test('renderNativeUserInfoDialog creates DOM modal with native coordinates, controls, and event dismissal', () => {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;

  const winListeners = new Map();
  globalThis.window = {
    addEventListener: (event, handler) => {
      if (!winListeners.has(event)) winListeners.set(event, []);
      winListeners.get(event).push(handler);
    },
    removeEventListener: (event, handler) => {
      if (!winListeners.has(event)) return;
      winListeners.set(event, winListeners.get(event).filter((h) => h !== handler));
    },
    dispatchEvent: (event) => {
      const list = winListeners.get(event.type) ?? [];
      for (const h of list) h(event);
    },
  };

  globalThis.document = {
    createElement(tag) {
      return new MockElement(tag);
    },
  };

  try {
    const parent = new MockElement('div');
    let closed = false;
    let previewMount = null;
    let previewInfo = null;

    const dialog = renderNativeUserInfoDialog(parent, {
      info: {
        exp: 100,
        level: 5,
        roomNumber: 602,
        locationStatus: 1,
        botType: 1,
        name: 'PlayerTest',
      },
      isSelf: false,
      onClose: () => {
        closed = true;
      },
      previewMountCallback: (mount, info) => {
        previewMount = mount;
        previewInfo = info;
      },
    });

    assert.equal(parent.children.length, 1);
    const modal = parent.children[0];
    assert.equal(modal.className, 'ui-modal native-userinfo-dialog');
    assert.equal(modal.getAttribute('role'), 'dialog');
    assert.equal(modal.getAttribute('aria-label'), 'Player Info - PlayerTest');

    // Check window position
    const win = modal.children[0];
    assert.equal(win.style.left, '251px');
    assert.equal(win.style.top, '103px');
    assert.equal(win.style.width, '296px');
    assert.equal(win.style.height, '392px');
    assert.equal(win.style.backgroundImage, 'url("/assets/ui/ui_723.png")');

    // Header label
    const header = win.findByClass('userinfo-header');
    assert.equal(header.children[0].textContent, 'Lv 5   PlayerTest');
    assert.equal(header.style.left, `${320 - 251}px`);
    assert.equal(header.style.top, `${350 - 103}px`);
    assert.equal(header.style.color, '#0080ff');

    // Subtitle label
    const subtitle = win.findByClass('userinfo-subtitle');
    assert.equal(subtitle.children[0].textContent, 'in the Sector room No.2.');
    assert.equal(subtitle.style.left, `${320 - 251}px`);
    assert.equal(subtitle.style.top, `${365 - 103}px`);
    assert.equal(subtitle.style.color, '#000000');

    // Preview mount was handed to callback
    assert.equal(previewMount, win.findByClass('userinfo-stage-mount'));
    assert.equal(previewInfo.name, 'PlayerTest');

    // Close via close button
    const closeBtn = win.findByClass('userinfo-close-btn');
    assert.equal(closeBtn.style.left, `${338 - 251}px`);
    assert.equal(closeBtn.style.top, `${424 - 103}px`);
    assert.equal(closeBtn.style.width, '116px');
    assert.equal(closeBtn.style.height, '44px');
    assert.equal(closeBtn.children[0].style.backgroundImage, 'url("/assets/ui/ui_804.png")');

    for(const {webAsset} of [NATIVE_USER_INFO_LAYOUT.dialog,NATIVE_USER_INFO_LAYOUT.closeButton]){
      const png=fs.readFileSync(new URL('..'+webAsset,import.meta.url));
      assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    }

    closeBtn.onclick();
    assert.equal(closed, true);
    assert.equal(parent.children.length, 0);

    // Test ESC key dismissal
    closed = false;
    renderNativeUserInfoDialog(parent, {
      info: { name: 'EscTest', level: 1 },
      isSelf: true,
      onClose: () => {
        closed = true;
      },
    });
    assert.equal(parent.children.length, 1);
    assert.equal(parent.children[0].children[0].style.backgroundImage, 'url("/assets/ui/ui_723.png")');
    let prevented = false;
    globalThis.window.dispatchEvent({
      type: 'keydown',
      key: 'Escape',
      preventDefault: () => {
        prevented = true;
      },
    });
    assert.equal(prevented, true);
    assert.equal(closed, true);
    assert.equal(parent.children.length, 0);

    // Test Right-Click (contextmenu) dismissal
    closed = false;
    renderNativeUserInfoDialog(parent, {
      info: { name: 'RClickTest', level: 1 },
      onClose: () => {
        closed = true;
      },
    });
    assert.equal(parent.children.length, 1);
    const win2 = parent.children[0].children[0];
    let contextPrevented = false;
    win2.dispatchEvent({
      type: 'contextmenu',
      preventDefault: () => {
        contextPrevented = true;
      },
    });
    assert.equal(contextPrevented, true);
    assert.equal(closed, true);
    assert.equal(parent.children.length, 0);

    // Test Backdrop click dismissal
    closed = false;
    const bdDialog = renderNativeUserInfoDialog(parent, {
      info: { name: 'BackdropTest', level: 1 },
      onClose: () => {
        closed = true;
      },
    });
    assert.equal(parent.children.length, 1);
    bdDialog.modal.dispatchEvent({
      type: 'click',
      target: bdDialog.modal,
    });
    assert.equal(closed, true);
    assert.equal(parent.children.length, 0);

    // Test external modal.remove() cleanup
    closed = false;
    const extDialog = renderNativeUserInfoDialog(parent, {
      info: { name: 'ExtRemoveTest', level: 1 },
      onClose: () => {
        closed = true;
      },
    });
    assert.equal(parent.children.length, 1);
    extDialog.modal.remove();
    assert.equal(closed, true);
    assert.equal(parent.children.length, 0);
  } finally {
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
  }
});

test('ClientSessions.userInfo resolves target character across sessions, room, lobby and handles missing players', async () => {
  const sessions = new ClientSessions();
  try {
    const sessionA = {
      token: 'token-a',
      username: 'userA',
      touched: Date.now(),
      channels: [{ slot: 0 }],
      channelSlot: 0,
      game: {
        connected: false,
        character: {
          name: 'PilotAlpha',
          level: 15,
          type: 1,
          exp: 3500,
          equipment: [100, 200, 300],
          activeSkill: 50,
        },
        room: { number: 604, players: [{ name: 'RoomBuddy', level: 8, type: 2 }] },
        players: [{ name: 'LobbyGuy', type: 3 }],
      },
    };
    sessions.sessions.set('token-a', sessionA);

    const sessionB = {
      token: 'token-b',
      username: 'userB',
      touched: Date.now(),
      channels: [{ slot: 0 }],
      channelSlot: 0,
      game: {
        connected: false,
        character: {
          name: 'PilotBeta',
          level: 22,
          type: 2,
          exp: 15000,
          equipment: [110, 210, 310],
          activeSkill: 80,
        },
        room: null,
        sector: null,
      },
    };
    sessions.sessions.set('token-b', sessionB);

    // 1. Query self
    const selfRes = await sessions.userInfo('token-a', 'PilotAlpha');
    assert.equal(selfRes.userInfo.name, 'PilotAlpha');
    assert.equal(selfRes.userInfo.level, 15);
    assert.equal(selfRes.userInfo.exp, 3500);
    assert.equal(selfRes.userInfo.roomNumber, 604);
    assert.equal(selfRes.userInfo.locationStatus, 1); // in room
    assert.equal(selfRes.userInfo.success, 1);

    // 2. Query peer in another session
    const peerRes = await sessions.userInfo('token-a', 'PilotBeta');
    assert.equal(peerRes.userInfo.name, 'PilotBeta');
    assert.equal(peerRes.userInfo.level, 22);
    assert.equal(peerRes.userInfo.exp, 15000);
    assert.equal(peerRes.userInfo.locationStatus, 3);
    assert.equal(formatUserInfoSubtitle(peerRes.userInfo), 'is offline.');
    assert.equal(peerRes.userInfo.success, 1);

    // 3. Query room player
    const roomRes = await sessions.userInfo('token-a', 'RoomBuddy');
    assert.equal(roomRes.userInfo.name, 'RoomBuddy');
    assert.equal(roomRes.userInfo.level, 8);
    assert.equal(roomRes.userInfo.roomNumber, 604);
    assert.equal(roomRes.userInfo.locationStatus, 1);
    assert.equal(roomRes.userInfo.botType, 2);
    assert.equal(roomRes.userInfo.success, 1);

    // 4. A cached roster entry cannot confirm a player's current location.
    const lobbyRes = await sessions.userInfo('token-a', 'LobbyGuy');
    assert.equal(lobbyRes.userInfo.success, 0);

    // 5. Query non-existent player -> returns failure packet (success: 0, errorCode: 482)
    const missingRes = await sessions.userInfo('token-a', 'NonExistent');
    assert.equal(missingRes.userInfo.success, 0);
    assert.equal(missingRes.userInfo.errorCode, 482);

    // 6. Query invalid character name -> returns failure packet (success: 0, errorCode: 183)
    const invalidRes = await sessions.userInfo('token-a', 'Bad!Name');
    assert.equal(invalidRes.userInfo.success, 0);
    assert.equal(invalidRes.userInfo.errorCode, 183);

    // 7. Invalid token -> throws UNAUTHENTICATED
    await assert.rejects(sessions.userInfo('invalid-token', 'PilotAlpha'), {
      code: 'UNAUTHENTICATED',
    });
  } finally {
    sessions.close();
  }
});

test('the gateway displays live channel profile replies for lobby, room, match and offline presence', async () => {
  const sessions = new ClientSessions();
  try {
    let reply;
    sessions.sessions.set('presence', {
      token: 'presence', touched: Date.now(),
      game: {connected: true, players: [{name: 'Friend'}], requestUserInfo: async () => decodeUserInfo(reply)},
    });
    for (const [status, roomNumber, offline, subtitle] of [
      [0, 0, false, 'is in lobby.'],
      [1, 607, false, 'in the Sector room No.7.'],
      [1, 600, false, 'in the Match room No.600.'],
      [1, 1200, false, 'in the Sector room No.600.'],
      [2, 1209, false, 'in the Base room No.9.'],
      [0, 0, true, 'is offline.'],
    ]) {
      reply = encodeUserInfo({name: 'Friend', locationStatus: status, roomNumber, errorCode: offline ? 0xff : 0});
      const {userInfo} = await sessions.userInfo('presence', 'Friend');
      assert.equal(userInfo.locationStatus, offline ? 3 : status);
      assert.equal(userInfo.errorCode, 0);
      assert.equal(formatUserInfoSubtitle(userInfo), subtitle);
    }
  } finally {
    sessions.close();
  }
});
