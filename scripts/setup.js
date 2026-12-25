// Prepares everything: .env, the PostgreSQL container, tables and game data.
//   npm run setup   creates whatever is missing and keeps existing data
//   npm run reset   deletes the game's data and starts again
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const envFile = `${root}/.env`;

if (!existsSync(envFile)) {
  const text = readFileSync(`${root}/.env.example`, 'utf8')
    .replace(/change_me/g, () => randomBytes(24).toString('hex'));
  writeFileSync(envFile, text);
  console.log('Created .env with random secrets');
}

console.log('Starting PostgreSQL...');
execFileSync('docker', ['compose', 'up', '-d', '--wait'], { cwd: root, stdio: 'inherit' });

// Imported late because config.js needs the .env file created above.
const { config } = await import('../server/config.js');
const { prepareDatabases } = await import('./databases.js');
const reset = process.argv.includes('--reset');

console.log(reset ? 'Deleting and rebuilding game data...' : 'Creating tables and game data...');
await prepareDatabases({
  postgresName: config.postgres.database, mongoName: config.mongo.database, reset,
});

console.log('Setup complete. Start the game with "npm start".');
