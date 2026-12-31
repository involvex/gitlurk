import { useEffect, useState } from 'react';
import { useAppStore } from '../stores';
import { dispatcher } from '../dispatcher';
import { normalizeLabelNames } from '../lib/issue-labels';

export function CreateIssueDialog() {
  const show = useAppStore((s) => s.showCreateIssueDialog);
  const loading = useAppStore((s) => s.loading);
  const username = useAppStore((s) => s.username);

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [availableLabels, setAvailableLabels] = useState<
    Array<{ name: string; color: string; description: string }>
  >([]);

  const [prevShow, setPrevShow] = useState(show);
  if (show !== prevShow) {
    setPrevShow(show);
    if (show) {
      setTitle('');
      setBody('');
      setSelectedLabels([]);
    }
  }

  useEffect(() => {
    if (!show) return;
    let cancelled = false;
    void dispatcher.listRepoLabels().then((labels) => {
      if (!cancelled) setAvailableLabels(labels);
    });
    return () => {
      cancelled = true;
    };
  }, [show]);

  const toggleLabel = (name: string) => {
    setSelectedLabels((prev) =>
      prev.includes(name) ? prev.filter((l) => l !== name) : [...prev, name],
    );
  };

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

        {availableLabels.length > 0 ? (
          <div className="mt-3">
            <p className="text-xs text-muted">Labels</p>
            <div className="mt-1 flex max-h-28 flex-wrap gap-1.5 overflow-auto">
              {availableLabels.map((label) => {
                const selected = selectedLabels.includes(label.name);
                return (
                  <button
                    key={label.name}
                    type="button"
                    title={label.description || label.name}
                    onClick={() => toggleLabel(label.name)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] ${
                      selected ? 'border-primary' : 'border-border'
                    }`}
                    style={{
                      backgroundColor: selected
                        ? `#${label.color}44`
                        : 'transparent',
                      color: `#${label.color}`,
                    }}
                  >
                    {label.name}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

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
                labels: normalizeLabelNames(selectedLabels),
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
