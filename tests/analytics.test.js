import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { addListing, combatLogs, query, startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('equal players share a rank, and the next rank is skipped', async () => {
  const players = [];
  for (const name of ['first', 'second', 'third']) players.push(await app.player(name));
  await query('UPDATE characters SET level = 5 WHERE user_id = ANY($1)', [[players[0].id, players[1].id]]);
  const { body } = await players[0]('GET', '/leaderboard');
  assert.deepEqual(body.map((row) => Number(row.rank)), [1, 1, 3]);
});

test('prices and moving average are calculated from trades', async () => {
  const [seller, buyer] = [await app.player('merchant'), await app.player('customer')];
  await query('UPDATE wallets SET gold = 1000 WHERE user_id = $1', [buyer.id]);
  for (const price of [10, 20, 30, 40, 50, 60]) {
    const { listingId } = await addListing(seller.id, price);
    assert.equal((await buyer('POST', `/listings/${listingId}/buy`)).status, 200);
  }
  const { body } = await buyer('GET', '/analytics');
  assert.equal(body.prices[0].average_price, 35);
  assert.deepEqual([body.prices[0].lowest_price, body.prices[0].highest_price], [10, 60]);
  assert.equal(body.sales[0].moving_average, 40); // 20 to 60 only: the first sale has dropped out
});

test('battle reports count wins, defeats and moves', async () => {
  const send = await app.player('reporter');
  const log = (status, actions) => ({
    userId: send.id, monsterId: 'orc', status, playerHp: 0, enemies: [{ monsterId: 'orc', hp: 0 }], turnNo: actions.length, settled: true,
    startedAt: new Date(), turns: actions.map((action, i) => ({ n: i + 1, action, dealt: action === 'attack' ? 10 : 0, taken: 0 })),
  });
  await combatLogs.insertMany([log('won', ['attack', 'attack']), log('lost', ['attack', 'skill', 'attack', 'skill'])]);
  const { body } = await send('GET', '/analytics');
  assert.deepEqual(body.monsters, [
    { _id: 'orc', battles: 2, name: 'Orc Warlord', playersDefeated: 1, winRate: 50, averageTurns: 3 }]);
  assert.deepEqual(body.actions, [
    { _id: 'attack', used: 4, averageDamage: 10 }, { _id: 'skill', used: 2, averageDamage: 0 }]);
});
