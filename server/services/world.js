// The player's place in the world, their settings, and which monsters are alive.
// All of it is in MongoDB: it changes often and its fields vary.
import { defeatedSpawns, monsters, playerState, spawnPoints } from '../db/mongo.js';
import { GameError } from '../errors.js';

export const WORLD_LIMIT = 90; // the world runs from -90 to 90 in both directions

export const DEFAULT_SETTINGS = {
  effectsVolume: 0.6, musicVolume: 0.3, quality: 'medium', cameraShake: true, hero: 'Knight',
};

const isVolume = (value) => typeof value === 'number' && value >= 0 && value <= 1;
const oneOf = (...options) => (value) => options.includes(value);
const allowed = {
  effectsVolume: isVolume,
  musicVolume: isVolume,
  quality: oneOf('low', 'medium', 'high'),
  cameraShake: (value) => typeof value === 'boolean',
  hero: oneOf('Knight', 'Barbarian', 'Mage', 'Ranger', 'Rogue'),
};

export async function getWorld(userId) {
  const now = new Date();
  const [spawns, monsterList, defeated, state] = await Promise.all([
    spawnPoints.find().toArray(),
    monsters.find({}, { projection: { loot: 0 } }).toArray(),
    // expiresAt is checked here because MongoDB only clears old records about
    // once a minute. The TTL index tidies up; it does not decide the timing.
    defeatedSpawns.find({ userId, expiresAt: { $gt: now } }).toArray(),
    playerState.findOne({ _id: userId }),
  ]);
  const returns = new Map(defeated.map((record) => [record.spawnId, record.expiresAt - now]));
  return {
    monsters: monsterList,
    // Milliseconds left, not a date, so a wrong clock on the player's computer does not matter.
    spawns: spawns.map((spawn) => ({ ...spawn, returnsInMs: returns.get(spawn._id) ?? 0 })),
    position: state?.position ?? null,
    settings: { ...DEFAULT_SETTINGS, ...state?.settings },
  };
}

export async function savePosition(userId, { x, z }) {
  const valid = (value) => typeof value === 'number' && Math.abs(value) <= WORLD_LIMIT;
  if (!valid(x) || !valid(z)) throw new GameError(400, 'Invalid position');
  await playerState.updateOne(
    { _id: userId }, { $set: { position: { x, z }, updatedAt: new Date() } }, { upsert: true });
}

// Updates only the settings that were sent, and leaves the others alone.
export async function saveSettings(userId, changes) {
  const entries = Object.entries(changes);
  if (!entries.length || entries.some(([key, value]) => !Object.hasOwn(allowed, key) || !allowed[key](value))) {
    throw new GameError(400, 'Invalid settings');
  }
  const update = Object.fromEntries(entries.map(([key, value]) => [`settings.${key}`, value]));
  await playerState.updateOne(
    { _id: userId }, { $set: { ...update, updatedAt: new Date() } }, { upsert: true });
}

// Returns the spawn if its monster is alive for this player.
export async function getLivingSpawn(userId, spawnId) {
  if (typeof spawnId !== 'string') throw new GameError(400, 'Choose a monster');
  const spawn = await spawnPoints.findOne({ _id: spawnId });
  if (!spawn) throw new GameError(404, 'No such monster');
  const defeated = await defeatedSpawns.findOne({ userId, spawnId, expiresAt: { $gt: new Date() } });
  if (defeated) throw new GameError(409, 'That monster has not returned yet');
  return spawn;
}

// Uses the time the battle ended, so repeating this does not extend the wait.
export async function markDefeated(battle) {
  const spawn = battle.spawnId && await spawnPoints.findOne({ _id: battle.spawnId });
  if (!spawn) return;
  const expiresAt = new Date(battle.finishedAt.getTime() + spawn.respawnSeconds * 1000);
  await defeatedSpawns.updateOne(
    { userId: battle.userId, spawnId: spawn._id }, { $set: { expiresAt } }, { upsert: true });
}
