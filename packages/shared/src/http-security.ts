/**
 * Headers that are safe for both the static SPA and JSON API.
 *
 * The CSP deliberately does not restrict script/style sources: Clerk injects
 * its browser bundle, loads Google Fonts and uses inline styles, and a partial
 * source list would break sign-in in either the Development or Production
 * instance. `base-uri`, `object-src` and `frame-ancestors` are the directives
 * that add protection without constraining those integrations.
 */
export const CONTENT_SECURITY_POLICY = "base-uri 'self'; object-src 'none'; frame-ancestors 'none'";
export const PERMISSIONS_POLICY = 'camera=(), microphone=(), geolocation=(), payment=(), usb=()';

export function securityHeaders(url: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Security-Policy': CONTENT_SECURITY_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': PERMISSIONS_POLICY,
  };
  // Only pin HTTPS when the request already used it. Sending HSTS from a local
  // HTTP preview would poison the browser for that host.
  if (url.startsWith('https:')) headers['Strict-Transport-Security'] = 'max-age=31536000';
  return headers;
}

/**
 * Returns a response with security headers attached. WebSocket upgrades are
 * passed through untouched because a 101 response cannot be reconstructed.
 */
export function withSecurityHeaders(response: Response, url: string): Response {
  if (response.status === 101) return response;
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders(url)))
    if (!headers.has(name)) headers.set(name, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
