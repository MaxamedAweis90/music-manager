import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CreatePlaylistInput } from '../../api/playlists';
import { Alert, Button, FormField, inputClass } from '../ui';

export function PlaylistFormDialog({
  title,
  description,
  initialName = '',
  initialDescription = '',
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  title: string;
  description: string;
  initialName?: string;
  initialDescription?: string;
  submitLabel: string;
  pending: boolean;
  error: string | null;
  onSubmit: (input: CreatePlaylistInput) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [detail, setDetail] = useState(initialDescription);
  const [localError, setLocalError] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    nameRef.current?.focus();
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !pending) {
        event.preventDefault();
        onCancel();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pending, onCancel]);

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setLocalError('Enter a playlist name.');
      return;
    }
    setLocalError(null);
    onSubmit({
      name: trimmed,
      description: detail.trim(),
    });
  }

  const shownError = localError ?? error;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="uw-glass relative w-full max-w-md overflow-hidden rounded-[1.75rem] bg-[linear-gradient(145deg,rgba(42,10,22,0.97),rgba(12,3,7,0.98))] p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.98)]"
      >
        <h2 className="font-display text-xl font-semibold tracking-[-0.025em] text-ink">
          {title}
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{description}</p>
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <FormField id="playlist-name" label="Name">
            <input
              ref={nameRef}
              id="playlist-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. Late Night Drive"
              maxLength={160}
              className={inputClass}
            />
          </FormField>
          <FormField id="playlist-description" label="Description (optional)">
            <textarea
              id="playlist-description"
              value={detail}
              onChange={(event) => setDetail(event.target.value)}
              placeholder="What is this playlist for?"
              maxLength={1000}
              rows={3}
              className={`${inputClass} resize-y`}
            />
          </FormField>
          {shownError ? <Alert tone="error">{shownError}</Alert> : null}
          <div className="flex flex-wrap justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={onCancel} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" pending={pending}>
              {submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
