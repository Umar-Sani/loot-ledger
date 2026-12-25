import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { ObjectId } from 'mongodb';
import { addItem, duels, goldOf, ledgerMismatches, query, startApp } from './helpers.js';
import { resolveDuel } from '../server/game/combat.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

// Two players who are online, and an accepted duel between them.
async function pair(name) {
  const [a, b] = [await app.player(`${name}_a`), await app.player(`${name}_b`)];
  await Promise.all([a('GET', '/duels'), b('GET', '/duels')]);
  return [a, b];
}
async function startDuel(name) {
  const [a, b] = await pair(name);
  const { body } = await a('POST', '/duels', { opponentId: b.id });
  const { status } = await b('POST', `/duels/${body._id}/accept`);
  assert.equal(status, 200);
  return { a, b, id: body._id, turn: (who, turnNo, extra = {}) => who('POST', `/duels/${body._id}/turn`, { action: 'attack', turnNo, ...extra }) };
}
const change = (id, fields) => duels.updateOne({ _id: new ObjectId(id) }, { $set: fields });

const middle = () => 0.5;
const fighter = { hp: 100, maxHp: 100, attack: 20, defense: 10, weapon: null, skill: { _id: 's', name: 'S', power: 2, cooldown: 3 }, skillWait: 0, blockWait: 0 };

test('both fighters act at the same time, and a block stops the hit', () => {
  const play = (choices, fighters = [fighter, fighter]) => resolveDuel({ fighters, choices, turns: [], turnNo: 0 }, middle);
  const open = play([{ action: 'attack' }, { action: 'skill' }]);
  assert.deepEqual([open.turn.hp, open.winner], [[80, 90], undefined]);
  assert.deepEqual([open.fighters[1].skillWait, open.fighters[0].skillWait], [3, 0]);
  const blocked = play([{ action: 'attack', block: true }, { action: 'skill' }]);
  assert.deepEqual([blocked.turn.hp, blocked.turn.blows[1].blocked, blocked.fighters[0].blockWait], [[100, 90], true, 3]);

  const weak = { ...fighter, hp: 5 };
  assert.equal(play([{ action: 'attack' }, { action: 'attack' }], [weak, fighter]).winner, 1);
  assert.equal(play([{ action: 'attack' }, { action: 'attack' }], [weak, weak]).winner, null); // a draw
});

test('a duel from challenge to victory, without touching any gold', async () => {
  const { a, b, id, turn } = await startDuel('full');
  await change(id, { 'fighters.1.hp': 1 });
  assert.equal((await turn(a, 0)).body.turnNo, 0); // waits for the other player
  const { body } = await turn(b, 0);
  assert.deepEqual([body.status, body.winner, body.turns.length], ['finished', a.id, 1]);
  assert.equal((await a('GET', `/duels/${id}`)).body.status, 'finished');
  const lobby = (await a('GET', '/duels')).body;
  assert.deepEqual([lobby.duel, lobby.fought, lobby.won], [null, 1, 1]);
  assert.deepEqual([await goldOf(a.id), await goldOf(b.id)], [100, 100]);
  assert.deepEqual(await ledgerMismatches(), []);
  assert.equal((await query('SELECT 1 FROM battle_results WHERE user_id = ANY($1)', [[a.id, b.id]])).rowCount, 0);
});

test('choices stay secret until both players have chosen', async () => {
  const { a, b, id, turn } = await startDuel('secret');
  await turn(a, 0, { block: true });
  const { body } = await b('GET', `/duels/${id}`);
  assert.deepEqual([body.opponentChosen, body.chosen], [true, false]);
  assert.doesNotMatch(JSON.stringify(body), /"block"|"choices"/);
  assert.equal(body.fighters[0].blockWait, undefined);
  assert.equal(body.fighters[1].blockWait, 0);
});

test('two choices at the same moment play exactly one round, and nobody chooses twice', async () => {
  const { a, b, id, turn } = await startDuel('moment');
  for (let round = 0; round < 4; round += 1) {
    await change(id, { 'fighters.0.hp': 100, 'fighters.1.hp': 100 });
    const replies = await Promise.all([turn(a, round), turn(b, round), turn(a, round), turn(b, round)]);
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 200, 409, 409]);
    const { body } = await a('GET', `/duels/${id}`);
    assert.deepEqual([body.turnNo, body.turns.length], [round + 1, round + 1]);
  }
});

test('block and skills recharge, and only real skills can be used', async () => {
  const { a, b, turn } = await startDuel('recharge');
  assert.equal((await turn(a, 0, { action: 'skill' })).status, 400);
  await turn(a, 0, { block: true });
  const { body } = await turn(b, 0);
  assert.equal(body.turns[0].blows[1].blocked, true);
  assert.equal((await turn(a, 1, { block: true })).status, 409);
  assert.equal((await turn(a, 1)).status, 200);
  assert.equal((await turn(b, 1, { action: 'potion' })).status, 400);
});

test('stats are copied when the duel starts, so new gear changes nothing', async () => {
  const { a, id } = await startDuel('gear');
  const before = (await duels.findOne({ _id: new ObjectId(id) })).fighters[0];
  await a('POST', `/items/${await addItem(a.id, 'dragon_blade')}/equip`);
  assert.deepEqual((await duels.findOne({ _id: new ObjectId(id) })).fighters[0], before);
});

test('each player has one open duel at a time, also when challenged twice at once', async () => {
  const [a, b] = await pair('open');
  const c = await app.player('open_c');
  await c('GET', '/duels');
  const replies = await Promise.all([a('POST', '/duels', { opponentId: b.id }), c('POST', '/duels', { opponentId: b.id })]);
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [201, 409]);
  assert.equal((await a('POST', '/duels', { opponentId: a.id })).status, 400);
  assert.equal((await a('POST', '/duels', { opponentId: 999999 })).status, 409);
});

test('only the invited player can accept, and strangers see nothing', async () => {
  const [a, b] = await pair('guest');
  const stranger = await app.player('stranger');
  const { body } = await a('POST', '/duels', { opponentId: b.id });
  assert.equal((await a('POST', `/duels/${body._id}/accept`)).status, 404);
  assert.equal((await stranger('POST', `/duels/${body._id}/accept`)).status, 404);
  assert.equal((await stranger('GET', `/duels/${body._id}`)).status, 404);
  assert.equal((await b('GET', '/duels')).body.duel.status, 'invited');
  await b('DELETE', `/duels/${body._id}`); // declined
  assert.equal((await a('GET', '/duels')).body.duel, null);
});

test('leaving loses the duel, and so does taking too long', async () => {
  const left = await startDuel('leaver');
  await left.a('DELETE', `/duels/${left.id}`);
  const first = (await left.b('GET', `/duels/${left.id}`)).body;
  assert.deepEqual([first.winner, first.endedBy], [left.b.id, 'left']);

  const slow = await startDuel('slow');
  await slow.turn(slow.a, 0);
  await change(slow.id, { roundStartedAt: new Date(Date.now() - 61_000) });
  const second = (await slow.a('GET', `/duels/${slow.id}`)).body;
  assert.deepEqual([second.winner, second.endedBy], [slow.a.id, 'time']);
});
