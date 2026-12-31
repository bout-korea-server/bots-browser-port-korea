// item.bin +130, read by 4ab9a0 (preview) and 4abad0 (match).
export const FLASHING_PART_MODE = 2;
export const TINTED_PART_MODE = 3;
export const PART_FLASH_RGB = Object.freeze([15, 15, 255]);
export const PART_TINT_RGB = Object.freeze([160, 96, 160]);

export function createPartFlashClock() {
  let startedAt = null;
  return time => {
    const now = Math.floor(time);
    startedAt ??= now;
    const elapsed = now - startedAt;
    if (elapsed > 2000) startedAt = now;
    return elapsed <= 1000;
  };
}
