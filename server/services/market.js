// The marketplace. PostgreSQL holds the listings and trades; MongoDB describes the items.
import { itemTemplates } from '../db/mongo.js';
import { query, transaction } from '../db/postgres.js';
import { GameError } from '../errors.js';
import { lockUsableItem } from './inventory.js';
import { withTemplates } from './templates.js';

const MAX_PRICE = 1_000_000;

// item_price_stats is stored, so it is refreshed when it is over a minute old.
let refreshedAt = 0;
export async function refreshPriceStats() {
  if (Date.now() - refreshedAt < 60_000) return;
  refreshedAt = Date.now();
  try {
    await query('REFRESH MATERIALIZED VIEW CONCURRENTLY item_price_stats');
  } catch (error) {
    refreshedAt = 0;
    throw error;
  }
}

const PAGE_SIZE = 12;
const SORTS = {
  newest: 'l.created_at DESC, l.id DESC',
  cheapest: 'l.price, l.id',
  priciest: 'l.price DESC, l.id DESC',
};

// Searches the market. Names, types and rarities are in MongoDB while prices and
// sellers are in PostgreSQL, so this first asks MongoDB which items match and
// then asks PostgreSQL for listings of those items.
export async function searchListings(userId, filters = {}) {
  const { search = '', type = '', rarity = '', sort = 'newest', mine = '' } = filters;
  const page = Number(filters.page ?? 1);
  if (![search, type, rarity, sort, mine].every((value) => typeof value === 'string') || search.length > 50
    || !Object.hasOwn(SORTS, sort) || !Number.isInteger(page) || page < 1 || page > 100_000) {
    throw new GameError(400, 'Invalid search');
  }
  const wanted = {};
  if (search.trim()) wanted.name = { $regex: escapeRegex(search.trim()), $options: 'i' };
  // Weapons can also be searched by how they fight: melee, ranged or magic.
  if (['melee', 'ranged', 'magic'].includes(type)) wanted.range = type;
  else if (type) wanted.type = type;
  if (rarity) wanted.rarity = rarity;
  // null means "any item", so PostgreSQL can skip that check.
  const templateIds = Object.keys(wanted).length
    ? (await itemTemplates.find(wanted, { projection: { _id: 1 } }).toArray()).map((item) => item._id)
    : null;

  await refreshPriceStats();
  const conditions = `l.status = 'active'
    AND ($1::text[] IS NULL OR i.template_id = ANY($1))
    AND ($2::int IS NULL OR l.seller_id = $2)`;
  const values = [templateIds, mine === '1' ? userId : null];
  const [{ rows }, count] = await Promise.all([
    // SORTS is a fixed list, so no text from the player ever enters the SQL.
    query(
      `SELECT l.id AS listing_id, l.item_id, i.template_id, i.enhancement, l.price, l.seller_id,
              u.username AS seller_name, l.created_at, s.average_price, s.times_sold
       FROM listings l
       JOIN item_instances i ON i.id = l.item_id
       JOIN users u ON u.id = l.seller_id
       LEFT JOIN item_price_stats s ON s.template_id = i.template_id
       WHERE ${conditions}
       ORDER BY ${SORTS[sort]} LIMIT ${PAGE_SIZE} OFFSET $3`,
      [...values, (page - 1) * PAGE_SIZE]),
    query(
      `SELECT count(*)::int AS total FROM listings l JOIN item_instances i ON i.id = l.item_id
       WHERE ${conditions}`, values),
  ]);
  const { total } = count.rows[0];
  return { listings: await withTemplates(rows), total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

// Makes characters such as "." and "*" mean themselves in a search.
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function createListing(userId, { itemId, price }) {
  if (!Number.isInteger(itemId) || itemId < 1 || itemId > 2147483647) throw new GameError(400, 'Choose an item');
  if (!Number.isInteger(price) || price < 1 || price > MAX_PRICE) {
    throw new GameError(400, `Price must be a whole number from 1 to ${MAX_PRICE.toLocaleString('en')}`);
  }
  return transaction(async (client) => {
    const item = await lockUsableItem(client, userId, itemId);
    if (item.equipped_slot) throw new GameError(409, 'Unequip the item before selling it');
    const { rows } = await client.query(
      'INSERT INTO listings (item_id, seller_id, price) VALUES ($1, $2, $3) RETURNING id',
      [itemId, userId, price]);
    return rows[0].id;
  });
}

// One statement is enough: if a buyer gets there first, the status is no longer
// 'active' and nothing matches.
export async function cancelListing(userId, listingId) {
  const { rowCount } = await query(
    `UPDATE listings SET status = 'cancelled', closed_at = now()
     WHERE id = $1 AND seller_id = $2 AND status = 'active'`, [listingId, userId]);
  if (!rowCount) throw new GameError(409, 'That listing is no longer active');
}

// The error codes raised by the buy_listing SQL function.
const purchaseErrors = { LL001: 404, LL002: 409, LL003: 400, LL004: 409 };

export async function buyListing(userId, listingId) {
  try {
    // A single statement is its own transaction, so the function is all or nothing.
    const { rows } = await query('SELECT buy_listing($1, $2) AS trade_id', [listingId, userId]);
    return rows[0].trade_id;
  } catch (error) {
    if (purchaseErrors[error.code]) throw new GameError(purchaseErrors[error.code], error.message);
    throw error;
  }
}

export async function getTrades(userId) {
  // Two index-friendly queries joined by UNION ALL, instead of a slower OR.
  const { rows } = await query(
    `SELECT t.id, t.side, t.price, t.traded_at, u.username AS other_player, i.template_id
     FROM (
       (SELECT id, 'Bought' AS side, price, traded_at, seller_id AS other_id, item_id
        FROM trades WHERE buyer_id = $1 ORDER BY traded_at DESC LIMIT 20)
       UNION ALL
       (SELECT id, 'Sold', price, traded_at, buyer_id, item_id
        FROM trades WHERE seller_id = $1 ORDER BY traded_at DESC LIMIT 20)
     ) t
     JOIN users u ON u.id = t.other_id
     JOIN item_instances i ON i.id = t.item_id
     ORDER BY t.traded_at DESC LIMIT 20`, [userId]);
  return withTemplates(rows);
}
