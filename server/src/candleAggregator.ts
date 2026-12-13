import type { AlpacaBar, CandlePoint, Timeframe } from '../../shared/types.js';
import { timeframeToSeconds } from './config.js';

export class CandleAggregator {
  private candles: CandlePoint[] = [];
  private timeframe: Timeframe = '1Min';
  private readonly maxCandles = 500;

  setHistory(bars: AlpacaBar[], timeframe: Timeframe): CandlePoint[] {
    this.timeframe = timeframe;
    const byTime = new Map<number, CandlePoint>();

    for (const bar of bars) {
      const time = Math.floor(new Date(bar.t).getTime() / 1000);
      if (!Number.isFinite(time)) continue;
      byTime.set(time, {
        time,
        open: bar.o,
        high: bar.h,
        low: bar.l,
        close: bar.c,
        volume: bar.v ?? 0,
      });
    }

    this.candles = [...byTime.values()]
      .sort((a, b) => a.time - b.time)
      .slice(-this.maxCandles);

    return this.getCandles();
  }

  getCandles(): CandlePoint[] {
    return this.candles;
  }

  getTimeframe(): Timeframe {
    return this.timeframe;
  }

  /**
   * Updates or opens the active candle from a real-time trade tick so the
   * TradingView chart animates smoothly on every single trade.
   */
  applyTrade(price: number, size: number, timestampIso: string): CandlePoint | null {
    if (!Number.isFinite(price) || price <= 0) return null;
    const tsMs = new Date(timestampIso).getTime();
    if (!Number.isFinite(tsMs)) return null;

    const bucketSec = this.bucketTimeSeconds(tsMs);
    const last = this.candles[this.candles.length - 1];

    if (!last) {
      const created: CandlePoint = {
        time: bucketSec,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: size,
      };
      this.candles.push(created);
      return { ...created };
    }

    if (bucketSec < last.time) {
      // Ignore late out-of-order trade older than the active bar
      return null;
    }

    if (bucketSec === last.time) {
      last.high = Math.max(last.high, price);
      last.low = Math.min(last.low, price);
      last.close = price;
      last.volume += size;
      return { ...last };
    }

    // New time bucket opened: start from previous close for clean visual continuity
    const next: CandlePoint = {
      time: bucketSec,
      open: last.close,
      high: Math.max(last.close, price),
      low: Math.min(last.close, price),
      close: price,
      volume: size,
    };
    this.candles.push(next);
    if (this.candles.length > this.maxCandles) {
      this.candles.shift();
    }
    return { ...next };
  }

  /**
   * Incorporates an official Alpaca minute bar (`T: "b"`).
   * When timeframe is 1Min, replaces/updates the exact minute bar;
   * for higher timeframes, merges OHLC into the enclosing bucket.
   */
  applyOfficialBar(bar: AlpacaBar): CandlePoint | null {
    const tsMs = new Date(bar.t).getTime();
    if (!Number.isFinite(tsMs)) return null;

    const bucketSec = this.bucketTimeSeconds(tsMs);
    const last = this.candles[this.candles.length - 1];

    if (this.timeframe === '1Min') {
      if (!last || bucketSec > last.time) {
        const created: CandlePoint = {
          time: bucketSec,
          open: bar.o,
          high: bar.h,
          low: bar.l,
          close: bar.c,
          volume: bar.v ?? 0,
        };
        this.candles.push(created);
        if (this.candles.length > this.maxCandles) {
          this.candles.shift();
        }
        return { ...created };
      }

      if (bucketSec === last.time) {
        last.open = bar.o;
        last.high = Math.max(last.high, bar.h);
        last.low = Math.min(last.low, bar.l);
        last.close = bar.c;
        last.volume = Math.max(last.volume, bar.v ?? 0);
        return { ...last };
      }
      return null;
    }

    // Higher timeframe (5Min / 15Min / 1Hour)
    if (!last || bucketSec > last.time) {
      const created: CandlePoint = {
        time: bucketSec,
        open: last ? last.close : bar.o,
        high: bar.h,
        low: bar.l,
        close: bar.c,
        volume: bar.v ?? 0,
      };
      this.candles.push(created);
      if (this.candles.length > this.maxCandles) {
        this.candles.shift();
      }
      return { ...created };
    }

    if (bucketSec === last.time) {
      last.high = Math.max(last.high, bar.h);
      last.low = Math.min(last.low, bar.l);
      last.close = bar.c;
      return { ...last };
    }

    return null;
  }

  private bucketTimeSeconds(tsMs: number): number {
    const tfSec = timeframeToSeconds(this.timeframe);
    const unixSec = Math.floor(tsMs / 1000);
    return Math.floor(unixSec / tfSec) * tfSec;
  }
}
