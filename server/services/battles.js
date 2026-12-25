// Battles live in MongoDB. Their results are paid out in PostgreSQL.
import { ObjectId } from 'mongodb';
import { combatLogs, itemTemplates, monsters } from '../db/mongo.js';
import { query, transaction } from '../db/postgres.js';
import { GameError } from '../errors.js';
import { addXp, chooseIntent, newMonsterState, resolveTurn, rollReward } from '../game/combat.js';
import { bossQueries, runBossQuery } from './boss-queries.js';
import { getCharacter } from './characters.js';
import { lockUsableItem } from './inventory.js';
import { getLivingSpawn, markDefeated } from './world.js';

export const getActiveBattle = (userId) => combatLogs.findOne({ userId, status: 'active' });

// How players start fights: by meeting a living monster in the world.
export async function startBattleAtSpawn(userId, spawnId) {
  const spawn = await getLivingSpawn(userId, spawnId);
  return startBattle(userId, spawn.monsterId, spawn._id);
}

export async function startBattle(userId, monsterId, spawnId = null) {
  const monster = await monsters.findOne({ _id: monsterId });
  if (!monster) throw new GameError(404, 'No such monster');
  const player = await getCharacter(userId);
  const monsterState = newMonsterState(monster);
  const battle = {
    userId, monsterId, spawnId, status: 'active',
    playerHp: player.max_hp, playerMaxHp: player.max_hp,
    monsterHp: monster.hp, monsterMaxHp: monster.hp,
    monsterState, skillCooldown: 0, intent: named(chooseIntent(monster, monster.hp, monsterState)),
    turnNo: 0, turns: [], reward: null, settled: false, startedAt: new Date(),
  };
  try {
    await combatLogs.insertOne(battle); // also fills in battle._id
  } catch (error) {
    // The "one_active_battle" index allows one battle at a time.
    if (error.code === 11000) throw new GameError(409, 'You are already in a battle');
    throw error;
  }
  return battle;
}

// Gives a planned query its display name.
const named = (intent) => (intent?.type === 'query' ? { ...intent, name: bossQueries[intent.id].name } : intent);

export async function takeTurn(userId, battleId, { action, turnNo, itemId }) {
  if (!ObjectId.isValid(battleId)) throw new GameError(400, 'Invalid battle');
  if (!['attack', 'defend', 'potion', 'skill'].includes(action)) throw new GameError(400, 'Invalid action');
  if (!Number.isInteger(turnNo)) throw new GameError(400, 'Invalid turn');

  const battle = await combatLogs.findOne({ _id: new ObjectId(battleId), userId });
  if (!battle) throw new GameError(404, 'Battle not found');
  if (battle.status !== 'active') throw new GameError(409, 'This battle is over');
  if (battle.turnNo !== turnNo) throw new GameError(409, 'That turn was already played');

  const [player, monster, queryResult] = await Promise.all([
    getCharacter(userId), monsters.findOne({ _id: battle.monsterId }),
    battle.intent?.type === 'query' ? runBossQuery(battle.intent.id, battle) : null]);
  if (action === 'skill') {
    if (!player.skill) throw new GameError(400, 'Equip a skill first');
    if (battle.skillCooldown > 0) throw new GameError(409, `That skill is ready in ${battle.skillCooldown} turns`);
  }
  const potion = action === 'potion' ? await usePotion(userId, itemId) : null;

  let updated;
  try {
    const { turn, ...result } = resolveTurn({ battle, player, monster, action, potion, queryResult });
    const { status } = result;
    const changes = { ...result, intent: named(result.intent), turnNo: turn.n };
    if (status !== 'active') {
      changes.finishedAt = new Date();
      changes.reward = status === 'won'
        ? rollReward(monster, Math.random, await isFirstWin(userId, monster)) : { gold: 0, xp: 0, loot: [] };
    }
    // Matches only if turnNo has not moved. If two clicks arrive together, one
    // updates the document and the other finds nothing to update.
    updated = await combatLogs.findOneAndUpdate(
      { _id: battle._id, status: 'active', turnNo },
      { $set: changes, $push: { turns: turn } },
      { returnDocument: 'after' });
    if (!updated) throw new GameError(409, 'That turn was already played');
  } catch (error) {
    if (potion) await returnPotion(itemId);
    throw error;
  }

  if (updated.status !== 'active') {
    try {
      updated.levelsGained = await settleBattle(updated);
      updated.settled = true;
      updated.lootItems = await itemTemplates.find({ _id: { $in: updated.reward.loot } }).toArray();
    } catch (error) {
      // The result is safe in MongoDB, and settlePending() will retry it.
      console.error(`Could not settle battle ${battleId}, will retry:`, error.message);
    }
  }
  return updated;
}

const isFirstWin = async (userId, monster) => Boolean(monster.firstWin)
  && !await combatLogs.findOne({ userId, monsterId: monster._id, status: 'won' }, { projection: { _id: 1 } });

async function usePotion(userId, itemId) {
  if (!Number.isInteger(itemId) || itemId < 1 || itemId > 2147483647) throw new GameError(400, 'Choose a potion');
  return transaction(async (client) => {
    const item = await lockUsableItem(client, userId, itemId);
    const template = await itemTemplates.findOne({ _id: item.template_id });
    if (template?.type !== 'potion') throw new GameError(400, 'That is not a potion');
    await client.query('UPDATE item_instances SET consumed_at = now() WHERE id = $1', [itemId]);
    return template;
  });
}

const returnPotion = (itemId) =>
  query('UPDATE item_instances SET consumed_at = NULL WHERE id = $1', [itemId]);

// Pays out a finished battle. No transaction covers both databases, so this is
// built to be repeated safely:
//   1. MongoDB already holds the result and reward (settled: false).
//   2. PostgreSQL pays it. battle_id is a primary key, so a repeat does nothing.
//   3. MongoDB is marked settled: true.
// If the server stops after step 2, step 2 runs again later and pays nothing.
export async function settleBattle(battle) {
  const { userId, reward, status } = battle;
  const levelsGained = await transaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO battle_results (battle_id, user_id, result, gold, xp)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (battle_id) DO NOTHING`,
      [battle._id.toString(), userId, status, reward.gold, reward.xp]);
    if (!inserted.rowCount) return 0; // already paid

    if (status === 'lost') {
      await client.query('UPDATE characters SET losses = losses + 1 WHERE user_id = $1', [userId]);
      return 0;
    }

    await client.query("SELECT set_config('app.gold_reason', $1, true)", [`defeated ${battle.monsterId}`]);
    await client.query('UPDATE wallets SET gold = gold + $1 WHERE user_id = $2', [reward.gold, userId]);

    const { rows } = await client.query(
      'SELECT level, xp FROM characters WHERE user_id = $1 FOR UPDATE', [userId]);
    const next = addXp(rows[0], reward.xp);
    await client.query(
      `UPDATE characters SET level = $1, xp = $2, wins = wins + 1,
         max_hp = max_hp + 10 * $3::int, attack = attack + 2 * $3::int, defense = defense + $3::int
       WHERE user_id = $4`, [next.level, next.xp, next.levelsGained, userId]);

    await client.query(
      'INSERT INTO item_instances (owner_id, template_id) SELECT $1, unnest($2::text[])',
      [userId, reward.loot]);
    return next.levelsGained;
  });
  if (status === 'won') await markDefeated(battle);
  await combatLogs.updateOne({ _id: battle._id }, { $set: { settled: true } });
  return levelsGained;
}

// Finishes payouts that were interrupted. Runs at startup and every minute.
export async function settlePending() {
  const pending = await combatLogs.find({ settled: false, status: { $in: ['won', 'lost'] } }).toArray();
  for (const battle of pending) {
    try {
      await settleBattle(battle);
    } catch (error) {
      console.error(`Could not settle battle ${battle._id}:`, error.message);
    }
  }
  return pending.length;
}
