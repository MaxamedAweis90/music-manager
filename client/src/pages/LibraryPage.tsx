import { Link } from 'react-router-dom';
import { SignalOrb } from '../components/SignalOrb';
import { PageHeader } from '../components/ui';

const LANES = [
  { label: 'Local only', dot: 'bg-ember shadow-[0_0_10px_rgba(255,181,110,0.8)]' },
  { label: 'DB only', dot: 'bg-rose shadow-[0_0_10px_rgba(255,92,130,0.8)]' },
  { label: 'Synced', dot: 'bg-success shadow-[0_0_10px_rgba(142,240,200,0.8)]' },
];

export default function LibraryPage() {
  return (
    <>
      <PageHeader title="Library" description="Your private collection." />

      <section className="uw-glass relative overflow-hidden rounded-[2rem] p-6 sm:p-8 lg:p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(255,92,130,0.22),transparent_68%)] blur-2xl"
        />
        <div className="relative grid items-center gap-8 md:grid-cols-[minmax(0,1fr)_240px]">
          <div>
            <h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[2.1rem]">
              Your library is waiting
            </h2>
            <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-muted">
              Import a track to start collecting.
            </p>
            <Link
              to="/import"
              className="uw-cta mt-6 inline-flex min-h-11 items-center justify-center rounded-full border border-white/15 px-5 py-2.5 text-sm font-semibold text-white transition-[filter,transform] duration-150 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0"
            >
              Open Import
            </Link>

            <ul className="mt-7 flex flex-wrap gap-2">
              {LANES.map((lane) => (
                <li
                  key={lane.label}
                  className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[0.7rem] font-semibold text-rose-soft/85"
                >
                  <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${lane.dot}`} />
                  {lane.label}
                </li>
              ))}
            </ul>
          </div>

          <div className="relative mx-auto h-44 w-44 sm:h-56 sm:w-56">
            <div
              aria-hidden="true"
              className="absolute inset-0 rotate-6 rounded-[2rem] border border-white/10 bg-[linear-gradient(145deg,rgba(255,92,130,0.16),rgba(42,10,22,0.4))]"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 -rotate-3 rounded-[2rem] border border-white/12 bg-[linear-gradient(145deg,rgba(255,181,110,0.12),rgba(24,6,13,0.55))]"
            />
            <div className="relative flex h-full w-full items-center justify-center rounded-[2rem] border border-white/15 bg-[linear-gradient(145deg,rgba(48,12,25,0.92),rgba(14,3,7,0.95))] shadow-[0_30px_70px_-24px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-xl">
              <SignalOrb className="h-[88%] w-[88%] drop-shadow-[0_0_40px_rgba(217,30,69,0.35)]" />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
