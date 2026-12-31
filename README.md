<p align="center">
  <img src="assets/bots-logo.png" alt="BOTS!!" width="338" />
</p>

<h1 align="center">BOTS Browser Port</h1>

A full-stack, browser-playable port of **BOTS** built with a **Three.js WebGL** client, a **Node.js** gateway and 60 Hz authoritative match server, **Java** Login and Channel servers, and **MariaDB** persistence.

The goal of this project is to recreate the original **BOTS** experience as it was in 2008—preserving its vanilla gameplay, mechanics, and feel while moving past the technical limitations of its time. It aims to play like the original, but at a smooth **60 FPS** with modern networking, improved server infrastructure, and the flexibility to host and play with others locally or online.

Run locally with one click, host on LAN or publicly behind a reverse proxy, tune balance live from the web control panel, automate ops via MCP, or load drop-in mods.

<p align="center">
  <img src="assets/shop.png" alt="BOTS Shop &amp; Inventory" width="800" />
</p>

---

## Table of Contents

- [What's Included](#whats-included)
- [Architecture](#architecture)
- [Prerequisites](#prerequisites)
- [Quick Start (Windows)](#quick-start-windows)
- [Quick Start (Linux / macOS / External DB)](#quick-start-linux--macos--external-db)
- [Public & LAN Hosting](#public--lan-hosting)
- [Controls & Gameplay](#controls--gameplay)
- [Server Control Panel (`config.html`)](#server-control-panel-confightml)
- [AI / MCP Admin Server](#ai--mcp-admin-server)
- [Modding & Extension System](#modding--extension-system)
- [Environment Variables](#environment-variables)
- [Database Backups & Maintenance](#database-backups--maintenance)
- [Project Structure](#project-structure)
- [Running Checks & Tests](#running-checks--tests)
- [Acknowledgments](#acknowledgments)
- [License & Disclaimer](#license--disclaimer)

---

## What's Included

### Gameplay Modes
- **Sector PvE (31 maps):** Multi-section progression, authored map bounds and elevation support, boss encounters, interactive objects/hazards/turrets, enemy navigation/jumping/ranged/combo AI, drops, mercenaries, field guns, and server-verified clears/results.
- **PvP Battle (9 maps):** Team and free-for-all arena combat with authoritative hit detection, ring-out/elimination, observer HUD, and match results.
- **Base Battle (8 maps):** Team-colored bases, base NPCs (`_teamr`/`_teamb` variants included), mercenaries, and objective settlement.

### Multiplayer & Netcode
- **60 Hz Authoritative Match Server (`web/server/match-room.mjs`):** Server-side physics and combat authority with client-side prediction, reconciliation, interpolation, and lag compensation.
- **WebRTC DataChannel + WebSocket Fallback:** Uses `node-datachannel` for low-latency UDP DataChannels and transparently falls back to WebSocket relay (`ws-relay.mjs`) when needed.
- **Lobby & Room Workflow:** Create/join rooms, passwords, map selection with previews, ready state, host transfer, room chat, team switching, and spectator/observer states.

### Progression, Economy & Social
- **Accounts & Registration:** Built-in `/register` page, PBKDF2 password hashing, per-IP rate limiting, and `HttpOnly`/`SameSite=Strict` session cookies.
- **Characters:** Create and manage bots across all three starter classes — **Patch**, **Surge**, and **Ram**.
- **Commerce & Gear:** Shop, Inventory, Stash, Equipment durability, full 3D gear attachments & live preview, **Combine** system, **Transformation** forms & alternate models, Active Skills, and Mercenaries.
- **Social Systems:** Global/room/sector chat, whispers, chat macros, Friends list, Block list, Guilds, Player-to-Player Trading, Gifts, Mail/Memos, Ranking, and live server `[Notice]` broadcasts.
- **Profanity Filter:** Loaded from `assets/game-data/script/slangs.bin` with live add/remove overrides in `config.html`.

### Visuals & Audio
- **Scalable 800×600 UI:** Rendered from UI layouts and atlases in `web/assets/ui/`, with transparent **WebP** negotiation (`web/assets/ui-webp/`).
- **3D Rendering & Streaming (`BM01`):** Three.js skeletal animation, particle/BON/EFF effect timelines, blob shadows, and on-demand **BM01** quantized binary mesh streaming with Brotli/Gzip, LRU caching, `ETag`/304, and persistent browser IndexedDB caching.
- **High & Low Texture Tiers:** Both High (`0/1`) and Low (`2/3`) texture quality variants are included in `assets/game-data/data/` for in-game graphics settings.
- **Compressed Audio:** All **332** BGM and SFX tracks are pre-transcoded to MP3 in `web/assets/audio/` (12 BGM + 320 SFX) with HTTP Range streaming, millibel gain curves, and 3D distance attenuation.

### Bundled Game Assets
- `assets/meshes/` — 3D mesh, motion, map, gear, effect, and catalogue JSON files.
- `assets/game-data/` — Referenced game textures (including `_teamr`/`_teamb` and low-quality `2/3` variants) plus metadata tables (`item.bin`, `map_planet.bin`, `slangs.bin`, `sound.sct`, `sound.txt`).
- `web/assets/` — UI PNG/JPG/WebP images, manifests/catalogs, and 332 MP3 audio tracks.

---

## Architecture

```mermaid
flowchart LR
    Browser["Browser Client\n(Three.js + 800x600 UI)"]
    Gateway["Node.js Gateway\n:4173 HTTP / WS / WebRTC"]
    Login["Java Login Server\nTCP :11000 / UDP :11010"]
    Channel["Java Channel Server\nTCP :11002 / GW :11003 / UDP :11011"]
    DB["MariaDB\nTCP :13306"]

    Browser <-->|"HTTP / BM01 / MP3 / WebP"| Gateway
    Browser <-->|"WebRTC DataChannel or WS"| Gateway
    Gateway <-->|"Binary Protocol"| Login
    Gateway <-->|"Authenticated Gateway"| Channel
    Login <--> DB
    Channel <--> DB
    Gateway <-->|"Admin / Register / Mods"| DB
```

- The Java servers (`server/dev-login` and `server/dev-channel`) are never modified in place. On startup, `runtime/server-stack.py` stages a copy into `runtime/state/build-*`, applies `runtime/room_compat.py` compatibility transforms, compiles with `javac --release 8`, and runs all services on loopback (`127.0.0.1`).
- Persistent accounts, characters, inventory, guilds, and gifts live in `runtime/state/database` (or your external database when `BOTS_EXTERNAL_DB=1`).

---

## Prerequisites

- **Node.js** 20+ (tested on Node 24)
- **Java JDK** 8+ with `javac` (tested on OpenJDK 21)
- **Python** 3.10+
- **MariaDB** 10.11+ (or MySQL-compatible server):
  - On **Windows**, run the included checksum-verified portable downloader (`runtime/acquire-mariadb.ps1`) — no Windows service is installed.
  - On **Linux / macOS**, use an existing MariaDB/MySQL server with `BOTS_EXTERNAL_DB=1` (recommended).

---

## Quick Start (Windows)

1. **Download portable MariaDB (one-time):**
   ```powershell
   powershell -File runtime/acquire-mariadb.ps1
   ```
   Verifies the official MariaDB 10.11.15 SHA-256 checksum and extracts into `runtime/tools/mariadb/` (gitignored).

2. **Start the full stack:**
   Double-click **`Start BOTS.bat`**.
   On first run, it runs `npm --prefix web ci --ignore-scripts`, initializes a clean database from `server/install.sql`, compiles the staged Java servers, and prints:
   ```text
   BOTS local services ready. Login11000, game11002, database13306; loopback only.
   ```

3. **Open the game:**
   Go to **http://127.0.0.1:4173/**.
   - Local default test account: **`test` / `test`**
   - Register your own account at **http://127.0.0.1:4173/register**
   - Server Admin Control Panel: **http://127.0.0.1:4173/config.html**

4. **Stop all services gracefully:**
   Double-click **`Stop BOTS.bat`** (or press `Ctrl+C` in the supervising console).

---

## Quick Start (Linux / macOS / External DB)

Start an external MariaDB/MySQL server, import `server/install.sql`, and point the stack at it with `BOTS_EXTERNAL_DB=1`:

```bash
# 1. Install Node dependencies (three, mysql2, node-datachannel)
npm --prefix web ci --ignore-scripts

# 2. Import the database schema into your MariaDB/MySQL server
mysql -u root -p < server/install.sql

# 3. Point the stack at your database and launch
export BOTS_EXTERNAL_DB=1
export BOTS_DB_HOST=127.0.0.1
export BOTS_DB_PORT=3306
export BOTS_DB_USER=bots
export BOTS_DB_PASSWORD="your-password"
export BOTS_DB_NAME=bout_evolution
python3 runtime/server-stack.py --with-web

# Stop cleanly from another shell (or Ctrl+C):
python3 runtime/server-stack.py --stop
```

> Make sure the database user has privileges on `bout_evolution` (or your configured `BOTS_DB_NAME`), and note that `mysql` / `mariadb` CLI should be on `PATH` if you want automatic startup cleanup of stale `online` flags.

---

## Public & LAN Hosting

Use **`Start BOTS Public.bat`** (Windows) or pass **`--public`** to `server-stack.py`:

```bash
python3 runtime/server-stack.py --with-web --public
```

In Public Mode:
- `server-stack.py` automatically sets `BOTS_WEB_HOST=0.0.0.0`, `BOTS_PUBLIC_PLAY=1`, and `BOTS_TRUST_PROXY=1`. MariaDB and the Java servers stay strictly on `127.0.0.1`.
- The default `test / test` account is automatically disabled unless `BOTS_ALLOW_TEST_ACCOUNT=1` is set.
- Players register accounts via `/register`.
- Admin endpoints and `config.html` remain restricted to localhost unless a matching `X-Bots-Admin-Token` header (`BOTS_ADMIN_TOKEN`) is provided.
- For internet WebRTC play behind NAT, configure `BOTS_ICE_SERVERS` with your STUN/TURN servers and terminate TLS via a reverse proxy (Caddy, Nginx, Cloudflare Tunnel, etc.).

---

## Controls & Gameplay

| Input | Action |
|---|---|
| `Arrow Keys` | Move character |
| `Double-Tap + Hold Arrow` | Run (release plays stop/slide animation) |
| `C` | Jump |
| `V` | Attack / tap repeatedly for ground combo / air attack |
| `X` | Guard |
| `Esc` | Pause / exit menu |

In-game options, audio volume sliders, key bindings, texture quality (High/Low), and HUD layout controls are accessible through the UI menus.

---

## Server Control Panel (`config.html`)

Open **http://127.0.0.1:4173/config.html** while the server is running. Changes apply live without restarting the stack.

<details>
<summary>Show all 9 control panel tabs</summary>

| Tab | What It Controls |
|---|---|
| **Server & Access** | Welcome messages, registration toggles, profanity filter toggle & term overrides, live `[Notice]` broadcast, Events/Market page HTML |
| **Accounts & Moderation** | Search/create/ban/unban/delete accounts, GM privileges, coin grants, password resets, database backups |
| **Progression & Character** | Level caps, EXP multipliers, starting Gigas/Bot-stract, stat caps, class overrides (`Patch` / `Surge` / `Ram`) |
| **Economy, Shop & Guilds** | Shop item pricing/stock/availability overrides, guild creation rules, trade/gift settings |
| **Match & Combat** | Sector level gating, time limits, transform gauge multipliers, PvP/Base combat rules |
| **Sector Rates & Drops** | Drop rates, Gigas/EXP scaling, box probabilities, per-map multipliers |
| **Profiles, Overrides & AI** | Unified server tuning profile export/import, built-in presets, structured diffs, rollback history, monster overrides, proposal review queue |
| **Live Ops, Events & Telemetry** | Scheduled timed server event overlays with start/end notices, mass gifts, live gameplay/economy telemetry, Monte Carlo & headless 60 Hz combat simulators |
| **Modules & Mods** | Enable/disable built-in modules (**Guest Play**, **Developer Debug Mode (F2)**) and external drop-in mods under `runtime/mods/` |

</details>

---

## AI / MCP Admin Server

An MCP (Model Context Protocol) server is included at `web/mcp/bots-admin-mcp.mjs` for managing, simulating, and tuning a running server from MCP-compatible AI clients (set `BOTS_ADMIN_TOKEN` for remote instances).

- **Schema & Profiles:** `bots_get_schema`, `bots_get_profile`, `bots_diff_profile`, `bots_propose_profile`, `bots_list_proposals`, `bots_list_history`
- **Simulation:** `bots_simulate_balance`, `bots_simulate_economy`, `bots_simulate_combat`
- **Telemetry & Status:** `bots_get_telemetry`, `bots_get_live_status`
- **Live Ops & Comms:** `bots_broadcast_notice`, `bots_broadcast_memo`, `bots_broadcast_gift`, `bots_list_events`, `bots_schedule_event`

---

## Modding & Extension System

- Built-in modules live in `web/server/modules/` (disabled by default for vanilla play):
  - **Guest Play** — optional guest entry workflow.
  - **Developer Debug Mode (F2)** — in-game F2 menu for level/Gigas/Coins adjustments, off-shop item granting, and Sector combat cheats (Infinite HP, 1-Hit Kill).
- External drop-in mods live in `runtime/mods/<mod-id>/` and are **only loaded after an admin explicitly enables them** in `config.html` → **Modules & Mods**.
- Supports **Tier 1** hooks (lifecycle, gateway routes, chat commands, session extensions) and **Tier 2** hooks (60 Hz match mutators for player/enemy/PvP damage, enemy defeat, drop pickup, match end), plus optional client UI scripts.
- See [`runtime/mods/README.md`](runtime/mods/README.md) for the complete authoring guide and manifest schema.

---

## Environment Variables

<details>
<summary>Show environment variable reference</summary>

| Variable | Default | Purpose |
|---|---|---|
| `BOTS_WEB_HOST` | `127.0.0.1` | HTTP/WS bind address (`0.0.0.0` in `--public` mode) |
| `BOTS_PUBLIC_PLAY` | `0` | Enable public-mode CORS, registration & security defaults |
| `BOTS_ADMIN_TOKEN` | *(unset)* | Required `X-Bots-Admin-Token` for remote admin / MCP API access |
| `BOTS_ALLOW_TEST_ACCOUNT` | `0` | Keep default `test/test` active in `--public` mode when set to `1` |
| `BOTS_ALLOWED_HOSTS` | *(unset)* | Comma-separated Host/Origin allowlist behind a reverse proxy |
| `BOTS_TRUST_PROXY` | `0` | Trust `X-Forwarded-For` / `X-Forwarded-Proto` headers (`1` automatically in `--public` mode) |
| `BOTS_ICE_SERVERS` | *(unset)* | JSON array or URL string of STUN/TURN servers for WebRTC |
| `BOTS_ASSET_BASE_URL` | *(unset)* | Optional CDN base URL prefix for static game assets |
| `BOTS_EXTERNAL_DB` | `0` | Set to `1` to connect to an external MariaDB/MySQL instance |
| `BOTS_DB_HOST` / `BOTS_DB_PORT` | `127.0.0.1` / `13306` | Database host and port |
| `BOTS_DB_USER` / `BOTS_DB_PASSWORD` | `root` / *(empty)* | Database credentials |
| `BOTS_DB_NAME` | `bout_evolution` | Database schema name |
| `BOTS_MARIADB_DIR` | *(auto)* | Override portable MariaDB directory |
| `BOTS_MESHES_DIR` | `assets/meshes` | Override extracted mesh JSON directory |
| `BOTS_GAME_DATA_DIR` | `assets/game-data` | Override runtime texture/script directory |
| `BOTS_DISABLE_WEBRTC` | `0` | Force WebSocket-only multiplayer transport when set to `1` |

</details>

---

## Database Backups & Maintenance

- **Check service status:** `python runtime/server-stack.py --status`
- **Live logical SQL backup (while running):**
  ```bash
  python runtime/backup-database.py
  ```
  Writes a checksummed `--lock-all-tables` SQL dump under `runtime/state/backups/` (gitignored — contains account data).
- **Cold backup (while stopped):** Copy `runtime/state/database/` together with `runtime/state/database-identity.json`.
- **Reset local database:** Stop services, delete `runtime/state/database/` and `runtime/state/database-identity.json`, and start again to re-import `server/install.sql`.

---

## Project Structure

<details>
<summary>Show directory layout</summary>

```text
bots-browser-port/
├── .gitignore
├── .gitattributes
├── LICENSE
├── README.md
├── Start BOTS.bat                # Windows 1-click launcher (loopback)
├── Start BOTS Public.bat         # Windows 1-click launcher (LAN / public)
├── Stop BOTS.bat                 # Windows graceful shutdown
├── assets/
│   ├── meshes/                   # 3D mesh, motion, map, gear, and catalogue JSONs
│   └── game-data/
│       ├── data/                 # Referenced textures (High 0/1, Low 2/3, _teamr/_teamb)
│       ├── script/               # item.bin, map_planet.bin, slangs.bin, sound.sct
│       └── sound/                # sound.txt
├── runtime/
│   ├── server-stack.py           # Process supervisor (MariaDB + Login + Channel + Web)
│   ├── runtime_support.py        # Staging, hashing, port & MariaDB discovery helpers
│   ├── room_compat.py            # Java server compatibility transforms
│   ├── acquire-mariadb.ps1       # Portable MariaDB 10.11.15 SHA-256 downloader
│   ├── backup-database.py        # Live logical SQL backup script
│   ├── start-server.bat / stop-server.bat
│   └── mods/README.md            # External drop-in mod authoring guide
├── server/                       # Java Login & Channel sources + install.sql
│   ├── install.sql
│   ├── dev-login/
│   └── dev-channel/
└── web/                          # Node.js gateway + Three.js browser client
    ├── package.json / package-lock.json
    ├── server.mjs                # HTTP/WS/WebRTC/BM01/WebP/audio gateway
    ├── client.html / register.html / config.html
    ├── start-web.bat
    ├── assets/
    │   ├── audio/                # 332 MP3 tracks (12 BGM + 320 SFX)
    │   ├── ui/                   # UI images + JSON manifests/catalogs
    │   └── ui-webp/              # WebP UI copies for fast delivery
    ├── mcp/bots-admin-mcp.mjs    # MCP server for live ops & simulation
    ├── scripts/check-syntax.mjs
    ├── server/                   # Backend gateway, match server, admin & module system
    ├── src/                      # Browser client modules
    └── test/                     # Node unit tests & fixtures
```

</details>

---

## Running Checks & Tests

```bash
# Syntax check across all client & server modules
npm --prefix web run check

# Full Node unit test suite
npm --prefix web test

# Python supervisor syntax check
python3 -m py_compile runtime/server-stack.py runtime/runtime_support.py runtime/room_compat.py runtime/backup-database.py
```

> A small number of asset cross-check tests skip automatically when optional source files are absent.

---

## Acknowledgments

This port was made possible thanks to [segfaultincoming/bots-acclaim-clients](https://github.com/segfaultincoming/bots-acclaim-clients) for preserving the original 2008 BOTS client (`game-client-2008.zip`).

---

## License & Disclaimer

- **Original Port Code — GNU Affero General Public License v3.0 ([`LICENSE`](LICENSE)):**
  The original source code written for this port (`web/src/`, `web/server/`, `web/mcp/`, `web/scripts/`, `web/*.html`, `web/server.mjs`, `runtime/`, and root launcher scripts) is licensed under **AGPL-3.0**. Under Section 13 (remote network interaction), if you modify this software and run it as a server for players over a network, you must make the complete corresponding source code of your modified version available to those users under AGPL-3.0.
- **Third-Party Components:**
  Upstream Java Login/Channel server sources (`server/dev-login/`, `server/dev-channel/`) and third-party dependencies — including `three`, `mysql2`, `node-datachannel`, `mysql-connector-java` (GPLv2), and portable MariaDB (GPLv2, when bundled in release archives) — retain their own respective licenses.
- **Original Game Assets:**
  This license covers **only** the port's original code and does not grant rights to original **BOTS** game assets (`assets/meshes/`, `assets/game-data/`, `web/assets/ui/`, `web/assets/ui-webp/`, `web/assets/audio/`). All original game art, models, UI, audio, and trademarks remain the property of their respective copyright holders. This is an independent, non-commercial fan/preservation project.
