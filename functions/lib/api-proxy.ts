/**
 * API and WebSocket proxy for the Cloudflare Pages project.
 *
 * auctionarena.pages.dev is a Pages project bound to the Worker as the WORKER
 * service, so the frontend and the API share one origin. The Pages entry points
 * functions/api/[[path]].js and functions/ws.js are thin re-exports of this
 * module, because a bracketed filename is awkward to import from tests.
 *
 * /api requests are proxied at every depth, and /ws upgrades are forwarded with
 * their upgrade headers and ticket subprotocol intact. Everything else falls
 * through to Pages so the SPA fallback, caching and asset headers behave as
 * before.
 */
const API_PREFIX = '/api/';
const SOCKET_PATH = '/ws';

export interface WorkerBinding {
  fetch(request: Request): Promise<Response>;
}

export interface PagesContext {
  request: Request;
  env?: { WORKER?: WorkerBinding };
  next(): Promise<Response>;
}

function bindingUnavailable(): Response {
  return new Response(
    JSON.stringify({
      code: 'API_UNAVAILABLE',
      message: 'The API binding is not configured for this project.',
    }),
    { status: 503, headers: { 'Content-Type': 'application/json' } },
  );
}

export async function proxyApiRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);

  if (!url.pathname.startsWith(API_PREFIX)) return context.next();

  const target = env?.WORKER;
  if (!target) return bindingUnavailable();

  // Preserve method, body, headers, query string and the original origin. The
  // Worker already sets CORS for this origin, so nothing else is rewritten.
  const forwarded = new Request(url.toString(), request);
  forwarded.headers.set('X-Forwarded-Host', url.host);
  return target.fetch(forwarded);
}

/**
 * The browser opens wss://<host>/ws?... with a short-lived ticket in the
 * Sec-WebSocket-Protocol header. Pages must hand the upgrade to the Worker
 * unchanged; dropping the protocol header makes the Worker reject the ticket.
 */
export async function proxySocketRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);

  if (url.pathname !== SOCKET_PATH) return context.next();

  const target = env?.WORKER;
  if (!target) return bindingUnavailable();

  // Constructing a Request from an existing upgrade request keeps Upgrade,
  // Connection, Sec-WebSocket-* headers and the query string intact.
  const forwarded = new Request(url.toString(), request);
  forwarded.headers.set('X-Forwarded-Host', url.host);
  return target.fetch(forwarded);
}
