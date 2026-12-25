// A character's stats, including the bonuses from equipped items.
import { query } from '../db/postgres.js';
import { withTemplates } from './templates.js';

export const xpForNextLevel = (level) => 100 * level;

export async function getCharacter(userId) {
  const [{ rows }, equipped] = await Promise.all([
    query(
      `SELECT u.id AS user_id, u.username, c.name, c.level, c.xp, c.max_hp, c.attack, c.defense, c.wins, c.losses, w.gold
       FROM users u JOIN characters c ON c.user_id = u.id JOIN wallets w ON w.user_id = u.id
       WHERE u.id = $1`, [userId]),
    query(
      'SELECT template_id, equipped_slot, enhancement FROM item_instances WHERE owner_id = $1 AND equipped_slot IS NOT NULL',
      [userId]).then((result) => withTemplates(result.rows)),
  ]);
  if (!rows[0]) return null;
  const inSlot = (slot) => equipped.find((item) => item.equipped_slot === slot)?.template ?? null;
  const weapon = inSlot('weapon');
  const armor = inSlot('armor');
  const skill = inSlot('skill');
  return {
    ...rows[0],
    xpNeeded: xpForNextLevel(rows[0].level),
    weapon,
    armor,
    skill,
    totalAttack: rows[0].attack + (weapon?.damage ?? 0),
    totalDefense: rows[0].defense + (armor?.defense ?? 0),
  };
}

export async function getLedger(userId) {
  const { rows } = await query(
    `SELECT id, delta, balance_after, reason, created_at FROM gold_ledger
     WHERE user_id = $1 ORDER BY id DESC LIMIT 30`, [userId]);
  return rows;
}
