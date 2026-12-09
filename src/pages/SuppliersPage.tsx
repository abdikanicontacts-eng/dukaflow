import React, { useEffect, useState } from 'react';
import { Banknote, Plus, ShoppingBag, Truck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney } from '../lib/currency';

interface Supplier {
  id: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  outstanding_balance: number;
}

interface Purchase {
  id: string;
  invoice_number: string;
  supplier_name: string;
  branch_name: string;
  status: string;
  total_amount: number;
  amount_paid: number;
  balance_due: number;
  created_at: string;
}

interface ProductOpt {
  id: string;
  name: string;
  purchase_price: number;
}

export const SuppliersPage: React.FC = () => {
  const { activeBusiness, activeBranchId } = useAuth();
  const { t, formatDate } = useI18n();

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [products, setProducts] = useState<ProductOpt[]>([]);
  const [tab, setTab] = useState<'purchases' | 'suppliers'>('purchases');
  const [error, setError] = useState('');

  // New Supplier Modal
  const [supModal, setSupModal] = useState(false);
  const [supName, setSupName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supEmail, setSupEmail] = useState('');

  // New Purchase Modal
  const [poModal, setPoModal] = useState(false);
  const [poSupplierId, setPoSupplierId] = useState('');
  const [poProductId, setPoProductId] = useState('');
  const [poQty, setPoQty] = useState('10');
  const [poCost, setPoCost] = useState('');
  const [poPaid, setPoPaid] = useState('0');
  const [poInvoice, setPoInvoice] = useState('');

  // Supplier Payment Modal
  const [paySup, setPaySup] = useState<Supplier | null>(null);
  const [payAmt, setPayAmt] = useState('');

  const cur = activeBusiness?.currency || 'KES';
  const dec = activeBusiness?.currency_decimals ?? 2;

  const loadAll = async () => {
    if (!activeBusiness) return;
    try {
      const [sRes, pRes, prRes] = await Promise.all([
        apiFetch<{ suppliers: Supplier[] }>(`/api/businesses/${activeBusiness.id}/suppliers`),
        apiFetch<{ purchases: Purchase[] }>(`/api/businesses/${activeBusiness.id}/purchases`),
        apiFetch<{ products: ProductOpt[] }>(`/api/businesses/${activeBusiness.id}/products`),
      ]);
      setSuppliers(sRes.suppliers);
      setPurchases(pRes.purchases);
      setProducts(prRes.products);
      if (sRes.suppliers[0]) setPoSupplierId((prev) => prev || sRes.suppliers[0].id);
      if (prRes.products[0]) {
        setPoProductId((prev) => prev || prRes.products[0].id);
        setPoCost((prev) => prev || String(prRes.products[0].purchase_price));
      }
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadAll();
  }, [activeBusiness?.id]);

  const handleAddSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/suppliers`, {
        method: 'POST',
        body: JSON.stringify({ name: supName, contactPerson, phone: supPhone, email: supEmail }),
      });
      setSupModal(false);
      setSupName('');
      setContactPerson('');
      setSupPhone('');
      setSupEmail('');
      await loadAll();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/purchases`, {
        method: 'POST',
        body: JSON.stringify({
          supplierId: poSupplierId,
          branchId: activeBranchId,
          invoiceNumber: poInvoice || null,
          markReceived: true,
          amountPaid: Number(poPaid) || 0,
          items: [{ productId: poProductId, quantity: Number(poQty), unitCost: Number(poCost) }],
        }),
      });
      setPoModal(false);
      await loadAll();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handlePaySupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness || !paySup) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/suppliers/${paySup.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(payAmt), paymentMethod: 'bank_transfer' }),
      });
      setPaySup(null);
      setPayAmt('');
      await loadAll();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  if (!activeBusiness) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('sup.title')}</h1>
          <p className="text-xs text-slate-500">
            {t('sup.unpaidBalance')}:{' '}
            <span className="font-mono font-bold text-amber-700 tabular-nums">
              {formatMoney(
                suppliers.reduce((s, x) => s + (x.outstanding_balance || 0), 0),
                cur,
                { decimals: dec }
              )}
            </span>
          </p>
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => setSupModal(true)}
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
            {t('sup.addSupplier')}
          </button>
          <button
            onClick={() => setPoModal(true)}
            disabled={suppliers.length === 0 || products.length === 0}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            <ShoppingBag className="h-3.5 w-3.5" />
            {t('sup.newPurchase')}
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}

      <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit">
        <button
          onClick={() => setTab('purchases')}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
            tab === 'purchases' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Purchase Orders
        </button>
        <button
          onClick={() => setTab('suppliers')}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
            tab === 'suppliers' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Suppliers ({suppliers.length})
        </button>
      </div>

      {tab === 'purchases' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">Invoice #</th>
                <th className="px-4 py-3 text-start font-semibold">Supplier</th>
                <th className="px-4 py-3 text-start font-semibold">{t('common.status')}</th>
                <th className="px-4 py-3 text-end font-semibold">{t('pos.total')}</th>
                <th className="px-4 py-3 text-end font-semibold">Paid</th>
                <th className="px-4 py-3 text-end font-semibold">Balance</th>
                <th className="px-4 py-3 text-end font-semibold">{t('common.date')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {purchases.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-slate-400">
                    {t('common.noData')}
                  </td>
                </tr>
              ) : (
                purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono font-semibold text-slate-900">{p.invoice_number}</td>
                    <td className="px-4 py-3 text-slate-700">{p.supplier_name}</td>
                    <td className="px-4 py-3 capitalize text-emerald-700 font-semibold">{p.status}</td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">
                      {formatMoney(p.total_amount, cur, { decimals: dec })}
                    </td>
                    <td className="px-4 py-3 text-end font-mono tabular-nums">
                      {formatMoney(p.amount_paid, cur, { decimals: dec })}
                    </td>
                    <td className="px-4 py-3 text-end font-mono font-semibold text-amber-700 tabular-nums">
                      {formatMoney(p.balance_due, cur, { decimals: dec })}
                    </td>
                    <td className="px-4 py-3 text-end text-slate-500">{formatDate(p.created_at)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">Supplier Name</th>
                <th className="px-4 py-3 text-start font-semibold">Contact</th>
                <th className="px-4 py-3 text-end font-semibold">{t('sup.unpaidBalance')}</th>
                <th className="px-4 py-3 text-end font-semibold">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-slate-400">
                    {t('common.noData')}
                  </td>
                </tr>
              ) : (
                suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{s.name}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {s.contact_person} {s.phone ? `· ${s.phone}` : ''}
                    </td>
                    <td className="px-4 py-3 text-end font-mono font-bold text-amber-700 tabular-nums">
                      {formatMoney(s.outstanding_balance, cur, { decimals: dec })}
                    </td>
                    <td className="px-4 py-3 text-end">
                      {s.outstanding_balance > 0 && (
                        <button
                          onClick={() => {
                            setPaySup(s);
                            setPayAmt(String(s.outstanding_balance));
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700"
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          Pay Balance
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {supModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleAddSupplier} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3.5">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Truck className="h-4 w-4 text-blue-700" />
              {t('sup.addSupplier')}
            </h3>
            <input type="text" required placeholder="Supplier Name" value={supName} onChange={(e) => setSupName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="text" placeholder="Contact Person" value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="tel" placeholder="Phone" value={supPhone} onChange={(e) => setSupPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="email" placeholder="Email" value={supEmail} onChange={(e) => setSupEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setSupModal(false)} className="rounded-lg border px-4 py-2 text-xs font-semibold">{t('common.cancel')}</button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">{t('common.save')}</button>
            </div>
          </form>
        </div>
      )}

      {poModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleCreatePurchase} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3.5">
            <h3 className="font-display text-base font-bold text-slate-900">{t('sup.newPurchase')}</h3>
            <select value={poSupplierId} onChange={(e) => setPoSupplierId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select
              value={poProductId}
              onChange={(e) => {
                setPoProductId(e.target.value);
                const found = products.find((p) => p.id === e.target.value);
                if (found) setPoCost(String(found.purchase_price));
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input type="number" required min="1" placeholder="Qty" value={poQty} onChange={(e) => setPoQty(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
              <input type="number" required min="0" step="0.01" placeholder="Unit Cost" value={poCost} onChange={(e) => setPoCost(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <input type="number" min="0" step="0.01" placeholder="Amount Paid Upfront" value={poPaid} onChange={(e) => setPoPaid(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <input type="text" placeholder="Supplier Invoice # (optional)" value={poInvoice} onChange={(e) => setPoInvoice(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPoModal(false)} className="rounded-lg border px-4 py-2 text-xs font-semibold">{t('common.cancel')}</button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">{t('sup.receiveStock')}</button>
            </div>
          </form>
        </div>
      )}

      {paySup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handlePaySupplier} className="w-full max-w-sm rounded-2xl bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">Pay {paySup.name}</h3>
            <input type="number" required min="0.01" max={paySup.outstanding_balance} step="0.01" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPaySup(null)} className="rounded-lg border px-4 py-2 text-xs font-semibold">{t('common.cancel')}</button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">{t('common.confirm')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
