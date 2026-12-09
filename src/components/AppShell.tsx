import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Building2,
  CreditCard,
  Download,
  Globe,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Receipt,
  RefreshCw,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Truck,
  Users,
  UserCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { removeQueuedOp } from '../lib/offlineDb';

interface NotificationItem {
  id: string;
  type: string;
  title: string;
  message: string;
  severity: string;
  is_read: number;
  created_at: string;
}

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    businesses,
    activeBusiness,
    branches,
    activeBranchId,
    isOnline,
    queuedOps,
    isSyncing,
    setActiveBusinessId,
    setActiveBranchId,
    syncOfflineQueue,
    refreshQueue,
    logout,
  } = useAuth();
  const { t, language, availableLanguages, setLanguage, formatDate } = useI18n();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [syncDrawerOpen, setSyncDrawerOpen] = useState(false);
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const role = activeBusiness?.member_role || 'owner';

  const loadNotifications = async () => {
    if (!activeBusiness) return;
    try {
      const res = await apiFetch<{ notifications: NotificationItem[] }>(
        `/api/businesses/${activeBusiness.id}/notifications`
      );
      setNotifications(res.notifications);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [activeBusiness?.id, location.pathname]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markAllRead = async () => {
    if (!activeBusiness) return;
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/notifications/read-all`, { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch {
      // ignore
    }
  };

  const navItems = [
    { to: '/', label: t('nav.dashboard'), icon: LayoutDashboard, roles: ['owner', 'manager', 'cashier', 'inventory_manager', 'accountant'] },
    { to: '/pos', label: t('nav.pos'), icon: ShoppingCart, roles: ['owner', 'manager', 'cashier'] },
    { to: '/inventory', label: t('nav.inventory'), icon: Package, roles: ['owner', 'manager', 'inventory_manager', 'cashier'] },
    { to: '/sales', label: t('nav.sales'), icon: Receipt, roles: ['owner', 'manager', 'cashier', 'accountant'] },
    { to: '/customers', label: t('nav.customers'), icon: UserCheck, roles: ['owner', 'manager', 'cashier', 'accountant'] },
    { to: '/suppliers', label: t('nav.suppliers'), icon: Truck, roles: ['owner', 'manager', 'inventory_manager', 'accountant'] },
    { to: '/expenses', label: t('nav.expenses'), icon: CreditCard, roles: ['owner', 'manager', 'accountant'] },
    { to: '/reports', label: t('nav.reports'), icon: BarChart3, roles: ['owner', 'manager', 'accountant'] },
    { to: '/team', label: t('nav.team'), icon: Users, roles: ['owner', 'manager'] },
    { to: '/settings', label: t('nav.settings'), icon: Settings, roles: ['owner', 'manager', 'cashier', 'inventory_manager', 'accountant'] },
    { to: '/help', label: t('nav.help'), icon: HelpCircle, roles: ['owner', 'manager', 'cashier', 'inventory_manager', 'accountant'] },
  ].filter((item) => item.roles.includes(role));

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Navy Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 lg:start-0 bg-[#0F1E3D] text-slate-100 border-e border-slate-800/80 z-30">
        <div className="flex h-16 items-center justify-between px-5 border-b border-white/10">
          <button
            onClick={() => navigate('/')}
            className="flex items-center gap-2.5 text-start whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="DukaFlow" className="h-8 w-8 rounded-lg" />
            <div>
              <div className="font-display text-base font-bold tracking-tight text-white">DukaFlow</div>
              <div className="text-[11px] text-cyan-300/90 leading-none">{t('app.tagline')}</div>
            </div>
          </button>
        </div>

        {/* Business & Branch Selector */}
        {activeBusiness && (
          <div className="p-3.5 border-b border-white/10 space-y-2">
            <label className="block text-[11px] font-medium text-slate-400">
              {t('biz.switchBusiness')}
            </label>
            <div className="relative">
              <Building2 className="pointer-events-none absolute start-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-cyan-300" />
              <select
                value={activeBusiness.id}
                onChange={(e) => {
                  if (e.target.value === '__new__') {
                    navigate('/onboarding');
                  } else {
                    setActiveBusinessId(e.target.value);
                  }
                }}
                className="w-full rounded-lg border border-white/15 bg-white/10 py-2 ps-8 pe-3 text-xs font-semibold text-white focus:border-cyan-400 focus:outline-none"
              >
                {businesses.map((b) => (
                  <option key={b.id} value={b.id} className="text-slate-900">
                    {b.name} ({b.currency})
                  </option>
                ))}
                <option value="__new__" className="text-blue-700 font-semibold">
                  + {t('biz.newBusiness')}
                </option>
              </select>
            </div>

            {branches.length > 0 && (
              <select
                value={activeBranchId}
                onChange={(e) => setActiveBranchId(e.target.value)}
                aria-label="Branch"
                className="w-full rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
              >
                {branches.map((br) => (
                  <option key={br.id} value={br.id} className="text-slate-900">
                    {br.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 space-y-1.5">
          <NavLink
            to="/platform-admin"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{t('nav.admin')}</span>
          </NavLink>
          <button
            onClick={logout}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-red-500/20 hover:text-red-200"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>{t('nav.logout')}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col lg:ps-64 min-w-0">
        {/* Top Header */}
        <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs lg:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <div className="truncate font-display text-sm font-bold text-slate-900">
                {activeBusiness?.name || 'DukaFlow'}
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-slate-500">
                <span className="capitalize">{role.replace('_', ' ')}</span>
                <span aria-hidden="true">·</span>
                <span>{activeBusiness?.currency || 'KES'}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Connection & Offline Sync Button */}
            <button
              onClick={() => setSyncDrawerOpen(true)}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${
                isOnline
                  ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5 text-emerald-600" /> : <WifiOff className="h-3.5 w-3.5 text-amber-600" />}
              <span className="hidden sm:inline">{isOnline ? t('common.online') : t('common.offline')}</span>
              {queuedOps.length > 0 && (
                <span className="font-mono font-semibold text-blue-700 tabular-nums">
                  ({queuedOps.length})
                </span>
              )}
            </button>

            {/* Language Selector */}
            <div className="relative flex items-center">
              <Globe className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-slate-500" />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label="Language"
                className="h-9 max-w-[130px] rounded-lg border border-slate-200 bg-white ps-7 pe-2 text-xs font-medium text-slate-700 hover:bg-slate-50 focus:border-blue-600 focus:outline-none"
              >
                {availableLanguages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName}
                  </option>
                ))}
              </select>
            </div>

            {/* PWA Install Button */}
            {!isInstalled && (isInstallable || isIOS) && (
              <button
                onClick={() => (isInstallable ? install() : setShowIOSModal(true))}
                className="hidden md:flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                {t('common.installApp')}
              </button>
            )}

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen((v) => !v)}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -end-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute end-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white shadow-xl z-40">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
                    <span className="text-xs font-bold text-slate-900">Notifications</span>
                    {unreadCount > 0 && (
                      <button onClick={markAllRead} className="text-xs font-medium text-blue-700 hover:underline">
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">{t('common.noData')}</div>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <div key={n.id} className={`p-3 text-xs ${n.is_read ? 'bg-white' : 'bg-blue-50/50'}`}>
                          <div className="font-semibold text-slate-900">{n.title}</div>
                          <div className="mt-0.5 text-slate-600">{n.message}</div>
                          <div className="mt-1 text-[11px] text-slate-400">{formatDate(n.created_at)}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Badge */}
            <button
              onClick={() => navigate('/settings')}
              className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-700 text-[10px] font-bold text-white">
                {user?.fullName?.charAt(0).toUpperCase() || 'U'}
              </span>
              <span className="max-w-[100px] truncate">{user?.fullName}</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 pb-20 lg:p-6 lg:pb-8">{children}</main>
      </div>

      {/* Mobile Bottom Thumb Bar (4 key actions, <= 15% height) */}
      <nav className="no-print fixed bottom-0 inset-x-0 z-30 grid grid-cols-4 border-t border-slate-200 bg-white/95 backdrop-blur-md lg:hidden">
        {[
          { to: '/', label: t('nav.dashboard'), icon: LayoutDashboard },
          { to: '/pos', label: 'POS', icon: ShoppingCart },
          { to: '/inventory', label: t('nav.inventory'), icon: Package },
          { to: '/customers', label: t('nav.customers'), icon: UserCheck },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center py-2 text-[11px] font-medium ${
                  isActive ? 'text-blue-700' : 'text-slate-500'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span className="mt-0.5 max-w-[76px] truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      {/* Mobile Full Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative flex w-72 max-w-[85vw] flex-col bg-[#0F1E3D] text-white">
            <div className="flex h-14 items-center justify-between border-b border-white/10 px-4">
              <span className="font-display text-base font-bold">DukaFlow</span>
              <button onClick={() => setMobileMenuOpen(false)} className="rounded-lg p-1.5 text-slate-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === '/'}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                        isActive ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-white/10'
                      }`
                    }
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
            <div className="border-t border-white/10 p-3">
              <button
                onClick={logout}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium text-red-200 hover:bg-red-500/20"
              >
                <LogOut className="h-4 w-4" />
                <span>{t('nav.logout')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Offline Sync Queue Drawer */}
      {syncDrawerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h3 className="text-base font-semibold text-slate-900">Offline Synchronization</h3>
              <button onClick={() => setSyncDrawerOpen(false)} className="rounded-lg p-1 text-slate-500">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <span>Connection Status</span>
                <span className={`font-semibold ${isOnline ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {isOnline ? t('common.online') : t('common.offline')}
                </span>
              </div>

              {queuedOps.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-4">All transactions are synchronized.</p>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto">
                  {queuedOps.map((op) => (
                    <div key={op.id} className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-900">{op.summary}</span>
                        <span
                          className={`font-semibold uppercase ${
                            op.status === 'conflict' || op.status === 'error' ? 'text-red-700' : 'text-amber-700'
                          }`}
                        >
                          {op.status}
                        </span>
                      </div>
                      {op.errorMessage && <p className="text-red-600">{op.errorMessage}</p>}
                      <div className="flex justify-end pt-1">
                        <button
                          onClick={async () => {
                            await removeQueuedOp(op.id);
                            await refreshQueue();
                          }}
                          className="text-red-600 hover:underline"
                        >
                          Discard
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  onClick={syncOfflineQueue}
                  disabled={!isOnline || isSyncing || queuedOps.length === 0}
                  className="flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing ? t('common.syncing') : 'Sync Now'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* iOS Install Guide */}
      {showIOSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Install DukaFlow on iOS</h3>
            <p className="mt-2 text-sm text-slate-600">
              1. Tap the <strong>Share</strong> icon in Safari.<br />
              2. Scroll down and select <strong>Add to Home Screen</strong>.
            </p>
            <button
              onClick={() => setShowIOSModal(false)}
              className="mt-4 w-full rounded-lg bg-slate-900 py-2 text-sm font-semibold text-white"
            >
              {t('common.close')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
