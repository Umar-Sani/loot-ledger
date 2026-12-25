import { api } from '../api.js';
import { bar, el, table } from '../ui.js';

export async function characterView({ playerChanged }) {
  const player = await playerChanged();
  const stats = [
    ['Health', player.max_hp],
    ['Attack', `${player.totalAttack} (${player.attack} + ${player.totalAttack - player.attack} from weapon)`],
    ['Defense', `${player.totalDefense} (${player.defense} + ${player.totalDefense - player.defense} from armor)`],
    ['Weapon', player.weapon?.name ?? 'None'],
    ['Armor', player.armor?.name ?? 'None'],
    ['Skill', player.skill?.name ?? 'None'],
    ['Battles', `${player.wins} won, ${player.losses} lost`],
  ];
  return el('section', { class: 'sheet' },
    el('h2', {}, `${player.name}, level ${player.level}`),
    bar(player.xp, player.xpNeeded, 'Experience', 'xp'),
    el('table', { style: 'margin-top:1rem' }, el('tbody', {},
      stats.map(([label, value]) => el('tr', {}, el('th', { scope: 'row' }, label), el('td', {}, String(value)))))));
}

export async function ledgerView() {
  const ledger = await api('GET', '/ledger');
  return el('section', { class: 'sheet' }, el('h2', {}, 'Gold ledger'), table([
    { label: 'Entry', value: (row) => row.reason },
    { label: 'Change', number: true, value: (row) => el('span', { class: row.delta < 0 ? 'debit' : 'credit' },
      `${row.delta < 0 ? '−' : '+'}${Math.abs(row.delta).toLocaleString()}`) },
    { label: 'Balance', number: true, value: (row) => row.balance_after.toLocaleString() },
  ], ledger));
}
