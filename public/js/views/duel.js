import { api } from '../api.js';
import { actionButton, el, table } from '../ui.js';

export async function duelView({ duelsChanged }) {
  const record = el('p', {});
  const list = el('div', {});
  let drawn;
  async function refresh() {
    const lobby = await api('GET', '/duels');
    const { duel, online, fought, won } = lobby;
    // Drawing the same list again could interrupt a click.
    if (JSON.stringify(lobby) === drawn) return;
    drawn = JSON.stringify(lobby);
    record.textContent = fought ? `You have fought ${fought} ${fought === 1 ? 'duel' : 'duels'} and won ${won}.` : 'You have not fought a duel yet.';
    list.replaceChildren(online.length ? table([
      { label: 'Player', value: (row) => row.name },
      { label: 'Level', number: true, value: (row) => row.level },
      { label: '', value: (row) => (duel ? 'One duel at a time' : actionButton('Challenge', async () => {
        await api('POST', '/duels', { opponentId: row.user_id });
        await duelsChanged();
        await refresh();
      })) },
    ], online) : el('p', { class: 'faded' }, 'Nobody else is playing right now. Log in as another player in a second browser or a private window to try it.'));
  }
  await refresh();
  const timer = setInterval(() => {
    if (!list.isConnected) clearInterval(timer); // the panel was closed
    else refresh().catch(() => {});
  }, 3000);
  return el('section', { class: 'sheet' }, el('h2', {}, 'Duels'),
    el('p', {}, 'Challenge someone who is playing now. You both choose in secret, and then the round plays out. Nothing is at stake.'),
    record, list);
}
