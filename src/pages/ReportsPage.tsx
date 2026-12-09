import React, { useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney } from '../lib/currency';
import { downloadFinancialReportPdf, exportToCsv, exportToExcel } from '../lib/exports';

interface ReportPayload {
  metrics: Record<string, number>;
  charts: {
    categoryBreakdown: Array<{ category: string; revenue: number }>;
    topProducts: Array<{ product_name: string; units_sold: number; revenue: number }>;
    paymentBreakdown: Array<{ method: string; total: number; count: number }>;
  };
  salesByEmployee: Array<{ employee_name: string; sales_count: number; total_sales: number }>;
  branchComparison: Array<{ id: string; name: string; total_sales: number; total_expenses: number }>;
}

export const ReportsPage: React.FC = () => {
  const { activeBusiness } = useAuth();
  const { t } = useI18n();

  const [data, setData] = useState<ReportPayload | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const cur = activeBusiness?.currency || 'KES';
  const dec = activeBusiness?.currency_decimals ?? 2;

  useEffect(() => {
    if (!activeBusiness) return;
    const qs = new URLSearchParams();
    if (startDate && endDate) {
      qs.set('startDate', startDate);
      qs.set('endDate', endDate);
    }
    apiFetch<ReportPayload>(`/api/businesses/${activeBusiness.id}/analytics/overview?${qs.toString()}`)
      .then(setData)
      .catch(() => {});
  }, [activeBusiness?.id, startDate, endDate]);

  if (!activeBusiness) return null;
  const m = data?.metrics || {};

  const pnlRows = [
    { line: 'Gross Sales Total', val: m.grossSales || 0, type: 'normal' },
    { line: 'Taxes Collected (Separately Accounted)', val: m.taxCollected || 0, type: 'muted' },
    { line: t('dash.revenue'), val: m.netRevenue || 0, type: 'bold' },
    { line: t('rep.cogs'), val: -(m.cogs || 0), type: 'negative' },
    { line: t('dash.grossProfit'), val: m.grossProfit || 0, type: 'bold' },
    { line: t('dash.expenses'), val: -(m.operatingExpenses || 0), type: 'negative' },
    { line: t('dash.netProfit'), val: m.netProfit || 0, type: 'highlight' },
  ];

  const cashFlowRows = [
    { line: t('rep.cashCollected'), val: m.cashCollected || 0 },
    { line: t('rep.creditIssued'), val: m.creditSalesOutstanding || 0 },
    { line: t('cust.outstandingDebt'), val: m.customerDebt || 0 },
    { line: t('sup.unpaidBalance'), val: m.supplierDebt || 0 },
    { line: t('rep.valuation'), val: m.inventoryValue || 0 },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('rep.title')}</h1>
          <p className="text-xs text-slate-500">
            Consistent accrual & cash-flow separation · Operating currency: {cur}
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs" />
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs" />
          <button
            onClick={() => downloadFinancialReportPdf(activeBusiness.name, cur, dec, m)}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white"
          >
            <Download className="h-3.5 w-3.5" />
            PDF
          </button>
          <button
            onClick={() =>
              exportToExcel(`${activeBusiness.name}_financials`, 'Profit & Loss', [
                ...pnlRows.map((r) => ({ StatementLine: r.line, Amount: r.val })),
                ...cashFlowRows.map((r) => ({ StatementLine: r.line, Amount: r.val })),
              ])
            }
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            onClick={() => exportToCsv(`${activeBusiness.name}_pnl`, pnlRows)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            CSV
          </button>
          <button
            onClick={() => window.print()}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Printer className="h-3.5 w-3.5" />
            {t('common.print')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* P&L Statement */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-display text-base font-bold text-slate-900 mb-4">{t('rep.pnl')}</h2>
          <div className="divide-y divide-slate-100 text-sm">
            {pnlRows.map((r) => (
              <div
                key={r.line}
                className={`flex items-center justify-between py-3 ${
                  r.type === 'highlight' ? 'bg-slate-50 px-3 rounded-lg font-bold text-slate-950' : ''
                }`}
              >
                <span className={r.type === 'muted' ? 'text-slate-500 text-xs' : r.type === 'bold' ? 'font-semibold' : ''}>
                  {r.line}
                </span>
                <span
                  className={`font-mono tabular-nums ${
                    r.type === 'negative'
                      ? 'text-red-700'
                      : r.type === 'highlight'
                      ? r.val >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                      : 'text-slate-900'
                  } ${r.type === 'bold' || r.type === 'highlight' ? 'font-bold' : ''}`}
                >
                  {formatMoney(r.val, cur, { decimals: dec })}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Cash Flow & Balance Sheet Snapshot */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-display text-base font-bold text-slate-900 mb-4">Cash Flow & Working Capital</h2>
          <div className="divide-y divide-slate-100 text-sm">
            {cashFlowRows.map((r) => (
              <div key={r.line} className="flex items-center justify-between py-3">
                <span className="text-slate-700">{r.line}</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {formatMoney(r.val, cur, { decimals: dec })}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-4 text-[11px] text-slate-500">
            Note: Credit sales are tracked separately in Customer Debt until cash repayment is received. Tax treatment reflects your configured jurisdiction rate ({activeBusiness.tax_rate}%).
          </p>
        </div>
      </div>

      {/* Sales by Employee & Branch Comparison */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-3">Sales by Employee</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 text-start">Employee</th>
                <th className="py-2 text-end">Sales Count</th>
                <th className="py-2 text-end">Total Sales</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.salesByEmployee || []).map((e, i) => (
                <tr key={i}>
                  <td className="py-2.5 font-medium text-slate-900">{e.employee_name || 'Staff'}</td>
                  <td className="py-2.5 text-end font-mono tabular-nums">{e.sales_count}</td>
                  <td className="py-2.5 text-end font-mono font-semibold tabular-nums">
                    {formatMoney(e.total_sales, cur, { decimals: dec })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-bold text-slate-900 mb-3">Branch Performance Comparison</h3>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500">
                <th className="py-2 text-start">Branch</th>
                <th className="py-2 text-end">Sales</th>
                <th className="py-2 text-end">Expenses</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.branchComparison || []).map((b) => (
                <tr key={b.id}>
                  <td className="py-2.5 font-medium text-slate-900">{b.name}</td>
                  <td className="py-2.5 text-end font-mono font-semibold text-blue-700 tabular-nums">
                    {formatMoney(b.total_sales, cur, { decimals: dec })}
                  </td>
                  <td className="py-2.5 text-end font-mono text-red-700 tabular-nums">
                    {formatMoney(b.total_expenses, cur, { decimals: dec })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
