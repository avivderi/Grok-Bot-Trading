import http from 'node:http';
import cors from 'cors';
import express from 'express';
import { WebSocketServer } from 'ws';
import type { PortfolioPeriod } from '../../shared/types.js';
import { AlpacaApiError, alpacaRest } from './alpaca/restClient.js';
import { config } from './config.js';
import { MarketHub } from './hub.js';

const app = express();
app.use(cors({ origin: config.clientOrigin }));
app.use(express.json());

const hub = new MarketHub();

app.get('/api/health', (_req, res) => {
  res.json(hub.getHealthSnapshot());
});

app.post('/api/reload-env', async (_req, res) => {
  await hub.reloadCredentials();
  res.json(hub.getHealthSnapshot());
});

app.get('/api/portfolio-history', async (req, res) => {
  const rawPeriod = String(req.query.period || '1M');
  const allowed: PortfolioPeriod[] = ['1D', '1W', '1M', '3M', '1A'];
  const period: PortfolioPeriod = allowed.includes(rawPeriod as PortfolioPeriod)
    ? (rawPeriod as PortfolioPeriod)
    : '1M';

  try {
    const history = await alpacaRest.getPortfolioHistory(period);
    res.json(history);
  } catch (err) {
    const status = err instanceof AlpacaApiError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to fetch portfolio history';
    res.status(status).json({ error: message });
  }
});

app.get('/api/orders', async (req, res) => {
  const rawStatus = String(req.query.status || 'all');
  const status =
    rawStatus === 'open' || rawStatus === 'closed' || rawStatus === 'all'
      ? rawStatus
      : 'all';
  const limit = Math.min(Math.max(Number(req.query.limit) || 250, 1), 500);

  try {
    const orders = await alpacaRest.getOrders(status, limit);
    res.json(orders);
  } catch (err) {
    const code = err instanceof AlpacaApiError ? err.status : 500;
    const message = err instanceof Error ? err.message : 'Failed to fetch orders';
    res.status(code).json({ error: message });
  }
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  hub.addClient(ws);
});

async function bootstrap(): Promise<void> {
  await hub.start();

  server.listen(config.port, () => {
    console.log(
      `[Alpaca Terminal Server] Listening on http://localhost:${config.port} (mode=${config.mode}, configured=${config.isConfigured})`,
    );
  });
}

function shutdown(): void {
  console.log('\n[Alpaca Terminal Server] Shutting down...');
  hub.stop();
  wss.close();
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

void bootstrap();
