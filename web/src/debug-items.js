import {STAT_LABELS, itemDurationText, itemIcon, slotUpgradeBadge} from './native-inventory-view.js';

const BOT_TYPES = ['Patch', 'Surge', 'Ram'];
const GEAR_TYPES = ['Mini-bots', 'Field guns', 'Energy fields', 'Wings', 'Shields', 'Shoulders', 'First flags', 'Second flags'];
const PACK_TYPES = ['Passive skill packs', 'Active skill packs', 'Utility packs', 'Transformation packs', 'Mercenary packs'];
const OTHER_TYPES = {5:'Special items', 6:'Collection items', 7:'Coin heads', 8:'Coin mini-bots'};

export function debugItemCategory({id, bot, part}) {
  if (part >= 1 && part <= 3 && BOT_TYPES[bot-1]) return `${BOT_TYPES[bot-1]} parts`;
  const family = Math.trunc(id / 1000000);
  const sub = Math.trunc(id / 10000) % 10;
  if (family === 3) return GEAR_TYPES[sub-1] ?? 'Other gear';
  if (family === 4) return PACK_TYPES[sub-1] ?? 'Other packs';
  if (family === 9 && Math.trunc(id / 10000) === 941) return 'Alternate head drops';
  if (family === 9) return 'Other 9-series items';
  return OTHER_TYPES[family] ?? 'Other items';
}

export function offShopItemIndex(catalogue) {
  const shopIds = new Set(catalogue.shop.entries.flatMap(({headIds, itemIds}) => [...headIds, ...itemIds]));
  const entries = new Map();
  for (const item of catalogue.items) {
    if (shopIds.has(item.id)) continue;
    const prior = entries.get(item.id);
    if (prior) {
      prior.records.push(item);
    } else {
      entries.set(item.id, {item, category:debugItemCategory(item), records:[item]});
    }
  }
  return entries;
}

export function filterDebugItems(entries, category, query) {
  const search = query.trim().toLowerCase();
  return entries.filter(entry => (!category || entry.category === category) &&
    (!search || String(entry.item.id).includes(search) ||
      entry.records.some(record => record.name.toLowerCase().includes(search))));
}

function debugItemName(item) {
  const upgrade = slotUpgradeBadge(item);
  return upgrade && !item.name.endsWith(upgrade) ? `${item.name} ${upgrade}` : item.name;
}

export function debugItemDetails(item) {
  const description = item.description?.trim();
  const stats = STAT_LABELS.flatMap(([key, label]) => {
    const value = item.stats?.[key];
    return value ? [`${label} ${value > 0 ? '+' : ''}${value}`] : [];
  });
  return {
    name:debugItemName(item),
    slot: item.part >= 1 && item.part <= 3 ? ['Head', 'Body', 'Arm'][item.part-1] : null,
    duration: itemDurationText(item) || 'Duration: Permanent',
    description: description && !description.startsWith(';') ? description : null,
    stats,
  };
}

export function createDebugItemBrowser({loadCatalogue, iconAsset, drawIcon, grantItem, canGrant}) {
  const element = (tag, attrs) => Object.assign(document.createElement(tag), attrs);
  const root = element('details', {className:'debug-items'});
  const search = element('input', {type:'search', placeholder:'Search name or item ID'});
  const category = element('select');
  const picker = element('select', {size:5});
  search.setAttribute('aria-label', 'Search off-shop items');
  category.setAttribute('aria-label', 'Item category');
  picker.setAttribute('aria-label', 'Matching off-shop items');
  const card = element('div', {className:'debug-item-card'});
  const button = element('button', {type:'button', textContent:'Give to Inventory', disabled:true});
  const status = element('div', {className:'debug-menu-msg'});
  status.setAttribute('role', 'status');
  const controls = element('div', {className:'debug-item-controls'});
  controls.append(search, category, picker);
  root.append(element('summary', {textContent:'Off-shop items'}), controls, card, button, status);
  let entries = [];
  let visible = [];
  let selected = null;
  let loaded = false;
  let granting = false;

  function sync() {
    button.disabled = !selected || granting || !canGrant();
    button.textContent = granting ? 'Granting…' : 'Give to Inventory';
    button.title = canGrant() ? '' : 'Load a character and return to the lobby to grant items.';
  }

  function renderDetails() {
    selected = picker.selectedIndex >= 0 ? visible[picker.selectedIndex] : null;
    card.replaceChildren();
    sync();
    if (!selected) return;
    const {item, category:group, records} = selected;
    const details = debugItemDetails(item);
    const icon = itemIcon(item);
    const atlas = icon && iconAsset(icon.atlas);
    const hasIcon = atlas && icon.x + icon.size <= atlas.width && icon.y + icon.size <= atlas.height;
    const tile = element('div', {className:'debug-item-icon', textContent:hasIcon ? '' : 'No icon'});
    if (hasIcon) drawIcon(item, [0, 0, 48, 48], tile);
    const info = element('div', {className:'debug-item-info'});
    const meta = [`ID ${item.id}`, group, details.slot, `Req. level ${item.level}`, details.duration].filter(Boolean);
    info.append(element('strong', {textContent:details.name}), element('div', {className:'debug-item-meta', textContent:meta.join(' · ')}));
    info.append(element('p', {textContent:details.description ?? 'No description'}));
    if (item.descriptionUnterminated && details.description) {
      info.append(element('small', {textContent:'Description ends at the file record limit.'}));
    }
    if (details.stats.length) info.append(element('p', {textContent:details.stats.join(' · ')}));
    const aliases = [...new Set(records.map(record => record.name))].filter(name => name !== item.name);
    if (records.length > 1) {
      info.append(element('p', {textContent:`${records.length} records share this ID. Other names: ${aliases.join(', ') || 'none'}.`}));
    }
    card.append(tile, info);
  }

  function renderList() {
    const id = selected?.item.id;
    visible = filterDebugItems(entries, category.value, search.value);
    picker.replaceChildren(...visible.map(({item}) => new Option(`${debugItemName(item)} · ${item.id}`, item.id)));
    const current = visible.findIndex(entry => entry.item.id === id);
    picker.selectedIndex = current >= 0 ? current : visible.length ? 0 : -1;
    status.textContent = visible.length ? `${visible.length.toLocaleString()} items` : 'No matching items';
    status.className = 'debug-menu-msg';
    renderDetails();
  }

  root.addEventListener('toggle', async () => {
    if (!root.open || loaded) return;
    loaded = true;
    status.textContent = 'Loading items…';
    try {
      entries = [...offShopItemIndex(await loadCatalogue()).values()]
        .sort((a, b) => a.item.name.localeCompare(b.item.name) || a.item.id - b.item.id);
      const categories = [...new Set(entries.map(entry => entry.category))].sort();
      category.replaceChildren(new Option('All categories', ''), ...categories.map(name => new Option(name, name)));
      renderList();
    } catch {
      loaded = false;
      status.textContent = 'Could not load items. Close and reopen to retry.';
      status.className = 'debug-menu-msg err';
    }
  });
  search.addEventListener('input', renderList);
  category.addEventListener('change', renderList);
  picker.addEventListener('change', renderDetails);
  button.addEventListener('click', async () => {
    if (!selected || granting || !canGrant()) return;
    const {item} = selected;
    granting = true;
    sync();
    try {
      const slot = await grantItem(item.id);
      status.textContent = `${debugItemName(item)} added to slot ${slot+1}.`;
      status.className = 'debug-menu-msg ok';
    } catch (error) {
      status.textContent = error.message;
      status.className = 'debug-menu-msg err';
    } finally {
      granting = false;
      sync();
    }
  });
  return {root, sync};
}
