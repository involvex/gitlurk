import { DiffView, DiffModeEnum } from '@git-diff-view/react';
import '@git-diff-view/react/styles/diff-view.css';
import { dispatcher } from '../dispatcher';
import { useAppStore } from '../stores';

export function ComparePanel() {
  const compareBase = useAppStore((s) => s.compareBase);
  const compareHead = useAppStore((s) => s.compareHead);
  const compareDiff = useAppStore((s) => s.compareDiff);
  const compareAhead = useAppStore((s) => s.compareAhead);
  const compareBehind = useAppStore((s) => s.compareBehind);
  const compareLoading = useAppStore((s) => s.compareLoading);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);

  if (!compareBase || !compareHead) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wide text-muted">
            Compare
          </p>
          <h3 className="truncate font-mono text-sm">
            {compareBase}
            <span className="mx-1 text-muted">...</span>
            {compareHead}
          </h3>
          <p className="text-[11px] text-muted">
            {compareHead} is {compareAhead} ahead / {compareBehind} behind{' '}
            {compareBase} (three-dot)
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            disabled={compareLoading}
            onClick={() => void dispatcher.loadCompare()}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-elevated disabled:opacity-50"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => dispatcher.clearCompare()}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-elevated"
          >
            Close
          </button>
        </div>
      </div>

      {compareLoading ? (
        <p className="p-4 text-sm text-muted">Loading compare diff…</p>
      ) : !compareDiff ? (
        <p className="p-4 text-sm text-muted">No compare result.</p>
      ) : compareDiff.isBinary ? (
        <p className="p-4 text-sm text-muted">
          Binary changes between branches.
        </p>
      ) : !compareDiff.patch.trim() ? (
        <p className="p-4 text-sm text-muted">
          No file differences on the three-dot range.
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto p-2">
          <DiffView
            data={{ hunks: [compareDiff.patch] }}
            diffViewMode={DiffModeEnum.Split}
            diffViewHighlight
            diffViewTheme={resolvedTheme}
          />
        </div>
      )}
    </div>
  );
}
