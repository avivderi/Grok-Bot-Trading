import { memo, useState } from 'react';
import { CheckCircle2, Lock, ShieldAlert, ToggleRight } from 'lucide-react';
import type { TradingMode } from '../../../shared/types';

interface ModeScreenProps {
  mode: TradingMode;
  onGoToSettings: () => void;
}

export const ModeScreen = memo(function ModeScreen({
  mode,
  onGoToSettings,
}: ModeScreenProps) {
  const [ackRisk, setAckRisk] = useState<boolean>(() => {
    try {
      return localStorage.getItem('grok_live_ack') === 'true';
    } catch {
      return false;
    }
  });

  const handleAckToggle = (checked: boolean) => {
    setAckRisk(checked);
    try {
      localStorage.setItem('grok_live_ack', checked ? 'true' : 'false');
    } catch {
      // ignore
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">מצב מסחר: דמו (Paper) ואמיתי (Live)</h1>
          <p className="page-subtitle">
            ניהול מצב החשבון המחובר והכנה בטוחה למעבר למסחר אמיתי בעתיד (מסכי L1–L3 בגרסה אישית).
          </p>
        </div>
      </div>

      {/* Active Mode Banner */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <ToggleRight size={18} />
            <span>המצב הפעיל כרגע בשרת</span>
          </h2>
          <span className={`mode-pill ${mode}`}>
            {mode === 'paper' ? 'דמו (Paper)' : 'מצב אמיתי (Live)'}
          </span>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {mode === 'paper' ? (
            <p style={{ margin: 0 }}>
              הדשבורד מחובר כעת לחשבון <strong>דמו (Paper Trading)</strong> ב-Alpaca. הכסף אינו
              אמיתי, וזהו מצב הבדיקה המומלץ לאימות האסטרטגיה של Grok Bot לפני מעבר לחשבון אמיתי.
            </p>
          ) : (
            <div className="banner info">
              <span>
                הדשבורד מחובר לחשבון <strong>אמיתי (Live Trading)</strong>. כל עסקה שמוצגת היא
                בכסף אמיתי.
              </span>
            </div>
          )}

          <div
            className="card-cream"
            style={{
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              fontSize: '0.875rem',
            }}
          >
            <div style={{ fontWeight: 600, color: 'var(--green-primary)' }}>
              כיצד עוברים בין דמו ללייב בגרסה האישית?
            </div>
            <div>
              מפתחות ה-API נשמרים אך ורק בקובץ ההגדרות המקומי בשרת שלך (<code className="num">.env</code>) ולא בדפדפן.
              כדי להחליף מצב, עדכן את <code className="num">APCA_API_BASE_URL</code> ואת המפתחות המתאימים:
            </div>
            <div className="num" style={{ background: '#fff', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--cream-border)', fontSize: '0.8125rem' }}>
              Paper: APCA_API_BASE_URL=https://paper-api.alpaca.markets
              <br />
              Live: &nbsp;APCA_API_BASE_URL=https://api.alpaca.markets
            </div>
          </div>
        </div>
      </section>

      {/* Personal Live Readiness Checklist (L1-L3) */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            {ackRisk ? <CheckCircle2 size={18} color="#15715f" /> : <Lock size={18} />}
            <span>הכנה למעבר ללייב (הצהרת סיכון קצרה)</span>
          </h2>
        </div>

        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
            <ShieldAlert size={20} color="#b3402f" style={{ flexShrink: 0, marginTop: 2 }} />
            <div>
              <strong>אחריות מלאה וקריאה בלבד:</strong> הדשבורד מציג נתונים בלבד ואינו מבצע,
              מאשר או עוצר פקודות. את האסטרטגיה, המגבלות ומפתחות ה-Live שמקבל סוכן Grok אתה
              מגדיר באחריותך הבלעדית.
            </div>
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '12px 14px',
              borderRadius: 10,
              background: ackRisk ? 'var(--green-bg)' : 'var(--cream)',
              border: '1px solid var(--cream-border)',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={ackRisk}
              onChange={(e) => handleAckToggle(e.target.checked)}
              style={{ width: 17, height: 17, accentColor: '#0a332c' }}
            />
            <span>
              אני מאשר כי בדקתי את פעילות הסוכן בדמו ומבין שמסחר במצב אמיתי כרוך בסיכון להפסד כספי.
            </span>
          </label>

          <div>
            <button type="button" className="btn-secondary" onClick={onGoToSettings}>
              בדיקת סטטוס החיבור הנוכחי בשרת
            </button>
          </div>
        </div>
      </section>
    </div>
  );
});
