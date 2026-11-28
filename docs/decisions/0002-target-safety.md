# 0002 · Only test public websites the user controls

**Status:** accepted · 2026-11-28

A test browser that can be pointed anywhere is a server-side request forgery tool. So:

1. **On save** (`packages/net-guard`): only http/https, ports 80/443, no credentials in the URL, no localhost/.local/.internal names, no private, loopback, link-local, metadata, CGNAT, multicast or reserved IP literals (including decimal, hex, octal and IPv4-mapped IPv6 forms). Also enforced by a check constraint in the database.
2. **On every request during a run** (slice 2): the runner resolves DNS itself and refuses any blocked address, so a hostname that points at 127.0.0.1, or changes its answer mid-run, is still stopped.
3. **Before scheduled runs** (slice 5): the domain must be verified by a DNS TXT record or a meta tag, so nobody can monitor a site they don't own. Users can never set `verified_at` themselves; the database grants don't allow it.
