import React, { useEffect, useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  WifiOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney, roundMoney, SUPPORTED_CURRENCIES } from '../lib/currency';
import { enqueueOfflineOp, getOfflineCatalog, saveOfflineCatalog } from '../lib/offlineDb';
import { ReceiptData } from '../lib/exports';
import { ReceiptModal } from '../components/ReceiptModal';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';

interface ProductRow {
  id: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  category_name: string | null;
  unit: string;
  selling_price: number;
  purchase_price: number;
  current_stock: number;
  branch_stock: number;
}

interface CustomerRow {
  id: string;
  full_name: string;
  phone: string | null;
  outstanding_debt: number;
}

interface CartItem {
  product: ProductRow;
  quantity: number;
  unitPrice: number;
  discountAmount: number;
}

export const PosPage: React.FC = () => {
  const { activeBusiness, activeBranchId, isOnline, refreshQueue } = useAuth();
  const { t } = useI18n();

  const [products, setProducts] = useState<ProductRow[]>([]);
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customerId, setCustomerId] = useState('');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<
    'cash' | 'mpesa' | 'bank_transfer' | 'card' | 'mobile_money' | 'credit' | 'split'
  >('cash');
  const [amountPaid, setAmountPaid] = useState('');
  const [verificationMode, setVerificationMode] = useState<'manual_verified' | 'provider_callback'>('manual_verified');
  const [referenceCode, setReferenceCode] = useState('');
  const [splitLegs, setSplitLegs] = useState<
    Array<{ method: 'cash' | 'mpesa' | 'bank_transfer' | 'card' | 'mobile_money'; amount: string; referenceCode: string }>
  >([
    { method: 'cash', amount: '', referenceCode: '' },
    { method: 'mpesa', amount: '', referenceCode: '' },
  ]);
  const [txCurrency, setTxCurrency] = useState('');
  const [exchangeRate, setExchangeRate] = useState('1');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [quickCustOpen, setQuickCustOpen] = useState(false);
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [statusBanner, setStatusBanner] = useState('');
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [pendingMutationId, setPendingMutationId] = useState(() => crypto.randomUUID());

  const cur = activeBusiness?.currency || 'KES';
  const dec = activeBusiness?.currency_decimals ?? 2;

  useEffect(() => {
    if (!activeBusiness) return;
    setTxCurrency(activeBusiness.currency);

    const load = async () => {
      try {
        const [prodRes, custRes] = await Promise.all([
          apiFetch<{ products: ProductRow[] }>(
            `/api/businesses/${activeBusiness.id}/products?branchId=${encodeURIComponent(activeBranchId || '')}`
          ),
          apiFetch<{ customers: CustomerRow[] }>(`/api/businesses/${activeBusiness.id}/customers`),
        ]);
        setProducts(prodRes.products);
        setCustomers(custRes.customers);
        await saveOfflineCatalog(activeBusiness.id, prodRes.products, custRes.customers);
      } catch {
        const cached = await getOfflineCatalog(activeBusiness.id);
        if (cached) {
          setProducts(cached.products as ProductRow[]);
          setCustomers(cached.customers as CustomerRow[]);
        }
      }
    };
    load();
  }, [activeBusiness?.id, activeBranchId]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.category_name) set.add(p.category_name);
    });
    return ['ALL', ...Array.from(set).sort()];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'ALL' && p.category_name !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, search, selectedCategory]);

  const addToCart = (product: ProductRow) => {
    setError('');
    setCart((prev) => {
      const existing = prev.find((c) => c.product.id === product.id);
      if (existing) {
        return prev.map((c) => (c.product.id === product.id ? { ...c, quantity: c.quantity + 1 } : c));
      }
      return [...prev, { product, quantity: 1, unitPrice: product.selling_price, discountAmount: 0 }];
    });
  };

  const handleBarcodeDetected = (code: string) => {
    const match = products.find((p) => p.barcode === code || p.sku === code);
    if (match) {
      addToCart(match);
    } else {
      setSearch(code);
      setError(`No exact product match for barcode "${code}"`);
    }
  };

  const subtotal = useMemo(
    () => roundMoney(cart.reduce((sum, c) => sum + c.unitPrice * c.quantity - c.discountAmount, 0), dec),
    [cart, dec]
  );
  const orderDiscount = Math.min(subtotal, Math.max(0, Number(discountAmount) || 0));
  const afterDiscount = roundMoney(Math.max(0, subtotal - orderDiscount), dec);
  const taxRate = Number(activeBusiness?.tax_rate || 0) / 100;
  const taxInclusive = Boolean(activeBusiness?.tax_inclusive);
  const taxAmount =
    taxRate > 0
      ? taxInclusive
        ? roundMoney(afterDiscount - afterDiscount / (1 + taxRate), dec)
        : roundMoney(afterDiscount * taxRate, dec)
      : 0;
  const grandTotal = taxInclusive ? afterDiscount : roundMoney(afterDiscount + taxAmount, dec);

  const numericPaid = amountPaid === '' ? (paymentMethod === 'credit' ? 0 : grandTotal) : Number(amountPaid) || 0;
  const rate = txCurrency === cur ? 1 : Number(exchangeRate) || 1;
  const paidInBase = roundMoney(numericPaid * rate, dec);
  const changeDue = paymentMethod !== 'credit' && paidInBase > grandTotal ? roundMoney(paidInBase - grandTotal, dec) : 0;
  const balanceDue = roundMoney(Math.max(0, grandTotal - paidInBase), dec);

  const handleQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness || !newCustName.trim()) return;
    try {
      const res = await apiFetch<{ customer: CustomerRow }>(`/api/businesses/${activeBusiness.id}/customers`, {
        method: 'POST',
        body: JSON.stringify({ fullName: newCustName.trim(), phone: newCustPhone.trim() || null }),
      });
      setCustomers((prev) => [...prev, res.customer]);
      setCustomerId(res.customer.id);
      setNewCustName('');
      setNewCustPhone('');
      setQuickCustOpen(false);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleCompleteSale = async () => {
    if (!activeBusiness || cart.length === 0 || submitting) return;
    setError('');
    setStatusBanner('');

    const payload = {
      clientMutationId: pendingMutationId,
      branchId: activeBranchId,
      customerId: customerId || null,
      items: cart.map((c) => ({
        productId: c.product.id,
        quantity: c.quantity,
        unitPrice: c.unitPrice,
        discountAmount: c.discountAmount,
      })),
      discountAmount: orderDiscount,
      paymentMethod,
      amountPaid:
        paymentMethod === 'split'
          ? 0
          : amountPaid === ''
          ? paymentMethod === 'credit'
            ? 0
            : grandTotal
          : Number(amountPaid) || 0,
      verificationMode: ['mpesa', 'bank_transfer', 'card', 'mobile_money'].includes(paymentMethod)
        ? verificationMode
        : paymentMethod === 'credit'
        ? 'credit_account'
        : 'cash_tendered',
      referenceCode: referenceCode.trim() || undefined,
      splitPayments:
        paymentMethod === 'split'
          ? splitLegs
              .filter((l) => Number(l.amount) > 0)
              .map((l) => ({
                method: l.method,
                amount: Number(l.amount),
                referenceCode: l.referenceCode.trim() || undefined,
                verificationMode: l.method === 'cash' ? 'cash_tendered' : verificationMode,
              }))
          : undefined,
      originalCurrency: txCurrency || cur,
      exchangeRate: rate,
    };

    setSubmitting(true);
    try {
      if (!isOnline) {
        await enqueueOfflineOp({
          id: pendingMutationId,
          businessId: activeBusiness.id,
          type: 'sale',
          summary: `Offline POS Sale (${cart.length} items · ${formatMoney(grandTotal, cur, { decimals: dec })})`,
          payload,
          createdAt: new Date().toISOString(),
          status: 'queued',
        });
        await refreshQueue();
        setStatusBanner('Saved to offline queue. Will synchronize automatically when internet returns.');
        setCart([]);
        setAmountPaid('');
        setReferenceCode('');
        setPendingMutationId(crypto.randomUUID());
        return;
      }

      const res = await apiFetch<{
        sale: {
          receipt_number: string;
          created_at: string;
          subtotal: number;
          discount_amount: number;
          tax_amount: number;
          total_amount: number;
          amount_paid: number;
          balance_due: number;
          change_given: number;
          payment_method: string;
          items: Array<{ product_name: string; quantity: number; unit_price: number; line_total: number }>;
        };
      }>(`/api/businesses/${activeBusiness.id}/sales`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      const custName = customers.find((c) => c.id === customerId)?.full_name || null;
      setReceipt({
        businessName: activeBusiness.name,
        businessAddress: activeBusiness.address,
        businessPhone: activeBusiness.phone,
        receiptNumber: res.sale.receipt_number,
        createdAt: res.sale.created_at,
        currency: cur,
        decimals: dec,
        customerName: custName,
        paymentMethod: res.sale.payment_method,
        items: res.sale.items,
        subtotal: res.sale.subtotal,
        discountAmount: res.sale.discount_amount,
        taxAmount: res.sale.tax_amount,
        totalAmount: res.sale.total_amount,
        amountPaid: res.sale.amount_paid,
        balanceDue: res.sale.balance_due,
        changeGiven: res.sale.change_given,
        footerMessage: activeBusiness.receipt_footer,
      });

      // Refresh local product stock immediately
      const prodRes = await apiFetch<{ products: ProductRow[] }>(
        `/api/businesses/${activeBusiness.id}/products?branchId=${encodeURIComponent(activeBranchId || '')}`
      );
      setProducts(prodRes.products);
      setCart([]);
      setDiscountAmount('0');
      setAmountPaid('');
      setReferenceCode('');
      setPendingMutationId(crypto.randomUUID());
    } catch (err: unknown) {
      setError((err as Error).message || 'Checkout failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeBusiness) return null;

  const isElectronic = ['mpesa', 'bank_transfer', 'card', 'mobile_money'].includes(paymentMethod);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: Catalog & Scanner */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && search.trim()) {
                  const exact = products.find((p) => p.barcode === search.trim() || p.sku === search.trim());
                  if (exact) {
                    addToCart(exact);
                    setSearch('');
                  }
                }
              }}
              placeholder={t('pos.searchProducts')}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white ps-9 pe-3 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            onClick={() => setScannerOpen(true)}
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
          >
            <Camera className="h-4 w-4 text-blue-700" />
            {t('pos.scanBarcode')}
          </button>
        </div>

        {/* Category Filter Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setSelectedCategory(cat)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                selectedCategory === cat
                  ? 'bg-[#0F1E3D] text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              {cat === 'ALL' ? t('common.all') : cat}
            </button>
          ))}
        </div>

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            {t('common.noData')}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
            {filteredProducts.map((p) => {
              const stock = p.branch_stock ?? p.current_stock;
              return (
                <button
                  key={p.id}
                  onClick={() => addToCart(p)}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-3.5 text-start transition hover:border-blue-500 hover:bg-blue-50/30 active:scale-[0.99]"
                >
                  <div>
                    <div className="text-xs text-slate-400 truncate">{p.category_name || p.unit}</div>
                    <div className="mt-0.5 font-display text-sm font-semibold text-slate-900 line-clamp-2">
                      {p.name}
                    </div>
                  </div>
                  <div className="mt-3 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-blue-700 tabular-nums">
                      {formatMoney(p.selling_price, cur, { decimals: dec })}
                    </span>
                    <span
                      className={`text-[11px] font-medium tabular-nums ${
                        stock <= 0 ? 'text-red-600' : stock <= 5 ? 'text-amber-700' : 'text-slate-500'
                      }`}
                    >
                      {stock} {p.unit}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Cart & Checkout */}
      <div className="lg:col-span-5 xl:col-span-4">
        <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <ShoppingCart className="h-4 w-4 text-blue-700" />
              <h2 className="font-display text-base font-bold text-slate-900">{t('pos.cart')}</h2>
            </div>
            <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
              {cart.reduce((s, i) => s + i.quantity, 0)} items
            </span>
          </div>

          {!isOnline && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              <WifiOff className="h-4 w-4 shrink-0" />
              <span>Offline mode: Sale will be queued in IndexedDB and synced later.</span>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {statusBanner && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
              {statusBanner}
            </div>
          )}

          {/* Cart Items */}
          {cart.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">{t('pos.emptyCart')}</div>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
              {cart.map((item) => (
                <div key={item.product.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-slate-900">{item.product.name}</div>
                    <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {formatMoney(item.unitPrice, cur, { decimals: dec })} × {item.quantity}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((c) =>
                              c.product.id === item.product.id ? { ...c, quantity: c.quantity - 1 } : c
                            )
                            .filter((c) => c.quantity > 0)
                        )
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((c) =>
                            c.product.id === item.product.id ? { ...c, quantity: c.quantity + 1 } : c
                          )
                        )
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => setCart((prev) => prev.filter((c) => c.product.id !== item.product.id))}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-red-500 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Customer Selector */}
          <div className="space-y-1.5 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-700">{t('pos.customer')}</label>
              <button
                type="button"
                onClick={() => setQuickCustOpen(true)}
                className="flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <UserPlus className="h-3.5 w-3.5" />
                Quick Add
              </button>
            </div>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
            >
              <option value="">{t('pos.walkIn')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name} {c.phone ? `(${c.phone})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Discount & Multi-Currency */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">{t('pos.discount')} ({cur})</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Tender Currency</label>
              <select
                value={txCurrency}
                onChange={(e) => {
                  setTxCurrency(e.target.value);
                  if (e.target.value === cur) setExchangeRate('1');
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {txCurrency && txCurrency !== cur && (
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">
                Exchange Rate (1 {txCurrency} = ? {cur})
              </label>
              <input
                type="number"
                min="0.0001"
                step="0.0001"
                value={exchangeRate}
                onChange={(e) => setExchangeRate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono tabular-nums"
              />
            </div>
          )}

          {/* Totals */}
          <div className="space-y-1.5 border-t border-slate-100 pt-3 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>{t('pos.subtotal')}</span>
              <span className="font-mono tabular-nums">{formatMoney(subtotal, cur, { decimals: dec })}</span>
            </div>
            {orderDiscount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>{t('pos.discount')}</span>
                <span className="font-mono tabular-nums">-{formatMoney(orderDiscount, cur, { decimals: dec })}</span>
              </div>
            )}
            {taxAmount > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>{t('pos.tax')} ({activeBusiness.tax_rate}%)</span>
                <span className="font-mono tabular-nums">{formatMoney(taxAmount, cur, { decimals: dec })}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-950">
              <span>{t('pos.total')}</span>
              <span className="font-mono tabular-nums">{formatMoney(grandTotal, cur, { decimals: dec })}</span>
            </div>
          </div>

          {/* Payment Method */}
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <label className="block text-xs font-semibold text-slate-700">{t('pos.paymentMethod')}</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(['cash', 'mpesa', 'card', 'bank_transfer', 'mobile_money', 'credit', 'split'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`rounded-lg border px-2 py-2 text-[11px] font-semibold transition ${
                    paymentMethod === m
                      ? 'border-blue-700 bg-blue-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {t(`pos.pay.${m}` as Parameters<typeof t>[0])}
                </button>
              ))}
            </div>

            {paymentMethod !== 'split' && (
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  {t('pos.amountPaid')} ({txCurrency || cur})
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.value)}
                  placeholder={paymentMethod === 'credit' ? '0' : String(grandTotal)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono tabular-nums"
                />
              </div>
            )}

            {isElectronic && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 space-y-2">
                <div className="text-[11px] text-blue-900">{t('pos.verificationNote')}</div>
                <select
                  value={verificationMode}
                  onChange={(e) => setVerificationMode(e.target.value as 'manual_verified' | 'provider_callback')}
                  className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="manual_verified">Authorized Manual Confirmation</option>
                  <option value="provider_callback">Verified Provider Callback</option>
                </select>
                <input
                  type="text"
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value)}
                  placeholder={t('pos.verificationRef')}
                  className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
            )}

            {paymentMethod === 'split' && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                {splitLegs.map((leg, idx) => (
                  <div key={idx} className="grid grid-cols-3 gap-1.5">
                    <select
                      value={leg.method}
                      onChange={(e) =>
                        setSplitLegs((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, method: e.target.value as typeof leg.method } : l
                          )
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      <option value="cash">Cash</option>
                      <option value="mpesa">M-Pesa</option>
                      <option value="card">Card</option>
                      <option value="bank_transfer">Bank</option>
                    </select>
                    <input
                      type="number"
                      placeholder="Amount"
                      value={leg.amount}
                      onChange={(e) =>
                        setSplitLegs((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, amount: e.target.value } : l))
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono"
                    />
                    <input
                      type="text"
                      placeholder="Ref (if elec)"
                      value={leg.referenceCode}
                      onChange={(e) =>
                        setSplitLegs((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, referenceCode: e.target.value } : l))
                        )
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono"
                    />
                  </div>
                ))}
              </div>
            )}

            {changeDue > 0 && (
              <div className="flex justify-between rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">
                <span>{t('pos.change')}</span>
                <span className="font-mono tabular-nums">{formatMoney(changeDue, cur, { decimals: dec })}</span>
              </div>
            )}
            {balanceDue > 0 && paymentMethod !== 'split' && (
              <div className="flex justify-between rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
                <span>{t('pos.balanceDue')}</span>
                <span className="font-mono tabular-nums">{formatMoney(balanceDue, cur, { decimals: dec })}</span>
              </div>
            )}
          </div>

          <button
            onClick={handleCompleteSale}
            disabled={cart.length === 0 || submitting}
            className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-xl bg-blue-700 py-3 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {submitting ? t('common.loading') : t('pos.completeSale')}
          </button>
        </div>
      </div>

      <BarcodeScannerModal
        open={scannerOpen}
        onDetected={handleBarcodeDetected}
        onClose={() => setScannerOpen(false)}
      />

      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />

      {/* Quick Customer Modal */}
      {quickCustOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleQuickCustomer} className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">{t('cust.addCustomer')}</h3>
            <input
              type="text"
              required
              placeholder={t('auth.fullName')}
              value={newCustName}
              onChange={(e) => setNewCustName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="tel"
              placeholder={t('auth.phone')}
              value={newCustPhone}
              onChange={(e) => setNewCustPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setQuickCustOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">
                {t('common.save')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
