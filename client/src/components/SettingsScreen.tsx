import { memo, useState } from 'react';
import { CheckCircle2, RefreshCw, Server, ShieldCheck } from 'lucide-react';
import type {
  AlpacaAccount,
  StreamConnectionStatus,
  UpstreamStatus,
} from '../../../shared/types';

interface SettingsScreenProps {
  localStatus: StreamConnectionStatus;
  upstreamStatus: UpstreamStatus | null;
  account: AlpacaAccount | null;
  onRefreshAccount: () => void;
}

function statusBadge(status: StreamConnectionStatus) {
  switch (status) {
    case 'connected':
      return { text: 'מחובר', cls: 'badge-buy' };
    case 'connecting':
      return { text: 'מתחבר', cls: 'badge-pending' };
    case 'reconnecting':
      return { text: 'מתחבר מחדש', cls: 'badge-pending' };
    case 'error':
      return { text: 'שגיאה', cls: 'badge-sell' };
    case 'disconnected':
      return { text: 'מנותק', cls: 'badge-neutral' };
  }
}

export const SettingsScreen = memo(function SettingsScreen({
  localStatus,
  upstreamStatus,
  account,
  onRefreshAccount,
}: SettingsScreenProps) {
  const [consentSaved, setConsentSaved] = useState<boolean>(() => {
    try {
      return localStorage.getItem('grok_personal_e2_ack') === 'true';
    } catch {
      return false;
    }
  });

  const marketB = statusBadge(upstreamStatus?.marketStream ?? 'disconnected');
  const tradeB = statusBadge(upstreamStatus?.tradeStream ?? 'disconnected');
  const localB = statusBadge(localStatus);

  const toggleConsent = () => {
    const next = !consentSaved;
    setConsentSaved(next);
    try {
      localStorage.setItem('grok_personal_e2_ack', next ? 'true' : 'false');
    } catch {
      // ignore
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">חיבור והגדרות (C1 / ST1)</h1>
          <p className="page-subtitle">
            בדיקת חיבור לשרת המקומי ולחשבונות Alpaca. מפתחות ה-API מנוהלים בקובץ <code className="num">.env</code> בשרת בלבד.
          </p>
        </div>

        <button type="button" className="btn-primary" onClick={onRefreshAccount}>
          <RefreshCw size={14} />
          <span>בדוק חיבור וסנכרן</span>
        </button>
      </div>

      {/* Connection Status (C1) */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Server size={18} />
            <span>סטטוס חיבור וזרמי זמן אמת</span>
          </h2>
          {upstreamStatus?.configured ? (
            <span className="badge badge-buy">
              <CheckCircle2 size={13} />
              <span>מפתחות .env מוגדרים</span>
            </span>
          ) : (
            <span className="badge badge-sell">מפתחות חסרים ב-.env</span>
          )}
        </div>

        <div className="card-body">
          <div className="detail-grid" style={{ background: '#fff', padding: 0, borderTop: 'none' }}>
            <div>
              <div className="kpi-label">מצב חשבון</div>
              <div style={{ fontWeight: 600 }}>
                {upstreamStatus?.mode === 'live' ? 'אמיתי (Live)' : 'דמו (Paper)'}
              </div>
            </div>
            <div>
              <div className="kpi-label">מזהה חשבון Alpaca</div>
              <div className="num" style={{ fontWeight: 500 }}>
                {account?.account_number || '—'}
              </div>
            </div>
            <div>
              <div className="kpi-label">פיד נתוני מניות</div>
              <div className="num" style={{ fontWeight: 500 }}>
                {(upstreamStatus?.stockFeed || 'iex').toUpperCase()}
              </div>
            </div>
            <div>
              <div className="kpi-label">זרם נתוני שוק</div>
              <div>
                <span className={`badge ${marketB.cls}`}>{marketB.text}</span>
              </div>
            </div>
            <div>
              <div className="kpi-label">זרם עסקאות (trade_updates)</div>
              <div>
                <span className={`badge ${tradeB.cls}`}>{tradeB.text}</span>
              </div>
            </div>
            <div>
              <div className="kpi-label">שרת מקומי (WS)</div>
              <div>
                <span className={`badge ${localB.cls}`}>{localB.text}</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Personal Configuration Summary (E2, K1) */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <ShieldCheck size={18} />
            <span>הגדרות גרסה אישית</span>
          </h2>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '12px 14px',
              background: 'var(--cream)',
              borderRadius: 10,
              border: '1px solid var(--cream-border)',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>אבטחת מפתחות מקומית (תחליף למסך K1)</div>
              <div className="text-muted" style={{ fontSize: '0.8125rem' }}>
                אין מפתחות מוצפנים בדפדפן — המפתחות נקראים רק בשרת Node המקומי מתוך קובץ <code className="num">.env</code>.
              </div>
            </div>
            <span className="badge badge-neutral">K1 לא פעיל בגרסה אישית</span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '12px 14px',
              background: 'var(--cream)',
              borderRadius: 10,
              border: '1px solid var(--cream-border)',
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div style={{ fontWeight: 600 }}>הצהרת שימוש אישי (E2)</div>
              <div className="text-muted" style={{ fontSize: '0.8125rem' }}>
                המערכת משמשת למעקב חזותי בלבד ואינה ייעוץ השקעות או מנוע ביצוע עסקאות.
              </div>
            </div>
            <button
              type="button"
              className={consentSaved ? 'btn-secondary' : 'btn-primary'}
              onClick={toggleConsent}
            >
              {consentSaved ? 'אושר (נשמר מקומית)' : 'אשר הצהרה'}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
});
