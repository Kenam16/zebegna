import { describe, expect, it } from 'vitest';
import { checkTargetUrl, isBlockedAddress } from '../src/index';

describe('isBlockedAddress', () => {
  it.each([
    '127.0.0.1', '127.255.255.254', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '198.18.0.1',
    '::1', '::', 'fe80::1', 'fc00::1', 'fd12:3456::1', 'ff02::1', '2001:db8::1',
    '::ffff:127.0.0.1', '::ffff:169.254.169.254', '::ffff:7f00:1', '64:ff9b::a9fe:a9fe', '[::1]',
    'not-an-ip',
  ])('blocks %s', (ip) => expect(isBlockedAddress(ip)).toBe(true));

  it.each(['8.8.8.8', '172.32.0.1', '192.169.0.1', '100.128.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8'])(
    'allows public %s', (ip) => expect(isBlockedAddress(ip)).toBe(false),
  );
});

describe('checkTargetUrl', () => {
  it.each([
    ['https://shop.example.com', true],
    ['http://shop.example.com/login?next=/cart', true],
    ['https://shop.example.com:443/', true],
    ['https://8.8.8.8/', true],
  ])('accepts %s', (u, ok) => expect(checkTargetUrl(u as string).ok).toBe(ok));

  it.each([
    ['ftp://shop.example.com', 'scheme'],
    ['file:///etc/passwd', 'scheme'],
    ['javascript:alert(1)', 'scheme'],
    ['https://admin:secret@shop.example.com', 'credentials'],
    ['https://shop.example.com:8080', 'port'],
    ['http://localhost:3000', 'port'],
    ['http://localhost', 'localhost'],
    ['http://app.localhost', 'localhost'],
    ['http://printer.local', 'localhost'],
    ['http://metadata.google.internal', 'localhost'],
    ['http://127.0.0.1', 'private-ip'],
    ['http://169.254.169.254/latest/meta-data/', 'private-ip'],
    ['http://2130706433/', 'private-ip'],        // decimal form of 127.0.0.1
    ['http://0x7f.0.0.1/', 'private-ip'],         // hex form
    ['http://0177.0.0.1/', 'private-ip'],         // octal form
    ['http://[::1]/', 'private-ip'],
    ['http://[::ffff:169.254.169.254]/', 'private-ip'],
    ['http://intranet/', 'single-label-host'],
    ['shop.example.com', 'not-a-url'],
  ])('rejects %s (%s)', (u, reason) => {
    const v = checkTargetUrl(u);
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toBe(reason);
  });
});
