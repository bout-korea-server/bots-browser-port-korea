import readline from 'node:readline';
import { pathToFileURL } from 'node:url';

const PROTOCOL_VERSION = '2024-11-05';

export const MCP_TOOLS = Object.freeze([
  {
    name: 'bots_get_schema',
    description: 'Fetch the Draft 2020-12 JSON Schema, bounds, catalog counts, and endpoint list for BOTS server tuning.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'bots_get_profile',
    description: 'Fetch the current live unified server profile, built-in presets, and rollback status.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'bots_diff_profile',
    description: 'Compute a structured diff and balance comparison between the live server profile and a candidate profile without applying it.',
    inputSchema: {
      type: 'object',
      required: ['profile'],
      properties: {
        profile: { type: 'object', description: 'Full or partial unified server profile JSON.' },
        mode: { type: 'string', enum: ['merge', 'replace'], default: 'merge' },
      },
    },
  },
  {
    name: 'bots_simulate_balance',
    description: 'Run the balance dry-run simulator on a candidate profile (or the live profile if omitted).',
    inputSchema: {
      type: 'object',
      properties: {
        profile: { type: 'object', description: 'Optional candidate unified server profile JSON.' },
      },
    },
  },
  {
    name: 'bots_simulate_economy',
    description: 'Run a seeded Monte Carlo drop & economy simulation (EXP/hr, Gigas/hr, box rates, item drop distributions, target affordability).',
    inputSchema: {
      type: 'object',
      properties: {
        profile: { type: 'object', description: 'Optional candidate unified server profile JSON.' },
        options: { type: 'object', description: 'Simulation options (mapWireId, runs, partySize, characterLevel, botType, equippedLuck, clearRate, seed, targetItemIds).' },
      },
    },
  },
  {
    name: 'bots_simulate_combat',
    description: 'Run a real headless 60 Hz ServerMatchRoom combat simulation with scripted AI players to measure DPS, deaths, clear time, and boss TTK.',
    inputSchema: {
      type: 'object',
      properties: {
        profile: { type: 'object', description: 'Optional candidate unified server profile JSON.' },
        options: { type: 'object', description: 'Combat sim options (mapWireId, rule, skillPreset, maxSimSeconds, seed, players).' },
      },
    },
  },
  {
    name: 'bots_get_telemetry',
    description: 'Fetch live gameplay and economy telemetry (per-map clear rates, avg duration, deaths, Gigas flow, top shop items).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'bots_propose_profile',
    description: 'Stage a proposed server profile change with rationale, structured diff, and balance simulation for human approval in config.html.',
    inputSchema: {
      type: 'object',
      required: ['title', 'profile'],
      properties: {
        title: { type: 'string', maxLength: 120 },
        rationale: { type: 'string', maxLength: 1000 },
        author: { type: 'string', maxLength: 60, default: 'ai' },
        mode: { type: 'string', enum: ['merge', 'replace'], default: 'merge' },
        profile: { type: 'object' },
      },
    },
  },
  {
    name: 'bots_list_proposals',
    description: 'List pending and resolved AI/owner profile proposals.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'bots_list_history',
    description: 'List timestamped configuration rollback snapshots.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'bots_broadcast_notice',
    description: 'Broadcast a live [Notice] banner to connected players and native clients.',
    inputSchema: {
      type: 'object',
      required: ['message'],
      properties: {
        message: { type: 'string', minLength: 1, maxLength: 160 },
      },
    },
  },
  {
    name: 'bots_list_events',
    description: 'List scheduled timed server events and the currently active event.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'bots_schedule_event',
    description: 'Create or update a scheduled timed server event overlay with optional start/end notices.',
    inputSchema: {
      type: 'object',
      required: ['name', 'startAt', 'endAt'],
      properties: {
        id: { type: 'string' },
        name: { type: 'string', maxLength: 80 },
        enabled: { type: 'boolean', default: true },
        startAt: { type: 'string', description: 'ISO-8601 start timestamp.' },
        endAt: { type: 'string', description: 'ISO-8601 end timestamp.' },
        recurrence: { type: 'string', enum: ['none', 'weekly'], default: 'none' },
        startNotice: { type: 'string', maxLength: 160 },
        endNotice: { type: 'string', maxLength: 160 },
        overlay: { type: 'object', description: 'Partial server profile overlay merged while active.' },
      },
    },
  },
  {
    name: 'bots_broadcast_gift',
    description: 'Send a mass in-game gift (item, Gigas, and/or Bot-stract) to all, online, level-filtered, or named characters.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        sender: { type: 'string', default: 'GM' },
        title: { type: 'string', maxLength: 40 },
        itemId: { type: 'integer', minimum: 0 },
        itemDur: { type: 'integer', minimum: 0 },
        gigas: { type: 'integer', minimum: 0 },
        botstract: { type: 'integer', minimum: 0 },
        targetFilter: { description: '"all", "online", { minLevel, maxLevel }, or { characters: [...] }.' },
      },
    },
  },
  {
    name: 'bots_broadcast_memo',
    description: 'Send a mass in-game memo to all, online, level-filtered, or named characters.',
    inputSchema: {
      type: 'object',
      required: ['message'],
      properties: {
        sender: { type: 'string', default: 'GM' },
        message: { type: 'string', maxLength: 120 },
        targetFilter: { description: '"all", "online", { minLevel, maxLevel }, or { characters: [...] }.' },
      },
    },
  },
  {
    name: 'bots_get_live_status',
    description: 'Fetch live server runtime metrics, online player sessions, and active 60 Hz authoritative matches.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
]);

export function createBotsAdminMcp({
  baseUrl = process.env.BOTS_ADMIN_URL || 'http://127.0.0.1:4173',
  adminToken = process.env.BOTS_ADMIN_TOKEN || '',
  fetchImpl = fetch,
} = {}) {
  const cleanBase = String(baseUrl).replace(/\/+$/, '');
  const baseOrigin = new URL(cleanBase).origin;

  async function apiRequest(method, apiPath, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    if (adminToken) {
      headers['X-Bots-Admin-Token'] = adminToken;
    } else if (method !== 'GET') {
      headers.Origin = baseOrigin;
    }
    const res = await fetchImpl(cleanBase + apiPath, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let parsed;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }
    if (!res.ok) {
      throw new Error(parsed?.error || `HTTP ${res.status} on ${method} ${apiPath}`);
    }
    return parsed;
  }

  async function callTool(name, args = {}) {
    switch (name) {
      case 'bots_get_schema':
        return apiRequest('GET', '/api/admin/schema');
      case 'bots_get_profile':
        return apiRequest('GET', '/api/admin/profile');
      case 'bots_diff_profile':
        return apiRequest('POST', '/api/admin/profile/diff', {
          profile: args.profile,
          mode: args.mode ?? 'merge',
        });
      case 'bots_simulate_balance':
        return apiRequest('POST', '/api/admin/profile/simulate', args.profile ? { profile: args.profile } : {});
      case 'bots_simulate_economy':
        return apiRequest('POST', '/api/admin/profile/simulate-economy', {
          ...(args.profile ? { profile: args.profile } : {}),
          ...(args.options ? { options: args.options } : {}),
        });
      case 'bots_simulate_combat':
        return apiRequest('POST', '/api/admin/profile/simulate-combat', {
          ...(args.profile ? { profile: args.profile } : {}),
          ...(args.options ? { options: args.options } : {}),
        });
      case 'bots_get_telemetry':
        return apiRequest('GET', '/api/admin/telemetry');
      case 'bots_propose_profile':
        return apiRequest('POST', '/api/admin/proposals', {
          title: args.title,
          rationale: args.rationale ?? '',
          author: args.author ?? 'ai',
          mode: args.mode ?? 'merge',
          profile: args.profile,
        });
      case 'bots_list_proposals':
        return apiRequest('GET', '/api/admin/proposals');
      case 'bots_list_history':
        return apiRequest('GET', '/api/admin/profile/history');
      case 'bots_broadcast_notice':
        return apiRequest('POST', '/api/admin/notice', { message: args.message });
      case 'bots_list_events':
        return apiRequest('GET', '/api/admin/events');
      case 'bots_schedule_event':
        return apiRequest('POST', '/api/admin/events', args);
      case 'bots_broadcast_gift':
        return apiRequest('POST', '/api/admin/broadcast-gift', args);
      case 'bots_broadcast_memo':
        return apiRequest('POST', '/api/admin/broadcast-memo', args);
      case 'bots_get_live_status':
        return apiRequest('GET', '/api/admin/live');
      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  }

  async function handleMessage(msg) {
    if (!msg || typeof msg !== 'object') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    }
    const { id, method, params } = msg;
    const isNotification = id === undefined || id === null;
    if (method === 'notifications/initialized' || method === 'notifications/cancelled') {
      return null;
    }
    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: { name: 'bots-admin-mcp', version: '1.0.0' },
          },
        };
      }
      if (method === 'ping') {
        return { jsonrpc: '2.0', id, result: {} };
      }
      if (method === 'tools/list') {
        return { jsonrpc: '2.0', id, result: { tools: MCP_TOOLS } };
      }
      if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments ?? {};
        try {
          const data = await callTool(toolName, toolArgs);
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
              isError: false,
            },
          };
        } catch (err) {
          return {
            jsonrpc: '2.0',
            id,
            result: {
              content: [{ type: 'text', text: String(err?.message ?? err) }],
              isError: true,
            },
          };
        }
      }
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Method not found: ${method}` },
      };
    } catch (err) {
      if (isNotification) return null;
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: String(err?.message ?? err) },
      };
    }
  }

  return { handleMessage, callTool };
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  const mcp = createBotsAdminMcp();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n');
      return;
    }
    const response = await mcp.handleMessage(msg);
    if (response !== null) {
      process.stdout.write(JSON.stringify(response) + '\n');
    }
  });
}
