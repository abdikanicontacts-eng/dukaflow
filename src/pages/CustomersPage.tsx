import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Download, Eye, Plus, Search, Trash2, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney } from '../lib/currency';
import { exportToCsv, exportToExcel } from '../lib/exports';

interface Customer {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  category: string;
  notes: string | null;
  outstanding_debt: number;
  total_orders: number;
  lifetime_spend: number;
  created_at: string;
}

interface LedgerData {
  sales: Array<{ id: string; receipt_number: string; total_amount: number; amount_paid: number; balance_due: number; due_date: string | null; created_at: string }>;
  repayments: Array<{ id: string; receipt_number: string; amount: number; payment_method: string; recorded_by_name: string; created_at: string }>;
}

export const CustomersPage: React.FC = () => {
  const { activeBusiness } = useAuth();
  const { t, formatDate } = useI18n();

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [onlyDebtors, setOnlyDebtors] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [category, setCategory] = useState('regular');
  const [notes, setNotes] = useState('');

  const [repayTarget, setRepayTarget] = useState<Customer | null>(null);
  const [repayAmount, setRepayAmount] = useState('');
  const [repayMethod, setRepayMethod] = useState<'cash' | 'mpesa' | 'bank_transfer' | 'card' | 'mobile_money'>('cash');
  const [repayRef, setRepayRef] = useState('');
  const [repayVerMode, setRepayVerMode] = useState<'manual_verified' | 'provider_callback'>('manual_verified');

  const [ledgerTarget, setLedgerTarget] = useState<Customer | null>(null);
  const [ledger, setLedger] = useState<LedgerData | null>(null);

  const cur = activeBusiness?.currency || 'KES';
  const dec = activeBusiness?.currency_decimals ?? 2;

  const loadCustomers = async () => {
    if (!activeBusiness) return;
    setLoading(true);
    try {
      const res = await apiFetch<{ customers: Customer[] }>(`/api/businesses/${activeBusiness.id}/customers`);
      setCustomers(res.customers);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCustomers();
  }, [activeBusiness?.id]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/customers`, {
        method: 'POST',
        body: JSON.stringify({ fullName, phone, email, address, category, notes }),
      });
      setFormOpen(false);
      setFullName('');
      setPhone('');
      setEmail('');
      setAddress('');
      setNotes('');
      await loadCustomers();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleRepayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness || !repayTarget) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/customers/${repayTarget.id}/repayments`, {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(repayAmount),
          paymentMethod: repayMethod,
          referenceCode: repayRef || undefined,
          verificationMode: repayMethod === 'cash' ? 'cash_tendered' : repayVerMode,
        }),
      });
      setRepayTarget(null);
      setRepayAmount('');
      setRepayRef('');
      await loadCustomers();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const openLedger = async (c: Customer) => {
    if (!activeBusiness) return;
    setLedgerTarget(c);
    try {
      const res = await apiFetch<LedgerData>(`/api/businesses/${activeBusiness.id}/customers/${c.id}/ledger`);
      setLedger(res);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleDelete = async (c: Customer) => {
    if (!activeBusiness) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/customers/${c.id}`, { method: 'DELETE' });
      await loadCustomers();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (onlyDebtors && c.outstanding_debt <= 0) return false;
      if (!q) return true;
      return (
        c.full_name.toLowerCase().includes(q) ||
        (c.phone && c.phone.includes(q)) ||
        (c.email && c.email.toLowerCase().includes(q))
      );
    });
  }, [customers, search, onlyDebtors]);

  const totalDebt = customers.reduce((s, c) => s + (c.outstanding_debt || 0), 0);

  if (!activeBusiness) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('cust.title')}</h1>
          <p className="text-xs text-slate-500">
            {customers.length} customers · {t('cust.outstandingDebt')}:{' '}
            <span className="font-mono font-bold text-red-700 tabular-nums">
              {formatMoney(totalDebt, cur, { decimals: dec })}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            onClick={() =>
              exportToCsv(
                `${activeBusiness.name}_customers`,
                filtered.map((c) => ({
                  name: c.full_name,
                  phone: c.phone,
                  email: c.email,
                  orders: c.total_orders,
                  lifetime_spend: c.lifetime_spend,
                  outstanding_debt: c.outstanding_debt,
                }))
              )
            }
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button
            onClick={() =>
              exportToExcel(
                `${activeBusiness.name}_customers`,
                'Customers',
                filtered.map((c) => ({
                  Name: c.full_name,
                  Phone: c.phone || '',
                  Email: c.email || '',
                  Orders: c.total_orders,
                  LifetimeSpend: c.lifetime_spend,
                  OutstandingDebt: c.outstanding_debt,
                }))
              )
            }
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            onClick={() => setFormOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-4 w-4" />
            {t('cust.addCustomer')}
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}

      <div className="flex flex-wrap items-center gap-3">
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
        <label className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <input
            type="checkbox"
            checked={onlyDebtors}
            onChange={(e) => setOnlyDebtors(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-700"
          />
          Only customers with debt
        </label>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">{t('auth.fullName')}</th>
                <th className="px-4 py-3 text-start font-semibold">{t('auth.phone')} / {t('auth.email')}</th>
                <th className="px-4 py-3 text-end font-semibold">Orders</th>
                <th className="px-4 py-3 text-end font-semibold">Lifetime Spend</th>
                <th className="px-4 py-3 text-end font-semibold">{t('cust.outstandingDebt')}</th>
                <th className="px-4 py-3 text-end font-semibold">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {t('common.loading')}
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-slate-400">
                    {t('common.noData')}
                  </td>
                </tr>
              ) : (
                filtered.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{c.full_name}</div>
                      <div className="text-[11px] capitalize text-slate-400">{c.category}</div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div>{c.phone || '—'}</div>
                      <div className="text-[11px] text-slate-400">{c.email}</div>
                    </td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">{c.total_orders}</td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">
                      {formatMoney(c.lifetime_spend || 0, cur, { decimals: dec })}
                    </td>
                    <td
                      className={`px-4 py-3 text-end font-mono font-bold tabular-nums ${
                        c.outstanding_debt > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatMoney(c.outstanding_debt || 0, cur, { decimals: dec })}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {c.outstanding_debt > 0 && (
                          <button
                            onClick={() => {
                              setRepayTarget(c);
                              setRepayAmount(String(c.outstanding_debt));
                            }}
                            title={t('cust.recordRepayment')}
                            className="flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Banknote className="h-3.5 w-3.5" />
                            Repay
                          </button>
                        )}
                        <button
                          onClick={() => openLedger(c)}
                          title="View Ledger"
                          className="rounded-lg p-1.5 text-blue-700 hover:bg-blue-50"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        {['owner', 'manager'].includes(activeBusiness.member_role) && (
                          <button
                            onClick={() => handleDelete(c)}
                            title={t('common.delete')}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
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

      {/* Add Customer Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleAdd} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3.5">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-blue-700" />
              {t('cust.addCustomer')}
            </h3>
            <input
              type="text"
              required
              placeholder={t('auth.fullName')}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="tel"
              placeholder={t('auth.phone')}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="email"
              placeholder={t('auth.email')}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder={t('biz.address')}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="regular">Regular Customer</option>
              <option value="wholesale">Wholesale Buyer</option>
              <option value="vip">VIP</option>
            </select>
            <textarea
              placeholder={t('common.notes')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              rows={2}
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg border px-4 py-2 text-xs font-semibold">
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">
                {t('common.save')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Repayment Modal */}
      {repayTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleRepayment} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              {t('cust.recordRepayment')} — {repayTarget.full_name}
            </h3>
            <div className="rounded-lg bg-slate-50 p-3 text-xs flex justify-between">
              <span>{t('cust.outstandingDebt')}</span>
              <span className="font-mono font-bold text-red-700">
                {formatMoney(repayTarget.outstanding_debt, cur, { decimals: dec })}
              </span>
            </div>
            <input
              type="number"
              required
              min="0.01"
              max={repayTarget.outstanding_debt}
              step="0.01"
              value={repayAmount}
              onChange={(e) => setRepayAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <select
              value={repayMethod}
              onChange={(e) => setRepayMethod(e.target.value as typeof repayMethod)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="mpesa">M-Pesa</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="card">Card</option>
              <option value="mobile_money">Mobile Money</option>
            </select>
            {repayMethod !== 'cash' && (
              <>
                <select
                  value={repayVerMode}
                  onChange={(e) => setRepayVerMode(e.target.value as typeof repayVerMode)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="manual_verified">Authorized Manual Confirmation</option>
                  <option value="provider_callback">Verified Provider Callback</option>
                </select>
                <input
                  type="text"
                  required
                  placeholder={t('pos.verificationRef')}
                  value={repayRef}
                  onChange={(e) => setRepayRef(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRepayTarget(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold">
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">
                {t('common.confirm')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Ledger Modal */}
      {ledgerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-white p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-base font-bold text-slate-900">
                Ledger — {ledgerTarget.full_name}
              </h3>
              <button onClick={() => setLedgerTarget(null)} className="text-xs font-semibold text-slate-500">
                {t('common.close')}
              </button>
            </div>
            <div className="space-y-4 text-xs">
              <div>
                <h4 className="font-bold text-slate-800 mb-2">Purchase & Credit History</h4>
                {!ledger?.sales.length ? (
                  <p className="text-slate-400">No sales recorded.</p>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr className="border-b text-slate-500">
                        <th className="py-1.5 text-start">Receipt</th>
                        <th className="py-1.5 text-start">Date</th>
                        <th className="py-1.5 text-end">Total</th>
                        <th className="py-1.5 text-end">Paid</th>
                        <th className="py-1.5 text-end">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {ledger.sales.map((s) => (
                        <tr key={s.id}>
                          <td className="py-1.5 font-mono">{s.receipt_number}</td>
                          <td className="py-1.5">{formatDate(s.created_at)}</td>
                          <td className="py-1.5 text-end font-mono">{formatMoney(s.total_amount, cur, { decimals: dec })}</td>
                          <td className="py-1.5 text-end font-mono">{formatMoney(s.amount_paid, cur, { decimals: dec })}</td>
                          <td className="py-1.5 text-end font-mono font-semibold text-red-700">
                            {formatMoney(s.balance_due, cur, { decimals: dec })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div>
                <h4 className="font-bold text-slate-800 mb-2">Repayment History</h4>
                {!ledger?.repayments.length ? (
                  <p className="text-slate-400">No repayments recorded.</p>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr className="border-b text-slate-500">
                        <th className="py-1.5 text-start">Receipt</th>
                        <th className="py-1.5 text-start">Date</th>
                        <th className="py-1.5 text-start">Method</th>
                        <th className="py-1.5 text-end">Amount</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {ledger.repayments.map((r) => (
                        <tr key={r.id}>
                          <td className="py-1.5 font-mono">{r.receipt_number}</td>
                          <td className="py-1.5">{formatDate(r.created_at)}</td>
                          <td className="py-1.5 capitalize">{r.payment_method}</td>
                          <td className="py-1.5 text-end font-mono font-semibold text-emerald-700">
                            {formatMoney(r.amount, cur, { decimals: dec })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
