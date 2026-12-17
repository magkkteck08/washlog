import { describe, expect, it } from 'vitest';
import {
  constantTimeEqual,
  generateRecoveryKey,
  hashSecret,
  normalizeRecoveryKey,
  verifySecret,
} from '@/lib/auth';

describe('WashLog auth crypto helpers', () => {
  it('hashes with PBKDF2-SHA256 and verifies matching vs wrong secrets', async () => {
    const hashed = await hashSecret('MyWashLog#2026', undefined, 5000);
    expect(await verifySecret('MyWashLog#2026', hashed.saltB64, hashed.hashB64, 5000)).toBe(true);
    expect(await verifySecret('WrongPassword', hashed.saltB64, hashed.hashB64, 5000)).toBe(false);
    expect(await verifySecret('MyWashLog#2026 ', hashed.saltB64, hashed.hashB64, 5000)).toBe(false);
  });

  it('produces unique salts for identical passwords', async () => {
    const a = await hashSecret('SameSecret1', undefined, 5000);
    const b = await hashSecret('SameSecret1', undefined, 5000);
    expect(a.saltB64).not.toBe(b.saltB64);
    expect(a.hashB64).not.toBe(b.hashB64);
  });

  it('generates unambiguous recovery keys and normalizes input', () => {
    const key = generateRecoveryKey();
    expect(key).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){3}$/);
    expect(normalizeRecoveryKey(` ${key.toLowerCase()} `)).toBe(key.replace(/-/g, ''));
  });

  it('compares byte arrays strictly', () => {
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true);
    expect(constantTimeEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false);
    expect(constantTimeEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false);
  });
});