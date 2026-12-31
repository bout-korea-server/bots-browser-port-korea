/**
 * Native BOTS DirectSound Audio Engine (Milestone C6: Original Audio)
 *
 * Direct reverse-engineered port of DirectSound audio subsystem in bots.exe:
 * - 0x51caf0: Options sound sliders & millibel attenuation conversions.
 * - 0x452750: PlaySoundEffect category dispatch (0: BGM, 1: UI, 2: Game, 3: Voice/Stream).
 * - 0x4521f0: CreateGameEffect - parses Bots/script/sound.sct into 8 UI sound buffers.
 * - 0x451b80: CreateGamePlay - parses Bots/sound/sound.txt into 307 Game sound buffers.
 * - 0x4d9250: CSound::GetFreeBuffer - channel pool allocation & rand() % numBuffers voice stealing.
 * - 0x4529d0: 3D positional audio queue & min(distance) per-frame de-duplication.
 * - 0x452bf0: Positional distance falloff attenuation mB = -min(10000, distance).
 * - Gain formula: gain = 10^(mB / 2000) (linear 1.0 @ 0 mB, 0.316227766 @ -1000 mB, 0.0 @ -10000 mB).
 */

import { resolveAssetUrl } from './asset-cache.js';

export const NATIVE_SOUND_CATEGORIES = Object.freeze({
  BGM: 0,
  UI: 1,
  GAME: 2,
  VOICE: 3,
});

export const NATIVE_SOUND_MILLIBELS = Object.freeze({
  MUTE: -10000,
  BGM_DEFAULT: -1000, // -10 dB -> gain ~0.316227766
  FX_DEFAULT: 0,      // 0 dB -> gain 1.0
  MIN: -10000,
  MAX: 0,
});

export const MAX_AUDIO_DISTANCE = 10000;
export const DEFAULT_PAN_RADIUS = 1500;
export const DEFAULT_VOICES_PER_SOUND = 4;

/**
 * Converts DirectSound millibels (-10000 to 0) to linear Web Audio gain (0.0 to 1.0).
 * gain = 10^(mB / 2000)
 */
export function millibelsToGain(mb) {
  if (!Number.isFinite(mb) || mb <= -10000) return 0.0;
  if (mb >= 0) return 1.0;
  return Math.pow(10, mb / 2000);
}

/**
 * Converts linear gain (0.0 to 1.0) to DirectSound millibels (-10000 to 0).
 * mB = round(2000 * log10(gain))
 */
export function gainToMillibels(gain) {
  if (!Number.isFinite(gain) || gain <= 0.00001) return -10000;
  if (gain >= 1.0) return 0;
  return Math.max(-10000, Math.min(0, Math.round(2000 * Math.log10(gain))));
}

/**
 * Native DirectSound 3D distance attenuation curve (0x452c39):
 * mB = -min(10000, max(0, distance))
 * gain = 10^(mB / 2000)
 */
export function calculateDistanceGain(distance, maxRadius = MAX_AUDIO_DISTANCE) {
  if (distance === Infinity || distance >= maxRadius) return 0.0;
  if (!Number.isFinite(distance) || distance <= 0) return 1.0;
  const mb = -Math.min(maxRadius, distance);
  return millibelsToGain(mb);
}

/**
 * Calculates stereo pan (-1.0 to +1.0) from relative horizontal listener distance.
 */
export function calculateStereoPan(emitterX, emitterZ, listenerX, listenerZ, panRadius = DEFAULT_PAN_RADIUS) {
  if (!Number.isFinite(emitterX) || !Number.isFinite(listenerX)) return 0;
  const dx = emitterX - listenerX;
  const pan = dx / panRadius;
  return Math.max(-1.0, Math.min(1.0, pan));
}

/**
 * Parser for Bots/script/sound.sct audio event table.
 */
export function parseSoundSct(content) {
  if (typeof content !== 'string') return [];
  const entries = [];
  const lines = content.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';')) continue;
    const tokens = line.split(/\s+/);
    if (tokens.length >= 2) {
      const event = tokens[0].trim();
      const rawPath = tokens[1].trim();
      const normalizedPath = rawPath.replace(/\\/g, '/');
      const filename = normalizedPath.split('/').pop();
      entries.push({
        id: entries.length,
        event,
        path: normalizedPath,
        file: filename,
        category: NATIVE_SOUND_CATEGORIES.UI,
      });
    }
  }
  return entries;
}

/**
 * Parser for Bots/sound/sound.txt sound effect table.
 */
export function parseSoundTxt(content) {
  if (typeof content !== 'string') return [];
  const entries = [];
  const lines = content.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  // First line is declared count (307)
  const soundLines = lines.slice(1);
  for (let i = 0; i < soundLines.length; i++) {
    const rawPath = soundLines[i];
    const normalizedPath = rawPath.replace(/\\/g, '/');
    const filename = normalizedPath.split('/').pop();
    entries.push({
      id: i,
      rawPath,
      path: normalizedPath,
      file: filename,
      category: NATIVE_SOUND_CATEGORIES.GAME,
    });
  }
  return entries;
}

/**
 * Authoritative 8 UI sound events decoded from Bots/script/sound.sct (0x4521f0).
 */
export const UI_SOUND_EVENTS = Object.freeze([
  Object.freeze({ id: 0, event: 'BIG_BUTTON_CLICK', file: 'ui_001.wav', path: 'sound/ui_001.wav', category: 1 }),
  Object.freeze({ id: 1, event: 'SMALL_BUTTON_CLICK', file: 'ui_001.wav', path: 'sound/ui_001.wav', category: 1 }),
  Object.freeze({ id: 2, event: 'INVITE_FRIEND', file: 'ui_010.wav', path: 'sound/ui_010.wav', category: 1 }),
  Object.freeze({ id: 3, event: 'SUCCESS_UPGRADE', file: 'ui_020.wav', path: 'sound/ui_020.wav', category: 1 }),
  Object.freeze({ id: 4, event: 'LOAD_PARTS', file: 'ui_030.wav', path: 'sound/ui_030.wav', category: 1 }),
  Object.freeze({ id: 5, event: 'LOAD_ACCESORY', file: 'ui_031.wav', path: 'sound/ui_031.wav', category: 1 }),
  Object.freeze({ id: 6, event: 'LOAD_SKILLPACK', file: 'ui_032.wav', path: 'sound/ui_032.wav', category: 1 }),
  Object.freeze({ id: 7, event: 'SUCCESS_BUY_ITEM', file: 'ui_033.wav', path: 'sound/ui_033.wav', category: 1 }),
]);

// The three successful Wear replies dispatch UI slots 4, 5 and 6.
export const EQUIP_UI_SOUND = Object.freeze({
  parts: 'LOAD_PARTS',
  gear: 'LOAD_ACCESORY',
  pack: 'LOAD_SKILLPACK',
});

/**
 * BGM tracks used in native client workflows.
 */
export const BGM_TRACKS = Object.freeze({
  login: Object.freeze({ file: 'bgm_login.wav', path: '/sound/bgm_login.wav', alias: 'login.wav', loop: true }),
  lobby: Object.freeze({ file: 'bgm_lobby.wav', path: '/sound/bgm_lobby.wav', alias: 'field_01.wav', loop: true }),
  room: Object.freeze({ file: 'bgm_room.wav', path: '/sound/bgm_room.wav', alias: 'room.wav', loop: true }),
  sector_opening: Object.freeze({ file: 'ui_play_count.wav', path: '/sound/ui_play_count.wav', alias: 'ui_play_count.wav', loop: false }),
  sector_playing: Object.freeze({ file: 'bgm_planet01.wav', path: '/sound/bgm_planet01.wav', alias: 'dungeon_01.wav', loop: true }),
  sector_win: Object.freeze({ file: 'bgm_win.wav', path: '/sound/bgm_win.wav', alias: 'win.wav', loop: false }),
  sector_lose: Object.freeze({ file: 'bgm_lose.wav', path: '/sound/bgm_lose.wav', alias: 'lose.wav', loop: false }),
});

/**
 * Starter character combat sound mapping for:
 * Type 0: Patch (hs)
 * Type 1: Ram (az)
 * Type 2: E-Zero (gr)
 */
export const STARTER_COMBAT_SOUND_MAPS = Object.freeze({
  0: Object.freeze({ // Patch (hs)
    walk: 0,      // hs_basic_walk.wav
    break: 1,     // hs_basic_break.wav
    jump: 2,      // hs_basic_jump.wav
    land: 3,      // hs_basic_land.wav
    attack1: 4,   // hs_basic_attack1.wav
    attack2: 5,   // hs_basic_attack2.wav
    attack3: 6,   // hs_basic_attack3.wav
    attack4: 7,   // hs_basic_attack4.wav
    airAttack: 19,// tpk_attack01.wav
    hit1: 9,      // hs_basic_hit1.wav
    hit2: 10,     // hs_basic_hit2.wav
    hitFinal: 11, // hs_basic_hitfinal.wav
    down: 12,     // hs_basic_down.wav
    downEnd: 13,  // hs_basic_downend.wav
    downBreath: 14,// hs_basic_downbreath.wav
    transBegin: 15,// hs_basic_trans_begin.wav
    transEnd: 16,  // hs_basic_trans_end.wav
    transLoop: 30, // hs_trans01_trans_begin.wav
    block: 115,    // hs_block01.wav
  }),
  1: Object.freeze({ // Ram (az)
    walk: 45,     // az_basic_run.wav
    break: 46,    // az_basic_break.wav
    jump: 47,     // az_basic_jump.wav
    land: 48,     // az_basic_land.wav
    attack1: 49,  // az_basic_attack1.wav
    attack2: 49,  // az_basic_attack1.wav
    attack3: 49,  // az_basic_attack1.wav
    attack4: 52,  // az_basic_finish.wav
    airAttack: 49,// az_basic_attack1.wav
    hit1: 53,     // az_basic_hit.wav
    hit2: 53,     // az_basic_hit.wav
    hitFinal: 54, // az_basic_hitfinish.wav
    down: 50,     // az_basic_down.wav
    downEnd: 51,  // az_basic_downend.wav
    transBegin: 68,// az_basic_trans1.wav
    transLoop: 69, // az_basic_trans2.wav
    transEnd: 67,  // az_trans01_trans2.wav
    block: 116,    // az_block01.wav
  }),
  2: Object.freeze({ // E-Zero (gr)
    walk: 117,    // gr_basic_walk.wav
    break: 1,     // hs_basic_break.wav
    jump: 2,      // hs_basic_jump.wav
    land: 3,      // hs_basic_land.wav
    attack1: 121, // gr_basic_attack1.wav
    attack2: 122, // gr_basic_attack2.wav
    attack3: 123, // gr_basic_attack3.wav
    attack4: 123, // gr_basic_attack3.wav
    airAttack: 123,// gr_basic_attack3.wav
    hit1: 124,    // gr_basic_hit1.wav
    hit2: 125,    // gr_basic_hit2.wav
    hitFinal: 126,// gr_basic_hit3.wav
    down: 127,    // gr_basic_down.wav
    downEnd: 13,  // hs_basic_downend.wav
    transBegin: 128,// gr_trans1.wav
    transLoop: 129, // gr_trans2.wav
    transEnd: 130,  // gr_trans3.wav
    block: 131,     // gr_block01.wav
  }),
});

export const MONSTER_SOUND_EFFECTS = Object.freeze({
  hits: Object.freeze([91, 99, 190]), // p01_bosshit1, p02_hit1, p03_hit01
  destroys: Object.freeze([70, 71, 72, 73, 74, 75]), // cm_destroy01..06
  bossDies: Object.freeze([109, 194]), // p02_bossdie, p03_die
  glassDowns: Object.freeze([196, 197, 198, 199]), // glass_down1..4
  coinDrop: 84, // col_drop1
  coinGet: 86,  // col_get
});

/**
 * Authoritative 307 game sounds catalog parsed from Bots/sound/sound.txt (0x451b80).
 */
export const DEFAULT_GAME_SOUNDS = Object.freeze([
  "hs_basic_walk.wav","hs_basic_break.wav","hs_basic_jump.wav","hs_basic_land.wav","hs_basic_attack1.wav",
  "hs_basic_attack2.wav","hs_basic_attack3.wav","hs_basic_attack4.wav","tpk_trans01.wav","hs_basic_hit1.wav",
  "hs_basic_hit2.wav","hs_basic_hitfinal.wav","hs_basic_down.wav","hs_basic_downend.wav","hs_basic_downbreath.wav",
  "hs_basic_trans_begin.wav","hs_basic_trans_end.wav","hs_trans01_walk.wav","hs_trans01_run.wav","tpk_attack01.wav",
  "hs_trans01_break2.wav","hs_trans01_jump.wav","hs_trans01_wait.wav","hs_trans01_attack1.wav","hs_trans01_attack2.wav",
  "hs_trans01_hit1.wav","hs_trans01_hit2.wav","hs_trans01_finish1.wav","hs_trans01_finish2.wav","hs_trans01_down.wav",
  "hs_trans01_trans_begin.wav","hs_uqtrans01_walk.wav","hs_uqtrans01_run.wav","hs_uqtrans01_break.wav","hs_uqtrans01_jump.wav",
  "hs_uqtrans01_wait.wav","hs_uqtrans01_waitbeep.wav","hs_uqtrans01_hit1.wav","hs_uqtrans01_hit2.wav","hs_uqtrans01_down.wav",
  "hs_uqtrans01_trans1.wav","hs_uqtrans01_trans2.wav","hs_uqtrans01_trans3.wav","hs_uqtrans01_trans4.wav","hs_trans01_land.wav",
  "az_basic_run.wav","az_basic_break.wav","az_basic_jump.wav","az_basic_land.wav","az_basic_attack1.wav",
  "az_basic_down.wav","az_basic_downend.wav","az_basic_finish.wav","az_basic_hit.wav","az_basic_hitfinish.wav",
  "az_trans01_run.wav","az_trans01_break.wav","az_trans01_land.wav","az_trans01_attack1.wav","az_trans01_attack2.wav",
  "az_trans01_finish.wav","az_trans01_hit1.wav","az_trans01_hit2.wav","az_trans01_hitfinish.wav","az_trans01_down.wav",
  "az_trans01_getup.wav","az_trans01_trans1.wav","az_trans01_trans2.wav","az_basic_trans1.wav","az_basic_trans2.wav",
  "cm_destroy01.wav","cm_destroy02.wav","cm_destroy03.wav","cm_destroy04.wav","cm_destroy05.wav",
  "cm_destroy06.wav","az_uqtrans01_run.wav","az_uqtrans01_wait.wav","az_uqtrans01_ignition.wav","az_uqtrans01_bfly.wav",
  "col_appear1.wav","col_appear2.wav","col_appear3.wav","col_drop1.wav","col_drop2.wav",
  "col_drop3.wav","col_get.wav","p01_beep01.wav","p01_beep02.wav","p01_beep03.wav",
  "p01_beep04.wav","p01_bosshit1.wav","p01_bosshit2.wav","p01_bosshit3.wav","p02_walk1.wav",
  "p02_walk2.wav","p02_steam.wav","p02_pick.wav","p02_pickdown.wav","p02_hit1.wav",
  "p02_hit2.wav","p02_die.wav","p02_swing.wav","p02_chainsaw.wav","p02_chainhit.wav",
  "p02_walk3.wav","p02_bosshit.wav","p02_bosshit1.wav","p02_bosshit2.wav","p02_bossdie.wav",
  "p02_scream.wav","cm_spark.wav","cm_elvstart.wav","cm_elvend.wav","cm_emer.wav",
  "hs_block01.wav","az_block01.wav","gr_basic_walk.wav","gr_basic_click1.wav","gr_basic_click2.wav",
  "gr_basic_click3.wav","gr_basic_attack1.wav","gr_basic_attack2.wav","gr_basic_attack3.wav","gr_basic_hit1.wav",
  "gr_basic_hit2.wav","gr_basic_hit3.wav","gr_basic_down.wav","gr_trans1.wav","gr_trans2.wav",
  "gr_trans3.wav","gr_block01.wav","gr_trans01_click1.wav","gr_trans01_click2.wav","gr_trans01_click3.wav",
  "gr_trans01_walk.wav","gr_trans01_attack1.wav","gr_trans01_attack2.wav","gr_trans01_attack3.wav","gr_trans01_attack4.wav",
  "gr_trans01_hit1.wav","gr_trans01_hit2.wav","gr_trans01_hit3.wav","gr_trans01_down.wav","pdi_life.wav",
  "pdi_res.wav","gr_trans02_hit1.wav","gr_trans02_hit2.wav","gr_trans02_hit3.wav","gr_trans03_click1.wav",
  "gr_trans03_click2.wav","gr_trans03_click3.wav","gr_trans03_attack1.wav","gr_trans03_attack2.wav","gr_trans03_attack3.wav",
  "gr_trans03_attack4.wav","gr_trans03_attack5.wav","gr_trans03_hit1.wav","gr_trans03_hit2.wav","gr_trans03_hit3.wav",
  "pdi_shells.wav","p03_growl01.wav","p03_growl02.wav","p03_growl03.wav","p03_growl04.wav",
  "p03_growl05.wav","p03_growl06.wav","p03_growl07.wav","p03_growl08.wav","p03_growl09.wav",
  "p03_growl10.wav","p03_growl11.wav","p03_growl12.wav","p03_growl13.wav","p03_growl14.wav",
  "p03_growl15.wav","p03_inferno.wav","p03_infernohit.wav","p03_swing01.wav","p03_swing02.wav",
  "p03_swing03.wav","p03_swing04.wav","p03_swing05.wav","p03_swing06.wav","p03_swing07.wav",
  "p03_swing08.wav","p03_swing09.wav","p03_swing10.wav","p03_swinghit01.wav","p03_chainsaw.wav",
  "p03_hit01.wav","p03_hit02.wav","p03_chew.wav","p03_swinghit02.wav","p03_die.wav",
  "p03_iyap.wav","glass_down1.wav","glass_down2.wav","glass_down3.wav","glass_down4.wav",
  "cm_barrier.wav","cm_climax.wav","cm_shortspark.wav","cm_laser.wav","train_bell1.wav",
  "train_bell2.wav","train_across.wav","train_hawl.wav","train_hawlup.wav","hs_trans_hit01.wav",
  "hs_trans_hit02.wav","cm_chark.wav","cm_missile01.wav","cm_missile02.wav","cm_missile03.wav",
  "cm_missile04.wav","p01_bosshit4.wav","cm_soryuhit01.wav","cm_soryu01.wav","cm_doljinwalk01.wav",
  "cm_doljinhit01.wav","cm_doljinwalk02.wav","cm_doljinhit02.wav","cm_doljinwalk03.wav","cm_doljinhit03.wav",
  "cm_chargeup.wav","hong_hit01.wav","hong_hit02.wav","hong_die.wav","p05_mech01.wav",
  "p05_mech02.wav","p05_mech03.wav","p05_shot.wav","p05_shothit.wav","p05_mech04.wav",
  "p05_rocket.wav","p05_steel01.wav","cm_destroy07.wav","p05_steel02.wav","tpk_wing.wav",
  "tpk_swordcase.wav","tpk_swing01.wav","tpk_swing02.wav","tpk_hit01.wav","tpk_impact.wav",
  "tpk_hawl01.wav","tpk_hawl02.wav","tpk_hawl03.wav","tpk_hawl04.wav","tpk_hawl05.wav",
  "tpk_hawl06.wav","tpk_hit02.wav","tpk_hit03.wav","tpk_walk01.wav","tpk_walk02.wav",
  "tpk_walk03.wav","tpk_walk04.wav","tpk_voice_w_01.wav","tpk_voice_w_02.wav","tpk_voice_w_03.wav",
  "tpk_voice_w_04.wav","tpk_voice_w_05.wav","tpk_voice_w_06.wav","tpk_voice_w_07.wav","tpk_voice_w_08.wav",
  "tpk_voice_w_09.wav","tpk_hit04.wav","tpk_hit05.wav","tpk_hit06.wav","tpk_swing03.wav",
  "tpk_swing04.wav","tpk_swing05.wav","tpk_hit07.wav","tpk_hit08.wav","tpk_hit09.wav",
  "tpk_lsswing01.wav","tpk_lsswing02.wav","tpk_lsswing03.wav","tpk_hit10.wav","tpk_hit11.wav",
  "tpk_hawl07.wav","tpk_cloakattack.wav","tpk_hit12.wav","tpk_hawl08.wav","tpk_impact02.wav",
  "tpk_hawl09.wav","tpk_hawl10.wav","tpk_swing06.wav","tpk_hit13.wav","tpk_hit14.wav",
  "tpk_hit15.wav","hs_trans01_break1.wav","tpk_voice_m_01.wav","tpk_voice_m_02.wav","tpk_voice_m_03.wav",
  "tpk_voice_m_04.wav","tpk_voice_m_05.wav","tpk_voice_m_06.wav","tpk_voice_m_07.wav","tpk_swing07.wav",
  "tpk_swing08.wav","tpk_hawl11.wav","tpk_hawl12.wav","tpk_hawl13.wav","tpk_hit16.wav",
  "tpk_inferno.wav","cm_kinbutton.wav"
]);

/**
 * In-memory Mock Web Audio Graph for fast Node unit test execution without browser/hardware.
 */
export class MockAudioNode {
  constructor(context) {
    this.context = context;
    this.connections = new Set();
  }
  connect(dest) {
    this.connections.add(dest);
    return dest;
  }
  disconnect(dest) {
    if (dest) this.connections.delete(dest);
    else this.connections.clear();
  }
}

export class MockAudioParam {
  constructor(defaultValue = 1) {
    this.value = defaultValue;
  }
  setValueAtTime(val, startTime = 0) {
    this.value = val;
  }
  linearRampToValueAtTime(val, endTime = 0) {
    this.value = val;
  }
}

export class MockGainNode extends MockAudioNode {
  constructor(context, initialGain = 1.0) {
    super(context);
    this.gain = new MockAudioParam(initialGain);
  }
}

export class MockStereoPannerNode extends MockAudioNode {
  constructor(context) {
    super(context);
    this.pan = new MockAudioParam(0);
  }
}

export class MockAudioBufferSourceNode extends MockAudioNode {
  constructor(context) {
    super(context);
    this.buffer = null;
    this.loop = false;
    this.playbackRate = new MockAudioParam(1);
    this.playing = false;
    this.startedAt = 0;
    this.stoppedAt = 0;
    this.onended = null;
  }
  start(when = 0) {
    this.playing = true;
    this.startedAt = when || this.context.currentTime;
  }
  stop(when = 0) {
    if (!this.playing) return;
    this.playing = false;
    this.stoppedAt = when || this.context.currentTime;
    if (typeof this.onended === 'function') {
      this.onended();
    }
  }
}

export class MockAudioContext {
  constructor() {
    this.currentTime = 0;
    this.state = 'running';
    this.destination = new MockAudioNode(this);
    this.listeners = [];
  }
  addEventListener(type, listener) {
    if (type === 'statechange') this.listeners.push(listener);
  }
  dispatchStateChange() {
    for (const listener of this.listeners) listener();
  }
  createGain() {
    return new MockGainNode(this);
  }
  createStereoPanner() {
    return new MockStereoPannerNode(this);
  }
  createBufferSource() {
    return new MockAudioBufferSourceNode(this);
  }
  async decodeAudioData(arrayBuffer) {
    return {
      duration: 1.0,
      length: 44100,
      sampleRate: 44100,
      numberOfChannels: 2,
    };
  }
  async resume() {
    this.state = 'running';
    this.dispatchStateChange();
  }
  async suspend() {
    this.state = 'suspended';
    this.dispatchStateChange();
  }
  async close() {
    this.state = 'closed';
    this.dispatchStateChange();
  }
}

/**
 * Channel Voice pool implementing DirectSound CSound::GetFreeBuffer concurrency
 * allocation and rand() % m_dwNumBuffers voice stealing (0x4d9250 / 0x4d9302).
 */
export class NativeVoicePool {
  constructor(context, masterNode, maxVoices = DEFAULT_VOICES_PER_SOUND, random = Math.random) {
    this.context = context;
    this.masterNode = masterNode;
    this.maxVoices = maxVoices;
    this.random = random;
    this.channels = [];
    for (let i = 0; i < maxVoices; i++) {
      this.channels.push({
        id: i,
        source: null,
        gainNode: null,
        pannerNode: null,
        playing: false,
        startedAt: 0,
      });
    }
  }

  /**
   * Finds an idle channel or steals one randomly via rand() % maxVoices (0x4d9250).
   */
  getFreeChannel() {
    // 1. First search for an idle channel (0x4d929a)
    for (const ch of this.channels) {
      if (!ch.playing) return { channel: ch, stolen: false };
    }
    // 2. All channels are playing -> steal a channel at rand() % maxVoices (0x4d9302)
    const stolenIdx = Math.floor(this.random() * this.maxVoices);
    const stolen = this.channels[stolenIdx];
    if (stolen.source) {
      try { stolen.source.stop(); } catch {}
      try { stolen.source.disconnect(); } catch {}
    }
    if (stolen.gainNode) {
      try { stolen.gainNode.disconnect(); } catch {}
    }
    if (stolen.pannerNode) {
      try { stolen.pannerNode.disconnect(); } catch {}
    }
    stolen.playing = false;
    stolen.source = null;
    stolen.gainNode = null;
    stolen.pannerNode = null;
    return { channel: stolen, stolen: true };
  }

  /**
   * Plays a buffer through a voice channel with given gain and pan.
   */
  play(buffer, { volume = 1.0, pan = 0, loop = false } = {}) {
    const { channel, stolen } = this.getFreeChannel();
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = !!loop;

    const currentTime = this.context.currentTime ?? 0;
    const gainNode = this.context.createGain();
    gainNode.gain.value = volume;
    if (typeof gainNode.gain.setValueAtTime === 'function') {
      gainNode.gain.setValueAtTime(volume, currentTime);
    }

    let pannerNode = null;
    if (typeof this.context.createStereoPanner === 'function') {
      pannerNode = this.context.createStereoPanner();
      pannerNode.pan.value = pan;
      if (typeof pannerNode.pan.setValueAtTime === 'function') {
        pannerNode.pan.setValueAtTime(pan, currentTime);
      }
      source.connect(gainNode);
      gainNode.connect(pannerNode);
      pannerNode.connect(this.masterNode);
    } else {
      source.connect(gainNode);
      gainNode.connect(this.masterNode);
    }

    channel.source = source;
    channel.gainNode = gainNode;
    channel.pannerNode = pannerNode;
    channel.playing = true;
    channel.startedAt = currentTime;

    source.onended = () => {
      if (channel.source === source) {
        channel.playing = false;
        try { source.disconnect(); } catch {}
        try { gainNode.disconnect(); } catch {}
        try { pannerNode?.disconnect(); } catch {}
      }
    };

    source.start(0);
    return { channel, stolen };
  }

  stopAll() {
    for (const ch of this.channels) {
      if (ch.source) {
        try { ch.source.stop(); } catch {}
        try { ch.source.disconnect(); } catch {}
      }
      if (ch.gainNode) {
        try { ch.gainNode.disconnect(); } catch {}
      }
      if (ch.pannerNode) {
        try { ch.pannerNode.disconnect(); } catch {}
      }
      ch.playing = false;
      ch.source = null;
      ch.gainNode = null;
      ch.pannerNode = null;
    }
  }

  getActiveCount() {
    return this.channels.filter(ch => ch.playing).length;
  }
}

/**
 * 3D positional audio frame queue with min(distance) de-duplication (0x4529d0).
 */
export class NativeAudioFrameQueue {
  constructor() {
    this.queue = new Map(); // soundId -> { emitterX, emitterY, emitterZ, minDistance, count }
  }

  enqueue(soundId, emitterPos, listenerPos) {
    if (!emitterPos || !listenerPos) return;
    const dx = emitterPos.x - listenerPos.x;
    const dy = (emitterPos.y ?? 0) - (listenerPos.y ?? 0);
    const dz = emitterPos.z - listenerPos.z;
    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);

    const existing = this.queue.get(soundId);
    if (!existing) {
      this.queue.set(soundId, {
        emitterX: emitterPos.x,
        emitterY: emitterPos.y ?? 0,
        emitterZ: emitterPos.z,
        minDistance: distance,
        count: 1,
      });
    } else {
      existing.count++;
      if (distance < existing.minDistance) {
        existing.minDistance = distance;
        existing.emitterX = emitterPos.x;
        existing.emitterY = emitterPos.y ?? 0;
        existing.emitterZ = emitterPos.z;
      }
    }
  }

  flush() {
    const entries = Array.from(this.queue.entries()).map(([soundId, data]) => ({ soundId, ...data }));
    this.queue.clear();
    return entries;
  }
}

export function compressedBgmStreamUrl(track) {
  const file = String(track?.file ?? '').trim();
  if (!/^bgm_[a-z0-9_.-]+\.wav$/i.test(file)) return null;
  return resolveAssetUrl(`/assets/audio/${file.replace(/\.wav$/i, '.mp3').toLowerCase()}`);
}

export function compressedSfxUrl(soundPath) {
  const base = String(soundPath ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  if (!/^[a-z0-9_.-]+\.wav$/i.test(base) || /^bgm_/i.test(base)) return null;
  return resolveAssetUrl(`/assets/audio/sfx/${base.replace(/\.wav$/i, '.mp3').toLowerCase()}`);
}

/**
 * BGM playback state machine tracking state transitions across game screens.
 */
export class NativeBgmManager {
  constructor(engine) {
    this.engine = engine;
    this.currentState = null;
    this.currentTrack = null;
    this.currentSource = null;
    this.previousState = null;
    this.played = false;
    this.blurPaused = false;
    this.generation = 0;
  }

  setBlurPaused(paused) {
    const source = this.currentSource;
    if (paused) {
      if (source?.streaming && source.element && !source.element.paused) {
        try { source.element.pause(); } catch {}
        this.blurPaused = true;
      }
    } else if (this.blurPaused) {
      this.blurPaused = false;
      if (source?.streaming && source.element && this.engine.bgmEnabled && !this.engine.isEffectivelyMuted()) {
        try {
          const playResult = source.element.play();
          if (playResult && typeof playResult.catch === 'function') playResult.catch(() => {});
        } catch {}
      }
    }
  }

  syncVolume() {
    if (this.currentSource?.setVolume) {
      this.currentSource.setVolume(this.engine.effectiveBgmVolume());
    }
  }

  /**
   * Sets BGM playback state: 'login' | 'lobby' | 'room' | 'sector_opening' | 'sector_playing' | 'sector_win' | 'sector_lose' | 'return'
   */
  async transition(state, trackOverride = null) {
    if (state === 'return') {
      state = this.previousState || 'room';
    }
    // Sector maps name their own BGM (map_planet.bin column 4).
    const track = trackOverride?.path ? trackOverride : BGM_TRACKS[state];
    if (!track) return;
    if (this.currentState !== state || this.currentTrack?.path !== track.path) {
      this.stopPlayback();
      this.previousState = this.currentState;
      this.currentState = state;
      this.currentTrack = track;
    }
    if (!this.engine.bgmEnabled || this.engine.isEffectivelyMuted() || this.played) return;
    // Do not fetch/decode uncompressed BGM WAVs while AudioContext is suspended
    // before the first user gesture; currentState/currentTrack stay pending for
    // unlock() -> startPendingBgm() to stream the compressed MP3 once running.
    if (this.engine.audioContext?.state !== 'running') return;
    const generation = ++this.generation;

    const streamUrl = this.engine.streamBgm ? compressedBgmStreamUrl(track) : null;
    if (streamUrl && this.engine.audioContext?.state === 'running') {
      try {
        const element = this.engine.createAudioElement(streamUrl);
        element.loop = !!track.loop;
        element.preload = 'auto';
        element.volume = this.engine.effectiveBgmVolume();
        const handle = {
          streaming: true,
          element,
          url: streamUrl,
          setVolume: v => {
            try { element.volume = Math.max(0, Math.min(1, v)); } catch {}
          },
          stop: () => {
            try { element.onended = null; } catch {}
            try { element.pause(); } catch {}
            try { element.removeAttribute?.('src'); element.src = ''; element.load?.(); } catch {}
          },
        };
        element.onended = () => {
          if (this.currentSource === handle) {
            this.currentSource = null;
          }
        };
        const playResult = element.play();
        if (playResult && typeof playResult.then === 'function') await playResult;
        if (generation !== this.generation || !this.engine.bgmEnabled || this.engine.isEffectivelyMuted() || this.engine.audioContext?.state !== 'running') {
          handle.stop();
          return;
        }
        this.currentSource = handle;
        this.played = true;
        return;
      } catch (err) {
        if (generation !== this.generation) return;
        // Autoplay restriction leaves pending until user gesture; media/404 falls back to WAV.
        if (err?.name === 'NotAllowedError') return;
      }
    }

    try {
      const buffer = await this.engine.loadSoundBuffer(track.path);
      // A browser AudioContext starts suspended until a user gesture. If it is
      // still suspended after the buffer loads, leave the state pending for the
      // statechange/unlock path instead of awaiting a resume that may never settle.
      if (!buffer || generation !== this.generation || this.engine.audioContext.state !== 'running') return;

      const source = this.engine.audioContext.createBufferSource();
      source.buffer = buffer;
      source.loop = !!track.loop;
      source.connect(this.engine.bgmGainNode);

      source.onended = () => {
        if (this.currentSource === source) {
          this.currentSource = null;
        }
      };

      source.start(0);
      this.currentSource = source;
      this.played = true;
    } catch {}
  }

  stopPlayback({preservePlayed=false}={}) {
    ++this.generation;
    this.blurPaused = false;
    if(!preservePlayed)this.played = false;
    const source = this.currentSource;
    this.currentSource = null;
    if (source) {
      try { source.stop(); } catch {}
    }
  }

  stop() {
    this.stopPlayback();
    this.currentState = null;
    this.currentTrack = null;
  }
}

/**
 * Complete Web Audio Native Sound Engine for BOTS.
 */
export class NativeAudioEngine {
  constructor({
    audioContext = null,
    fetchFn = null,
    random = Math.random,
    optionsManager = null,
    streamBgm = null,
    preferCompressedSfx = null,
    createAudioElement = null,
  } = {}) {
    this.audioContext = audioContext ?? (typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext) ? new (window.AudioContext || window.webkitAudioContext)() : new MockAudioContext());
    this.fetch = fetchFn ?? globalThis.fetch?.bind(globalThis);
    this.random = random;
    this.optionsManager = optionsManager;
    this.createAudioElement = createAudioElement ?? (url => {
      const el = new Audio(url);
      el.crossOrigin = 'anonymous';
      return el;
    });
    this.streamBgm = streamBgm ?? Boolean(createAudioElement || (typeof Audio === 'function' && typeof window !== 'undefined'));
    this.preferCompressedSfx = preferCompressedSfx ?? Boolean(typeof Audio === 'function' && typeof window !== 'undefined');

    // DirectSound Volumes & Options State
    this.bgmEnabled = true;
    this.fxEnabled = true;
    this.masterMuted = false;
    this.muteOnBlur = false;
    this.windowBlurred = false;
    this._detachLifecycle = null;
    this.masterVolume = 1.0;
    this.bgmVolumeGain = millibelsToGain(NATIVE_SOUND_MILLIBELS.BGM_DEFAULT); // ~0.316
    this.fxVolumeGain = millibelsToGain(NATIVE_SOUND_MILLIBELS.FX_DEFAULT);   // 1.0

    // Master Audio Graph
    const currentTime = this.audioContext.currentTime ?? 0;
    this.masterGainNode = this.audioContext.createGain();
    this.updateMasterGain();
    this.masterGainNode.connect(this.audioContext.destination);

    this.bgmGainNode = this.audioContext.createGain();
    this.bgmGainNode.gain.value = this.bgmVolumeGain;
    if (typeof this.bgmGainNode.gain.setValueAtTime === 'function') {
      this.bgmGainNode.gain.setValueAtTime(this.bgmVolumeGain, currentTime);
    }
    this.bgmGainNode.connect(this.masterGainNode);

    this.fxGainNode = this.audioContext.createGain();
    this.fxGainNode.gain.value = this.fxVolumeGain;
    if (typeof this.fxGainNode.gain.setValueAtTime === 'function') {
      this.fxGainNode.gain.setValueAtTime(this.fxVolumeGain, currentTime);
    }
    this.fxGainNode.connect(this.masterGainNode);

    // Buffers and Voice Pools
    this.soundBuffers = new Map();
    this.inFlightLoads = new Map();
    this.voicePools = new Map();
    this.gameSoundGeneration = 0;
    this.gameSoundCatalog = DEFAULT_GAME_SOUNDS.map((file, id) => ({
      id,
      file,
      path: `sound/${file}`,
      category: NATIVE_SOUND_CATEGORIES.GAME,
    }));
    this.frameQueue = new NativeAudioFrameQueue();
    this.bgmManager = new NativeBgmManager(this);
    const stateChange = () => this.handleAudioStateChange();
    if (this.audioContext?.addEventListener) this.audioContext.addEventListener('statechange', stateChange);
    else if (this.audioContext) this.audioContext.onstatechange = stateChange;

    // Sync options if manager supplied
    if (optionsManager) {
      this.applyOptions(optionsManager.settings ?? optionsManager);
    }
  }

  /**
   * Resumes the context for a UI sound requested during a gesture.
   */
  async resume() {
    if (this.audioContext?.state !== 'running' && this.audioContext?.state !== 'closed') {
      try { await this.audioContext.resume(); } catch { return false; }
    }
    return this.audioContext?.state === 'running';
  }

  /**
   * Starts the pending BGM state once the context is actually running.
   * The BGM manager discards superseded loads and completed one-shot tracks.
   */
  isEffectivelyMuted() {
    return Boolean(this.masterMuted || (this.muteOnBlur && this.windowBlurred));
  }

  startPendingBgm() {
    if (!this.bgmEnabled || this.isEffectivelyMuted() || !this.bgmManager.currentState || this.bgmManager.played) return false;
    void this.bgmManager.transition(this.bgmManager.currentState, this.bgmManager.currentTrack);
    return true;
  }

  effectiveBgmVolume() {
    if (this.isEffectivelyMuted() || !this.bgmEnabled) return 0;
    return Math.max(0, Math.min(1, this.masterVolume * this.bgmVolumeGain));
  }

  updateMasterGain() {
    const gain = this.isEffectivelyMuted() ? 0.0 : this.masterVolume;
    const currentTime = this.audioContext?.currentTime ?? 0;
    if (this.masterGainNode?.gain) {
      this.masterGainNode.gain.value = gain;
      if (typeof this.masterGainNode.gain.setValueAtTime === 'function') {
        this.masterGainNode.gain.setValueAtTime(gain, currentTime);
      }
    }
    this.bgmManager?.syncVolume?.();
    return gain;
  }

  syncEffectiveMute(wasEffectivelyMuted) {
    const nowMuted = this.isEffectivelyMuted();
    this.updateMasterGain();
    if (!wasEffectivelyMuted && nowMuted) {
      if (this.masterMuted) {
        this.bgmManager.stopPlayback({ preservePlayed: this.bgmManager.currentState === 'sector_win' || this.bgmManager.currentState === 'sector_lose' });
      } else {
        this.bgmManager.setBlurPaused(true);
      }
      for (const pool of this.voicePools.values()) {
        pool.stopAll();
      }
      this.frameQueue.flush();
    } else if (wasEffectivelyMuted && !nowMuted) {
      this.bgmManager.setBlurPaused(false);
      if (this.bgmEnabled) this.startPendingBgm();
    }
    return nowMuted;
  }

  setMasterMuted(muted) {
    const wasEffectivelyMuted = this.isEffectivelyMuted();
    this.masterMuted = Boolean(muted);
    this.syncEffectiveMute(wasEffectivelyMuted);
    return this.masterMuted;
  }

  setMuteOnBlur(enabled) {
    const wasEffectivelyMuted = this.isEffectivelyMuted();
    this.muteOnBlur = Boolean(enabled);
    this.syncEffectiveMute(wasEffectivelyMuted);
    return this.muteOnBlur;
  }

  setWindowBlurred(blurred) {
    const wasEffectivelyMuted = this.isEffectivelyMuted();
    this.windowBlurred = Boolean(blurred);
    this.syncEffectiveMute(wasEffectivelyMuted);
    return this.windowBlurred;
  }

  attachLifecycleListeners(win = typeof window !== 'undefined' ? window : null, doc = typeof document !== 'undefined' ? document : null) {
    this._detachLifecycle?.();
    this._detachLifecycle = null;
    if (!win && !doc) return () => {};
    const onBlur = () => this.setWindowBlurred(true);
    const onFocus = () => this.setWindowBlurred(Boolean(doc?.hidden));
    const onVisibility = () => this.setWindowBlurred(Boolean(doc?.hidden));
    win?.addEventListener?.('blur', onBlur);
    win?.addEventListener?.('focus', onFocus);
    doc?.addEventListener?.('visibilitychange', onVisibility);
    if (doc?.hidden) this.setWindowBlurred(true);
    const detach = () => {
      win?.removeEventListener?.('blur', onBlur);
      win?.removeEventListener?.('focus', onFocus);
      doc?.removeEventListener?.('visibilitychange', onVisibility);
      if (this._detachLifecycle === detach) this._detachLifecycle = null;
    };
    this._detachLifecycle = detach;
    return detach;
  }

  setMasterVolume(volume) {
    const numeric = Number(volume);
    this.masterVolume = Number.isFinite(numeric) ? Math.max(0, Math.min(1, numeric)) : 1.0;
    this.updateMasterGain();
    return this.masterVolume;
  }

  handleAudioStateChange() {
    if (this.audioContext?.state === 'running') this.startPendingBgm();
  }

  /**
   * Gesture unlock. Never awaits ctx.resume() behind a lock: a pointerdown
   * resume promise is not accepted by Chrome and can stay pending forever.
   * The statechange handler starts BGM the moment the context becomes running.
   */
  unlock() {
    const context = this.audioContext;
    if (!context) return false;
    if (context.state === 'running') {
      this.startPendingBgm();
      return true;
    }
    try {
      const resumed = context.resume();
      if (resumed && typeof resumed.then === 'function') {
        resumed.then(() => {
          if (this.audioContext.state === 'running') this.startPendingBgm();
        }).catch(() => {});
      }
    } catch {}
    return false;
  }

  /**
   * Applies options from COption / NativeOptionsManager.
   */
  applyOptions(options) {
    if (!options) return;
    const wasBgmEnabled = this.bgmEnabled;
    this.bgmEnabled = options.bgm !== 0;
    this.fxEnabled = options.fxSound !== 0;

    const bgmGain = this.bgmEnabled ? millibelsToGain(NATIVE_SOUND_MILLIBELS.BGM_DEFAULT) : 0.0;
    const fxGain = this.fxEnabled ? millibelsToGain(NATIVE_SOUND_MILLIBELS.FX_DEFAULT) : 0.0;

    this.bgmVolumeGain = bgmGain;
    this.fxVolumeGain = fxGain;

    const currentTime = this.audioContext.currentTime ?? 0;
    this.bgmGainNode.gain.value = bgmGain;
    if (typeof this.bgmGainNode.gain.setValueAtTime === 'function') {
      this.bgmGainNode.gain.setValueAtTime(bgmGain, currentTime);
    }

    this.fxGainNode.gain.value = fxGain;
    if (typeof this.fxGainNode.gain.setValueAtTime === 'function') {
      this.fxGainNode.gain.setValueAtTime(fxGain, currentTime);
    }

    if (options.muteOnBlur !== undefined) this.setMuteOnBlur(Boolean(options.muteOnBlur));
    if (wasBgmEnabled && !this.bgmEnabled) this.bgmManager.stopPlayback({preservePlayed:this.bgmManager.currentState==='sector_win'||this.bgmManager.currentState==='sector_lose'});
    if (!wasBgmEnabled && this.bgmEnabled) this.startPendingBgm();
    this.bgmManager?.syncVolume?.();
  }

  setBgmVolume(gain) {
    this.bgmVolumeGain = Math.max(0, Math.min(1, gain));
    const currentTime = this.audioContext.currentTime ?? 0;
    this.bgmGainNode.gain.value = this.bgmVolumeGain;
    if (typeof this.bgmGainNode.gain.setValueAtTime === 'function') {
      this.bgmGainNode.gain.setValueAtTime(this.bgmVolumeGain, currentTime);
    }
    this.bgmManager?.syncVolume?.();
  }

  setFxVolume(gain) {
    this.fxVolumeGain = Math.max(0, Math.min(1, gain));
    const currentTime = this.audioContext.currentTime ?? 0;
    this.fxGainNode.gain.value = this.fxVolumeGain;
    if (typeof this.fxGainNode.gain.setValueAtTime === 'function') {
      this.fxGainNode.gain.setValueAtTime(this.fxVolumeGain, currentTime);
    }
  }

  /**
   * Loads or returns cached AudioBuffer from URL/path.
   * Deduplicates simultaneous requests with in-flight promises.
   */
  async loadSoundBuffer(soundPath) {
    const key = soundPath.replace(/\\/g, '/');
    if (this.soundBuffers.has(key)) return this.soundBuffers.get(key);
    if (this.inFlightLoads?.has(key)) return this.inFlightLoads.get(key);

    if (!this.fetch) return null;
    const loadPromise = (async () => {
      const tryDecodeUrl = async targetUrl => {
        const res = await this.fetch(targetUrl);
        if (!res.ok) return null;
        const arrayBuffer = await res.arrayBuffer();
        return await this.audioContext.decodeAudioData(arrayBuffer);
      };
      try {
        const sfxMp3 = this.preferCompressedSfx ? compressedSfxUrl(key) : null;
        if (sfxMp3) {
          try {
            const decoded = await tryDecodeUrl(sfxMp3);
            if (decoded) {
              this.soundBuffers.set(key, decoded);
              return decoded;
            }
          } catch {}
        }
        const rawUrl = key.startsWith('/') ? key : (key.startsWith('sound/') ? `/${key}` : `/sound/${key}`);
        const audioBuffer = await tryDecodeUrl(resolveAssetUrl(rawUrl));
        if (!audioBuffer) return null;
        this.soundBuffers.set(key, audioBuffer);
        return audioBuffer;
      } catch {
        return null;
      }
    })();

    this.inFlightLoads.set(key, loadPromise);
    try {
      return await loadPromise;
    } finally {
      this.inFlightLoads.delete(key);
    }
  }

  getVoicePool(soundKey) {
    let pool = this.voicePools.get(soundKey);
    if (!pool) {
      pool = new NativeVoicePool(this.audioContext, this.fxGainNode, DEFAULT_VOICES_PER_SOUND, this.random);
      this.voicePools.set(soundKey, pool);
    }
    return pool;
  }

  preloadUiSounds() {
    const uniquePaths = [...new Set(UI_SOUND_EVENTS.map(e => e.path).filter(Boolean))];
    return Promise.all(uniquePaths.map(path => this.loadSoundBuffer(path).catch(() => null)));
  }

  /**
   * Plays a UI sound effect (Category 1, from sound.sct: 0..7).
   */
  async playUiSound(eventIdOrName) {
    if (!this.fxEnabled || this.isEffectivelyMuted()) return null;
    if (!await this.resume()) return null;
    let entry;
    if (typeof eventIdOrName === 'string') {
      entry = UI_SOUND_EVENTS.find(e => e.event === eventIdOrName);
    } else if (Number.isInteger(eventIdOrName)) {
      entry = UI_SOUND_EVENTS[eventIdOrName];
    }
    if (!entry) return null;

    const buffer = await this.loadSoundBuffer(entry.path);
    if (!buffer || !this.fxEnabled || this.isEffectivelyMuted() || this.audioContext.state !== 'running') return null;
    const pool = this.getVoicePool(entry.file);
    return pool.play(buffer, { volume: 1.0, pan: 0, loop: false });
  }

  /**
   * Plays a Game sound effect (Category 2, from sound.txt: 0..306).
   */
  async playGameSound(soundIdOrPath, { volume = 1.0, pan = 0, loop = false } = {}) {
    if (!this.fxEnabled || this.isEffectivelyMuted() || this.audioContext.state !== 'running') return null;
    const generation = this.gameSoundGeneration;
    let path;
    if (typeof soundIdOrPath === 'number') {
      path = this.gameSoundCatalog[soundIdOrPath]?.path || `sound/${soundIdOrPath}.wav`;
    } else {
      path = soundIdOrPath;
    }
    const buffer = await this.loadSoundBuffer(path);
    if (generation !== this.gameSoundGeneration) return null;
    if (!buffer || !this.fxEnabled || this.isEffectivelyMuted() || this.audioContext.state !== 'running') return null;
    const pool = this.getVoicePool(`game:${path}`);
    return pool.play(buffer, { volume, pan, loop });
  }

  stopGameSounds() {
    this.gameSoundGeneration++;
    this.frameQueue.flush();
    for (const [key, pool] of this.voicePools) {
      if (key.startsWith('game:')) pool.stopAll();
    }
  }

  /**
   * Queues a 3D positional game sound for the current simulation frame (0x4529d0).
   */
  queuePositionalGameSound(soundId, emitterPos, listenerPos) {
    if (!this.fxEnabled || this.isEffectivelyMuted()) return;
    this.frameQueue.enqueue(soundId, emitterPos, listenerPos);
  }

  /**
   * Flushes and plays queued positional sounds with min(distance) attenuation (0x452b20).
   */
  updateFrame(listenerPos = { x: 0, y: 0, z: 0 }) {
    if (!this.fxEnabled || this.isEffectivelyMuted()) return;
    const items = this.frameQueue.flush();
    const lx = listenerPos?.x ?? 0;
    const lz = listenerPos?.z ?? 0;
    for (const item of items) {
      const distanceGain = calculateDistanceGain(item.minDistance);
      if (distanceGain <= 0.00001) continue;
      const pan = calculateStereoPan(item.emitterX, item.emitterZ, lx, lz);
      this.playGameSound(item.soundId, { volume: distanceGain, pan, loop: false });
    }
  }

  /**
   * @deprecated Superseded in Sector/Battle/Base by `SectorMotionAudio` (BON/OBJ sound markers).
   * Kept for unit-test coverage of the legacy starter sound table.
   * Triggers audio for a player movement/combat animation transition.
   */
  triggerPlayerCombatGroup(previousGroup, nextGroup, starterType = 0) {
    if (!this.fxEnabled || this.isEffectivelyMuted() || previousGroup === nextGroup) return;
    const soundMap = STARTER_COMBAT_SOUND_MAPS[starterType] ?? STARTER_COMBAT_SOUND_MAPS[0];

    // Landing detection: transitioning from jump/air-attack groups back to grounded states (idle/walk/run)
    if ([4, 5, 6, 11, 12, 13].includes(previousGroup) && [0, 1, 2].includes(nextGroup)) {
      this.playGameSound(soundMap.land);
      return;
    }

    switch (nextGroup) {
      case 3: // run stop slide / brake
        this.playGameSound(soundMap.break);
        break;
      case 4: // stationary jump
      case 5: // walking jump
      case 6: // running jump (native moving-run jump, NOT land)
        this.playGameSound(soundMap.jump);
        break;
      case 7: // attack 1
        this.playGameSound(soundMap.attack1);
        break;
      case 8: // attack 2
        this.playGameSound(soundMap.attack2);
        break;
      case 9: // attack 3
        this.playGameSound(soundMap.attack3);
        break;
      case 10: // attack 4 / finisher
        this.playGameSound(soundMap.attack4);
        break;
      case 11: // air attack (stationary)
      case 12: // air attack (walking jump)
      case 13: // air attack (running jump)
        this.playGameSound(soundMap.airAttack);
        break;
      case 14: // dash attack / run attack
        this.playGameSound(soundMap.attack1);
        break;
      case 15: // light flinch
        this.playGameSound(soundMap.hit1);
        break;
      case 16: // heavy hit
        this.playGameSound(soundMap.hit2);
        break;
      case 17: // knockdown
      case 18:
        this.playGameSound(soundMap.down);
        break;
      case 20: // get up
      case 21:
        this.playGameSound(soundMap.downEnd);
        break;
      case 23: // transform activate / begin
        this.playGameSound(soundMap.transBegin);
        break;
      case 24: // transformed loop
        this.playGameSound(soundMap.transLoop);
        break;
      case 25: // transform revert / end
        this.playGameSound(soundMap.transEnd);
        break;
      case 27: // guard enter
      case 28: // guard hold
      case 31: // guard impact
        this.playGameSound(soundMap.block);
        break;
      default:
        break;
    }
  }

  /**
   * Dispatches combat feedback events to sound effects.
   */
  handleCombatEvents(events, listenerPos = { x: 0, y: 0, z: 0 }, starterType = 0) {
    if (!Array.isArray(events) || !events.length || !this.fxEnabled || this.isEffectivelyMuted()) return;
    const soundMap = STARTER_COMBAT_SOUND_MAPS[starterType] ?? STARTER_COMBAT_SOUND_MAPS[0];
    const lx = listenerPos?.x ?? 0;
    const ly = listenerPos?.y ?? 0;
    const lz = listenerPos?.z ?? 0;
    const position = evt => ({ x: evt.x ?? evt.enemyX ?? lx, y: evt.y ?? evt.enemyY ?? ly, z: evt.z ?? evt.enemyZ ?? lz });
    const enemyHitSound = evt => MONSTER_SOUND_EFFECTS.hits[Math.abs(evt.id ?? 0) % MONSTER_SOUND_EFFECTS.hits.length];
    const enemyDestroySound = evt => MONSTER_SOUND_EFFECTS.destroys[Math.abs(evt.id ?? 0) % MONSTER_SOUND_EFFECTS.destroys.length];

    for (const evt of events) {
      switch (evt.type) {
        case 'strike-enemy':
        case 'enemy-hit': {
          const enemyPos = position(evt);
          if (evt.guard) this.queuePositionalGameSound(soundMap.block ?? 115, enemyPos, listenerPos);
          else if (evt.hp <= 0 || evt.lethal) this.queuePositionalGameSound(enemyDestroySound(evt), enemyPos, listenerPos);
          else this.queuePositionalGameSound(enemyHitSound(evt), enemyPos, listenerPos);
          break;
        }
        case 'guard':
        case 'counter-guard':
        case 'enemy-guard-block':
          this.playGameSound(soundMap.block ?? 115);
          break;
        case 'enemy-strike':
          this.playGameSound(evt.guard ? (soundMap.block ?? 115) : (soundMap.hit1 ?? 9));
          break;
        case 'player-hit': {
          const heavy = evt.airborne || [17, 18, 19, 26, 41].includes(Number(evt.reaction));
          this.playGameSound(heavy ? (soundMap.hit2 ?? 10) : (soundMap.hit1 ?? 9));
          break;
        }
        case 'player-died':
          this.playGameSound(soundMap.down ?? 12);
          break;
        case 'enemy-projectile-hit':
        case 'enemy-projectile-impact':
          this.queuePositionalGameSound(enemyHitSound(evt), position(evt), listenerPos);
          break;
        case 'enemy-death':
        case 'block-cleanup':
        case 'sector-cleanup':
          this.queuePositionalGameSound(enemyDestroySound(evt), position(evt), listenerPos);
          break;
        case 'drop':
        case 'item-drop':
          this.queuePositionalGameSound(MONSTER_SOUND_EFFECTS.coinDrop, position(evt), listenerPos);
          break;
        default:
          break;
      }
    }
  }

  dispose() {
    this._detachLifecycle?.();
    this._detachLifecycle = null;
    this.bgmManager.stop();
    for (const pool of this.voicePools.values()) {
      pool.stopAll();
    }
    this.voicePools.clear();
    this.soundBuffers.clear();
    try { this.audioContext.close(); } catch {}
  }
}

// Global Singleton for browser tab lifecycle
let globalNativeAudio = null;

export function getGlobalNativeAudio(options = {}) {
  if (!globalNativeAudio) {
    globalNativeAudio = new NativeAudioEngine(options);
    // Browser autoplay policy: the first pointer/key gesture unlocks the
    // context. Keep the listeners (cheap) so a rejected resume can retry.
    if (typeof window !== 'undefined') {
      globalNativeAudio.attachLifecycleListeners(window, typeof document !== 'undefined' ? document : null);
      const unlock = () => { globalNativeAudio?.unlock?.(); };
      for (const event of ['click', 'pointerup', 'keydown', 'touchend']) {
        window.addEventListener(event, unlock, { passive: true });
      }
    }
  }
  return globalNativeAudio;
}
