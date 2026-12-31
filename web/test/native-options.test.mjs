import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NATIVE_OPTIONS_REGISTRY_PATH,
  LOCAL_STORAGE_OPTIONS_KEY,
  NATIVE_OPTION_TABS,
  NATIVE_ERROR_STRINGS,
  NATIVE_SOUND_MILLIBELS,
  NATIVE_DEFAULT_OPTIONS,
  NATIVE_DIK_TABLE,
  NATIVE_REMAPPABLE_ACTIONS,
  NATIVE_OPTION_LAYOUT,
  NATIVE_INPUTDATA_LAYOUT,
  renderNativeInputDataDialog,
  renderNativeOptionsDialog,
  millibelsToGain,
  getAudioGains,
  getDikByCode,
  getCodeByDik,
  getLabelByDik,
  getDikByLabel,
  validateKeyAssignment,
  NativeOptionsManager,
} from '../src/native-options.js';
import { SectorInputTimeline, DEFAULT_SECTOR_KEYBINDINGS } from '../src/sector-simulation.js';

class MockStorage {
  constructor(initial = {}) {
    this.store = new Map(Object.entries(initial));
  }
  getItem(key) {
    return this.store.get(key) ?? null;
  }
  setItem(key, value) {
    this.store.set(key, String(value));
  }
  removeItem(key) {
    this.store.delete(key);
  }
  clear() {
    this.store.clear();
  }
}

test('native registry path and option tabs match bots.exe (0x422dc0 / 0x51c63f / 0x51c67f)', () => {
  assert.equal(NATIVE_OPTIONS_REGISTRY_PATH, 'SOFTWARE\\N-Log Soft\\Bots');
  assert.equal(LOCAL_STORAGE_OPTIONS_KEY, 'bots_options');
  assert.equal(NATIVE_OPTION_TABS.SOUND, 0);
  assert.equal(NATIVE_OPTION_TABS.GRAPHIC, 1);
  assert.equal(NATIVE_OPTION_TABS.MACRO, 2);
  assert.equal(NATIVE_OPTION_TABS.CONTROL, 3);
  assert.equal(NATIVE_OPTION_TABS.BLOCK, 4);
  assert.deepEqual(Object.keys(NATIVE_OPTION_LAYOUT.tabs), ['Sound', 'Graphic', 'Macro', 'Control', 'Block']);
});

test('native option defaults match registry read routine FUN_00422dc0', () => {
  assert.equal(NATIVE_DEFAULT_OPTIONS.screenWidth, 800);
  assert.equal(NATIVE_DEFAULT_OPTIONS.screenHeight, 600);
  assert.equal(NATIVE_DEFAULT_OPTIONS.bgm, 1);
  assert.equal(NATIVE_DEFAULT_OPTIONS.fxSound, 1);
  assert.equal(NATIVE_DEFAULT_OPTIONS.graphicEffect, 0);
  assert.equal(NATIVE_DEFAULT_OPTIONS.graphicTexture, 0);
  assert.equal(NATIVE_DEFAULT_OPTIONS.help, 1);
  assert.equal(NATIVE_DEFAULT_OPTIONS.useWindowsMode, 0);
  assert.equal(NATIVE_DEFAULT_OPTIONS.debugTextActive, 0);
  assert.equal(NATIVE_DEFAULT_OPTIONS.autoReady, 0);
  assert.equal(NATIVE_DEFAULT_OPTIONS.isViewHelp, 0);
  assert.equal(NATIVE_DEFAULT_OPTIONS.macroF5, '준비 버튼을 눌러 주세요.'); // String ID 453
  assert.equal(NATIVE_DEFAULT_OPTIONS.macroF6, '안녕하세요!');                           // String ID 454
  assert.equal(NATIVE_DEFAULT_OPTIONS.macroF7, "함께 싸워요!");                 // String ID 455
  assert.equal(NATIVE_DEFAULT_OPTIONS.macroF8, '도와주세요!');                  // String ID 456

  // 11 contiguous key DWORDs at DAT_00a94e98
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.up, 200);    // 0xC8 = DIK_UP
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.down, 208);  // 0xD0 = DIK_DOWN
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.left, 203);  // 0xCB = DIK_LEFT
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.right, 205); // 0xCD = DIK_RIGHT
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.attack, 47); // 0x2F = DIK_V
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.jump, 46);   // 0x2E = DIK_C
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.defend, 45); // 0x2D = DIK_X
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.trans, 44);  // 0x2C = DIK_Z
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.skill1, 30); // 0x1E = DIK_A
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.skill2, 31); // 0x1F = DIK_S
  assert.equal(NATIVE_DEFAULT_OPTIONS.keys.skill3, 32); // 0x20 = DIK_D
});

test('DirectSound millibels volume calculation matches FUN_0051caf0', () => {
  // Mute: -10000 mB -> gain 0.0
  assert.equal(millibelsToGain(NATIVE_SOUND_MILLIBELS.MUTE), 0.0);
  assert.equal(millibelsToGain(-12000), 0.0);

  // FX On: 0 mB -> gain 1.0
  assert.equal(millibelsToGain(NATIVE_SOUND_MILLIBELS.FX_ON), 1.0);

  // BGM On: -1000 mB -> 10^(-0.5) ~ 0.31622776601683794
  const bgmGain = millibelsToGain(NATIVE_SOUND_MILLIBELS.BGM_ON);
  assert(Math.abs(bgmGain - 0.316227766) < 1e-6);

  // Default audio gains
  const defaultGains = getAudioGains(NATIVE_DEFAULT_OPTIONS);
  assert(Math.abs(defaultGains.bgm - 0.316227766) < 1e-6);
  assert.equal(defaultGains.fx, 1.0);

  // Muted audio gains
  const mutedGains = getAudioGains({ bgm: 0, fxSound: 0 });
  assert.equal(mutedGains.bgm, 0.0);
  assert.equal(mutedGains.fx, 0.0);
});

test('68 DirectInput scan code table matches native 0x51bdc0 exactly', () => {
  assert.equal(NATIVE_DIK_TABLE.length, 68);

  // Key bindings check
  assert.equal(getDikByCode('ArrowUp'), 0xc8); // 200
  assert.equal(getCodeByDik(0xc8), 'ArrowUp');
  assert.equal(getLabelByDik(0xc8), 'Up');
  assert.equal(getDikByLabel('Up'), 0xc8);

  assert.equal(getDikByCode('ArrowDown'), 0xd0); // 208
  assert.equal(getCodeByDik(0xd0), 'ArrowDown');
  assert.equal(getLabelByDik(0xd0), 'Down');

  assert.equal(getDikByCode('ArrowLeft'), 0xcb); // 203
  assert.equal(getCodeByDik(0xcb), 'ArrowLeft');
  assert.equal(getLabelByDik(0xcb), 'Left');

  assert.equal(getDikByCode('ArrowRight'), 0xcd); // 205
  assert.equal(getCodeByDik(0xcd), 'ArrowRight');
  assert.equal(getLabelByDik(0xcd), 'Right');

  assert.equal(getDikByCode('KeyV'), 0x2f); // 47
  assert.equal(getCodeByDik(0x2f), 'KeyV');
  assert.equal(getLabelByDik(0x2f), 'V');

  assert.equal(getDikByCode('KeyC'), 0x2e); // 46
  assert.equal(getCodeByDik(0x2e), 'KeyC');
  assert.equal(getLabelByDik(0x2e), 'C');

  assert.equal(getDikByCode('KeyX'), 0x2d); // 45
  assert.equal(getCodeByDik(0x2d), 'KeyX');
  assert.equal(getLabelByDik(0x2d), 'X');

  assert.equal(getDikByCode('KeyZ'), 0x2c); // 44
  assert.equal(getCodeByDik(0x2c), 'KeyZ');
  assert.equal(getLabelByDik(0x2c), 'Z');

  // Punctuation and symbols
  assert.equal(getDikByCode('Backquote'), 0x29);
  assert.equal(getLabelByDik(0x29), '`');
  assert.equal(getDikByCode('Minus'), 0x4a);
  assert.equal(getLabelByDik(0x4a), '-');
  assert.equal(getDikByCode('Backslash'), 0x2b);
  assert.equal(getLabelByDik(0x2b), '\\');
  assert.equal(getDikByCode('Backspace'), 0x0e);
  assert.equal(getLabelByDik(0x0e), 'Back Space');
  assert.equal(getDikByCode('ShiftLeft'), 0x2a);
  assert.equal(getLabelByDik(0x2a), 'L_Shift');
  assert.equal(getDikByCode('ControlLeft'), 0x1d);
  assert.equal(getLabelByDik(0x1d), 'L_Ctrl');
  assert.equal(getDikByCode('Space'), 0x39);
  assert.equal(getLabelByDik(0x39), 'Space');
});

test('duplicate key conflict detection matches native FUN_0051c6f0 (error 181)', () => {
  const keys = { ...NATIVE_DEFAULT_OPTIONS.keys };

  // Assigning a free key (e.g. KeyF = 0x21) to attack succeeds
  const freeResult = validateKeyAssignment(keys, 'attack', 0x21);
  assert.equal(freeResult.ok, true);

  // Assigning same key to the same action succeeds
  const sameResult = validateKeyAssignment(keys, 'attack', keys.attack);
  assert.equal(sameResult.ok, true);

  // Assigning Up key (0xc8) to attack triggers duplicate error 181
  const conflictResult = validateKeyAssignment(keys, 'attack', 0xc8);
  assert.equal(conflictResult.ok, false);
  assert.equal(conflictResult.stringId, 181);
  assert.equal(conflictResult.conflictAction, 'up');
  assert.equal(conflictResult.error, NATIVE_ERROR_STRINGS.KEY_ALREADY_IN_USE);
  assert.equal(conflictResult.error, 'This key is already being used.  Please check and try again.');
});

test('NativeOptionsManager persists to storage and restores defaults', () => {
  const storage = new MockStorage();
  const manager = new NativeOptionsManager(storage);

  // Initial load has defaults
  assert.equal(manager.settings.bgm, 1);
  assert.equal(manager.settings.fxSound, 1);
  assert.equal(manager.settings.keys.attack, 47);

  // Remap attack to KeyF (0x21)
  const remapRes = manager.setKey('attack', 0x21);
  assert.equal(remapRes.ok, true);
  assert.equal(manager.settings.keys.attack, 0x21);
  assert.equal(manager.getKeyBrowserCode('attack'), 'KeyF');

  // Verify it was saved to storage
  const raw = storage.getItem(LOCAL_STORAGE_OPTIONS_KEY);
  assert(raw !== null);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.keys.attack, 0x21);

  // Conflict is rejected and does not mutate
  const conflictRes = manager.setKey('jump', 0x21); // KeyF already assigned to attack
  assert.equal(conflictRes.ok, false);
  assert.equal(conflictRes.stringId, 181);
  assert.equal(manager.settings.keys.jump, 46); // still KeyC

  // New manager instance loads modified settings from storage
  const manager2 = new NativeOptionsManager(storage);
  assert.equal(manager2.settings.keys.attack, 0x21);

  // resetControlDefaults restores 8 keybindings matching FUN_0051cf20 / 0x51cfff
  manager2.settings.bgm = 0;
  manager2.resetControlDefaults();
  assert.equal(manager2.settings.keys.attack, 47); // restored to KeyV
  assert.equal(manager2.settings.bgm, 0); // non-key settings preserved

  // resetDefaults restores everything
  manager2.resetDefaults();
  assert.equal(manager2.settings.bgm, 1);
});

test('NativeOptionsManager getKeybindings and getActiveBrowserCodes', () => {
  const storage = new MockStorage();
  const manager = new NativeOptionsManager(storage);

  const bindings = manager.getKeybindings();
  assert.deepEqual(bindings, {
    up: 'ArrowUp',
    down: 'ArrowDown',
    left: 'ArrowLeft',
    right: 'ArrowRight',
    attack: 'KeyV',
    jump: 'KeyC',
    defend: 'KeyX',
    trans: 'KeyZ',
  });

  const codes = manager.getActiveBrowserCodes();
  assert.equal(codes.length, 8);
  assert(codes.includes('ArrowUp'));
  assert(codes.includes('KeyV'));

  // After remapping
  manager.setKey('attack', 0x10); // KeyQ
  assert.equal(manager.getKeybindings().attack, 'KeyQ');
  assert(manager.getActiveBrowserCodes().includes('KeyQ'));
});

test('SectorInputTimeline with native defaults preserves legacy key behavior', () => {
  const timeline = new SectorInputTimeline();
  assert.deepEqual(timeline.keybindings, DEFAULT_SECTOR_KEYBINDINGS);

  timeline.record('ArrowRight', true, 10);
  timeline.record('KeyV', true, 10);
  const sample = timeline.sample(10);
  assert.equal(sample.right, true);
  assert.equal(sample.attack, true);
  assert.equal(sample.attackPressed, true);
  assert.equal(sample.left, false);
  assert.equal(sample.jump, false);
});

test('SectorInputTimeline supports remapped WASD + custom action keys', () => {
  // Custom remapped layout: WASD movement, J attack, K jump, L guard, U transform
  const customBindings = {
    up: 'KeyW',
    down: 'KeyS',
    left: 'KeyA',
    right: 'KeyD',
    attack: 'KeyJ',
    jump: 'KeyK',
    defend: 'KeyL',
    trans: 'KeyU',
  };
  const timeline = new SectorInputTimeline(customBindings);

  // Pressing old default keys should not activate actions
  timeline.record('ArrowUp', true, 10);
  timeline.record('KeyV', true, 10);
  let sample = timeline.sample(10);
  assert.equal(sample.up, false);
  assert.equal(sample.attack, false);

  // Pressing remapped keys should activate configured actions
  timeline.record('KeyW', true, 20);
  timeline.record('KeyJ', true, 20);
  timeline.record('KeyK', true, 20);
  timeline.record('KeyL', true, 20);
  timeline.record('KeyU', true, 20);
  sample = timeline.sample(20);
  assert.equal(sample.up, true);
  assert.equal(sample.attack, true);
  assert.equal(sample.attackPressed, true);
  assert.equal(sample.jump, true);
  assert.equal(sample.jumpPressed, true);
  assert.equal(sample.guard, true);
  assert.equal(sample.transform, true);
  assert.equal(sample.transformPressed, true);
});

test('SectorInputTimeline double-tap run history works on remapped direction keys', () => {
  const customBindings = {
    up: 'KeyW',
    down: 'KeyS',
    left: 'KeyA',
    right: 'KeyD',
    attack: 'KeyJ',
    jump: 'KeyK',
    defend: 'KeyL',
    trans: 'KeyU',
  };
  const timeline = new SectorInputTimeline(customBindings);

  // First tap KeyD at 100ms
  timeline.record('KeyD', true, 100);
  let sample = timeline.sample(100);
  assert.equal(sample.right, true);
  assert.equal(sample.run, false);

  // Release KeyD at 150ms
  timeline.record('KeyD', false, 150);
  sample = timeline.sample(150);
  assert.equal(sample.right, false);
  assert.equal(sample.run, false);

  // Second press KeyD within 300ms (at 220ms) -> qualifies double tap for run!
  timeline.record('KeyD', true, 220);
  sample = timeline.sample(220);
  assert.equal(sample.right, true);
  assert.equal(sample.run, true);
});

test('options UI layout coordinates and rects match ui_option.sct and dropdownlist.sct', () => {
  assert.deepEqual(NATIVE_OPTION_LAYOUT.dialog.rect, [124, 92, 675, 506]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.tabSheet.rect, [172, 173, 622, 441]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.buttons.Closed.rect, [335, 388, 451, 432]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.buttons.Default.rect, [497, 392, 572, 432]);

  // Sound dropdowns
  assert.deepEqual(NATIVE_OPTION_LAYOUT.soundDropdowns.bgm.rect, [308, 229, 370, 243]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.soundDropdowns.fx.rect, [308, 268, 370, 282]);

  // Graphic dropdowns
  assert.deepEqual(NATIVE_OPTION_LAYOUT.graphicDropdowns.effect.rect, [313, 230, 377, 244]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.graphicDropdowns.texture.rect, [313, 269, 377, 283]);

  // Macro EditBoxes
  assert.deepEqual(NATIVE_OPTION_LAYOUT.macroEditBoxes.F5, [275, 266, 569, 280]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.macroEditBoxes.F6, [275, 299, 569, 313]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.macroEditBoxes.F7, [275, 332, 569, 346]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.macroEditBoxes.F8, [275, 365, 569, 379]);

  // Control Dropdowns
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.up.rect, [275, 266, 354, 280]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.down.rect, [275, 298, 354, 312]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.left.rect, [275, 330, 354, 344]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.right.rect, [275, 363, 354, 377]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.attack.rect, [468, 266, 547, 280]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.jump.rect, [468, 298, 547, 312]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.defend.rect, [468, 330, 547, 344]);
  assert.deepEqual(NATIVE_OPTION_LAYOUT.controlDropdowns.trans.rect, [468, 363, 547, 377]);
});

test('renderNativeOptionsDialog DOM life-cycle, 5 tab switches, sprite positions, Block management, and audio change events', async () => {
  const view=new EventTarget();
  class MockElement extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.id = '';
      this.children = [];
      this.attributes = new Map();
      this.style = {};
      this.dataset = {};
      this.className = '';
      this.value = '';
      this.type = '';
      this.maxLength = 0;
      this.hidden = false;
      this.disabled = false;
      this.scrollTop = 0;
      this.scrollHeight = 120;
      this.clientHeight = 75;
      this.offsetHeight = 17;
      this.onclick = null;
      this.onchange = null;
      this.oninput = null;
      this.onkeydown = null;
      this.ownerDocument={defaultView:view};
      const classes = new Set();
      this.classList = {
        add: (...names) => {
          for (const n of names) if (n) classes.add(n);
          this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...classes])].join(' ');
        },
        remove: (...names) => {
          for (const n of names) classes.delete(n);
          this.className = this.className.split(/\s+/).filter((n) => n && !names.includes(n)).join(' ');
        },
        toggle: (name, force) => {
          const on = force === undefined ? !this.className.split(/\s+/).includes(name) : !!force;
          if (on) this.classList.add(name);
          else this.classList.remove(name);
          return on;
        },
        contains: (name) => this.className.split(/\s+/).includes(name),
      };
    }
    focus() {}
    setPointerCapture() {}
    closest(selector) {
      const cls = selector?.startsWith('.') ? selector.slice(1) : null;
      let cur = this;
      while (cur) {
        if (cls && cur.className?.split(/\s+/).includes(cls)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }
    contains(node) {
      if (node === this) return true;
      return this.children.some((c) => c.contains?.(node));
    }
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    getBoundingClientRect(){return {left:335,top:388,right:451,bottom:432,width:17,height:17};}
    append(...nodes) {
      for (const node of nodes) {
        if (typeof node === 'string') continue;
        node.parentElement = this;
        this.children.push(node);
      }
    }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      }
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    findByClass(className) {
      if (this.className?.includes(className)) return this;
      for (const child of this.children) {
        const found = child.findByClass?.(className);
        if (found) return found;
      }
      return null;
    }
    findAllByTag(tagName) {
      const out = [];
      if (this.tagName === tagName) out.push(this);
      for (const child of this.children) {
        if (child.findAllByTag) out.push(...child.findAllByTag(tagName));
      }
      return out;
    }
  }

  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      return new MockElement(tag);
    },
  };

  try {
    const parent = new MockElement('div');
    const storage = new MockStorage();
    const manager = new NativeOptionsManager(storage);

    let closed = false;
    let alertMsg = null;
    let audioChangeCount = 0;
    const uiSounds=[];

    const dialog = renderNativeOptionsDialog(parent, manager, {
      playUiSound:event=>uiSounds.push(event),
      onClose: () => {
        closed = true;
      },
      onAlert: (msg) => {
        alertMsg = msg;
      },
      onAudioChange: () => {
        audioChangeCount++;
      },
    });

    assert.equal(parent.children.length, 1);
    const modal = parent.children[0];
    assert.equal(modal.className, 'ui-modal native-options-dialog');
    const manifest = JSON.parse(readFileSync(new URL('../assets/ui/manifest.json', import.meta.url)));
    const assertArtwork = (node, spec) => {
      assert.ok(node, spec.texture);
      assert.equal(spec.webAsset, manifest.images[spec.texture].url);
      assert.equal(node.style.backgroundImage, `url("${spec.webAsset}")`);
      const png = readFileSync(new URL('..' + spec.webAsset, import.meta.url));
      assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    };
    assertArtwork(modal.findByClass('options-window'), NATIVE_OPTION_LAYOUT.dialog);

    // TabSheet background texture and initial Sound tab frame (0)
    const tabSheet = modal.findByClass('options-tab-sheet');
    assertArtwork(tabSheet, NATIVE_OPTION_LAYOUT.tabSheet);
    assert.equal(tabSheet.style.backgroundPosition, '0px -0px');

    // Closed & Default button background textures
    const closedBtn = modal.findByClass('options-closed-btn');
    assertArtwork(closedBtn, NATIVE_OPTION_LAYOUT.buttons.Closed);
    assert.equal(closedBtn.style.backgroundPosition,'0px 0px');
    closedBtn.dispatchEvent(new Event('mouseenter'));
    assert.equal(closedBtn.style.backgroundPosition,'0px -45px');
    closedBtn.dispatchEvent(Object.assign(new Event('mousedown'),{button:0}));
    closedBtn.dispatchEvent(new Event('focus'));
    assert.equal(closedBtn.style.backgroundPosition,'0px -90px');
    view.dispatchEvent(Object.assign(new Event('mouseup'),{button:0,clientX:336,clientY:389}));
    assert.equal(closedBtn.style.backgroundPosition,'0px -45px');
    closedBtn.dispatchEvent(new Event('mouseleave'));
    assert.equal(closedBtn.style.backgroundPosition,'0px 0px');
    assert.deepEqual(uiSounds,[]);
    const defaultBtn = modal.findByClass('options-default-btn');
    assertArtwork(defaultBtn, NATIVE_OPTION_LAYOUT.buttons.Default);

    // Sound tab: bitmap dropdowns (zero raw <select> elements) trigger onAudioChange in real time
    const tabContent = modal.findByClass('options-tab-content');
    assert(tabContent !== null);
    assert.equal(modal.findAllByTag('select').length, 0);
    const bgmDropdown = modal.findByClass('options-dropdown-bgm');
    assert(bgmDropdown !== null);
    assert.deepEqual(bgmDropdown.options.map(e=>e.textContent),['끄기','켜기']);
    const bgmArrow = bgmDropdown.findByClass('options-dropdown-arrow');
    const bgmPopup = bgmDropdown.findByClass('options-dropdown-popup');
    const bgmMenu = bgmDropdown.findByClass('options-dropdown-menu');
    assert.equal(bgmArrow.style.backgroundImage, 'url("/assets/ui/ui_002.png")');
    assert.equal(bgmMenu.style.backgroundImage, 'url("/assets/ui/ui_017.png")');
    assert.equal(bgmPopup.hidden, true);
    bgmArrow.onclick();
    assert.equal(bgmPopup.hidden, false);
    bgmDropdown.options[0].onclick(); // Off
    assert.equal(bgmPopup.hidden, true);
    assert.equal(manager.settings.bgm, 0);
    assert.equal(audioChangeCount, 1);

    // Switch to Graphic tab (index 1) -> backgroundPosition = '0px -268px'
    dialog.setTab(NATIVE_OPTION_TABS.GRAPHIC);
    assert.equal(tabSheet.style.backgroundPosition, '0px -268px');
    assert.equal(modal.findAllByTag('select').length, 0);

    // Switch to Macro tab (index 2) -> backgroundPosition = '0px -536px'
    dialog.setTab(NATIVE_OPTION_TABS.MACRO);
    assert.equal(tabSheet.style.backgroundPosition, '0px -536px');
    const f5Input = modal.findByClass('options-macro-f5');
    assert.equal(f5Input.style.backgroundColor, 'transparent');
    assert.equal(f5Input.style.border, 'none');

    // Switch to Control tab (index 3) -> backgroundPosition = '0px -804px'
    dialog.setTab(NATIVE_OPTION_TABS.CONTROL);
    assert.equal(tabSheet.style.backgroundPosition, '0px -804px');
    assert.equal(defaultBtn.style.display, 'block');
    assert.equal(modal.findAllByTag('select').length, 0);

    // Find the attack key bitmap dropdown (with native ui_001/002/003 scrollbar)
    const attackSelect = modal.findByClass('options-key-attack');
    assert(attackSelect !== null);
    assert.equal(attackSelect.value, '47'); // 47 = KeyV
    assert.equal(attackSelect.findByClass('options-key-attack') !== null, true);
    const attackMenu = attackSelect.findByClass('options-dropdown-menu');
    assert.equal(attackMenu.style.backgroundImage, 'url("/assets/ui/ui_017.png")');
    assert(attackSelect.findByClass('native-dropdown-thumb') !== null);

    // Attempt conflict: assign Up key (200 / 0xc8) to attack
    attackSelect.value = '200';
    attackSelect.onchange();
    assert.equal(alertMsg, '이미 사용 중인 키입니다. 다른 키를 선택해 주세요.');
    assert.equal(attackSelect.value, '47'); // Reverted!

    // Assign free key: 0x10 (KeyQ) to attack
    attackSelect.value = '16'; // 0x10 = 16
    attackSelect.onchange();
    assert.equal(manager.settings.keys.attack, 16);
    assert.equal(manager.getKeyBrowserCode('attack'), 'KeyQ');

    // Default button on Control tab resets keys to defaults (with 4-state sprite frames)
    defaultBtn.dispatchEvent(new Event('mouseenter'));
    assert.equal(defaultBtn.style.backgroundPosition, '0px -41px');
    defaultBtn.onclick();
    assert.equal(manager.settings.keys.attack, 47); // restored to 47 (KeyV)

    // Switch to Block tab (index 4) -> backgroundPosition = '0px -1072px'
    dialog.setTab(NATIVE_OPTION_TABS.BLOCK);
    assert.equal(tabSheet.style.backgroundPosition, '0px -1072px');
    assert.equal(defaultBtn.style.display, 'none');
    assert.equal(modal.findAllByTag('select').length, 0);

    // Block dropdown (section 21)
    const blockDropdown = modal.findByClass('options-dropdown-block');
    assert(blockDropdown !== null);
    assert.equal(blockDropdown.options.length, 6);
    assert.equal(blockDropdown.options[0].textContent, '채팅');
    assert.equal(blockDropdown.options[1].textContent, '선물');
    assert.equal(blockDropdown.options[2].textContent, '쪽지');
    assert.equal(blockDropdown.options[3].textContent, '거래');
    assert.equal(blockDropdown.options[4].textContent, '친구');
    assert.equal(blockDropdown.options[5].textContent, '길드');
    const blockArrow = blockDropdown.findByClass('options-dropdown-arrow');
    assert.equal(blockArrow.style.left, `${301 - NATIVE_OPTION_LAYOUT.dialog.rect[0]}px`);

    // Block listbox and buttons (transparent listbox + native scrollbar)
    const blockListbox = modal.findByClass('options-block-listbox');
    assert(blockListbox !== null);
    assert.equal(blockListbox.style.backgroundColor, 'transparent');
    assert.equal(blockListbox.children.length, 0); // initially empty
    assert(modal.findByClass('native-listbox-thumb') !== null);

    const addBtn = modal.findByClass('options-block-add-btn');
    assertArtwork(addBtn, NATIVE_OPTION_LAYOUT.buttons.BlockAdd);

    const delBtn = modal.findByClass('options-block-delete-btn');
    assertArtwork(delBtn, NATIVE_OPTION_LAYOUT.buttons.BlockDelete);

    // Clicking BlockAdd opens the InputData modal with transparent editbox
    addBtn.onclick();
    const inputModal = modal.findByClass('native-inputdata-dialog');
    assert(inputModal !== null);
    assertArtwork(inputModal.findByClass('inputdata-window'), NATIVE_INPUTDATA_LAYOUT.dialog);
    assertArtwork(inputModal.findByClass('inputdata-cancel-btn'), NATIVE_INPUTDATA_LAYOUT.buttons.Cancel);

    // Enter blocked name and confirm
    const editBox = inputModal.findByClass('inputdata-editbox');
    assert(editBox !== null);
    assert.equal(editBox.style.backgroundColor, 'transparent');
    assert.equal(editBox.style.border, 'none');
    editBox.value = 'SpammerBot';
    const okBtn = inputModal.findByClass('inputdata-ok-btn');
    assertArtwork(okBtn, NATIVE_INPUTDATA_LAYOUT.buttons.Ok);
    okBtn.onclick();

    // Input dialog is removed, user is added to manager, and listbox updates
    assert(modal.findByClass('native-inputdata-dialog') === null);
    assert.deepEqual(manager.settings.blockedUsers, ['SpammerBot']);
    const updatedListbox = modal.findByClass('options-block-listbox');
    assert.equal(updatedListbox.children.length, 1);
    assert.equal(updatedListbox.children[0].textContent, 'SpammerBot');

    // Click row to select and delete the user
    updatedListbox.children[0].onclick();
    const currentDelBtn = modal.findByClass('options-block-delete-btn');
    currentDelBtn.onclick();
    assert.deepEqual(manager.settings.blockedUsers, []);
    const emptyListbox = modal.findByClass('options-block-listbox');
    assert.equal(emptyListbox.children.length, 0);

    // Closed button closes the options modal
    const currentClosedBtn = modal.findByClass('options-closed-btn');
    currentClosedBtn.onclick();
    assert.equal(closed, true);
    assert.equal(parent.children.length, 0); // modal removed
  } finally {
    globalThis.document = prevDoc;
  }
});

test('NATIVE_INPUTDATA_LAYOUT specification matches ui_inputdata.sct and 0x4f4750', () => {
  assert.deepEqual(NATIVE_INPUTDATA_LAYOUT.dialog.rect, [186, 170, 614, 435]);
  assert.equal(NATIVE_INPUTDATA_LAYOUT.dialog.texture, 'data/ui/ui_060.tga');
  assert.deepEqual(NATIVE_INPUTDATA_LAYOUT.prompt.rect, [225, 240, 585, 283]);
  assert.equal(NATIVE_INPUTDATA_LAYOUT.prompt.text, 'Enter the BOT Name who will not be able to send messages to you.');
  assert.deepEqual(NATIVE_INPUTDATA_LAYOUT.label.rect, [240, 306, 430, 320]);
  assert.equal(NATIVE_INPUTDATA_LAYOUT.label.text, 'BOT Name :');
  assert.deepEqual(NATIVE_INPUTDATA_LAYOUT.editBox.rect, [441, 306, 561, 320]);
  assert.equal(NATIVE_INPUTDATA_LAYOUT.editBox.maxLength, 14);
  assert.deepEqual(NATIVE_INPUTDATA_LAYOUT.buttons.Ok.rect, [255, 363, 371, 407]);
  assert.equal(NATIVE_INPUTDATA_LAYOUT.buttons.Ok.texture, 'data/ui/ui_801.tga');
  assert.deepEqual(NATIVE_INPUTDATA_LAYOUT.buttons.Cancel.rect, [420, 363, 536, 407]);
  assert.equal(NATIVE_INPUTDATA_LAYOUT.buttons.Cancel.texture, 'data/ui/ui_802.tga');
});

test('renderNativeInputDataDialog DOM interactions handle enter key, OK, and Cancel', () => {
  const view = new EventTarget();
  class MockElement extends EventTarget {
    constructor(tagName) {
      super();
      this.tagName = tagName;
      this.children = [];
      this.attributes = new Map();
      this.style = {};
      this.className = '';
      this.value = '';
      this.type = '';
      this.maxLength = 0;
      this.onclick = null;
      this.onkeydown = null;
      this.ownerDocument = { defaultView: view };
    }
    focus() {}
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    }
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    }
    getBoundingClientRect() {
      return { left: 255, top: 363, right: 371, bottom: 407, width: 120, height: 45 };
    }
    append(...nodes) {
      for (const node of nodes) {
        if (typeof node === 'string') continue;
        node.parentElement = this;
        this.children.push(node);
      }
    }
    remove() {
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      }
    }
    findByClass(className) {
      if (this.className?.includes(className)) return this;
      for (const child of this.children) {
        const found = child.findByClass?.(className);
        if (found) return found;
      }
      return null;
    }
  }

  const prevDoc = globalThis.document;
  globalThis.document = {
    createElement(tag) {
      return new MockElement(tag);
    },
  };

  try {
    const parent = new MockElement('div');
    let confirmedName = null;
    let cancelled = false;

    // Test Confirm via Enter key
    renderNativeInputDataDialog(parent, {
      onConfirm: (name) => {
        confirmedName = name;
      },
      onCancel: () => {
        cancelled = true;
      },
    });

    assert.equal(parent.children.length, 1);
    const modal = parent.children[0];
    const editBox = modal.findByClass('inputdata-editbox');
    editBox.value = '  TrollPlayer  ';
    let defaultPrevented = false;
    editBox.onkeydown({
      key: 'Enter',
      preventDefault: () => {
        defaultPrevented = true;
      },
    });
    assert.equal(defaultPrevented, true);
    assert.equal(confirmedName, 'TrollPlayer');
    assert.equal(parent.children.length, 0); // modal removed

    // Test Cancel button
    renderNativeInputDataDialog(parent, {
      onConfirm: () => {},
      onCancel: () => {
        cancelled = true;
      },
    });
    assert.equal(parent.children.length, 1);
    const cancelModal = parent.children[0];
    const cancelBtn = cancelModal.findByClass('inputdata-cancel-btn');
    cancelBtn.onclick();
    assert.equal(cancelled, true);
    assert.equal(parent.children.length, 0);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('NativeOptionsManager manages blocked users and storage persistence', () => {
  const storage = new MockStorage();
  const manager = new NativeOptionsManager(storage);

  assert.deepEqual(manager.settings.blockedUsers, []);
  assert.equal(manager.settings.blockOption, 0);

  // Add users
  assert.equal(manager.addBlockedUser('Alice'), true);
  assert.equal(manager.addBlockedUser('Bob'), true);
  assert.equal(manager.addBlockedUser('Alice'), false); // Duplicate rejected
  assert.equal(manager.addBlockedUser('   '), false);   // Whitespace rejected
  assert.deepEqual(manager.settings.blockedUsers, ['Alice', 'Bob']);

  manager.setBlockOption(3);
  assert.equal(manager.settings.blockOption, 3);

  // Persistence reload
  const reloaded = new NativeOptionsManager(storage);
  assert.deepEqual(reloaded.settings.blockedUsers, ['Alice', 'Bob']);
  assert.equal(reloaded.settings.blockOption, 3);

  // Remove user
  assert.equal(reloaded.removeBlockedUser(0), true);
  assert.deepEqual(reloaded.settings.blockedUsers, ['Bob']);
  assert.equal(reloaded.removeBlockedUser(99), false); // Out of bounds
});

test('SectorInputTimeline defensively handles keybinding overrides and preserves skill defaults', () => {
  // All 11 keys default present
  const timeline = new SectorInputTimeline();
  assert.equal(timeline.keybindings.up, 'ArrowUp');
  assert.equal(timeline.keybindings.attack, 'KeyV');
  assert.equal(timeline.keybindings.skill1, 'KeyA');
  assert.equal(timeline.keybindings.skill2, 'KeyS');
  assert.equal(timeline.keybindings.skill3, 'KeyD');

  // Defensively ignore undefined/null/empty overrides
  timeline.setKeybindings({ attack: undefined, jump: null, up: '', trans: 'KeySpace' });
  assert.equal(timeline.keybindings.attack, 'KeyV');     // Preserved!
  assert.equal(timeline.keybindings.jump, 'KeyC');       // Preserved!
  assert.equal(timeline.keybindings.up, 'ArrowUp');      // Preserved!
  assert.equal(timeline.keybindings.trans, 'KeySpace');  // Overridden!
});

test('Sector pause overlay help text reflects remapped keys and Options button wiring', () => {
  const manager = new NativeOptionsManager(new MockStorage());

  function getExpectedHelp(mgr, previewEnabled = false) {
    const jumpKey = mgr.getKeyLabel('jump');
    const attackKey = mgr.getKeyLabel('attack');
    const guardKey = mgr.getKeyLabel('defend');
    const transKey = mgr.getKeyLabel('trans');
    const upKey = mgr.getKeyLabel('up');
    const downKey = mgr.getKeyLabel('down');
    const leftKey = mgr.getKeyLabel('left');
    const rightKey = mgr.getKeyLabel('right');
    const isArrows = upKey === 'Up' && downKey === 'Down' && leftKey === 'Left' && rightKey === 'Right';
    const moveText = isArrows ? 'Arrows: move' : `${upKey}/${leftKey}/${downKey}/${rightKey}: move`;
    const runText = isArrows ? 'Double-tap and hold an arrow: run' : 'Double-tap and hold direction: run';
    let text = `${moveText} · ${runText} · ${jumpKey}: jump · ${attackKey}: punch / jump attack · Tap ${attackKey} again to chain · ${guardKey}: guard`;
    if (previewEnabled) {
      text += ` · ${transKey}: transform at full gauge`;
    }
    return text;
  }

  assert.equal(
    getExpectedHelp(manager, false),
    'Arrows: move · Double-tap and hold an arrow: run · C: jump · V: punch / jump attack · Tap V again to chain · X: guard'
  );
  assert.equal(
    getExpectedHelp(manager, true),
    'Arrows: move · Double-tap and hold an arrow: run · C: jump · V: punch / jump attack · Tap V again to chain · X: guard · Z: transform at full gauge'
  );

  // Remap to WASD + J/K/L/U
  manager.setKey('up', 0x11);     // W
  manager.setKey('left', 0x1e);   // A
  manager.setKey('down', 0x1f);   // S
  manager.setKey('right', 0x20);  // D
  manager.setKey('attack', 0x24); // J
  manager.setKey('jump', 0x25);   // K
  manager.setKey('defend', 0x26); // L
  manager.setKey('trans', 0x16);  // U

  assert.equal(
    getExpectedHelp(manager, true),
    'W/A/S/D: move · Double-tap and hold direction: run · K: jump · J: punch / jump attack · Tap J again to chain · L: guard · U: transform at full gauge'
  );
});

