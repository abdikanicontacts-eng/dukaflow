import React, { useEffect, useState } from 'react';
import { Building, Plus, Shield, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';

interface Employee {
  id: string;
  full_name: string;
  email: string;
  phone: string | null;
  role: 'owner' | 'manager' | 'cashier' | 'inventory_manager' | 'accountant';
  branch_id: string | null;
  branch_name: string | null;
  status: 'active' | 'inactive' | 'invited';
}

interface AuditLog {
  id: string;
  actor_name: string | null;
  action: string;
  entity_type: string;
  details_json: string | null;
  created_at: string;
}

export const TeamAndBranchesPage: React.FC = () => {
  const { activeBusiness, branches, refreshBusinesses } = useAuth();
  const { t, formatDate } = useI18n();

  const [tab, setTab] = useState<'staff' | 'branches' | 'audit'>('staff');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Invite Modal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'manager' | 'cashier' | 'inventory_manager' | 'accountant'>('cashier');
  const [branchId, setBranchId] = useState('');

  // Branch Modal
  const [branchOpen, setBranchOpen] = useState(false);
  const [bName, setBName] = useState('');
  const [bCity, setBCity] = useState('');
  const [bAddress, setBAddress] = useState('');

  const isOwner = activeBusiness?.member_role === 'owner';

  const loadData = async () => {
    if (!activeBusiness) return;
    try {
      const [empRes, logRes] = await Promise.all([
        apiFetch<{ employees: Employee[] }>(`/api/businesses/${activeBusiness.id}/employees`),
        apiFetch<{ logs: AuditLog[] }>(`/api/businesses/${activeBusiness.id}/audit-logs`),
      ]);
      setEmployees(empRes.employees);
      setLogs(logRes.logs);
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadData();
    if (branches[0]) setBranchId(branches[0].id);
  }, [activeBusiness?.id, branches.length]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    setNotice('');
    try {
      const res = await apiFetch<{ mode: string }>(`/api/businesses/${activeBusiness.id}/employees/invite`, {
        method: 'POST',
        body: JSON.stringify({ fullName, email, phone, role, branchId: branchId || null }),
      });
      setNotice(
        res.mode === 'linked_existing_user'
          ? 'Employee linked to existing account immediately.'
          : 'Invitation recorded. Access activates automatically when they register with that email.'
      );
      setInviteOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      await loadData();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleToggleEmployee = async (emp: Employee) => {
    if (!activeBusiness || emp.role === 'owner') return;
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/employees/${emp.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: emp.status === 'active' ? 'inactive' : 'active' }),
      });
      await loadData();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBusiness) return;
    setError('');
    try {
      await apiFetch(`/api/businesses/${activeBusiness.id}/branches`, {
        method: 'POST',
        body: JSON.stringify({ name: bName, city: bCity, address: bAddress }),
      });
      setBranchOpen(false);
      setBName('');
      setBCity('');
      setBAddress('');
      await refreshBusinesses();
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  if (!activeBusiness) return null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">{t('nav.team')}</h1>
          <p className="text-xs text-slate-500">Role-based access control & multi-branch operations</p>
        </div>

        {isOwner && (
          <div className="flex gap-2">
            <button
              onClick={() => setBranchOpen(true)}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Branch
            </button>
            <button
              onClick={() => setInviteOpen(true)}
              className="flex h-9 items-center gap-1.5 rounded-lg bg-blue-700 px-3.5 text-xs font-semibold text-white"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Invite Staff
            </button>
          </div>
        )}
      </div>

      {error && <div className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}
      {notice && <div className="rounded-lg bg-blue-50 p-3 text-xs text-blue-800">{notice}</div>}

      <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-1 w-fit">
        {(['staff', 'branches', 'audit'] as const).map((k) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold capitalize ${
              tab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            {k === 'audit' ? 'Activity Audit' : k}
          </button>
        ))}
      </div>

      {tab === 'staff' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">Staff Member</th>
                <th className="px-4 py-3 text-start font-semibold">Role</th>
                <th className="px-4 py-3 text-start font-semibold">Branch</th>
                <th className="px-4 py-3 text-start font-semibold">{t('common.status')}</th>
                <th className="px-4 py-3 text-end font-semibold">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {employees.map((e) => (
                <tr key={e.id}>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{e.full_name}</div>
                    <div className="text-[11px] text-slate-400">{e.email}</div>
                  </td>
                  <td className="px-4 py-3 capitalize font-medium text-blue-700">{e.role.replace('_', ' ')}</td>
                  <td className="px-4 py-3 text-slate-600">{e.branch_name || 'All Branches'}</td>
                  <td className="px-4 py-3 capitalize">
                    <span className={e.status === 'active' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                      {e.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-end">
                    {isOwner && e.role !== 'owner' && e.status !== 'invited' && (
                      <button
                        onClick={() => handleToggleEmployee(e)}
                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        {e.status === 'active' ? 'Deactivate' : 'Activate'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'branches' && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {branches.map((b) => (
            <div key={b.id} className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 font-display text-base font-bold text-slate-900">
                  <Building className="h-4 w-4 text-blue-700" />
                  {b.name}
                </div>
                {b.is_main === 1 && <span className="text-[11px] font-semibold text-blue-700">Main</span>}
              </div>
              <p className="mt-2 text-xs text-slate-600">{b.city || '—'}</p>
              <p className="text-xs text-slate-400">{b.address || 'No street address set'}</p>
            </div>
          ))}
        </div>
      )}

      {tab === 'audit' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-3 text-start font-semibold">{t('common.date')}</th>
                <th className="px-4 py-3 text-start font-semibold">User</th>
                <th className="px-4 py-3 text-start font-semibold">Action</th>
                <th className="px-4 py-3 text-start font-semibold">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 text-slate-500">{formatDate(l.created_at)}</td>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{l.actor_name || 'System'}</td>
                  <td className="px-4 py-2.5 font-mono text-blue-700">{l.action}</td>
                  <td className="px-4 py-2.5 text-slate-500 truncate max-w-xs">{l.details_json || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleInvite} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3.5">
            <h3 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
              <Shield className="h-4 w-4 text-blue-700" />
              Invite Employee
            </h3>
            <input type="text" required placeholder={t('auth.fullName')} value={fullName} onChange={(e) => setFullName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="email" required placeholder={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="tel" placeholder={t('auth.phone')} value={phone} onChange={(e) => setPhone(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <select value={role} onChange={(e) => setRole(e.target.value as typeof role)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              <option value="cashier">Cashier (POS & Receipts)</option>
              <option value="inventory_manager">Inventory Manager (Stock & Purchases)</option>
              <option value="accountant">Accountant (Finance & Expenses)</option>
              <option value="manager">Manager (Operations)</option>
            </select>
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
              {branches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setInviteOpen(false)} className="rounded-lg border px-4 py-2 text-xs font-semibold">{t('common.cancel')}</button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">Send Invite</button>
            </div>
          </form>
        </div>
      )}

      {branchOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form onSubmit={handleCreateBranch} className="w-full max-w-md rounded-2xl bg-white p-6 space-y-3.5">
            <h3 className="font-display text-base font-bold text-slate-900">Create New Branch</h3>
            <input type="text" required placeholder="Branch Name (e.g. Westlands Branch)" value={bName} onChange={(e) => setBName(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="text" placeholder={t('biz.city')} value={bCity} onChange={(e) => setBCity(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <input type="text" placeholder={t('biz.address')} value={bAddress} onChange={(e) => setBAddress(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setBranchOpen(false)} className="rounded-lg border px-4 py-2 text-xs font-semibold">{t('common.cancel')}</button>
              <button type="submit" className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white">{t('common.create')}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
