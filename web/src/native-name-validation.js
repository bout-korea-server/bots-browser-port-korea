/**
 * Native Character Name Codepage & Byte Length Validation
 * Reconstructed from bots.exe disassembly:
 *
 * 1. Name Validation Routine 0x423de0 (FUN_00423de0):
 *    - Signature: int FUN_00423de0(const char *param_1, unsigned int param_2)
 *    - param_1: null-terminated multi-byte string (CP949 / ANSI)
 *    - param_2: mode flags (& 0xffff)
 *      - Mode 0: Character name validation
 *      - Mode 1: Chat message / Room title validation
 *    - Stack frame allocates 0x100 (256 bytes) WCHAR buffer at [EBP - 0x100].
 *    - Converts input multi-byte string via MultiByteToWideChar(CP_ACP, 0, param_1, strlen, NULL, 0)
 *      to determine wide character count (cchWideChar).
 *    - Converts with MultiByteToWideChar(CP_ACP, 0, param_1, strlen + 1, buffer, 0x80).
 *    - Mode 0 checks each WCHAR:
 *      - Digits '0'..'9': 0x30 <= ch <= 0x39 (0x423edb - 0x423ef3)
 *      - ASCII letters/range 'A'..'z': 0x41 <= ch <= 0x7a (0x423f05 - 0x423f1d)
 *      - Korean Hangul Syllables: 0xac00 <= ch <= 0xd7ff (0x423f2f - 0x423f4c)
 *      - Returns 1 (MOV EAX, 1 at 0x423f5a) if all characters pass.
 *      - Returns 0 (XOR EAX, EAX at 0x423f4e) if any character fails.
 *    - Mode 1 checks each WCHAR:
 *      - Allows Mode 0 characters plus:
 *        - Space ' ': 0x20 (0x42402d)
 *        - Exclamation '!': 0x21 (0x424042)
 *        - Comma ',': 0x2c (0x424057)
 *        - Period '.': 0x2e (0x42406c)
 *        - Question '?': 0x3f (0x424081)
 *      - Returns 1 (0x42408f) if all pass, 0 (0x424086) on failure.
 *
 * 2. Character Creation Request Routine 0x529370 (FUN_00529370 / CLogIn::RequestNewCharacter):
 *    - Retrieves EditBox text: local_c = (char *)thunk_FUN_0040c820()
 *    - Byte length check: sVar1 = strlen(local_c)
 *      - if (sVar1 < 4): triggers error 0xbf (191 in Bots/string.txt):
 *        "Invalid BOT name.  The name must be at least 4 characters long."
 *    - Character validation: iVar2 = thunk_FUN_00423de0(local_c, 0)
 *      - if (iVar2 == 0): triggers error 0xc0 (192 in Bots/string.txt):
 *        "Invalid BOT name.  The name can only contain letters and numbers."
 *    - Destination buffer: local_1b [15] (15 bytes at EBP - 0x1b).
 *      - Maximum name byte length: 14 bytes + 1 null terminator byte = 15 bytes.
 *    - Creation packet: Command 0x2afa, 44 bytes:
 *      - Offset 0 (2 bytes): clientnumber u16 LE
 *      - Offset 2 (4 bytes): bot type u32 LE (1=Patch/Hypersuit, 2=Surge/Azonas, 3=Ram/Geren)
 *      - Offset 6 (23 bytes): account name ('H' + username)
 *      - Offset 29 (15 bytes): character name field (CP949 / ANSI, zero-padded)
 */

export const NATIVE_NAME_RULES = Object.freeze({
  MIN_BYTES: 4,
  MAX_BYTES: 14,
  BUFFER_SIZE: 15,
  ROUTINE_ADDRESS: 0x423de0,
  CALLER_ADDRESS: 0x529370,
  ERROR_CODE_TOO_SHORT: 0xbf, // 191 decimal
  ERROR_CODE_INVALID_CHARS: 0xc0, // 192 decimal
  STRING_ID_TOO_SHORT: 191,
  STRING_ID_INVALID_CHARS: 192,
  STRING_MSG_TOO_SHORT: 'Invalid BOT name.  The name must be at least 4 characters long.',
  STRING_MSG_INVALID_CHARS: 'Invalid BOT name.  The name can only contain letters and numbers.',
  MODES: Object.freeze({
    CHARACTER_NAME: 0,
    CHAT_OR_TITLE: 1,
  }),
});

/**
 * Check if a code point is an ASCII digit ('0'..'9': 0x30..0x39).
 * Native: 0x423edb CMP ECX, 0x30 / 0x423ef0 CMP EAX, 0x39
 */
export function isNativeAsciiDigit(cp) {
  return cp >= 0x30 && cp <= 0x39;
}

/**
 * Check if a code point is an ASCII letter ('A'..'Z' or 'a'..'z').
 */
export function isNativeAsciiLetter(cp) {
  return (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
}

/**
 * Check if a code point is ASCII alphanumeric ('0'..'9', 'A'..'Z', 'a'..'z').
 */
export function isNativeAsciiAlphanumeric(cp) {
  return isNativeAsciiDigit(cp) || isNativeAsciiLetter(cp);
}

/**
 * Check if a code point is a valid Korean Hangul Syllable in CP949.
 * Native bots.exe 0x423f2f - 0x423f4c compares 0xac00 <= ch <= 0xd7ff.
 * In Unicode and Windows CP949, all 11,172 assigned Hangul Syllables span U+AC00..U+D7A3.
 * Code points U+D7A4..U+D7FF are unassigned or non-syllabic Jamo Extended-B and cannot be encoded in CP949.
 */
export function isNativeHangulCodePoint(cp) {
  return cp >= 0xac00 && cp <= 0xd7a3;
}

/**
 * Exact condition 2 from native bots.exe 0x423de0:
 * 0x423f05 CMP EDX, 0x41 / 0x423f1a CMP ECX, 0x7a (0x41..0x7a).
 * Note: includes ASCII letters and the characters [ \ ] ^ _ ` between 'Z' and 'a'.
 */
export function isNativeRawMode0Char(cp) {
  return (
    (cp >= 0x30 && cp <= 0x39) ||
    (cp >= 0x41 && cp <= 0x7a) ||
    (cp >= 0xac00 && cp <= 0xd7ff)
  );
}

/**
 * Exact condition for Mode 1 (chat message / room title) from bots.exe 0x423f64 - 0x424084:
 * Mode 0 set plus ' ' (0x20), '!' (0x21), ',' (0x2c), '.' (0x2e), '?' (0x3f).
 */
export function isNativeMode1Char(cp) {
  return (
    isNativeRawMode0Char(cp) ||
    cp === 0x20 ||
    cp === 0x21 ||
    cp === 0x2c ||
    cp === 0x2e ||
    cp === 0x3f
  );
}

/**
 * CP949 Hangul Syllable Lookup Tables
 *
 * All 11,172 Korean Hangul Syllables (U+AC00..U+D7A3) map 1:1 to CP949 2-byte sequences:
 * - 2,350 KS X 1001 (EUC-KR) syllables: Lead 0xB0..0xC8, Trail 0xA1..0xFE.
 * - 8,822 Unified Hangul Code (UHC) extended syllables: Lead 0x81..0xC6, sequential in Unicode.
 */
let cp949Initialized = false;
const unicodeToCp949Map = new Map();
const cp949ToUnicodeMap = new Map();

function ensureCp949Tables() {
  if (cp949Initialized) return;
  cp949Initialized = true;

  // 1. Decode all 2,350 EUC-KR syllables using built-in TextDecoder('euc-kr')
  try {
    const decoder = new TextDecoder('euc-kr');
    for (let b1 = 0xb0; b1 <= 0xc8; b1++) {
      for (let b2 = 0xa1; b2 <= 0xfe; b2++) {
        const str = decoder.decode(new Uint8Array([b1, b2]));
        if (str.length === 1) {
          const cp = str.charCodeAt(0);
          if (cp >= 0xac00 && cp <= 0xd7af) {
            const word = (b1 << 8) | b2;
            unicodeToCp949Map.set(cp, word);
            cp949ToUnicodeMap.set(word, cp);
          }
        }
      }
    }
  } catch {
    // Fallback if TextDecoder('euc-kr') is unavailable in host
  }

  // KS X 1001 compatibility jamo and symbols used in Korean chat.
  // Keep character-name validation separate; this only expands the byte codec.
  for(let cp=0x3131;cp<=0x3163;cp++){
    const word=0xa4a1+cp-0x3131;unicodeToCp949Map.set(cp,word);cp949ToUnicodeMap.set(word,cp);
  }
  try{
    const decoder=new TextDecoder('euc-kr',{fatal:true});
    for(let lead=0xa1;lead<=0xfe;lead++)for(let trail=0xa1;trail<=0xfe;trail++){
      try{
        const str=decoder.decode(new Uint8Array([lead,trail]));
        if(str.length!==1||str.charCodeAt(0)===0xfffd)continue;
        const cp=str.charCodeAt(0),word=(lead<<8)|trail;
        if(!unicodeToCp949Map.has(cp))unicodeToCp949Map.set(cp,word);
        cp949ToUnicodeMap.set(word,cp);
      }catch{}
    }
  }catch{}
  // 2. Generate UHC slots: Lead 0x81..0xC6 with valid non-EUC-KR trail bytes
  const uhcSlots = [];
  for (let b1 = 0x81; b1 <= 0xc6; b1++) {
    for (let b2 = 0x41; b2 <= 0xfe; b2++) {
      if (
        (b2 >= 0x41 && b2 <= 0x5a) ||
        (b2 >= 0x61 && b2 <= 0x7a) ||
        (b2 >= 0x81 && b2 <= 0xfe)
      ) {
        // Skip KS X 1001 EUC-KR range (Lead 0xA1..0xC6, Trail 0xA1..0xFE)
        if (b1 >= 0xa1 && b1 <= 0xc6 && b2 >= 0xa1 && b2 <= 0xfe) continue;
        uhcSlots.push((b1 << 8) | b2);
      }
    }
  }

  // 3. Map remaining non-EUC-KR Hangul syllables sequentially in Unicode order
  let uhcIdx = 0;
  for (let cp = 0xac00; cp <= 0xd7a3; cp++) {
    if (!unicodeToCp949Map.has(cp)) {
      if (uhcIdx < uhcSlots.length) {
        const word = uhcSlots[uhcIdx++];
        unicodeToCp949Map.set(cp, word);
        cp949ToUnicodeMap.set(word, cp);
      }
    }
  }
}

/**
 * Encode a JavaScript string containing ASCII and/or Korean Hangul into CP949 bytes.
 * @param {string} str - Input string
 * @returns {Uint8Array} - CP949 byte sequence
 */
export function encodeCp949(str) {
  ensureCp949Tables();
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const cp = str.codePointAt(i);
    if (cp > 0xffff) {
      i++; // Surrogate pair (not allowed in native CP949 character names)
      throw new TypeError(`Code point U+${cp.toString(16)} cannot be encoded in CP949`);
    }
    if (cp <= 0x7f) {
      bytes.push(cp);
    } else {
      const word = unicodeToCp949Map.get(cp);
      if (word !== undefined) {
        bytes.push((word >> 8) & 0xff, word & 0xff);
      } else {
        throw new TypeError(`Character '${str[i]}' (U+${cp.toString(16)}) cannot be encoded in CP949`);
      }
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Decode CP949 bytes to a JavaScript string.
 * @param {Uint8Array|number[]} bytes - CP949 byte sequence
 * @returns {string} - Decoded string
 */
export function decodeCp949(bytes) {
  ensureCp949Tables();
  let result = '';
  for (let i = 0; i < bytes.length && bytes[i] !== 0; i++) {
    const b1 = bytes[i];
    if (b1 <= 0x7f) {
      result += String.fromCharCode(b1);
    } else if (i + 1 < bytes.length) {
      const b2 = bytes[++i];
      const word = (b1 << 8) | b2;
      const cp = cp949ToUnicodeMap.get(word);
      if (cp !== undefined) {
        result += String.fromCharCode(cp);
      } else {
        // Fallback: decode replacement
        result += '\ufffd';
      }
    } else {
      result += '\ufffd';
    }
  }
  return result;
}

/**
 * Calculate the byte length of a string in native CP949 encoding.
 * - ASCII characters (0x00..0x7F) occupy 1 byte.
 * - Korean Hangul Syllables (0xAC00..0xD7AF) occupy 2 bytes.
 * - Other code points return their respective CP949 byte length or null if invalid.
 *
 * @param {string} str - Input string
 * @returns {number} - Byte length in CP949
 */
export function getNativeNameByteLength(str) {
  if (typeof str !== 'string') return 0;
  let byteLen = 0;
  for (let i = 0; i < str.length; i++) {
    const cp = str.codePointAt(i);
    if (cp > 0xffff) {
      i++;
      byteLen += 4; // non-BMP
      continue;
    }
    if (cp <= 0x7f) {
      byteLen += 1;
    } else if (isNativeHangulCodePoint(cp)) {
      byteLen += 2;
    } else {
      byteLen += 2; // CJK / DBCS 2-byte width
    }
  }
  return byteLen;
}

/**
 * Validate a character name against bots.exe rules (0x423de0 and 0x529370).
 *
 * Validation checks:
 * 1. String type and non-empty.
 * 2. Byte length in CP949:
 *    - Minimum 4 bytes (native 0x529370 strlen check; error 0xbf / 191).
 *    - Maximum 14 bytes (native local_1b buffer of 15 bytes null-terminated; error 0xbf / 191).
 * 3. Allowed character set (native 0x423de0 Mode 0):
 *    - ASCII digits: '0'..'9'
 *    - ASCII letters: 'A'..'Z', 'a'..'z' (strict) or 'A'..'z' (raw native 0x41..0x7a)
 *    - Korean Hangul Syllables: U+AC00..U+D7AF
 *    - Prohibited: whitespace, punctuation, symbols, control codes.
 *
 * @param {string} name - Character name to validate
 * @param {object} [options]
 * @param {boolean} [options.strictAlphanumeric=true] - If true, restricts ASCII to [0-9A-Za-z] (UI requirement).
 *                                                      If false, uses raw 0x423de0 range [0x41..0x7a].
 * @param {number} [options.mode=0] - 0 for character name, 1 for chat/room title.
 * @returns {{ valid: boolean, errorCode?: number, errorId?: number, message?: string, byteLength: number, charCount: number }}
 */
export function validateNativeName(name, { strictAlphanumeric = true, mode = NATIVE_NAME_RULES.MODES.CHARACTER_NAME } = {}) {
  if (typeof name !== 'string') {
    return {
      valid: false,
      errorCode: NATIVE_NAME_RULES.ERROR_CODE_TOO_SHORT,
      errorId: NATIVE_NAME_RULES.STRING_ID_TOO_SHORT,
      message: NATIVE_NAME_RULES.STRING_MSG_TOO_SHORT,
      byteLength: 0,
      charCount: 0,
    };
  }

  const byteLength = getNativeNameByteLength(name);
  const charCount = name.length;

  // Length checks (native 0x529370): min 4 bytes, max 14 bytes
  if (byteLength < NATIVE_NAME_RULES.MIN_BYTES) {
    return {
      valid: false,
      errorCode: NATIVE_NAME_RULES.ERROR_CODE_TOO_SHORT,
      errorId: NATIVE_NAME_RULES.STRING_ID_TOO_SHORT,
      message: NATIVE_NAME_RULES.STRING_MSG_TOO_SHORT,
      byteLength,
      charCount,
    };
  }

  if (byteLength > NATIVE_NAME_RULES.MAX_BYTES) {
    return {
      valid: false,
      errorCode: NATIVE_NAME_RULES.ERROR_CODE_TOO_SHORT,
      errorId: NATIVE_NAME_RULES.STRING_ID_TOO_SHORT,
      message: `Invalid BOT name.  The name cannot exceed ${NATIVE_NAME_RULES.MAX_BYTES} bytes.`,
      byteLength,
      charCount,
    };
  }

  // Character set validation (native 0x423de0)
  for (let i = 0; i < name.length; i++) {
    const cp = name.codePointAt(i);
    if (cp > 0xffff) {
      return {
        valid: false,
        errorCode: NATIVE_NAME_RULES.ERROR_CODE_INVALID_CHARS,
        errorId: NATIVE_NAME_RULES.STRING_ID_INVALID_CHARS,
        message: NATIVE_NAME_RULES.STRING_MSG_INVALID_CHARS,
        byteLength,
        charCount,
      };
    }

    if (mode === NATIVE_NAME_RULES.MODES.CHAT_OR_TITLE) {
      if (!isNativeMode1Char(cp) || (cp > 0x7f && !isNativeHangulCodePoint(cp))) {
        return {
          valid: false,
          errorCode: NATIVE_NAME_RULES.ERROR_CODE_INVALID_CHARS,
          errorId: NATIVE_NAME_RULES.STRING_ID_INVALID_CHARS,
          message: NATIVE_NAME_RULES.STRING_MSG_INVALID_CHARS,
          byteLength,
          charCount,
        };
      }
    } else {
      // Mode 0: Character name
      let allowed = false;
      if (strictAlphanumeric) {
        allowed = isNativeAsciiAlphanumeric(cp) || isNativeHangulCodePoint(cp);
      } else {
        allowed = isNativeRawMode0Char(cp) && (cp <= 0x7f || isNativeHangulCodePoint(cp));
      }

      if (!allowed) {
        return {
          valid: false,
          errorCode: NATIVE_NAME_RULES.ERROR_CODE_INVALID_CHARS,
          errorId: NATIVE_NAME_RULES.STRING_ID_INVALID_CHARS,
          message: NATIVE_NAME_RULES.STRING_MSG_INVALID_CHARS,
          byteLength,
          charCount,
        };
      }
    }
  }

  return {
    valid: true,
    byteLength,
    charCount,
  };
}

/**
 * Client-side input filter for character creation EditBox.
 * Filters out prohibited symbols, punctuation, whitespace, and control codes,
 * and truncates the string so its CP949 byte length does not exceed maxBytes (14).
 *
 * @param {string} input - Raw input string
 * @param {object} [options]
 * @param {number} [options.maxBytes=14] - Maximum allowed byte length
 * @param {boolean} [options.strictAlphanumeric=true] - Restrict to ASCII alphanumeric and Korean Hangul
 * @returns {string} - Filtered and length-capped string
 */
export function filterNativeNameInput(input, { maxBytes = NATIVE_NAME_RULES.MAX_BYTES, strictAlphanumeric = true } = {}) {
  if (typeof input !== 'string') return '';
  let filtered = '';
  let currentBytes = 0;

  for (let i = 0; i < input.length; i++) {
    const cp = input.codePointAt(i);
    if (cp > 0xffff) {
      i++; // Skip surrogate pair
      continue;
    }

    // Check character admission
    let allowed = false;
    let charBytes = 1;
    if (strictAlphanumeric) {
      if (isNativeAsciiAlphanumeric(cp)) {
        allowed = true;
        charBytes = 1;
      } else if (isNativeHangulCodePoint(cp)) {
        allowed = true;
        charBytes = 2;
      }
    } else {
      if (isNativeRawMode0Char(cp) && (cp <= 0x7f || isNativeHangulCodePoint(cp))) {
        allowed = true;
        charBytes = cp <= 0x7f ? 1 : 2;
      }
    }

    if (!allowed) continue;

    // Byte length constraint
    if (currentBytes + charBytes > maxBytes) {
      break;
    }

    filtered += input[i];
    currentBytes += charBytes;
  }

  return filtered;
}

/**
 * Encode a character name into a fixed native buffer (15 bytes, zero-padded, null-terminated).
 * Corresponds to local_1b in FUN_00529370 and wire offset 29..44 in 0x2afa.
 *
 * @param {string} name - Character name
 * @param {number} [bufferSize=15] - Buffer length (default: 15)
 * @returns {Uint8Array} - 15-byte Uint8Array
 */
export function encodeNativeNameBuffer(name, bufferSize = NATIVE_NAME_RULES.BUFFER_SIZE) {
  const buffer = new Uint8Array(bufferSize);
  const encoded = encodeCp949(name);
  if (encoded.length >= bufferSize) {
    throw new RangeError(`Name CP949 byte length (${encoded.length}) must be less than buffer size (${bufferSize}) to allow null terminator`);
  }
  buffer.set(encoded, 0);
  buffer[encoded.length] = 0; // null terminator
  return buffer;
}

/**
 * Decode a character name from a fixed native buffer (15 bytes).
 *
 * @param {Uint8Array|Buffer|number[]} buffer - 15-byte buffer
 * @returns {string} - Decoded character name string
 */
export function decodeNativeNameBuffer(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return decodeCp949(bytes);
}
