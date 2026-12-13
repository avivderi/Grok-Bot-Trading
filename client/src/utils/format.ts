export function formatPrice(price: number | string | null | undefined): string {
  if (price === null || price === undefined || price === '') return '—';
  const num = typeof price === 'number' ? price : Number(price);
  if (!Number.isFinite(num)) return '—';

  const abs = Math.abs(num);
  let decimals = 2;
  if (abs > 0 && abs < 0.01) decimals = 6;
  else if (abs > 0 && abs < 1) decimals = 4;

  return num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatCurrency(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return '—';
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return '—';
  const sign = num < 0 ? '-' : '';
  return `${sign}$${Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSignedCurrency(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return '—';
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return '—';
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  return `${sign}$${Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatSize(size: number | string | null | undefined): string {
  if (size === null || size === undefined || size === '') return '—';
  const num = typeof size === 'number' ? size : Number(size);
  if (!Number.isFinite(num)) return '—';
  if (Number.isInteger(num)) {
    return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
  }
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

export function formatSignedPct(pct: number | null | undefined): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '—';
  const sign = pct > 0 ? '+' : '';
  return `${sign}${pct.toFixed(2)}%`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('he-IL', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateTimeIL(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = d.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Jerusalem',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} ${timePart}`;
}

export function formatDateTimeET(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const datePart = d.toLocaleDateString('en-GB', {
    timeZone: 'America/New_York',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-GB', {
    timeZone: 'America/New_York',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  return `${datePart} ${timePart} (ET)`;
}

export function formatRelativeSeconds(
  updatedAtMs: number | null | undefined,
  nowMs: number,
): string {
  if (!updatedAtMs) return 'טרם עודכן';
  const diffSec = Math.max(0, Math.floor((nowMs - updatedAtMs) / 1000));
  if (diffSec === 0) return 'עודכן הרגע';
  if (diffSec === 1) return 'עודכן לפני שנייה';
  if (diffSec < 60) return `עודכן לפני ${diffSec} שניות`;
  const mins = Math.floor(diffSec / 60);
  return mins === 1 ? 'עודכן לפני דקה' : `עודכן לפני ${mins} דקות`;
}

export interface OrderStatusMeta {
  label: string;
  meaning: string;
  tone: 'success' | 'pending' | 'warning' | 'danger' | 'neutral';
}

export function translateOrderStatus(status: string): OrderStatusMeta {
  switch (status) {
    case 'new':
    case 'accepted':
      return {
        label: 'התקבלה',
        meaning: 'הפקודה נקלטה וממתינה',
        tone: 'pending',
      };
    case 'pending_new':
      return {
        label: 'ממתינה לשליחה',
        meaning: 'עוד לא נשלחה לשוק',
        tone: 'pending',
      };
    case 'partially_filled':
      return {
        label: 'בוצעה חלקית',
        meaning: 'חלק מהכמות בוצע',
        tone: 'warning',
      };
    case 'filled':
      return {
        label: 'בוצעה',
        meaning: 'הפקודה הושלמה',
        tone: 'success',
      };
    case 'pending_cancel':
      return {
        label: 'בביטול',
        meaning: 'בקשת ביטול נשלחה',
        tone: 'warning',
      };
    case 'canceled':
      return {
        label: 'בוטלה',
        meaning: 'לא בוצעה',
        tone: 'neutral',
      };
    case 'expired':
      return {
        label: 'פגה',
        meaning: 'תוקף הפקודה הסתיים',
        tone: 'neutral',
      };
    case 'rejected':
      return {
        label: 'נדחתה',
        meaning: 'הפקודה לא התקבלה',
        tone: 'danger',
      };
    case 'replaced':
      return {
        label: 'הוחלפה',
        meaning: 'הפקודה עודכנה והוחלפה',
        tone: 'neutral',
      };
    default:
      return {
        label: status,
        meaning: 'סטטוס פקודה ב-Alpaca',
        tone: 'neutral',
      };
  }
}

export function translateOrderType(type: string | undefined): string {
  switch ((type || '').toLowerCase()) {
    case 'market':
      return 'שוק';
    case 'limit':
      return 'לימיט';
    case 'stop':
      return 'סטופ';
    case 'stop_limit':
      return 'סטופ לימיט';
    case 'trailing_stop':
      return 'טריילינג סטופ';
    default:
      return type || '—';
  }
}

export function translateTimeInForce(tif: string | undefined): string {
  switch ((tif || '').toLowerCase()) {
    case 'day':
      return 'יומי';
    case 'gtc':
      return 'עד ביטול';
    case 'ioc':
      return 'IOC';
    case 'fok':
      return 'FOK';
    case 'opg':
      return 'פתיחה';
    case 'cls':
      return 'נעילה';
    default:
      return tif ? tif.toUpperCase() : '—';
  }
}

export function translateSide(side: string | undefined): string {
  switch ((side || '').toLowerCase()) {
    case 'buy':
      return 'קנייה';
    case 'sell':
      return 'מכירה';
    case 'long':
      return 'לונג';
    case 'short':
      return 'שורט';
    default:
      return side || '—';
  }
}

export function symbolsMatch(a: string, b: string): boolean {
  return a.replace('/', '').toUpperCase() === b.replace('/', '').toUpperCase();
}
