import { useEffect } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ComponentType, type SVGProps } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { authApi, authKeys, useMeQuery } from '../api/auth';
import { cx } from '../lib/cx';
import { setAuthNotice } from '../lib/authNotice';
import { getErrorMessage } from '../lib/errors';
import { usePlayerStore } from '../lib/player';
import { CosmicBackdrop } from './CosmicBackdrop';
import {
  ImportIcon,
  LibraryIcon,
  LogoutIcon,
  PlaylistIcon,
  SettingsIcon,
  WaveMark,
} from './icons';
import { Skeleton } from './Skeleton';
import { AudioController } from './AudioController';
import { MiniPlayerTrigger } from './MiniPlayerTrigger';
import { PlaybackSessionSync } from './PlaybackSessionSync';
import { PlayerBar } from './PlayerBar';
import { SignalOrb } from './SignalOrb';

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

const STORAGE_LANES: Array<{ label: string; dot: string }> = [
  {
    label: 'Local only',
    dot: 'bg-ember shadow-[0_0_10px_rgba(255,181,110,0.8)]',
  },
  {
    label: 'DB only',
    dot: 'bg-rose shadow-[0_0_10px_rgba(255,92,130,0.8)]',
  },
  {
    label: 'Synced',
    dot: 'bg-success shadow-[0_0_10px_rgba(142,240,200,0.8)]',
  },
];

export default function AppShell() {
  const meQuery = useMeQuery();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { toggleMini } = usePlayerStore();
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const logoutMutation = useMutation({
    mutationFn: () => authApi.logout(),
  });

  // Global keyboard shortcut: Shift+M
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      // Ignore if typing in input/textarea
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMini();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleMini]);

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
    <div className="relative isolate h-dvh overflow-hidden">
      <CosmicBackdrop />

      <div className="relative z-10 mx-auto flex h-full w-full max-w-[1600px] flex-col px-3 py-3 sm:px-5 sm:py-5 lg:px-6 lg:py-6">
        <div className="uw-deck uw-rise relative flex h-full min-h-0 flex-col overflow-hidden rounded-[2.25rem]">
          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_minmax(0,1fr)] gap-x-4 px-4 pt-4 sm:px-6 sm:pt-6 lg:grid-cols-[228px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-0 lg:px-0 lg:pt-0 xl:grid-cols-[228px_minmax(0,1fr)_288px]">
            <aside className="contents lg:flex lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:border-r lg:border-white/[0.07] lg:px-5 lg:py-6 uw-scroll">
              <div className="col-start-1 row-start-1 flex items-center gap-3">
                <WaveMark className="h-10 w-10 shrink-0 drop-shadow-[0_0_20px_rgba(255,92,130,0.45)]" />
                <p className="font-display text-[1.2rem] font-semibold leading-none tracking-[-0.035em] text-ink">
                  UgaasWave
                </p>
              </div>

              <nav
                aria-label="Main"
                className="fixed inset-x-4 bottom-4 z-30 grid grid-cols-4 gap-1 rounded-full border border-white/12 bg-[#16060d]/85 p-1.5 shadow-[0_24px_70px_-18px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl lg:static lg:mt-9 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:gap-1.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none lg:backdrop-blur-none"
              >
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      className={({ isActive }) =>
                        cx(
                          'relative flex min-h-12 items-center justify-center gap-1.5 rounded-full px-2 py-1.5 text-[0.68rem] font-semibold transition-all duration-200 lg:min-h-11 lg:justify-start lg:gap-3 lg:rounded-2xl lg:px-3.5 lg:text-sm',
                          isActive
                            ? 'border border-white/10 bg-white/[0.09] text-ink shadow-[0_10px_32px_-14px_rgba(255,92,130,0.65),inset_0_1px_0_rgba(255,255,255,0.12)]'
                            : 'border border-transparent text-muted hover:bg-white/[0.05] hover:text-rose-soft',
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          {isActive ? (
                            <span
                              aria-hidden="true"
                              className="absolute bottom-1 left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-full bg-gradient-to-r from-rose to-crimson shadow-[0_0_12px_rgba(255,92,130,0.9)] lg:bottom-auto lg:left-0 lg:top-1/2 lg:h-5 lg:w-[3px] lg:-translate-y-1/2 lg:translate-x-0"
                            />
                          ) : null}
                          <Icon className="h-[18px] w-[18px] shrink-0 lg:h-5 lg:w-5" />
                          <span>{item.label}</span>
                        </>
                      )}
                    </NavLink>
                  );
                })}
              </nav>

              <div className="col-start-2 row-start-1 flex items-center justify-end gap-2 lg:col-start-auto lg:row-start-auto lg:mt-auto lg:flex-wrap lg:items-center lg:justify-between lg:gap-2 lg:rounded-[1.25rem] lg:border lg:border-white/10 lg:bg-white/[0.04] lg:p-3">
                <p
                  className="hidden min-w-0 max-w-[8.5rem] truncate text-xs text-rose-soft/85 sm:block lg:max-w-[7.25rem]"
                  title={email}
                >
                  {email || '…'}
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={logoutMutation.isPending}
                  aria-label={logoutMutation.isPending ? 'Signing out…' : 'Sign out'}
                  title="Sign out"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-rose-soft transition-colors hover:border-ember/40 hover:bg-white/10 hover:text-ink disabled:cursor-not-allowed disabled:opacity-60 lg:h-9 lg:w-9 lg:rounded-xl"
                >
                  {logoutMutation.isPending ? (
                    <Skeleton className="h-3.5 w-3.5 rounded-full" />
                  ) : (
                    <LogoutIcon className="h-4 w-4" />
                  )}
                </button>
                {logoutError ? (
                  <p
                    role="alert"
                    className="w-full text-right text-xs leading-snug text-danger lg:text-left"
                  >
                    {logoutError}
                  </p>
                ) : null}
              </div>
            </aside>

            <main className="col-span-2 row-start-2 min-h-0 overflow-y-auto overscroll-contain px-4 pb-44 pt-7 uw-scroll sm:px-6 sm:pt-9 lg:col-span-1 lg:col-start-2 lg:row-start-1 lg:px-8 lg:pb-28 lg:pt-8 xl:px-10">
              <div className="mx-auto w-full max-w-4xl">
                <Outlet />
              </div>
            </main>

            <aside
              aria-label="Archive overview"
              className="hidden min-w-0 flex-col gap-4 overflow-y-auto border-l border-white/[0.07] px-5 py-6 uw-scroll xl:col-start-3 xl:row-start-1 xl:flex xl:min-h-0"
            >
              <section className="relative overflow-hidden rounded-[1.5rem] border border-white/10 bg-white/[0.04] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-muted/80">Signal</p>
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full rounded-full bg-success opacity-60" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-success shadow-[0_0_10px_rgba(142,240,200,0.9)]" />
                  </span>
                </div>
                <div className="relative mx-auto my-1 h-40 w-40">
                  <SignalOrb className="h-full w-full drop-shadow-[0_0_35px_rgba(217,30,69,0.35)]" />
                </div>
                <p className="text-center font-display text-sm font-semibold tracking-[-0.02em] text-ink">
                  On air
                </p>
              </section>

              <section className="rounded-[1.5rem] border border-white/10 bg-white/[0.04] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
                <p className="text-xs font-semibold text-muted/80">Lanes</p>
                <ul className="mt-3.5 space-y-2.5">
                  {STORAGE_LANES.map((lane) => (
                    <li
                      key={lane.label}
                      className="flex items-center gap-2.5 text-xs font-medium text-rose-soft/85"
                    >
                      <span
                        aria-hidden="true"
                        className={cx('h-1.5 w-1.5 shrink-0 rounded-full', lane.dot)}
                      />
                      {lane.label}
                    </li>
                  ))}
                </ul>
              </section>
            </aside>
          </div>
        </div>
      </div>

      <PlaybackSessionSync />
      <AudioController />
      <PlayerBar />
      <MiniPlayerTrigger />
    </div>
  );
}
