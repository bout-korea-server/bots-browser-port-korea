import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { battleStart } from '../server/native-wire.mjs';
import { createNativeCrtRng } from '../src/native-rng.js';

const { tables } = JSON.parse(readFileSync(new URL('../assets/ui/maps.json', import.meta.url), 'utf8'));
const records = tables.battle.records;

test('Battle Start converts every room map selection to its zero-based row', () => {
  assert.equal(records.length, 9);
  assert.equal(battleStart(1, 1, 0x1234, records).toString('hex'), '010000003412');
  assert.equal(battleStart(600, 9, 0xffff, records).toString('hex'), '58020800ffff');
  for (const [row, record] of records.entries()) {
    assert.equal(battleStart(1, record.wireId, 0, records).readUInt16LE(2), row);
  }
});

test('Random Battle Start consumes CRT draws across all rows until an eligible map wins', () => {
  const rng = createNativeCrtRng(1);
  assert.equal(battleStart(1, 0, 0x1234, records, rng).readUInt16LE(2), 41 % 9);
  assert.equal(rng.nextInt(), 18467);

  const limited = records.slice(0, 3).map((record, row) => ({
    ...record, fields: [...record.fields.slice(0, 5), row === 1 ? '1' : '0'],
  }));
  rng.seed(1);
  // 41 % 3 and 18467 % 3 both hit row 2, then 6334 % 3 selects row 1.
  assert.equal(battleStart(1, 0, 0x1234, limited, rng).toString('hex'), '010001003412');
  assert.equal(rng.nextInt(), 26500);
  assert.equal(battleStart(1, 3, 0, limited).readUInt16LE(2), 2);
});

test('Battle Start rejects invalid fields and a random pool with no eligible row', () => {
  const rng = createNativeCrtRng(1);
  for (const fields of [[0, 1, 0], [601, 1, 0], [1, -1, 0], [1, 10, 0],
    [1, 1.5, 0], [1, 1, -1], [1, 1, 0x10000]]) {
    assert.throws(() => battleStart(...fields, records, rng), TypeError);
  }
  assert.throws(() => battleStart(1, 1, 0, []), TypeError);
  assert.throws(() => battleStart(1, 0, 0, records), TypeError);
  assert.throws(() => battleStart(1, 0, 0, [{ fields: ['', '', '', '', '', '0'] }], rng), TypeError);
  assert.equal(rng.state, 1);
});
