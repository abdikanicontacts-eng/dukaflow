import React, { useEffect, useState } from 'react';
import { Check, CreditCard, Download, Globe, KeyRound, Save, ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { formatMoney, SUPPORTED_CURRENCIES } from '../lib/currency';

interface Plan {
  id: string;
  code: string;
  name: string;
  description: string;
  monthly_price_kes: number;
  max_businesses: number;
  max_branches: number;
  max_employees: number;
  features_json: string;
}

const PAYMENT_PROVIDERS = [
  { id: 'mpesa', name: 'M-Pesa (Safaricom Daraja)', countries: 'KE, TZ' },
  { id: 'airtel_money', name: 'Airtel Money', countries: 'KE, UG, TZ, RW' },
  { id: 'mtn_momo', name: 'MTN Mobile Money', countries: 'UG, RW, GH' },
  { id: 'stripe', name: 'Stripe Cards', countries: 'Global' },
  { id: 'paypal', name: 'PayPal', countries: 'Global' },
  { id: 'bank_transfer', name: 'Direct Bank Transfer', countries: 'Global' },
];

export const SettingsPage: React.FC = () => {
  const { user, activeBusiness, refreshBusinesses, refreshSession, logout } = useAuth();
  const { t, language, availableLanguages, setLanguage } = useI18n();

  const [tab, setTab] = useState<'business' | 'payments' | 'subscription' | 'account'>('business');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  // Business fields
  const [bizName, setBizName] = useState('');
  const [bizCurrency, setBizCurrency] = useState('KES');
  const [taxRate, setTaxRate] = useState('0');
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [receiptFooter, setReceiptFooter] = useState('');
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);

  // Account fields
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Subscriptions & Providers
  const [plans, setPlans] = useState<Plan[]>([]);
  const [currentSub, setCurrentSub] = useState<{ plan_id: string; plan_name: string; status: string; payment_reference: string | null } | null>(null);
  const [upgradeRef, setUpgradeRef] = useState('');
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [integrations, setIntegrations] = useState<Array<{ provider: string; is_enabled: number; is_configured: number }>>([]);

  const isOwner = activeBusiness?.member_role === 'owner';

  useEffect(() => {
    if (!activeBusiness) return;
    setBizName(activeBusiness.name);
    setBizCurrency(activeBusiness.currency);
    setTaxRate(String(activeBusiness.tax_rate || 0));
    setTaxInclusive(Boolean(activeBusiness.tax_inclusive));
    setReceiptFooter(activeBusiness.receipt_footer || '');

    apiFetch<{ settings: { allow_negative_stock: number } }>(`/api/businesses/${activeBusiness.id}/settings`)
      .then((res) => setAllowNegativeStock(Boolean(res.settings?.allow_negative_stock)))
      .catch(() => {});

    apiFetch<{ plans: Plan[]; subscription: typeof currentSub }>(
      `/api/businesses/${activeBusiness.id}/subscription`
    )
      .then((res) => {
        setPlans(res.plans);
        setCurrentSub(res.subscription);
      })
      .catch(() => {});

    if (['owner', 'manager'].includes(activeBusiness.member_role)) {
      apiFetch<{ integrations: typeof integrations }>(
        `/api/businesses/${activeBusiness.id}/payment-integrations`
      )
        .then((res) => setIntegrations(res.integrations))
        .catch(() => {});
    }
  }, [activeBusiness?.id]);

  const handleSaveBusiness = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    setMessage('');
    try {
      const dec = SUPPORTED_CURRENCIES.find((c) => c.code === bizCurrency)?.decimals ?? 2;
      await apiFetch(`/api/businesses/${activeBusiness.id}/settings`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: bizName,
          currency: bizCurrency,
          currencyDecimals: dec,
          preferredLanguage: language,
          taxRate: Number(taxRate) || 0,
          taxInclusive,
          receiptFooter,
          allowNegativeStock,
        }),
      });
      await refreshBusinesses();
      setMessage('Business settings saved.');
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName, phone, preferredLanguage: language }),
      });
      await refreshSession();
      setMessage('Account profile updated.');
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Password changed successfully.');
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handlePlanRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness || !selectedPlanId) return;
    setError('');
    setMessage('');
    try {
      const res = await apiFetch<{ status: string }>(
        `/api/businesses/${activeBusiness.id}/subscription/request-change`,
        {
          method: 'POST',
          body: JSON.stringify({ planId: selectedPlanId, paymentReference: upgradeRef }),
        }
      );
      setMessage(
        res.status === 'pending_verification'
          ? 'Upgrade request submitted with payment reference and awaits verification.'
          : 'Subscription updated.'
      );
      setUpgradeRef('');
      setSelectedPlanId('');
      const subRes = await apiFetch<{ plans: Plan[]; subscription: typeof currentSub }>(
        `/api/businesses/${activeBusiness.id}/subscription`
      );
      setCurrentSub(subRes.subscription);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleToggleProvider = async (providerId: string, currentlyEnabled: boolean) => {
    if (!activeBusiness) return;
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/payment-integrations/${providerId}`, {
        method: 'PUT',
        body: JSON.stringify({
          country: activeBusiness.country,
          isEnabled: !currentlyEnabled,
          hasCredentials: false,
        }),
      });
      const res = await apiFetch<{ integrations: typeof integrations }>(
        `/api/businesses/${activeBusiness.id}/payment-integrations`
      );
      setIntegrations(res.integrations);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleDownloadBackup = async () => {
    if (!activeBusiness) return;
    try {
      const [products, sales, customers, expenses] = await Promise.all([
        apiFetch(`/api/businesses/${activeBusiness.id}/products`),
        apiFetch(`/api/businesses/${activeBusiness.id}/sales`),
        apiFetch(`/api/businesses/${activeBusiness.id}/customers`),
        apiFetch(`/api/businesses/${activeBusiness.id}/expenses`).catch(() => ({ expenses: [] })),
      ]);
      const blob = new Blob(
        [JSON.stringify({ exportedAt: new Date().toISOString(), business: activeBusiness, products, sales, customers, expenses }, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${activeBusiness.name.replace(/\s+/g, '_')}_backup.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  if (!activeBusiness) return null;

  return (
    <div className="space-y-5 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">{t('nav.settings')}</h1>
        <p className="text-xs text-slate-500">Business configuration, localization, billing, and account security</p>
      </div>

      {message && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">{message}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">{error}</div>}

      <div className="flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1 w-fit">
        {[
          { id: 'business', label: 'Business & Tax' },
          { id: 'payments', label: 'Payment Providers' },
          { id: 'subscription', label: 'Subscription' },
          { id: 'account', label: 'Account & Security' },
        ].map((tItem) => (
          <button
            key={tItem.id}
            onClick={() => setTab(tItem.id as typeof tab)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
              tab === tItem.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {tItem.label}
          </button>
        ))}
      </div>

      {tab === 'business' && (
        <form onSubmit={handleSaveBusiness} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('biz.name')}</label>
              <input type="text" disabled={!isOwner} value={bizName} onChange={(e) => setBizName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('biz.currency')}</label>
              <select disabled={!isOwner} value={bizCurrency} onChange={(e) => setBizCurrency(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-50">
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>{c.code} — {c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.language')}</label>
              <div className="relative">
                <Globe className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <select value={language} onChange={(e) => setLanguage(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white py-2 ps-9 pe-3 text-sm">
                  {availableLanguages.map((l) => (
                    <option key={l.code} value={l.code}>{l.nativeName} ({l.name})</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('biz.taxRate')}</label>
              <input type="number" step="0.1" min="0" disabled={!isOwner} value={taxRate} onChange={(e) => setTaxRate(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('biz.receiptFooter')}</label>
              <input type="text" disabled={!isOwner} value={receiptFooter} onChange={(e) => setReceiptFooter(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" disabled={!isOwner} checked={taxInclusive} onChange={(e) => setTaxInclusive(e.target.checked)} className="h-4 w-4 rounded" />
              {t('biz.taxInclusive')}
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" disabled={!isOwner} checked={allowNegativeStock} onChange={(e) => setAllowNegativeStock(e.target.checked)} className="h-4 w-4 rounded" />
              Allow POS sales when stock reaches zero
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <button type="button" onClick={handleDownloadBackup} className="flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700">
              <Download className="h-3.5 w-3.5" />
              Export Full JSON Backup
            </button>
            {isOwner && (
              <button type="submit" className="flex items-center gap-1.5 rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white">
                <Save className="h-3.5 w-3.5" />
                {t('common.save')}
              </button>
            )}
          </div>
        </form>
      )}

      {tab === 'payments' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <p className="text-xs text-slate-600">
            Configure payment providers available in your country. Automated live confirmation requires merchant API credentials & webhooks configured on the server; otherwise authorized staff confirm payments manually at checkout.
          </p>
          <div className="divide-y divide-slate-100">
            {PAYMENT_PROVIDERS.map((prov) => {
              const record = integrations.find((i) => i.provider === prov.id);
              const enabled = Boolean(record?.is_enabled);
              return (
                <div key={prov.id} className="flex items-center justify-between py-3.5">
                  <div>
                    <div className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-blue-700" />
                      {prov.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      Regions: {prov.countries} · Status:{' '}
                      {record?.is_configured ? 'API Credentials Configured' : 'Manual Confirmation Ready (Credentials Not Configured)'}
                    </div>
                  </div>
                  {isOwner && (
                    <button
                      onClick={() => handleToggleProvider(prov.id, enabled)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        enabled ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'border border-slate-300 text-slate-700'
                      }`}
                    >
                      {enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'subscription' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5 flex items-center justify-between">
            <div>
              <div className="text-xs text-slate-500">Current Plan</div>
              <div className="font-display text-lg font-bold text-slate-900">{currentSub?.plan_name || 'Free Starter'}</div>
            </div>
            <div className="text-xs font-semibold capitalize text-blue-700">
              Status: {currentSub?.status?.replace('_', ' ') || 'active'}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {plans.map((p) => {
              const feats = JSON.parse(p.features_json || '[]') as string[];
              const isCurrent = currentSub?.plan_id === p.id;
              return (
                <div key={p.id} className={`rounded-2xl border p-5 flex flex-col justify-between bg-white ${isCurrent ? 'border-blue-600' : 'border-slate-200'}`}>
                  <div>
                    <div className="font-display text-base font-bold text-slate-900">{p.name}</div>
                    <div className="mt-1 font-mono text-2xl font-bold text-blue-700 tabular-nums">
                      {formatMoney(p.monthly_price_kes, 'KES', { decimals: 0 })}
                      <span className="text-xs font-normal text-slate-500"> / mo</span>
                    </div>
                    <p className="mt-2 text-xs text-slate-600">{p.description}</p>
                    <ul className="mt-4 space-y-1.5 text-xs text-slate-700">
                      {feats.map((f, idx) => (
                        <li key={idx} className="flex items-start gap-1.5">
                          <Check className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {isOwner && !isCurrent && (
                    <button
                      onClick={() => setSelectedPlanId(p.id)}
                      className="mt-5 w-full rounded-lg border border-blue-700 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      Select {p.name}
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {selectedPlanId && (
            <form onSubmit={handlePlanRequest} className="rounded-xl border border-blue-200 bg-blue-50/60 p-5 space-y-3">
              <div className="text-xs font-semibold text-slate-900">
                Submit Plan Change (Paid plans require verified payment reference confirmation)
              </div>
              <input
                type="text"
                placeholder="M-Pesa / Bank / Card Payment Reference"
                value={upgradeRef}
                onChange={(e) => setUpgradeRef(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono"
              />
              <div className="flex gap-2">
                <button type="button" onClick={() => setSelectedPlanId('')} className="rounded-lg border bg-white px-4 py-2 text-xs font-semibold">
                  {t('common.cancel')}
                </button>
                <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">
                  Submit Request
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {tab === 'account' && (
        <div className="space-y-5">
          <form onSubmit={handleSaveProfile} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900">User Profile</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.fullName')}</label>
                <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.phone')}</label>
                <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              </div>
            </div>
            <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">
              Update Profile
            </button>
          </form>

          <form onSubmit={handleChangePassword} className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-blue-700" />
              Change Password
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <input type="password" required placeholder="Current Password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
              <input type="password" required minLength={8} placeholder="New Password (8+ chars)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            </div>
            <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white">
              Update Password
            </button>
          </form>

          <div className="rounded-2xl border border-red-200 bg-white p-6 flex items-center justify-between">
            <div>
              <div className="font-display text-sm font-bold text-red-700 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4" />
                Request Account Deletion
              </div>
              <p className="text-xs text-slate-500 mt-0.5">Marks your personal account for deletion and signs you out.</p>
            </div>
            <button
              onClick={async () => {
                await apiFetch('/api/auth/delete-account', { method: 'POST' });
                await logout();
              }}
              className="rounded-lg border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700"
            >
              Delete Account
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
