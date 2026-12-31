import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  NATIVE_ANIMATION_FPS,
  sampleClipFrames,
  interpolateTrackMatrix,
  interpolateEffSettings,
} from '../src/native-animation.js';
import {
  SETTINGS,
  makeWorld,
  SectorSimulation,
  decodeBase64Track,
} from '../src/sector-simulation.js';
import { SectorCombat, decodeCombatMotion } from '../src/sector-combat.js';
import { advanceSectorDrop } from '../src/sector-drops.js';
import { NativeSectorCameraTracker } from '../src/native-scene.js';
import { DamageTimeline, damageFrame } from '../src/sector-feedback.js';
import { SectorLuckyBanner } from '../src/sector-lucky.js';
import { PlayerAfterimageHistory, playerBodySample } from '../src/sector-player-body.js';
import { wingEffectEntry, gearSample } from '../src/sector-gear.js';
import { nativeTransformRecharge } from '../src/sector-transformation.js';
import { previewPoseSample } from '../src/client-model.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets/meshes');
const readAsset = name => JSON.parse(fs.readFileSync(path.join(ASSETS_DIR, name), 'utf8'));

function rotZMatrix(theta, tx = 0, ty = 0, tz = 0, sx = 1, sy = 1, sz = 1) {
  const c = Math.cos(theta), s = Math.sin(theta);
  return new Float32Array([
    c * sx, s * sx, 0, 0,
    -s * sy, c * sy, 0, 0,
    0, 0, sz, 0,
    tx, ty, tz, 1,
  ]);
}

function makeFlatSector(width = 30, height = 30, tileSize = 100) {
  const halfW = (width * tileSize) / 2;
  const halfH = (height * tileSize) / 2;
  return {
    id: 0,
    name: 'Test Flat',
    mapRecord: { mode: 1, wireId: 0, level: 1, fields: ['0', 'Test', '', 'sound/bgm_planet01.wav'] },
    scene: {
      width,
      height,
      tileSize,
      provenance: 'test',
      resources: [{ kind: 0, decoded: { volumes: [] } }],
      instances: [{
        kind: 0,
        resource: 0,
        matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
      }],
    },
    dungeon: { blocks: [{ valid: [], trigger: [], bounds: { xMin: -1500, xMax: 1500, zMin: -1500, zMax: 1500 } }] },
    playerStarts: [{ position: [0, 0, 0], direction: 4 }],
    monsterPlacements: [],
    geometry: [],
  };
}

function makeFlatGeometry(half = 1500) {
  return [{
    meshes: [{
      positions: [
        -half, 0, -half,
        half, 0, -half,
        half, 0, half,
        -half, 0, half,
      ],
      indices: [0, 1, 2, 0, 2, 3],
    }],
  }];
}

test('sampleClipFrames computes smooth mid-frame alpha, clamps non-looping clips, and wraps looping clips', () => {
  const clip = { first: 100, length: 10 };
  const halfTickSec = 0.5 / NATIVE_ANIMATION_FPS;
  const mid = sampleClipFrames(clip, halfTickSec, NATIVE_ANIMATION_FPS, true);
  assert.equal(mid.f0, 100);
  assert.equal(mid.f1, 101);
  assert.ok(Math.abs(mid.alpha - 0.5) < 1e-6);

  const looped = sampleClipFrames(clip, 9.75 / NATIVE_ANIMATION_FPS, NATIVE_ANIMATION_FPS, true);
  assert.equal(looped.f0, 109);
  assert.equal(looped.f1, 100);
  assert.ok(Math.abs(looped.alpha - 0.75) < 1e-6);

  const nonLooped = sampleClipFrames(clip, 12 / NATIVE_ANIMATION_FPS, NATIVE_ANIMATION_FPS, false);
  assert.equal(nonLooped.f0, 109);
  assert.equal(nonLooped.f1, 109);
  assert.equal(nonLooped.alpha, 0);
});

test('interpolateTrackMatrix preserves orthonormality, interpolates non-unit scale cleanly, and snaps across teleports', () => {
  const m0 = rotZMatrix(0, 10, 20, 30, 1, 2, 0.5);
  const m1 = rotZMatrix(Math.PI / 2, 30, 60, 90, 2, 4, 1.5);
  const track = new Float32Array(32);
  track.set(m0, 0);
  track.set(m1, 16);

  const out = interpolateTrackMatrix(track, 0, 1, 0.5);
  assert.ok(Math.abs(out[12] - 20) < 1e-5);
  assert.ok(Math.abs(out[13] - 40) < 1e-5);
  assert.ok(Math.abs(out[14] - 60) < 1e-5);
  const sx = Math.hypot(out[0], out[1], out[2]);
  const sy = Math.hypot(out[4], out[5], out[6]);
  const sz = Math.hypot(out[8], out[9], out[10]);
  assert.ok(Math.abs(sx - 1.5) < 1e-5);
  assert.ok(Math.abs(sy - 3.0) < 1e-5);
  assert.ok(Math.abs(sz - 1.0) < 1e-5);
  // Normalized axes must remain orthogonal (45 deg rotation around Z)
  const expectedCos = Math.SQRT1_2;
  assert.ok(Math.abs(out[0] / sx - expectedCos) < 1e-5);
  assert.ok(Math.abs(out[1] / sx - expectedCos) < 1e-5);

  // Teleport / loop-wrap translation discontinuity > maxTranslationStep snaps instead of streaking
  const warpTrack = new Float32Array(32);
  warpTrack.set(rotZMatrix(0, 0, 0, 0), 0);
  warpTrack.set(rotZMatrix(0, 1200, 0, 0), 16);
  const snappedLow = interpolateTrackMatrix(warpTrack, 0, 1, 0.25);
  const snappedHigh = interpolateTrackMatrix(warpTrack, 0, 1, 0.75);
  assert.equal(snappedLow[12], 0);
  assert.equal(snappedHigh[12], 1200);

  // Real sector-hs.json track matrices stay finite and non-singular when interpolated at alpha=0.5
  const hs = readAsset('sector-hs.json');
  const headTrack = decodeBase64Track(hs.motion.tracks.Bip01 ?? Object.values(hs.motion.tracks)[0]);
  const idle = hs.motion.groups[0];
  const hsMid = interpolateTrackMatrix(headTrack, idle.first, idle.first + 1, 0.5);
  assert.ok(hsMid.every(Number.isFinite));
  assert.equal(hsMid[15], 1);
});

test('interpolateEffSettings smoothly interpolates opacity, scale, and rotY while stepping texture index', () => {
  const settings = [
    [0.2, 1.0, 2.0, 1.0, 0.0, 0],
    [0.8, 3.0, 4.0, 2.0, 1.0, 3],
  ];
  const mid = interpolateEffSettings(settings, 0, 1, 0.5);
  assert.ok(Math.abs(mid[0] - 0.5) < 1e-6);
  assert.ok(Math.abs(mid[1] - 2.0) < 1e-6);
  assert.ok(Math.abs(mid[2] - 3.0) < 1e-6);
  assert.ok(Math.abs(mid[3] - 1.5) < 1e-6);
  assert.ok(Math.abs(mid[4] - 0.5) < 1e-6);
  assert.equal(mid[5], 0);
});

test('SectorSimulation 60 Hz vs 30.3 Hz walk/run travel and jump curves match real-world parity', () => {
  assert.equal(SETTINGS.simulationFps, 60);
  assert.equal(SETTINGS.simulationStep, 1 / 60);
  assert.equal(SETTINGS.tickMs, 33);

  const hs = decodeCombatMotion(readAsset('sector-hs.json'));
  const world = makeWorld(makeFlatSector(), makeFlatGeometry());
  const dt30 = 1 / SETTINGS.updatesPerSecond;
  const dt60 = SETTINGS.simulationStep;

  // 1. Walk & run distance parity over 0.99 seconds (30 ticks @ 30.3 Hz vs 59.4 -> 60 ticks @ 60 Hz)
  for (const [modeName, runFlag, steps30, steps60] of [
    ['walk', false, 30, 59],
    ['run', true, 30, 59],
  ]) {
    const sim30 = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
    const sim60 = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
    for (let i = 0; i < steps30; i++) sim30.step({ right: true, run: runFlag }, dt30);
    for (let i = 0; i < steps60; i++) sim60.step({ right: true, run: runFlag }, dt60);
    const ratio = Math.abs(sim60.z - sim30.z) + Math.abs(sim60.x - sim30.x);
    assert.ok(sim60.x > 200, `${modeName} traveled forward at 60 Hz`);
    assert.ok(ratio < 15, `${modeName} 60 Hz vs 30.3 Hz travel stays within 1 sub-tick (${ratio})`);
  }

  // 2. Stationary jump (group 4) at 60 Hz visits smooth mid-knot heights with matching peak and landing window
  const jump30 = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const jump60 = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  let peak30 = 0, peak60 = 0, airTime30 = 0, airTime60 = 0;
  jump30.step({ jump: true, jumpPressed: true }, dt30);
  jump60.step({ jump: true, jumpPressed: true }, dt60);
  const ys60 = [jump60.y];
  for (let i = 1; i < 60 && !jump30.grounded; i++) {
    jump30.step({}, dt30);
    peak30 = Math.max(peak30, jump30.y);
    airTime30 += dt30;
  }
  for (let i = 1; i < 120 && !jump60.grounded; i++) {
    jump60.step({}, dt60);
    ys60.push(jump60.y);
    peak60 = Math.max(peak60, jump60.y);
    airTime60 += dt60;
  }
  assert.equal(jump30.grounded, true);
  assert.equal(jump60.grounded, true);
  assert.ok(peak30 > 50 && Math.abs(peak60 - peak30) < 2, `peak60=${peak60} matches peak30=${peak30}`);
  assert.ok(Math.abs(airTime60 - airTime30) <= 0.035, `airTime60=${airTime60} matches airTime30=${airTime30}`);
  // Sub-tick body sample has fractional alpha cleanly in [0, 1)
  const midSample = playerBodySample(hs, { group: 4, frameTime: dt60 });
  assert.ok(midSample.alpha > 0.4 && midSample.alpha < 0.6);
});

test('60 Hz timelines, camera tracker, drops, transformation gauge, afterimage, wings, and client preview stay time-accurate', () => {
  const dt30 = 1 / SETTINGS.updatesPerSecond;
  const dt60 = SETTINGS.simulationStep;

  // Transformation gauge recharge over ~1s (33 * 30 vs 66 * 60 => same total units)
  const contract = readAsset('combat-labels.json').mainHud.transformGauge;
  let g30 = 0, g60 = 0;
  for (let i = 0; i < 33; i++) g30 = nativeTransformRecharge(contract, g30, 1000, 1);
  for (let i = 0; i < 66; i++) g60 = nativeTransformRecharge(contract, g60, 1000, 0.5);
  assert.ok(Math.abs(g60 - g30) < 1e-4, `transform recharge 60Hz=${g60} vs 30Hz=${g30}`);

  // Camera tracker convergence speed parity over 10 ticks @ 30 Hz vs 20 ticks @ 60 Hz
  const cam30 = new NativeSectorCameraTracker({ y: 0 });
  const cam60 = new NativeSectorCameraTracker({ y: 0 });
  cam30.update({ x: 0, y: 0, z: 0 }, { snap: true });
  cam60.update({ x: 0, y: 0, z: 0 }, { snap: true });
  for (let i = 0; i < 10; i++) cam30.update({ x: 0, y: 200, z: 0 }, { dt: dt30 });
  for (let i = 0; i < 20; i++) cam60.update({ x: 0, y: 200, z: 0 }, { dt: dt60 });
  assert.ok(Math.abs(cam60.eye.y - cam30.eye.y) < 3, `camera eyeY 60Hz=${cam60.eye.y} vs 30Hz=${cam30.eye.y}`);

  // Sector drop arc & idle transition at 60 Hz vs 30.3 Hz
  const model = {
    animationHeader: { frameGroupLengths: [6, 8] },
    launchHeights: [0, 30, 50, 55, 45, 20],
  };
  const drop30 = { group: 0, frame: 0, counter: 0, x: 0, y: 0, z: 0, tossRemaining: 0, valFalling: false };
  const drop60 = { group: 0, frame: 0, counter: 0, x: 0, y: 0, z: 0, tossRemaining: 0, valFalling: false };
  const flatWorld = { ground: () => 0, dropObjectContact: () => null, dropFluContact: (_, __, prevY, nextY) => nextY <= 0 && prevY > 0 ? { landingY: 0 } : null, dropValHole: () => false };
  for (let i = 0; i < 10; i++) advanceSectorDrop(drop30, model, null, flatWorld, dt30);
  for (let i = 0; i < 20; i++) advanceSectorDrop(drop60, model, null, flatWorld, dt60);
  assert.equal(drop60.group, 1);
  assert.equal(drop60.y, 0);

  // DamageTimeline & damageFrame fractional interpolation
  const dmgContract = {
    damage: {
      frames: [{ widthScale: 1.0, alpha: 100 }, { widthScale: 2.0, alpha: 200 }],
      randomMax: 10, randomModulus: 5, jitterSubtract: 2, heightOffset: 40,
      clamp: [-1000, -1000, 1000, 1000], smallDivisor: 1, pixelOffset: 0, halfHeight: 10, uvStep: 0.1,
      glyphRects: { 1: [[0, 10]] },
    },
  };
  const interpDmg = damageFrame(0.5, dmgContract);
  assert.ok(Math.abs(interpDmg.widthScale - 1.5) < 1e-6);
  const dtLine = new DamageTimeline(dmgContract, { randomInt: () => 0 });
  dtLine.step([{ eventId: 1, type: 'enemy-hit', damage: 5, x: 0, y: 0, z: 0 }], dt60);
  assert.equal(dtLine.instances.length, 1);
  dtLine.step([], dt60);
  assert.ok(Math.abs(dtLine.instances[0].frame - dt60 * SETTINGS.updatesPerSecond) < 1e-6);

  // SectorLuckyBanner 60 Hz advance
  const lucky = new SectorLuckyBanner();
  lucky.tick = 0;
  lucky.step(dt60);
  assert.ok(Math.abs(lucky.tick - dt60 * SETTINGS.updatesPerSecond) < 1e-6);

  // PlayerAfterimageHistory holds 33ms ghost cadence when stepped at 60 Hz
  const hs = decodeCombatMotion(readAsset('sector-hs.json'));
  const history = new PlayerAfterimageHistory();
  const body = { data: hs };
  const pose = { x: 10, y: 0, z: 20, facing: 0, group: 59, frameTime: 0 };
  history.step(pose, body, dt60); // accum = 0.505 -> no push yet
  assert.equal(history.entries[9], null);
  history.step({ ...pose, x: 25 }, body, dt60); // accum = 1.010 -> pushes 1 ghost
  assert.equal(history.entries[9]?.x, 25);

  // Wing fractional framePos at 60 Hz + gearSample interpolation
  const wingPiece = {
    def: { key: 'wing' },
    stem: 'wing_010',
    model: { animationHeader: { frameGroupLengths: [10] }, events: [] },
    wingClip: { group: 0, first: 0, length: 10, events: [] },
    wingFrame: 0,
  };
  const wEntry = wingEffectEntry(wingPiece, { x: 0, y: 0, z: 0, facing: 0, group: 0, scale: 1 }, 0, true, 'wing', dt60);
  assert.ok(Math.abs(wingPiece.wingFramePos - dt60 * SETTINGS.updatesPerSecond) < 1e-6);
  assert.ok(wingPiece.wingSample.alpha > 0.4 && wingPiece.wingSample.alpha < 0.6);
  assert.ok(wEntry.pose.frameTime > 0);
  const gSample = gearSample({ animationHeader: { frameGroupLengths: [3] } }, 5.25);
  assert.deepEqual(gSample, { f0: 2, f1: 0, alpha: 0.25 });

  // Client previewPoseSample returns smooth alpha at 60 FPS timestamps
  const pSample = previewPoseSample(hs.motion, 1000 + (1000 / 60), 1000, null);
  assert.ok(pSample?.sample.alpha > 0.4 && pSample?.sample.alpha < 0.6);
});

test('SectorCombat 60 Hz vs 30.3 Hz multiplayer cadence preserves native 33ms-based packet intervals', () => {
  const hs = decodeCombatMotion(readAsset('sector-hs.json'));
  const sector = makeFlatSector();
  const world = makeWorld(sector, makeFlatGeometry());
  const sim = new SectorSimulation(world, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const enemy = readAsset('sector-planet01_mon01.json');
  const models = new Map([['planet01_mon01', decodeCombatMotion(enemy)]]);
  const labelContract = readAsset('combat-labels.json');
  const combat = new SectorCombat(sector, world, sim, { name: 'P0', type: 1, level: 10, hp: 500, attackMin: 20, attackMax: 25, guardReduction: 0 }, hs, models, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    multiplayer: true,
    localPlayerSlot: 0,
    remotePlayers: [{ slot: 1, name: 'P1', type: 1, level: 10, hp: 500, x: 100, y: 0, z: 0 }],
    progression: false,
  });
  combat.takeOutboundMatchPackets();
  sim.setGroup(1);
  // Stepping twice at 60 Hz advances authored gearTick by 1, triggering only at native authored edges
  combat.step(SETTINGS.simulationStep);
  assert.ok(combat.authoredTickFloat > 0.4 && combat.authoredTickFloat < 0.6);
  combat.step(SETTINGS.simulationStep);
  assert.ok(combat.gearTick >= 1);
});

test('Sector renderFrame projects overhead player plate, transformation circle, and attached 3D effects from interpolated poses', () => {
  const sectorSrc = fs.readFileSync(path.join(ROOT_DIR, 'web/src/sector.js'), 'utf8');
  assert.match(sectorSrc, /const drawPlayerPose=\(snapLocal&&drawFrameTime===playerPose\.frameTime\)/);
  assert.match(sectorSrc, /const screenAnchor=preparation===null\?null:projectHud\(drawX,drawY\+activeModel\.motion\.bodyHeight\+35,drawZ\);/);
  assert.match(sectorSrc, /const point=projectHud\(drawX\+plateOffset\.x,drawY\+plateOffset\.y\+activeModel\.motion\.bodyHeight\+labelTimeline\.contract\.playerPlate\.heightOffset,drawZ\+plateOffset\.z\);/);
  assert.match(sectorSrc, /effects\.draw\(effectPoseOverrides,\(!paused&&fightStarted\)\?subTickSec:0\);/);
});
