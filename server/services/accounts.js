// Registration and login.
import bcrypt from 'bcryptjs';
import { query, transaction } from '../db/postgres.js';
import { GameError } from '../errors.js';

const STARTING_GOLD = 100;

function checkPassword(password) {
  // bcrypt ignores everything after 72 bytes, so longer passwords are refused.
  if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password) > 72) {
    throw new GameError(400, 'Password must be 8-72 characters');
  }
}

export async function register({ username, password, characterName }) {
  if (typeof username !== 'string' || !/^[A-Za-z0-9_]{3,20}$/.test(username)) {
    throw new GameError(400, 'Username must be 3-20 letters, numbers or underscores');
  }
  checkPassword(password);
  const name = typeof characterName === 'string' ? characterName.trim() : '';
  if (name.length < 3 || name.length > 20) {
    throw new GameError(400, 'Character name must be 3-20 characters');
  }
  const passwordHash = await bcrypt.hash(password, 10);

  try {
    // One transaction: nobody ends up with an account but no wallet.
    return await transaction(async (client) => {
      const { rows } = await client.query(
        'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id', [username, passwordHash]);
      const userId = rows[0].id;
      await client.query('INSERT INTO characters (user_id, name) VALUES ($1, $2)', [userId, name]);
      await client.query("SELECT set_config('app.gold_reason', 'starting gold', true)");
      await client.query('INSERT INTO wallets (user_id, gold) VALUES ($1, $2)', [userId, STARTING_GOLD]);
      await client.query(
        `INSERT INTO item_instances (owner_id, template_id, equipped_slot)
         VALUES ($1, 'wooden_sword', 'weapon'), ($1, 'health_potion', NULL), ($1, 'health_potion', NULL)`,
        [userId]);
      return userId;
    });
  } catch (error) {
    if (error.code === '23505') throw new GameError(409, 'That username is taken');
    throw error;
  }
}

export async function login({ username, password }) {
  if (typeof username !== 'string' || typeof password !== 'string') {
    throw new GameError(400, 'Enter a username and password');
  }
  const { rows } = await query(
    'SELECT id, password_hash FROM users WHERE lower(username) = lower($1)', [username]);
  const valid = rows[0] && await bcrypt.compare(password, rows[0].password_hash);
  if (!valid) throw new GameError(401, 'Wrong username or password');
  return rows[0].id;
}

// Used only by scripts/set-password.js, on the computer that runs the game.
export async function setPassword(username, password) {
  checkPassword(password);
  const { rowCount } = await query('UPDATE users SET password_hash = $2 WHERE lower(username) = lower($1)',
    [username, await bcrypt.hash(password, 10)]);
  if (!rowCount) throw new GameError(404, 'There is no player with that username');
}
