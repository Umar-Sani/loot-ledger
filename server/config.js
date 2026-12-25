// Reads settings from .env. Every other file imports them from here.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// This branch is the simple version. It has its own databases, next to the ones of
// the 3D version, so both games keep their data. Set first, so .env does not change it.
process.env.PG_DATABASE ??= 'loot_ledger_simple';
process.env.MONGO_DATABASE ??= 'loot_ledger_simple';

const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) process.loadEnvFile(envFile);

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing. Run "npm run setup" first.`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '127.0.0.1',
  sessionSecret: required('SESSION_SECRET'),
  postgres: {
    host: required('PG_HOST'),
    port: Number(required('PG_PORT')),
    user: required('PG_USER'),
    password: required('PG_PASSWORD'),
    database: required('PG_DATABASE'),
  },
  mongo: {
    url: required('MONGO_URL'),
    database: required('MONGO_DATABASE'),
  },
};
