export function isDebugSessionAuthorized(config, { isAdminAllowed = false, isGm = false } = {}) {
  if (!config) return false;
  if (config.allowAllPlayers) return true;
  if (isAdminAllowed) return true;
  if (config.allowGmAccounts && isGm) return true;
  return false;
}

export function clearSessionDebugCheats(sessions, matchAuthority, { predicate = null } = {}) {
  let resetCount = 0;
  const iterable = sessions?.sessions?.values?.();
  if (!iterable) return resetCount;
  for (const session of iterable) {
    if (predicate && !predicate(session)) continue;
    const hadActive = Boolean(session?.debugCheats?.infiniteHp || session?.debugCheats?.oneHitKill);
    if (hadActive) resetCount++;
    session.debugCheats = { infiniteHp: false, oneHitKill: false };
    matchAuthority?.setSessionDebugCheats?.(session, session.debugCheats);
  }
  return resetCount;
}

function forbiddenResponse() {
  return {
    status: 403,
    body: {
      error: 'Debug Mode requires localhost, admin token, or an authorized GM account',
      code: 'DEBUG_FORBIDDEN',
    },
  };
}

function featureDisabledResponse(label) {
  return {
    status: 403,
    body: {
      error: `${label} is disabled in the Debug Mode module settings.`,
      code: 'DEBUG_FEATURE_DISABLED',
    },
  };
}

export const debugModeModule = {
  id: 'debug-mode',
  name: 'Developer Debug Mode (F2)',
  version: '1.0.0',
  description: 'Enables the in-game F2 Developer Debug menu for level/Gigas/Coins adjustments, off-shop item granting, and Sector combat cheats (Infinite HP, 1-Hit Kill). Disabled by default for vanilla play.',
  defaultEnabled: false,
  adminActions: [
    {
      id: 'reset-cheats',
      label: 'Reset All Active Cheats',
      method: 'POST',
      path: '/api/mods/debug-mode/reset-cheats',
    },
  ],
  configSchema: {
    allowGmAccounts: {
      type: 'boolean',
      label: 'Allow Game Master (GM) accounts',
      default: true,
    },
    allowAllPlayers: {
      type: 'boolean',
      label: 'Allow all players (sandbox mode)',
      default: false,
    },
    allowStatAdjust: {
      type: 'boolean',
      label: 'Allow Level / Gigas / Coins adjustments',
      default: true,
    },
    allowCombatCheats: {
      type: 'boolean',
      label: 'Allow Sector combat cheats (Infinite HP & 1-Hit Kill)',
      default: true,
    },
    allowItemGrant: {
      type: 'boolean',
      label: 'Allow off-shop item granting',
      default: true,
    },
  },

  getClientConfig(config) {
    return {
      enabled: true,
      allowGmAccounts: Boolean(config.allowGmAccounts),
      allowAllPlayers: Boolean(config.allowAllPlayers),
      allowStatAdjust: Boolean(config.allowStatAdjust),
      allowCombatCheats: Boolean(config.allowCombatCheats),
      allowItemGrant: Boolean(config.allowItemGrant),
    };
  },

  extendSessionState(session, _state, config) {
    if (config.allowAllPlayers || (config.allowGmAccounts && session?.isGm)) {
      return { debugAllowed: true };
    }
    return null;
  },

  onDisable({ sessions, matchAuthority }) {
    clearSessionDebugCheats(sessions, matchAuthority);
  },

  onConfigUpdate({ config, sessions, matchAuthority }) {
    if (!config.allowCombatCheats) {
      clearSessionDebugCheats(sessions, matchAuthority);
    } else if (!config.allowAllPlayers && !config.allowGmAccounts) {
      clearSessionDebugCheats(sessions, matchAuthority);
    } else if (!config.allowAllPlayers) {
      clearSessionDebugCheats(sessions, matchAuthority, { predicate: (s) => !s.isGm });
    }
  },

  routes: [
    {
      method: 'POST',
      path: '/adjust',
      auth: 'session',
      async handler({ body, token, session, config, sessions, isAdminAllowed }) {
        const isGm = Boolean(session?.isGm);
        if (!isDebugSessionAuthorized(config, { isAdminAllowed, isGm })) {
          return forbiddenResponse();
        }
        if (!config.allowStatAdjust) {
          return featureDisabledResponse('Level / Gigas / Coins adjustment');
        }
        const state = await sessions.debugAdjust(token, body);
        return {
          status: 200,
          body: { ...state, isAdmin: Boolean(isAdminAllowed || isGm), debugAllowed: true },
        };
      },
    },
    {
      method: 'POST',
      path: '/grant-item',
      auth: 'session',
      async handler({ body, token, session, config, sessions, isAdminAllowed }) {
        const isGm = Boolean(session?.isGm);
        if (!isDebugSessionAuthorized(config, { isAdminAllowed, isGm })) {
          return forbiddenResponse();
        }
        if (!config.allowItemGrant) {
          return featureDisabledResponse('Off-shop item granting');
        }
        const state = await sessions.debugGrantItem(token, body);
        return {
          status: 200,
          body: { ...state, isAdmin: Boolean(isAdminAllowed || isGm), debugAllowed: true },
        };
      },
    },
    {
      method: 'POST',
      path: '/cheats',
      auth: 'session',
      async handler({ body, token, session, config, sessions, isAdminAllowed }) {
        const isGm = Boolean(session?.isGm);
        if (!isDebugSessionAuthorized(config, { isAdminAllowed, isGm })) {
          return forbiddenResponse();
        }
        if (!config.allowCombatCheats) {
          return featureDisabledResponse('Sector combat cheats');
        }
        const state = sessions.setDebugCheats(token, body);
        return {
          status: 200,
          body: { ...state, isAdmin: Boolean(isAdminAllowed || isGm), debugAllowed: true },
        };
      },
    },
    {
      method: 'POST',
      path: '/reset-cheats',
      auth: 'admin',
      async handler({ sessions, matchAuthority }) {
        const resetCount = clearSessionDebugCheats(sessions, matchAuthority);
        return { status: 200, body: { resetCount } };
      },
    },
  ],
};
