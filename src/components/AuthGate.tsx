'use client';
import { STAFF_PROFILE } from '@/lib/staff-profile';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import {
  type AuthConfig,
  MIN_PASSWORD_LENGTH,
  getAuthConfig,
  getLockoutRemainingSeconds,
  isCryptoAvailable,
  isSessionUnlocked,
  lockSession,
  markSessionUnlocked,
  resetPasswordWithRecoveryKey,
  setupAuth,
  touchSession,
  verifyLogin,
} from '@/lib/auth';
import { useIsClient } from '@/lib/use-washlog';

interface AuthContextValue {
  username: string;
  lock: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  username: '',
  lock: () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

type ScreenMode = 'login' | 'setup' | 'recovery-show' | 'forgot';

export function AuthGate({ children }: { children: React.ReactNode }) {
  const isClient = useIsClient();
  const [ready, setReady] = useState(false);
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [mode, setMode] = useState<ScreenMode>('login');
  const [cryptoOk, setCryptoOk] = useState(true);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [recoveryInput, setRecoveryInput] = useState('');
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState('');
  const [savedKeyAck, setSavedKeyAck] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState(0);

  useEffect(() => {
    if (!isClient) return;
    setCryptoOk(isCryptoAvailable());
    const stored = getAuthConfig();
    setConfig(stored);
    if (!stored) {
      setMode('setup');
      setUnlocked(false);
    } else {
      setUsername(stored.username);
      setUnlocked(isSessionUnlocked());
      setLockoutSeconds(getLockoutRemainingSeconds());
      setMode('login');
    }
    setReady(true);
  }, [isClient]);

  useEffect(() => {
    if (lockoutSeconds <= 0) return;
    const timer = window.setInterval(() => {
      const rem = getLockoutRemainingSeconds();
      setLockoutSeconds(rem);
      if (rem <= 0) setError(null);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [lockoutSeconds]);

  const lock = useCallback(() => {
    lockSession();
    setUnlocked(false);
    setPassword('');
    setConfirmPassword('');
    setRecoveryInput('');
    setShowPassword(false);
    setError(null);
    setNotice('WashLog locked.');
    setMode('login');
  }, []);

  useEffect(() => {
    if (!unlocked) return;

    let lastTouch = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastTouch > 30000) {
        lastTouch = now;
        touchSession();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !isSessionUnlocked()) {
        lock();
      }
    };

    const idleCheck = window.setInterval(() => {
      if (!isSessionUnlocked()) lock();
    }, 60000);

    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    for (const ev of events) window.addEventListener(ev, onActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(idleCheck);
      for (const ev of events) window.removeEventListener(ev, onActivity);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [unlocked, lock]);

  const ctxValue = useMemo<AuthContextValue>(
    () => ({ username: config?.username ?? '', lock }),
    [config, lock],
  );

  async function handleSetup(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!username.trim()) {
      setError('Enter a username.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await setupAuth(username, password);
      setConfig(res.config);
      setPendingRecoveryKey(res.recoveryKey);
      setPassword('');
      setConfirmPassword('');
      setSavedKeyAck(false);
      setCopiedKey(false);
      setMode('recovery-show');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not set up login.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!username.trim() || !password) {
      setError('Enter your username and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await verifyLogin(username, password);
      if (!res.ok) {
        setError(res.error);
        setLockoutSeconds(res.retryAfterSeconds);
        setPassword('');
        return;
      }
      setPassword('');
      setLockoutSeconds(0);
      setUnlocked(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not verify login.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgotReset(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!recoveryInput.trim()) {
      setError('Enter your saved recovery key.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (password !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await resetPasswordWithRecoveryKey(recoveryInput, password);
      setConfig(updated);
      setPassword('');
      setConfirmPassword('');
      setRecoveryInput('');
      setLockoutSeconds(0);
      setUnlocked(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyKey() {
    try {
      await navigator.clipboard.writeText(pendingRecoveryKey);
      setCopiedKey(true);
      setNotice('Recovery key copied. Store it somewhere safe offline.');
    } catch {
      setError('Could not copy automatically. Select and copy the key manually.');
    }
  }

  function finishSetup() {
    if (!savedKeyAck) return;
    markSessionUnlocked();
    setPendingRecoveryKey('');
    setNotice(null);
    setError(null);
    setUnlocked(true);
  }

  if (!isClient || !ready) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-b from-emerald-950 via-slate-900 to-slate-950 flex items-center justify-center px-4">
        <p className="text-sm text-slate-300">Loading WashLog...</p>
      </div>
    );
  }

  if (unlocked && config) {
    return <AuthContext.Provider value={ctxValue}>{children}</AuthContext.Provider>;
  }

  return (
    <div className="min-h-[100dvh] bg-gradient-to-b from-emerald-950 via-slate-900 to-slate-950 flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm rounded-3xl bg-white/95 backdrop-blur p-5 sm:p-6 shadow-2xl ring-1 ring-white/20 space-y-5">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-emerald-50 border border-emerald-200/80 px-3 py-2 text-[11px] text-emerald-950">
            <span className="font-bold truncate">{STAFF_PROFILE.name} · {STAFF_PROFILE.company}</span>
            <span className="shrink-0 rounded-full bg-emerald-700 px-2 py-0.5 text-[10px] font-semibold text-white">{STAFF_PROFILE.role}</span>
          </div>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-600 to-emerald-800 text-white shadow-sm flex items-center justify-center shrink-0">
            {mode === 'setup' || mode === 'recovery-show' ? (
              <ShieldCheck className="w-5 h-5" />
            ) : mode === 'forgot' ? (
              <KeyRound className="w-5 h-5" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900 leading-tight">WashLog</h1>
            <p className="text-xs text-slate-500">
              {mode === 'setup'
                ? 'Set up your local login'
                : mode === 'recovery-show'
                  ? 'Save your recovery key'
                  : mode === 'forgot'
                    ? 'Reset password offline'
                    : 'Sign in to view your ledger'}
            </p>
          </div>
        </div>

        {!cryptoOk && (
          <p className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
            Web Crypto is unavailable on this address. Open WashLog via{' '}
            <strong>http://localhost:3000</strong> or <strong>HTTPS</strong> to use login security.
          </p>
        )}

        {mode === 'recovery-show' ? (
          <div className="space-y-4">
            <p className="text-xs text-slate-600">
              Write down or save this one-time recovery key. It is the only way to reset your
              password offline without losing access.
            </p>
            <div className="rounded-xl bg-slate-100 border border-slate-300 p-3.5 text-center space-y-2">
              <p className="font-mono text-sm font-bold tracking-wider text-slate-900 select-all">
                {pendingRecoveryKey}
              </p>
              <button
                type="button"
                onClick={handleCopyKey}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                {copiedKey ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey ? 'Copied' : 'Copy key'}
              </button>
            </div>
            <label className="flex items-start gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={savedKeyAck}
                onChange={(e) => setSavedKeyAck(e.target.checked)}
                className="mt-0.5"
              />
              <span>I have saved this recovery key safely.</span>
            </label>
            {error && <p className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</p>}
            {notice && <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">{notice}</p>}
            <button
              type="button"
              onClick={finishSetup}
              disabled={!savedKeyAck}
              className="w-full rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white disabled:opacity-40"
            >
              Enter WashLog
            </button>
          </div>
        ) : mode === 'setup' ? (
          <form onSubmit={handleSetup} className="space-y-3.5">
            <label className="block text-xs font-semibold text-slate-700">
              Username
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g., Admin"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </label>
            <PasswordField
              label={`Password (min ${MIN_PASSWORD_LENGTH} characters)`}
              value={password}
              onChange={setPassword}
              show={showPassword}
              onToggle={() => setShowPassword((p) => !p)}
              autoComplete="new-password"
            />
            <label className="block text-xs font-semibold text-slate-700">
              Confirm password
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </label>
            {error && <p className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</p>}
            <button
              type="submit"
              disabled={submitting || !cryptoOk}
              className="w-full rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {submitting ? 'Securing...' : 'Create login'}
            </button>
            <p className="text-[11px] text-slate-500 text-center">
              Your password is hashed locally with PBKDF2-SHA256. Nothing leaves this device.
            </p>
          </form>
        ) : mode === 'forgot' ? (
          <form onSubmit={handleForgotReset} className="space-y-3.5">
            <label className="block text-xs font-semibold text-slate-700">
              Recovery key
              <input
                type="text"
                value={recoveryInput}
                onChange={(e) => setRecoveryInput(e.target.value)}
                placeholder="XXXXX-XXXXX-XXXXX-XXXXX"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-xs text-slate-900 uppercase"
              />
            </label>
            <PasswordField
              label={`New password (min ${MIN_PASSWORD_LENGTH} characters)`}
              value={password}
              onChange={setPassword}
              show={showPassword}
              onToggle={() => setShowPassword((p) => !p)}
              autoComplete="new-password"
            />
            <label className="block text-xs font-semibold text-slate-700">
              Confirm new password
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </label>
            {error && <p className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</p>}
            <button
              type="submit"
              disabled={submitting || !cryptoOk}
              className="w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {submitting ? 'Verifying...' : 'Reset password'}
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
                setPassword('');
                setConfirmPassword('');
              }}
              className="w-full text-xs font-semibold text-slate-600 underline"
            >
              Back to sign in
            </button>
            <p className="text-[11px] text-slate-500 text-center">
              Your existing recovery key stays active after resetting.
            </p>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-3.5">
            <label className="block text-xs font-semibold text-slate-700">
              Username
              <input
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-900"
              />
            </label>
            <PasswordField
              label="Password"
              value={password}
              onChange={setPassword}
              show={showPassword}
              onToggle={() => setShowPassword((p) => !p)}
              autoComplete="current-password"
            />
            {error && <p className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">{error}</p>}
            {notice && <p className="rounded-lg bg-slate-100 border border-slate-200 px-3 py-2 text-xs text-slate-700">{notice}</p>}
            <button
              type="submit"
              disabled={submitting || !cryptoOk || lockoutSeconds > 0}
              className="w-full rounded-xl bg-slate-900 py-3 text-sm font-bold text-white disabled:opacity-50"
            >
              {lockoutSeconds > 0
                ? `Locked (${lockoutSeconds}s)`
                : submitting
                  ? 'Signing in...'
                  : 'Sign in'}
            </button>
            <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
              <span>Auto-locks after 15m idle</span>
              <button
                type="button"
                onClick={() => {
                  setMode('forgot');
                  setError(null);
                  setNotice(null);
                  setPassword('');
                }}
                className="font-semibold text-emerald-700 underline"
              >
                Forgot password?
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function PasswordField({
  label,
  value,
  onChange,
  show,
  onToggle,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  show: boolean;
  onToggle: () => void;
  autoComplete: string;
}) {
  return (
    <label className="block text-xs font-semibold text-slate-700">
      {label}
      <div className="relative mt-1">
        <input
          type={show ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="w-full rounded-xl border border-slate-300 px-3 py-2.5 pr-10 text-sm text-slate-900"
        />
        <button
          type="button"
          onClick={onToggle}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800"
          aria-label={show ? 'Hide password' : 'Show password'}
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </label>
  );
}