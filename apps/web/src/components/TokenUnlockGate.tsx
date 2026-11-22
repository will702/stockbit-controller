import { useState, type FormEvent } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useControllerStore } from '../stores/useControllerStore';

export function TokenUnlockGate() {
  const submitToken = useControllerStore((s) => s.submitToken);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await submitToken(input.trim());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Invalid session token. Check your terminal output or .data/session-secret.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090b0f] flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-lg border border-[#222938] bg-[#11151c] p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="h-10 w-10 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold text-zinc-100">
              Stockbit Controller Lock
            </h1>
            <p className="text-xs text-zinc-400">
              Localhost-only session authentication
            </p>
          </div>
        </div>

        <p className="text-xs text-zinc-400 leading-relaxed mb-4">
          Open the URL printed in your terminal (with{' '}
          <code className="text-zinc-200 bg-[#171c26] px-1 py-0.5 rounded">
            #token=...
          </code>
          ) or paste the 64-character secret from{' '}
          <code className="text-zinc-200 bg-[#171c26] px-1 py-0.5 rounded">
            .data/session-secret
          </code>
          .
        </p>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">
              Session Token (X-SBC-Token)
            </label>
            <div className="relative">
              <KeyRound className="h-4 w-4 text-zinc-500 absolute left-3 top-2.5" />
              <input
                type="password"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Paste 64-char hex token..."
                autoFocus
                className="w-full rounded-md border border-[#273042] bg-[#0d1016] pl-9 pr-3 py-2 text-xs font-mono text-zinc-100 placeholder:text-zinc-600 focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {error && (
            <div className="rounded border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !input.trim()}
            className="w-full rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 px-4 py-2 text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            {submitting ? 'Verifying...' : 'Unlock Control Panel'}
          </button>
        </form>
      </div>
    </div>
  );
}
