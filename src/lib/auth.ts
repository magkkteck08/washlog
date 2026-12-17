export interface AuthConfig {
  version: 1;
  username: string;
  passwordSaltB64: string;
  passwordHashB64: string;
  recoverySaltB64: string;
  recoveryHashB64: string;
  iterations: number;
  createdAt: string;
  updatedAt: string;
}

interface LockoutState {
  failedAttempts: number;
  lockedUntil: number;
}

interface SessionState {
  unlockedAt: number;
  lastActiveAt: number;
}

export const AUTH_CONFIG_KEY = 'washlog.auth.config.v1';
export const AUTH_SESSION_KEY = 'washlog.auth.session.v1';
export const AUTH_LOCKOUT_KEY = 'washlog.auth.lockout.v1';
export const PBKDF2_ITERATIONS = 210000;
export const IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 6;
const MAX_FREE_ATTEMPTS = 5;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function isCryptoAvailable(): boolean {
  return Boolean(globalThis.crypto && globalThis.crypto.subtle && globalThis.crypto.getRandomValues);
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export function normalizeRecoveryKey(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function generateRecoveryKey(): string {
  const bytes = new Uint8Array(20);
  globalThis.crypto.getRandomValues(bytes);
  let raw = '';
  for (let i = 0; i < bytes.length; i += 1) {
    raw += RECOVERY_ALPHABET[bytes[i] & 31];
  }
  return `${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
}

export async function hashSecret(
  secret: string,
  saltBytes?: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<{ saltB64: string; hashB64: string; iterations: number }> {
  if (!isCryptoAvailable()) {
    throw new Error('Secure login requires localhost or HTTPS (Web Crypto is unavailable).');
  }
  const salt = saltBytes ?? (() => {
    const buf = new Uint8Array(16);
    globalThis.crypto.getRandomValues(buf);
    return buf;
  })();

  const encoded = new TextEncoder().encode(secret);
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBuffer(encoded),
    'PBKDF2',
    false,
    ['deriveBits'],
  );

  const derived = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );

  return {
    saltB64: bytesToBase64(salt),
    hashB64: bytesToBase64(new Uint8Array(derived)),
    iterations,
  };
}

export async function verifySecret(
  secret: string,
  saltB64: string,
  expectedHashB64: string,
  iterations: number = PBKDF2_ITERATIONS,
): Promise<boolean> {
  const salt = base64ToBytes(saltB64);
  const expected = base64ToBytes(expectedHashB64);
  const actual = await hashSecret(secret, salt, iterations);
  return constantTimeEqual(base64ToBytes(actual.hashB64), expected);
}

export function getAuthConfig(): AuthConfig | null {
  try {
    const raw = window.localStorage.getItem(AUTH_CONFIG_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AuthConfig>;
    if (
      parsed.version !== 1 ||
      typeof parsed.username !== 'string' ||
      typeof parsed.passwordSaltB64 !== 'string' ||
      typeof parsed.passwordHashB64 !== 'string' ||
      typeof parsed.recoverySaltB64 !== 'string' ||
      typeof parsed.recoveryHashB64 !== 'string' ||
      typeof parsed.iterations !== 'number'
    ) {
      return null;
    }
    return parsed as AuthConfig;
  } catch {
    return null;
  }
}

function saveAuthConfig(config: AuthConfig): void {
  window.localStorage.setItem(AUTH_CONFIG_KEY, JSON.stringify(config));
}

function readLockout(): LockoutState {
  try {
    const raw = window.localStorage.getItem(AUTH_LOCKOUT_KEY);
    if (!raw) return { failedAttempts: 0, lockedUntil: 0 };
    const parsed = JSON.parse(raw) as Partial<LockoutState>;
    return {
      failedAttempts: typeof parsed.failedAttempts === 'number' ? parsed.failedAttempts : 0,
      lockedUntil: typeof parsed.lockedUntil === 'number' ? parsed.lockedUntil : 0,
    };
  } catch {
    return { failedAttempts: 0, lockedUntil: 0 };
  }
}

export function getLockoutRemainingSeconds(): number {
  const state = readLockout();
  const remainingMs = state.lockedUntil - Date.now();
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

function recordFailedAttempt(): number {
  const prev = readLockout();
  const failedAttempts = prev.failedAttempts + 1;
  let lockedUntil = 0;
  if (failedAttempts >= MAX_FREE_ATTEMPTS) {
    const cooldownMs = Math.min(300000, 30000 * 2 ** (failedAttempts - MAX_FREE_ATTEMPTS));
    lockedUntil = Date.now() + cooldownMs;
  }
  window.localStorage.setItem(AUTH_LOCKOUT_KEY, JSON.stringify({ failedAttempts, lockedUntil }));
  return lockedUntil > Date.now() ? Math.ceil((lockedUntil - Date.now()) / 1000) : 0;
}

export function clearLockout(): void {
  window.localStorage.removeItem(AUTH_LOCKOUT_KEY);
}

export function markSessionUnlocked(): void {
  const now = Date.now();
  const session: SessionState = { unlockedAt: now, lastActiveAt: now };
  window.sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
}

export function touchSession(): void {
  try {
    const raw = window.sessionStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    if (typeof parsed.unlockedAt !== 'number') return;
    const session: SessionState = { unlockedAt: parsed.unlockedAt, lastActiveAt: Date.now() };
    window.sessionStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
  } catch {
    window.sessionStorage.removeItem(AUTH_SESSION_KEY);
  }
}

export function isSessionUnlocked(): boolean {
  try {
    const raw = window.sessionStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    if (typeof parsed.lastActiveAt !== 'number') return false;
    if (Date.now() - parsed.lastActiveAt > IDLE_TIMEOUT_MS) {
      window.sessionStorage.removeItem(AUTH_SESSION_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function lockSession(): void {
  window.sessionStorage.removeItem(AUTH_SESSION_KEY);
}

export async function setupAuth(username: string, password: string): Promise<{
  config: AuthConfig;
  recoveryKey: string;
}> {
  const cleanUser = username.trim();
  if (!cleanUser) throw new Error('Enter a username.');
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const recoveryKey = generateRecoveryKey();
  const [pwHash, recHash] = await Promise.all([
    hashSecret(password),
    hashSecret(normalizeRecoveryKey(recoveryKey)),
  ]);
  const now = new Date().toISOString();

  const config: AuthConfig = {
    version: 1,
    username: cleanUser,
    passwordSaltB64: pwHash.saltB64,
    passwordHashB64: pwHash.hashB64,
    recoverySaltB64: recHash.saltB64,
    recoveryHashB64: recHash.hashB64,
    iterations: pwHash.iterations,
    createdAt: now,
    updatedAt: now,
  };

  saveAuthConfig(config);
  clearLockout();
  return { config, recoveryKey };
}

export async function verifyLogin(
  username: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string; retryAfterSeconds: number }> {
  const waitSec = getLockoutRemainingSeconds();
  if (waitSec > 0) {
    return {
      ok: false,
      error: `Too many failed attempts. Try again in ${waitSec}s.`,
      retryAfterSeconds: waitSec,
    };
  }

  const config = getAuthConfig();
  if (!config) {
    return { ok: false, error: 'No login has been configured yet.', retryAfterSeconds: 0 };
  }

  const userMatch = username.trim().toLowerCase() === config.username.trim().toLowerCase();
  const passMatch = await verifySecret(
    password,
    config.passwordSaltB64,
    config.passwordHashB64,
    config.iterations,
  );

  if (!userMatch || !passMatch) {
    const cooldown = recordFailedAttempt();
    return {
      ok: false,
      error:
        cooldown > 0
          ? `Incorrect login. Locked for ${cooldown}s.`
          : 'Incorrect username or password.',
      retryAfterSeconds: cooldown,
    };
  }

  clearLockout();
  markSessionUnlocked();
  return { ok: true };
}

export async function resetPasswordWithRecoveryKey(
  recoveryKeyInput: string,
  newPassword: string,
): Promise<AuthConfig> {
  const config = getAuthConfig();
  if (!config) throw new Error('No login has been configured yet.');
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const normalized = normalizeRecoveryKey(recoveryKeyInput);
  if (normalized.length < 16) {
    throw new Error('Enter your full recovery key.');
  }

  const match = await verifySecret(
    normalized,
    config.recoverySaltB64,
    config.recoveryHashB64,
    config.iterations,
  );
  if (!match) {
    throw new Error('Recovery key does not match.');
  }

  const pwHash = await hashSecret(newPassword, undefined, config.iterations);
  const updated: AuthConfig = {
    ...config,
    passwordSaltB64: pwHash.saltB64,
    passwordHashB64: pwHash.hashB64,
    updatedAt: new Date().toISOString(),
  };

  saveAuthConfig(updated);
  clearLockout();
  markSessionUnlocked();
  return updated;
}

export async function changePassword(
  currentPassword: string,
  newPassword: string,
): Promise<AuthConfig> {
  const config = getAuthConfig();
  if (!config) throw new Error('No login has been configured yet.');
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }

  const match = await verifySecret(
    currentPassword,
    config.passwordSaltB64,
    config.passwordHashB64,
    config.iterations,
  );
  if (!match) throw new Error('Current password is incorrect.');

  const pwHash = await hashSecret(newPassword, undefined, config.iterations);
  const updated: AuthConfig = {
    ...config,
    passwordSaltB64: pwHash.saltB64,
    passwordHashB64: pwHash.hashB64,
    updatedAt: new Date().toISOString(),
  };

  saveAuthConfig(updated);
  return updated;
}