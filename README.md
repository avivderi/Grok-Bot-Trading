# Alpaca Live Terminal — מסוף שוק ופוזיציות בזמן אמת

אפליקציית Full-Stack מקומית המתחברת ל-Alpaca Trading & Market Data APIs ומציגה בזמן אמת:
- גרף מחירים חלק בסגנון TradingView (`lightweight-charts` v5) המתעדכן מכל טיק (`series.update()`).
- מד תנודות ו"פיפס" חי (`Bid / Ask`, `Spread`, כיוון תנועה, ושינוי יומי).
- רשימת עסקאות אחרונות (`Live Tape`).
- פוזיציות פתוחות (`Positions`) ופקודות פתוחות (`Open Orders`) עם חישוב `Unrealized P&L` בזמן אמת ועדכוני מסחר חיים (`trade_updates`).

## הגדרת משתני סביבה (`.env`)

העתיקו את `.env.example` לקובץ `.env` בתיקיית השורש ומלאו את הפרטים:

```bash
cp .env.example .env
```

- `APCA_API_KEY_ID` — מפתח ה-API של Alpaca (לצורך בדיקה מומלץ מפתח **Paper Trading**).
- `APCA_API_SECRET_KEY` — המפתח הסודי של Alpaca (נשמר בשרת Node בלבד ולעולם אינו נשלח לדפדפן).
- `APCA_API_BASE_URL` — כתובת בסיס לחשבון:
  - `https://paper-api.alpaca.markets` עבור **Paper**
  - `https://api.alpaca.markets` עבור **Live**
- `ALPACA_STOCK_FEED` — `iex` (חינמי) או `sip` (לבעלי מנוי נתונים).
- `ALPACA_CRYPTO_LOC` — `us` (ברירת מחדל), `us-1` או `eu-1`.

## התקנה והרצה בטרמינל

```bash
# 1. התקנת חבילות (שורש, שרת ולקוח)
npm install
npm --prefix server install
npm --prefix client install

# 2. הרצת השרת והלקוח במקביל במצב פיתוח
npm run dev
```

- ממשק המשתמש: `http://localhost:5173`
- שרת ה-API וה-WebSocket המקומי: `http://localhost:4000` (`GET /api/health`, `WS /ws`)
