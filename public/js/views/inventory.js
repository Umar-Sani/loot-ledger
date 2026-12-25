// The inventory: the hero wearing the equipped items, items by category, and
// the details of the chosen item compared with what is equipped.
import { api } from '../api.js';
import { itemIcon, symbol } from '../icons.js';
import { actionButton, el, gold, itemHeading } from '../ui.js';
import { heroPreview } from '../world/preview.js';

const CATEGORIES = [['all', 'All'], ['weapon', 'Weapons'], ['armor', 'Armor'], ['potion', 'Potions'], ['skill', 'Skills']];
const SLOTS = [['weapon', 'Weapon'], ['armor', 'Armor'], ['skill', 'Skill']];
const RARITIES = ['legendary', 'rare', 'uncommon', 'common'];
const STAT = { weapon: 'damage', armor: 'defense', potion: 'heals', skill: 'power' };

// Kept while the panel redraws.
let category = 'all';
let chosenId = null;

// Equal items are shown once, with a number.
function stack(items) {
  const stacks = new Map();
  for (const item of items) {
    const key = item.equipped_slot || item.listing_id ? `item ${item.id}` : `${item.template._id} +${item.enhancement}`;
    if (stacks.has(key)) stacks.get(key).count += 1;
    else stacks.set(key, { ...item, count: 1 });
  }
  return [...stacks.values()].sort((a, b) => Boolean(b.equipped_slot) - Boolean(a.equipped_slot)
    || CATEGORIES.findIndex(([type]) => type === a.template.type) - CATEGORIES.findIndex(([type]) => type === b.template.type)
    || RARITIES.indexOf(a.template.rarity) - RARITIES.indexOf(b.template.rarity)
    || b.template[STAT[b.template.type]] - a.template[STAT[a.template.type]]);
}

function compare(item, equipped) {
  const stat = STAT[item.template.type];
  if (!['weapon', 'armor'].includes(item.template.type) || item.equipped_slot || !equipped) return null;
  const difference = item.template[stat] - equipped.template[stat];
  const label = stat === 'damage' ? 'attack' : 'defense';
  if (!difference) return el('p', { class: 'small faded' }, `Same ${label} as ${equipped.template.name}`);
  return el('p', { class: `small ${difference > 0 ? 'credit' : 'debit'}` },
    `${Math.abs(difference)} ${difference > 0 ? 'more' : 'less'} ${label} than ${equipped.template.name}`);
}

export async function inventoryView({ player, settings, playerChanged }) {
  const root = el('div', { class: 'inventory' });
  let items = await api('GET', '/inventory');
  let current = player;

  async function act(path) {
    await api('POST', path);
    [items, current] = await Promise.all([api('GET', '/inventory'), playerChanged()]);
    draw();
  }

  function slot([type, label]) {
    const item = items.find((candidate) => candidate.equipped_slot === type);
    return el('button', { type: 'button', class: 'slot', onclick: () => {
      category = type;
      chosenId = item?.id ?? null;
      draw();
    } }, item ? itemIcon(item.template) : el('div', { class: 'icon empty' }, symbol(type)),
    el('span', {}, el('small', {}, label), el('strong', {}, item?.template.name ?? 'Empty')));
  }

  function details(item) {
    if (!item) return el('div', { class: 'details' }, el('p', { class: 'faded' }, 'Choose an item to see its details.'));
    const { template } = item;
    let action;
    if (item.listing_id) action = el('p', { class: 'small' }, `For sale at ${gold(item.listing_price)}. Cancel the listing to use it.`);
    else if (item.equipped_slot) action = actionButton('Unequip', () => act(`/items/${item.id}/unequip`), { class: 'quiet' });
    else if (template.type === 'potion') action = el('p', { class: 'small faded' }, 'Use it during a battle.');
    else action = actionButton('Equip', () => act(`/items/${item.id}/equip`));
    return el('div', { class: 'details' }, itemHeading(template),
      compare(item, items.find((other) => other.equipped_slot === template.type)),
      el('div', { class: 'actions' }, action),
      item.enhanceCost && el('p', { class: 'small faded' }, `The blacksmith in town can enhance it for ${gold(item.enhanceCost)}.`));
  }

  function draw() {
    const stacks = stack(items);
    const shown = stacks.filter((item) => category === 'all' || item.template.type === category);
    const chosen = shown.find((item) => item.id === chosenId) ?? shown[0];
    const amount = (type) => items.filter((item) => type === 'all' || item.template.type === type).length;
    root.replaceChildren(
      el('section', { class: 'hero-side' },
        heroPreview(settings.hero, current),
        el('div', { class: 'hero-stats' }, el('span', {}, `Attack ${current.totalAttack}`), el('span', {}, `Defense ${current.totalDefense}`), el('span', {}, `Health ${current.max_hp}`)),
        SLOTS.map(slot)),
      el('section', { class: 'item-side' },
        el('div', { class: 'chips' }, CATEGORIES.map(([type, label]) => el('button',
          { type: 'button', 'aria-pressed': String(type === category), onclick: () => { category = type; draw(); } }, symbol(type), `${label} (${amount(type)})`))),
        details(chosen),
        shown.length ? el('div', { class: 'tiles' }, shown.map((item) => el('button', {
          type: 'button', class: `tile ${item === chosen ? 'chosen' : ''}`, 'aria-label': item.template.name, title: item.template.name,
          onclick: () => { chosenId = item.id; draw(); } },
        itemIcon(item.template), el('span', { class: 'tile-name' }, item.template.name),
        item.count > 1 && el('span', { class: 'tile-count' }, `x${item.count}`),
        item.equipped_slot && el('span', { class: 'tile-tag' }, 'Equipped'),
        item.listing_id && el('span', { class: 'tile-tag sale' }, 'For sale'))))
          : el('p', { class: 'faded' }, 'Nothing here yet. Win battles or visit the marketplace.')));
  }
  draw();
  return root;
}
