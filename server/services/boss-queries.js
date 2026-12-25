// The Query Lich attacks by running real database queries about the player.
// The answer decides how hard it hits, and the browser shows the query and result.
//
// They can only read: each SQL query runs in a READ ONLY transaction, as the
// "analyst" role from db/sql/05_roles.sql, which cannot see passwords. The texts
// are fixed here, and the player's id is a parameter.
import { combatLogs, itemTemplates, monsters } from '../db/mongo.js';
import { transaction } from '../db/postgres.js';

const limit = (value, min, max) => Math.min(max, Math.max(min, value));
const count = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;

const raiseFallen = (userId) => [
  { $match: { userId, status: 'won' } },
  { $group: { _id: '$monsterId', defeated: { $sum: 1 } } },
  { $sort: { defeated: -1, _id: 1 } },
  { $limit: 1 },
];
const bestHealth = (battleId) => [
  { $match: { _id: battleId } },
  // enemyHp lists every enemy's health after a turn. The Lich is the first.
  { $project: { _id: 0, best: { $max: { $map: {
    input: { $slice: ['$turns', -4] }, as: 'turn', in: { $first: '$$turn.enemyHp' } } } } } },
];

export const bossQueries = {
  count_items: {
    name: 'COUNT of the Hoarder',
    sql: `SELECT count(*)::int AS items
FROM item_instances
WHERE owner_id = $1 AND consumed_at IS NULL`,
    judge: ([{ items }]) => ({ multiplier: 0.9 + items * 0.02, answer: count(items, 'item'),
      reason: 'The more you carry, the harder it hits' }),
  },
  sum_gold: {
    name: 'SUM of All Spending',
    sql: `SELECT COALESCE(sum(-delta), 0)::int AS spent
FROM gold_ledger
WHERE user_id = $1 AND delta < 0`,
    judge: ([{ spent }]) => ({ multiplier: 0.9 + spent / 2500, answer: `${spent.toLocaleString('en')} gold spent`,
      reason: 'Your own ledger turns against you' }),
  },
  your_weapon: {
    name: 'SELECT Your Weapon',
    sql: `SELECT template_id, enhancement
FROM item_instances
WHERE owner_id = $1 AND equipped_slot = 'weapon'`,
    async judge([row]) {
      if (!row) return { multiplier: 0.8, answer: '0 rows', reason: 'You hold no weapon to steal' };
      const template = await itemTemplates.findOne({ _id: row.template_id });
      return { multiplier: 1 + template.damage * 0.015 + row.enhancement * 0.04, weapon: template._id,
        answer: template.name + (row.enhancement ? ` +${row.enhancement}` : ''), reason: 'It copies the weapon in your hand' };
    },
  },
  rank_players: {
    name: 'RANK() Judgement',
    sql: `SELECT rank::int
FROM (SELECT user_id, RANK() OVER (ORDER BY level DESC, xp DESC, wins DESC)
      FROM characters) ranked
WHERE user_id = $1`,
    judge: ([{ rank }]) => ({ multiplier: 1.6 - rank * 0.1, answer: `rank ${rank}`,
      reason: 'The higher your rank, the heavier the judgement' }),
  },
  cross_join: {
    name: 'CROSS JOIN Barrage',
    sql: `SELECT i.id, copy.n
FROM item_instances i CROSS JOIN generate_series(1, 2) AS copy(n)
WHERE i.owner_id = $1 AND i.equipped_slot IS NOT NULL`,
    judge: (rows) => ({ multiplier: 0.7 + rows.length * 0.12, hits: Math.max(1, rows.length), answer: count(rows.length, 'row'),
      reason: 'One bolt for every row' }),
  },
  raise_fallen: {
    name: '$group of the Fallen',
    pipeline: ({ userId }) => raiseFallen(userId),
    async judge([group]) {
      if (!group) return { multiplier: 0.8, answer: '0 documents', reason: 'You have defeated nobody yet' };
      const monster = await monsters.findOne({ _id: group._id });
      return { multiplier: 1 + group.defeated * 0.02, ghost: group._id,
        answer: `${monster?.name ?? group._id}, defeated ${count(group.defeated, 'time')}`, reason: 'The monster you beat most returns' };
    },
  },
  rollback: {
    name: 'ROLLBACK',
    pipeline: ({ _id }) => bestHealth(_id),
    judge: ([log], { enemies: [lich] }) => ({ restoreTo: Math.max(log?.best ?? 0, lich.hp),
      answer: `${log?.best ?? lich.hp} health`, reason: 'It returns to its best health from the last 4 turns' }),
  },
};

export async function runBossQuery(id, battle) {
  const { name, sql, pipeline, judge } = bossQueries[id];
  // Only the query itself is timed, not the wait for a connection.
  let milliseconds;
  const timed = async (run) => {
    const started = performance.now();
    const answer = await run();
    milliseconds = Number((performance.now() - started).toFixed(1));
    return answer;
  };
  let rows;
  if (sql) {
    rows = await transaction(async (client) => {
      await client.query('SET TRANSACTION READ ONLY');
      await client.query('SET LOCAL ROLE analyst');
      await client.query("SET LOCAL statement_timeout = '2s'");
      return (await timed(() => client.query(sql, [battle.userId]))).rows;
    });
  } else rows = await timed(() => combatLogs.aggregate(pipeline(battle)).toArray());

  const result = await judge(rows, battle);
  if (result.multiplier) result.multiplier = Number(limit(result.multiplier, 0.8, 1.6).toFixed(2));
  return { id, name, milliseconds, ...result,
    database: sql ? 'PostgreSQL' : 'MongoDB',
    text: sql ? sql.replace('$1', battle.userId) : `db.combat_logs.aggregate(${showPipeline(pipeline(battle))})` };
}

const showPipeline = (stages) => `[\n${stages.map((stage) => `  ${JSON.stringify(stage)}`).join(',\n')}\n]`;
