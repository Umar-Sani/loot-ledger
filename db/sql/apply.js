// Runs the numbered .sql files in order.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('.', import.meta.url));

export async function applySql(client) {
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.sql')).sort()) {
    await client.query(readFileSync(`${folder}/${file}`, 'utf8'));
  }
}
