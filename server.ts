import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { initDatabase } from './src/server/db.ts';
import { rateLimit, verifyCsrfForCookieMutation } from './src/server/auth.ts';
import { authRouter } from './src/server/routes/authRoutes.ts';
import { inventoryRouter } from './src/server/routes/inventoryRoutes.ts';
import { posRouter } from './src/server/routes/posAndSalesRoutes.ts';
import { crmFinanceRouter } from './src/server/routes/crmAndFinanceRoutes.ts';
import { teamAdminRouter } from './src/server/routes/teamAndAdminRoutes.ts';

export function createApp() {
  initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '6mb' }));
  app.use('/api', rateLimit(240, 60_000));
  app.use('/api', verifyCsrfForCookieMutation);

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'dukaflow', timestamp: new Date().toISOString() });
  });

  // Mount API routes
  app.use('/api', authRouter);
  app.use('/api', inventoryRouter);
  app.use('/api', posRouter);
  app.use('/api', crmFinanceRouter);
  app.use('/api', teamAdminRouter);

  // Serve validated uploads safely
  const uploadsDir = path.resolve(process.cwd(), 'public', 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/uploads', express.static(uploadsDir));

  // API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Global error handler
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const e = err as { status?: number; message?: string };
    const status = e.status || 500;
    if (status >= 500) {
      console.error('Unhandled server error:', err);
    }
    res.status(status).json({ error: e.message || 'Internal server error' });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const port = Number(process.env.PORT) || 3000;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`DukaFlow server listening on http://0.0.0.0:${port}`);
  });
}

// Start only when executed directly (allows importing createApp() in automated tests)
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve('server.ts');
if (isMain) {
  startServer();
}
