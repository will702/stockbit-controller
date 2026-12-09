import { useState, type FormEvent } from 'react';
import {
  Activity,
  ClipboardPaste,
  Eye,
  EyeOff,
  KeyRound,
  Monitor,
  Moon,
  Sun,
} from 'lucide-react';
import { useControllerStore } from '../stores/useControllerStore';
import { useTheme, type ThemePreference } from '../lib/theme';
import { Button } from './ui/Button';
import { INPUT_CLASS } from './ui/Panel';
import { cn } from '../lib/cn';

/** Localhost-only Liquid Glass session unlock stage with clipboard paste, secret visibility toggle, and theme switcher. */
export function TokenUnlockGate() {
  const submitToken = useControllerStore((s) => s.submitToken);
  const pushToast = useControllerStore((s) => s.pushToast);
  const { preference, setPreference } = useTheme();
  const [input, setInput] = useState('');
  const [showSecret, setShowSecret] = useState(false);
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

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setInput(text.trim());
        setError(null);
      } else {
        pushToast({ level: 'info', title: 'Clipboard is empty' });
      }
    } catch {
      pushToast({
        level: 'warning',
        title: 'Clipboard read blocked',
        detail: 'Paste the 64-character token manually with Cmd/Ctrl+V.',
      });
    }
  };

  const themes: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
    { value: 'light', label: 'Light theme', icon: Sun },
    { value: 'system', label: 'System theme', icon: Monitor },
    { value: 'dark', label: 'Dark theme', icon: Moon },
  ];

  return (
    <div className="relative min-h-screen bg-canvas flex items-center justify-center p-4 overflow-hidden">
      {/* Subtle Stockbit Emerald ambient refraction behind the glass lock card */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[420px] w-[420px] rounded-full bg-buy-solid/10 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-md space-y-3">
        <div className="flex justify-end">
          <div
            role="group"
            aria-label="Color theme"
            className="neo-well inline-flex items-center gap-0.5 rounded-full p-1"
          >
            {themes.map((t) => {
              const Icon = t.icon;
              const active = preference === t.value;
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setPreference(t.value)}
                  aria-label={t.label}
                  aria-pressed={active}
                  className={cn(
                    'rounded-full p-1.5 cursor-pointer transition-all',
                    active ? 'neo-raised text-ink' : 'text-ink-muted hover:text-ink',
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="glass-capsule rounded-3xl p-7 shadow-2xl">
          <div className="flex items-center gap-3.5 mb-5">
            <div className="h-11 w-11 rounded-2xl bg-buy-solid text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_4px_12px_-2px_rgba(0,171,107,0.4)] flex items-center justify-center shrink-0">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-[-0.02em] text-ink">
                Stockbit Multi-Account Desk
              </h1>
              <p className="text-xs text-ink-muted">
                Localhost session authentication
              </p>
            </div>
          </div>

          <p className="text-xs text-ink-secondary leading-relaxed mb-5">
            Open the URL printed in your terminal (with{' '}
            <code className="font-mono text-ink bg-surface-subtle border border-border-hairline px-1.5 py-0.5 rounded-md">
              #token=...
            </code>
            ) or paste the 64-character secret from{' '}
            <code className="font-mono text-ink bg-surface-subtle border border-border-hairline px-1.5 py-0.5 rounded-md">
              .data/session-secret
            </code>
            .
          </p>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="sbc-session-token"
                  className="text-xs font-medium text-ink-secondary"
                >
                  Session Token (X-SBC-Token)
                </label>
                <button
                  type="button"
                  onClick={() => void handlePaste()}
                  className="neo-raised inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-buy hover:border-buy/40 cursor-pointer transition-colors"
                >
                  <ClipboardPaste className="h-3 w-3" />
                  Paste
                </button>
              </div>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-ink-muted absolute left-3 top-2.5 pointer-events-none" />
                <input
                  id="sbc-session-token"
                  type={showSecret ? 'text' : 'password'}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Paste 64-char hex token…"
                  autoFocus
                  className={cn(INPUT_CLASS, 'pl-9 pr-10 py-2.5 font-mono')}
                />
                <button
                  type="button"
                  onClick={() => setShowSecret((v) => !v)}
                  aria-label={showSecret ? 'Hide token' : 'Show token'}
                  className="absolute right-2.5 top-2 rounded-lg p-1 text-ink-muted hover:text-ink cursor-pointer"
                >
                  {showSecret ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-sell/35 bg-sell/10 px-3.5 py-2.5 text-xs text-sell"
              >
                {error}
              </div>
            )}

            <Button
              type="submit"
              variant="buy"
              size="md"
              loading={submitting}
              disabled={!input.trim()}
              className="w-full"
            >
              {submitting ? 'Verifying…' : 'Unlock Control Panel'}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
