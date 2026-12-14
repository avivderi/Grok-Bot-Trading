import { describe, expect, it } from 'vitest';
import { toTradingViewSymbol } from './tradingViewSymbol.js';

describe('toTradingViewSymbol', () => {
  it('maps 10 sample symbols correctly', () => {
    expect(toTradingViewSymbol('BTC/USD')).toBe('COINBASE:BTCUSD');
    expect(toTradingViewSymbol('ETH/USD')).toBe('COINBASE:ETHUSD');
    expect(toTradingViewSymbol('SOL/USD')).toBe('COINBASE:SOLUSD');
    expect(toTradingViewSymbol('BTC/USDT')).toBe('BINANCE:BTCUSDT');
    expect(toTradingViewSymbol('AAPL', 'NASDAQ')).toBe('NASDAQ:AAPL');
    expect(toTradingViewSymbol('NVDA', 'NASDAQ')).toBe('NASDAQ:NVDA');
    expect(toTradingViewSymbol('SPY', 'ARCA')).toBe('AMEX:SPY');
    expect(toTradingViewSymbol('IBM', 'NYSE')).toBe('NYSE:IBM');
    expect(toTradingViewSymbol('TSLA')).toBe('TSLA');
    expect(toTradingViewSymbol('MSFT')).toBe('MSFT');
  });
});
