# Grok Bot Trading — דשבורד אישי (קריאה בלבד)

דשבורד אישי בזמן אמת למעקב אחר פעילות בוט המסחר **Grok** בחשבון ה-**Alpaca** שלך.
המערכת היא **Read-Only לחלוטין** — אין אפשרות לשלוח, לערוך או לבטל פקודות דרך הדשבורד.

## הפעלה מהירה

1. העתק את קובץ ההגדרות ומלא את מפתחות ה-API שלך:
   ```bash
   cp .env.example .env
   ```
2. התקן תלויות ובנה:
   ```bash
   npm run install:all
   npm run build
   ```
3. הפעל במצב פיתוח (שרת + לקוח):
   ```bash
   npm run dev
   ```
4. פתח בדפדפן: `http://localhost:5173`

## משתני סביבה (`.env`)

- `APCA_API_KEY_ID` / `APCA_API_SECRET_KEY` — מפתחות Alpaca (נשמרים בשרת בלבד, לעולם לא נשלחים לדפדפן).
- `APCA_API_BASE_URL` — כתובת ה-API (`https://paper-api.alpaca.markets` לדמו, `https://api.alpaca.markets` ללייב).
- `ALLOW_LIVE_VIEW` — חייב להיות `true` כדי לאפשר לשרת לעלות מול חשבון Live.
- `MAX_ORDER_HISTORY` — מקסימום פקודות היסטוריות לטעינה (ברירת מחדל: `2000`).
- `GROK_ORDER_PREFIX` — קידומת אופציונלית לזיהוי פקודות Grok לפי `client_order_id` (ריק = כל הפקודות משויכות ל-Grok).

## מודל האבטחה

- **Loopback בלבד**: השרת מאזין אך ורק על `127.0.0.1` ואינו נגיש מהרשת המקומית.
- **Read-Only מוחלט**: אין שום קריאת `POST/PUT/PATCH/DELETE` מול Alpaca (נבדק אוטומטית ע"י `npm run check:readonly`).
- **WebSocket מוגן**: בדיקת `Origin` ב-`verifyClient`, הגבלת גודל הודעה ל-4KB ואימות סכמה קשיח.
- **CSP + Rate Limit**: הגדרת `helmet` והגבלת קצב של 60 בקשות לדקה על `/api/*`.

## קיבוץ עסקאות (Bracket מול Crypto)

- **מניות (Bracket / OCO / OTO)**: השרת טוען פקודות עם `nested=true` ומקשר אוטומטית בין פקודת הכניסה לרגלי ה-Take Profit וה-Stop Loss.
- **קריפטו**: מאחר ש-Alpaca אינה תומכת ב-Bracket בקריפטו, השרת משייך פקודות יציאה פתוחות (`limit` / `stop`) על אותו סימול כרגלי יעד וסטופ של הפוזיציה הפתוחה.

## סקריפטים שימושיים

- `npm run build` — בניית שרת ולקוח
- `npm test` — הרצת בדיקות היחידה (`vitest`)
- `npm run check:readonly` — וידוא שאין קריאות כתיבה ל-Alpaca
- `npm run typecheck` — בדיקת טיפוסים מלאה
