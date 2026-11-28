// Project secrets (test-account emails and passwords) are encrypted with AES-256-GCM before they
// reach the database. The key lives only in the server's environment (ZEBEGNA_SECRET_KEY).
// The project id and secret name are bound in as associated data, so a ciphertext copied to
// another project or renamed won't decrypt.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

function key(keyB64: string): Buffer {
  const k = Buffer.from(keyB64, 'base64');
  if (k.length !== 32) throw new Error('ZEBEGNA_SECRET_KEY must be 32 bytes, base64-encoded');
  return k;
}

export function encryptSecret(plain: string, keyB64: string, projectId: string, name: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(keyB64), iv);
  c.setAAD(Buffer.from(`${projectId}:${name}`));
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

export function decryptSecret(token: string, keyB64: string, projectId: string, name: string): string {
  const [v, iv, tag, ct] = token.split(':');
  if (v !== 'v1' || !iv || !tag || ct === undefined) throw new Error('Unknown secret format');
  const d = createDecipheriv('aes-256-gcm', key(keyB64), Buffer.from(iv, 'base64'));
  d.setAAD(Buffer.from(`${projectId}:${name}`));
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}
