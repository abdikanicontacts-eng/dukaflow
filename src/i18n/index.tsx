import React, { createContext, useContext, useEffect, useState, useCallback, useMemo } from 'react';
import { EN_DICT, TRANSLATIONS, TranslationKey } from './dictionaries';
import { getLanguageMeta, LanguageMetadata, SUPPORTED_LANGUAGES } from './languages';

interface I18nContextValue {
  language: string;
  languageMeta: LanguageMetadata;
  availableLanguages: LanguageMetadata[];
  setLanguage: (code: string) => void;
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  formatDate: (date: string | Date, options?: Intl.DateTimeFormatOptions) => string;
  customOverrides: Record<string, Record<string, string>>;
  setCustomLanguages: (langs: LanguageMetadata[]) => void;
  setCustomOverrides: (overrides: Record<string, Record<string, string>>) => void;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const STORAGE_LANG_KEY = 'dukaflow_ui_lang';

export const I18nProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_LANG_KEY) || 'en';
    } catch {
      return 'en';
    }
  });
  const [customLanguages, setCustomLanguages] = useState<LanguageMetadata[]>([]);
  const [customOverrides, setCustomOverrides] = useState<Record<string, Record<string, string>>>({});

  const availableLanguages = useMemo(
    () => [...SUPPORTED_LANGUAGES, ...customLanguages],
    [customLanguages]
  );

  const languageMeta = useMemo(
    () => getLanguageMeta(language, customLanguages),
    [language, customLanguages]
  );

  useEffect(() => {
    document.documentElement.lang = languageMeta.code;
    document.documentElement.dir = languageMeta.dir;
    try {
      localStorage.setItem(STORAGE_LANG_KEY, languageMeta.code);
    } catch {
      // Ignore storage failures in private browsing
    }
  }, [languageMeta]);

  const setLanguage = useCallback((code: string) => {
    setLanguageState(code);
  }, []);

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>): string => {
      const custom = customOverrides[language]?.[key];
      const dict = TRANSLATIONS[language];
      let template = custom ?? dict?.[key] ?? EN_DICT[key] ?? key;

      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          template = template.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
        }
      }
      return template;
    },
    [language, customOverrides]
  );

  const formatNumber = useCallback(
    (value: number, options?: Intl.NumberFormatOptions): string => {
      try {
        return new Intl.NumberFormat(languageMeta.locale, options).format(value);
      } catch {
        return new Intl.NumberFormat('en-US', options).format(value);
      }
    },
    [languageMeta.locale]
  );

  const formatDate = useCallback(
    (date: string | Date, options?: Intl.DateTimeFormatOptions): string => {
      const parsed = typeof date === 'string' ? new Date(date) : date;
      if (Number.isNaN(parsed.getTime())) return String(date || '');
      try {
        return new Intl.DateTimeFormat(
          languageMeta.locale,
          options || { year: 'numeric', month: 'short', day: 'numeric' }
        ).format(parsed);
      } catch {
        return parsed.toLocaleDateString('en-US');
      }
    },
    [languageMeta.locale]
  );

  const value = useMemo(
    () => ({
      language,
      languageMeta,
      availableLanguages,
      setLanguage,
      t,
      formatNumber,
      formatDate,
      customOverrides,
      setCustomLanguages,
      setCustomOverrides,
    }),
    [language, languageMeta, availableLanguages, setLanguage, t, formatNumber, formatDate, customOverrides]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used within I18nProvider');
  return ctx;
}
