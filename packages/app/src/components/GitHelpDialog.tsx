import { useEffect, useState } from 'react';
import { dispatcher } from '../dispatcher';
import { useAppStore } from '../stores';

export function GitHelpDialog() {
  const show = useAppStore((s) => s.showGitHelpDialog);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!show) return;
    setQuestion('');
    setAnswer('');
    setLoading(false);
  }, [show]);

  if (!show) return null;

  const ask = () => {
    const q = question.trim();
    if (!q || loading) return;
    setLoading(true);
    setAnswer('');
    void dispatcher
      .askGitHelp(q)
      .then((text) => {
        if (text) setAnswer(text);
      })
      .finally(() => setLoading(false));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-border bg-surface-elevated p-6 shadow-lg">
        <h2 className="text-lg font-semibold">AI Git help</h2>
        <p className="mt-1 text-xs text-muted">
          Ask about git concepts or commands. Answers are explanatory only —
          nothing is run in your repository.
        </p>

        <label className="mt-4 block text-xs text-muted">
          Question
          <textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            rows={3}
            className="mt-1 w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-foreground"
            placeholder="e.g. What does git rebase --onto do?"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                ask();
              }
            }}
          />
        </label>

        {answer ? (
          <div className="mt-3 min-h-0 flex-1 overflow-y-auto rounded-md border border-border bg-surface px-3 py-2">
            <pre className="whitespace-pre-wrap font-sans text-sm text-foreground">
              {answer}
            </pre>
          </div>
        ) : null}

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => useAppStore.getState().setShowGitHelpDialog(false)}
            className="rounded-md border border-border px-3 py-1.5 text-xs hover:bg-surface"
          >
            Close
          </button>
          <button
            type="button"
            disabled={!question.trim() || loading}
            onClick={ask}
            className="rounded-md bg-accent px-3 py-1.5 text-xs text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {loading ? 'Asking…' : 'Ask'}
          </button>
        </div>
      </div>
    </div>
  );
}
