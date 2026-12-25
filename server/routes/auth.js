import { promisify } from 'node:util';
import { Router } from 'express';
import { login, register } from '../services/accounts.js';

export const authRoutes = Router();

// A fresh session id at login stops an old one from being reused by someone else.
async function startSession(req, userId) {
  await promisify(req.session.regenerate.bind(req.session))();
  req.session.userId = userId;
}

authRoutes.post('/register', async (req, res) => {
  await startSession(req, await register(req.body ?? {}));
  res.status(201).json({ ok: true });
});

authRoutes.post('/login', async (req, res) => {
  await startSession(req, await login(req.body ?? {}));
  res.json({ ok: true });
});

authRoutes.post('/logout', async (req, res) => {
  await promisify(req.session.destroy.bind(req.session))();
  res.clearCookie('lootledger').json({ ok: true });
});
