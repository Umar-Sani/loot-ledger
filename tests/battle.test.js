import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { combatLogs, defeatedSpawns, goldOf, ledgerMismatches, query, startApp } from './helpers.js';

let app;
let battles;
before(async () => {
  app = await startApp();
  battles = await import('../server/services/battles.js');
});
after(() => app.stop());

const start = async (send, monsterId = 'goblin') => {
  const spawnId = { goblin: 'meadow_goblin_1', dragon: 'peak_dragon_1' }[monsterId];
  return (await send('POST', '/battles', { spawnId })).body;
};
const change = (battle, fields) => combatLogs.updateOne({ _id: new ObjectId(battle._id) }, { $set: fields });
const resultsOf = async (id) => (await query('SELECT * FROM battle_results WHERE user_id = $1', [id])).rows;

test('a win pays the gold, XP and loot exactly once, even when repeated', async () => {
  const send = await app.player('winner');
  const battle = await start(send);
  await change(battle, { monsterHp: 1 });
  const { body } = await send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 });
  assert.equal(body.status, 'won');
  assert.equal(body.settled, true);

  const expected = 100 + body.reward.gold;
  const items = 3 + body.reward.loot.length;
  assert.equal(await goldOf(send.id), expected);

  const saved = await combatLogs.findOne({ _id: new ObjectId(battle._id) });
  await Promise.all([1, 2, 3].map(() => battles.settleBattle(saved)));
  assert.equal(await goldOf(send.id), expected);
  assert.equal((await send('GET', '/inventory')).body.length, items);
  const me = (await send('GET', '/me')).body;
  assert.deepEqual([me.wins, me.xp], [1, 30]);
  assert.equal((await resultsOf(send.id)).length, 1);
});

test('a payout interrupted by a crash is finished later', async () => {
  const send = await app.player('crashed');
  const battle = await start(send);
  // The state a crash would leave: won in MongoDB, unknown to PostgreSQL.
  await change(battle, { status: 'won', monsterHp: 0, finishedAt: new Date(), reward: { gold: 15, xp: 150, loot: ['iron_sword'] } });
  assert.equal(await goldOf(send.id), 100);
  assert.equal(await battles.settlePending(), 1);
  assert.equal(await goldOf(send.id), 115);
  const me = (await send('GET', '/me')).body;
  assert.deepEqual([me.level, me.xp, me.max_hp, me.attack, me.defense], [2, 50, 110, 12, 6]);
  assert.equal(await battles.settlePending(), 0);
});

test('the same turn sent five times at once is played once', async () => {
  const send = await app.player('clicker');
  const battle = await start(send);
  const replies = await Promise.all(Array.from({ length: 5 }, () =>
    send('POST', `/battles/${battle._id}/turn`, { action: 'defend', turnNo: 0 })));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409, 409, 409, 409]);
  const saved = await combatLogs.findOne({ _id: new ObjectId(battle._id) });
  assert.equal(saved.turns.length, 1);
});

test('a potion heals once, and comes back if the turn fails', async () => {
  const send = await app.player('healer');
  const battle = await start(send);
  await change(battle, { playerHp: 50 });
  const potions = (await send('GET', '/inventory')).body.filter((item) => item.template.type === 'potion');
  const turn = (itemId, turnNo) => send('POST', `/battles/${battle._id}/turn`, { action: 'potion', turnNo, itemId });

  // Two different potions for the same turn: only one may be used up.
  const replies = await Promise.all(potions.map((item) => turn(item.id, 0)));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
  const left = (await send('GET', '/inventory')).body.filter((item) => item.template.type === 'potion');
  assert.equal(left.length, 1);
  assert.equal(replies.find((reply) => reply.status === 200).body.turns[0].healed, 40);
});

test('losing costs nothing and is counted', async () => {
  const send = await app.player('loser');
  const battle = await start(send, 'dragon');
  await change(battle, { playerHp: 1 });
  const { body } = await send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 });
  assert.equal(body.status, 'lost');
  assert.equal(await goldOf(send.id), 100);
  assert.equal((await send('GET', '/me')).body.losses, 1);
});

test('only one battle at a time, and only your own', async () => {
  const send = await app.player('busy');
  const other = await app.player('intruder');
  const battle = await start(send);
  assert.equal((await send('POST', '/battles', { spawnId: 'meadow_wolf_1' })).status, 409);
  assert.equal((await other('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 })).status, 404);
  assert.equal((await send('POST', '/battles', { spawnId: { $ne: null } })).status, 400);
  assert.equal((await send('POST', `/battles/${battle._id}/turn`, { action: 'cheat', turnNo: 0 })).status, 400);
  assert.equal((await send('GET', '/battles/active')).body._id, battle._id);
});

test('a defeated monster stays away until its time is up, for that player only', async () => {
  const send = await app.player('hunter');
  const other = await app.player('bystander');
  const battle = await start(send);
  await change(battle, { monsterHp: 1 });
  await send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 });

  const goblin = async (as) => (await as('GET', '/world')).body.spawns.find((spawn) => spawn._id === 'meadow_goblin_1');
  const { returnsInMs } = await goblin(send);
  assert.ok(returnsInMs > 40_000 && returnsInMs <= 45_000, String(returnsInMs));
  assert.equal((await goblin(other)).returnsInMs, 0);
  assert.equal((await send('POST', '/battles', { spawnId: 'meadow_goblin_1' })).status, 409);

  // Time passes, but MongoDB has not cleaned up yet: the monster must be back anyway.
  await defeatedSpawns.updateOne({ userId: send.id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await goblin(send)).returnsInMs, 0);
  assert.equal((await send('POST', '/battles', { spawnId: 'meadow_goblin_1' })).status, 201);
});

test('losing leaves the monster where it is', async () => {
  const send = await app.player('retry');
  const battle = await start(send, 'dragon');
  await change(battle, { playerHp: 1 });
  await send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 });
  assert.equal(await defeatedSpawns.countDocuments({ userId: send.id }), 0);
});

test('every wallet still matches its ledger', async () => {
  assert.deepEqual(await ledgerMismatches(), []);
});
