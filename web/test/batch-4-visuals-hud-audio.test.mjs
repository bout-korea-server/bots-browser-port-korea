import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { fieldGunEffectEntry } from '../src/sector-gear.js';
import { baseHudVisibilityState } from '../src/sector-clock.js';
import {
  SECTOR_DEATH_BANNER_TICKS,
  SECTOR_STAGE_CLEAR_BANNER_TICKS,
  SECTOR_STAGE_CLEAR_HOLD_TICKS,
  sectorDeathBannerFrame,
  sectorStageClearBannerFrame,
  shouldShowNonTerminalDeathBanner,
  sectorOffscreenRadarState,
  plateDisabledOverlayState,
  playerPlateTeamColor,
} from '../src/sector-feedback.js';
import { ProjectileEffectTimeline } from '../src/sector-projectiles.js';
import { nativeNpcDrawStyle } from '../src/sector-npc-style.js';
import { NativeSectorCameraTracker, nativeSectorCameraBounds } from '../src/native-scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ASSETS = path.join(ROOT, 'assets/meshes');
const UI_DIR = path.join(ROOT, 'web/assets/ui');
const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));

test('Batch 4.1: sector-effects.json includes Base mercs, objects, and map hazard/fluid effects', () => {
  const effects = readJson(path.join(ASSETS, 'sector-effects.json'));
  assert.deepEqual(effects.unreadableEffects, []);
  for (const stem of [
    'base_merc01', 'base_merc02', 'base_merc03', 'base_merc04',
    'base_merc05', 'base_merc06', 'base_merc07',
    'base_cashmerc11', 'base_cashmerc12',
    'base_object01', 'base_object02', 'base_object03',
  ]) {
    assert.ok(effects.actors[stem]?.events?.length > 0, `Expected events for actor ${stem}`);
  }
  for (const id of [6, 25, 160, 161, 163, 164, 165, 166, 9, 192, 200]) {
    assert.ok(effects.effects[String(id)], `Expected effect ${id} in sector-effects.json`);
  }
});

test('Batch 4.2: Field-Gun gear models carry OBJ events and fieldGunEffectEntry activates on group 11', () => {
  const fg010 = readJson(path.join(ASSETS, 'gear-fg_010.json'));
  const fg020 = readJson(path.join(ASSETS, 'gear-fg_020.json'));
  const fg130 = readJson(path.join(ASSETS, 'gear-fg_130.json'));
  assert.ok(fg010.events?.length >= 5);
  assert.ok(fg020.events?.length >= 2);
  assert.ok(fg130.events?.length >= 5);

  const piece = { def: { key: 'gun', slot: 1 }, stem: 'fg_010', model: fg010, tracks: new Map() };
  const idle = fieldGunEffectEntry(piece, { x: 10, y: 0, z: 20, facing: 0, group: 0, frameTime: 0 }, 1, true, 'fg');
  assert.equal(idle.active, false);

  const firing = fieldGunEffectEntry(piece, { x: 10, y: 0, z: 20, facing: 1.5, group: 11, frameTime: 0.05 }, 2, true, 'fg');
  assert.equal(firing.active, true);
  assert.equal(firing.pose.group, 1);
  assert.equal(firing.serial, 2);
  assert.equal(firing.events.length, fg010.events.length);
  assert.equal(firing.model.motion.groups[1].first, 13);
  assert.equal(firing.model.motion.groups[1].length, 6);

  // Dead shield/shoulder leftovers are intentionally excluded
  const shield010 = readJson(path.join(ASSETS, 'gear-shield_010.json'));
  const shoulder010 = readJson(path.join(ASSETS, 'gear-shoulder_010.json'));
  assert.equal(shield010.events, undefined);
  assert.equal(shoulder010.events, undefined);
});

test('Batch 4.3: Map hazard OBJs and Base fluids retain events and skycamp fluid sounds', () => {
  for (const name of [
    'data--maps--glasscastle--0002.json',
    'data--maps--glasscastle--0003.json',
    'data--maps--glasscastle--0004.json',
    'data--maps--glasscastle--0005.json',
    'data--maps--deathvalley--traina.json',
    'data--maps--deathvalley--trainb.json',
    'data--maps--kinbelt--0004.json',
    'data--maps--kinbelt--0005.json',
  ]) {
    const model = readJson(path.join(ASSETS, name));
    assert.ok(Array.isArray(model.events) && model.events.length > 0, `Expected events in ${name}`);
  }
  const f4 = readJson(path.join(ASSETS, 'base-fluids-4.json'));
  assert.equal(f4[1].events.length, 11);
  const f7 = readJson(path.join(ASSETS, 'base-fluids-7.json'));
  assert.equal(f7[0].events.length, 5);
  assert.deepEqual(f7[0].sounds['0']['560'], [[76, false]]);
  assert.deepEqual(f7[0].sounds['0']['600'], [[111, false]]);
});

test('Batch 4.4: sector-ui.json includes radar arrows, death/stage-clear banners, and nameplate variants', () => {
  const ui = readJson(path.join(UI_DIR, 'sector-ui.json'));
  const required = [
    'ui_play_int_rs_blue_n.tga', 'ui_play_int_rs_blue_r.tga', 'ui_play_int_rs_blue_b.tga',
    'ui_play_int_rs_flash_n.tga', 'ui_play_int_rs_flash_r.tga', 'ui_play_int_rs_flash_b.tga',
    'ui_play_name_disabled.tga', 'ui_play_name_mob_disabled.tga',
    'ui_play_name_cap_redblue.dds', 'ui_play_name_cap_bluered.dds', 'ui_play_name_cap_scale.dds',
    ...Array.from({ length: 7 }, (_, i) => `ui_play_text_death_0${i + 1}.tga`),
    ...Array.from({ length: 7 }, (_, i) => `ui_play_text_sc_0${i + 1}.tga`),
  ];
  for (const key of required) {
    assert.ok(ui[key], `Missing ${key} in sector-ui.json`);
  }
});

test('Batch 4.5: baseHudVisibilityState enforces zero overlap between player HUD and broadcast HUD', () => {
  const nonBase = baseHudVisibilityState({ rule: 2, broadcastMode: true, tabMode: 0 });
  assert.equal(nonBase.showMainHud, true);
  assert.equal(nonBase.showBaseTopBars, false);
  assert.equal(nonBase.showBaseRoster, false);

  const activeBase = baseHudVisibilityState({ rule: 3, broadcastMode: false, tabMode: 0 });
  assert.equal(activeBase.showMainHud, true);
  assert.equal(activeBase.showBaseCompactStatus, true);
  assert.equal(activeBase.showBaseCommand, true);
  assert.equal(activeBase.showBaseTopBars, false);
  assert.equal(activeBase.showBaseRoster, false);

  const bc0 = baseHudVisibilityState({ rule: 3, broadcastMode: true, tabMode: 0 });
  assert.equal(bc0.showMainHud, false);
  assert.equal(bc0.showBaseTopBars, true);
  assert.equal(bc0.showBaseRoster, true);
  assert.equal(bc0.showBaseCompactStatus, false);
  assert.equal(bc0.showBaseCommand, false);
  assert.equal(bc0.rosterTabMode, 0);

  const bc2 = baseHudVisibilityState({ rule: 3, broadcastMode: true, tabMode: 2 });
  assert.equal(bc2.showMainHud, false);
  assert.equal(bc2.showBaseTopBars, true);
  assert.equal(bc2.showBaseRoster, false);
  assert.equal(bc2.rosterTabMode, 2);
});

test('Batch 4.6: sectorOffscreenRadarState filters, clamps, inverts behind-camera, and picks team/flash assets', () => {
  const proj = (x, y, z) => ({ x: 400 + x, y: 300 + y, inFront: z >= 0 });
  const players = [
    { slot: 0, x: 0, y: 0, z: 0, hp: 100, dead: false, team: 1 },
    { slot: 1, x: 100, y: 0, z: 0, hp: 100, dead: false, team: 1 }, // on-screen -> skip
    { slot: 2, x: 900, y: 0, z: 0, hp: 100, dead: false, team: 2 }, // off-screen right
    { slot: 3, x: -900, y: 0, z: 0, hp: 100, dead: false, team: 1 }, // off-screen left, flash
    { slot: 4, x: 0, y: -500, z: -10, hp: 100, dead: false, team: 2 }, // behind camera -> inverted down
    { slot: 5, x: 900, y: 0, z: 0, hp: 0, dead: true, team: 2 }, // dead -> skip
    { slot: 6, x: 900, y: 0, z: 0, hp: 100, dead: false, wsDisconnected: true, team: 2 }, // disconnected -> skip
  ];

  const teamArrows = sectorOffscreenRadarState({
    rule: 1, localSlot: 0, localPos: players[0], localTeam: 1, players,
    projectPoint: proj, flashSlots: new Set([3]),
  });
  assert.deepEqual(teamArrows.map((a) => a.slot), [2, 3, 4]);
  assert.equal(teamArrows[0].asset, 'ui_play_int_rs_blue_b.tga');
  assert.equal(teamArrows[1].asset, 'ui_play_int_rs_flash_r.tga');
  assert.ok(teamArrows[0].cx >= 16 && teamArrows[0].cx <= 784);
  assert.ok(teamArrows[2].cy > 300, 'Behind-camera arrow should invert downward');

  const baseArrows = sectorOffscreenRadarState({
    rule: 3, localSlot: 0, localPos: players[0], localTeam: 1, players, projectPoint: proj,
  });
  assert.deepEqual(baseArrows.map((a) => a.slot), [3], 'Base mode only shows living offscreen teammates');

  const indivArrows = sectorOffscreenRadarState({
    rule: 0, localSlot: 0, localPos: players[0], localTeam: 0, players, projectPoint: proj,
  });
  assert.equal(indivArrows[0].asset, 'ui_play_int_rs_blue_n.tga');
});

test('Batch 4.7: Death and Stage-Clear banner frames and non-terminal eligibility match native rules', () => {
  const ui = readJson(path.join(UI_DIR, 'sector-ui.json'));
  assert.equal(sectorDeathBannerFrame(ui, 0).frame, 1);
  assert.equal(sectorDeathBannerFrame(ui, 6).frame, 7);
  assert.equal(sectorDeathBannerFrame(ui, 50).frame, 7);
  assert.equal(sectorDeathBannerFrame(ui, 101).frame, 1);
  assert.equal(sectorDeathBannerFrame(ui, SECTOR_DEATH_BANNER_TICKS), null);

  assert.equal(sectorStageClearBannerFrame(ui, 0).frame, 1);
  assert.equal(sectorStageClearBannerFrame(ui, 6).frame, SECTOR_STAGE_CLEAR_BANNER_TICKS);
  assert.equal(sectorStageClearBannerFrame(ui, 30).frame, 7);
  assert.equal(sectorStageClearBannerFrame(ui, SECTOR_STAGE_CLEAR_HOLD_TICKS), null);

  assert.equal(shouldShowNonTerminalDeathBanner({
    rule: 0, localDead: true, localSlot: 0,
    players: [{ slot: 1, hp: 100 }, { slot: 2, hp: 100 }],
  }), true);
  assert.equal(shouldShowNonTerminalDeathBanner({
    rule: 0, localDead: true, localSlot: 0,
    players: [{ slot: 1, hp: 100 }],
  }), false);
  assert.equal(shouldShowNonTerminalDeathBanner({
    rule: 1, localDead: true, localSlot: 0, localTeam: 1,
    players: [{ slot: 1, hp: 100, team: 1 }],
  }), true);
  assert.equal(shouldShowNonTerminalDeathBanner({
    rule: 2, localDead: true, localSlot: 0, revivalOpen: true,
    players: [{ slot: 1, hp: 100 }],
  }), false);
  assert.equal(shouldShowNonTerminalDeathBanner({
    rule: 2, localDead: true, localSlot: 0, revivalOpen: false,
    players: [{ slot: 1, hp: 100 }],
  }), true);
  assert.equal(shouldShowNonTerminalDeathBanner({
    rule: 3, localDead: true, localSlot: 0, localTeam: 1,
    players: [{ slot: 1, hp: 100, team: 1 }],
  }), false);
});

test('Batch 4.8: plateDisabledOverlayState and playerPlateTeamColor match Base/Team rules', () => {
  assert.equal(plateDisabledOverlayState(2, 0.6).visible, false);
  assert.equal(plateDisabledOverlayState(3, 1.0).visible, false);
  const capped = plateDisabledOverlayState(3, 0.6, 85);
  assert.equal(capped.visible, true);
  assert.equal(capped.clipLeftPct, 60);
  assert.equal(playerPlateTeamColor(1, 1), '#ff9a9a');
  assert.equal(playerPlateTeamColor(3, 2), '#9ad0ff');
  assert.equal(playerPlateTeamColor(0, 1), '#ffffff');
});

test('Batch 4.9: ProjectileEffectTimeline honors graphicEffect quality 0/1/2 while keeping sounds', () => {
  const assets = {
    effects: { '1': { frameCount: 10 }, '2': { frameCount: 10 } },
    bullets: {
      '00': {
        groups: [10],
        sounds: { '0': { '0': [[42, false]] } },
        events: [
          { index: 0, group: 0, frame: 0, effectId: 1, quality: 0, flags: [0, 0, 0, 0] },
          { index: 1, group: 0, frame: 0, effectId: 2, quality: 1, flags: [0, 0, 0, 0] },
        ],
      },
    },
  };
  const proj = { id: 1, model: 'fgun_bullet_00', state: 'flight', frame: 0, origin: [0, 0, 0], position: [0, 0, 0], direction: [0, 0, 1], speed: 10 };

  const s0 = [];
  const t0 = new ProjectileEffectTimeline(assets);
  t0.step(0.033, [proj], (id) => s0.push(id), 0);
  assert.equal(t0.instances.length, 2);
  assert.deepEqual(s0, [42]);

  const s1 = [];
  const t1 = new ProjectileEffectTimeline(assets);
  t1.step(0.033, [proj], (id) => s1.push(id), 1);
  assert.equal(t1.instances.length, 1);
  assert.equal(t1.instances[0].event.effectId, 1);
  assert.deepEqual(s1, [42]);

  const s2 = [];
  const t2 = new ProjectileEffectTimeline(assets);
  t2.step(0.033, [proj], (id) => s2.push(id), 2);
  assert.equal(t2.instances.length, 0);
  assert.deepEqual(s2, [42]);
});

test('Batch 4.10: nativeNpcDrawStyle deathReply fades alpha to 0x80 / 255', () => {
  const style = nativeNpcDrawStyle({ definition: { fields: [] }, deathReply: true });
  assert.equal(style.alpha, 0x80 / 255);
});

test('Batch 4.11: nativeSectorCameraBounds clamps eye within map bounds and handles narrow blocks', () => {
  const bounds = nativeSectorCameraBounds({ width: 64, height: 64, tileSize: 64 });
  assert.ok(bounds.marginX > 200);
  const tracker = new NativeSectorCameraTracker({ bounds });
  tracker.update({ x: 5000, y: 0, z: 5000 }, { snap: true });
  assert.equal(tracker.eye.x, bounds.maxX - bounds.marginX);
  assert.equal(tracker.eye.z, bounds.maxZ);

  const narrowBounds = nativeSectorCameraBounds({ width: 64, height: 64, tileSize: 64 }, { xMin: -100, xMax: 100 });
  const narrowTracker = new NativeSectorCameraTracker({ bounds: narrowBounds });
  narrowTracker.update({ x: 999, y: 0, z: 0 }, { snap: true });
  assert.equal(narrowTracker.eye.x, 0);
});

test('Batch 4.12: static wiring for UI sounds, live texture reload, and updated pause copy', () => {
  const clientSrc = fs.readFileSync(path.join(ROOT, 'web/src/client.js'), 'utf8');
  assert.match(clientSrc, /playUiSound\('SUCCESS_UPGRADE'\)/);
  assert.match(clientSrc, /playUiSound\('SUCCESS_BUY_ITEM'\)/);
  assert.match(clientSrc, /playUiSound\('INVITE_FRIEND'\)/);

  const sectorSrc = fs.readFileSync(path.join(ROOT, 'web/src/sector.js'), 'utf8');
  assert.match(sectorSrc, /reloadTexturesForQuality/);
  assert.match(sectorSrc, /deathReply:isDeathReply/);
  assert.match(sectorSrc, /nativeSectorCameraBounds/);
  assert.doesNotMatch(sectorSrc, /Solo level preview\. Transformation, special attacks, drops and server rewards are in development\./);
});
