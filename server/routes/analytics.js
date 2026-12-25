import { Router } from 'express';
import { getAnalytics, getLeaderboard } from '../services/analytics.js';

export const analyticsRoutes = Router();

analyticsRoutes.get('/leaderboard', async (req, res) => {
  res.json(await getLeaderboard());
});

analyticsRoutes.get('/analytics', async (req, res) => {
  res.json(await getAnalytics());
});
