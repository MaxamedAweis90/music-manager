import { ChangePasswordForm } from '../components/settings/ChangePasswordForm';
import { DevicesPanel } from '../components/settings/DevicesPanel';
import { ReconciliationPanel } from '../components/settings/ReconciliationPanel';
import { StorageSummaryPanel } from '../components/settings/StorageSummaryPanel';
import { ToolsPanel } from '../components/settings/ToolsPanel';
import { PageHeader } from '../components/ui';

export default function SettingsPage() {
  return (
    <>
      <PageHeader
        title="Settings"
        description="Devices, sessions, storage usage, tools, and library maintenance."
      />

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
      </div>
    </>
  );
}
