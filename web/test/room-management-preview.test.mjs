import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ASSETS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/meshes');
import {
  clampRoomPage,
  roomList,
  createRoom,
  decodeCreateRoom,
  joinRoom,
  updateRoomSettings,
  decodeRoomJoinOrUpdate,
  encodeChatPacket,
  roomKick,
  roomSlotToggle
} from '../server/native-wire.mjs';
import {
  NATIVE_ROOM_ERROR_CODES,
  roomRejection,
  decodeRoomPlayer,
  decodeRoomState
} from '../server/room-state.mjs';
import {
  ROOM_PLAYER_CAMERA_SLOTS,
  NATIVE_ROOM_CARD_VIEWPORT,
  NATIVE_PREVIEW_SLOTS,
  createThreeCameraParams
} from '../src/native-preview-camera.js';
import { GameConnection, ClientSessions } from '../server/client-session.mjs';
import { RoomPreviewEmotes } from '../src/room-preview-emotes.js';
import { ShaderLib } from 'three';
import { previewMotionFrame } from '../src/client-model.js';
import { createPartFlashClock } from '../src/native-part-material.js';

test('part flash lasts through 1000 ms and rearms after 2000 ms',()=>{
  const flash=createPartFlashClock();
  assert.deepEqual([0,1000,1001,2000,2001,2002,3002,3003].map(flash),
    [true,true,false,false,false,true,false,false]);
  assert.equal(createPartFlashClock()(5000),true);
});

test('live room All chat animates only its sender, including repeated lines',()=>{
  const game=new GameConnection();
  const player={slot:2,name:'Pilot'};
  const other={slot:4,name:'Wingmate'};
  const room={number:601,players:[player,other]};
  const emotes=new RoomPreviewEmotes();
  const receive=(text,color)=>game.consume({commandId:0x271a,payload:encodeChatPacket(text,color)});
  receive('[Pilot] lol');
  assert.equal(game.messages.at(-1).roomChatSequence,undefined);
  game.room=room;
  receive('[Pilot] lol');
  emotes.update(room,game.snapshot().messages,100);
  assert.equal(emotes.forPlayer(player),null);

  receive('[Pilot] lol',5);
  receive('[Outside] lol');
  emotes.update(room,game.snapshot().messages,133);
  assert.equal(emotes.forPlayer(player),null);

  receive('[Pilot] lol');
  emotes.update(room,game.snapshot().messages,166);
  assert.deepEqual(emotes.forPlayer(player),{name:'Pilot',group:54,startedAt:166});
  assert.equal(emotes.forPlayer(other),null);
  emotes.update(room,game.snapshot().messages,199);
  assert.equal(emotes.forPlayer(player).startedAt,166);

  receive('[Pilot] lol');
  emotes.update({...room},game.snapshot().messages,232);
  assert.equal(emotes.forPlayer(player).startedAt,232);
  const replacement={slot:2,name:'NewPilot'};
  emotes.update({...room,players:[replacement,other]},game.snapshot().messages,265);
  assert.equal(emotes.forPlayer(player),null);
  assert.equal(emotes.forPlayer(replacement),null);

  emotes.update({...room,number:602},game.snapshot().messages,298);
  assert.equal(emotes.forPlayer(player),null);
  game.sector={phase:'playing'};
  receive('[Pilot] lol');
  assert.equal(game.messages.at(-1).roomChatSequence,undefined);
});

test('room preview samples an emote once at BON cadence, then resumes idle',()=>{
  const motion={groups:{0:{first:7,length:2},54:{first:10,length:3}}};
  const emote={group:54,startedAt:100};
  assert.equal(previewMotionFrame(motion,100,0,emote),10);
  assert.equal(previewMotionFrame(motion,133,0,emote),11);
  assert.equal(previewMotionFrame(motion,166,0,emote),12);
  assert.equal(previewMotionFrame(motion,199,0,emote),7);
  assert.equal(previewMotionFrame(motion,199,0,{...emote,group:55}),7);
});

test('room page clamping supports all ten groups of ten pages', () => {
  assert.equal(clampRoomPage(0), 0);
  assert.equal(clampRoomPage(5), 5);
  assert.equal(clampRoomPage(9), 9);
  assert.equal(clampRoomPage(-1), 0);
  assert.equal(clampRoomPage(-100), 0);
  assert.equal(clampRoomPage(10), 10);
  assert.equal(clampRoomPage(999), 99);
  assert.equal(clampRoomPage(4.8), 4);
  assert.equal(clampRoomPage(NaN), 0);
  assert.equal(clampRoomPage('invalid'), 0);
  assert.equal(clampRoomPage(undefined), 0);

  // roomList wire function enforces bounds
  assert.doesNotThrow(() => roomList(1, 0, 1, 'WebPilot'));
  assert.doesNotThrow(() => roomList(1, 9, 1, 'WebPilot'));
  assert.throws(() => roomList(1, -1, 1, 'WebPilot'), TypeError);
  assert.equal(roomList(1, 10, 1, 'WebPilot').readUInt16LE(2),10);
  assert.equal(roomList(1, 99, 1, 'WebPilot').readUInt16LE(2),99);
  assert.throws(() => roomList(1, 100, 1, 'WebPilot'), TypeError);
});

test('createRoom (0x2b09, 40 bytes) and decodeCreateRoom roundtrip accurately', () => {
  const packet = createRoom('TestSectorRoom', 'pass123', 2, 8);
  assert.equal(packet.length, 40);
  assert.equal(packet[38], 8); // capacity
  assert.equal(packet[39], 2); // rule (2 = Sector)

  const decoded = decodeCreateRoom(packet);
  assert.equal(decoded.name, 'TestSectorRoom');
  assert.equal(decoded.password, 'pass123');
  assert.equal(decoded.capacity, 8);
  assert.equal(decoded.rule, 2);

  // Validation bounds
  assert.throws(() => createRoom('abc', '', 0), TypeError); // < 4 chars
  assert.throws(() => createRoom('a'.repeat(27), '', 0), TypeError); // > 26 chars
  assert.throws(() => createRoom('ValidName', 'pass_toolong_123', 0), TypeError); // > 10 chars
  assert.throws(() => createRoom('ValidName', '', 99), TypeError); // invalid rule
  assert.throws(() => createRoom('ValidName', '', 0, 0), TypeError); // invalid capacity < 1
  assert.throws(() => createRoom('ValidName', '', 0, 9), TypeError); // invalid capacity > 8
  assert.throws(() => decodeCreateRoom(Buffer.alloc(39)), TypeError); // truncated
});

test('updateRoomSettings (0x2b06, 42 bytes) and decodeRoomJoinOrUpdate roundtrip accurately', () => {
  const packet = updateRoomSettings(601, 'HostUpdatedTitle', 'secret99', 0);
  assert.equal(packet.length, 42);
  assert.equal(packet.readUInt16LE(0), 601);
  assert.equal(packet[41], 0);

  const decoded = decodeRoomJoinOrUpdate(packet);
  assert.equal(decoded.number, 601);
  assert.equal(decoded.name, 'HostUpdatedTitle');
  assert.equal(decoded.password, 'secret99');
  assert.equal(decoded.flag, 0);

  // Validation bounds
  assert.throws(() => updateRoomSettings(0, 'ValidName', ''), TypeError); // number < 1
  assert.throws(() => updateRoomSettings(1801, 'ValidName', ''), TypeError); // number > 1800
  assert.throws(() => updateRoomSettings(1, 'bad', ''), TypeError); // name < 4
  assert.throws(() => decodeRoomJoinOrUpdate(Buffer.alloc(41)), TypeError); // truncated
});

test('NATIVE_ROOM_ERROR_CODES maps native string IDs and roomRejection formats errors', () => {
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x3e].id, 51);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x3e].message, 'Incorrect room password');
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x3b].id, 48);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x50].id, 74);
  assert.equal(NATIVE_ROOM_ERROR_CODES[0x3f].id, 132);
  assert.equal(NATIVE_ROOM_ERROR_CODES[150].id, 150);
  assert.equal(NATIVE_ROOM_ERROR_CODES[149].id, 149);
  assert.equal(NATIVE_ROOM_ERROR_CODES[154].id, 154);
  assert.equal(NATIVE_ROOM_ERROR_CODES[155].id, 155);
  assert.equal(NATIVE_ROOM_ERROR_CODES[211].id, 211);
  assert.equal(NATIVE_ROOM_ERROR_CODES[220].id, 220);
  assert.equal(NATIVE_ROOM_ERROR_CODES[227].id, 227);

  // roomRejection returns null on success (status = 1)
  const okPayload = Buffer.from([1, 0]);
  assert.equal(roomRejection(okPayload), null);

  // roomRejection creates ProtocolError with ROOM_REJECTED
  const errPayload3e = Buffer.from([0, 0x3e]);
  const err3e = roomRejection(errPayload3e);
  assert.equal(err3e.code, 'ROOM_REJECTED');
  assert.equal(err3e.message, 'Incorrect room password');

  const errPayload155 = Buffer.from([0, 155]);
  const err155 = roomRejection(errPayload155);
  assert.equal(err155.code, 'ROOM_REJECTED');
  assert.equal(err155.message, NATIVE_ROOM_ERROR_CODES[155].message);

  assert.throws(() => roomRejection(Buffer.from([0])), /Truncated room reply/);
});

test('GameConnection enforces room Max Level and map min level limits', async () => {
  const conn = new GameConnection();
  conn.ready = true;
  conn.character = { name: 'HighLevelBot', level: 25, type: 1 };
  conn.rooms = [
    { number: 1, name: 'BeginnerRoom', locked: false, rule: 0, capacity: 8, status: 1, level: 10, maxLevel: 10 },
    { number: 2, name: 'OpenRoom', locked: false, rule: 0, capacity: 8, status: 1, level: 0 },
    { number: 3, name: 'HighTierRoom', locked: false, rule: 0, capacity: 8, status: 1, level: 0, minLevel: 30 },
    { number: 4, name: 'LowHostRoom', locked: false, rule: 2, capacity: 8, status: 1, level: 7 }
  ];

  // Joining room with level > room.maxLevel is rejected with LEVEL_RESTRICTED (String ID 155)
  await assert.rejects(
    async () => await conn.joinRoom(1, ''),
    err => err.code === 'LEVEL_RESTRICTED' && err.message === NATIVE_ROOM_ERROR_CODES[155].message
  );

  // Joining a room whose Room Master's level (7) is lower than joiner's level (25) must NOT trigger LEVEL_RESTRICTED
  await assert.rejects(
    async () => await conn.joinRoom(4, ''),
    err => err.code !== 'LEVEL_RESTRICTED'
  );

  // Joining room with level < room.minLevel is rejected with LEVEL_RESTRICTED (String ID 149)
  await assert.rejects(
    async () => await conn.joinRoom(3, ''),
    err => err.code === 'LEVEL_RESTRICTED' && err.message === NATIVE_ROOM_ERROR_CODES[149].message
  );

  // Map level restriction check in selectMap
  conn.room = {
    number: 601,
    name: 'SectorRoom',
    rule: 2,
    map: 0,
    ownSlot: 0,
    players: [{ slot: 0, name: 'HighLevelBot', level: 2, host: true }]
  };
  conn.character.level = 2; // Below level 3 required for Training-Ring (wireId 1)

  await assert.rejects(
    async () => await conn.selectMap(1),
    err => err.code === 'LEVEL_RESTRICTED' && err.message.includes('level 3 or higher')
  );

  // startSector also verifies map requirement
  conn.room.map = 1;
  await assert.rejects(
    async () => await conn.startSector(),
    err => err.code === 'LEVEL_RESTRICTED'
  );
});

test('GameConnection host updateRoom and team toggle work as specified', async () => {
  const conn = new GameConnection();
  conn.room = {
    number: 101,
    name: 'OldRoomName',
    rule: 1, // Team Battle
    map: 1,
    ownSlot: 0,
    players: [{ slot: 0, name: 'HostBot', level: 15, host: true, position: 0x50 }]
  };
  conn.character = { name: 'HostBot', level: 15 };
  conn.clientNumber = 42;
  conn.connected = true;
  conn.ready = true;

  // Non-host cannot update settings
  conn.room.players[0].host = false;
  await assert.rejects(
    async () => await conn.updateRoom('NewTitle', 'newPass123'),
    err => err.code === 'NOT_HOST'
  );

  // Host can lock, change password, and unlock via 0x2b52 -> 0x2f38
  let lastCommand = null;
  conn.socket = {
    write: (data) => {
      lastCommand = data.readUInt16LE(0);
      process.nextTick(() => {
        if (lastCommand === 0x2b52) {
          const pw = data.subarray(29, 40).toString('latin1').split('\0')[0];
          const reply = Buffer.alloc(13);
          reply[0] = 1;
          reply.write(pw, 2, 'latin1');
          conn.emit('frame', { commandId: 0x2f38, payload: reply });
        } else if (lastCommand === 0x2b39) {
          conn.emit('frame', { commandId: 0x2f20, payload: Buffer.alloc(0) });
        }
      });
    }
  };
  conn.room.players[0].host = true;
  await conn.updateRoom('OldRoomName', 'newPass123', 1);
  assert.equal(conn.room.password, 'newPass123');
  assert.equal(conn.room.locked, true);
  await conn.updateRoom('OldRoomName', 'other456', 1);
  assert.equal(conn.room.password, 'other456');
  assert.equal(conn.room.locked, true);
  await conn.updateRoom('OldRoomName', '', 1);
  assert.equal(conn.room.password, '');
  assert.equal(conn.room.locked, false);

  // Team toggle in rule 1 toggles position between 0x50 and 0x51 for non-host
  conn.room.players[0].host = false;
  assert.equal(conn.room.players[0].position, 0x50);
  await conn.toggleTeam();
  assert.equal(conn.room.players[0].position, 0x51);
  await conn.toggleTeam();
  assert.equal(conn.room.players[0].position, 0x50);

  // Team toggle in Base Mode (rule 3) also toggles position and preserves host bit
  conn.room.rule = 3;
  conn.room.players[0].host = true;
  conn.room.players[0].position = 0x70;
  await conn.toggleTeam();
  assert.equal(conn.room.players[0].position, 0x71);
  await conn.toggleTeam();
  assert.equal(conn.room.players[0].position, 0x70);

  // Team toggle outside rule 1 and rule 3 is rejected
  conn.room.rule = 0; // Individual battle
  await assert.rejects(
    async () => await conn.toggleTeam(),
    err => err.code === 'INVALID_RULE'
  );
  conn.room.rule = 2; // Sector
  await assert.rejects(
    async () => await conn.toggleTeam(),
    err => err.code === 'INVALID_RULE'
  );
});

test('GameConnection enterLobby keeps double-digit pages and clamps outside 0–99', async () => {
  const conn = new GameConnection();
  conn.character = { name: 'TestLobbyBot' };
  conn.connected = true;
  conn.ready = true;
  let sentPage = null;
  conn.socket = {
    write: (data) => {
      // Frame layout: [command: 2B, length: 2B, clientNumber: 2B, page: 2B, ...]
      sentPage = data.readUInt16LE(6);
      process.nextTick(() => {
        conn.emit('frame', { commandId: 0x2eef, payload: Buffer.alloc(290) });
      });
    }
  };

  await conn.enterLobby(1, -5);
  assert.equal(conn.lobbyPage, 0);
  assert.equal(sentPage, 0);

  await conn.enterLobby(1, 15);
  assert.equal(conn.lobbyPage, 15);
  assert.equal(sentPage, 15);

  await conn.enterLobby(1, 100);
  assert.equal(conn.lobbyPage, 99);
  assert.equal(sentPage, 99);

  await conn.enterLobby(1, 4.7);
  assert.equal(conn.lobbyPage, 4);
  assert.equal(sentPage, 4);
});

test('ROOM_PLAYER_CAMERA_SLOTS maps all 8 room slots 0..7 to native slot 7 (132x112)', () => {
  for (let s = 0; s < 8; s++) {
    assert.equal(ROOM_PLAYER_CAMERA_SLOTS[s], 7);
  }
  assert.equal(NATIVE_ROOM_CARD_VIEWPORT.offsetX, 3);
  assert.equal(NATIVE_ROOM_CARD_VIEWPORT.offsetY, 3);
  assert.equal(NATIVE_ROOM_CARD_VIEWPORT.width, 132);
  assert.equal(NATIVE_ROOM_CARD_VIEWPORT.height, 112);
  assert.equal(NATIVE_ROOM_CARD_VIEWPORT.cameraSlot, 7);

  // Check each mapped camera slot in NATIVE_PREVIEW_SLOTS
  for (let slot = 0; slot < 6; slot++) {
    const camId = ROOM_PLAYER_CAMERA_SLOTS[slot];
    const spec = NATIVE_PREVIEW_SLOTS[camId];
    assert.ok(spec, `Preview slot ${camId} should exist`);
    assert.equal(spec.fov, 45.0);
    assert.equal(spec.near, 10.0);
    assert.equal(spec.far, 1000.0);
    assert.equal(spec.lighting, false);

    const threeParams = createThreeCameraParams(camId, 0);
    assert.equal(threeParams.fov, 45.0);
    assert.equal(threeParams.unlit, true);
    assert.ok(threeParams.width > 0);
    assert.ok(threeParams.height > 0);
  }

  // Selected/focused stage preview uses slot 8
  const slot8 = NATIVE_PREVIEW_SLOTS[8];
  assert.equal(slot8.name, 'ROOM_SELECTED_PREVIEW');
  assert.equal(slot8.width, 237);
  assert.equal(slot8.height, 258);
});

test('room puts the level under the focused preview and centers names on the small cards', () => {
  const client = fs.readFileSync(new URL('../src/client.js', import.meta.url), 'utf8');
  const room = client.slice(client.indexOf('function renderRoom()'), client.indexOf('function updateRoom()'));
  const cards = room.slice(0, room.indexOf("id:'room-focus-mount'"));
  assert.ok(cards.includes("className:'label room-slot-name',color:NATIVE_ROOM_SLOT_TEXT_OFFSETS.nameColor,align:'center'"));
  assert.ok(cards.includes('slotLabel.draw(player.name,x,nameY,right-x)'));
  assert.ok(cards.includes('NATIVE_ROOM_SLOT_TEXT_OFFSETS.guildY'));
  assert.ok(cards.includes('NATIVE_ROOM_SLOT_TEXT_OFFSETS.nameWithGuildY'));
  assert.ok(cards.includes('NATIVE_ROOM_CARD_VIEWPORT.width'));
  assert.ok(cards.includes('NATIVE_ROOM_CARD_VIEWPORT.height'));
  assert.ok(cards.includes("classList.add('room-slot-bg')"));
  assert.ok(cards.includes("classList.add('room-slot-frame')"));
  assert.doesNotMatch(cards, /player\.level/);
  const focusFn = client.slice(client.indexOf('function updateRoomFocusPreview('), client.indexOf('function renderRoom()'));
  assert.ok(focusFn.includes('roomPreview(mount,focused.type,width,height,null'));
  assert.ok(focusFn.includes('`Lv ${focusedLevel}  ${focused.name}`'));
  assert.match(focusFn,/const focused=room\.players\.find\(p=>p\.slot===selectedRoomSlot\)/);
  assert.doesNotMatch(focusFn,/\?\?me/);
  assert.match(focusFn,/mount\.replaceChildren\(\);\s*mount\.classList\.toggle\('has-preview',Boolean\(focused\)\)/);
  assert.ok(room.includes("request('room-kick',{slot:target})"));
  assert.ok(room.includes("request('room-slot-toggle',{slot:selectedRoomSlot})"));
  const css = fs.readFileSync(new URL('../src/client.css', import.meta.url), 'utf8');
  assert.match(css, /\.room-slot-name\{[^}]*text-align:center/);
  assert.match(css, /\.room-bot\.has-preview\{[^}]*pointer-events:auto/);
});

async function withMockPreviewEnv(fn) {
  let loseContextCalls = 0;
  const gl = new Proxy({
    VERSION: 7938, RGBA: 6408, UNSIGNED_BYTE: 5121, ACTIVE_UNIFORMS: 35718, ACTIVE_ATTRIBUTES: 35721, TRIANGLES: 4
  }, {
    get: (t, p) => {
      if (p in t) return t[p];
      if (p === 'getParameter') return (param) => param === 7938 ? 'WebGL 1.0' : 16;
      if (p === 'getShaderPrecisionFormat') return () => ({ rangeMin: 1, rangeMax: 1, precision: 24 });
      if (p === 'getExtension') return (ext) => ext === 'WEBGL_lose_context' ? { loseContext: () => { loseContextCalls++; } } : null;
      if (p === 'getProgramInfoLog' || p === 'getShaderInfoLog') return () => '';
      if (p === 'getProgramParameter') return (prog, pname) => pname === 35718 || pname === 35721 ? 0 : true;
      if (p === 'getShaderParameter') return () => true;
      return () => ({});
    }
  });

  const oldDoc = globalThis.document;
  const oldFetch = globalThis.fetch;
  const oldDpr = globalThis.devicePixelRatio;

  try {
    globalThis.document = {
      createElementNS: () => {
        let captured;
        return Object.assign(new EventTarget(),{
          style:{},getContext:()=>gl,remove(){},
          getBoundingClientRect(){return {width:this.width/2};},
          setPointerCapture(id){captured=id;},hasPointerCapture:()=>captured!==undefined,
          releasePointerCapture(){captured=undefined;},
        });
      }
    };
    globalThis.devicePixelRatio = 1;
    globalThis.fetch = async (url) => {
      const u = new URL(url, 'http://127.0.0.1');
      if (u.pathname === '/api/mesh') {
        const name = u.searchParams.get('name');
        const p = path.resolve(ASSETS_DIR, name);
        if (fs.existsSync(p)) return { ok: true, json: async () => JSON.parse(fs.readFileSync(p, 'utf8')) };
      }
      return { ok: false, status: 404 };
    };
    await fn({ getLoseContextCalls: () => loseContextCalls });
  } finally {
    globalThis.document = oldDoc;
    globalThis.fetch = oldFetch;
    globalThis.devicePixelRatio = oldDpr;
  }
}

test('showCharacter supports equipment part assembly, part filtering, and safe context cleanup without deleting mount', async () => {
  await withMockPreviewEnv(async ({ getLoseContextCalls }) => {
    const { showCharacter } = await import('../src/client-model.js');

    // 1. Full character preview (Hypersuit: 33 meshes total = 5 head + 10 body + 18 arm)
    const mountFull = {
      children: [],
      append(c) { this.children.push(c); },
      remove() { this.removed = true; }
    };
    const fullPreview = await showCharacter(mountFull, 'hs', { slot: 1 });
    assert.equal(fullPreview.object.children.length, 33);
    assert.equal(fullPreview.geometries.length, 33);
    const posed = fullPreview.object.children.find(mesh => mesh.userData.track);
    assert.ok(posed, 'idle preview binds BON tracks');
    assert.deepEqual(posed.matrix.elements, Array.from(posed.userData.track.subarray(0, 16)));
    const canvas=fullPreview.renderer.domElement;
    const pointer=(type,clientX,pointerId=1,button=0)=>
      canvas.dispatchEvent(Object.assign(new Event(type),{pointerId,clientX,button}));
    pointer('pointermove',10);
    pointer('pointerdown',10,1,2);
    pointer('pointermove',20);
    assert.equal(fullPreview.getAngle(),0);
    pointer('pointerdown',20);
    pointer('pointermove',30,2);
    assert.equal(fullPreview.getAngle(),0);
    pointer('pointermove',30);
    assert.ok(Math.abs(fullPreview.getAngle()-20*Math.PI/180)<1e-6);
    pointer('lostpointercapture',30);
    pointer('pointermove',50);
    assert.ok(Math.abs(fullPreview.getAngle()-20*Math.PI/180)<1e-6);
    fullPreview.dispose();
    assert.equal(mountFull.removed, undefined, 'dispose should not remove caller mount');

    // 2. Parts filtering: only head and body (5 + 10 = 15 meshes)
    const mountParts = {
      children: [],
      append(c) { this.children.push(c); },
      remove() { this.removed = true; }
    };
    const partsPreview = await showCharacter(mountParts, 'hs', { parts: ['head', 'body'] });
    assert.equal(partsPreview.object.children.length, 15);
    partsPreview.dispose();
    assert.equal(mountParts.removed, undefined);

    // 3. Custom equipped parts: Azonas head (2 meshes) + Hypersuit body (10 meshes) + Hypersuit arm (18 meshes) = 30 meshes
    const mountEquip = {
      children: [],
      append(c) { this.children.push(c); },
      remove() { this.removed = true; }
    };
    const equipPreview = await showCharacter(mountEquip, 'hs', {
      equipment: { head: 'az_000_head' },
      partMaterialModes: { head: 3, body: 2, arm: 2 }
    });
    assert.equal(equipPreview.object.children.length, 30);
    const compile = material => {
      const shader = {uniforms:{}, fragmentShader:ShaderLib.basic.fragmentShader};
      material.onBeforeCompile(shader);
      return shader;
    };
    const shaders = equipPreview.materials.map(compile);
    const tinted = shaders.filter(shader=>shader.uniforms.partMaterialMode?.value===3);
    const flashing = shaders.filter(shader=>shader.uniforms.partMaterialMode?.value===2);
    assert.equal(tinted.length, 2);
    assert.equal(flashing.length, 28);
    assert.match(tinted[0].fragmentShader,/diffuseColor\.rgb \*= vec3\(160\.0, 96\.0, 160\.0\)/);
    assert.match(flashing[0].fragmentShader,/vec3\(15\.0, 15\.0, 255\.0\).*\(1\.0 - diffuseColor\.rgb\)/);
    assert.ok(flashing.every(shader=>shader.uniforms.partFlash===flashing[0].uniforms.partFlash));
    assert.equal(flashing[0].uniforms.partFlash.value,1);
    await equipPreview.update({equipment:{head:'az_000_head'},partMaterialModes:{head:0,body:0,arm:0}});
    assert.ok(equipPreview.materials.every(material=>!compile(material).uniforms.partMaterialMode));
    await equipPreview.update({slot:10,equipment:{head:'az_000_head'},partMaterialModes:{head:3,body:2,arm:2}});
    assert.ok(equipPreview.materials.every(material=>!compile(material).uniforms.partMaterialMode));
    equipPreview.dispose();
    assert.equal(mountEquip.removed, undefined);
    assert.equal(getLoseContextCalls(), 3, 'forceContextLoss should be called on each dispose');
  });
});

test('showCharacter.update keeps idle animation flowing across equipment swaps and resets only on motion change', async () => {
  await withMockPreviewEnv(async () => {
    const { showCharacter, previewPoseSample } = await import('../src/client-model.js');
    const { interpolateTrackMatrix } = await import('../src/native-animation.js');
    const hsMotion = JSON.parse(fs.readFileSync(path.resolve(ASSETS_DIR, 'sector-hs.json'), 'utf8')).motion;
    const azMotion = JSON.parse(fs.readFileSync(path.resolve(ASSETS_DIR, 'sector-az.json'), 'utf8')).motion;

    const oldNow = performance.now;
    let fakeNow = 1000;
    performance.now = () => fakeNow;

    const mount = { children: [], append(c) { this.children.push(c); }, remove() {} };
    let preview;
    try {
      preview = await showCharacter(mount, 'hs', { slot: 3 });
      const initialMesh = preview.object.children.find(m => m.userData.track);
      assert.ok(initialMesh);
      assert.deepEqual(initialMesh.matrix.elements, Array.from(initialMesh.userData.track.subarray(0, 16)));

      // Equipping an item 500ms later swaps meshes without resetting the idle clock back to frame 0.
      fakeNow = 1500;
      await preview.update({ slot: 3, equipment: { head: 'az_000_head' } });
      const equippedMesh = preview.object.children.find(m => m.userData.track);
      assert.ok(equippedMesh);
      const { sample } = previewPoseSample(hsMotion, 1500, 1000, null);
      const expected = new Float32Array(16);
      interpolateTrackMatrix(equippedMesh.userData.track, sample.f0, sample.f1, sample.alpha, expected);
      assert.deepEqual(equippedMesh.matrix.elements, Array.from(expected));
      assert.notDeepEqual(equippedMesh.matrix.elements, Array.from(equippedMesh.userData.track.subarray(0, 16)));

      // Switching bot stem reloads motion and starts the new bot from frame 0.
      fakeNow = 2000;
      await preview.update({ stem: 'az', slot: 3 });
      const switchedMesh = preview.object.children.find(m => m.userData.track);
      assert.ok(switchedMesh);
      const azStart = previewPoseSample(azMotion, 2000, 2000, null).sample;
      const expectedAz = new Float32Array(16);
      interpolateTrackMatrix(switchedMesh.userData.track, azStart.f0, azStart.f1, azStart.alpha, expectedAz);
      assert.deepEqual(switchedMesh.matrix.elements, Array.from(expectedAz));
    } finally {
      preview?.dispose();
      performance.now = oldNow;
    }
  });
});

test('preview idle frame loops group 0 on the 33ms BON cadence', async () => {
  const { previewIdleFrame } = await import('../src/client-model.js');
  const motion = { framesPerSecond: 1000 / 33, groups: { 0: { first: 4, length: 29 } } };
  assert.equal(previewIdleFrame(motion, 0), 4);
  assert.equal(previewIdleFrame(motion, 33 / 1000), 5);
  assert.equal(previewIdleFrame(motion, 29 * 33 / 1000), 4);
  assert.equal(previewIdleFrame({ groups: {} }, 0), null);
});

test('decodeRoomState decodes player guild names, closedSlots flag, roomKick (0x2b40), and roomSlotToggle (0x2b39)', () => {
  const buf = Buffer.alloc(1715);
  buf.writeUInt16LE(1, 0);
  // Slot 0: occupied host with guild "AlphaClan"
  const p0 = 2;
  buf.writeInt16LE(35, p0 + 0);
  buf[p0 + 112] = 0x70;
  buf.writeUInt16LE(2, p0 + 165);
  buf[p0 + 167] = 0;
  buf.write('HostOne', p0 + 172, 'latin1');
  buf.write('AlphaClan', p0 + 187, 'latin1');
  // Slot 2: empty closed slot (bit 0x10 at +112, empty name)
  buf[2 + 2 * 208 + 112] = 0x10;
  // Room metadata
  buf.writeUInt16LE(605, 1666);
  buf.write('GuildTestRoom', 1668, 'latin1');
  buf[1706] = 2;
  buf[1707] = 8;
  buf.writeUInt16LE(3, 1712);

  const state = decodeRoomState(buf);
  assert.equal(state.players.length, 1);
  assert.equal(state.players[0].name, 'HostOne');
  assert.equal(state.players[0].guild, 'AlphaClan');
  assert.equal(state.players[0].host, true);
  assert.deepEqual(state.closedSlots, [2]);

  const kickBuf = roomKick(7, 'HostOne', 1);
  assert.equal(kickBuf.length, 21);
  assert.equal(kickBuf.readUInt16LE(0), 7);
  assert.equal(kickBuf.subarray(2, 17).toString('latin1').split('\0')[0], 'HostOne');
  assert.equal(kickBuf.readUInt32LE(17), 1);

  const toggleBuf = roomSlotToggle(7, 3, 'HostOne');
  assert.equal(toggleBuf.length, 23);
  assert.equal(toggleBuf.readUInt16LE(0), 7);
  assert.equal(toggleBuf.readUInt32LE(2), 3);
  assert.equal(toggleBuf.readUInt16LE(6), 0);
});

test('GameConnection applySectorReturn resets non-host ready flags and keeps host ready', () => {
  const conn = new GameConnection();
  conn.room = {
    number: 601,
    name: 'ReturnTest',
    rule: 2,
    map: 0,
    ownSlot: 0,
    players: [
      { slot: 0, name: 'HostBot', host: true, ready: true },
      { slot: 1, name: 'GuestBot', host: false, ready: true },
    ]
  };
  conn.sector = { run: 99, number: 601, phase: 'result', result: { totalExp: 0, levelUp: false } };
  conn.applySectorReturn();
  assert.equal(conn.sector, null);
  assert.equal(conn.room.players[0].ready, true);
  assert.equal(conn.room.players[1].ready, false);
});
