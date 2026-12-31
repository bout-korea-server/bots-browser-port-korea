import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

import {
  NativeOptionsManager,
  NATIVE_BLOCK_LIST_MAX,
  NATIVE_ERROR_STRINGS,
  extractBracketSender,
} from '../src/native-options.js';
import { createSectorChat } from '../src/sector-chat.js';
import {
  BLOCK_ADD_COMMAND,
  BLOCK_DELETE_COMMAND,
  BLOCK_LIST_REPLY_COMMAND,
  BLOCK_ADD_REPLY_COMMAND,
  BLOCK_DELETE_REPLY_COMMAND,
  blockAddRequest,
  blockDeleteRequest,
  decodeBlockListReply,
  decodeBlockMutateReply,
} from '../server/native-wire.mjs';
import {
  NATIVE_SPECIAL_SUBTABS,
  resolveSpecialSubTabState,
  COMBINATION_COUPON_ID,
  TRANSFORM_COUPON_ID,
} from '../src/native-inventory-view.js';
import {
  SectorSimulation,
  makeWorld,
  nativeDynamicMapObjectDescriptors,
  SETTINGS,
  NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES,
  nativeDynamicPlatformAnchorPosition,
  classifyNativeTrainPlatform,
  classifyNativeHeatsinkPlatform,
} from '../src/sector-simulation.js';
import { SectorCombat, decodeCombatMotion } from '../src/sector-combat.js';
import {
  NATIVE_ENEMY_RETALIATION_ACTION,
  nativeEnemyHasActionArmor,
} from '../src/sector-enemy-retaliation.js';

const readAsset = async (name) => JSON.parse(await fs.readFile(new URL(`../../assets/meshes/${name}.json`, import.meta.url), 'utf8'));

class MockStorage {
  constructor() { this.store = new Map(); }
  getItem(k) { return this.store.has(k) ? this.store.get(k) : null; }
  setItem(k, v) { this.store.set(k, String(v)); }
}

class MockNode extends EventTarget {
  constructor(tag) {
    super();
    this.tagName = String(tag).toUpperCase();
    this.style = {};
    this.dataset = {};
    this.children = [];
    this.hidden = false;
    this.scrollTop = 0;
    this.scrollHeight = 60;
    this.clientHeight = 60;
    this.className = '';
    this.textContent = '';
    this.value = '';
    this.attrs = new Map();
    this.classList = {
      toggle: (name, force) => {
        const set = new Set(this.className.split(/\s+/).filter(Boolean));
        if (force === undefined ? !set.has(name) : Boolean(force)) set.add(name);
        else set.delete(name);
        this.className = [...set].join(' ');
      },
    };
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  append(...nodes) {
    for (const n of nodes) {
      if (!n) continue;
      n.parentNode = this;
      this.children.push(n);
    }
  }
  replaceChildren(...nodes) {
    this.children.length = 0;
    this.append(...nodes);
  }
  remove() {
    if (!this.parentNode) return;
    const idx = this.parentNode.children.indexOf(this);
    if (idx >= 0) this.parentNode.children.splice(idx, 1);
    this.parentNode = null;
  }
  contains(node) {
    if (node === this) return true;
    return this.children.some((c) => c.contains?.(node));
  }
  focus() {}
}

// ----------------------------------------------------------------------------
// Batch E #1: Options Block List enforcement (0x40c150, 0x40c220, 0x2b6b/0x2b6c, 0x2f4f..0x2f51)
// ----------------------------------------------------------------------------
test('Batch E #1a: extractBracketSender, 20-user cap, case-insensitive matching, and message filtering match native 0x40c150/0x40c220', () => {
  assert.equal(extractBracketSender('[Spammer] buy gigas'), 'Spammer');
  assert.equal(extractBracketSender('[  Alice  ]: hi'), 'Alice');
  assert.equal(extractBracketSender('System notice'), null);
  assert.equal(extractBracketSender('[] empty'), null);
  assert.equal(extractBracketSender('[Unclosed'), null);

  const mgr = new NativeOptionsManager(new MockStorage());
  assert.equal(mgr.addBlockedUserChecked('Spammer').ok, true);
  const dup = mgr.addBlockedUserChecked('spammer');
  assert.equal(dup.ok, false);
  assert.equal(dup.code, 'duplicate');
  assert.equal(dup.error, NATIVE_ERROR_STRINGS.BLOCK_ALREADY_LISTED);

  // Fill to native 20-entry limit (string 479)
  for (let i = 1; i < NATIVE_BLOCK_LIST_MAX; i++) {
    assert.equal(mgr.addBlockedUserChecked(`Bot${i}`).ok, true);
  }
  assert.equal(mgr.settings.blockedUsers.length, 20);
  const overflow = mgr.addBlockedUserChecked('Bot21');
  assert.equal(overflow.ok, false);
  assert.equal(overflow.code, 'full');
  assert.equal(overflow.error, NATIVE_ERROR_STRINGS.BLOCK_LIST_FULL);

  assert.equal(mgr.isUserBlocked('SPAMMER'), true);
  assert.equal(mgr.isUserBlocked('Friendly'), false);

  // Chat & whisper filtering (0x40a670 / 0x40aee0 / 0x521980 / 0x5b1100)
  assert.equal(mgr.isMessageBlocked({ text: '[Spammer] hello', color: 0 }), true);
  assert.equal(mgr.isMessageBlocked({ text: '[Spammer] psst', whisper: true, color: 3 }), true);
  assert.equal(mgr.isMessageBlocked({ text: '[Friendly] hello', color: 0 }), false);
  // Own messages and system/guild notices are never dropped
  assert.equal(mgr.isMessageBlocked({ text: '[Spammer] self', color: 0 }, { ownName: 'Spammer' }), false);
  assert.equal(mgr.isMessageBlocked({ text: '[Spammer] system notice', color: 4 }), false);
  assert.equal(mgr.isMessageBlocked({ text: '[Spammer] guild notice', color: 8 }), false);
  assert.equal(mgr.isMessageBlocked({ text: '[Spammer] got item', color: 'item-award' }), false);
});

test('Batch E #1b: createSectorChat enforces isBlockedMessage (0x5b1100) and native Block wire codecs match bots.exe', () => {
  const prevDoc = globalThis.document;
  globalThis.document = { createElement: (tag) => new MockNode(tag) };
  try {
    const mgr = new NativeOptionsManager(new MockStorage());
    mgr.addBlockedUser('TrollBot');
    const mount = new MockNode('div');
    const delivered = [];
    const chat = createSectorChat(mount, {
      onSend: () => {},
      onOpen: () => {},
      onClose: () => {},
      onMessage: (m) => delivered.push(m.text),
      isBlockedMessage: (msg) => mgr.isMessageBlocked(msg, { ownName: 'Hero' }),
    });
    chat.update([
      { sequence: 1, text: '[TrollBot] spam in match', color: 0 },
      { sequence: 2, text: '[TrollBot] whisper spam', whisper: true, color: 3 },
      { sequence: 3, text: '[AllyBot] nice shot', color: 0 },
      { sequence: 4, text: '[Hero] thanks', color: 0 },
    ]);
    const history = mount.children[0].children.find((c) => c.id === 'sector-chat-history');
    assert.deepEqual(history.children.map((c) => c.textContent), ['[AllyBot] nice shot', '[Hero] thanks']);
    assert.deepEqual(delivered, ['[AllyBot] nice shot', '[Hero] thanks']);
  } finally {
    globalThis.document = prevDoc;
  }

  // Native wire codecs (0x2b6b / 0x2b6c / 0x2f4f / 0x2f50 / 0x2f51)
  assert.equal(BLOCK_ADD_COMMAND, 0x2b6b);
  assert.equal(BLOCK_DELETE_COMMAND, 0x2b6c);
  assert.equal(BLOCK_LIST_REPLY_COMMAND, 0x2f4f);
  assert.equal(BLOCK_ADD_REPLY_COMMAND, 0x2f50);
  assert.equal(BLOCK_DELETE_REPLY_COMMAND, 0x2f51);

  const addBuf = blockAddRequest(42, 'BadBot');
  assert.equal(addBuf.length, 17);
  assert.equal(addBuf.readUInt16LE(0), 42);
  assert.equal(addBuf.subarray(2, 8).toString('latin1'), 'BadBot');

  const delBuf = blockDeleteRequest(42, 'BadBot');
  assert.equal(delBuf.length, 17);
  assert.equal(delBuf.readUInt16LE(0), 42);
  assert.equal(delBuf.subarray(2, 8).toString('latin1'), 'BadBot');

  const listPayload = Buffer.alloc(6 + 20 * 15);
  listPayload.writeInt8(1, 0);
  listPayload.writeUInt8(0, 1);
  listPayload.writeUInt16LE(0, 2);
  listPayload.writeInt16LE(2, 4);
  listPayload.write('Alpha', 6, 'latin1');
  listPayload.write('Beta', 6 + 15, 'latin1');
  assert.deepEqual(decodeBlockListReply(listPayload), {
    status: 1,
    errorCode: 0,
    headerWord: 0,
    count: 2,
    users: ['Alpha', 'Beta'],
  });

  const mutOk = Buffer.alloc(17);
  mutOk.writeInt8(1, 0);
  mutOk.write('Alpha', 2, 'latin1');
  assert.deepEqual(decodeBlockMutateReply(mutOk), { status: 1, errorCode: 0, name: 'Alpha' });

  const mutErr = Buffer.from([0, 0xe1]);
  assert.deepEqual(decodeBlockMutateReply(mutErr), { status: 0, errorCode: 0xe1, name: '' });
});

// ----------------------------------------------------------------------------
// Batch E #2: Special Sub-Tabs 2/3 (0x4f4c80 / 0x4f6840 / 0x4f7b80 / 0x4f8ad0)
// ----------------------------------------------------------------------------
test('Batch E #2: Special Sub-Tabs 2 (Game) and 3 (Effect) match native static placeholder contract', async () => {
  assert.equal(NATIVE_SPECIAL_SUBTABS.length, 4);
  assert.equal(NATIVE_SPECIAL_SUBTABS[2].id, 'game');
  assert.equal(NATIVE_SPECIAL_SUBTABS[2].panel, 'data/ui/ui_713d3.tga');
  assert.equal(NATIVE_SPECIAL_SUBTABS[2].interactive, false);
  assert.deepEqual(NATIVE_SPECIAL_SUBTABS[2].staticShowcase, ['Auto Trigger', 'Auto Jump']);

  assert.equal(NATIVE_SPECIAL_SUBTABS[3].id, 'effect');
  assert.equal(NATIVE_SPECIAL_SUBTABS[3].panel, 'data/ui/ui_713d4.tga');
  assert.equal(NATIVE_SPECIAL_SUBTABS[3].interactive, false);
  assert.deepEqual(NATIVE_SPECIAL_SUBTABS[3].staticShowcase, ['-10 Trick', '+10 Trick']);

  const bothCoupons = [COMBINATION_COUPON_ID, TRANSFORM_COUPON_ID];
  const s0 = resolveSpecialSubTabState({ inventoryTab: 3, specialSub: 0, inventory: bothCoupons });
  assert.equal(s0.combineActive, true);
  assert.equal(s0.transformActive, false);
  assert.equal(s0.showsPreview, false);

  const s1 = resolveSpecialSubTabState({ inventoryTab: 3, specialSub: 1, inventory: bothCoupons });
  assert.equal(s1.combineActive, false);
  assert.equal(s1.transformActive, true);
  assert.equal(s1.showsPreview, true);

  // Sub-tabs 2 and 3 clear both +0x3f29 (Combine) and +0x3f2b (Transform) even with coupons owned
  const s2 = resolveSpecialSubTabState({ inventoryTab: 3, specialSub: 2, inventory: bothCoupons });
  assert.equal(s2.combineActive, false);
  assert.equal(s2.transformActive, false);
  assert.equal(s2.interactive, false);
  assert.equal(s2.showsPreview, false);
  assert.equal(s2.panelTexture, 'data/ui/ui_713d3.tga');

  const s3 = resolveSpecialSubTabState({ inventoryTab: 3, specialSub: 3, inventory: bothCoupons });
  assert.equal(s3.combineActive, false);
  assert.equal(s3.transformActive, false);
  assert.equal(s3.interactive, false);
  assert.equal(s3.showsPreview, false);
  assert.equal(s3.panelTexture, 'data/ui/ui_713d4.tga');

  // Verify shipped UI textures exist for sub-tabs 2 and 3
  for (const file of ['ui_713d0.png', 'ui_713d3.png', 'ui_713d4.png']) {
    const stat = await fs.stat(new URL(`../assets/ui/${file}`, import.meta.url));
    assert.ok(stat.size > 0, `${file} must exist`);
  }
});

// ----------------------------------------------------------------------------
// Batch E #3: Base G/B Mercenary AI Routing (0x563510 / 0x562880 / 0x56f644)
// ----------------------------------------------------------------------------
test('Batch E #3: Base G/B mercenary AI routing honors ownerSlot scoping, closer-to-base 3->1, vertical gates, 2*dy base weight, and home facing', async () => {
  const base0 = await readAsset('base-0');
  const labelContract = await readAsset('combat-labels');
  const transformRules = await readAsset('player-transformation');
  const hs = decodeCombatMotion(await readAsset('sector-hs'));
  const hsTransformed = decodeCombatMotion(await readAsset('sector-hs-transformed'));
  const models = new Map();
  for (const rec of base0.monsterDefinitions.records) {
    if (!models.has(rec.image)) {
      models.set(rec.image, hs);
    }
  }
  const flatWorld = makeWorld({ ...base0, geometry: [], valGeometry: [] }, [], [], []);
  const sim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const makeChar = (name) => ({
    name, type: 1, level: 10, hp: 500, maxHp: 500, guardReduction: 80,
    transformGaugeCapacity: 100, criticalChance: 0, evade: 0,
    attackMin: 20, attackMax: 30, speed: 1000, transDefense: 0,
    transBotAttack: 0, transSpeed: 1000, activeSkill: 0, revivalPack: 0,
    rangeAttack: 1000, equipment: Array(19).fill(0),
  });
  const combat = new SectorCombat(base0, flatWorld, sim, makeChar('Owner0'), hs, models, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 3,
    authorityMode: 'server',
    localPlayerSlot: 0,
    localPlayerPosition: 0x70, // Team 1
    hostSlot: 0,
    remotePlayers: [
      { slot: 2, name: 'Teammate2', type: 1, level: 10, hp: 500, position: 0x72, x: 900, y: 0, z: 0 }, // Team 1
      { slot: 1, name: 'Enemy1', type: 1, level: 10, hp: 500, position: 0x51, x: 5000, y: 0, z: 5000 }, // Team 2
    ],
  });

  const enemyBases = combat.enemies.filter((e) => e.isBaseObjective && e.baseTeam === 2);
  assert.ok(enemyBases.length >= 1, 'base-0 has opposing team-2 base objectives');
  const baseA = enemyBases[0];
  const ally0 = combat.makeEnemy({ id: 0, monster: baseA.monster, x: 400, y: 0, z: 0, markerY: 0, direction: 3, team: 1, ownerSlot: 0, isBaseMercenary: true, image: baseA.image });
  const ally2 = combat.makeEnemy({ id: 1, monster: baseA.monster, x: 400, y: 0, z: 0, markerY: 0, direction: 5, team: 1, ownerSlot: 2, isBaseMercenary: true, image: baseA.image });
  for (const a of [ally0, ally2]) {
    a.isBaseObjective = false; a.stationary = false; a.fixedFacing = false; a.active = true;
    const fields = [...(a.definition.fields ?? Array(72).fill(0))];
    fields[26] = 80; // vertical up gate
    fields[27] = 80; // vertical down gate
    a.definition = { ...a.definition, fields, combat: { ...a.definition.combat, detectionRange: 150, meleeRange: 60 } };
  }
  combat.enemies.push(ally0, ally2);

  // 1) 0x56f692: applyBaseCommand(0, 2) updates ONLY ownerSlot===0, NOT Teammate2's mercenary on Team 1!
  combat.applyBaseCommand(0, 2);
  assert.equal(ally0.baseCommand, 2);
  assert.equal(ally2.baseCommand, 3, 'Teammate slot 2 mercenary must not be overwritten by slot 0 command');

  // 2) 0x563510 case 2: returning within 128 horizontal units restores initial spawn facing (direction 3 -> 3*PI/4)
  ally0.facing = 0;
  ally0.x = 410; ally0.z = 0;
  assert.equal(combat.stepBaseAllyPlan(ally0, 1 / 30), true);
  assert.equal(ally0.state, 'idle');
  assert.ok(Math.abs(ally0.facing - (3 * Math.PI / 4)) < 1e-6, 'restores initial spawn facing on home arrival');

  // 3) 0x563510 case 3: merc already closer to enemyBase than owner transitions 3 -> 1 immediately!
  baseA.x = 0; baseA.y = 0; baseA.z = 0;
  for (const b of enemyBases.slice(1)) { b.x = 9000; b.y = 0; b.z = 9000; }
  ally0.baseCommand = 3;
  ally0.x = 300; ally0.y = 0; ally0.z = 0; // dist to baseA = 300
  combat.player.x = 800; combat.player.y = 0; combat.player.z = 0; // owner dist to baseA = 800 (> 300)
  assert.equal(combat.stepBaseAllyPlan(ally0, 1 / 30), true);
  assert.equal(ally0.baseCommand, 1, 'merc closer to enemy base than commander switches 3 -> 1');

  // 4) 0x563510 case 3: commander behind merc vertically beyond fields[26] transitions 3 -> 1!
  ally0.baseCommand = 3;
  ally0.x = 900; ally0.y = 0; ally0.z = 0;
  combat.player.x = 400; combat.player.y = 150; combat.player.z = 0; // dy = 150 > fields[26]=80
  assert.equal(combat.stepBaseAllyPlan(ally0, 1 / 30), true);
  assert.equal(ally0.baseCommand, 1, 'commander outside vertical gate switches 3 -> 1');

  // 5) 0x563510 case 3: commander closer to base, within vertical gate, and > 128u away -> stays 3 and follows!
  ally0.baseCommand = 3;
  ally0.x = 900; ally0.y = 0; ally0.z = 0;
  combat.player.x = 500; combat.player.y = 0; combat.player.z = 0;
  assert.equal(combat.stepBaseAllyPlan(ally0, 1 / 30), true);
  assert.equal(ally0.baseCommand, 3, 'merc behind commander stays on follow command 3');
  assert.equal(ally0.state, 'chase');

  // 6) 0x562880: nearestEnemyBaseObjective uses 2*dy vertical weighting
  if (enemyBases.length >= 2) {
    const baseB = enemyBases[1];
    ally0.x = 0; ally0.y = 0; ally0.z = 0;
    // baseA is at horizontal 100, vertical 100 -> 2*dy = 200 -> hypot(100, 200, 0) = 223
    baseA.x = 100; baseA.y = 100; baseA.z = 0;
    // baseB is at horizontal 180, vertical 0 -> hypot(180, 0, 0) = 180 (< 223, even though unweighted 3D 141 < 180!)
    baseB.x = 180; baseB.y = 0; baseB.z = 0;
    assert.equal(combat.nearestEnemyBaseObjective(ally0), baseB, '2*dy vertical weighting picks level base over elevated base');
  }
});

// ----------------------------------------------------------------------------
// Batch E #4: Battle moving-platform attachment traces (0x4c48a0 / 0x4d3510 / 0x4d3e70 / 0x4d4bd0 / 0x491240)
// ----------------------------------------------------------------------------
test('Batch E #4a: native Battle platform classifiers (0x4d5660 Train, 0x4d5090 Heatsink, 0x491240 anchor) match traced return codes', () => {
  assert.equal(NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES[1].controller, '0x4d3510');
  assert.equal(NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES[3].controller, '0x4d3e70');
  assert.equal(NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES[6].controller, '0x4d4bd0');
  assert.equal(NATIVE_BATTLE_DYNAMIC_PLATFORM_RULES[6].hazardReaction, 17);

  // 0x491240: anchor + matrix[12..14]
  const mat = new Float32Array(16);
  mat[12] = 10; mat[13] = 25; mat[14] = -40;
  assert.deepEqual(nativeDynamicPlatformAnchorPosition({ x: 5, y: 2, z: 10 }, mat), { x: 15, y: 27, z: -30 });

  // 0x4d5660 Train return codes
  assert.equal(classifyNativeTrainPlatform({ overlappingCount: 0 }), 0);
  assert.equal(classifyNativeTrainPlatform({ overlappingCount: 1, hasHazardBone: true, attached: false }), 2);
  assert.equal(classifyNativeTrainPlatform({ overlappingCount: 1, hasHazardBone: true, attached: true, verticalDir: 0 }), 3);
  assert.equal(classifyNativeTrainPlatform({ overlappingCount: 1, hasHazardBone: true, attached: true, verticalDir: 2, airborne: true }), 6);
  assert.equal(classifyNativeTrainPlatform({ overlappingCount: 1, attached: false, verticalDir: 2, storedY: 40, proposedY: 60, volHeight: 50 }), 1);
  assert.equal(classifyNativeTrainPlatform({ overlappingCount: 1, attached: false, verticalDir: 2, storedY: 40, proposedY: 30, volHeight: 50 }), 2);
  assert.equal(classifyNativeTrainPlatform({ overlappingCount: 1, attached: true, verticalDir: 0, storedY: 80, volHeight: 50 }), 5);

  // 0x4d5090 Heatsink return codes
  assert.equal(classifyNativeHeatsinkPlatform({ overlappingCount: 0 }), 0);
  assert.equal(classifyNativeHeatsinkPlatform({ overlappingCount: 1, attached: false, storedY: 50, boneY: 200 }), 0);
  assert.equal(classifyNativeHeatsinkPlatform({ overlappingCount: 1, attached: true, storedY: 250, boneY: 200 }), 3);
  assert.equal(classifyNativeHeatsinkPlatform({ overlappingCount: 1, attached: false, verticalDir: 0, storedY: 203, boneY: 200 }), 1);
  assert.equal(classifyNativeHeatsinkPlatform({ overlappingCount: 1, attached: false, verticalDir: 0, storedY: 190, boneY: 200 }), 2);
  assert.equal(classifyNativeHeatsinkPlatform({ overlappingCount: 1, attached: false, verticalDir: 2, storedY: 180, boneY: 200 }), 1);
  assert.equal(classifyNativeHeatsinkPlatform({ overlappingCount: 1, attached: true, verticalDir: 1, storedY: 180, boneY: 200 }), 5);
});

test('Batch E #4b: Heatsink elevator lands airborne falling skills 59/63 into 60/64 (0x4d3e70) and applies upper-elevation crush band [M[13]-100, deckLip)', async () => {
  const battle3 = await readAsset('battle-3');
  const fluids = await readAsset('battle-fluids-3');
  const labelContract = await readAsset('combat-labels');
  const transformRules = await readAsset('player-transformation');
  const hs = decodeCombatMotion(await readAsset('sector-hs'));
  const hsTransformed = decodeCombatMotion(await readAsset('sector-hs-transformed'));
  const geom = [];
  for (const g of battle3.geometry ?? []) geom[g.resource] = await readAsset(g.file.replace(/\.json$/, ''));
  const val = [];
  for (const v of battle3.valGeometry ?? []) val[v.resource] = await readAsset(v.file.replace(/\.json$/, ''));
  const desc = nativeDynamicMapObjectDescriptors(battle3);
  const dynModels = await Promise.all(desc.map(async (d) => ({ ...d, model: await readAsset(d.file.replace(/\.json$/, '')) })));
  const world = makeWorld(battle3, geom, val, dynModels, fluids);
  const elevator = world.dynamicObjects[0];
  const track = elevator.volumes.find((v) => v.boneLower === 'bone01').track;

  // Advance elevator to upper elevation (> 200)
  for (let i = 0; i < 200 && track[elevator.frame * 16 + 13] <= 200; i++) world.stepDynamicObjects();
  const elevY = track[elevator.frame * 16 + 13];
  assert.ok(elevY > 200, `expected elevated elevator (got ${elevY})`);

  const sim = new SectorSimulation(world, { spawn: [30.7, elevY, -555.97], speed: 1000, motion: hs.motion });
  const char = {
    name: 'HeatSkill', type: 1, level: 10, hp: 600, maxHp: 600, guardReduction: 80,
    transformGaugeCapacity: 100, criticalChance: 0, evade: 0,
    attackMin: 20, attackMax: 30, speed: 1000, transDefense: 0,
    transBotAttack: 0, transSpeed: 1000, activeSkill: 0, revivalPack: 0,
    rangeAttack: 1000, equipment: Array(19).fill(0),
  };
  const combat = new SectorCombat(battle3, world, sim, char, hs, new Map(), {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 0,
    localPlayerSlot: 0,
    localPlayerPosition: 0x70,
    hostSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Rival', type: 1, level: 10, hp: 500, position: 0x51, x: 5000, y: 0, z: 5000 }],
  });

  // Airborne falling active skill 59 (0x3b) landing on elevator transitions 59 -> 60 (0x4d3e70)
  const prevElevY = track[(elevator.frame - 1) * 16 + 13];
  sim.attachedDynamicPlatform = { slot: 0, boneLower: 'bone01', frame: elevator.frame - 1 };
  sim.grounded = false;
  sim.skillFlight = true;
  sim.setGroup(59);
  sim.y = prevElevY - 2;
  sim.vy = -50;
  combat.stepDynamicMapObjects();
  assert.equal(sim.grounded, true);
  assert.equal(sim.skillFlight, false);
  assert.equal(sim.group, 60, 'Heatsink elevator lands falling skill 59 into 60');

  // Unattached player inside upper-elevation crush band [elevY - 100, elevY - 28) takes recoil 18 + trunc(600/12)=50
  sim.attachedDynamicPlatform = null;
  sim.setGroup(0);
  sim.grounded = false;
  sim.y = elevY - 50;
  const contact = world.evaluateDynamicObjectContact(sim.x, sim.y, sim.z, sim.radius);
  assert.equal(contact?.kind, 'hazard');
  assert.equal(contact?.reaction, 18);
  combat.stepDynamicMapObjects();
  assert.equal(combat.hp, 550, 'Heatsink crush deals trunc(maxHp/12) damage');
  assert.equal(combat.playerReaction?.group, 18);
});

// ----------------------------------------------------------------------------
// Batch E #5: 36/40 Enemy Retaliation Traces (0x6003f0 / 0x5e0468 / 0x5ef680)
// ----------------------------------------------------------------------------
test('Batch E #5: 6-hit retaliation emits action 10 even when 36/40 armed, increments D00 toward 36/40, clears plan, and 38/39/40/41 assert armor', async () => {
  assert.equal(NATIVE_ENEMY_RETALIATION_ACTION, 10);
  // 0x5ef680 armor table: +0xd04 protects 7/8/9/36; 38/39/40/41 protect unconditionally
  assert.equal(nativeEnemyHasActionArmor(7, false), false);
  assert.equal(nativeEnemyHasActionArmor(7, true), true);
  assert.equal(nativeEnemyHasActionArmor(36, false), false);
  assert.equal(nativeEnemyHasActionArmor(36, true), true);
  for (const g of [38, 39, 40, 41]) {
    assert.equal(nativeEnemyHasActionArmor(g, false), true, `action ${g} must assert protection unconditionally`);
  }

  const sector0 = await readAsset('sector-0');
  const labelContract = await readAsset('combat-labels');
  const transformRules = await readAsset('player-transformation');
  const hs = decodeCombatMotion(await readAsset('sector-hs'));
  const hsTransformed = decodeCombatMotion(await readAsset('sector-hs-transformed'));
  const monModel = {
    ...hs,
    motion: {
      ...hs.motion,
      groups: { ...hs.motion.groups, 38: hs.motion.groups[10], 39: hs.motion.groups[10] },
    },
  };
  const models = new Map();
  for (const rec of sector0.monsterDefinitions.records) {
    if (!models.has(rec.image)) models.set(rec.image, monModel);
  }
  const flatWorld = makeWorld({ ...sector0, geometry: [], valGeometry: [] }, [], [], []);
  const sim = new SectorSimulation(flatWorld, { spawn: [0, 0, 0], speed: 1000, motion: hs.motion });
  const char = {
    name: 'RetalHero', type: 1, level: 10, hp: 500, maxHp: 500, guardReduction: 80,
    transformGaugeCapacity: 100, criticalChance: 0, evade: 0,
    attackMin: 20, attackMax: 30, speed: 1000, transDefense: 0,
    transBotAttack: 0, transSpeed: 1000, activeSkill: 0, revivalPack: 0,
    rangeAttack: 1000, equipment: Array(19).fill(0),
  };
  const combat = new SectorCombat(sector0, flatWorld, sim, char, hs, models, {
    transformGaugeContract: labelContract.mainHud.transformGauge,
    transformationRules: transformRules,
    transformedModel: hsTransformed,
    random: () => 0,
    rule: 2,
    localPlayerSlot: 0,
  });

  const enemy = combat.enemies[0];
  enemy.active = true;
  enemy.hp = enemy.maxHp = 500;
  enemy.x = 500; enemy.y = 0; enemy.z = 500;
  // Configure field41=100 (retaliation chance) and field47=1 (threshold36=1)
  const fields = [...(enemy.definition.fields ?? Array(72).fill(0))];
  fields[41] = 100;
  fields[47] = 1;
  fields[53] = 2;
  enemy.definition = {
    ...enemy.definition,
    fields,
    combat: { ...enemy.definition.combat, retaliationChance: 100, finisher36Threshold: 1, finisher40Threshold: 2 },
  };

  // Pre-arm alternate36 & set a non-zero plan/planTarget, then feed 6 light flinches
  enemy.alternate36 = true;
  enemy.normalFinisherCount = 0;
  enemy.plan = 4;
  enemy.planTarget = 0;
  for (let i = 0; i < 6; i++) {
    combat.recordEnemyLightHit(enemy, 0);
    combat.setAction(enemy, 'flinch', i % 2 === 0 ? 15 : 16);
  }
  assert.ok(enemy.pendingRetaliation, '6th light flinch queues retaliation');
  assert.equal(enemy.pendingRetaliation.group, 10, 'retaliation always queues action 10, never 36/40');

  // Consume retaliation on next step: installs 10, increments normalFinisherCount (0 -> 1), clears plan/planTarget
  combat.step(1 / 30);
  assert.equal(enemy.group, 10);
  assert.equal(enemy.normalFinisherCount, 1, 'retaliation 10 increments normalFinisherCount (+0xd00)');
  assert.equal(enemy.alternate36, true, 'existing alternate36 survives until next first-punch 7');
  assert.equal(enemy.plan, 0, '0x6003f0 clears plan to 0 on retaliation');
  assert.equal(enemy.planTarget, -1, '0x6003f0 clears planTarget to -1 on retaliation');

  // Next action 7 consumes previous alternate36 and re-arms from normalFinisherCount=0 -> false;
  // Instead test fresh sequence: retaliation 10 increments D00 0 -> 1, then next 7 arms alternate36!
  enemy.alternate36 = false;
  enemy.alternate40 = false;
  enemy.normalFinisherCount = 1;
  combat.setAction(enemy, 'attack', 7);
  assert.equal(enemy.alternate36, true, 'D00=1 from retaliation 10 arms alternate36 on next punch 7');
  assert.equal(enemy.alternate40, false);

  // Action 39 (0x27) asserts protectionActive = true on step even with expired deadline (0x5ef680)
  enemy.protectionActive = false;
  enemy.protectionDeadlineMs = 0;
  enemy.alternate36 = false;
  combat.setAction(enemy, 'attack', 39);
  combat.step(1 / 30);
  assert.equal(enemy.protectionActive, true, 'action 39 asserts protectionActive unconditionally per 0x5ef680');
});
