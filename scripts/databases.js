// Creates (and optionally first deletes) a pair of databases with the same name.
import pg from 'pg';
import { MongoClient } from 'mongodb';
import { config } from '../server/config.js';
import { applySql } from '../db/sql/apply.js';
import { setupMongo } from '../db/mongo/setup.js';

// Deletes a pair of temporary databases.
export async function dropDatabases({ postgresName, mongoName }) {
  const admin = new pg.Client({ ...config.postgres, database: 'postgres' });
  const mongoClient = new MongoClient(config.mongo.url, { serverSelectionTimeoutMS: 5000 });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${pg.escapeIdentifier(postgresName)} WITH (FORCE)`);
    await mongoClient.db(mongoName).dropDatabase();
  } finally {
    await admin.end();
    await mongoClient.close();
  }
}

export async function prepareDatabases({ postgresName, mongoName, reset = false }) {
  // CREATE and DROP DATABASE must run from a different database.
  const admin = new pg.Client({ ...config.postgres, database: 'postgres' });
  await admin.connect();
  try {
    const name = pg.escapeIdentifier(postgresName);
    if (reset) await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    const { rowCount } = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [postgresName]);
    if (!rowCount) await admin.query(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ ...config.postgres, database: postgresName });
  await client.connect();
  try {
    await applySql(client);
  } finally {
    await client.end();
  }

  const mongoClient = new MongoClient(config.mongo.url, { serverSelectionTimeoutMS: 5000 });
  try {
    const db = mongoClient.db(mongoName);
    if (reset) await db.dropDatabase();
    await setupMongo(db);
  } finally {
    await mongoClient.close();
  }
}
