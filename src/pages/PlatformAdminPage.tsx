import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Lock, Megaphone, ShieldCheck } from 'lucide-react';
import { apiFetch, setMemoryAdminToken } from '../lib/api';

interface AdminOverview {
  stats: {
    totalUsers: number;
    totalBusinesses: number;
    totalSalesRecorded: number;
    totalProducts: number;
    openTickets: number;
    sqliteVersion: string;
  };
  businesses: Array<{
    id: string;
    name: string;
    category: string;
    country: string;
    currency: string;
    owner_name: string;
    subscription_id: string;
    subscription_status: string;
    payment_reference: string | null;
    plan_name: string;
  }>;
  plans: Array<{
    id: string;
    name: string;
    monthly_price_kes: number;
    max_businesses: number;
    max_branches: number;
    max_employees: number;
  }>;
  tickets: Array<{
    id: string;
    ticket_type: string;
    subject: string;
    message: string;
    status: string;
    user_email: string;
  }>;
  announcements: Array<{ id: string; title: string; message: string; severity: string }>;
}

export const PlatformAdminPage: React.FC = () => {
  const [needsClaim, setNeedsClaim] = useState<boolean | null>(null);
  const [authed, setAuthed] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [data, setData] = useState<AdminOverview | null>(null);

  const [annTitle, setAnnTitle] = useState('');
  const [annMsg, setAnnMsg] = useState('');

  const loadOverview = async () => {
    try {
      const ov = await apiFetch<AdminOverview>('/api/admin/overview', { useAdminToken: true });
      setData(ov);
      setAuthed(true);
    } catch {
      setAuthed(false);
    }
  };

  useEffect(() => {
    apiFetch<{ configured: boolean; needsFirstRunClaim: boolean }>('/api/admin/status')
      .then((res) => {
        setNeedsClaim(res.needsFirstRunClaim);
        if (!res.needsFirstRunClaim) loadOverview();
      })
      .catch(() => {});
  }, []);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const endpoint = needsClaim ? '/api/admin/claim' : '/api/admin/login';
      const res = await apiFetch<{ token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify({ passcode }),
      });
      setMemoryAdminToken(res.token);
      setNeedsClaim(false);
      setPasscode('');
      await loadOverview();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  if (!authed) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 shadow-sm space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F1E3D] text-white">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h1 className="font-display text-lg font-bold text-slate-900">DukaFlow Platform Admin</h1>
                <p className="text-xs text-slate-500">Isolated system administration</p>
              </div>
            </div>
            <Link to="/" className="text-xs font-medium text-blue-700 hover:underline flex items-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" /> App
            </Link>
          </div>

          {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}

          {needsClaim && (
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              First-run setup: Set your administrator passcode (8+ characters) to claim isolated platform admin access.
            </div>
          )}

          <form onSubmit={handleAuth} className="space-y-4">
            <div className="relative">
              <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                required
                minLength={8}
                placeholder={needsClaim ? 'Choose new admin passcode' : 'Enter administrator passcode'}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 py-2.5 ps-9 pe-3 text-sm"
              />
            </div>
            <button type="submit" className="w-full rounded-lg bg-[#0F1E3D] py-2.5 text-sm font-semibold text-white">
              {needsClaim ? 'Claim & Enter Admin Console' : 'Unlock Admin Console'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6 space-y-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900">DukaFlow Platform Console</h1>
            <p className="text-xs text-slate-500">SQLite {data?.stats.sqliteVersion} · Multi-tenant platform oversight</p>
          </div>
          <div className="flex gap-2">
            <Link to="/" className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700">
              Return to App
            </Link>
            <button
              onClick={async () => {
                await apiFetch('/api/admin/logout', { method: 'POST', useAdminToken: true });
                setMemoryAdminToken(null);
                setAuthed(false);
              }}
              className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white"
            >
              Lock Console
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            ['Users', data?.stats.totalUsers],
            ['Businesses', data?.stats.totalBusinesses],
            ['Sales Recorded', data?.stats.totalSalesRecorded],
            ['Total Products', data?.stats.totalProducts],
            ['Open Tickets', data?.stats.openTickets],
          ].map(([label, val]) => (
            <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">{label}</div>
              <div className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">{val ?? 0}</div>
            </div>
          ))}
        </div>

        {/* Registered Businesses & Subscription Verification */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-display text-base font-bold text-slate-900 mb-3">Registered Businesses & Subscriptions</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-slate-500">
                  <th className="py-2 text-start">Business</th>
                  <th className="py-2 text-start">Owner</th>
                  <th className="py-2 text-start">Region / Currency</th>
                  <th className="py-2 text-start">Plan / Status</th>
                  <th className="py-2 text-end">Verify</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data?.businesses.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 font-semibold text-slate-900">{b.name}</td>
                    <td className="py-2.5 text-slate-600">{b.owner_name}</td>
                    <td className="py-2.5 text-slate-600">{b.country} · {b.currency}</td>
                    <td className="py-2.5">
                      {b.plan_name} ({b.subscription_status})
                      {b.payment_reference && <div className="font-mono text-[11px] text-blue-700">Ref: {b.payment_reference}</div>}
                    </td>
                    <td className="py-2.5 text-end">
                      {b.subscription_status === 'pending_verification' && (
                        <button
                          onClick={async () => {
                            await apiFetch(`/api/admin/subscriptions/${b.subscription_id}/verify`, {
                              method: 'POST',
                              useAdminToken: true,
                              body: JSON.stringify({ action: 'approve' }),
                            });
                            loadOverview();
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Activate
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Dynamic Plan Pricing */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-display text-base font-bold text-slate-900 mb-3">Subscription Plan Pricing (KES)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {data?.plans.map((p) => (
              <div key={p.id} className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <div className="font-bold text-slate-900">{p.name}</div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    defaultValue={p.monthly_price_kes}
                    onBlur={async (e) => {
                      await apiFetch(`/api/admin/plans/${p.id}`, {
                        method: 'PATCH',
                        useAdminToken: true,
                        body: JSON.stringify({ monthlyPriceKes: Number(e.target.value) }),
                      });
                      loadOverview();
                    }}
                    className="w-28 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                  <span className="text-slate-500">KES / mo</span>
                </div>
                <div className="text-slate-500">Limits: {p.max_businesses} biz · {p.max_branches} branches · {p.max_employees} staff</div>
              </div>
            ))}
          </div>
        </div>

        {/* Support Tickets & Announcements */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-slate-900">Support Requests</h2>
            {data?.tickets.length === 0 ? (
              <p className="text-xs text-slate-400">No tickets yet.</p>
            ) : (
              data?.tickets.map((tk) => (
                <div key={tk.id} className="rounded-lg border border-slate-200 p-3 text-xs space-y-1.5">
                  <div className="flex justify-between font-semibold">
                    <span>{tk.subject}</span>
                    <span className="text-blue-700 capitalize">{tk.status}</span>
                  </div>
                  <div className="text-slate-500">{tk.user_email} · {tk.message}</div>
                  {tk.status !== 'resolved' && (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/tickets/${tk.id}`, {
                          method: 'PATCH',
                          useAdminToken: true,
                          body: JSON.stringify({ status: 'resolved', adminResponse: 'Reviewed and resolved by platform support.' }),
                        });
                        loadOverview();
                      }}
                      className="rounded-md bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      Mark Resolved
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch('/api/admin/announcements', {
                method: 'POST',
                useAdminToken: true,
                body: JSON.stringify({ title: annTitle, message: annMsg, severity: 'info' }),
              });
              setAnnTitle('');
              setAnnMsg('');
              loadOverview();
            }}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
          >
            <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Megaphone className="h-4 w-4 text-blue-700" />
              Broadcast Platform Announcement
            </h2>
            <input type="text" required placeholder="Announcement title" value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <textarea required rows={3} placeholder="Message to businesses..." value={annMsg} onChange={(e) => setAnnMsg(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">
              Publish Announcement
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
