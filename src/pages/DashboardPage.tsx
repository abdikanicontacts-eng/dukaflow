import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Download, Package, RefreshCw, ShoppingCart, TrendingUp } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney } from '../lib/currency';
import { exportToCsv } from '../lib/exports';

interface OverviewResponse {
  metrics: {
    salesToday: number;
    salesTodayCount: number;
    salesWeek: number;
    salesMonth: number;
    grossSales: number;
    netRevenue: number;
    cogs: number;
    grossProfit: number;
    operatingExpenses: number;
    netProfit: number;
    cashCollected: number;
    creditSalesOutstanding: number;
    totalProducts: number;
    inventoryValue: number;
    lowStockCount: number;
    totalCustomers: number;
    customerDebt: number;
    supplierDebt: number;
    transactionCount: number;
  };
  charts: {
    dailyTrend: Array<{ day: string; revenue: number; gross_profit: number; transactions: number }>;
    dailyExpenses: Array<{ day: string; expenses: number }>;
    topProducts: Array<{ product_name: string; units_sold: number; revenue: number }>;
    paymentBreakdown: Array<{ method: string; total: number; count: number }>;
    categoryBreakdown: Array<{ category: string; revenue: number }>;
  };
  recentTransactions: Array<{
    id: string;
    receipt_number: string;
    total_amount: number;
    payment_method: string;
    payment_status: string;
    status: string;
    created_at: string;
    customer_name: string | null;
  }>;
}

const CHART_COLORS = ['#1D4ED8', '#0891B2', '#6D28D9', '#16A34A', '#D97706', '#0F1E3D'];

export const DashboardPage: React.FC = () => {
  const { activeBusiness, activeBranchId } = useAuth();
  const { t, formatDate } = useI18n();
  const navigate = useNavigate();

  const [data, setData] = useState<OverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const loadOverview = async () => {
    if (!activeBusiness) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (activeBranchId) qs.set('branchId', activeBranchId);
      if (startDate && endDate) {
        qs.set('startDate', startDate);
        qs.set('endDate', endDate);
      }
      const res = await apiFetch<OverviewResponse>(
        `/api/businesses/${activeBusiness.id}/analytics/overview?${qs.toString()}`
      );
      setData(res);
    } catch {
      // Keep existing state if offline
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOverview();
  }, [activeBusiness?.id, activeBranchId, startDate, endDate]);

  if (!activeBusiness) return null;
  const cur = activeBusiness.currency;
  const dec = activeBusiness.currency_decimals ?? 2;
  const m = data?.metrics;

  const mergedRevExp = (data?.charts.dailyTrend || []).map((d) => {
    const exp = data?.charts.dailyExpenses.find((e) => e.day === d.day)?.expenses || 0;
    return { day: d.day, revenue: d.revenue, expenses: exp, profit: d.gross_profit };
  });

  const kpis = [
    { label: t('dash.salesToday'), value: formatMoney(m?.salesToday ?? 0, cur, { decimals: dec }), sub: `${m?.salesTodayCount ?? 0} tx` },
    { label: t('dash.salesWeek'), value: formatMoney(m?.salesWeek ?? 0, cur, { decimals: dec }) },
    { label: t('dash.salesMonth'), value: formatMoney(m?.salesMonth ?? 0, cur, { decimals: dec }) },
    { label: t('dash.revenue'), value: formatMoney(m?.netRevenue ?? 0, cur, { decimals: dec }) },
    { label: t('dash.grossProfit'), value: formatMoney(m?.grossProfit ?? 0, cur, { decimals: dec }) },
    { label: t('dash.expenses'), value: formatMoney(m?.operatingExpenses ?? 0, cur, { decimals: dec }) },
    { label: t('dash.netProfit'), value: formatMoney(m?.netProfit ?? 0, cur, { decimals: dec }), accent: (m?.netProfit ?? 0) >= 0 ? 'text-emerald-700' : 'text-red-700' },
    { label: t('dash.inventoryValue'), value: formatMoney(m?.inventoryValue ?? 0, cur, { decimals: dec }), sub: `${m?.totalProducts ?? 0} SKUs` },
    { label: t('dash.lowStock'), value: String(m?.lowStockCount ?? 0), accent: (m?.lowStockCount ?? 0) > 0 ? 'text-amber-700' : 'text-slate-900' },
    { label: t('dash.customerDebt'), value: formatMoney(m?.customerDebt ?? 0, cur, { decimals: dec }), sub: `${m?.totalCustomers ?? 0} customers` },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header & Filters */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('dash.title')}</h1>
          <p className="text-xs text-slate-500">
            {activeBusiness.name} · {cur}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-label="Start Date"
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-label="End Date"
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700"
          />
          <button
            onClick={loadOverview}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {t('common.refresh')}
          </button>
          <button
            onClick={() => m && exportToCsv(`${activeBusiness.name}_summary`, [m as unknown as Record<string, unknown>])}
            disabled={!m}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            {t('common.exportCsv')}
          </button>
        </div>
      </div>

      {/* Helpful Onboarding State for Empty Store */}
      {!loading && m && m.totalProducts === 0 && m.transactionCount === 0 && (
        <div className="rounded-2xl border border-blue-200 bg-white p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">{t('dash.emptyTitle')}</h2>
            <p className="mt-1 text-sm text-slate-600">{t('dash.emptyDesc')}</p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              onClick={() => navigate('/inventory')}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
            >
              <Package className="h-4 w-4 text-blue-700" />
              {t('inv.addProduct')}
            </button>
            <button
              onClick={() => navigate('/pos')}
              className="flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <ShoppingCart className="h-4 w-4" />
              {t('nav.pos')}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* KPI Grid (Single-Elevation Cards, Tabular Numerals) */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {kpis.map((k, idx) => (
          <div key={idx} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500 truncate">{k.label}</div>
            <div className={`mt-1.5 font-mono text-lg font-bold tabular-nums ${k.accent || 'text-slate-900'}`}>
              {k.value}
            </div>
            {k.sub && <div className="mt-0.5 text-[11px] text-slate-400 tabular-nums">{k.sub}</div>}
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-blue-700" />
              {t('dash.revVsExp')}
            </h3>
            <span className="text-xs text-slate-400">Last 14 active days</span>
          </div>
          <div className="h-72">
            {mergedRevExp.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">{t('common.noData')}</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={mergedRevExp}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Area type="monotone" dataKey="revenue" name="Net Revenue" stroke="#1D4ED8" fill="#DBEAFE" strokeWidth={2} />
                  <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#DC2626" fill="#FEE2E2" strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-4">{t('dash.paymentBreakdown')}</h3>
          <div className="h-60">
            {!data?.charts.paymentBreakdown.length ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">{t('common.noData')}</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.charts.paymentBreakdown}
                    dataKey="total"
                    nameKey="method"
                    innerRadius={45}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {data.charts.paymentBreakdown.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
          <div className="mt-2 space-y-1.5">
            {(data?.charts.paymentBreakdown || []).map((p, i) => (
              <div key={p.method} className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 capitalize text-slate-600">
                  <span className="h-2.5 w-2.5 rounded-xs" style={{ background: CHART_COLORS[i % CHART_COLORS.length] }} />
                  {p.method.replace('_', ' ')}
                </span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatMoney(p.total, cur, { decimals: dec })}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top Products + Recent Transactions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-4">{t('dash.topProducts')}</h3>
          <div className="h-64">
            {!data?.charts.topProducts.length ? (
              <div className="flex h-full items-center justify-center text-xs text-slate-400">{t('common.noData')}</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.topProducts} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="product_name" width={105} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="revenue" fill="#0891B2" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-sm font-bold text-slate-900">{t('dash.recentTransactions')}</h3>
            <button onClick={() => navigate('/sales')} className="text-xs font-semibold text-blue-700 hover:underline">
              View All
            </button>
          </div>
          {!data?.recentTransactions.length ? (
            <div className="py-10 text-center text-xs text-slate-400">{t('common.noData')}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 text-start font-semibold">{t('pos.receiptNo')}</th>
                    <th className="py-2 text-start font-semibold">{t('pos.customer')}</th>
                    <th className="py-2 text-start font-semibold">{t('pos.paymentMethod')}</th>
                    <th className="py-2 text-end font-semibold">{t('pos.total')}</th>
                    <th className="py-2 text-end font-semibold">{t('common.date')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50">
                      <td className="py-2.5 font-mono font-semibold text-slate-900">{tx.receipt_number}</td>
                      <td className="py-2.5 text-slate-700">{tx.customer_name || t('pos.walkIn')}</td>
                      <td className="py-2.5 capitalize text-slate-600">{tx.payment_method.replace('_', ' ')}</td>
                      <td className="py-2.5 text-end font-mono font-semibold text-slate-900 tabular-nums">
                        {formatMoney(tx.total_amount, cur, { decimals: dec })}
                      </td>
                      <td className="py-2.5 text-end text-slate-500">{formatDate(tx.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
