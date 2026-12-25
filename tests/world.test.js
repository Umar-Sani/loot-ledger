import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { defeatedSpawns, monsters, playerState, spawnPoints, startApp } from './helpers.js';
import { AREAS, SEED, SIZE, START } from '../public/js/world/map.js';
import { generateWorld } from '../public/js/world/worldgen.js';

let app;
before(async () => { app = await startApp(); });
after(() => app.stop());

test('the database holds exactly the spawn points of the generated world', async () => {
  const saved = await spawnPoints.find().sort({ _id: 1 }).toArray();
  const { spawns } = generateWorld();
  assert.deepEqual(saved, spawns.sort((a, b) => (a._id < b._id ? -1 : 1)));

  const known = new Set((await monsters.find().toArray()).map((monster) => monster._id));
  const used = new Set(saved.flatMap((spawn) => [spawn.monsterId, ...(spawn.helpers ?? [])]));
  assert.deepEqual([...used].filter((id) => !known.has(id)), []);
  assert.equal(used.size, known.size); // every monster lives somewhere
  assert.ok(saved.some((spawn) => spawn.helpers));
  assert.ok(saved.every((spawn) => (spawn.helpers ?? []).length <= 3));
});

test('the same seed gives the same world, and another seed another world', () => {
  const places = (seed) => JSON.stringify(generateWorld(seed).objects);
  assert.equal(places(5), places(5));
  assert.notEqual(places(5), places(6));
});

// Walks over the whole map in steps of half a unit, like water filling a bath.
function reachable({ solid }) {
  const width = SIZE * 4 + 1;
  const cell = (x, z) => Math.round((x + SIZE) * 2) * width + Math.round((z + SIZE) * 2);
  const closed = new Uint8Array(width * width);
  for (const { x, z, radius } of solid) {
    const reach = radius + 0.4; // the hero's own size
    for (let dx = -Math.ceil(reach); dx <= reach + 1; dx += 0.5) {
      for (let dz = -Math.ceil(reach); dz <= reach + 1; dz += 0.5) {
        const [px, pz] = [Math.round((x + dx) * 2) / 2, Math.round((z + dz) * 2) / 2];
        if (Math.max(Math.abs(px), Math.abs(pz)) <= SIZE && Math.hypot(px - x, pz - z) < reach) closed[cell(px, pz)] = 1;
      }
    }
  }
  const todo = [[START.x, START.z]];
  while (todo.length) {
    const [x, z] = todo.pop();
    if (Math.max(Math.abs(x), Math.abs(z)) > SIZE || closed[cell(x, z)]) continue;
    closed[cell(x, z)] = 2;
    todo.push([x + 0.5, z], [x - 0.5, z], [x, z + 0.5], [x, z - 0.5]);
  }
  return ({ x, z }) => closed[cell(x, z)] === 2;
}

test('in any world, every area has its boss and every monster can be reached on foot', () => {
  for (const seed of [SEED, 1, 2, 3, 4]) {
    const world = generateWorld(seed);
    const canReach = reachable(world);
    for (const [area, { boss }] of Object.entries(AREAS)) {
      if (boss) assert.ok(world.spawns.some((spawn) => spawn.area === area && spawn.monsterId === boss), `${boss} in world ${seed}`);
    }
    for (const spawn of world.spawns) {
      assert.equal(world.areaAt(spawn.x, spawn.z), spawn.area);
      assert.ok(canReach(spawn), `${spawn._id} in world ${seed}`);
    }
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
