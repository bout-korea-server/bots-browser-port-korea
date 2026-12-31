import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  NATIVE_LISTBOX_SPECS,
  NATIVE_LOBBY_CONTEXT_MENU,
  NATIVE_TRADE_LAYOUT,
  NATIVE_GUILD_POPUP_LAYOUT,
  GUILD_CLIENT_RULES,
  getNativeFriendRowText,
  getNativeFriendRowColor,
  getNativeGuildMemberRowText,
  getNativeGuildRankRowText,
  getNativeSectorChatModes,
} from '../src/native-ui-layout.js';
import {
  NATIVE_CHAT_TYPE,
  encodeChatPacket,
  FRIEND_MAX_ENTRIES,
  FRIEND_RECORD_SIZE,
  friendRequestSimple,
  friendReplyRequest,
  encodeFriendListReply,
  decodeFriendList,
  decodeFriendInvite,
  tradeInviteRequest,
  tradeInviteResponse,
  decodeTradeInviteResponse,
  tradeCompleteRequest,
  tradeAcceptRequest,
  tradeCancelRequest,
  tradeChatPacket,
  encodeTradeState,
  decodeTradeState,
  encodeTradeFlags,
  decodeTradeFlags,
  decodeTradeResult,
  GUILD_CREATE_MIN_LEVEL,
  GUILD_CREATE_COST,
  guildNameRequest,
  guildIdentityRequest,
  guildInviteRequest,
  guildInviteResponse,
  guildMemberActionRequest,
  guildExpandRequest,
  guildNoticeRequest,
  encodeGuildStateReply,
  decodeGuildStateReply,
  encodeGuildInfoReply,
  decodeGuildInfoReply,
  encodeGuildMemberList,
  decodeGuildMemberList,
  encodeGuildRequestList,
  decodeGuildRequestList,
  decodeGuildSimpleResult,
} from '../server/native-wire.mjs';
import { FrameDecoder, encodeFrame } from '../server/legacy-protocol.mjs';
import { ClientSessions, GameConnection, FRIEND_REQUEST_TIMEOUT_MS } from '../server/client-session.mjs';
import { createApp } from '../server.mjs';

function makeTradeResultBuf({ ok = true, errorCode = 0, items = Array(10).fill(0), meta = [], gigas = 0, botstract = 0 } = {}) {
  if (!ok) return Buffer.from([0, errorCode & 0xff]);
  const buf = Buffer.alloc(100);
  buf[0] = 1;
  buf[1] = 1;
  for (let i = 0; i < 10; i++) {
    const off = 2 + i * 9;
    buf.writeUInt32LE((items[i] ?? 0) >>> 0, off);
    buf.writeUInt32LE((meta[i]?.days ?? 0) >>> 0, off + 4);
    buf[off + 8] = (meta[i]?.flag ?? 0) & 0xff;
  }
  buf.writeInt32LE(gigas, 92);
  buf.writeInt32LE(botstract, 96);
  return buf;
}

function attachFakeServer(pairs) {
  const push = (game, commandId, payload = Buffer.alloc(0)) => {
    const frame = { commandId, wireCommand: commandId.toString(16), payload };
    game.consume(frame);
    game.emit('frame', frame);
  };
  const db = {
    friends: new Map([['AlphaBot', new Set()], ['BetaBot', new Set()]]),
    guilds: new Map(),
    members: new Map(),
    requests: new Map(),
    trades: new Map(),
    nextGuildId: 1,
  };
  const findByName = (name) => pairs.find((g) => g.character?.name?.toLowerCase() === String(name).toLowerCase());
  const buildFriendRows = (owner) => Array.from(db.friends.get(owner) ?? []).map((n) => ({
    name: n,
    level: findByName(n)?.character?.level ?? 1,
    online: Boolean(findByName(n)?.connected),
  }));
  const pushGuildSync = (g) => {
    const mem = db.members.get(g.character.name);
    if (!mem) {
      push(g, 0x2f46, encodeGuildStateReply({ guildId: 0, status: 0, isMaster: false, name: '' }));
      return;
    }
    const guild = db.guilds.get(mem.guildId);
    const members = [...db.members.entries()].filter(([, m]) => m.guildId === guild.id).map(([name, m]) => ({ name, points: m.points }));
    push(g, 0x2f46, encodeGuildStateReply({ guildId: guild.id, status: 2, isMaster: guild.master === g.character.name, name: guild.name }));
    push(g, 0x2f45, encodeGuildInfoReply({ ...guild, guildId: guild.id, memberCount: members.length }));
    push(g, 0x2f48, encodeGuildMemberList(members));
  };

  for (const game of pairs) {
    const dec = new FrameDecoder();
    game.socket = {
      destroy() {},
      write(chunk) {
        for (const frame of dec.push(chunk)) {
          const { commandId: cmd, payload: p } = frame;
          const own = game.character.name;
          if (cmd === 0x2b26) {
            push(game, 0x2f0e, encodeFriendListReply(true, 0, buildFriendRows(own)));
          } else if (cmd === 0x2b27) {
            const target = p.subarray(17, 32).toString('latin1').split('\0')[0];
            const tgt = findByName(target);
            if (!tgt || tgt === game) push(game, 0x2f0c, encodeFriendListReply(false, 2));
            else {
              const b = Buffer.alloc(17);
              b[0] = 1;
              b.write(own, 2, 'latin1');
              push(tgt, 0x2f0f, b);
            }
          } else if (cmd === 0x2b24) {
            const acc = p.readUInt32LE(2) === 1;
            const req = p.subarray(21, 36).toString('latin1').split('\0')[0];
            const rGame = findByName(req);
            if (acc && rGame) {
              db.friends.get(own).add(rGame.character.name);
              db.friends.get(rGame.character.name).add(own);
              push(game, 0x2f0c, encodeFriendListReply(true, 0, buildFriendRows(own)));
              push(rGame, 0x2f0c, encodeFriendListReply(true, 0, buildFriendRows(rGame.character.name)));
            } else if (rGame) {
              push(rGame, 0x2f0c, encodeFriendListReply(false, 1));
            }
          } else if (cmd === 0x2b25) {
            const target = p.subarray(17, 32).toString('latin1').split('\0')[0];
            const ok = db.friends.get(own).delete(target);
            push(game, 0x2f0d, ok ? encodeFriendListReply(true, 0, buildFriendRows(own)) : encodeFriendListReply(false, 1));
          } else if (cmd === 0x2b53) {
            const target = p.subarray(17, 32).toString('latin1').split('\0')[0];
            const tgt = findByName(target);
            if (!tgt || tgt === game || tgt.room) {
              push(game, 0x2f39, tradeInviteResponse({ ok: false, reason: 0, myName: target, partnerName: own }));
            } else {
              const fwd = Buffer.alloc(32);
              fwd.write(own, 2, 'latin1');
              fwd.write(target, 17, 'latin1');
              push(tgt, 0x2b53, fwd);
            }
          } else if (cmd === 0x2f39) {
            const res = decodeTradeInviteResponse(p);
            const inviter = findByName(res.targetName);
            if (res.ok && inviter) {
              const tr = {
                p1: inviter.character.name,
                p2: own,
                p1Complete: false, p1Accept: false, p1Slots: [-1, -1, -1], p1Gigas: 0, p1Botstract: 0,
                p2Complete: false, p2Accept: false, p2Slots: [-1, -1, -1], p2Gigas: 0, p2Botstract: 0,
              };
              db.trades.set(inviter.character.name, tr);
              db.trades.set(own, tr);
              const okPkt = tradeInviteResponse({ ok: true, reason: 0, myName: own, partnerName: inviter.character.name });
              push(inviter, 0x2f39, okPkt);
              push(game, 0x2f39, okPkt);
            } else if (inviter) {
              push(inviter, 0x2f39, p);
            }
          } else if (cmd === 0x2731) {
            const tr = db.trades.get(own);
            const comp = p[17] !== 0;
            const slots = [p.readInt32LE(18), p.readInt32LE(22), p.readInt32LE(26)];
            const gigas = p.readInt32LE(30);
            const botstract = p.readInt32LE(34);
            const side = tr.p1 === own ? 'p1' : 'p2';
            tr[side + 'Complete'] = comp;
            tr.p1Accept = false;
            tr.p2Accept = false;
            tr[side + 'Slots'] = slots;
            tr[side + 'Gigas'] = gigas;
            tr[side + 'Botstract'] = botstract;
            const g1 = findByName(tr.p1), g2 = findByName(tr.p2);
            const offer = (g, s, gg, bb) => ({ items: s.map((idx) => (idx >= 0 ? { id: g.inventory[idx] ?? 0, days: 0, flag: 0 } : { id: 0, days: 0, flag: 0 })), gigas: gg, botstract: bb });
            const o1 = offer(g1, tr.p1Slots, tr.p1Gigas, tr.p1Botstract);
            const o2 = offer(g2, tr.p2Slots, tr.p2Gigas, tr.p2Botstract);
            push(g1, 0x2735, encodeTradeState({ myOffer: o1, oppOffer: o2 }));
            push(g2, 0x2735, encodeTradeState({ myOffer: o2, oppOffer: o1 }));
            push(g1, 0x2736, encodeTradeFlags({ myComplete: tr.p1Complete, myAccept: tr.p1Accept, oppComplete: tr.p2Complete, oppAccept: tr.p2Accept }));
            push(g2, 0x2736, encodeTradeFlags({ myComplete: tr.p2Complete, myAccept: tr.p2Accept, oppComplete: tr.p1Complete, oppAccept: tr.p1Accept }));
          } else if (cmd === 0x2732) {
            const tr = db.trades.get(own);
            const acc = p[17] !== 0;
            if (tr.p1 === own) tr.p1Accept = acc; else tr.p2Accept = acc;
            const g1 = findByName(tr.p1), g2 = findByName(tr.p2);
            push(g1, 0x2736, encodeTradeFlags({ myComplete: tr.p1Complete, myAccept: tr.p1Accept, oppComplete: tr.p2Complete, oppAccept: tr.p2Accept }));
            push(g2, 0x2736, encodeTradeFlags({ myComplete: tr.p2Complete, myAccept: tr.p2Accept, oppComplete: tr.p1Complete, oppAccept: tr.p1Accept }));
            if (tr.p1Accept && tr.p2Accept) {
              const p1Items = tr.p1Slots.filter((s) => s >= 0).map((s) => g1.inventory[s]);
              const p2Items = tr.p2Slots.filter((s) => s >= 0).map((s) => g2.inventory[s]);
              for (const s of tr.p1Slots) if (s >= 0) g1.inventory[s] = 0;
              for (const s of tr.p2Slots) if (s >= 0) g2.inventory[s] = 0;
              for (const id of p2Items) g1.inventory[g1.inventory.indexOf(0)] = id;
              for (const id of p1Items) g2.inventory[g2.inventory.indexOf(0)] = id;
              const nG1 = g1.character.gigas - tr.p1Gigas + tr.p2Gigas;
              const nG2 = g2.character.gigas - tr.p2Gigas + tr.p1Gigas;
              const nB1 = g1.character.botStract - tr.p1Botstract + tr.p2Botstract;
              const nB2 = g2.character.botStract - tr.p2Botstract + tr.p1Botstract;
              db.trades.delete(tr.p1); db.trades.delete(tr.p2);
              push(g1, 0x2733, makeTradeResultBuf({ items: g1.inventory, gigas: nG1, botstract: nB1 }));
              push(g2, 0x2733, makeTradeResultBuf({ items: g2.inventory, gigas: nG2, botstract: nB2 }));
            }
          } else if (cmd === 0x2734) {
            const tr = db.trades.get(own);
            if (tr) {
              const g1 = findByName(tr.p1), g2 = findByName(tr.p2);
              db.trades.delete(tr.p1); db.trades.delete(tr.p2);
              push(g1, 0x2734, Buffer.alloc(17));
              push(g2, 0x2734, Buffer.alloc(17));
            }
          } else if (cmd === 0x2737) {
            const tr = db.trades.get(own);
            const msg = p.toString('latin1').split('\0')[0];
            if (tr && msg) {
              const pkt = Buffer.from(`[${own}] ${msg}\0`, 'latin1');
              push(findByName(tr.p1), 0x2737, pkt);
              push(findByName(tr.p2), 0x2737, pkt);
            }
          } else if (cmd === 0x2b60) {
            pushGuildSync(game);
          } else if (cmd === 0x2b63) {
            const mem = db.members.get(own);
            const list = mem ? [...db.members.entries()].filter(([, m]) => m.guildId === mem.guildId).map(([name, m]) => ({ name, points: m.points })) : [];
            push(game, 0x2f48, encodeGuildMemberList(list));
          } else if (cmd === 0x2b55) {
            const gName = p.subarray(17, 38).toString('latin1').split('\0')[0];
            const id = db.nextGuildId++;
            db.guilds.set(id, { id, name: gName, master: own, createdAt: '2026-11-17', maxMembers: 10, points: 0, rank: 1, notice: '' });
            db.members.set(own, { guildId: id, points: 0 });
            db.requests.set(id, []);
            push(game, 0x2f3a, Buffer.from([1, 0]));
            pushGuildSync(game);
          } else if (cmd === 0x2b62) {
            const tgt = findByName(p.subarray(17, 32).toString('latin1').split('\0')[0]);
            const inv = Buffer.alloc(32);
            inv.write(own, 2, 'latin1');
            push(tgt, 0x2b62, inv);
          } else if (cmd === 0x2f47) {
            const res = decodeTradeInviteResponse(p);
            const inv = findByName(res.targetName);
            if (inv) push(inv, 0x2f47, p);
          } else if (cmd === 0x2b58) {
            const target = p.subarray(21, 36).toString('latin1').split('\0')[0];
            const gid = db.members.get(own).guildId;
            db.members.set(target, { guildId: gid, points: 0 });
            push(game, 0x2f3d, Buffer.from([1, 0]));
            pushGuildSync(game);
            const tgt = findByName(target);
            if (tgt) pushGuildSync(tgt);
          } else if (cmd === 0x2b5c) {
            const mem = db.members.get(own);
            const g = db.guilds.get(mem.guildId);
            g.maxMembers += 10;
            push(game, 0x2f40, Buffer.from([1, 0]));
            pushGuildSync(game);
          } else if (cmd === 0x2b73) {
            const notice = p.subarray(21).toString('latin1').split('\0')[0];
            const g = db.guilds.get(db.members.get(own).guildId);
            g.notice = notice;
            push(game, 0x2f58, Buffer.from([1, 0]));
            pushGuildSync(game);
          } else if (cmd === 0x2b59) {
            const target = p.subarray(21, 36).toString('latin1').split('\0')[0];
            db.members.delete(target);
            push(game, 0x2f3f, Buffer.from([1, 0]));
            pushGuildSync(game);
            const tgt = findByName(target);
            if (tgt) pushGuildSync(tgt);
          } else if (cmd === 0x2b5d) {
            const mem = db.members.get(own);
            db.members.delete(own);
            db.guilds.delete(mem.guildId);
            push(game, 0x2f42, Buffer.from([1, 0]));
            pushGuildSync(game);
          } else if (cmd === 0x2b64) {
            const mem = db.members.get(own);
            push(game, 0x2f49, encodeGuildRequestList(db.requests.get(mem.guildId) ?? []));
          } else if (cmd === 0x2b5a || cmd === 0x2b5b) {
            const applicant = p.subarray(21, 36).toString('latin1').split('\0')[0];
            const gid = db.members.get(own).guildId;
            db.requests.set(gid, (db.requests.get(gid) ?? []).filter((r) => r.name !== applicant));
            if (cmd === 0x2b5a) db.members.set(applicant, { guildId: gid, points: 0 });
            push(game, 0x2f49, encodeGuildRequestList(db.requests.get(gid) ?? []));
            pushGuildSync(game);
          } else if (cmd === 0x271a) {
            const chatType = p.readUInt16LE(4);
            if (chatType === NATIVE_CHAT_TYPE.GUILD) {
              const gid = db.members.get(own)?.guildId;
              for (const peer of pairs) {
                if (db.members.get(peer.character.name)?.guildId === gid) push(peer, 0x271a, p);
              }
            }
          }
        }
      },
    };
  }
  return db;
}

test('guild expansion prevents overlapping fees and preserves the balance on rejection', async t => {
  const sessions = new ClientSessions();
  t.after(() => sessions.close());
  const game = new GameConnection();
  Object.assign(game, { connected: true, ready: true, character: { name: 'Pilot', gigas: 150000 } });
  Object.assign(game.guild, { status: 2, isMaster: true, maxMembers: 10, guildId: 1 });
  sessions.sessions.set('pilot', { token: 'pilot', game, touched: Date.now() });
  const quotes = [];
  game.send = (command, payload) => {
    assert.equal(command, 0x2b5c);
    quotes.push(payload.readUInt32LE(21));
  };
  game.refreshGuild = async () => { game.guild.maxMembers = 20; };
  const respond = bytes => game.emit('frame', { commandId: 0x2f40, payload: Buffer.from(bytes) });

  const expansion = sessions.guildOperation('pilot', 'expand');
  await assert.rejects(sessions.guildOperation('pilot', 'expand'), { code: 'BUSY' });
  respond([1, 0]);
  assert.equal((await expansion).game.character.gigas, 100000);
  const refused = sessions.guildOperation('pilot', 'expand');
  respond([0, 4]);
  await assert.rejects(refused, { code: 'GUILD_REJECTED' });
  assert.equal(game.character.gigas, 100000);
  assert.deepEqual(quotes, [50000, 100000]);
});

test('native UI social/trade/guild listbox layouts and formatters match bots.exe', () => {
  assert.deepEqual(NATIVE_LISTBOX_SPECS.TRADE_CHAT.totalRect, [379, 328, 751, 553]);
  assert.deepEqual(NATIVE_LISTBOX_SPECS.GUILD_INFO_MEMBERS.totalRect, [210, 285, 574, 390]);
  assert.deepEqual(NATIVE_LISTBOX_SPECS.GUILD_REQUESTS.totalRect, [226, 216, 590, 321]);
  assert.equal(NATIVE_LOBBY_CONTEXT_MENU.items.length, 5);
  assert.equal(NATIVE_LOBBY_CONTEXT_MENU.color, '#ffff00');
  assert.equal(getNativeFriendRowText('Alpha', 7), ' Lv7   Alpha');
  assert.equal(getNativeFriendRowColor(true), '#000000');
  assert.equal(getNativeFriendRowColor(false), '#808080');
  assert.equal(getNativeGuildMemberRowText('Leader'), '       Leader');
  assert.equal(getNativeGuildRankRowText(1, 'Leader', 42), '  1   Leader         42 points');
  assert.deepEqual(NATIVE_TRADE_LAYOUT.remainGigasPos, [540, 248]);
  assert.deepEqual(NATIVE_TRADE_LAYOUT.remainBotstractPos, [702, 248]);
  assert.deepEqual(NATIVE_GUILD_POPUP_LAYOUT.infoLinesY, [90, 104, 118, 132, 184, 210]);
  assert.equal(NATIVE_GUILD_POPUP_LAYOUT.inputBackdrop.texture, 'data/ui/ui_060.tga');
  assert.deepEqual(NATIVE_GUILD_POPUP_LAYOUT.inputBackdrop.rect, [186, 167, 614, 432]);
  assert.equal(GUILD_CLIENT_RULES.minLevel, 30);
  assert.equal(GUILD_CLIENT_RULES.createCost, 30000);
  assert.equal(getNativeSectorChatModes({ inGuild: false }).some((m) => m.id === 'guild'), false);
  assert.equal(getNativeSectorChatModes({ inGuild: true }).some((m) => m.id === 'guild'), true);
});

test('friend, trade, guild, and guild-chat wire codecs round-trip native sizes', () => {
  const gChat = encodeChatPacket('[Alpha] Hi', NATIVE_CHAT_TYPE.GUILD);
  assert.equal(gChat.readUInt16LE(4), 5);
  assert.equal(gChat.subarray(6, gChat.length - 1).toString('latin1'), '[Alpha] Hi');

  const fList = encodeFriendListReply(true, 0, [{ name: 'BetaBot', level: 42, online: true }, { name: 'GammaBot', level: 3, online: false }]);
  assert.equal(fList.length, 2 + FRIEND_MAX_ENTRIES * FRIEND_RECORD_SIZE);
  const decodedFriends = decodeFriendList(fList);
  assert.equal(decodedFriends.ok, true);
  assert.deepEqual(decodedFriends.friends, [{ name: 'BetaBot', level: 42, online: true }, { name: 'GammaBot', level: 3, online: false }]);

  assert.equal(friendRequestSimple(1, 'AlphaBot', 'BetaBot').length, 32);
  assert.equal(friendReplyRequest(1, true, 'BetaBot', 'AlphaBot').length, 36);
  const fInv = Buffer.alloc(17); fInv[0] = 1; fInv.write('AlphaBot', 2, 'latin1');
  assert.deepEqual(decodeFriendInvite(fInv), { ok: true, errorCode: 0, requester: 'AlphaBot' });

  assert.equal(tradeInviteRequest(1, 'A', 'B').length, 32);
  assert.equal(tradeCompleteRequest({ myName: 'A', complete: true, slots: [0, -1, -1], gigas: 500, botstract: 20 }).length, 38);
  assert.equal(tradeAcceptRequest({ myName: 'A', accept: true }).length, 18);
  assert.equal(tradeCancelRequest({ myName: 'A' }).length, 17);
  assert.equal(tradeChatPacket('hi').toString('latin1'), 'hi\0');

  const trState = encodeTradeState({
    myOffer: { items: [{ id: 1110100, days: 5, flag: 1 }], gigas: 1500, botstract: 10 },
    oppOffer: { items: [{ id: 1210100, days: 0, flag: 0 }], gigas: 2500, botstract: 5 },
  });
  assert.equal(trState.length, 70);
  const decTr = decodeTradeState(trState);
  assert.equal(decTr.myOffer.items[0].id, 1110100);
  assert.equal(decTr.myOffer.gigas, 1500);
  assert.equal(decTr.oppOffer.items[0].id, 1210100);
  assert.equal(decTr.oppOffer.botstract, 5);
  assert.deepEqual(decodeTradeFlags(encodeTradeFlags({ myComplete: true, oppComplete: true, myAccept: false, oppAccept: true })), {
    myComplete: true, myAccept: false, oppComplete: true, oppAccept: true,
  });
  const trRes = decodeTradeResult(makeTradeResultBuf({ items: [1210100, 0, 0, 0, 0, 0, 0, 0, 0, 0], gigas: 8500, botstract: 15 }));
  assert.equal(trRes.ok, true);
  assert.equal(trRes.items[0], 1210100);
  assert.equal(trRes.gigas, 8500);
  assert.equal(trRes.botstract, 15);

  assert.equal(guildNameRequest(1, 'AlphaBot', 'Titans').length, 38);
  assert.equal(guildIdentityRequest(1, 'AlphaBot', 0).length, 21);
  assert.equal(guildIdentityRequest(1, 'AlphaBot', 0, true).length, 17);
  assert.equal(guildInviteRequest(1, 'AlphaBot', 'BetaBot').length, 32);
  assert.equal(guildInviteResponse({ ok: true, myName: 'BetaBot', inviterName: 'AlphaBot' }).length, 34);
  assert.equal(guildMemberActionRequest(1, 5, 'AlphaBot', 'BetaBot').length, 36);
  assert.equal(guildExpandRequest(1, 5, 'AlphaBot', 50000).length, 25);
  assert.equal(guildNoticeRequest(1, 5, 'AlphaBot', 'Welcome').length, 123);

  const gs = decodeGuildStateReply(encodeGuildStateReply({ guildId: 5, status: 2, isMaster: true, name: 'Titans' }));
  assert.deepEqual(gs, { guildId: 5, status: 2, isMaster: true, name: 'Titans' });
  const gi = decodeGuildInfoReply(encodeGuildInfoReply({ guildId: 5, name: 'Titans', master: 'AlphaBot', createdAt: '2026-11-17', memberCount: 2, maxMembers: 20, points: 99, rank: 1, notice: 'Go!' }));
  assert.equal(gi.name, 'Titans');
  assert.equal(gi.maxMembers, 20);
  assert.equal(gi.notice, 'Go!');
  assert.deepEqual(decodeGuildMemberList(encodeGuildMemberList([{ name: 'AlphaBot', points: 50 }])), [{ name: 'AlphaBot', points: 50 }]);
  assert.deepEqual(decodeGuildRequestList(encodeGuildRequestList([{ name: 'GammaBot', level: 35 }])), [{ name: 'GammaBot', level: 35 }]);
  assert.deepEqual(decodeGuildSimpleResult(Buffer.from([0, 3])), { ok: false, errorCode: 3 });
  assert.equal(GUILD_CREATE_MIN_LEVEL, 30);
  assert.equal(GUILD_CREATE_COST, 30000);
});

test('two-session Friends, Trade, Guild, and Guild Chat flow cleanly via GameConnection and HTTP API', async () => {
  const app = await createApp();
  const sessions = app.sessions;
  const s1 = { token: '1'.repeat(64), username: 'user1', touched: Date.now(), channels: [{ slot: 0, name: 'Open 1' }], channelSlot: 0, game: new GameConnection() };
  const s2 = { token: '2'.repeat(64), username: 'user2', touched: Date.now(), channels: [{ slot: 0, name: 'Open 1' }], channelSlot: 0, game: new GameConnection() };
  s1.game.connected = true; s1.game.ready = true; s1.game.clientNumber = 1;
  s2.game.connected = true; s2.game.ready = true; s2.game.clientNumber = 2;
  s1.game.character = { name: 'AlphaBot', type: 1, level: 35, gigas: 100000, botStract: 50, guild: '' };
  s2.game.character = { name: 'BetaBot', type: 2, level: 32, gigas: 10000, botStract: 20, guild: '' };
  s1.game.inventory = [1110100, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  s2.game.inventory = [1210100, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  s1.game.inventoryMeta = Array.from({ length: 10 }, (_, i) => ({ id: s1.game.inventory[i], days: 0, flag: 0 }));
  s2.game.inventoryMeta = Array.from({ length: 10 }, (_, i) => ({ id: s2.game.inventory[i], days: 0, flag: 0 }));
  sessions.sessions.set(s1.token, s1);
  sessions.sessions.set(s2.token, s2);
  const db = attachFakeServer([s1.game, s2.game]);

  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  const addr = app.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  const callApi = async (token, action, body = {}) => {
    const res = await fetch(`${baseUrl}/api/client/${action}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
        'x-bots-session': token,
      },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    return { status: res.status, json };
  };

  const waitUntil = async (fn, ms = 2000) => {
    const start = Date.now();
    while (!fn()) {
      if (Date.now() - start > ms) throw new Error('Timed out waiting for async event');
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  try {
    // 1. Friends flow
    await assert.rejects(() => s1.game.addFriend('AlphaBot'), /cannot register yourself/i);
    const addPromise = callApi(s1.token, 'friend-add', { name: 'BetaBot' });
    await waitUntil(() => s2.game.friendRequest);
    assert.equal(s2.game.friendRequest?.requester, 'AlphaBot');
    await callApi(s2.token, 'friend-reply', { accept: true });
    const addRes = await addPromise;
    assert.equal(addRes.status, 200);
    assert.equal(addRes.json.game.friends[0].name, 'BetaBot');
    assert.equal(s2.game.friends[0].name, 'AlphaBot');
    await assert.rejects(() => s1.game.addFriend('BetaBot'), /Already registered as a friend/i);
    await callApi(s1.token, 'friend-delete', { name: 'BetaBot' });
    assert.equal(s1.game.friends.length, 0);

    // 2. Trade flow (invite -> accept -> stage -> chat -> atomic swap)
    const invPromise = callApi(s1.token, 'trade-invite', { name: 'BetaBot' });
    await waitUntil(() => s2.game.tradeInvite);
    assert.equal(s2.game.tradeInvite?.sender, 'AlphaBot');
    await callApi(s2.token, 'trade-reply', { accept: true });
    const invRes = await invPromise;
    assert.equal(invRes.status, 200);
    assert.equal(s1.game.trade?.partner, 'BetaBot');
    assert.equal(s2.game.trade?.partner, 'AlphaBot');

    await callApi(s1.token, 'trade-chat', { message: 'Ready to trade' });
    assert.ok(s2.game.trade.chat.includes('[AlphaBot] Ready to trade'));

    await callApi(s1.token, 'trade-stage', { complete: true, slots: [0, -1, -1], gigas: 1000, botstract: 10 });
    await callApi(s2.token, 'trade-stage', { complete: true, slots: [0, -1, -1], gigas: 500, botstract: 5 });
    assert.equal(s1.game.trade.oppComplete, true);
    assert.equal(s1.game.trade.oppOffer.items[0].id, 1210100);

    await callApi(s1.token, 'trade-accept', { accept: true });
    await callApi(s2.token, 'trade-accept', { accept: true });
    assert.equal(s1.game.trade, null);
    assert.equal(s2.game.trade, null);
    assert.equal(s1.game.inventory[0], 1210100);
    assert.equal(s2.game.inventory[0], 1110100);
    assert.equal(s1.game.character.gigas, 99500);
    assert.equal(s2.game.character.gigas, 10500);
    assert.equal(s1.game.character.botStract, 45);
    assert.equal(s2.game.character.botStract, 25);

    // 3. Guild flow (validation -> create -> invite -> chat -> requests -> expand -> notice -> kick -> withdraw)
    await assert.rejects(() => s1.game.createGuild('ab!'), /at least 4 characters|numbers and letters/i);
    await callApi(s1.token, 'guild-create', { name: 'AlphaClan' });
    assert.equal(s1.game.guild.status, 2);
    assert.equal(s1.game.guild.isMaster, true);
    assert.equal(s1.game.character.guild, 'AlphaClan');
    assert.equal(s1.game.character.gigas, 69500);

    const gInvPromise = callApi(s1.token, 'guild-invite', { name: 'BetaBot' });
    await waitUntil(() => s2.game.guildInvite);
    assert.equal(s2.game.guildInvite?.inviter, 'AlphaBot');
    await callApi(s2.token, 'guild-invite-reply', { accept: true });
    await gInvPromise;
    await waitUntil(() => s2.game.guild.status === 2);
    assert.equal(s2.game.guild.status, 2);
    assert.equal(s2.game.character.guild, 'AlphaClan');

    await callApi(s1.token, 'chat', { message: 'Guild hello', mode: 'guild' });
    assert.equal(s2.game.messages.at(-1).color, 5);
    assert.equal(s2.game.messages.at(-1).text, '[AlphaBot] Guild hello');

    await callApi(s1.token, 'guild-expand');
    assert.equal(s1.game.guild.maxMembers, 20);
    await callApi(s1.token, 'guild-notice', { notice: 'Be ready at 9' });
    assert.equal(s1.game.guild.notice, 'Be ready at 9');

    db.requests.get(s1.game.guild.guildId).push({ name: 'GammaBot', level: 40 });
    const reqRes = await callApi(s1.token, 'guild-requests');
    assert.equal(reqRes.json.game.guild.requests[0].name, 'GammaBot');
    await callApi(s1.token, 'guild-request-decide', { name: 'GammaBot', accept: false });
    assert.equal(s1.game.guild.requests.length, 0);

    await callApi(s1.token, 'guild-kick', { name: 'BetaBot' });
    assert.equal(s2.game.guild.status, 0);
    await callApi(s1.token, 'guild-withdraw');
    assert.equal(s1.game.guild.status, 0);
    assert.equal(s1.game.character.guild, '');
  } finally {
    await new Promise((r) => app.close(r));
    sessions.close();
  }
});

test('GameConnection handles native Guild Notice (0x271a color 8), room slot close/kick (0x2f20/0x2f21), Sector whispers, and social event expiry', () => {
  const conn = new GameConnection();
  conn.connected = true;
  conn.ready = true;
  conn.character = { name: 'AlphaBot', level: 10, type: 1 };
  conn.guild = { ...conn.guild, status: 2, name: 'AlphaClan', notice: 'Old notice' };

  // 0x2f45 alone must not synthesize a duplicate guild notice in lobby chat
  const p2f45 = Buffer.alloc(192);
  p2f45[0] = 1;
  p2f45.write('AlphaClan\0', 6, 'latin1');
  p2f45.write('Raid tonight 8pm\0', 80, 'latin1');
  conn.consume({ commandId: 0x2f45, payload: p2f45 });
  assert.equal(conn.messages.length, 0);

  // Server-delivered 0x271a color 8 announces [Guild Notice] once in green
  const noticePkt = encodeChatPacket('[Guild Notice] Raid tonight 8pm', NATIVE_CHAT_TYPE.GUILD_NOTICE);
  conn.consume({ commandId: 0x271a, payload: noticePkt });
  assert.equal(conn.messages.at(-1).color, 8);
  assert.equal(conn.messages.at(-1).text, '[Guild Notice] Raid tonight 8pm');
  assert.equal(conn.guild.notice, 'Raid tonight 8pm');

  // Room enter (0x2729) & exit (0x272e) messages in red (color 2)
  conn.room = { number: 1, ownSlot: 0, players: [{ slot: 0, name: 'AlphaBot', host: true }], closedSlots: [] };
  const p2729 = Buffer.alloc(208);
  p2729[167] = 1; // slot 1
  p2729.write('BetaBot\0', 172, 'latin1');
  conn.consume({ commandId: 0x2729, payload: p2729 });
  assert.equal(conn.messages.at(-1).color, 2);
  assert.equal(conn.messages.at(-1).text, 'BetaBot has entered.');

  // 0x2f20 action 0 closes/opens empty slot 3
  const p2f20Close = Buffer.alloc(10);
  p2f20Close.writeUInt16LE(3, 0);
  p2f20Close.writeUInt16LE(0, 4);
  p2f20Close.writeUInt32LE(1, 6);
  conn.consume({ commandId: 0x2f20, payload: p2f20Close });
  assert.deepEqual(conn.room.closedSlots, [3]);

  // 0x2f21 kicking peer slot 1 removes them and emits red exit notice
  conn.consume({ commandId: 0x2f21, payload: Buffer.from([1, 0, 1, 0]) });
  assert.equal(conn.room.players.some(p => p.slot === 1), false);
  assert.equal(conn.messages.at(-1).color, 2);
  assert.equal(conn.messages.at(-1).text, 'BetaBot has exited.');

  // 0x2f21 kicking self leaves room, refreshes room list (0x2b0a), and sets lastRoomEvent.code === 131
  const sentCmds = [];
  conn.socket = { write: (frame) => sentCmds.push(frame.readUInt16LE(0)) };
  conn.consume({ commandId: 0x2f21, payload: Buffer.from([1, 0, 0, 0]) });
  assert.equal(conn.room, null);
  assert.equal(conn.lastRoomEvent?.type, 'kicked');
  assert.equal(conn.lastRoomEvent?.code, 131);
  assert.equal(sentCmds.includes(0x2b0a), true);

  const p272e = Buffer.alloc(12);
  p272e[2] = 1; // slot 1 exited on another room state
  conn.room = { number: 1, ownSlot: 0, players: [{ slot: 0, name: 'AlphaBot', host: true }, { slot: 1, name: 'BetaBot', host: false }] };
  conn.consume({ commandId: 0x272e, payload: p272e });
  assert.equal(conn.messages.at(-1).color, 2);
  assert.equal(conn.messages.at(-1).text, 'BetaBot has exited.');

  // Sector whisper routing (0x2b44 outbound + 0x2f2b mirrored to sector.chat)
  conn.sector = { phase: 'playing', chat: [] };
  conn.chat('psst', true, 'BetaBot');
  assert.equal(sentCmds.at(-1), 0x2b44);
  const wText = '[BetaBot]Whisper : yo\0';
  const wReply = Buffer.alloc(4 + wText.length);
  wReply[0] = 1;
  wReply.writeUInt16LE(wText.length, 2);
  wReply.write(wText, 4, 'latin1');
  conn.consume({ commandId: 0x2f2b, payload: wReply });
  assert.equal(conn.sector.chat.at(-1).whisper, true);
  assert.equal(conn.sector.chat.at(-1).color, 3);

  // Stale social event expiry in snapshot (>10s)
  conn.lastMemoEvent = { type: 'arrived', at: Date.now() - 15000 };
  conn.lastGuildEvent = { code: 1, at: Date.now() - 15000 };
  conn.lastTradeEvent = { ok: true, at: Date.now() - 15000 };
  conn.lastRoomEvent = { type: 'kicked', code: 131, at: Date.now() - 15000 };
  const snap = conn.snapshot();
  assert.equal(snap.lastMemoEvent, null);
  assert.equal(snap.lastGuildEvent, null);
  assert.equal(snap.lastTradeEvent, null);
  assert.equal(snap.lastRoomEvent, null);
});

test('Add friend uses native 20-second timeout (0x506d40/0x507230) and auto-refuses expired receiver prompt', async () => {
  assert.equal(FRIEND_REQUEST_TIMEOUT_MS, 20000);
  const g1 = new GameConnection();
  const g2 = new GameConnection();
  g1.connected = g1.ready = true;
  g2.connected = g2.ready = true;
  g1.clientNumber = 1;
  g2.clientNumber = 2;
  g1.character = { name: 'AlphaBot', level: 20, gigas: 0, botStract: 0 };
  g2.character = { name: 'BetaBot', level: 20, gigas: 0, botStract: 0 };
  attachFakeServer([g1, g2]);

  const before = Date.now();
  const addPromise = g1.addFriend('BetaBot', { timeoutMs: 80 });
  assert.ok(g2.friendRequest, 'target receives pending friendRequest');
  assert.equal(g2.friendRequest.requester, 'AlphaBot');
  const remaining = g2.friendRequest.expiresAt - before;
  assert.ok(remaining >= 19500 && remaining <= 21000, `expected ~20000ms friend request expiry, got ${remaining}ms`);

  // Sender times out cleanly when target does not reply within timeoutMs
  await assert.rejects(() => addPromise, err => err.code === 'TIMEOUT');

  // Target server-side expiry sends 0x2b24 refusal and clears busy friendRequest state
  g2.expireFriendRequest('AlphaBot');
  assert.equal(g2.friendRequest, null);
  assert.equal(g2.snapshot().friendRequest, null);

  // Subsequent request is not blocked by expired friendRequest and succeeds if accepted
  const addPromise2 = g1.addFriend('BetaBot', { timeoutMs: 1000 });
  assert.equal(g2.friendRequest?.requester, 'AlphaBot');
  await g2.replyFriendRequest(true);
  const updated = await addPromise2;
  assert.equal(updated.some(f => f.name === 'BetaBot'), true);
  g1.close();
  g2.close();
});
