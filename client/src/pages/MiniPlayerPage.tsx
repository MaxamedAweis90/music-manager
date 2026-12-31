import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  EMPTY_MINI_PLAYER_SNAPSHOT,
  MINI_PLAYER_COMMAND_EVENT,
  MINI_PLAYER_STATE_EVENT,
  getTauri,
  type MiniPlayerCommand,
  type MiniPlayerSnapshot,
} from '../lib/miniPlayer';
import {
  LocalMiniPlayerPanel,
  MiniPlayerPanel,
  type MiniPlayerActions,
} from '../components/MiniPlayerPanel';

function RemoteMiniPlayerPage() {
  const [snapshot, setSnapshot] = useState<MiniPlayerSnapshot>(EMPTY_MINI_PLAYER_SNAPSHOT);

  useEffect(() => {
    const tauri = getTauri();
    if (!tauri) return;
    let disposed = false;
    const unlisteners: Array<() => void> = [];

    void tauri.event
      .listen<MiniPlayerSnapshot>(MINI_PLAYER_STATE_EVENT, (event) => {
        if (disposed) return;
        const payload = event.payload;
        if (payload && typeof payload === 'object') {
          setSnapshot(payload);
        }
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else unlisteners.push(unlisten);
      })
      .catch(() => {});

    void tauri.event
      .emit(MINI_PLAYER_COMMAND_EVENT, { type: 'request-state' } satisfies MiniPlayerCommand)
      .catch(() => {});

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) unlisten();
    };
  }, []);

  const send = useCallback((command: MiniPlayerCommand) => {
    const tauri = getTauri();
    if (!tauri) return;
    void tauri.event.emit(MINI_PLAYER_COMMAND_EVENT, command).catch(() => {});
  }, []);

  const close = useCallback(() => {
    const tauri = getTauri();
    if (!tauri) return;
    void tauri.core
      .invoke<boolean>('set_mini_visible', { visible: false })
      .catch(() => {});
  }, []);

  const actions: MiniPlayerActions = {
    onTogglePlayback: () => send({ type: 'toggle' }),
    onPrevious: () => send({ type: 'previous' }),
    onNext: () => send({ type: 'next' }),
    onSeek: (time) => send({ type: 'seek', time }),
    onStop: () => send({ type: 'stop' }),
    onSetVolume: (volume) => {
      send({ type: 'set-volume', volume });
      if (snapshot.muted && volume > 0) send({ type: 'set-muted', muted: false });
    },
    onMuteToggle: () => {
      if (snapshot.muted || snapshot.volume === 0) {
        if (snapshot.volume === 0) send({ type: 'set-volume', volume: 0.8 });
        send({ type: 'set-muted', muted: false });
      } else {
        send({ type: 'set-muted', muted: true });
      }
    },
    onCycleMode: () => send({ type: 'cycle-mode' }),
    onClose: close,
  };

  return (
    <div className="h-dvh w-screen overflow-hidden bg-void p-2">
      <MiniPlayerPanel
        snapshot={snapshot}
        actions={actions}
        variant="window"
        className="h-full"
      />
    </div>
  );
}

function LocalMiniPlayerPage() {
  const navigate = useNavigate();
  return (
    <div className="flex min-h-dvh items-center justify-center bg-void p-4">
      <div className="w-full max-w-[360px]">
        <LocalMiniPlayerPanel variant="floating" onClose={() => navigate('/library')} />
      </div>
    </div>
  );
}

export default function MiniPlayerPage() {
  return getTauri() ? <RemoteMiniPlayerPage /> : <LocalMiniPlayerPage />;
}
