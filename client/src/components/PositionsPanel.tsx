import { memo, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Briefcase, ExternalLink, Layers } from 'lucide-react';
import type {
  AlpacaAccount,
  AlpacaOrder,
  AlpacaPosition,
} from '../../../shared/types';
import {
  formatCurrency,
  formatDateTimeET,
  formatDateTimeIL,
  formatPrice,
  formatSignedCurrency,
  formatSignedPct,
  formatSize,
  translateOrderStatus,
  translateOrderType,
} from '../utils/format';

interface PositionsPanelProps {
  account: AlpacaAccount | null;
  positions: AlpacaPosition[];
  orders: AlpacaOrder[];
  onSelectSymbol: (symbol: string) => void;
}

type SortKey = 'symbol' | 'market_value' | 'unrealized_pl';

export const PositionsPanel = memo(function PositionsPanel({
  account,
  positions,
  orders,
  onSelectSymbol,
}: PositionsPanelProps) {
  const [sortBy, setSortBy] = useState<SortKey>('market_value');
  const [sortDesc, setSortDesc] = useState<boolean>(true);

  const sortedPositions = useMemo(() => {
    const copy = [...positions];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortBy === 'symbol') {
        cmp = a.symbol.localeCompare(b.symbol);
      } else if (sortBy === 'market_value') {
        cmp = Math.abs(Number(a.market_value)) - Math.abs(Number(b.market_value));
      } else {
        cmp = Number(a.unrealized_pl) - Number(b.unrealized_pl);
      }
      return sortDesc ? -cmp : cmp;
    });
    return copy;
  }, [positions, sortBy, sortDesc]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDesc((v) => !v);
    } else {
      setSortBy(key);
      setSortDesc(key !== 'symbol');
    }
  };

  const totalMarketValue = positions.reduce(
    (sum, p) => sum + (Number(p.market_value) || 0),
    0,
  );
  const totalUnrealizedPl = positions.reduce(
    (sum, p) => sum + (Number(p.unrealized_pl) || 0),
    0,
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">פוזיציות והוראות פתוחות</h1>
          <p className="page-subtitle">
            נכסים מוחזקים כעת ופקודות שממתינות לביצוע. תצוגה לקריאה בלבד.
          </p>
        </div>

        <a
          href="https://app.alpaca.markets"
          target="_blank"
          rel="noreferrer"
          className="btn-secondary"
          style={{ textDecoration: 'none' }}
        >
          <ExternalLink size={14} />
          <span>ניהול ידני ב-Alpaca</span>
        </a>
      </div>

      {/* Summary Strip */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <span className="kpi-label">פוזיציות פתוחות</span>
          <span className="kpi-value num">{positions.length}</span>
          <span className="kpi-meta">נכסים פעילים בתיק</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">שווי שוק כולל</span>
          <span className="kpi-value num">{formatCurrency(totalMarketValue)}</span>
          <span className="kpi-meta">
            הון חשבון: <span className="num">{account ? formatCurrency(account.equity) : '—'}</span>
          </span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">רווח לא ממומש כולל</span>
          <span
            className={`kpi-value num ${
              totalUnrealizedPl > 0
                ? 'text-profit'
                : totalUnrealizedPl < 0
                  ? 'text-loss'
                  : ''
            }`}
          >
            {formatSignedCurrency(totalUnrealizedPl)}
          </span>
          <span className="kpi-meta">מתעדכן בזמן אמת מהשוק</span>
        </div>

        <div className="kpi-card">
          <span className="kpi-label">פקודות פתוחות</span>
          <span className="kpi-value num">{orders.length}</span>
          <span className="kpi-meta">ממתינות למילוי בבורסה</span>
        </div>
      </div>

      {/* Open Positions Table */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Briefcase size={17} />
            <span>טבלת פוזיציות ({positions.length})</span>
          </h2>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => toggleSort('symbol')}
              style={{ padding: '4px 10px', fontSize: '0.8125rem' }}
            >
              <ArrowUpDown size={13} />
              <span>סימול</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => toggleSort('market_value')}
              style={{ padding: '4px 10px', fontSize: '0.8125rem' }}
            >
              <ArrowUpDown size={13} />
              <span>שווי שוק</span>
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => toggleSort('unrealized_pl')}
              style={{ padding: '4px 10px', fontSize: '0.8125rem' }}
            >
              <ArrowUpDown size={13} />
              <span>רווח לא ממומש</span>
            </button>
          </div>
        </div>

        {sortedPositions.length === 0 ? (
          <div className="empty-state">
            אין כרגע פוזיציות פתוחות בחשבון. פתיחה של עסקה על ידי Grok תופיע כאן מיד.
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>סימול</th>
                  <th>כיוון</th>
                  <th>כמות</th>
                  <th>מחיר כניסה ממוצע</th>
                  <th>מחיר שוק עדכני</th>
                  <th>שווי שוק</th>
                  <th>רווח לא ממומש</th>
                  <th>צפייה בגרף</th>
                </tr>
              </thead>
              <tbody>
                {sortedPositions.map((pos) => {
                  const pl = Number(pos.unrealized_pl);
                  const plPct = Number(pos.unrealized_plpc) * 100;
                  const isLong = pos.side === 'long';

                  return (
                    <tr key={pos.asset_id || pos.symbol}>
                      <td>
                        <strong className="num">{pos.symbol}</strong>
                      </td>
                      <td>
                        <span className={`badge ${isLong ? 'badge-buy' : 'badge-sell'}`}>
                          {isLong ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                          <span>{isLong ? 'לונג' : 'שורט'}</span>
                        </span>
                      </td>
                      <td className="num">{formatSize(pos.qty)}</td>
                      <td className="num">${formatPrice(pos.avg_entry_price)}</td>
                      <td className="num">${formatPrice(pos.current_price)}</td>
                      <td className="num">{formatCurrency(pos.market_value)}</td>
                      <td>
                        <span
                          className={`badge num ${pl >= 0 ? 'badge-buy' : 'badge-sell'}`}
                        >
                          <span>{formatSignedCurrency(pl)}</span>
                          <span>({formatSignedPct(plPct)})</span>
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-action"
                          onClick={() => onSelectSymbol(pos.symbol)}
                        >
                          פתח בגרף
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Open Orders Table */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Layers size={17} />
            <span>הוראות פתוחות ({orders.length})</span>
          </h2>
        </div>

        {orders.length === 0 ? (
          <div className="empty-state">אין כרגע פקודות פתוחות שממתינות לביצוע.</div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>סימול</th>
                  <th>כיוון</th>
                  <th>כמות / מולאה</th>
                  <th>סוג</th>
                  <th>מחיר יעד</th>
                  <th>סטטוס</th>
                  <th>זמן הגשה</th>
                  <th>גרף</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((ord) => {
                  const isBuy = ord.side === 'buy';
                  const st = translateOrderStatus(ord.status);
                  return (
                    <tr key={ord.id}>
                      <td>
                        <strong className="num">{ord.symbol}</strong>
                      </td>
                      <td>
                        <span className={`badge ${isBuy ? 'badge-buy' : 'badge-sell'}`}>
                          {isBuy ? <ArrowUp size={12} /> : <ArrowDown size={12} />}
                          <span>{isBuy ? 'קנייה' : 'מכירה'}</span>
                        </span>
                      </td>
                      <td className="num">
                        {formatSize(ord.qty ?? ord.notional)} / {formatSize(ord.filled_qty)}
                      </td>
                      <td>{translateOrderType(ord.type)}</td>
                      <td className="num">
                        {ord.limit_price
                          ? `לימיט $${formatPrice(ord.limit_price)}`
                          : ord.stop_price
                            ? `סטופ $${formatPrice(ord.stop_price)}`
                            : 'שוק'}
                      </td>
                      <td>
                        <span className="badge badge-pending" title={st.meaning}>
                          {st.label}
                        </span>
                      </td>
                      <td
                        className="num text-muted"
                        title={formatDateTimeET(ord.submitted_at)}
                      >
                        {formatDateTimeIL(ord.submitted_at)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="link-action"
                          onClick={() => onSelectSymbol(ord.symbol)}
                        >
                          פתח בגרף
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
});
