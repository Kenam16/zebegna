// Zebegna net-guard: decides whether a URL or an IP address is a safe target for a test browser.
// Used when a user saves an address (here) and again by the runner's egress proxy on every
// request after DNS resolution (slice 2), which is the real enforcement point.

export type Verdict = { ok: true; url: URL } | { ok: false; reason: Reason };
export type Reason =
  | 'not-a-url'
  | 'scheme'
  | 'credentials'
  | 'port'
  | 'localhost'
  | 'private-ip'
  | 'single-label-host'
  | 'too-long';

const BLOCKED_V4: Array<[string, number]> = [
  ['0.0.0.0', 8],        // "this network"
  ['10.0.0.0', 8],       // private
  ['100.64.0.0', 10],    // carrier-grade NAT
  ['127.0.0.0', 8],      // loopback
  ['169.254.0.0', 16],   // link-local, including cloud metadata 169.254.169.254
  ['172.16.0.0', 12],    // private
  ['192.0.0.0', 24],     // IETF protocol assignments
  ['192.0.2.0', 24],     // documentation
  ['192.168.0.0', 16],   // private
  ['198.18.0.0', 15],    // benchmarking
  ['198.51.100.0', 24],  // documentation
  ['203.0.113.0', 24],   // documentation
  ['224.0.0.0', 4],      // multicast
  ['240.0.0.0', 4],      // reserved, including broadcast
];

function v4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let n = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const v = Number(p);
    if (v > 255) return null;
    n = n * 256 + v;
  }
  return n;
}

function inV4Range(ip: number, base: string, bits: number): boolean {
  const b = v4ToInt(base)!;
  const size = 2 ** (32 - bits);
  return ip >= b && ip < b + size;
}

function expandV6(ip: string): number[] | null {
  let s = ip.toLowerCase();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const zone = s.indexOf('%');
  if (zone >= 0) s = s.slice(0, zone);
  // embedded IPv4 tail, e.g. ::ffff:127.0.0.1
  const v4tail = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4tail) {
    const n = v4ToInt(v4tail[2]);
    if (n === null) return null;
    s = v4tail[1] + ((n >>> 16) & 0xffff).toString(16) + ':' + (n & 0xffff).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 && missing !== 0) return null;
  if (missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail];
  if (groups.length !== 8) return null;
  const out: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    out.push(parseInt(g, 16));
  }
  return out;
}

/** True for any address a test browser must never reach: private, loopback, link-local, metadata, multicast, reserved. */
export function isBlockedAddress(ip: string): boolean {
  const v4 = v4ToInt(ip);
  if (v4 !== null) return BLOCKED_V4.some(([b, bits]) => inV4Range(v4, b, bits));
  const g = expandV6(ip);
  if (!g) return true; // unparseable: refuse
  const allZero = g.every((x) => x === 0);
  if (allZero) return true;                                   // ::
  if (g.slice(0, 7).every((x) => x === 0) && g[7] === 1) return true; // ::1 loopback
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {      // ::ffff:a.b.c.d mapped IPv4
    return isBlockedAddress(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  }
  if (g[0] === 0x64 && g[1] === 0xff9b) {                     // 64:ff9b::/96 NAT64 → check the embedded IPv4
    return isBlockedAddress(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true;                // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true;                // fe80::/10 link-local
  if ((g[0] & 0xff00) === 0xff00) return true;                // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;        // 2001:db8::/32 documentation
  return false;
}

function looksLikeIp(host: string): boolean {
  return v4ToInt(host) !== null || host.includes(':') || /^\[.*\]$/.test(host);
}

/**
 * Checks an address a user wants to test. Hostnames that resolve to private addresses are
 * caught later by the runner after DNS resolution; this check rejects everything that is
 * unsafe on its face.
 */
export function checkTargetUrl(input: string): Verdict {
  if (input.length > 500) return { ok: false, reason: 'too-long' };
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { ok: false, reason: 'not-a-url' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, reason: 'scheme' };
  if (url.username || url.password) return { ok: false, reason: 'credentials' };
  if (url.port && url.port !== '80' && url.port !== '443') return { ok: false, reason: 'port' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, reason: 'localhost' };
  }
  if (looksLikeIp(host)) {
    // WHATWG URL normalises decimal, octal and hex forms (http://2130706433/) into dotted IPv4.
    return isBlockedAddress(host) ? { ok: false, reason: 'private-ip' } : { ok: true, url };
  }
  if (!host.includes('.')) return { ok: false, reason: 'single-label-host' };
  return { ok: true, url };
}

/** Plain-language explanation for a rejected address, in the user's language. */
export const REASON_TEXT: Record<'en' | 'am' | 'om', Record<Reason, string>> = {
  en: {
    'not-a-url': 'That is not a web address. Start with https://',
    scheme: 'Only http:// and https:// addresses can be tested.',
    credentials: 'Remove the username and password from the address. Store them as a secret instead.',
    port: 'Only the standard web ports (80 and 443) can be tested.',
    localhost: 'Zebegna can only test public websites, not addresses on your own computer or network.',
    'private-ip': 'That is a private or reserved network address. Zebegna can only test public websites.',
    'single-label-host': 'Use the full domain name, for example shop.example.com.',
    'too-long': 'That address is too long.',
  },
  am: {
    'not-a-url': 'ይህ የድረ-ገጽ አድራሻ አይደለም። በ https:// ይጀምሩ።',
    scheme: 'መሞከር የሚቻለው http:// እና https:// አድራሻዎችን ብቻ ነው።',
    credentials: 'የተጠቃሚ ስምና የይለፍ ቃሉን ከአድራሻው ያስወግዱ፤ እንደ ሚስጥር ያስቀምጧቸው።',
    port: 'መሞከር የሚቻለው መደበኛ የድረ-ገጽ ፖርቶችን (80 እና 443) ብቻ ነው።',
    localhost: 'ዘበኛ የሚሞክረው ይፋዊ ድረ-ገጾችን ብቻ ነው፤ በኮምፒውተርዎ ወይም በኔትወርክዎ ውስጥ ያሉ አድራሻዎችን አይደለም።',
    'private-ip': 'ይህ የግል ወይም የተከለለ የኔትወርክ አድራሻ ነው። ዘበኛ የሚሞክረው ይፋዊ ድረ-ገጾችን ብቻ ነው።',
    'single-label-host': 'ሙሉውን የዶሜይን ስም ይጠቀሙ፤ ለምሳሌ shop.example.com።',
    'too-long': 'አድራሻው በጣም ረጅም ነው።',
  },
  om: {
    'not-a-url': 'Kun teessoo marsariitii miti. https:// jalqabi.',
    scheme: 'Teessoowwan http:// fi https:// qofatu qoramuu danda\'u.',
    credentials: 'Maqaa fayyadamaa fi jecha icciitii teessoo keessaa baasi; akka icciitiitti kuusi.',
    port: 'Poortiiwwan marsariitii idilee (80 fi 443) qofatu qoramuu danda\'u.',
    localhost: 'Zebegna marsariitii ummataa qofa qora, teessoo kompiitara ykn neetworkii keessanii miti.',
    'private-ip': 'Kun teessoo neetworkii dhuunfaa ykn eegamaa dha. Zebegna marsariitii ummataa qofa qora.',
    'single-label-host': 'Maqaa domeenii guutuu fayyadami, fakkeenyaaf shop.example.com.',
    'too-long': 'Teessoon kun baay\'ee dheeraa dha.',
  },
};
