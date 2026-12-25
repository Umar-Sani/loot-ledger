import { Router } from 'express';
import { getActiveBattle, startBattleAtSpawn, takeTurn } from '../services/battles.js';

export const battleRoutes = Router();

battleRoutes.get('/battles/active', async (req, res) => {
  res.json(await getActiveBattle(req.session.userId));
});

battleRoutes.post('/battles', async (req, res) => {
  res.status(201).json(await startBattleAtSpawn(req.session.userId, req.body?.spawnId));
});

battleRoutes.post('/battles/:id/turn', async (req, res) => {
  res.json(await takeTurn(req.session.userId, req.params.id, req.body ?? {}));
});
