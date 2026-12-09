import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { Camera, Keyboard, X } from 'lucide-react';
import { useI18n } from '../i18n';

interface Props {
  open: boolean;
  onDetected: (barcode: string) => void;
  onClose: () => void;
}

export const BarcodeScannerModal: React.FC<Props> = ({ open, onDetected, onClose }) => {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [error, setError] = useState('');
  const [manualCode, setManualCode] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let controls: { stop: () => void } | null = null;
    setError('');

    const startCamera = async () => {
      try {
        const reader = new BrowserMultiFormatReader();
        if (!videoRef.current) return;
        controls = await reader.decodeFromVideoDevice(undefined, videoRef.current, (result) => {
          if (result && !cancelled) {
            onDetected(result.getText());
            onClose();
          }
        });
      } catch {
        if (!cancelled) {
          setError('Camera unavailable or permission denied. You can enter or paste the barcode below.');
        }
      }
    };
    startCamera();

    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [open, onDetected, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Camera className="h-4 w-4 text-blue-700" />
            <h3 className="text-base font-semibold text-slate-900">{t('pos.scanBarcode')}</h3>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-900 aspect-video">
            <video ref={videoRef} className="h-full w-full object-cover" muted playsInline />
            {error && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-900/90 p-4 text-center text-xs text-slate-200">
                {error}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                onDetected(manualCode.trim());
                setManualCode('');
                onClose();
              }
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Keyboard className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="Or enter barcode / SKU..."
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 ps-9 pe-3 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
            >
              {t('common.confirm')}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
