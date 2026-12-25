// Gives every test file its own temporary databases. Tests never touch the real
// game, and the files can run at the same time.
import { basename } from 'node:path';

const name = `loot_ledger_test_${basename(process.argv[1]).split('.')[0]}`;
process.env.PG_DATABASE = name;
process.env.MONGO_DATABASE = name;

const { dropDatabases, prepareDatabases } = await import('../scripts/databases.js');
export const { pool, query, transaction } = await import('../server/db/postgres.js');
export const { mongo, mongoClient, combatLogs, defeatedSpawns, duels, itemTemplates, monsters, playerState, spawnPoints } = await import('../server/db/mongo.js');

export const resetDatabases = () => prepareDatabases({
  postgresName: name, mongoName: name, reset: true,
});

export async function closeDatabases() {
  await pool.end();
  await mongoClient.close();
  await dropDatabases({ postgresName: name, mongoName: name });
}

// Adds a player directly in SQL.
export async function addUser(username, gold = 100) {
  const { rows } = await query("INSERT INTO users (username, password_hash) VALUES ($1, 'x') RETURNING id", [username]);
  await query('INSERT INTO wallets VALUES ($1, $2)', [rows[0].id, gold]);
  await query('INSERT INTO characters (user_id, name) VALUES ($1, $2)', [rows[0].id, username]);
  return rows[0].id;
}

export async function addItem(ownerId, templateId = 'iron_sword') {
  const { rows } = await query(
    'INSERT INTO item_instances (owner_id, template_id) VALUES ($1, $2) RETURNING id', [ownerId, templateId]);
  return rows[0].id;
}

export async function addListing(sellerId, price, templateId) {
  const itemId = await addItem(sellerId, templateId);
  const { rows } = await query(
    'INSERT INTO listings (item_id, seller_id, price) VALUES ($1, $2, $3) RETURNING id', [itemId, sellerId, price]);
  return { itemId, listingId: rows[0].id };
}

export const goldOf = async (userId) =>
  (await query('SELECT gold FROM wallets WHERE user_id = $1', [userId])).rows[0].gold;

// Every wallet must equal the sum of its ledger rows.
export const ledgerMismatches = async () => (await query(`
  SELECT w.user_id FROM wallets w LEFT JOIN gold_ledger g USING (user_id)
  GROUP BY w.user_id, w.gold HAVING w.gold <> COALESCE(SUM(g.delta), 0)`)).rows;

// Starts the real app on a free port. player() registers someone and returns
// a function for sending requests as them.
export async function startApp() {
  await resetDatabases();
  const { createApp } = await import('../server/app.js');
  const server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  function visitor() {
    let cookie = '';
    return async (method, path, body) => {
      const response = await fetch(base + path, {
        method,
        headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) cookie = setCookie.split(';')[0];
      return { status: response.status, body: await response.json() };
    };
  }

  async function player(username) {
    const send = visitor();
    const { status } = await send('POST', '/register', { username, password: 'password123', characterName: username });
    if (status !== 201) throw new Error(`Could not register ${username}`);
    send.id = (await query('SELECT id FROM users WHERE username = $1', [username])).rows[0].id;
    return send;
  }

  async function stop() {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await closeDatabases();
  }
  return { player, visitor, stop };
}
