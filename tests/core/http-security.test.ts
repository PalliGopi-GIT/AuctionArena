import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONTENT_SECURITY_POLICY,
  PERMISSIONS_POLICY,
  securityHeaders,
  withSecurityHeaders,
} from '../../packages/shared/src/http-security';

describe('security headers', () => {
  it('adds transport and framing protection without weakening HTTPS-only HSTS', () => {
    const https = securityHeaders('https://auctionarena.example/');
    expect(https['Content-Security-Policy']).toBe(CONTENT_SECURITY_POLICY);
    expect(https['X-Content-Type-Options']).toBe('nosniff');
    expect(https['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(https['X-Frame-Options']).toBe('DENY');
    expect(https['Permissions-Policy']).toBe(PERMISSIONS_POLICY);
    expect(https['Strict-Transport-Security']).toBe('max-age=31536000');

    const localHttp = securityHeaders('http://127.0.0.1:5273/');
    expect(localHttp['Strict-Transport-Security']).toBeUndefined();
    expect(localHttp['X-Frame-Options']).toBe('DENY');
  });

  it('adds headers to ordinary responses but passes WebSocket upgrades through untouched', async () => {
    const response = new Response('ok', { status: 200 });
    const wrapped = withSecurityHeaders(response, 'https://auctionarena.example/');
    expect(wrapped).not.toBe(response);
    expect(wrapped.headers.get('x-frame-options')).toBe('DENY');
    expect(await wrapped.text()).toBe('ok');

    // A 101 cannot be reconstructed without losing the upgraded socket.
    const upgrade = { status: 101, headers: new Headers(), body: null } as unknown as Response;
    expect(withSecurityHeaders(upgrade, 'https://auctionarena.example/')).toBe(upgrade);
  });

  it('keeps the Pages _headers file in Cloudflare global-rule format', () => {
    const lines = readFileSync('public/_headers', 'utf8')
      .split(/\r?\n/)
      .filter((line) => line.trim() && !line.trim().startsWith('#'));
    expect(lines[0]).toBe('/*');
    const headers = new Map<string, string>();
    for (const line of lines.slice(1)) {
      expect(line.startsWith('  ') || line.startsWith('\t')).toBe(true);
      const separator = line.indexOf(':');
      expect(separator).toBeGreaterThan(0);
      headers.set(line.slice(0, separator).trim().toLowerCase(), line.slice(separator + 1).trim());
    }
    expect(headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
    expect(headers.get('x-content-type-options')).toBe('nosniff');
    expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(headers.get('permissions-policy')).toBe(PERMISSIONS_POLICY);
    expect(headers.get('strict-transport-security')).toBe('max-age=31536000');
  });
});
