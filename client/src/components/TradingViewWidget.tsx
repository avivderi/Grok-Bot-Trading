import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { AlpacaPosition, Timeframe, TradeGroup } from '../../../shared/types';
import { formatPrice, formatSignedCurrency } from '../utils/format';
import { toTradingViewSymbol } from '../utils/tradingViewSymbol';

interface TradingViewWidgetProps {
  symbol: string;
  timeframe: Timeframe;
  tradeGroups?: TradeGroup[];
  livePrice?: number | null;
  position?: AlpacaPosition | null;
}

function toTradingViewInterval(tf: Timeframe): string {
  switch (tf) {
    case '1Min':
      return '1';
    case '5Min':
      return '5';
    case '15Min':
      return '15';
    case '1Hour':
      return '60';
    case '1Day':
      return 'D';
  }
}

export const TradingViewWidget = memo(function TradingViewWidget({
  symbol,
  timeframe,
  tradeGroups = [],
  livePrice = null,
  position = null,
}: TradingViewWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loadError, setLoadError] = useState(false);

  const tvSymbol = useMemo(() => toTradingViewSymbol(symbol), [symbol]);

  const activeGroup = useMemo(
    () =>
      tradeGroups.find(
        (g) => g.symbol === symbol.toUpperCase() && g.status === 'open',
      ) ?? null,
    [tradeGroups, symbol],
  );

  useEffect(() => {
    setLoadError(false);
    const container = containerRef.current;
    if (!container) return;

    if (!tvSymbol) {
      setLoadError(true);
      return;
    }

    container.innerHTML = '';

    const widgetDiv = document.createElement('div');
    widgetDiv.className = 'tradingview-widget-container__widget';
    widgetDiv.style.height = '100%';
    widgetDiv.style.width = '100%';
    container.appendChild(widgetDiv);

    const script = document.createElement('script');
    script.src =
      'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
    script.type = 'text/javascript';
    script.async = true;
    script.onerror = () => setLoadError(true);
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: tvSymbol,
      interval: toTradingViewInterval(timeframe),
      timezone: 'Asia/Jerusalem',
      theme: 'light',
      style: '1',
      locale: 'he',
      backgroundColor: '#ffffff',
      gridColor: '#f2ede8',
      allow_symbol_change: false,
      calendar: false,
      hide_side_toolbar: false,
      support_host: 'https://www.tradingview.com',
    });

    container.appendChild(script);

    return () => {
      container.innerHTML = '';
    };
  }, [tvSymbol, timeframe]);

  const entryPrice = activeGroup
    ? activeGroup.entry.fillPrice ?? activeGroup.entry.limit
    : position
      ? Number(position.avg_entry_price)
      : null;

  const side = activeGroup?.side ?? position?.side ?? null;
  const qty = activeGroup?.entry.qty ?? (position ? Number(position.qty) : null);

  let livePnlAbs: number | null = null;
  if (entryPrice && qty && livePrice !== null && livePrice > 0 && side) {
    const diff = side === 'long' ? livePrice - entryPrice : entryPrice - livePrice;
    livePnlAbs = diff * qty;
  } else if (position) {
    const unrealized = Number(position.unrealized_pl);
    if (Number.isFinite(unrealized)) livePnlAbs = unrealized;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%' }}>
      {loadError ? (
        <div
          style={{
            flex: 1,
            minHeight: 460,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: '#fafafa',
            border: '1px solid var(--border-subtle)',
            borderRadius: 8,
            color: 'var(--text-secondary)',
            fontSize: '0.9rem',
            padding: 24,
            textAlign: 'center',
          }}
        >
          לא ניתן לטעון את גרף TradingView עבור הסימול {symbol}
        </div>
      ) : (
        <div
          className="tradingview-widget-container"
          ref={containerRef}
          style={{ width: '100%', flex: 1, minHeight: 460, direction: 'ltr' }}
        />
      )}

      {/* Small strip under TradingView widget with open position, stop, target and live P&L */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
          padding: '8px 12px',
          marginTop: 8,
          borderRadius: 8,
          background: 'var(--bg-subtle, #f7f5f2)',
          border: '1px solid var(--border-subtle)',
          fontSize: '0.8rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
          <span>
            <strong>פוזיציה פתוחה:</strong>{' '}
            {side && entryPrice
              ? `${side === 'long' ? 'לונג' : 'שורט'} ${qty ?? ''} @ $${formatPrice(entryPrice)}`
              : 'אין פוזיציה פתוחה'}
          </span>
          <span>
            <strong>סטופ:</strong>{' '}
            {activeGroup?.stop?.price ? `$${formatPrice(activeGroup.stop.price)}` : '—'}
          </span>
          <span>
            <strong>יעד:</strong>{' '}
            {activeGroup?.target?.price ? `$${formatPrice(activeGroup.target.price)}` : '—'}
          </span>
        </div>
        <div>
          <strong>P&amp;L חי:</strong>{' '}
          <span
            className={`num ${
              livePnlAbs === null ? '' : livePnlAbs >= 0 ? 'text-profit' : 'text-loss'
            }`}
            style={{ fontWeight: 600 }}
          >
            {livePnlAbs !== null ? formatSignedCurrency(livePnlAbs) : '—'}
          </span>
        </div>
      </div>
    </div>
  );
});
