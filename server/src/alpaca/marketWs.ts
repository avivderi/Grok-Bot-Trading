import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type {
  AlpacaBar,
  AlpacaQuote,
  AlpacaTrade,
  AssetClass,
  StreamConnectionStatus,
} from '../../../shared/types.js';
import { config, getMarketStreamUrl } from '../config.js';

interface AlpacaStreamControlMsg {
  T: 'success' | 'error' | 'subscription';
  msg?: string;
  code?: number;
  trades?: string[];
  quotes?: string[];
  bars?: string[];
}

type AlpacaMarketMessage =
  | AlpacaStreamControlMsg
  | (AlpacaTrade & { T: 't'; S: string })
  | (AlpacaQuote & { T: 'q'; S: string })
  | (AlpacaBar & { T: 'b' | 'd'; S: string });

class SingleFeedSocket {
  readonly assetClass: AssetClass;
  private ws: WebSocket | null = null;
  private authenticated = false;
  private desiredSymbols = new Set<string>();
  private activeSymbols = new Set<string>();
  private status: StreamConnectionStatus = 'disconnected';
  private lastError: string | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private disposed = false;

  constructor(
    assetClass: AssetClass,
    private readonly emitter: MarketWsManager,
  ) {
    this.assetClass = assetClass;
  }

  getStatus(): { status: StreamConnectionStatus; error: string | null } {
    return { status: this.status, error: this.lastError };
  }

  setSubscriptions(symbols: string[]): void {
    const next = new Set(symbols.map((s) => s.toUpperCase()));
    const prev = this.desiredSymbols;

    const toRemove = [...prev].filter((s) => !next.has(s));
    const toAdd = [...next].filter((s) => !prev.has(s));
    this.desiredSymbols = next;

    if (next.size === 0) {
      if (this.authenticated && this.ws?.readyState === WebSocket.OPEN && toRemove.length > 0) {
        this.sendUnsubscribe(toRemove);
      }
      return;
    }

    if (!this.ws || this.ws.readyState === WebSocket.CLOSED || this.ws.readyState === WebSocket.CLOSING) {
      this.connect();
      return;
    }

    if (this.authenticated && this.ws.readyState === WebSocket.OPEN) {
      if (toRemove.length > 0) {
        this.sendUnsubscribe(toRemove);
      }
      if (toAdd.length > 0) {
        this.sendSubscribe(toAdd);
      }
    }
  }

  connect(): void {
    if (this.disposed || !config.isConfigured) return;
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN ||
        this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    this.clearReconnectTimer();
    const url = getMarketStreamUrl(this.assetClass);
    this.updateStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting', null);

    const ws = new WebSocket(url);
    this.ws = ws;
    this.authenticated = false;
    this.activeSymbols.clear();

    ws.on('open', () => {
      // Wait for {"T":"success","msg":"connected"} or authenticate directly
      this.lastError = null;
    });

    ws.on('message', (raw) => {
      const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
      let messages: AlpacaMarketMessage[];
      try {
        const parsed = JSON.parse(text);
        messages = Array.isArray(parsed) ? parsed : [parsed];
      } catch {
        return;
      }

      for (const msg of messages) {
        this.handleMessage(msg);
      }
    });

    ws.on('error', (err) => {
      this.updateStatus('error', err.message);
    });

    ws.on('close', (code, reasonBuffer) => {
      this.authenticated = false;
      this.activeSymbols.clear();
      this.ws = null;

      if (this.disposed || this.desiredSymbols.size === 0) {
        this.updateStatus('disconnected', null);
        return;
      }

      const reason = reasonBuffer?.toString('utf8') || '';
      const errMsg = reason ? `WebSocket closed (${code}): ${reason}` : `WebSocket closed (${code})`;
      this.scheduleReconnect(errMsg);
    });
  }

  reconnect(): void {
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.authenticated = false;
    this.activeSymbols.clear();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.removeAllListeners();
        old.close();
      } catch {
        // ignore
      }
    }
    if (this.desiredSymbols.size > 0 && config.isConfigured && !this.disposed) {
      this.connect();
    } else if (!config.isConfigured) {
      this.updateStatus('disconnected', null);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearReconnectTimer();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private handleMessage(msg: AlpacaMarketMessage): void {
    if (msg.T === 'success') {
      if (msg.msg === 'connected') {
        this.sendJson({
          action: 'auth',
          key: config.alpacaKeyId,
          secret: config.alpacaSecretKey,
        });
      } else if (msg.msg === 'authenticated') {
        this.authenticated = true;
        this.reconnectAttempt = 0;
        this.updateStatus('connected', null);
        const initial = [...this.desiredSymbols];
        if (initial.length > 0) {
          this.sendSubscribe(initial);
        }
      }
      return;
    }

    if (msg.T === 'error') {
      const errorText = `Alpaca stream error${msg.code ? ` [${msg.code}]` : ''}: ${msg.msg || 'Unknown error'}`;
      // Fatal auth error: don't hammer Alpaca in a fast loop
      if (msg.code === 401 || msg.code === 402 || msg.code === 403) {
        this.updateStatus('error', errorText);
        this.ws?.close();
        this.reconnectAttempt = 5;
      } else {
        this.updateStatus('error', errorText);
      }
      return;
    }

    if (msg.T === 'subscription') {
      this.activeSymbols = new Set([
        ...(msg.trades ?? []),
        ...(msg.quotes ?? []),
        ...(msg.bars ?? []),
      ]);
      return;
    }

    if (msg.T === 't') {
      this.emitter.emit('trade', this.assetClass, msg);
    } else if (msg.T === 'q') {
      this.emitter.emit('quote', this.assetClass, msg);
    } else if (msg.T === 'b') {
      this.emitter.emit('bar', this.assetClass, msg);
    }
  }

  private sendSubscribe(symbols: string[]): void {
    if (!symbols.length) return;
    this.sendJson({
      action: 'subscribe',
      trades: symbols,
      quotes: symbols,
      bars: symbols,
    });
  }

  private sendUnsubscribe(symbols: string[]): void {
    const currentlySubscribed = symbols.filter((s) => this.activeSymbols.has(s));
    const list = currentlySubscribed.length > 0 ? currentlySubscribed : symbols;
    if (!list.length) return;
    this.sendJson({
      action: 'unsubscribe',
      trades: list,
      quotes: list,
      bars: list,
    });
  }

  private sendJson(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private scheduleReconnect(reason: string): void {
    this.clearReconnectTimer();
    const attempt = this.reconnectAttempt++;
    const baseMs = Math.min(1000 * 2 ** attempt, 30_000);
    const jitter = Math.floor(Math.random() * 500);
    const delayMs = baseMs + jitter;

    this.updateStatus('reconnecting', `${reason} — reconnecting in ${Math.round(delayMs / 1000)}s`);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private updateStatus(status: StreamConnectionStatus, error: string | null): void {
    this.status = status;
    this.lastError = error;
    this.emitter.emit('status');
  }
}

export class MarketWsManager extends EventEmitter {
  private readonly cryptoFeed: SingleFeedSocket;
  private readonly stockFeed: SingleFeedSocket;
  private activeAssetClass: AssetClass = 'crypto';

  constructor() {
    super();
    this.cryptoFeed = new SingleFeedSocket('crypto', this);
    this.stockFeed = new SingleFeedSocket('us_equity', this);
  }

  setSubscriptions(
    activeAssetClass: AssetClass,
    cryptoSymbols: string[],
    stockSymbols: string[],
  ): void {
    this.activeAssetClass = activeAssetClass;
    this.cryptoFeed.setSubscriptions(cryptoSymbols);
    this.stockFeed.setSubscriptions(stockSymbols);
  }

  getActiveStatus(): { status: StreamConnectionStatus; error: string | null } {
    return this.activeAssetClass === 'crypto'
      ? this.cryptoFeed.getStatus()
      : this.stockFeed.getStatus();
  }

  reconnectAll(): void {
    this.cryptoFeed.reconnect();
    this.stockFeed.reconnect();
  }

  reconnect(): void {
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.authenticated = false;
    this.activeSymbols.clear();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.removeAllListeners();
        old.close();
      } catch {
        // ignore
      }
    }
    if (this.desiredSymbols.size > 0 && config.isConfigured && !this.disposed) {
      this.connect();
    } else if (!config.isConfigured) {
      this.updateStatus('disconnected', null);
    }
  }

  dispose(): void {
    this.cryptoFeed.dispose();
    this.stockFeed.dispose();
  }
}
