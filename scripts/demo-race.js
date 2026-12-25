// DEMO: ten players press "Buy" on the same sword at the same moment.
// Uses a temporary database, so the real game is not touched.
import pg from 'pg';
import { config } from '../server/config.js';
import { dropDatabases, prepareDatabases } from './databases.js';

const names = { postgresName: 'loot_ledger_demo', mongoName: 'loot_ledger_demo' };
await prepareDatabases({ ...names, reset: true });
const pool = new pg.Pool({ ...config.postgres, database: names.postgresName, max: 10 });

try {
  await pool.query(`
    INSERT INTO users (username, password_hash)
      SELECT CASE n WHEN 0 THEN 'seller' ELSE 'buyer_' || n END, 'x' FROM generate_series(0, 10) n;
    INSERT INTO wallets SELECT id, 100 FROM users;
    INSERT INTO item_instances (template_id, owner_id) SELECT 'iron_sword', id FROM users WHERE username = 'seller';
    INSERT INTO listings (item_id, seller_id, price) SELECT id, owner_id, 60 FROM item_instances;`);
  const buyers = (await pool.query("SELECT id, username FROM users WHERE username LIKE 'buyer%' ORDER BY id")).rows;

  console.log('One Iron Sword is for sale at 60 gold. Ten buyers with 100 gold each click Buy together.\n');
  await Promise.all(buyers.map((buyer) => pool.query('SELECT buy_listing(1, $1)', [buyer.id])
    .then(() => console.log(`  ${buyer.username}: BOUGHT IT`))
    .catch((error) => console.log(`  ${buyer.username}: refused (${error.message})`))));

  const { rows } = await pool.query(`
    SELECT u.username, w.gold, count(i.id)::int AS swords FROM users u
    JOIN wallets w ON w.user_id = u.id LEFT JOIN item_instances i ON i.owner_id = u.id
    GROUP BY u.id, w.gold ORDER BY u.id`);
  console.log('\nAfterwards:');
  console.table(rows);
  const total = rows.reduce((sum, row) => sum + row.gold, 0);
  console.log(`Total gold: 1100 before, ${total} after.`);
} finally {
  await pool.end();
  await dropDatabases(names);
}
