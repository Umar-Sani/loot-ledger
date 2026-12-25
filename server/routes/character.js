import { Router } from 'express';
import { GameError } from '../errors.js';
import { getCharacter, getLedger } from '../services/characters.js';

export const characterRoutes = Router();

characterRoutes.get('/me', async (req, res) => {
  const character = await getCharacter(req.session.userId);
  // Happens when the database was reset while the player was logged in.
  if (!character) throw new GameError(401, 'Please log in');
  res.json(character);
});

characterRoutes.get('/ledger', async (req, res) => {
  res.json(await getLedger(req.session.userId));
});
