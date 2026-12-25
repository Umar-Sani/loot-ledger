// MongoDB connection and the collections the game uses.
import { MongoClient } from 'mongodb';
import { config } from '../config.js';

export const mongoClient = new MongoClient(config.mongo.url, { serverSelectionTimeoutMS: 5000 });
export const mongo = mongoClient.db(config.mongo.database);

export const itemTemplates = mongo.collection('item_templates');
export const monsters = mongo.collection('monsters');
export const combatLogs = mongo.collection('combat_logs');
export const spawnPoints = mongo.collection('spawn_points');
export const defeatedSpawns = mongo.collection('defeated_spawns');
export const playerState = mongo.collection('player_state');
export const duels = mongo.collection('duels');
