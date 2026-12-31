import { useEffect, useState } from 'react';
import { dispatcher } from '../dispatcher';
import { isCommitShaQuery } from '../lib/cross-repo-search';
import { useAppStore } from '../stores';

export function CrossRepoSearchPanel() {
  const repos = useAppStore((s) => s.repos);
  const query = useAppStore((s) => s.crossRepoSearchQuery);
  const repoHits = useAppStore((s) => s.crossRepoSearchRepos);
  const commitHits = useAppStore((s) => s.crossRepoSearchCommits);
  const warnings = useAppStore((s) => s.crossRepoSearchWarnings);
  const loading = useAppStore((s) => s.crossRepoSearchLoading);
  const truncated = useAppStore((s) => s.crossRepoSearchTruncated);
  const cancelled = useAppStore((s) => s.crossRepoSearchCancelled);
  const [input, setInput] = useState(query);

  useEffect(() => {
    const timer = setTimeout(() => {
      void dispatcher.searchCrossRepo(input);
    }, 350);
    return () => clearTimeout(timer);
  }, [input]);

  const hasQuery = query.trim().length >= 2;
  const noResults =
    hasQuery && !loading && repoHits.length === 0 && commitHits.length === 0;

  return (
    <div className="border-b border-border px-4 py-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void dispatcher.searchCrossRepo(input);
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={input}
          aria-label="Search repos and commits"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setInput('');
              void dispatcher.searchCrossRepo('');
            }
          }}
          placeholder="Search repo names and commit messages across all repos…"
          className="w-full max-w-xl rounded-md border border-border bg-surface px-3 py-1.5 text-sm outline-none focus:border-primary"
        />
        <button
          type="submit"
          disabled={repos.length === 0}
          className="shrink-0 rounded-md bg-accent px-3 py-1.5 text-xs text-white hover:bg-accent-hover disabled:opacity-50"
        >
          Search
        </button>
        {loading ? (
          <button
            type="button"
            onClick={() => dispatcher.cancelCrossRepoSearch()}
            className="shrink-0 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-elevated"
          >
            Cancel
          </button>
        ) : null}
      </form>
      <p className="mt-1.5 text-[11px] text-muted">
        Searches stored repositories only (no code search). A full or short
        commit SHA works too.
        {isCommitShaQuery(input) ? ' SHA query detected.' : ''}
      </p>

      {loading ? (
        <p className="mt-2 text-xs text-muted">Searching repositories…</p>
      ) : null}
      {cancelled && !loading ? (
        <p className="mt-2 text-xs text-muted">Search cancelled.</p>
      ) : null}
      {truncated ? (
        <p className="mt-2 text-xs text-muted">
          Showing the first results — refine your search for more matches.
        </p>
      ) : null}

      {repoHits.length > 0 || commitHits.length > 0 ? (
        <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto pr-1">
          {repoHits.map((hit) => (
            <li key={`repo-${hit.path}`}>
              <button
                type="button"
                onClick={() => void dispatcher.openCrossRepoRepo(hit.path)}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-left text-sm hover:bg-surface-elevated"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{hit.name}</span>
                  <span className="block truncate text-[11px] text-muted">
                    {hit.path}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] text-muted">Repo</span>
              </button>
            </li>
          ))}
          {commitHits.map((hit) => (
            <li key={`commit-${hit.repoPath}-${hit.sha}`}>
              <button
                type="button"
                onClick={() => void dispatcher.openCrossRepoCommit(hit)}
                className="flex w-full items-center justify-between gap-2 rounded-md border border-border bg-surface px-3 py-1.5 text-left text-sm hover:bg-surface-elevated"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">
                    {hit.subject || hit.sha.slice(0, 7)}
                  </span>
                  <span className="block truncate text-[11px] text-muted">
                    {hit.repoName} · {hit.sha.slice(0, 7)}
                    {hit.author ? ` · ${hit.author}` : ''}
                    {hit.date ? ` · ${hit.date}` : ''}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] text-muted">
                  {hit.matchKind === 'sha' ? 'SHA' : 'Commit'}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {noResults ? (
        <p className="mt-2 text-xs text-muted">
          No repositories or commits match “{query}”.
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <ul className="mt-2 space-y-1">
          {warnings.map((warning) => (
            <li
              key={`warning-${warning.path}`}
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-700 dark:text-amber-300"
            >
              <span className="font-medium">{warning.name}</span> couldn’t be
              searched: {warning.message}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
