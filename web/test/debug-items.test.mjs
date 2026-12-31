import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createApp} from '../server.mjs';
import {ModuleHost} from '../server/modules/host.mjs';
import {BUILTIN_MODULES} from '../server/modules/builtins.mjs';
import {ClientSessions, GameConnection} from '../server/client-session.mjs';
import {DEBUG_GRANT_COMMAND, DEBUG_GRANT_REPLY, nativeEquipFamily} from '../server/native-inventory.mjs';
import {createOriginPolicy} from '../server/origin-policy.mjs';
import {debugItemDetails, filterDebugItems, offShopItemIndex} from '../src/debug-items.js';
import {itemIcon, itemTooltipSections, previewParts, sellCheck, sellConfirmationText} from '../src/native-inventory-view.js';

const catalogue = JSON.parse(readFileSync(new URL('../assets/ui/items.json', import.meta.url)));
const offShop = offShopItemIndex(catalogue);

test('off-shop special items can be cleared through the zero-Gigas shop sale', () => {
  const entries = [...offShop.values()].filter(entry => entry.category === 'Special items');
  assert.equal(entries.length, 9);
  for (const {item} of entries) {
    assert.equal(item.sellGigas, 0);
    assert.equal(item.unknown52, 0);
    assert.deepEqual(sellCheck(item), {ok:true});
    assert.match(sellConfirmationText(item), /from your inventory for 0 Gigas/);
    assert.equal(itemTooltipSections(item).some(line => line.text === 'Cannot be sold to the store.'), false);
    assert.equal(nativeEquipFamily(item.id, 1).family, undefined);
  }
  const stash = catalogue.items.find(item => item.id === 5010300);
  assert.equal(sellCheck(stash).ok, false);
});

test('drop heads route through wear-parts and render as an overlay on any bot', () => {
  const item = offShop.get(9412201).item;
  assert.equal(item.name, 'Lucius(Drop)');
  assert.match(itemIcon(item).atlas, /slot_cash_head/);
  for (const [index, stem] of ['hs', 'az', 'gr'].entries()) {
    assert.deepEqual(nativeEquipFamily(item.id, index+1), {family:'parts'});
    assert.equal(previewParts({parts:{head:1110100}, coin:{headCoin:item.id}}, index+1).head, `${stem}_220_head`);
  }
  assert.equal(nativeEquipFamily(9080101, 1).family, undefined);
});

test('F2 catalogue uses every off-shop ID and retains searchable duplicate labels', () => {
  assert.equal(offShop.size, 1625);
  assert.equal(offShop.has(1110100), false);
  assert.equal(offShop.has(4040100), false, 'shop card headers also count as listed');
  assert.equal(offShop.get(4041100).category, 'Transformation packs');
  assert.equal(offShop.get(1321300).category, 'Ram parts');
  assert.equal(offShop.get(3022107).records.length, 8);
  assert.equal(filterDebugItems([...offShop.values()], 'Field guns', 'DoubleBeam').some(entry => entry.item.id === 3022107), true);
  assert.deepEqual(filterDebugItems([...offShop.values()], 'Mercenary packs', '4041100'), []);
  const frost = offShop.get(4041200).item;
  assert.equal(debugItemDetails(frost).duration, 'Duration: 7 Days');
  assert.match(debugItemDetails(frost).description, /snowman robot/);
  assert.match(itemIcon(frost).atlas, /slot_transpk/);
  assert.equal(debugItemDetails(offShop.get(4050500).item).description, null);
  assert.equal(itemIcon(offShop.get(9080101).item), null);
});

function grantReply(slot, id) {
  const payload = Buffer.alloc(140);
  payload[0] = 1;
  payload[1] = slot;
  payload[4] = 15;
  payload.writeUInt32LE(id, 5 + slot * 9);
  payload.writeUInt32LE(168, 9 + slot * 9);
  payload[13 + slot * 9] = 4;
  return payload;
}

test('debug grant refreshes the session from the channel reply and rejects failures', async () => {
  const game = new GameConnection();
  Object.assign(game, {connected:true, character:{name:'Pilot', gigas:777}, coins:220});
  let writes = 0;
  let payload = grantReply(3, 4041200);
  game.request = async (command, body, reply) => {
    writes++;
    assert.equal(command, DEBUG_GRANT_COMMAND);
    assert.equal(reply, DEBUG_GRANT_REPLY);
    assert.equal(body.readUInt32LE(), 4041200);
    return {payload};
  };
  for (const id of [4040100, 9999999, '4041200']) {
    await assert.rejects(game.debugGrantItem(id), {code:'INVALID_INPUT'});
  }
  game.room = {number:7};
  await assert.rejects(game.debugGrantItem(4041200), {code:'IN_ROOM'});
  assert.equal(writes, 0);
  game.room = null;
  assert.equal(await game.debugGrantItem(4041200), 3);
  assert.deepEqual(game.inventoryMeta[3], {id:4041200, days:168, flag:4});
  payload = Buffer.from([0, 0x44]);
  await assert.rejects(game.debugGrantItem(4041200), {code:'INVENTORY_FULL'});
  payload = grantReply(3, 1111200);
  await assert.rejects(game.debugGrantItem(4041200), {code:'DEBUG_REJECTED'});
  assert.equal(game.inventory[3], 4041200);
  assert.equal(game.character.gigas, 777);
  assert.equal(game.coins, 220);
});

test('HTTP debug grant requires an admin and acts on the requesting session', async () => {
  const sessions = new ClientSessions();
  const game = new GameConnection();
  Object.assign(game, {connected:true, character:{name:'Pilot'}});
  game.request = async () => ({payload:grantReply(0, 4041200)});
  const token = 'a'.repeat(64);
  sessions.sessions.set(token, {username:'pilot', token, game});
  const originPolicy = createOriginPolicy({trustProxy:true, adminToken:'fixture-admin'});
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'bots-debug-items-'));
  const dbgHost = new ModuleHost({
    modulesFile: path.join(tmpDir, 'modules.json'),
    modsDir: path.join(tmpDir, 'mods'),
    builtins: BUILTIN_MODULES,
    backgroundIntervalMs: 0,
  });
  const app = await createApp({sessions, originPolicy, moduleHost: dbgHost});
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${app.address().port}`;
  const post = (extra = {}) => fetch(`${origin}/api/client/debug-grant-item`, {
    method:'POST',
    headers:{origin, 'content-type':'application/json', ...extra},
    body:JSON.stringify({itemId:4041200, name:'OtherBot'}),
  });
  try {
    const signedIn = {'x-bots-session':token};
    const disabledRes = await post(signedIn);
    assert.equal(disabledRes.status, 403);
    assert.equal((await disabledRes.json()).code, 'MODULE_DISABLED');
    await dbgHost.setModuleEnabled('debug-mode', true);
    assert.equal((await post({...signedIn, 'x-forwarded-for':'198.51.100.11'})).status, 403);
    assert.equal((await post()).status, 401);
    const response = await post(signedIn);
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.debugGrantedSlot, 0);
    assert.equal(result.game.character.name, 'Pilot');
    assert.equal(result.game.inventory[0], 4041200);
  } finally {
    await new Promise(resolve => app.close(resolve));
    sessions.close();
    dbgHost.close();
    await fs.rm(tmpDir, {recursive:true, force:true});
  }
});
