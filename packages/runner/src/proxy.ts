// The egress proxy: every request the test browser makes goes through here. It resolves the
// hostname itself, refuses private, loopback, link-local and metadata addresses, and then connects
// to the exact address it checked, so DNS tricks (rebinding, short TTLs) can't sneak past it.
import { lookup } from 'node:dns/promises';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo, Socket } from 'node:net';
import { isBlockedAddress } from '@zebegna/net-guard';

export type ProxyOptions = {
  /** Overridable for tests only. Production always uses the real resolver and the real blocklist. */
  resolve?: (host: string) => Promise<string[]>;
  isBlocked?: (ip: string) => boolean;
  allowedPorts?: number[];
};

export type EgressProxy = {
  url: string;
  blocked: Array<{ host: string; reason: string }>;
  close(): Promise<void>;
};

const defaultResolve = async (host: string) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

export async function startEgressProxy(opts: ProxyOptions = {}): Promise<EgressProxy> {
  const resolve = opts.resolve ?? defaultResolve;
  const isBlocked = opts.isBlocked ?? isBlockedAddress;
  const ports = opts.allowedPorts ?? [80, 443];
  const blocked: EgressProxy['blocked'] = [];
  const sockets = new Set<Socket>();

  /** Returns a checked IP to connect to, or a reason to refuse. Any blocked address in the answer refuses the host. */
  async function pick(host: string, port: number): Promise<{ ip: string } | { reason: string }> {
    const bare = host.replace(/^\[|\]$/g, '');
    if (!ports.includes(port)) return { reason: `port ${port} is not allowed` };
    let ips: string[];
    try {
      ips = net.isIP(bare) ? [bare] : await resolve(bare);
    } catch {
      return { reason: 'could not resolve host' };
    }
    if (!ips.length) return { reason: 'could not resolve host' };
    if (ips.some((ip) => isBlocked(ip))) return { reason: 'private or reserved address' };
    return { ip: ips[0] };
  }

  const refuse = (host: string, reason: string) => {
    if (blocked.length < 50) blocked.push({ host, reason });
  };

  const server = http.createServer(async (req, res) => {
    // Plain-HTTP requests arrive with an absolute URL.
    let target: URL;
    try {
      target = new URL(req.url ?? '');
    } catch {
      res.writeHead(400).end('Bad request');
      return;
    }
    if (target.protocol !== 'http:') {
      res.writeHead(400).end('Bad request');
      return;
    }
    const port = Number(target.port || 80);
    const choice = await pick(target.hostname, port);
    if ('reason' in choice) {
      refuse(target.hostname, choice.reason);
      res.writeHead(403, { 'content-type': 'text/plain', 'x-zebegna-blocked': choice.reason }).end(`Blocked by Zebegna: ${choice.reason}`);
      return;
    }
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];
    const upstream = http.request(
      { host: choice.ip, port, method: req.method, path: target.pathname + target.search, headers, setHost: false, timeout: 30_000 },
      (up) => {
        res.writeHead(up.statusCode ?? 502, up.headers);
        up.pipe(res);
      },
    );
    upstream.on('timeout', () => upstream.destroy());
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502).end('Upstream error');
      else res.destroy();
    });
    req.pipe(upstream);
  });

  // HTTPS (and WebSockets) arrive as CONNECT tunnels; we only ever open the tunnel to the checked IP.
  server.on('connect', async (req: http.IncomingMessage, client: Socket, head: Buffer) => {
    sockets.add(client);
    client.on('close', () => sockets.delete(client));
    client.on('error', () => client.destroy());
    const m = (req.url ?? '').match(/^(\[[^\]]+\]|[^:]+):(\d+)$/);
    if (!m) {
      client.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    const choice = await pick(m[1], Number(m[2]));
    if ('reason' in choice) {
      refuse(m[1], choice.reason);
      client.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const upstream = net.connect({ host: choice.ip, port: Number(m[2]), timeout: 30_000 }, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(client);
      client.pipe(upstream);
    });
    sockets.add(upstream);
    upstream.on('close', () => sockets.delete(upstream));
    upstream.on('timeout', () => upstream.destroy());
    upstream.on('error', () => client.destroy());
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });

  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    blocked,
    close: () =>
      new Promise<void>((ok) => {
        sockets.forEach((s) => s.destroy());
        server.close(() => ok());
      }),
  };
}
