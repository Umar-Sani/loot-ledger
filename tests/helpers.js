// Points every test at separate databases, so tests never touch the real game.
process.env.PG_DATABASE = 'loot_ledger_test';
process.env.MONGO_DATABASE = 'loot_ledger_test';

const { prepareDatabases } = await import('../scripts/databases.js');
export const { pool, query, transaction } = await import('../server/db/postgres.js');
export const { mongo, mongoClient, combatLogs, itemTemplates, monsters } = await import('../server/db/mongo.js');

export const resetDatabases = () => prepareDatabases({
  postgresName: 'loot_ledger_test', mongoName: 'loot_ledger_test', reset: true,
});

export async function closeDatabases() {
  await pool.end();
  await mongoClient.close();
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
