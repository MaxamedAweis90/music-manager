import { PageHeader } from '../components/ui';

function PlaylistVisual() {
  return (
    <div className="relative mx-auto h-48 w-48 sm:h-60 sm:w-60" aria-hidden="true">
      <div className="absolute inset-6 rotate-[-8deg] rounded-[1.8rem] border border-white/10 bg-[linear-gradient(145deg,rgba(255,92,130,0.16),rgba(42,10,22,0.45))] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]" />
      <div className="absolute inset-6 rotate-[6deg] rounded-[1.8rem] border border-white/12 bg-[linear-gradient(145deg,rgba(255,181,110,0.14),rgba(24,6,13,0.6))] shadow-[0_24px_60px_-24px_rgba(0,0,0,0.9)]" />
      <div className="absolute inset-x-7 inset-y-10 rounded-[1.6rem] border border-white/15 bg-[linear-gradient(145deg,rgba(48,12,25,0.9),rgba(14,3,7,0.92))] p-4 shadow-[0_30px_70px_-24px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-xl">
        <div className="flex items-center gap-2">
          <span className="h-8 w-8 rounded-[0.7rem] bg-[linear-gradient(135deg,#ff6b8c,#d91e45_55%,#8f0d29)] shadow-[0_0_20px_rgba(255,61,105,0.5)]" />
          <div className="space-y-1.5">
            <span className="block h-1.5 w-16 rounded-full bg-white/30" />
            <span className="block h-1.5 w-10 rounded-full bg-white/15" />
          </div>
        </div>
        <div className="mt-5 space-y-2.5">
          {[72, 56, 64, 44].map((width, index) => (
            <div key={width} className="flex items-center gap-2">
              <span
                className={`h-5 w-5 shrink-0 rounded-lg border border-white/10 ${
                  index === 0 ? 'bg-rose/30' : 'bg-white/[0.05]'
                }`}
              />
              <span
                className="block h-1.5 rounded-full bg-white/20"
                style={{ width: `${width}%` }}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function PlaylistsPage() {
  return (
    <>
      <PageHeader title="Playlists" description="Your listening order." />

      <section className="uw-glass relative overflow-hidden rounded-[2rem] p-6 sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,181,110,0.16),transparent_68%)] blur-2xl"
        />
        <div className="relative grid items-center gap-8 md:grid-cols-[minmax(0,1fr)_240px]">
          <div>
            <h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[2.1rem]">
              Playlists arrive with the player
            </h2>
            <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-muted">
              Build queues once tracks and playback are live.
            </p>
          </div>

          <PlaylistVisual />
        </div>
      </section>
    </>
  );
}
