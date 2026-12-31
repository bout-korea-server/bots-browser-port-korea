import {
  NET_MSG,
  decodeCombatEvents,
  decodeNetPong,
  decodeWorldSnapshot,
  encodeInputBatch,
  encodeNetPing,
  isModernNetFrame,
} from './net-protocol.js';

/**
 * Browser-side hybrid transport supporting WebRTC unreliable/unordered ('fast')
 * and reliable ('events') DataChannels negotiated via match WebSocket signaling,
 * with seamless fallback to binary WebSocket frames.
 */
export class MatchNetTransport {
  constructor({
    sendWsBinary,
    sendWsSignal,
    iceServers = [{ urls: 'stun:stun.l.google.com:19302' }],
    webrtcEnabled = true,
    onSnapshot = () => {},
    onCombatEvents = () => {},
    onMetrics = () => {},
    resolveBaseline = null,
    nowMs = () => performance.now(),
  }) {
    this.sendWsBinary = sendWsBinary;
    this.sendWsSignal = sendWsSignal;
    this.iceServers = iceServers;
    this.webrtcEnabled = Boolean(webrtcEnabled) && typeof RTCPeerConnection === 'function';
    this.onSnapshot = onSnapshot;
    this.onCombatEvents = onCombatEvents;
    this.onMetrics = onMetrics;
    this.resolveBaseline = resolveBaseline;
    this.nowMs = nowMs;

    this.pc = null;
    this.fastDc = null;
    this.eventsDc = null;
    this.fastOpen = false;
    this.eventsOpen = false;
    this.webrtcTimedOut = false;
    this.webrtcTimer = null;
    this.webrtcHardTimer = null;
    this.webrtcDisconnectTimer = null;

    this.pingTimer = null;
    this.pingSeq = 1;
    this.pendingPings = new Map();
    this.pingOutcomes = [];
    this.pingsSent = 0;
    this.pongsReceived = 0;
    this.rttMs = 0;
    this.jitterMs = 0;
    this.lastRtt = null;
    this.packetLossPct = 0;
    this.lastSnapshotTick = 0;
    this.latestDecodedSnapshotTick = 0;
    this.snapshotsReceived = 0;
    this.snapshotsMissed = 0;
    this.closed = false;
  }

  get transportMode() {
    return this.fastOpen ? 'webrtc-udp' : 'ws-tcp';
  }

  start() {
    if (this.closed) return;
    if (this.webrtcEnabled) {
      this.startWebRtc();
    }
    this.startPingLoop();
  }

  startWebRtc() {
    try {
      const pc = new RTCPeerConnection({ iceServers: this.iceServers });
      this.pc = pc;

      const fast = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
      fast.binaryType = 'arraybuffer';
      this.fastDc = fast;
      fast.onopen = () => {
        if (this.pc !== pc) return;
        this.fastOpen = true;
        if (this.webrtcTimer) { clearTimeout(this.webrtcTimer); this.webrtcTimer = null; }
        if (this.webrtcHardTimer) { clearTimeout(this.webrtcHardTimer); this.webrtcHardTimer = null; }
        this.emitMetrics();
      };
      fast.onclose = () => {
        if (this.pc !== pc) return;
        this.fastOpen = false;
        this.emitMetrics();
      };
      fast.onmessage = ev => { if (this.pc === pc) this.handleBinaryPacket(ev.data); };

      const events = pc.createDataChannel('events', { ordered: true });
      events.binaryType = 'arraybuffer';
      this.eventsDc = events;
      events.onopen = () => { if (this.pc === pc) this.eventsOpen = true; };
      events.onclose = () => { if (this.pc === pc) this.eventsOpen = false; };
      events.onmessage = ev => { if (this.pc === pc) this.handleBinaryPacket(ev.data); };

      const checkPcFailure = () => {
        if (this.pc !== pc || this.closed) return;
        const cState = pc.connectionState;
        const iState = pc.iceConnectionState;
        if (cState === 'failed' || cState === 'closed' || iState === 'failed' || iState === 'closed') {
          this.fallbackToWsOnly();
        } else if (cState === 'disconnected' || iState === 'disconnected') {
          if (!this.webrtcDisconnectTimer) {
            this.webrtcDisconnectTimer = setTimeout(() => {
              this.webrtcDisconnectTimer = null;
              if (this.pc === pc && !this.closed) this.fallbackToWsOnly();
            }, 3000);
            this.webrtcDisconnectTimer.unref?.();
          }
        } else if ((cState === 'connected' || iState === 'connected' || iState === 'completed') && this.webrtcDisconnectTimer) {
          clearTimeout(this.webrtcDisconnectTimer);
          this.webrtcDisconnectTimer = null;
        }
      };
      pc.onconnectionstatechange = checkPcFailure;
      pc.oniceconnectionstatechange = checkPcFailure;

      pc.onicecandidate = ev => {
        if (this.pc === pc && ev.candidate && !this.closed) {
          this.sendWsSignal?.({
            type: 'webrtc-ice',
            candidate: ev.candidate.candidate,
            mid: ev.candidate.sdpMid ?? '0',
          });
        }
      };

      pc.createOffer()
        .then(offer => {
          if (this.pc !== pc || this.closed) return null;
          return pc.setLocalDescription(offer);
        })
        .then(() => {
          if (this.pc === pc && !this.closed && pc.localDescription?.sdp) {
            this.sendWsSignal?.({
              type: 'webrtc-offer',
              sdp: pc.localDescription.sdp,
              descType: pc.localDescription.type ?? 'offer',
            });
          }
        })
        .catch(() => {
          if (this.pc === pc) this.fallbackToWsOnly();
        });

      this.webrtcTimer = setTimeout(() => {
        if (this.pc === pc && !this.fastOpen && !this.closed) {
          this.webrtcTimedOut = true;
          this.emitMetrics();
        }
      }, 3000);
      this.webrtcTimer.unref?.();
      this.webrtcHardTimer = setTimeout(() => {
        if (this.pc === pc && !this.fastOpen && !this.closed) {
          this.fallbackToWsOnly();
        }
      }, 8000);
      this.webrtcHardTimer.unref?.();
    } catch {
      this.fallbackToWsOnly();
    }
  }

  fallbackToWsOnly() {
    if (this.webrtcTimer) { clearTimeout(this.webrtcTimer); this.webrtcTimer = null; }
    if (this.webrtcHardTimer) { clearTimeout(this.webrtcHardTimer); this.webrtcHardTimer = null; }
    if (this.webrtcDisconnectTimer) { clearTimeout(this.webrtcDisconnectTimer); this.webrtcDisconnectTimer = null; }
    this.fastOpen = false;
    this.eventsOpen = false;
    try { this.fastDc?.close(); } catch {}
    try { this.eventsDc?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    this.fastDc = null;
    this.eventsDc = null;
    this.pc = null;
    this.emitMetrics();
  }

  handleWsReconnect() {
    if (this.closed) return;
    this.lastSnapshotTick = 0;
    this.webrtcTimedOut = false;
    this.fallbackToWsOnly();
    if (this.webrtcEnabled) {
      this.startWebRtc();
    }
  }

  async handleSignal(msg) {
    if (this.closed || !msg) return;
    if (msg.type === 'webrtc-unavailable') {
      this.fallbackToWsOnly();
      return;
    }
    if (!this.pc) return;
    try {
      if (msg.type === 'webrtc-answer' && msg.sdp) {
        await this.pc.setRemoteDescription({ type: msg.descType ?? 'answer', sdp: msg.sdp });
      } else if (msg.type === 'webrtc-ice' && msg.candidate) {
        await this.pc.addIceCandidate({ candidate: msg.candidate, sdpMid: msg.mid ?? '0' });
      }
    } catch {
      // Ignore late candidates or closed negotiation
    }
  }

  recordPingOutcome(received) {
    this.pingOutcomes.push(Boolean(received));
    if (this.pingOutcomes.length > 20) this.pingOutcomes.shift();
    let lost = 0;
    for (const ok of this.pingOutcomes) if (!ok) lost++;
    this.packetLossPct = this.pingOutcomes.length > 0
      ? Math.max(0, Math.min(100, Math.round((lost / this.pingOutcomes.length) * 100)))
      : 0;
  }

  startPingLoop() {
    if (this.pingTimer) return;
    const sendPing = () => {
      if (this.closed) return;
      const now = this.nowMs();
      let timedOut = false;
      for (const [seq, sentAt] of this.pendingPings.entries()) {
        if (now - sentAt > 3000) {
          this.pendingPings.delete(seq);
          this.recordPingOutcome(false);
          timedOut = true;
        }
      }
      if (timedOut) {
        this.emitMetrics();
        if (this.fastOpen && this.pingOutcomes.length >= 4 && this.pingOutcomes.slice(-4).every(ok => !ok)) {
          this.fallbackToWsOnly();
        }
      }
      const seq = this.pingSeq & 0xffff;
      this.pingSeq = (this.pingSeq + 1) & 0xffff || 1;
      this.pingsSent++;
      this.pendingPings.set(seq, now);
      this.sendFastPacket(encodeNetPing({ seq, clientTimeMs: now }));
    };
    sendPing();
    this.pingTimer = setInterval(sendPing, 1000);
    this.pingTimer.unref?.();
  }

  sendFastPacket(bytes) {
    if (this.closed) return false;
    if (this.fastOpen && this.fastDc?.readyState === 'open') {
      try {
        this.fastDc.send(bytes);
        return true;
      } catch {
        // Fallback to WS
      }
    }
    return Boolean(this.sendWsBinary?.(bytes));
  }

  sendReliablePacket(bytes) {
    if (this.closed) return false;
    if (this.eventsOpen && this.eventsDc?.readyState === 'open') {
      try {
        this.eventsDc.send(bytes);
        return true;
      } catch {
        // Fallback to WS
      }
    }
    return Boolean(this.sendWsBinary?.(bytes));
  }

  sendInputBatch(commands, renderTick = 0, ackSnapshotTick = this.lastSnapshotTick, latestInputTick = 0) {
    if (this.closed || !commands?.length) return false;
    const resolvedTick = latestInputTick || commands[commands.length - 1]?.tick || commands[0]?.tick || 0;
    const bytes = encodeInputBatch({
      ackSnapshotTick,
      renderTick,
      clientTimeMs: Math.trunc(this.nowMs()) & 0xffff,
      latestInputTick: resolvedTick,
      commands,
    });
    return this.sendFastPacket(bytes);
  }

  sendSnapshotAck(renderTick = 0, ackSnapshotTick = this.lastSnapshotTick) {
    if (this.closed) return false;
    const bytes = encodeInputBatch({
      ackSnapshotTick,
      renderTick,
      clientTimeMs: Math.trunc(this.nowMs()) & 0xffff,
      latestInputTick: 0,
      commands: [{ buttons: 0, actionHint: 0 }],
    });
    return this.sendFastPacket(bytes);
  }

  handleBinaryPacket(raw) {
    if (this.closed || !raw) return false;
    const bytes = raw instanceof Uint8Array
      ? raw
      : (raw instanceof ArrayBuffer ? new Uint8Array(raw) : new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength));
    if (!isModernNetFrame(bytes)) return false;

    const msgType = bytes[0];
    if (msgType === NET_MSG.PONG) {
      const pong = decodeNetPong(bytes);
      if (pong) {
        const sentAt = this.pendingPings.get(pong.seq);
        if (sentAt !== undefined) {
          this.pendingPings.delete(pong.seq);
          this.pongsReceived++;
          const sampleRtt = Math.max(0, this.nowMs() - sentAt);
          if (this.lastRtt !== null) {
            const diff = Math.abs(sampleRtt - this.lastRtt);
            this.jitterMs = this.jitterMs * 0.75 + diff * 0.25;
          }
          this.lastRtt = sampleRtt;
          this.rttMs = this.rttMs > 0 ? (this.rttMs * 0.75 + sampleRtt * 0.25) : sampleRtt;
          this.recordPingOutcome(true);
          this.emitMetrics();
        }
      }
      return true;
    }

    if (msgType === NET_MSG.WORLD_SNAPSHOT) {
      const snap = decodeWorldSnapshot(bytes, this.resolveBaseline);
      if (snap?.missingBaseline) {
        if (snap.serverTick > this.latestDecodedSnapshotTick) {
          // Request a full keyframe on the next input batch.
          this.lastSnapshotTick = 0;
          this.snapshotsMissed++;
        }
        return true;
      }
      if (snap) {
        if (this.lastSnapshotTick > 0 && snap.serverTick > this.lastSnapshotTick + 2) {
          this.snapshotsMissed += Math.max(0, Math.round((snap.serverTick - this.lastSnapshotTick) / 2) - 1);
        }
        this.snapshotsReceived++;
        if (snap.serverTick > this.latestDecodedSnapshotTick) {
          this.latestDecodedSnapshotTick = snap.serverTick;
          this.lastSnapshotTick = snap.serverTick;
        }
        this.onSnapshot(snap);
      }
      return true;
    }

    if (msgType === NET_MSG.COMBAT_EVENT) {
      const packet = decodeCombatEvents(bytes);
      if (packet) {
        this.onCombatEvents(packet.events, packet.serverTick);
      }
      return true;
    }

    return true;
  }

  getMetrics() {
    return {
      transportMode: this.transportMode,
      rttMs: Math.round(this.rttMs),
      jitterMs: Number(this.jitterMs.toFixed(1)),
      packetLossPct: this.packetLossPct,
      snapshotsReceived: this.snapshotsReceived,
      snapshotsMissed: this.snapshotsMissed,
    };
  }

  emitMetrics() {
    this.onMetrics(this.getMetrics());
  }

  close() {
    this.closed = true;
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    if (this.webrtcTimer) { clearTimeout(this.webrtcTimer); this.webrtcTimer = null; }
    if (this.webrtcHardTimer) { clearTimeout(this.webrtcHardTimer); this.webrtcHardTimer = null; }
    if (this.webrtcDisconnectTimer) { clearTimeout(this.webrtcDisconnectTimer); this.webrtcDisconnectTimer = null; }
    try { this.fastDc?.close(); } catch {}
    try { this.eventsDc?.close(); } catch {}
    try { this.pc?.close(); } catch {}
    this.fastDc = null;
    this.eventsDc = null;
    this.pc = null;
    this.fastOpen = false;
    this.eventsOpen = false;
  }
}
