import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { addItem, combatLogs, defeatedSpawns, goldOf, ledgerMismatches, monsters, query, startApp } from './helpers.js';

let app;
let battles;
before(async () => {
  app = await startApp();
  battles = await import('../server/services/battles.js');
  // Without luck in the way: attacks on goblins always land.
  await monsters.updateOne({ _id: 'goblin' }, { $set: { 'tricks.dodge': 0 } });
});
after(() => app.stop());

const start = async (send, monsterId = 'goblin') => {
  const spawnId = { goblin: 'meadow_goblin_1', dragon: 'peak_dragon_1',
    query_lich: 'archive_query_lich_1' }[monsterId];
  return (await send('POST', '/battles', { spawnId })).body;
};
const change = (battle, fields) => combatLogs.updateOne({ _id: new ObjectId(battle._id) }, { $set: fields });
const resultsOf = async (id) => (await query('SELECT * FROM battle_results WHERE user_id = $1', [id])).rows;

test('a win pays the gold, XP and loot exactly once, even when repeated', async () => {
  const send = await app.player('winner');
  const battle = await start(send);
  await change(battle, { 'enemies.0.hp': 1 });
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
  await change(battle, { status: 'won', 'enemies.0.hp': 0, finishedAt: new Date(), reward: { gold: 15, xp: 150, loot: ['iron_sword'] } });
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
    send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 })));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409, 409, 409, 409]);
  const saved = await combatLogs.findOne({ _id: new ObjectId(battle._id) });
  assert.equal(saved.turns.length, 1);
});

test('a potion heals once, and comes back if the turn fails', async () => {
  const send = await app.player('healer');
  const battle = await start(send);
  await change(battle, { playerHp: 50 });
  const potions = (await send('GET', '/inventory')).body.filter((item) => item.template.type === 'potion');
  const turn = (itemId, turnNo) => send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo, itemId });

  // Two different potions for the same turn: only one may be used up.
  const replies = await Promise.all(potions.map((item) => turn(item.id, 0)));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409]);
  const left = (await send('GET', '/inventory')).body.filter((item) => item.template.type === 'potion');
  assert.equal(left.length, 1);
  assert.equal(replies.find((reply) => reply.status === 200).body.turns[0].potion.healed, 40);

  // The other one is the same kind, so it has to wait, and is not used up.
  await change(battle, { playerHp: 50, 'enemies.0.hp': 40 });
  assert.equal((await turn(left[0].id, 1)).status, 409);
  assert.equal((await send('GET', '/inventory')).body.filter((item) => item.template.type === 'potion').length, 1);

  // A different kind is ready at once.
  const bread = await turn(await addItem(send.id, 'stale_bread'), 1);
  assert.deepEqual([bread.status, bread.body.turns[1].potion.healed], [200, 15]);
  assert.deepEqual(bread.body.potionWaits, { health_potion: 2, stale_bread: 3 });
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
  await change(battle, { 'enemies.0.hp': 1 });
  await send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 });

  const goblin = async (as) => (await as('GET', '/world')).body.spawns.find((spawn) => spawn._id === 'meadow_goblin_1');
  const { returnsInMs } = await goblin(send);
  assert.ok(returnsInMs > 45_000 && returnsInMs <= 50_000, String(returnsInMs));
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

test('every boss query runs for real, read-only, and returns a usable result', async () => {
  const send = await app.player('scholar');
  const battle = await start(send, 'query_lich');
  const { bossQueries, runBossQuery } = await import('../server/services/boss-queries.js');
  const saved = await combatLogs.findOne({ _id: new ObjectId(battle._id) });
  for (const id of Object.keys(bossQueries)) {
    const result = await runBossQuery(id, saved);
    assert.ok(result.text && result.answer && result.reason && result.milliseconds >= 0, id);
    if (id === 'rollback') assert.equal(result.restoreTo, saved.enemies[0].hp);
    else assert.ok(result.multiplier >= 0.8 && result.multiplier <= 1.6, `${id} ${result.multiplier}`);
  }
  // Three starting items, and a wooden sword in hand: 2 rows from the cross join.
  assert.equal((await runBossQuery('count_items', saved)).answer, '3 items');
  assert.equal((await runBossQuery('cross_join', saved)).hits, 2);
  assert.equal((await runBossQuery('your_weapon', saved)).weapon, 'wooden_sword');
});

test('the boss runs a query during a turn, and rolls back when weak', async () => {
  const send = await app.player('challenger');
  const battle = await start(send, 'query_lich');
  const turn = (turnNo) => send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo });
  // It decides at random, so play until it has used a query.
  let state = battle;
  let used;
  while (!used && state.turnNo < 40) {
    await change(battle, { playerHp: 900, playerMaxHp: 900 });
    state = (await turn(state.turnNo)).body;
    used = state.turns.at(-1).moves[0].query;
  }
  assert.ok(used.answer && used.text);
  assert.equal(state.turns.at(-1).moves[0].ability, used.name);

  const before = state.enemies[0].hp;
  await change(battle, { 'enemies.0.hp': 50, playerHp: 900 });
  const { body } = await turn(state.turnNo);
  assert.equal(body.turns.at(-1).moves[0].query.id, 'rollback');
  assert.ok(body.enemies[0].hp >= before); // its best health of the last 4 turns
  assert.equal(body.enemies[0].rolledBack, true);
});

test('blocking works with an attack, and then needs to recharge', async () => {
  const send = await app.player('blocker');
  const battle = await start(send);
  await change(battle, { 'enemies.0.hp': 40 });
  const turn = (turnNo) => send('POST', `/battles/${battle._id}/turn`, { action: 'attack', block: true, turnNo });
  const { body } = await turn(0);
  assert.deepEqual([body.playerHp, body.blockWait, body.turns[0].moves[0].blocked], [100, 3, true]);
  assert.equal((await turn(1)).status, 409);
  assert.equal((await send('POST', `/battles/${battle._id}/turn`, { action: 'attack', block: 'yes', turnNo: 1 })).status, 400);
});

test('the enemy plan is not in what the browser receives', async () => {
  const send = await app.player('spy');
  const battle = await start(send, 'query_lich');
  assert.deepEqual(Object.keys(battle.enemies[0]).sort(), ['blockWait', 'hp', 'maxHp', 'monsterId', 'potions', 'rolledBack']);
  assert.equal(battle.intent, undefined);
});

test('a horde has to be beaten one by one, and pays once', async () => {
  const send = await app.player('outnumbered');
  const { _id } = await battles.startBattle(send.id, ['goblin', 'goblin', 'wolf']);
  const battle = { _id: _id.toString() };
  await change(battle, { 'enemies.0.hp': 1, 'enemies.1.hp': 1, 'enemies.2.hp': 1, playerHp: 100 });
  let state = (await send('GET', '/battles/active')).body;
  assert.equal(state.enemies.length, 3);
  const turn = (target) => send('POST', `/battles/${battle._id}/turn`, { action: 'attack', target, turnNo: state.turnNo });
  assert.equal((await turn(3)).status, 400);
  while (state.status === 'active') {
    await change(battle, { playerHp: 100 });
    const target = state.enemies.findLastIndex((enemy) => enemy.hp > 0);
    state = (await turn(target)).body; // a goblin or wolf may dodge
    if (state.enemies[target].hp === 0 && state.status === 'active') assert.equal((await turn(target)).status, 400);
  }
  assert.equal(state.status, 'won');
  assert.equal(await goldOf(send.id), 100 + state.reward.gold);
  assert.equal(state.reward.xp, 62); // 55% of 30, 30 and 50, each rounded
});

test('skills need to be equipped and ready', async () => {
  const send = await app.player('skilled');
  const itemId = await addItem(send.id, 'power_strike');
  const battle = await start(send);
  const turn = (turnNo) => send('POST', `/battles/${battle._id}/turn`, { action: 'skill', turnNo });
  assert.equal((await turn(0)).status, 400);
  assert.equal((await send('POST', `/items/${itemId}/equip`)).status, 200);
  await change(battle, { 'enemies.0.hp': 40, playerHp: 100 });
  const used = await turn(0);
  assert.equal(used.body.turns[0].skill, 'power_strike');
  if (used.body.status === 'active') assert.equal((await turn(1)).status, 409);
});

test('the first win over a boss always gives its skill', async () => {
  const send = await app.player('slayer');
  const battle = await start(send, 'dragon');
  await change(battle, { 'enemies.0.hp': 1 });
  const { body } = await send('POST', `/battles/${battle._id}/turn`, { action: 'attack', turnNo: 0 });
  assert.ok(body.reward.loot.includes('dragon_breath'));
  assert.ok(body.lootItems.some((item) => item.name === 'Dragon Breath'));
});

test('every wallet still matches its ledger', async () => {
  assert.deepEqual(await ledgerMismatches(), []);
});
