// A player's items: viewing, equipping and using them.
import { query, transaction } from '../db/postgres.js';
import { itemTemplates } from '../db/mongo.js';
import { GameError } from '../errors.js';
import { withTemplates } from './templates.js';

export async function getInventory(userId) {
  const { rows } = await query(
    `SELECT i.id, i.template_id, i.equipped_slot, i.acquired_at,
            l.id AS listing_id, l.price AS listing_price
     FROM item_instances i
     LEFT JOIN listings l ON l.item_id = i.id AND l.status = 'active'
     WHERE i.owner_id = $1 AND i.consumed_at IS NULL
     ORDER BY i.equipped_slot DESC NULLS LAST, i.id`, [userId]);
  return withTemplates(rows);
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
    if (!['weapon', 'armor'].includes(template?.type)) throw new GameError(400, 'That item cannot be equipped');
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
