import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, parseEncryptionKey } from './crypto.js';

describe('AES-256-GCM secret encryption', () => {
  it('parses 32-byte keys from hex and base64 and rejects invalid sizes', () => {
    const raw = randomBytes(32);
    expect(parseEncryptionKey(raw.toString('hex')).equals(raw)).toBe(true);
    expect(parseEncryptionKey(raw.toString('base64')).equals(raw)).toBe(true);
    expect(() => parseEncryptionKey('too-short')).toThrow(/32 bytes/);
  });

  it('encrypts and decrypts round-trip with unique IVs', () => {
    const key = randomBytes(32);
    const enc1 = encryptSecret('gho_example_secret_token', key);
    const enc2 = encryptSecret('gho_example_secret_token', key);
    expect(enc1).not.toBe(enc2);
    expect(enc1.startsWith('v1:')).toBe(true);
    expect(decryptSecret(enc1, key)).toBe('gho_example_secret_token');
    expect(decryptSecret(enc2, key)).toBe('gho_example_secret_token');
  });

  it('rejects tampered ciphertexts and wrong keys', () => {
    const keyA = randomBytes(32);
    const keyB = randomBytes(32);
    const encrypted = encryptSecret('sensitive-value', keyA);
    expect(() => decryptSecret(encrypted, keyB)).toThrow();

    const parts = encrypted.split(':');
    parts[3] = Buffer.from('tampered').toString('base64');
    expect(() => decryptSecret(parts.join(':'), keyA)).toThrow();
  });
});
