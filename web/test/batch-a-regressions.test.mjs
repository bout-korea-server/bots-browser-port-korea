import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { shopEntries, shopPage } from '../src/native-inventory-view.js';
import { clearAssetCaches } from '../src/asset-cache.js';

function createDomHarness(t, { fetchHandler, onSocketOpen } = {}) {
  const saved = Object.fromEntries(
    ['document', 'window', 'location', 'fetch', 'WebSocket', 'Image', 'ResizeObserver', 'BroadcastChannel', 'setInterval', 'clearInterval', 'requestAnimationFrame', 'Event', 'AudioContext', 'webkitAudioContext']
      .map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])
  );
  const intervals = [];
  const byId = new Map();

  const makeNode = (tag, id = '') => {
    const listeners = new Map();
    const attrs = new Map();
    const node = {
      tagName: String(tag).toUpperCase(),
      _id: id,
      get id() { return this._id; },
      set id(v) {
        if (this._id && byId.get(this._id) === this) byId.delete(this._id);
        this._id = String(v || '');
        if (this._id) byId.set(this._id, this);
      },
      ownerDocument: null,
      parentNode: null,
      style: {},
      dataset: {},
      children: [],
      textContent: '',
      hidden: false,
      disabled: false,
      value: '',
      className: '',
      onclick: null,
      classList: {
        add() {},
        remove() {},
        toggle() {},
        contains() { return false; },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const list = listeners.get(type);
        if (!list) return;
        const idx = list.indexOf(fn);
        if (idx >= 0) list.splice(idx, 1);
      },
      dispatchEvent(ev) {
        for (const fn of [...(listeners.get(ev?.type) ?? [])]) fn(ev);
      },
      click() {
        if (this.disabled) return;
        if (typeof this.onclick === 'function') this.onclick({ currentTarget: this, target: this, preventDefault() {}, stopPropagation() {} });
        for (const fn of [...(listeners.get('click') ?? [])]) fn({ currentTarget: this, target: this, preventDefault() {}, stopPropagation() {} });
      },
      append(...items) {
        for (const item of items) {
          if (!item) continue;
          if (typeof item === 'string') this.children.push({ tagName: '#TEXT', textContent: item, children: [] });
          else {
            item.parentNode = this;
            this.children.push(item);
          }
        }
      },
      replaceChildren(...items) {
        const dropIds = n => {
          if (n?._id && byId.get(n._id) === n) byId.delete(n._id);
          for (const c of n?.children ?? []) dropIds(c);
        };
        for (const c of this.children) dropIds(c);
        this.children = [];
        this.append(...items);
      },
      remove() {
        if (this.parentNode) {
          const idx = this.parentNode.children.indexOf(this);
          if (idx >= 0) this.parentNode.children.splice(idx, 1);
          this.parentNode = null;
        }
        if (this._id && byId.get(this._id) === this) byId.delete(this._id);
      },
      contains(target) {
        if (target === this) return true;
        return this.children.some(c => c?.contains?.(target));
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; },
      querySelectorAll(sel) {
        const out = [];
        const match = n => {
          if (!n || !n.tagName || n.tagName === '#TEXT') return false;
          if (sel.startsWith('.')) return String(n.className).split(/\s+/).includes(sel.slice(1));
          if (sel.startsWith('#')) return n.id === sel.slice(1);
          return n.tagName === sel.toUpperCase();
        };
        const walk = n => {
          for (const child of n.children ?? []) {
            if (match(child)) out.push(child);
            walk(child);
          }
        };
        walk(this);
        return out;
      },
      focus() {},
      select() {},
      getContext() {
        return {
          imageSmoothingEnabled: false,
          clearRect() {},
          drawImage() {},
          fillRect() {},
          fillText() {},
          strokeText() {},
          save() {},
          restore() {},
          measureText: () => ({ width: 20 }),
        };
      },
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    };
    if (id) byId.set(id, node);
    return node;
  };

  const stubDocument = {
    body: null,
    defaultView: null,
    getElementById: id => byId.get(id) ?? null,
    createElement: tag => {
      const n = makeNode(tag);
      n.ownerDocument = stubDocument;
      return n;
    },
    createTextNode: text => ({ tagName: '#TEXT', textContent: text, children: [] }),
    createDocumentFragment: () => makeNode('#fragment'),
    addEventListener() {},
    removeEventListener() {},
  };
  stubDocument.body = makeNode('body');
  stubDocument.body.ownerDocument = stubDocument;
  for (const id of ['game', 'game-shell', 'game-position', 'connection-status']) {
    const el = makeNode('div', id);
    el.ownerDocument = stubDocument;
  }

  const stubWindow = {
    devicePixelRatio: 1,
    innerWidth: 1024,
    innerHeight: 768,
    addEventListener() {},
    removeEventListener() {},
    getComputedStyle: () => ({ fontFamily: 'sans-serif', fontSize: '12px', paddingLeft: '0px', paddingRight: '0px' }),
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  stubDocument.defaultView = stubWindow;

  const sockets = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 1;
      this.binaryType = 'arraybuffer';
      this._listeners = new Map();
      sockets.push(this);
      onSocketOpen?.(this);
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, []);
      this._listeners.get(type).push(fn);
    }
    send() {}
    close() { this.readyState = 3; }
    emitMessage(payload) {
      const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
      for (const fn of [...(this._listeners.get('message') ?? [])]) fn({ data });
    }
  }

  class FakeImage {
    constructor() {
      this.naturalWidth = 64;
      this.naturalHeight = 64;
      this.width = 64;
      this.height = 64;
    }
    set src(val) {
      this._src = val;
      queueMicrotask(() => this.onload?.());
    }
    get src() { return this._src; }
    decode() { return Promise.resolve(); }
  }

  Object.assign(globalThis, {
    document: stubDocument,
    window: stubWindow,
    location: { href: 'http://127.0.0.1:4173/', protocol: 'http:', host: '127.0.0.1:4173', search: '' },
    WebSocket: FakeWebSocket,
    Image: FakeImage,
    ResizeObserver: class { observe() {} },
    BroadcastChannel: undefined,
    AudioContext: undefined,
    webkitAudioContext: undefined,
    requestAnimationFrame: () => 0,
    setInterval: (fn, ms) => {
      const id = saved.setInterval.value(fn, ms);
      id?.unref?.();
      intervals.push(id);
      return id;
    },
    fetch: fetchHandler,
  });

  t.after(() => {
    for (const id of intervals) saved.clearInterval.value(id);
    for (const ws of sockets) ws.close();
    clearAssetCaches();
    for (const [key, desc] of Object.entries(saved)) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else delete globalThis[key];
    }
  });

  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

  function collectText(root) {
    const parts = [];
    const walk = n => {
      if (!n) return;
      if (n.textContent) parts.push(n.textContent);
      for (const c of n.children ?? []) walk(c);
    };
    walk(root);
    return parts;
  }

  function findByAria(root, label) {
    let found = null;
    const walk = n => {
      if (!n || found) return;
      if (n.getAttribute?.('aria-label') === label) { found = n; return; }
      for (const c of n.children ?? []) walk(c);
    };
    walk(root);
    return found;
  }

  return { byId, sockets, collectText, findByAria, sleep };
}

test('Shop price multipliers apply even when items.json resolves before /api/net-config during boot', async t => {
  clearAssetCaches();
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json', import.meta.url), 'utf8'));
  const maps = JSON.parse(fs.readFileSync(new URL('../assets/ui/maps.json', import.meta.url), 'utf8'));
  const items = JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json', import.meta.url), 'utf8'));
  const sectorUi = JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json', import.meta.url), 'utf8'));

  // Pick the first priced Patch head item displayed on Shop tab 2, sub 1, page 0
  const page0 = shopPage(shopEntries(items, 2, 1, 1), 0);
  const patchHeadEntry = page0.find(e => e.itemIds.some(id => {
    const it = items.items.find(x => x.id === id);
    return it && (it.buyGigas > 0 || it.buyCoins > 0);
  }));
  assert.ok(patchHeadEntry, 'expected a priced Patch head shop entry on page 0');
  const baseItem = items.items.find(x => x.id === patchHeadEntry.itemIds.find(id => {
    const it = items.items.find(x => x.id === id);
    return it && (it.buyGigas > 0 || it.buyCoins > 0);
  }));
  assert.ok(baseItem && (baseItem.buyGigas > 0 || baseItem.buyCoins > 0));

  const lobbyState = {
    authenticated: true,
    username: 'pilot',
    token: 'tok-shop-race',
    channelSlot: 0,
    channels: [{ slot: 0, name: 'Alpha Test' }],
    game: {
      connected: true,
      ready: true,
      character: { name: 'Pilot', type: 1, level: 50, gigas: 500000, botStract: 0 },
      inventory: Array(10).fill(0),
      inventoryMeta: Array(10).fill(null),
      equipment: { parts: [0, 0, 0], gear: Array(8).fill(0), pack: [0, 0, 0] },
      equipmentMeta: { parts: [], gear: [], pack: [] },
      coins: 5000,
      rooms: [],
      players: [],
      messages: [],
      friends: [],
      guild: { status: 0, members: [], requests: [] },
      memos: [],
      gifts: [],
    },
  };

  let itemsResolvedBeforeNetConfig = false;
  let netConfigResolved = false;

  const harness = createDomHarness(t, {
    fetchHandler: async url => {
      if (url === '/assets/ui/manifest.json') return { ok: true, json: async () => manifest };
      if (url === '/assets/ui/maps.json') return { ok: true, json: async () => maps };
      if (url === '/assets/ui/sector-ui.json') return { ok: true, json: async () => sectorUi };
      if (url === '/assets/ui/items.json') {
        itemsResolvedBeforeNetConfig = !netConfigResolved;
        return { ok: true, json: async () => items };
      }
      if (url === '/api/net-config') {
        await new Promise(r => setTimeout(r, 25));
        netConfigResolved = true;
        return {
          ok: true,
          json: async () => ({
            protocolVersion: 2,
            authoritativeMatches: true,
            webrtcEnabled: false,
            iceServers: [],
            serverConfig: {
              shopGigasPriceMultiplier: 2,
              shopCoinPriceMultiplier: 0.5,
              shopSellPriceMultiplier: 3,
            },
          }),
        };
      }
      if (url === '/api/client/state') return { ok: true, json: async () => lobbyState };
      if (url === '/api/client/inventory' || url === '/api/client/inventory-list' || url === '/api/client/room-list') {
        return { ok: true, json: async () => lobbyState };
      }
      if (String(url).startsWith('/api/mesh-bin') || String(url).startsWith('/assets/') || String(url).startsWith('/asset')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      throw new Error('Unexpected fetch: ' + url);
    },
  });

  await import(`../src/client.js?batchA_shop=${Date.now()}`);
  assert.equal(itemsResolvedBeforeNetConfig, true, 'items.json must resolve before /api/net-config to reproduce the race');

  const gameEl = harness.byId.get('game');
  const shopBtn = harness.findByAria(gameEl, 'Shop');
  assert.ok(shopBtn, 'Shop button should render in Lobby');
  shopBtn.click();
  await harness.sleep(30);

  const buyBtn = harness.findByAria(gameEl, `Buy ${patchHeadEntry.name}`);
  assert.ok(buyBtn, `Buy button for ${patchHeadEntry.name} should render in Shop`);
  buyBtn.click();
  await harness.sleep(20);

  // Select the first purchase option in the buy-option dropdown to populate the price box
  const optionMenu = harness.findByAria(gameEl, 'Purchase option');
  const optionBtn = optionMenu?.querySelectorAll('button')?.[0];
  assert.ok(optionBtn, 'Purchase option button should render in buy-option modal');
  optionBtn.click();
  await harness.sleep(10);

  const texts = harness.collectText(gameEl);
  const isCoin = baseItem.buyCoins > 0 && !(baseItem.buyGigas > 0);
  const basePrice = isCoin ? baseItem.buyCoins : baseItem.buyGigas;
  const mult = isCoin ? 0.5 : 2;
  const scaledPrice = String(Math.round(basePrice * mult));
  assert.ok(
    texts.some(str => str.includes(scaledPrice)),
    `Expected scaled price ${scaledPrice} (${mult}x of ${basePrice}) in buy option modal, got: ${texts.join(' | ')}`
  );
});

test('Live Trade UI updates over WebSocket state events and handles completion/cancellation notices', async t => {
  clearAssetCaches();
  const manifest = JSON.parse(fs.readFileSync(new URL('../assets/ui/manifest.json', import.meta.url), 'utf8'));
  const maps = JSON.parse(fs.readFileSync(new URL('../assets/ui/maps.json', import.meta.url), 'utf8'));
  const items = JSON.parse(fs.readFileSync(new URL('../assets/ui/items.json', import.meta.url), 'utf8'));
  const sectorUi = JSON.parse(fs.readFileSync(new URL('../assets/ui/sector-ui.json', import.meta.url), 'utf8'));

  const baseGame = () => ({
    connected: true,
    ready: true,
    character: { name: 'Pilot', type: 1, level: 20, gigas: 10000, botStract: 50 },
    inventory: Array(10).fill(0),
    inventoryMeta: Array(10).fill(null),
    equipment: { parts: [0, 0, 0], gear: Array(8).fill(0), pack: [0, 0, 0] },
    equipmentMeta: { parts: [], gear: [], pack: [] },
    coins: 100,
    rooms: [],
    players: [],
    messages: [],
    friends: [],
    guild: { status: 0, members: [], requests: [] },
    memos: [],
    gifts: [],
    trade: null,
    lastTradeEvent: null,
  });

  const initialState = {
    authenticated: true,
    username: 'pilot',
    token: 'tok-trade-ws',
    channelSlot: 0,
    channels: [{ slot: 0, name: 'Alpha Test' }],
    game: baseGame(),
  };

  const harness = createDomHarness(t, {
    fetchHandler: async url => {
      if (url === '/assets/ui/manifest.json') return { ok: true, json: async () => manifest };
      if (url === '/assets/ui/maps.json') return { ok: true, json: async () => maps };
      if (url === '/assets/ui/sector-ui.json') return { ok: true, json: async () => sectorUi };
      if (url === '/assets/ui/items.json') return { ok: true, json: async () => items };
      if (url === '/api/net-config') return { ok: true, json: async () => ({ protocolVersion: 2, authoritativeMatches: true, webrtcEnabled: false, iceServers: [] }) };
      if (url === '/api/client/state') return { ok: true, json: async () => initialState };
      if (url === '/api/client/inventory' || url === '/api/client/inventory-list' || url === '/api/client/room-list') {
        return { ok: true, json: async () => initialState };
      }
      if (String(url).startsWith('/api/mesh-bin') || String(url).startsWith('/assets/') || String(url).startsWith('/asset')) {
        return { ok: false, status: 404, json: async () => ({}) };
      }
      throw new Error('Unexpected fetch: ' + url);
    },
  });

  await import(`../src/client.js?batchA_trade=${Date.now()}`);
  assert.ok(harness.sockets.length >= 1, 'matchSocket should open on lobby entry');
  const ws = harness.sockets[harness.sockets.length - 1];

  // 1. Welcome in Lobby
  ws.emitMessage({ type: 'welcome', state: initialState });
  await harness.sleep(20);

  // 2. Trade opens via WS push
  const tradeOpenState = {
    ...initialState,
    game: {
      ...baseGame(),
      trade: {
        partner: 'Wingman',
        myComplete: false,
        oppComplete: false,
        myAccept: false,
        oppAccept: false,
        myOffer: { items: [], gigas: 0, botstract: 0 },
        oppOffer: { items: [], gigas: 0, botstract: 0 },
        chat: [],
      },
    },
  };
  ws.emitMessage({ type: 'state-event', state: tradeOpenState });
  await harness.sleep(30);
  assert.ok(harness.byId.get('trade-amounts'), 'Trade screen should mount when trade opens via WS');

  // 3. Partner stages offer + sends trade chat via WS push while matchSocket is welded
  const tradeOfferState = {
    ...initialState,
    game: {
      ...baseGame(),
      trade: {
        partner: 'Wingman',
        myComplete: false,
        oppComplete: true,
        myAccept: false,
        oppAccept: false,
        myOffer: { items: [], gigas: 0, botstract: 0 },
        oppOffer: { items: [], gigas: 4321, botstract: 77 },
        chat: ['Wingman: deal?'],
      },
    },
  };
  ws.emitMessage({ type: 'state-event', state: tradeOfferState });
  await harness.sleep(30);

  const amountTexts = harness.collectText(harness.byId.get('trade-amounts'));
  assert.ok(amountTexts.includes('4321'), `Partner Gigas offer 4321 should update live via WS, got: ${amountTexts.join(', ')}`);
  assert.ok(amountTexts.includes('77'), `Partner Bot-stract offer 77 should update live via WS, got: ${amountTexts.join(', ')}`);
  const chatTexts = harness.collectText(harness.byId.get('trade-chat-list'));
  assert.ok(chatTexts.some(s => s.includes('Wingman: deal?')), `Trade chat should update live via WS, got: ${chatTexts.join(', ')}`);

  // 4. Trade completes via WS push -> returns to Lobby and shows completion notice
  const tradeCompletedState = {
    ...initialState,
    game: {
      ...baseGame(),
      trade: null,
      lastTradeEvent: { type: 'completed', at: Date.now() },
    },
  };
  ws.emitMessage({ type: 'state-event', state: tradeCompletedState });
  await harness.sleep(30);

  assert.equal(harness.byId.get('trade-amounts'), undefined, 'Trade screen should exit back to Lobby on WS completion');
  const afterCompleteTexts = harness.collectText(harness.byId.get('game'));
  assert.ok(afterCompleteTexts.some(s => s.includes('Trade completed!')), `Expected completion notice, got: ${afterCompleteTexts.join(' | ')}`);

  // 5. Re-open trade and verify WS cancellation notice
  ws.emitMessage({ type: 'state-event', state: tradeOpenState });
  await harness.sleep(30);
  assert.ok(harness.byId.get('trade-amounts'), 'Trade screen should reopen');

  const tradeCancelledState = {
    ...initialState,
    game: {
      ...baseGame(),
      trade: null,
      lastTradeEvent: { type: 'cancelled', at: Date.now() },
    },
  };
  ws.emitMessage({ type: 'state-event', state: tradeCancelledState });
  await harness.sleep(30);

  assert.equal(harness.byId.get('trade-amounts'), undefined, 'Trade screen should exit back to Lobby on WS cancel');
  const afterCancelTexts = harness.collectText(harness.byId.get('game'));
  const expectedCancelText = manifest.strings?.[233] || 'Trade was cancelled.';
  assert.ok(
    afterCancelTexts.some(s => s.includes(expectedCancelText)),
    `Expected cancellation notice "${expectedCancelText}", got: ${afterCancelTexts.join(' | ')}`
  );
});
