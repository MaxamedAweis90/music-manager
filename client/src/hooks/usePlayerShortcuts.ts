import { useEffect } from 'react';
import { usePlayerStore } from '../lib/player';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    target.tagName === 'INPUT' ||
    target.tagName === 'TEXTAREA' ||
    target.tagName === 'SELECT'
  );
}

export function usePlayerShortcuts(): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.shiftKey) return;
      if (isTypingTarget(event.target)) return;

      const state = usePlayerStore.getState();

      switch (event.key) {
        case ' ':
        case 'Spacebar':
          if (event.repeat) return;
          event.preventDefault();
          if (!state.track) return;
          if (state.isPlaying) state.pause();
          else state.play();
          break;
        case 'ArrowLeft':
          event.preventDefault();
          state.seek(state.currentTime - 5);
          break;
        case 'ArrowRight':
          event.preventDefault();
          state.seek(state.currentTime + 5);
          break;
        case 'm':
        case 'M':
          if (event.repeat) return;
          event.preventDefault();
          state.toggleMute();
          break;
        case 'n':
        case 'N':
          if (event.repeat) return;
          state.next();
          break;
        case 'p':
        case 'P':
          if (event.repeat) return;
          state.previous();
          break;
        default:
          return;
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);
}
