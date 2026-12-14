import { Suspense, lazy, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Bot,
  Briefcase,
  CandlestickChart,
  History,
  LayoutDashboard,
  LifeBuoy,
  RefreshCw,
  Settings,
  ToggleRight,
  Wifi,
  X,
} from 'lucide-react';
import { ChartWorkspace } from './components/ChartWorkspace';

const HelpScreen = lazy(() => import('./components/HelpScreen').then((m) => ({ default: m.HelpScreen })));
const ModeScreen = lazy(() => import('./components/ModeScreen').then((m) => ({ default: m.ModeScreen })));
const OrdersScreen = lazy(() => import('./components/OrdersScreen').then((m) => ({ default: m.OrdersScreen })));
const OverviewScreen = lazy(() => import('./components/OverviewScreen').then((m) => ({ default: m.OverviewScreen })));
const PositionsPanel = lazy(() => import('./components/PositionsPanel').then((m) => ({ default: m.PositionsPanel })));
const SettingsScreen = lazy(() => import('./components/SettingsScreen').then((m) => ({ default: m.SettingsScreen })));
import { useMarketSocket } from './hooks/useMarketSocket';
import {
  formatPrice,
  formatRelativeSeconds,
  formatTime,
  translateSide,
} from './utils/format';

type ScreenId =
  | 'chart'
  | 'overview'
  | 'positions'
  | 'orders'
  | 'mode'
  | 'settings'
  | 'help';

export default function App() {
  const {
    localStatus,
    symbol,
    timeframe,
    market,
    tape,
    account,
    positions,
    orders,
    allOrders,
    tradeGroups,
    clock,
    upstreamStatus,
    warning,
    errorMessage,
    lastTradeNotice,
    hasCandles,
    candles,
    lastUpdatedMs,
    subscribeChartListener,
    switchSymbol,
    switchTimeframe,
    refreshAccount,
    clearError,
  } = useMarketSocket();

  const [activeScreen, setActiveScreen] = useState<ScreenId>('chart');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const mode = upstreamStatus?.mode ?? 'paper';
  const marketStatus = upstreamStatus?.marketStream ?? 'disconnected';
  const tradeStatus = upstreamStatus?.tradeStream ?? 'disconnected';
  const streamError =
    upstreamStatus?.marketError || upstreamStatus?.tradeError || null;

  const openSymbolOnChart = (targetSymbol: string) => {
    switchSymbol(targetSymbol);
    setActiveScreen('chart');
  };

  const navItems: {
    id: ScreenId;
    label: string;
    icon: typeof CandlestickChart;
    badge?: number;
  }[] = [
    { id: 'chart', label: 'גרף ועסקאות Grok', icon: CandlestickChart },
    { id: 'overview', label: 'סקירה', icon: LayoutDashboard },
    {
      id: 'positions',
      label: 'פוזיציות והוראות',
      icon: Briefcase,
      badge: positions.length > 0 ? positions.length : undefined,
    },
    {
      id: 'orders',
      label: 'פקודות ועסקאות',
      icon: History,
      badge: allOrders.length > 0 ? allOrders.length : undefined,
    },
    { id: 'mode', label: 'דמו ולייב', icon: ToggleRight },
    { id: 'settings', label: 'חיבור והגדרות', icon: Settings },
    { id: 'help', label: 'עזרה וחירום', icon: LifeBuoy },
  ];

  return (
    <div className="app-layout">
      {/* Live Mode Top Strip (only rendered when Live mode is active per spec) */}
      {mode === 'live' && (
        <div className="live-mode-strip">
          <span className="live-pill-dot" />
          <span>מצב אמיתי (Live) — מוצג חשבון מסחר בכסף אמיתי</span>
        </div>
      )}

      {/* Island Deep Green Top Header (#0a332c) */}
      <header className="top-header">
        <div className="header-brand">
          <div className="brand-mark" aria-hidden="true">
            <Bot size={20} />
          </div>
          <div className="brand-texts">
            <span className="brand-name">Grok Bot · דשבורד מסחר אישי</span>
            <span className="brand-sub">מעקב חי על גרף המחיר וחשבון Alpaca</span>
          </div>

          <button
            type="button"
            className={`mode-pill ${mode}`}
            onClick={() => setActiveScreen('mode')}
            title="הגדרות מצב דמו / אמיתי"
          >
            <span>{mode === 'paper' ? 'דמו (Paper)' : 'מצב אמיתי (Live)'}</span>
          </button>
        </div>

        <div className="header-actions">
          {clock && (
            <span className="header-status-chip">
              <span className={`status-dot ${clock.is_open ? 'connected' : 'connecting'}`} />
              <span>{clock.is_open ? 'שוק מניות פתוח' : 'שוק מניות סגור'}</span>
            </span>
          )}

          <span className="header-status-chip" title="עדכון נתונים אחרון מהשרת">
            <span className={`status-dot ${localStatus}`} />
            <span>{formatRelativeSeconds(lastUpdatedMs, nowMs)}</span>
          </span>

          <button
            type="button"
            className="btn-primary"
            onClick={refreshAccount}
            title="רענן יתרות, פוזיציות ופקודות"
          >
            <RefreshCw size={14} />
            <span>סנכרון</span>
          </button>
        </div>
      </header>

      <div className="workspace-body">
        {/* Right-hand RTL Sidebar */}
        <aside className="sidebar" aria-label="תפריט ניווט ראשי">
          <div>
            <div className="nav-section-label">מסכי הדשבורד</div>
            <nav className="nav-list">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeScreen === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`nav-item ${isActive ? 'active' : ''}`}
                    onClick={() => setActiveScreen(item.id)}
                  >
                    <span className="nav-item-main">
                      <Icon size={17} className="nav-icon" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== undefined && (
                      <span className="nav-badge num">{item.badge}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="sidebar-footer">
            <div className="sidebar-status-box">
              <div style={{ fontWeight: 600, color: 'var(--green-primary)' }}>
                סטטוס חיבור חי
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>זרם שוק:</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span className={`status-dot ${marketStatus}`} />
                  <span>{marketStatus === 'connected' ? 'מחובר' : 'ממתין'}</span>
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>זרם חשבון:</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <span className={`status-dot ${tradeStatus}`} />
                  <span>{tradeStatus === 'connected' ? 'מחובר' : 'ממתין'}</span>
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>שרת מקומי:</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Wifi size={11} />
                  <span>{localStatus === 'connected' ? 'פעיל' : 'מתחבר'}</span>
                </span>
              </div>
            </div>

            <div className="sidebar-disclaimer">
              מערכת תצוגה אישית לקריאה בלבד. אינה ייעוץ השקעות ואינה מבצעת עסקאות.
            </div>
          </div>
        </aside>

        {/* Main Workspace Canvas (#fcf9f7) */}
        <main className="main-content">
          {upstreamStatus && !upstreamStatus.configured && (
            <div className="banner warn">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <AlertTriangle size={17} />
                <span>
                  מפתחות ה-API של Alpaca טרם הוגדרו. הגדר את{' '}
                  <code className="num">APCA_API_KEY_ID</code> ו-
                  <code className="num">APCA_API_SECRET_KEY</code> בקובץ{' '}
                  <code className="num">.env</code> והפעל מחדש את השרת.
                </span>
              </div>
            </div>
          )}

          {warning && upstreamStatus?.configured !== false && (
            <div className="banner warn">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <AlertTriangle size={16} />
                <span>{warning}</span>
              </div>
            </div>
          )}

          {(errorMessage || streamError) && (
            <div className="banner error">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                <AlertTriangle size={16} />
                <span>{errorMessage || streamError}</span>
              </div>
              {errorMessage && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={clearError}
                  style={{ padding: '3px 7px' }}
                >
                  <X size={14} />
                </button>
              )}
            </div>
          )}

          {lastTradeNotice && (
            <div className="toast-trade">
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
                <BellRing size={16} color="#15715f" />
                <span>
                  עדכון חי מ-Grok (<span className="num">{lastTradeNotice.event}</span>):{' '}
                  <strong className="num">{lastTradeNotice.symbol}</strong>{' '}
                  {translateSide(lastTradeNotice.side)}{' '}
                  <span className="num">{lastTradeNotice.qty ?? ''}</span>{' '}
                  {lastTradeNotice.price ? (
                    <span className="num">@ ${formatPrice(lastTradeNotice.price)}</span>
                  ) : (
                    ''
                  )}{' '}
                  · <span className="num">{formatTime(lastTradeNotice.timestamp)}</span>
                </span>
              </div>
              <button
                type="button"
                className="link-action"
                onClick={() => openSymbolOnChart(lastTradeNotice.symbol)}
              >
                הצג בגרף
              </button>
            </div>
          )}

          {activeScreen === 'chart' && (
            <ChartWorkspace
              symbol={symbol}
              timeframe={timeframe}
              market={market}
              tape={tape}
              positions={positions}
              openOrders={orders}
              allOrders={allOrders}
              tradeGroups={tradeGroups}
              candles={candles}
              hasCandles={hasCandles}
              configured={upstreamStatus?.configured ?? false}
              onSelectSymbol={switchSymbol}
              onChangeTimeframe={switchTimeframe}
              subscribeChartListener={subscribeChartListener}
            />
          )}

          <Suspense fallback={<div className="card" style={{ padding: 24 }}>טוען מסך...</div>}>
          {activeScreen === 'overview' && (
            <OverviewScreen
              mode={mode}
              account={account}
              positions={positions}
              openOrders={orders}
              allOrders={allOrders}
              tradeGroups={tradeGroups}
              configured={upstreamStatus?.configured ?? false}
              onOpenSymbolChart={openSymbolOnChart}
              onNavigate={(target) => setActiveScreen(target)}
            />
          )}

          {activeScreen === 'positions' && (
            <PositionsPanel
              account={account}
              positions={positions}
              orders={orders}
              onSelectSymbol={openSymbolOnChart}
            />
          )}

          {activeScreen === 'orders' && (
            <OrdersScreen
              allOrders={allOrders}
              onSelectSymbol={openSymbolOnChart}
            />
          )}

          {activeScreen === 'mode' && (
            <ModeScreen
              mode={mode}
              onGoToSettings={() => setActiveScreen('settings')}
            />
          )}

          {activeScreen === 'settings' && (
            <SettingsScreen
              localStatus={localStatus}
              upstreamStatus={upstreamStatus}
              account={account}
              onRefreshAccount={refreshAccount}
            />
          )}

          {activeScreen === 'help' && <HelpScreen />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
