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

// What defending does. It is weak against ordinary attacks and strong against
// special ones, and the player can see which is coming.
export const GUARD = {
  normal: { taken: 0.6, counter: 0.2 },
  special: { taken: 0.25, counter: 1 },
};

// The monster decides its NEXT move at the end of every turn. The player sees it,
// so choosing between Attack and Defend is a real decision.
// state: { potions, guarding, rolledBack }
export function chooseIntent(monster, monsterHp, state, random = Math.random) {
  const tricks = monster.tricks ?? {};
  const weak = monsterHp < monster.hp * 0.4;
  if (monster.queries) {
    if (weak && !state.rolledBack) return { type: 'query', id: 'rollback', name: 'ROLLBACK' };
    if (random() < tricks.queryChance) {
      const id = monster.queries[Math.floor(random() * monster.queries.length)];
      return { type: 'query', id };
    }
    return { type: 'attack' };
  }
  if (weak && state.potions > 0 && random() < 0.6) return { type: 'heal' };
  if (tricks.guard && !state.guarding && random() < tricks.guard) return { type: 'guard' };
  const ability = chooseAbility(monster.abilities ?? [], random);
  return ability ? { type: 'ability', name: ability.name, multiplier: ability.multiplier } : { type: 'attack' };
}

export const newMonsterState = (monster) => ({ potions: monster.tricks?.potions ?? 0, guarding: false, rolledBack: false });

// Works out one turn: the player acts, then the monster does what it planned.
// queryResult is the outcome of the boss's database query, if it planned one.
export function resolveTurn({ battle, player, monster, action, potion, queryResult }, random = Math.random) {
  let { playerHp, monsterHp } = battle;
  const state = { ...newMonsterState(monster), ...battle.monsterState };
  const intent = battle.intent ?? { type: 'attack' };
  const tricks = monster.tricks ?? {};
  const { weapon, skill } = player;
  const turn = { n: battle.turnNo + 1, action, dealt: 0, taken: 0 };
  let skillCooldown = Math.max(0, (battle.skillCooldown ?? 0) - (action === 'defend' ? 2 : 1));

  // One hit by the player, with the strengths of the weapon's range.
  function strike(multiplier, { canDodge = true, breaksGuard = false } = {}) {
    const range = weapon?.range;
    if (canDodge && range !== 'ranged' && random() < (tricks.dodge ?? 0)) {
      turn.dodged = true;
      return 0;
    }
    const bonus = weapon?.bonusVs?.monsterId === monster._id ? weapon.bonusVs.damage : 0;
    const critical = random() < (weapon?.critChance ?? 0.05);
    if (critical) turn.critical = true;
    let total = multiplier * (critical ? 1.5 : 1);
    if (range === 'melee') total *= 1.1;
    if (range === 'ranged' && tricks.flying) total *= 1.25;
    if (state.guarding && !breaksGuard) {
      total *= 0.5;
      turn.blocked = true;
    }
    const defense = range === 'magic' ? monster.defense / 2 : monster.defense;
    return Math.min(monsterHp, damage(player.totalAttack + bonus, defense, total, random));
  }

  if (action === 'attack') {
    turn.dealt = strike(1);
    monsterHp -= turn.dealt;
  } else if (action === 'skill') {
    turn.skill = skill._id;
    turn.skillName = skill.name;
    turn.dealt = strike(skill.power, { canDodge: false, breaksGuard: skill.breaksGuard });
    monsterHp -= turn.dealt;
    let heals = skill.drain ? Math.round(turn.dealt * skill.drain) : 0;
    if (skill.rollback) heals = bestRecent(battle, 'playerHp', 'playerMaxHp', skill.rollback) - playerHp;
    turn.healed = Math.max(0, Math.min(heals, battle.playerMaxHp - playerHp));
    playerHp += turn.healed;
    skillCooldown = skill.cooldown;
  } else if (action === 'potion') {
    turn.healed = Math.min(potion.heals, battle.playerMaxHp - playerHp);
    turn.potion = potion.name;
    playerHp += turn.healed;
  }
  state.guarding = false; // a guard lasts for one action

  if (monsterHp > 0) {
    turn.move = intent.type;
    if (intent.type === 'heal') {
      turn.monsterHealed = Math.min(tricks.heals, monster.hp - monsterHp);
      monsterHp += turn.monsterHealed;
      state.potions -= 1;
    } else if (intent.type === 'guard') {
      state.guarding = true;
    } else if (intent.id === 'rollback') {
      turn.query = queryResult;
      turn.monsterHealed = Math.max(0, Math.min(queryResult.restoreTo, monster.hp) - monsterHp);
      monsterHp += turn.monsterHealed;
      state.rolledBack = true;
    } else {
      const special = intent.type !== 'attack';
      const guard = action === 'defend' ? GUARD[special ? 'special' : 'normal'] : null;
      const multiplier = queryResult?.multiplier ?? intent.multiplier ?? 1;
      turn.taken = Math.min(playerHp,
        damage(monster.attack, player.totalDefense, multiplier * (guard?.taken ?? 1), random));
      if (queryResult) turn.query = queryResult;
      if (special) turn.ability = queryResult?.name ?? intent.name;
      playerHp -= turn.taken;
      if (guard && playerHp > 0) {
        turn.countered = Math.min(monsterHp, damage(player.totalAttack, monster.defense, guard.counter, random));
        if (special) turn.perfect = true;
        monsterHp -= turn.countered;
      }
    }
  }
  Object.assign(turn, { playerHp, monsterHp }); // health after the turn, which rollbacks read later

  const status = monsterHp === 0 ? 'won' : playerHp === 0 ? 'lost' : 'active';
  return { playerHp, monsterHp, status, turn, skillCooldown, monsterState: state,
    intent: status === 'active' ? chooseIntent(monster, monsterHp, state, random) : null };
}

// The best health in the last few turns. A battle that just began started at full health.
function bestRecent(battle, field, maximum, count) {
  const turns = battle.turns ?? [];
  const recent = turns.slice(-count).map((turn) => turn[field] ?? 0);
  return Math.max(battle[field], ...recent, turns.length < count ? battle[maximum] : 0);
}

export function rollReward(monster, random = Math.random, firstWin = false) {
  const loot = monster.loot.filter((drop) => random() < drop.chance).map((drop) => drop.templateId);
  if (firstWin && monster.firstWin && !loot.includes(monster.firstWin)) loot.unshift(monster.firstWin);
  return {
    gold: between(monster.rewards.goldMin, monster.rewards.goldMax, random),
    xp: monster.rewards.xp,
    loot,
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
