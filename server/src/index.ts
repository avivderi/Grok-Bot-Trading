import http from 'node:http';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { WebSocketServer } from 'ws';
import type { PortfolioPeriod } from '../../shared/types.js';
import { AlpacaApiError, alpacaRest } from './alpaca/restClient.js';
import { config } from './config.js';
import { MarketHub } from './hub.js';

function sanitizeApiError(err: unknown): { status: number; message: string } {
  console.error('[API Error]', err instanceof Error ? err.message : err);
  if (err instanceof AlpacaApiError) {
    if (err.status === 401 || err.status === 403) {
      return { status: err.status, message: 'שגיאת אימות מול Alpaca. בדוק את מפתחות ה-API.' };
    }
    if (err.status === 429) {
      return { status: 429, message: 'חריגה ממגבלת הבקשות של Alpaca. נסה שוב בעוד רגע.' };
    }
    if (err.status === 404) {
      return { status: 404, message: 'הנתון המבוקש לא נמצא ב-Alpaca.' };
    }
    return { status: err.status >= 400 && err.status < 600 ? err.status : 502, message: 'שגיאה בתקשורת מול Alpaca.' };
  }
  return { status: 500, message: 'שגיאה פנימית בשרת.' };
}

const app = express();
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'", "'unsafe-inline'", 'https://s3.tradingview.com'],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        frameSrc: ["'self'", 'https://*.tradingview.com', 'https://s3.tradingview.com'],
        imgSrc: ["'self'", 'data:', 'https://*.tradingview.com'],
        connectSrc: ["'self'", 'ws://127.0.0.1:*', 'ws://localhost:*'],
      },
    },
  }),
);
app.use(cors({ origin: config.clientOrigin }));
app.use(express.json());
app.use(
  '/api',
  rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'יותר מדי בקשות. נסה שוב בעוד דקה.' },
  }),
);

const hub = new MarketHub();

app.get('/api/health', (_req, res) => {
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
    const { status, message } = sanitizeApiError(err);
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
    const { status: code, message } = sanitizeApiError(err);
    res.status(code).json({ error: message });
  }
});

app.get('/api/fills', async (req, res) => {
  const symbol = req.query.symbol ? String(req.query.symbol).trim().toUpperCase() : undefined;
  const after = req.query.after ? String(req.query.after).trim() : undefined;
  try {
    const fills = await alpacaRest.getFillActivities(after);
    const filtered = symbol ? fills.filter((f) => f.symbol.toUpperCase() === symbol) : fills;
    res.json(filtered);
  } catch (err) {
    const { status, message } = sanitizeApiError(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/symbols', async (req, res) => {
  const q = String(req.query.q || '').trim().toUpperCase();
  try {
    const assets = await alpacaRest.getActiveAssets();
    const matches = assets
      .filter((a) => a.tradable && (!q || a.symbol.toUpperCase().includes(q) || a.name.toUpperCase().includes(q)))
      .slice(0, 30)
      .map((a) => ({
        symbol: a.symbol,
        name: a.name,
        exchange: a.exchange,
        assetClass: a.class,
      }));
    res.json(matches);
  } catch (err) {
    const { status, message } = sanitizeApiError(err);
    res.status(status).json({ error: message });
  }
});

app.get('/api/trade-model', (req, res) => {
  const symbol = req.query.symbol ? String(req.query.symbol).trim().toUpperCase() : undefined;
  res.json(hub.getTradeGroups(symbol));
});

const server = http.createServer(app);
const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 4096,
  verifyClient: (info, done) => {
    const origin = info.origin;
    if (origin) {
      if (origin === config.clientOrigin) {
        done(true);
      } else {
        done(false, 403, 'Forbidden origin');
      }
      return;
    }
    const addr = info.req.socket.remoteAddress || '';
    const isLoopback = addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
    done(isLoopback, isLoopback ? undefined : 403, isLoopback ? undefined : 'Forbidden');
  },
});

wss.on('connection', (ws) => {
  hub.addClient(ws);
});

async function bootstrap(): Promise<void> {
  if (config.mode === 'live' && !config.allowLiveView) {
    console.error(
      '[Alpaca Terminal Server] REFUSED TO START: APCA_API_BASE_URL points to LIVE trading, but ALLOW_LIVE_VIEW is not set to "true" in .env.\n' +
        'סירוב עלייה: כתובת ה-API מצביעה על חשבון אמיתי (Live), אך ALLOW_LIVE_VIEW=true לא הוגדר ב-.env.',
    );
    process.exit(1);
  }

  await hub.start();

  server.listen(config.port, '127.0.0.1', () => {
    console.log(
      `[Alpaca Terminal Server] Listening on http://127.0.0.1:${config.port} (mode=${config.mode}, configured=${config.isConfigured})`,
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
