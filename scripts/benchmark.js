// Measures queries before and after indexing, on a large generated dataset.
// Uses temporary databases and writes docs/benchmark-results.md.
import { readFileSync, writeFileSync } from 'node:fs';
import pg from 'pg';
import { MongoClient } from 'mongodb';
import { config } from '../server/config.js';
import { createIndexes } from '../db/mongo/setup.js';
import { dropDatabases, prepareDatabases } from './databases.js';

const TRADES = 200_000;
const LOGS = 100_000;
const RUNS = 7;
const PLAYERS = 2000;
const names = { postgresName: 'loot_ledger_bench', mongoName: 'loot_ledger_bench' };
const file = (path) => new URL(path, import.meta.url);

const sqlQueries = {
  "A player's latest 20 purchases":
    'SELECT * FROM trades WHERE buyer_id = 42 ORDER BY traded_at DESC LIMIT 20',
  'Newest 50 active listings':
    "SELECT * FROM listings WHERE status = 'active' ORDER BY created_at DESC LIMIT 50",
  'Sales history of one item':
    'SELECT * FROM trades WHERE item_id = 42',
};
const indexNames = ['item_owner_idx', 'listing_active_idx', 'listing_price_idx', 'listing_seller_idx', 'trade_buyer_idx', 'trade_seller_idx',
  'trade_item_idx', 'ledger_user_idx'];

const median = (numbers) => [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];

// Lists the scan types in a PostgreSQL plan, such as "Seq Scan".
const scans = (plan) => [...(plan['Node Type'].includes('Scan') ? [plan['Node Type']] : []),
  ...(plan.Plans ?? []).flatMap(scans)];

async function measureSql(client) {
  const results = {};
  for (const [name, sql] of Object.entries(sqlQueries)) {
    const times = [];
    let plan;
    for (let run = 0; run < RUNS; run += 1) {
      const { rows } = await client.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`);
      [plan] = rows[0]['QUERY PLAN'];
      times.push(plan['Execution Time']);
    }
    results[name] = { ms: median(times), how: [...new Set(scans(plan.Plan))].join(', ') };
  }
  return results;
}

async function measureMongo(logs) {
  const times = [];
  let explained;
  const cursor = () => logs.find({ userId: 42 }).sort({ startedAt: -1 }).limit(10);
  for (let run = 0; run < RUNS; run += 1) {
    const start = performance.now();
    await cursor().toArray();
    times.push(performance.now() - start);
    explained = await cursor().explain('executionStats');
  }
  const stage = JSON.stringify(explained.queryPlanner.winningPlan).includes('IXSCAN') ? 'IXSCAN' : 'COLLSCAN';
  return { "A player's latest 10 battles":
    { ms: median(times), how: `${stage}, ${explained.executionStats.totalDocsExamined.toLocaleString('en')} documents read` } };
}

console.log('Creating temporary databases...');
await prepareDatabases({ ...names, reset: true });
const client = new pg.Client({ ...config.postgres, database: names.postgresName });
const mongoClient = new MongoClient(config.mongo.url);
try {
  await client.connect();
  const logs = mongoClient.db(names.mongoName).collection('combat_logs');

  console.log(`Generating ${TRADES.toLocaleString('en')} trades and ${LOGS.toLocaleString('en')} battles...`);
  for (const index of indexNames) await client.query(`DROP INDEX ${index}`);
  await client.query(`
    SELECT setseed(0.42);
    INSERT INTO users (username, password_hash) SELECT 'player_' || n, 'x' FROM generate_series(1, ${PLAYERS}) n;
    INSERT INTO item_instances (template_id, owner_id)
      SELECT 'iron_sword', 1 + n % ${PLAYERS} FROM generate_series(1, 20000) n;
    INSERT INTO listings (item_id, seller_id, price, status, created_at, closed_at)
      SELECT 1 + n % 20000, 1 + floor(random() * ${PLAYERS})::int, 1 + floor(random() * 500)::int, 'sold',
             now() - random() * interval '365 days', now()
      FROM generate_series(1, ${TRADES}) n;
    INSERT INTO trades (listing_id, item_id, buyer_id, seller_id, price, traded_at)
      SELECT id, item_id, 1 + (seller_id + floor(random() * ${PLAYERS - 1})::int) % ${PLAYERS}, seller_id, price, created_at
      FROM listings;
    INSERT INTO listings (item_id, seller_id, price, created_at)
      SELECT n, 1 + n % ${PLAYERS}, 100, now() - random() * interval '7 days' FROM generate_series(1, 500) n;
    ANALYZE;`);

  await logs.dropIndexes();
  const monsterIds = ['goblin', 'wolf', 'skeleton', 'orc', 'dragon'];
  for (let batch = 0; batch < LOGS; batch += 10_000) {
    await logs.insertMany(Array.from({ length: 10_000 }, (_, i) => {
      const n = batch + i;
      const won = n % 3 !== 0;
      return {
        userId: 1 + (n * 7919) % PLAYERS, monsterId: monsterIds[n % 5], status: won ? 'won' : 'lost',
        playerHp: won ? 40 : 0, playerMaxHp: 100, enemies: [{ monsterId: monsterIds[n % 5], hp: won ? 0 : 20, maxHp: 60 }], turnNo: 5,
        turns: Array.from({ length: 5 }, (_, t) => ({ n: t + 1, action: 'attack', dealt: 12, taken: 9 })),
        reward: { gold: 10, xp: 30, loot: [] }, settled: true,
        startedAt: new Date(Date.UTC(2026, 0, 1) + n * 60_000),
      };
    }));
  }

  console.log('Measuring without indexes...');
  const before = { ...(await measureSql(client)), ...(await measureMongo(logs)) };
  await client.query(readFileSync(file('../db/sql/04_indexes.sql'), 'utf8'));
  await client.query('ANALYZE');
  await createIndexes(mongoClient.db(names.mongoName));
  console.log('Measuring with indexes...\n');
  const after = { ...(await measureSql(client)), ...(await measureMongo(logs)) };

  const rows = Object.keys(before).map((name) => ({
    Query: name,
    'Before (ms)': before[name].ms.toFixed(2),
    'After (ms)': after[name].ms.toFixed(2),
    'Times faster': (before[name].ms / after[name].ms).toFixed(0),
    'Before: how': before[name].how,
    'After: how': after[name].how,
  }));
  console.table(rows);

  const columns = Object.keys(rows[0]);
  writeFileSync(file('../docs/benchmark-results.md'), `# Index benchmark

Dataset: ${TRADES.toLocaleString('en')} trades, ${(TRADES + 500).toLocaleString('en')} listings (500 active) and ${LOGS.toLocaleString('en')} battles.
Each time is the median of ${RUNS} runs. PostgreSQL times come from \`EXPLAIN ANALYZE\`.
MongoDB times are measured from Node.js, so they include the trip to the server.

Created by \`npm run benchmark\`. Running it again replaces this file, and times vary between computers.

| ${columns.join(' | ')} |
|${columns.map(() => '---').join('|')}|
${rows.map((row) => `| ${Object.values(row).join(' | ')} |`).join('\n')}

"Seq Scan" and "COLLSCAN" mean the database read everything. "Index Scan", "Bitmap" scans and "IXSCAN" mean it used an index to go straight to the matching data.

The active listings query was already quick "before" because the unique index that allows only one active listing per item also skips sold listings. The extra index only saves sorting them by date.

The queries are in \`scripts/benchmark.js\` and the indexes in \`db/sql/04_indexes.sql\` and \`db/mongo/setup.js\`.
`);
  console.log('Saved to docs/benchmark-results.md');
} finally {
  await client.end();
  await mongoClient.close();
  await dropDatabases(names);
}
