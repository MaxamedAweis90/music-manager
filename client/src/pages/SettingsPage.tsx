import { useMeQuery } from '../api/auth';
import { ChangePasswordForm } from '../components/settings/ChangePasswordForm';
import { DevicesPanel } from '../components/settings/DevicesPanel';
import { PageHeader } from '../components/ui';

export default function SettingsPage() {
  const meQuery = useMeQuery();
  const email = meQuery.data?.email;

  return (
    <>
      <PageHeader
        title="Settings"
        description={
          email
            ? `Signed in as ${email}. Review trusted browsers, active sessions, and your password.`
            : 'Review trusted browsers, active sessions, and your password.'
        }
      />

      <div className="space-y-10">
        <section aria-labelledby="devices-settings-heading">
          <div className="mb-5">
            <h2
              id="devices-settings-heading"
              className="font-display text-2xl font-semibold tracking-[-0.01em] text-ink"
            >
              Devices &amp; sessions
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
              Up to 5 devices and sessions can be active. Revoking a device removes its trust and
              signs out every session linked to it.
            </p>
          </div>
          <DevicesPanel />
        </section>

        <section aria-labelledby="password-settings-heading">
          <div className="mb-4">
            <h2
              id="password-settings-heading"
              className="font-display text-2xl font-semibold tracking-[-0.01em] text-ink"
            >
              Change password
            </h2>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-muted">
              Changing your password rotates this session and signs out every other session.
            </p>
          </div>
          <div className="rounded-panel border border-line bg-surface p-5 sm:p-6">
            <ChangePasswordForm />
          </div>
        </section>
      </div>
    </>
  );
}
