import { describe, expect, it } from 'vitest';
import type { AlpacaFillActivity, AlpacaOrder } from '../../shared/types.js';
import { buildTradeGroups, tagOrderSource } from './tradeModel.js';

function makeOrder(overrides: Partial<AlpacaOrder>): AlpacaOrder {
  return {
    id: 'ord-1',
    client_order_id: 'grok-1',
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    submitted_at: '2026-12-01T10:00:00Z',
    filled_at: null,
    expired_at: null,
    canceled_at: null,
    failed_at: null,
    asset_id: 'asset-1',
    symbol: 'AAPL',
    asset_class: 'us_equity',
    notional: null,
    qty: '10',
    filled_qty: '0',
    filled_avg_price: null,
    order_class: 'simple',
    type: 'market',
    side: 'buy',
    time_in_force: 'day',
    limit_price: null,
    stop_price: null,
    status: 'new',
    extended_hours: false,
    ...overrides,
  };
}

describe('tagOrderSource', () => {
  it('treats all orders as grok when prefix is empty', () => {
    expect(tagOrderSource(makeOrder({ client_order_id: 'anything' }), '')).toBe('grok');
  });

  it('tags matching prefix as grok and others as manual', () => {
    expect(tagOrderSource(makeOrder({ client_order_id: 'grok-123' }), 'grok-')).toBe('grok');
    expect(tagOrderSource(makeOrder({ client_order_id: 'manual-1' }), 'grok-')).toBe('manual');
  });
});

describe('buildTradeGroups', () => {
  it('handles bracket long (open)', () => {
    const orders: AlpacaOrder[] = [
      makeOrder({
        id: 'b-long',
        order_class: 'bracket',
        status: 'filled',
        filled_qty: '5',
        filled_avg_price: '180.00',
        filled_at: '2026-12-01T10:01:00Z',
        legs: [
          makeOrder({ id: 'tp-1', type: 'limit', side: 'sell', limit_price: '190.00', status: 'new' }),
          makeOrder({ id: 'sl-1', type: 'stop', side: 'sell', stop_price: '175.00', status: 'held' }),
        ],
      }),
    ];
    const groups = buildTradeGroups(orders);
    expect(groups).toHaveLength(1);
    expect(groups[0].side).toBe('long');
    expect(groups[0].status).toBe('open');
    expect(groups[0].target?.price).toBe(190);
    expect(groups[0].stop?.price).toBe(175);
  });

  it('handles bracket short with target hit', () => {
    const orders: AlpacaOrder[] = [
      makeOrder({
        id: 'b-short',
        side: 'sell',
        order_class: 'bracket',
        status: 'filled',
        filled_qty: '10',
        filled_avg_price: '200.00',
        filled_at: '2026-12-01T10:01:00Z',
        legs: [
          makeOrder({
            id: 'tp-short',
            type: 'limit',
            side: 'buy',
            limit_price: '180.00',
            status: 'filled',
            filled_qty: '10',
            filled_avg_price: '180.00',
            filled_at: '2026-12-01T11:00:00Z',
          }),
          makeOrder({ id: 'sl-short', type: 'stop', side: 'buy', stop_price: '210.00', status: 'canceled' }),
        ],
      }),
    ];
    const groups = buildTradeGroups(orders);
    expect(groups).toHaveLength(1);
    expect(groups[0].side).toBe('short');
    expect(groups[0].status).toBe('closed');
    expect(groups[0].exit?.reason).toBe('target');
    expect(groups[0].pnl?.abs).toBe(200);
    expect(groups[0].pnl?.rMultiple).toBe(2);
  });

  it('handles stop hit on bracket long', () => {
    const orders: AlpacaOrder[] = [
      makeOrder({
        id: 'b-stop',
        order_class: 'bracket',
        status: 'filled',
        filled_qty: '10',
        filled_avg_price: '100.00',
        filled_at: '2026-12-01T10:01:00Z',
        legs: [
          makeOrder({ id: 'tp-2', type: 'limit', side: 'sell', limit_price: '110.00', status: 'canceled' }),
          makeOrder({
            id: 'sl-2',
            type: 'stop',
            side: 'sell',
            stop_price: '95.00',
            status: 'filled',
            filled_qty: '10',
            filled_avg_price: '95.00',
            filled_at: '2026-12-01T10:30:00Z',
          }),
        ],
      }),
    ];
    const groups = buildTradeGroups(orders);
    expect(groups[0].status).toBe('closed');
    expect(groups[0].exit?.reason).toBe('stop');
    expect(groups[0].pnl?.abs).toBe(-50);
    expect(groups[0].pnl?.rMultiple).toBe(-1);
  });

  it('handles crypto separate legs heuristic', () => {
    const orders: AlpacaOrder[] = [
      makeOrder({
        id: 'c-entry',
        symbol: 'BTC/USD',
        asset_class: 'crypto',
        side: 'buy',
        status: 'filled',
        filled_qty: '0.5',
        filled_avg_price: '90000',
        filled_at: '2026-12-01T10:00:00Z',
      }),
      makeOrder({
        id: 'c-sl',
        symbol: 'BTC/USD',
        asset_class: 'crypto',
        side: 'sell',
        type: 'stop',
        stop_price: '88000',
        qty: '0.5',
        status: 'new',
        submitted_at: '2026-12-01T10:01:00Z',
      }),
      makeOrder({
        id: 'c-tp',
        symbol: 'BTC/USD',
        asset_class: 'crypto',
        side: 'sell',
        type: 'limit',
        limit_price: '95000',
        qty: '0.5',
        status: 'new',
        submitted_at: '2026-12-01T10:02:00Z',
      }),
    ];
    const groups = buildTradeGroups(orders);
    expect(groups).toHaveLength(1);
    expect(groups[0].stop?.price).toBe(88000);
    expect(groups[0].target?.price).toBe(95000);
  });

  it('handles manual close and partial fills via fill activities', () => {
    const orders: AlpacaOrder[] = [
      makeOrder({
        id: 'entry-1',
        side: 'buy',
        qty: '10',
        status: 'filled',
        submitted_at: '2026-12-01T10:00:00Z',
      }),
      makeOrder({
        id: 'exit-1',
        side: 'sell',
        type: 'market',
        qty: '10',
        status: 'filled',
        submitted_at: '2026-12-01T11:00:00Z',
      }),
    ];
    const fills: AlpacaFillActivity[] = [
      {
        id: 'f1',
        activity_type: 'FILL',
        transaction_time: '2026-12-01T10:00:05Z',
        type: 'partial_fill',
        price: '100',
        qty: '4',
        side: 'buy',
        symbol: 'AAPL',
        leaves_qty: '6',
        order_id: 'entry-1',
        cum_qty: '4',
        order_status: 'partially_filled',
      },
      {
        id: 'f2',
        activity_type: 'FILL',
        transaction_time: '2026-12-01T10:00:10Z',
        type: 'fill',
        price: '102',
        qty: '6',
        side: 'buy',
        symbol: 'AAPL',
        leaves_qty: '0',
        order_id: 'entry-1',
        cum_qty: '10',
        order_status: 'filled',
      },
      {
        id: 'f3',
        activity_type: 'FILL',
        transaction_time: '2026-12-01T11:00:02Z',
        type: 'fill',
        price: '105',
        qty: '10',
        side: 'sell',
        symbol: 'AAPL',
        leaves_qty: '0',
        order_id: 'exit-1',
        cum_qty: '10',
        order_status: 'filled',
      },
    ];
    const groups = buildTradeGroups(orders, fills);
    expect(groups).toHaveLength(1);
    expect(groups[0].status).toBe('closed');
    expect(groups[0].entry.fillPrice).toBeCloseTo(101.2, 2);
    expect(groups[0].exit?.reason).toBe('manual');
    expect(groups[0].pnl?.abs).toBeCloseTo(38, 2);
  });

  it('handles canceled entry', () => {
    const orders: AlpacaOrder[] = [
      makeOrder({ id: 'can-1', status: 'canceled', type: 'limit', limit_price: '150' }),
    ];
    const groups = buildTradeGroups(orders);
    expect(groups).toHaveLength(1);
    expect(groups[0].status).toBe('canceled');
  });
});
