// Pure rules, no database needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addXp, chooseMove, damage, newEnemy, resolveTurn, rollReward } from '../server/game/combat.js';

const middle = () => 0.5; // no criticals, no dodging, exactly 100% damage
const dragon = { _id: 'dragon', hp: 50, attack: 25, defense: 3, abilities: [{ name: 'Bite', multiplier: 2, chance: 0.2 }] };
const player = { totalAttack: 13, totalDefense: 5, weapon: { critChance: 0.1 } };
const battle = { playerHp: 100, playerMaxHp: 100, enemies: [newEnemy(dragon)], turnNo: 0, turns: [], skillWait: 0, blockWait: 0, potionWaits: {} };

// Plays one round against one enemy, which attacks normally unless told otherwise.
const play = (options = {}, random = middle) => resolveTurn({ battle, player, monsters: [dragon],
  moves: [{ type: 'attack' }], action: 'attack', ...options }, random);
const withEnemy = (changes) => ({ ...battle, enemies: [{ ...battle.enemies[0], ...changes }] });

test('damage is attack minus defense, and never below 1', () => {
  assert.equal(damage(13, 3, 1, middle), 10);
  assert.equal(damage(1, 50, 1, middle), 1);
});

test('both sides are hurt in a round', () => {
  const { enemies, playerHp, status, turn } = play();
  assert.deepEqual([enemies[0].hp, playerHp, status], [40, 80, 'active']);
  assert.deepEqual([turn.dealt, turn.taken, turn.enemyHp], [10, 20, [40]]);
});

test('a block stops one attack completely, does not use the turn, and then recharges for 3 rounds', () => {
  const special = { moves: [{ type: 'ability', name: 'Bite', multiplier: 2 }] };
  assert.equal(play(special).turn.taken, 40);
  const blocked = play({ ...special, block: true });
  assert.deepEqual([blocked.turn.dealt, blocked.turn.taken, blocked.turn.moves[0].blocked], [10, 0, true]);
  let { blockWait } = blocked;
  const waits = [blockWait];
  while (blockWait > 0) {
    blockWait = play({ battle: { ...battle, blockWait } }).blockWait;
    waits.push(blockWait);
  }
  assert.deepEqual(waits, [3, 2, 1, 0]);
});

test('a block is wasted when the enemy does not attack', () => {
  const healer = { ...dragon, tricks: { heals: 30, potions: 1 } };
  const { blockWait, turn } = play({ block: true, monsters: [healer], moves: [{ type: 'heal' }], battle: withEnemy({ hp: 20, potions: 1 }) });
  assert.deepEqual([blockWait, turn.moves[0].healed], [3, 30]);
});

test('enemies block by the same rules, and only a skill that breaks blocks gets through', () => {
  const guards = { moves: [{ type: 'attack', blocks: true }] };
  const stopped = play(guards);
  assert.deepEqual([stopped.turn.hits[0].blocked, stopped.enemies[0].hp, stopped.enemies[0].blockWait], [true, 50, 3]);
  assert.equal(stopped.turn.taken, 20); // it still attacks
  const breaker = { ...player, skill: { _id: 'w', name: 'W', power: 2, cooldown: 3, breaksBlock: true } };
  assert.equal(play({ ...guards, player: breaker, action: 'skill' }).turn.dealt, 20);
  const guard = { ...dragon, tricks: { guard: 0.9 } };
  assert.equal(chooseMove(guard, newEnemy(guard), middle).blocks, true);
  assert.equal(chooseMove(guard, { ...newEnemy(guard), blockWait: 1 }, middle).blocks, false);
});

test('a potion is an extra, never heals above full health, and only that kind recharges', () => {
  const { turn, playerHp, potionWaits } = play({ battle: { ...battle, playerHp: 90, potionWaits: { bread: 1, tonic: 3 } }, potion: { _id: 'p', name: 'P', heals: 40 } });
  assert.deepEqual([turn.potion.healed, turn.dealt, playerHp], [10, 10, 80]);
  assert.deepEqual(potionWaits, { tonic: 2, p: 3 }); // the bread is ready again
});

test('a defeated monster does not strike back, and health stops at 0', () => {
  const won = play({ battle: withEnemy({ hp: 5 }) });
  assert.deepEqual([won.status, won.enemies[0].hp, won.playerHp], ['won', 0, 100]);
  const lost = play({ battle: { ...battle, playerHp: 5 } });
  assert.deepEqual([lost.status, lost.playerHp], ['lost', 0]);
});

test('bonus damage applies only to the right monster', () => {
  const armed = { ...player, weapon: { critChance: 0.1, bonusVs: { monsterId: 'dragon', damage: 10 } } };
  assert.equal(play({ player: armed }).turn.dealt, 20);
  assert.equal(play({ player: armed, battle: withEnemy({ monsterId: 'orc' }) }).turn.dealt, 10);
});

test('XP can give several levels at once', () => {
  assert.deepEqual(addXp({ level: 1, xp: 90 }, 5), { level: 1, xp: 95, levelsGained: 0 });
  assert.deepEqual(addXp({ level: 1, xp: 0 }, 400), { level: 3, xp: 100, levelsGained: 2 });
});

test('rewards stay inside their range, and every enemy in a horde pays a share', () => {
  const source = { rewards: { xp: 5, goldMin: 10, goldMax: 20 }, loot: [{ templateId: 'a', chance: 0.4 }] };
  assert.deepEqual(rollReward([source], () => 0), { gold: 10, xp: 5, loot: ['a'] });
  assert.deepEqual(rollReward([source], () => 0.999), { gold: 20, xp: 5, loot: [] });
  assert.deepEqual(rollReward([source, source], () => 0), { gold: 14, xp: 8, loot: ['a', 'a'] });
});

test('melee can be dodged, ranged cannot, and magic ignores half the defense', () => {
  const quick = { ...dragon, defense: 6, tricks: { dodge: 1 } };
  const using = (range, target) => play({ player: { ...player, weapon: { range, critChance: 0 } }, monsters: [target] }).turn.hits[0];
  assert.deepEqual([using('melee', quick).dodged, using('melee', quick).dealt], [true, 0]);
  assert.equal(using('ranged', quick).dealt, 7);
  assert.equal(using('magic', { ...quick, tricks: {} }).dealt, 10);
  assert.equal(using('ranged', { ...quick, tricks: { flying: true } }).dealt, 9);
});

test('skills hit harder, can heal, and then need time', () => {
  const skilled = { ...player, skill: { _id: 's', name: 'S', power: 2, cooldown: 4, drain: 0.5 } };
  const used = play({ battle: { ...battle, playerHp: 60 }, player: skilled, action: 'skill' });
  assert.deepEqual([used.turn.dealt, used.turn.healed, used.skillWait], [20, 10, 4]);
  assert.equal(play({ battle: { ...battle, skillWait: 4 }, player: skilled }).skillWait, 3);
});

test('the ROLLBACK skill restores the best health of the last 3 turns', () => {
  const skilled = { ...player, skill: { _id: 'rollback', name: 'R', power: 1, cooldown: 5, rollback: 3 } };
  const turns = [100, 80, 60, 40].map((playerHp) => ({ playerHp }));
  const { turn } = play({ battle: { ...battle, playerHp: 40, turnNo: 4, turns }, player: skilled, action: 'skill' });
  assert.equal(turn.healed, 40);
});

const goblin = { _id: 'goblin', hp: 40, attack: 25, defense: 3 };
const horde = { ...battle, enemies: [1, 2, 3].map(() => newEnemy(goblin, 3)) };
const three = { battle: horde, monsters: [goblin, goblin, goblin], moves: [1, 2, 3].map(() => ({ type: 'attack' })) };

test('in a horde each enemy is weaker, all of them attack, and a block stops only the first', () => {
  assert.equal(horde.enemies[0].hp, 22); // 55% of 40
  const open = play({ ...three, target: 1 });
  assert.deepEqual([open.turn.enemyHp, open.turn.moves.length, open.turn.taken], [[22, 12, 22], 3, 33]);
  const blocked = play({ ...three, block: true });
  assert.deepEqual([blocked.turn.moves.map((move) => Boolean(move.blocked)), blocked.turn.taken], [[true, false, false], 22]);
});

test('a skill that hits all reaches the whole horde, and the dead stay out of it', () => {
  const spinner = { ...player, skill: { _id: 'w', name: 'W', power: 3, cooldown: 3, hitsAll: true } };
  const enemies = horde.enemies.map((enemy, i) => (i === 0 ? { ...enemy, hp: 0 } : enemy));
  const { status, turn } = play({ ...three, battle: { ...horde, enemies }, player: spinner, action: 'skill', target: 1 });
  assert.deepEqual([turn.hits.map((hit) => hit.enemy), turn.moves, status], [[1, 2], [], 'won']);
});

test('the query boss rolls back once when weak, and otherwise picks its own queries', () => {
  const lich = { hp: 100, queries: ['a', 'b'], tricks: { queryChance: 0.6 } };
  const at = (hp, rolledBack = false) => ({ ...newEnemy(lich), hp, rolledBack });
  assert.equal(chooseMove(lich, at(30), middle).id, 'rollback');
  assert.equal(chooseMove(lich, at(30, true), middle).id, 'b');
  assert.equal(chooseMove(lich, at(90), () => 0.9).type, 'attack');
});

test('a boss always drops its skill the first time', () => {
  const boss = { rewards: { xp: 5, goldMin: 1, goldMax: 1 }, loot: [], firstWin: 'trophy' };
  assert.deepEqual(rollReward([boss], middle, true).loot, ['trophy']);
  assert.deepEqual(rollReward([boss], middle, false).loot, []);
});
