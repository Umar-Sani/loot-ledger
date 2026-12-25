import { Router } from 'express';
import { toId } from '../errors.js';
import { equipItem, getInventory, unequipItem } from '../services/inventory.js';

export const inventoryRoutes = Router();

inventoryRoutes.get('/inventory', async (req, res) => {
  res.json(await getInventory(req.session.userId));
});

inventoryRoutes.post('/items/:id/equip', async (req, res) => {
  await equipItem(req.session.userId, toId(req.params.id));
  res.json({ ok: true });
});

inventoryRoutes.post('/items/:id/unequip', async (req, res) => {
  await unequipItem(req.session.userId, toId(req.params.id));
  res.json({ ok: true });
});
