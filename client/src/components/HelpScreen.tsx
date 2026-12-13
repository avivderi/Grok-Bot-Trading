import { memo } from 'react';
import { AlertOctagon, BookOpen, ExternalLink, HelpCircle } from 'lucide-react';

const GLOSSARY: { alpaca: string; hebrew: string; desc: string }[] = [
  { alpaca: 'Equity', hebrew: 'הון', desc: 'שווי החשבון הכולל (מזומן + פוזיציות פתוחות)' },
  { alpaca: 'Cash', hebrew: 'מזומן', desc: 'יתרת מזומן פנויה שאינה מושקעת' },
  { alpaca: 'Buying power', hebrew: 'כוח קנייה', desc: 'סכום זמין לפתיחת פוזיציות חדשות' },
  { alpaca: 'Daily P/L', hebrew: 'רווח והפסד יומי', desc: 'שינוי ההון מהסגירה הקודמת' },
  { alpaca: 'Unrealized P/L', hebrew: 'רווח לא ממומש', desc: 'רווח או הפסד תיאורטי על פוזיציה פתוחה' },
  { alpaca: 'Avg entry price', hebrew: 'מחיר כניסה ממוצע', desc: 'המחיר הממוצע שבו נפתחה הפוזיציה' },
  { alpaca: 'Order / Fill', hebrew: 'פקודה / ביצוע', desc: 'הוראה שנשלחה לשוק מול עסקה שבוצעה בפועל' },
  { alpaca: 'Day / GTC', hebrew: 'יומי / עד ביטול', desc: 'תוקף הפקודה: עד סוף יום המסחר או עד ביטול ידני' },
];

export const HelpScreen = memo(function HelpScreen() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header">
        <div>
          <h1 className="page-title">עזרה וכרטיס חירום (H1)</h1>
          <p className="page-subtitle">
            הנחיות עצירה מיידית ישירות מול Alpaca, מילון מונחים בעברית ושאלות נפוצות.
          </p>
        </div>
      </div>

      {/* Emergency Card */}
      <section className="emergency-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <AlertOctagon size={22} color="#50e8a8" />
          <h3>כרטיס חירום — עצירה וסגירת פוזיציות מיידית</h3>
        </div>
        <p style={{ margin: 0, lineHeight: 1.65, color: 'rgba(255,255,255,0.92)' }}>
          דשבורד זה הוא <strong>לקריאה בלבד</strong> ואינו מאפשר ביטול פקודות או סגירת פוזיציות.
          כמו כן, עצירת סוכן דרך שיחה עם Grok אינה מנגנון בטיחות מיידי. במקרה חירום, פעל ישירות
          בחזית חשבון המסחר שלך ב-Alpaca:
        </p>
        <ol style={{ margin: 0, paddingRight: 20, lineHeight: 1.8, color: 'rgba(255,255,255,0.92)' }}>
          <li>היכנס לחשבון המסחר שלך ב-Alpaca ובחר במצב הנכון (Paper או Live).</li>
          <li>תחת <strong>Orders</strong> — לחץ <strong>Cancel All</strong> לביטול כל הפקודות הממתינות.</li>
          <li>תחת <strong>Positions</strong> — לחץ <strong>Liquidate All</strong> לסגירת כל הפוזיציות הפתוחות.</li>
          <li>כדי לנתק את Grok Bot לחלוטין — מחק או בטל את מפתח ה-API בלוח הבקרה של Alpaca.</li>
        </ol>
        <div>
          <a
            href="https://app.alpaca.markets"
            target="_blank"
            rel="noreferrer"
            className="btn-primary"
            style={{ textDecoration: 'none' }}
          >
            <ExternalLink size={15} />
            <span>פתיחת לוח הבקרה של Alpaca</span>
          </a>
        </div>
      </section>

      {/* Hebrew Glossary */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <BookOpen size={17} />
            <span>מילון מונחים בדשבורד</span>
          </h2>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>תווית בדשבורד</th>
                <th>מונח ב-Alpaca</th>
                <th>הסבר</th>
              </tr>
            </thead>
            <tbody>
              {GLOSSARY.map((row) => (
                <tr key={row.alpaca}>
                  <td>
                    <strong>{row.hebrew}</strong>
                  </td>
                  <td className="num text-muted">{row.alpaca}</td>
                  <td>{row.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* FAQ */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            <HelpCircle size={17} />
            <span>שאלות נפוצות</span>
          </h2>
        </div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <strong>למה לא רואים תנועה חיה במניות כמו AAPL או NVDA?</strong>
            <p className="text-muted" style={{ margin: '4px 0 0' }}>
              שוק המניות האמריקאי פתוח בימים ב׳–ו׳ בשעות המסחר של ניו יורק (16:30–23:00 שעון ישראל).
              מחוץ לשעות אלו מוצגים נתוני הסנאפשוט האחרונים. לבדיקת תנועה חיה 24/7 אפשר לבחור בסימולי קריפטו כמו <span className="num">BTC/USD</span>.
            </p>
          </div>
          <div>
            <strong>איך מופיעים חצי הקנייה והמכירה על הגרף?</strong>
            <p className="text-muted" style={{ margin: '4px 0 0' }}>
              כל פקודה שבוצעה (או בוצעה חלקית) על ידי Grok Bot בחשבון Alpaca מוצמדת אוטומטית לנר
              המתאים על הגרף: חץ ירוק כלפי מעלה לקנייה וחץ אדום כלפי מטה למכירה.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
});
