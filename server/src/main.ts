import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { logger } from './config/logger.js';


import { createOpenApiDocument } from './docs/swagger.js';
import collectionRoutes from './routes/collection_route.js';
import healthRoutes from './routes/health_route.js';
import imagesRoutes from './routes/images_route.js';
import ingestRoutes from './routes/ingest_route.js';
import retrieveRoutes from './routes/retrieve_route.js';
import agentRoutes from './routes/agent_route.js';
import conversationsRoutes from './routes/conversations_route.js';
import authRoutes from './routes/auth_route.js';
import mcpRoutes from './routes/mcp_route.js';

const port = env.port;
const clientUrl = env.clientUrl;

const app = express();
app.use(cors({ origin: clientUrl, credentials: true }));
app.use((request, response, next) => {
  const origin = request.get('origin');
  if (!origin || ['GET', 'HEAD', 'OPTIONS'].includes(request.method) || origin === clientUrl || origin === `${request.protocol}://${request.get('host')}`) return next();
  response.status(403).json({ error: 'Origin not allowed' });
});
app.disable('x-powered-by');
app.use((_request, response, next) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  response.setHeader('Referrer-Policy', 'no-referrer');
  next();
});
app.use(express.json());
app.use((request, response, next) => {
  const startedAt = Date.now();

  response.on('finish', () => {
    logger.info({
      method: request.method,
      path: request.originalUrl.split('?')[0],
      status: response.statusCode,
      durationMs: Date.now() - startedAt,
    }, 'request completed');
  });

  next();
});

if (process.env.NODE_ENV !== 'production') {
  const openApiDocument = createOpenApiDocument(port);
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));
  app.get('/docs.json', (_request, response) => response.json(openApiDocument));
}

app.use(healthRoutes);
app.use(imagesRoutes);
app.use(authRoutes);
app.use(collectionRoutes);
app.use(ingestRoutes);
app.use(retrieveRoutes);
app.use(agentRoutes);
app.use(conversationsRoutes);
app.use('/mcp', mcpRoutes);

app.use((_request, response) => {
  response.status(404).json({ error: 'Not found' });
});

app.use(((error, _request, response, next) => {
  if (response.headersSent) return next(error);
  const status = Number((error as { status?: number }).status) || 500;
  logger.warn({ err: error, status }, 'request failed');
  response.status(status).json({ error: status < 500 ? 'Invalid request' : 'Internal server error' });
}) as ErrorRequestHandler);

app.listen(port, env.host, () => {
  logger.info({ port }, 'API listening');
});
