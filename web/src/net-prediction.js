import { packInputButtons } from './net-protocol.js';

/**
 * Client-side prediction & server reconciliation controller.
 * Keeps a circular buffer of predicted local inputs and smooths residual
 * misprediction offsets exponentially instead of snapping.
 */
export class ClientPredictionController {
  constructor({ maxHistory = 128, redundancy = 4, positionEpsilon = 0.35, snapThreshold = 250, decayRate = 18 } = {}) {
    this.maxHistory = maxHistory;
    this.redundancy = Math.max(1, Math.min(6, redundancy));
    this.positionEpsilon = positionEpsilon;
    this.snapThreshold = snapThreshold;
    this.decayRate = decayRate;
    this.nextInputTick = 1;
    this.lastAckedInputTick = 0;
    this.history = [];
    this.visualError = [0, 0, 0];
    this.reconciliations = 0;
    this.snaps = 0;
  }

  reset() {
    this.nextInputTick = 1;
    this.lastAckedInputTick = 0;
    this.history.length = 0;
    this.visualError = [0, 0, 0];
    this.reconciliations = 0;
    this.snaps = 0;
  }

  recordLocalTick(controls, postState, actionHint = 0) {
    const tick = this.nextInputTick++;
    const cleanControls = {
      left: Boolean(controls.left),
      right: Boolean(controls.right),
      up: Boolean(controls.up),
      down: Boolean(controls.down),
      jump: Boolean(controls.jump),
      jumpPressed: Boolean(controls.jumpPressed),
      attack: Boolean(controls.attack),
      attackPressed: Boolean(controls.attackPressed),
      guard: Boolean(controls.guard),
      run: Boolean(controls.run),
      transform: Boolean(controls.transform),
      transformPressed: Boolean(controls.transformPressed),
      packOrBaseG: Boolean(controls.packOrBaseG),
      baseB: Boolean(controls.baseB),
      mercD: Boolean(controls.mercD),
      emote: Boolean(controls.emote),
    };
    this.history.push({
      tick,
      buttons: packInputButtons(cleanControls),
      actionHint: actionHint & 0xff,
      controls: cleanControls,
      state: postState,
    });
    if (this.history.length > this.maxHistory) {
      this.history.shift();
    }
    const start = Math.max(0, this.history.length - this.redundancy);
    const commands = this.history.slice(start).map(({ buttons, actionHint: hint }) => ({ buttons, actionHint: hint }));
    return { latestInputTick: tick, commands };
  }

  acknowledgeInputTick(ackInputTick) {
    if (!Number.isInteger(ackInputTick) || ackInputTick <= this.lastAckedInputTick) return false;
    this.lastAckedInputTick = ackInputTick;
    // A reloaded client starts at tick 1 while the room keeps its input sequence.
    this.nextInputTick = Math.max(this.nextInputTick, ackInputTick + 1);
    return true;
  }

  reconcile({ ackInputTick, serverLocalState, sim, applyServerStateFn, stepTickFn, captureStateFn = () => sim.capturePredictionState() }) {
    if (!serverLocalState || !this.acknowledgeInputTick(ackInputTick)) return false;

    const idx = this.history.findIndex(entry => entry.tick === ackInputTick);
    if (idx === -1) {
      // History wrapped or server jumped ahead; hard sync to authoritative state.
      this.history.length = 0;
      applyServerStateFn(serverLocalState, null);
      this.visualError = [0, 0, 0];
      this.snaps++;
      return true;
    }

    const predicted = this.history[idx].state;
    const pending = this.history.slice(idx + 1);
    this.history = pending;

    const dx = (predicted.x ?? 0) - (serverLocalState.x ?? 0);
    const dy = (predicted.y ?? 0) - (serverLocalState.y ?? 0);
    const dz = (predicted.z ?? 0) - (serverLocalState.z ?? 0);
    const dist = Math.hypot(dx, dy, dz);
    const sameReactionTime =
      !serverLocalState.hasReaction ||
      serverLocalState.reactionFrameTime === undefined ||
      predicted.reactionFrameTime === undefined ||
      Math.abs(predicted.reactionFrameTime - serverLocalState.reactionFrameTime) <= 0.05;
    const rawAngleDiff = (predicted.facing !== undefined && serverLocalState.facing !== undefined)
      ? Math.abs(Math.atan2(Math.sin(predicted.facing - serverLocalState.facing), Math.cos(predicted.facing - serverLocalState.facing)))
      : 0;
    const velDiff = (predicted.vx !== undefined && serverLocalState.vx !== undefined)
      ? Math.hypot(
          (predicted.vx ?? 0) - (serverLocalState.vx ?? 0),
          (predicted.vy ?? 0) - (serverLocalState.vy ?? 0),
          (predicted.vz ?? 0) - (serverLocalState.vz ?? 0)
        )
      : 0;
    const sameJumpAge = !serverLocalState.jumpAge ||
      predicted.jumpAge === undefined ||
      Math.abs(predicted.jumpAge - serverLocalState.jumpAge) <= 0.05;
    const sameState =
      dist <= this.positionEpsilon &&
      rawAngleDiff <= 0.05 &&
      velDiff <= 120 &&
      (predicted.group ?? 0) === (serverLocalState.group ?? 0) &&
      Boolean(predicted.grounded) === Boolean(serverLocalState.grounded) &&
      Boolean(predicted.hasReaction) === Boolean(serverLocalState.hasReaction) &&
      (predicted.reactionGroup ?? 0) === (serverLocalState.reactionGroup ?? 0) &&
      (predicted.transformed === undefined || serverLocalState.transformed === undefined || Boolean(predicted.transformed) === Boolean(serverLocalState.transformed)) &&
      (predicted.alternateModel === undefined || serverLocalState.alternateModel === undefined || Boolean(predicted.alternateModel) === Boolean(serverLocalState.alternateModel)) &&
      (predicted.airAttackUsed === undefined || serverLocalState.airAttackUsed === undefined || Boolean(predicted.airAttackUsed) === Boolean(serverLocalState.airAttackUsed)) &&
      (predicted.skillFlight === undefined || serverLocalState.skillFlight === undefined || Boolean(predicted.skillFlight) === Boolean(serverLocalState.skillFlight)) &&
      sameJumpAge &&
      sameReactionTime;

    if (sameState) return false;

    const oldX = sim.x + this.visualError[0];
    const oldY = sim.y + this.visualError[1];
    const oldZ = sim.z + this.visualError[2];

    applyServerStateFn(serverLocalState, predicted);
    for (const entry of pending) {
      stepTickFn(entry.controls);
      entry.state = captureStateFn();
    }

    const errX = oldX - sim.x;
    const errY = oldY - sim.y;
    const errZ = oldZ - sim.z;
    const errMag = Math.hypot(errX, errY, errZ);
    this.reconciliations++;

    if (errMag > this.snapThreshold) {
      this.visualError = [0, 0, 0];
      this.snaps++;
    } else if (errMag > 0.05) {
      this.visualError = [errX, errY, errZ];
    } else {
      this.visualError = [0, 0, 0];
    }
    return true;
  }

  stepVisualError(dt) {
    if (dt <= 0) return this.visualError;
    const factor = Math.exp(-this.decayRate * dt);
    this.visualError[0] *= factor;
    this.visualError[1] *= factor;
    this.visualError[2] *= factor;
    if (Math.hypot(this.visualError[0], this.visualError[1], this.visualError[2]) < 0.05) {
      this.visualError[0] = 0;
      this.visualError[1] = 0;
      this.visualError[2] = 0;
    }
    return this.visualError;
  }
}
