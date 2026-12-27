import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from './components/AppShell';
import { RepoShell } from './components/RepoShell';
import { CommandPalette } from './components/CommandPalette';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OfflineBanner } from './components/OfflineBanner';
import { ToastViewport } from './components/Toast';
import { Skeleton } from './components/Skeleton';
import { LandingPage } from './pages/LandingPage';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './pages/AuthPages';
import { OnboardingPage } from './pages/OnboardingPage';
import { ConversationsPage, SettingsPage } from './pages/AppPages';
import { RepoImpactPage } from './pages/RepoImpactPage';
import { RepoContractsPage } from './pages/RepoContractsPage';
import { RepoAssistantPage } from './pages/RepoAssistantPage';
import { RepoDocsPage } from './pages/RepoDocsPage';
import { RepoInsightsPage } from './pages/RepoInsightsPage';
import { DashboardPage } from './pages/DashboardPage';
import { ProfilePage } from './pages/ProfilePage';
import { RepoDiscoveryPage } from './pages/RepoDiscoveryPage';
import { RepoSummaryPage } from './pages/RepoSummaryPage';
import { RepoMapPage } from './pages/RepoMapPage';
import { RepoExplorerPage } from './pages/RepoExplorerPage';
import { NotFoundPage } from './pages/NotFoundPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: 1,
    },
  },
});

const DevDesignSystemPage = import.meta.env.DEV
  ? lazy(() =>
      import('./pages/DesignSystemPage').then((mod) => ({ default: mod.DesignSystemPage })),
    )
  : null;

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/onboarding" element={<OnboardingPage />} />

      <Route path="/app" element={<AppShell />}>
        <Route index element={<DashboardPage />} />
        <Route path="repos/new" element={<RepoDiscoveryPage />} />
        <Route path="repos/:id" element={<RepoShell />}>
          <Route index element={<RepoSummaryPage />} />
          <Route path="map" element={<RepoMapPage />} />
          <Route path="impact" element={<RepoImpactPage />} />
          <Route path="contracts" element={<RepoContractsPage />} />
          <Route path="explorer" element={<RepoExplorerPage />} />
          <Route path="assistant" element={<RepoAssistantPage />} />
          <Route path="docs" element={<RepoDocsPage />} />
          <Route path="insights" element={<RepoInsightsPage />} />
        </Route>
        <Route path="conversations" element={<ConversationsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="profile" element={<ProfilePage />} />
      </Route>

      {DevDesignSystemPage && (
        <Route
          path="/__design-system"
          element={
            <Suspense
              fallback={
                <div className="p-6">
                  <Skeleton className="h-24 w-full" />
                </div>
              }
            >
              <DevDesignSystemPage />
            </Suspense>
          }
        />
      )}

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export function App() {
  return (
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <OfflineBanner />
          <AppRoutes />
          <CommandPalette />
          <ToastViewport />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  );
}
