export type TextDirection = 'ltr' | 'rtl';
export type TranslationStatus = 'verified' | 'community_fallback';

export interface LanguageMetadata {
  code: string;
  name: string;
  nativeName: string;
  dir: TextDirection;
  locale: string;
  region: string;
  status: TranslationStatus;
}

export const SUPPORTED_LANGUAGES: LanguageMetadata[] = [
  { code: 'en', name: 'English', nativeName: 'English', dir: 'ltr', locale: 'en-US', region: 'Global', status: 'verified' },
  { code: 'so', name: 'Somali', nativeName: 'Af-Soomaali', dir: 'ltr', locale: 'so-SO', region: 'East Africa', status: 'verified' },
  { code: 'sw', name: 'Swahili', nativeName: 'Kiswahili', dir: 'ltr', locale: 'sw-KE', region: 'East Africa', status: 'verified' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', dir: 'rtl', locale: 'ar-SA', region: 'MENA', status: 'verified' },
  { code: 'fr', name: 'French', nativeName: 'Français', dir: 'ltr', locale: 'fr-FR', region: 'Global / Africa', status: 'verified' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', dir: 'ltr', locale: 'es-ES', region: 'Global', status: 'verified' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', dir: 'ltr', locale: 'pt-PT', region: 'Global / Africa', status: 'verified' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', dir: 'ltr', locale: 'de-DE', region: 'Europe', status: 'verified' },
  { code: 'zh-CN', name: 'Chinese (Simplified)', nativeName: '简体中文', dir: 'ltr', locale: 'zh-CN', region: 'Asia', status: 'verified' },
  { code: 'zh-TW', name: 'Chinese (Traditional)', nativeName: '繁體中文', dir: 'ltr', locale: 'zh-TW', region: 'Asia', status: 'community_fallback' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr', locale: 'hi-IN', region: 'South Asia', status: 'verified' },
  { code: 'ur', name: 'Urdu', nativeName: 'اردو', dir: 'rtl', locale: 'ur-PK', region: 'South Asia', status: 'verified' },
  { code: 'tr', name: 'Turkish', nativeName: 'Türkçe', dir: 'ltr', locale: 'tr-TR', region: 'Eurasia', status: 'verified' },
  { code: 'id', name: 'Indonesian', nativeName: 'Bahasa Indonesia', dir: 'ltr', locale: 'id-ID', region: 'Southeast Asia', status: 'community_fallback' },
  { code: 'ms', name: 'Malay', nativeName: 'Bahasa Melayu', dir: 'ltr', locale: 'ms-MY', region: 'Southeast Asia', status: 'community_fallback' },
  { code: 'am', name: 'Amharic', nativeName: 'አማርኛ', dir: 'ltr', locale: 'am-ET', region: 'East Africa', status: 'verified' },
  { code: 'om', name: 'Oromo', nativeName: 'Afaan Oromoo', dir: 'ltr', locale: 'om-ET', region: 'East Africa', status: 'verified' },
  { code: 'ha', name: 'Hausa', nativeName: 'Hausa', dir: 'ltr', locale: 'ha-NG', region: 'West Africa', status: 'verified' },
  { code: 'yo', name: 'Yoruba', nativeName: 'Èdè Yorùbá', dir: 'ltr', locale: 'yo-NG', region: 'West Africa', status: 'community_fallback' },
  { code: 'ig', name: 'Igbo', nativeName: 'Asụsụ Igbo', dir: 'ltr', locale: 'ig-NG', region: 'West Africa', status: 'community_fallback' },
  { code: 'zu', name: 'Zulu', nativeName: 'isiZulu', dir: 'ltr', locale: 'zu-ZA', region: 'Southern Africa', status: 'community_fallback' },
  { code: 'rw', name: 'Kinyarwanda', nativeName: 'Ikinyarwanda', dir: 'ltr', locale: 'rw-RW', region: 'East Africa', status: 'community_fallback' },
  { code: 'lg', name: 'Luganda', nativeName: 'Oluganda', dir: 'ltr', locale: 'lg-UG', region: 'East Africa', status: 'community_fallback' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano', dir: 'ltr', locale: 'it-IT', region: 'Europe', status: 'community_fallback' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands', dir: 'ltr', locale: 'nl-NL', region: 'Europe', status: 'community_fallback' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', dir: 'ltr', locale: 'ja-JP', region: 'Asia', status: 'community_fallback' },
  { code: 'ko', name: 'Korean', nativeName: '한국어', dir: 'ltr', locale: 'ko-KR', region: 'Asia', status: 'community_fallback' },
  { code: 'bn', name: 'Bengali', nativeName: 'বাংলা', dir: 'ltr', locale: 'bn-BD', region: 'South Asia', status: 'community_fallback' },
  { code: 'fa', name: 'Persian (Farsi)', nativeName: 'فارسی', dir: 'rtl', locale: 'fa-IR', region: 'Middle East', status: 'verified' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', dir: 'ltr', locale: 'ru-RU', region: 'Eurasia', status: 'community_fallback' },
];

export function getLanguageMeta(code: string, customLanguages: LanguageMetadata[] = []): LanguageMetadata {
  const all = [...SUPPORTED_LANGUAGES, ...customLanguages];
  return all.find((l) => l.code === code) || SUPPORTED_LANGUAGES[0];
}
