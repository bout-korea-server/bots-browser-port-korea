import {
  NET_MSG,
  decodeInputBatch,
  decodeNetPing,
  encodeNetPong,
  isModernNetFrame,
} from '../src/net-protocol.js';
import { ServerMatchRoom } from './match-room.mjs';
import { readServerConfig, SERVER_CONFIG_DEFAULTS } from './server-config.mjs';
import { readSectorRates, SECTOR_RATE_DEFAULTS, SECTOR_MAP_METADATA } from './sector-rates.mjs';
import { readMonsterOverrides, MONSTER_OVERRIDES_DEFAULTS } from './monster-overrides.mjs';
import { readClassOverrides, CLASS_OVERRIDES_DEFAULTS } from './class-overrides.mjs';
import { SECTOR_NET_SYS_STATE_REPLY, SECTOR_REVIVAL_EVENT } from './native-wire.mjs';

const MATCH_RECONNECT_GRACE_MS = 5000;

/**
 * Coordinates active 60 Hz ServerMatchRoom instances across connected sessions
 * and routes binary input/ping frames + ChannelServer room/sector events.
 */
export class MatchAuthorityManager {
  constructor({ sessions, relay = null, webrtcGateway = null, serverConfigFile, ratesFile, monsterOverridesFile, classOverridesFile, telemetry = null, moduleHost = null } = {}) {
    this.sessions = sessions;
    this.relay = relay;
    this.webrtcGateway = webrtcGateway;
    this.serverConfigFile = serverConfigFile ?? sessions?.serverConfigFile;
    this.ratesFile = ratesFile ?? sessions?.ratesFile;
    this.monsterOverridesFile = monsterOverridesFile ?? sessions?.monsterOverridesFile;
    this.classOverridesFile = classOverridesFile ?? sessions?.classOverridesFile;
    this.telemetry = telemetry ?? sessions?.telemetry ?? null;
    this.moduleHost = moduleHost ?? sessions?.moduleHost ?? null;
    this.rooms = new Map(); // roomNumber -> ServerMatchRoom
    this.pendingCreates = new Map(); // roomNumber -> { run, token, promise }
    this.pendingPeerDisconnects = new Map(); // ServerMatchRoom -> Map<slot, pending disconnect>
    this.roomGameListeners = new Map(); // ServerMatchRoom -> Map<GameConnection, { onFrame, onClosed }>
    this.lastPingAtByPeer = new WeakMap(); // peer -> ms
    this.createSeq = 0;
    this.closed = false;
  }

  setRelay(relay) {
    this.relay = relay;
  }

  setWebRtcGateway(gateway) {
    this.webrtcGateway = gateway;
  }

  getRoom(roomNumber) {
    return this.rooms.get(roomNumber) ?? null;
  }

  listActiveMatches() {
    const out = [];
    for (const [roomNumber, room] of this.rooms.entries()) {
      const enemies = (room.combat?.enemies ?? []).filter(e => e.id < 128);
      out.push({
        roomNumber,
        run: room.run,
        rule: room.rule,
        mapWireId: room.mapWireId,
        mapName: SECTOR_MAP_METADATA.get(room.mapWireId)?.name ?? `Map ${room.mapWireId}`,
        phase: room.phase ?? (room.ended ? 'ended' : 'playing'),
        elapsedSec: Number((room.elapsedSec ?? 0).toFixed(1)),
        matchRemainingMs: Math.max(0, Math.round(room.matchRemainingMs ?? 0)),
        players: [...(room.players?.values?.() ?? [])].map((p) => ({
          slot: p.slot,
          name: p.name ?? '',
          hp: Math.round(p.hp ?? 0),
          maxHp: Math.round(p.maxHp ?? 0),
          dead: Boolean(p.dead),
          disconnected: Boolean(p.disconnected),
          kills: p.kills ?? 0,
        })),
        enemiesAlive: enemies.filter(e => !e.dead && (e.hp ?? 0) > 0).length,
        enemiesTotal: enemies.length,
      });
    }
    return out;
  }

  forceCloseRoom(roomNumber, reason = 'Match closed by server administrator.') {
    const active = this.rooms.get(roomNumber);
    if (!active) {
      return { closed: false, roomNumber, affectedPlayers: [] };
    }
    const noticeMsg = String(reason ?? '').trim() || 'Match closed by server administrator.';
    const affectedPlayers = [];
    for (const session of this.sessions?.sessions?.values?.() ?? []) {
      const g = session?.game;
      if (g?.room?.number === roomNumber) {
        affectedPlayers.push({
          username: session.username,
          characterName: g.character?.name ?? '',
        });
        g.room = null;
        g.sector = null;
        g.lastRoomEvent = { type: 'admin-closed', message: noticeMsg, at: Date.now() };
        if (Array.isArray(g.messages)) {
          g.messages.push({ color: 2, text: `[Notice] ${noticeMsg}` });
          if (g.messages.length > 80) g.messages.shift();
        }
        g.emit?.('frame', { commandId: 0x271a, payload: Buffer.alloc(0) });
      }
    }
    this.stopRoom(roomNumber, active);
    return { closed: true, roomNumber, affectedPlayers };
  }

  isPeerInAuthoritativeMatch(peer) {
    if (this.closed) return false;
    const roomNum = peer?.game?.room?.number;
    if (!Number.isInteger(roomNum)) return false;
    const run = peer.game?.sector?.run;
    const active = this.rooms.get(roomNum);
    return Boolean(active && !active.ended && active.run === run);
  }

  isPeerInAuthoritativeOrPendingMatch(peer) {
    if (this.closed) return false;
    const roomNum = peer?.game?.room?.number;
    if (!Number.isInteger(roomNum)) return false;
    const run = peer.game?.sector?.run;
    const pending = this.pendingCreates.get(roomNum);
    if (pending && pending.run === run) return true;
    const active = this.rooms.get(roomNum);
    return Boolean(active && !active.ended && active.run === run);
  }

  findSessionInRoom(roomNumber, run, slot) {
    for (const session of this.sessions?.sessions?.values?.() ?? []) {
      const g = session?.game;
      if (g?.room?.number === roomNumber && g.sector?.run === run && g.room.ownSlot === slot) {
        return session;
      }
    }
    return null;
  }

  findGameConnectionInRoom(roomNumber, run, slot) {
    return this.findSessionInRoom(roomNumber, run, slot)?.game ?? null;
  }

  attachRoomGameListeners(roomNumber, active, game, { includeClosed = true } = {}) {
    if (!active || !game || typeof game.on !== 'function' || typeof game.once !== 'function') return;
    let tracked = this.roomGameListeners.get(active);
    if (!tracked) {
      tracked = new Map();
      this.roomGameListeners.set(active, tracked);
    }
    const existing = tracked.get(game);
    if (existing) {
      if (includeClosed && !existing.hasClosed) {
        game.once('closed', existing.onClosed);
        existing.hasClosed = true;
      }
      return;
    }
    const onFrame = frame => {
      const hasRelayPeer = [...(this.relay?.peers ?? [])].some(peer => peer.game === game);
      if (!hasRelayPeer) {
        this.onGameFrame(game, frame.commandId, frame.payload);
      }
    };
    const onClosed = () => {
      if (this.rooms.get(roomNumber) !== active) return;
      const slot = game.room?.number === roomNumber ? game.room.ownSlot : game.lastRoomLeave?.slot;
      if (Number.isInteger(slot)) {
        this.clearPendingPeerDisconnect(active, slot);
        active.handlePeerDisconnect(slot);
      }
      this.stopRoomIfEmpty(roomNumber, active);
    };
    const entry = { onFrame, onClosed, hasClosed: Boolean(includeClosed) };
    tracked.set(game, entry);
    game.on('frame', onFrame);
    if (includeClosed) {
      game.once('closed', onClosed);
    }
  }

  detachRoomGameListenerForGame(active, game) {
    const tracked = this.roomGameListeners.get(active);
    const entry = tracked?.get(game);
    if (!entry) return;
    game.off?.('frame', entry.onFrame);
    if (entry.hasClosed) game.off?.('closed', entry.onClosed);
    tracked.delete(game);
    if (!tracked.size) this.roomGameListeners.delete(active);
  }

  detachRoomGameListeners(active) {
    const tracked = this.roomGameListeners.get(active);
    if (!tracked) return;
    for (const [game, entry] of tracked) {
      game.off?.('frame', entry.onFrame);
      if (entry.hasClosed) game.off?.('closed', entry.onClosed);
    }
    this.roomGameListeners.delete(active);
  }

  hasActiveChannelRun(roomNumber, active) {
    const isInActiveRun = g => Boolean(
      g?.connected &&
      g.room?.number === roomNumber &&
      g.sector?.run === active.run &&
      ['playing', 'dying', 'spectating'].includes(g.sector?.phase)
    );
    for (const game of this.roomGameListeners.get(active)?.keys?.() ?? []) {
      if (isInActiveRun(game)) return true;
    }
    for (const session of this.sessions?.sessions?.values?.() ?? []) {
      if (isInActiveRun(session?.game)) return true;
    }
    return false;
  }

  findPeersInRoom(roomNumber, run) {
    const out = [];
    for (const peer of this.relay?.peers ?? []) {
      if (peer.game?.room?.number === roomNumber && peer.game.sector?.run === run) {
        out.push(peer);
      }
    }
    return out;
  }

  clearPendingPeerDisconnect(active, slot) {
    const slots = this.pendingPeerDisconnects.get(active);
    const pending = slots?.get(slot);
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.game.off('closed', pending.disconnect);
    slots.delete(slot);
    if (!slots.size) this.pendingPeerDisconnects.delete(active);
  }

  stopRoom(roomNumber, active) {
    for (const slot of this.pendingPeerDisconnects.get(active)?.keys() ?? []) {
      this.clearPendingPeerDisconnect(active, slot);
    }
    this.detachRoomGameListeners(active);
    if (this.rooms.get(roomNumber) === active) {
      this.rooms.delete(roomNumber);
    }
    active.stop();
  }

  stopRoomIfEmpty(roomNumber, active, { force = false } = {}) {
    if (!force && this.pendingPeerDisconnects.has(active)) return;
    if (!force && this.findPeersInRoom(roomNumber, active.run).length) return;
    if (!force && !active.ended && !active.settledEnded && this.hasActiveChannelRun(roomNumber, active)) {
      return;
    }
    this.stopRoom(roomNumber, active);
  }

  sendFastToSlot(roomNumber, run, slot, bytes) {
    let sent = false;
    for (const peer of this.findPeersInRoom(roomNumber, run)) {
      if (peer.game?.room?.ownSlot !== slot) continue;
      if (this.webrtcGateway) {
        if (this.webrtcGateway.sendFast(peer, bytes)) sent = true;
      } else if (this.relay?.sendBinary?.(peer, bytes)) {
        sent = true;
      }
    }
    return sent;
  }

  sendReliableToRoom(roomNumber, run, bytes) {
    for (const peer of this.findPeersInRoom(roomNumber, run)) {
      if (this.webrtcGateway) {
        this.webrtcGateway.sendReliable(peer, bytes);
      } else {
        this.relay?.sendBinary?.(peer, bytes);
      }
    }
  }

  async ensureMatchRoomForGame(game) {
    if (this.closed) return null;
    const room = game?.room;
    const sector = game?.sector;
    if (!room || !sector) return null;
    if ((room.players?.length ?? 0) < 1) return null;
    if (![0, 1, 2, 3].includes(sector.rule)) return null;

    const roomNumber = room.number;
    const run = sector.run;
    const existing = this.rooms.get(roomNumber);
    if (existing && !existing.ended && existing.run === run) {
      if (!this.findPeersInRoom(roomNumber, run).some(p => p.game === game)) {
        this.attachRoomGameListeners(roomNumber, existing, game);
      }
      return existing;
    }

    const pendingEntry = this.pendingCreates.get(roomNumber);
    if (pendingEntry && pendingEntry.run === run) {
      const pending = await pendingEntry.promise;
      if (!this.closed && pending && !pending.ended && pending.run === run &&
          this.rooms.get(roomNumber) === pending &&
          game?.connected && game.room?.number === roomNumber && game.sector?.run === run &&
          !this.findPeersInRoom(roomNumber, run).some(p => p.game === game)) {
        this.attachRoomGameListeners(roomNumber, pending, game);
      }
      return (!this.closed && pending && !pending.ended && this.rooms.get(roomNumber) === pending) ? pending : null;
    }

    if (existing) {
      this.stopRoom(roomNumber, existing);
    }

    const createToken = ++this.createSeq;
    const slotsSnapshot = room.players.map(player => ({ ...player }));
    const hostPlayer = slotsSnapshot.find(p => p.host) ?? slotsSnapshot[0];
    const createPromise = (async () => {
      const [serverConfig, sectorRates, monsterOverrides, classOverrides] = await Promise.all([
        readServerConfig(this.serverConfigFile).catch(() => ({ ...SERVER_CONFIG_DEFAULTS })),
        readSectorRates(this.ratesFile).catch(() => ({ ...SECTOR_RATE_DEFAULTS })),
        readMonsterOverrides(this.monsterOverridesFile).catch(() => ({ byMap: { ...MONSTER_OVERRIDES_DEFAULTS.byMap }, byEnemy: { ...MONSTER_OVERRIDES_DEFAULTS.byEnemy } })),
        readClassOverrides(this.classOverridesFile).catch(() => ({ ...CLASS_OVERRIDES_DEFAULTS })),
      ]);
      if (this.closed || this.pendingCreates.get(roomNumber)?.token !== createToken) {
        return null;
      }
      let telemetryRecorded = false;
      const matchRoom = new ServerMatchRoom({
        roomNumber,
        run,
        rule: sector.rule,
        mapWireId: sector.map,
        matchSeed: sector.seed ?? 0,
        playStartedAt: sector.playStartedAt,
        serverConfig,
        sectorRates,
        monsterOverrides,
        classOverrides,
        moduleHost: this.moduleHost,
        slots: slotsSnapshot,
        hostSlot: hostPlayer?.slot ?? 0,
        getGameConnection: slot => this.findGameConnectionInRoom(roomNumber, run, slot),
        getSlotDebugCheats: slot => {
          if (this.moduleHost && !this.moduleHost.isModuleEnabled?.('debug-mode')) return null;
          return this.findSessionInRoom(roomNumber, run, slot)?.debugCheats ?? null;
        },
        onSendSnapshot: (slot, bytes) => this.sendFastToSlot(roomNumber, run, slot, bytes),
        onSendEvents: bytes => this.sendReliableToRoom(roomNumber, run, bytes),
        onRoomEnded: (_endedRoomNum, info) => {
          // Keep the room simulating through the post-match WIN/LOSE celebration window
          // until 0x2f1f (results) / 0x2f2a (return) or ServerMatchRoom's safety TTL stops it.
          if (!telemetryRecorded && this.telemetry) {
            telemetryRecorded = true;
            const enemies = matchRoom.combat?.enemies ?? [];
            const isSector = matchRoom.rule === 2;
            const deadEnemies = isSector ? enemies.filter(e => e.id < 128 && (e.dead || (e.hp ?? 0) <= 0)).length : 0;
            const bossKills = isSector ? enemies.filter(e => e.id < 128 && (e.isFinalBoss || e.isBoss) && (e.dead || (e.hp ?? 0) <= 0)).length : 0;
            let totalDeaths = 0;
            let pvpKills = 0;
            for (const r of matchRoom.players.values()) {
              totalDeaths += r.deaths ?? (r.dead ? 1 : 0);
              pvpKills += r.kills ?? 0;
            }
            this.telemetry.recordMatch({
              rule: matchRoom.rule,
              mapWireId: matchRoom.mapWireId,
              mapName: SECTOR_MAP_METADATA.get(matchRoom.mapWireId)?.name ?? '',
              outcome: matchRoom.timedOut ? 'timeout' : (info?.outcome ?? matchRoom.settledOutcome ?? 'die'),
              durationSec: Number((matchRoom.elapsedSec ?? 0).toFixed(2)),
              partySize: matchRoom.players.size,
              totalKills: isSector ? deadEnemies : pvpKills,
              totalDeaths,
              bossKills,
            });
          }
        },
        onStopped: (num, stoppedRoom) => {
          if (this.rooms.get(num) === stoppedRoom) {
            this.stopRoom(num, stoppedRoom);
          }
        },
      });
      await matchRoom.init();
      if (this.closed || this.pendingCreates.get(roomNumber)?.token !== createToken) {
        matchRoom.stop();
        return null;
      }
      const relayPeers = this.findPeersInRoom(roomNumber, run);
      const gameStillActive = Boolean(
        game?.connected &&
        game.room?.number === roomNumber &&
        game.sector?.run === run &&
        ['playing', 'dying', 'spectating'].includes(game.sector?.phase)
      );
      if (!relayPeers.length && !gameStillActive && !this.hasActiveChannelRun(roomNumber, matchRoom)) {
        matchRoom.stop();
        return null;
      }
      this.rooms.set(roomNumber, matchRoom);
      const relayGames = new Set(relayPeers.map(p => p.game));
      if (gameStillActive && !relayGames.has(game)) this.attachRoomGameListeners(roomNumber, matchRoom, game);
      for (const player of slotsSnapshot) {
        const playerGame = this.findGameConnectionInRoom(roomNumber, run, player.slot);
        if (playerGame && !relayGames.has(playerGame)) {
          this.attachRoomGameListeners(roomNumber, matchRoom, playerGame);
        }
      }
      matchRoom.startLoop();
      return matchRoom;
    })();

    this.pendingCreates.set(roomNumber, { run, token: createToken, promise: createPromise });
    try {
      return await createPromise;
    } finally {
      if (this.pendingCreates.get(roomNumber)?.token === createToken) {
        this.pendingCreates.delete(roomNumber);
      }
    }
  }

  onGameFrame(game, commandId, payload) {
    const isLeaveFrame = commandId === 0x272e || commandId === 0x2f21 || commandId === SECTOR_NET_SYS_STATE_REPLY;
    const lastLeave = isLeaveFrame ? game?.lastRoomLeave : null;
    const roomNum = Number.isInteger(game?.room?.number) ? game.room.number : lastLeave?.number;
    const sector = game?.sector;

    // Open play (0x2f24): ensure authoritative 60 Hz room starts
    if (commandId === 0x2f24 && sector?.phase === 'playing') {
      this.ensureMatchRoomForGame(game).catch(() => {});
      return;
    }

    const active = Number.isInteger(roomNum) ? this.rooms.get(roomNum) : null;
    const lastReturn = game?.lastSectorReturn;
    const finishedRun = commandId === 0x2f2a && lastReturn?.number === roomNum ? lastReturn?.run : undefined;
    const targetRun = sector?.run ?? finishedRun ?? lastLeave?.run;
    if (!active || active.ended || targetRun !== active.run) return;

    if (commandId === 0x2f25 && sector?.drops?.length) {
      active.announceDrops(sector.drops);
    } else if (commandId === 0x2f23 && sector?.drops?.length) {
      for (const d of sector.drops) {
        if (!d.picked) continue;
        const item = active.resolveDropPickup(d.kind, d.type, true, d.spawnId);
        if (!item) continue;
        const dropType = d.type & 255;
        if (dropType === 6 && (active.rule === 2 || active.rule === 3) && d.recoveryEpoch === sector.recoveryEpoch) {
          active.recoverTeam(active.rule === 3 ? (d.pickedBy ?? null) : null, d.recoveryEpoch, item);
        } else {
          active.applyDropPickup(dropType, item, d.pickedBy);
        }
      }
    } else if (commandId === SECTOR_REVIVAL_EVENT && sector?.phase === 'playing' &&
        payload?.length === 4 && payload.readUInt16LE(2) === 1 &&
        payload.readUInt16LE(0) === sector.recoveryPackSlot) {
      active.recoverTeam(sector.recoveryPackSlot, sector.recoveryEpoch);
    } else if (commandId === 0x272d) {
      active.timedOut = true;
      active.settledEnded = true;
      active.settledOutcome = 'timeout';
      active.phase = 'ended';
      active.endedAtSec ??= active.elapsedSec;
      this.stopRoomIfEmpty(roomNum, active);
    } else if (commandId === 0x2f1f) {
      active.phase = 'result';
    } else if (commandId === 0x2f2a) {
      this.stopRoom(roomNum, active);
    } else if (isLeaveFrame) {
      if (!game.room && lastLeave && Number.isInteger(lastLeave.slot)) {
        this.clearPendingPeerDisconnect(active, lastLeave.slot);
        active.handlePeerDisconnect(lastLeave.slot);
        this.stopRoomIfEmpty(roomNum, active);
        return;
      }
      if (!Array.isArray(game.room?.players)) return;
      // The channel updates the roster before broadcasting the frame to each
      // surviving connection. Its ownSlot belongs to the recipient.
      const remainingSlots = new Set(game.room.players.map(player => player.slot));
      for (const player of active.players.values()) {
        if (!player.disconnected && !remainingSlots.has(player.slot)) {
          this.clearPendingPeerDisconnect(active, player.slot);
          active.handlePeerDisconnect(player.slot);
        }
      }
      this.stopRoomIfEmpty(roomNum, active);
    }
  }

  onPeerAttached(peer) {
    const roomNum = peer?.game?.room?.number;
    const slot = peer?.game?.room?.ownSlot;
    if (!Number.isInteger(roomNum) || !Number.isInteger(slot)) return;
    const active = this.rooms.get(roomNum);
    if (active && !active.ended && active.run === peer.game.sector?.run) {
      this.detachRoomGameListenerForGame(active, peer.game);
      this.clearPendingPeerDisconnect(active, slot);
      active.handlePeerReconnect(slot);
    } else if (peer.game?.sector?.phase === 'playing' && (peer.game?.room?.players?.length ?? 0) >= 1) {
      this.ensureMatchRoomForGame(peer.game).catch(() => {});
    }
  }

  setSessionDebugCheats(session, cheats) {
    const game = session?.game;
    const roomNum = game?.room?.number;
    const slot = game?.room?.ownSlot;
    const run = game?.sector?.run;
    if (!Number.isInteger(roomNum) || !Number.isInteger(slot) || run == null) return null;
    const active = this.rooms.get(roomNum);
    if (!active || active.ended || active.run !== run) return null;
    const effective = (this.moduleHost && !this.moduleHost.isModuleEnabled?.('debug-mode'))
      ? { infiniteHp: false, oneHitKill: false }
      : cheats;
    return active.setSlotDebugCheats?.(slot, effective) ?? null;
  }

  onPeerDetached(peer) {
    const game = peer.game;
    const seat = game.connected
      ? { roomNumber: game.room?.number, slot: game.room?.ownSlot, run: game.sector?.run }
      : peer.lastMatchSeat;
    const { roomNumber: roomNum, slot, run } = seat ?? {};
    if (!Number.isInteger(roomNum) || !Number.isInteger(slot)) return;
    const active = this.rooms.get(roomNum);
    if (!active || active.run !== run) return;
    this.clearPendingPeerDisconnect(active, slot);
    active.clearPeerInputs(slot);
    if (this.findPeersInRoom(roomNum, run).some(p => p !== peer && p.game.room.ownSlot === slot)) return;

    if (!game.connected || active.ended || !active.players.has(slot)) {
      active.handlePeerDisconnect(slot);
      this.stopRoomIfEmpty(roomNum, active);
      return;
    }

    // The channel still owns the slot while its browser reconnects.
    this.attachRoomGameListeners(roomNum, active, game, { includeClosed: false });
    const slots = this.pendingPeerDisconnects.get(active) ?? new Map();
    const disconnect = () => {
      this.clearPendingPeerDisconnect(active, slot);
      if (this.rooms.get(roomNum) !== active) return;
      active.handlePeerDisconnect(slot);
      if (!active.ended && !active.settledEnded && this.hasActiveChannelRun(roomNum, active) && game.connected) {
        this.attachRoomGameListeners(roomNum, active, game, { includeClosed: true });
      }
      this.stopRoomIfEmpty(roomNum, active);
    };
    const timer = setTimeout(disconnect, MATCH_RECONNECT_GRACE_MS);
    timer.unref?.();
    game.once('closed', disconnect);
    slots.set(slot, { timer, game, disconnect });
    this.pendingPeerDisconnects.set(active, slots);
  }

  onPeerBinary(peer, bytes) {
    if (!isModernNetFrame(bytes)) return false;
    const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const type = buf[0];
    const roomNum = peer?.game?.room?.number;
    const slot = peer?.game?.room?.ownSlot;
    const room = Number.isInteger(roomNum) ? this.rooms.get(roomNum) : null;
    const active = room?.run === peer?.game?.sector?.run ? room : null;

    if (type === NET_MSG.PING) {
      const nowMs = Date.now();
      const lastPing = this.lastPingAtByPeer.get(peer) ?? 0;
      if (nowMs - lastPing < 200) return true;
      this.lastPingAtByPeer.set(peer, nowMs);
      const ping = decodeNetPing(buf);
      if (ping) {
        const pong = encodeNetPong({
          seq: ping.seq,
          clientTimeMs: ping.clientTimeMs,
          serverTick: active?.tick ?? 0,
          serverTimeMs: performance.now(),
        });
        if (this.webrtcGateway) this.webrtcGateway.sendFast(peer, pong);
        else this.relay?.sendBinary?.(peer, pong);
      }
      return true;
    }

    if (type === NET_MSG.INPUT_BATCH) {
      if (!active || active.ended || !Number.isInteger(slot)) return true;
      const batch = decodeInputBatch(buf);
      if (batch) {
        active.enqueueInputBatch(slot, batch);
      }
      return true;
    }

    return true;
  }

  close() {
    this.closed = true;
    for (const [roomNumber, room] of [...this.rooms.entries()]) {
      this.stopRoom(roomNumber, room);
    }
    for (const [active, slots] of [...this.pendingPeerDisconnects.entries()]) {
      for (const slot of [...slots.keys()]) {
        this.clearPendingPeerDisconnect(active, slot);
      }
    }
    for (const active of [...this.roomGameListeners.keys()]) {
      this.detachRoomGameListeners(active);
    }
    this.pendingCreates.clear();
  }
}
