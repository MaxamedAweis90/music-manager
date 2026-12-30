import { useEffect, useRef, useState } from 'react';
import { usePlayerStore } from '../lib/player';
import { cx } from '../lib/cx';
import { PlayIcon, PauseIcon } from './icons';

const STORAGE_KEY = 'ugaaswave:mini-trigger';

function getDefaultPosition(): { x: number; y: number } {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  return {
    x: window.innerWidth - 80,
    y: window.innerHeight - 80,
  };
}

function readPosition(): { x: number; y: number } {
  try {
    if (typeof window === 'undefined') return getDefaultPosition();
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultPosition();
    const parsed = JSON.parse(raw);
    if (parsed?.x != null && parsed?.y != null) return parsed;
  } catch {
    // Ignore localStorage errors
  }
  return getDefaultPosition();
}

function writePosition(pos: { x: number; y: number }): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // Ignore localStorage errors
  }
}

export function MiniPlayerTrigger() {
  const { isMini, track: currentTrack, isPlaying, toggleMini, setMiniPosition } = usePlayerStore();
  const [position, setPosition] = useState<{ x: number; y: number }>(readPosition);
  const [isDragging, setIsDragging] = useState(false);
  const dragStart = useRef<{ x: number; y: number; clientX: number; clientY: number } | null>(null);
  const elRef = useRef<HTMLButtonElement>(null);

  // Persist position
  useEffect(() => {
    writePosition(position);
    setMiniPosition(position);
  }, [position, setMiniPosition]);

  // Keyboard shortcut: Shift+M
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.shiftKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        toggleMini();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleMini]);

  // Hide when not in mini mode
  if (!isMini) return null;

  // Drag handlers
  const handleMouseDown = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setIsDragging(true);
    dragStart.current = {
      x: position.x,
      y: position.y,
      clientX: e.clientX,
      clientY: e.clientY,
    };
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const touch = e.touches[0];
    if (!touch) return;
    setIsDragging(true);
    dragStart.current = {
      x: position.x,
      y: position.y,
      clientX: touch.clientX,
      clientY: touch.clientY,
    };
    document.addEventListener('touchmove', handleTouchMove, { passive: false });
    document.addEventListener('touchend', handleTouchEnd);
  };

  const handleMouseMove = (e: MouseEvent) => {
    if (!dragStart.current) return;
    const dx = e.clientX - dragStart.current.clientX;
    const dy = e.clientY - dragStart.current.clientY;
    const newX = Math.max(12, Math.min(window.innerWidth - 68, dragStart.current.x + dx));
    const newY = Math.max(12, Math.min(window.innerHeight - 68, dragStart.current.y + dy));
    setPosition({ x: newX, y: newY });
  };

  const handleTouchMove = (e: TouchEvent) => {
    if (!dragStart.current) return;
    const touch = e.touches[0];
    if (!touch) return;
    e.preventDefault();
    const dx = touch.clientX - dragStart.current.clientX;
    const dy = touch.clientY - dragStart.current.clientY;
    const newX = Math.max(12, Math.min(window.innerWidth - 68, dragStart.current.x + dx));
    const newY = Math.max(12, Math.min(window.innerHeight - 68, dragStart.current.y + dy));
    setPosition({ x: newX, y: newY });
  };

  const handleMouseUp = () => {
    if (!isDragging) return;
    setIsDragging(false);
    dragStart.current = null;
    snapToEdge();
    document.removeEventListener('mousemove', handleMouseMove);
    document.removeEventListener('mouseup', handleMouseUp);
  };

  const handleTouchEnd = () => {
    if (!isDragging) return;
    setIsDragging(false);
    dragStart.current = null;
    snapToEdge();
    document.removeEventListener('touchmove', handleTouchMove);
    document.removeEventListener('touchend', handleTouchEnd);
  };

  const snapToEdge = () => {
    const margin = 12;
    const size = 56;
    const centerX = position.x + size / 2;
    const centerY = position.y + size / 2;
    const screenW = window.innerWidth;
    const screenH = window.innerHeight;

    // Determine nearest edge
    const distLeft = centerX;
    const distRight = screenW - centerX;
    const distTop = centerY;
    const distBottom = screenH - centerY;

    let newX = position.x;
    let newY = position.y;

    if (distLeft < distRight && distLeft < distTop && distLeft < distBottom) {
      // Snap left
      newX = margin;
    } else if (distRight < distLeft && distRight < distTop && distRight < distBottom) {
      // Snap right
      newX = screenW - size - margin;
    } else if (distTop < distBottom) {
      // Snap top
      newY = margin;
    } else {
      // Snap bottom
      newY = screenH - size - margin;
    }

    // Clamp X if snapped to top/bottom
    newX = Math.max(margin, Math.min(screenW - size - margin, newX));
    newY = Math.max(margin, Math.min(screenH - size - margin, newY));

    setPosition({ x: newX, y: newY });
  };

  const handleClick = () => {
    if (isDragging) return;
    toggleMini();
  };

  const coverUrl = currentTrack?.coverUrl || (currentTrack?.id ? `/api/v1/tracks/${currentTrack.id}/cover` : null);

  return (
    <button
      ref={elRef}
      type="button"
      onClick={handleClick}
      onMouseDown={handleMouseDown}
      onTouchStart={handleTouchStart}
      style={{
        position: 'fixed',
        left: position.x,
        top: position.y,
        zIndex: 9999,
        WebkitAppRegion: 'no-drag',
      } as React.CSSProperties}
      className={cx(
        'relative flex h-14 w-14 shrink-0 items-center justify-center rounded-full',
        'bg-gradient-to-br from-ember/90 via-crimson/80 to-rose/70',
        'shadow-[0_8px_32px_-8px_rgba(217,30,69,0.6),0_0_0_1px_rgba(255,255,255,0.12)_inset]',
        'transition-transform duration-200',
        'hover:scale-105 active:scale-95',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ember/70',
        isDragging && 'cursor-grabbing scale-110',
        !isDragging && 'cursor-grab',
      )}
      aria-label="Open mini player"
      aria-expanded="true"
    >
      {coverUrl ? (
        <img
          src={coverUrl}
          alt=""
          className={cx(
            'absolute inset-0 rounded-full object-cover',
            isPlaying ? 'animate-spin-slow' : '',
          )}
          style={{ animationDuration: '26s' }}
          loading="lazy"
        />
      ) : (
        <div className="flex items-center justify-center">
          {isPlaying ? <PauseIcon className="h-7 w-7 text-ink" /> : <PlayIcon className="h-7 w-7 text-ink" />}
        </div>
      )}
      <div
        className={cx(
          'absolute -bottom-1 -right-1 h-5 w-5 rounded-full border-2 border-void',
          isPlaying
            ? 'bg-success animate-pulse'
            : 'bg-muted/60',
        )}
        aria-hidden="true"
      />
    </button>
  );
}