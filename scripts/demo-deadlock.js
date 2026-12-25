// DEMO: why buy_listing locks wallets in a fixed order.
// Uses a temporary database, so the real game is not touched.
import pg from 'pg';
import { config } from '../server/config.js';
import { dropDatabases, prepareDatabases } from './databases.js';

const names = { postgresName: 'loot_ledger_demo', mongoName: 'loot_ledger_demo' };
await prepareDatabases({ ...names, reset: true });
const connect = async () => {
  const client = new pg.Client({ ...config.postgres, database: names.postgresName });
  await client.connect();
  return client;
};
const [a, b] = [await connect(), await connect()];
const lock = (client, id) => client.query('SELECT 1 FROM wallets WHERE user_id = $1 FOR UPDATE', [id]);

try {
  await a.query("INSERT INTO users (username, password_hash) VALUES ('alice', 'x'), ('bob', 'x')");
  await a.query('INSERT INTO wallets VALUES (1, 100), (2, 100)');

  console.log('WRONG: each transaction locks its own wallet first.');
  await Promise.all([a.query('BEGIN'), b.query('BEGIN')]);
  await lock(a, 1);
  console.log('  A locked wallet 1');
  await lock(b, 2);
  console.log('  B locked wallet 2');
  console.log('  Now A wants wallet 2 and B wants wallet 1. Each waits for the other...');
  // Whichever finishes must release its locks, or the other would keep waiting.
  const finish = async (name, client, id) => {
    try {
      await lock(client, id);
      await client.query('COMMIT');
      console.log(`  ${name} finished`);
    } catch (error) {
      await client.query('ROLLBACK');
      console.log(`  ${name} was cancelled by PostgreSQL: ${error.message} (code ${error.code})`);
    }
  };
  await Promise.all([finish('A', a, 2), finish('B', b, 1)]);

  console.log('\nRIGHT: both lock wallet 1 first, then wallet 2.');
  const inOrder = async (name, client) => {
    await client.query('BEGIN');
    await lock(client, 1);
    await lock(client, 2);
    await client.query('COMMIT');
    console.log(`  ${name} finished`);
  };
  await Promise.all([inOrder('A', a), inOrder('B', b)]);
  console.log('  One simply waited for the other. No deadlock.');
} finally {
  await Promise.all([a.end(), b.end()]);
  await dropDatabases(names);
}
