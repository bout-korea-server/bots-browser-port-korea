import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {NATIVE_CREATE_BOT_DESCRIPTION} from '../src/native-ui-layout.js';

const css=readFileSync(new URL('../src/client.css',import.meta.url),'utf8');
const client=readFileSync(new URL('../src/client.js',import.meta.url),'utf8');
const manifest=JSON.parse(readFileSync(new URL('../assets/ui/manifest.json',import.meta.url),'utf8'));

function rule(selector){
  const match=css.match(new RegExp(selector.replace('.','\\.')+'\\{[^}]*\\}'));
  assert.ok(match,selector);
  return match[0];
}
function zIndex(block){return Number(block.match(/z-index:(\d+)/)?.[1]);}

test('character creation Name edit stays above the preview canvas and is focused on entry',()=>{
  const stage=rule('.character-stage');
  const input=rule('.game-input');
  const sprite=rule('.sprite');
  assert.ok(zIndex(input)>zIndex(stage),'Name input stacks above the CREATE viewport');
  assert.ok(zIndex(sprite)>zIndex(stage),'starter buttons that overlap the viewport stay clickable');
  assert.match(stage,/pointer-events:none/);
  assert.match(css,/\.character-stage canvas\{[^}]*pointer-events:auto/);
  const name=manifest.layouts.serverselect.sections['Sub EditBox ( Create Character Popup Window )'].find(row=>row.name==='Name').rect;
  const view={left:300,top:180,right:300+331,bottom:180+221};
  assert.ok(name[0]>=view.left&&name[2]<=view.right&&name[1]>=view.top&&name[3]<=view.bottom,'Name rect sits inside the CREATE viewport');
  const create=client.slice(client.indexOf('async function renderCreate'),client.indexOf('async function showBot'));
  assert.match(create,/name\.focus\(\)/);
  assert.match(create,/if\(screen==='create'&&name\.isConnected\)name\.focus\(\)/);
  const choose=create.slice(create.indexOf('const choose='),create.indexOf('const submit'));
  assert.doesNotMatch(choose,/focus\(/);
});

test('character creation describes the selected starter above the preview',()=>{
  const layout=NATIVE_CREATE_BOT_DESCRIPTION;
  assert.deepEqual(layout.rect,[330,170,630,227]);
  assert.deepEqual(layout.stringIds,[249,251,252]);
  const stringsUrl=new URL('../../Bots/script/string.bin',import.meta.url);
  if(existsSync(stringsUrl)){
    const strings=readFileSync(stringsUrl);
    const decoded=strings.subarray(8,8+strings.readUInt32LE(4)).map(byte=>byte^255).toString('latin1');
    for(const [index,name] of ['Patch','Surge','Ram'].entries()){
      const id=layout.stringIds[index];
      const original=decoded.match(new RegExp(`^${id}\\t([^\\r\\n]+)`,'m'))[1];
      assert.equal(manifest.strings[id],original);
      assert.match(original,new RegExp(`\\b${name}\\b`));
    }
  }
  const description=rule('.create-bot-description');
  assert.ok(zIndex(description)>zIndex(rule('.character-stage')));
  assert.match(description,/pointer-events:none/);
  const create=client.slice(client.indexOf('async function renderCreate'),client.indexOf('async function showBot'));
  assert.match(create,/description\.draw\(text\(NATIVE_CREATE_BOT_DESCRIPTION\.stringIds\[type-1\],''\),descX,descY,descRight-descX-10\)/);
  assert.match(create,/await choose\(1\)/);
});

test('room previews pass equipped gear from the 19-dword room record',()=>{
  const preview=client.slice(client.indexOf('async function roomPreview'),client.indexOf('async function renderSector'));
  assert.match(preview,/gear:options\.gear\?\?equippedGear\(roomGearRecord\(options\.equipment\)\)/);
});
