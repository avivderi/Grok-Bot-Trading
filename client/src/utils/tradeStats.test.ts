import { describe, expect, it } from 'vitest';
import type { TradeGroup } from '../../../shared/types.js';
import { computeTradeStats } from './tradeStats.js';

describe('computeTradeStats', () => {
  it('computes win rate, avg R, best/worst trade, and realized PnL', () => {
    const groups: TradeGroup[] = [
      {
        id: '1',
        symbol: 'AAPL',
        side: 'long',
        status: 'closed',
        entry: { orderId: '1', type: 'market', qty: 10, fillPrice: 100 },
        pnl: { abs: 200, pct: 20, rMultiple: 2 },
      },
      {
        id: '2',
        symbol: 'NVDA',
        side: 'long',
        status: 'closed',
        entry: { orderId: '2', type: 'market', qty: 10, fillPrice: 100 },
        pnl: { abs: -50, pct: -5, rMultiple: -1 },
      },
    ];
    const stats = computeTradeStats(groups);
    expect(stats.totalClosed).toBe(2);
    expect(stats.wins).toBe(1);
    expect(stats.losses).toBe(1);
    expect(stats.winRate).toBe(50);
    expect(stats.avgR).toBe(0.5);
    expect(stats.bestTradePnl).toBe(200);
    expect(stats.worstTradePnl).toBe(-50);
    expect(stats.realizedPnl).toBe(150);
  });
});
