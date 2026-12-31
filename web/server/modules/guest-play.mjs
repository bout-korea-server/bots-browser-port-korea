import { ProtocolError } from '../legacy-protocol.mjs';
import { AccountError, validateRegistrationInput } from '../account-admin.mjs';
import { readServerConfig, SERVER_CONFIG_DEFAULTS } from '../server-config.mjs';
import { containsProfanity, loadEffectiveSlangs, NATIVE_PROFANITY_ERROR } from '../profanity-filter.mjs';

const SWEEP_INTERVAL_MS = 15 * 60 * 1000;
let lastSweepAt = 0;

function guestDenied(feature, label) {
  const err = new ProtocolError(
    'GUEST_RESTRICTED',
    `${label} requires a full account. Save your account to unlock it while keeping your bot and progress!`,
  );
  err.meta = { feature, moduleId: 'guest-play' };
  return err;
}

function guestLocksFromConfig(config) {
  return {
    trade: Boolean(config.lockTrade),
    gifts: Boolean(config.lockGifts),
    memos: Boolean(config.lockMemos),
    guilds: Boolean(config.lockGuilds),
    coinShop: Boolean(config.lockCoinShop),
  };
}

export const guestPlayModule = {
  id: 'guest-play',
  name: 'Guest Play & Account Upgrade',
  version: '1.0.0',
  description: 'Allows visitors to play immediately with a temporary guest account, configurable economy/social locks, automatic cleanup, and zero-loss upgrade to a permanent account.',
  defaultEnabled: false,
  adminActions: [
    {
      id: 'purge',
      label: 'Purge Expired Guests',
      method: 'POST',
      path: '/api/mods/guest-play/purge',
    },
  ],
  configSchema: {
    maxConcurrentGuests: {
      type: 'integer',
      label: 'Max concurrent guests',
      description: 'Maximum number of simultaneous active guest sessions allowed.',
      min: 1,
      max: 500,
      default: 50,
    },
    guestTtlHours: {
      type: 'integer',
      label: 'Guest expiration (hours)',
      description: 'Inactive guest accounts older than this are eligible for cleanup.',
      min: 1,
      max: 168,
      default: 24,
    },
    guestStartingCoins: {
      type: 'integer',
      label: 'Guest starting Coins',
      description: 'Coins granted to newly created guest accounts (usually 0).',
      min: 0,
      max: 100000,
      default: 0,
    },
    grantRegistrationCoinsOnUpgrade: {
      type: 'boolean',
      label: 'Grant default registration Coins on upgrade',
      description: 'Awards serverConfig.defaultStartingCoins when a guest saves a full account.',
      default: true,
    },
    allowUpgradeWhenRegistrationClosed: {
      type: 'boolean',
      label: 'Allow upgrades when registration is closed',
      description: 'Lets existing guests claim accounts even if /register is disabled.',
      default: false,
    },
    lockTrade: {
      type: 'boolean',
      label: 'Lock Player Trading for guests',
      default: true,
    },
    lockGifts: {
      type: 'boolean',
      label: 'Lock Gifts for guests',
      default: true,
    },
    lockMemos: {
      type: 'boolean',
      label: 'Lock Memos for guests',
      default: true,
    },
    lockGuilds: {
      type: 'boolean',
      label: 'Lock Guild actions for guests',
      default: true,
    },
    lockCoinShop: {
      type: 'boolean',
      label: 'Lock Coin Shop & Stash expansion for guests',
      default: true,
    },
  },

  getClientConfig(config) {
    return {
      enabled: true,
      guestTtlHours: config.guestTtlHours,
      locks: guestLocksFromConfig(config),
    };
  },

  async onLogin({ session, username, accountAdmin }) {
    if (!session || session.isGuest === true) return;
    if (!accountAdmin?.getGuestStatus) return;
    try {
      const status = await accountAdmin.getGuestStatus(username);
      session.isGuest = Boolean(status?.isGuest);
      session.guestExpiresAt = Number(status?.guestExpiresAt) || 0;
    } catch {
      session.isGuest = Boolean(session.isGuest);
      session.guestExpiresAt = Number(session.guestExpiresAt) || 0;
    }
  },

  extendSessionState(session, state, config) {
    if (!session?.isGuest) {
      return { isGuest: false };
    }
    return {
      isGuest: true,
      guestExpiresAt: Number(session.guestExpiresAt) || 0,
      guestLocks: guestLocksFromConfig(config),
    };
  },

  beforeAction({ session, action, operation, config }) {
    if (!session?.isGuest) return;
    if (action === 'trade' && config.lockTrade) {
      throw guestDenied('trade', 'Player trading');
    }
    if (action === 'gift' && config.lockGifts) {
      throw guestDenied('gifts', 'Gifting');
    }
    if (action === 'memo' && config.lockMemos) {
      throw guestDenied('memos', 'Memos');
    }
    if (action === 'guild' && operation !== 'refresh' && config.lockGuilds) {
      throw guestDenied('guilds', 'Guild actions');
    }
    if (action === 'inventory' && (operation === 'buy-coin' || operation === 'stash-buy') && config.lockCoinShop) {
      throw guestDenied('coinShop', 'Coin Shop purchases');
    }
  },

  async onBackgroundTick({ accountAdmin, sessions }) {
    const now = Date.now();
    if (now - lastSweepAt < SWEEP_INTERVAL_MS) return;
    lastSweepAt = now;
    if (!accountAdmin?.purgeExpiredGuestAccounts) return;
    const activeUsernames = (sessions?.listLiveSessions?.() ?? []).map((s) => s.username);
    await accountAdmin.purgeExpiredGuestAccounts({ now, activeUsernames });
  },

  routes: [
    {
      method: 'POST',
      path: '/start',
      auth: 'none',
      rateLimit: 'guestStart',
      async handler({ config, sessions, accountAdmin, serverConfigFile, isAdminAllowed }) {
        const cfg = await readServerConfig(serverConfigFile).catch(() => ({ ...SERVER_CONFIG_DEFAULTS }));
        if (cfg.maintenanceMode) {
          return {
            status: 403,
            body: {
              error: cfg.maintenanceMessage || SERVER_CONFIG_DEFAULTS.maintenanceMessage,
              code: 'MAINTENANCE',
            },
          };
        }
        const activeGuests = (sessions.listLiveSessions?.() ?? []).filter((s) => s.isGuest).length;
        if (activeGuests >= config.maxConcurrentGuests) {
          return {
            status: 429,
            body: {
              error: 'Guest capacity reached. Please create a free account or try again shortly.',
              code: 'GUEST_CAPACITY_REACHED',
            },
          };
        }
        const created = await accountAdmin.createGuestAccount({
          ttlMs: config.guestTtlHours * 3600_000,
          startingCoins: config.guestStartingCoins,
        });
        let result;
        try {
          result = await sessions.login(created.username, created.password);
        } catch (err) {
          await accountAdmin.deleteAccount?.(created.username).catch(() => {});
          throw err;
        }
        if (!result?.login?.ok || !result?.token) {
          await accountAdmin.deleteAccount?.(created.username).catch(() => {});
          return {
            status: 502,
            body: {
              error: 'Could not start guest session. Please try again.',
              code: 'GUEST_LOGIN_FAILED',
            },
          };
        }
        const liveSession = sessions.sessions?.get?.(result.token);
        if (liveSession) {
          liveSession.isGuest = true;
          liveSession.guestExpiresAt = created.guestExpiresAt;
        }
        const isAdmin = Boolean(isAdminAllowed || liveSession?.isGm);
        const state = { ...sessions.state(result.token), isAdmin };
        return {
          status: 200,
          setSessionCookie: result.token,
          body: {
            token: result.token,
            login: result.login,
            state,
          },
        };
      },
    },
    {
      method: 'POST',
      path: '/upgrade',
      auth: 'session',
      rateLimit: 'register',
      async handler({ body, token, session, config, sessions, accountAdmin, serverConfigFile, isAdminAllowed }) {
        if (!session?.isGuest) {
          throw new AccountError('NOT_A_GUEST', 'This account is already a permanent account.', 400);
        }
        const cfg = await readServerConfig(serverConfigFile).catch(() => ({ ...SERVER_CONFIG_DEFAULTS }));
        if (!cfg.registrationEnabled && !config.allowUpgradeWhenRegistrationClosed) {
          return {
            status: 403,
            body: {
              error: 'Account registration is currently disabled by the server administrator.',
              code: 'REGISTRATION_DISABLED',
            },
          };
        }
        if (session.game?.sector) {
          return {
            status: 409,
            body: {
              error: 'Finish or exit your active match before saving your account.',
              code: 'UPGRADE_BUSY',
            },
          };
        }
        if (session.game?.room) {
          return {
            status: 409,
            body: {
              error: 'Leave your current room before saving your account.',
              code: 'UPGRADE_BUSY',
            },
          };
        }
        if (session.game?.trade) {
          return {
            status: 409,
            body: {
              error: 'Finish or cancel your active trade before saving your account.',
              code: 'UPGRADE_BUSY',
            },
          };
        }
        if (session.pendingChannelOperation || session.game?.pendingInventoryOperation) {
          return {
            status: 409,
            body: {
              error: 'Please wait for the current operation to finish.',
              code: 'BUSY',
            },
          };
        }

        // Validate credentials and profanity BEFORE disconnecting channel.
        const cleaned = validateRegistrationInput(body);
        if (cfg.profanityFilterEnabled !== false) {
          const catalog = sessions.profanityOverridesFile
            ? loadEffectiveSlangs({ overridesFile: sessions.profanityOverridesFile })
            : loadEffectiveSlangs();
          if (containsProfanity(cleaned.username, catalog)) {
            throw new ProtocolError('PROFANITY_BLOCKED', NATIVE_PROFANITY_ERROR);
          }
        }

        const prevChannelSlot = session.channelSlot ?? null;
        const wasReady = Boolean(session.game?.ready);
        const prevLobbyMode = session.game?.lobbyMode ?? 1;
        const prevLobbyPage = session.game?.lobbyPage ?? 0;
        const hadCharacter = Boolean(session.game?.character);

        if (session.game) {
          await sessions.exitChannel(token);
        }

        const bonusCoins = config.grantRegistrationCoinsOnUpgrade ? (cfg.defaultStartingCoins ?? 0) : 0;
        let promoted;
        try {
          promoted = await accountAdmin.promoteGuestAccount(session.username, cleaned, { bonusCoins });
        } catch (error) {
          // Restore channel connection if promotion failed (e.g. duplicate username).
          if (prevChannelSlot !== null) {
            try {
              await sessions.channel(token, prevChannelSlot);
              if (hadCharacter && wasReady) {
                await sessions.lobby(token, prevLobbyMode, prevLobbyPage);
              }
            } catch {}
          }
          throw error;
        }

        session.username = promoted.username;
        session.isGuest = false;
        session.guestExpiresAt = 0;

        if (prevChannelSlot !== null) {
          await sessions.channel(token, prevChannelSlot);
          if (hadCharacter && wasReady) {
            await sessions.lobby(token, prevLobbyMode, prevLobbyPage);
          }
        }

        const isAdmin = Boolean(isAdminAllowed || session.isGm);
        return {
          status: 200,
          body: {
            upgraded: true,
            username: promoted.username,
            state: { ...sessions.state(token), isAdmin },
          },
        };
      },
    },
    {
      method: 'POST',
      path: '/purge',
      auth: 'admin',
      async handler({ accountAdmin, sessions }) {
        const activeUsernames = (sessions.listLiveSessions?.() ?? []).map((s) => s.username);
        const result = await accountAdmin.purgeExpiredGuestAccounts({ activeUsernames });
        return { status: 200, body: result };
      },
    },
  ],
};
