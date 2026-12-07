/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.tsx';
import { CookieBanner } from './components/CookieBanner.tsx';
import { LandingPage } from './pages/LandingPage.tsx';
import { GatewayPage } from './pages/GatewayPage.tsx';
import { LegalCenterPage } from './pages/LegalCenterPage.tsx';
import { DashboardShell } from './components/DashboardShell.tsx';
import { HomePage } from './pages/dashboard/HomePage.tsx';
import { HandoverHubPage } from './pages/dashboard/HandoverHubPage.tsx';
import { ResponsibilitiesPage } from './pages/dashboard/ResponsibilitiesPage.tsx';
import { PeopleTeamsPage } from './pages/dashboard/PeopleTeamsPage.tsx';
import { ContinuityIntelligencePage } from './pages/dashboard/ContinuityIntelligencePage.tsx';
import { SuccessorPage } from './pages/dashboard/SuccessorPage.tsx';
import { NexusAiPage } from './pages/dashboard/NexusAiPage.tsx';
import { AdminPage } from './pages/dashboard/AdminPage.tsx';

const KnowledgeSpacePage = lazy(() =>
  import('./pages/dashboard/KnowledgeSpacePage.tsx').then((m) => ({ default: m.KnowledgeSpacePage }))
);
const ReportsPage = lazy(() =>
  import('./pages/dashboard/ReportsPage.tsx').then((m) => ({ default: m.ReportsPage }))
);

const LazyFallback = (
  <div className="p-6 space-y-4">
    <div className="h-24 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg animate-pulse" />
    <div className="h-64 bg-[#FFFFFF] dark:bg-[#252525] border border-[#E5E5E5] dark:border-[#363636] rounded-lg animate-pulse" />
  </div>
);

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/gateway" element={<GatewayPage />} />
          <Route path="/legal/:doc" element={<LegalCenterPage />} />
          <Route path="/legal" element={<Navigate to="/legal/terms" replace />} />

          <Route path="/app" element={<DashboardShell />}>
            <Route index element={<HomePage />} />
            <Route path="handovers" element={<HandoverHubPage />} />
            <Route
              path="knowledge"
              element={
                <Suspense fallback={LazyFallback}>
                  <KnowledgeSpacePage />
                </Suspense>
              }
            />
            <Route path="responsibilities" element={<ResponsibilitiesPage />} />
            <Route path="people" element={<PeopleTeamsPage />} />
            <Route path="intelligence" element={<ContinuityIntelligencePage />} />
            <Route path="successor" element={<SuccessorPage />} />
            <Route path="ai" element={<NexusAiPage />} />
            <Route
              path="reports"
              element={
                <Suspense fallback={LazyFallback}>
                  <ReportsPage />
                </Suspense>
              }
            />
            <Route path="admin" element={<AdminPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <CookieBanner />
      </BrowserRouter>
    </AuthProvider>
  );
}
