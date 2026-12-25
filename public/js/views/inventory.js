import { api } from '../api.js';
import { actionButton, el, itemHeading } from '../ui.js';

export async function inventoryView({ refresh }) {
  const items = await api('GET', '/inventory');
  if (!items.length) return el('p', {}, 'You have no items. Win battles to find some.');

  const act = (path) => async () => {
    await api('POST', path);
    await refresh();
  };

  function actions(item) {
    if (item.equipped_slot) return [actionButton('Unequip', act(`/items/${item.id}/unequip`), { class: 'quiet' })];
    if (['weapon', 'armor'].includes(item.template.type)) return [actionButton('Equip', act(`/items/${item.id}/equip`))];
    return [el('span', { class: 'small faded' }, 'Use it during a battle')];
  }

  return el('div', { class: 'cards' }, items.map((item) => el('article', { class: 'card' },
    itemHeading(item.template), el('div', { class: 'actions' }, actions(item)))));
}
