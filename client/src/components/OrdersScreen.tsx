import { memo, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Filter, History } from 'lucide-react';
import type { AlpacaOrder } from '../../../shared/types';
import {
  formatDateTimeET,
  formatDateTimeIL,
  formatPrice,
  formatSize,
  translateOrderStatus,
  translateOrderType,
  translateTimeInForce,
} from '../utils/format';

interface OrdersScreenProps {
  allOrders: AlpacaOrder[];
  onSelectSymbol: (symbol: string) => void;
}

export const OrdersScreen = memo(function OrdersScreen({
  allOrders,
  onSelectSymbol,
}: OrdersScreenProps) {
  const [symbolFilter, setSymbolFilter] = useState<string>('');
  const [sideFilter, setSideFilter] = useState<'all' | 'buy' | 'sell'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [rangeFilter, setRangeFilter] = useState<'all' | 'today' | '7d' | '30d'>('all');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(30);

  const filtered = useMemo(() => {
    const now = Date.now();
    const q = symbolFilter.trim().toUpperCase();

    return allOrders.filter((ord) => {
      if (q && !ord.symbol.toUpperCase().includes(q)) return false;
      if (sideFilter !== 'all' && ord.side !== sideFilter) return false;
      if (statusFilter !== 'all' && ord.status !== statusFilter) return false;

      if (rangeFilter !== 'all') {
        const ts = new Date(ord.filled_at || ord.submitted_at).getTime();
        if (!Number.isFinite(ts)) return false;
        const diffHours = (now - ts) / (1000 * 3600);
        if (rangeFilter === 'today' && diffHours > 24) return false;
        if (rangeFilter === '7d' && diffHours > 24 * 7) return false;
        if (rangeFilter === '30d' && diffHours > 24 * 30) return false;
      }

      return true;
    });
  }, [allOrders, rangeFilter, sideFilter, statusFilter, symbolFilter]);

  const visibleRows = filtered.slice(0, visibleCount);
  const selectedOrder =
    allOrders.find((o) => o.id === selectedOrderId) ?? null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">פקודות ועסקאות</h1>
          <p className="page-subtitle">
            היסטוריית הפקודות והביצועים של Grok מהחדש לישן. לחץ על שורה לפירוט מלא או לקפיצה לגרף.
          </p>
        </div>
      </div>

      {/* Filters Card */}
      <section className="card">
        <div className="card-body" style={{ padding: '14px 18px' }}>
          <div className="filters-bar">
            <span
              className="text-muted"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.875rem' }}
            >
              <Filter size={14} />
              <span>סינון:</span>
            </span>

            <input
              type="text"
              className="input-field num"
              placeholder="סנן לפי סימול (למשל AAPL)"
              value={symbolFilter}
              onChange={(e) => setSymbolFilter(e.target.value)}
              style={{ width: 185, textTransform: 'uppercase' }}
            />

            <select
              className="input-field"
              value={sideFilter}
              onChange={(e) => setSideFilter(e.target.value as 'all' | 'buy' | 'sell')}
            >
              <option value="all">כל הכיוונים</option>
              <option value="buy">קנייה בלבד</option>
              <option value="sell">מכירה בלבד</option>
            </select>

            <select
              className="input-field"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">כל הסטטוסים</option>
              <option value="filled">בוצעה</option>
              <option value="partially_filled">בוצעה חלקית</option>
              <option value="new">התקבלה</option>
              <option value="canceled">בוטלה</option>
              <option value="rejected">נדחתה</option>
              <option value="expired">פגה</option>
            </select>

            <select
              className="input-field"
              value={rangeFilter}
              onChange={(e) =>
                setRangeFilter(e.target.value as 'all' | 'today' | '7d' | '30d')
              }
            >
              <option value="all">כל התאריכים</option>
              <option value="today">24 שעות אחרונות</option>
              <option value="7d">7 ימים אחרונים</option>
              <option value="30d">30 ימים אחרונים</option>
            </select>

            {(symbolFilter || sideFilter !== 'all' || statusFilter !== 'all' || rangeFilter !== 'all') && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  setSymbolFilter('');
                  setSideFilter('all');
                  setStatusFilter('all');
                  setRangeFilter('all');
                }}
              >
                איפוס סינון
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Orders Table */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <History size={17} />
            <span>רשימת פקודות ({filtered.length})</span>
          </h2>
          <span className="text-muted" style={{ fontSize: '0.8125rem' }}>
            הצבעה על שעה מציגה שעון ניו יורק (ET)
          </span>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-state">
            {allOrders.length === 0
              ? 'עדיין לא נרשמו פקודות בחשבון זה.'
              : 'לא נמצאו פקודות שתואמות לסינון שנבחר.'}
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>סימול</th>
                    <th>כיוון</th>
                    <th>כמות</th>
                    <th>מחיר ביצוע / יעד</th>
                    <th>סוג</th>
                    <th>סטטוס</th>
                    <th>זמן (ישראל)</th>
                    <th>גרף</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((ord) => {
                    const isBuy = ord.side === 'buy';
                    const st = translateOrderStatus(ord.status);
                    const ts = ord.filled_at || ord.submitted_at;
                    const priceVal =
                      ord.filled_avg_price || ord.limit_price || ord.stop_price;
                    const isSelected = selectedOrderId === ord.id;

                    return (
                      <tr
                        key={ord.id}
                        className="clickable"
                        onClick={() =>
                          setSelectedOrderId(isSelected ? null : ord.id)
                        }
                        style={
                          isSelected
                            ? { background: 'var(--green-bg)' }
                            : undefined
                        }
                      >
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
                          {formatSize(ord.filled_qty && Number(ord.filled_qty) > 0 ? ord.filled_qty : ord.qty)}
                        </td>
                        <td className="num">
                          {priceVal ? `$${formatPrice(priceVal)}` : 'מחיר שוק'}
                        </td>
                        <td>{translateOrderType(ord.type)}</td>
                        <td>
                          <span
                            className={`badge ${
                              st.tone === 'success'
                                ? 'badge-buy'
                                : st.tone === 'danger'
                                  ? 'badge-sell'
                                  : st.tone === 'pending' || st.tone === 'warning'
                                    ? 'badge-pending'
                                    : 'badge-neutral'
                            }`}
                            title={st.meaning}
                          >
                            {st.label}
                          </span>
                        </td>
                        <td className="num text-muted" title={formatDateTimeET(ts)}>
                          {formatDateTimeIL(ts)}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            className="link-action"
                            onClick={() => onSelectSymbol(ord.symbol)}
                          >
                            הצג בגרף
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {selectedOrder && (
              <div className="detail-grid">
                <div>
                  <div className="kpi-label">סוג פקודה ותוקף</div>
                  <div style={{ fontWeight: 500 }}>
                    {translateOrderType(selectedOrder.type)} ·{' '}
                    {translateTimeInForce(selectedOrder.time_in_force)}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">משמעות סטטוס</div>
                  <div style={{ fontWeight: 500 }}>
                    {translateOrderStatus(selectedOrder.status).label} —{' '}
                    {translateOrderStatus(selectedOrder.status).meaning}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">זמן הגשה</div>
                  <div
                    className="num"
                    title={formatDateTimeET(selectedOrder.submitted_at)}
                  >
                    {formatDateTimeIL(selectedOrder.submitted_at)}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">זמן ביצוע</div>
                  <div
                    className="num"
                    title={
                      selectedOrder.filled_at
                        ? formatDateTimeET(selectedOrder.filled_at)
                        : undefined
                    }
                  >
                    {formatDateTimeIL(selectedOrder.filled_at)}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">כמות מבוקשת / בוצעה</div>
                  <div className="num">
                    {formatSize(selectedOrder.qty)} / {formatSize(selectedOrder.filled_qty)}
                  </div>
                </div>
                <div>
                  <div className="kpi-label">מזהה פקודה</div>
                  <div className="num text-muted" style={{ fontSize: '0.8125rem' }}>
                    {selectedOrder.id.slice(0, 12)}…
                  </div>
                </div>
              </div>
            )}

            {visibleCount < filtered.length && (
              <div style={{ padding: 14, textAlign: 'center', borderTop: '1px solid var(--cream-border)' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setVisibleCount((c) => c + 30)}
                >
                  טען עוד ({filtered.length - visibleCount} נוספות)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
});
