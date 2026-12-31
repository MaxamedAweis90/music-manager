import { useId, useState, type KeyboardEvent } from 'react';
import { useSmoothScroll } from '../hooks/useSmoothScroll';
import { useMeQuery } from '../api/auth';
import { cx } from '../lib/cx';
import { ChangePasswordForm } from '../components/settings/ChangePasswordForm';
import { DevicesPanel } from '../components/settings/DevicesPanel';
import { ReconciliationPanel } from '../components/settings/ReconciliationPanel';
import { StorageSummaryPanel } from '../components/settings/StorageSummaryPanel';
import { ToolsPanel } from '../components/settings/ToolsPanel';
import { Skeleton } from '../components/Skeleton';
import { Alert, PageHeader } from '../components/ui';
import { getErrorMessage } from '../lib/errors';

type SettingsTab = 'profile' | 'storage' | 'sessions';

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'profile', label: 'Profile' },
  { id: 'storage', label: 'Storage' },
  { id: 'sessions', label: 'Sessions' },
];

function ProfilePanel() {
  const meQuery = useMeQuery();

  return (
    <div className="space-y-10">
      <section aria-labelledby="profile-account-heading">
        <div className="mb-4">
          <h2
            id="profile-account-heading"
            className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl"
          >
            Account
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            The single account used to sign in to this UgaasWave library.
          </p>
        </div>
        <div className="uw-glass rounded-panel p-5 sm:p-6">
          {meQuery.isPending ? (
            <div role="status" aria-label="Loading account details">
              <span className="sr-only">Loading account details…</span>
              <div aria-hidden="true" className="flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-2">
                  <Skeleton className="h-2.5 w-16 rounded-full" />
                  <Skeleton className="h-4 w-48 max-w-full rounded-full" />
                </div>
                <div className="w-full max-w-md space-y-2">
                  <Skeleton className="h-2.5 w-full rounded-full" />
                  <Skeleton className="h-2.5 w-3/4 rounded-full" />
                </div>
              </div>
            </div>
          ) : meQuery.isError ? (
            <Alert tone="error">
              Couldn&apos;t load account details. {getErrorMessage(meQuery.error)}
            </Alert>
          ) : (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-muted/75">
                  Email
                </p>
                <p className="mt-1 text-base font-medium text-ink">{meQuery.data.email}</p>
              </div>
              <p className="max-w-md text-xs leading-relaxed text-muted">
                Used for sign-in, verification codes, and security alerts.
              </p>
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="password-settings-heading">
        <div className="mb-4">
          <h2
            id="password-settings-heading"
            className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl"
          >
            Change password
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Signs out every other session.
          </p>
        </div>
        <div className="uw-glass rounded-panel p-5 sm:p-6">
          <ChangePasswordForm />
        </div>
      </section>
    </div>
  );
}

function StoragePanel() {
  return (
    <div className="space-y-10">
      <section aria-labelledby="storage-settings-heading">
        <div className="mb-4">
          <h2
            id="storage-settings-heading"
            className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl"
          >
            Storage usage
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Local disk and GridFS sizes, plus track counts by storage state.
          </p>
        </div>
        <StorageSummaryPanel />
      </section>

      <section aria-labelledby="reconciliation-settings-heading">
        <div className="mb-4">
          <h2
            id="reconciliation-settings-heading"
            className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl"
          >
            Reconciliation
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Compare stored files against track records before cleaning anything up.
          </p>
        </div>
        <ReconciliationPanel />
      </section>

      <section aria-labelledby="tools-settings-heading">
        <div className="mb-4">
          <h2
            id="tools-settings-heading"
            className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl"
          >
            yt-dlp
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Check the installed version and update the downloader in place.
          </p>
        </div>
        <ToolsPanel />
      </section>
    </div>
  );
}

function SessionsPanel() {
  return (
    <div className="space-y-10">
      <section aria-labelledby="devices-settings-heading">
        <div className="mb-5">
          <h2
            id="devices-settings-heading"
            className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl"
          >
            Devices &amp; sessions
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
            Trusted browsers and active sessions.
          </p>
        </div>
        <DevicesPanel />
      </section>
    </div>
  );
}

export default function SettingsPage() {
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');
  const baseId = useId();
  const scrollTo = useSmoothScroll();

  function tabId(tab: SettingsTab): string {
    return `${baseId}-tab-${tab}`;
  }

  function panelId(tab: SettingsTab): string {
    return `${baseId}-panel-${tab}`;
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number): void {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const next = TABS[(index + direction + TABS.length) % TABS.length]!;
    setActiveTab(next.id);
    document.getElementById(tabId(next.id))?.focus();
    // Scroll to the panel after tab change
    requestAnimationFrame(() => {
      const panel = document.getElementById(panelId(next.id));
      scrollTo(panel);
    });
  }

  return (
    <>
      <PageHeader
        title="Settings"
        description="Profile, storage, and sessions."
      />

      <div
        role="tablist"
        aria-label="Settings sections"
        className="mb-8 inline-flex flex-wrap gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1 backdrop-blur-md"
      >
        {TABS.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={tabId(tab.id)}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={panelId(tab.id)}
              tabIndex={selected ? 0 : -1}
              onClick={() => {
                setActiveTab(tab.id);
                requestAnimationFrame(() => {
                  const panel = document.getElementById(panelId(tab.id));
                  scrollTo(panel);
                });
              }}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={cx(
                'min-h-10 rounded-full px-5 py-2 text-sm font-semibold tracking-[-0.005em] transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember/70',
                selected
                  ? 'border border-ember/35 bg-ember/15 text-ink shadow-[0_10px_30px_-16px_rgba(255,92,130,0.9)]'
                  : 'border border-transparent text-muted hover:bg-white/[0.05] hover:text-rose-soft',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={panelId(activeTab)}
        aria-labelledby={tabId(activeTab)}
        tabIndex={0}
        className="focus-visible:outline-none"
      >
        {activeTab === 'profile' ? <ProfilePanel /> : null}
        {activeTab === 'storage' ? <StoragePanel /> : null}
        {activeTab === 'sessions' ? <SessionsPanel /> : null}
      </div>
    </>
  );
}
