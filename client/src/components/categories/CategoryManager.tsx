import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { categoriesApi, categoryKeys, type CategoryDTO } from '../../api/categories';
import { trackKeys } from '../../api/tracks';
import { cx } from '../../lib/cx';
import { getErrorMessage, isUnauthenticatedError } from '../../lib/errors';
import { ConfirmDialog } from '../ConfirmDialog';
import { TrashIcon } from '../icons';
import { useToasts } from '../ToastProvider';
import { Alert, Button, inputClass } from '../ui';

const COLOR_PALETTE = [
  '#ff5c82',
  '#ffb56e',
  '#8ef0c8',
  '#7db7ff',
  '#c79bff',
  '#ff7b6e',
] as const;

export function CategoryManager({
  categories,
  onClose,
}: {
  categories: CategoryDTO[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState<string>(COLOR_PALETTE[0]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CategoryDTO | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  function invalidate() {
    void queryClient.invalidateQueries({ queryKey: categoryKeys.all });
    void queryClient.invalidateQueries({ queryKey: trackKeys.all });
  }

  const createMutation = useMutation({
    mutationFn: (input: { name: string; color: string }) => categoriesApi.create(input),
    onSuccess(category) {
      setNewName('');
      setCreateError(null);
      invalidate();
      pushToast({
        tone: 'success',
        title: 'Category created',
        message: `“${category.category.name}” is ready to use.`,
      });
    },
    onError(error) {
      const message = getErrorMessage(error);
      setCreateError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({ tone: 'error', title: 'Could not create category', message });
      }
    },
  });

  const updateMutation = useMutation({
    mutationFn: (input: { id: string; name: string }) =>
      categoriesApi.update(input.id, { name: input.name }),
    onSuccess(category) {
      setEditingId(null);
      setEditError(null);
      invalidate();
      pushToast({
        tone: 'success',
        title: 'Category renamed',
        message: `Now called “${category.category.name}”.`,
      });
    },
    onError(error) {
      const message = getErrorMessage(error);
      setEditError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({ tone: 'error', title: 'Rename failed', message });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => categoriesApi.remove(id),
    onSuccess(_result, id) {
      const name = deleteTarget?.name ?? 'Category';
      setDeleteTarget(null);
      setDeleteError(null);
      if (editingId === id) setEditingId(null);
      invalidate();
      pushToast({
        tone: 'success',
        title: 'Category deleted',
        message: `Removed “${name}” from every track.`,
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

  function handleCreate(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const name = newName.trim();
    if (!name) {
      setCreateError('Enter a category name.');
      return;
    }
    setCreateError(null);
    createMutation.mutate({ name, color: newColor });
  }

  function startRename(category: CategoryDTO): void {
    setEditingId(category.id);
    setEditName(category.name);
    setEditError(null);
  }

  function handleRename(event: FormEvent<HTMLFormElement>, id: string): void {
    event.preventDefault();
    const name = editName.trim();
    if (!name) {
      setEditError('Enter a category name.');
      return;
    }
    setEditError(null);
    updateMutation.mutate({ id, name });
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Manage categories"
          className="uw-glass relative max-h-[min(42rem,90dvh)] w-full max-w-lg overflow-y-auto rounded-[1.75rem] bg-[linear-gradient(145deg,rgba(42,10,22,0.97),rgba(12,3,7,0.98))] p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.98)] uw-scroll"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.025em] text-ink">
                Manage categories
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                Create, rename, or delete library categories.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close category manager"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-rose-soft transition-colors hover:border-ember/40 hover:text-ink"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleCreate} className="mt-5 space-y-3">
            <label htmlFor="new-category-name" className="text-sm font-semibold text-rose-soft/95">
              New category
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="new-category-name"
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="e.g. Focus, Workout, Night"
                maxLength={80}
                className={cx(inputClass, 'min-h-11 py-2.5')}
              />
              <Button type="submit" size="sm" pending={createMutation.isPending} className="min-h-11 shrink-0">
                Add category
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted">Color</span>
              {COLOR_PALETTE.map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setNewColor(color)}
                  aria-label={`Category color ${color}`}
                  aria-pressed={newColor === color}
                  className={cx(
                    'h-7 w-7 rounded-full border-2 transition-transform hover:scale-110',
                    newColor === color ? 'border-ink' : 'border-transparent',
                  )}
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
            {createError ? (
              <Alert tone="error" className="text-xs">
                {createError}
              </Alert>
            ) : null}
          </form>

          <div className="mt-6 border-t border-white/[0.08] pt-5">
            <h3 className="text-sm font-semibold text-rose-soft/95">Your categories</h3>
            {categories.length === 0 ? (
              <p className="mt-3 rounded-2xl border border-dashed border-white/15 bg-white/[0.025] p-4 text-sm text-muted">
                No categories yet. Add one above to start organizing tracks.
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {categories.map((category) => {
                  const editing = editingId === category.id;
                  return (
                    <li
                      key={category.id}
                      className="rounded-2xl border border-white/10 bg-white/[0.03] p-3"
                    >
                      {editing ? (
                        <form
                          onSubmit={(event) => handleRename(event, category.id)}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <label htmlFor={`rename-${category.id}`} className="sr-only">
                            Rename {category.name}
                          </label>
                          <input
                            id={`rename-${category.id}`}
                            value={editName}
                            onChange={(event) => setEditName(event.target.value)}
                            maxLength={80}
                            className={cx(inputClass, 'min-h-10 flex-1 py-2 text-sm')}
                          />
                          <Button
                            type="submit"
                            size="sm"
                            pending={updateMutation.isPending}
                          >
                            Save name
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setEditingId(null);
                              setEditError(null);
                            }}
                            disabled={updateMutation.isPending}
                          >
                            Cancel
                          </Button>
                        </form>
                      ) : (
                        <div className="flex items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: category.color ?? '#ff5c82' }}
                          />
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                            {category.name}
                          </span>
                          <button
                            type="button"
                            onClick={() => startRename(category)}
                            aria-label={`Rename ${category.name}`}
                            className="inline-flex min-h-8 items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs font-semibold text-rose-soft transition-colors hover:border-ember/35 hover:text-ink"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setDeleteError(null);
                              setDeleteTarget(category);
                            }}
                            aria-label={`Delete ${category.name}`}
                            className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-danger/25 bg-danger/5 px-3 py-1 text-xs font-semibold text-[#ffb4ad] transition-colors hover:border-danger/45 hover:bg-danger/15"
                          >
                            <TrashIcon className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      )}
                      {editing && editError ? (
                        <p role="alert" className="mt-2 text-xs text-danger">
                          {editError}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={deleteTarget ? `Delete “${deleteTarget.name}”?` : 'Delete category?'}
        description="This removes the category from every track. Tracks themselves are not deleted."
        confirmLabel="Delete category"
        tone="danger"
        pending={deleteMutation.isPending}
        error={deleteError}
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
        onCancel={() => {
          if (!deleteMutation.isPending) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      />
    </>
  );
}
