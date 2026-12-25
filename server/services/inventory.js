// A player's items: viewing, equipping and using them.
import { query, transaction } from '../db/postgres.js';
import { itemTemplates } from '../db/mongo.js';
import { GameError } from '../errors.js';
import { enhanceCost } from '../game/enhance.js';
import { withTemplates } from './templates.js';

export async function getInventory(userId) {
  const { rows } = await query(
    `SELECT i.id, i.template_id, i.equipped_slot, i.enhancement, i.acquired_at,
            l.id AS listing_id, l.price AS listing_price
     FROM item_instances i
     LEFT JOIN listings l ON l.item_id = i.id AND l.status = 'active'
     WHERE i.owner_id = $1 AND i.consumed_at IS NULL
     ORDER BY i.equipped_slot DESC NULLS LAST, i.id`, [userId]);
  return (await withTemplates(rows)).map((item) => (
    { ...item, enhanceCost: enhanceCost(item.template, item.enhancement) }));
}

// Locks an item the player owns and refuses it if it is up for sale. Equipping,
// using and listing all start here, so they cannot overlap on the same item.
export async function lockUsableItem(client, userId, itemId) {
  const { rows } = await client.query(
    `SELECT id, template_id, equipped_slot FROM item_instances
     WHERE id = $1 AND owner_id = $2 AND consumed_at IS NULL FOR UPDATE`, [itemId, userId]);
  if (!rows[0]) throw new GameError(404, 'You do not have that item');
  // A separate query, so it sees listings made while we waited for the lock.
  const listed = await client.query(
    "SELECT 1 FROM listings WHERE item_id = $1 AND status = 'active'", [itemId]);
  if (listed.rowCount) throw new GameError(409, 'That item is listed for sale');
  return rows[0];
}

export async function equipItem(userId, itemId) {
  await transaction(async (client) => {
    // Lock the player first, so two equip requests cannot deadlock on two items.
    await client.query('SELECT 1 FROM characters WHERE user_id = $1 FOR UPDATE', [userId]);
    const item = await lockUsableItem(client, userId, itemId);
    const template = await itemTemplates.findOne({ _id: item.template_id });
    if (!['weapon', 'armor', 'skill'].includes(template?.type)) throw new GameError(400, 'That item cannot be equipped');
    await client.query(
      'UPDATE item_instances SET equipped_slot = NULL WHERE owner_id = $1 AND equipped_slot = $2',
      [userId, template.type]);
    await client.query('UPDATE item_instances SET equipped_slot = $1 WHERE id = $2', [template.type, itemId]);
  });
}

export async function unequipItem(userId, itemId) {
  const { rowCount } = await query(
    `UPDATE item_instances SET equipped_slot = NULL
     WHERE id = $1 AND owner_id = $2 AND equipped_slot IS NOT NULL`, [itemId, userId]);
  if (!rowCount) throw new GameError(404, 'That item is not equipped');
}

// The error codes raised by the enhance_item SQL function.
const enhanceErrors = { LL004: 409, LL005: 404, LL006: 409, LL007: 409, LL008: 409 };

// `level` is the level the player saw on the button.
export async function enhanceItem(userId, itemId, level) {
  if (!Number.isInteger(level) || level < 0 || level > 5) throw new GameError(400, 'Invalid level');
  const { rows } = await query(
    'SELECT template_id FROM item_instances WHERE id = $1 AND owner_id = $2', [itemId, userId]);
  if (!rows[0]) throw new GameError(404, 'You do not have that item');
  const template = await itemTemplates.findOne({ _id: rows[0].template_id });
  const cost = template && enhanceCost(template, level);
  if (!cost) throw new GameError(400, 'That item cannot be enhanced further');
  try {
    const result = await query('SELECT enhance_item($1, $2, $3, $4) AS level', [itemId, userId, level, cost]);
    return result.rows[0].level;
  } catch (error) {
    if (enhanceErrors[error.code]) throw new GameError(enhanceErrors[error.code], error.message);
    throw error;
  }
}
