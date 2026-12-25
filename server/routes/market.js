import { Router } from 'express';
import { toId } from '../errors.js';
import { buyListing, cancelListing, createListing, getTrades, searchListings } from '../services/market.js';

export const marketRoutes = Router();

marketRoutes.get('/listings', async (req, res) => {
  res.json(await searchListings(req.session.userId, req.query));
});

marketRoutes.post('/listings', async (req, res) => {
  res.status(201).json({ listingId: await createListing(req.session.userId, req.body ?? {}) });
});

marketRoutes.post('/listings/:id/buy', async (req, res) => {
  res.json({ tradeId: await buyListing(req.session.userId, toId(req.params.id)) });
});

marketRoutes.delete('/listings/:id', async (req, res) => {
  await cancelListing(req.session.userId, toId(req.params.id));
  res.json({ ok: true });
});

marketRoutes.get('/trades', async (req, res) => {
  res.json(await getTrades(req.session.userId));
});
