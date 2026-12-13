import React, { useEffect, useRef, useState } from 'react';
import { currentAdmin, signIn, type AdminIdentity } from '../lib/adminApi';
import { tabSessionReady } from '../lib/tabSession';

interface AdminGateProps {
  onSignedIn: (admin: AdminIdentity) => void;
  /** Why the console came back here, e.g. after a password change. */
  notice?: string | null;
}

/**
 * The staff sign-in.
 *
 * The session check runs once on mount. It used to depend on `onSignedIn`,
 * which the shell passes as a fresh function each render, so every keystroke
 * re-asked the server whether anyone was signed in.
 */
export default function AdminGate({ onSignedIn, notice }: AdminGateProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const signedIn = useRef(onSignedIn);
  signedIn.current = onSignedIn;

  useEffect(() => {
    let cancelled = false;
    // Ends a session left by closed tabs first (lib/tabSession), so a fresh
    // visit to the console never opens on the previous person's account.
    tabSessionReady()
      .then(() => currentAdmin())
      .then((admin) => {
      if (!cancelled && admin) signedIn.current(admin);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await signIn(email, password);
    setBusy(false);

    if (!result) {
      setError('The service could not be reached. Check your connection and try again.');
      return;
    }
    if (!result.ok) {
      setError(result.status === 429 ? 'Too many attempts. Wait a few minutes, then try again.' : result.error);
      return;
    }
    setPassword('');
    onSignedIn(result.data);
  };

  const field =
    'h-11 w-full rounded-md border border-line bg-white px-3.5 text-[15px] text-ink placeholder:text-caption focus:border-brand/50 focus:outline-none focus:ring-2 focus:ring-brand/15';

  return (
    <div className="flex size-full bg-paper">
      <aside className="relative hidden w-[42%] max-w-[560px] flex-col justify-between overflow-hidden bg-rail p-10 text-rail-ink lg:flex">
        <div>
          <p className="font-serif text-[26px] leading-8 text-white">Mu Katale</p>
          <p className="mt-1 text-[13px] text-rail-ink/55">Market back office</p>
        </div>
        <div className="max-w-sm">
          <p className="font-serif text-[30px] leading-[38px] text-white">
            Every basket, every shilling, every crate on the shelf.
          </p>
          <p className="mt-4 text-[14px] leading-6 text-rail-ink/65">
            Confirm orders, collect cash on delivery, record refunds, receive stock from your suppliers and see what the
            market took today.
          </p>
        </div>
        <p className="text-[12px] text-rail-ink/40">Staff accounts are created by a market owner.</p>
        {/* A ruled ledger edge, the one ornament the console allows itself. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-24 opacity-[0.07]"
          style={{ backgroundImage: 'repeating-linear-gradient(0deg, #fff 0 1px, transparent 1px 28px)' }}
        />
      </aside>

      <div className="flex flex-1 items-center justify-center px-6">
        <form onSubmit={submit} className="w-full max-w-[360px]">
          <p className="font-serif text-[22px] text-brand lg:hidden">Mu Katale</p>
          <h1 className="mt-6 font-serif text-[28px] font-medium leading-9 text-ink lg:mt-0">Staff sign in</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">Use the email your market owner set up for you.</p>

          {notice && (
            <p role="status" className="mt-5 rounded-md border border-brand/25 bg-brand-soft px-3 py-2 text-[13px] text-brand-deep">
              {notice}
            </p>
          )}

          <div className="mt-6 space-y-4">
            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">Email</span>
              <input
                id="staff-email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@market.ug"
                className={field}
                aria-describedby={error ? 'staff-error' : undefined}
              />
            </label>

            <label className="block">
              <span className="mb-1.5 block text-[13px] font-medium text-ink">Password</span>
              <span className="relative block">
                <input
                  id="staff-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className={`${field} pr-16`}
                  aria-describedby={error ? 'staff-error' : undefined}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-[12px] font-medium text-muted-foreground hover:text-ink"
                  aria-pressed={showPassword}
                >
                  {showPassword ? 'Hide' : 'Show'}
                </button>
              </span>
            </label>
          </div>

          {error && (
            <p id="staff-error" role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !email || !password}
            className="mt-6 h-11 w-full rounded-md bg-brand text-[15px] font-medium text-white transition-colors hover:bg-brand-deep disabled:cursor-not-allowed disabled:bg-line disabled:text-muted-foreground"
          >
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
