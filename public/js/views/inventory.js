import { api } from '../api.js';
import { actionButton, el, gold, itemHeading, showMessage } from '../ui.js';

export async function inventoryView({ refresh }) {
  const items = await api('GET', '/inventory');
  if (!items.length) return el('p', {}, 'You have no items. Win battles to find some.');

  const act = (path) => async () => {
    await api('POST', path);
    await refresh();
  };

  function sellForm(item) {
    const price = el('input', { type: 'number', min: 1, max: 1000000, step: 1, class: 'price-input',
      placeholder: 'Price', 'aria-label': `Price for ${item.template.name}` });
    return [el('div', { class: 'sell' }, price, actionButton('Sell', async () => {
      await api('POST', '/listings', { itemId: item.id, price: Number(price.value) });
      showMessage(`${item.template.name} is now on the marketplace`);
      await refresh();
    }, { class: 'quiet' }))];
  }

  function actions(item) {
    if (item.listing_id) return [el('span', { class: 'small' }, `Listed for ${gold(item.listing_price)}`)];
    if (item.equipped_slot) return [actionButton('Unequip', act(`/items/${item.id}/unequip`), { class: 'quiet' })];
    if (['weapon', 'armor'].includes(item.template.type)) return [actionButton('Equip', act(`/items/${item.id}/equip`)), ...sellForm(item)];
    return sellForm(item);
  }

  return el('div', { class: 'cards' }, items.map((item) => el('article', { class: 'card' },
    itemHeading(item.template), el('div', { class: 'actions' }, actions(item)))));
}
