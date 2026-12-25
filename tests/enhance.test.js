import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { addItem, goldOf, ledgerMismatches, query, startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

const setGold = (userId, amount) => query('UPDATE wallets SET gold = $2 WHERE user_id = $1', [userId, amount]);
const find = async (send, id) => (await send('GET', '/inventory')).body.find((item) => item.id === id);

test('enhancing costs gold, improves the item and is written to the history', async () => {
  const send = await app.player('smith');
  const id = await addItem(send.id, 'iron_sword');
  assert.equal((await find(send, id)).enhanceCost, 15);
  assert.deepEqual((await send('POST', `/items/${id}/enhance`, { level: 0 })).body, { level: 1 });
  assert.equal(await goldOf(send.id), 85);
  const item = await find(send, id);
  assert.deepEqual([item.template.name, item.template.damage, item.enhanceCost], ['Iron Sword +1', 9, 30]);
  await send('POST', `/items/${id}/equip`);
  assert.equal((await send('GET', '/me')).body.totalAttack, 19);
  const history = (await query('SELECT new_level, cost FROM item_enhancements WHERE item_id = $1', [id])).rows;
  assert.deepEqual(history, [{ new_level: 1, cost: 15 }]);
  assert.equal((await send('GET', '/ledger')).body[0].reason, `enhanced item #${id} to +1`);
});

test('five clicks at once pay once', async () => {
  const send = await app.player('eager');
  const id = await addItem(send.id, 'iron_sword');
  const replies = await Promise.all(Array.from({ length: 5 }, () => send('POST', `/items/${id}/enhance`, { level: 0 })));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 409, 409, 409, 409]);
  assert.equal(await goldOf(send.id), 85);
});

test('it stops at +5, and refuses potions, poor players, listed items and other people', async () => {
  const send = await app.player('careful');
  const other = await app.player('stranger');
  const id = await addItem(send.id, 'iron_sword');
  assert.equal((await other('POST', `/items/${id}/enhance`, { level: 0 })).status, 404);

  await setGold(send.id, 10);
  assert.equal((await send('POST', `/items/${id}/enhance`, { level: 0 })).status, 409);
  assert.equal((await find(send, id)).enhancement, 0);
  assert.equal(await goldOf(send.id), 10);

  await setGold(send.id, 1000);
  for (let level = 0; level < 5; level += 1) {
    assert.equal((await send('POST', `/items/${id}/enhance`, { level })).status, 200);
  }
  assert.equal(await goldOf(send.id), 1000 - 15 * (1 + 2 + 3 + 4 + 5));
  assert.equal((await find(send, id)).enhanceCost, null);
  assert.equal((await send('POST', `/items/${id}/enhance`, { level: 5 })).status, 400);

  const potion = (await send('GET', '/inventory')).body.find((item) => item.template.type === 'potion');
  assert.equal((await send('POST', `/items/${potion.id}/enhance`, { level: 0 })).status, 400);
  const listed = await addItem(send.id, 'steel_axe');
  await send('POST', '/listings', { itemId: listed, price: 50 });
  assert.equal((await send('POST', `/items/${listed}/enhance`, { level: 0 })).status, 409);
});

test('the market shows enhancements and can filter by weapon range', async () => {
  const send = await app.player('trader');
  for (const template of ['hunting_bow', 'storm_staff', 'iron_sword']) {
    const itemId = await addItem(send.id, template);
    if (template === 'hunting_bow') await send('POST', `/items/${itemId}/enhance`, { level: 0 });
    await send('POST', '/listings', { itemId, price: 50 });
  }
  const { listings } = (await send('GET', '/listings?type=ranged')).body;
  assert.deepEqual(listings.map((listing) => listing.template.name), ['Hunting Bow +1']);
});

test('every wallet still matches its ledger', async () => {
  assert.deepEqual(await ledgerMismatches(), []);
});
