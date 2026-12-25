import { Router } from 'express';
import { accept, challenge, choose, getDuel, getLobby, leave } from '../services/duels.js';

export const duelRoutes = Router();

duelRoutes.get('/duels', async (req, res) => {
  res.json(await getLobby(req.session.userId));
});

duelRoutes.post('/duels', async (req, res) => {
  res.status(201).json(await challenge(req.session.userId, req.body?.opponentId));
});

duelRoutes.get('/duels/:id', async (req, res) => {
  res.json(await getDuel(req.session.userId, req.params.id));
});

duelRoutes.post('/duels/:id/accept', async (req, res) => {
  res.json(await accept(req.session.userId, req.params.id));
});

duelRoutes.post('/duels/:id/turn', async (req, res) => {
  res.json(await choose(req.session.userId, req.params.id, req.body ?? {}));
});

duelRoutes.delete('/duels/:id', async (req, res) => {
  await leave(req.session.userId, req.params.id);
  res.json({ ok: true });
});
