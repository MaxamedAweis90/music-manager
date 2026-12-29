import { PlaylistIcon } from '../components/icons';
import { PageHeader } from '../components/ui';

export default function PlaylistsPage() {
  return (
    <>
      <PageHeader
        title="Playlists"
        description="Shape your own listening order from the tracks you keep."
      />

      <section className="rounded-panel border border-line bg-surface p-6 sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-mist text-spruce">
          <PlaylistIcon className="h-6 w-6" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-semibold text-ink">
          Playlists arrive with the player
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          Once your library has tracks and a working player, you will be able to build ordered
          playlists here and drag tracks into place.
        </p>
      </section>
    </>
  );
}
