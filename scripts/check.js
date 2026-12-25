// Confirms that both databases respond.
import { pool, query } from '../server/db/postgres.js';
import { mongo, mongoClient } from '../server/db/mongo.js';

try {
  const { rows } = await query('SHOW server_version');
  console.log(`PostgreSQL OK (version ${rows[0].server_version})`);
  await mongo.command({ ping: 1 });
  const info = await mongo.admin().serverInfo();
  console.log(`MongoDB OK (version ${info.version})`);
} catch (error) {
  console.error('Check failed:', error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
  await mongoClient.close();
}
