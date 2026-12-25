// The rules of combat. No database code here, only calculations.
// `random` returns a number from 0 to 1; the tests pass in a fixed one.

const between = (min, max, random) => min + Math.floor(random() * (max - min + 1));

export function damage(attack, defense, multiplier, random) {
  const base = Math.max(1, attack - defense);
  const variation = 0.85 + random() * 0.3;          // 85% to 115%
  return Math.max(1, Math.round(base * multiplier * variation));
}

// Picks at most one special ability.
function chooseAbility(abilities, random) {
  let roll = random();
  for (const ability of abilities) {
    if (roll < ability.chance) return ability;
    roll -= ability.chance;
  }
  return null;
}

// Works out one turn: the player acts, then the monster strikes back if alive.
export function resolveTurn({ battle, player, monster, action, potion }, random = Math.random) {
  let { playerHp, monsterHp } = battle;
  const turn = { n: battle.turnNo + 1, action, dealt: 0, taken: 0 };

  if (action === 'attack') {
    const { weapon } = player;
    const bonus = weapon?.bonusVs?.monsterId === monster._id ? weapon.bonusVs.damage : 0;
    const critical = random() < (weapon?.critChance ?? 0.05);
    turn.dealt = Math.min(monsterHp,
      damage(player.totalAttack + bonus, monster.defense, critical ? 1.5 : 1, random));
    if (critical) turn.critical = true;
    monsterHp -= turn.dealt;
  } else if (action === 'potion') {
    turn.healed = Math.min(potion.heals, battle.playerMaxHp - playerHp);
    turn.potion = potion.name;
    playerHp += turn.healed;
  }

  if (monsterHp > 0) {
    const ability = chooseAbility(monster.abilities ?? [], random);
    const guard = action === 'defend' ? 0.5 : 1;
    turn.taken = Math.min(playerHp,
      damage(monster.attack, player.totalDefense, (ability?.multiplier ?? 1) * guard, random));
    if (ability) turn.ability = ability.name;
    playerHp -= turn.taken;
  }

  const status = monsterHp === 0 ? 'won' : playerHp === 0 ? 'lost' : 'active';
  return { playerHp, monsterHp, status, turn };
}

export function rollReward(monster, random = Math.random) {
  return {
    gold: between(monster.rewards.goldMin, monster.rewards.goldMax, random),
    xp: monster.rewards.xp,
    loot: monster.loot.filter((drop) => random() < drop.chance).map((drop) => drop.templateId),
  };
}

// Level up needs 100 x level XP, and gives +10 HP, +2 attack, +1 defense.
export function addXp({ level, xp }, gained) {
  let newLevel = level;
  let remaining = xp + gained;
  while (remaining >= 100 * newLevel) {
    remaining -= 100 * newLevel;
    newLevel += 1;
  }
  return { level: newLevel, xp: remaining, levelsGained: newLevel - level };
}
