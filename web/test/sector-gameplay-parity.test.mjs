import test from 'node:test';
import assert from 'node:assert/strict';
import { ServerMatchRoom } from '../server/match-room.mjs';
import { GameConnection } from '../server/client-session.mjs';
import { NATIVE_ROOM_ERROR_CODES } from '../server/room-state.mjs';
import { SETTINGS } from '../src/sector-simulation.js';
import { encodeInputBatch, decodeInputBatch } from '../src/net-protocol.js';

function createFakeConn(slot, name = `Bot${slot}`, extra = {}) {
  const calls = { kills: [], pickups: [], deathChecks: [], finishes: [], hpPacks: 0, revivals: 0 };
  return {
    calls,
    conn: {
      connected: true,
      room: { number: extra.roomNumber ?? 201, ownSlot: slot },
      sector: { run: extra.run ?? 501, rule: extra.rule ?? 2, map: extra.map ?? 0, phase: 'playing', drops: [] },
      character: {
        name,
        type: extra.type ?? 1,
        level: extra.level ?? 25,
        hp: extra.hp ?? 2500,
        speed: extra.speed ?? 1000,
        equipment: extra.equipment ?? Array(19).fill(0),
        attackMin: extra.attackMin ?? 180,
        attackMax: extra.attackMax ?? 220,
        defense: extra.defense ?? 20,
        guardReduction: extra.guardReduction ?? 0,
        criticalChance: extra.criticalChance ?? 0,
        evade: extra.evade ?? 0,
        transformGaugeCapacity: extra.transformGaugeCapacity ?? 0,
        alternateChance: extra.alternateChance ?? 0,
        preparationSpeed: extra.preparationSpeed ?? 1000,
        transformChargeAbility: extra.transformChargeAbility ?? 0,
        transformEfficiencyAbility: extra.transformEfficiencyAbility ?? 0,
        hpPack: 0,
        hpPackCount: 0,
        revivalPack: 0,
        revivalPackCount: 0,
      },
      async reportSectorKill(run, id, monster, s) { calls.kills.push({ run, id, monster, s }); },
      async pickupSectorDrop(run, kind, type) { calls.pickups.push({ run, kind, type }); },
      async beginSectorDeath(run) { calls.deathChecks.push(run); },
      async finishSector(run, outcome, hitCredit, winnerTeam) { calls.finishes.push({ run, outcome, hitCredit, winnerTeam }); },
      async useHpPack() { calls.hpPacks++; },
      async useRevivalPack() { calls.revivals++; },
    },
  };
}

function createEncodedDriver(room, slot = 0) {
  let inputTick = 0;
  return {
    get tick() { return inputTick; },
    step(controls = {}) {
      inputTick += 1;
      const packet = encodeInputBatch({
        latestInputTick: inputTick,
        commands: [{ tick: inputTick, controls }],
      });
      room.enqueueInputBatch(slot, decodeInputBatch(packet));
      room.stepTick();
      return inputTick;
    },
  };
}

function steeringToward(sim, targetX, targetZ, deadzone = 18) {
  const dx = targetX - sim.x;
  const dz = targetZ - sim.z;
  return {
    right: dx > deadzone,
    left: dx < -deadzone,
    up: dz > deadzone,
    down: dz < -deadzone,
  };
}

function nearestActiveTriggerEnemy(room, sim) {
  const triggerIds = new Set(room.combat.block?.trigger ?? []);
  let best = null;
  let bestDist = Infinity;
  for (const enemy of room.combat.enemies) {
    if (!enemy.active || enemy.hp <= 0 || enemy.team === 3 || !triggerIds.has(enemy.id)) continue;
    const d = Math.hypot(enemy.x - sim.x, enemy.z - sim.z);
    if (d < bestDist) {
      bestDist = d;
      best = enemy;
    }
  }
  return best ? { enemy: best, dist: bestDist } : null;
}

function driveUntil(room, driver, slot, predicate, { maxTicks = 2400, attackRange = 95, jumpEvery = 0 } = {}) {
  const player = room.players.get(slot);
  let attackCycle = 0;
  let sawAirborne = false;
  let peakY = player.sim.y;
  let lastCheckX = player.sim.x;
  let lastCheckZ = player.sim.z;
  let stuckTicks = 0;
  let sidestepTicks = 0;
  let sidestepDir = 1;

  for (let i = 0; i < maxTicks; i++) {
    if (predicate()) return { met: true, ticks: i, sawAirborne, peakY };
    const sim = player.sim;
    if (!sim.grounded) sawAirborne = true;
    if (sim.y > peakY) peakY = sim.y;

    const targetInfo = nearestActiveTriggerEnemy(room, sim);
    if (!targetInfo) {
      driver.step({});
      continue;
    }

    const { enemy, dist } = targetInfo;
    const dir = steeringToward(sim, enemy.x, enemy.z, dist > attackRange ? 16 : 6);
    if (dist > attackRange) {
      if (i % 12 === 0) {
        const moved = Math.hypot(sim.x - lastCheckX, sim.z - lastCheckZ);
        lastCheckX = sim.x;
        lastCheckZ = sim.z;
        if (moved < 4) {
          stuckTicks += 1;
          if (stuckTicks >= 2) {
            sidestepTicks = 28;
            sidestepDir *= -1;
            stuckTicks = 0;
          }
        } else {
          stuckTicks = 0;
        }
      }
      if (sidestepTicks > 0) {
        sidestepTicks -= 1;
        const primaryX = Math.abs(enemy.x - sim.x) >= Math.abs(enemy.z - sim.z);
        const dodge = primaryX
          ? { up: sidestepDir > 0, down: sidestepDir < 0, run: true }
          : { right: sidestepDir > 0, left: sidestepDir < 0, run: true };
        const hop = sidestepTicks === 26 && sim.grounded;
        const swing = sidestepTicks === 22;
        driver.step({ ...dodge, jump: hop, jumpPressed: hop, attack: swing, attackPressed: swing });
        attackCycle = 0;
        continue;
      }
      const doJump = jumpEvery > 0 && i > 0 && i % jumpEvery === 0 && sim.grounded;
      driver.step({
        ...dir,
        run: true,
        jump: doJump,
        jumpPressed: doJump,
      });
      attackCycle = 0;
    } else {
      stuckTicks = 0;
      const pressAttack = attackCycle % 6 === 0;
      attackCycle += 1;
      driver.step({
        ...dir,
        attack: pressAttack,
        attackPressed: pressAttack,
      });
    }
  }
  return { met: predicate(), ticks: maxTicks, sawAirborne, peakY };
}

test('Training Camp completes all 4 blocks at 60 Hz using real encoded movement, jump, and attack inputs', async () => {
  assert.equal(SETTINGS.simulationFps, 60);
  const c0 = createFakeConn(0, 'Trainee', {
    roomNumber: 201, run: 601, rule: 2, map: 0,
    level: 25, hp: 3000, attackMin: 220, attackMax: 260, speed: 1000,
  });
  const room = new ServerMatchRoom({
    roomNumber: 201,
    run: 601,
    rule: 2,
    mapWireId: 0,
    matchSeed: 0,
    slots: [{ slot: 0, type: 1, name: 'Trainee', host: true }],
    getGameConnection: slot => (slot === 0 ? c0.conn : null),
  });
  await room.init();
  try {
    const p0 = room.players.get(0);
    assert.deepEqual([p0.sim.x, p0.sim.y, p0.sim.z], [-3424, 0, -3040]);
    const driver = createEncodedDriver(room, 0);

    // Exercise an explicit run-jump at 60 Hz along the authored SE corridor direction (down + right)
    let peakJumpY = -Infinity;
    let leftGround = false;
    for (let t = 0; t < 70; t++) {
      driver.step({ down: t < 25, right: true, run: true, jump: t === 15, jumpPressed: t === 15 });
      if (!p0.sim.grounded) leftGround = true;
      if (p0.sim.y > peakJumpY) peakJumpY = p0.sim.y;
    }
    assert.equal(leftGround, true, 'encoded jump input must lift player off ground');
    assert.ok(peakJumpY > 40, `expected jump peak > 40, got ${peakJumpY}`);
    assert.equal(p0.sim.grounded, true, 'player must land cleanly after jump');
    assert.ok(p0.sim.x > -3424, 'encoded corridor run+jump must advance player along +X');

    const visitedBlocks = new Set([room.combat.blockIndex]);
    const result = driveUntil(room, driver, 0, () => {
      visitedBlocks.add(room.combat.blockIndex);
      return room.combat.completed;
    }, { maxTicks: 14000, attackRange: 95 });

    assert.equal(result.met, true, `Training Camp did not complete within ${result.ticks} ticks (stuck at block ${room.combat.blockIndex})`);
    assert.deepEqual([...visitedBlocks].sort((a, b) => a - b), [0, 1, 2, 3]);
    assert.equal(room.combat.sectorOutcome, 'clear');
    assert.ok(c0.calls.kills.length >= 27, `expected at least 27 settled kills, got ${c0.calls.kills.length}`);
    assert.equal(c0.calls.finishes[0]?.outcome, 'clear');
  } finally {
    room.stop();
  }
});

test('DM-Entrance-Elite completes block 0 via encoded controls on solid deck and triggers void defeat in real pit at 60 Hz', async () => {
  // Part A: Solid deck run-jump traversal + block 0 combat trigger completion
  const c0 = createFakeConn(0, 'DeckRunner', {
    roomNumber: 202, run: 602, rule: 2, map: 3,
    level: 20, hp: 3000, attackMin: 220, attackMax: 260, speed: 1000,
  });
  const room = new ServerMatchRoom({
    roomNumber: 202,
    run: 602,
    rule: 2,
    mapWireId: 3,
    matchSeed: 0,
    slots: [{ slot: 0, type: 1, name: 'DeckRunner', host: true }],
    getGameConnection: slot => (slot === 0 ? c0.conn : null),
  });
  await room.init();
  try {
    assert.equal(room.bundle.mapRecord.name, '[Lv8]DM-Entrance-Elite');
    const p0 = room.players.get(0);
    const driver = createEncodedDriver(room, 0);

    // Run-jump forward (+Z) across the solid deck toward block 0 enemies
    let peakY = 0;
    for (let t = 0; t < 60; t++) {
      driver.step({ up: true, run: true, jump: t === 3, jumpPressed: t === 3 });
      assert.ok(p0.sim.y >= 0, `solid-deck run-jump fell below y=0 at tick ${t} (y=${p0.sim.y})`);
      if (p0.sim.y > peakY) peakY = p0.sim.y;
    }
    assert.ok(peakY > 40, `expected solid-deck jump peak > 40, got ${peakY}`);
    assert.equal(room.world.isNativeVoidHole(p0.sim.x, 0, p0.sim.z), false);

    const expectedBlock0Kills = room.combat.enemies.filter(
      e => e.active && e.hp > 0 && room.combat.block.trigger.includes(e.id)
    ).length;
    assert.ok(expectedBlock0Kills >= 2, 'DM-Entrance-Elite block 0 must have active trigger enemies');

    // Defeat block 0 trigger enemies using only encoded controls
    const res = driveUntil(room, driver, 0, () => room.combat.blockIndex >= 1, { maxTicks: 3000, attackRange: 95 });
    assert.equal(res.met, true, `DM-Entrance-Elite block 0 did not clear within ${res.ticks} ticks`);
    assert.equal(room.combat.blockIndex, 1);
    assert.equal(p0.voidDefeat, false);
    assert.ok(p0.sim.y >= 0);
    assert.ok(
      c0.calls.kills.length >= expectedBlock0Kills,
      `expected at least ${expectedBlock0Kills} block 0 kills settled, got ${c0.calls.kills.length}`
    );
  } finally {
    room.stop();
  }

  // Part B: Real pit behavior via encoded left movement in ServerMatchRoom
  const pitConn = createFakeConn(0, 'PitTester', {
    roomNumber: 203, run: 603, rule: 2, map: 3, level: 20, hp: 2000,
  });
  const pitEvents = [];
  const pitRoom = new ServerMatchRoom({
    roomNumber: 203,
    run: 603,
    rule: 2,
    mapWireId: 3,
    matchSeed: 0,
    slots: [{ slot: 0, type: 1, name: 'PitTester', host: true }],
    getGameConnection: slot => (slot === 0 ? pitConn.conn : null),
    onSendEvents: (_bytes, rawEvents) => { pitEvents.push(...rawEvents); },
  });
  await pitRoom.init();
  try {
    const p0 = pitRoom.players.get(0);
    const driver = createEncodedDriver(pitRoom, 0);
    for (let t = 0; t < 180 && !p0.voidDefeat; t++) {
      driver.step({ left: true });
    }
    assert.equal(pitRoom.world.isNativeVoidHole(p0.sim.x, 0, p0.sim.z), true, 'player must reach native void hole');
    assert.ok(p0.sim.y <= -400, `expected void fall depth <= -400, got ${p0.sim.y}`);
    assert.equal(p0.voidDefeat, true);
    assert.equal(p0.dead, true);
    assert.ok(
      pitEvents.some(ev => ev.type === 'player-died' && ev.slot === 0 && ev.cause === 'void'),
      'expected authoritative player-died void event'
    );
  } finally {
    pitRoom.stop();
  }
});

test('Reboot traverses the 4-way hub and completes block 0 trigger via encoded 60 Hz inputs', async () => {
  const c0 = createFakeConn(0, 'RebootRunner', {
    roomNumber: 204, run: 604, rule: 2, map: 11,
    level: 30, hp: 4000, attackMin: 260, attackMax: 300, speed: 1000,
  });
  const room = new ServerMatchRoom({
    roomNumber: 204,
    run: 604,
    rule: 2,
    mapWireId: 11,
    matchSeed: 0,
    slots: [{ slot: 0, type: 1, name: 'RebootRunner', host: true }],
    getGameConnection: slot => (slot === 0 ? c0.conn : null),
  });
  await room.init();
  try {
    assert.equal(room.bundle.mapRecord.name, '[Lv25]Reboot');
    const p0 = room.players.get(0);
    assert.deepEqual([p0.sim.x, p0.sim.y, p0.sim.z], [3872, 0, -5920]);
    const driver = createEncodedDriver(room, 0);

    const res = driveUntil(room, driver, 0, () => room.combat.blockIndex >= 1, {
      maxTicks: 4000,
      attackRange: 95,
      jumpEvery: 90,
    });
    assert.equal(res.met, true, `Reboot block 0 did not clear within ${res.ticks} ticks`);
    assert.equal(room.combat.blockIndex, 1);
    assert.equal(res.sawAirborne, true, 'expected encoded jump during hub traversal');
    assert.ok(c0.calls.kills.length >= 4, `expected at least 4 block 0 trigger kills, got ${c0.calls.kills.length}`);

    // Confirm block 1 enemies are active and reachable for damage via encoded controls
    const block1Active = room.combat.enemies.filter(e => e.active && e.hp > 0 && room.combat.block.trigger.includes(e.id));
    assert.ok(block1Active.length > 0, 'block 1 trigger enemies must activate');
    const initialBlock1Hp = block1Active.reduce((sum, e) => sum + e.hp, 0);
    const engaged = driveUntil(room, driver, 0, () => {
      const curHp = block1Active.reduce((sum, e) => sum + e.hp, 0);
      return curHp < initialBlock1Hp;
    }, { maxTicks: 1500, attackRange: 95 });
    assert.equal(engaged.met, true, 'player must be able to reach and damage block 1 enemies with encoded inputs');
  } finally {
    room.stop();
  }
});

test('ServerMatchRoom seeded CRT RNG replays identically across NPC decisions, combat hits, and transformation at 60 Hz', async () => {
  // Build a deterministic encoded input script:
  // 1) Run SE (down + right) into Training Camp center lane, then right (+X) into block 0 enemy range
  // 2) Swing melee attacks while enemies engage & retaliate (exercises NPC AI decisions + outgoing/incoming hits)
  // 3) Return to idle, then press & hold transform (exercises transformation RNG roll for alternateModel)
  // 4) Swing transformed attacks
  const script = [];
  for (let i = 0; i < 45; i++) script.push({ down: true, right: true, run: true });
  for (let i = 0; i < 310; i++) script.push({ right: true, run: true });
  for (let i = 0; i < 140; i++) {
    const swing = i % 10 === 0;
    script.push({ right: i % 20 < 4, attack: swing, attackPressed: swing });
  }
  // Brief idle so attack clip finishes before pressing transform
  for (let i = 0; i < 35; i++) script.push({});
  // Press and hold transform key through preparation until transformed
  for (let i = 0; i < 160; i++) {
    script.push({ transform: true, transformPressed: i === 0 });
  }
  // Perform transformed melee attacks
  for (let i = 0; i < 60; i++) {
    const swing = i % 10 === 0;
    script.push({ attack: swing, attackPressed: swing });
  }

  async function runSeededReplay(rngSeed) {
    const c0 = createFakeConn(0, 'SeedBot', {
      roomNumber: 205, run: 605, rule: 2, map: 0,
      level: 10,
      hp: 3000,
      attackMin: 15,
      attackMax: 45,
      criticalChance: 500,
      evade: 300,
      transformGaugeCapacity: 1000,
      alternateChance: 500,
      preparationSpeed: 1000,
      transformChargeAbility: 0,
      transformEfficiencyAbility: 0,
    });
    const eventsLog = [];
    const room = new ServerMatchRoom({
      roomNumber: 205,
      run: 605,
      rule: 2,
      mapWireId: 0,
      matchSeed: 0,
      slots: [{ slot: 0, type: 1, name: 'SeedBot', host: true }],
      getGameConnection: slot => (slot === 0 ? c0.conn : null),
      onSendEvents: (_bytes, rawEvents) => { eventsLog.push(...rawEvents); },
    });
    await room.init();
    try {
      assert.equal(room.combat.random, room.rng, 'combat must share the room CRT RNG stream');
      room.rng.seed(rngSeed);
      assert.equal(room.rng.state, rngSeed >>> 0);

      const p0 = room.players.get(0);
      assert.equal(p0.transformCtrl?.enabled, true, 'transformation controller must be enabled');
      // Start with a charged gauge near full so transformation activates cleanly during step 3
      p0.transformGauge = p0.maxTransformGauge;

      const driver = createEncodedDriver(room, 0);
      const rngSamples = [];
      let sawTransformed = false;
      let sawAlternate = false;

      for (let i = 0; i < script.length; i++) {
        driver.step(script[i]);
        if (p0.transformed) sawTransformed = true;
        if (p0.alternateModel) sawAlternate = true;
        if (i % 50 === 0 || i === script.length - 1) {
          rngSamples.push(room.rng.state);
        }
      }

      const activeNpcs = room.combat.enemies
        .filter(e => e.id < 16)
        .map(e => ({
          id: e.id,
          active: e.active,
          hp: e.hp,
          x: Math.round(e.x * 1000),
          z: Math.round(e.z * 1000),
          state: e.state,
          group: e.group,
        }));

      return {
        finalRngState: room.rng.state,
        rngSamples,
        sawTransformed,
        sawAlternate,
        player: {
          x: Math.round(p0.sim.x * 1000),
          y: Math.round(p0.sim.y * 1000),
          z: Math.round(p0.sim.z * 1000),
          hp: p0.hp,
          group: p0.sim.group,
          transformed: p0.transformed,
          alternateModel: p0.alternateModel,
          transformGauge: Math.round(p0.transformGauge * 100),
        },
        activeNpcs,
        events: eventsLog.map(ev => ({
          type: ev.type,
          id: ev.id ?? null,
          slot: ev.slot ?? null,
          damage: ev.damage ?? null,
          critical: ev.critical ?? null,
          labelCode: ev.labelCode ?? null,
        })),
      };
    } finally {
      room.stop();
    }
  }

  const runA1 = await runSeededReplay(0x12345678);
  const runA2 = await runSeededReplay(0x12345678);
  const runB = await runSeededReplay(0x87654321);

  // Sanity: replay genuinely exercised NPC decisions, combat hits, and transformation
  assert.notEqual(runA1.finalRngState, 0x12345678, 'CRT RNG must advance during replay');
  assert.equal(runA1.sawTransformed, true, 'encoded transform input must activate transformation');
  assert.ok(
    runA1.events.some(ev => ev.type === 'enemy-hit' || ev.type === 'player-hit'),
    'replay must record at least one combat hit'
  );
  assert.ok(
    runA1.activeNpcs.some(n => n.state !== 'idle' || n.hp < 65),
    'NPCs must run AI decisions and engage'
  );

  // Determinism: identical seed + identical encoded inputs -> identical full trajectory
  assert.deepEqual(runA1, runA2, 'same seed and encoded inputs must reproduce identical RNG and world state');

  // Divergence: different seed -> different RNG state and simulation outcome
  assert.notEqual(runB.finalRngState, runA1.finalRngState, 'different seed must produce different CRT RNG state');
  assert.notDeepEqual(
    { player: runB.player, activeNpcs: runB.activeNpcs, events: runB.events },
    { player: runA1.player, activeNpcs: runA1.activeNpcs, events: runA1.events },
    'different seed must diverge in gameplay trajectory'
  );
});

test('Room-start map-level gating enforces BOTS_SECTOR_IGNORE_LEVEL=0 and bypasses when BOTS_SECTOR_IGNORE_LEVEL=1', async () => {
  const prevEnv = process.env.BOTS_SECTOR_IGNORE_LEVEL;
  const makeStartReply = (roomNumber, mapWireId) => {
    const payload = Buffer.alloc(14);
    payload.writeUInt16LE(1, 0);
    payload.writeUInt16LE(roomNumber, 2);
    payload.writeUInt16LE(mapWireId, 4);
    return { commandId: 0x2ef3, payload };
  };
  const makeConn = (level, mapWireId) => {
    const sent = [];
    const conn = new GameConnection();
    conn.clientNumber = 7;
    conn.character = { name: 'GateTester', level, type: 1 };
    conn.room = {
      number: 688,
      name: 'SectorGate',
      rule: 2,
      capacity: 8,
      map: mapWireId,
      ownSlot: 0,
      players: [{ slot: 0, host: true, ready: true, position: 0x70, name: 'GateTester' }],
    };
    conn.request = async (commandId, payload) => {
      sent.push({ commandId, payload });
      if (commandId === 0x2b65) return { commandId: 0x2f4a, payload: Buffer.alloc(4) };
      if (commandId === 0x2b0b) return makeStartReply(688, mapWireId);
      throw new Error(`Unexpected command 0x${commandId.toString(16)}`);
    };
    return { conn, sent };
  };

  try {
    // 1. BOTS_SECTOR_IGNORE_LEVEL=0: under-level rejected with native error 154, eligible allowed
    process.env.BOTS_SECTOR_IGNORE_LEVEL = '0';

    const underSelect = makeConn(5, 0);
    await assert.rejects(
      underSelect.conn.selectMap(3), // [Lv8]DM-Entrance-Elite requires level 8
      err => err.code === 'LEVEL_RESTRICTED'
        && err.message.includes(NATIVE_ROOM_ERROR_CODES[154].message)
        && err.message.includes('requires level 8')
    );
    assert.equal(underSelect.sent.length, 0, 'under-level selectMap must reject before sending 0x2b65');

    const underStart = makeConn(5, 3);
    await assert.rejects(
      underStart.conn.startSector(),
      err => err.code === 'LEVEL_RESTRICTED'
        && err.message.includes(NATIVE_ROOM_ERROR_CODES[154].message)
        && err.message.includes('requires level 8')
    );
    assert.equal(underStart.sent.length, 0, 'under-level startSector must reject before sending 0x2b0b');

    const eligible = makeConn(8, 3);
    await eligible.conn.selectMap(3);
    await eligible.conn.startSector();
    assert.deepEqual(eligible.sent.map(s => s.commandId), [0x2b65, 0x2b0b]);
    assert.equal(eligible.conn.sector?.map, 3);

    // 2. BOTS_SECTOR_IGNORE_LEVEL=1: under-level player allowed on high-level Sector ([Lv25]Reboot)
    process.env.BOTS_SECTOR_IGNORE_LEVEL = '1';

    const bypassed = makeConn(1, 11);
    await bypassed.conn.selectMap(11);
    await bypassed.conn.startSector();
    assert.deepEqual(bypassed.sent.map(s => s.commandId), [0x2b65, 0x2b0b]);
    assert.equal(bypassed.conn.sector?.map, 11);
  } finally {
    if (prevEnv === undefined) delete process.env.BOTS_SECTOR_IGNORE_LEVEL;
    else process.env.BOTS_SECTOR_IGNORE_LEVEL = prevEnv;
  }
});
