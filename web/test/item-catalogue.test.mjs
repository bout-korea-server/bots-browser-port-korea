import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const catalogue = JSON.parse(readFileSync(new URL('../assets/ui/items.json', import.meta.url), 'utf8'));
const byId = (id) => catalogue.items.find((item) => item.id === id);

test('item.bin / shop.bin counts and layout', () => {
  assert.equal(catalogue.source.items.recordSize, 236);
  assert.equal(catalogue.source.items.count, 2654);
  assert.equal(catalogue.items.length, 2654);
  assert.equal(catalogue.source.shop.recordSize, 108);
  assert.equal(catalogue.shop.entries.length, 476);
  assert.deepEqual(catalogue.shop.layout.map((tab) => tab.tab), [1, 2, 3, 4, 5]);
  const ids = new Set(catalogue.items.map((item) => item.id));
  for (const entry of catalogue.shop.entries) {
    for (const id of [...entry.headIds, ...entry.itemIds]) if (id) assert.ok(ids.has(id), `shop id ${id}`);
  }
});

test('spot checks agree with install.sql bout_items', () => {
  // (1110103, 'Hammer-HeadCRT(+3)', 1, 0, 1200, 300, 0, 0, 1, 1, 'hpp,66; crit,75; ')
  assert.deepEqual(
    (({ name, level, buyGigas, sellGigas, buyCoins, days, part, bot }) => ({ name, level, buyGigas, sellGigas, buyCoins, days, part, bot }))(byId(1110103)),
    { name: 'Hammer-HeadCRT(+3)', level: 1, buyGigas: 1200, sellGigas: 300, buyCoins: 0, days: 0, part: 1, bot: 1 });
  assert.equal(byId(1110103).stats.hpp, 66);
  assert.equal(byId(1110103).stats.crit, 75);
  // (1120100, 'Hammer-Head', ..., 1, 2, 'atttransmin,18; atttransmax,21; ')
  const arms = byId(1120100);
  assert.equal(arms.part, 2);
  assert.equal(arms.stats.atttransmin, 18);
  assert.equal(arms.stats.atttransmax, 21);
  // (3070401, 'AllStars', 1, 1, 0, 90, 120, 7, 0, 10, 'hpp,85; transbotatt,300; ')
  const flag = byId(3070401);
  assert.equal(flag.name, 'AllStars');
  assert.equal(flag.buyCoins, 120);
  assert.equal(flag.sellGigas, 90);
  assert.equal(flag.days, 7);
  assert.equal(flag.priceType, 2);
  assert.equal(flag.part, 10);
  assert.equal(flag.bot, 0);
});

test('recorded cross-check is exact for level/days/priceType/bot', () => {
  const fields = catalogue.crossCheck.fields;
  for (const key of ['level', 'days', 'priceType', 'bot']) assert.equal(fields[key].matched, fields[key].compared, key);
  assert.equal(fields.stats.hpp.matched, fields.stats.hpp.compared);
});

test('browser item names and descriptions are in English, including off-shop and drop variants', () => {
  const hangul = /\p{Script=Hangul}/u;
  for (const item of catalogue.items) {
    assert.doesNotMatch(item.name, hangul, `item ${item.id} name`);
    assert.doesNotMatch(item.description, hangul, `item ${item.id} description`);
  }
  for (const entry of catalogue.shop.entries) assert.doesNotMatch(entry.name, hangul);
  assert.equal(byId(7412300).name, 'Dr. Bout');
  assert.equal(byId(9412301).name, 'Dr. Bout(Drop)');
  assert.match(byId(7412300).description, /Critical Hit, Evade, or Special Transformation/);
  assert.equal(byId(9022301).name, 'Rascal(Drop)');
  assert.match(byId(9022301).description, /penguin.*BOT/);
  assert.equal(byId(3070901).name, 'Soccer Ball Balloon');
  assert.equal(byId(4051508).name, 'Big Sword(Drop)');
  const sharedId = catalogue.items.filter(item => item.id === 3022107);
  assert.equal(sharedId.length, 8);
  const triangle = sharedId.find(item => item.name === 'Triangle-Beam(Drop)');
  assert.match(triangle.description, /three fast laser shots/);
  assert.equal(triangle.descriptionUnterminated, true);
});
