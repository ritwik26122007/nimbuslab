import { app, ensureInitialized } from '../server/index.js';

export default async function handler(req, res) {
  try {
    await ensureInitialized();
    return app(req, res);
  } catch (err) {
    console.error('[vercel handler init error]', err);
    return res.status(500).json({
      error: err.message || 'Server initialization failed. Check DATABASE_URL and JWT_SECRET env vars.',
    });
  }
}
