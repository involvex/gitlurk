import { useEffect, useState } from 'react';
import { useAppStore } from '../stores';
import { dispatcher } from '../dispatcher';

export function CreateIssueDialog() {
  const show = useAppStore((s) => s.showCreateIssueDialog);
  const loading = useAppStore((s) => s.loading);
  const username = useAppStore((s) => s.username);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');

  useEffect(() => {
    if (!show) return;
    setTitle('');
    setBody('');
  }, [show]);

  if (!show) return null;

  const canSubmit = Boolean(username) && title.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-lg border border-border bg-surface-elevated p-6 shadow-lg">
        <h2 className="text-lg font-semibold">Create issue</h2>
        <p className="mt-1 text-xs text-muted">
          Opens a GitHub issue on the active repository.
        </p>

        {!username ? (
          <p className="mt-4 rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger">
            Sign in to GitHub before creating an issue.
          </p>
        ) : null}

        <label className="mt-4 block text-xs text-muted">
          Title
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
            placeholder="Short summary"
            autoFocus
          />
        </label>

        <label className="mt-3 block text-xs text-muted">
          Body (optional)
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={6}
            className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
            placeholder="Details, reproduction steps, context…"
          />
        </label>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            onClick={() =>
              useAppStore.getState().setShowCreateIssueDialog(false)
            }
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-surface"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit || loading}
            onClick={() =>
              void dispatcher.createIssue({
                title: title.trim(),
                body: body.trim() || undefined,
              })
            }
            className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-50"
          >
            {loading ? 'Creating…' : 'Create issue'}
          </button>
        </div>
      </div>
    </div>
  );
}
