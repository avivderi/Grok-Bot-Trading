import { memo } from 'react';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import type { LiveMarketState } from '../../../shared/types';
import {
  formatDateTimeET,
  formatDateTimeIL,
  formatPrice,
  formatSignedPct,
  formatSize,
  formatTime,
} from '../utils/format';

interface TickerHeaderProps {
  market: LiveMarketState | null;
}

export const TickerHeader = memo(function TickerHeader({ market }: TickerHeaderProps) {
  if (!market) {
    return (
      <section className="ticker-strip">
        <div className="text-muted">טוען נתוני שוק בזמן אמת...</div>
      </section>
    );
  }

  const dir = market.direction;
  const pipText =
    market.pipDelta === 0
      ? '0.00'
      : `${market.pipDelta > 0 ? '+' : '-'}$${formatPrice(Math.abs(market.pipDelta))}`;

  const changeClass =
    market.changeAbs === null
      ? ''
      : market.changeAbs >= 0
        ? 'text-profit'
        : 'text-loss';

  return (
    <section className="ticker-strip">
      <div className="ticker-identity">
        <div className="ticker-name-block">
          <span className="ticker-symbol-title num">{market.symbol}</span>
          <span className="ticker-asset-sub">
            {market.assetClass === 'crypto' ? 'קריפטו 24/7 (Alpaca)' : 'מניה ארה״ב (Alpaca)'}
          </span>
        </div>

        <div className={`price-box ${dir === 'up' ? 'up' : dir === 'down' ? 'down' : ''}`}>
          <span
            className={`live-price-val num ${
              dir === 'up' ? 'text-profit' : dir === 'down' ? 'text-loss' : ''
            }`}
          >
            ${formatPrice(market.lastPrice)}
          </span>

          <span
            className={`pip-tag num ${
              dir === 'up' ? 'text-profit' : dir === 'down' ? 'text-loss' : 'text-muted'
            }`}
          >
            {dir === 'up' && <ArrowUpRight size={15} />}
            {dir === 'down' && <ArrowDownRight size={15} />}
            {dir === 'flat' && <Minus size={15} />}
            <span>{pipText}</span>
          </span>
        </div>
      </div>

      <div className="ticker-metrics-row">
        <div className="metric-pair">
          <span className="metric-pair-label">שינוי יומי</span>
          <span className={`metric-pair-val num ${changeClass}`}>
            {market.changeAbs !== null
              ? `${market.changeAbs >= 0 ? '+' : '-'}$${formatPrice(Math.abs(market.changeAbs))} (${formatSignedPct(market.changePct)})`
              : '—'}
          </span>
        </div>

        <div className="metric-pair">
          <span className="metric-pair-label">Bid (קנייה)</span>
          <span className="metric-pair-val num text-profit">
            ${formatPrice(market.bidPrice)}
            {market.bidSize !== null ? (
              <span className="text-muted" style={{ fontSize: '0.75rem' }}>
                {' '}× {formatSize(market.bidSize)}
              </span>
            ) : null}
          </span>
        </div>

        <div className="metric-pair">
          <span className="metric-pair-label">Ask (מכירה)</span>
          <span className="metric-pair-val num text-loss">
            ${formatPrice(market.askPrice)}
            {market.askSize !== null ? (
              <span className="text-muted" style={{ fontSize: '0.75rem' }}>
                {' '}× {formatSize(market.askSize)}
              </span>
            ) : null}
          </span>
        </div>

        <div className="metric-pair">
          <span className="metric-pair-label">מרווח (Spread)</span>
          <span className="metric-pair-val num">
            {market.spread !== null
              ? `$${formatPrice(market.spread)}${
                  market.spreadBps !== null ? ` (${market.spreadBps.toFixed(1)} bps)` : ''
                }`
              : '—'}
          </span>
        </div>

        <div className="metric-pair">
          <span className="metric-pair-label">טווח יומי (L / H)</span>
          <span className="metric-pair-val num">
            {market.dayLow !== null && market.dayHigh !== null
              ? `$${formatPrice(market.dayLow)} / $${formatPrice(market.dayHigh)}`
              : '—'}
          </span>
        </div>

        <div
          className="metric-pair"
          title={
            market.updatedAt
              ? `שעון ישראל: ${formatDateTimeIL(market.updatedAt)} | שעון ניו יורק: ${formatDateTimeET(market.updatedAt)}`
              : undefined
          }
        >
          <span className="metric-pair-label">עדכון טיק אחרון</span>
          <span className="metric-pair-val num">{formatTime(market.updatedAt)}</span>
        </div>
      </div>
    </section>
  );
});
