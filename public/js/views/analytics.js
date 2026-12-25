import { api } from '../api.js';
import { el, table } from '../ui.js';

const number = (label, key) => ({ label, number: true, value: (row) => row[key].toLocaleString() });
const itemName = { label: 'Item', value: (row) => row.template.name };
const actionNames = { attack: 'Attack', defend: 'Defend', potion: 'Potion' };

const section = (title, columns, rows, rowClass) => el('section', { class: 'sheet' }, el('h2', {}, title),
  rows.length ? table(columns, rows, rowClass) : el('p', { class: 'faded' }, 'No data yet.'));

export async function analyticsView({ player }) {
  const [leaderboard, data] = await Promise.all([api('GET', '/leaderboard'), api('GET', '/analytics')]);
  return el('div', {},
    section('Leaderboard', [
      number('Rank', 'rank'), { label: 'Character', value: (row) => row.name },
      number('Level', 'level'), number('XP', 'xp'), number('Wins', 'wins'), number('Losses', 'losses'),
    ], leaderboard.map((row) => ({ ...row, rank: Number(row.rank) })),
    (row) => (row.user_id === player.user_id ? 'mine' : '')),
    el('div', { class: 'columns' },
      section('Deadliest monsters', [
        { label: 'Monster', value: (row) => row.name }, number('Battles', 'battles'),
        number('Players defeated', 'playersDefeated'),
        { label: 'Player win rate', number: true, value: (row) => `${row.winRate}%` },
        number('Average turns', 'averageTurns'),
      ], data.monsters),
      section('Moves used in battle', [
        { label: 'Move', value: (row) => actionNames[row._id] }, number('Times used', 'used'),
        number('Average damage', 'averageDamage'),
      ], data.actions),
      section('Item prices', [
        itemName, number('Sold', 'times_sold'), number('Average', 'average_price'),
        number('Lowest', 'lowest_price'), number('Highest', 'highest_price'),
      ], data.prices),
      section('Latest sales', [
        itemName, number('Price', 'price'), number('Average of last 5', 'moving_average'),
      ], data.sales)));
}
