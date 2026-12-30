import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { categoryKeys, type CategoryDTO } from '../../api/categories';
import { trackKeys, tracksApi } from '../../api/tracks';
import { cx } from '../../lib/cx';
import { getErrorMessage, isUnauthenticatedError } from '../../lib/errors';
import { CheckIcon } from '../icons';
import { useToasts } from '../ToastProvider';
import { Alert, Button } from '../ui';

export function CategoryPicker({
  trackId,
  trackTitle,
  categories,
  initialCategoryIds,
  onClose,
}: {
  trackId: string;
  trackTitle: string;
  categories: CategoryDTO[];
  initialCategoryIds: string[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [selected, setSelected] = useState<string[]>(initialCategoryIds);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (categoryIds: string[]) =>
      tracksApi.update(trackId, { categoryIds }),
    onSuccess() {
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      void queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      pushToast({
        tone: 'success',
        title: 'Categories updated',
        message: `Saved categories for “${trackTitle}”.`,
      });
      onClose();
    },
    onError(err) {
      const message = getErrorMessage(err);
      setError(message);
      if (!isUnauthenticatedError(err)) {
        pushToast({ tone: 'error', title: 'Update failed', message });
      }
    },
  });

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && !mutation.isPending) {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mutation.isPending, onClose]);

  function toggle(id: string): void {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  function handleSubmit(): void {
    setError(null);
    mutation.mutate(selected);
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Categories for ${trackTitle}`}
        className="uw-glass relative w-full max-w-md overflow-hidden rounded-[1.75rem] bg-[linear-gradient(145deg,rgba(42,10,22,0.97),rgba(12,3,7,0.98))] p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.98)]"
      >
        <h2 className="font-display text-xl font-semibold tracking-[-0.025em] text-ink">
          Categories for “{trackTitle}”
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Choose one or more categories for this track.
        </p>

        {categories.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed border-white/15 bg-white/[0.025] p-4 text-sm text-muted">
            No categories yet. Create one from the Library category manager first.
          </p>
        ) : (
          <fieldset className="mt-5 space-y-2">
            <legend className="sr-only">Available categories</legend>
            {categories.map((category) => {
              const checked = selected.includes(category.id);
              return (
                <label
                  key={category.id}
                  className={cx(
                    'flex cursor-pointer items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-sm transition-colors',
                    checked
                      ? 'border-ember/40 bg-ember/10 text-ink'
                      : 'border-white/10 bg-white/[0.03] text-muted hover:border-white/20 hover:text-rose-soft',
                  )}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggle(category.id)}
                    className="h-4 w-4 shrink-0"
                  />
                  <span
                    aria-hidden="true"
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: category.color ?? '#ff5c82' }}
                  />
                  <span className="min-w-0 flex-1 truncate font-medium">{category.name}</span>
                  {checked ? <CheckIcon className="h-4 w-4 shrink-0 text-ember" /> : null}
                </label>
              );
            })}
          </fieldset>
        )}

        {error ? (
          <Alert tone="error" className="mt-4">
            {error}
          </Alert>
        ) : null}

        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            pending={mutation.isPending}
            disabled={categories.length === 0}
          >
            Save categories
          </Button>
        </div>
      </div>
    </div>
  );
}
