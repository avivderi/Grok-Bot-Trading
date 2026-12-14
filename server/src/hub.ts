import fs from 'node:fs';
import path from 'node:path';
import type WebSocket from 'ws';
import type {
  AlpacaAccount,
  AlpacaBar,
  AlpacaClock,
  AlpacaFillActivity,
  AlpacaOrder,
  AlpacaPosition,
  AlpacaQuote,
  AlpacaTrade,
  AlpacaTradeUpdatePayload,
  AssetClass,
  ClientWsMessage,
  LiveMarketState,
  ServerWsMessage,
  TapeTrade,
  TickDirection,
  Timeframe,
  TradeGroup,
  TradeUpdateNotice,
  UpstreamStatus,
} from '../../shared/types.js';
import { MarketWsManager } from './alpaca/marketWs.js';
import { AlpacaApiError, alpacaRest } from './alpaca/restClient.js';
import { TradeWsManager } from './alpaca/tradeWs.js';
import { CandleAggregator } from './candleAggregator.js';
import { buildTradeGroups, tagOrderSource } from './tradeModel.js';
import {
  ROOT_ENV_PATH,
  config,
  normalizeSymbol,
  reloadConfig,
  symbolsMatch,
} from './config.js';

const MAX_TAPE_ITEMS = 60;

export class MarketHub {
  private readonly clients = new Set<WebSocket>();
  private readonly marketWs = new MarketWsManager();
  private readonly tradeWs = new TradeWsManager();
  private readonly aggregator = new CandleAggregator();

  private activeSymbol: string;
  private activeAssetClass: AssetClass;
  private activeTimeframe: Timeframe = '1Min';
  private loadSeq = 0;

  private marketState: LiveMarketState;
  private tape: TapeTrade[] = [];
  private account: AlpacaAccount | null = null;
  private positions: AlpacaPosition[] = [];
  private orders: AlpacaOrder[] = [];
  private allOrders: AlpacaOrder[] = [];
  private fills: AlpacaFillActivity[] = [];
  private tradeGroups: TradeGroup[] = [];
  private clock: AlpacaClock | null = null;
  private lastWarning: string | null = null;

  private clockTimer: NodeJS.Timeout | null = null;
  private tradeRefreshTimer: NodeJS.Timeout | null = null;
  private envWatcher: fs.FSWatcher | null = null;
  private envReloadTimer: NodeJS.Timeout | null = null;

  constructor() {
    const initial = normalizeSymbol(config.defaultSymbol);
    this.activeSymbol = initial.symbol;
    this.activeAssetClass = initial.assetClass;
    this.marketState = this.createEmptyMarketState(
      this.activeSymbol,
      this.activeAssetClass,
    );

    this.wireUpstreamHandlers();
  }

  async start(): Promise<void> {
    this.startEnvWatcher();

    // Keep market clock & fallback account sync fresh every 60 seconds
    this.clockTimer = setInterval(() => {
      void this.refreshClock();
    }, 60_000);

    if (!config.isConfigured) {
      this.lastWarning =
        'מפתחות ה-API של Alpaca טרם הוגדרו בקובץ .env. יש להזין APCA_API_KEY_ID ו-APCA_API_SECRET_KEY ולשמור את הקובץ (Ctrl+S).';
      return;
    }

    await this.refreshAccountData();
    await this.refreshClock();

    // Smart default symbol: largest open position -> most recent filled order -> env default
    if (this.positions.length > 0) {
      const largest = [...this.positions].sort(
        (a, b) => Math.abs(Number(b.market_value || 0)) - Math.abs(Number(a.market_value || 0)),
      )[0];
      if (largest?.symbol) {
        const norm = normalizeSymbol(largest.symbol);
        this.activeSymbol = norm.symbol;
        this.activeAssetClass = norm.assetClass;
      }
    } else {
      const latestFilled = this.allOrders.find((o) => o.status === 'filled' && o.symbol);
      if (latestFilled?.symbol) {
        const norm = normalizeSymbol(latestFilled.symbol);
        this.activeSymbol = norm.symbol;
        this.activeAssetClass = norm.assetClass;
      }
    }

    this.tradeWs.connect();
    await this.loadSymbolAndSubscribe(this.activeSymbol, this.activeTimeframe);
  }

  async reloadCredentials(): Promise<void> {
    reloadConfig();
    console.log(
      `[Alpaca Terminal Server] Reloaded .env (mode=${config.mode}, configured=${config.isConfigured})`,
    );

    if (!config.isConfigured) {
      this.account = null;
      this.positions = [];
      this.orders = [];
      this.allOrders = [];
      this.lastWarning =
        'מפתחות ה-API של Alpaca טרם הוגדרו בקובץ .env. יש להזין APCA_API_KEY_ID ו-APCA_API_SECRET_KEY ולשמור את הקובץ (Ctrl+S).';
      this.tradeWs.reconnect();
      this.marketWs.reconnectAll();
      this.broadcast({ type: 'status', status: this.getStatus() });
      this.broadcast({
        type: 'positions_snapshot',
        account: null,
        positions: [],
        orders: [],
        allOrders: [],
      });
      this.broadcastChartHistory();
      return;
    }

    this.lastWarning = null;
    await this.refreshAccountData();
    await this.refreshClock();
    this.tradeWs.reconnect();
    this.marketWs.reconnectAll();
    this.broadcast({ type: 'status', status: this.getStatus() });
    this.broadcast({
      type: 'positions_snapshot',
      account: this.account,
      positions: this.positions,
      orders: this.orders,
      allOrders: this.allOrders,
    });
    await this.loadSymbolAndSubscribe(this.activeSymbol, this.activeTimeframe);
  }

  private startEnvWatcher(): void {
    const envDir = path.dirname(ROOT_ENV_PATH);
    if (!fs.existsSync(envDir)) return;
    try {
      this.envWatcher = fs.watch(envDir, (_eventType, filename) => {
        if (filename && filename !== '.env') return;
        if (this.envReloadTimer) clearTimeout(this.envReloadTimer);
        this.envReloadTimer = setTimeout(() => {
          void this.reloadCredentials();
        }, 300);
      });
    } catch {
      // Non-fatal if fs.watch unsupported
    }
  }

  stop(): void {
    if (this.clockTimer) clearInterval(this.clockTimer);
    if (this.tradeRefreshTimer) clearTimeout(this.tradeRefreshTimer);
    if (this.envReloadTimer) clearTimeout(this.envReloadTimer);
    this.envWatcher?.close();
    this.envWatcher = null;
    this.marketWs.dispose();
    this.tradeWs.dispose();
    for (const client of this.clients) {
      try {
        client.close();
      } catch {
        // ignore
      }
    }
    this.clients.clear();
  }

  addClient(ws: WebSocket): void {
    this.clients.add(ws);
    this.sendToClient(ws, {
      type: 'init',
      symbol: this.activeSymbol,
      assetClass: this.activeAssetClass,
      timeframe: this.activeTimeframe,
      candles: this.aggregator.getCandles(),
      market: this.marketState,
      tape: this.tape,
      account: this.account,
      positions: this.positions,
      orders: this.orders,
      allOrders: this.allOrders,
      tradeGroups: this.tradeGroups,
      clock: this.clock,
      status: this.getStatus(),
      warning: this.lastWarning,
    });

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(raw.toString()) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          this.sendToClient(ws, { type: 'error', message: 'הודעה לא תקינה מהלקוח' });
          return;
        }
        const msg = parsed as Record<string, unknown>;
        const allowedTypes = new Set(['subscribe', 'set_timeframe', 'refresh_account', 'ping']);
        if (typeof msg.type !== 'string' || !allowedTypes.has(msg.type)) {
          this.sendToClient(ws, { type: 'error', message: 'סוג הודעה לא נתמך' });
          return;
        }
        if (msg.type === 'subscribe') {
          if (typeof msg.symbol !== 'string' || !/^[A-Z0-9./\-]{1,15}$/.test(msg.symbol.trim().toUpperCase())) {
            this.sendToClient(ws, { type: 'error', message: 'סימול לא תקין' });
            return;
          }
        }
        if (msg.type === 'set_timeframe' || (msg.type === 'subscribe' && msg.timeframe !== undefined)) {
          const allowedTf = new Set(['1m', '5m', '15m', '1h', '1d']);
          if (typeof msg.timeframe !== 'string' || !allowedTf.has(msg.timeframe)) {
            this.sendToClient(ws, { type: 'error', message: 'טווח זמן לא תקין' });
            return;
          }
        }
        void this.handleClientMessage(ws, parsed as ClientWsMessage);
      } catch {
        this.sendToClient(ws, {
          type: 'error',
          message: 'הודעת JSON לא תקינה מהלקוח',
        });
      }
    });

    ws.on('close', () => {
      this.clients.delete(ws);
    });
  }

  getStatus(): UpstreamStatus {
    const market = this.marketWs.getActiveStatus();
    const trade = this.tradeWs.getStatus();
    return {
      mode: config.mode,
      configured: config.isConfigured,
      stockFeed: config.stockFeed,
      cryptoLoc: config.cryptoLoc,
      marketStream: market.status,
      tradeStream: trade.status,
      marketError: market.error,
      tradeError: trade.error,
      lastHeartbeat: new Date().toISOString(),
    };
  }

  getHealthSnapshot() {
    return {
      ok: true,
      symbol: this.activeSymbol,
      assetClass: this.activeAssetClass,
      timeframe: this.activeTimeframe,
      clients: this.clients.size,
      status: this.getStatus(),
    };
  }

  private async handleClientMessage(
    ws: WebSocket,
    msg: ClientWsMessage,
  ): Promise<void> {
    if (msg.type === 'ping') {
      this.sendToClient(ws, { type: 'status', status: this.getStatus() });
      return;
    }

    if (msg.type === 'refresh_account') {
      const wasConfigured = config.isConfigured;
      reloadConfig();
      if (!wasConfigured && config.isConfigured) {
        await this.reloadCredentials();
        return;
      }
      await this.refreshAccountData();
      this.broadcast({ type: 'status', status: this.getStatus() });
      this.broadcast({
        type: 'positions_snapshot',
        account: this.account,
        positions: this.positions,
        orders: this.orders,
        allOrders: this.allOrders,
      });
      return;
    }

    if (msg.type === 'subscribe') {
      const normalized = normalizeSymbol(msg.symbol);
      const timeframe = msg.timeframe || this.activeTimeframe;
      await this.loadSymbolAndSubscribe(normalized.symbol, timeframe);
      return;
    }

    if (msg.type === 'set_timeframe') {
      await this.loadSymbolAndSubscribe(this.activeSymbol, msg.timeframe);
    }
  }

  private async loadSymbolAndSubscribe(
    symbol: string,
    timeframe: Timeframe,
  ): Promise<void> {
    const seq = ++this.loadSeq;
    const { symbol: normSym, assetClass } = normalizeSymbol(symbol);
    const symbolChanged = normSym !== this.activeSymbol;

    this.activeSymbol = normSym;
    this.activeAssetClass = assetClass;
    this.activeTimeframe = timeframe;
    this.lastWarning = null;

    if (symbolChanged) {
      this.marketState = this.createEmptyMarketState(normSym, assetClass);
      this.tape = [];
    }

    this.syncMarketSubscriptions();

    if (!config.isConfigured) {
      this.lastWarning =
        'מפתחות ה-API של Alpaca לא הוגדרו בקובץ .env.';
      this.broadcastChartHistory();
      return;
    }

    try {
      const [bars, snapshot, recentTrades] = await Promise.all([
        alpacaRest.getHistoricalBars(normSym, assetClass, timeframe, 300),
        alpacaRest.getSnapshot(normSym, assetClass).catch(() => null),
        symbolChanged
          ? alpacaRest.getRecentTrades(normSym, assetClass, 35).catch(() => [])
          : Promise.resolve<AlpacaTrade[] | null>(null),
      ]);

      // Discard stale response if user switched symbol again while loading
      if (seq !== this.loadSeq) return;

      this.aggregator.setHistory(bars, timeframe);

      if (snapshot) {
        this.applySnapshot(snapshot);
      } else if (bars.length > 0) {
        const lastBar = bars[bars.length - 1];
        this.marketState.lastPrice = lastBar.c;
        this.marketState.updatedAt = lastBar.t;
      }

      if (recentTrades && recentTrades.length > 0) {
        // REST returns desc; build tape newest-first with uptick/downtick comparison
        const asc = [...recentTrades].reverse();
        const seeded: TapeTrade[] = [];
        let prevP: number | null = null;
        for (let idx = 0; idx < asc.length; idx++) {
          const t = asc[idx];
          const dir: TickDirection =
            prevP === null ? 'flat' : t.p > prevP ? 'up' : t.p < prevP ? 'down' : 'flat';
          prevP = t.p;
          seeded.unshift({
            id: `${t.i ?? idx}-${t.t}`,
            symbol: normSym,
            price: t.p,
            size: t.s,
            timestamp: t.t,
            direction: dir,
            sideHint: this.inferSide(t, dir),
            exchange: t.x,
          });
        }
        this.tape = seeded.slice(0, MAX_TAPE_ITEMS);
      }

      if (assetClass === 'us_equity' && this.clock && !this.clock.is_open) {
        this.lastWarning =
          'שוק המניות האמריקאי סגור כעת למסחר רגיל — מוצגים נתוני הסנאפשוט האחרונים. לתנועה רציפה 24/7 נסה סימבול קריפטו כמו BTC/USD.';
      } else if (bars.length === 0 && !snapshot) {
        this.lastWarning = `לא נמצאו נתוני מסחר עבור ${normSym}. ודא שהסימבול תקין (לדוגמה BTC/USD או AAPL).`;
      }

      this.broadcastChartHistory();
    } catch (err) {
      if (seq !== this.loadSeq) return;
      const message =
        err instanceof AlpacaApiError
          ? err.message
          : 'שגיאה בטעינת נתונים מ-Alpaca';
      this.lastWarning = message;
      this.broadcast({ type: 'error', message });
      this.broadcastChartHistory();
    }
  }

  private syncMarketSubscriptions(): void {
    const cryptoSymbols = new Set<string>();
    const stockSymbols = new Set<string>();

    if (this.activeAssetClass === 'crypto') {
      cryptoSymbols.add(this.activeSymbol);
    } else {
      stockSymbols.add(this.activeSymbol);
    }

    // Subscribe to open positions on the same single feed so P&L updates live
    for (const pos of this.positions) {
      const normalized = normalizeSymbol(pos.symbol);
      if (normalized.assetClass === 'crypto') {
        cryptoSymbols.add(normalized.symbol);
      } else {
        stockSymbols.add(normalized.symbol);
      }
    }

    this.marketWs.setSubscriptions(
      this.activeAssetClass,
      [...cryptoSymbols],
      [...stockSymbols],
    );
  }

  private wireUpstreamHandlers(): void {
    this.marketWs.on('status', () => {
      this.broadcast({ type: 'status', status: this.getStatus() });
    });

    this.tradeWs.on('status', () => {
      this.broadcast({ type: 'status', status: this.getStatus() });
    });

    this.marketWs.on('trade', (_assetClass: AssetClass, trade: AlpacaTrade & { S: string }) => {
      const symbol = trade.S;
      this.updatePositionPrices(symbol, trade.p);

      if (!symbolsMatch(symbol, this.activeSymbol)) {
        return;
      }

      const prevPrice = this.marketState.lastPrice;
      const pipDelta = prevPrice !== null ? trade.p - prevPrice : 0;
      const direction: TickDirection =
        prevPrice === null ? 'flat' : pipDelta > 0 ? 'up' : pipDelta < 0 ? 'down' : 'flat';

      this.marketState.prevPrice = prevPrice;
      this.marketState.lastPrice = trade.p;
      this.marketState.pipDelta = pipDelta;
      this.marketState.direction = direction;
      this.marketState.updatedAt = trade.t;

      if (this.marketState.dayHigh !== null) {
        this.marketState.dayHigh = Math.max(this.marketState.dayHigh, trade.p);
      }
      if (this.marketState.dayLow !== null) {
        this.marketState.dayLow = Math.min(this.marketState.dayLow, trade.p);
      }
      if (this.marketState.dayVolume !== null) {
        this.marketState.dayVolume += trade.s;
      }

      this.recomputeSessionChange();

      const tapeItem: TapeTrade = {
        id: `${trade.i ?? Date.now()}-${trade.t}-${Math.random().toString(36).slice(2, 6)}`,
        symbol: this.activeSymbol,
        price: trade.p,
        size: trade.s,
        timestamp: trade.t,
        direction,
        sideHint: this.inferSide(trade, direction),
        exchange: trade.x,
      };
      this.tape = [tapeItem, ...this.tape].slice(0, MAX_TAPE_ITEMS);

      this.broadcast({
        type: 'tick',
        symbol: this.activeSymbol,
        market: { ...this.marketState },
      });
      this.broadcast({
        type: 'tape',
        symbol: this.activeSymbol,
        trade: tapeItem,
      });

      const updatedCandle = this.aggregator.applyTrade(trade.p, trade.s, trade.t);
      if (updatedCandle) {
        this.broadcast({
          type: 'candle_update',
          symbol: this.activeSymbol,
          timeframe: this.activeTimeframe,
          candle: updatedCandle,
        });
      }
    });

    this.marketWs.on('quote', (_assetClass: AssetClass, quote: AlpacaQuote & { S: string }) => {
      if (!symbolsMatch(quote.S, this.activeSymbol)) {
        return;
      }

      const bid = quote.bp > 0 ? quote.bp : this.marketState.bidPrice;
      const ask = quote.ap > 0 ? quote.ap : this.marketState.askPrice;

      this.marketState.bidPrice = bid;
      this.marketState.bidSize = quote.bs ?? this.marketState.bidSize;
      this.marketState.askPrice = ask;
      this.marketState.askSize = quote.as ?? this.marketState.askSize;
      this.marketState.updatedAt = quote.t;

      if (bid !== null && ask !== null && ask >= bid) {
        const spread = ask - bid;
        const mid = (ask + bid) / 2;
        this.marketState.spread = spread;
        this.marketState.spreadBps = mid > 0 ? (spread / mid) * 10_000 : null;
      }

      this.broadcast({
        type: 'tick',
        symbol: this.activeSymbol,
        market: { ...this.marketState },
      });
    });

    this.marketWs.on('bar', (_assetClass: AssetClass, bar: AlpacaBar & { S: string }) => {
      if (!symbolsMatch(bar.S, this.activeSymbol)) {
        return;
      }
      const updatedCandle = this.aggregator.applyOfficialBar(bar);
      if (updatedCandle) {
        this.broadcast({
          type: 'candle_update',
          symbol: this.activeSymbol,
          timeframe: this.activeTimeframe,
          candle: updatedCandle,
        });
      }
    });

    this.tradeWs.on('trade_update', (payload: AlpacaTradeUpdatePayload) => {
      const notice: TradeUpdateNotice = {
        id: payload.execution_id || `${payload.order.id}-${payload.timestamp}`,
        event: payload.event,
        symbol: payload.order.symbol,
        side: payload.order.side,
        qty: payload.qty ?? payload.order.qty,
        price: payload.price ?? payload.order.filled_avg_price ?? payload.order.limit_price,
        status: payload.order.status,
        timestamp: payload.timestamp,
      };

      // Debounce rapid burst of trade_updates slightly when refreshing full REST state
      if (this.tradeRefreshTimer) clearTimeout(this.tradeRefreshTimer);
      this.tradeRefreshTimer = setTimeout(async () => {
        await this.refreshAccountData();
        this.syncMarketSubscriptions();
        this.broadcast({
          type: 'trade_update',
          update: notice,
          positions: this.positions,
          orders: this.orders,
          allOrders: this.allOrders,
          account: this.account,
        });
      }, 150);
    });
  }

  private applySnapshot(snap: {
    latestTrade?: AlpacaTrade;
    latestQuote?: AlpacaQuote;
    dailyBar?: AlpacaBar;
    prevDailyBar?: AlpacaBar;
  }): void {
    const lastTradePrice = snap.latestTrade?.p ?? snap.dailyBar?.c ?? null;
    const prevClose = snap.prevDailyBar?.c ?? null;

    this.marketState.lastPrice = lastTradePrice;
    this.marketState.prevPrice = lastTradePrice;
    this.marketState.pipDelta = 0;
    this.marketState.direction = 'flat';
    this.marketState.prevClose = prevClose;

    if (snap.latestQuote) {
      const bp = snap.latestQuote.bp > 0 ? snap.latestQuote.bp : null;
      const ap = snap.latestQuote.ap > 0 ? snap.latestQuote.ap : null;
      this.marketState.bidPrice = bp;
      this.marketState.bidSize = snap.latestQuote.bs ?? null;
      this.marketState.askPrice = ap;
      this.marketState.askSize = snap.latestQuote.as ?? null;
      if (bp !== null && ap !== null && ap >= bp) {
        const spread = ap - bp;
        const mid = (ap + bp) / 2;
        this.marketState.spread = spread;
        this.marketState.spreadBps = mid > 0 ? (spread / mid) * 10_000 : null;
      }
    }

    if (snap.dailyBar) {
      this.marketState.dayHigh = snap.dailyBar.h;
      this.marketState.dayLow = snap.dailyBar.l;
      this.marketState.dayVolume = snap.dailyBar.v;
    }

    this.marketState.updatedAt =
      snap.latestTrade?.t ?? snap.latestQuote?.t ?? snap.dailyBar?.t ?? null;

    this.recomputeSessionChange();
  }

  private recomputeSessionChange(): void {
    const { lastPrice, prevClose } = this.marketState;
    if (lastPrice !== null && prevClose !== null && prevClose > 0) {
      const diff = lastPrice - prevClose;
      this.marketState.changeAbs = diff;
      this.marketState.changePct = (diff / prevClose) * 100;
    }
  }

  private updatePositionPrices(streamSymbol: string, price: number): void {
    let touched = false;
    for (const pos of this.positions) {
      if (!symbolsMatch(pos.symbol, streamSymbol)) continue;
      touched = true;
      const qtyRaw = Number(pos.qty);
      const signedQty =
        pos.side === 'short' ? -Math.abs(qtyRaw) : Math.abs(qtyRaw);
      const avgEntry = Number(pos.avg_entry_price);
      const costBasisAbs = Math.abs(Number(pos.cost_basis) || avgEntry * Math.abs(signedQty));
      const unrealizedPl = (price - avgEntry) * signedQty;
      const unrealizedPlpc = costBasisAbs > 0 ? unrealizedPl / costBasisAbs : 0;

      pos.current_price = String(price);
      pos.market_value = (price * signedQty).toFixed(2);
      pos.unrealized_pl = unrealizedPl.toFixed(2);
      pos.unrealized_plpc = unrealizedPlpc.toFixed(6);

      this.broadcast({
        type: 'position_price',
        symbol: pos.symbol,
        price,
      });
    }
    void touched;
  }

  private inferSide(
    trade: AlpacaTrade,
    direction: TickDirection,
  ): 'buy' | 'sell' | 'neutral' {
    if (trade.tks === 'B') return 'buy';
    if (trade.tks === 'S') return 'sell';

    const { bidPrice, askPrice } = this.marketState;
    if (bidPrice !== null && askPrice !== null && askPrice > bidPrice) {
      if (trade.p >= askPrice) return 'buy';
      if (trade.p <= bidPrice) return 'sell';
    }

    if (direction === 'up') return 'buy';
    if (direction === 'down') return 'sell';
    return 'neutral';
  }

  getTradeGroups(symbol?: string): TradeGroup[] {
    if (!symbol) return this.tradeGroups;
    const norm = normalizeSymbol(symbol).symbol;
    return this.tradeGroups.filter((g) => g.symbol === norm);
  }

  private async refreshAccountData(): Promise<void> {
    if (!config.isConfigured) return;
    try {
      const [account, positions, openOrders, allOrders, fills] = await Promise.all([
        alpacaRest.getAccount(),
        alpacaRest.getPositions(),
        alpacaRest.getOrders('open', 100),
        alpacaRest.getAllOrdersPaginated(config.maxOrderHistory),
        alpacaRest.getFillActivities().catch(() => [] as AlpacaFillActivity[]),
      ]);
      this.account = account;
      this.positions = positions;
      this.orders = openOrders.map((o) => ({
        ...o,
        source: tagOrderSource(o, config.grokOrderPrefix),
      }));
      this.allOrders = allOrders.map((o) => ({
        ...o,
        source: tagOrderSource(o, config.grokOrderPrefix),
      }));
      this.fills = fills;
      this.tradeGroups = buildTradeGroups(this.allOrders, this.fills, config.grokOrderPrefix);
      this.broadcast({ type: 'trade_model', tradeGroups: this.tradeGroups });
      this.syncMarketSubscriptions();
    } catch (err) {
      console.error('[Hub] refreshAccountData error:', err instanceof Error ? err.message : err);
      const message =
        err instanceof AlpacaApiError
          ? 'שגיאה בטעינת נתוני החשבון והפקודות מ-Alpaca.'
          : 'שגיאה בטעינת נתוני החשבון והפוזיציות.';
      this.broadcast({ type: 'error', message });
    }
  }

  private async refreshClock(): Promise<void> {
    if (!config.isConfigured) return;
    try {
      const clock = await alpacaRest.getClock();
      this.clock = clock;
      this.broadcast({ type: 'clock', clock });
    } catch {
      // Non-fatal
    }
  }

  private createEmptyMarketState(
    symbol: string,
    assetClass: AssetClass,
  ): LiveMarketState {
    return {
      symbol,
      assetClass,
      lastPrice: null,
      prevPrice: null,
      pipDelta: 0,
      direction: 'flat',
      bidPrice: null,
      bidSize: null,
      askPrice: null,
      askSize: null,
      spread: null,
      spreadBps: null,
      prevClose: null,
      changeAbs: null,
      changePct: null,
      dayHigh: null,
      dayLow: null,
      dayVolume: null,
      updatedAt: null,
    };
  }

  private broadcastChartHistory(): void {
    this.broadcast({
      type: 'chart_history',
      symbol: this.activeSymbol,
      assetClass: this.activeAssetClass,
      timeframe: this.activeTimeframe,
      candles: this.aggregator.getCandles(),
      market: this.marketState,
      tape: this.tape,
      warning: this.lastWarning,
    });
  }

  private broadcast(msg: ServerWsMessage): void {
    if (this.clients.size === 0) return;
    const payload = JSON.stringify(msg);
    for (const client of this.clients) {
      if (client.readyState === client.OPEN) {
        client.send(payload);
      }
    }
  }

  private sendToClient(client: WebSocket, msg: ServerWsMessage): void {
    if (client.readyState === client.OPEN) {
      client.send(JSON.stringify(msg));
    }
  }
}
