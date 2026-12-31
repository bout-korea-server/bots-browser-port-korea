import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NATIVE_NAME_RULES,
  isNativeAsciiDigit,
  isNativeAsciiLetter,
  isNativeAsciiAlphanumeric,
  isNativeHangulCodePoint,
  isNativeRawMode0Char,
  isNativeMode1Char,
  getNativeNameByteLength,
  encodeCp949,
  decodeCp949,
  encodeNativeNameBuffer,
  decodeNativeNameBuffer,
  validateNativeName,
  filterNativeNameInput,
} from '../src/native-name-validation.js';
import { createCharacter, leaveRoom, roomList } from '../server/native-wire.mjs';
import { decodeCharacter } from '../server/client-session.mjs';
import { decodeRoomPlayer } from '../server/room-state.mjs';

test('native name validation constants match bots.exe 0x423de0 and 0x529370', () => {
  assert.equal(NATIVE_NAME_RULES.MIN_BYTES, 4, 'Minimum byte length is 4 bytes (FUN_00529370 sVar1 < 4)');
  assert.equal(NATIVE_NAME_RULES.MAX_BYTES, 14, 'Maximum string byte length is 14 bytes (buffer size 15 minus NUL)');
  assert.equal(NATIVE_NAME_RULES.BUFFER_SIZE, 15, 'Native buffer size is 15 bytes (local_1b [15] in FUN_00529370)');
  assert.equal(NATIVE_NAME_RULES.ROUTINE_ADDRESS, 0x423de0);
  assert.equal(NATIVE_NAME_RULES.CALLER_ADDRESS, 0x529370);
  assert.equal(NATIVE_NAME_RULES.ERROR_CODE_TOO_SHORT, 0xbf, 'Error 0xbf corresponds to string 191');
  assert.equal(NATIVE_NAME_RULES.ERROR_CODE_INVALID_CHARS, 0xc0, 'Error 0xc0 corresponds to string 192');
  assert.equal(NATIVE_NAME_RULES.STRING_ID_TOO_SHORT, 191);
  assert.equal(NATIVE_NAME_RULES.STRING_ID_INVALID_CHARS, 192);
  assert.equal(NATIVE_NAME_RULES.MODES.CHARACTER_NAME, 0);
  assert.equal(NATIVE_NAME_RULES.MODES.CHAT_OR_TITLE, 1);
});

test('character predicates match native bots.exe disassembly branching', () => {
  // Digits '0'..'9': 0x30..0x39 (0x423edb / 0x423ef0)
  for (let c = 0x30; c <= 0x39; c++) {
    assert.equal(isNativeAsciiDigit(c), true);
    assert.equal(isNativeAsciiAlphanumeric(c), true);
  }
  assert.equal(isNativeAsciiDigit(0x2f), false); // '/'
  assert.equal(isNativeAsciiDigit(0x3a), false); // ':'

  // Letters 'A'..'Z' (0x41..0x5A) and 'a'..'z' (0x61..0x7A)
  for (let c = 0x41; c <= 0x5a; c++) {
    assert.equal(isNativeAsciiLetter(c), true);
    assert.equal(isNativeAsciiAlphanumeric(c), true);
  }
  for (let c = 0x61; c <= 0x7a; c++) {
    assert.equal(isNativeAsciiLetter(c), true);
    assert.equal(isNativeAsciiAlphanumeric(c), true);
  }
  assert.equal(isNativeAsciiLetter(0x40), false); // '@'
  assert.equal(isNativeAsciiLetter(0x5b), false); // '['
  assert.equal(isNativeAsciiLetter(0x60), false); // '`'
  assert.equal(isNativeAsciiLetter(0x7b), false); // '{'

  // Korean Hangul Syllables 0xac00..0xd7ff (0x423f2f / 0x423f46)
  assert.equal(isNativeHangulCodePoint(0xac00), true); // '가'
  assert.equal(isNativeHangulCodePoint(0xb098), true); // '나'
  assert.equal(isNativeHangulCodePoint(0xbd07), true); // '봇'
  assert.equal(isNativeHangulCodePoint(0xd7a3), true); // '힣'
  assert.equal(isNativeHangulCodePoint(0xabff), false); // before Hangul syllables
  assert.equal(isNativeHangulCodePoint(0xd800), false); // surrogate lead boundary

  // Raw Mode 0 (0x423de0): includes [ \ ] ^ _ ` between 'Z' and 'a'
  assert.equal(isNativeRawMode0Char(0x5f), true); // '_'
  assert.equal(isNativeRawMode0Char(0x5b), true); // '['
  assert.equal(isNativeRawMode0Char(0x20), false); // space is NOT allowed in mode 0
  assert.equal(isNativeRawMode0Char(0x21), false); // '!' is NOT allowed in mode 0

  // Mode 1: allows Mode 0 plus ' ', '!', ',', '.', '?' (0x42402d - 0x424081)
  assert.equal(isNativeMode1Char(0x20), true, 'space allowed in Mode 1');
  assert.equal(isNativeMode1Char(0x21), true, '! allowed in Mode 1');
  assert.equal(isNativeMode1Char(0x2c), true, ', allowed in Mode 1');
  assert.equal(isNativeMode1Char(0x2e), true, '. allowed in Mode 1');
  assert.equal(isNativeMode1Char(0x3f), true, '? allowed in Mode 1');
  assert.equal(isNativeMode1Char(0x40), false, '@ rejected in Mode 1');
  assert.equal(isNativeMode1Char(0x23), false, '# rejected in Mode 1');
});

test('native CP949 byte length calculation respects DBCS 2-byte Hangul and 1-byte ASCII', () => {
  assert.equal(getNativeNameByteLength(''), 0);
  assert.equal(getNativeNameByteLength('A'), 1);
  assert.equal(getNativeNameByteLength('Bot1'), 4);
  assert.equal(getNativeNameByteLength('Pilot123'), 8);
  assert.equal(getNativeNameByteLength('Bot12345678901'), 14);

  // Korean Hangul Syllables: 2 bytes each in CP949
  assert.equal(getNativeNameByteLength('봇'), 2);
  assert.equal(getNativeNameByteLength('보츠'), 4);
  assert.equal(getNativeNameByteLength('한국어'), 6);
  assert.equal(getNativeNameByteLength('대한민국보츠봇'), 14); // 7 chars * 2 bytes = 14 bytes
  assert.equal(getNativeNameByteLength('대한민국보츠한국봇'), 18); // 9 chars * 2 bytes = 18 bytes

  // Mixed ASCII + Korean
  assert.equal(getNativeNameByteLength('Bot봇'), 5); // 3 + 2 = 5 bytes
  assert.equal(getNativeNameByteLength('HS보츠01'), 8); // 2 + 4 + 2 = 8 bytes
});

test('CP949 encoding and decoding roundtrip preserves ASCII and Hangul syllables', () => {
  const words = ['Pilot123', '보츠', 'Bot1봇', '대한민국', '홍길동', 'Patch01'];
  for (const word of words) {
    const encoded = encodeCp949(word);
    assert.equal(encoded.length, getNativeNameByteLength(word));
    const decoded = decodeCp949(encoded);
    assert.equal(decoded, word, `Roundtrip match for ${word}`);
  }

  // Exact CP949 byte sequences for known Korean syllables
  const b = encodeCp949('보츠');
  assert.equal(b.length, 4);
  // '보' is 0xBA 0xBF, '츠' is 0xC3 0xF7 (or standard EUC-KR byte pair)
  assert.equal(decodeCp949(b), '보츠');

  // Unsupported characters throw TypeError
  assert.throws(() => encodeCp949('Bot🤖'), /cannot be encoded/);
});

test('encodeNativeNameBuffer creates a 15-byte null-terminated and zero-padded buffer', () => {
  const buf1 = encodeNativeNameBuffer('Pilot');
  assert.equal(buf1.length, 15);
  assert.equal(buf1[5], 0x00, 'NUL terminator at byte 5');
  for (let i = 6; i < 15; i++) {
    assert.equal(buf1[i], 0x00, 'Zero padding up to byte 14');
  }
  assert.equal(decodeNativeNameBuffer(buf1), 'Pilot');

  // Korean name
  const buf2 = encodeNativeNameBuffer('보츠');
  assert.equal(buf2.length, 15);
  assert.equal(buf2[4], 0x00, 'NUL terminator at byte 4');
  for (let i = 5; i < 15; i++) {
    assert.equal(buf2[i], 0x00, 'Zero padding');
  }
  assert.equal(decodeNativeNameBuffer(buf2), '보츠');

  // Exactly 14 bytes (max string length before NUL terminator)
  const maxAscii = '12345678901234'; // 14 bytes
  const buf3 = encodeNativeNameBuffer(maxAscii);
  assert.equal(buf3.length, 15);
  assert.equal(buf3[14], 0x00, 'NUL terminator at byte 14');
  assert.equal(decodeNativeNameBuffer(buf3), maxAscii);

  // Exceeding 14 bytes throws RangeError
  assert.throws(() => encodeNativeNameBuffer('123456789012345'), RangeError); // 15 bytes
  assert.throws(() => encodeNativeNameBuffer('대한민국보츠한국봇'), RangeError); // 16 bytes (8 Korean chars)
});

test('validateNativeName validates legal names across length bounds and character sets', () => {
  // Valid ASCII alphanumeric names
  const validAscii = ['Bot1', 'Pilot123', 'HyperSuit01', 'Geren', 'Azonas12', '1234'];
  for (const name of validAscii) {
    const res = validateNativeName(name);
    assert.equal(res.valid, true, `Expected '${name}' to be valid`);
    assert.equal(res.byteLength, name.length);
  }

  // Valid Korean names (2 to 7 characters = 4 to 14 bytes)
  const validKorean = ['보츠', '대한민국', '한국어봇', '홍길동', '하이퍼수트'];
  for (const name of validKorean) {
    const res = validateNativeName(name);
    assert.equal(res.valid, true, `Expected Korean name '${name}' to be valid`);
    assert.equal(res.byteLength, name.length * 2);
  }

  // Valid mixed names
  const validMixed = ['HS보츠', 'Bot1봇', 'Patch1호'];
  for (const name of validMixed) {
    const res = validateNativeName(name);
    assert.equal(res.valid, true, `Expected mixed name '${name}' to be valid`);
  }

  // Exact boundary: 4 bytes (minimum)
  assert.equal(validateNativeName('ABCD').valid, true);
  assert.equal(validateNativeName('보츠').valid, true);

  // Exact boundary: 14 bytes (maximum)
  assert.equal(validateNativeName('12345678901234').valid, true);
  assert.equal(validateNativeName('대한민국보츠봇').valid, true); // 7 chars * 2 = 14 bytes
});

test('validateNativeName rejects names violating minimum 4-byte length constraint (error 0xbf / 191)', () => {
  const tooShort = [
    '', // 0 bytes
    'A', // 1 byte
    'AB', // 2 bytes
    'ABC', // 3 bytes
    '봇', // 2 bytes (1 Korean char < 4 bytes)
    '봇1', // 3 bytes (1 Korean char + 1 ASCII = 3 bytes)
  ];
  for (const name of tooShort) {
    const res = validateNativeName(name);
    assert.equal(res.valid, false, `Expected '${name}' to be rejected for length`);
    assert.equal(res.errorCode, 0xbf, 'Error code 0xbf for short names');
    assert.equal(res.errorId, 191);
    assert.match(res.message, /at least 4 characters long/);
  }
});

test('validateNativeName rejects names violating maximum 14-byte length constraint (error 0xbf / 191)', () => {
  const tooLong = [
    '123456789012345', // 15 bytes
    'Bot1234567890123', // 16 bytes
    '대한민국보츠한국봇', // 16 bytes (8 Korean chars)
    '대한민국보츠한국A', // 15 bytes (7 Korean chars + 1 ASCII)
  ];
  for (const name of tooLong) {
    const res = validateNativeName(name);
    assert.equal(res.valid, false, `Expected '${name}' to be rejected for length > 14 bytes`);
    assert.equal(res.errorCode, 0xbf);
    assert.equal(res.errorId, 191);
  }
});

test('validateNativeName rejects prohibited symbols, punctuation, whitespace, and control codes (error 0xc0 / 192)', () => {
  const prohibited = [
    'Bot 1', // Space
    ' Bot1', // Leading space
    'Bot1 ', // Trailing space
    'Bot\t1', // Tab
    'Bot\n1', // Newline
    'Bot!1', // Exclamation
    'Bot@1', // At sign
    'Bot#1', // Hash
    'Bot$1', // Dollar
    'Bot%1', // Percent
    'Bot^1', // Caret
    'Bot&1', // Ampersand
    'Bot*1', // Asterisk
    'Bot(1)', // Parentheses
    'Bot-1', // Hyphen
    'Bot+1', // Plus
    'Bot=1', // Equals
    'Bot,1', // Comma
    'Bot.1', // Period
    'Bot?1', // Question mark
    'Bot/1', // Slash
    'Bot\\1', // Backslash
    'Bot<1>', // Angle brackets
    'Bot:1', // Colon
    'Bot;1', // Semicolon
    'Bot"1"', // Quotes
    'Bot\'1', // Apostrophe
    'Bot~1', // Tilde
    'Bot`1', // Backtick
    'Bot|1', // Pipe
    'Bot{1}', // Braces
    'Bot🤖', // Emoji
    'Бот12', // Cyrillic
    'Βοτ12', // Greek
    'ぼつ12', // Hiragana
    'ボツ12', // Katakana
  ];

  for (const name of prohibited) {
    const res = validateNativeName(name);
    assert.equal(res.valid, false, `Expected '${name}' to be rejected for prohibited characters`);
    assert.equal(res.errorCode, 0xc0, 'Error code 0xc0 for invalid characters');
    assert.equal(res.errorId, 192);
    assert.match(res.message, /letters and numbers/);
  }
});

test('validateNativeName supports raw 0x423de0 mode 0 and mode 1 semantics', () => {
  // Raw mode 0 allows 0x41..0x7a which includes '_' (0x5f), '[', ']', '^', '`'
  const rawMode0Only = 'Bot_1';
  assert.equal(validateNativeName(rawMode0Only, { strictAlphanumeric: false }).valid, true);
  assert.equal(validateNativeName(rawMode0Only, { strictAlphanumeric: true }).valid, false);

  // Mode 1 (Chat/Room title) allows spaces, commas, periods, exclamation, and question marks
  const chatMessages = [
    'Hello World',
    'Ready?',
    'Wait, stop!',
    'Room 101.',
  ];
  for (const msg of chatMessages) {
    assert.equal(validateNativeName(msg, { mode: NATIVE_NAME_RULES.MODES.CHAT_OR_TITLE }).valid, true);
    assert.equal(validateNativeName(msg, { mode: NATIVE_NAME_RULES.MODES.CHARACTER_NAME }).valid, false);
  }
});

test('filterNativeNameInput strips prohibited characters and clamps byte length to 14 bytes', () => {
  // Strips whitespace
  assert.equal(filterNativeNameInput('Bot 1 2 3'), 'Bot123');
  assert.equal(filterNativeNameInput('  Pilot  '), 'Pilot');

  // Strips symbols and punctuation
  assert.equal(filterNativeNameInput('Bot!@#$%^&*()12'), 'Bot12');
  assert.equal(filterNativeNameInput('HS-01_A'), 'HS01A');

  // Preserves Korean Hangul syllables
  assert.equal(filterNativeNameInput('보츠! 1호'), '보츠1호');
  assert.equal(filterNativeNameInput('한국-어#봇'), '한국어봇');

  // Clamps byte length to 14 bytes
  // 20 ASCII chars -> first 14 chars
  assert.equal(filterNativeNameInput('12345678901234567890'), '12345678901234');
  assert.equal(getNativeNameByteLength(filterNativeNameInput('12345678901234567890')), 14);

  // 10 Korean chars (20 bytes) -> first 7 Korean chars (14 bytes)
  const tenKorean = '대한민국보츠봇짱친구'; // 10 chars = 20 bytes
  const filteredKorean = filterNativeNameInput(tenKorean);
  assert.equal(filteredKorean, '대한민국보츠봇'); // 7 chars = 14 bytes
  assert.equal(getNativeNameByteLength(filteredKorean), 14);

  // Mixed: 6 Korean chars (12 bytes) + 5 ASCII chars (5 bytes) = 17 bytes -> 6 Korean + 2 ASCII = 14 bytes
  assert.equal(filterNativeNameInput('대한민국보츠ABCDE'), '대한민국보츠AB');
  assert.equal(getNativeNameByteLength(filterNativeNameInput('대한민국보츠ABCDE')), 14);
});

test('createCharacter wire packet encodes native CP949 bytes into 15-byte name field (0x2afa)', () => {
  // ASCII name
  const pkt1 = createCharacter(5, 'testuser', 'Pilot123', 1);
  assert.equal(pkt1.length, 44);
  assert.equal(pkt1.readUInt16LE(0), 5); // clientNumber
  assert.equal(pkt1.readUInt32LE(2), 1); // bot type
  assert.equal(pkt1.subarray(6, 15).toString(), 'Htestuser');
  assert.equal(pkt1.subarray(29, 37).toString(), 'Pilot123');
  assert.equal(decodeNativeNameBuffer(pkt1.subarray(29, 44)), 'Pilot123');

  // Korean name
  const pkt2 = createCharacter(12, 'koreanuser', '보츠', 2);
  assert.equal(pkt2.length, 44);
  assert.equal(pkt2.readUInt16LE(0), 12);
  assert.equal(pkt2.readUInt32LE(2), 2);
  assert.equal(decodeNativeNameBuffer(pkt2.subarray(29, 44)), '보츠');

  // Rejections
  assert.throws(() => createCharacter(1, 'test', 'abc', 1), /Invalid character name/); // 3 bytes (< 4 bytes)
  assert.throws(() => createCharacter(1, 'test', '봇', 1), /Invalid character name/); // 2 bytes (< 4 bytes)
  assert.throws(() => createCharacter(1, 'test', '123456789012345', 1), /Invalid character name/); // 15 bytes (> 14 bytes)
  assert.throws(() => createCharacter(1, 'test', '대한민국보츠한국봇', 1), /Invalid character name/); // 16 bytes (> 14 bytes)
  assert.throws(() => createCharacter(1, 'test', 'Bot 1', 1), /Invalid character name/); // Space
  assert.throws(() => createCharacter(1, 'test', 'Bot@1', 1), /Invalid character name/); // Symbol
});

test('validateNativeName rejects unencodable Hangul code points in U+D7A4..U+D7FF with error 192', () => {
  // Code points U+D7A4..U+D7FF are unassigned or non-syllabic Jamo Extended-B
  const unencodable = [
    String.fromCharCode(0xd7a4) + String.fromCharCode(0xd7a4),
    String.fromCharCode(0xd7a5) + String.fromCharCode(0xd7a5),
    String.fromCharCode(0xd7b0) + String.fromCharCode(0xd7b0),
    String.fromCharCode(0xd7ff) + String.fromCharCode(0xd7ff),
  ];
  for (const name of unencodable) {
    const res = validateNativeName(name);
    assert.equal(res.valid, false, 'Unassigned Hangul code point must be rejected');
    assert.equal(res.errorCode, NATIVE_NAME_RULES.ERROR_CODE_INVALID_CHARS);
    assert.equal(res.errorId, NATIVE_NAME_RULES.STRING_ID_INVALID_CHARS);
    assert.match(res.message, /letters and numbers/);
  }
});

test('leaveRoom and roomList serialize native CP949 Korean names into fixed 15-byte fields', () => {
  // Korean name in leaveRoom (17 bytes: u16 clientNumber + 15 bytes name)
  const koreanLeave = leaveRoom(0x1234, '보츠');
  assert.equal(koreanLeave.length, 17);
  assert.equal(koreanLeave.readUInt16LE(0), 0x1234);
  assert.equal(decodeNativeNameBuffer(koreanLeave.subarray(2, 17)), '보츠');
  // First 4 bytes of name field are CP949 '보츠' (0xBA, 0xB8, 0xC3, 0xF7), followed by 11 NUL bytes
  assert.deepEqual(
    [...koreanLeave.subarray(2, 6)],
    [0xba, 0xb8, 0xc3, 0xf7]
  );
  for (let i = 6; i < 17; i++) {
    assert.equal(koreanLeave[i], 0);
  }

  // Korean name in roomList (21 bytes: u16 clientNumber + u16 page + u16 mode + 15 bytes name)
  const koreanRoomList = roomList(0x5678, 2, 1, '보츠');
  assert.equal(koreanRoomList.length, 21);
  assert.equal(koreanRoomList.readUInt16LE(0), 0x5678);
  assert.equal(koreanRoomList.readUInt16LE(2), 2);
  assert.equal(koreanRoomList.readUInt16LE(4), 1);
  assert.equal(decodeNativeNameBuffer(koreanRoomList.subarray(6, 21)), '보츠');

  // ASCII names remain bit-identical
  const asciiLeave = leaveRoom(0x1234, 'Pilot123');
  assert.deepEqual(asciiLeave, Buffer.from('341250696c6f7431323300000000000000', 'hex'));

  // Rejections on invalid names
  assert.throws(() => leaveRoom(1, ''), TypeError);
  assert.throws(() => leaveRoom(1, '123456789012345'), TypeError); // 15 bytes
  assert.throws(() => leaveRoom(1, '대한민국보츠한국봇'), TypeError); // 16 bytes
  assert.throws(() => roomList(1, 0, 1, ''), TypeError);
  assert.throws(() => roomList(1, 0, 1, '123456789012345'), TypeError);
});

test('decodeCharacter decodes native CP949 Korean character names without latin1 corruption', () => {
  const record = Buffer.alloc(1374);
  record.writeUInt16LE(1, 0); // status = 1 (valid character)
  const koreanBuf = encodeNativeNameBuffer('보츠', 15);
  record.set(koreanBuf, 2);
  record.writeUInt16LE(2, 17); // type = 2 (Azonas)

  const char = decodeCharacter(record);
  assert.equal(char.name, '보츠', 'Character name must be decoded as Korean Hangul, not latin1 mojibake');
  assert.equal(char.type, 2);

  // ASCII character name decodes cleanly
  const recordAscii = Buffer.alloc(1374);
  recordAscii.writeUInt16LE(1, 0);
  recordAscii.set(encodeNativeNameBuffer('SourceBot', 15), 2);
  assert.equal(decodeCharacter(recordAscii).name, 'SourceBot');
});

test('decodeRoomPlayer decodes native CP949 Korean player names from room snapshots', () => {
  const playerRecord = Buffer.alloc(208);
  playerRecord.set(encodeNativeNameBuffer('홍길동', 15), 172);
  playerRecord.writeInt16LE(15, 0); // level = 15

  const player = decodeRoomPlayer(playerRecord);
  assert.equal(player.name, '홍길동', 'Room player name must be decoded from CP949 buffer');
  assert.equal(player.level, 15);
});

test('filterNativeNameInput handles mixed Korean and ASCII boundary clamping without splitting DBCS syllables', () => {
  // 6 Korean syllables (12 bytes) + 1 Korean syllable (2 bytes) = 14 bytes (exact max)
  const exactMax = '대한민국보츠봇'; // 7 chars * 2 = 14 bytes
  assert.equal(filterNativeNameInput(exactMax), exactMax);
  assert.equal(getNativeNameByteLength(filterNativeNameInput(exactMax)), 14);

  // 6 Korean syllables (12 bytes) + 'A' (1 byte) + 1 Korean syllable (2 bytes) = 15 bytes
  // Clamps cleanly to 13 bytes (6 Korean chars + 'A'), dropping the 2nd Korean syllable instead of splitting
  const mixed15 = '대한민국보츠A봇';
  const filteredMixed = filterNativeNameInput(mixed15);
  assert.equal(filteredMixed, '대한민국보츠A');
  assert.equal(getNativeNameByteLength(filteredMixed), 13);

  // 6 Korean syllables (12 bytes) + 'XYZ' (3 bytes) = 15 bytes -> clamps cleanly to 14 bytes ('대한민국보츠XY')
  const mixedXyz = '대한민국보츠XYZ';
  assert.equal(filterNativeNameInput(mixedXyz), '대한민국보츠XY');
  assert.equal(getNativeNameByteLength(filterNativeNameInput(mixedXyz)), 14);

  // Non-string inputs
  assert.equal(filterNativeNameInput(null), '');
  assert.equal(filterNativeNameInput(undefined), '');
  assert.equal(filterNativeNameInput(12345), '');
});

