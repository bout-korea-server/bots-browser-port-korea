import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {
  SectorSimulation,
  makeWorld,
  matchPlayerStart,
  nativeDynamicMapObjectDescriptors,
  SETTINGS,
} from '../src/sector-simulation.js';
import { decodeCombatMotion, SectorCombat, applySectorRecoveryState } from '../src/sector-combat.js';
import { encodeWorldSnapshot, decodeWorldSnapshot } from '../src/net-protocol.js';
import { SnapshotInterpolationBuffer } from '../src/net-interpolation.js';
import { SectorEffectTimeline } from '../src/sector-effect-timeline.js';
import { nativeRemoteBodyHidden } from '../src/sector.js';
import { ServerMatchRoom } from '../server/match-room.mjs';
import { MatchAuthorityManager } from '../server/match-authority.mjs';
import { GameConnection } from '../server/client-session.mjs';

const readAsset = async (name) => JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));
const hs = decodeCombatMotion(await readAsset('sector-hs'));

async function buildMapWorld(name) {
  const map = await readAsset(name);
  const geom = [];
  for (const g of map.geometry ?? []) geom[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
  const val = [];
  for (const v of map.valGeometry ?? []) val[v.resource] = await readAsset(v.file.replace(/\.json$/, ''));
  const fg = map.fluidGeometry ? await readAsset(map.fluidGeometry.replace(/\.json$/, '')) : null;
  const desc = nativeDynamicMapObjectDescriptors(map);
  const dynModels = await Promise.all(desc.map(async (d) => ({ ...d, model: await readAsset(d.file.replace(/\.json$/, '')) })));
  return { map, world: makeWorld(map, geom, val, dynModels, fg) };
}

function createFakeConn(slot, name, { rule = 0, map = 1 } = {}) {
  const finished = [];
  const conn = {
    character: {
      name,
      type: 1,
      level: 20,
      hp: 1000,
      speed: 1000,
      attackMin: 500,
      attackMax: 500,
      defense: 0,
      criticalChance: 0,
      evade: 0,
      equipment: Array(19).fill(0),
    },
    sector: { run: 900, rule, map, phase: 'playing', playStartedAt: 0 },
    async finishSector(run, outcome, hitCredit, winnerTeam) {
      finished.push({ run, outcome, hitCredit, winnerTeam });
    },
  };
  return { conn, finished };
}

test('Native player floor collision supports Holodeck borders/seams, Kinbelt mesh seams, and Moongate borders until native void holes', async () => {
  // 1. Holodeck (battle-5): walking from glass tile [-6304.1, -5824.0] at 120deg across seam onto yellow hex never falls
  const { map: b5, world: w5 } = await buildMapWorld('battle-5');
  const seamX = -6304.1 + Math.cos(2 * Math.PI / 3) * 208;
  const seamZ = -5824.0 + Math.sin(2 * Math.PI / 3) * 208;
  assert.equal(w5.isHolodeckVoidAt(seamX, seamZ), false);
  assert.equal(w5.playerGround(seamX, seamZ, 80, 53, 0), 0, 'Holodeck glass-to-yellow seam must stay solid');

  // Standing right on yellow hex corner border (within hex) stays grounded; stepping into res=6 hole voids
  const s0 = b5.playerStarts[0].position;
  assert.ok(Number.isFinite(w5.playerGround(-6399.8, -6400.0, 80, 53, 0)), 'Yellow hex corner border must remain walkable');
  assert.equal(w5.playerGround(s0[0] - 210, s0[2], 80, 53, 0), -Infinity, 'Stepping into res=6 void tile must drop');

  // 2. Kinbelt / Xchange (battle-7): 10-unit visual mesh seam next to spawn stays solid; native pit voids
  const { map: b7, world: w7 } = await buildMapWorld('battle-7');
  const start7 = matchPlayerStart(b7, { rule: 1, slot: 0, position: 0, teamIndex: 0, seed: 0, world: w7 });
  const sim7 = new SectorSimulation(w7, { spawn: start7.position, speed: 1000, motion: hs.motion });
  for (let i = 0; i < 30; i++) sim7.step({ right: true }, 1 / 60);
  assert.equal(sim7.grounded, true, 'Walking across Kinbelt visual mesh seam next to spawn must stay grounded');
  assert.equal(w7.playerGround(-1250, -1000, 80, 53, 0), -Infinity, 'Kinbelt native pit (x < -1200, z > -1550) must drop');

  // 3. Moongate (battle-3): floor border before VAL hole stays solid; inside VAL hole voids
  const { map: b3, world: w3 } = await buildMapWorld('battle-3');
  const start3 = matchPlayerStart(b3, { rule: 1, slot: 0, position: 0, teamIndex: 0, seed: 0, world: w3 });
  // dir 4 (-X): visual mesh ends at r=230 while native VAL hole starts at r=320
  assert.ok(Number.isFinite(w3.playerGround(start3.position[0] - 260, start3.position[2], 80, 53, 0)), 'Moongate floor border outside mesh edge but before VAL hole must stay solid');
  assert.equal(w3.playerGround(start3.position[0] - 340, start3.position[2], 80, 53, 0), -Infinity, 'Moongate native VAL hole must drop');
});

test('ServerMatchRoom enforces native CBattlePlay elimination rules: Individual (0) last survivor wins, Team (1) last team wins, Base (3) still respawns', async () => {
  // 1. Individual (rule 0), 3 players: first kill eliminates slot 1 without ending match; second kill ends match with slot 0 winning
  const c0 = createFakeConn(0, 'Alice', { rule: 0, map: 1 });
  const c1 = createFakeConn(1, 'Bob', { rule: 0, map: 1 });
  const c2 = createFakeConn(2, 'Carol', { rule: 0, map: 1 });
  const conns = [c0, c1, c2];
  const ffaEvents = [];
  const ffaRoom = new ServerMatchRoom({
    roomNumber: 301,
    run: 900,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Alice', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Bob', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
      { slot: 2, position: 2, name: 'Carol', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: (slot) => conns[slot]?.conn ?? null,
    onSendEvents: (_bytes, evs) => ffaEvents.push(...evs),
  });
  await ffaRoom.init();
  const p1 = ffaRoom.players.get(1);
  const p2 = ffaRoom.players.get(2);
  p1.hp = 0; p1.dead = true; p1.voidDefeat = true; p1.deathClipComplete = true;
  for (let i = 0; i < 220; i++) ffaRoom.stepTick();
  assert.equal(p1.dead, true, 'Eliminated FFA player must not respawn after >3.5s');
  assert.equal(ffaRoom.settledEnded, false, '3-player FFA must continue while 2 players remain alive');
  assert.equal(ffaEvents.some((e) => e.type === 'pvp-respawn'), false);

  p2.hp = 0; p2.dead = true; p2.voidDefeat = true; p2.deathClipComplete = true;
  ffaRoom.stepTick();
  assert.equal(ffaRoom.settledEnded, true, '3-player FFA must end immediately once only 1 survivor remains');
  assert.ok(ffaEvents.some((e) => e.type === 'pvp-win' && e.winner === 1));
  assert.equal(c0.finished[0]?.outcome, 'clear');
  assert.equal(c1.finished[0]?.outcome, 'die');
  assert.equal(c2.finished[0]?.outcome, 'die');
  ffaRoom.stop();

  // 2. Team (rule 1), 2v2: wiping Team 2 ends match with Team 1 winning, no respawn
  const tConns = [0, 1, 2, 3].map((s) => createFakeConn(s, `T${s}`, { rule: 1, map: 1 }));
  const teamEvents = [];
  const teamRoom = new ServerMatchRoom({
    roomNumber: 302,
    run: 900,
    rule: 1,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'T0', type: 1, level: 20, hp: 1000, speed: 1000, host: true },  // Team 1
      { slot: 1, position: 1, name: 'T1', type: 1, level: 20, hp: 1000, speed: 1000, host: false }, // Team 2
      { slot: 2, position: 2, name: 'T2', type: 1, level: 20, hp: 1000, speed: 1000, host: false }, // Team 1
      { slot: 3, position: 3, name: 'T3', type: 1, level: 20, hp: 1000, speed: 1000, host: false }, // Team 2
    ],
    getGameConnection: (slot) => tConns[slot]?.conn ?? null,
    onSendEvents: (_bytes, evs) => teamEvents.push(...evs),
  });
  await teamRoom.init();
  const tp1 = teamRoom.players.get(1);
  const tp3 = teamRoom.players.get(3);
  tp1.hp = 0; tp1.dead = true; tp1.voidDefeat = true; tp1.deathClipComplete = true;
  for (let i = 0; i < 220; i++) teamRoom.stepTick();
  assert.equal(tp1.dead, true, 'Eliminated Team PvP player must not respawn');
  assert.equal(teamRoom.settledEnded, false, 'Team PvP must continue while Team 2 still has slot 3 alive');

  tp3.hp = 0; tp3.dead = true; tp3.voidDefeat = true; tp3.deathClipComplete = true;
  teamRoom.stepTick();
  assert.equal(teamRoom.settledEnded, true, 'Team PvP must end immediately once all Team 2 players are eliminated');
  assert.ok(teamEvents.some((e) => e.type === 'pvp-win' && e.winner === 1));
  assert.equal(tConns[0].finished[0]?.outcome, 'clear');
  assert.equal(tConns[2].finished[0]?.outcome, 'clear');
  assert.equal(tConns[1].finished[0]?.outcome, 'die');
  assert.equal(tConns[3].finished[0]?.outcome, 'die');
  teamRoom.stop();

  // 3. Base mode (rule 3): dead player still respawns cleanly
  const bConns = [0, 1].map((s) => createFakeConn(s, `B${s}`, { rule: 3, map: 1 }));
  const baseEvents = [];
  const baseRoom = new ServerMatchRoom({
    roomNumber: 303,
    run: 900,
    rule: 3,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'B0', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'B1', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: (slot) => bConns[slot]?.conn ?? null,
    onSendEvents: (_bytes, evs) => baseEvents.push(...evs),
  });
  await baseRoom.init();
  const bp1 = baseRoom.players.get(1);
  bp1.hp = 0; bp1.dead = true; bp1.voidDefeat = true; bp1.deathClipComplete = true; bp1.deaths = 1;
  // Base map 1 respawn duration is typically 15s (900 ticks at 60Hz)
  for (let i = 0; i < 1200 && bp1.dead; i++) baseRoom.stepTick();
  assert.equal(bp1.dead, false, 'Base mode (rule 3) player must respawn after base respawn timer');
  assert.ok(baseEvents.some((e) => e.type === 'pvp-respawn' && e.slot === 1));
  baseRoom.stop();
});

test('AFK idle animation wraps cleanly past 65.535s across simulation, snapshot encoding, and interpolation without freezing', () => {
  const flatWorld = { ground: () => 0, playerGround: () => 0, blocked: () => false };
  const sim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const clipDuration = sim.clipLength(0) / SETTINGS.updatesPerSecond;
  assert.ok(clipDuration > 0 && clipDuration < 10);

  // Simulate 80 seconds AFK at 60 Hz (well past u16 ms max 65.535s)
  for (let i = 0; i < 80 * 60; i++) {
    sim.step({}, 1 / 60);
    assert.ok(sim.frameTime >= 0 && sim.frameTime < clipDuration + 1e-6, `AFK frameTime must stay bounded (< ${clipDuration}), got ${sim.frameTime}`);
  }

  // Verify encoded/decoded snapshots continue advancing past 80s AFK (never clamped at 65.535s)
  const decodedTimes = [];
  let baseline = null;
  for (let s = 0; s < 10; s++) {
    sim.step({}, 1 / 60);
    sim.step({}, 1 / 60);
    const snap = {
      serverTick: 4800 + s * 2,
      baselineTick: baseline ? baseline.serverTick : 0,
      ackInputTick: 0,
      rule: 0,
      phase: 'playing',
      blockIndex: 0,
      matchRemainingMs: 220000,
      local: {
        slot: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, facing: 0,
        group: 0, frameTime: sim.frameTime, hp: 1000, maxHp: 1000,
        transformGauge: 0, maxTransformGauge: 1000, actionSerial: 1,
        grounded: true, transformed: false, dead: false,
      },
      players: [{
        slot: 1, x: 100, y: 0, z: 0, vx: 0, vy: 0, vz: 0, facing: 0,
        group: 0, frameTime: sim.frameTime, hp: 1000, maxHp: 1000,
        actionSerial: 1, transformed: false, dead: false,
      }],
      npcs: [],
      projectiles: [],
    };
    const bytes = encodeWorldSnapshot(snap, baseline);
    const decoded = decodeWorldSnapshot(bytes, baseline);
    decodedTimes.push(decoded.players[0].frameTime);
    baseline = decoded;
  }
  const uniqueTimes = new Set(decodedTimes.map((t) => Math.round(t * 1000)));
  assert.ok(uniqueTimes.size >= 8, `Remote AFK idle frameTime must keep changing across snapshots, got ${decodedTimes}`);
  assert.ok(decodedTimes.every((t) => t < 65), 'Remote AFK idle frameTime must never saturate u16 ms limit');

  // Verify SnapshotInterpolationBuffer does not interpolate backwards across a looping wrap boundary
  const interp = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30 });
  const s0 = { serverTick: 100, rule: 0, phase: 'playing', blockIndex: 0, matchRemainingMs: 1000, players: [{ slot: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, facing: 0, group: 0, actionSerial: 1, frameTime: 0.98 }], npcs: [], projectiles: [] };
  const s1 = { serverTick: 102, rule: 0, phase: 'playing', blockIndex: 0, matchRemainingMs: 967, players: [{ slot: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, facing: 0, group: 0, actionSerial: 1, frameTime: 0.013 }], npcs: [], projectiles: [] };
  const m25 = interp.materializeSnapshot(s0, s1, 0.25, 100.5).players[0].frameTime;
  const m75 = interp.materializeSnapshot(s0, s1, 0.75, 101.5).players[0].frameTime;
  assert.ok(m25 >= 0.98, `Pre-wrap interpolation must continue forward from 0.98, got ${m25}`);
  assert.ok(m75 >= 0 && m75 <= 0.013 + 1e-6, `Post-wrap interpolation must advance forward into [0, 0.013], got ${m75}`);
});

test('ServerMatchRoom settles winner before loser and completes death when dead without active reaction', async () => {
  const { map, world } = await buildMapWorld('sector-0');
  const finishCalls = [];
  const conns = [0, 1].map((slot) => ({
    slot,
    position: slot & 1,
    character: { name: `Bot${slot}`, type: 1, level: 10, hp: 1000, attmin: 100, attmax: 120 },
    conn: {
      sector: { run: 777, rule: 0, phase: 'playing' },
      finishSector: async (_run, outcome) => {
        finishCalls.push({ slot, outcome });
      },
    },
  }));
  const events = [];
  const room = new ServerMatchRoom({
    roomNumber: 3,
    run: 777,
    rule: 0,
    mapWireId: 1,
    matchSeed: 1,
    world,
    bundle: { sectorData: map, monsterDefs: { records: [] }, models: new Map(), playerModel: hs },
    slots: conns.map((c) => ({ slot: c.slot, name: c.character.name, position: c.position, character: c.character })),
    getGameConnection: (slot) => conns[slot]?.conn ?? null,
    onSendEvents: (_bytes, evs) => events.push(...evs),
  });
  await room.init();
  // Destroy slot 0 with cleared reaction (e.g. non-recoil kill) while slot 1 stays standing
  const p0 = room.players.get(0);
  p0.hp = 0;
  p0.dead = true;
  p0.deathClipComplete = false;
  p0.playerReaction = null;
  room.stepTick();

  assert.equal(p0.deathClipComplete, true);
  assert.equal(room.combat.completed, true);
  assert.deepEqual(events.filter((e) => e.type === 'pvp-win'), [{ type: 'pvp-win', winner: 2 }]);
  assert.deepEqual(finishCalls, [
    { slot: 1, outcome: 'clear' },
    { slot: 0, outcome: 'die' },
  ]);
  room.stop();
});

test('GameConnection.finishSector deduplicates concurrent winner settle calls in PvP', async () => {
  const sent = [];
  const conn = new GameConnection();
  conn.connected = true;
  conn.clientNumber = 1;
  conn.character = { name: 'WinnerBot', gigas: 1000 };
  conn.room = { number: 1, rule: 0, ownSlot: 0, players: [{ slot: 0, name: 'WinnerBot' }, { slot: 1, name: 'LoserBot' }] };
  conn.sector = { run: 4242, rule: 0, phase: 'playing', playStartedAt: Date.now() - 5000 };
  conn.socket = {
    write(buf) {
      sent.push(buf.readUInt16LE(0));
    },
  };

  const p1 = conn.finishSector(4242, 'clear', 0, 1);
  const p2 = conn.finishSector(4242, 'clear', 0, 1);
  assert.equal(sent.length, 1, 'Concurrent finishSector calls for the same run/outcome must send only one wire packet');
  assert.equal(sent[0], 0x2b46);

  const replyPayload = Buffer.alloc(2);
  replyPayload.writeInt16LE(1, 0);
  const frame = { commandId: 0x272a, payload: replyPayload };
  conn.consume(frame);
  conn.emit('frame', frame);

  await Promise.all([p1, p2]);
  assert.equal(conn.sector.outcome, 'clear');
  assert.equal(conn.sector.phase, 'ended');
});

test('ServerMatchRoom broadcasts final death snapshot on odd settle tick and applyServerOutcome hides unfinished PvP loser body cleanly', async () => {
  const { map, world } = await buildMapWorld('sector-0');
  const snaps = [];
  const conns = [0, 1].map((slot) => ({
    slot,
    position: slot & 1,
    character: { name: `Bot${slot}`, type: 1, level: 10, hp: 1000, attmin: 100, attmax: 120 },
    conn: {
      sector: { run: 888, rule: 0, phase: 'playing' },
      finishSector: async () => {},
    },
  }));
  const room = new ServerMatchRoom({
    roomNumber: 4,
    run: 888,
    rule: 0,
    mapWireId: 1,
    matchSeed: 1,
    world,
    bundle: { sectorData: map, monsterDefs: { records: [] }, models: new Map(), playerModel: hs },
    slots: conns.map((c) => ({ slot: c.slot, name: c.character.name, position: c.position, character: c.character })),
    getGameConnection: (slot) => conns[slot]?.conn ?? null,
    onSendSnapshot: (slot, bytes) => { if (slot === 1) snaps.push(decodeWorldSnapshot(bytes)); },
  });
  await room.init();
  const p1 = room.players.get(1);
  p1.hp = 0;
  p1.dead = true;
  p1.deathClipComplete = false;
  p1.playerReaction = null;
  room.stepTick(); // tick 1 (odd!)
  assert.equal(room.settledEnded, true);
  assert.equal(snaps.length, 1, 'Odd-tick settlement must still broadcast the terminal snapshot');
  assert.equal(snaps[0].local.dead, true);
  room.stop();

  // Verify applyServerOutcome('die') in sector.js settles PvP loser body & prevents client onTerminal race / paused onResults spin
  const sectorSrc = await fs.readFile(new URL('../src/sector.js', import.meta.url), 'utf8');
  assert.match(sectorSrc, /if\(authoritativeMode&&combat\.isPvpRule\(\)\)\{\s*combat\.deathWindowOpen=false;\s*\}/);
  assert.match(sectorSrc, /if\(endStartedAt!==null&&now>=endStartedAt\+SECTOR_END_BANNER_HOLD_MS&&!resultReportStarted&&!paused\)void reportOutcome\(\);/);
  assert.match(sectorSrc, /else if\(outcome==='die'\)\{\s*combat\.hp=0;combat\.deathWindowOpen=false;/);
});

test('PvP death explosion plays once without 0.6s interpolation rewind loop, winner moves live during celebration, and midair void death settles cleanly', async () => {
  const fxAssets = await readAsset('sector-effects');
  const interpWinner = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30 });
  const interpLoser = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30 });
  const fxWinner = new SectorEffectTimeline(fxAssets);

  const conns = [0, 1].map((slot) => createFakeConn(slot, `Bot${slot}`, { rule: 0, map: 1 }));
  let nowMs = 1000;
  const room = new ServerMatchRoom({
    roomNumber: 5,
    run: 900,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Winner', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Loser', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: (slot) => conns[slot].conn,
    onSendSnapshot: (slot, bytes) => {
      const buf = slot === 0 ? interpWinner : interpLoser;
      const snap = decodeWorldSnapshot(bytes, (t) => buf.getBaseline(t));
      if (snap && !snap.missingBaseline) buf.push(snap, nowMs);
    },
  });
  await room.init();

  // Kill slot 1 with melee recoil 17 -> 20 -> 22
  const p0 = room.players.get(0);
  const p1 = room.players.get(1);
  p1.hp = 0;
  p1.dead = true;
  p1.deathClipComplete = false;
  room.setPlayerReactionHeading(p1, 17, 0);

  let explosionEmissions = 0;
  let hiddenFlips = 0;
  let lastHidden = false;
  let winnerStartX = null;
  let winnerEndX = null;
  let inputTick = 1;

  for (let i = 0; i < 420; i++) {
    nowMs += 1000 / 60;
    // After settlement, winner walks right during the WIN celebration
    if (room.settledEnded) {
      room.enqueueInputBatch(0, {
        renderTick: room.tick,
        ackSnapshotTick: 0,
        commands: [{ tick: inputTick++, controls: { right: true }, actionHint: 0 }],
      });
    }
    // Also stop the room halfway through post-match to prove SnapshotInterpolationBuffer
    // never rewinds renderTick backwards even after snapshots completely stop!
    if (i === 280) room.stop();
    if (!room.ended) room.stepTick();

    const sW = interpWinner.sample(nowMs);
    if (sW) {
      const r = sW.players.find((p) => p.slot === 1);
      const hidden = nativeRemoteBodyHidden({ isPvp: true, dead: r.dead, confirmedDown: r.confirmedDown, deathClipComplete: r.confirmedDown, group: r.group });
      if (hidden !== lastHidden) {
        hiddenFlips++;
        lastHidden = hidden;
      }
      const before = fxWinner.history.length;
      fxWinner.step(1 / 60, [{ key: 'remote-1', pose: r, model: hs, stem: 'hs', serial: r.actionSerial, active: !r.dead || (r.group === 22 && !r.confirmedDown) }]);
      for (let k = before; k < fxWinner.history.length; k++) {
        if (fxWinner.history[k].effectId === 175 || fxWinner.history[k].effectId === 179) explosionEmissions++;
      }
    }
    const sL = interpLoser.sample(nowMs);
    if (sL && room.settledEnded) {
      const w = sL.players.find((p) => p.slot === 0);
      if (winnerStartX === null) winnerStartX = w.x;
      if (i === 275) winnerEndX = w.x;
    }
  }

  assert.equal(room.settledEnded, true);
  assert.equal(hiddenFlips, 1, 'Loser body must hide once after death clip and never reappear');
  assert.equal(lastHidden, true, 'Loser body must remain hidden after death clip');
  assert.equal(explosionEmissions, 4, `HS group-22 explosion (2x175 + 2x179) must emit exactly once, got ${explosionEmissions}`);
  assert.ok(Math.abs(winnerEndX - winnerStartX) > 100, `Winner must stay live and move during post-match celebration on loser spectator view (dx=${winnerEndX - winnerStartX})`);

  // Verify MatchAuthorityManager keeps room active on 0x272a and 0x2f1f (leaderboard) and stops it on 0x2f2a (return)
  const manager = new MatchAuthorityManager({});
  let stopped = false;
  const mockRoom = { ended: false, run: 900, timedOut: false, settledEnded: false, phase: 'playing', elapsedSec: 10, endedAtSec: null, stop() { stopped = true; this.ended = true; } };
  manager.rooms.set(77, mockRoom);
  manager.onGameFrame({ room: { number: 77 }, sector: { run: 900 } }, 0x272a);
  assert.equal(stopped, false, '0x272a must keep ServerMatchRoom running during 5.2s WIN/LOSE celebration');
  manager.onGameFrame({ room: { number: 77 }, sector: { run: 900 } }, 0x2f1f);
  assert.equal(stopped, false, '0x2f1f (results leaderboard) must keep ServerMatchRoom running so spectator sees winner settle cleanly');
  assert.equal(mockRoom.phase, 'result');
  manager.onGameFrame({ room: { number: 77 }, sector: { run: 900 } }, 0x2f2a);
  assert.equal(stopped, true, '0x2f2a (return to room) must stop ServerMatchRoom');

  // Verify midair lethal knockback into the void completes death and settles PvP
  const vConns = [0, 1].map((slot) => createFakeConn(slot, `V${slot}`, { rule: 0, map: 1 }));
  const vRoom = new ServerMatchRoom({
    roomNumber: 6,
    run: 900,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'V0', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'V1', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: (slot) => vConns[slot].conn,
  });
  await vRoom.init();
  const vp1 = vRoom.players.get(1);
  vp1.hp = 0;
  vp1.dead = true;
  vp1.deathClipComplete = false;
  vRoom.setPlayerReactionHeading(vp1, 17, 0);
  vp1.sim.x = -9999;
  vp1.sim.z = -9999;
  vp1.sim.y = -4000;
  vp1.sim.grounded = false;
  vRoom.stepTick();
  assert.equal(vp1.voidDefeat, true);
  assert.equal(vp1.deathClipComplete, true);
  assert.equal(vRoom.settledEnded, true, 'Lethal midair hit into void must complete death and end PvP');
  vRoom.stop();

  // Verify stale snapshot arriving after terminalConfirmed die cannot regress local playerReaction
  const { map: m0, world: w0 } = await buildMapWorld('battle-1');
  const sim = new SectorSimulation(w0, { spawn: m0.playerStarts[0].position, speed: 1000, motion: hs.motion });
  const combat = new SectorCombat(m0, w0, sim, {
    name: 'Loser', type: 1, level: 20, hp: 1000, speed: 1000, attackMin: 50, attackMax: 60, defense: 0,
    guardReduction: 0, criticalChance: 0, evade: 0, equipment: Array(19).fill(0),
  }, hs, new Map(), { authorityMode: 'client', rule: 0, localPlayerSlot: 1, enemies: [] });
  const endTime = hs.motion.groups[22].length / SETTINGS.updatesPerSecond;
  combat.hp = 0;
  combat.completed = true;
  combat.outcome = 'die';
  combat.playerReaction = { group: 22, frameTime: endTime };
  combat.acknowledgeSectorOutcome();
  assert.equal(combat.defeatReady, true);
  combat.applyAuthoritativeLocalState({ hp: 0, dead: true, hasReaction: true, reactionGroup: 20, reactionFrameTime: 0.1 });
  assert.equal(combat.playerReaction.group, 22, 'Stale snapshot must not regress terminal defeat reaction back to group 20');
  assert.equal(combat.defeatReady, true, 'Terminal PvP defeat must stay defeatReady after stale snapshot');

  // Verify applySectorRecoveryState on 0x2f1f (empty deadSlots) does not resurrect confirmedDown PvP remotes in client auth mode
  const winSim = new SectorSimulation(w0, { spawn: m0.playerStarts[0].position, speed: 1000, motion: hs.motion });
  const winCombat = new SectorCombat(m0, w0, winSim, {
    name: 'Winner', type: 1, level: 20, hp: 1000, speed: 1000, attackMin: 50, attackMax: 60, defense: 0,
    guardReduction: 0, criticalChance: 0, evade: 0, equipment: Array(19).fill(0),
  }, hs, new Map(), {
    authorityMode: 'client', rule: 0, localPlayerSlot: 0, enemies: [],
    remotePlayers: [{ slot: 1, position: 1, name: 'Loser', type: 1, level: 20, hp: 1000 }],
  });
  const deadRemote = winCombat.remotePlayers.get(1);
  deadRemote.hp = 0;
  deadRemote.dead = true;
  deadRemote.confirmedDown = true;
  deadRemote.deathClipComplete = true;
  deadRemote.group = 22;
  applySectorRecoveryState({
    combat: winCombat,
    sector: { phase: 'result', outcome: 'clear', recoveryEpoch: 0, deadSlots: [] },
    state: { appliedRecoveryEpoch: 0, appliedPackEpochs: new Set() },
  });
  assert.equal(deadRemote.confirmedDown, true, 'Result state with empty deadSlots must not resurrect confirmedDown PvP remote');
  assert.equal(deadRemote.group, 22);
});

test('Defeated PvP loser keeps smooth 30Hz spectator snapshots across LOSE banner without 1s missingBaseline stutter', async () => {
  const { MatchNetTransport } = await import('../src/net-transport.js');
  const { SnapshotInterpolationBuffer } = await import('../src/net-interpolation.js');

  const conns = [0, 1].map((slot) => createFakeConn(slot, `S${slot}`, { rule: 0, map: 1 }));
  const clientInterp = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30 });
  let missingCount = 0;
  let receivedCount = 0;

  const { decodeInputBatch } = await import('../src/net-protocol.js');
  let nowMs = 1000;
  let room = null;
  const transport = new MatchNetTransport({
    webrtcEnabled: false,
    sendWsBinary: (bytes) => {
      if (!room) return false;
      const batch = decodeInputBatch(bytes);
      if (batch) room.enqueueInputBatch(1, batch);
      return true;
    },
    resolveBaseline: (tick) => clientInterp.getBaseline(tick),
    onSnapshot: (snap) => {
      receivedCount++;
      clientInterp.push(snap, nowMs);
    },
  });
  const origHandle = transport.handleBinaryPacket.bind(transport);

  room = new ServerMatchRoom({
    roomNumber: 8,
    run: 910,
    rule: 0,
    mapWireId: 1,
    matchSeed: 0,
    hostSlot: 0,
    slots: [
      { slot: 0, position: 0, name: 'Winner', type: 1, level: 20, hp: 1000, speed: 1000, host: true },
      { slot: 1, position: 1, name: 'Loser', type: 1, level: 20, hp: 1000, speed: 1000, host: false },
    ],
    getGameConnection: (slot) => conns[slot].conn,
    onSendSnapshot: (slot, bytes) => {
      if (slot !== 1) return;
      const beforeMissed = transport.snapshotsMissed;
      origHandle(bytes);
      if (transport.snapshotsMissed > beforeMissed) missingCount++;
    },
  });
  await room.init();

  // Warm up with normal ACKs so slot 1 has an active lastBaselineTick prior to defeat
  for (let i = 1; i <= 10; i++) {
    room.enqueueInputBatch(1, {
      ackSnapshotTick: transport.lastSnapshotTick,
      renderTick: clientInterp.getRenderTick(),
      latestInputTick: i,
      commands: [{ tick: i, controls: {}, actionHint: 0 }],
    });
    room.stepTick();
    nowMs += 1000 / 60;
  }

  // Kill slot 1 and settle match (loser enters LOSE banner, stops sending movement inputs)
  const rp0 = room.players.get(0);
  const rp1 = room.players.get(1);
  rp1.hp = 0;
  rp1.dead = true;
  rp1.voidDefeat = true;
  rp1.deathClipComplete = true;
  room.stepTick();
  nowMs += 1000 / 60;
  assert.equal(room.settledEnded, true);
  assert.equal(rp1.lastBaselineTick, 0, 'Settlement must reset lastBaselineTick so post-defeat keyframes stay clean');

  // Part A: Even without ANY ACKs from loser over 150 ticks (2.5s), server SNAPSHOT_HISTORY_LIMIT (24 < 32)
  // prevents delta baselines older than client interpBuffer.maxSnapshots (32), yielding zero missingBaseline drops.
  let maxGapSec = 0;
  let lastSampleServerTick = clientInterp.sample(nowMs)?.serverTick ?? 0;
  for (let i = 0; i < 150; i++) {
    // Winner keeps running right during post-match celebration
    room.enqueueInputBatch(0, {
      ackSnapshotTick: 0,
      renderTick: 0,
      latestInputTick: i + 1,
      commands: [{ tick: i + 1, controls: { right: true, run: true }, actionHint: 0 }],
    });
    room.stepTick();
    nowMs += 1000 / 60;
    const sample = clientInterp.sample(nowMs);
    if (sample && sample.serverTick > lastSampleServerTick) {
      maxGapSec = Math.max(maxGapSec, (sample.serverTick - lastSampleServerTick) / 60);
      lastSampleServerTick = sample.serverTick;
    }
  }
  assert.equal(missingCount, 0, 'Loser must receive zero missingBaseline drops across 2.5s post-defeat banner');
  assert.ok(maxGapSec < 0.25, `Spectator interpolation timeline must advance smoothly without 1s gaps (maxGap=${maxGapSec.toFixed(3)}s)`);

  // Part B: Verify sendSnapshotAck keeps lastBaselineTick advancing with zero queued input commands
  const ackSentTick = transport.lastSnapshotTick;
  const prevLastInput = rp1.lastInputTick;
  assert.equal(transport.sendSnapshotAck(clientInterp.getRenderTick(), ackSentTick), true);
  assert.equal(rp1.lastBaselineTick, ackSentTick, 'sendSnapshotAck must update server lastBaselineTick');
  assert.equal(rp1.lastInputTick, prevLastInput, 'sendSnapshotAck must not mutate lastInputTick');
  assert.equal(rp1.inputQueue.size, 0, 'sendSnapshotAck must not enqueue phantom inputs');

  transport.close();
  room.stop();
});
