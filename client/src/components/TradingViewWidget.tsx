import { memo, useEffect, useRef } from 'react';
import type { Timeframe } from '../../../shared/types';

interface TradingViewWidgetProps {
  symbol: string;
  timeframe: Timeframe;
}

function toTradingViewSymbol(raw: string): string {
  const clean = raw.trim().toUpperCase();
  if (clean.includes(':')) return clean;
  if (clean.includes('/')) {
    const [base, quote] = clean.split('/');
    const pair = `${base}${quote === 'USDT' ? 'USDT' : 'USD'}`;
    return quote === 'USDT' ? `BINANCE:${pair}` : `COINBASE:${pair}`;
  }
  const commonCrypto = new Set([
    'BTC',
    'ETH',
    'SOL',
    'DOGE',
    'XRP',
    'AVAX',
    'LINK',
    'LTC',
    'ADA',
    'DOT',
    'UNI',
    'AAVE',
    'SHIB',
    'PEPE',
    'BCH',
    'MATIC',
  ]);
  if (commonCrypto.has(clean)) {
    return `COINBASE:${clean}USD`;
  }
  return clean;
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
}: TradingViewWidgetProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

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
    script.innerHTML = JSON.stringify({
      autosize: true,
      symbol: toTradingViewSymbol(symbol),
      interval: toTradingViewInterval(timeframe),
      timezone: 'Asia/Jerusalem',
      theme: 'light',
      style: '1',
      locale: 'he_IL',
      backgroundColor: '#ffffff',
      gridColor: '#f2ede8',
      allow_symbol_change: true,
      calendar: false,
      hide_side_toolbar: false,
      support_host: 'https://www.tradingview.com',
    });

    container.appendChild(script);

    return () => {
      container.innerHTML = '';
    };
  }, [symbol, timeframe]);

  return (
    <div
      className="tradingview-widget-container"
      ref={containerRef}
      style={{ width: '100%', height: '100%', minHeight: 500, direction: 'ltr' }}
    />
  );
});
