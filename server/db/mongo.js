// MongoDB connection and the three collections the game uses.
import { MongoClient } from 'mongodb';
import { config } from '../config.js';

export const mongoClient = new MongoClient(config.mongo.url, { serverSelectionTimeoutMS: 5000 });
export const mongo = mongoClient.db(config.mongo.database);

export const itemTemplates = mongo.collection('item_templates');
export const monsters = mongo.collection('monsters');
export const combatLogs = mongo.collection('combat_logs');
