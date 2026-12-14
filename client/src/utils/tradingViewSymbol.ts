export function toTradingViewSymbol(alpacaSymbol: string, exchange?: string): string {
  const sym = alpacaSymbol.trim().toUpperCase();
  if (!sym) return 'NASDAQ:AAPL';

  // Crypto pairs like BTC/USD or BTCUSD
  if (sym.includes('/')) {
    const [base, quote] = sym.split('/');
    if (quote === 'USDT') return `BINANCE:${base}USDT`;
    return `COINBASE:${base}${quote || 'USD'}`;
  }

  if (exchange) {
    const ex = exchange.trim().toUpperCase();
    if (ex === 'NASDAQ' || ex === 'NYSE' || ex === 'AMEX' || ex === 'ARCA' || ex === 'BATS') {
      return `${ex === 'ARCA' ? 'AMEX' : ex}:${sym}`;
    }
  }

  return sym;
}
