import 'server-only';
import dns from 'node:dns';
import https from 'node:https';
import type { LookupAddress } from 'node:dns';
import { isBlockedAddress } from '@zebegna/net-guard';

/** Resolves once, refuses private addresses, and makes the connection use exactly the checked address. */
const guardedLookup = ((hostname: string, options: { all?: boolean }, cb: (...args: unknown[]) => void) => {
  dns.lookup(hostname, { all: true }, (err, addrs) => {
    if (err) return cb(err);
    const list = addrs as LookupAddress[];
    if (!list.length || list.some((a) => isBlockedAddress(a.address))) return cb(new Error('blocked address'));
    return options?.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
  });
}) as unknown as https.RequestOptions['lookup'];

function fetchHome(host: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const req = https.get({ host, path: '/', lookup: guardedLookup, timeout: 10_000, headers: { 'user-agent': 'Zebegna domain verification' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c: string) => {
        body += c;
        if (body.length > 512_000) res.destroy();
      });
      res.on('end', () => resolve(body));
      res.on('close', () => resolve(body));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

/** True when the domain carries our token in a DNS TXT record (on _zebegna.host or host) or in a meta tag on its home page. */
export async function verifyOwnership(hostname: string, token: string): Promise<boolean> {
  const wanted = `zebegna-verify=${token}`;
  for (const name of [`_zebegna.${hostname}`, hostname]) {
    try {
      const records = await dns.promises.resolveTxt(name);
      if (records.some((parts) => parts.join('') === wanted)) return true;
    } catch {
      // no record here
    }
  }
  try {
    const html = await fetchHome(hostname);
    for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
      if (/name=["']zebegna-verification["']/i.test(tag) && new RegExp(`content=["']${token}["']`).test(tag)) return true;
    }
  } catch {
    // unreachable or blocked
  }
  return false;
}
