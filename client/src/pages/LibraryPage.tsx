import { Link } from 'react-router-dom';
import { LibraryIcon } from '../components/icons';
import { PageHeader } from '../components/ui';

export default function LibraryPage() {
  return (
    <>
      <PageHeader
        title="Library"
        description="Every track you keep, stored on your own disk and database."
      />

      <section className="rounded-panel border border-line bg-surface p-6 sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-mist text-spruce">
          <LibraryIcon className="h-6 w-6" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-semibold text-ink">
          Your library is waiting
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          Tracks you import will appear here with cover art, format details, and where each copy
          lives. Start by importing a track from YouTube; the import pipeline arrives next.
        </p>
        <Link
          to="/import"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-field bg-spruce px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-spruce-deep"
        >
          Open Import
        </Link>
      </section>
    </>
  );
}
