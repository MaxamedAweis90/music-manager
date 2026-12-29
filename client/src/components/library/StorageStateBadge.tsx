import type { TrackStorageState } from '../../api/tracks';
import { STORAGE_STATE_INFO } from '../../lib/storage';
import { cx } from '../../lib/cx';

export function StorageStateBadge({
  state,
  className,
}: {
  state: TrackStorageState;
  className?: string;
}) {
  const info = STORAGE_STATE_INFO[state];
  return (
    <span
      title={info.description}
      data-storage-state={state}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.68rem] font-semibold leading-5',
        state === 'local_only' && 'border-ember/35 bg-ember/12 text-ember',
        state === 'synced' && 'border-rose/35 bg-rose/12 text-rose-soft',
        state === 'db_only' && 'border-white/12 bg-white/[0.05] text-muted',
        className,
      )}
    >
      <span aria-hidden="true" className={cx('h-1.5 w-1.5 rounded-full', info.dotClass)} />
      {info.label}
    </span>
  );
}
