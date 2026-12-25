import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { defeatedSpawns, monsters, playerState, spawnPoints, startApp } from './helpers.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('every spawn point has a real monster and is inside the world', async () => {
  const ids = new Set((await monsters.find().toArray()).map((monster) => monster._id));
  const spawns = await spawnPoints.find().toArray();
  assert.equal(new Set(spawns.map((spawn) => spawn.monsterId)).size, 6);
  for (const spawn of spawns) {
    assert.ok(ids.has(spawn.monsterId));
    assert.ok(Math.abs(spawn.x) < 90 && Math.abs(spawn.z) < 90);
  }
});

test('the position is remembered, and nonsense is refused', async () => {
  const send = await app.player('walker');
  assert.equal((await send('GET', '/world')).body.position, null);
  assert.equal((await send('PUT', '/position', { x: 12.5, z: -30 })).status, 200);
  assert.deepEqual((await send('GET', '/world')).body.position, { x: 12.5, z: -30 });
  for (const bad of [{ x: 500, z: 0 }, { x: '1', z: 0 }, { x: 1 }, {}]) {
    assert.equal((await send('PUT', '/position', bad)).status, 400);
  }
});

test('settings are saved one at a time and do not disturb the position', async () => {
  const send = await app.player('tweaker');
  await send('PUT', '/position', { x: 1, z: 2 });
  assert.equal((await send('PUT', '/settings', { quality: 'low' })).status, 200);
  assert.equal((await send('PUT', '/settings', { cameraShake: false, hero: 'Mage' })).status, 200);
  const { settings, position } = (await send('GET', '/world')).body;
  assert.deepEqual(settings, { effectsVolume: 0.6, musicVolume: 0.3, quality: 'low', cameraShake: false, hero: 'Mage' });
  assert.deepEqual(position, { x: 1, z: 2 });
  for (const bad of [{ quality: 'ultra' }, { effectsVolume: 5 }, { admin: true }, { constructor: 1 }, {}]) {
    assert.equal((await send('PUT', '/settings', bad)).status, 400);
  }
  assert.equal(await playerState.countDocuments({ _id: send.id }), 1);
});

test('the TTL index exists and expires records at their own time', async () => {
  const ttl = (await defeatedSpawns.indexes()).find((index) => index.name === 'expire');
  assert.equal(ttl.expireAfterSeconds, 0);
});
