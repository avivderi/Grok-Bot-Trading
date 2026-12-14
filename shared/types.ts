export type AssetClass = 'crypto' | 'us_equity';

export type Timeframe = '1Min' | '5Min' | '15Min' | '1Hour' | '1Day';

export type PortfolioPeriod = '1D' | '1W' | '1M' | '3M' | '1A';

export interface AlpacaPortfolioHistory {
  timestamp: number[];
  equity: number[];
  profit_loss: number[];
  profit_loss_pct: (number | null)[];
  base_value: number;
  timeframe: string;
}

export type StreamConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'error';

export type TradingMode = 'paper' | 'live';

// =============================================================================
// Official Alpaca Trading API v2 Schemas
// =============================================================================

export interface AlpacaAccount {
  id: string;
  account_number: string;
  status: string;
  currency: string;
  cash: string;
  portfolio_value: string;
  equity: string;
  last_equity: string;
  buying_power: string;
  regt_buying_power?: string;
  daytrading_buying_power?: string;
  long_market_value: string;
  short_market_value: string;
  pattern_day_trader: boolean;
  trading_blocked: boolean;
  account_blocked: boolean;
}

export interface AlpacaPosition {
  asset_id: string;
  symbol: string;
  exchange: string;
  asset_class: 'us_equity' | 'crypto' | string;
  qty: string;
  avg_entry_price: string;
  side: 'long' | 'short';
  market_value: string;
  cost_basis: string;
  unrealized_pl: string;
  unrealized_plpc: string;
  unrealized_intraday_pl: string;
  unrealized_intraday_plpc: string;
  current_price: string;
  lastday_price: string;
  change_today: string;
}

export interface AlpacaOrder {
  id: string;
  client_order_id: string;
  created_at: string;
  updated_at: string;
  submitted_at: string;
  filled_at: string | null;
  expired_at: string | null;
  canceled_at: string | null;
  failed_at: string | null;
  asset_id: string;
  symbol: string;
  asset_class: 'us_equity' | 'crypto' | string;
  notional: string | null;
  qty: string | null;
  filled_qty: string;
  filled_avg_price: string | null;
  order_class: 'simple' | 'bracket' | 'oco' | 'oto' | string;
  order_type?: string;
  type: string;
  side: 'buy' | 'sell';
  time_in_force: string;
  limit_price: string | null;
  stop_price: string | null;
  status: string;
  extended_hours: boolean;
  legs?: AlpacaOrder[];
  parent_order_id?: string | null;
  trail_percent?: string | null;
  trail_price?: string | null;
  hwm?: string | null;
  position_intent?: string | null;
  replaced_by?: string | null;
  source?: 'grok' | 'manual';
}

export interface AlpacaFillActivity {
  id: string;
  activity_type: 'FILL' | string;
  transaction_time: string;
  type: 'fill' | 'partial_fill' | string;
  price: string;
  qty: string;
  side: 'buy' | 'sell';
  symbol: string;
  leaves_qty: string;
  order_id: string;
  cum_qty: string;
  order_status: string;
}

export interface AlpacaAsset {
  id: string;
  class: 'us_equity' | 'crypto' | string;
  exchange: string;
  symbol: string;
  name: string;
  status: string;
  tradable: boolean;
  marginable?: boolean;
  shortable?: boolean;
  fractionable?: boolean;
}

export interface TradeGroup {
  id: string;
  symbol: string;
  side: 'long' | 'short';
  status: 'pending' | 'open' | 'closed' | 'canceled';
  source?: 'grok' | 'manual';
  entry: {
    orderId: string;
    type: string;
    limit?: number;
    fillPrice?: number;
    qty: number;
    time?: string;
  };
  stop?: {
    orderId: string;
    price: number;
    limit?: number;
    status: string;
  };
  target?: {
    orderId: string;
    price: number;
    status: string;
  };
  exit?: {
    fillPrice: number;
    qty: number;
    time: string;
    reason: 'target' | 'stop' | 'manual' | 'other';
  };
  pnl?: {
    abs: number;
    pct: number;
    rMultiple?: number;
  };
  trailing?: {
    percent?: number;
    price?: number;
    hwm?: number;
  };
}

export interface AlpacaClock {
  timestamp: string;
  is_open: boolean;
  next_open: string;
  next_close: string;
}

// =============================================================================
// Official Alpaca Market Data Schemas (REST & WebSocket)
// =============================================================================

export interface AlpacaBar {
  T?: 'b' | 'd';
  S?: string;
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  n?: number;
  vw?: number;
}

export interface AlpacaTrade {
  T?: 't';
  S?: string;
  t: string;
  p: number;
  s: number;
  i?: number;
  x?: string;
  c?: string[];
  z?: string;
  tks?: 'B' | 'S' | string;
}

export interface AlpacaQuote {
  T?: 'q';
  S?: string;
  t: string;
  bp: number;
  bs: number;
  ap: number;
  as: number;
  bx?: string;
  ax?: string;
  x?: string;
  c?: string[];
}

export interface AlpacaSnapshot {
  latestTrade?: AlpacaTrade;
  latestQuote?: AlpacaQuote;
  minuteBar?: AlpacaBar;
  dailyBar?: AlpacaBar;
  prevDailyBar?: AlpacaBar;
}

export interface AlpacaTradeUpdatePayload {
  event:
    | 'new'
    | 'fill'
    | 'partial_fill'
    | 'canceled'
    | 'expired'
    | 'done_for_day'
    | 'replaced'
    | 'rejected'
    | 'pending_new'
    | 'stopped'
    | 'pending_cancel'
    | 'pending_replace'
    | 'calculated'
    | 'suspended'
    | 'order_cancel_rejected'
    | string;
  execution_id?: string;
  order: AlpacaOrder;
  position_qty?: string;
  price?: string;
  qty?: string;
  timestamp: string;
}

// =============================================================================
// Normalized Local Server <-> Client Protocol
// =============================================================================

export interface CandlePoint {
  /** Unix epoch seconds (required by TradingView lightweight-charts) */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type TickDirection = 'up' | 'down' | 'flat';

export interface LiveMarketState {
  symbol: string;
  assetClass: AssetClass;
  lastPrice: number | null;
  prevPrice: number | null;
  pipDelta: number;
  direction: TickDirection;
  bidPrice: number | null;
  bidSize: number | null;
  askPrice: number | null;
  askSize: number | null;
  spread: number | null;
  spreadBps: number | null;
  prevClose: number | null;
  changeAbs: number | null;
  changePct: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  dayVolume: number | null;
  updatedAt: string | null;
}

export interface TapeTrade {
  id: string;
  symbol: string;
  price: number;
  size: number;
  timestamp: string;
  direction: TickDirection;
  sideHint: 'buy' | 'sell' | 'neutral';
  exchange?: string;
}

export interface UpstreamStatus {
  mode: TradingMode;
  configured: boolean;
  stockFeed?: 'iex' | 'sip';
  cryptoLoc?: string;
  marketStream: StreamConnectionStatus;
  tradeStream: StreamConnectionStatus;
  marketError?: string | null;
  tradeError?: string | null;
  lastHeartbeat: string;
}

export interface TradeUpdateNotice {
  id: string;
  event: string;
  symbol: string;
  side: string;
  qty: string | null;
  price: string | null;
  status: string;
  timestamp: string;
}

// Client -> Server WebSocket messages
export type ClientWsMessage =
  | { type: 'subscribe'; symbol: string; timeframe: Timeframe }
  | { type: 'set_timeframe'; timeframe: Timeframe }
  | { type: 'refresh_account' }
  | { type: 'ping' };

// Server -> Client WebSocket messages
export type ServerWsMessage =
  | { type: 'trade_model'; tradeGroups: TradeGroup[] }
  | {
      type: 'init';
      symbol: string;
      assetClass: AssetClass;
      timeframe: Timeframe;
      candles: CandlePoint[];
      market: LiveMarketState;
      tape: TapeTrade[];
      account: AlpacaAccount | null;
      positions: AlpacaPosition[];
      orders: AlpacaOrder[];
      allOrders: AlpacaOrder[];
      tradeGroups?: TradeGroup[];
      clock: AlpacaClock | null;
      status: UpstreamStatus;
      warning?: string | null;
    }
  | {
      type: 'chart_history';
      symbol: string;
      assetClass: AssetClass;
      timeframe: Timeframe;
      candles: CandlePoint[];
      market: LiveMarketState;
      tape: TapeTrade[];
      warning?: string | null;
    }
  | {
      type: 'candle_update';
      symbol: string;
      timeframe: Timeframe;
      candle: CandlePoint;
    }
  | {
      type: 'tick';
      symbol: string;
      market: LiveMarketState;
    }
  | {
      type: 'tape';
      symbol: string;
      trade: TapeTrade;
    }
  | {
      type: 'positions_snapshot';
      account: AlpacaAccount | null;
      positions: AlpacaPosition[];
      orders: AlpacaOrder[];
      allOrders: AlpacaOrder[];
    }
  | {
      type: 'position_price';
      symbol: string;
      price: number;
    }
  | {
      type: 'trade_update';
      update: TradeUpdateNotice;
      positions: AlpacaPosition[];
      orders: AlpacaOrder[];
      allOrders: AlpacaOrder[];
      account: AlpacaAccount | null;
    }
  | {
      type: 'clock';
      clock: AlpacaClock;
    }
  | {
      type: 'status';
      status: UpstreamStatus;
    }
  | {
      type: 'error';
      message: string;
    };
