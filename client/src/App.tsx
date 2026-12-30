import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { authKeys } from './api/auth';
import { setUnauthenticatedHandler } from './api/http';
import AppShell from './components/AppShell';
import ProtectedRoute from './components/ProtectedRoute';
import { ToastProvider } from './components/ToastProvider';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ImportPage from './pages/ImportPage';
import LibraryPage from './pages/LibraryPage';
import LoginPage from './pages/LoginPage';
import MiniPlayerPage from './pages/MiniPlayerPage';
import NotFoundPage from './pages/NotFoundPage';
import PlaylistsPage from './pages/PlaylistsPage';
import SettingsPage from './pages/SettingsPage';

export function AppRoutes() {
  const queryClient = useQueryClient();

  useEffect(() => {
    setUnauthenticatedHandler(() => {
      queryClient.setQueryData(authKeys.me, null);
      queryClient.removeQueries({ queryKey: authKeys.sessions, exact: true });
    });
    return () => setUnauthenticatedHandler(null);
  }, [queryClient]);

  return (
    <ToastProvider>
      <Routes>
        <Route path="/" element={<Navigate to="/library" replace />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/mini" element={<MiniPlayerPage />} />

        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/library" element={<LibraryPage />} />
            <Route path="/import" element={<ImportPage />} />
            <Route path="/playlists" element={<PlaylistsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </ToastProvider>
  );
}

export default function App() {
  return <AppRoutes />;
}
