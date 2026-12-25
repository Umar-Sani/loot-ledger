// The rules of combat. No database code here, only calculations.
// `random` returns a number from 0 to 1; the tests pass in a fixed one.

const between = (min, max, random) => min + Math.floor(random() * (max - min + 1));

export function damage(attack, defense, multiplier, random) {
  const base = Math.max(1, attack - defense);
  const variation = 0.85 + random() * 0.3;          // 85% to 115%
  return Math.max(1, Math.round(base * multiplier * variation));
}

// Blocking and drinking a potion do not use up the turn. They need this many
// rounds to recharge instead.
export const RECHARGE = 3;
export const waitAfter = (wait, used, length = RECHARGE) => (used ? length : Math.max(0, wait - 1));

// Enemies in a horde are weaker, because there are more of them.
export const hordeStrength = (size) => [1, 0.7, 0.55, 0.45][size - 1];

// One hit, by anyone on anyone. A block stops it completely.
//   by: { attack, weapon, critChance }     on: { hp, defense, tricks, blocks, monsterId }
export function strike(by, on, multiplier, random, { canDodge = true, breaksBlock = false } = {}) {
  const { weapon } = by;
  const tricks = on.tricks ?? {};
  if (canDodge && weapon?.range !== 'ranged' && random() < (tricks.dodge ?? 0)) return { dealt: 0, dodged: true };
  if (on.blocks && !breaksBlock) return { dealt: 0, blocked: true };

  const critical = random() < (by.critChance ?? weapon?.critChance ?? 0.05);
  let total = multiplier * (critical ? 1.5 : 1);
  if (weapon?.range === 'melee') total *= 1.1;
  if (weapon?.range === 'ranged' && tricks.flying) total *= 1.25;
  const bonus = weapon?.bonusVs && weapon.bonusVs.monsterId === on.monsterId ? weapon.bonusVs.damage : 0;
  const defense = weapon?.range === 'magic' ? on.defense / 2 : on.defense;
  const dealt = Math.min(on.hp, damage(by.attack + bonus, defense, total, random));
  return { dealt, ...(critical && { critical }) };
}

// How much a skill heals its user. recentHp: their health after each earlier round.
export function skillHeals(skill, dealt, hp, maxHp, recentHp) {
  let heals = skill.drain ? Math.round(dealt * skill.drain) : 0;
  if (skill.rollback) {
    // A battle that only just began started at full health.
    const best = recentHp.length < skill.rollback ? maxHp : Math.max(...recentHp.slice(-skill.rollback));
    heals = best - hp;
  }
  return Math.max(0, Math.min(heals, maxHp - hp));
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

export function newEnemy(monster, hordeSize = 1) {
  const hp = Math.round(monster.hp * hordeStrength(hordeSize));
  return { monsterId: monster._id, hp, maxHp: hp, potions: monster.tricks?.potions ?? 0, blockWait: 0, rolledBack: false };
}

// What an enemy does this round. It is chosen after the player has decided, and
// is never saved or sent beforehand, so it is always a surprise.
export function chooseMove(monster, enemy, random = Math.random) {
  const tricks = monster.tricks ?? {};
  const weak = enemy.hp < enemy.maxHp * 0.4;
  const blocks = Boolean(tricks.guard) && enemy.blockWait === 0 && random() < tricks.guard;
  if (monster.queries) {
    if (weak && !enemy.rolledBack) return { blocks, type: 'query', id: 'rollback' };
    if (random() < tricks.queryChance) {
      return { blocks, type: 'query', id: monster.queries[Math.floor(random() * monster.queries.length)] };
    }
    return { blocks, type: 'attack' };
  }
  if (weak && enemy.potions > 0 && random() < 0.6) return { blocks, type: 'heal' };
  const ability = chooseAbility(monster.abilities ?? [], random);
  return ability ? { blocks, type: 'ability', name: ability.name, multiplier: ability.multiplier } : { blocks, type: 'attack' };
}

// Works out one round: the player acts, then every living enemy does.
//   monsters and moves are in the same order as battle.enemies
//   action is 'attack' or 'skill'; block and potion are extras that go with it
//   a boss's move also holds `result`, the outcome of its database query
export function resolveTurn({ battle, player, monsters, moves, action, target = 0, block = false, potion }, random = Math.random) {
  const { weapon, skill } = player;
  const enemies = battle.enemies.map((enemy, i) => ({ ...enemy, blockWait: waitAfter(enemy.blockWait, moves[i].blocks) }));
  const strength = hordeStrength(enemies.length);
  const usesSkill = action === 'skill';
  let { playerHp } = battle;
  const turn = { n: battle.turnNo + 1, action, target, hits: [], moves: [], dealt: 0, taken: 0 };
  if (block) turn.block = true;

  // 1. The potion, then the attack or skill.
  if (potion) {
    turn.potion = { name: potion.name, healed: Math.min(potion.heals, battle.playerMaxHp - playerHp) };
    playerHp += turn.potion.healed;
  }
  for (const [i, enemy] of enemies.entries()) {
    if (enemy.hp === 0 || (i !== target && !(usesSkill && skill.hitsAll))) continue;
    const { defense, tricks } = monsters[i];
    const hit = strike({ attack: player.totalAttack, weapon },
      { hp: enemy.hp, defense, tricks, blocks: moves[i].blocks, monsterId: enemy.monsterId },
      usesSkill ? skill.power : 1, random, { canDodge: !usesSkill, breaksBlock: usesSkill && skill.breaksBlock });
    enemy.hp -= hit.dealt;
    turn.dealt += hit.dealt;
    turn.hits.push({ enemy: i, ...hit });
  }
  if (usesSkill) {
    turn.skill = skill._id;
    turn.skillName = skill.name;
    turn.healed = skillHeals(skill, turn.dealt, playerHp, battle.playerMaxHp, (battle.turns ?? []).map((past) => past.playerHp));
    playerHp += turn.healed;
  }

  // 2. The enemies. The player's block stops the first attack of the round.
  let blocking = block;
  for (const [i, enemy] of enemies.entries()) {
    if (enemy.hp === 0 || playerHp === 0) continue;
    const { type, name, multiplier, result } = moves[i];
    const move = { enemy: i, type };
    if (result) move.query = result;
    if (type === 'heal') {
      move.healed = Math.min(monsters[i].tricks.heals, enemy.maxHp - enemy.hp);
      enemy.potions -= 1;
    } else if (moves[i].id === 'rollback') {
      move.healed = Math.max(0, Math.min(result.restoreTo, enemy.maxHp) - enemy.hp);
      enemy.rolledBack = true;
    } else {
      if (type !== 'attack') move.ability = result?.name ?? name;
      const hit = strike({ attack: monsters[i].attack, critChance: 0 },
        { hp: playerHp, defense: player.totalDefense, blocks: blocking },
        (result?.multiplier ?? multiplier ?? 1) * strength, random);
      Object.assign(move, hit);
      if (hit.blocked) blocking = false;
      playerHp -= hit.dealt;
      turn.taken += hit.dealt;
    }
    enemy.hp += move.healed ?? 0;
    turn.moves.push(move);
  }

  // Health after the round. The rollbacks read these later.
  Object.assign(turn, { playerHp, enemyHp: enemies.map((enemy) => enemy.hp) });
  const won = enemies.every((enemy) => enemy.hp === 0);
  return {
    playerHp, enemies, turn,
    status: won ? 'won' : playerHp === 0 ? 'lost' : 'active',
    skillWait: waitAfter(battle.skillWait, usesSkill, skill?.cooldown),
    blockWait: waitAfter(battle.blockWait, block),
    potionWait: waitAfter(battle.potionWait, potion),
  };
}

// Every enemy pays its share.
export function rollReward(monsters, random = Math.random, firstWin = false) {
  const strength = hordeStrength(monsters.length);
  const loot = monsters.flatMap((monster) => monster.loot)
    .filter((drop) => random() < drop.chance * strength).map((drop) => drop.templateId);
  const trophy = monsters[0].firstWin;
  if (firstWin && trophy && !loot.includes(trophy)) loot.unshift(trophy);
  const total = (valueOf) => monsters.reduce((sum, monster) => sum + Math.round(valueOf(monster.rewards) * strength), 0);
  return {
    gold: total(({ goldMin, goldMax }) => between(goldMin, goldMax, random)),
    xp: total(({ xp }) => xp),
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
