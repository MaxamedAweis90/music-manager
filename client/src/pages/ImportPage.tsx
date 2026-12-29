import { ImportIcon } from '../components/icons';
import { PageHeader } from '../components/ui';

export default function ImportPage() {
  return (
    <>
      <PageHeader
        title="Import"
        description="Bring in audio from YouTube and keep a compact copy you control."
      />

      <section className="rounded-panel border border-line bg-surface p-6 sm:p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-mist text-spruce">
          <ImportIcon className="h-6 w-6" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-semibold text-ink">
          Import is not wired up yet
        </h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
          Pasting a YouTube link and choosing a quality preset lands with the media pipeline.
          Until then, this space is ready for the import form and its live job progress.
        </p>
      </section>
    </>
  );
}
