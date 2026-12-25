import { Router } from 'express';
import { getWorld, savePosition, saveSettings } from '../services/world.js';

export const worldRoutes = Router();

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
