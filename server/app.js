// Builds the Express app. index.js starts it; the tests start their own copy.
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import { config } from './config.js';
import { GameError } from './errors.js';
import { analyticsRoutes } from './routes/analytics.js';
import { authRoutes } from './routes/auth.js';
import { battleRoutes } from './routes/battle.js';
import { characterRoutes } from './routes/character.js';
import { duelRoutes } from './routes/duels.js';
import { inventoryRoutes } from './routes/inventory.js';
import { marketRoutes } from './routes/market.js';
import { worldRoutes } from './routes/world.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  const folder = (path) => fileURLToPath(new URL(path, import.meta.url));
  // Models and Three.js rarely change, so browsers may keep them for a day.
  app.use('/assets', express.static(folder('../public/assets'), { maxAge: '1d' }));
  app.use(express.static(folder('../public')));
  // Three.js, the 3D library, straight from node_modules.
  app.use('/vendor/three', express.static(folder('../node_modules/three'), { maxAge: '1d' }));
  app.use(express.json({ limit: '10kb' }));

  // Sessions live in memory, so restarting the server logs everyone out.
  app.use(session({
    name: 'lootledger',
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'strict', maxAge: 24 * 60 * 60 * 1000 },
  }));

  app.use('/api', authRoutes);

  // Everything below needs a logged-in player.
  app.use('/api', (req, res, next) => {
    if (!req.session.userId) throw new GameError(401, 'Please log in');
    next();
  });
  app.use('/api', characterRoutes);
  app.use('/api', inventoryRoutes);
  app.use('/api', battleRoutes);
  app.use('/api', duelRoutes);
  app.use('/api', marketRoutes);
  app.use('/api', analyticsRoutes);
  app.use('/api', worldRoutes);

  app.use('/api', () => { throw new GameError(404, 'Not found'); });

  // Every error ends up here. Unexpected ones are logged but not shown.
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof GameError) return res.status(error.status).json({ error: error.message });
    if (error.type?.startsWith('entity.')) return res.status(400).json({ error: 'Invalid request' });
    console.error(error);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  });
  return app;
}
