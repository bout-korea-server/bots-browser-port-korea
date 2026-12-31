import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { detectTextureFormat } from '../src/texture-format.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { DDSLoader } from 'three/addons/loaders/DDSLoader.js';

const client = new URL('../../assets/game-data/', import.meta.url);

test('actual proprietary texture suffixes contain different image formats', async () => {
  const jpeg = await fs.readFile(new URL('data/models/az_000_head.ba0', client));
  const mapJpeg = await fs.readFile(new URL('data/maps/base_fightplain/0000.oa0', client));
  const tga = await fs.readFile(new URL('data/models/aura_010.oa0', client));
  assert.equal(detectTextureFormat(jpeg), 'JPEG');
  assert.equal(detectTextureFormat(mapJpeg), 'JPEG');
  assert.equal(detectTextureFormat(tga), 'TGA');
  // Decode actual renamed TGA data through the same Three.js loader used in-browser.
  const decoded = new TGALoader().parse(tga.buffer.slice(tga.byteOffset, tga.byteOffset + tga.byteLength));
  assert.equal(decoded.width, 64);
  assert.equal(decoded.height, 64);
  assert.equal(decoded.data.length, 64 * 64 * 4);
});

test('actual DDS atlas chooses the compressed loader and exposes its declared dimensions', async t => {
  const { existsSync } = await import('node:fs');
  const ddsUrl = new URL('data/ui/slot_az_head.dds', client);
  if (!existsSync(ddsUrl)) return t.skip('raw UI DDS not bundled (UI served as PNG/WebP)');
  const dds = await fs.readFile(ddsUrl);
  assert.equal(detectTextureFormat(dds), 'DDS');
  const decoded = new DDSLoader().parse(dds.buffer.slice(dds.byteOffset, dds.byteOffset + dds.byteLength), true);
  assert.ok(decoded.width > 0 && decoded.height > 0);
  assert.ok(decoded.mipmaps.length > 0);
});

test('header detection respects byte views, PNG signature, and invalid/truncated input', () => {
  const padded = Uint8Array.from([0, 0, 0xff, 0xd8, 0xff, 0xe0, 0]);
  assert.equal(detectTextureFormat(padded.subarray(2, 6)), 'JPEG');
  assert.equal(detectTextureFormat(Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])), 'PNG');
  for (const bytes of [new Uint8Array(), Uint8Array.from([0xff, 0xd8]), Uint8Array.from([137, 80, 78, 71]), new Uint8Array(18)]) assert.throws(() => detectTextureFormat(bytes), /texture header/);
});
