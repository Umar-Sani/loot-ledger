// Creates the collections with validation rules and indexes, then loads game data.
// Safe to run again: existing collections are updated, not replaced.
import { items } from './items.js';
import { monsters } from './monsters.js';
import { spawns } from './spawns.js';

// "Flexible" does not mean "anything goes": the essentials are still checked.
const validators = {
  item_templates: {
    bsonType: 'object',
    required: ['_id', 'name', 'type', 'rarity'],
    properties: {
      name: { bsonType: 'string' },
      type: { enum: ['weapon', 'armor', 'potion', 'skill'] },
      rarity: { enum: ['common', 'uncommon', 'rare', 'legendary'] },
    },
    // Each type must have its own field.
    oneOf: [
      { properties: { type: { enum: ['weapon'] }, damage: { bsonType: 'number', minimum: 1 },
        range: { enum: ['melee', 'ranged', 'magic'] } }, required: ['damage', 'range'] },
      { properties: { type: { enum: ['armor'] }, defense: { bsonType: 'number', minimum: 1 } }, required: ['defense'] },
      { properties: { type: { enum: ['potion'] }, heals: { bsonType: 'number', minimum: 1 } }, required: ['heals'] },
      { properties: { type: { enum: ['skill'] }, power: { bsonType: 'number', minimum: 1 },
        cooldown: { bsonType: 'number', minimum: 1 } }, required: ['power', 'cooldown'] },
    ],
  },
  monsters: {
    bsonType: 'object',
    required: ['_id', 'name', 'level', 'hp', 'attack', 'defense', 'rewards', 'loot'],
    properties: {
      hp: { bsonType: 'number', minimum: 1 },
      loot: { bsonType: 'array', items: { bsonType: 'object', required: ['templateId', 'chance'] } },
    },
  },
  spawn_points: {
    bsonType: 'object',
    required: ['monsterId', 'area', 'x', 'z', 'respawnSeconds'],
    properties: { x: { bsonType: 'number' }, z: { bsonType: 'number' }, respawnSeconds: { bsonType: 'number', minimum: 1 } },
  },
  defeated_spawns: {
    bsonType: 'object',
    required: ['userId', 'spawnId', 'expiresAt'],
    properties: { expiresAt: { bsonType: 'date' } },
  },
  player_state: { bsonType: 'object', required: ['updatedAt'] },
  duels: {
    bsonType: 'object',
    required: ['players', 'status', 'turnNo', 'turns', 'createdAt'],
    properties: {
      players: { bsonType: 'array', minItems: 2, maxItems: 2 }, // the challenger first
      status: { enum: ['invited', 'active', 'finished'] },
    },
  },
  combat_logs: {
    bsonType: 'object',
    required: ['userId', 'monsterId', 'status', 'playerHp', 'enemies', 'turnNo', 'turns', 'settled', 'startedAt'],
    properties: {
      status: { enum: ['active', 'won', 'lost'] },
      playerHp: { bsonType: 'number', minimum: 0 },
      // One enemy, or up to four in a horde.
      enemies: { bsonType: 'array', minItems: 1, maxItems: 4,
        items: { bsonType: 'object', required: ['monsterId', 'hp'], properties: { hp: { bsonType: 'number', minimum: 0 } } } },
      turns: { bsonType: 'array' },
      settled: { bsonType: 'bool' },
    },
  },
};

export async function createCollections(db) {
  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));
  for (const [name, schema] of Object.entries(validators)) {
    const validator = { $jsonSchema: schema };
    if (existing.has(name)) await db.command({ collMod: name, validator });
    else await db.createCollection(name, { validator });
  }
}

export async function createIndexes(db) {
  const logs = db.collection('combat_logs');
  // Unique and partial: a player can have only one battle in progress.
  await logs.createIndex({ userId: 1 },
    { name: 'one_active_battle', unique: true, partialFilterExpression: { status: 'active' } });
  // A player's battle history, newest first.
  await logs.createIndex({ userId: 1, startedAt: -1 }, { name: 'history' });
  // Finished battles whose reward has not reached PostgreSQL yet.
  await logs.createIndex({ settled: 1, status: 1 },
    { name: 'unsettled', partialFilterExpression: { settled: false } });
}

export async function createWorldIndexes(db) {
  const defeated = db.collection('defeated_spawns');
  // One record per player and monster.
  await defeated.createIndex({ userId: 1, spawnId: 1 }, { name: 'one_per_player', unique: true });
  // TTL index: MongoDB deletes each record some time after its expiresAt.
  await defeated.createIndex({ expiresAt: 1 }, { name: 'expire', expireAfterSeconds: 0 });
}

export async function createDuelIndexes(db) {
  const duels = db.collection('duels');
  // Unique, on a list: no player can be in two open duels, as challenger or opponent.
  await duels.createIndex({ players: 1 },
    { name: 'one_open_duel', unique: true, partialFilterExpression: { status: { $in: ['invited', 'active'] } } });
  // TTL and partial: invitations that nobody answers disappear after two minutes.
  await duels.createIndex({ createdAt: 1 },
    { name: 'forget_invitations', expireAfterSeconds: 120, partialFilterExpression: { status: 'invited' } });
}

export async function loadGameData(db) {
  for (const [name, documents] of [['item_templates', items], ['monsters', monsters], ['spawn_points', spawns]]) {
    await db.collection(name).bulkWrite(documents.map((document) => (
      { replaceOne: { filter: { _id: document._id }, replacement: document, upsert: true } })));
  }
  // A new seed gives new spawn points, so the ones from an older world are removed.
  await db.collection('spawn_points').deleteMany({ _id: { $nin: spawns.map((spawn) => spawn._id) } });
}

export async function setupMongo(db) {
  await createCollections(db);
  await createIndexes(db);
  await createWorldIndexes(db);
  await createDuelIndexes(db);
  await loadGameData(db);
}
