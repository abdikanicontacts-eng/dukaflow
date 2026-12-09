import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Barcode,
  Copy,
  Download,
  Edit3,
  History,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney } from '../lib/currency';
import { exportToCsv } from '../lib/exports';
import { BarcodeLabelModal } from '../components/BarcodeLabelModal';

interface Product {
  id: string;
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  category_id: string | null;
  category_name: string | null;
  brand: string | null;
  unit: string;
  purchase_price: number;
  selling_price: number;
  wholesale_price: number;
  current_stock: number;
  branch_stock: number;
  min_stock_level: number;
  max_stock_level: number;
  expiry_date: string | null;
}

interface Movement {
  id: string;
  product_name: string;
  branch_name: string;
  movement_type: string;
  quantity_change: number;
  stock_before: number;
  stock_after: number;
  reason: string;
  performed_by_name: string;
  created_at: string;
}

export const InventoryPage: React.FC = () => {
  const { activeBusiness, branches, activeBranchId } = useAuth();
  const { t, formatDate } = useI18n();

  const [tab, setTab] = useState<'products' | 'movements'>('products');
  const [products, setProducts] = useState<Product[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Product | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [labelProduct, setLabelProduct] = useState<Product | null>(null);

  // Product Form State
  const [name, setName] = useState('');
  const [categoryName, setCategoryName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [brand, setBrand] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [sellingPrice, setSellingPrice] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('0');
  const [currentStock, setCurrentStock] = useState('0');
  const [minStockLevel, setMinStockLevel] = useState('5');
  const [expiryDate, setExpiryDate] = useState('');

  // Adjust Form State
  const [adjType, setAdjType] = useState<'adjustment' | 'damaged' | 'expired' | 'return'>('adjustment');
  const [adjQty, setAdjQty] = useState('');
  const [adjReason, setAdjReason] = useState('');

  // Transfer Form State
  const [trProductId, setTrProductId] = useState('');
  const [trFromBranch, setTrFromBranch] = useState('');
  const [trToBranch, setTrToBranch] = useState('');
  const [trQty, setTrQty] = useState('');
  const [trNotes, setTrNotes] = useState('');

  const cur = activeBusiness?.currency || 'KES';
  const dec = activeBusiness?.currency_decimals ?? 2;
  const canEdit = ['owner', 'manager', 'inventory_manager'].includes(activeBusiness?.member_role || '');

  const loadAll = async () => {
    if (!activeBusiness) return;
    setLoading(true);
    try {
      const prodRes = await apiFetch<{ products: Product[] }>(
        `/api/businesses/${activeBusiness.id}/products?branchId=${encodeURIComponent(activeBranchId || '')}`
      );
      setProducts(prodRes.products);
      if (canEdit) {
        const movRes = await apiFetch<{ movements: Movement[] }>(
          `/api/businesses/${activeBusiness.id}/inventory/movements`
        );
        setMovements(movRes.movements);
      }
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [activeBusiness?.id, activeBranchId]);

  const openNewProduct = (template?: Product) => {
    setEditing(template && template.id ? null : null);
    setName(template ? `${template.name} (Copy)` : '');
    setCategoryName(template?.category_name || '');
    setSku('');
    setBarcode('');
    setBrand(template?.brand || '');
    setUnit(template?.unit || 'pcs');
    setPurchasePrice(template ? String(template.purchase_price) : '');
    setSellingPrice(template ? String(template.selling_price) : '');
    setWholesalePrice(template ? String(template.wholesale_price) : '0');
    setCurrentStock(template ? '0' : '0');
    setMinStockLevel(template ? String(template.min_stock_level) : '5');
    setExpiryDate(template?.expiry_date || '');
    setFormOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditing(p);
    setName(p.name);
    setCategoryName(p.category_name || '');
    setSku(p.sku || '');
    setBarcode(p.barcode || '');
    setBrand(p.brand || '');
    setUnit(p.unit);
    setPurchasePrice(String(p.purchase_price));
    setSellingPrice(String(p.selling_price));
    setWholesalePrice(String(p.wholesale_price));
    setCurrentStock(String(p.current_stock));
    setMinStockLevel(String(p.min_stock_level));
    setExpiryDate(p.expiry_date || '');
    setFormOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    try {
      const payload = {
        name,
        categoryName,
        sku: sku || null,
        barcode: barcode || null,
        brand: brand || null,
        unit,
        purchasePrice: Number(purchasePrice) || 0,
        sellingPrice: Number(sellingPrice) || 0,
        wholesalePrice: Number(wholesalePrice) || 0,
        currentStock: Number(currentStock) || 0,
        minStockLevel: Number(minStockLevel) || 5,
        expiryDate: expiryDate || null,
        branchId: activeBranchId,
      };
      if (editing) {
        await apiFetch(`/api/businesses/${activeBusiness.id}/products/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch(`/api/businesses/${activeBusiness.id}/products`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setFormOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleDeleteProduct = async (p: Product) => {
    if (!activeBusiness) return;
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/products/${p.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness || !adjustTarget) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/inventory/adjust`, {
        method: 'POST',
        body: JSON.stringify({
          productId: adjustTarget.id,
          branchId: activeBranchId || branches[0]?.id,
          movementType: adjType,
          quantityChange: Number(adjQty),
          reason: adjReason,
        }),
      });
      setAdjustTarget(null);
      setAdjQty('');
      setAdjReason('');
      await loadAll();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/inventory/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          productId: trProductId,
          fromBranchId: trFromBranch,
          toBranchId: trToBranch,
          quantity: Number(trQty),
          notes: trNotes,
        }),
      });
      setTransferOpen(false);
      await loadAll();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeBusiness) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) return;
    const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
    const parsed = lines.slice(1).map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => {
        obj[h] = cols[i] || '';
      });
      return {
        name: obj.name || obj.product_name,
        categoryName: obj.category || obj.category_name,
        sku: obj.sku,
        barcode: obj.barcode,
        unit: obj.unit || 'pcs',
        purchasePrice: Number(obj.purchase_price || obj.cost || 0),
        sellingPrice: Number(obj.selling_price || obj.price || 0),
        currentStock: Number(obj.stock || obj.current_stock || 0),
      };
    });
    await apiFetch(`/api/businesses/${activeBusiness.id}/products/import`, {
      method: 'POST',
      body: JSON.stringify({ products: parsed }),
    });
    await loadAll();
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (stockFilter === 'low' && !(p.current_stock > 0 && p.current_stock <= p.min_stock_level)) return false;
      if (stockFilter === 'out' && p.current_stock > 0) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.toLowerCase().includes(q)) ||
        (p.category_name && p.category_name.toLowerCase().includes(q))
      );
    });
  }, [products, search, stockFilter]);

  const totalValuation = products.reduce((s, p) => s + p.current_stock * p.purchase_price, 0);

  if (!activeBusiness) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('inv.title')}</h1>
          <p className="text-xs text-slate-500">
            {products.length} products · Valuation:{' '}
            <span className="font-mono font-semibold text-slate-800 tabular-nums">
              {formatMoney(totalValuation, cur, { decimals: dec })}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && branches.length > 1 && (
            <button
              onClick={() => {
                setTrProductId(products[0]?.id || '');
                setTrFromBranch(branches[0]?.id || '');
                setTrToBranch(branches[1]?.id || '');
                setTransferOpen(true);
              }}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              {t('inv.transferStock')}
            </button>
          )}
          {canEdit && (
            <label className="flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" />
              {t('inv.importCsv')}
              <input type="file" accept=".csv" onChange={handleCsvImport} className="hidden" />
            </label>
          )}
          <button
            onClick={() =>
              exportToCsv(
                `${activeBusiness.name}_inventory`,
                products.map((p) => ({
                  name: p.name,
                  sku: p.sku,
                  barcode: p.barcode,
                  category: p.category_name,
                  unit: p.unit,
                  purchase_price: p.purchase_price,
                  selling_price: p.selling_price,
                  current_stock: p.current_stock,
                }))
              )
            }
            className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            {t('common.exportCsv')}
          </button>
          {canEdit && (
            <button
              onClick={() => openNewProduct()}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              {t('inv.addProduct')}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Tabs + Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit">
          <button
            onClick={() => setTab('products')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === 'products' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            Products
          </button>
          {canEdit && (
            <button
              onClick={() => setTab('movements')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                tab === 'movements' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              {t('inv.movements')}
            </button>
          )}
        </div>

        {tab === 'products' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('common.search')}
                className="h-9 rounded-lg border border-slate-200 bg-white ps-8 pe-3 text-xs"
              />
            </div>
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value as 'all' | 'low' | 'out')}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
            >
              <option value="all">{t('common.all')}</option>
              <option value="low">{t('inv.lowStockBadge')}</option>
              <option value="out">{t('inv.outOfStockBadge')}</option>
            </select>
          </div>
        )}
      </div>

      {/* Table Views */}
      {tab === 'products' ? (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{t('inv.productName')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('inv.sku')} / {t('inv.barcode')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('inv.category')}</th>
                  <th className="px-4 py-3 text-end font-semibold">{t('inv.purchasePrice')}</th>
                  <th className="px-4 py-3 text-end font-semibold">{t('inv.sellingPrice')}</th>
                  <th className="px-4 py-3 text-end font-semibold">{t('inv.stock')}</th>
                  <th className="px-4 py-3 text-end font-semibold">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      {t('common.loading')}
                    </td>
                  </tr>
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400">
                      {t('common.noData')}
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        {p.brand && <div className="text-[11px] text-slate-400">{p.brand}</div>}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                        <div>{p.sku}</div>
                        <div className="text-slate-400">{p.barcode}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{p.category_name || '—'}</td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums text-slate-600">
                        {formatMoney(p.purchase_price, cur, { decimals: dec })}
                      </td>
                      <td className="px-4 py-3 text-end font-mono font-semibold tabular-nums text-slate-900">
                        {formatMoney(p.selling_price, cur, { decimals: dec })}
                      </td>
                      <td className="px-4 py-3 text-end font-mono tabular-nums">
                        <span
                          className={`font-semibold ${
                            p.current_stock <= 0
                              ? 'text-red-700'
                              : p.current_stock <= p.min_stock_level
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                          }`}
                        >
                          {p.current_stock} {p.unit}
                        </span>
                        <div className="text-[10px] text-slate-400">
                          {p.current_stock <= 0
                            ? t('inv.outOfStockBadge')
                            : p.current_stock <= p.min_stock_level
                            ? t('inv.lowStockBadge')
                            : t('inv.inStockBadge')}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => setLabelProduct(p)}
                            title={t('inv.printLabel')}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Barcode className="h-4 w-4" />
                          </button>
                          {canEdit && (
                            <>
                              <button
                                onClick={() => setAdjustTarget(p)}
                                title={t('inv.adjustStock')}
                                className="rounded-lg p-1.5 text-blue-700 hover:bg-blue-50"
                              >
                                <SlidersHorizontal className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => openNewProduct(p)}
                                title="Duplicate"
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                              >
                                <Copy className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => openEditProduct(p)}
                                title={t('common.edit')}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                              <button
                                onClick={() => handleDeleteProduct(p)}
                                title={t('common.delete')}
                                className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="h-4 w-4" />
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
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-start font-semibold">{t('common.date')}</th>
                  <th className="px-4 py-3 text-start font-semibold">{t('inv.productName')}</th>
                  <th className="px-4 py-3 text-start font-semibold">Branch</th>
                  <th className="px-4 py-3 text-start font-semibold">Type</th>
                  <th className="px-4 py-3 text-end font-semibold">Delta</th>
                  <th className="px-4 py-3 text-end font-semibold">Before → After</th>
                  <th className="px-4 py-3 text-start font-semibold">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5 text-slate-500">{formatDate(m.created_at)}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{m.product_name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{m.branch_name}</td>
                    <td className="px-4 py-2.5 capitalize text-slate-700">{m.movement_type.replace('_', ' ')}</td>
                    <td
                      className={`px-4 py-2.5 text-end font-mono font-bold tabular-nums ${
                        m.quantity_change >= 0 ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {m.quantity_change >= 0 ? `+${m.quantity_change}` : m.quantity_change}
                    </td>
                    <td className="px-4 py-2.5 text-end font-mono tabular-nums text-slate-600">
                      {m.stock_before} → {m.stock_after}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{m.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleSaveProduct} className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="font-display text-base font-bold text-slate-900">
              {editing ? t('common.edit') : t('inv.addProduct')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.productName')}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.category')}</label>
                <input
                  type="text"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder="Beverages, Grains, Electronics..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.brand')}</label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.sku')}</label>
                <input
                  type="text"
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.barcode')}</label>
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="Auto-generated if blank"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.purchasePrice')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.sellingPrice')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.wholesalePrice')}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={wholesalePrice}
                  onChange={(e) => setWholesalePrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.unit')}</label>
                <input
                  type="text"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              {!editing && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.stock')}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={currentStock}
                    onChange={(e) => setCurrentStock(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('inv.minStock')}</label>
                <input
                  type="number"
                  min="0"
                  value={minStockLevel}
                  onChange={(e) => setMinStockLevel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date (Optional)</label>
                <input
                  type="date"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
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

      {/* Stock Adjustment Modal */}
      {adjustTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleAdjustStock} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">
              {t('inv.adjustStock')} — {adjustTarget.name}
            </h3>
            <select
              value={adjType}
              onChange={(e) => setAdjType(e.target.value as typeof adjType)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="adjustment">Manual Stock Count / Adjustment (+ or -)</option>
              <option value="return">Customer / Stock Return (+)</option>
              <option value="damaged">Damaged Stock (-)</option>
              <option value="expired">Expired Stock (-)</option>
            </select>
            <input
              type="number"
              required
              step="0.01"
              placeholder="Quantity change (e.g. 10 or -3)"
              value={adjQty}
              onChange={(e) => setAdjQty(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <input
              type="text"
              required
              placeholder="Mandatory reason (e.g. Physical count variance)"
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustTarget(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">
                {t('common.confirm')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inter-Branch Transfer Modal */}
      {transferOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleTransfer} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">{t('inv.transferStock')}</h3>
            <select
              value={trProductId}
              onChange={(e) => setTrProductId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.current_stock} total)
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={trFromBranch}
                onChange={(e) => setTrFromBranch(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    From: {b.name}
                  </option>
                ))}
              </select>
              <select
                value={trToBranch}
                onChange={(e) => setTrToBranch(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    To: {b.name}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              placeholder="Quantity"
              value={trQty}
              onChange={(e) => setTrQty(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
            <input
              type="text"
              placeholder="Transfer notes"
              value={trNotes}
              onChange={(e) => setTrNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTransferOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                {t('common.cancel')}
              </button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">
                Transfer
              </button>
            </div>
          </form>
        </div>
      )}

      <BarcodeLabelModal
        product={labelProduct ? { ...labelProduct, sku: labelProduct.sku || undefined, barcode: labelProduct.barcode || undefined } : null}
        currency={cur}
        decimals={dec}
        onClose={() => setLabelProduct(null)}
      />
    </div>
  );
};
