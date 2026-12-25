// Reports. PostgreSQL answers questions about players and trades,
// MongoDB answers questions about battles.
import { combatLogs } from '../db/mongo.js';
import { query } from '../db/postgres.js';
import { refreshPriceStats } from './market.js';
import { withTemplates } from './templates.js';

export async function getLeaderboard() {
  return (await query('SELECT * FROM leaderboard ORDER BY rank, name LIMIT 20')).rows;
}

async function priceStats() {
  await refreshPriceStats();
  const { rows } = await query('SELECT * FROM item_price_stats ORDER BY times_sold DESC, template_id LIMIT 10');
  return withTemplates(rows);
}

// Window function: compares each sale with the average of that item's last 5 sales.
async function recentSales() {
  const { rows } = await query(
    `SELECT id, template_id, price, moving_average FROM (
       SELECT t.id, i.template_id, t.price, t.traded_at,
              ROUND(AVG(t.price) OVER (
                PARTITION BY i.template_id ORDER BY t.traded_at, t.id
                ROWS BETWEEN 4 PRECEDING AND CURRENT ROW), 1)::FLOAT AS moving_average
       FROM trades t JOIN item_instances i ON i.id = t.item_id
     ) sales
     ORDER BY traded_at DESC, id DESC LIMIT 10`);
  return withTemplates(rows);
}

// Win rate and battle length for each monster, deadliest first.
export const monsterReport = [
  { $match: { status: { $in: ['won', 'lost'] } } },
  { $group: {
    _id: '$monsterId',
    battles: { $sum: 1 },
    playerWins: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
    averageTurns: { $avg: '$turnNo' },
  } },
  { $lookup: { from: 'monsters', localField: '_id', foreignField: '_id', as: 'monster' } },
  { $project: {
    battles: 1,
    name: { $first: '$monster.name' },
    playersDefeated: { $subtract: ['$battles', '$playerWins'] },
    winRate: { $round: [{ $multiply: [100, { $divide: ['$playerWins', '$battles'] }] }, 0] },
    averageTurns: { $round: ['$averageTurns', 1] },
  } },
  { $sort: { playersDefeated: -1, _id: 1 } },
];

// $unwind turns each embedded turn into its own document, so turns can be counted.
export const actionReport = [
  { $unwind: '$turns' },
  { $group: { _id: '$turns.action', used: { $sum: 1 }, averageDamage: { $avg: '$turns.dealt' } } },
  { $project: { used: 1, averageDamage: { $round: ['$averageDamage', 1] } } },
  { $sort: { used: -1 } },
];

export async function getAnalytics() {
  const [prices, sales, monsterStats, actions] = await Promise.all([
    priceStats(), recentSales(),
    combatLogs.aggregate(monsterReport).toArray(),
    combatLogs.aggregate(actionReport).toArray(),
  ]);
  return { prices, sales, monsters: monsterStats, actions };
}
