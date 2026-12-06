/**
 * API proxy for the Cloudflare Pages project.
 *
 * auctionarena.pages.dev is a Pages project bound to the Worker as the WORKER
 * service, so the frontend and the API share one origin. The Pages entry point
 * at functions/api/[[path]].js is a thin re-export of this module, because a
 * bracketed filename is awkward to import from tests.
 *
 * Only /api requests are proxied. Everything else falls through to Pages so the
 * SPA fallback, caching and asset headers behave as before.
 */
const API_PREFIX = '/api/';

export interface WorkerBinding {
  fetch(request: Request): Promise<Response>;
}

export interface PagesContext {
  request: Request;
  env?: { WORKER?: WorkerBinding };
  next(): Promise<Response>;
}

export async function proxyApiRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);

  if (!url.pathname.startsWith(API_PREFIX)) return context.next();

  const target = env?.WORKER;
  if (!target) {
    return new Response(
      JSON.stringify({
        code: 'API_UNAVAILABLE',
        message: 'The API binding is not configured for this project.',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } },
    );
  }

  // Preserve method, body, headers, query string and the original origin. The
  // Worker already sets CORS for this origin, so nothing else is rewritten.
  const forwarded = new Request(url.toString(), request);
  forwarded.headers.set('X-Forwarded-Host', url.host);
  return target.fetch(forwarded);
}
