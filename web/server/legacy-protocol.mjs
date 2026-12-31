/**
 * Supplied Bout Evolution server protocol, not a claim about bots.exe's wire format.
 * Sources: Server/dev-login/src/LoginServer/{LoginServerConnection,LoginServer,
 * ChannelServer}.java and Server/PROTOCOLO-OHKA.md. All network endpoints are loopback.
 * Numerical command IDs here are little-endian: wire F8 2A means commandId 0x2af8.
 */
import { createHash } from 'node:crypto';
import net from 'node:net';
import dgram from 'node:dgram';

export const COMMANDS = Object.freeze({ LOGIN: 0x2af8, LOGIN_REPLY: 0x2cec, CHANNELS: 0x2afa, CHANNELS_REPLY: 0x2cee });
export const LOGIN_FORMATS = Object.freeze(['ohka', 'legacy-md5']);

export class ProtocolError extends Error {
  constructor(code, message) { super(message); this.name = 'ProtocolError'; this.code = code; }
}

function integer(value, name, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) throw new ProtocolError('INVALID_INPUT', `${name} must be an integer from ${min} to ${max}`);
  return value;
}

function bytes(value, name = 'bytes') {
  if (!(value instanceof Uint8Array)) throw new ProtocolError('INVALID_INPUT', `${name} must be a Uint8Array`);
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
}

export function encodeFrame(commandId, payload = Buffer.alloc(0)) {
  integer(commandId, 'commandId', 0, 0xffff);
  payload = bytes(payload, 'payload');
  integer(payload.length, 'payload length', 0, 0xffff);
  const frame = Buffer.allocUnsafe(4 + payload.length);
  frame.writeUInt16LE(commandId, 0); frame.writeUInt16LE(payload.length, 2);
  payload.copy(frame, 4);
  return frame;
}

/** Incremental decoder: stores at most one partial frame, never assumes TCP message boundaries. */
export class FrameDecoder {
  constructor({ maxPayloadLength = 0xffff, maxFramesPerPush = 16384 } = {}) {
    this.maxPayloadLength = integer(maxPayloadLength, 'maxPayloadLength', 0, 0xffff);
    this.maxFramesPerPush = integer(maxFramesPerPush, 'maxFramesPerPush', 1, 65536);
    this.header = Buffer.alloc(4); this.headerUsed = 0; this.payload = null;
    this.payloadUsed = 0; this.failed = false;
  }
  get pendingBytes() { return this.headerUsed + this.payloadUsed; }
  push(chunk) {
    if (this.failed) throw new ProtocolError('DECODER_FAILED', 'Create a new decoder after a malformed stream');
    chunk = bytes(chunk);
    const frames = []; let offset = 0;
    try {
      while (offset < chunk.length || (this.headerUsed === 4 && this.payload?.length === 0)) {
        if (this.headerUsed < 4) {
          const count = Math.min(4 - this.headerUsed, chunk.length - offset);
          chunk.copy(this.header, this.headerUsed, offset, offset + count);
          this.headerUsed += count; offset += count;
          if (this.headerUsed < 4) break;
          const length = this.header.readUInt16LE(2);
          if (length > this.maxPayloadLength) throw new ProtocolError('FRAME_TOO_LARGE', 'Payload exceeds the configured frame limit');
          this.payload = Buffer.allocUnsafe(length); this.payloadUsed = 0;
        }
        const count = Math.min(this.payload.length - this.payloadUsed, chunk.length - offset);
        chunk.copy(this.payload, this.payloadUsed, offset, offset + count);
        this.payloadUsed += count; offset += count;
        if (this.payloadUsed !== this.payload.length) break;
        if (frames.length >= this.maxFramesPerPush) throw new ProtocolError('TOO_MANY_FRAMES', 'Too many frames in one input chunk');
        frames.push({ commandId: this.header.readUInt16LE(0), wireCommand: this.header.subarray(0, 2).toString('hex').toUpperCase(), payload: this.payload });
        this.headerUsed = 0; this.payload = null; this.payloadUsed = 0;
      }
      return frames;
    } catch (error) { this.failed = true; throw error; }
  }
  finish() {
    if (this.failed) throw new ProtocolError('DECODER_FAILED', 'Decoder failed');
    if (this.pendingBytes !== 0) throw new ProtocolError('TRUNCATED_FRAME', 'Connection ended inside a frame');
  }
}

function credentials(username, password) {
  // The existing server interpolates usernames into SQL. Keep this adapter's account names conservative.
  if (typeof username !== 'string' || !/^[A-Za-z0-9_]{1,21}$/.test(username)) throw new ProtocolError('INVALID_INPUT', 'Username must contain 1–21 ASCII letters, digits, or underscores');
  if (typeof password !== 'string' || password.length < 1 || password.length > 32 || /[^\x20-\x7e\xa0-\xff]/.test(password)) throw new ProtocolError('INVALID_INPUT', 'Password must contain 1–32 printable Latin-1 characters');
  return { usernameBytes: Buffer.from(username, 'latin1'), passwordBytes: Buffer.from(password, 'latin1') };
}

/** Explicit format only. Ohka trailer is a captured example; the supplied server ignores its eight bytes. */
export function buildLoginRequest({ username, password, format } = {}) {
  if (!LOGIN_FORMATS.includes(format)) throw new ProtocolError('INVALID_INPUT', 'Select login format: ohka or legacy-md5');
  const { usernameBytes, passwordBytes } = credentials(username, password);
  if (format === 'legacy-md5') {
    const digest = createHash('md5').update(passwordBytes).digest('hex');
    return Buffer.concat([Buffer.from('H'), usernameBytes, Buffer.from([0]), Buffer.from(digest, 'ascii'), Buffer.from([0])]);
  }
  const payload = Buffer.alloc(64);
  payload[0] = 0x48; usernameBytes.copy(payload, 1); passwordBytes.copy(payload, 23);
  Buffer.from('f200000001006402', 'hex').copy(payload, 56);
  return encodeFrame(COMMANDS.LOGIN, payload);
}

export function parseLoginResponse(frame) {
  if (frame.commandId !== COMMANDS.LOGIN_REPLY) throw new ProtocolError('UNEXPECTED_COMMAND', 'Expected login reply EC 2C');
  const payload = bytes(frame.payload, 'payload');
  if (payload.length !== 74 || payload[0] !== 1 || payload[1] !== 0) throw new ProtocolError('INVALID_LOGIN_REPLY', 'Expected the supplied server’s 74-byte login response');
  const code = payload[2];
  const statuses = { 0: 'success', 1: 'incorrect-password', 2: 'unknown-user', 3: 'banned', 6: 'already-logged-in' };
  return { ok: code === 0, status: statuses[code] ?? 'unknown-status', code, commandId: frame.commandId, wireCommand: 'EC2C' };
}

export function buildChannelListRequest() { return Buffer.from('fa2a02000100', 'hex'); }

export function parseChannelListResponse(datagram) {
  datagram = bytes(datagram, 'datagram');
  if (datagram.length !== 340 || datagram.readUInt16LE(0) !== COMMANDS.CHANNELS_REPLY || datagram.readUInt16LE(2) !== 336) throw new ProtocolError('INVALID_CHANNEL_REPLY', 'Expected a complete 340-byte EE 2C channel response');
  const channels = []; let emptySlots = 0;
  for (let slot = 0; slot < 12; slot++) {
    const start = 4 + slot * 26;
    const players = datagram.readUInt16LE(start);
    if (players === 0xffff) { emptySlots++; continue; }
    const nameBytes = datagram.subarray(start + 4, start + 26);
    const zero = nameBytes.indexOf(0);
    channels.push({ slot, players, minLevel: datagram[start + 2], maxLevel: datagram[start + 3], name: nameBytes.subarray(0, zero < 0 ? nameBytes.length : zero).toString('latin1') });
  }
  // Source emits four six-byte footer records; semantics are unknown and remain raw.
  return { channels, emptySlots, footerHex: datagram.subarray(316).toString('hex') };
}

function deadline(value) { return integer(value, 'timeoutMs', 20, 30000); }

/** Test/custom local runner factory. There is deliberately no host override. */
export function createLoopbackClient({ loginPort = 11000, channelPort = 11010 } = {}) {
  integer(loginPort, 'loginPort', 1, 65535); integer(channelPort, 'channelPort', 1, 65535);
  return {
    login({ username, password, format, timeoutMs = 3000 } = {}) {
      const request = buildLoginRequest({ username, password, format });
      deadline(timeoutMs);
      return new Promise((resolve, reject) => {
        let settled = false; let responseBytes = 0; let responseFrames = 0;
        const decoder = new FrameDecoder({ maxPayloadLength: 4096 });
        const socket = net.createConnection({ host: '127.0.0.1', port: loginPort });
        socket.setNoDelay?.(true);
        const timer = setTimeout(() => finish(new ProtocolError('TIMEOUT', 'Local login server did not reply before the deadline')), timeoutMs);
        function finish(error, result) {
          if (settled) return; settled = true; clearTimeout(timer);
          socket.destroy(); request.fill(0);
          if (error) reject(error); else resolve(result);
        }
        socket.on('connect', () => socket.write(request));
        socket.on('error', () => finish(new ProtocolError('CONNECTION_FAILED', 'Cannot connect to the local login server')));
        socket.on('data', chunk => {
          try {
            responseBytes += chunk.length;
            if (responseBytes > 65536) throw new ProtocolError('RESPONSE_TOO_LARGE', 'Local login response exceeded its byte budget');
            for (const frame of decoder.push(chunk)) {
              responseFrames++;
              if (responseFrames > 64) throw new ProtocolError('TOO_MANY_FRAMES', 'Local login response exceeded its frame budget');
              if (frame.commandId === COMMANDS.LOGIN_REPLY) { finish(null, parseLoginResponse(frame)); return; }
              if (frame.commandId !== 0 || frame.payload.length !== 0) throw new ProtocolError('UNEXPECTED_COMMAND', 'Unexpected frame before local login response');
            }
          } catch (error) { finish(error); }
        });
        socket.on('end', () => {
          if (settled) return;
          try { decoder.finish(); finish(new ProtocolError('MISSING_RESPONSE', 'Local login server closed without a login reply')); }
          catch (error) { finish(error); }
        });
        socket.on('close', () => { if (!settled) finish(new ProtocolError('MISSING_RESPONSE', 'Local login connection closed without a reply')); });
      });
    },
    discoverChannels({ timeoutMs = 3000 } = {}) {
      deadline(timeoutMs);
      return new Promise((resolve, reject) => {
        const socket = dgram.createSocket('udp4'); let settled = false;
        const timer = setTimeout(() => finish(new ProtocolError('TIMEOUT', 'Local channel discovery did not reply before the deadline')), timeoutMs);
        function finish(error, result) {
          if (settled) return; settled = true; clearTimeout(timer);
          try { socket.close(); } catch { /* Not yet bound after a startup failure. */ }
          if (error) reject(error); else resolve(result);
        }
        socket.on('error', () => finish(new ProtocolError('CONNECTION_FAILED', 'Cannot reach the local channel discovery service')));
        socket.on('message', datagram => {
          try { finish(null, parseChannelListResponse(datagram)); } catch (error) { finish(error); }
        });
        // A connected UDP socket accepts datagrams only from the fixed loopback peer.
        socket.connect(channelPort, '127.0.0.1', () => { if (!settled) socket.send(buildChannelListRequest()); });
      });
    },
  };
}

const local = createLoopbackClient();
export function loginLocal(options) { return local.login(options); }
export function discoverChannelsLocal(options) { return local.discoverChannels(options); }
