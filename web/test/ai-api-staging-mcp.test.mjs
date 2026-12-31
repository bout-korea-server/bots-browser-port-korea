import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { createApp } from '../server.mjs';
import { createOriginPolicy } from '../server/origin-policy.mjs';
import { SERVER_CONFIG_DEFAULTS } from '../server/server-config.mjs';
import {
  diffServerProfiles,
  getAdminConfigSchema,
  validateProfileChannels,
} from '../server/server-profile.mjs';
import { createBotsAdminMcp } from '../mcp/bots-admin-mcp.mjs';

async function setupServer(t, { adminToken = 'secret-ai-token', publicPlay = false } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-phase1-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const files = {
    serverConfigFile: path.join(dir, 'server-config.properties'),
    ratesFile: path.join(dir, 'sector-rates.properties'),
    profanityOverridesFile: path.join(dir, 'profanity-overrides.json'),
    shopOverridesFile: path.join(dir, 'shop-overrides.properties'),
    monsterOverridesFile: path.join(dir, 'monster-overrides.json'),
    profileRollbackFile: path.join(dir, 'profile-rollback.json'),
    profileHistoryFile: path.join(dir, 'profile-history.json'),
    profileProposalsFile: path.join(dir, 'profile-proposals.json'),
    modulesFile: path.join(dir, 'modules.json'),
    modsDir: path.join(dir, 'mods'),
    noticeFile: path.join(dir, 'server-notice.txt'),
    eventPageFile: path.join(dir, 'events.html'),
    marketPageFile: path.join(dir, 'market.html'),
  };
  const channels = [{ id: 1, name: 'Open 1', minlevel: 1, maxlevel: 255, players: 0, status: 1 }];
  let nextChId = 2;
  const accountAdmin = {
    async listChannels() { return channels.map((c) => ({ ...c })); },
    async saveChannel(input) {
      if (input.id) {
        const idx = channels.findIndex((c) => c.id === input.id);
        if (idx >= 0) {
          channels[idx] = { ...channels[idx], name: input.name, minlevel: input.minlevel, maxlevel: input.maxlevel, status: input.status };
          return { ...channels[idx] };
        }
      }
      const created = { id: nextChId++, name: input.name, minlevel: input.minlevel, maxlevel: input.maxlevel, players: 0, status: input.status };
      channels.push(created);
      return { ...created };
    },
    async deleteChannel(id) {
      const idx = channels.findIndex((c) => c.id === id);
      if (idx >= 0) channels.splice(idx, 1);
      return { deleted: true, id };
    },
  };
  const originPolicy = createOriginPolicy({ publicPlay, adminToken, allowedHosts: ['127.0.0.1'] });
  const server = await createApp({ ...files, accountAdmin, originPolicy });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, files, adminToken, accountAdmin, channels };
}

test('headless X-Bots-Admin-Token bypasses missing Origin without weakening browser CSRF checks', async (t) => {
  const { origin, adminToken } = await setupServer(t);

  // Valid token with NO Origin header -> allowed
  const okRes = await fetch(origin + '/api/server-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Bots-Admin-Token': adminToken },
    body: JSON.stringify({ ...SERVER_CONFIG_DEFAULTS, eventExpMultiplier: 2.5 }),
  });
  assert.equal(okRes.status, 200);
  assert.equal((await okRes.json()).config.eventExpMultiplier, 2.5);

  // Missing token and NO Origin header -> rejected 403
  const noAuth = await fetch(origin + '/api/server-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(SERVER_CONFIG_DEFAULTS),
  });
  assert.equal(noAuth.status, 403);

  // Wrong token and NO Origin header -> rejected 403
  const badTok = await fetch(origin + '/api/server-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Bots-Admin-Token': 'wrong-token' },
    body: JSON.stringify(SERVER_CONFIG_DEFAULTS),
  });
  assert.equal(badTok.status, 403);

  // Cross-origin Origin header -> rejected 403 even WITH valid token
  const crossOrigin = await fetch(origin + '/api/server-config', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Bots-Admin-Token': adminToken, Origin: 'https://evil.test' },
    body: JSON.stringify(SERVER_CONFIG_DEFAULTS),
  });
  assert.equal(crossOrigin.status, 403);
});

test('getAdminConfigSchema exposes full bounds, cross-field rules, sectorRates fields, channels, and endpoints', () => {
  const schema = getAdminConfigSchema();
  assert.equal(schema.properties.serverConfig.properties.levelCap.minimum, 1);
  assert.equal(schema.properties.serverConfig.properties.levelCap.maximum, 125);
  assert.equal(schema.properties.serverConfig.properties.welcomeLine1.maxLength, 120);
  assert.ok(Array.isArray(schema.properties.serverConfig['x-crossFieldConstraints']));
  assert.ok(schema.properties.serverConfig['x-crossFieldConstraints'].length >= 5);

  const sr = schema.properties.sectorRates.properties;
  for (const key of ['dropPool', 'dropRules', 'mapRewards', 'battleDropWeights', 'baseDropWeights', 'expBase', 'gigasMultiplier', 'placeholders']) {
    assert.ok(Object.hasOwn(sr, key), `schema missing sectorRates.${key}`);
  }
  assert.ok(schema.properties.channels);
  for (const ep of ['proposals', 'approveProposal', 'rejectProposal', 'profileHistory', 'restoreProfileHistory', 'diffProfile', 'broadcastNotice', 'channels', 'accounts', 'eventPage', 'marketPage']) {
    assert.ok(Object.hasOwn(schema.endpoints, ep), `schema missing endpoint ${ep}`);
  }

  assert.throws(() => validateProfileChannels([]), RangeError);
  assert.throws(() => validateProfileChannels([{ name: 'Off', minlevel: 1, maxlevel: 10, status: 0 }]), RangeError);
  assert.equal(validateProfileChannels([{ name: 'Main', minlevel: 1, maxlevel: 125, status: 1 }]).length, 1);
});

test('diff, multi-version history restore, optional channels sync, and staging proposals workflow work end-to-end', async (t) => {
  const { origin, adminToken, channels } = await setupServer(t);
  const hdrs = { 'Content-Type': 'application/json', 'X-Bots-Admin-Token': adminToken };

  const localDiff = diffServerProfiles(
    { serverConfig: { eventExpMultiplier: 1, levelCap: 125 } },
    { serverConfig: { eventExpMultiplier: 3, levelCap: 125 } },
  );
  assert.equal(localDiff.totalChanges, 1);
  assert.deepEqual(localDiff.changes[0], { path: 'serverConfig.eventExpMultiplier', before: 1, after: 3 });

  // Preview diff via HTTP without mutating live config
  const diffRes = await fetch(origin + '/api/admin/profile/diff', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ mode: 'merge', profile: { serverConfig: { eventExpMultiplier: 4, lobbyMarketButtonEnabled: false } } }),
  });
  assert.equal(diffRes.status, 200);
  const diffBody = await diffRes.json();
  assert.equal(diffBody.diff.totalChanges, 2);
  assert.equal((await (await fetch(origin + '/api/server-config')).json()).config.eventExpMultiplier, 1);

  // Apply profile #1 (with channels update) and profile #2 to populate history
  const p1 = await (await fetch(origin + '/api/admin/profile', {
    method: 'PUT',
    headers: hdrs,
    body: JSON.stringify({
      mode: 'merge',
      reason: 'Weekend test',
      profile: {
        name: 'Profile One',
        serverConfig: { eventExpMultiplier: 2 },
        channels: [
          { id: 1, name: 'Open 1', minlevel: 1, maxlevel: 255, status: 1 },
          { name: 'Event 2', minlevel: 10, maxlevel: 125, status: 1 },
        ],
      },
    }),
  })).json();
  assert.equal(p1.profile.serverConfig.eventExpMultiplier, 2);
  assert.equal(channels.length, 2);
  assert.equal(p1.history.length, 1);

  await fetch(origin + '/api/admin/profile', {
    method: 'PUT',
    headers: hdrs,
    body: JSON.stringify({ mode: 'merge', reason: 'Turbo test', profile: { name: 'Profile Two', serverConfig: { eventExpMultiplier: 5 } } }),
  });

  const hist = (await (await fetch(origin + '/api/admin/profile/history', { headers: { 'X-Bots-Admin-Token': adminToken } })).json()).history;
  assert.equal(hist.length, 2);

  // Restore oldest snapshot (initial 1x defaults + 1 channel)
  const restored = await (await fetch(origin + '/api/admin/profile/history/restore', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ snapshotId: hist[1].id }),
  })).json();
  assert.equal(restored.profile.serverConfig.eventExpMultiplier, 1);
  assert.equal(channels.length, 1);

  // Create a proposal (merge mode) -> does NOT mutate live state
  const created = await fetch(origin + '/api/admin/proposals', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({
      title: 'Double Weekend Proposal',
      rationale: 'Boost progression for weekend event',
      author: 'ai-director',
      mode: 'merge',
      profile: { serverConfig: { eventExpMultiplier: 2, eventGigasMultiplier: 2 } },
    }),
  });
  assert.equal(created.status, 201);
  const { proposal } = await created.json();
  assert.equal(proposal.status, 'pending');
  assert.equal(proposal.diff.totalChanges, 2);
  assert.equal((await (await fetch(origin + '/api/server-config')).json()).config.eventExpMultiplier, 1);

  // Reject a second proposal
  const { proposal: rejProp } = await (await fetch(origin + '/api/admin/proposals', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ title: 'Too Wild', mode: 'merge', profile: { serverConfig: { eventExpMultiplier: 16 } } }),
  })).json();
  const rejRes = await (await fetch(origin + '/api/admin/proposals/reject', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ id: rejProp.id, note: 'Too high' }),
  })).json();
  assert.equal(rejRes.proposal.status, 'rejected');

  // Approve first proposal -> applies live and records history
  const appRes = await (await fetch(origin + '/api/admin/proposals/approve', {
    method: 'POST',
    headers: hdrs,
    body: JSON.stringify({ id: proposal.id }),
  })).json();
  assert.equal(appRes.proposal.status, 'approved');
  assert.equal(appRes.profile.serverConfig.eventExpMultiplier, 2);
  assert.equal((await (await fetch(origin + '/api/server-config')).json()).config.eventGigasMultiplier, 2);
});

test('bots-admin-mcp stdio protocol handlers work end-to-end against live server', async (t) => {
  const { origin, adminToken } = await setupServer(t);
  const mcp = createBotsAdminMcp({ baseUrl: origin, adminToken });

  const init = await mcp.handleMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(init.result.serverInfo.name, 'bots-admin-mcp');

  assert.equal(await mcp.handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);

  const list = await mcp.handleMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  const names = list.result.tools.map((tool) => tool.name);
  assert.ok(names.includes('bots_get_schema'));
  assert.ok(names.includes('bots_propose_profile'));
  assert.ok(names.includes('bots_broadcast_notice'));

  const schemaCall = await mcp.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'bots_get_schema', arguments: {} } });
  assert.equal(schemaCall.result.isError, false);
  assert.equal(JSON.parse(schemaCall.result.content[0].text).schemaVersion, 1);

  const propCall = await mcp.handleMessage({
    jsonrpc: '2.0',
    id: 4,
    method: 'tools/call',
    params: {
      name: 'bots_propose_profile',
      arguments: { title: 'MCP 3x Event', author: 'mcp-agent', mode: 'merge', profile: { serverConfig: { eventExpMultiplier: 3 } } },
    },
  });
  assert.equal(propCall.result.isError, false);
  const propData = JSON.parse(propCall.result.content[0].text);
  assert.equal(propData.proposal.author, 'mcp-agent');
  assert.equal(propData.proposal.status, 'pending');

  const noticeCall = await mcp.handleMessage({
    jsonrpc: '2.0',
    id: 5,
    method: 'tools/call',
    params: { name: 'bots_broadcast_notice', arguments: { message: 'Hello from MCP!' } },
  });
  assert.equal(noticeCall.result.isError, false);
  assert.equal(JSON.parse(noticeCall.result.content[0].text).ok, true);

  // config.html contains Phase 1 UI elements
  const html = await (await fetch(origin + '/config.html')).text();
  for (const id of ['admin-token-input', 'profile-import-mode', 'profile-upload-btn', 'profile-diff-btn', 'proposals-panel', 'history-panel']) {
    assert.ok(html.includes(`id="${id}"`), `config.html missing #${id}`);
  }
});
