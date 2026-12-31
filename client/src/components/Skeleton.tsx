import { cx } from '../lib/cx';

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('uw-skeleton', className)} />;
}

export function TrackListSkeleton({
  count = 3,
  view = 'list',
  label = 'Loading tracks',
  showAction = false,
}: {
  count?: number;
  view?: 'list' | 'grid';
  label?: string;
  showAction?: boolean;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cx(
        view === 'grid'
          ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'
          : 'space-y-3',
      )}
    >
      <span className="sr-only">{label}…</span>
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className={cx(
            'rounded-[1.55rem] border border-white/8 bg-white/[0.025] p-4',
            view === 'grid' ? 'flex flex-col gap-3' : 'flex items-center gap-4',
          )}
        >
          <Skeleton
            className={cx(
              'shrink-0 rounded-[1.1rem]',
              view === 'grid' ? 'aspect-square w-full' : 'h-16 w-16',
            )}
          />
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className="h-3.5 w-2/5 max-w-full rounded-full" />
            <Skeleton className="h-3 w-1/4 rounded-full" />
            <Skeleton className="h-2.5 w-1/3 max-w-full rounded-full" />
          </div>
          {showAction ? (
            <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
          ) : null}
        </div>
      ))}
    </div>
  );
}
