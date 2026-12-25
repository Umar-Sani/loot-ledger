import { api } from '../api.js';
import { actionButton, el, gold, itemHeading } from '../ui.js';

export async function inventoryView({ refresh, playerChanged }) {
  const items = await api('GET', '/inventory');
  if (!items.length) return el('p', {}, 'You have no items. Win battles to find some.');

  const act = (path) => async () => {
    await api('POST', path);
    await playerChanged(); // updates the weapon in the hero's hand
    await refresh();
  };
  function actions(item) {
    if (item.listing_id) return el('span', { class: 'small' }, `For sale at ${gold(item.listing_price)}`);
    if (item.equipped_slot) return actionButton('Unequip', act(`/items/${item.id}/unequip`), { class: 'quiet' });
    if (item.template.type === 'potion') return el('span', { class: 'small faded' }, 'Use it during a battle');
    return actionButton('Equip', act(`/items/${item.id}/equip`));
  }
  return el('div', { class: 'cards' }, items.map((item) =>
    el('article', { class: `card ${item.equipped_slot ? 'equipped' : ''}` },
      itemHeading(item.template), el('div', { class: 'actions' }, actions(item)))));
}
