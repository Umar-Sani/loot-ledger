import { api } from '../api.js';
import { actionButton, bar, el, gold } from '../ui.js';

export async function battleView({ player, refresh, open, showGold }) {
  const [monsters, active] = await Promise.all([api('GET', '/monsters'), api('GET', '/battles/active')]);
  const container = el('div');
  const monsterOf = (battle) => monsters.find((monster) => monster._id === battle.monsterId);

  function drawChoices() {
    container.replaceChildren(el('div', { class: 'cards' }, monsters.map((monster) => el('article', { class: 'card' },
      el('div', { class: 'portrait', 'aria-hidden': 'true' }, monster.icon),
      el('h3', {}, monster.name),
      el('div', { class: 'small' }, `Level ${monster.level}: ${monster.hp} HP, ${monster.attack} attack, ${monster.defense} defense`),
      el('div', { class: 'small faded' }, `Pays ${monster.rewards.goldMin} to ${monster.rewards.goldMax} gold and ${monster.rewards.xp} XP`),
      monster.level > player.level + 2 && el('div', { class: 'small debit' }, 'Very dangerous at your level'),
      el('div', { class: 'actions' }, actionButton('Fight', async () => {
        await drawBattle(await api('POST', '/battles', { monsterId: monster._id }));
      }))))));
  }

  async function drawBattle(battle) {
    const monster = monsterOf(battle);
    const finished = battle.status !== 'active';
    const potions = finished ? [] : (await api('GET', '/inventory'))
      .filter((item) => item.template.type === 'potion' && !item.listing_id);

    const play = (action, itemId) => actionButtonFor(action, async () => {
      let next;
      try {
        next = await api('POST', `/battles/${battle._id}/turn`, { action, turnNo: battle.turnNo, itemId: itemId?.() });
      } catch (error) {
        if (error.status === 409) await refresh(); // played in another tab: show the real state
        throw error;
      }
      await drawBattle(next);
      if (next.status === 'won') showGold((await api('GET', '/me')).gold);
    });

    const choice = el('select', { 'aria-label': 'Potion', style: 'width:auto' },
      potions.map((item) => el('option', { value: item.id }, `${item.template.name} (+${item.template.heals} HP)`)));

    container.replaceChildren(
      el('section', { class: 'sheet' },
        el('div', { class: 'arena' },
          el('div', {}, el('div', { class: 'portrait', 'aria-hidden': 'true' }, '🧝'),
            el('h2', {}, player.name), bar(battle.playerHp, battle.playerMaxHp, 'Health')),
          el('div', {}, el('div', { class: 'portrait', 'aria-hidden': 'true' }, monster.icon),
            el('h2', {}, monster.name), bar(battle.monsterHp, battle.monsterMaxHp, 'Health', 'enemy'))),
        finished ? result(battle, monster) : el('div', { class: 'actions' },
          play('attack'), play('defend'),
          potions.length > 0 && [choice, play('potion', () => Number(choice.value))])),
      el('section', { class: 'sheet' },
        el('h2', {}, 'Battle log'),
        battle.turns.length === 0 ? el('p', { class: 'faded' }, 'Choose your first move.')
          : el('ol', { class: 'log' }, [...battle.turns].reverse().map((turn) => el('li', {}, sentence(turn, monster))))));
  }

  function result(battle, monster) {
    const again = el('div', { class: 'actions' },
      actionButton('Choose a monster', refresh), actionButton('View inventory', () => open('Inventory'), { class: 'quiet' }));
    if (battle.status === 'lost') {
      return el('div', {}, el('h2', {}, `${monster.name} defeated you`),
        el('p', {}, 'You lost nothing. Try better gear, more potions, or an easier monster.'), again);
    }
    const { reward } = battle;
    return el('div', {}, el('h2', {}, `You defeated the ${monster.name}`),
      el('p', {}, `You earned ${gold(reward.gold)} and ${reward.xp} XP`
        + (reward.loot.length ? `, and found: ${reward.loot.map((id) => id.replaceAll('_', ' ')).join(', ')}.` : '.')),
      battle.levelsGained > 0 && el('p', { class: 'credit' }, 'You gained a level!'),
      !battle.settled && el('p', { class: 'debit' }, 'Your reward is saved and will arrive within a minute.'),
      again);
  }

  if (active) await drawBattle(active);
  else drawChoices();
  return container;
}

const labels = { attack: 'Attack', defend: 'Defend', potion: 'Use potion' };
const actionButtonFor = (action, run) =>
  actionButton(labels[action], run, action === 'attack' ? {} : { class: 'quiet' });

function sentence(turn, monster) {
  const mine = {
    attack: `You dealt ${turn.dealt} damage${turn.critical ? ' with a critical hit' : ''}.`,
    defend: 'You raised your guard.',
    potion: `You used ${turn.potion} and recovered ${turn.healed} HP.`,
  }[turn.action];
  if (!turn.taken) return mine;
  return `${mine} ${monster.name} ${turn.ability ? `used ${turn.ability}` : 'struck back'} for ${turn.taken} damage.`;
}
