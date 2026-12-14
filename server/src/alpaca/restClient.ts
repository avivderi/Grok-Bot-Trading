import type {
  AlpacaAccount,
  AlpacaAsset,
  AlpacaBar,
  AlpacaClock,
  AlpacaFillActivity,
  AlpacaOrder,
  AlpacaPortfolioHistory,
  AlpacaPosition,
  AlpacaSnapshot,
  AlpacaTrade,
  AssetClass,
  PortfolioPeriod,
  Timeframe,
} from '../../../shared/types.js';
import { config, timeframeToSeconds } from '../config.js';

let assetsCache: { data: AlpacaAsset[]; fetchedAt: number } | null = null;

export function mapAlpacaStatusToHebrew(status: number): string {
  if (status === 401 || status === 403) {
    return 'מפתחות Alpaca לא תקינים או לא תואמים לכתובת (דמו/אמיתי). בדוק את קובץ .env';
  }
  if (status === 429) {
    return 'יותר מדי בקשות, מנסה שוב';
  }
  if (status >= 500) {
    return 'שירות Alpaca אינו זמין כרגע';
  }
  return 'שגיאה בתקשורת מול Alpaca';
}

export class AlpacaApiError extends Error {
  status: number;
  code?: number;

  constructor(message: string, status: number, code?: number) {
    super(message);
    this.name = 'AlpacaApiError';
    this.status = status;
    this.code = code;
  }
}

async function alpacaFetch<T>(url: string): Promise<T> {
  if (!config.isConfigured) {
    throw new AlpacaApiError(
      'Alpaca API credentials are not configured in .env',
      401,
    );
  }

  const res = await fetch(url, {
    headers: {
      'APCA-API-KEY-ID': config.alpacaKeyId,
      'APCA-API-SECRET-KEY': config.alpacaSecretKey,
      Accept: 'application/json',
    },
  });

  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Non-JSON response body
  }

  if (!res.ok) {
    const errObj = (json ?? {}) as { message?: string; code?: number };
    const safeDetail = errObj.message || res.statusText || `HTTP ${res.status}`;
    console.error(`[Alpaca REST ${res.status}] ${url.split('?')[0]}: ${safeDetail}`);
    throw new AlpacaApiError(mapAlpacaStatusToHebrew(res.status), res.status, errObj.code);
  }

  return json as T;
}

export const alpacaRest = {
  async getAccount(): Promise<AlpacaAccount> {
    return alpacaFetch<AlpacaAccount>(`${config.tradingBaseUrl}/v2/account`);
  },

  async getPositions(): Promise<AlpacaPosition[]> {
    return alpacaFetch<AlpacaPosition[]>(`${config.tradingBaseUrl}/v2/positions`);
  },

  async getOrders(status: 'open' | 'closed' | 'all' = 'open', limit = 100, until?: string): Promise<AlpacaOrder[]> {
    const params = new URLSearchParams({
      status,
      limit: String(limit),
      direction: 'desc',
      nested: 'true',
    });
    if (until) params.set('until', until);
    return alpacaFetch<AlpacaOrder[]>(
      `${config.tradingBaseUrl}/v2/orders?${params.toString()}`,
    );
  },

  async getAllOrdersPaginated(maxOrders = config.maxOrderHistory): Promise<AlpacaOrder[]> {
    const all: AlpacaOrder[] = [];
    const seen = new Set<string>();
    let until: string | undefined;

    while (all.length < maxOrders) {
      const batchLimit = Math.min(500, maxOrders - all.length);
      const batch = await this.getOrders('all', batchLimit, until);
      if (batch.length === 0) break;

      let added = 0;
      for (const ord of batch) {
        if (!seen.has(ord.id)) {
          seen.add(ord.id);
          all.push(ord);
          added++;
        }
      }
      if (batch.length < batchLimit || added === 0) break;

      const last = batch[batch.length - 1];
      const lastTs = last.submitted_at || last.created_at;
      if (!lastTs) break;
      const prevMs = new Date(lastTs).getTime() - 1;
      if (!Number.isFinite(prevMs)) break;
      until = new Date(prevMs).toISOString();
    }

    return all;
  },

  async getFillActivities(after?: string, maxItems = 500): Promise<AlpacaFillActivity[]> {
    const fills: AlpacaFillActivity[] = [];
    let pageToken: string | undefined;

    while (fills.length < maxItems) {
      const params = new URLSearchParams({
        direction: 'desc',
        page_size: String(Math.min(100, maxItems - fills.length)),
      });
      if (after) params.set('after', after);
      if (pageToken) params.set('page_token', pageToken);

      const batch = await alpacaFetch<AlpacaFillActivity[]>(
        `${config.tradingBaseUrl}/v2/account/activities/FILL?${params.toString()}`,
      );
      if (!Array.isArray(batch) || batch.length === 0) break;
      fills.push(...batch);
      if (batch.length < 100) break;
      pageToken = batch[batch.length - 1]?.id;
      if (!pageToken) break;
    }

    return fills;
  },

  async getActiveAssets(): Promise<AlpacaAsset[]> {
    const now = Date.now();
    if (assetsCache && now - assetsCache.fetchedAt < 6 * 3600 * 1000) {
      return assetsCache.data;
    }
    const data = await alpacaFetch<AlpacaAsset[]>(
      `${config.tradingBaseUrl}/v2/assets?status=active`,
    );
    const list = Array.isArray(data) ? data : [];
    assetsCache = { data: list, fetchedAt: now };
    return list;
  },

  async getClock(): Promise<AlpacaClock> {
    return alpacaFetch<AlpacaClock>(`${config.tradingBaseUrl}/v2/clock`);
  },

  async getPortfolioHistory(
    period: PortfolioPeriod = '1M',
  ): Promise<AlpacaPortfolioHistory> {
    const tf = period === '1D' ? '15Min' : period === '1W' ? '1H' : '1D';
    const params = new URLSearchParams({
      period,
      timeframe: tf,
      extended_hours: 'false',
    });
    return alpacaFetch<AlpacaPortfolioHistory>(
      `${config.tradingBaseUrl}/v2/account/portfolio/history?${params.toString()}`,
    );
  },

  async getHistoricalBars(
    symbol: string,
    assetClass: AssetClass,
    timeframe: Timeframe,
    limit = 400,
  ): Promise<AlpacaBar[]> {
    const tfSeconds = timeframeToSeconds(timeframe);
    // Look back far enough to span weekends/closed sessions for stocks too
    const multiplier =
      timeframe === '1Day' ? 1.6 : assetClass === 'us_equity' ? 5 : 1.25;
    const lookbackMs = Math.max(limit * tfSeconds * 1000 * multiplier, 24 * 3600 * 1000);
    const startIso = new Date(Date.now() - lookbackMs).toISOString();

    const params = new URLSearchParams({
      symbols: symbol,
      timeframe,
      start: startIso,
      limit: String(limit),
      sort: 'asc',
    });

    if (assetClass === 'crypto') {
      const url = `${config.dataBaseUrl}/v1beta3/crypto/${config.cryptoLoc}/bars?${params.toString()}`;
      const data = await alpacaFetch<{ bars?: Record<string, AlpacaBar[]> }>(url);
      return data.bars?.[symbol] ?? [];
    }

    params.set('feed', config.stockFeed);
    params.set('adjustment', 'raw');
    const url = `${config.dataBaseUrl}/v2/stocks/bars?${params.toString()}`;
    const data = await alpacaFetch<{ bars?: Record<string, AlpacaBar[]> }>(url);
    return data.bars?.[symbol] ?? [];
  },

  async getSnapshot(
    symbol: string,
    assetClass: AssetClass,
  ): Promise<AlpacaSnapshot | null> {
    const params = new URLSearchParams({ symbols: symbol });

    if (assetClass === 'crypto') {
      const url = `${config.dataBaseUrl}/v1beta3/crypto/${config.cryptoLoc}/snapshots?${params.toString()}`;
      const data = await alpacaFetch<{
        snapshots?: Record<string, AlpacaSnapshot>;
      }>(url);
      return data.snapshots?.[symbol] ?? null;
    }

    params.set('feed', config.stockFeed);
    const url = `${config.dataBaseUrl}/v2/stocks/snapshots?${params.toString()}`;
    const data = await alpacaFetch<Record<string, AlpacaSnapshot>>(url);
    return data?.[symbol] ?? null;
  },

  async getRecentTrades(
    symbol: string,
    assetClass: AssetClass,
    limit = 35,
  ): Promise<AlpacaTrade[]> {
    const lookbackHours = assetClass === 'crypto' ? 12 : 96;
    const startIso = new Date(Date.now() - lookbackHours * 3600 * 1000).toISOString();
    const params = new URLSearchParams({
      symbols: symbol,
      start: startIso,
      limit: String(limit),
      sort: 'desc',
    });

    if (assetClass === 'crypto') {
      const url = `${config.dataBaseUrl}/v1beta3/crypto/${config.cryptoLoc}/trades?${params.toString()}`;
      const data = await alpacaFetch<{ trades?: Record<string, AlpacaTrade[]> }>(url);
      return data.trades?.[symbol] ?? [];
    }

    params.set('feed', config.stockFeed);
    const url = `${config.dataBaseUrl}/v2/stocks/trades?${params.toString()}`;
    const data = await alpacaFetch<{
      trades?: Record<string, AlpacaTrade[]>;
      symbol_trades?: Record<string, AlpacaTrade[]>;
    }>(url);
    return data.trades?.[symbol] ?? data.symbol_trades?.[symbol] ?? [];
  },
};
