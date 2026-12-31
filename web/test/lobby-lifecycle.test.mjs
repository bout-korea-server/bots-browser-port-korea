import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { ClientSessions, GameConnection } from '../server/client-session.mjs';
import { roomList, lobbyIdentity, SECTOR_NET_SYS_STATE_REPLY } from '../server/native-wire.mjs';
import { RoomMatchRelay } from '../server/ws-relay.mjs';
import { createApp } from '../server.mjs';

test('a room entrant applies already-ready guests from the staged 0x2f20 replay', () => {
  const game = new GameConnection();
  game.character = {name: 'Joiner'};
  const snapshot = Buffer.alloc(1715);
  snapshot.writeUInt16LE(1);
  snapshot.writeUInt16LE(601, 1666);
  snapshot[1706] = 2;
  for (const [slot,name,position] of [[0,'Host',0x70],[1,'ReadyGuest',0x50],[2,'Joiner',0x50]]) {
    const offset = 2 + slot * 208;
    snapshot[offset + 112] = position;
    snapshot[offset + 167] = slot;
    snapshot.write(name, offset + 172, 'ascii');
  }
  game.consume({commandId: 0x2f28, payload: snapshot});
  game.consume({commandId: 0x2f20, payload: Buffer.from([1,0,0,0,1,0,1,0,0,0])});
  assert.equal(game.room.ownSlot, 2);
  assert.deepEqual(game.snapshot().room.players.map(player => player.ready), [true, true, false]);
  game.consume({commandId: 0x2f20, payload: Buffer.from([1,0,0,0,1,0,0,0,0,0])});
  assert.deepEqual(game.snapshot().room.players.map(player => player.ready), [true, false, false]);
});

test('Team and Base host departure preserves the promoted player’s team', () => {
  for (const rule of [1, 3]) {
    for (const commandId of [0x272e, SECTOR_NET_SYS_STATE_REPLY]) {
      const game = new GameConnection();
      game.room = { number: 601, rule, ownSlot: 3, players: [
        { slot: 3, host: false, position: 0x50 },
        { slot: 0, host: true, position: 0x70 },
        { slot: 1, host: false, position: 0x51 },
      ] };
      const payload = commandId === 0x272e
        ? Buffer.from([1, 0, 0, 1, 0, 0x71, 0, 0x50, 0, 0, 0, 0])
        : Buffer.from([0, 0]);
      game.consume({ commandId, payload });
      assert.deepEqual(game.snapshot().room.players.map(({ slot, host, position }) => [slot, host, position]),
        [[3, false, 0x50], [1, true, 0x71]]);
    }
  }
});

test('match relay detaches a room peer after its session is removed or the relay shuts down', () => {
  const sessions = new ClientSessions();
  const relay = new RoomMatchRelay(sessions);
  function addPeer(token, ownSlot) {
    const game = new GameConnection();
    Object.assign(game, { connected: true, room: { number: 10, ownSlot } });
    sessions.sessions.set(token, { token, game, touched: Date.now() });
    const socket = Object.assign(new EventEmitter(), {
      writable: true,
      write() {},
      destroy() { this.destroyed = true; }
    });
    relay.acceptUpgrade({ url: '/api/client/match-ws', headers: {
      host: 'localhost', 'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==', authorization: `Bearer ${token}`
    } }, socket);
    return { game, socket };
  }
  try {
    const host = addPeer('host', 0);
    const guest = addPeer('guest', 1);
    assert.deepEqual(relay.connectedRoomSlots(10), [0, 1]);
    sessions.sessions.delete('guest');
    guest.game.close();
    assert.deepEqual(relay.connectedRoomSlots(10), [0]);
    assert.equal(guest.socket.destroyed, true);
    assert.equal(guest.game.listenerCount('frame'), 0);
    relay.close();
    assert.equal(host.socket.destroyed, true);
    assert.equal(host.game.listenerCount('frame'), 0);
    assert.equal(host.game.listenerCount('closed'), 0);
  } finally {
    sessions.close();
  }
});

test('multi-session isolation allows independent concurrent sessions without collision', async () => {
  const sessions = new ClientSessions();
  try {
    // Manually register two independent sessions
    const s1 = {
      token: 'a'.repeat(64),
      username: 'PlayerAlpha',
      touched: Date.now(),
      channels: [{ slot: 0, name: 'Planet1' }, { slot: 1, name: 'Planet2' }],
      channelSlot: 0,
      game: new GameConnection()
    };
    s1.game.connected = true;
    s1.game.clientNumber = 101;
    s1.game.character = { name: 'AlphaBot', type: 1, level: 5 };

    const s2 = {
      token: 'b'.repeat(64),
      username: 'PlayerBeta',
      touched: Date.now(),
      channels: [{ slot: 0, name: 'Planet1' }, { slot: 1, name: 'Planet2' }],
      channelSlot: 1,
      game: new GameConnection()
    };
    s2.game.connected = true;
    s2.game.clientNumber = 202;
    s2.game.character = { name: 'BetaBot', type: 2, level: 8 };

    sessions.sessions.set(s1.token, s1);
    sessions.sessions.set(s2.token, s2);

    // Verify independent state lookups
    const state1 = sessions.state(s1.token);
    const state2 = sessions.state(s2.token);
    assert.equal(state1.username, 'PlayerAlpha');
    assert.equal(state1.game.character.name, 'AlphaBot');
    assert.equal(state1.mode, 'multi-session');
    assert.equal(state1.token, s1.token);

    assert.equal(state2.username, 'PlayerBeta');
    assert.equal(state2.game.character.name, 'BetaBot');
    assert.equal(state2.mode, 'multi-session');
    assert.equal(state2.token, s2.token);

    // Verify session A logout does NOT affect session B
    sessions.logout(s1.token);
    assert.throws(() => sessions.state(s1.token), { code: 'UNAUTHENTICATED' });
    assert.equal(s1.game.connected, false);

    const state2After = sessions.state(s2.token);
    assert.equal(state2After.username, 'PlayerBeta');
    assert.equal(state2After.game.connected, true);
  } finally {
    sessions.close();
  }
});

test('channel re-selection preserves live connection and switching channels releases previous socket state', async t => {
  const reconnect=t.mock.method(GameConnection.prototype,'openCharacter',async()=>{throw Object.assign(Error('Fixture channel unavailable'),{code:'GAME_UNAVAILABLE'});});
  const sessions = new ClientSessions();
  try {
    const activeGame = new GameConnection();
    activeGame.connected = true;
    let oldSocketDestroyed = false;
    activeGame.socket = {
      destroy: () => { oldSocketDestroyed = true; }
    };

    const session = {
      token: 'c'.repeat(64),
      username: 'Tester',
      touched: Date.now(),
      channels: [{ slot: 0, name: 'ChannelA' }, { slot: 1, name: 'ChannelB' }],
      channelSlot: 0,
      game: activeGame
    };
    sessions.sessions.set(session.token, session);

    // 1. Same-channel re-selection returns existing connection without destroying socket
    const sameState = await sessions.channel(session.token, 0);
    assert.equal(sameState.game.connected, true);
    assert.equal(oldSocketDestroyed, false);
    assert.equal(session.game, activeGame);

    // 2. Invalid channel slot rejects
    await assert.rejects(sessions.channel(session.token, 99), { code: 'INVALID_CHANNEL' });

    // 3. Switching channels cleanly closes the previous connection
    await assert.rejects(sessions.channel(session.token, 1), { code: 'GAME_UNAVAILABLE' });
    assert.equal(reconnect.mock.callCount(),1);
    assert.equal(oldSocketDestroyed, true);
    assert.equal(activeGame.connected, false);
    assert.equal(activeGame.ready, false);
  } finally {
    sessions.close();
  }
});

test('reconnecting after channel disconnect releases dead socket without requiring full relogin', async t => {
  const reconnect=t.mock.method(GameConnection.prototype,'openCharacter',async()=>{throw Object.assign(Error('Fixture channel unavailable'),{code:'GAME_UNAVAILABLE'});});
  const sessions = new ClientSessions();
  try {
    const deadGame = new GameConnection();
    deadGame.connected = false;
    deadGame.ready = false;
    let deadSocketDestroyed = false;
    deadGame.socket = {
      destroy: () => { deadSocketDestroyed = true; }
    };

    const session = {
      token: 'd'.repeat(64),
      username: 'ReconnectUser',
      touched: Date.now(),
      channels: [{ slot: 0, name: 'Channel0' }],
      channelSlot: 0,
      game: deadGame
    };
    sessions.sessions.set(session.token, session);

    // Reconnecting to channel 0 should destroy the dead socket and attempt reconnect without RELOGIN_REQUIRED
    await assert.rejects(sessions.channel(session.token, 0), { code: 'GAME_UNAVAILABLE' });
    assert.equal(reconnect.mock.callCount(),1);
    assert.equal(deadSocketDestroyed, true);
  } finally {
    sessions.close();
  }
});

test('channel switches hold one connection through the staged bye and hello', async t => {
  const sessions = new ClientSessions();
  t.after(() => sessions.close());
  const game = new GameConnection();
  game.connected = true;
  game.ready = true;
  game.character = { name: 'Tester' };
  const sent = [];
  game.send = command => sent.push(command);
  sessions.sessions.set('tester', { token: 'tester', username: 'Tester', game,
    touched: Date.now(), channels: [{ slot: 0 }, { slot: 1 }], channelSlot: 0 });
  const opening = Promise.withResolvers();
  const open = t.mock.method(GameConnection.prototype, 'openCharacter', async function () {
    await opening.promise;
    this.connected = true;
  });

  const switching = sessions.channel('tester', 1);
  assert.deepEqual(sent, [0x2b22]);
  await assert.rejects(sessions.channel('tester', 0), { code: 'BUSY' });
  await assert.rejects(sessions.exitChannel('tester'), { code: 'BUSY' });
  game.emit('frame', { commandId: 0x2f0a, payload: Buffer.from([1, 0]) });
  await assert.rejects(sessions.channel('tester', 1), { code: 'BUSY' });
  opening.resolve();
  const entered = await switching;
  assert.equal(entered.channelSlot, 1);
  assert.equal(entered.game.connected, true);
  assert.equal(game.connected, false);
  assert.equal(open.mock.callCount(), 1);
});

test('native lobby entry sequence reconciles initial 0x2b0a and 0x2b74 handshake then uses pure 0x2b0a for refreshes', async () => {
  const game = new GameConnection();
  const sent = [];
  game.character = { name: 'Pilot456' };
  game.clientNumber = 0x5678;

  game.send = (command, payload) => {
    sent.push({ command, payload });
    if (command === 0x2b74) {
      queueMicrotask(() => game.emit('frame', { commandId: 0x0840, payload: Buffer.from([0x6f]) }));
    } else if (command === 0x2b0a && game.ready) {
      queueMicrotask(() => {
        const reply = Buffer.alloc(290);
        reply.writeUInt16LE(1, 0); // valid room list status
        game.emit('frame', { commandId: 0x2eef, payload: reply });
      });
    }
  };

  // 1. Initial entry: sends native 0x2b0a room list request, then 0x2b74 compatibility trigger
  await game.enterLobby(1, 0);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].command, 0x2b0a);
  assert.deepEqual(sent[0].payload, roomList(0x5678, 0, 1, 'Pilot456'));
  assert.equal(sent[1].command, 0x2b74);
  assert.deepEqual(sent[1].payload, Buffer.from('7856000050696c6f7434353600000000000000', 'hex'));
  assert.equal(game.ready, true);
  assert.equal(game.lobbyMode, 1);
  assert.equal(game.lobbyPage, 0);

  // 2. Subsequent room list refresh (page navigation or tab switch): sends ONLY native 0x2b0a
  sent.length = 0;
  await game.enterLobby(0, 3);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].command, 0x2b0a);
  assert.deepEqual(sent[0].payload, roomList(0x5678, 3, 0, 'Pilot456'));
  assert.equal(game.lobbyMode, 0);
  assert.equal(game.lobbyPage, 3);
});

test('channel exit releases the game connection and retains the authenticated session',async()=>{
  const sessions=new ClientSessions();
  try{
    const game=new GameConnection();
    Object.assign(game,{ready:true,connected:true,clientNumber:0x42,character:{name:'Pilot'}});
    const token='d'.repeat(64);
    sessions.sessions.set(token,{token,username:'Tester',channels:[{slot:0,name:'Alpha Test'}],channelSlot:0,game});
    game.request=async (opcode,payload,reply)=>{
      assert.equal(opcode,0x2b22);
      assert.deepEqual(payload,lobbyIdentity(0x42,'Pilot'));
      assert.equal(reply,0x2f0a);
    };
    const state=await sessions.exitChannel(token);
    assert.equal(state.game,null);
    assert.equal(state.channelSlot,null);
    assert.equal(state.token,token);
    assert.equal(game.connected,false);
  }finally{sessions.close();}
});

test('the Lobby tab loads a complete roster and updates it with native presence events',async()=>{
  const game=new GameConnection();
  Object.assign(game,{ready:true,character:{name:'Pilot'},players:[{name:'Stale',type:3}]});
  const payload=Buffer.alloc(4+3*17);
  payload.writeUInt16LE(1);
  payload.writeUInt16LE(3,2);
  for(const [index,[name,type,status]] of [['PatchBot',1,1],['SurgeBot',2,1],['RamInRoom',3,2]].entries()){
    const offset=4+index*17;
    payload.write(name,offset);
    payload[offset+15]=type;
    payload[offset+16]=status;
  }
  game.request=async (opcode,identity,reply)=>{
    assert.equal(opcode,0x2b26);
    assert.deepEqual(identity,lobbyIdentity(0,'Pilot'));
    assert.equal(reply,0x2ef2);
    game.consume({commandId:reply,payload});
  };
  await game.refreshLobbyRoster();
  assert.deepEqual(game.players,[{name:'PatchBot',type:1},{name:'SurgeBot',type:2}]);
  const presence=Buffer.concat([Buffer.from([1,0]),payload.subarray(38,55)]);
  presence[18]=1;
  game.consume({commandId:0x2727,payload:presence});
  assert.deepEqual(game.players.at(-1),{name:'RamInRoom',type:3});
  game.consume({commandId:0x2ef2,payload:payload.subarray(0,-1)});
  assert.equal(game.players.length,3);
});

test('re-entering lobby after room exit refreshes room list with native 0x2b0a', async () => {
  const game = new GameConnection();
  const sent = [];
  game.character = { name: 'Pilot789' };
  game.clientNumber = 0x9abc;
  game.ready = true;
  game.room = { number: 601, ownSlot: 0, players: [] };

  game.send = (command, payload) => {
    sent.push({ command, payload });
    if (command === 0x2b42) {
      // Room exit acknowledgement (0x272e)
      const ack = Buffer.alloc(12);
      ack[2] = 0; // ownSlot
      queueMicrotask(() => game.emit('frame', { commandId: 0x272e, payload: ack }));
    } else if (command === 0x2b0a && game.ready) {
      const reply = Buffer.alloc(290);
      reply.writeUInt16LE(1, 0);
      queueMicrotask(() => game.emit('frame', { commandId: 0x2eef, payload: reply }));
    }
  };

  await game.leaveRoom();
  assert.equal(game.room, null);
  assert.equal(game.sector, null);
  // Expect leaveRoom (0x2b42) followed by enterLobby refresh (0x2b0a)
  assert.equal(sent[0].command, 0x2b42);
  assert.equal(sent[1].command, 0x2b0a);
  assert.deepEqual(sent[1].payload, roomList(0x9abc, 0, 1, 'Pilot789'));
});

test('session cleanup purges stale sessions beyond 30 minutes without dropping active sessions', () => {
  const sessions = new ClientSessions();
  try {
    const now = Date.now();
    const staleSession = {
      token: 'e'.repeat(64),
      username: 'StaleUser',
      touched: now - 31 * 60 * 1000,
      channels: [],
      game: null
    };
    const activeSession = {
      token: 'f'.repeat(64),
      username: 'ActiveUser',
      touched: now - 5 * 60 * 1000,
      channels: [],
      game: null
    };

    sessions.sessions.set(staleSession.token, staleSession);
    sessions.sessions.set(activeSession.token, activeSession);

    // Call the real cleanupStale method
    const purged = sessions.cleanupStale(now);
    assert.equal(purged, 1);
    assert.equal(sessions.sessions.has(staleSession.token), false);
    assert.equal(sessions.sessions.has(activeSession.token), true);
  } finally {
    sessions.close();
  }
});

test('legacy current setter assigns a default token and preserves session without wiping map', () => {
  const sessions = new ClientSessions();
  try {
    const legacySession = {
      username: 'LegacyTester',
      touched: Date.now(),
      channels: [{ slot: 0, name: 'Planet1' }],
      channelSlot: 0,
      game: null
    };
    sessions.current = legacySession;
    assert.ok(sessions.current);
    assert.equal(sessions.current.username, 'LegacyTester');
    assert.ok(sessions.current.token);
    assert.equal(sessions.sessions.size, 1);

    const state = sessions.state(sessions.current.token);
    assert.equal(state.username, 'LegacyTester');
    assert.equal(state.channelSlot, 0);

    // Setting falsy clears sessions
    sessions.current = null;
    assert.equal(sessions.sessions.size, 0);
    assert.equal(sessions.current, null);
  } finally {
    sessions.close();
  }
});

test('in-flight request aborts immediately with DISCONNECTED when game is closed', async () => {
  const game = new GameConnection();
  game.connected = true;
  game.socket = {
    write: () => {},
    destroy: () => {}
  };

  const pendingPromise = game.request(0x2b0a, Buffer.alloc(0), 0x2eef, 5000);
  // Close connection while request is in-flight
  game.close();

  await assert.rejects(pendingPromise, {
    code: 'DISCONNECTED'
  });
  assert.equal(game.connected, false);
  assert.equal(game.socket, null);
});

test('HTTP API routes respect x-bots-session and Authorization headers independently without cookie leakage', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    // 1. Unauthenticated request without headers
    const unauth = await (await fetch(`${origin}/api/client/state`)).json();
    assert.equal(unauth.authenticated, false);

    // 2. Explicit invalid header token does not fall back to cookie
    const badHeader = await (await fetch(`${origin}/api/client/state`, {
      headers: { 'x-bots-session': 'invalid_token_123' }
    })).json();
    assert.equal(badHeader.authenticated, false);

    // 3. Post to client operations without auth returns 401
    const channelRes = await fetch(`${origin}/api/client/channel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ slot: 0 })
    });
    assert.equal(channelRes.status, 401);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('deleteBot refuses guild/money-item code 0xc4 with native string 120 and clears state on success for channel re-entry', async () => {
  const game = new GameConnection();
  Object.assign(game, {
    ready: true,
    connected: true,
    username: 'Tester',
    clientNumber: 0x42,
    character: { name: 'Pilot' },
    friends: [{ name: 'Buddy', level: 10, online: 1 }],
    guild: { status: 2, name: 'Squad', isMaster: false, members: [] },
  });

  // 1. Refusal with 0x2ee3 [0x00, 0xc4] (-0x3c -> string 120)
  game.request = async (opcode, payload, reply) => {
    assert.equal(opcode, 0x2afb);
    assert.deepEqual(reply, [0x2ee3, 0x2f0a]);
    return { commandId: 0x2ee3, payload: Buffer.from([0x00, 0xc4]) };
  };
  await assert.rejects(() => game.deleteBot(), err => {
    assert.equal(err.code, 'INVENTORY_REJECTED');
    assert.match(err.message, /still in a guild/);
    return true;
  });
  assert.equal(game.character.name, 'Pilot');

  // 2. Success with 0x2ee3 [0x01, 0x00] clears character/friends/guild and allows session channel re-entry
  const sessions = new ClientSessions();
  try {
    game.request = async () => ({ commandId: 0x2ee3, payload: Buffer.from([0x01, 0x00]) });
    const token = 'e'.repeat(64);
    sessions.sessions.set(token, {
      token,
      username: 'Tester',
      channels: [{ slot: 0, name: 'Alpha Test' }],
      channelSlot: 0,
      game,
      touched: Date.now(),
    });
    const afterDelete = await sessions.inventoryOperation(token, 'delete-bot');
    assert.equal(afterDelete.game, null);
    assert.equal(afterDelete.channelSlot, null);
    assert.equal(game.friends.length, 0);
    assert.equal(game.guild.status, 0);
    assert.equal(game.character, null);

    // Re-entering channel immediately after delete-bot opens a fresh GameConnection cleanly
    const origOpen = GameConnection.prototype.openCharacter;
    GameConnection.prototype.openCharacter = async function (username) {
      this.username = username;
      this.connected = true;
      this.character = null;
    };
    try {
      const reentered = await sessions.channel(token, 0);
      assert.equal(reentered.channelSlot, 0);
      assert.ok(reentered.game);
      assert.equal(reentered.game.connected, true);
    } finally {
      GameConnection.prototype.openCharacter = origOpen;
    }
  } finally {
    sessions.close();
  }
});

test('overlapping login from another browser evicts the existing account session and reports overlapping-login', async () => {
  const accounts = new Map([
    ['test', 'secret'],
    ['other', 'pass2'],
  ]);
  const sessions = new ClientSessions({
    loginFn: async ({ username, password }) => {
      const expected = accounts.get(String(username ?? '').toLowerCase());
      if (!expected) return { ok: false, status: 'unknown-user', code: 2 };
      if (expected !== password) return { ok: false, status: 'incorrect-password', code: 1 };
      return { ok: true, status: 'success', code: 0 };
    },
    discoverChannelsFn: async () => ({ channels: [{ slot: 0, name: 'Open 1', players: 0, minLevel: 1, maxLevel: 255 }] }),
    accountAdmin: { isAccountGm: async () => false },
  });
  const server = await createApp({ sessions });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    // 1. Browser 1 logs into 'test', Browser 3 logs into 'other'
    const b1 = await sessions.login('test', 'secret');
    const b3 = await sessions.login('other', 'pass2');
    assert.equal(b1.login.ok, true);
    assert.equal(b3.login.ok, true);

    // Attach an active game connection to Browser 1
    const game1 = new GameConnection();
    game1.connected = true;
    let game1Closed = false;
    game1.socket = { destroy() { game1Closed = true; } };
    sessions.sessions.get(b1.token).game = game1;

    // 2. Wrong password from Browser 2 must NOT evict Browser 1
    const badAttempt = await sessions.login('test', 'wrong');
    assert.equal(badAttempt.login.ok, false);
    assert.equal(sessions.sessions.has(b1.token), true);
    assert.equal(game1.connected, true);
    assert.equal(game1Closed, false);

    // 3. Valid login from Browser 2 (even with different casing 'TEST') evicts Browser 1
    const b2 = await sessions.login('TEST', 'secret');
    assert.equal(b2.login.ok, true);
    assert.notEqual(b2.token, b1.token);
    assert.equal(sessions.sessions.has(b1.token), false);
    assert.equal(sessions.sessions.has(b2.token), true);
    assert.equal(sessions.sessions.has(b3.token), true);
    assert.equal(game1.connected, false);
    assert.equal(game1Closed, true);

    // 4. HTTP /api/client/state and POST endpoints inform Browser 1 why it was logged out
    const state1 = await (await fetch(`${origin}/api/client/state`, {
      headers: { 'x-bots-session': b1.token },
    })).json();
    assert.equal(state1.authenticated, false);
    assert.equal(state1.reason, 'overlapping-login');

    const post1 = await fetch(`${origin}/api/client/channel`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', 'x-bots-session': b1.token },
      body: JSON.stringify({ slot: 0 }),
    });
    assert.equal(post1.status, 401);
    const post1Body = await post1.json();
    assert.equal(post1Body.reason, 'overlapping-login');

    // Browser 2 and Browser 3 remain authenticated
    const state2 = await (await fetch(`${origin}/api/client/state`, {
      headers: { 'x-bots-session': b2.token },
    })).json();
    assert.equal(state2.authenticated, true);
    assert.equal(state2.username, 'TEST');

    // 5. Concurrent overlapping logins for the same account serialize to exactly one active session
    const [rA, rB] = await Promise.all([
      sessions.login('test', 'secret'),
      sessions.login('test', 'secret'),
    ]);
    assert.equal(rA.login.ok, true);
    assert.equal(rB.login.ok, true);
    const activeTestSessions = [...sessions.sessions.values()].filter(s => s.username.toLowerCase() === 'test');
    assert.equal(activeTestSessions.length, 1);

    // 6. Eviction records expire with cleanupStale
    sessions.cleanupStale(Date.now() + 31 * 60 * 1000);
    assert.equal(sessions.evictionReason(b1.token), null);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('lobby accepts pages 0..99 (past page 10) and rejects out-of-range pages', async () => {
  const sessions = new ClientSessions();
  try {
    const token = 'a'.repeat(64);
    const requested = [];
    const game = {
      connected: true,
      async enterLobby(mode, page) { requested.push({ mode, page }); },
      snapshot() { return { connected: true, lobbyMode: requested.at(-1)?.mode ?? 1, lobbyPage: requested.at(-1)?.page ?? 0 }; },
      close() {},
    };
    sessions.sessions.set(token, { token, username: 'PageTester', touched: Date.now(), channels: [], game });

    await sessions.lobby(token, 1, 10);
    await sessions.lobby(token, 1, 15);
    await sessions.lobby(token, 1, 99);
    assert.deepEqual(requested, [
      { mode: 1, page: 10 },
      { mode: 1, page: 15 },
      { mode: 1, page: 99 },
    ]);

    await assert.rejects(() => sessions.lobby(token, 1, 100), /Invalid lobby page/);
    await assert.rejects(() => sessions.lobby(token, 1, -1), /Invalid lobby page/);
  } finally {
    sessions.close();
  }
});

test('recordSectorLoadedSlot synchronizes loadedSlots across peers in the same room and run', () => {
  const sessions = new ClientSessions();
  try {
    const mk = (token, slot) => {
      const game = {
        connected: true,
        room: { number: 42, ownSlot: slot, players: [{ slot: 0, name: 'Host' }, { slot: 1, name: 'Guest' }] },
        sector: { number: 42, run: 9001, phase: 'loading', loadedSlots: [] },
        snapshot() { return { connected: true, room: this.room, sector: this.sector }; },
        close() {},
      };
      sessions.sessions.set(token, { token, username: 'User' + slot, touched: Date.now(), channels: [], game });
      return game;
    };
    const host = mk('1'.repeat(64), 0);
    const guest = mk('2'.repeat(64), 1);

    assert.deepEqual(sessions.recordSectorLoadedSlot(42, 9001, 1), [1]);
    assert.deepEqual(host.sector.loadedSlots, [1]);
    assert.deepEqual(guest.sector.loadedSlots, [1]);

    assert.deepEqual(sessions.recordSectorLoadedSlot(42, 9001, 0), [0, 1]);
    assert.deepEqual(host.sector.loadedSlots, [0, 1]);
    assert.deepEqual(guest.sector.loadedSlots, [0, 1]);
  } finally {
    sessions.close();
  }
});
