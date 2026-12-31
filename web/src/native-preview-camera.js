/**
 * Native Starter Bot Preview Camera, Projection, and Lighting.
 *
 * Recovered from bots.exe disassembly and decompilation:
 * - FUN_004a9a50: Slot camera eye/target/up vectors, viewport rects, and setup.
 * - FUN_004a96f0: Direct3D LookAt, PerspectiveFov, SetViewport, and SetTransform setup.
 * - FUN_004abf80: Mouse drag orbit rotation math using D3DXMatrixRotationY(deltaX * (pi / 180.0)) and D3DXVec3TransformCoord.
 * - FUN_004a3b50: Unlit render state D3DRS_LIGHTING = FALSE (0), D3DRS_ZENABLE = TRUE (1), D3DTOP_MODULATE.
 * - FUN_0044a390, FUN_0044a690, FUN_0044a800: Camera system initialization, 45 degree FOV, 10 near, 1000 far.
 * - Bots/script/env_cloc.sys: Global camera vectors [0, 450, -600] decoded via byte NOT transform.
 */

export const NATIVE_CAMERA_CONSTANTS = Object.freeze({
  RAD_PER_DEG: 0.01745329238474369, // 0x009ce78c: D3DX_PI / 180.0
  FOV_Y_DEG: 45.0,
  FOV_Y_RAD: 0.7853981852531433, // 0x3f490fdb: D3DX_PI / 4.0
  NEAR_PLANE: 10.0, // 0x41200000
  FAR_PLANE_SLOT: 1000.0, // 0x447a0000 (FUN_004a96f0)
  FAR_PLANE_GLOBAL: 10000.0, // 0x461c4000 (FUN_0044a800)
  D3DRS_LIGHTING: 137, // 0x89
  D3DRS_ZENABLE: 14, // 0x0e
  D3DTS_VIEW: 2,
  D3DTS_PROJECTION: 3,
  D3DTSS_COLOROP: 1,
  D3DTSS_COLORARG1: 2,
  D3DTSS_COLORARG2: 3,
  D3DTSS_ALPHAOP: 4,
  D3DTSS_ALPHAARG1: 5,
  D3DTSS_ALPHAARG2: 6,
  D3DTOP_SELECTARG1: 4,
  D3DTOP_MODULATE: 2,
  D3DTA_DIFFUSE: 1,
  D3DTA_TEXTURE: 2
});

/**
 * Native preview camera configurations from bots.exe FUN_004a9a50.
 * Slots are 52 bytes each (+0x34):
 *   +0x160: Eye vector (3 x float32: x, y, z)
 *   +0x16c: Target vector (3 x float32: x, y, z)
 *   +0x178: Up vector (3 x float32: x, y, z)
 *   +0x184: Viewport RECT (4 x int32: left, top, right, bottom)
 */
export const NATIVE_PREVIEW_SLOTS = Object.freeze({
  // Case 0: Character Creation Preview (ui_120.tga stage)
  0: Object.freeze({
    id: 0,
    name: 'CREATE',
    eye: Object.freeze({ x: 0.0, y: 170.0, z: -200.0 }),
    target: Object.freeze({ x: 0.0, y: 40.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 300, top: 180, right: 630, bottom: 400 }),
    width: 331, // 630 - 300 + 1
    height: 221, // 400 - 180 + 1
    aspect: 331 / 221,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 1: Room Player Slot 1
  1: Object.freeze({
    id: 1,
    name: 'ROOM_SLOT_1',
    eye: Object.freeze({ x: 0.0, y: 170.0, z: -200.0 }),
    target: Object.freeze({ x: 0.0, y: 40.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 458, top: 45, right: 160, bottom: 120 }),
    width: 160,
    height: 120,
    aspect: 160 / 120,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 2: Room Player Slot 2
  2: Object.freeze({
    id: 2,
    name: 'ROOM_SLOT_2',
    eye: Object.freeze({ x: 0.0, y: 160.0, z: -140.0 }),
    target: Object.freeze({ x: 0.0, y: 60.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 492, top: 57, right: 703, bottom: 305 }),
    width: 212,
    height: 249,
    aspect: 212 / 249,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 3: Room Player Slot 3
  3: Object.freeze({
    id: 3,
    name: 'ROOM_SLOT_3',
    eye: Object.freeze({ x: 0.0, y: 160.0, z: -140.0 }),
    target: Object.freeze({ x: 0.0, y: 60.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 492, top: 57, right: 703, bottom: 305 }),
    width: 212,
    height: 249,
    aspect: 212 / 249,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 4: Room Player Slot 4
  4: Object.freeze({
    id: 4,
    name: 'ROOM_SLOT_4',
    eye: Object.freeze({ x: 0.0, y: 170.0, z: -200.0 }),
    target: Object.freeze({ x: 0.0, y: 40.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 100, top: 50, right: 200, bottom: 150 }),
    width: 101,
    height: 101,
    aspect: 1.0,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 5: Lobby MyInfo / Player Detail
  5: Object.freeze({
    id: 5,
    name: 'MYINFO',
    eye: Object.freeze({ x: 0.0, y: 180.0, z: -180.0 }),
    target: Object.freeze({ x: 0.0, y: 50.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 286, top: 144, right: 510, bottom: 379 }),
    width: 225,
    height: 236,
    aspect: 225 / 236,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 6: Room Player Slot 6
  6: Object.freeze({
    id: 6,
    name: 'ROOM_SLOT_6',
    eye: Object.freeze({ x: 0.0, y: 170.0, z: -150.0 }),
    target: Object.freeze({ x: 0.0, y: 40.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 0, top: 146, right: 110, bottom: 277 }),
    width: 111,
    height: 132,
    aspect: 111 / 132,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 7: Room Player Slot 7
  7: Object.freeze({
    id: 7,
    name: 'ROOM_SLOT_7',
    eye: Object.freeze({ x: 0.0, y: 150.0, z: -140.0 }),
    target: Object.freeze({ x: 0.0, y: 70.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 250, top: 43, right: 381, bottom: 154 }),
    width: 132,
    height: 112,
    aspect: 132 / 112,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Room preset 7 writes the selected player's camera to native slot 8 at 0x4aad0b.
  8: Object.freeze({
    id: 8,
    name: 'ROOM_SELECTED_PREVIEW',
    eye: Object.freeze({ x: -80.0, y: 150.0, z: -140.0 }),
    target: Object.freeze({ x: 0.0, y: 60.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 6, top: 44, right: 242, bottom: 301 }),
    width: 237,
    height: 258,
    aspect: 237 / 258,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 9: Global Sector Full-Screen Camera
  9: Object.freeze({
    id: 9,
    name: 'SECTOR_GLOBAL',
    eye: Object.freeze({ x: 0.0, y: 640.0, z: -680.0 }),
    target: Object.freeze({ x: 0.0, y: 150.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 0, top: 0, right: 799, bottom: 599 }),
    width: 800,
    height: 600,
    aspect: 800 / 600,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  }),

  // Case 10: Shop / Inventory 3D Character Preview
  10: Object.freeze({
    id: 10,
    name: 'SHOP_INVENTORY',
    eye: Object.freeze({ x: 0.0, y: 170.0, z: -230.0 }),
    target: Object.freeze({ x: 0.0, y: 40.0, z: 0.0 }),
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 525, top: 60, right: 799, bottom: 310 }),
    width: 275,
    height: 251,
    aspect: 275 / 251,
    fov: 45.0,
    near: 10.0,
    far: 1000.0,
    lighting: false
  })
});

/**
 * Compute native Left-Handed Direct3D View Matrix (D3DXMatrixLookAtLH, FUN_0044a690).
 * Row-major 16-element Float64Array.
 */
export function createNativeViewMatrix(eye, target, up = { x: 0, y: 1, z: 0 }) {
  // zAxis = normalize(target - eye)
  let zx = target.x - eye.x;
  let zy = target.y - eye.y;
  let zz = target.z - eye.z;
  const zLen = Math.hypot(zx, zy, zz);
  if (zLen > 0) { zx /= zLen; zy /= zLen; zz /= zLen; }

  // xAxis = normalize(cross(up, zAxis))
  let xx = up.y * zz - up.z * zy;
  let xy = up.z * zx - up.x * zz;
  let xz = up.x * zy - up.y * zx;
  const xLen = Math.hypot(xx, xy, xz);
  if (xLen > 0) { xx /= xLen; xy /= xLen; xz /= xLen; }

  // yAxis = cross(zAxis, xAxis)
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;

  // D3DXMatrixLookAtLH row-major matrix
  return [
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye.x + xy * eye.y + xz * eye.z),
    -(yx * eye.x + yy * eye.y + yz * eye.z),
    -(zx * eye.x + zy * eye.y + zz * eye.z),
    1
  ];
}

/**
 * Compute native Left-Handed Direct3D Perspective Projection Matrix (D3DXMatrixPerspectiveFovLH, FUN_0044a800).
 * Row-major 16-element Float64Array.
 */
export function createNativeProjectionMatrix(
  fovYRad = NATIVE_CAMERA_CONSTANTS.FOV_Y_RAD,
  aspect = 4 / 3,
  nearZ = NATIVE_CAMERA_CONSTANTS.NEAR_PLANE,
  farZ = NATIVE_CAMERA_CONSTANTS.FAR_PLANE_SLOT
) {
  const h = 1.0 / Math.tan(fovYRad / 2.0);
  const w = h / aspect;
  const q = farZ / (farZ - nearZ);

  return [
    w, 0, 0, 0,
    0, h, 0, 0,
    0, 0, q, 1,
    0, 0, -q * nearZ, 0
  ];
}

/**
 * Project a 3D vertex [x, y, z] using native D3D matrices and viewport.
 * Returns { screenX, screenY, screenZ, visible } in pixel coordinates.
 */
export function projectNativeVertex(vertex, viewMatrix, projMatrix, viewport) {
  const vx = vertex[0], vy = vertex[1], vz = vertex[2];

  // Vertex * ViewMatrix (row-major)
  const viewX = vx * viewMatrix[0] + vy * viewMatrix[4] + vz * viewMatrix[8] + viewMatrix[12];
  const viewY = vx * viewMatrix[1] + vy * viewMatrix[5] + vz * viewMatrix[9] + viewMatrix[13];
  const viewZ = vx * viewMatrix[2] + vy * viewMatrix[6] + vz * viewMatrix[10] + viewMatrix[14];
  const viewW = vx * viewMatrix[3] + vy * viewMatrix[7] + vz * viewMatrix[11] + viewMatrix[15];

  // View * ProjMatrix (row-major)
  const clipX = viewX * projMatrix[0] + viewY * projMatrix[4] + viewZ * projMatrix[8] + viewW * projMatrix[12];
  const clipY = viewX * projMatrix[1] + viewY * projMatrix[5] + viewZ * projMatrix[9] + viewW * projMatrix[13];
  const clipZ = viewX * projMatrix[2] + viewY * projMatrix[6] + viewZ * projMatrix[10] + viewW * projMatrix[14];
  const clipW = viewX * projMatrix[3] + viewY * projMatrix[7] + viewZ * projMatrix[11] + viewW * projMatrix[15];

  if (clipW <= 0) return { screenX: 0, screenY: 0, screenZ: 0, visible: false };

  // Normalized Device Coordinates (NDC): D3D X in [-1, 1], Y in [-1, 1], Z in [0, 1]
  const ndcX = clipX / clipW;
  const ndcY = clipY / clipW;
  const ndcZ = clipZ / clipW;

  const width = viewport.width ?? (viewport.right - viewport.left + 1);
  const height = viewport.height ?? (viewport.bottom - viewport.top + 1);
  const left = viewport.left ?? viewport.x ?? 0;
  const top = viewport.top ?? viewport.y ?? 0;

  // Viewport mapping (D3D Y is inverted relative to screen pixels: +1 is top, -1 is bottom)
  const screenX = left + (ndcX + 1.0) * width * 0.5;
  const screenY = top + (1.0 - ndcY) * height * 0.5;

  return {
    screenX,
    screenY,
    screenZ: ndcZ,
    visible: ndcX >= -1 && ndcX <= 1 && ndcY >= -1 && ndcY <= 1 && ndcZ >= 0 && ndcZ <= 1
  };
}

/**
 * Orbit rotation formula from native bots.exe FUN_004abf80:
 * Angle changes by deltaPixels * (PI / 180.0) radians (1 pixel = 1 degree).
 */
export function rotateCameraAngle(currentAngle, deltaPixels) {
  return currentAngle + deltaPixels * NATIVE_CAMERA_CONSTANTS.RAD_PER_DEG;
}

/**
 * Generate exact Three.js camera parameters for a given native slot.
 * Handles the Left-Handed -> Right-Handed conversion when object.scale.z = -1:
 * - In D3D LH (FUN_004abf80):
 *   eye' = D3DXVec3TransformCoord(eye, D3DXMatrixRotationY(angle))
 *   eye'.x = eye.x * cos(angle) + eye.z * sin(angle)
 *   eye'.z = -eye.x * sin(angle) + eye.z * cos(angle)
 * - In Three.js RH space with object.scale.z = -1:
 *   threeEye.x = eye'.x
 *   threeEye.y = eye'.y = eye.y
 *   threeEye.z = -eye'.z (negated Z coordinate)
 * - target = (target.x, target.y, -target.z)
 */
export function createThreeCameraParams(slot = 0, currentAngle = 0) {
  const config = NATIVE_PREVIEW_SLOTS[slot] ?? NATIVE_PREVIEW_SLOTS[0];
  const radius = Math.hypot(config.eye.x, config.eye.z);

  const eyeX = config.eye.x * Math.cos(currentAngle) + config.eye.z * Math.sin(currentAngle);
  const eyeZ = -config.eye.x * Math.sin(currentAngle) + config.eye.z * Math.cos(currentAngle);

  return {
    slot: config.id,
    name: config.name,
    fov: config.fov,
    near: config.near,
    far: config.far,
    aspect: config.aspect,
    radius,
    width: config.width,
    height: config.height,
    position: {
      x: eyeX,
      y: config.eye.y,
      z: -eyeZ
    },
    target: {
      x: config.target.x,
      y: config.target.y,
      z: -config.target.z
    },
    unlit: !config.lighting,
    rect: config.rect
  };
}

/**
 * Native CRoomPlayerSlot viewport & camera slot (`FUN_004a9a50(7)` / `CRoomPlayerSlot::Draw`):
 * All 8 room player cards share camera slot 7 (`eye=(0,150,-140)`, `target=(0,70,0)`)
 * inside a `132x112` inset at `(cardX + 3, cardY + 3)` drawn behind `ui_307.tga`.
 */
export const NATIVE_ROOM_CARD_VIEWPORT = Object.freeze({
  offsetX: 3,
  offsetY: 3,
  width: 132,
  height: 112,
  cameraSlot: 7,
});

/**
 * All 8 Room Player Slots (0..7) mapped to native camera slot 7 (FUN_004a9a50(7)).
 * Selected/large preview uses slot 8 (ROOM_SELECTED_PREVIEW).
 */
export const ROOM_PLAYER_CAMERA_SLOTS = Object.freeze({
  0: 7,
  1: 7,
  2: 7,
  3: 7,
  4: 7,
  5: 7,
  6: 7,
  7: 7,
});

function transformResultAwardCamera(baseEye, baseTarget, yawRad, offset) {
  const cosYaw = Math.cos(yawRad);
  const sinYaw = Math.sin(yawRad);
  const eyeX = baseEye.x * cosYaw + baseEye.z * sinYaw + offset.x;
  const eyeZ = -baseEye.x * sinYaw + baseEye.z * cosYaw + offset.z;
  return {
    eye: Object.freeze({ x: eyeX, y: baseEye.y + offset.y, z: eyeZ }),
    target: Object.freeze({
      x: baseTarget.x + offset.x,
      y: baseTarget.y + offset.y,
      z: baseTarget.z + offset.z,
    }),
  };
}

const RESULT_MVP_CAMERA = transformResultAwardCamera(
  { x: 0.0, y: 160.0, z: -170.0 },
  { x: 0.0, y: 70.0, z: 0.0 },
  0.7853981852531433, // 0x3f490fdb (+pi/4)
  { x: 45.0, y: 0.0, z: -45.0 } // [0x009cf4d4] = 45.0
);

const RESULT_SECONDARY_CAMERA = transformResultAwardCamera(
  { x: 0.0, y: 640.0, z: -680.0 },
  { x: 0.0, y: 150.0, z: 0.0 },
  -0.7853981852531433, // 0xbf490fdb (-pi/4)
  { x: -110.0, y: 0.0, z: -110.0 } // -[0x009cf4d0] = -110.0
);

/**
 * Native CGameResult award preview presets (`FUN_005b4250` -> `FUN_004a9a50(8/9)` + `FUN_004a3b50` -> `FUN_004a96f0(device, 0, mode=1/2)`).
 * Stored separately from `NATIVE_PREVIEW_SLOTS[8/9]` so room and global camera slots keep their existing layout.
 */
export const RESULT_AWARD_CAMERA_PRESETS = Object.freeze({
  8: Object.freeze({
    id: 8,
    name: 'RESULT_MVP_PREVIEW',
    previewSlot: 1,
    projMode: 1,
    orthographic: true,
    orthoScale: 3.5, // 0x009cf210
    orthoWidth: 800 / 3.5,
    orthoHeight: 600 / 3.5,
    baseEye: Object.freeze({ x: 0.0, y: 160.0, z: -170.0 }),
    baseTarget: Object.freeze({ x: 0.0, y: 70.0, z: 0.0 }),
    yawRad: 0.7853981852531433,
    offset: Object.freeze({ x: 45.0, y: 0.0, z: -45.0 }),
    eye: RESULT_MVP_CAMERA.eye,
    target: RESULT_MVP_CAMERA.target,
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 0, top: 0, right: 799, bottom: 599 }),
    width: 800,
    height: 600,
    aspect: 800 / 600,
    near: 10.0,
    far: 1000.0,
    lighting: false,
  }),
  9: Object.freeze({
    id: 9,
    name: 'RESULT_SECONDARY_PREVIEW',
    previewSlot: 2,
    projMode: 2,
    orthographic: true,
    orthoScale: 2.0, // 0x009cc6c8
    orthoWidth: 400.0,
    orthoHeight: 300.0,
    baseEye: Object.freeze({ x: 0.0, y: 640.0, z: -680.0 }),
    baseTarget: Object.freeze({ x: 0.0, y: 150.0, z: 0.0 }),
    yawRad: -0.7853981852531433,
    offset: Object.freeze({ x: -110.0, y: 0.0, z: -110.0 }),
    eye: RESULT_SECONDARY_CAMERA.eye,
    target: RESULT_SECONDARY_CAMERA.target,
    up: Object.freeze({ x: 0.0, y: 1.0, z: 0.0 }),
    rect: Object.freeze({ left: 0, top: 0, right: 799, bottom: 599 }),
    width: 800,
    height: 600,
    aspect: 800 / 600,
    near: 10.0,
    far: 1000.0,
    lighting: false,
  }),
});

/**
 * Convert a `RESULT_AWARD_CAMERA_PRESETS` entry into Three.js camera parameters for `object.scale.z = -1`.
 */
export function createResultAwardCameraParams(presetId = 8) {
  const config = RESULT_AWARD_CAMERA_PRESETS[presetId] ?? RESULT_AWARD_CAMERA_PRESETS[8];
  return {
    slot: config.id,
    name: config.name,
    previewSlot: config.previewSlot,
    projMode: config.projMode,
    orthographic: true,
    orthoScale: config.orthoScale,
    orthoWidth: config.orthoWidth,
    orthoHeight: config.orthoHeight,
    near: config.near,
    far: config.far,
    aspect: config.aspect,
    width: config.width,
    height: config.height,
    position: {
      x: config.eye.x,
      y: config.eye.y,
      z: -config.eye.z,
    },
    target: {
      x: config.target.x,
      y: config.target.y,
      z: -config.target.z,
    },
    unlit: !config.lighting,
    rect: config.rect,
  };
}
