# External Drop-in Mods (`runtime/mods/`)

Place custom server modules in subdirectories under `runtime/mods/<mod-id>/`.

## Safety Model
- Manifests (`module.json`) are scanned without executing any code.
- Your `entry` script (e.g., `index.mjs`) is **only dynamically imported after a server admin explicitly enables the mod** in `config.html` → **Modules & Mods** (persisted in `runtime/state/modules.json`).
- Optional `clientEntry` scripts are served at `/api/mods/<mod-id>/client.js` strictly from within the mod's folder while the mod is enabled.

## Minimal Structure
```text
runtime/mods/my-mod/
  module.json
  index.mjs
  client.js   (optional)
```

### `module.json`
```json
{
  "id": "my-mod",
  "name": "My Custom Mod",
  "version": "1.0.0",
  "description": "Adds a custom chat command and 2x player damage.",
  "entry": "index.mjs",
  "clientEntry": "client.js",
  "configSchema": {
    "damageMultiplier": {
      "type": "number",
      "label": "Damage Multiplier",
      "min": 0.5,
      "max": 5,
      "step": 0.1,
      "default": 2
    }
  }
}
```

Supported `configSchema` field types: `boolean`, `integer`, `number`, `string`, `enum`.

### `index.mjs`
Export a default object implementing any subset of Tier 1 and Tier 2 hooks:

```js
export default {
  // Tier 1: Lifecycle & Gateway hooks
  async onEnable(ctx) {},
  async onDisable(ctx) {},
  async onConfigUpdate(ctx) {},
  async onLogin(ctx) {},
  onLogout(ctx) {},
  extendSessionState(session, state, config) { return null; },
  async beforeAction(ctx) {},
  async afterAction(ctx) {},
  async onChatCommand({ command, args, session, config }) {
    if (command === 'hello') return { handled: true, reply: 'Hello from my-mod!' };
    return { handled: false };
  },
  async onBackgroundTick(ctx) {},
  getClientConfig(config) { return { enabled: true }; },
  routes: [
    // Mounted at /api/mods/<id>/ping
    { method: 'GET', path: '/ping', auth: 'none', handler: () => ({ status: 200, body: { ok: true } }) }
  ],

  // Tier 2: 60 Hz Match Mutator hooks
  onMatchCreate(matchCtx) {},
  onMatchTick(matchCtx, dt) {},
  modifyPlayerDamage({ damage, config }) { return Math.round(damage * config.damageMultiplier); },
  modifyEnemyDamage({ damage }) { return damage; },
  modifyPvpDamage({ damage }) { return damage; },
  onEnemyDefeat(defeatCtx) {},
  onDropPickup(pickupCtx) {},
  onMatchEnd(endCtx) {},
};
```

### `client.js` (optional)
```js
export function init(api) {
  api.registerFooterButton({
    id: 'my-mod-btn',
    label: 'My Mod',
    onClick: () => api.openModal({ title: 'My Mod', message: 'Hello!' }),
  });
}
```
