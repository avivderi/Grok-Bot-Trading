import { describe, it, expect } from 'vitest';
import { buildTradeAuthPayload } from './tradeWs.js';

describe('buildTradeAuthPayload', () => {
  it('returns Alpaca top-level auth format without nested data', () => {
    const payload = buildTradeAuthPayload('PK_TEST_KEY', 'SECRET_TEST');
    expect(payload).toEqual({
      action: 'auth',
      key: 'PK_TEST_KEY',
      secret: 'SECRET_TEST',
    });
    expect('data' in payload).toBe(false);
  });
});
