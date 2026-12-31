import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { ServerMatchRoom } from '../server/match-room.mjs';
import { MatchNetTransport } from '../src/net-transport.js';
import { SnapshotInterpolationBuffer } from '../src/net-interpolation.js';
import { encodeNetPong, encodeWorldSnapshot } from '../src/net-protocol.js';
import { SETTINGS, SectorSimulation, makeWorld } from '../src/sector-simulation.js';
import { decodeCombatMotion } from '../src/sector-combat.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets/meshes');
const readAsset = name => JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, name), 'utf8'));

test('Base mode (rule 3) Team 2 Field-Gun hits Team 1 Base objective and blocks friendly fire on Team 2', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 901,
    run: 1,
    rule: 3,
    mapWireId: 1,
    matchSeed: 7,
    playStartedAt: 0,
    slots: [
      { slot: 0, position: 0, name: 'Team1', type: 1, level: 20, hp: 1000, equipment: Array(19).fill(0) },
      { slot: 1, position: 1, name: 'Team2', type: 1, level: 20, hp: 1000, equipment: Array(19).fill(0) },
    ],
    hostSlot: 0,
  });
  await room.init();
  try {
    const team1Base = room.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 1 && e.active);
    const team2Base = room.combat.enemies.find(e => e.isBaseObjective && e.baseTeam === 2 && e.active);
    assert.ok(team1Base && team2Base, 'Base map must contain both Team 1 and Team 2 base objectives');

    const t1Before = team1Base.hp;
    const t2Before = team2Base.hp;
    const bulletGeom = Object.values(room.globals.fieldGunAssets.bullets)[0];

    // Team 2 player (slot 1, position 1) fires a Field-Gun bullet directly at Team 1's Base
    room.fieldGunProjectiles.push({
      id: 1,
      kind: 1,
      ownerSlot: 1,
      bulletType: 0,
      heading: 0,
      direction: [0, -1],
      origin: [team1Base.x, team1Base.y + 35, team1Base.z],
      position: [team1Base.x, team1Base.y + 35, team1Base.z],
      speed: 0,
      geometry: bulletGeom,
      frame: 0,
      age: 0,
      state: 'flight',
      nativeState: 0,
      impactAge: 0,
      impactFrames: 1,
      damage: 120,
    });
    // Team 2 player also fires at Team 2's own Base (must be blocked)
    room.fieldGunProjectiles.push({
      id: 2,
      kind: 1,
      ownerSlot: 1,
      bulletType: 0,
      heading: 0,
      direction: [0, -1],
      origin: [team2Base.x, team2Base.y + 35, team2Base.z],
      position: [team2Base.x, team2Base.y + 35, team2Base.z],
      speed: 0,
      geometry: bulletGeom,
      frame: 0,
      age: 0,
      state: 'flight',
      nativeState: 0,
      impactAge: 0,
      impactFrames: 1,
      damage: 120,
    });

    room.stepFieldGunProjectiles(SETTINGS.simulationStep);
    assert.ok(team1Base.hp < t1Before, `Team 2 Field-Gun must damage Team 1 Base (${team1Base.hp} < ${t1Before})`);
    assert.equal(team2Base.hp, t2Before, 'Team 2 Field-Gun must not damage friendly Team 2 Base');
  } finally {
    room.stop();
  }
});

test('Sector (rule 2) disconnect does not stall defeat, excludes AI targeting, and caches reconnect snapshot history', async () => {
  const finished = [];
  const conns = new Map([
    [0, {
      connected: true,
      sector: { run: 42, deathReadyAt: 0 },
      room: { ownSlot: 0 },
      beginSectorDeath: async () => {},
      reportGameHitInfo: () => true,
      finishSector: async (_run, outcome) => { finished.push({ slot: 0, outcome }); },
    }],
    [1, {
      connected: true,
      sector: { run: 42, deathReadyAt: 0 },
      room: { ownSlot: 1 },
      beginSectorDeath: async () => {},
      reportGameHitInfo: () => true,
      finishSector: async (_run, outcome) => { finished.push({ slot: 1, outcome }); },
    }],
  ]);
  const room = new ServerMatchRoom({
    roomNumber: 902,
    run: 42,
    rule: 2,
    mapWireId: 0,
    matchSeed: 11,
    playStartedAt: 0,
    slots: [
      { slot: 0, position: 0, name: 'P0', type: 1, level: 10, hp: 500, equipment: Array(19).fill(0) },
      { slot: 1, position: 1, name: 'P1', type: 1, level: 10, hp: 500, equipment: Array(19).fill(0) },
    ],
    hostSlot: 0,
    getGameConnection: slot => conns.get(slot) ?? null,
  });
  await room.init();
  try {
    // Player 1 disconnects while alive; Player 0 dies -> Sector must still enter dying & finish
    room.handlePeerDisconnect(1);
    const list = room.getCombatPlayersList();
    assert.equal(list.find(p => p.slot === 1).wsDisconnected, true);
    assert.equal(list.find(p => p.slot === 0).wsDisconnected, false);

    const p0 = room.players.get(0);
    p0.hp = 0;
    p0.dead = true;
    p0.deathClipComplete = true;
    room.checkMatchOutcomes();
    assert.equal(room.phase, 'dying', 'Disconnected alive peer must not block Sector dying window');

    room.elapsedSec += 6.5;
    room.checkMatchOutcomes();
    assert.equal(room.settledEnded, true, 'Sector must settle defeat after 6s when only surviving peer disconnected');
    assert.ok(finished.some(f => f.slot === 0 && f.outcome === 'die'));

    // Reconnect on odd tick stores baseline in snapshotHistory
    room.tick = 17;
    room.ended = false;
    room.handlePeerReconnect(1);
    assert.equal(room.snapshotHistory.has(17), true, 'handlePeerReconnect must record shared snapshot in snapshotHistory');
  } finally {
    room.stop();
  }
});

test('Base mode (rule 3) does not respawn disconnected dead players', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 903,
    run: 1,
    rule: 3,
    mapWireId: 1,
    matchSeed: 3,
    playStartedAt: 0,
    slots: [
      { slot: 0, position: 0, name: 'P0', type: 1, level: 10, hp: 500, equipment: Array(19).fill(0) },
      { slot: 1, position: 1, name: 'P1', type: 1, level: 10, hp: 500, equipment: Array(19).fill(0) },
    ],
    hostSlot: 0,
  });
  await room.init();
  try {
    const p1 = room.players.get(1);
    p1.hp = 0;
    p1.dead = true;
    p1.deathClipComplete = true;
    room.handlePeerDisconnect(1);
    room.stepPlayerSlot(p1, { left: false, right: false, up: false, down: false }, SETTINGS.simulationStep);
    assert.equal(p1.pvpRespawnAt, null, 'Disconnected player must not start a Base respawn timer');
    assert.equal(p1.dead, true);
  } finally {
    room.stop();
  }
});

test('ServerMatchRoom burst-input catchup resolves melee attacks on both catchup passes', async () => {
  const room = new ServerMatchRoom({
    roomNumber: 904,
    run: 1,
    rule: 2,
    mapWireId: 0,
    matchSeed: 1,
    playStartedAt: 0,
    slots: [{ slot: 0, position: 0, name: 'P0', type: 1, level: 10, hp: 500, equipment: Array(19).fill(0) }],
    hostSlot: 0,
  });
  await room.init();
  try {
    const p0 = room.players.get(0);
    // Queue 6 inputs (> 4 threshold) so drainSlotInputs pops 2 commands in a single stepTick
    const cmds = [];
    for (let t = 1; t <= 6; t++) {
      cmds.push({ tick: t, controls: { right: true } });
    }
    room.enqueueInputBatch(0, { renderTick: 1, ackSnapshotTick: 0, commands: cmds });

    let resolveCalls = 0;
    const origResolve = room.resolvePlayerAttacks.bind(room);
    room.resolvePlayerAttacks = (r, dt) => {
      resolveCalls++;
      return origResolve(r, dt);
    };

    room.stepTick(Date.now());
    assert.equal(resolveCalls, 2, 'Burst catchup of 2 inputs must invoke resolvePlayerAttacks twice');
    assert.equal(p0.lastInputTick, 2);
  } finally {
    room.stop();
  }
});

test('MatchNetTransport handles WS reconnect renegotiation, ICE failure fallback, and settled rolling packetLossPct', async () => {
  let fakeNow = 1000;
  const signals = [];
  const createdPcs = [];

  class FakeDC {
    constructor(label) {
      this.label = label;
      this.readyState = 'connecting';
      this.closed = false;
    }
    open() {
      this.readyState = 'open';
      this.onopen?.();
    }
    send() {}
    close() {
      this.closed = true;
      this.readyState = 'closed';
      this.onclose?.();
    }
  }
  class FakePC {
    constructor() {
      this.connectionState = 'new';
      this.iceConnectionState = 'new';
      this.closed = false;
      this.dcs = {};
      createdPcs.push(this);
    }
    createDataChannel(label) {
      const dc = new FakeDC(label);
      this.dcs[label] = dc;
      return dc;
    }
    async createOffer() { return { type: 'offer', sdp: 'v=0\r\n' }; }
    async setLocalDescription(desc) { this.localDescription = desc; }
    close() { this.closed = true; this.connectionState = 'closed'; }
  }

  const origRtc = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = FakePC;
  try {
    const transport = new MatchNetTransport({
      webrtcEnabled: true,
      sendWsBinary: () => true,
      sendWsSignal: msg => signals.push(msg),
      nowMs: () => fakeNow,
    });
    transport.start();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(createdPcs.length, 1);
    createdPcs[0].dcs.fast.open();
    assert.equal(transport.transportMode, 'webrtc-udp');

    // Verify in-flight ping does NOT create phantom packet loss
    assert.equal(transport.packetLossPct, 0);
    // Reply to initial ping seq=1
    fakeNow += 25;
    transport.handleBinaryPacket(encodeNetPong({ seq: 1, clientTimeMs: 1000, serverTick: 10, serverTimeMs: 50 }));
    assert.equal(transport.packetLossPct, 0);

    // Mid-match ICE failure falls back cleanly to WS
    createdPcs[0].iceConnectionState = 'failed';
    createdPcs[0].oniceconnectionstatechange?.();
    assert.equal(transport.transportMode, 'ws-tcp');
    assert.equal(createdPcs[0].closed, true);

    // WS reconnect resets snapshot baseline and initiates fresh WebRTC offer
    transport.lastSnapshotTick = 88;
    transport.handleWsReconnect();
    await new Promise(r => setTimeout(r, 10));
    assert.equal(transport.lastSnapshotTick, 0);
    assert.equal(createdPcs.length, 2);
    assert.equal(signals.filter(s => s.type === 'webrtc-offer').length, 2);

    transport.close();
  } finally {
    globalThis.RTCPeerConnection = origRtc;
  }
});

test('SnapshotInterpolationBuffer smoothly interpolates conveyor, pushableCores, and dynamicMapFrames', () => {
  const buf = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30 });
  buf.push({
    serverTick: 100,
    players: [],
    npcs: [],
    conveyor: { direction: 1, frame: 10, switchGroup: 0, switchFrame: 0 },
    pushableCores: [{ instanceIndex: 2, x: 0, y: 0, z: 0, dirX: 1, dirZ: 0, speed: 10 }],
    dynamicMapFrames: [{ slot: 0, frame: 4, framePos: 4.0 }],
  }, 1000);
  buf.push({
    serverTick: 102,
    players: [],
    npcs: [],
    conveyor: { direction: 1, frame: 12, switchGroup: 0, switchFrame: 2 },
    pushableCores: [{ instanceIndex: 2, x: 20, y: 0, z: 10, dirX: 1, dirZ: 0, speed: 6 }],
    dynamicMapFrames: [{ slot: 0, frame: 6, framePos: 6.0 }],
  }, 1033);

  buf.renderTick = 101;
  buf.lastSampleNowMs = 1050;
  const mid = buf.sample(1050);
  assert.ok(Math.abs(mid.conveyor.frame - 11) < 1e-6);
  assert.ok(Math.abs(mid.conveyor.switchFrame - 1) < 1e-6);
  assert.ok(Math.abs(mid.pushableCores[0].x - 10) < 1e-6);
  assert.ok(Math.abs(mid.pushableCores[0].z - 5) < 1e-6);
  assert.ok(Math.abs(mid.pushableCores[0].speed - 8) < 1e-6);
  assert.ok(Math.abs(mid.dynamicMapFrames[0].framePos - 5.0) < 1e-6);
  assert.equal(mid.dynamicMapFrames[0].frame, 5);
});

test('60 Hz FLU type-3 side-step travel scales proportionally to authoredStepScale(dt) vs 30.3 Hz', () => {
  const hs = decodeCombatMotion(readAsset('sector-hs.json'));
  const radius = hs.motion.radius / 2 + 5;
  const fluVolume = {
    kind: 2,
    mode: 3,
    height: 120,
    nativeTop: 120,
    translation: [0, 0, 0],
    bounds: [-200, 200, 0, 120, -200, 200],
    planes: [
      [1, 0, 0, -200],
      [-1, 0, 0, -200],
      [0, 1, 0, -120],
      [0, -1, 0, 0],
      [0, 0, 1, -200],
      [0, 0, -1, -200],
    ],
  };
  const world = {
    volumes: [fluVolume],
    ground: () => 0,
    playerGround: () => 0,
    playerMapLanding: () => null,
    playerFluLanding: () => null,
    blocked: () => false,
    blockedMove: () => false,
    dynamicObjects: [],
  };

  const dt30 = 1 / SETTINGS.updatesPerSecond;
  const dt60 = SETTINGS.simulationStep;
  // Place player just inside the +X edge so octant 7 (+x, -z) clears the FLU volume on the side-step probe.
  const startX = 200 + radius - 1;
  const sim30 = new SectorSimulation(world, { spawn: [startX, 40, 0], speed: 1000, radius, motion: hs.motion });
  const sim60 = new SectorSimulation(world, { spawn: [startX, 40, 0], speed: 1000, radius, motion: hs.motion });
  for (const sim of [sim30, sim60]) {
    sim.grounded = false;
    sim.facing = 0;
    sim.group = 4;
    sim.jumpGroup = 4;
    sim.jumpFlight = { group: 4, age: 0.1, baseY: 0 };
  }

  sim30.step({}, dt30);
  sim60.step({}, dt60);

  const dist30 = Math.hypot(sim30.x - startX, sim30.z);
  const dist60 = Math.hypot(sim60.x - startX, sim60.z);
  const expectedRatio = dt60 * SETTINGS.updatesPerSecond; // ~0.55
  assert.ok(dist30 > 5, `FLU type-3 side-step should displace player laterally (${dist30})`);
  assert.ok(Math.abs(dist60 / dist30 - expectedRatio) < 0.03,
    `60Hz single-tick FLU side-step ratio (${(dist60 / dist30).toFixed(3)}) must match authoredStepScale (${expectedRatio.toFixed(3)})`);
});

test('Start BOTS launchers do not bypass Sector level gating by default', () => {
  for (const bat of ['Start BOTS.bat', 'Start BOTS Public.bat']) {
    const content = fs.readFileSync(path.join(ROOT_DIR, bat), 'utf8');
    assert.doesNotMatch(content, /BOTS_SECTOR_IGNORE_LEVEL\s*=\s*1/i, `${bat} must not bypass native Sector level gating`);
  }
});
