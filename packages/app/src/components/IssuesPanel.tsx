import { useState } from 'react';
import { useAppStore } from '../stores';
import { dispatcher } from '../dispatcher';
import { normalizeLabelNames, sameLabelSet } from '../lib/issue-labels';

export function IssuesPanel() {
  const issues = useAppStore((s) => s.issues);
  const issueListState = useAppStore((s) => s.issueListState);
  const activeRepoPath = useAppStore((s) => s.activeRepoPath);
  const loading = useAppStore((s) => s.loading);
  const [editingNumber, setEditingNumber] = useState<number | null>(null);
  const [draftLabels, setDraftLabels] = useState<string[]>([]);
  const [availableLabels, setAvailableLabels] = useState<
    Array<{ name: string; color: string; description: string }>
  >([]);

  if (!activeRepoPath) return null;

  const startEditLabels = (issueNumber: number, current: string[]) => {
    setEditingNumber(issueNumber);
    setDraftLabels(current);
    void dispatcher.listRepoLabels().then(setAvailableLabels);
  };

  const toggleDraftLabel = (name: string) => {
    setDraftLabels((prev) =>
      prev.includes(name) ? prev.filter((l) => l !== name) : [...prev, name],
    );
  };

  return (
    <section className="border-t border-border p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Issues</h3>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              useAppStore.getState().setShowCreateIssueDialog(true)
            }
            className="text-xs text-primary hover:underline"
          >
            New issue
          </button>
          <button
            type="button"
            onClick={() => void dispatcher.refreshIssues()}
            className="text-xs text-primary hover:underline"
          >
            Refresh
          </button>
        </div>
      </div>

      <div className="mb-3 flex gap-1 rounded-md border border-border p-0.5 text-xs">
        <button
          type="button"
          onClick={() => void dispatcher.setIssueListState('open')}
          className={`flex-1 rounded px-2 py-1 ${
            issueListState === 'open'
              ? 'bg-primary/15 text-primary'
              : 'text-muted hover:text-foreground'
          }`}
        >
          Open
        </button>
        <button
          type="button"
          onClick={() => void dispatcher.setIssueListState('closed')}
          className={`flex-1 rounded px-2 py-1 ${
            issueListState === 'closed'
              ? 'bg-primary/15 text-primary'
              : 'text-muted hover:text-foreground'
          }`}
        >
          Closed
        </button>
      </div>

      {issues.length === 0 ? (
        <p className="text-xs text-muted">
          {issueListState === 'closed' ? 'No closed issues' : 'No open issues'}
        </p>
      ) : (
        <ul className="space-y-2">
          {issues.map((issue) => {
            const currentNames = issue.labels.map((l) => l.name);
            const editing = editingNumber === issue.number;
            return (
              <li
                key={issue.number}
                className="rounded-md border border-border px-3 py-2 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      void dispatcher.openExternal(issue.url).catch(() => {
                        useAppStore
                          .getState()
                          .setError('Could not open issue URL');
                      })
                    }
                    className="min-w-0 flex-1 text-left hover:underline"
                  >
                    <span className="font-medium text-primary">
                      #{issue.number}
                    </span>{' '}
                    <span className="text-foreground">{issue.title}</span>
                    <span className="mt-1 block text-muted">
                      by {issue.user}
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() =>
                        void dispatcher.updateIssue({
                          number: issue.number,
                          state: issue.state === 'closed' ? 'open' : 'closed',
                        })
                      }
                      className="text-xs text-primary hover:underline disabled:opacity-50"
                    >
                      {issue.state === 'closed' ? 'Reopen' : 'Close'}
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() =>
                        editing
                          ? setEditingNumber(null)
                          : startEditLabels(issue.number, currentNames)
                      }
                      className="text-xs text-primary hover:underline disabled:opacity-50"
                    >
                      {editing ? 'Cancel' : 'Labels'}
                    </button>
                  </div>
                </div>
                {issue.labels.length > 0 ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {issue.labels.map((label) => (
                      <span
                        key={label.name}
                        className="rounded-full px-2 py-0.5 text-[10px]"
                        style={{
                          backgroundColor: `#${label.color}33`,
                          color: `#${label.color}`,
                        }}
                      >
                        {label.name}
                      </span>
                    ))}
                  </div>
                ) : null}
                {editing ? (
                  <div className="mt-2 rounded border border-border p-2">
                    {availableLabels.length === 0 ? (
                      <p className="text-muted">No repository labels found.</p>
                    ) : (
                      <div className="flex max-h-28 flex-wrap gap-1.5 overflow-auto">
                        {availableLabels.map((label) => {
                          const selected = draftLabels.includes(label.name);
                          return (
                            <button
                              key={label.name}
                              type="button"
                              title={label.description || label.name}
                              onClick={() => toggleDraftLabel(label.name)}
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
                    )}
                    <button
                      type="button"
                      disabled={
                        loading || sameLabelSet(draftLabels, currentNames)
                      }
                      onClick={() => {
                        void dispatcher
                          .updateIssue({
                            number: issue.number,
                            labels: normalizeLabelNames(draftLabels),
                          })
                          .then(() => setEditingNumber(null));
                      }}
                      className="mt-2 rounded-md bg-primary/20 px-2 py-1 text-[11px] text-primary hover:bg-primary/30 disabled:opacity-50"
                    >
                      Save labels
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
