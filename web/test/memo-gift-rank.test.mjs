import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {readFile, mkdtemp, rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {ModuleHost} from '../server/modules/host.mjs';
import {BUILTIN_MODULES} from '../server/modules/builtins.mjs';
import {
  indexItems,
  canShopGiftItem,
  canShopGiftEntry,
  canInventoryGiftItem,
} from '../src/native-inventory-view.js';
import {
  NATIVE_GUILD_POPUP_LAYOUT,
  NATIVE_INPUT_DIALOG_LAYOUT,
  NATIVE_LISTBOX_SPECS,
  NATIVE_MEMO_LAYOUT,
  NATIVE_GIFT_LAYOUT,
  NATIVE_RANK_LAYOUT,
  formatNativeMemoRow,
  formatNativeGiftRow,
} from '../src/native-ui-layout.js';
import {
  MEMO_MAX_ENTRIES,
  MEMO_LIST_RECORD_SIZE,
  memoListRequest,
  memoSendRequest,
  memoReadRequest,
  memoDeleteRequest,
  encodeMemoListReply,
  decodeMemoListReply,
  encodeMemoBodyReply,
  decodeMemoBodyReply,
  decodeMemoDeleteReply,
  decodeMemoUnreadCount,
  GIFT_MAX_ENTRIES,
  GIFT_RECORD_SIZE,
  giftListRequest,
  giftSendRequest,
  shopGiftRequest,
  giftClaimRequest,
  giftDeleteRequest,
  encodeGiftListReply,
  decodeGiftListReply,
  encodeGiftBalanceReply,
  decodeGiftBalanceReply,
  rankListRequest,
  encodeRankListReply,
  decodeRankListReply,
  DEBUG_ADJUST_OP,
  debugAdjustRequest,
  encodeDebugAdjustReply,
  decodeDebugAdjustReply,
} from '../server/native-wire.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { createApp } from '../server.mjs';
import { updateLobbyMailboxBadges } from '../src/native-lobby.js';

test('unclaimed gifts and unread memos show independent lobby badges backed by channel snapshots', async () => {
  const manifest = JSON.parse(await readFile(new URL('../assets/ui/manifest.json', import.meta.url), 'utf8'));
  const children = new Map();
  const opened = [];
  const stage = {
    ownerDocument: {
      createElement: () => ({
        style: { setProperty(name, value) { this[name] = value; } },
        setAttribute(name, value) { this[name] = value; },
        remove() { children.delete(this.id); },
      }),
    },
    querySelector: selector => children.get(selector.slice(1)),
    append: badge => children.set(badge.id, badge),
  };
  const game = new GameConnection();
  const update = (commandId, payload) => {
    game.consume({ commandId, payload });
    updateLobbyMailboxBadges(stage, game.snapshot(), texture => manifest.images[texture], kind => opened.push(kind));
  };
  update(0x2f14, Buffer.from([1, 0, 1, 0, 0, 0]));
  const memo = children.get('lobby-unread-memo');
  assert.deepEqual([memo.style.left, memo.style.width, memo.style.height], ['752px', '26px', '25px']);
  assert.equal(children.has('lobby-unread-gift'), false);

  const unclaimed = { sender: 'Ally', title: 'Gigas', gigas: 25, createdAt: '2026-11-25 09:10' };
  update(0x2f15, encodeGiftListReply(true, 0, [unclaimed]));
  const gift = children.get('lobby-unread-gift');
  assert.equal(children.get('lobby-unread-memo'), memo);
  assert.equal(gift['aria-label'], 'Unread gifts');
  assert.deepEqual([gift.style.left, gift.style.top, gift.style.width, gift.style.height], ['726px', '0px', '26px', '25px']);
  assert.equal(gift.style.backgroundImage, 'url("/assets/ui/ui_061.png")');
  assert.equal(gift.style['--unread-second-frame'], '-26px');
  gift.onclick();
  memo.onclick();
  assert.deepEqual(opened, ['gift', 'memo']);

  update(0x2f15, encodeGiftListReply(false, 0x42, []));
  assert.equal(children.get('lobby-unread-gift'), gift);
  update(0x2f15, encodeGiftListReply(true, 0, [{ ...unclaimed, gigas: 0 }]));
  assert.equal(children.has('lobby-unread-gift'), false);
  assert.equal(children.get('lobby-unread-memo'), memo);
  update(0x2f15, encodeGiftListReply(true, 0, [unclaimed]));
  update(0x2f14, Buffer.from([1, 0, 0, 0, 0, 0]));
  assert.equal(children.has('lobby-unread-gift'), true);
  assert.equal(children.has('lobby-unread-memo'), false);
  update(0x2f15, encodeGiftListReply(true, 0, []));
  assert.equal(children.size, 0);
});

test('gift claim completes on its staged inbox refresh without sending a second list request', async t => {
  const sessions = new ClientSessions();
  t.after(() => sessions.close());
  const game = new GameConnection();
  Object.assign(game, { connected: true, ready: true, character: { name: 'Pilot', gigas: 100 } });
  sessions.sessions.set('pilot', { token: 'pilot', game, touched: Date.now() });
  const sent = [];
  game.send = command => sent.push(command);
  const receive = (commandId, payload) => {
    const frame = { commandId, payload };
    game.consume(frame);
    game.emit('frame', frame);
  };
  const unclaimed = { sender: 'Ally', title: 'Gigas', giftType: 1, gigas: 25, createdAt: '2026-11-23 09:10' };

  const claim = sessions.giftOperation('pilot', 'claim', { index: 0, giftType: 1 });
  receive(0x2f15, encodeGiftListReply(true, 0, [unclaimed]));
  receive(0x2f18, encodeGiftBalanceReply({ ok: true, gigas: 125, items: Array(10).fill(0) }));
  await assert.rejects(sessions.inventoryOperation('pilot', 'open-shop'), { code: 'BUSY' });
  receive(0x2f15, encodeGiftListReply(true, 0, [{ ...unclaimed, gigas: 0 }]));
  const result = await claim;
  assert.equal(result.game.character.gigas, 125);
  assert.equal(result.game.gifts[0].claimed, true);
  assert.deepEqual(sent, [0x2b31]);
});

function makeMemoServerState() {
  return {
    nextMemoId: 100,
    nextGiftId: 1,
    memos: new Map(), // name -> [{ id, sender, message, createdAt, read }]
    gifts: new Map(), // name -> [{ id, sender, title, giftType, itemId, itemDur, itemFlag, gigas, botstract, createdAt }]
    chars: new Map([
      ['AlphaBot', { botType: 1, level: 42, exp: 12000, gigas: 50000, botstract: 200, coins: 300, guild: 'AlphaClan', inv: [1110100, 0, 0, 0, 0, 0, 0, 0, 0, 0] }],
      ['BetaBot', { botType: 2, level: 25, exp: 4200, gigas: 15000, botstract: 60, coins: 50, guild: '', inv: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }],
    ]),
    guilds: [
      { name: 'AlphaClan', master: 'AlphaBot', points: 900, memberCount: 2, maxMembers: 20 },
      { name: 'BetaSquad', master: 'Omega', points: 450, memberCount: 1, maxMembers: 10 },
    ],
  };
}

function attachSocialFakeServer(pairs) {
  const db = makeMemoServerState();
  const push = (game, commandId, payload = Buffer.alloc(0)) => {
    const frame = { commandId, wireCommand: commandId.toString(16), payload };
    game.consume(frame);
    game.emit('frame', frame);
  };
  const findConn = (name) => pairs.find((p) => p.game.character?.name?.toLowerCase() === String(name).toLowerCase())?.game ?? null;
  for (const { game } of pairs) {
    game.send = (commandId, payload = Buffer.alloc(0)) => {
      const me = game.character?.name;
      if (!me) return;
      if (commandId === 0x2b28) {
        const list = (db.memos.get(me) ?? []).map((m) => ({ id: m.id, sender: m.sender, date: m.createdAt }));
        queueMicrotask(() => {
          push(game, 0x2f10, encodeMemoListReply(true, 0, list));
          const unread = (db.memos.get(me) ?? []).filter((m) => !m.read).length;
          const ub = Buffer.alloc(6); ub[0] = 1; ub.writeUInt32LE(unread, 2);
          push(game, 0x2f14, ub);
        });
      } else if (commandId === 0x2b29) {
        const rec = payload.subarray(17, 32).toString('latin1').split('\0')[0].trim();
        const msg = payload.subarray(32).toString('latin1').split('\0')[0].trim();
        const row = { id: ++db.nextMemoId, sender: me, message: msg, createdAt: '2026-11-17 22:30', read: false };
        if (!db.memos.has(rec)) db.memos.set(rec, []);
        db.memos.get(rec).unshift(row);
        queueMicrotask(() => {
          push(game, 0x2f11, Buffer.from([1, 0, 1, 0]));
          const rc = findConn(rec);
          if (rc) {
            push(rc, 0x2f11, Buffer.from([1, 0, 2, 0]));
            const ub = Buffer.alloc(6); ub[0] = 1; ub.writeUInt32LE((db.memos.get(rec) ?? []).filter((m) => !m.read).length, 2);
            push(rc, 0x2f14, ub);
          }
        });
      } else if (commandId === 0x2b2a) {
        const id = payload.readUInt32LE(17);
        const m = (db.memos.get(me) ?? []).find((x) => x.id === id);
        if (m) m.read = true;
        queueMicrotask(() => {
          push(game, 0x2f12, m ? encodeMemoBodyReply(true, 0, m.sender, m.message) : Buffer.from([0, 1]));
          const ub = Buffer.alloc(6); ub[0] = 1; ub.writeUInt32LE((db.memos.get(me) ?? []).filter((x) => !x.read).length, 2);
          push(game, 0x2f14, ub);
        });
      } else if (commandId === 0x2b2b) {
        const id = payload.readUInt32LE(17);
        db.memos.set(me, (db.memos.get(me) ?? []).filter((x) => x.id !== id));
        const del = Buffer.alloc(6); del[0] = 1; del.writeUInt32LE(id, 2);
        queueMicrotask(() => {
          push(game, 0x2f13, del);
          const ub = Buffer.alloc(6); ub[0] = 1; ub.writeUInt32LE((db.memos.get(me) ?? []).filter((x) => !x.read).length, 2);
          push(game, 0x2f14, ub);
        });
      } else if (commandId === 0x2b2d) {
        queueMicrotask(() => push(game, 0x2f15, encodeGiftListReply(true, 0, db.gifts.get(me) ?? [])));
      } else if (commandId === 0x2b2e) {
        const giftType = payload.readUInt16LE(2);
        const rec = payload.subarray(19, 34).toString('latin1').split('\0')[0].trim();
        const title = payload.subarray(34, 64).toString('latin1').split('\0')[0].trim();
        const ch = db.chars.get(me);
        let itemId = 0, gigas = 0, botstract = 0;
        if (giftType === 0) {
          const slot = payload.readInt32LE(64);
          itemId = ch.inv[slot]; ch.inv[slot] = 0;
        } else if (giftType === 1) {
          gigas = payload.readInt32LE(68); ch.gigas -= gigas;
        } else {
          botstract = payload.readInt32LE(72); ch.botstract -= botstract;
        }
        if (!db.gifts.has(rec)) db.gifts.set(rec, []);
        db.gifts.get(rec).unshift({ sender: me, title, giftType, itemId, itemDur: 0, itemFlag: 0, gigas, botstract, createdAt: '2026-11-17 22:31' });
        queueMicrotask(() => {
          push(game, 0x2f16, encodeGiftBalanceReply({ ok: true, gigas: ch.gigas, botstract: ch.botstract, items: ch.inv }));
          const rc = findConn(rec);
          if (rc) push(rc, 0x2f15, encodeGiftListReply(true, 0, db.gifts.get(rec) ?? []));
        });
      } else if (commandId === 0x2b66) {
        const rec = payload.subarray(25, 40).toString('latin1').split('\0')[0].trim();
        const title = payload.subarray(40, 70).toString('latin1').split('\0')[0].trim();
        const itemId = payload.readUInt32LE(70);
        const ch = db.chars.get(me);
        ch.gigas -= 500;
        if (!db.gifts.has(rec)) db.gifts.set(rec, []);
        db.gifts.get(rec).unshift({ sender: me, title, giftType: 0, itemId, itemDur: 0, itemFlag: 0, gigas: 0, botstract: 0, createdAt: '2026-11-17 22:32' });
        queueMicrotask(() => {
          const bal = Buffer.alloc(97);
          bal.writeUInt16LE(1, 0); bal[2] = 1;
          ch.inv.forEach((id, i) => bal.writeUInt32LE(id >>> 0, 3 + i * 9));
          bal.writeUInt32LE(ch.gigas >>> 0, 93);
          push(game, 0x2f4b, Buffer.from([1, 0]));
          push(game, 0x2eeb, bal);
          const coins = Buffer.alloc(22);
          coins[0] = 1;
          push(game, 0x2f37, coins);
          const rc = findConn(rec);
          if (rc) push(rc, 0x2f15, encodeGiftListReply(true, 0, db.gifts.get(rec) ?? []));
        });
      } else if (commandId === 0x2b31) {
        const idx = payload.readUInt32LE(4);
        const list = db.gifts.get(me) ?? [];
        const g = list[idx];
        const ch = db.chars.get(me);
        if (g.itemId > 0) {
          const free = ch.inv.indexOf(0);
          ch.inv[free] = g.itemId;
        }
        ch.gigas += g.gigas;
        ch.botstract += g.botstract;
        g.itemId = 0; g.gigas = 0; g.botstract = 0;
        queueMicrotask(() => {
          push(game, 0x2f18, encodeGiftBalanceReply({ ok: true, gigas: ch.gigas, botstract: ch.botstract, items: ch.inv }));
          push(game, 0x2f15, encodeGiftListReply(true, 0, list));
        });
      } else if (commandId === 0x2b30) {
        const idx = payload.readUInt32LE(17);
        const list = db.gifts.get(me) ?? [];
        list.splice(idx, 1);
        queueMicrotask(() => {
          push(game, 0x2f17, Buffer.from([1, 0]));
          push(game, 0x2f15, encodeGiftListReply(true, 0, list));
        });
      } else if (commandId === 0x2b75) {
        const tab = payload[2];
        const q = payload.subarray(3, 19).toString('latin1').split('\0')[0].trim().toLowerCase();
        const rows = tab === 1
          ? db.guilds.filter((g) => !q || g.name.toLowerCase().includes(q)).map((g, i) => ({ rank: i + 1, botType: 0, level: g.memberCount, primaryMetric: g.points, secondaryMetric: g.maxMembers, name: g.name, extra: g.master }))
          : Array.from(db.chars.entries()).filter(([n]) => !q || n.toLowerCase().includes(q)).sort((a, b) => b[1].level - a[1].level).map(([name, c], i) => ({ rank: i + 1, botType: c.botType, level: c.level, primaryMetric: c.exp, secondaryMetric: 0, name, extra: c.guild }));
        queueMicrotask(() => push(game, 0x2f59, encodeRankListReply(tab, rows)));
      } else if (commandId === 0x2b76) {
        const op = payload[17];
        const val = payload.readInt32LE(18);
        const ch = db.chars.get(me);
        if (op === DEBUG_ADJUST_OP.ADD_LEVEL || op === DEBUG_ADJUST_OP.SET_LEVEL) {
          ch.level = Math.max(1, Math.min(125, op === DEBUG_ADJUST_OP.ADD_LEVEL ? ch.level + val : val));
          ch.exp = 0;
        } else if (op === DEBUG_ADJUST_OP.ADD_GIGAS || op === DEBUG_ADJUST_OP.SET_GIGAS) {
          ch.gigas = Math.max(0, Math.min(999999999, op === DEBUG_ADJUST_OP.ADD_GIGAS ? ch.gigas + val : val));
        } else if (op === DEBUG_ADJUST_OP.ADD_COINS || op === DEBUG_ADJUST_OP.SET_COINS) {
          ch.coins = Math.max(0, Math.min(999999999, op === DEBUG_ADJUST_OP.ADD_COINS ? ch.coins + val : val));
        }
        queueMicrotask(() => push(game, 0x2f5a, encodeDebugAdjustReply({
          ok: true,
          level: ch.level,
          exp: ch.exp,
          hp: 1000 + (ch.level - 1) * 50,
          attackMin: 20 + ch.level * 3,
          attackMax: 30 + ch.level * 4,
          transformedAttackMin: 30 + ch.level * 5,
          transformedAttackMax: 45 + ch.level * 6,
          gigas: ch.gigas,
          coins: ch.coins,
        })));
      }
    };
  }
}

test('Task 1 + H5/H6/H7 native UI layouts match ui_060, ui_memo, ui_gift, and ui_rank specs', () => {
  assert.equal(NATIVE_INPUT_DIALOG_LAYOUT.backdrop.texture, 'data/ui/ui_060.tga');
  assert.deepEqual(NATIVE_INPUT_DIALOG_LAYOUT.backdrop.rect, [186, 167, 614, 432]);
  assert.equal(NATIVE_GUILD_POPUP_LAYOUT.inputBackdrop.texture, 'data/ui/ui_060.tga');
  assert.deepEqual(NATIVE_LISTBOX_SPECS.MEMO_LIST.totalRect, [151, 218, 617, 368]);
  assert.deepEqual(NATIVE_LISTBOX_SPECS.MEMO_LIST.scrollBarArea, [620, 239, 636, 345]);
  assert.deepEqual(NATIVE_LISTBOX_SPECS.GIFT_LIST.totalRect, [151, 218, 617, 368]);
  assert.deepEqual(NATIVE_LISTBOX_SPECS.GIFT_LIST.scrollBarArea, [620, 239, 636, 345]);
  assert.deepEqual(NATIVE_MEMO_LAYOUT.unreadBadgeRect, [752, 0, 777, 24]);
  assert.equal(NATIVE_GIFT_LAYOUT.unclaimedColor, '#0080ff');
  assert.equal(NATIVE_GIFT_LAYOUT.claimedColor, '#808080');
  assert.equal(NATIVE_GIFT_LAYOUT.typeDropdownSection, '18. Gift - 선물 종류');
  assert.deepEqual(NATIVE_RANK_LAYOUT.backdrop.rect, [172, 13, 646, 596]);
  assert.deepEqual(NATIVE_RANK_LAYOUT.contentRect, [192, 55, 594, 481]);
  assert.match(formatNativeMemoRow('Alice', '2026-11-17 22:30'), /^\s{2}Alice\s+2026-11-17 22:30$/);
  assert.match(formatNativeGiftRow('Alice', 'Present', '2026-11-17 22:30'), /^\sAlice\s+Present\s+2026-11-17 22:30$/);
});

test('H5 Memo, H6 Gift, and H7 Ranking wire codecs roundtrip native layouts byte-for-byte', () => {
  const mlReq = memoListRequest(7, 'AlphaBot');
  assert.equal(mlReq.length, 17);
  const msReq = memoSendRequest(7, 'AlphaBot', 'BetaBot', "It's me");
  assert.equal(msReq.length, 133);
  assert.equal(msReq.subarray(32, 39).toString('latin1'), 'It`s me');
  assert.equal(memoReadRequest(7, 'AlphaBot', 55).readUInt32LE(17), 55);
  assert.equal(memoDeleteRequest(7, 'AlphaBot', 55).readUInt32LE(17), 55);

  const mlPkt = encodeMemoListReply(true, 0, [{ id: 101, sender: 'BetaBot', date: '2026-11-17 22:00' }]);
  assert.equal(mlPkt.length, 4 + MEMO_LIST_RECORD_SIZE);
  const mlDec = decodeMemoListReply(mlPkt);
  assert.equal(mlDec.ok, true);
  assert.deepEqual(mlDec.memos, [{ id: 101, sender: 'BetaBot', date: '2026-11-17 22:00' }]);
  assert.equal(MEMO_MAX_ENTRIES, 20);

  const mbPkt = encodeMemoBodyReply(true, 0, 'BetaBot', 'Hello sector');
  assert.equal(mbPkt.length, 118);
  assert.deepEqual(decodeMemoBodyReply(mbPkt), { ok: true, errorCode: 0, sender: 'BetaBot', message: 'Hello sector' });
  assert.equal(decodeMemoDeleteReply(Buffer.from([1, 0, 101, 0, 0, 0])).memoId, 101);
  assert.equal(decodeMemoUnreadCount(Buffer.from([1, 0, 3, 0, 0, 0])), 3);

  const glReq = giftListRequest(7, 'AlphaBot');
  assert.equal(glReq.length, 17);
  const gsReq = giftSendRequest({ clientNumber: 7, giftType: 1, senderName: 'AlphaBot', recipientName: 'BetaBot', title: 'Good luck', gigas: 2500 });
  assert.equal(gsReq.length, GIFT_RECORD_SIZE);
  assert.equal(gsReq.readInt32LE(68), 2500);
  const sgReq = shopGiftRequest({ clientNumber: 7, username: 'alpha', recipientName: 'BetaBot', title: 'Sword', itemId: 1110100 });
  assert.equal(sgReq.length, 74);
  assert.equal(sgReq.readUInt32LE(70), 1110100);
  assert.equal(giftClaimRequest(7, 1, 2, 'BetaBot').readUInt32LE(4), 2);
  assert.equal(giftDeleteRequest(7, 'BetaBot', 2).readUInt32LE(17), 2);

  const glPkt = encodeGiftListReply(true, 0, [
    { sender: 'AlphaBot', title: 'Part Gift', itemId: 1110100, itemDur: 100, itemFlag: 4, gigas: 0, botstract: 0, createdAt: '2026-11-17 22:30' },
    { sender: 'Gamma', title: 'Empty', itemId: 0, gigas: 0, botstract: 0, createdAt: '2026-11-17 21:00' },
  ]);
  assert.equal(glPkt.length, 2 + GIFT_MAX_ENTRIES * GIFT_RECORD_SIZE);
  const glDec = decodeGiftListReply(glPkt);
  assert.equal(glDec.gifts.length, 2);
  assert.equal(glDec.gifts[0].claimed, false);
  assert.equal(glDec.gifts[0].itemId, 1110100);
  assert.equal(glDec.gifts[1].claimed, true);

  const gbDec = decodeGiftBalanceReply(encodeGiftBalanceReply({ ok: true, gigas: 4200, botstract: 88, items: [1110100] }));
  assert.equal(gbDec.gigas, 4200);
  assert.equal(gbDec.botstract, 88);
  assert.equal(gbDec.items[0], 1110100);

  const rkReq = rankListRequest(7, 1, 'Alpha');
  assert.equal(rkReq.length, 19);
  const rkDec = decodeRankListReply(encodeRankListReply(1, [{ rank: 1, level: 2, primaryMetric: 900, secondaryMetric: 20, name: 'AlphaClan', extra: 'AlphaBot' }]));
  assert.equal(rkDec.tab, 1);
  assert.equal(rkDec.entries[0].name, 'AlphaClan');

  const dbgReq = debugAdjustRequest(7, 'AlphaBot', DEBUG_ADJUST_OP.SET_LEVEL, 99);
  assert.equal(dbgReq.length, 22);
  assert.equal(dbgReq[17], DEBUG_ADJUST_OP.SET_LEVEL);
  assert.equal(dbgReq.readInt32LE(18), 99);
  const dbgDec = decodeDebugAdjustReply(encodeDebugAdjustReply({ ok: true, level: 99, exp: 0, hp: 5900, attackMin: 317, attackMax: 426, transformedAttackMin: 525, transformedAttackMax: 639, gigas: 77777, coins: 8888 }));
  assert.equal(dbgDec.ok, true);
  assert.equal(dbgDec.level, 99);
  assert.equal(dbgDec.gigas, 77777);
  assert.equal(dbgDec.coins, 8888);
});

test('Multi-session HTTP + GameConnection integration covers H5 Memo, H6 Gift (+ Shop Gift), and H7 Ranking', async () => {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'bots-memo-dbg-'));
  const dbgHost = new ModuleHost({
    modulesFile: path.join(tmpDir, 'modules.json'),
    modsDir: path.join(tmpDir, 'mods'),
    builtins: BUILTIN_MODULES,
    backgroundIntervalMs: 0,
  });
  const app = await createApp({ moduleHost: dbgHost });
  await dbgHost.setModuleEnabled('debug-mode', true);
  const sessions = app.sessions;
  const s1 = { token: '1'.repeat(64), username: 'u1', touched: Date.now(), channels: [], channelSlot: 0, game: new GameConnection() };
  const s2 = { token: '2'.repeat(64), username: 'u2', touched: Date.now(), channels: [], channelSlot: 0, game: new GameConnection() };
  s1.game.connected = s1.game.ready = true;
  s2.game.connected = s2.game.ready = true;
  s1.game.clientNumber = 1;
  s2.game.clientNumber = 2;
  s1.game.character = { name: 'AlphaBot', type: 1, level: 42, exp: 12000, gigas: 50000, botStract: 200, guild: 'AlphaClan' };
  s2.game.character = { name: 'BetaBot', type: 2, level: 25, exp: 4200, gigas: 15000, botStract: 60, guild: '' };
  s1.game.inventory = [1110100, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  s2.game.inventory = Array(10).fill(0);
  sessions.sessions.set(s1.token, s1);
  sessions.sessions.set(s2.token, s2);
  attachSocialFakeServer([{ game: s1.game }, { game: s2.game }]);

  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  const addr = app.address();
  const callApi = (token, action, body = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: addr.port,
      path: `/api/client/${action}`,
      method: 'POST',
      headers: {
        Origin: `http://127.0.0.1:${addr.port}`,
        'Content-Type': 'application/json',
        'x-bots-session': token,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, json: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });

  try {
    // H5 Memo flow
    await callApi(s1.token, 'memo-send', { recipient: 'BetaBot', message: 'Meet at Lobby!' });
    assert.equal(s2.game.unreadMemos, 1);
    assert.equal(s2.game.lastMemoEvent?.type, 'arrived');
    const mList = await callApi(s2.token, 'memo-list');
    assert.equal(mList.json.game.memos.length, 1);
    const memoId = mList.json.game.memos[0].id;
    const mRead = await callApi(s2.token, 'memo-read', { id: memoId });
    assert.equal(mRead.json.game.lastMemo.message, 'Meet at Lobby!');
    assert.equal(s2.game.unreadMemos, 0);
    await callApi(s2.token, 'memo-delete', { id: memoId });
    assert.equal(s2.game.memos.length, 0);

    // H6 Gift + Shop Gift flow
    await callApi(s1.token, 'gift-send', { giftType: 0, recipient: 'BetaBot', title: 'Armory Part', itemSlot: 0 });
    assert.equal(s1.game.inventory[0], 0);
    assert.equal(s2.game.gifts.length, 1);
    assert.equal(s2.game.snapshot().unreadGifts, 1);
    await callApi(s1.token, 'gift-send', { giftType: 1, recipient: 'BetaBot', title: 'Pocket Money', gigas: 1000 });
    assert.equal(s1.game.character.gigas, 49000);
    await callApi(s1.token, 'gift-shop', { recipient: 'BetaBot', title: 'Shop Item', itemId: 1210100 });
    assert.equal(s1.game.character.gigas, 48500);
    const gList = await callApi(s2.token, 'gift-list');
    assert.equal(gList.json.game.gifts.length, 3);
    // Claim latest gift (shop item 1210100 at index 0)
    await callApi(s2.token, 'gift-claim', { index: 0, giftType: 0 });
    assert.equal(s2.game.inventory[0], 1210100);
    assert.equal(s2.game.gifts[0].claimed, true);
    assert.equal(s2.game.snapshot().unreadGifts, 2);
    // Delete claimed gift
    await callApi(s2.token, 'gift-delete', { index: 0 });
    assert.equal(s2.game.gifts.length, 2);

    // H7 Ranking flow (Bot Ranking + Guild Ranking + search)
    const rBots = await callApi(s1.token, 'rank-list', { tab: 0, query: '' });
    assert.equal(rBots.json.game.rankings.tab, 0);
    assert.equal(rBots.json.game.rankings.entries[0].name, 'AlphaBot');
    const rGuilds = await callApi(s1.token, 'rank-list', { tab: 1, query: 'Alpha' });
    assert.equal(rGuilds.json.game.rankings.tab, 1);
    assert.equal(rGuilds.json.game.rankings.entries.length, 1);
    assert.equal(rGuilds.json.game.rankings.entries[0].name, 'AlphaClan');

    // F1 Debug Menu server-side level/gigas/coins adjustment (0x2b76 -> 0x2f5a)
    const dLv = await callApi(s1.token, 'debug-adjust', { op: 'add-level', value: 10 });
    assert.equal(dLv.status, 200);
    assert.equal(dLv.json.game.character.level, 52);
    const dSet = await callApi(s1.token, 'debug-adjust', { op: 'set-level', value: 125 });
    assert.equal(dSet.json.game.character.level, 125);
    const dGigas = await callApi(s1.token, 'debug-adjust', { op: 'add-gigas', value: 10000 });
    assert.equal(dGigas.json.game.character.gigas, 58500);
    const dCoins = await callApi(s1.token, 'debug-adjust', { op: 'add-coins', value: 500 });
    assert.equal(dCoins.json.game.coins, 800);
  } finally {
    await new Promise((r) => app.close(r));
    sessions.close();
    dbgHost.close();
    await rm(tmpDir, { recursive: true, force: true });
  }
});

test('Batch 2: Shop and Inventory giftability follow native item.bin unknown51 / unknown49 flags (hiding Gift on Stash)', async () => {
  const catalogRaw = JSON.parse(await readFile(new URL('../assets/ui/items.json', import.meta.url), 'utf8'));
  const items = indexItems(catalogRaw);

  const stash = items.get(5010300);
  const expandGuildCoin = items.get(5041300);
  const expandGuildGigas = items.get(5041400);
  const gigasPart = items.get(1110100);
  const revivalPack = items.get(4030101);
  const hpPack = items.get(4030201);
  const transformCoupon = items.get(5010200);
  const timedArmor = items.get(4010003);

  assert.equal(canShopGiftItem(stash), false);
  assert.equal(canInventoryGiftItem(stash), false);
  assert.equal(canShopGiftItem(expandGuildCoin), false);
  assert.equal(canInventoryGiftItem(expandGuildCoin), false);
  assert.equal(canShopGiftItem(expandGuildGigas), false);
  assert.equal(canShopGiftItem(gigasPart), false);

  assert.equal(canShopGiftItem(revivalPack), true);
  assert.equal(canInventoryGiftItem(revivalPack), false);
  assert.equal(canShopGiftItem(hpPack), true);
  assert.equal(canShopGiftItem(transformCoupon), true);
  assert.equal(canInventoryGiftItem(timedArmor), true);
  assert.equal(canShopGiftItem(timedArmor), false);

  const stashEntry = (catalogRaw.shop?.entries ?? []).find(e => (e.itemIds ?? []).includes(5010300));
  const revivalEntry = (catalogRaw.shop?.entries ?? []).find(e => (e.itemIds ?? []).includes(4030102));
  assert.ok(stashEntry, 'Stash shop entry missing');
  assert.ok(revivalEntry, 'RevivalPack shop entry missing');
  assert.equal(canShopGiftEntry(stashEntry, items), false);
  assert.equal(canShopGiftEntry(revivalEntry, items), true);
});
