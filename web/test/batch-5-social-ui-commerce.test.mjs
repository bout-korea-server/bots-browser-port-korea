import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import {
  NATIVE_PROFANITY_ERROR,
  SLANGS_BIN_PATH,
  parseSlangsBin,
  loadDefaultSlangs,
  containsProfanity,
} from '../server/profanity-filter.mjs';
import {
  SERVER_CONFIG_DEFAULTS,
  readServerConfig,
  saveServerConfig,
} from '../server/server-config.mjs';
import {
  BLOCK_ADD_COMMAND,
  BLOCK_DELETE_COMMAND,
  BLOCK_LIST_REPLY_COMMAND,
  BLOCK_ADD_REPLY_COMMAND,
  BLOCK_DELETE_REPLY_COMMAND,
  createRoom,
  decodeCreateRoom,
} from '../server/native-wire.mjs';
import { NATIVE_ROOM_ERROR_CODES } from '../server/room-state.mjs';
import { GameConnection, ClientSessions, decodeRooms } from '../server/client-session.mjs';
import { createApp } from '../server.mjs';
import { NATIVE_UI_BUTTON_DIALOG } from '../src/native-ui-layout.js';
import { NativeOptionsManager, NATIVE_BLOCK_LIST_MAX } from '../src/native-options.js';

const ROOT = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));

test('slangs.bin parses all 672 native entries and matches tokens/phrases without Scunthorpe false positives', async () => {
  const raw = await fs.readFile(SLANGS_BIN_PATH);
  const parsed = parseSlangsBin(raw);
  assert.equal(parsed.entries.length, 672);
  assert.ok(parsed.words.size > 600);
  assert.ok(parsed.phrases.includes('adolph hitler'));

  const def = loadDefaultSlangs();
  assert.equal(def.entries.length, 672);

  assert.equal(containsProfanity('you are a whore', def), true);
  assert.equal(containsProfanity('WHORE!', def), true);
  assert.equal(containsProfanity('adolph hitler was here', def), true);
  assert.equal(containsProfanity('Read the title of this classic assassin guide', def), false);
  assert.equal(containsProfanity('', def), false);
  assert.equal(NATIVE_PROFANITY_ERROR, 'Inappropriate words have been detected!  Please refrain from using these words.');
});

test('profanityFilterEnabled persists in server-config, renders in config.html, and enforces across GameConnection & HTTP /api/client/chat', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-b5-profanity-'));
  const cfgFile = path.join(dir, 'server-config.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  assert.equal(SERVER_CONFIG_DEFAULTS.profanityFilterEnabled, true);
  await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, profanityFilterEnabled: false }, cfgFile);
  assert.equal((await readServerConfig(cfgFile)).profanityFilterEnabled, false);
  await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, profanityFilterEnabled: true }, cfgFile);
  assert.equal((await readServerConfig(cfgFile)).profanityFilterEnabled, true);

  const configHtml = await fs.readFile(path.join(ROOT, 'web/config.html'), 'utf8');
  assert.match(configHtml, /data-sc="profanityFilterEnabled"/);

  const conn = new GameConnection({ serverConfigFile: cfgFile });
  conn.connected = true;
  conn.ready = true;
  conn.character = { name: 'Tester', level: 40, gigas: 100000, botStract: 100 };
  conn.inventory = [1010100, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  conn.guild = { guildId: 1, status: 2, isMaster: true, name: 'TestGuild', maxMembers: 10 };
  conn.trade = { partner: 'Peer' };
  const sent = [];
  conn.send = (cmd, payload) => { sent.push({ cmd, payload }); };

  // Enabled -> rejects every text-entry path with PROFANITY_BLOCKED + native string 21
  assert.throws(() => conn.chat('whore'), (err) => err.code === 'PROFANITY_BLOCKED' && err.message === NATIVE_PROFANITY_ERROR);
  assert.throws(() => conn.chat('whore', false, 'Peer', 'whisper'), (err) => err.code === 'PROFANITY_BLOCKED');
  assert.throws(() => conn.sendTradeChat('whore'), (err) => err.code === 'PROFANITY_BLOCKED');
  await assert.rejects(() => conn.createRoom('whore room', '', 0), (err) => err.code === 'PROFANITY_BLOCKED');
  await assert.rejects(() => conn.createGuild('whore'), (err) => err.code === 'PROFANITY_BLOCKED');
  await assert.rejects(() => conn.updateGuildNotice('whore'), (err) => err.code === 'PROFANITY_BLOCKED');
  await assert.rejects(() => conn.sendMemo('Peer', 'whore'), (err) => err.code === 'PROFANITY_BLOCKED');
  await assert.rejects(() => conn.sendGift({ giftType: 0, recipient: 'Peer', title: 'whore', itemSlot: 0 }), (err) => err.code === 'PROFANITY_BLOCKED');
  await assert.rejects(() => conn.sendShopGift({ username: 'acc', recipient: 'Peer', title: 'whore', itemId: 1010100 }), (err) => err.code === 'PROFANITY_BLOCKED');
  conn.character = null;
  await assert.rejects(() => conn.createCharacter('acc', 'whore', 1), (err) => err.code === 'PROFANITY_BLOCKED');
  conn.character = { name: 'Tester', level: 40, gigas: 100000, botStract: 100 };

  // GM @ command bypasses profanity check
  conn.isGm = true;
  assert.equal(conn.chat('@notice whore').commandId, 0x271a);
  conn.isGm = false;

  // Disabled -> chat succeeds
  await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, profanityFilterEnabled: false }, cfgFile);
  assert.equal(conn.chat('whore').commandId, 0x271a);
  assert.ok(sent.length >= 2);

  // HTTP /api/client/chat returns 400 when profanityFilterEnabled=true
  await saveServerConfig({ ...SERVER_CONFIG_DEFAULTS, profanityFilterEnabled: true }, cfgFile);
  const sessions = new ClientSessions({
    serverConfigFile: cfgFile,
    loginFn: async () => ({ ok: true, status: 'ok' }),
    discoverChannelsFn: async () => ({ channels: [{ slot: 0, name: 'Open', minLevel: 1, maxLevel: 125, players: 0 }] }),
  });
  const loginRes = await sessions.login('tester', 'pw');
  const httpConn = new GameConnection({ serverConfigFile: cfgFile });
  httpConn.connected = true;
  httpConn.ready = true;
  httpConn.character = { name: 'Tester', level: 40, gigas: 1000 };
  httpConn.send = () => {};
  sessions.sessions.get(loginRes.token).game = httpConn;

  const server = await createApp({ sessions, serverConfigFile: cfgFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });
  const port = server.address().port;
  const chatRes = await fetch(`http://127.0.0.1:${port}/api/client/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': `http://127.0.0.1:${port}`, 'x-bots-session': loginRes.token },
    body: JSON.stringify({ message: 'whore' }),
  });
  assert.equal(chatRes.status, 400);
  const chatJson = await chatRes.json();
  assert.equal(chatJson.code, 'PROFANITY_BLOCKED');
  assert.equal(chatJson.error, NATIVE_PROFANITY_ERROR);
  sessions.close();
});

test('server-persisted block list wires 0x2b6b/0x2b6c/0x2f4f/0x2f50/0x2f51, HTTP endpoints, memo/gift block errors, and OptionsManager.setBlockedUsers', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-b5-block-'));
  const cfgFile = path.join(dir, 'server-config.properties');
  t.after(() => fs.rm(dir, { recursive: true, force: true }));

  const conn = new GameConnection({ serverConfigFile: cfgFile });
  conn.connected = true;
  conn.ready = true;
  conn.character = { name: 'Alice', level: 20, gigas: 5000, botStract: 50 };
  conn.inventory = [1010100, 0, 0, 0, 0, 0, 0, 0, 0, 0];

  // Initial block list push (0x2f4f)
  const listBuf = Buffer.alloc(306);
  listBuf[0] = 1;
  listBuf.writeUInt16LE(1, 4);
  listBuf.write('OldBlock', 6, 'latin1');
  conn.consume({ commandId: BLOCK_LIST_REPLY_COMMAND, payload: listBuf });
  assert.deepEqual(conn.snapshot().blockedUsers, ['OldBlock']);

  // Mock send to reply with 0x2f50 / 0x2f51
  let nextMode = 'ok';
  conn.send = (cmd, payload) => {
    if (cmd === BLOCK_ADD_COMMAND) {
      const target = payload.subarray(2, 17).toString('latin1').split('\0')[0];
      let reply;
      if (nextMode === 'ok') {
        reply = Buffer.alloc(17);
        reply[0] = 1;
        reply.write(target, 2, 'latin1');
      } else {
        reply = Buffer.from([0, nextMode]);
      }
      queueMicrotask(() => {
        conn.consume({ commandId: BLOCK_ADD_REPLY_COMMAND, payload: reply });
        conn.emit('frame', { commandId: BLOCK_ADD_REPLY_COMMAND, payload: reply });
      });
    } else if (cmd === BLOCK_DELETE_COMMAND) {
      const target = payload.subarray(2, 17).toString('latin1').split('\0')[0];
      const reply = nextMode === 'ok' ? Buffer.alloc(17) : Buffer.from([0, 1]);
      if (nextMode === 'ok') {
        reply[0] = 1;
        reply.write(target, 2, 'latin1');
      }
      queueMicrotask(() => {
        conn.consume({ commandId: BLOCK_DELETE_REPLY_COMMAND, payload: reply });
        conn.emit('frame', { commandId: BLOCK_DELETE_REPLY_COMMAND, payload: reply });
      });
    } else if (cmd === 0x2b29) {
      const reply = Buffer.from([0, 6, 0, 0]);
      queueMicrotask(() => conn.emit('frame', { commandId: 0x2f11, payload: reply }));
    } else if (cmd === 0x2b2e) {
      const reply = Buffer.from([0, 10]);
      queueMicrotask(() => conn.emit('frame', { commandId: 0x2f16, payload: reply }));
    } else if (cmd === 0x2b66) {
      const reply = Buffer.from([0, 10]);
      queueMicrotask(() => conn.emit('frame', { commandId: 0x2f4b, payload: reply }));
    }
  };

  // Add succeeds & updates state
  await conn.addBlockedUser('NewTroll');
  assert.deepEqual(conn.snapshot().blockedUsers, ['OldBlock', 'NewTroll']);

  // Duplicate rejected locally
  await assert.rejects(() => conn.addBlockedUser('newtroll'), /already on the list/i);

  // Server 0xbd / 0xbf errors mapped
  nextMode = 0xbd;
  await assert.rejects(() => conn.addBlockedUser('MissingBot'), /Cannot find this BOT/i);
  nextMode = 0xbf;
  await assert.rejects(() => conn.addBlockedUser('AnotherBot'), /Limit 20/i);

  // Memo & Gift block error codes
  await assert.rejects(() => conn.sendMemo('OldBlock', 'hello'), /blocked you/i);
  await assert.rejects(() => conn.sendGift({ giftType: 0, recipient: 'OldBlock', title: 'hi', itemSlot: 0 }), /blocked you/i);
  await assert.rejects(() => conn.sendShopGift({ username: 'acc', recipient: 'OldBlock', title: 'hi', itemId: 1010100 }), /blocked you/i);

  // Delete succeeds
  nextMode = 'ok';
  await conn.removeBlockedUser('NewTroll');
  assert.deepEqual(conn.snapshot().blockedUsers, ['OldBlock']);

  // HTTP /api/client/block-add & /api/client/block-delete
  const sessions = new ClientSessions({
    serverConfigFile: cfgFile,
    loginFn: async () => ({ ok: true, status: 'ok' }),
    discoverChannelsFn: async () => ({ channels: [{ slot: 0, name: 'Open', minLevel: 1, maxLevel: 125, players: 0 }] }),
  });
  const loginRes = await sessions.login('alice', 'pw');
  sessions.sessions.get(loginRes.token).game = conn;
  const server = await createApp({ sessions, serverConfigFile: cfgFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections?.(); return new Promise((resolve) => server.close(resolve)); });
  const port = server.address().port;

  const addRes = await fetch(`http://127.0.0.1:${port}/api/client/block-add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': `http://127.0.0.1:${port}`, 'x-bots-session': loginRes.token },
    body: JSON.stringify({ name: 'HttpBlocked' }),
  });
  assert.equal(addRes.status, 200);
  assert.deepEqual((await addRes.json()).game.blockedUsers, ['OldBlock', 'HttpBlocked']);

  const delRes = await fetch(`http://127.0.0.1:${port}/api/client/block-delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Origin': `http://127.0.0.1:${port}`, 'x-bots-session': loginRes.token },
    body: JSON.stringify({ name: 'HttpBlocked' }),
  });
  assert.equal(delRes.status, 200);
  assert.deepEqual((await delRes.json()).game.blockedUsers, ['OldBlock']);
  sessions.close();

  // OptionsManager.setBlockedUsers deduplicates & caps at 20
  const mgr = new NativeOptionsManager(null);
  const rawList = Array.from({ length: 25 }, (_, i) => `User${i}`);
  rawList.unshift('user0', '  ');
  const synced = mgr.setBlockedUsers(rawList);
  assert.equal(synced.length, NATIVE_BLOCK_LIST_MAX);
  assert.equal(synced[0], 'user0');
});

test('ui_button.sct Guild confirmations use Ok/Cancel without timeout', async () => {
  assert.equal(NATIVE_UI_BUTTON_DIALOG.backdrop.texture, 'data/ui/ui_910.tga');
  assert.deepEqual(NATIVE_UI_BUTTON_DIALOG.ok.rect, [255, 363, 371, 407]);
  assert.equal(NATIVE_UI_BUTTON_DIALOG.ok.texture, 'data/ui/ui_801.tga');
  assert.deepEqual(NATIVE_UI_BUTTON_DIALOG.cancel.rect, [420, 363, 536, 407]);
  assert.equal(NATIVE_UI_BUTTON_DIALOG.cancel.texture, 'data/ui/ui_802.tga');

  const clientSrc = await fs.readFile(path.join(ROOT, 'web/src/client.js'), 'utf8');
  assert.match(clientSrc, /function openConfirmDialog\(bodyText,onConfirm,onCancel=null\)/);
  const guildSection = clientSrc.slice(
    clientSrc.indexOf('function renderLobbyGuildButtons'),
    clientSrc.indexOf('function openGuildInfoPopup'),
  );
  assert.equal((guildSection.match(/openConfirmDialog\(/g) ?? []).length, 4);
  assert.doesNotMatch(guildSection, /openConsentModal\(/);
});

test('Expand-Guild shop items (5041300/5041400) map native errors and show string 529 success message', async () => {
  const conn = new GameConnection();
  conn.connected = true;
  conn.ready = true;
  conn.username = 'masteracc';
  conn.character = { name: 'MasterBot', level: 40, gigas: 1000000 };
  let errCode = 0x7d;
  conn.send = (cmd) => {
    if (cmd === 0x2b02) {
      const reply = Buffer.from([0, errCode]);
      queueMicrotask(() => conn.emit('frame', { commandId: 0x2eea, payload: reply }));
    } else if (cmd === 0x2b04) {
      const reply = Buffer.from([0, errCode]);
      queueMicrotask(() => conn.emit('frame', { commandId: 0x2eec, payload: reply }));
    }
  };
  await assert.rejects(() => conn.buyItem(5041400), /Only guild masters can purchase the item\.!/);
  errCode = 0x31;
  await assert.rejects(() => conn.buyCoinItem(5041300), /maximum number of guild members/i);

  const clientSrc = await fs.readFile(path.join(ROOT, 'web/src/client.js'), 'utf8');
  assert.match(clientSrc, /5041300\|\|item\.id===5041400\)message\(text\(529,'Guild expansion has succeeded\.!'\)\)/);
});

test('Room minLevel/maxLevel wire codec, decodeRooms, GameConnection enforcement, and 0x76 kick cooldown', async () => {
  // Default 40-byte packet unchanged when no level limits are set
  const defaultBuf = createRoom('OpenRoom', '', 0, 8);
  assert.equal(defaultBuf.length, 40);
  assert.deepEqual(decodeCreateRoom(defaultBuf), { name: 'OpenRoom', password: '', capacity: 8, rule: 0, minLevel: 0, maxLevel: 0 });

  // 42-byte packet when minLevel/maxLevel are specified
  const limBuf = createRoom('LevelRoom', 'pw', 1, 8, { minLevel: 10, maxLevel: 40 });
  assert.equal(limBuf.length, 42);
  assert.deepEqual(decodeCreateRoom(limBuf), { name: 'LevelRoom', password: 'pw', capacity: 8, rule: 1, minLevel: 10, maxLevel: 40 });
  assert.throws(() => createRoom('BadLimits', '', 0, 8, { minLevel: 50, maxLevel: 10 }), TypeError);

  // decodeRooms reads minLevel (+44) and maxLevel (+45)
  const roomsFrame = Buffer.alloc(290);
  roomsFrame.writeUInt16LE(1, 0);
  roomsFrame.writeUInt16LE(5, 2);
  roomsFrame.write('Tiered', 4, 'latin1');
  roomsFrame[2 + 40] = 0;
  roomsFrame[2 + 41] = 8;
  roomsFrame[2 + 42] = 1;
  roomsFrame[2 + 43] = 40;
  roomsFrame[2 + 44] = 15;
  roomsFrame[2 + 45] = 45;
  const decoded = decodeRooms(roomsFrame);
  assert.equal(decoded[0].minLevel, 15);
  assert.equal(decoded[0].maxLevel, 45);

  assert.equal(NATIVE_ROOM_ERROR_CODES[0x76].id, 118);
  assert.match(NATIVE_ROOM_ERROR_CODES[0x76].message, /recently kicked/i);

  const conn = new GameConnection();
  conn.connected = true;
  conn.ready = true;
  conn.character = { name: 'Lowbie', level: 5 };
  conn.rooms = decoded;
  await assert.rejects(() => conn.joinRoom(5, ''), (err) => err.code === 'LEVEL_RESTRICTED');
  await assert.rejects(() => conn.createRoom('TooHigh', '', 0, 50, 20), (err) => err.code === 'LEVEL_RESTRICTED');
});

test('room_compat.py transforms all 8 Java files cleanly with Batch 5 block/expand/level/kick patches', () => {
  const py = `
import sys, pathlib
sys.path.insert(0, r'${path.join(ROOT, 'runtime').replace(/\\/g, '\\\\')}')
import room_compat
src = pathlib.Path(r'${path.join(ROOT, 'server/dev-channel/src/channelserver').replace(/\\/g, '\\\\')}')
out = {n: (room_compat.transform_sql((src / n).read_text(encoding='latin1')) if n == 'SQLDatabase.java' else room_compat.transform(n, (src / n).read_text(encoding='latin1'))) for n in ('SQLDatabase.java','ChannelServer.java','Room.java','Lobby.java','BotClass.java','ItemClass.java','Shop.java','ChannelServerConnection.java')}
assert 'profanityFilterEnabled' in out['ChannelServer.java']
assert 'bout_blocks' in out['SQLDatabase.java'] and 'bout_blocks' in out['BotClass.java']
assert 'item_bonus_members' in out['BotClass.java'] and 'purchaseNativeExpandGuildItem' in out['BotClass.java']
assert 'case 0x6B2B:' in out['ChannelServerConnection.java'] and 'case 0x6C2B:' in out['ChannelServerConnection.java']
assert 'nativeBlockListPacket()' in out['ChannelServerConnection.java']
assert 'hasNativeBlock(sender)' in out['Lobby.java']
assert 'ROOM_KICK_BAN_MS' in out['Room.java'] and 'isKickBanned(player)' in out['Room.java'] and 'levelAllowed(' in out['Room.java']
assert 'findQuickJoinRoom(targetRule, bot)' in out['ChannelServerConnection.java']
assert 'purchaseNativeExpandGuildItem(id, price, false)' in out['Shop.java']
assert 'purchaseNativeExpandGuildItem(id, price, true)' in out['Shop.java']
print('OK')
`;
  const res = execFileSync('python', ['-c', py], { encoding: 'utf8' });
  assert.equal(res.trim(), 'OK');
});
