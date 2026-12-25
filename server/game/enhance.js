// Enhancement: the blacksmith improves weapons and armor up to +5. Only calculations.
export const MAX_ENHANCEMENT = 5;
const BASE_COST = { common: 15, uncommon: 35, rare: 80, legendary: 200 };
const STAT = { weapon: 'damage', armor: 'defense' };

// Gold needed for the next level, or null when the item cannot go higher.
export function enhanceCost(template, level) {
  if (!STAT[template.type] || level >= MAX_ENHANCEMENT) return null;
  return BASE_COST[template.rarity] * (level + 1);
}

// The item as it is at this level. Each level adds 10% of the original, at least 1.
export function enhanced(template, level = 0) {
  const stat = STAT[template.type];
  if (!stat || !level) return template;
  const bonus = Math.ceil(template[stat] * 0.1) * level;
  return { ...template, name: `${template.name} +${level}`, [stat]: template[stat] + bonus };
}
