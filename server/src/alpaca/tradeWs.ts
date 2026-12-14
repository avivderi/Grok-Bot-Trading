import { EventEmitter } from 'node:events';
import WebSocket from 'ws';
import type {
  AlpacaTradeUpdatePayload,
  StreamConnectionStatus,
} from '../../../shared/types.js';
import { config, getTradingStreamUrl } from '../config.js';

interface TradingStreamMsg {
  stream: string;
  data: Record<string, unknown>;
}

export function buildTradeAuthPayload(key: string, secret: string) {
  return {
    action: 'auth' as const,
    key,
    secret,
  };
}

function rawDataToUtf8(raw: WebSocket.RawData): string {
  if (typeof raw === 'string') return raw;
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

function redactSecrets(text: string): string {
  let out = text;
  if (config.alpacaKeyId) out = out.split(config.alpacaKeyId).join('***KEY***');
  if (config.alpacaSecretKey) out = out.split(config.alpacaSecretKey).join('***SECRET***');
  return out;
}

export class TradeWsManager extends EventEmitter {
  private ws: WebSocket | null = null;
  private status: StreamConnectionStatus = 'disconnected';
  private lastError: string | null = null;
  private reconnectAttempt = 0;
  private authFailed = false;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private disposed = false;

  getStatus(): { status: StreamConnectionStatus; error: string | null } {
    return { status: this.status, error: this.lastError };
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
    const url = getTradingStreamUrl(config.tradingBaseUrl);
    this.updateStatus(this.reconnectAttempt > 0 ? 'reconnecting' : 'connecting', null);

    const ws = new WebSocket(url);
    this.ws = ws;

    ws.on('open', () => {
      this.sendJson(buildTradeAuthPayload(config.alpacaKeyId, config.alpacaSecretKey));
    });

    ws.on('message', (raw) => {
      // Alpaca Trading WebSocket sends binary frames containing UTF-8 JSON
      const text = rawDataToUtf8(raw);
      let msg: TradingStreamMsg;
      try {
        msg = JSON.parse(text) as TradingStreamMsg;
      } catch {
        return;
      }

      if (msg.stream === 'authorization') {
        const authStatus = msg.data?.status;
        if (authStatus === 'authorized') {
          this.authFailed = false;
          this.reconnectAttempt = 0;
          this.updateStatus('connected', null);
          this.sendJson({
            action: 'listen',
            data: {
              streams: ['trade_updates'],
            },
          });
        } else {
          this.authFailed = true;
          console.error('[tradeWs] authorization failed:', redactSecrets(text));
          this.updateStatus('error', 'הזדהות נכשלה — עדכן מפתחות');
          ws.close();
        }
        return;
      }

      if (msg.stream === 'listening') {
        return;
      }

      if (msg.stream === 'trade_updates') {
        this.emit('trade_update', msg.data as unknown as AlpacaTradeUpdatePayload);
      }
    });

    ws.on('error', (err) => {
      this.updateStatus('error', err.message);
    });

    ws.on('close', (code) => {
      this.ws = null;
      if (this.disposed) {
        this.updateStatus('disconnected', null);
        return;
      }
      this.scheduleReconnect(`Trading stream closed (${code})`);
    });
  }

  reconnect(): void {
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.authFailed = false;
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
    if (config.isConfigured && !this.disposed) {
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

  private sendJson(payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private scheduleReconnect(reason: string): void {
    if (this.disposed || !config.isConfigured || this.authFailed) return;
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
    this.emit('status');
  }
}
