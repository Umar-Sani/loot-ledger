// MongoDB records WHAT THINGS ARE. Each item type has different fields.
// `range` decides how a weapon fights (the rules are in server/game/combat.js):
//   melee  10% more damage, but enemies can dodge it
//   ranged never misses, and does 25% more damage to flying enemies
//   magic  ignores half of the enemy's defense
const weapon = (_id, name, rarity, range, damage, critChance) =>
  ({ _id, name, type: 'weapon', rarity, range, damage, critChance });
const armor = (_id, name, rarity, defense) => ({ _id, name, type: 'armor', rarity, defense });
const potion = (_id, name, rarity, heals) => ({ _id, name, type: 'potion', rarity, heals });
// Skills are equipped, then used in battle every few turns.
// Only some of them have "drain" (heals you by part of the damage) or "rollback".
const skill = (_id, name, rarity, power, cooldown, description, extra = {}) =>
  ({ _id, name, type: 'skill', rarity, power, cooldown, description, ...extra });

export const items = [
  weapon('wooden_sword', 'Wooden Sword', 'common', 'melee', 3, 0.05),
  weapon('rusty_dagger', 'Rusty Dagger', 'common', 'melee', 4, 0.15),
  weapon('iron_sword', 'Iron Sword', 'common', 'melee', 8, 0.1),
  weapon('steel_axe', 'Steel Axe', 'uncommon', 'melee', 12, 0.08),
  weapon('silver_rapier', 'Silver Rapier', 'rare', 'melee', 14, 0.25),
  weapon('orcish_cleaver', 'Orcish Cleaver', 'rare', 'melee', 18, 0.1),
  // Only this item has "bonusVs". No other document needs an empty field for it.
  { ...weapon('dragon_blade', 'Dragon Blade', 'legendary', 'melee', 26, 0.2),
    bonusVs: { monsterId: 'dragon', damage: 10 } },
  weapon('primary_key', 'The Primary Key', 'legendary', 'melee', 32, 0.2),

  weapon('throwing_knives', 'Throwing Knives', 'common', 'ranged', 6, 0.2),
  weapon('hunting_bow', 'Hunting Bow', 'uncommon', 'ranged', 9, 0.2),
  weapon('elven_longbow', 'Elven Longbow', 'rare', 'ranged', 16, 0.22),

  weapon('apprentice_staff', 'Apprentice Staff', 'uncommon', 'magic', 8, 0.08),
  weapon('storm_staff', 'Storm Staff', 'rare', 'magic', 15, 0.1),

  armor('cloth_tunic', 'Cloth Tunic', 'common', 1),
  armor('leather_vest', 'Leather Vest', 'common', 3),
  armor('wolf_pelt', 'Wolf Pelt', 'uncommon', 4),
  armor('chainmail', 'Chainmail', 'uncommon', 6),
  armor('bone_plate', 'Bone Plate', 'rare', 8),
  armor('knight_armor', 'Knight Armor', 'rare', 11),
  armor('dragonscale', 'Dragonscale Armor', 'legendary', 16),
  armor('normal_form', 'Robe of Third Normal Form', 'legendary', 20),

  potion('stale_bread', 'Stale Bread', 'common', 15),
  potion('health_potion', 'Health Potion', 'common', 40),
  potion('herbal_tonic', 'Herbal Tonic', 'uncommon', 60),
  potion('greater_potion', 'Greater Health Potion', 'rare', 90),
  potion('phoenix_tear', 'Phoenix Tear', 'legendary', 200),

  skill('power_strike', 'Power Strike', 'common', 1.5, 3, 'One heavy blow'),
  skill('soul_drain', 'Soul Drain', 'uncommon', 1.3, 3, 'Heals you by half of the damage', { drain: 0.5 }),
  skill('whirlwind', 'Whirlwind', 'rare', 1.9, 3, 'Hits every enemy, and cannot be blocked', { hitsAll: true, breaksBlock: true }),
  skill('dragon_breath', 'Dragon Breath', 'legendary', 2.4, 4, 'The fire of the Ancient Dragon'),
  skill('rollback', 'ROLLBACK', 'legendary', 1.2, 5, 'Restores your best health from the last 3 turns', { rollback: 3 }),
];
