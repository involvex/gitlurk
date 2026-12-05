import { useEffect, useMemo, useState } from 'react';
import { DiffView, DiffModeEnum } from '@git-diff-view/react';
import '@git-diff-view/react/styles/diff-view.css';
import { dispatcher } from '../dispatcher';
import {
  buildPartialHunkPatch,
  changeLineIndexes,
  parseHunk,
  type HunkBodyLine,
} from '../lib/partial-hunk';
import { useAppStore } from '../stores';
import { ConfirmDialog } from './ConfirmDialog';
import { BinaryDiffView } from './BinaryDiffView';

function splitDiffHunks(patch: string): string[] {
  const lines = patch.split('\n');
  const header: string[] = [];
  const hunks: string[] = [];
  let current: string[] = [];

  for (const line of lines) {
    if (
      line.startsWith('diff --git') ||
      line.startsWith('---') ||
      line.startsWith('+++') ||
      line.startsWith('index ') ||
      line.startsWith('new file mode') ||
      line.startsWith('deleted file mode')
    ) {
      if (current.length === 0) {
        header.push(line);
      }
      continue;
    }
    if (line.startsWith('@@')) {
      if (current.length > 0) {
        hunks.push([...header, ...current].join('\n'));
        current = [];
      }
      current.push(line);
      continue;
    }
    if (current.length > 0) {
      current.push(line);
    }
  }
  if (current.length > 0) {
    hunks.push([...header, ...current].join('\n'));
  }
  return hunks.length > 0 ? hunks : [patch];
}

function HunkStagingBlock({
  hunk,
  index,
  selectedFile,
  diffKind,
  resolvedTheme,
  onDiscard,
}: {
  hunk: string;
  index: number;
  selectedFile: string;
  diffKind: 'unstaged' | 'untracked' | 'staged';
  resolvedTheme: 'light' | 'dark';
  onDiscard: (hunk: string) => void;
}) {
  const parsed = useMemo(() => parseHunk(hunk), [hunk]);
  const selectable = useMemo(
    () => (parsed ? changeLineIndexes(parsed.body) : []),
    [parsed],
  );
  const [selected, setSelected] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    setSelected(new Set());
  }, [hunk]);

  const hunkHeader = hunk.split('\n').find((line) => line.startsWith('@@'));
  const hunkKey = hunkHeader ?? `${selectedFile}-hunk-${index}`;

  const toggle = (lineIndex: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(lineIndex)) next.delete(lineIndex);
      else next.add(lineIndex);
      return next;
    });
  };

  const selectAllChanges = () => setSelected(new Set(selectable));
  const clearSelection = () => setSelected(new Set());

  const applySelected = async (mode: 'stage' | 'unstage') => {
    const patch = buildPartialHunkPatch(hunk, selected);
    if (!patch) return;
    if (mode === 'stage') await dispatcher.stageHunk(patch);
    else await dispatcher.unstageHunk(patch);
    setSelected(new Set());
  };

  const selectedCount = selected.size;
  const changeLines: HunkBodyLine[] =
    parsed?.body.filter((l) => l.kind === 'add' || l.kind === 'del') ?? [];

  return (
    <div className="rounded-md border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <span className="text-[10px] text-muted">Hunk {index + 1}</span>
        <div className="flex flex-wrap gap-1">
          {selectable.length > 0 ? (
            <>
              <button
                type="button"
                onClick={selectAllChanges}
                className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface-elevated"
              >
                Select all lines
              </button>
              {selectedCount > 0 ? (
                <button
                  type="button"
                  onClick={clearSelection}
                  className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface-elevated"
                >
                  Clear
                </button>
              ) : null}
            </>
          ) : null}
          {diffKind === 'staged' ? (
            <>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={() => void applySelected('unstage')}
                className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface-elevated disabled:opacity-40"
              >
                Unstage selected{selectedCount > 0 ? ` (${selectedCount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => void dispatcher.unstageHunk(hunk)}
                className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface-elevated"
              >
                Unstage hunk
              </button>
            </>
          ) : null}
          {diffKind !== 'staged' ? (
            <>
              <button
                type="button"
                disabled={selectedCount === 0}
                onClick={() => void applySelected('stage')}
                className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface-elevated disabled:opacity-40"
              >
                Stage selected{selectedCount > 0 ? ` (${selectedCount})` : ''}
              </button>
              <button
                type="button"
                onClick={() => void dispatcher.stageHunk(hunk)}
                className="rounded border border-border px-2 py-0.5 text-[10px] hover:bg-surface-elevated"
              >
                Stage hunk
              </button>
            </>
          ) : null}
          {diffKind === 'unstaged' ? (
            <button
              type="button"
              onClick={() => onDiscard(hunk)}
              className="rounded border border-border px-2 py-0.5 text-[10px] text-danger hover:bg-surface-elevated"
            >
              Discard hunk
            </button>
          ) : null}
        </div>
      </div>

      {changeLines.length > 0 ? (
        <div className="border-b border-border bg-surface px-2 py-1.5">
          <p className="mb-1 text-[10px] text-muted">
            Select changed lines, then stage/unstage selected
          </p>
          <ul className="max-h-40 space-y-0.5 overflow-auto font-mono text-[11px]">
            {changeLines.map((line) => {
              const checked = selected.has(line.index);
              const color =
                line.kind === 'add'
                  ? 'text-accent'
                  : line.kind === 'del'
                    ? 'text-danger'
                    : 'text-muted';
              return (
                <li key={`${hunkKey}-${line.index}`}>
                  <label className="flex cursor-pointer items-start gap-2 rounded px-1 py-0.5 hover:bg-surface-elevated">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-3 w-3 shrink-0"
                      checked={checked}
                      onChange={() => toggle(line.index)}
                    />
                    <span className={`min-w-0 break-all ${color}`}>
                      <span className="select-none opacity-70">
                        {line.kind === 'add' ? '+' : '-'}
                      </span>
                      {line.text || ' '}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <DiffView
        data={{ hunks: [hunk] }}
        diffViewMode={DiffModeEnum.Split}
        diffViewHighlight
        diffViewTheme={resolvedTheme}
      />
    </div>
  );
}

export function DiffPanel() {
  const activeRepoPath = useAppStore((s) => s.activeRepoPath);
  const selectedFile = useAppStore((s) => s.selectedFile);
  const diffKind = useAppStore((s) => s.diffKind);
  const fileDiff = useAppStore((s) => s.fileDiff);
  const diffLoading = useAppStore((s) => s.diffLoading);
  const diffIgnoreWhitespace = useAppStore((s) => s.diffIgnoreWhitespace);
  const resolvedTheme = useAppStore((s) => s.resolvedTheme);
  const [pendingDiscardHunk, setPendingDiscardHunk] = useState<string | null>(
    null,
  );

  const hunks = useMemo(
    () => (fileDiff?.patch ? splitDiffHunks(fileDiff.patch) : []),
    [fileDiff],
  );

  if (!selectedFile) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted">
        Select a file to view its diff
      </div>
    );
  }

  if (diffLoading) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted">
        Loading diff…
      </div>
    );
  }

  if (!fileDiff) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-muted">
        No diff available
      </div>
    );
  }

  if (fileDiff.isBinary) {
    return (
      <div className="flex h-full flex-col p-4">
        <header className="mb-3 border-b border-border pb-2">
          <h3 className="font-mono text-sm">{selectedFile}</h3>
          <p className="text-xs text-muted capitalize">{diffKind} · binary</p>
        </header>
        {activeRepoPath ? (
          <div className="min-h-0 flex-1 overflow-auto">
            <BinaryDiffView
              path={activeRepoPath}
              file={selectedFile}
              kind={diffKind}
            />
          </div>
        ) : (
          <p className="text-sm text-muted">Binary file changed</p>
        )}
      </div>
    );
  }

  const canStageHunks =
    diffKind === 'unstaged' ||
    diffKind === 'untracked' ||
    diffKind === 'staged';

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
        <div>
          <h3 className="font-mono text-sm">{selectedFile}</h3>
          <p className="text-xs text-muted capitalize">{diffKind}</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => dispatcher.openBlame(selectedFile)}
            className="rounded-md border border-border px-2 py-1 text-[10px] hover:bg-surface-elevated"
          >
            View blame
          </button>
          <label className="flex cursor-pointer items-center gap-1.5 text-[10px] text-muted">
            <input
              type="checkbox"
              checked={diffIgnoreWhitespace}
              onChange={(e) =>
                void dispatcher.setDiffIgnoreWhitespace(e.target.checked)
              }
              className="h-3 w-3"
            />
            Ignore whitespace
          </label>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {canStageHunks ? (
          <div className="space-y-4">
            {hunks.map((hunk, index) => (
              <HunkStagingBlock
                key={
                  hunk.split('\n').find((l) => l.startsWith('@@')) ??
                  `${selectedFile}-${index}`
                }
                hunk={hunk}
                index={index}
                selectedFile={selectedFile}
                diffKind={diffKind}
                resolvedTheme={resolvedTheme}
                onDiscard={setPendingDiscardHunk}
              />
            ))}
          </div>
        ) : (
          <DiffView
            data={{ hunks: [fileDiff.patch] }}
            diffViewMode={DiffModeEnum.Split}
            diffViewHighlight
            diffViewTheme={resolvedTheme}
          />
        )}
      </div>

      {pendingDiscardHunk ? (
        <ConfirmDialog
          title="Discard hunk?"
          message={`Permanently discard this hunk in ${selectedFile}? This cannot be undone.`}
          confirmLabel="Discard"
          onCancel={() => setPendingDiscardHunk(null)}
          onConfirm={() => {
            void dispatcher.discardHunk(pendingDiscardHunk);
            setPendingDiscardHunk(null);
          }}
        />
      ) : null}
    </div>
  );
}
