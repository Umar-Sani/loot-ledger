// Duels between two players. Everything is in one MongoDB collection, "duels":
// one document holds both fighters, their secret choices and every round.
// Nothing is at stake, so PostgreSQL is only read, for the players' stats.
import { ObjectId } from 'mongodb';
import { duels, playerState } from '../db/mongo.js';
import { query } from '../db/postgres.js';
import { GameError } from '../errors.js';
import { resolveDuel } from '../game/combat.js';
import { checkReady, getActiveBattle } from './battles.js';
import { getCharacter } from './characters.js';
import { DEFAULT_SETTINGS } from './world.js';

export const ROUND_SECONDS = 60; // then the player who did choose wins

// Who is playing right now: browsers ask for news every few seconds. This does not
// need a database, because logins are lost in a restart as well.
const lastSeen = new Map();
const isOnline = (userId) => Date.now() - (lastSeen.get(userId) ?? 0) < 12_000;

const OPEN = { status: { $in: ['invited', 'active'] } };
const byId = (duelId, userId) => {
  if (!ObjectId.isValid(duelId)) throw new GameError(400, 'Invalid duel');
  return { _id: new ObjectId(duelId), players: userId };
};

// What one player may see. The opponent's choice and recharge times stay secret.
export function viewOf(duel, userId) {
  if (!duel) return null;
  const me = duel.players.indexOf(userId);
  const { _id, status, names, turnNo, turns, choices, fighters, winner, endedBy } = duel;
  return { _id, status, names, me, turnNo, turns, winner, endedBy, won: winner === userId,
    chosen: Boolean(choices?.[me]), opponentChosen: Boolean(choices?.[1 - me]),
    fighters: fighters?.map(({ skillWait, blockWait, ...shown }, i) => (i === me ? { ...shown, skillWait, blockWait } : shown)) };
}

// The player's open duel or invitation, and who they could challenge.
export async function getLobby(userId) {
  lastSeen.set(userId, Date.now());
  const others = [...lastSeen.keys()].filter((id) => id !== userId && isOnline(id));
  const [duel, { rows: online }, fought, won] = await Promise.all([
    duels.findOne({ players: userId, ...OPEN }),
    query('SELECT user_id, name, level FROM characters WHERE user_id = ANY($1) ORDER BY name', [others]),
    duels.countDocuments({ players: userId, status: 'finished' }),
    duels.countDocuments({ winner: userId }),
  ]);
  return { duel: viewOf(duel, userId), online, fought, won };
}

export async function challenge(userId, opponentId) {
  if (!Number.isInteger(opponentId) || opponentId === userId) throw new GameError(400, 'Choose another player');
  if (!isOnline(opponentId)) throw new GameError(409, 'That player is not playing right now');
  const [me, opponent] = await Promise.all([getCharacter(userId), getCharacter(opponentId)]);
  const duel = { players: [userId, opponentId], names: [me.name, opponent.name], status: 'invited', turnNo: 0, turns: [], createdAt: new Date() };
  try {
    await duels.insertOne(duel);
  } catch (error) {
    // The "one_open_duel" index allows each player one open duel at a time.
    if (error.code === 11000) throw new GameError(409, 'One of you already has a duel');
    throw error;
  }
  return viewOf(duel, userId);
}

// A copy of the player's stats, so changing gear during a duel has no effect on it.
async function newFighter(userId) {
  const [player, state] = await Promise.all([getCharacter(userId), playerState.findOne({ _id: userId })]);
  return { name: player.name, level: player.level, hero: state?.settings?.hero ?? DEFAULT_SETTINGS.hero,
    hp: player.max_hp, maxHp: player.max_hp, attack: player.totalAttack, defense: player.totalDefense,
    weapon: player.weapon, armor: player.armor, skill: player.skill, skillWait: 0, blockWait: 0 };
}

export async function accept(userId, duelId) {
  const duel = await duels.findOne(byId(duelId, userId));
  if (!duel || duel.status !== 'invited' || duel.players[1] !== userId) throw new GameError(404, 'That invitation is gone');
  const battles = await Promise.all(duel.players.map(getActiveBattle));
  if (battles.some(Boolean)) throw new GameError(409, 'One of you is still fighting a monster');
  const fighters = await Promise.all(duel.players.map(newFighter));
  const started = await duels.findOneAndUpdate({ _id: duel._id, status: 'invited' },
    { $set: { status: 'active', fighters, choices: [null, null], roundStartedAt: new Date() } }, { returnDocument: 'after' });
  if (!started) throw new GameError(404, 'That invitation is gone');
  return viewOf(started, userId);
}

// Declines or takes back an invitation, or gives up a duel.
export async function leave(userId, duelId) {
  const { deletedCount } = await duels.deleteOne({ ...byId(duelId, userId), status: 'invited' });
  if (deletedCount) return;
  const duel = await duels.findOne({ ...byId(duelId, userId), status: 'active' });
  if (duel) await finish(duel, duel.players.find((id) => id !== userId), 'left');
}

const finish = (duel, winner, endedBy) => duels.findOneAndUpdate({ _id: duel._id, status: 'active', turnNo: duel.turnNo },
  { $set: { status: 'finished', winner, endedBy, finishedAt: new Date() } }, { returnDocument: 'after' });

export async function getDuel(userId, duelId) {
  lastSeen.set(userId, Date.now());
  const duel = await duels.findOne(byId(duelId, userId));
  if (!duel) throw new GameError(404, 'That duel is gone');
  return viewOf(await moveOn(duel), userId);
}

export async function choose(userId, duelId, { action, block = false, turnNo }) {
  if (!['attack', 'skill'].includes(action) || typeof block !== 'boolean' || !Number.isInteger(turnNo)) throw new GameError(400, 'Invalid action');
  const duel = await duels.findOne(byId(duelId, userId));
  if (!duel || duel.status !== 'active') throw new GameError(409, 'This duel is over');
  const me = duel.players.indexOf(userId);
  const { skill, skillWait, blockWait } = duel.fighters[me];
  if (action === 'skill') {
    if (!skill) throw new GameError(400, 'Equip a skill before a duel');
    checkReady('That skill', skillWait);
  }
  if (block) checkReady('Block', blockWait);

  // Saved only if this round is still open and this player has not chosen yet.
  // ($exists, because comparing a place in a list with null also matches other things.)
  const saved = await duels.findOneAndUpdate(
    { _id: duel._id, status: 'active', turnNo, [`choices.${me}.action`]: { $exists: false } },
    { $set: { [`choices.${me}`]: { action, block } } }, { returnDocument: 'after' });
  if (!saved) throw new GameError(409, 'You already chose for this round');
  return viewOf(await moveOn(saved), userId);
}

// Plays the round when both choices are in, or ends the duel when one player took
// too long. Both browsers may get here at the same moment. The filter on turnNo
// lets only one of them change the document, and the other reads the result.
async function moveOn(duel) {
  if (duel.status !== 'active') return duel;
  const [first, second] = duel.choices;
  let updated;
  if (first && second) {
    const { turn, fighters, winner } = resolveDuel(duel);
    const over = winner !== undefined;
    updated = await duels.findOneAndUpdate({ _id: duel._id, status: 'active', turnNo: duel.turnNo }, {
      $set: { fighters, choices: [null, null], turnNo: turn.n, roundStartedAt: new Date(),
        ...(over && { status: 'finished', winner: duel.players[winner] ?? null, endedBy: 'fight', finishedAt: new Date() }) },
      $push: { turns: turn } }, { returnDocument: 'after' });
  } else if ((first || second) && Date.now() - duel.roundStartedAt > ROUND_SECONDS * 1000) {
    updated = await finish(duel, duel.players[first ? 0 : 1], 'time');
  } else return duel;
  return updated ?? duels.findOne({ _id: duel._id });
}
