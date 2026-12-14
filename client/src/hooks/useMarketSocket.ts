import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AlpacaAccount,
  AlpacaClock,
  AlpacaOrder,
  AlpacaPosition,
  AssetClass,
  CandlePoint,
  ClientWsMessage,
  LiveMarketState,
  ServerWsMessage,
  StreamConnectionStatus,
  TapeTrade,
  Timeframe,
  TradeGroup,
  TradeUpdateNotice,
  UpstreamStatus,
} from '../../../shared/types';
import { symbolsMatch } from '../utils/format';

export type ChartEvent =
  | { type: 'history'; symbol: string; timeframe: Timeframe; candles: CandlePoint[] }
  | { type: 'update'; symbol: string; timeframe: Timeframe; candle: CandlePoint };

export type ChartListener = (event: ChartEvent) => void;

export function useMarketSocket() {
  const [localStatus, setLocalStatus] = useState<StreamConnectionStatus>('connecting');
  const [symbol, setSymbol] = useState<string>('BTC/USD');
  const [assetClass, setAssetClass] = useState<AssetClass>('crypto');
  const [timeframe, setTimeframe] = useState<Timeframe>('15Min');
  const [market, setMarket] = useState<LiveMarketState | null>(null);
  const [tape, setTape] = useState<TapeTrade[]>([]);
  const [account, setAccount] = useState<AlpacaAccount | null>(null);
  const [positions, setPositions] = useState<AlpacaPosition[]>([]);
  const [orders, setOrders] = useState<AlpacaOrder[]>([]);
  const [allOrders, setAllOrders] = useState<AlpacaOrder[]>([]);
  const [tradeGroups, setTradeGroups] = useState<TradeGroup[]>([]);
  const [clock, setClock] = useState<AlpacaClock | null>(null);
  const [upstreamStatus, setUpstreamStatus] = useState<UpstreamStatus | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastTradeNotice, setLastTradeNotice] = useState<TradeUpdateNotice | null>(null);
  const [hasCandles, setHasCandles] = useState<boolean>(false);
  const [candles, setCandles] = useState<CandlePoint[]>([]);
  const [lastUpdatedMs, setLastUpdatedMs] = useState<number>(Date.now());

  const wsRef = useRef<WebSocket | null>(null);
  const chartListenersRef = useRef<Set<ChartListener>>(new Set());
  const latestCandlesRef = useRef<{
    symbol: string;
    timeframe: Timeframe;
    candles: CandlePoint[];
  } | null>(null);

  const subscribeChartListener = useCallback((listener: ChartListener) => {
    chartListenersRef.current.add(listener);
    if (latestCandlesRef.current) {
      listener({
        type: 'history',
        symbol: latestCandlesRef.current.symbol,
        timeframe: latestCandlesRef.current.timeframe,
        candles: latestCandlesRef.current.candles,
      });
    }
    return () => {
      chartListenersRef.current.delete(listener);
    };
  }, []);

  const emitChartEvent = useCallback((event: ChartEvent) => {
    for (const listener of chartListenersRef.current) {
      listener(event);
    }
  }, []);

  const sendMessage = useCallback((msg: ClientWsMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const switchSymbol = useCallback(
    (nextSymbol: string, nextTimeframe?: Timeframe) => {
      const cleaned = nextSymbol.trim().toUpperCase();
      if (!cleaned) return;
      setErrorMessage(null);
      sendMessage({
        type: 'subscribe',
        symbol: cleaned,
        timeframe: nextTimeframe ?? timeframe,
      });
    },
    [sendMessage, timeframe],
  );

  const switchTimeframe = useCallback(
    (nextTf: Timeframe) => {
      setTimeframe(nextTf);
      sendMessage({ type: 'set_timeframe', timeframe: nextTf });
    },
    [sendMessage],
  );

  const refreshAccount = useCallback(() => {
    sendMessage({ type: 'refresh_account' });
  }, [sendMessage]);

  useEffect(() => {
    let disposed = false;
    let reconnectAttempt = 0;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      setLocalStatus(reconnectAttempt > 0 ? 'reconnecting' : 'connecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        reconnectAttempt = 0;
        setLocalStatus('connected');
        setErrorMessage(null);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (evt) => {
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(String(evt.data)) as ServerWsMessage;
        } catch {
          return;
        }

        setLastUpdatedMs(Date.now());

        switch (msg.type) {
          case 'init': {
            setSymbol(msg.symbol);
            setAssetClass(msg.assetClass);
            setTimeframe(msg.timeframe);
            setMarket(msg.market);
            setTape(msg.tape);
            setAccount(msg.account);
            setPositions(msg.positions);
            setOrders(msg.orders);
            setAllOrders(msg.allOrders ?? msg.orders);
            setTradeGroups(msg.tradeGroups ?? []);
            setClock(msg.clock);
            setUpstreamStatus(msg.status);
            setWarning(msg.warning ?? null);
            setCandles(msg.candles);
            setHasCandles(msg.candles.length > 0);
            latestCandlesRef.current = {
              symbol: msg.symbol,
              timeframe: msg.timeframe,
              candles: msg.candles,
            };
            emitChartEvent({
              type: 'history',
              symbol: msg.symbol,
              timeframe: msg.timeframe,
              candles: msg.candles,
            });
            break;
          }

          case 'chart_history': {
            setSymbol(msg.symbol);
            setAssetClass(msg.assetClass);
            setTimeframe(msg.timeframe);
            setMarket(msg.market);
            setTape(msg.tape);
            setWarning(msg.warning ?? null);
            setCandles(msg.candles);
            setHasCandles(msg.candles.length > 0);
            latestCandlesRef.current = {
              symbol: msg.symbol,
              timeframe: msg.timeframe,
              candles: msg.candles,
            };
            emitChartEvent({
              type: 'history',
              symbol: msg.symbol,
              timeframe: msg.timeframe,
              candles: msg.candles,
            });
            break;
          }

          case 'candle_update': {
            setHasCandles(true);
            emitChartEvent({
              type: 'update',
              symbol: msg.symbol,
              timeframe: msg.timeframe,
              candle: msg.candle,
            });
            break;
          }

          case 'tick': {
            setMarket(msg.market);
            break;
          }

          case 'tape': {
            setTape((prev) => [msg.trade, ...prev].slice(0, 60));
            break;
          }

          case 'positions_snapshot': {
            setAccount(msg.account);
            setPositions(msg.positions);
            setOrders(msg.orders);
            setAllOrders(msg.allOrders ?? msg.orders);
            break;
          }

          case 'position_price': {
            setPositions((prev) =>
              prev.map((pos) => {
                if (!symbolsMatch(pos.symbol, msg.symbol)) return pos;
                const qtyRaw = Number(pos.qty);
                const signedQty =
                  pos.side === 'short' ? -Math.abs(qtyRaw) : Math.abs(qtyRaw);
                const avgEntry = Number(pos.avg_entry_price);
                const costBasisAbs = Math.abs(
                  Number(pos.cost_basis) || avgEntry * Math.abs(signedQty),
                );
                const unrealizedPl = (msg.price - avgEntry) * signedQty;
                const unrealizedPlpc =
                  costBasisAbs > 0 ? unrealizedPl / costBasisAbs : 0;

                return {
                  ...pos,
                  current_price: String(msg.price),
                  market_value: (msg.price * signedQty).toFixed(2),
                  unrealized_pl: unrealizedPl.toFixed(2),
                  unrealized_plpc: unrealizedPlpc.toFixed(6),
                };
              }),
            );
            break;
          }

          case 'trade_update': {
            setPositions(msg.positions);
            setOrders(msg.orders);
            setAllOrders(msg.allOrders ?? msg.orders);
            setAccount(msg.account);
            setLastTradeNotice(msg.update);
            break;
          }

          case 'trade_model':
            setTradeGroups(msg.tradeGroups);
            break;
          case 'clock': {
            setClock(msg.clock);
            break;
          }

          case 'status': {
            setUpstreamStatus(msg.status);
            break;
          }

          case 'error': {
            setErrorMessage(msg.message);
            break;
          }
        }
      };

      ws.onerror = () => {
        setLocalStatus('error');
      };

      ws.onclose = () => {
        if (pingTimer !== null) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        wsRef.current = null;
        if (disposed) {
          setLocalStatus('disconnected');
          return;
        }
        const delayMs = Math.min(1000 * 2 ** reconnectAttempt++, 15_000);
        setLocalStatus('reconnecting');
        reconnectTimer = window.setTimeout(connect, delayMs);
      };
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) clearTimeout(reconnectTimer);
      if (pingTimer !== null) clearInterval(pingTimer);
      wsRef.current?.close();
    };
  }, [emitChartEvent]);

  return {
    localStatus,
    symbol,
    assetClass,
    timeframe,
    market,
    tape,
    account,
    positions,
    orders,
    allOrders,
    tradeGroups,
    clock,
    upstreamStatus,
    warning,
    errorMessage,
    lastTradeNotice,
    hasCandles,
    candles,
    lastUpdatedMs,
    subscribeChartListener,
    switchSymbol,
    switchTimeframe,
    refreshAccount,
    clearError: () => setErrorMessage(null),
  };
}
