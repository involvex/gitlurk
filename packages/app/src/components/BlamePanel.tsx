import { dispatcher } from '../dispatcher';
import { useAppStore } from '../stores';

function formatBlameDate(epochSeconds: number): string {
  if (!epochSeconds) return '';
  try {
    return new Date(epochSeconds * 1000).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

export function BlamePanel() {
  const blameFile = useAppStore((s) => s.blameFile);
  const blameLines = useAppStore((s) => s.blameLines);
  const blameLoading = useAppStore((s) => s.blameLoading);

  if (!blameFile) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
        <div className="min-w-0">
          <p className="text-[10px] uppercase tracking-wide text-muted">
            Blame
          </p>
          <h3 className="truncate font-mono text-sm">{blameFile}</h3>
        </div>
        <button
          type="button"
          onClick={() => dispatcher.clearBlame()}
          className="shrink-0 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface-elevated"
        >
          Close
        </button>
      </div>

      {blameLoading ? (
        <p className="p-4 text-sm text-muted">Loading blame…</p>
      ) : blameLines.length === 0 ? (
        <p className="p-4 text-sm text-muted">No blame lines for this file.</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto font-mono text-xs leading-5">
          <table className="w-full border-collapse">
            <tbody>
              {blameLines.map((line, index) => {
                const shortSha = line.sha.slice(0, 7);
                const prevSha =
                  index > 0 ? blameLines[index - 1]?.sha : undefined;
                const showMeta = line.sha !== prevSha;
                return (
                  <tr
                    key={`${line.lineNumber}-${line.sha}-${index}`}
                    className="hover:bg-surface-elevated/60"
                  >
                    <td className="sticky left-0 w-[7.5rem] whitespace-nowrap border-r border-border bg-surface px-2 py-0 align-top text-muted">
                      {showMeta ? (
                        <button
                          type="button"
                          title={`${line.summary}\n${line.author} · ${formatBlameDate(line.authorTime)}`}
                          onClick={() => dispatcher.openBlameCommit(line.sha)}
                          className="text-left text-primary hover:underline"
                        >
                          {shortSha}
                        </button>
                      ) : (
                        <span className="opacity-30">┊</span>
                      )}
                    </td>
                    <td className="w-28 max-w-[7rem] truncate border-r border-border px-2 py-0 align-top text-muted">
                      {showMeta ? line.author : ''}
                    </td>
                    <td className="w-10 whitespace-nowrap border-r border-border px-2 py-0 align-top text-right text-muted tabular-nums">
                      {line.lineNumber}
                    </td>
                    <td className="whitespace-pre px-3 py-0 align-top text-foreground">
                      {line.content}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
