import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ComponentType, type SVGProps } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { authApi, authKeys, useMeQuery } from '../api/auth';
import { cx } from '../lib/cx';
import { setAuthNotice } from '../lib/authNotice';
import { getErrorMessage } from '../lib/errors';
import {
  ImportIcon,
  LibraryIcon,
  LogoutIcon,
  PlaylistIcon,
  SettingsIcon,
  Spinner,
  WaveMark,
} from './icons';
import { PlayerBar } from './PlayerBar';

interface NavItem {
  to: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/library', label: 'Library', icon: LibraryIcon },
  { to: '/import', label: 'Import', icon: ImportIcon },
  { to: '/playlists', label: 'Playlists', icon: PlaylistIcon },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

export default function AppShell() {
  const meQuery = useMeQuery();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const logoutMutation = useMutation({
    mutationFn: () => authApi.logout(),
  });

  async function handleLogout(): Promise<void> {
    setLogoutError(null);
    try {
      await logoutMutation.mutateAsync();
      setAuthNotice('You have been signed out.');
      queryClient.setQueryData(authKeys.me, null);
      queryClient.removeQueries({ queryKey: authKeys.sessions, exact: true });
      navigate('/login', { replace: true, state: { notice: 'You have been signed out.' } });
    } catch (err) {
      setLogoutError(getErrorMessage(err));
    }
  }

  const email = meQuery.data?.email ?? '';

  return (
    <div className="min-h-dvh bg-mist lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="bg-spruce-deep text-mist lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:pb-[76px]">
        <div className="flex items-center gap-3 px-5 pt-5 lg:px-6 lg:pt-7">
          <WaveMark className="h-9 w-9 shrink-0" />
          <div className="min-w-0">
            <p className="font-display text-lg font-semibold leading-none tracking-[-0.01em] text-white">
              UgaasWave
            </p>
            <p className="mt-1 text-[0.7rem] leading-none text-mist/55">Private music archive</p>
          </div>
        </div>

        <nav
          aria-label="Main"
          className="mt-5 grid grid-cols-4 gap-1 px-3 pb-3 lg:mt-8 lg:flex lg:flex-1 lg:flex-col lg:overflow-visible lg:px-3"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cx(
                    'relative flex items-center justify-center gap-1.5 rounded-lg px-1.5 py-2 text-[0.8rem] font-medium transition-colors lg:justify-start lg:gap-2.5 lg:px-3 lg:text-sm',
                    isActive
                      ? 'bg-white/10 text-white'
                      : 'text-mist/70 hover:bg-white/5 hover:text-white',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive ? (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-0 left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-full bg-signal lg:bottom-auto lg:left-0 lg:top-1/2 lg:h-5 lg:w-[3px] lg:-translate-y-1/2 lg:translate-x-0"
                      />
                    ) : null}
                    <Icon className="h-4 w-4 shrink-0 lg:h-[18px] lg:w-[18px]" />
                    <span>{item.label}</span>
                  </>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="flex items-center justify-between gap-3 border-t border-white/10 px-5 py-3.5 lg:mt-auto lg:flex-col lg:items-stretch lg:gap-3 lg:px-5 lg:py-5">
          <p className="min-w-0 truncate text-xs text-mist/65" title={email}>
            {email || '…'}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            disabled={logoutMutation.isPending}
            className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-mist transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {logoutMutation.isPending ? (
              <Spinner className="h-3.5 w-3.5" />
            ) : (
              <LogoutIcon className="h-4 w-4" />
            )}
            {logoutMutation.isPending ? 'Signing out…' : 'Sign out'}
          </button>
          {logoutError ? (
            <p role="alert" className="text-xs leading-relaxed text-[#ffd0c4]">
              {logoutError}
            </p>
          ) : null}
        </div>
      </aside>

      <div className="flex min-h-dvh min-w-0 flex-col">
        <main className="flex-1 px-5 pb-32 pt-7 sm:px-8 lg:px-12 lg:pb-36 lg:pt-11">
          <div className="mx-auto w-full max-w-5xl">
            <Outlet />
          </div>
        </main>
      </div>

      <PlayerBar />
    </div>
  );
}
