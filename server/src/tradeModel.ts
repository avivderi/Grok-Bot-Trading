import type {
  AlpacaFillActivity,
  AlpacaOrder,
  TradeGroup,
} from '../../shared/types.js';

export function tagOrderSource(
  order: AlpacaOrder,
  grokOrderPrefix: string,
): 'grok' | 'manual' {
  if (!grokOrderPrefix) return 'grok';
  return order.client_order_id?.startsWith(grokOrderPrefix) ? 'grok' : 'manual';
}

function normalizeSym(sym: string): string {
  const s = sym.trim().toUpperCase();
  if (!s.includes('/') && s.endsWith('USD') && s.length > 3 && ['BTC', 'ETH', 'SOL', 'DOGE', 'AVAX', 'LINK', 'LTC', 'UNI', 'AAVE', 'XRP'].some((c) => s.startsWith(c))) {
    return `${s.slice(0, -3)}/USD`;
  }
  return s;
}

function num(v: string | number | null | undefined): number | undefined {
  if (v === null || v === undefined || v === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

interface FillRecord {
  orderId: string;
  symbol: string;
  side: 'buy' | 'sell';
  price: number;
  qty: number;
  time: string;
}

interface Lot {
  groupId: string;
  side: 'long' | 'short';
  remainingQty: number;
  entryPrice: number;
  entryTime: string;
}

/**
 * Builds normalized TradeGroup[] from Alpaca orders (with nested legs) and fill activities.
 *
 * Crypto heuristic:
 * Alpaca crypto does not support bracket/OCO/OTO orders. When a crypto entry fills,
 * subsequent open or filled exit orders (stop, stop_limit, or limit) on the opposite side
 * for the same symbol with qty <= remaining position qty are attached to the open crypto
 * TradeGroup as its `stop` (stop_price) or `target` (limit_price).
 */
export function buildTradeGroups(
  orders: AlpacaOrder[],
  fills: AlpacaFillActivity[] = [],
  grokOrderPrefix = '',
): TradeGroup[] {
  // Index fills by order_id
  const fillsByOrder = new Map<string, FillRecord[]>();
  for (const f of fills) {
    const price = num(f.price);
    const qty = num(f.qty);
    if (!price || !qty || !f.order_id) continue;
    const list = fillsByOrder.get(f.order_id) ?? [];
    list.push({
      orderId: f.order_id,
      symbol: normalizeSym(f.symbol),
      side: f.side,
      price,
      qty,
      time: f.transaction_time,
    });
    fillsByOrder.set(f.order_id, list);
  }

  // Sort orders chronologically (oldest first) for FIFO lot matching
  const sortedOrders = [...orders].sort((a, b) => {
    const ta = new Date(a.submitted_at || a.created_at).getTime();
    const tb = new Date(b.submitted_at || b.created_at).getTime();
    return ta - tb;
  });

  // Track child leg IDs so we don't double-count them as standalone orders
  const childOrderIds = new Set<string>();
  for (const ord of sortedOrders) {
    if (ord.legs && ord.legs.length > 0) {
      for (const leg of ord.legs) {
        childOrderIds.add(leg.id);
      }
    }
    if (ord.parent_order_id) {
      childOrderIds.add(ord.id);
    }
  }

  const groups: TradeGroup[] = [];
  const groupById = new Map<string, TradeGroup>();
  const openLotsBySymbol = new Map<string, Lot[]>();

  const getOrderFillInfo = (ord: AlpacaOrder): { fillPrice?: number; fillQty: number; fillTime?: string } => {
    const ordFills = fillsByOrder.get(ord.id);
    if (ordFills && ordFills.length > 0) {
      let totalQty = 0;
      let totalCost = 0;
      let latestTime = ordFills[0].time;
      for (const f of ordFills) {
        totalQty += f.qty;
        totalCost += f.qty * f.price;
        if (new Date(f.time).getTime() > new Date(latestTime).getTime()) {
          latestTime = f.time;
        }
      }
      return {
        fillPrice: totalQty > 0 ? totalCost / totalQty : undefined,
        fillQty: totalQty,
        fillTime: latestTime,
      };
    }
    const fp = num(ord.filled_avg_price);
    const fq = num(ord.filled_qty) ?? 0;
    const ft = ord.filled_at || (fq > 0 ? ord.updated_at : undefined);
    return { fillPrice: fp, fillQty: fq, fillTime: ft };
  };

  for (const ord of sortedOrders) {
    if (childOrderIds.has(ord.id)) continue;

    const sym = normalizeSym(ord.symbol);
    const source = tagOrderSource(ord, grokOrderPrefix);
    const orderType = (ord.type || ord.order_type || 'market').toLowerCase();
    const status = ord.status.toLowerCase();
    const qty = num(ord.qty) ?? num(ord.filled_qty) ?? 0;
    const { fillPrice, fillQty, fillTime } = getOrderFillInfo(ord);

    const lots = openLotsBySymbol.get(sym) ?? [];
    const openLongQty = lots.filter((l) => l.side === 'long').reduce((s, l) => s + l.remainingQty, 0);
    const openShortQty = lots.filter((l) => l.side === 'short').reduce((s, l) => s + l.remainingQty, 0);

    // Check if this standalone order is closing an existing open position (FIFO)
    const isClosingLong = ord.side === 'sell' && openLongQty > 0;
    const isClosingShort = ord.side === 'buy' && openShortQty > 0;

    if ((isClosingLong || isClosingShort) && (!ord.legs || ord.legs.length === 0)) {
      const targetSide = isClosingLong ? 'long' : 'short';
      const matchingLots = lots.filter((l) => l.side === targetSide && l.remainingQty > 0);

      // Crypto / standalone TP/SL attachment if order is still open
      if (status === 'new' || status === 'accepted' || status === 'pending_new' || status === 'held') {
        const lastOpenGroup = [...groups]
          .reverse()
          .find((g) => g.symbol === sym && g.side === targetSide && g.status === 'open');
        if (lastOpenGroup) {
          const sp = num(ord.stop_price);
          const lp = num(ord.limit_price);
          if ((orderType === 'stop' || orderType === 'stop_limit' || orderType === 'trailing_stop') && sp !== undefined) {
            lastOpenGroup.stop = { orderId: ord.id, price: sp, limit: lp, status: ord.status };
          } else if (orderType === 'limit' && lp !== undefined) {
            lastOpenGroup.target = { orderId: ord.id, price: lp, status: ord.status };
          }
          if (orderType === 'trailing_stop') {
            lastOpenGroup.trailing = {
              percent: num(ord.trail_percent),
              price: num(ord.trail_price) ?? sp,
              hwm: num(ord.hwm),
            };
          }
          continue;
        }
      }

      // If this closing order filled, close FIFO lots
      if (fillQty > 0 && fillPrice !== undefined && fillTime) {
        let remainingToClose = fillQty;
        for (const lot of matchingLots) {
          if (remainingToClose <= 0) break;
          const closedQty = Math.min(lot.remainingQty, remainingToClose);
          lot.remainingQty -= closedQty;
          remainingToClose -= closedQty;

          const grp = groupById.get(lot.groupId);
          if (grp && lot.remainingQty <= 1e-9) {
            grp.status = 'closed';
            const reason: 'target' | 'stop' | 'manual' | 'other' =
              orderType === 'limit' ? 'target' : orderType === 'stop' || orderType === 'stop_limit' || orderType === 'trailing_stop' ? 'stop' : 'manual';
            grp.exit = {
              fillPrice,
              qty: grp.entry.qty,
              time: fillTime,
              reason,
            };
            const diff = grp.side === 'long' ? fillPrice - lot.entryPrice : lot.entryPrice - fillPrice;
            const abs = diff * grp.entry.qty;
            const pct = lot.entryPrice > 0 ? (diff / lot.entryPrice) * 100 : 0;
            let rMultiple: number | undefined;
            if (grp.stop?.price) {
              const risk = Math.abs(lot.entryPrice - grp.stop.price) * grp.entry.qty;
              if (risk > 0) rMultiple = abs / risk;
            }
            grp.pnl = { abs, pct, rMultiple };
          }
        }
        openLotsBySymbol.set(sym, lots.filter((l) => l.remainingQty > 1e-9));
        if (remainingToClose <= 1e-9) continue;
      }
    }

    // Otherwise, this is an entry order (or bracket/OCO/OTO parent)
    const side: 'long' | 'short' = ord.side === 'buy' ? 'long' : 'short';
    let groupStatus: TradeGroup['status'] = 'pending';
    if (status === 'canceled' || status === 'expired' || status === 'rejected') {
      groupStatus = 'canceled';
    } else if (fillQty > 0 && fillPrice !== undefined) {
      groupStatus = 'open';
    }

    const group: TradeGroup = {
      id: ord.id,
      symbol: sym,
      side,
      status: groupStatus,
      source,
      entry: {
        orderId: ord.id,
        type: orderType,
        limit: num(ord.limit_price),
        fillPrice,
        qty: fillQty > 0 ? fillQty : qty,
        time: fillTime || ord.submitted_at || ord.created_at,
      },
    };

    if (orderType === 'trailing_stop') {
      group.trailing = {
        percent: num(ord.trail_percent),
        price: num(ord.trail_price) ?? num(ord.stop_price),
        hwm: num(ord.hwm),
      };
    }

    // Process bracket/OCO/OTO child legs
    if (ord.legs && ord.legs.length > 0) {
      for (const leg of ord.legs) {
        const legType = (leg.type || leg.order_type || '').toLowerCase();
        const legStatus = leg.status.toLowerCase();
        const lp = num(leg.limit_price);
        const sp = num(leg.stop_price);

        if (legType === 'limit' && lp !== undefined) {
          group.target = { orderId: leg.id, price: lp, status: leg.status };
        } else if ((legType === 'stop' || legType === 'stop_limit' || legType === 'trailing_stop') && sp !== undefined) {
          group.stop = { orderId: leg.id, price: sp, limit: lp, status: leg.status };
          if (legType === 'trailing_stop') {
            group.trailing = {
              percent: num(leg.trail_percent),
              price: num(leg.trail_price) ?? sp,
              hwm: num(leg.hwm),
            };
          }
        }

        // Check if child leg filled
        const legFill = getOrderFillInfo(leg);
        if (legStatus === 'filled' && legFill.fillPrice !== undefined && legFill.fillTime) {
          group.status = 'closed';
          const reason: 'target' | 'stop' | 'manual' | 'other' =
            legType === 'limit' ? 'target' : 'stop';
          group.exit = {
            fillPrice: legFill.fillPrice,
            qty: legFill.fillQty || group.entry.qty,
            time: legFill.fillTime,
            reason,
          };
          if (group.entry.fillPrice !== undefined) {
            const diff =
              group.side === 'long'
                ? legFill.fillPrice - group.entry.fillPrice
                : group.entry.fillPrice - legFill.fillPrice;
            const abs = diff * group.entry.qty;
            const pct = group.entry.fillPrice > 0 ? (diff / group.entry.fillPrice) * 100 : 0;
            group.pnl = { abs, pct };
          }
        }
      }
      if (group.pnl && group.entry.fillPrice !== undefined && group.stop?.price) {
        const risk = Math.abs(group.entry.fillPrice - group.stop.price) * group.entry.qty;
        if (risk > 0) group.pnl.rMultiple = group.pnl.abs / risk;
      }
    }

    groups.push(group);
    groupById.set(group.id, group);

    if (group.status === 'open' && fillPrice !== undefined && fillQty > 0) {
      lots.push({
        groupId: group.id,
        side,
        remainingQty: fillQty,
        entryPrice: fillPrice,
        entryTime: fillTime || ord.submitted_at,
      });
      openLotsBySymbol.set(sym, lots);
    }
  }

  // Return newest first
  return groups.reverse();
}
