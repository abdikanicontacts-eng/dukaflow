export interface CurrencyConfig {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  locale: string;
  countries: string[];
}

export const SUPPORTED_CURRENCIES: CurrencyConfig[] = [
  { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', decimals: 2, locale: 'en-KE', countries: ['KE'] },
  { code: 'USD', name: 'US Dollar', symbol: '$', decimals: 2, locale: 'en-US', countries: ['US'] },
  { code: 'EUR', name: 'Euro', symbol: '€', decimals: 2, locale: 'de-DE', countries: ['EU', 'DE', 'FR', 'ES', 'IT', 'NL'] },
  { code: 'GBP', name: 'British Pound', symbol: '£', decimals: 2, locale: 'en-GB', countries: ['GB'] },
  { code: 'SOS', name: 'Somali Shilling', symbol: 'Sh.So.', decimals: 0, locale: 'so-SO', countries: ['SO'] },
  { code: 'TZS', name: 'Tanzanian Shilling', symbol: 'TSh', decimals: 0, locale: 'sw-TZ', countries: ['TZ'] },
  { code: 'UGX', name: 'Ugandan Shilling', symbol: 'USh', decimals: 0, locale: 'en-UG', countries: ['UG'] },
  { code: 'ETB', name: 'Ethiopian Birr', symbol: 'Br', decimals: 2, locale: 'am-ET', countries: ['ET'] },
  { code: 'RWF', name: 'Rwandan Franc', symbol: 'FRw', decimals: 0, locale: 'rw-RW', countries: ['RW'] },
  { code: 'NGN', name: 'Nigerian Naira', symbol: '₦', decimals: 2, locale: 'en-NG', countries: ['NG'] },
  { code: 'GHS', name: 'Ghanaian Cedi', symbol: 'GH₵', decimals: 2, locale: 'en-GH', countries: ['GH'] },
  { code: 'ZAR', name: 'South African Rand', symbol: 'R', decimals: 2, locale: 'en-ZA', countries: ['ZA'] },
  { code: 'AED', name: 'UAE Dirham', symbol: 'AED', decimals: 2, locale: 'ar-AE', countries: ['AE'] },
  { code: 'SAR', name: 'Saudi Riyal', symbol: 'SAR', decimals: 2, locale: 'ar-SA', countries: ['SA'] },
  { code: 'INR', name: 'Indian Rupee', symbol: '₹', decimals: 2, locale: 'en-IN', countries: ['IN'] },
];

export function getCurrencyConfig(code: string, customCurrencies: CurrencyConfig[] = []): CurrencyConfig {
  const all = [...SUPPORTED_CURRENCIES, ...customCurrencies];
  return (
    all.find((c) => c.code.toUpperCase() === (code || 'KES').toUpperCase()) || {
      code: code || 'KES',
      name: code || 'Kenyan Shilling',
      symbol: code || 'KES',
      decimals: 2,
      locale: 'en-US',
      countries: [],
    }
  );
}

export function formatMoney(
  amount: number,
  currencyCode: string = 'KES',
  options?: {
    decimals?: number;
    locale?: string;
    compact?: boolean;
    customCurrencies?: CurrencyConfig[];
  }
): string {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const cfg = getCurrencyConfig(currencyCode, options?.customCurrencies);
  const precision = options?.decimals ?? cfg.decimals;
  const locale = options?.locale || cfg.locale || 'en-US';

  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: cfg.code,
      minimumFractionDigits: options?.compact ? 0 : precision,
      maximumFractionDigits: options?.compact ? 1 : precision,
      notation: options?.compact ? 'compact' : 'standard',
    }).format(safeAmount);
  } catch {
    const formatted = safeAmount.toLocaleString('en-US', {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
    return `${cfg.symbol} ${formatted}`;
  }
}

export function roundMoney(amount: number, decimals: number = 2): number {
  const factor = Math.pow(10, Math.max(0, Math.min(4, decimals)));
  return Math.round((Number(amount) || 0) * factor) / factor;
}

export function convertCurrency(
  originalAmount: number,
  exchangeRateToBase: number,
  baseDecimals: number = 2
): number {
  const rate = Number(exchangeRateToBase) > 0 ? Number(exchangeRateToBase) : 1;
  return roundMoney(originalAmount * rate, baseDecimals);
}
