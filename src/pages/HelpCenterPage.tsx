import React, { useEffect, useState } from 'react';
import { BookOpen, HelpCircle, MessageSquarePlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';

interface Ticket {
  id: string;
  ticket_type: string;
  subject: string;
  status: string;
  admin_response: string | null;
  created_at: string;
}

export const HelpCenterPage: React.FC = () => {
  const { activeBusiness } = useAuth();
  const { t, formatDate } = useI18n();

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [ticketType, setTicketType] = useState<'support' | 'bug' | 'feature_request'>('support');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sentMsg, setSentMsg] = useState('');

  const loadTickets = () => {
    apiFetch<{ tickets: Ticket[] }>('/api/support/tickets')
      .then((res) => setTickets(res.tickets))
      .catch(() => {});
  };

  useEffect(() => {
    loadTickets();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSentMsg('');
    await apiFetch('/api/support/tickets', {
      method: 'POST',
      body: JSON.stringify({
        businessId: activeBusiness?.id || null,
        ticketType,
        subject,
        message,
      }),
    });
    setSubject('');
    setMessage('');
    setSentMsg('Your support request has been submitted.');
    loadTickets();
  };

  const guides = [
    {
      title: '1. Getting Started & Store Setup',
      body: 'Create your business profile, choose your primary currency (KES, USD, SOS, TZS, UGX, etc.), set your tax rule, and add your first products in Inventory.',
    },
    {
      title: '2. Running Fast Point of Sale (POS)',
      body: 'Tap products or scan barcodes using your device camera. Select Cash, M-Pesa, Card, Credit, or Split Payment. Print or download a QR-verified PDF receipt immediately.',
    },
    {
      title: '3. Offline Mode & Conflict-Free Sync',
      body: 'When internet drops, your product catalog stays cached in IndexedDB and POS sales queue safely with unique IDs. Once connectivity returns, DukaFlow syncs automatically without duplicating receipts.',
    },
    {
      title: '4. Customer Credit & Profit Accounting',
      body: 'Credit sales increase Customer Debt without counting unpaid balances as cash received. Gross Profit equals Net Revenue minus Cost of Goods Sold (COGS); Net Profit subtracts Operating Expenses.',
    },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">{t('nav.help')}</h1>
        <p className="text-xs text-slate-500">Tutorials, operational guides, FAQs, and customer support</p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {guides.map((g) => (
          <div key={g.title} className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center gap-2 font-display text-sm font-bold text-slate-900">
              <BookOpen className="h-4 w-4 text-blue-700" />
              {g.title}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600">{g.body}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form onSubmit={handleSubmit} className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <MessageSquarePlus className="h-4 w-4 text-blue-700" />
            Contact Support / Report Bug / Request Feature
          </h2>
          {sentMsg && <div className="rounded-lg bg-emerald-50 p-3 text-xs text-emerald-800">{sentMsg}</div>}
          <select value={ticketType} onChange={(e) => setTicketType(e.target.value as typeof ticketType)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="support">General Support</option>
            <option value="bug">Bug Report</option>
            <option value="feature_request">Feature Request</option>
          </select>
          <input type="text" required placeholder="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <textarea required rows={4} placeholder="Describe how we can help..." value={message} onChange={(e) => setMessage(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" />
          <button type="submit" className="rounded-lg bg-blue-700 px-5 py-2 text-xs font-semibold text-white">
            {t('common.submit')}
          </button>
        </form>

        <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
          <h2 className="font-display text-base font-bold text-slate-900 flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-blue-700" />
            Your Support Requests
          </h2>
          {tickets.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">{t('common.noData')}</p>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto">
              {tickets.map((tk) => (
                <div key={tk.id} className="rounded-xl border border-slate-200 p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900">{tk.subject}</span>
                    <span className="capitalize font-semibold text-blue-700">{tk.status.replace('_', ' ')}</span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {tk.ticket_type.replace('_', ' ')} · {formatDate(tk.created_at)}
                  </div>
                  {tk.admin_response && (
                    <div className="mt-2 rounded-lg bg-slate-50 p-2 text-slate-700">
                      <strong>Response:</strong> {tk.admin_response}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
