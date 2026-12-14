import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  AreaSeries,
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from 'lightweight-charts';
import { ArrowDown, ArrowLeft, ArrowUp, Briefcase, CandlestickChart, Layers } from 'lucide-react';
import type {
  AlpacaAccount,
  AlpacaOrder,
  AlpacaPortfolioHistory,
  AlpacaPosition,
  PortfolioPeriod,
  TradeGroup,
  TradingMode,
} from '../../../shared/types';
import { computeTradeStats } from '../utils/tradeStats';
import {
  formatCurrency,
  formatDateTimeET,
  formatDateTimeIL,
  formatPrice,
  formatSignedCurrency,
  formatSignedPct,
  formatSize,
  translateOrderStatus,
  translateOrderType,
} from '../utils/format';

const PERIODS: { id: PortfolioPeriod; label: string }[] = [
  { id: '1D', label: 'יום' },
  { id: '1W', label: 'שבוע' },
  { id: '1M', label: 'חודש' },
  { id: '3M', label: '3 חודשים' },
  { id: '1A', label: 'שנה' },
];

interface OverviewScreenProps {
  mode: TradingMode;
  account: AlpacaAccount | null;
  positions: AlpacaPosition[];
  openOrders: AlpacaOrder[];
  allOrders: AlpacaOrder[];
  tradeGroups?: TradeGroup[];
  configured: boolean;
  onOpenSymbolChart: (symbol: string) => void;
  onNavigate: (screen: 'chart' | 'positions' | 'orders') => void;
}

export const OverviewScreen = memo(function OverviewScreen({
  mode,
  account,
  positions,
  openOrders,
  allOrders,
  tradeGroups = [],
  configured,
  onOpenSymbolChart,
  onNavigate,
}: OverviewScreenProps) {
  const stats = useMemo(() => computeTradeStats(tradeGroups), [tradeGroups]);
  const openTradesCount = useMemo(
    () => tradeGroups.filter((g) => g.status === 'open').length,
    [tradeGroups],
  );
  const [period, setPeriod] = useState<PortfolioPeriod>('1M');
  const [history, setHistory] = useState<AlpacaPortfolioHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState<boolean>(false);
  const [historyError, setHistoryError] = useState<string | null>(null);

  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const areaRef = useRef<ISeriesApi<'Area'> | null>(null);

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    setHistoryLoading(true);
    setHistoryError(null);

    fetch(`/api/portfolio-history?period=${period}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'שגיאה בטעינת היסטוריית תיק');
        }
        return data as AlpacaPortfolioHistory;
      })
      .then((data) => {
        if (!cancelled) {
          setHistory(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setHistoryError(err instanceof Error ? err.message : 'שגיאה בטעינת גרף תיק');
        }
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [configured, period]);

  useEffect(() => {
    const container = chartWrapRef.current;
    if (!container) return;

    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#757575',
        fontFamily: "'Google Sans', sans-serif",
        fontSize: 12,
      },
      grid: {
        vertLines: { color: '#f2ede8' },
        horzLines: { color: '#f2ede8' },
      },
      rightPriceScale: {
        borderColor: '#e4ded8',
      },
      timeScale: {
        borderColor: '#e4ded8',
        timeVisible: period === '1D' || period === '1W',
      },
    });

    const series = chart.addSeries(AreaSeries, {
      lineColor: '#0a332c',
      topColor: 'rgba(80, 232, 168, 0.34)',
      bottomColor: 'rgba(80, 232, 168, 0.02)',
      lineWidth: 2,
    });

    chartRef.current = chart;
    areaRef.current = series;

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          chart.applyOptions({ width, height });
        }
      }
    });
    ro.observe(container);

    return () => {
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      areaRef.current = null;
    };
  }, [period]);

  useEffect(() => {
    const series = areaRef.current;
    const chart = chartRef.current;
    if (!series || !chart || !history) return;

    const pts: { time: UTCTimestamp; value: number }[] = [];
    const seen = new Set<number>();
    for (let i = 0; i < history.timestamp.length; i++) {
      const ts = history.timestamp[i];
      const eq = history.equity[i];
      if (!Number.isFinite(ts) || !Number.isFinite(eq) || eq === null) continue;
      if (seen.has(ts)) continue;
      seen.add(ts);
      pts.push({ time: ts as UTCTimestamp, value: eq });
    }
    pts.sort((a, b) => Number(a.time) - Number(b.time));
    series.setData(pts);
    if (pts.length > 0) {
      chart.timeScale().fitContent();
    }
  }, [history]);

  const equityNum = account ? Number(account.equity) : null;
  const lastEquityNum = account ? Number(account.last_equity) : null;
  const dailyPl =
    equityNum !== null && lastEquityNum !== null && Number.isFinite(equityNum - lastEquityNum)
      ? equityNum - lastEquityNum
      : null;
  const dailyPlPct =
    dailyPl !== null && lastEquityNum && lastEquityNum > 0
      ? (dailyPl / lastEquityNum) * 100
      : null;

  const recentExecuted = useMemo(() => allOrders.slice(0, 5), [allOrders]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">סקירה כללית</h1>
          <p className="page-subtitle">
            מבט מהיר על יתרת החשבון, ביצועי התיק ופעילות הסוכן האחרונה (
            {mode === 'paper' ? 'מצב דמו' : 'מצב אמיתי'})
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-primary"
            onClick={() => onNavigate('chart')}
          >
            <CandlestickChart size={15} />
            <span>לגרף ועסקאות Grok</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onNavigate('positions')}
          >
            <Briefcase size={15} />
            <span>פוזיציות ({positions.length})</span>
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => onNavigate('orders')}
          >
            <Layers size={15} />
            <span>כל הפקודות ({allOrders.length})</span>
          </button>
        </div>
      </div>

      {/* Trade Stats KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">אחוז הצלחה (Win Rate)</span>
          <span className="kpi-value num">
            {stats.totalClosed > 0 ? `${stats.winRate.toFixed(1)}%` : '—'}
          </span>
          <span className="kpi-meta">
            {stats.totalClosed > 0 ? `${stats.wins} נצחונות · ${stats.losses} הפסדים` : 'אין עסקאות סגורות'}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">ממוצע R</span>
          <span
            className={`kpi-value num ${
              stats.avgR === null ? '' : stats.avgR >= 0 ? 'text-profit' : 'text-loss'
            }`}
          >
            {stats.avgR !== null ? `${stats.avgR >= 0 ? '+' : ''}${stats.avgR.toFixed(2)}R` : '—'}
          </span>
          <span className="kpi-meta">יחס סיכון/תשואה ממוצע</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">הכי טובה / הכי גרועה</span>
          <span className="kpi-value num" style={{ fontSize: '1.05rem' }}>
            <span className={stats.bestTradePnl !== null && stats.bestTradePnl >= 0 ? 'text-profit' : ''}>
              {stats.bestTradePnl !== null ? formatSignedCurrency(stats.bestTradePnl) : '—'}
            </span>
            {' / '}
            <span className={stats.worstTradePnl !== null && stats.worstTradePnl < 0 ? 'text-loss' : ''}>
              {stats.worstTradePnl !== null ? formatSignedCurrency(stats.worstTradePnl) : '—'}
            </span>
          </span>
          <span className="kpi-meta">מתוך {stats.totalClosed} עסקאות סגורות</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">עסקאות פתוחות / P&amp;L ממומש</span>
          <span
            className={`kpi-value num ${
              stats.totalClosed === 0 ? '' : stats.realizedPnl >= 0 ? 'text-profit' : 'text-loss'
            }`}
          >
            {stats.totalClosed > 0 ? formatSignedCurrency(stats.realizedPnl) : '—'}
          </span>
          <span className="kpi-meta">{openTradesCount} עסקאות פתוחות כעת</span>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">הון (Equity)</span>
          <span className="kpi-value num">
            {account ? formatCurrency(account.equity) : '—'}
          </span>
          <span className="kpi-meta">שווי כולל של מזומן ופוזיציות</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">רווח והפסד יומי</span>
          <span
            className={`kpi-value num ${
              dailyPl === null ? '' : dailyPl >= 0 ? 'text-profit' : 'text-loss'
            }`}
          >
            {dailyPl !== null ? formatSignedCurrency(dailyPl) : '—'}
          </span>
          <span className="kpi-meta">
            {dailyPlPct !== null ? (
              <span className={`num ${dailyPlPct >= 0 ? 'text-profit' : 'text-loss'}`}>
                {formatSignedPct(dailyPlPct)} ביחס לסגירה קודמת
              </span>
            ) : (
              'ביחס לסגירה קודמת'
            )}
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">מזומן (Cash)</span>
          <span className="kpi-value num">
            {account ? formatCurrency(account.cash) : '—'}
          </span>
          <span className="kpi-meta">מזומן פנוי בחשבון</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">כוח קנייה</span>
          <span className="kpi-value num">
            {account ? formatCurrency(account.buying_power) : '—'}
          </span>
          <span className="kpi-meta">
            פוזיציות פתוחות: <span className="num">{positions.length}</span> · פקודות פתוחות:{' '}
            <span className="num">{openOrders.length}</span>
          </span>
        </div>
      </div>

      {/* Portfolio Equity History Chart */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">היסטוריית הון התיק</h2>
          <div className="segmented-control">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`seg-btn ${period === p.id ? 'active' : ''}`}
                onClick={() => setPeriod(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ position: 'relative', height: 270, direction: 'ltr', background: '#fff' }}>
          <div ref={chartWrapRef} style={{ width: '100%', height: '100%' }} />
          {historyLoading && (
            <div className="chart-empty-overlay">טוען נתוני היסטוריית תיק...</div>
          )}
          {!historyLoading && historyError && (
            <div className="chart-empty-overlay">{historyError}</div>
          )}
          {!historyLoading &&
            !historyError &&
            (!history || history.equity.filter((v) => v !== null).length === 0) && (
              <div className="chart-empty-overlay">
                עדיין אין היסטוריית תיק לטווח שנבחר.
              </div>
            )}
        </div>
      </section>

      {/* 5 Recent Grok Orders / Trades */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">פעילות אחרונה (5 הפקודות האחרונות)</h2>
          <button
            type="button"
            className="link-action"
            onClick={() => onNavigate('orders')}
          >
            <span>לכל הפקודות והעסקאות</span>
            <ArrowLeft size={14} />
          </button>
        </div>

        {recentExecuted.length === 0 ? (
          <div className="empty-state">
            <div>עדיין אין פעילות. כשהסוכן יתחיל לסחור, תראה אותה כאן.</div>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => onNavigate('chart')}
            >
              מעבר לגרף המסחר
            </button>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>סימול</th>
                  <th>כיוון</th>
                  <th>כמות</th>
                  <th>סוג</th>
                  <th>מחיר ביצוע / יעד</th>
                  <th>סטטוס</th>
                  <th>זמן (ישראל)</th>
                  <th>גרף</th>
                </tr>
              </thead>
              <tbody>
                {recentExecuted.map((ord) => {
                  const isBuy = ord.side === 'buy';
                  const st = translateOrderStatus(ord.status);
                  const ts = ord.filled_at || ord.submitted_at;
                  const priceVal =
                    ord.filled_avg_price || ord.limit_price || ord.stop_price;

                  return (
                    <tr key={ord.id}>
                      <td>
                        <strong className="num">{ord.symbol}</strong>
                      </td>
                      <td>
                        <span className={`badge ${isBuy ? 'badge-buy' : 'badge-sell'}`}>
                          {isBuy ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                          <span>{isBuy ? 'קנייה' : 'מכירה'}</span>
                        </span>
                      </td>
                      <td className="num">{formatSize(ord.filled_qty || ord.qty)}</td>
                      <td>{translateOrderType(ord.type)}</td>
                      <td className="num">
                        {priceVal ? `$${formatPrice(priceVal)}` : 'מחיר שוק'}
                      </td>
                      <td>
                        <span
                          className={`badge ${
                            st.tone === 'success'
                              ? 'badge-buy'
                              : st.tone === 'danger'
                                ? 'badge-sell'
                                : st.tone === 'pending' || st.tone === 'warning'
                                  ? 'badge-pending'
                                  : 'badge-neutral'
                          }`}
                          title={st.meaning}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="num text-muted" title={formatDateTimeET(ts)}>
                        {formatDateTimeIL(ts)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-action"
                          onClick={() => onOpenSymbolChart(ord.symbol)}
                        >
                          הצג בגרף
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
});
