import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import { env } from './config/env';
import { createContainer } from './di/container';

export function createApp() {
  const app = express();
  const container = createContainer();

  app.use(
    cors({
      origin: env.corsOrigin === '*' ? '*' : env.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', llmConfigured: Boolean(env.llmApiKey), llmModel: env.llmModel });
  });

  app.use('/api/campaigns', container.campaignRoutes);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : 'Internal server error';
    const status = message.toLowerCase().includes('not found') ? 404 : 500;
    res.status(status).json({ error: message });
  });

  return app;
}

