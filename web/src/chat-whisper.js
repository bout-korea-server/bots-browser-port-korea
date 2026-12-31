import {koSystemMessage} from './ko-text.js';
export function eqCI(a, b) {
  return String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
}

export function extractBracketSender(text) {
  const m = /^\[([^\]]+)\]/.exec(String(text ?? ''));
  return m ? m[1].trim() : null;
}

const RESERVED_KEYS = new Set(['all', 'to everyone', 'whisper', 'guild']);

function isReservedLabel(name, extraLabels = []) {
  const key = String(name ?? '').trim().toLowerCase();
  if (!key || RESERVED_KEYS.has(key)) return true;
  for (const label of extraLabels) {
    if (label && key === String(label).trim().toLowerCase()) return true;
  }
  return false;
}

function messageSignature(entry) {
  if (!entry || typeof entry !== 'object') return '';
  return `${entry.whisper ? 'W' : entry.whisperError ? 'E' : entry.color ?? 0}|${entry.sender ?? ''}|${entry.recipient ?? ''}|${entry.text ?? ''}`;
}

function findOverlap(prev, next) {
  const max = Math.min(prev.length, next.length);
  for (let k = max; k > 0; k--) {
    let match = true;
    for (let i = 0; i < k; i++) {
      if (prev[prev.length - k + i] !== next[i]) {
        match = false;
        break;
      }
    }
    if (match) return k;
  }
  return 0;
}

export function createWhisperSession({ maxRecent = 10 } = {}) {
  let lastTarget = '';
  let recent = [];
  let prevMessageSigs = [];

  function recordPartner(name, ownName = '', extraLabels = []) {
    const clean = String(name ?? '').trim();
    if (!clean || isReservedLabel(clean, extraLabels)) return false;
    if (ownName && eqCI(clean, ownName)) return false;
    const key = clean.toLowerCase();
    recent = [clean, ...recent.filter(item => item.toLowerCase() !== key)].slice(0, maxRecent);
    lastTarget = clean;
    return true;
  }

  function ingestMessages(messages = [], { ownName = '', isBlocked = null, silent = false } = {}) {
    const list = Array.isArray(messages) ? messages : [];
    const nextSigs = list.map(messageSignature);
    const overlap = findOverlap(prevMessageSigs, nextSigs);
    prevMessageSigs = nextSigs;
    const added = list.slice(overlap);
    let newIncomingCount = 0;
    let latestSender = null;
    for (const entry of added) {
      if (!entry?.whisper) continue;
      if (isBlocked?.(entry)) continue;
      const sender = entry.sender || extractBracketSender(entry.text);
      if (sender && ownName && eqCI(sender, ownName)) {
        if (entry.recipient) recordPartner(entry.recipient, ownName);
      } else if (sender) {
        if (recordPartner(sender, ownName)) {
          latestSender = sender;
          if (!silent) newIncomingCount++;
        }
      }
    }
    return { newIncomingCount, latestSender };
  }

  function resetMessageHistory() {
    prevMessageSigs = [];
  }

  function reset() {
    lastTarget = '';
    recent = [];
    prevMessageSigs = [];
  }

  return {
    get lastTarget() { return lastTarget; },
    get recentPartners() { return [...recent]; },
    recordPartner,
    ingestMessages,
    resetMessageHistory,
    reset,
  };
}

export function parseChatCommand(rawText, { lastTarget = '', inGuild = false } = {}) {
  const raw = String(rawText ?? '');
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) {
    return { kind: 'plain', message: raw };
  }
  const match = /^\/([A-Za-z]+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  if (!match) {
    return { kind: 'plain', message: raw };
  }
  const cmd = match[1].toLowerCase();
  const rest = (match[2] ?? '').trim();

  if (cmd === 'w' || cmd === 'whisper') {
    if (!rest) {
      return { kind: 'error', message: '사용법: /w 캐릭터이름 메시지' };
    }
    const spaceIdx = rest.search(/\s/);
    if (spaceIdx < 0) {
      return { kind: 'target', mode: 'whisper', recipient: rest };
    }
    const recipient = rest.slice(0, spaceIdx).trim();
    const message = rest.slice(spaceIdx + 1).trim();
    if (!message) {
      return { kind: 'target', mode: 'whisper', recipient };
    }
    return { kind: 'send', mode: 'whisper', recipient, message };
  }

  if (cmd === 'r' || cmd === 'reply') {
    const target = String(lastTarget ?? '').trim();
    if (!target) {
      return { kind: 'error', message: '답장할 최근 귓속말이 없습니다.' };
    }
    if (!rest) {
      return { kind: 'target', mode: 'whisper', recipient: target };
    }
    return { kind: 'send', mode: 'whisper', recipient: target, message: rest };
  }

  if (cmd === 'all' || cmd === 'a') {
    if (!rest) {
      return { kind: 'target', mode: 'all', recipient: null };
    }
    return { kind: 'send', mode: 'all', recipient: null, message: rest };
  }

  if (cmd === 'g' || cmd === 'guild') {
    if (!inGuild) {
      return { kind: 'error', message: '길드에 가입한 후 길드 채팅을 이용해 주세요.' };
    }
    if (!rest) {
      return { kind: 'target', mode: 'guild', recipient: null };
    }
    return { kind: 'send', mode: 'guild', recipient: null, message: rest };
  }

  return { kind: 'plain', message: raw };
}

export function resolveLobbyRecipient(rawInput, { lastTarget = '', inGuild = false, labels = {} } = {}) {
  const everyone = labels.everyone ?? 'All';
  const whisper = labels.whisper ?? 'Whisper';
  const guild = labels.guild ?? 'Guild';
  const raw = String(rawInput ?? '').trim();
  if (!raw || eqCI(raw, everyone) || eqCI(raw, 'All') || eqCI(raw, 'To everyone')) {
    return { mode: 'all', recipient: null };
  }
  if (inGuild && (eqCI(raw, guild) || eqCI(raw, 'Guild'))) {
    return { mode: 'guild', recipient: null };
  }
  if (eqCI(raw, whisper) || eqCI(raw, 'Whisper')) {
    const fallback = String(lastTarget ?? '').trim();
    return { mode: 'whisper', recipient: fallback || null };
  }
  return { mode: 'whisper', recipient: raw };
}

export function buildChatRecipientOptions({
  ownName = '',
  inGuild = false,
  recentPartners = [],
  roomPlayers = [],
  friends = [],
  labels = {},
  playerColor = '#ffffff',
  maxFriends = 10,
} = {}) {
  const everyone = labels.everyone ?? 'All';
  const whisper = labels.whisper ?? 'Whisper';
  const guild = labels.guild ?? 'Guild';
  const options = [
    { id: 'all', kind: 'mode', label: everyone, color: '#ffffff', recipient: null },
    { id: 'whisper', kind: 'mode', label: whisper, color: '#4687ff', recipient: null },
  ];
  if (inGuild) {
    options.push({ id: 'guild', kind: 'mode', label: guild, color: '#00aa00', recipient: null });
  }
  const seen = new Set(options.map(opt => opt.label.toLowerCase()));
  const ownKey = String(ownName ?? '').trim().toLowerCase();
  const extraLabels = [everyone, whisper, guild];

  const addPlayer = name => {
    const clean = String(name ?? '').trim();
    const key = clean.toLowerCase();
    if (!clean || key === ownKey || seen.has(key) || isReservedLabel(clean, extraLabels)) return false;
    seen.add(key);
    options.push({
      id: `whisper:${clean}`,
      kind: 'player',
      label: clean,
      color: playerColor,
      recipient: clean,
    });
    return true;
  };

  for (const partner of recentPartners ?? []) {
    addPlayer(typeof partner === 'string' ? partner : partner?.name);
  }
  for (const player of roomPlayers ?? []) {
    addPlayer(typeof player === 'string' ? player : player?.name);
  }
  const friendList = [...(friends ?? [])].sort((a, b) => Number(Boolean(b?.online)) - Number(Boolean(a?.online)));
  let friendCount = 0;
  for (const friend of friendList) {
    const added = addPlayer(typeof friend === 'string' ? friend : friend?.name);
    if (added && ++friendCount >= maxFriends) break;
  }
  return options;
}

export function formatWhisperDisplay(entry, ownName = '') {
  const rawText = String(entry?.text ?? '');
  if(entry?.whisperError)return koSystemMessage(rawText);
  if (!entry?.whisper && entry?.color!==3) return rawText;
  const sender = String(entry.sender ?? extractBracketSender(rawText) ?? '').trim();
  const outgoing=Boolean(ownName&&sender&&eqCI(sender,ownName)&&entry.recipient);
  // Translate display prefixes only; keep packet text, sender and reply target intact.
  const tagged=rawText.match(/^\[([^\]]+)\]\s*(?:Whisper|귓속말)\s*:\s*/iu);
  const body=tagged?rawText.slice(tagged[0].length):rawText;
  if(outgoing)return `[${entry.recipient} 님에게] 귓속말 : ${body}`;
  if(sender)return `[${sender} 님에게서] 귓속말 : ${body}`;
  return rawText;
}

export function extractReplyTarget(entry, ownName = '') {
  if (!entry || entry.whisperError) return null;
  if (entry.color === 4 || entry.color === 8 || entry.color === 2 || entry.color === 'item-award') {
    return null;
  }
  const ownKey = String(ownName ?? '').trim().toLowerCase();
  const sender = String(entry.sender ?? extractBracketSender(entry.text) ?? '').trim();
  if (entry.whisper && entry.recipient && sender && ownKey && sender.toLowerCase() === ownKey) {
    return String(entry.recipient).trim() || null;
  }
  if (!sender) return null;
  if (ownKey && sender.toLowerCase() === ownKey) return null;
  return sender;
}

export function filterChatEntries(messages = [], filter = 'all') {
  if (filter === 'guild') {
    return messages.filter(m => m.color === 5 || m.color === 8);
  }
  if (filter === 'whisper') {
    return messages.filter(m => Boolean(m.whisper || m.whisperError));
  }
  return messages;
}
