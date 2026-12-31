import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  playlistKeys,
  playlistsApi,
  type CreatePlaylistInput,
  type PlaylistDTO,
  type PlaylistDetailResponse,
} from '../api/playlists';
import type { TrackDTO } from '../api/tracks';
import { AddTracksDialog } from '../components/playlists/AddTracksDialog';
import { PlaylistFormDialog } from '../components/playlists/PlaylistFormDialog';
import { PlaylistImportDialog } from '../components/playlists/PlaylistImportDialog';
import { SortableTrackRow } from '../components/playlists/SortableTrackRow';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { PlayIcon, PlaylistIcon, TrashIcon } from '../components/icons';
import { Skeleton } from '../components/Skeleton';
import { toPlayerTrack } from '../components/library/TrackCard';
import { useToasts } from '../components/ToastProvider';
import { Alert, Button, PageHeader } from '../components/ui';
import { cx } from '../lib/cx';
import { getErrorMessage, isUnauthenticatedError } from '../lib/errors';
import { formatRelativeTime } from '../lib/format';
import { playTrack } from '../lib/player';

type PlaylistFormState =
  | { mode: 'create' }
  | { mode: 'edit'; playlist: PlaylistDTO };

function PlaylistEmptyVisual() {
  return (
    <div className="relative mx-auto h-32 w-32" aria-hidden="true">
      <div className="absolute inset-3 rotate-[-9deg] rounded-[1.3rem] border border-white/10 bg-[linear-gradient(145deg,rgba(255,92,130,0.16),rgba(42,10,22,0.45))]" />
      <div className="absolute inset-3 rotate-[7deg] rounded-[1.3rem] border border-white/12 bg-[linear-gradient(145deg,rgba(255,181,110,0.14),rgba(24,6,13,0.6))]" />
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl border border-white/15 bg-[#2b0d18] text-rose-soft shadow-[0_16px_36px_-14px_rgba(255,92,130,0.55)]">
          <PlaylistIcon className="h-7 w-7" />
        </span>
      </div>
    </div>
  );
}

function PlaylistDetailSkeletonContent() {
  return (
    <div className="space-y-4">
      <div className="uw-glass rounded-[1.75rem] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2.5">
            <Skeleton className="h-6 w-48 max-w-full rounded-full" />
            <Skeleton className="h-3 w-2/3 rounded-full" />
            <Skeleton className="h-2.5 w-32 rounded-full" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Skeleton className="h-9 w-20 rounded-full" />
            <Skeleton className="h-9 w-16 rounded-full" />
            <Skeleton className="h-9 w-24 rounded-full" />
            <Skeleton className="h-9 w-20 rounded-full" />
          </div>
        </div>
      </div>
      {[0, 1, 2, 3].map((index) => (
        <div
          key={index}
          className="flex items-center gap-3 rounded-[1.35rem] border border-white/8 bg-white/[0.025] p-3.5"
        >
          <Skeleton className="h-12 w-12 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5 rounded-full" />
            <Skeleton className="h-2.5 w-1/4 rounded-full" />
          </div>
          <Skeleton className="h-8 w-20 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}

function PlaylistDetailSkeleton() {
  return (
    <div role="status" aria-label="Loading playlist">
      <span className="sr-only">Loading playlist…</span>
      <div aria-hidden="true">
        <PlaylistDetailSkeletonContent />
      </div>
    </div>
  );
}

function PlaylistsPageSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading playlists"
      className="grid gap-5 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]"
    >
      <span className="sr-only">Loading playlists…</span>
      <aside aria-hidden="true" className="min-w-0 space-y-2">
        {[0, 1, 2, 3].map((index) => (
          <div
            key={index}
            className="rounded-[1.35rem] border border-white/8 bg-white/[0.025] p-3.5"
          >
            <Skeleton className="h-3.5 w-3/5 rounded-full" />
            <div className="mt-2.5 space-y-1.5">
              <Skeleton className="h-2.5 w-full rounded-full" />
              <Skeleton className="h-2.5 w-4/5 rounded-full" />
            </div>
            <Skeleton className="mt-3 h-2 w-20 rounded-full" />
          </div>
        ))}
      </aside>
      <section className="min-w-0" aria-hidden="true">
        <PlaylistDetailSkeletonContent />
      </section>
    </div>
  );
}

export default function PlaylistsPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [searchParams, setSearchParams] = useSearchParams();
  const [formState, setFormState] = useState<PlaylistFormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [addTracksOpen, setAddTracksOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const playlistsQuery = useQuery({
    queryKey: playlistKeys.list(),
    queryFn: ({ signal }) => playlistsApi.list(signal),
    select: (response) => response.items,
    retry: false,
  });
  const playlists = playlistsQuery.data ?? [];
  const requestedId = searchParams.get('playlist');
  const activePlaylist =
    playlists.find((playlist) => playlist.id === requestedId) ?? playlists[0] ?? null;
  const activeId = activePlaylist?.id ?? null;

  const detailQuery = useQuery({
    queryKey: playlistKeys.detail(activeId ?? 'none'),
    queryFn: ({ signal }) => playlistsApi.get(activeId as string, signal),
    enabled: activeId !== null,
    retry: false,
  });
  const detail = detailQuery.data;

  function selectPlaylist(id: string): void {
    const next = new URLSearchParams(searchParams);
    next.set('playlist', id);
    setSearchParams(next, { replace: true });
  }

  function clearSelectedPlaylist(): void {
    const next = new URLSearchParams(searchParams);
    next.delete('playlist');
    setSearchParams(next, { replace: true });
  }

  const createMutation = useMutation({
    mutationFn: (input: CreatePlaylistInput) => playlistsApi.create(input),
    onSuccess(response) {
      setFormState(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: playlistKeys.lists() });
      selectPlaylist(response.playlist.id);
      pushToast({
        tone: 'success',
        title: 'Playlist created',
        message: `“${response.playlist.name}” is ready for tracks.`,
      });
    },
    onError(error) {
      const message = getErrorMessage(error);
      setFormError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({ tone: 'error', title: 'Could not create playlist', message });
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, input }: { id: string; input: CreatePlaylistInput }) =>
      playlistsApi.update(id, input),
    onSuccess(response) {
      setFormState(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: playlistKeys.lists() });
      void queryClient.invalidateQueries({
        queryKey: playlistKeys.detail(response.playlist.id),
      });
      pushToast({
        tone: 'success',
        title: 'Playlist updated',
        message: `Saved “${response.playlist.name}”.`,
      });
    },
    onError(error) {
      const message = getErrorMessage(error);
      setFormError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({ tone: 'error', title: 'Could not update playlist', message });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => playlistsApi.remove(id),
    onSuccess(_result, id) {
      void queryClient.invalidateQueries({ queryKey: playlistKeys.lists() });
      queryClient.removeQueries({ queryKey: playlistKeys.detail(id), exact: true });
      setDeleteOpen(false);
      setDeleteError(null);
      clearSelectedPlaylist();
      pushToast({
        tone: 'success',
        title: 'Playlist deleted',
        message: 'The playlist was removed. Your tracks are still in the library.',
      });
    },
    onError(error) {
      const message = getErrorMessage(error);
      setDeleteError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({ tone: 'error', title: 'Delete failed', message });
      }
    },
  });

  const removeTrackMutation = useMutation({
    mutationFn: ({
      playlistId,
      trackId,
    }: {
      playlistId: string;
      trackId: string;
      trackTitle: string;
    }) => playlistsApi.removeTrack(playlistId, trackId),
    onSuccess(_result, variables) {
      void queryClient.invalidateQueries({
        queryKey: playlistKeys.detail(variables.playlistId),
      });
      void queryClient.invalidateQueries({ queryKey: playlistKeys.lists() });
      pushToast({
        tone: 'success',
        title: 'Track removed',
        message: `Removed “${variables.trackTitle}” from the playlist.`,
      });
    },
    onError(error) {
      if (isUnauthenticatedError(error)) return;
      pushToast({
        tone: 'error',
        title: 'Could not remove track',
        message: getErrorMessage(error),
      });
    },
  });

  const reorderMutation = useMutation({
    mutationFn: ({
      playlistId,
      trackIds,
    }: {
      playlistId: string;
      trackIds: string[];
    }) => playlistsApi.setTracks(playlistId, trackIds),
    onMutate: async ({ playlistId, trackIds }) => {
      const key = playlistKeys.detail(playlistId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<PlaylistDetailResponse>(key);
      if (previous) {
        const byId = new Map(previous.tracks.map((track) => [track.id, track]));
        const tracks = trackIds
          .map((id) => byId.get(id))
          .filter((track): track is TrackDTO => track !== undefined);
        queryClient.setQueryData<PlaylistDetailResponse>(key, {
          playlist: {
            ...previous.playlist,
            trackIds,
            trackCount: trackIds.length,
            updatedAt: new Date().toISOString(),
          },
          tracks,
        });
      }
      return { previous };
    },
    onError(error, variables, context) {
      if (context?.previous) {
        queryClient.setQueryData(
          playlistKeys.detail(variables.playlistId),
          context.previous,
        );
      }
      if (isUnauthenticatedError(error)) return;
      pushToast({
        tone: 'error',
        title: 'Could not save order',
        message: getErrorMessage(error),
      });
    },
    onSettled(_data, _error, variables) {
      void queryClient.invalidateQueries({
        queryKey: playlistKeys.detail(variables.playlistId),
      });
      void queryClient.invalidateQueries({ queryKey: playlistKeys.lists() });
    },
  });

  function persistTrackOrder(playlistId: string, tracks: TrackDTO[]): void {
    reorderMutation.mutate({
      playlistId,
      trackIds: tracks.map((track) => track.id),
    });
  }

  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    if (!over || !detail) return;
    const oldIndex = detail.tracks.findIndex((track) => track.id === active.id);
    const newIndex = detail.tracks.findIndex((track) => track.id === over.id);
    if (oldIndex < 0 || newIndex < 0 || oldIndex === newIndex) return;
    persistTrackOrder(detail.playlist.id, arrayMove(detail.tracks, oldIndex, newIndex));
  }

  function handleMove(index: number, delta: number): void {
    if (!detail) return;
    const target = index + delta;
    if (target < 0 || target >= detail.tracks.length) return;
    persistTrackOrder(detail.playlist.id, arrayMove(detail.tracks, index, target));
  }

  function openCreateForm(): void {
    setFormError(null);
    setFormState({ mode: 'create' });
  }

  function openEditForm(): void {
    if (!activePlaylist) return;
    setFormError(null);
    setFormState({ mode: 'edit', playlist: activePlaylist });
  }

  const tracks = detail?.tracks ?? [];

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <PageHeader
          title="Playlists"
          description="Build listening orders, drag tracks into place, and keep them saved."
        />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setImportOpen(true)}>
            Import playlist
          </Button>
          <Button className="shrink-0" onClick={openCreateForm}>
            New playlist
          </Button>
        </div>
      </div>

      {playlistsQuery.isPending ? (
        <PlaylistsPageSkeleton />
      ) : playlistsQuery.isError ? (
        <div className="space-y-3">
          <Alert tone="error">
            Couldn&apos;t load playlists. {getErrorMessage(playlistsQuery.error)}
          </Alert>
          <Button variant="secondary" onClick={() => void playlistsQuery.refetch()}>
            Try again
          </Button>
        </div>
      ) : playlists.length === 0 ? (
        <section className="uw-glass relative overflow-hidden rounded-[2rem] p-6 text-center sm:p-8 lg:p-10">
          <PlaylistEmptyVisual />
          <h2 className="mt-4 font-display text-2xl font-semibold leading-tight tracking-[-0.035em] text-ink">
            No playlists yet
          </h2>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
            Create a playlist, add tracks from your library, then drag them into the
            perfect order.
          </p>
          <Button className="mt-5" onClick={openCreateForm}>
            Create your first playlist
          </Button>
        </section>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
          <aside aria-label="Playlists" className="min-w-0">
            <ul className="space-y-2">
              {playlists.map((playlist) => {
                const selected = playlist.id === activeId;
                return (
                  <li key={playlist.id}>
                    <button
                      type="button"
                      onClick={() => selectPlaylist(playlist.id)}
                      aria-current={selected ? 'true' : undefined}
                      className={cx(
                        'w-full rounded-[1.35rem] border p-3.5 text-left transition-colors',
                        selected
                          ? 'border-rose/40 bg-rose/10 shadow-[0_20px_50px_-30px_rgba(255,92,130,0.75)]'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]',
                      )}
                    >
                      <p className="truncate font-display text-sm font-semibold tracking-[-0.02em] text-ink">
                        {playlist.name}
                      </p>
                      {playlist.description ? (
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">
                          {playlist.description}
                        </p>
                      ) : null}
                      <p className="mt-2 text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-muted/70">
                        {playlist.trackCount} track{playlist.trackCount === 1 ? '' : 's'}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          </aside>

          <section className="min-w-0">
            {detailQuery.isPending ? (
              <PlaylistDetailSkeleton />
            ) : detailQuery.isError ? (
              <div className="space-y-3">
                <Alert tone="error">
                  Couldn&apos;t load this playlist. {getErrorMessage(detailQuery.error)}
                </Alert>
                <Button variant="secondary" onClick={() => void detailQuery.refetch()}>
                  Try again
                </Button>
              </div>
            ) : detail ? (
              <div className="space-y-4">
                <header className="uw-glass rounded-[1.75rem] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-2xl font-semibold tracking-[-0.03em] text-ink">
                        {detail.playlist.name}
                      </h2>
                      {detail.playlist.description ? (
                        <p className="mt-1.5 text-sm leading-relaxed text-muted">
                          {detail.playlist.description}
                        </p>
                      ) : null}
                      <p className="mt-2 text-xs text-muted/75">
                        {detail.playlist.trackCount} track
                        {detail.playlist.trackCount === 1 ? '' : 's'}
                        {detail.playlist.updatedAt
                          ? ` · updated ${formatRelativeTime(detail.playlist.updatedAt)}`
                          : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        onClick={() => {
                          const firstTrack = tracks[0];
                          if (!firstTrack) return;
                          playTrack(toPlayerTrack(firstTrack), {
                            queue: tracks.map(toPlayerTrack),
                            queueKind: 'playlist',
                          });
                        }}
                        disabled={tracks.length === 0}
                      >
                        <PlayIcon className="h-3.5 w-3.5" />
                        Play
                      </Button>
                      <Button size="sm" variant="secondary" onClick={openEditForm}>
                        Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setAddTracksOpen(true)}
                      >
                        Add tracks
                      </Button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteOpen(true);
                        }}
                        aria-label={`Delete playlist ${detail.playlist.name}`}
                        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-danger/25 bg-danger/5 px-3.5 py-1.5 text-xs font-semibold text-[#ffb4ad] transition-colors hover:border-danger/45 hover:bg-danger/15"
                      >
                        <TrashIcon className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    </div>
                  </div>
                </header>

                {tracks.length === 0 ? (
                  <section className="rounded-[1.75rem] border border-dashed border-white/15 bg-white/[0.025] p-7 text-center sm:p-10">
                    <h3 className="font-display text-xl font-semibold tracking-[-0.025em] text-ink">
                      This playlist is empty
                    </h3>
                    <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
                      Add a few tracks from your library, then drag them into your
                      listening order.
                    </p>
                    <Button className="mt-5" onClick={() => setAddTracksOpen(true)}>
                      Add first tracks
                    </Button>
                  </section>
                ) : (
                  <DndContext
                    sensors={sensors}
                    collisionDetection={closestCenter}
                    onDragEnd={handleDragEnd}
                  >
                    <SortableContext
                      items={tracks.map((track) => track.id)}
                      strategy={verticalListSortingStrategy}
                    >
                      <ul aria-label={`Tracks in ${detail.playlist.name}`} className="space-y-2">
                        {tracks.map((track, index) => (
                          <SortableTrackRow
                            key={track.id}
                            track={track}
                            index={index}
                            total={tracks.length}
                            removing={
                              removeTrackMutation.isPending &&
                              removeTrackMutation.variables?.trackId === track.id
                            }
                            onMove={handleMove}
                            onRemove={(trackId) =>
                              removeTrackMutation.mutate({
                                playlistId: detail.playlist.id,
                                trackId,
                                trackTitle: track.title,
                              })
                            }
                          />
                        ))}
                      </ul>
                    </SortableContext>
                  </DndContext>
                )}
              </div>
            ) : null}
          </section>
        </div>
      )}

      {importOpen ? (
        <PlaylistImportDialog
          onClose={() => setImportOpen(false)}
          onImported={(playlistId) => selectPlaylist(playlistId)}
        />
      ) : null}

      {formState ? (
        <PlaylistFormDialog
          key={
            formState.mode === 'edit'
              ? `edit-${formState.playlist.id}`
              : 'create-playlist'
          }
          title={formState.mode === 'create' ? 'New playlist' : 'Edit playlist'}
          description={
            formState.mode === 'create'
              ? 'Give your playlist a name and an optional note.'
              : 'Update the playlist name or description.'
          }
          initialName={formState.mode === 'edit' ? formState.playlist.name : ''}
          initialDescription={
            formState.mode === 'edit' ? formState.playlist.description : ''
          }
          submitLabel={formState.mode === 'create' ? 'Create playlist' : 'Save changes'}
          pending={
            formState.mode === 'create'
              ? createMutation.isPending
              : updateMutation.isPending
          }
          error={formError}
          onSubmit={(input) => {
            if (formState.mode === 'create') {
              createMutation.mutate(input);
            } else {
              updateMutation.mutate({ id: formState.playlist.id, input });
            }
          }}
          onCancel={() => {
            if (!createMutation.isPending && !updateMutation.isPending) {
              setFormState(null);
              setFormError(null);
            }
          }}
        />
      ) : null}

      {addTracksOpen && detail ? (
        <AddTracksDialog
          playlistId={detail.playlist.id}
          playlistName={detail.playlist.name}
          existingTrackIds={detail.playlist.trackIds}
          onClose={() => setAddTracksOpen(false)}
        />
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        title={
          detail ? `Delete playlist “${detail.playlist.name}”?` : 'Delete playlist?'
        }
        description="This deletes the playlist only. Your tracks stay in the library."
        confirmLabel="Delete playlist"
        tone="danger"
        pending={deleteMutation.isPending}
        error={deleteError}
        onConfirm={() => {
          if (detail) deleteMutation.mutate(detail.playlist.id);
        }}
        onCancel={() => {
          if (!deleteMutation.isPending) {
            setDeleteOpen(false);
            setDeleteError(null);
          }
        }}
      />
    </>
  );
}
