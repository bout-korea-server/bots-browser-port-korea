import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  NATIVE_ANIMATION_CADENCE_MS,
  NATIVE_ANIMATION_FPS,
  NATIVE_LOOPING_GROUPS,
  NATIVE_ACTION_GROUPS,
  BON_EVENT_FLAGS,
  decodeNativeBon,
  decodeNativeEff,
  transformVector3,
  multiplyMatrices,
  composeActorMatrix,
  NativeBonClip,
  NativeSkeleton,
  NativeAnimationPlayer,
  NativeEffectPlayer
} from '../src/native-animation.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const CLIENT_ROOT = join(__dirname, '../../Bots');

test('native animation constants and cadence match bots.exe update loop', () => {
  assert.equal(NATIVE_ANIMATION_CADENCE_MS, 33);
  assert.equal(Math.round(NATIVE_ANIMATION_FPS), 30);
  assert.ok(NATIVE_LOOPING_GROUPS.has(0)); // Idle
  assert.ok(NATIVE_LOOPING_GROUPS.has(1)); // Walk
  assert.ok(NATIVE_LOOPING_GROUPS.has(2)); // Run
  assert.ok(NATIVE_LOOPING_GROUPS.has(28)); // Guard hold
  assert.ok(!NATIVE_LOOPING_GROUPS.has(7)); // Ground punch 1 is finite
  assert.ok(!NATIVE_LOOPING_GROUPS.has(22)); // Death is finite
  assert.equal(NATIVE_ACTION_GROUPS.IDLE, 0);
  assert.equal(NATIVE_ACTION_GROUPS.ATTACK_1, 7);
  assert.equal(NATIVE_ACTION_GROUPS.DEATH, 22);
  assert.equal(NATIVE_ACTION_GROUPS.TRANSFORM_LOOP, 24);
});

test('matrix math and transformations match Direct3D row-major conventions', () => {
  const identity = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    0, 0, 0, 1
  ]);

  const p = [10, 20, 30];
  const transformed = transformVector3(p, identity);
  assert.deepEqual(transformed, [10, 20, 30]);

  const translation = new Float32Array([
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    5, 10, 15, 1
  ]);
  const translated = transformVector3(p, translation);
  assert.deepEqual(translated, [15, 30, 45]);

  const mult = multiplyMatrices(identity, translation);
  assert.deepEqual(Array.from(mult), Array.from(translation));

  const poseMat = composeActorMatrix({ x: 100, y: 50, z: -200, facing: 0, scale: 2 });
  assert.equal(poseMat[12], 100);
  assert.equal(poseMat[13], 50);
  assert.equal(poseMat[14], -200);
  assert.equal(poseMat[0], 2);
  assert.equal(poseMat[5], 2);
  assert.equal(poseMat[10], 2);
});

test('decodeNativeBon decodes original starter character BON files', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'))) return t.skip('raw native BON files not bundled');
  for (const stem of ['az', 'hs', 'gr']) {
    const filePath = join(CLIENT_ROOT, `data/models/${stem}_bone.bon`);
    const buffer = fs.readFileSync(filePath);
    const bon = decodeNativeBon(buffer);

    assert.ok(bon.boneCount > 0);
    assert.ok(bon.frameCount > 100);
    assert.ok(bon.groupCount >= 40);
    assert.equal(bon.groupLengths.reduce((a, b) => a + b, 0), bon.frameCount);

    // Native parameters 34..58
    assert.ok(Number.isFinite(bon.nativeParameters['34']));
    assert.ok(Number.isFinite(bon.nativeParameters['38']));

    // Bone tracks
    assert.equal(bon.bones.length, bon.boneCount);
    for (const bone of bon.bones) {
      assert.ok(bone.name.length > 0);
      assert.equal(bone.matrices.length, bon.frameCount * 16);
      assert.ok(Number.isFinite(bone.matrices[0]));
    }

    // Reference volumes (body box is type 0 with 8 vertices)
    const bodyRef = bon.references.find(r => r.type === 0);
    assert.ok(bodyRef, `Missing body reference for ${stem}`);
    assert.equal(bodyRef.points.length, 8);
    assert.equal(bodyRef.planes.length, 6);

    // Events
    assert.ok(bon.events.length > 0);
    for (const evt of bon.events) {
      assert.ok(Number.isInteger(evt.effectId));
      assert.ok(Number.isInteger(evt.group));
      assert.ok(Number.isInteger(evt.frame));
      assert.equal(evt.matrix.length, 16);
    }
  }
});

test('decodeNativeBon decodes original transformed and monster BON files', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/models/az_trans_000.bon'))) return t.skip('raw native BON files not bundled');
  for (const name of ['data/models/az_trans_000.bon', 'data/monster/planet01_mon01.bon', 'data/monster/planet01_mon03.bon']) {
    const filePath = join(CLIENT_ROOT, name);
    const buffer = fs.readFileSync(filePath);
    const bon = decodeNativeBon(buffer);

    assert.ok(bon.boneCount > 0);
    assert.ok(bon.frameCount > 0);
    assert.equal(bon.groupLengths.reduce((a, b) => a + b, 0), bon.frameCount);
    assert.equal(bon.bones.length, bon.boneCount);
  }
});

test('decodeNativeBon fails closed on truncated or corrupted buffers', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'))) return t.skip('raw native BON files not bundled');
  const filePath = join(CLIENT_ROOT, 'data/models/az_bone.bon');
  const buffer = fs.readFileSync(filePath);

  assert.throws(() => decodeNativeBon(buffer.subarray(0, 50)), /Truncated BON header/);
  assert.throws(() => decodeNativeBon(buffer.subarray(0, buffer.byteLength - 100)), /Truncated/);
});

test('decodeNativeEff decodes original EFF effect files', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/effects/basicll.eff'))) return t.skip('raw native EFF files not bundled');
  for (const name of ['basicll.eff', 'flame_yel.eff', 'smoke_black.eff', 'BasicL.eff']) {
    const filePath = join(CLIENT_ROOT, `data/effects/${name}`);
    const buffer = fs.readFileSync(filePath);
    const eff = decodeNativeEff(buffer);

    assert.ok(eff.meshCount > 0);
    assert.ok(eff.frameCount > 0);
    assert.equal(eff.settings.length, eff.frameCount);

    for (const setting of eff.settings) {
      assert.equal(setting.length, 6);
      assert.ok(Number.isFinite(setting[0])); // opacity
      assert.ok(Number.isFinite(setting[1])); // scaleX
      assert.ok(Number.isFinite(setting[4])); // rotY
    }

    assert.equal(eff.meshes.length, eff.meshCount);
    for (const mesh of eff.meshes) {
      assert.ok(mesh.positions.length > 0);
      assert.equal(mesh.positions.length % 3, 0);
      assert.equal(mesh.uvs.length, (mesh.positions.length / 3) * 2);
      assert.ok(mesh.indices.length > 0);
      assert.equal(mesh.indices.length % 3, 0);
      assert.equal(mesh.tracks.length, eff.frameCount * 16);
    }
  }
});

test('decodeNativeEff fails closed on invalid buffers', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/effects/basicll.eff'))) return t.skip('raw native EFF files not bundled');
  const filePath = join(CLIENT_ROOT, 'data/effects/basicll.eff');
  const buffer = fs.readFileSync(filePath);

  assert.throws(() => decodeNativeEff(buffer.subarray(0, 20)), /Truncated EFF header/);
  assert.throws(() => decodeNativeEff(buffer.subarray(0, buffer.byteLength - 10)), /Truncated/);
});

test('NativeAnimationPlayer advances frames, asserts clip finish, and loops appropriately', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'))) return t.skip('raw native BON files not bundled');
  const buffer = fs.readFileSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'));
  const bon = decodeNativeBon(buffer);
  const player = new NativeAnimationPlayer(bon);

  // Default is group 0 (idle)
  assert.equal(player.group, 0);
  assert.equal(player.frame, 0);
  assert.equal(player.finished, false);

  // Group 0 is looping
  const idleLength = bon.groups[0].length;
  for (let i = 0; i < idleLength * 2; i++) {
    player.step(1 / NATIVE_ANIMATION_FPS);
  }
  assert.equal(player.finished, false);
  assert.ok(player.frame < idleLength);

  // Switch to finite attack group 7
  player.play(7);
  assert.equal(player.group, 7);
  assert.equal(player.frame, 0);
  assert.equal(player.finished, false);

  const attackLength = bon.groups[7].length;
  for (let i = 0; i < attackLength; i++) {
    player.step(1 / NATIVE_ANIMATION_FPS);
  }
  assert.equal(player.finished, true);
  assert.equal(player.frame, attackLength - 1);
});

test('NativeAnimationPlayer emits BON frame events at authored frames', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'))) return t.skip('raw native BON files not bundled');
  const buffer = fs.readFileSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'));
  const bon = decodeNativeBon(buffer);
  const player = new NativeAnimationPlayer(bon);

  const receivedEvents = [];
  player.onEvent(evt => receivedEvents.push(evt));

  // Play group 0: Surge has Bone06 flame event at frame 0
  player.play(0);
  player.step(1 / NATIVE_ANIMATION_FPS);

  assert.ok(receivedEvents.length >= 1);
  const flame = receivedEvents.find(e => e.effectId === 104);
  assert.ok(flame);
  assert.equal(flame.bone, 'Bone06');
  assert.equal(flame.linked, true);
});

test('NativeSkeleton computes world bone matrices and reference volume points', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'))) return t.skip('raw native BON files not bundled');
  const buffer = fs.readFileSync(join(CLIENT_ROOT, 'data/models/az_bone.bon'));
  const bon = decodeNativeBon(buffer);
  const player = new NativeAnimationPlayer(bon);

  const actorPose = { x: 50, y: 10, z: -100, facing: Math.PI / 2, scale: 1.0 };
  const worldRefs = player.getWorldReferences(actorPose);

  assert.ok(worldRefs.length > 0);
  const body = worldRefs.find(r => r.type === 0);
  assert.ok(body);
  assert.equal(body.points.length, 8);

  for (const pt of body.points) {
    assert.equal(pt.length, 3);
    assert.ok(Number.isFinite(pt[0]));
    assert.ok(Number.isFinite(pt[1]));
    assert.ok(Number.isFinite(pt[2]));
  }
});

test('NativeEffectPlayer manages effect lifecycles, linked loops and settings evaluation', t => {
  if (!existsSync(join(CLIENT_ROOT, 'data/effects/basicll.eff'))) return t.skip('raw native EFF files not bundled');
  const effBuffer = fs.readFileSync(join(CLIENT_ROOT, 'data/effects/basicll.eff'));
  const effData = decodeNativeEff(effBuffer);

  const effectPlayer = new NativeEffectPlayer();
  effectPlayer.registerEffect(104, effData, true); // 104 basicll.eff is additive

  const fakeEvent = {
    index: 0,
    effectId: 104,
    group: 0,
    frame: 0,
    linked: true,
    scale: 0.3,
    matrix: new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]),
    flags: [0, 0, BON_EVENT_FLAGS.FOLLOW_BONE, BON_EVENT_FLAGS.FOLLOW_ACTOR, 0, BON_EVENT_FLAGS.LINKED_LOOP, 0, 0, 0]
  };

  const actorPose = { x: 0, y: 0, z: 0, facing: 0, scale: 1 };
  const inst = effectPlayer.spawn(fakeEvent, { ownerKey: 'player', actorPose, serial: 1 });

  assert.ok(inst);
  assert.equal(inst.isAdditive, true);
  assert.equal(effectPlayer.instances.length, 1);

  // Advance time: linked effect should remain active while owner is active in group 0
  const owners = new Map([['player', { active: true, group: 0, pose: actorPose }]]);
  for (let f = 0; f < 50; f++) {
    effectPlayer.step(1 / NATIVE_ANIMATION_FPS, owners);
  }
  assert.equal(effectPlayer.instances.length, 1);

  // When owner switches group (e.g. death 22), linked effect finishes
  owners.set('player', { active: true, group: 22, pose: actorPose });
  for (let f = 0; f < effData.frameCount; f++) {
    effectPlayer.step(1 / NATIVE_ANIMATION_FPS, owners);
  }
  assert.equal(effectPlayer.instances.length, 0);
});
