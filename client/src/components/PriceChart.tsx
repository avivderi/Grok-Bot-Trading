import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Layers,
  CandlestickChart,
  Eye,
  EyeOff,
  Globe,
  LineChart,
  Maximize2,
  Sparkles,
} from 'lucide-react';
import type {
  AlpacaOrder,
  AlpacaPosition,
  CandlePoint,
  Timeframe,
  TradeGroup,
} from '../../../shared/types';
import type { ChartEvent, ChartListener } from '../hooks/useMarketSocket';
import { TradeOverlayPrimitive, type OverlayBoxItem } from './TradeOverlayPrimitive';
import {
  formatDateTimeET,
  formatDateTimeIL,
  formatPrice,
  formatSize,
} from '../utils/format';
import { TradingViewWidget } from './TradingViewWidget';

const TIMEFRAMES: { id: Timeframe; label: string }[] = [
  { id: '1Min', label: '1m' },
  { id: '5Min', label: '5m' },
  { id: '15Min', label: '15m' },
  { id: '1Hour', label: '1h' },
  { id: '1Day', label: '1D' },
];

export interface GrokChartTrade {
  id: string;
  symbol: string;
  side: 'buy' | 'sell';
  qty: number;
  price: number;
  timestampIso: string;
  unixSec: number;
  status: string;
  orderType: string;
  isDemoPreview?: boolean;
}

export interface PriceChartHandle {
  focusTimestamp: (unixSec: number) => void;
  fitContent: () => void;
}

export interface ChartLayersState {
  entriesExits: boolean;
  stopTarget: boolean;
  openPositionPnl: boolean;
  pendingOrders: boolean;
  closedTrades: boolean;
  grokOnly: boolean;
}

const DEFAULT_LAYERS: ChartLayersState = {
  entriesExits: true,
  stopTarget: true,
  openPositionPnl: true,
  pendingOrders: true,
  closedTrades: true,
  grokOnly: false,
};

function loadLayersState(): ChartLayersState {
  try {
    const raw = localStorage.getItem('grok_chart_layers');
    if (!raw) return DEFAULT_LAYERS;
    const parsed = JSON.parse(raw) as Partial<ChartLayersState>;
    return {
      entriesExits: parsed.entriesExits ?? true,
      stopTarget: parsed.stopTarget ?? true,
      openPositionPnl: parsed.openPositionPnl ?? true,
      pendingOrders: parsed.pendingOrders ?? true,
      closedTrades: parsed.closedTrades ?? true,
      grokOnly: parsed.grokOnly ?? false,
    };
  } catch {
    return DEFAULT_LAYERS;
  }
}

interface PriceChartProps {
  symbol: string;
  timeframe: Timeframe;
  hasCandles: boolean;
  configured: boolean;
  chartEngine: 'grok' | 'tradingview';
  onChangeChartEngine: (engine: 'grok' | 'tradingview') => void;
  trades: GrokChartTrade[];
  tradeGroups?: TradeGroup[];
  livePrice?: number | null;
  position: AlpacaPosition | null;
  openOrders: AlpacaOrder[];
  showDemoPreview: boolean;
  hasRealTradesOnSymbol: boolean;
  onToggleDemoPreview: () => void;
  onChangeTimeframe: (tf: Timeframe) => void;
  subscribeChartListener: (listener: ChartListener) => () => void;
  onSelectTrade?: (trade: GrokChartTrade) => void;
}

function getPricePrecision(candles: CandlePoint[]): {
  precision: number;
  minMove: number;
} {
  const sample = candles[candles.length - 1]?.close ?? 100;
  if (sample > 0 && sample < 0.01) return { precision: 6, minMove: 0.000001 };
  if (sample > 0 && sample < 1) return { precision: 4, minMove: 0.0001 };
  return { precision: 2, minMove: 0.01 };
}

function timeframeSeconds(tf: Timeframe): number {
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

function findMatchingCandleTime(
  candles: CandlePoint[],
  tradeSec: number,
  tfSec: number,
): number | null {
  if (candles.length === 0) return null;
  const first = candles[0].time;
  const last = candles[candles.length - 1].time;

  if (tradeSec < first - tfSec) return null;
  if (tradeSec > last + tfSec * 2) return last;

  // Binary search for latest candle with candle.time <= tradeSec
  let lo = 0;
  let hi = candles.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= tradeSec) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return candles[best].time;
}

interface HoverCandleInfo {
  timeSec: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  tradesAtCandle: GrokChartTrade[];
}

export const PriceChart = memo(
  forwardRef<PriceChartHandle, PriceChartProps>(function PriceChart(
    {
      symbol,
      timeframe,
      hasCandles,
      configured,
      chartEngine,
      onChangeChartEngine,
      trades,
      tradeGroups = [],
      livePrice = null,
      position,
      openOrders,
      showDemoPreview,
      hasRealTradesOnSymbol,
      onToggleDemoPreview,
      onChangeTimeframe,
      subscribeChartListener,
      onSelectTrade,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
    const areaSeriesRef = useRef<ISeriesApi<'Area'> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
    const candleMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
    const areaMarkersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
    const priceLinesRef = useRef<IPriceLine[]>([]);
    const overlayPrimitiveRef = useRef<TradeOverlayPrimitive | null>(null);
    const [layersOpen, setLayersOpen] = useState<boolean>(false);
    const [layers, setLayers] = useState<ChartLayersState>(loadLayersState);

    useEffect(() => {
      const prim = overlayPrimitiveRef.current;
      if (!prim) return;
      const nowSec = Math.floor(Date.now() / 1000) as UTCTimestamp;
      const items: OverlayBoxItem[] = [];

      for (const g of tradeGroups) {
        if (g.symbol !== symbol.toUpperCase()) continue;
        if (layers.grokOnly && g.source !== 'grok') continue;
        if (g.status !== 'open' && g.status !== 'closed') continue;
        if (g.status === 'open' && !layers.openPositionPnl) continue;
        if (g.status === 'closed' && !layers.closedTrades) continue;
        const entryPrice = g.entry.fillPrice ?? g.entry.limit;
        if (!entryPrice || !g.entry.time) continue;

        const entryTime = Math.floor(new Date(g.entry.time).getTime() / 1000) as UTCTimestamp;
        const endTime =
          g.status === 'closed' && g.exit?.time
            ? (Math.floor(new Date(g.exit.time).getTime() / 1000) as UTCTimestamp)
            : nowSec;

        let rRatio: string | undefined;
        if (layers.stopTarget && g.stop?.price && g.target?.price) {
          const risk = Math.abs(entryPrice - g.stop.price);
          const reward = Math.abs(g.target.price - entryPrice);
          if (risk > 0) rRatio = `1:${(reward / risk).toFixed(1)}`;
        }

        let livePnlText: string | undefined;
        let livePnlPositive: boolean | undefined;
        if (g.status === 'open' && layers.openPositionPnl && livePrice !== null && livePrice > 0) {
          const diff = g.side === 'long' ? livePrice - entryPrice : entryPrice - livePrice;
          const abs = diff * g.entry.qty;
          const pct = (diff / entryPrice) * 100;
          livePnlPositive = abs >= 0;
          const sign = abs >= 0 ? '+' : '';
          livePnlText = `${sign}$${abs.toFixed(2)} · ${sign}${pct.toFixed(1)}%`;
        }

        items.push({
          id: g.id,
          status: g.status,
          side: g.side,
          entryTime,
          endTime,
          entryPrice,
          stopPrice: layers.stopTarget ? g.stop?.price : undefined,
          targetPrice: layers.stopTarget ? g.target?.price : undefined,
          exitPrice: layers.entriesExits ? g.exit?.fillPrice : undefined,
          rRatio,
          livePnlText,
          livePnlPositive,
          closedProfit: g.pnl ? g.pnl.abs >= 0 : undefined,
        });
      }

      prim.setItems(items);
    }, [tradeGroups, symbol, livePrice, layers]);
    const candlesCacheRef = useRef<CandlePoint[]>([]);
    const tradesByCandleRef = useRef<Map<number, GrokChartTrade[]>>(new Map());

    const [chartType, setChartType] = useState<'candles' | 'area'>('candles');
    const [showMarkers, setShowMarkers] = useState<boolean>(true);
    const [hoverInfo, setHoverInfo] = useState<HoverCandleInfo | null>(null);
    const [visibleMarkerCount, setVisibleMarkerCount] = useState<number>(0);

    const updateLayer = <K extends keyof ChartLayersState>(key: K, value: ChartLayersState[K]) => {
      setLayers((prev) => {
        const next = { ...prev, [key]: value };
        try {
          localStorage.setItem('grok_chart_layers', JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    };

    const applyMarkersAndLines = useCallback(() => {
      const candleSeries = candleSeriesRef.current;
      const areaSeries = areaSeriesRef.current;
      const candleMarkers = candleMarkersRef.current;
      const areaMarkers = areaMarkersRef.current;
      if (!candleSeries || !areaSeries || !candleMarkers || !areaMarkers) return;

      const candles = candlesCacheRef.current;
      const tfSec = timeframeSeconds(timeframe);
      const mapByTime = new Map<number, GrokChartTrade[]>();

      if (!showMarkers || !layers.entriesExits || candles.length === 0) {
        candleMarkers.setMarkers([]);
        areaMarkers.setMarkers([]);
        tradesByCandleRef.current = mapByTime;
        setVisibleMarkerCount(0);
      } else {
        const rawMarkers: SeriesMarker<Time>[] = [];
        for (const t of trades) {
          const snapped = findMatchingCandleTime(candles, t.unixSec, tfSec);
          if (snapped === null) continue;

          const existing = mapByTime.get(snapped) ?? [];
          existing.push(t);
          mapByTime.set(snapped, existing);

          const isBuy = t.side === 'buy';
          rawMarkers.push({
            time: snapped as UTCTimestamp,
            position: isBuy ? 'belowBar' : 'aboveBar',
            shape: isBuy ? 'arrowUp' : 'arrowDown',
            color: isBuy ? '#15715f' : '#b3402f',
            size: 2,
            text: `${isBuy ? 'קנייה' : 'מכירה'} ${formatSize(t.qty)} @ $${formatPrice(t.price)}`,
          });
        }

        rawMarkers.sort((a, b) => Number(a.time) - Number(b.time));
        candleMarkers.setMarkers(rawMarkers);
        areaMarkers.setMarkers(rawMarkers);
        tradesByCandleRef.current = mapByTime;
        setVisibleMarkerCount(rawMarkers.length);
      }

      // Clear previous price lines
      for (const line of priceLinesRef.current) {
        try {
          candleSeries.removePriceLine(line);
        } catch {
          // ignore
        }
      }
      priceLinesRef.current = [];

      // Draw avg entry price line if holding an open position
      if (layers.openPositionPnl && position) {
        const entry = Number(position.avg_entry_price);
        if (Number.isFinite(entry) && entry > 0) {
          const line = candleSeries.createPriceLine({
            price: entry,
            color: '#0a332c',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `כניסה ממוצעת (${formatSize(position.qty)})`,
          });
          priceLinesRef.current.push(line);
        }
      }

      // Draw open limit/stop order price lines
      if (layers.pendingOrders) {
        for (const ord of openOrders) {
          const targetPrice = Number(ord.limit_price || ord.stop_price);
          if (!Number.isFinite(targetPrice) || targetPrice <= 0) continue;
          const isBuy = ord.side === 'buy';
          const line = candleSeries.createPriceLine({
            price: targetPrice,
            color: isBuy ? '#15715f' : '#b3402f',
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: true,
            title: `פקודה פתוחה (${isBuy ? 'קנייה' : 'מכירה'})`,
          });
          priceLinesRef.current.push(line);
        }
      }
    }, [openOrders, position, showMarkers, layers.openPositionPnl, layers.pendingOrders, layers.entriesExits, timeframe, trades]);

    useImperativeHandle(
      ref,
      () => ({
        focusTimestamp(unixSec: number) {
          const chart = chartRef.current;
          const candles = candlesCacheRef.current;
          if (!chart || candles.length === 0) return;

          const tfSec = timeframeSeconds(timeframe);
          const target = findMatchingCandleTime(candles, unixSec, tfSec);
          if (target === null) {
            chart.timeScale().fitContent();
            return;
          }

          const idx = candles.findIndex((c) => c.time === target);
          if (idx < 0) return;
          const fromIdx = Math.max(0, idx - 28);
          const toIdx = Math.min(candles.length - 1, idx + 18);
          chart.timeScale().setVisibleLogicalRange({
            from: fromIdx,
            to: Math.max(toIdx, fromIdx + 12),
          });
        },
        fitContent() {
          chartRef.current?.timeScale().fitContent();
        },
      }),
      [timeframe],
    );

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return;

      const chart = createChart(container, {
        layout: {
          background: { type: ColorType.Solid, color: '#ffffff' },
          textColor: '#757575',
          fontFamily: "'Google Sans', -apple-system, BlinkMacSystemFont, sans-serif",
          fontSize: 12,
        },
        grid: {
          vertLines: { color: '#f2ede8' },
          horzLines: { color: '#f2ede8' },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: {
            color: 'rgba(10, 51, 44, 0.32)',
            labelBackgroundColor: '#0a332c',
          },
          horzLine: {
            color: 'rgba(10, 51, 44, 0.32)',
            labelBackgroundColor: '#0a332c',
          },
        },
        rightPriceScale: {
          borderColor: '#e4ded8',
          scaleMargins: { top: 0.12, bottom: 0.22 },
        },
        timeScale: {
          borderColor: '#e4ded8',
          timeVisible: true,
          secondsVisible: false,
        },
        localization: {
          locale: 'en-US',
        },
        handleScroll: true,
        handleScale: true,
      });

      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: '#15715f',
        downColor: '#b3402f',
        borderVisible: false,
        wickUpColor: '#15715f',
        wickDownColor: '#b3402f',
        autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
          const res = original();
          const items = overlayPrimitiveRef.current?.items ?? [];
          if (!res || items.length === 0) return res;
          let { minValue, maxValue } = res.priceRange;
          for (const it of items) {
            if (it.stopPrice !== undefined) {
              minValue = Math.min(minValue, it.stopPrice);
              maxValue = Math.max(maxValue, it.stopPrice);
            }
            if (it.targetPrice !== undefined) {
              minValue = Math.min(minValue, it.targetPrice);
              maxValue = Math.max(maxValue, it.targetPrice);
            }
          }
          return { priceRange: { minValue, maxValue } };
        },
      });
      const overlayPrimitive = new TradeOverlayPrimitive();
      candleSeries.attachPrimitive(overlayPrimitive);
      overlayPrimitiveRef.current = overlayPrimitive;

      const areaSeries = chart.addSeries(AreaSeries, {
        lineColor: '#0a332c',
        topColor: 'rgba(80, 232, 168, 0.34)',
        bottomColor: 'rgba(80, 232, 168, 0.02)',
        lineWidth: 2,
        visible: false,
      });

      const volumeSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: 'volume' },
        priceScaleId: '',
      });
      volumeSeries.priceScale().applyOptions({
        scaleMargins: { top: 0.84, bottom: 0 },
      });

      const candleMarkers = createSeriesMarkers(candleSeries, []);
      const areaMarkers = createSeriesMarkers(areaSeries, []);

      chartRef.current = chart;
      candleSeriesRef.current = candleSeries;
      areaSeriesRef.current = areaSeries;
      volumeSeriesRef.current = volumeSeries;
      candleMarkersRef.current = candleMarkers;
      areaMarkersRef.current = areaMarkers;

      chart.subscribeCrosshairMove((param) => {
        if (!param.time || typeof param.time !== 'number') {
          setHoverInfo(null);
          return;
        }
        const bar = candlesCacheRef.current.find((c) => c.time === param.time);
        if (!bar) {
          setHoverInfo(null);
          return;
        }
        const tradesAtCandle = tradesByCandleRef.current.get(bar.time) ?? [];
        setHoverInfo({
          timeSec: bar.time,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
          tradesAtCandle,
        });
      });

      chart.subscribeClick((param) => {
        if (!param.time || typeof param.time !== 'number') return;
        const matched = tradesByCandleRef.current.get(param.time);
        if (matched && matched.length > 0 && onSelectTrade) {
          onSelectTrade(matched[0]);
        }
      });

      const resizeObserver = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const { width, height } = entry.contentRect;
          if (width > 0 && height > 0) {
            chart.applyOptions({ width, height });
          }
        }
      });
      resizeObserver.observe(container);

      const unsubscribe = subscribeChartListener((event: ChartEvent) => {
        if (event.type === 'history') {
          candlesCacheRef.current = event.candles;
          const { precision, minMove } = getPricePrecision(event.candles);
          candleSeries.applyOptions({
            priceFormat: { type: 'price', precision, minMove },
          });
          areaSeries.applyOptions({
            priceFormat: { type: 'price', precision, minMove },
          });

          candleSeries.setData(
            event.candles.map((c) => ({
              time: c.time as UTCTimestamp,
              open: c.open,
              high: c.high,
              low: c.low,
              close: c.close,
            })),
          );

          areaSeries.setData(
            event.candles.map((c) => ({
              time: c.time as UTCTimestamp,
              value: c.close,
            })),
          );

          volumeSeries.setData(
            event.candles.map((c) => ({
              time: c.time as UTCTimestamp,
              value: c.volume,
              color:
                c.close >= c.open
                  ? 'rgba(21, 113, 95, 0.24)'
                  : 'rgba(179, 64, 47, 0.24)',
            })),
          );

          if (event.candles.length > 0) {
            chart.timeScale().fitContent();
          }
          applyMarkersAndLines();
          return;
        }

        if (event.type === 'update') {
          const c = event.candle;
          const ts = c.time as UTCTimestamp;
          const cache = candlesCacheRef.current;
          const last = cache[cache.length - 1];
          if (last && last.time === c.time) {
            cache[cache.length - 1] = c;
          } else if (!last || c.time > last.time) {
            cache.push(c);
          }

          candleSeries.update({
            time: ts,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          });
          areaSeries.update({
            time: ts,
            value: c.close,
          });
          volumeSeries.update({
            time: ts,
            value: c.volume,
            color:
              c.close >= c.open
                ? 'rgba(21, 113, 95, 0.24)'
                : 'rgba(179, 64, 47, 0.24)',
          });
        }
      });

      return () => {
        unsubscribe();
        resizeObserver.disconnect();
        chart.remove();
        chartRef.current = null;
        candleSeriesRef.current = null;
        areaSeriesRef.current = null;
        volumeSeriesRef.current = null;
        candleMarkersRef.current = null;
        areaMarkersRef.current = null;
        priceLinesRef.current = [];
      };
    }, [subscribeChartListener]);

    useEffect(() => {
      applyMarkersAndLines();
    }, [applyMarkersAndLines]);

    useEffect(() => {
      const candleSeries = candleSeriesRef.current;
      const areaSeries = areaSeriesRef.current;
      if (!candleSeries || !areaSeries) return;
      candleSeries.applyOptions({ visible: chartType === 'candles' });
      areaSeries.applyOptions({ visible: chartType === 'area' });
    }, [chartType]);

    const hoverIso = hoverInfo
      ? new Date(hoverInfo.timeSec * 1000).toISOString()
      : null;

    return (
      <section className="card" style={{ display: 'flex', flexDirection: 'column' }}>
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h2 className="card-title">
              <span className="num">{symbol}</span>
              <span>· גרף מחיר ועסקאות Grok</span>
            </h2>
            {visibleMarkerCount > 0 && (
              <span className="badge badge-mint num">
                {visibleMarkerCount} עסקאות על הגרף
              </span>
            )}
          </div>

          <div className="chart-controls-bar">
            <div className="segmented-control" role="group" aria-label="מנוע גרף">
              <button
                type="button"
                className={`seg-btn ${chartEngine === 'grok' ? 'active' : ''}`}
                onClick={() => onChangeChartEngine('grok')}
                title="גרף נרות עם חצי העסקאות של Grok מ-Alpaca"
              >
                <Bot size={14} />
                <span>גרף עסקאות Grok</span>
              </button>
              <button
                type="button"
                className={`seg-btn ${chartEngine === 'tradingview' ? 'active' : ''}`}
                onClick={() => onChangeChartEngine('tradingview')}
                title="גרף TradingView חי מלא לכל מטבע ומניה"
              >
                <Globe size={14} />
                <span>TradingView חי</span>
              </button>
            </div>

            {chartEngine === 'grok' && !hasRealTradesOnSymbol && (
              <button
                type="button"
                className={showDemoPreview ? 'btn-primary' : 'btn-secondary'}
                onClick={onToggleDemoPreview}
                title="הצגת דוגמת חיצים של עסקאות על הגרף לצפייה בעיצוב"
                style={{ padding: '5px 10px', fontSize: '0.75rem' }}
              >
                <Sparkles size={13} />
                <span>{showDemoPreview ? 'הסתר דוגמת עסקאות' : 'הדגמת עסקאות'}</span>
              </button>
            )}

            {chartEngine === 'grok' && (
              <>
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    className={`btn-secondary ${layersOpen ? 'active' : ''}`}
                    onClick={() => setLayersOpen((v) => !v)}
                    title="שכבות גרף"
                    style={{ padding: '5px 10px', fontSize: '0.75rem' }}
                  >
                    <Layers size={14} />
                    <span>שכבות</span>
                  </button>

                  {layersOpen && (
                    <div
                      className="card"
                      style={{
                        position: 'absolute',
                        top: 'calc(100% + 6px)',
                        left: 0,
                        zIndex: 50,
                        minWidth: 230,
                        padding: '10px 12px',
                        boxShadow: '0 8px 24px rgba(0,0,0,0.14)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        fontSize: '0.78rem',
                      }}
                    >
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={layers.entriesExits}
                          onChange={(e) => updateLayer('entriesExits', e.target.checked)}
                        />
                        <span>כניסות ויציאות</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={layers.stopTarget}
                          onChange={(e) => updateLayer('stopTarget', e.target.checked)}
                        />
                        <span>סטופ ויעד</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={layers.openPositionPnl}
                          onChange={(e) => updateLayer('openPositionPnl', e.target.checked)}
                        />
                        <span>פוזיציה פתוחה ו-P&amp;L חי</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={layers.pendingOrders}
                          onChange={(e) => updateLayer('pendingOrders', e.target.checked)}
                        />
                        <span>פקודות ממתינות</span>
                      </label>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={layers.closedTrades}
                          onChange={(e) => updateLayer('closedTrades', e.target.checked)}
                        />
                        <span>עסקאות סגורות</span>
                      </label>
                      <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span>מקור:</span>
                        <div className="segmented-control" role="group" aria-label="סינון מקור">
                          <button
                            type="button"
                            className={`seg-btn ${!layers.grokOnly ? 'active' : ''}`}
                            onClick={() => updateLayer('grokOnly', false)}
                            style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                          >
                            הכל
                          </button>
                          <button
                            type="button"
                            className={`seg-btn ${layers.grokOnly ? 'active' : ''}`}
                            onClick={() => updateLayer('grokOnly', true)}
                            style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                          >
                            Grok בלבד
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowMarkers((v) => !v)}
                  title={showMarkers ? 'הסתר סימוני עסקאות' : 'הצג סימוני עסקאות'}
                  style={{ padding: '5px 10px', fontSize: '0.75rem' }}
                >
                  {showMarkers ? <Eye size={14} /> : <EyeOff size={14} />}
                  <span>{showMarkers ? 'סימונים פעילים' : 'סימונים מוסתרים'}</span>
                </button>

                <div className="segmented-control" role="group" aria-label="סוג גרף">
                  <button
                    type="button"
                    className={`seg-btn ${chartType === 'candles' ? 'active' : ''}`}
                    onClick={() => setChartType('candles')}
                    title="גרף נרות"
                  >
                    <CandlestickChart size={15} />
                  </button>
                  <button
                    type="button"
                    className={`seg-btn ${chartType === 'area' ? 'active' : ''}`}
                    onClick={() => setChartType('area')}
                    title="גרף קו"
                  >
                    <LineChart size={15} />
                  </button>
                </div>
              </>
            )}

            <div className="segmented-control" role="group" aria-label="טווח נר">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf.id}
                  type="button"
                  className={`seg-btn num ${timeframe === tf.id ? 'active' : ''}`}
                  onClick={() => onChangeTimeframe(tf.id)}
                >
                  {tf.label}
                </button>
              ))}
            </div>

            {chartEngine === 'grok' && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => chartRef.current?.timeScale().fitContent()}
                title="התאם גרף למסך"
                style={{ padding: '5px 9px' }}
              >
                <Maximize2 size={14} />
              </button>
            )}
          </div>
        </div>

        {/* Dynamic OHLC + Grok Execution Hover Strip */}
        {chartEngine === 'grok' ? (
          <div
            style={{
              padding: '8px 18px',
              borderBottom: '1px solid var(--cream-border)',
              background: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              flexWrap: 'wrap',
              minHeight: 38,
              fontSize: '0.8125rem',
            }}
          >
            {hoverInfo ? (
              <>
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                  <span className="num text-muted" title={formatDateTimeET(hoverIso)}>
                    {formatDateTimeIL(hoverIso)}
                  </span>
                  <span className="num">
                    <span className="text-muted">O </span>${formatPrice(hoverInfo.open)}
                  </span>
                  <span className="num">
                    <span className="text-muted">H </span>${formatPrice(hoverInfo.high)}
                  </span>
                  <span className="num">
                    <span className="text-muted">L </span>${formatPrice(hoverInfo.low)}
                  </span>
                  <span
                    className={`num ${
                      hoverInfo.close >= hoverInfo.open ? 'text-profit' : 'text-loss'
                    }`}
                    style={{ fontWeight: 600 }}
                  >
                    <span className="text-muted" style={{ fontWeight: 400 }}>
                      C{' '}
                    </span>
                    ${formatPrice(hoverInfo.close)}
                  </span>
                  <span className="num text-muted">
                    נפח: {formatSize(hoverInfo.volume)}
                  </span>
                </div>

                {hoverInfo.tradesAtCandle.length > 0 && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    {hoverInfo.tradesAtCandle.map((t) => (
                      <span
                        key={t.id}
                        className={`badge ${t.side === 'buy' ? 'badge-buy' : 'badge-sell'}`}
                      >
                        {t.side === 'buy' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                        <span>
                          Grok {t.side === 'buy' ? 'קנה' : 'מכר'}{' '}
                          <span className="num">{formatSize(t.qty)}</span> ב-
                          <span className="num">${formatPrice(t.price)}</span>
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <span className="text-muted">
                העבר את הסמן על הנרות לצפייה במחירי פתיחה/שיא/שפל/סגירה, שעת מסחר ובדיקת עסקאות Grok.
              </span>
            )}
          </div>
        ) : (
          <div
            style={{
              padding: '8px 18px',
              borderBottom: '1px solid var(--cream-border)',
              background: 'var(--cream-light)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              fontSize: '0.8125rem',
            }}
          >
            <span className="text-muted">
              תצוגת <strong>TradingView</strong> חיה למטבע / מניה{' '}
              <strong className="num">{symbol}</strong>.{' '}
              {configured
                ? 'לחץ על "גרף עסקאות Grok" כדי לראות את חצי הקנייה והמכירה של הבוט על הגרף.'
                : 'לאחר שמירת מפתחות Alpaca ב-.env יוצג כאן גם גרף עסקאות Grok אוטומטית.'}
            </span>
          </div>
        )}

        <div className="chart-canvas-wrap">
          <div
            ref={containerRef}
            style={{
              width: '100%',
              height: '100%',
              display: chartEngine === 'grok' ? 'block' : 'none',
            }}
          />
          {chartEngine === 'tradingview' && (
            <TradingViewWidget
              symbol={symbol}
              timeframe={timeframe}
              tradeGroups={tradeGroups}
              livePrice={livePrice}
              position={position}
            />
          )}
          {chartEngine === 'grok' && !hasCandles && (
            <div className="chart-empty-overlay" style={{ pointerEvents: 'auto' }}>
              <span>אין נתוני נרות מ-Alpaca כרגע עבור {symbol}.</span>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onChangeChartEngine('tradingview')}
              >
                <Globe size={15} />
                <span>פתח תצוגת TradingView חיה ל-{symbol}</span>
              </button>
            </div>
          )}
        </div>

        <div className="chart-legend-strip">
          <div className="legend-items">
            <span className="legend-item">
              <ArrowUp size={15} color="#15715f" strokeWidth={2.6} />
              <span>קנייה של Grok (חץ ירוק כלפי מעלה)</span>
            </span>
            <span className="legend-item">
              <ArrowDown size={15} color="#b3402f" strokeWidth={2.6} />
              <span>מכירה של Grok (חץ אדום כלפי מטה)</span>
            </span>
            {position && (
              <span className="legend-item">
                <span
                  style={{
                    width: 16,
                    borderTop: '2px dashed #0a332c',
                    display: 'inline-block',
                  }}
                />
                <span>
                  קו כניסה ממוצע (<span className="num">${formatPrice(position.avg_entry_price)}</span>)
                </span>
              </span>
            )}
          </div>
          <span className="text-muted">ציר הזמן משמאל לימין · קריאה בלבד</span>
        </div>
      </section>
    );
  }),
);
