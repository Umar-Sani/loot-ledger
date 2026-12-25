// The blacksmith: pays gold to improve weapons and armor, up to +5.
import { api } from '../api.js';
import { el, actionButton, gold, itemHeading } from '../ui.js';

export async function forgeView({ player, playerChanged, sound }) {
  const root = el('div');
  let current = player;
  let improvedId = null;

  async function draw() {
    const items = (await api('GET', '/inventory'))
      .filter((item) => ['weapon', 'armor'].includes(item.template.type) && !item.listing_id)
      .sort((a, b) => Boolean(b.equipped_slot) - Boolean(a.equipped_slot) || a.id - b.id);
    root.replaceChildren(
      el('p', {}, 'Each level adds 10% of the item\'s original attack or defense. Rarer items cost more, and enhancing never fails.'),
      el('div', { class: 'cards' }, items.map((item) => {
        const card = el('article', { class: `card ${item.equipped_slot ? 'equipped' : ''} ${item.id === improvedId ? 'improved' : ''}` },
          itemHeading(item.template),
          el('div', { class: 'levels', 'aria-label': `Level ${item.enhancement} of 5` },
            [1, 2, 3, 4, 5].map((level) => el('i', { class: level <= item.enhancement ? 'full' : '' }))),
          el('div', { class: 'actions' }, item.enhanceCost
            ? [actionButton('Enhance', async () => {
              try {
                await api('POST', `/items/${item.id}/enhance`, { level: item.enhancement });
                sound.play('forge');
                improvedId = item.id;
              } finally {
                current = await playerChanged();
                await draw();
              }
            }, { disabled: current.gold < item.enhanceCost }), el('span', { class: 'gold' }, gold(item.enhanceCost))]
            : el('span', { class: 'credit' }, 'Highest level')));
        return card;
      })));
  }
  await draw();
  return root;
}
