import test from 'node:test';
import assert from 'node:assert/strict';
import { ClientPredictionController } from '../src/net-prediction.js';
import { SnapshotInterpolationBuffer } from '../src/net-interpolation.js';
import { LagCompensator } from '../src/net-lag-comp.js';
import { MatchNetTransport } from '../src/net-transport.js';
import { encodeWorldSnapshot } from '../src/net-protocol.js';

function makeMockSim(x = 0) {
  return {
    x, y: 0, z: 0, facing: 0, vx: 0, vy: 0, vz: 0,
    group: 0, frameTime: 0, grounded: true,
    step(controls) {
      if (controls.right) this.x += 5;
      if (controls.left) this.x -= 5;
    },
    capturePredictionState() {
      return { x: this.x, y: this.y, z: this.z, group: this.group, grounded: this.grounded, hasReaction: false };
    },
  };
}

test('ClientPredictionController keeps zero error on accurate prediction and smooths small mispredictions', () => {
  const sim = makeMockSim(0);
  const ctrl = new ClientPredictionController({ redundancy: 4, positionEpsilon: 0.35, snapThreshold: 250, decayRate: 18 });

  const b1 = ctrl.recordLocalTick({ right: true }, (sim.step({ right: true }), sim.capturePredictionState()));
  const b2 = ctrl.recordLocalTick({ right: true }, (sim.step({ right: true }), sim.capturePredictionState()));
  assert.equal(b1.latestInputTick, 1);
  assert.equal(b2.commands.length, 2);

  // Exact match on tick 1 -> no reconciliation needed
  const reconciledExact = ctrl.reconcile({
    ackInputTick: 1,
    serverLocalState: { x: 5, y: 0, z: 0, group: 0, grounded: true, hasReaction: false },
    sim,
    applyServerStateFn: () => {},
    stepTickFn: c => sim.step(c),
  });
  assert.equal(reconciledExact, false);
  assert.equal(ctrl.reconciliations, 0);

  // Misprediction at tick 2 (server says player was pushed to x=20 instead of x=10)
  ctrl.recordLocalTick({ right: true }, (sim.step({ right: true }), sim.capturePredictionState())); // tick 3 -> x=15
  const reconciledDiff = ctrl.reconcile({
    ackInputTick: 2,
    serverLocalState: { x: 20, y: 0, z: 0, group: 0, grounded: true, hasReaction: false },
    sim,
    applyServerStateFn: srv => { sim.x = srv.x; },
    stepTickFn: c => sim.step(c),
  });
  assert.equal(reconciledDiff, true);
  assert.equal(ctrl.reconciliations, 1);
  assert.equal(sim.x, 25); // replayed pending tick 3 (+5) onto server x=20
  assert.equal(ctrl.visualError[0], -10); // old visual (15) - new (25)

  // Decay shrinks visual error smoothly without snapping
  ctrl.stepVisualError(0.1);
  assert.ok(Math.abs(ctrl.visualError[0]) < 10 && Math.abs(ctrl.visualError[0]) > 0.5);

  // Huge teleport (> snapThreshold) hard-snaps error to zero
  ctrl.recordLocalTick({ right: true }, (sim.step({ right: true }), sim.capturePredictionState())); // tick 4 -> x=30
  ctrl.reconcile({
    ackInputTick: 3,
    serverLocalState: { x: 500, y: 0, z: 0, group: 0, grounded: true, hasReaction: false },
    sim,
    applyServerStateFn: srv => { sim.x = srv.x; },
    stepTickFn: c => sim.step(c),
  });
  assert.deepEqual(ctrl.visualError, [0, 0, 0]);
  assert.equal(ctrl.snaps, 1);
});

test('SnapshotInterpolationBuffer drops out-of-order snapshots, interpolates shortest angle, and caps extrapolation', () => {
  const buf = new SnapshotInterpolationBuffer({ tickRate: 60, snapshotRate: 30, minDelayMs: 50, maxDelayMs: 135, maxExtrapolationMs: 100 });

  assert.equal(buf.push({ serverTick: 100, players: [{ slot: 1, x: 0, y: 0, z: 0, vx: 60, vy: 0, vz: 0, facing: Math.PI - 0.1, group: 2, actionSerial: 1, frameTime: 0 }], npcs: [] }, 1000), true);
  assert.equal(buf.push({ serverTick: 102, players: [{ slot: 1, x: 100, y: 0, z: 0, vx: 60, vy: 0, vz: 0, facing: -Math.PI + 0.1, group: 2, actionSerial: 1, frameTime: 0.033 }], npcs: [] }, 1033), true);
  // Duplicate & older rejected
  assert.equal(buf.push({ serverTick: 102, players: [], npcs: [] }, 1035), false);
  assert.equal(buf.push({ serverTick: 98, players: [], npcs: [] }, 1040), false);

  // Sample right in the middle of ticks 100..102 -> tick ~101
  buf.renderTick = 101;
  buf.lastSampleNowMs = 1050;
  const mid = buf.sample(1050);
  assert.equal(mid.extrapolated, false);
  assert.ok(Math.abs(mid.players[0].x - 50) < 1);
  // Angle wrapped shortest arc across PI/-PI rather than rotating through 0
  assert.ok(Math.abs(Math.abs(mid.players[0].facing) - Math.PI) < 0.05);

  // Extrapolation past latest tick caps at 100ms
  buf.renderTick = 102 + 6;
  buf.lastSampleNowMs = 1200;
  const ex = buf.sample(1200);
  assert.equal(ex.extrapolated, true);
  assert.ok(ex.players[0].x <= 100 + 60 * 0.105);
});

test('LagCompensator rewinds entity poses accurately and clamps rewind window to 18 ticks (300ms)', () => {
  const comp = new LagCompensator({ maxHistory: 64, maxRewindTicks: 18 });
  for (let tick = 100; tick <= 130; tick++) {
    comp.record(tick, [{ slot: 1, x: tick * 10, y: 0, z: 0, facing: 0, group: 0, frameTime: 0 }], []);
  }

  assert.equal(comp.resolveRewindTick(120, 130), 120);
  // Clamped to 130 - 18 = 112 when client asks for tick 50
  assert.equal(comp.resolveRewindTick(50, 130), 112);

  const actor = { x: 1300, y: 0, z: 0, facing: 0, group: 0, frameTime: 0 };
  let rewoundX = null;
  comp.withRewoundEntities(120, [{ kind: 'player', id: 1, actor }], () => {
    rewoundX = actor.x;
  });
  assert.equal(rewoundX, 1200);
  assert.equal(actor.x, 1300); // Restored unconditionally after callback
});

test('MatchNetTransport resets lastSnapshotTick to request full keyframe when delta baseline is missing', () => {
  let snapshotsCalled = 0;
  const transport = new MatchNetTransport({
    webrtcEnabled: false,
    sendWsBinary: () => true,
    sendWsSignal: () => {},
    resolveBaseline: () => null,
    onSnapshot: () => { snapshotsCalled++; },
  });
  transport.handleBinaryPacket(encodeWorldSnapshot({
    serverTick: 20, rule: 0, phase: 'playing', localSlot: 0, local: { x: 0 }, players: [], npcs: [],
  }, null));
  snapshotsCalled = 0;

  const deltaBytes = encodeWorldSnapshot(
    { serverTick: 22, rule: 0, phase: 'playing', localSlot: 0, ackInputTick: 5, local: { x: 1, y: 0, z: 0 }, players: [], npcs: [] },
    { serverTick: 20, players: [], npcs: [] },
  );
  assert.equal(transport.handleBinaryPacket(deltaBytes), true);
  assert.equal(snapshotsCalled, 0, 'missing-baseline packet must not fire onSnapshot');
  assert.equal(transport.lastSnapshotTick, 0, 'lastSnapshotTick must reset to 0 to request a full keyframe');
  transport.close();
});

test('a fresh predictor resumes after the server input acknowledgement', () => {
  const prediction = new ClientPredictionController();
  const sim = makeMockSim();
  prediction.recordLocalTick({ right: true }, sim.capturePredictionState());
  const serverLocalState = { ...sim.capturePredictionState(), x: 500 };
  assert.equal(prediction.reconcile({
    ackInputTick: 360,
    serverLocalState,
    sim,
    applyServerStateFn: state => Object.assign(sim, state),
    stepTickFn: controls => sim.step(controls),
  }), true);
  assert.equal(sim.x, 500);
  assert.equal(prediction.lastAckedInputTick, 360);
  const resumed = prediction.recordLocalTick({ left: true }, sim.capturePredictionState());
  assert.equal(resumed.latestInputTick, 361);
  assert.equal(resumed.commands.length, 1);
});

test('unordered stale deltas cannot request or cancel snapshot recovery', () => {
  const transport = new MatchNetTransport({
    webrtcEnabled: false,
    resolveBaseline: () => null,
  });
  const snapshot = (serverTick, baselineTick) => encodeWorldSnapshot({
    serverTick, rule: 0, phase: 'playing', localSlot: 0,
    ackInputTick: 1, local: { x: 1 }, players: [], npcs: [],
  }, baselineTick ? { serverTick: baselineTick, players: [], npcs: [] } : null);
  transport.handleBinaryPacket(snapshot(20));
  transport.handleBinaryPacket(snapshot(18, 16));
  assert.equal(transport.lastSnapshotTick, 20, 'late delta must not request a keyframe');
  transport.handleBinaryPacket(snapshot(22, 19));
  assert.equal(transport.lastSnapshotTick, 0, 'new delta without its baseline requests a keyframe');
  transport.handleBinaryPacket(snapshot(19));
  assert.equal(transport.lastSnapshotTick, 0, 'late decodable snapshot must not cancel recovery');
  transport.handleBinaryPacket(snapshot(24));
  assert.equal(transport.lastSnapshotTick, 24);
  transport.close();
});

test('ClientPredictionController passes the acknowledged predicted state so rollback does not leak future chord latches', () => {
  const ctrl = new ClientPredictionController();
  const sim = {
    x: 0, y: 0, z: 0, group: 0, grounded: true,
    chordState: { consumed: false, guardTicks: 0, attackTicks: 0, jumpTicks: 0, transTicks: 0 },
    step(c) {
      if (c.right) this.x += 5;
      if (c.guard && c.jump && !this.chordState.consumed) {
        this.chordState.consumed = true;
        this.group = 57;
      }
    },
    capturePredictionState() {
      return { x: this.x, y: this.y, z: this.z, group: this.group, grounded: this.grounded, hasReaction: false, chordState: { ...this.chordState } };
    },
  };
  // Tick 1: move right (chord not consumed)
  sim.step({ right: true });
  ctrl.recordLocalTick({ right: true }, sim.capturePredictionState());
  // Tick 2: trigger Guard+Jump chord (consumes latch -> group 57)
  sim.step({ guard: true, jump: true });
  ctrl.recordLocalTick({ guard: true, jump: true }, sim.capturePredictionState());
  assert.equal(sim.group, 57);
  assert.equal(sim.chordState.consumed, true);

  // Server corrects tick 1 x from 5 to 12; replay of tick 2 must restore acked chordState so group 57 replays cleanly
  let receivedAcked = null;
  const reconciled = ctrl.reconcile({
    ackInputTick: 1,
    serverLocalState: { x: 12, y: 0, z: 0, group: 0, grounded: true, hasReaction: false },
    sim,
    applyServerStateFn: (srv, acked) => {
      receivedAcked = acked;
      if (acked?.chordState) sim.chordState = { ...acked.chordState };
      sim.x = srv.x;
      sim.group = srv.group;
    },
    stepTickFn: c => sim.step(c),
  });
  assert.equal(reconciled, true);
  assert.equal(receivedAcked.chordState.consumed, false);
  assert.equal(sim.x, 12);
  assert.equal(sim.group, 57, 'replayed tick 2 re-triggers chord instead of dropping it due to leaked future consumed flag');
});
