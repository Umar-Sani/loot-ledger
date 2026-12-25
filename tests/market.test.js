import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { addItem, addListing, goldOf, ledgerMismatches, query, startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

const giveGold = (id, gold) => query('UPDATE wallets SET gold = $1 WHERE user_id = $2', [gold, id]);
const ownerOf = async (itemId) =>
  (await query('SELECT owner_id FROM item_instances WHERE id = $1', [itemId])).rows[0].owner_id;

test('20 buyers want one sword: exactly one gets it', async () => {
  const seller = await app.player('smith');
  const buyers = await Promise.all(Array.from({ length: 20 }, (_, i) => app.player(`buyer_${i}`)));
  const { itemId, listingId } = await addListing(seller.id, 60);

  const replies = await Promise.all(buyers.map((buyer) => buyer('POST', `/listings/${listingId}/buy`)));

  assert.equal(replies.filter((reply) => reply.status === 200).length, 1);
  assert.equal(replies.filter((reply) => reply.status === 409).length, 19);
  const winner = buyers[replies.findIndex((reply) => reply.status === 200)];
  assert.equal(await ownerOf(itemId), winner.id);
  assert.equal(await goldOf(seller.id), 160);
  const balances = await Promise.all(buyers.map((buyer) => goldOf(buyer.id)));
  assert.equal(balances.filter((gold) => gold === 100).length, 19);
  assert.equal(await goldOf(winner.id), 40);
});

test('two players buying from each other repeatedly never deadlock', async () => {
  const [a, b] = await Promise.all([app.player('alice'), app.player('bob')]);
  await giveGold(a.id, 1000);
  await giveGold(b.id, 1000);
  for (let round = 0; round < 15; round += 1) {
    const [fromA, fromB] = [await addListing(a.id, 10), await addListing(b.id, 10)];
    const replies = await Promise.all([
      a('POST', `/listings/${fromB.listingId}/buy`), b('POST', `/listings/${fromA.listingId}/buy`)]);
    assert.deepEqual(replies.map((reply) => reply.status), [200, 200]);
  }
  assert.equal(await goldOf(a.id), 1000);
});

test('one player cannot spend the same gold twice', async () => {
  const seller = await app.player('vendor');
  const buyer = await app.player('spender');
  const offers = await Promise.all([1, 2, 3].map(() => addListing(seller.id, 60)));
  const replies = await Promise.all(offers.map((offer) => buyer('POST', `/listings/${offer.listingId}/buy`)));
  assert.equal(replies.filter((reply) => reply.status === 200).length, 1);
  assert.equal(await goldOf(buyer.id), 40);
});

test('buying and cancelling at the same moment: only one works', async () => {
  const seller = await app.player('unsure');
  const buyer = await app.player('eager');
  for (let round = 0; round < 10; round += 1) {
    await giveGold(buyer.id, 100);
    const { itemId, listingId } = await addListing(seller.id, 10);
    const [bought, cancelled] = await Promise.all([
      buyer('POST', `/listings/${listingId}/buy`), seller('DELETE', `/listings/${listingId}`)]);
    assert.deepEqual([bought.status, cancelled.status].sort(), [200, 409]);
    assert.equal(await ownerOf(itemId), bought.status === 200 ? buyer.id : seller.id);
  }
});

test('an item cannot be listed twice, or equipped while listed', async () => {
  const send = await app.player('trader');
  const other = await app.player('thief');
  const item = await addItem(send.id, 'iron_sword');
  assert.equal((await other('POST', '/listings', { itemId: item, price: 5 })).status, 404);
  const replies = await Promise.all([1, 2, 3].map(() => send('POST', '/listings', { itemId: item, price: 5 })));
  assert.deepEqual(replies.map((reply) => reply.status).sort(), [201, 409, 409]);
  assert.equal((await send('POST', `/items/${item}/equip`)).status, 409);

  const { listingId } = replies.find((reply) => reply.status === 201).body;
  assert.equal((await other('DELETE', `/listings/${listingId}`)).status, 409);
  assert.equal((await send('DELETE', `/listings/${listingId}`)).status, 200);
  assert.equal((await send('POST', `/items/${item}/equip`)).status, 200);
  assert.equal((await send('POST', '/listings', { itemId: item, price: 5 })).status, 409);
});

test('listing and equipping at the same moment: only one works', async () => {
  const send = await app.player('juggler');
  for (let round = 0; round < 10; round += 1) {
    const item = await addItem(send.id, 'iron_sword');
    const replies = await Promise.all([
      send('POST', '/listings', { itemId: item, price: 5 }), send('POST', `/items/${item}/equip`)]);
    assert.equal(replies.filter((reply) => reply.status < 300).length, 1);
  }
});

test('strange prices are refused', async () => {
  const send = await app.player('joker');
  const item = await addItem(send.id);
  for (const price of [0, -5, 1.5, '10', null, 1_000_001]) {
    assert.equal((await send('POST', '/listings', { itemId: item, price })).status, 400);
  }
});

test('listings and trades show item details from MongoDB', async () => {
  const seller = await app.player('shop');
  const buyer = await app.player('shopper');
  const { listingId } = await addListing(seller.id, 25, 'chainmail');
  const listing = (await buyer('GET', '/listings')).body.find((row) => row.listing_id === listingId);
  assert.deepEqual([listing.template.name, listing.seller_name], ['Chainmail', 'shop']);
  await buyer('POST', `/listings/${listingId}/buy`);
  const trade = (await buyer('GET', '/trades')).body[0];
  assert.deepEqual([trade.side, trade.template.name, trade.other_player], ['Bought', 'Chainmail', 'shop']);
  assert.equal((await seller('GET', '/trades')).body[0].side, 'Sold');
});

test('every wallet still matches its ledger', async () => {
  assert.deepEqual(await ledgerMismatches(), []);
});
