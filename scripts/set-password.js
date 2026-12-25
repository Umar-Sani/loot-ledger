// Sets a new password for a player who forgot theirs: npm run password -- <username>
// Only the bcrypt hash is stored, so an old password can be replaced but never shown.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setPassword } from '../server/services/accounts.js';
import { pool } from '../server/db/postgres.js';

const username = process.argv[2];
// Typed characters go to an output that shows nothing.
const hidden = new Writable({ write: (chunk, encoding, done) => done() });
const input = createInterface({ input: process.stdin, output: hidden, terminal: process.stdin.isTTY });
const lines = input[Symbol.asyncIterator]();

async function ask(question) {
  process.stdout.write(question);
  const { value = '' } = await lines.next();
  process.stdout.write('\n');
  return value;
}

try {
  if (!username) throw new Error('Add the username: npm run password -- <username>');
  const password = await ask(`New password for ${username} (nothing shows while you type): `);
  if (password !== await ask('Type it again: ')) throw new Error('The two passwords are different');
  await setPassword(username, password);
  console.log('Password changed. You can log in now.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  input.close();
  await pool.end();
}
