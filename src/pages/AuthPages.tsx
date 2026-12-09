import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Globe, Lock, Mail, Phone, User } from 'lucide-react';
import { useI18n } from '../i18n';
import { apiFetch } from '../lib/api';
import { useAuth, UserProfile } from '../context/AuthContext';

const COUNTRIES = [
  { code: 'KE', name: 'Kenya' },
  { code: 'SO', name: 'Somalia' },
  { code: 'TZ', name: 'Tanzania' },
  { code: 'UG', name: 'Uganda' },
  { code: 'ET', name: 'Ethiopia' },
  { code: 'RW', name: 'Rwanda' },
  { code: 'NG', name: 'Nigeria' },
  { code: 'GH', name: 'Ghana' },
  { code: 'ZA', name: 'South Africa' },
  { code: 'AE', name: 'United Arab Emirates' },
  { code: 'SA', name: 'Saudi Arabia' },
  { code: 'IN', name: 'India' },
  { code: 'GB', name: 'United Kingdom' },
  { code: 'US', name: 'United States' },
  { code: 'OTHER', name: 'Other Country' },
];

const AuthLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t, language, availableLanguages, setLanguage, languageMeta } = useI18n();
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-12">
      <div className="hidden lg:flex lg:col-span-5 xl:col-span-6 flex-col justify-between bg-[#0F1E3D] p-10 text-white relative overflow-hidden">
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt="DukaFlow" className="h-10 w-10 rounded-xl" />
            <div>
              <div className="font-display text-xl font-bold tracking-tight">DukaFlow</div>
              <div className="text-xs text-cyan-300">{t('app.tagline')}</div>
            </div>
          </div>
          <Link to="/platform-admin" className="text-xs text-slate-300 hover:text-white">
            {t('nav.admin')}
          </Link>
        </div>

        <div className="relative z-10 my-auto py-8">
          <div className="overflow-hidden rounded-2xl border border-white/15 bg-slate-900 shadow-2xl aspect-[4/3]">
            {!imgFailed ? (
              <img
                src="/src/assets/images/auth_retail_showcase_1796807265015.jpg"
                alt="Retail merchant using DukaFlow Point of Sale"
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-blue-900 to-indigo-950 p-8 text-center">
                <div className="font-display text-2xl font-bold">DukaFlow</div>
                <p className="mt-2 text-sm text-cyan-200">{t('app.tagline')}</p>
              </div>
            )}
          </div>
          <h2 className="mt-6 font-display text-2xl font-bold leading-tight text-balance">
            Built for small businesses across Africa and around the world.
          </h2>
          <p className="mt-2 text-sm text-slate-300 leading-relaxed max-w-lg">
            Run Point of Sale, track real-time stock, manage customer credit, record expenses, and view exact profit in 30 languages—even offline.
          </p>
        </div>

        <div className="relative z-10 flex items-center justify-between text-xs text-slate-400">
          <span>{t('app.founderCredit')}</span>
          <span>30 Languages · 15+ Currencies</span>
        </div>
      </div>

      <div className="lg:col-span-7 xl:col-span-6 flex flex-col justify-center px-6 py-10 sm:px-12">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 lg:hidden">
              <img src="/icon.svg" alt="DukaFlow" className="h-8 w-8 rounded-lg" />
              <span className="font-display text-lg font-bold text-slate-900">DukaFlow</span>
            </div>
            <div className="relative ms-auto flex items-center">
              <Globe className="pointer-events-none absolute start-2.5 h-4 w-4 text-slate-500" />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                aria-label={t('auth.language')}
                className="h-9 rounded-lg border border-slate-300 bg-white ps-8 pe-3 text-xs font-medium text-slate-700"
              >
                {availableLanguages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.name})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {languageMeta.status === 'community_fallback' && (
            <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">
              {t('common.fallbackNotice')}
            </div>
          )}

          {children}
        </div>
      </div>
    </div>
  );
};

export const LoginPage: React.FC = () => {
  const { t } = useI18n();
  const { loginSuccess } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });
      await loginSuccess(res.token, res.user);
      navigate('/');
    } catch (err: unknown) {
      setError((err as Error).message || 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs">
        <h1 className="font-display text-2xl font-bold text-slate-900">{t('auth.loginTitle')}</h1>
        <p className="mt-1.5 text-sm text-slate-600">{t('auth.loginSubtitle')}</p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">{t('auth.emailOrPhone')}</label>
            <div className="relative">
              <Mail className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="owner@shop.com or +254700000000"
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 ps-9 pe-3 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-700">{t('auth.password')}</label>
              <Link to="/forgot-password" className="text-xs font-medium text-blue-700 hover:underline">
                {t('auth.forgotPassword')}
              </Link>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 ps-9 pe-10 text-sm focus:border-blue-600 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute end-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {loading ? t('common.loading') : t('auth.signIn')}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-600">
          {t('auth.noAccount')}{' '}
          <Link to="/register" className="font-semibold text-blue-700 hover:underline">
            {t('auth.createAccount')}
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
};

export const RegisterPage: React.FC = () => {
  const { t, language, availableLanguages, setLanguage } = useI18n();
  const { loginSuccess } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('KE');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError(t('val.passwordMin'));
      return;
    }
    if (password !== confirmPassword) {
      setError(t('val.passwordMatch'));
      return;
    }
    if (!acceptTerms) {
      setError('Please accept the Terms of Service to continue.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          phone,
          password,
          confirmPassword,
          preferredLanguage: language,
          country,
          acceptTerms: true,
        }),
      });
      await loginSuccess(res.token, res.user);
      navigate('/onboarding');
    } catch (err: unknown) {
      setError((err as Error).message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs">
        <h1 className="font-display text-2xl font-bold text-slate-900">{t('auth.registerTitle')}</h1>
        <p className="mt-1.5 text-sm text-slate-600">{t('auth.registerSubtitle')}</p>

        {error && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.fullName')}</label>
            <div className="relative">
              <User className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 py-2 ps-9 pe-3 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.email')}</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.phone')}</label>
              <div className="relative">
                <Phone className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+254..."
                  className="w-full rounded-lg border border-slate-300 py-2 ps-8 pe-3 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.country')}</label>
              <select
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {COUNTRIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.language')}</label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {availableLanguages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.password')}</label>
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.confirmPassword')}</label>
              <input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-600 pt-1">
            <input
              type="checkbox"
              checked={acceptTerms}
              onChange={(e) => setAcceptTerms(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            <span>{t('auth.acceptTerms')}</span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
          >
            {loading ? t('common.loading') : t('auth.createAccount')}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-600">
          {t('auth.hasAccount')}{' '}
          <Link to="/login" className="font-semibold text-blue-700 hover:underline">
            {t('auth.signIn')}
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
};

export const ForgotPasswordPage: React.FC = () => {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiFetch<{ message: string; devResetHint?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setMessage(
        res.devResetHint
          ? `${res.message} Local reset code: ${res.devResetHint}`
          : res.message
      );
      setStep('reset');
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ email, resetCode, newPassword }),
      });
      navigate('/login');
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  return (
    <AuthLayout>
      <div className="rounded-2xl border border-slate-200 bg-white p-7 shadow-xs">
        <h1 className="font-display text-2xl font-bold text-slate-900">{t('auth.resetPassword')}</h1>
        {message && <div className="mt-3 rounded-lg bg-blue-50 p-3 text-xs text-blue-800">{message}</div>}
        {error && <div className="mt-3 rounded-lg bg-red-50 p-3 text-xs text-red-700">{error}</div>}

        {step === 'request' ? (
          <form onSubmit={handleRequest} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('auth.email')}</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <button type="submit" className="w-full rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white">
              Send Reset Code
            </button>
          </form>
        ) : (
          <form onSubmit={handleReset} className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Reset Code</label>
              <input
                type="text"
                required
                value={resetCode}
                onChange={(e) => setResetCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <button type="submit" className="w-full rounded-lg bg-blue-700 py-2.5 text-sm font-semibold text-white">
              {t('auth.resetPassword')}
            </button>
          </form>
        )}

        <div className="mt-4 text-center text-xs">
          <Link to="/login" className="text-blue-700 hover:underline">
            {t('common.back')} to {t('auth.signIn')}
          </Link>
        </div>
      </div>
    </AuthLayout>
  );
};
