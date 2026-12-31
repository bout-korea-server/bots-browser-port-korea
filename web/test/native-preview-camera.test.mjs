import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NATIVE_CAMERA_CONSTANTS,
  NATIVE_PREVIEW_SLOTS,
  createNativeViewMatrix,
  createNativeProjectionMatrix,
  projectNativeVertex,
  rotateCameraAngle,
  createThreeCameraParams
} from '../src/native-preview-camera.js';

test('native preview camera constants match bots.exe disassembly', () => {
  // RAD_PER_DEG from bots.exe 0x009ce78c: float 0.017453292f = pi / 180.0
  assert.equal(NATIVE_CAMERA_CONSTANTS.RAD_PER_DEG, 0.01745329238474369);
  assert.ok(Math.abs(NATIVE_CAMERA_CONSTANTS.RAD_PER_DEG - Math.PI / 180) < 1e-7);

  // FOV from 0x3f490fdb in FUN_0044a800 and FUN_004a96f0: 45.0 degrees = pi / 4
  assert.equal(NATIVE_CAMERA_CONSTANTS.FOV_Y_DEG, 45.0);
  assert.equal(NATIVE_CAMERA_CONSTANTS.FOV_Y_RAD, 0.7853981852531433);
  assert.ok(Math.abs(NATIVE_CAMERA_CONSTANTS.FOV_Y_RAD - Math.PI / 4) < 1e-7);

  // Near and far clipping planes
  assert.equal(NATIVE_CAMERA_CONSTANTS.NEAR_PLANE, 10.0);
  assert.equal(NATIVE_CAMERA_CONSTANTS.FAR_PLANE_SLOT, 1000.0);
  assert.equal(NATIVE_CAMERA_CONSTANTS.FAR_PLANE_GLOBAL, 10000.0);

  // Direct3D render states and transform flags
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DRS_LIGHTING, 137); // 0x89
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DRS_ZENABLE, 14); // 0x0e
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTS_VIEW, 2);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTS_PROJECTION, 3);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTSS_COLOROP, 1);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTSS_COLORARG1, 2);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTSS_COLORARG2, 3);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTSS_ALPHAOP, 4);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTSS_ALPHAARG1, 5);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTSS_ALPHAARG2, 6);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTOP_SELECTARG1, 4);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTOP_MODULATE, 2);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTA_DIFFUSE, 1);
  assert.equal(NATIVE_CAMERA_CONSTANTS.D3DTA_TEXTURE, 2);
});

test('slot 0 (character creation) matches FUN_004a9a50 case 0', () => {
  const slot0 = NATIVE_PREVIEW_SLOTS[0];
  assert.ok(slot0);
  assert.equal(slot0.id, 0);
  assert.equal(slot0.name, 'CREATE');

  // Eye vector at +0x160: (0, 170, -200)
  assert.deepEqual(slot0.eye, { x: 0.0, y: 170.0, z: -200.0 });

  // Target vector at +0x16c: (0, 40, 0)
  assert.deepEqual(slot0.target, { x: 0.0, y: 40.0, z: 0.0 });

  // Up vector at +0x178: (0, 1, 0)
  assert.deepEqual(slot0.up, { x: 0.0, y: 1.0, z: 0.0 });

  // Viewport rect at +0x184: (300, 180, 630, 400)
  assert.deepEqual(slot0.rect, { left: 300, top: 180, right: 630, bottom: 400 });
  assert.equal(slot0.width, 331);
  assert.equal(slot0.height, 221);
  assert.equal(slot0.aspect, 331 / 221);

  // D3DRS_LIGHTING = 0 (unlit)
  assert.equal(slot0.lighting, false);
});

test('room preset 7 initializes the diagonal camera in slot 8', () => {
  const slot8 = NATIVE_PREVIEW_SLOTS[8];
  assert.ok(slot8);
  assert.equal(slot8.id, 8);
  assert.equal(slot8.name, 'ROOM_SELECTED_PREVIEW');

  // Eye vector at +0x300 (4aad0b).
  assert.deepEqual(slot8.eye, { x: -80, y: 150, z: -140 });

  assert.deepEqual(slot8.target, { x: 0, y: 60, z: 0 });

  assert.deepEqual(slot8.up, { x: 0.0, y: 1.0, z: 0.0 });

  assert.deepEqual(slot8.rect, { left: 6, top: 44, right: 242, bottom: 301 });
  assert.equal(slot8.width, 237);
  assert.equal(slot8.height, 258);
  assert.equal(slot8.aspect, 237 / 258);
  assert.equal(slot8.lighting, false);
});

test('slot 5 (myinfo) and slot 10 (shop inventory) match jump table cases', () => {
  const slot5 = NATIVE_PREVIEW_SLOTS[5];
  assert.equal(slot5.name, 'MYINFO');
  assert.deepEqual(slot5.eye, { x: 0.0, y: 180.0, z: -180.0 });
  assert.deepEqual(slot5.target, { x: 0.0, y: 50.0, z: 0.0 });
  assert.deepEqual(slot5.rect, { left: 286, top: 144, right: 510, bottom: 379 });

  const slot10 = NATIVE_PREVIEW_SLOTS[10];
  assert.equal(slot10.name, 'SHOP_INVENTORY');
  assert.deepEqual(slot10.eye, { x: 0.0, y: 170.0, z: -230.0 });
  assert.deepEqual(slot10.target, { x: 0.0, y: 40.0, z: 0.0 });
  assert.deepEqual(slot10.rect, { left: 525, top: 60, right: 799, bottom: 310 });
});

test('createNativeViewMatrix builds Left-Handed view matrix matching D3DXMatrixLookAtLH', () => {
  const eye = { x: 0.0, y: 170.0, z: -200.0 };
  const target = { x: 0.0, y: 40.0, z: 0.0 };
  const up = { x: 0.0, y: 1.0, z: 0.0 };

  const mat = createNativeViewMatrix(eye, target, up);
  assert.equal(mat.length, 16);

  // In D3D LookAtLH, xAxis is cross(up, zAxis) -> for up=(0,1,0) and zAxis along +z:
  // xAxis = (1, 0, 0)
  assert.ok(Math.abs(mat[0] - 1.0) < 1e-12); // m00
  assert.ok(Math.abs(mat[1] - 0.0) < 1e-12); // m01
  assert.ok(Math.abs(mat[2] - 0.0) < 1e-12); // m02

  // Transform Target (0, 40, 0) by ViewMatrix: Target must project to X=0, Y=0 in view space
  const tx = target.x * mat[0] + target.y * mat[4] + target.z * mat[8] + mat[12];
  const ty = target.x * mat[1] + target.y * mat[5] + target.z * mat[9] + mat[13];
  const tz = target.x * mat[2] + target.y * mat[6] + target.z * mat[10] + mat[14];

  assert.ok(Math.abs(tx) < 1e-10, `Target X in view space must be 0, got ${tx}`);
  assert.ok(Math.abs(ty) < 1e-10, `Target Y in view space must be 0, got ${ty}`);
  // Distance from eye (0, 170, -200) to target (0, 40, 0) is sqrt(130^2 + 200^2) = 238.537
  const dist = Math.hypot(target.y - eye.y, target.z - eye.z);
  assert.ok(Math.abs(tz - dist) < 1e-10, `Target Z in view space must equal distance ${dist}, got ${tz}`);
});

test('createNativeProjectionMatrix builds Left-Handed perspective matrix matching D3DXMatrixPerspectiveFovLH', () => {
  const fovRad = Math.PI / 4; // 45 degrees
  const aspect = 331 / 221;
  const nearZ = 10.0;
  const farZ = 1000.0;

  const mat = createNativeProjectionMatrix(fovRad, aspect, nearZ, farZ);
  assert.equal(mat.length, 16);

  const expectedH = 1.0 / Math.tan(Math.PI / 8); // 2.414213562373095
  const expectedW = expectedH / aspect;
  const expectedQ = farZ / (farZ - nearZ); // 1000 / 990 = 1.010101...

  assert.ok(Math.abs(mat[0] - expectedW) < 1e-10); // m00
  assert.ok(Math.abs(mat[5] - expectedH) < 1e-10); // m11
  assert.ok(Math.abs(mat[10] - expectedQ) < 1e-10); // m22
  assert.equal(mat[11], 1.0); // m23 (w' = z in LH)
  assert.ok(Math.abs(mat[14] - (-expectedQ * nearZ)) < 1e-10); // m32
});

test('projectNativeVertex projects target position directly to viewport center', () => {
  const slot0 = NATIVE_PREVIEW_SLOTS[0];
  const viewMat = createNativeViewMatrix(slot0.eye, slot0.target, slot0.up);
  const projMat = createNativeProjectionMatrix(
    NATIVE_CAMERA_CONSTANTS.FOV_Y_RAD,
    slot0.aspect,
    slot0.near,
    slot0.far
  );

  const targetPoint = [slot0.target.x, slot0.target.y, slot0.target.z];
  const result = projectNativeVertex(targetPoint, viewMat, projMat, slot0.rect);

  assert.equal(result.visible, true);

  // Center of viewport (300, 180, 630, 400):
  // center X = 300 + 331 / 2 = 465.5
  // center Y = 180 + 221 / 2 = 290.5
  const expectedCenterX = slot0.rect.left + slot0.width * 0.5;
  const expectedCenterY = slot0.rect.top + slot0.height * 0.5;

  assert.ok(Math.abs(result.screenX - expectedCenterX) < 1e-8);
  assert.ok(Math.abs(result.screenY - expectedCenterY) < 1e-8);
});

test('projectNativeVertex detects clipped points outside near/far or viewport bounds', () => {
  const slot0 = NATIVE_PREVIEW_SLOTS[0];
  const viewMat = createNativeViewMatrix(slot0.eye, slot0.target, slot0.up);
  const projMat = createNativeProjectionMatrix(
    NATIVE_CAMERA_CONSTANTS.FOV_Y_RAD,
    slot0.aspect,
    slot0.near,
    slot0.far
  );

  // Point behind camera: eye is at z = -200, so z = -300 is behind
  const behindPoint = [0, 170, -300];
  const behindResult = projectNativeVertex(behindPoint, viewMat, projMat, slot0.rect);
  assert.equal(behindResult.visible, false);

  // Point beyond far plane: distance > 1000
  const farPoint = [0, 40, 2000];
  const farResult = projectNativeVertex(farPoint, viewMat, projMat, slot0.rect);
  assert.equal(farResult.visible, false);
});

test('rotateCameraAngle implements native FUN_004abf80 1 degree per drag pixel', () => {
  let angle = 0;
  // 0 pixels drag
  assert.equal(rotateCameraAngle(angle, 0), 0);

  // 1 pixel drag = 1 degree = 0.017453292 rad
  angle = rotateCameraAngle(angle, 1);
  assert.equal(angle, NATIVE_CAMERA_CONSTANTS.RAD_PER_DEG);

  // 180 pixels drag = 180 degrees = PI
  const angle180 = rotateCameraAngle(0, 180);
  assert.ok(Math.abs(angle180 - Math.PI) < 1e-7);

  // Negative delta (dragging left)
  const angleLeft = rotateCameraAngle(0, -90);
  assert.ok(Math.abs(angleLeft - (-Math.PI / 2)) < 1e-7);
});

test('createThreeCameraParams generates matching Three.js RH parameters with unlit shading', () => {
  // Slot 0 (creation)
  const params0 = createThreeCameraParams(0, 0);
  assert.equal(params0.slot, 0);
  assert.equal(params0.name, 'CREATE');
  assert.equal(params0.fov, 45.0);
  assert.equal(params0.near, 10.0);
  assert.equal(params0.far, 1000.0);
  assert.equal(params0.radius, 200.0);
  assert.equal(params0.unlit, true);

  // Initial position at angle 0:
  // Native eye: (0, 170, -200). In Three.js with scale.z = -1: (0, 170, 200)
  assert.ok(Math.abs(params0.position.x - 0.0) < 1e-12);
  assert.ok(Math.abs(params0.position.y - 170.0) < 1e-12);
  assert.ok(Math.abs(params0.position.z - 200.0) < 1e-12);
  assert.deepEqual(params0.target, { x: 0.0, y: 40.0, z: -0.0 });

  // Orbit rotation: at angle = PI / 2 (90 degrees right drag)
  // In D3D LH: eye moves to (-200, 170, 0), so Three.js camera position is (-200, 170, 0)
  const params90 = createThreeCameraParams(0, Math.PI / 2);
  assert.ok(Math.abs(params90.position.x - (-200.0)) < 1e-12);
  assert.ok(Math.abs(params90.position.y - 170.0) < 1e-12);
  assert.ok(Math.abs(params90.position.z - 0.0) < 1e-12);

  // Orbit rotation: at angle = -PI / 2 (-90 degrees left drag)
  const paramsMinus90 = createThreeCameraParams(0, -Math.PI / 2);
  assert.ok(Math.abs(paramsMinus90.position.x - 200.0) < 1e-12);
  assert.ok(Math.abs(paramsMinus90.position.y - 170.0) < 1e-12);
  assert.ok(Math.abs(paramsMinus90.position.z - 0.0) < 1e-12);

  // Orbit rotation: at angle = PI (180 degrees)
  const params180 = createThreeCameraParams(0, Math.PI);
  assert.ok(Math.abs(params180.position.x - 0.0) < 1e-12);
  assert.ok(Math.abs(params180.position.y - 170.0) < 1e-12);
  assert.ok(Math.abs(params180.position.z - (-200.0)) < 1e-12);

  // Slot 8 (room selected preview)
  const params8 = createThreeCameraParams(8, 0);
  assert.equal(params8.slot, 8);
  assert.equal(params8.name, 'ROOM_SELECTED_PREVIEW');
  assert.equal(params8.width, 237);
  assert.equal(params8.height, 258);
  assert.equal(params8.radius, Math.hypot(80, 140));
  assert.deepEqual(params8.position, { x: -80, y: 150, z: 140 });
  assert.deepEqual(params8.target, { x: 0, y: 60, z: -0 });
  assert.equal(params8.unlit, true);

  // Assert width and height on slot 0
  assert.equal(params0.width, 331);
  assert.equal(params0.height, 221);
});

test('mathematical identity: Three.js RH projection with scale.z=-1 matches native D3D LH projection across all angles', () => {
  const slot0 = NATIVE_PREVIEW_SLOTS[0];

  const testAngles = [
    0,
    Math.PI / 6, // 30 deg
    Math.PI / 4, // 45 deg
    Math.PI / 3, // 60 deg
    Math.PI / 2, // 90 deg
    Math.PI,     // 180 deg
    -Math.PI / 4, // -45 deg
    -Math.PI / 2  // -90 deg
  ];

  const testVertices = [
    [0.0, 40.0, 0.0],
    [15.0, 75.0, -10.0],
    [-20.0, 25.0, 15.0],
    [5.0, 110.0, -5.0],
    [-10.0, 0.0, 0.0],
    [30.0, 50.0, 20.0]
  ];

  for (const angle of testAngles) {
    // 1. D3D Left-Handed View Space with native rotY (FUN_004abf80):
    const eyeX = slot0.eye.x * Math.cos(angle) + slot0.eye.z * Math.sin(angle);
    const eyeZ = -slot0.eye.x * Math.sin(angle) + slot0.eye.z * Math.cos(angle);
    const d3dEye = { x: eyeX, y: slot0.eye.y, z: eyeZ };
    const d3dView = createNativeViewMatrix(d3dEye, slot0.target, slot0.up);

    // 2. Three.js Right-Handed View Space from createThreeCameraParams:
    const params = createThreeCameraParams(0, angle);
    const threeEye = params.position;
    const threeTarget = params.target;
    const threeUp = { x: 0.0, y: 1.0, z: 0.0 };

    let zx = threeEye.x - threeTarget.x;
    let zy = threeEye.y - threeTarget.y;
    let zz = threeEye.z - threeTarget.z;
    const zLen = Math.hypot(zx, zy, zz);
    zx /= zLen; zy /= zLen; zz /= zLen;

    let xx = threeUp.y * zz - threeUp.z * zy;
    let xy = threeUp.z * zx - threeUp.x * zz;
    let xz = threeUp.x * zy - threeUp.y * zx;
    const xLen = Math.hypot(xx, xy, xz);
    xx /= xLen; xy /= xLen; xz /= xLen;

    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;

    for (const [vx, vy, vz] of testVertices) {
      // D3D LH view coordinates:
      const d3dViewX = vx * d3dView[0] + vy * d3dView[4] + vz * d3dView[8] + d3dView[12];
      const d3dViewY = vx * d3dView[1] + vy * d3dView[5] + vz * d3dView[9] + d3dView[13];

      // Three.js RH view coordinates (object.scale.z = -1, vertex is [vx, vy, -vz]):
      const v3x = vx, v3y = vy, v3z = -vz;
      const dx = v3x - threeEye.x;
      const dy = v3y - threeEye.y;
      const dz = v3z - threeEye.z;

      const threeViewX = xx * dx + xy * dy + xz * dz;
      const threeViewY = yx * dx + yy * dy + yz * dz;

      assert.ok(
        Math.abs(d3dViewX - threeViewX) < 1e-10,
        `X mismatch at angle=${angle}: D3D=${d3dViewX}, Three=${threeViewX}`
      );
      assert.ok(
        Math.abs(d3dViewY - threeViewY) < 1e-10,
        `Y mismatch at angle=${angle}: D3D=${d3dViewY}, Three=${threeViewY}`
      );
    }
  }
});

test('RESULT_AWARD_CAMERA_PRESETS match bots.exe 0x4a9a50 cases 8/9 and 0x4a96f0 ortho modes without altering NATIVE_PREVIEW_SLOTS', async () => {
  const {
    RESULT_AWARD_CAMERA_PRESETS,
    createResultAwardCameraParams,
  } = await import('../src/native-preview-camera.js');

  // NATIVE_PREVIEW_SLOTS[8] & [9] keep their room/sector meanings intact.
  assert.equal(NATIVE_PREVIEW_SLOTS[8].name, 'ROOM_SELECTED_PREVIEW');
  assert.equal(NATIVE_PREVIEW_SLOTS[8].width, 237);
  assert.equal(NATIVE_PREVIEW_SLOTS[9].name, 'SECTOR_GLOBAL');
  assert.equal(NATIVE_PREVIEW_SLOTS[9].width, 800);

  const preset8 = RESULT_AWARD_CAMERA_PRESETS[8];
  assert.equal(preset8.name, 'RESULT_MVP_PREVIEW');
  assert.equal(preset8.previewSlot, 1);
  assert.equal(preset8.projMode, 1);
  assert.equal(preset8.orthographic, true);
  assert.equal(preset8.orthoScale, 3.5);
  assert.ok(Math.abs(preset8.eye.x - (-170 * Math.SQRT1_2 + 45)) < 1e-4);
  assert.equal(preset8.eye.y, 160);
  assert.ok(Math.abs(preset8.eye.z - (-170 * Math.SQRT1_2 - 45)) < 1e-4);
  assert.deepEqual(preset8.target, { x: 45, y: 70, z: -45 });

  const preset9 = RESULT_AWARD_CAMERA_PRESETS[9];
  assert.equal(preset9.name, 'RESULT_SECONDARY_PREVIEW');
  assert.equal(preset9.previewSlot, 2);
  assert.equal(preset9.projMode, 2);
  assert.equal(preset9.orthographic, true);
  assert.equal(preset9.orthoScale, 2.0);
  assert.equal(preset9.orthoWidth, 400);
  assert.equal(preset9.orthoHeight, 300);
  assert.ok(Math.abs(preset9.eye.x - (680 * Math.SQRT1_2 - 110)) < 1e-4);
  assert.equal(preset9.eye.y, 640);
  assert.ok(Math.abs(preset9.eye.z - (-680 * Math.SQRT1_2 - 110)) < 1e-4);
  assert.deepEqual(preset9.target, { x: -110, y: 150, z: -110 });

  const cam8 = createResultAwardCameraParams(8);
  assert.equal(cam8.orthographic, true);
  assert.equal(cam8.position.x, preset8.eye.x);
  assert.equal(cam8.position.y, preset8.eye.y);
  assert.equal(cam8.position.z, -preset8.eye.z);
  assert.equal(cam8.target.x, preset8.target.x);
  assert.equal(cam8.target.y, preset8.target.y);
  assert.equal(cam8.target.z, -preset8.target.z);

  const cam9 = createResultAwardCameraParams(9);
  assert.equal(cam9.orthographic, true);
  assert.equal(cam9.orthoScale, 2.0);
  assert.equal(cam9.position.x, preset9.eye.x);
  assert.equal(cam9.position.y, preset9.eye.y);
  assert.equal(cam9.position.z, -preset9.eye.z);

  // Check D3DXMatrixOrthoLH projection places origin above left/right award banners.
  const projectOrtho = (preset) => {
    const view = createNativeViewMatrix(preset.eye, preset.target, preset.up);
    const vx = view[12];
    const vy = view[13];
    const ndcX = (2 * vx) / preset.orthoWidth;
    const ndcY = (2 * vy) / preset.orthoHeight;
    return {
      screenX: (ndcX + 1) * 400,
      screenY: (1 - ndcY) * 300,
    };
  };
  const screen8 = projectOrtho(preset8);
  assert.ok(screen8.screenX > 170 && screen8.screenX < 185);
  assert.ok(screen8.screenY > 510 && screen8.screenY < 525);
  const screen9 = projectOrtho(preset9);
  assert.ok(screen9.screenX > 705 && screen9.screenX < 720);
  assert.ok(screen9.screenY > 538 && screen9.screenY < 550);
});
