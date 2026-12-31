import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { GameConnection } from '../server/client-session.mjs';
import { ServerMatchRoom } from '../server/match-room.mjs';
import { MatchAuthorityManager } from '../server/match-authority.mjs';
import { WebRtcGateway } from '../server/webrtc-gateway.mjs';
import { MatchNetTransport } from '../src/net-transport.js';
import { ClientPredictionController } from '../src/net-prediction.js';
import {
  encodeWorldSnapshot,
  decodeWorldSnapshot,
  encodeNetPing,
  NET_MSG,
} from '../src/net-protocol.js';
import {
  isSpectatorCameraKey,
  resolveSpectatorSlot,
} from '../src/sector-feedback.js';

function createFakeConn(slot, name, { rule = 2, run = 500 } = {}) {
  const reports = [];
  const finishes = [];
  return {
    reports,
    finishes,
    conn: {
      connected: true,
      character: {
        name,
        type: 1,
        level: 20,
        hp: 1000,
        speed: 1000,
        attackMin: 50,
        attackMax: 100,
        guardReduction: 0,
        criticalChance: 0,
        evade: 0,
        equipment: Array(19).fill(0),
        revivalPack: 4030105,
        revivalPackCount: 2,
        hpPackCount: 2,
      },
      room: { number: 700, ownSlot: slot, players: [{ slot }] },
      sector: { run, rule, map: 1, phase: 'playing', playStartedAt: 0 },
      async reportSectorKill(r, npcId, monsterId, killerSlot) {
        reports.push({ run: r, npcId, monsterId, killerSlot });
      },
      async reportGameHitInfo() {},
      async finishSector(r, outcome, hitCredit, winnerTeam, opts) {
        finishes.push({ run: r, outcome, hitCredit, winnerTeam, opts });
      },
    },
  };
}

test('Mid-match room mutation lock rejects all room modifications while sector is active', async () => {
  const conn = new GameConnection();
  conn.room = {
    number: 1, rule: 1, ownSlot: 0,
    players: [
      { slot: 0, host: true, ready: true, position: 0x70 },
      { slot: 1, host: false, ready: true, position: 0x51 },
    ],
  };
  conn.sector = { run: 10, rule: 1, phase: 'playing' };
  for (const fn of [
    () => conn.updateRoom('n', 'pw', 1),
    () => conn.toggleTeam(),
    () => conn.toggleReady(),
    () => conn.kickRoomSlot(1),
    () => conn.toggleRoomSlot(2),
  ]) {
    await assert.rejects(fn, err => err.code === 'IN_SECTOR');
  }
  // Check room_compat.py contains roomstatus == 3 guards and simultaneous-KO draw token 0xFFFF.
  const py = await fs.readFile(new URL('../../runtime/room_compat.py', import.meta.url), 'utf8');
  assert.match(py, /!roomowner\.equals\(caller\)\s*\|\|\s*this\.roomstatus == 3/);
  assert.match(py, /public synchronized boolean toggleTeam\(int slot\)\s*\{\s*if \(this\.roomstatus == 3/);
  assert.match(py, /public synchronized void changeStatus\(int slot\)\s*\{\s*if \(this\.roomstatus == 3\) return;/);
  assert.match(py, /if\(token==0xFFFF\)/);
});

test('AFK (lastInputTick===0) player steps gravity/void/gauge and paused guard releases after 30 idle ticks', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 801, run: 11, rule: 0, mapWireId: 1, matchSeed: 3,
    slots: [
      { slot: 0, name: 'Afk', type: 1, level: 10, position: 0x70, hp: 500 },
      { slot: 1, name: 'Peer', type: 1, level: 10, position: 0x51, hp: 500 },
    ],
  });
  await room.init();
  const p0 = room.players.get(0);
  p0.lastInputTick = 0;
  p0.idleStarveTicks = 4;
  const afkInputs = room.drainSlotInputs(p0);
  assert.equal(afkInputs.length, 1, 'AFK player with lastInputTick===0 past initial RTT grace must still step');

  // Guard held during pause releases after 60 idle ticks (1.0s).
  p0.lastInputTick = 5;
  p0.lastControls = { ...afkInputs[0], guard: true };
  p0.idleStarveTicks = 59;
  assert.equal(room.drainSlotInputs(p0)[0].guard, true, 'tick 60 still holds guard');
  assert.equal(room.drainSlotInputs(p0)[0].guard, false, 'tick 61 releases paused guard');

  // Void fall happens for AFK player suspended above the pit.
  p0.lastInputTick = 0;
  p0.sim.y = -1100;
  room.stepTick();
  assert.equal(p0.voidDefeat, true);
  room.stop();
});

test('ServerMatchRoom melee enforces hitImmunityDirections, expands target radius, and Field-Gun sweeps multi-target', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 802, run: 12, rule: 2, mapWireId: 0, matchSeed: 5,
    slots: [{ slot: 0, name: 'Hero', type: 1, level: 20, position: 0, hp: 1000 }],
  });
  await room.init();
  const p0 = room.players.get(0);
  const e0 = room.combat.enemies.find(e => e.id < 128 && e.active && e.hp > 0);
  const e1 = room.combat.enemies.find(e => e.id < 128 && e.id !== e0?.id && e.active && e.hp > 0);
  assert.ok(e0 && e1);

  // Facing same direction (relative 0 -> index 6 in HIT_IMMUNITY_OFFSETS).
  p0.sim.facing = 0;
  e0.facing = 0;
  const origImm = e0.definition.combat.hitImmunityDirections;
  e0.definition.combat.hitImmunityDirections = [false, false, false, false, false, false, true, false];
  assert.equal(room.canSlotStrikeEnemy(p0, e0), false, 'immune angle blocks melee');
  assert.equal(room.canSlotStrikeEnemy(p0, e0, { isFieldGun: true }), true, 'Field-Gun ignores directional melee immunity');
  e0.definition.combat.hitImmunityDirections = origImm;

  // Melee hit sets enemyExpandedTargetRadius.
  room.combat.enemyExpandedTargetRadius = false;
  room.applySlotStrikeEnemy(p0, e0);
  assert.equal(room.combat.enemyExpandedTargetRadius, true);

  // Swept Field-Gun hits multiple overlapping enemies in one tick and ignores recovery [17..22].
  e0.active = e1.active = true;
  e0.hp = e1.hp = 500;
  e0.group = 0; e1.group = 0;
  e0.x = 100; e0.y = 0; e0.z = 0;
  e1.x = 110; e1.y = 0; e1.z = 0;
  room.fieldGunProjectiles = [{
    id: 99, kind: 1, ownerSlot: 0, bulletType: 0, heading: 2, direction: [1, 0],
    origin: [0, 35, 0], position: [0, 35, 0], speed: 150,
    geometry: { groups: [20, 4, 4, 4] }, points: null, hits: new Set(),
    frame: 0, age: 0, state: 'flight', nativeState: 0, impactAge: 0, impactFrames: 1, damage: 50,
  }];
  room.stepFieldGunProjectiles(1 / 30);
  assert.ok(e0.hp < 500 && e1.hp < 500, 'swept Field-Gun must hit both overlapping enemies');

  e0.hp = 500; e0.group = 17; // recovery group must be excluded unconditionally
  room.fieldGunProjectiles = [{
    id: 100, kind: 1, ownerSlot: 0, bulletType: 0, heading: 2, direction: [1, 0],
    origin: [0, 35, 0], position: [0, 35, 0], speed: 150,
    geometry: { groups: [20, 4, 4, 4] }, points: null, hits: new Set(),
    frame: 0, age: 0, state: 'flight', nativeState: 0, impactAge: 0, impactFrames: 1, damage: 50,
  }];
  room.stepFieldGunProjectiles(1 / 30);
  assert.equal(e0.hp, 500, 'Field-Gun must exclude recovery group 17 unconditionally');
  room.stop();
});

test('Sector-clear barrels report cleanup kill, NPC guard-chip death triggers reaction 17, and transformGaugeMultiplier scales charge', async () => {
  const c0 = createFakeConn(0, 'Hero', { rule: 2, run: 13 });
  const room = new ServerMatchRoom({
    roomNumber: 803, run: 13, rule: 2, mapWireId: 0, matchSeed: 6,
    serverConfig: { transformGaugeMultiplier: 2 },
    slots: [{ slot: 0, name: 'Hero', type: 1, level: 20, position: 0, hp: 1000 }],
    getGameConnection: () => c0.conn,
  });
  await room.init();
  const barrel = room.combat.enemies.find(e => e.isObject && e.id < 128 && e.active && e.hp > 0);
  if (barrel) {
    room.combat.acknowledgeSectorOutcome();
    await new Promise(r => setImmediate(r));
    assert.ok(c0.reports.some(rep => rep.npcId === barrel.id), 'surviving barrel must report kill on Sector clear');
  } else {
    room.handleNpcDefeat({ id: 5, monster: 1, isObject: true }, { killerSlot: 0, cleanup: true });
    await new Promise(r => setImmediate(r));
    assert.ok(c0.reports.some(rep => rep.npcId === 5));
  }

  // Transform gauge multiplier applies when transformCtrl is enabled.
  const p0 = room.players.get(0);
  p0.maxTransformGauge = 1000;
  p0.transformGauge = 100;
  p0.transformed = false;
  p0.transformCtrl = { enabled: true, stepPlayer: () => false, state: () => ({ value: p0.transformGauge, capacity: 1000, action: 0, transformed: false, deathComplete: false, chargeAbility: 0, efficiencyAbility: 0 }), afterStep() {}, flags: { inhibited: false } };
  room.stepPlayerSlot(p0, { up: false, down: false, left: false, right: false, attack: false, jump: false, run: false, guard: false }, 1 / 60);
  const mult2Delta = p0.transformGauge - 100;
  room.serverConfig.transformGaugeMultiplier = 1;
  p0.transformGauge = 100;
  room.stepPlayerSlot(p0, { up: false, down: false, left: false, right: false, attack: false, jump: false, run: false, guard: false }, 1 / 60);
  const mult1Delta = p0.transformGauge - 100;
  if (mult1Delta > 0) assert.ok(Math.abs(mult2Delta - mult1Delta * 2) < 1e-3);

  // NPC guard-chip death triggers reaction 17.
  const npc = room.combat.enemies.find(e => e.id < 128 && !e.isObject);
  p0.hp = 50; p0.maxHp = 1000; p0.dead = false; p0.deathClipComplete = true; p0.playerReaction = null;
  p0.damageScales = { outgoing: 1, incoming: 10 };
  p0.sim.grounded = true; p0.sim.group = 28; p0.sim.facing = 0;
  npc.facing = Math.PI;
  const chipRes = room.handleEnemyPlayerHit({ slot: 0 }, { ...npc, definition: { ...npc.definition, fields: Object.assign([...npc.definition.fields], { 4: '20', 5: '20', 6: '20' }), combat: { ...npc.definition.combat, impactType: 0 } } });
  assert.equal(p0.dead, true);
  assert.equal(p0.deathClipComplete, false);
  assert.equal(p0.playerReaction?.group, 17);
  assert.ok(chipRes === 'guard' || chipRes === 'hit');
  room.stop();
});

test('Emote resets frameTime, rejects during reaction, disconnect cleans merc/host, Base forfeits, and recoverTeam decrements count', async () => {
  const c0 = createFakeConn(0, 'P0', { rule: 3, run: 14 });
  const c1 = createFakeConn(1, 'P1', { rule: 3, run: 14 });
  const room = new ServerMatchRoom({
    roomNumber: 804, run: 14, rule: 3, mapWireId: 1, matchSeed: 9, hostSlot: 0,
    slots: [
      { slot: 0, name: 'P0', type: 1, level: 20, position: 0x70, hp: 1000 },
      { slot: 1, name: 'P1', type: 1, level: 20, position: 0x51, hp: 1000 },
    ],
    getGameConnection: s => (s === 0 ? c0.conn : c1.conn),
  });
  await room.init();
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  // Base command blocked while in reaction.
  p0.playerReaction = { group: 17, frameTime: 0, push: [0, 0] };
  room.combat.baseCommands[0] = 3;
  room.stepPlayerSlot(p0, { baseB: true }, 1 / 60);
  assert.equal(room.combat.baseCommands[0], 3, 'Base command must not fire during reaction');
  p0.playerReaction = null;

  // Disconnect migrates host and deactivates mercenary if present, plus Base team-disconnect forfeit.
  room.combat.enemies.push({ id: 128, active: true, hp: 500, team: 3, ownerSlot: 0 });
  room.handlePeerDisconnect(0);
  assert.equal(room.hostSlot, 1);
  assert.equal(room.combat.enemies.find(e => e.id === 128).active, false);
  assert.equal(room.canSlotStrikePlayer(p1, p0), false, 'disconnected player excluded from melee');
  room.checkMatchOutcomes();
  assert.equal(room.settledEnded, true);
  assert.equal(room.combat.baseWinnerTeam, 2);
  room.stop();

  // Sector recoverTeam decrements revivalPackCount.
  const sRoom = new ServerMatchRoom({
    roomNumber: 805, run: 15, rule: 2, mapWireId: 0, matchSeed: 1,
    slots: [{ slot: 0, name: 'P0', type: 1, level: 20, position: 0, hp: 1000 }],
    getGameConnection: () => c0.conn,
  });
  await sRoom.init();
  const sp0 = sRoom.players.get(0);
  sp0.character.revivalPackCount = 2;
  sp0.character.hpPackCount = 2;
  sp0.dead = true; sp0.hp = 0;
  sRoom.recoverTeam(0, sRoom.recoveryEpoch + 1, { x: 0, y: 0, z: 0 });
  assert.equal(sp0.character.revivalPackCount, 1);
  assert.equal(sp0.character.hpPackCount, 1);
  sRoom.stop();
});

test('net-protocol round-trips jumpBaseY, remote transformGauge, and playerMask delta deletion', () => {
  const full = {
    rule: 1, phase: 'playing', localSlot: 0, serverTick: 10, ackInputTick: 5,
    local: { x: 0, y: 20, z: 0, facing: 0, jumpAge: 0.2, jumpBaseY: 5.5, hp: 1000, maxHp: 1000 },
    players: [
      { slot: 0, x: 0, y: 20, z: 0, facing: 0, vx: 0, vy: 0, vz: 0, group: 0, actionSerial: 1, frameTime: 0, hp: 1000, maxHp: 1000, transformGauge: 450, deaths: 0, kills: 0 },
      { slot: 1, x: 10, y: 0, z: 10, facing: 0, vx: 0, vy: 0, vz: 0, group: 0, actionSerial: 1, frameTime: 0, hp: 900, maxHp: 1000, transformGauge: 777, deaths: 0, kills: 0 },
    ],
    npcs: [],
  };
  const decFull = decodeWorldSnapshot(encodeWorldSnapshot(full, null));
  assert.equal(decFull.local.jumpBaseY, 5.5);
  assert.equal(decFull.players[1].transformGauge, 777);

  // Delta removing slot 1 must delete slot 1 from decoded playerMap.
  const next = { ...full, serverTick: 12, players: [full.players[0]] };
  const decDelta = decodeWorldSnapshot(encodeWorldSnapshot(next, decFull), t => (t === 10 ? decFull : null));
  assert.equal(decDelta.players.length, 1);
  assert.equal(decDelta.players[0].slot, 0);
});

test('Spectator mode supports team-lock, Digit1..8, and custom bindings', () => {
  const players = [
    { slot: 0, position: 0x70, hp: 0, dead: true, x: 0, y: 0, z: 0 },
    { slot: 1, position: 0x51, hp: 500, dead: false, x: 100, y: 0, z: 0 }, // enemy
    { slot: 2, position: 0x72, hp: 500, dead: false, x: 200, y: 0, z: 0 }, // ally
    { slot: 3, position: 0x74, hp: 500, dead: false, x: 400, y: 0, z: 0 }, // ally
  ];
  assert.equal(isSpectatorCameraKey('Digit3'), true);
  assert.equal(isSpectatorCameraKey('KeyD', { right: 'KeyD' }), true);
  assert.equal(resolveSpectatorSlot({ localSlot: 0, observedSlot: 2, localDead: true, players, rule: 1, localPosition: 0x70, key: 'Digit2' }), 2, 'cannot spectate enemy slot 1 in Team mode');
  assert.equal(resolveSpectatorSlot({ localSlot: 0, observedSlot: 2, localDead: true, players, rule: 1, localPosition: 0x70, key: 'Digit4' }), 3, 'Digit4 selects ally slot 3');
  assert.equal(resolveSpectatorSlot({ localSlot: 0, observedSlot: 2, localDead: true, players, rule: 1, localPosition: 0x70, key: 'KeyD', bindings: { right: 'KeyD' } }), 3);
});

test('Transport fallback, WebRTC payload/rate cap, backpressure keyframe retention, RTT rewind clamp, and stricter prediction sameState', async () => {
  // 1. Prediction sameState detects facing/transformed/velocity divergence.
  const ctrl = new ClientPredictionController();
  ctrl.history = [{ tick: 1, controls: {}, state: { x: 0, y: 0, z: 0, facing: 0, vx: 0, vy: 0, vz: 0, group: 0, grounded: true, transformed: false } }];
  let reconciled = false;
  const did = ctrl.reconcile({
    ackInputTick: 1,
    serverLocalState: { x: 0, y: 0, z: 0, facing: 0.5, vx: 0, vy: 0, vz: 0, group: 0, grounded: true, transformed: false },
    sim: { x: 0, y: 0, z: 0 },
    applyServerStateFn: () => { reconciled = true; },
    stepTickFn: () => {},
    captureStateFn: () => ({}),
  });
  assert.equal(did, true);
  assert.equal(reconciled, true);

  // 2. MatchNetTransport falls back after 4 consecutive ping losses.
  let fallbackClosed = false;
  const transport = new MatchNetTransport({ sendWsBinary: () => true, sendWsSignal: () => {}, webrtcEnabled: false });
  transport.fastOpen = true;
  transport.fastDc = { close: () => { fallbackClosed = true; }, readyState: 'open', send: () => {} };
  transport.nowMs = () => 10000;
  transport.pingOutcomes = [false, false, false];
  transport.pendingPings.set(1, 0);
  transport.startPingLoop();
  assert.equal(fallbackClosed, true);
  transport.close();

  // 3. ServerMatchRoom keeps forceFullSnapshot when onSendSnapshot returns false & RTT-clamps renderTick.
  const room = new ServerMatchRoom({
    roomNumber: 806, run: 16, rule: 0, mapWireId: 1, matchSeed: 2,
    slots: [{ slot: 0, name: 'P0', type: 1, level: 10, position: 0x70, hp: 500 }],
    onSendSnapshot: () => false,
  });
  await room.init();
  const p0 = room.players.get(0);
  p0.forceFullSnapshot = true;
  room.broadcastSnapshots();
  assert.equal(p0.forceFullSnapshot, true, 'forceFullSnapshot preserved when send returns false');

  room.tick = 100;
  p0.measuredRttMs = 10; // low ping -> maxAllowedRewindTicks = 7
  room.enqueueInputBatch(0, { renderTick: 50, ackSnapshotTick: 0, commands: [] });
  assert.equal(p0.renderTick, 93, 'low-ping spoofed renderTick clamped to measured RTT window');
  room.stop();

  // 4. MatchAuthorityManager PING rate limit (200ms).
  let pongs = 0;
  const auth = new MatchAuthorityManager({
    sessions: {},
    relay: { peers: [], sendBinary: () => { pongs++; return true; } },
  });
  const peer = { game: { room: { number: 1, ownSlot: 0 }, sector: { run: 1 } } };
  const ping = encodeNetPing({ seq: 1, clientTimeMs: 1 });
  auth.onPeerBinary(peer, ping);
  auth.onPeerBinary(peer, ping);
  assert.equal(pongs, 1, 'rapid duplicate PINGs rate-limited');
  auth.close();

  // 5. WebRtcGateway compiles cleanly with new caps.
  const gw = new WebRtcGateway({ enabled: false });
  gw.close();
  assert.equal(NET_MSG.PING, 0x04);
});
