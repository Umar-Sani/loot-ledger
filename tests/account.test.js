import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { addItem, query, startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('a new player gets 100 gold, a sword and two potions', async () => {
  const send = await app.player('newbie');
  const me = (await send('GET', '/me')).body;
  assert.equal(me.gold, 100);
  assert.equal(me.weapon.name, 'Wooden Sword');
  assert.equal(me.totalAttack, 13);
  assert.equal(me.password_hash, undefined);
  const items = (await send('GET', '/inventory')).body.map((item) => item.template._id);
  assert.deepEqual(items.sort(), ['health_potion', 'health_potion', 'wooden_sword']);
  const ledger = (await send('GET', '/ledger')).body;
  assert.equal(ledger[0].reason, 'starting gold');
});

test('login checks the password, and logout ends the session', async () => {
  await app.player('Returning');
  const send = app.visitor();
  assert.equal((await send('GET', '/me')).status, 401);
  assert.equal((await send('POST', '/login', { username: 'returning', password: 'wrong' })).status, 401);
  assert.equal((await send('POST', '/login', { username: 'returning', password: 'password123' })).status, 200);
  assert.equal((await send('GET', '/me')).status, 200);
  await send('POST', '/logout');
  assert.equal((await send('GET', '/me')).status, 401);
});

test('bad or duplicate registrations leave nothing behind', async () => {
  const send = app.visitor();
  const details = { username: 'taken', password: 'password123', characterName: 'Hero' };
  assert.equal((await send('POST', '/register', details)).status, 201);
  assert.equal((await send('POST', '/register', { ...details, username: 'TAKEN' })).status, 409);
  assert.equal((await send('POST', '/register', { ...details, username: 'x' })).status, 400);
  assert.equal((await send('POST', '/register', { ...details, username: 'short', password: '123' })).status, 400);
  assert.equal((await send('POST', '/register')).status, 400);
  const { rows } = await query('SELECT (SELECT count(*) FROM users) = (SELECT count(*) FROM wallets) AS same');
  assert.equal(rows[0].same, true);
});

test('equipping replaces the old weapon, and only works on your own gear', async () => {
  const send = await app.player('fighter');
  const other = await app.player('stranger');
  const sword = await addItem(send.id, 'iron_sword');
  assert.equal((await other('POST', `/items/${sword}/equip`)).status, 404);
  assert.equal((await send('POST', `/items/${sword}/equip`)).status, 200);
  const me = (await send('GET', '/me')).body;
  assert.equal(me.weapon.name, 'Iron Sword');
  const items = (await send('GET', '/inventory')).body;
  assert.equal(items.filter((item) => item.equipped_slot).length, 1);
  const potion = items.find((item) => item.template.type === 'potion');
  assert.equal((await send('POST', `/items/${potion.id}/equip`)).status, 400);
  assert.equal((await send('POST', `/items/${sword}/unequip`)).status, 200);
  assert.equal((await send('GET', '/me')).body.weapon, null);
  assert.equal((await send('POST', '/items/abc/equip')).status, 400);
});

test('the password command replaces a forgotten password', async () => {
  await app.player('Forgetful');
  const run = (username, ...typed) => new Promise((resolve) => {
    const command = execFile(process.execPath, ['scripts/set-password.js', username],
      (error, stdout, stderr) => resolve({ status: error?.code ?? 0, stdout, stderr }));
    command.stdin.end(`${typed.join('\n')}\n`);
  });

  assert.match((await run('forgetful', 'brand-new-1', 'brand-new-2')).stderr, /different/);
  assert.match((await run('forgetful', 'short', 'short')).stderr, /8-72/);
  assert.match((await run('nobody', 'brand-new-1', 'brand-new-1')).stderr, /no player/);
  const changed = await run('forgetful', 'brand-new-1', 'brand-new-1');
  assert.equal(changed.status, 0, changed.stderr);
  assert.doesNotMatch(changed.stdout, /brand-new/);

  const login = (password) => app.visitor()('POST', '/login', { username: 'Forgetful', password });
  assert.equal((await login('brand-new-1')).status, 200);
  assert.equal((await login('brand-new-2')).status, 401);
});
