import { createHash } from 'node:crypto';
import {SECTOR_REVIVAL_EVENT,SECTOR_NET_SYS_STATE_REPLY} from './native-wire.mjs';
import {SECTOR_ITEM_GRANT} from '../src/sector-item-award.js';
import {decodeNativeMatchPacket,isSectorPeerRecovery,NATIVE_P2P_OPCODE} from '../src/sector-net.js';
import {isModernNetFrame} from '../src/net-protocol.js';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const PUSH_STATE_OPCODES = new Set([
  0x271a, 0x2729, 0x272a, 0x272d, 0x272e, 0x2eef,
  0x2ef3, 0x2f1f, 0x2f20, 0x2f21, 0x2f22, 0x2f23, 0x2f24, 0x2f25, 0x2f2a, 0x2f2b, 0x2f38, 0x2f4a, 0x2f54, SECTOR_REVIVAL_EVENT, SECTOR_NET_SYS_STATE_REPLY, SECTOR_ITEM_GRANT,
  0x2b53, 0x2f39, 0x2733, 0x2734, 0x2735, 0x2736, 0x2737,
  0x2f0c, 0x2f0d, 0x2f0e, 0x2f0f,
  0x2b62, 0x2f47, 0x2f3a, 0x2f3c, 0x2f3d, 0x2f3e, 0x2f3f, 0x2f40, 0x2f41, 0x2f42, 0x2f45, 0x2f46, 0x2f48, 0x2f49, 0x2f58,
  0x2f10, 0x2f11, 0x2f12, 0x2f13, 0x2f14, 0x2f15, 0x2f16, 0x2f17, 0x2f18, 0x2f4b, 0x2f4f, 0x2f50, 0x2f51, 0x2f59, 0x2f5a,
]);
const liveSector=sector=>Boolean(sector&&['playing','dying','spectating'].includes(sector.phase)&&
  !sector.outcome&&Date.now()>=(sector.playStartedAt??0));
const activeCombatRelaySector=sector=>Boolean(liveSector(sector)||(sector&&sector.phase==='ended'&&Date.now()>=(sector.playStartedAt??0)&&(sector.endedAt==null||Date.now()-sector.endedAt<=5000)));
const SECTOR_SCOPED_OPCODES=new Set([
  NATIVE_P2P_OPCODE.FIELD_GUN_SPAWN,
  NATIVE_P2P_OPCODE.BULLET_PLAYER_IMPACT,
  NATIVE_P2P_OPCODE.PLAYER_GUARD_HIT,
  NATIVE_P2P_OPCODE.NPC_WALK,
  NATIVE_P2P_OPCODE.NPC_IDLE,
  NATIVE_P2P_OPCODE.NPC_JUMP,
  NATIVE_P2P_OPCODE.NPC_RUN,
  NATIVE_P2P_OPCODE.NPC_BRAKE,
  NATIVE_P2P_OPCODE.FIELD_GUN_IMPACT,
  NATIVE_P2P_OPCODE.NPC_DIE,
  NATIVE_P2P_OPCODE.NPC_KNOCKDOWN,
  NATIVE_P2P_OPCODE.NPC_GETUP,
  NATIVE_P2P_OPCODE.NPC_TARGET,
  NATIVE_P2P_OPCODE.SECTOR_BLOCK_ADVANCE,
  NATIVE_P2P_OPCODE.NPC_GUARD,
  NATIVE_P2P_OPCODE.NPC_GUARD_LOOP,
  NATIVE_P2P_OPCODE.NPC_GUARD_RELEASE,
  NATIVE_P2P_OPCODE.NPC_GUARD_PUSHBACK,
  NATIVE_P2P_OPCODE.NPC_SET_ACTION,
  NATIVE_P2P_OPCODE.NPC_RANGED_SHOT,
  NATIVE_P2P_OPCODE.NPC_ALIGN,
  NATIVE_P2P_OPCODE.PLAYER_HIT,
  NATIVE_P2P_OPCODE.BULLET_NPC_RECOIL,
  NATIVE_P2P_OPCODE.NPC_PLAYER_HIT,
  NATIVE_P2P_OPCODE.NPC_NPC_HIT,
  NATIVE_P2P_OPCODE.BASE_COMMAND,
  NATIVE_P2P_OPCODE.MERCENARY_SUMMON,
  NATIVE_P2P_OPCODE.MERCENARY_REMOVE,
  NATIVE_P2P_OPCODE.HOLODECK_TILE_BREAK,
  NATIVE_P2P_OPCODE.BATTLE_CONVEYOR_SWITCH,
  NATIVE_P2P_OPCODE.PUSHABLE_OBJECT_HIT,
]);

export function encodeWsFrame(payload, opcode = 0x2) {
  const data = typeof payload === 'string'
    ? Buffer.from(payload, 'utf8')
    : Buffer.isBuffer(payload) ? payload : Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  const len = data.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, data]);
}

export class WsFrameParser {
  constructor({
    maxFrameBytes = 1024 * 1024,
    maxMessageBytes = 1024 * 1024,
    maxFragments = 64,
    maxBufferBytes = 2 * 1024 * 1024,
  } = {}) {
    this.maxFrameBytes = maxFrameBytes;
    this.maxMessageBytes = maxMessageBytes;
    this.maxFragments = maxFragments;
    this.maxBufferBytes = maxBufferBytes;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragmentBytes = 0;
    this.fragmentOpcode = 0;
  }
  push(chunk) {
    if (this.buffer.length + chunk.length > this.maxBufferBytes) {
      throw new Error('WebSocket buffer too large');
    }
    this.buffer = this.buffer.length ? Buffer.concat([this.buffer, chunk]) : chunk;
    const frames = [];
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buffer.length < 4) break;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) break;
        const big = this.buffer.readBigUInt64BE(2);
        if (big > BigInt(this.maxFrameBytes)) throw new Error('WebSocket frame too large');
        len = Number(big);
        offset = 10;
      }
      if (len > this.maxFrameBytes) throw new Error('WebSocket frame too large');
      if (opcode >= 0x8 && (!fin || len > 125)) {
        throw new Error('Invalid WebSocket control frame');
      }
      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + len) break;
      const mask = masked ? this.buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;
      const payload = Buffer.from(this.buffer.subarray(offset, offset + len));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      this.buffer = offset + len < this.buffer.length ? this.buffer.subarray(offset + len) : Buffer.alloc(0);
      if (opcode >= 0x8) {
        frames.push({ opcode, payload });
        continue;
      }
      if (opcode !== 0) {
        if (this.fragments.length > 0) {
          throw new Error('Unexpected WebSocket data frame during fragmented message');
        }
        if (payload.length > this.maxMessageBytes) {
          throw new Error('WebSocket message too large');
        }
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
        this.fragmentBytes = payload.length;
      } else {
        if (this.fragments.length === 0) {
          throw new Error('Unexpected WebSocket continuation frame');
        }
        if (this.fragments.length >= this.maxFragments) {
          throw new Error('Too many WebSocket fragments');
        }
        if (this.fragmentBytes + payload.length > this.maxMessageBytes) {
          throw new Error('WebSocket message too large');
        }
        this.fragments.push(payload);
        this.fragmentBytes += payload.length;
      }
      if (fin) {
        const joined = this.fragments.length === 1 ? this.fragments[0] : Buffer.concat(this.fragments);
        frames.push({ opcode: this.fragmentOpcode || 0x2, payload: joined });
        this.fragments = [];
        this.fragmentBytes = 0;
        this.fragmentOpcode = 0;
      }
    }
    return frames;
  }
}

const roomKeyOf = room => room?.number ?? room?.id ?? null;
const matchSeatOf = game => game.room && game.sector ? {
  roomNumber: game.room.number,
  slot: game.room.ownSlot,
  run: game.sector.run,
} : null;

export class RoomMatchRelay {
  constructor(sessions, {
    matchAuthority = null,
    webrtcGateway = null,
    originPolicy = null,
    peerIdleTimeoutMs = Number(process.env.BOTS_WS_IDLE_TIMEOUT_MS ?? 30_000),
    reapIntervalMs = null,
    nowFn = () => Date.now(),
  } = {}) {
    this.sessions = sessions;
    this.matchAuthority = matchAuthority;
    this.webrtcGateway = webrtcGateway;
    this.originPolicy = originPolicy;
    this.peers = new Set();
    this.nowFn = nowFn;
    this.peerIdleTimeoutMs = Number.isFinite(peerIdleTimeoutMs) && peerIdleTimeoutMs > 0 ? peerIdleTimeoutMs : 0;
    this.reapIntervalMs = reapIntervalMs != null
      ? Number(reapIntervalMs)
      : (this.peerIdleTimeoutMs > 0 ? Math.min(5_000, Math.max(50, Math.floor(this.peerIdleTimeoutMs / 3))) : 0);
    this.reapTimer = null;
  }
  ensureReapTimer() {
    if (this.reapTimer || this.peerIdleTimeoutMs <= 0) return;
    if (!Number.isFinite(this.reapIntervalMs) || this.reapIntervalMs <= 0) return;
    this.reapTimer = setInterval(() => {
      this.reapStalePeers();
    }, this.reapIntervalMs);
    this.reapTimer.unref?.();
  }
  touchPeer(peer) {
    if (!peer || !this.peers.has(peer)) return;
    peer.lastActivityAt = this.nowFn();
    peer.pingSentAt = 0;
  }
  reapStalePeers(now = this.nowFn()) {
    if (this.peerIdleTimeoutMs <= 0) return 0;
    let reaped = 0;
    const halfTimeout = this.peerIdleTimeoutMs / 2;
    for (const peer of Array.from(this.peers)) {
      if (peer?.lastActivityAt == null) continue;
      const idleMs = now - peer.lastActivityAt;
      if (peer.socket?.destroyed || idleMs > this.peerIdleTimeoutMs) {
        if (!peer.socket?.destroyed && peer.socket?.writable) {
          try { peer.socket.write(encodeWsFrame(Buffer.alloc(0), 0x8)); } catch {}
        }
        this.detachPeer(peer, true);
        reaped++;
      } else if (idleMs >= halfTimeout && !peer.pingSentAt) {
        if (!peer.socket?.destroyed && peer.socket?.writable) {
          try {
            peer.socket.write(encodeWsFrame(Buffer.alloc(0), 0x9));
            peer.pingSentAt = now;
          } catch {}
        }
      }
    }
    return reaped;
  }
  sendBinary(peer, bytes) {
    if (!peer?.socket || peer.socket.destroyed || !peer.socket.writable || !bytes) return false;
    peer.socket.write(encodeWsFrame(Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), 0x2));
    return true;
  }
  sendJson(peer, obj) {
    if (!peer?.socket || peer.socket.destroyed || !peer.socket.writable) return false;
    peer.socket.write(encodeWsFrame(JSON.stringify(obj), 0x1));
    return true;
  }
  connectedRoomSlots(roomKey) {
    if (roomKey == null) return [];
    const slots = new Set();
    for (const peer of this.peers) {
      if (peer.socket?.destroyed) continue;
      const room = peer.game?.room;
      if (roomKeyOf(room) !== roomKey) continue;
      const slot = room.ownSlot;
      if (Number.isInteger(slot) && slot >= 0 && slot <= 7) slots.add(slot);
    }
    return [...slots].sort((a, b) => a - b);
  }
  connectedRoomRtts(roomKey) {
    if (roomKey == null) return {};
    const rtts = {};
    for (const peer of this.peers) {
      if (peer.socket?.destroyed) continue;
      const room = peer.game?.room;
      if (roomKeyOf(room) !== roomKey) continue;
      const slot = room.ownSlot;
      if (Number.isInteger(slot) && slot >= 0 && slot <= 7 && Number.isFinite(peer.rttMs)) {
        rtts[slot] = peer.rttMs;
      }
    }
    return rtts;
  }
  broadcastPeerPresence(roomKey, excludePeer = null) {
    if (roomKey == null) return;
    const frame = encodeWsFrame(
      JSON.stringify({
        type: 'peer-presence',
        roomId: roomKey,
        roomNumber: roomKey,
        connectedSlots: this.connectedRoomSlots(roomKey),
        slotRttMs: this.connectedRoomRtts(roomKey),
      }),
      0x1
    );
    for (const peer of this.peers) {
      if (peer === excludePeer || peer.socket?.destroyed || !peer.socket?.writable) continue;
      const room = peer.game?.room;
      if (roomKeyOf(room) === roomKey) {
        try { peer.socket.write(frame); } catch {}
      }
    }
  }
  detachPeer(peer, announce = true) {
    if (!this.peers.delete(peer)) return;
    const roomKey = roomKeyOf(peer.game?.room) ?? peer.lastRoomKey;
    if (peer.onFrame) peer.game?.off?.('frame', peer.onFrame);
    if (peer.onClosed) peer.game?.off?.('closed', peer.onClosed);
    this.webrtcGateway?.closePeer?.(peer);
    this.matchAuthority?.onPeerDetached?.(peer);
    if (peer.socket && !peer.socket.destroyed) peer.socket.destroy?.();
    if (announce && roomKey != null) this.broadcastPeerPresence(roomKey);
  }
  acceptUpgrade(req, socket, head = Buffer.alloc(0)) {
    const reject = (code, msg) => {
      socket.write(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
      socket.destroy();
    };
    const host = req.headers.host ?? '';
    if (this.originPolicy) {
      if (!this.originPolicy.isHostAllowed(req)) return reject(403, 'Forbidden');
      if (req.headers.origin && !this.originPolicy.isOriginAllowed(req)) return reject(403, 'Forbidden');
    } else {
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return reject(403, 'Forbidden');
      if (req.headers.origin && req.headers.origin !== `http://${host}`) return reject(403, 'Forbidden');
    }
    const url = new URL(req.url, 'http://127.0.0.1');
    if (url.pathname !== '/api/client/match-ws') return reject(404, 'Not Found');
    const key = req.headers['sec-websocket-key'];
    if (!key) return reject(400, 'Bad Request');

    const authHeader = req.headers['authorization'] ?? req.headers['x-bots-session'];
    const headerToken = authHeader ? (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader.trim()) : null;
    const protocolHeader = String(req.headers['sec-websocket-protocol'] ?? '');
    const protocols = protocolHeader ? protocolHeader.split(',').map(s => s.trim()).filter(Boolean) : [];
    const sessionProto = protocols.find(p => /^bots-session\.([A-Za-z0-9_-]{8,128})$/.test(p));
    const subprotocolToken = sessionProto ? sessionProto.slice('bots-session.'.length) : null;
    const negotiatedProtocol = protocols.includes('bots-v1') ? 'bots-v1' : null;
    const cookieToken = /(?:^|;\s*)bots_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    const queryToken = this.originPolicy?.publicPlay ? null : url.searchParams.get('token');
    const token = headerToken || subprotocolToken || queryToken || cookieToken;
    let session;
    try { session = this.sessions.require(token); }
    catch { return reject(401, 'Unauthorized'); }
    if (!session.game?.connected) return reject(409, 'Channel Closed');

    socket.setNoDelay?.(true);
    const acceptKey = createHash('sha1').update(String(key).trim() + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      (negotiatedProtocol ? `Sec-WebSocket-Protocol: ${negotiatedProtocol}\r\n` : '') +
      `Sec-WebSocket-Accept: ${acceptKey}\r\n\r\n`
    );

    const peer = {
      token, session, socket, game: session.game, lastRoomKey: null,
      lastMatchSeat: matchSeatOf(session.game), onFrame: null, onClosed: null, rttMs: 0,
      lastActivityAt: this.nowFn(), pingSentAt: 0,
    };
    this.peers.add(peer);
    this.ensureReapTimer();
    // Keep the authority room occupied throughout a socket replacement.
    for (const existing of this.peers) {
      if (existing !== peer && existing.game === session.game) this.detachPeer(existing, false);
    }
    const parser = new WsFrameParser();
    const safeWrite = buf => { if (!socket.destroyed && socket.writable) socket.write(buf); };
    const syncPeerRoom = (roomKey, forceBroadcast = false) => {
      const prevRoomKey = peer.lastRoomKey ?? null;
      if (prevRoomKey !== roomKey) {
        peer.lastRoomKey = roomKey;
        if (prevRoomKey != null) this.broadcastPeerPresence(prevRoomKey, peer);
        if (roomKey != null) this.broadcastPeerPresence(roomKey, peer);
      } else if (forceBroadcast && roomKey != null) {
        this.broadcastPeerPresence(roomKey, peer);
      }
    };

    const COMPACT_MATCH_OPCODES = new Set([0x271a, 0x2f2b, 0x2f25, 0x2f23, 0x2f54, SECTOR_REVIVAL_EVENT, SECTOR_ITEM_GRANT]);
    const onFrame = frame => {
      peer.lastMatchSeat = matchSeatOf(peer.game);
      this.matchAuthority?.onGameFrame?.(peer.game, frame.commandId, frame.payload);
      const pushState = PUSH_STATE_OPCODES.has(frame.commandId);
      if (!pushState && frame.commandId !== 0x2f28) return;
      try {
        const inAuthMatch = Boolean(this.matchAuthority?.isPeerInAuthoritativeMatch?.(peer));
        if (inAuthMatch && COMPACT_MATCH_OPCODES.has(frame.commandId)) {
          const snap = peer.game.snapshot();
          const roomKey = roomKeyOf(peer.game?.room ?? snap?.room);
          const connectedSlots = roomKey != null ? this.connectedRoomSlots(roomKey) : undefined;
          const slotRttMs = roomKey != null ? this.connectedRoomRtts(roomKey) : undefined;
          safeWrite(encodeWsFrame(JSON.stringify({
            type: 'match-state-patch',
            commandId: frame.commandId,
            sessionId: snap.sessionId,
            stateVersion: snap.stateVersion,
            sector: snap.sector,
            room: snap.room,
            messages: snap.messages,
            ...(roomKey != null ? { connectedSlots, slotRttMs } : {}),
          }), 0x1));
          return;
        }
        const state = this.sessions.state(token);
        const roomKey = roomKeyOf(peer.game?.room ?? state?.room);
        syncPeerRoom(roomKey, frame.commandId === 0x2ef3);
        const connectedSlots = roomKey != null ? this.connectedRoomSlots(roomKey) : undefined;
        const slotRttMs = roomKey != null ? this.connectedRoomRtts(roomKey) : undefined;
        if (!pushState) {
          if (roomKey != null) {
            safeWrite(encodeWsFrame(JSON.stringify({ type: 'peer-presence', roomId: roomKey, roomNumber: roomKey, connectedSlots, slotRttMs }), 0x1));
          }
          return;
        }
        const payload = JSON.stringify({
          type: 'state-event',
          commandId: frame.commandId,
          state,
          ...(roomKey != null ? { connectedSlots, slotRttMs } : {}),
        });
        safeWrite(encodeWsFrame(payload, 0x1));
      } catch {}
    };
    const cleanup = () => this.detachPeer(peer);
    peer.onFrame = onFrame;
    peer.onClosed = cleanup;
    peer.game.on('frame', onFrame);
    peer.game.on('closed', cleanup);

    const dispatchChunk = chunk => {
      if (!this.peers.has(peer)) return;
      let frames;
      try { frames = parser.push(chunk); }
      catch { cleanup(); return; }
      for (const frame of frames) {
        if (frame.opcode === 0x8) {
          safeWrite(encodeWsFrame(Buffer.alloc(0), 0x8));
          cleanup();
          return;
        }
        this.touchPeer(peer);
        if (frame.opcode === 0x9) {
          safeWrite(encodeWsFrame(frame.payload, 0xA));
          continue;
        }
        if (frame.opcode === 0xA) continue;
        this.routePeerFrame(peer, frame);
      }
    };

    socket.on('data', dispatchChunk);
    socket.on('close', cleanup);
    socket.on('error', cleanup);
    try {
      const state = this.sessions.state(token);
      const roomKey = roomKeyOf(peer.game?.room ?? state?.room);
      peer.lastRoomKey = roomKey;
      const connectedSlots = roomKey != null ? this.connectedRoomSlots(roomKey) : [];
      const slotRttMs = roomKey != null ? this.connectedRoomRtts(roomKey) : undefined;
      safeWrite(encodeWsFrame(JSON.stringify({ type: 'welcome', state, ...(roomKey != null ? { connectedSlots, slotRttMs } : {}) }), 0x1));
      this.matchAuthority?.onPeerAttached?.(peer);
      if (roomKey != null) this.broadcastPeerPresence(roomKey, peer);
    } catch {}
    if (head?.length) dispatchChunk(head);
  }

  routePeerFrame(sender, frame) {
    const game = sender.game;
    const room = game?.room;
    const ownSlot = room?.ownSlot;
    if (!room || !Number.isInteger(ownSlot) || ownSlot < 0 || ownSlot > 7) return;
    const inAuthoritativeMatch = Boolean(
      this.matchAuthority?.isPeerInAuthoritativeOrPendingMatch?.(sender)
      ?? this.matchAuthority?.isPeerInAuthoritativeMatch?.(sender)
    );

    let rawBytes = null;
    let targetSlot = -1;
    if (frame.opcode === 0x2) {
      if (this.matchAuthority && isModernNetFrame(frame.payload)) {
        this.matchAuthority.onPeerBinary(sender, frame.payload);
        return;
      }
      if (inAuthoritativeMatch) return;
      if (frame.payload.length < 6) return;
      rawBytes = Buffer.from(frame.payload);
      rawBytes[4] = ownSlot;
    } else if (frame.opcode === 0x1) {
      let msg;
      try { msg = JSON.parse(frame.payload.toString('utf8')); }
      catch { return; }
      if ((msg?.type === 'webrtc-offer' || msg?.type === 'webrtc-ice') && this.webrtcGateway) {
        this.webrtcGateway.handleSignal(sender, msg).catch(() => {});
        return;
      }
      if (msg?.type === 'ping') {
        if (typeof msg.rttMs === 'number' && Number.isFinite(msg.rttMs) && msg.rttMs >= 0) {
          const prevBucket = sender.rttMs < 80 ? 0 : sender.rttMs < 300 ? 1 : 2;
          sender.rttMs = Math.min(9999, Math.round(msg.rttMs));
          const nextBucket = sender.rttMs < 80 ? 0 : sender.rttMs < 300 ? 1 : 2;
          if (nextBucket !== prevBucket) {
            const roomKey = roomKeyOf(room);
            if (roomKey != null) this.broadcastPeerPresence(roomKey);
          }
        }
        sender.socket.write(encodeWsFrame(JSON.stringify({ type: 'pong', time: Date.now(), t: msg.t ?? null }), 0x1));
        return;
      }
      if (msg?.type === 'sector-recovery') {
        if (!inAuthoritativeMatch && frame.payload.length <= 65536) this.routeSectorRecovery(sender, msg);
        return;
      }
      if (msg?.type !== 'match' || typeof msg.packet !== 'string') return;
      if (inAuthoritativeMatch) return;
      const decoded = Buffer.from(msg.packet, 'base64');
      if (decoded.length < 6) return;
      decoded[4] = ownSlot;
      rawBytes = decoded;
      if (Number.isInteger(msg.targetSlot) && msg.targetSlot >= 0 && msg.targetSlot <= 7) targetSlot = msg.targetSlot;
    } else {
      return;
    }

    const opcode=rawBytes.readUInt16LE(0);
    if(opcode===NATIVE_P2P_OPCODE.PLAYER_LOADED&&game.sector?.phase==='loading'){
      this.sessions?.recordSectorLoadedSlot?.(room.number,game.sector.run,ownSlot);
    }
    const sectorScoped=SECTOR_SCOPED_OPCODES.has(opcode);
    if(sectorScoped){
      if(!activeCombatRelaySector(game.sector))return;
      const decoded=decodeNativeMatchPacket(rawBytes);
      if(!decoded)return;
      if(opcode===NATIVE_P2P_OPCODE.PUSHABLE_OBJECT_HIT&&
        (![0,1].includes(game.sector.rule)||game.sector.map!==8))return;
      if(opcode===NATIVE_P2P_OPCODE.HOLODECK_TILE_BREAK&&
        (![0,1].includes(game.sector.rule)||game.sector.map!==5))return;
      if(opcode===NATIVE_P2P_OPCODE.BATTLE_CONVEYOR_SWITCH&&
        (![0,1].includes(game.sector.rule)||game.sector.map!==7))return;
      if(opcode===NATIVE_P2P_OPCODE.BASE_COMMAND&&game.sector.rule!==3)return;
      if(opcode===NATIVE_P2P_OPCODE.SECTOR_BLOCK_ADVANCE&&rawBytes.length!==0x29)return;
      if(opcode===NATIVE_P2P_OPCODE.NPC_RANGED_SHOT&&decoded.bulletId!==undefined&&decoded.bulletId>>>29!==ownSlot)return;
      if(opcode===NATIVE_P2P_OPCODE.PLAYER_HIT&&
        ((rawBytes.length!==0x30&&decoded.recoveryEpoch===undefined)||decoded.sourceSlot!==ownSlot))return;
      if(opcode===NATIVE_P2P_OPCODE.FIELD_GUN_IMPACT&&decoded.applyEnd&&decoded.attackerSlot!==ownSlot)return;
    }
    const outBinary = encodeWsFrame(rawBytes, 0x2);
    for (const peer of this.peers) {
      if (peer === sender) continue;
      if (peer.game?.room?.number !== room.number) continue;
      if(sectorScoped&&(peer.game===game||!activeCombatRelaySector(peer.game.sector)||peer.game.sector.run!==game.sector.run))continue;
      if (targetSlot >= 0 && peer.game.room.ownSlot !== targetSlot) continue;
      if (!peer.socket.destroyed && peer.socket.writable) peer.socket.write(outBinary);
    }
  }

  routeSectorRecovery(sender,message){
    if(this.matchAuthority?.isPeerInAuthoritativeOrPendingMatch?.(sender)
      ?? this.matchAuthority?.isPeerInAuthoritativeMatch?.(sender))return;
    const {game}=sender;
    const {room,sector}=game;
    const {run,targetSlot,state}=message;
    if(!liveSector(sector)||run!==sector.run||
      (targetSlot!==undefined&&!room.players.some(player=>player.slot===targetSlot))||
      !isSectorPeerRecovery(state)||state.epoch!==(sector.recoveryEpoch??0))return;
    if(state.pushableCores&&(![0,1].includes(sector.rule)||sector.map!==8||
      !room.players.some(player=>player.slot===room.ownSlot&&player.host)))return;
    if(state.dynamicMapFrames&&(![0,1].includes(sector.rule)||![1,3,6].includes(sector.map)||
      !room.players.some(player=>player.slot===room.ownSlot&&player.host)))return;
    const packet=encodeWsFrame(JSON.stringify({type:'sector-recovery',run,slot:room.ownSlot,state}),0x1);
    for(const peer of this.peers){
      if(peer.game===game||peer.game.room?.number!==room.number||peer.game.sector?.run!==run||
        (targetSlot!==undefined&&peer.game.room.ownSlot!==targetSlot))continue;
      if(!peer.socket.destroyed&&peer.socket.writable)peer.socket.write(packet);
    }
  }

  close() {
    if (this.reapTimer) {
      clearInterval(this.reapTimer);
      this.reapTimer = null;
    }
    for (const peer of Array.from(this.peers)) {
      this.detachPeer(peer, false);
    }
  }
}
