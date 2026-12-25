// PostgreSQL connection pool and a transaction helper.
import pg from 'pg';
import { config } from '../config.js';

export const pool = new pg.Pool({ ...config.postgres, max: 20 });

// Without this handler, losing an idle connection would crash the server.
pool.on('error', (error) => console.error('PostgreSQL connection lost:', error.message));

export const query = (text, params) => pool.query(text, params);

// Runs `work` between BEGIN and COMMIT. Any error undoes everything.
export async function transaction(work) {
  const client = await pool.connect();
  let broken;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch((rollbackError) => { broken = rollbackError; });
    throw error;
  } finally {
    client.release(broken); // a broken connection is discarded, not reused
  }
}
