import test from 'node:test';
import {SectorMotionAudio,sectorMotionSounds,sectorMotionContactSounds,sectorMotionLandingSounds,sectorObjectSounds} from '../src/sector-motion-audio.js';
import {SectorCombat} from '../src/sector-combat.js';
import {makeWorld,SectorSimulation,sectorModelFile} from '../src/sector-simulation.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  millibelsToGain,
  gainToMillibels,
  calculateDistanceGain,
  calculateStereoPan,
  parseSoundSct,
  parseSoundTxt,
  NATIVE_SOUND_CATEGORIES,
  NATIVE_SOUND_MILLIBELS,
  MAX_AUDIO_DISTANCE,
  DEFAULT_PAN_RADIUS,
  UI_SOUND_EVENTS,
  BGM_TRACKS,
  STARTER_COMBAT_SOUND_MAPS,
  MONSTER_SOUND_EFFECTS,
  DEFAULT_GAME_SOUNDS,
  MockAudioContext,
  NativeVoicePool,
  NativeAudioFrameQueue,
  NativeBgmManager,
  NativeAudioEngine,
} from '../src/native-audio.js';
import { createApp } from '../server.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '../..');

test('Sector selects swing and hit sounds from the active BON and exact contact frame',()=>{
  const asset=name=>JSON.parse(fs.readFileSync(path.join(REPO_ROOT,'assets/meshes',name+'.json'),'utf8'));
  const table=asset('sector-motion-sounds');
  const normal=asset('sector-hs'),transformed=asset('sector-hs-transformed'),npc=asset('sector-planet01_mon03');
  assert.deepEqual(sectorMotionSounds(table,normal,{group:7,frame:2}),[4]);
  assert.deepEqual(sectorMotionSounds(table,normal,{group:7,frame:4}),[]);
  assert.deepEqual(sectorMotionSounds(table,normal,{group:7,frame:4},true),[9]);
  assert.deepEqual(sectorMotionSounds(table,transformed,{group:7,frame:2},true),[25]);
  assert.deepEqual(sectorMotionSounds(table,npc,{group:16,frame:2}),[90]);
  assert.equal(DEFAULT_GAME_SOUNDS[9],'hs_basic_hit1.wav');
  const playback=new SectorMotionAudio(),pose={group:23,frameTime:0.033};
  assert.deepEqual(playback.step('player',table,normal,pose,1),[15]);
  assert.deepEqual(playback.step('player',table,normal,pose,1),[]);
  assert.deepEqual(playback.step('player',table,transformed,pose,2),[30]);
});

test('Sector suppresses repeated guard-hold cues for players and mercenaries',()=>{
  const asset=name=>JSON.parse(fs.readFileSync(path.join(REPO_ROOT,'assets/meshes',name+'.json'),'utf8'));
  const table=asset('sector-motion-sounds'),surge=asset('sector-az');
  assert.deepEqual(sectorMotionSounds(table,surge,{group:27,frame:0}),[]);
  assert.deepEqual(sectorMotionSounds(table,surge,{group:28,frame:0}),[116]);
  assert.deepEqual(sectorMotionSounds(table,surge,{group:28,frame:1}),[116]);
  assert.equal(DEFAULT_GAME_SOUNDS[116],'az_block01.wav');
  const playback=new SectorMotionAudio();
  const mercenary=asset('sector-base_cashmerc14');
  assert.deepEqual(sectorMotionSounds(table,mercenary,{group:28,frame:0}),[116]);
  for(let i=0;i<120;i++){
    const pose={group:28,frameTime:i*.033};
    assert.deepEqual(playback.step('player',table,surge,pose,1),[]);
    assert.deepEqual(playback.step(128,table,mercenary,pose,1),[]);
  }
  playback.step('player',table,surge,{group:29,frameTime:0},2);
  assert.deepEqual(playback.step('player',table,surge,{group:28,frameTime:.033},3),[]);
});

test('DirectSound millibel to linear gain conversions match native bots.exe formulas', () => {
  // 0 mB (0 dB) -> 1.0 (DirectSound full volume)
  assert.equal(millibelsToGain(0), 1.0);
  assert.equal(gainToMillibels(1.0), 0);

  // -1000 mB (-10 dB) -> 10^(-0.5) ~ 0.316227766 (bots.exe BGM default)
  const bgmGain = millibelsToGain(NATIVE_SOUND_MILLIBELS.BGM_DEFAULT);
  assert.ok(Math.abs(bgmGain - 0.316227766) < 1e-6);
  assert.equal(gainToMillibels(bgmGain), -1000);

  // -2000 mB (-20 dB) -> 10^(-1.0) = 0.1
  assert.ok(Math.abs(millibelsToGain(-2000) - 0.1) < 1e-6);
  assert.equal(gainToMillibels(0.1), -2000);

  // -6000 mB (-60 dB) -> 10^(-3.0) = 0.001
  assert.ok(Math.abs(millibelsToGain(-6000) - 0.001) < 1e-6);
  assert.equal(gainToMillibels(0.001), -6000);

  // -10000 mB (mute) -> 0.0
  assert.equal(millibelsToGain(-10000), 0.0);
  assert.equal(millibelsToGain(-15000), 0.0);
  assert.equal(gainToMillibels(0.0), -10000);
  assert.equal(gainToMillibels(0.000001), -10000);

  // Boundary and edge cases
  assert.equal(millibelsToGain(100), 1.0); // clamped to max
  assert.equal(millibelsToGain(NaN), 0.0);
  assert.equal(millibelsToGain(-Infinity), 0.0);
  assert.equal(gainToMillibels(1.5), 0);
  assert.equal(gainToMillibels(NaN), -10000);
});

test('DirectSound 3D distance falloff attenuation and stereo panning match bots.exe 0x452bf0', () => {
  // Emitter directly at listener -> max volume
  assert.equal(calculateDistanceGain(0), 1.0);
  assert.equal(calculateDistanceGain(-50), 1.0);

  // Distance 1000 units -> -1000 mB -> gain ~0.3162
  const gainAt1000 = calculateDistanceGain(1000);
  assert.ok(Math.abs(gainAt1000 - 0.316227766) < 1e-6);

  // Distance 2000 units -> -2000 mB -> gain 0.1
  const gainAt2000 = calculateDistanceGain(2000);
  assert.ok(Math.abs(gainAt2000 - 0.1) < 1e-6);

  // Distance >= 10000 units (MAX_AUDIO_DISTANCE) -> 0.0 (silent)
  assert.equal(calculateDistanceGain(MAX_AUDIO_DISTANCE), 0.0);
  assert.equal(calculateDistanceGain(15000), 0.0);
  assert.equal(calculateDistanceGain(Infinity), 0.0);
  assert.equal(calculateDistanceGain(NaN), 1.0);

  // Stereo pan: dx / panRadius clamped to [-1.0, 1.0]
  assert.equal(calculateStereoPan(100, 0, 100, 0), 0.0); // Center
  assert.equal(calculateStereoPan(750, 0, 0, 0), 0.5);   // Half right (750 / 1500)
  assert.equal(calculateStereoPan(-750, 0, 0, 0), -0.5); // Half left (-750 / 1500)
  assert.equal(calculateStereoPan(1500, 0, 0, 0), 1.0);  // Full right
  assert.equal(calculateStereoPan(-1500, 0, 0, 0), -1.0);// Full left
  assert.equal(calculateStereoPan(3000, 0, 0, 0), 1.0);  // Clamped max
  assert.equal(calculateStereoPan(-3000, 0, 0, 0), -1.0);// Clamped min
  assert.equal(calculateStereoPan(NaN, 0, 0, 0), 0.0);
});

test('parseSoundSct decodes original assets/game-data/script/sound.sct audio event table', () => {
  const filePath = path.join(REPO_ROOT, 'assets/game-data/script/sound.sct');
  const content = fs.readFileSync(filePath, 'utf8');
  const events = parseSoundSct(content);

  assert.equal(events.length, 8);
  assert.deepEqual(events.map(e => e.event), [
    'BIG_BUTTON_CLICK',
    'SMALL_BUTTON_CLICK',
    'INVITE_FRIEND',
    'SUCCESS_UPGRADE',
    'LOAD_PARTS',
    'LOAD_ACCESORY',
    'LOAD_SKILLPACK',
    'SUCCESS_BUY_ITEM',
  ]);

  for (const item of events) {
    assert.equal(item.category, NATIVE_SOUND_CATEGORIES.UI);
    assert.ok(item.file.endsWith('.wav'));
    assert.ok(item.path.startsWith('sound/'));
  }

  // Edge cases
  assert.deepEqual(parseSoundSct(''), []);
  assert.deepEqual(parseSoundSct(null), []);
  assert.deepEqual(parseSoundSct('; comment\n\n; another comment'), []);
});

test('parseSoundTxt decodes original assets/game-data/sound/sound.txt sound effect catalog', () => {
  const filePath = path.join(REPO_ROOT, 'assets/game-data/sound/sound.txt');
  const content = fs.readFileSync(filePath, 'utf8');
  const sounds = parseSoundTxt(content);

  assert.equal(sounds.length, 307);
  assert.equal(sounds[0].id, 0);
  assert.equal(sounds[0].file, 'hs_basic_walk.wav');
  assert.equal(sounds[115].file, 'hs_block01.wav');
  assert.equal(sounds[306].file, 'cm_kinbutton.wav');

  for (const item of sounds) {
    assert.equal(item.category, NATIVE_SOUND_CATEGORIES.GAME);
    assert.ok(item.file.endsWith('.wav'));
    assert.ok(item.path.startsWith('sound/'));
  }

  // Match authoritative constants
  assert.equal(DEFAULT_GAME_SOUNDS.length, 307);
  for (let i = 0; i < 307; i++) {
    assert.equal(DEFAULT_GAME_SOUNDS[i], sounds[i].file);
  }

  // Edge cases
  assert.deepEqual(parseSoundTxt(''), []);
  assert.deepEqual(parseSoundTxt(null), []);
});

test('All 307 catalog sounds and 13 BGM/UI sounds exist on disk under web/assets/audio/', () => {
  const audioRoot = path.join(REPO_ROOT, 'web/assets/audio');
  const sfxDir = path.join(audioRoot, 'sfx');
  const existingFiles = new Set([
    ...fs.readdirSync(audioRoot).filter(f => f.toLowerCase().endsWith('.mp3')),
    ...fs.readdirSync(sfxDir).filter(f => f.toLowerCase().endsWith('.mp3')),
  ].map(f => f.toLowerCase()));

  const toMp3 = name => name.replace(/\.wav$/i, '.mp3').toLowerCase();

  // 307 game sounds
  for (const filename of DEFAULT_GAME_SOUNDS) {
    assert.ok(existingFiles.has(toMp3(filename)), `Missing game sound MP3: ${filename}`);
  }

  // 8 UI sound events
  for (const evt of UI_SOUND_EVENTS) {
    assert.ok(existingFiles.has(toMp3(evt.file)), `Missing UI sound MP3: ${evt.file}`);
  }

  // BGM tracks
  for (const track of Object.values(BGM_TRACKS)) {
    assert.ok(existingFiles.has(toMp3(track.file)), `Missing BGM track MP3: ${track.file}`);
  }
});

test('every catalog, UI and BGM WAV is standard PCM for browser decodeAudioData', t => {
  const soundDir = path.join(REPO_ROOT, 'Bots/sound');
  if (!fs.existsSync(soundDir)) return t.skip('raw WAVs omitted; MP3 audio bundled under web/assets/audio');
  const files = new Set([...DEFAULT_GAME_SOUNDS, ...UI_SOUND_EVENTS.map(event => event.file),
    ...Object.values(BGM_TRACKS).map(track => track.file)]);
  for (const filename of files) {
    const bytes = fs.readFileSync(path.join(soundDir, filename));
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', filename);
    assert.equal(bytes.toString('ascii', 8, 12), 'WAVE', filename);
    assert.equal(bytes.toString('ascii', 12, 16), 'fmt ', filename);
    assert.equal(bytes.readUInt16LE(20), 1, `${filename} wFormatTag must be PCM`);
  }
});

test('NativeVoicePool manages concurrency limits and CSound::GetFreeBuffer voice stealing', () => {
  const mockContext = new MockAudioContext();
  const masterNode = mockContext.createGain();
  let pseudoRand = 0.5; // Will pick Math.floor(0.5 * 4) = channel 2
  const pool = new NativeVoicePool(mockContext, masterNode, 4, () => pseudoRand);

  const mockBuffer = { duration: 1.0 };

  // Play 4 channels -> all 4 should be acquired without stealing
  const r1 = pool.play(mockBuffer);
  assert.equal(r1.stolen, false);
  assert.equal(r1.channel.id, 0);

  const r2 = pool.play(mockBuffer);
  assert.equal(r2.stolen, false);
  assert.equal(r2.channel.id, 1);

  const r3 = pool.play(mockBuffer);
  assert.equal(r3.stolen, false);
  assert.equal(r3.channel.id, 2);

  const r4 = pool.play(mockBuffer);
  assert.equal(r4.stolen, false);
  assert.equal(r4.channel.id, 3);
  assert.equal(pool.getActiveCount(), 4);

  // 5th play when all channels are busy -> voice stealing rand() % 4
  pseudoRand = 0.75; // Math.floor(0.75 * 4) = channel 3
  const r5 = pool.play(mockBuffer);
  assert.equal(r5.stolen, true);
  assert.equal(r5.channel.id, 3);
  assert.equal(pool.getActiveCount(), 4);

  // Stop all voices
  pool.stopAll();
  assert.equal(pool.getActiveCount(), 0);

  // Next play gets channel 0 without stealing
  const r6 = pool.play(mockBuffer);
  assert.equal(r6.stolen, false);
  assert.equal(r6.channel.id, 0);
  assert.equal(pool.getActiveCount(), 1);
});

test('NativeAudioFrameQueue performs 3D distance calculation and per-frame min(distance) de-duplication', () => {
  const queue = new NativeAudioFrameQueue();
  const listener = { x: 0, y: 0, z: 0 };

  // Enqueue sound 10 at distance 500
  queue.enqueue(10, { x: 500, y: 0, z: 0 }, listener);
  // Enqueue sound 10 at distance 200 (closer) -> should update minDistance and emitter pos
  queue.enqueue(10, { x: 200, y: 0, z: 0 }, listener);
  // Enqueue sound 10 at distance 800 (farther) -> should NOT replace minDistance
  queue.enqueue(10, { x: 800, y: 0, z: 0 }, listener);

  // Enqueue sound 20 at distance 300
  queue.enqueue(20, { x: 0, y: 0, z: 300 }, listener);

  // Edge case: null positions are ignored
  queue.enqueue(30, null, listener);
  queue.enqueue(30, { x: 0, y: 0, z: 0 }, null);

  const items = queue.flush();
  assert.equal(items.length, 2);

  const item10 = items.find(i => i.soundId === 10);
  assert.ok(item10);
  assert.equal(item10.minDistance, 200);
  assert.equal(item10.emitterX, 200);
  assert.equal(item10.count, 3);

  const item20 = items.find(i => i.soundId === 20);
  assert.ok(item20);
  assert.equal(item20.minDistance, 300);
  assert.equal(item20.count, 1);

  // Queue is cleared after flush
  assert.equal(queue.flush().length, 0);
});

test('NativeBgmManager executes native state transitions and return logic', async () => {
  const mockContext = new MockAudioContext();
  const engine = new NativeAudioEngine({
    audioContext: mockContext,
    fetchFn: async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    }),
  });

  const bgm = engine.bgmManager;

  // Initial state
  assert.equal(bgm.currentState, null);

  // Transition to login
  await bgm.transition('login');
  assert.equal(bgm.currentState, 'login');
  assert.equal(bgm.currentTrack.file, 'bgm_login.wav');
  assert.ok(bgm.currentSource);

  // Transition to lobby
  await bgm.transition('lobby');
  assert.equal(bgm.currentState, 'lobby');
  assert.equal(bgm.previousState, 'login');
  assert.equal(bgm.currentTrack.file, 'bgm_lobby.wav');

  // Transition to room
  await bgm.transition('room');
  assert.equal(bgm.currentState, 'room');
  assert.equal(bgm.previousState, 'lobby');

  // Transition to sector opening
  await bgm.transition('sector_opening');
  assert.equal(bgm.currentState, 'sector_opening');
  assert.equal(bgm.currentTrack.file, 'ui_play_count.wav');

  // Transition to sector combat
  await bgm.transition('sector_playing');
  assert.equal(bgm.currentState, 'sector_playing');
  assert.equal(bgm.currentTrack.file, 'bgm_planet01.wav');

  // Transition to sector win
  await bgm.transition('sector_win');
  assert.equal(bgm.currentState, 'sector_win');
  assert.equal(bgm.currentTrack.file, 'bgm_win.wav');
  const victory=bgm.currentSource;
  assert.equal(victory.loop,false);
  victory.onended();
  await bgm.transition('sector_win');
  assert.equal(bgm.currentSource,null,'result screen does not replay the win track');

  // Transition to return -> returns to previous state (sector_playing)
  await bgm.transition('return');
  assert.equal(bgm.currentState, 'sector_playing');

  // Stop BGM
  bgm.stop();
  assert.equal(bgm.currentState, null);
  assert.equal(bgm.currentSource, null);

  engine.dispose();
});

test('NativeAudioEngine master audio graph and options volume synchronization', () => {
  const mockContext = new MockAudioContext();
  const engine = new NativeAudioEngine({ audioContext: mockContext });

  // Default initial gains: BGM ~0.316, FX 1.0
  assert.ok(Math.abs(engine.bgmVolumeGain - 0.316227766) < 1e-6);
  assert.equal(engine.fxVolumeGain, 1.0);
  assert.equal(engine.fxGainNode.gain.value, 1.0);

  // Mute BGM via options
  engine.applyOptions({ bgm: 0, fxSound: 1 });
  assert.equal(engine.bgmEnabled, false);
  assert.equal(engine.bgmVolumeGain, 0.0);
  assert.equal(engine.bgmGainNode.gain.value, 0.0);
  assert.equal(engine.fxEnabled, true);

  // Mute FX via options
  engine.applyOptions({ bgm: 1, fxSound: 0 });
  assert.equal(engine.bgmEnabled, true);
  assert.ok(Math.abs(engine.bgmVolumeGain - 0.316227766) < 1e-6);
  assert.equal(engine.fxEnabled, false);
  assert.equal(engine.fxVolumeGain, 0.0);
  assert.equal(engine.fxGainNode.gain.value, 0.0);

  // Custom volumes
  engine.setBgmVolume(0.5);
  assert.equal(engine.bgmVolumeGain, 0.5);
  assert.equal(engine.bgmGainNode.gain.value, 0.5);

  engine.setFxVolume(0.8);
  assert.equal(engine.fxVolumeGain, 0.8);
  assert.equal(engine.fxGainNode.gain.value, 0.8);

  engine.dispose();
});

test('Starter combat sound mapping correctly dispatches animations for Patch, Ram, and E-Zero', async () => {
  const played = [];
  const playedSoundIds = [];
  const mockContext = new MockAudioContext();
  const engine = new NativeAudioEngine({
    audioContext: mockContext,
    fetchFn: async (url) => {
      played.push(url);
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    },
  });

  const origPlayGameSound = engine.playGameSound.bind(engine);
  engine.playGameSound = (soundId, opts) => {
    playedSoundIds.push(soundId);
    return origPlayGameSound(soundId, opts);
  };

  // Type 0: Patch (hs)
  // Jump (group 4: stationary jump) -> hs_basic_jump.wav (id 2)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(0, 4, 0);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(2));

  // Running jump (group 6: moving run jump) -> hs_basic_jump.wav (id 2), NOT land (id 3)!
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(2, 6, 0);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(2));
  assert.ok(!playedSoundIds.includes(3));

  // Landing from running jump back to idle (group 6 -> 0) -> hs_basic_land.wav (id 3)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(6, 0, 0);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(3));

  // Dash attack (group 14) -> hs_basic_attack1.wav (id 4)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(2, 14, 0);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(4));

  // Attack 1 (group 7) -> hs_basic_attack1.wav (id 4)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(4, 7, 0);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(4));

  // Guard (group 31) -> hs_block01.wav (id 115)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(7, 31, 0);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(115));

  // Guard enter (group 27) -> hs_block01.wav (id 115)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(0, 27, 0);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(115));

  // Type 1: Ram (az)
  // Jump (group 4) -> az_basic_jump.wav (id 47)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(0, 4, 1);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(47));

  // Landing from jump back to walk (group 4 -> 1) -> az_basic_land.wav (id 48)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(4, 1, 1);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(48));

  // Finish (group 10) -> az_basic_finish.wav (id 52)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(4, 10, 1);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(52));

  // Type 2: E-Zero (gr)
  // Attack 1 (group 7) -> gr_basic_attack1.wav (id 121)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(0, 7, 2);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(121));

  // Guard (group 31) -> gr_block01.wav (id 131)
  playedSoundIds.length = 0;
  engine.triggerPlayerCombatGroup(7, 31, 2);
  await new Promise(r => setTimeout(r, 5));
  assert.ok(playedSoundIds.includes(131));

  // Same group transition should NOT trigger
  const beforeLen = playedSoundIds.length;
  engine.triggerPlayerCombatGroup(31, 31, 2);
  assert.equal(playedSoundIds.length, beforeLen);

  engine.dispose();
});

test('Combat events properly queue positional sounds and trigger character-specific damage feedback', async () => {
  const played = [];
  const mockContext = new MockAudioContext();
  const engine = new NativeAudioEngine({
    audioContext: mockContext,
    fetchFn: async (url) => {
      played.push(url);
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    },
  });

  const listener = { x: 0, y: 0, z: 0 };

  const events = [
    { type: 'strike-enemy', enemyX: 100, enemyY: 0, enemyZ: 0, id: 1, guard: false },
    { type: 'strike-enemy', enemyX: 100, enemyY: 0, enemyZ: 0, id: 2, guard: true },
    { type: 'enemy-strike', guard: false },
    { type: 'enemy-strike', guard: true },
    { type: 'enemy-death', x: 200, y: 0, z: 100, id: 0 },
    { type: 'drop', x: 200, y: 0, z: 100 },
  ];

  // Test Ram (starterType 1)
  engine.handleCombatEvents(events, listener, 1);
  await new Promise(r => setTimeout(r, 5));

  // Check queued positional sounds
  const queued = engine.frameQueue.flush();
  assert.ok(queued.length >= 3);

  // Monster hit sound
  assert.ok(queued.some(q => MONSTER_SOUND_EFFECTS.hits.includes(q.soundId)));
  // Guard sound for Ram (116: az_block01)
  assert.ok(queued.some(q => q.soundId === 116));
  // Destroy sound (70..75)
  assert.ok(queued.some(q => MONSTER_SOUND_EFFECTS.destroys.includes(q.soundId)));
  // Drop sound (84)
  assert.ok(queued.some(q => q.soundId === MONSTER_SOUND_EFFECTS.coinDrop));

  // Ram player direct sounds: block (az_block01.wav) and flinch hit (az_basic_hit.wav)
  assert.ok(played.some(p => p.includes('az_block01.wav')));
  assert.ok(played.some(p => p.includes('az_basic_hit.wav')));

  // Safe updateFrame with omitted or null listener
  engine.frameQueue.enqueue(10, { x: 50, y: 0, z: 50 }, listener);
  assert.doesNotThrow(() => engine.updateFrame());

  engine.dispose();
});

test('Concurrent loadSoundBuffer calls deduplicate in-flight fetches', async () => {
  let fetchCount = 0;
  const mockContext = new MockAudioContext();
  const engine = new NativeAudioEngine({
    audioContext: mockContext,
    fetchFn: async (url) => {
      fetchCount++;
      await new Promise(r => setTimeout(r, 10));
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) };
    },
  });

  // Call loadSoundBuffer 3 times simultaneously for the same path
  const [b1, b2, b3] = await Promise.all([
    engine.loadSoundBuffer('sound/ui_001.wav'),
    engine.loadSoundBuffer('sound/ui_001.wav'),
    engine.loadSoundBuffer('sound/ui_001.wav'),
  ]);

  assert.equal(fetchCount, 1);
  assert.ok(b1);
  assert.equal(b1, b2);
  assert.equal(b2, b3);

  engine.dispose();
});

test('HTTP server serves /api/sound-table and sound asset routing with aliases', async () => {
  const server = await createApp();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  try {
    // 1. /api/sound-table route
    const tableRes = await fetch(`${origin}/api/sound-table`);
    assert.equal(tableRes.status, 200);
    const table = await tableRes.json();
    assert.equal(table.ui.length, 8);
    assert.equal(table.game.length, 307);
    assert.equal(table.totalWavs, 332);

    // 2. Direct /sound/*.wav serving (transparently falls back to bundled MP3)
    const sound1 = await fetch(`${origin}/sound/ui_001.wav`);
    assert.equal(sound1.status, 200);
    assert.ok(['audio/mpeg', 'audio/wav'].includes(sound1.headers.get('content-type')));
    assert.ok(Number(sound1.headers.get('content-length')) > 0);

    const sound2 = await fetch(`${origin}/sound/bgm_login.wav`);
    assert.equal(sound2.status, 200);
    assert.ok(['audio/mpeg', 'audio/wav'].includes(sound2.headers.get('content-type')));

    // 3. Audio aliases
    const loginBgm = await fetch(`${origin}/audio/login.wav`);
    assert.equal(loginBgm.status, 200);
    assert.ok(['audio/mpeg', 'audio/wav'].includes(loginBgm.headers.get('content-type')));

    const lobbyBgm = await fetch(`${origin}/audio/lobby.wav`);
    assert.equal(lobbyBgm.status, 200);

    const roomBgm = await fetch(`${origin}/audio/room.wav`);
    assert.equal(roomBgm.status, 200);

    const winBgm = await fetch(`${origin}/audio/win.wav`);
    assert.equal(winBgm.status, 200);

    const loseBgm = await fetch(`${origin}/audio/lose.wav`);
    assert.equal(loseBgm.status, 200);

    const countSound = await fetch(`${origin}/audio/ui_play_count.wav`);
    assert.equal(countSound.status, 200);

    // 3b. Sound route aliases
    const soundLogin = await fetch(`${origin}/sound/login.wav`);
    assert.equal(soundLogin.status, 200);
    assert.ok(['audio/mpeg', 'audio/wav'].includes(soundLogin.headers.get('content-type')));

    const soundField = await fetch(`${origin}/sound/field_01.wav`);
    assert.equal(soundField.status, 200);

    const soundDungeon = await fetch(`${origin}/sound/dungeon_01.wav`);
    assert.equal(soundDungeon.status, 200);

    const soundWin = await fetch(`${origin}/sound/win.wav`);
    assert.equal(soundWin.status, 200);

    const soundLose = await fetch(`${origin}/sound/lose.wav`);
    assert.equal(soundLose.status, 200);

    // 4. Invalid or non-wav paths fail closed
    const badSound = await fetch(`${origin}/sound/%2E%2E%2Fsecret.txt`);
    assert.equal(badSound.status, 400);

    const nonWav = await fetch(`${origin}/sound/test.exe`);
    assert.equal(nonWav.status, 400);

    const missingSound = await fetch(`${origin}/sound/nonexistent_xyz.wav`);
    assert.equal(missingSound.status, 404);
  } finally {
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});
test('suspended AudioContext unlocks and restarts a pending BGM state',async()=>{
  const context=new MockAudioContext();context.state='suspended';
  const engine=new NativeAudioEngine({audioContext:context,fetchFn:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)})});
  engine.bgmManager.currentState='login';
  assert.equal(engine.bgmManager.currentSource,null);
  engine.unlock();
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(context.state,'running');
  assert.ok(engine.bgmManager.currentSource);
  engine.dispose();
});

test('a pending resume never locks out later gesture attempts',()=>{
  const context=new MockAudioContext();context.state='suspended';
  let resumes=0;context.resume=()=>{resumes++;return new Promise(()=>{});};
  const engine=new NativeAudioEngine({audioContext:context,fetchFn:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)})});
  engine.bgmManager.currentState='login';
  assert.equal(engine.unlock(),false);
  assert.equal(engine.unlock(),false);
  assert.equal(resumes,2);
  engine.dispose();
});

test('BGM transition retries the same state when no source is active',async()=>{
  const context=new MockAudioContext();
  const engine=new NativeAudioEngine({audioContext:context,fetchFn:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)})});
  engine.bgmManager.currentState='login';
  await engine.bgmManager.transition('login');
  assert.ok(engine.bgmManager.currentSource);
  engine.dispose();
});

test('default audio fetch keeps the browser global receiver for music and effects',async()=>{
  const originalFetch=globalThis.fetch;
  const paths=[];
  globalThis.fetch=async function(path){
    assert.equal(this,globalThis);
    paths.push(path);
    return {ok:true,arrayBuffer:async()=>new ArrayBuffer(16)};
  };
  let engine;
  try{engine=new NativeAudioEngine({audioContext:new MockAudioContext()});}
  finally{globalThis.fetch=originalFetch;}
  try{
    await engine.bgmManager.transition('login');
    assert.ok(engine.bgmManager.currentSource);
    assert.ok(await engine.playUiSound('BIG_BUTTON_CLICK'));
    assert.ok(await engine.playGameSound(0));
    assert.deepEqual(paths,['/sound/bgm_login.wav','/sound/ui_001.wav','/sound/hs_basic_walk.wav']);
  }finally{engine.dispose();}
});

test('a synchronous fetch failure leaves the selected track available for retry',async()=>{
  let attempts=0;
  const engine=new NativeAudioEngine({audioContext:new MockAudioContext(),fetchFn:()=>{
    if(++attempts===1)throw Error('First fetch failed');
    return {ok:true,arrayBuffer:async()=>new ArrayBuffer(16)};
  }});
  await engine.bgmManager.transition('login');
  assert.equal(engine.bgmManager.currentState,'login');
  assert.equal(engine.bgmManager.currentSource,null);
  await engine.bgmManager.transition('login');
  assert.equal(attempts,2);
  assert.ok(engine.bgmManager.currentSource);
  engine.dispose();
});

test('music toggles during a load produce one source and preserve independent effects',async()=>{
  let finishFetch;
  const context=new MockAudioContext();
  const createSource=context.createBufferSource.bind(context);
  let sources=0;
  context.createBufferSource=()=>{sources++;return createSource();};
  const engine=new NativeAudioEngine({audioContext:context,fetchFn:()=>new Promise(resolve=>{finishFetch=resolve;})});
  const initial=engine.bgmManager.transition('login');
  engine.applyOptions({bgm:0,fxSound:1});
  finishFetch({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)});
  await initial;
  assert.equal(sources,0);
  assert.equal(engine.bgmManager.currentState,'login');
  assert.equal(engine.fxEnabled,true);
  engine.applyOptions({bgm:1,fxSound:1});
  engine.unlock();
  await engine.bgmManager.transition('login');
  assert.equal(sources,1);
  assert.ok(engine.bgmManager.currentSource);
  engine.dispose();
});

test('a completed opening sound does not restart on unrelated gestures',async()=>{
  const engine=new NativeAudioEngine({audioContext:new MockAudioContext(),fetchFn:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)})});
  await engine.bgmManager.transition('sector_opening');
  engine.bgmManager.currentSource.onended();
  assert.equal(engine.bgmManager.currentSource,null);
  assert.equal(engine.startPendingBgm(),false);
  await engine.bgmManager.transition('sector_playing');
  assert.ok(engine.bgmManager.currentSource);
  engine.dispose();
});

test('leaving a match stops active and pending game sounds while preserving UI and music',async t=>{
  const response={ok:true,arrayBuffer:async()=>new ArrayBuffer(16)};
  let finishLoad;
  let delayedRequests=0;
  const engine=new NativeAudioEngine({audioContext:new MockAudioContext(),fetchFn:url=>{
    if(url==='/sound/hs_basic_break.wav'){
      delayedRequests++;
      return new Promise(resolve=>{finishLoad=resolve;});
    }
    return response;
  }});
  t.after(()=>engine.dispose());
  await engine.bgmManager.transition('room');
  const music=engine.bgmManager.currentSource;
  const {channel:ui}=await engine.playUiSound('BIG_BUTTON_CLICK');
  const {channel:game}=await engine.playGameSound(0,{loop:true});
  const oldSource=game.source;
  const pending=engine.playGameSound(1);
  const position={x:0,y:0,z:0};
  engine.queuePositionalGameSound(2,position,position);

  engine.stopGameSounds();
  assert.equal(oldSource.playing,false);
  assert.equal(game.source,null);
  assert.equal(ui.playing,true);
  assert.equal(engine.bgmManager.currentSource,music);
  assert.deepEqual(engine.frameQueue.flush(),[]);

  const nextMatch=engine.playGameSound(1);
  finishLoad(response);
  assert.equal(await pending,null);
  assert.equal((await nextMatch).channel.playing,true);
  assert.equal(delayedRequests,1);
});

test('live combat events dispatch guard, hit, down and destroy sounds',()=>{
  const engine=new NativeAudioEngine({audioContext:new MockAudioContext(),fetchFn:async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(16)})});
  const played=[];engine.playGameSound=id=>played.push(['play',id]);engine.queuePositionalGameSound=(id)=>played.push(['queue',id]);
  engine.handleCombatEvents([
    {type:'guard'},
    {type:'player-hit',reaction:15},
    {type:'player-hit',reaction:18},
    {type:'player-died'},
    {type:'enemy-hit',id:0,hp:10,x:1,y:0,z:2},
    {type:'enemy-hit',id:1,hp:0,x:3,y:0,z:4},
    {type:'block-cleanup',id:3},
    {type:'sector-cleanup',id:2},
  ],{x:0,y:0,z:0},0);
  assert.deepEqual(played,[
    ['play',115],['play',9],['play',10],['play',12],
    ['queue',91],['queue',71],['queue',73],['queue',72],
  ]);
  engine.dispose();
});

test('exported map and dynamic OBJ models retain native sound records for holodeck, trains, and elevator',async()=>{
  const fs=await import('node:fs');
  const {sectorObjectSounds}=await import('../src/sector-motion-audio.js');
  const expected=[
    ['../../assets/meshes/data--maps--glasscastle--0002.json',0,1,[196]],
    ['../../assets/meshes/data--maps--glasscastle--0003.json',0,1,[197]],
    ['../../assets/meshes/data--maps--glasscastle--0004.json',0,1,[196]],
    ['../../assets/meshes/data--maps--glasscastle--0005.json',0,29,[199]],
    ['../../assets/meshes/data--maps--moongate--elevator.json',0,204,[113]],
    ['../../assets/meshes/data--maps--deathvalley--traina.json',0,205,[207]],
    ['../../assets/meshes/data--maps--deathvalley--trainb.json',0,255,[204]],
    ['../../assets/meshes/data--maps--kinbelt--0002.json',1,54,[150]],
    ['../../assets/meshes/data--maps--kinbelt--0003.json',1,1,[284,222,38,306]],
  ];
  for(const [rel,group,frame,ids] of expected){
    const model=JSON.parse(fs.readFileSync(new URL(rel,import.meta.url),'utf8'));
    assert.deepEqual(sectorObjectSounds(model,group,frame),ids,`sound ids in ${rel} (${group},${frame})`);
  }
  const sectorJs=fs.readFileSync(new URL('../src/sector.js',import.meta.url),'utf8');
  assert.match(sectorJs,/holodeckTileViews[\s\S]*sounds:geo\.sounds\?\?null/);
  assert.match(sectorJs,/dynamicObjectViews\.push\(\{[\s\S]*sounds:data\.sounds\?\?null/);
  assert.match(sectorJs,/issueBaseCommand\(event\.code==='KeyG'\?3:2\)\)\{soundEngine\?\.playUiSound\?\.\('BIG_BUTTON_CLICK'\)/);
});

test('outside-game master mute disables both BGM and SFX and master volume scales master gain independently', async () => {
  const mockContext = new MockAudioContext();
  const engine = new NativeAudioEngine({
    audioContext: mockContext,
    fetchFn: async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    }),
  });

  await engine.bgmManager.transition('lobby');
  assert.ok(engine.bgmManager.currentSource);
  assert.ok(await engine.playUiSound('BIG_BUTTON_CLICK'));
  assert.ok(await engine.playGameSound(0));
  assert.equal(engine.masterGainNode.gain.value, 1.0);

  // Master volume slider scales masterGainNode while keeping BGM/FX option gains intact
  engine.setMasterVolume(0.4);
  assert.equal(engine.masterVolume, 0.4);
  assert.equal(engine.masterGainNode.gain.value, 0.4);
  assert.ok(Math.abs(engine.bgmGainNode.gain.value - 0.316227766) < 1e-6);
  assert.equal(engine.fxGainNode.gain.value, 1.0);

  // Master mute stops playing BGM + SFX and blocks new UI, game, queued, and combat sounds
  engine.setMasterMuted(true);
  assert.equal(engine.masterMuted, true);
  assert.equal(engine.masterGainNode.gain.value, 0.0);
  assert.equal(engine.bgmManager.currentSource, null);
  for (const pool of engine.voicePools.values()) {
    assert.equal(pool.getActiveCount(), 0);
  }
  assert.equal(await engine.playUiSound('BIG_BUTTON_CLICK'), null);
  assert.equal(await engine.playGameSound(0), null);
  engine.queuePositionalGameSound(0, { x: 10, y: 0, z: 0 }, { x: 0, y: 0, z: 0 });
  assert.equal(engine.frameQueue.flush().length, 0);
  engine.triggerPlayerCombatGroup(0, 4, 0);
  engine.handleCombatEvents([{ type: 'guard' }], { x: 0, y: 0, z: 0 }, 0);
  await engine.bgmManager.transition('room');
  assert.equal(engine.bgmManager.currentState, 'room');
  assert.equal(engine.bgmManager.currentSource, null);

  // Unmuting restores masterGainNode to saved slider volume and resumes the pending screen BGM
  engine.setMasterMuted(false);
  assert.equal(engine.masterGainNode.gain.value, 0.4);
  await new Promise(r => setTimeout(r, 10));
  assert.ok(engine.bgmManager.currentSource);
  assert.ok(await engine.playUiSound('BIG_BUTTON_CLICK'));

  // Respects in-game BGM=0 option when unmuting master
  engine.setMasterMuted(true);
  engine.applyOptions({ bgm: 0, fxSound: 1 });
  engine.setMasterMuted(false);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(engine.bgmManager.currentSource, null);
  assert.ok(await engine.playUiSound('BIG_BUTTON_CLICK'));

  engine.dispose();
});

test('authoritative melee contact fallback, jump/wing landing cues, snapshot frame catch-up, Base BONs, and Field Gun OBJ sounds', async () => {
  const asset = name => JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'assets/meshes', name + '.json'), 'utf8'));
  const table = asset('sector-motion-sounds');
  const hs = asset('sector-hs');
  const az = asset('sector-az');
  const gr = asset('sector-gr');

  // Exact contact frame and nearest-frame fallback on 1-2 tick network drift.
  assert.deepEqual(sectorMotionContactSounds(table, hs, { group: 7, frame: 4 }), [9]);
  assert.deepEqual(sectorMotionContactSounds(table, hs, { group: 7, frame: 6 }), [9]);
  assert.deepEqual(sectorMotionContactSounds(table, hs, { group: 7, frame: 2 }), [9]);

  // Jump & wing-jump landing sounds (frames >= 10), ignoring takeoff frames (0..1) and jump-attack contact frames.
  assert.deepEqual(sectorMotionLandingSounds(table, hs, 4), [3]);
  assert.deepEqual(sectorMotionLandingSounds(table, hs, 76), [3]);
  assert.deepEqual(sectorMotionLandingSounds(table, az, 76), [48]);
  assert.deepEqual(sectorMotionLandingSounds(table, gr, 76), [3, 118]);
  assert.deepEqual(sectorMotionLandingSounds(table, hs, 11), []);
  // Frame-1 takeoff sound in gr_trans_090.bon group 6 must not replay on landing.
  assert.deepEqual(sectorMotionLandingSounds(table, { source: 'data/models/gr_trans_090.bsc' }, 6), []);

  // Multi-frame authoritative snapshot jump (0 -> 3) still fires intermediate frame-2 swing sound (4).
  const playback = new SectorMotionAudio();
  assert.deepEqual(playback.step('player', table, hs, { group: 7, frameTime: 0 }, 1), []);
  assert.deepEqual(playback.step('player', table, hs, { group: 7, frameTime: 3 / 30 }, 1), [4]);
  // Fresh entry arriving already at frame 2 still catches up 0..2.
  assert.deepEqual(playback.step('remote-1', table, hs, { group: 7, frameTime: 2 / 30 }, 5), [4]);

  // Base BON sound tables exported for all Base mercs and objects.
  for (let i = 1; i <= 7; i++) {
    assert.ok(`data/bases/base_merc0${i}.bon` in table, `base_merc0${i}.bon present in sector-motion-sounds`);
  }
  assert.ok('data/bases/base_cashmerc11.bon' in table);
  assert.ok('data/bases/base_cashmerc12.bon' in table);
  assert.ok('data/bases/base_object02.bon' in table);

  // Field Gun OBJ files carry group-1 frame-0 firing sound cues (0x57d440).
  const fg010 = asset('gear-fg_010');
  const fg030 = asset('gear-fg_030');
  assert.deepEqual(sectorObjectSounds(fg010, 1, 0), [60, 60]);
  assert.deepEqual(sectorObjectSounds(fg030, 1, 0), [60, 41, 111]);

  // SectorCombat client authoritative events trigger onMeleeSound for local/remote enemy-hit, npc-npc-hit, and remote landing.
  const sector0 = asset('sector-0');
  const world = makeWorld(sector0, [{ meshes: [] }]);
  const sim = new SectorSimulation(world, hs, { x: 0, y: 0, z: 0 });
  const enemyModels = new Map();
  for (const def of sector0.monsterDefinitions.records) {
    if (def.image && !enemyModels.has(def.image)) {
      const file = sectorModelFile(def.image).replace(/\.json$/i, '');
      const full = path.join(REPO_ROOT, 'assets/meshes', file + '.json');
      if (fs.existsSync(full)) enemyModels.set(def.image, asset(file));
    }
  }
  const combat = new SectorCombat(sector0, world, sim, {
    name: 'Hero', type: 1, level: 20, hp: 1000, attackMin: 50, attackMax: 60, guardReduction: 100, criticalChance: 0, evade: 0,
  }, hs, enemyModels, {
    authorityMode: 'client',
    localPlayerSlot: 0,
    remotePlayers: [{ slot: 1, name: 'Ally', type: 1, level: 20, hp: 1000, maxHp: 1000, normalModel: hs, transformedModel: hs }],
  });
  const meleeCalls = [], landingCalls = [];
  combat.onMeleeSound = (model, actor) => meleeCalls.push({ model, group: actor.group, frame: actor.frame });
  combat.onPlayerLanding = (model, pose, slot) => landingCalls.push({ model, group: pose.group, slot });

  const targetEnemy = combat.enemies.find(e => e.model);
  assert.ok(targetEnemy);
  // Local player already back to idle (group 0), but server event carries exact attackGroup=7, attackFrame=4.
  sim.group = 0; sim.frameTime = 0;
  combat.applyAuthoritativeEvents([
    { type: 'enemy-hit', sourceSlot: 0, id: targetEnemy.id, damage: 55, attackGroup: 7, attackFrame: 4 },
    { type: 'enemy-hit', sourceSlot: 0, id: targetEnemy.id, damage: 40, projectile: true },
    { type: 'enemy-hit', sourceSlot: 1, id: targetEnemy.id, damage: 50, attackGroup: 8, attackFrame: 3 },
    { type: 'npc-npc-hit', npcId: targetEnemy.id, id: targetEnemy.id, damage: 25, attackGroup: 16, attackFrame: 4 },
  ]);
  assert.equal(meleeCalls.length, 3, 'fires melee contact for local melee, remote melee, and npc-npc melee, skipping projectile');
  assert.deepEqual(meleeCalls[0], { model: hs, group: 7, frame: 4 });
  assert.deepEqual(meleeCalls[1], { model: hs, group: 8, frame: 3 });
  assert.deepEqual(meleeCalls[2], { model: targetEnemy.model, group: 16, frame: 4 });

  // Remote player wing-jump touchdown (76 -> 0) fires onPlayerLanding with group 76.
  const remote = combat.remotePlayers.get(1);
  remote.group = 76;
  combat.applyAuthoritativeSnapshot({
    tick: 10,
    players: [{ slot: 1, x: 10, y: 0, z: 20, facing: 0, group: 0, frameTime: 0, hp: 1000, maxHp: 1000, dead: false }],
    npcs: [],
  });
  assert.equal(landingCalls.length, 1);
  assert.equal(landingCalls[0].group, 76);
  assert.equal(landingCalls[0].slot, 1);
});

test('terminal sector_win and sector_lose BGM preserve one-shot played state across mute/BGM toggles and wire timeout/authoritative outcomes', async () => {
  const mockContext = new MockAudioContext();
  const engine = new NativeAudioEngine({
    audioContext: mockContext,
    fetchFn: async () => ({
      ok: true,
      arrayBuffer: async () => new ArrayBuffer(16),
    }),
  });

  await engine.bgmManager.transition('sector_lose');
  assert.equal(engine.bgmManager.currentState, 'sector_lose');
  assert.equal(engine.bgmManager.played, true);
  assert.ok(engine.bgmManager.currentSource);

  // Master mute and options BGM=0 preserve played on sector_lose so unmuting doesn't replay the fanfare.
  engine.setMasterMuted(true);
  assert.equal(engine.bgmManager.played, true);
  engine.setMasterMuted(false);
  await new Promise(r => setTimeout(r, 10));
  assert.equal(engine.bgmManager.currentSource, null);

  await engine.bgmManager.transition('sector_win');
  assert.equal(engine.bgmManager.played, true);
  engine.applyOptions({ bgm: 0, fxSound: 1 });
  assert.equal(engine.bgmManager.played, true);
  engine.applyOptions({ bgm: 1, fxSound: 1 });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(engine.bgmManager.currentSource, null);

  const clientJs = fs.readFileSync(path.join(REPO_ROOT, 'web/src/client.js'), 'utf8');
  const sectorJs = fs.readFileSync(path.join(REPO_ROOT, 'web/src/sector.js'), 'utf8');
  assert.match(clientJs, /if\(\['ended','result'\]\.includes\(sec\?\.phase\)\)return sec\.outcome==='clear'\?'sector_win':'sector_lose';/);
  assert.match(clientJs, /if\(\['ended','result'\]\.includes\(cur\.phase\)&&nativeAudio\.bgmManager\.currentState!==bgmStateForScreen\('sector'\)\)/);
  assert.match(sectorJs, /function playTerminalMusic\(outcome\)/);
  assert.match(sectorJs, /playTerminalMusic\(outcome\);/);
  assert.match(sectorJs, /playTerminalMusic\('timeout'\);/);

  // Entering sector loading must stop room BGM cleanly (no bgm_planet01 flash before 3-2-1 countdown)
  assert.match(clientJs, /if\(!sec\|\|sec\.phase==='loading'\)return 'sector_loading';/);
  assert.match(clientJs, /if\(bgmState==='sector_loading'\)\{nativeAudio\.bgmManager\.stop\(\);return;\}/);
  assert.match(clientJs, /if\(spec\.name==='StartGame'&&me\?\.host\)\{disabled=!canStartSector\(room,mapCatalog\);callback=\(\)=>quiet\(startRoomSector\);\}/);

  // Unmuting / re-enabling BGM preserves map-specific trackOverride instead of falling back to bgm_planet01
  const eliteTrack = { file: 'bgm_planetelite.wav', path: '/sound/bgm_planetelite.wav', loop: true };
  await engine.bgmManager.transition('sector_playing', eliteTrack);
  assert.equal(engine.bgmManager.currentTrack.path, '/sound/bgm_planetelite.wav');
  engine.applyOptions({ bgm: 0, fxSound: 1 });
  engine.applyOptions({ bgm: 1, fxSound: 1 });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(engine.bgmManager.currentTrack.path, '/sound/bgm_planetelite.wav');

  engine.dispose();
});
