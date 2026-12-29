import { PageHeader } from '../components/ui';

function ImportVisual() {
  return (
    <svg viewBox="0 0 240 240" className="h-full w-full" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="uwImportBeam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff5c82" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ff5c82" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="uwImportCore" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#ff8eab" />
          <stop offset="0.5" stopColor="#d91e45" />
          <stop offset="1" stopColor="#2a0a16" />
        </radialGradient>
      </defs>
      <circle cx="120" cy="120" r="104" fill="none" stroke="#ffe9ee" strokeOpacity="0.08" />
      <circle
        cx="120"
        cy="120"
        r="80"
        fill="none"
        stroke="#ff5c82"
        strokeOpacity="0.22"
        strokeDasharray="3 9"
      />
      <circle cx="120" cy="120" r="58" fill="none" stroke="#ffe9ee" strokeOpacity="0.1" />
      <path d="M120 26v54" stroke="url(#uwImportBeam)" strokeWidth="16" strokeLinecap="round" />
      <g className="uw-pulse-soft">
        <rect
          x="78"
          y="78"
          width="84"
          height="84"
          rx="28"
          fill="url(#uwImportCore)"
          stroke="#ffd3de"
          strokeOpacity="0.3"
        />
      </g>
      <g
        fill="none"
        stroke="#fff3f5"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M120 98v42" />
        <path d="m104 126 16 16 16-16" />
        <path d="M94 150v6a8 8 0 0 0 8 8h36a8 8 0 0 0 8-8v-6" />
      </g>
      <circle cx="42" cy="76" r="2" fill="#ffb56e" opacity="0.8" />
      <circle cx="202" cy="158" r="1.6" fill="#ff5c82" opacity="0.7" />
    </svg>
  );
}

export default function ImportPage() {
  return (
    <>
      <PageHeader title="Import" description="Add tracks from YouTube." />

      <section className="uw-glass relative overflow-hidden rounded-[2rem] p-6 sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-16 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(217,30,69,0.22),transparent_68%)] blur-2xl"
        />
        <div className="relative grid items-center gap-8 md:grid-cols-[minmax(0,1fr)_240px]">
          <div>
            <h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[2.1rem]">
              Import is not wired up yet
            </h2>
            <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-muted">
              Link capture and quality presets arrive with the media pipeline.
            </p>
          </div>

          <div className="mx-auto h-48 w-48 sm:h-60 sm:w-60">
            <ImportVisual />
          </div>
        </div>
      </section>
    </>
  );
}
