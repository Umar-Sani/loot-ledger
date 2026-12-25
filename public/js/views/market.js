import { api } from '../api.js';
import { actionButton, el, gold, itemHeading, showMessage, table } from '../ui.js';

export async function marketView({ player, refresh }) {
  const [listings, trades] = await Promise.all([api('GET', '/listings'), api('GET', '/trades')]);

  const buy = (listing) => actionButton('Buy', async () => {
    try {
      await api('POST', `/listings/${listing.listing_id}/buy`);
      showMessage(`You bought ${listing.template.name}`);
    } finally {
      await refresh(); // also after a failure, so sold items disappear
    }
  }, { disabled: player.gold < listing.price });

  const cancel = (listing) => actionButton('Cancel listing', async () => {
    try {
      await api('DELETE', `/listings/${listing.listing_id}`);
    } finally {
      await refresh();
    }
  }, { class: 'quiet' });

  const cards = el('div', { class: 'cards' });
  const drawCards = (type) => {
    const shown = listings.filter((listing) => !type || listing.template.type === type);
    cards.replaceChildren(...shown.map((listing) => {
      const mine = listing.seller_name === player.username;
      return el('article', { class: 'card' }, itemHeading(listing.template),
        el('div', { class: 'gold' }, gold(listing.price)),
        el('div', { class: 'small faded' }, mine ? 'Your listing' : `Seller: ${listing.seller_name}`,
          listing.times_sold ? `. Usually ${gold(listing.average_price)}.` : ''),
        el('div', { class: 'actions' }, mine ? cancel(listing) : buy(listing),
          !mine && player.gold < listing.price && el('span', { class: 'small faded' }, 'Not enough gold')));
    }));
    if (!shown.length) cards.replaceChildren(el('p', {}, 'Nothing for sale here. List an item from your inventory.'));
  };
  drawCards('');

  const filter = el('select', { 'aria-label': 'Item type', style: 'width:auto', onchange: () => drawCards(filter.value) },
    [['', 'All items'], ['weapon', 'Weapons'], ['armor', 'Armor'], ['potion', 'Potions']]
      .map(([value, label]) => el('option', { value }, label)));

  return el('div', {},
    el('div', { class: 'actions', style: 'margin-bottom:1rem' }, filter,
      actionButton('Refresh', refresh, { class: 'quiet' })),
    cards,
    el('section', { class: 'sheet', style: 'margin-top:1.5rem' }, el('h2', {}, 'Your recent trades'),
      trades.length === 0 ? el('p', { class: 'faded' }, 'You have not traded yet.') : table([
        { label: 'Trade', value: (trade) => trade.side },
        { label: 'Item', value: (trade) => trade.template.name },
        { label: 'Player', value: (trade) => trade.other_player },
        { label: 'Price', number: true, value: (trade) => trade.price.toLocaleString() },
      ], trades)));
}
