const DEFAULT_ICE_SERVERS = [
  'stun:stun.l.google.com:19302',
  'stun:stun.cloudflare.com:3478',
];

function normalizeIceServerEntry(entry) {
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    return trimmed ? { urls: trimmed } : null;
  }
  if (!entry || typeof entry !== 'object') return null;
  const rawUrls = entry.urls ?? entry.url;
  let urls;
  if (Array.isArray(rawUrls)) {
    urls = rawUrls.map(u => (typeof u === 'string' ? u.trim() : '')).filter(Boolean);
    if (!urls.length) return null;
  } else if (typeof rawUrls === 'string') {
    const trimmed = rawUrls.trim();
    if (!trimmed) return null;
    urls = trimmed;
  } else {
    return null;
  }
  const normalized = { urls };
  if (typeof entry.username === 'string' && entry.username.length > 0) {
    normalized.username = entry.username;
  }
  const cred = typeof entry.credential === 'string' && entry.credential.length > 0
    ? entry.credential
    : typeof entry.password === 'string' && entry.password.length > 0
      ? entry.password
      : null;
  if (cred !== null) {
    normalized.credential = cred;
  }
  if (entry.credentialType === 'password' || entry.credentialType === 'oauth') {
    normalized.credentialType = entry.credentialType;
  }
  return normalized;
}

export function parseIceServers(envValue = process.env.BOTS_ICE_SERVERS) {
  if (Array.isArray(envValue)) {
    return envValue.map(normalizeIceServerEntry).filter(Boolean);
  }
  if (!envValue) return DEFAULT_ICE_SERVERS.map(urls => ({ urls }));
  if (typeof envValue === 'object') {
    const single = normalizeIceServerEntry(envValue);
    return single ? [single] : DEFAULT_ICE_SERVERS.map(urls => ({ urls }));
  }
  try {
    const parsed = JSON.parse(envValue);
    if (Array.isArray(parsed)) {
      const list = parsed.map(normalizeIceServerEntry).filter(Boolean);
      if (list.length || parsed.length === 0) return list;
    } else if (parsed && typeof parsed === 'object') {
      const single = normalizeIceServerEntry(parsed);
      if (single) return [single];
    }
  } catch {
    // Allow comma-separated URLs
    const list = String(envValue)
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
      .map(urls => ({ urls }));
    if (list.length) return list;
  }
  return DEFAULT_ICE_SERVERS.map(urls => ({ urls }));
}

export function toNdcIceServers(iceServers) {
  if (!Array.isArray(iceServers)) return [];
  const out = [];
  for (const raw of iceServers) {
    const entry = normalizeIceServerEntry(raw);
    if (!entry) continue;
    const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
    for (const url of urls) {
      if (entry.username && entry.credential) {
        const colonIdx = url.indexOf(':');
        if (colonIdx > 0) {
          const scheme = url.slice(0, colonIdx);
          const rest = url.slice(colonIdx + 1);
          const queryIdx = rest.indexOf('?');
          const hostPart = queryIdx >= 0 ? rest.slice(0, queryIdx) : rest;
          if (!hostPart.includes('@')) {
            out.push(`${scheme}:${entry.username}:${entry.credential}@${rest}`);
            continue;
          }
        }
      }
      out.push(url);
    }
  }
  return out;
}

/**
 * Node-side WebRTC DataChannel gateway backed by node-datachannel, providing an
 * unreliable/unordered channel ('fast') for snapshots & inputs plus an ordered channel
 * ('events'), with automatic fallback to TCP_NODELAY WebSocket binary frames.
 */
export class WebRtcGateway {
  constructor({
    enabled = process.env.BOTS_DISABLE_WEBRTC !== '1',
    iceServers = parseIceServers(),
    portRangeBegin = process.env.BOTS_WEBRTC_PORT_MIN ? Number(process.env.BOTS_WEBRTC_PORT_MIN) : undefined,
    portRangeEnd = process.env.BOTS_WEBRTC_PORT_MAX ? Number(process.env.BOTS_WEBRTC_PORT_MAX) : undefined,
    connectTimeoutMs = 15_000,
    onBinaryMessage = () => {},
    sendSignal = () => {},
    sendWsBinary = () => {},
  } = {}) {
    this.enabled = Boolean(enabled);
    this.iceServers = parseIceServers(iceServers);
    this.portRangeBegin = Number.isInteger(portRangeBegin) && portRangeBegin > 0 ? portRangeBegin : undefined;
    this.portRangeEnd = Number.isInteger(portRangeEnd) && portRangeEnd > 0 ? portRangeEnd : undefined;
    this.connectTimeoutMs = Number.isFinite(connectTimeoutMs) && connectTimeoutMs >= 0 ? connectTimeoutMs : 15_000;
    this.onBinaryMessage = onBinaryMessage;
    this.sendSignal = sendSignal;
    this.sendWsBinary = sendWsBinary;

    this.ndc = null;
    this.ndcLoadPromise = null;
    this.ndcLoadFailed = false;
    this.ndcCleanedUp = false;
    this.peers = new Map(); // peer -> { pc, fastDc, eventsDc, closed, connectTimer }
    this.peerEpochs = new WeakMap(); // peer -> monotonic offer/close epoch
    this.nextId = 1;
    this.closed = false;
  }

  async ensureLibrary() {
    if (!this.enabled || this.closed || this.ndcLoadFailed) return null;
    if (this.ndc) return this.ndc;
    if (!this.ndcLoadPromise) {
      this.ndcLoadPromise = import('node-datachannel')
        .then(mod => {
          const lib = mod?.default ?? mod;
          if (!lib?.PeerConnection) {
            this.ndcLoadFailed = true;
            return null;
          }
          if (this.closed) {
            if (!this.ndcCleanedUp) {
              this.ndcCleanedUp = true;
              try { lib.cleanup?.(); } catch {}
            }
            return null;
          }
          this.ndc = lib;
          return lib;
        })
        .catch(() => {
          this.ndcLoadFailed = true;
          return null;
        });
    }
    return this.ndcLoadPromise;
  }

  getClientIceConfig() {
    return {
      webrtcEnabled: this.enabled && !this.ndcLoadFailed,
      iceServers: this.iceServers.map(s => ({
        ...s,
        urls: Array.isArray(s.urls) ? [...s.urls] : s.urls,
      })),
    };
  }

  async handleSignal(peer, msg) {
    if (!this.enabled || this.closed || !peer || !msg || peer.socket?.destroyed) return false;
    let offerEpoch = null;
    if (msg.type === 'webrtc-offer') {
      if (typeof msg.sdp !== 'string' || !msg.sdp) return false;
      offerEpoch = (this.peerEpochs.get(peer) ?? 0) + 1;
      this.peerEpochs.set(peer, offerEpoch);
    }
    const ndc = await this.ensureLibrary();
    if (this.closed || peer.socket?.destroyed) {
      return false;
    }
    if (!ndc) {
      this.sendSignal(peer, { type: 'webrtc-unavailable' });
      return false;
    }

    if (msg.type === 'webrtc-offer') {
      if (this.peerEpochs.get(peer) !== offerEpoch) return false;
      this.disposePeerState(peer);

      const id = `srv-${this.nextId++}`;
      const pcConfig = { iceServers: toNdcIceServers(this.iceServers) };
      if (this.portRangeBegin && this.portRangeEnd && this.portRangeEnd >= this.portRangeBegin) {
        pcConfig.portRangeBegin = this.portRangeBegin;
        pcConfig.portRangeEnd = this.portRangeEnd;
      }

      const pc = new ndc.PeerConnection(id, pcConfig);
      const state = { pc, fastDc: null, eventsDc: null, closed: false, connectTimer: null };
      this.peers.set(peer, state);

      const clearConnectTimer = () => {
        if (state.connectTimer) {
          clearTimeout(state.connectTimer);
          state.connectTimer = null;
        }
      };

      if (this.connectTimeoutMs > 0) {
        state.connectTimer = setTimeout(() => {
          state.connectTimer = null;
          if (this.peers.get(peer) === state && !state.fastDc?.isOpen?.() && !state.eventsDc?.isOpen?.()) {
            this.closePeer(peer);
          }
        }, this.connectTimeoutMs);
        state.connectTimer.unref?.();
      }

      pc.onLocalDescription((sdp, descType) => {
        if (state.closed || this.closed || peer.socket?.destroyed) return;
        this.sendSignal(peer, { type: 'webrtc-answer', sdp, descType: descType ?? 'answer' });
      });

      pc.onLocalCandidate((candidate, mid) => {
        if (state.closed || this.closed || peer.socket?.destroyed) return;
        if (candidate) {
          this.sendSignal(peer, { type: 'webrtc-ice', candidate, mid: mid ?? '0' });
        }
      });

      pc.onDataChannel(dc => {
        if (state.closed || this.closed || peer.socket?.destroyed) {
          try { dc.close(); } catch {}
          return;
        }
        const label = dc.getLabel?.() ?? '';
        if (label === 'fast') {
          if (state.fastDc && state.fastDc !== dc) {
            try { state.fastDc.close?.(); } catch {}
          }
          state.fastDc = dc;
        } else if (label === 'events') {
          if (state.eventsDc && state.eventsDc !== dc) {
            try { state.eventsDc.close?.(); } catch {}
          }
          state.eventsDc = dc;
        } else {
          try { dc.close?.(); } catch {}
          return;
        }
        clearConnectTimer();
        dc.onMessage(payload => {
          if (state.closed || this.closed || peer.socket?.destroyed) return;
          if (typeof payload === 'string') return;
          const bytes = payload instanceof Uint8Array ? payload : new Uint8Array(payload);
          if (bytes.byteLength > 8192) return;
          const now = Date.now();
          if (!state.msgWindowStart || now - state.msgWindowStart >= 1000) {
            state.msgWindowStart = now;
            state.msgCount = 0;
          }
          if (++state.msgCount > 240) return;
          this.onBinaryMessage(peer, bytes);
        });
        dc.onClosed(() => {
          if (state.fastDc === dc) state.fastDc = null;
          if (state.eventsDc === dc) state.eventsDc = null;
        });
      });

      pc.onStateChange(pcState => {
        if (pcState === 'connected') {
          clearConnectTimer();
          if (state.disconnectTimer) {
            clearTimeout(state.disconnectTimer);
            state.disconnectTimer = null;
          }
        } else if (pcState === 'disconnected') {
          if (!state.disconnectTimer && this.peers.get(peer) === state) {
            state.disconnectTimer = setTimeout(() => {
              state.disconnectTimer = null;
              if (this.peers.get(peer) === state) this.closePeer(peer);
            }, 3000);
            state.disconnectTimer.unref?.();
          }
        } else if (pcState === 'failed' || pcState === 'closed') {
          if (this.peers.get(peer) === state) {
            this.closePeer(peer);
          }
        }
      });

      try {
        pc.setRemoteDescription(msg.sdp, msg.descType ?? 'offer');
      } catch {
        this.disposePeerState(peer);
        return false;
      }
      return true;
    }

    if (msg.type === 'webrtc-ice') {
      const state = this.peers.get(peer);
      if (!state || state.closed || !msg.candidate) return false;
      try {
        state.pc.addRemoteCandidate(msg.candidate, msg.mid ?? '0');
        return true;
      } catch {
        return false;
      }
    }

    return false;
  }

  isFastReady(peer) {
    const state = this.peers.get(peer);
    return Boolean(state && !state.closed && state.fastDc?.isOpen?.());
  }

  sendFast(peer, bytes) {
    if (!peer || !bytes) return false;
    const state = this.peers.get(peer);
    if (state && !state.closed && state.fastDc?.isOpen?.()) {
      try {
        // Drop redundant unreliable packets when peer send buffer backs up
        if ((state.fastDc.bufferedAmount?.() ?? 0) > 32768) return false;
        const view = bytes instanceof Buffer ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return Boolean(state.fastDc.sendMessageBinary(view));
      } catch {
        // Fall through to WS fallback
      }
    }
    if ((peer.socket?.writableLength ?? 0) > 16384) {
      return false;
    }
    return Boolean(this.sendWsBinary(peer, bytes));
  }

  sendReliable(peer, bytes) {
    if (!peer || !bytes) return false;
    const state = this.peers.get(peer);
    if (state && !state.closed && state.eventsDc?.isOpen?.()) {
      try {
        const view = bytes instanceof Buffer ? bytes : Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return Boolean(state.eventsDc.sendMessageBinary(view));
      } catch {
        // Fall through to WS fallback
      }
    }
    return Boolean(this.sendWsBinary(peer, bytes));
  }

  disposePeerState(peer) {
    const state = this.peers.get(peer);
    if (!state) return;
    this.peers.delete(peer);
    state.closed = true;
    if (state.connectTimer) {
      clearTimeout(state.connectTimer);
      state.connectTimer = null;
    }
    if (state.disconnectTimer) {
      clearTimeout(state.disconnectTimer);
      state.disconnectTimer = null;
    }
    try { state.fastDc?.close?.(); } catch {}
    try { state.eventsDc?.close?.(); } catch {}
    try { state.pc?.close?.(); } catch {}
  }

  closePeer(peer) {
    if (peer && typeof peer === 'object') {
      this.peerEpochs.set(peer, (this.peerEpochs.get(peer) ?? 0) + 1);
    }
    this.disposePeerState(peer);
  }

  close() {
    this.closed = true;
    for (const peer of [...this.peers.keys()]) {
      this.closePeer(peer);
    }
    if (this.ndc && !this.ndcCleanedUp) {
      this.ndcCleanedUp = true;
      try {
        this.ndc.cleanup?.();
      } catch {}
    }
  }
}
