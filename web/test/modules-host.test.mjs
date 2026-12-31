import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  validateModuleManifest,
  validateModuleConfig,
  getModuleConfigDefaults,
} from '../server/modules/schema.mjs';
import { ModuleHost } from '../server/modules/host.mjs';
import { ClientSessions } from '../server/client-session.mjs';
import { ProtocolError } from '../server/legacy-protocol.mjs';
import { createApp } from '../server.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { ServerMatchRoom } from '../server/match-room.mjs';

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-modules-test-'));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

test('schema validates manifests, config defaults, bounds, and rejects traversal', () => {
  const manifest = validateModuleManifest({
    id: 'test-mod',
    name: 'Test Mod',
    version: '1.2.3',
    description: 'Testing schema',
    entry: 'index.mjs',
    clientEntry: 'client.js',
    configSchema: {
      enabledFlag: { type: 'boolean', label: 'Flag', default: true },
      count: { type: 'integer', label: 'Count', min: 1, max: 10, default: 3 },
      mult: { type: 'number', label: 'Mult', min: 0.5, max: 4, default: 1.5 },
      title: { type: 'string', label: 'Title', maxLength: 20, default: 'Hello' },
      mode: { type: 'enum', label: 'Mode', values: ['a', 'b'], default: 'a' },
    },
  });
  assert.equal(manifest.id, 'test-mod');
  assert.deepEqual(getModuleConfigDefaults(manifest.configSchema), {
    enabledFlag: true,
    count: 3,
    mult: 1.5,
    title: 'Hello',
    mode: 'a',
  });
  assert.deepEqual(
    validateModuleConfig(manifest.configSchema, { count: 7, title: '  World  ', mode: 'b' }),
    { enabledFlag: true, count: 7, mult: 1.5, title: 'World', mode: 'b' },
  );
  assert.throws(() => validateModuleConfig(manifest.configSchema, { count: 99 }), RangeError);
  assert.throws(() => validateModuleConfig(manifest.configSchema, { enabledFlag: 'yes' }), RangeError);
  assert.throws(() => validateModuleConfig(manifest.configSchema, { mode: 'c' }), RangeError);
  assert.throws(() => validateModuleManifest({ id: 'BAD_ID', name: 'Bad' }), RangeError);
  assert.throws(() => validateModuleManifest({ id: 'ok-id', name: 'Bad', entry: '../escape.mjs' }), RangeError);
  assert.throws(() => validateModuleManifest({ id: 'ok-id', name: 'Bad', clientEntry: '../evil.js' }), RangeError);
});

test('ModuleHost persists state atomically and isolates external drop-in mods until enabled', async () => {
  await withTempDir(async (dir) => {
    const modulesFile = path.join(dir, 'modules.json');
    const modsDir = path.join(dir, 'mods');
    const modDir = path.join(modsDir, 'sample-ext');
    const sentinel = path.join(dir, 'executed.flag');
    await fs.mkdir(modDir, { recursive: true });
    await fs.writeFile(path.join(modDir, 'module.json'), JSON.stringify({
      id: 'sample-ext',
      name: 'Sample External',
      version: '0.1.0',
      description: 'External test mod',
      entry: 'index.mjs',
      clientEntry: 'client.js',
      configSchema: {
        reply: { type: 'string', label: 'Reply', maxLength: 60, default: 'Pong!' },
      },
    }));
    await fs.writeFile(path.join(modDir, 'index.mjs'), `
      import fs from 'node:fs';
      fs.writeFileSync(${JSON.stringify(sentinel)}, 'loaded');
      export default {
        getClientConfig(cfg) { return { reply: cfg.reply }; },
        onChatCommand({ command, config }) {
          if (command === 'ping') return { handled: true, reply: config.reply };
          return { handled: false };
        },
        routes: [
          { method: 'GET', path: '/echo', auth: 'none', handler: ({ config }) => ({ status: 200, body: { reply: config.reply } }) },
        ],
      };
    `);
    await fs.writeFile(path.join(modDir, 'client.js'), 'export function init() { return "ok"; }\n');

    const host = new ModuleHost({ modulesFile, modsDir, builtins: [], backgroundIntervalMs: 0 });
    await host.init();
    const listBefore = host.listModules();
    assert.equal(listBefore.length, 1);
    assert.equal(listBefore[0].id, 'sample-ext');
    assert.equal(listBefore[0].enabled, false);
    assert.equal(listBefore[0].loaded, false);
    await assert.rejects(() => fs.access(sentinel), { code: 'ENOENT' });

    // Enable -> imports index.mjs and persists modules.json
    await host.setModuleEnabled('sample-ext', true);
    assert.equal(await fs.readFile(sentinel, 'utf8'), 'loaded');
    await host.updateModuleConfig('sample-ext', { reply: 'Custom Pong!' });

    // Reload from disk preserves enabled + config
    const host2 = new ModuleHost({ modulesFile, modsDir, builtins: [], backgroundIntervalMs: 0 });
    await host2.init();
    const mod2 = host2.getModuleSummary('sample-ext');
    assert.equal(mod2.enabled, true);
    assert.equal(mod2.loaded, true);
    assert.equal(mod2.config.reply, 'Custom Pong!');

    // Chat command hook
    const cmdRes = await host2.runChatCommand({ command: 'ping', args: '', session: {} });
    assert.deepEqual(cmdRes, { handled: true, reply: 'Custom Pong!' });

    // Client script resolution
    const clientFile = await host2.resolveExternalClientScript('sample-ext');
    assert.ok(clientFile?.target?.endsWith('client.js'));

    // Disable hides client script & route
    await host2.setModuleEnabled('sample-ext', false);
    assert.equal(await host2.resolveExternalClientScript('sample-ext'), null);
    assert.equal(host2.findRoute('sample-ext', 'GET', '/echo'), null);

    host.close();
    host2.close();
  });
});

test('Tier 1 hooks run in ClientSessions and HTTP /api/mods/* serves external client scripts safely', async () => {
  await withTempDir(async (dir) => {
    const modulesFile = path.join(dir, 'modules.json');
    const modsDir = path.join(dir, 'mods');
    const modDir = path.join(modsDir, 'hello-ext');
    await fs.mkdir(modDir, { recursive: true });
    await fs.writeFile(path.join(modDir, 'module.json'), JSON.stringify({
      id: 'hello-ext',
      name: 'Hello Ext',
      version: '1.0.0',
      entry: 'index.mjs',
      clientEntry: 'client.js',
    }));
    await fs.writeFile(path.join(modDir, 'index.mjs'), `
      export default {
        getClientConfig() { return { hi: true }; },
        routes: [{ method: 'GET', path: '/status', auth: 'none', handler: () => ({ status: 200, body: { ok: true } }) }],
      };
    `);
    await fs.writeFile(path.join(modDir, 'client.js'), 'export const loaded = true;\n');

    const events = [];
    const testBuiltin = {
      id: 'hook-probe',
      name: 'Hook Probe',
      version: '1.0.0',
      defaultEnabled: true,
      extendSessionState(session, state) {
        return { probeTag: session.username };
      },
      beforeAction({ action, operation }) {
        events.push(`before:${action}:${operation}`);
        if (action === 'friend' && operation === 'delete') {
          const err = new ProtocolError('BLOCKED_BY_MOD', 'Blocked by probe');
          throw err;
        }
      },
      afterAction({ action, operation }) {
        events.push(`after:${action}:${operation}`);
      },
      onChatCommand({ command, args }) {
        if (command === 'greet') return { handled: true, reply: `Hi ${args}!` };
        return { handled: false };
      },
    };

    const host = new ModuleHost({
      modulesFile,
      modsDir,
      builtins: [testBuiltin],
      backgroundIntervalMs: 0,
    });
    await host.init();

    const sessions = new ClientSessions({
      serverConfigFile: path.join(dir, 'server-config.properties'),
      moduleHost: host,
      loginFn: async () => ({ ok: true, status: 'ok' }),
      discoverChannelsFn: async () => ({ channels: [] }),
    });
    const server = await createApp({
      serverConfigFile: path.join(dir, 'server-config.properties'),
      ratesFile: path.join(dir, 'rates.json'),
      modulesFile,
      modsDir,
      moduleHost: host,
      sessions,
      originPolicy: createOriginPolicy({ publicPlay: false }),
    });

    try {
      const base = await listen(server);
      const login = await sessions.login('alice', 'secret');
      assert.equal(login.state.probeTag, 'alice');

      // Attach minimal fake game connection to test chat command & beforeAction/afterAction
      const live = sessions.sessions.get(login.token);
      live.game = {
        connected: true,
        messages: [],
        sector: null,
        emit() {},
        snapshot() { return { connected: true, messages: this.messages }; },
        async refreshFriends() {},
        async deleteFriend() {},
      };

      const chatState = await sessions.chat(login.token, '/greet world');
      assert.equal(chatState.game.messages.at(-1).text, 'Hi world!');
      assert.ok(events.includes('before:chat:lobby'));

      await sessions.friendOperation(login.token, 'list');
      assert.ok(events.includes('before:friend:list'));
      assert.ok(events.includes('after:friend:list'));

      await assert.rejects(() => sessions.friendOperation(login.token, 'delete', { name: 'bob' }), { code: 'BLOCKED_BY_MOD' });

      // External mod disabled -> 404
      assert.equal((await fetch(`${base}/api/mods/hello-ext/status`)).status, 404);
      assert.equal((await fetch(`${base}/api/mods/hello-ext/client.js`)).status, 404);

      // Enable via admin API
      const enableRes = await fetch(`${base}/api/admin/modules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Origin: base },
        body: JSON.stringify({ id: 'hello-ext', enabled: true }),
      });
      assert.equal(enableRes.status, 200);

      const statusRes = await fetch(`${base}/api/mods/hello-ext/status`);
      assert.equal(statusRes.status, 200);
      assert.deepEqual(await statusRes.json(), { ok: true });

      const clientRes = await fetch(`${base}/api/mods/hello-ext/client.js`);
      assert.equal(clientRes.status, 200);
      assert.match(await clientRes.text(), /loaded = true/);

      const netCfg = await (await fetch(`${base}/api/net-config`)).json();
      assert.equal(netCfg.modules['hello-ext'].enabled, true);
      assert.equal(netCfg.modules['hello-ext'].clientScript, '/api/mods/hello-ext/client.js');
    } finally {
      server.close();
    }
  });
});

test('Tier 2 match mutator hooks fire cleanly inside ModuleHost and ServerMatchRoom', async () => {
  await withTempDir(async (dir) => {
    const calls = [];
    const mutator = {
      id: 'double-dmg',
      name: 'Double Damage Mutator',
      version: '1.0.0',
      defaultEnabled: false,
      onMatchCreate() { calls.push('create'); },
      onMatchTick(_ctx, dt) { calls.push(`tick:${dt}`); },
      modifyPlayerDamage({ damage }) { return damage * 2; },
      modifyEnemyDamage({ damage }) { return Math.floor(damage / 2); },
      modifyPvpDamage({ damage }) { return damage + 5; },
      onEnemyDefeat({ enemy }) { calls.push(`defeat:${enemy.id}`); },
      onDropPickup({ type }) { calls.push(`pickup:${type}`); },
      onMatchEnd({ outcome }) { calls.push(`end:${outcome}`); },
    };

    const host = new ModuleHost({
      modulesFile: path.join(dir, 'modules.json'),
      modsDir: path.join(dir, 'mods'),
      builtins: [mutator],
      backgroundIntervalMs: 0,
    });
    await host.init();
    assert.equal(host.hasMatchHooks(), false);
    assert.equal(host.runModifyPlayerDamage({ damage: 100 }), 100);

    await host.setModuleEnabled('double-dmg', true);
    assert.equal(host.hasMatchHooks(), true);
    assert.equal(host.runModifyPlayerDamage({ damage: 100 }), 200);
    assert.equal(host.runModifyEnemyDamage({ damage: 100 }), 50);
    assert.equal(host.runModifyPvpDamage({ damage: 40 }), 45);

    const room = new ServerMatchRoom({
      roomNumber: 1,
      run: 1,
      rule: 2,
      mapWireId: 1,
      moduleHost: host,
    });
    room.handleNpcDefeat({ id: 3, monster: 1 });
    room.settleAllConnections('clear');
    assert.deepEqual(calls, ['defeat:3', 'end:clear']);

    host.close();
  });
});
