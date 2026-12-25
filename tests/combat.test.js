// Pure rules, no database needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addXp, damage, resolveTurn, rollReward } from '../server/game/combat.js';

const middle = () => 0.5; // no criticals, no abilities, exactly 100% damage
const monster = { _id: 'dragon', attack: 25, defense: 3, abilities: [{ name: 'Bite', multiplier: 2, chance: 0.2 }] };
const player = { totalAttack: 13, totalDefense: 5, weapon: { critChance: 0.1 } };
const battle = { playerHp: 100, playerMaxHp: 100, monsterHp: 50, turnNo: 0 };

test('damage is attack minus defense, and never below 1', () => {
  assert.equal(damage(13, 3, 1, middle), 10);
  assert.equal(damage(1, 50, 1, middle), 1);
});

test('attack hurts both sides, defend halves the damage taken', () => {
  const attack = resolveTurn({ battle, player, monster, action: 'attack' }, middle);
  assert.deepEqual([attack.monsterHp, attack.playerHp, attack.status], [40, 80, 'active']);
  const defend = resolveTurn({ battle, player, monster, action: 'defend' }, middle);
  assert.deepEqual([defend.monsterHp, defend.playerHp], [50, 90]);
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
