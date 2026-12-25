// MongoDB records WHAT THINGS ARE. Each item type has different fields.
const weapon = (_id, name, rarity, damage, critChance) =>
  ({ _id, name, type: 'weapon', rarity, damage, critChance });
const armor = (_id, name, rarity, defense) => ({ _id, name, type: 'armor', rarity, defense });
const potion = (_id, name, rarity, heals) => ({ _id, name, type: 'potion', rarity, heals });

export const items = [
  weapon('wooden_sword', 'Wooden Sword', 'common', 3, 0.05),
  weapon('rusty_dagger', 'Rusty Dagger', 'common', 4, 0.15),
  weapon('iron_sword', 'Iron Sword', 'common', 8, 0.1),
  weapon('hunting_bow', 'Hunting Bow', 'uncommon', 9, 0.2),
  weapon('steel_axe', 'Steel Axe', 'uncommon', 12, 0.08),
  weapon('silver_rapier', 'Silver Rapier', 'rare', 14, 0.25),
  weapon('orcish_cleaver', 'Orcish Cleaver', 'rare', 18, 0.1),
  // Only this item has "bonusVs". No other document needs an empty field for it.
  { ...weapon('dragon_blade', 'Dragon Blade', 'legendary', 26, 0.2),
    bonusVs: { monsterId: 'dragon', damage: 10 } },

  armor('cloth_tunic', 'Cloth Tunic', 'common', 1),
  armor('leather_vest', 'Leather Vest', 'common', 3),
  armor('wolf_pelt', 'Wolf Pelt', 'uncommon', 4),
  armor('chainmail', 'Chainmail', 'uncommon', 6),
  armor('bone_plate', 'Bone Plate', 'rare', 8),
  armor('knight_armor', 'Knight Armor', 'rare', 11),
  armor('dragonscale', 'Dragonscale Armor', 'legendary', 16),

  potion('stale_bread', 'Stale Bread', 'common', 15),
  potion('health_potion', 'Health Potion', 'common', 40),
  potion('herbal_tonic', 'Herbal Tonic', 'uncommon', 60),
  potion('greater_potion', 'Greater Health Potion', 'rare', 90),
  potion('phoenix_tear', 'Phoenix Tear', 'legendary', 200),
];
