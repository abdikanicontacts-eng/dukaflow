import React, { useEffect, useRef } from 'react';
import JsBarcode from 'jsbarcode';
import { Printer, X } from 'lucide-react';
import { formatMoney } from '../lib/currency';
import { useI18n } from '../i18n';

interface Props {
  product: { name: string; sku?: string; barcode?: string; selling_price: number } | null;
  currency: string;
  decimals: number;
  onClose: () => void;
}

export const BarcodeLabelModal: React.FC<Props> = ({ product, currency, decimals, onClose }) => {
  const { t } = useI18n();
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!product || !svgRef.current) return;
    const code = product.barcode || product.sku || '000000000000';
    try {
      JsBarcode(svgRef.current, code, {
        format: 'CODE128',
        lineColor: '#0F172A',
        width: 2,
        height: 54,
        displayValue: true,
        fontSize: 13,
      });
    } catch {
      // Fallback if invalid chars
    }
  }, [product]);

  if (!product) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="no-print flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-base font-semibold text-slate-900">{t('inv.printLabel')}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 text-center">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="font-display text-sm font-bold text-slate-900">{product.name}</div>
            <div className="mt-0.5 font-mono text-base font-bold text-blue-700 tabular-nums">
              {formatMoney(product.selling_price, currency, { decimals })}
            </div>
            <div className="mt-2 flex justify-center">
              <svg ref={svgRef} />
            </div>
            {product.sku && <div className="mt-1 text-xs text-slate-500">SKU: {product.sku}</div>}
          </div>
        </div>

        <div className="no-print flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            {t('common.close')}
          </button>
          <button
            onClick={() => window.print()}
            className="flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Printer className="h-4 w-4" />
            {t('common.print')}
          </button>
        </div>
      </div>
    </div>
  );
};
