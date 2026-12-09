import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { registerSW } from 'virtual:pwa-register';
import { I18nProvider } from './i18n';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AppShell } from './components/AppShell';
import { ForgotPasswordPage, LoginPage, RegisterPage } from './pages/AuthPages';
import { OnboardingPage } from './pages/OnboardingPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { InventoryPage } from './pages/InventoryPage';
import { SalesPage } from './pages/SalesPage';
import { CustomersPage } from './pages/CustomersPage';
import { SuppliersPage } from './pages/SuppliersPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { ReportsPage } from './pages/ReportsPage';
import { TeamAndBranchesPage } from './pages/TeamAndBranchesPage';
import { SettingsPage } from './pages/SettingsPage';
import { HelpCenterPage } from './pages/HelpCenterPage';
import { PlatformAdminPage } from './pages/PlatformAdminPage';

const queryClient = new QueryClient();

const ProtectedShell: React.FC<{ children: React.ReactNode; requireBusiness?: boolean }> = ({
  children,
  requireBusiness = true,
}) => {
  const { user, authLoading, businesses } = useAuth();

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm font-medium text-slate-500">
        Loading DukaFlow...
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (requireBusiness && businesses.length === 0) return <Navigate to="/onboarding" replace />;
  if (!requireBusiness) return <>{children}</>;
  return <AppShell>{children}</AppShell>;
};

export default function App() {
  useEffect(() => {
    try {
      registerSW({ immediate: true });
    } catch {
      // Service worker registration optional in unsupported browsers
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/platform-admin" element={<PlatformAdminPage />} />
              <Route
                path="/onboarding"
                element={
                  <ProtectedShell requireBusiness={false}>
                    <OnboardingPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/"
                element={
                  <ProtectedShell>
                    <DashboardPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/pos"
                element={
                  <ProtectedShell>
                    <PosPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/inventory"
                element={
                  <ProtectedShell>
                    <InventoryPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/sales"
                element={
                  <ProtectedShell>
                    <SalesPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/customers"
                element={
                  <ProtectedShell>
                    <CustomersPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/suppliers"
                element={
                  <ProtectedShell>
                    <SuppliersPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/expenses"
                element={
                  <ProtectedShell>
                    <ExpensesPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedShell>
                    <ReportsPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/team"
                element={
                  <ProtectedShell>
                    <TeamAndBranchesPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedShell>
                    <SettingsPage />
                  </ProtectedShell>
                }
              />
              <Route
                path="/help"
                element={
                  <ProtectedShell>
                    <HelpCenterPage />
                  </ProtectedShell>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </I18nProvider>
    </QueryClientProvider>
  );
}
