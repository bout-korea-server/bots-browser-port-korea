import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ModuleHost } from '../server/modules/host.mjs';
import { BUILTIN_MODULES } from '../server/modules/builtins.mjs';
import { createApp } from '../server.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { createDebugMenuController } from '../src/debug-menu.js';

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-debug-mod-test-'));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${server.address().port}`;
}

test('debug-mode is registered as a disabled-by-default built-in module and gates client controller', async () => {
  const mod = BUILTIN_MODULES.find((m) => m.id === 'debug-mode');
  assert.ok(mod, 'debug-mode should be in BUILTIN_MODULES');
  assert.equal(mod.defaultEnabled, false);

  let enabled = false;
  let prevented = 0;
  let cheatCalls = 0;
  const ctrl = createDebugMenuController({
    isEnabled: () => enabled,
    onCheatsChange: () => { cheatCalls++; },
  });
  assert.equal(ctrl.open(), false);
  assert.equal(ctrl.isOpen(), false);
  assert.equal(ctrl.handleKeyDown({ key: 'F2', preventDefault: () => { prevented++; } }), false);
  assert.equal(prevented, 0);
  assert.deepEqual(ctrl.setCheat('infiniteHp', true), { infiniteHp: false, oneHitKill: false });
  assert.equal(cheatCalls, 0);
  assert.deepEqual(ctrl.getCheats(), { infiniteHp: false, oneHitKill: false });

  enabled = true;
  assert.equal(ctrl.handleKeyDown({ key: 'F2', preventDefault: () => { prevented++; } }), true);
  assert.equal(prevented, 1);
  assert.equal(ctrl.isOpen(), true);
  assert.deepEqual(ctrl.setCheat('oneHitKill', true), { infiniteHp: false, oneHitKill: true });
  assert.equal(cheatCalls, 1);

  enabled = false;
  assert.deepEqual(ctrl.getCheats(), { infiniteHp: false, oneHitKill: false });
  assert.deepEqual(ctrl.resetCheats(), { infiniteHp: false, oneHitKill: false });
  assert.equal(cheatCalls, 1, 'resetCheats must not emit onCheatsChange');
});

test('debug-mode module: gating, auth policies, feature flags, reset-cheats, and disable cleanup', async () => {
  await withTempDir(async (dir) => {
    const modulesFile = path.join(dir, 'modules.json');
    const modsDir = path.join(dir, 'mods');
    await fs.mkdir(modsDir, { recursive: true });

    const sessionsMap = new Map([
      ['tok-reg', { token: 'tok-reg', username: 'regular', isGm: false, debugCheats: { infiniteHp: false, oneHitKill: false }, game: { connected: true, character: { name: 'RegBot' } } }],
      ['tok-gm', { token: 'tok-gm', username: 'gamemaster', isGm: true, debugCheats: { infiniteHp: false, oneHitKill: false }, game: { connected: true, character: { name: 'GmBot' } } }],
    ]);
    const cheatUpdates = [];
    const fakeMatchAuthority = {
      setSessionDebugCheats(session, cheats) {
        cheatUpdates.push({ username: session.username, cheats: { ...cheats } });
        return { ...cheats };
      },
      setWebRtcGateway() {},
      setRelay() {},
      onPeerBinary() {},
      onPeerDetached() {},
      close() {},
    };
    const fakeSessions = {
      sessions: sessionsMap,
      matchAuthority: fakeMatchAuthority,
      isGmSession: (token) => Boolean(sessionsMap.get(token)?.isGm),
      require(token) {
        const s = sessionsMap.get(token);
        if (!s) throw Object.assign(new Error('Please log in'), { code: 'UNAUTHENTICATED' });
        return s;
      },
      setDebugCheats(token, input) {
        const s = this.require(token);
        s.debugCheats = { infiniteHp: Boolean(input?.infiniteHp), oneHitKill: Boolean(input?.oneHitKill) };
        fakeMatchAuthority.setSessionDebugCheats(s, s.debugCheats);
        return this.state(token);
      },
      async debugAdjust(token, input) {
        const s = this.require(token);
        s.lastAdjust = input;
        return this.state(token);
      },
      async debugGrantItem(token, input) {
        const s = this.require(token);
        s.lastGrant = input;
        return { ...this.state(token), debugGrantedSlot: 2 };
      },
      state(token) {
        const s = this.require(token);
        return {
          username: s.username,
          isGm: Boolean(s.isGm),
          debugCheats: { ...s.debugCheats },
          game: s.game,
        };
      },
      close() {},
    };

    const host = new ModuleHost({
      modulesFile,
      modsDir,
      builtins: BUILTIN_MODULES,
      backgroundIntervalMs: 0,
    });
    const localPolicy = createOriginPolicy();
    const localServer = await createApp({
      sessions: fakeSessions,
      moduleHost: host,
      matchAuthority: fakeMatchAuthority,
      originPolicy: localPolicy,
    });
    const localBase = await listen(localServer);

    const remotePolicy = {
      ...createOriginPolicy({ publicPlay: true }),
      isAdminAllowed: () => false,
    };
    const remoteServer = await createApp({
      sessions: fakeSessions,
      moduleHost: host,
      matchAuthority: fakeMatchAuthority,
      originPolicy: remotePolicy,
    });
    const remoteBase = await listen(remoteServer);

    const post = async (base, urlPath, body = {}, token = null) => {
      const headers = { Origin: base, 'Content-Type': 'application/json' };
      if (token) headers['x-bots-session'] = token;
      const res = await fetch(`${base}${urlPath}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      return { status: res.status, json: await res.json().catch(() => ({})) };
    };
    const putAdminMod = async (enabled, config = {}) => {
      const res = await fetch(`${localBase}/api/admin/modules`, {
        method: 'PUT',
        headers: { Origin: localBase, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'debug-mode', enabled, config }),
      });
      assert.equal(res.status, 200);
      return res.json();
    };

    try {
      // 1. Disabled by default: omitted from net-config, /api/mods/* 404, /api/client/debug-* 403 MODULE_DISABLED
      const netOff = await (await fetch(`${localBase}/api/net-config`)).json();
      assert.equal(netOff.modules['debug-mode'], undefined);
      assert.equal((await post(localBase, '/api/mods/debug-mode/adjust', { op: 'add-level', value: 1 }, 'tok-gm')).status, 404);
      assert.equal((await post(localBase, '/api/mods/debug-mode/cheats', { infiniteHp: true }, 'tok-gm')).status, 404);
      assert.equal((await post(localBase, '/api/mods/debug-mode/grant-item', { itemId: 4041200 }, 'tok-gm')).status, 404);

      const legacyDisabledLocal = await post(localBase, '/api/client/debug-adjust', { op: 'add-level', value: 1 }, 'tok-gm');
      assert.equal(legacyDisabledLocal.status, 403);
      assert.equal(legacyDisabledLocal.json.code, 'MODULE_DISABLED');

      const legacyDisabledGm = await post(remoteBase, '/api/client/debug-cheats', { infiniteHp: true }, 'tok-gm');
      assert.equal(legacyDisabledGm.status, 403);
      assert.equal(legacyDisabledGm.json.code, 'MODULE_DISABLED');

      // 2. Enable with default config (allowGmAccounts: true, allowAllPlayers: false)
      await putAdminMod(true);
      const netOn = await (await fetch(`${localBase}/api/net-config`)).json();
      assert.equal(netOn.modules['debug-mode'].enabled, true);
      assert.equal(netOn.modules['debug-mode'].config.allowGmAccounts, true);
      assert.equal(netOn.modules['debug-mode'].config.allowAllPlayers, false);

      // Localhost admin works even for non-GM session
      const localAdj = await post(localBase, '/api/mods/debug-mode/adjust', { op: 'add-level', value: 5 }, 'tok-reg');
      assert.equal(localAdj.status, 200);
      assert.equal(localAdj.json.debugAllowed, true);
      assert.deepEqual(sessionsMap.get('tok-reg').lastAdjust, { op: 'add-level', value: 5 });

      const localGrant = await post(localBase, '/api/mods/debug-mode/grant-item', { itemId: 4041200 }, 'tok-reg');
      assert.equal(localGrant.status, 200);
      assert.equal(localGrant.json.debugGrantedSlot, 2);

      // Remote GM works; remote regular is forbidden
      const gmCheat = await post(remoteBase, '/api/mods/debug-mode/cheats', { infiniteHp: true, oneHitKill: true }, 'tok-gm');
      assert.equal(gmCheat.status, 200);
      assert.deepEqual(gmCheat.json.debugCheats, { infiniteHp: true, oneHitKill: true });

      const regForbidden = await post(remoteBase, '/api/mods/debug-mode/cheats', { infiniteHp: true }, 'tok-reg');
      assert.equal(regForbidden.status, 403);
      assert.equal(regForbidden.json.code, 'DEBUG_FORBIDDEN');

      // 3. allowAllPlayers: true unlocks remote regular players
      await putAdminMod(true, { allowAllPlayers: true });
      const regAllowed = await post(remoteBase, '/api/mods/debug-mode/cheats', { infiniteHp: true }, 'tok-reg');
      assert.equal(regAllowed.status, 200);
      assert.deepEqual(regAllowed.json.debugCheats, { infiniteHp: true, oneHitKill: false });

      // 4. Turning off allowAllPlayers clears regular player's cheats while keeping GM's
      await putAdminMod(true, { allowAllPlayers: false, allowGmAccounts: true });
      assert.deepEqual(sessionsMap.get('tok-reg').debugCheats, { infiniteHp: false, oneHitKill: false });
      assert.deepEqual(sessionsMap.get('tok-gm').debugCheats, { infiniteHp: true, oneHitKill: true });

      // 5. allowGmAccounts: false blocks remote GM and clears GM's cheats
      await putAdminMod(true, { allowGmAccounts: false, allowAllPlayers: false });
      assert.deepEqual(sessionsMap.get('tok-gm').debugCheats, { infiniteHp: false, oneHitKill: false });
      const gmBlocked = await post(remoteBase, '/api/mods/debug-mode/adjust', { op: 'add-level', value: 1 }, 'tok-gm');
      assert.equal(gmBlocked.status, 403);
      assert.equal(gmBlocked.json.code, 'DEBUG_FORBIDDEN');

      // 6. Feature flags return 403 DEBUG_FEATURE_DISABLED
      await putAdminMod(true, {
        allowGmAccounts: true,
        allowAllPlayers: false,
        allowStatAdjust: false,
        allowCombatCheats: false,
        allowItemGrant: false,
      });
      assert.equal((await post(remoteBase, '/api/mods/debug-mode/adjust', { op: 'add-level', value: 1 }, 'tok-gm')).json.code, 'DEBUG_FEATURE_DISABLED');
      assert.equal((await post(remoteBase, '/api/mods/debug-mode/cheats', { infiniteHp: true }, 'tok-gm')).json.code, 'DEBUG_FEATURE_DISABLED');
      assert.equal((await post(remoteBase, '/api/mods/debug-mode/grant-item', { itemId: 4041200 }, 'tok-gm')).json.code, 'DEBUG_FEATURE_DISABLED');

      // 7. Re-enable combat cheats, activate on GM, then test reset-cheats admin action
      await putAdminMod(true, { allowCombatCheats: true, allowStatAdjust: true, allowItemGrant: true });
      assert.equal((await post(remoteBase, '/api/mods/debug-mode/cheats', { infiniteHp: true }, 'tok-gm')).status, 200);
      assert.equal((await post(remoteBase, '/api/mods/debug-mode/reset-cheats', {})).status, 403);
      const resetRes = await post(localBase, '/api/mods/debug-mode/reset-cheats', {});
      assert.equal(resetRes.status, 200);
      assert.equal(resetRes.json.resetCount, 1);
      assert.deepEqual(sessionsMap.get('tok-gm').debugCheats, { infiniteHp: false, oneHitKill: false });

      // 8. Disabling the module immediately clears active cheats and notifies matchAuthority
      assert.equal((await post(remoteBase, '/api/mods/debug-mode/cheats', { oneHitKill: true }, 'tok-gm')).status, 200);
      cheatUpdates.length = 0;
      await putAdminMod(false);
      assert.deepEqual(sessionsMap.get('tok-gm').debugCheats, { infiniteHp: false, oneHitKill: false });
      assert.ok(cheatUpdates.some((u) => u.username === 'gamemaster' && u.cheats.infiniteHp === false && u.cheats.oneHitKill === false));
    } finally {
      await new Promise((resolve) => remoteServer.close(resolve));
      await new Promise((resolve) => localServer.close(resolve));
      host.close();
    }
  });
});
