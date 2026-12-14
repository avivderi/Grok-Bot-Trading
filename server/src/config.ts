import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import type { AssetClass, Timeframe, TradingMode } from '../../shared/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function findRepoRoot(startDir: string): string {
  let dir = startDir;
  while (true) {
    if (
      fs.existsSync(path.join(dir, 'server', 'package.json')) &&
      fs.existsSync(path.join(dir, 'package.json'))
    ) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      return path.resolve(startDir, '../..');
    }
    dir = parent;
  }
}

export const REPO_ROOT = findRepoRoot(__dirname);
export const ROOT_ENV_PATH = path.join(REPO_ROOT, '.env');
const SERVER_ENV_PATH = path.join(REPO_ROOT, 'server', '.env');

export interface ServerConfig {
  port: number;
  clientOrigin: string;
  defaultSymbol: string;
  alpacaKeyId: string;
  alpacaSecretKey: string;
  tradingBaseUrl: string;
  dataBaseUrl: string;
  stockFeed: 'iex' | 'sip';
  cryptoLoc: string;
  mode: TradingMode;
  allowLiveView: boolean;
  maxOrderHistory: number;
  grokOrderPrefix: string;
  isConfigured: boolean;
}

function stripSurroundingQuotes(val: string): string {
  const trimmed = val.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function stripTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

function stripBomAndCr(raw: string): string {
  return raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

function readEnvFiles(envPath: string = ROOT_ENV_PATH): void {
  if (fs.existsSync(SERVER_ENV_PATH) && SERVER_ENV_PATH !== envPath) {
    console.warn(
      `[Config WARNING] Ignoring ${SERVER_ENV_PATH} — only root .env (${envPath}) is loaded.`,
    );
  }
  if (fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, 'utf8');
    const parsed = dotenv.parse(stripBomAndCr(raw));
    for (const [key, value] of Object.entries(parsed)) {
      process.env[key] = value;
    }
  }
}

export function getMissingEnvMessage(cfg: Pick<ServerConfig, 'alpacaKeyId' | 'alpacaSecretKey'> = config, envPath: string = ROOT_ENV_PATH): string {
  const missing: string[] = [];
  if (!cfg.alpacaKeyId || cfg.alpacaKeyId === 'your_alpaca_api_key_id_here') {
    missing.push('APCA_API_KEY_ID');
  }
  if (!cfg.alpacaSecretKey || cfg.alpacaSecretKey === 'your_alpaca_api_secret_key_here') {
    missing.push('APCA_API_SECRET_KEY');
  }
  if (missing.length === 0) return '';
  const label = missing.length === 1 ? 'חסר' : 'חסרים';
  return `מפתחות ה-API של Alpaca טרם הוגדרו בקובץ ${envPath}. ${label}: ${missing.join(', ')}.`;
}

export function computeServerConfig(envPath: string = ROOT_ENV_PATH): ServerConfig {
  readEnvFiles(envPath);

  const rawBaseUrl = stripTrailingSlash(
    stripSurroundingQuotes(
      process.env.APCA_API_BASE_URL || 'https://paper-api.alpaca.markets',
    ),
  );

  const alpacaKeyId = stripSurroundingQuotes(
    process.env.APCA_API_KEY_ID ||
      process.env.ALPACA_API_KEY ||
      process.env.ALPACA_KEY_ID ||
      '',
  );
  const alpacaSecretKey = stripSurroundingQuotes(
    process.env.APCA_API_SECRET_KEY ||
      process.env.ALPACA_SECRET_KEY ||
      process.env.ALPACA_API_SECRET ||
      '',
  );

  const isConfigured =
    Boolean(alpacaKeyId) &&
    Boolean(alpacaSecretKey) &&
    alpacaKeyId !== 'your_alpaca_api_key_id_here' &&
    alpacaSecretKey !== 'your_alpaca_api_secret_key_here';

  const mode: TradingMode = rawBaseUrl.includes('paper-api') ? 'paper' : 'live';

  const rawFeed = stripSurroundingQuotes(
    process.env.ALPACA_STOCK_FEED || 'iex',
  ).toLowerCase();
  const stockFeed: 'iex' | 'sip' = rawFeed === 'sip' ? 'sip' : 'iex';

  return {
    port: Number(process.env.PORT || 4000),
    clientOrigin:
      stripSurroundingQuotes(process.env.CLIENT_ORIGIN || '') ||
      'http://localhost:5173',
    defaultSymbol: (
      stripSurroundingQuotes(process.env.DEFAULT_SYMBOL || '') || 'BTC/USD'
    ).toUpperCase(),
    alpacaKeyId,
    alpacaSecretKey,
    tradingBaseUrl: rawBaseUrl,
    dataBaseUrl: stripTrailingSlash(
      stripSurroundingQuotes(
        process.env.APCA_DATA_BASE_URL || 'https://data.alpaca.markets',
      ),
    ),
    stockFeed,
    cryptoLoc: stripSurroundingQuotes(process.env.ALPACA_CRYPTO_LOC || '') || 'us',
    mode,
    allowLiveView: stripSurroundingQuotes(process.env.ALLOW_LIVE_VIEW || '').toLowerCase() === 'true',
    maxOrderHistory: Math.min(Math.max(Number(process.env.MAX_ORDER_HISTORY || 2000), 50), 10000),
    grokOrderPrefix: stripSurroundingQuotes(process.env.GROK_ORDER_PREFIX || ''),
    isConfigured,
  };
}

export const config: ServerConfig = computeServerConfig();

export function logAuthDiagnostics(): { keyModeMismatch: boolean } {
  const envSource = fs.existsSync(ROOT_ENV_PATH) ? ROOT_ENV_PATH : 'process.env';
  const prefix = config.alpacaKeyId ? config.alpacaKeyId.slice(0, 2).toUpperCase() : 'NONE';
  const isPaperKey = prefix === 'PK';
  const isLiveKey = prefix === 'AK';
  const keyModeMismatch =
    config.isConfigured &&
    ((config.mode === 'paper' && isLiveKey) || (config.mode === 'live' && isPaperKey));

  console.log(
    `[Auth Diagnostics] env=${envSource} | baseUrl=${config.tradingBaseUrl} | mode=${config.mode} | keyPrefix=${prefix} | match=${!keyModeMismatch}`,
  );
  return { keyModeMismatch };
}

export function reloadConfig(): ServerConfig {
  const fresh = computeServerConfig();
  Object.assign(config, fresh);
  return config;
}

export function getTradingStreamUrl(tradingBaseUrl: string): string {
  if (tradingBaseUrl.includes('paper-api')) {
    return 'wss://paper-api.alpaca.markets/stream';
  }
  return 'wss://api.alpaca.markets/stream';
}

export function getMarketStreamUrl(assetClass: AssetClass): string {
  if (assetClass === 'crypto') {
    return `wss://stream.data.alpaca.markets/v1beta3/crypto/${config.cryptoLoc}`;
  }
  return `wss://stream.data.alpaca.markets/v2/${config.stockFeed}`;
}

const CRYPTO_QUOTES = ['USDT', 'USDC', 'USD', 'BTC', 'ETH'];
const KNOWN_CRYPTO_BASES = new Set([
  'BTC',
  'ETH',
  'SOL',
  'DOGE',
  'AVAX',
  'LINK',
  'LTC',
  'XRP',
  'UNI',
  'BCH',
  'AAVE',
  'DOT',
  'SHIB',
  'PEPE',
  'MATIC',
  'SUSHI',
  'CRV',
  'GRT',
  'MKR',
  'YFI',
  'ADA',
  'XLM',
  'ALGO',
  'XTZ',
  'BAT',
  'TRUMP',
]);

/**
 * Normalizes user/API symbols for Market Data queries.
 * Example: "BTC" -> "BTC/USD", "BTCUSD" -> "BTC/USD", "BTC-USD" -> "BTC/USD", "aapl" -> "AAPL".
 */
export function normalizeSymbol(rawSymbol: string): {
  symbol: string;
  assetClass: AssetClass;
} {
  const cleaned = rawSymbol
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[-_]/g, '/');

  if (cleaned.includes('/')) {
    return { symbol: cleaned, assetClass: 'crypto' };
  }
  if (KNOWN_CRYPTO_BASES.has(cleaned)) {
    return { symbol: `${cleaned}/USD`, assetClass: 'crypto' };
  }
  for (const quote of CRYPTO_QUOTES) {
    if (cleaned.length > quote.length && cleaned.endsWith(quote)) {
      const base = cleaned.slice(0, -quote.length);
      if (KNOWN_CRYPTO_BASES.has(base)) {
        return { symbol: `${base}/${quote}`, assetClass: 'crypto' };
      }
    }
  }
  return { symbol: cleaned, assetClass: 'us_equity' };
}

/**
 * Compares Trading API symbols (e.g. "BTCUSD") and Data API symbols (e.g. "BTC/USD").
 */
export function symbolsMatch(a: string, b: string): boolean {
  return a.replace('/', '').toUpperCase() === b.replace('/', '').toUpperCase();
}

export function timeframeToSeconds(tf: Timeframe): number {
  switch (tf) {
    case '1Min':
      return 60;
    case '5Min':
      return 300;
    case '15Min':
      return 900;
    case '1Hour':
      return 3600;
    case '1Day':
      return 86400;
  }
}
