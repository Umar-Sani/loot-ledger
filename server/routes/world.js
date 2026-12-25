import { Router } from 'express';
import { spawnPoints } from '../db/mongo.js';
import { getWorld, savePosition, saveSettings } from '../services/world.js';

export const worldRoutes = Router();

// Public: the title screen draws the world before anyone logs in.
export const mapRoute = async (req, res) => {
  res.json({ spawns: await spawnPoints.find({}, { projection: { x: 1, z: 1 } }).toArray() });
};

worldRoutes.get('/world', async (req, res) => {
  res.json(await getWorld(req.session.userId));
});

worldRoutes.put('/position', async (req, res) => {
  await savePosition(req.session.userId, req.body ?? {});
  res.json({ ok: true });
});

worldRoutes.put('/settings', async (req, res) => {
  await saveSettings(req.session.userId, req.body ?? {});
  res.json({ ok: true });
});
