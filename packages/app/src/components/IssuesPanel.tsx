import { useAppStore } from '../stores';
import { dispatcher } from '../dispatcher';

export function IssuesPanel() {
  const issues = useAppStore((s) => s.issues);
  const issueListState = useAppStore((s) => s.issueListState);
  const activeRepoPath = useAppStore((s) => s.activeRepoPath);
  const loading = useAppStore((s) => s.loading);

  if (!activeRepoPath) return null;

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
          {issues.map((issue) => (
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
                  <span className="mt-1 block text-muted">by {issue.user}</span>
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() =>
                    void dispatcher.updateIssue({
                      number: issue.number,
                      state: issue.state === 'closed' ? 'open' : 'closed',
                    })
                  }
                  className="shrink-0 text-xs text-primary hover:underline disabled:opacity-50"
                >
                  {issue.state === 'closed' ? 'Reopen' : 'Close'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
