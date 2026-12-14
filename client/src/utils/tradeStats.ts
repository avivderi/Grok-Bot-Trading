import type { TradeGroup } from '../../../shared/types';

export interface TradeStatsSummary {
  totalClosed: number;
  wins: number;
  losses: number;
  winRate: number;
  avgR: number | null;
  bestTradePnl: number | null;
  worstTradePnl: number | null;
  realizedPnl: number;
}

export function computeTradeStats(groups: TradeGroup[]): TradeStatsSummary {
  const closed = groups.filter((g) => g.status === 'closed' && g.pnl);
  if (closed.length === 0) {
    return {
      totalClosed: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      avgR: null,
      bestTradePnl: null,
      worstTradePnl: null,
      realizedPnl: 0,
    };
  }

  let wins = 0;
  let losses = 0;
  let realizedPnl = 0;
  let bestTradePnl = -Infinity;
  let worstTradePnl = Infinity;
  let rSum = 0;
  let rCount = 0;

  for (const g of closed) {
    const abs = g.pnl!.abs;
    realizedPnl += abs;
    if (abs > 0) wins++;
    else if (abs < 0) losses++;
    if (abs > bestTradePnl) bestTradePnl = abs;
    if (abs < worstTradePnl) worstTradePnl = abs;
    if (g.pnl!.rMultiple !== undefined && Number.isFinite(g.pnl!.rMultiple)) {
      rSum += g.pnl!.rMultiple;
      rCount++;
    }
  }

  return {
    totalClosed: closed.length,
    wins,
    losses,
    winRate: (wins / closed.length) * 100,
    avgR: rCount > 0 ? rSum / rCount : null,
    bestTradePnl,
    worstTradePnl,
    realizedPnl,
  };
}
