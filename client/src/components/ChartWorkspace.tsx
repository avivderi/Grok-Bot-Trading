import { memo, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Bot,
  Crosshair,
  ListOrdered,
  Search,
} from 'lucide-react';
import type {
  AlpacaOrder,
  AlpacaPosition,
  CandlePoint,
  LiveMarketState,
  TapeTrade,
  Timeframe,
  TradeGroup,
} from '../../../shared/types';
import type { ChartListener } from '../hooks/useMarketSocket';
import {
  formatDateTimeET,
  formatDateTimeIL,
  formatPrice,
  formatSize,
  formatTime,
  symbolsMatch,
  translateOrderStatus,
  translateOrderType,
  translateTimeInForce,
} from '../utils/format';
import {
  PriceChart,
  type GrokChartTrade,
  type PriceChartHandle,
} from './PriceChart';
import { TickerHeader } from './TickerHeader';

const PRESET_SYMBOLS = ['BTC/USD', 'ETH/USD', 'SOL/USD', 'AAPL', 'NVDA', 'TSLA', 'SPY', 'MSFT'];

interface ChartWorkspaceProps {
  symbol: string;
  timeframe: Timeframe;
  market: LiveMarketState | null;
  tape: TapeTrade[];
  positions: AlpacaPosition[];
  openOrders: AlpacaOrder[];
  allOrders: AlpacaOrder[];
  tradeGroups?: TradeGroup[];
  candles: CandlePoint[];
  hasCandles: boolean;
  configured: boolean;
  onSelectSymbol: (symbol: string) => void;
  onChangeTimeframe: (tf: Timeframe) => void;
  subscribeChartListener: (listener: ChartListener) => () => void;
}

function buildTradesFromOrders(orders: AlpacaOrder[]): GrokChartTrade[] {
  const result: GrokChartTrade[] = [];
  for (const ord of orders) {
    if (ord.status !== 'filled' && ord.status !== 'partially_filled') continue;
    const tsIso = ord.filled_at || ord.updated_at || ord.submitted_at;
    const ms = new Date(tsIso).getTime();
    if (!Number.isFinite(ms)) continue;

    const price = Number(ord.filled_avg_price || ord.limit_price || ord.stop_price || 0);
    const qty = Number(ord.filled_qty || ord.qty || 0);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(qty) || qty <= 0) continue;

    result.push({
      id: ord.id,
      symbol: ord.symbol,
      side: ord.side,
      qty,
      price,
      timestampIso: tsIso,
      unixSec: Math.floor(ms / 1000),
      status: ord.status,
      orderType: ord.type,
    });
  }
  return result.sort((a, b) => b.unixSec - a.unixSec);
}

function buildDemoPreviewTrades(symbol: string, candles: CandlePoint[]): GrokChartTrade[] {
  if (candles.length < 15) return [];
  const picks = [
    { idx: Math.floor(candles.length * 0.25), side: 'buy' as const, qty: 4 },
    { idx: Math.floor(candles.length * 0.48), side: 'sell' as const, qty: 2 },
    { idx: Math.floor(candles.length * 0.68), side: 'buy' as const, qty: 5 },
    { idx: Math.floor(candles.length * 0.86), side: 'sell' as const, qty: 7 },
  ];
  const out: GrokChartTrade[] = [];
  for (let i = 0; i < picks.length; i++) {
    const p = picks[i];
    const bar = candles[p.idx];
    if (!bar) continue;
    out.push({
      id: `demo-preview-${i}`,
      symbol,
      side: p.side,
      qty: p.qty,
      price: bar.close,
      timestampIso: new Date(bar.time * 1000).toISOString(),
      unixSec: bar.time,
      status: 'filled',
      orderType: 'market',
      isDemoPreview: true,
    });
  }
  return out.reverse();
}

export const ChartWorkspace = memo(function ChartWorkspace({
  symbol,
  timeframe,
  market,
  tape,
  positions,
  openOrders,
  allOrders,
  tradeGroups = [],
  candles,
  hasCandles,
  configured,
  onSelectSymbol,
  onChangeTimeframe,
  subscribeChartListener,
}: ChartWorkspaceProps) {
  const chartRef = useRef<PriceChartHandle | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [sideTab, setSideTab] = useState<'grok' | 'tape'>('grok');
  const [selectedTradeId, setSelectedTradeId] = useState<string | null>(null);
  const [showDemoPreview, setShowDemoPreview] = useState<boolean>(false);
  const [chartEngine, setChartEngine] = useState<'grok' | 'tradingview'>(() => {
    try {
      const saved = localStorage.getItem('grok_chart_engine');
      return saved === 'tradingview' ? 'tradingview' : 'grok';
    } catch {
      return 'grok';
    }
  });
  const handleChangeChartEngine = (engine: 'grok' | 'tradingview') => {
    setChartEngine(engine);
    try {
      localStorage.setItem('grok_chart_engine', engine);
    } catch {
      // ignore
    }
  };

  const allRealTrades = useMemo(() => buildTradesFromOrders(allOrders), [allOrders]);

  const symbolRealTrades = useMemo(
    () => allRealTrades.filter((t) => symbolsMatch(t.symbol, symbol)),
    [allRealTrades, symbol],
  );

  const hasRealTradesOnSymbol = symbolRealTrades.length > 0;

  const displayedTrades = useMemo(() => {
    if (hasRealTradesOnSymbol) return symbolRealTrades;
    if (showDemoPreview) return buildDemoPreviewTrades(symbol, candles);
    return [];
  }, [candles, hasRealTradesOnSymbol, showDemoPreview, symbol, symbolRealTrades]);

  const activePosition = useMemo(
    () => positions.find((p) => symbolsMatch(p.symbol, symbol)) ?? null,
    [positions, symbol],
  );

  const symbolOpenOrders = useMemo(
    () => openOrders.filter((o) => symbolsMatch(o.symbol, symbol)),
    [openOrders, symbol],
  );

  // Build symbol chips: prioritize symbols with Grok trades or open positions
  const symbolCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of allRealTrades) {
      counts.set(t.symbol, (counts.get(t.symbol) ?? 0) + 1);
    }
    for (const p of positions) {
      if (!counts.has(p.symbol)) counts.set(p.symbol, 0);
    }
    return counts;
  }, [allRealTrades, positions]);

  const mergedChips = useMemo(() => {
    const list: string[] = [];
    for (const sym of symbolCounts.keys()) {
      list.push(sym);
    }
    for (const preset of PRESET_SYMBOLS) {
      if (!list.some((s) => symbolsMatch(s, preset))) {
        list.push(preset);
      }
    }
    return list;
  }, [symbolCounts]);

  const otherTradedSymbols = useMemo(() => {
    const seen = new Set<string>();
    const out: { symbol: string; count: number }[] = [];
    for (const [sym, count] of symbolCounts.entries()) {
      if (!symbolsMatch(sym, symbol) && !seen.has(sym) && count > 0) {
        seen.add(sym);
        out.push({ symbol: sym, count });
      }
    }
    return out;
  }, [symbol, symbolCounts]);

  const selectedOrderDetail = useMemo(() => {
    if (!selectedTradeId) return null;
    return allOrders.find((o) => o.id === selectedTradeId) ?? null;
  }, [allOrders, selectedTradeId]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim().toUpperCase();
    if (!cleaned) return;
    onSelectSymbol(cleaned);
    setSearchInput('');
  };

  const handleSelectTrade = (trade: GrokChartTrade) => {
    setSelectedTradeId(trade.id);
    chartRef.current?.focusTimestamp(trade.unixSec);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Page Title */}
      <div className="page-header">
        <div>
          <h1 className="page-title">גרף מחיר ועסקאות Grok</h1>
          <p className="page-subtitle">
            צפייה חיה בנרות המחיר עם חצי הקנייה והמכירה שביצע הסוכן בחשבון Alpaca
          </p>
        </div>

        {otherTradedSymbols.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="text-muted" style={{ fontSize: '0.8125rem' }}>
              סימולים עם עסקאות Grok:
            </span>
            {otherTradedSymbols.slice(0, 4).map((item) => (
              <button
                key={item.symbol}
                type="button"
                className="btn-secondary"
                onClick={() => onSelectSymbol(item.symbol)}
                style={{ padding: '4px 10px', fontSize: '0.8125rem' }}
              >
                <span className="chip-trade-dot" />
                <span className="num">{item.symbol}</span>
                <span className="text-muted num">({item.count})</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Symbol Selector Toolbar */}
      <div className="symbol-toolbar">
        <div className="symbol-chips-group">
          {mergedChips.map((sym) => {
            const isActive = symbolsMatch(sym, symbol);
            const tradeCount = symbolCounts.get(sym);
            const hasPosition = positions.some((p) => symbolsMatch(p.symbol, sym));

            return (
              <button
                key={sym}
                type="button"
                className={`chip num ${isActive ? 'active' : ''}`}
                onClick={() => onSelectSymbol(sym)}
                title={
                  hasPosition
                    ? 'יש פוזיציה פתוחה בסימול זה'
                    : tradeCount
                      ? `${tradeCount} עסקאות מבוצעות`
                      : undefined
                }
              >
                {(hasPosition || (tradeCount !== undefined && tradeCount > 0)) && (
                  <span className="chip-trade-dot" />
                )}
                <span>{sym}</span>
              </button>
            );
          })}
        </div>

        <form className="symbol-search-form" onSubmit={handleSearchSubmit}>
          <input
            type="text"
            className="input-field num"
            placeholder="חפש סימול (AAPL, BTC/USD)"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{ width: 185, textTransform: 'uppercase' }}
          />
          <button type="submit" className="btn-primary">
            <Search size={14} />
            <span>הצג</span>
          </button>
        </form>
      </div>

      {/* Live Ticker Metrics */}
      <TickerHeader market={market} />

      {/* Main Flagship Grid: Chart + Grok Executions / Live Tape */}
      <div className="flagship-grid">
        <PriceChart
          ref={chartRef}
          symbol={symbol}
          timeframe={timeframe}
          hasCandles={hasCandles}
          configured={configured}
          chartEngine={chartEngine}
          onChangeChartEngine={handleChangeChartEngine}
          trades={displayedTrades}
          tradeGroups={tradeGroups}
          livePrice={market?.lastPrice ?? null}
          position={activePosition}
          openOrders={symbolOpenOrders}
          showDemoPreview={showDemoPreview}
          hasRealTradesOnSymbol={hasRealTradesOnSymbol}
          onToggleDemoPreview={() => setShowDemoPreview((v) => !v)}
          onChangeTimeframe={onChangeTimeframe}
          subscribeChartListener={subscribeChartListener}
          onSelectTrade={handleSelectTrade}
        />

        <aside className="card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="card-header" style={{ padding: '10px 14px' }}>
            <div className="segmented-control" style={{ width: '100%' }}>
              <button
                type="button"
                className={`seg-btn ${sideTab === 'grok' ? 'active' : ''}`}
                onClick={() => setSideTab('grok')}
                style={{ flex: 1, justifyContent: 'center', padding: '6px 8px' }}
              >
                <Bot size={14} />
                <span>עסקאות Grok ({displayedTrades.length})</span>
              </button>
              <button
                type="button"
                className={`seg-btn ${sideTab === 'tape' ? 'active' : ''}`}
                onClick={() => setSideTab('tape')}
                style={{ flex: 1, justifyContent: 'center', padding: '6px 8px' }}
              >
                <ListOrdered size={14} />
                <span>טיקים חיים</span>
              </button>
            </div>
          </div>

          {sideTab === 'grok' ? (
            <>
              {showDemoPreview && !hasRealTradesOnSymbol && (
                <div
                  style={{
                    padding: '8px 14px',
                    background: 'var(--green-bg)',
                    borderBottom: '1px solid var(--cream-border)',
                    fontSize: '0.75rem',
                    color: 'var(--green-primary)',
                  }}
                >
                  מוצגות עסקאות הדגמה על הגרף כדי להמחיש את סימוני הקנייה והמכירה.
                </div>
              )}

              <div className="trade-feed-list">
                {displayedTrades.length === 0 ? (
                  <div className="empty-state" style={{ padding: '28px 16px' }}>
                    <Activity size={26} color="#757575" />
                    <div>
                      אין עסקאות מבוצעות עבור <strong className="num">{symbol}</strong> בהיסטוריה האחרונה.
                    </div>
                    <div style={{ fontSize: '0.8125rem' }}>
                      כשסוכן Grok יבצע קנייה או מכירה ב-Alpaca, החיצים יופיעו כאן ועל הגרף בזמן אמת.
                    </div>
                    {!hasRealTradesOnSymbol && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => setShowDemoPreview(true)}
                        style={{ marginTop: 4 }}
                      >
                        הצג דוגמה על הגרף
                      </button>
                    )}
                  </div>
                ) : (
                  displayedTrades.map((t) => {
                    const isBuy = t.side === 'buy';
                    const isSelected = selectedTradeId === t.id;
                    const st = translateOrderStatus(t.status);

                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`trade-event-item ${isSelected ? 'selected' : ''}`}
                        onClick={() => handleSelectTrade(t)}
                      >
                        <div className="trade-event-top">
                          <span className={`badge ${isBuy ? 'badge-buy' : 'badge-sell'}`}>
                            {isBuy ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                            <span>{isBuy ? 'קנייה' : 'מכירה'}</span>
                            <span className="num">{formatSize(t.qty)}</span>
                          </span>

                          <span className="num" style={{ fontWeight: 600, fontSize: '0.9375rem' }}>
                            ${formatPrice(t.price)}
                          </span>
                        </div>

                        <div className="trade-event-meta">
                          <span title={formatDateTimeET(t.timestampIso)} className="num">
                            {formatDateTimeIL(t.timestampIso)}
                          </span>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Crosshair size={12} />
                            <span>
                              {t.isDemoPreview ? 'דוגמה' : st.label} ·{' '}
                              {translateOrderType(t.orderType)}
                            </span>
                          </span>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Selected Trade Detail Footer */}
              {selectedOrderDetail && (
                <div
                  style={{
                    padding: '12px 14px',
                    background: 'var(--cream)',
                    borderTop: '1px solid var(--cream-border)',
                    fontSize: '0.8125rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 5,
                  }}
                >
                  <div style={{ fontWeight: 600, color: 'var(--green-primary)' }}>
                    פרטי פקודה נבחרת
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="text-muted">סוג ותוקף:</span>
                    <span>
                      {translateOrderType(selectedOrderDetail.type)} ·{' '}
                      {translateTimeInForce(selectedOrderDetail.time_in_force)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span className="text-muted">הגשה (ישראל):</span>
                    <span
                      className="num"
                      title={formatDateTimeET(selectedOrderDetail.submitted_at)}
                    >
                      {formatDateTimeIL(selectedOrderDetail.submitted_at)}
                    </span>
                  </div>
                  {selectedOrderDetail.filled_at && (
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span className="text-muted">ביצוע (ישראל):</span>
                      <span
                        className="num"
                        title={formatDateTimeET(selectedOrderDetail.filled_at)}
                      >
                        {formatDateTimeIL(selectedOrderDetail.filled_at)}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Open Orders on this Symbol */}
              {symbolOpenOrders.length > 0 && (
                <div
                  style={{
                    padding: '10px 14px',
                    background: '#fef6e7',
                    borderTop: '1px solid #eed29d',
                    fontSize: '0.8125rem',
                  }}
                >
                  <div style={{ fontWeight: 600, marginBottom: 4 }}>
                    פקודות פתוחות בסימול ({symbolOpenOrders.length})
                  </div>
                  {symbolOpenOrders.map((ord) => (
                    <div
                      key={ord.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingTop: 3,
                      }}
                    >
                      <span>
                        {ord.side === 'buy' ? 'קנייה' : 'מכירה'}{' '}
                        <span className="num">{formatSize(ord.qty)}</span> ({translateOrderType(ord.type)})
                      </span>
                      <span className="num">
                        {ord.limit_price
                          ? `$${formatPrice(ord.limit_price)}`
                          : ord.stop_price
                            ? `$${formatPrice(ord.stop_price)}`
                            : 'שוק'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="tape-head">
                <span>מחיר ($)</span>
                <span>כמות</span>
                <span>שעה</span>
              </div>
              <div className="trade-feed-list">
                {tape.length === 0 ? (
                  <div className="empty-state">ממתין לעסקאות שוק חיות עבור {symbol}...</div>
                ) : (
                  tape.map((item) => (
                    <div key={item.id} className={`tape-row ${item.sideHint}`}>
                      <span
                        className={`num ${
                          item.sideHint === 'buy'
                            ? 'text-profit'
                            : item.sideHint === 'sell'
                              ? 'text-loss'
                              : ''
                        }`}
                        style={{ fontWeight: 600 }}
                      >
                        ${formatPrice(item.price)}
                      </span>
                      <span className="num">{formatSize(item.size)}</span>
                      <span className="text-muted num">{formatTime(item.timestamp)}</span>
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
});
