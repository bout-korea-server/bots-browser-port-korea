import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import {
  createWhisperSession,
  parseChatCommand,
  resolveLobbyRecipient,
  buildChatRecipientOptions,
  formatWhisperDisplay,
  extractReplyTarget,
  filterChatEntries,
} from '../src/chat-whisper.js';
import { createSectorChat, SECTOR_CHAT_MAX_LENGTH } from '../src/sector-chat.js';
import { encodeChatWhisper, decodeChatWhisper } from '../server/native-wire.mjs';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { RoomMatchRelay, WsFrameParser } from '../server/ws-relay.mjs';

function makeMockDomNode(tag) {
  const listeners = new Map();
  const node = {
    tagName: tag.toUpperCase(),
    style: {},
    children: [],
    dataset: {},
    attributes: {},
    className: '',
    hidden: false,
    value: '',
    maxLength: 0,
    textContent: '',
    focused: false,
    append(...items) {
      for (const item of items) {
        item.parentNode = node;
        node.children.push(item);
      }
    },
    replaceChildren(...items) {
      node.children = [];
      node.append(...items);
    },
    setAttribute(k, v) { node.attributes[k] = String(v); },
    getAttribute(k) { return node.attributes[k]; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(ev) {
      for (const fn of listeners.get(ev.type) ?? []) fn(ev);
    },
    contains(target) {
      let cur = target;
      while (cur) { if (cur === node) return true; cur = cur.parentNode; }
      return false;
    },
    focus() { node.focused = true; },
    setSelectionRange() {},
    classList: {
      _set: new Set(),
      toggle(c, on) { if (on) this._set.add(c); else this._set.delete(c); },
      contains(c) { return this._set.has(c); },
    },
    clientHeight: 60,
    scrollHeight: 60,
    scrollTop: 0,
  };
  return node;
}

test('ws-relay pushes real-time 0x2f2b whispers in Lobby/Room and compact patches in authoritative matches', () => {
  const sessions = new ClientSessions();
  const relay = new RoomMatchRelay(sessions);
  const frames = [];
  const parser = new WsFrameParser();
  const game = new GameConnection();
  Object.assign(game, {
    connected: true,
    ready: true,
    character: { name: 'Receiver' },
  });
  const token = 'whisper-relay-token';
  sessions.sessions.set(token, { token, username: 'recvuser', game, touched: Date.now() });

  let handshakeDone = false;
  const socket = Object.assign(new EventEmitter(), {
    writable: true,
    write(chunk) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (!handshakeDone) {
        const sep = buf.indexOf('\r\n\r\n');
        if (sep >= 0) {
          handshakeDone = true;
          const rest = buf.subarray(sep + 4);
          if (rest.length) {
            for (const f of parser.push(rest)) {
              if (f.opcode === 0x1) frames.push(JSON.parse(f.payload.toString('utf8')));
            }
          }
        }
        return;
      }
      for (const f of parser.push(buf)) {
        if (f.opcode === 0x1) frames.push(JSON.parse(f.payload.toString('utf8')));
      }
    },
    destroy() { this.destroyed = true; },
  });

  try {
    relay.acceptUpgrade({
      url: '/api/client/match-ws',
      headers: {
        host: 'localhost',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        authorization: `Bearer ${token}`,
      },
    }, socket);

    frames.length = 0;

    // 1. Incoming whisper in Lobby must trigger state-event immediately
    const whisperLine = Buffer.from('[SenderBot]Whisper : hey there\0', 'latin1');
    const whisperPayload = Buffer.concat([Buffer.from([1, 0, whisperLine.length & 255, whisperLine.length >> 8]), whisperLine]);
    game.consume({ commandId: 0x2f2b, payload: whisperPayload });
    game.emit('frame', { commandId: 0x2f2b, payload: whisperPayload });

    const lobbyEvent = frames.find(f => f.type === 'state-event' && f.commandId === 0x2f2b);
    assert.ok(lobbyEvent, 'ws-relay must push 0x2f2b state-event in Lobby/Room');
    assert.equal(lobbyEvent.state.game.messages.at(-1).text, '[SenderBot]Whisper : hey there');
    assert.equal(lobbyEvent.state.game.messages.at(-1).sender, 'SenderBot');

    // 2. Incoming whisper in an authoritative Sector match must push compact match-state-patch
    frames.length = 0;
    game.room = { number: 601, ownSlot: 0, players: [{ slot: 0, name: 'Receiver' }] };
    game.sector = { run: 1, phase: 'playing', chat: [] };
    relay.matchAuthority = {
      isPeerInAuthoritativeMatch: () => true,
      onGameFrame: () => {},
    };
    const matchLine = Buffer.from('[FriendBot]Whisper : behind you\0', 'latin1');
    const matchPayload = Buffer.concat([Buffer.from([1, 0, matchLine.length & 255, matchLine.length >> 8]), matchLine]);
    game.consume({ commandId: 0x2f2b, payload: matchPayload });
    game.emit('frame', { commandId: 0x2f2b, payload: matchPayload });

    const matchPatch = frames.find(f => f.type === 'match-state-patch' && f.commandId === 0x2f2b);
    assert.ok(matchPatch, 'ws-relay must push 0x2f2b match-state-patch during authoritative matches');
    assert.equal(matchPatch.sector.chat.at(-1).text, '[FriendBot]Whisper : behind you');
    assert.equal(matchPatch.sector.chat.at(-1).sender, 'FriendBot');
    assert.equal(matchPatch.sector.chat.at(-1).whisper, true);
  } finally {
    relay.close();
    sessions.close();
  }
});

test('GameConnection matches outgoing whisper recipients, preserves Sector error classification, and matches waitForChatEcho', async () => {
  const game = new GameConnection();
  Object.assign(game, {
    connected: true,
    socket: {},
    ready: true,
    character: { name: 'Alice' },
    room: { number: 601, ownSlot: 0, players: [{ slot: 0, name: 'Alice' }] },
    sector: { run: 1, phase: 'playing', chat: [] },
  });
  const sent = [];
  game.send = (opcode, payload) => sent.push({ opcode, payload });

  // Send whisper to Bobby -> wire payload stays 100% native
  const expected = game.chat('ready?', true, 'Bobby', 'whisper');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].opcode, 0x2b44);
  assert.deepEqual(sent[0].payload, encodeChatWhisper('Alice', 'Bobby', 'ready?'));

  // Start waitForChatEcho; an unrelated incoming whisper from Carol must NOT resolve Alice's wait
  let resolved = false;
  const waitPromise = game.waitForChatEcho(expected, 1000).then(() => { resolved = true; });
  const carolLine = Buffer.from('[Carol]Whisper : unrelated\0', 'latin1');
  const carolPayload = Buffer.concat([Buffer.from([1, 0, carolLine.length & 255, carolLine.length >> 8]), carolLine]);
  game.consume({ commandId: 0x2f2b, payload: carolPayload });
  game.emit('frame', { commandId: 0x2f2b, payload: carolPayload });
  await Promise.resolve();
  assert.equal(resolved, false, 'unrelated incoming whisper must not resolve sender waitForChatEcho');
  assert.equal(game.messages.at(-1).sender, 'Carol');
  assert.equal(game.messages.at(-1).recipient, undefined);

  // Now Alice's own echo arrives -> resolves waitForChatEcho and attaches recipient: 'Bobby'
  const echoLine = Buffer.from('[Alice]Whisper : ready?\0', 'latin1');
  const echoPayload = Buffer.concat([Buffer.from([1, 0, echoLine.length & 255, echoLine.length >> 8]), echoLine]);
  game.consume({ commandId: 0x2f2b, payload: echoPayload });
  game.emit('frame', { commandId: 0x2f2b, payload: echoPayload });
  await waitPromise;
  assert.equal(resolved, true);
  assert.equal(game.messages.at(-1).sender, 'Alice');
  assert.equal(game.messages.at(-1).recipient, 'Bobby');
  assert.equal(game.sector.chat.at(-1).sender, 'Alice');
  assert.equal(game.sector.chat.at(-1).recipient, 'Bobby');
  assert.equal(game.sector.chat.at(-1).whisper, true);

  // Offline error [0, 0x6b] must be mirrored to Sector as color: 4, whisperError: true (NOT whisper: true)
  const offlinePayload = Buffer.from([0, 0x6b, 0, 0]);
  assert.deepEqual(decodeChatWhisper(offlinePayload), {
    color: 4,
    text: 'This player is not logged in.',
    whisperError: true,
  });
  game.consume({ commandId: 0x2f2b, payload: offlinePayload });
  const sectorErr = game.sector.chat.at(-1);
  assert.equal(sectorErr.color, 4);
  assert.equal(sectorErr.whisperError, true);
  assert.equal(sectorErr.whisper, undefined);
});

test('chat-whisper helpers parse slash commands, resolve empty boxes cleanly, format outgoing direction, and filter errors visibly', () => {
  // Slash commands
  assert.deepEqual(parseChatCommand('/w Bob hey there'), {
    kind: 'send', mode: 'whisper', recipient: 'Bob', message: 'hey there',
  });
  assert.deepEqual(parseChatCommand('/whisper Bob'), {
    kind: 'target', mode: 'whisper', recipient: 'Bob',
  });
  assert.deepEqual(parseChatCommand('/w'), {
    kind: 'error', message: 'Usage: /w <player> <message>',
  });
  assert.deepEqual(parseChatCommand('/r sounds good', { lastTarget: 'Bob' }), {
    kind: 'send', mode: 'whisper', recipient: 'Bob', message: 'sounds good',
  });
  assert.deepEqual(parseChatCommand('/r', { lastTarget: 'Bob' }), {
    kind: 'target', mode: 'whisper', recipient: 'Bob',
  });
  assert.deepEqual(parseChatCommand('/r hi', { lastTarget: '' }), {
    kind: 'error', message: 'No recent whisper to reply to.',
  });
  assert.deepEqual(parseChatCommand('/all hello all'), {
    kind: 'send', mode: 'all', recipient: null, message: 'hello all',
  });
  assert.deepEqual(parseChatCommand('/g hi guild', { inGuild: true }), {
    kind: 'send', mode: 'guild', recipient: null, message: 'hi guild',
  });
  assert.deepEqual(parseChatCommand('/g hi guild', { inGuild: false }), {
    kind: 'error', message: 'Join a guild before using Guild chat',
  });
  assert.deepEqual(parseChatCommand('@gmcmd'), { kind: 'plain', message: '@gmcmd' });
  assert.deepEqual(parseChatCommand('hello world'), { kind: 'plain', message: 'hello world' });

  // Recipient resolution: empty box defaults cleanly to All (never broken Whisper)
  assert.deepEqual(resolveLobbyRecipient('', { lastTarget: 'Bob', inGuild: true }), { mode: 'all', recipient: null });
  assert.deepEqual(resolveLobbyRecipient('All', { lastTarget: 'Bob', inGuild: true }), { mode: 'all', recipient: null });
  assert.deepEqual(resolveLobbyRecipient('Guild', { lastTarget: 'Bob', inGuild: true }), { mode: 'guild', recipient: null });
  assert.deepEqual(resolveLobbyRecipient('Guild', { lastTarget: 'Bob', inGuild: false }), { mode: 'whisper', recipient: 'Guild' });
  assert.deepEqual(resolveLobbyRecipient('Whisper', { lastTarget: 'Bob', inGuild: true }), { mode: 'whisper', recipient: 'Bob' });
  assert.deepEqual(resolveLobbyRecipient('Whisper', { lastTarget: '', inGuild: true }), { mode: 'whisper', recipient: null });
  assert.deepEqual(resolveLobbyRecipient('Carol', { lastTarget: 'Bob', inGuild: true }), { mode: 'whisper', recipient: 'Carol' });

  // Dropdown options: Recent -> Room -> Online Friends -> Offline Friends, deduplicated, self excluded
  const options = buildChatRecipientOptions({
    ownName: 'Alice',
    inGuild: true,
    recentPartners: ['Stranger', 'Alice'],
    roomPlayers: [{ name: 'Alice' }, { name: 'RoomMate' }, { name: 'Stranger' }],
    friends: [
      { name: 'OffFriend', online: false },
      { name: 'OnFriend', online: true },
      { name: 'RoomMate', online: true },
    ],
  });
  assert.deepEqual(options.map(o => o.label), ['All', 'Whisper', 'Guild', 'Stranger', 'RoomMate', 'OnFriend', 'OffFriend']);

  // Outgoing whisper display formatting & reply target extraction
  const outgoing = { color: 3, text: '[Alice]Whisper : ready?', sender: 'Alice', recipient: 'Bob', whisper: true };
  const incoming = { color: 3, text: '[Bob]Whisper : yup', sender: 'Bob', whisper: true };
  const offline = { color: 4, text: 'This player is not logged in.', whisperError: true };
  assert.equal(formatWhisperDisplay(outgoing, 'Alice'), '[To Bob]Whisper : ready?');
  assert.equal(formatWhisperDisplay(incoming, 'Alice'), '[Bob]Whisper : yup');
  assert.equal(extractReplyTarget(outgoing, 'Alice'), 'Bob');
  assert.equal(extractReplyTarget(incoming, 'Alice'), 'Bob');
  assert.equal(extractReplyTarget(offline, 'Alice'), null);
  assert.equal(extractReplyTarget({ color: 0, text: '[Alice] public' }, 'Alice'), null);

  // Filter keeps whisperError visible under Whisper filter
  const log = [
    { color: 0, text: '[Bob] hi all' },
    { color: 5, text: '[Bob] hi guild' },
    incoming,
    offline,
  ];
  assert.deepEqual(filterChatEntries(log, 'whisper'), [incoming, offline]);
  assert.deepEqual(filterChatEntries(log, 'guild'), [log[1]]);
  assert.deepEqual(filterChatEntries(log, 'all'), log);
});

test('WhisperSession tracks incoming whispers without double-counting identical repeated lines', () => {
  const session = createWhisperSession();
  const msg1 = { color: 3, text: '[Bob]Whisper : hi', sender: 'Bob', whisper: true };
  const first = session.ingestMessages([msg1], { ownName: 'Alice' });
  assert.equal(first.newIncomingCount, 1);
  assert.equal(session.lastTarget, 'Bob');
  assert.deepEqual(session.recentPartners, ['Bob']);

  // Re-ingesting the same array does NOT re-trigger
  const dup = session.ingestMessages([msg1], { ownName: 'Alice' });
  assert.equal(dup.newIncomingCount, 0);

  // A second identical whisper from Bob DOES trigger once
  const second = session.ingestMessages([msg1, { ...msg1 }], { ownName: 'Alice' });
  assert.equal(second.newIncomingCount, 1);

  // Self name is ignored
  assert.equal(session.recordPartner('alice', 'Alice'), false);
  assert.equal(session.lastTarget, 'Bob');

  session.reset();
  assert.equal(session.lastTarget, '');
  assert.deepEqual(session.recentPartners, []);
});

test('Sector chat supports incoming non-friend reply, clickable whisper lines, /w & /r, and Guild-to-whisper visibility', async t => {
  const prevDoc = globalThis.document;
  t.after(() => { globalThis.document = prevDoc; });
  globalThis.document = { createElement: tag => makeMockDomNode(tag), activeElement: null };

  const sharedSession = createWhisperSession();
  const sent = [];
  const errors = [];
  const cues = [];
  const mount = makeMockDomNode('div');
  const chat = createSectorChat(mount, {
    inGuild: true,
    ownName: 'Alice',
    whisperSession: sharedSession,
    getTargets: () => ({ inGuild: true, names: ['Wingmate'] }),
    onSend: (message, mode, recipient) => sent.push({ message, mode, recipient }),
    onOpen: () => {},
    onClose: () => {},
    onError: err => errors.push(err.message),
    onWhisperReceived: sender => cues.push(sender),
  });

  const root = mount.children[0];
  const history = root.children.find(c => c.className === 'sector-chat-history');
  const modeRoot = root.children.find(c => c.className === 'sector-chat-mode');
  const input = root.children.find(c => c.className === 'sector-chat-input');
  const [field, , menu] = modeRoot.children;
  const enter = { code: 'Enter', isComposing: false, repeat: false, preventDefault() {} };

  // 1. Live incoming whisper from an outsider (neither friend nor room player)
  chat.update([
    { sequence: 1, text: '[Outsider]Whisper : join after?', sender: 'Outsider', color: 3, whisper: true },
  ]);
  assert.deepEqual(cues, ['Outsider']);
  assert.equal(sharedSession.lastTarget, 'Outsider');

  // Outsider now appears in the dropdown automatically
  field.onclick();
  assert.ok(menu.children.length >= 5);
  assert.equal(menu.children[3].getAttribute('aria-label'), 'Outsider');
  field.onclick(); // close menu

  // 2. Reply via /r while in Guild mode: normal message in Guild goes to Guild, /r whispers Outsider & exposes whisper
  field.onclick();
  menu.children[2].onclick(); // Guild
  chat.keydown(enter);
  input.value = 'guild msg';
  chat.keydown(enter);
  await Promise.resolve();
  assert.deepEqual(sent.at(-1), { message: 'guild msg', mode: 'guild', recipient: null });

  chat.keydown(enter);
  input.value = '/r sure thing';
  input.dispatchEvent({ type: 'input' });
  assert.equal(input.maxLength, SECTOR_CHAT_MAX_LENGTH + 20);
  chat.keydown(enter);
  await Promise.resolve();
  assert.deepEqual(sent.at(-1), { message: 'sure thing', mode: 'whisper', recipient: 'Outsider' });
  // Switching out of Guild filter makes Outsider's whisper visible again
  assert.equal(history.children[0].hidden, false);

  // 3. Own outgoing whisper formats as [To Outsider]Whisper : sure thing and is clickable
  chat.update([
    { sequence: 2, text: '[Alice]Whisper : sure thing', sender: 'Alice', recipient: 'Outsider', color: 3, whisper: true },
  ]);
  assert.equal(history.children[1].textContent, '[To Outsider]Whisper : sure thing');
  history.children[1].onclick();
  assert.equal(chat.getMode(), 'whisper:Outsider');
  assert.equal(input.hidden, false);

  // 4. /w <name> <msg> sends directly and /w <self> blocks cleanly inline
  input.value = '/w Wingmate watch mid';
  chat.keydown(enter);
  await Promise.resolve();
  assert.deepEqual(sent.at(-1), { message: 'watch mid', mode: 'whisper', recipient: 'Wingmate' });

  chat.keydown(enter);
  input.value = '/w Alice nope';
  chat.keydown(enter);
  assert.equal(errors.at(-1), 'You cannot whisper to yourself!');
  assert.equal(history.children.at(-1).className, 'sector-chat-error-line');

  // 5. Server offline error renders as error line and remains visible on Whisper filter
  field.onclick();
  menu.children[1].onclick(); // Whisper filter
  chat.update([
    { sequence: 3, text: 'This player is not logged in.', color: 4, whisperError: true },
  ]);
  assert.equal(history.children.at(-1).className, 'sector-chat-error-line');
  assert.equal(history.children.at(-1).hidden, false);
});
