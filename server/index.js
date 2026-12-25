import { config } from './config.js';
import { createApp } from './app.js';
import { query } from './db/postgres.js';
import { mongo } from './db/mongo.js';
import { settlePending } from './services/battles.js';

try {
  await query('SELECT 1 FROM users LIMIT 1');
  await mongo.command({ ping: 1 });
} catch (error) {
  console.error(`A database is not ready: ${error.message}\nRun "npm run setup" and try again.`);
  process.exit(1);
}

// Pay out battles that were interrupted by a crash, now and once a minute.
const settle = () => settlePending().catch((error) => console.error('Settling failed:', error.message));
await settle();
setInterval(settle, 60_000);

const server = createApp().listen(config.port, config.host, (error) => {
  if (error) {
    console.error(`Could not start: ${error.message}`);
    process.exit(1);
  }
  console.log(`LootLedger is running at http://localhost:${server.address().port}`);
});
