import React, { useEffect, useMemo, useState } from 'react';
import { Download, Paperclip, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney } from '../lib/currency';
import { exportToCsv, exportToExcel } from '../lib/exports';

interface Expense {
  id: string;
  title: string;
  category_name: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  description: string | null;
  receipt_attachment_url: string | null;
  branch_name: string | null;
  recorded_by_name: string | null;
}

const EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Water',
  'Transport',
  'Salaries',
  'Internet',
  'Packaging',
  'Maintenance',
  'Marketing',
  'Other Expenses',
];

export const ExpensesPage: React.FC = () => {
  const { activeBusiness, activeBranchId } = useAuth();
  const { t, formatDate } = useI18n();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [catFilter, setCatFilter] = useState('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [categoryName, setCategoryName] = useState('Rent');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState('cash');
  const [description, setDescription] = useState('');
  const [receiptUrl, setReceiptUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  const cur = activeBusiness?.currency || 'KES';
  const dec = activeBusiness?.currency_decimals ?? 2;

  const loadExpenses = async () => {
    if (!activeBusiness) return;
    try {
      const res = await apiFetch<{ expenses: Expense[] }>(`/api/businesses/${activeBusiness.id}/expenses`);
      setExpenses(res.expenses);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadExpenses();
  }, [activeBusiness?.id]);

  const handleUploadReceipt = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeBusiness) return;
    setUploading(true);
    setError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const res = await apiFetch<{ url: string }>(`/api/businesses/${activeBusiness.id}/uploads`, {
        method: 'POST',
        body: JSON.stringify({ dataUrl, filename: file.name }),
      });
      setReceiptUrl(res.url);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/expenses`, {
        method: 'POST',
        body: JSON.stringify({
          title,
          categoryName,
          amount: Number(amount),
          expenseDate,
          paymentMethod,
          branchId: activeBranchId,
          description: description || null,
          receiptAttachmentUrl: receiptUrl || null,
        }),
      });
      setFormOpen(false);
      setTitle('');
      setAmount('');
      setDescription('');
      setReceiptUrl('');
      await loadExpenses();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const filtered = useMemo(
    () => expenses.filter((e) => catFilter === 'ALL' || e.category_name === catFilter),
    [expenses, catFilter]
  );

  const totalFiltered = filtered.reduce((s, e) => s + e.amount, 0);

  if (!activeBusiness) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('exp.title')}</h1>
          <p className="text-xs text-slate-500">
            Total: <span className="font-mono font-bold text-slate-900 tabular-nums">{formatMoney(totalFiltered, cur, { decimals: dec })}</span>
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => exportToCsv(`${activeBusiness.name}_expenses`, filtered as unknown as Record<string, unknown>[])}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            CSV
          </button>
          <button
            onClick={() => exportToExcel(`${activeBusiness.name}_expenses`, 'Expenses', filtered as unknown as Record<string, unknown>[])}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Download className="h-3.5 w-3.5" />
            Excel
          </button>
          <button
            onClick={() => setFormOpen(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            {t('exp.addExpense')}
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}

      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {['ALL', ...EXPENSE_CATEGORIES].map((cat) => (
          <button
            key={cat}
            onClick={() => setCatFilter(cat)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              catFilter === cat ? 'bg-[#0F1E3D] text-white' : 'border border-slate-200 bg-white text-slate-600'
            }`}
          >
            {cat === 'ALL' ? t('common.all') : cat}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 text-start font-semibold">{t('common.date')}</th>
              <th className="px-4 py-3 text-start font-semibold">Expense Title</th>
              <th className="px-4 py-3 text-start font-semibold">{t('exp.category')}</th>
              <th className="px-4 py-3 text-start font-semibold">{t('pos.paymentMethod')}</th>
              <th className="px-4 py-3 text-end font-semibold">Amount</th>
              <th className="px-4 py-3 text-end font-semibold">Receipt</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-400">
                  {t('common.noData')}
                </td>
              </tr>
            ) : (
              filtered.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3 text-slate-500">{formatDate(e.expense_date)}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{e.title}</div>
                    {e.description && <div className="text-[11px] text-slate-400">{e.description}</div>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{e.category_name}</td>
                  <td className="px-4 py-3 capitalize text-slate-600">{e.payment_method.replace('_', ' ')}</td>
                  <td className="px-4 py-3 text-end font-mono font-bold text-red-700 tabular-nums">
                    {formatMoney(e.amount, cur, { decimals: dec })}
                  </td>
                  <td className="px-4 py-3 text-end">
                    {e.receipt_attachment_url ? (
                      <a
                        href={e.receipt_attachment_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                      >
                        <Paperclip className="h-3.5 w-3.5" />
                        View
                      </a>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleCreate} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3.5">
            <h3 className="font-display text-base font-bold text-slate-900">{t('exp.addExpense')}</h3>
            <input type="text" required placeholder="Expense title (e.g. Monthly Shop Rent)" value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <select value={categoryName} onChange={(e) => setCategoryName(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" required min="0.01" step="0.01" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              <input type="date" required value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="cash">Cash</option>
              <option value="mpesa">M-Pesa</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="card">Card</option>
            </select>
            <textarea placeholder={t('common.notes')} value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" rows={2} />
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('exp.receiptFile')}</label>
              <input type="file" accept="image/png,image/jpeg,application/pdf" onChange={handleUploadReceipt} className="text-xs" />
              {uploading && <p className="text-xs text-blue-700 mt-1">Uploading...</p>}
              {receiptUrl && <p className="text-xs text-emerald-700 mt-1">Receipt attached cleanly.</p>}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg border px-4 py-2 text-xs font-semibold">{t('common.cancel')}</button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">{t('common.save')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
