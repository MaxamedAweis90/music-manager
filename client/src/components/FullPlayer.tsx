import { useEffect, useRef, useState } from 'react';
import { cx } from '../lib/cx';
import { formatDuration } from '../lib/format';
import {
  next,
  previous,
  playTrack,
  stopTrack,
  togglePlayback,
  usePlayerState,
  type PlayerTrack,
} from '../lib/player';
import { TrackDisc } from './TrackDisc';
import { SeekBar } from './SeekBar';
import {
  CloseIcon,
  DiscIcon,
  GridIcon,
  ListIcon,
  LyricsIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  StopIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
} from './icons';

type PanelTab = 'lyrics' | 'queue';
type QueueView = 'list' | 'grid';

const iconControlClass =
  'inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-rose-soft transition-colors hover:border-ember/40 hover:bg-white/[0.1] hover:text-ink disabled:cursor-not-allowed disabled:opacity-35';

function playbackOptionClass(active: boolean): string {
  return cx(
    'inline-flex h-9 items-center justify-center gap-1.5 rounded-full border px-3 text-[0.7rem] font-semibold transition-colors',
    active
      ? 'border-rose/45 bg-rose/12 text-rose-soft shadow-[0_0_20px_-12px_rgba(255,92,130,0.55)]'
      : 'border-white/10 bg-white/[0.035] text-muted hover:border-white/20 hover:text-rose-soft',
  );
}

function LyricsPanel({ lyrics }: { lyrics?: string }) {
  if (!lyrics?.trim()) {
    return (
      <div className="flex min-h-[14rem] h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <LyricsIcon className="h-6 w-6 text-muted/50" />
        <p className="text-sm font-medium text-rose-soft/85">No lyrics for this track.</p>
        <p className="text-xs text-muted">Lyrics appear here when available.</p>
      </div>
    );
  }

  return (
    <p className="whitespace-pre-line px-2 py-2 text-[0.95rem] leading-7 text-rose-soft/90">
      {lyrics}
    </p>
  );
}

function QueuePanel({
  current,
  queue,
  view,
  onSelect,
}: {
  current: PlayerTrack;
  queue: PlayerTrack[];
  view: QueueView;
  onSelect: (track: PlayerTrack) => void;
}) {
  if (view === 'grid') {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {queue.map((item) => {
          const isCurrent = item.id === current.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item)}
              aria-current={isCurrent ? 'true' : undefined}
              className={cx(
                'flex min-w-0 flex-col gap-2 rounded-2xl border p-2.5 text-left transition-colors',
                isCurrent
                  ? 'border-rose/45 bg-white/[0.07]'
                  : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.05]',
              )}
            >
              <TrackDisc track={item} className="w-full" />
              <span className="min-w-0">
                <span
                  className={cx(
                    'block truncate text-xs font-semibold',
                    isCurrent ? 'text-ink' : 'text-rose-soft/90',
                  )}
                >
                  {item.title}
                </span>
                <span className="block truncate text-[0.68rem] text-muted">{item.artist}</span>
              </span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-1">
      {queue.map((item, index) => {
        const isCurrent = item.id === current.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item)}
            aria-current={isCurrent ? 'true' : undefined}
            className={cx(
              'flex w-full items-center gap-3 rounded-2xl border px-2.5 py-2.5 text-left transition-colors',
              isCurrent
                ? 'border-white/10 bg-white/[0.07]'
                : 'border-transparent hover:bg-white/[0.05]',
            )}
          >
            <span
              aria-hidden="true"
              className={cx(
                'w-5 shrink-0 text-center text-xs tabular-nums',
                isCurrent ? 'font-semibold text-ember' : 'text-muted/70',
              )}
            >
              {isCurrent ? '•' : index + 1}
            </span>
            <TrackDisc track={item} className="h-10 w-10" />
            <span className="min-w-0 flex-1">
              <span
                className={cx(
                  'block truncate text-sm font-semibold',
                  isCurrent ? 'text-ink' : 'text-rose-soft/90',
                )}
              >
                {item.title}
              </span>
              <span className="block truncate text-xs text-muted">{item.artist}</span>
            </span>
            {isCurrent ? (
              <span className="shrink-0 text-[0.68rem] font-semibold text-ember">Playing</span>
            ) : item.durationSec !== undefined ? (
              <span className="shrink-0 text-xs tabular-nums text-muted">
                {formatDuration(item.durationSec)}
              </span>
            ) : null}
          </button>
        );
      })}
      {queue.length <= 1 ? (
        <p className="px-3 pt-3 text-center text-xs text-muted">No other tracks queued yet.</p>
      ) : null}
    </div>
  );
}

export function FullPlayer({ onClose }: { onClose: () => void }) {
  const {
    track,
    queue,
    queueKind,
    isPlaying,
    currentTime,
    duration,
    buffered,
    repeat,
    shuffle,
    volume,
    muted,
    seek,
    setVolume,
    setMuted,
    toggleRepeatOne,
    togglePlaylistLoop,
    toggleShuffle,
  } = usePlayerState();
  const [panel, setPanel] = useState<PanelTab>('queue');
  const [queueView, setQueueView] = useState<QueueView>('list');
  const [discOnly, setDiscOnly] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;

      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (!dialog.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!track) return null;

  const canSkip = queue.length > 1;
  const isPlaylistQueue = queueKind === 'playlist';
  const volumePercent = Math.round((muted ? 0 : volume) * 100);

  function handleSelect(item: PlayerTrack): void {
    if (item.id === track?.id) return;
    playTrack(item, { queue, queueKind });
  }

  function handleVolumeChange(nextVolume: number): void {
    setVolume(nextVolume);
    if (muted && nextVolume > 0) setMuted(false);
  }

  function handleMuteToggle(): void {
    if (muted || volume === 0) {
      if (volume === 0) setVolume(0.8);
      setMuted(false);
    } else {
      setMuted(true);
    }
  }

  function handleStop(): void {
    stopTrack();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#070205]/85 p-0 backdrop-blur-md sm:p-5 lg:p-7">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Now playing"
        className="uw-rise relative flex h-full w-full flex-col overflow-hidden bg-[radial-gradient(120%_80%_at_15%_0%,rgba(217,30,69,0.13),transparent_55%),linear-gradient(160deg,rgba(24,6,13,0.99),rgba(8,2,5,0.99))] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95)] sm:h-[min(92dvh,840px)] sm:max-w-[1120px] sm:rounded-[2rem] sm:border sm:border-white/10"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-5 py-4 sm:px-7">
          <p
            className={cx(
              'text-[0.62rem] font-semibold tracking-[0.16em] text-muted/70 uppercase sm:text-[0.68rem] sm:tracking-[0.18em]',
              discOnly && 'sr-only',
            )}
          >
            Now playing
          </p>
          <div className="flex shrink-0 items-center gap-2">
            {discOnly ? (
              <button
                type="button"
                onClick={() => setDiscOnly(false)}
                aria-label="Show controls"
                title="Show controls"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-3 text-xs font-semibold text-rose-soft transition-colors hover:border-ember/40 hover:bg-white/[0.1] hover:text-ink sm:px-3.5"
              >
                <DiscIcon className="h-[17px] w-[17px]" />
                <span>Show controls</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDiscOnly(true)}
                aria-label="Disc only"
                title="Disc only"
                className="inline-flex h-10 items-center gap-2 rounded-full border border-white/12 bg-white/[0.05] px-3 text-xs font-semibold text-rose-soft transition-colors hover:border-ember/40 hover:bg-white/[0.1] hover:text-ink sm:px-3.5"
              >
                <DiscIcon className="h-[17px] w-[17px]" />
                <span>Disc only</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close player"
              title="Close player"
              autoFocus
              className={iconControlClass}
            >
              <CloseIcon className="h-[18px] w-[18px]" />
            </button>
          </div>
        </header>

        {discOnly ? (
          <div className="flex min-h-0 flex-1 items-center justify-center px-6 pb-10">
            <TrackDisc
              track={track}
              spinning={isPlaying}
              className="w-[min(74vw,52dvh,440px)]"
            />
          </div>
        ) : (
          <div className="uw-scroll min-h-0 flex-1 overflow-y-auto px-5 pb-8 sm:px-7 lg:grid lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-8 lg:overflow-hidden lg:px-8 lg:pb-8">
            <section className="uw-scroll flex flex-col items-center justify-center gap-5 py-5 lg:min-h-0 lg:overflow-y-auto lg:py-6">
              <TrackDisc
                track={track}
                spinning={isPlaying}
                className="w-44 sm:w-56 lg:w-60 xl:w-64"
              />

              <div className="w-full max-w-md text-center">
                {track.album ? (
                  <p className="mb-1.5 text-[0.68rem] font-semibold tracking-[0.14em] text-muted/70 uppercase">
                    {track.album}
                  </p>
                ) : null}
                <h2 className="font-display text-2xl font-semibold tracking-[-0.035em] text-ink sm:text-[1.8rem]">
                  {track.title}
                </h2>
                <p className="mt-1 text-sm text-muted">{track.artist}</p>
              </div>

              <div className="w-full max-w-md">
                <SeekBar
                  currentTime={currentTime}
                  duration={duration > 0 ? duration : track.durationSec ?? 0}
                  buffered={buffered}
                  onSeek={seek}
                  className="mt-1"
                />
                <div className="mt-1 flex items-center justify-between text-[0.68rem] tabular-nums text-muted">
                  <span>{formatDuration(Math.min(currentTime, duration > 0 ? duration : track.durationSec ?? 0))}</span>
                  <span>{formatDuration(duration > 0 ? duration : track.durationSec ?? 0)}</span>
                </div>

                <div className="mt-5 flex items-center justify-center gap-3 sm:gap-4">
                  <button
                    type="button"
                    onClick={previous}
                    disabled={!canSkip}
                    aria-label="Previous track"
                    title="Previous track"
                    className={iconControlClass}
                  >
                    <PrevIcon className="h-[18px] w-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={togglePlayback}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    title={isPlaying ? 'Pause' : 'Play'}
                    className="uw-cta inline-flex h-14 w-14 items-center justify-center rounded-full border border-white/15 text-white transition-[filter] hover:brightness-110"
                  >
                    {isPlaying ? (
                      <PauseIcon className="h-5 w-5" />
                    ) : (
                      <PlayIcon className="h-5 w-5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => next()}
                    disabled={!canSkip}
                    aria-label="Next track"
                    title="Next track"
                    className={iconControlClass}
                  >
                    <NextIcon className="h-[18px] w-[18px]" />
                  </button>
                  <button
                    type="button"
                    onClick={handleStop}
                    aria-label="Stop playback"
                    title="Stop"
                    className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-danger/30 bg-danger/10 text-[#ffb4ad] transition-colors hover:border-danger/50 hover:bg-danger/20"
                  >
                    <StopIcon className="h-4 w-4" />
                  </button>
                </div>

                <div className="mt-5 rounded-[1.35rem] border border-white/10 bg-white/[0.025] p-3 sm:p-3.5">
                  <div
                    role="group"
                    aria-label="Playback options"
                    className="flex flex-wrap items-center justify-center gap-2"
                  >
                    <button
                      type="button"
                      onClick={toggleRepeatOne}
                      aria-pressed={repeat === 'one'}
                      title="Only play this track — restarts when it ends"
                      className={playbackOptionClass(repeat === 'one')}
                    >
                      <RepeatOneIcon className="h-4 w-4" />
                      <span>Repeat one</span>
                    </button>
                    {isPlaylistQueue ? (
                      <>
                        <button
                          type="button"
                          onClick={togglePlaylistLoop}
                          aria-pressed={repeat === 'all'}
                          title="Play this playlist in a loop"
                          className={playbackOptionClass(repeat === 'all')}
                        >
                          <RepeatIcon className="h-4 w-4" />
                          <span>Loop playlist</span>
                        </button>
                        <button
                          type="button"
                          onClick={toggleShuffle}
                          aria-pressed={shuffle}
                          title="Play playlist tracks in random order"
                          className={playbackOptionClass(shuffle)}
                        >
                          <ShuffleIcon className="h-4 w-4" />
                          <span>Random play</span>
                        </button>
                      </>
                    ) : null}
                  </div>

                  <div
                    role="group"
                    aria-label="Volume"
                    className="mt-3 flex items-center gap-2.5 border-t border-white/[0.07] pt-3"
                  >
                    <button
                      type="button"
                      onClick={handleMuteToggle}
                      aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
                      title={muted || volume === 0 ? 'Unmute' : 'Mute'}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.035] text-rose-soft transition-colors hover:border-ember/40 hover:bg-white/[0.08] hover:text-ink"
                    >
                      {muted || volume === 0 ? (
                        <VolumeMuteIcon className="h-4 w-4" />
                      ) : (
                        <VolumeHighIcon className="h-4 w-4" />
                      )}
                    </button>
                    <div className="relative flex h-5 min-w-0 flex-1 items-center">
                      <div
                        aria-hidden="true"
                        className="absolute h-1.5 w-full overflow-hidden rounded-full bg-white/10"
                      >
                        <div
                          className="h-full bg-gradient-to-r from-ember to-rose"
                          style={{ width: `${volumePercent}%` }}
                        />
                      </div>
                      <input
                        type="range"
                        aria-label="Volume"
                        aria-valuetext={`${volumePercent}%`}
                        min={0}
                        max={1}
                        step={0.01}
                        value={muted ? 0 : volume}
                        onChange={(event) => handleVolumeChange(Number(event.target.value))}
                        className="uw-range absolute inset-0 h-5 w-full cursor-pointer"
                      />
                    </div>
                    <span
                      aria-hidden="true"
                      className="w-9 shrink-0 text-right text-[0.68rem] tabular-nums text-muted"
                    >
                      {volumePercent}%
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="flex min-h-[19rem] flex-col overflow-hidden rounded-[1.5rem] border border-white/10 bg-white/[0.025] lg:min-h-0">
              <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
                <div
                  role="group"
                  aria-label="Player panel"
                  className="flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] p-1"
                >
                  <button
                    type="button"
                    onClick={() => setPanel('lyrics')}
                    aria-pressed={panel === 'lyrics'}
                    className={cx(
                      'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors',
                      panel === 'lyrics'
                        ? 'bg-white/[0.1] text-ink'
                        : 'text-muted hover:text-rose-soft',
                    )}
                  >
                    <LyricsIcon className="h-4 w-4" />
                    Lyrics
                  </button>
                  <button
                    type="button"
                    onClick={() => setPanel('queue')}
                    aria-pressed={panel === 'queue'}
                    className={cx(
                      'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors',
                      panel === 'queue'
                        ? 'bg-white/[0.1] text-ink'
                        : 'text-muted hover:text-rose-soft',
                    )}
                  >
                    <QueueIcon className="h-4 w-4" />
                    Queue
                    <span className="text-[0.65rem] text-muted">{queue.length}</span>
                  </button>
                </div>

                {panel === 'queue' ? (
                  <div
                    role="group"
                    aria-label="Queue view"
                    className="flex items-center gap-1"
                  >
                    <button
                      type="button"
                      onClick={() => setQueueView('list')}
                      aria-label="List view"
                      title="List view"
                      aria-pressed={queueView === 'list'}
                      className={cx(
                        'inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors',
                        queueView === 'list'
                          ? 'bg-white/[0.1] text-ink'
                          : 'text-muted hover:bg-white/[0.05] hover:text-rose-soft',
                      )}
                    >
                      <ListIcon className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setQueueView('grid')}
                      aria-label="Grid view"
                      title="Grid view"
                      aria-pressed={queueView === 'grid'}
                      className={cx(
                        'inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors',
                        queueView === 'grid'
                          ? 'bg-white/[0.1] text-ink'
                          : 'text-muted hover:bg-white/[0.05] hover:text-rose-soft',
                      )}
                    >
                      <GridIcon className="h-4 w-4" />
                    </button>
                  </div>
                ) : null}
              </div>

              <div className="uw-scroll min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
                {panel === 'lyrics' ? (
                  <LyricsPanel lyrics={track.lyrics} />
                ) : (
                  <QueuePanel
                    current={track}
                    queue={queue}
                    view={queueView}
                    onSelect={handleSelect}
                  />
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
