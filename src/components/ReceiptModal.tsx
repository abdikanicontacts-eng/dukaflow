import React, { useEffect, useState } from 'react';
import { Download, Printer, Share2, X } from 'lucide-react';
import { downloadReceiptPdf, generateQrDataUrl, ReceiptData } from '../lib/exports';
import { formatMoney } from '../lib/currency';
import { useI18n } from '../i18n';

interface Props {
  receipt: ReceiptData | null;
  onClose: () => void;
}

export const ReceiptModal: React.FC<Props> = ({ receipt, onClose }) => {
  const { t, formatDate } = useI18n();
  const [qrUrl, setQrUrl] = useState<string>('');
  const [copiedMsg, setCopiedMsg] = useState('');

  useEffect(() => {
    if (!receipt) return;
    generateQrDataUrl(`DUKAFLOW:${receipt.receiptNumber}:${receipt.totalAmount}`)
      .then(setQrUrl)
      .catch(() => setQrUrl(''));
  }, [receipt]);

  if (!receipt) return null;

  const dec = receipt.decimals ?? 2;

  const handleShare = async () => {
    const summary = `${receipt.businessName}\n${t('pos.receiptNo')}${receipt.receiptNumber}\n${t('pos.total')}: ${formatMoney(receipt.totalAmount, receipt.currency, { decimals: dec })}\n${receipt.footerMessage || t('pos.thankYou')}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: `Receipt ${receipt.receiptNumber}`, text: summary });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(summary);
      setCopiedMsg('Receipt copied to clipboard');
      setTimeout(() => setCopiedMsg(''), 2500);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-base font-semibold text-slate-900">{t('pos.receipt')}</h3>
          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label={t('common.close')}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-6">
          <div className="mx-auto max-w-[320px] rounded-xl border border-dashed border-slate-300 bg-slate-50/60 p-5 text-sm text-slate-800">
            <div className="text-center">
              <div className="font-display text-lg font-bold text-slate-950">{receipt.businessName}</div>
              {receipt.businessAddress && <div className="text-xs text-slate-500">{receipt.businessAddress}</div>}
              {receipt.businessPhone && <div className="text-xs text-slate-500">{receipt.businessPhone}</div>}
            </div>

            <div className="my-4 border-t border-dashed border-slate-300 pt-3 text-xs text-slate-600 space-y-1">
              <div className="flex justify-between">
                <span>{t('pos.receiptNo')}</span>
                <span className="font-mono font-semibold text-slate-900">{receipt.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>{t('common.date')}</span>
                <span>{formatDate(receipt.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </div>
              {receipt.customerName && (
                <div className="flex justify-between">
                  <span>{t('pos.customer')}</span>
                  <span className="font-medium text-slate-900">{receipt.customerName}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>{t('pos.paymentMethod')}</span>
                <span className="font-medium uppercase text-slate-900">{receipt.paymentMethod.replace('_', ' ')}</span>
              </div>
            </div>

            <div className="border-t border-dashed border-slate-300 pt-3">
              <div className="mb-2 flex justify-between text-xs font-semibold text-slate-500">
                <span>Item</span>
                <span>Total</span>
              </div>
              <div className="space-y-2">
                {receipt.items.map((item, idx) => (
                  <div key={idx} className="flex items-start justify-between gap-2 text-xs">
                    <div>
                      <div className="font-medium text-slate-900">{item.product_name}</div>
                      <div className="font-mono text-slate-500 tabular-nums">
                        {item.quantity} × {formatMoney(item.unit_price, receipt.currency, { decimals: dec })}
                      </div>
                    </div>
                    <div className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatMoney(item.line_total, receipt.currency, { decimals: dec })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 space-y-1.5 border-t border-dashed border-slate-300 pt-3 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-600">{t('pos.subtotal')}</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(receipt.subtotal, receipt.currency, { decimals: dec })}
                </span>
              </div>
              {receipt.discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>{t('pos.discount')}</span>
                  <span className="font-mono tabular-nums">
                    -{formatMoney(receipt.discountAmount, receipt.currency, { decimals: dec })}
                  </span>
                </div>
              )}
              {receipt.taxAmount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">{t('pos.tax')}</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(receipt.taxAmount, receipt.currency, { decimals: dec })}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-950">
                <span>{t('pos.total')}</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(receipt.totalAmount, receipt.currency, { decimals: dec })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">{t('pos.amountPaid')}</span>
                <span className="font-mono tabular-nums">
                  {formatMoney(receipt.amountPaid, receipt.currency, { decimals: dec })}
                </span>
              </div>
              {receipt.changeGiven > 0 && (
                <div className="flex justify-between text-blue-700 font-medium">
                  <span>{t('pos.change')}</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(receipt.changeGiven, receipt.currency, { decimals: dec })}
                  </span>
                </div>
              )}
              {receipt.balanceDue > 0 && (
                <div className="flex justify-between font-semibold text-red-700">
                  <span>{t('pos.balanceDue')}</span>
                  <span className="font-mono tabular-nums">
                    {formatMoney(receipt.balanceDue, receipt.currency, { decimals: dec })}
                  </span>
                </div>
              )}
            </div>

            {qrUrl && (
              <div className="mt-4 flex justify-center">
                <img src={qrUrl} alt="Receipt verification QR" className="h-24 w-24 rounded-lg border border-slate-200 bg-white p-1" />
              </div>
            )}

            <p className="mt-4 text-center text-xs text-slate-500">
              {receipt.footerMessage || t('pos.thankYou')}
            </p>
          </div>
          {copiedMsg && <p className="mt-2 text-center text-xs font-medium text-emerald-700">{copiedMsg}</p>}
        </div>

        <div className="no-print grid grid-cols-3 gap-2 border-t border-slate-200 bg-slate-50 p-4">
          <button
            onClick={() => window.print()}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
          >
            <Printer className="h-4 w-4" />
            {t('common.print')}
          </button>
          <button
            onClick={() => downloadReceiptPdf(receipt)}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {t('common.exportPdf')}
          </button>
          <button
            onClick={handleShare}
            className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 whitespace-nowrap"
          >
            <Share2 className="h-4 w-4" />
            {t('common.share')}
          </button>
        </div>
      </div>
    </div>
  );
};
