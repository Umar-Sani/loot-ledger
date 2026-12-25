// The marketplace panel: Buy, Sell, My listings and History.
import { api } from '../api.js';
import { itemIcon, symbol } from '../icons.js';
import { actionButton, el, gold, itemHeading, showMessage, table } from '../ui.js';

// Kept while the panel redraws, so buying an item does not clear the search.
const filters = { search: '', type: '', rarity: '', sort: 'newest', page: 1 };

const CATEGORIES = [['', 'All', 'all'], ['melee', 'Melee', 'melee'], ['ranged', 'Ranged', 'ranged'], ['magic', 'Magic', 'magic'],
  ['armor', 'Armor', 'armor'], ['potion', 'Potions', 'potion'], ['skill', 'Skills', 'skill']];

const options = (list, selected) => list.map(([value, label]) => el('option', { value, selected: value === selected }, label));

// "12% below the usual price" helps players judge a listing.
function comparePrice({ enhancement, price, average_price: average, times_sold: sold }) {
  // The usual price is for ordinary items, so it says little about an enhanced one.
  if (enhancement) return el('div', { class: 'small credit' }, `Enhanced ${enhancement} of 5 times`);
  if (!sold) return el('div', { class: 'small faded' }, 'Never sold before');
  const difference = Math.round((price / average - 1) * 100);
  if (Math.abs(difference) < 3) return el('div', { class: 'small faded' }, 'About the usual price');
  return el('div', { class: `small ${difference < 0 ? 'credit' : 'debit'}` },
    `${Math.abs(difference)}% ${difference < 0 ? 'below' : 'above'} the usual ${gold(average)}`);
}

async function buyView({ player, playerChanged }) {
  const results = el('div', { 'aria-live': 'polite' });
  let latest = 0;

  async function update(changes = {}) {
    Object.assign(filters, { page: 1 }, changes);
    const request = ++latest;
    const { listings, total, page, pages } = await api('GET', `/listings?${new URLSearchParams(filters)}`);
    if (request !== latest) return; // a newer search has started
    if (page > pages) {
      await update({ page: pages });
      return;
    }
    const { gold: money } = await api('GET', '/me');
    const card = (listing) => el('article', { class: 'card' }, itemHeading(listing.template),
      el('div', { class: 'gold' }, gold(listing.price)), comparePrice(listing),
      el('div', { class: 'small faded' }, listing.seller_name === player.username ? 'Your listing' : `Seller: ${listing.seller_name}`),
      listing.seller_name !== player.username && el('div', { class: 'actions' }, actionButton('Buy', async () => {
        try {
          await api('POST', `/listings/${listing.listing_id}/buy`);
          showMessage(`You bought ${listing.template.name}`);
        } finally {
          await playerChanged();
          await update({ page: filters.page }); // also after a failure, so sold items disappear
        }
      }, { disabled: money < listing.price }), money < listing.price && el('span', { class: 'small faded' }, 'Not enough gold')));
    results.replaceChildren(
      el('p', { class: 'small faded' }, `${total} ${total === 1 ? 'listing' : 'listings'}. You have ${gold(money)}.`),
      total ? el('div', { class: 'cards' }, listings.map(card)) : el('p', {}, 'Nothing matches. Try a different search.'),
      pages > 1 && el('div', { class: 'actions pages' },
        actionButton('Previous', () => update({ page: page - 1 }), { class: 'quiet', disabled: page === 1 }),
        el('span', {}, `Page ${page} of ${pages}`),
        actionButton('Next', () => update({ page: page + 1 }), { class: 'quiet', disabled: page === pages })) || '');
  }

  const run = (changes) => update(changes).catch((error) => showMessage(error.message, true));
  let typing;
  const select = (label, key, list) => el('select', { 'aria-label': label,
    onchange: (event) => run({ [key]: event.target.value }) }, options(list, filters[key]));
  const controls = el('div', { class: 'filters' },
    el('input', { type: 'search', placeholder: 'Search items', 'aria-label': 'Search items', value: filters.search, maxlength: 50,
      oninput: (event) => {
        clearTimeout(typing);
        typing = setTimeout(() => run({ search: event.target.value }), 250);
      } }),
    select('Rarity', 'rarity', [['', 'All rarities'], ['common', 'Common'], ['uncommon', 'Uncommon'], ['rare', 'Rare'], ['legendary', 'Legendary']]),
    select('Sort by', 'sort', [['newest', 'Newest first'], ['cheapest', 'Cheapest first'], ['priciest', 'Most expensive first']]));
  const categories = el('div', { class: 'chips' }, CATEGORIES.map(([type, label, icon]) => el('button', { type: 'button',
    'aria-pressed': String(filters.type === type), onclick: (event) => {
      for (const chip of categories.children) chip.setAttribute('aria-pressed', String(chip === event.currentTarget));
      run({ type });
    } }, symbol(icon), label)));
  await update({ page: filters.page });
  return el('div', {}, categories, controls, results);
}

async function sellView({ refresh }) {
  const items = (await api('GET', '/inventory')).filter((item) => !item.equipped_slot && !item.listing_id);
  if (!items.length) return el('p', {}, 'You have nothing to sell. Equipped items must be unequipped first.');
  return el('div', { class: 'cards' }, items.map((item) => {
    const price = el('input', { type: 'number', min: 1, max: 1000000, step: 1, required: true, class: 'price-input',
      placeholder: 'Price', 'aria-label': `Price for ${item.template.name}` });
    return el('article', { class: 'card' }, itemHeading(item.template),
      el('div', { class: 'sell' }, price, actionButton('Sell', async () => {
        await api('POST', '/listings', { itemId: item.id, price: Number(price.value) });
        showMessage(`${item.template.name} is now for sale`);
        await refresh();
      })));
  }));
}

async function mineView({ refresh }) {
  const pages = [await api('GET', '/listings?mine=1')];
  while (pages.length < pages[0].pages) pages.push(await api('GET', `/listings?mine=1&page=${pages.length + 1}`));
  const listings = pages.flatMap((page) => page.listings);
  if (!listings.length) return el('p', {}, 'You are not selling anything. Open the Sell tab to list an item.');
  return el('div', { class: 'cards' }, listings.map((listing) => el('article', { class: 'card' },
    itemHeading(listing.template), el('div', { class: 'gold' }, gold(listing.price)), comparePrice(listing),
    el('div', { class: 'actions' }, actionButton('Cancel listing', async () => {
      try {
        await api('DELETE', `/listings/${listing.listing_id}`);
      } finally {
        await refresh();
      }
    }, { class: 'quiet' })))));
}

async function historyView() {
  const trades = await api('GET', '/trades');
  if (!trades.length) return el('p', {}, 'You have not traded yet.');
  return el('section', { class: 'sheet' }, table([
    { label: 'Trade', value: (trade) => trade.side },
    { label: 'Item', value: (trade) => el('span', { class: 'with-icon' }, itemIcon(trade.template, 'small'), trade.template.name) },
    { label: 'Player', value: (trade) => trade.other_player },
    { label: 'Date', value: (trade) => new Date(trade.traded_at).toLocaleDateString() },
    { label: 'Price', number: true, value: (trade) => trade.price.toLocaleString() },
  ], trades));
}

export const marketTabs = { Buy: buyView, Sell: sellView, 'My listings': mineView, History: historyView };
