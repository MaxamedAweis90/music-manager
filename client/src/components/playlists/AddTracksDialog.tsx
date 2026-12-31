import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { playlistKeys, playlistsApi } from '../../api/playlists';
import { tracksApi, trackKeys } from '../../api/tracks';
import { useDebouncedValue } from '../../hooks/useDebouncedValue';
import { cx } from '../../lib/cx';
import { getErrorMessage, isUnauthenticatedError } from '../../lib/errors';
import { formatDuration } from '../../lib/format';
import { SearchIcon } from '../icons';
import { TrackCover } from '../library/TrackCover';
import { Skeleton } from '../Skeleton';
import { useToasts } from '../ToastProvider';
import { Alert, Button, inputClass } from '../ui';

export function AddTracksDialog({
  playlistId,
  playlistName,
  existingTrackIds,
  onClose,
}: {
  playlistId: string;
  playlistName: string;
  existingTrackIds: string[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [search, setSearch] = useState('');
  const [addingId, setAddingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search, 250);
  const q = debouncedSearch.trim();

  const tracksQuery = useQuery({
    queryKey: trackKeys.list({ limit: 100, ...(q ? { q } : {}) }),
    queryFn: ({ signal }) =>
      tracksApi.list({ limit: 100, ...(q ? { q } : {}) }, signal),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const addMutation = useMutation({
    mutationFn: (trackId: string) => playlistsApi.addTrack(playlistId, trackId),
    onSuccess(_result, trackId) {
      void queryClient.invalidateQueries({
        queryKey: playlistKeys.detail(playlistId),
      });
      void queryClient.invalidateQueries({ queryKey: playlistKeys.lists() });
      const track = tracksQuery.data?.items.find((item) => item.id === trackId);
      pushToast({
        tone: 'success',
        title: 'Track added',
        message: track ? `Added “${track.title}” to “${playlistName}”.` : undefined,
      });
    },
    onError(err) {
      const message = getErrorMessage(err);
      setError(message);
      if (!isUnauthenticatedError(err)) {
        pushToast({ tone: 'error', title: 'Could not add track', message });
      }
    },
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !addMutation.isPending) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [addMutation.isPending, onClose]);

  function handleAdd(trackId: string): void {
    setError(null);
    setAddingId(trackId);
    addMutation.mutate(trackId, {
      onSettled() {
        setAddingId(null);
      },
    });
  }

  const tracks = tracksQuery.data?.items ?? [];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Add tracks to ${playlistName}`}
        className="uw-glass flex max-h-[min(44rem,90dvh)] w-full max-w-xl flex-col overflow-hidden rounded-[1.75rem] bg-[linear-gradient(145deg,rgba(42,10,22,0.97),rgba(12,3,7,0.98))] p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.98)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-[-0.025em] text-ink">
              Add tracks
            </h2>
            <p className="mt-1 text-sm text-muted">
              Pick tracks from your library to add to “{playlistName}”.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add tracks"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-rose-soft transition-colors hover:border-ember/40 hover:text-ink"
          >
            ✕
          </button>
        </div>

        <div className="relative mt-4">
          <label htmlFor="add-tracks-search" className="sr-only">
            Search tracks to add
          </label>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-muted/70" />
          <input
            id="add-tracks-search"
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search your library…"
            className={cx(inputClass, 'min-h-11 py-2.5 pl-11')}
          />
        </div>

        {error ? (
          <Alert tone="error" className="mt-3 text-xs">
            {error}
          </Alert>
        ) : null}

        <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1 uw-scroll">
          {tracksQuery.isPending ? (
            <div role="status" aria-label="Loading tracks">
              <span className="sr-only">Loading tracks…</span>
              <div aria-hidden="true" className="space-y-2">
                {[0, 1, 2, 3].map((index) => (
                  <div
                    key={index}
                    className="flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.025] p-2.5"
                  >
                    <Skeleton className="h-11 w-11 shrink-0 rounded-[0.85rem]" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-2/5 rounded-full" />
                      <Skeleton className="h-2.5 w-1/3 rounded-full" />
                    </div>
                    <Skeleton className="h-9 w-16 shrink-0 rounded-full" />
                  </div>
                ))}
              </div>
            </div>
          ) : tracksQuery.isError ? (
            <Alert tone="error">
              Couldn&apos;t load tracks. {getErrorMessage(tracksQuery.error)}
            </Alert>
          ) : tracks.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/15 bg-white/[0.025] p-6 text-center text-sm text-muted">
              {q ? `No tracks match “${q}”.` : 'Your library has no tracks yet.'}
            </p>
          ) : (
            <ul aria-label="Library tracks to add" className="space-y-2">
              {tracks.map((track) => {
                const alreadyAdded = existingTrackIds.includes(track.id);
                const pending = addingId === track.id;
                return (
                  <li
                    key={track.id}
                    className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.03] p-2.5"
                  >
                    <TrackCover track={track} className="h-11 w-11 rounded-[0.85rem]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{track.title}</p>
                      <p className="truncate text-xs text-muted">
                        {track.artist || 'Unknown artist'}
                        {track.durationSec > 0 ? ` · ${formatDuration(track.durationSec)}` : ''}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={alreadyAdded ? 'secondary' : 'primary'}
                      disabled={alreadyAdded || addMutation.isPending}
                      pending={pending}
                      aria-label={
                        alreadyAdded
                          ? `${track.title} already in playlist`
                          : `Add ${track.title} to playlist`
                      }
                      onClick={() => handleAdd(track.id)}
                    >
                      {alreadyAdded ? 'Added' : 'Add'}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="mt-5 flex justify-end">
          <Button variant="secondary" onClick={onClose} disabled={addMutation.isPending}>
            Done
          </Button>
        </div>
      </div>
    </div>
  );
}
