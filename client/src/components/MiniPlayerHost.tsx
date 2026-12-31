import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  MINI_PLAYER_COMMAND_EVENT,
  MINI_PLAYER_STATE_EVENT,
  MINI_WINDOW_VISIBILITY_EVENT,
  getDocumentPictureInPicture,
  getTauri,
  readMiniCardPosition,
  requestToggleMiniPlayer,
  setMiniPlayerToggleHandler,
  toMiniPlayerSnapshot,
  writeMiniCardPosition,
  type DocumentPiPWindow,
  type MiniCardPosition,
  type MiniPlayerCommand,
} from '../lib/miniPlayer';
import { usePlayerStore } from '../lib/player';
import { LocalMiniPlayerPanel } from './MiniPlayerPanel';

const CARD_WIDTH_FALLBACK = 332;
const CARD_HEIGHT_FALLBACK = 228;
const VIEWPORT_MARGIN = 8;

function defaultCardPosition(): MiniCardPosition {
  if (typeof window === 'undefined') return { x: 16, y: 16 };
  return {
    x: Math.max(VIEWPORT_MARGIN, window.innerWidth - CARD_WIDTH_FALLBACK - 16),
    y: Math.max(VIEWPORT_MARGIN, window.innerHeight - CARD_HEIGHT_FALLBACK - 96),
  };
}

function clampCardPosition(
  position: MiniCardPosition,
  element: HTMLElement | null,
): MiniCardPosition {
  if (typeof window === 'undefined') return position;
  const rect = element?.getBoundingClientRect();
  const width = rect && rect.width > 0 ? rect.width : CARD_WIDTH_FALLBACK;
  const height = rect && rect.height > 0 ? rect.height : CARD_HEIGHT_FALLBACK;
  const maxX = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN);
  const maxY = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN);
  return {
    x: Math.min(Math.max(VIEWPORT_MARGIN, position.x), maxX),
    y: Math.min(Math.max(VIEWPORT_MARGIN, position.y), maxY),
  };
}

function FloatingMiniPlayer({ onClose }: { onClose: () => void }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);
  const [position, setPosition] = useState<MiniCardPosition>(
    () => readMiniCardPosition() ?? defaultCardPosition(),
  );
  const positionRef = useRef(position);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    positionRef.current = position;
  }, [position]);

  useEffect(() => {
    setPosition((current) => clampCardPosition(current, cardRef.current));
    function handleResize(): void {
      setPosition((current) => clampCardPosition(current, cardRef.current));
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  function updatePosition(next: MiniCardPosition): void {
    const clamped = clampCardPosition(next, cardRef.current);
    positionRef.current = clamped;
    setPosition(clamped);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - position.x,
      offsetY: event.clientY - position.y,
    };
    setDragging(true);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    event.preventDefault();
    updatePosition({
      x: event.clientX - drag.offsetX,
      y: event.clientY - drag.offsetY,
    });
  }

  function finishDrag(event: ReactPointerEvent<HTMLDivElement>): void {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    writeMiniCardPosition(positionRef.current);
  }

  return (
    <div
      ref={cardRef}
      data-testid="mini-player-card"
      style={{
        position: 'fixed',
        left: position.x,
        top: position.y,
        zIndex: 60,
      }}
      className="w-[332px] max-w-[calc(100vw-16px)]"
    >
      <LocalMiniPlayerPanel
        variant="floating"
        onClose={onClose}
        dragging={dragging}
        dragHandleProps={{
          onPointerDown: handlePointerDown,
          onPointerMove: handlePointerMove,
          onPointerUp: finishDrag,
          onPointerCancel: finishDrag,
        }}
      />
    </div>
  );
}

function copyStylesToPiPWindow(win: DocumentPiPWindow): void {
  const doc = win.document;
  doc.title = 'UgaasWave Mini';
  const head = doc.head;
  if (head) {
    for (const node of Array.from(
      document.querySelectorAll('link[rel="stylesheet"], style'),
    )) {
      head.appendChild(node.cloneNode(true));
    }
  }
  doc.documentElement.style.colorScheme = 'dark';
  doc.body.style.margin = '0';
  doc.body.style.background = '#070205';
  doc.body.style.overflow = 'hidden';
}

export function MiniPlayerHost() {
  const setMini = usePlayerStore((state) => state.setMini);
  const [pipWindow, setPipWindow] = useState<DocumentPiPWindow | null>(null);
  const [fallbackOpen, setFallbackOpen] = useState(false);
  const closeActiveMiniRef = useRef<() => void>(() => {});

  useEffect(() => {
    const tauri = getTauri();

    if (tauri) {
      let disposed = false;
      const unlisteners: Array<() => void> = [];
      const state = () => usePlayerStore.getState();

      const broadcastState = (): void => {
        if (disposed) return;
        const snapshot = toMiniPlayerSnapshot(state());
        void tauri.event.emit(MINI_PLAYER_STATE_EVENT, snapshot).catch(() => {});
      };

      const hideMini = (): void => {
        void tauri.core
          .invoke<boolean>('set_mini_visible', { visible: false })
          .then((visible) => {
            if (!disposed) setMini(Boolean(visible));
          })
          .catch(() => {});
      };

      const applyCommand = (command: MiniPlayerCommand): void => {
        if (!command || typeof command !== 'object') return;
        const player = state();
        switch (command.type) {
          case 'request-state':
            broadcastState();
            break;
          case 'toggle':
            player.togglePlayback();
            break;
          case 'play':
            player.play();
            break;
          case 'pause':
            player.pause();
            break;
          case 'next':
            player.next();
            break;
          case 'previous':
            player.previous();
            break;
          case 'stop':
            player.stop();
            hideMini();
            break;
          case 'seek':
            if (typeof command.time === 'number' && Number.isFinite(command.time)) {
              player.seek(command.time);
            }
            break;
          case 'set-volume':
            if (typeof command.volume === 'number' && Number.isFinite(command.volume)) {
              player.setVolume(command.volume);
            }
            break;
          case 'set-muted':
            player.setMuted(Boolean(command.muted));
            break;
          case 'cycle-mode':
            player.cyclePlaybackMode();
            break;
        }
      };

      const addListener = <T,>(
        event: string,
        handler: (payload: T) => void,
      ): void => {
        void tauri.event
          .listen<T>(event, (eventPayload) => handler(eventPayload.payload))
          .then((unlisten) => {
            if (disposed) unlisten();
            else unlisteners.push(unlisten);
          })
          .catch(() => {});
      };

      const toggleMini = async (): Promise<void> => {
        try {
          const visible = await tauri.core.invoke<boolean>('toggle_mini_window');
          if (!disposed) setMini(Boolean(visible));
        } catch {
          // Ignore IPC errors; the main window remains usable.
        }
      };

      closeActiveMiniRef.current = hideMini;
      const unregisterToggle = setMiniPlayerToggleHandler(() => {
        void toggleMini();
      });

      addListener<MiniPlayerCommand>(MINI_PLAYER_COMMAND_EVENT, applyCommand);
      addListener<boolean>(MINI_WINDOW_VISIBILITY_EVENT, (visible) => {
        if (!disposed) setMini(Boolean(visible));
      });

      void tauri.core
        .invoke<boolean>('get_mini_visible')
        .then((visible) => {
          if (!disposed) setMini(Boolean(visible));
        })
        .catch(() => {});

      const unsubscribe = usePlayerStore.subscribe(() => {
        broadcastState();
      });
      broadcastState();

      return () => {
        disposed = true;
        unregisterToggle();
        unsubscribe();
        for (const unlisten of unlisteners) unlisten();
        setMini(false);
      };
    }

    let disposed = false;
    let openingPiP = false;
    let activePiP: DocumentPiPWindow | null = null;
    let fallbackActive = false;

    const closeFallback = (): void => {
      if (!fallbackActive) return;
      fallbackActive = false;
      setFallbackOpen(false);
    };

    const closePiP = (): void => {
      const win = activePiP;
      if (!win) return;
      activePiP = null;
      setPipWindow(null);
      try {
        win.close();
      } catch {
        // Ignore a window that has already closed.
      }
    };

    const closeMini = (): void => {
      closeFallback();
      closePiP();
      if (!disposed) setMini(false);
    };

    const openFallback = (): void => {
      if (disposed) return;
      fallbackActive = true;
      setFallbackOpen(true);
      setMini(true);
    };

    const handlePipPageHide = (win: DocumentPiPWindow): void => {
      if (activePiP !== win) return;
      activePiP = null;
      if (!disposed) {
        setPipWindow(null);
        setMini(false);
      }
    };

    const openPiP = (): void => {
      if (openingPiP) return;
      const api = getDocumentPictureInPicture();
      if (!api) {
        openFallback();
        return;
      }

      let request: Promise<DocumentPiPWindow>;
      try {
        request = api.requestWindow({ width: 360, height: 260 });
      } catch {
        openFallback();
        return;
      }
      openingPiP = true;

      void request
        .then((win) => {
          openingPiP = false;
          if (disposed) {
            try {
              win.close();
            } catch {
              // Ignore cleanup failures.
            }
            return;
          }
          copyStylesToPiPWindow(win);
          activePiP = win;
          setPipWindow(win);
          setMini(true);
          win.addEventListener('pagehide', () => handlePipPageHide(win), { once: true });
        })
        .catch(() => {
          openingPiP = false;
          if (!disposed) openFallback();
        });
    };

    closeActiveMiniRef.current = closeMini;
    const unregisterToggle = setMiniPlayerToggleHandler(() => {
      if (activePiP || fallbackActive) {
        closeMini();
        return;
      }
      openPiP();
    });

    function handleKeyDown(event: KeyboardEvent): void {
      if (event.defaultPrevented || !event.shiftKey || event.key.toLowerCase() !== 'm') return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      requestToggleMiniPlayer();
    }

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      disposed = true;
      window.removeEventListener('keydown', handleKeyDown);
      unregisterToggle();
      if (activePiP) {
        const win = activePiP;
        activePiP = null;
        try {
          win.close();
        } catch {
          // Ignore cleanup failures.
        }
      }
      setMini(false);
    };
  }, [setMini]);

  if (pipWindow) {
    return createPortal(
      <div className="h-dvh w-screen overflow-hidden bg-void p-2">
        <LocalMiniPlayerPanel
          variant="pip"
          className="h-full"
          onClose={() => closeActiveMiniRef.current()}
        />
      </div>,
      pipWindow.document.body,
    );
  }

  if (fallbackOpen) {
    return <FloatingMiniPlayer onClose={() => closeActiveMiniRef.current()} />;
  }

  return null;
}
