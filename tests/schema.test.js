import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { addItem, addListing, addUser, closeDatabases, goldOf, itemTemplates, ledgerMismatches,
  monsters, pool, query, resetDatabases } from './helpers.js';

before(resetDatabases);
after(closeDatabases);

test('a purchase moves the gold and the item, and records the trade', async () => {
  const seller = await addUser('seller', 0);
  const buyer = await addUser('buyer', 100);
  const { itemId, listingId } = await addListing(seller, 60);

  await query('SELECT buy_listing($1, $2)', [listingId, buyer]);

  assert.equal(await goldOf(buyer), 40);
  assert.equal(await goldOf(seller), 60);
  const item = (await query('SELECT owner_id FROM item_instances WHERE id = $1', [itemId])).rows[0];
  assert.equal(item.owner_id, buyer);
  const trade = (await query('SELECT * FROM trades WHERE listing_id = $1', [listingId])).rows[0];
  assert.equal(trade.price, 60);
  const ledger = (await query('SELECT delta, reason FROM gold_ledger WHERE user_id = $1 ORDER BY id', [buyer])).rows;
  assert.deepEqual(ledger.at(-1), { delta: -60, reason: `bought item #${itemId}` });
});

test('purchases that break a rule are refused and change nothing', async () => {
  const seller = await addUser('seller2', 0);
  const poor = await addUser('poor', 5);
  const { listingId } = await addListing(seller, 60);

  await assert.rejects(query('SELECT buy_listing($1, $2)', [listingId, poor]), { code: 'LL004' });
  await assert.rejects(query('SELECT buy_listing($1, $2)', [listingId, seller]), { code: 'LL003' });
  await assert.rejects(query('SELECT buy_listing(999999, $1)', [poor]), { code: 'LL001' });
  assert.equal(await goldOf(poor), 5);
  const listing = (await query('SELECT status FROM listings WHERE id = $1', [listingId])).rows[0];
  assert.equal(listing.status, 'active');
});

test('PostgreSQL rejects bad data', async () => {
  const user = await addUser('rules');
  const item = await addItem(user);
  await query("UPDATE item_instances SET equipped_slot = 'weapon' WHERE id = $1", [item]);
  const second = await addItem(user);
  const listed = await addListing(user, 10);

  await assert.rejects(query('UPDATE wallets SET gold = -1 WHERE user_id = $1', [user]), { code: '23514' });
  await assert.rejects(query("UPDATE item_instances SET equipped_slot = 'weapon' WHERE id = $1", [second]), { code: '23505' });
  await assert.rejects(query('INSERT INTO listings (item_id, seller_id, price) VALUES ($1, $2, 5)', [listed.itemId, user]), { code: '23505' });
  await assert.rejects(addUser('RULES'), { code: '23505' });
  await assert.rejects(query('DELETE FROM gold_ledger'), /cannot be changed/);
});

test('MongoDB rejects bad data', async () => {
  await assert.rejects(itemTemplates.insertOne({ _id: 'bad', name: 'Bad', type: 'weapon', rarity: 'common' }), { code: 121 });
  await assert.rejects(itemTemplates.insertOne({ _id: 'bad', name: 'Bad', type: 'hat', rarity: 'common', damage: 1 }), { code: 121 });
});

test('all 31 items and 20 monsters load, and loot points at real items', async () => {
  const ids = new Set((await itemTemplates.find().toArray()).map((item) => item._id));
  const all = await monsters.find().toArray();
  assert.equal(ids.size, 31);
  assert.equal(all.length, 20);
  for (const monster of all) {
    for (const drop of monster.loot) assert.ok(ids.has(drop.templateId), drop.templateId);
    if (monster.firstWin) assert.ok(ids.has(monster.firstWin));
  }
});

test('the analyst role can read trades but not password hashes', async () => {
  const client = await pool.connect();
  try {
    await client.query('SET ROLE analyst');
    await client.query('SELECT count(*) FROM trades');
    await assert.rejects(client.query('SELECT password_hash FROM users'), { code: '42501' });
    await assert.rejects(client.query('DELETE FROM trades'), { code: '42501' });
  } finally {
    await client.query('RESET ROLE');
    client.release();
  }
});

test('every wallet matches its ledger', async () => {
  assert.deepEqual(await ledgerMismatches(), []);
});
