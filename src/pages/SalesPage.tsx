import React, { useEffect, useMemo, useState } from 'react';
import { Ban, Download, Receipt, RotateCcw, Search } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney } from '../lib/currency';
import { exportToCsv, ReceiptData } from '../lib/exports';
import { ReceiptModal } from '../components/ReceiptModal';

interface SaleRow {
  id: string;
  receipt_number: string;
  status: string;
  payment_status: string;
  payment_method: string;
  subtotal: number;
  discount_amount: number;
  tax_amount: number;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  change_given: number;
  customer_name: string | null;
  cashier_name: string | null;
  branch_name: string | null;
  created_at: string;
  items: Array<{ product_name: string; quantity: number; unit_price: number; line_total: number }>;
}

export const SalesPage: React.FC = () => {
  const { activeBusiness } = useAuth();
  const { t, formatDate } = useI18n();

  const [sales, setSales] = useState<SaleRow[]>([]);
  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [voidTarget, setVoidTarget] = useState<SaleRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [refundTarget, setRefundTarget] = useState<SaleRow | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');

  const cur = activeBusiness?.currency || 'KES';
  const dec = activeBusiness?.currency_decimals ?? 2;
  const canVoidOrRefund = ['owner', 'manager'].includes(activeBusiness?.member_role || '');

  const loadSales = async () => {
    if (!activeBusiness) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ sales: SaleRow[] }>(`/api/businesses/${activeBusiness.id}/sales`);
      setSales(res.sales);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSales();
  }, [activeBusiness?.id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (methodFilter !== 'ALL' && s.payment_method !== methodFilter) return false;
      if (!q) return true;
      return (
        s.receipt_number.toLowerCase().includes(q) ||
        (s.customer_name && s.customer_name.toLowerCase().includes(q)) ||
        (s.cashier_name && s.cashier_name.toLowerCase().includes(q))
      );
    });
  }, [sales, search, methodFilter]);

  const handleVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness || !voidTarget) return;
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/sales/${voidTarget.id}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason: voidReason }),
      });
      setVoidTarget(null);
      setVoidReason('');
      await loadSales();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness || !refundTarget) return;
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/sales/${refundTarget.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(refundAmount),
          reason: refundReason,
          restockItems: true,
        }),
      });
      setRefundTarget(null);
      setRefundAmount('');
      setRefundReason('');
      await loadSales();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  if (!activeBusiness) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('sales.title')}</h1>
          <p className="text-xs text-slate-500">Complete audited transaction ledger</p>
        </div>
        <button
          onClick={() =>
            exportToCsv(
              `${activeBusiness.name}_sales`,
              filtered.map((s) => ({
                receipt: s.receipt_number,
                date: s.created_at,
                customer: s.customer_name || 'Walk-in',
                cashier: s.cashier_name,
                method: s.payment_method,
                status: s.status,
                total: s.total_amount,
                paid: s.amount_paid,
                balance_due: s.balance_due,
              }))
            )
          }
          className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 w-fit"
        >
          <Download className="h-3.5 w-3.5" />
          {t('common.exportCsv')}
        </button>
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('common.search')}
            className="h-9 w-full rounded-lg border border-slate-200 bg-white ps-8 pe-3 text-xs"
          />
        </div>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs"
        >
          <option value="ALL">{t('common.all')}</option>
          <option value="cash">Cash</option>
          <option value="mpesa">M-Pesa</option>
          <option value="card">Card</option>
          <option value="bank_transfer">Bank Transfer</option>
          <option value="credit">Credit</option>
          <option value="split">Split</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">{t('pos.receiptNo')}</th>
                <th className="px-4 py-3 text-start font-semibold">{t('common.date')}</th>
                <th className="px-4 py-3 text-start font-semibold">{t('pos.customer')}</th>
                <th className="px-4 py-3 text-start font-semibold">{t('pos.paymentMethod')}</th>
                <th className="px-4 py-3 text-start font-semibold">{t('common.status')}</th>
                <th className="px-4 py-3 text-end font-semibold">{t('pos.total')}</th>
                <th className="px-4 py-3 text-end font-semibold">{t('pos.balanceDue')}</th>
                <th className="px-4 py-3 text-end font-semibold">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    {t('common.loading')}
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-slate-400">
                    {t('common.noData')}
                  </td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{s.receipt_number}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(s.created_at)}</td>
                    <td className="px-4 py-3 text-slate-700">{s.customer_name || t('pos.walkIn')}</td>
                    <td className="px-4 py-3 capitalize text-slate-600">{s.payment_method.replace('_', ' ')}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`font-semibold capitalize ${
                          s.status === 'voided'
                            ? 'text-red-700'
                            : s.payment_status === 'unpaid' || s.payment_status === 'partial'
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {s.status === 'completed' ? s.payment_status : s.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-end font-mono font-semibold tabular-nums text-slate-900">
                      {formatMoney(s.total_amount, cur, { decimals: dec })}
                    </td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums text-red-700">
                      {s.balance_due > 0 ? formatMoney(s.balance_due, cur, { decimals: dec }) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() =>
                            setReceipt({
                              businessName: activeBusiness.name,
                              businessAddress: activeBusiness.address,
                              businessPhone: activeBusiness.phone,
                              receiptNumber: s.receipt_number,
                              createdAt: s.created_at,
                              currency: cur,
                              decimals: dec,
                              customerName: s.customer_name,
                              paymentMethod: s.payment_method,
                              items: s.items,
                              subtotal: s.subtotal,
                              discountAmount: s.discount_amount,
                              taxAmount: s.tax_amount,
                              totalAmount: s.total_amount,
                              amountPaid: s.amount_paid,
                              balanceDue: s.balance_due,
                              changeGiven: s.change_given,
                              footerMessage: activeBusiness.receipt_footer,
                            })
                          }
                          title={t('pos.receipt')}
                          className="rounded-lg p-1.5 text-blue-700 hover:bg-blue-50"
                        >
                          <Receipt className="h-4 w-4" />
                        </button>
                        {canVoidOrRefund && s.status === 'completed' && (
                          <>
                            <button
                              onClick={() => {
                                setRefundTarget(s);
                                setRefundAmount(String(s.total_amount));
                              }}
                              title={t('sales.refundSale')}
                              className="rounded-lg p-1.5 text-amber-700 hover:bg-amber-50"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => setVoidTarget(s)}
                              title={t('sales.voidSale')}
                              className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                            >
                              <Ban className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />

      {voidTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleVoid} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              {t('sales.voidSale')} — {voidTarget.receipt_number}
            </h3>
            <p className="text-xs text-slate-600">
              Voiding restores stock to inventory and preserves the accounting audit trail.
            </p>
            <input
              type="text"
              required
              placeholder="Reason for voiding"
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setVoidTarget(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold">
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white">
                {t('sales.voidSale')}
              </button>
            </div>
          </form>
        </div>
      )}

      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleRefund} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              {t('sales.refundSale')} — {refundTarget.receipt_number}
            </h3>
            <input
              type="number"
              required
              min="0.01"
              max={refundTarget.total_amount}
              step="0.01"
              value={refundAmount}
              onChange={(e) => setRefundAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <input
              type="text"
              required
              placeholder="Refund reason"
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRefundTarget(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold">
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white">
                {t('sales.refundSale')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
