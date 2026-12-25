// Pure rules, no database needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addXp, chooseIntent, damage, resolveTurn, rollReward } from '../server/game/combat.js';

const middle = () => 0.5; // no criticals, no abilities, exactly 100% damage
const monster = { _id: 'dragon', attack: 25, defense: 3, abilities: [{ name: 'Bite', multiplier: 2, chance: 0.2 }] };
const player = { totalAttack: 13, totalDefense: 5, weapon: { critChance: 0.1 } };
const battle = { playerHp: 100, playerMaxHp: 100, monsterHp: 50, turnNo: 0 };

test('damage is attack minus defense, and never below 1', () => {
  assert.equal(damage(13, 3, 1, middle), 10);
  assert.equal(damage(1, 50, 1, middle), 1);
});

test('attack hurts both sides, and defend softens an ordinary attack', () => {
  const attack = resolveTurn({ battle, player, monster, action: 'attack' }, middle);
  assert.deepEqual([attack.monsterHp, attack.playerHp, attack.status], [40, 80, 'active']);
  const defend = resolveTurn({ battle, player, monster, action: 'defend' }, middle);
  assert.deepEqual([defend.monsterHp, defend.playerHp, defend.turn.countered], [48, 88, 2]);
});

test('a potion never heals above full health', () => {
  const hurt = { ...battle, playerHp: 90 };
  const { turn } = resolveTurn({ battle: hurt, player, monster, action: 'potion', potion: { name: 'P', heals: 40 } }, middle);
  assert.equal(turn.healed, 10);
});

test('a defeated monster does not strike back, and health stops at 0', () => {
  const won = resolveTurn({ battle: { ...battle, monsterHp: 5 }, player, monster, action: 'attack' }, middle);
  assert.deepEqual([won.status, won.monsterHp, won.playerHp], ['won', 0, 100]);
  const lost = resolveTurn({ battle: { ...battle, playerHp: 5 }, player, monster, action: 'attack' }, middle);
  assert.deepEqual([lost.status, lost.playerHp], ['lost', 0]);
});

test('bonus damage applies only to the right monster', () => {
  const armed = { ...player, weapon: { critChance: 0.1, bonusVs: { monsterId: 'dragon', damage: 10 } } };
  assert.equal(resolveTurn({ battle, player: armed, monster, action: 'attack' }, middle).turn.dealt, 20);
  assert.equal(resolveTurn({ battle, player: armed, monster: { ...monster, _id: 'orc' }, action: 'attack' }, middle).turn.dealt, 10);
});

test('XP can give several levels at once', () => {
  assert.deepEqual(addXp({ level: 1, xp: 90 }, 5), { level: 1, xp: 95, levelsGained: 0 });
  assert.deepEqual(addXp({ level: 1, xp: 0 }, 400), { level: 3, xp: 100, levelsGained: 2 });
});

test('rewards stay inside their range', () => {
  const source = { rewards: { xp: 5, goldMin: 10, goldMax: 20 }, loot: [{ templateId: 'a', chance: 0.4 }] };
  assert.deepEqual(rollReward(source, () => 0), { gold: 10, xp: 5, loot: ['a'] });
  assert.deepEqual(rollReward(source, () => 0.999), { gold: 20, xp: 5, loot: [] });
});

test('defending against a special attack blocks 75% and strikes back at full strength', () => {
  const planned = { ...battle, intent: { type: 'ability', name: 'Bite', multiplier: 2 } };
  const open = resolveTurn({ battle: planned, player, monster, action: 'attack' }, middle);
  const defended = resolveTurn({ battle: planned, player, monster, action: 'defend' }, middle);
  assert.equal(open.turn.taken, 40);
  assert.deepEqual([defended.turn.taken, defended.turn.countered, defended.turn.perfect], [10, 10, true]);
});

test('melee can be dodged, ranged cannot, and magic ignores half the defense', () => {
  const quick = { ...monster, defense: 6, tricks: { dodge: 1 } };
  const using = (range, target) => resolveTurn(
    { battle, player: { ...player, weapon: { range, critChance: 0 } }, monster: target, action: 'attack' }, middle).turn;
  assert.deepEqual([using('melee', quick).dodged, using('melee', quick).dealt], [true, 0]);
  assert.equal(using('ranged', quick).dealt, 7);
  assert.equal(using('magic', { ...quick, tricks: {} }).dealt, 10);
  assert.equal(using('ranged', { ...quick, tricks: { flying: true } }).dealt, 9);
});

test('a guarding monster takes half damage once, and one that heals uses up a potion', () => {
  const guarding = resolveTurn({ battle: { ...battle, monsterState: { guarding: true, potions: 1 }, intent: { type: 'heal' } },
    player, monster: { ...monster, hp: 50, tricks: { heals: 30 } }, action: 'attack' }, middle);
  assert.deepEqual([guarding.turn.dealt, guarding.turn.blocked, guarding.turn.monsterHealed], [5, true, 5]);
  assert.deepEqual([guarding.monsterState.guarding, guarding.monsterState.potions, guarding.playerHp], [false, 0, 100]);
});

test('skills hit harder, then need time, and defending shortens the wait', () => {
  const skilled = { ...player, skill: { _id: 's', name: 'S', power: 2, cooldown: 3, drain: 0.5 } };
  const used = resolveTurn({ battle: { ...battle, playerHp: 60 }, player: skilled, monster, action: 'skill' }, middle);
  assert.deepEqual([used.turn.dealt, used.turn.healed, used.skillCooldown], [20, 10, 3]);
  const wait = (action) => resolveTurn({ battle: { ...battle, skillCooldown: 3 }, player: skilled, monster, action }, middle).skillCooldown;
  assert.deepEqual([wait('attack'), wait('defend')], [2, 1]);
});

test('the ROLLBACK skill restores the best health of the last 3 turns', () => {
  const skilled = { ...player, skill: { _id: 'rollback', name: 'R', power: 1, cooldown: 5, rollback: 3 } };
  const turns = [100, 80, 60, 40].map((playerHp) => ({ playerHp }));
  const { turn } = resolveTurn({ battle: { ...battle, playerHp: 40, turnNo: 4, turns }, player: skilled, monster, action: 'skill' }, middle);
  assert.equal(turn.healed, 40);
});

test('the query boss rolls back once when weak, and otherwise picks its own queries', () => {
  const lich = { hp: 100, queries: ['a', 'b'], tricks: { queryChance: 0.6 } };
  assert.equal(chooseIntent(lich, 30, { rolledBack: false }, middle).id, 'rollback');
  assert.equal(chooseIntent(lich, 30, { rolledBack: true }, middle).id, 'b');
  assert.equal(chooseIntent(lich, 90, { rolledBack: false }, () => 0.9).type, 'attack');
});

test('a boss always drops its skill the first time', () => {
  const boss = { rewards: { xp: 5, goldMin: 1, goldMax: 1 }, loot: [], firstWin: 'trophy' };
  assert.deepEqual(rollReward(boss, middle, true).loot, ['trophy']);
  assert.deepEqual(rollReward(boss, middle, false).loot, []);
});
